'use strict';

/* global document, window, requestAnimationFrame, cancelAnimationFrame -- runs in the overlay page, not in Node */

const pill = document.getElementById('pill');
const render = globalThis.dotanoteCapsule.mount(pill);

window.dotanotePill.onState((view) => {
  render(view);
  pill.classList.toggle('visible', view.visible);
});

// The window is click-through except while the pointer is over the pill.
let holdsMouse = false;

function takeMouse() {
  if (holdsMouse) return;
  holdsMouse = true;
  window.dotanotePill.pointer(true);
}

function releaseMouse() {
  holdsMouse = false;
  window.dotanotePill.pointer(false);
}

// Moves arrive faster than the screen refreshes; only the latest one is sent.
let pendingMove = null;
let frame = null;

function sendPendingMove() {
  frame = null;
  if (pendingMove === null) return;
  window.dotanotePill.drag({ phase: 'move', ...pendingMove });
  pendingMove = null;
}

const gesture = globalThis.dotanotePressGesture.createPressGesture({
  onLongPress: () => {
    pill.classList.remove('pressing');
    window.dotanotePill.longPress();
  },
  onDragStart: () => {
    pill.classList.remove('pressing');
    pill.classList.add('dragging');
    window.dotanotePill.drag({ phase: 'start' });
  },
  onDragMove: (dx, dy) => {
    pendingMove = { dx, dy };
    if (frame === null) frame = requestAnimationFrame(sendPendingMove);
  },
  onDragEnd: (dx, dy) => {
    if (frame !== null) cancelAnimationFrame(frame);
    frame = null;
    pendingMove = null;
    pill.classList.remove('dragging');
    // The pill snaps away from under the pointer, so the mouse is handed back.
    holdsMouse = false;
    window.dotanotePill.drag({ phase: 'end', dx, dy });
  },
});

function endPress() {
  gesture.release();
  pill.classList.remove('pressing');
}

pill.addEventListener('mouseleave', () => {
  gesture.leave();
  pill.classList.remove('pressing');
  releaseMouse();
});
pill.addEventListener('mousedown', (event) => {
  if (event.button !== 0) return;
  pill.classList.add('pressing');
  gesture.press(event.screenX, event.screenY);
});
// The page keeps the pointer while a button is down, even when it leaves the pill.
document.addEventListener('mousemove', (event) => {
  gesture.move(event.screenX, event.screenY);
  if (event.target instanceof window.Element && pill.contains(event.target)) takeMouse();
});
document.addEventListener('mouseup', endPress);
