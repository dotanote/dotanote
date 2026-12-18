'use strict';

const { contextBridge, ipcRenderer } = require('electron');

// The sandboxed preload cannot import project files, so the names are repeated
// from recording-pill.cjs.
const PILL_CHANNEL = 'dotanote:pill-state';
const PILL_POINTER_CHANNEL = 'dotanote:pill-pointer';
const PILL_LONG_PRESS_CHANNEL = 'dotanote:pill-long-press';
const PILL_DRAG_CHANNEL = 'dotanote:pill-drag';

contextBridge.exposeInMainWorld('dotanotePill', {
  onState(listener) {
    ipcRenderer.on(PILL_CHANNEL, (_event, view) => listener(view));
  },

  /** The pointer entered or left the pill; the window takes the mouse only while it is over it. */
  pointer(inside) {
    ipcRenderer.send(PILL_POINTER_CHANNEL, { inside: inside === true });
  },

  /** The pill was held down long enough to open the position chooser. */
  longPress() {
    ipcRenderer.send(PILL_LONG_PRESS_CHANNEL);
  },

  /**
   * The pill is being dragged: `start`, then `move` and `end` with the offset in
   * pixels from where the press began. The main process moves the window and
   * checks every value.
   */
  drag(message) {
    const phase = message?.phase;
    ipcRenderer.send(
      PILL_DRAG_CHANNEL,
      phase === 'start' ? { phase } : { phase, dx: message?.dx, dy: message?.dy }
    );
  },
});
