import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';

const require = createRequire(import.meta.url);

interface PillView {
  visible: boolean;
  state: 'idle' | 'recording' | 'transcribing';
  label: string;
  language: string;
  timer: string;
  bars: number[];
  hint: string;
}

interface Bounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

type PillPosition =
  | 'bottom-left'
  | 'bottom-center'
  | 'bottom-right'
  | 'top-left'
  | 'top-center'
  | 'top-right';

interface PillWindow {
  send(view: PillView): void;
  setBounds(bounds: Bounds): void;
  showInactive(): void;
  hide(): void;
  setPointerInside(inside: boolean): void;
  owns(sender: unknown): boolean;
  destroy(): void;
  isDestroyed(): boolean;
}

interface PillModule {
  PILL_CHANNEL: string;
  PILL_SIZE: { width: number; height: number };
  PILL_BOTTOM_MARGIN: number;
  PILL_TOP_MARGIN: number;
  PILL_SIDE_MARGIN: number;
  PILL_FADE_MS: number;
  PILL_POINTER_CHANNEL: string;
  PILL_LONG_PRESS_CHANNEL: string;
  PILL_DRAG_CHANNEL: string;
  PILL_PREVIEW_MS: number;
  PILL_BAR_COUNT: number;
  PILL_BAR_MIN_PX: number;
  PILL_BAR_MAX_PX: number;
  PILL_LEVEL_MIN_INTERVAL_MS: number;
  PILL_DRAG_THRESHOLD_PX: number;
  PILL_POSITIONS: PillPosition[];
  DEFAULT_PILL_POSITION: PillPosition;
  isPillPosition(value: unknown): boolean;
  parsePillPointer(payload: unknown): { ok: true; inside: boolean } | { ok: false };

  parsePillDrag(
    payload: unknown
  ): { ok: true; phase: 'start' } | { ok: true; phase: 'move' | 'end'; dx: number; dy: number } | { ok: false };
  parsePillLevel(value: unknown): { ok: true; level: number } | { ok: false };
  formatLanguageChip(language: unknown): string;
  buildBarHeights(levels: number[]): number[];
  nearestPillPosition(workArea: Bounds, point: { x: number; y: number }): PillPosition;

  formatElapsed(milliseconds: number): string;
  buildPillView(input: {
    state: string;
    elapsedMs?: number;
    language?: string;
    levels?: number[];
  }): PillView;
  computePillBounds(workArea: Bounds, position?: string): Bounds;
  buildPillWindowOptions(input: { platform: string; preload: string }): Record<string, unknown>;
  createPillWindow(input: {
    BrowserWindow: new (options: Record<string, unknown>) => FakeBrowserWindow;
    platform: string;
    preload: string;
    page: string;
  }): PillWindow;
  createRecordingPill(input: {
    createWindow: () => PillWindow;
    getWorkArea: () => Bounds;
    isEnabled: () => boolean;
    getPosition?: () => string;
    getLanguage?: () => string;
    getWorkAreaAt?: (point: { x: number; y: number }) => Bounds;
    onLongPress?: () => void;
    onMoved?: (position: PillPosition) => void;
  }): {
    sync(state: string): void;
    reposition(): void;
    preview(): void;
    setLevel(value: unknown): void;
    handleDrag(sender: unknown, payload: unknown): void;
    handlePointer(sender: unknown, payload: unknown): void;
    handleLongPress(sender: unknown, ...extra: unknown[]): void;
    destroy(): void;
    hasWindow(): boolean;
  };
}

const pill = require('../../electron/recording-pill.cjs') as PillModule;

function filled(count: number, value: number): number[] {
  return Array.from({ length: count }, () => value);
}

describe('formatElapsed', () => {
  it.each([
    [0, '0:00'],
    [999, '0:00'],
    [1000, '0:01'],
    [59_000, '0:59'],
    [60_000, '1:00'],
    [65_400, '1:05'],
    [600_000, '10:00'],
    [-5, '0:00'],
  ])('shows %i ms as %s', (milliseconds, text) => {
    expect(pill.formatElapsed(milliseconds)).toBe(text);
  });
});

describe('formatLanguageChip', () => {
  it.each([
    ['auto', 'AUTO'],
    ['es', 'ES'],
    ['en', 'EN'],
    ['yue', 'YUE'],
    ['', 'AUTO'],
    [undefined, 'AUTO'],
    [null, 'AUTO'],
    [42, 'AUTO'],
    ['spanish-castilian', 'SPAN'],
  ])('shows %j as %s', (language, chip) => {
    expect(pill.formatLanguageChip(language)).toBe(chip);
  });
});

describe('buildBarHeights', () => {
  it('has the same number of bars as the capsule of the app', () => {
    expect(pill.PILL_BAR_COUNT).toBe(9);
    expect(pill.buildBarHeights([])).toHaveLength(9);
  });

  it('keeps every bar at its smallest height when there is no level', () => {
    expect(pill.buildBarHeights([])).toEqual(filled(9, pill.PILL_BAR_MIN_PX));
    expect(pill.buildBarHeights(filled(9, 0))).toEqual(filled(9, pill.PILL_BAR_MIN_PX));
  });

  it('draws a full level at the largest height', () => {
    expect(pill.buildBarHeights(filled(9, 1))).toEqual(filled(9, pill.PILL_BAR_MAX_PX));
  });

  it('puts the newest level on the right and scales the others between the limits', () => {
    const bars = pill.buildBarHeights([0.5]);

    expect(bars.slice(0, 8)).toEqual(filled(8, pill.PILL_BAR_MIN_PX));
    expect(bars[8]).toBe(Math.round(pill.PILL_BAR_MIN_PX + 0.5 * (pill.PILL_BAR_MAX_PX - pill.PILL_BAR_MIN_PX)));
  });

  it('shows only the latest nine levels, oldest on the left', () => {
    const levels = [1, 1, 0, 0.25, 0.5, 0.75, 1, 0.5, 0.25, 0];
    const bars = pill.buildBarHeights(levels);

    expect(bars).toEqual(pill.buildBarHeights(levels.slice(-9)));
    // The first of the ten levels is gone: the oldest one kept is the second 1.
    expect(bars[0]).toBe(pill.PILL_BAR_MAX_PX);
    expect(bars[1]).toBe(pill.PILL_BAR_MIN_PX);
    expect(bars[5]).toBe(pill.PILL_BAR_MAX_PX);
    expect(bars[8]).toBe(pill.PILL_BAR_MIN_PX);
  });

  it('never leaves the limits and returns whole pixels', () => {
    const bars = pill.buildBarHeights([-3, 7, 0.333, Number.NaN, 0.777]);

    for (const height of bars) {
      expect(Number.isInteger(height)).toBe(true);
      expect(height).toBeGreaterThanOrEqual(pill.PILL_BAR_MIN_PX);
      expect(height).toBeLessThanOrEqual(pill.PILL_BAR_MAX_PX);
    }
  });
});

describe('buildPillView', () => {
  const idleBars = filled(9, 3);

  it('shows the language, the elapsed time, the level bars and the Esc hint while recording', () => {
    expect(
      pill.buildPillView({ state: 'recording', elapsedMs: 7000, language: 'es', levels: [1] })
    ).toEqual({
      visible: true,
      state: 'recording',
      label: '',
      language: 'ES',
      timer: '0:07',
      bars: [...idleBars.slice(0, 8), pill.PILL_BAR_MAX_PX],
      hint: 'Esc',
    });
  });

  it('shows AUTO and quiet bars when no language and no level are known', () => {
    const view = pill.buildPillView({ state: 'recording', elapsedMs: 0 });

    expect(view.language).toBe('AUTO');
    expect(view.bars).toEqual(idleBars);
  });

  it('shows the language and the transcribing label, without timer, bars or hint, while transcribing', () => {
    expect(
      pill.buildPillView({ state: 'transcribing', elapsedMs: 7000, language: 'en', levels: [1] })
    ).toEqual({
      visible: true,
      state: 'transcribing',
      label: 'Transcribing…',
      language: 'EN',
      timer: '',
      bars: [],
      hint: '',
    });
  });

  it.each(['idle', 'loading', 'nonsense'])('hides for %s', (state) => {
    expect(pill.buildPillView({ state, language: 'es', levels: [1] })).toEqual({
      visible: false,
      state: 'idle',
      label: '',
      language: '',
      timer: '',
      bars: [],
      hint: '',
    });
  });
});

