import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest';

import {
  DictationNotice,
  DictationRecorder,
  RecordedAudio,
  createDictationFlow,
} from '../lib/desktop-dictation';
import { NO_MODEL_MESSAGE, MODEL_STILL_LOADING_MESSAGE } from '../services/engines/desktopStatus';
import {
  DesktopModelStatus,
  DesktopTranscriptionResult,
  DictationState,
  InsertTextResult,
  ModelMetadata,
} from '../types';

const METADATA: ModelMetadata = {
  modelId: 'parakeet-tdt-0.6b-v3-int8',
  modelName: 'parakeet',
  providerName: 'Local (sherpa-onnx)',
};
const SAMPLES = new Float32Array([0.1, 0.2, 0.3]);
const TRANSCRIPT = 'buy milk and eggs';

class FakeRecorder implements DictationRecorder {
  started = false;
  cancelled = false;
  audio: RecordedAudio = { blob: new Blob(['voice']), silent: false };
  startFailure: Error | null = null;
  startGate: Promise<void> | null = null;

  async start() {
    await this.startGate;
    if (this.startFailure) throw this.startFailure;
    this.started = true;
  }

  stop() {
    return Promise.resolve(this.audio);
  }

  cancel() {
    this.cancelled = true;
  }
}

interface Setup {
  flow: ReturnType<typeof createDictationFlow>;
  recorder: FakeRecorder;
  transcribe: Mock<(samples: Float32Array) => Promise<DesktopTranscriptionResult>>;
  insertText: Mock<(text: string) => Promise<InsertTextResult>>;
  getModelStatus: Mock<() => Promise<DesktopModelStatus>>;
  reportDictationState: Mock<(state: DictationState) => void>;
  addEntry: Mock<(text: string, metadata: ModelMetadata) => void>;
  notices: DictationNotice[];
  states: DictationState[];
  writeClipboard: ReturnType<typeof vi.fn>;
  order: string[];
}

function setup(
  options: {
    result?: DesktopTranscriptionResult | Error;
    insert?: InsertTextResult | Error;
    modelStatus?: DesktopModelStatus['status'];
  } = {}
): Setup {
  const recorder = new FakeRecorder();
  const order: string[] = [];
  const notices: DictationNotice[] = [];
  const states: DictationState[] = [];

  const result = options.result ?? { text: TRANSCRIPT, metadata: METADATA };
  const transcribe = vi.fn((_samples: Float32Array) => {
    order.push('transcribe');
    return result instanceof Error ? Promise.reject(result) : Promise.resolve(result);
  });
  const insert = options.insert ?? { copied: true, pasted: true };
  const insertText = vi.fn((_text: string) => {
    order.push('insert');
    return insert instanceof Error ? Promise.reject(insert) : Promise.resolve(insert);
  });
  const getModelStatus = vi
    .fn<() => Promise<DesktopModelStatus>>()
    .mockResolvedValue({ status: options.modelStatus ?? 'ready', modelName: 'parakeet' });
  const reportDictationState = vi.fn<(state: DictationState) => void>();
  const addEntry = vi.fn((_text: string, _metadata: ModelMetadata) => {
    order.push('addEntry');
  });
  const writeClipboard = vi.fn().mockResolvedValue(undefined);

  const flow = createDictationFlow({
    bridge: { transcribe, insertText, getModelStatus, reportDictationState },
    createRecorder: () => recorder,
    decode: () => Promise.resolve(SAMPLES),
    addEntry,
    notify: (notice) => notices.push(notice),
    onStateChange: (state) => states.push(state),
    writeClipboard,
  });

  return {
    flow,
    recorder,
    transcribe,
    insertText,
    getModelStatus,
    reportDictationState,
    addEntry,
    notices,
    states,
    writeClipboard,
    order,
  };
}

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

