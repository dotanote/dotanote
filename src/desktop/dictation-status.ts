import { formatAccelerator } from '../lib/accelerator';
import { DictationSettingsState, DictationState } from '../types';
import { FooterStatus } from './model-status';

interface DictationStatusInput {
  /** What the model is doing; a problem with it is shown before anything about dictation. */
  footer: FooterStatus;
  state: DictationState;
  /** Null until the main process has answered. */
  settings: DictationSettingsState | null;
  mac?: boolean;
}

/** The footer line: the model, then whether dictation is recording, ready or cannot be started by its key. */
export function dictationStatus({
  footer,
  state,
  settings,
  mac = true,
}: DictationStatusInput): FooterStatus {
  if (footer.tone !== 'ok') return footer;

  if (state === 'recording') return { modelName: footer.modelName, text: 'Recording', tone: 'busy' };
  if (state === 'transcribing') return { modelName: footer.modelName, text: 'Transcribing', tone: 'busy' };
  if (!settings) return footer;

  const key = formatAccelerator(settings.accelerator, mac);
  if (!settings.shortcutActive) {
    return { modelName: footer.modelName, text: `${key} is not active`, tone: 'error' };
  }

  return { ...footer, detail: key };
}
