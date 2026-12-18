import { useCallback, useEffect, useState } from 'react';

import {
  addHistoryEntry,
  clearHistory,
  deleteHistoryEntry,
  loadHistory,
  saveHistory,
  togglePin,
} from '../lib/history';
import { getDesktopBridge } from '../services/engines/desktopBridge';
import { TranscriptionResult } from '../services/transcription';
import { ModelMetadata } from '../types';

export interface TranscriptHistory {
  entries: TranscriptionResult[];
  /** Adds an entry on top and returns its id, which names its audio file. */
  add: (text: string, metadata?: ModelMetadata) => string;
  remove: (id: string) => void;
  pin: (id: string) => void;
  /** Applies a change to one entry, for example the result of a Magic Format. */
  patch: (id: string, change: Partial<TranscriptionResult>) => void;
  /** Empties the history here and in the menu bar. */
  clearAll: () => void;
  /** The length in milliseconds of the audio of each entry that has some, by entry id. */
  audio: Record<string, number>;
  /** Asks the main process again which entries have audio. */
  refreshAudio: () => void;
}

/**
 * The transcripts the window keeps in localStorage, under the same key as the
 * web app, so the entries written before the new window are still there.
 *
 * The menu bar keeps its own short list, so the window tells it how many
 * entries exist and drops its own when the menu bar clears them. The audio of
 * an entry is a file the main process keeps; it is deleted with the entry.
 */
export function useTranscriptHistory(): TranscriptHistory {
  const [entries, setEntries] = useState<TranscriptionResult[]>(loadHistory);
  const [audio, setAudio] = useState<Record<string, number>>({});

  const refreshAudio = useCallback(() => {
    const bridge = getDesktopBridge();
    if (typeof bridge?.listRecordings !== 'function') return;

    bridge
      .listRecordings()
      .then((recordings) => {
        setAudio(Object.fromEntries(recordings.map((item) => [item.id, item.durationMs])));
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    saveHistory(entries);
  }, [entries]);

  useEffect(() => {
    getDesktopBridge()?.reportHistoryCount?.(entries.length);
  }, [entries.length]);

  useEffect(() => {
    refreshAudio();
  }, [refreshAudio]);

  useEffect(() => {
    return getDesktopBridge()?.onHistoryCleared?.(() => {
      setEntries(clearHistory());
      setAudio({});
    });
  }, []);

  const add = useCallback((text: string, metadata?: ModelMetadata) => {
    const id = crypto.randomUUID();
    setEntries((previous) => addHistoryEntry(previous, text, metadata, id));
    return id;
  }, []);

  const remove = useCallback((id: string) => {
    setEntries((previous) => deleteHistoryEntry(previous, id));
    setAudio((previous) => Object.fromEntries(Object.entries(previous).filter(([key]) => key !== id)));
    // Not inside the state update, which React may run twice.
    void getDesktopBridge()
      ?.removeRecording?.(id)
      .catch(() => undefined);
  }, []);

  const pin = useCallback((id: string) => {
    setEntries((previous) => togglePin(previous, id));
  }, []);

  const patch = useCallback((id: string, change: Partial<TranscriptionResult>) => {
    setEntries((previous) =>
      previous.map((entry) => (entry.id === id ? { ...entry, ...change } : entry))
    );
  }, []);

  const clearAll = useCallback(() => {
    setEntries(clearHistory());
    setAudio({});
    // The main process deletes every recording when it clears the history.
    void getDesktopBridge()?.clearHistory?.();
  }, []);

  return { entries, add, remove, pin, patch, clearAll, audio, refreshAudio };
}
