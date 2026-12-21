import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DesktopApp } from '../desktop/DesktopApp';
import { saveHistory } from '../lib/history';
import { TranscriptionResult } from '../services/transcription';
import { FakeDesktop, V3_ID, catalog, entry, installDesktop, removeDesktop } from './desktop-fixtures';

const DAY = 24 * 60 * 60 * 1000;

let desktop: FakeDesktop;

function words(count: number): string {
  return Array.from({ length: count }, () => 'word').join(' ');
}

function note(id: string, text: string, timestamp: number): TranscriptionResult {
  return { id, text, timestamp };
}

/** 600 words today, 400 more two months ago: 1000 words, 2 notes, 11 and 18 minutes saved. */
function seed() {
  saveHistory([
    note('recent', words(600), Date.now()),
    note('old', words(400), Date.now() - 60 * DAY),
  ]);
}

function panel() {
  return screen.getByRole('complementary', { name: 'Statistics' });
}

function stat(name: string) {
  return within(panel()).getByRole('group', { name });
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

describe('statistics panel', () => {
  it('sits to the right of the page, after the sidebar and the content', async () => {
    await renderApp();

    const nav = screen.getByRole('navigation', { name: 'Sections' });
    const main = screen.getByRole('main');
    expect(nav.compareDocumentPosition(main) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(main.compareDocumentPosition(panel()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(panel().parentElement).toBe(main.parentElement);
  });

  it('shows zeros before the first dictation', async () => {
    await renderApp();

    expect(stat('Words dictated')).toHaveTextContent('0');
    expect(stat('Time saved')).toHaveTextContent('0m');
    expect(stat('Notes')).toHaveTextContent('0');
    expect(stat('Today')).toHaveTextContent('0 words');
    expect(stat('This week')).toHaveTextContent('0 words');
  });

  it('shows the words, the time saved and the notes of the history on Home', async () => {
    seed();
    await renderApp();

    expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
    expect(stat('Words dictated')).toHaveTextContent('1.0K');
    expect(stat('Time saved')).toHaveTextContent('18m');
    expect(stat('Notes')).toHaveTextContent('2');
  });

  it('shows what was dictated today and this week apart from the totals', async () => {
    seed();
    await renderApp();

    expect(stat('Today')).toHaveTextContent('600 words');
    expect(stat('Today')).toHaveTextContent('1 note');
    expect(stat('This week')).toHaveTextContent('600 words');
    expect(stat('This week')).toHaveTextContent('1 note');
  });

  it('stays on every page', async () => {
    seed();
    await renderApp();

    for (const name of ['Dictionary', 'Models', 'Advanced', 'About', 'General', 'Home']) {
      const nav = screen.getByRole('navigation', { name: 'Sections' });
      fireEvent.click(within(nav).getByRole('button', { name }));
      expect(await screen.findByRole('heading', { name })).toBeInTheDocument();
      expect(stat('Words dictated')).toHaveTextContent('1.0K');
    }
  });

  it('follows the history when a note is deleted', async () => {
    seed();
    await renderApp();

    fireEvent.click(screen.getAllByRole('button', { name: 'Delete' })[0]);

    expect(stat('Notes')).toHaveTextContent('1');
    expect(stat('Words dictated')).toHaveTextContent('400');
    expect(stat('Today')).toHaveTextContent('0 words');
  });

  it('follows the history when the menu bar clears it', async () => {
    seed();
    let clear: () => void = () => undefined;
    desktop.bridge.onHistoryCleared.mockImplementation(((listener: () => void) => {
      clear = listener;
      return () => undefined;
    }) as never);
    await renderApp();

    act(() => clear());

    expect(stat('Notes')).toHaveTextContent('0');
    expect(stat('Words dictated')).toHaveTextContent('0');
  });

  it('is not part of the first-run assistant', async () => {
    removeDesktop();
    desktop = installDesktop({
      app: {
        language: 'auto',
        languages: ['auto', 'es', 'en'],
        vad: false,
        removeFillers: false,
        customWords: [],
        unloadAfterIdle: false,
        showRecordingPill: true,
        pillPosition: 'bottom-center',
        openAtLogin: false,
        soundFeedback: false,
        vadAvailable: true,
        vadNote: null,
        languageNote: null,
        onboardingCompleted: false,
      },
      catalog: catalog([entry(V3_ID, 'Parakeet v3', 'downloading', { progress: 0.25 })]),
    });
    render(<DesktopApp />);

    expect(await screen.findByText('Step 1 of 5', undefined, { timeout: 3000 })).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Sections' })).not.toBeInTheDocument();
    expect(screen.queryByRole('complementary', { name: 'Statistics' })).not.toBeInTheDocument();
  });
});
