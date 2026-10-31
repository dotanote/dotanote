'use strict';

const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const {
  app,
  BrowserWindow,
  clipboard,
  globalShortcut,
  ipcMain,
  session,
  systemPreferences,
} = require('electron');
const sherpa = require('sherpa-onnx-node');
const {
  createRecognizer,
  transcribeSamples,
  transcribeWave,
} = require('./transcription.cjs');

const execFileAsync = promisify(execFile);
const SHORTCUT = 'CommandOrControl+Shift+Space';
const SAMPLE_RATE = 16000;
const CLIPBOARD_RESTORE_DELAY_MS = 400;

let mainWindow = null;
let recognizer = null;

function delay(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function getRecognizer() {
  if (!recognizer) {
    const startedAt = performance.now();
    recognizer = createRecognizer({
      numThreads: 4,
      decodingMethod: 'greedy_search',
    });
    console.log(
      `MODEL_LOADED threads=4 elapsed_ms=${(performance.now() - startedAt).toFixed(0)}`,
    );
  }
  return recognizer;
}

async function pasteText(text) {
  if (!text) {
    return;
  }

  const previousClipboardText = await clipboard.readText();

  try {
    await clipboard.writeText(text);
    await execFileAsync('/usr/bin/osascript', [
      '-e',
      'tell application "System Events" to keystroke "v" using command down',
    ]);
    await delay(CLIPBOARD_RESTORE_DELAY_MS);
  } finally {
    await clipboard.writeText(previousClipboardText);
  }
}

function configurePermissions() {
  session.defaultSession.setPermissionCheckHandler(
    (_webContents, permission) => permission === 'media',
  );
  session.defaultSession.setPermissionRequestHandler(
    (webContents, permission, callback) => {
      const isLocalPage = webContents.getURL().startsWith('file://');
      callback(isLocalPage && permission === 'media');
    },
  );
}

function registerShortcut() {
  const registered = globalShortcut.register(SHORTCUT, () => {
    if (!mainWindow || mainWindow.isDestroyed()) {
      return;
    }
    mainWindow.webContents.send('dictation:toggle');
  });

  if (!registered) {
    console.error(`GLOBAL_SHORTCUT_FAILED accelerator=${SHORTCUT}`);
    return;
  }

  console.log(`GLOBAL_SHORTCUT_REGISTERED accelerator=${SHORTCUT}`);
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 320,
    height: 120,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.webContents.once('did-finish-load', registerShortcut);
  void mainWindow.loadFile(path.join(__dirname, 'index.html')).catch((error) => {
    console.error('RENDERER_LOAD_FAILED', error);
  });
  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function runSmoke(wavPath) {
  const startedAt = performance.now();
  const result = transcribeWave(wavPath, {
    recognizer: getRecognizer(),
  });
  const elapsedMs = performance.now() - startedAt;

  process.stdout.write(
    `SMOKE_OK sherpa_onnx_node=${sherpa.version} wav=${wavPath} ` +
      `elapsed_ms=${elapsedMs.toFixed(0)} transcript=${result.text}\n`,
    () => app.exit(0),
  );
}

function startPrototype() {
  ipcMain.handle('audio:transcribe', async (_event, samplesBuffer) => {
    try {
      if (!(samplesBuffer instanceof ArrayBuffer)) {
        throw new TypeError('Expected an ArrayBuffer of Float32 samples');
      }

      const samples = new Float32Array(samplesBuffer);
      let peak = 0;
      let sumSquares = 0;
      for (const sample of samples) {
        peak = Math.max(peak, Math.abs(sample));
        sumSquares += sample * sample;
      }
      const rms = samples.length ? Math.sqrt(sumSquares / samples.length) : 0;
      console.log(
        `AUDIO_STATS seconds=${(samples.length / SAMPLE_RATE).toFixed(2)} ` +
          `peak=${peak.toFixed(4)} rms=${rms.toFixed(5)} ` +
          `mic=${systemPreferences.getMediaAccessStatus('microphone')}`,
      );
      const result = transcribeSamples(samples, SAMPLE_RATE, {
        recognizer: getRecognizer(),
      });
      console.log(`TRANSCRIPT ${JSON.stringify(result.text)}`);

      if (result.text.trim()) {
        await pasteText(result.text);
      }

      return { text: result.text };
    } catch (error) {
      console.error('TRANSCRIPTION_FAILED', error);
      throw error;
    }
  });

  ipcMain.on('dictation:status', (_event, status) => {
    console.log(`RENDERER_STATUS ${status}`);
  });

  if (!app.requestSingleInstanceLock()) {
    console.log('ALREADY_RUNNING another prototype instance owns the shortcut; exiting');
    app.exit(0);
    return;
  }

  app.whenReady().then(async () => {
    const micBefore = systemPreferences.getMediaAccessStatus('microphone');
    const micGranted = await systemPreferences.askForMediaAccess('microphone');
    console.log(
      `PERMISSIONS microphone_before=${micBefore} microphone_granted=${micGranted} ` +
        `accessibility=${systemPreferences.isTrustedAccessibilityClient(false)}`,
    );
    configurePermissions();
    createWindow();
    app.dock?.hide();
    console.log('PROTOTYPE_READY Press Command+Shift+Space to toggle recording');
  }).catch((error) => {
    console.error(error?.stack ?? error);
    app.exit(1);
  });
}

const smokeIndex = process.argv.indexOf('--smoke');
if (smokeIndex >= 0) {
  const wavArgument = process.argv[smokeIndex + 1];
  if (!wavArgument) {
    console.error('Usage: electron . --smoke <wav>');
    app.exit(2);
  } else {
    const wavPath = path.resolve(wavArgument);
    app.whenReady()
      .then(() => runSmoke(wavPath))
      .catch((error) => {
        console.error(error?.stack ?? error);
        app.exit(1);
      });
  }
} else {
  startPrototype();
}

app.on('before-quit', () => {
  globalShortcut.unregisterAll();
});