describe('dictation flow', () => {
  it('records, transcribes, adds the entry to history and inserts the text', async () => {
    const run = setup();

    await run.flow.start();
    expect(run.recorder.started).toBe(true);
    expect(run.flow.getState()).toBe('recording');
    expect(run.reportDictationState).toHaveBeenLastCalledWith('recording');

    await run.flow.stop();

    expect(run.transcribe).toHaveBeenCalledWith(SAMPLES);
    expect(run.addEntry).toHaveBeenCalledWith(TRANSCRIPT, METADATA);
    expect(run.insertText).toHaveBeenCalledWith(TRANSCRIPT);
    expect(run.order).toEqual(['transcribe', 'addEntry', 'insert']);
    expect(run.states).toEqual(['recording', 'transcribing', 'idle']);
    expect(run.reportDictationState.mock.calls.map(([state]) => state)).toEqual([
      'recording',
      'transcribing',
      'idle',
    ]);
    expect(run.notices).toEqual([]);
  });

  it('adds nothing, pastes nothing and shows nothing when the main process cancelled', async () => {
    const run = setup({ result: { text: '', metadata: METADATA, cancelled: true } });

    await run.flow.start();
    await run.flow.stop();

    expect(run.addEntry).not.toHaveBeenCalled();
    expect(run.insertText).not.toHaveBeenCalled();
    expect(run.writeClipboard).not.toHaveBeenCalled();
    expect(run.notices).toEqual([]);
    expect(run.flow.getState()).toBe('idle');
  });

  it('tells the user when no speech came out of the recording', async () => {
    const run = setup({ result: { text: '  ', metadata: METADATA, noSpeech: true } });

    await run.flow.start();
    await run.flow.stop();

    expect(run.addEntry).not.toHaveBeenCalled();
    expect(run.insertText).not.toHaveBeenCalled();
    expect(run.notices).toEqual([
      { type: 'error', title: 'Recording Failed', description: 'No clear speech was detected.' },
    ]);
  });

  it('does not send a recording that never reached the speech level', async () => {
    const run = setup();
    run.recorder.audio = { blob: new Blob(['hiss']), silent: true };

    await run.flow.start();
    await run.flow.stop();

    expect(run.transcribe).not.toHaveBeenCalled();
    expect(run.notices).toEqual([
      { type: 'error', title: 'Recording Failed', description: 'No clear speech was detected.' },
    ]);
    expect(run.flow.getState()).toBe('idle');
  });

  it('drops a discarded recording without transcribing it', async () => {
    const run = setup();

    await run.flow.start();
    await run.flow.stop(true);

    expect(run.recorder.cancelled).toBe(true);
    expect(run.transcribe).not.toHaveBeenCalled();
    expect(run.addEntry).not.toHaveBeenCalled();
    expect(run.notices).toEqual([]);
    expect(run.flow.getState()).toBe('idle');
    expect(run.reportDictationState).toHaveBeenLastCalledWith('idle');
  });

  it('applies a release that arrives while the microphone is still opening', async () => {
    const run = setup();
    let open: () => void = () => undefined;
    run.recorder.startGate = new Promise<void>((resolve) => {
      open = resolve;
    });

    const starting = run.flow.start();
    await run.flow.stop();
    open();
    await starting;

    expect(run.transcribe).toHaveBeenCalledTimes(1);
    expect(run.addEntry).toHaveBeenCalledWith(TRANSCRIPT, METADATA);
    expect(run.flow.getState()).toBe('idle');
  });

  it('discards a recording cancelled while the microphone is still opening', async () => {
    const run = setup();
    let open: () => void = () => undefined;
    run.recorder.startGate = new Promise<void>((resolve) => {
      open = resolve;
    });

    const starting = run.flow.start();
    await run.flow.stop(true);
    open();
    await starting;

    expect(run.recorder.cancelled).toBe(true);
    expect(run.transcribe).not.toHaveBeenCalled();
    expect(run.flow.getState()).toBe('idle');
  });

  it('reports the failure and tells the shortcut nothing is recording when the microphone fails', async () => {
    const run = setup();
    run.recorder.startFailure = new Error('NotAllowedError');

    await run.flow.start();

    expect(run.notices).toEqual([
      {
        type: 'error',
        title: 'Recording Failed',
        description: 'The microphone could not be accessed. Please grant the permissions.',
      },
    ]);
    expect(run.reportDictationState).toHaveBeenLastCalledWith('idle');
    expect(run.flow.getState()).toBe('idle');
  });

  it('ignores a second start while recording', async () => {
    const run = setup();
    const create = vi.fn(() => run.recorder);
    const flow = createDictationFlow({
      bridge: {
        transcribe: run.transcribe,
        insertText: run.insertText,
        getModelStatus: run.getModelStatus,
      },
      createRecorder: create,
      decode: () => Promise.resolve(SAMPLES),
      addEntry: run.addEntry,
      notify: () => undefined,
    });

    await flow.start();
    await flow.start();

    expect(create).toHaveBeenCalledTimes(1);
  });

  it('starts and stops with the toggle', async () => {
    const run = setup();

    await run.flow.toggle();
    expect(run.flow.getState()).toBe('recording');

    await run.flow.toggle();
    expect(run.addEntry).toHaveBeenCalledTimes(1);
    expect(run.flow.getState()).toBe('idle');
  });
});

