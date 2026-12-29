'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile, spawn } = require('node:child_process');
const { pathToFileURL } = require('node:url');
const electron = require('electron');
const sherpa = require('sherpa-onnx-node');

const {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  globalShortcut,
  ipcMain,
  Menu,
  nativeImage,
  nativeTheme,
  session,
  shell,
  systemPreferences,
  Tray,
} = electron;

const {
  FN_ACCELERATOR,
  RIGHT_ALT_ACCELERATOR,
  createDictationController,
  createDictationShortcut,
  createEscapeCancel,
  createTranscriptionPipeline,
  describeNativeKey,
  insertText,
  parseSettingsPatch,
  readDictationSettings,
  writeDictationSettings,
} = require('./dictation.cjs');
const {
  createFnKeyMonitor,
  createFnShortcutMachine,
  describeFnFailure,
} = require('./fn-key.cjs');
const { createAppSettingsStore } = require('./app-settings.cjs');
const {
  DEFAULT_PILL_POSITION,
  PILL_DRAG_CHANNEL,
  PILL_LONG_PRESS_CHANNEL,
  PILL_POINTER_CHANNEL,
  createPillWindow,
  createRecordingPill,
} = require('./recording-pill.cjs');
const {
  CHOOSER_CANCEL_CHANNEL,
  CHOOSER_CHOOSE_CHANNEL,
  createChooserWindow,
  createPillChooser,
} = require('./pill-chooser.cjs');
const {
  createElectronPasteboard,
  SNAPSHOT_PREFIX,
  createNativePasteboard,
  pasteWithoutClobbering,
  sweepStaleSnapshots,
} = require('./clipboard-paste.cjs');
const {
  createHelperRunner,
  createPasteTarget,
  createPasteTargetTracker,
} = require('./paste-target.cjs');
const { createIdleUnloader } = require('./idle-unload.cjs');
const { downloadToFile } = require('./model-download.cjs');
const { defaultHashFile } = require('./model-files.cjs');
const { createModelService } = require('./model-service.cjs');
const { createLoginItem } = require('./login-item.cjs');
const { createSoundCues, createSoundPlayer, materializeSound } = require('./sound.cjs');
const { buildTrayState, createTray } = require('./tray.cjs');
const {
  createClearConfirm,
  createHistoryControl,
  createRecentHistory,
  dialogParent,
} = require('./tray-history.cjs');
const {
  VAD_MISSING_NOTE,
  createVadService,
  downloadVadModel,
  isVadModelInstalled,
} = require('./vad.cjs');
const { getDefaultModel } = require('./model-catalog.cjs');
const { sherpaVersion } = require('./recognizer.cjs');
const { createAppPaths } = require('./app-paths.cjs');
const { exportNotes, exportTranscript } = require('./export-service.cjs');
const { createRecordings, registerRecordingHandlers } = require('./recordings.cjs');

const appPaths = createAppPaths({
  electronDir: __dirname,
  isPackaged: app.isPackaged,
  resourcesPath: process.resourcesPath,
});
const PROJECT_ROOT = appPaths.projectRoot;

/** Where the Vite dev server listens in development. */
const DEV_SERVER_URL = process.env.DOTANOTE_DEV_SERVER_URL || 'http://127.0.0.1:3000';

/** IPC contract; the preload script repeats these names. */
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

const DICTATION_STATES = ['idle', 'recording', 'transcribing'];

const MAX_INSERT_TEXT_LENGTH = 100000;

const PERMISSION_PANES = {
  microphone: 'x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone',
  accessibility: 'x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility',
};

app.setName('dotanote');

let mainWindow = null;
let devServerProcess = null;
let lastNotice = null;
let lastModelStatus = null;
let isQuitting = false;
let dictationSettings = null;
let appSettings = null;
let dictationState = 'idle';
let tray = null;
let idleUnloader = null;
let vadDownloading = false;
let vadError = null;
let languageFallbackNote = null;

/** The overlay windows follow the display the pointer is on. */
function getPointerWorkArea() {
  // The screen module cannot be touched before the app is ready.
  const { screen } = electron;
  return screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
}

/** The pill is dropped on whichever display holds the point, not the one the pointer started on. */
function getWorkAreaAt(point) {
  const { screen } = electron;
  return screen.getDisplayNearestPoint({ x: Math.round(point.x), y: Math.round(point.y) }).workArea;
}

function getPillPosition() {
  return appSettings?.pillPosition ?? DEFAULT_PILL_POSITION;
}

function getPillLanguage() {
  return appSettings?.language ?? 'auto';
}

/**
 * The floating pill. The window only exists after the first recording, and
 * never while the setting is off.
 *
 * Holding the pill opens the chooser. That is allowed while recording because
 * the pill only exists while recording or transcribing, and both windows are
 * non-activating panels that cannot become the key window.
 */
const recordingPill = createRecordingPill({
  createWindow: () =>
    createPillWindow({
      BrowserWindow,
      platform: process.platform,
      preload: appPaths.overlayPreload,
      page: appPaths.overlayPage,
    }),
  getWorkArea: getPointerWorkArea,
  getWorkAreaAt,
  getPosition: getPillPosition,
  getLanguage: getPillLanguage,
  isEnabled: () => appSettings?.showRecordingPill === true,
  onLongPress: () => openPillChooser(),
  onMoved: (pillPosition) => void applyAppSettings({ pillPosition }),
});

