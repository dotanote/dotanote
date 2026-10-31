'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktopDictation', {
  onToggle(callback) {
    const listener = () => callback();
    ipcRenderer.on('dictation:toggle', listener);
    return () => ipcRenderer.removeListener('dictation:toggle', listener);
  },
  transcribe(samplesBuffer) {
    return ipcRenderer.invoke('audio:transcribe', samplesBuffer);
  },
  reportStatus(status) {
    ipcRenderer.send('dictation:status', status);
  },
});
