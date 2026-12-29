import { createRequire } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect, vi } from 'vitest';

const require = createRequire(import.meta.url);

interface MenuItem {
  label?: string;
  type?: string;
  checked?: boolean;
  enabled?: boolean;
  submenu?: MenuItem[];
  click?: (item: { checked: boolean }) => void;
}

interface TrayState {
  status: 'idle' | 'recording' | 'transcribing' | 'loading' | 'inactive';
  note?: string | null;
  vadNote?: string | null;
  models: { id: string; label: string; installed: boolean; active: boolean; selectable: boolean }[];
  settings: { language: string; vad: boolean; removeFillers: boolean;
    unloadAfterIdle: boolean;
    showRecordingPill: boolean;
    pillPosition?: string;
  };
  languages: string[];
  recent: { text: string }[];
  historyCount?: number;
  canCancel?: boolean;
}

interface Actions {
  onOpen: () => void;
  onSelectModel: (id: string) => void;
  onSelectLanguage: (code: string) => void;
  onToggle: (key: string, value: boolean) => void;
  onCopyRecent: (text: string) => void;
  onCancel: () => void;
  onClearHistory: () => void;
  onMovePill: () => void;
  onQuit: () => void;
}

interface TrayModule {
  STATES: string[];
  STATUS_LABELS: Record<string, string>;
  RECENT_LABEL_LENGTH: number;
  recentLabel(text: string): string;
  resolveTrayState(input: {
    dictation: string;
    modelStatus: string;
    shortcutActive?: boolean;
  }): string;
  buildTrayMenu(state: TrayState, actions: Actions): MenuItem[];
  buildTrayState(input: {
    dictation: string;
    modelStatus: string;
    modelMessage?: string;
    catalog: {
      activeModelId: string;
      models: {
        modelId: string;
        displayName: string;
        kind: string;
        status: string;
        languages?: string[];
      }[];
    };
    settings: TrayState['settings'];
    vadNote: string | null;
    recent: { text: string }[];
    historyCount?: number;
    accessibilityMissing: boolean;
    shortcutActive?: boolean;
    accelerator?: string;
    mac?: boolean;
  }): TrayState;
  createTray(deps: {
    Tray: new (image: unknown) => FakeTray;
    Menu: { buildFromTemplate: (template: MenuItem[]) => unknown };
    nativeImage: { createFromPath: (path: string) => unknown };
    assetsDir: string;
    getState: () => TrayState;
    actions: Actions;
  }): { refresh(): void; destroy(): void; isCreated(): boolean };
}

interface FakeTray {
  setImage: (image: unknown) => void;
  setToolTip: (text: string) => void;
  setContextMenu: (menu: unknown) => void;
  destroy: () => void;
}

const tray = require('../../electron/tray.cjs') as TrayModule;

function baseState(overrides: Partial<TrayState> = {}): TrayState {
  return {
    status: 'idle',
    models: [
      { id: 'parakeet', label: 'Parakeet', installed: true, active: true, selectable: true },
      { id: 'whisper', label: 'Whisper Small', installed: false, active: false, selectable: true },
      { id: 'nemotron', label: 'Nemotron', installed: true, active: false, selectable: false },
    ],
    settings: { language: 'auto', vad: true, removeFillers: false,
      unloadAfterIdle: true,
      showRecordingPill: true,
    },
    languages: ['auto', 'es', 'en', 'ca'],
    recent: [],
    ...overrides,
  };
}

function actions(): Actions {
  return {
    onOpen: vi.fn(),
    onSelectModel: vi.fn(),
    onSelectLanguage: vi.fn(),
    onToggle: vi.fn(),
    onCopyRecent: vi.fn(),
    onCancel: vi.fn(),
    onClearHistory: vi.fn(),
    onMovePill: vi.fn(),
    onQuit: vi.fn(),
  };
}

function find(menu: MenuItem[], label: string): MenuItem {
  const item = menu.find((entry) => entry.label === label);
  if (!item) throw new Error(`no menu item ${label}`);
  return item;
}

