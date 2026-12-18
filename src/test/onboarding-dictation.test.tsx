import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DictationRecorder } from '../lib/desktop-dictation';
import { loadHistory } from '../lib/history';
import { AppSettingsState } from '../types';
import { FakeDesktop, V3_ID, catalog, entry, installDesktop, removeDesktop } from './desktop-fixtures';

const micRecorder = vi.hoisted(() => ({ createMicRecorder: vi.fn() }));
vi.mock('../lib/mic-recorder', () => micRecorder);
vi.mock('../lib/audio', () => ({
  decodeBlobToMono16k: () => Promise.resolve(new Float32Array([0.5])),
}));

import { DesktopApp } from '../desktop/DesktopApp';

const WAIT = { timeout: 3000 };
const METADATA = { modelId: V3_ID, modelName: 'parakeet', providerName: 'Local' };

let desktop: FakeDesktop;
let toggle: () => void = () => undefined;

function recorder(silent: boolean): DictationRecorder {
  return {
    start: () => Promise.resolve(),
    stop: () => Promise.resolve({ blob: new Blob(['voice']), silent }),
    cancel: () => undefined,
  };
}

function app(): AppSettingsState {
  return {
    language: 'auto',
    languages: ['auto', 'es', 'en'],
    vad: false,
    removeFillers: false,
    customWords: [],
    unloadAfterIdle: false,
    showRecordingPill: true,
    pillPosition: 'bottom-center',
    openAtLogin: false,
    soundFeedback: false,
    onboardingCompleted: false,
    preferredLanguages: ['es'],
    vadAvailable: true,
    vadNote: null,
    languageNote: null,
  };
}

async function press() {
  await act(async () => {
    toggle();
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
}

beforeEach(async () => {
  localStorage.clear();
  localStorage.setItem('dotanote_onboarding_step', '4');
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.spyOn(document, 'hasFocus').mockReturnValue(true);
  desktop = installDesktop({ app: app(), catalog: catalog([entry(V3_ID, 'Parakeet v3', 'ready')]) });
  desktop.bridge.getModelStatus.mockResolvedValue({ status: 'ready', modelName: 'parakeet' });
  desktop.bridge.transcribe.mockResolvedValue({ text: 'hello from the mic', metadata: METADATA });
  desktop.bridge.onDictationToggle.mockImplementation(((listener: () => void) => {
    toggle = listener;
    return () => undefined;
  }) as never);
  micRecorder.createMicRecorder.mockImplementation(() => recorder(false));

  render(<DesktopApp />);
  await screen.findByText('Step 4 of 5', undefined, WAIT);
});

afterEach(() => {
  removeDesktop();
  vi.restoreAllMocks();
});

describe('dictating in the Try-it step', () => {
  it('puts the transcript in the area and does not keep it as a note', async () => {
    await press();
    await press();

    expect(await screen.findByText('Got it: hello from the mic', undefined, WAIT)).toBeInTheDocument();
    expect(screen.getByLabelText('Try it here')).toHaveValue('hello from the mic');
    expect(loadHistory()).toEqual([]);
  });

  it('says nothing came through when no clear speech was heard, without a toast', async () => {
    micRecorder.createMicRecorder.mockImplementation(() => recorder(true));

    await press();
    await press();

    expect(
      await screen.findByText('Nothing came through. Check the microphone permission.', undefined, WAIT)
    ).toBeInTheDocument();
    expect(screen.queryByText('Recording Failed')).not.toBeInTheDocument();
  });
});
