import { act, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DesktopApp } from '../desktop/DesktopApp';
import { WINDOW_SHORTCUTS_KEY } from '../desktop/window-shortcuts';
import { FakeDesktop, installDesktop, removeDesktop } from './desktop-fixtures';

const SIDEBAR_KEY = 'dotanote_sidebar_open';
const STATS_KEY = 'dotanote_stats_open';

// The whole suite loads the machine; the default second is too tight for a window that mounts many pages.
configure({ asyncUtilTimeout: 5000 });

let desktop: FakeDesktop;

type Init = Partial<Pick<KeyboardEvent, 'key' | 'code' | 'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey'>>;

const J: Init = { key: 'j', code: 'KeyJ' };
const K: Init = { key: 'k', code: 'KeyK' };
const L: Init = { key: 'l', code: 'KeyL' };
const B: Init = { key: 'b', code: 'KeyB' };

function chord(init: Init, mac = true) {
  return fireEvent.keyDown(window, { ...init, ...(mac ? { metaKey: true } : { ctrlKey: true }) });
}

function nav() {
  return screen.getByRole('navigation', { name: 'Sections' });
}

function stats() {
  return screen.queryByRole('complementary', { name: 'Statistics' });
}

async function start(options: Parameters<typeof installDesktop>[0] = {}) {
  removeDesktop();
  desktop = installDesktop(options);
  const view = render(<DesktopApp />);
  await screen.findByRole('navigation', { name: 'Sections' });
  // The key listener is a passive effect; under load it can lag behind the first paint of the window.
  await act(() => Promise.resolve());
  return view;
}

beforeEach(() => {
  localStorage.clear();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  removeDesktop();
  vi.restoreAllMocks();
});

describe('open by default', () => {
  it('shows the full sidebar and the statistics with a button to close each', async () => {
    await start();

    expect(within(nav()).getByText('dotanote')).toBeInTheDocument();
    expect(within(nav()).getByText('Dictionary')).toBeInTheDocument();
    expect(stats()).toBeInTheDocument();

    const collapse = within(nav()).getByRole('button', { name: 'Collapse sidebar' });
    expect(collapse).toHaveAttribute('aria-expanded', 'true');
    const hide = within(stats()).getByRole('button', { name: 'Hide statistics' });
    expect(hide).toHaveAttribute('aria-expanded', 'true');
  });

  it('falls back to open when the stored values are corrupt', async () => {
    localStorage.setItem(SIDEBAR_KEY, 'maybe');
    localStorage.setItem(STATS_KEY, '{');

    await start();

    expect(within(nav()).getByRole('button', { name: 'Collapse sidebar' })).toBeInTheDocument();
    expect(stats()).toBeInTheDocument();
  });
});