/** Escape closes the chooser only while it is open and nothing is recording. */
function registerChooserEscape(onEscape) {
  let registered = false;
  try {
    registered = globalShortcut.register('Escape', onEscape) === true;
  } catch {
    registered = false;
  }

  return () => {
    if (!registered) return;
    registered = false;
    try {
      globalShortcut.unregister('Escape');
    } catch {
      // Nothing is left to release.
    }
  };
}

/** Samples of the pill at every position; one is chosen and saved. */
const pillChooser = createPillChooser({
  createWindow: () =>
    createChooserWindow({
      BrowserWindow,
      platform: process.platform,
      preload: appPaths.chooserPreload,
      page: appPaths.chooserPage,
    }),
  getWorkArea: getPointerWorkArea,
  getPosition: getPillPosition,
  getLanguage: getPillLanguage,
  getDictationState: () => dictationState,
  onChoose: (pillPosition) => void applyAppSettings({ pillPosition }),
  registerEscape: registerChooserEscape,
});

/** A broken chooser must never get in the way of dictation. */
function openPillChooser() {
  try {
    pillChooser.open();
  } catch (error) {
    console.error('PILL_CHOOSER_FAILED', error);
  }
}

/** A broken overlay must never get in the way of dictation. */
function previewRecordingPill() {
  try {
    recordingPill.preview();
  } catch (error) {
    console.error('RECORDING_PILL_FAILED', error);
  }
}

function syncRecordingPill() {
  try {
    recordingPill.sync(dictationState);
  } catch (error) {
    console.error('RECORDING_PILL_FAILED', error);
  }
}

const LANGUAGE_FALLBACK_NOTE = 'The selected model detects the language itself.';

const recentHistory = createRecentHistory();

const loginItem = createLoginItem({
  app,
  platform: process.platform,
  isPackaged: app.isPackaged,
});

/** The audio of the history entries, one wav per entry. */
const recordings = createRecordings({
  directory: path.join(app.getPath('userData'), 'recordings'),
});

const historyControl = createHistoryControl({
  recent: recentHistory,
  confirm: createClearConfirm({
    dialog,
    getWindow: () => dialogParent(mainWindow),
  }),
  // The window keeps the full history, so a clear from the menu bar reaches it.
  notifyWindow: () => sendToWindow(CHANNELS.clearHistory),
  onCleared: () => {
    // The window and the menu bar both clear through here, so the audio always goes with the text.
    try {
      recordings.removeAll();
    } catch (error) {
      console.error('RECORDINGS_CLEAR_FAILED', error);
    }
    refreshTray();
  },
});

/** The window stays alive while hidden, so the hotkey works with it closed. */
function isWindowAlive() {
  return mainWindow !== null && !mainWindow.isDestroyed();
}

function sendToWindow(channel, payload) {
  if (isWindowAlive()) {
    mainWindow.webContents.send(channel, payload);
  }
}

/** A toggle that starts a recording remembers the app first; one that stops it does not. */
function toggleDictation() {
  pasteTracker.recordingRequested(dictationState);
  sendToWindow(CHANNELS.dictationToggle);
}

const soundCues = createSoundCues({
  player: createSoundPlayer({
    execFile,
    platform: process.platform,
    soundsDir: path.join(__dirname, 'assets'),
    isEnabled: () => appSettings?.soundFeedback === true,
    resolvePlayable: (file) => materializeSound(file, path.join(app.getPath('userData'), 'sounds')),
  }),
});

/** Discards the recording; the stop sound is skipped because nothing will be transcribed. */
function cancelRecording() {
  pasteTracker.cancelled();
  soundCues.markCancel();
  sendToWindow(CHANNELS.dictationCancel);
}

/**
 * The menu bar Cancel: a recording is discarded like with Esc, and a
 * transcription already running has its text dropped so nothing is pasted.
 */
function cancelDictation() {
  if (dictationState === 'transcribing') {
    pasteTracker.cancelled();
    transcriptionPipeline.cancel();
    return;
  }

  cancelRecording();
}

/** Esc is only taken from other apps while a recording can be cancelled. */
const escapeCancel = createEscapeCancel({
  globalShortcut,
  onCancel: cancelRecording,
});

/** What a Fn press means: auto, strict hold or plain toggle. */
const fnShortcutMachine = createFnShortcutMachine({
  getMode: () => dictationSettings?.shortcutMode ?? 'auto',
  onStart: () => {
    // The app is remembered before the renderer starts, while it is still frontmost.
    pasteTracker.recordingRequested('idle');
    sendToWindow(CHANNELS.dictationStart);
  },
  onStop: () => sendToWindow(CHANNELS.dictationStop),
  onCancel: cancelRecording,
});

/** The key the native helper reports: Fn on macOS, a lone right Alt tap on Windows. */
const NATIVE_KEY_ACCELERATOR =
  process.platform === 'win32' ? RIGHT_ALT_ACCELERATOR : FN_ACCELERATOR;

const fnKeyMonitor = createFnKeyMonitor({
  spawn,
  binaryPath: appPaths.helperPath(
    process.platform === 'win32' ? 'rightalt-monitor' : 'fn-key-monitor'
  ),
  exists: fs.existsSync,
  onEvent: (event) => fnShortcutMachine.feed(event),
  onExit: (reason) => {
    // A key held when the helper died will never report its release.
    fnShortcutMachine.reset();
    dictationController.handleFnExit(reason);
    publishDictationState();
  },
});

const dictationController = createDictationController({
  shortcut: createDictationShortcut({ globalShortcut, onTrigger: toggleDictation }),
  fnMonitor: fnKeyMonitor,
  nativeAccelerator: NATIVE_KEY_ACCELERATOR,
  onFnLost: ({ reason, fallback }) => {
    sendFnUnavailableNotice(reason, fallback);
    publishDictationState();
  },
});

