import { act, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DesktopApp } from '../desktop/DesktopApp';
import { WINDOW_SHORTCUTS_KEY } from '../desktop/window-shortcuts';
import { saveHistory } from '../lib/history';
import { FakeDesktop, installDesktop, removeDesktop } from './desktop-fixtures';

const OLD = new Date(2026, 11, 1, 10, 0, 0).getTime();
const NEW = new Date(2026, 11, 2, 10, 0, 0).getTime();

// The whole suite loads the machine; the default second is too tight for a window that mounts many pages.
configure({ asyncUtilTimeout: 5000 });

let desktop: FakeDesktop;

type Init = Partial<Pick<KeyboardEvent, 'key' | 'code' | 'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey'>>;

const KEYS: Record<string, Init> = {
  O: { key: 'o', code: 'KeyO' },
  E: { key: 'e', code: 'KeyE' },
  H: { key: 'h', code: 'KeyH' },
  '1': { key: '1', code: 'Digit1' },
  '2': { key: '2', code: 'Digit2' },
  ',': { key: ',', code: 'Comma' },
  x: { key: 'x', code: 'KeyX' },
};

/** The primary key of the platform of the test: Cmd on a Mac, Ctrl elsewhere. */
function primary(mac: boolean): Init {
  return mac ? { metaKey: true } : { ctrlKey: true };
}

function chord(name: keyof typeof KEYS, mac = true, target: Element | Window = window) {
  return fireEvent.keyDown(target, { ...KEYS[name], ...primary(mac) });
}

function nav() {
  return screen.getByRole('navigation', { name: 'Sections' });
}

async function renderApp() {
  const view = render(<DesktopApp />);
  await screen.findByRole('navigation', { name: 'Sections' });
  // The key listener is a passive effect; under load it can lag behind the first paint of the window.
  await act(() => Promise.resolve());
  return view;
}

async function start(options: Parameters<typeof installDesktop>[0] = {}) {
  removeDesktop();
  desktop = installDesktop(options);
  return renderApp();
}

function seed() {
  saveHistory([
    { id: 'old', text: 'first note', timestamp: OLD },
    { id: 'new', text: 'raw second', enhancedText: 'Formatted second', timestamp: NEW },
  ]);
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

describe('navigation shortcuts', () => {
  it.each([true, false])('go to Dictionary, Settings and Home (mac: %s)', async (mac) => {
    await start({ platform: mac ? 'MacIntel' : 'Win32' });

    chord('2', mac);
    expect(await screen.findByRole('heading', { name: 'Dictionary' })).toBeInTheDocument();
    expect(within(nav()).getByRole('button', { name: 'Dictionary' })).toHaveAttribute('aria-current', 'page');

    chord(',', mac);
    expect(await screen.findByRole('heading', { name: 'General' })).toBeInTheDocument();

    chord('1', mac);
    expect(await screen.findByRole('heading', { name: 'Home' })).toBeInTheDocument();
  });

  it('opens a collapsed Settings group when it goes to Settings', async () => {
    localStorage.setItem('dotanote_settings_open', 'false');
    await start();
    expect(within(nav()).queryByRole('button', { name: 'General' })).not.toBeInTheDocument();

    chord(',');

    expect(await screen.findByRole('heading', { name: 'General' })).toBeInTheDocument();
    expect(within(nav()).getByRole('button', { name: 'General' })).toHaveAttribute('aria-current', 'page');
  });

  it('ignores the other platform key and a key without it', async () => {
    await start();

    chord('2', false);
    fireEvent.keyDown(window, KEYS['2']);

    expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
  });
});

describe('Transcribe a file', () => {
  it('goes to Transcript and opens the file picker', async () => {
    const click = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => undefined);
    await start();

    chord('O');

    expect(await screen.findByRole('heading', { name: 'Transcript' })).toBeInTheDocument();
    await waitFor(() => expect(click).toHaveBeenCalledTimes(1));
    expect((click.mock.contexts[0] as HTMLInputElement).type).toBe('file');
  });

  it('opens the picker once, not again on later renders', async () => {
    const click = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => undefined);
    await start();

    chord('O');
    await screen.findByRole('heading', { name: 'Transcript' });
    chord('1');
    await screen.findByRole('heading', { name: 'Home' });
    chord('2');
    await screen.findByRole('heading', { name: 'Dictionary' });

    expect(click).toHaveBeenCalledTimes(1);
  });

  it('works from the Transcript page too', async () => {
    const click = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => undefined);
    await start();
    chord('O');
    await waitFor(() => expect(click).toHaveBeenCalledTimes(1));

    chord('O');

    await waitFor(() => expect(click).toHaveBeenCalledTimes(2));
  });
});