describe('sidebar', () => {
  it('collapses to an icon rail and expands again with the button', async () => {
    await start();

    fireEvent.click(within(nav()).getByRole('button', { name: 'Collapse sidebar' }));

    expect(within(nav()).queryByText('Dictionary')).not.toBeInTheDocument();
    expect(within(nav()).queryByText('dotanote')).not.toBeInTheDocument();
    const expand = within(nav()).getByRole('button', { name: 'Expand sidebar' });
    expect(expand).toHaveAttribute('aria-expanded', 'false');
    expect(expand).toHaveAttribute('title', 'Expand sidebar');
    expect(localStorage.getItem(SIDEBAR_KEY)).toBe('false');

    fireEvent.click(expand);

    expect(within(nav()).getByText('Dictionary')).toBeInTheDocument();
    expect(within(nav()).getByRole('button', { name: 'Collapse sidebar' })).toBeInTheDocument();
    expect(localStorage.getItem(SIDEBAR_KEY)).toBe('true');
  });

  it('keeps one icon button per page in the same order, each named and titled by its page', async () => {
    localStorage.setItem(SIDEBAR_KEY, 'false');
    localStorage.setItem('dotanote_settings_open', 'false');
    await start();

    const rail = within(nav()).getAllByRole('button').filter((button) => button.getAttribute('aria-expanded') === null);

    expect(rail.map((button) => button.getAttribute('aria-label'))).toEqual([
      'Home',
      'Dictionary',
      'Transcript',
      'General',
      'Models',
      'Advanced',
      'Help',
      'About',
    ]);
    for (const button of rail) {
      expect(button).toHaveAttribute('title', button.getAttribute('aria-label'));
      expect(button.querySelector('svg')).not.toBeNull();
      expect(button.textContent).toBe('');
    }
  });

  it('adds the experimental Cloud page to the rail when it is shown', async () => {
    localStorage.setItem(SIDEBAR_KEY, 'false');
    localStorage.setItem('dotanote_experimental_cloud', 'true');
    await start();

    const labels = within(nav()).getAllByRole('button').map((button) => button.getAttribute('aria-label'));

    expect(labels).toContain('Cloud & Magic Format');
    expect(labels.indexOf('Cloud & Magic Format')).toBeGreaterThan(labels.indexOf('Advanced'));
    expect(labels.indexOf('Cloud & Magic Format')).toBeLessThan(labels.indexOf('About'));
  });

  it('navigates from the rail and marks the active page with the accent', async () => {
    localStorage.setItem(SIDEBAR_KEY, 'false');
    await start();

    const home = within(nav()).getByRole('button', { name: 'Home' });
    expect(home).toHaveAttribute('aria-current', 'page');
    expect(home).toHaveClass('bg-accent-soft', 'text-accent');

    fireEvent.click(within(nav()).getByRole('button', { name: 'Dictionary' }));

    expect(await screen.findByRole('heading', { name: 'Dictionary' })).toBeInTheDocument();
    expect(within(nav()).getByRole('button', { name: 'Dictionary' })).toHaveAttribute('aria-current', 'page');
    expect(within(nav()).getByRole('button', { name: 'Dictionary' })).toHaveClass('bg-accent-soft', 'text-accent');
    expect(within(nav()).getByRole('button', { name: 'Home' })).not.toHaveAttribute('aria-current');

    fireEvent.click(within(nav()).getByRole('button', { name: 'About' }));

    expect(await screen.findByRole('heading', { name: 'About' })).toBeInTheDocument();
    expect(within(nav()).getByRole('button', { name: 'About' })).toHaveAttribute('aria-current', 'page');
  });

  it('keeps the page and its place when it collapses', async () => {
    await start();
    fireEvent.click(within(nav()).getByRole('button', { name: 'Dictionary' }));
    await screen.findByRole('heading', { name: 'Dictionary' });

    fireEvent.click(within(nav()).getByRole('button', { name: 'Collapse sidebar' }));

    expect(screen.getByRole('heading', { name: 'Dictionary' })).toBeInTheDocument();
    expect(within(nav()).getByRole('button', { name: 'Dictionary' })).toHaveAttribute('aria-current', 'page');
  });

  it('toggles with Cmd+J on a Mac', async () => {
    await start();

    chord(J);
    expect(within(nav()).getByRole('button', { name: 'Expand sidebar' })).toBeInTheDocument();
    chord(J);
    expect(within(nav()).getByRole('button', { name: 'Collapse sidebar' })).toBeInTheDocument();
  });

  it('no longer toggles with Cmd+B, the old default', async () => {
    await start();

    chord(B);

    expect(within(nav()).getByRole('button', { name: 'Collapse sidebar' })).toBeInTheDocument();
    expect(localStorage.getItem(SIDEBAR_KEY)).toBeNull();
  });

  it('toggles with Ctrl+J off macOS and ignores Cmd+J there', async () => {
    await start({ platform: 'Win32' });

    chord(J, true);
    expect(within(nav()).getByRole('button', { name: 'Collapse sidebar' })).toBeInTheDocument();
    chord(J, false);
    expect(within(nav()).getByRole('button', { name: 'Expand sidebar' })).toBeInTheDocument();
  });

  it('survives a remount', async () => {
    const first = await start();
    fireEvent.click(within(nav()).getByRole('button', { name: 'Collapse sidebar' }));
    first.unmount();

    await start();

    expect(within(nav()).getByRole('button', { name: 'Expand sidebar' })).toBeInTheDocument();
    expect(within(nav()).queryByText('Dictionary')).not.toBeInTheDocument();
  });

  it('does not touch the open state of the Settings group', async () => {
    await start();
    fireEvent.click(within(nav()).getByRole('button', { name: 'Collapse sidebar' }));

    expect(localStorage.getItem('dotanote_settings_open')).toBeNull();
  });
});

