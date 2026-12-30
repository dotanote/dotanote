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
  deleteModel: 'dotanote:delete-model',
  appInfo: 'dotanote:app-info',
  openDataFolder: 'dotanote:open-data-folder',
  notice: 'dotanote:notice',
  dictationSettings: 'dotanote:dictation-settings',
  updateDictationSettings: 'dotanote:update-dictation-settings',
  dictationSettingsChanged: 'dotanote:dictation-settings-changed',
  insertText: 'dotanote:insert-text',
  copyText: 'dotanote:copy-text',
  permissions: 'dotanote:permissions',
  openPermissionSettings: 'dotanote:open-permission-settings',
  dictationToggle: 'dotanote:dictation-toggle',
  dictationStart: 'dotanote:dictation-start',
  dictationStop: 'dotanote:dictation-stop',
  dictationCancel: 'dotanote:dictation-cancel',
  dictationState: 'dotanote:dictation-state',
  dictationLevel: 'dotanote:dictation-level',
  appSettings: 'dotanote:app-settings',
  updateAppSettings: 'dotanote:update-app-settings',
  appSettingsChanged: 'dotanote:app-settings-changed',
  clearHistory: 'dotanote:clear-history',
  historyCount: 'dotanote:history-count',
  exportTranscript: 'dotanote:export-transcript',
  exportNotes: 'dotanote:export-notes',
  openPillChooser: 'dotanote:open-pill-chooser',
  saveRecording: 'dotanote:save-recording',
  listRecordings: 'dotanote:list-recordings',
  readRecording: 'dotanote:read-recording',
  removeRecording: 'dotanote:remove-recording',
};

function subscribe(channel, listener) {
  const handler = () => listener();
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
}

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

  /** Deletes the files of an installed model that is not in use. */
  deleteModel(modelId) {
    return ipcRenderer.invoke(CHANNELS.deleteModel, modelId);
  },

  /** The app version and the folder that holds its data. */
  getAppInfo() {
    return ipcRenderer.invoke(CHANNELS.appInfo);
  },

  /** Opens the data folder in Finder. */
  openDataFolder() {
    return ipcRenderer.invoke(CHANNELS.openDataFolder);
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

  /** Puts text on the clipboard through the main process. */
  copyText(text) {
    return ipcRenderer.invoke(CHANNELS.copyText, text);
  },

  /** The Microphone and Accessibility permission state. */
  getPermissions() {
    return ipcRenderer.invoke(CHANNELS.permissions);
  },

  /** Opens the System Settings pane of a permission and returns the fresh state. */
  openPermissionSettings(kind) {
    return ipcRenderer.invoke(CHANNELS.openPermissionSettings, kind);
  },

  /** Subscribes to changes of the dictation settings, such as the shortcut becoming active or lost. */
  onDictationSettings(listener) {
    const handler = (_event, settings) => listener(settings);
    ipcRenderer.on(CHANNELS.dictationSettingsChanged, handler);
    return () => ipcRenderer.removeListener(CHANNELS.dictationSettingsChanged, handler);
  },

  /** Subscribes to the global dictation shortcut. Returns an unsubscribe function. */
  onDictationToggle(listener) {
    const handler = () => listener();
    ipcRenderer.on(CHANNELS.dictationToggle, handler);
    return () => ipcRenderer.removeListener(CHANNELS.dictationToggle, handler);
  },

  /** Hold to talk: Fn went down, so recording should start. */
  onDictationStart(listener) {
    return subscribe(CHANNELS.dictationStart, listener);
  },

  /** Hold to talk: Fn was released (or tapped again), so recording should stop and transcribe. */
  onDictationStop(listener) {
    return subscribe(CHANNELS.dictationStop, listener);
  },

  /** The press turned out to be a chord such as Fn+F1: drop the recording. */
  onDictationCancel(listener) {
    return subscribe(CHANNELS.dictationCancel, listener);
  },

  /** Tells the menu bar item what the recorder is doing. */
  reportDictationState(state) {
    ipcRenderer.send(CHANNELS.dictationState, state);
  },

  /** One input level (0 to 1) for the meter of the floating pill; the main process checks it. */
  reportDictationLevel(level) {
    ipcRenderer.send(CHANNELS.dictationLevel, level);
  },

  /** Language, voice detection, filler words, custom words and unload settings. */
  getAppSettings() {
    return ipcRenderer.invoke(CHANNELS.appSettings);
  },

  /** Changes those settings; a rejected change comes back as `error`. */
  updateAppSettings(patch) {
    return ipcRenderer.invoke(CHANNELS.updateAppSettings, patch);
  },

  /** Subscribes to settings changed elsewhere, for example from the menu bar. */
  onAppSettingsChanged(listener) {
    const handler = (_event, settings) => listener(settings);
    ipcRenderer.on(CHANNELS.appSettingsChanged, handler);
    return () => ipcRenderer.removeListener(CHANNELS.appSettingsChanged, handler);
  },

  /** Shows sample pills on screen to pick where the recording pill appears. */
  openPillChooser() {
    ipcRenderer.send(CHANNELS.openPillChooser);
  },

  /** Empties the menu bar list; the window has already confirmed and clears its own copy. */
  clearHistory() {
    return ipcRenderer.invoke(CHANNELS.clearHistory);
  },

  /** Tells the menu bar how many transcriptions the window holds. */
  reportHistoryCount(count) {
    ipcRenderer.send(CHANNELS.historyCount, count);
  },

  /** The menu bar cleared the history: the window drops its entries too. */
  onHistoryCleared(listener) {
    return subscribe(CHANNELS.clearHistory, listener);
  },

  /** Writes a new transcript into the export folder; the main process picks the file. */
  exportTranscript(request) {
    return ipcRenderer.invoke(CHANNELS.exportTranscript, {
      format: request?.format,
      text: request?.text,
      timestamp: request?.timestamp,
    });
  },

  /** Saves notes where the user chooses in the Save As dialog; the main process decides the contents. */
  exportNotes(request) {
    return ipcRenderer.invoke(CHANNELS.exportNotes, {
      format: request?.format,
      scope: request?.scope,
      notes: Array.isArray(request?.notes)
        ? request.notes.map((note) => ({ text: note?.text, timestamp: note?.timestamp }))
        : undefined,
    });
  },

  /** Keeps the 16 kHz samples of a dictation as the audio of a history entry. */
  saveRecording(id, samples) {
    const copy = new Float32Array(samples.length);
    copy.set(samples);
    return ipcRenderer.invoke(CHANNELS.saveRecording, { id, samples: copy.buffer });
  },

  /** The entries that have audio, with its length. */
  listRecordings() {
    return ipcRenderer.invoke(CHANNELS.listRecordings);
  },

  /** The wav file of an entry, or null when it has none. */
  readRecording(id) {
    return ipcRenderer.invoke(CHANNELS.readRecording, id);
  },

  /** Deletes the audio of one entry. */
  removeRecording(id) {
    return ipcRenderer.invoke(CHANNELS.removeRecording, id);
  },

  /** Subscribes to notices from the main process. */
  onNotice(listener) {
    const handler = (_event, notice) => listener(notice);
    ipcRenderer.on(CHANNELS.notice, handler);
    return () => ipcRenderer.removeListener(CHANNELS.notice, handler);
  },
});
