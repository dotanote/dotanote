import { act, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { usePermissionPolling } from '../hooks/usePermissionPolling';
import { DesktopApp } from '../desktop/DesktopApp';
import { Assistant } from '../desktop/onboarding/Assistant';
import { createTryItChannel } from '../desktop/onboarding/try-it';
import { saveHistory } from '../lib/history';
import { AppSettingsState, DesktopModelCatalog, DesktopPermissions } from '../types';
import { AppSettings } from '../hooks/useAppSettings';
import {
  FakeDesktop,
  ULTRA_ID,
  V3_ID,
  WHISPER_ID,
  catalog,
  entry,
  installDesktop,
  removeDesktop,
} from './desktop-fixtures';

const WAIT = { timeout: 3000 };
const CANARY_ID = 'canary-180m-flash-int8';
const TURBO_ID = 'whisper-large-v3-turbo-int8';
const MB = 1024 * 1024;

function appState(extra: Partial<AppSettingsState> = {}): AppSettingsState {
  return {
    language: 'auto',
    languages: ['auto', 'es', 'en'],
    vad: false,
    removeFillers: false,
    customWords: [],
    unloadAfterIdle: false,
    showRecordingPill: true,
    pillPosition: 'bottom-center',
    openAtLogin: false,
    soundFeedback: false,
    onboardingCompleted: false,
    preferredLanguages: [],
    vadAvailable: true,
    vadNote: null,
    languageNote: null,
    ...extra,
  };
}

/** A Mac where only the default model exists, and it is still downloading. */
function freshCatalog(v3Status: 'downloading' | 'ready' = 'downloading'): DesktopModelCatalog {
  return catalog([
    entry(V3_ID, 'Parakeet v3', v3Status, { progress: 0.25 }),
    entry(CANARY_ID, 'Canary 180M', 'not-installed', { sizeBytes: 150 * MB }),
    entry(ULTRA_ID, 'Parakeet Ultra', 'installed'),
    entry(WHISPER_ID, 'Whisper Small', 'not-installed', {
      languages: ['auto', 'es', 'en', 'ca'],
      sizeBytes: 250 * MB,
    }),
    entry(TURBO_ID, 'Whisper Turbo', 'not-installed', {
      languages: ['auto', 'es', 'en', 'ca'],
      sizeBytes: 800 * MB,
    }),
  ]);
}

let desktop: FakeDesktop;

function start(options: {
  app?: Partial<AppSettingsState>;
  catalog?: DesktopModelCatalog;
  permissions?: DesktopPermissions;
}) {
  desktop = installDesktop({
    app: appState(options.app),
    catalog: options.catalog ?? freshCatalog(),
    permissions: options.permissions,
  });
}

async function openApp() {
  render(<DesktopApp />);
  await waitFor(() => expect(screen.queryByText('Step 1 of 5')).toBeInTheDocument(), WAIT).catch(
    () => undefined
  );
}

function stepOf(step: number) {
  return screen.findByText(`Step ${step} of 5`, undefined, WAIT);
}

async function renderAt(step: number, options: Parameters<typeof start>[0] = {}) {
  localStorage.setItem('dotanote_onboarding_step', String(step));
  start(options);
  render(<DesktopApp />);
  await stepOf(step);
}

beforeEach(() => {
  localStorage.clear();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['es-ES', 'en-US']);
});