describe('Export all', () => {
  beforeEach(() => {
    seed();
  });

  it('opens the format menu on Home and exports through the Save As dialog like the button', async () => {
    await start();
    desktop.bridge.exportNotes.mockResolvedValue({ saved: true, path: '/Users/me/notes.md' });
    chord('2');
    await screen.findByRole('heading', { name: 'Dictionary' });

    chord('E');

    const menu = await screen.findByRole('menu');
    expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
    expect(within(menu).getAllByRole('menuitem').map((item) => item.textContent)).toEqual([
      'Markdown',
      'Plain text',
      'PDF',
    ]);
    expect(desktop.bridge.exportNotes).not.toHaveBeenCalled();

    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Markdown' }));

    await waitFor(() =>
      expect(desktop.bridge.exportNotes).toHaveBeenCalledWith({
        format: 'markdown',
        scope: 'all',
        notes: [
          { text: 'Formatted second', timestamp: NEW },
          { text: 'first note', timestamp: OLD },
        ],
      })
    );
    expect(await screen.findByText('Saved notes.md')).toBeInTheDocument();
  });

  it('sends the same request as the Export all button', async () => {
    await start();
    fireEvent.click(screen.getByRole('button', { name: 'Export all' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'PDF' }));
    await waitFor(() => expect(desktop.bridge.exportNotes).toHaveBeenCalledTimes(1));
    const fromButton = desktop.bridge.exportNotes.mock.calls[0];

    chord('E');
    fireEvent.click(await screen.findByRole('menuitem', { name: 'PDF' }));

    await waitFor(() => expect(desktop.bridge.exportNotes).toHaveBeenCalledTimes(2));
    expect(desktop.bridge.exportNotes.mock.calls[1]).toEqual(fromButton);
  });

  it('moves the focus into the menu so the keyboard can choose', async () => {
    await start();

    chord('E');

    const first = (await screen.findAllByRole('menuitem'))[0];
    await waitFor(() => expect(first).toHaveFocus());
  });

  it('does nothing when there are no notes', async () => {
    localStorage.clear();
    await start();
    chord('2');
    await screen.findByRole('heading', { name: 'Dictionary' });

    chord('E');

    expect(screen.getByRole('heading', { name: 'Dictionary' })).toBeInTheDocument();
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(desktop.bridge.exportNotes).not.toHaveBeenCalled();
  });

  it('does nothing when the app cannot export', async () => {
    await start();
    delete (window as unknown as { dotanoteDesktop: { exportNotes?: unknown } }).dotanoteDesktop.exportNotes;
    chord('2');
    await screen.findByRole('heading', { name: 'Dictionary' });

    chord('E');

    expect(screen.getByRole('heading', { name: 'Dictionary' })).toBeInTheDocument();
  });

  it('names the keys on the button', async () => {
    await start();

    expect(screen.getByRole('button', { name: 'Export all' }).closest('[title]')).toHaveAttribute(
      'title',
      'Export all (Cmd + E)'
    );
  });
});

