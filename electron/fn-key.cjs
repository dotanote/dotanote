'use strict';

const DEFAULT_START_TIMEOUT_MS = 3000;

const FAILURE_DESCRIPTIONS = {
  missing: 'the Fn key helper is not built (run pnpm desktop on a Mac with the Command Line Tools)',
  accessibility: 'Accessibility is not allowed for dotanote',
  failed: 'the Fn key helper could not start',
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
      default:
        break;
    }
  }

  return { feed };
}

/** One line of the helper's stdout as an event, or null when it is not one. */
function parseHelperLine(line) {
  const text = line.trim();

  if (text === 'fn-down' || text === 'fn-up' || text === 'key' || text === 'other-modifier') {
    return { type: text };
  }

  const ready = /^ready trusted=(true|false)$/.exec(text);
  if (ready) {
    return { type: 'ready', trusted: ready[1] === 'true' };
  }

  return null;
}

function describeFnFailure(reason) {
  return FAILURE_DESCRIPTIONS[reason] ?? FAILURE_DESCRIPTIONS.failed;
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
  onTap,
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
        spawned = spawn(binaryPath, [], { stdio: ['pipe', 'pipe', 'ignore'] });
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

        if (running) detector.feed(event.type);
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
  createFnKeyMonitor,
  createFnTapDetector,
  describeFnFailure,
  parseHelperLine,
};
