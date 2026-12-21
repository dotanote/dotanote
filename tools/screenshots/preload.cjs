'use strict';

/**
 * A stand-in for electron/preload.cjs that serves the sample data of
 * sample-data.cjs, so the real window can be drawn without the main process,
 * a model or a microphone. Nothing here talks to the system.
 *
 * It also stands in for electron/overlay/overlay-preload.cjs, so one window
 * (one renderer process) can show both pages.
 *
 * Runs unsandboxed (the capture window loads only the local build), which is
 * what lets it require the sample data.
 */

const fs = require('node:fs');

const { contextBridge, ipcRenderer } = require('electron');

const data = require('./sample-data.cjs');

// The window reads its history from localStorage, under the key of the web app.
globalThis.localStorage.setItem('vozia-history', JSON.stringify(data.HISTORY));

const settings = { ...data.APP_SETTINGS };
const dictation = { ...data.DICTATION_SETTINGS };
const catalog = data.buildCatalog();
const none = () => () => undefined;

contextBridge.exposeInMainWorld('dotanoteDesktop', {
  isDesktop: true,
  getModelStatus: async () => ({ status: 'ready', modelName: catalog.activeModelName }),
  downloadModel: async () => ({ status: 'ready', modelName: catalog.activeModelName }),
  getModelCatalog: async () => catalog,
  selectModel: async () => catalog,
  deleteModel: async () => catalog,
  getAppInfo: async () => data.APP_INFO,
  openDataFolder: async () => undefined,
  onModelStatus: none,
  getDictationSettings: async () => dictation,
  updateDictationSettings: async (patch) => Object.assign(dictation, patch) && { settings: dictation },
  insertText: async () => ({ copied: true, pasted: false }),
  copyText: async () => undefined,
  getPermissions: async () => ({ microphone: 'granted', accessibility: true }),
  openPermissionSettings: async () => ({ microphone: 'granted', accessibility: true }),
  onDictationToggle: none,
  onDictationStart: none,
  onDictationStop: none,
  onDictationCancel: none,
  reportDictationState: () => undefined,
  reportDictationLevel: () => undefined,
  getAppSettings: async () => settings,
  updateAppSettings: async (patch) => Object.assign(settings, patch) && { settings },
  onAppSettingsChanged: none,
  openPillChooser: () => undefined,
  clearHistory: async () => undefined,
  reportHistoryCount: () => undefined,
  onHistoryCleared: none,
  exportTranscript: async () => ({ path: '' }),
  exportNotes: async () => ({ saved: false }),
  // Slow enough that the capture can show the Transcript page while it works.
  transcribe: async () => {
    await new Promise((resolve) => globalThis.setTimeout(resolve, 1500));
    return { text: data.TRANSCRIBED_FILE_TEXT, metadata: { modelName: catalog.activeModelName, providerName: 'On-device' } };
  },
  saveRecording: async () => undefined,
  listRecordings: async () => data.RECORDINGS,
  readRecording: async (id) => {
    const file = data.wavPath(id);
    return file ? new Uint8Array(fs.readFileSync(file)) : null;
  },
  removeRecording: async () => undefined,
  onNotice: none,
});

// The floating pill page only needs `onState`, fed by the channel the app uses.
contextBridge.exposeInMainWorld('dotanotePill', {
  onState: (listener) => ipcRenderer.on('dotanote:pill-state', (_event, view) => listener(view)),
  pointer: () => undefined,
  longPress: () => undefined,
  drag: () => undefined,
});