/** The name macOS lists under Accessibility: the repository runs as Electron. */
function accessibilityAppName() {
  return app.isPackaged ? 'dotanote' : 'Electron';
}

function sendFnUnavailableNotice(reason, fallback) {
  console.warn(`DICTATION_FN_UNAVAILABLE ${reason}`);
  const key = describeNativeKey(NATIVE_KEY_ACCELERATOR);
  const combo = process.platform === 'darwin' ? 'Cmd + Shift + Space' : 'Ctrl + Shift + Space';
  sendNotice({
    type: 'warning',
    title: `${key} shortcut unavailable`,
    description:
      `The ${key} key cannot be used: ${describeFnFailure(reason, NATIVE_KEY_ACCELERATOR)}. ` +
      (fallback ? `Dictation uses ${combo} instead. ` : 'No shortcut is active. ') +
      (process.platform === 'darwin'
        ? `Allow ${accessibilityAppName()} in System Settings > ` +
          'Privacy & Security > Accessibility, then restart the app.'
        : ''),
  });
}

/**
 * The local model: download, verification and the single recognizer.
 *
 * The service is created before the app is ready, but it only touches the
 * userData folder when it is used.
 */
const modelService = createModelService({
  getUserDataPath: () => app.getPath('userData'),
  envOverride: process.env.DOTANOTE_MODEL_DIR,
  archiveUrl: process.env.DOTANOTE_MODEL_URL,
  onStatusChange: (status) => {
    // Every step of the model lifecycle is logged, so a first run that takes
    // minutes can be followed in the terminal.
    if (status.status !== lastModelStatus) {
      lastModelStatus = status.status;
      console.log(
        `MODEL_STATUS status=${status.status}` +
          (status.message ? ` message=${JSON.stringify(status.message)}` : '')
      );
      // Download progress arrives many times a second; the menu only needs the steps.
      refreshTray();
    }

    sendToWindow(CHANNELS.modelStatusChanged, status);
  },
});

