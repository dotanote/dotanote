import { beforeEach, describe, expect, it } from 'vitest';

import { loadPanelOpen, savePanelOpen } from '../desktop/panel-state';

beforeEach(() => localStorage.clear());

describe.each([
  ['sidebar', 'dotanote_sidebar_open'],
  ['stats', 'dotanote_stats_open'],
] as const)('%s panel state', (panel, key) => {
  it('starts open when nothing is saved', () => {
    expect(loadPanelOpen(panel)).toBe(true);
  });

  it('remembers a closed panel and an open one again', () => {
    savePanelOpen(panel, false);
    expect(localStorage.getItem(key)).toBe('false');
    expect(loadPanelOpen(panel)).toBe(false);

    savePanelOpen(panel, true);
    expect(localStorage.getItem(key)).toBe('true');
    expect(loadPanelOpen(panel)).toBe(true);
  });

  it.each(['', 'null', '0', 'no', '{"open":false}', 'FALSE'])('falls back to open for the corrupt value %j', (value) => {
    localStorage.setItem(key, value);

    expect(loadPanelOpen(panel)).toBe(true);
  });
});

describe('panel state', () => {
  it('keeps each panel apart from the other and from the Settings group', () => {
    savePanelOpen('sidebar', false);

    expect(loadPanelOpen('stats')).toBe(true);
    expect(localStorage.getItem('dotanote_settings_open')).toBeNull();
  });
});