describe('parsePillLevel', () => {
  it.each([0, 0.25, 1])('accepts %s', (level) => {
    expect(pill.parsePillLevel(level)).toEqual({ ok: true, level });
  });

  it.each([-0.01, 1.01, Number.NaN, Infinity, '0.5', null, undefined, {}, [0.5], true])(
    'rejects %j',
    (value) => {
      expect(pill.parsePillLevel(value)).toEqual({ ok: false });
    }
  );
});

describe('parsePillDrag', () => {
  it('accepts a start with nothing else', () => {
    expect(pill.parsePillDrag({ phase: 'start' })).toEqual({ ok: true, phase: 'start' });
  });

  it.each(['move', 'end'] as const)('accepts a %s with finite deltas', (phase) => {
    expect(pill.parsePillDrag({ phase, dx: -120.5, dy: 30 })).toEqual({ ok: true, phase, dx: -120.5, dy: 30 });
  });

  it.each([
    undefined,
    null,
    'start',
    [],
    {},
    { phase: 'drop' },
    { phase: 'start', dx: 1, dy: 1 },
    { phase: 'start', extra: 1 },
    { phase: 'move' },
    { phase: 'move', dx: 1 },
    { phase: 'move', dx: '1', dy: 2 },
    { phase: 'move', dx: Number.NaN, dy: 2 },
    { phase: 'move', dx: 1, dy: Infinity },
    { phase: 'move', dx: 100_000, dy: 0 },
    { phase: 'end', dx: 0, dy: -100_000 },
    { phase: 'move', dx: 1, dy: 2, extra: 3 },
  ])('rejects %j', (payload) => {
    expect(pill.parsePillDrag(payload)).toEqual({ ok: false });
  });
});

