import { Pencil, RotateCcw } from 'lucide-react';
import { useEffect, useState } from 'react';

import { AppSettings } from '../../hooks/useAppSettings';
import { DictationSettings, Permissions } from '../../hooks/useDictationSettings';
import {
  RIGHT_ALT_ACCELERATOR,
  acceleratorFromKeyEvent,
  formatAccelerator,
} from '../../lib/accelerator';
import { cn } from '../../lib/utils';
import { NO_MODEL_MESSAGE } from '../../services/engines/desktopStatus';
import { DesktopPermissions, DictationLanguage, ShortcutMode } from '../../types';
import { isMac, isWindows } from '../platform';
import { Banner, Button, PageTitle, Row, Section, Select, Switch } from '../ui';
import {
  WindowActionId,
  WindowShortcut,
  bindingFromEvent,
  defaultKeysOf,
  displayWindowKeys,
  useWindowShortcuts,
} from '../window-shortcuts';

const FN_ACCELERATOR = 'Fn';

const LANGUAGES: { code: DictationLanguage; label: string }[] = [
  { code: 'auto', label: 'Auto-detect' },
  { code: 'es', label: 'Spanish' },
  { code: 'en', label: 'English' },
  { code: 'ca', label: 'Catalan' },
];

const SHORTCUT_MODES: { value: ShortcutMode; label: string }[] = [
  { value: 'auto', label: 'Auto (hold to record or tap to toggle)' },
  { value: 'hold', label: 'Hold' },
  { value: 'toggle', label: 'Toggle' },
];

const BEHAVIOR_HELP: Record<ShortcutMode, string> = {
  auto: 'Hold to talk and release to transcribe, or tap to start and tap again to stop.',
  hold: 'Record only while the key is held. A quick tap is ignored.',
  toggle: 'Press once to start and once more to stop.',
};

function microphoneGranted(permissions: DesktopPermissions): boolean {
  return permissions.microphone === 'granted' || permissions.microphone === 'not-applicable';
}

interface GeneralPageProps {
  app: AppSettings;
  dictation: DictationSettings;
  permissions: Permissions;
  noModel: boolean;
  onOpenModels: () => void;
  windowShortcuts: ReturnType<typeof useWindowShortcuts>;
}

/** The shortcut waiting for keys: the global dictation one, or one of the window. */
type Capturing = 'dictation' | WindowActionId | null;