describe('the tray icon state', () => {
  it('shows what the recorder does when the model is ready', () => {
    expect(tray.resolveTrayState({ dictation: 'idle', modelStatus: 'ready' })).toBe('idle');
    expect(tray.resolveTrayState({ dictation: 'recording', modelStatus: 'ready' })).toBe('recording');
    expect(tray.resolveTrayState({ dictation: 'transcribing', modelStatus: 'ready' })).toBe(
      'transcribing'
    );
  });

  it('shows loading while the model loads or verifies, over everything else', () => {
    expect(tray.resolveTrayState({ dictation: 'idle', modelStatus: 'loading' })).toBe('loading');
    expect(tray.resolveTrayState({ dictation: 'recording', modelStatus: 'verifying' })).toBe('loading');
  });

  it('shows inactive when the shortcut is off and nothing else is going on', () => {
    expect(
      tray.resolveTrayState({ dictation: 'idle', modelStatus: 'ready', shortcutActive: false })
    ).toBe('inactive');
    expect(tray.resolveTrayState({ dictation: 'idle', modelStatus: 'ready', shortcutActive: true })).toBe(
      'idle'
    );
    expect(tray.resolveTrayState({ dictation: 'idle', modelStatus: 'ready' })).toBe('idle');
  });

  it('keeps loading, recording and transcribing over inactive', () => {
    const off = { shortcutActive: false };
    expect(tray.resolveTrayState({ dictation: 'idle', modelStatus: 'loading', ...off })).toBe('loading');
    expect(tray.resolveTrayState({ dictation: 'recording', modelStatus: 'ready', ...off })).toBe(
      'recording'
    );
    expect(tray.resolveTrayState({ dictation: 'transcribing', modelStatus: 'ready', ...off })).toBe(
      'transcribing'
    );
  });

  it('lists inactive among the states', () => {
    expect(tray.STATES).toContain('inactive');
  });

  it('has a template icon file for every state, in both sizes', () => {
    for (const state of tray.STATES) {
      for (const suffix of ['', '@2x']) {
        const file = join(__dirname, '../../electron/assets', `tray-${state}Template${suffix}.png`);
        expect(existsSync(file), file).toBe(true);
      }
    }
  });

  it('has a status text for every state', () => {
    for (const state of tray.STATES) expect(tray.STATUS_LABELS[state]).toBeTruthy();
  });
});

