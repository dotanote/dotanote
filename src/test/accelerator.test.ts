import { describe, it, expect } from 'vitest';

import { acceleratorFromKeyEvent, formatAccelerator } from '../lib/accelerator';

type KeyEventInit = Partial<
  Pick<KeyboardEvent, 'code' | 'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey'>
>;

function press(init: KeyEventInit) {
  return {
    code: '',
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    ...init,
  };
}

describe('acceleratorFromKeyEvent', () => {
  it('builds the accelerator with the modifiers in a fixed order', () => {
    const event = press({
      code: 'Space',
      metaKey: true,
      ctrlKey: true,
      altKey: true,
      shiftKey: true,
    });

    expect(acceleratorFromKeyEvent(event)).toBe('Command+Control+Alt+Shift+Space');
  });

  it('names letters and digits from the physical key', () => {
    expect(acceleratorFromKeyEvent(press({ code: 'KeyA', metaKey: true }))).toBe('Command+A');
    expect(acceleratorFromKeyEvent(press({ code: 'Digit5', ctrlKey: true }))).toBe('Control+5');
  });

  it('ignores the character an Option press produces', () => {
    const event = { ...press({ code: 'KeyK', altKey: true }), key: 'k-with-accent' };

    expect(acceleratorFromKeyEvent(event)).toBe('Alt+K');
  });

  it('accepts function keys alone and with modifiers', () => {
    expect(acceleratorFromKeyEvent(press({ code: 'F5' }))).toBe('F5');
    expect(acceleratorFromKeyEvent(press({ code: 'F24', shiftKey: true }))).toBe('Shift+F24');
  });

  it('returns null for a modifier-only press', () => {
    expect(acceleratorFromKeyEvent(press({ code: 'MetaLeft', metaKey: true }))).toBeNull();
    expect(acceleratorFromKeyEvent(press({ code: 'ShiftLeft', shiftKey: true }))).toBeNull();
  });

  it('returns null for a key Electron has no name for', () => {
    expect(acceleratorFromKeyEvent(press({ code: 'Enter', metaKey: true }))).toBeNull();
    expect(acceleratorFromKeyEvent(press({ code: 'F25', metaKey: true }))).toBeNull();
    expect(acceleratorFromKeyEvent(press({ code: '', metaKey: true }))).toBeNull();
  });

  it('returns null for a plain key without Command, Control or Alt', () => {
    expect(acceleratorFromKeyEvent(press({ code: 'KeyA' }))).toBeNull();
    expect(acceleratorFromKeyEvent(press({ code: 'Space', shiftKey: true }))).toBeNull();
  });
});

describe('formatAccelerator', () => {
  it('writes the macOS names of the modifiers', () => {
    expect(formatAccelerator('CommandOrControl+Shift+Space')).toBe('Cmd + Shift + Space');
    expect(formatAccelerator('Command+Control+Alt+K')).toBe('Cmd + Ctrl + Option + K');
  });

  it('writes the Fn key as it is', () => {
    expect(formatAccelerator('Fn')).toBe('Fn');
  });

  it('writes right Alt with a space', () => {
    expect(formatAccelerator('RightAlt')).toBe('Right Alt');
  });

  it('leaves the key as it is', () => {
    expect(formatAccelerator('Control+F5')).toBe('Ctrl + F5');
  });
});

describe('formatAccelerator on Windows and Linux', () => {
  it('writes Ctrl and Alt, never Cmd or Option', () => {
    expect(formatAccelerator('CommandOrControl+Shift+Space', false)).toBe('Ctrl + Shift + Space');
    expect(formatAccelerator('Control+Alt+K', false)).toBe('Ctrl + Alt + K');
    expect(formatAccelerator('Alt+F5', false)).toBe('Alt + F5');
  });

  it('never writes Cmd or Option for any modifier', () => {
    const label = formatAccelerator('Command+CommandOrControl+Control+Alt+Shift+K', false);

    expect(label).not.toMatch(/Cmd|Option/);
    expect(label).toBe('Meta + Ctrl + Ctrl + Alt + Shift + K');
  });

  it('writes Fn, right Alt and plain keys as on macOS', () => {
    expect(formatAccelerator('Fn', false)).toBe('Fn');
    expect(formatAccelerator('RightAlt', false)).toBe('Right Alt');
    expect(formatAccelerator('F5', false)).toBe('F5');
  });
});

describe('formatAccelerator on macOS', () => {
  it('keeps the labels it always had when macOS is asked for', () => {
    expect(formatAccelerator('CommandOrControl+Shift+Space', true)).toBe('Cmd + Shift + Space');
    expect(formatAccelerator('Command+Control+Alt+K', true)).toBe('Cmd + Ctrl + Option + K');
    expect(formatAccelerator('RightAlt', true)).toBe('Right Alt');
  });
});