function delay(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function isDevMode() {
  return process.argv.includes('--dev') || process.env.DOTANOTE_DEV === '1';
}

/**
 * Sends a notice to the renderer.
 *
 * The last notice is kept, so a renderer that loads later still sees it.
 */
function sendNotice(notice) {
  lastNotice = notice;
  sendToWindow(CHANNELS.notice, notice);
}

/**
 * Asks macOS for the microphone permission.
 *
 * Without it macOS delivers silence instead of an error, so the user has to
 * be told what is missing.
 */
async function requestMicrophoneAccess() {
  if (process.platform !== 'darwin') {
    return { granted: true, status: 'not-applicable' };
  }

  const statusBefore = systemPreferences.getMediaAccessStatus('microphone');
  if (statusBefore === 'granted') {
    console.log(`PERMISSIONS microphone_before=${statusBefore} microphone_granted=true`);
    return { granted: true, status: statusBefore };
  }

  const granted = await systemPreferences.askForMediaAccess('microphone');
  const statusAfter = systemPreferences.getMediaAccessStatus('microphone');
  console.log(
    `PERMISSIONS microphone_before=${statusBefore} microphone_granted=${granted} ` +
      `microphone_status=${statusAfter}`
  );

  if (!granted) {
    sendNotice({
      type: 'warning',
      title: 'Microphone access denied',
      description:
        'macOS records silence without Microphone access. Allow it in System Settings > ' +
        'Privacy & Security > Microphone, then restart dotanote.',
    });
  }

  return { granted, status: statusAfter };
}

function getDictationState() {
  return {
    accelerator: dictationSettings.accelerator,
    pasteIntoFocusedApp: dictationSettings.pasteIntoFocusedApp,
    shortcutMode: dictationSettings.shortcutMode,
    shortcutActive: dictationController.isActive(dictationSettings.accelerator),
  };
}

/** The window and the menu bar both show whether the shortcut works, so both hear every change of that. */
function publishDictationState() {
  sendToWindow(CHANNELS.dictationSettingsChanged, getDictationState());
  refreshTray();
}

function isAccessibilityTrusted() {
  return process.platform !== 'darwin' || systemPreferences.isTrustedAccessibilityClient(false);
}

function getPermissions() {
  return {
    microphone:
      process.platform === 'darwin'
        ? systemPreferences.getMediaAccessStatus('microphone')
        : 'not-applicable',
    accessibility: isAccessibilityTrusted(),
  };
}

const PASTE_TIMEOUT_MS = 5000;

function sendPasteKeystroke() {
  return new Promise((resolve, reject) => {
    execFile(
      '/usr/bin/osascript',
      ['-e', 'tell application "System Events" to keystroke "v" using command down'],
      // The macOS Automation prompt can leave osascript waiting forever.
      { timeout: PASTE_TIMEOUT_MS },
      (error) => (error ? reject(error) : resolve())
    );
  });
}

const PASTEBOARD_HELPER = appPaths.helperPath('pasteboard-helper');

function runPasteboardHelper(args, input) {
  return new Promise((resolve, reject) => {
    const child = execFile(
      PASTEBOARD_HELPER,
      args,
      { timeout: PASTE_TIMEOUT_MS },
      (error, stdout) => (error ? reject(error) : resolve(stdout))
    );
    child.stdin.end(input ?? '');
  });
}

/** NSPasteboard through the helper when it is built; Electron's clipboard otherwise. */
function createPasteboard() {
  if (process.platform === 'darwin' && fs.existsSync(PASTEBOARD_HELPER)) {
    return createNativePasteboard({
      run: runPasteboardHelper,
      makeTempDirectory: () => fs.mkdtempSync(path.join(os.tmpdir(), SNAPSHOT_PREFIX)),
      removeDirectory: (directory) => fs.rmSync(directory, { recursive: true, force: true }),
    });
  }

  return createElectronPasteboard({ clipboard, nativeImage });
}

const pasteboard = createPasteboard();

/**
 * The paste goes to the app remembered when the recording began; the osascript
 * keystroke is only used when the helper binary is not built.
 */
const pasteTarget = createPasteTarget({
  runHelper: createHelperRunner({ helperPath: PASTEBOARD_HELPER, execFile }),
  ownPid: process.pid,
  fallbackPaste: sendPasteKeystroke,
});

const pasteTracker = createPasteTargetTracker(pasteTarget);

function pasteText(text) {
  return pasteWithoutClobbering(text, { pasteboard, sendPaste: pasteTarget.pasteInto });
}

async function openPermissionSettings(kind) {
  if (process.platform !== 'darwin') {
    return;
  }

  if (kind === 'accessibility') {
    // Registers dotanote in the Accessibility list and shows the macOS prompt.
    systemPreferences.isTrustedAccessibilityClient(true);
  } else if (systemPreferences.getMediaAccessStatus('microphone') === 'not-determined') {
    await systemPreferences.askForMediaAccess('microphone');
    return;
  }

  try {
    await shell.openExternal(PERMISSION_PANES[kind]);
  } catch (error) {
    console.error('OPEN_PERMISSION_SETTINGS_FAILED', error);
  }
}

function registerDictationHandlers() {
  ipcMain.handle(CHANNELS.dictationSettings, () => getDictationState());

  ipcMain.handle(CHANNELS.updateDictationSettings, async (_event, patch) => {
    const parsed = parseSettingsPatch(patch);
    if (!parsed.ok) {
      return { settings: getDictationState(), error: parsed.error };
    }

    // The shortcut is applied first: a refused accelerator must leave the
    // stored settings untouched.
    if (parsed.patch.accelerator !== undefined) {
      const applied = await dictationController.apply(parsed.patch.accelerator);
      if (!applied.ok) {
        return { settings: getDictationState(), error: applied.error };
      }
    }

    dictationSettings = { ...dictationSettings, ...parsed.patch };
    writeDictationSettings(app.getPath('userData'), dictationSettings);
    publishDictationState();

    return { settings: getDictationState() };
  });

  ipcMain.handle(CHANNELS.insertText, (_event, text) => {
    if (typeof text === 'string' && text.length > MAX_INSERT_TEXT_LENGTH) {
      // A rejection makes the renderer fall back to its own clipboard copy.
      throw new Error('The text is too long to insert.');
    }

    return insertText(text, {
      clipboard,
      platform: process.platform,
      pasteEnabled: dictationSettings.pasteIntoFocusedApp,
      isAppFocused: () => isWindowAlive() && mainWindow.isFocused(),
      isAccessibilityTrusted,
      sendPasteKeystroke,
      pasteText,
      notify: sendNotice,
      accessibilityAppName,
    });
  });

  // The window is a web page: its own clipboard API fails when the page is not
  // the focused one, so the copy goes through the main process.
  ipcMain.handle(CHANNELS.copyText, (_event, text) => {
    if (typeof text !== 'string' || text.length > MAX_INSERT_TEXT_LENGTH) {
      throw new Error('The text cannot be copied.');
    }
    clipboard.writeText(text);
  });

  ipcMain.handle(CHANNELS.permissions, () => getPermissions());

  ipcMain.handle(CHANNELS.openPermissionSettings, async (_event, kind) => {
    if (kind === 'microphone' || kind === 'accessibility') {
      await openPermissionSettings(kind);
    }

    return getPermissions();
  });
}

/** Registers the saved shortcut and tells the user what needs their action. */
async function startDictation() {
  if (
    process.platform === 'darwin' &&
    dictationSettings.pasteIntoFocusedApp &&
    !isAccessibilityTrusted()
  ) {
    sendNotice({
      type: 'info',
      title: 'Allow Accessibility to paste',
      description:
        'Dictated text is copied to the clipboard. To paste it straight into other apps, allow ' +
        `${accessibilityAppName()} in System Settings > Privacy & Security > Accessibility.`,
    });
  }

  const applied = await dictationController.start(dictationSettings.accelerator);
  if (!applied.ok && dictationController.isNativeKey(dictationSettings.accelerator)) {
    sendFnUnavailableNotice(applied.reason, applied.fallback);
  } else if (!applied.ok) {
    console.warn(`DICTATION_SHORTCUT_FAILED ${applied.error}`);
    sendNotice({
      type: 'warning',
      title: 'Dictation shortcut unavailable',
      description: `${applied.error} Pick another one in Settings > Shortcuts.`,
    });
  }

  publishDictationState();
}

function registerIpcHandlers() {
  registerDictationHandlers();
  registerAppSettingsHandlers();
  registerOverlayHandlers();
  registerRecordingHandlers({
    ipcMain,
    recordings,
    channels: CHANNELS,
    isTrustedUrl,
  });

  ipcMain.handle(CHANNELS.transcribe, async (_event, buffer) => {
    try {
      return await transcriptionPipeline.transcribe(buffer);
    } catch (error) {
      console.error('TRANSCRIPTION_FAILED', error);
      throw new Error(error?.message ?? 'Local transcription failed.', { cause: error });
    }
  });

  ipcMain.handle(CHANNELS.modelStatus, () => modelService.getStatus());

  ipcMain.handle(CHANNELS.modelCatalog, () => modelService.getModelCatalog());

  ipcMain.handle(CHANNELS.selectModel, async (_event, modelId) => {
    try {
      return await selectModel(modelId);
    } catch (error) {
      console.error('MODEL_SELECT_FAILED', error);
      throw new Error(error?.message ?? 'The model could not be selected.', { cause: error });
    }
  });

  ipcMain.handle(CHANNELS.deleteModel, async (_event, modelId) => {
    try {
      const catalog = await modelService.deleteModel(modelId);
      refreshTray();
      return catalog;
    } catch (error) {
      console.error('MODEL_DELETE_FAILED', error);
      throw new Error(error?.message ?? 'The model could not be deleted.', { cause: error });
    }
  });

  ipcMain.handle(CHANNELS.modelDownload, async () => modelService.download());

  ipcMain.handle(CHANNELS.appInfo, () => ({
    version: app.getVersion(),
    dataPath: app.getPath('userData'),
  }));

  ipcMain.handle(CHANNELS.openDataFolder, async () => {
    const failure = await shell.openPath(app.getPath('userData'));
    if (failure) {
      throw new Error(failure);
    }
  });

  ipcMain.handle(CHANNELS.exportTranscript, async (event, request) => {
    // Writing files is reserved to the app's own page.
    if (!isTrustedUrl(event.senderFrame?.url ?? '')) {
      throw new Error('Export is only available to the dotanote window.');
    }
    try {
      return await exportTranscript(request, { directory: exportDirectory(), renderPdf });
    } catch (error) {
      console.error('EXPORT_FAILED', error);
      throw new Error(error?.message ?? 'The transcript could not be exported.', { cause: error });
    }
  });

  ipcMain.handle(CHANNELS.exportNotes, async (event, request) => {
    // Same guard as the automatic export: only the app's own page may write files.
    if (!isTrustedUrl(event.senderFrame?.url ?? '')) {
      throw new Error('Export is only available to the dotanote window.');
    }
    try {
      return await exportNotes(request, { chooseFile: chooseExportFile, renderPdf });
    } catch (error) {
      console.error('EXPORT_FAILED', error);
      throw new Error(error?.message ?? 'The notes could not be exported.', { cause: error });
    }
  });
}

/** The native Save As dialog of an export; null when the user cancels. */
async function chooseExportFile({ defaultName, extension, formatName }) {
  const options = {
    title: 'Export notes',
    defaultPath: path.join(app.getPath('documents'), defaultName),
    filters: [{ name: formatName, extensions: [extension] }],
  };
  const parent = dialogParent(mainWindow);
  const { canceled, filePath } = parent
    ? await dialog.showSaveDialog(parent, options)
    : await dialog.showSaveDialog(options);
  return canceled || !filePath ? null : filePath;
}

/** Where auto-exported transcripts are written. */
function exportDirectory() {
  return path.join(app.getPath('documents'), 'dotanote');
}

/**
 * Prints an HTML page to PDF in a hidden window.
 *
 * The window runs no script and is destroyed right after printing.
 */
async function renderPdf(html) {
  const window = new BrowserWindow({
    show: false,
    webPreferences: {
      javascript: false,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  try {
    await window.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
    return await window.webContents.printToPDF({ pageSize: 'A4', printBackground: false });
  } finally {
    window.destroy();
  }
}

/** The production page of the window, loaded from disk. */
const PRODUCTION_PAGE_URL = pathToFileURL(appPaths.desktopIndex).href;

/**
 * Only the app's own page may navigate or ask for the microphone.
 *
 * Compares the exact origin (dev) or the exact file (production), so a URL
 * that merely starts with the same text is not trusted.
 */
function isTrustedUrl(url) {
  if (!url) {
    return false;
  }
  try {
    const parsed = new URL(url);
    if (isDevMode()) {
      return parsed.origin === new URL(DEV_SERVER_URL).origin;
    }
    parsed.hash = '';
    parsed.search = '';
    return parsed.href === PRODUCTION_PAGE_URL;
  } catch {
    return false;
  }
}

function configurePermissions() {
  // The check handler answers "is this permission available"; the request
  // handler is the one that decides, and only for the app's own page.
  session.defaultSession.setPermissionCheckHandler((_webContents, permission) => {
    return permission === 'media';
  });

  session.defaultSession.setPermissionRequestHandler(
    (webContents, permission, callback, details) => {
      // Microphone only: a request that also asks for the camera is denied.
      const mediaTypes = details?.mediaTypes ?? [];
      const audioOnly = mediaTypes.length > 0 && mediaTypes.every((type) => type === 'audio');
      callback(permission === 'media' && audioOnly && isTrustedUrl(webContents?.getURL?.() ?? ''));
    }
  );
}

const startHidden = process.argv.includes('--hidden');

let appSettingsStore = null;

const vadService = createVadService({
  getUserDataPath: () => app.getPath('userData'),
  sherpa,
});

const transcriptionPipeline = createTranscriptionPipeline({
  modelService,
  getSettings: () => appSettings,
  vad: vadService,
  history: {
    add: (text) => {
      recentHistory.add(text);
      refreshTray();
    },
  },
  idle: {
    markBusy: () => idleUnloader?.markBusy(),
    markIdle: () => idleUnloader?.markIdle(),
  },
});

function showWindow() {
  if (!isWindowAlive()) {
    createWindow();
    void loadRenderer();
    return;
  }
  if (mainWindow.isMinimized()) {
    mainWindow.restore();
  }
  void app.dock?.show();
  mainWindow.show();
  mainWindow.focus();
}

/** The text shown under the voice detection toggle when it cannot work. */
function describeVad() {
  if (vadDownloading) {
    return 'Downloading the voice detection model...';
  }
  if (vadError) {
    return `${vadError} Dictation continues without voice detection.`;
  }
  if (!isVadModelInstalled(app.getPath('userData'))) {
    return VAD_MISSING_NOTE;
  }
  return null;
}

/** Downloads the voice detection model when it is on and missing. */
async function ensureVadModel() {
  if (!appSettings.vad || vadDownloading || isVadModelInstalled(app.getPath('userData'))) {
    return;
  }

  vadDownloading = true;
  vadError = null;
  notifyAppSettingsChanged();

  const result = await downloadVadModel({
    userDataPath: app.getPath('userData'),
    download: ({ url, destination }) => downloadToFile({ url, destination }),
    hashFile: defaultHashFile,
  });

  vadDownloading = false;
  vadError = result.ok ? null : result.error;
  console.log(`VAD_MODEL ${result.ok ? 'installed' : `failed message=${JSON.stringify(result.error)}`}`);
  notifyAppSettingsChanged();
}

function getAppSettingsState() {
  const note = describeVad();
  const effective = modelService.languageFor(appSettings.language);

  return {
    ...appSettings,
    languages: modelService.getLanguageChoices(),
    vadAvailable: vadService.isAvailable(),
    vadNote: appSettings.vad ? note : null,
    languageNote:
      languageFallbackNote ??
      (appSettings.language !== 'auto' && effective === 'auto' ? LANGUAGE_FALLBACK_NOTE : null),
  };
}

function notifyAppSettingsChanged() {
  sendToWindow(CHANNELS.appSettingsChanged, getAppSettingsState());
  refreshTray();
}

/** One entry point for the window and the tray, so both apply a change the same way. */
async function applyAppSettings(patch, { fellBack = false } = {}) {
  if (patch?.language !== undefined) {
    languageFallbackNote = fellBack ? LANGUAGE_FALLBACK_NOTE : null;
  }

  const result = appSettingsStore.update(patch);
  if (!result.ok) {
    return { settings: getAppSettingsState(), error: result.error };
  }

  const previous = appSettings;
  appSettings = result.settings;
  let warning = result.warning;

  if (appSettings.unloadAfterIdle !== previous.unloadAfterIdle) {
    idleUnloader.setEnabled(appSettings.unloadAfterIdle);
  }
  if (appSettings.showRecordingPill !== previous.showRecordingPill) {
    syncRecordingPill();
  }
  if (appSettings.openAtLogin !== previous.openAtLogin) {
    const applied = loginItem.apply(appSettings.openAtLogin);
    if (!applied.applied) warning = warning ?? applied.note;
  }
  if (appSettings.pillPosition !== previous.pillPosition) {
    previewRecordingPill();
  }
  if (appSettings.vad && !previous.vad) {
    void ensureVadModel();
  }
  if (appSettings.language !== previous.language) {
    try {
      await modelService.setLanguage(appSettings.language);
    } catch (error) {
      warning = `The language could not be applied: ${error?.message ?? 'unknown error'}.`;
    }
  }

  notifyAppSettingsChanged();

  return { settings: getAppSettingsState(), ...(warning ? { warning } : {}) };
}

/**
 * A language the new model cannot transcribe is replaced by `auto` and saved,
 * so the next start does not reopen the model with a language it refuses.
 */
async function reconcileLanguageWithModel() {
  const { language, fellBack } = modelService.reconcileLanguage(appSettings.language);
  if (fellBack) {
    await applyAppSettings({ language }, { fellBack: true });
    return;
  }

  languageFallbackNote = null;
  notifyAppSettingsChanged();
}

/** One entry point for the window and the tray, so a model change always fixes the language. */
async function selectModel(modelId) {
  try {
    return await modelService.selectModel(modelId);
  } finally {
    await reconcileLanguageWithModel();
  }
}

/**
 * Messages from the two overlay pages. They only act when they come from the
 * page the main process created, and a payload that is not exactly what the
 * page is supposed to send is ignored.
 */
function registerOverlayHandlers() {
  ipcMain.on(PILL_POINTER_CHANNEL, (event, payload) => {
    recordingPill.handlePointer(event.sender, payload);
  });
  ipcMain.on(PILL_LONG_PRESS_CHANNEL, (event, ...extra) => {
    recordingPill.handleLongPress(event.sender, ...extra);
  });
  ipcMain.on(PILL_DRAG_CHANNEL, (event, payload) => {
    recordingPill.handleDrag(event.sender, payload);
  });
  ipcMain.on(CHANNELS.dictationLevel, (event, level) => {
    if (!isTrustedUrl(event.senderFrame?.url ?? '')) return;
    recordingPill.setLevel(level);
  });
  ipcMain.on(CHOOSER_CHOOSE_CHANNEL, (event, payload) => {
    pillChooser.handleChoose(event.sender, payload);
  });
  ipcMain.on(CHOOSER_CANCEL_CHANNEL, (event, ...extra) => {
    pillChooser.handleCancel(event.sender, ...extra);
  });

  ipcMain.on(CHANNELS.openPillChooser, (event) => {
    if (isTrustedUrl(event.senderFrame?.url ?? '')) openPillChooser();
  });
}

function registerAppSettingsHandlers() {
  ipcMain.handle(CHANNELS.appSettings, () => getAppSettingsState());
  ipcMain.handle(CHANNELS.updateAppSettings, (_event, patch) => applyAppSettings(patch));

  // The window confirms by itself; the menu bar confirms through a dialog.
  ipcMain.handle(CHANNELS.clearHistory, () => historyControl.clear({ fromWindow: true }));
  ipcMain.on(CHANNELS.historyCount, (_event, count) => {
    historyControl.setStoredCount(count);
    refreshTray();
  });

  // The renderer owns the recorder; the main process only mirrors its state.
  ipcMain.on(CHANNELS.dictationState, (_event, state) => {
    if (!DICTATION_STATES.includes(state)) {
      return;
    }

    dictationState = state;
    pasteTracker.stateChanged(state);
    soundCues.onState(state);
    fnShortcutMachine.sync(state === 'recording');
    // Closes first, so the chooser lets go of Escape before a recording takes it.
    pillChooser.syncDictation(state);
    escapeCancel.sync(state);
    syncRecordingPill();
    if (state === 'idle') {
      idleUnloader?.markIdle();
    } else {
      idleUnloader?.markBusy();
    }
    refreshTray();
  });
}

function getTrayState() {
  const status = modelService.getStatus();

  return buildTrayState({
    dictation: dictationState,
    modelStatus: status.status,
    modelMessage: status.message,
    catalog: modelService.getModelCatalog(),
    settings: appSettings,
    vadNote: describeVad(),
    recent: recentHistory.list(),
    historyCount: historyControl.count(),
    accessibilityMissing: dictationSettings.pasteIntoFocusedApp && !isAccessibilityTrusted(),
    shortcutActive: dictationController.isActive(dictationSettings.accelerator),
    accelerator: dictationSettings.accelerator,
    mac: process.platform === 'darwin',
  });
}

function refreshTray() {
  if (tray !== null && appSettings !== null && dictationSettings !== null) {
    tray.refresh();
  }
}

function createMenuBarItem() {
  tray = createTray({
    Tray,
    Menu,
    nativeImage,
    assetsDir: appPaths.assetsDir,
    getState: getTrayState,
    actions: {
      onOpen: showWindow,
      onSelectModel: (modelId) => {
        selectModel(modelId)
          .catch((error) => {
            console.error('MODEL_SELECT_FAILED', error);
            sendNotice({
              type: 'error',
              title: 'Model not changed',
              description: error?.message ?? 'The model could not be selected.',
            });
          })
          .finally(refreshTray);
      },
      onSelectLanguage: (language) => void applyAppSettings({ language }),
      onToggle: (key, value) => void applyAppSettings({ [key]: value }),
      onCopyRecent: (text) => clipboard.writeText(text),
      onCancel: cancelDictation,
      onClearHistory: () => void historyControl.confirmAndClear(),
      onMovePill: openPillChooser,
      onQuit: () => app.quit(),
    },
  });
  tray.refresh();
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1040,
    height: 640,
    // The sidebar and the statistics panel take about 400 px; this leaves the page 500.
    minWidth: 900,
    minHeight: 600,
    show: false,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#09090b' : '#fdfdfc',
    title: 'dotanote',
    webPreferences: {
      preload: appPaths.preload,
      contextIsolation: true,
      nodeIntegration: false,
      nodeIntegrationInWorker: false,
      sandbox: true,
      webSecurity: true,
      spellcheck: false,
      // Recording must keep running while the window is hidden.
      backgroundThrottling: false,
    },
  });

  mainWindow.once('ready-to-show', () => {
    if (!startHidden) {
      mainWindow?.show();
    }
  });

  // A page that is loading has no listener yet; the menu bar holds its clear.
  mainWindow.webContents.on('did-start-loading', () => historyControl.windowUnloaded());

  mainWindow.webContents.on('did-finish-load', () => {
    if (lastNotice) {
      mainWindow?.webContents.send(CHANNELS.notice, lastNotice);
    }
  });

  // The app never opens browser windows; external links go to the browser.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!isTrustedUrl(url)) {
      event.preventDefault();
    }
  });

  // Closing hides the window on macOS so the global shortcut keeps working.
  mainWindow.on('close', (event) => {
    if (process.platform === 'darwin' && !isQuitting) {
      event.preventDefault();
      mainWindow.hide();
    }
  });

  // A menu bar app has no Dock icon while its window is closed. A minimized
  // window is still on screen in the Dock, so its icon must stay to restore it.
  mainWindow.on('show', () => void app.dock?.show());
  mainWindow.on('minimize', () => void app.dock?.show());
  mainWindow.on('restore', () => void app.dock?.show());
  mainWindow.on('hide', () => {
    if (!isQuitting && !mainWindow?.isMinimized()) app.dock?.hide();
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
    historyControl.windowUnloaded();
  });
}

