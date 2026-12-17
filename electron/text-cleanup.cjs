'use strict';

/**
 * Text cleanup applied to a transcript after the recognizer.
 *
 * Everything here is a pure function of its input, so it can be tested
 * without a model and runs the same in the main process and in tests.
 */

const MAX_CUSTOM_WORDS = 200;
const MAX_CUSTOM_WORD_LENGTH = 80;
const REPLACEMENT_SEPARATOR = '->';

const WORD = /[\p{L}\p{N}][\p{L}\p{N}'’-]*/u;
const TOKEN = new RegExp(`(\\s+)|(${WORD.source})|(\\.{3}|\\u2026)|([^\\s])`, 'gu');

/**
 * Filler sounds in Spanish and English, with the stretched spellings
 * recognizers produce ("eeeh", "hmmm"). Real words that look similar
 * ("este", "pues", "like", "um" inside "umbrella") never match because the
 * whole word has to be one of these shapes.
 */
const FILLER_SHAPES = [/^e+h+$/, /^e+h?m+$/, /^m{2,}$/, /^h+m+$/, /^u+h*m+$/, /^u+h+$/, /^a+h+$/];

function isFillerWord(word) {
  const lower = word.toLowerCase();
  return FILLER_SHAPES.some((shape) => shape.test(lower));
}

const SENTENCE_END = new Set(['.', '!', '?', '…', '...']);
const SENTENCE_OPEN = new Set(['¿', '¡']);
const PAUSE = new Set([',', ';', ':']);

function tokenize(text) {
  const tokens = [];
  for (const match of text.matchAll(TOKEN)) {
    if (match[1] !== undefined) tokens.push({ kind: 'space', text: match[1] });
    else if (match[2] !== undefined) tokens.push({ kind: 'word', text: match[2] });
    else tokens.push({ kind: 'mark', text: match[3] ?? match[4] });
  }
  return tokens;
}

function previousSolid(tokens, index) {
  for (let cursor = index - 1; cursor >= 0; cursor -= 1) {
    if (tokens[cursor].kind !== 'space' && !tokens[cursor].removed) return tokens[cursor];
  }
  return null;
}

function nextSolidIndex(tokens, index) {
  for (let cursor = index + 1; cursor < tokens.length; cursor += 1) {
    if (tokens[cursor].kind !== 'space' && !tokens[cursor].removed) return cursor;
  }
  return -1;
}

function startsSentence(tokens, index) {
  const previous = previousSolid(tokens, index);
  if (previous === null) return true;
  return previous.kind === 'mark' && (SENTENCE_END.has(previous.text) || SENTENCE_OPEN.has(previous.text));
}

function capitalizeFirst(word) {
  const first = word.charAt(0);
  return first.toUpperCase() + word.slice(1);
}

/** A pause mark (comma, semicolon, colon) directly next to the filler, in one direction. */
function adjacentPause(tokens, index, step) {
  let cursor = index + step;
  while (tokens[cursor]?.kind === 'space') cursor += step;
  const token = tokens[cursor];
  return token?.kind === 'mark' && PAUSE.has(token.text) ? cursor : -1;
}

function removeFillerTokens(tokens) {
  let capitalizeNext = false;

  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];

    if (token.kind === 'word' && !token.removed && capitalizeNext) {
      token.text = capitalizeFirst(token.text);
      capitalizeNext = false;
    }

    if (token.kind !== 'word' || !isFillerWord(token.text)) continue;
    // "'em" is a contraction of "them": the apostrophe is split off as a mark.
    const glued = tokens[index - 1];
    if (glued?.kind === 'mark' && (glued.text === "'" || glued.text === '’')) continue;

    const atStart = startsSentence(tokens, index);
    const wasCapitalized = token.text.charAt(0) !== token.text.charAt(0).toLowerCase();
    token.removed = true;

    const before = adjacentPause(tokens, index, -1);
    const after = adjacentPause(tokens, index, 1);
    if (before >= 0) tokens[before].removed = true;
    if (after >= 0) tokens[after].removed = true;

    // "Hola, eh, ¿qué tal?": the commas around the filler were real pauses
    // between two clauses, and the second one opens a new question or
    // exclamation, so one of them stays.
    if (before >= 0 && after >= 0) {
      const following = nextSolidIndex(tokens, after);
      if (following >= 0 && tokens[following].kind === 'mark' && SENTENCE_OPEN.has(tokens[following].text)) {
        tokens[before].removed = false;
      }
    }

    // A filler that was a sentence of its own ("Um. Hello.") takes its mark with it.
    const closing = nextSolidIndex(tokens, index);
    const closingToken = closing >= 0 ? tokens[closing] : null;
    if (
      atStart &&
      closingToken?.kind === 'mark' &&
      (closingToken.text === '.' || closingToken.text === '…' || closingToken.text === '...')
    ) {
      closingToken.removed = true;
    }

    if (atStart && wasCapitalized) capitalizeNext = true;
  }

  return tokens;
}

