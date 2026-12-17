import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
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

interface PillWindow {
  send(view: PillView): void;
  setBounds(bounds: Bounds): void;
  showInactive(): void;
  hide(): void;
  destroy(): void;
  isDestroyed(): boolean;
}

interface PillModule {
  PILL_CHANNEL: string;
  PILL_SIZE: { width: number; height: number };
  PILL_BOTTOM_MARGIN: number;
  PILL_FADE_MS: number;
  formatElapsed(milliseconds: number): string;
  buildPillView(input: { state: string; elapsedMs?: number }): PillView;
  computePillBounds(workArea: Bounds): Bounds;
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
  }): {
    sync(state: string): void;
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
    expect(fake.calls).toContain('setIgnoreMouseEvents:[true]');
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
  const window: PillWindow & { show: () => void; focus: () => void } = {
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
  return { window, events, views, destroyExternally: () => (destroyed = true) };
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
    expect(current.events).toEqual(['send:idle', 'hide']);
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

    expect(current.events).toEqual(['hide']);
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

  it('has its own strict content security policy and no inline script or style', () => {
    expect(html).toContain(
      "default-src 'none'; script-src 'self'; style-src 'self'"
    );
    expect(html).not.toMatch(/<script(?![^>]*\bsrc=)/i);
    expect(html).not.toMatch(/<style/i);
    expect(html).not.toMatch(/\sstyle=/i);
  });

  it('listens on the channel the main process sends to and sends nothing back', () => {
    const preload = readFileSync(join(overlayDir, 'overlay-preload.cjs'), 'utf8');

    expect(preload).toContain(pill.PILL_CHANNEL);
    expect(preload).not.toMatch(/ipcRenderer\.(send|invoke|sendSync|postMessage)/);
  });
});
