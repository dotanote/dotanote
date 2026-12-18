import { createRequire } from 'node:module';
import { describe, it, expect, vi } from 'vitest';

const require = createRequire(import.meta.url);

interface Result {
  text: string;
  metadata: { modelId: string; modelName: string; providerName: string };
  elapsedMs: number;
  noSpeech?: boolean;
  cancelled?: boolean;
}

interface Settings {
  vad: boolean;
  removeFillers: boolean;
  customWords: string[];
}

const dictation = require('../../electron/dictation.cjs') as {
  createTranscriptionPipeline(deps: {
    modelService: {
      transcribe: (buffer: ArrayBuffer) => Promise<Result>;
      getActiveMetadata: () => Result['metadata'];
    };
    getSettings: () => Settings;
    vad: {
      process: (samples: Float32Array) => { samples: Float32Array; speech: boolean; available: boolean };
    };
    history: { add: (text: string) => void };
    idle?: { markBusy: () => void; markIdle: () => void };
  }): { transcribe(buffer: ArrayBuffer): Promise<Result>; cancel(): void };
};

const METADATA = { modelId: 'm', modelName: 'model', providerName: 'Local (sherpa-onnx)' };

function setup(
  settings: Partial<Settings> = {},
  options: {
    text?: string;
    vad?: { samples?: Float32Array; speech: boolean; available: boolean };
    transcribe?: () => Promise<Result>;
  } = {}
) {
  const transcribe = vi.fn(
    options.transcribe ??
      (() =>
        Promise.resolve({
          text: options.text ?? 'hola',
          metadata: METADATA,
          elapsedMs: 5,
        }))
  );
  const process = vi.fn((samples: Float32Array) => ({
    samples: options.vad?.samples ?? samples,
    speech: options.vad?.speech ?? true,
    available: options.vad?.available ?? true,
  }));
  const history = { add: vi.fn() };
  const idle = { markBusy: vi.fn(), markIdle: vi.fn() };
  const pipeline = dictation.createTranscriptionPipeline({
    modelService: { transcribe, getActiveMetadata: () => METADATA },
    getSettings: () => ({ vad: true, removeFillers: false, customWords: [], ...settings }),
    vad: { process },
    history,
    idle,
  });

  return { pipeline, transcribe, process, history, idle };
}

const recording = () => new Float32Array([0.1, 0.2, 0.3, 0.4]).buffer;

describe('the transcription pipeline', () => {
  it('sends the trimmed audio to the model and returns the text', async () => {
    const trimmed = new Float32Array([0.5, 0.5]);
    const { pipeline, transcribe, history } = setup({}, { vad: { samples: trimmed, speech: true, available: true } });

    const result = await pipeline.transcribe(recording());

    expect(transcribe).toHaveBeenCalledWith(trimmed.buffer);
    expect(result.text).toBe('hola');
    expect(history.add).toHaveBeenCalledWith('hola');
  });

  it('skips the model and reports no speech for a silent recording', async () => {
    const { pipeline, transcribe, history } = setup({}, { vad: { speech: false, available: true } });

    const result = await pipeline.transcribe(recording());

    expect(result).toEqual({ text: '', metadata: METADATA, elapsedMs: 0, noSpeech: true });
    expect(transcribe).not.toHaveBeenCalled();
    expect(history.add).not.toHaveBeenCalled();
  });

  it('transcribes the whole recording when the voice detection model is missing', async () => {
    const buffer = recording();
    const { pipeline, transcribe } = setup({}, { vad: { speech: false, available: false } });

    await pipeline.transcribe(buffer);

    expect(transcribe).toHaveBeenCalledWith(buffer);
  });

  it('leaves voice detection out when it is off', async () => {
    const buffer = recording();
    const { pipeline, process, transcribe } = setup({ vad: false });

    await pipeline.transcribe(buffer);

    expect(process).not.toHaveBeenCalled();
    expect(transcribe).toHaveBeenCalledWith(buffer);
  });

  it('hands a buffer that is not whole floats to the model, which rejects it', async () => {
    const { pipeline, process, transcribe } = setup();
    const odd = new ArrayBuffer(7);

    await pipeline.transcribe(odd);

    expect(process).not.toHaveBeenCalled();
    expect(transcribe).toHaveBeenCalledWith(odd);
  });

  it('removes filler words and applies custom words to the text, then remembers it', async () => {
    const { pipeline, history } = setup(
      { removeFillers: true, customWords: ['Kubernetes'] },
      { text: 'Eh, usamos kubernetes' }
    );

    const result = await pipeline.transcribe(recording());

    expect(result.text).toBe('Usamos Kubernetes');
    expect(history.add).toHaveBeenCalledWith('Usamos Kubernetes');
  });

  it('keeps the text as it is with the cleanup off', async () => {
    const { pipeline } = setup({ removeFillers: false }, { text: 'Eh, hola' });
    expect((await pipeline.transcribe(recording())).text).toBe('Eh, hola');
  });

  it('keeps the metadata and timing of the model result', async () => {
    const { pipeline } = setup();
    const result = await pipeline.transcribe(recording());
    expect(result.metadata).toEqual(METADATA);
    expect(result.elapsedMs).toBe(5);
  });

  it('marks the model busy while it works and idle after, also after a failure', async () => {
    const ok = setup();
    await ok.pipeline.transcribe(recording());
    expect(ok.idle.markBusy).toHaveBeenCalledTimes(1);
    expect(ok.idle.markIdle).toHaveBeenCalledTimes(1);

    const failing = setup({}, { transcribe: () => Promise.reject(new Error('boom')) });
    await expect(failing.pipeline.transcribe(recording())).rejects.toThrow('boom');
    expect(failing.idle.markIdle).toHaveBeenCalledTimes(1);
    expect(failing.history.add).not.toHaveBeenCalled();
  });

  it('marks the model idle after a silent recording too', async () => {
    const { pipeline, idle } = setup({}, { vad: { speech: false, available: true } });
    await pipeline.transcribe(recording());
    expect(idle.markIdle).toHaveBeenCalledTimes(1);
  });
});

describe('cancelling a transcription in progress', () => {
  function slow() {
    let finish: (result: Result) => void = () => undefined;
    const transcribe = () =>
      new Promise<Result>((resolve) => {
        finish = resolve;
      });
    return { transcribe, finish: (text: string) => finish({ text, metadata: METADATA, elapsedMs: 5 }) };
  }

  it('drops the text: nothing is returned to paste and nothing is remembered', async () => {
    const gate = slow();
    const { pipeline, history, idle } = setup({}, { transcribe: gate.transcribe });

    const pending = pipeline.transcribe(recording());
    pipeline.cancel();
    gate.finish('hola');
    const result = await pending;

    expect(result.text).toBe('');
    expect(result.cancelled).toBe(true);
    expect(history.add).not.toHaveBeenCalled();
    expect(idle.markIdle).toHaveBeenCalledTimes(1);
  });

  it('does not affect the next transcription', async () => {
    const gate = slow();
    const { pipeline, history } = setup({}, { transcribe: gate.transcribe });

    const first = pipeline.transcribe(recording());
    pipeline.cancel();
    gate.finish('dropped');
    await first;

    const second = pipeline.transcribe(recording());
    gate.finish('kept');
    const result = await second;

    expect(result.text).toBe('kept');
    expect(history.add).toHaveBeenCalledWith('kept');
  });

  it('does nothing when no transcription is running', async () => {
    const { pipeline, history } = setup();

    pipeline.cancel();
    const result = await pipeline.transcribe(recording());

    expect(result.text).toBe('hola');
    expect(history.add).toHaveBeenCalledWith('hola');
  });
});
