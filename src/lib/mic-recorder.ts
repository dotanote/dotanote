import { AudioSettings } from '../types';
import { RecordedAudio, DictationRecorder } from './desktop-dictation';
import { loadAudioSettings } from './settings';
import { rmsLevel, speechThreshold } from './voice-detection';

/** How often the input level is read while recording. */
const LEVEL_INTERVAL_MS = 50;

/**
 * Records the microphone for the dictation flow.
 *
 * The level is read from a timer, not from an animation frame: the window is
 * hidden while the user dictates into another app, and frames do not run there.
 */
export function createMicRecorder(
  settings: AudioSettings = loadAudioSettings()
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

    const levels = new Float32Array(analyser.fftSize);
    levelTimer = setInterval(() => {
      // A suspended context reads silence; only a running one is measured.
      if (audioContext.state !== undefined && audioContext.state !== 'running') return;
      analyser.getFloatTimeDomainData(levels);
      peak = Math.max(peak ?? 0, rmsLevel(levels));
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
