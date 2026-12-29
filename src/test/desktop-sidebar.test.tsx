import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DesktopApp } from '../desktop/DesktopApp';
import { FakeDesktop, installDesktop, removeDesktop } from './desktop-fixtures';

const OPEN_KEY = 'dotanote_settings_open';

let desktop: FakeDesktop;

function nav() {
  return screen.getByRole('navigation', { name: 'Sections' });
}

/** Pages, groups and the divider of the sidebar in order; the button that folds the sidebar is no page. */
function outline(): string[] {
  return [...nav().querySelectorAll('button, [role="separator"]')]
    .filter((node) => node.getAttribute('aria-label') !== 'Collapse sidebar')
    .map((node) => (node.getAttribute('role') === 'separator' ? '---' : (node.textContent ?? '')));
}

/** The window shows nothing until the main process has answered, so wait for the sidebar. */
async function renderApp() {
  const view = render(<DesktopApp />);
  await screen.findByRole('navigation', { name: 'Sections' });
  return view;
}

beforeEach(() => {
  localStorage.clear();
  desktop = installDesktop();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  removeDesktop();
  vi.restoreAllMocks();
});

describe('sidebar', () => {
  it('lists Home, Dictionary, a divider and the Settings group with its sections', async () => {
    await renderApp();

    expect(outline()).toEqual([
      'Home',
      'Dictionary',
      'Transcript',
      '---',
      'Settings',
      '',
      'General',
      'Models',
      'Advanced',
      'Help',
      'About',
    ]);
  });

  it('opens on Home, titled Home', async () => {
    await renderApp();

    expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
    expect(within(nav()).getByRole('button', { name: 'Home' })).toHaveAttribute('aria-current', 'page');
    expect(within(nav()).queryByRole('button', { name: 'History' })).not.toBeInTheDocument();
  });

  it('shows the Settings group open, its sections indented under it', async () => {
    await renderApp();

    const toggle = within(nav()).getByRole('button', { name: 'Collapse settings' });
    expect(toggle).toHaveAttribute('aria-expanded', 'true');

    const general = within(nav()).getByRole('button', { name: 'General' });
    const home = within(nav()).getByRole('button', { name: 'Home' });
    expect(general.closest('ul')).not.toBe(home.closest('ul'));
    expect(general.closest('ul')).toHaveClass('ml-4');
    expect(home.closest('ul')).not.toHaveClass('ml-4');
  });

  it('opens General when the Settings label is clicked', async () => {
    await renderApp();

    fireEvent.click(within(nav()).getByRole('button', { name: 'Settings' }));

    expect(await screen.findByRole('heading', { name: 'General' })).toBeInTheDocument();
    expect(within(nav()).getByRole('button', { name: 'General' })).toHaveAttribute('aria-current', 'page');
  });

  it('expands a collapsed group when the label is clicked, and never collapses an open one', async () => {
    localStorage.setItem(OPEN_KEY, 'false');
    await renderApp();
    expect(within(nav()).queryByRole('button', { name: 'General' })).not.toBeInTheDocument();

    fireEvent.click(within(nav()).getByRole('button', { name: 'Settings' }));
    expect(within(nav()).getByRole('button', { name: 'General' })).toBeInTheDocument();
    expect(localStorage.getItem(OPEN_KEY)).toBe('true');

    fireEvent.click(within(nav()).getByRole('button', { name: 'Settings' }));
    fireEvent.click(within(nav()).getByRole('button', { name: 'Settings' }));
    expect(within(nav()).getByRole('button', { name: 'General' })).toBeInTheDocument();
    expect(within(nav()).getByRole('button', { name: 'Collapse settings' })).toHaveAttribute(
      'aria-expanded',
      'true'
    );
    await screen.findByRole('heading', { name: 'General' });
  });

  it('collapses and expands only with the chevron, and remembers it', async () => {
    const { unmount } = await renderApp();

    fireEvent.click(within(nav()).getByRole('button', { name: 'Collapse settings' }));

    const expand = within(nav()).getByRole('button', { name: 'Expand settings' });
    expect(expand).toHaveAttribute('aria-expanded', 'false');
    expect(within(nav()).queryByRole('button', { name: 'Models' })).not.toBeInTheDocument();
    expect(localStorage.getItem(OPEN_KEY)).toBe('false');
    expect(outline()).toEqual(['Home', 'Dictionary', 'Transcript', '---', 'Settings', '']);

    unmount();
    await renderApp();
    expect(within(nav()).getByRole('button', { name: 'Expand settings' })).toBeInTheDocument();

    fireEvent.click(within(nav()).getByRole('button', { name: 'Expand settings' }));
    expect(within(nav()).getByRole('button', { name: 'Models' })).toBeInTheDocument();
    expect(localStorage.getItem(OPEN_KEY)).toBe('true');
  });

  it('keeps showing a settings page while the group is collapsed', async () => {
    await renderApp();
    fireEvent.click(within(nav()).getByRole('button', { name: 'Models' }));
    await screen.findByRole('heading', { name: 'Models' });

    fireEvent.click(within(nav()).getByRole('button', { name: 'Collapse settings' }));

    expect(screen.getByRole('heading', { name: 'Models' })).toBeInTheDocument();
  });

  it('adds Cloud & Magic Format to the group only when Experimental is on', async () => {
    await renderApp();
    expect(within(nav()).queryByRole('button', { name: 'Cloud & Magic Format' })).not.toBeInTheDocument();

    fireEvent.click(within(nav()).getByRole('button', { name: 'Advanced' }));
    fireEvent.click(await screen.findByRole('switch', { name: 'Experimental: cloud features' }));

    expect(outline()).toEqual([
      'Home',
      'Dictionary',
      'Transcript',
      '---',
      'Settings',
      '',
      'General',
      'Models',
      'Advanced',
      'Cloud & Magic Format',
      'Help',
      'About',
    ]);
  });

  it('moves between Home, Dictionary and the settings pages', async () => {
    await renderApp();

    fireEvent.click(within(nav()).getByRole('button', { name: 'Dictionary' }));
    expect(await screen.findByRole('heading', { name: 'Dictionary' })).toBeInTheDocument();
    expect(within(nav()).getByRole('button', { name: 'Dictionary' })).toHaveAttribute('aria-current', 'page');

    fireEvent.click(within(nav()).getByRole('button', { name: 'About' }));
    expect(await screen.findByRole('heading', { name: 'About' })).toBeInTheDocument();
    expect(within(nav()).getByRole('button', { name: 'Dictionary' })).not.toHaveAttribute('aria-current');

    fireEvent.click(within(nav()).getByRole('button', { name: 'Home' }));
    expect(await screen.findByRole('heading', { name: 'Home' })).toBeInTheDocument();
  });
});

