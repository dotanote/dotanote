import { AudioSettings } from '../types';
import { RecordedAudio, DictationRecorder } from './desktop-dictation';
import { loadAudioSettings } from './settings';
import { rmsLevel, speechThreshold } from './voice-detection';

/** How often the input level is read while recording. */
const LEVEL_INTERVAL_MS = 33;

/** About fifteen reports a second is plenty for a meter of nine bars. */
export const LEVEL_REPORT_INTERVAL_MS = 66;

export interface MicRecorderOptions {
  /** Called with the input level (0..1) a few times a second while recording. */
  onLevel?: (level: number) => void;
}

/**
 * Maps an RMS reading to a 0..1 meter value. Speech sits around 0.02 to 0.2
 * RMS, so the square root spreads it over the meter instead of leaving it flat.
 */
export function levelMeter(rms: number): number {
  if (!Number.isFinite(rms) || rms <= 0) return 0;
  return Math.min(1, Math.sqrt(rms) * 1.8);
}

/**
 * Passes on the loudest level seen since the last report, no more often than
 * the interval, so a brief peak is not lost between two reports.
 */
export function createLevelReporter(
  emit: (level: number) => void,
  intervalMs: number = LEVEL_REPORT_INTERVAL_MS,
  now: () => number = Date.now
): (level: number) => void {
  let lastAt: number | null = null;
  let pending = 0;

  return (level) => {
    pending = Math.max(pending, level);
    const at = now();
    if (lastAt !== null && at - lastAt < intervalMs) return;

    lastAt = at;
    const report = pending;
    pending = 0;
    emit(report);
  };
}

/**
 * Records the microphone for the dictation flow.
 *
 * The level is read from a timer, not from an animation frame: the window is
 * hidden while the user dictates into another app, and frames do not run there.
 */
export function createMicRecorder(
  settings: AudioSettings = loadAudioSettings(),
  options: MicRecorderOptions = {}
): DictationRecorder {
  let stream: MediaStream | null = null;
  let recorder: MediaRecorder | null = null;
  let context: AudioContext | null = null;
  let levelTimer: ReturnType<typeof setInterval> | null = null;
  // Null when the level cannot be measured: then nothing is discarded.
  let peak: number | null = null;
  let chunks: Blob[] = [];

  function release() {
    if (levelTimer !== null) {
      clearInterval(levelTimer);
      levelTimer = null;
    }
    if (context) {
      context.close().catch(console.error);
      context = null;
    }
    stream?.getTracks().forEach((track) => track.stop());
    stream = null;
  }

  function measureLevel(source: MediaStream) {
    const AudioContextClass: typeof AudioContext | undefined = globalThis.AudioContext;
    if (!AudioContextClass) return;

    const audioContext = new AudioContextClass();
    const analyser = audioContext.createAnalyser();
    analyser.fftSize = 256;
    audioContext.createMediaStreamSource(source).connect(analyser);
    context = audioContext;

    const reportLevel = createLevelReporter((level) => {
      try {
        options.onLevel?.(level);
      } catch {
        // A meter that fails must not stop the recording.
      }
    });

    const levels = new Float32Array(analyser.fftSize);
    levelTimer = setInterval(() => {
      // A suspended context reads silence; only a running one is measured.
      if (audioContext.state !== undefined && audioContext.state !== 'running') return;
      analyser.getFloatTimeDomainData(levels);
      const level = rmsLevel(levels);
      peak = Math.max(peak ?? 0, level);
      if (options.onLevel) reportLevel(levelMeter(level));
    }, LEVEL_INTERVAL_MS);
  }

  return {
    async start() {
      const opened = await navigator.mediaDevices.getUserMedia({
        audio: {
          deviceId: settings.deviceId ? { exact: settings.deviceId } : undefined,
          noiseSuppression: settings.noiseSuppression,
          echoCancellation: true,
          autoGainControl: settings.autoGainControl,
        },
      });
      stream = opened;

      try {
        peak = null;
        chunks = [];
        measureLevel(opened);

        recorder = new MediaRecorder(opened);
        recorder.ondataavailable = (event) => {
          if (event.data.size > 0) chunks.push(event.data);
        };
        recorder.start();
      } catch (failure) {
        release();
        throw failure;
      }
    },

    stop(): Promise<RecordedAudio> {
      return new Promise((resolve) => {
        const active = recorder;
        recorder = null;
        if (!active) {
          release();
          resolve({ blob: new Blob([]), silent: false });
          return;
        }

        active.onstop = () => {
          const level = peak;
          release();
          resolve({
            blob: new Blob(chunks, { type: 'audio/webm' }),
            silent: level !== null && level < speechThreshold(settings.vadSensitivity),
          });
        };
        active.stop();
      });
    },

    cancel() {
      const active = recorder;
      recorder = null;
      if (active) {
        active.ondataavailable = null;
        active.onstop = null;
        active.stop();
      }
      release();
    },
  };
}
