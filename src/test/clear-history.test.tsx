import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';

import App from '../App';
import { ClearHistory } from '../components/ClearHistory';
import { SettingsWindow } from '../components/Settings';
import { DEFAULT_SHORTCUTS } from '../lib/shortcuts';
import { loadHistory } from '../lib/history';
import { createDefaultAIConfig, createDefaultGeneralSettings } from '../lib/settings';
import { AIConfig, AudioSettings, GeneralSettings, MagicFormat } from '../types';

const orchestrator = vi.hoisted(() => ({ transcribe: vi.fn(), enhance: vi.fn() }));

vi.mock('../services/AIOrchestrator', () => ({
  AIOrchestrator: class {
    transcribe = orchestrator.transcribe;
    enhance = orchestrator.enhance;
  },
}));

const WAIT = { timeout: 5000 };
const TEST_TIMEOUT = 20000;

const SETTINGS_PROPS = {
  onClose: () => undefined,
  audioSettings: {
    noiseSuppression: true,
    autoGainControl: true,
    vadSensitivity: 50,
    monitoring: false,
  } as AudioSettings,
  setAudioSettings: vi.fn(),
  generalSettings: {
    language: 'es',
    autoExportFormat: 'none',
    showHints: true,
    defaultSidebarVisible: true,
    defaultDashboardVisible: true,
  } as GeneralSettings,
  setGeneralSettings: vi.fn(),
  magicFormats: [] as MagicFormat[],
  setMagicFormats: vi.fn(),
  aiConfig: { useCustomKeys: false } as AIConfig,
  setAiConfig: vi.fn(),
  initialCategory: 'General',
  shortcuts: DEFAULT_SHORTCUTS,
  setShortcuts: vi.fn(),
  isMac: true,
};

function setBridge(bridge: unknown) {
  (window as unknown as { dotanoteDesktop?: unknown }).dotanoteDesktop = bridge;
}

beforeEach(() => {
  localStorage.clear();
  setBridge(undefined);
  delete (window as unknown as { dotanoteDesktop?: unknown }).dotanoteDesktop;
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: { enumerateDevices: vi.fn().mockResolvedValue([]) },
  });
});

describe('the clear history button', () => {
  it('asks first, naming the count and that pinned entries go too, and does nothing on cancel', () => {
    const onClear = vi.fn();
    render(<ClearHistory count={3} onClear={onClear} />);

    fireEvent.click(screen.getByRole('button', { name: 'Clear all history' }));

    const dialog = screen.getByRole('alertdialog');
    expect(
      within(dialog).getByText(
        'This deletes all 3 transcriptions, pinned ones included. It cannot be undone.'
      )
    ).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));

    expect(onClear).not.toHaveBeenCalled();
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  });

  it('clears once on Delete and closes the dialog', () => {
    const onClear = vi.fn();
    render(<ClearHistory count={1} onClear={onClear} />);

    fireEvent.click(screen.getByRole('button', { name: 'Clear all history' }));
    const dialog = screen.getByRole('alertdialog');
    expect(
      within(dialog).getByText('This deletes the 1 transcription, pinned ones included. It cannot be undone.')
    ).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));

    expect(onClear).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  });

  it('closes on Escape without clearing', () => {
    const onClear = vi.fn();
    render(<ClearHistory count={3} onClear={onClear} />);
    fireEvent.click(screen.getByRole('button', { name: 'Clear all history' }));

    fireEvent.keyDown(screen.getByRole('alertdialog'), { key: 'Escape' });

    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(onClear).not.toHaveBeenCalled();
  });

  it('closes when the backdrop is clicked, but not when the panel is', () => {
    const onClear = vi.fn();
    render(<ClearHistory count={3} onClear={onClear} />);
    fireEvent.click(screen.getByRole('button', { name: 'Clear all history' }));

    fireEvent.click(screen.getByRole('alertdialog'));
    fireEvent.click(screen.getByText('Delete all history?'));
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('clear-history-backdrop'));

    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(onClear).not.toHaveBeenCalled();
  });

  it('is disabled when the history is empty', () => {
    render(<ClearHistory count={0} onClear={vi.fn()} />);

    expect(screen.getByRole('button', { name: 'Clear all history' })).toBeDisabled();
  });
});

describe('the clear history button in the settings window', () => {
  it('appears in General settings when the app provides the action', () => {
    render(<SettingsWindow {...SETTINGS_PROPS} historyCount={2} onClearHistory={vi.fn()} />);

    expect(screen.getByRole('button', { name: 'Clear all history' })).toBeEnabled();
  });

  it('is absent without the action', () => {
    render(<SettingsWindow {...SETTINGS_PROPS} />);

    expect(screen.queryByRole('button', { name: 'Clear all history' })).not.toBeInTheDocument();
  });
});

