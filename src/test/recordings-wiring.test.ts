import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { CONTENT_SECURITY_POLICY } from '../../vite.csp';

const electron = join(__dirname, '..', '..', 'electron');
const main = readFileSync(join(electron, 'main.cjs'), 'utf8');
const preload = readFileSync(join(electron, 'preload.cjs'), 'utf8');

const CHANNEL_NAMES = {
  saveRecording: 'dotanote:save-recording',
  listRecordings: 'dotanote:list-recordings',
  readRecording: 'dotanote:read-recording',
  removeRecording: 'dotanote:remove-recording',
};

describe('recordings in the main process', () => {
  it('keeps the audio in a recordings folder inside userData', () => {
    expect(main).toMatch(
      /createRecordings\(\{\s*directory: path\.join\(app\.getPath\('userData'\), 'recordings'\)/
    );
  });

  it('declares the four channels the preload repeats', () => {
    for (const [key, channel] of Object.entries(CHANNEL_NAMES)) {
      expect(main).toContain(`${key}: '${channel}'`);
      expect(preload).toContain(`${key}: '${channel}'`);
    }
  });

  it('registers the handlers for the app window only', () => {
    expect(main).toMatch(/registerRecordingHandlers\(\{[^}]*isTrustedUrl/s);
  });

  it('deletes every recording whenever the history is cleared, from the window or the menu bar', () => {
    const control = main.slice(main.indexOf('const historyControl = createHistoryControl'));
    const onCleared = control.slice(control.indexOf('onCleared'), control.indexOf('});'));

    expect(onCleared).toContain('recordings.removeAll()');
    expect(onCleared).toContain('refreshTray');
  });

  it('serves no audio through a custom protocol or a file URL', () => {
    expect(main).not.toMatch(/protocol\.(handle|registerFileProtocol|registerSchemesAsPrivileged)/);
  });
});

describe('recordings in the preload', () => {
  it('copies the samples before sending them and sends the id with them', () => {
    const start = preload.indexOf('saveRecording(');
    const body = preload.slice(start, preload.indexOf('\n  },', start));

    expect(body).toContain('new Float32Array(samples.length)');
    expect(body).toContain('copy.set(samples)');
    expect(body).toMatch(/invoke\(CHANNELS\.saveRecording, \{ id, samples: copy\.buffer \}\)/);
  });

  it('exposes list, read and remove, and no way to remove everything', () => {
    expect(preload).toMatch(/listRecordings\(\) \{\s*return ipcRenderer\.invoke\(CHANNELS\.listRecordings\)/);
    expect(preload).toMatch(/readRecording\(id\) \{\s*return ipcRenderer\.invoke\(CHANNELS\.readRecording, id\)/);
    expect(preload).toMatch(/removeRecording\(id\) \{\s*return ipcRenderer\.invoke\(CHANNELS\.removeRecording, id\)/);
    expect(preload).not.toMatch(/removeAllRecordings/);
  });
});

describe('playing the audio', () => {
  it('needs no new source in the content security policy: the player uses a blob URL', () => {
    const media = CONTENT_SECURITY_POLICY.split(';')
      .map((part) => part.trim())
      .find((part) => part.startsWith('media-src '));

    expect(media).toBe("media-src 'self' blob:");
  });
});
