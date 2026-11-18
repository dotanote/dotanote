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
  vi.restoreAllMocks();
  delete (window as unknown as { dotanoteDesktop?: unknown }).dotanoteDesktop;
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
    await waitFor(() => expect(screen.queryByText('Dictionary')).not.toBeInTheDocument());

    press({ key: 'k', code: 'KeyK', metaKey: true });
    expect(await screen.findByText('Dictionary')).toBeInTheDocument();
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

function storeGeneralSettings(settings: Record<string, unknown>) {
  localStorage.setItem(
    'vnote_general_settings',
    JSON.stringify({
      language: 'es',
      autoExportFormat: 'none',
      showHints: true,
      defaultSidebarVisible: true,
      defaultDashboardVisible: true,
      ...settings,
    })
  );
}

async function recordOnce() {
  fireEvent.click(screen.getByRole('button', { name: 'Start Recording' }));
  await screen.findByText('00:00');
}

describe('general settings', () => {
  it('names the language setting after what it does', async () => {
    render(<App />);
    await openSettings('General');

    expect(screen.getByText('Default Dictation Language')).toBeInTheDocument();
  });

  it('offers only real choices in the General menus', async () => {
    render(<App />);
    await openSettings('General');

    expect(screen.queryByRole('option', { name: 'Default Device' })).not.toBeInTheDocument();
  });

  it('keeps the default device choice in the Audio menus', async () => {
    render(<App />);
    await openSettings('Audio');

    expect(screen.getAllByRole('option', { name: 'Default Device' })).toHaveLength(2);
  });

  it('starts dictation in the default language', async () => {
    storeGeneralSettings({ language: 'fr' });
    render(<App />);

    await recordOnce();
    expect(screen.getByText('FR')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Stop Recording' }));

    await screen.findByText('hello world');
    expect(orchestrator.transcribe).toHaveBeenCalledWith(expect.any(Blob), 'francés');
  });

  it('keeps Spanish as the default language of a new install', async () => {
    render(<App />);

    await recordOnce();

    expect(screen.getByText('ES')).toBeInTheDocument();
  });

  it('changes the language for this session only from the recording capsule', async () => {
    storeGeneralSettings({ language: 'fr' });
    render(<App />);

    await recordOnce();
    fireEvent.click(screen.getByText('FR'));

    expect(screen.getByText('PT')).toBeInTheDocument();
    const stored = JSON.parse(localStorage.getItem('vnote_general_settings') ?? '{}') as {
      language?: string;
    };
    expect(stored.language).toBe('fr');
  });

  it('applies a new default language without a restart', async () => {
    render(<App />);
    await openSettings('General');

    fireEvent.change(screen.getByLabelText('Default Dictation Language'), {
      target: { value: 'pt' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    await recordOnce();

    expect(screen.getByText('PT')).toBeInTheDocument();
  });

  it('opens with the sidebar and dashboard hidden when the defaults say so', () => {
    storeGeneralSettings({ defaultSidebarVisible: false, defaultDashboardVisible: false });
    render(<App />);

    expect(screen.queryByText('Dictionary')).not.toBeInTheDocument();
    expect(screen.queryByText('Total words')).not.toBeInTheDocument();
  });

  it('opens with both panels by default', () => {
    render(<App />);

    expect(screen.getByText('Dictionary')).toBeInTheDocument();
    expect(screen.getByText('Total words')).toBeInTheDocument();
  });

  it('does not let a panel toggled in one session change the next start', () => {
    const { unmount } = render(<App />);
    press({ key: 'j', code: 'KeyJ', metaKey: true });
    press({ key: 'l', code: 'KeyL', metaKey: true });
    unmount();

    render(<App />);

    expect(screen.getByText('Dictionary')).toBeInTheDocument();
    expect(screen.getByText('Total words')).toBeInTheDocument();
  });

  it('shows hover hints by default', async () => {
    render(<App />);

    expect(
      screen.getByText('Total number of words transcribed across all your notes.')
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Start Recording' })).toHaveAttribute(
      'title',
      'Start Recording'
    );
    await recordOnce();
    expect(screen.getByText('Change language')).toBeInTheDocument();
  });

  it('hides hover hints when they are turned off, keeping accessible names', async () => {
    storeGeneralSettings({ showHints: false });
    render(<App />);

    expect(
      screen.queryByText('Total number of words transcribed across all your notes.')
    ).not.toBeInTheDocument();
    const upload = screen.getByRole('button', { name: 'Upload Audio' });
    expect(upload).not.toHaveAttribute('title');
    const record = screen.getByRole('button', { name: 'Start Recording' });
    expect(record).not.toHaveAttribute('title');

    await recordOnce();
    expect(screen.queryByText('Change language')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Change language' })).toBeInTheDocument();
  });
});

function installDesktopBridge(exportTranscript: ReturnType<typeof vi.fn>) {
  (window as unknown as { dotanoteDesktop?: unknown }).dotanoteDesktop = {
    isDesktop: true,
    getModelStatus: vi.fn().mockResolvedValue({ status: 'ready', modelName: 'test' }),
    onModelStatus: vi.fn(() => () => undefined),
    onNotice: vi.fn(() => () => undefined),
    getModelCatalog: vi.fn().mockResolvedValue({
      defaultModelId: 'test',
      activeModelId: 'test',
      activeModelName: 'test',
      models: [],
    }),
    selectModel: vi.fn(),
    downloadModel: vi.fn(),
    transcribe: vi.fn(),
    exportTranscript,
  };
}

async function recordAndStop() {
  await recordOnce();
  fireEvent.click(screen.getByRole('button', { name: 'Stop Recording' }));
  await screen.findByText('hello world');
}

function spyOnDownloads() {
  const createObjectURL = vi.fn(() => 'blob:export');
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() }));
  const clicked: HTMLAnchorElement[] = [];
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
    this: HTMLAnchorElement
  ) {
    clicked.push(this);
  });
  return { createObjectURL, clicked };
}

