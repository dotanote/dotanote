/** Read when asked, not at load, so a window opened on another platform name is judged by what it reports. */
export function isMac(): boolean {
  return /Mac/i.test(navigator.platform ?? '') || /Mac/i.test(navigator.userAgent ?? '');
}

export function isWindows(): boolean {
  return /Win/i.test(navigator.platform ?? '') || /Windows/i.test(navigator.userAgent ?? '');
}
