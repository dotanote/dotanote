import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';

import App from '../App';
import { InsertTextResult } from '../types';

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

const TRANSCRIPT = 'buy milk and eggs';

// Rendering the whole App can take longer than the 1 s default under a loaded
// full-suite run.
const WAIT = { timeout: 5000 };
const TEST_TIMEOUT = 20000;

interface DesktopFake {
  insertText: ReturnType<typeof vi.fn>;
  unsubscribe: ReturnType<typeof vi.fn>;
  /** The listener the app registered for the global shortcut. */
  emitToggle: () => void;
  listenerCount: () => number;
}

function installDesktop(insertResult: InsertTextResult | Error): DesktopFake {
  const listeners = new Set<() => void>();
  const unsubscribe = vi.fn();
  const insertText = vi.fn();
  if (insertResult instanceof Error) {
    insertText.mockRejectedValue(insertResult);
  } else {
    insertText.mockResolvedValue(insertResult);
  }

  (window as unknown as { dotanoteDesktop?: unknown }).dotanoteDesktop = {
    isDesktop: true,
    getModelStatus: vi.fn().mockResolvedValue({ status: 'ready', modelName: 'parakeet' }),
    onModelStatus: vi.fn().mockReturnValue(() => undefined),
    onNotice: vi.fn().mockReturnValue(() => undefined),
    getModelCatalog: vi.fn().mockResolvedValue(null),
    insertText,
    onDictationToggle: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        unsubscribe();
        listeners.delete(listener);
      };
    },
  };

  return {
    insertText,
    unsubscribe,
    emitToggle: () => {
      act(() => {
        listeners.forEach((listener) => listener());
      });
    },
    listenerCount: () => listeners.size,
  };
}

// The app reads the toggle handler from a ref refreshed in a passive effect.
// Once the button flips, that effect may not have run yet, and a press in that
// gap would reach the previous handler. Flushing effects makes the second press
// deterministic.
function flushEffects() {
  return act(() => Promise.resolve());
}

async function dictateViaShortcut(desktop: DesktopFake) {
  desktop.emitToggle();
  await screen.findByRole('button', { name: 'Stop Recording' }, WAIT);
  await flushEffects();
  desktop.emitToggle();
}

let clipboardWrite: ReturnType<typeof vi.fn>;

beforeEach(() => {
  localStorage.clear();
  delete (window as unknown as { dotanoteDesktop?: unknown }).dotanoteDesktop;

  orchestrator.transcribe.mockReset();
  orchestrator.enhance.mockReset();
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

  clipboardWrite = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText: clipboardWrite },
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('global dictation shortcut', { timeout: TEST_TIMEOUT }, () => {
  it('starts recording on the first press and stops on the second', async () => {
    const desktop = installDesktop({ copied: true, pasted: true });
    render(<App />);

    expect(desktop.listenerCount()).toBe(1);

    desktop.emitToggle();
    expect(await screen.findByRole('button', { name: 'Stop Recording' }, WAIT)).toBeInTheDocument();
    expect(getUserMedia).toHaveBeenCalledTimes(1);

    await flushEffects();
    desktop.emitToggle();
    await waitFor(() => {
      expect(orchestrator.transcribe).toHaveBeenCalledTimes(1);
    }, WAIT);
    expect(await screen.findByRole('button', { name: 'Start Recording' }, WAIT)).toBeInTheDocument();
  });

  it('sends the transcript to history and to the focused app', async () => {
    const desktop = installDesktop({ copied: true, pasted: true });
    render(<App />);

    await dictateViaShortcut(desktop);

    expect(await screen.findByText(TRANSCRIPT, undefined, WAIT)).toBeInTheDocument();
    expect(desktop.insertText).toHaveBeenCalledTimes(1);
    expect(desktop.insertText).toHaveBeenCalledWith(TRANSCRIPT);
    // The main process owns the clipboard on desktop.
    expect(clipboardWrite).not.toHaveBeenCalled();
  });

  it('says the text was copied, not pasted, when Accessibility is missing', async () => {
    const desktop = installDesktop({ copied: true, pasted: false, reason: 'accessibility' });
    render(<App />);

    await dictateViaShortcut(desktop);

    expect(await screen.findByText('Copied, not pasted', undefined, WAIT)).toBeInTheDocument();
    expect(
      screen.getByText(
        'Allow dotanote in System Settings > Privacy & Security > Accessibility to paste into other apps. While running from the repository, allow Electron.'
      )
    ).toBeInTheDocument();
    expect(screen.getByText(TRANSCRIPT)).toBeInTheDocument();
  });

  it('tells the user to paste by hand when the paste failed', async () => {
    const desktop = installDesktop({ copied: true, pasted: false, reason: 'failed' });
    render(<App />);

    await dictateViaShortcut(desktop);

    expect(await screen.findByText('Paste failed', undefined, WAIT)).toBeInTheDocument();
    expect(screen.getByText('The text is in the clipboard. Paste it with Cmd+V.')).toBeInTheDocument();
  });

  it.each(['disabled', 'app-focused', 'unsupported'] as const)(
    'shows no toast when the paste is skipped because of %s',
    async (reason) => {
      const desktop = installDesktop({ copied: true, pasted: false, reason });
      render(<App />);

      await dictateViaShortcut(desktop);

      await screen.findByText(TRANSCRIPT, undefined, WAIT);
      expect(screen.queryByText('Copied, not pasted')).not.toBeInTheDocument();
      expect(screen.queryByText('Paste failed')).not.toBeInTheDocument();
    }
  );

  it('copies from the renderer when the main process cannot insert the text', async () => {
    const desktop = installDesktop(new Error('ipc closed'));
    render(<App />);

    await dictateViaShortcut(desktop);

    await screen.findByText(TRANSCRIPT, undefined, WAIT);
    await waitFor(() => expect(clipboardWrite).toHaveBeenCalledWith(TRANSCRIPT), WAIT);
  });

  it('stops listening when the app unmounts', () => {
    const desktop = installDesktop({ copied: true, pasted: true });
    const { unmount } = render(<App />);

    unmount();

    expect(desktop.unsubscribe).toHaveBeenCalledTimes(1);
    expect(desktop.listenerCount()).toBe(0);
  });

  it('still starts recording from the record button', async () => {
    installDesktop({ copied: true, pasted: true });
    render(<App />);

    fireEvent.click(screen.getByRole('button', { name: 'Start Recording' }));

    expect(await screen.findByRole('button', { name: 'Stop Recording' }, WAIT)).toBeInTheDocument();
    expect(getUserMedia).toHaveBeenCalledTimes(1);
  });

  it('tolerates a bridge without the dictation methods', () => {
    (window as unknown as { dotanoteDesktop?: unknown }).dotanoteDesktop = {
      isDesktop: true,
      getModelStatus: vi.fn().mockResolvedValue({ status: 'ready', modelName: 'parakeet' }),
      onModelStatus: vi.fn().mockReturnValue(() => undefined),
      onNotice: vi.fn().mockReturnValue(() => undefined),
      getModelCatalog: vi.fn().mockResolvedValue(null),
    };

    expect(() => render(<App />)).not.toThrow();
  });
});

describe('web build', { timeout: TEST_TIMEOUT }, () => {
  it('writes the transcript to the browser clipboard', async () => {
    render(<App />);

    fireEvent.click(screen.getByRole('button', { name: 'Start Recording' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Stop Recording' }, WAIT));

    expect(await screen.findByText(TRANSCRIPT, undefined, WAIT)).toBeInTheDocument();
    expect(clipboardWrite).toHaveBeenCalledWith(TRANSCRIPT);
  });
});
