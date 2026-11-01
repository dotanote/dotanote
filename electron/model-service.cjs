'use strict';

const path = require('node:path');

const { downloadAndExtractModel } = require('./model-download.cjs');
const { resolveModelDirectory, verifyModelDirectory } = require('./model-files.cjs');
const {
  MODEL_NAME,
  NUM_THREADS,
  PROVIDER_NAME,
  copySamplesToLocalBuffer,
  createRecognizer: createSherpaRecognizer,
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
 *
 * The download step, the recognizer and the verification are injectable, so
 * the first-run path can be tested without the network and without the model
 * on disk.
 */
function createModelService({
  getUserDataPath,
  envOverride,
  archiveUrl,
  downloadModel = downloadAndExtractModel,
  createRecognizer = createSherpaRecognizer,
  verifyModel = verifyModelDirectory,
  onStatusChange,
}) {
  let recognizer = null;
  let preparation = null;
  let preparing = false;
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
    const verification = verifyModel(modelDirectory);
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
   * Downloads, extracts and loads the model.
   *
   * Every step publishes a status, so the renderer never waits in silence:
   * `downloading` (with the real percentage), `extracting`, `loading` and
   * `ready`. Any failure ends in `error` with a message.
   */
  async function runPreparation() {
    preparing = true;

    try {
      const modelDirectory = directory();
      let verification = verifyModel(modelDirectory);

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

        const downloadStartedAt = Date.now();
        await downloadModel({
          modelsDirectory: path.dirname(modelDirectory),
          url: archiveUrl,
          onProgress: (progress) =>
            setStatus({
              status: 'downloading',
              // The server may answer without a Content-Length; the archive
              // size is then the reference, so the percentage always moves.
              progress: progress.totalBytes
                ? progress.ratio
                : Math.min(1, progress.downloadedBytes / MODEL_DOWNLOAD_BYTES),
              downloadedBytes: progress.downloadedBytes,
              totalBytes: progress.totalBytes || MODEL_DOWNLOAD_BYTES,
            }),
          onExtracting: () => {
            // The download is done; the archive is unpacked from here on.
            console.log(`MODEL_DOWNLOAD_DONE elapsed_ms=${Date.now() - downloadStartedAt}`);
            setStatus({ status: 'extracting', progress: 1 });
          },
        });
        console.log(`MODEL_EXTRACTED elapsed_ms=${Date.now() - downloadStartedAt}`);

        verification = verifyModel(modelDirectory);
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
    } finally {
      preparing = false;
    }
  }

  /**
   * Makes sure a usable model exists, downloading it when needed.
   *
   * The download runs in the background: the window opens straight away and
   * the renderer follows the state changes.
   */
  async function prepare({ force = false } = {}) {
    // A preparation that is still running is never started twice: two
    // downloads would write over the same archive.
    if (preparing) {
      return preparation;
    }
    if (preparation && !force) {
      return preparation;
    }

    preparation = runPreparation().catch((error) => {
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