async function isServerReachable(url) {
  try {
    const response = await fetch(url, { method: 'GET' });
    return response.ok;
  } catch {
    return false;
  }
}

/** Reads the port of the dev server URL, with a clear error for a bad URL. */
function parseDevServerPort() {
  try {
    return new URL(DEV_SERVER_URL).port || '5173';
  } catch (error) {
    throw new Error(`Invalid dev server URL: ${DEV_SERVER_URL}`, { cause: error });
  }
}

/**
 * Starts the Vite dev server for the desktop build.
 *
 * An already running `pnpm dev` is reused, so the desktop app can also be
 * started next to the web dev server.
 */
async function ensureDevServer() {
  if (await isServerReachable(DEV_SERVER_URL)) {
    console.log(`DEV_SERVER_REUSED url=${DEV_SERVER_URL}`);
    return;
  }

  const viteBin = appPaths.viteBin;
  if (!fs.existsSync(viteBin)) {
    throw new Error('Vite is not installed. Run `pnpm install` first.');
  }

  const port = parseDevServerPort();
  let devServerError = null;
  devServerProcess = spawn(process.execPath, [viteBin, '--port', port, '--strictPort'], {
    cwd: PROJECT_ROOT,
    stdio: 'inherit',
  });
  devServerProcess.on('error', (error) => {
    devServerError = error;
    console.error('DEV_SERVER_FAILED', error?.message ?? error);
  });
  devServerProcess.on('exit', (code) => {
    devServerProcess = null;
    console.log(`DEV_SERVER_EXITED code=${code}`);
  });

  const deadline = Date.now() + 60000;
  while (Date.now() < deadline) {
    if (devServerError) {
      throw new Error(`The Vite dev server could not start: ${devServerError.message}`);
    }
    if (await isServerReachable(DEV_SERVER_URL)) {
      console.log(`DEV_SERVER_READY url=${DEV_SERVER_URL}`);
      return;
    }
    await delay(250);
  }

  throw new Error('The Vite dev server did not start within 60 seconds.');
}

