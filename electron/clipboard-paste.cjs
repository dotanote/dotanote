'use strict';

/** The target app reads the clipboard some time after Cmd+V is sent. */
const DEFAULT_RESTORE_DELAY_MS = 600;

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
  return {
    async snapshot() {
      const directory = makeTempDirectory();
      try {
        await run(['snapshot', directory]);
      } catch (error) {
        removeDirectory(directory);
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
      removeDirectory(snapshot.directory);
    },
  };
}

/**
 * Pastes text into the focused app and leaves the clipboard as it was.
 *
 * The old clipboard is saved, the text is written, the paste keystroke is
 * sent and, after the app had time to read it, the old content comes back
 * unless something else wrote to the clipboard in the meantime. When the
 * keystroke fails the text stays in the clipboard so the user can paste it.
 */
async function pasteWithoutClobbering(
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
    await sendPaste();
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
  createElectronPasteboard,
  createNativePasteboard,
  pasteWithoutClobbering,
};
