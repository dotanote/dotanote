'use strict';

const fs = require('node:fs');
const path = require('node:path');

const { DEFAULT_PILL_POSITION, PILL_POSITIONS, isPillPosition } = require('./recording-pill.cjs');
const { normalizeCustomWords } = require('./text-cleanup.cjs');

const SETTINGS_FILE_PATH = ['settings', 'app.json'];

const LANGUAGES = Object.freeze(['auto', 'es', 'en', 'ca']);

/** The languages the first-run assistant offers; `auto` is not a language someone dictates in. */
const PREFERRED_LANGUAGES = Object.freeze(['es', 'en', 'ca']);

const DEFAULT_APP_SETTINGS = Object.freeze({
  language: 'auto',
  vad: true,
  removeFillers: true,
  customWords: [],
  unloadAfterIdle: true,
  showRecordingPill: true,
  pillPosition: DEFAULT_PILL_POSITION,
  openAtLogin: false,
  soundFeedback: false,
  onboardingCompleted: false,
  preferredLanguages: [],
});

const BOOLEAN_FIELDS = [
  'vad',
  'removeFillers',
  'unloadAfterIdle',
  'showRecordingPill',
  'openAtLogin',
  'soundFeedback',
  'onboardingCompleted',
];

const STORED_FIELDS = [
  'language',
  'vad',
  'removeFillers',
  'customWords',
  'unloadAfterIdle',
  'showRecordingPill',
  'pillPosition',
  'openAtLogin',
  'soundFeedback',
  'onboardingCompleted',
  'preferredLanguages',
];

function resolveSettingsPath(userDataPath) {
  return path.join(userDataPath, ...SETTINGS_FILE_PATH);
}

function defaults() {
  return { ...DEFAULT_APP_SETTINGS, customWords: [], preferredLanguages: [] };
}

/** The offered languages of a list, once each and in the order given. */
function normalizePreferredLanguages(list) {
  return [...new Set(list.filter((code) => PREFERRED_LANGUAGES.includes(code)))];
}

/**
 * Checks an update coming from the renderer or the tray.
 *
 * Only the known fields come out, so a rejected or partial patch cannot leak
 * other keys into the stored file.
 */
function parseAppSettingsPatch(patch) {
  if (patch === null || typeof patch !== 'object' || Array.isArray(patch)) {
    return { ok: false, error: 'The settings update is not valid.' };
  }

  const parsed = {};

  if (patch.language !== undefined) {
    if (!LANGUAGES.includes(patch.language)) {
      return { ok: false, error: `The language must be one of ${LANGUAGES.join(', ')}.` };
    }
    parsed.language = patch.language;
  }

  if (patch.pillPosition !== undefined) {
    if (!isPillPosition(patch.pillPosition)) {
      return { ok: false, error: `The pill position must be one of ${PILL_POSITIONS.join(', ')}.` };
    }
    parsed.pillPosition = patch.pillPosition;
  }

  for (const field of BOOLEAN_FIELDS) {
    if (patch[field] !== undefined) {
      if (typeof patch[field] !== 'boolean') {
        return { ok: false, error: `The ${field} setting must be true or false.` };
      }
      parsed[field] = patch[field];
    }
  }

  if (patch.customWords !== undefined) {
    if (!Array.isArray(patch.customWords) || patch.customWords.some((entry) => typeof entry !== 'string')) {
      return { ok: false, error: 'The custom words must be a list of text.' };
    }
    parsed.customWords = normalizeCustomWords(patch.customWords);
  }

  if (patch.preferredLanguages !== undefined) {
    const list = patch.preferredLanguages;
    const valid =
      Array.isArray(list) &&
      list.length > 0 &&
      list.every((code) => PREFERRED_LANGUAGES.includes(code));
    if (!valid) {
      return {
        ok: false,
        error: `The preferred languages must be a list of at least one of ${PREFERRED_LANGUAGES.join(', ')}.`,
      };
    }
    parsed.preferredLanguages = normalizePreferredLanguages(list);
  }

  return { ok: true, patch: parsed };
}

/** The saved settings; each field falls back on its own when it is missing or invalid. */
function readAppSettings(userDataPath) {
  const result = defaults();

  let stored;
  try {
    stored = JSON.parse(fs.readFileSync(resolveSettingsPath(userDataPath), 'utf8'));
  } catch {
    return result;
  }
  if (stored === null || typeof stored !== 'object' || Array.isArray(stored)) {
    return result;
  }

  if (LANGUAGES.includes(stored.language)) result.language = stored.language;
  if (isPillPosition(stored.pillPosition)) result.pillPosition = stored.pillPosition;
  for (const field of BOOLEAN_FIELDS) {
    if (typeof stored[field] === 'boolean') result[field] = stored[field];
  }
  if (Array.isArray(stored.customWords)) {
    result.customWords = normalizeCustomWords(stored.customWords);
  }
  if (Array.isArray(stored.preferredLanguages)) {
    result.preferredLanguages = normalizePreferredLanguages(stored.preferredLanguages);
  }

  return result;
}

function writeAppSettings(userDataPath, settings) {
  const filePath = resolveSettingsPath(userDataPath);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  // Only the known fields reach the file, whatever else the object carries.
  const stored = {};
  for (const field of STORED_FIELDS) {
    stored[field] = settings[field];
  }
  fs.writeFileSync(filePath, `${JSON.stringify(stored, null, 2)}\n`);

  return filePath;
}

/**
 * The settings in memory with their file behind them.
 *
 * A failed write keeps the change for this session and reports it, so the
 * user is told instead of silently losing the choice on the next start.
 */
function createAppSettingsStore({ userDataPath, read = readAppSettings, write = writeAppSettings }) {
  let current = read(userDataPath);

  return {
    get: () => ({
      ...current,
      customWords: [...current.customWords],
      preferredLanguages: [...current.preferredLanguages],
    }),

    update(patch) {
      const parsed = parseAppSettingsPatch(patch);
      if (!parsed.ok) {
        return { ok: false, error: parsed.error, settings: this.get() };
      }

      current = { ...current, ...parsed.patch };
      try {
        write(userDataPath, current);
      } catch (error) {
        return {
          ok: true,
          settings: this.get(),
          warning: `The setting is applied but could not be saved: ${error?.message ?? 'unknown error'}.`,
        };
      }

      return { ok: true, settings: this.get() };
    },
  };
}

module.exports = {
  DEFAULT_APP_SETTINGS,
  LANGUAGES,
  PREFERRED_LANGUAGES,
  SETTINGS_FILE_PATH,
  createAppSettingsStore,
  parseAppSettingsPatch,
  readAppSettings,
  resolveSettingsPath,
  writeAppSettings,
};
