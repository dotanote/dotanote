'use strict';

const path = require('node:path');
const sherpa = require('sherpa-onnx-node');

/** Sample rate the Parakeet TDT model expects. */
const SAMPLE_RATE = 16000;

/** ONNX threads. Four was the best compromise measured on the Mac Intel (L15). */
const NUM_THREADS = 4;

/** Model identity reported in the history metadata (S1). */
const MODEL_NAME = 'sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8';
const PROVIDER_NAME = 'Local (sherpa-onnx)';

/** Version of the native addon, reported by the smoke check. */
const sherpaVersion = sherpa.version;

/** Absolute paths of the files the recognizer loads. */
function modelPaths(modelDirectory) {
  return {
    encoder: path.join(modelDirectory, 'encoder.int8.onnx'),
    decoder: path.join(modelDirectory, 'decoder.int8.onnx'),
    joiner: path.join(modelDirectory, 'joiner.int8.onnx'),
    tokens: path.join(modelDirectory, 'tokens.txt'),
  };
}

/**
 * Creates the offline recognizer.
 *
 * The recognizer is expensive to build (9-13 s on the Mac Intel), so the
 * main process creates exactly one and keeps it in memory (L16).
 */
function createRecognizer(modelDirectory, options = {}) {
  const paths = modelPaths(modelDirectory);

  return new sherpa.OfflineRecognizer({
    featConfig: {
      sampleRate: SAMPLE_RATE,
      featureDim: 80,
    },
    modelConfig: {
      transducer: {
        encoder: paths.encoder,
        decoder: paths.decoder,
        joiner: paths.joiner,
      },
      tokens: paths.tokens,
      numThreads: options.numThreads ?? NUM_THREADS,
      provider: 'cpu',
      modelType: 'nemo_transducer',
    },
    decodingMethod: 'greedy_search',
  });
}

/**
 * Copies IPC samples into a buffer owned by this process.
 *
 * Electron hands the main process a buffer that the native addon refuses to
 * read ("external buffer"), so the samples are copied into a fresh
 * `Float32Array` before they reach sherpa-onnx.
 */
function copySamplesToLocalBuffer(source) {
  const bytes =
    source instanceof ArrayBuffer
      ? new Uint8Array(source)
      : new Uint8Array(source.buffer, source.byteOffset, source.byteLength);

  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);

  return new Float32Array(copy.buffer);
}

/**
 * Runs the recognizer over 16 kHz mono samples and returns the transcript.
 */
function transcribeSamples(recognizer, samples) {
  if (!recognizer) {
    throw new Error('The local recognizer is not loaded.');
  }
  if (!(samples instanceof Float32Array)) {
    throw new TypeError('The local recognizer expects a Float32Array of samples.');
  }

  const stream = recognizer.createStream();
  stream.acceptWaveform({ sampleRate: SAMPLE_RATE, samples });
  recognizer.decode(stream);

  return recognizer.getResult(stream).text;
}

module.exports = {
  MODEL_NAME,
  NUM_THREADS,
  PROVIDER_NAME,
  SAMPLE_RATE,
  copySamplesToLocalBuffer,
  createRecognizer,
  modelPaths,
  sherpaVersion,
  transcribeSamples,
};
