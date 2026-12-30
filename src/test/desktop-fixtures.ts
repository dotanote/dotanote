import { vi, type Mock } from 'vitest';

import {
  AppSettingsPatch,
  AppSettingsState,
  DesktopModelCatalog,
  DesktopModelCatalogEntry,
  DesktopPermissions,
  DesktopNotice,
  DictationSettingsState,
} from '../types';

export const V3_ID = 'parakeet-tdt-0.6b-v3-int8';
export const ULTRA_ID = 'parakeet-ultra-int8';
export const WHISPER_ID = 'whisper-small-int8';
const NEMOTRON_ID = 'nemotron-3.5-streaming-560ms-int8';

const CC_BY = {
  id: 'CC-BY-4.0',
  name: 'Creative Commons Attribution 4.0 International',
  url: 'https://creativecommons.org/licenses/by/4.0/',
};

export function entry(
  modelId: string,
  displayName: string,
  status: DesktopModelCatalogEntry['status'],
  extra: Partial<DesktopModelCatalogEntry> = {}
): DesktopModelCatalogEntry {
  return {
    modelId,
    displayName,
    kind: 'offline',
    languages: ['auto', 'es', 'en'],
    status,
    sizeBytes: 670 * 1024 * 1024,
    license: { ...CC_BY, attribution: `${displayName} attribution` },
    ...extra,
  };
}

export function catalog(models: DesktopModelCatalogEntry[], activeModelId = V3_ID): DesktopModelCatalog {
  return { defaultModelId: V3_ID, activeModelId, activeModelName: 'active', models };
}

/** Parakeet active, Ultra installed, Whisper Small to download, Nemotron coming soon. */
function defaultCatalog(): DesktopModelCatalog {
  return catalog([
    entry(V3_ID, 'Parakeet v3', 'ready'),
    entry(ULTRA_ID, 'Parakeet Ultra', 'installed'),
    entry(WHISPER_ID, 'Whisper Small', 'not-installed', { languages: ['auto', 'es', 'en', 'ca'] }),
    entry(NEMOTRON_ID, 'Nemotron Streaming', 'not-installed', { kind: 'streaming' }),
  ]);
}

function appSettings(extra: Partial<AppSettingsState> = {}): AppSettingsState {
  return {
    language: 'auto',
    languages: ['auto', 'es', 'en'],
    vad: false,
    removeFillers: false,
    customWords: ['Kubernetes'],
    unloadAfterIdle: false,
    showRecordingPill: true,
    pillPosition: 'bottom-center',
    openAtLogin: false,
    soundFeedback: false,
    vadAvailable: true,
    vadNote: null,
    languageNote: null,
    ...extra,
  };
}

function dictationSettings(extra: Partial<DictationSettingsState> = {}): DictationSettingsState {
  return {
    accelerator: 'Fn',
    pasteIntoFocusedApp: true,
    shortcutMode: 'auto',
    shortcutActive: true,
    ...extra,
  };
}

export interface FakeDesktop {
  /** Every call the window can make, as a mock. */
  bridge: Record<string, Mock<(...args: never[]) => unknown>>;
  emitNotice: (notice: DesktopNotice) => void;
  emitStatus: () => void;
  /** The main process pushes new dictation settings, as it does when the shortcut is lost. */
  emitDictationSettings: (settings: Partial<DictationSettingsState>) => void;
  /** The global shortcut was pressed. */
  emitToggle: () => void;
  state: { catalog: DesktopModelCatalog; app: AppSettingsState; dictation: DictationSettingsState };
}

interface FakeOptions {
  catalog?: DesktopModelCatalog;
  app?: AppSettingsState;
  dictation?: DictationSettingsState;
  permissions?: DesktopPermissions;
  /** The `navigator.platform` of the window; a Mac unless a test says otherwise. */
  platform?: string;
}

