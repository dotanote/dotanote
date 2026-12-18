import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';

const require = createRequire(import.meta.url);

type PillPosition =
  | 'bottom-left'
  | 'bottom-center'
  | 'bottom-right'
  | 'top-left'
  | 'top-center'
  | 'top-right';

interface Bounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface Slot extends Bounds {
  position: PillPosition;
}

interface CapsuleSample {
  language: string;
  timer: string;
  bars: number[];
  hint: string;
}

interface Layout {
  sample: CapsuleSample;
  current: PillPosition;
  slots: Slot[];
}

interface ChooserWindow {
  send(layout: Layout): void;
  setBounds(bounds: Bounds): void;
  showInactive(): void;
  owns(sender: unknown): boolean;
  destroy(): void;
  isDestroyed(): boolean;
}

interface FakeBrowserWindow {
  options: Record<string, unknown>;
  loaded: string | null;
  calls: string[];
  sent: { channel: string; payload: unknown }[];
  webContents: object;
  show: Mock;
  focus: Mock;
  finishLoad(): void;
}

interface ChooserModule {
  CHOOSER_LAYOUT_CHANNEL: string;
  CHOOSER_CHOOSE_CHANNEL: string;
  CHOOSER_CANCEL_CHANNEL: string;
  CHOOSER_TIMEOUT_MS: number;
  buildChooserLayout(workArea: Bounds, current: unknown, language?: string): Layout;
  parseChooserChoice(payload: unknown): { ok: true; position: PillPosition } | { ok: false };
  buildChooserWindowOptions(input: { platform: string; preload: string }): Record<string, unknown>;
  createChooserWindow(input: {
    BrowserWindow: new (options: Record<string, unknown>) => FakeBrowserWindow;
    platform: string;
    preload: string;
    page: string;
  }): ChooserWindow;
  createPillChooser(input: {
    createWindow: () => ChooserWindow;
    getWorkArea: () => Bounds;
    getPosition: () => PillPosition;
    getLanguage?: () => string;
    getDictationState: () => string;
    onChoose: (position: PillPosition) => void;
    registerEscape?: (onEscape: () => void) => () => void;
    timeoutMs?: number;
  }): {
    open(): boolean;
    isOpen(): boolean;
    handleChoose(sender: unknown, payload: unknown): void;
    handleCancel(sender: unknown, ...extra: unknown[]): void;
    syncDictation(state: string): void;
    destroy(): void;
  };
}

interface PillModule {
  PILL_BAR_COUNT: number;
  PILL_BAR_MIN_PX: number;
  PILL_BAR_MAX_PX: number;
  buildPillView(input: { state: string; elapsedMs?: number; language?: string }): {
    language: string;
    timer: string;
  };
  PILL_POSITIONS: PillPosition[];
  DEFAULT_PILL_POSITION: PillPosition;
  computePillBounds(workArea: Bounds, position?: string): Bounds;
}

const chooser = require('../../electron/pill-chooser.cjs') as ChooserModule;
const pill = require('../../electron/recording-pill.cjs') as PillModule;

const workArea = { x: 100, y: 25, width: 1440, height: 800 };

describe('buildChooserLayout', () => {
  it('has one slot per position, in the pill order, in work area coordinates', () => {
    const layout = chooser.buildChooserLayout(workArea, 'top-left');

    expect(layout.slots.map((slot) => slot.position)).toEqual(pill.PILL_POSITIONS);
    for (const slot of layout.slots) {
      const real = pill.computePillBounds(workArea, slot.position);
      expect(slot).toEqual({
        position: slot.position,
        x: real.x - workArea.x,
        y: real.y - workArea.y,
        width: real.width,
        height: real.height,
      });
    }
  });

  it('marks the current position', () => {
    expect(chooser.buildChooserLayout(workArea, 'bottom-right').current).toBe('bottom-right');
  });

  it('carries a sample that looks like the recording pill: language, timer, level bars and Esc', () => {
    const layout = chooser.buildChooserLayout(workArea, 'bottom-right', 'es');
    const recording = pill.buildPillView({ state: 'recording', elapsedMs: 3000, language: 'es' });

    expect(layout.sample).toMatchObject({ language: 'ES', timer: '0:03', hint: 'Esc' });
    expect(layout.sample.bars).toHaveLength(pill.PILL_BAR_COUNT);
    expect(layout.sample.language).toBe(recording.language);
    expect(layout.sample.timer).toBe(recording.timer);
    for (const height of layout.sample.bars) {
      expect(height).toBeGreaterThanOrEqual(pill.PILL_BAR_MIN_PX);
      expect(height).toBeLessThanOrEqual(pill.PILL_BAR_MAX_PX);
    }
  });

  it('shows AUTO when no language is given', () => {
    expect(chooser.buildChooserLayout(workArea, 'top-left').sample.language).toBe('AUTO');
  });

  it('falls back to the default position when the current one is unknown', () => {
    expect(chooser.buildChooserLayout(workArea, 'middle').current).toBe('bottom-center');
    expect(chooser.buildChooserLayout(workArea, undefined).current).toBe('bottom-center');
  });

  it('keeps every slot inside the window, so each placeholder can be reached', () => {
    const layout = chooser.buildChooserLayout(workArea, 'bottom-center');

    for (const slot of layout.slots) {
      expect(slot.x).toBeGreaterThanOrEqual(0);
      expect(slot.y).toBeGreaterThanOrEqual(0);
      expect(slot.x + slot.width).toBeLessThanOrEqual(workArea.width);
      expect(slot.y + slot.height).toBeLessThanOrEqual(workArea.height);
    }
  });
});

