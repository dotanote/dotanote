import { Pause, Play } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import { getDesktopBridge } from '../services/engines/desktopBridge';

interface AudioPlayerProps {
  /** The id of the history entry; it names the audio file. */
  id: string;
  durationMs: number;
}

function formatClock(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

/**
 * Plays the audio of one note.
 *
 * The file is read through the app's IPC on the first play and handed to the
 * audio element as a blob, so no path or custom scheme is ever exposed to the
 * page.
 */
export function AudioPlayer({ id, durationMs }: AudioPlayerProps) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [length, setLength] = useState(durationMs / 1000);

  // A blob is released when the note goes away or the player is replaced.
  useEffect(() => {
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [url]);

  // The element exists only once the blob does, so playback starts after it renders.
  const startWhenReady = useRef(false);
  useEffect(() => {
    if (url && startWhenReady.current) {
      startWhenReady.current = false;
      void audioRef.current?.play().catch(() => setFailed(true));
    }
  }, [url]);

  const toggle = async () => {
    const audio = audioRef.current;
    if (playing && audio) {
      audio.pause();
      return;
    }
    if (url && audio) {
      void audio.play().catch(() => setFailed(true));
      return;
    }
    if (loading) return;

    setLoading(true);
    setFailed(false);
    try {
      const bytes = await getDesktopBridge()?.readRecording?.(id);
      if (!bytes) {
        setFailed(true);
        return;
      }
      startWhenReady.current = true;
      setUrl(URL.createObjectURL(new Blob([bytes], { type: 'audio/wav' })));
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  };

  const percent = length > 0 ? Math.min(100, Math.round((elapsed / length) * 100)) : 0;

  return (
    <div role="group" aria-label="Audio" className="mt-3 flex items-center gap-2.5 text-xs text-muted">
      <button
        type="button"
        aria-label={playing ? 'Pause audio' : 'Play audio'}
        disabled={loading}
        onClick={() => void toggle()}
        className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-line text-ink hover:bg-canvas disabled:opacity-50"
      >
        {playing ? <Pause size={12} /> : <Play size={12} />}
      </button>
      <div
        role="progressbar"
        aria-label="Audio progress"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        className="h-0.5 min-w-0 flex-1 overflow-hidden rounded-full bg-line"
      >
        <div className="h-full bg-accent" style={{ width: `${percent}%` }} />
      </div>
      <span className="shrink-0 tabular-nums">
        {formatClock(elapsed)} / {formatClock(length)}
      </span>
      {failed && <span className="shrink-0 text-danger">Audio not available</span>}
      {url && (
        <audio
          ref={audioRef}
          src={url}
          preload="auto"
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onLoadedMetadata={(event) => {
            const { duration } = event.currentTarget;
            if (Number.isFinite(duration) && duration > 0) setLength(duration);
          }}
          onTimeUpdate={(event) => setElapsed(event.currentTarget.currentTime)}
          onEnded={() => {
            setPlaying(false);
            setElapsed(0);
          }}
        />
      )}
    </div>
  );
}
