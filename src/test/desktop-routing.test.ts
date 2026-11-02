import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const { groqTranscribe, geminiTranscribe } = vi.hoisted(() => ({
  groqTranscribe: vi.fn(),
  geminiTranscribe: vi.fn(),
}));

vi.mock('../services/providers/GroqProvider', () => ({
  GroqProvider: class {
    name = 'Groq';
    transcribe = groqTranscribe;
    enhance = vi.fn();
  },
}));

vi.mock('../services/providers/GeminiProvider', () => ({
  GeminiProvider: class {
    name = 'Gemini';
    transcribe = geminiTranscribe;
    enhance = vi.fn();
  },
}));

import { AIOrchestrator } from '../services/AIOrchestrator';
import { DesktopModelStatus } from '../types';

function installDesktopBridge(status: DesktopModelStatus) {
  const transcribe = vi.fn().mockResolvedValue({
    text: 'texto local',
    metadata: {
      modelName: 'sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8',
      providerName: 'Local (sherpa-onnx)',
    },
  });

  (window as unknown as { dotanoteDesktop?: unknown }).dotanoteDesktop = {
    isDesktop: true,
    transcribe,
    getModelStatus: vi.fn().mockResolvedValue(status),
    downloadModel: vi.fn(),
    getModelCatalog: vi.fn().mockResolvedValue({
      defaultModelId: 'parakeet-tdt-0.6b-v3-int8',
      activeModelId: 'parakeet-tdt-0.6b-v3-int8',
      activeModelName: 'sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8',
      models: [],
    }),
    selectModel: vi.fn(),
    onModelStatus: vi.fn().mockReturnValue(() => undefined),
    onNotice: vi.fn().mockReturnValue(() => undefined),
  };

  return transcribe;
}

const MODEL_NAME = 'sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8';

/**
 * jsdom has no Web Audio API, so the renderer side of the local engine gets
 * a tiny fake that decodes to 16 kHz mono samples.
 */
class FakeAudioContext {
  decodeAudioData() {
    return Promise.resolve({
      numberOfChannels: 1,
      sampleRate: 16000,
      length: 16,
      getChannelData: () => new Float32Array(16),
    });
  }

  close() {
    return Promise.resolve();
  }
}

describe('dictating while the local model is loading', () => {
  beforeEach(() => {
    (window as unknown as { AudioContext?: unknown }).AudioContext = FakeAudioContext;
  });

  afterEach(() => {
    delete (window as unknown as { dotanoteDesktop?: unknown }).dotanoteDesktop;
    delete (window as unknown as { AudioContext?: unknown }).AudioContext;
    groqTranscribe.mockReset();
    geminiTranscribe.mockReset();
  });

  it('uses the local engine first when the model is ready', async () => {
    const localTranscribe = installDesktopBridge({ status: 'ready', modelName: MODEL_NAME });
    groqTranscribe.mockResolvedValue({ text: 'texto cloud', metadata: {} });

    const orchestrator = new AIOrchestrator({ useCustomKeys: true, groqKey: 'groq-key' });
    const result = await orchestrator.transcribe(new Blob(['audio']), 'español');

    expect(localTranscribe).toHaveBeenCalledTimes(1);
    expect(groqTranscribe).not.toHaveBeenCalled();
    expect(result.text).toBe('texto local');
  });

  it('falls back to the cloud engine while the model is loading', async () => {
    const localTranscribe = installDesktopBridge({ status: 'loading', modelName: MODEL_NAME });
    groqTranscribe.mockResolvedValue({
      text: 'texto cloud',
      metadata: { modelName: 'whisper-large-v3', providerName: 'Groq' },
    });

    const orchestrator = new AIOrchestrator({ useCustomKeys: true, groqKey: 'groq-key' });
    const result = await orchestrator.transcribe(new Blob(['audio']), 'español');

    expect(localTranscribe).not.toHaveBeenCalled();
    expect(groqTranscribe).toHaveBeenCalledTimes(1);
    expect(result.text).toBe('texto cloud');
  });

  it('tells the user to retry when the model is loading and there is no cloud key', async () => {
    installDesktopBridge({ status: 'loading', modelName: MODEL_NAME });

    const orchestrator = new AIOrchestrator({ useCustomKeys: true });

    await expect(orchestrator.transcribe(new Blob(['audio']), 'español')).rejects.toThrow(
      'Model still loading — try again in a few seconds'
    );
  });

  it('tells the user the model is unavailable when it failed', async () => {
    installDesktopBridge({
      status: 'error',
      modelName: MODEL_NAME,
      message: 'download failed',
    });

    const orchestrator = new AIOrchestrator({ useCustomKeys: true });

    await expect(orchestrator.transcribe(new Blob(['audio']), 'español')).rejects.toThrow(
      'Model unavailable'
    );
  });
});
