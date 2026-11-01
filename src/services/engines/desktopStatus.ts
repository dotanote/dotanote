import { DesktopModelStatus } from '../../types';

/**
 * Copy for the on-device model status (spec S13).
 *
 * The wording is fixed by the spec, so it lives in one place and is shared by
 * the renderer toast and the transcription errors.
 */
export const MODEL_STILL_LOADING_MESSAGE = 'Model still loading — try again in a few seconds';

export type DesktopModelMessageType = 'info' | 'success' | 'warning' | 'error';

/**
 * What the status area shows next to the message (S13, L21).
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
    case 'missing':
    case 'downloading': {
      // The download happens once, on the first launch, and it has a real
      // percentage; the model load does not (S13, L21).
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
      // it is never read as the model being loaded (S13, L21).
      return { type: 'info', indicator: 'spinner', message: 'Extracting model…' };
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
