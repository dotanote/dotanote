#!/usr/bin/env node

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const loadModule = createRequire(import.meta.url);
const sherpa = loadModule('sherpa-onnx-node');

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const SPANISH_WAV = path.join(ROOT, 'recordings', 'spanish-30s.wav');
const WORKER_MARKER = '__BENCH_MODELS_RESULT__';
const NUM_THREADS = 4;
const SAMPLE_RATE = 16000;
const FEATURE_DIM = 128;
const DEFAULT_STREAM_CHUNK_MS = 100;

const MODEL_SPECS = {
  v3: {
    directory: 'sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8',
    kind: 'offline',
  },
  ultra: {
    directory:
      'parakeet-ultra-int8-tpmaerk-b86784a3a5356cbd126f710b61cd90c5fe5898f1',
    kind: 'offline',
  },
  nemotron: {
    directory:
      'sherpa-onnx-nemotron-3.5-asr-streaming-0.6b-560ms-int8-2026-06-11',
    kind: 'streaming',
  },
};

function readOption(argv, name) {
  const index = argv.indexOf(name);
  if (index === -1) {
    return undefined;
  }

  const value = argv[index + 1];
  if (!value || value.startsWith('--')) {
    throw new Error(`Missing value for ${name}`);
  }

  return value;
}

function parseArgs(argv) {
  const model = readOption(argv, '--model');
  if (!model || !(model in MODEL_SPECS)) {
    throw new Error('--model must be one of: v3, ultra, nemotron');
  }

  const runsValue = readOption(argv, '--runs') ?? '3';
  const runs = Number.parseInt(runsValue, 10);
  if (!Number.isInteger(runs) || runs < 1) {
    throw new Error(`Invalid --runs value: ${runsValue}`);
  }

  const language = readOption(argv, '--language') ?? 'es';
  if (!['es', 'auto'].includes(language)) {
    throw new Error('--language must be es or auto');
  }

  const chunkMsValue = readOption(argv, '--chunk-ms') ?? String(DEFAULT_STREAM_CHUNK_MS);
  const chunkMs = Number.parseInt(chunkMsValue, 10);
  if (!Number.isInteger(chunkMs) || chunkMs < 100 || chunkMs > 560) {
    throw new Error(`Invalid --chunk-ms value: ${chunkMsValue}`);
  }

  const worker = argv.includes('--worker');
  const runValue = readOption(argv, '--run');
  const run = runValue === undefined ? 1 : Number.parseInt(runValue, 10);
  if (!Number.isInteger(run) || run < 1) {
    throw new Error(`Invalid --run value: ${runValue}`);
  }

  return { model, runs, language, chunkMs, worker, run };
}

function modelPaths(model) {
  const directory = path.join(ROOT, 'models', MODEL_SPECS[model].directory);
  const paths = {
    directory,
    encoder: path.join(directory, 'encoder.int8.onnx'),
    decoder: path.join(directory, 'decoder.int8.onnx'),
    joiner: path.join(directory, 'joiner.int8.onnx'),
    tokens: path.join(directory, 'tokens.txt'),
  };

  for (const filePath of Object.values(paths).filter((value) =>
    value.endsWith('.onnx') || value.endsWith('.txt'),
  )) {
    if (!fs.existsSync(filePath)) {
      throw new Error(`Missing model file: ${filePath}`);
    }
  }

  return paths;
}

function createRecognizer(model, paths) {
  const config = {
    featConfig: {
      sampleRate: SAMPLE_RATE,
      featureDim: FEATURE_DIM,
    },
    modelConfig: {
      transducer: {
        encoder: paths.encoder,
        decoder: paths.decoder,
        joiner: paths.joiner,
      },
      tokens: paths.tokens,
      numThreads: NUM_THREADS,
      provider: 'cpu',
      modelType: 'nemo_transducer',
    },
    decodingMethod: 'greedy_search',
  };

  if (MODEL_SPECS[model].kind === 'streaming') {
    return new sherpa.OnlineRecognizer(config);
  }

  return new sherpa.OfflineRecognizer(config);
}

function transcribeOffline(recognizer, wave) {
  const startedAt = performance.now();
  const stream = recognizer.createStream();
  stream.acceptWaveform({
    sampleRate: wave.sampleRate,
    samples: wave.samples,
  });
  recognizer.decode(stream);
  const result = recognizer.getResult(stream);
  const elapsedMs = performance.now() - startedAt;

  return {
    transcript: result.text,
    transcriptionMs: elapsedMs,
    finalLatencyMs: null,
    isFinal: true,
    isEof: true,
    segment: 0,
    languageOptionError: null,
    languageOptionSet: false,
    languageOptionValue: '',
    decodeCount: 1,
  };
}

function decodeReady(recognizer, stream) {
  let decodeCount = 0;
  while (recognizer.isReady(stream)) {
    recognizer.decode(stream);
    decodeCount += 1;
  }
  return decodeCount;
}

