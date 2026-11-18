'use strict';

/**
 * Auto-export of new transcripts (General → Auto-Export, desktop).
 *
 * The renderer sends only the format, the text and the transcript date. The
 * folder, the file name and the file contents are decided here, so a
 * compromised renderer cannot choose where to write.
 */

const fs = require('node:fs');
const path = require('node:path');

const EXTENSIONS = { markdown: '.md', txt: '.txt', pdf: '.pdf' };

/** A dictation never gets near this; it bounds what one request can write. */
const MAX_EXPORT_TEXT_LENGTH = 1_000_000;

function validateExportRequest(request) {
  const format = request?.format;
  if (typeof format !== 'string' || !Object.hasOwn(EXTENSIONS, format)) {
    throw new Error('Unsupported export format.');
  }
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

module.exports = {
  MAX_EXPORT_TEXT_LENGTH,
  exportBaseName,
  exportTranscript,
  htmlOf,
  markdownOf,
  validateExportRequest,
};
