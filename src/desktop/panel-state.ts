export type Panel = 'sidebar' | 'stats';

const KEYS: Record<Panel, string> = {
  sidebar: 'dotanote_sidebar_open',
  stats: 'dotanote_stats_open',
};

/** Both side panels start open; only a stored `false` closes one, so a corrupt value reads as open. */
export function loadPanelOpen(panel: Panel): boolean {
  return localStorage.getItem(KEYS[panel]) !== 'false';
}

export function savePanelOpen(panel: Panel, open: boolean): void {
  localStorage.setItem(KEYS[panel], String(open));
}
