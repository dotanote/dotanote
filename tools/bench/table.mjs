/** Real-time factor above which a row is flagged as too slow for dictation. */
export const SLOW_RTF = 0.5;

const TRANSCRIPT_LIMIT = 140;

const COLUMNS = [
  { title: 'file', align: 'left' },
  { title: 'model', align: 'left' },
  { title: 'lang', align: 'left' },
  { title: 'audio s', align: 'right' },
  { title: 'process s', align: 'right' },
  { title: 'RTF', align: 'right' },
  { title: 'peak RAM MiB', align: 'right' },
  { title: 'WER', align: 'right' },
  { title: 'note', align: 'left' },
];

function pad(text, width, align) {
  return align === 'right' ? text.padStart(width) : text.padEnd(width);
}

/** Aligns rows of strings under their titles, with two spaces between columns. */
export function renderTable(columns, rows) {
  const widths = columns.map((column, index) =>
    Math.max(column.title.length, ...rows.map((row) => row[index].length))
  );
  const render = (cells) =>
    cells
      .map((cell, index) => pad(cell, widths[index], columns[index].align))
      .join('  ')
      .trimEnd();

  return [
    render(columns.map((column) => column.title)),
    render(widths.map((width) => '-'.repeat(width))),
    ...rows.map(render),
  ].join('\n');
}

function noteOf(result) {
  if (result.error) return 'FAILED';
  return result.rtf > SLOW_RTF ? 'slow' : '';
}

/** The text cells of one result row. */
export function resultCells(result) {
  const failed = Boolean(result.error);
  return [
    result.file,
    result.model,
    result.language,
    result.audioSeconds === null ? '-' : result.audioSeconds.toFixed(2),
    failed ? '-' : result.processSeconds.toFixed(2),
    failed ? '-' : result.rtf.toFixed(3),
    result.peakRamMiB === null ? '-' : result.peakRamMiB.toFixed(0),
    result.wer === null || result.wer === undefined ? '-' : `${(result.wer * 100).toFixed(1)}%`,
    noteOf(result),
  ];
}

function shorten(text) {
  const single = text.replace(/\s+/g, ' ').trim();
  return single.length > TRANSCRIPT_LIMIT ? `${single.slice(0, TRANSCRIPT_LIMIT - 3)}...` : single;
}

/** One line per row with what the model heard (or why it failed). */
export function renderTranscripts(results) {
  return results
    .map((result) => {
      const text = result.error ? `FAILED: ${shorten(result.error)}` : `"${shorten(result.transcript)}"`;
      return `${result.file} ${result.model}: ${text}`;
    })
    .join('\n');
}

/** The full report: the table, then the transcripts. */
export function renderReport(results) {
  const table = renderTable(COLUMNS, results.map(resultCells));
  return `${table}\n\nTranscripts\n${renderTranscripts(results)}\n`;
}

const LIST_COLUMNS = [
  { title: 'model', align: 'left' },
  { title: 'installed', align: 'left' },
  { title: 'size MiB', align: 'right' },
  { title: 'languages', align: 'left' },
];

const FOCUS_LANGUAGES = ['es', 'en', 'ca'];

/** A short language list: the three that matter here plus how many more. */
export function summarizeLanguages(languages) {
  if (languages.length <= 6) return languages.join(',');

  const present = FOCUS_LANGUAGES.filter((code) => languages.includes(code));
  const missing = FOCUS_LANGUAGES.filter((code) => !languages.includes(code));
  const rest = languages.length - present.length;
  const gaps = missing.length > 0 ? `; no ${missing.join(',')}` : '';

  return `${present.join(',')} +${rest} more${gaps}`;
}

/** The `--list` table. */
export function renderModelList(entries) {
  return `${renderTable(
    LIST_COLUMNS,
    entries.map((entry) => [
      entry.id,
      entry.installed ? 'yes' : 'no',
      (entry.totalBytes / 1048576).toFixed(0),
      summarizeLanguages(entry.languages),
    ])
  )}\n`;
}
