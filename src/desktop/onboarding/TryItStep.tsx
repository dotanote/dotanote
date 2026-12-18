import { useEffect, useRef, useState } from 'react';

import { DesktopModelCatalog, DictationState } from '../../types';
import { isTransient } from '../model-status';
import { Button } from '../ui';
import { StepLayout } from './StepLayout';
import { TryItChannel } from './try-it';

type Outcome = { kind: 'none' } | { kind: 'got'; text: string } | { kind: 'failed' };

interface TryItStepProps {
  catalog: DesktopModelCatalog | null;
  dictationState: DictationState;
  tryIt: TryItChannel;
  onBack: () => void;
  onFinish: () => void;
}

function feedbackText(state: DictationState, outcome: Outcome): string {
  if (state === 'recording') return 'Listening…';
  if (state === 'transcribing') return 'Transcribing…';
  if (outcome.kind === 'got') return `Got it: ${outcome.text}`;
  if (outcome.kind === 'failed') return 'Nothing came through. Check the microphone permission.';

  return 'Waiting for you to dictate.';
}

export function TryItStep({ catalog, dictationState, tryIt, onBack, onFinish }: TryItStepProps) {
  const [text, setText] = useState('');
  const [outcome, setOutcome] = useState<Outcome>({ kind: 'none' });
  const [succeeded, setSucceeded] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    area.current?.focus();
  }, []);

  useEffect(
    () =>
      tryIt.listen((event) => {
        if (event.type === 'failed') {
          setOutcome({ kind: 'failed' });
          return;
        }

        setOutcome({ kind: 'got', text: event.text });
        setSucceeded(true);
        // With the window in front the main process does not paste into dotanote
        // itself, so the text is put in the area here. Pasted into another app,
        // it must not also appear here.
        if (document.hasFocus()) {
          setText((previous) => (previous ? `${previous} ${event.text}` : event.text));
        }
      }),
    [tryIt]
  );

  const downloading = catalog?.models.find(isTransient);
  const percent = Math.round((downloading?.progress ?? 0) * 100);

  return (
    <StepLayout
      step={4}
      title="Tap fn, say something, tap fn again."
      onBack={onBack}
      actions={
        succeeded ? (
          <Button tone="primary" onClick={onFinish}>
            Finish
          </Button>
        ) : (
          <Button onClick={onFinish}>Skip</Button>
        )
      }
    >
      <div className="space-y-2">
        <label htmlFor="try-it-area" className="text-sm font-medium text-ink">
          Try it here
        </label>
        <textarea
          id="try-it-area"
          ref={area}
          value={text}
          onChange={(event) => setText(event.target.value)}
          rows={5}
          className="w-full resize-none rounded-xl border border-line bg-surface p-3 text-sm text-ink focus:border-accent focus:outline-none"
        />
      </div>

      <p role="status" className="text-sm text-muted">
        {feedbackText(dictationState, outcome)}
      </p>

      {downloading && (
        <div className="space-y-1.5">
          <p className="text-xs text-muted">
            {downloading.status === 'downloading'
              ? `Downloading ${downloading.displayName}: ${percent}%`
              : `Getting ${downloading.displayName} ready…`}
          </p>
          {downloading.status === 'downloading' && (
            <div
              role="progressbar"
              aria-label={`Downloading ${downloading.displayName}`}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={percent}
              className="h-1.5 overflow-hidden rounded-full bg-line"
            >
              <div className="h-full rounded-full bg-accent transition-all" style={{ width: `${percent}%` }} />
            </div>
          )}
        </div>
      )}
    </StepLayout>
  );
}
