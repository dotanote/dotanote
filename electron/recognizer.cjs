'use strict';

const path = require('node:path');
const sherpa = require('sherpa-onnx-node');

/** ONNX threads. Four was the best compromise measured on the Mac Intel. */
const NUM_THREADS = 4;

/** Provider name shown in the history metadata. */
const PROVIDER_NAME = 'Local (sherpa-onnx)';

/** Version of the native addon, reported by the smoke check. */
const sherpaVersion = sherpa.version;

/** Absolute paths of the files a model needs. */
function modelPaths(model, modelDirectory) {
  const paths = {};
  for (const file of model.files) {
    paths[file.role] = path.join(modelDirectory, file.name);
  }
  return paths;
}

/**
 * The sherpa-onnx configuration of a model.
 *
 * The feature dimension, the model type and the decoding method come from
 * the catalog, because they differ per model.
 */
function buildRecognizerConfig(model, modelDirectory, options = {}) {
  const config = model.recognizer;
  const paths = modelPaths(model, modelDirectory);

  return {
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
  };
}

/**
 * True when the adapter can run this model.
 *
 * Only the offline models run today: the streaming one needs a recognizer
 * that decodes the audio while it arrives.
 */
function supportsModel(model) {
  return model.recognizer.type === 'offline';
}

/**
 * Creates the recognizer of a model.
 *
 * Every model is loaded through this interface, so the rest of the main
 * process does not know how the audio reaches the model. A streaming model
 * brings its own implementation of the same shape.
 */
function createRecognizer(model, modelDirectory, options = {}) {
  if (!supportsModel(model)) {
    throw new Error(`The model ${model.displayName} is not supported yet.`);
  }

  let recognizer = new sherpa.OfflineRecognizer(
    buildRecognizerConfig(model, modelDirectory, options)
  );

  return {
    modelId: model.id,
    modelName: model.modelName,
    kind: model.recognizer.type,

    transcribe(samples) {
      if (!recognizer) {
        throw new Error('The recognizer of this model was released.');
      }

      const stream = recognizer.createStream();
      stream.acceptWaveform({ sampleRate: model.recognizer.sampleRate, samples });
      recognizer.decode(stream);

      return recognizer.getResult(stream).text;
    },

    /**
     * Releases the native memory of the model.
     *
     * sherpa-onnx-node 2.0.1 has no free or destroy for a recognizer: the
     * native memory goes away with the JS wrapper, so every reference has to
     * be dropped. Measured on the Mac Intel: 760 MiB with a model loaded and
     * 93 MiB once the wrapper is collected.
     */
    release() {
      recognizer = null;
    },
  };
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

module.exports = {
  NUM_THREADS,
  PROVIDER_NAME,
  buildRecognizerConfig,
  copySamplesToLocalBuffer,
  createRecognizer,
  sherpaVersion,
  supportsModel,
};
