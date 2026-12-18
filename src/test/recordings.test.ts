// @vitest-environment node
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const require = createRequire(import.meta.url);

interface Recordings {
  save(id: unknown, samples: unknown): string;
  path(id: unknown): string;
  remove(id: unknown): boolean;
  removeAll(): number;
  exists(id: unknown): boolean;
  list(): { id: string; durationMs: number }[];
  read(id: unknown): Buffer | null;
}

interface Channels {
  save: string;
  list: string;
  read: string;
  remove: string;
}

interface MainChannels {
  saveRecording: string;
  listRecordings: string;
  readRecording: string;
  removeRecording: string;
}

type Handler = (event: { senderFrame?: { url: string } }, ...args: unknown[]) => unknown;

const recordingsModule = require('../../electron/recordings.cjs') as {
  MAX_SAMPLES: number;
  SAMPLE_RATE: number;
  createRecordings(options: { directory: string }): Recordings;
  registerRecordingHandlers(options: {
    ipcMain: { handle(channel: string, handler: Handler): void };
    recordings: Recordings;
    channels: MainChannels;
    isTrustedUrl(url: string): boolean;
  }): void;
};

const { MAX_SAMPLES, SAMPLE_RATE } = recordingsModule;
const createRecordings = (options: { directory: string }) => recordingsModule.createRecordings(options);
const registerRecordingHandlers = (options: Parameters<typeof recordingsModule.registerRecordingHandlers>[0]) =>
  recordingsModule.registerRecordingHandlers(options);

let scratch: string;
let directory: string;
let recordings: Recordings;

beforeEach(() => {
  scratch = mkdtempSync(join(tmpdir(), 'dotanote-recordings-'));
  directory = join(scratch, 'recordings');
  recordings = createRecordings({ directory });
});

afterEach(() => {
  rmSync(scratch, { recursive: true, force: true });
});

function mode(file: string): number {
  return statSync(file).mode & 0o777;
}

describe('recordings: ids', () => {
  it('accepts the ids of history entries', () => {
    const id = '3f2b8c1e-9d4a-4e7b-8a61-0c5d2f9e7a10';

    expect(recordings.path(id)).toBe(join(directory, `${id}.wav`));
    expect(recordings.path('abc_DEF-123')).toBe(join(directory, 'abc_DEF-123.wav'));
  });

  it.each([
    '',
    '..',
    '../escape',
    'a/b',
    'a\\b',
    'a.b',
    'name.wav',
    '/etc/passwd',
    'a b',
    'café',
    'a\u0000b',
    'x'.repeat(129),
  ])('rejects the id %j everywhere', (id) => {
    expect(() => recordings.path(id)).toThrow(/invalid recording id/i);
    expect(() => recordings.save(id, new Float32Array([0.1]))).toThrow(/invalid recording id/i);
    expect(() => recordings.remove(id)).toThrow(/invalid recording id/i);
    expect(() => recordings.exists(id)).toThrow(/invalid recording id/i);
    expect(() => recordings.read(id)).toThrow(/invalid recording id/i);
    expect(readdirSync(scratch)).not.toContain('escape.wav');
  });

  it.each([null, undefined, 42, {}, ['a']])('rejects the id that is not a string: %j', (id) => {
    expect(() => recordings.path(id)).toThrow(/invalid recording id/i);
  });
});