/**
 * Words people stumble over when speaking fast. Anything else that repeats
 * ("had had", "muy muy", "no no no", "bye bye", a name) can be meant.
 */
const STUTTER_WORDS = new Set([
  ...['i', 'a', 'the', 'to', 'and', 'of', 'in', 'it', 'we', 'you', 'my'],
  ...['yo', 'el', 'la', 'los', 'las', 'un', 'una', 'de', 'que', 'y', 'en', 'me', 'se', 'mi', 'tu', 'su'],
]);

function collapseStutters(text) {
  return text
    .replace(/\b(\p{L}{1,2})(?:-\1)+-(?=\1)/giu, '')
    .replace(
      /(?<![\p{L}\p{N}'’-])([\p{L}]{1,3})((?:[ \t]+\1)+)(?![\p{L}\p{N}'’-])/giu,
      (match, word) => (STUTTER_WORDS.has(word.toLowerCase()) ? word : match)
    );
}

function tidy(text) {
  return text
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\s+([,.;:!?…])/g, '$1')
    .replace(/([¿¡])\s+/g, '$1')
    .trim();
}

/**
 * Removes filler sounds and immediate stutters ("I I think", "w-w-what").
 *
 * Punctuation around a removed filler goes with it, and a sentence that
 * started with one keeps its capital letter on the next word.
 */
function removeFillerWords(text) {
  if (typeof text !== 'string' || text === '') return '';

  const tokens = removeFillerTokens(tokenize(collapseStutters(text)));
  const joined = tokens
    .filter((token) => !token.removed)
    .map((token) => token.text)
    .join('');

  return tidy(joined);
}

/**
 * One custom word entry: `wrong -> right` replaces a phrase, anything else
 * is a spelling to enforce. Returns null for an entry that says nothing.
 */
function parseCustomWord(entry) {
  if (typeof entry !== 'string') return null;

  const separator = entry.indexOf(REPLACEMENT_SEPARATOR);
  if (separator >= 0) {
    const from = entry.slice(0, separator).trim();
    const to = entry.slice(separator + REPLACEMENT_SEPARATOR.length).trim();
    return from && to ? { type: 'replace', from, to } : null;
  }

  const word = entry.trim();
  return word ? { type: 'word', word } : null;
}

