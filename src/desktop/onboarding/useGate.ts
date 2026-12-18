import { useEffect, useRef, useState } from 'react';

import { AppSettings } from '../../hooks/useAppSettings';
import { getDesktopBridge } from '../../services/engines/desktopBridge';
import { DesktopModelCatalog, DesktopPermissions } from '../../types';
import { GateScreen, decideGate, permissionsMissing, shouldAutoComplete } from './gate';

interface GateOptions {
  app: AppSettings;
  catalog: DesktopModelCatalog | null;
  historyCount: number;
}

/**
 * Chooses what the window shows at start, once: the assistant for a new user,
 * the permissions screen for a user who lost one, or the app.
 *
 * Both checks look at the state of the first start only. A permission revoked
 * later does not bring the screen back, and a model installed or a note kept
 * while the assistant runs does not end it.
 */
export function useGate({ app, catalog, historyCount }: GateOptions) {
  const completed = app.settings?.onboardingCompleted;
  const [autoChecked, setAutoChecked] = useState(false);
  const [permissionsAtStart, setPermissionsAtStart] = useState<DesktopPermissions | 'unavailable' | null>(
    () => (typeof getDesktopBridge()?.getPermissions === 'function' ? null : 'unavailable')
  );
  const [missingAtStart, setMissingAtStart] = useState<boolean | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const autoCompleting = useRef(false);

  useEffect(() => {
    const bridge = getDesktopBridge();
    if (typeof bridge?.getPermissions !== 'function') return;

    let cancelled = false;
    bridge
      .getPermissions()
      .then((state) => {
        if (!cancelled) setPermissionsAtStart(state);
      })
      .catch(() => {
        if (!cancelled) setPermissionsAtStart('unavailable');
      });

    return () => {
      cancelled = true;
    };
  }, []);

  if (missingAtStart === null && app.loaded && permissionsAtStart !== null) {
    setMissingAtStart(
      completed === true && permissionsAtStart !== 'unavailable' && permissionsMissing(permissionsAtStart)
    );
  }

  // The existing-user rule runs once, so "Run setup again" is never undone by it.
  const ready = app.loaded && completed === false && catalog !== null;
  const auto = ready && shouldAutoComplete({ catalog, historyCount });
  if (!autoChecked && app.loaded && (completed !== false || (ready && !auto))) {
    setAutoChecked(true);
  }

  const { update } = app;
  useEffect(() => {
    if (!auto || autoChecked || autoCompleting.current) return;

    autoCompleting.current = true;
    void update({ onboardingCompleted: true }).finally(() => setAutoChecked(true));
  }, [auto, autoChecked, update]);

  const screen: GateScreen = decideGate({
    settingsReady: app.loaded,
    onboardingCompleted: completed,
    autoChecked,
    permissionsMissingAtStart: missingAtStart,
    permissionsDismissed: dismissed,
  });

  return { screen, dismissPermissions: () => setDismissed(true) };
}
