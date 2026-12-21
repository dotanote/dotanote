'use strict';

const DEFAULT_START_TIMEOUT_MS = 3000;

const FAILURE_DESCRIPTIONS = {
  missing: 'the Fn key helper is not built (run pnpm desktop on a Mac with the Command Line Tools)',
  accessibility: 'Accessibility is not allowed for dotanote',
  failed: 'the Fn key helper could not start',
};

const RIGHT_ALT_FAILURE_DESCRIPTIONS = {
  missing: 'the Right Alt helper is not built (install Go and run pnpm desktop on Windows)',
  failed: 'the Right Alt helper could not start',
};

/**
 * Turns the helper's raw events into taps.
 *
 * Fn is also a modifier (Fn+F1, Fn+Delete), so only a press that is released
 * with no other key or modifier in between counts.
 */
function createFnTapDetector(onTap) {
  let pending = false;

  function feed(event) {
    switch (event) {
      case 'fn-down':
        pending = true;
        break;
      case 'key':
      case 'other-modifier':
        pending = false;
        break;
      case 'fn-up':
        if (pending) {
          pending = false;
          onTap();
        }
        break;
      case 'tap':
        // The Windows helper has already checked that nothing else was pressed.
        onTap();
        break;
      default:
        break;
    }
  }

  return { feed };
}

/** A press shorter than this is a tap; a longer one is a hold. */
const TAP_THRESHOLD_MS = 300;

/** Monotonic: a clock change while Fn is held must not turn a hold into a tap. */
const monotonicNow = () => performance.now();

/**
 * Decides what a Fn press means for dictation.
 *
 * `auto` records while Fn is down and stops on release, but a tap shorter
 * than the threshold latches the recording so the next tap stops it. `hold`
 * is the strict form: a tap shorter than the threshold is a slip, so the
 * recording it started is discarded instead of latched. `toggle` only reacts
 * to a released press. In every mode a press that is used with another key
 * or modifier (Fn+F1) is never a dictation gesture: a recording that press
 * started is cancelled.
 *
 * `sync` tells the machine what the recorder is really doing, so a start that
 * failed or a recording stopped from the window cannot leave it out of step.
 */
function createFnShortcutMachine({
  getMode = () => 'auto',
  now = monotonicNow,
  tapThresholdMs = TAP_THRESHOLD_MS,
  onStart = () => undefined,
  onStop = () => undefined,
  onCancel = () => undefined,
}) {
  let recording = false;
  let down = false;
  let dirty = false;
  let startedByPress = false;
  let pressMode = 'auto';
  let downAt = 0;

  function feed(event) {
    switch (event) {
      case 'fn-down':
        if (down) return;
        down = true;
        dirty = false;
        downAt = now();
        pressMode = getMode();
        startedByPress = false;
        if (pressMode !== 'toggle' && !recording) {
          recording = true;
          startedByPress = true;
          onStart();
        }
        break;
      case 'tap':
        // Right Alt is also AltGr, which types characters, so the helper cannot
        // report the press before knowing it was alone. With no press in
        // progress there is nothing to hold, so every mode toggles.
        recording = !recording;
        startedByPress = false;
        if (recording) onStart();
        else onStop();
        break;
      case 'key':
      case 'other-modifier':
        if (!down || dirty) return;
        dirty = true;
        if (startedByPress) {
          recording = false;
          startedByPress = false;
          onCancel();
        }
        break;
      case 'fn-up':
        if (!down) return;
        down = false;
        if (dirty) return;

        if (pressMode === 'toggle') {
          recording = !recording;
          if (recording) onStart();
          else onStop();
          return;
        }

        if (startedByPress && now() - downAt < tapThresholdMs) {
          if (pressMode === 'auto') {
            // A tap: the recording stays on until the next tap.
            return;
          }
          recording = false;
          startedByPress = false;
          onCancel();
          return;
        }
        recording = false;
        onStop();
        break;
      default:
        break;
    }
  }

  function sync(isRecording) {
    recording = isRecording;
    if (!isRecording) startedByPress = false;
  }

  /**
   * Forgets a press in progress. The helper that reports the release died, so
   * waiting for it would swallow the next real press. The recording itself is
   * left to `sync`, which follows the recorder.
   */
  function reset() {
    down = false;
    dirty = false;
    startedByPress = false;
  }

  return { feed, sync, reset, isRecording: () => recording };
}

