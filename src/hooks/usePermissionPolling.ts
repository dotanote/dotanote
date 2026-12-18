import { useCallback, useEffect, useState } from 'react';

import { getDesktopBridge } from '../services/engines/desktopBridge';
import { DesktopPermissions } from '../types';

export type PermissionKind = 'microphone' | 'accessibility';

export interface PermissionPolling {
  permissions: DesktopPermissions | null;
  /** Kinds the user was sent to System Settings for and that are not allowed yet. */
  waiting: PermissionKind[];
  allow: (kind: PermissionKind) => Promise<void>;
}

/** True once the microphone is allowed, or when the system has no such permission. */
export function microphoneAllowed(permissions: DesktopPermissions | null): boolean {
  return permissions?.microphone === 'granted' || permissions?.microphone === 'not-applicable';
}

/**
 * The permissions, asked again every second while the component is on screen.
 *
 * The user grants them in System Settings, outside the window, so there is no
 * event to wait for.
 */
export function usePermissionPolling(intervalMs = 1000): PermissionPolling {
  const [permissions, setPermissions] = useState<DesktopPermissions | null>(null);
  const [asked, setAsked] = useState<PermissionKind[]>([]);

  useEffect(() => {
    const bridge = getDesktopBridge();
    if (typeof bridge?.getPermissions !== 'function') return;

    let cancelled = false;
    const read = () => {
      bridge
        .getPermissions?.()
        .then((state) => {
          if (!cancelled) setPermissions(state);
        })
        .catch(() => undefined);
    };

    read();
    const timer = window.setInterval(read, intervalMs);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [intervalMs]);

  const allow = useCallback(async (kind: PermissionKind) => {
    const bridge = getDesktopBridge();
    if (typeof bridge?.openPermissionSettings !== 'function') return;

    setAsked((previous) => (previous.includes(kind) ? previous : [...previous, kind]));
    try {
      setPermissions(await bridge.openPermissionSettings(kind));
    } catch {
      // The next poll shows where the permission stands.
    }
  }, []);

  const waiting = asked.filter((kind) =>
    kind === 'microphone' ? !microphoneAllowed(permissions) : permissions?.accessibility !== true
  );

  return { permissions, waiting, allow };
}
