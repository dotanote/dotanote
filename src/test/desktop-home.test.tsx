import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DesktopApp } from '../desktop/DesktopApp';
import { saveHistory } from '../lib/history';
import { TranscriptionResult } from '../services/transcription';
import { DesktopRecording } from '../types';
import { FakeDesktop, V3_ID, installDesktop, removeDesktop } from './desktop-fixtures';

const WAIT = { timeout: 3000 };
const WAV = new Uint8Array([82, 73, 70, 70]);

let desktop: FakeDesktop;
let recordings: DesktopRecording[];
let readRecording: ReturnType<typeof vi.fn>;
let removeRecording: ReturnType<typeof vi.fn>;
let play: ReturnType<typeof vi.fn>;
let pause: ReturnType<typeof vi.fn>;
let createObjectUrl: ReturnType<typeof vi.fn<(blob: Blob) => string>>;
let revokeObjectUrl: ReturnType<typeof vi.fn<(url: string) => void>>;

function history(): TranscriptionResult[] {
  const metadata = { modelId: V3_ID, modelName: 'sherpa-onnx-parakeet', providerName: 'Local' };
  return [
    { id: 'old', text: 'first note', timestamp: new Date('2026-12-01T10:00:00').getTime(), metadata },
    { id: 'new', text: 'second note', timestamp: new Date('2026-12-02T10:00:00').getTime(), metadata },
    { id: 'mid', text: 'third note', timestamp: new Date('2026-12-01T12:00:00').getTime(), metadata },
  ];
}

function entries() {
  return within(screen.getByRole('main')).getAllByRole('listitem');
}

function entryOf(text: string): HTMLElement {
  const item = entries().find((candidate) => candidate.textContent?.includes(text));
  if (!item) throw new Error(`no entry with ${text}`);
  return item;
}

/** The audio element the player of an entry controls. */
function audioElement(): HTMLAudioElement {
  const audio = document.querySelector('audio');
  if (!audio) throw new Error('no audio element');
  return audio;
}

