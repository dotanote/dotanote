import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';

import App from '../App';

const orchestrator = vi.hoisted(() => ({
  transcribe: vi.fn(),
  enhance: vi.fn(),
}));

vi.mock('../services/AIOrchestrator', () => ({
  AIOrchestrator: class {
    transcribe = orchestrator.transcribe;
    enhance = orchestrator.enhance;
  },
}));

const FAKE_STREAM = { getTracks: () => [] } as unknown as MediaStream;
const getUserMedia = vi.fn();

class FakeMediaRecorder {
  ondataavailable: ((event: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;

  start() {
    // The app only needs the recorder to exist while it records.
  }

  stop() {
    this.ondataavailable?.({ data: new Blob(['voice'], { type: 'audio/webm' }) });
    void this.onstop?.();
  }
}

const TRANSCRIPT = 'hold to talk works';
const WAIT = { timeout: 5000 };
const TEST_TIMEOUT = 20000;

type Listener = () => void;

function installDesktop() {
  const channels: Record<'start' | 'stop' | 'cancel', Set<Listener>> = {
    start: new Set(),
    stop: new Set(),
    cancel: new Set(),
  };
  const subscribe = (name: keyof typeof channels) => (listener: Listener) => {
    channels[name].add(listener);
    return () => channels[name].delete(listener);
  };
  const reportDictationState = vi.fn();
  const insertText = vi.fn().mockResolvedValue({ copied: true, pasted: true });

  (window as unknown as { dotanoteDesktop?: unknown }).dotanoteDesktop = {
    isDesktop: true,
    getModelStatus: vi.fn().mockResolvedValue({ status: 'ready', modelName: 'parakeet' }),
    onModelStatus: vi.fn().mockReturnValue(() => undefined),
    onNotice: vi.fn().mockReturnValue(() => undefined),
    getModelCatalog: vi.fn().mockResolvedValue(null),
    insertText,
    onDictationStart: subscribe('start'),
    onDictationStop: subscribe('stop'),
    onDictationCancel: subscribe('cancel'),
    reportDictationState,
  };

  return {
    insertText,
    reportDictationState,
    emit: (name: keyof typeof channels) =>
      act(() => {
        channels[name].forEach((listener) => listener());
      }),
    states: () => reportDictationState.mock.calls.map(([state]) => state as string),
  };
}

const flushEffects = () => act(() => Promise.resolve());

beforeEach(() => {
  localStorage.clear();
  delete (window as unknown as { dotanoteDesktop?: unknown }).dotanoteDesktop;

  orchestrator.transcribe.mockReset();
  orchestrator.transcribe.mockResolvedValue({
    text: TRANSCRIPT,
    metadata: { modelName: 'parakeet', providerName: 'Local' },
  });

  vi.stubGlobal('MediaRecorder', FakeMediaRecorder);
  getUserMedia.mockReset();
  getUserMedia.mockResolvedValue(FAKE_STREAM);
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: { getUserMedia, enumerateDevices: vi.fn().mockResolvedValue([]) },
  });
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText: vi.fn().mockResolvedValue(undefined) },
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('hold to talk in the window', { timeout: TEST_TIMEOUT }, () => {
  it('records on start and transcribes and pastes on stop', async () => {
    const desktop = installDesktop();
    render(<App />);

    await desktop.emit('start');
    expect(await screen.findByRole('button', { name: 'Stop Recording' }, WAIT)).toBeInTheDocument();
    await flushEffects();

    await desktop.emit('stop');
    await waitFor(() => expect(orchestrator.transcribe).toHaveBeenCalledTimes(1), WAIT);
    await waitFor(() => expect(desktop.insertText).toHaveBeenCalledWith(TRANSCRIPT), WAIT);
    expect(await screen.findByRole('button', { name: 'Start Recording' }, WAIT)).toBeInTheDocument();
  });

  it('applies a release that arrives while the microphone is still opening', async () => {
    const desktop = installDesktop();
    let openMicrophone: (stream: MediaStream) => void = () => undefined;
    getUserMedia.mockReturnValue(new Promise<MediaStream>((resolve) => (openMicrophone = resolve)));
    render(<App />);

    await desktop.emit('start');
    await desktop.emit('stop');
    expect(orchestrator.transcribe).not.toHaveBeenCalled();

    await act(async () => openMicrophone(FAKE_STREAM));

    await waitFor(() => expect(orchestrator.transcribe).toHaveBeenCalledTimes(1), WAIT);
    expect(await screen.findByRole('button', { name: 'Start Recording' }, WAIT)).toBeInTheDocument();
  });

  it('discards the recording when the press turns out to be a chord', async () => {
    const desktop = installDesktop();
    render(<App />);

    await desktop.emit('start');
    await screen.findByRole('button', { name: 'Stop Recording' }, WAIT);
    await flushEffects();

    await desktop.emit('cancel');

    expect(await screen.findByRole('button', { name: 'Start Recording' }, WAIT)).toBeInTheDocument();
    expect(orchestrator.transcribe).not.toHaveBeenCalled();
    expect(desktop.insertText).not.toHaveBeenCalled();
  });

  it('discards a recording that was cancelled while the microphone was opening', async () => {
    const desktop = installDesktop();
    let openMicrophone: (stream: MediaStream) => void = () => undefined;
    getUserMedia.mockReturnValue(new Promise<MediaStream>((resolve) => (openMicrophone = resolve)));
    render(<App />);

    await desktop.emit('start');
    await desktop.emit('cancel');
    await act(async () => openMicrophone(FAKE_STREAM));

    expect(await screen.findByRole('button', { name: 'Start Recording' }, WAIT)).toBeInTheDocument();
    expect(orchestrator.transcribe).not.toHaveBeenCalled();
  });

  it('does not open the microphone twice for a repeated start', async () => {
    const desktop = installDesktop();
    render(<App />);

    await desktop.emit('start');
    await screen.findByRole('button', { name: 'Stop Recording' }, WAIT);
    await flushEffects();
    await desktop.emit('start');

    expect(getUserMedia).toHaveBeenCalledTimes(1);
  });

  it('ignores a stop when nothing is recording', async () => {
    const desktop = installDesktop();
    render(<App />);

    await desktop.emit('stop');
    await desktop.emit('cancel');
    await flushEffects();

    expect(orchestrator.transcribe).not.toHaveBeenCalled();
    expect(getUserMedia).not.toHaveBeenCalled();
  });

  it('tells the menu bar what the recorder is doing', async () => {
    const desktop = installDesktop();
    render(<App />);
    await flushEffects();
    expect(desktop.states()).toEqual(['idle']);

    await desktop.emit('start');
    await screen.findByRole('button', { name: 'Stop Recording' }, WAIT);
    await flushEffects();
    expect(desktop.states()).toContain('recording');

    await desktop.emit('stop');
    await waitFor(() => expect(desktop.states()[desktop.states().length - 1]).toBe('idle'), WAIT);
    expect(desktop.states()).toContain('transcribing');
  });

  it('reports idle when the microphone cannot be opened, so the shortcut starts fresh', async () => {
    const desktop = installDesktop();
    getUserMedia.mockRejectedValue(new Error('denied'));
    render(<App />);

    await desktop.emit('start');
    await waitFor(() => expect(getUserMedia).toHaveBeenCalledTimes(1), WAIT);
    await flushEffects();

    expect(desktop.states()[desktop.states().length - 1]).toBe('idle');
    expect(screen.getByRole('button', { name: 'Start Recording' })).toBeInTheDocument();
  });
});