describe('auto-export', () => {
  it('exports nothing by default', async () => {
    const { createObjectURL } = spyOnDownloads();
    render(<App />);

    await recordAndStop();

    expect(createObjectURL).not.toHaveBeenCalled();
  });

  it('downloads each new transcript on the web', async () => {
    storeGeneralSettings({ autoExportFormat: 'txt' });
    const { clicked } = spyOnDownloads();
    render(<App />);

    await recordAndStop();

    await waitFor(() => expect(clicked).toHaveLength(1));
    expect(clicked[0].download).toMatch(/^dotanote-\d{4}-\d{2}-\d{2}-\d{6}\.txt$/);
  });

  it('offers PDF only in the desktop app', async () => {
    render(<App />);
    await openSettings('General');

    expect(screen.queryByRole('option', { name: 'PDF Document (.pdf)' })).not.toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Markdown (.md)' })).toBeInTheDocument();
    cleanup();

    installDesktopBridge(vi.fn());
    render(<App />);
    await openSettings('General');

    expect(screen.getByRole('option', { name: 'PDF Document (.pdf)' })).toBeInTheDocument();
  });

  it('says where exported files go', async () => {
    render(<App />);
    await openSettings('General');
    expect(screen.getByText('New transcripts are downloaded by your browser.')).toBeInTheDocument();
    cleanup();

    installDesktopBridge(vi.fn());
    render(<App />);
    await openSettings('General');
    expect(
      screen.getByText('New transcripts are saved in Documents/dotanote.')
    ).toBeInTheDocument();
  });

  it('asks the desktop app to write the file', async () => {
    storeGeneralSettings({ autoExportFormat: 'pdf' });
    const exportTranscript = vi.fn().mockResolvedValue({ path: '/Documents/dotanote/x.pdf' });
    installDesktopBridge(exportTranscript);
    render(<App />);

    await recordAndStop();

    await waitFor(() =>
      expect(exportTranscript).toHaveBeenCalledWith({
        format: 'pdf',
        text: 'hello world',
        timestamp: expect.any(Number) as number,
      })
    );
  });

  it('reports a failed export and keeps the transcript', async () => {
    storeGeneralSettings({ autoExportFormat: 'markdown' });
    installDesktopBridge(vi.fn().mockRejectedValue(new Error('Disk full.')));
    render(<App />);

    await recordAndStop();

    expect(await screen.findByText('Auto-Export Failed')).toBeInTheDocument();
    expect(screen.getByText('Disk full.')).toBeInTheDocument();
    expect(screen.getByText('hello world')).toBeInTheDocument();
  });
});

/** Input level the fake analyser reports, as a constant waveform amplitude. */
let inputLevel = 0.2;
let contextState: AudioContextState = 'running';
const setSinkId = vi.fn<(id: string) => Promise<void>>();
const monitorConnections: unknown[] = [];

class FakeAudioContext {
  state: AudioContextState = contextState;
  destination = { kind: 'speaker' };
  setSinkId = setSinkId;

  createAnalyser() {
    return {
      fftSize: 256,
      smoothingTimeConstant: 0,
      frequencyBinCount: 128,
      getByteFrequencyData: () => undefined,
      getFloatTimeDomainData: (data: Float32Array) => data.fill(inputLevel),
    };
  }

