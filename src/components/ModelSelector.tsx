import { useState } from 'react';
import { Check } from 'lucide-react';

import { cn } from '../lib/utils';
import { DesktopModelCatalogEntry } from '../types';
import { useDesktopModelCatalog } from '../services/engines/desktopCatalog';
import { getDesktopBridge } from '../services/engines/desktopBridge';
import { describeDesktopModelStatus } from '../services/engines/desktopStatus';

interface ModelSelectorProps {
  /** The selector is closed while the user can record or dictate. */
  disabled?: boolean;
}

/** Why the streaming model cannot be chosen yet. */
const STREAMING_REASON = 'Live dictation is coming soon';

/** How often the catalog is asked again while a model is being installed. */
const POLL_INTERVAL_MS = 1000;

/** The size of a model on disk, in the unit the catalog reports. */
function formatSize(bytes: number | undefined): string {
  if (!bytes) {
    return '';
  }

  return `${Math.round(bytes / (1024 * 1024))} MiB`;
}

/**
 * The message of an IPC failure.
 *
 * Electron puts the channel in front of the message, so only the reason the
 * main process gave is shown.
 */
function failureMessage(failure: unknown): string {
  if (failure instanceof Error) {
    const raw = failure.message;
    const marker = 'Error: ';
    const index = raw.lastIndexOf(marker);

    return index >= 0 ? raw.slice(index + marker.length) : raw;
  }

  return typeof failure === 'string' ? failure : '';
}

/**
 * The local models of the app and the one that is active.
 *
 * Choosing a model that is not installed downloads it, so the selector is
 * closed while the user can record: a switch blocks the dictation for the
 * whole download.
 */
export function ModelSelector({ disabled = false }: ModelSelectorProps) {
  const { catalog, refresh } = useDesktopModelCatalog(POLL_INTERVAL_MS);
  const [switching, setSwitching] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!catalog) {
    return <div className="text-sm text-white/40">The local models are only available in the desktop app.</div>;
  }

  const choose = async (modelId: string) => {
    const bridge = getDesktopBridge();
    if (!bridge || disabled || switching) {
      return;
    }

    setSwitching(true);
    setError(null);

    try {
      await bridge.selectModel(modelId);
    } catch (failure) {
      setError(failureMessage(failure));
    } finally {
      setSwitching(false);
      void refresh();
    }
  };

  return (
    <div className="space-y-4 max-w-xl">
      <div className="space-y-3">
        {catalog.models.map((entry) => (
          <ModelRow
            key={entry.modelId}
            entry={entry}
            active={entry.modelId === catalog.activeModelId}
            switching={switching}
            disabled={disabled}
            onChoose={() => void choose(entry.modelId)}
          />
        ))}
      </div>
      {error && <p className="text-xs text-red-400">{error}</p>}
    </div>
  );
}

function ModelRow({
  entry,
  active,
  switching,
  disabled,
  onChoose,
}: {
  entry: DesktopModelCatalogEntry;
  active: boolean;
  switching: boolean;
  disabled: boolean;
  onChoose: () => void;
}) {
  const streaming = entry.kind === 'streaming';
  const copy = describeDesktopModelStatus(
    {
      status: entry.status,
      modelName: entry.displayName,
      progress: entry.progress,
      message: entry.message,
    },
    { hasCloudKeys: false }
  );

  const size = formatSize(entry.sizeBytes);

  return (
    <div className="flex items-center justify-between gap-4 p-3 rounded-xl border border-white/5 bg-[#151619]">
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <span className="text-sm text-white truncate">{entry.displayName}</span>
          {active && (
            <span className="px-2 py-0.5 rounded-full text-[9px] font-bold uppercase tracking-wider bg-white/10 text-white/70">
              Active
            </span>
          )}
        </div>
        <div className="text-xs text-white/40">
          {size && <span>{size}</span>}
          {size && ' · '}
          <span>{copy.message}</span>
        </div>
        {streaming && <div className="text-xs text-white/30">{STREAMING_REASON}</div>}
        {entry.license && (
          <div className="text-[11px] text-white/30">
            <span>{entry.license.attribution}</span>
            {' · '}
            <a
              href={entry.license.url}
              target="_blank"
              rel="noreferrer"
              title={entry.license.name}
              className="underline decoration-white/20 hover:text-white/60"
            >
              {entry.license.id}
            </a>
          </div>
        )}
      </div>
      <button
        onClick={onChoose}
        disabled={streaming || active || disabled || switching}
        aria-label={`Use ${entry.displayName}`}
        className={cn(
          'px-3 py-1.5 rounded-lg text-xs font-medium transition-colors border',
          streaming || active || disabled || switching
            ? 'border-white/5 text-white/20 cursor-not-allowed'
            : 'border-white/20 text-white/80 hover:bg-white/10 hover:text-white'
        )}
      >
        {active ? <Check size={14} /> : 'Use'}
      </button>
    </div>
  );
}
