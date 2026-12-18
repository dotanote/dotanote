const EXPERIMENTAL_KEY = 'dotanote_experimental_cloud';

/** The cloud features are off until the user turns them on in Advanced. */
export function loadExperimentalCloud(): boolean {
  return localStorage.getItem(EXPERIMENTAL_KEY) === 'true';
}

export function saveExperimentalCloud(enabled: boolean): void {
  localStorage.setItem(EXPERIMENTAL_KEY, String(enabled));
}
