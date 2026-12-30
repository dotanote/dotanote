import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DesktopApp } from '../desktop/DesktopApp';
import { DictationRecorder } from '../lib/desktop-dictation';
import {
  FakeDesktop,
  ULTRA_ID,
  V3_ID,
  catalog,
  entry,
  installDesktop,
  removeDesktop,
} from './desktop-fixtures';

const micRecorder = vi.hoisted(() => ({ createMicRecorder: vi.fn() }));
vi.mock('../lib/mic-recorder', () => micRecorder);
vi.mock('../lib/audio', () => ({
  decodeBlobToMono16k: () => Promise.resolve(new Float32Array([0.5])),
}));

const WAIT = { timeout: 3000 };
const METADATA = { modelId: V3_ID, modelName: 'parakeet', providerName: 'Local' };

let desktop: FakeDesktop;
let recorder: DictationRecorder & { started: number };

function fakeRecorder() {
  const next = {
    started: 0,
    start: () => {
      next.started += 1;
      return Promise.resolve();
    },
    stop: () => Promise.resolve({ blob: new Blob(['voice']), silent: false }),
    cancel: () => undefined,
  };
  return next;
}

async function renderApp() {
  render(<DesktopApp />);
  await screen.findByRole('navigation', { name: 'Sections' });
}

function footer() {
  return screen.getByRole('contentinfo');
}

function home() {
  return screen.getByRole('main');
}

async function open(name: string) {
  fireEvent.click(within(screen.getByRole('navigation', { name: 'Sections' })).getByRole('button', { name }));
  await screen.findByRole('heading', { name });
}

beforeEach(() => {
  localStorage.clear();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  desktop = installDesktop();
  desktop.bridge.getModelStatus.mockResolvedValue({ status: 'ready', modelName: 'parakeet' });
  desktop.bridge.transcribe.mockResolvedValue({ text: 'from the button', metadata: METADATA });
  recorder = fakeRecorder();
  micRecorder.createMicRecorder.mockReset();
  micRecorder.createMicRecorder.mockImplementation(() => recorder);
});

afterEach(() => {
  removeDesktop();
  vi.restoreAllMocks();
});

describe('the record pill of Home', () => {
  it('is in the notes panel of Home and not in the bottom bar', async () => {
    await renderApp();

    const pill = within(home()).getByRole('button', { name: 'Start recording' });
    expect(pill).toHaveTextContent('Start recording');
    expect(within(footer()).queryByRole('button', { name: 'Start recording' })).not.toBeInTheDocument();
  });

  it('is only on Home', async () => {
    await renderApp();

    for (const page of ['Dictionary', 'Transcript', 'General', 'Models', 'Advanced', 'Help', 'About']) {
      await open(page);
      expect(screen.queryByRole('button', { name: 'Start recording' }), page).not.toBeInTheDocument();
    }

    await open('Home');
    expect(within(home()).getByRole('button', { name: 'Start recording' })).toBeInTheDocument();
  });

  it('starts recording when clicked and offers to stop it', async () => {
    await renderApp();
    const button = await waitFor(() => {
      const found = within(home()).getByRole('button', { name: 'Start recording' });
      expect(found).toBeEnabled();
      return found;
    }, WAIT);

    fireEvent.click(button);

    const stop = await within(home()).findByRole('button', { name: 'Stop recording' });
    expect(stop).toBeEnabled();
    expect(stop).toHaveTextContent('Stop recording');
    expect(recorder.started).toBe(1);
    expect(within(footer()).getByRole('status')).toHaveTextContent('Parakeet v3 · Recording');
  });

  it('stops, transcribes and keeps the note when clicked again, disabled while it transcribes', async () => {
    let finish: (value: unknown) => void = () => undefined;
    desktop.bridge.transcribe.mockImplementation(() =>
      new Promise((resolve) => {
        finish = resolve;
      })
    );
    await renderApp();
    const start = await within(home()).findByRole('button', { name: 'Start recording' });
    await waitFor(() => expect(start).toBeEnabled(), WAIT);

    fireEvent.click(start);
    fireEvent.click(await within(home()).findByRole('button', { name: 'Stop recording' }));

    const busy = await within(home()).findByRole('button', { name: 'Transcribing' });
    expect(busy).toBeDisabled();
    expect(busy).toHaveTextContent('Transcribing…');
    expect(within(footer()).getByRole('status')).toHaveTextContent('Parakeet v3 · Transcribing');

    await act(() => {
      finish({ text: 'from the button', metadata: METADATA });
      return Promise.resolve();
    });

    expect(await within(home()).findByRole('button', { name: 'Start recording' })).toBeEnabled();
    expect(desktop.bridge.insertText).toHaveBeenCalledWith('from the button');
    expect(await screen.findByText('from the button')).toBeInTheDocument();
  });

  it('is the same flow as the shortcut: the shortcut stops what the button started', async () => {
    await renderApp();
    await waitFor(
      () => expect(within(home()).getByRole('button', { name: 'Start recording' })).toBeEnabled(),
      WAIT
    );

    fireEvent.click(within(home()).getByRole('button', { name: 'Start recording' }));
    await within(home()).findByRole('button', { name: 'Stop recording' });
    act(() => desktop.emitToggle());

    await waitFor(() => expect(desktop.bridge.transcribe).toHaveBeenCalledTimes(1), WAIT);
  });

  it('is disabled while there is no model to dictate with, and the footer says why', async () => {
    removeDesktop();
    desktop = installDesktop({
      catalog: catalog([
        entry(V3_ID, 'Parakeet v3', 'not-installed'),
        entry(ULTRA_ID, 'Parakeet Ultra', 'not-installed'),
      ]),
    });
    await renderApp();

    expect(await within(footer()).findByText('No model yet. Download one in Models.')).toBeInTheDocument();
    expect(within(home()).getByRole('button', { name: 'Start recording' })).toBeDisabled();
  });
});

describe('the dictation status of the bottom bar', () => {
  it('says Ready with the dictation key', async () => {
    await renderApp();

    const status = await within(footer()).findByText('Ready');
    expect(status.closest('[role="status"]')).toHaveTextContent('Parakeet v3 · Ready · Fn');
  });

  it('follows the shortcut: not active when the main process says so, ready when it is back', async () => {
    await renderApp();
    await within(footer()).findByText('Ready');

    act(() => desktop.emitDictationSettings({ shortcutActive: false }));
    expect(await within(footer()).findByText('Fn is not active')).toBeInTheDocument();
    expect(within(footer()).getByRole('status')).toHaveTextContent('Parakeet v3 · Fn is not active');

    act(() => desktop.emitDictationSettings({ shortcutActive: true }));
    expect(await within(footer()).findByText('Ready')).toBeInTheDocument();
    expect(within(footer()).queryByText('Fn is not active')).not.toBeInTheDocument();
  });

  it('shows the new key after the shortcut changes', async () => {
    await renderApp();
    await within(footer()).findByText('Ready');

    act(() => desktop.emitDictationSettings({ accelerator: 'CommandOrControl+Shift+Space' }));

    await waitFor(
      () => expect(within(footer()).getByRole('status')).toHaveTextContent('Ready · Cmd + Shift + Space'),
      WAIT
    );
  });

  it('stops listening to the main process when the window closes', async () => {
    const view = render(<DesktopApp />);
    await screen.findByRole('navigation', { name: 'Sections' });
    await within(footer()).findByText('Ready');

    view.unmount();

    expect(() => desktop.emitDictationSettings({ shortcutActive: false })).not.toThrow();
  });
});
