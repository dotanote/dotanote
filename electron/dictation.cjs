'use strict';

const fs = require('node:fs');
const path = require('node:path');

const { describeFnFailure } = require('./fn-key.cjs');

const SETTINGS_FILE_PATH = ['settings', 'dictation.json'];

/** The combo that works everywhere, and the one used when Fn cannot. */
const DEFAULT_ACCELERATOR = 'CommandOrControl+Shift+Space';

/** Not an Electron accelerator: the native helper reports it, not globalShortcut. */
const FN_ACCELERATOR = 'Fn';

function defaultAccelerator(platform) {
  return platform === 'darwin' ? FN_ACCELERATOR : DEFAULT_ACCELERATOR;
}

function defaultSettings(platform) {
  return { accelerator: defaultAccelerator(platform), pasteIntoFocusedApp: true };
}

const MAX_ACCELERATOR_LENGTH = 64;

function resolveSettingsPath(userDataPath) {
  return path.join(userDataPath, ...SETTINGS_FILE_PATH);
}

/**
 * `Fn`, or only letters, digits and `+` with at least one modifier. A value
 * that passes can still be refused by the OS, which `apply` reports.
 */
function isValidAccelerator(value) {
  if (value === FN_ACCELERATOR) {
    return true;
  }

  return (
    typeof value === 'string' &&
    value.length <= MAX_ACCELERATOR_LENGTH &&
    /^[A-Za-z0-9+]+$/.test(value) &&
    value.includes('+')
  );
}

/**
 * Checks an update coming from the renderer before anything is applied.
 *
 * Returns only the known fields, so a rejected or partial patch cannot leak
 * other keys into the stored file.
 */
function parseSettingsPatch(patch) {
  if (patch === null || typeof patch !== 'object' || Array.isArray(patch)) {
    return { ok: false, error: 'The dictation settings update is not valid.' };
  }

  const parsed = {};

  if (patch.accelerator !== undefined) {
    if (typeof patch.accelerator !== 'string') {
      return { ok: false, error: 'The shortcut must be text.' };
    }
    if (!isValidAccelerator(patch.accelerator)) {
      return {
        ok: false,
        error: `${patch.accelerator} is not a valid shortcut. Use at least one modifier and one key.`,
      };
    }
    parsed.accelerator = patch.accelerator;
  }

  if (patch.pasteIntoFocusedApp !== undefined) {
    if (typeof patch.pasteIntoFocusedApp !== 'boolean') {
      return { ok: false, error: 'The paste setting must be true or false.' };
    }
    parsed.pasteIntoFocusedApp = patch.pasteIntoFocusedApp;
  }

  return { ok: true, patch: parsed };
}

/**
 * The saved dictation settings.
 *
 * Each field falls back on its own, so one bad value does not discard the
 * other choice and the shortcut always has something registrable.
 */
function readDictationSettings(userDataPath, platform = process.platform) {
  const defaults = defaultSettings(platform);

  let parsed = null;
  try {
    parsed = JSON.parse(fs.readFileSync(resolveSettingsPath(userDataPath), 'utf8'));
  } catch {
    return defaults;
  }

  const stored = parsed !== null && typeof parsed === 'object' ? parsed : {};

  return {
    accelerator: isValidAccelerator(stored.accelerator)
      ? stored.accelerator
      : defaults.accelerator,
    pasteIntoFocusedApp:
      typeof stored.pasteIntoFocusedApp === 'boolean'
        ? stored.pasteIntoFocusedApp
        : defaults.pasteIntoFocusedApp,
  };
}

function writeDictationSettings(userDataPath, settings) {
  const filePath = resolveSettingsPath(userDataPath);
  const { accelerator, pasteIntoFocusedApp } = settings;
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, `${JSON.stringify({ accelerator, pasteIntoFocusedApp }, null, 2)}\n`);

  return filePath;
}

/**
 * Owns the one global shortcut that toggles dictation.
 *
 * A change registers the new accelerator before releasing the old one, so a
 * refused accelerator never leaves the user without a working shortcut.
 */