  createMediaStreamSource() {
    return {
      connect: (target: unknown) => {
        monitorConnections.push(target);
      },
    };
  }

  close() {
    return Promise.resolve();
  }
}

function storeAudioSettings(settings: Record<string, unknown>) {
  localStorage.setItem(
    'vnote_audio_settings',
    JSON.stringify({
      noiseSuppression: true,
      autoGainControl: true,
      vadSensitivity: 50,
      monitoring: false,
      ...settings,
    })
  );
}

describe('audio settings', () => {
  beforeEach(() => {
    inputLevel = 0.2;
    contextState = 'running';
    setSinkId.mockReset();
    setSinkId.mockResolvedValue(undefined);
    monitorConnections.length = 0;
    vi.stubGlobal('AudioContext', FakeAudioContext);
  });

  it('records with noise suppression and gain control by default', async () => {
    render(<App />);

    await recordOnce();

    expect(getUserMedia).toHaveBeenCalledWith({
      audio: {
        deviceId: undefined,
        noiseSuppression: true,
        echoCancellation: true,
        autoGainControl: true,
      },
    });
  });

  it('remembers the audio settings after a restart', async () => {
    const { unmount } = render(<App />);
    await openSettings('Audio');
    fireEvent.click(screen.getByRole('switch', { name: 'Noise Suppression' }));
    unmount();

    render(<App />);
    await recordOnce();

    expect(getUserMedia).toHaveBeenCalledWith({
      audio: expect.objectContaining({ noiseSuppression: false }) as unknown,
    });
  });

  it('records from the chosen microphone', async () => {
    storeAudioSettings({ deviceId: 'mic-2' });
    render(<App />);

    await recordOnce();

    expect(getUserMedia).toHaveBeenCalledWith({
      audio: expect.objectContaining({ deviceId: { exact: 'mic-2' } }) as unknown,
    });
  });

  it('plays monitoring through the chosen output device', async () => {
    storeAudioSettings({ monitoring: true, outputId: 'speaker-2' });
    render(<App />);

    await recordOnce();

    await waitFor(() => expect(setSinkId).toHaveBeenCalledWith('speaker-2'));
    expect(monitorConnections).toContainEqual({ kind: 'speaker' });
  });

  it('does not route audio to a speaker when monitoring is off', async () => {
    storeAudioSettings({ monitoring: false, outputId: 'speaker-2' });
    render(<App />);

    await recordOnce();

    expect(setSinkId).not.toHaveBeenCalled();
    expect(monitorConnections).not.toContainEqual({ kind: 'speaker' });
  });

  it('warns and keeps the default speaker when the chosen one is unavailable', async () => {
    storeAudioSettings({ monitoring: true, outputId: 'gone' });
    setSinkId.mockRejectedValue(new Error('NotFoundError'));
    render(<App />);

    await recordOnce();

    expect(
      await screen.findByText('The selected speaker is not available, so the default one is used.')
    ).toBeInTheDocument();
  });

  it('discards a recording without speech before calling any engine', async () => {
    inputLevel = 0.001;
    render(<App />);

    await recordOnce();
    fireEvent.click(screen.getByRole('button', { name: 'Stop Recording' }));

    expect(await screen.findByText('No clear speech was detected.')).toBeInTheDocument();
    expect(orchestrator.transcribe).not.toHaveBeenCalled();
  });

  it('does not discard a recording it could not measure', async () => {
    inputLevel = 0;
    contextState = 'suspended';
    render(<App />);

    await recordAndStop();

    expect(orchestrator.transcribe).toHaveBeenCalledTimes(1);
  });

  it('transcribes a recording with speech', async () => {
    inputLevel = 0.2;
    render(<App />);

    await recordAndStop();

    expect(orchestrator.transcribe).toHaveBeenCalledTimes(1);
  });

  it('lets a quiet voice through at high sensitivity', async () => {
    inputLevel = 0.006;
    storeAudioSettings({ vadSensitivity: 100 });
    render(<App />);

    await recordAndStop();

    expect(orchestrator.transcribe).toHaveBeenCalledTimes(1);
  });

  it('needs a louder voice at low sensitivity', async () => {
    inputLevel = 0.03;
    storeAudioSettings({ vadSensitivity: 0 });
    render(<App />);

    await recordOnce();
    fireEvent.click(screen.getByRole('button', { name: 'Stop Recording' }));

    expect(await screen.findByText('No clear speech was detected.')).toBeInTheDocument();
    expect(orchestrator.transcribe).not.toHaveBeenCalled();
  });
});
