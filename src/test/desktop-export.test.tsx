import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { HistoryPage } from '../desktop/pages/HistoryPage';
import { TranscriptionResult } from '../services/transcription';
import { FakeDesktop, installDesktop, removeDesktop } from './desktop-fixtures';

const OLD = new Date(2026, 11, 1, 10, 0, 0).getTime();
const NEW = new Date(2026, 11, 2, 10, 0, 0).getTime();

const NOTES: TranscriptionResult[] = [
  { id: 'old', text: 'first note', timestamp: OLD },
  { id: 'new', text: 'raw second', enhancedText: 'Formatted second', timestamp: NEW },
];

let desktop: FakeDesktop;

function renderPage(entries: TranscriptionResult[] = NOTES) {
  return render(
    <HistoryPage
      entries={entries}
      modelNames={{}}
      onDelete={vi.fn()}
      onPin={vi.fn()}
      onClear={vi.fn()}
    />
  );
}

function card(text: string) {
  return screen.getByText(text).closest('li') as HTMLElement;
}

beforeEach(() => {
  desktop = installDesktop();
  desktop.bridge.exportNotes.mockResolvedValue({ saved: true, path: '/Users/me/Desktop/notes.md' });
});

afterEach(() => {
  removeDesktop();
  vi.restoreAllMocks();
});

describe('exporting one note', () => {
  it('offers the three formats on the note and sends the chosen one with the note', async () => {
    renderPage();

    fireEvent.click(within(card('first note')).getByRole('button', { name: 'Export' }));
    const menu = screen.getByRole('menu');
    expect(within(menu).getAllByRole('menuitem').map((item) => item.textContent)).toEqual([
      'Markdown',
      'Plain text',
      'PDF',
    ]);
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Plain text' }));

    await waitFor(() =>
      expect(desktop.bridge.exportNotes).toHaveBeenCalledWith({
        format: 'txt',
        scope: 'one',
        notes: [{ text: 'first note', timestamp: OLD }],
      })
    );
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('exports the formatted text when the card shows it', async () => {
    renderPage();

    fireEvent.click(within(card('raw second')).getByRole('button', { name: 'Export' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'PDF' }));

    await waitFor(() =>
      expect(desktop.bridge.exportNotes).toHaveBeenCalledWith({
        format: 'pdf',
        scope: 'one',
        notes: [{ text: 'Formatted second', timestamp: NEW }],
      })
    );
  });

  it('confirms where the note was saved', async () => {
    renderPage();

    fireEvent.click(within(card('first note')).getByRole('button', { name: 'Export' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Markdown' }));

    expect(await screen.findByRole('status')).toHaveTextContent('Saved notes.md');
  });

  it('says nothing when the Save As dialog is cancelled', async () => {
    desktop.bridge.exportNotes.mockResolvedValue({ saved: false });
    renderPage();

    fireEvent.click(within(card('first note')).getByRole('button', { name: 'Export' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Markdown' }));

    await waitFor(() => expect(desktop.bridge.exportNotes).toHaveBeenCalled());
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('shows the reason when the export fails', async () => {
    desktop.bridge.exportNotes.mockRejectedValue(new Error('The notes could not be saved.'));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    renderPage();

    fireEvent.click(within(card('first note')).getByRole('button', { name: 'Export' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Markdown' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('The notes could not be saved.');
  });

  it('closes the menu with Escape without exporting', () => {
    renderPage();

    fireEvent.click(within(card('first note')).getByRole('button', { name: 'Export' }));
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });

    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(desktop.bridge.exportNotes).not.toHaveBeenCalled();
  });
});

describe('exporting all notes', () => {
  it('sends every note, newest first, in the chosen format', async () => {
    renderPage();

    fireEvent.click(screen.getByRole('button', { name: 'Export all' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Markdown' }));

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
  });

  it('is unavailable when there are no notes', () => {
    renderPage([]);

    expect(screen.getByRole('button', { name: 'Export all' })).toBeDisabled();
  });
});

describe('without the desktop bridge export', () => {
  it('hides every export control when the preload has no export call', () => {
    delete (window.dotanoteDesktop as unknown as Record<string, unknown>).exportNotes;
    renderPage();

    expect(screen.queryByRole('button', { name: 'Export all' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Export' })).not.toBeInTheDocument();
  });
});
