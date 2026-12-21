import { describe, expect, it } from 'vitest';

import {
  computeStats,
  countWords,
  formatNumber,
  formatTime,
  startOfWeek,
  timeSavedMinutes,
} from '../lib/stats';
import { TranscriptionResult } from '../services/transcription';

function note(text: string, at: Date, extra: Partial<TranscriptionResult> = {}): TranscriptionResult {
  return { id: `${at.getTime()}-${text.length}`, text, timestamp: at.getTime(), ...extra };
}

function words(count: number): string {
  return Array.from({ length: count }, () => 'word').join(' ');
}

// Wednesday 2026-12-16, mid-afternoon, local time.
const NOW = new Date(2026, 11, 16, 15, 30);

describe('countWords', () => {
  it('counts words split by any whitespace', () => {
    expect(countWords('one two  three\nfour\tfive')).toBe(5);
  });

  it('ignores leading and trailing whitespace', () => {
    expect(countWords('  hello world  ')).toBe(2);
  });

  it('counts nothing in an empty or blank text', () => {
    expect(countWords('')).toBe(0);
    expect(countWords('   \n ')).toBe(0);
  });
});

describe('timeSavedMinutes', () => {
  it('is typing at 40 words per minute minus speaking at 150, rounded', () => {
    // 600 / 40 = 15 minutes typing, 600 / 150 = 4 speaking.
    expect(timeSavedMinutes(600)).toBe(11);
    expect(timeSavedMinutes(1000)).toBe(18);
  });

  it('is zero without words', () => {
    expect(timeSavedMinutes(0)).toBe(0);
  });

  it('rounds to the nearest minute', () => {
    // 27 words save 0.495 minutes, 28 save 0.513.
    expect(timeSavedMinutes(27)).toBe(0);
    expect(timeSavedMinutes(28)).toBe(1);
  });
});

describe('formatTime', () => {
  it('shows zero as 0m', () => {
    expect(formatTime(0)).toBe('0m');
  });

  it('shows minutes below an hour', () => {
    expect(formatTime(12)).toBe('12m');
    expect(formatTime(59)).toBe('59m');
  });

  it('switches to hours and minutes at 60', () => {
    expect(formatTime(60)).toBe('1h 0m');
    expect(formatTime(65)).toBe('1h 5m');
    expect(formatTime(125)).toBe('2h 5m');
  });
});

describe('formatNumber', () => {
  it('keeps numbers below 1000 whole', () => {
    expect(formatNumber(0)).toBe('0');
    expect(formatNumber(999)).toBe('999');
  });

  it('abbreviates from 1000 with one decimal', () => {
    expect(formatNumber(1000)).toBe('1.0K');
    expect(formatNumber(1234)).toBe('1.2K');
    expect(formatNumber(12500)).toBe('12.5K');
  });
});

describe('startOfWeek', () => {
  it('is the Monday at 00:00 local time of the calendar week', () => {
    const start = startOfWeek(NOW);

    expect(start.getDay()).toBe(1);
    expect([start.getFullYear(), start.getMonth(), start.getDate()]).toEqual([2026, 11, 14]);
    expect([start.getHours(), start.getMinutes(), start.getSeconds()]).toEqual([0, 0, 0]);
  });

  it('is the same day when it is already Monday', () => {
    const start = startOfWeek(new Date(2026, 11, 14, 9, 0));

    expect([start.getMonth(), start.getDate()]).toEqual([11, 14]);
  });

  it('puts Sunday at the end of the week, not the start of the next one', () => {
    const start = startOfWeek(new Date(2026, 11, 20, 23, 59));

    expect([start.getMonth(), start.getDate()]).toEqual([11, 14]);
  });
});

describe('computeStats', () => {
  it('is all zeros for an empty history', () => {
    expect(computeStats([], NOW)).toEqual({
      words: 0,
      timeSavedMinutes: 0,
      notes: 0,
      today: { words: 0, notes: 0 },
      week: { words: 0, notes: 0 },
    });
  });

  it('counts the words of the dictated text and the number of notes', () => {
    const stats = computeStats([note(words(600), NOW), note(words(400), NOW)], NOW);

    expect(stats.words).toBe(1000);
    expect(stats.notes).toBe(2);
    expect(stats.timeSavedMinutes).toBe(18);
  });

  it('does not count the words of a Magic Format result again', () => {
    const formatted = note('one two three', NOW, { enhancedText: 'One, two, three. Done.' });

    expect(computeStats([formatted], NOW).words).toBe(3);
  });

  it('counts today and leaves yesterday out of it', () => {
    const stats = computeStats(
      [
        note(words(5), new Date(2026, 11, 16, 0, 0)),
        note(words(7), new Date(2026, 11, 16, 23, 59)),
        note(words(11), new Date(2026, 11, 15, 23, 59)),
      ],
      NOW
    );

    expect(stats.today).toEqual({ words: 12, notes: 2 });
    expect(stats.week).toEqual({ words: 23, notes: 3 });
    expect(stats.words).toBe(23);
  });

  it('starts the week on Monday at 00:00 local time', () => {
    const stats = computeStats(
      [
        note(words(3), new Date(2026, 11, 14, 0, 0)),
        note(words(100), new Date(2026, 11, 13, 23, 59)),
      ],
      NOW
    );

    expect(stats.week).toEqual({ words: 3, notes: 1 });
    expect(stats.today).toEqual({ words: 0, notes: 0 });
    expect(stats.words).toBe(103);
    expect(stats.notes).toBe(2);
  });

  it('on a Sunday still counts the notes since the Monday before', () => {
    const sunday = new Date(2026, 11, 20, 12, 0);
    const stats = computeStats([note(words(4), new Date(2026, 11, 14, 8, 0))], sunday);

    expect(stats.week).toEqual({ words: 4, notes: 1 });
  });

  it('keeps the totals when no note is from this week', () => {
    const stats = computeStats([note(words(10), new Date(2026, 10, 1))], NOW);

    expect(stats.week).toEqual({ words: 0, notes: 0 });
    expect(stats.notes).toBe(1);
    expect(stats.words).toBe(10);
  });

  it('uses the current time when none is given', () => {
    const stats = computeStats([note(words(2), new Date())]);

    expect(stats.today.notes).toBe(1);
  });
});
