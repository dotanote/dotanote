import { cn } from '../../lib/utils';
import { Button } from '../ui';
import { ONBOARDING_LANGUAGES, OnboardingLanguage, validateLanguages } from './languages';
import { StepLayout } from './StepLayout';

interface LanguagesStepProps {
  selected: OnboardingLanguage[];
  onChange: (selected: OnboardingLanguage[]) => void;
  busy: boolean;
  error: string | null;
  onContinue: () => void;
}

export function LanguagesStep({ selected, onChange, busy, error, onContinue }: LanguagesStepProps) {
  const invalid = validateLanguages(selected);

  const toggle = (code: OnboardingLanguage) => {
    onChange(
      selected.includes(code)
        ? selected.filter((entry) => entry !== code)
        : ONBOARDING_LANGUAGES.map((entry) => entry.code).filter(
            (entry) => entry === code || selected.includes(entry)
          )
    );
  };

  return (
    <StepLayout
      step={1}
      title="Which languages will you dictate in?"
      actions={
        <Button tone="primary" disabled={invalid !== null || busy} onClick={onContinue}>
          Continue
        </Button>
      }
    >
      <ul className="space-y-2">
        {ONBOARDING_LANGUAGES.map(({ code, label }) => (
          <li key={code}>
            <label
              className={cn(
                'flex cursor-pointer items-center gap-3 rounded-xl border bg-surface px-4 py-3 text-sm text-ink',
                selected.includes(code) ? 'border-accent' : 'border-line'
              )}
            >
              <input
                type="checkbox"
                checked={selected.includes(code)}
                onChange={() => toggle(code)}
                aria-describedby={code === 'ca' ? 'catalan-note' : undefined}
                className="h-4 w-4 accent-accent"
              />
              {label}
            </label>
            {code === 'ca' && (
              <p id="catalan-note" className="mt-1 px-1 text-xs text-muted">
                Catalan needs a Whisper model.
              </p>
            )}
          </li>
        ))}
      </ul>

      {invalid && <p className="text-xs text-warn">{invalid}</p>}
      {error && (
        <p role="alert" className="text-xs text-danger">
          {error}
        </p>
      )}
    </StepLayout>
  );
}
