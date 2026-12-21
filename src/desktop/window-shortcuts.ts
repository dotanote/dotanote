import { useEffect, useRef, useState } from 'react';

import { KeyPress, displayKeys, keysFromEvent, matchesShortcut } from '../lib/shortcuts';
import { isMac } from './platform';

/**
 * Shortcuts that work while the dotanote window is focused. They are stored as
 * the text of `src/lib/shortcuts.ts` (`Cmd + O`), where `Cmd` is the primary
 * key: Cmd on macOS and Ctrl elsewhere. They are kept apart from the web app's.
 */

export type WindowActionId =
  | 'open-file'
  | 'export-all'
  | 'go-home'
  | 'go-dictionary'
  | 'go-settings'
  | 'toggle-sidebar'
  | 'toggle-panels'
  | 'toggle-stats';

export interface WindowShortcut {
  id: WindowActionId;
  label: string;
  keys: string;
}

export const DEFAULT_WINDOW_SHORTCUTS: WindowShortcut[] = [
  { id: 'open-file', label: 'Transcribe a file', keys: 'Cmd + O' },
  { id: 'export-all', label: 'Export all', keys: 'Cmd + E' },
  { id: 'go-home', label: 'Go to Home', keys: 'Cmd + 1' },
  { id: 'go-dictionary', label: 'Go to Dictionary', keys: 'Cmd + 2' },
  { id: 'go-settings', label: 'Go to Settings', keys: 'Cmd + ,' },
  { id: 'toggle-sidebar', label: 'Toggle sidebar', keys: 'Cmd + J' },
  { id: 'toggle-panels', label: 'Toggle both panels', keys: 'Cmd + K' },
  { id: 'toggle-stats', label: 'Toggle statistics', keys: 'Cmd + L' },
];

export const WINDOW_SHORTCUTS_KEY = 'dotanote_window_shortcuts';

// The project does not compile in strict mode, where `ok` alone would not narrow
// these unions; the optional `reason` lets a caller read it after checking `ok`.
export type ShortcutResult =
  | { ok: true; shortcuts: WindowShortcut[]; reason?: undefined }
  | { ok: false; reason: string };

export type Binding = { ok: true; keys: string; reason?: undefined } | { ok: false; reason: string };

const MODIFIER_ORDER = ['Cmd', 'Ctrl', 'Alt', 'Shift'];

/** Letters of the editing and window commands: taking them would break copy, paste and closing. */
const RESERVED_LETTERS = ['C', 'V', 'X', 'A', 'Z', 'Y', 'Q', 'W'];

const PRIMARY_MISSING = (mac: boolean) =>
  mac ? 'Use Cmd or Ctrl with the key, so typing is never taken.' : 'Use Ctrl with the key, so typing is never taken.';

/** Splits stored keys into modifiers and the main key; null when they are not one valid combo. */
function parse(keys: string): { modifiers: string[]; key: string } | null {
  const parts = keys.split(' + ');
  const key = parts.pop();
  if (!key || key.trim() !== key || MODIFIER_ORDER.includes(key) || key.includes(' / ')) return null;
  if (!parts.every((part) => MODIFIER_ORDER.includes(part)) || new Set(parts).size !== parts.length) return null;
  return { modifiers: parts, key };
}

/** Why the keys cannot be a shortcut of the window; null when they can. */
function problemWith(keys: string, mac: boolean): string | null {
  const combo = parse(keys);
  if (!combo) return 'These keys cannot be used.';
  const primary = combo.modifiers.includes('Cmd') || combo.modifiers.includes('Ctrl');
  if (!primary) return PRIMARY_MISSING(mac);
  if (RESERVED_LETTERS.includes(combo.key.toUpperCase())) {
    return 'That key is kept for editing text and closing the window.';
  }
  return null;
}

/**
 * The same text for the same keys: off macOS Ctrl and Cmd are one key, and the
 * modifiers come in a fixed order.
 */
function canonical(keys: string, mac: boolean): string {
  const combo = parse(keys);
  if (!combo) return keys;
  const modifiers = combo.modifiers.map((modifier) => (!mac && modifier === 'Ctrl' ? 'Cmd' : modifier));
  modifiers.sort((a, b) => MODIFIER_ORDER.indexOf(a) - MODIFIER_ORDER.indexOf(b));
  return [...modifiers, combo.key.toUpperCase()].join(' + ');
}

/** The keys as the user of this platform reads them: Cmd and Option on macOS, Ctrl and Alt elsewhere. */
export function displayWindowKeys(keys: string, mac: boolean): string {
  return mac ? keys.replace(/\bAlt\b/g, 'Option') : displayKeys(keys, false);
}

/** The text of the keys the user pressed, or why they cannot be a shortcut; null for a lone modifier. */
export function bindingFromEvent(event: KeyPress, mac: boolean): Binding | null {
  const stored = keysFromEvent(event);
  if (stored === null) return null;

  if (!mac && event.metaKey) return { ok: false, reason: PRIMARY_MISSING(false) };
  if (stored.endsWith('+')) return { ok: false, reason: 'That key cannot be used in a shortcut.' };

  const keys = canonical(stored, mac);
  const problem = problemWith(keys, mac);
  return problem ? { ok: false, reason: problem } : { ok: true, keys };
}

