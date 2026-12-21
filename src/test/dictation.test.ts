import { createRequire } from 'node:module';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it, expect, vi } from 'vitest';

const require = createRequire(import.meta.url);

interface DictationSettings {
  accelerator: string;
  pasteIntoFocusedApp: boolean;
  shortcutMode: 'auto' | 'hold' | 'toggle';
}

interface ShortcutResult {
  ok: boolean;
  error?: string;
}

interface InsertTextResult {
  copied: boolean;
  pasted: boolean;
  reason?: string;
  notified?: boolean;
}

interface InsertTextDeps {
  clipboard: { writeText(text: string): void };
  platform: string;
  pasteEnabled: boolean;
  isAppFocused: () => boolean;
  isAccessibilityTrusted: () => boolean;
  sendPasteKeystroke: () => Promise<void>;
  pasteText?: (text: string) => Promise<{ restored: boolean }>;
  notify?: (notice: { type: string; title: string; description: string }) => void;
  accessibilityAppName?: () => string;
}

interface GlobalShortcutLike {
  register(accelerator: string, callback: () => void): boolean;
  unregister(accelerator: string): void;
}

interface FnMonitorLike {
  start: () => Promise<{ ok: true } | { ok: false; reason: 'missing' | 'accessibility' | 'failed' }>;
  stop: () => void;
  isRunning: () => boolean;
}

interface ControllerStartResult {
  ok: boolean;
  error?: string;
  reason?: string;
  fallback?: string | null;
}

interface DictationController {
  apply(accelerator: string): Promise<ShortcutResult & { reason?: string }>;
  start(accelerator: string): Promise<ControllerStartResult>;
  handleFnExit(reason: string): void;
  isActive(accelerator: string): boolean;
  isNativeKey(accelerator: string): boolean;
  dispose(): void;
}

interface DictationModule {
  DEFAULT_ACCELERATOR: string;
  FN_ACCELERATOR: string;
  RIGHT_ALT_ACCELERATOR: string;
  defaultAccelerator(platform: string): string;
  defaultSettings(platform: string): DictationSettings;
  isValidAccelerator(value: unknown, platform?: string): boolean;
  parseSettingsPatch(
    patch: unknown,
    platform?: string
  ): { ok: true; patch: Partial<DictationSettings> } | { ok: false; error: string };
  resolveSettingsPath(userDataPath: string): string;
  readDictationSettings(userDataPath: string, platform?: string): DictationSettings;
  writeDictationSettings(userDataPath: string, settings: DictationSettings): string;
  createDictationShortcut(options: { globalShortcut: GlobalShortcutLike; onTrigger: () => void }): {
    apply(accelerator: string): ShortcutResult;
    current(): string | null;
    dispose(): void;
  };
  createDictationController(options: {
    shortcut: ReturnType<DictationModule['createDictationShortcut']>;
    fnMonitor: FnMonitorLike;
    onFnLost: (info: { reason: string; fallback: string | null }) => void;
    nativeAccelerator?: string;
  }): DictationController;
  insertText(text: unknown, deps: InsertTextDeps): Promise<InsertTextResult>;
}

const dictation = require('../../electron/dictation.cjs') as DictationModule;

