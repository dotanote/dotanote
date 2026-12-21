/**
 * Takes the screenshots of docs/screenshots: every page of the desktop window,
 * the menus and states of its buttons, and the floating pill.
 *
 *   pnpm exec vite build                                   # once, so dist/desktop.html exists
 *   ./node_modules/.bin/electron tools/screenshots/capture.mjs [outputDir]
 *
 * Everything runs in one hidden window with sample data (see sample-data.cjs):
 * no model, no microphone, no real history. The app's own
 * data folder is never touched; Electron's userData points to a temp folder
 * that is removed at the end. The pictures are saved at 2x (2080 px wide for the
 * window) into docs/assets/screenshots/ (pages/, states/ and pill/), or into
 * outputDir, then compressed without loss by oxipng when it is installed.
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
const { version } = require(path.join(root, 'package.json'));

const WINDOW = { width: 1040, height: 640 };
const SCALE = 2;
const PILL_PADDING = 16;
const PILL = { width: 224, height: 32 };

const outputDir = path.resolve(process.argv[2] ?? path.join(root, 'docs', 'assets', 'screenshots'));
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
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const raw = path.join(scratch, `raw-${name.replaceAll('/', '-')}`);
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

const WINDOW_SIZE = { width: WINDOW.width, height: WINDOW.height };

/** Saves the page at the height where it fits, so no row is cut off above the footer. */
async function saveFullPage(win, file) {
  // Nothing should look focused or hovered.
  await evaluate(win, 'document.activeElement?.blur()');
  const size = { width: WINDOW.width, height: Math.max(WINDOW.height, await neededHeight(win)) };
  win.setContentSize(size.width, size.height);
  await sleep(200);
  await save(win, file, size);
  win.setContentSize(WINDOW.width, WINDOW.height);
}

async function openPage(win, section, ready) {
  if (!(await evaluate(win, clickNav(section)))) throw new Error(`No sidebar button "${section}"`);
  await waitFor(win, ready, section);
}

const mainText = (pattern) => `${pattern}.test(document.querySelector('main')?.innerText ?? '')`;

/** A click outside closes the open menu; the menus listen to mousedown. */
const clickOutside = `document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))`;

/** Clicks a button of the window by its accessible name, wherever it is. */
const clickLabeled = (label) =>
  `(() => {
    const button = document.querySelector('button[aria-label=${JSON.stringify(label)}]');
    if (!button) return false;
    button.click();
    return true;
  })()`;

const clickButton = (match) =>
  `(() => {
    const button = [...document.querySelectorAll('main button')].find(${match});
    if (!button) return false;
    button.click();
    return true;
  })()`;

/** Drops a short generated WAV on the Transcript page, the way a user drops a file. */
const dropAudioFile = `(() => {
  const rate = 16000, samples = rate * 3;
  const buffer = new ArrayBuffer(44 + samples * 2), view = new DataView(buffer);
  const text = (offset, value) => [...value].forEach((c, i) => view.setUint8(offset + i, c.charCodeAt(0)));
  text(0, 'RIFF'); view.setUint32(4, 36 + samples * 2, true); text(8, 'WAVE'); text(12, 'fmt ');
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, rate, true); view.setUint32(28, rate * 2, true); view.setUint16(32, 2, true);
  view.setUint16(34, 16, true); text(36, 'data'); view.setUint32(40, samples * 2, true);
  for (let i = 0; i < samples; i += 1) view.setInt16(44 + i * 2, Math.sin(i / 8) * 8000, true);
  const transfer = new DataTransfer();
  transfer.items.add(new File([buffer], 'design-interview.wav', { type: 'audio/wav' }));
  const zone = document.querySelector('[aria-label="Audio file drop zone"]');
  zone.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer }));
  return true;
})()`;