describe('statistics panel', () => {
  it('hides, leaving no aside and only a button to show it again', async () => {
    await start();

    fireEvent.click(within(stats()).getByRole('button', { name: 'Hide statistics' }));

    expect(stats()).not.toBeInTheDocument();
    expect(screen.queryByText('Words dictated')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Hide statistics' })).not.toBeInTheDocument();
    const show = screen.getByRole('button', { name: 'Show statistics' });
    expect(show).toHaveAttribute('aria-expanded', 'false');
    expect(show).toHaveAttribute('title', 'Show statistics');
    expect(localStorage.getItem(STATS_KEY)).toBe('false');

    fireEvent.click(show);

    expect(stats()).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Notes' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Show statistics' })).not.toBeInTheDocument();
    expect(localStorage.getItem(STATS_KEY)).toBe('true');
  });

  it('toggles with Cmd+L on a Mac', async () => {
    await start();

    chord(L);
    expect(stats()).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Show statistics' })).toBeInTheDocument();
    chord(L);
    expect(stats()).toBeInTheDocument();
  });

  it('toggles with Ctrl+L off macOS and ignores Cmd+L there', async () => {
    await start({ platform: 'Win32' });

    chord(L, true);
    expect(stats()).toBeInTheDocument();
    chord(L, false);
    expect(stats()).not.toBeInTheDocument();
  });

  it('survives a remount', async () => {
    const first = await start();
    fireEvent.click(screen.getByRole('button', { name: 'Hide statistics' }));
    first.unmount();

    await start();

    expect(stats()).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Show statistics' })).toBeInTheDocument();
  });

  it('is independent of the sidebar', async () => {
    await start();

    chord(L);

    expect(within(nav()).getByRole('button', { name: 'Collapse sidebar' })).toBeInTheDocument();
    expect(localStorage.getItem(SIDEBAR_KEY)).toBeNull();
  });
});

describe('both panels together', () => {
  function sidebarIsOpen() {
    return within(nav()).queryByRole('button', { name: 'Collapse sidebar' }) !== null;
  }

  it('closes both with Cmd+K when both are open, and opens both when both are closed', async () => {
    await start();

    chord(K);
    expect(sidebarIsOpen()).toBe(false);
    expect(stats()).not.toBeInTheDocument();
    expect(localStorage.getItem(SIDEBAR_KEY)).toBe('false');
    expect(localStorage.getItem(STATS_KEY)).toBe('false');

    chord(K);
    expect(sidebarIsOpen()).toBe(true);
    expect(stats()).toBeInTheDocument();
    expect(localStorage.getItem(SIDEBAR_KEY)).toBe('true');
    expect(localStorage.getItem(STATS_KEY)).toBe('true');
  });

  it('closes both when only the sidebar is open', async () => {
    localStorage.setItem(STATS_KEY, 'false');
    await start();

    chord(K);

    expect(sidebarIsOpen()).toBe(false);
    expect(stats()).not.toBeInTheDocument();
    expect(localStorage.getItem(SIDEBAR_KEY)).toBe('false');
    expect(localStorage.getItem(STATS_KEY)).toBe('false');
  });

  it('closes both when only the statistics are open', async () => {
    localStorage.setItem(SIDEBAR_KEY, 'false');
    await start();

    chord(K);

    expect(sidebarIsOpen()).toBe(false);
    expect(stats()).not.toBeInTheDocument();
    expect(localStorage.getItem(SIDEBAR_KEY)).toBe('false');
    expect(localStorage.getItem(STATS_KEY)).toBe('false');
  });

  it('follows the panels closed by their own buttons: closed one by one, it opens both', async () => {
    await start();
    fireEvent.click(within(nav()).getByRole('button', { name: 'Collapse sidebar' }));
    fireEvent.click(screen.getByRole('button', { name: 'Hide statistics' }));

    chord(K);

    expect(sidebarIsOpen()).toBe(true);
    expect(stats()).toBeInTheDocument();
  });

  it('works with Ctrl+K off macOS and ignores Cmd+K there', async () => {
    await start({ platform: 'Win32' });

    chord(K, true);
    expect(sidebarIsOpen()).toBe(true);
    chord(K, false);
    expect(sidebarIsOpen()).toBe(false);
    expect(stats()).not.toBeInTheDocument();
  });

  it('survives a remount', async () => {
    const first = await start();
    chord(K);
    first.unmount();

    await start();

    expect(sidebarIsOpen()).toBe(false);
    expect(stats()).not.toBeInTheDocument();
  });
});

