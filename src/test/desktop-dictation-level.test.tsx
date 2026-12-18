import { act, renderHook, waitFor } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DictationRecorder } from '../lib/desktop-dictation';

const micRecorder = vi.hoisted(() => ({
  createMicRecorder: vi.fn(),
}));

vi.mock('../lib/mic-recorder', () => micRecorder);

import { useDesktopDictation } from '../hooks/useDesktopDictation';

const METADATA = { modelId: 'm', modelName: 'parakeet', providerName: 'Local' };
const root = join(__dirname, '..', '..');

type Listener = () => void;

function installBridge(extra: Record<string, unknown> = {}) {
  const starts = new Set<Listener>();
  const bridge = {
    isDesktop: true,
    transcribe: vi.fn().mockResolvedValue({ text: 'hello', metadata: METADATA }),
    insertText: vi.fn().mockResolvedValue({ copied: true, pasted: true }),
    reportDictationState: vi.fn(),
    reportDictationLevel: vi.fn(),
    onDictationToggle: () => () => undefined,
    onDictationStart: (listener: Listener) => {
      starts.add(listener);
      return () => starts.delete(listener);
    },
    onDictationStop: () => () => undefined,
    onDictationCancel: () => () => undefined,
    ...extra,
  };
  (window as unknown as { dotanoteDesktop?: unknown }).dotanoteDesktop = bridge;

  return {
    bridge,
    start: () =>
      act(async () => {
        starts.forEach((listener) => listener());
        await Promise.resolve();
      }),
  };
}

function recorder(): DictationRecorder {
  return {
    start: () => Promise.resolve(),
    stop: () => Promise.resolve({ blob: new Blob(['voice']), silent: false }),
    cancel: () => undefined,
  };
}

beforeEach(() => {
  micRecorder.createMicRecorder.mockReset();
  micRecorder.createMicRecorder.mockImplementation(() => recorder());
});

afterEach(() => {
  delete (window as unknown as { dotanoteDesktop?: unknown }).dotanoteDesktop;
});

describe('the input level of the microphone', () => {
  it('goes to the main process through the bridge while recording', async () => {
    const desktop = installBridge();
    const { result } = renderHook(() =>
      useDesktopDictation({ addEntry: vi.fn(), notify: vi.fn(), decode: () => Promise.resolve(new Float32Array([0.5])) })
    );

    await desktop.start();
    await waitFor(() => expect(result.current.state).toBe('recording'), { timeout: 3000 });

    const [settings, options] = micRecorder.createMicRecorder.mock.calls[0] as [
      unknown,
      { onLevel: (level: number) => void },
    ];
    expect(settings).toBeUndefined();
    options.onLevel(0.4);
    expect(desktop.bridge.reportDictationLevel).toHaveBeenCalledWith(0.4);
  });

  it('is dropped quietly when the bridge has no level channel', async () => {
    const desktop = installBridge({ reportDictationLevel: undefined });
    const { result } = renderHook(() =>
      useDesktopDictation({ addEntry: vi.fn(), notify: vi.fn(), decode: () => Promise.resolve(new Float32Array([0.5])) })
    );

    await desktop.start();
    await waitFor(() => expect(result.current.state).toBe('recording'), { timeout: 3000 });

    const [, options] = micRecorder.createMicRecorder.mock.calls[0] as [unknown, { onLevel: (level: number) => void }];
    expect(() => options.onLevel(0.4)).not.toThrow();
  });
});

describe('the level channel between the window and the pill', () => {
  const preload = readFileSync(join(root, 'electron', 'preload.cjs'), 'utf8');
  const main = readFileSync(join(root, 'electron', 'main.cjs'), 'utf8');

  it('uses the same channel name on both sides', () => {
    const channel = /dictationLevel: '([^']+)'/.exec(preload)?.[1];

    expect(channel).toBe('dotanote:dictation-level');
    expect(main).toContain(`dictationLevel: '${channel}'`);
  });

  it('sends one number and nothing else from the preload', () => {
    expect(preload).toMatch(/reportDictationLevel\(level\)[ ]\{\s*ipcRenderer\.send\(CHANNELS\.dictationLevel, level\);\s*\}/);
  });

  it('accepts it only from the trusted window and lets the pill validate the number', () => {
    const handler = /ipcMain\.on\(CHANNELS\.dictationLevel, ([\s\S]*?)\n {2}\}\);/.exec(main)?.[1] ?? '';

    expect(handler).toContain('isTrustedUrl(event.senderFrame?.url');
    expect(handler).toContain('recordingPill.setLevel(level)');
  });
});
