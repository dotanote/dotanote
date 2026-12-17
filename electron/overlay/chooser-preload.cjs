'use strict';

const { contextBridge, ipcRenderer } = require('electron');

// The sandboxed preload cannot import project files, so the names are repeated
// from pill-chooser.cjs.
const CHOOSER_LAYOUT_CHANNEL = 'dotanote:chooser-layout';
const CHOOSER_CHOOSE_CHANNEL = 'dotanote:chooser-choose';
const CHOOSER_CANCEL_CHANNEL = 'dotanote:chooser-cancel';

contextBridge.exposeInMainWorld('dotanoteChooser', {
  onLayout(listener) {
    ipcRenderer.on(CHOOSER_LAYOUT_CHANNEL, (_event, layout) => listener(layout));
  },

  /** A sample was clicked; the main process checks the position before it moves anything. */
  choose(position) {
    ipcRenderer.send(CHOOSER_CHOOSE_CHANNEL, { position });
  },

  /** The click landed outside every sample. */
  cancel() {
    ipcRenderer.send(CHOOSER_CANCEL_CHANNEL);
  },
});
