'use strict';

/** Main -> overlay: what to draw. */
const PILL_CHANNEL = 'dotanote:pill-state';

/** Overlay -> main: the pointer entered or left the pill, so it can take or release the mouse. */
const PILL_POINTER_CHANNEL = 'dotanote:pill-pointer';

/** Overlay -> main: the pill was held down long enough to move it. */
const PILL_LONG_PRESS_CHANNEL = 'dotanote:pill-long-press';

const PILL_POSITIONS = Object.freeze([
  'bottom-left',
  'bottom-center',
  'bottom-right',
  'top-left',
  'top-center',
  'top-right',
]);

const DEFAULT_PILL_POSITION = 'bottom-center';

const PILL_SIZE = Object.freeze({ width: 240, height: 44 });

/** Distance between the pill and the bottom of the work area, which already excludes the Dock. */
const PILL_BOTTOM_MARGIN = 64;

/** The work area already starts below the menu bar, so this only keeps the pill off the edge. */
const PILL_TOP_MARGIN = 16;

const PILL_SIDE_MARGIN = 24;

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

function isPillPosition(value) {
  return PILL_POSITIONS.includes(value);
}

/** The pointer message of the overlay page; anything but `{ inside: boolean }` is dropped. */
function parsePillPointer(payload) {
  if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) {
    return { ok: false };
  }
  const keys = Object.keys(payload);
  if (keys.length !== 1 || keys[0] !== 'inside' || typeof payload.inside !== 'boolean') {
    return { ok: false };
  }
  return { ok: true, inside: payload.inside };
}

function computePillBounds(workArea, position = DEFAULT_PILL_POSITION) {
  const { width, height } = PILL_SIZE;
  const [vertical, horizontal] = (isPillPosition(position) ? position : DEFAULT_PILL_POSITION).split('-');

  let x = workArea.x + Math.round((workArea.width - width) / 2);
  if (horizontal === 'left') x = workArea.x + PILL_SIDE_MARGIN;
  if (horizontal === 'right') x = workArea.x + workArea.width - width - PILL_SIDE_MARGIN;

  const y =
    vertical === 'top'
      ? workArea.y + PILL_TOP_MARGIN
      : workArea.y + workArea.height - height - PILL_BOTTOM_MARGIN;

  return { x, y, width, height };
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
    // A window that can never be key would otherwise swallow the first click.
    acceptFirstMouse: true,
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
 * Click-through, but still forwarding mouse moves so the page learns when the
 * pointer reaches the pill and can ask to take the mouse.
 */
function setClickThrough(window) {
  window.setIgnoreMouseEvents(true, { forward: true });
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
  setClickThrough(window);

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
    setPointerInside(inside) {
      if (inside) window.setIgnoreMouseEvents(false);
      else setClickThrough(window);
    },
    owns: (sender) => sender !== null && sender === window.webContents,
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
function createRecordingPill({
  createWindow,
  getWorkArea,
  isEnabled,
  getPosition = () => DEFAULT_PILL_POSITION,
  onLongPress = () => undefined,
}) {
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
      window.setBounds(computePillBounds(getWorkArea(), getPosition()));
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
    if (liveWindow() !== null && shown) {
      // A hidden window that kept the mouse would block the app below it.
      window.setPointerInside(false);
      window.hide();
    }
    shown = false;
  }

  /** The pill the user can see, for messages that only make sense then. */
  function visibleWindowFor(sender) {
    if (liveWindow() === null || !shown || !window.owns(sender)) return null;
    return window;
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

    /** Moves a visible pill after the position changed; a hidden one is placed when it shows. */
    reposition() {
      if (disposed || liveWindow() === null || !shown) return;
      window.setBounds(computePillBounds(getWorkArea(), getPosition()));
    },

    handlePointer(sender, payload) {
      const target = visibleWindowFor(sender);
      const parsed = parsePillPointer(payload);
      if (target === null || !parsed.ok) return;
      target.setPointerInside(parsed.inside);
    },

    handleLongPress(sender, ...extra) {
      if (extra.length > 0 || visibleWindowFor(sender) === null) return;
      onLongPress();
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
  DEFAULT_PILL_POSITION,
  PILL_BOTTOM_MARGIN,
  PILL_CHANNEL,
  PILL_FADE_MS,
  PILL_LONG_PRESS_CHANNEL,
  PILL_POINTER_CHANNEL,
  PILL_POSITIONS,
  PILL_SIDE_MARGIN,
  PILL_SIZE,
  PILL_TOP_MARGIN,
  buildPillView,
  buildPillWindowOptions,
  computePillBounds,
  createPillWindow,
  createRecordingPill,
  formatElapsed,
  isPillPosition,
  parsePillPointer,
};
