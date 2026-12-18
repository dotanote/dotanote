'use strict';

const fs = require('node:fs');
const path = require('node:path');

const { installModel } = require('./model-download.cjs');
const { getDefaultModel, getModelById, listModels } = require('./model-catalog.cjs');
const {
  readSelectedModelId: readSelectedModelFromDisk,
  writeSelectedModelId: writeSelectedModelToDisk,
} = require('./model-settings.cjs');
const {
  describeMissing,
  readVerificationMarker,
  resolveModelDirectory,
  verifyAndMarkModelDirectory,
} = require('./model-files.cjs');
const {
  NUM_THREADS,
  PROVIDER_NAME,
  copySamplesToLocalBuffer,
  canSelectModel,
  createRecognizer: createSherpaRecognizer,
  supportsModel,
} = require('./recognizer.cjs');

/**
 * Progress reference for the download when the server sends no Content-Length.
 *
 * The exact archive size is in the model catalog; this value only has to be
 * close enough for the percentage to move.
 */
const MODEL_DOWNLOAD_BYTES = 487 * 1024 * 1024;

/** The code that asks the model to detect the language. */
const AUTO_LANGUAGE = 'auto';

/** The languages the product offers; a model's own list is intersected with these. */
const OFFERED_LANGUAGES = ['es', 'en', 'ca'];

/** `auto` plus the offered languages the model can transcribe. */
function languageChoices(model) {
  const supported = Array.isArray(model.languages)
    ? OFFERED_LANGUAGES.filter((code) => model.languages.includes(code))
    : OFFERED_LANGUAGES;

  return [AUTO_LANGUAGE, ...supported];
}

/**
 * The stored language after the model changed: kept when the new model offers
 * it, `auto` otherwise, with `fellBack` so the caller can tell the user.
 */
function reconcileLanguage(model, language) {
  if (languageChoices(model).includes(language)) {
    return { language, fellBack: false };
  }

  return { language: AUTO_LANGUAGE, fellBack: true };
}

/** Only the Whisper and Canary families take a language; the transducers ignore it. */
function modelTakesLanguage(model) {
  return model.recognizer?.modelType === 'whisper' || model.recognizer?.modelType === 'canary';
}

/**
 * The language a model is loaded with.
 *
 * A language the model cannot transcribe would make it fail to load, so it
 * falls back to detection and the caller reports that.
 */
function languageFor(model, language) {
  if (!modelTakesLanguage(model) || language === AUTO_LANGUAGE) {
    return AUTO_LANGUAGE;
  }

  return Array.isArray(model.languages) && !model.languages.includes(language)
    ? AUTO_LANGUAGE
    : language;
}

