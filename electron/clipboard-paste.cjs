'use strict';

const fs = require('node:fs');
const path = require('node:path');

/** The target app reads the clipboard some time after Cmd+V is sent. */
const DEFAULT_RESTORE_DELAY_MS = 600;

/** Prefix of every snapshot folder, so a leftover one can be recognized. */
const SNAPSHOT_PREFIX = 'dotanote-pasteboard-';

/** Far longer than any paste, so a folder this old belongs to a dead process. */
const STALE_SNAPSHOT_AGE_MS = 5 * 60 * 1000;

const TEXT_FORMAT = 'text/plain';
const HTML_FORMAT = 'text/html';
const RTF_FORMAT = 'text/rtf';
const IMAGE_FORMAT = 'image/png';

function delay(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

/**
 * The clipboard through Electron's API.
 *
 * Electron writes several formats at once only for text, HTML, RTF and an
 * image, so a clipboard that holds anything else (files copied in Finder,
 * the private formats of a design tool) cannot be put back whole. The native
 * pasteboard driver covers those; this one is the fallback when the helper
 * is not built.
 */
function createElectronPasteboard({ clipboard, nativeImage }) {
  return {
    snapshot() {
      const formats = [];
      for (const format of clipboard.availableFormats()) {
        try {
          formats.push({ format, data: clipboard.readBuffer(format) });
        } catch {
          // A format that cannot be read cannot be restored either.
        }
      }

      return { formats };
    },

    writeText(text) {
      clipboard.writeText(text);
      return text;
    },

    /** Only restores when the clipboard still holds the text we put there. */
    restore(snapshot, ownText) {
      if (clipboard.readText() !== ownText) {
        return false;
      }

      const byFormat = new Map(snapshot.formats.map((entry) => [entry.format, entry.data]));
      if (byFormat.size === 0) {
        clipboard.clear();
        return true;
      }

      const content = {};
      if (byFormat.has(TEXT_FORMAT)) content.text = byFormat.get(TEXT_FORMAT).toString('utf8');
      if (byFormat.has(HTML_FORMAT)) content.html = byFormat.get(HTML_FORMAT).toString('utf8');
      if (byFormat.has(RTF_FORMAT)) content.rtf = byFormat.get(RTF_FORMAT).toString('utf8');
      if (byFormat.has(IMAGE_FORMAT)) {
        content.image = nativeImage.createFromBuffer(byFormat.get(IMAGE_FORMAT));
      }

      if (Object.keys(content).length > 0) {
        clipboard.write(content);
        return true;
      }

      // Only formats Electron cannot combine: each write replaces the last,
      // so the first one is what comes back.
      const [first] = snapshot.formats;
      clipboard.writeBuffer(first.format, first.data);
      return true;
    },

    dispose() {},
    disposeAll() {},
  };
}

/**
 * The clipboard through NSPasteboard, using the native helper.
 *
 * It keeps every item and every type, and its change counter tells whether
 * anyone wrote to the clipboard after we did, which is the only safe moment
 * to put the old content back.
 */
function createNativePasteboard({ run, makeTempDirectory, removeDirectory }) {
  // The snapshot holds whatever the user had copied, so a folder must not
  // outlive the app even when it quits in the middle of a paste.
  const live = new Set();

  function discard(directory) {
    live.delete(directory);
    removeDirectory(directory);
  }

  return {
    async snapshot() {
      const directory = makeTempDirectory();
      live.add(directory);
      try {
        await run(['snapshot', directory]);
      } catch (error) {
        discard(directory);
        throw error;
      }

      return { directory };
    },

    async writeText(text) {
      const output = await run(['write-text'], text);
      const changeCount = Number.parseInt(output.trim(), 10);
      if (!Number.isInteger(changeCount)) {
        throw new Error('The pasteboard helper did not report a change count.');
      }

      return changeCount;
    },

    async restore(snapshot, ownChangeCount) {
      const output = await run(['restore', snapshot.directory, String(ownChangeCount)]);
      return output.trim() === 'restored';
    },

    dispose(snapshot) {
      discard(snapshot.directory);
    },

    disposeAll() {
      for (const directory of [...live]) {
        try {
          discard(directory);
        } catch {
          // Quitting must go on; the startup sweep catches what is left.
        }
      }
    },
  };
}

/**
 * Removes snapshot folders left by an app that crashed or was killed during a
 * paste. Only directories with our prefix that nobody touched for a while.
 */
function sweepStaleSnapshots({
  root,
  maxAgeMs = STALE_SNAPSHOT_AGE_MS,
  now = Date.now(),
  fileSystem = fs,
}) {
  let names;
  try {
    names = fileSystem.readdirSync(root);
  } catch {
    return [];
  }

  const removed = [];
  for (const name of names) {
    if (!name.startsWith(SNAPSHOT_PREFIX)) continue;

    const target = path.join(root, name);
    try {
      const stats = fileSystem.lstatSync(target);
      if (!stats.isDirectory() || now - stats.mtimeMs < maxAgeMs) continue;
      if (typeof process.getuid === 'function' && stats.uid !== process.getuid()) continue;

      fileSystem.rmSync(target, { recursive: true, force: true });
      removed.push(name);
    } catch {
      // Whatever cannot be inspected or removed is not ours to worry about.
    }
  }

  return removed;
}

/**
 * Pastes text into the focused app and leaves the clipboard as it was.
 *
 * The old clipboard is saved, the text is written, the paste keystroke is
 * sent and, after the app had time to read it, the old content comes back
 * unless something else wrote to the clipboard in the meantime. When the
 * keystroke fails, by throwing or by answering `{ pasted: false, reason }`,
 * the text stays in the clipboard so the user can paste it, and the paste
 * rejects (with the reason, when there is one).
 */
function pasteWithoutClobbering(text, deps) {
  // A second paste inside the restore window would snapshot the first
  // dictated text as if it were the user's clipboard.
  const previous = queues.get(deps.pasteboard) ?? Promise.resolve();
  const result = previous.then(() => pasteOnce(text, deps));
  queues.set(
    deps.pasteboard,
    result.then(
      () => undefined,
      () => undefined
    )
  );
  return result;
}

const queues = new WeakMap();

async function pasteOnce(
  text,
  { pasteboard, sendPaste, wait = delay, restoreDelayMs = DEFAULT_RESTORE_DELAY_MS }
) {
  let snapshot = null;
  try {
    snapshot = await pasteboard.snapshot();
  } catch {
    // Without a snapshot the paste still works; only the restore is lost.
  }

  let marker;
  try {
    marker = await pasteboard.writeText(text);
    const outcome = await sendPaste();
    // A keystroke that reports instead of throwing says why it did not land.
    if (outcome?.pasted === false) {
      throw Object.assign(new Error(`The paste did not reach the app: ${outcome.reason}.`), {
        reason: outcome.reason,
      });
    }
  } catch (error) {
    if (snapshot) pasteboard.dispose(snapshot);
    throw error;
  }

  if (snapshot === null) {
    return { restored: false };
  }

  try {
    await wait(restoreDelayMs);
    return { restored: await pasteboard.restore(snapshot, marker) };
  } catch {
    return { restored: false };
  } finally {
    pasteboard.dispose(snapshot);
  }
}

module.exports = {
  DEFAULT_RESTORE_DELAY_MS,
  SNAPSHOT_PREFIX,
  createElectronPasteboard,
  createNativePasteboard,
  pasteWithoutClobbering,
  sweepStaleSnapshots,
};
