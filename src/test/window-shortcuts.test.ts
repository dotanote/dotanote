import { beforeEach, describe, expect, it } from 'vitest';

import {
  DEFAULT_WINDOW_SHORTCUTS,
  WINDOW_SHORTCUTS_KEY,
  WindowShortcut,
  bindingFromEvent,
  displayWindowKeys,
  loadWindowShortcuts,
  rebindWindowShortcut,
  resetWindowShortcut,
  saveWindowShortcuts,
  windowActionFor,
} from '../desktop/window-shortcuts';

type Init = Partial<Pick<KeyboardEvent, 'key' | 'code' | 'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey'>>;

function press(init: Init) {
  return { key: '', code: '', metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, ...init };
}

function keysOf(shortcuts: WindowShortcut[], id: WindowShortcut['id']): string | undefined {
  return shortcuts.find((shortcut) => shortcut.id === id)?.keys;
}

function ok<T extends { ok: boolean }>(result: T): Extract<T, { ok: true }> {
  expect(result.ok).toBe(true);
  return result as Extract<T, { ok: true }>;
}

function refused<T extends { ok: boolean }>(result: T): Extract<T, { ok: false }> {
  expect(result.ok).toBe(false);
  return result as Extract<T, { ok: false }>;
}

beforeEach(() => localStorage.clear());

describe('defaults', () => {
  it('binds open file, export all, Home, Dictionary and Settings to the primary key', () => {
    expect(DEFAULT_WINDOW_SHORTCUTS.map(({ id, keys }) => [id, keys])).toEqual([
      ['open-file', 'Cmd + O'],
      ['export-all', 'Cmd + E'],
      ['go-home', 'Cmd + 1'],
      ['go-dictionary', 'Cmd + 2'],
      ['go-settings', 'Cmd + ,'],
      ['toggle-sidebar', 'Cmd + J'],
      ['toggle-panels', 'Cmd + K'],
      ['toggle-stats', 'Cmd + L'],
    ]);
  });

  it('gives every action a label', () => {
    expect(DEFAULT_WINDOW_SHORTCUTS.map((shortcut) => shortcut.label)).toEqual([
      'Transcribe a file',
      'Export all',
      'Go to Home',
      'Go to Dictionary',
      'Go to Settings',
      'Toggle sidebar',
      'Toggle both panels',
      'Toggle statistics',
    ]);
  });

  it('gives no two actions the same keys and none a refused one', () => {
    const keys = DEFAULT_WINDOW_SHORTCUTS.map((shortcut) => shortcut.keys);

    expect(new Set(keys).size).toBe(keys.length);
    for (const mac of [true, false]) {
      for (const shortcut of DEFAULT_WINDOW_SHORTCUTS) {
        expect(rebindWindowShortcut(DEFAULT_WINDOW_SHORTCUTS, shortcut.id, shortcut.keys, mac).ok).toBe(true);
      }
    }
  });
});

describe('displayWindowKeys', () => {
  it('writes Cmd on macOS and Ctrl on Windows and Linux', () => {
    expect(displayWindowKeys('Cmd + O', true)).toBe('Cmd + O');
    expect(displayWindowKeys('Cmd + O', false)).toBe('Ctrl + O');
  });

  it('writes Option on macOS and Alt elsewhere', () => {
    expect(displayWindowKeys('Cmd + Alt + Shift + K', true)).toBe('Cmd + Option + Shift + K');
    expect(displayWindowKeys('Cmd + Alt + Shift + K', false)).toBe('Ctrl + Alt + Shift + K');
  });

  it('keeps an explicit Ctrl on macOS', () => {
    expect(displayWindowKeys('Ctrl + K', true)).toBe('Ctrl + K');
  });

  it('never writes Cmd or Option off macOS', () => {
    for (const shortcut of DEFAULT_WINDOW_SHORTCUTS) {
      expect(displayWindowKeys(shortcut.keys, false)).not.toMatch(/Cmd|Option/);
    }
  });
});

