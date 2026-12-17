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
  timer: string;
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
  PILL_POSITIONS: PillPosition[];
  DEFAULT_PILL_POSITION: PillPosition;
  isPillPosition(value: unknown): boolean;
  parsePillPointer(payload: unknown): { ok: true; inside: boolean } | { ok: false };

  formatElapsed(milliseconds: number): string;
  buildPillView(input: { state: string; elapsedMs?: number }): PillView;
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
    onLongPress?: () => void;
  }): {
    sync(state: string): void;
    reposition(): void;
    handlePointer(sender: unknown, payload: unknown): void;
    handleLongPress(sender: unknown, ...extra: unknown[]): void;
    destroy(): void;
    hasWindow(): boolean;
  };
}

const pill = require('../../electron/recording-pill.cjs') as PillModule;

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

describe('buildPillView', () => {
  it('shows the elapsed time and the cancel hint while recording', () => {
    expect(pill.buildPillView({ state: 'recording', elapsedMs: 7000 })).toEqual({
      visible: true,
      state: 'recording',
      label: 'Recording',
      timer: '0:07',
      hint: 'Esc to cancel',
    });
  });

  it('shows only the label while transcribing', () => {
    expect(pill.buildPillView({ state: 'transcribing', elapsedMs: 7000 })).toEqual({
      visible: true,
      state: 'transcribing',
      label: 'Transcribing…',
      timer: '',
      hint: '',
    });
  });

  it.each(['idle', 'loading', 'nonsense'])('hides for %s', (state) => {
    expect(pill.buildPillView({ state })).toEqual({
      visible: false,
      state: 'idle',
      label: '',
      timer: '',
      hint: '',
    });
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

  it('loads the long press logic before the page script', () => {
    expect(html.indexOf('long-press.js')).toBeGreaterThan(-1);
    expect(html.indexOf('long-press.js')).toBeLessThan(html.indexOf('overlay.js'));
  });

  it('listens on the state channel and sends only the two pill messages', () => {
    expect(preload).toContain(pill.PILL_CHANNEL);
    expect(preload).toContain(pill.PILL_POINTER_CHANNEL);
    expect(preload).toContain(pill.PILL_LONG_PRESS_CHANNEL);
    expect(preload).not.toMatch(/ipcRenderer\.(invoke|sendSync|postMessage|sendTo|sendToHost)/);

    const sends = preload.match(/ipcRenderer\.send\(/g) ?? [];
    expect(sends).toHaveLength(2);
  });

  it('exposes only the listener and the two senders', () => {
    const exposed = /exposeInMainWorld\('dotanotePill', \{([\s\S]*?)\n\}\);/.exec(preload)?.[1] ?? '';
    const names = Array.from(exposed.matchAll(/^ {2}(\w+)\(/gm)).map((match) => match[1]);

    expect(names).toEqual(['onState', 'pointer', 'longPress']);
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