/** One line of the helper's stdout as an event, or null when it is not one. */
function parseHelperLine(line) {
  const text = line.trim();

  if (
    text === 'fn-down' ||
    text === 'fn-up' ||
    text === 'key' ||
    text === 'other-modifier' ||
    text === 'tap'
  ) {
    return { type: text };
  }

  const ready = /^ready trusted=(true|false)$/.exec(text);
  if (ready) {
    return { type: 'ready', trusted: ready[1] === 'true' };
  }

  return null;
}

/** `key` is the accelerator the helper serves: `Fn` (the default) or `RightAlt`. */
function describeFnFailure(reason, key = 'Fn') {
  const descriptions = key === 'RightAlt' ? RIGHT_ALT_FAILURE_DESCRIPTIONS : FAILURE_DESCRIPTIONS;

  return descriptions[reason] ?? descriptions.failed;
}

/**
 * Runs the native helper that reports Fn presses and feeds them to a tap
 * detector.
 *
 * `start` settles once the helper says whether it can see keys, so the caller
 * knows before relying on it. `onExit` only fires for a helper that dies on
 * its own after it started, never for `stop`.
 */
function createFnKeyMonitor({
  spawn,
  binaryPath,
  exists = () => true,
  onTap = () => undefined,
  onEvent = () => undefined,
  onExit = () => undefined,
  startTimeoutMs = DEFAULT_START_TIMEOUT_MS,
}) {
  let child = null;
  let running = false;
  let pending = null;
  let cancelPending = () => undefined;

  function start() {
    if (running) {
      return Promise.resolve({ ok: true });
    }

    // A second helper would be orphaned: only the last spawned one is tracked.
    if (pending !== null) {
      return pending;
    }

    if (!exists(binaryPath)) {
      return Promise.resolve({ ok: false, reason: 'missing' });
    }

    const attempt = new Promise((resolve) => {
      let spawned = null;
      try {
        // Piped stdin lets the helper notice when this process dies.
        spawned = spawn(binaryPath, [], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
      } catch {
        resolve({ ok: false, reason: 'failed' });
        return;
      }

      const detector = createFnTapDetector(() => {
        if (child === spawned) onTap();
      });
      let settled = false;
      let buffered = '';
      let timer = null;

      function settle(result) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(result);
      }

      cancelPending = () => settle({ ok: false, reason: 'failed' });

      function fail(reason, kill) {
        if (child === spawned) child = null;
        running = false;
        if (kill) spawned.kill();
        settle({ ok: false, reason });
      }

      function handleLine(line) {
        const event = parseHelperLine(line);
        if (event === null) return;

        if (event.type === 'ready') {
          if (settled) return;
          if (!event.trusted) {
            fail('accessibility', true);
            return;
          }
          running = true;
          settle({ ok: true });
          return;
        }

        if (running) {
          detector.feed(event.type);
          onEvent(event.type);
        }
      }

      child = spawned;

      spawned.stdout.on('data', (chunk) => {
        if (child !== spawned) return;
        buffered += chunk.toString();
        const lines = buffered.split('\n');
        buffered = lines.pop() ?? '';
        lines.forEach(handleLine);
      });

      spawned.on('error', () => {
        if (!settled) {
          fail('failed', false);
        } else if (child === spawned) {
          child = null;
          running = false;
          onExit('failed');
        }
      });

      spawned.on('exit', () => {
        if (child !== spawned) return;

        if (!settled) {
          fail('failed', false);
          return;
        }

        child = null;
        running = false;
        onExit('failed');
      });

      timer = setTimeout(() => fail('failed', true), startTimeoutMs);
    });

    pending = attempt;
    const clear = () => {
      if (pending === attempt) pending = null;
    };
    attempt.then(clear, clear);
    return attempt;
  }

  function stop() {
    if (child === null) return;

    const stopping = child;
    child = null;
    running = false;
    stopping.kill();
    cancelPending();
  }

  return { start, stop, isRunning: () => running };
}

module.exports = {
  TAP_THRESHOLD_MS,
  createFnKeyMonitor,
  createFnShortcutMachine,
  createFnTapDetector,
  describeFnFailure,
  parseHelperLine,
};
