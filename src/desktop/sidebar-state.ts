const SETTINGS_OPEN_KEY = 'dotanote_settings_open';

/** The Settings group of the sidebar starts open. */
export function loadSettingsOpen(): boolean {
  return localStorage.getItem(SETTINGS_OPEN_KEY) !== 'false';
}

export function saveSettingsOpen(open: boolean): void {
  localStorage.setItem(SETTINGS_OPEN_KEY, String(open));
}
