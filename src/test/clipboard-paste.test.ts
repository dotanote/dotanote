import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { describe, it, expect, vi, afterEach } from 'vitest';

const require = createRequire(import.meta.url);

interface Snapshot {
  formats?: { format: string; data: Buffer }[];
  directory?: string;
}

interface Pasteboard {
  snapshot(): Snapshot | Promise<Snapshot>;
  writeText(text: string): unknown;
  restore(snapshot: Snapshot, marker: unknown): boolean | Promise<boolean>;
  dispose(snapshot: Snapshot): void;
  disposeAll?(): void;
}

interface ClipboardModule {
  DEFAULT_RESTORE_DELAY_MS: number;
  createElectronPasteboard(deps: { clipboard: FakeClipboard; nativeImage: FakeNativeImage }): Pasteboard;
  createNativePasteboard(deps: {
    run: (args: string[], input?: string) => Promise<string>;
    makeTempDirectory: () => string;
    removeDirectory: (directory: string) => void;
  }): Pasteboard;
  pasteWithoutClobbering(
    text: string,
    deps: {
      pasteboard: Pasteboard;
      sendPaste: () => Promise<unknown>;
      wait?: (ms: number) => Promise<void>;
      restoreDelayMs?: number;
    }
  ): Promise<{ restored: boolean }>;
  SNAPSHOT_PREFIX: string;
  sweepStaleSnapshots(options: { root: string; maxAgeMs?: number; now?: number }): string[];
}

const clipboardPaste = require('../../electron/clipboard-paste.cjs') as ClipboardModule;

/** A clipboard that behaves like Electron's: every write replaces everything. */
class FakeClipboard {
  contents = new Map<string, Buffer>();
  writes: string[] = [];

  availableFormats = vi.fn(() => [...this.contents.keys()]);
  readBuffer = vi.fn((format: string) => {
    const data = this.contents.get(format);
    if (!data) throw new Error(`no ${format}`);
    return data;
  });
  readText = vi.fn(() => this.contents.get('text/plain')?.toString('utf8') ?? '');
  clear = vi.fn(() => {
    this.contents = new Map();
    this.writes.push('clear');
  });
  writeText = vi.fn((text: string) => {
    this.contents = new Map([['text/plain', Buffer.from(text)]]);
    this.writes.push('writeText');
  });
  write = vi.fn((content: { text?: string; html?: string; rtf?: string; image?: { png: Buffer } }) => {
    this.contents = new Map();
    if (content.text !== undefined) this.contents.set('text/plain', Buffer.from(content.text));
    if (content.html !== undefined) this.contents.set('text/html', Buffer.from(content.html));
    if (content.rtf !== undefined) this.contents.set('text/rtf', Buffer.from(content.rtf));
    if (content.image) this.contents.set('image/png', content.image.png);
    this.writes.push('write');
  });
  writeBuffer = vi.fn((format: string, data: Buffer) => {
    this.contents = new Map([[format, data]]);
    this.writes.push(`writeBuffer:${format}`);
  });
}

interface FakeNativeImage {
  createFromBuffer(data: Buffer): { png: Buffer };
}

const nativeImage: FakeNativeImage = { createFromBuffer: (data) => ({ png: data }) };

function electronPasteboard(clipboard: FakeClipboard) {
  return clipboardPaste.createElectronPasteboard({ clipboard, nativeImage });
}

