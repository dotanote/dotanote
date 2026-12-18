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
  add: (text: string, metadata?: ModelMetadata) => void;
  remove: (id: string) => void;
  pin: (id: string) => void;
  /** Applies a change to one entry, for example the result of a Magic Format. */
  patch: (id: string, change: Partial<TranscriptionResult>) => void;
  /** Empties the history here and in the menu bar. */
  clearAll: () => void;
}

/**
 * The transcripts the window keeps in localStorage, under the same key as the
 * web app, so the entries written before the new window are still there.
 *
 * The menu bar keeps its own short list, so the window tells it how many
 * entries exist and drops its own when the menu bar clears them.
 */
export function useTranscriptHistory(): TranscriptHistory {
  const [entries, setEntries] = useState<TranscriptionResult[]>(loadHistory);

  useEffect(() => {
    saveHistory(entries);
  }, [entries]);

  useEffect(() => {
    getDesktopBridge()?.reportHistoryCount?.(entries.length);
  }, [entries.length]);

  useEffect(() => {
    return getDesktopBridge()?.onHistoryCleared?.(() => setEntries(clearHistory()));
  }, []);

  const add = useCallback((text: string, metadata?: ModelMetadata) => {
    setEntries((previous) => addHistoryEntry(previous, text, metadata));
  }, []);

  const remove = useCallback((id: string) => {
    setEntries((previous) => deleteHistoryEntry(previous, id));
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
    void getDesktopBridge()?.clearHistory?.();
  }, []);

  return { entries, add, remove, pin, patch, clearAll };
}