describe('the tray state', () => {
  const catalog = {
    activeModelId: 'a',
    models: [
      { modelId: 'a', displayName: 'Model A', kind: 'offline', status: 'ready', languages: ['auto', 'es', 'en'] },
      { modelId: 'b', displayName: 'Model B', kind: 'offline', status: 'not-installed', languages: ['auto', 'es', 'en', 'ca'] },
      { modelId: 'c', displayName: 'Model C', kind: 'streaming', status: 'installed', languages: ['auto', 'es'] },
    ],
  };
  const input = {
    dictation: 'idle',
    modelStatus: 'ready',
    catalog,
    settings: baseState().settings,
    vadNote: null,
    recent: [{ text: 'hola' }],
    accessibilityMissing: false,
  };

  it('maps the catalog to menu models', () => {
    const state = tray.buildTrayState(input);

    expect(state.models).toEqual([
      { id: 'a', label: 'Model A', installed: true, active: true, selectable: true },
      { id: 'b', label: 'Model B', installed: false, active: false, selectable: true },
      { id: 'c', label: 'Model C', installed: true, active: false, selectable: false },
    ]);
    expect(state.status).toBe('idle');
    expect(state.note).toBeNull();
    expect(state.recent).toEqual([{ text: 'hola' }]);
  });

  it('offers the languages of the active model, and follows a model change', () => {
    expect(tray.buildTrayState(input).languages).toEqual(['auto', 'es', 'en']);

    const whisper = tray.buildTrayState({ ...input, catalog: { ...catalog, activeModelId: 'b' } });
    expect(whisper.languages).toEqual(['auto', 'es', 'en', 'ca']);
  });

  it('offers only auto when the active model lists no languages', () => {
    const bare = {
      activeModelId: 'a',
      models: [{ modelId: 'a', displayName: 'Model A', kind: 'offline', status: 'ready' }],
    };

    expect(tray.buildTrayState({ ...input, catalog: bare }).languages).toEqual(['auto']);
  });

  it('puts the model problem in the status line before the permission', () => {
    const failed = tray.buildTrayState({
      ...input,
      modelStatus: 'error',
      modelMessage: 'The model is incomplete',
      accessibilityMissing: true,
    });
    expect(failed.note).toBe('The model is incomplete');

    const downloading = tray.buildTrayState({ ...input, modelStatus: 'downloading' });
    expect(downloading.note).toBe('Downloading the model');
  });

  it('tells the user when Accessibility is missing', () => {
    expect(tray.buildTrayState({ ...input, accessibilityMissing: true }).note).toBe(
      'Allow Accessibility to paste'
    );
  });

  it.each([
    ['Fn', true, 'Fn is not active'],
    ['RightAlt', true, 'Right Alt is not active'],
    ['CommandOrControl+Shift+Space', true, 'Cmd + Shift + Space is not active'],
    ['Alt+K', true, 'Option + K is not active'],
    ['CommandOrControl+Shift+Space', false, 'Ctrl + Shift + Space is not active'],
  ])('says the shortcut %s is not active (mac: %s)', (accelerator, mac, note) => {
    const state = tray.buildTrayState({ ...input, shortcutActive: false, accelerator, mac });

    expect(state.status).toBe('inactive');
    expect(state.note).toBe(note);
  });

  it('adds no note and keeps idle while the shortcut is active', () => {
    const state = tray.buildTrayState({ ...input, shortcutActive: true, accelerator: 'Fn' });

    expect(state.status).toBe('idle');
    expect(state.note).toBeNull();
  });

  it('puts the inactive shortcut before the Accessibility note', () => {
    const state = tray.buildTrayState({
      ...input,
      shortcutActive: false,
      accelerator: 'Fn',
      accessibilityMissing: true,
    });

    expect(state.note).toBe('Fn is not active');
  });

  it('keeps the model notes over the inactive shortcut', () => {
    const failed = tray.buildTrayState({
      ...input,
      shortcutActive: false,
      accelerator: 'Fn',
      modelStatus: 'error',
      modelMessage: 'The model is incomplete',
    });
    expect(failed.note).toBe('The model is incomplete');

    const downloading = tray.buildTrayState({
      ...input,
      shortcutActive: false,
      accelerator: 'Fn',
      modelStatus: 'downloading',
    });
    expect(downloading.note).toBe('Downloading the model');
  });

  it('keeps recording over inactive and still offers Cancel', () => {
    const state = tray.buildTrayState({
      ...input,
      dictation: 'recording',
      shortcutActive: false,
      accelerator: 'Fn',
    });

    expect(state.status).toBe('recording');
    expect(state.canCancel).toBe(true);
  });

  it('counts the full history, never fewer than the recent list', () => {
    expect(tray.buildTrayState({ ...input, historyCount: 40 }).historyCount).toBe(40);
    expect(tray.buildTrayState({ ...input, historyCount: 0 }).historyCount).toBe(1);
    expect(tray.buildTrayState(input).historyCount).toBe(1);
  });

  it('shows loading while the model loads', () => {
    expect(tray.buildTrayState({ ...input, dictation: 'recording', modelStatus: 'loading' }).status).toBe(
      'loading'
    );
  });
});

