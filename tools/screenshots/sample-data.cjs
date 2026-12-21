'use strict';

/* global __dirname -- CommonJS, not linted as an Electron file */

/**
 * Sample data for the README screenshots: the bench samples as notes, and
 * fictional settings. Nothing here comes from a real machine: no names of real
 * people, no personal paths, no keys.
 */

const fs = require('node:fs');
const path = require('node:path');

const { MODEL_CATALOG } = require('../../electron/model-catalog.cjs');

const V3_ID = 'parakeet-tdt-0.6b-v3-int8';
const ULTRA_ID = 'parakeet-ultra-int8';
const WHISPER_SMALL_ID = 'whisper-small-int8';
const CANARY_ID = 'canary-180m-flash-int8';

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
// The statistics panel counts today and this week from the real clock, so the
// notes are dated from the moment of the capture.
const NOW = Date.now();

const SAMPLES_DIR = path.join(__dirname, '..', '..', 'samples');

/**
 * The notes are the bench samples (samples/*.txt), each with its synthetic
 * recording as the audio, so every card shows the player as in the real app.
 */
const SAMPLE_NOTES = [
  { name: 'en-01', modelId: V3_ID, modelName: 'Parakeet TDT 0.6B v3', ago: 25 * MINUTE, isPinned: true },
  { name: 'en-04', modelId: V3_ID, modelName: 'Parakeet TDT 0.6B v3', ago: 2 * HOUR },
  { name: 'en-03', modelId: ULTRA_ID, modelName: 'Parakeet Ultra', ago: 26 * HOUR },
  { name: 'en-02', modelId: V3_ID, modelName: 'Parakeet TDT 0.6B v3', ago: 28 * HOUR },
];

/** 16 kHz, 16-bit mono, as samples/README.md describes them. */
const WAV_BYTES_PER_MS = (16000 * 2) / 1000;

/** The size of the `data` chunk; ffmpeg adds a LIST chunk, so the header is not always 44 bytes. */
function wavDataBytes(file) {
  const bytes = fs.readFileSync(file);
  for (let offset = 12; offset + 8 <= bytes.length; ) {
    const size = bytes.readUInt32LE(offset + 4);
    if (bytes.toString('ascii', offset, offset + 4) === 'data') return size;
    offset += 8 + size + (size % 2);
  }
  throw new Error(`${file} has no data chunk.`);
}

const HISTORY = SAMPLE_NOTES.map((note) => ({
  id: `sample-${note.name}`,
  text: fs.readFileSync(path.join(SAMPLES_DIR, `${note.name}.txt`), 'utf8').trim(),
  metadata: { modelName: note.modelName, modelId: note.modelId, providerName: 'On-device' },
  timestamp: NOW - note.ago,
  isPinned: note.isPinned === true,
}));

function wavPath(id) {
  const note = SAMPLE_NOTES.find((candidate) => `sample-${candidate.name}` === id);
  return note ? path.join(SAMPLES_DIR, `${note.name}.wav`) : null;
}

const RECORDINGS = HISTORY.map((entry) => ({
  id: entry.id,
  durationMs: Math.round(wavDataBytes(wavPath(entry.id)) / WAV_BYTES_PER_MS),
}));

/** What the Transcript page gets back for the dropped file. */
const TRANSCRIBED_FILE_TEXT =
  'Interview with the design team about the new onboarding flow and what ships in the next release.';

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
  // The footer shows the version of the build that is captured.
  version: require('../../package.json').version,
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
  TRANSCRIBED_FILE_TEXT,
  buildCatalog,
  wavPath,
  repoRoot: path.resolve(__dirname, '..', '..'),
};
