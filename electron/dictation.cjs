'use strict';

const fs = require('node:fs');
const path = require('node:path');

const { describeFnFailure } = require('./fn-key.cjs');
const { cleanTranscript } = require('./text-cleanup.cjs');

const SETTINGS_FILE_PATH = ['settings', 'dictation.json'];

/** The combo that works everywhere, and the one used when Fn cannot. */
const DEFAULT_ACCELERATOR = 'CommandOrControl+Shift+Space';

/** Not an Electron accelerator: the native helper reports it, not globalShortcut. */
const FN_ACCELERATOR = 'Fn';

/** Also reported by a native helper: a lone tap of the right Alt key on Windows. */
const RIGHT_ALT_ACCELERATOR = 'RightAlt';

function defaultAccelerator(platform) {
  if (platform === 'darwin') return FN_ACCELERATOR;
  if (platform === 'win32') return RIGHT_ALT_ACCELERATOR;

  return DEFAULT_ACCELERATOR;
}

const SHORTCUT_MODES = ['auto', 'hold', 'toggle'];

function defaultSettings(platform) {
  return {
    accelerator: defaultAccelerator(platform),
    pasteIntoFocusedApp: true,
    shortcutMode: 'auto',
  };
}

const MAX_ACCELERATOR_LENGTH = 64;

function resolveSettingsPath(userDataPath) {
  return path.join(userDataPath, ...SETTINGS_FILE_PATH);
}

/**
 * `Fn`, `RightAlt` (Windows only), or only letters, digits and `+` with at least one modifier.
 * A value that passes can still be refused by the OS, which `apply` reports.
 */
function isValidAccelerator(value, platform = process.platform) {
  if (value === FN_ACCELERATOR) {
    return true;
  }
  if (value === RIGHT_ALT_ACCELERATOR) {
    // Only the Windows helper reports right Alt; elsewhere no shortcut would ever fire.
    return platform === 'win32';
  }

  return (
    typeof value === 'string' &&
    value.length <= MAX_ACCELERATOR_LENGTH &&
    /^[A-Za-z0-9+]+$/.test(value) &&
    value.includes('+') &&
    // The helper only reports the key alone, so a combo with it can never fire.
    !value.split('+').includes(RIGHT_ALT_ACCELERATOR)
  );
}

/**
 * Checks an update coming from the renderer before anything is applied.
 *
 * Returns only the known fields, so a rejected or partial patch cannot leak
 * other keys into the stored file.
 */