describe('the tray menu', () => {
  it('starts with a disabled status line and ends with Quit', () => {
    const menu = tray.buildTrayMenu(baseState({ status: 'recording' }), actions());

    expect(menu[0]).toEqual({ label: 'Recording...', enabled: false });
    expect(menu[menu.length - 1].label).toBe('Quit dotanote');
  });

  it('appends a note to the status line', () => {
    const menu = tray.buildTrayMenu(baseState({ note: 'Accessibility missing' }), actions());
    expect(menu[0].label).toBe('Ready - Accessibility missing');
  });

  it('opens the window and quits through the actions', () => {
    const handlers = actions();
    const menu = tray.buildTrayMenu(baseState(), handlers);

    find(menu, 'Open dotanote').click?.({ checked: false });
    find(menu, 'Quit dotanote').click?.({ checked: false });

    expect(handlers.onOpen).toHaveBeenCalledTimes(1);
    expect(handlers.onQuit).toHaveBeenCalledTimes(1);
  });

  it('lists the models as radio items, marks the active one and disables the unselectable', () => {
    const handlers = actions();
    const submenu = find(tray.buildTrayMenu(baseState(), handlers), 'Model').submenu;

    expect(submenu.map((item) => [item.label, item.checked, item.enabled, item.type])).toEqual([
      ['Parakeet', true, true, 'radio'],
      ['Whisper Small (downloads on first use)', false, true, 'radio'],
      ['Nemotron', false, false, 'radio'],
    ]);

    submenu[1].click?.({ checked: true });
    expect(handlers.onSelectModel).toHaveBeenCalledWith('whisper');
  });

  it('offers only auto, Spanish and English for a model without Catalan', () => {
    const state = baseState({ languages: ['auto', 'es', 'en'] });
    const submenu = find(tray.buildTrayMenu(state, actions()), 'Language').submenu ?? [];

    expect(submenu.map((item) => item.label)).toEqual(['Auto-detect', 'Spanish', 'English']);
  });

  it('offers auto, Spanish, English and Catalan with the current one checked', () => {
    const handlers = actions();
    const state = baseState({ settings: { ...baseState().settings, language: 'es' } });
    const submenu = find(tray.buildTrayMenu(state, handlers), 'Language').submenu;

    expect(submenu.map((item) => [item.label, item.checked])).toEqual([
      ['Auto-detect', false],
      ['Spanish', true],
      ['English', false],
      ['Catalan', false],
    ]);

    submenu[3].click?.({ checked: true });
    expect(handlers.onSelectLanguage).toHaveBeenCalledWith('ca');
  });

  it('shows the four toggles with their state and reports the new value', () => {
    const handlers = actions();
    const menu = tray.buildTrayMenu(baseState(), handlers);

    const vad = find(menu, 'Voice detection (VAD)');
    const fillers = find(menu, 'Remove filler words');
    const unload = find(menu, 'Unload model after 5 min idle');
    const pill = find(menu, 'Show recording pill');

    expect([vad.checked, fillers.checked, unload.checked, pill.checked]).toEqual([
      true,
      false,
      true,
      true,
    ]);

    vad.click?.({ checked: false });
    fillers.click?.({ checked: true });
    unload.click?.({ checked: false });
    pill.click?.({ checked: false });

    expect(handlers.onToggle).toHaveBeenNthCalledWith(1, 'vad', false);
    expect(handlers.onToggle).toHaveBeenNthCalledWith(2, 'removeFillers', true);
    expect(handlers.onToggle).toHaveBeenNthCalledWith(3, 'unloadAfterIdle', false);
    expect(handlers.onToggle).toHaveBeenNthCalledWith(4, 'showRecordingPill', false);
  });

  it('offers to move the recording pill, right after the toggle, and opens the chooser', () => {
    const handlers = actions();
    const menu = tray.buildTrayMenu(baseState(), handlers);
    const labels = menu.map((item) => item.label);

    const move = find(menu, 'Move recording pill\u2026');
    expect(labels.indexOf(move.label)).toBe(labels.indexOf('Show recording pill') + 1);
    expect(move.type).toBeUndefined();
    expect(move.enabled).not.toBe(false);

    move.click?.({ checked: false });
    expect(handlers.onMovePill).toHaveBeenCalledTimes(1);
    expect(handlers.onToggle).not.toHaveBeenCalled();
  });

  it('keeps the move item available while the pill is turned off, so it can be set up first', () => {
    const menu = tray.buildTrayMenu(
      baseState({ settings: { ...baseState().settings, showRecordingPill: false } }),
      actions()
    );

    expect(find(menu, 'Move recording pill\u2026').enabled).not.toBe(false);
  });

  it('shows the voice detection note only while voice detection is on', () => {
    const note = 'Voice detection model missing';
    const on = tray.buildTrayMenu(baseState({ vadNote: note }), actions());
    expect(find(on, note).enabled).toBe(false);

    const off = tray.buildTrayMenu(
      baseState({ vadNote: note, settings: { ...baseState().settings, vad: false } }),
      actions()
    );
    expect(off.some((item) => item.label === note)).toBe(false);
  });

  it('says there is nothing to copy when no transcription exists', () => {
    const submenu = find(tray.buildTrayMenu(baseState(), actions()), 'Recent transcriptions')
      .submenu;

    expect(submenu).toEqual([{ label: 'No transcriptions yet', enabled: false }]);
  });

  it('lists the recent transcriptions on one line and copies the full text on click', () => {
    const handlers = actions();
    const long = `${'word '.repeat(30)}\nsecond line`;
    const state = baseState({ recent: [{ text: 'hola mundo' }, { text: long }] });

    const submenu = find(tray.buildTrayMenu(state, handlers), 'Recent transcriptions')
      .submenu;

    expect(submenu[0].label).toBe('hola mundo');
    expect(submenu[1].label).toHaveLength(tray.RECENT_LABEL_LENGTH);
    expect(submenu[1].label).not.toMatch(/\n/);
    expect(submenu[1].label?.endsWith('...')).toBe(true);

    submenu[1].click?.({ checked: false });
    expect(handlers.onCopyRecent).toHaveBeenCalledWith(long);
  });
});

