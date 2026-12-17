import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';

import { DesktopPreferences } from '../components/DesktopPreferences';
import { AppSettingsPatch, AppSettingsState } from '../types';

const DEFAULTS: AppSettingsState = {
  language: 'auto',
  languages: ['auto', 'es', 'en', 'ca'],
  vad: true,
  removeFillers: true,
  customWords: ['Kubernetes'],
  unloadAfterIdle: true,
  showRecordingPill: true,
  vadAvailable: true,
  vadNote: null,
  languageNote: null,
};

function installBridge(
  overrides: {
    update?: (patch: AppSettingsPatch) => Promise<unknown>;
    initial?: AppSettingsState;
  } = {}
) {
  let changed: (settings: AppSettingsState) => void = () => undefined;
  const getAppSettings = vi.fn().mockResolvedValue(overrides.initial ?? DEFAULTS);
  const updateAppSettings = vi.fn(
    overrides.update ??
      ((patch: AppSettingsPatch) => Promise.resolve({ settings: { ...DEFAULTS, ...patch } }))
  );

  (window as unknown as { dotanoteDesktop?: unknown }).dotanoteDesktop = {
    isDesktop: true,
    getAppSettings,
    updateAppSettings,
    onAppSettingsChanged: (listener: (settings: AppSettingsState) => void) => {
      changed = listener;
      return () => undefined;
    },
  };

  return { updateAppSettings, emitChange: (settings: AppSettingsState) => act(() => changed(settings)) };
}

beforeEach(() => {
  delete (window as unknown as { dotanoteDesktop?: unknown }).dotanoteDesktop;
});

