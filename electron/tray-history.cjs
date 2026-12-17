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

/**
 * Clearing the whole history from either side.
 *
 * The full history lives in the window, so the menu bar only knows its size
 * because the window reports it; without that the item would stay disabled
 * after a restart, when the in-memory list is empty but the window is not.
 */
function createHistoryControl({ recent, confirm, onCleared }) {
  let storedCount = 0;

  function count() {
    return Math.max(storedCount, recent.list().length);
  }

  function clear() {
    recent.clear();
    storedCount = 0;
    onCleared();
  }

  return {
    count,
    clear,

    setStoredCount(value) {
      if (Number.isInteger(value) && value >= 0) {
        storedCount = value;
      }
    },

    async confirmAndClear() {
      const total = count();
      if (total === 0 || !(await confirm(total))) {
        return false;
      }

      clear();
      return true;
    },
  };
}

/** The native "are you sure" box; Cancel is the default so a stray Enter keeps the history. */
function createClearConfirm({ dialog, getWindow }) {
  return async (count) => {
    const noun = count === 1 ? 'the 1 transcription' : `all ${count} transcriptions`;
    const options = {
      type: 'warning',
      buttons: ['Delete', 'Cancel'],
      defaultId: 1,
      cancelId: 1,
      message: 'Delete all history?',
      detail: `This deletes ${noun}, pinned ones included. It cannot be undone.`,
    };

    const parent = getWindow();
    const { response } = parent
      ? await dialog.showMessageBox(parent, options)
      : await dialog.showMessageBox(options);
    return response === 0;
  };
}

module.exports = { RECENT_LIMIT, createClearConfirm, createHistoryControl, createRecentHistory };