async function captureWindow(win) {
  win.setContentSize(WINDOW.width, WINDOW.height);
  await win.loadFile(path.join(root, 'dist', 'desktop.html'));
  await waitFor(win, `document.body.innerText.includes('v${version}')`, 'the footer');

  const pages = [
    { file: 'pages/home.png', section: 'Home', ready: `document.body.innerText.includes('Thursday at ten thirty')` },
    { file: 'pages/dictionary.png', section: 'Dictionary', ready: `document.querySelector('textarea')?.value.includes('Parakeet')` },
    { file: 'pages/transcript.png', section: 'Transcript', ready: `!!document.querySelector('[aria-label="Audio file drop zone"]')` },
    { file: 'pages/settings-general.png', section: 'General', ready: mainText('/window shortcuts/i') },
    { file: 'pages/models.png', section: 'Models', ready: mainText('/available/i') },
    { file: 'pages/advanced.png', section: 'Advanced', ready: mainText('/experimental/i') },
    { file: 'pages/about.png', section: 'About', ready: mainText('/about/i') },
  ];
  for (const page of pages) {
    await openPage(win, page.section, page.ready);
    await saveFullPage(win, page.file);
  }

  // The export menus of a note and of Export all.
  await openPage(win, 'Home', pages[0].ready);
  await evaluate(win, clickButton(`(item) => item.getAttribute('aria-label') === 'Export'`));
  await waitFor(win, `!!document.querySelector('[role=menu]')`, 'the export menu of a note');
  await save(win, 'states/home-export-note.png', WINDOW_SIZE);
  await evaluate(win, clickOutside);
  await evaluate(win, clickButton(`(item) => item.textContent.trim() === 'Export all'`));
  await waitFor(win, `!!document.querySelector('[role=menu]')`, 'the Export all menu');
  await save(win, 'states/home-export-all.png', WINDOW_SIZE);
  await evaluate(win, clickOutside);

  // Changing the dictation shortcut: the button waits for the new keys.
  await openPage(win, 'General', pages[3].ready);
  await evaluate(win, `document.querySelector('[aria-label="Change transcribe shortcut"]').click()`);
  await waitFor(win, mainText('/press new keys/i'), 'the shortcut capture');
  await save(win, 'states/settings-shortcut-capture.png', WINDOW_SIZE);
  await evaluate(win, `window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);

  // Before the dropped file, so Home shows the same notes as home.png. The
  // panels are opened again afterwards: their state lives in the page's storage.
  await openPage(win, 'Home', pages[0].ready);
  await evaluate(win, 'document.activeElement?.blur()');
  try {
    for (const label of ['Collapse sidebar', 'Hide statistics']) {
      if (!(await evaluate(win, clickLabeled(label)))) throw new Error(`No button "${label}"`);
    }
    await waitFor(
      win,
      `!document.querySelector('aside[aria-label="Statistics"]') && !!document.querySelector('nav button[aria-label="Expand sidebar"]')`,
      'the collapsed panels'
    );
    await evaluate(win, 'document.activeElement?.blur()');
    await save(win, 'states/panels-collapsed.png', WINDOW_SIZE);
  } finally {
    for (const label of ['Expand sidebar', 'Show statistics']) await evaluate(win, clickLabeled(label));
  }

  // A dropped file while it is transcribed, and once it is a note.
  await openPage(win, 'Transcript', pages[2].ready);
  await evaluate(win, dropAudioFile);
  await waitFor(win, mainText('/reading|decoding|transcribing/i'), 'the file progress');
  await save(win, 'states/transcript-progress.png', WINDOW_SIZE);
  await waitFor(win, mainText('/done/i'), 'the transcribed file');
  await save(win, 'states/transcript-done.png', WINDOW_SIZE);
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
    { name: 'pill/recording.png', view: buildPillView({ state: 'recording', elapsedMs: 7000, language: 'en', levels }) },
    { name: 'pill/transcribing.png', view: buildPillView({ state: 'transcribing', language: 'en' }) },
  ]);

  compressScreenshots();
}

/** Lossless, so the pictures look the same; a capture without oxipng only weighs more. */
function compressScreenshots() {
  try {
    execFileSync('oxipng', ['--version'], { stdio: 'ignore' });
  } catch {
    console.warn('oxipng is not installed, so the screenshots are not compressed: brew install oxipng');
    return;
  }
  execFileSync('oxipng', ['--opt', '4', '--strip', 'safe', '--recursive', outputDir], { stdio: 'ignore' });
  console.log(`Compressed the screenshots in ${outputDir}`);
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
