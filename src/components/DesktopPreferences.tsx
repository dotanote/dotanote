import { useCallback, useEffect, useState } from 'react';

import { cn } from '../lib/utils';
import { getDesktopBridge } from '../services/engines/desktopBridge';
import { AppSettingsPatch, AppSettingsState, DictationLanguage, PillPosition } from '../types';

const LANGUAGES: { code: DictationLanguage; label: string }[] = [
  { code: 'auto', label: 'Auto-detect' },
  { code: 'es', label: 'Spanish' },
  { code: 'en', label: 'English' },
  { code: 'ca', label: 'Catalan' },
];

const PILL_POSITIONS: { value: PillPosition; label: string }[] = [
  { value: 'bottom-left', label: 'Bottom left' },
  { value: 'bottom-center', label: 'Bottom center' },
  { value: 'bottom-right', label: 'Bottom right' },
  { value: 'top-left', label: 'Top left' },
  { value: 'top-center', label: 'Top center' },
  { value: 'top-right', label: 'Top right' },
];

const CUSTOM_WORDS_HELP =
  'One per line. A plain word fixes its spelling and capitals ("Kubernetes"). Use "wrong -> right" to replace a phrase ("dota note -> dotanote").';

interface ToggleRowProps {
  label: string;
  help: string;
  checked: boolean;
  disabled: boolean;
  note?: string | null;
  onChange: (value: boolean) => void;
}

function ToggleRow({ label, help, checked, disabled, note, onChange }: ToggleRowProps) {
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between p-3 bg-white/5 rounded-lg">
        <span className="text-sm text-white">{label}</span>
        <button
          role="switch"
          aria-checked={checked}
          aria-label={label}
          disabled={disabled}
          onClick={() => onChange(!checked)}
          className={cn(
            'w-10 h-6 rounded-full p-1 transition-colors disabled:opacity-50',
            checked ? 'bg-white' : 'bg-white/20'
          )}
        >
          <span
            className={cn(
              'block w-4 h-4 rounded-full transition-transform',
              checked ? 'translate-x-4 bg-black' : 'translate-x-0 bg-white/60'
            )}
          />
        </button>
      </div>
      <p className="text-xs text-white/50 px-1">{help}</p>
      {note && <p className="text-xs text-yellow-500 px-1">{note}</p>}
    </div>
  );
}

/**
 * What happens to the speech after it is recorded: language, silence
 * trimming, filler words, custom words and when the model leaves memory.
 *
 * The main process owns the values and also changes them from the menu bar,
 * so this component mirrors what it returns instead of keeping its own copy.
 */
