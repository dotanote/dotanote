import { Check, Copy, Download, Loader2, Pin, Trash2, X } from 'lucide-react';
import { ReactNode, memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { ClearHistoryDialog } from '../../components/ClearHistory';
import { sortHistory } from '../../lib/history';
import { cn } from '../../lib/utils';
import { TranscriptionResult } from '../../services/transcription';
import { getDesktopBridge } from '../../services/engines/desktopBridge';
import { DesktopExportRequest, MagicFormat } from '../../types';
import { copyText } from '../clipboard';
import { AudioPlayer } from '../AudioPlayer';
import { MagicFormatIcon } from '../icons/MagicFormatIcon';
import { Button, PageTitle } from '../ui';

/** Longer texts are clamped to a few lines and offer "Show more". */
const CLAMP_FROM_CHARACTERS = 220;

/** How long a copy button shows its result. */
const COPY_FEEDBACK_MS = 1500;

/** How long the result of an export stays under the title. */
const EXPORT_FEEDBACK_MS = 5000;

type ExportFormat = DesktopExportRequest['format'];

const EXPORT_FORMATS: { format: ExportFormat; label: string }[] = [
  { format: 'markdown', label: 'Markdown' },
  { format: 'txt', label: 'Plain text' },
  { format: 'pdf', label: 'PDF' },
];

type ExportFeedback = { tone: 'saved' | 'failed'; message: string };

/** The text the card shows as the result: the formatted version when there is one. */
function exportedText(entry: TranscriptionResult): string {
  return entry.enhancedText || entry.text;
}

function fileNameOf(path: string): string {
  return path.split(/[\\/]/).pop() || path;
}

/** The Magic Format action; only offered when the experimental cloud features are on. */
export interface MagicFormatActions {
  formats: MagicFormat[];
  onEnhance: (id: string, formatId?: string) => void;
}

interface HistoryPageProps {
  entries: TranscriptionResult[];
  /** The display name of a model by its id; the name saved with the entry is the fallback. */
  modelNames: Record<string, string>;
  onDelete: (id: string) => void;
  onPin: (id: string) => void;
  onClear: () => void;
  /** The length in milliseconds of the audio of each note that has some, by entry id. */
  audio?: Record<string, number>;
  magicFormat?: MagicFormatActions;
  /** A shortcut asked for the Export all menu; it opens and `onExportRequestHandled` follows. */
  exportRequested?: boolean;
  onExportRequestHandled?: () => void;
  /** The keys of the Export all shortcut, shown as the button's tooltip. */
  exportKeys?: string;
}

function modelLabel(entry: TranscriptionResult, names: Record<string, string>): string {
  const modelId = entry.metadata?.modelId;
  return (modelId && names[modelId]) || entry.metadata?.modelName || '';
}

function formatTime(timestamp: number): string {
  return new Date(timestamp).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
}

export function HistoryPage({
  entries,
  modelNames,
  onDelete,
  onPin,
  onClear,
  audio,
  magicFormat,
  exportRequested,
  onExportRequestHandled,
  exportKeys,
}: HistoryPageProps) {
  const [confirming, setConfirming] = useState(false);
  const [feedback, setFeedback] = useState<ExportFeedback | null>(null);
  const feedbackTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const sorted = useMemo(() => sortHistory(entries), [entries]);
  const canExport = typeof getDesktopBridge()?.exportNotes === 'function';

  useEffect(() => () => clearTimeout(feedbackTimer.current), []);

  const showFeedback = useCallback((next: ExportFeedback) => {
    setFeedback(next);
    clearTimeout(feedbackTimer.current);
    feedbackTimer.current = setTimeout(() => setFeedback(null), EXPORT_FEEDBACK_MS);
  }, []);

  const exportNotes = useCallback(
    async (format: ExportFormat, notes: TranscriptionResult[], scope: 'one' | 'all') => {
      const bridge = getDesktopBridge();
      if (!bridge?.exportNotes) return;

      try {
        const result = await bridge.exportNotes({
          format,
          scope,
          notes: notes.map((note) => ({ text: exportedText(note), timestamp: note.timestamp })),
        });
        // Cancelling the Save As dialog is not an error and needs no message.
        if (result.saved) showFeedback({ tone: 'saved', message: `Saved ${fileNameOf(result.path)}` });
      } catch (error) {
        console.error('EXPORT_FAILED', error);
        showFeedback({
          tone: 'failed',
          message: error instanceof Error && error.message ? error.message : 'The notes could not be exported.',
        });
      }
    },
    [showFeedback]
  );

  const exportOne = useCallback(
    (format: ExportFormat, entry: TranscriptionResult) => void exportNotes(format, [entry], 'one'),
    [exportNotes]
  );

  // Newest first, ignoring pins: the file reads as a timeline.
  const exportAll = (format: ExportFormat) =>
    void exportNotes(format, [...entries].sort((a, b) => b.timestamp - a.timestamp), 'all');

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <PageTitle>Home</PageTitle>
        <div className="flex items-center gap-2">
          {canExport && (
            <ExportMenu
              placement="below"
              onChoose={exportAll}
              openRequested={exportRequested && entries.length > 0}
              onOpenHandled={onExportRequestHandled}
              trigger={(toggle) => (
                <span title={exportKeys ? `Export all (${exportKeys})` : undefined}>
                  <Button disabled={entries.length === 0} onClick={toggle}>
                    Export all
                  </Button>
                </span>
              )}
            />
          )}
          <Button tone="danger" disabled={entries.length === 0} onClick={() => setConfirming(true)}>
            Clear all history
          </Button>
        </div>
      </div>

      {feedback && (
        <p
          role={feedback.tone === 'failed' ? 'alert' : 'status'}
          className={cn('text-xs', feedback.tone === 'failed' ? 'text-danger' : 'text-ok')}
        >
          {feedback.message}
        </p>
      )}

      {sorted.length === 0 ? (
        <p className="rounded-xl border border-dashed border-line px-4 py-10 text-center text-sm text-muted">
          No transcriptions yet. Tap fn in any app to start.
        </p>
      ) : (
        <ul className="space-y-3">
          {sorted.map((entry) => (
            <HistoryEntry
              key={entry.id}
              entry={entry}
              modelName={modelLabel(entry, modelNames)}
              onDelete={onDelete}
              onPin={onPin}
              audioMs={audio?.[entry.id]}
              magicFormat={magicFormat}
              onExport={canExport ? exportOne : undefined}
            />
          ))}
        </ul>
      )}

      {confirming && (
        <ClearHistoryDialog
          tone="themed"
          count={entries.length}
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

interface HistoryEntryProps {
  entry: TranscriptionResult;
  modelName: string;
  onDelete: (id: string) => void;
  onPin: (id: string) => void;
  audioMs?: number;
  magicFormat?: MagicFormatActions;
  /** Absent when the desktop bridge cannot export. */
  onExport?: (format: ExportFormat, entry: TranscriptionResult) => void;
}

const HistoryEntry = memo(function HistoryEntry({
  entry,
  modelName,
  onDelete,
  onPin,
  audioMs,
  magicFormat,
  onExport,
}: HistoryEntryProps) {
  const [expanded, setExpanded] = useState(false);
  const [copied, setCopied] = useState<'text' | 'formatted' | 'failed' | null>(null);
  const long = entry.text.length > CLAMP_FROM_CHARACTERS;
  const resetTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => () => clearTimeout(resetTimer.current), []);

  const copy = (value: string, which: 'text' | 'formatted') => {
    // "Copied" is only shown once the clipboard really has the text.
    copyText(value)
      .then(() => setCopied(which))
      .catch(() => setCopied('failed'))
      .finally(() => {
        clearTimeout(resetTimer.current);
        resetTimer.current = setTimeout(() => setCopied(null), COPY_FEEDBACK_MS);
      });
  };

  const pinnedFormats = magicFormat?.formats.filter((format) => format.isPinned && !format.isDefault) ?? [];

  return (
    <li
      className={cn(
        'rounded-xl border bg-surface p-4',
        entry.isPinned ? 'border-accent' : 'border-line'
      )}
    >
      <p
        className={cn(
          'whitespace-pre-wrap text-sm text-ink',
          long && !expanded && 'line-clamp-3'
        )}
      >
        {entry.text}
      </p>
      {long && (
        <button
          type="button"
          onClick={() => setExpanded((value) => !value)}
          className="mt-1 text-xs text-accent hover:underline"
        >
          {expanded ? 'Show less' : 'Show more'}
        </button>
      )}

      {entry.enhancedText && (
        <div className="mt-3 rounded-lg bg-accent-soft p-3">
          <div className="mb-1 flex items-center justify-between">
            <span className="flex items-center gap-1 text-[11px] font-medium uppercase tracking-wider text-accent">
              <MagicFormatIcon size={12} /> Magic Format
            </span>
            <button
              type="button"
              aria-label="Copy formatted text"
              onClick={() => copy(entry.enhancedText ?? '', 'formatted')}
              className="text-muted hover:text-ink"
            >
              {copied === 'formatted' ? <Check size={14} /> : copied === 'failed' ? <X size={14} /> : <Copy size={14} />}
            </button>
          </div>
          <p className="whitespace-pre-wrap text-sm text-ink">{entry.enhancedText}</p>
        </div>
      )}

      {audioMs !== undefined && <AudioPlayer id={entry.id} durationMs={audioMs} />}

      <div className="mt-3 flex items-center justify-between gap-3">
        <div className="min-w-0 truncate text-xs text-muted">
          {formatTime(entry.timestamp)}
          {modelName && ` · ${modelName}`}
        </div>
        {copied && (
          <span role="status" className={cn('text-xs', copied === 'failed' ? 'text-danger' : 'text-ok')}>
            {copied === 'failed' ? 'Copy failed' : 'Copied'}
          </span>
        )}
        <div className="flex shrink-0 items-center gap-1">
          {magicFormat && !entry.enhancedText && (
            <>
              {pinnedFormats.map((format) => (
                <EntryButton
                  key={format.id}
                  label={`Magic Format: ${format.name}`}
                  disabled={entry.isEnhancing}
                  onClick={() => magicFormat.onEnhance(entry.id, format.id)}
                >
                  <span className="text-xs">{format.name}</span>
                </EntryButton>
              ))}
              <EntryButton
                label="Magic Format"
                disabled={entry.isEnhancing}
                onClick={() => magicFormat.onEnhance(entry.id)}
              >
                {entry.isEnhancing ? (
                  <Loader2 size={14} className="animate-spin" />
                ) : (
                  <MagicFormatIcon size={14} />
                )}
              </EntryButton>
            </>
          )}
          <EntryButton
            label={entry.isPinned ? 'Unpin' : 'Pin'}
            onClick={() => onPin(entry.id)}
            active={entry.isPinned}
            pressed={entry.isPinned ?? false}
          >
            <Pin size={14} />
          </EntryButton>
          <EntryButton label="Copy" onClick={() => copy(entry.text, 'text')}>
            {copied === 'text' ? <Check size={14} /> : copied === 'failed' ? <X size={14} /> : <Copy size={14} />}
          </EntryButton>
          {onExport && (
            <ExportMenu
              placement="above"
              onChoose={(format) => onExport(format, entry)}
              trigger={(toggle, expanded) => (
                <EntryButton label="Export" onClick={toggle} expanded={expanded}>
                  <Download size={14} />
                </EntryButton>
              )}
            />
          )}
          <EntryButton label="Delete" onClick={() => onDelete(entry.id)} danger>
            <Trash2 size={14} />
          </EntryButton>
        </div>
      </div>
    </li>
  );
});

function EntryButton({
  label,
  onClick,
  children,
  active,
  danger,
  disabled,
  pressed,
  expanded,
}: {
  label: string;
  onClick: () => void;
  children: ReactNode;
  active?: boolean;
  danger?: boolean;
  disabled?: boolean;
  pressed?: boolean;
  /** Set on a button that opens a menu. */
  expanded?: boolean;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={pressed}
      aria-haspopup={expanded === undefined ? undefined : 'menu'}
      aria-expanded={expanded}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        'flex h-7 min-w-7 items-center justify-center rounded-md px-1.5 text-muted hover:bg-canvas disabled:opacity-50',
        active && 'text-accent',
        danger ? 'hover:text-danger' : 'hover:text-ink'
      )}
    >
      {children}
    </button>
  );
}

interface ExportMenuProps {
  trigger: (toggle: () => void, expanded: boolean) => ReactNode;
  onChoose: (format: ExportFormat) => void;
  /** Cards sit low in the list, so their menu opens upwards. */
  placement: 'above' | 'below';
  /** Opens the menu from outside, for a shortcut, and puts the focus in it. */
  openRequested?: boolean;
  onOpenHandled?: () => void;
}

/** A button with a small menu of formats; a choice closes it. */
function ExportMenu({ trigger, onChoose, placement, openRequested, onOpenHandled }: ExportMenuProps) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  // Opened while rendering, so the menu is on screen before the effect below moves the focus into it.
  if (openRequested && !open) setOpen(true);

  // Without the focus inside, Escape and the arrow keys would act on whatever was focused before.
  useEffect(() => {
    if (!openRequested) return;
    root.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    onOpenHandled?.();
  }, [openRequested, onOpenHandled]);

  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  return (
    <div
      ref={root}
      className="relative"
      onKeyDown={(event) => {
        if (event.key === 'Escape') setOpen(false);
      }}
    >
      {trigger(() => setOpen((value) => !value), open)}
      {open && (
        <div
          role="menu"
          className={cn(
            'absolute right-0 z-10 w-36 rounded-lg border border-line bg-surface p-1 shadow-lg',
            placement === 'above' ? 'bottom-full mb-1' : 'top-full mt-1'
          )}
        >
          {EXPORT_FORMATS.map(({ format, label }) => (
            <button
              key={format}
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                onChoose(format);
              }}
              className="block w-full rounded-md px-2.5 py-1.5 text-left text-sm text-ink hover:bg-canvas"
            >
              {label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
