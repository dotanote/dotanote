import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';

import { SettingsWindow } from '../components/Settings';
import { DEFAULT_SHORTCUTS } from '../lib/shortcuts';
import {
  AIConfig,
  AudioSettings,
  DesktopPermissions,
  DictationSettingsState,
  GeneralSettings,
  MagicFormat,
} from '../types';

const PROPS = {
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
  initialCategory: 'Shortcuts',
  shortcuts: DEFAULT_SHORTCUTS,
  setShortcuts: vi.fn(),
  isMac: true,
};

const DEFAULT_SETTINGS: DictationSettingsState = {
  accelerator: 'CommandOrControl+Shift+Space',
  pasteIntoFocusedApp: true,
  shortcutMode: 'auto',
  shortcutActive: true,
};

const GRANTED: DesktopPermissions = { microphone: 'granted', accessibility: true };
const MISSING: DesktopPermissions = { microphone: 'denied', accessibility: false };

interface BridgeStubs {
  getDictationSettings: ReturnType<typeof vi.fn>;
  updateDictationSettings: ReturnType<typeof vi.fn>;
  getPermissions: ReturnType<typeof vi.fn>;
  openPermissionSettings: ReturnType<typeof vi.fn>;
}

function installBridge(overrides: Partial<BridgeStubs> = {}): BridgeStubs {
  const stubs: BridgeStubs = {
    getDictationSettings: vi.fn().mockResolvedValue(DEFAULT_SETTINGS),
    updateDictationSettings: vi.fn().mockResolvedValue({ settings: DEFAULT_SETTINGS }),
    getPermissions: vi.fn().mockResolvedValue(GRANTED),
    openPermissionSettings: vi.fn().mockResolvedValue(GRANTED),
    ...overrides,
  };

  (window as unknown as { dotanoteDesktop?: unknown }).dotanoteDesktop = {
    isDesktop: true,
    getModelCatalog: vi.fn().mockResolvedValue(null),
    ...stubs,
  };

  return stubs;
}

function keydown(init: KeyboardEventInit) {
  act(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }));
  });
}

beforeEach(() => {
  localStorage.clear();
  delete (window as unknown as { dotanoteDesktop?: unknown }).dotanoteDesktop;

  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: { enumerateDevices: vi.fn().mockResolvedValue([]) },
  });
});

describe('dictation shortcut', () => {
  it('shows the current shortcut and what it does', async () => {
    installBridge();
    render(<SettingsWindow {...PROPS} />);

    expect(screen.getByText('Dictation shortcut')).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: /Cmd \+ Shift \+ Space/ })).toBeInTheDocument();
    expect(
      screen.getByText('Works in any app. Press it to start dictating and again to stop. Esc cancels a recording.')
    ).toBeInTheDocument();
  });

  it('says so when the shortcut is not active', async () => {
    installBridge({
      getDictationSettings: vi.fn().mockResolvedValue({ ...DEFAULT_SETTINGS, shortcutActive: false }),
    });
    render(<SettingsWindow {...PROPS} />);

    expect(await screen.findByText(/shortcut is not active/i)).toBeInTheDocument();
  });

  it('saves the next valid key press as the new shortcut', async () => {
    const next: DictationSettingsState = { ...DEFAULT_SETTINGS, accelerator: 'Command+Alt+K' };
    const stubs = installBridge({
      updateDictationSettings: vi.fn().mockResolvedValue({ settings: next }),
    });
    render(<SettingsWindow {...PROPS} />);

    fireEvent.click(await screen.findByRole('button', { name: /Cmd \+ Shift \+ Space/ }));
    expect(screen.getByText('Press new keys...')).toBeInTheDocument();

    keydown({ code: 'KeyK', metaKey: true, altKey: true });

    await waitFor(() => {
      expect(stubs.updateDictationSettings).toHaveBeenCalledWith({
        accelerator: 'Command+Alt+K',
      });
    });
    expect(stubs.updateDictationSettings).toHaveBeenCalledTimes(1);
    expect(await screen.findByRole('button', { name: /Cmd \+ Option \+ K/ })).toBeInTheDocument();
    expect(screen.queryByText('Press new keys...')).not.toBeInTheDocument();
  });

  it('keeps capturing while the keys are only modifiers', async () => {
    const stubs = installBridge();
    render(<SettingsWindow {...PROPS} />);

    fireEvent.click(await screen.findByRole('button', { name: /Cmd \+ Shift \+ Space/ }));
    keydown({ code: 'MetaLeft', metaKey: true });

    expect(stubs.updateDictationSettings).not.toHaveBeenCalled();
    expect(screen.getByText('Press new keys...')).toBeInTheDocument();
  });

  it('shows the error and keeps the previous shortcut', async () => {
    const stubs = installBridge({
      updateDictationSettings: vi.fn().mockResolvedValue({
        settings: DEFAULT_SETTINGS,
        error: 'Command+Alt+K is already used by another app or is not a valid shortcut.',
      }),
    });
    render(<SettingsWindow {...PROPS} />);

    fireEvent.click(await screen.findByRole('button', { name: /Cmd \+ Shift \+ Space/ }));
    keydown({ code: 'KeyK', metaKey: true, altKey: true });

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(
      'Command+Alt+K is already used by another app or is not a valid shortcut.'
    );
    expect(stubs.updateDictationSettings).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: /Cmd \+ Shift \+ Space/ })).toBeInTheDocument();
  });

  it('cancels the capture with Escape without saving', async () => {
    const stubs = installBridge();
    render(<SettingsWindow {...PROPS} />);

    fireEvent.click(await screen.findByRole('button', { name: /Cmd \+ Shift \+ Space/ }));
    keydown({ code: 'Escape', key: 'Escape' });

    expect(stubs.updateDictationSettings).not.toHaveBeenCalled();
    expect(screen.queryByText('Press new keys...')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Cmd \+ Shift \+ Space/ })).toBeInTheDocument();
  });
});

