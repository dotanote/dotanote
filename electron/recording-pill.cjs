'use strict';

/** Main -> overlay: what to draw. */
const PILL_CHANNEL = 'dotanote:pill-state';

/** Overlay -> main: the pointer entered or left the pill, so it can take or release the mouse. */
const PILL_POINTER_CHANNEL = 'dotanote:pill-pointer';

/** Overlay -> main: the pill was held down long enough to move it. */
const PILL_LONG_PRESS_CHANNEL = 'dotanote:pill-long-press';

/** Overlay -> main: the pill is being dragged; carries the offset from where the press began. */
const PILL_DRAG_CHANNEL = 'dotanote:pill-drag';

const PILL_POSITIONS = Object.freeze([
  'bottom-left',
  'bottom-center',
  'bottom-right',
  'top-left',
  'top-center',
  'top-right',
]);

const DEFAULT_PILL_POSITION = 'bottom-center';

/** The size of the recording capsule of the app, so the floating pill reads as the same control. */
const PILL_SIZE = Object.freeze({ width: 224, height: 32 });

/** Distance between the pill and the bottom of the work area, which already excludes the Dock. */
const PILL_BOTTOM_MARGIN = 64;

/** The work area already starts below the menu bar, so this only keeps the pill off the edge. */
const PILL_TOP_MARGIN = 16;

const PILL_SIDE_MARGIN = 24;

/** Long enough for the page's fade-out to finish before the window is hidden. */
const PILL_FADE_MS = 180;

const CLOCK_TICK_MS = 1000;

/** How long the pill stays on screen when it is only shown to preview a position. */
const PILL_PREVIEW_MS = 1500;

/** The same nine bars as the recording capsule of the app. */
const PILL_BAR_COUNT = 9;
const PILL_BAR_MIN_PX = 3;
const PILL_BAR_MAX_PX = 14;

/** Levels arrive from the renderer at about 15 a second; faster ones are noise. */
const PILL_LEVEL_MIN_INTERVAL_MS = 50;

/** Offsets beyond any screen are a broken or hostile page. */
const PILL_DRAG_LIMIT_PX = 20000;

const PILL_LANGUAGE_CHIP_LENGTH = 4;

/** Mirrors the overlay page, which cannot import this file. */
const PILL_DRAG_THRESHOLD_PX = 4;

const HIDDEN_VIEW = Object.freeze({
  visible: false,
  state: 'idle',
  label: '',
  language: '',
  timer: '',
  bars: Object.freeze([]),
  hint: '',
});

function formatElapsed(milliseconds) {
  const totalSeconds = Math.max(0, Math.floor(milliseconds / 1000));
  const seconds = String(totalSeconds % 60).padStart(2, '0');
  return `${Math.floor(totalSeconds / 60)}:${seconds}`;
}

/** The text of the language chip: AUTO or the language code in capitals. */
function formatLanguageChip(language) {
  if (typeof language !== 'string' || language === '' || language === 'auto') return 'AUTO';
  return language.toUpperCase().slice(0, PILL_LANGUAGE_CHIP_LENGTH);
}

/** Bar heights in pixels, oldest level on the left and the newest on the right. */
function buildBarHeights(levels) {
  const recent = levels.slice(-PILL_BAR_COUNT);
  const padding = PILL_BAR_COUNT - recent.length;
  const range = PILL_BAR_MAX_PX - PILL_BAR_MIN_PX;

  return Array.from({ length: PILL_BAR_COUNT }, (_, index) => {
    const level = index < padding ? 0 : recent[index - padding];
    const clamped = Number.isFinite(level) ? Math.min(1, Math.max(0, level)) : 0;
    return Math.round(PILL_BAR_MIN_PX + clamped * range);
  });
}

/** What the overlay page draws for a dictation state. */
function buildPillView({ state, elapsedMs = 0, language = 'auto', levels = [] }) {
  if (state === 'recording') {
    return {
      visible: true,
      state: 'recording',
      label: '',
      language: formatLanguageChip(language),
      timer: formatElapsed(elapsedMs),
      bars: buildBarHeights(levels),
      hint: 'Esc',
    };
  }

  if (state === 'transcribing') {
    return {
      visible: true,
      state: 'transcribing',
      label: 'Transcribing…',
      language: formatLanguageChip(language),
      timer: '',
      bars: [],
      hint: '',
    };
  }

  return { ...HIDDEN_VIEW, bars: [] };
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

/** One input level of the renderer: a number from 0 to 1 and nothing else. */
function parsePillLevel(value) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1) {
    return { ok: false };
  }
  return { ok: true, level: value };
}

