import {
  DesktopBridge,
  DesktopNotice,
  DictationState,
  InsertTextResult,
  ModelMetadata,
} from '../types';
import {
  NO_MODEL_MESSAGE,
  modelNotReadyMessage,
} from '../services/engines/desktopStatus';
import { decodeBlobToMono16k } from './audio';

/** What the recorder captured, and whether it ever reached the speech level. */
export interface RecordedAudio {
  blob: Blob;
  /** The loudest input stayed below the speech level, so nothing is worth sending. */
  silent: boolean;
}

/** The microphone, as the dictation flow needs it. */
export interface DictationRecorder {
  /** Opens the microphone and starts recording. */
  start(): Promise<void>;
  /** Ends the recording and returns what was captured. */
  stop(): Promise<RecordedAudio>;
  /** Drops the recording and releases the microphone. */
  cancel(): void;
}

export type DictationNotice = DesktopNotice;

/** The part of the preload bridge the flow talks to. */
export type DictationBridge = Pick<DesktopBridge, 'transcribe' | 'getModelStatus'> &
  Partial<Pick<DesktopBridge, 'insertText' | 'reportDictationState' | 'saveRecording'>>;

export interface DictationFlowDeps {
  bridge: DictationBridge;
  createRecorder: () => DictationRecorder;
  /** Mono 16 kHz samples of a recording; the Web Audio decoder by default. */
  decode?: (blob: Blob) => Promise<Float32Array>;
  /** Called with every transcript that must be kept in the history; returns the id of the entry. */
  addEntry: (text: string, metadata: ModelMetadata) => string | void;
  /** The audio of an entry reached the disk, so the history can offer it. */
  onRecordingSaved?: (id: string) => void;
  notify: (notice: DictationNotice) => void;
  onStateChange?: (state: DictationState) => void;
  /** The renderer's own clipboard, used when the main process cannot insert. */
  writeClipboard?: (text: string) => Promise<void>;
}

export interface DictationFlow {
  getState(): DictationState;
  start(): Promise<void>;
  /** Stops the recording; `discard` drops it instead of transcribing it. */
  stop(discard?: boolean): Promise<void>;
  toggle(): Promise<void>;
  /** Releases the microphone without transcribing anything. */
  dispose(): void;
}

/** A transcript worth keeping, with the samples it came from. */
interface Outcome {
  text: string;
  metadata: ModelMetadata;
  samples: Float32Array;
}

function failureMessage(failure: unknown): string {
  return failure instanceof Error ? failure.message : '';
}

/** Why a transcription cannot start: nothing installed, still loading or broken. */
export function modelUnavailableMessage(status: Awaited<ReturnType<DesktopBridge['getModelStatus']>>) {
  return status.status === 'not-installed' ? NO_MODEL_MESSAGE : modelNotReadyMessage(status);
}

/**
 * Keeps the samples of a note as its audio. A failure is logged and swallowed:
 * the note, and the paste of a dictation, do not depend on its audio.
 */
export async function keepRecordingAudio(
  bridge: Pick<DictationBridge, 'saveRecording'>,
  id: string,
  samples: Float32Array,
  onSaved?: (id: string) => void
): Promise<void> {
  if (typeof bridge.saveRecording !== 'function') return;
  try {
    await bridge.saveRecording(id, samples);
    onSaved?.(id);
  } catch (failure) {
    console.error('Saving the audio failed:', failure);
  }
}

/**
 * The dictation of the desktop window: capture, transcribe in the main
 * process, keep the entry in the history and put the text into the app the
 * user is working in.
 *
 * The window is hidden most of the time, so nothing here depends on the page
 * being visible. A recording can start while the previous one is still being
 * transcribed, so the two are tracked apart.
 */
