import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  truncateSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as cliModule from '../../tools/bench/cli.mjs';

const require = createRequire(import.meta.url);

interface CatalogModel {
  id: string;
  directoryName: string;
  languages: string[];
  files: { name: string; bytes: number }[];
}

interface Job {
  id: string;
  wavPath: string;
  language: string;
}

interface WorkerRun {
  peakRssMiB: number;
  loadSeconds: number;
  results: {
    id: string;
    transcript?: string;
    audioSeconds?: number;
    processSeconds?: number;
    error?: string;
  }[];
}

interface Deps {
  stdout: (text: string) => void;
  stderr: (text: string) => void;
  roots: string[];
  samplesDirectory: string;
  resultsDirectory: string;
  runModel: (request: { modelId: string; directory: string; jobs: Job[] }) => Promise<WorkerRun>;
  record: (request: { destination: string; seconds: number | null }) => Promise<string>;
  download: (models: CatalogModel[]) => Promise<{ id: string; status: string; error?: string }[]>;
  saveResults: boolean;
}

const { runBench } = cliModule as unknown as {
  runBench: (argv: string[], deps?: Partial<Deps>) => Promise<number>;
};
const { listModels } = require('../../electron/model-catalog.cjs') as {
  listModels: () => CatalogModel[];
};

const ROOT = resolve(__dirname, '..', '..');
const BIN = join(ROOT, 'bin', 'bench');
const FFMPEG = '/usr/local/bin/ffmpeg';

let scratch = '';

beforeEach(() => {
  scratch = mkdtempSync(join(tmpdir(), 'dotanote-bench-test-'));
});

afterEach(() => {
  rmSync(scratch, { recursive: true, force: true });
});

/** A 16 kHz mono 16-bit WAV of silence. */
function writeWav(path: string, seconds = 1, sampleRate = 16000, channels = 1): void {
  const dataBytes = Math.round(seconds * sampleRate) * channels * 2;
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + dataBytes, 4);
  header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * channels * 2, 28);
  header.writeUInt16LE(channels * 2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(dataBytes, 40);
  writeFileSync(path, Buffer.concat([header, Buffer.alloc(dataBytes)]));
}

/** Makes a model look installed: files of the catalog size, without the bytes on disk. */
function installFake(root: string, id: string): CatalogModel {
  const model = listModels().find((entry) => entry.id === id);
  if (!model) throw new Error(`No model ${id}`);
  const directory = join(root, model.directoryName);
  mkdirSync(directory, { recursive: true });
  for (const file of model.files) {
    const path = join(directory, file.name);
    writeFileSync(path, '');
    truncateSync(path, file.bytes);
  }
  return model;
}