async function loadRenderer() {
  if (!mainWindow) {
    return;
  }

  if (isDevMode()) {
    await ensureDevServer();
    const pageUrl = new URL('desktop.html', DEV_SERVER_URL).href;
    await mainWindow.loadURL(pageUrl);
    console.log(`RENDERER_READY url=${pageUrl}`);
    return;
  }

  await mainWindow.loadFile(appPaths.desktopIndex);
  console.log('RENDERER_READY file=dist/desktop.html');
}

/** Headless check: transcribes a WAV through the production code path. */
async function runSmoke(wavPath, modelId) {
  const startedAt = Date.now();

  // Same shape as the renderer payload: samples copied into an ArrayBuffer.
  const wave = sherpa.readWave(wavPath, false);
  const payload = new Float32Array(wave.samples.length);
  payload.set(wave.samples);

  // The check does not change the model the user chose.
  await modelService.selectModel(modelId, { persist: false });
  const result = await modelService.transcribe(payload.buffer);

  console.log(
    `SMOKE_OK sherpa_onnx_node=${sherpaVersion} model=${result.metadata.modelId} ` +
      `wav=${wavPath} elapsed_ms=${Date.now() - startedAt} ` +
      `transcript=${result.text}`
  );
  app.exit(0);
}

function startApp() {
  // Only one desktop instance may run: two recognizers would fight over the
  // microphone and the model.
  if (!app.requestSingleInstanceLock()) {
    console.log('ALREADY_RUNNING another dotanote instance is running; exiting');
    app.exit(0);
    return;
  }

  app.on('second-instance', showWindow);

  app
    .whenReady()
    .then(async () => {
      configurePermissions();
      sweepStaleSnapshots({ root: os.tmpdir() });
      dictationSettings = readDictationSettings(app.getPath('userData'));
      appSettingsStore = createAppSettingsStore({ userDataPath: app.getPath('userData') });
      appSettings = appSettingsStore.get();
      // The user can change the login item in System Settings behind our back.
      const openAtLogin = loginItem.effective(appSettings.openAtLogin);
      if (openAtLogin !== appSettings.openAtLogin) {
        appSettings = appSettingsStore.update({ openAtLogin }).settings;
      }
      idleUnloader = createIdleUnloader({
        enabled: appSettings.unloadAfterIdle,
        onUnload: () => {
          // A recording in progress will need the model within seconds.
          if (dictationState === 'idle') {
            void modelService.unload().then(refreshTray);
          }
        },
      });
      await reconcileLanguageWithModel();
      await modelService.setLanguage(appSettings.language);
      registerIpcHandlers();
      createMenuBarItem();
      // A packaged app gets its icon from the bundle; Electron's own bundle has
      // the default one.
      if (!app.isPackaged) {
        app.dock?.setIcon(nativeImage.createFromPath(appPaths.appIcon));
      }
      if (startHidden) {
        app.dock?.hide();
      }
      createWindow();
      await loadRenderer();

      // The recognizer loads in the background, so the first dictation does
      // not wait for the cold load, nor for a slow shortcut helper.
      void modelService.prepare().then(() => idleUnloader.markIdle());
      void ensureVadModel();
      await startDictation();
      void requestMicrophoneAccess();
    })
    .catch((error) => {
      console.error('APP_START_FAILED', error?.stack ?? error);
      app.exit(1);
    });
}

const smokeIndex = process.argv.indexOf('--smoke');
if (smokeIndex >= 0) {
  const wavArgument = process.argv[smokeIndex + 1];
  if (!wavArgument) {
    console.error('Usage: electron electron/main.cjs --smoke <wav> [--model <id>]');
    app.exit(2);
  } else {
    const modelIndex = process.argv.indexOf('--model');
    const modelArgument = modelIndex >= 0 ? process.argv[modelIndex + 1] : undefined;
    const modelId = modelArgument ?? getDefaultModel().id;

    app
      .whenReady()
      .then(() => runSmoke(path.resolve(wavArgument), modelId))
      .catch((error) => {
        console.error('SMOKE_FAILED', error?.stack ?? error);
        app.exit(1);
      });
  }
} else {
  startApp();
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('activate', showWindow);

app.on('will-quit', () => {
  pasteboard.disposeAll();
  dictationController.dispose();
  escapeCancel.dispose();
  idleUnloader?.dispose();
  pillChooser.destroy();
  recordingPill.destroy();
  tray?.destroy();
});

app.on('before-quit', () => {
  isQuitting = true;
  if (devServerProcess) {
    devServerProcess.kill();
    devServerProcess = null;
  }
});