describe('dictation flow when the model cannot transcribe', () => {
  it.each([
    ['loading', MODEL_STILL_LOADING_MESSAGE],
    ['downloading', MODEL_STILL_LOADING_MESSAGE],
    ['error', 'Model unavailable'],
    ['not-installed', NO_MODEL_MESSAGE],
  ] as const)('explains a %s model', async (status, message) => {
    const run = setup({ modelStatus: status });

    await run.flow.start();
    await run.flow.stop();

    expect(run.transcribe).not.toHaveBeenCalled();
    expect(run.addEntry).not.toHaveBeenCalled();
    expect(run.notices).toEqual([
      { type: 'error', title: 'Transcription Failed', description: message },
    ]);
    expect(run.flow.getState()).toBe('idle');
  });

  it('shows why a transcription failed', async () => {
    const run = setup({ result: new Error('Out of memory') });

    await run.flow.start();
    await run.flow.stop();

    expect(run.addEntry).not.toHaveBeenCalled();
    expect(run.notices).toEqual([
      { type: 'error', title: 'Transcription Failed', description: 'Out of memory' },
    ]);
    expect(run.flow.getState()).toBe('idle');
  });
});

describe('dictation flow insert result', () => {
  it('says the text was copied, not pasted, when Accessibility is missing', async () => {
    const run = setup({ insert: { copied: true, pasted: false, reason: 'accessibility' } });

    await run.flow.start();
    await run.flow.stop();

    expect(run.notices).toHaveLength(1);
    expect(run.notices[0]).toMatchObject({ type: 'info', title: 'Copied, not pasted' });
    expect(run.addEntry).toHaveBeenCalledTimes(1);
  });

  it('tells the user to paste by hand when the paste failed', async () => {
    const run = setup({ insert: { copied: true, pasted: false, reason: 'failed' } });

    await run.flow.start();
    await run.flow.stop();

    expect(run.notices).toEqual([
      {
        type: 'error',
        title: 'Paste failed',
        description: 'The text is in the clipboard. Paste it with Cmd+V.',
      },
    ]);
  });

  it('adds no notice of its own when the main process already explained the failed paste', async () => {
    const run = setup({ insert: { copied: true, pasted: false, reason: 'failed', notified: true } });

    await run.flow.start();
    await run.flow.stop();

    expect(run.notices).toEqual([]);
  });

  it.each(['disabled', 'app-focused', 'unsupported'] as const)(
    'shows nothing when the paste is skipped because of %s',
    async (reason) => {
      const run = setup({ insert: { copied: true, pasted: false, reason } });

      await run.flow.start();
      await run.flow.stop();

      expect(run.notices).toEqual([]);
    }
  );

  it('copies from the renderer when the main process cannot insert the text', async () => {
    const run = setup({ insert: new Error('ipc closed') });

    await run.flow.start();
    await run.flow.stop();

    expect(run.writeClipboard).toHaveBeenCalledWith(TRANSCRIPT);
    expect(run.addEntry).toHaveBeenCalledTimes(1);
  });
});