describe('parseChooserChoice', () => {
  it.each(pill.PILL_POSITIONS)('accepts %s', (position) => {
    expect(chooser.parseChooserChoice({ position })).toEqual({ ok: true, position });
  });

  it.each([
    undefined,
    null,
    'top-left',
    7,
    [],
    {},
    { position: 'middle' },
    { position: 'TOP-LEFT' },
    { position: 3 },
    { position: null },
    { position: ['top-left'] },
    { position: 'top-left', extra: true },
    { pos: 'top-left' },
  ])('rejects %j', (payload) => {
    expect(chooser.parseChooserChoice(payload)).toEqual({ ok: false });
  });
});

describe('buildChooserWindowOptions', () => {
  const options = chooser.buildChooserWindowOptions({ platform: 'darwin', preload: '/app/c.cjs' });

  it('never takes focus and does not show on creation', () => {
    expect(options).toMatchObject({
      show: false,
      focusable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      acceptFirstMouse: true,
    });
  });

  it('is a transparent frameless window that cannot be moved, resized or made full screen', () => {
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
  });

  it('is isolated and sandboxed with only its own preload', () => {
    expect(options.webPreferences).toMatchObject({
      preload: '/app/c.cjs',
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      nodeIntegrationInWorker: false,
      webSecurity: true,
    });
  });

  it('is a panel on macOS only', () => {
    expect(options.type).toBe('panel');
    expect(
      chooser.buildChooserWindowOptions({ platform: 'linux', preload: '/p.cjs' }).type
    ).toBeUndefined();
  });
});

class FakeWindow implements FakeBrowserWindow {
  static instances: FakeWindow[] = [];