describe('nearestPillPosition', () => {
  const area = { x: 100, y: 25, width: 1440, height: 800 };

  function centreOf(position: PillPosition) {
    const bounds = pill.computePillBounds(area, position);
    return { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
  }

  it.each(pill.PILL_POSITIONS)('snaps the centre of the %s spot to itself', (position) => {
    expect(pill.nearestPillPosition(area, centreOf(position))).toBe(position);
  });

  it.each<[string, { x: number; y: number }, PillPosition]>([
    ['the bottom edge, a little left of the middle', { x: 700, y: 800 }, 'bottom-center'],
    ['the far bottom left corner of the screen', { x: 100, y: 825 }, 'bottom-left'],
    ['the far top right corner of the screen', { x: 1540, y: 25 }, 'top-right'],
    ['just above the middle of the screen, left of centre', { x: 500, y: 300 }, 'top-left'],
    ['just below the middle of the screen, right of centre', { x: 1200, y: 600 }, 'bottom-right'],
    ['right of the screen', { x: 5000, y: 5000 }, 'bottom-right'],
    ['left of and above the screen', { x: -5000, y: -5000 }, 'top-left'],
  ])('snaps %s', (_name, point, expected) => {
    expect(pill.nearestPillPosition(area, point)).toBe(expected);
  });

  it('chooses between top and bottom by the line half way between the two rows', () => {
    const middle = (centreOf('top-center').y + centreOf('bottom-center').y) / 2;

    expect(pill.nearestPillPosition(area, { x: 820, y: middle - 20 })).toBe('top-center');
    expect(pill.nearestPillPosition(area, { x: 820, y: middle + 20 })).toBe('bottom-center');
  });

  it('works on a display that is not at the origin', () => {
    const second = { x: -1920, y: -300, width: 1920, height: 1080 };
    const bounds = pill.computePillBounds(second, 'top-left');

    expect(
      pill.nearestPillPosition(second, { x: bounds.x + bounds.width / 2 + 10, y: bounds.y + 40 })
    ).toBe('top-left');
  });
});

describe('computePillBounds', () => {
  it('centres the pill above the bottom of the work area', () => {
    const { width, height } = pill.PILL_SIZE;

    expect(pill.computePillBounds({ x: 0, y: 25, width: 1440, height: 800 })).toEqual({
      x: (1440 - width) / 2,
      y: 25 + 800 - height - pill.PILL_BOTTOM_MARGIN,
      width,
      height,
    });
  });

  it('follows a display that is not at the origin', () => {
    const bounds = pill.computePillBounds({ x: 1440, y: -200, width: 1920, height: 1000 });

    expect(bounds.x).toBe(1440 + Math.round((1920 - pill.PILL_SIZE.width) / 2));
    expect(bounds.y).toBe(-200 + 1000 - pill.PILL_SIZE.height - pill.PILL_BOTTOM_MARGIN);
  });

  it('keeps whole pixels on an odd width', () => {
    const bounds = pill.computePillBounds({ x: 0, y: 0, width: 1001, height: 700 });

    expect(Number.isInteger(bounds.x)).toBe(true);
  });

  describe('at each position of a work area', () => {
    const area = { x: 100, y: 25, width: 1440, height: 800 };
    const { width, height } = pill.PILL_SIZE;
    const left = 100 + pill.PILL_SIDE_MARGIN;
    const centre = 100 + (1440 - width) / 2;
    const right = 100 + 1440 - width - pill.PILL_SIDE_MARGIN;
    const top = 25 + pill.PILL_TOP_MARGIN;
    const bottom = 25 + 800 - height - pill.PILL_BOTTOM_MARGIN;

    it.each<[PillPosition, number, number]>([
      ['bottom-left', left, bottom],
      ['bottom-center', centre, bottom],
      ['bottom-right', right, bottom],
      ['top-left', left, top],
      ['top-center', centre, top],
      ['top-right', right, top],
    ])('puts %s at %i,%i', (position, x, y) => {
      expect(pill.computePillBounds(area, position)).toEqual({ x, y, width, height });
    });

    it('uses the margins the design calls for', () => {
      expect([pill.PILL_BOTTOM_MARGIN, pill.PILL_TOP_MARGIN, pill.PILL_SIDE_MARGIN]).toEqual([
        64, 16, 24,
      ]);
    });

    it('stays inside the work area at every position, also on a second display', () => {
      const second = { x: -1920, y: -300, width: 1920, height: 1080 };
      for (const position of pill.PILL_POSITIONS) {
        const bounds = pill.computePillBounds(second, position);
        expect(bounds.x).toBeGreaterThanOrEqual(second.x);
        expect(bounds.y).toBeGreaterThanOrEqual(second.y);
        expect(bounds.x + bounds.width).toBeLessThanOrEqual(second.x + second.width);
        expect(bounds.y + bounds.height).toBeLessThanOrEqual(second.y + second.height);
      }
    });

    it('falls back to the default position for an unknown value', () => {
      expect(pill.computePillBounds(area, 'middle')).toEqual(pill.computePillBounds(area));
      expect(pill.computePillBounds(area, undefined)).toEqual(
        pill.computePillBounds(area, 'bottom-center')
      );
    });
  });
});

describe('the pill positions', () => {
  it('are the six corners and centres, bottom-center by default', () => {
    expect(pill.PILL_POSITIONS).toEqual([
      'bottom-left',
      'bottom-center',
      'bottom-right',
      'top-left',
      'top-center',
      'top-right',
    ]);
    expect(pill.DEFAULT_PILL_POSITION).toBe('bottom-center');
  });

  it.each(['bottom-left', 'top-right', 'bottom-center'])('accepts %s', (value) => {
    expect(pill.isPillPosition(value)).toBe(true);
  });

  it.each(['middle', 'Top-Left', '', null, undefined, 3, {}, ['top-left']])('rejects %j', (value) => {
    expect(pill.isPillPosition(value)).toBe(false);
  });
});

describe('parsePillPointer', () => {
  it.each([true, false])('accepts inside: %s', (inside) => {
    expect(pill.parsePillPointer({ inside })).toEqual({ ok: true, inside });
  });

  it.each([
    undefined,
    null,
    'inside',
    true,
    [],
    {},
    { inside: 'true' },
    { inside: 1 },
    { inside: null },
    { inside: true, extra: 1 },
  ])('rejects %j', (payload) => {
    expect(pill.parsePillPointer(payload)).toEqual({ ok: false });
  });
});

describe('buildPillWindowOptions', () => {
  const options = pill.buildPillWindowOptions({ platform: 'darwin', preload: '/app/overlay/p.cjs' });

  it('never takes focus and does not show on creation', () => {
    expect(options).toMatchObject({
      show: false,
      focusable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
    });
  });

  it('lets a first click through to the page, because the window can never be key', () => {
    expect(options.acceptFirstMouse).toBe(true);
  });

  it('is a frameless transparent window without shadow, resizing or moving', () => {
    expect(options).toMatchObject({
      frame: false,
      transparent: true,
      hasShadow: false,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
    });
    expect(options).toMatchObject(pill.PILL_SIZE);
  });

  it('is isolated and sandboxed with only its own preload', () => {
    expect(options.webPreferences).toMatchObject({
      preload: '/app/overlay/p.cjs',
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
    });
  });

  it('is a panel on macOS only', () => {
    expect(options.type).toBe('panel');
    expect(
      pill.buildPillWindowOptions({ platform: 'linux', preload: '/p.cjs' }).type
    ).toBeUndefined();
  });
});

class FakeBrowserWindow {
  static instances: FakeBrowserWindow[] = [];

  options: Record<string, unknown>;
  loaded: string | null = null;
  loadListeners: (() => void)[] = [];
  sent: { channel: string; payload: unknown }[] = [];
  calls: string[] = [];
  webContents = {
    once: (event: string, listener: () => void) => {
      if (event === 'did-finish-load') this.loadListeners.push(listener);
    },
    send: (channel: string, payload: unknown) => this.sent.push({ channel, payload }),
  };
  show = vi.fn();
  focus = vi.fn();

  constructor(options: Record<string, unknown>) {
    this.options = options;
    FakeBrowserWindow.instances.push(this);
  }

  setAlwaysOnTop(...args: unknown[]) {
    this.calls.push(`setAlwaysOnTop:${JSON.stringify(args)}`);
  }
  setVisibleOnAllWorkspaces(...args: unknown[]) {
    this.calls.push(`setVisibleOnAllWorkspaces:${JSON.stringify(args)}`);
  }
  setIgnoreMouseEvents(...args: unknown[]) {
    this.calls.push(`setIgnoreMouseEvents:${JSON.stringify(args)}`);
  }
  setBounds(bounds: Bounds) {
    this.calls.push(`setBounds:${JSON.stringify(bounds)}`);
  }
  loadFile(file: string) {
    this.loaded = file;
    return Promise.resolve();
  }
  showInactive() {
    this.calls.push('showInactive');
  }
  hide() {
    this.calls.push('hide');
  }
  destroy() {
    this.calls.push('destroy');
  }
  isDestroyed() {
    return false;
  }
  finishLoad() {
    this.loadListeners.splice(0).forEach((listener) => listener());
  }
}

describe('createPillWindow', () => {
  beforeEach(() => {
    FakeBrowserWindow.instances = [];
  });

  function create() {
    const wrapper = pill.createPillWindow({
      BrowserWindow: FakeBrowserWindow,
      platform: 'darwin',
      preload: '/app/electron/overlay/overlay-preload.cjs',
      page: '/app/electron/overlay/overlay.html',
    });
    return { wrapper, fake: FakeBrowserWindow.instances[0] };
  }

  it('loads the local page and sets the always-on-top, all-workspaces and click-through behaviour', () => {
    const { fake } = create();

    expect(fake.loaded).toBe('/app/electron/overlay/overlay.html');
    expect(fake.calls).toContain('setAlwaysOnTop:[true,"screen-saver"]');
    expect(fake.calls).toContain('setIgnoreMouseEvents:[true,{"forward":true}]');
    const workspaces = fake.calls.find((call) => call.startsWith('setVisibleOnAllWorkspaces'));
    expect(JSON.parse((workspaces ?? '').split(':').slice(1).join(':'))).toEqual([
      true,
      { visibleOnFullScreen: true, skipTransformProcessType: true },
    ]);
  });

  it('holds the latest view until the page has loaded, then sends only that one', () => {
    const { wrapper, fake } = create();
    const first = pill.buildPillView({ state: 'recording', elapsedMs: 0 });
    const second = pill.buildPillView({ state: 'recording', elapsedMs: 2000 });

    wrapper.send(first);
    wrapper.send(second);
    expect(fake.sent).toEqual([]);

    fake.finishLoad();
    expect(fake.sent).toEqual([{ channel: pill.PILL_CHANNEL, payload: second }]);

    const third = pill.buildPillView({ state: 'transcribing' });
    wrapper.send(third);
    expect(fake.sent.at(-1)).toEqual({ channel: pill.PILL_CHANNEL, payload: third });
  });

  it('takes mouse events only while the pointer is over the pill', () => {
    const { wrapper, fake } = create();
    fake.calls.length = 0;

    wrapper.setPointerInside(true);
    wrapper.setPointerInside(false);

    expect(fake.calls).toEqual([
      'setIgnoreMouseEvents:[false]',
      'setIgnoreMouseEvents:[true,{"forward":true}]',
    ]);
  });

  it('recognises its own page as the sender and nobody else', () => {
    const { wrapper, fake } = create();

    expect(wrapper.owns(fake.webContents)).toBe(true);
    expect(wrapper.owns({})).toBe(false);
    expect(wrapper.owns(null)).toBe(false);
  });

  it('shows without activating and never focuses', () => {
    const { wrapper, fake } = create();

    wrapper.setBounds({ x: 1, y: 2, width: 3, height: 4 });
    wrapper.showInactive();
    wrapper.hide();

    expect(fake.calls).toEqual(expect.arrayContaining(['showInactive', 'hide']));
    expect(fake.show).not.toHaveBeenCalled();
    expect(fake.focus).not.toHaveBeenCalled();
  });
});

function fakeWindow() {
  const events: string[] = [];
  const views: PillView[] = [];
  let destroyed = false;
  const sender = { id: 'pill-page' };
  const window: PillWindow & { show: () => void; focus: () => void } = {
    owns: (candidate) => candidate === sender,
    setPointerInside: (inside) => events.push(`pointer:${inside}`),
    send: (view) => {
      views.push(view);
      events.push(`send:${view.state}${view.timer ? `:${view.timer}` : ''}`);
    },
    setBounds: (bounds) => events.push(`bounds:${bounds.x},${bounds.y}`),
    showInactive: () => events.push('showInactive'),
    hide: () => events.push('hide'),
    destroy: () => {
      destroyed = true;
      events.push('destroy');
    },
    isDestroyed: () => destroyed,
    show: vi.fn(),
    focus: vi.fn(),
  };
  return { window, events, views, sender, destroyExternally: () => (destroyed = true) };
}

describe('the recording pill controller', () => {
  const workArea = { x: 0, y: 25, width: 1440, height: 800 };
  let enabled: boolean;
  let current: ReturnType<typeof fakeWindow>;
  let createWindow: Mock<() => PillWindow>;
  let controller: ReturnType<PillModule['createRecordingPill']>;

  beforeEach(() => {
    vi.useFakeTimers();
    enabled = true;
    current = fakeWindow();
    createWindow = vi.fn<() => PillWindow>(() => current.window);
    controller = pill.createRecordingPill({
      createWindow,
      getWorkArea: () => workArea,
      isEnabled: () => enabled,
    });
  });

  afterEach(() => {
    controller.destroy();
    vi.useRealTimers();
  });

  const bounds = pill.computePillBounds(workArea);

  it('does not create a window while nothing is happening', () => {
    controller.sync('idle');

    expect(createWindow).not.toHaveBeenCalled();
    expect(controller.hasWindow()).toBe(false);
  });

  it('creates the window on the first recording, places it and shows it without activating', () => {
    controller.sync('recording');

    expect(createWindow).toHaveBeenCalledTimes(1);
    expect(current.events).toEqual([
      `bounds:${bounds.x},${bounds.y}`,
      'send:recording:0:00',
      'showInactive',
    ]);
    expect(current.window.show).not.toHaveBeenCalled();
    expect(current.window.focus).not.toHaveBeenCalled();
  });

  it('ignores a repeated recording state', () => {
    controller.sync('recording');
    const count = current.events.length;

    controller.sync('recording');

    expect(current.events).toHaveLength(count);
  });

  it('counts the elapsed time every second', () => {
    controller.sync('recording');

    vi.advanceTimersByTime(3000);
    expect(current.views.at(-1)?.timer).toBe('0:03');

    vi.advanceTimersByTime(62_000);
    expect(current.views.at(-1)?.timer).toBe('1:05');
  });

  it('shows transcribing, stops the timer and keeps the same window shown', () => {
    controller.sync('recording');
    vi.advanceTimersByTime(2000);
    current.events.length = 0;

    controller.sync('transcribing');
    vi.advanceTimersByTime(5000);

    expect(current.events).toEqual(['send:transcribing']);
    expect(current.views.at(-1)?.label).toBe('Transcribing…');
  });

  it('fades out on idle and hides after the fade', () => {
    controller.sync('recording');
    controller.sync('transcribing');
    current.events.length = 0;

    controller.sync('idle');
    expect(current.events).toEqual(['send:idle']);

    vi.advanceTimersByTime(pill.PILL_FADE_MS - 1);
    expect(current.events).not.toContain('hide');

    vi.advanceTimersByTime(1);
    expect(current.events).toEqual(['send:idle', 'pointer:false', 'hide']);
  });

  it('hides after a cancelled recording and stops counting', () => {
    controller.sync('recording');
    vi.advanceTimersByTime(1000);

    controller.sync('idle');
    vi.advanceTimersByTime(pill.PILL_FADE_MS);
    current.events.length = 0;
    vi.advanceTimersByTime(10_000);

    expect(current.events).toEqual([]);
  });

  it('does not hide when a new recording starts during the fade', () => {
    controller.sync('recording');
    controller.sync('idle');
    vi.advanceTimersByTime(pill.PILL_FADE_MS - 10);

    controller.sync('recording');
    vi.advanceTimersByTime(pill.PILL_FADE_MS);

    expect(current.events).not.toContain('hide');
    expect(current.views.at(-1)?.state).toBe('recording');
  });

  it('reuses the window and restarts the clock for the next recording', () => {
    controller.sync('recording');
    vi.advanceTimersByTime(5000);
    controller.sync('idle');
    vi.advanceTimersByTime(pill.PILL_FADE_MS);
    current.events.length = 0;

    controller.sync('recording');

    expect(createWindow).toHaveBeenCalledTimes(1);
    expect(current.events).toEqual([
      `bounds:${bounds.x},${bounds.y}`,
      'send:recording:0:00',
      'showInactive',
    ]);
  });

  it('places the pill on the display that is current when it is shown', () => {
    let area = workArea;
    controller.destroy();
    controller = pill.createRecordingPill({
      createWindow: () => current.window,
      getWorkArea: () => area,
      isEnabled: () => true,
    });

    controller.sync('recording');
    controller.sync('idle');
    vi.advanceTimersByTime(pill.PILL_FADE_MS);
    area = { x: 1440, y: 0, width: 1920, height: 1080 };
    controller.sync('recording');

    const second = pill.computePillBounds(area);
    expect(current.events).toContain(`bounds:${second.x},${second.y}`);
  });

  it('never creates or shows the window while the setting is off', () => {
    enabled = false;

    controller.sync('recording');
    controller.sync('transcribing');
    vi.advanceTimersByTime(5000);

    expect(createWindow).not.toHaveBeenCalled();
    expect(current.events).toEqual([]);
  });

  it('hides at once when the setting is turned off during a recording', () => {
    controller.sync('recording');
    current.events.length = 0;

    enabled = false;
    controller.sync('recording');
    vi.advanceTimersByTime(5000);

    expect(current.events).toEqual(['pointer:false', 'hide']);
  });

  it('shows again from the next state change once the setting is back on', () => {
    enabled = false;
    controller.sync('recording');
    enabled = true;

    controller.sync('recording');

    expect(current.events).toContain('showInactive');
  });

  it('creates a new window when the old one was destroyed from outside', () => {
    controller.sync('recording');
    controller.sync('idle');
    vi.advanceTimersByTime(pill.PILL_FADE_MS);
    current.destroyExternally();
    const next = fakeWindow();
    createWindow.mockReturnValue(next.window);

    controller.sync('recording');

    expect(createWindow).toHaveBeenCalledTimes(2);
    expect(next.events).toContain('showInactive');
  });

  describe('position', () => {
    let position: PillPosition;
    let positioned: ReturnType<PillModule['createRecordingPill']>;

    beforeEach(() => {
      position = 'top-right';
      positioned = pill.createRecordingPill({
        createWindow: () => current.window,
        getWorkArea: () => workArea,
        isEnabled: () => true,
        getPosition: () => position,
      });
    });

    afterEach(() => positioned.destroy());

    it('places the pill where the setting says when it is shown', () => {
      const expected = pill.computePillBounds(workArea, 'top-right');

      positioned.sync('recording');

      expect(current.events[0]).toBe(`bounds:${expected.x},${expected.y}`);
    });

    it('moves a visible pill at once when the position changes', () => {
      positioned.sync('recording');
      current.events.length = 0;

      position = 'bottom-left';
      positioned.reposition();

      const expected = pill.computePillBounds(workArea, 'bottom-left');
      expect(current.events).toEqual([`bounds:${expected.x},${expected.y}`]);
      expect(current.window.focus).not.toHaveBeenCalled();
      expect(current.window.show).not.toHaveBeenCalled();
    });

    it('does nothing when no pill is on screen, and uses the new place next time', () => {
      positioned.reposition();
      expect(current.events).toEqual([]);

      positioned.sync('recording');
      positioned.sync('idle');
      vi.advanceTimersByTime(pill.PILL_FADE_MS);
      current.events.length = 0;
      position = 'top-left';
      positioned.reposition();
      expect(current.events).toEqual([]);

      positioned.sync('recording');
      const expected = pill.computePillBounds(workArea, 'top-left');
      expect(current.events[0]).toBe(`bounds:${expected.x},${expected.y}`);
    });
  });

  describe('pointer and long press messages', () => {
    let onLongPress: Mock<() => void>;
    let wired: ReturnType<PillModule['createRecordingPill']>;

    beforeEach(() => {
      onLongPress = vi.fn<() => void>();
      wired = pill.createRecordingPill({
        createWindow: () => current.window,
        getWorkArea: () => workArea,
        isEnabled: () => true,
        onLongPress,
      });
    });

    afterEach(() => wired.destroy());

    it('takes the mouse while the pointer is over the visible pill and gives it back', () => {
      wired.sync('recording');
      current.events.length = 0;

      wired.handlePointer(current.sender, { inside: true });
      wired.handlePointer(current.sender, { inside: false });

      expect(current.events).toEqual(['pointer:true', 'pointer:false']);
    });

    it('ignores a pointer message from anyone but the pill page', () => {
      wired.sync('recording');
      current.events.length = 0;

      wired.handlePointer({ id: 'main-window' }, { inside: true });
      wired.handlePointer(null, { inside: true });

      expect(current.events).toEqual([]);
    });

    it.each([undefined, null, 'inside', { inside: 'yes' }, { inside: true, extra: 1 }, []])(
      'ignores the pointer payload %j',
      (payload) => {
        wired.sync('recording');
        current.events.length = 0;

        wired.handlePointer(current.sender, payload);

        expect(current.events).toEqual([]);
      }
    );

    it('ignores pointer messages when no pill is on screen', () => {
      wired.handlePointer(current.sender, { inside: true });
      expect(current.events).toEqual([]);

      wired.sync('recording');
      wired.sync('idle');
      vi.advanceTimersByTime(pill.PILL_FADE_MS);
      current.events.length = 0;
      wired.handlePointer(current.sender, { inside: true });
      expect(current.events).toEqual([]);
    });

    it('returns to click-through whenever the pill hides', () => {
      wired.sync('recording');
      wired.handlePointer(current.sender, { inside: true });
      current.events.length = 0;

      wired.sync('idle');
      vi.advanceTimersByTime(pill.PILL_FADE_MS);

      expect(current.events).toEqual(['send:idle', 'pointer:false', 'hide']);
    });

    it('returns to click-through when the setting is turned off', () => {
      let enabled = true;
      wired.destroy();
      wired = pill.createRecordingPill({
        createWindow: () => current.window,
        getWorkArea: () => workArea,
        isEnabled: () => enabled,
        onLongPress,
      });
      wired.sync('recording');
      current.events.length = 0;

      enabled = false;
      wired.sync('recording');

      expect(current.events).toEqual(['pointer:false', 'hide']);
    });

    it('opens the chooser on a long press of the visible pill', () => {
      wired.sync('recording');

      wired.handleLongPress(current.sender);

      expect(onLongPress).toHaveBeenCalledTimes(1);
    });

    it('also opens it while transcribing', () => {
      wired.sync('transcribing');

      wired.handleLongPress(current.sender);

      expect(onLongPress).toHaveBeenCalledTimes(1);
    });

    it('ignores a long press from another sender, with extra arguments, or with no pill shown', () => {
      wired.handleLongPress(current.sender);
      wired.sync('recording');
      wired.handleLongPress({ id: 'main-window' });
      wired.handleLongPress(current.sender, { position: 'top-left' });
      wired.sync('idle');
      vi.advanceTimersByTime(pill.PILL_FADE_MS);
      wired.handleLongPress(current.sender);

      expect(onLongPress).not.toHaveBeenCalled();
    });

    it('never focuses or shows the window while handling messages', () => {
      wired.sync('recording');
      wired.handlePointer(current.sender, { inside: true });
      wired.handleLongPress(current.sender);

      expect(current.window.show).not.toHaveBeenCalled();
      expect(current.window.focus).not.toHaveBeenCalled();
    });
  });

  it('destroys the window, stops the clock and stays closed afterwards', () => {
    controller.sync('recording');

    controller.destroy();
    current.events.length = 0;
    vi.advanceTimersByTime(5000);
    controller.sync('recording');

    expect(current.events).toEqual([]);
    expect(createWindow).toHaveBeenCalledTimes(1);
    expect(current.window.isDestroyed()).toBe(true);
  });

  it('destroys nothing when no window was ever created', () => {
    expect(() => controller.destroy()).not.toThrow();
    expect(createWindow).not.toHaveBeenCalled();
  });
});

describe('the recording pill language, level, drag and preview', () => {
  const workArea = { x: 0, y: 25, width: 1440, height: 800 };
  let current: ReturnType<typeof fakeWindow>;
  let enabled: boolean;
  let language: string;
  let onMoved: Mock<(position: PillPosition) => void>;
  let controller: ReturnType<PillModule['createRecordingPill']>;
  const created: ReturnType<PillModule['createRecordingPill']>[] = [];

  function make(options: { getWorkAreaAt?: (point: { x: number; y: number }) => Bounds } = {}) {
    const next = pill.createRecordingPill({
      createWindow: () => current.window,
      getWorkArea: () => workArea,
      isEnabled: () => enabled,
      getLanguage: () => language,
      onMoved,
      ...options,
    });
    created.push(next);
    return next;
  }

  beforeEach(() => {
    vi.useFakeTimers();
    current = fakeWindow();
    enabled = true;
    language = 'es';
    onMoved = vi.fn<(position: PillPosition) => void>();
    controller = make();
  });

  afterEach(() => {
    created.splice(0).forEach((item) => item.destroy());
    vi.useRealTimers();
  });

  describe('language chip', () => {
    it('shows the language of the settings while recording and while transcribing', () => {
      controller.sync('recording');
      expect(current.views.at(-1)?.language).toBe('ES');

      language = 'auto';
      controller.sync('transcribing');
      expect(current.views.at(-1)?.language).toBe('AUTO');
    });

    it('follows a language changed during the recording at the next tick', () => {
      controller.sync('recording');

      language = 'en';
      vi.advanceTimersByTime(1000);

      expect(current.views.at(-1)?.language).toBe('EN');
    });

    it('shows AUTO when the controller is given no language', () => {
      controller.destroy();
      controller = pill.createRecordingPill({
        createWindow: () => current.window,
        getWorkArea: () => workArea,
        isEnabled: () => true,
      });

      controller.sync('recording');

      expect(current.views.at(-1)?.language).toBe('AUTO');
    });
  });

  describe('level meter', () => {
    it('draws the level on the right-most bar while recording', () => {
      controller.sync('recording');

      controller.setLevel(1);

      const view = current.views.at(-1);
      expect(view?.state).toBe('recording');
      expect(view?.bars.at(-1)).toBe(pill.PILL_BAR_MAX_PX);
      expect(view?.bars[0]).toBe(pill.PILL_BAR_MIN_PX);
    });

    it('scrolls older levels to the left and keeps them across the clock tick', () => {
      controller.sync('recording');

      controller.setLevel(1);
      vi.advanceTimersByTime(pill.PILL_LEVEL_MIN_INTERVAL_MS);
      controller.setLevel(0);
      vi.advanceTimersByTime(1000);

      const bars = current.views.at(-1)?.bars ?? [];
      expect(bars.at(-1)).toBe(pill.PILL_BAR_MIN_PX);
      expect(bars.at(-2)).toBe(pill.PILL_BAR_MAX_PX);
    });

    it('drops levels that arrive faster than the minimum interval', () => {
      controller.sync('recording');
      const before = current.views.length;

      controller.setLevel(0.2);
      vi.advanceTimersByTime(pill.PILL_LEVEL_MIN_INTERVAL_MS - 1);
      controller.setLevel(0.9);
      expect(current.views).toHaveLength(before + 1);

      vi.advanceTimersByTime(1);
      controller.setLevel(0.9);
      expect(current.views).toHaveLength(before + 2);
    });

    it('allows at most about fifteen redraws a second from a flood of levels', () => {
      controller.sync('recording');
      const before = current.views.length;

      for (let elapsed = 0; elapsed < 900; elapsed += 5) {
        controller.setLevel(0.5);
        vi.advanceTimersByTime(5);
      }

      // The clock adds nothing before its first second.
      expect(current.views.length - before).toBeLessThanOrEqual(Math.ceil(900 / pill.PILL_LEVEL_MIN_INTERVAL_MS));
    });

    it.each([-0.1, 1.1, Number.NaN, '0.5', null, undefined, {}])('ignores the value %j', (value) => {
      controller.sync('recording');
      const before = current.views.length;

      controller.setLevel(value);

      expect(current.views).toHaveLength(before);
    });

    it('ignores levels when nothing is recording', () => {
      controller.setLevel(0.5);
      expect(current.views).toHaveLength(0);

      controller.sync('recording');
      controller.sync('transcribing');
      const before = current.views.length;
      controller.setLevel(0.5);
      expect(current.views).toHaveLength(before);

      controller.sync('idle');
      vi.advanceTimersByTime(pill.PILL_FADE_MS);
      controller.setLevel(0.5);
      expect(current.views.at(-1)?.state).toBe('idle');
    });

    it('starts the next recording with quiet bars', () => {
      controller.sync('recording');
      controller.setLevel(1);
      controller.sync('idle');
      vi.advanceTimersByTime(pill.PILL_FADE_MS);

      controller.sync('recording');

      expect(current.views.at(-1)?.bars).toEqual(filled(9, pill.PILL_BAR_MIN_PX));
    });

    it('never shows or focuses the window', () => {
      controller.sync('recording');
      controller.setLevel(0.5);

      expect(current.window.show).not.toHaveBeenCalled();
      expect(current.window.focus).not.toHaveBeenCalled();
    });
  });

  describe('drag', () => {
    const start = pill.computePillBounds(workArea, 'bottom-center');

    function recordingAt() {
      controller.sync('recording');
      current.events.length = 0;
    }

    it('follows the pointer without showing, focusing or ending the recording', () => {
      recordingAt();

      controller.handleDrag(current.sender, { phase: 'start' });
      controller.handleDrag(current.sender, { phase: 'move', dx: -50, dy: -20 });
      controller.handleDrag(current.sender, { phase: 'move', dx: -80.4, dy: -35.6 });

      expect(current.events).toEqual([
        `bounds:${start.x - 50},${start.y - 20}`,
        `bounds:${start.x - 80},${start.y - 36}`,
      ]);
      expect(current.window.show).not.toHaveBeenCalled();
      expect(current.window.focus).not.toHaveBeenCalled();

      vi.advanceTimersByTime(3000);
      expect(current.views.at(-1)?.state).toBe('recording');
      expect(current.events).not.toContain('hide');
    });

    it.each<[string, number, number, PillPosition]>([
      ['left', -560, 0, 'bottom-left'],
      ['right', 560, 0, 'bottom-right'],
      ['up', 0, -600, 'top-center'],
      ['up and left', -560, -600, 'top-left'],
      ['up and right', 560, -600, 'top-right'],
      ['a little, staying put', 20, -10, 'bottom-center'],
    ])('snaps to the nearest spot after a drag %s', (_name, dx, dy, position) => {
      recordingAt();
      const snapped = pill.computePillBounds(workArea, position);

      controller.handleDrag(current.sender, { phase: 'start' });
      controller.handleDrag(current.sender, { phase: 'end', dx, dy });

      expect(current.events.at(-1)).toBe(`bounds:${snapped.x},${snapped.y}`);
      expect(onMoved).toHaveBeenCalledTimes(1);
      expect(onMoved).toHaveBeenCalledWith(position);
    });

    it('snaps on the display where the pill was dropped', () => {
      const second = { x: 1440, y: 0, width: 1920, height: 1080 };
      const getWorkAreaAt = vi.fn((point: { x: number; y: number }) =>
        point.x >= second.x ? second : workArea
      );
      controller.destroy();
      controller = make({ getWorkAreaAt });
      controller.sync('recording');
      current.events.length = 0;

      controller.handleDrag(current.sender, { phase: 'start' });
      controller.handleDrag(current.sender, { phase: 'end', dx: 1500, dy: -700 });

      const snapped = pill.computePillBounds(second, 'top-center');
      expect(getWorkAreaAt).toHaveBeenCalledWith({ x: start.x + 1500 + start.width / 2, y: start.y - 700 + start.height / 2 });
      expect(current.events.at(-1)).toBe(`bounds:${snapped.x},${snapped.y}`);
      expect(onMoved).toHaveBeenCalledWith('top-center');
    });

    it('lets the next recording appear where the pill was dropped', () => {
      recordingAt();
      controller.handleDrag(current.sender, { phase: 'start' });
      controller.handleDrag(current.sender, { phase: 'end', dx: -560, dy: 0 });

      expect(onMoved).toHaveBeenCalledWith('bottom-left');
    });

    it.each([
      ['another page', { id: 'main-window' }],
      ['no sender', null],
    ])('ignores a drag from %s', (_name, sender) => {
      recordingAt();

      controller.handleDrag(sender, { phase: 'start' });
      controller.handleDrag(sender, { phase: 'end', dx: -560, dy: 0 });

      expect(current.events).toEqual([]);
      expect(onMoved).not.toHaveBeenCalled();
    });

    it.each([undefined, null, 'start', { phase: 'drop' }, { phase: 'move', dx: 'a', dy: 1 }, { phase: 'move', dx: 1e6, dy: 1 }])(
      'ignores the payload %j',
      (payload) => {
        recordingAt();
        controller.handleDrag(current.sender, { phase: 'start' });

        controller.handleDrag(current.sender, payload);

        expect(current.events).toEqual([]);
      }
    );

    it('ignores a move or an end that never had a start', () => {
      recordingAt();

      controller.handleDrag(current.sender, { phase: 'move', dx: -50, dy: 0 });
      controller.handleDrag(current.sender, { phase: 'end', dx: -560, dy: 0 });

      expect(current.events).toEqual([]);
      expect(onMoved).not.toHaveBeenCalled();
    });

    it('ignores a drag when no pill is on screen', () => {
      controller.handleDrag(current.sender, { phase: 'start' });
      controller.handleDrag(current.sender, { phase: 'end', dx: -560, dy: 0 });

      expect(current.events).toEqual([]);
      expect(onMoved).not.toHaveBeenCalled();
    });

    it('ends a drag only once', () => {
      recordingAt();
      controller.handleDrag(current.sender, { phase: 'start' });
      controller.handleDrag(current.sender, { phase: 'end', dx: -560, dy: 0 });
      current.events.length = 0;

      controller.handleDrag(current.sender, { phase: 'end', dx: -560, dy: 0 });
      controller.handleDrag(current.sender, { phase: 'move', dx: 5, dy: 5 });

      expect(current.events).toEqual([]);
      expect(onMoved).toHaveBeenCalledTimes(1);
    });

    it('keeps the mouse while the pill is dragged, even if the pointer seems to leave', () => {
      recordingAt();
      controller.handleDrag(current.sender, { phase: 'start' });

      controller.handlePointer(current.sender, { inside: false });
      expect(current.events).toEqual([]);

      controller.handleDrag(current.sender, { phase: 'end', dx: 0, dy: 0 });
      current.events.length = 0;
      controller.handlePointer(current.sender, { inside: false });
      expect(current.events).toEqual(['pointer:false']);
    });

    it('does not move a pill that is being dragged when the position setting changes', () => {
      let position: PillPosition = 'bottom-center';
      controller.destroy();
      controller = pill.createRecordingPill({
        createWindow: () => current.window,
        getWorkArea: () => workArea,
        isEnabled: () => true,
        getPosition: () => position,
      });
      controller.sync('recording');
      controller.handleDrag(current.sender, { phase: 'start' });
      current.events.length = 0;

      position = 'top-left';
      controller.reposition();

      expect(current.events).toEqual([]);
    });

    it('forgets a drag when the pill hides', () => {
      recordingAt();
      controller.handleDrag(current.sender, { phase: 'start' });

      controller.sync('idle');
      vi.advanceTimersByTime(pill.PILL_FADE_MS);
      current.events.length = 0;
      controller.handleDrag(current.sender, { phase: 'move', dx: 1, dy: 1 });
      controller.handleDrag(current.sender, { phase: 'end', dx: 1, dy: 1 });

      expect(current.events).toEqual([]);
      expect(onMoved).not.toHaveBeenCalled();
    });

    it('can be dragged again after it was shown for the next recording', () => {
      recordingAt();
      controller.handleDrag(current.sender, { phase: 'start' });
      controller.handleDrag(current.sender, { phase: 'end', dx: -560, dy: 0 });
      controller.sync('idle');
      vi.advanceTimersByTime(pill.PILL_FADE_MS);
      controller.sync('recording');
      current.events.length = 0;

      controller.handleDrag(current.sender, { phase: 'start' });
      controller.handleDrag(current.sender, { phase: 'move', dx: 10, dy: 0 });

      expect(current.events).toHaveLength(1);
    });
  });

  describe('preview', () => {
    const bounds = pill.computePillBounds(workArea);

    it('shows the pill without activating, then hides it after a moment', () => {
      controller.preview();

      expect(current.events).toEqual([`bounds:${bounds.x},${bounds.y}`, 'send:recording:0:00', 'showInactive']);
      expect(current.window.show).not.toHaveBeenCalled();
      expect(current.window.focus).not.toHaveBeenCalled();

      vi.advanceTimersByTime(pill.PILL_PREVIEW_MS - 1);
      expect(current.events).not.toContain('hide');

      vi.advanceTimersByTime(1);
      expect(current.events.at(-1)).toBe('send:idle');

      vi.advanceTimersByTime(pill.PILL_FADE_MS);
      expect(current.events.slice(-2)).toEqual(['pointer:false', 'hide']);
    });

    it('lasts about a second and a half', () => {
      expect(pill.PILL_PREVIEW_MS).toBeGreaterThanOrEqual(1200);
      expect(pill.PILL_PREVIEW_MS).toBeLessThanOrEqual(2000);
    });

    it('does not run a clock or take levels while previewing', () => {
      controller.preview();
      const count = current.events.length;

      vi.advanceTimersByTime(1000);
      controller.setLevel(0.5);

      expect(current.views.filter((view) => view.timer !== '0:00' && view.state === 'recording')).toEqual([]);
      expect(current.events.length).toBe(count);
    });

    it('does nothing while the setting is off', () => {
      enabled = false;

      controller.preview();

      expect(current.events).toEqual([]);
    });

    it('only moves a pill that is already on screen because of a recording', () => {
      let position: PillPosition = 'bottom-center';
      controller.destroy();
      controller = pill.createRecordingPill({
        createWindow: () => current.window,
        getWorkArea: () => workArea,
        isEnabled: () => true,
        getPosition: () => position,
      });
      controller.sync('recording');
      current.events.length = 0;

      position = 'top-right';
      controller.preview();

      const moved = pill.computePillBounds(workArea, 'top-right');
      expect(current.events).toEqual([`bounds:${moved.x},${moved.y}`]);

      vi.advanceTimersByTime(pill.PILL_PREVIEW_MS + pill.PILL_FADE_MS);
      expect(current.events).not.toContain('hide');
    });

    it('is replaced by a recording that starts during it, which then stays', () => {
      controller.preview();
      vi.advanceTimersByTime(500);

      controller.sync('recording');
      vi.advanceTimersByTime(pill.PILL_PREVIEW_MS + pill.PILL_FADE_MS);

      expect(current.events).not.toContain('hide');
      expect(current.views.at(-1)?.state).toBe('recording');
    });

    it('restarts the wait when it is called again, and follows the new position', () => {
      let position: PillPosition = 'bottom-center';
      controller.destroy();
      controller = pill.createRecordingPill({
        createWindow: () => current.window,
        getWorkArea: () => workArea,
        isEnabled: () => true,
        getPosition: () => position,
      });
      controller.preview();
      vi.advanceTimersByTime(1000);

      position = 'top-left';
      controller.preview();
      const moved = pill.computePillBounds(workArea, 'top-left');
      expect(current.events).toContain(`bounds:${moved.x},${moved.y}`);

      vi.advanceTimersByTime(1000);
      expect(current.events).not.toContain('send:idle');

      vi.advanceTimersByTime(pill.PILL_PREVIEW_MS);
      expect(current.events).toContain('send:idle');
    });

    it('can be shown again after it hid', () => {
      controller.preview();
      vi.advanceTimersByTime(pill.PILL_PREVIEW_MS + pill.PILL_FADE_MS);
      current.events.length = 0;

      controller.preview();

      expect(current.events).toContain('showInactive');
    });

    it('is cancelled when the pill is destroyed', () => {
      controller.preview();
      controller.destroy();
      current.events.length = 0;

      vi.advanceTimersByTime(10_000);

      expect(current.events).toEqual([]);
    });
  });
});

describe('the overlay page', () => {
  const overlayDir = join(__dirname, '..', '..', 'electron', 'overlay');
  const html = readFileSync(join(overlayDir, 'overlay.html'), 'utf8');
  const preload = readFileSync(join(overlayDir, 'overlay-preload.cjs'), 'utf8');

  it('has its own strict content security policy and no inline script or style', () => {
    expect(html).toContain(
      "default-src 'none'; script-src 'self'; style-src 'self'"
    );
    expect(html).not.toMatch(/<script(?![^>]*\bsrc=)/i);
    expect(html).not.toMatch(/<style/i);
    expect(html).not.toMatch(/\sstyle=/i);
  });

  it('loads the gesture and capsule scripts before the page script', () => {
    const page = html.indexOf('overlay.js');
    for (const script of ['long-press.js', 'press-gesture.js', 'capsule.js']) {
      expect(html.indexOf(script)).toBeGreaterThan(-1);
      expect(html.indexOf(script)).toBeLessThan(page);
    }
    expect(html.indexOf('long-press.js')).toBeLessThan(html.indexOf('press-gesture.js'));
    expect(html).toContain('capsule.css');
  });

  it('listens on the state channel and sends only the pill messages', () => {
    expect(preload).toContain(pill.PILL_CHANNEL);
    expect(preload).toContain(pill.PILL_POINTER_CHANNEL);
    expect(preload).toContain(pill.PILL_LONG_PRESS_CHANNEL);
    expect(preload).toContain(pill.PILL_DRAG_CHANNEL);
    expect(preload).not.toMatch(/ipcRenderer\.(invoke|sendSync|postMessage|sendTo|sendToHost)/);

    const sends = preload.match(/ipcRenderer\.send\(/g) ?? [];
    expect(sends).toHaveLength(3);
  });

  it('exposes only the listener and the three senders', () => {
    const exposed = /exposeInMainWorld\('dotanotePill', \{([\s\S]*?)\n\}\);/.exec(preload)?.[1] ?? '';
    const names = Array.from(exposed.matchAll(/^ {2}(\w+)\(/gm)).map((match) => match[1]);

    expect(names).toEqual(['onState', 'pointer', 'longPress', 'drag']);
  });

  it('writes text with textContent and never builds markup or evaluates code', () => {
    for (const file of ['overlay.js', 'capsule.js']) {
      const script = readFileSync(join(overlayDir, file), 'utf8');
      expect(script).not.toMatch(/innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(|new Function/);
    }
  });

  it('keeps the window non-activating: no native drag region and nothing that focuses', () => {
    const files = ['overlay.css', 'overlay.js', 'capsule.css', 'capsule.js'].map((file) =>
      readFileSync(join(overlayDir, file), 'utf8')
    );
    for (const content of files) {
      expect(content).not.toMatch(/app-region/);
      expect(content).not.toMatch(/\.focus\(/);
    }
  });
});

interface LongPress {
  press(x: number, y: number): void;
  move(x: number, y: number): void;
  release(): void;
  cancel(): void;
}

interface LongPressModule {
  LONG_PRESS_MS: number;
  LONG_PRESS_TOLERANCE_PX: number;
  createLongPress(options: { onLongPress: () => void }): LongPress;
}

describe('long press detection', () => {
  // The page loads this as a classic script, so it is run the same way here.
  const sandbox: { dotanoteLongPress?: LongPressModule; [name: string]: unknown } = {
    setTimeout: (callback: () => void, delay: number) => setTimeout(callback, delay),
    clearTimeout: (id: Parameters<typeof clearTimeout>[0]) => clearTimeout(id),
  };
  sandbox.globalThis = sandbox;
  runInNewContext(readFileSync(join(__dirname, '..', '..', 'electron', 'overlay', 'long-press.js'), 'utf8'), sandbox);
  const longPress = sandbox.dotanoteLongPress;
  let fired: Mock<() => void>;
  let detector: LongPress;

  beforeEach(() => {
    vi.useFakeTimers();
    fired = vi.fn<() => void>();
    detector = longPress.createLongPress({ onLongPress: fired });
  });

  afterEach(() => vi.useRealTimers());

  it('waits half a second and tolerates a few pixels of jitter', () => {
    expect(longPress.LONG_PRESS_MS).toBe(500);
    expect(longPress.LONG_PRESS_TOLERANCE_PX).toBeGreaterThanOrEqual(3);
    expect(longPress.LONG_PRESS_TOLERANCE_PX).toBeLessThanOrEqual(6);
  });

  it('fires once after the press has been held long enough', () => {
    detector.press(100, 100);

    vi.advanceTimersByTime(longPress.LONG_PRESS_MS - 1);
    expect(fired).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(fired).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(5000);
    expect(fired).toHaveBeenCalledTimes(1);
  });

  it('does nothing for a short click', () => {
    detector.press(100, 100);
    vi.advanceTimersByTime(longPress.LONG_PRESS_MS - 1);
    detector.release();

    vi.advanceTimersByTime(5000);
    expect(fired).not.toHaveBeenCalled();
  });

  it('does nothing when the pointer drags away', () => {
    detector.press(100, 100);
    vi.advanceTimersByTime(200);
    detector.move(100 + longPress.LONG_PRESS_TOLERANCE_PX + 1, 100);

    vi.advanceTimersByTime(5000);
    expect(fired).not.toHaveBeenCalled();
  });

  it('measures the drag from where the press started, not from the last move', () => {
    detector.press(100, 100);
    detector.move(102, 100);
    detector.move(104, 101);
    detector.move(106, 102);

    vi.advanceTimersByTime(5000);
    expect(fired).not.toHaveBeenCalled();
  });

  it('still fires when the pointer only jitters inside the tolerance', () => {
    detector.press(100, 100);
    detector.move(102, 101);
    detector.move(99, 98);
    vi.advanceTimersByTime(longPress.LONG_PRESS_MS);

    expect(fired).toHaveBeenCalledTimes(1);
  });

  it('does nothing when the pointer leaves the pill (cancel)', () => {
    detector.press(100, 100);
    detector.cancel();

    vi.advanceTimersByTime(5000);
    expect(fired).not.toHaveBeenCalled();
  });

  it('ignores moves and releases without a press', () => {
    detector.move(500, 500);
    detector.release();
    detector.cancel();

    vi.advanceTimersByTime(5000);
    expect(fired).not.toHaveBeenCalled();
  });

  it('can detect another press after a cancelled one and after a completed one', () => {
    detector.press(0, 0);
    detector.release();
    detector.press(0, 0);
    vi.advanceTimersByTime(longPress.LONG_PRESS_MS);
    expect(fired).toHaveBeenCalledTimes(1);

    detector.release();
    detector.press(0, 0);
    vi.advanceTimersByTime(longPress.LONG_PRESS_MS);
    expect(fired).toHaveBeenCalledTimes(2);
  });

  it('restarts the clock when a second press arrives while one is held', () => {
    detector.press(0, 0);
    vi.advanceTimersByTime(400);
    detector.press(0, 0);
    vi.advanceTimersByTime(400);
    expect(fired).not.toHaveBeenCalled();

    vi.advanceTimersByTime(100);
    expect(fired).toHaveBeenCalledTimes(1);
  });
});

interface PressGesture {
  press(x: number, y: number): void;
  move(x: number, y: number): void;
  release(): void;
  cancel(): void;
  leave(): void;
}

interface PressGestureModule {
  DRAG_THRESHOLD_PX: number;
  createPressGesture(options: {
    onLongPress: () => void;
    onDragStart: () => void;
    onDragMove: (dx: number, dy: number) => void;
    onDragEnd: (dx: number, dy: number) => void;
  }): PressGesture;
}

describe('press gesture: drag or long press', () => {
  const overlayDir = join(__dirname, '..', '..', 'electron', 'overlay');
  const sandbox: {
    dotanoteLongPress?: unknown;
    dotanotePressGesture?: PressGestureModule;
    [name: string]: unknown;
  } = {
    setTimeout: (callback: () => void, delay: number) => setTimeout(callback, delay),
    clearTimeout: (id: Parameters<typeof clearTimeout>[0]) => clearTimeout(id),
    Math,
  };
  sandbox.globalThis = sandbox;
  runInNewContext(readFileSync(join(overlayDir, 'long-press.js'), 'utf8'), sandbox);
  runInNewContext(readFileSync(join(overlayDir, 'press-gesture.js'), 'utf8'), sandbox);
  const gestures = (sandbox as { dotanotePressGesture: PressGestureModule }).dotanotePressGesture;

  let calls: string[];
  let gesture: PressGesture;

  beforeEach(() => {
    vi.useFakeTimers();
    calls = [];
    gesture = gestures.createPressGesture({
      onLongPress: () => calls.push('long'),
      onDragStart: () => calls.push('drag-start'),
      onDragMove: (dx, dy) => calls.push(`drag-move:${dx},${dy}`),
      onDragEnd: (dx, dy) => calls.push(`drag-end:${dx},${dy}`),
    });
  });

  afterEach(() => vi.useRealTimers());

  it('treats more than four pixels of movement as a drag', () => {
    expect(gestures.DRAG_THRESHOLD_PX).toBe(4);

    gesture.press(100, 100);
    gesture.move(105, 100);

    expect(calls).toEqual(['drag-start', 'drag-move:5,0']);
  });

  it('does not start a drag for four pixels or less', () => {
    gesture.press(100, 100);
    gesture.move(104, 100);
    gesture.move(102, 103);

    expect(calls).toEqual([]);
  });

  it('starts the drag once and reports every move from where the press began', () => {
    gesture.press(100, 100);
    gesture.move(110, 100);
    gesture.move(150, 90);
    gesture.move(60, 130);

    expect(calls).toEqual(['drag-start', 'drag-move:10,0', 'drag-move:50,-10', 'drag-move:-40,30']);
  });

  it('ends the drag with the last offset when the button is released', () => {
    gesture.press(100, 100);
    gesture.move(150, 90);
    gesture.release();

    expect(calls).toEqual(['drag-start', 'drag-move:50,-10', 'drag-end:50,-10']);

    gesture.release();
    gesture.move(300, 300);
    expect(calls).toHaveLength(3);
  });

  it('never opens the chooser after the pointer moved far, however long it is held', () => {
    gesture.press(100, 100);
    vi.advanceTimersByTime(200);
    gesture.move(140, 100);
    vi.advanceTimersByTime(5000);

    expect(calls).not.toContain('long');
  });

  it('opens the chooser when the pointer stays put, and does not drag afterwards', () => {
    gesture.press(100, 100);
    gesture.move(102, 101);
    vi.advanceTimersByTime(500);
    expect(calls).toEqual(['long']);

    gesture.move(300, 300);
    gesture.release();
    expect(calls).toEqual(['long']);
  });

  it('does nothing for a plain click', () => {
    gesture.press(100, 100);
    vi.advanceTimersByTime(100);
    gesture.release();
    vi.advanceTimersByTime(5000);

    expect(calls).toEqual([]);
  });

  it('keeps dragging when the pointer leaves the pill, because the window follows it', () => {
    gesture.press(100, 100);
    gesture.move(150, 100);
    gesture.leave();
    gesture.move(170, 100);
    gesture.release();

    expect(calls).toEqual(['drag-start', 'drag-move:50,0', 'drag-move:70,0', 'drag-end:70,0']);
  });

  it('cancels the hold when the pointer leaves before anything else happened', () => {
    gesture.press(100, 100);
    gesture.leave();
    vi.advanceTimersByTime(5000);

    expect(calls).toEqual([]);
  });

  it('ends a drag that the system cancelled', () => {
    gesture.press(0, 0);
    gesture.move(20, 0);
    gesture.cancel();

    expect(calls).toEqual(['drag-start', 'drag-move:20,0', 'drag-end:20,0']);
  });

  it('ignores moves and releases without a press and can start again after a drag', () => {
    gesture.move(50, 50);
    gesture.release();
    expect(calls).toEqual([]);

    gesture.press(0, 0);
    gesture.move(30, 0);
    gesture.release();
    gesture.press(0, 0);
    gesture.move(0, 30);
    gesture.release();

    expect(calls).toEqual([
      'drag-start',
      'drag-move:30,0',
      'drag-end:30,0',
      'drag-start',
      'drag-move:0,30',
      'drag-end:0,30',
    ]);
  });
});