describe('windowActionFor', () => {
  it('matches Cmd on macOS and Ctrl elsewhere', () => {
    const defaults = DEFAULT_WINDOW_SHORTCUTS;

    expect(windowActionFor(press({ code: 'KeyO', key: 'o', metaKey: true }), defaults, true)).toBe('open-file');
    expect(windowActionFor(press({ code: 'KeyO', key: 'o', ctrlKey: true }), defaults, true)).toBeNull();
    expect(windowActionFor(press({ code: 'KeyO', key: 'o', ctrlKey: true }), defaults, false)).toBe('open-file');
    expect(windowActionFor(press({ code: 'KeyO', key: 'o', metaKey: true }), defaults, false)).toBeNull();
  });

  it('matches every default by its physical key', () => {
    const cases: [Init, string][] = [
      [{ code: 'KeyE', key: 'e' }, 'export-all'],
      [{ code: 'Digit1', key: '1' }, 'go-home'],
      [{ code: 'Digit2', key: '2' }, 'go-dictionary'],
      [{ code: 'Comma', key: ',' }, 'go-settings'],
      [{ code: 'KeyJ', key: 'j' }, 'toggle-sidebar'],
      [{ code: 'KeyK', key: 'k' }, 'toggle-panels'],
      [{ code: 'KeyL', key: 'l' }, 'toggle-stats'],
    ];

    for (const [init, id] of cases) {
      expect(windowActionFor(press({ ...init, ctrlKey: true }), DEFAULT_WINDOW_SHORTCUTS, false)).toBe(id);
    }
  });

  it('no longer matches Cmd + B or Cmd + I, the old panel defaults', () => {
    for (const init of [{ code: 'KeyB', key: 'b' }, { code: 'KeyI', key: 'i' }]) {
      expect(windowActionFor(press({ ...init, metaKey: true }), DEFAULT_WINDOW_SHORTCUTS, true)).toBeNull();
    }
  });

  it('ignores a key without the modifier, or with an extra one', () => {
    const defaults = DEFAULT_WINDOW_SHORTCUTS;

    expect(windowActionFor(press({ code: 'KeyO', key: 'o' }), defaults, false)).toBeNull();
    expect(windowActionFor(press({ code: 'KeyO', key: 'o', ctrlKey: true, shiftKey: true }), defaults, false)).toBeNull();
    expect(windowActionFor(press({ code: 'KeyO', key: 'o', ctrlKey: true, altKey: true }), defaults, false)).toBeNull();
  });

  it('follows a rebound action and no longer matches the old keys', () => {
    const rebound = ok(rebindWindowShortcut(DEFAULT_WINDOW_SHORTCUTS, 'export-all', 'Cmd + H', false)).shortcuts;

    expect(windowActionFor(press({ code: 'KeyH', key: 'h', ctrlKey: true }), rebound, false)).toBe('export-all');
    expect(windowActionFor(press({ code: 'KeyE', key: 'e', ctrlKey: true }), rebound, false)).toBeNull();
  });
});

describe('bindingFromEvent', () => {
  it('turns Cmd + key into the stored text on macOS', () => {
    expect(bindingFromEvent(press({ code: 'KeyK', key: 'k', metaKey: true }), true)).toEqual({ ok: true, keys: 'Cmd + K' });
    expect(bindingFromEvent(press({ code: 'KeyK', key: 'k', ctrlKey: true }), true)).toEqual({ ok: true, keys: 'Ctrl + K' });
  });

  it('stores the Ctrl of Windows and Linux as the primary key', () => {
    expect(bindingFromEvent(press({ code: 'KeyK', key: 'k', ctrlKey: true }), false)).toEqual({ ok: true, keys: 'Cmd + K' });
    expect(
      bindingFromEvent(press({ code: 'KeyK', key: 'k', ctrlKey: true, shiftKey: true, altKey: true }), false)
    ).toEqual({ ok: true, keys: 'Cmd + Alt + Shift + K' });
  });

  it('ignores a lone modifier', () => {
    expect(bindingFromEvent(press({ code: 'ControlLeft', key: 'Control', ctrlKey: true }), false)).toBeNull();
  });

  it('refuses a key without Cmd or Ctrl so typing is never taken', () => {
    for (const mac of [true, false]) {
      expect(refused(bindingFromEvent(press({ code: 'KeyK', key: 'k' }), mac)).reason).toMatch(/Ctrl|Cmd/);
      expect(refused(bindingFromEvent(press({ code: 'KeyK', key: 'K', shiftKey: true }), mac)).reason).toMatch(/Ctrl|Cmd/);
      expect(refused(bindingFromEvent(press({ code: 'KeyK', key: 'k', altKey: true }), mac)).reason).toMatch(/Ctrl|Cmd/);
    }
  });

  it('refuses the Windows key off macOS, where the system keeps it', () => {
    expect(refused(bindingFromEvent(press({ code: 'KeyK', key: 'k', metaKey: true }), false)).reason).toMatch(/Ctrl/);
  });

  it('refuses the editing keys, which would break copy and paste', () => {
    for (const letter of ['C', 'V', 'X', 'A', 'Z']) {
      const result = bindingFromEvent(
        press({ code: `Key${letter}`, key: letter.toLowerCase(), ctrlKey: true }),
        false
      );
      expect(refused(result).reason).toContain('editing');
    }
  });

  it('refuses a plus key, which cannot be stored', () => {
    expect(refused(bindingFromEvent(press({ code: 'Equal', key: '+', ctrlKey: true, shiftKey: true }), false)).reason).toMatch(
      /cannot/
    );
  });
});

