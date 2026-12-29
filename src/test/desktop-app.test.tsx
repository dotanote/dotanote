import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DesktopApp } from '../desktop/DesktopApp';
import { saveHistory } from '../lib/history';
import { TranscriptionResult } from '../services/transcription';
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

let desktop: FakeDesktop;

/** The history entries, not the sidebar items. */
function entries() {
  return within(screen.getByRole('main')).getAllByRole('listitem');
}

function history(): TranscriptionResult[] {
  return [
    {
      id: 'old',
      text: 'first note',
      timestamp: new Date('2026-12-01T10:00:00').getTime(),
      metadata: { modelId: V3_ID, modelName: 'sherpa-onnx-parakeet', providerName: 'Local' },
    },
    {
      id: 'new',
      text: 'second note',
      timestamp: new Date('2026-12-02T10:00:00').getTime(),
      metadata: { modelId: V3_ID, modelName: 'sherpa-onnx-parakeet', providerName: 'Local' },
    },
  ];
}

async function open(name: string) {
  fireEvent.click(within(screen.getByRole('navigation', { name: 'Sections' })).getByRole('button', { name }));
  await screen.findByRole('heading', { name: name.startsWith('Cloud') ? 'Cloud & Magic Format' : name });
}

/** The window shows nothing until the main process has answered, so wait for the sidebar. */
async function renderApp() {
  const view = render(<DesktopApp />);
  await screen.findByRole('navigation', { name: 'Sections' });
  return view;
}

beforeEach(() => {
  localStorage.clear();
  desktop = installDesktop();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  removeDesktop();
  vi.restoreAllMocks();
});