export function createDictationFlow(deps: DictationFlowDeps): DictationFlow {
  const decode = deps.decode ?? ((blob: Blob) => decodeBlobToMono16k(blob));
  const writeClipboard =
    deps.writeClipboard ?? ((text: string) => navigator.clipboard.writeText(text));

  let recorder: DictationRecorder | null = null;
  let starting = false;
  // The recorder opens asynchronously, so a release that arrives meanwhile is
  // remembered and applied as soon as the recording exists.
  let pendingStop: 'stop' | 'cancel' | null = null;
  let transcribing = 0;
  let published: DictationState = 'idle';

  function currentState(): DictationState {
    if (recorder) return 'recording';
    return transcribing > 0 ? 'transcribing' : 'idle';
  }

  function publish() {
    const next = currentState();
    if (next === published) return;
    published = next;
    deps.onStateChange?.(next);
    deps.bridge.reportDictationState?.(next);
  }

  async function insert(text: string) {
    if (typeof deps.bridge.insertText !== 'function') {
      await writeClipboard(text);
      return;
    }

    try {
      const result: InsertTextResult = await deps.bridge.insertText(text);
      if (result.reason === 'accessibility') {
        deps.notify({
          type: 'info',
          title: 'Copied, not pasted',
          description:
            'Allow dotanote in System Settings > Privacy & Security > Accessibility to paste into other apps. While running from the repository, allow Electron.',
        });
      } else if (result.reason === 'failed' && !result.notified) {
        deps.notify({
          type: 'error',
          title: 'Paste failed',
          description: 'The text is in the clipboard. Paste it with Cmd+V.',
        });
      }
    } catch {
      await writeClipboard(text);
    }
  }

  async function transcribe(audio: RecordedAudio): Promise<Outcome | null> {
    if (audio.silent) {
      deps.notify({
        type: 'error',
        title: 'Recording Failed',
        description: 'No clear speech was detected.',
      });
      return null;
    }

    const status = await deps.bridge.getModelStatus();
    if (status.status !== 'ready') {
      throw new Error(modelUnavailableMessage(status));
    }

    const samples = await decode(audio.blob);
    if (samples.length === 0) {
      throw new Error('The recording did not contain any audio samples.');
    }

    const result = await deps.bridge.transcribe(samples);
    // The user cancelled on purpose: no toast, no entry, nothing pasted.
    if (result.cancelled) return null;

    if (!result.text.trim()) {
      deps.notify({
        type: 'error',
        title: 'Recording Failed',
        description: 'No clear speech was detected.',
      });
      return null;
    }

    return { text: result.text, metadata: result.metadata, samples };
  }

  const keepAudio = (id: string, samples: Float32Array) =>
    keepRecordingAudio(deps.bridge, id, samples, deps.onRecordingSaved);

  async function finish(active: DictationRecorder) {
    transcribing += 1;
    publish();

    let outcome: Outcome | null = null;
    try {
      outcome = await transcribe(await active.stop());
    } catch (failure) {
      console.error('Transcription failed:', failure);
      deps.notify({
        type: 'error',
        title: 'Transcription Failed',
        description:
          failureMessage(failure) ||
          'The local model could not transcribe this recording.',
      });
    }

    const entryId = outcome ? deps.addEntry(outcome.text, outcome.metadata) : undefined;
    transcribing -= 1;
    publish();

    if (!outcome) return;
    // The paste does not wait for the disk.
    const saving = typeof entryId === 'string' ? keepAudio(entryId, outcome.samples) : undefined;
    await insert(outcome.text).catch(() => undefined);
    await saving;
  }

  async function stop(discard = false): Promise<void> {
    if (starting) {
      pendingStop = discard ? 'cancel' : 'stop';
      return;
    }

    const active = recorder;
    if (!active) return;
    recorder = null;

    if (discard) {
      active.cancel();
      publish();
      return;
    }

    await finish(active);
  }

  async function start(): Promise<void> {
    if (recorder || starting) return;

    starting = true;
    pendingStop = null;
    const next = deps.createRecorder();

    try {
      await next.start();
    } catch (failure) {
      console.error('Recording failed:', failure);
      starting = false;
      pendingStop = null;
      next.cancel();
      // The shortcut already believes a recording began; tell it otherwise.
      deps.bridge.reportDictationState?.(currentState());
      deps.notify({
        type: 'error',
        title: 'Recording Failed',
        description: 'The microphone could not be accessed. Please grant the permissions.',
      });
      return;
    }

    recorder = next;
    starting = false;
    publish();

    const queued = pendingStop;
    pendingStop = null;
    if (queued !== null) await stop(queued === 'cancel');
  }

  return {
    getState: currentState,
    start,
    stop,
    toggle: () => (recorder ? stop(false) : start()),
    dispose() {
      pendingStop = null;
      const active = recorder;
      recorder = null;
      active?.cancel();
    },
  };
}
