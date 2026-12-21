/**
 * Takes the README screenshots of the desktop window and the floating pill.
 *
 *   pnpm exec vite build                                   # once, so dist/desktop.html exists
 *   ./node_modules/.bin/electron tools/screenshots/capture.mjs [outputDir]
 *
 * Everything runs in hidden windows with fictional sample data (see
 * sample-data.cjs): no model, no microphone, no real history. The app's own
 * data folder is never touched; Electron's userData points to a temp folder
 * that is removed at the end. The pictures are saved at 2x (2080 px wide for the
 * window) into docs/screenshots/, or into outputDir.
 */

/* global process, setTimeout, console -- runs in Electron's main process (Node) */

import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { BrowserWindow, app, nativeTheme } from 'electron';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..', '..');
const { buildPillView } = require(path.join(root, 'electron', 'recording-pill.cjs'));

const WINDOW = { width: 1040, height: 640 };
const SCALE = 2;
const PILL_PADDING = 16;
const PILL = { width: 224, height: 32 };

const outputDir = path.resolve(process.argv[2] ?? path.join(root, 'docs', 'screenshots'));
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'dotanote-shots-'));

// Before ready: keep every Electron folder out of the user's app data.
app.setPath('userData', path.join(scratch, 'userData'));
app.commandLine.appendSwitch('lang', 'en-US');
app.dock?.hide();

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Saves the window as a PNG of exactly `width * SCALE` pixels, whatever the display scale is. */
async function save(win, name, size) {
  await sleep(450);
  const image = await win.webContents.capturePage();
  const target = path.join(outputDir, name);
  const raw = path.join(scratch, `raw-${name}`);
  fs.writeFileSync(raw, image.toPNG());
  const pixelWidth = size.width * SCALE;
  const pixelHeight = size.height * SCALE;
  // sips resamples to the final size and writes the PNG; it ships with macOS.
  execFileSync('sips', ['-z', String(pixelHeight), String(pixelWidth), raw, '--out', target], { stdio: 'ignore' });
  console.log(`${name}: ${pixelWidth}x${pixelHeight} (captured ${image.getSize().width}x${image.getSize().height})`);
}

function evaluate(win, code) {
  return win.webContents.executeJavaScript(code, true);
}

async function waitFor(win, condition, what) {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    if (await evaluate(win, condition)) return;
    await sleep(100);
  }
  throw new Error(`Timed out waiting for ${what}`);
}

const clickNav = (label) =>
  `(() => {
    const button = [...document.querySelectorAll('nav button')].find((item) => item.textContent.trim() === ${JSON.stringify(label)});
    if (!button) return false;
    button.click();
    return true;
  })()`;

function createWindow() {
  // One window for everything: a second renderer process is not needed and
  // some sandboxed environments refuse to start one.
  const win = new BrowserWindow({
    show: false,
    useContentSize: true,
    width: WINDOW.width,
    height: WINDOW.height,
    frame: false,
    backgroundColor: '#09090b',
    webPreferences: {
      preload: path.join(here, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      // The stub preload needs Node to read the sample data; the pages are local files only.
      sandbox: false,
      backgroundThrottling: false,
    },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  return win;
}

/** The window height at which the page and the footer fit without scrolling. */
async function neededHeight(win) {
  const content = await evaluate(
    win,
    `(() => {
      const main = document.querySelector('main');
      const footer = document.querySelector('footer');
      return Math.ceil((main ? main.scrollHeight : 0) + (footer ? footer.offsetHeight : 0));
    })()`
  );
  return content;
}

async function captureWindow(win) {
  win.setContentSize(WINDOW.width, WINDOW.height);
  await win.loadFile(path.join(root, 'dist', 'desktop.html'));
  await waitFor(win, `document.body.innerText.includes('v0.1.0')`, 'the footer');

  const pages = [
    { file: 'home.png', section: 'Home', ready: `document.body.innerText.includes('Thursday at ten thirty')` },
    { file: 'transcript.png', section: 'Transcript', ready: `!!document.querySelector('[aria-label="Audio file drop zone"]')` },
    { file: 'dictionary.png', section: 'Dictionary', ready: `document.querySelector('textarea')?.value.includes('Parakeet')` },
    { file: 'settings-general.png', section: 'General', ready: `document.body.innerText.includes('Shortcut')` },
    { file: 'models.png', section: 'Models', ready: `document.body.innerText.toLowerCase().includes('available')` },
    { file: 'advanced.png', section: 'Advanced', ready: `document.body.innerText.toLowerCase().includes('experimental')` },
  ];

  for (const page of pages) {
    if (!(await evaluate(win, clickNav(page.section)))) throw new Error(`No sidebar button "${page.section}"`);
    await waitFor(win, page.ready, page.section);
    // Nothing should look focused or hovered.
    await evaluate(win, 'document.activeElement?.blur()');
    // A page taller than the window grows it, so no row is cut off above the footer.
    const size = { width: WINDOW.width, height: Math.max(WINDOW.height, await neededHeight(win)) };
    win.setContentSize(size.width, size.height);
    await sleep(200);
    await save(win, page.file, size);
    win.setContentSize(WINDOW.width, WINDOW.height);
  }
}

/** The pill page on a backdrop, driven by the same message the app sends it. */
async function capturePills(win, shots) {
  const size = { width: PILL.width + PILL_PADDING * 2, height: PILL.height + PILL_PADDING * 2 };
  win.setContentSize(size.width, size.height);
  await win.loadFile(path.join(root, 'electron', 'overlay', 'overlay.html'));
  // The real page is transparent and fills its window; here it sits on a backdrop,
  // and the animations stop so the picture does not depend on the moment.
  await win.webContents.insertCSS(`
    html { background: linear-gradient(135deg, #52525b, #27272a) !important; }
    #pill { position: fixed !important; left: ${PILL_PADDING}px; top: ${PILL_PADDING}px;
            width: ${PILL.width}px !important; height: ${PILL.height}px !important; }
    .capsule-dot, .capsule-bar { animation: none !important; transition: none !important; }
  `);
  for (const { name, view } of shots) {
    win.webContents.send('dotanote:pill-state', view);
    await waitFor(win, `document.getElementById('pill').classList.contains('visible')`, 'the pill');
    await sleep(300);
    await save(win, name, size);
  }
}

async function main() {
  nativeTheme.themeSource = 'dark';
  fs.mkdirSync(outputDir, { recursive: true });
  if (!fs.existsSync(path.join(root, 'dist', 'desktop.html'))) {
    throw new Error('dist/desktop.html is missing. Run ./node_modules/.bin/vite build first.');
  }

  const win = createWindow();
  await captureWindow(win);

  const levels = [0.15, 0.35, 0.7, 0.45, 0.9, 0.6, 0.3, 0.75, 0.5];
  await capturePills(win, [
    { name: 'pill-recording.png', view: buildPillView({ state: 'recording', elapsedMs: 7000, language: 'es', levels }) },
    { name: 'pill-transcribing.png', view: buildPillView({ state: 'transcribing', language: 'es' }) },
  ]);
}

app
  .whenReady()
  .then(main)
  .then(() => app.quit())
  .catch((failure) => {
    console.error(failure);
    process.exitCode = 1;
    app.quit();
  })
  .finally(() => {
    fs.rmSync(scratch, { recursive: true, force: true });
  });
