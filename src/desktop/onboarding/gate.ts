import { DesktopModelCatalog, DesktopPermissions } from '../../types';

export type GateScreen = 'loading' | 'assistant' | 'permissions' | 'app';

export interface GateInput {
  /** The app settings have been read, or could not be. */
  settingsReady: boolean;
  /** Undefined when the main process is older than the assistant: it never shows it. */
  onboardingCompleted: boolean | undefined;
  /** The check for a user who already has a model and a history is done. */
  autoChecked: boolean;
  /** Microphone or Accessibility missing when the app started; null while unknown. */
  permissionsMissingAtStart: boolean | null;
  permissionsDismissed: boolean;
}

/** What the window shows first: nothing yet, the assistant, the permissions screen or the app. */
export function decideGate(input: GateInput): GateScreen {
  if (!input.settingsReady) return 'loading';
  if (input.onboardingCompleted === undefined) return 'app';
  if (!input.onboardingCompleted) return input.autoChecked ? 'assistant' : 'loading';
  if (input.permissionsMissingAtStart === null) return 'loading';

  return input.permissionsMissingAtStart && !input.permissionsDismissed ? 'permissions' : 'app';
}

function hasInstalledModel(catalog: DesktopModelCatalog): boolean {
  return catalog.models.some((entry) => entry.status === 'installed' || entry.status === 'ready');
}

/**
 * A user who already has a model on this Mac and notes in the history used the
 * app before the assistant existed, so the first start marks onboarding as
 * completed instead of walking them through it.
 */
export function shouldAutoComplete({
  catalog,
  historyCount,
}: {
  catalog: DesktopModelCatalog;
  historyCount: number;
}): boolean {
  return hasInstalledModel(catalog) && historyCount > 0;
}

/** True when the microphone or Accessibility is known to be refused. */
export function permissionsMissing(permissions: DesktopPermissions): boolean {
  const microphoneMissing =
    permissions.microphone === 'denied' ||
    permissions.microphone === 'restricted' ||
    permissions.microphone === 'not-determined';

  return microphoneMissing || !permissions.accessibility;
}
