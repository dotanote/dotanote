'use strict';

const { contextBridge, ipcRenderer } = require('electron');

/**
 * The IPC contract between the renderer and the main process.
 *
 * The preload script runs sandboxed, so it cannot import other project files
 * and repeats the channel names the main process listens on.
 */
const CHANNELS = {
  transcribe: 'dotanote:transcribe',
  modelStatus: 'dotanote:model-status',
  modelDownload: 'dotanote:model-download',
  modelStatusChanged: 'dotanote:model-status-changed',
  modelCatalog: 'dotanote:model-catalog',
  selectModel: 'dotanote:select-model',
  notice: 'dotanote:notice',
  exportTranscript: 'dotanote:export-transcript',
};

/**
 * The only API the React app can reach. Everything else stays in the main
 * process: no Node, no filesystem, no child processes.
 */
contextBridge.exposeInMainWorld('dotanoteDesktop', {
  isDesktop: true,

  /**
   * Sends 16 kHz mono samples to the local recognizer.
   *
   * The samples are copied here so the renderer never shares a buffer with
   * the main process.
   */
  transcribe(samples) {
    const copy = new Float32Array(samples.length);
    copy.set(samples);
    return ipcRenderer.invoke(CHANNELS.transcribe, copy.buffer);
  },

  /** Current model state, so a renderer that loads late still knows it. */
  getModelStatus() {
    return ipcRenderer.invoke(CHANNELS.modelStatus);
  },

  /** Starts (or retries) the model download. */
  downloadModel() {
    return ipcRenderer.invoke(CHANNELS.modelDownload);
  },

  /** The state of every model of the catalog. */
  getModelCatalog() {
    return ipcRenderer.invoke(CHANNELS.modelCatalog);
  },

  /** Switches to another model of the catalog. */
  selectModel(modelId) {
    return ipcRenderer.invoke(CHANNELS.selectModel, modelId);
  },

  /** Subscribes to model state changes. Returns an unsubscribe function. */
  onModelStatus(listener) {
    const handler = (_event, status) => listener(status);
    ipcRenderer.on(CHANNELS.modelStatusChanged, handler);
    return () => ipcRenderer.removeListener(CHANNELS.modelStatusChanged, handler);
  },

  /** Writes a new transcript into the export folder; the main process picks the file. */
  exportTranscript(request) {
    return ipcRenderer.invoke(CHANNELS.exportTranscript, {
      format: request?.format,
      text: request?.text,
      timestamp: request?.timestamp,
    });
  },

  /** Subscribes to notices from the main process. */
  onNotice(listener) {
    const handler = (_event, notice) => listener(notice);
    ipcRenderer.on(CHANNELS.notice, handler);
    return () => ipcRenderer.removeListener(CHANNELS.notice, handler);
  },
});
