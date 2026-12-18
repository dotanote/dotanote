import { useCallback, useState } from 'react';

import { AppSettings } from '../../hooks/useAppSettings';
import { DesktopModelCatalog, DictationLanguage, DictationState } from '../../types';
import { getDesktopBridge } from '../../services/engines/desktopBridge';
import { ipcFailureMessage } from '../ipc-error';
import { DoneStep } from './DoneStep';
import { LanguagesStep } from './LanguagesStep';
import { OnboardingLanguage, preselectLanguages } from './languages';
import { ModelStep } from './ModelStep';
import { PermissionsStep } from './PermissionsStep';
import { STEP_COUNT, clearStep, loadStep, saveStep } from './progress';
import { TryItChannel } from './try-it';
import { TryItStep } from './TryItStep';

interface AssistantProps {
  app: AppSettings;
  catalog: DesktopModelCatalog | null;
  refreshCatalog: () => Promise<void>;
  dictationState: DictationState;
  tryIt: TryItChannel;
  /** The system locales the languages are pre-selected from. */
  locales?: readonly string[];
  /** The user pressed Done and the main process saved it. */
  onFinished: () => void;
}

const OFFERED: DictationLanguage[] = ['es', 'en', 'ca'];

/** The languages saved before, when the user quit in the middle of the assistant. */
function savedLanguages(stored: DictationLanguage[] | undefined): OnboardingLanguage[] {
  return (stored ?? []).filter((code): code is OnboardingLanguage => OFFERED.includes(code));
}

/** The first-run assistant: languages, permissions, model, a try-out and the end. */
export function Assistant({
  app,
  catalog,
  refreshCatalog,
  dictationState,
  tryIt,
  locales = navigator.languages,
  onFinished,
}: AssistantProps) {
  const [step, setStep] = useState(loadStep);
  const [languages, setLanguages] = useState<OnboardingLanguage[]>(() => {
    const saved = savedLanguages(app.settings?.preferredLanguages);
    return saved.length > 0 ? saved : preselectLanguages(locales);
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [choosing, setChoosing] = useState<string | null>(null);
  const [modelError, setModelError] = useState<string | null>(null);

  const goTo = useCallback((next: number) => {
    saveStep(next);
    setStep(next);
    setError(null);
  }, []);

  const saveLanguages = async () => {
    setSaving(true);
    const saved = await app.update({ preferredLanguages: languages });
    setSaving(false);
    if (saved) goTo(2);
    else setError(app.message?.text ?? 'The languages could not be saved.');
  };

  // Lives here, not in the step: the download goes on while the user moves on.
  const choose = async (modelId: string) => {
    const bridge = getDesktopBridge();
    setChoosing(modelId);
    setModelError(null);
    try {
      await bridge?.selectModel(modelId);
    } catch (failure) {
      setModelError(ipcFailureMessage(failure, 'The model could not be selected.'));
    } finally {
      setChoosing(null);
      await refreshCatalog();
    }
  };

  const finish = async (openAtLogin: boolean) => {
    setSaving(true);
    const saved = await app.update({ openAtLogin, onboardingCompleted: true });
    setSaving(false);
    if (saved) {
      clearStep();
      onFinished();
    } else {
      setError(app.message?.text ?? 'The setup could not be saved.');
    }
  };

  switch (Math.min(step, STEP_COUNT)) {
    case 2:
      return <PermissionsStep onBack={() => goTo(1)} onContinue={() => goTo(3)} />;
    case 3:
      return (
        <ModelStep
          languages={languages}
          catalog={catalog}
          choosing={choosing}
          error={modelError}
          onChoose={(modelId) => void choose(modelId)}
          onBack={() => goTo(2)}
          onContinue={() => goTo(4)}
        />
      );
    case 4:
      return (
        <TryItStep
          catalog={catalog}
          dictationState={dictationState}
          tryIt={tryIt}
          onBack={() => goTo(3)}
          onFinish={() => goTo(5)}
        />
      );
    case 5:
      return (
        <DoneStep
          busy={saving}
          error={error}
          onBack={() => goTo(4)}
          onDone={(openAtLogin) => void finish(openAtLogin)}
        />
      );
    default:
      return (
        <LanguagesStep
          selected={languages}
          onChange={setLanguages}
          busy={saving}
          error={error}
          onContinue={() => void saveLanguages()}
        />
      );
  }
}
