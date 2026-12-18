import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';

import { SettingsWindow } from '../components/Settings';
import { AIConfig, AudioSettings, GeneralSettings, MagicFormat } from '../types';
import { DEFAULT_SHORTCUTS } from '../lib/shortcuts';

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
  shortcuts: DEFAULT_SHORTCUTS,
  setShortcuts: vi.fn(),
  isMac: true,
};

beforeEach(() => {
  delete (window as unknown as { dotanoteDesktop?: unknown }).dotanoteDesktop;

  // jsdom has no media devices; the audio section asks for them.
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: { enumerateDevices: vi.fn().mockResolvedValue([]) },
  });
});

describe('settings window', () => {
  it('lists only the sections of the web app', () => {
    render(<SettingsWindow {...PROPS} />);

    const nav = screen.getByRole('navigation');
    const names = Array.from(nav.querySelectorAll('button')).map((button) => button.textContent);

    expect(names).toEqual(['General', 'Audio', 'Magic Formats', 'AI Providers', 'Shortcuts']);
  });
});
