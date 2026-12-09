'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { execFile, spawn } = require('node:child_process');
const { pathToFileURL } = require('node:url');
const electron = require('electron');
const sherpa = require('sherpa-onnx-node');

const {
  app,
  BrowserWindow,
  clipboard,
  globalShortcut,
  ipcMain,
  session,
  shell,
  systemPreferences,
} = electron;

const {
  FN_ACCELERATOR,
  createDictationController,
  createDictationShortcut,
  insertText,
  parseSettingsPatch,
  readDictationSettings,
  writeDictationSettings,
} = require('./dictation.cjs');
const { createFnKeyMonitor, describeFnFailure } = require('./fn-key.cjs');
const { createModelService } = require('./model-service.cjs');
const { getDefaultModel } = require('./model-catalog.cjs');
const { sherpaVersion } = require('./recognizer.cjs');

/** Root of the repository, used to find the Vite build and the dev server. */
const PROJECT_ROOT = path.resolve(__dirname, '..');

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
  notice: 'dotanote:notice',
  dictationSettings: 'dotanote:dictation-settings',
  updateDictationSettings: 'dotanote:update-dictation-settings',
  insertText: 'dotanote:insert-text',
  permissions: 'dotanote:permissions',
  openPermissionSettings: 'dotanote:open-permission-settings',
  dictationToggle: 'dotanote:dictation-toggle',
};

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

/** The window stays alive while hidden, so the hotkey works with it closed. */
function isWindowAlive() {
  return mainWindow !== null && !mainWindow.isDestroyed();
}

function toggleDictation() {
  if (isWindowAlive()) {
    mainWindow.webContents.send(CHANNELS.dictationToggle);
  }
}

const fnKeyMonitor = createFnKeyMonitor({
  spawn,
  binaryPath: path.join(__dirname, 'native', 'bin', 'fn-key-monitor'),
  exists: fs.existsSync,
  onTap: toggleDictation,
  onExit: (reason) => dictationController.handleFnExit(reason),
});

const dictationController = createDictationController({
  shortcut: createDictationShortcut({ globalShortcut, onTrigger: toggleDictation }),
  fnMonitor: fnKeyMonitor,
  onFnLost: ({ reason, fallback }) => sendFnUnavailableNotice(reason, fallback),
});

function sendFnUnavailableNotice(reason, fallback) {
  console.warn(`DICTATION_FN_UNAVAILABLE ${reason}`);
  sendNotice({
    type: 'warning',
    title: 'Fn shortcut unavailable',
    description:
      `The Fn key cannot be used: ${describeFnFailure(reason)}. ` +
      (fallback ? 'Dictation uses Cmd + Shift + Space instead. ' : 'No shortcut is active. ') +
      'Allow dotanote (Electron while running from the repository) in System Settings > ' +
      'Privacy & Security > Accessibility, then restart the app.',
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
    }

    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(CHANNELS.modelStatusChanged, status);
    }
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

  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(CHANNELS.notice, notice);
  }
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
    shortcutActive: dictationController.isActive(dictationSettings.accelerator),
  };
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
    });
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
        'dotanote (Electron while running from the repository) in System Settings > Privacy & ' +
        'Security > Accessibility.',
    });
  }

  const applied = await dictationController.start(dictationSettings.accelerator);
  if (!applied.ok && dictationSettings.accelerator === FN_ACCELERATOR) {
    sendFnUnavailableNotice(applied.reason, applied.fallback);
  } else if (!applied.ok) {
    console.warn(`DICTATION_SHORTCUT_FAILED ${applied.error}`);
    sendNotice({
      type: 'warning',
      title: 'Dictation shortcut unavailable',
      description: `${applied.error} Pick another one in Settings > Shortcuts.`,
    });
  }
}

function registerIpcHandlers() {
  registerDictationHandlers();

  ipcMain.handle(CHANNELS.transcribe, async (_event, buffer) => {
    try {
      return await modelService.transcribe(buffer);
    } catch (error) {
      console.error('TRANSCRIPTION_FAILED', error);
      throw new Error(error?.message ?? 'Local transcription failed.', { cause: error });
    }
  });

  ipcMain.handle(CHANNELS.modelStatus, () => modelService.getStatus());

  ipcMain.handle(CHANNELS.modelCatalog, () => modelService.getModelCatalog());

  ipcMain.handle(CHANNELS.selectModel, async (_event, modelId) => {
    try {
      return await modelService.selectModel(modelId);
    } catch (error) {
      console.error('MODEL_SELECT_FAILED', error);
      throw new Error(error?.message ?? 'The model could not be selected.', { cause: error });
    }
  });

  ipcMain.handle(CHANNELS.modelDownload, async () => modelService.download());
}

/** The production page, loaded from disk. */
const PRODUCTION_INDEX_URL = pathToFileURL(path.join(PROJECT_ROOT, 'dist', 'index.html')).href;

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
    return parsed.href === PRODUCTION_INDEX_URL;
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

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1180,
    height: 820,
    minWidth: 880,
    minHeight: 600,
    show: false,
    backgroundColor: '#0a0a0a',
    title: 'dotanote',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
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

  mainWindow.once('ready-to-show', () => mainWindow?.show());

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

  mainWindow.on('closed', () => {
    mainWindow = null;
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

  const viteBin = path.join(PROJECT_ROOT, 'node_modules', 'vite', 'bin', 'vite.js');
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
    await mainWindow.loadURL(DEV_SERVER_URL);
    console.log(`RENDERER_READY url=${DEV_SERVER_URL}`);
    return;
  }

  await mainWindow.loadFile(path.join(PROJECT_ROOT, 'dist', 'index.html'));
  console.log('RENDERER_READY file=dist/index.html');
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

  app.on('second-instance', () => {
    if (!mainWindow || mainWindow.isDestroyed()) {
      return;
    }
    if (mainWindow.isMinimized()) {
      mainWindow.restore();
    }
    mainWindow.show();
    mainWindow.focus();
  });

  app
    .whenReady()
    .then(async () => {
      configurePermissions();
      dictationSettings = readDictationSettings(app.getPath('userData'));
      registerIpcHandlers();
      createWindow();
      await loadRenderer();

      // The recognizer loads in the background, so the first dictation does
      // not wait for the cold load, nor for a slow shortcut helper.
      void modelService.prepare();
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

app.on('activate', () => {
  if (isWindowAlive()) {
    mainWindow.show();
  }
});

app.on('will-quit', () => {
  dictationController.dispose();
});

app.on('before-quit', () => {
  isQuitting = true;
  if (devServerProcess) {
    devServerProcess.kill();
    devServerProcess = null;
  }
});