export function DesktopPreferences() {
  const [settings, setSettings] = useState<AppSettingsState | null>(null);
  const [wordsDraft, setWordsDraft] = useState<string | null>(null);
  const [message, setMessage] = useState<{ kind: 'error' | 'warning'; text: string } | null>(null);

  useEffect(() => {
    const bridge = getDesktopBridge();
    if (typeof bridge?.getAppSettings !== 'function') return;

    let cancelled = false;
    bridge
      .getAppSettings()
      .then((state) => {
        if (!cancelled) setSettings(state);
      })
      .catch(() => undefined);
    const unsubscribe = bridge.onAppSettingsChanged?.((state) => setSettings(state));

    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, []);

  const update = useCallback(async (patch: AppSettingsPatch) => {
    const bridge = getDesktopBridge();
    if (typeof bridge?.updateAppSettings !== 'function') return;

    try {
      const result = await bridge.updateAppSettings(patch);
      setSettings(result.settings);
      if (result.error) setMessage({ kind: 'error', text: result.error });
      else if (result.warning) setMessage({ kind: 'warning', text: result.warning });
      else setMessage(null);
    } catch {
      setMessage({ kind: 'error', text: 'The setting could not be changed.' });
    }
  }, []);

  if (!settings) return null;

  const canMovePill = typeof getDesktopBridge()?.openPillChooser === 'function';

  const wordsText = wordsDraft ?? settings.customWords.join('\n');

  const saveWords = () => {
    if (wordsDraft === null) return;
    const entries = wordsDraft.split('\n');
    setWordsDraft(null);
    void update({ customWords: entries });
  };

  return (
    <div className="space-y-6 max-w-xl mt-8">
      <h3 className="text-sm font-medium text-white/70">Dictation</h3>

      <div className="space-y-2">
        <div className="flex items-center justify-between p-3 bg-white/5 rounded-lg">
          <label htmlFor="dictation-language" className="text-sm text-white">
            Language
          </label>
          <select
            id="dictation-language"
            value={settings.language}
            onChange={(event) => void update({ language: event.target.value as DictationLanguage })}
            className="bg-white/10 text-white text-xs rounded-md px-3 py-1.5"
          >
            {LANGUAGES.filter((language) => settings.languages.includes(language.code)).map(
              (language) => (
                <option key={language.code} value={language.code} className="bg-black">
                  {language.label}
                </option>
              )
            )}
          </select>
        </div>
        <p className="text-xs text-white/50 px-1">
          Whisper and Canary models use it. Parakeet detects the language by itself.
        </p>
        {settings.languageNote && (
          <p className="text-xs text-yellow-500 px-1">{settings.languageNote}</p>
        )}
      </div>

      <ToggleRow
        label="Voice detection (VAD)"
        help="Trims silence and skips the paste when nobody spoke."
        checked={settings.vad}
        disabled={false}
        note={settings.vadNote}
        onChange={(value) => void update({ vad: value })}
      />

      <ToggleRow
        label="Remove filler words"
        help='Drops "eh", "um", "mmm" and repeated stutters in Spanish and English. Real words such as "este" or "like" stay.'
        checked={settings.removeFillers}
        disabled={false}
        onChange={(value) => void update({ removeFillers: value })}
      />

      <div className="space-y-2">
        <label htmlFor="custom-words" className="text-sm text-white block">
          Custom words
        </label>
        <textarea
          id="custom-words"
          rows={4}
          value={wordsText}
          onChange={(event) => setWordsDraft(event.target.value)}
          onBlur={saveWords}
          placeholder={'Kubernetes\ndota note -> dotanote'}
          className="w-full bg-white/5 text-white text-sm rounded-lg p-3 font-mono"
        />
        <p className="text-xs text-white/50 px-1">{CUSTOM_WORDS_HELP}</p>
      </div>

      <ToggleRow
        label="Unload the model after 5 minutes idle"
        help="Frees about 1 GB of memory. The next dictation loads it again, which takes a few seconds."
        checked={settings.unloadAfterIdle}
        disabled={false}
        onChange={(value) => void update({ unloadAfterIdle: value })}
      />

      <ToggleRow
        label="Show recording pill"
        help="A small floating pill shows recording and transcribing while you work in another app."
        checked={settings.showRecordingPill}
        disabled={false}
        onChange={(value) => void update({ showRecordingPill: value })}
      />

      <ToggleRow
        label="Open at login"
        help="Starts dotanote hidden in the menu bar when you log in. Only works in the installed app."
        checked={settings.openAtLogin}
        disabled={false}
        onChange={(value) => void update({ openAtLogin: value })}
      />

      <ToggleRow
        label="Sound feedback"
        help="A short blip when recording starts and stops. Cancelling is silent."
        checked={settings.soundFeedback}
        disabled={false}
        onChange={(value) => void update({ soundFeedback: value })}
      />

      <div className="space-y-2">
        <div className="flex items-center justify-between p-3 bg-white/5 rounded-lg">
          <label htmlFor="pill-position" className="text-sm text-white">
            Pill position
          </label>
          <div className="flex items-center gap-2">
            <select
              id="pill-position"
              value={settings.pillPosition}
              onChange={(event) => void update({ pillPosition: event.target.value as PillPosition })}
              className="bg-white/10 text-white text-xs rounded-md px-3 py-1.5"
            >
              {PILL_POSITIONS.map((position) => (
                <option key={position.value} value={position.value} className="bg-black">
                  {position.label}
                </option>
              ))}
            </select>
            {canMovePill && (
              <button
                type="button"
                onClick={() => getDesktopBridge()?.openPillChooser?.()}
                className="bg-white/10 text-white text-xs rounded-md px-3 py-1.5 hover:bg-white/20"
              >
                Move…
              </button>
            )}
          </div>
        </div>
        <p className="text-xs text-white/50 px-1">
          Move shows samples on screen to click. You can also hold the pill for half a second while
          it is showing.
        </p>
      </div>

      {message && (
        <p
          role="alert"
          className={cn(
            'text-xs px-1',
            message.kind === 'error' ? 'text-red-400' : 'text-yellow-500'
          )}
        >
          {message.text}
        </p>
      )}
    </div>
  );
}
