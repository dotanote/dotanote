'use strict';

const {
  DEFAULT_PILL_POSITION,
  PILL_POSITIONS,
  buildBarHeights,
  buildPillView,
  buildPillWindowOptions,
  computePillBounds,
  isPillPosition,
} = require('./recording-pill.cjs');

/** Main -> chooser page: where to draw the samples. */
const CHOOSER_LAYOUT_CHANNEL = 'dotanote:chooser-layout';

/** Chooser page -> main: a sample was clicked. */
const CHOOSER_CHOOSE_CHANNEL = 'dotanote:chooser-choose';

/** Chooser page -> main: the click landed outside every sample. */
const CHOOSER_CANCEL_CHANNEL = 'dotanote:chooser-cancel';

/** A frozen moment of a recording, so a sample reads as the pill itself and not as a label. */
const CHOOSER_SAMPLE_ELAPSED_MS = 3000;
const CHOOSER_SAMPLE_LEVELS = Object.freeze([0.2, 0.45, 0.8, 0.55, 1, 0.7, 0.4, 0.6, 0.25]);

function buildChooserSample(language) {
  const { language: chip, timer, hint } = buildPillView({
    state: 'recording',
    elapsedMs: CHOOSER_SAMPLE_ELAPSED_MS,
    language,
  });
  return { language: chip, timer, bars: buildBarHeights([...CHOOSER_SAMPLE_LEVELS]), hint };
}

/**
 * The overlay covers the screen and cannot take the keyboard, so something has
 * to end it if the user walks away from it.
 */
const CHOOSER_TIMEOUT_MS = 20000;

/** Where each sample goes, relative to the chooser window, which covers the work area. */
function buildChooserLayout(workArea, current, language = 'auto') {
  return {
    sample: buildChooserSample(language),
    current: isPillPosition(current) ? current : DEFAULT_PILL_POSITION,
    slots: PILL_POSITIONS.map((position) => {
      const bounds = computePillBounds(workArea, position);
      return {
        position,
        x: bounds.x - workArea.x,
        y: bounds.y - workArea.y,
        width: bounds.width,
        height: bounds.height,
      };
    }),
  };
}

/** The choice message of the chooser page; anything but `{ position }` with a known position is dropped. */
function parseChooserChoice(payload) {
  if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) {
    return { ok: false };
  }
  const keys = Object.keys(payload);
  if (keys.length !== 1 || keys[0] !== 'position' || !isPillPosition(payload.position)) {
    return { ok: false };
  }
  return { ok: true, position: payload.position };
}

/**
 * The same window as the pill, so it has the same guarantee of never becoming
 * the key window. The size is replaced with the work area before it is shown.
 */
function buildChooserWindowOptions({ platform, preload }) {
  return buildPillWindowOptions({ platform, preload });
}

/**
 * The chooser window. Unlike the pill it takes mouse events from the start,
 * and it is created per use and destroyed when the choice is over.
 */
function createChooserWindow({ BrowserWindow, platform, preload, page }) {
  const window = new BrowserWindow(buildChooserWindowOptions({ platform, preload }));

  window.setAlwaysOnTop(true, 'screen-saver');
  window.setVisibleOnAllWorkspaces(true, {
    visibleOnFullScreen: true,
    skipTransformProcessType: true,
  });

  let loaded = false;
  let latest = null;
  window.webContents.once('did-finish-load', () => {
    loaded = true;
    if (latest !== null) window.webContents.send(CHOOSER_LAYOUT_CHANNEL, latest);
  });
  void window.loadFile(page);

  return {
    send(layout) {
      if (loaded) window.webContents.send(CHOOSER_LAYOUT_CHANNEL, layout);
      else latest = layout;
    },
    setBounds: (bounds) => window.setBounds(bounds),
    showInactive: () => window.showInactive(),
    owns: (sender) => sender !== null && sender !== undefined && sender === window.webContents,
    destroy: () => window.destroy(),
    isDestroyed: () => window.isDestroyed(),
  };
}

/**
 * Lets the user pick where the pill appears.
 *
 * `registerEscape` returns the function that releases the key again. It is
 * only used while nothing is recording, because a recording already owns
 * Escape (it cancels the recording) and the chooser then closes with it.
 */
function createPillChooser({
  createWindow,
  getWorkArea,
  getPosition,
  getLanguage = () => 'auto',
  getDictationState,
  onChoose,
  registerEscape = () => () => undefined,
  timeoutMs = CHOOSER_TIMEOUT_MS,
}) {
  let window = null;
  let openedIn = null;
  let timer = null;
  let releaseEscape = null;

  function isOpen() {
    if (window !== null && window.isDestroyed()) release();
    return window !== null;
  }

  function release() {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    releaseEscape?.();
    releaseEscape = null;
    window = null;
    openedIn = null;
  }

  function close() {
    const closing = window;
    release();
    if (closing !== null && !closing.isDestroyed()) closing.destroy();
  }

  /** The window that sent a message, if it is the one on screen. */
  function isOwnSender(sender) {
    return isOpen() && window.owns(sender);
  }

  return {
    isOpen,

    open() {
      if (isOpen()) return false;

      const workArea = getWorkArea();
      window = createWindow();
      openedIn = getDictationState();
      window.setBounds(workArea);
      window.send(buildChooserLayout(workArea, getPosition(), getLanguage()));
      window.showInactive();

      timer = setTimeout(close, timeoutMs);
      if (openedIn !== 'recording') releaseEscape = registerEscape(close);
      return true;
    },

    handleChoose(sender, payload) {
      if (!isOwnSender(sender)) return;
      const parsed = parseChooserChoice(payload);
      if (!parsed.ok) return;

      close();
      onChoose(parsed.position);
    },

    handleCancel(sender, ...extra) {
      if (extra.length > 0 || !isOwnSender(sender)) return;
      close();
    },

    /** A change of the dictation state means Esc or the shortcut ran, so the chooser's reason is gone. */
    syncDictation(state) {
      if (isOpen() && state !== openedIn) close();
    },

    destroy: close,
  };
}

module.exports = {
  CHOOSER_CANCEL_CHANNEL,
  CHOOSER_CHOOSE_CHANNEL,
  CHOOSER_LAYOUT_CHANNEL,
  CHOOSER_TIMEOUT_MS,
  buildChooserLayout,
  buildChooserWindowOptions,
  createChooserWindow,
  createPillChooser,
  parseChooserChoice,
};
