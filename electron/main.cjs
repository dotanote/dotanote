'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { pathToFileURL } = require('node:url');
const electron = require('electron');
const sherpa = require('sherpa-onnx-node');

const { app, BrowserWindow, ipcMain, session, shell, systemPreferences } = electron;

const { createModelService } = require('./model-service.cjs');
const { getDefaultModel } = require('./model-catalog.cjs');
const { sherpaVersion } = require('./recognizer.cjs');
const { exportTranscript } = require('./export-service.cjs');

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
  exportTranscript: 'dotanote:export-transcript',
};

app.setName('dotanote');

let mainWindow = null;
let devServerProcess = null;
let lastNotice = null;
let lastModelStatus = null;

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

function registerIpcHandlers() {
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
    mainWindow.focus();
  });

  app
    .whenReady()
    .then(async () => {
      configurePermissions();
      registerIpcHandlers();
      createWindow();
      await loadRenderer();

      // The recognizer loads in the background, so the first dictation does
      // not wait for the cold load.
      void modelService.prepare();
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
  app.quit();
});

app.on('before-quit', () => {
  if (devServerProcess) {
    devServerProcess.kill();
    devServerProcess = null;
  }
});
