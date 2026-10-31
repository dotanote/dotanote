#!/usr/bin/env node

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const {
  createRecognizer,
  describeModel,
  transcribeSamples,
} = require('./transcription.cjs');
const sherpa = require('sherpa-onnx-node');

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const MODEL_DIR = path.join(
  ROOT,
  'models',
  'sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8',
);
const SPANISH_WAV = path.join(ROOT, 'recordings', 'spanish-30s.wav');
const WORKER_MARKER = '__BENCH_RESULT__';
const DEFAULT_THREADS = [1, 2, 4, 6];

function parseArgs(argv) {
  const worker = argv.includes('--worker');
  const threadsIndex = argv.indexOf('--threads');
  const threadsArg = threadsIndex >= 0 ? argv[threadsIndex + 1] : undefined;
  const parsedThreads = threadsArg
    ? threadsArg.split(',').map((value) => Number.parseInt(value, 10))
    : DEFAULT_THREADS;

  if (parsedThreads.some((value) => !Number.isInteger(value) || value < 1)) {
    throw new Error(`Invalid --threads value: ${threadsArg}`);
  }

  return {
    worker,
    threads: parsedThreads,
  };
}

function listAudioFiles() {
  const bundledDirectory = path.join(MODEL_DIR, 'test_wavs');
  const bundled = fs
    .readdirSync(bundledDirectory)
    .filter((name) => name.toLowerCase().endsWith('.wav'))
    .sort()
    .map((name) => path.join(bundledDirectory, name));

  if (!fs.existsSync(SPANISH_WAV)) {
    throw new Error(
      `Missing Spanish clip: ${SPANISH_WAV}\n` +
        'Generate it with the exact say/afconvert commands in README.md.',
    );
  }

  return [...bundled, SPANISH_WAV];
}

async function runWorker(threads) {
  const child = spawn(
    process.execPath,
    [fileURLToPath(import.meta.url), '--worker', '--threads', String(threads)],
    {
      cwd: ROOT,
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );

  let stdout = '';
  let stderr = '';
  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  child.stdout.on('data', (chunk) => {
    stdout += chunk;
  });
  child.stderr.on('data', (chunk) => {
    stderr += chunk;
  });

  const exitCode = await new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('close', resolve);
  });

  if (exitCode !== 0) {
    throw new Error(
      `Benchmark worker for ${threads} thread(s) exited ${exitCode}.\n${stderr}`,
    );
  }

  const markerLine = stdout
    .split(/\r?\n/)
    .find((line) => line.startsWith(WORKER_MARKER));
  if (!markerLine) {
    throw new Error(
      `Benchmark worker for ${threads} thread(s) returned no result.\n${stdout}\n${stderr}`,
    );
  }

  try {
    return JSON.parse(markerLine.slice(WORKER_MARKER.length));
  } catch (error) {
    throw new Error(
      `Benchmark worker for ${threads} thread(s) returned invalid JSON: ${error.message}`,
      { cause: error },
    );
  }
}

function benchmarkInWorker(threads) {
  const files = listAudioFiles();
  const loadStartedAt = performance.now();
  const recognizer = createRecognizer({
    numThreads: threads,
    decodingMethod: 'greedy_search',
  });
  const modelLoadMs = performance.now() - loadStartedAt;
  const results = [];

  for (const [index, file] of files.entries()) {
    const wave = sherpa.readWave(file);
    const result = transcribeSamples(wave.samples, wave.sampleRate, {
      recognizer,
    });
    results.push({
      file: path.relative(ROOT, file),
      durationSeconds: result.durationSeconds,
      transcriptionMs: result.elapsedMs,
      realTimeFactor: result.elapsedMs / 1000 / result.durationSeconds,
      coldStart: index === 0,
      text: result.text,
    });
  }

  const usage = process.resourceUsage();
  return {
    threads,
    modelLoadMs,
    peakRssBytes: usage.maxRSS * 1024,
    finalRssBytes: process.memoryUsage().rss,
    results,
  };
}

function formatMiB(bytes) {
  return (bytes / (1024 * 1024)).toFixed(1);
}

function formatSeconds(milliseconds) {
  return (milliseconds / 1000).toFixed(3);
}

function printTable(result) {
  console.log(`\nthreads=${result.threads}`);
  console.log(`model_load_s=${formatSeconds(result.modelLoadMs)}`);
  console.log(`peak_rss_mib=${formatMiB(result.peakRssBytes)}`);
  console.log('audio | duration_s | transcription_s | RTF | cold_start');
  for (const row of result.results) {
    console.log(
      [
        row.file,
        row.durationSeconds.toFixed(3),
        formatSeconds(row.transcriptionMs),
        row.realTimeFactor.toFixed(3),
        row.coldStart ? 'yes' : 'no',
      ].join(' | '),
    );
  }

  const spanish = result.results.find((row) => row.file.endsWith('spanish-30s.wav'));
  console.log(`spanish_transcript=${spanish?.text ?? ''}`);
}

async function main() {
  const { worker, threads } = parseArgs(process.argv.slice(2));

  if (worker) {
    const result = await benchmarkInWorker(threads[0]);
    process.stdout.write(`${WORKER_MARKER}${JSON.stringify(result)}\n`);
    return;
  }

  const model = describeModel();
  console.log('sherpa-onnx-node_version=' + require('sherpa-onnx-node/package.json').version);
  console.log(`model_dir=${model.modelDir}`);
  console.log(
    `runtime_model_apparent_mib=${formatMiB(model.runtime.apparentBytes)} ` +
      `runtime_model_disk_mib=${formatMiB(model.runtime.diskBytes)} ` +
      `runtime_files=${model.runtime.fileCount}`,
  );
  console.log(
    `model_bundle_apparent_mib=${formatMiB(model.bundle.apparentBytes)} ` +
      `model_bundle_disk_mib=${formatMiB(model.bundle.diskBytes)} ` +
      `bundle_files=${model.bundle.fileCount}`,
  );
  console.log(
    'note=transcription_s covers stream creation, waveform acceptance, and decoding; ' +
      'the first file is a cold-start inference.',
  );

  for (const threadCount of threads) {
    const result = await runWorker(threadCount);
    printTable(result);
  }
}

main().catch((error) => {
  console.error(error?.stack ?? error);
  process.exitCode = 1;
});