/** A preload bridge whose main process keeps the state the window asks for. */
export function installDesktop(options: FakeOptions = {}): FakeDesktop {
  const state = {
    catalog: options.catalog ?? defaultCatalog(),
    app: options.app ?? appSettings(),
    dictation: options.dictation ?? dictationSettings(),
  };
  Object.defineProperty(navigator, 'platform', {
    value: options.platform ?? 'MacIntel',
    configurable: true,
  });
  const noticeListeners = new Set<(notice: DesktopNotice) => void>();
  const statusListeners = new Set<(status: unknown) => void>();
  const dictationListeners = new Set<(settings: DictationSettingsState) => void>();
  const toggleListeners = new Set<() => void>();
  const permissions = options.permissions ?? { microphone: 'granted', accessibility: true };

  const bridge = {
    getModelStatus: vi.fn().mockResolvedValue({ status: 'ready', modelName: 'parakeet' }),
    getModelCatalog: vi.fn(() => Promise.resolve(state.catalog)),
    selectModel: vi.fn(() => Promise.resolve(state.catalog)),
    downloadModel: vi.fn().mockResolvedValue({ status: 'downloading', modelName: 'parakeet' }),
    deleteModel: vi.fn(() => Promise.resolve(state.catalog)),
    getAppInfo: vi.fn().mockResolvedValue({ version: '1.2.3', dataPath: '/Users/me/Library/dotanote' }),
    openDataFolder: vi.fn().mockResolvedValue(undefined),
    onModelStatus: vi.fn((listener: (status: unknown) => void) => {
      statusListeners.add(listener);
      return () => statusListeners.delete(listener);
    }),
    onNotice: vi.fn((listener: (notice: DesktopNotice) => void) => {
      noticeListeners.add(listener);
      return () => noticeListeners.delete(listener);
    }),
    getAppSettings: vi.fn(() => Promise.resolve(state.app)),
    updateAppSettings: vi.fn((patch: AppSettingsPatch) => {
      state.app = { ...state.app, ...patch };
      return Promise.resolve({ settings: state.app });
    }),
    onAppSettingsChanged: vi.fn(() => () => undefined),
    getDictationSettings: vi.fn(() => Promise.resolve(state.dictation)),
    updateDictationSettings: vi.fn((patch: Partial<DictationSettingsState>) => {
      state.dictation = { ...state.dictation, ...patch };
      return Promise.resolve({ settings: state.dictation });
    }),
    getPermissions: vi.fn(() => Promise.resolve(permissions)),
    openPermissionSettings: vi.fn(() => Promise.resolve(permissions)),
    openPillChooser: vi.fn(),
    copyText: vi.fn().mockResolvedValue(undefined),
    insertText: vi.fn().mockResolvedValue({ copied: true, pasted: true }),
    reportDictationState: vi.fn(),
    reportHistoryCount: vi.fn(),
    clearHistory: vi.fn().mockResolvedValue(undefined),
    onHistoryCleared: vi.fn(() => () => undefined),
    onDictationToggle: vi.fn((listener: () => void) => {
      toggleListeners.add(listener);
      return () => toggleListeners.delete(listener);
    }),
    onDictationSettings: vi.fn((listener: (settings: DictationSettingsState) => void) => {
      dictationListeners.add(listener);
      return () => dictationListeners.delete(listener);
    }),
    onDictationStart: vi.fn(() => () => undefined),
    onDictationStop: vi.fn(() => () => undefined),
    onDictationCancel: vi.fn(() => () => undefined),
    transcribe: vi.fn(),
    saveRecording: vi.fn().mockResolvedValue(undefined),
    exportTranscript: vi.fn(),
    exportNotes: vi.fn().mockResolvedValue({ saved: false }),
  };

  (window as unknown as { dotanoteDesktop?: unknown }).dotanoteDesktop = { isDesktop: true, ...bridge };

  return {
    bridge,
    state,
    emitNotice: (notice) => noticeListeners.forEach((listener) => listener(notice)),
    emitStatus: () => statusListeners.forEach((listener) => listener({})),
    emitDictationSettings: (settings) => {
      state.dictation = { ...state.dictation, ...settings };
      dictationListeners.forEach((listener) => listener(state.dictation));
    },
    emitToggle: () => toggleListeners.forEach((listener) => listener()),
  };
}

export function removeDesktop() {
  // Drops the own property, which brings back the platform of the test environment.
  delete (navigator as unknown as { platform?: string }).platform;
  delete (window as unknown as { dotanoteDesktop?: unknown }).dotanoteDesktop;
}
