import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  LEVEL_REPORT_INTERVAL_MS,
  createLevelReporter,
  createMicRecorder,
  levelMeter,
} from '../lib/mic-recorder';
import { AudioSettings } from '../types';

const SETTINGS: AudioSettings = {
  noiseSuppression: true,
  autoGainControl: false,
  vadSensitivity: 50,
  monitoring: false,
  deviceId: 'usb-mic',
};

const stopTrack = vi.fn();
const stream = { getTracks: () => [{ stop: stopTrack }] } as unknown as MediaStream;
const getUserMedia = vi.fn();

class FakeMediaRecorder {
  static instances: FakeMediaRecorder[] = [];
  ondataavailable: ((event: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  started = false;
  stopped = false;

  constructor() {
    FakeMediaRecorder.instances.push(this);
  }

  start() {
    this.started = true;
  }

  stop() {
    this.stopped = true;
    this.ondataavailable?.({ data: new Blob(['voice'], { type: 'audio/webm' }) });
    this.onstop?.();
  }
}

/** A Web Audio context whose analyser always reads the given level. */
function stubAudioContext(level: number, state: string | undefined = 'running') {
  const close = vi.fn().mockResolvedValue(undefined);
  class FakeAudioContext {
    state = state;
    createAnalyser() {
      return {
        fftSize: 0,
        smoothingTimeConstant: 0,
        getFloatTimeDomainData: (target: Float32Array) => target.fill(level),
      };
    }
    createMediaStreamSource() {
      return { connect: () => undefined };
    }
    close = close;
  }
  vi.stubGlobal('AudioContext', FakeAudioContext);
  return { close };
}

beforeEach(() => {
  vi.useFakeTimers();
  stopTrack.mockReset();
  getUserMedia.mockReset();
  getUserMedia.mockResolvedValue(stream);
  FakeMediaRecorder.instances = [];
  vi.stubGlobal('MediaRecorder', FakeMediaRecorder);
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: { getUserMedia },
  });
  // The recorder must work without Web Audio unless a test provides it.
  vi.stubGlobal('AudioContext', undefined);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('microphone recorder', () => {
  it('asks for the chosen device with the audio settings', async () => {
    const recorder = createMicRecorder(SETTINGS);

    await recorder.start();

    expect(getUserMedia).toHaveBeenCalledWith({
      audio: {
        deviceId: { exact: 'usb-mic' },
        noiseSuppression: true,
        echoCancellation: true,
        autoGainControl: false,
      },
    });
    expect(FakeMediaRecorder.instances[0].started).toBe(true);
  });

  it('returns the recording and releases the microphone on stop', async () => {
    const recorder = createMicRecorder(SETTINGS);
    await recorder.start();

    const audio = await recorder.stop();

    expect(audio.blob.size).toBeGreaterThan(0);
    expect(audio.silent).toBe(false);
    expect(stopTrack).toHaveBeenCalledTimes(1);
  });

  it('flags a recording that never reached the speech level', async () => {
    const { close } = stubAudioContext(0);
    const recorder = createMicRecorder(SETTINGS);
    await recorder.start();

    await vi.advanceTimersByTimeAsync(300);
    const audio = await recorder.stop();

    expect(audio.silent).toBe(true);
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('keeps a recording that reached the speech level', async () => {
    stubAudioContext(0.3);
    const recorder = createMicRecorder(SETTINGS);
    await recorder.start();

    await vi.advanceTimersByTimeAsync(300);
    const audio = await recorder.stop();

    expect(audio.silent).toBe(false);
  });

  it('never flags a recording whose level it could not measure', async () => {
    stubAudioContext(0, 'suspended');
    const recorder = createMicRecorder(SETTINGS);
    await recorder.start();

    await vi.advanceTimersByTimeAsync(300);
    const audio = await recorder.stop();

    expect(audio.silent).toBe(false);
  });

  it('releases the microphone without returning audio on cancel', async () => {
    const recorder = createMicRecorder(SETTINGS);
    await recorder.start();

    recorder.cancel();

    expect(stopTrack).toHaveBeenCalledTimes(1);
    expect(FakeMediaRecorder.instances[0].stopped).toBe(true);
  });

  it('rejects when the microphone cannot be opened', async () => {
    getUserMedia.mockRejectedValue(new Error('NotAllowedError'));
    const recorder = createMicRecorder(SETTINGS);

    await expect(recorder.start()).rejects.toThrow('NotAllowedError');
    expect(FakeMediaRecorder.instances).toHaveLength(0);
  });

  it('releases the microphone when the recorder cannot be created', async () => {
    vi.stubGlobal(
      'MediaRecorder',
      class {
        constructor() {
          throw new Error('unsupported');
        }
      }
    );
    const recorder = createMicRecorder(SETTINGS);

    await expect(recorder.start()).rejects.toThrow('unsupported');
    expect(stopTrack).toHaveBeenCalledTimes(1);
  });
});

describe('levelMeter', () => {
  it('maps silence to zero and loud speech close to one', () => {
    expect(levelMeter(0)).toBe(0);
    expect(levelMeter(0.2)).toBeGreaterThan(0.7);
    expect(levelMeter(1)).toBe(1);
  });

  it('rises with the input and stays between zero and one', () => {
    let previous = -1;
    for (const rms of [0, 0.001, 0.01, 0.05, 0.1, 0.3, 0.6, 1, 4]) {
      const level = levelMeter(rms);
      expect(level).toBeGreaterThanOrEqual(previous);
      expect(level).toBeLessThanOrEqual(1);
      previous = level;
    }
  });

  it.each([-1, Number.NaN, Infinity, -Infinity])('treats %s as silence', (rms) => {
    expect(levelMeter(rms)).toBe(0);
  });
});

describe('level reporter', () => {
  function reporter(interval = 100) {
    let clock = 0;
    const emit = vi.fn<(level: number) => void>();
    const report = createLevelReporter(emit, interval, () => clock);
    return {
      emit,
      report,
      at(time: number, level: number) {
        clock = time;
        report(level);
      },
    };
  }

  it('reports the first level at once', () => {
    const run = reporter();

    run.at(0, 0.3);

    expect(run.emit).toHaveBeenCalledWith(0.3);
  });

  it('holds back levels that come sooner than the interval and reports the loudest of them', () => {
    const run = reporter();
    run.at(0, 0.1);

    run.at(30, 0.4);
    run.at(60, 0.2);
    expect(run.emit).toHaveBeenCalledTimes(1);

    run.at(100, 0.1);
    expect(run.emit).toHaveBeenCalledTimes(2);
    expect(run.emit).toHaveBeenLastCalledWith(0.4);
  });

  it('starts the next window from silence', () => {
    const run = reporter();
    run.at(0, 0.9);
    run.at(100, 0.1);

    expect(run.emit).toHaveBeenLastCalledWith(0.1);
  });

  it('reports no more than fifteen times a second by default', () => {
    expect(LEVEL_REPORT_INTERVAL_MS).toBeGreaterThanOrEqual(66);
  });
});

describe('microphone recorder level reports', () => {
  it('sends the input level while recording, at most fifteen times a second', async () => {
    stubAudioContext(0.1);
    const onLevel = vi.fn<(level: number) => void>();
    const recorder = createMicRecorder(SETTINGS, { onLevel });
    await recorder.start();

    await vi.advanceTimersByTimeAsync(1000);

    expect(onLevel.mock.calls.length).toBeGreaterThan(5);
    expect(onLevel.mock.calls.length).toBeLessThanOrEqual(15);
    for (const [level] of onLevel.mock.calls) {
      expect(level).toBeCloseTo(levelMeter(0.1));
      expect(level).toBeGreaterThanOrEqual(0);
      expect(level).toBeLessThanOrEqual(1);
    }
    await recorder.stop();
  });

  it('stops reporting after stop and after cancel', async () => {
    stubAudioContext(0.1);
    const onLevel = vi.fn<(level: number) => void>();
    const recorder = createMicRecorder(SETTINGS, { onLevel });
    await recorder.start();
    await vi.advanceTimersByTimeAsync(300);
    await recorder.stop();
    const stopped = onLevel.mock.calls.length;

    await vi.advanceTimersByTimeAsync(1000);
    expect(onLevel).toHaveBeenCalledTimes(stopped);

    await recorder.start();
    await vi.advanceTimersByTimeAsync(300);
    recorder.cancel();
    const cancelled = onLevel.mock.calls.length;
    await vi.advanceTimersByTimeAsync(1000);
    expect(onLevel).toHaveBeenCalledTimes(cancelled);
  });

  it('keeps recording without Web Audio and reports nothing', async () => {
    const onLevel = vi.fn<(level: number) => void>();
    const recorder = createMicRecorder(SETTINGS, { onLevel });

    await recorder.start();
    await vi.advanceTimersByTimeAsync(1000);

    expect(onLevel).not.toHaveBeenCalled();
    await recorder.stop();
  });

  it('does not report from a suspended context, which reads silence', async () => {
    stubAudioContext(0.1, 'suspended');
    const onLevel = vi.fn<(level: number) => void>();
    const recorder = createMicRecorder(SETTINGS, { onLevel });
    await recorder.start();

    await vi.advanceTimersByTimeAsync(1000);

    expect(onLevel).not.toHaveBeenCalled();
    await recorder.stop();
  });

  it('still works when the level callback throws', async () => {
    stubAudioContext(0.1);
    const recorder = createMicRecorder(SETTINGS, {
      onLevel: () => {
        throw new Error('window gone');
      },
    });
    await recorder.start();

    await vi.advanceTimersByTimeAsync(500);
    const audio = await recorder.stop();

    expect(audio.silent).toBe(false);
  });
});