function isOffset(value) {
  return typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= PILL_DRAG_LIMIT_PX;
}

/**
 * The drag message of the overlay page: `{ phase: 'start' }`, or a `move` or
 * `end` with the offset in pixels from where the press began.
 */
function parsePillDrag(payload) {
  if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) {
    return { ok: false };
  }

  const keys = Object.keys(payload).sort().join(',');
  if (payload.phase === 'start' && keys === 'phase') {
    return { ok: true, phase: 'start' };
  }
  if (
    (payload.phase === 'move' || payload.phase === 'end') &&
    keys === 'dx,dy,phase' &&
    isOffset(payload.dx) &&
    isOffset(payload.dy)
  ) {
    return { ok: true, phase: payload.phase, dx: payload.dx, dy: payload.dy };
  }
  return { ok: false };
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

/** The position whose pill is closest to a point, for snapping a dragged pill. */
function nearestPillPosition(workArea, point) {
  let nearest = DEFAULT_PILL_POSITION;
  let shortest = Infinity;

  for (const position of PILL_POSITIONS) {
    const bounds = computePillBounds(workArea, position);
    const distance = Math.hypot(
      point.x - (bounds.x + bounds.width / 2),
      point.y - (bounds.y + bounds.height / 2)
    );
    if (distance < shortest) {
      shortest = distance;
      nearest = position;
    }
  }

  return nearest;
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
  getLanguage = () => 'auto',
  getWorkAreaAt = () => getWorkArea(),
  onLongPress = () => undefined,
  onMoved = () => undefined,
}) {
  let window = null;
  let disposed = false;
  let shown = false;
  let activeState = 'idle';
  let startedAt = 0;
  let clock = null;
  let hideTimer = null;
  let previewTimer = null;
  let levels = [];
  let lastLevelAt = null;
  let bounds = null;
  let drag = null;

  function stopClock() {
    if (clock !== null) clearInterval(clock);
    clock = null;
  }

  function cancelHide() {
    if (hideTimer !== null) clearTimeout(hideTimer);
    hideTimer = null;
  }

  function cancelPreview() {
    if (previewTimer !== null) clearTimeout(previewTimer);
    previewTimer = null;
  }

  function liveWindow() {
    if (window !== null && window.isDestroyed()) {
      window = null;
      shown = false;
      drag = null;
    }
    return window;
  }

  function recordingView() {
    return buildPillView({
      state: 'recording',
      elapsedMs: Date.now() - startedAt,
      language: getLanguage(),
      levels,
    });
  }

  function place() {
    bounds = computePillBounds(getWorkArea(), getPosition());
    window.setBounds(bounds);
  }

  function show(view) {
    cancelHide();
    if (liveWindow() === null) window = createWindow();

    if (!shown) place();
    window.send(view);
    if (!shown) {
      window.showInactive();
      shown = true;
    }
  }

  function hideNow() {
    cancelHide();
    cancelPreview();
    stopClock();
    drag = null;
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
    levels = [];
    lastLevelAt = null;
    show(recordingView());
    clock = setInterval(() => {
      window?.send(recordingView());
    }, CLOCK_TICK_MS);
  }

  function reposition() {
    if (disposed || liveWindow() === null || !shown || drag !== null) return;
    place();
  }

  function handleDragEnd(target, dx, dy) {
    const centre = {
      x: drag.origin.x + dx + drag.origin.width / 2,
      y: drag.origin.y + dy + drag.origin.height / 2,
    };
    drag = null;

    const workArea = getWorkAreaAt(centre);
    const position = nearestPillPosition(workArea, centre);
    bounds = computePillBounds(workArea, position);
    // The pill snaps from under the pointer; the page asks for the mouse again when it is over it.
    target.setPointerInside(false);
    target.setBounds(bounds);
    onMoved(position);
  }

  return {
    sync(state) {
      if (disposed) return;

      if (!isEnabled()) {
        activeState = 'idle';
        hideNow();
        return;
      }

      if (state === 'recording' || state === 'transcribing') {
        cancelPreview();
        activeState = state;
        if (state === 'recording') {
          startRecording();
        } else {
          stopClock();
          show(buildPillView({ state, language: getLanguage() }));
        }
        return;
      }

      activeState = 'idle';
      // A position preview is not a recording: the state reports that keep
      // arriving while idle must not cut it short.
      if (previewTimer === null) fadeOut();
    },

    /** Moves a visible pill after the position changed; a hidden one is placed when it shows. */
    reposition,

    /**
     * Shows the pill at the chosen position for a moment so the user sees
     * where it will appear. A pill already there for a recording only moves.
     */
    preview() {
      if (disposed || !isEnabled()) return;

      if (activeState !== 'idle') {
        reposition();
        return;
      }

      cancelHide();
      cancelPreview();
      if (liveWindow() !== null && shown && drag === null) place();
      show(
        buildPillView({ state: 'recording', elapsedMs: 0, language: getLanguage(), levels: [] })
      );
      previewTimer = setTimeout(() => {
        previewTimer = null;
        if (activeState === 'idle') fadeOut();
      }, PILL_PREVIEW_MS);
    },

    /** The input level of the microphone, from 0 to 1, as reported by the window. */
    setLevel(value) {
      const parsed = parsePillLevel(value);
      if (disposed || !parsed.ok || activeState !== 'recording' || liveWindow() === null || !shown) {
        return;
      }

      const now = Date.now();
      if (lastLevelAt !== null && now - lastLevelAt < PILL_LEVEL_MIN_INTERVAL_MS) return;

      lastLevelAt = now;
      levels = [...levels, parsed.level].slice(-PILL_BAR_COUNT);
      window.send(recordingView());
    },

    /**
     * Follows a drag of the pill page. The window is moved from here with
     * checked offsets: the page cannot move it, and a native drag region would
     * make macOS activate the app.
     */
    handleDrag(sender, payload) {
      const target = visibleWindowFor(sender);
      const parsed = parsePillDrag(payload);
      if (target === null || !parsed.ok) return;

      if (parsed.phase === 'start') {
        if (bounds !== null) drag = { origin: bounds };
        return;
      }
      if (drag === null) return;

      if (parsed.phase === 'move') {
        target.setBounds({
          ...drag.origin,
          x: Math.round(drag.origin.x + parsed.dx),
          y: Math.round(drag.origin.y + parsed.dy),
        });
        return;
      }

      handleDragEnd(target, parsed.dx, parsed.dy);
    },

    handlePointer(sender, payload) {
      const target = visibleWindowFor(sender);
      const parsed = parsePillPointer(payload);
      // A fast drag can leave the pill; the window must keep the mouse until the button is up.
      if (target === null || !parsed.ok || drag !== null) return;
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
      cancelPreview();
      stopClock();
      if (liveWindow() !== null) window.destroy();
      window = null;
      shown = false;
      drag = null;
    },
  };
}

module.exports = {
  DEFAULT_PILL_POSITION,
  PILL_BOTTOM_MARGIN,
  PILL_BAR_COUNT,
  PILL_BAR_MAX_PX,
  PILL_BAR_MIN_PX,
  PILL_CHANNEL,
  PILL_DRAG_CHANNEL,
  PILL_DRAG_THRESHOLD_PX,
  PILL_FADE_MS,
  PILL_LEVEL_MIN_INTERVAL_MS,
  PILL_LONG_PRESS_CHANNEL,
  PILL_POINTER_CHANNEL,
  PILL_PREVIEW_MS,
  PILL_POSITIONS,
  PILL_SIDE_MARGIN,
  PILL_SIZE,
  PILL_TOP_MARGIN,
  buildBarHeights,
  buildPillView,
  buildPillWindowOptions,
  computePillBounds,
  createPillWindow,
  createRecordingPill,
  formatElapsed,
  formatLanguageChip,
  isPillPosition,
  nearestPillPosition,
  parsePillDrag,
  parsePillLevel,
  parsePillPointer,
};
