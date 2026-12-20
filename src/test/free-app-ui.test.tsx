import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

import { SettingsWindow } from '../components/Settings';
import { Sidebar } from '../components/Sidebar';
import { StatsDashboard } from '../components/StatsDashboard';
import { AIConfig, AudioSettings, GeneralSettings, MagicFormat } from '../types';
import { DEFAULT_SHORTCUTS } from '../lib/shortcuts';

const HELP_URL = 'https://github.com/dotanote/dotanote/blob/main/docs/usage.md';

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
  shortcuts: DEFAULT_SHORTCUTS,
  setShortcuts: vi.fn(),
  isMac: true,
};

function renderSidebar(options: { aiConfig?: AIConfig; localModelReady?: boolean } = {}) {
  return render(
    <Sidebar
      isOpen
      setIsOpen={vi.fn()}
      onNavigate={vi.fn()}
      aiConfig={options.aiConfig ?? { useCustomKeys: false }}
      localModelReady={options.localModelReady ?? false}
    />
  );
}

function renderSettings(aiConfig: AIConfig) {
  return render(<SettingsWindow {...SETTINGS_PROPS} aiConfig={aiConfig} />);
}

beforeEach(() => {
  // jsdom has no media devices; the audio section asks for them.
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: { enumerateDevices: vi.fn().mockResolvedValue([]) },
  });
});

describe('the free app without accounts', () => {
  it('has no free month button in the sidebar', () => {
    renderSidebar();

    expect(screen.queryByText('Get a free month')).not.toBeInTheDocument();
  });

  it('has no profile placeholder in the dashboard', () => {
    render(<StatsDashboard setIsOpen={vi.fn()} history={[]} />);

    expect(screen.queryByText('User Name')).not.toBeInTheDocument();
    expect(screen.queryByText('Pro Plan')).not.toBeInTheDocument();
  });

  it('has no account category in the settings', () => {
    renderSettings({ useCustomKeys: false });

    expect(screen.queryByRole('button', { name: 'Account' })).not.toBeInTheDocument();
    expect(screen.queryByText('Local User')).not.toBeInTheDocument();
    expect(screen.queryByText('Hardware Standard')).not.toBeInTheDocument();
    expect(screen.queryByText('Export All Data')).not.toBeInTheDocument();
    expect(screen.queryByText('Delete Account')).not.toBeInTheDocument();
  });

  it('says that the local model does the transcription', () => {
    renderSidebar({ localModelReady: true });

    expect(screen.getByText('Local model')).toBeInTheDocument();
    expect(screen.queryByText('Your API keys')).not.toBeInTheDocument();
    expect(screen.queryByText('No API keys')).not.toBeInTheDocument();
  });

  it('says that the transcription runs with the keys of the user', () => {
    renderSidebar({ aiConfig: { useCustomKeys: true, groqKey: 'gsk_test' } });

    expect(screen.getByText('Your API keys')).toBeInTheDocument();
    expect(screen.queryByText('Local model')).not.toBeInTheDocument();
    expect(screen.queryByText('No API keys')).not.toBeInTheDocument();
  });

  it('says that there are no keys when the user entered none', () => {
    renderSidebar();

    expect(screen.getByText('No API keys')).toBeInTheDocument();
    expect(screen.queryByText('Local model')).not.toBeInTheDocument();
    expect(screen.queryByText('Your API keys')).not.toBeInTheDocument();
  });

  it('has no plan tier in the sidebar badge', () => {
    renderSidebar({ aiConfig: { useCustomKeys: true, groqKey: 'gsk_test' } });

    expect(screen.queryByText('Standard')).not.toBeInTheDocument();
    expect(screen.queryByText('Custom API')).not.toBeInTheDocument();
    expect(screen.queryByText('Personal Keys')).not.toBeInTheDocument();
  });

  it('opens the usage guide from the help item', () => {
    renderSidebar();

    const help = screen.getByRole('link', { name: 'Help' });
    expect(help).toHaveAttribute('href', HELP_URL);
    expect(help).toHaveAttribute('target', '_blank');
  });

  it('names the keys of the user in the providers settings', () => {
    renderSettings({ useCustomKeys: true, groqKey: 'gsk_test' });
    fireEvent.click(screen.getByRole('button', { name: 'AI Providers' }));

    expect(screen.getByText('Your API keys')).toBeInTheDocument();
    expect(screen.queryByText('Custom API Mode Active')).not.toBeInTheDocument();
    expect(screen.queryByText('Standard Mode')).not.toBeInTheDocument();
  });

  it('says that there are no keys in the providers settings', () => {
    renderSettings({ useCustomKeys: false });
    fireEvent.click(screen.getByRole('button', { name: 'AI Providers' }));

    expect(screen.getByText('No API keys')).toBeInTheDocument();
    expect(screen.queryByText('Standard Mode')).not.toBeInTheDocument();
  });
});
