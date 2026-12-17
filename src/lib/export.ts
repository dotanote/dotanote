import { DesktopBridge, GeneralSettings } from '../types';

/**
 * Auto-export of new transcripts (General → Auto-Export).
 *
 * The desktop app writes the file in the main process
 * (`electron/export-service.cjs`); the web app downloads Markdown or text.
 * Both produce the same names and contents.
 */

export type ExportFormat = Exclude<GeneralSettings['autoExportFormat'], 'none'>;

const EXTENSIONS: Record<ExportFormat, string> = { markdown: '.md', txt: '.txt', pdf: '.pdf' };

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

function localDate(timestamp: number) {
  const date = new Date(timestamp);
  return {
    day: `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`,
    hours: pad(date.getHours()),
    minutes: pad(date.getMinutes()),
    seconds: pad(date.getSeconds()),
  };
}

export function exportFileName(timestamp: number, format: ExportFormat): string {
  const { day, hours, minutes, seconds } = localDate(timestamp);
  return `dotanote-${day}-${hours}${minutes}${seconds}${EXTENSIONS[format]}`;
}

export function exportContent(
  text: string,
  timestamp: number,
  format: Exclude<ExportFormat, 'pdf'>
): string {
  if (format === 'txt') return `${text}\n`;

  const { day, hours, minutes } = localDate(timestamp);
  return `# dotanote transcript\n\nRecorded ${day} ${hours}:${minutes}\n\n${text}\n`;
}

/** The formats this build can export; PDF needs the desktop app. */
export function availableExportFormats(isDesktop: boolean): ExportFormat[] {
  return isDesktop ? ['markdown', 'txt', 'pdf'] : ['markdown', 'txt'];
}

function download(fileName: string, contents: string, type: string): void {
  const url = URL.createObjectURL(new Blob([contents], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
}

/**
 * Exports one new transcript in the chosen format.
 *
 * Returns where it went (a path on desktop, a file name on the web), or null
 * when nothing was exported.
 */
export async function autoExport(
  text: string,
  timestamp: number,
  format: GeneralSettings['autoExportFormat'],
  bridge: DesktopBridge | null
): Promise<string | null> {
  if (format === 'none') return null;

  if (bridge) {
    const { path } = await bridge.exportTranscript({ format, text, timestamp });
    return path;
  }

  if (format === 'pdf') return null;

  const fileName = exportFileName(timestamp, format);
  download(
    fileName,
    exportContent(text, timestamp, format),
    format === 'markdown' ? 'text/markdown' : 'text/plain'
  );
  return fileName;
}
