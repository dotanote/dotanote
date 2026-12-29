import { NO_MODEL_MESSAGE } from '../services/engines/desktopStatus';
import { DesktopModelCatalog, DesktopModelCatalogEntry, DesktopModelState } from '../types';

/** States a model goes through while it is being installed or loaded. */
const TRANSIENT_STATES: DesktopModelState[] = ['downloading', 'extracting', 'verifying', 'loading'];

/** States that mean the files are on this Mac or on their way. */
const PRESENT_STATES: DesktopModelState[] = ['installed', 'ready', ...TRANSIENT_STATES];

export interface FooterStatus {
  /** The active model, or empty when the catalog is not known yet. */
  modelName: string;
  /** Ready, Loading model…, Downloading N%, Model unavailable or the no-model hint. */
  text: string;
  /** Shown after the text in the same line, for example the dictation key next to Ready. */
  detail?: string;
  tone: 'ok' | 'busy' | 'error' | 'idle';
}

export function isTransient(entry: DesktopModelCatalogEntry): boolean {
  return TRANSIENT_STATES.includes(entry.status);
}

/** True when no model is installed and none is being downloaded. */
export function hasNoModel(catalog: DesktopModelCatalog | null): boolean {
  if (!catalog) return false;
  return !catalog.models.some((entry) => PRESENT_STATES.includes(entry.status));
}

/** The line of the footer bar: the active model and what it is doing. */
export function footerStatus(catalog: DesktopModelCatalog | null): FooterStatus {
  if (!catalog) return { modelName: '', text: 'Loading model…', tone: 'busy' };

  const active = catalog.models.find((entry) => entry.modelId === catalog.activeModelId);
  // A failed download is shown as unavailable, not as a missing model.
  if (active?.status !== 'error' && hasNoModel(catalog)) {
    return { modelName: '', text: NO_MODEL_MESSAGE, tone: 'error' };
  }
  if (!active) return { modelName: '', text: 'Model unavailable', tone: 'error' };

  switch (active.status) {
    case 'downloading':
      return {
        modelName: active.displayName,
        text: `Downloading ${Math.round((active.progress ?? 0) * 100)}%`,
        tone: 'busy',
      };
    case 'extracting':
    case 'verifying':
    case 'loading':
      return { modelName: active.displayName, text: 'Loading model…', tone: 'busy' };
    case 'error':
      return { modelName: active.displayName, text: 'Model unavailable', tone: 'error' };
    case 'not-installed':
      return { modelName: active.displayName, text: NO_MODEL_MESSAGE, tone: 'error' };
    default:
      return { modelName: active.displayName, text: 'Ready', tone: 'ok' };
  }
}
