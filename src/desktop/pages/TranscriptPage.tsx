import { FileAudio } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import { cn } from '../../lib/utils';
import {
  FileTranscriptionState,
  SUPPORTED_FORMATS_LABEL,
  MAX_FILE_SECONDS,
} from '../transcribe-file';
import { Banner, Button, PageTitle } from '../ui';

interface TranscriptPageProps {
  state: FileTranscriptionState;
  /** Why a file cannot be taken now, for example a dictation in progress; null when it can. */
  blockedReason: string | null;
  onFiles: (files: readonly File[]) => void;
  onShowNote: () => void;
  /** A shortcut asked for the file picker; it opens when a file can be taken and `onPickHandled` follows. */
  pickRequested?: boolean;
  onPickHandled?: () => void;
}

function hasFiles(event: DragEvent): boolean {
  return Array.from(event.dataTransfer?.types ?? []).includes('Files');
}

function progressText(state: Extract<FileTranscriptionState, { phase: 'working' }>): string {
  const { progress } = state;
  if (progress.step === 'decoding') return `Reading ${state.fileName}`;
  return progress.parts > 1
    ? `Transcribing part ${progress.part} of ${progress.parts}`
    : 'Transcribing';
}

/** Where an audio file is dropped to become a note, with its audio, like a dictation. */
export function TranscriptPage({
  state,
  blockedReason,
  onFiles,
  onShowNote,
  pickRequested,
  onPickHandled,
}: TranscriptPageProps) {
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const disabled = state.phase === 'working' || blockedReason !== null;
  const latest = useRef({ disabled, onFiles });

  useEffect(() => {
    latest.current = { disabled, onFiles };
  });

  useEffect(() => {
    if (!pickRequested) return;
    if (!disabled) inputRef.current?.click();
    onPickHandled?.();
  }, [pickRequested, disabled, onPickHandled]);

  // A file can be dropped anywhere on the window, so the listeners are the window's.
  // The counter is there because moving over a child fires leave before enter.
  useEffect(() => {
    let depth = 0;

    const enter = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      depth += 1;
      setDragging(true);
    };
    const leave = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      depth = Math.max(0, depth - 1);
      if (depth === 0) setDragging(false);
    };
    const over = (event: DragEvent) => {
      if (hasFiles(event)) event.preventDefault();
    };
    const drop = (event: DragEvent) => {
      event.preventDefault();
      depth = 0;
      setDragging(false);
      const files = Array.from(event.dataTransfer?.files ?? []);
      if (files.length > 0 && !latest.current.disabled) latest.current.onFiles(files);
    };

    window.addEventListener('dragenter', enter);
    window.addEventListener('dragleave', leave);
    window.addEventListener('dragover', over);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragenter', enter);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('dragover', over);
      window.removeEventListener('drop', drop);
    };
  }, []);

  const active = dragging && !disabled;

  return (
    <div className="space-y-4">
      <PageTitle>Transcript</PageTitle>
      <p className="text-sm text-muted">
        Transcribe a recording you already have. The file is transcribed on this computer with the
        local model and becomes a note on Home, with its audio.
      </p>

      {state.phase === 'error' && <Banner tone="error">{state.message}</Banner>}

      {state.phase === 'working' && (
        <div className="space-y-2 rounded-xl border border-line bg-surface px-4 py-3">
          <div className="flex items-center justify-between gap-3 text-sm">
            <span className="text-ink">{progressText(state)}</span>
            <span className="truncate text-xs text-muted">{state.fileName}</span>
          </div>
          <div
            role="progressbar"
            aria-label="Transcription progress"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={
              state.progress.step === 'transcribing'
                ? Math.round(((state.progress.part - 1) / state.progress.parts) * 100)
                : 0
            }
            className="h-1.5 overflow-hidden rounded-full bg-line"
          >
            <div
              className="h-full bg-accent transition-all"
              style={{
                width: `${
                  state.progress.step === 'transcribing'
                    ? Math.max(5, ((state.progress.part - 1) / state.progress.parts) * 100)
                    : 5
                }%`,
              }}
            />
          </div>
        </div>
      )}

      {state.phase === 'done' && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-line bg-surface px-4 py-3 text-sm">
          <span className="min-w-0 truncate text-ink">
            Done. {state.fileName} is now a note on Home.
          </span>
          <Button onClick={onShowNote}>Show note</Button>
        </div>
      )}

      <div
        role="group"
        aria-label="Audio file drop zone"
        className={cn(
          'flex flex-col items-center gap-3 rounded-xl border border-dashed px-4 py-12 text-center text-sm',
          active ? 'border-accent bg-accent-soft text-accent' : 'border-line text-muted',
          disabled && 'opacity-60'
        )}
      >
        <FileAudio size={24} aria-hidden="true" />
        <p className={cn('font-medium', !active && 'text-ink')}>
          {active ? 'Release to transcribe' : 'Drop an audio file here'}
        </p>
        <p className="text-xs">
          {blockedReason ??
            (state.phase === 'working'
              ? 'A file is being transcribed. Dictation keeps working.'
              : `${SUPPORTED_FORMATS_LABEL}, up to ${MAX_FILE_SECONDS / 60} minutes. One file at a time.`)}
        </p>
        <Button disabled={disabled} onClick={() => inputRef.current?.click()}>
          Choose file
        </Button>
        <input
          ref={inputRef}
          type="file"
          accept="audio/*,.mp3,.wav,.m4a,.aac,.ogg,.opus,.flac,.webm"
          aria-label="Audio file"
          hidden
          onChange={(event) => {
            const files = Array.from(event.target.files ?? []);
            event.target.value = '';
            if (files.length > 0) onFiles(files);
          }}
        />
      </div>
    </div>
  );
}
