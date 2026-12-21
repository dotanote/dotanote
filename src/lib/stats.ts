import { TranscriptionResult } from '../services/transcription';

const TYPING_WORDS_PER_MINUTE = 40;
const SPEAKING_WORDS_PER_MINUTE = 150;

interface PeriodStats {
  words: number;
  notes: number;
}

export interface HistoryStats extends PeriodStats {
  timeSavedMinutes: number;
  today: PeriodStats;
  week: PeriodStats;
}

export function countWords(text: string): number {
  return text.split(/\s+/).filter((word) => word.length > 0).length;
}

/** Typing the same words at 40 per minute takes longer than speaking them at 150. */
export function timeSavedMinutes(words: number): number {
  const typing = words / TYPING_WORDS_PER_MINUTE;
  const speaking = words / SPEAKING_WORDS_PER_MINUTE;
  return Math.max(0, Math.round(typing - speaking));
}

export function formatTime(minutes: number): string {
  if (minutes === 0) return '0m';
  if (minutes < 60) return `${minutes}m`;
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

export function formatNumber(value: number): string {
  if (value >= 1000) return `${(value / 1000).toFixed(1)}K`;
  return value.toString();
}

function startOfDay(now: Date): Date {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

/** Monday at 00:00 local time; the week runs Monday to Sunday. */
export function startOfWeek(now: Date): Date {
  const sinceMonday = (now.getDay() + 6) % 7;
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() - sinceMonday);
}

function sum(entries: TranscriptionResult[]): PeriodStats {
  // The dictated text counts. A Magic Format result rewrites those same words.
  return {
    words: entries.reduce((total, entry) => total + countWords(entry.text), 0),
    notes: entries.length,
  };
}

export function computeStats(history: TranscriptionResult[], now: Date = new Date()): HistoryStats {
  const dayStart = startOfDay(now).getTime();
  const weekStart = startOfWeek(now).getTime();
  const total = sum(history);

  return {
    ...total,
    timeSavedMinutes: timeSavedMinutes(total.words),
    today: sum(history.filter((entry) => entry.timestamp >= dayStart)),
    week: sum(history.filter((entry) => entry.timestamp >= weekStart)),
  };
}
