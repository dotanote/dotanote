import { LucideIcon } from 'lucide-react';
import { ReactNode, useId } from 'react';

import { cn } from '../lib/utils';

/** A titled group of rows. */
export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <h2 className="px-1 text-xs font-medium uppercase tracking-wider text-muted">{title}</h2>
      <div className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
        {children}
      </div>
    </section>
  );
}

interface RowProps {
  label: string;
  description?: ReactNode;
  children?: ReactNode;
}

/** A label and one line of help on the left, the control on the right. */
export function Row({ label, description, children }: RowProps) {
  return (
    <div className="flex items-center justify-between gap-4 px-4 py-3">
      <div className="min-w-0">
        <div className="text-sm font-medium text-ink">{label}</div>
        {description && <p className="mt-0.5 text-xs text-muted">{description}</p>}
      </div>
      {children && <div className="flex shrink-0 items-center gap-2">{children}</div>}
    </div>
  );
}

interface SwitchProps {
  label: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (value: boolean) => void;
}

export function Switch({ label, checked, disabled, onChange }: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        'relative h-5 w-9 rounded-full transition-colors disabled:opacity-50',
        checked ? 'bg-accent' : 'bg-line'
      )}
    >
      <span
        className={cn(
          'absolute top-0.5 left-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform',
          checked && 'translate-x-4'
        )}
      />
    </button>
  );
}

interface SelectProps {
  label: string;
  value: string;
  options: { value: string; label: string }[];
  disabled?: boolean;
  onChange: (value: string) => void;
}

export function Select({ label, value, options, disabled, onChange }: SelectProps) {
  const id = useId();

  return (
    <select
      id={id}
      aria-label={label}
      value={value}
      disabled={disabled}
      onChange={(event) => onChange(event.target.value)}
      className="rounded-lg border border-line bg-surface px-2.5 py-1.5 text-sm text-ink focus:border-accent focus:outline-none disabled:opacity-50"
    >
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  );
}

type ButtonTone = 'primary' | 'secondary' | 'danger';

interface ButtonProps {
  children: ReactNode;
  onClick: () => void;
  tone?: ButtonTone;
  disabled?: boolean;
  label?: string;
}

const BUTTON_TONES: Record<ButtonTone, string> = {
  primary: 'bg-accent text-accent-ink hover:opacity-90',
  secondary: 'border border-line bg-surface text-ink hover:bg-canvas',
  danger: 'border border-line bg-surface text-danger hover:bg-canvas',
};

export function Button({ children, onClick, tone = 'secondary', disabled, label }: ButtonProps) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        'rounded-lg px-3 py-1.5 text-sm font-medium transition-colors disabled:opacity-50',
        BUTTON_TONES[tone]
      )}
    >
      {children}
    </button>
  );
}

export function Chip({ children }: { children: ReactNode }) {
  return (
    <span className="rounded-full border border-line px-2 py-0.5 text-[11px] text-muted">
      {children}
    </span>
  );
}

/** A message above the content: `warn` asks for an action, `error` reports a failure. */
export function Banner({
  tone,
  children,
  action,
}: {
  tone: 'warn' | 'error';
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={cn(
        'flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm',
        tone === 'warn' ? 'border-warn/40 text-warn' : 'border-danger/40 text-danger'
      )}
    >
      <span>{children}</span>
      {action}
    </div>
  );
}

export function PageTitle({ children }: { children: ReactNode }) {
  return <h1 className="text-lg font-semibold text-ink">{children}</h1>;
}

export function Wordmark() {
  return (
    <div className="flex items-center gap-1.5 px-3 pb-4 pt-5 text-lg font-semibold tracking-tight text-ink">
      <span>dotanote</span>
      <span aria-hidden="true" className="h-2 w-2 translate-y-0.5 rounded-full bg-accent" />
    </div>
  );
}

/** The small icon button on the edge of a side panel that closes or reopens it. */
export function PanelToggle({
  icon: Icon,
  label,
  expanded,
  onClick,
}: {
  icon: LucideIcon;
  label: string;
  expanded: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-expanded={expanded}
      onClick={onClick}
      className="flex h-7 min-w-7 shrink-0 items-center justify-center rounded-md text-muted hover:text-ink"
    >
      <Icon size={16} />
    </button>
  );
}

/** A quiet action that reads as a link, for the way out of a step. */
export function LinkButton({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="text-sm text-muted underline decoration-line underline-offset-2 hover:text-ink"
    >
      {children}
    </button>
  );
}