describe('Dictionary page', () => {
  async function openDictionary() {
    fireEvent.click(within(nav()).getByRole('button', { name: 'Dictionary' }));
    return screen.findByRole('textbox', { name: 'Custom words' });
  }

  it('explains the format with an example', async () => {
    await renderApp();
    await openDictionary();

    expect(screen.getByText(/One per line/)).toBeInTheDocument();
    expect(screen.getByText(/wrong -> right/)).toBeInTheDocument();
    expect(screen.getByText(/dota note -> dotanote/)).toBeInTheDocument();
  });

  it('edits the custom words, one per line, and saves them when the field loses focus', async () => {
    await renderApp();
    const words = await openDictionary();
    await waitFor(() => expect(words).toHaveValue('Kubernetes'));

    fireEvent.change(words, { target: { value: 'Kubernetes\ndota note -> dotanote' } });
    expect(desktop.bridge.updateAppSettings).not.toHaveBeenCalled();
    fireEvent.blur(words);

    await waitFor(() =>
      expect(desktop.bridge.updateAppSettings).toHaveBeenCalledWith({
        customWords: ['Kubernetes', 'dota note -> dotanote'],
      })
    );
  });

  it('is no longer part of Advanced', async () => {
    await renderApp();
    fireEvent.click(within(nav()).getByRole('button', { name: 'Advanced' }));
    await screen.findByRole('heading', { name: 'Advanced' });

    expect(screen.queryByRole('textbox', { name: 'Custom words' })).not.toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'Voice detection (VAD)' })).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'Remove filler words' })).toBeInTheDocument();
  });
});
