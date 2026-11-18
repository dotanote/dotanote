import { describe, it, expect, vi } from 'vitest';
import {
  DesktopParakeetEngine,
  DesktopModelNotReadyError,
} from '../services/engines/DesktopParakeetEngine';
import {
  DesktopBridge,
  DesktopModelCatalog,
  DesktopModelStatus,
  DesktopNotice,
  DesktopTranscriptionResult,
} from '../types';

const READY_STATUS: DesktopModelStatus = {
  status: 'ready',
  modelName: 'sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8',
};

const CATALOG: DesktopModelCatalog = {
  defaultModelId: 'parakeet-tdt-0.6b-v3-int8',
  activeModelId: 'parakeet-tdt-0.6b-v3-int8',
  activeModelName: 'sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8',
  models: [],
};

function createTranscribeMock() {
  return vi
    .fn<(samples: Float32Array) => Promise<DesktopTranscriptionResult>>()
    .mockResolvedValue({
      text: 'hola mundo',
      metadata: {
        modelName: 'sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8',
        providerName: 'Local (sherpa-onnx)',
      },
    });
}

function createBridge(
  overrides: Partial<DesktopBridge> = {},
  transcribe = createTranscribeMock()
): { bridge: DesktopBridge; transcribe: ReturnType<typeof createTranscribeMock> } {
  const bridge: DesktopBridge = {
    isDesktop: true,
    transcribe,
    getModelStatus: vi.fn<() => Promise<DesktopModelStatus>>().mockResolvedValue(READY_STATUS),
    downloadModel: vi.fn<() => Promise<DesktopModelStatus>>().mockResolvedValue(READY_STATUS),
    getModelCatalog: vi.fn<() => Promise<DesktopModelCatalog>>().mockResolvedValue(CATALOG),
    selectModel: vi.fn<(modelId: string) => Promise<DesktopModelCatalog>>().mockResolvedValue(CATALOG),
    onModelStatus: vi
      .fn<(listener: (status: DesktopModelStatus) => void) => () => void>()
      .mockReturnValue(() => undefined),
    onNotice: vi
      .fn<(listener: (notice: DesktopNotice) => void) => () => void>()
      .mockReturnValue(() => undefined),
    exportTranscript: vi.fn().mockResolvedValue({ path: '' }),
    ...overrides,
  };

  return { bridge, transcribe };
}

/**
 * A decoded 48 kHz stereo buffer. The engine must turn it into 16 kHz mono
 * before it reaches the native recognizer.
 */
function createAudioContext() {
  const left = new Float32Array(4800);
  const right = new Float32Array(4800);
  for (let index = 0; index < left.length; index += 1) {
    left[index] = 1;
    right[index] = 0;
  }

  return {
    decodeAudioData: () =>
      Promise.resolve({
        numberOfChannels: 2,
        sampleRate: 48000,
        length: 4800,
        getChannelData: (channel: number) => (channel === 0 ? left : right),
      }),
  };
}

describe('DesktopParakeetEngine', () => {
  it('sends 16 kHz mono samples to the desktop bridge', async () => {
    const { bridge, transcribe } = createBridge();
    const engine = new DesktopParakeetEngine(bridge, createAudioContext);

    await engine.transcribe(new Blob(['audio']), 'español');

    expect(transcribe).toHaveBeenCalledTimes(1);
    const samples = transcribe.mock.calls[0][0];
    expect(samples).toBeInstanceOf(Float32Array);
    expect(samples.length).toBe(1600);
    // The resampling filter fades the edges, so the level is checked in the
    // middle of the recording.
    expect(samples[800]).toBeCloseTo(0.5, 6);
  });

  it('maps the bridge result and metadata', async () => {
    const { bridge } = createBridge();
    const engine = new DesktopParakeetEngine(bridge, createAudioContext);

    const result = await engine.transcribe(new Blob(['audio']), 'español');

    expect(result.text).toBe('hola mundo');
    expect(result.metadata).toEqual({
      modelId: 'parakeet-tdt-0.6b-v3-int8',
      modelName: 'sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8',
      providerName: 'Local (sherpa-onnx)',
    });
  });

  it('propagates errors raised by the bridge', async () => {
    const { bridge } = createBridge({
      transcribe: vi
        .fn<(samples: Float32Array) => Promise<DesktopTranscriptionResult>>()
        .mockRejectedValue(new Error('recognizer crashed')),
    });
    const engine = new DesktopParakeetEngine(bridge, createAudioContext);

    await expect(engine.transcribe(new Blob(['audio']), 'español')).rejects.toThrow(
      'recognizer crashed'
    );
  });

  it('refuses to transcribe while the local model is not ready', async () => {
    const { bridge, transcribe } = createBridge({
      getModelStatus: vi.fn<() => Promise<DesktopModelStatus>>().mockResolvedValue({
        status: 'downloading',
        modelName: 'sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8',
        progress: 0.42,
      }),
    });
    const engine = new DesktopParakeetEngine(bridge, createAudioContext);

    await expect(engine.transcribe(new Blob(['audio']), 'español')).rejects.toBeInstanceOf(
      DesktopModelNotReadyError
    );
    expect(transcribe).not.toHaveBeenCalled();
  });

  it('reports the model state through the engine name', () => {
    const { bridge } = createBridge();
    const engine = new DesktopParakeetEngine(bridge, createAudioContext);

    expect(engine.name).toBe('Parakeet (Local)');
  });
});
