import { DesktopModelStatus } from '../../types';

/**
 * Copy for the on-device model status.
 *
 * The wording is fixed by the spec, so it lives in one place and is shared by
 * the renderer toast and the transcription errors.
 */
export const MODEL_STILL_LOADING_MESSAGE = 'Model still loading — try again in a few seconds';

/** Shown when no model is installed and none is on its way. */
export const NO_MODEL_MESSAGE = 'No model yet. Download one in Models.';

export type DesktopModelMessageType = 'info' | 'success' | 'warning' | 'error';

/**
 * What the status area shows next to the message.
 *
 * `spinner` is the animated ring, `dot` the static dot of the ready state and
 * `none` means no indicator at all (error states).
 */
export type DesktopModelIndicator = 'spinner' | 'dot' | 'none';

export interface DesktopModelMessage {
  type: DesktopModelMessageType;
  message: string;
  indicator: DesktopModelIndicator;
}

/**
 * Maps a model state to the message shown in the existing status area.
 *
 * `hasCloudKeys` decides the failure wording: with cloud keys the app keeps
 * transcribing in the cloud, without them the local model is the only option.
 */
export function describeDesktopModelStatus(
  status: DesktopModelStatus,
  options: { hasCloudKeys: boolean }
): DesktopModelMessage {
  switch (status.status) {
    case 'not-installed':
      // The model of the app is never in this state, but a model of the
      // catalog can be, and it is not downloading anything yet.
      return { type: 'info', indicator: 'none', message: 'Model not installed' };
    case 'installed':
      // The model is verified on disk but it is not the one in memory, so it
      // is not doing anything yet.
      return { type: 'info', indicator: 'none', message: 'Installed' };
    case 'downloading': {
      // The download happens once, on the first launch, and it has a real
      // percentage; the model load does not.
      const percent = Math.round((status.progress ?? 0) * 100);
      return {
        type: 'info',
        indicator: 'spinner',
        message: `Downloading model… ${percent}%`,
      };
    }
    case 'extracting':
      // The archive is unpacked before the model can be loaded, and that
      // takes a couple of minutes on the Mac Intel. It gets its own copy so
      // it is never read as the model being loaded.
      return { type: 'info', indicator: 'spinner', message: 'Extracting model…' };
    case 'verifying':
      // The files are hashed before the model is loaded, which takes a few
      // seconds. It has its own copy so it is never read as a stuck app.
      return { type: 'info', indicator: 'spinner', message: 'Verifying model…' };
    case 'loading':
      return { type: 'info', indicator: 'spinner', message: 'Loading model…' };
    case 'ready':
      return { type: 'success', indicator: 'dot', message: 'Model ready' };
    case 'error':
      return options.hasCloudKeys
        ? {
            type: 'warning',
            indicator: 'none',
            message: 'Model unavailable — using cloud',
          }
        : { type: 'error', indicator: 'none', message: 'Model unavailable' };
    default:
      return { type: 'info', indicator: 'spinner', message: 'Loading model…' };
  }
}

/**
 * Message shown when the user dictates before the model is usable.
 *
 * The orchestrator falls back to the cloud engines when a key is configured;
 * this message is what the user sees when there is none.
 */
export function modelNotReadyMessage(status: DesktopModelStatus): string {
  return status.status === 'error' ? 'Model unavailable' : MODEL_STILL_LOADING_MESSAGE;
}

interface ModelStatusFollower {
  /** A change was published: it is newer than anything asked before. */
  publish(status: DesktopModelStatus): void;
  /** The status the renderer asked for, if no change came in the meantime. */
  applyCurrent(status: DesktopModelStatus): void;
}

/**
 * Follows the state of the local model.
 *
 * The renderer asks for the state and also listens to the changes: the
 * answer to the question can arrive after a change was published, and an old
 * state must never replace a newer one.
 */
export function createModelStatusFollower(
  apply: (status: DesktopModelStatus) => void
): ModelStatusFollower {
  let changed = false;

  return {
    publish(status: DesktopModelStatus): void {
      changed = true;
      apply(status);
    },
    applyCurrent(status: DesktopModelStatus): void {
      if (!changed) {
        apply(status);
      }
    },
  };
}