describe('the dictation preferences', () => {
  it('renders nothing when the bridge has no settings API', () => {
    (window as unknown as { dotanoteDesktop?: unknown }).dotanoteDesktop = { isDesktop: true };
    const { container } = render(<DesktopPreferences />);
    expect(container).toBeEmptyDOMElement();
  });

  it('shows the saved values', async () => {
    installBridge({ initial: { ...DEFAULTS, language: 'ca', removeFillers: false } });
    render(<DesktopPreferences />);

    expect(await screen.findByLabelText('Language')).toHaveValue('ca');
    expect(screen.getByRole('switch', { name: 'Voice detection (VAD)' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('switch', { name: 'Remove filler words' })).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByRole('switch', { name: /Unload the model after 5 minutes idle/ })).toHaveAttribute(
      'aria-checked',
      'true'
    );
    expect(screen.getByLabelText('Custom words')).toHaveValue('Kubernetes');
  });

  it('offers auto, Spanish, English and Catalan and saves the choice', async () => {
    const stubs = installBridge();
    render(<DesktopPreferences />);

    const select = await screen.findByLabelText('Language');
    expect(Array.from((select as HTMLSelectElement).options).map((option) => option.value)).toEqual([
      'auto',
      'es',
      'en',
      'ca',
    ]);

    fireEvent.change(select, { target: { value: 'es' } });

    await waitFor(() => expect(stubs.updateAppSettings).toHaveBeenCalledWith({ language: 'es' }));
    await waitFor(() => expect(screen.getByLabelText('Language')).toHaveValue('es'));
  });

  it('offers only auto, Spanish and English when the model has no Catalan', async () => {
    installBridge({ initial: { ...DEFAULTS, languages: ['auto', 'es', 'en'] } });
    render(<DesktopPreferences />);

    const select = await screen.findByLabelText('Language');
    expect(
      Array.from((select as HTMLSelectElement).options).map((option) => [option.value, option.textContent])
    ).toEqual([
      ['auto', 'Auto-detect'],
      ['es', 'Spanish'],
      ['en', 'English'],
    ]);
  });

  it('updates the choices and shows the note when the model changes under it', async () => {
    const stubs = installBridge({ initial: { ...DEFAULTS, language: 'ca' } });
    render(<DesktopPreferences />);
    await screen.findByLabelText('Language');

    stubs.emitChange({
      ...DEFAULTS,
      language: 'auto',
      languages: ['auto', 'es', 'en'],
      languageNote: 'The selected model detects the language itself.',
    });

    await waitFor(() => expect(screen.getByLabelText('Language')).toHaveValue('auto'));
    expect(
      Array.from(screen.getByLabelText<HTMLSelectElement>('Language').options).map((o) => o.value)
    ).toEqual(['auto', 'es', 'en']);
    expect(screen.getByText('The selected model detects the language itself.')).toBeInTheDocument();
  });

  it.each([
    ['Voice detection (VAD)', { vad: false }],
    ['Remove filler words', { removeFillers: false }],
    [/Unload the model after 5 minutes idle/, { unloadAfterIdle: false }],
    ['Show recording pill', { showRecordingPill: false }],
  ])('flips the %s switch', async (name, patch) => {
    const stubs = installBridge();
    render(<DesktopPreferences />);

    fireEvent.click(await screen.findByRole('switch', { name }));

    await waitFor(() => expect(stubs.updateAppSettings).toHaveBeenCalledWith(patch));
  });

  it('saves the custom words once, when the field loses focus', async () => {
    const stubs = installBridge();
    render(<DesktopPreferences />);

    const field = await screen.findByLabelText('Custom words');
    fireEvent.change(field, { target: { value: 'Kubernetes\ndota note -> dotanote' } });
    expect(stubs.updateAppSettings).not.toHaveBeenCalled();

    fireEvent.blur(field);

    await waitFor(() =>
      expect(stubs.updateAppSettings).toHaveBeenCalledWith({
        customWords: ['Kubernetes', 'dota note -> dotanote'],
      })
    );
    expect(stubs.updateAppSettings).toHaveBeenCalledTimes(1);
  });

  it('does not save when the field was not edited', async () => {
    const stubs = installBridge();
    render(<DesktopPreferences />);

    fireEvent.blur(await screen.findByLabelText('Custom words'));

    expect(stubs.updateAppSettings).not.toHaveBeenCalled();
  });

  it('shows why voice detection cannot work', async () => {
    installBridge({
      initial: { ...DEFAULTS, vadAvailable: false, vadNote: 'The voice detection model is not installed.' },
    });
    render(<DesktopPreferences />);

    expect(await screen.findByText('The voice detection model is not installed.')).toBeInTheDocument();
  });

  it('shows why the language has no effect on the model', async () => {
    installBridge({
      initial: { ...DEFAULTS, language: 'es', languageNote: 'The selected model detects the language itself.' },
    });
    render(<DesktopPreferences />);

    expect(await screen.findByText('The selected model detects the language itself.')).toBeInTheDocument();
  });

  it('shows a rejected change and keeps the previous values', async () => {
    installBridge({
      update: () => Promise.resolve({ settings: DEFAULTS, error: 'The language must be one of auto, es, en, ca.' }),
    });
    render(<DesktopPreferences />);

    fireEvent.change(await screen.findByLabelText('Language'), { target: { value: 'en' } });

    expect(await screen.findByRole('alert')).toHaveTextContent('The language must be one of');
    expect(screen.getByLabelText('Language')).toHaveValue('auto');
  });

  it('shows a warning when the change was applied but not saved', async () => {
    installBridge({
      update: (patch) =>
        Promise.resolve({ settings: { ...DEFAULTS, ...patch }, warning: 'could not be saved: disk full' }),
    });
    render(<DesktopPreferences />);

    fireEvent.click(await screen.findByRole('switch', { name: 'Remove filler words' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('disk full');
  });

  it('shows an error when the bridge call fails', async () => {
    installBridge({ update: () => Promise.reject(new Error('ipc')) });
    render(<DesktopPreferences />);

    fireEvent.click(await screen.findByRole('switch', { name: 'Remove filler words' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('The setting could not be changed.');
  });

  it('follows changes made from the menu bar', async () => {
    const stubs = installBridge();
    render(<DesktopPreferences />);
    await screen.findByLabelText('Language');

    stubs.emitChange({ ...DEFAULTS, language: 'en', vad: false });

    expect(screen.getByLabelText('Language')).toHaveValue('en');
    expect(screen.getByRole('switch', { name: 'Voice detection (VAD)' })).toHaveAttribute('aria-checked', 'false');
  });
});
