import { createRequire } from 'node:module';
import { describe, it, expect } from 'vitest';

const require = createRequire(import.meta.url);

interface Recent {
  add(text: unknown, now?: number): void;
  list(): { text: string; at: number }[];
  clear(): void;
}

const trayHistory = require('../../electron/tray-history.cjs') as {
  RECENT_LIMIT: number;
  createRecentHistory(options?: { limit?: number }): Recent;
};

describe('the recent transcriptions of the tray', () => {
  it('keeps five entries', () => {
    expect(trayHistory.RECENT_LIMIT).toBe(5);
  });

  it('lists the newest first and drops the oldest beyond five', () => {
    const recent = trayHistory.createRecentHistory();

    for (let index = 1; index <= 7; index += 1) recent.add(`text ${index}`, index);

    expect(recent.list().map((entry) => entry.text)).toEqual([
      'text 7',
      'text 6',
      'text 5',
      'text 4',
      'text 3',
    ]);
  });

  it('records the time of each entry', () => {
    const recent = trayHistory.createRecentHistory();
    recent.add('hola', 1234);
    expect(recent.list()).toEqual([{ text: 'hola', at: 1234 }]);
  });

  it.each([[''], ['  \n'], [null], [undefined], [12]])('ignores %j', (value) => {
    const recent = trayHistory.createRecentHistory();
    recent.add(value);
    expect(recent.list()).toEqual([]);
  });

  it('returns copies, so the menu cannot change the history', () => {
    const recent = trayHistory.createRecentHistory();
    recent.add('hola', 1);
    recent.list()[0].text = 'changed';
    expect(recent.list()[0].text).toBe('hola');
  });

  it('can be cleared and honours another limit', () => {
    const recent = trayHistory.createRecentHistory({ limit: 2 });
    recent.add('a', 1);
    recent.add('b', 2);
    recent.add('c', 3);
    expect(recent.list().map((entry) => entry.text)).toEqual(['c', 'b']);

    recent.clear();
    expect(recent.list()).toEqual([]);
  });
});
