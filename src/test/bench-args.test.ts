import { describe, it, expect } from 'vitest';
import * as argsModule from '../../tools/bench/args.mjs';

interface Parsed {
  help: boolean;
  list: boolean;
  json: boolean;
  record: boolean;
  models: string | null;
  lang: string | null;
  seconds: number | null;
  name: string | null;
  download: string | null;
  files: string[];
}

interface ArgsModule {
  parseArgs(argv: string[]): Parsed;
  languageFromFileName(path: string): string;
  UsageError: new (message: string) => Error;
  EXIT: Record<string, number>;
  HELP_TEXT: string;
}

const bench = argsModule as unknown as ArgsModule;

describe('parseArgs', () => {
  it('returns the defaults for an empty command line', () => {
    expect(bench.parseArgs([])).toEqual({
      help: false,
      list: false,
      json: false,
      record: false,
      models: null,
      lang: null,
      seconds: null,
      name: null,
      download: null,
      files: [],
    });
  });

  it('collects the files in order', () => {
    expect(bench.parseArgs(['a.wav', 'b.wav']).files).toEqual(['a.wav', 'b.wav']);
  });

  it('reads flags and options in any order', () => {
    const parsed = bench.parseArgs(['--json', 'x.wav', '--models', 'a,b', '--lang', 'ca']);

    expect(parsed).toMatchObject({ json: true, models: 'a,b', lang: 'ca', files: ['x.wav'] });
  });

  it('accepts the --option=value spelling', () => {
    expect(bench.parseArgs(['--models=a', '--lang=es']).models).toBe('a');
  });

  it('accepts -h and --help', () => {
    expect(bench.parseArgs(['-h']).help).toBe(true);
    expect(bench.parseArgs(['--help']).help).toBe(true);
  });

  it('reads --list and --download', () => {
    expect(bench.parseArgs(['--list']).list).toBe(true);
    expect(bench.parseArgs(['--download', 'all']).download).toBe('all');
  });

  it('reads a recording request', () => {
    const parsed = bench.parseArgs(['--record', '--seconds', '7.5', '--name', 'es-mine']);

    expect(parsed).toMatchObject({ record: true, seconds: 7.5, name: 'es-mine' });
  });

  it.each([
    [['--nope'], /Unknown option --nope/],
    [['--models'], /--models needs a value/],
    [['--models', '--json'], /--models needs a value/],
    [['--lang', 'fr'], /Unknown language "fr"/],
    [['--record', '--seconds', 'abc'], /--seconds must be/],
    [['--record', '--seconds', '0'], /--seconds must be/],
    [['--record', '--seconds', '-3'], /--seconds must be/],
    [['--record', '--seconds', '9999'], /--seconds must be/],
    [['--seconds', '5'], /only work together with --record/],
    [['--name', 'es-mine'], /only work together with --record/],
    [['--record', '--name', '../evil'], /not a plain file name/],
    [['--record', '--name', 'a/b'], /not a plain file name/],
    [['--record', 'a.wav'], /cannot be combined with WAV files/],
  ])('rejects %j', (argv, message) => {
    expect(() => bench.parseArgs(argv)).toThrow(bench.UsageError);
    expect(() => bench.parseArgs(argv)).toThrow(message);
  });
});

describe('languageFromFileName', () => {
  it.each([
    ['samples/es-01.wav', 'es'],
    ['/tmp/en-mine.wav', 'en'],
    ['ca-gracies.wav', 'ca'],
    ['EN_report.wav', 'en'],
    ['recording.wav', 'auto'],
    ['espresso.wav', 'auto'],
    ['/es-folder/talk.wav', 'auto'],
  ])('%s is %s', (path, language) => {
    expect(bench.languageFromFileName(path)).toBe(language);
  });
});

describe('exit codes', () => {
  it('keeps the documented values', () => {
    expect(bench.EXIT).toEqual({ OK: 0, USAGE: 2, INPUT: 3, TRANSCRIPTION: 4, RECORDING: 5 });
  });

  it('documents every exit code in the help', () => {
    for (const line of ['0  ok', '2  bad arguments', '3  no installed model', '4  at least one', '5  recording failed']) {
      expect(bench.HELP_TEXT).toContain(line);
    }
  });
});