function withScratch(run: (scratch: string) => void): void {
  const scratch = mkdtempSync(join(tmpdir(), 'dotanote-dictation-'));
  try {
    run(scratch);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

function writeRawSettings(scratch: string, raw: string): void {
  mkdirSync(join(scratch, 'settings'), { recursive: true });
  writeFileSync(join(scratch, 'settings', 'dictation.json'), raw);
}

const DEFAULTS: DictationSettings = {
  accelerator: 'CommandOrControl+Shift+Space',
  pasteIntoFocusedApp: true,
  shortcutMode: 'auto',
};

describe('dictation settings', () => {
  it('uses the documented defaults when nothing was saved', () => {
    withScratch((scratch) => {
      expect(dictation.DEFAULT_ACCELERATOR).toBe('CommandOrControl+Shift+Space');
      expect(dictation.readDictationSettings(scratch, 'linux')).toEqual(DEFAULTS);
    });
  });

  it('defaults to Fn on macOS, right Alt on Windows and the combo elsewhere', () => {
    expect(dictation.FN_ACCELERATOR).toBe('Fn');
    expect(dictation.RIGHT_ALT_ACCELERATOR).toBe('RightAlt');
    expect(dictation.defaultAccelerator('darwin')).toBe('Fn');
    expect(dictation.defaultAccelerator('win32')).toBe('RightAlt');
    expect(dictation.defaultAccelerator('linux')).toBe('CommandOrControl+Shift+Space');
    expect(dictation.defaultAccelerator('freebsd')).toBe('CommandOrControl+Shift+Space');
    expect(dictation.defaultSettings('darwin')).toEqual({
      accelerator: 'Fn',
      pasteIntoFocusedApp: true,
      shortcutMode: 'auto',
    });
    expect(dictation.defaultSettings('win32')).toEqual({ ...DEFAULTS, accelerator: 'RightAlt' });
    expect(dictation.defaultSettings('linux')).toEqual(DEFAULTS);
  });

  it('starts with right Alt on Windows when nothing was saved, and keeps a saved combo', () => {
    withScratch((scratch) => {
      expect(dictation.readDictationSettings(scratch, 'win32').accelerator).toBe('RightAlt');
      writeRawSettings(scratch, JSON.stringify({ accelerator: 'Alt+Shift+D' }));
      expect(dictation.readDictationSettings(scratch, 'win32').accelerator).toBe('Alt+Shift+D');
      writeRawSettings(scratch, JSON.stringify({ accelerator: 'RightAlt' }));
      expect(dictation.readDictationSettings(scratch, 'win32').accelerator).toBe('RightAlt');
    });
  });

  it('starts with Fn on macOS when nothing was saved', () => {
    withScratch((scratch) => {
      expect(dictation.readDictationSettings(scratch, 'darwin')).toEqual({
        accelerator: 'Fn',
        pasteIntoFocusedApp: true,
        shortcutMode: 'auto',
      });
    });
  });

  it('keeps a saved combo on macOS instead of replacing it with Fn', () => {
    withScratch((scratch) => {
      dictation.writeDictationSettings(scratch, {
        accelerator: 'Alt+Shift+D',
        pasteIntoFocusedApp: true,
        shortcutMode: 'hold',
      });

      expect(dictation.readDictationSettings(scratch, 'darwin').accelerator).toBe('Alt+Shift+D');
    });
  });

  it('remembers Fn as a saved choice on any platform', () => {
    withScratch((scratch) => {
      dictation.writeDictationSettings(scratch, {
        accelerator: 'Fn',
        pasteIntoFocusedApp: false,
        shortcutMode: 'hold',
      });

      expect(dictation.readDictationSettings(scratch, 'linux')).toEqual({
        accelerator: 'Fn',
        pasteIntoFocusedApp: false,
        shortcutMode: 'hold',
      });
    });
  });

  it('replaces an invalid saved accelerator with the platform default', () => {
    withScratch((scratch) => {
      writeRawSettings(scratch, JSON.stringify({ accelerator: 'fn' }));

      expect(dictation.readDictationSettings(scratch, 'darwin').accelerator).toBe('Fn');
      expect(dictation.readDictationSettings(scratch, 'linux').accelerator).toBe(
        'CommandOrControl+Shift+Space'
      );
    });
  });

  it('remembers what the user chose', () => {
    withScratch((scratch) => {
      const chosen = {
        accelerator: 'Alt+Shift+D',
        pasteIntoFocusedApp: false,
        shortcutMode: 'toggle' as const,
      };
      const filePath = dictation.writeDictationSettings(scratch, chosen);

      expect(filePath).toBe(join(scratch, 'settings', 'dictation.json'));
      expect(JSON.parse(readFileSync(filePath, 'utf8'))).toEqual(chosen);
      expect(dictation.readDictationSettings(scratch, 'linux')).toEqual(chosen);
    });
  });

  it('falls back to the defaults when the file is broken', () => {
    withScratch((scratch) => {
      writeRawSettings(scratch, 'not json');

      expect(dictation.readDictationSettings(scratch, 'linux')).toEqual(DEFAULTS);
    });
  });

  it('falls back to the defaults when the file is not an object', () => {
    withScratch((scratch) => {
      writeRawSettings(scratch, '[1, 2]');

      expect(dictation.readDictationSettings(scratch, 'linux')).toEqual(DEFAULTS);
    });
  });

  it('falls back per field: an invalid accelerator keeps the saved paste choice', () => {
    withScratch((scratch) => {
      writeRawSettings(
        scratch,
        JSON.stringify({ accelerator: 'Space', pasteIntoFocusedApp: false })
      );

      expect(dictation.readDictationSettings(scratch, 'linux')).toEqual({
        accelerator: DEFAULTS.accelerator,
        pasteIntoFocusedApp: false,
        shortcutMode: 'auto',
      });
    });
  });

  it('falls back per field: a non-boolean paste choice keeps the saved accelerator', () => {
    withScratch((scratch) => {
      writeRawSettings(
        scratch,
        JSON.stringify({ accelerator: 'Alt+F5', pasteIntoFocusedApp: 'yes' })
      );

      expect(dictation.readDictationSettings(scratch, 'linux')).toEqual({
        accelerator: 'Alt+F5',
        pasteIntoFocusedApp: true,
        shortcutMode: 'auto',
      });
    });
  });
});

describe('the accelerator validator', () => {
  it.each(['CommandOrControl+Shift+Space', 'Alt+F5', 'Control+Alt+1', 'Command+Shift+A', 'Fn'])(
    'accepts %s',
    (accelerator) => {
      expect(dictation.isValidAccelerator(accelerator)).toBe(true);
    }
  );

  it('accepts right Alt only on Windows, where a helper reports it', () => {
    expect(dictation.isValidAccelerator('RightAlt', 'win32')).toBe(true);
    expect(dictation.isValidAccelerator('RightAlt', 'darwin')).toBe(false);
    expect(dictation.isValidAccelerator('RightAlt', 'linux')).toBe(false);
  });

  it('replaces a saved right Alt with the platform default outside Windows', () => {
    withScratch((scratch) => {
      writeRawSettings(scratch, JSON.stringify({ accelerator: 'RightAlt' }));

      expect(dictation.readDictationSettings(scratch, 'darwin').accelerator).toBe('Fn');
      expect(dictation.readDictationSettings(scratch, 'linux').accelerator).toBe(
        'CommandOrControl+Shift+Space'
      );
    });
  });

  it.each([
    ['a single key without a modifier', 'Space'],
    ['an empty string', ''],
    ['characters outside letters, digits and plus', 'Alt+Shift+;'],
    ['spaces', 'Alt + A'],
    ['Fn in lowercase', 'fn'],
    ['Fn in uppercase', 'FN'],
    ['right Alt in lowercase', 'rightalt'],
    ['right Alt with a modifier', 'Control+RightAlt'],
    ['a string longer than 64 characters', `Alt+${'A'.repeat(61)}`],
  ])('rejects %s', (_label, accelerator) => {
    expect(dictation.isValidAccelerator(accelerator)).toBe(false);
  });

  it.each([[42], [null], [undefined], [{}]])('rejects the non-string %j', (value) => {
    expect(dictation.isValidAccelerator(value)).toBe(false);
  });

  it('accepts a string of exactly 64 characters', () => {
    expect(dictation.isValidAccelerator(`Alt+${'A'.repeat(60)}`)).toBe(true);
  });
});

describe('a settings patch', () => {
  it('keeps only the known, valid fields', () => {
    expect(
      dictation.parseSettingsPatch({ accelerator: 'Alt+D', pasteIntoFocusedApp: false, extra: 1 })
    ).toEqual({ ok: true, patch: { accelerator: 'Alt+D', pasteIntoFocusedApp: false } });
    expect(dictation.parseSettingsPatch({ pasteIntoFocusedApp: true })).toEqual({
      ok: true,
      patch: { pasteIntoFocusedApp: true },
    });
    expect(dictation.parseSettingsPatch({})).toEqual({ ok: true, patch: {} });
  });

  it('accepts Fn as the accelerator', () => {
    expect(dictation.parseSettingsPatch({ accelerator: 'Fn' })).toEqual({
      ok: true,
      patch: { accelerator: 'Fn' },
    });
  });

  it('accepts right Alt only on Windows', () => {
    expect(dictation.parseSettingsPatch({ accelerator: 'RightAlt' }, 'win32')).toEqual({
      ok: true,
      patch: { accelerator: 'RightAlt' },
    });
    expect(dictation.parseSettingsPatch({ accelerator: 'RightAlt' }, 'darwin').ok).toBe(false);
    expect(dictation.parseSettingsPatch({ accelerator: 'RightAlt' }, 'linux').ok).toBe(false);
  });

  it('rejects an invalid accelerator with a message', () => {
    expect(dictation.parseSettingsPatch({ accelerator: 'Space' })).toEqual({
      ok: false,
      error: 'Space is not a valid shortcut. Use at least one modifier and one key.',
    });
  });

  it('rejects a non-string accelerator and a non-boolean paste choice', () => {
    expect(dictation.parseSettingsPatch({ accelerator: 5 }).ok).toBe(false);
    expect(dictation.parseSettingsPatch({ pasteIntoFocusedApp: 'yes' })).toEqual({
      ok: false,
      error: 'The paste setting must be true or false.',
    });
  });

  it.each([[null], ['Alt+D'], [[]], [undefined]])('rejects the non-object %j', (patch) => {
    expect(dictation.parseSettingsPatch(patch)).toEqual({
      ok: false,
      error: 'The dictation settings update is not valid.',
    });
  });
});

function createFakeGlobalShortcut(failing: string[] = [], throwing: string[] = []) {
  const registered = new Map<string, () => void>();
  const globalShortcut = {
    register: vi.fn((accelerator: string, callback: () => void) => {
      if (throwing.includes(accelerator)) {
        throw new Error('invalid accelerator');
      }
      if (failing.includes(accelerator)) {
        return false;
      }
      registered.set(accelerator, callback);
      return true;
    }),
    unregister: vi.fn((accelerator: string) => {
      registered.delete(accelerator);
    }),
  };

  return { globalShortcut, registered };
}

describe('the dictation shortcut', () => {
  it('registers the accelerator and triggers the callback', () => {
    const { globalShortcut, registered } = createFakeGlobalShortcut();
    const onTrigger = vi.fn();
    const shortcut = dictation.createDictationShortcut({ globalShortcut, onTrigger });

    expect(shortcut.current()).toBeNull();
    expect(shortcut.apply('Alt+D')).toEqual({ ok: true });
    expect(shortcut.current()).toBe('Alt+D');

    registered.get('Alt+D')?.();
    expect(onTrigger).toHaveBeenCalledTimes(1);
  });

  it('treats the same accelerator again as a no-op', () => {
    const { globalShortcut } = createFakeGlobalShortcut();
    const shortcut = dictation.createDictationShortcut({ globalShortcut, onTrigger: vi.fn() });
    shortcut.apply('Alt+D');

    expect(shortcut.apply('Alt+D')).toEqual({ ok: true });
    expect(globalShortcut.register).toHaveBeenCalledTimes(1);
    expect(globalShortcut.unregister).not.toHaveBeenCalled();
    expect(shortcut.current()).toBe('Alt+D');
  });

  it('registers the new accelerator before it releases the previous one', () => {
    const { globalShortcut, registered } = createFakeGlobalShortcut();
    const shortcut = dictation.createDictationShortcut({ globalShortcut, onTrigger: vi.fn() });
    shortcut.apply('Alt+D');

    expect(shortcut.apply('Alt+E')).toEqual({ ok: true });

    expect(globalShortcut.unregister).toHaveBeenCalledTimes(1);
    expect(globalShortcut.unregister).toHaveBeenCalledWith('Alt+D');
    expect(globalShortcut.register.mock.invocationCallOrder[1]).toBeLessThan(
      globalShortcut.unregister.mock.invocationCallOrder[0]
    );
    expect([...registered.keys()]).toEqual(['Alt+E']);
    expect(shortcut.current()).toBe('Alt+E');
  });

  it('keeps the previous shortcut when the new one cannot be registered', () => {
    const { globalShortcut, registered } = createFakeGlobalShortcut(['Alt+E']);
    const shortcut = dictation.createDictationShortcut({ globalShortcut, onTrigger: vi.fn() });
    shortcut.apply('Alt+D');

    const result = shortcut.apply('Alt+E');

    expect(result).toEqual({
      ok: false,
      error: 'Alt+E is already used by another app or is not a valid shortcut.',
    });
    expect(globalShortcut.unregister).not.toHaveBeenCalled();
    expect(shortcut.current()).toBe('Alt+D');
    expect([...registered.keys()]).toEqual(['Alt+D']);
  });

  it('treats a throwing registration as a failure and keeps the previous shortcut', () => {
    const { globalShortcut } = createFakeGlobalShortcut([], ['Alt+E']);
    const shortcut = dictation.createDictationShortcut({ globalShortcut, onTrigger: vi.fn() });
    shortcut.apply('Alt+D');

    const result = shortcut.apply('Alt+E');

    expect(result).toEqual({
      ok: false,
      error: 'Alt+E is already used by another app or is not a valid shortcut.',
    });
    expect(globalShortcut.unregister).not.toHaveBeenCalled();
    expect(shortcut.current()).toBe('Alt+D');
  });

  it('reports a failure with no current shortcut when the first registration fails', () => {
    const { globalShortcut } = createFakeGlobalShortcut(['Alt+D']);
    const shortcut = dictation.createDictationShortcut({ globalShortcut, onTrigger: vi.fn() });

    expect(shortcut.apply('Alt+D').ok).toBe(false);
    expect(shortcut.current()).toBeNull();
  });

  it('unregisters the current shortcut on dispose', () => {
    const { globalShortcut, registered } = createFakeGlobalShortcut();
    const shortcut = dictation.createDictationShortcut({ globalShortcut, onTrigger: vi.fn() });
    shortcut.apply('Alt+D');

    shortcut.dispose();

    expect(globalShortcut.unregister).toHaveBeenCalledWith('Alt+D');
    expect(registered.size).toBe(0);
    expect(shortcut.current()).toBeNull();
  });

  it('does nothing on dispose when no shortcut is registered', () => {
    const { globalShortcut } = createFakeGlobalShortcut();
    const shortcut = dictation.createDictationShortcut({ globalShortcut, onTrigger: vi.fn() });

    shortcut.dispose();

    expect(globalShortcut.unregister).not.toHaveBeenCalled();
  });
});

function createInsertDeps(overrides: Partial<InsertTextDeps> = {}) {
  const clipboard = { writeText: vi.fn() };
  const sendPasteKeystroke = vi.fn(() => Promise.resolve());
  const deps: InsertTextDeps = {
    clipboard,
    platform: 'darwin',
    pasteEnabled: true,
    isAppFocused: () => false,
    isAccessibilityTrusted: () => true,
    sendPasteKeystroke,
    ...overrides,
  };

  return { deps, clipboard, sendPasteKeystroke };
}

describe('inserting text', () => {
  it('copies and pastes when every condition holds', async () => {
    const { deps, clipboard, sendPasteKeystroke } = createInsertDeps();

    await expect(dictation.insertText('hello world', deps)).resolves.toEqual({
      copied: true,
      pasted: true,
    });
    expect(clipboard.writeText).toHaveBeenCalledTimes(1);
    expect(clipboard.writeText).toHaveBeenCalledWith('hello world');
    expect(sendPasteKeystroke).toHaveBeenCalledTimes(1);
  });

  it.each([[''], ['   \n'], [42], [null], [undefined]])(
    'rejects the empty input %j without touching the clipboard',
    async (text) => {
      const { deps, clipboard, sendPasteKeystroke } = createInsertDeps();

      await expect(dictation.insertText(text, deps)).resolves.toEqual({
        copied: false,
        pasted: false,
        reason: 'empty',
      });
      expect(clipboard.writeText).not.toHaveBeenCalled();
      expect(sendPasteKeystroke).not.toHaveBeenCalled();
    }
  );

  it('copies but does not paste outside macOS', async () => {
    const { deps, clipboard, sendPasteKeystroke } = createInsertDeps({ platform: 'win32' });

    await expect(dictation.insertText('hello', deps)).resolves.toEqual({
      copied: true,
      pasted: false,
      reason: 'unsupported',
    });
    expect(clipboard.writeText).toHaveBeenCalledWith('hello');
    expect(sendPasteKeystroke).not.toHaveBeenCalled();
  });

  it('copies but does not paste when pasting is turned off', async () => {
    const { deps, clipboard, sendPasteKeystroke } = createInsertDeps({ pasteEnabled: false });

    await expect(dictation.insertText('hello', deps)).resolves.toEqual({
      copied: true,
      pasted: false,
      reason: 'disabled',
    });
    expect(clipboard.writeText).toHaveBeenCalledWith('hello');
    expect(sendPasteKeystroke).not.toHaveBeenCalled();
  });

  it('copies but does not paste while the dotanote window is focused', async () => {
    const { deps, clipboard, sendPasteKeystroke } = createInsertDeps({ isAppFocused: () => true });

    await expect(dictation.insertText('hello', deps)).resolves.toEqual({
      copied: true,
      pasted: false,
      reason: 'app-focused',
    });
    expect(clipboard.writeText).toHaveBeenCalledWith('hello');
    expect(sendPasteKeystroke).not.toHaveBeenCalled();
  });

  it('copies but does not paste without the Accessibility permission', async () => {
    const { deps, clipboard, sendPasteKeystroke } = createInsertDeps({
      isAccessibilityTrusted: () => false,
    });

    await expect(dictation.insertText('hello', deps)).resolves.toEqual({
      copied: true,
      pasted: false,
      reason: 'accessibility',
    });
    expect(clipboard.writeText).toHaveBeenCalledWith('hello');
    expect(sendPasteKeystroke).not.toHaveBeenCalled();
  });

  it('reports a failed keystroke and keeps the copied text', async () => {
    const sendPasteKeystroke = vi.fn(() => Promise.reject(new Error('osascript failed')));
    const { deps, clipboard } = createInsertDeps({ sendPasteKeystroke });

    await expect(dictation.insertText('hello', deps)).resolves.toEqual({
      copied: true,
      pasted: false,
      reason: 'failed',
    });
    expect(clipboard.writeText).toHaveBeenCalledWith('hello');
    expect(sendPasteKeystroke).toHaveBeenCalledTimes(1);
  });

  it('checks the platform before the window and the permission', async () => {
    const isAppFocused = vi.fn(() => false);
    const isAccessibilityTrusted = vi.fn(() => true);
    const { deps } = createInsertDeps({
      platform: 'linux',
      isAppFocused,
      isAccessibilityTrusted,
    });

    await dictation.insertText('hello', deps);

    expect(isAppFocused).not.toHaveBeenCalled();
    expect(isAccessibilityTrusted).not.toHaveBeenCalled();
  });
});

function createFakeFnMonitor(result: Awaited<ReturnType<FnMonitorLike['start']>> = { ok: true }) {
  let running = false;
  const monitor = {
    start: vi.fn(() => {
      if (result.ok) running = true;
      return Promise.resolve(result);
    }),
    stop: vi.fn(() => {
      running = false;
    }),
    isRunning: vi.fn(() => running),
  };

  return monitor;
}

function createController(
  options: {
    failing?: string[];
    fn?: Awaited<ReturnType<FnMonitorLike['start']>>;
    nativeAccelerator?: string;
  } = {}
) {
  const { globalShortcut, registered } = createFakeGlobalShortcut(options.failing);
  const shortcut = dictation.createDictationShortcut({ globalShortcut, onTrigger: vi.fn() });
  const fnMonitor = createFakeFnMonitor(options.fn);
  const onFnLost = vi.fn();
  const controller = dictation.createDictationController({
    shortcut,
    fnMonitor,
    onFnLost,
    nativeAccelerator: options.nativeAccelerator,
  });

  return { controller, globalShortcut, registered, shortcut, fnMonitor, onFnLost };
}

describe('the dictation controller with right Alt as the native key', () => {
  it('starts the monitor for right Alt and never registers it with the OS', async () => {
    const { controller, globalShortcut, fnMonitor } = createController({
      nativeAccelerator: 'RightAlt',
    });

    expect(await controller.start('RightAlt')).toEqual({ ok: true });

    expect(fnMonitor.start).toHaveBeenCalledTimes(1);
    expect(globalShortcut.register).not.toHaveBeenCalled();
    expect(controller.isActive('RightAlt')).toBe(true);
    expect(controller.isNativeKey('RightAlt')).toBe(true);
    expect(controller.isNativeKey('Fn')).toBe(false);
  });

  it('falls back to the combo when the helper is missing, and names right Alt', async () => {
    const { controller, registered } = createController({
      nativeAccelerator: 'RightAlt',
      fn: { ok: false, reason: 'missing' },
    });

    const result = await controller.start('RightAlt');

    expect(result.ok).toBe(false);
    expect(result.reason).toBe('missing');
    expect(result.fallback).toBe('CommandOrControl+Shift+Space');
    expect(result.error).toMatch(/Right Alt/);
    expect(result.error).toMatch(/not built/i);
    expect(result.error).not.toMatch(/Fn/);
    expect([...registered.keys()]).toEqual(['CommandOrControl+Shift+Space']);
  });

  it('treats Fn as an ordinary accelerator there, which the OS refuses', async () => {
    const { controller, fnMonitor } = createController({
      nativeAccelerator: 'RightAlt',
      failing: ['Fn'],
    });

    const result = await controller.apply('Fn');

    expect(result.ok).toBe(false);
    expect(fnMonitor.start).not.toHaveBeenCalled();
  });

  it('releases the combo once right Alt is running', async () => {
    const { controller, registered } = createController({ nativeAccelerator: 'RightAlt' });
    await controller.start('Alt+D');

    expect(await controller.apply('RightAlt')).toEqual({ ok: true });

    expect(registered.size).toBe(0);
  });
});

describe('the dictation controller', () => {
  it('keeps Fn as the native key when none is given, and ignores right Alt', async () => {
    const { controller, fnMonitor } = createController();

    expect(controller.isNativeKey('Fn')).toBe(true);
    expect(controller.isNativeKey('RightAlt')).toBe(false);
    await controller.apply('RightAlt');
    expect(fnMonitor.start).not.toHaveBeenCalled();
  });

  it('starts the Fn monitor for Fn and never registers it with the OS', async () => {
    const { controller, globalShortcut, fnMonitor } = createController();

    expect(await controller.start('Fn')).toEqual({ ok: true });

    expect(fnMonitor.start).toHaveBeenCalledTimes(1);
    expect(globalShortcut.register).not.toHaveBeenCalled();
    expect(controller.isActive('Fn')).toBe(true);
  });

  it('registers a combo through the shortcut and leaves the monitor alone', async () => {
    const { controller, registered, fnMonitor } = createController();

    expect(await controller.start('Alt+D')).toEqual({ ok: true });

    expect([...registered.keys()]).toEqual(['Alt+D']);
    expect(fnMonitor.start).not.toHaveBeenCalled();
    expect(controller.isActive('Alt+D')).toBe(true);
  });

  it('falls back to the combo when Fn cannot start, and says why', async () => {
    const { controller, registered, fnMonitor } = createController({
      fn: { ok: false, reason: 'accessibility' },
    });

    const result = await controller.start('Fn');

    expect(result.ok).toBe(false);
    expect(result.reason).toBe('accessibility');
    expect(result.fallback).toBe('CommandOrControl+Shift+Space');
    expect(result.error).toMatch(/Accessibility/);
    expect([...registered.keys()]).toEqual(['CommandOrControl+Shift+Space']);
    expect(fnMonitor.isRunning()).toBe(false);
    expect(controller.isActive('Fn')).toBe(false);
  });

  it('reports no fallback when the combo cannot be registered either', async () => {
    const { controller, registered } = createController({
      failing: ['CommandOrControl+Shift+Space'],
      fn: { ok: false, reason: 'missing' },
    });

    const result = await controller.start('Fn');

    expect(result.ok).toBe(false);
    expect(result.reason).toBe('missing');
    expect(result.fallback).toBeNull();
    expect(registered.size).toBe(0);
  });

  it('releases the combo once Fn is running', async () => {
    const { controller, globalShortcut, registered } = createController();
    await controller.start('Alt+D');

    expect(await controller.apply('Fn')).toEqual({ ok: true });

    expect(globalShortcut.unregister).toHaveBeenCalledWith('Alt+D');
    expect(registered.size).toBe(0);
    expect(controller.isActive('Fn')).toBe(true);
  });

  it('keeps the combo when switching to Fn fails', async () => {
    const { controller, globalShortcut, registered } = createController({
      fn: { ok: false, reason: 'failed' },
    });
    await controller.start('Alt+D');

    const result = await controller.apply('Fn');

    expect(result.ok).toBe(false);
    expect(result.reason).toBe('failed');
    expect(result.error).toMatch(/Fn/);
    expect(globalShortcut.unregister).not.toHaveBeenCalled();
    expect([...registered.keys()]).toEqual(['Alt+D']);
    expect(controller.isActive('Alt+D')).toBe(true);
  });

  it('answers Fn again while it is running without starting a second monitor', async () => {
    const { controller, fnMonitor } = createController();
    await controller.start('Fn');

    expect(await controller.apply('Fn')).toEqual({ ok: true });
    expect(fnMonitor.start).toHaveBeenCalledTimes(1);
  });

  it('stops the monitor once a combo is registered over Fn', async () => {
    const { controller, registered, fnMonitor } = createController();
    await controller.start('Fn');

    expect(await controller.apply('Alt+E')).toEqual({ ok: true });

    expect(fnMonitor.stop).toHaveBeenCalledTimes(1);
    expect([...registered.keys()]).toEqual(['Alt+E']);
    expect(controller.isActive('Alt+E')).toBe(true);
    expect(controller.isActive('Fn')).toBe(false);
  });

  it('keeps Fn running when the combo is refused', async () => {
    const { controller, fnMonitor } = createController({ failing: ['Alt+E'] });
    await controller.start('Fn');

    const result = await controller.apply('Alt+E');

    expect(result).toEqual({
      ok: false,
      error: 'Alt+E is already used by another app or is not a valid shortcut.',
    });
    expect(fnMonitor.stop).not.toHaveBeenCalled();
    expect(controller.isActive('Fn')).toBe(true);
  });

  it('moves to the fallback combo and tells the owner when the helper dies', async () => {
    const { controller, registered, fnMonitor, onFnLost } = createController();
    await controller.start('Fn');

    fnMonitor.stop();
    controller.handleFnExit('failed');

    expect(onFnLost).toHaveBeenCalledTimes(1);
    expect(onFnLost).toHaveBeenCalledWith({
      reason: 'failed',
      fallback: 'CommandOrControl+Shift+Space',
    });
    expect([...registered.keys()]).toEqual(['CommandOrControl+Shift+Space']);
    expect(controller.isActive('Fn')).toBe(false);
  });

  it('keeps the combo the user chose when the helper dies after a switch', async () => {
    const { controller, registered, onFnLost } = createController();
    await controller.start('Fn');
    await controller.apply('Alt+E');

    controller.handleFnExit('failed');

    expect(onFnLost).not.toHaveBeenCalled();
    expect([...registered.keys()]).toEqual(['Alt+E']);
  });

  it('releases both mechanisms on dispose', async () => {
    const { controller, registered, fnMonitor } = createController();
    await controller.start('Alt+D');
    fnMonitor.stop.mockClear();

    controller.dispose();

    expect(registered.size).toBe(0);
    expect(fnMonitor.stop).toHaveBeenCalledTimes(1);
  });
});

describe('inserting text through the clipboard-preserving paste', () => {
  it('pastes through pasteText and leaves the clipboard to it', async () => {
    const pasteText = vi.fn(() => Promise.resolve({ restored: true }));
    const { deps, clipboard, sendPasteKeystroke } = createInsertDeps({ pasteText });

    await expect(dictation.insertText('hello', deps)).resolves.toEqual({
      copied: true,
      pasted: true,
      restored: true,
    });
    expect(pasteText).toHaveBeenCalledWith('hello');
    expect(clipboard.writeText).not.toHaveBeenCalled();
    expect(sendPasteKeystroke).not.toHaveBeenCalled();
  });

  it('keeps the text in the clipboard and reports a failed paste', async () => {
    const pasteText = vi.fn(() => Promise.reject(new Error('timeout')));
    const { deps, clipboard } = createInsertDeps({ pasteText });

    await expect(dictation.insertText('hello', deps)).resolves.toEqual({
      copied: true,
      pasted: false,
      reason: 'failed',
    });
    expect(clipboard.writeText).toHaveBeenCalledWith('hello');
  });

  it.each([
    ['unsupported', { platform: 'win32' }],
    ['disabled', { pasteEnabled: false }],
    ['app-focused', { isAppFocused: () => true }],
    ['accessibility', { isAccessibilityTrusted: () => false }],
  ])('copies without pasting for %s', async (reason, override) => {
    const pasteText = vi.fn(() => Promise.resolve({ restored: true }));
    const { deps, clipboard } = createInsertDeps({ pasteText, ...override });

    await expect(dictation.insertText('hello', deps)).resolves.toEqual({
      copied: true,
      pasted: false,
      reason,
    });
    expect(pasteText).not.toHaveBeenCalled();
    expect(clipboard.writeText).toHaveBeenCalledWith('hello');
  });
});

describe('telling the user why a paste failed', () => {
  function failingPaste(reason?: string) {
    return vi.fn(() => Promise.reject(Object.assign(new Error('The paste did not reach the app.'), { reason })));
  }

  it('names the Accessibility setting when the keystroke is not allowed, with the app that must be allowed', async () => {
    const notify = vi.fn();
    const { deps, clipboard } = createInsertDeps({
      pasteText: failingPaste('no-accessibility'),
      notify,
      accessibilityAppName: () => 'Electron',
    });

    await expect(dictation.insertText('hello', deps)).resolves.toEqual({
      copied: true,
      pasted: false,
      reason: 'failed',
      notified: true,
    });

    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledWith({
      type: 'warning',
      title: 'Paste not allowed',
      description:
        'Allow Electron in System Settings > Privacy & Security > Accessibility to paste. The text is on the clipboard.',
    });
    expect(clipboard.writeText).toHaveBeenCalledWith('hello');
  });

  it.each(['target-gone', 'helper-missing', 'timeout', 'error', undefined])(
    'gives a short notice for the reason %s',
    async (reason) => {
      const notify = vi.fn();
      const { deps } = createInsertDeps({ pasteText: failingPaste(reason), notify });

      await dictation.insertText('hello', deps);

      expect(notify).toHaveBeenCalledTimes(1);
      expect(notify).toHaveBeenCalledWith({
        type: 'warning',
        title: 'Paste failed',
        description: 'Could not paste. The text is on the clipboard (Cmd+V).',
      });
    }
  );

  it('does not notify when the paste worked', async () => {
    const notify = vi.fn();
    const { deps } = createInsertDeps({
      pasteText: vi.fn(() => Promise.resolve({ restored: true })),
      notify,
    });

    await expect(dictation.insertText('hello', deps)).resolves.toEqual({
      copied: true,
      pasted: true,
      restored: true,
    });
    expect(notify).not.toHaveBeenCalled();
  });

  it.each([
    ['disabled', { pasteEnabled: false }],
    ['accessibility', { isAccessibilityTrusted: () => false }],
  ])('leaves the %s case to the renderer', async (reason, override) => {
    const notify = vi.fn();
    const { deps } = createInsertDeps({ pasteText: failingPaste('error'), notify, ...override });

    await expect(dictation.insertText('hello', deps)).resolves.toEqual({
      copied: true,
      pasted: false,
      reason,
    });
    expect(notify).not.toHaveBeenCalled();
  });

  it('survives a notifier that throws and still reports the copy', async () => {
    const { deps } = createInsertDeps({
      pasteText: failingPaste('error'),
      notify: () => {
        throw new Error('window gone');
      },
    });

    await expect(dictation.insertText('hello', deps)).resolves.toMatchObject({
      copied: true,
      pasted: false,
      reason: 'failed',
    });
  });
});