describe('both panels closed', () => {
  it('leaves the main page and both reopen buttons', async () => {
    localStorage.setItem(SIDEBAR_KEY, 'false');
    localStorage.setItem(STATS_KEY, 'false');

    await start();

    expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
    expect(stats()).not.toBeInTheDocument();
    expect(within(nav()).getByRole('button', { name: 'Expand sidebar' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Show statistics' })).toBeInTheDocument();
  });
});

describe('panel shortcuts in Settings', () => {
  it('lists the three in General with their default keys', async () => {
    await start();
    chord({ key: ',', code: 'Comma' });
    await screen.findByRole('heading', { name: 'General' });

    expect(screen.getByRole('button', { name: 'Change Toggle sidebar shortcut' })).toHaveTextContent('Cmd + J');
    expect(screen.getByRole('button', { name: 'Change Toggle both panels shortcut' })).toHaveTextContent('Cmd + K');
    expect(screen.getByRole('button', { name: 'Change Toggle statistics shortcut' })).toHaveTextContent('Cmd + L');
  });

  it('rebinds the sidebar key and the old one stops working', async () => {
    localStorage.setItem(WINDOW_SHORTCUTS_KEY, JSON.stringify({ 'toggle-sidebar': 'Cmd + B' }));
    await start();

    chord(J);
    expect(within(nav()).getByRole('button', { name: 'Collapse sidebar' })).toBeInTheDocument();
    chord(B);
    expect(within(nav()).getByRole('button', { name: 'Expand sidebar' })).toBeInTheDocument();
  });

  it('drops a stored binding that now collides with a default and keeps the default working', async () => {
    localStorage.setItem(WINDOW_SHORTCUTS_KEY, JSON.stringify({ 'toggle-sidebar': 'Cmd + L' }));
    await start();

    chord(L);
    expect(stats()).not.toBeInTheDocument();
    expect(within(nav()).getByRole('button', { name: 'Collapse sidebar' })).toBeInTheDocument();
    chord(J);
    expect(within(nav()).getByRole('button', { name: 'Expand sidebar' })).toBeInTheDocument();
  });

  it('does nothing while the first-run assistant is open', async () => {
    removeDesktop();
    desktop = installDesktop();
    desktop = installDesktop({ app: { ...desktop.state.app, onboardingCompleted: false } });
    render(<DesktopApp />);
    await screen.findByText('Step 1 of 5');

    chord(J);
    chord(K);
    chord(L);

    expect(localStorage.getItem(SIDEBAR_KEY)).toBeNull();
    expect(localStorage.getItem(STATS_KEY)).toBeNull();
  });

  it('does nothing while a dialog is open', async () => {
    await start();
    const dialog = document.createElement('div');
    dialog.setAttribute('aria-modal', 'true');
    document.body.append(dialog);

    chord(J);
    chord(K);
    chord(L);
    dialog.remove();

    expect(localStorage.getItem(SIDEBAR_KEY)).toBeNull();
    expect(localStorage.getItem(STATS_KEY)).toBeNull();
    expect(stats()).toBeInTheDocument();
  });

  it('does nothing while new keys are being captured', async () => {
    await start();
    chord({ key: ',', code: 'Comma' });
    await screen.findByRole('heading', { name: 'General' });

    fireEvent.click(screen.getByRole('button', { name: 'Change Go to Home shortcut' }));
    await waitFor(() => expect(screen.getByText(/press new keys/i)).toBeInTheDocument());
    chord(J);

    expect(localStorage.getItem(SIDEBAR_KEY)).toBeNull();
    expect(within(nav()).getByRole('button', { name: 'Collapse sidebar' })).toBeInTheDocument();
  });
});