export function GeneralPage({
  app,
  dictation,
  permissions,
  noModel,
  onOpenModels,
  windowShortcuts,
}: GeneralPageProps) {
  const [capturing, setCapturing] = useState<Capturing>(null);
  const [windowMessage, setWindowMessage] = useState<string | null>(null);
  const { rebind: rebindWindow, reset: resetWindow } = windowShortcuts;
  const { settings: shortcut, update: updateShortcut, clearError } = dictation;
  const { settings, update } = app;

  useEffect(() => {
    if (!capturing) return;

    // The new keys must not reach anything else on the page.
    const handleKeyDown = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();

      if (event.code === 'Escape') {
        setCapturing(null);
        setWindowMessage(null);
        return;
      }

      if (capturing === 'dictation') {
        const accelerator = acceleratorFromKeyEvent(event);
        if (!accelerator) return;

        setCapturing(null);
        void updateShortcut({ accelerator });
        return;
      }

      const binding = bindingFromEvent(event, isMac());
      if (!binding) return;
      if (!binding.ok) {
        setWindowMessage(binding.reason);
        return;
      }

      const result = rebindWindow(capturing, binding.keys);
      if (result.ok) {
        setCapturing(null);
        setWindowMessage(null);
      } else {
        setWindowMessage(result.reason);
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [capturing, updateShortcut, rebindWindow]);

  const usesFn = shortcut?.accelerator === FN_ACCELERATOR;
  const usesRightAlt = shortcut?.accelerator === RIGHT_ALT_ACCELERATOR;
  const mode = shortcut?.shortcutMode ?? 'auto';
  const languages = LANGUAGES.filter(
    (language) => !settings || settings.languages.includes(language.code)
  );

  return (
    <div className="space-y-5">
      <PageTitle>General</PageTitle>

      {noModel && (
        <Banner
          tone="warn"
          action={
            <Button tone="primary" onClick={onOpenModels}>
              Open Models
            </Button>
          }
        >
          {NO_MODEL_MESSAGE}
        </Banner>
      )}

      <Section title="Shortcut">
        <Row
          label="Transcribe shortcut"
          description={
            shortcut && !shortcut.shortcutActive
              ? usesFn
                ? 'The Fn key is not active. Allow dotanote in Accessibility, then restart.'
                : usesRightAlt
                  ? 'The Right Alt key is not active. The helper could not start.'
                  : 'The shortcut is not active. Another app may be using it.'
              : 'Works in any app.'
          }
        >
          {shortcut && !usesFn && isMac() && (
            <Button
              onClick={() => {
                setCapturing(null);
                clearError();
                void updateShortcut({ accelerator: FN_ACCELERATOR });
              }}
            >
              Use Fn
            </Button>
          )}
          {shortcut && !usesRightAlt && isWindows() && (
            <Button
              onClick={() => {
                setCapturing(null);
                clearError();
                void updateShortcut({ accelerator: RIGHT_ALT_ACCELERATOR });
              }}
            >
              Use Right Alt
            </Button>
          )}
          {shortcut && (
            <button
              type="button"
              aria-label="Change transcribe shortcut"
              onClick={() => {
                clearError();
                setWindowMessage(null);
                setCapturing('dictation');
              }}
              className={cn(
                'flex items-center gap-2 rounded-lg border px-3 py-1.5 font-mono text-xs',
                capturing === 'dictation'
                  ? 'border-accent text-accent'
                  : 'border-line bg-surface text-ink hover:bg-canvas'
              )}
            >
              {capturing === 'dictation'
                ? 'Press new keys...'
                : formatAccelerator(shortcut.accelerator, isMac())}
              <Pencil size={12} />
            </button>
          )}
        </Row>
        <Row
          label="Shortcut behavior"
          description={
            usesFn
              ? BEHAVIOR_HELP[mode]
              : usesRightAlt
                ? 'Tap Right Alt to start and tap again to stop. AltGr combinations keep typing.'
                : 'Only applies to the Fn key.'
          }
        >
          <Select
            label="Shortcut behavior"
            value={mode}
            disabled={!shortcut || !usesFn}
            options={SHORTCUT_MODES}
            onChange={(value) => void updateShortcut({ shortcutMode: value as ShortcutMode })}
          />
        </Row>
        <Row label="Cancel shortcut" description="Drops the recording in progress.">
          <kbd className="rounded-lg border border-line px-3 py-1.5 font-mono text-xs text-ink">
            Esc
          </kbd>
        </Row>
        {dictation.error && (
          <p role="alert" className="px-4 py-2 text-xs text-danger">
            {dictation.error}
          </p>
        )}
      </Section>

      <Section title="Window shortcuts">
        <p className="px-4 py-3 text-xs text-muted">
          They work while this window is focused and need {isMac() ? 'Cmd or Ctrl' : 'Ctrl'} with the key.
        </p>
        {windowShortcuts.shortcuts.map((item) => (
          <WindowShortcutRow
            key={item.id}
            item={item}
            capturing={capturing === item.id}
            changed={item.keys !== defaultKeysOf(item.id)}
            onChange={() => {
              clearError();
              setWindowMessage(null);
              setCapturing(item.id);
            }}
            onReset={() => {
              setCapturing(null);
              const result = resetWindow(item.id);
              setWindowMessage(result.ok ? null : result.reason);
            }}
          />
        ))}
        {windowMessage && (
          <p role="alert" className="px-4 py-2 text-xs text-danger">
            {windowMessage}
          </p>
        )}
      </Section>

      <Section title="Language">
        <Row
          label="Language"
          description={settings?.languageNote ?? 'The language you dictate in.'}
        >
          <Select
            label="Language"
            value={settings?.language ?? 'auto'}
            disabled={!settings}
            options={languages.map((language) => ({ value: language.code, label: language.label }))}
            onChange={(value) => void update({ language: value as DictationLanguage })}
          />
        </Row>
      </Section>

      <Section title="Output">
        <Row
          label="Paste into the app you are using"
          description="The text is always copied. With this on it is also pasted where your cursor is."
        >
          <Switch
            label="Paste into the app you are using"
            checked={shortcut?.pasteIntoFocusedApp ?? true}
            disabled={!shortcut}
            onChange={(value) => void updateShortcut({ pasteIntoFocusedApp: value })}
          />
        </Row>
      </Section>

      <Section title="Sound">
        <Row label="Sound feedback" description="A short blip when recording starts and stops.">
          <Switch
            label="Sound feedback"
            checked={settings?.soundFeedback ?? false}
            disabled={!settings}
            onChange={(value) => void update({ soundFeedback: value })}
          />
        </Row>
      </Section>

      {permissions.permissions && (
        <Section title="Permissions">
          <PermissionRow
            label="Microphone"
            granted={microphoneGranted(permissions.permissions)}
            onOpen={() => void permissions.open('microphone')}
          />
          <PermissionRow
            label="Accessibility"
            description="Needed to paste into other apps."
            granted={permissions.permissions.accessibility}
            onOpen={() => void permissions.open('accessibility')}
          />
        </Section>
      )}

      {app.message && (
        <p
          role="alert"
          className={cn('text-xs', app.message.kind === 'error' ? 'text-danger' : 'text-warn')}
        >
          {app.message.text}
        </p>
      )}
    </div>
  );
}

function WindowShortcutRow({
  item,
  capturing,
  changed,
  onChange,
  onReset,
}: {
  item: WindowShortcut;
  capturing: boolean;
  changed: boolean;
  onChange: () => void;
  onReset: () => void;
}) {
  return (
    <Row label={item.label}>
      {changed && !capturing && (
        <button
          type="button"
          aria-label={`Reset ${item.label} shortcut`}
          title="Reset to default"
          onClick={onReset}
          className="flex h-7 w-7 items-center justify-center rounded-lg text-muted hover:bg-canvas hover:text-ink"
        >
          <RotateCcw size={14} />
        </button>
      )}
      <button
        type="button"
        aria-label={`Change ${item.label} shortcut`}
        onClick={onChange}
        className={cn(
          'flex items-center gap-2 rounded-lg border px-3 py-1.5 font-mono text-xs',
          capturing ? 'border-accent text-accent' : 'border-line bg-surface text-ink hover:bg-canvas'
        )}
      >
        {capturing ? 'Press new keys...' : displayWindowKeys(item.keys, isMac())}
        <Pencil size={12} />
      </button>
    </Row>
  );
}

function PermissionRow({
  label,
  description,
  granted,
  onOpen,
}: {
  label: string;
  description?: string;
  granted: boolean;
  onOpen: () => void;
}) {
  return (
    <Row label={label} description={description}>
      <span className={cn('text-xs', granted ? 'text-ok' : 'text-warn')}>
        {granted ? 'Granted' : 'Not granted'}
      </span>
      {!granted && (
        <Button label={`Open settings for ${label}`} onClick={onOpen}>
          Open settings
        </Button>
      )}
    </Row>
  );
}
