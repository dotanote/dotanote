import { useState } from 'react';

import { Button } from '../ui';
import { StepLayout } from './StepLayout';

interface DoneStepProps {
  busy: boolean;
  error: string | null;
  onBack: () => void;
  onDone: (openAtLogin: boolean) => void;
}

export function DoneStep({ busy, error, onBack, onDone }: DoneStepProps) {
  const [openAtLogin, setOpenAtLogin] = useState(true);

  return (
    <StepLayout
      step={5}
      title="You're all set."
      onBack={onBack}
      actions={
        <Button tone="primary" disabled={busy} onClick={() => onDone(openAtLogin)}>
          Done
        </Button>
      }
    >
      <p className="text-sm text-muted">
        dotanote lives in the menu bar. Tap fn in any app to dictate.
      </p>

      <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-line bg-surface px-4 py-3 text-sm text-ink">
        <input
          type="checkbox"
          checked={openAtLogin}
          onChange={(event) => setOpenAtLogin(event.target.checked)}
          className="h-4 w-4 accent-accent"
        />
        Open dotanote when I log in
      </label>

      {error && (
        <p role="alert" className="text-xs text-danger">
          {error}
        </p>
      )}
    </StepLayout>
  );
}
