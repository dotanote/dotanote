import { createRequire } from 'node:module';
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { describe, it, expect, afterEach, vi } from 'vitest';

const require = createRequire(import.meta.url);

interface AppSettings {
  language: string;
  vad: boolean;
  removeFillers: boolean;
  customWords: string[];
  unloadAfterIdle: boolean;
  showRecordingPill: boolean;
  pillPosition: string;
  openAtLogin: boolean;
  soundFeedback: boolean;
  onboardingCompleted: boolean;
  preferredLanguages: string[];
}

interface Store {
  get(): AppSettings;
  update(patch: unknown): { ok: boolean; error?: string; warning?: string; settings: AppSettings };
}

interface SettingsModule {
  LANGUAGES: string[];
  DEFAULT_APP_SETTINGS: AppSettings;
  resolveSettingsPath(userDataPath: string): string;
  parseAppSettingsPatch(
    patch: unknown
  ): { ok: true; patch: Partial<AppSettings> } | { ok: false; error: string };
  readAppSettings(userDataPath: string): AppSettings;
  writeAppSettings(userDataPath: string, settings: AppSettings): string;
  createAppSettingsStore(options: {
    userDataPath: string;
    read?: (path: string) => AppSettings;
    write?: (path: string, settings: AppSettings) => void;
  }): Store;
}

interface DictationModule {
  readDictationSettings(userDataPath: string, platform?: string): Record<string, unknown>;
  writeDictationSettings(userDataPath: string, settings: Record<string, unknown>): string;
  parseSettingsPatch(
    patch: unknown
  ): { ok: boolean; patch?: Record<string, unknown>; error?: string };
}

const settings = require('../../electron/app-settings.cjs') as SettingsModule;
const dictation = require('../../electron/dictation.cjs') as DictationModule;

const directories: string[] = [];

function tempDirectory() {
  const directory = mkdtempSync(join(tmpdir(), 'dotanote-settings-'));
  directories.push(directory);
  return directory;
}

