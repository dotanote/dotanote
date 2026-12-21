import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DesktopApp } from '../desktop/DesktopApp';
import { preventFileNavigation } from '../desktop/transcribe-file';
import { decodeBlobToMono16k } from '../lib/audio';
import { loadHistory } from '../lib/history';
import { DictationState } from '../types';
import { FakeDesktop, installDesktop, removeDesktop } from './desktop-fixtures';

const dictation = vi.hoisted((): { state: DictationState } => ({ state: 'idle' }));

vi.mock('../hooks/useDesktopDictation', () => ({
  useDesktopDictation: () => ({ state: dictation.state }),
}));

vi.mock('../lib/audio', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/audio')>()),
  decodeBlobToMono16k: vi.fn(),
}));

const RATE = 16000;
const WAIT = { timeout: 3000 };
const METADATA = { modelId: 'm', modelName: 'parakeet', providerName: 'Local' };

let desktop: FakeDesktop;
const decode = vi.mocked(decodeBlobToMono16k);

function nav() {
  return screen.getByRole('navigation', { name: 'Sections' });
}

function tone(seconds: number): Float32Array {
  const samples = new Float32Array(Math.round(seconds * RATE));
  for (let index = 0; index < samples.length; index += 1) {
    samples[index] = 0.5 * Math.sin((2 * Math.PI * 440 * index) / RATE);
  }
  return samples;
}

function audioFile(name = 'meeting.m4a', type = 'audio/mp4', size = 1024): File {
  const file = new File(['audio'], name, { type });
  Object.defineProperty(file, 'size', { value: size });
  return file;
}

async function renderApp() {
  const view = render(<DesktopApp />);
  await screen.findByRole('navigation', { name: 'Sections' });
  return view;
}

async function openTranscript() {
  await renderApp();
  fireEvent.click(within(nav()).getByRole('button', { name: 'Transcript' }));
  return screen.findByRole('heading', { name: 'Transcript' });
}

function dropFile(target: Element | Window, file: File) {
  fireEvent.drop(target, { dataTransfer: { files: [file], types: ['Files'] } });
}

beforeEach(() => {
  localStorage.clear();
  desktop = installDesktop();
  decode.mockReset();
  dictation.state = 'idle';
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  removeDesktop();
  vi.restoreAllMocks();
});