describe('the clear history item', () => {
  function clearItem(state: TrayState, handlers = actions()) {
    return find(tray.buildTrayMenu(state, handlers), 'Clear all history\u2026');
  }

  it('sits right below Recent transcriptions and above Quit', () => {
    const menu = tray.buildTrayMenu(baseState({ historyCount: 3 }), actions());
    const labels = menu.map((item) => item.label);
    const recent = labels.indexOf('Recent transcriptions');

    expect(labels[recent + 1]).toBe('Clear all history\u2026');
    expect(labels.indexOf('Quit dotanote')).toBeGreaterThan(recent + 1);
  });

  it('is disabled when there is nothing to clear', () => {
    expect(clearItem(baseState({ historyCount: 0 })).enabled).toBe(false);
    expect(clearItem(baseState()).enabled).toBe(false);
  });

  it('is enabled when the full history has entries even if the recent list is empty', () => {
    expect(clearItem(baseState({ historyCount: 12 })).enabled).toBe(true);
  });

  it('asks the main process to clear when clicked', () => {
    const handlers = actions();
    clearItem(baseState({ historyCount: 2 }), handlers).click?.({ checked: false });

    expect(handlers.onClearHistory).toHaveBeenCalledTimes(1);
  });
});

describe('the tray item', () => {
  function setup(state: TrayState) {
    const instances: {
      image: unknown;
      setImage: ReturnType<typeof vi.fn>;
      setToolTip: ReturnType<typeof vi.fn>;
      setContextMenu: ReturnType<typeof vi.fn>;
      destroy: ReturnType<typeof vi.fn>;
    }[] = [];

    class FakeTrayImpl {
      setImage = vi.fn();
      setToolTip = vi.fn();
      setContextMenu = vi.fn();
      destroy = vi.fn();
      constructor(public image: unknown) {
        instances.push(this);
      }
    }

    const setTemplateImage = vi.fn();
    const createFromPath = vi.fn((file: string) => ({ file, setTemplateImage }));
    const buildFromTemplate = vi.fn((template: MenuItem[]) => ({ template }));
    let current = state;

    const item = tray.createTray({
      Tray: FakeTrayImpl,
      Menu: { buildFromTemplate },
      nativeImage: { createFromPath },
      assetsDir: '/assets',
      getState: () => current,
      actions: actions(),
    });

    return { item, instances, createFromPath, setTemplateImage, buildFromTemplate, set: (next: TrayState) => (current = next) };
  }

  it('creates the item with the icon of the state and a menu', () => {
    const { item, instances, createFromPath, setTemplateImage, buildFromTemplate } = setup(baseState());

    expect(item.isCreated()).toBe(false);
    item.refresh();

    expect(item.isCreated()).toBe(true);
    expect(createFromPath).toHaveBeenCalledWith('/assets/tray-idleTemplate.png');
    expect(setTemplateImage).toHaveBeenCalledWith(true);
    expect(instances).toHaveLength(1);
    expect(instances[0].setToolTip).toHaveBeenCalledWith('dotanote - Ready');
    expect(buildFromTemplate).toHaveBeenCalledTimes(1);
    expect(instances[0].setContextMenu).toHaveBeenCalledTimes(1);
  });

  it('draws the inactive icon and says so in the status line', () => {
    const { item, instances, createFromPath, buildFromTemplate } = setup(
      baseState({ status: 'inactive', note: 'Fn is not active' })
    );
    item.refresh();

    expect(createFromPath).toHaveBeenCalledWith('/assets/tray-inactiveTemplate.png');
    expect(instances[0].setToolTip).toHaveBeenCalledWith('dotanote - Not ready');
    const menu = buildFromTemplate.mock.calls[0][0];
    expect(menu[0]).toEqual({ label: 'Not ready - Fn is not active', enabled: false });
  });

  it('updates the same item instead of creating another one', () => {
    const { item, instances, createFromPath, set } = setup(baseState());
    item.refresh();

    set(baseState({ status: 'recording' }));
    item.refresh();

    expect(instances).toHaveLength(1);
    expect(createFromPath).toHaveBeenLastCalledWith('/assets/tray-recordingTemplate.png');
    expect(instances[0].setImage).toHaveBeenCalledTimes(1);
    expect(instances[0].setToolTip).toHaveBeenLastCalledWith('dotanote - Recording...');
  });

  it('destroys the item and can create it again', () => {
    const { item, instances } = setup(baseState());
    item.refresh();
    item.destroy();

    expect(instances[0].destroy).toHaveBeenCalledTimes(1);
    expect(item.isCreated()).toBe(false);

    item.refresh();
    expect(instances).toHaveLength(2);
  });
});

