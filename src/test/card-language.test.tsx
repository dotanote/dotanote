import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import App from '../App';

const enhance = vi.hoisted(() => vi.fn());
const transcribe = vi.hoisted(() => vi.fn());
vi.mock('../services/AIOrchestrator', () => ({
  AIOrchestrator: class {
    enhance = enhance;
    transcribe = transcribe;
  },
}));

const entries = [
  { id: 'one', text: 'Recordatorio: revisar el informe mañana.', timestamp: 2 },
  { id: 'two', text: 'A short meeting summary.', timestamp: 1 },
];

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('vozia-history', JSON.stringify(entries));
  enhance.mockReset();
  transcribe.mockReset();
  enhance.mockResolvedValue({
    text: 'Formatted sample.',
    metadata: { providerName: 'Sample', modelName: 'Mock' },
  });
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText: vi.fn().mockResolvedValue(undefined) },
  });
});

function language(name: string) {
  return screen.getByRole('button', { name: `Magic Format output language: ${name}` });
}

describe('per-card Magic Format language', () => {
  it('cycles the first card independently, persists after reload, and does not call a provider', () => {
    const view = render(<App />);
    const originals = screen.getAllByRole('button', {
      name: 'Magic Format output language: Original',
    });
    expect(originals[0]).toHaveClass('w-6', 'h-6', 'rounded-full');
    fireEvent.click(originals[0]);
    expect(language('English')).toHaveTextContent('EN');
    expect(
      screen.getAllByRole('button', { name: 'Magic Format output language: Original' })
    ).toHaveLength(1);
    expect(enhance).not.toHaveBeenCalled();
    expect(screen.getByText(entries[0].text)).toBeInTheDocument();
    view.unmount();
    render(<App />);
    expect(language('English')).toBeInTheDocument();
    for (const name of ['English', 'Spanish', 'French', 'Portuguese'])
      fireEvent.click(language(name));
    expect(
      screen.getAllByRole('button', { name: 'Magic Format output language: Original' })
    ).toHaveLength(2);
    expect(enhance).not.toHaveBeenCalled();
  });

  it.each([
    [0, 'Preserve the original language of the transcript.'],
    [1, 'Write the result in English.'],
    [2, 'Write the result in Spanish.'],
    [3, 'Write the result in French.'],
    [4, 'Write the result in Portuguese.'],
  ])('uses the selected language only when formatting (%i)', async (clicks, instruction) => {
    render(<App />);
    for (let i = 0; i < clicks; i++) {
      const button = screen.getAllByRole('button', { name: /Magic Format output language:/ })[0];
      fireEvent.click(button);
    }
    fireEvent.click(screen.getAllByTitle('Magic Format (Default)')[0]);
    await screen.findByText('Formatted sample.');
    expect(enhance).toHaveBeenCalledTimes(1);
    expect(enhance).toHaveBeenCalledWith(entries[0].text, expect.stringContaining(instruction));
    expect(enhance.mock.calls[0][1]).toContain(
      'Transform this transcript into a professional, structured note.'
    );
    expect(screen.getByText(entries[0].text)).toBeInTheDocument();
    expect(screen.getByText(entries[1].text)).toBeInTheDocument();
    expect(
      screen.getAllByRole('button', { name: /Magic Format output language:/ })[0]
    ).toBeDisabled();
    expect(
      screen.getAllByRole('button', { name: /Magic Format output language:/ })[1]
    ).toBeEnabled();
  });

  it('keeps the recording language separate and retains the chosen pinned format', async () => {
    transcribe.mockResolvedValue({
      text: 'A new transcript.',
      metadata: { providerName: 'Sample', modelName: 'Mock' },
    });
    const { container } = render(<App />);
    fireEvent.click(
      screen.getAllByRole('button', { name: 'Magic Format output language: Original' })[0]
    );
    const fileInput = container.querySelector('input[type="file"]');
    if (!fileInput) throw new Error('Missing audio upload input');
    fireEvent.change(fileInput, {
      target: { files: [new File(['audio'], 'sample.wav', { type: 'audio/wav' })] },
    });
    await screen.findByText('A new transcript.');
    expect(transcribe).toHaveBeenCalledWith(expect.any(Blob), 'español');
    const chosenCard = screen.getByText(entries[0].text).closest('.p-4');
    if (!chosenCard) throw new Error('Missing sample card');
    const dropdown = chosenCard.querySelector('button.border-l');
    if (!dropdown) throw new Error('Missing format menu');
    fireEvent.click(dropdown);
    fireEvent.click(screen.getByRole('button', { name: 'Formal' }));
    await screen.findByText('Formatted sample.');
    expect(enhance).toHaveBeenCalledWith(
      entries[0].text,
      expect.stringContaining('Rewrite this text in a highly professional, formal, corporate tone.')
    );
    expect(enhance.mock.calls[0][1]).toContain('Write the result in English.');
  });

  it('locks the choice while formatting and unlocks it after failure', async () => {
    let reject: (error: Error) => void = () => undefined;
    enhance.mockReturnValue(
      new Promise((_resolve, rejectPromise) => {
        reject = rejectPromise;
      })
    );
    render(<App />);
    fireEvent.click(screen.getAllByTitle('Magic Format (Default)')[0]);
    expect(
      screen.getAllByRole('button', { name: /Magic Format output language:/ })[0]
    ).toBeDisabled();
    reject(new Error('offline'));
    await screen.findByText('Enhancement Failed');
    await waitFor(() =>
      expect(
        screen.getAllByRole('button', { name: /Magic Format output language:/ })[0]
      ).toBeEnabled()
    );
    expect(screen.getByText(entries[0].text)).toBeInTheDocument();
  });
});
