import { useState } from 'react';

import { cn } from '../lib/utils';

interface ClearHistoryProps {
  count: number;
  onClear: () => void;
}

function describeCount(count: number): string {
  const subject = count === 1 ? 'the 1 transcription' : `all ${count} transcriptions`;
  return `This deletes ${subject}, pinned ones included. It cannot be undone.`;
}

interface ClearHistoryDialogProps {
  count: number;
  onCancel: () => void;
  onConfirm: () => void;
  /** `themed` follows the colors of the desktop window instead of the dark web app. */
  tone?: 'dark' | 'themed';
}

/** The confirmation of a full clear; the native menu cannot render it. */
export function ClearHistoryDialog({
  count,
  onCancel,
  onConfirm,
  tone = 'dark',
}: ClearHistoryDialogProps) {
  const themed = tone === 'themed';

  return (
    <div
      data-testid="clear-history-backdrop"
      onClick={(event) => {
        if (event.target === event.currentTarget) onCancel();
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') onCancel();
      }}
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60"
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="clear-history-title"
        aria-describedby="clear-history-detail"
        className={cn(
          'w-96 space-y-4 rounded-2xl border p-6',
          themed ? 'border-line bg-surface' : 'border-white/10 bg-[#141414]'
        )}
      >
        <h4
          id="clear-history-title"
          className={cn('text-base font-semibold', themed ? 'text-ink' : 'text-white')}
        >
          Delete all history?
        </h4>
        <p
          id="clear-history-detail"
          className={cn('text-sm', themed ? 'text-muted' : 'text-white/70')}
        >
          {describeCount(count)}
        </p>
        <div className="flex justify-end gap-2">
          <button
            autoFocus
            onClick={onCancel}
            className={cn(
              'px-3 py-1.5 rounded-md text-sm',
              themed
                ? 'border border-line text-ink hover:bg-canvas'
                : 'bg-white/10 text-white hover:bg-white/20'
            )}
          >
            Cancel
          </button>
          <button
            onClick={onConfirm}
            className="px-3 py-1.5 rounded-md text-sm bg-red-500 text-white hover:bg-red-600"
          >
            Delete
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * Deletes the whole history after a confirmation.
 *
 * The native menu cannot render this modal, so the menu bar has its own
 * dialog; both end in the same clear.
 */
export function ClearHistory({ count, onClear }: ClearHistoryProps) {
  const [confirming, setConfirming] = useState(false);

  return (
    <div className="space-y-3">
      <h3 className="text-sm font-medium text-white/70">History</h3>
      <div className="flex items-center justify-between p-3 bg-white/5 rounded-lg">
        <span className="text-sm text-white">Delete every transcription</span>
        <button
          disabled={count === 0}
          onClick={() => setConfirming(true)}
          className="px-3 py-1.5 rounded-md text-xs bg-red-500/20 text-red-400 hover:bg-red-500/30 disabled:opacity-40 disabled:hover:bg-red-500/20"
        >
          Clear all history
        </button>
      </div>

      {confirming && (
        <ClearHistoryDialog
          count={count}
          onCancel={() => setConfirming(false)}
          onConfirm={() => {
            setConfirming(false);
            onClear();
          }}
        />
      )}
    </div>
  );
}
