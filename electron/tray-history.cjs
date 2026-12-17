'use strict';

/** How many transcriptions the tray menu offers. */
const RECENT_LIMIT = 5;

/**
 * The last few transcriptions, newest first.
 *
 * They live in memory only: the full history belongs to the window and its
 * storage, and the tray list must not leave dictated text on disk.
 */
function createRecentHistory({ limit = RECENT_LIMIT } = {}) {
  let entries = [];

  return {
    add(text, now = Date.now()) {
      if (typeof text !== 'string' || text.trim() === '') {
        return;
      }

      entries = [{ text, at: now }, ...entries].slice(0, limit);
    },

    list: () => entries.map((entry) => ({ ...entry })),
    clear() {
      entries = [];
    },
  };
}

module.exports = { RECENT_LIMIT, createRecentHistory };