function setPlatform(platform: string) {
  Object.defineProperty(navigator, 'platform', { configurable: true, value: platform });
}

const FN_SETTINGS: DictationSettingsState = { ...DEFAULT_SETTINGS, accelerator: 'Fn' };

describe('the Fn key shortcut', () => {
  afterEach(() => {
    setPlatform('');
  });

  it('offers the Fn key on a Mac and saves it', async () => {
    setPlatform('MacIntel');
    const stubs = installBridge({
      updateDictationSettings: vi.fn().mockResolvedValue({ settings: FN_SETTINGS }),
    });
    render(<SettingsWindow {...PROPS} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Use Fn key' }));

    await waitFor(() => {
      expect(stubs.updateDictationSettings).toHaveBeenCalledWith({ accelerator: 'Fn' });
    });
    expect(stubs.updateDictationSettings).toHaveBeenCalledTimes(1);
    expect(await screen.findByRole('button', { name: /^Fn$/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Use Fn key' })).not.toBeInTheDocument();
  });

  it('does not offer the Fn key outside macOS', async () => {
    setPlatform('Win32');
    installBridge();
    render(<SettingsWindow {...PROPS} />);

    await screen.findByRole('button', { name: /Cmd \+ Shift \+ Space/ });
    expect(screen.queryByRole('button', { name: 'Use Fn key' })).not.toBeInTheDocument();
  });

  it('explains the strict hold when Fn is in hold mode', async () => {
    setPlatform('MacIntel');
    installBridge({
      getDictationSettings: vi
        .fn()
        .mockResolvedValue({ ...FN_SETTINGS, shortcutMode: 'hold' }),
    });
    render(<SettingsWindow {...PROPS} />);

    expect(await screen.findByRole('button', { name: /^Fn$/ })).toBeInTheDocument();
    expect(screen.getByText(/Hold Fn while you talk.*A quick tap is ignored/)).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Hold' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('radio', { name: 'Toggle' })).toHaveAttribute('aria-checked', 'false');
  });

  it('shows Auto as the Fn behavior by default and offers Hold and Toggle', async () => {
    setPlatform('MacIntel');
    installBridge({ getDictationSettings: vi.fn().mockResolvedValue(FN_SETTINGS) });
    render(<SettingsWindow {...PROPS} />);

    expect(
      await screen.findByRole('radio', { name: 'Auto (hold to record or tap to toggle)' })
    ).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('radio', { name: 'Hold' })).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByRole('radio', { name: 'Toggle' })).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByText(/A quick tap starts dictating, and another tap stops/)).toBeInTheDocument();
    expect(screen.getByText(/Esc cancels/)).toBeInTheDocument();
  });

  it('saves the Fn behavior the user picks', async () => {
    setPlatform('MacIntel');
    const held: DictationSettingsState = { ...FN_SETTINGS, shortcutMode: 'hold' };
    const stubs = installBridge({
      getDictationSettings: vi.fn().mockResolvedValue(FN_SETTINGS),
      updateDictationSettings: vi.fn().mockResolvedValue({ settings: held }),
    });
    render(<SettingsWindow {...PROPS} />);

    fireEvent.click(await screen.findByRole('radio', { name: 'Hold' }));

    await waitFor(() => {
      expect(stubs.updateDictationSettings).toHaveBeenCalledWith({ shortcutMode: 'hold' });
    });
    expect(await screen.findByRole('radio', { name: 'Hold' })).toHaveAttribute(
      'aria-checked',
      'true'
    );
  });

  it('does not offer the Fn behavior for a combo shortcut', async () => {
    installBridge();
    render(<SettingsWindow {...PROPS} />);

    await screen.findByRole('button', { name: /Cmd \+ Shift \+ Space/ });
    expect(screen.queryByRole('radio', { name: 'Hold' })).not.toBeInTheDocument();
  });

  it('shows the Fn key and how to use it when it is the shortcut', async () => {
    setPlatform('MacIntel');
    installBridge({
      getDictationSettings: vi
        .fn()
        .mockResolvedValue({ ...FN_SETTINGS, shortcutMode: 'toggle' } as DictationSettingsState),
    });
    render(<SettingsWindow {...PROPS} />);

    expect(await screen.findByRole('button', { name: /^Fn$/ })).toBeInTheDocument();
    expect(
      screen.getByText(
        'Press Fn once to start dictating and once more to stop. Esc cancels a recording. If macOS also reacts to Fn, set System Settings > Keyboard > "Press fn key to" to "Do Nothing".'
      )
    ).toBeInTheDocument();
    expect(
      screen.queryByText('Works in any app. Press it to start dictating and again to stop. Esc cancels a recording.')
    ).not.toBeInTheDocument();
  });

  it('says what to do when the Fn key is not active', async () => {
    setPlatform('MacIntel');
    installBridge({
      getDictationSettings: vi.fn().mockResolvedValue({ ...FN_SETTINGS, shortcutActive: false }),
    });
    render(<SettingsWindow {...PROPS} />);

    expect(await screen.findByText(/Fn key is not active/i)).toBeInTheDocument();
    expect(screen.queryByText(/Another app may be using it/)).not.toBeInTheDocument();
  });

  it('still captures a combo while Fn is the shortcut', async () => {
    setPlatform('MacIntel');
    const next: DictationSettingsState = { ...DEFAULT_SETTINGS, accelerator: 'Command+Alt+K' };
    const stubs = installBridge({
      getDictationSettings: vi.fn().mockResolvedValue(FN_SETTINGS),
      updateDictationSettings: vi.fn().mockResolvedValue({ settings: next }),
    });
    render(<SettingsWindow {...PROPS} />);

    fireEvent.click(await screen.findByRole('button', { name: /^Fn$/ }));
    keydown({ code: 'KeyK', metaKey: true, altKey: true });

    await waitFor(() => {
      expect(stubs.updateDictationSettings).toHaveBeenCalledWith({
        accelerator: 'Command+Alt+K',
      });
    });
  });

  it('shows the error and keeps the previous shortcut when Fn is refused', async () => {
    setPlatform('MacIntel');
    installBridge({
      updateDictationSettings: vi.fn().mockResolvedValue({
        settings: DEFAULT_SETTINGS,
        error: 'The Fn key needs Accessibility.',
      }),
    });
    render(<SettingsWindow {...PROPS} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Use Fn key' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('The Fn key needs Accessibility.');
    expect(screen.getByRole('button', { name: /Cmd \+ Shift \+ Space/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Use Fn key' })).toBeInTheDocument();
  });
});

describe('paste into the focused app', () => {
  it('turns the paste off through the bridge', async () => {
    const stubs = installBridge({
      updateDictationSettings: vi.fn().mockResolvedValue({
        settings: { ...DEFAULT_SETTINGS, pasteIntoFocusedApp: false },
      }),
    });
    render(<SettingsWindow {...PROPS} />);

    const toggle = await screen.findByRole('switch', { name: 'Paste into the focused app' });
    await waitFor(() => expect(toggle).toHaveAttribute('aria-checked', 'true'));
    expect(
      screen.getByText(
        'The text is always copied to the clipboard. With this on, it is also pasted where your cursor is.'
      )
    ).toBeInTheDocument();

    fireEvent.click(toggle);

    await waitFor(() => {
      expect(stubs.updateDictationSettings).toHaveBeenCalledWith({ pasteIntoFocusedApp: false });
    });
    await waitFor(() => expect(toggle).toHaveAttribute('aria-checked', 'false'));
  });
});

describe('permissions', () => {
  it('shows a granted permission without a button', async () => {
    installBridge();
    render(<SettingsWindow {...PROPS} />);

    expect(await screen.findAllByText('Granted')).toHaveLength(2);
    expect(screen.queryByRole('button', { name: 'Open System Settings' })).not.toBeInTheDocument();
    expect(
      screen.getByText(
        'Needed to paste into other apps. While running from the repository, allow Electron.'
      )
    ).toBeInTheDocument();
  });

  it('opens the system settings of a permission that is not granted', async () => {
    const stubs = installBridge({
      getPermissions: vi.fn().mockResolvedValue(MISSING),
      openPermissionSettings: vi.fn().mockResolvedValue({ microphone: 'denied', accessibility: true }),
    });
    render(<SettingsWindow {...PROPS} />);

    const buttons = await screen.findAllByRole('button', { name: 'Open System Settings' });
    expect(buttons).toHaveLength(2);
    expect(screen.getAllByText('Not granted')).toHaveLength(2);

    // The Accessibility row is the second one.
    fireEvent.click(buttons[1]);

    await waitFor(() => {
      expect(stubs.openPermissionSettings).toHaveBeenCalledWith('accessibility');
    });
    expect(stubs.openPermissionSettings).toHaveBeenCalledTimes(1);
    await waitFor(() => {
      expect(screen.getAllByRole('button', { name: 'Open System Settings' })).toHaveLength(1);
    });
    expect(screen.getByText('Granted')).toBeInTheDocument();
  });

  it('opens the microphone settings from the first row', async () => {
    const stubs = installBridge({ getPermissions: vi.fn().mockResolvedValue(MISSING) });
    render(<SettingsWindow {...PROPS} />);

    const buttons = await screen.findAllByRole('button', { name: 'Open System Settings' });
    fireEvent.click(buttons[0]);

    await waitFor(() => {
      expect(stubs.openPermissionSettings).toHaveBeenCalledWith('microphone');
    });
  });

  it('reads the permissions again when the window gets focus', async () => {
    const getPermissions = vi
      .fn()
      .mockResolvedValueOnce(MISSING)
      .mockResolvedValue(GRANTED);
    installBridge({ getPermissions });
    render(<SettingsWindow {...PROPS} />);

    await screen.findAllByText('Not granted');

    act(() => {
      window.dispatchEvent(new Event('focus'));
    });

    expect(await screen.findAllByText('Granted')).toHaveLength(2);
    expect(getPermissions).toHaveBeenCalledTimes(2);
  });

  it('does not treat a missing permission as granted when the bridge cannot report it', async () => {
    installBridge({ getPermissions: vi.fn().mockRejectedValue(new Error('not ready')) });
    render(<SettingsWindow {...PROPS} />);

    await screen.findByText('Dictation shortcut');
    expect(screen.queryByText('Granted')).not.toBeInTheDocument();
  });
});

describe('web build', () => {
  it('shows none of the dictation settings and keeps the shortcut list', () => {
    render(<SettingsWindow {...PROPS} />);

    expect(screen.queryByText('Dictation shortcut')).not.toBeInTheDocument();
    expect(screen.queryByText('Paste into the focused app')).not.toBeInTheDocument();
    expect(screen.queryByText('Permissions')).not.toBeInTheDocument();
    expect(screen.getByText('Start/Stop Recording')).toBeInTheDocument();
    expect(screen.getByText('Toggle Sidebar')).toBeInTheDocument();
  });

  it('keeps the shortcut list in the desktop app too', () => {
    installBridge();
    render(<SettingsWindow {...PROPS} />);

    expect(screen.getByText('Start/Stop Recording')).toBeInTheDocument();
  });

  it('tolerates a bridge without the dictation methods', () => {
    (window as unknown as { dotanoteDesktop?: unknown }).dotanoteDesktop = {
      isDesktop: true,
      getModelCatalog: vi.fn(),
    };

    expect(() => render(<SettingsWindow {...PROPS} />)).not.toThrow();
    expect(screen.getByText('Start/Stop Recording')).toBeInTheDocument();
  });
});