function runCli(args: string[], rootsValue: string) {
  const result = spawnSync(process.execPath, [BIN, ...args], {
    encoding: 'utf8',
    input: '',
    env: { ...process.env, DOTANOTE_BENCH_MODEL_ROOTS: rootsValue },
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

describe('bin/bench exit codes', () => {
  let emptyRoot = '';
  beforeEach(() => {
    emptyRoot = join(scratch, 'no-models');
    mkdirSync(emptyRoot);
  });

  it('exits 0 and prints the help', () => {
    const result = runCli(['--help'], emptyRoot);

    expect(result.status).toBe(0);
    expect(result.stdout).toContain('Usage: bench');
    expect(result.stdout).toContain('Exit codes:');
    expect(result.stderr).toBe('');
  });

  it('exits 2 with one line on stderr for an unknown option', () => {
    const result = runCli(['--bogus'], emptyRoot);

    expect(result.status).toBe(2);
    expect(result.stdout).toBe('');
    expect(result.stderr).toBe('bench: Unknown option --bogus. Run "bench --help".\n');
  });

  it('exits 2 for an unknown language, model and for --seconds without --record', () => {
    expect(runCli(['--lang', 'xx'], emptyRoot).status).toBe(2);
    expect(runCli(['--models', 'no-such-model'], emptyRoot).status).toBe(2);
    expect(runCli(['--seconds', '3'], emptyRoot).status).toBe(2);
  });

  it('exits 2 when recording has no way to stop', () => {
    const result = runCli(['--record'], emptyRoot);

    expect(result.status).toBe(2);
    expect(result.stderr).toBe('bench: --record needs --seconds when the input is not a terminal.\n');
  });

  it('exits 3 when an input file is missing', () => {
    const missing = join(scratch, 'missing.wav');
    const result = runCli([missing], emptyRoot);

    expect(result.status).toBe(3);
    expect(result.stdout).toBe('');
    expect(result.stderr).toBe(`bench: Cannot read ${missing}: file missing or not readable.\n`);
  });

  it('exits 3 when no model is installed', () => {
    const wav = join(scratch, 'es-test.wav');
    writeWav(wav);
    const result = runCli([wav], emptyRoot);

    expect(result.status).toBe(3);
    expect(result.stdout).toBe('');
    expect(result.stderr).toContain('skipped parakeet-ultra-int8: not installed');
    expect(result.stderr).toContain('bench: No installed model to run.');
  });

  it('lists every model as not installed in an empty folder', () => {
    const result = runCli(['--list'], emptyRoot);
    const lines = result.stdout.trimEnd().split('\n').slice(2);

    expect(result.status).toBe(0);
    expect(lines).toHaveLength(listModels().length);
    for (const line of lines) expect(line).toMatch(/\sno\s/);
  });

  it('lists the models as JSON', () => {
    const result = runCli(['--list', '--json'], emptyRoot);
    const entries = JSON.parse(result.stdout) as { id: string; installed: boolean }[];

    expect(entries.map((entry) => entry.id)).toEqual(listModels().map((entry) => entry.id));
    expect(entries.every((entry) => !entry.installed)).toBe(true);
  });
});

describe('runBench', () => {
  let roots: string[] = [];
  let samples = '';
  let results = '';
  let out = '';
  let err = '';

  function deps(overrides: Partial<Deps> = {}): Partial<Deps> {
    return {
      stdout: (text) => {
        out += text;
      },
      stderr: (text) => {
        err += text;
      },
      roots,
      samplesDirectory: samples,
      resultsDirectory: results,
      saveResults: false,
      ...overrides,
    };
  }

  /** A worker that answers every job with the same transcript. */
  function worker(transcript: string, processSeconds = 0.1, extra: Partial<WorkerRun['results'][number]> = {}) {
    return (request: { jobs: Job[] }): Promise<WorkerRun> =>
      Promise.resolve({
        peakRssMiB: 900.4,
        loadSeconds: 1,
        results: request.jobs.map((job) => ({
          id: job.id,
          transcript,
          audioSeconds: 2,
          processSeconds,
          ...extra,
        })),
      });
  }

  beforeEach(() => {
    roots = [join(scratch, 'models')];
    samples = join(scratch, 'samples');
    results = join(scratch, 'results');
    mkdirSync(samples);
    out = '';
    err = '';
    installFake(roots[0], 'parakeet-ultra-int8');
  });

  it('prints the table and exits 0', async () => {
    writeWav(join(samples, 'es-01.wav'), 2);
    writeFileSync(join(samples, 'es-01.txt'), 'hola mundo\n');

    const code = await runBench([], deps({ runModel: worker('hola mundo') }));

    expect(code).toBe(0);
    expect(out).toMatch(/es-01\.wav\s+parakeet-ultra-int8\s+es\s+2\.00\s+0\.10\s+0\.050\s+900\s+0\.0%/);
    expect(out).toContain('es-01.wav parakeet-ultra-int8: "hola mundo"');
  });

  it('scores against the sibling .txt and shows a dash without one', async () => {
    writeWav(join(samples, 'en-01.wav'));
    writeWav(join(samples, 'en-02.wav'));
    writeFileSync(join(samples, 'en-01.txt'), 'one two three four');

    const code = await runBench([], deps({ runModel: worker('one two three five') }));
    const lines = out.split('\n');

    expect(code).toBe(0);
    expect(lines.find((line) => line.startsWith('en-01.wav'))).toMatch(/25\.0%/);
    expect(lines.find((line) => line.startsWith('en-02.wav'))).toMatch(/900\s+-\s*$/);
  });

  it('takes the language from --lang, then from the file name, else auto', async () => {
    writeWav(join(samples, 'en-01.wav'));
    writeWav(join(samples, 'plain.wav'));
    const seen: Job[] = [];
    const runModel = (request: { jobs: Job[] }) => {
      seen.push(...request.jobs);
      return worker('x')(request);
    };

    await runBench([], deps({ runModel }));
    expect(seen.map((job) => job.language)).toEqual(['en', 'auto']);

    seen.length = 0;
    await runBench(['--lang', 'ca'], deps({ runModel: worker('x') }));
    out = '';
    await runBench(['--lang', 'es'], deps({ runModel }));
    expect(seen.map((job) => job.language)).toEqual(['es', 'es']);
  });

  it('runs only the requested models and reports the others as skipped', async () => {
    installFake(roots[0], 'whisper-small-int8');
    writeWav(join(samples, 'es-01.wav'));
    const ran: string[] = [];
    const runModel = (request: { modelId: string; jobs: Job[] }) => {
      ran.push(request.modelId);
      return worker('x')(request);
    };

    const code = await runBench(['--models', 'whisper-small'], deps({ runModel }));

    expect(code).toBe(0);
    expect(ran).toEqual(['whisper-small-int8']);
  });

  it('skips the models that are not installed when no list is given', async () => {
    writeWav(join(samples, 'es-01.wav'));

    const code = await runBench([], deps({ runModel: worker('x') }));

    expect(code).toBe(0);
    expect(err).toContain('skipped whisper-small-int8: not installed');
    expect(err).not.toContain('skipped parakeet-ultra-int8');
  });

  it('does not run a model on a language it cannot transcribe', async () => {
    writeWav(join(samples, 'ca-01.wav'));

    const code = await runBench([], deps({ runModel: worker('x') }));

    expect(code).toBe(0);
    expect(err).toContain('skipped parakeet-ultra-int8 on ca-01.wav: no ca support');
    expect(out).toBe('');
  });

  it('flags a slow row in the table', async () => {
    writeWav(join(samples, 'es-01.wav'));

    await runBench([], deps({ runModel: worker('x', 1.5) }));

    expect(out).toMatch(/0\.750\s+900\s+-\s+slow/);
  });

  it('exits 4 when a transcription fails and still prints the others', async () => {
    installFake(roots[0], 'whisper-small-int8');
    writeWav(join(samples, 'es-01.wav'));
    const runModel = (request: { modelId: string; jobs: Job[] }): Promise<WorkerRun> =>
      request.modelId === 'whisper-small-int8'
        ? Promise.reject(new Error('The worker for whisper-small-int8 failed (exit 1).'))
        : worker('hola')(request);

    const code = await runBench([], deps({ runModel }));

    expect(code).toBe(4);
    expect(out).toContain('FAILED');
    expect(out).toContain('es-01.wav whisper-small-int8: FAILED: The worker for whisper-small-int8 failed (exit 1).');
    expect(out).toContain('es-01.wav parakeet-ultra-int8: "hola"');
  });

  it('exits 4 when one file fails inside a worker', async () => {
    writeWav(join(samples, 'es-01.wav'));
    const runModel = (request: { jobs: Job[] }): Promise<WorkerRun> =>
      Promise.resolve({
        peakRssMiB: 1,
        loadSeconds: 1,
        results: request.jobs.map((job) => ({ id: job.id, error: 'decode exploded' })),
      });

    expect(await runBench([], deps({ runModel }))).toBe(4);
    expect(out).toContain('FAILED: decode exploded');
  });

  it('exits 3 when there are no files and no samples', async () => {
    const code = await runBench([], deps({ runModel: worker('x') }));

    expect(code).toBe(3);
    expect(err).toMatch(/^bench: No WAV files given and none found in /);
  });

  it('exits 3 without running anything when a file is missing', async () => {
    let called = false;
    const runModel = (request: { jobs: Job[] }) => {
      called = true;
      return worker('x')(request);
    };

    const code = await runBench([join(scratch, 'nope.wav')], deps({ runModel }));

    expect(code).toBe(3);
    expect(called).toBe(false);
  });

  it('writes machine-readable JSON with --json', async () => {
    writeWav(join(samples, 'es-01.wav'));

    const code = await runBench(['--json'], deps({ runModel: worker('hola', 0.2) }));
    const report = JSON.parse(out) as { results: { model: string; rtf: number; wer: number | null }[] };

    expect(code).toBe(0);
    expect(report.results).toHaveLength(1);
    expect(report.results[0]).toMatchObject({ model: 'parakeet-ultra-int8', wer: null });
    expect(report.results[0].rtf).toBeCloseTo(0.1);
  });

  it('saves the results under the results folder', async () => {
    writeWav(join(samples, 'es-01.wav'));

    await runBench([], deps({ runModel: worker('x'), saveResults: true }));

    const files = readdirSync(results);
    expect(files).toHaveLength(1);
    expect(files[0]).toMatch(/^bench-.*\.json$/);
    expect(JSON.parse(readFileSync(join(results, files[0]), 'utf8'))).toHaveProperty('results');
  });

  it('exits 5 when the recording fails and runs nothing', async () => {
    let called = false;
    const code = await runBench(
      ['--record', '--seconds', '1', '--name', 'es-mine'],
      deps({
        record: () => Promise.reject(new Error('Recording failed: Operation not permitted.')),
        runModel: (request) => {
          called = true;
          return worker('x')(request);
        },
      })
    );

    expect(code).toBe(5);
    expect(err).toBe('bench: Recording failed: Operation not permitted.\n');
    expect(called).toBe(false);
  });

  it('records into samples/<name>.wav and benches that file', async () => {
    const seen: { destination: string; seconds: number | null }[] = [];
    const jobs: Job[] = [];

    const code = await runBench(
      ['--record', '--seconds', '4', '--name', 'es-mine'],
      deps({
        record: (request) => {
          seen.push(request);
          writeWav(request.destination);
          return Promise.resolve(request.destination);
        },
        runModel: (request) => {
          jobs.push(...request.jobs);
          return worker('x')(request);
        },
      })
    );

    expect(code).toBe(0);
    expect(seen).toEqual([expect.objectContaining({ destination: join(samples, 'es-mine.wav'), seconds: 4 })]);
    expect(jobs.map((job) => job.language)).toEqual(['es']);
  });

  it('exits 3 and reports a failed download', async () => {
    const code = await runBench(
      ['--download', 'whisper-small'],
      deps({
        download: () =>
          Promise.resolve([{ id: 'whisper-small-int8', status: 'failed', error: 'HTTP 500' }]),
      })
    );

    expect(code).toBe(3);
    expect(err).toBe('bench: skipped whisper-small-int8 after 3 failed downloads: HTTP 500\n');
  });

  it('downloads the requested models and stops without running the bench', async () => {
    let requested: string[] = [];
    const code = await runBench(
      ['--download', 'whisper-small,canary'],
      deps({
        download: (models) => {
          requested = models.map((model) => model.id);
          return Promise.resolve(models.map((model) => ({ id: model.id, status: 'downloaded' })));
        },
        runModel: () => Promise.reject(new Error('must not run')),
      })
    );

    expect(code).toBe(0);
    expect(requested).toEqual(['whisper-small-int8', 'canary-180m-flash-int8']);
  });
});

describe.skipIf(!existsSync(FFMPEG))('conversion', () => {
  it('converts a stereo 44.1 kHz file before it reaches the worker and keeps the original', async () => {
    const root = join(scratch, 'models');
    installFake(root, 'parakeet-ultra-int8');
    const input = join(scratch, 'en-stereo.wav');
    writeWav(input, 1, 44100, 2);
    const before = readFileSync(input);
    const jobs: Job[] = [];
    let out = '';

    const code = await runBench(['--models', 'parakeet-ultra-int8', input], {
      stdout: (text) => {
        out += text;
      },
      stderr: () => undefined,
      roots: [root],
      saveResults: false,
      runModel: (request) => {
        jobs.push(...request.jobs);
        const header = readFileSync(request.jobs[0].wavPath).subarray(0, 44);
        expect(header.readUInt16LE(22)).toBe(1);
        expect(header.readUInt32LE(24)).toBe(16000);
        return Promise.resolve({
          peakRssMiB: 1,
          loadSeconds: 0,
          results: request.jobs.map((job) => ({ id: job.id, transcript: 'x', audioSeconds: 1, processSeconds: 0.1 })),
        });
      },
    });

    expect(code).toBe(0);
    expect(jobs[0].wavPath).not.toBe(input);
    expect(out).toContain('en-stereo.wav');
    expect(readFileSync(input).equals(before)).toBe(true);
  });

  it('exits 3 for a file ffmpeg cannot decode', async () => {
    const root = join(scratch, 'models');
    installFake(root, 'parakeet-ultra-int8');
    const input = join(scratch, 'broken.wav');
    writeFileSync(input, 'this is not audio');
    let err = '';

    const code = await runBench([input], {
      stdout: () => undefined,
      stderr: (text) => {
        err += text;
      },
      roots: [root],
      saveResults: false,
    });

    expect(code).toBe(3);
    expect(err).toMatch(/^bench: Cannot convert .*broken\.wav/);
  });
});