/** The action whose keys this key press made; null for a press that is not a shortcut. */
export function windowActionFor(
  event: KeyPress,
  shortcuts: WindowShortcut[],
  mac: boolean
): WindowActionId | null {
  return shortcuts.find((shortcut) => matchesShortcut(event, shortcut.keys, mac))?.id ?? null;
}

/** Gives an action new keys, unless they cannot be a shortcut or another action has them. */
export function rebindWindowShortcut(
  shortcuts: WindowShortcut[],
  id: WindowActionId,
  keys: string,
  mac: boolean
): ShortcutResult {
  const problem = problemWith(keys, mac);
  if (problem) return { ok: false, reason: problem };

  const wanted = canonical(keys, mac);
  const holder = shortcuts.find((shortcut) => shortcut.id !== id && canonical(shortcut.keys, mac) === wanted);
  if (holder) {
    return { ok: false, reason: `${displayWindowKeys(wanted, mac)} is already used by ${holder.label}.` };
  }

  return {
    ok: true,
    shortcuts: shortcuts.map((shortcut) => (shortcut.id === id ? { ...shortcut, keys: wanted } : shortcut)),
  };
}

export function defaultKeysOf(id: WindowActionId): string {
  return DEFAULT_WINDOW_SHORTCUTS.find((shortcut) => shortcut.id === id)?.keys ?? '';
}

/** Puts back the default keys, which another action may have taken meanwhile. */
export function resetWindowShortcut(
  shortcuts: WindowShortcut[],
  id: WindowActionId,
  mac: boolean
): ShortcutResult {
  return rebindWindowShortcut(shortcuts, id, defaultKeysOf(id), mac);
}

/**
 * The defaults with the keys the user changed. An entry that cannot be read,
 * is not allowed or would repeat the keys of another action keeps its default.
 */
export function loadWindowShortcuts(mac: boolean): WindowShortcut[] {
  const saved = localStorage.getItem(WINDOW_SHORTCUTS_KEY);
  if (!saved) return DEFAULT_WINDOW_SHORTCUTS;

  let stored: unknown;
  try {
    stored = JSON.parse(saved);
  } catch {
    return DEFAULT_WINDOW_SHORTCUTS;
  }
  if (typeof stored !== 'object' || stored === null || Array.isArray(stored)) return DEFAULT_WINDOW_SHORTCUTS;
  const entries = stored as Record<string, unknown>;

  // Defaults of untouched actions are placed first so an edit cannot take their keys.
  let result = DEFAULT_WINDOW_SHORTCUTS;
  for (const { id } of DEFAULT_WINDOW_SHORTCUTS) {
    const keys = entries[id];
    if (typeof keys !== 'string') continue;
    const next = rebindWindowShortcut(result, id, keys, mac);
    if (next.ok) result = next.shortcuts;
  }
  return result;
}

/** Saves only what differs from the defaults, so a later change of a default reaches the user. */
export function saveWindowShortcuts(shortcuts: WindowShortcut[]): void {
  const changed: Record<string, string> = {};
  for (const shortcut of shortcuts) {
    if (shortcut.keys !== defaultKeysOf(shortcut.id)) changed[shortcut.id] = shortcut.keys;
  }
  localStorage.setItem(WINDOW_SHORTCUTS_KEY, JSON.stringify(changed));
}

/** The shortcuts of the window, kept in the browser storage. */
export function useWindowShortcuts() {
  const [shortcuts, setShortcuts] = useState(() => loadWindowShortcuts(isMac()));

  const apply = (result: ShortcutResult): ShortcutResult => {
    if (result.ok) {
      setShortcuts(result.shortcuts);
      saveWindowShortcuts(result.shortcuts);
    }
    return result;
  };

  return {
    shortcuts,
    rebind: (id: WindowActionId, keys: string) => apply(rebindWindowShortcut(shortcuts, id, keys, isMac())),
    reset: (id: WindowActionId) => apply(resetWindowShortcut(shortcuts, id, isMac())),
  };
}

/** Whether something modal is on screen, where a shortcut that changes the page would confuse. */
function dialogOpen(): boolean {
  return document.querySelector('[aria-modal="true"]') !== null;
}

interface ListenerOptions {
  /** Off while the window shows something other than the app, such as the first-run assistant. */
  enabled: boolean;
  shortcuts: WindowShortcut[];
  onAction: (id: WindowActionId) => void;
}

/** Runs the action of a shortcut when its keys are pressed in the focused window. */
export function useWindowShortcutKeys({ enabled, shortcuts, onAction }: ListenerOptions): void {
  const latest = useRef(onAction);

  useEffect(() => {
    latest.current = onAction;
  });

  useEffect(() => {
    if (!enabled) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      // Capturing new keys stops the event before it reaches here; a prevented one is not ours either.
      if (event.defaultPrevented || event.repeat || event.isComposing || dialogOpen()) return;

      const action = windowActionFor(event, shortcuts, isMac());
      if (!action) return;

      event.preventDefault();
      latest.current(action);
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [enabled, shortcuts]);
}
