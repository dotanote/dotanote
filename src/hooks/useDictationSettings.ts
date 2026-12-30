import { useCallback, useEffect, useState } from 'react';

import { getDesktopBridge } from '../services/engines/desktopBridge';
import { DesktopPermissions, DictationSettingsState, ShortcutMode } from '../types';

export interface DictationSettingsPatch {
  accelerator?: string;
  pasteIntoFocusedApp?: boolean;
  shortcutMode?: ShortcutMode;
}

export interface DictationSettings {
  settings: DictationSettingsState | null;
  update: (patch: DictationSettingsPatch) => Promise<void>;
  error: string | null;
  clearError: () => void;
}

/** The global shortcut and paste choice; a rejected change leaves the old values shown. */
export function useDictationSettings(): DictationSettings {
  const [settings, setSettings] = useState<DictationSettingsState | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const bridge = getDesktopBridge();
    if (typeof bridge?.getDictationSettings !== 'function') return;

    let cancelled = false;
    // A push that arrives first is newer than the answer to the first request.
    let pushed = false;
    const unsubscribe = bridge.onDictationSettings?.((state) => {
      pushed = true;
      setSettings(state);
    });
    bridge
      .getDictationSettings()
      .then((state) => {
        if (!cancelled && !pushed) setSettings(state);
      })
      .catch(() => undefined);

    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, []);

  const update = useCallback(async (patch: DictationSettingsPatch) => {
    const bridge = getDesktopBridge();
    if (typeof bridge?.updateDictationSettings !== 'function') return;

    try {
      const result = await bridge.updateDictationSettings(patch);
      setSettings(result.settings);
      setError(result.error ?? null);
    } catch {
      setError('The setting could not be changed.');
    }
  }, []);

  const clearError = useCallback(() => setError(null), []);

  return { settings, update, error, clearError };
}

export interface Permissions {
  permissions: DesktopPermissions | null;
  open: (kind: 'microphone' | 'accessibility') => Promise<void>;
}

/**
 * The Microphone and Accessibility state. The user grants them in System
 * Settings, so coming back to the window is the moment they may have changed.
 */
export function usePermissions(): Permissions {
  const [permissions, setPermissions] = useState<DesktopPermissions | null>(null);

  const refresh = useCallback(() => {
    const bridge = getDesktopBridge();
    if (typeof bridge?.getPermissions !== 'function') return Promise.resolve();

    return bridge
      .getPermissions()
      .then(setPermissions)
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    const handleFocus = () => void refresh();
    handleFocus();
    window.addEventListener('focus', handleFocus);
    return () => window.removeEventListener('focus', handleFocus);
  }, [refresh]);

  const open = useCallback(
    async (kind: 'microphone' | 'accessibility') => {
      const bridge = getDesktopBridge();
      if (typeof bridge?.openPermissionSettings !== 'function') return;

      try {
        setPermissions(await bridge.openPermissionSettings(kind));
      } catch {
        await refresh();
      }
    },
    [refresh]
  );

  return { permissions, open };
}
