import { Loader2, Mic, Square } from 'lucide-react';

import { cn } from '../lib/utils';
import { DictationState } from '../types';

interface RecordButtonProps {
  state: DictationState;
  /** Keeps the button from starting a recording; a recording in progress can always be stopped. */
  disabled?: boolean;
  onToggle: () => void;
}

/** Starts and stops a dictation from the window, the way the shortcut does. */
export function RecordButton({ state, disabled = false, onToggle }: RecordButtonProps) {
  const recording = state === 'recording';
  const transcribing = state === 'transcribing';
  const label = recording ? 'Stop recording' : transcribing ? 'Transcribing' : 'Start recording';
  const text = transcribing ? 'Transcribing…' : label;
  const Icon = recording ? Square : transcribing ? Loader2 : Mic;

  return (
    <button
      type="button"
      aria-label={label}
      disabled={transcribing || (disabled && !recording)}
      onClick={onToggle}
      className={cn(
        'flex items-center gap-2 rounded-full border px-4 py-2 text-sm font-medium shadow-lg transition-colors',
        'disabled:cursor-not-allowed disabled:opacity-60',
        recording
          ? 'border-danger bg-danger text-white'
          : 'border-line bg-sidebar text-ink enabled:hover:bg-canvas'
      )}
    >
      <Icon
        size={15}
        aria-hidden="true"
        className={cn(transcribing && 'animate-spin', recording && 'fill-current')}
      />
      {text}
    </button>
  );
}
