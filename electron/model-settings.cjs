'use strict';

const fs = require('node:fs');
const path = require('node:path');

const { getDefaultModel, getModelById } = require('./model-catalog.cjs');
const { canSelectModel } = require('./recognizer.cjs');

const SETTINGS_FILE_PATH = ['settings', 'local-model.json'];

function resolveSettingsPath(userDataPath) {
  return path.join(userDataPath, ...SETTINGS_FILE_PATH);
}

/**
 * The model the user chose, or the default one.
 *
 * A missing, broken, unknown or not selectable file falls back to the default
 * model: the app must always start with a model it can run and the settings
 * can offer.
 */
function readSelectedModelId(userDataPath) {
  try {
    const raw = fs.readFileSync(resolveSettingsPath(userDataPath), 'utf8');
    const parsed = JSON.parse(raw);
    const model = typeof parsed?.modelId === 'string' ? getModelById(parsed.modelId) : undefined;

    return model && canSelectModel(model) ? model.id : getDefaultModel().id;
  } catch {
    return getDefaultModel().id;
  }
}

function writeSelectedModelId(userDataPath, modelId) {
  const filePath = resolveSettingsPath(userDataPath);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, `${JSON.stringify({ modelId }, null, 2)}\n`);

  return filePath;
}

module.exports = {
  SETTINGS_FILE_PATH,
  readSelectedModelId,
  resolveSettingsPath,
  writeSelectedModelId,
};
