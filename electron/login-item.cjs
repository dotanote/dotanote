'use strict';

/**
 * What to tell the system about launching at login.
 *
 * Only an installed macOS app is registered: the repository build runs as
 * Electron itself, so registering it would start a bare Electron at login.
 */
function planLoginItem({ openAtLogin, platform, isPackaged }) {
  if (platform !== 'darwin') {
    return { apply: false, note: 'Open at login is only available on macOS.' };
  }
  if (!isPackaged) {
    return {
      apply: false,
      note: 'Open at login only works in the installed app, not when running from the repository.',
    };
  }

  return { apply: true, settings: { openAtLogin, openAsHidden: true } };
}

/** The macOS login item behind the "Open at login" setting. Electron's `app` is injected. */
function createLoginItem({ app, platform, isPackaged }) {
  function apply(openAtLogin) {
    const plan = planLoginItem({ openAtLogin, platform, isPackaged });
    if (!plan.apply) {
      return { applied: false, note: plan.note };
    }

    try {
      app.setLoginItemSettings(plan.settings);
    } catch (error) {
      return {
        applied: false,
        note: `Open at login could not be changed: ${error?.message ?? 'unknown error'}.`,
      };
    }

    return { applied: true };
  }

  /** The system is the truth: the user can also change the login item in System Settings. */
  function effective(stored) {
    if (!planLoginItem({ openAtLogin: stored, platform, isPackaged }).apply) {
      return stored;
    }

    try {
      return app.getLoginItemSettings().openAtLogin === true;
    } catch {
      return stored;
    }
  }

  return { apply, effective };
}

module.exports = { createLoginItem, planLoginItem };
