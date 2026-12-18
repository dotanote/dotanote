'use strict';

/* global __dirname -- CommonJS, not linted as an Electron file */

/**
 * Fictional sample data for the README screenshots. Nothing here comes from a
 * real machine: no names of real people, no personal paths, no keys.
 */

const path = require('node:path');

const { MODEL_CATALOG } = require('../../electron/model-catalog.cjs');

const V3_ID = 'parakeet-tdt-0.6b-v3-int8';
const ULTRA_ID = 'parakeet-ultra-int8';
const WHISPER_SMALL_ID = 'whisper-small-int8';
const CANARY_ID = 'canary-180m-flash-int8';

const HOUR = 60 * 60 * 1000;
// A fixed day, so a re-run gives the same pictures.
const NOW = new Date(2026, 11, 17, 18, 40).getTime();

const HISTORY = [
  {
    id: 'sample-meeting',
    text:
      'Meeting notes, product sync. We agreed to ship the new desktop window next week. ' +
      'Maya will review the onboarding copy, Leo takes the packaging checklist, and we meet again on Thursday at ten.',
    metadata: { modelName: 'Parakeet TDT 0.6B v3', modelId: V3_ID, providerName: 'On-device' },
    timestamp: NOW - 26 * HOUR,
    isPinned: true,
  },
  {
    id: 'sample-message',
    text: 'Hola Ana, llego diez minutos tarde. Empiecen sin mí y te cuento todo en cuanto entre a la sala.',
    metadata: { modelName: 'Parakeet TDT 0.6B v3', modelId: V3_ID, providerName: 'On-device' },
    timestamp: NOW - 20 * 60 * 1000,
  },
  {
    id: 'sample-reminder',
    text: 'Reminder: renew the domain before Friday and send the invoice to the accountant.',
    metadata: { modelName: 'Parakeet Ultra', modelId: ULTRA_ID, providerName: 'On-device' },
    timestamp: NOW - 3 * HOUR,
  },
  {
    id: 'sample-idea',
    text: 'Idea para el blog: explicar cómo funciona el dictado local y por qué ningún audio sale del equipo.',
    metadata: { modelName: 'Parakeet TDT 0.6B v3', modelId: V3_ID, providerName: 'On-device' },
    timestamp: NOW - 5 * HOUR,
  },
];

/** The one entry that shows the audio player. */
const RECORDINGS = [{ id: 'sample-reminder', durationMs: 14000 }];

const CUSTOM_WORDS = ['dotanote', 'sherpa-onnx', 'Kubernetes', 'Parakeet', 'para que Eti -> Parakeet'];

const APP_SETTINGS = {
  language: 'auto',
  languages: ['auto', 'es', 'en'],
  vad: true,
  removeFillers: false,
  customWords: CUSTOM_WORDS,
  unloadAfterIdle: false,
  showRecordingPill: true,
  pillPosition: 'bottom-center',
  openAtLogin: true,
  soundFeedback: false,
  vadAvailable: true,
  vadNote: null,
  languageNote: null,
};

const DICTATION_SETTINGS = {
  accelerator: 'Fn',
  pasteIntoFocusedApp: true,
  shortcutMode: 'auto',
  shortcutActive: true,
};

const APP_INFO = {
  version: '1.0.0',
  dataPath: '/Users/you/Library/Application Support/dotanote',
};

const STATUS_BY_ID = {
  [V3_ID]: 'ready',
  [ULTRA_ID]: 'installed',
  [WHISPER_SMALL_ID]: 'not-installed',
  [CANARY_ID]: 'not-installed',
};

/** The real names, sizes and licenses of the catalog, with a chosen state for each model. */
function buildCatalog() {
  const models = Object.entries(STATUS_BY_ID).map(([modelId, status]) => {
    const model = MODEL_CATALOG.find((candidate) => candidate.id === modelId);
    if (!model) throw new Error(`The model catalog has no ${modelId}; update tools/screenshots/sample-data.cjs.`);
    return {
      modelId,
      displayName: model.displayName,
      kind: model.kind ?? 'offline',
      languages: ['auto', ...['es', 'en'].filter((code) => model.languages.includes(code))],
      status,
      sizeBytes: model.totalBytes,
      license: { ...model.license },
    };
  });
  return {
    defaultModelId: V3_ID,
    activeModelId: V3_ID,
    activeModelName: models[0].displayName,
    models,
  };
}

module.exports = {
  APP_INFO,
  APP_SETTINGS,
  DICTATION_SETTINGS,
  HISTORY,
  RECORDINGS,
  buildCatalog,
  repoRoot: path.resolve(__dirname, '..', '..'),
};
