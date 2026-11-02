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
 * The kinds of model the adapter can run.
 *
 * A kind that is not here needs its own implementation of the adapter.
 */
const SUPPORTED_KINDS = ['offline', 'online'];

/**
 * True when the adapter can run this model.
 */
function supportsModel(model) {
  return SUPPORTED_KINDS.includes(model.recognizer.type);
}

/**
 * True when the model can be chosen in the settings.
 *
 * The streaming model needs the live capture of the next task, so the
 * selector cannot offer it yet.
 */
function canSelectModel(model) {
  return model.kind === 'offline';
}

/**
 * Creates the recognizer of an offline model.
 *
 * The whole recording goes in at once and the model returns the transcript.
 */
function createOfflineRecognizer(model, modelDirectory, options = {}) {
  const sherpaModule = options.sherpa ?? sherpa;
  let recognizer = new sherpaModule.OfflineRecognizer(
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
 * Creates the recognizer of a streaming model.
 *
 * The model is loaded once and every recording gets its own stream, the way
 * the live capture of the next task needs it.
 */
function createStreamingRecognizer(model, modelDirectory, options = {}) {
  const sherpaModule = options.sherpa ?? sherpa;
  const settings = model.recognizer.streaming ?? {};
  const sampleRate = model.recognizer.sampleRate;
  const chunkSamples = Math.max(1, Math.round((sampleRate * (settings.chunkMs ?? 100)) / 1000));
  const paddingSamples = Math.round((sampleRate * (settings.tailPaddingMs ?? 0)) / 1000);

  let recognizer = new sherpaModule.OnlineRecognizer(
    buildRecognizerConfig(model, modelDirectory, options)
  );

  /**
   * A stream that decodes the audio of one recording.
   */
  function createSession() {
    if (!recognizer) {
      throw new Error('The recognizer of this model was released.');
    }

    const stream = recognizer.createStream();

    // The language belongs to the stream, not to the recognizer.
    if (settings.language) {
      stream.setOption('language', settings.language);
    }

    return {
      /** Feeds audio to the stream. */
      acceptSamples(samples) {
        stream.acceptWaveform({ sampleRate, samples });
      },

      /**
       * Ends the stream and returns the transcript.
       *
       * The tail padding is silence, and it is what makes the model close
       * the sentence: without it the last word stays in the decoder. On the
       * Spanish sample the word comes out after 400 ms of silence and its
       * point only after 860 ms, so the tail carries two encoder chunks
       * (1120 ms) to leave room for a recording whose last word ends earlier.
       */
      finish() {
        if (paddingSamples > 0) {
          stream.acceptWaveform({ sampleRate, samples: new Float32Array(paddingSamples) });
        }
        stream.inputFinished();

        while (recognizer.isReady(stream)) {
          recognizer.decode(stream);
        }

        return recognizer.getResult(stream).text;
      },
    };
  }

  return {
    modelId: model.id,
    modelName: model.modelName,
    kind: model.recognizer.type,

    /** A session for a recording that is decoded while it arrives. */
    createSession,

    transcribe(samples) {
      const session = createSession();

      for (let offset = 0; offset < samples.length; offset += chunkSamples) {
        session.acceptSamples(
          samples.subarray(offset, Math.min(offset + chunkSamples, samples.length))
        );
      }

      return session.finish();
    },

    /** The native memory goes away with the wrapper, as in the offline case. */
    release() {
      recognizer = null;
    },
  };
}

/**
 * Creates the recognizer of a model.
 *
 * Every model is loaded through this interface, so the rest of the main
 * process does not know how the audio reaches the model.
 */
function createRecognizer(model, modelDirectory, options = {}) {
  if (model.recognizer.type === 'online') {
    return createStreamingRecognizer(model, modelDirectory, options);
  }
  if (!supportsModel(model)) {
    throw new Error(`The model ${model.displayName} is not supported yet.`);
  }

  return createOfflineRecognizer(model, modelDirectory, options);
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
  canSelectModel,
  copySamplesToLocalBuffer,
  createRecognizer,
  sherpaVersion,
  supportsModel,
};