describe('the Electron pasteboard', () => {
  it('snapshots every readable format', () => {
    const clipboard = new FakeClipboard();
    clipboard.contents.set('text/plain', Buffer.from('old'));
    clipboard.contents.set('text/html', Buffer.from('<b>old</b>'));
    clipboard.contents.set('application/x-private', Buffer.from([1, 2, 3]));
    clipboard.readBuffer.mockImplementation((format: string) => {
      if (format === 'application/x-private') throw new Error('unreadable');
      return clipboard.contents.get(format) as Buffer;
    });

    const snapshot = electronPasteboard(clipboard).snapshot() as Snapshot;

    expect(snapshot.formats?.map((entry) => entry.format)).toEqual(['text/plain', 'text/html']);
  });

  it('restores text, HTML, RTF and image together when the clipboard still holds our text', () => {
    const clipboard = new FakeClipboard();
    clipboard.contents.set('text/plain', Buffer.from('old'));
    clipboard.contents.set('text/html', Buffer.from('<b>old</b>'));
    clipboard.contents.set('text/rtf', Buffer.from('{\\rtf old}'));
    clipboard.contents.set('image/png', Buffer.from([9, 9]));
    const pasteboard = electronPasteboard(clipboard);

    const snapshot = pasteboard.snapshot() as Snapshot;
    const marker = pasteboard.writeText('dictated');
    const restored = pasteboard.restore(snapshot, marker);

    expect(restored).toBe(true);
    expect(clipboard.writes).toEqual(['writeText', 'write']);
    expect([...clipboard.contents.keys()].sort()).toEqual(
      ['image/png', 'text/html', 'text/plain', 'text/rtf'].sort()
    );
    expect(clipboard.contents.get('text/plain')?.toString()).toBe('old');
    expect(clipboard.contents.get('text/html')?.toString()).toBe('<b>old</b>');
    expect(clipboard.contents.get('image/png')).toEqual(Buffer.from([9, 9]));
  });

  it('leaves the clipboard alone when something else was copied meanwhile', () => {
    const clipboard = new FakeClipboard();
    clipboard.contents.set('text/plain', Buffer.from('old'));
    const pasteboard = electronPasteboard(clipboard);

    const snapshot = pasteboard.snapshot() as Snapshot;
    const marker = pasteboard.writeText('dictated');
    clipboard.contents = new Map([['text/plain', Buffer.from('copied by the user')]]);
    clipboard.writes.length = 0;

    expect(pasteboard.restore(snapshot, marker)).toBe(false);
    expect(clipboard.writes).toEqual([]);
    expect(clipboard.contents.get('text/plain')?.toString()).toBe('copied by the user');
  });

  it('clears our text when the clipboard was empty before', () => {
    const clipboard = new FakeClipboard();
    const pasteboard = electronPasteboard(clipboard);

    const snapshot = pasteboard.snapshot() as Snapshot;
    const marker = pasteboard.writeText('dictated');

    expect(pasteboard.restore(snapshot, marker)).toBe(true);
    expect(clipboard.contents.size).toBe(0);
  });

  it('brings back a clipboard that held only a format Electron cannot combine', () => {
    const clipboard = new FakeClipboard();
    clipboard.contents.set('public.file-url', Buffer.from('file:///tmp/a'));
    const pasteboard = electronPasteboard(clipboard);

    const snapshot = pasteboard.snapshot() as Snapshot;
    const marker = pasteboard.writeText('dictated');
    pasteboard.restore(snapshot, marker);

    expect(clipboard.writeBuffer).toHaveBeenCalledWith('public.file-url', Buffer.from('file:///tmp/a'));
    expect(clipboard.contents.get('public.file-url')?.toString()).toBe('file:///tmp/a');
  });
});

function fakePasteboard(overrides: Partial<Pasteboard> = {}) {
  const calls: string[] = [];
  const pasteboard: Pasteboard = {
    snapshot: vi.fn(() => {
      calls.push('snapshot');
      return { directory: '/snap' };
    }),
    writeText: vi.fn((text: string) => {
      calls.push(`write:${text}`);
      return 7;
    }),
    restore: vi.fn(() => {
      calls.push('restore');
      return true;
    }),
    dispose: vi.fn(() => {
      calls.push('dispose');
    }),
    ...overrides,
  };
  return { pasteboard, calls };
}