describe('recordings: save', () => {
  it('writes a 16 kHz mono 16-bit PCM wav with the samples', () => {
    const file = recordings.save('one', new Float32Array([0, 0.5, -0.5, 1, -1, 2]));
    const wav = readFileSync(file);

    expect(file).toBe(join(directory, 'one.wav'));
    expect(wav.toString('ascii', 0, 4)).toBe('RIFF');
    expect(wav.toString('ascii', 8, 12)).toBe('WAVE');
    expect(wav.toString('ascii', 12, 16)).toBe('fmt ');
    expect(wav.readUInt16LE(20)).toBe(1);
    expect(wav.readUInt16LE(22)).toBe(1);
    expect(wav.readUInt32LE(24)).toBe(SAMPLE_RATE);
    expect(wav.readUInt32LE(28)).toBe(SAMPLE_RATE * 2);
    expect(wav.readUInt16LE(34)).toBe(16);
    expect(wav.toString('ascii', 36, 40)).toBe('data');
    expect(wav.readUInt32LE(40)).toBe(12);
    expect(wav.readUInt32LE(4)).toBe(wav.length - 8);
    expect(wav.length).toBe(44 + 12);
    expect([0, 1, 2, 3, 4, 5].map((index) => wav.readInt16LE(44 + index * 2))).toEqual([
      0, 16384, -16384, 32767, -32768, 32767,
    ]);
  });

  it('accepts an ArrayBuffer of float samples', () => {
    const buffer = new Float32Array([0.25, -0.25]).buffer;

    recordings.save('buffer', buffer);

    expect(recordings.exists('buffer')).toBe(true);
    expect(readFileSync(recordings.path('buffer')).length).toBe(44 + 4);
  });

  it('keeps the files private: 0600 in a 0700 folder', () => {
    recordings.save('private', new Float32Array([0.1, 0.2]));

    expect(mode(directory)).toBe(0o700);
    expect(mode(recordings.path('private'))).toBe(0o600);
  });

  it('tightens a folder that already exists with wider permissions', () => {
    mkdirSync(directory, { mode: 0o755 });

    recordings.save('private', new Float32Array([0.1]));

    expect(mode(directory)).toBe(0o700);
  });

  it('replaces the audio of the same id and leaves no temporary file', () => {
    recordings.save('same', new Float32Array([0.1]));
    recordings.save('same', new Float32Array([0.1, 0.2, 0.3]));

    expect(readFileSync(recordings.path('same')).length).toBe(44 + 6);
    expect(readdirSync(directory)).toEqual(['same.wav']);
  });

  it('rejects empty audio, audio over ten minutes and input that is not samples', () => {
    expect(MAX_SAMPLES).toBe(10 * 60 * SAMPLE_RATE);

    expect(() => recordings.save('empty', new Float32Array(0))).toThrow(/empty/i);
    expect(() => recordings.save('long', new Float32Array(MAX_SAMPLES + 1))).toThrow(/10 minutes/);
    expect(() => recordings.save('odd', new ArrayBuffer(7))).toThrow(/samples/i);
    expect(() => recordings.save('text', 'samples')).toThrow(/samples/i);
    expect(() => recordings.save('plain', [0.1, 0.2])).toThrow(/samples/i);
    expect(() => recordings.save('ints', new Int16Array(4))).toThrow(/samples/i);

    expect(recordings.list()).toEqual([]);
    expect(recordings.exists('empty')).toBe(false);
  });

  it('takes exactly ten minutes', () => {
    recordings.save('max', new Float32Array(MAX_SAMPLES));

    expect(statSync(recordings.path('max')).size).toBe(44 + MAX_SAMPLES * 2);
  });

  it('writes silence for samples that are not numbers', () => {
    recordings.save('nan', new Float32Array([NaN, Infinity, 0.5]));
    const wav = readFileSync(recordings.path('nan'));

    expect(wav.readInt16LE(44)).toBe(0);
    expect(wav.readInt16LE(46)).toBe(32767);
    expect(wav.readInt16LE(48)).toBe(16384);
  });
});

describe('recordings: exists, list and read', () => {
  it('knows which audio exists', () => {
    recordings.save('here', new Float32Array([0.1]));

    expect(recordings.exists('here')).toBe(true);
    expect(recordings.exists('gone')).toBe(false);
  });

  it('lists the audio with its duration, and nothing when the folder is missing', () => {
    expect(recordings.list()).toEqual([]);

    recordings.save('half-second', new Float32Array(SAMPLE_RATE / 2));
    recordings.save('two-seconds', new Float32Array(SAMPLE_RATE * 2));
    writeFileSync(join(directory, 'notes.txt'), 'not audio');
    writeFileSync(join(directory, 'a.b.wav'), 'bad id');

    expect(recordings.list().sort((a, b) => a.id.localeCompare(b.id))).toEqual([
      { id: 'half-second', durationMs: 500 },
      { id: 'two-seconds', durationMs: 2000 },
    ]);
  });

  it('reads the file back and returns null for missing audio', () => {
    recordings.save('read', new Float32Array([0.5]));

    expect(recordings.read('read')?.length).toBe(46);
    expect(recordings.read('missing')).toBeNull();
  });

  it('does not follow a link that points outside the folder', () => {
    mkdirSync(directory, { recursive: true });
    const secret = join(scratch, 'secret.txt');
    writeFileSync(secret, 'secret');
    symlinkSync(secret, join(directory, 'link.wav'));

    expect(recordings.read('link')).toBeNull();
    expect(recordings.exists('link')).toBe(false);
    expect(recordings.list()).toEqual([]);
  });
});

describe('recordings: remove', () => {
  it('removes one file and keeps the others', () => {
    recordings.save('keep', new Float32Array([0.1]));
    recordings.save('drop', new Float32Array([0.1]));

    expect(recordings.remove('drop')).toBe(true);

    expect(recordings.exists('drop')).toBe(false);
    expect(recordings.exists('keep')).toBe(true);
  });

  it('is quiet about audio that does not exist', () => {
    expect(recordings.remove('never')).toBe(false);
  });

  it('removes all the audio and counts it, leaving other files alone', () => {
    recordings.save('a', new Float32Array([0.1]));
    recordings.save('b', new Float32Array([0.1]));
    writeFileSync(join(directory, 'keep.txt'), 'mine');

    expect(recordings.removeAll()).toBe(2);

    expect(recordings.list()).toEqual([]);
    expect(readdirSync(directory)).toEqual(['keep.txt']);
    expect(recordings.removeAll()).toBe(0);
  });

  it('removes all with no folder yet', () => {
    expect(recordings.removeAll()).toBe(0);
  });
});

