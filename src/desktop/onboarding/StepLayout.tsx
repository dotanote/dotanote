import { ReactNode } from 'react';

import { cn } from '../../lib/utils';
import { Button, Wordmark } from '../ui';
import { STEP_COUNT } from './progress';

interface StepLayoutProps {
  step: number;
  title: string;
  children: ReactNode;
  /** Absent on the first step. */
  onBack?: () => void;
  actions: ReactNode;
}

/** The frame every step shares: where the user is, the content, and Back with the way forward. */
export function StepLayout({ step, title, children, onBack, actions }: StepLayoutProps) {
  return (
    <div className="flex h-screen flex-col bg-canvas text-ink">
      <header className="flex items-center justify-between pl-5 pr-8">
        <Wordmark />
        <span className="text-xs text-muted">{`Step ${step} of ${STEP_COUNT}`}</span>
      </header>

      <div aria-hidden="true" className="mx-8 flex gap-1.5">
        {Array.from({ length: STEP_COUNT }, (_, index) => (
          <span
            key={index}
            className={cn('h-1 flex-1 rounded-full', index < step ? 'bg-accent' : 'bg-line')}
          />
        ))}
      </div>

      <main className="min-h-0 flex-1 overflow-y-auto px-8 py-6">
        <div className="mx-auto max-w-xl space-y-5">
          <h1 className="text-xl font-semibold text-ink">{title}</h1>
          {children}
        </div>
      </main>

      <footer className="flex items-center justify-between border-t border-line bg-sidebar px-8 py-3">
        {onBack ? <Button onClick={onBack}>Back</Button> : <span />}
        <div className="flex items-center gap-4">{actions}</div>
      </footer>
    </div>
  );
}
