'use strict';

const LONG_PRESS_MS = 500;

/** A press that wanders further than this is a drag, not a hold. */
const LONG_PRESS_TOLERANCE_PX = 4;

/**
 * Tells a deliberate hold from a click or a drag.
 *
 * A plain script, because the sandboxed overlay page cannot require files.
 */
function createLongPress({
  onLongPress,
  thresholdMs = LONG_PRESS_MS,
  tolerancePx = LONG_PRESS_TOLERANCE_PX,
}) {
  let timer = null;
  let origin = null;

  function cancel() {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    origin = null;
  }

  return {
    press(x, y) {
      cancel();
      origin = { x, y };
      timer = setTimeout(() => {
        timer = null;
        origin = null;
        onLongPress();
      }, thresholdMs);
    },

    move(x, y) {
      if (origin === null) return;
      if (Math.hypot(x - origin.x, y - origin.y) > tolerancePx) cancel();
    },

    release: cancel,
    cancel,
  };
}

globalThis.dotanoteLongPress = { LONG_PRESS_MS, LONG_PRESS_TOLERANCE_PX, createLongPress };