describe('pasting without clobbering the clipboard', () => {
  it('snapshots, writes, pastes, waits and restores, in that order', async () => {
    const { pasteboard, calls } = fakePasteboard();
    const sendPaste = vi.fn(async () => {
      calls.push('paste');
    });
    const wait = vi.fn(async (ms: number) => {
      calls.push(`wait:${ms}`);
    });

    const result = await clipboardPaste.pasteWithoutClobbering('hello', {
      pasteboard,
      sendPaste,
      wait,
      restoreDelayMs: 250,
    });

    expect(result).toEqual({ restored: true });
    expect(calls).toEqual(['snapshot', 'write:hello', 'paste', 'wait:250', 'restore', 'dispose']);
    expect(pasteboard.restore).toHaveBeenCalledWith({ directory: '/snap' }, 7);
  });

  it('waits long enough for a slow app by default', async () => {
    const { pasteboard } = fakePasteboard();
    const wait = vi.fn(async () => undefined);

    await clipboardPaste.pasteWithoutClobbering('hi', {
      pasteboard,
      sendPaste: async () => undefined,
      wait,
    });

    expect(wait).toHaveBeenCalledWith(clipboardPaste.DEFAULT_RESTORE_DELAY_MS);
    expect(clipboardPaste.DEFAULT_RESTORE_DELAY_MS).toBeGreaterThanOrEqual(300);
  });

  it('reports that nothing was restored when someone else wrote to the clipboard', async () => {
    const { pasteboard } = fakePasteboard({ restore: vi.fn(() => false) });

    const result = await clipboardPaste.pasteWithoutClobbering('hi', {
      pasteboard,
      sendPaste: async () => undefined,
      wait: async () => undefined,
    });

    expect(result).toEqual({ restored: false });
    expect(pasteboard.dispose).toHaveBeenCalledTimes(1);
  });

  it('keeps our text in the clipboard and rethrows when the keystroke fails', async () => {
    const { pasteboard, calls } = fakePasteboard();

    await expect(
      clipboardPaste.pasteWithoutClobbering('hi', {
        pasteboard,
        sendPaste: () => Promise.reject(new Error('no accessibility')),
        wait: async () => undefined,
      })
    ).rejects.toThrow('no accessibility');

    expect(pasteboard.restore).not.toHaveBeenCalled();
    expect(calls).toEqual(['snapshot', 'write:hi', 'dispose']);
  });

  it('still pastes when the snapshot cannot be taken, without a restore', async () => {
    const { pasteboard } = fakePasteboard({
      snapshot: vi.fn(() => Promise.reject(new Error('helper missing'))),
    });
    const sendPaste = vi.fn(async () => undefined);

    const result = await clipboardPaste.pasteWithoutClobbering('hi', {
      pasteboard,
      sendPaste,
      wait: async () => undefined,
    });

    expect(sendPaste).toHaveBeenCalledTimes(1);
    expect(result).toEqual({ restored: false });
    expect(pasteboard.restore).not.toHaveBeenCalled();
  });

  it('reports no restore, and cleans up, when the restore itself fails', async () => {
    const { pasteboard } = fakePasteboard({
      restore: vi.fn(() => Promise.reject(new Error('boom'))),
    });

    const result = await clipboardPaste.pasteWithoutClobbering('hi', {
      pasteboard,
      sendPaste: async () => undefined,
      wait: async () => undefined,
    });

    expect(result).toEqual({ restored: false });
    expect(pasteboard.dispose).toHaveBeenCalledTimes(1);
  });
});

