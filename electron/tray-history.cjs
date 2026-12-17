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
 *
 * A clear made from the menu bar while the window cannot hear it (not loaded
 * yet, or reloading) is held and delivered when the window next reports its
 * count, because that report is the proof its listener exists. A window that
 * started the clear is never told to clear again: it may have saved a new
 * transcription in the meantime and the echo would wipe it.
 */
function createHistoryControl({ recent, confirm, notifyWindow, onCleared }) {
  let storedCount = 0;
  let windowReady = false;
  let pendingClear = false;
  let asking = false;

  function count() {
    return Math.max(storedCount, recent.list().length);
  }

  function clear({ fromWindow = false } = {}) {
    recent.clear();
    storedCount = 0;

    if (fromWindow) {
      pendingClear = false;
    } else if (windowReady) {
      notifyWindow();
    } else {
      pendingClear = true;
    }

    onCleared();
  }

  return {
    count,
    clear,

    windowUnloaded() {
      windowReady = false;
    },

    setStoredCount(value) {
      if (!Number.isInteger(value) || value < 0) {
        return;
      }

      windowReady = true;
      if (pendingClear) {
        pendingClear = false;
        if (value > 0) {
          notifyWindow();
        }
        return;
      }

      storedCount = value;
    },

    async confirmAndClear() {
      const total = count();
      if (asking || total === 0) {
        return false;
      }

      asking = true;
      try {
        if (!(await confirm(total))) {
          return false;
        }
      } finally {
        asking = false;
      }

      clear();
      return true;
    },
  };
}

/**
 * The window a confirmation can be attached to, or null.
 *
 * Closing the window only hides it, and a macOS sheet on a hidden window may
 * never appear, which would make the menu item do nothing.
 */
function dialogParent(window) {
  return window && !window.isDestroyed() && window.isVisible() ? window : null;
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

module.exports = {
  RECENT_LIMIT,
  createClearConfirm,
  createHistoryControl,
  createRecentHistory,
  dialogParent,
};