describe('rebindWindowShortcut', () => {
  it('changes only the chosen action', () => {
    const next = ok(rebindWindowShortcut(DEFAULT_WINDOW_SHORTCUTS, 'go-home', 'Cmd + H', false)).shortcuts;

    expect(keysOf(next, 'go-home')).toBe('Cmd + H');
    expect(keysOf(next, 'go-dictionary')).toBe('Cmd + 2');
    expect(keysOf(DEFAULT_WINDOW_SHORTCUTS, 'go-home')).toBe('Cmd + 1');
  });

  it('refuses keys another action already has and says which', () => {
    const result = refused(rebindWindowShortcut(DEFAULT_WINDOW_SHORTCUTS, 'go-home', 'Cmd + 2', false));

    expect(result.reason).toBe('Ctrl + 2 is already used by Go to Dictionary.');
    expect(rebindWindowShortcut(DEFAULT_WINDOW_SHORTCUTS, 'go-home', 'Cmd + 2', true)).toEqual({
      ok: false,
      reason: 'Cmd + 2 is already used by Go to Dictionary.',
    });
  });

  it('treats Ctrl and Cmd as the same keys off macOS', () => {
    const result = refused(rebindWindowShortcut(DEFAULT_WINDOW_SHORTCUTS, 'go-home', 'Ctrl + 2', false));

    expect(result.reason).toContain('Go to Dictionary');
  });

  it('keeps Cmd and Ctrl apart on macOS', () => {
    const next = ok(rebindWindowShortcut(DEFAULT_WINDOW_SHORTCUTS, 'go-home', 'Ctrl + 2', true)).shortcuts;

    expect(keysOf(next, 'go-home')).toBe('Ctrl + 2');
  });

  it('accepts the keys the action already has', () => {
    const next = ok(rebindWindowShortcut(DEFAULT_WINDOW_SHORTCUTS, 'go-home', 'Cmd + 1', false)).shortcuts;

    expect(next).toEqual(DEFAULT_WINDOW_SHORTCUTS);
  });

  it('refuses keys without Cmd or Ctrl', () => {
    const result = refused(rebindWindowShortcut(DEFAULT_WINDOW_SHORTCUTS, 'go-home', 'H', false));

    expect(result.reason).toMatch(/Ctrl/);
  });
});

describe('resetWindowShortcut', () => {
  it('brings back the default keys', () => {
    const changed = ok(rebindWindowShortcut(DEFAULT_WINDOW_SHORTCUTS, 'go-home', 'Cmd + H', false)).shortcuts;

    expect(ok(resetWindowShortcut(changed, 'go-home', false)).shortcuts).toEqual(DEFAULT_WINDOW_SHORTCUTS);
  });

  it('is refused while another action holds the default keys', () => {
    const moved = ok(rebindWindowShortcut(DEFAULT_WINDOW_SHORTCUTS, 'go-home', 'Cmd + H', false)).shortcuts;
    const taken = ok(rebindWindowShortcut(moved, 'go-dictionary', 'Cmd + 1', false)).shortcuts;

    expect(refused(resetWindowShortcut(taken, 'go-home', false)).reason).toContain('Go to Dictionary');
    expect(keysOf(taken, 'go-home')).toBe('Cmd + H');
  });
});

