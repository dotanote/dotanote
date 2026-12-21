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
  MAX_EXPORT_NOTES: number;
  exportNotes(
    request: unknown,
    options: {
      chooseFile: (suggestion: SaveSuggestion) => Promise<string | null>;
      renderPdf: (html: string) => Promise<Uint8Array>;
      now?: number;
    }
  ): Promise<{ saved: false } | { saved: true; path: string }>;
}

interface SaveSuggestion {
  defaultName: string;
  extension: string;
  formatName: string;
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

const LATER = new Date(2026, 10, 19, 18, 30, 0).getTime();
const NOW = new Date(2026, 11, 21, 12, 0, 0).getTime();

function chooser(target: string | null) {
  const calls: SaveSuggestion[] = [];
  return {
    calls,
    chooseFile: (suggestion: SaveSuggestion) => {
      calls.push(suggestion);
      return Promise.resolve(target);
    },
  };
}

describe('exporting notes through the Save As dialog', () => {
  it('writes one note as Markdown where the user chose, suggesting the transcript name', async () => {
    const target = join(scratchDir(), 'chosen.md');
    const { calls, chooseFile } = chooser(target);

    const result = await service.exportNotes(
      { format: 'markdown', scope: 'one', notes: [{ text: 'Hola mundo', timestamp: TIMESTAMP }] },
      { chooseFile, renderPdf: noPdf, now: NOW }
    );

    expect(result).toEqual({ saved: true, path: target });
    expect(calls).toEqual([
      { defaultName: 'dotanote-2026-11-18-090507.md', extension: 'md', formatName: 'Markdown' },
    ]);
    expect(readFileSync(target, 'utf8')).toBe(
      '# dotanote transcript\n\nRecorded 2026-11-18 09:05\n\nHola mundo\n'
    );
  });

  it('writes one note as plain text', async () => {
    const target = join(scratchDir(), 'chosen.txt');
    const { calls, chooseFile } = chooser(target);

    await service.exportNotes(
      { format: 'txt', scope: 'one', notes: [{ text: 'Hola mundo', timestamp: TIMESTAMP }] },
      { chooseFile, renderPdf: noPdf, now: NOW }
    );

    expect(calls[0]).toEqual({
      defaultName: 'dotanote-2026-11-18-090507.txt',
      extension: 'txt',
      formatName: 'Plain text',
    });
    expect(readFileSync(target, 'utf8')).toBe('Hola mundo\n');
  });

  it('writes every note into one Markdown file, in the order received, each with its date', async () => {
    const target = join(scratchDir(), 'all.md');
    const { calls, chooseFile } = chooser(target);

    await service.exportNotes(
      {
        format: 'markdown',
        scope: 'all',
        notes: [
          { text: 'second note', timestamp: LATER },
          { text: 'first\nnote', timestamp: TIMESTAMP },
        ],
      },
      { chooseFile, renderPdf: noPdf, now: NOW }
    );

    expect(calls[0].defaultName).toBe('dotanote-notes-2026-12-21.md');
    expect(readFileSync(target, 'utf8')).toBe(
      '# dotanote notes\n\n## 2026-11-19 18:30\n\nsecond note\n\n## 2026-11-18 09:05\n\nfirst\nnote\n'
    );
  });

  it('writes every note into one plain text file separated by a blank line', async () => {
    const target = join(scratchDir(), 'all.txt');
    const { chooseFile } = chooser(target);

    await service.exportNotes(
      {
        format: 'txt',
        scope: 'all',
        notes: [
          { text: 'second note', timestamp: LATER },
          { text: 'first note', timestamp: TIMESTAMP },
        ],
      },
      { chooseFile, renderPdf: noPdf, now: NOW }
    );

    expect(readFileSync(target, 'utf8')).toBe(
      '2026-11-19 18:30\nsecond note\n\n2026-11-18 09:05\nfirst note\n'
    );
  });

  it('renders every note into one PDF from escaped HTML', async () => {
    const target = join(scratchDir(), 'all.pdf');
    const { calls, chooseFile } = chooser(target);
    let rendered = '';

    await service.exportNotes(
      {
        format: 'pdf',
        scope: 'all',
        notes: [
          { text: '<b>bold</b> & more', timestamp: LATER },
          { text: 'plain', timestamp: TIMESTAMP },
        ],
      },
      {
        chooseFile,
        renderPdf: (html) => {
          rendered = html;
          return Promise.resolve(new TextEncoder().encode('%PDF-all'));
        },
        now: NOW,
      }
    );

    expect(calls[0]).toEqual({
      defaultName: 'dotanote-notes-2026-12-21.pdf',
      extension: 'pdf',
      formatName: 'PDF',
    });
    expect(readFileSync(target, 'utf8')).toBe('%PDF-all');
    expect(rendered).toContain('&lt;b&gt;bold&lt;/b&gt; &amp; more');
    expect(rendered).not.toContain('<b>');
    expect(rendered.indexOf('2026-11-19 18:30')).toBeLessThan(rendered.indexOf('2026-11-18 09:05'));
  });

  it('adds the extension when the chosen name has none', async () => {
    const directory = scratchDir();
    const { chooseFile } = chooser(join(directory, 'my notes'));

    const result = await service.exportNotes(
      { format: 'txt', scope: 'one', notes: [{ text: 'hi', timestamp: TIMESTAMP }] },
      { chooseFile, renderPdf: noPdf, now: NOW }
    );

    expect(result).toEqual({ saved: true, path: join(directory, 'my notes.txt') });
    expect(readdirSync(directory)).toEqual(['my notes.txt']);
  });

  it('replaces the file the user chose to overwrite', async () => {
    const target = join(scratchDir(), 'chosen.txt');
    writeFileSync(target, 'earlier');
    const { chooseFile } = chooser(target);

    await service.exportNotes(
      { format: 'txt', scope: 'one', notes: [{ text: 'later', timestamp: TIMESTAMP }] },
      { chooseFile, renderPdf: noPdf, now: NOW }
    );

    expect(readFileSync(target, 'utf8')).toBe('later\n');
  });

  it('writes nothing and renders nothing when the dialog is cancelled', async () => {
    const directory = scratchDir();
    const { chooseFile } = chooser(null);

    const result = await service.exportNotes(
      { format: 'pdf', scope: 'one', notes: [{ text: 'hi', timestamp: TIMESTAMP }] },
      { chooseFile, renderPdf: noPdf, now: NOW }
    );

    expect(result).toEqual({ saved: false });
    expect(readdirSync(directory)).toEqual([]);
  });

  it('explains a failed write without exposing the system error', async () => {
    const blocker = join(scratchDir(), 'not-a-folder');
    writeFileSync(blocker, 'a file where the folder should be');
    const { chooseFile } = chooser(join(blocker, 'notes.txt'));

    await expect(
      service.exportNotes(
        { format: 'txt', scope: 'one', notes: [{ text: 'hi', timestamp: TIMESTAMP }] },
        { chooseFile, renderPdf: noPdf, now: NOW }
      )
    ).rejects.toThrow(/^The notes could not be saved\.$/);
  });

  describe('rejects an invalid request before opening the dialog', () => {
    const note = { text: 'hi', timestamp: TIMESTAMP };
    const cases: [string, unknown, string][] = [
      ['an unknown format', { format: 'exe', scope: 'one', notes: [note] }, 'Unsupported export format.'],
      ['a missing request', null, 'Unsupported export format.'],
      ['an unknown scope', { format: 'txt', scope: 'some', notes: [note] }, 'Unsupported export scope.'],
      ['no notes', { format: 'txt', scope: 'all', notes: [] }, 'There are no notes to export.'],
      ['notes that are not a list', { format: 'txt', scope: 'all', notes: 'hi' }, 'There are no notes to export.'],
      ['two notes for one', { format: 'txt', scope: 'one', notes: [note, note] }, 'One note was expected.'],
      [
        'a note without text',
        { format: 'txt', scope: 'one', notes: [{ text: 5, timestamp: TIMESTAMP }] },
        'The transcript to export is missing.',
      ],
      [
        'a bad date',
        { format: 'txt', scope: 'one', notes: [{ text: 'hi', timestamp: Number.POSITIVE_INFINITY }] },
        'The transcript date is invalid.',
      ],
      [
        'a note that is too long',
        {
          format: 'txt',
          scope: 'one',
          notes: [{ text: 'a'.repeat(service.MAX_EXPORT_TEXT_LENGTH + 1), timestamp: TIMESTAMP }],
        },
        'The transcript is too long to export.',
      ],
    ];

    it.each(cases)('%s', async (_name, request, message) => {
      const directory = scratchDir();
      const { calls, chooseFile } = chooser(join(directory, 'out.txt'));

      await expect(
        service.exportNotes(request, { chooseFile, renderPdf: noPdf, now: NOW })
      ).rejects.toThrow(message);
      expect(calls).toEqual([]);
      expect(readdirSync(directory)).toEqual([]);
    });

    it('too many notes', async () => {
      const directory = scratchDir();
      const { calls, chooseFile } = chooser(join(directory, 'out.txt'));
      const notes = Array.from({ length: service.MAX_EXPORT_NOTES + 1 }, () => ({
        text: 'x',
        timestamp: TIMESTAMP,
      }));

      await expect(
        service.exportNotes({ format: 'txt', scope: 'all', notes }, { chooseFile, renderPdf: noPdf, now: NOW })
      ).rejects.toThrow('There are too many notes to export.');
      expect(calls).toEqual([]);
      expect(readdirSync(directory)).toEqual([]);
    });
  });
});
