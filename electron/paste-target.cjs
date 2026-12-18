'use strict';

/*
 * Wiring in main.cjs
 *
 *   const pasteTarget = createPasteTarget({
 *     runHelper: createHelperRunner({ helperPath: PASTEBOARD_HELPER, execFile }),
 *     ownPid: process.pid,
 *     fallbackPaste: sendPasteKeystroke, // the old osascript keystroke, used only when the helper is not built
 *   });
 *
 *   - Recording start (the moment the hotkey or the tray starts a dictation,
 *     before any dotanote window or the pill is shown or focused):
 *       void pasteTarget.remember();
 *     It never throws and need not be awaited; pasteInto() waits for it.
 *   - Recording cancelled: pasteTarget.forget().
 *   - Paste time: pasteWithoutClobbering(text, { pasteboard, sendPaste: pasteTarget.pasteInto })
 *     A failed paste rejects with an error whose `reason` is one of
 *     'no-accessibility' | 'target-gone' | 'helper-missing' | 'timeout' | 'error',
 *     and the dictated text stays in the clipboard.
 */

/** One answer from the helper is never worth more than this. */
const DEFAULT_TIMEOUT_MS = 2000;

class HelperTimeoutError extends Error {
  constructor() {
    super('The pasteboard helper did not answer in time.');
    this.code = 'ETIMEDOUT';
  }
}

/**
 * Runs the native helper once. A non-zero exit still resolves, because the
 * helper reports its reasons on stdout; only a missing binary (ENOENT) and a
 * helper that had to be killed (ETIMEDOUT) reject.
 */
function createHelperRunner({ helperPath, execFile }) {
  return (args, { timeoutMs }) =>
    new Promise((resolve, reject) => {
      execFile(helperPath, args, { timeout: timeoutMs }, (error, stdout) => {
        if (!error) {
          resolve({ stdout, exitCode: 0 });
        } else if (error.code === 'ENOENT') {
          reject(error);
        } else if (error.killed) {
          reject(new HelperTimeoutError());
        } else if (typeof error.code === 'number') {
          resolve({ stdout, exitCode: error.code });
        } else {
          reject(error);
        }
      });
    });
}

function parseFrontmost(output) {
  const match = /^(\d+)(?:[ \t]+(\S*))?$/.exec(output.trim());
  if (!match) return null;

  return { pid: Number.parseInt(match[1], 10), bundleId: match[2] ?? '' };
}

/**
 * Sends Cmd+V to the app the user was typing in when the dictation started.
 *
 * The recording and the transcription take seconds, during which dotanote's
 * own window or pill may have taken the focus; a Cmd+V sent then would land
 * in dotanote or nowhere. Remembering the app and bringing it back first
 * makes the paste land where the user was.
 */
function createPasteTarget({ runHelper, ownPid, timeoutMs = DEFAULT_TIMEOUT_MS, fallbackPaste }) {
  let target = null;
  let pendingRemember = null;

  /** Each helper call gets its own deadline, whatever the runner does. */
  function call(args) {
    let timer;
    const deadline = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new HelperTimeoutError()), timeoutMs);
    });

    return Promise.race([runHelper(args, { timeoutMs }), deadline]).finally(() => {
      clearTimeout(timer);
    });
  }

  async function frontmost() {
    const { stdout } = await call(['frontmost']);
    return parseFrontmost(stdout);
  }

  async function rememberNow() {
    target = null;
    try {
      const app = await frontmost();
      // Pasting into dotanote itself is never what the user dictated for.
      target = app && app.pid !== ownPid ? app : null;
    } catch {
      // Without a target the paste goes to whatever is frontmost, as before.
    }

    return target;
  }

  function remember() {
    pendingRemember = rememberNow();
    return pendingRemember;
  }

  function forget() {
    target = null;
  }

  function failureFrom(error) {
    if (error?.code === 'ETIMEDOUT') return { pasted: false, reason: 'timeout' };
    return { pasted: false, reason: 'error' };
  }

  /** Brings the target to the front; returns a failure result, or null when it is there. */
  async function bringToFront(app) {
    const current = await frontmost();
    if (current?.pid === app.pid) return null;

    const { stdout } = await call(['activate', '--pid', String(app.pid)]);
    switch (stdout.trim()) {
      case 'active':
        return null;
      case 'gone':
        return { pasted: false, reason: 'target-gone' };
      case 'timeout':
        return { pasted: false, reason: 'timeout' };
      default:
        return { pasted: false, reason: 'error' };
    }
  }

  async function pasteWithHelper(app) {
    if (app) {
      const failure = await bringToFront(app);
      if (failure) return failure;
    }

    const args = app ? ['paste', '--pid', String(app.pid)] : ['paste'];
    const { stdout } = await call(args);
    switch (stdout.trim()) {
      case 'pasted':
        return { pasted: true };
      case 'no-accessibility':
        return { pasted: false, reason: 'no-accessibility' };
      case 'error:target-gone':
        return { pasted: false, reason: 'target-gone' };
      default:
        return { pasted: false, reason: 'error' };
    }
  }

  async function pasteInto() {
    if (pendingRemember) await pendingRemember;

    const app = target;
    target = null;
    pendingRemember = null;

    try {
      return await pasteWithHelper(app);
    } catch (error) {
      if (error?.code !== 'ENOENT') return failureFrom(error);
    }

    // The helper binary is not there: the old keystroke is all that is left.
    if (!fallbackPaste) return { pasted: false, reason: 'helper-missing' };
    try {
      await fallbackPaste();
      return { pasted: true };
    } catch {
      return { pasted: false, reason: 'error' };
    }
  }

  return { remember, forget, pasteInto };
}

/**
 * Decides when the paste target is remembered or dropped.
 *
 * The shortcut and the menu bar ask for a recording before the renderer has
 * started it, which is the last moment the app the user is in is certainly
 * frontmost. A recording started from the window reports only its state, so
 * that report is the fallback; a recording already remembered is not
 * remembered twice.
 */
function createPasteTargetTracker(pasteTarget) {
  let remembered = false;

  function remember() {
    remembered = true;
    try {
      Promise.resolve(pasteTarget.remember()).catch(() => undefined);
    } catch {
      // Without a remembered app the paste goes to whatever is frontmost.
    }
  }

  return {
    /** A start or stop was requested; only a start remembers. */
    recordingRequested(state) {
      if (state !== 'recording') remember();
    },

    stateChanged(state) {
      if (state !== 'recording') {
        remembered = false;
      } else if (!remembered) {
        remember();
      }
    },

    cancelled() {
      remembered = false;
      pasteTarget.forget();
    },
  };
}

module.exports = {
  DEFAULT_TIMEOUT_MS,
  createHelperRunner,
  createPasteTarget,
  createPasteTargetTracker,
};
