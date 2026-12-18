import { cn } from '../../lib/utils';
import { DesktopModelCatalog, DesktopModelCatalogEntry } from '../../types';
import { languageChips, megabytes, modelDescription } from '../model-copy';
import { isTransient } from '../model-status';
import { Button, Chip } from '../ui';
import { OnboardingLanguage } from './languages';
import { ModelRecommendation, ModelRole, recommendModels } from './models';
import { StepLayout } from './StepLayout';

const ROLE_LABEL: Record<ModelRole, string> = {
  recommended: 'Recommended',
  faster: 'Faster',
  accurate: 'More accurate',
};

interface ModelStepProps {
  languages: OnboardingLanguage[];
  catalog: DesktopModelCatalog | null;
  /** The model whose choice is being applied, kept by the assistant so it survives leaving the step. */
  choosing: string | null;
  error: string | null;
  onChoose: (modelId: string) => void;
  onBack: () => void;
  onContinue: () => void;
}

function isInstalled(entry: DesktopModelCatalogEntry): boolean {
  return entry.status === 'installed' || entry.status === 'ready';
}

export function ModelStep({
  languages,
  catalog,
  choosing,
  error,
  onChoose,
  onBack,
  onContinue,
}: ModelStepProps) {
  const cards = recommendModels(languages).flatMap((recommendation) => {
    const entry = catalog?.models.find((model) => model.modelId === recommendation.modelId);
    return entry ? [{ recommendation, entry }] : [];
  });

  return (
    <StepLayout
      step={3}
      title="Choose how dotanote listens"
      onBack={onBack}
      actions={
        <Button tone="primary" onClick={onContinue}>
          Continue
        </Button>
      }
    >
      <p className="text-sm text-muted">
        The model runs on this Mac. A download keeps going while you move on.
      </p>

      {!catalog && <p className="text-sm text-muted">Loading models…</p>}

      <ul className="space-y-3">
        {cards.map(({ recommendation, entry }) => (
          <ModelCard
            key={entry.modelId}
            recommendation={recommendation}
            entry={entry}
            active={catalog?.activeModelId === entry.modelId}
            choosing={choosing}
            onChoose={() => onChoose(entry.modelId)}
          />
        ))}
      </ul>

      {error && (
        <p role="alert" className="text-xs text-danger">
          {error}
        </p>
      )}
    </StepLayout>
  );
}

interface ModelCardProps {
  recommendation: ModelRecommendation;
  entry: DesktopModelCatalogEntry;
  active: boolean;
  choosing: string | null;
  onChoose: () => void;
}

function ModelCard({ recommendation, entry, active, choosing, onChoose }: ModelCardProps) {
  const installed = isInstalled(entry);
  const transient = isTransient(entry);
  const percent = Math.round((entry.progress ?? 0) * 100);
  const description = modelDescription(entry.modelId);
  const chips = languageChips(entry.languages);

  return (
    <li
      aria-label={entry.displayName}
      className={cn(
        'rounded-xl border bg-surface p-4',
        recommendation.role === 'recommended' ? 'border-accent' : 'border-line'
      )}
    >
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0 space-y-1">
          <div className="text-[11px] font-medium uppercase tracking-wider text-accent">
            {ROLE_LABEL[recommendation.role]}
          </div>
          <div className="text-sm font-medium text-ink">{entry.displayName}</div>
          {description && <p className="text-xs text-muted">{description}</p>}
          {recommendation.note && <p className="text-xs text-warn">{recommendation.note}</p>}
          <div className="flex flex-wrap items-center gap-1.5">
            {chips.map((chip) => (
              <Chip key={chip}>{chip}</Chip>
            ))}
            {installed && <Chip>Installed</Chip>}
          </div>
        </div>

        <div className="shrink-0">
          {transient ? (
            <span className="text-xs text-muted">
              {entry.status === 'downloading' ? `Downloading ${percent}%` : 'Loading…'}
            </span>
          ) : active && installed ? (
            <span className="text-xs font-medium text-ok">In use</span>
          ) : choosing === entry.modelId ? (
            <Button disabled onClick={onChoose}>
              Starting…
            </Button>
          ) : installed ? (
            <Button tone="primary" disabled={choosing !== null} onClick={onChoose}>
              Use
            </Button>
          ) : (
            <Button tone="primary" disabled={choosing !== null} onClick={onChoose}>
              {`Download ${megabytes(entry.sizeBytes)} MB`}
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
          aria-valuenow={percent}
          className="mt-3 h-1.5 overflow-hidden rounded-full bg-line"
        >
          <div className="h-full rounded-full bg-accent transition-all" style={{ width: `${percent}%` }} />
        </div>
      )}

      {entry.status === 'error' && entry.message && (
        <p className="mt-2 text-xs text-danger">{entry.message}</p>
      )}
    </li>
  );
}