describe('pasting with a keystroke that reports why it failed', () => {
  it('restores the clipboard when the keystroke reports it pasted', async () => {
    const { pasteboard } = fakePasteboard();

    const result = await clipboardPaste.pasteWithoutClobbering('hi', {
      pasteboard,
      sendPaste: async () => ({ pasted: true }),
      wait: async () => undefined,
    });

    expect(result).toEqual({ restored: true });
  });

  it('keeps the dictated text in the clipboard and rejects with the reason when the paste failed', async () => {
    const { pasteboard, calls } = fakePasteboard();
    const wait = vi.fn(async () => undefined);

    const failure = clipboardPaste.pasteWithoutClobbering('hi', {
      pasteboard,
      sendPaste: async () => ({ pasted: false, reason: 'no-accessibility' }),
      wait,
    });

    await expect(failure).rejects.toMatchObject({ reason: 'no-accessibility' });
    expect(pasteboard.restore).not.toHaveBeenCalled();
    expect(wait).not.toHaveBeenCalled();
    expect(calls).toEqual(['snapshot', 'write:hi', 'dispose']);
  });

  it('serves the next paste after a reported failure', async () => {
    const { pasteboard } = fakePasteboard();
    const failing = clipboardPaste.pasteWithoutClobbering('a', {
      pasteboard,
      sendPaste: async () => ({ pasted: false, reason: 'timeout' }),
      wait: async () => undefined,
    });
    const next = clipboardPaste.pasteWithoutClobbering('b', {
      pasteboard,
      sendPaste: async () => ({ pasted: true }),
      wait: async () => undefined,
    });

    await expect(failing).rejects.toMatchObject({ reason: 'timeout' });
    await expect(next).resolves.toEqual({ restored: true });
  });
});

describe('the native pasteboard', () => {
  function native(outputs: Record<string, string> = {}) {
    const run = vi.fn(async (args: string[]) => outputs[args[0]] ?? '');
    const removeDirectory = vi.fn();
    const pasteboard = clipboardPaste.createNativePasteboard({
      run,
      makeTempDirectory: () => '/tmp/snap-1',
      removeDirectory,
    });
    return { pasteboard, run, removeDirectory };
  }

  it('snapshots into a temporary folder and removes it on dispose', async () => {
    const { pasteboard, run, removeDirectory } = native();

    const snapshot = await pasteboard.snapshot();
    pasteboard.dispose(snapshot);

    expect(run).toHaveBeenCalledWith(['snapshot', '/tmp/snap-1']);
    expect(removeDirectory).toHaveBeenCalledWith('/tmp/snap-1');
  });

  it('removes the folder when the snapshot fails', async () => {
    const { pasteboard, run, removeDirectory } = native();
    run.mockRejectedValueOnce(new Error('helper failed'));

    await expect(pasteboard.snapshot()).rejects.toThrow('helper failed');
    expect(removeDirectory).toHaveBeenCalledWith('/tmp/snap-1');
  });

  it('writes the text through stdin and returns the change count', async () => {
    const { pasteboard, run } = native({ 'write-text': '42\n' });

    expect(await pasteboard.writeText('hola')).toBe(42);
    expect(run).toHaveBeenCalledWith(['write-text'], 'hola');
  });

  it('refuses a helper answer that is not a change count', async () => {
    const { pasteboard } = native({ 'write-text': 'oops' });
    await expect(pasteboard.writeText('hola')).rejects.toThrow(/change count/);
  });

  it('restores with the change count of our write, and reports whether it did', async () => {
    const restored = native({ restore: 'restored\n' });
    expect(await restored.pasteboard.restore({ directory: '/tmp/snap-1' }, 42)).toBe(true);
    expect(restored.run).toHaveBeenCalledWith(['restore', '/tmp/snap-1', '42']);

    const skipped = native({ restore: 'skipped\n' });
    expect(await skipped.pasteboard.restore({ directory: '/tmp/snap-1' }, 42)).toBe(false);
  });
});