describe('recordings: IPC handlers', () => {
  const channels: Channels = {
    save: 'rec:save',
    list: 'rec:list',
    read: 'rec:read',
    remove: 'rec:remove',
  };
  // The names the main process passes, from its CHANNELS object.
  const mainChannels = {
    saveRecording: channels.save,
    listRecordings: channels.list,
    readRecording: channels.read,
    removeRecording: channels.remove,
  };
  const TRUSTED = 'file:///app/dist/desktop.html';
  const trusted = { senderFrame: { url: TRUSTED } };
  const stranger = { senderFrame: { url: 'https://example.com/' } };
  let handlers: Record<string, Handler>;

  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    handlers = {};
    registerRecordingHandlers({
      ipcMain: { handle: (channel, handler) => void (handlers[channel] = handler) },
      recordings,
      channels: mainChannels,
      isTrustedUrl: (url) => url === TRUSTED,
    });
  });

  it('registers one handler per channel', () => {
    expect(Object.keys(handlers).sort()).toEqual(['rec:list', 'rec:read', 'rec:remove', 'rec:save']);
  });

  it('saves, lists, reads and removes for the app window', async () => {
    const samples = new Float32Array(SAMPLE_RATE).buffer;

    await handlers[channels.save](trusted, { id: 'note-1', samples });
    expect(await handlers[channels.list](trusted)).toEqual([{ id: 'note-1', durationMs: 1000 }]);
    const bytes = (await handlers[channels.read](trusted, 'note-1')) as Uint8Array;
    expect(Buffer.from(bytes).toString('ascii', 0, 4)).toBe('RIFF');
    await handlers[channels.remove](trusted, 'note-1');

    expect(recordings.exists('note-1')).toBe(false);
    expect(await handlers[channels.read](trusted, 'note-1')).toBeNull();
  });

  it.each(['save', 'list', 'read', 'remove'] as const)(
    'refuses %s from a page that is not the app window',
    async (name) => {
      await expect(
        Promise.resolve().then(() => handlers[channels[name]](stranger, 'x'))
      ).rejects.toThrow(/dotanote window/);
      await expect(
        Promise.resolve().then(() => handlers[channels[name]]({}, 'x'))
      ).rejects.toThrow(/dotanote window/);
      expect(recordings.list()).toEqual([]);
    }
  );

  it.each([
    ['no payload', undefined],
    ['a string', 'note'],
    ['no samples', { id: 'ok' }],
    ['no id', { samples: new Float32Array([0.1]).buffer }],
    ['a path as id', { id: '../x', samples: new Float32Array([0.1]).buffer }],
    ['samples that are not a buffer', { id: 'ok', samples: [0.1, 0.2] }],
    ['empty samples', { id: 'ok', samples: new ArrayBuffer(0) }],
    ['a buffer of half a float', { id: 'ok', samples: new ArrayBuffer(6) }],
    ['more than ten minutes', { id: 'ok', samples: new ArrayBuffer((MAX_SAMPLES + 1) * 4) }],
  ])('rejects a save with %s and stores nothing', async (_name, payload) => {
    await expect(
      Promise.resolve().then(() => handlers[channels.save](trusted, payload))
    ).rejects.toThrow();

    expect(recordings.list()).toEqual([]);
    expect(existsSync(directory) ? readdirSync(directory) : []).toEqual([]);
  });

  it('rejects ids that are not safe on read and remove', async () => {
    recordings.save('safe', new Float32Array([0.1]));

    for (const channel of [channels.read, channels.remove]) {
      for (const id of ['../safe', 42, undefined, 'a/b']) {
        await expect(
          Promise.resolve().then(() => handlers[channel](trusted, id))
        ).rejects.toThrow(/invalid recording id/i);
      }
    }

    expect(recordings.exists('safe')).toBe(true);
  });

  it('reports a failure as a plain error and logs it once', async () => {
    const log = vi.mocked(console.error);
    log.mockClear();
    const broken = { ...recordings, list: () => Promise.reject(new Error('disk')) } as unknown as Recordings;
    const local: Record<string, Handler> = {};
    registerRecordingHandlers({
      ipcMain: { handle: (channel, handler) => void (local[channel] = handler) },
      recordings: broken,
      channels: mainChannels,
      isTrustedUrl: () => true,
    });

    await expect(Promise.resolve().then(() => local[channels.list](trusted))).rejects.toThrow('disk');
    expect(log).toHaveBeenCalledTimes(1);
  });
});
