import { describe, it, expect } from 'vitest';
import * as tableModule from '../../tools/bench/table.mjs';

interface Row {
  file: string;
  model: string;
  language: string;
  audioSeconds: number | null;
  processSeconds: number | null;
  rtf: number | null;
  peakRamMiB: number | null;
  wer: number | null;
  transcript: string | null;
  error: string | null;
}

interface TableModule {
  renderReport(rows: Row[]): string;
  renderModelList(
    entries: { id: string; installed: boolean; totalBytes: number; languages: string[] }[]
  ): string;
  summarizeLanguages(languages: string[]): string;
  SLOW_RTF: number;
}

const table = tableModule as unknown as TableModule;

function row(overrides: Partial<Row> = {}): Row {
  return {
    file: 'es-01.wav',
    model: 'parakeet-ultra-int8',
    language: 'es',
    audioSeconds: 5.34,
    processSeconds: 0.44,
    rtf: 0.0824,
    peakRamMiB: 1582.4,
    wer: 0.0625,
    transcript: 'hola mundo',
    error: null,
    ...overrides,
  };
}

describe('renderReport', () => {
  it('prints an aligned plain-text table, not markdown', () => {
    const report = table.renderReport([
      row(),
      row({ file: 'en-01.wav', model: 'whisper-small-int8', language: 'en' }),
    ]);
    const lines = report.split('\n');

    expect(lines[0]).toMatch(/^file\s+model\s+lang\s+audio s\s+process s\s+RTF\s+peak RAM MiB\s+WER/);
    expect(lines[1]).toMatch(/^-+\s+-+/);
    expect(report).not.toContain('|');

    const header = lines[0];
    expect(lines[2].indexOf('parakeet-ultra-int8')).toBe(header.indexOf('model'));
    expect(lines[3].indexOf('whisper-small-int8')).toBe(header.indexOf('model'));
  });

  it('formats seconds, real-time factor, memory and word error rate', () => {
    const [, , line] = table.renderReport([row()]).split('\n');

    expect(line).toContain('5.34');
    expect(line).toContain('0.44');
    expect(line).toContain('0.082');
    expect(line).toContain('1582');
    expect(line).toContain('6.3%');
  });

  it('shows a dash without a reference text', () => {
    const [, , line] = table.renderReport([row({ wer: null })]).split('\n');

    expect(line).toMatch(/1582\s+-\s*$/);
  });

  it('flags a row slower than half of real time and only that one', () => {
    const lines = table.renderReport([row({ rtf: 0.5 }), row({ rtf: 0.501 })]).split('\n');

    expect(lines[2]).not.toContain('slow');
    expect(lines[3].trimEnd().endsWith('slow')).toBe(true);
    expect(table.SLOW_RTF).toBe(0.5);
  });

  it('marks a failed row and prints the reason instead of a transcript', () => {
    const report = table.renderReport([
      row({
        error: 'Model file missing',
        audioSeconds: null,
        processSeconds: null,
        rtf: null,
        peakRamMiB: null,
        wer: null,
        transcript: null,
      }),
    ]);

    expect(report).toContain('FAILED');
    expect(report).toContain('es-01.wav parakeet-ultra-int8: FAILED: Model file missing');
  });

  it('lists one transcript per row after the table', () => {
    const report = table.renderReport([row({ transcript: 'hola mundo' })]);

    expect(report).toContain('Transcripts\nes-01.wav parakeet-ultra-int8: "hola mundo"');
  });

  it('shortens a long transcript to one line', () => {
    const report = table.renderReport([row({ transcript: `${'palabra '.repeat(60)}\nfin` })]);
    const line = report.split('\n').find((candidate) => candidate.startsWith('es-01.wav parakeet-ultra-int8:'));

    expect(line).toBeDefined();
    expect(line?.endsWith('..."')).toBe(true);
    expect((line ?? '').length).toBeLessThan(200);
  });
});

describe('model list', () => {
  it('summarizes long language lists around es, en and ca', () => {
    const many = ['es', 'en', ...Array.from({ length: 23 }, (_, index) => `x${index}`)];
    const withCatalan = ['ca', 'es', 'en', ...Array.from({ length: 96 }, (_, index) => `y${index}`)];

    expect(table.summarizeLanguages(['en', 'es', 'de', 'fr'])).toBe('en,es,de,fr');
    expect(table.summarizeLanguages(many)).toBe('es,en +23 more; no ca');
    expect(table.summarizeLanguages(withCatalan)).toBe('es,en,ca +96 more');
  });

  it('shows installed, size and languages for each model', () => {
    const output = table.renderModelList([
      { id: 'a-model', installed: true, totalBytes: 10 * 1048576, languages: ['en'] },
      { id: 'b-model', installed: false, totalBytes: 2 * 1048576, languages: ['es', 'en'] },
    ]);
    const lines = output.trimEnd().split('\n');

    expect(lines[0]).toMatch(/^model\s+installed\s+size MiB\s+languages$/);
    expect(lines[2]).toMatch(/^a-model\s+yes\s+10\s+en$/);
    expect(lines[3]).toMatch(/^b-model\s+no\s+2\s+es,en$/);
  });
});