describe('desktop window shell', () => {
  it('shows the wordmark and starts on Home', async () => {
    await renderApp();

    const nav = screen.getByRole('navigation', { name: 'Sections' });
    expect(within(nav).getByText('dotanote')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Home' })).toHaveAttribute('aria-current', 'page');
  });

  it('moves between sections', async () => {
    await renderApp();

    await open('Dictionary');
    expect(screen.getByRole('button', { name: 'Dictionary' })).toHaveAttribute('aria-current', 'page');
    await open('Models');
    await open('Advanced');
    await open('About');
    await open('Home');
    expect(screen.queryByRole('heading', { name: 'General' })).not.toBeInTheDocument();
  });

  it('shows the active model and its state in the footer, with the version', async () => {
    await renderApp();

    const status = await screen.findByText('Ready');
    expect(status.closest('[role="status"]')).toHaveTextContent('Parakeet v3 · Ready');
    expect(await screen.findByText('v1.2.3')).toBeInTheDocument();
  });

  it('shows the download percentage in the footer', async () => {
    removeDesktop();
    desktop = installDesktop({
      catalog: catalog([entry(V3_ID, 'Parakeet v3', 'downloading', { progress: 0.42 })]),
    });
    await renderApp();

    expect(await screen.findByText('Downloading 42%')).toBeInTheDocument();
  });

  it('asks for a model in the footer and in General when none is installed', async () => {
    removeDesktop();
    desktop = installDesktop({
      catalog: catalog([
        entry(V3_ID, 'Parakeet v3', 'not-installed'),
        entry(ULTRA_ID, 'Parakeet Ultra', 'not-installed'),
      ]),
    });
    await renderApp();
    await open('General');

    await waitFor(
      () => expect(screen.getAllByText('No model yet. Download one in Models.')).toHaveLength(2),
      WAIT
    );

    fireEvent.click(screen.getByRole('button', { name: 'Open Models' }));
    expect(await screen.findByRole('heading', { name: 'Models' })).toBeInTheDocument();
  });

  it('shows no banner when a model is installed', async () => {
    await renderApp();

    await screen.findByText('Ready');
    expect(screen.queryByRole('button', { name: 'Open Models' })).not.toBeInTheDocument();
  });

  it('shows notices from the main process as toasts', async () => {
    await renderApp();
    await screen.findByText('Ready');

    act(() =>
      desktop.emitNotice({
        type: 'warning',
        title: 'Microphone access denied',
        description: 'Allow it in System Settings.',
      })
    );

    expect(await screen.findByText('Microphone access denied')).toBeInTheDocument();
    expect(screen.getByText('Allow it in System Settings.')).toBeInTheDocument();
  });

  it('explains itself when it is opened outside the desktop app', () => {
    removeDesktop();
    render(<DesktopApp />);

    expect(screen.getByText(/runs inside the desktop app/)).toBeInTheDocument();
  });
});

describe('experimental cloud features', () => {
  it('keeps the cloud section and the Magic Format action hidden by default', async () => {
    saveHistory(history());
    await renderApp();

    expect(screen.queryByRole('button', { name: 'Cloud & Magic Format' })).not.toBeInTheDocument();
    await open('Home');
    expect(screen.queryByRole('button', { name: 'Magic Format' })).not.toBeInTheDocument();
  });

  it('adds the cloud section, and the action, once the toggle is on', async () => {
    saveHistory(history());
    await renderApp();
    await open('Advanced');

    const toggle = screen.getByRole('switch', { name: 'Experimental: cloud features' });
    expect(toggle).toHaveAttribute('aria-checked', 'false');
    fireEvent.click(toggle);

    expect(toggle).toHaveAttribute('aria-checked', 'true');
    expect(localStorage.getItem('dotanote_experimental_cloud')).toBe('true');
    expect(screen.getByRole('button', { name: 'Cloud & Magic Format' })).toBeInTheDocument();

    await open('Cloud & Magic Format');
    expect(screen.getByText('AI providers')).toBeInTheDocument();
    expect(screen.getByText('What is the Magic Format?')).toBeInTheDocument();

    await open('Home');
    expect(screen.getAllByRole('button', { name: 'Magic Format' })).toHaveLength(2);
  });

  it('removes the section again when the toggle goes off', async () => {
    localStorage.setItem('dotanote_experimental_cloud', 'true');
    await renderApp();
    expect(screen.getByRole('button', { name: 'Cloud & Magic Format' })).toBeInTheDocument();

    await open('Advanced');
    fireEvent.click(screen.getByRole('switch', { name: 'Experimental: cloud features' }));

    expect(screen.queryByRole('button', { name: 'Cloud & Magic Format' })).not.toBeInTheDocument();
    expect(localStorage.getItem('dotanote_experimental_cloud')).toBe('false');
  });
});

describe('General', () => {
  it('sends the right patch for every control', async () => {
    await renderApp();
    await open('General');
    await screen.findByRole('switch', { name: 'Sound feedback' });
    await screen.findByDisplayValue('Auto (hold to record or tap to toggle)');

    fireEvent.change(screen.getByRole('combobox', { name: 'Shortcut behavior' }), {
      target: { value: 'hold' },
    });
    await waitFor(() =>
      expect(desktop.bridge.updateDictationSettings).toHaveBeenCalledWith({ shortcutMode: 'hold' })
    );

    fireEvent.click(screen.getByRole('switch', { name: 'Paste into the app you are using' }));
    await waitFor(() =>
      expect(desktop.bridge.updateDictationSettings).toHaveBeenCalledWith({
        pasteIntoFocusedApp: false,
      })
    );

    fireEvent.click(screen.getByRole('switch', { name: 'Sound feedback' }));
    await waitFor(() =>
      expect(desktop.bridge.updateAppSettings).toHaveBeenCalledWith({ soundFeedback: true })
    );

    fireEvent.change(screen.getByRole('combobox', { name: 'Language' }), {
      target: { value: 'es' },
    });
    await waitFor(() =>
      expect(desktop.bridge.updateAppSettings).toHaveBeenCalledWith({ language: 'es' })
    );
  });

  it('offers only the languages of the active model', async () => {
    await renderApp();
    await open('General');
    const select = await screen.findByRole('combobox', { name: 'Language' });

    await waitFor(() =>
      expect(within(select).getAllByRole('option').map((option) => option.textContent)).toEqual([
        'Auto-detect',
        'Spanish',
        'English',
      ])
    );
  });

  it('shows the shortcut, the read-only cancel key and changes the shortcut by pressing keys', async () => {
    await renderApp();
    await open('General');
    const shortcut = await screen.findByRole('button', { name: 'Change transcribe shortcut' });
    expect(shortcut).toHaveTextContent('Fn');
    expect(screen.getByText('Esc')).toBeInTheDocument();

    fireEvent.click(shortcut);
    expect(shortcut).toHaveTextContent('Press new keys...');
    fireEvent.keyDown(window, { code: 'KeyD', metaKey: true, shiftKey: true });

    await waitFor(() =>
      expect(desktop.bridge.updateDictationSettings).toHaveBeenCalledWith({
        accelerator: 'Command+Shift+D',
      })
    );
  });

  it('disables the behavior choice for a shortcut other than Fn', async () => {
    removeDesktop();
    desktop = installDesktop({
      dictation: { accelerator: 'Command+Shift+Space', pasteIntoFocusedApp: true, shortcutMode: 'auto', shortcutActive: true },
    });
    await renderApp();
    await open('General');

    await screen.findByText('Cmd + Shift + Space');
    expect(screen.getByRole('combobox', { name: 'Shortcut behavior' })).toBeDisabled();
  });

  it('shows a missing permission with a button that opens its System Settings pane', async () => {
    removeDesktop();
    desktop = installDesktop({ permissions: { microphone: 'granted', accessibility: false } });
    await renderApp();
    await open('General');

    await screen.findByText('Not granted');
    expect(screen.getByText('Granted')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Open settings for Accessibility' }));

    await waitFor(() =>
      expect(desktop.bridge.openPermissionSettings).toHaveBeenCalledWith('accessibility')
    );
    expect(
      screen.queryByRole('button', { name: 'Open settings for Microphone' })
    ).not.toBeInTheDocument();
  });

  it('shows why a change was refused', async () => {
    (desktop.bridge.updateDictationSettings as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      settings: desktop.state.dictation,
      error: 'That shortcut is taken.',
    });
    await renderApp();
    await open('General');
    await screen.findByDisplayValue('Auto (hold to record or tap to toggle)');

    fireEvent.click(screen.getByRole('switch', { name: 'Paste into the app you are using' }));

    expect(await screen.findByText('That shortcut is taken.')).toBeInTheDocument();
  });
});

describe('Advanced', () => {
  it('sends the right patch for every app and transcription control', async () => {
    await renderApp();
    await open('Advanced');
    await screen.findByRole('switch', { name: 'Open at login' });
    await waitFor(() => expect(screen.getByRole('switch', { name: 'Voice detection (VAD)' })).not.toBeDisabled());

    const cases: [string, Record<string, boolean>][] = [
      ['Open at login', { openAtLogin: true }],
      ['Show recording pill', { showRecordingPill: false }],
      ['Unload model after 5 minutes', { unloadAfterIdle: true }],
      ['Voice detection (VAD)', { vad: true }],
      ['Remove filler words', { removeFillers: true }],
    ];
    for (const [name, patch] of cases) {
      fireEvent.click(screen.getByRole('switch', { name }));
      await waitFor(() => expect(desktop.bridge.updateAppSettings).toHaveBeenCalledWith(patch));
    }

    fireEvent.change(screen.getByRole('combobox', { name: 'Pill position' }), {
      target: { value: 'top-right' },
    });
    await waitFor(() =>
      expect(desktop.bridge.updateAppSettings).toHaveBeenCalledWith({ pillPosition: 'top-right' })
    );

    fireEvent.click(screen.getByRole('button', { name: 'Move…' }));
    expect(desktop.bridge.openPillChooser).toHaveBeenCalledTimes(1);
  });

  it('shows the note under voice detection when its model is missing', async () => {
    removeDesktop();
    desktop = installDesktop({
      app: {
        ...desktop.state.app,
        vad: true,
        vadAvailable: false,
        vadNote: 'The voice detection model is not installed yet.',
      },
    });
    await renderApp();
    await open('Advanced');

    expect(
      await screen.findByText('The voice detection model is not installed yet.')
    ).toBeInTheDocument();
  });
});

describe('Help', () => {
  it('answers why Fn stopped working and opens the Accessibility settings', async () => {
    await renderApp();
    await open('Help');

    expect(await screen.findByRole('heading', { name: 'Help' })).toBeInTheDocument();
    expect(screen.getByText('Fn stopped working after an update or a reinstall')).toBeInTheDocument();
    expect(screen.getByText(/remove dotanote with the − button, add it again with \+/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Open Accessibility' }));

    await waitFor(() =>
      expect(desktop.bridge.openPermissionSettings).toHaveBeenCalledWith('accessibility')
    );
  });

  it('explains that another app can use Fn too and how to pick another shortcut', async () => {
    await renderApp();
    await open('Help');

    expect(await screen.findByText('Another app also uses Fn')).toBeInTheDocument();
    expect(screen.getByText(/macOS cannot tell dotanote which other apps listen to it/)).toBeInTheDocument();
    expect(screen.getByText(/Settings > General > Shortcut/)).toBeInTheDocument();
  });

  it('explains how to tell whether dictation is ready and how to record from the window', async () => {
    await renderApp();
    await open('Help');

    expect(await screen.findByText('How do I know dictation is ready?')).toBeInTheDocument();
    expect(screen.getByText(/The bar at the bottom of the window says Ready with the dictation key/)).toBeInTheDocument();
    expect(screen.getByText(/the microphone button next to it starts and stops a recording/)).toBeInTheDocument();
  });

  it('links to the full troubleshooting guide', async () => {
    await renderApp();
    await open('Help');

    expect(await screen.findByRole('link', { name: 'Troubleshooting guide' })).toHaveAttribute(
      'href',
      'https://github.com/dotanote/dotanote/blob/main/docs/usage.md#troubleshooting'
    );
  });
});

describe('About', () => {
  it('shows the version, the author, the credits and every model license', async () => {
    await renderApp();
    await open('About');

    expect(await screen.findByText('1.2.3')).toBeInTheDocument();
    expect(screen.getByText('Made by Sebastian Lopez')).toBeInTheDocument();
    expect(screen.getByText('Free and open source (MIT).')).toBeInTheDocument();
    expect(screen.getByText(/sherpa-onnx \(Apache-2.0\)/)).toBeInTheDocument();
    expect(screen.getByText('Parakeet v3 attribution')).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'CC-BY-4.0' }).length).toBeGreaterThan(0);
  });

  it('shows the data folder and opens it', async () => {
    await renderApp();
    await open('About');

    expect(await screen.findByText('/Users/me/Library/dotanote')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Open' }));

    expect(desktop.bridge.openDataFolder).toHaveBeenCalledTimes(1);
  });
});

describe('Home', () => {
  it('lists the stored entries newest first with their time and model name', async () => {
    saveHistory(history());
    await renderApp();
    await open('Home');

    const items = entries();
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent('second note');
    expect(items[1]).toHaveTextContent('first note');
    await waitFor(() => expect(items[0]).toHaveTextContent('Parakeet v3'));
    expect(items[0]).toHaveTextContent(/2026/);
  });

  it('shows the empty state', async () => {
    await renderApp();
    await open('Home');

    expect(
      screen.getByText('No transcriptions yet. Tap fn in any app to start.')
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Clear all history' })).toBeDisabled();
  });

  it('copies through the main process and says so', async () => {
    saveHistory(history());
    const browserClipboard = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: browserClipboard },
    });
    await renderApp();
    await open('Home');

    fireEvent.click(within(entries()[0]).getByRole('button', { name: 'Copy' }));

    await waitFor(() => expect(desktop.bridge.copyText).toHaveBeenCalledWith('second note'));
    expect(await screen.findByText('Copied')).toBeInTheDocument();
    expect(browserClipboard).not.toHaveBeenCalled();
  });

  it('does not claim a copy that failed', async () => {
    saveHistory(history());
    (desktop.bridge.copyText as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error('no'));
    await renderApp();
    await open('Home');

    fireEvent.click(within(entries()[0]).getByRole('button', { name: 'Copy' }));

    expect(await screen.findByText('Copy failed')).toBeInTheDocument();
    expect(screen.queryByText('Copied')).not.toBeInTheDocument();
  });

  it('deletes one entry and keeps the other', async () => {
    saveHistory(history());
    await renderApp();
    await open('Home');

    fireEvent.click(within(entries()[0]).getByRole('button', { name: 'Delete' }));

    expect(screen.queryByText('second note')).not.toBeInTheDocument();
    expect(screen.getByText('first note')).toBeInTheDocument();
    await waitFor(() => expect(JSON.parse(localStorage.getItem('vozia-history') ?? '[]')).toHaveLength(1));
  });

  it('pins an entry to the top', async () => {
    saveHistory(history());
    await renderApp();
    await open('Home');

    fireEvent.click(within(entries()[1]).getByRole('button', { name: 'Pin' }));

    expect(entries()[0]).toHaveTextContent('first note');
  });

  it('clears everything after a confirmation, here and in the menu bar', async () => {
    saveHistory(history());
    await renderApp();
    await open('Home');

    fireEvent.click(screen.getByRole('button', { name: 'Clear all history' }));
    const dialog = screen.getByRole('alertdialog');
    expect(dialog).toHaveTextContent('This deletes all 2 transcriptions');

    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(entries()).toHaveLength(2);

    fireEvent.click(screen.getByRole('button', { name: 'Clear all history' }));
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Delete' }));

    expect(
      await screen.findByText('No transcriptions yet. Tap fn in any app to start.')
    ).toBeInTheDocument();
    expect(desktop.bridge.clearHistory).toHaveBeenCalledTimes(1);
  });

  it('reports how many entries it holds to the menu bar', async () => {
    saveHistory(history());
    await renderApp();

    await waitFor(() => expect(desktop.bridge.reportHistoryCount).toHaveBeenCalledWith(2));
  });

  it('clamps a long text behind Show more', async () => {
    saveHistory([{ ...history()[0], text: 'word '.repeat(100) }]);
    await renderApp();
    await open('Home');

    fireEvent.click(screen.getByRole('button', { name: 'Show more' }));

    expect(screen.getByRole('button', { name: 'Show less' })).toBeInTheDocument();
  });
});

