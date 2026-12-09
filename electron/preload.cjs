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
  dictationSettings: 'dotanote:dictation-settings',
  updateDictationSettings: 'dotanote:update-dictation-settings',
  insertText: 'dotanote:insert-text',
  permissions: 'dotanote:permissions',
  openPermissionSettings: 'dotanote:open-permission-settings',
  dictationToggle: 'dotanote:dictation-toggle',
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

  /** The dictation shortcut, the paste choice and whether the shortcut is registered. */
  getDictationSettings() {
    return ipcRenderer.invoke(CHANNELS.dictationSettings);
  },

  /** Changes the shortcut or the paste choice; a refused shortcut comes back as `error`. */
  updateDictationSettings(patch) {
    return ipcRenderer.invoke(CHANNELS.updateDictationSettings, patch);
  },

  /** Copies the text to the clipboard and pastes it into the focused app when allowed. */
  insertText(text) {
    return ipcRenderer.invoke(CHANNELS.insertText, text);
  },

  /** The Microphone and Accessibility permission state. */
  getPermissions() {
    return ipcRenderer.invoke(CHANNELS.permissions);
  },

  /** Opens the System Settings pane of a permission and returns the fresh state. */
  openPermissionSettings(kind) {
    return ipcRenderer.invoke(CHANNELS.openPermissionSettings, kind);
  },

  /** Subscribes to the global dictation shortcut. Returns an unsubscribe function. */
  onDictationToggle(listener) {
    const handler = () => listener();
    ipcRenderer.on(CHANNELS.dictationToggle, handler);
    return () => ipcRenderer.removeListener(CHANNELS.dictationToggle, handler);
  },

  /** Subscribes to notices from the main process. */
  onNotice(listener) {
    const handler = (_event, notice) => listener(notice);
    ipcRenderer.on(CHANNELS.notice, handler);
    return () => ipcRenderer.removeListener(CHANNELS.notice, handler);
  },
});