describe('persistence', () => {
  it('starts from the defaults when nothing is saved', () => {
    expect(loadWindowShortcuts(false)).toEqual(DEFAULT_WINDOW_SHORTCUTS);
  });

  it('keeps a saved change under its own key, apart from the web shortcuts', () => {
    const changed = ok(rebindWindowShortcut(DEFAULT_WINDOW_SHORTCUTS, 'export-all', 'Cmd + H', false)).shortcuts;

    saveWindowShortcuts(changed);

    expect(WINDOW_SHORTCUTS_KEY).toBe('dotanote_window_shortcuts');
    expect(WINDOW_SHORTCUTS_KEY).not.toBe('vnote_shortcuts');
    expect(localStorage.getItem('vnote_shortcuts')).toBeNull();
    expect(keysOf(loadWindowShortcuts(false), 'export-all')).toBe('Cmd + H');
    expect(keysOf(loadWindowShortcuts(false), 'open-file')).toBe('Cmd + O');
  });

  it.each(['{not json', 'null', '42', '"text"', '[1, 2]'])('falls back to the defaults for %s', (saved) => {
    localStorage.setItem(WINDOW_SHORTCUTS_KEY, saved);

    expect(loadWindowShortcuts(false)).toEqual(DEFAULT_WINDOW_SHORTCUTS);
  });

  it('ignores a saved entry that is unknown, unreadable or has no Cmd or Ctrl', () => {
    localStorage.setItem(
      WINDOW_SHORTCUTS_KEY,
      JSON.stringify({ 'go-home': 'H', 'go-dictionary': 7, 'go-settings': 'Cmd + V', nothing: 'Cmd + H', 'open-file': 'Cmd + H' })
    );

    const loaded = loadWindowShortcuts(false);

    expect(keysOf(loaded, 'go-home')).toBe('Cmd + 1');
    expect(keysOf(loaded, 'go-dictionary')).toBe('Cmd + 2');
    expect(keysOf(loaded, 'go-settings')).toBe('Cmd + ,');
    expect(keysOf(loaded, 'open-file')).toBe('Cmd + H');
    expect(loaded).toHaveLength(DEFAULT_WINDOW_SHORTCUTS.length);
  });

  it('never loads two actions on the same keys', () => {
    localStorage.setItem(WINDOW_SHORTCUTS_KEY, JSON.stringify({ 'open-file': 'Cmd + 2' }));

    const loaded = loadWindowShortcuts(false);
    const keys = loaded.map((shortcut) => shortcut.keys);

    expect(new Set(keys).size).toBe(keys.length);
    expect(keysOf(loaded, 'go-dictionary')).toBe('Cmd + 2');
  });

  it('keeps the new default of a panel action over an old stored binding on the same keys', () => {
    // Cmd + J is now the sidebar default; a stored binding of another action on it is the one dropped.
    localStorage.setItem(WINDOW_SHORTCUTS_KEY, JSON.stringify({ 'open-file': 'Cmd + J', 'export-all': 'Cmd + K' }));

    const loaded = loadWindowShortcuts(false);

    expect(keysOf(loaded, 'open-file')).toBe('Cmd + O');
    expect(keysOf(loaded, 'export-all')).toBe('Cmd + E');
    expect(keysOf(loaded, 'toggle-sidebar')).toBe('Cmd + J');
    expect(keysOf(loaded, 'toggle-panels')).toBe('Cmd + K');
  });

  it('keeps a stored binding that is free and lets the freed default stay unused', () => {
    // The old defaults B and I are plain keys now: a user who kept them stored still gets them.
    localStorage.setItem(WINDOW_SHORTCUTS_KEY, JSON.stringify({ 'toggle-sidebar': 'Cmd + B', 'toggle-stats': 'Cmd + I' }));

    const loaded = loadWindowShortcuts(false);

    expect(keysOf(loaded, 'toggle-sidebar')).toBe('Cmd + B');
    expect(keysOf(loaded, 'toggle-stats')).toBe('Cmd + I');
    expect(keysOf(loaded, 'toggle-panels')).toBe('Cmd + K');
  });

  it('refuses a stored swap of the panel keys, which would take a default another action holds', () => {
    localStorage.setItem(WINDOW_SHORTCUTS_KEY, JSON.stringify({ 'toggle-sidebar': 'Cmd + L', 'toggle-stats': 'Cmd + J' }));

    const loaded = loadWindowShortcuts(false);
    const keys = loaded.map((shortcut) => shortcut.keys);

    expect(new Set(keys).size).toBe(keys.length);
    expect(keysOf(loaded, 'toggle-sidebar')).toBe('Cmd + J');
    expect(keysOf(loaded, 'toggle-stats')).toBe('Cmd + L');
  });
});
