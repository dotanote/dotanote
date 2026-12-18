import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest';

import { DictationRecorder, createDictationFlow } from '../lib/desktop-dictation';
import { DesktopTranscriptionResult, ModelMetadata } from '../types';

type SaveRecording = Mock<(id: string, samples: Float32Array) => Promise<void>>;

const METADATA: ModelMetadata = { modelId: 'm', modelName: 'parakeet', providerName: 'Local' };
const SAMPLES = new Float32Array([0.1, 0.2, 0.3]);

function recorder(): DictationRecorder {
  return {
    start: () => Promise.resolve(),
    stop: () => Promise.resolve({ blob: new Blob(['voice']), silent: false }),
    cancel: () => undefined,
  };
}

function setup(
  options: {
    result?: DesktopTranscriptionResult;
    saveRecording?: SaveRecording | null;
    entryId?: string | undefined;
  } = {}
) {
  const result = options.result ?? { text: 'buy milk', metadata: METADATA };
  const saveRecording =
    options.saveRecording === null ? undefined : (options.saveRecording ?? vi.fn<(id: string, samples: Float32Array) => Promise<void>>());
  const addEntry = vi.fn((_text: string, _metadata: ModelMetadata) =>
    'entryId' in options ? options.entryId : 'entry-1'
  );
  const onRecordingSaved = vi.fn();
  const order: string[] = [];

  const flow = createDictationFlow({
    bridge: {
      transcribe: vi.fn().mockResolvedValue(result),
      getModelStatus: vi.fn().mockResolvedValue({ status: 'ready', modelName: 'parakeet' }),
      insertText: vi.fn().mockResolvedValue({ copied: true, pasted: true }),
      reportDictationState: vi.fn(),
      saveRecording,
    },
    createRecorder: recorder,
    decode: () => Promise.resolve(SAMPLES),
    addEntry: (text, metadata) => {
      order.push('addEntry');
      return addEntry(text, metadata);
    },
    onRecordingSaved,
    notify: vi.fn(),
  });

  if (!options.saveRecording) {
    saveRecording?.mockImplementation(() => {
      order.push('save');
      return Promise.resolve();
    });
  }

  return { flow, addEntry, saveRecording, onRecordingSaved, order };
}

async function dictate(flow: ReturnType<typeof createDictationFlow>, discard = false) {
  await flow.start();
  await flow.stop(discard);
}

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

describe('the audio of a dictation', () => {
  it('saves the samples under the id of the new entry, after the entry exists', async () => {
    const run = setup();

    await dictate(run.flow);

    expect(run.saveRecording).toHaveBeenCalledTimes(1);
    expect(run.saveRecording).toHaveBeenCalledWith('entry-1', SAMPLES);
    expect(run.order).toEqual(['addEntry', 'save']);
    await vi.waitFor(() => expect(run.onRecordingSaved).toHaveBeenCalledWith('entry-1'));
  });

  it('saves nothing for a cancelled dictation', async () => {
    const run = setup();

    await dictate(run.flow, true);

    expect(run.addEntry).not.toHaveBeenCalled();
    expect(run.saveRecording).not.toHaveBeenCalled();
  });

  it('saves nothing when the main process cancelled the transcription', async () => {
    const run = setup({ result: { text: '', metadata: METADATA, cancelled: true } });

    await dictate(run.flow);

    expect(run.saveRecording).not.toHaveBeenCalled();
    expect(run.onRecordingSaved).not.toHaveBeenCalled();
  });

  it('saves nothing when no text came out', async () => {
    const run = setup({ result: { text: '   ', metadata: METADATA, noSpeech: true } });

    await dictate(run.flow);

    expect(run.addEntry).not.toHaveBeenCalled();
    expect(run.saveRecording).not.toHaveBeenCalled();
  });

  it('saves nothing when the entry has no id or the bridge has no recordings', async () => {
    const withoutId = setup({ entryId: undefined });
    await dictate(withoutId.flow);
    expect(withoutId.saveRecording).not.toHaveBeenCalled();

    const oldBridge = setup({ saveRecording: null });
    await dictate(oldBridge.flow);
    expect(oldBridge.addEntry).toHaveBeenCalledTimes(1);
    expect(oldBridge.onRecordingSaved).not.toHaveBeenCalled();
  });

  it('keeps the entry and the paste when the audio cannot be saved', async () => {
    const run = setup({ saveRecording: vi.fn<(id: string, samples: Float32Array) => Promise<void>>().mockRejectedValue(new Error('disk full')) });

    await dictate(run.flow);

    expect(run.addEntry).toHaveBeenCalledTimes(1);
    expect(run.onRecordingSaved).not.toHaveBeenCalled();
    expect(run.flow.getState()).toBe('idle');
  });
});
