'use strict';

const path = require('node:path');
const sherpa = require('sherpa-onnx-node');

const { getDefaultModel } = require('./model-catalog.cjs');

/** The model the app runs today. */
const DEFAULT_MODEL = getDefaultModel();

/** Sample rate the Parakeet TDT model expects. */
const SAMPLE_RATE = DEFAULT_MODEL.recognizer.sampleRate;

/** ONNX threads. Four was the best compromise measured on the Mac Intel. */
const NUM_THREADS = 4;

/** Model identity reported in the history metadata. */
const MODEL_NAME = DEFAULT_MODEL.modelName;
const PROVIDER_NAME = 'Local (sherpa-onnx)';

/** Version of the native addon, reported by the smoke check. */
const sherpaVersion = sherpa.version;

/** Absolute paths of the files the recognizer loads. */
function modelPaths(modelDirectory) {
  const paths = {};
  for (const file of DEFAULT_MODEL.files) {
    paths[file.role] = path.join(modelDirectory, file.name);
  }
  return paths;
}

/**
 * Creates the offline recognizer.
 *
 * The recognizer is expensive to build (9-13 s on the Mac Intel), so the
 * main process creates exactly one and keeps it in memory.
 */
function createRecognizer(modelDirectory, options = {}) {
  const paths = modelPaths(modelDirectory);
  const config = DEFAULT_MODEL.recognizer;

  return new sherpa.OfflineRecognizer({
    featConfig: {
      sampleRate: config.sampleRate,
      featureDim: config.featureDim,
    },
    modelConfig: {
      transducer: {
        encoder: paths.encoder,
        decoder: paths.decoder,
        joiner: paths.joiner,
      },
      tokens: paths.tokens,
      numThreads: options.numThreads ?? NUM_THREADS,
      provider: config.provider,
      modelType: config.modelType,
    },
    decodingMethod: config.decodingMethod,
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