function setMediaState(audio: HTMLAudioElement, state: { currentTime?: number; duration?: number }) {
  for (const [key, value] of Object.entries(state)) {
    Object.defineProperty(audio, key, { configurable: true, value });
  }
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
  recordings = [{ id: 'new', durationMs: 12000 }];
  readRecording = vi.fn().mockResolvedValue(WAV);
  removeRecording = vi.fn().mockResolvedValue(undefined);
  Object.assign((window as unknown as { dotanoteDesktop: object }).dotanoteDesktop, {
    listRecordings: vi.fn(() => Promise.resolve(recordings)),
    readRecording,
    removeRecording,
  });
  play = vi.fn().mockResolvedValue(undefined);
  pause = vi.fn();
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(play as never);
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(pause as never);
  createObjectUrl = vi.fn((_blob: Blob) => 'blob:dotanote-audio');
  revokeObjectUrl = vi.fn();
  URL.createObjectURL = createObjectUrl;
  URL.revokeObjectURL = revokeObjectUrl;
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  removeDesktop();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('audio of a note', () => {
  it('shows a player only on the entries that have audio', async () => {
    saveHistory(history());
    await renderApp();

    expect(await within(entryOf('second note')).findByRole('button', { name: 'Play audio' })).toBeInTheDocument();
    expect(within(entryOf('first note')).queryByRole('button', { name: 'Play audio' })).not.toBeInTheDocument();
    expect(within(entryOf('third note')).queryByRole('button', { name: 'Play audio' })).not.toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Play audio' })).toHaveLength(1);
  });

  it('shows no player when the app cannot list audio', async () => {
    delete (window as unknown as { dotanoteDesktop: { listRecordings?: unknown } }).dotanoteDesktop.listRecordings;
    saveHistory(history());
    await renderApp();
    await screen.findByText('second note');

    expect(screen.queryByRole('button', { name: 'Play audio' })).not.toBeInTheDocument();
  });

  it('shows the length before playing and loads nothing until play', async () => {
    saveHistory(history());
    await renderApp();
    const player = await within(entryOf('second note')).findByRole('group', { name: 'Audio' });

    expect(player).toHaveTextContent('0:00 / 0:12');
    expect(within(player).getByRole('progressbar', { name: 'Audio progress' })).toHaveAttribute('aria-valuenow', '0');
    expect(readRecording).not.toHaveBeenCalled();
  });

  it('reads the file through the app, plays it from a blob and pauses it', async () => {
    saveHistory(history());
    await renderApp();
    const item = entryOf('second note');

    fireEvent.click(await within(item).findByRole('button', { name: 'Play audio' }));

    await waitFor(() => expect(readRecording).toHaveBeenCalledWith('new'), WAIT);
    await waitFor(() => expect(play).toHaveBeenCalledTimes(1), WAIT);
    const blob = createObjectUrl.mock.calls[0][0];
    expect(blob.type).toBe('audio/wav');
    expect(audioElement()).toHaveAttribute('src', 'blob:dotanote-audio');

    act(() => {
      fireEvent.play(audioElement());
    });
    fireEvent.click(await within(item).findByRole('button', { name: 'Pause audio' }));
    expect(pause).toHaveBeenCalledTimes(1);
    act(() => {
      fireEvent.pause(audioElement());
    });
    expect(await within(item).findByRole('button', { name: 'Play audio' })).toBeInTheDocument();
  });

  it('shows the elapsed and total time and fills the thin bar as it plays', async () => {
    saveHistory(history());
    await renderApp();
    const item = entryOf('second note');
    fireEvent.click(await within(item).findByRole('button', { name: 'Play audio' }));
    await waitFor(() => expect(play).toHaveBeenCalled(), WAIT);

    setMediaState(audioElement(), { duration: 10, currentTime: 2.5 });
    act(() => {
      fireEvent.loadedMetadata(audioElement());
    });
    act(() => {
      fireEvent.timeUpdate(audioElement());
    });

    const player = within(item).getByRole('group', { name: 'Audio' });
    expect(player).toHaveTextContent('0:02 / 0:10');
    expect(within(player).getByRole('progressbar', { name: 'Audio progress' })).toHaveAttribute(
      'aria-valuenow',
      '25'
    );
  });

  it('goes back to the start when it ends and plays again without reading the file twice', async () => {
    saveHistory(history());
    await renderApp();
    const item = entryOf('second note');
    fireEvent.click(await within(item).findByRole('button', { name: 'Play audio' }));
    await waitFor(() => expect(play).toHaveBeenCalledTimes(1), WAIT);

    setMediaState(audioElement(), { duration: 10, currentTime: 10 });
    act(() => {
      fireEvent.loadedMetadata(audioElement());
    });
    act(() => {
      fireEvent.ended(audioElement());
    });
    expect(within(item).getByRole('group', { name: 'Audio' })).toHaveTextContent('0:00 / 0:10');

    fireEvent.click(within(item).getByRole('button', { name: 'Play audio' }));
    await waitFor(() => expect(play).toHaveBeenCalledTimes(2), WAIT);
    expect(readRecording).toHaveBeenCalledTimes(1);
  });

  it('says so when the file cannot be read, and shows no blob', async () => {
    readRecording.mockResolvedValue(null);
    saveHistory(history());
    await renderApp();
    const item = entryOf('second note');

    fireEvent.click(await within(item).findByRole('button', { name: 'Play audio' }));

    expect(await within(item).findByText('Audio not available')).toBeInTheDocument();
    expect(play).not.toHaveBeenCalled();
    expect(createObjectUrl).not.toHaveBeenCalled();
  });

  it('releases the blob when the entry goes away', async () => {
    saveHistory(history());
    await renderApp();
    const item = entryOf('second note');
    fireEvent.click(await within(item).findByRole('button', { name: 'Play audio' }));
    await waitFor(() => expect(play).toHaveBeenCalled(), WAIT);

    fireEvent.click(within(item).getByRole('button', { name: 'Delete' }));

    await waitFor(() => expect(revokeObjectUrl).toHaveBeenCalledWith('blob:dotanote-audio'));
  });

  it('deletes the audio of an entry together with the entry', async () => {
    saveHistory(history());
    await renderApp();
    const item = entryOf('second note');
    await within(item).findByRole('button', { name: 'Play audio' });

    fireEvent.click(within(item).getByRole('button', { name: 'Delete' }));

    expect(screen.queryByText('second note')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Play audio' })).not.toBeInTheDocument();
    await waitFor(() => expect(removeRecording).toHaveBeenCalledWith('new'));
    expect(removeRecording).toHaveBeenCalledTimes(1);
  });

  it('keeps the audio of the other entries when one entry is deleted', async () => {
    saveHistory(history());
    await renderApp();
    await within(entryOf('second note')).findByRole('button', { name: 'Play audio' });

    fireEvent.click(within(entryOf('first note')).getByRole('button', { name: 'Delete' }));

    expect(screen.getByRole('button', { name: 'Play audio' })).toBeInTheDocument();
    expect(removeRecording).not.toHaveBeenCalledWith('new');
  });

  it('clears the history and every player, and asks the main process to delete all the audio', async () => {
    saveHistory(history());
    await renderApp();
    await screen.findByRole('button', { name: 'Play audio' });

    fireEvent.click(screen.getByRole('button', { name: 'Clear all history' }));
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Delete' }));

    expect(await screen.findByText(/No transcriptions yet/)).toBeInTheDocument();
    expect(desktop.bridge.clearHistory).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('button', { name: 'Play audio' })).not.toBeInTheDocument();
  });

  it('drops the players when the menu bar clears the history', async () => {
    let cleared: () => void = () => undefined;
    (window as unknown as { dotanoteDesktop: { onHistoryCleared: unknown } }).dotanoteDesktop.onHistoryCleared = (
      listener: () => void
    ) => {
      cleared = listener;
      return () => undefined;
    };
    saveHistory(history());
    await renderApp();
    await screen.findByRole('button', { name: 'Play audio' });

    recordings = [];
    act(() => cleared());

    expect(await screen.findByText(/No transcriptions yet/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Play audio' })).not.toBeInTheDocument();
  });
});

describe('copy feedback', () => {
  it('shows a check, and no lightning, for a second and a half after a copy', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    saveHistory(history());
    await renderApp();
    const copy = within(entryOf('second note')).getByRole('button', { name: 'Copy' });
    expect(copy.querySelector('.lucide-copy')).not.toBeNull();

    fireEvent.click(copy);

    await waitFor(() => expect(copy.querySelector('.lucide-check')).not.toBeNull());
    expect(copy.querySelector('.lucide-copy')).toBeNull();
    expect(copy.querySelector('.lucide-zap')).toBeNull();
    expect(copy.querySelector('svg')).not.toBeNull();
    expect(screen.getByText('Copied')).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(1400);
    });
    expect(copy.querySelector('.lucide-check')).not.toBeNull();
    act(() => {
      vi.advanceTimersByTime(200);
    });
    await waitFor(() => expect(copy.querySelector('.lucide-copy')).not.toBeNull());
    expect(screen.queryByText('Copied')).not.toBeInTheDocument();
  });

  it('shows the failure state, not a check, when the copy failed', async () => {
    (desktop.bridge.copyText as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error('no'));
    saveHistory(history());
    await renderApp();
    const copy = within(entryOf('second note')).getByRole('button', { name: 'Copy' });

    fireEvent.click(copy);

    expect(await screen.findByText('Copy failed')).toBeInTheDocument();
    expect(copy.querySelector('.lucide-check')).toBeNull();
    expect(copy.querySelector('.lucide-circle-x, .lucide-x')).not.toBeNull();
  });
});