function transcribeStreaming(recognizer, wave, language, chunkMs) {
  const startedAt = performance.now();
  const stream = recognizer.createStream();
  let languageOptionError = null;
  let languageOptionSet = false;
  let languageOptionValue = '';

  if (language === 'es') {
    try {
      stream.setOption('language', 'es');
      languageOptionSet = true;
      languageOptionValue = stream.getOption('language');
    } catch (error) {
      languageOptionError = error instanceof Error ? error.message : String(error);
    }
  }

  const chunkSamples = Math.round((wave.sampleRate * chunkMs) / 1000);
  let decodeCount = 0;
  let lastChunkAcceptedAt = startedAt;

  for (let offset = 0; offset < wave.samples.length; offset += chunkSamples) {
    const samples = wave.samples.subarray(
      offset,
      Math.min(offset + chunkSamples, wave.samples.length),
    );
    stream.acceptWaveform({ sampleRate: wave.sampleRate, samples });
    lastChunkAcceptedAt = performance.now();
    decodeCount += decodeReady(recognizer, stream);
  }

  stream.inputFinished();
  decodeCount += decodeReady(recognizer, stream);

  const result = recognizer.getResult(stream);
  const finishedAt = performance.now();
  const finalLatencyMs = finishedAt - lastChunkAcceptedAt;

  return {
    transcript: result.text,
    transcriptionMs: finishedAt - startedAt,
    finalLatencyMs,
    isFinal: result.is_final,
    isEof: result.is_eof,
    segment: result.segment,
    languageOptionError,
    languageOptionSet,
    languageOptionValue,
    decodeCount,
  };
}

function runBenchmark({ model, run, language, chunkMs }) {
  const paths = modelPaths(model);
  const wave = sherpa.readWave(SPANISH_WAV, false);
  if (wave.sampleRate !== SAMPLE_RATE) {
    throw new Error(
      `Expected a ${SAMPLE_RATE} Hz clip, received ${wave.sampleRate} Hz`,
    );
  }

  const loadStartedAt = performance.now();
  const recognizer = createRecognizer(model, paths);
  const modelLoadMs = performance.now() - loadStartedAt;

  const result =
    MODEL_SPECS[model].kind === 'streaming'
      ? transcribeStreaming(recognizer, wave, language, chunkMs)
      : transcribeOffline(recognizer, wave);

  const audioSeconds = wave.samples.length / wave.sampleRate;
  const usage = process.resourceUsage();

  return {
    model,
    run,
    threads: NUM_THREADS,
    feature_dim: FEATURE_DIM,
    chunk_ms: chunkMs,
    language_requested: language,
    language_option_set: result.languageOptionSet,
    language_option_value: result.languageOptionValue,
    language_option_error: result.languageOptionError,
    audio_s: audioSeconds,
    model_load_s: modelLoadMs / 1000,
    transcription_s: result.transcriptionMs / 1000,
    rtf: result.transcriptionMs / 1000 / audioSeconds,
    time_to_final_s:
      result.finalLatencyMs === null || !result.isFinal
        ? null
        : result.finalLatencyMs / 1000,
    post_last_chunk_s:
      result.finalLatencyMs === null ? null : result.finalLatencyMs / 1000,
    is_final: result.isFinal,
    is_eof: result.isEof,
    segment: result.segment,
    decode_count: result.decodeCount,
    peak_rss_mib: (usage.maxRSS * 1024) / (1024 * 1024),
    final_rss_mib: process.memoryUsage().rss / (1024 * 1024),
    transcript: result.transcript,
  };
}

async function runWorker({ model, run, language, chunkMs }) {
  const child = spawn(
    process.execPath,
    [
      fileURLToPath(import.meta.url),
      '--worker',
      '--model',
      model,
      '--run',
      String(run),
      '--language',
      language,
      '--chunk-ms',
      String(chunkMs),
    ],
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
      `Benchmark worker for ${model} run ${run} exited ${exitCode}.\n${stderr}`,
    );
  }

  const markerLine = stdout
    .split(/\r?\n/)
    .find((line) => line.startsWith(WORKER_MARKER));
  if (!markerLine) {
    throw new Error(
      `Benchmark worker for ${model} run ${run} returned no result.\n${stdout}\n${stderr}`,
    );
  }

  try {
    return JSON.parse(markerLine.slice(WORKER_MARKER.length));
  } catch (error) {
    throw new Error(
      `Benchmark worker for ${model} run ${run} returned invalid JSON: ${error.message}`,
      { cause: error },
    );
  }
}

function median(values) {
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 0) {
    return (sorted[middle - 1] + sorted[middle]) / 2;
  }
  return sorted[middle];
}

function summarize(results) {
  function metrics(key) {
    const values = results.map((result) => result[key]);
    return {
      median: median(values),
      min: Math.min(...values),
      max: Math.max(...values),
    };
  }

  const summary = {
    type: 'summary',
    model: results[0].model,
    runs: results.length,
    model_load_s: metrics('model_load_s'),
    transcription_s: metrics('transcription_s'),
    rtf: metrics('rtf'),
    peak_rss_mib: metrics('peak_rss_mib'),
  };

  if (results.some((result) => result.time_to_final_s !== null)) {
    summary.time_to_final_s = metrics('time_to_final_s');
  } else {
    summary.time_to_final_s = null;
  }

  if (results.some((result) => result.post_last_chunk_s !== null)) {
    summary.post_last_chunk_s = metrics('post_last_chunk_s');
  }

  return summary;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));

  if (options.worker) {
    const result = runBenchmark(options);
    process.stdout.write(`${WORKER_MARKER}${JSON.stringify(result)}\n`);
    return;
  }

  const results = [];
  for (let run = 1; run <= options.runs; run += 1) {
    const result = await runWorker({ ...options, run });
    results.push(result);
    console.log(JSON.stringify({ type: 'run', ...result }));
  }

  console.log(JSON.stringify(summarize(results)));
}

main().catch((error) => {
  console.error(error?.stack ?? error);
  process.exitCode = 1;
});
