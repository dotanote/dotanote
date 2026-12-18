import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const { registerRecordingHandlers } = require('../../electron/recordings.cjs') as {
  registerRecordingHandlers: (deps: {
    ipcMain: { handle: (channel: unknown, listener: unknown) => void };
    recordings: Record<string, unknown>;
    channels: Record<string, unknown>;
    isTrustedUrl: (url: string) => boolean;
  }) => void;
};

function fakeIpcMain() {
  const channels: unknown[] = [];
  return {
    channels,
    handle(channel: unknown) {
      if (typeof channel !== 'string' || channels.includes(channel)) {
        throw new Error(`Attempted to register a second handler for '${String(channel)}'`);
      }
      channels.push(channel);
    },
  };
}

const MAIN_CHANNELS = {
  saveRecording: 'dotanote:save-recording',
  listRecordings: 'dotanote:list-recordings',
  readRecording: 'dotanote:read-recording',
  removeRecording: 'dotanote:remove-recording',
};

describe('recording IPC channels', () => {
  it('registers the four channels with the names the main process defines', () => {
    const ipcMain = fakeIpcMain();
    registerRecordingHandlers({ ipcMain, recordings: {}, channels: MAIN_CHANNELS, isTrustedUrl: () => true });
    expect(ipcMain.channels).toEqual(Object.values(MAIN_CHANNELS));
  });

  it('refuses a missing channel name with a clear error instead of registering undefined', () => {
    const ipcMain = fakeIpcMain();
    expect(() =>
      registerRecordingHandlers({ ipcMain, recordings: {}, channels: {}, isTrustedUrl: () => true })
    ).toThrow(/channel/i);
    expect(ipcMain.channels).toEqual([]);
  });

  it('is given the main process CHANNELS object, whose names match the preload', () => {
    const main = readFileSync(resolve(process.cwd(), 'electron/main.cjs'), 'utf8');
    const preload = readFileSync(resolve(process.cwd(), 'electron/preload.cjs'), 'utf8');
    for (const [key, value] of Object.entries(MAIN_CHANNELS)) {
      expect(main).toContain(`${key}: '${value}'`);
      expect(preload).toContain(`${key}: '${value}'`);
    }
  });
});