function parseSettingsPatch(patch, platform = process.platform) {
  if (patch === null || typeof patch !== 'object' || Array.isArray(patch)) {
    return { ok: false, error: 'The dictation settings update is not valid.' };
  }

  const parsed = {};

  if (patch.accelerator !== undefined) {
    if (typeof patch.accelerator !== 'string') {
      return { ok: false, error: 'The shortcut must be text.' };
    }
    if (!isValidAccelerator(patch.accelerator, platform)) {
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

  if (patch.shortcutMode !== undefined) {
    if (!SHORTCUT_MODES.includes(patch.shortcutMode)) {
      return { ok: false, error: 'The shortcut mode must be auto, hold or toggle.' };
    }
    parsed.shortcutMode = patch.shortcutMode;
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

  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(resolveSettingsPath(userDataPath), 'utf8'));
  } catch {
    return defaults;
  }

  const stored = parsed !== null && typeof parsed === 'object' ? parsed : {};

  return {
    accelerator: isValidAccelerator(stored.accelerator, platform)
      ? stored.accelerator
      : defaults.accelerator,
    pasteIntoFocusedApp:
      typeof stored.pasteIntoFocusedApp === 'boolean'
        ? stored.pasteIntoFocusedApp
        : defaults.pasteIntoFocusedApp,
    shortcutMode: SHORTCUT_MODES.includes(stored.shortcutMode)
      ? stored.shortcutMode
      : defaults.shortcutMode,
  };
}

function writeDictationSettings(userDataPath, settings) {
  const filePath = resolveSettingsPath(userDataPath);
  const { accelerator, pasteIntoFocusedApp, shortcutMode } = settings;
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(
    filePath,
    `${JSON.stringify({ accelerator, pasteIntoFocusedApp, shortcutMode }, null, 2)}\n`
  );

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

    let registered;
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

const ESCAPE_ACCELERATOR = 'Escape';

/**
 * Cancels a recording with Escape.
 *
 * Escape is registered only while the recorder is recording and released the
 * moment it is not, because a global shortcut swallows the key for every
 * other app. A registration another app already holds is skipped quietly:
 * the Fn plus another key cancel still works and the next recording retries.
 */
function createEscapeCancel({ globalShortcut, onCancel }) {
  let registered = false;

  function release() {
    if (!registered) {
      return;
    }
    registered = false;
    try {
      globalShortcut.unregister(ESCAPE_ACCELERATOR);
    } catch {
      // Nothing is left to release.
    }
  }

  function sync(state) {
    if (state !== 'recording') {
      release();
      return;
    }
    if (registered) {
      return;
    }

    try {
      registered = globalShortcut.register(ESCAPE_ACCELERATOR, onCancel) === true;
    } catch {
      registered = false;
    }
  }

  return { sync, dispose: release, isRegistered: () => registered };
}

/**
 * Chooses between the two ways a dictation shortcut can be triggered: a key
 * through the native helper (Fn on macOS, right Alt on Windows), or a combo
 * through the OS.
 *
 * The same rule holds for both: the new mechanism has to work before the old
 * one is released, so a refused change never leaves the user without one.
 *
 * `nativeAccelerator` is the one key the platform's helper serves; the other
 * is treated like any combo, which the OS refuses.
 */
function createDictationController({
  shortcut,
  fnMonitor,
  onFnLost,
  fallbackAccelerator = DEFAULT_ACCELERATOR,
  nativeAccelerator = FN_ACCELERATOR,
}) {
  function isNativeKey(accelerator) {
    return accelerator === nativeAccelerator;
  }

  async function apply(accelerator) {
    if (isNativeKey(accelerator)) {
      if (fnMonitor.isRunning()) {
        return { ok: true };
      }

      const started = await fnMonitor.start();
      if (!started.ok) {
        return {
          ok: false,
          reason: started.reason,
          error:
            `The ${describeNativeKey(accelerator)} key is unavailable: ` +
            `${describeFnFailure(started.reason, accelerator)}.`,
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
    if (applied.ok || !isNativeKey(accelerator)) {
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
    return isNativeKey(accelerator) ? fnMonitor.isRunning() : shortcut.current() !== null;
  }

  function dispose() {
    shortcut.dispose();
    fnMonitor.stop();
  }

  return { apply, start, handleFnExit, isActive, isNativeKey, dispose };
}

/** The key as the user knows it, for messages. */
function describeNativeKey(accelerator) {
  return accelerator === RIGHT_ALT_ACCELERATOR ? 'Right Alt' : 'Fn';
}

const PASTE_NOT_ALLOWED_REASON = 'no-accessibility';

/** What the user is told when the paste did not reach the app; the text is in the clipboard either way. */
function describePasteFailure(reason, appName) {
  if (reason === PASTE_NOT_ALLOWED_REASON) {
    return {
      type: 'warning',
      title: 'Paste not allowed',
      description:
        `Allow ${appName} in System Settings > Privacy & Security > Accessibility to paste. ` +
        'The text is on the clipboard.',
    };
  }

  return {
    type: 'warning',
    title: 'Paste failed',
    description: 'Could not paste. The text is on the clipboard (Cmd+V).',
  };
}

/** The notice must never turn a copied transcript into an error. */
function notifyPasteFailure(error, deps) {
  if (typeof deps.notify !== 'function') return false;

  try {
    deps.notify(describePasteFailure(error?.reason, deps.accessibilityAppName?.() ?? 'dotanote'));
    return true;
  } catch {
    return false;
  }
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

  const blocked = pasteBlockedReason(deps);
  if (blocked) {
    deps.clipboard.writeText(text);
    return { copied: true, pasted: false, reason: blocked };
  }

  // `pasteText` saves and restores the previous clipboard around the paste;
  // without it the text simply stays in the clipboard.
  if (deps.pasteText) {
    try {
      const { restored } = await deps.pasteText(text);
      return { copied: true, pasted: true, restored };
    } catch (error) {
      deps.clipboard.writeText(text);
      const notified = notifyPasteFailure(error, deps);
      return { copied: true, pasted: false, reason: 'failed', ...(notified ? { notified } : {}) };
    }
  }

  deps.clipboard.writeText(text);
  try {
    await deps.sendPasteKeystroke();
  } catch {
    return { copied: true, pasted: false, reason: 'failed' };
  }

  return { copied: true, pasted: true };
}

function pasteBlockedReason(deps) {
  if (deps.platform !== 'darwin') {
    return 'unsupported';
  }
  if (!deps.pasteEnabled) {
    return 'disabled';
  }
  // The user dictated inside dotanote: a paste would land in dotanote itself.
  if (deps.isAppFocused()) {
    return 'app-focused';
  }
  if (!deps.isAccessibilityTrusted()) {
    return 'accessibility';
  }

  return null;
}

/** The samples of an IPC buffer, or null when it is not a whole number of floats. */
function readSamples(buffer) {
  try {
    return new Float32Array(buffer);
  } catch {
    return null;
  }
}

/**
 * What happens to a recording between the renderer and the paste: voice
 * detection trims it, the model transcribes it, the cleanup tidies the text
 * and the recent list remembers it.
 *
 * A recording with no speech never reaches the model and comes back with an
 * empty text, which the renderer treats as nothing to paste.
 */
function createTranscriptionPipeline({ modelService, getSettings, vad, history, idle }) {
  const inFlight = new Set();

  async function transcribe(buffer) {
    const settings = getSettings();
    const ticket = { cancelled: false };
    inFlight.add(ticket);
    idle?.markBusy();

    try {
      let payload = buffer;
      const samples = settings.vad ? readSamples(buffer) : null;

      if (samples !== null) {
        const gated = vad.process(samples);
        if (gated.available && !gated.speech) {
          return { text: '', metadata: modelService.getActiveMetadata(), elapsedMs: 0, noSpeech: true };
        }
        if (gated.available) {
          payload = gated.samples.buffer;
        }
      }

      const result = await modelService.transcribe(payload);
      if (ticket.cancelled) {
        // The model cannot be interrupted, so the text is simply thrown away.
        return { ...result, text: '', cancelled: true };
      }
      const text = cleanTranscript(result.text, settings);
      history.add(text);

      return { ...result, text };
    } finally {
      inFlight.delete(ticket);
      idle?.markIdle();
    }
  }

  /** Drops the result of every transcription running now, not the ones that start later. */
  function cancel() {
    for (const ticket of inFlight) ticket.cancelled = true;
  }

  return { transcribe, cancel };
}

module.exports = {
  createTranscriptionPipeline,
  DEFAULT_ACCELERATOR,
  FN_ACCELERATOR,
  RIGHT_ALT_ACCELERATOR,
  SETTINGS_FILE_PATH,
  createDictationController,
  createDictationShortcut,
  createEscapeCancel,
  defaultAccelerator,
  defaultSettings,
  describeNativeKey,
  describePasteFailure,
  insertText,
  isValidAccelerator,
  parseSettingsPatch,
  readDictationSettings,
  resolveSettingsPath,
  writeDictationSettings,
};
