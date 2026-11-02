'use strict';

const path = require('node:path');

const { installModel } = require('./model-download.cjs');
const { getDefaultModel, listModels } = require('./model-catalog.cjs');
const {
  describeMissing,
  resolveModelDirectory,
  verifyAndMarkModelDirectory,
} = require('./model-files.cjs');
const {
  MODEL_NAME,
  NUM_THREADS,
  PROVIDER_NAME,
  copySamplesToLocalBuffer,
  createRecognizer: createSherpaRecognizer,
  transcribeSamples,
} = require('./recognizer.cjs');

/**
 * Progress reference for the download when the server sends no Content-Length.
 *
 * The exact archive size is in the model catalog; this value only has to be
 * close enough for the percentage to move.
 */
const MODEL_DOWNLOAD_BYTES = 487 * 1024 * 1024;

/**
 * Owns the local models.
 *
 * It knows where every model lives, whether it is complete, how to download
 * it and it keeps the single recognizer instance alive. The Electron main
 * process only forwards status changes to the renderer.
 *
 * The installation, the recognizer and the verification are injectable, so
 * the first-run path can be tested without the network and without the model
 * on disk.
 */
function createModelService({
  getUserDataPath,
  envOverride,
  archiveUrl,
  installModel: installModelFn = installModel,
  createRecognizer = createSherpaRecognizer,
  verifyModel = verifyAndMarkModelDirectory,
  onStatusChange,
}) {
  const defaultModel = getDefaultModel();
  const models = listModels();
  const statuses = new Map();
  const preparations = new Map();
  let recognizer = null;

  for (const model of models) {
    statuses.set(model.id, {
      // The first thing the app does with its model is to verify it, so the
      // status starts there: the loading copy would say that the model is
      // being loaded while it is still being checked.
      status: model.id === defaultModel.id ? 'verifying' : 'not-installed',
      modelId: model.id,
      modelName: model.modelName,
    });
  }

  /** The folder that holds a model. */
  function directoryFor(model) {
    return resolveModelDirectory({
      userDataPath: getUserDataPath(),
      envOverride: model.id === defaultModel.id ? envOverride : undefined,
      model,
    });
  }

  function statusOf(model) {
    return statuses.get(model.id);
  }

  function setStatus(model, next) {
    const status = { ...statusOf(model), ...next, modelId: model.id, modelName: model.modelName };
    statuses.set(model.id, status);

    // The renderer only follows the model of the app; the other models are
    // read from the catalog.
    if (model.id === defaultModel.id) {
      onStatusChange?.(status);
    }

    return status;
  }

  /**
   * Verifies the files of a model and records the result in its marker.
   *
   * Hashing 650 MB takes seconds, so the user is told what is happening
   * before it starts.
   */
  async function verifyInstalled(model, modelDirectory) {
    const startedAt = Date.now();
    let announced = false;
    const verification = await verifyModel(modelDirectory, model, {
      onHash: () => {
        if (!announced) {
          announced = true;
          setStatus(model, { status: 'verifying' });
        }
      },
    });

    console.log(
      `MODEL_VERIFIED model=${model.id} hashed=${verification.hashed} ` +
        `marker=${verification.markerUsed ? 'reused' : 'written'} ` +
        `elapsed_ms=${Date.now() - startedAt}`
    );

    return verification;
  }

  /**
   * Creates the recognizer once and keeps it in memory.
   *
   * Loading takes 9-17 s on the Mac Intel, so it happens while the model is
   * prepared and never again while the app runs.
   *
   * The verification of the preparation is reused when there is one: hashing
   * 650 MB twice per start would cost seconds for nothing.
   */
  async function ensureRecognizer(verification = null) {
    if (recognizer) {
      return recognizer;
    }

    const modelDirectory = directoryFor(defaultModel);
    const result = verification ?? (await verifyInstalled(defaultModel, modelDirectory));
    if (!result.ok) {
      throw new Error(`The local model is incomplete: ${describeMissing(result.missing)}`);
    }

    const startedAt = Date.now();
    recognizer = createRecognizer(modelDirectory);
    console.log(`MODEL_LOADED threads=${NUM_THREADS} elapsed_ms=${Date.now() - startedAt}`);

    return recognizer;
  }

  /**
   * Downloads, installs and loads a model.
   *
   * Every step publishes a status, so the renderer never waits in silence:
   * `downloading` (with the real percentage), `extracting`, `verifying`,
   * `loading` and `ready`. Any failure ends in `error` with a message.
   */
  async function runPreparation(model) {
    const modelDirectory = directoryFor(model);
    let verification = await verifyInstalled(model, modelDirectory);

    if (!verification.ok) {
      if (model.id === defaultModel.id && envOverride) {
        setStatus(model, {
          status: 'error',
          message: `The model folder in DOTANOTE_MODEL_DIR is incomplete: ${describeMissing(
            verification.missing
          )}.`,
        });
        return;
      }

      setStatus(model, { status: 'downloading', progress: 0 });

      const downloadStartedAt = Date.now();
      verification = await installModelFn({
        model,
        modelsDirectory: path.dirname(modelDirectory),
        url: archiveUrl,
        onProgress: (progress) =>
          setStatus(model, {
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
          setStatus(model, { status: 'extracting', progress: 1 });
        },
        onVerifying: () => setStatus(model, { status: 'verifying' }),
      });
      console.log(`MODEL_INSTALLED elapsed_ms=${Date.now() - downloadStartedAt}`);
    }

    if (model.id === defaultModel.id) {
      setStatus(model, { status: 'loading' });
      await ensureRecognizer(verification);
    }

    setStatus(model, { status: 'ready', progress: 1 });
  }

  /**
   * Makes sure a usable model exists, downloading it when needed.
   *
   * The download runs in the background: the window opens straight away and
   * the renderer follows the state changes.
   */
  async function prepare({ force = false, modelId = defaultModel.id } = {}) {
    const model = models.find((entry) => entry.id === modelId);
    if (!model) {
      throw new Error(`Unknown model: ${modelId}`);
    }

    // A preparation that is still running is never started twice: two
    // downloads would write over the same archive.
    const running = preparations.get(model.id);
    if (running && !force) {
      return running;
    }

    const preparation = runPreparation(model).catch((error) => {
      setStatus(model, {
        status: 'error',
        message: error?.message ?? 'The local model could not be prepared.',
      });
    });

    preparations.set(model.id, preparation);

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
    const instance = await ensureRecognizer();
    const startedAt = Date.now();
    const text = transcribeSamples(instance, samples);

    return {
      text,
      metadata: { modelName: MODEL_NAME, providerName: PROVIDER_NAME },
      elapsedMs: Date.now() - startedAt,
    };
  }

  function getStatus() {
    return statusOf(defaultModel);
  }

  /** The state of every model of the catalog. */
  function getModelCatalog() {
    return {
      defaultModelId: defaultModel.id,
      models: models.map((model) => {
        const status = statusOf(model);

        return {
          modelId: model.id,
          displayName: model.displayName,
          kind: model.kind,
          status: status.status,
          progress: status.progress,
          message: status.message,
        };
      }),
    };
  }

  async function download() {
    await prepare({ force: statusOf(defaultModel).status === 'error' });
    return getStatus();
  }

  return {
    directory: () => directoryFor(defaultModel),
    directoryFor,
    download,
    ensureRecognizer,
    getModelCatalog,
    getStatus,
    prepare,
    transcribe,
  };
}

module.exports = { createModelService, MODEL_DOWNLOAD_BYTES };
