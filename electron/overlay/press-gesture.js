'use strict';

/** Moving further than this from where the press began turns it into a drag. */
const DRAG_THRESHOLD_PX = 4;

/**
 * Tells a drag from a hold: a press that moves starts a drag and reports the
 * offset from where it began; one that stays put long enough is a long press.
 *
 * A plain script that builds on long-press.js, because the sandboxed overlay
 * page cannot require files. Positions must be screen coordinates: the window
 * follows the pointer during a drag, so coordinates relative to it would
 * change under the pointer.
 */
function createPressGesture({
  onLongPress,
  onDragStart,
  onDragMove,
  onDragEnd,
  thresholdPx = DRAG_THRESHOLD_PX,
}) {
  let origin = null;
  let dragging = false;
  let offset = { dx: 0, dy: 0 };

  const hold = globalThis.dotanoteLongPress.createLongPress({
    tolerancePx: thresholdPx,
    onLongPress: () => {
      origin = null;
      onLongPress();
    },
  });

  function finish() {
    const wasDragging = dragging;
    const last = offset;
    origin = null;
    dragging = false;
    offset = { dx: 0, dy: 0 };
    hold.cancel();
    if (wasDragging) onDragEnd(last.dx, last.dy);
  }

  return {
    press(x, y) {
      finish();
      origin = { x, y };
      hold.press(x, y);
    },

    move(x, y) {
      if (origin === null) return;

      const dx = x - origin.x;
      const dy = y - origin.y;
      if (!dragging) {
        if (Math.hypot(dx, dy) <= thresholdPx) return;
        hold.cancel();
        dragging = true;
        onDragStart();
      }

      offset = { dx, dy };
      onDragMove(dx, dy);
    },

    release: finish,
    cancel: finish,

    /** The pointer left the pill: a drag goes on because the window follows it, a hold does not. */
    leave() {
      if (!dragging) finish();
    },
  };
}

globalThis.dotanotePressGesture = { DRAG_THRESHOLD_PX, createPressGesture };
