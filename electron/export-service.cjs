'use strict';

/**
 * Exports of transcripts (desktop): the automatic export of General →
 * Auto-Export and the Save As export of Home.
 *
 * The renderer sends only the format, the text and the transcript date. The
 * file contents are decided here, and so is the folder of the automatic
 * export; the manual export writes only where the user chose in the dialog.
 * A compromised renderer cannot choose where to write.
 */

const fs = require('node:fs');
const path = require('node:path');

const EXTENSIONS = { markdown: '.md', txt: '.txt', pdf: '.pdf' };

/** A history of this many notes is already far beyond daily use. */
const MAX_EXPORT_NOTES = 10_000;

/** Bounds the whole file, since each note may be as long as `MAX_EXPORT_TEXT_LENGTH`. */
const MAX_EXPORT_TOTAL_LENGTH = 20_000_000;

/** A dictation never gets near this; it bounds what one request can write. */
const MAX_EXPORT_TEXT_LENGTH = 1_000_000;

function validateFormat(request) {
  const format = request?.format;
  if (typeof format !== 'string' || !Object.hasOwn(EXTENSIONS, format)) {
    throw new Error('Unsupported export format.');
  }
  return format;
}

function validateExportRequest(request) {
  const format = validateFormat(request);
  if (typeof request.text !== 'string') {
    throw new Error('The transcript to export is missing.');
  }
  if (request.text.length > MAX_EXPORT_TEXT_LENGTH) {
    throw new Error('The transcript is too long to export.');
  }
  if (
    typeof request.timestamp !== 'number' ||
    !Number.isFinite(request.timestamp) ||
    Number.isNaN(new Date(request.timestamp).getTime())
  ) {
    throw new Error('The transcript date is invalid.');
  }
  return { format, text: request.text, timestamp: request.timestamp };
}

function pad(value) {
  return String(value).padStart(2, '0');
}

function localDate(timestamp) {
  const date = new Date(timestamp);
  return {
    day: `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`,
    hours: pad(date.getHours()),
    minutes: pad(date.getMinutes()),
    seconds: pad(date.getSeconds()),
  };
}

/** `dotanote-YYYY-MM-DD-HHMMSS` in local time. */
function exportBaseName(timestamp) {
  const { day, hours, minutes, seconds } = localDate(timestamp);
  return `dotanote-${day}-${hours}${minutes}${seconds}`;
}

function recordedLabel(timestamp) {
  const { day, hours, minutes } = localDate(timestamp);
  return `${day} ${hours}:${minutes}`;
}

function markdownOf(text, timestamp) {
  return `# dotanote transcript\n\nRecorded ${recordedLabel(timestamp)}\n\n${text}\n`;
}

function plainTextOf(text) {
  return `${text}\n`;
}