afterEach(() => {
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe('the app settings defaults', () => {
  it('uses auto language, voice detection, filler removal and unload after idle', () => {
    expect(settings.readAppSettings(tempDirectory())).toEqual({
      language: 'auto',
      vad: true,
      removeFillers: true,
      customWords: [],
      unloadAfterIdle: true,
      showRecordingPill: true,
      pillPosition: 'bottom-center',
      openAtLogin: false,
      soundFeedback: false,
      onboardingCompleted: false,
      preferredLanguages: [],
    });
  });

  it('offers auto, Spanish, English and Catalan', () => {
    expect(settings.LANGUAGES).toEqual(['auto', 'es', 'en', 'ca']);
  });

  it('never shares the default custom words list between reads', () => {
    const first = settings.readAppSettings(tempDirectory());
    first.customWords.push('mutated');
    expect(settings.readAppSettings(tempDirectory()).customWords).toEqual([]);
  });
});

describe('the app settings file', () => {
  it('remembers what was written', () => {
    const directory = tempDirectory();
    const chosen: AppSettings = {
      language: 'ca',
      vad: false,
      removeFillers: false,
      customWords: ['Parakeet', 'dota note -> dotanote'],
      unloadAfterIdle: false,
      showRecordingPill: false,
      pillPosition: 'top-right',
      openAtLogin: true,
      soundFeedback: true,
      onboardingCompleted: true,
      preferredLanguages: ['es', 'ca'],
    };

    const file = settings.writeAppSettings(directory, chosen);

    expect(file).toBe(join(directory, 'settings', 'app.json'));
    expect(settings.readAppSettings(directory)).toEqual(chosen);
  });

  it('writes only the known fields', () => {
    const directory = tempDirectory();
    settings.writeAppSettings(directory, {
      ...settings.DEFAULT_APP_SETTINGS,
      secret: 'x',
    } as AppSettings);

    const stored = JSON.parse(readFileSync(settings.resolveSettingsPath(directory), 'utf8')) as object;
    expect(Object.keys(stored).sort()).toEqual(
      [
        'customWords',
        'language',
        'onboardingCompleted',
        'openAtLogin',
        'pillPosition',
        'preferredLanguages',
        'removeFillers',
        'showRecordingPill',
        'soundFeedback',
        'unloadAfterIdle',
        'vad',
      ].sort()
    );
  });

  it('falls back to the defaults when the file is broken or not an object', () => {
    const directory = tempDirectory();
    const file = settings.resolveSettingsPath(directory);
    mkdirSync(dirname(file), { recursive: true });

    writeFileSync(file, '{ nope');
    expect(settings.readAppSettings(directory)).toEqual(settings.DEFAULT_APP_SETTINGS);

    writeFileSync(file, '[1,2]');
    expect(settings.readAppSettings(directory)).toEqual(settings.DEFAULT_APP_SETTINGS);
  });

  it('falls back per field: one bad value keeps the others', () => {
    const directory = tempDirectory();
    const file = settings.resolveSettingsPath(directory);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(
      file,
      JSON.stringify({
        language: 'xx',
        vad: false,
        removeFillers: 'yes',
        customWords: ['Kubernetes', 5, ''],
        unloadAfterIdle: false,
        showRecordingPill: 'no',
        pillPosition: 'middle',
      })
    );

    expect(settings.readAppSettings(directory)).toEqual({
      language: 'auto',
      vad: false,
      removeFillers: true,
      customWords: ['Kubernetes'],
      unloadAfterIdle: false,
      showRecordingPill: true,
      pillPosition: 'bottom-center',
      openAtLogin: false,
      soundFeedback: false,
      onboardingCompleted: false,
      preferredLanguages: [],
    });
  });

  it.each(['bottom-left', 'bottom-center', 'bottom-right', 'top-left', 'top-center', 'top-right'])(
    'remembers the %s pill position',
    (pillPosition) => {
      const directory = tempDirectory();
      settings.writeAppSettings(directory, { ...settings.DEFAULT_APP_SETTINGS, pillPosition });

      expect(settings.readAppSettings(directory).pillPosition).toBe(pillPosition);
    }
  );

  it('keeps the default position for a stored value of the wrong type', () => {
    const directory = tempDirectory();
    const file = settings.resolveSettingsPath(directory);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify({ vad: false, pillPosition: 3 }));

    expect(settings.readAppSettings(directory)).toMatchObject({
      vad: false,
      pillPosition: 'bottom-center',
    });
  });
});

describe('an app settings patch', () => {
  it('keeps only the known, valid fields', () => {
    expect(
      settings.parseAppSettingsPatch({ language: 'es', vad: false, other: 1, customWords: [' A '] })
    ).toEqual({ ok: true, patch: { language: 'es', vad: false, customWords: ['A'] } });
  });

  it.each([
    [{ language: 'fr' }, /language must be one of auto, es, en, ca/],
    [{ vad: 'yes' }, /vad setting must be true or false/],
    [{ removeFillers: 1 }, /removeFillers/],
    [{ unloadAfterIdle: null }, /unloadAfterIdle/],
    [{ showRecordingPill: 'yes' }, /showRecordingPill setting must be true or false/],
    [{ pillPosition: 'middle' }, /pill position must be one of bottom-left, bottom-center, bottom-right, top-left, top-center, top-right/],
    [{ pillPosition: 3 }, /pill position must be one of/],
    [{ pillPosition: null }, /pill position must be one of/],
    [{ customWords: 'Kubernetes' }, /custom words must be a list/],
    [{ customWords: ['ok', 3] }, /custom words must be a list/],
    [null, /not valid/],
    [[], /not valid/],
    ['text', /not valid/],
  ])('rejects %j', (patch, message) => {
    const result = settings.parseAppSettingsPatch(patch);
    expect(result.ok).toBe(false);
    expect((result as { error: string }).error).toMatch(message);
  });
});

describe('the pill position patch', () => {
  it('accepts each position and keeps it among the known fields', () => {
    expect(settings.parseAppSettingsPatch({ pillPosition: 'top-left', other: 1 })).toEqual({
      ok: true,
      patch: { pillPosition: 'top-left' },
    });
  });
});

describe('the app settings store', () => {
  it('persists every change and reads it back after a restart', () => {
    const directory = tempDirectory();
    const store = settings.createAppSettingsStore({ userDataPath: directory });

    const result = store.update({ language: 'en', customWords: ['Parakeet'] });

    expect(result.ok).toBe(true);
    expect(result.settings.language).toBe('en');
    expect(store.get().customWords).toEqual(['Parakeet']);
    expect(settings.createAppSettingsStore({ userDataPath: directory }).get()).toMatchObject({
      language: 'en',
      customWords: ['Parakeet'],
      vad: true,
    });
  });

  it('leaves the settings and the file untouched when a patch is rejected', () => {
    const directory = tempDirectory();
    const store = settings.createAppSettingsStore({ userDataPath: directory });

    const result = store.update({ language: 'klingon' });

    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/language/);
    expect(store.get()).toEqual(settings.DEFAULT_APP_SETTINGS);
    expect(existsSync(settings.resolveSettingsPath(directory))).toBe(false);
  });

  it('persists a new pill position and ignores a bad one', () => {
    const directory = tempDirectory();
    const store = settings.createAppSettingsStore({ userDataPath: directory });

    expect(store.update({ pillPosition: 'top-right' }).ok).toBe(true);
    const rejected = store.update({ pillPosition: 'upside-down' });

    expect(rejected.ok).toBe(false);
    expect(store.get().pillPosition).toBe('top-right');
    expect(settings.createAppSettingsStore({ userDataPath: directory }).get().pillPosition).toBe(
      'top-right'
    );
  });

  it('returns copies, so callers cannot change the stored list', () => {
    const store = settings.createAppSettingsStore({ userDataPath: tempDirectory() });
    store.get().customWords.push('x');
    expect(store.get().customWords).toEqual([]);
  });

  it('applies a change that could not be saved and says so', () => {
    const write = vi.fn(() => {
      throw new Error('disk full');
    });
    const store = settings.createAppSettingsStore({
      userDataPath: tempDirectory(),
      write,
    });

    const result = store.update({ vad: false });

    expect(result.ok).toBe(true);
    expect(result.warning).toMatch(/could not be saved: disk full/);
    expect(store.get().vad).toBe(false);
  });
});

