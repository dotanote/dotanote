'use strict';

/** How long the model stays in memory after the last dictation. */
const IDLE_UNLOAD_MS = 5 * 60 * 1000;

/**
 * Unloads the model once nothing has used it for a while.
 *
 * `markBusy` stops the clock while someone is recording or transcribing and
 * `markIdle` starts it again, so the model is never released under a
 * dictation in progress. Turning the setting off cancels a pending unload.
 */
function createIdleUnloader({
  delayMs = IDLE_UNLOAD_MS,
  enabled = true,
  onUnload,
  setTimer = setTimeout,
  clearTimer = clearTimeout,
}) {
  let isEnabled = enabled;
  let busy = false;
  let timer = null;

  function cancel() {
    if (timer !== null) {
      clearTimer(timer);
      timer = null;
    }
  }

  function arm() {
    cancel();
    if (!isEnabled || busy) return;

    timer = setTimer(() => {
      timer = null;
      onUnload();
    }, delayMs);
    // A pending unload must not keep the process alive on its own.
    timer?.unref?.();
  }

  return {
    markBusy() {
      busy = true;
      cancel();
    },
    markIdle() {
      busy = false;
      arm();
    },
    setEnabled(value) {
      isEnabled = Boolean(value);
      arm();
    },
    isPending: () => timer !== null,
    dispose: cancel,
  };
}

module.exports = { IDLE_UNLOAD_MS, createIdleUnloader };
