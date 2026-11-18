import { createRequire } from 'node:module';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it, expect, afterEach } from 'vitest';

import { exportContent, exportFileName } from '../lib/export';

const require = createRequire(import.meta.url);

interface ExportRequest {
  format: string;
  text: string;
  timestamp: number;
}

interface ExportServiceModule {
  MAX_EXPORT_TEXT_LENGTH: number;
  validateExportRequest(request: unknown): ExportRequest;
  exportBaseName(timestamp: number): string;
  markdownOf(text: string, timestamp: number): string;
  htmlOf(text: string, timestamp: number): string;
  exportTranscript(
    request: unknown,
    options: { directory: string; renderPdf: (html: string) => Promise<Uint8Array> }
  ): Promise<{ path: string }>;
}

const service = require('../../electron/export-service.cjs') as ExportServiceModule;

// 2026-11-18 09:05:07 local time.
const TIMESTAMP = new Date(2026, 10, 18, 9, 5, 7).getTime();

const scratch: string[] = [];

function scratchDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'dotanote-export-'));
  scratch.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const noPdf = () => Promise.reject(new Error('no PDF expected'));

describe('export request validation', () => {
  it('accepts the three formats', () => {
    for (const format of ['markdown', 'txt', 'pdf']) {
      expect(service.validateExportRequest({ format, text: 'hi', timestamp: TIMESTAMP })).toEqual({
        format,
        text: 'hi',
        timestamp: TIMESTAMP,
      });
    }
  });

  it('rejects an unknown format, a missing text and a bad timestamp', () => {
    expect(() =>
      service.validateExportRequest({ format: 'exe', text: 'hi', timestamp: TIMESTAMP })
    ).toThrow('Unsupported export format.');
    expect(() =>
      service.validateExportRequest({ format: 'txt', text: 42, timestamp: TIMESTAMP })
    ).toThrow('The transcript to export is missing.');
    expect(() =>
      service.validateExportRequest({ format: 'txt', text: 'hi', timestamp: Number.NaN })
    ).toThrow('The transcript date is invalid.');
    expect(() => service.validateExportRequest(null)).toThrow('Unsupported export format.');
  });

  it('rejects a timestamp outside the range of dates', () => {
    expect(() =>
      service.validateExportRequest({ format: 'txt', text: 'hi', timestamp: 1e300 })
    ).toThrow('The transcript date is invalid.');
  });

  it('rejects a transcript that is too long', () => {
    const text = 'a'.repeat(service.MAX_EXPORT_TEXT_LENGTH + 1);
    expect(() =>
      service.validateExportRequest({ format: 'txt', text, timestamp: TIMESTAMP })
    ).toThrow('The transcript is too long to export.');
  });
});

describe('exported files', () => {
  it('names files after the transcript date only', () => {
    expect(service.exportBaseName(TIMESTAMP)).toBe('dotanote-2026-11-18-090507');
  });

  it('writes Markdown into the export folder', async () => {
    const directory = scratchDir();

    const { path } = await service.exportTranscript(
      { format: 'markdown', text: 'Hola mundo', timestamp: TIMESTAMP },
      { directory, renderPdf: noPdf }
    );

    expect(path).toBe(join(directory, 'dotanote-2026-11-18-090507.md'));
    expect(readFileSync(path, 'utf8')).toBe(
      '# dotanote transcript\n\nRecorded 2026-11-18 09:05\n\nHola mundo\n'
    );
  });

  it('writes plain text', async () => {
    const directory = scratchDir();

    const { path } = await service.exportTranscript(
      { format: 'txt', text: 'Hola mundo', timestamp: TIMESTAMP },
      { directory, renderPdf: noPdf }
    );

    expect(readFileSync(path, 'utf8')).toBe('Hola mundo\n');
  });

  it('never overwrites an earlier export', async () => {
    const directory = scratchDir();
    writeFileSync(join(directory, 'dotanote-2026-11-18-090507.txt'), 'earlier');

    const { path } = await service.exportTranscript(
      { format: 'txt', text: 'later', timestamp: TIMESTAMP },
      { directory, renderPdf: noPdf }
    );

    expect(path).toBe(join(directory, 'dotanote-2026-11-18-090507-2.txt'));
    expect(readFileSync(join(directory, 'dotanote-2026-11-18-090507.txt'), 'utf8')).toBe('earlier');
  });

  it('creates the export folder when it is missing', async () => {
    const directory = join(scratchDir(), 'nested', 'dotanote');

    await service.exportTranscript(
      { format: 'txt', text: 'hi', timestamp: TIMESTAMP },
      { directory, renderPdf: noPdf }
    );

    expect(readdirSync(directory)).toEqual(['dotanote-2026-11-18-090507.txt']);
  });

  it('renders PDF from escaped HTML', async () => {
    const directory = scratchDir();
    let rendered = '';

    const { path } = await service.exportTranscript(
      { format: 'pdf', text: '<script>alert(1)</script> & "quotes"', timestamp: TIMESTAMP },
      {
        directory,
        renderPdf: (html) => {
          rendered = html;
          return Promise.resolve(new TextEncoder().encode('%PDF-test'));
        },
      }
    );

    expect(path).toBe(join(directory, 'dotanote-2026-11-18-090507.pdf'));
    expect(readFileSync(path, 'utf8')).toBe('%PDF-test');
    expect(rendered).toContain('&lt;script&gt;alert(1)&lt;/script&gt; &amp; &quot;quotes&quot;');
    expect(rendered).not.toContain('<script>');
  });

  it('explains a failed write without exposing the system error', async () => {
    const blocker = join(scratchDir(), 'not-a-folder');
    writeFileSync(blocker, 'a file where the folder should be');

    await expect(
      service.exportTranscript(
        { format: 'txt', text: 'hi', timestamp: TIMESTAMP },
        { directory: join(blocker, 'dotanote'), renderPdf: noPdf }
      )
    ).rejects.toThrow(/^The transcript could not be saved in Documents\/dotanote\.$/);
  });

  it('writes nothing for an invalid request', async () => {
    const directory = scratchDir();

    await expect(
      service.exportTranscript(
        { format: '../evil', text: 'hi', timestamp: TIMESTAMP },
        { directory, renderPdf: noPdf }
      )
    ).rejects.toThrow('Unsupported export format.');
    expect(readdirSync(directory)).toEqual([]);
  });
});

describe('the web export matches the desktop export', () => {
  it('uses the same names and contents', () => {
    expect(exportFileName(TIMESTAMP, 'markdown')).toBe('dotanote-2026-11-18-090507.md');
    expect(exportFileName(TIMESTAMP, 'txt')).toBe('dotanote-2026-11-18-090507.txt');
    expect(exportContent('Hola mundo', TIMESTAMP, 'markdown')).toBe(
      service.markdownOf('Hola mundo', TIMESTAMP)
    );
    expect(exportContent('Hola mundo', TIMESTAMP, 'txt')).toBe('Hola mundo\n');
  });
});