/**
 * Owns the local models.
 *
 * It knows where every model lives, whether it is complete, how to download
 * it, which one is active and it keeps the single recognizer in memory. The
 * Electron main process only forwards status changes to the renderer.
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
  removeDirectory = (directory) => fs.rmSync(directory, { recursive: true, force: true }),
  readSelectedModelId = readSelectedModelFromDisk,
  writeSelectedModelId = writeSelectedModelToDisk,
  initialLanguage = AUTO_LANGUAGE,
  onStatusChange,
}) {
  const catalogDefault = getDefaultModel();
  const models = listModels();
  const statuses = new Map();
  const preparations = new Map();
  let recognizer = null;
  let activeModelId = readSelectedModelId(getUserDataPath());
  // The model the renderer follows: the one being prepared or the active one.
  let focusModelId = activeModelId;
  let queue = Promise.resolve();
  let language = initialLanguage;

  for (const model of models) {
    statuses.set(model.id, {
      // The first thing the app does with its model is to verify it, so the
      // status starts there: the loading copy would say that the model is
      // being loaded while it is still being checked.
      status: model.id === activeModelId ? 'verifying' : 'not-installed',
      modelId: model.id,
      modelName: model.modelName,
    });
  }

  /** The folder that holds a model. */
  function directoryFor(model) {
    return resolveModelDirectory({
      userDataPath: getUserDataPath(),
      envOverride: model.id === catalogDefault.id ? envOverride : undefined,
      model,
    });
  }

  function statusOf(model) {
    return statuses.get(model.id);
  }

  /**
   * The state of a model that is not the one in memory.
   *
   * The marker of the folder proves that the model was verified, and the
   * state of the session proves that it was loaded: either way it is
   * installed. A model that is not active never keeps a transient state: it
   * is either installed or not there.
   */
  function inactiveStatus(model) {
    const tracked = statusOf(model)?.status;
    if (tracked === 'ready' || tracked === 'installed') {
      return 'installed';
    }

    return readVerificationMarker(directoryFor(model), model) ? 'installed' : 'not-installed';
  }

  function setStatus(model, next) {
    const status = { ...statusOf(model), ...next, modelId: model.id, modelName: model.modelName };
    statuses.set(model.id, status);

    // The renderer follows the model that is being prepared.
    if (model.id === focusModelId) {
      onStatusChange?.(status);
    }

    return status;
  }

  /**
   * Runs an operation after the one before it.
   *
   * The recognizer is released when the model changes, so a transcription and
   * a switch must never run at the same time: the transcription waits for
   * the switch instead of using a model that is being released.
   */
  function runExclusive(operation) {
    const result = queue.then(operation, operation);
    queue = result.then(
      () => undefined,
      () => undefined
    );
    return result;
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
   * Makes sure a model is installed and verified, downloading it when it is
   * not there yet.
   */
  async function prepareModel(model) {
    const modelDirectory = directoryFor(model);
    let verification = await verifyInstalled(model, modelDirectory);

    if (verification.ok) {
      return verification;
    }

    if (model.id === catalogDefault.id && envOverride) {
      setStatus(model, {
        status: 'error',
        message: `The model folder in DOTANOTE_MODEL_DIR is incomplete: ${describeMissing(
          verification.missing
        )}.`,
      });
      return verification;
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

    return verification;
  }

  /**
   * Creates the recognizer of a model and logs that it is in memory.
   *
   * Loading takes 9-17 s on the Mac Intel, so it happens while the model is
   * prepared and never again while the app runs.
   */
  function loadRecognizer(model, modelDirectory) {
    const startedAt = Date.now();
    const adapter = createRecognizer(model, modelDirectory, {
      language: languageFor(model, language),
    });
    console.log(
      `MODEL_LOADED model=${model.id} threads=${NUM_THREADS} elapsed_ms=${Date.now() - startedAt}`
    );

    return adapter;
  }

  /**
   * Creates the recognizer once and keeps it in memory.
   *
   * The verification of the preparation is reused when there is one: hashing
   * 650 MB twice per start would cost seconds for nothing.
   */
  async function ensureRecognizer(verification = null) {
    if (recognizer) {
      return recognizer;
    }

    const model = getModelById(activeModelId) ?? catalogDefault;
    const modelDirectory = directoryFor(model);
    const result = verification ?? (await verifyInstalled(model, modelDirectory));
    if (!result.ok) {
      throw new Error(`The local model is incomplete: ${describeMissing(result.missing)}`);
    }

    // Another operation may have loaded a model while the files were checked:
    // loading a second one would keep two models in memory.
    if (recognizer) {
      return recognizer;
    }

    recognizer = loadRecognizer(model, modelDirectory);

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
    const verification = await prepareModel(model);
    if (!verification.ok) {
      if (model.id === catalogDefault.id && envOverride) {
        return;
      }
      throw new Error(`The local model is incomplete: ${describeMissing(verification.missing)}`);
    }

    if (model.id === activeModelId) {
      setStatus(model, { status: 'loading' });
      await ensureRecognizer(verification);
    }

    setStatus(model, { status: 'ready', progress: 1 });
  }

  /**
   * Switches to another model.
   *
   * The new model is loaded before the old one is released, so a model that
   * cannot be loaded leaves the app with the one it already had.
   */
  async function switchTo(model, { persist = true }) {
    focusModelId = model.id;

    try {
      const verification = await prepareModel(model);
      if (!verification.ok) {
        throw new Error(`The local model is incomplete: ${describeMissing(verification.missing)}`);
      }

      setStatus(model, { status: 'loading' });
      const adapter = loadRecognizer(model, directoryFor(model));
      const previous = recognizer;
      const previousModelId = activeModelId;

      recognizer = adapter;
      activeModelId = model.id;
      previous?.release();

      // The model that was active is verified on disk: it must not keep the
      // transient state of the switch.
      const previousModel = models.find((entry) => entry.id === previousModelId);
      if (previousModel && previousModelId !== model.id) {
        setStatus(previousModel, { status: 'installed' });
      }

      if (persist) {
        try {
          writeSelectedModelId(getUserDataPath(), model.id);
        } catch (error) {
          // The model is loaded and usable; only the choice is not remembered.
          console.error('MODEL_CHOICE_NOT_SAVED', error);
        }
      }

      setStatus(model, { status: 'ready', progress: 1 });

      return getModelCatalog();
    } catch (error) {
      // The renderer follows the model that failed, so it sees the error.
      setStatus(model, {
        status: 'error',
        message: error?.message ?? 'The model could not be loaded.',
      });
      focusModelId = activeModelId;
      throw error;
    }
  }

  /**
   * Makes sure a usable model exists, downloading it when needed.
   *
   * The download runs in the background: the window opens straight away and
   * the renderer follows the state changes.
   */
  async function prepare({ force = false, modelId = activeModelId } = {}) {
    const model = models.find((entry) => entry.id === modelId);
    if (!model) {
      throw new Error(`Unknown model: ${modelId}.`);
    }

    // A preparation that is still running is never started twice: two
    // downloads would write over the same archive.
    const running = preparations.get(model.id);
    if (running && !force) {
      return running;
    }

    // The preparation waits for the running operation: a switch and a
    // transcription must never load a model at the same time.
    const preparation = runExclusive(() => runPreparation(model)).catch((error) => {
      setStatus(model, {
        status: 'error',
        message: error?.message ?? 'The local model could not be prepared.',
      });
    });

    preparations.set(model.id, preparation);

    return preparation;
  }

  /**
   * Switches to another model of the catalog.
   *
   * The model is installed when it is not there yet, and the choice is
   * remembered so the next start opens with the same model.
   */
  function selectModel(modelId, options = {}) {
    return runExclusive(async () => {
      const model = models.find((entry) => entry.id === modelId);
      if (!model) {
        throw new Error(`Unknown model: ${modelId}.`);
      }
      if (!supportsModel(model)) {
        throw new Error(`The model ${model.displayName} is not supported yet.`);
      }
      // A remembered choice must be one the next start can reopen; the smoke
      // check does not remember, so it may still load any supported model.
      if (options.persist !== false && !canSelectModel(model)) {
        throw new Error(`The model ${model.displayName} cannot be chosen yet.`);
      }
      if (model.id === activeModelId && recognizer) {
        return getModelCatalog();
      }

      return switchTo(model, options);
    });
  }

  /**
   * Deletes the files of a model that is not in use.
   *
   * Only the folder dotanote itself created under userData/models is removed:
   * a developer override points at a folder the user owns.
   */
  function deleteModel(modelId) {
    return runExclusive(() => {
      const model = models.find((entry) => entry.id === modelId);
      if (!model) {
        throw new Error(`Unknown model: ${modelId}.`);
      }
      if (model.id === activeModelId || model.id === focusModelId) {
        throw new Error('The model in use cannot be deleted.');
      }

      removeDirectory(path.join(getUserDataPath(), 'models', model.directoryName));
      setStatus(model, { status: 'not-installed', progress: undefined, message: undefined });

      return getModelCatalog();
    });
  }

  /**
   * Runs the recognizer over the samples sent by the renderer.
   *
   * The renderer sends an `ArrayBuffer`; the samples are copied into a buffer
   * this process owns before they reach the native addon.
   */
  function transcribe(buffer) {
    return runExclusive(async () => {
      const samples = copySamplesToLocalBuffer(buffer);
      const adapter = await loadForUse();
      const startedAt = Date.now();
      const text = adapter.transcribe(samples);

      return {
        text,
        metadata: {
          modelId: adapter.modelId,
          modelName: adapter.modelName,
          providerName: PROVIDER_NAME,
        },
        elapsedMs: Date.now() - startedAt,
      };
    });
  }

  /**
   * The recognizer, loaded again when it was unloaded for being idle.
   *
   * The model stays `ready` while it is out of memory, so the renderer keeps
   * accepting recordings; the reload is shown as `loading`.
   */
  async function loadForUse() {
    if (recognizer) {
      return recognizer;
    }

    const model = getModelById(activeModelId) ?? catalogDefault;
    setStatus(model, { status: 'loading' });
    try {
      const adapter = await ensureRecognizer();
      setStatus(model, { status: 'ready', progress: 1 });
      return adapter;
    } catch (error) {
      setStatus(model, {
        status: 'error',
        message: error?.message ?? 'The model could not be loaded.',
      });
      throw error;
    }
  }

  /** Releases the recognizer to free its memory; the next dictation loads it again. */
  function unload() {
    return runExclusive(() => {
      if (!recognizer) {
        return false;
      }

      recognizer.release();
      recognizer = null;
      console.log(`MODEL_UNLOADED model=${activeModelId}`);
      return true;
    });
  }

  /**
   * Changes the language the model transcribes.
   *
   * The recognizer is reloaded only when the loaded model takes a language;
   * the others keep their memory and ignore the choice.
   */
  function setLanguage(next) {
    return runExclusive(async () => {
      if (next === language) {
        return { reloaded: false, effective: languageFor(getActiveModel(), language) };
      }

      language = next;
      const model = getActiveModel();
      const effective = languageFor(model, language);

      if (!recognizer || !modelTakesLanguage(model)) {
        return { reloaded: false, effective };
      }

      const previous = recognizer;
      focusModelId = model.id;
      setStatus(model, { status: 'loading' });
      try {
        // The old one is released first: two Whisper models would double the memory.
        previous.release();
        recognizer = null;
        recognizer = loadRecognizer(model, directoryFor(model));
        setStatus(model, { status: 'ready', progress: 1 });
      } catch (error) {
        setStatus(model, {
          status: 'error',
          message: error?.message ?? 'The model could not be loaded.',
        });
        throw error;
      }

      return { reloaded: true, effective };
    });
  }

  function getActiveMetadata() {
    const model = getActiveModel();
    return { modelId: model.id, modelName: model.modelName, providerName: PROVIDER_NAME };
  }

  function getActiveModel() {
    return getModelById(activeModelId) ?? catalogDefault;
  }

  function getStatus() {
    return statusOf(getModelById(focusModelId) ?? catalogDefault);
  }

  /** The state of every model of the catalog and the one that is active. */
  function getModelCatalog() {
    const active = getModelById(activeModelId) ?? catalogDefault;

    return {
      defaultModelId: catalogDefault.id,
      activeModelId: active.id,
      activeModelName: active.modelName,
      models: models.map((model) => {
        const status = statusOf(model);

        return {
          modelId: model.id,
          displayName: model.displayName,
          kind: model.kind,
          languages: languageChoices(model),
          // The model being prepared is the one the renderer follows; the
          // others are only installed or not there.
          status: model.id === focusModelId ? status.status : inactiveStatus(model),
          sizeBytes: model.totalBytes,
          progress: status.progress,
          message: status.message,
          license: { ...model.license },
        };
      }),
    };
  }

  async function download() {
    const active = getModelById(activeModelId) ?? catalogDefault;
    await prepare({ force: statusOf(active).status === 'error' });
    return getStatus();
  }

  return {
    directory: () => directoryFor(getModelById(activeModelId) ?? catalogDefault),
    directoryFor,
    download,
    deleteModel,
    ensureRecognizer,
    getActiveMetadata,
    getActiveModel,
    getLanguage: () => language,
    getModelCatalog,
    getStatus,
    isLoaded: () => recognizer !== null,
    getLanguageChoices: () => languageChoices(getActiveModel()),
    languageFor: (value) => languageFor(getActiveModel(), value),
    reconcileLanguage: (value) => reconcileLanguage(getActiveModel(), value),
    prepare,
    selectModel,
    setLanguage,
    transcribe,
    unload,
  };
}

module.exports = {
  AUTO_LANGUAGE,
  createModelService,
  MODEL_DOWNLOAD_BYTES,
  languageChoices,
  languageFor,
  modelTakesLanguage,
  reconcileLanguage,
};
