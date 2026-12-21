const FUNCTION_KEY = /^F([1-9]|1\d|2[0-4])$/;
const LETTER = /^Key([A-Z])$/;
const DIGIT = /^Digit([0-9])$/;

interface KeyEventLike {
  code: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}

/** The Electron name of the physical key, or null when Electron has none. */
function keyName(code: string): string | null {
  if (code === 'Space') return 'Space';
  if (FUNCTION_KEY.test(code)) return code;

  return LETTER.exec(code)?.[1] ?? DIGIT.exec(code)?.[1] ?? null;
}

/**
 * Turns a key press into an Electron accelerator.
 *
 * The key comes from `code`, not `key`, because Option changes the character
 * a key types. Returns null for presses that cannot be a global shortcut: a
 * modifier alone, a key Electron cannot name, or a plain key that would steal
 * normal typing in every app.
 */
export function acceleratorFromKeyEvent(event: KeyEventLike): string | null {
  const key = keyName(event.code);
  if (!key) return null;

  const isFunctionKey = FUNCTION_KEY.test(key);
  if (!isFunctionKey && !event.metaKey && !event.ctrlKey && !event.altKey) return null;

  const parts: string[] = [];
  if (event.metaKey) parts.push('Command');
  if (event.ctrlKey) parts.push('Control');
  if (event.altKey) parts.push('Alt');
  if (event.shiftKey) parts.push('Shift');
  parts.push(key);

  return parts.join('+');
}

/** Not an Electron accelerator: the Windows helper reports a lone tap of the key. */
export const RIGHT_ALT_ACCELERATOR = 'RightAlt';

const MODIFIER_LABELS: Record<string, string> = {
  CommandOrControl: 'Cmd',
  Command: 'Cmd',
  Control: 'Ctrl',
  Alt: 'Option',
};

/** The accelerator as the macOS labels of its keys, for example `Cmd + Shift + Space`. */
export function formatAccelerator(accelerator: string): string {
  if (accelerator === RIGHT_ALT_ACCELERATOR) return 'Right Alt';

  return accelerator
    .split('+')
    .map((part) => MODIFIER_LABELS[part] ?? part)
    .join(' + ');
}
