import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';

import { TranscriptFeed } from '../components/TranscriptFeed';
import { TranscriptionResult } from '../services/transcription';

const MODEL_NAMES: Record<string, string> = {
  'parakeet-tdt-0.6b-v3-int8': 'NVIDIA Parakeet TDT 0.6B v3 (int8)',
  'parakeet-ultra-int8': 'Moondream Parakeet Ultra (int8)',
};

function renderFeed(entry: TranscriptionResult) {
  return render(
    <TranscriptFeed
      history={[entry]}
      isRecording={false}
      toggleRecording={() => undefined}
      onPin={() => undefined}
      onDelete={() => undefined}
      onCopy={() => undefined}
      onEnhance={() => undefined}
      copiedId={null}
      modelNames={MODEL_NAMES}
    />
  );
}

describe('history entry', () => {
  it('shows the model that transcribed the entry', () => {
    renderFeed({
      id: 'one',
      text: 'Hola',
      timestamp: 1000,
      metadata: {
        modelId: 'parakeet-ultra-int8',
        modelName: 'parakeet-ultra-int8',
        providerName: 'Local (sherpa-onnx)',
      },
    });

    expect(screen.getByText('Moondream Parakeet Ultra (int8)')).toBeInTheDocument();
  });

  it('shows the model name of an entry the catalog does not know', () => {
    renderFeed({
      id: 'one',
      text: 'Hola',
      timestamp: 1000,
      metadata: {
        modelId: 'parakeet-ultra-int8',
        modelName: 'parakeet-ultra-int8',
        providerName: 'Local (sherpa-onnx)',
      },
    });

    renderFeed({
      id: 'two',
      text: 'Hola',
      timestamp: 1000,
      metadata: {
        modelId: 'a-model-that-does-not-exist',
        modelName: 'a-model-that-does-not-exist',
        providerName: 'Local (sherpa-onnx)',
      },
    });

    expect(screen.getByText('a-model-that-does-not-exist')).toBeInTheDocument();
  });

  it('keeps the display of an entry without a model', () => {
    renderFeed({
      id: 'one',
      text: 'Hola',
      timestamp: 1000,
      metadata: { modelName: 'gemini-3-flash-preview', providerName: 'Gemini' },
    });

    expect(screen.getByText('gemini-3-flash-preview')).toBeInTheDocument();
    expect(screen.queryByText('NVIDIA Parakeet TDT 0.6B v3 (int8)')).not.toBeInTheDocument();
  });
});
