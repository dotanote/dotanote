import { Clock, FileText, Mic, PanelRightClose, PanelRightOpen } from 'lucide-react';
import { ComponentType, ReactNode, useEffect, useMemo, useState } from 'react';

import { computeStats, formatNumber, formatTime } from '../lib/stats';
import { TranscriptionResult } from '../services/transcription';
import { PanelToggle, Row, Section } from './ui';

/** The periods roll over at midnight and on Monday, so the panel checks the clock now and then. */
const CLOCK_TICK_MS = 60_000;

function useNow(): Date {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), CLOCK_TICK_MS);
    return () => clearInterval(timer);
  }, []);

  return now;
}

function Counter({
  label,
  icon: Icon,
  tone = 'text-ink',
  children,
}: {
  label: string;
  icon: ComponentType<{ size?: number }>;
  tone?: string;
  children: ReactNode;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className="rounded-xl border border-line bg-surface px-4 py-3"
    >
      <div className="flex items-center gap-2 text-xs text-muted">
        <Icon size={14} />
        {label}
      </div>
      <div className={`mt-1 text-xl font-semibold tracking-tight ${tone}`}>{children}</div>
    </div>
  );
}

function plural(count: number, noun: string): string {
  return `${formatNumber(count)} ${noun}${count === 1 ? '' : 's'}`;
}

function Period({ label, words, notes }: { label: string; words: number; notes: number }) {
  return (
    <div role="group" aria-label={label}>
      <Row label={label} description={plural(notes, 'note')}>
        <span className="text-sm font-medium text-ink">{plural(words, 'word')}</span>
      </Row>
    </div>
  );
}

/**
 * The counters of the history, fixed to the right of every page. Closed, only
 * a narrow strip with the button to open it again stays.
 *
 * Words are those of the dictated text. A Magic Format result rewrites the
 * same note, so counting it would add the words twice.
 */
export function StatsPanel({
  entries,
  open,
  onToggle,
}: {
  entries: TranscriptionResult[];
  open: boolean;
  onToggle: () => void;
}) {
  const now = useNow();
  const stats = useMemo(() => computeStats(entries, now), [entries, now]);

  if (!open) {
    return (
      <div className="flex w-12 shrink-0 flex-col items-center border-l border-line bg-sidebar pt-4">
        <PanelToggle icon={PanelRightOpen} label="Show statistics" expanded={false} onClick={onToggle} />
      </div>
    );
  }

  return (
    <aside
      aria-label="Statistics"
      className="w-52 shrink-0 space-y-4 overflow-y-auto border-l border-line bg-sidebar px-3 pb-4 pt-4"
    >
      <div className="flex items-center justify-between">
        <h2 className="px-1 text-xs font-medium uppercase tracking-wider text-muted">Statistics</h2>
        <PanelToggle icon={PanelRightClose} label="Hide statistics" expanded onClick={onToggle} />
      </div>

      <div className="space-y-2">
        <Counter label="Words dictated" icon={Mic}>
          {formatNumber(stats.words)}
        </Counter>
        <Counter label="Time saved" icon={Clock} tone="text-accent">
          {formatTime(stats.timeSavedMinutes)}
        </Counter>
        <Counter label="Notes" icon={FileText}>
          {formatNumber(stats.notes)}
        </Counter>
      </div>

      <Section title="Activity">
        <Period label="Today" words={stats.today.words} notes={stats.today.notes} />
        <Period label="This week" words={stats.week.words} notes={stats.week.notes} />
      </Section>
    </aside>
  );
}
