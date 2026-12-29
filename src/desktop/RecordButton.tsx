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
  const Icon = recording ? Square : transcribing ? Loader2 : Mic;

  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={transcribing || (disabled && !recording)}
      onClick={onToggle}
      className={cn(
        'flex h-6 w-6 items-center justify-center rounded-full disabled:cursor-not-allowed disabled:opacity-50',
        recording ? 'bg-danger text-white' : 'text-muted hover:bg-canvas hover:text-ink'
      )}
    >
      <Icon size={13} aria-hidden="true" className={cn(transcribing && 'animate-spin')} />
    </button>
  );
}