// Values in the shape the app writes back, so a byte comparison shows only a real change.
const KEPT_VALUES: Record<string, string> = {
  vnote_dictionary: JSON.stringify(['kubernetes', 'dotanote']),
  vnote_formats: JSON.stringify([
    { id: 'mine', name: 'Mine', prompt: 'Summarize in one line.', isPinned: true },
  ]),
  vnote_ai_config: JSON.stringify({ ...createDefaultAIConfig(), openRouterModel: 'custom/model' }),
  vnote_general_settings: JSON.stringify({
    ...createDefaultGeneralSettings(),
    language: 'en',
    showHints: false,
  }),
  vnote_shortcuts: JSON.stringify(
    DEFAULT_SHORTCUTS.map((shortcut) =>
      shortcut.id === 'rec' ? { ...shortcut, keys: 'Ctrl + R' } : shortcut
    )
  ),
};
const KEPT_KEYS = Object.keys(KEPT_VALUES);

describe('clearing the history in the app', () => {
  const ENTRIES = [
    { id: 'a', text: 'first', timestamp: 1, isPinned: true },
    { id: 'b', text: 'second', timestamp: 2 },
    { id: 'c', text: 'third', timestamp: 3 },
  ];

  function installDesktop() {
    let cleared: () => void = () => undefined;
    const bridge = {
      isDesktop: true,
      getModelStatus: vi.fn().mockResolvedValue({ status: 'ready', modelName: 'parakeet' }),
      onModelStatus: vi.fn().mockReturnValue(() => undefined),
      onNotice: vi.fn().mockReturnValue(() => undefined),
      getModelCatalog: vi.fn().mockResolvedValue(null),
      getAppSettings: vi.fn().mockResolvedValue(null),
      clearHistory: vi.fn().mockResolvedValue(undefined),
      reportHistoryCount: vi.fn(),
      onHistoryCleared: (listener: () => void) => {
        cleared = listener;
        return () => undefined;
      },
    };
    setBridge(bridge);
    return { bridge, emitCleared: () => act(() => cleared()) };
  }

  async function openGeneralSettings() {
    fireEvent.keyDown(window, { key: ',', ctrlKey: true });
    return screen.findByRole('button', { name: 'Clear all history' }, WAIT);
  }

  it(
    'deletes every stored entry, pinned ones included, and keeps settings and custom words',
    async () => {
      localStorage.setItem('vozia-history', JSON.stringify(ENTRIES));
      for (const key of KEPT_KEYS) localStorage.setItem(key, KEPT_VALUES[key]);
      const before = KEPT_KEYS.map((key) => localStorage.getItem(key));
      render(<App />);

      fireEvent.click(await openGeneralSettings());
      expect(await screen.findByText(/This deletes all 3 transcriptions/)).toBeInTheDocument();
      fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Delete' }));

      expect(loadHistory()).toEqual([]);
      expect(KEPT_KEYS.map((key) => localStorage.getItem(key))).toEqual(before);
      expect(screen.getByRole('button', { name: 'Clear all history' })).toBeDisabled();
    },
    TEST_TIMEOUT
  );

  it(
    'keeps everything when the user cancels',
    async () => {
      localStorage.setItem('vozia-history', JSON.stringify(ENTRIES));
      render(<App />);

      fireEvent.click(await openGeneralSettings());
      fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Cancel' }));

      expect(loadHistory()).toEqual(ENTRIES);
    },
    TEST_TIMEOUT
  );

  it(
    'tells the main process on the desktop app so the menu bar list empties too',
    async () => {
      localStorage.setItem('vozia-history', JSON.stringify(ENTRIES));
      const { bridge } = installDesktop();
      render(<App />);

      expect(bridge.reportHistoryCount).toHaveBeenCalledWith(3);

      fireEvent.click(await openGeneralSettings());
      fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Delete' }));

      expect(bridge.clearHistory).toHaveBeenCalledTimes(1);
      expect(loadHistory()).toEqual([]);
      expect(bridge.reportHistoryCount).toHaveBeenLastCalledWith(0);
    },
    TEST_TIMEOUT
  );

  it(
    'empties the window when the menu bar clears the history',
    async () => {
      localStorage.setItem('vozia-history', JSON.stringify(ENTRIES));
      const { bridge, emitCleared } = installDesktop();
      render(<App />);
      await openGeneralSettings();

      emitCleared();

      expect(loadHistory()).toEqual([]);
      expect(bridge.clearHistory).not.toHaveBeenCalled();
      expect(screen.getByRole('button', { name: 'Clear all history' })).toBeDisabled();
    },
    TEST_TIMEOUT
  );
});
