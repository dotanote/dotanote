import { describe, it, expect, beforeEach } from 'vitest';

import {
  DEFAULT_SHORTCUTS,
  displayKeys,
  keysFromEvent,
  loadShortcuts,
  matchesShortcut,
  releasesShortcut,
  saveShortcuts,
} from '../lib/shortcuts';

function key(
  init: Partial<Pick<KeyboardEvent, 'key' | 'code' | 'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey'>>
) {
  return {
    key: '',
    code: '',
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    ...init,
  };
}

beforeEach(() => {
  localStorage.clear();
});

describe('default shortcuts', () => {
  it('lists push to talk on Alt + Z', () => {
    expect(DEFAULT_SHORTCUTS.find((shortcut) => shortcut.id === 'ptt')).toEqual({
      id: 'ptt',
      label: 'Push to Talk (hold)',
      keys: 'Alt + Z',
    });
  });
});

describe('matching a key press', () => {
  it('does not treat Cmd + Z on macOS as push to talk', () => {
    expect(matchesShortcut(key({ key: 'z', code: 'KeyZ', metaKey: true }), 'Alt + Z', true)).toBe(
      false
    );
  });

  it('matches Option + Z on macOS even though the key types a symbol', () => {
    expect(matchesShortcut(key({ key: 'Ω', code: 'KeyZ', altKey: true }), 'Alt + Z', true)).toBe(
      true
    );
  });

  it('reads Cmd as Cmd on macOS and as Ctrl elsewhere', () => {
    const cmdJ = key({ key: 'j', code: 'KeyJ', metaKey: true });
    const ctrlJ = key({ key: 'j', code: 'KeyJ', ctrlKey: true });

    expect(matchesShortcut(cmdJ, 'Cmd + J', true)).toBe(true);
    expect(matchesShortcut(ctrlJ, 'Cmd + J', true)).toBe(false);
    expect(matchesShortcut(ctrlJ, 'Cmd + J', false)).toBe(true);
  });

  it('needs exactly the modifiers of the shortcut', () => {
    expect(
      matchesShortcut(
        key({ key: 'J', code: 'KeyJ', metaKey: true, shiftKey: true }),
        'Cmd + J',
        true
      )
    ).toBe(false);
  });

  it('matches Ctrl + Space', () => {
    expect(
      matchesShortcut(key({ key: ' ', code: 'Space', ctrlKey: true }), 'Ctrl + Space', true)
    ).toBe(true);
  });

  it('matches any of the alternatives of a shortcut', () => {
    const comma = key({ key: ',', code: 'Comma', metaKey: true });
    const p = key({ key: 'p', code: 'KeyP', metaKey: true });

    expect(matchesShortcut(comma, 'Cmd + P / Cmd + ,', true)).toBe(true);
    expect(matchesShortcut(p, 'Cmd + P / Cmd + ,', true)).toBe(true);
  });
});

describe('releasing a held shortcut', () => {
  it('ends when the main key or one of its modifiers is released', () => {
    expect(releasesShortcut(key({ key: 'z', code: 'KeyZ' }), 'Alt + Z')).toBe(true);
    expect(releasesShortcut(key({ key: 'Alt', code: 'AltLeft' }), 'Alt + Z')).toBe(true);
    expect(releasesShortcut(key({ key: 'x', code: 'KeyX' }), 'Alt + Z')).toBe(false);
  });
});

describe('recording a new shortcut', () => {
  it('names the physical key when Option changes the character', () => {
    expect(keysFromEvent(key({ key: 'Ω', code: 'KeyZ', altKey: true }))).toBe('Alt + Z');
  });

  it('waits while only a modifier is pressed', () => {
    expect(keysFromEvent(key({ key: 'Meta', code: 'MetaLeft', metaKey: true }))).toBeNull();
  });

  it('writes Space for the space bar', () => {
    expect(keysFromEvent(key({ key: ' ', code: 'Space', ctrlKey: true }))).toBe('Ctrl + Space');
  });
});

describe('showing a shortcut', () => {
  it('shows Cmd as Ctrl outside macOS', () => {
    expect(displayKeys('Cmd + P / Cmd + ,', false)).toBe('Ctrl + P / Ctrl + ,');
    expect(displayKeys('Cmd + P / Cmd + ,', true)).toBe('Cmd + P / Cmd + ,');
  });
});

describe('stored shortcuts', () => {
  it('keeps the edits of an older list and adds the new shortcuts', () => {
    localStorage.setItem(
      'vnote_shortcuts',
      JSON.stringify([
        { id: 'rec', label: 'Start/Stop Recording', keys: 'Ctrl + R' },
        { id: 'side', label: 'Toggle Sidebar', keys: 'Cmd + J' },
      ])
    );

    const shortcuts = loadShortcuts();

    expect(shortcuts.map((shortcut) => shortcut.id)).toEqual(
      DEFAULT_SHORTCUTS.map((shortcut) => shortcut.id)
    );
    expect(shortcuts.find((shortcut) => shortcut.id === 'rec')?.keys).toBe('Ctrl + R');
    expect(shortcuts.find((shortcut) => shortcut.id === 'ptt')?.keys).toBe('Alt + Z');
  });

  it('falls back to the defaults when the stored value cannot be read', () => {
    localStorage.setItem('vnote_shortcuts', '{broken');

    expect(loadShortcuts()).toEqual(DEFAULT_SHORTCUTS);
  });

  it('saves the list it is given', () => {
    const edited = DEFAULT_SHORTCUTS.map((shortcut) =>
      shortcut.id === 'magic' ? { ...shortcut, keys: 'Cmd + M' } : shortcut
    );

    saveShortcuts(edited);

    expect(loadShortcuts().find((shortcut) => shortcut.id === 'magic')?.keys).toBe('Cmd + M');
  });
});