describe('Models', () => {
  it('splits the models into this Mac and available, with the right action each', async () => {
    await renderApp();
    await open('Models');

    const onThisMac = (await screen.findByRole('heading', { name: 'On this Mac' })).parentElement;
    const available = screen.getByRole('heading', { name: 'Available' }).parentElement;

    expect(within(onThisMac).getByRole('radio', { name: /Parakeet v3 is the active model/ })).toHaveAttribute(
      'aria-checked',
      'true'
    );
    expect(within(onThisMac).getByRole('button', { name: 'Use Parakeet Ultra' })).toBeInTheDocument();
    expect(within(available).getByRole('button', { name: 'Download Whisper Small' })).toHaveTextContent(
      'Download'
    );
    expect(within(available).getByText('Coming soon')).toBeInTheDocument();
  });

  it('shows the languages among Spanish, English and Catalan, the size and the description', async () => {
    await renderApp();
    await open('Models');

    const whisper = (await screen.findByText('Whisper Small')).closest('li');
    expect(within(whisper).getByText('Spanish')).toBeInTheDocument();
    expect(within(whisper).getByText('English')).toBeInTheDocument();
    expect(within(whisper).getByText('Catalan')).toBeInTheDocument();
    expect(within(whisper).getByText('670 MB')).toBeInTheDocument();
    expect(within(whisper).getByText(/Small and quick/)).toBeInTheDocument();

    const parakeet = screen.getByText('Parakeet v3').closest('li');
    expect(within(parakeet).queryByText('Catalan')).not.toBeInTheDocument();
  });

  it('switches to an installed model with Use', async () => {
    await renderApp();
    await open('Models');

    fireEvent.click(await screen.findByRole('button', { name: 'Use Parakeet Ultra' }));

    await waitFor(() => expect(desktop.bridge.selectModel).toHaveBeenCalledWith(ULTRA_ID));
  });

  it('downloads an available model and follows its progress', async () => {
    await renderApp();
    await open('Models');
    desktop.bridge.selectModel.mockImplementation(() => {
      desktop.state.catalog = catalog([
        entry(V3_ID, 'Parakeet v3', 'ready'),
        entry(ULTRA_ID, 'Parakeet Ultra', 'installed'),
        entry(WHISPER_ID, 'Whisper Small', 'downloading', { progress: 0.37 }),
      ]);
      return new Promise(() => undefined);
    });

    fireEvent.click(await screen.findByRole('button', { name: 'Download Whisper Small' }));

    await waitFor(() => expect(desktop.bridge.selectModel).toHaveBeenCalledWith(WHISPER_ID));
    expect(await screen.findByText('Downloading 37%', undefined, { timeout: 4000 })).toBeInTheDocument();
    expect(screen.getByRole('progressbar', { name: 'Downloading Whisper Small' })).toHaveAttribute(
      'aria-valuenow',
      '37'
    );
    expect(screen.queryByRole('button', { name: 'Download Whisper Small' })).not.toBeInTheDocument();
  });

  it('shows why a model could not be selected', async () => {
    desktop.bridge.selectModel.mockRejectedValueOnce(
      new Error("Error invoking remote method 'x': Error: The download failed.")
    );
    await renderApp();
    await open('Models');

    fireEvent.click(await screen.findByRole('button', { name: 'Download Whisper Small' }));

    expect(await screen.findByText('The download failed.')).toBeInTheDocument();
  });

  it('deletes an installed model only after an inline confirmation', async () => {
    await renderApp();
    await open('Models');

    fireEvent.click(await screen.findByRole('button', { name: 'Delete Parakeet Ultra' }));
    expect(screen.getByText('Delete Parakeet Ultra? It frees 670 MB.')).toBeInTheDocument();
    expect(desktop.bridge.deleteModel).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByText(/It frees/)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Delete Parakeet Ultra' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm delete Parakeet Ultra' }));

    await waitFor(() => expect(desktop.bridge.deleteModel).toHaveBeenCalledWith(ULTRA_ID));
  });

  it('never offers to delete the active model', async () => {
    await renderApp();
    await open('Models');

    await screen.findByRole('button', { name: 'Delete Parakeet Ultra' });
    expect(screen.queryByRole('button', { name: 'Delete Parakeet v3' })).not.toBeInTheDocument();
  });

  it('offers a retry when the active model failed to download', async () => {
    removeDesktop();
    desktop = installDesktop({
      catalog: catalog([entry(V3_ID, 'Parakeet v3', 'error', { message: 'Network down.' })]),
    });
    await renderApp();
    await open('Models');

    expect(await screen.findByText('Network down.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));

    await waitFor(() => expect(desktop.bridge.downloadModel).toHaveBeenCalledTimes(1));
  });

  it('links the license of every model', async () => {
    await renderApp();
    await open('Models');

    const links = await screen.findAllByRole('link', { name: 'CC-BY-4.0' });
    expect(links[0]).toHaveAttribute('href', 'https://creativecommons.org/licenses/by/4.0/');
  });
});

describe('dictation in the window', () => {
  it('never shows or focuses the window by itself', async () => {
    const focus = vi.spyOn(window, 'focus');
    await renderApp();
    await screen.findByText('Ready');
    act(() => desktop.emitNotice({ type: 'info', title: 'Hello', description: 'World' }));

    expect(focus).not.toHaveBeenCalled();
  });
});
