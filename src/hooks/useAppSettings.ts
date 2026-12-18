import { useCallback, useEffect, useState } from 'react';

import { getDesktopBridge } from '../services/engines/desktopBridge';
import { AppSettingsPatch, AppSettingsState } from '../types';

export interface SettingsMessage {
  kind: 'error' | 'warning';
  text: string;
}

export interface AppSettings {
  settings: AppSettingsState | null;
  /** The first read finished, whether or not it gave settings. */
  loaded: boolean;
  /** Resolves to true when the main process accepted the change. */
  update: (patch: AppSettingsPatch) => Promise<boolean>;
  message: SettingsMessage | null;
}

/**
 * The dictation preferences of the main process.
 *
 * The main process owns the values and also changes them from the menu bar,
 * so this mirrors what it returns instead of keeping its own copy: a refused
 * change leaves the previous value on screen.
 */
export function useAppSettings(): AppSettings {
  const [settings, setSettings] = useState<AppSettingsState | null>(null);
  const [message, setMessage] = useState<SettingsMessage | null>(null);
  const [loaded, setLoaded] = useState(() => typeof getDesktopBridge()?.getAppSettings !== 'function');

  useEffect(() => {
    const bridge = getDesktopBridge();
    if (typeof bridge?.getAppSettings !== 'function') return;

    let cancelled = false;
    bridge
      .getAppSettings()
      .then((state) => {
        if (!cancelled) setSettings(state);
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setLoaded(true);
      });
    const unsubscribe = bridge.onAppSettingsChanged?.((state) => setSettings(state));

    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, []);

  const update = useCallback(async (patch: AppSettingsPatch) => {
    const bridge = getDesktopBridge();
    if (typeof bridge?.updateAppSettings !== 'function') return false;

    try {
      const result = await bridge.updateAppSettings(patch);
      setSettings(result.settings);
      if (result.error) setMessage({ kind: 'error', text: result.error });
      else if (result.warning) setMessage({ kind: 'warning', text: result.warning });
      else setMessage(null);
      return !result.error;
    } catch {
      setMessage({ kind: 'error', text: 'The setting could not be changed.' });
      return false;
    }
  }, []);

  return { settings, loaded, update, message };
}