describe('the tray menu extras', () => {
  it('offers Copy Last Transcript right after Open, disabled when there is no transcript', () => {
    const menu = tray.buildTrayMenu(baseState(), actions());
    const labels = menu.map((entry) => entry.label);

    expect(find(menu, 'Copy Last Transcript').enabled).toBe(false);
    expect(labels.indexOf('Copy Last Transcript')).toBeLessThan(labels.indexOf('Model'));
  });

  it('copies the newest transcript, in full, when there is one', () => {
    const handlers = actions();
    const long = 'a very long transcript '.repeat(10).trim();
    const menu = tray.buildTrayMenu(
      baseState({ recent: [{ text: long }, { text: 'older' }] }),
      handlers
    );
    const item = find(menu, 'Copy Last Transcript');

    expect(item.enabled).not.toBe(false);
    item.click?.({ checked: false });

    expect(handlers.onCopyRecent).toHaveBeenCalledTimes(1);
    expect(handlers.onCopyRecent).toHaveBeenCalledWith(long);
  });

  it.each(['recording', 'transcribing'] as const)('shows Cancel while %s', (status) => {
    const handlers = actions();
    const menu = tray.buildTrayMenu(baseState({ status, canCancel: true }), handlers);

    find(menu, 'Cancel').click?.({ checked: false });

    expect(handlers.onCancel).toHaveBeenCalledTimes(1);
  });

  it('hides Cancel when nothing is recording or transcribing', () => {
    const menu = tray.buildTrayMenu(baseState({ canCancel: false }), actions());
    expect(menu.some((entry) => entry.label === 'Cancel')).toBe(false);
    expect(menu.some((entry) => entry.label === 'Cancel')).toBe(false);
  });

  it('keeps Cancel while busy even if the model icon shows loading', () => {
    const state = tray.buildTrayState({
      dictation: 'recording',
      modelStatus: 'loading',
      catalog: { activeModelId: 'a', models: [] },
      settings: baseState().settings,
      vadNote: null,
      recent: [],
      accessibilityMissing: false,
    });

    expect(state.status).toBe('loading');
    expect(state.canCancel).toBe(true);
  });

  it.each([
    ['idle', false],
    ['recording', true],
    ['transcribing', true],
  ])('derives canCancel for %s', (dictation, expected) => {
    const state = tray.buildTrayState({
      dictation,
      modelStatus: 'ready',
      catalog: { activeModelId: 'a', models: [] },
      settings: baseState().settings,
      vadNote: null,
      recent: [],
      accessibilityMissing: false,
    });

    expect(state.canCancel).toBe(expected);
  });

  it('keeps the existing items', () => {
    const menu = tray.buildTrayMenu(baseState({ recent: [{ text: 'hola' }] }), actions());
    for (const label of ['Open dotanote', 'Model', 'Language', 'Recent transcriptions', 'Quit dotanote']) {
      expect(find(menu, label)).toBeTruthy();
    }
  });
});

describe('the tray wiring in the main process', () => {
  const main = readFileSync(join(__dirname, '../../electron/main.cjs'), 'utf8');

  function bodyOf(start: string): string {
    const from = main.indexOf(start);
    expect(from, `${start} exists`).toBeGreaterThanOrEqual(0);
    const rest = main.slice(from + start.length);
    return rest.slice(0, rest.search(/\n\}/));
  }

  it('gives the tray the shortcut state and its key', () => {
    const state = bodyOf('function getTrayState() {');
    expect(state).toContain('shortcutActive: dictationController.isActive(dictationSettings.accelerator)');
    expect(state).toContain('accelerator: dictationSettings.accelerator');
    expect(state).toContain('mac: process.platform');
  });

  it('refreshes the tray whenever the window is told about the dictation state', () => {
    expect(bodyOf('function publishDictationState() {')).toContain('refreshTray()');
  });
});