/** Trims, drops empty and repeated entries and applies the size limits. */
function normalizeCustomWords(entries) {
  if (!Array.isArray(entries)) return [];

  const seen = new Set();
  const kept = [];
  for (const entry of entries) {
    const parsed = parseCustomWord(entry);
    if (parsed === null) continue;

    const text =
      parsed.type === 'replace' ? `${parsed.from} ${REPLACEMENT_SEPARATOR} ${parsed.to}` : parsed.word;
    const key = text.toLowerCase();
    if (text.length > MAX_CUSTOM_WORD_LENGTH || seen.has(key)) continue;

    seen.add(key);
    kept.push(text);
    if (kept.length === MAX_CUSTOM_WORDS) break;
  }
  return kept;
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function replacePhrase(text, from, to) {
  const phrase = from.split(/\s+/).map(escapeRegExp).join('\\s+');
  const pattern = new RegExp(`(?<![\\p{L}\\p{N}])${phrase}(?![\\p{L}\\p{N}])`, 'giu');
  return text.replace(pattern, () => to);
}

/** Edit distance counting a swap of two neighbours as one edit. */
function editDistance(a, b) {
  const rows = a.length + 1;
  const columns = b.length + 1;
  const table = Array.from({ length: rows }, (_, row) => {
    const cells = new Array(columns).fill(0);
    cells[0] = row;
    return cells;
  });
  for (let column = 0; column < columns; column += 1) table[0][column] = column;

  for (let row = 1; row < rows; row += 1) {
    for (let column = 1; column < columns; column += 1) {
      const cost = a[row - 1] === b[column - 1] ? 0 : 1;
      table[row][column] = Math.min(
        table[row - 1][column] + 1,
        table[row][column - 1] + 1,
        table[row - 1][column - 1] + cost
      );
      if (
        row > 1 &&
        column > 1 &&
        a[row - 1] === b[column - 2] &&
        a[row - 2] === b[column - 1]
      ) {
        table[row][column] = Math.min(table[row][column], table[row - 2][column - 2] + 1);
      }
    }
  }
  return table[rows - 1][columns - 1];
}

/** Short words must match exactly: one edit already turns them into other words. */
function allowedEdits(length) {
  if (length >= 10) return 2;
  if (length >= 6) return 1;
  return 0;
}

function stripPossessive(word) {
  const match = /^(.*?)(['’]s)$/iu.exec(word);
  return match ? { stem: match[1], suffix: match[2] } : { stem: word, suffix: '' };
}

/**
 * True when `candidate` is a misspelling of `target` and not a longer or
 * shorter real word that merely contains it ("whispers", "whisp").
 */
function isNearMatch(candidate, target, maxEdits = Infinity) {
  const left = candidate.toLowerCase();
  const right = target.toLowerCase();
  if (left === right) return true;

  const allowed = Math.min(allowedEdits(right.length), maxEdits);
  if (allowed === 0 || left.startsWith(right) || right.startsWith(left)) return false;

  return editDistance(left, right) <= allowed;
}

function fixSpelling(text, word) {
  if (/\s/.test(word)) return replacePhrase(text, word, word);

  const tokens = tokenize(text);
  const output = [];

  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (token.kind !== 'word') {
      output.push(token.text);
      continue;
    }

    const single = stripPossessive(token.text);
    if (isNearMatch(single.stem, word)) {
      output.push(`${word}${single.suffix}`);
      continue;
    }

    // Recognizers split new names in two ("dota note"); a join needs a close
    // match, or an unrelated word next to a name would be swallowed.
    const next = tokens[index + 1];
    const afterNext = tokens[index + 2];
    if (next?.kind === 'space' && afterNext?.kind === 'word' && !/[\r\n]/.test(next.text)) {
      const joined = stripPossessive(afterNext.text);
      if (isNearMatch(`${token.text}${joined.stem}`, word, 1)) {
        output.push(`${word}${joined.suffix}`);
        index += 2;
        continue;
      }
    }

    output.push(token.text);
  }

  return output.join('');
}

/** Applies the user's custom words: replacements first, then spelling fixes. */
function applyCustomWords(text, entries) {
  if (typeof text !== 'string' || text === '' || !Array.isArray(entries)) return text ?? '';

  const parsed = entries.map(parseCustomWord).filter((entry) => entry !== null);
  let result = text;

  for (const entry of parsed) {
    if (entry.type === 'replace') result = replacePhrase(result, entry.from, entry.to);
  }
  for (const entry of parsed) {
    if (entry.type === 'word') result = fixSpelling(result, entry.word);
  }

  return result;
}

/** The whole post-processing of a transcript, in the order it is applied. */
function cleanTranscript(text, { removeFillers = false, customWords = [] } = {}) {
  let result = typeof text === 'string' ? text : '';
  if (removeFillers) result = removeFillerWords(result);
  result = applyCustomWords(result, customWords);
  return result.trim();
}

module.exports = {
  MAX_CUSTOM_WORDS,
  MAX_CUSTOM_WORD_LENGTH,
  applyCustomWords,
  cleanTranscript,
  normalizeCustomWords,
  parseCustomWord,
  removeFillerWords,
};