describe('the shortcut mode setting', () => {
  it('defaults to auto when no mode was saved', () => {
    const directory = tempDirectory();
    expect(dictation.readDictationSettings(directory, 'darwin').shortcutMode).toBe('auto');

    const file = join(directory, 'settings', 'dictation.json');
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify({ accelerator: 'Fn', pasteIntoFocusedApp: true }));

    expect(dictation.readDictationSettings(directory, 'darwin').shortcutMode).toBe('auto');
  });

  it.each(['auto', 'hold', 'toggle'])('keeps a stored %s mode as the user chose it', (mode) => {
    const directory = tempDirectory();
    dictation.writeDictationSettings(directory, {
      accelerator: 'Fn',
      pasteIntoFocusedApp: true,
      shortcutMode: mode,
    });

    expect(dictation.readDictationSettings(directory, 'darwin')).toMatchObject({
      accelerator: 'Fn',
      shortcutMode: mode,
    });
  });

  it('falls back to auto for an unknown stored mode and keeps the other fields', () => {
    const directory = tempDirectory();
    const file = join(directory, 'settings', 'dictation.json');
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify({ accelerator: 'Fn', pasteIntoFocusedApp: false, shortcutMode: 'press' }));

    expect(dictation.readDictationSettings(directory, 'darwin')).toEqual({
      accelerator: 'Fn',
      pasteIntoFocusedApp: false,
      shortcutMode: 'auto',
    });
  });

  it.each(['auto', 'hold', 'toggle'])('accepts %s in a patch', (mode) => {
    expect(dictation.parseSettingsPatch({ shortcutMode: mode })).toEqual({
      ok: true,
      patch: { shortcutMode: mode },
    });
  });

  it('rejects any other mode and says which are allowed', () => {
    const bad = dictation.parseSettingsPatch({ shortcutMode: 'press' });
    expect(bad.ok).toBe(false);
    expect(bad.error).toMatch(/auto, hold or toggle/);
  });
});

describe('the open at login and sound settings', () => {
  it('are off by default', () => {
    const stored = settings.readAppSettings(tempDirectory());
    expect(stored.openAtLogin).toBe(false);
    expect(stored.soundFeedback).toBe(false);
  });

  it('remember what was chosen and are written with the other fields', () => {
    const directory = tempDirectory();
    settings.writeAppSettings(directory, {
      ...settings.DEFAULT_APP_SETTINGS,
      openAtLogin: true,
      soundFeedback: true,
    });

    expect(settings.readAppSettings(directory)).toMatchObject({
      openAtLogin: true,
      soundFeedback: true,
    });
    const stored = JSON.parse(readFileSync(settings.resolveSettingsPath(directory), 'utf8')) as object;
    expect(Object.keys(stored)).toEqual(expect.arrayContaining(['openAtLogin', 'soundFeedback']));
  });

  it('fall back to false for a stored value of the wrong type', () => {
    const directory = tempDirectory();
    const file = settings.resolveSettingsPath(directory);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify({ openAtLogin: 'yes', soundFeedback: 1, vad: false }));

    expect(settings.readAppSettings(directory)).toMatchObject({
      openAtLogin: false,
      soundFeedback: false,
      vad: false,
    });
  });

  it('are accepted in a patch when they are booleans', () => {
    expect(settings.parseAppSettingsPatch({ openAtLogin: true, soundFeedback: false })).toEqual({
      ok: true,
      patch: { openAtLogin: true, soundFeedback: false },
    });
  });

  it.each([
    [{ openAtLogin: 'yes' }, /openAtLogin setting must be true or false/],
    [{ soundFeedback: 1 }, /soundFeedback setting must be true or false/],
  ])('reject %j', (patch, message) => {
    const result = settings.parseAppSettingsPatch(patch);
    expect(result.ok).toBe(false);
    expect((result as { error: string }).error).toMatch(message);
  });

  it('leave the stored settings untouched when the patch is rejected', () => {
    const store = settings.createAppSettingsStore({ userDataPath: tempDirectory() });

    const result = store.update({ openAtLogin: 'yes' });

    expect(result.ok).toBe(false);
    expect(store.get().openAtLogin).toBe(false);
  });
});

