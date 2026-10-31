'use strict';

const fs = require('node:fs');
const path = require('node:path');
const sherpa = require('sherpa-onnx-node');

const MODEL_DIR = path.join(
  __dirname,
  'models',
  'sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8',
);

const MODEL_PATHS = {
  encoder: path.join(MODEL_DIR, 'encoder.int8.onnx'),
  decoder: path.join(MODEL_DIR, 'decoder.int8.onnx'),
  joiner: path.join(MODEL_DIR, 'joiner.int8.onnx'),
  tokens: path.join(MODEL_DIR, 'tokens.txt'),
  bpeVocab: path.join(MODEL_DIR, 'bpe.vocab'),
};

function ensureBpeVocab() {
  if (!fs.existsSync(MODEL_PATHS.bpeVocab)) {
    const vocab = fs
      .readFileSync(MODEL_PATHS.tokens, 'utf8')
      .split('\n')
      .filter((line) => line.trim() !== '')
      .map((line) => `${line.split(' ')[0]}\t-1.0`)
      .join('\n');

    fs.writeFileSync(MODEL_PATHS.bpeVocab, `${vocab}\n`);
  }

  return MODEL_PATHS.bpeVocab;
}

function createRecognizerConfig({
  numThreads = 4,
  decodingMethod = 'greedy_search',
  hotwordsFile,
  hotwordsScore = 1.5,
  useBpeModeling = false,
} = {}) {
  const modelConfig = {
    transducer: {
      encoder: MODEL_PATHS.encoder,
      decoder: MODEL_PATHS.decoder,
      joiner: MODEL_PATHS.joiner,
    },
    tokens: MODEL_PATHS.tokens,
    numThreads,
    provider: 'cpu',
    modelType: 'nemo_transducer',
  };

  if (useBpeModeling) {
    modelConfig.modelingUnit = 'bpe';
    modelConfig.bpeVocab = ensureBpeVocab();
  }

  const config = {
    featConfig: {
      sampleRate: 16000,
      featureDim: 80,
    },
    modelConfig,
    decodingMethod,
    hotwordsScore,
  };

  if (hotwordsFile) {
    config.hotwordsFile = path.resolve(hotwordsFile);
  }

  return config;
}

function createRecognizer(options = {}) {
  return new sherpa.OfflineRecognizer(createRecognizerConfig(options));
}

function resampleTo16k(samples, inputSampleRate) {
  if (inputSampleRate === 16000) {
    return samples;
  }

  const outputLength = Math.max(
    1,
    Math.round((samples.length * 16000) / inputSampleRate),
  );
  const output = new Float32Array(outputLength);
  const ratio = inputSampleRate / 16000;

  for (let outputIndex = 0; outputIndex < outputLength; outputIndex += 1) {
    const sourcePosition = outputIndex * ratio;
    const leftIndex = Math.floor(sourcePosition);
    const rightIndex = Math.min(leftIndex + 1, samples.length - 1);
    const fraction = sourcePosition - leftIndex;
    const left = samples[leftIndex] ?? 0;
    const right = samples[rightIndex] ?? left;
    output[outputIndex] = left + (right - left) * fraction;
  }

  return output;
}

function transcribeSamples(
  samples,
  sampleRate,
  { recognizer, hotwords } = {},
) {
  if (!(samples instanceof Float32Array)) {
    throw new TypeError('samples must be a Float32Array');
  }
  if (!recognizer) {
    throw new TypeError('recognizer is required');
  }

  const normalizedSamples = resampleTo16k(samples, sampleRate);
  const stream = hotwords === undefined
    ? recognizer.createStream()
    : recognizer.createStream(hotwords);
  const startedAt = performance.now();

  stream.acceptWaveform({
    sampleRate: 16000,
    samples: normalizedSamples,
  });
  recognizer.decode(stream);

  const elapsedMs = performance.now() - startedAt;
  const result = recognizer.getResult(stream);

  return {
    text: result.text,
    elapsedMs,
    sampleCount: normalizedSamples.length,
    durationSeconds: normalizedSamples.length / 16000,
  };
}

function transcribeWave(wavPath, options = {}) {
  const wave = sherpa.readWave(path.resolve(wavPath), false);
  return transcribeSamples(wave.samples, wave.sampleRate, options);
}

function getFileDiskBytes(stats) {
  if (Number.isFinite(stats.blocks) && stats.blocks > 0) {
    return stats.blocks * 512;
  }
  return stats.size;
}

function summarizeDirectory(directory) {
  let apparentBytes = 0;
  let diskBytes = 0;
  let fileCount = 0;

  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const entryPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      const nested = summarizeDirectory(entryPath);
      apparentBytes += nested.apparentBytes;
      diskBytes += nested.diskBytes;
      fileCount += nested.fileCount;
    } else if (entry.isFile()) {
      const stats = fs.statSync(entryPath);
      apparentBytes += stats.size;
      diskBytes += getFileDiskBytes(stats);
      fileCount += 1;
    }
  }

  return { apparentBytes, diskBytes, fileCount };
}

function describeModel() {
  const runtimeFiles = [
    MODEL_PATHS.encoder,
    MODEL_PATHS.decoder,
    MODEL_PATHS.joiner,
    MODEL_PATHS.tokens,
  ];

  if (fs.existsSync(MODEL_PATHS.bpeVocab)) {
    runtimeFiles.push(MODEL_PATHS.bpeVocab);
  }

  const runtime = summarizeFiles(runtimeFiles);
  const bundle = summarizeDirectory(MODEL_DIR);

  return {
    modelDir: MODEL_DIR,
    runtime,
    bundle,
  };
}

function summarizeFiles(files) {
  let apparentBytes = 0;
  let diskBytes = 0;

  for (const file of files) {
    const stats = fs.statSync(file);
    apparentBytes += stats.size;
    diskBytes += getFileDiskBytes(stats);
  }

  return { apparentBytes, diskBytes, fileCount: files.length };
}

module.exports = {
  MODEL_DIR,
  MODEL_PATHS,
  createRecognizer,
  createRecognizerConfig,
  describeModel,
  ensureBpeVocab,
  resampleTo16k,
  transcribeSamples,
  transcribeWave,
};