describe('sidebar entry', () => {
  it('sits after Dictionary and before the Settings group', async () => {
    await renderApp();

    const labels = [...nav().querySelectorAll('button')].map((button) => button.textContent);
    expect(labels.slice(0, 4)).toEqual(['Home', 'Dictionary', 'Transcript', 'Settings']);
  });

  it('opens a page titled Transcript with the drop zone', async () => {
    await openTranscript();

    expect(within(nav()).getByRole('button', { name: 'Transcript' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByText('Drop an audio file here')).toBeInTheDocument();
    expect(screen.getByText(/up to 10 minutes/)).toBeInTheDocument();
  });
});

describe('transcribing a dropped file', () => {
  it('transcribes every chunk in order, keeps one note with its audio and offers it on Home', async () => {
    const samples = tone(60);
    decode.mockResolvedValue(samples);
    desktop.bridge.transcribe
      .mockResolvedValueOnce({ text: 'one', metadata: METADATA })
      .mockResolvedValueOnce({ text: 'two', metadata: METADATA })
      .mockResolvedValueOnce({ text: 'three', metadata: METADATA });
    await openTranscript();

    dropFile(screen.getByRole('group', { name: 'Audio file drop zone' }), audioFile());

    await screen.findByText(/Done/, undefined, WAIT);
    expect(desktop.bridge.transcribe).toHaveBeenCalledTimes(3);
    const sent = desktop.bridge.transcribe.mock.calls.map((call) => (call[0] as Float32Array).length);
    expect(sent.reduce((sum, length) => sum + length, 0)).toBe(samples.length);
    sent.forEach((length) => expect(length).toBeLessThanOrEqual(25 * RATE));

    // The history is written to storage in an effect, after the page shows Done.
    await waitFor(() => expect(loadHistory()).toHaveLength(1));
    const notes = loadHistory();
    expect(notes[0].text).toBe('one two three');
    expect(notes[0].metadata).toEqual(METADATA);
    await waitFor(() => expect(desktop.bridge.saveRecording).toHaveBeenCalledTimes(1));
    const [id, saved] = desktop.bridge.saveRecording.mock.calls[0] as unknown as [string, Float32Array];
    expect(id).toBe(notes[0].id);
    expect(saved).toBe(samples);

    fireEvent.click(screen.getByRole('button', { name: 'Show note' }));
    expect(await screen.findByRole('heading', { name: 'Home' })).toBeInTheDocument();
    expect(screen.getByText('one two three')).toBeInTheDocument();
  });

  it('accepts a drop anywhere on the window while on the page', async () => {
    decode.mockResolvedValue(tone(5));
    desktop.bridge.transcribe.mockResolvedValue({ text: 'hello', metadata: METADATA });
    await openTranscript();

    dropFile(within(nav()).getByRole('button', { name: 'Home' }), audioFile('voice.mp3', 'audio/mpeg'));

    await screen.findByText(/Done/, undefined, WAIT);
    expect(loadHistory().map((note) => note.text)).toEqual(['hello']);
  });

  it('shows the part being transcribed while it works', async () => {
    decode.mockResolvedValue(tone(60));
    let release: (value: { text: string; metadata: typeof METADATA }) => void = () => undefined;
    desktop.bridge.transcribe
      .mockResolvedValueOnce({ text: 'one', metadata: METADATA })
      .mockImplementationOnce(() => new Promise((resolve) => (release = resolve)))
      .mockResolvedValue({ text: 'three', metadata: METADATA });
    await openTranscript();

    dropFile(screen.getByRole('group', { name: 'Audio file drop zone' }), audioFile());

    expect(await screen.findByText('Transcribing part 2 of 3', undefined, WAIT)).toBeInTheDocument();
    expect(screen.getByRole('progressbar')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Choose file' })).toBeDisabled();

    await act(() => {
      release({ text: 'two', metadata: METADATA });
      return Promise.resolve();
    });
    await screen.findByText(/Done/, undefined, WAIT);
  });

  it('highlights the zone while a file is dragged over the window', async () => {
    await openTranscript();
    const zone = screen.getByRole('group', { name: 'Audio file drop zone' });

    fireEvent.dragEnter(window, { dataTransfer: { types: ['Files'] } });
    expect(screen.getByText('Release to transcribe')).toBeInTheDocument();
    expect(zone).toHaveClass('border-accent');

    fireEvent.dragLeave(window, { dataTransfer: { types: ['Files'] } });
    expect(screen.getByText('Drop an audio file here')).toBeInTheDocument();
  });

  it('turns the drop zone off while a dictation is recording and says why', async () => {
    dictation.state = 'recording';
    await openTranscript();

    expect(screen.getByRole('button', { name: 'Choose file' })).toBeDisabled();
    expect(screen.getByText(/dictation is in progress/i)).toBeInTheDocument();

    dropFile(screen.getByRole('group', { name: 'Audio file drop zone' }), audioFile());
    await act(() => Promise.resolve());

    expect(decode).not.toHaveBeenCalled();
    expect(desktop.bridge.transcribe).not.toHaveBeenCalled();
    expect(loadHistory()).toEqual([]);
  });
});

describe('files that are refused', () => {
  async function expectRefused(file: File, message: RegExp, options: { transcribed?: boolean } = {}) {
    await openTranscript();
    dropFile(screen.getByRole('group', { name: 'Audio file drop zone' }), file);

    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(loadHistory()).toEqual([]);
    if (!options.transcribed) expect(desktop.bridge.transcribe).not.toHaveBeenCalled();
    expect(desktop.bridge.saveRecording).not.toHaveBeenCalled();
  }

  it('rejects a type that is not audio', async () => {
    await expectRefused(audioFile('notes.pdf', 'application/pdf'), /Unsupported file/);
    expect(decode).not.toHaveBeenCalled();
  });

  it('rejects a format the browser cannot decode', async () => {
    await expectRefused(audioFile('call.amr', 'audio/amr'), /Unsupported file/);
  });

  it('rejects a huge file before decoding it', async () => {
    await expectRefused(audioFile('big.wav', 'audio/wav', 300 * 1024 * 1024), /larger than 200 MB/);
    expect(decode).not.toHaveBeenCalled();
  });

  it('rejects more than one file', async () => {
    await openTranscript();
    fireEvent.drop(screen.getByRole('group', { name: 'Audio file drop zone' }), {
      dataTransfer: { files: [audioFile(), audioFile('b.mp3', 'audio/mpeg')], types: ['Files'] },
    });

    expect(await screen.findByRole('alert')).toHaveTextContent('Drop one file at a time.');
    expect(desktop.bridge.transcribe).not.toHaveBeenCalled();
  });

  it('rejects audio longer than 10 minutes after decoding it', async () => {
    decode.mockResolvedValue(new Float32Array(12.5 * 60 * RATE));
    await expectRefused(audioFile(), /12 min 30 s long.*limit is 10 minutes/);
    expect(decode).toHaveBeenCalledTimes(1);
  });

  it('says so when the file cannot be decoded', async () => {
    decode.mockRejectedValue(new Error('EncodingError'));
    await expectRefused(audioFile(), /could not be read as audio/);
  });

  it('says so when the model is not ready, before decoding', async () => {
    desktop.bridge.getModelStatus.mockResolvedValue({ status: 'loading' });
    await expectRefused(audioFile(), /Model still loading/);
    expect(decode).not.toHaveBeenCalled();
  });

  it('points to Models when no model is installed', async () => {
    desktop.bridge.getModelStatus.mockResolvedValue({ status: 'not-installed' });
    await expectRefused(audioFile(), /No model yet/);
  });

  it('keeps the history unchanged when the model fails on a later chunk', async () => {
    decode.mockResolvedValue(tone(60));
    desktop.bridge.transcribe
      .mockResolvedValueOnce({ text: 'one', metadata: METADATA })
      .mockRejectedValueOnce(new Error('Local transcription failed.'));
    await openTranscript();

    dropFile(screen.getByRole('group', { name: 'Audio file drop zone' }), audioFile());

    expect(await screen.findByRole('alert', undefined, WAIT)).toHaveTextContent('Local transcription failed.');
    expect(loadHistory()).toEqual([]);
    expect(desktop.bridge.saveRecording).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Choose file' })).toBeEnabled();
  });

  it('reports a file with no speech and keeps no note', async () => {
    decode.mockResolvedValue(tone(5));
    desktop.bridge.transcribe.mockResolvedValue({ text: '', metadata: METADATA, noSpeech: true });

    await expectRefused(audioFile(), /No clear speech/, { transcribed: true });
  });
});

describe('a file dropped anywhere', () => {
  it('never lets the window navigate to it', () => {
    const stop = preventFileNavigation(window);
    const over = new Event('dragover', { cancelable: true });
    const drop = new Event('drop', { cancelable: true });

    window.dispatchEvent(over);
    window.dispatchEvent(drop);

    expect(over.defaultPrevented).toBe(true);
    expect(drop.defaultPrevented).toBe(true);

    stop();
    const after = new Event('drop', { cancelable: true });
    window.dispatchEvent(after);
    expect(after.defaultPrevented).toBe(false);
  });
});
