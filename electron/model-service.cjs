'use strict';

const path = require('node:path');

const { downloadAndExtractModel } = require('./model-download.cjs');
const { resolveModelDirectory, verifyModelDirectory } = require('./model-files.cjs');
const {
  MODEL_NAME,
  NUM_THREADS,
  PROVIDER_NAME,
  copySamplesToLocalBuffer,
  createRecognizer,
  transcribeSamples,
} = require('./recognizer.cjs');

/** Size of the model archive, used when the server does not report it. */
const MODEL_DOWNLOAD_BYTES = 487 * 1024 * 1024;

/**
 * Owns the on-device model (task T5.3).
 *
 * It knows where the model lives, whether it is complete, how to download it
 * and it keeps the single recognizer instance alive. The Electron main
 * process only forwards status changes to the renderer.
 */
function createModelService({ getUserDataPath, envOverride, onStatusChange }) {
  let recognizer = null;
  let preparation = null;
  let status = { status: 'loading', modelName: MODEL_NAME };

  /** Folder that holds the model. */
  function directory() {
    return resolveModelDirectory({
      userDataPath: getUserDataPath(),
      envOverride,
    });
  }

  /** Publishes a state change. */
  function setStatus(next) {
    status = { ...status, ...next, modelName: MODEL_NAME };
    onStatusChange?.(status);
    return status;
  }

  /**
   * Creates the recognizer once and keeps it in memory (L16).
   *
   * Loading takes 9-17 s on the Mac Intel, so it happens while the model is
   * prepared and never again while the app runs.
   */
  function ensureRecognizer() {
    if (recognizer) {
      return recognizer;
    }

    const modelDirectory = directory();
    const verification = verifyModelDirectory(modelDirectory);
    if (!verification.ok) {
      const details = verification.missing
        .map((file) => `${file.name} (${file.reason})`)
        .join(', ');
      throw new Error(`The local model is incomplete: ${details}`);
    }

    const startedAt = Date.now();
    recognizer = createRecognizer(modelDirectory);
    console.log(`MODEL_LOADED threads=${NUM_THREADS} elapsed_ms=${Date.now() - startedAt}`);

    return recognizer;
  }

  /**
   * Makes sure a usable model exists, downloading it when needed.
   *
   * The download runs in the background: the window opens straight away and
   * the renderer follows the state changes.
   */
  async function prepare({ force = false } = {}) {
    if (preparation && !force) {
      return preparation;
    }

    preparation = (async () => {
      const modelDirectory = directory();
      let verification = verifyModelDirectory(modelDirectory);

      if (!verification.ok) {
        if (envOverride) {
          const details = verification.missing
            .map((file) => `${file.name} (${file.reason})`)
            .join(', ');
          setStatus({
            status: 'error',
            message: `The model folder in DOTANOTE_MODEL_DIR is incomplete: ${details}.`,
          });
          return;
        }

        setStatus({ status: 'downloading', progress: 0 });

        await downloadAndExtractModel({
          modelsDirectory: path.dirname(modelDirectory),
          onProgress: (progress) =>
            setStatus({
              status: 'downloading',
              progress: progress.ratio,
              downloadedBytes: progress.downloadedBytes,
              totalBytes: progress.totalBytes || MODEL_DOWNLOAD_BYTES,
            }),
          onExtracting: () => setStatus({ status: 'extracting', progress: 1 }),
        });

        verification = verifyModelDirectory(modelDirectory);
        if (!verification.ok) {
          const details = verification.missing
            .map((file) => `${file.name} (${file.reason})`)
            .join(', ');
          setStatus({
            status: 'error',
            message: `The downloaded model is incomplete: ${details}.`,
          });
          return;
        }
      }

      setStatus({ status: 'loading' });
      ensureRecognizer();
      setStatus({ status: 'ready', progress: 1 });
    })().catch((error) => {
      setStatus({
        status: 'error',
        message: error?.message ?? 'The local model could not be prepared.',
      });
    });

    return preparation;
  }

  /**
   * Runs the recognizer over the samples sent by the renderer.
   *
   * The renderer sends an `ArrayBuffer`; the samples are copied into a buffer
   * this process owns before they reach the native addon.
   */
  async function transcribe(buffer) {
    const samples = copySamplesToLocalBuffer(buffer);
    const instance = ensureRecognizer();
    const startedAt = Date.now();
    const text = transcribeSamples(instance, samples);

    return {
      text,
      metadata: { modelName: MODEL_NAME, providerName: PROVIDER_NAME },
      elapsedMs: Date.now() - startedAt,
    };
  }

  /** Current state of the model. */
  function getStatus() {
    return status;
  }

  /** Starts (or retries) the download. */
  async function download() {
    await prepare({ force: status.status === 'error' });
    return status;
  }

  return { directory, download, ensureRecognizer, getStatus, prepare, transcribe };
}

module.exports = { createModelService, MODEL_DOWNLOAD_BYTES };
