import { getDesktopBridge } from '../services/engines/desktopBridge';

/**
 * Puts text on the clipboard through the main process.
 *
 * The window is usually not the focused page, and the page's own clipboard
 * API fails then and copies nothing. The browser API is only the fallback for
 * a preload that predates the copy call.
 */
export async function copyText(text: string): Promise<void> {
  const bridge = getDesktopBridge();
  if (typeof bridge?.copyText === 'function') {
    await bridge.copyText(text);
    return;
  }

  await navigator.clipboard.writeText(text);
}
