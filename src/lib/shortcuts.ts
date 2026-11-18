/**
 * Keyboard shortcuts of the app.
 *
 * A shortcut is stored as text, e.g. `Cmd + J`, and may list alternatives
 * separated by ` / `. `Cmd` is the primary modifier: Cmd on macOS and Ctrl on
 * the other platforms, so one stored list works everywhere.
 */

export type ShortcutId = 'rec' | 'ptt' | 'side' | 'dash' | 'focus' | 'settings' | 'magic';

export interface Shortcut {
  id: ShortcutId;
  label: string;
  keys: string;
}

export const DEFAULT_SHORTCUTS: Shortcut[] = [
  { id: 'rec', label: 'Start/Stop Recording', keys: 'Ctrl + Space' },
  { id: 'ptt', label: 'Push to Talk (hold)', keys: 'Alt + Z' },
  { id: 'side', label: 'Toggle Sidebar', keys: 'Cmd + J' },
  { id: 'dash', label: 'Toggle Dashboard', keys: 'Cmd + L' },
  { id: 'focus', label: 'Focus Mode (Toggle Panels)', keys: 'Cmd + K' },
  { id: 'settings', label: 'Open Settings', keys: 'Cmd + P / Cmd + ,' },
  { id: 'magic', label: 'Open Magic Formats', keys: 'Cmd + N' },
];

const STORAGE_KEY = 'vnote_shortcuts';

/** The parts of a keyboard event a shortcut is compared with. */
export type KeyPress = Pick<
  KeyboardEvent,
  'key' | 'code' | 'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey'
>;

const MODIFIERS = ['Cmd', 'Ctrl', 'Alt', 'Shift'] as const;
type Modifier = (typeof MODIFIERS)[number];

interface Combo {
  modifiers: Set<Modifier>;
  key: string;
}

function parseCombo(text: string): Combo | null {
  const parts = text
    .split('+')
    .map((part) => part.trim())
    .filter(Boolean);
  // A `+` key would be split away; a combo always ends with its main key.
  const key = parts.pop();
  if (!key) return null;

  const modifiers = new Set<Modifier>();
  for (const part of parts) {
    if (!(MODIFIERS as readonly string[]).includes(part)) return null;
    modifiers.add(part as Modifier);
  }
  return { modifiers, key };
}

function parseKeys(keys: string): Combo[] {
  return keys
    .split(' / ')
    .map(parseCombo)
    .filter((combo): combo is Combo => combo !== null);
}

/**
 * Whether the physical key is the main key of a shortcut.
 *
 * Letters and digits are compared by `code`: with Option held, macOS turns
 * Z into Ω, but the physical key is still `KeyZ`.
 */
function isMainKey(event: Pick<KeyPress, 'key' | 'code'>, key: string): boolean {
  if (key === 'Space') return event.code === 'Space' || event.key === ' ';
  if (/^[A-Z]$/.test(key)) return event.code === `Key${key}`;
  if (/^[0-9]$/.test(key)) return event.code === `Digit${key}`;
  return event.key.toLowerCase() === key.toLowerCase();
}

function matchesCombo(event: KeyPress, combo: Combo, isMac: boolean): boolean {
  const wantMeta = isMac && combo.modifiers.has('Cmd');
  const wantCtrl = combo.modifiers.has('Ctrl') || (!isMac && combo.modifiers.has('Cmd'));

  return (
    event.metaKey === wantMeta &&
    event.ctrlKey === wantCtrl &&
    event.altKey === combo.modifiers.has('Alt') &&
    event.shiftKey === combo.modifiers.has('Shift') &&
    isMainKey(event, combo.key)
  );
}

/** Whether a key press triggers the shortcut, with exactly its modifiers. */
export function matchesShortcut(event: KeyPress, keys: string, isMac: boolean): boolean {
  return parseKeys(keys).some((combo) => matchesCombo(event, combo, isMac));
}

const MODIFIER_KEYS: Record<Modifier, string[]> = {
  Cmd: ['Meta', 'Control'],
  Ctrl: ['Control'],
  Alt: ['Alt'],
  Shift: ['Shift'],
};

/**
 * Whether releasing this key ends a held shortcut: its main key or any of its
 * modifiers, so letting go of Option first also stops push to talk.
 */
export function releasesShortcut(event: Pick<KeyPress, 'key' | 'code'>, keys: string): boolean {
  return parseKeys(keys).some(
    (combo) =>
      isMainKey(event, combo.key) ||
      [...combo.modifiers].some((modifier) => MODIFIER_KEYS[modifier].includes(event.key))
  );
}

/** The stored text of the key press the user made, or null for a lone modifier. */
export function keysFromEvent(event: KeyPress): string | null {
  if (['Control', 'Alt', 'Shift', 'Meta'].includes(event.key)) return null;

  const parts: string[] = [];
  if (event.metaKey) parts.push('Cmd');
  if (event.ctrlKey) parts.push('Ctrl');
  if (event.altKey) parts.push('Alt');
  if (event.shiftKey) parts.push('Shift');

  const letter = /^Key([A-Z])$/.exec(event.code)?.[1];
  const digit = /^Digit([0-9])$/.exec(event.code)?.[1];
  const key =
    event.key === ' '
      ? 'Space'
      : (letter ?? digit ?? (event.key.length === 1 ? event.key.toUpperCase() : event.key));
  parts.push(key);

  return parts.join(' + ');
}

/** The keys as the user of this platform reads them. */
export function displayKeys(keys: string, isMac: boolean): string {
  return isMac ? keys : keys.replace(/\bCmd\b/g, 'Ctrl');
}

function storedKeys(value: unknown): Map<string, string> {
  const keys = new Map<string, string>();
  if (!Array.isArray(value)) return keys;

  for (const entry of value) {
    if (typeof entry !== 'object' || entry === null) continue;
    const candidate = entry as Record<string, unknown>;
    if (typeof candidate.id === 'string' && typeof candidate.keys === 'string') {
      keys.set(candidate.id, candidate.keys);
    }
  }
  return keys;
}

/**
 * The shortcuts of the user: the defaults with the keys they changed.
 *
 * A list saved by an older version keeps its edits and gains the shortcuts
 * added since; labels always come from the defaults.
 */
export function loadShortcuts(): Shortcut[] {
  const saved = localStorage.getItem(STORAGE_KEY);
  if (!saved) return DEFAULT_SHORTCUTS;

  try {
    const keys = storedKeys(JSON.parse(saved));
    return DEFAULT_SHORTCUTS.map((shortcut) => ({
      ...shortcut,
      keys: keys.get(shortcut.id) ?? shortcut.keys,
    }));
  } catch {
    // A stored value that cannot be read must not break the shortcuts.
    return DEFAULT_SHORTCUTS;
  }
}

export function saveShortcuts(shortcuts: Shortcut[]): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(shortcuts));
}

/** The keys of one shortcut in a list. */
export function keysOf(shortcuts: Shortcut[], id: ShortcutId): string {
  return (
    shortcuts.find((shortcut) => shortcut.id === id)?.keys ??
    DEFAULT_SHORTCUTS.find((shortcut) => shortcut.id === id)?.keys ??
    ''
  );
}
