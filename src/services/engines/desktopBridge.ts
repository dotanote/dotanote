import { DesktopBridge } from '../../types';

/**
 * Access to the Electron preload bridge (task T5.1).
 *
 * The bridge only exists in the desktop build. In the web build `window` has
 * no `dotanoteDesktop`, so every caller can keep the current cloud-only
 * behaviour (S12).
 */
export function getDesktopBridge(): DesktopBridge | null {
  if (typeof window === 'undefined') {
    return null;
  }

  return window.dotanoteDesktop ?? null;
}

/** True when the app runs inside the Electron shell. */
export function isDesktopApp(): boolean {
  return getDesktopBridge() !== null;
}
