import { describe, expect, it } from 'vitest';

import { dictationStatus } from '../desktop/dictation-status';
import { FooterStatus } from '../desktop/model-status';
import { DictationSettingsState } from '../types';

const READY: FooterStatus = { modelName: 'Parakeet v3', text: 'Ready', tone: 'ok' };

function settings(extra: Partial<DictationSettingsState> = {}): DictationSettingsState {
  return {
    accelerator: 'Fn',
    pasteIntoFocusedApp: true,
    shortcutMode: 'auto',
    shortcutActive: true,
    ...extra,
  };
}

describe('dictation status of the footer', () => {
  it('says Ready with the dictation key when the model and the shortcut work', () => {
    expect(dictationStatus({ footer: READY, state: 'idle', settings: settings() })).toEqual({
      modelName: 'Parakeet v3',
      text: 'Ready',
      detail: 'Fn',
      tone: 'ok',
    });
  });

  it('names a combo the way the General page does', () => {
    const status = dictationStatus({
      footer: READY,
      state: 'idle',
      settings: settings({ accelerator: 'CommandOrControl+Shift+Space' }),
    });

    expect(status.detail).toBe('Cmd + Shift + Space');
    expect(
      dictationStatus({
        footer: READY,
        state: 'idle',
        settings: settings({ accelerator: 'CommandOrControl+Shift+Space' }),
        mac: false,
      }).detail
    ).toBe('Ctrl + Shift + Space');
  });

  it('says Recording and Transcribing while the recorder works, keeping the model name', () => {
    expect(dictationStatus({ footer: READY, state: 'recording', settings: settings() })).toEqual({
      modelName: 'Parakeet v3',
      text: 'Recording',
      tone: 'busy',
    });
    expect(dictationStatus({ footer: READY, state: 'transcribing', settings: settings() })).toEqual({
      modelName: 'Parakeet v3',
      text: 'Transcribing',
      tone: 'busy',
    });
  });

  it('says the key is not active in the error tone when the shortcut is not registered', () => {
    expect(
      dictationStatus({ footer: READY, state: 'idle', settings: settings({ shortcutActive: false }) })
    ).toEqual({ modelName: 'Parakeet v3', text: 'Fn is not active', tone: 'error' });
    expect(
      dictationStatus({
        footer: READY,
        state: 'idle',
        settings: settings({ accelerator: 'RightAlt', shortcutActive: false }),
      }).text
    ).toBe('Right Alt is not active');
  });

  it('still says Recording when the shortcut is not active, because the button recorded', () => {
    expect(
      dictationStatus({
        footer: READY,
        state: 'recording',
        settings: settings({ shortcutActive: false }),
      }).text
    ).toBe('Recording');
  });

  it.each<[string, FooterStatus]>([
    ['loading', { modelName: 'Parakeet v3', text: 'Loading model…', tone: 'busy' }],
    ['downloading', { modelName: 'Parakeet v3', text: 'Downloading 42%', tone: 'busy' }],
    ['unavailable', { modelName: 'Parakeet v3', text: 'Model unavailable', tone: 'error' }],
    ['missing', { modelName: '', text: 'No model yet. Download one in Models.', tone: 'error' }],
  ])('keeps the model problem first when the model is %s', (_name, footer) => {
    for (const state of ['idle', 'recording', 'transcribing'] as const) {
      expect(
        dictationStatus({ footer, state, settings: settings({ shortcutActive: false }) })
      ).toEqual(footer);
    }
  });

  it('keeps the model line until the dictation settings are known', () => {
    expect(dictationStatus({ footer: READY, state: 'idle', settings: null })).toEqual(READY);
  });
});
