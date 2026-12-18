import { useState } from 'react';

import { cn } from '../../lib/utils';
import { DesktopModelCatalog, DesktopModelCatalogEntry } from '../../types';
import { ipcFailureMessage } from '../ipc-error';
import { languageChips, megabytes, modelDescription } from '../model-copy';
import { isTransient } from '../model-status';
import { Button, Chip, PageTitle } from '../ui';

interface ModelsPageProps {
  catalog: DesktopModelCatalog | null;
  /** Makes a model the active one, downloading it first when it is not on this Mac. */
  onUse: (modelId: string) => Promise<unknown>;
  /** Tries the download of the active model again. */
  onRetry: () => Promise<unknown>;
  /** Absent when the main process cannot delete models. */
  onDelete?: (modelId: string) => Promise<unknown>;
}

/** The size of a model, in the unit a person reads. */
function formatSize(bytes: number | undefined): string {
  const mb = megabytes(bytes);
  if (mb === 0) return '';
  return mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${mb} MB`;
}

/** The models of the app, split into those on this Mac and those to download. */
export function ModelsPage({ catalog, onUse, onRetry, onDelete }: ModelsPageProps) {
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!catalog) {
    return (
      <div className="space-y-4">
        <PageTitle>Models</PageTitle>
        <p className="text-sm text-muted">The models are only available in the desktop app.</p>
      </div>
    );
  }

  const run = async (id: string, action: () => Promise<unknown>, fallback: string) => {
    setBusy(id);
    setError(null);
    try {
      await action();
    } catch (failure) {
      setError(ipcFailureMessage(failure, fallback));
    } finally {
      setBusy(null);
    }
  };

  const isActive = (entry: DesktopModelCatalogEntry) => entry.modelId === catalog.activeModelId;
  const onThisMac = catalog.models.filter(
    (entry) => isActive(entry) || entry.status === 'installed' || entry.status === 'ready'
  );
  const available = catalog.models.filter((entry) => !onThisMac.includes(entry));

  const rows = (entries: DesktopModelCatalogEntry[]) =>
    entries.map((entry) => (
      <ModelRow
        key={entry.modelId}
        entry={entry}
        active={isActive(entry)}
        busy={busy !== null}
        confirmingDelete={confirmingDelete === entry.modelId}
        onUse={() => void run(entry.modelId, () => onUse(entry.modelId), 'The model could not be selected.')}
        onRetry={() => void run(entry.modelId, onRetry, 'The download could not be started.')}
        onAskDelete={onDelete ? () => setConfirmingDelete(entry.modelId) : undefined}
        onCancelDelete={() => setConfirmingDelete(null)}
        onConfirmDelete={() => {
          setConfirmingDelete(null);
          if (onDelete) {
            void run(entry.modelId, () => onDelete(entry.modelId), 'The model could not be deleted.');
          }
        }}
      />
    ));

  return (
    <div className="space-y-5">
      <PageTitle>Models</PageTitle>

      {error && (
        <p role="alert" className="text-xs text-danger">
          {error}
        </p>
      )}

      {onThisMac.length > 0 && (
        <section className="space-y-2">
          <h2 className="px-1 text-xs font-medium uppercase tracking-wider text-muted">
            On this Mac
          </h2>
          <ul className="space-y-2">{rows(onThisMac)}</ul>
        </section>
      )}

      {available.length > 0 && (
        <section className="space-y-2">
          <h2 className="px-1 text-xs font-medium uppercase tracking-wider text-muted">
            Available
          </h2>
          <ul className="space-y-2">{rows(available)}</ul>
        </section>
      )}
    </div>
  );
}

interface ModelRowProps {
  entry: DesktopModelCatalogEntry;
  active: boolean;
  busy: boolean;
  confirmingDelete: boolean;
  onUse: () => void;
  onRetry: () => void;
  onAskDelete?: () => void;
  onCancelDelete: () => void;
  onConfirmDelete: () => void;
}

function progressText(entry: DesktopModelCatalogEntry): string | null {
  switch (entry.status) {
    case 'downloading':
      return `Downloading ${Math.round((entry.progress ?? 0) * 100)}%`;
    case 'extracting':
      return 'Extracting…';
    case 'verifying':
      return 'Verifying…';
    case 'loading':
      return 'Loading…';
    default:
      return null;
  }
}

function ModelRow({
  entry,
  active,
  busy,
  confirmingDelete,
  onUse,
  onRetry,
  onAskDelete,
  onCancelDelete,
  onConfirmDelete,
}: ModelRowProps) {
  const streaming = entry.kind === 'streaming';
  const progress = progressText(entry);
  const chips = languageChips(entry.languages);
  const size = formatSize(entry.sizeBytes);
  const description = modelDescription(entry.modelId);
  const installed = entry.status === 'installed';
  const failed = entry.status === 'error';

  return (
    <li
      className={cn(
        'rounded-xl border bg-surface p-4',
        active ? 'border-accent' : 'border-line'
      )}
    >
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0 space-y-1">
          <div className="truncate text-sm font-medium text-ink">{entry.displayName}</div>
          {description && <p className="text-xs text-muted">{description}</p>}
          <div className="flex flex-wrap items-center gap-1.5">
            {chips.map((chip) => (
              <Chip key={chip}>{chip}</Chip>
            ))}
            {size && <span className="text-xs text-muted">{size}</span>}
            {entry.license && (
              <a
                href={entry.license.url}
                target="_blank"
                rel="noreferrer"
                title={entry.license.attribution}
                className="text-xs text-muted underline decoration-line hover:text-ink"
              >
                {entry.license.id}
              </a>
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {progress ? (
            <span className="text-xs text-muted">{progress}</span>
          ) : streaming ? (
            <span className="text-xs text-muted">Coming soon</span>
          ) : active && failed ? (
            <Button tone="primary" disabled={busy} onClick={onRetry}>
              Retry
            </Button>
          ) : active ? (
            <span
              role="radio"
              aria-checked="true"
              aria-label={`${entry.displayName} is the active model`}
              className="flex h-5 w-5 items-center justify-center rounded-full border-2 border-accent"
            >
              <span className="h-2.5 w-2.5 rounded-full bg-accent" />
            </span>
          ) : installed ? (
            <Button label={`Use ${entry.displayName}`} disabled={busy} onClick={onUse}>
              Use
            </Button>
          ) : (
            <Button
              tone="primary"
              label={`Download ${entry.displayName}`}
              disabled={busy}
              onClick={onUse}
            >
              Download
            </Button>
          )}
        </div>
      </div>

      {entry.status === 'downloading' && (
        <div
          role="progressbar"
          aria-label={`Downloading ${entry.displayName}`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round((entry.progress ?? 0) * 100)}
          className="mt-3 h-1.5 overflow-hidden rounded-full bg-line"
        >
          <div
            className="h-full rounded-full bg-accent transition-all"
            style={{ width: `${Math.round((entry.progress ?? 0) * 100)}%` }}
          />
        </div>
      )}

      {failed && entry.message && <p className="mt-2 text-xs text-danger">{entry.message}</p>}

      {installed && !active && onAskDelete && !isTransient(entry) && !confirmingDelete && (
        <div className="mt-2">
          <button
            type="button"
            aria-label={`Delete ${entry.displayName}`}
            onClick={onAskDelete}
            className="text-xs text-muted hover:text-danger"
          >
            Delete
          </button>
        </div>
      )}

      {confirmingDelete && (
        <div className="mt-3 flex items-center justify-between gap-3 rounded-lg bg-canvas px-3 py-2">
          <span className="text-xs text-ink">
            Delete {entry.displayName}? It frees {megabytes(entry.sizeBytes)} MB.
          </span>
          <div className="flex gap-2">
            <Button onClick={onCancelDelete}>Cancel</Button>
            <Button tone="danger" label={`Confirm delete ${entry.displayName}`} onClick={onConfirmDelete}>
              Delete
            </Button>
          </div>
        </div>
      )}
    </li>
  );
}
