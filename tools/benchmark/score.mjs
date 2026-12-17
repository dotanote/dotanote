/**
 * Text normalization and error rates for the dictation benchmark.
 *
 * Every model goes through the same normalizer, so a difference in score
 * never comes from casing, punctuation or spacing. Accents stay: a missing
 * accent changes the word in Spanish and French.
 */

/**
 * Lowercases, drops punctuation and symbols, and collapses whitespace.
 *
 * Apostrophes and hyphens become spaces on purpose: references write
 * "l'été" and models may emit "l été" or "lété", and treating the mark as a
 * separator scores the first two the same.
 */
export function normalizeText(text) {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{M}\s]/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim();
}

/** Levenshtein distance between two sequences (substitution, insertion and deletion cost 1). */
export function editDistance(reference, hypothesis) {
  let previous = Array.from({ length: hypothesis.length + 1 }, (_, index) => index);

  for (let row = 1; row <= reference.length; row += 1) {
    const current = [row];
    for (let column = 1; column <= hypothesis.length; column += 1) {
      const substitution = previous[column - 1] + (reference[row - 1] === hypothesis[column - 1] ? 0 : 1);
      current[column] = Math.min(substitution, previous[column] + 1, current[column - 1] + 1);
    }
    previous = current;
  }

  return previous[hypothesis.length];
}

function rate(referenceUnits, hypothesisUnits) {
  if (referenceUnits.length === 0) {
    return hypothesisUnits.length === 0 ? 0 : 1;
  }
  return editDistance(referenceUnits, hypothesisUnits) / referenceUnits.length;
}

function wordsOf(text) {
  const normalized = normalizeText(text);
  return normalized === '' ? [] : normalized.split(' ');
}

/** Word error rate: edits over the number of reference words. Can exceed 1. */
export function wordErrorRate(reference, hypothesis) {
  return rate(wordsOf(reference), wordsOf(hypothesis));
}

/** Character error rate on the normalized text, spaces included. */
export function characterErrorRate(reference, hypothesis) {
  return rate([...normalizeText(reference)], [...normalizeText(hypothesis)]);
}

/** Edits and counts of one clip, so rates can be pooled across clips. */
export function scoreClip(reference, hypothesis) {
  const referenceWords = wordsOf(reference);
  const hypothesisWords = wordsOf(hypothesis);
  const referenceCharacters = [...normalizeText(reference)];
  const hypothesisCharacters = [...normalizeText(hypothesis)];

  return {
    wer: rate(referenceWords, hypothesisWords),
    cer: rate(referenceCharacters, hypothesisCharacters),
    wordEdits: editDistance(referenceWords, hypothesisWords),
    wordCount: referenceWords.length,
    characterEdits: editDistance(referenceCharacters, hypothesisCharacters),
    characterCount: referenceCharacters.length,
  };
}

/**
 * Pooled rates over a set of clips: total edits over total reference length.
 *
 * Averaging per-clip rates would let a three-word clip weigh as much as a
 * thirty-word one.
 */
export function aggregateScores(clips) {
  const total = (key) => clips.reduce((sum, clip) => sum + clip[key], 0);
  const words = total('wordCount');
  const characters = total('characterCount');

  return {
    wer: words === 0 ? 0 : total('wordEdits') / words,
    cer: characters === 0 ? 0 : total('characterEdits') / characters,
  };
}