describe('pin', () => {
  it('flips in the same render as the click, with no transition, and persists after', async () => {
    saveHistory(history());
    await renderApp();
    const pin = within(entryOf('first note')).getByRole('button', { name: 'Pin' });
    expect(pin.className).not.toMatch(/transition/);

    fireEvent.click(pin);

    const unpin = within(entryOf('first note')).getByRole('button', { name: 'Unpin' });
    expect(unpin).toHaveAttribute('aria-pressed', 'true');
    expect(unpin.className).not.toMatch(/transition/);
    expect(entryOf('first note').className).not.toMatch(/transition/);
    expect(entries()[0]).toHaveTextContent('first note');

    await waitFor(() => {
      const stored = JSON.parse(localStorage.getItem('vozia-history') ?? '[]') as TranscriptionResult[];
      expect(stored.find((entry) => entry.id === 'old')?.isPinned).toBe(true);
    });
  });

  it('unpins at once as well', async () => {
    saveHistory(history().map((entry) => (entry.id === 'old' ? { ...entry, isPinned: true } : entry)));
    await renderApp();

    fireEvent.click(within(entryOf('first note')).getByRole('button', { name: 'Unpin' }));

    expect(within(entryOf('first note')).getByRole('button', { name: 'Pin' })).toHaveAttribute(
      'aria-pressed',
      'false'
    );
    expect(entries()[0]).toHaveTextContent('second note');
  });
});