describe('snapshot folders that outlive a paste', () => {
  const scratch: string[] = [];

  function scratchRoot() {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dotanote-test-'));
    scratch.push(root);
    return root;
  }

  afterEach(() => {
    for (const root of scratch.splice(0)) fs.rmSync(root, { recursive: true, force: true });
  });

  it('removes the folder of a paste that never finished when everything is disposed', async () => {
    const root = scratchRoot();
    const pasteboard = clipboardPaste.createNativePasteboard({
      run: async () => '5',
      makeTempDirectory: () => fs.mkdtempSync(path.join(root, clipboardPaste.SNAPSHOT_PREFIX)),
      removeDirectory: (directory) => fs.rmSync(directory, { recursive: true, force: true }),
    });

    void clipboardPaste.pasteWithoutClobbering('hello', {
      pasteboard,
      sendPaste: async () => undefined,
      wait: () => new Promise<void>(() => undefined),
    });
    await vi.waitFor(() => expect(fs.readdirSync(root)).toHaveLength(1));

    pasteboard.disposeAll?.();

    expect(fs.readdirSync(root)).toEqual([]);
  });

  it('removes only old folders with our prefix on the startup sweep', () => {
    const root = scratchRoot();
    const hourAgo = new Date(Date.now() - 60 * 60 * 1000);
    const made = (name: string, old: boolean) => {
      const directory = path.join(root, name);
      fs.mkdirSync(directory);
      if (old) fs.utimesSync(directory, hourAgo, hourAgo);
    };
    made(`${clipboardPaste.SNAPSHOT_PREFIX}old`, true);
    made(`${clipboardPaste.SNAPSHOT_PREFIX}fresh`, false);
    made('someone-elses-old', true);
    fs.writeFileSync(path.join(root, `${clipboardPaste.SNAPSHOT_PREFIX}file`), 'x');
    fs.utimesSync(path.join(root, `${clipboardPaste.SNAPSHOT_PREFIX}file`), hourAgo, hourAgo);

    const removed = clipboardPaste.sweepStaleSnapshots({ root, maxAgeMs: 5 * 60 * 1000 });

    expect(removed).toEqual([`${clipboardPaste.SNAPSHOT_PREFIX}old`]);
    expect(fs.readdirSync(root).sort()).toEqual(
      [`${clipboardPaste.SNAPSHOT_PREFIX}file`, `${clipboardPaste.SNAPSHOT_PREFIX}fresh`, 'someone-elses-old'].sort()
    );
  });

  it('does not touch anything when the root cannot be listed', () => {
    expect(
      clipboardPaste.sweepStaleSnapshots({ root: path.join(os.tmpdir(), 'dotanote-missing-root') })
    ).toEqual([]);
  });
});

describe('two pastes close together', () => {
  it('restores the original clipboard, not the first dictated text', async () => {
    const clipboard = new FakeClipboard();
    clipboard.contents.set('text/plain', Buffer.from('original'));
    const pasteboard = electronPasteboard(clipboard);

    const releases: (() => void)[] = [];
    const wait = () => new Promise<void>((resolve) => releases.push(resolve));
    const sendPaste = vi.fn(async () => undefined);

    const first = clipboardPaste.pasteWithoutClobbering('first', { pasteboard, sendPaste, wait });
    await vi.waitFor(() => expect(releases).toHaveLength(1));
    const second = clipboardPaste.pasteWithoutClobbering('second', { pasteboard, sendPaste, wait });
    await new Promise((resolve) => setTimeout(resolve, 10));

    while (releases.length > 0) releases.shift()?.();
    await vi.waitFor(() => expect(sendPaste).toHaveBeenCalledTimes(2));
    while (releases.length > 0) releases.shift()?.();
    await Promise.all([first, second]);

    expect(clipboard.contents.get('text/plain')?.toString()).toBe('original');
  });

  it('keeps going after a paste fails', async () => {
    const { pasteboard } = fakePasteboard();
    const failing = clipboardPaste.pasteWithoutClobbering('a', {
      pasteboard,
      sendPaste: () => Promise.reject(new Error('no accessibility')),
      wait: async () => undefined,
    });
    const next = clipboardPaste.pasteWithoutClobbering('b', {
      pasteboard,
      sendPaste: async () => undefined,
      wait: async () => undefined,
    });

    await expect(failing).rejects.toThrow('no accessibility');
    await expect(next).resolves.toEqual({ restored: true });
  });
});
