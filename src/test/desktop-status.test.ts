import { describe, it, expect } from 'vitest';
import {
  MODEL_STILL_LOADING_MESSAGE,
  createModelStatusFollower,
  describeDesktopModelStatus,
  modelNotReadyMessage,
} from '../services/engines/desktopStatus';
import { DesktopModelStatus } from '../types';

function status(overrides: Partial<DesktopModelStatus>): DesktopModelStatus {
  return {
    status: 'loading',
    modelName: 'sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8',
    ...overrides,
  };
}

describe('model status copy', () => {
  it('reports the download progress on the first run', () => {
    const message = describeDesktopModelStatus(
      status({ status: 'downloading', progress: 0.42 }),
      { hasCloudKeys: false }
    );

    expect(message.message).toBe('Downloading model… 42%');
    expect(message.indicator).toBe('spinner');
  });

  it('reports the download progress as zero percent before the first byte', () => {
    const message = describeDesktopModelStatus(status({ status: 'downloading' }), {
      hasCloudKeys: false,
    });

    expect(message.message).toBe('Downloading model… 0%');
    expect(message.indicator).toBe('spinner');
  });

  it('reports the background load on every app start', () => {
    const message = describeDesktopModelStatus(status({ status: 'loading' }), {
      hasCloudKeys: false,
    });

    expect(message.message).toBe('Loading model…');
    expect(message.indicator).toBe('spinner');
  });

  it('never shows a percentage while the model loads', () => {
    const message = describeDesktopModelStatus(status({ status: 'loading', progress: 0.5 }), {
      hasCloudKeys: false,
    });

    expect(message.message).not.toContain('%');
  });

  it('reports the extraction as its own step', () => {
    const message = describeDesktopModelStatus(status({ status: 'extracting' }), {
      hasCloudKeys: false,
    });

    expect(message.message).toBe('Extracting model…');
    expect(message.indicator).toBe('spinner');
    expect(message.message).not.toContain('%');
  });

  it('reports the verification as its own step', () => {
    const message = describeDesktopModelStatus(status({ status: 'verifying' }), {
      hasCloudKeys: false,
    });

    expect(message.message).toBe('Verifying model…');
    expect(message.indicator).toBe('spinner');
    expect(message.message).not.toContain('%');
  });

  it('reports a model that is not installed', () => {
    const message = describeDesktopModelStatus(status({ status: 'not-installed' }), {
      hasCloudKeys: false,
    });

    expect(message.message).toBe('Model not installed');
    expect(message.indicator).toBe('none');
    expect(message.message).not.toContain('%');
  });

  it('reports a model that is installed but not active', () => {
    const message = describeDesktopModelStatus(status({ status: 'installed' }), {
      hasCloudKeys: false,
    });

    expect(message.message).toBe('Installed');
    expect(message.indicator).toBe('none');
    expect(message.message).not.toContain('%');
  });

  it('never shows the loading copy for a step that is not loading', () => {
    const steps = [
      'not-installed',
      'installed',
      'downloading',
      'extracting',
      'verifying',
      'ready',
      'error',
    ] as const;

    for (const step of steps) {
      const message = describeDesktopModelStatus(status({ status: step }), {
        hasCloudKeys: false,
      });

      expect(message.message).not.toBe('Loading model…');
    }
  });

  it('reports that the model is ready', () => {
    const message = describeDesktopModelStatus(status({ status: 'ready' }), {
      hasCloudKeys: false,
    });

    expect(message.message).toBe('Model ready');
    expect(message.type).toBe('success');
    expect(message.indicator).toBe('dot');
  });

  it('says that the cloud is used when the model fails and a key exists', () => {
    const message = describeDesktopModelStatus(status({ status: 'error' }), {
      hasCloudKeys: true,
    });

    expect(message.message).toBe('Model unavailable — using cloud');
    expect(message.indicator).toBe('none');
  });

  it('says that the model is unavailable when there is no cloud key', () => {
    const message = describeDesktopModelStatus(status({ status: 'error' }), {
      hasCloudKeys: false,
    });

    expect(message.message).toBe('Model unavailable');
    expect(message.indicator).toBe('none');
  });

  it('asks the user to retry while the model is still loading', () => {
    expect(modelNotReadyMessage(status({ status: 'loading' }))).toBe(
      'Model still loading — try again in a few seconds'
    );
    expect(MODEL_STILL_LOADING_MESSAGE).toBe(
      'Model still loading — try again in a few seconds'
    );
  });

  it('reports the model as unavailable when it failed', () => {
    expect(modelNotReadyMessage(status({ status: 'error' }))).toBe('Model unavailable');
  });
});

describe('following the model status', () => {
  it('applies the status the renderer asked for', () => {
    const seen: string[] = [];
    const follower = createModelStatusFollower((current) => seen.push(current.status));

    follower.applyCurrent(status({ status: 'loading' }));

    expect(seen).toEqual(['loading']);
  });

  it('does not let a status that arrives late replace a newer one', () => {
    const seen: string[] = [];
    const follower = createModelStatusFollower((current) => seen.push(current.status));

    follower.publish(status({ status: 'ready' }));
    follower.applyCurrent(status({ status: 'verifying' }));

    expect(seen).toEqual(['ready']);
  });
});
