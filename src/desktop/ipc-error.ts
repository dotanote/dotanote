/**
 * The reason a main-process call gave.
 *
 * Electron puts the channel in front of the message, so only the part after
 * the last "Error: " is shown.
 */
export function ipcFailureMessage(failure: unknown, fallback: string): string {
  const raw = failure instanceof Error ? failure.message : typeof failure === 'string' ? failure : '';
  const marker = 'Error: ';
  const index = raw.lastIndexOf(marker);
  const message = index >= 0 ? raw.slice(index + marker.length) : raw;

  return message || fallback;
}
