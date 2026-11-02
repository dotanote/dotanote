import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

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

function fileInput(container: HTMLElement): HTMLInputElement {
  const input = container.querySelector('input[type="file"]');
  if (!input) throw new Error('the app has no file input');
  return input as HTMLInputElement;
}

function uploadFile(container: HTMLElement, file: File) {
  fireEvent.change(fileInput(container), { target: { files: [file] } });
}

/** The toast of the app, found by the message the user has to read. */
async function findErrorToast(message: string): Promise<HTMLElement> {
  const text = await screen.findByText(message);
  const toast = text.closest('.pointer-events-auto');
  if (!toast) throw new Error('the message is not inside a toast');
  return toast as HTMLElement;
}

beforeEach(() => {
  localStorage.clear();
  orchestrator.transcribe.mockReset();
  orchestrator.enhance.mockReset();
  orchestrator.transcribe.mockRejectedValue(
    new Error('No transcription providers available. Check your API keys.')
  );

  getUserMedia.mockReset();
  getUserMedia.mockRejectedValue(new Error('Permission denied'));

  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: {
      getUserMedia,
      enumerateDevices: vi.fn().mockResolvedValue([]),
    },
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the errors the user has to see', () => {
  it('shows that the microphone could not be accessed', async () => {
    render(<App />);

    fireEvent.click(screen.getByRole('button', { name: 'Start Recording' }));

    const toast = await findErrorToast(
      'The microphone could not be accessed. Please grant the permissions.'
    );

    expect(screen.getByText('Recording Failed')).toBeInTheDocument();
    // The error variant of the toast, so the failure does not look like a notice.
    expect(toast.querySelector('.bg-red-500')).not.toBeNull();
  });

  it('lets the user record again after the microphone failed', async () => {
    render(<App />);

    const record = screen.getByRole('button', { name: 'Start Recording' });
    fireEvent.click(record);

    await findErrorToast('The microphone could not be accessed. Please grant the permissions.');

    expect(screen.getByRole('button', { name: 'Start Recording' })).toBeEnabled();

    fireEvent.click(screen.getByRole('button', { name: 'Start Recording' }));

    expect(getUserMedia).toHaveBeenCalledTimes(2);
  });

  it('shows that the file is too large', async () => {
    const { container } = render(<App />);

    const bigFile = new File([new Uint8Array(10 * 1024 * 1024 + 1)], 'long.mp3', {
      type: 'audio/mpeg',
    });
    uploadFile(container, bigFile);

    await findErrorToast('The file is too large. Maximum 10MB (about 2 minutes).');

    expect(screen.getByText('Upload Failed')).toBeInTheDocument();
  });

  it('shows that the format is not supported', async () => {
    const { container } = render(<App />);

    uploadFile(container, new File(['not audio'], 'notes.txt', { type: 'text/plain' }));

    await findErrorToast('Unsupported format. Please upload audio files only.');

    expect(screen.getByText('Upload Failed')).toBeInTheDocument();
  });

  it('shows that the audio file could not be processed', async () => {
    orchestrator.transcribe.mockRejectedValue(new Error(''));
    const { container } = render(<App />);

    uploadFile(container, new File(['voice'], 'voice.mp3', { type: 'audio/mpeg' }));

    await findErrorToast('The audio file could not be processed.');
  });

  it('shows that the file has no clear speech', async () => {
    orchestrator.transcribe.mockResolvedValue({
      text: '   ',
      metadata: { modelName: 'whisper-large-v3', providerName: 'Groq' },
    });
    const { container } = render(<App />);

    uploadFile(container, new File(['voice'], 'voice.mp3', { type: 'audio/mpeg' }));

    await findErrorToast('No clear speech was detected in the file.');
  });

  it('shows that the recording has no clear speech', async () => {
    vi.stubGlobal('MediaRecorder', FakeMediaRecorder);
    getUserMedia.mockResolvedValue(FAKE_STREAM);
    orchestrator.transcribe.mockResolvedValue({
      text: '',
      metadata: { modelName: 'whisper-large-v3', providerName: 'Groq' },
    });

    render(<App />);

    fireEvent.click(screen.getByRole('button', { name: 'Start Recording' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Stop Recording' }));

    await findErrorToast('No clear speech was detected.');
  });

  it('does not stack the same error twice', async () => {
    const { container } = render(<App />);

    const bigFile = new File([new Uint8Array(10 * 1024 * 1024 + 1)], 'long.mp3', {
      type: 'audio/mpeg',
    });
    uploadFile(container, bigFile);
    await findErrorToast('The file is too large. Maximum 10MB (about 2 minutes).');

    uploadFile(container, bigFile);

    expect(
      screen.getAllByText('The file is too large. Maximum 10MB (about 2 minutes).')
    ).toHaveLength(1);
  });
});