function createDictationShortcut({ globalShortcut, onTrigger }) {
  let active = null;

  function apply(accelerator) {
    if (accelerator === active) {
      return { ok: true };
    }

    let registered = false;
    try {
      registered = globalShortcut.register(accelerator, onTrigger);
    } catch {
      registered = false;
    }

    if (!registered) {
      return {
        ok: false,
        error: `${accelerator} is already used by another app or is not a valid shortcut.`,
      };
    }

    if (active !== null) {
      globalShortcut.unregister(active);
    }
    active = accelerator;

    return { ok: true };
  }

  function dispose() {
    if (active !== null) {
      globalShortcut.unregister(active);
      active = null;
    }
  }

  return { apply, current: () => active, dispose };
}

/**
 * Chooses between the two ways a dictation shortcut can be triggered: the
 * Fn key through the native helper, or a combo through the OS.
 *
 * The same rule holds for both: the new mechanism has to work before the old
 * one is released, so a refused change never leaves the user without one.
 */
function createDictationController({
  shortcut,
  fnMonitor,
  onFnLost,
  fallbackAccelerator = DEFAULT_ACCELERATOR,
}) {
  async function apply(accelerator) {
    if (accelerator === FN_ACCELERATOR) {
      if (fnMonitor.isRunning()) {
        return { ok: true };
      }

      const started = await fnMonitor.start();
      if (!started.ok) {
        return {
          ok: false,
          reason: started.reason,
          error: `The Fn key is unavailable: ${describeFnFailure(started.reason)}.`,
        };
      }

      shortcut.dispose();
      return { ok: true };
    }

    const applied = shortcut.apply(accelerator);
    if (applied.ok) {
      fnMonitor.stop();
    }

    return applied;
  }

  /** Applies the saved shortcut at startup, using the combo when Fn cannot run. */
  async function start(accelerator) {
    const applied = await apply(accelerator);
    if (applied.ok || accelerator !== FN_ACCELERATOR) {
      return applied;
    }

    const fallback = shortcut.apply(fallbackAccelerator);

    return { ...applied, fallback: fallback.ok ? fallbackAccelerator : null };
  }

  function handleFnExit(reason) {
    // A combo is already registered when the user switched away from Fn.
    if (shortcut.current() !== null) {
      return;
    }

    const fallback = shortcut.apply(fallbackAccelerator);
    onFnLost({ reason, fallback: fallback.ok ? fallbackAccelerator : null });
  }

  function isActive(accelerator) {
    return accelerator === FN_ACCELERATOR ? fnMonitor.isRunning() : shortcut.current() !== null;
  }

  function dispose() {
    shortcut.dispose();
    fnMonitor.stop();
  }

  return { apply, start, handleFnExit, isActive, dispose };
}

/**
 * Puts the transcript in the clipboard and, when allowed, pastes it into the
 * app that has the cursor.
 *
 * The copy always happens: it is the fallback the user can rely on whenever
 * the paste is not possible.
 */
async function insertText(text, deps) {
  if (typeof text !== 'string' || text.trim() === '') {
    return { copied: false, pasted: false, reason: 'empty' };
  }

  deps.clipboard.writeText(text);

  if (deps.platform !== 'darwin') {
    return { copied: true, pasted: false, reason: 'unsupported' };
  }
  if (!deps.pasteEnabled) {
    return { copied: true, pasted: false, reason: 'disabled' };
  }
  // The user dictated inside dotanote: a paste would land in dotanote itself.
  if (deps.isAppFocused()) {
    return { copied: true, pasted: false, reason: 'app-focused' };
  }
  if (!deps.isAccessibilityTrusted()) {
    return { copied: true, pasted: false, reason: 'accessibility' };
  }

  try {
    await deps.sendPasteKeystroke();
  } catch {
    return { copied: true, pasted: false, reason: 'failed' };
  }

  return { copied: true, pasted: true };
}

module.exports = {
  DEFAULT_ACCELERATOR,
  FN_ACCELERATOR,
  SETTINGS_FILE_PATH,
  createDictationController,
  createDictationShortcut,
  defaultAccelerator,
  defaultSettings,
  insertText,
  isValidAccelerator,
  parseSettingsPatch,
  readDictationSettings,
  resolveSettingsPath,
  writeDictationSettings,
};