  options: Record<string, unknown>;
  loaded: string | null = null;
  calls: string[] = [];
  sent: { channel: string; payload: unknown }[] = [];
  loadListeners: (() => void)[] = [];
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
    FakeWindow.instances.push(this);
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

describe('createChooserWindow', () => {
  beforeEach(() => {
    FakeWindow.instances = [];
  });

  function create() {
    const wrapper = chooser.createChooserWindow({
      BrowserWindow: FakeWindow,
      platform: 'darwin',
      preload: '/app/electron/overlay/chooser-preload.cjs',
      page: '/app/electron/overlay/chooser.html',
    });
    return { wrapper, fake: FakeWindow.instances[0] };
  }

  it('loads the local page above everything, on every space, and takes mouse events', () => {
    const { fake } = create();

    expect(fake.loaded).toBe('/app/electron/overlay/chooser.html');
    expect(fake.calls).toContain('setAlwaysOnTop:[true,"screen-saver"]');
    expect(fake.calls.some((call) => call.startsWith('setVisibleOnAllWorkspaces'))).toBe(true);
    expect(fake.calls.some((call) => call.startsWith('setIgnoreMouseEvents'))).toBe(false);
    expect(fake.options.webPreferences).toMatchObject({ sandbox: true, contextIsolation: true });
  });

  it('holds the layout until the page has loaded', () => {
    const { wrapper, fake } = create();
    const layout = chooser.buildChooserLayout(workArea, 'top-center');

    wrapper.send(layout);
    expect(fake.sent).toEqual([]);

    fake.finishLoad();
    expect(fake.sent).toEqual([{ channel: chooser.CHOOSER_LAYOUT_CHANNEL, payload: layout }]);
  });

  it('shows without activating and never focuses', () => {
    const { wrapper, fake } = create();

    wrapper.setBounds(workArea);
    wrapper.showInactive();
    wrapper.destroy();

    expect(fake.calls).toEqual(expect.arrayContaining(['showInactive', 'destroy']));
    expect(fake.show).not.toHaveBeenCalled();
    expect(fake.focus).not.toHaveBeenCalled();
  });

  it('recognises its own page as the sender and nobody else', () => {
    const { wrapper, fake } = create();

    expect(wrapper.owns(fake.webContents)).toBe(true);
    expect(wrapper.owns({})).toBe(false);
    expect(wrapper.owns(null)).toBe(false);
    expect(wrapper.owns(undefined)).toBe(false);
  });
});

function fakeChooserWindow() {
  const events: string[] = [];
  const layouts: Layout[] = [];
  const sender = { id: 'chooser-page' };
  let destroyed = false;
  const window: ChooserWindow & { show: Mock; focus: Mock } = {
    send: (layout) => {
      layouts.push(layout);
      events.push(`layout:${layout.current}`);
    },
    setBounds: (bounds) => events.push(`bounds:${bounds.x},${bounds.y},${bounds.width},${bounds.height}`),
    showInactive: () => events.push('showInactive'),
    owns: (candidate) => candidate === sender,
    destroy: () => {
      destroyed = true;
      events.push('destroy');
    },
    isDestroyed: () => destroyed,
    show: vi.fn(),
    focus: vi.fn(),
  };
  return { window, events, layouts, sender, destroyExternally: () => (destroyed = true) };
}

describe('the pill chooser', () => {
  let current: ReturnType<typeof fakeChooserWindow>;
  let createWindow: Mock<() => ChooserWindow>;
  let onChoose: Mock<(position: PillPosition) => void>;
  let position: PillPosition;
  let dictation: string;
  let release: Mock<() => void>;
  let registerEscape: Mock<(onEscape: () => void) => () => void>;
  let escape: () => void;
  let controller: ReturnType<ChooserModule['createPillChooser']>;

  beforeEach(() => {
    vi.useFakeTimers();
    current = fakeChooserWindow();
    createWindow = vi.fn<() => ChooserWindow>(() => current.window);
    onChoose = vi.fn<(position: PillPosition) => void>();
    position = 'bottom-center';
    dictation = 'idle';
    release = vi.fn<() => void>();
    escape = () => undefined;
    registerEscape = vi.fn((onEscape: () => void) => {
      escape = onEscape;
      return release;
    });
    controller = chooser.createPillChooser({
      createWindow,
      getWorkArea: () => workArea,
      getPosition: () => position,
      getDictationState: () => dictation,
      onChoose,
      registerEscape,
    });
  });

  afterEach(() => {
    controller.destroy();
    vi.useRealTimers();
  });

  it('has no window until it is opened', () => {
    expect(createWindow).not.toHaveBeenCalled();
    expect(controller.isOpen()).toBe(false);
  });

  it('draws the samples with the language of the settings', () => {
    controller.destroy();
    controller = chooser.createPillChooser({
      createWindow,
      getWorkArea: () => workArea,
      getPosition: () => position,
      getLanguage: () => 'en',
      getDictationState: () => dictation,
      onChoose,
      registerEscape,
    });

    controller.open();

    expect(current.layouts[0].sample.language).toBe('EN');
  });

  it('opens one window over the work area with the six samples and the current one marked', () => {
    position = 'top-right';

    expect(controller.open()).toBe(true);

    expect(createWindow).toHaveBeenCalledTimes(1);
    expect(current.events).toEqual([
      `bounds:${workArea.x},${workArea.y},${workArea.width},${workArea.height}`,
      'layout:top-right',
      'showInactive',
    ]);
    expect(current.layouts[0]).toEqual(chooser.buildChooserLayout(workArea, 'top-right'));
    expect(controller.isOpen()).toBe(true);
  });

  it('never shows or focuses the window, so the target app keeps the keyboard', () => {
    controller.open();
    controller.handleChoose(current.sender, { position: 'top-left' });

    expect(current.window.show).not.toHaveBeenCalled();
    expect(current.window.focus).not.toHaveBeenCalled();
  });

  it('does not open a second window while one is open', () => {
    controller.open();

    expect(controller.open()).toBe(false);

    expect(createWindow).toHaveBeenCalledTimes(1);
  });

  describe('choosing', () => {
    beforeEach(() => controller.open());

    it('reports the chosen position and closes the window', () => {
      controller.handleChoose(current.sender, { position: 'top-left' });

      expect(onChoose).toHaveBeenCalledTimes(1);
      expect(onChoose).toHaveBeenCalledWith('top-left');
      expect(current.events.at(-1)).toBe('destroy');
      expect(controller.isOpen()).toBe(false);
    });

    it('closes before it reports, so a failing save cannot leave the overlay on screen', () => {
      onChoose.mockImplementation(() => {
        expect(controller.isOpen()).toBe(false);
        throw new Error('save failed');
      });

      expect(() => controller.handleChoose(current.sender, { position: 'top-left' })).toThrow(
        'save failed'
      );
      expect(current.events.at(-1)).toBe('destroy');
    });

    it('accepts the position that is already current', () => {
      controller.handleChoose(current.sender, { position: 'bottom-center' });

      expect(onChoose).toHaveBeenCalledWith('bottom-center');
      expect(controller.isOpen()).toBe(false);
    });

    it.each([
      undefined,
      null,
      'top-left',
      {},
      { position: 'middle' },
      { position: 5 },
      { position: 'top-left', extra: 1 },
    ])('ignores the payload %j and stays open', (payload) => {
      controller.handleChoose(current.sender, payload);

      expect(onChoose).not.toHaveBeenCalled();
      expect(controller.isOpen()).toBe(true);
    });

    it('ignores a choice from any other page', () => {
      controller.handleChoose({ id: 'main-window' }, { position: 'top-left' });
      controller.handleChoose(null, { position: 'top-left' });

      expect(onChoose).not.toHaveBeenCalled();
      expect(controller.isOpen()).toBe(true);
    });

    it('ignores a choice that arrives after it closed', () => {
      controller.handleChoose(current.sender, { position: 'top-left' });
      controller.handleChoose(current.sender, { position: 'top-right' });

      expect(onChoose).toHaveBeenCalledTimes(1);
    });
  });

  describe('cancelling', () => {
    beforeEach(() => controller.open());

    it('closes and changes nothing when the page reports a click outside', () => {
      controller.handleCancel(current.sender);

      expect(onChoose).not.toHaveBeenCalled();
      expect(current.events.at(-1)).toBe('destroy');
      expect(controller.isOpen()).toBe(false);
    });

    it('ignores a cancel from another page or with extra arguments', () => {
      controller.handleCancel({ id: 'main-window' });
      controller.handleCancel(current.sender, { position: 'top-left' });

      expect(controller.isOpen()).toBe(true);
    });

    it('closes by itself when nobody answers', () => {
      vi.advanceTimersByTime(chooser.CHOOSER_TIMEOUT_MS - 1);
      expect(controller.isOpen()).toBe(true);

      vi.advanceTimersByTime(1);

      expect(controller.isOpen()).toBe(false);
      expect(onChoose).not.toHaveBeenCalled();
    });

    it('does not fire the timeout after a choice', () => {
      controller.handleChoose(current.sender, { position: 'top-left' });
      current.events.length = 0;

      vi.advanceTimersByTime(chooser.CHOOSER_TIMEOUT_MS * 2);

      expect(current.events).toEqual([]);
    });
  });

  describe('the Escape key', () => {
    it('cancels while idle, and is released again on every way of closing', () => {
      controller.open();
      expect(registerEscape).toHaveBeenCalledTimes(1);

      escape();

      expect(controller.isOpen()).toBe(false);
      expect(onChoose).not.toHaveBeenCalled();
      expect(release).toHaveBeenCalledTimes(1);

      controller.open();
      controller.handleChoose(current.sender, { position: 'top-left' });
      expect(release).toHaveBeenCalledTimes(2);

      controller.open();
      controller.handleCancel(current.sender);
      expect(release).toHaveBeenCalledTimes(3);

      controller.open();
      vi.advanceTimersByTime(chooser.CHOOSER_TIMEOUT_MS);
      expect(release).toHaveBeenCalledTimes(4);

      controller.open();
      controller.destroy();
      expect(release).toHaveBeenCalledTimes(5);
    });

    it('is left to the recording while recording, which already owns Escape', () => {
      dictation = 'recording';

      controller.open();

      expect(registerEscape).not.toHaveBeenCalled();
    });
  });

  describe('the dictation state', () => {
    it('closes when a recording it was opened in ends, for example by Esc', () => {
      dictation = 'recording';
      controller.open();

      controller.syncDictation('recording');
      expect(controller.isOpen()).toBe(true);

      controller.syncDictation('idle');
      expect(controller.isOpen()).toBe(false);
      expect(onChoose).not.toHaveBeenCalled();
    });

    it('closes when a recording ends in transcription', () => {
      dictation = 'recording';
      controller.open();

      controller.syncDictation('transcribing');

      expect(controller.isOpen()).toBe(false);
    });

    it('closes when a recording starts while it was open idle, before Esc changes owner', () => {
      controller.open();

      controller.syncDictation('recording');

      expect(controller.isOpen()).toBe(false);
      expect(release).toHaveBeenCalledTimes(1);
    });

    it('ignores a state report while closed', () => {
      expect(() => controller.syncDictation('recording')).not.toThrow();
      expect(createWindow).not.toHaveBeenCalled();
    });
  });

  describe('its lifetime', () => {
    it('creates a fresh window for each time it opens', () => {
      controller.open();
      controller.handleCancel(current.sender);
      const next = fakeChooserWindow();
      createWindow.mockReturnValue(next.window);

      expect(controller.open()).toBe(true);

      expect(createWindow).toHaveBeenCalledTimes(2);
      expect(next.events).toContain('showInactive');
    });

    it('opens again when the window was destroyed from outside', () => {
      controller.open();
      current.destroyExternally();
      expect(controller.isOpen()).toBe(false);

      expect(controller.open()).toBe(true);

      expect(createWindow).toHaveBeenCalledTimes(2);
    });

    it('destroys an open window and stays closed', () => {
      controller.open();

      controller.destroy();

      expect(current.window.isDestroyed()).toBe(true);
      expect(controller.isOpen()).toBe(false);
    });

    it('destroys nothing when it was never opened', () => {
      expect(() => controller.destroy()).not.toThrow();
      expect(createWindow).not.toHaveBeenCalled();
    });
  });
});

describe('the chooser page', () => {
  const overlayDir = join(__dirname, '..', '..', 'electron', 'overlay');
  const html = readFileSync(join(overlayDir, 'chooser.html'), 'utf8');
  const script = readFileSync(join(overlayDir, 'chooser.js'), 'utf8');
  const preload = readFileSync(join(overlayDir, 'chooser-preload.cjs'), 'utf8');

  it('has its own strict content security policy and no inline script or style', () => {
    expect(html).toContain("default-src 'none'; script-src 'self'; style-src 'self'");
    expect(html).not.toMatch(/<script(?![^>]*\bsrc=)/i);
    expect(html).not.toMatch(/<style/i);
    expect(html).not.toMatch(/\sstyle=/i);
    expect(html).toContain('chooser.css');
    expect(html).toContain('capsule.css');
    expect(html).toContain('capsule.js');
    expect(html.indexOf('capsule.js')).toBeLessThan(html.indexOf('chooser.js'));
    expect(html).toContain('chooser.js');
  });

  it('writes text with textContent and never builds markup or evaluates code', () => {
    expect(script).not.toMatch(/innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(|new Function/);
  });

  it('listens for the layout and sends only the choice and the cancel', () => {
    expect(preload).toContain(chooser.CHOOSER_LAYOUT_CHANNEL);
    expect(preload).toContain(chooser.CHOOSER_CHOOSE_CHANNEL);
    expect(preload).toContain(chooser.CHOOSER_CANCEL_CHANNEL);
    expect(preload).not.toMatch(/ipcRenderer\.(invoke|sendSync|postMessage|sendTo|sendToHost)/);
    expect(preload.match(/ipcRenderer\.send\(/g) ?? []).toHaveLength(2);
  });

  it('exposes only the listener and the two senders', () => {
    const exposed =
      /exposeInMainWorld\('dotanoteChooser', \{([\s\S]*?)\n\}\);/.exec(preload)?.[1] ?? '';
    const names = Array.from(exposed.matchAll(/^ {2}(\w+)\(/gm)).map((match) => match[1]);

    expect(names).toEqual(['onLayout', 'choose', 'cancel']);
  });
});