function escapeHtml(text) {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/** The page printed to PDF: static, escaped, with no script and no remote content. */
function htmlOf(text, timestamp) {
  return [
    '<!doctype html>',
    '<html><head><meta charset="utf-8">',
    "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; style-src 'unsafe-inline'\">",
    '<style>body{font-family:-apple-system,Helvetica,Arial,sans-serif;margin:48px;color:#111}',
    'h1{font-size:18px;margin:0 0 4px}p.date{color:#666;font-size:12px;margin:0 0 24px}',
    'p.text{font-size:13px;line-height:1.6;white-space:pre-wrap}</style>',
    '</head><body>',
    '<h1>dotanote transcript</h1>',
    `<p class="date">Recorded ${escapeHtml(recordedLabel(timestamp))}</p>`,
    `<p class="text">${escapeHtml(text)}</p>`,
    '</body></html>',
  ].join('');
}

const FORMAT_NAMES = { markdown: 'Markdown', txt: 'Plain text', pdf: 'PDF' };

function validateNotesRequest(request) {
  const format = validateFormat(request);
  const scope = request.scope;
  if (scope !== 'one' && scope !== 'all') {
    throw new Error('Unsupported export scope.');
  }
  if (!Array.isArray(request.notes) || request.notes.length === 0) {
    throw new Error('There are no notes to export.');
  }
  if (scope === 'one' && request.notes.length !== 1) {
    throw new Error('One note was expected.');
  }
  if (request.notes.length > MAX_EXPORT_NOTES) {
    throw new Error('There are too many notes to export.');
  }

  let total = 0;
  const notes = request.notes.map((note) => {
    const { text, timestamp } = validateExportRequest({ format, text: note?.text, timestamp: note?.timestamp });
    total += text.length;
    return { text, timestamp };
  });
  if (total > MAX_EXPORT_TOTAL_LENGTH) {
    throw new Error('The notes are too long to export.');
  }
  return { format, scope, notes };
}

function notesMarkdownOf(notes) {
  const sections = notes.map(({ text, timestamp }) => `## ${recordedLabel(timestamp)}\n\n${text}\n`);
  return `# dotanote notes\n\n${sections.join('\n')}`;
}

function notesPlainTextOf(notes) {
  return notes.map(({ text, timestamp }) => `${recordedLabel(timestamp)}\n${text}\n`).join('\n');
}

function notesHtmlOf(notes) {
  const sections = notes.map(
    ({ text, timestamp }) =>
      `<h2>${escapeHtml(recordedLabel(timestamp))}</h2><p class="text">${escapeHtml(text)}</p>`
  );
  return [
    '<!doctype html>',
    '<html><head><meta charset="utf-8">',
    "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; style-src 'unsafe-inline'\">",
    '<style>body{font-family:-apple-system,Helvetica,Arial,sans-serif;margin:48px;color:#111}',
    'h1{font-size:18px;margin:0 0 24px}h2{font-size:12px;font-weight:400;color:#666;margin:24px 0 4px}',
    'p.text{font-size:13px;line-height:1.6;white-space:pre-wrap;margin:0}</style>',
    '</head><body>',
    '<h1>dotanote notes</h1>',
    ...sections,
    '</body></html>',
  ].join('');
}

/** `dotanote-notes-YYYY-MM-DD` in local time. */
function notesBaseName(timestamp) {
  return `dotanote-notes-${localDate(timestamp).day}`;
}

/** The first free `<base>.ext`, `<base>-2.ext`, … in the folder. */
function freePath(directory, baseName, extension) {
  for (let index = 1; ; index += 1) {
    const suffix = index === 1 ? '' : `-${index}`;
    const candidate = path.join(directory, `${baseName}${suffix}${extension}`);
    if (!fs.existsSync(candidate)) return candidate;
  }
}

/**
 * Writes one transcript into the export folder.
 *
 * `renderPdf` turns the HTML page into PDF bytes; the main process passes an
 * Electron implementation, tests pass a stub.
 */
async function exportTranscript(request, { directory, renderPdf }) {
  const { format, text, timestamp } = validateExportRequest(request);

  const contents =
    format === 'pdf'
      ? Buffer.from(await renderPdf(htmlOf(text, timestamp)))
      : format === 'markdown'
        ? markdownOf(text, timestamp)
        : plainTextOf(text);

  try {
    fs.mkdirSync(directory, { recursive: true });
    const target = freePath(directory, exportBaseName(timestamp), EXTENSIONS[format]);
    // `wx` fails instead of replacing a file that appeared after the check.
    fs.writeFileSync(target, contents, { flag: 'wx' });
    return { path: target };
  } catch (error) {
    // The system error names local paths; the user gets plain copy and the
    // main process logs the cause.
    throw new Error('The transcript could not be saved in Documents/dotanote.', { cause: error });
  }
}

/**
 * Writes one note, or all of them in one file, where the user chooses.
 *
 * `chooseFile` shows the native Save As dialog for a suggested name and
 * resolves to the chosen path, or null when the user cancels. The renderer
 * never supplies a path: the only place that is written is the one the user
 * picked in that dialog. A cancelled dialog writes nothing.
 */
async function exportNotes(request, { chooseFile, renderPdf, now = Date.now() }) {
  const { format, scope, notes } = validateNotesRequest(request);
  const extension = EXTENSIONS[format];
  const baseName = scope === 'one' ? exportBaseName(notes[0].timestamp) : notesBaseName(now);

  const chosen = await chooseFile({
    defaultName: `${baseName}${extension}`,
    extension: extension.slice(1),
    formatName: FORMAT_NAMES[format],
  });
  if (typeof chosen !== 'string' || chosen === '') return { saved: false };

  try {
    const contents = await contentsOf(format, scope, notes, renderPdf);
    // A name typed without an extension would otherwise save a file no app opens.
    const target = path.extname(chosen) === '' ? `${chosen}${extension}` : chosen;
    fs.writeFileSync(target, contents);
    return { saved: true, path: target };
  } catch (error) {
    throw new Error('The notes could not be saved.', { cause: error });
  }
}

async function contentsOf(format, scope, notes, renderPdf) {
  const [first] = notes;
  if (format === 'pdf') {
    const html = scope === 'one' ? htmlOf(first.text, first.timestamp) : notesHtmlOf(notes);
    return Buffer.from(await renderPdf(html));
  }
  if (format === 'markdown') {
    return scope === 'one' ? markdownOf(first.text, first.timestamp) : notesMarkdownOf(notes);
  }
  return scope === 'one' ? plainTextOf(first.text) : notesPlainTextOf(notes);
}

module.exports = {
  MAX_EXPORT_NOTES,
  MAX_EXPORT_TEXT_LENGTH,
  exportBaseName,
  exportNotes,
  exportTranscript,
  htmlOf,
  markdownOf,
  validateExportRequest,
};
