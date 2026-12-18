import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useDesktopDictation } from '../hooks/useDesktopDictation';
import { DictationRecorder } from '../lib/desktop-dictation';
import { DesktopTranscriptionResult } from '../types';

const METADATA = { modelId: 'm', modelName: 'parakeet', providerName: 'Local' };
const WAIT = { timeout: 3000 };

type Listener = () => void;

function installBridge(result: DesktopTranscriptionResult) {
  const listeners: Record<string, Set<Listener>> = {
    toggle: new Set(),
    start: new Set(),
    stop: new Set(),
    cancel: new Set(),
  };
  const subscribe = (name: string) => (listener: Listener) => {
    listeners[name].add(listener);
    return () => listeners[name].delete(listener);
  };

  const bridge = {
    isDesktop: true,
    transcribe: vi.fn().mockResolvedValue(result),
    getModelStatus: vi.fn().mockResolvedValue({ status: 'ready', modelName: 'parakeet' }),
    insertText: vi.fn().mockResolvedValue({ copied: true, pasted: true }),
    reportDictationState: vi.fn(),
    onDictationToggle: subscribe('toggle'),
    onDictationStart: subscribe('start'),
    onDictationStop: subscribe('stop'),
    onDictationCancel: subscribe('cancel'),
  };
  (window as unknown as { dotanoteDesktop?: unknown }).dotanoteDesktop = bridge;

  const emit = async (name: string) => {
    await act(async () => {
      listeners[name].forEach((listener) => listener());
      await Promise.resolve();
    });
  };

  return { bridge, listeners, emit };
}

function fakeRecorder(): DictationRecorder & { cancelled: boolean } {
  const recorder = {
    cancelled: false,
    start: () => Promise.resolve(),
    stop: () => Promise.resolve({ blob: new Blob(['voice']), silent: false }),
    cancel: () => {
      recorder.cancelled = true;
    },
  };
  return recorder;
}

const SAMPLES = new Float32Array([0.5]);

beforeEach(() => {
  delete (window as unknown as { dotanoteDesktop?: unknown }).dotanoteDesktop;
});

afterEach(() => {
  delete (window as unknown as { dotanoteDesktop?: unknown }).dotanoteDesktop;
});

function render(options: Partial<Parameters<typeof useDesktopDictation>[0]> = {}) {
  const addEntry = vi.fn();
  const notify = vi.fn();
  const recorder = fakeRecorder();
  const hook = renderHook(() =>
    useDesktopDictation({
      addEntry,
      notify,
      createRecorder: () => recorder,
      decode: () => Promise.resolve(SAMPLES),
      ...options,
    })
  );
  return { ...hook, addEntry, notify, recorder };
}

describe('useDesktopDictation', () => {
  it('records on start and transcribes on stop, as the Fn key asks', async () => {
    const desktop = installBridge({ text: 'hello there', metadata: METADATA });
    const { result, addEntry, notify } = render();

    await desktop.emit('start');
    await waitFor(() => expect(result.current.state).toBe('recording'), WAIT);

    await desktop.emit('stop');
    await waitFor(() => expect(addEntry).toHaveBeenCalledWith('hello there', METADATA), WAIT);
    expect(desktop.bridge.insertText).toHaveBeenCalledWith('hello there');
    expect(notify).not.toHaveBeenCalled();
    await waitFor(() => expect(result.current.state).toBe('idle'), WAIT);
  });

  it('follows the toggle shortcut', async () => {
    const desktop = installBridge({ text: 'toggled', metadata: METADATA });
    const { result, addEntry } = render();

    await desktop.emit('toggle');
    await waitFor(() => expect(result.current.state).toBe('recording'), WAIT);
    await desktop.emit('toggle');

    await waitFor(() => expect(addEntry).toHaveBeenCalledWith('toggled', METADATA), WAIT);
  });

  it('drops the recording when the key press was a chord', async () => {
    const desktop = installBridge({ text: 'never', metadata: METADATA });
    const { result, addEntry, recorder } = render();

    await desktop.emit('start');
    await waitFor(() => expect(result.current.state).toBe('recording'), WAIT);
    await desktop.emit('cancel');

    await waitFor(() => expect(result.current.state).toBe('idle'), WAIT);
    expect(recorder.cancelled).toBe(true);
    expect(addEntry).not.toHaveBeenCalled();
    expect(desktop.bridge.transcribe).not.toHaveBeenCalled();
  });

  it('adds nothing and shows nothing when the main process cancelled the transcription', async () => {
    const desktop = installBridge({ text: '', metadata: METADATA, cancelled: true });
    const { result, addEntry, notify } = render();

    await desktop.emit('start');
    await waitFor(() => expect(result.current.state).toBe('recording'), WAIT);
    await desktop.emit('stop');

    await waitFor(() => expect(desktop.bridge.transcribe).toHaveBeenCalledTimes(1), WAIT);
    await waitFor(() => expect(result.current.state).toBe('idle'), WAIT);
    expect(addEntry).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
    expect(desktop.bridge.insertText).not.toHaveBeenCalled();
  });

  it('stops listening and releases the microphone when it unmounts', async () => {
    const desktop = installBridge({ text: 'x', metadata: METADATA });
    const { result, unmount, recorder } = render();

    await desktop.emit('start');
    await waitFor(() => expect(result.current.state).toBe('recording'), WAIT);
    unmount();

    expect(recorder.cancelled).toBe(true);
    for (const set of Object.values(desktop.listeners)) {
      expect(set.size).toBe(0);
    }
  });

  it('does nothing without the desktop bridge', () => {
    const { result } = render();

    expect(result.current.state).toBe('idle');
  });
});
