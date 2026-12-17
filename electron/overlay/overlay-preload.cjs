'use strict';

const { contextBridge, ipcRenderer } = require('electron');

// The sandboxed preload cannot import project files, so the name is repeated
// from recording-pill.cjs.
const PILL_CHANNEL = 'dotanote:pill-state';

contextBridge.exposeInMainWorld('dotanotePill', {
  onState(listener) {
    ipcRenderer.on(PILL_CHANNEL, (_event, view) => listener(view));
  },
});
