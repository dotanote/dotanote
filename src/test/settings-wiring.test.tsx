import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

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

/** The microphone the app asks for, without a real device behind it. */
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

function setPlatform(platform: string) {
  Object.defineProperty(navigator, 'platform', { configurable: true, value: platform });
}

function press(init: KeyboardEventInit) {
  const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
  act(() => {
    window.dispatchEvent(event);
  });
  return event;
}

function release(init: KeyboardEventInit) {
  act(() => {
    window.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, cancelable: true, ...init }));
  });
}

async function openSettings(category: string) {
  fireEvent.click(screen.getByText('Settings'));
  fireEvent.click(await screen.findByRole('button', { name: category }));
}

beforeEach(() => {
  localStorage.clear();
  orchestrator.transcribe.mockReset();
  orchestrator.enhance.mockReset();
  orchestrator.transcribe.mockResolvedValue({
    text: 'hello world',
    metadata: { modelName: 'test', providerName: 'test' },
  });

  getUserMedia.mockReset();
  getUserMedia.mockResolvedValue(FAKE_STREAM);

  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: {
      getUserMedia,
      enumerateDevices: vi.fn().mockResolvedValue([]),
    },
  });
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText: vi.fn().mockResolvedValue(undefined) },
  });
  vi.stubGlobal('MediaRecorder', FakeMediaRecorder);
  setPlatform('MacIntel');
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('keyboard shortcuts', () => {
  it('leaves Cmd + Z to Undo on macOS', async () => {
    render(<App />);

    const event = press({ key: 'z', code: 'KeyZ', metaKey: true });
    await act(async () => {});

    expect(event.defaultPrevented).toBe(false);
    expect(getUserMedia).not.toHaveBeenCalled();
  });

  it('records while Option + Z is held and stops on release', async () => {
    render(<App />);

    press({ key: 'Ω', code: 'KeyZ', altKey: true });
    expect(await screen.findByText('00:00')).toBeInTheDocument();
    expect(getUserMedia).toHaveBeenCalledTimes(1);

    release({ key: 'z', code: 'KeyZ', altKey: true });

    expect(await screen.findByText('hello world')).toBeInTheDocument();
  });

  it('stops push to talk when Option is released before Z', async () => {
    render(<App />);

    press({ key: 'Ω', code: 'KeyZ', altKey: true });
    await screen.findByText('00:00');
    release({ key: 'Alt', code: 'AltLeft' });

    expect(await screen.findByText('hello world')).toBeInTheDocument();
  });

  it('stops push to talk released before the microphone opened', async () => {
    render(<App />);

    press({ key: 'Ω', code: 'KeyZ', altKey: true });
    release({ key: 'z', code: 'KeyZ', altKey: true });

    expect(await screen.findByText('hello world')).toBeInTheDocument();
  });

  it('still starts recording with Ctrl + Space', async () => {
    render(<App />);

    press({ key: ' ', code: 'Space', ctrlKey: true });

    expect(await screen.findByText('00:00')).toBeInTheDocument();
  });

  it('keeps the panel and settings shortcuts working', async () => {
    render(<App />);

    press({ key: 'l', code: 'KeyL', metaKey: true });
    await waitFor(() => expect(screen.queryByText('Total words')).not.toBeInTheDocument());

    press({ key: 'j', code: 'KeyJ', metaKey: true });
    await waitFor(() => expect(localStorage.getItem('sidebarOpen')).toBe('false'));

    press({ key: 'k', code: 'KeyK', metaKey: true });
    await waitFor(() => expect(localStorage.getItem('sidebarOpen')).toBe('true'));
    expect(await screen.findByText('Total words')).toBeInTheDocument();

    press({ key: ',', code: 'Comma', metaKey: true });
    expect(await screen.findByRole('heading', { name: 'General' })).toBeInTheDocument();

    press({ key: 'n', code: 'KeyN', metaKey: true });
    expect(await screen.findByRole('heading', { name: 'Magic Formats' })).toBeInTheDocument();
  });

  it('lists push to talk in Settings', async () => {
    render(<App />);
    await openSettings('Shortcuts');

    expect(screen.getByText('Push to Talk (hold)')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Alt \+ Z/ })).toBeInTheDocument();
  });

  it('uses an edited shortcut right away and after a restart', async () => {
    const { unmount } = render(<App />);
    await openSettings('Shortcuts');

    fireEvent.click(screen.getByRole('button', { name: /Ctrl \+ Space/ }));
    press({ key: 'r', code: 'KeyR', ctrlKey: true });
    expect(screen.getByRole('button', { name: /Ctrl \+ R/ })).toBeInTheDocument();

    unmount();

    render(<App />);
    press({ key: ' ', code: 'Space', ctrlKey: true });
    await act(async () => {});
    expect(getUserMedia).not.toHaveBeenCalled();

    press({ key: 'r', code: 'KeyR', ctrlKey: true });
    expect(await screen.findByText('00:00')).toBeInTheDocument();
  });

  it('shows Ctrl instead of Cmd outside macOS', async () => {
    setPlatform('Win32');
    render(<App />);
    await openSettings('Shortcuts');

    expect(screen.getByRole('button', { name: /Ctrl \+ J/ })).toBeInTheDocument();
  });
});
