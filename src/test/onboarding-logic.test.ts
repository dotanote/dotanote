import { beforeEach, describe, expect, it } from 'vitest';

import { decideGate, permissionsMissing, shouldAutoComplete } from '../desktop/onboarding/gate';
import { preselectLanguages, validateLanguages } from '../desktop/onboarding/languages';
import { recommendModels } from '../desktop/onboarding/models';
import { clearStep, loadStep, saveStep } from '../desktop/onboarding/progress';
import { DesktopModelCatalog } from '../types';
import { ULTRA_ID, V3_ID, WHISPER_ID, catalog, entry } from './desktop-fixtures';

describe('pre-selecting languages from the system locales', () => {
  it.each([
    [['es-ES', 'en-US'], ['es', 'en']],
    [['en-GB'], ['en']],
    [['ca-ES', 'es'], ['es', 'ca']],
    [['es_MX'], ['es']],
    [['EN'], ['en']],
    [['fr-FR', 'es-AR', 'de'], ['es']],
  ])('%j selects %j', (locales, expected) => {
    expect(preselectLanguages(locales)).toEqual(expected);
  });

  it('falls back to English when no locale is one of the three', () => {
    expect(preselectLanguages(['fr-FR', 'de'])).toEqual(['en']);
    expect(preselectLanguages([])).toEqual(['en']);
  });
});

describe('validating the chosen languages', () => {
  it('asks for at least one', () => {
    expect(validateLanguages([])).toBe('Pick at least one language.');
  });

  it('accepts one or more', () => {
    expect(validateLanguages(['ca'])).toBeNull();
    expect(validateLanguages(['es', 'en', 'ca'])).toBeNull();
  });
});

describe('the model recommendation for the chosen languages', () => {
  it('offers Parakeet, Canary and Parakeet Ultra without Catalan', () => {
    for (const languages of [['es'], ['en'], ['es', 'en']] as const) {
      expect(recommendModels(languages)).toEqual([
        { role: 'recommended', modelId: V3_ID },
        { role: 'faster', modelId: 'canary-180m-flash-int8' },
        { role: 'accurate', modelId: ULTRA_ID },
      ]);
    }
  });

  it('offers only the two Whisper models when Catalan is chosen', () => {
    for (const languages of [['ca'], ['es', 'ca'], ['es', 'en', 'ca']] as const) {
      expect(recommendModels(languages)).toEqual([
        { role: 'recommended', modelId: WHISPER_ID },
        {
          role: 'accurate',
          modelId: 'whisper-large-v3-turbo-int8',
          note: 'Slow on Intel Macs without a GPU.',
        },
      ]);
    }
  });
});

describe('the gate', () => {
  const granted = { microphone: 'granted', accessibility: true } as const;

  function installedCatalog(installed: boolean): DesktopModelCatalog {
    return catalog([entry(V3_ID, 'Parakeet', installed ? 'ready' : 'not-installed')]);
  }

  it('waits for the settings before showing anything', () => {
    expect(
      decideGate({
        settingsReady: false,
        onboardingCompleted: undefined,
        autoChecked: false,
        permissionsMissingAtStart: null,
        permissionsDismissed: false,
      })
    ).toBe('loading');
  });

  it('shows the assistant to a new user once the existing-user check is done', () => {
    const input = {
      settingsReady: true,
      onboardingCompleted: false,
      permissionsMissingAtStart: false,
      permissionsDismissed: false,
    };
    expect(decideGate({ ...input, autoChecked: false })).toBe('loading');
    expect(decideGate({ ...input, autoChecked: true })).toBe('assistant');
  });

  it('shows the window when onboarding is completed and permissions are fine', () => {
    expect(
      decideGate({
        settingsReady: true,
        onboardingCompleted: true,
        autoChecked: false,
        permissionsMissingAtStart: false,
        permissionsDismissed: false,
      })
    ).toBe('app');
  });

  it('shows only the permissions screen when onboarding is completed and one is missing', () => {
    const input = {
      settingsReady: true,
      onboardingCompleted: true,
      autoChecked: false,
      permissionsMissingAtStart: true,
    };
    expect(decideGate({ ...input, permissionsDismissed: false })).toBe('permissions');
    expect(decideGate({ ...input, permissionsDismissed: true })).toBe('app');
  });

  it('waits for the permissions of a completed user before choosing', () => {
    expect(
      decideGate({
        settingsReady: true,
        onboardingCompleted: true,
        autoChecked: false,
        permissionsMissingAtStart: null,
        permissionsDismissed: false,
      })
    ).toBe('loading');
  });

  it('never shows the assistant when the main process does not know it', () => {
    expect(
      decideGate({
        settingsReady: true,
        onboardingCompleted: undefined,
        autoChecked: false,
        permissionsMissingAtStart: null,
        permissionsDismissed: false,
      })
    ).toBe('app');
  });

  it('completes onboarding by itself for a user with a model and a history', () => {
    expect(shouldAutoComplete({ catalog: installedCatalog(true), historyCount: 3 })).toBe(true);
    expect(
      shouldAutoComplete({
        catalog: catalog([entry(V3_ID, 'Parakeet', 'not-installed'), entry(ULTRA_ID, 'Ultra', 'installed')]),
        historyCount: 1,
      })
    ).toBe(true);
  });

  it('keeps a user without a model or without a history in the assistant', () => {
    expect(shouldAutoComplete({ catalog: installedCatalog(false), historyCount: 5 })).toBe(false);
    expect(shouldAutoComplete({ catalog: installedCatalog(true), historyCount: 0 })).toBe(false);
    expect(
      shouldAutoComplete({
        catalog: catalog([entry(V3_ID, 'Parakeet', 'downloading')]),
        historyCount: 5,
      })
    ).toBe(false);
  });

  it.each([
    [{ microphone: 'granted', accessibility: true }, false],
    [{ microphone: 'not-applicable', accessibility: true }, false],
    [{ microphone: 'unknown', accessibility: true }, false],
    [{ microphone: 'denied', accessibility: true }, true],
    [{ microphone: 'not-determined', accessibility: true }, true],
    [{ microphone: 'restricted', accessibility: true }, true],
    [{ microphone: 'granted', accessibility: false }, true],
  ] as const)('reads permissions %j as missing=%s', (permissions, missing) => {
    expect(permissionsMissing(permissions)).toBe(missing);
    expect(permissionsMissing(granted)).toBe(false);
  });
});

describe('the saved step of the assistant', () => {
  beforeEach(() => localStorage.clear());

  it('starts at the first step', () => {
    expect(loadStep()).toBe(1);
  });

  it('resumes where the user quit', () => {
    saveStep(3);
    expect(loadStep()).toBe(3);
  });

  it('ignores a value that is not a step', () => {
    for (const bad of ['0', '6', 'x', '2.5', '']) {
      localStorage.setItem('dotanote_onboarding_step', bad);
      expect(loadStep()).toBe(1);
    }
  });

  it('forgets the step when the setup ends', () => {
    saveStep(4);
    clearStep();
    expect(loadStep()).toBe(1);
    expect(localStorage.getItem('dotanote_onboarding_step')).toBeNull();
  });
});
