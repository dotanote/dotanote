import { useState } from 'react';

interface ClearHistoryProps {
  count: number;
  onClear: () => void;
}

function describeCount(count: number): string {
  const subject = count === 1 ? 'the 1 transcription' : `all ${count} transcriptions`;
  return `This deletes ${subject}, pinned ones included. It cannot be undone.`;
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
        <div
          data-testid="clear-history-backdrop"
          onClick={(event) => {
            if (event.target === event.currentTarget) setConfirming(false);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape') setConfirming(false);
          }}
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60"
        >
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="clear-history-title"
            aria-describedby="clear-history-detail"
            className="w-96 space-y-4 rounded-2xl border border-white/10 bg-[#141414] p-6"
          >
            <h4 id="clear-history-title" className="text-base font-semibold text-white">
              Delete all history?
            </h4>
            <p id="clear-history-detail" className="text-sm text-white/70">
              {describeCount(count)}
            </p>
            <div className="flex justify-end gap-2">
              <button
                autoFocus
                onClick={() => setConfirming(false)}
                className="px-3 py-1.5 rounded-md text-sm bg-white/10 text-white hover:bg-white/20"
              >
                Cancel
              </button>
              <button
                onClick={() => {
                  setConfirming(false);
                  onClear();
                }}
                className="px-3 py-1.5 rounded-md text-sm bg-red-500 text-white hover:bg-red-600"
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
