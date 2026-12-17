'use strict';

/** Main -> overlay only; the overlay page never sends anything back. */
const PILL_CHANNEL = 'dotanote:pill-state';

const PILL_SIZE = Object.freeze({ width: 240, height: 44 });

/** Distance between the pill and the bottom of the work area, which already excludes the Dock. */
const PILL_BOTTOM_MARGIN = 64;

/** Long enough for the page's fade-out to finish before the window is hidden. */
const PILL_FADE_MS = 180;

const CLOCK_TICK_MS = 1000;

const HIDDEN_VIEW = Object.freeze({ visible: false, state: 'idle', label: '', timer: '', hint: '' });

function formatElapsed(milliseconds) {
  const totalSeconds = Math.max(0, Math.floor(milliseconds / 1000));
  const seconds = String(totalSeconds % 60).padStart(2, '0');
  return `${Math.floor(totalSeconds / 60)}:${seconds}`;
}

/** What the overlay page draws for a dictation state. */
function buildPillView({ state, elapsedMs = 0 }) {
  if (state === 'recording') {
    return {
      visible: true,
      state: 'recording',
      label: 'Recording',
      timer: formatElapsed(elapsedMs),
      hint: 'Esc to cancel',
    };
  }

  if (state === 'transcribing') {
    return { visible: true, state: 'transcribing', label: 'Transcribing…', timer: '', hint: '' };
  }

  return { ...HIDDEN_VIEW };
}

function computePillBounds(workArea) {
  const { width, height } = PILL_SIZE;
  return {
    x: workArea.x + Math.round((workArea.width - width) / 2),
    y: workArea.y + workArea.height - height - PILL_BOTTOM_MARGIN,
    width,
    height,
  };
}

/**
 * The pill must never become the key window: a paste would land in it instead
 * of the app the user is dictating into.
 */
function buildPillWindowOptions({ platform, preload }) {
  const options = {
    ...PILL_SIZE,
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    focusable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    webPreferences: {
      preload,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      nodeIntegrationInWorker: false,
      webSecurity: true,
      spellcheck: false,
      // The clock must keep moving while the window is covered.
      backgroundThrottling: false,
    },
  };

  // A non-activating panel keeps the app from taking over the menu bar and
  // lets the pill sit above full-screen apps.
  if (platform === 'darwin') options.type = 'panel';

  return options;
}

/**
 * The overlay window with the behaviour that cannot live in the options.
 *
 * Views sent before the page has loaded would be lost, so only the latest one
 * is held and delivered when the page is ready.
 */
function createPillWindow({ BrowserWindow, platform, preload, page }) {
  const window = new BrowserWindow(buildPillWindowOptions({ platform, preload }));

  window.setAlwaysOnTop(true, 'screen-saver');
  // Without skipTransformProcessType macOS would drop the Dock icon of the app.
  window.setVisibleOnAllWorkspaces(true, {
    visibleOnFullScreen: true,
    skipTransformProcessType: true,
  });
  window.setIgnoreMouseEvents(true);

  let loaded = false;
  let latest = null;
  window.webContents.once('did-finish-load', () => {
    loaded = true;
    if (latest !== null) window.webContents.send(PILL_CHANNEL, latest);
  });
  void window.loadFile(page);

  return {
    send(view) {
      if (loaded) window.webContents.send(PILL_CHANNEL, view);
      else latest = view;
    },
    setBounds: (bounds) => window.setBounds(bounds),
    showInactive: () => window.showInactive(),
    hide: () => window.hide(),
    destroy: () => window.destroy(),
    isDestroyed: () => window.isDestroyed(),
  };
}

/**
 * Keeps the pill in step with the dictation state.
 *
 * The window is created on the first recording, reused afterwards, and never
 * made at all while the setting is off.
 */
function createRecordingPill({ createWindow, getWorkArea, isEnabled }) {
  let window = null;
  let disposed = false;
  let shown = false;
  let startedAt = 0;
  let clock = null;
  let hideTimer = null;

  function stopClock() {
    if (clock !== null) clearInterval(clock);
    clock = null;
  }

  function cancelHide() {
    if (hideTimer !== null) clearTimeout(hideTimer);
    hideTimer = null;
  }

  function liveWindow() {
    if (window !== null && window.isDestroyed()) {
      window = null;
      shown = false;
    }
    return window;
  }

  function show(view) {
    cancelHide();
    if (liveWindow() === null) window = createWindow();

    if (!shown) {
      window.setBounds(computePillBounds(getWorkArea()));
    }
    window.send(view);
    if (!shown) {
      window.showInactive();
      shown = true;
    }
  }

  function hideNow() {
    cancelHide();
    stopClock();
    if (liveWindow() !== null && shown) window.hide();
    shown = false;
  }

  function fadeOut() {
    stopClock();
    if (liveWindow() === null || !shown || hideTimer !== null) return;

    window.send(buildPillView({ state: 'idle' }));
    hideTimer = setTimeout(hideNow, PILL_FADE_MS);
  }

  function startRecording() {
    if (clock !== null) return;

    startedAt = Date.now();
    show(buildPillView({ state: 'recording', elapsedMs: 0 }));
    clock = setInterval(() => {
      window?.send(buildPillView({ state: 'recording', elapsedMs: Date.now() - startedAt }));
    }, CLOCK_TICK_MS);
  }

  return {
    sync(state) {
      if (disposed) return;

      if (!isEnabled()) {
        hideNow();
        return;
      }

      if (state === 'recording') {
        startRecording();
      } else if (state === 'transcribing') {
        stopClock();
        show(buildPillView({ state }));
      } else {
        fadeOut();
      }
    },

    hasWindow: () => liveWindow() !== null,

    destroy() {
      disposed = true;
      cancelHide();
      stopClock();
      if (liveWindow() !== null) window.destroy();
      window = null;
      shown = false;
    },
  };
}

module.exports = {
  PILL_BOTTOM_MARGIN,
  PILL_CHANNEL,
  PILL_FADE_MS,
  PILL_SIZE,
  buildPillView,
  buildPillWindowOptions,
  computePillBounds,
  createPillWindow,
  createRecordingPill,
  formatElapsed,
};