describe('when shortcuts must not fire', () => {
  it('ignores keys without the primary key, also while typing in a field', async () => {
    await start();
    chord('2');
    await screen.findByRole('heading', { name: 'Dictionary' });
    const field = screen.getByRole('textbox');

    fireEvent.keyDown(field, KEYS['1']);
    fireEvent.keyDown(field, { ...KEYS.O });
    fireEvent.keyDown(field, { ...KEYS.E, shiftKey: true });

    expect(screen.getByRole('heading', { name: 'Dictionary' })).toBeInTheDocument();
  });

  it('ignores a held key that repeats', async () => {
    await start();

    fireEvent.keyDown(window, { ...KEYS['2'], metaKey: true, repeat: true });

    expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
  });

  it('is quiet while a dialog is open', async () => {
    seed();
    await start();
    fireEvent.click(screen.getByRole('button', { name: 'Clear all history' }));
    await screen.findByRole('alertdialog');

    chord('2');

    expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
  });

  it('is quiet during the first-run assistant', async () => {
    removeDesktop();
    desktop = installDesktop({ app: { ...desktop.state.app, onboardingCompleted: false } });
    render(<DesktopApp />);
    await screen.findByText('Step 1 of 5');
    expect(screen.queryByRole('navigation', { name: 'Sections' })).not.toBeInTheDocument();

    chord('2');
    chord('O');

    expect(screen.queryByRole('heading', { name: 'Dictionary' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Transcript' })).not.toBeInTheDocument();
  });
});

async function openGeneral() {
  fireEvent.click(within(nav()).getByRole('button', { name: 'General' }));
  return screen.findByRole('heading', { name: 'Window shortcuts' });
}

function shortcutRow(label: string) {
  return screen.getByRole('button', { name: `Change ${label} shortcut` });
}

describe('Window shortcuts in General', () => {
  it('lists each action with its keys', async () => {
    await start();
    await openGeneral();

    expect(shortcutRow('Transcribe a file')).toHaveTextContent('Cmd + O');
    expect(shortcutRow('Export all')).toHaveTextContent('Cmd + E');
    expect(shortcutRow('Go to Home')).toHaveTextContent('Cmd + 1');
    expect(shortcutRow('Go to Dictionary')).toHaveTextContent('Cmd + 2');
    expect(shortcutRow('Go to Settings')).toHaveTextContent('Cmd + ,');
    expect(shortcutRow('Toggle sidebar')).toHaveTextContent('Cmd + J');
    expect(shortcutRow('Toggle both panels')).toHaveTextContent('Cmd + K');
    expect(shortcutRow('Toggle statistics')).toHaveTextContent('Cmd + L');
    expect(screen.queryByRole('button', { name: /^Reset / })).not.toBeInTheDocument();
  });

  it('writes Ctrl and never Cmd or Option on Windows, also for the dictation shortcut', async () => {
    await start({
      platform: 'Win32',
      dictation: {
        accelerator: 'CommandOrControl+Alt+Space',
        pasteIntoFocusedApp: true,
        shortcutMode: 'auto',
        shortcutActive: true,
      },
    });
    await openGeneral();

    expect(shortcutRow('Transcribe a file')).toHaveTextContent('Ctrl + O');
    expect(shortcutRow('Go to Settings')).toHaveTextContent('Ctrl + ,');
    expect(shortcutRow('Toggle both panels')).toHaveTextContent('Ctrl + K');
    expect(await screen.findByText('Ctrl + Alt + Space')).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/Cmd|Option/);
  });

  it('keeps the macOS labels for the dictation shortcut', async () => {
    await start({
      dictation: {
        accelerator: 'CommandOrControl+Alt+Space',
        pasteIntoFocusedApp: true,
        shortcutMode: 'auto',
        shortcutActive: true,
      },
    });
    await openGeneral();

    expect(await screen.findByText('Cmd + Option + Space')).toBeInTheDocument();
  });

  it('rebinds an action: the new keys work, the old ones no longer do', async () => {
    await start();
    await openGeneral();

    fireEvent.click(shortcutRow('Go to Dictionary'));
    expect(shortcutRow('Go to Dictionary')).toHaveTextContent('Press new keys...');
    fireEvent.keyDown(window, { ...KEYS.H, metaKey: true });

    expect(shortcutRow('Go to Dictionary')).toHaveTextContent('Cmd + H');
    expect(screen.getByRole('heading', { name: 'General' })).toBeInTheDocument();
    expect(JSON.parse(localStorage.getItem(WINDOW_SHORTCUTS_KEY) ?? '{}')).toEqual({ 'go-dictionary': 'Cmd + H' });

    chord('2');
    expect(screen.getByRole('heading', { name: 'General' })).toBeInTheDocument();
    chord('H');
    expect(await screen.findByRole('heading', { name: 'Dictionary' })).toBeInTheDocument();
  });

  it('stays rebound after the window is opened again', async () => {
    const view = await start();
    await openGeneral();
    fireEvent.click(shortcutRow('Export all'));
    fireEvent.keyDown(window, { ...KEYS.H, metaKey: true });
    view.unmount();

    await renderApp();
    await openGeneral();

    expect(shortcutRow('Export all')).toHaveTextContent('Cmd + H');
    chord('2');
    await screen.findByRole('heading', { name: 'Dictionary' });
  });

  it('does not run the shortcut being typed while it is captured', async () => {
    await start();
    await openGeneral();

    fireEvent.click(shortcutRow('Go to Home'));
    chord('2');

    expect(screen.getByRole('heading', { name: 'General' })).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Cmd + 2 is already used by Go to Dictionary.');
    expect(shortcutRow('Go to Home')).toHaveTextContent('Press new keys...');

    fireEvent.keyDown(window, { key: 'Escape', code: 'Escape' });

    expect(shortcutRow('Go to Home')).toHaveTextContent('Cmd + 1');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(localStorage.getItem(WINDOW_SHORTCUTS_KEY)).toBeNull();
  });

  it('cancels the capture with Escape and changes nothing', async () => {
    await start();
    await openGeneral();

    fireEvent.click(shortcutRow('Go to Home'));
    fireEvent.keyDown(window, { key: 'Escape', code: 'Escape' });

    expect(shortcutRow('Go to Home')).toHaveTextContent('Cmd + 1');
    expect(localStorage.getItem(WINDOW_SHORTCUTS_KEY)).toBeNull();
    chord('2');
    expect(await screen.findByRole('heading', { name: 'Dictionary' })).toBeInTheDocument();
  });

  it('refuses a key without Cmd, shows why and keeps waiting for keys', async () => {
    await start();
    await openGeneral();

    fireEvent.click(shortcutRow('Go to Home'));
    fireEvent.keyDown(window, { ...KEYS.H });

    expect(screen.getByRole('alert')).toHaveTextContent(/Cmd or Ctrl/);
    expect(shortcutRow('Go to Home')).toHaveTextContent('Press new keys...');
    expect(localStorage.getItem(WINDOW_SHORTCUTS_KEY)).toBeNull();
  });

  it('refuses an editing key', async () => {
    await start();
    await openGeneral();

    fireEvent.click(shortcutRow('Go to Home'));
    fireEvent.keyDown(window, { ...KEYS.x, metaKey: true });

    expect(screen.getByRole('alert')).toHaveTextContent(/editing/);
    expect(localStorage.getItem(WINDOW_SHORTCUTS_KEY)).toBeNull();
  });

  it('resets one action to its default keys', async () => {
    await start();
    await openGeneral();
    fireEvent.click(shortcutRow('Go to Home'));
    fireEvent.keyDown(window, { ...KEYS.H, metaKey: true });
    expect(shortcutRow('Go to Home')).toHaveTextContent('Cmd + H');

    fireEvent.click(screen.getByRole('button', { name: 'Reset Go to Home shortcut' }));

    expect(shortcutRow('Go to Home')).toHaveTextContent('Cmd + 1');
    expect(screen.queryByRole('button', { name: /^Reset / })).not.toBeInTheDocument();
    expect(JSON.parse(localStorage.getItem(WINDOW_SHORTCUTS_KEY) ?? '{}')).toEqual({});
  });

  it('does not touch the dictation shortcut capture', async () => {
    await start();
    await openGeneral();

    fireEvent.click(screen.getByRole('button', { name: 'Change transcribe shortcut' }));
    fireEvent.keyDown(window, { code: 'KeyJ', key: 'j', metaKey: true });

    await waitFor(() =>
      expect(desktop.bridge.updateDictationSettings).toHaveBeenCalledWith({ accelerator: 'Command+J' })
    );
    expect(localStorage.getItem(WINDOW_SHORTCUTS_KEY)).toBeNull();
  });
});