describe('the first-run assistant settings', () => {
  it('start as not completed with no languages chosen', () => {
    const stored = settings.readAppSettings(tempDirectory());
    expect(stored.onboardingCompleted).toBe(false);
    expect(stored.preferredLanguages).toEqual([]);
  });

  it('remember what was written', () => {
    const directory = tempDirectory();
    settings.writeAppSettings(directory, {
      ...settings.DEFAULT_APP_SETTINGS,
      onboardingCompleted: true,
      preferredLanguages: ['en', 'ca'],
    });

    expect(settings.readAppSettings(directory)).toMatchObject({
      onboardingCompleted: true,
      preferredLanguages: ['en', 'ca'],
    });
  });

  it('fall back per field for stored values of the wrong type', () => {
    const directory = tempDirectory();
    const file = settings.resolveSettingsPath(directory);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(
      file,
      JSON.stringify({ onboardingCompleted: 'yes', preferredLanguages: ['es', 'fr', 3, 'es'], vad: false })
    );

    expect(settings.readAppSettings(directory)).toMatchObject({
      onboardingCompleted: false,
      preferredLanguages: ['es'],
      vad: false,
    });

    writeFileSync(file, JSON.stringify({ preferredLanguages: 'es' }));
    expect(settings.readAppSettings(directory).preferredLanguages).toEqual([]);
  });

  it('accept a boolean and a list of the offered languages in a patch', () => {
    expect(
      settings.parseAppSettingsPatch({ onboardingCompleted: true, preferredLanguages: ['ca', 'es', 'ca'] })
    ).toEqual({ ok: true, patch: { onboardingCompleted: true, preferredLanguages: ['ca', 'es'] } });
  });

  it.each([
    [{ onboardingCompleted: 'yes' }, /onboardingCompleted setting must be true or false/],
    [{ preferredLanguages: 'es' }, /preferred languages must be a list of at least one of es, en, ca/],
    [{ preferredLanguages: [] }, /preferred languages must be a list of at least one of es, en, ca/],
    [{ preferredLanguages: ['auto'] }, /preferred languages must be a list of at least one of es, en, ca/],
    [{ preferredLanguages: ['es', 3] }, /preferred languages must be a list of at least one of es, en, ca/],
  ])('reject %j', (patch, message) => {
    const result = settings.parseAppSettingsPatch(patch);
    expect(result.ok).toBe(false);
    expect((result as { error: string }).error).toMatch(message);
  });

  it('persist through the store and leave everything untouched on a rejected patch', () => {
    const directory = tempDirectory();
    const store = settings.createAppSettingsStore({ userDataPath: directory });

    expect(store.update({ preferredLanguages: ['es', 'en'], onboardingCompleted: true }).ok).toBe(true);
    const rejected = store.update({ preferredLanguages: [] });

    expect(rejected.ok).toBe(false);
    expect(store.get().preferredLanguages).toEqual(['es', 'en']);
    expect(settings.createAppSettingsStore({ userDataPath: directory }).get()).toMatchObject({
      onboardingCompleted: true,
      preferredLanguages: ['es', 'en'],
    });
  });

  it('returns copies, so callers cannot change the stored languages', () => {
    const store = settings.createAppSettingsStore({ userDataPath: tempDirectory() });
    store.update({ preferredLanguages: ['es'] });
    store.get().preferredLanguages.push('en');
    expect(store.get().preferredLanguages).toEqual(['es']);
  });
});