afterEach(() => {
  removeDesktop();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('the gate', () => {
  it('shows the assistant, not the window, to a new user', async () => {
    start({});
    await openApp();

    expect(await stepOf(1)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Which languages will you dictate in?' })).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Sections' })).not.toBeInTheDocument();
    expect(desktop.bridge.updateAppSettings).not.toHaveBeenCalled();
  });

  it('marks onboarding completed by itself for a user with a model and a history', async () => {
    saveHistory([
      { id: 'a', text: 'an old note', timestamp: 1, metadata: { modelId: V3_ID, modelName: 'p', providerName: 'Local' } },
    ]);
    start({ catalog: freshCatalog('ready') });

    render(<DesktopApp />);

    await screen.findByRole('navigation', { name: 'Sections' }, WAIT);
    expect(desktop.bridge.updateAppSettings).toHaveBeenCalledWith({ onboardingCompleted: true });
    expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
    expect(screen.queryByText('Step 1 of 5')).not.toBeInTheDocument();
  });

  it('keeps a user with a model but no history in the assistant', async () => {
    start({ catalog: freshCatalog('ready') });

    render(<DesktopApp />);

    await stepOf(1);
    expect(desktop.bridge.updateAppSettings).not.toHaveBeenCalled();
  });

  it('keeps a user with a history but no model in the assistant', async () => {
    saveHistory([
      { id: 'a', text: 'an old note', timestamp: 1, metadata: { modelId: V3_ID, modelName: 'p', providerName: 'Local' } },
    ]);
    start({ catalog: catalog([entry(V3_ID, 'Parakeet v3', 'not-installed')]) });

    render(<DesktopApp />);

    await stepOf(1);
    expect(desktop.bridge.updateAppSettings).not.toHaveBeenCalled();
  });

  it('goes straight to the window when onboarding is completed and the permissions are allowed', async () => {
    start({ app: { onboardingCompleted: true } });

    render(<DesktopApp />);

    await screen.findByRole('navigation', { name: 'Sections' }, WAIT);
    expect(screen.queryByText('Permissions needed')).not.toBeInTheDocument();
  });

  it.each([
    [{ microphone: 'denied', accessibility: true }],
    [{ microphone: 'granted', accessibility: false }],
  ] as const)('shows only the permissions screen first when %j', async (permissions) => {
    start({ app: { onboardingCompleted: true }, permissions });

    render(<DesktopApp />);

    expect(await screen.findByRole('heading', { name: 'Permissions needed' }, WAIT)).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Sections' })).not.toBeInTheDocument();
    expect(screen.queryByText(/Step \d of 5/)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Continue anyway' }));

    await screen.findByRole('navigation', { name: 'Sections' });
    expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
  });

  it('leaves the permissions screen by itself once both are allowed', async () => {
    start({ app: { onboardingCompleted: true }, permissions: { microphone: 'denied', accessibility: true } });
    render(<DesktopApp />);
    await screen.findByRole('heading', { name: 'Permissions needed' }, WAIT);

    desktop.bridge.getPermissions.mockImplementation(() =>
      Promise.resolve({ microphone: 'granted', accessibility: true })
    );

    await screen.findByRole('navigation', { name: 'Sections' }, { timeout: 4000 });
  });
});

describe('Run setup again', () => {
  it('reopens the assistant at the first step, even for a user with a history', async () => {
    saveHistory([
      { id: 'a', text: 'an old note', timestamp: 1, metadata: { modelId: V3_ID, modelName: 'p', providerName: 'Local' } },
    ]);
    localStorage.setItem('dotanote_onboarding_step', '4');
    start({ app: { onboardingCompleted: true }, catalog: freshCatalog('ready') });
    render(<DesktopApp />);
    await screen.findByRole('navigation', { name: 'Sections' }, WAIT);

    fireEvent.click(within(screen.getByRole('navigation', { name: 'Sections' })).getByRole('button', { name: 'About' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Run setup again' }));

    await stepOf(1);
    expect(desktop.bridge.updateAppSettings).toHaveBeenCalledWith({ onboardingCompleted: false });
    expect(desktop.bridge.updateAppSettings).not.toHaveBeenCalledWith({ onboardingCompleted: true });
    expect(screen.queryByRole('navigation', { name: 'Sections' })).not.toBeInTheDocument();
  });
});

describe('the languages step', () => {
  it('pre-selects the languages of the system and explains Catalan', async () => {
    start({});
    await openApp();

    expect(await screen.findByRole('checkbox', { name: 'Spanish' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'English' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Catalan' })).not.toBeChecked();
    expect(screen.getByText('Catalan needs a Whisper model.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Back' })).not.toBeInTheDocument();
  });

  it('requires at least one language', async () => {
    start({});
    await openApp();
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Spanish' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'English' }));

    expect(screen.getByText('Pick at least one language.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled();

    fireEvent.click(screen.getByRole('checkbox', { name: 'Catalan' }));
    expect(screen.getByRole('button', { name: 'Continue' })).toBeEnabled();
  });

  it('saves the choice and moves to the permissions', async () => {
    start({});
    await openApp();
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Catalan' }));
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));

    await stepOf(2);
    expect(desktop.bridge.updateAppSettings).toHaveBeenCalledWith({ preferredLanguages: ['es', 'en', 'ca'] });
    expect(localStorage.getItem('dotanote_onboarding_step')).toBe('2');
  });

  it('stays on the step and says why when the choice is refused', async () => {
    start({});
    desktop.bridge.updateAppSettings.mockResolvedValue({
      settings: appState(),
      error: 'The preferred languages could not be saved.',
    });
    await openApp();
    fireEvent.click(await screen.findByRole('button', { name: 'Continue' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('The languages could not be saved.');
    expect(screen.getByText('Step 1 of 5')).toBeInTheDocument();
  });

  it('resumes at the step the user left', async () => {
    await renderAt(3);
    expect(screen.getByRole('button', { name: 'Back' })).toBeInTheDocument();
  });
});

describe('the permissions step', () => {
  it('explains both permissions and asks for them one by one', async () => {
    await renderAt(2, { permissions: { microphone: 'not-determined', accessibility: false } });

    const microphone = await screen.findByRole('group', { name: 'Microphone' });
    const accessibility = screen.getByRole('group', { name: 'Accessibility' });
    expect(microphone).toHaveTextContent(
      'So dotanote can hear you. Audio is turned into text on this Mac and never uploaded.'
    );
    expect(accessibility).toHaveTextContent(
      'So the shortcut works in every app and dotanote can paste where your cursor is.'
    );
    expect(
      screen.getByText(/If the shortcut does not respond after allowing Accessibility, quit dotanote from the menu bar and open it again\./)
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled();

    fireEvent.click(within(microphone).getByRole('button', { name: 'Allow' }));

    expect(desktop.bridge.openPermissionSettings).toHaveBeenCalledWith('microphone');
    expect(await within(microphone).findByRole('button', { name: 'Waiting…' })).toBeDisabled();
    expect(within(accessibility).getByRole('button', { name: 'Allow' })).toBeEnabled();
  });

  it('shows Allowed and enables Continue once the polling sees both granted', async () => {
    await renderAt(2, { permissions: { microphone: 'not-determined', accessibility: false } });
    const microphone = await screen.findByRole('group', { name: 'Microphone' });
    fireEvent.click(within(microphone).getByRole('button', { name: 'Allow' }));

    desktop.bridge.getPermissions.mockImplementation(() =>
      Promise.resolve({ microphone: 'granted', accessibility: true })
    );

    await waitFor(() => expect(within(microphone).getByText('Allowed')).toBeInTheDocument(), {
      timeout: 4000,
    });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Continue' })).toBeEnabled(), {
      timeout: 4000,
    });
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await stepOf(3);
  });

  it('lets the user skip', async () => {
    await renderAt(2, { permissions: { microphone: 'denied', accessibility: false } });
    fireEvent.click(await screen.findByRole('button', { name: 'Skip for now' }));
    await stepOf(3);
  });

  it('goes back to the languages', async () => {
    await renderAt(2);
    fireEvent.click(await screen.findByRole('button', { name: 'Back' }));
    await stepOf(1);
  });
});

describe('polling the permissions', () => {
  it('asks every second while shown and stops when it is gone', async () => {
    vi.useFakeTimers();
    desktop = installDesktop({ permissions: { microphone: 'not-determined', accessibility: false } });

    const { result, unmount } = renderHook(() => usePermissionPolling());
    await act(async () => {
      await Promise.resolve();
    });
    expect(desktop.bridge.getPermissions).toHaveBeenCalledTimes(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });
    expect(desktop.bridge.getPermissions).toHaveBeenCalledTimes(4);
    expect(result.current.permissions).toEqual({ microphone: 'not-determined', accessibility: false });

    desktop.bridge.getPermissions.mockImplementation(() =>
      Promise.resolve({ microphone: 'granted', accessibility: true })
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(result.current.permissions).toEqual({ microphone: 'granted', accessibility: true });

    unmount();
    const calls = desktop.bridge.getPermissions.mock.calls.length;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(desktop.bridge.getPermissions).toHaveBeenCalledTimes(calls);
  });

  it('waits after Allow until the permission is granted', async () => {
    vi.useFakeTimers();
    desktop = installDesktop({ permissions: { microphone: 'not-determined', accessibility: true } });
    const { result } = renderHook(() => usePermissionPolling());
    await act(async () => {
      await Promise.resolve();
    });

    expect(result.current.waiting).toEqual([]);
    await act(async () => {
      await result.current.allow('microphone');
    });
    expect(result.current.waiting).toEqual(['microphone']);

    desktop.bridge.getPermissions.mockImplementation(() =>
      Promise.resolve({ microphone: 'granted', accessibility: true })
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(result.current.waiting).toEqual([]);
  });
});

describe('the model step', () => {
  it('offers the recommended, faster and more accurate model for Spanish and English', async () => {
    await renderAt(3, { app: { preferredLanguages: ['es', 'en'] } });

    const cards = await screen.findAllByRole('listitem');
    expect(cards.map((card) => card.getAttribute('aria-label'))).toEqual([
      'Parakeet v3',
      'Canary 180M',
      'Parakeet Ultra',
    ]);
    expect(cards[0]).toHaveTextContent('Recommended');
    expect(cards[1]).toHaveTextContent('Faster');
    expect(cards[2]).toHaveTextContent('More accurate');
  });

  it('shows Installed with Use, or Download with the size, and a download in progress', async () => {
    await renderAt(3, { app: { preferredLanguages: ['es'] } });

    const v3 = await screen.findByRole('listitem', { name: 'Parakeet v3' });
    const canary = screen.getByRole('listitem', { name: 'Canary 180M' });
    const ultra = screen.getByRole('listitem', { name: 'Parakeet Ultra' });

    expect(v3).toHaveTextContent('Downloading 25%');
    expect(within(v3).getByRole('progressbar')).toHaveAttribute('aria-valuenow', '25');
    expect(within(canary).getByRole('button', { name: 'Download 150 MB' })).toBeEnabled();
    expect(within(canary).queryByText('Installed')).not.toBeInTheDocument();
    expect(within(ultra).getByText('Installed')).toBeInTheDocument();
    expect(within(ultra).getByRole('button', { name: 'Use' })).toBeEnabled();
  });

  it('offers only the two Whisper models when Catalan was chosen', async () => {
    await renderAt(3, { app: { preferredLanguages: ['ca'] } });

    const cards = await screen.findAllByRole('listitem');
    expect(cards.map((card) => card.getAttribute('aria-label'))).toEqual([
      'Whisper Small',
      'Whisper Turbo',
    ]);
    expect(cards[0]).toHaveTextContent('Recommended');
    expect(cards[1]).toHaveTextContent('More accurate');
    expect(cards[1]).toHaveTextContent('Slow on Intel Macs without a GPU.');
  });

  it('starts the download and lets the user move on while it runs', async () => {
    await renderAt(3, { app: { preferredLanguages: ['es'] } });
    let finish: (value: DesktopModelCatalog) => void = () => undefined;
    desktop.bridge.selectModel.mockImplementation(
      () => new Promise<DesktopModelCatalog>((resolve) => (finish = resolve))
    );

    const canary = await screen.findByRole('listitem', { name: 'Canary 180M' });
    fireEvent.click(within(canary).getByRole('button', { name: 'Download 150 MB' }));

    expect(desktop.bridge.selectModel).toHaveBeenCalledWith(CANARY_ID);
    expect(await within(canary).findByRole('button', { name: 'Starting…' })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await stepOf(4);

    act(() => finish(freshCatalog('ready')));
    expect(screen.getByText('Step 4 of 5')).toBeInTheDocument();
  });

  it('uses an installed model', async () => {
    await renderAt(3, { app: { preferredLanguages: ['es'] } });
    const ultra = await screen.findByRole('listitem', { name: 'Parakeet Ultra' });

    fireEvent.click(within(ultra).getByRole('button', { name: 'Use' }));

    expect(desktop.bridge.selectModel).toHaveBeenCalledWith(ULTRA_ID);
    await waitFor(() => expect(within(ultra).getByRole('button', { name: 'Use' })).toBeEnabled());
  });

  it('says why a model could not be selected', async () => {
    await renderAt(3, { app: { preferredLanguages: ['es'] } });
    desktop.bridge.selectModel.mockRejectedValue(new Error('Error: The model is incomplete.'));
    const ultra = await screen.findByRole('listitem', { name: 'Parakeet Ultra' });

    fireEvent.click(within(ultra).getByRole('button', { name: 'Use' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('The model is incomplete.');
  });

  it('marks the model in use', async () => {
    await renderAt(3, {
      app: { preferredLanguages: ['es'] },
      catalog: freshCatalog('ready'),
    });
    const v3 = await screen.findByRole('listitem', { name: 'Parakeet v3' });

    expect(within(v3).getByText('In use')).toBeInTheDocument();
    expect(within(v3).getByText('Installed')).toBeInTheDocument();
  });
});

describe('the try-it step', () => {
  function harness() {
    start({});
    const tryIt = createTryItChannel();
    const app: AppSettings = {
      settings: appState(),
      loaded: true,
      update: vi.fn().mockResolvedValue(true),
      message: null,
    };
    localStorage.setItem('dotanote_onboarding_step', '4');
    const view = (dictationState: 'idle' | 'recording' | 'transcribing' = 'idle', models = freshCatalog('ready')) => (
      <Assistant
        app={app}
        catalog={models}
        refreshCatalog={() => Promise.resolve()}
        dictationState={dictationState}
        tryIt={tryIt}
        onFinished={() => undefined}
      />
    );
    return { tryIt, view };
  }

  it('waits, then shows what was heard and offers Finish instead of Skip', () => {
    vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    const { tryIt, view } = harness();
    render(view());

    expect(screen.getByRole('heading', { name: 'Tap fn, say something, tap fn again.' })).toBeInTheDocument();
    expect(screen.getByLabelText('Try it here')).toHaveFocus();
    expect(screen.getByRole('status')).toHaveTextContent('Waiting for you to dictate.');
    expect(screen.getByRole('button', { name: 'Skip' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Finish' })).not.toBeInTheDocument();

    act(() => {
      tryIt.emit({ type: 'text', text: 'hello there' });
    });

    expect(screen.getByRole('status')).toHaveTextContent('Got it: hello there');
    expect(screen.getByLabelText('Try it here')).toHaveValue('hello there');
    expect(screen.getByRole('button', { name: 'Finish' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Skip' })).not.toBeInTheDocument();
  });

  it('adds a second dictation after the first', () => {
    vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    const { tryIt, view } = harness();
    render(view());

    act(() => {
      tryIt.emit({ type: 'text', text: 'one' });
      tryIt.emit({ type: 'text', text: 'two' });
    });

    expect(screen.getByLabelText('Try it here')).toHaveValue('one two');
  });

  it('does not put the text in the area when the window is not in front', () => {
    vi.spyOn(document, 'hasFocus').mockReturnValue(false);
    const { tryIt, view } = harness();
    render(view());

    act(() => {
      tryIt.emit({ type: 'text', text: 'pasted elsewhere' });
    });

    expect(screen.getByRole('status')).toHaveTextContent('Got it: pasted elsewhere');
    expect(screen.getByLabelText('Try it here')).toHaveValue('');
  });

  it('tells the user to check the microphone when nothing came through', () => {
    const { tryIt, view } = harness();
    render(view());

    act(() => {
      tryIt.emit({ type: 'failed' });
    });

    expect(screen.getByRole('status')).toHaveTextContent(
      'Nothing came through. Check the microphone permission.'
    );
    expect(screen.getByRole('button', { name: 'Skip' })).toBeInTheDocument();
  });

  it('shows that it is listening and transcribing', () => {
    const { view } = harness();
    const { rerender } = render(view('recording'));
    expect(screen.getByRole('status')).toHaveTextContent('Listening…');

    rerender(view('transcribing'));
    expect(screen.getByRole('status')).toHaveTextContent('Transcribing…');
  });

  it('shows the model download while it is still running', () => {
    const { view } = harness();
    render(view('idle', freshCatalog('downloading')));

    expect(screen.getByRole('progressbar', { name: 'Downloading Parakeet v3' })).toHaveAttribute(
      'aria-valuenow',
      '25'
    );
  });

  it('stops listening when the step is closed', () => {
    const { tryIt, view } = harness();
    const { unmount } = render(view());
    unmount();

    expect(tryIt.emit({ type: 'text', text: 'late' })).toBe(false);
  });

  it('moves to the end with Skip', async () => {
    const { view } = harness();
    render(view());
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }));
    await stepOf(5);
  });
});

describe('the last step', () => {
  it('opens at login by default and applies it with onboarding when Done is pressed', async () => {
    await renderAt(5);

    expect(screen.getByRole('heading', { name: "You're all set." })).toBeInTheDocument();
    expect(screen.getByText('dotanote lives in the menu bar. Tap fn in any app to dictate.')).toBeInTheDocument();
    const login = screen.getByRole('checkbox', { name: 'Open dotanote when I log in' });
    expect(login).toBeChecked();

    fireEvent.click(screen.getByRole('button', { name: 'Done' }));

    await screen.findByRole('navigation', { name: 'Sections' }, WAIT);
    expect(desktop.bridge.updateAppSettings).toHaveBeenCalledWith({
      openAtLogin: true,
      onboardingCompleted: true,
    });
    expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
    expect(localStorage.getItem('dotanote_onboarding_step')).toBeNull();
  });

  it('does not open at login when the box is cleared', async () => {
    await renderAt(5);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Open dotanote when I log in' }));
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));

    await screen.findByRole('navigation', { name: 'Sections' }, WAIT);
    expect(desktop.bridge.updateAppSettings).toHaveBeenCalledWith({
      openAtLogin: false,
      onboardingCompleted: true,
    });
  });

  it('stays on the step and says why when it cannot be saved', async () => {
    await renderAt(5);
    desktop.bridge.updateAppSettings.mockResolvedValue({
      settings: appState(),
      error: 'The setting could not be saved.',
    });

    fireEvent.click(screen.getByRole('button', { name: 'Done' }));

    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.getByText('Step 5 of 5')).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Sections' })).not.toBeInTheDocument();
  });

  it('goes back to the try-out', async () => {
    await renderAt(5);
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    await stepOf(4);
  });
});
