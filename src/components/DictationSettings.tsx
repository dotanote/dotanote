import { useCallback, useEffect, useState } from 'react';
import { Edit2 } from 'lucide-react';

import { cn } from '../lib/utils';
import { acceleratorFromKeyEvent, formatAccelerator } from '../lib/accelerator';
import { getDesktopBridge } from '../services/engines/desktopBridge';
import { DesktopPermissions, DictationSettingsState, ShortcutMode } from '../types';

type PermissionKind = 'microphone' | 'accessibility';

const FN_ACCELERATOR = 'Fn';

const SHORTCUT_MODES: ShortcutMode[] = ['auto', 'hold', 'toggle'];

const MODE_LABELS: Record<ShortcutMode, string> = {
  auto: 'Auto (hold to record or tap to toggle)',
  hold: 'Hold',
  toggle: 'Toggle',
};

const FN_HELP: Record<ShortcutMode, string> = {
  auto: 'Hold Fn while you talk and release it to transcribe and paste. A quick tap starts dictating, and another tap stops.',
  hold: 'Hold Fn while you talk and release it to transcribe and paste. A quick tap is ignored.',
  toggle: 'Press Fn once to start dictating and once more to stop.',
};

/** Fn is reported by a macOS-only helper, so the choice is only offered there. */
function isMac(): boolean {
  return /Mac/i.test(navigator.platform ?? '') || /Mac/i.test(navigator.userAgent ?? '');
}

function isMicrophoneGranted(permissions: DesktopPermissions): boolean {
  return permissions.microphone === 'granted' || permissions.microphone === 'not-applicable';
}

/**
 * The settings of dictation into other apps: the global shortcut, whether the
 * text is pasted, and the permissions macOS asks for.
 *
 * The main process owns all of it; this component only shows the state it
 * returns, so a rejected change leaves the previous values on screen.
 */
export function DictationSettings() {
  const [settings, setSettings] = useState<DictationSettingsState | null>(null);
  const [permissions, setPermissions] = useState<DesktopPermissions | null>(null);
  const [capturing, setCapturing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const bridge = getDesktopBridge();
    if (typeof bridge?.getDictationSettings !== 'function') return;

    bridge
      .getDictationSettings()
      .then((state) => {
        if (!cancelled) setSettings(state);
      })
      .catch(() => undefined);

    return () => {
      cancelled = true;
    };
  }, []);

  const refreshPermissions = useCallback(() => {
    const bridge = getDesktopBridge();
    if (typeof bridge?.getPermissions !== 'function') return Promise.resolve();

    return bridge
      .getPermissions()
      .then(setPermissions)
      .catch(() => undefined);
  }, []);

  // The user grants permissions in System Settings, so coming back to the
  // window is the moment they may have changed.
  useEffect(() => {
    const handleFocus = () => {
      void refreshPermissions();
    };

    handleFocus();
    window.addEventListener('focus', handleFocus);
    return () => window.removeEventListener('focus', handleFocus);
  }, [refreshPermissions]);

  const update = useCallback(
    async (patch: {
      accelerator?: string;
      pasteIntoFocusedApp?: boolean;
      shortcutMode?: ShortcutMode;
    }) => {
      const bridge = getDesktopBridge();
      if (typeof bridge?.updateDictationSettings !== 'function') return;

      try {
        const result = await bridge.updateDictationSettings(patch);
        setSettings(result.settings);
        setError(result.error ?? null);
      } catch {
        setError('The setting could not be changed.');
      }
    },
    []
  );

  useEffect(() => {
    if (!capturing) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();

      if (event.code === 'Escape') {
        setCapturing(false);
        return;
      }

      const accelerator = acceleratorFromKeyEvent(event);
      if (!accelerator) return;

      setCapturing(false);
      setError(null);
      void update({ accelerator });
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [capturing, update]);

  const openPermissionSettings = async (kind: PermissionKind) => {
    const bridge = getDesktopBridge();
    if (typeof bridge?.openPermissionSettings !== 'function') return;

    try {
      setPermissions(await bridge.openPermissionSettings(kind));
    } catch {
      await refreshPermissions();
    }
  };

  const pasteEnabled = settings?.pasteIntoFocusedApp ?? true;
  const usesFn = settings?.accelerator === FN_ACCELERATOR;
  const shortcutMode = settings?.shortcutMode ?? 'auto';

  return (
    <div className="space-y-6 max-w-xl mb-8">
      <div className="space-y-3">
        <div className="flex items-center justify-between p-3 bg-white/5 rounded-lg">
          <span className="text-sm text-white">Dictation shortcut</span>
          {settings && (
            <button
              onClick={() => {
                setError(null);
                setCapturing(true);
              }}
              className={cn(
                'flex items-center gap-2 px-3 py-1.5 rounded-md text-xs font-mono transition-colors',
                capturing
                  ? 'bg-yellow-500/20 text-yellow-500'
                  : 'bg-white/10 text-white hover:bg-white/20'
              )}
            >
              {capturing ? 'Press new keys...' : formatAccelerator(settings.accelerator)}
              <Edit2 size={16} />
            </button>
          )}
        </div>
        {settings && !usesFn && isMac() && (
          <button
            onClick={() => {
              setError(null);
              setCapturing(false);
              void update({ accelerator: FN_ACCELERATOR });
            }}
            className="px-3 py-1.5 rounded-md text-xs bg-white/10 text-white hover:bg-white/20 transition-colors"
          >
            Use Fn key
          </button>
        )}
        <p className="text-xs text-white/50 px-1">
          {usesFn
            ? `${FN_HELP[shortcutMode]} Esc cancels a recording. If macOS also reacts to Fn, set System Settings > Keyboard > "Press fn key to" to "Do Nothing".`
            : 'Works in any app. Press it to start dictating and again to stop. Esc cancels a recording.'}
        </p>
        {settings && !settings.shortcutActive && (
          <p className="text-xs text-yellow-500 px-1">
            {usesFn
              ? 'The Fn key is not active. Allow dotanote in System Settings > Privacy & Security > Accessibility and restart, or pick a different shortcut.'
              : 'The shortcut is not active. Another app may be using it; pick a different one.'}
          </p>
        )}
        {error && (
          <p role="alert" className="text-xs text-red-400 px-1">
            {error}
          </p>
        )}
      </div>

      {usesFn && (
        <div className="space-y-3">
          <div className="flex items-center justify-between p-3 bg-white/5 rounded-lg">
            <span className="text-sm text-white">Fn behavior</span>
            <div role="radiogroup" aria-label="Fn behavior" className="flex gap-2">
              {SHORTCUT_MODES.map((mode) => (
                <button
                  key={mode}
                  role="radio"
                  aria-checked={shortcutMode === mode}
                  onClick={() => void update({ shortcutMode: mode })}
                  className={cn(
                    'px-3 py-1.5 rounded-md text-xs transition-colors',
                    shortcutMode === mode
                      ? 'bg-white text-black'
                      : 'bg-white/10 text-white hover:bg-white/20'
                  )}
                >
                  {MODE_LABELS[mode]}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      <div className="space-y-3">
        <div className="flex items-center justify-between p-3 bg-white/5 rounded-lg">
          <span className="text-sm text-white">Paste into the focused app</span>
          <button
            role="switch"
            aria-checked={pasteEnabled}
            aria-label="Paste into the focused app"
            disabled={!settings}
            onClick={() => void update({ pasteIntoFocusedApp: !pasteEnabled })}
            className={cn(
              'w-10 h-6 rounded-full p-1 transition-colors disabled:opacity-50',
              pasteEnabled ? 'bg-white' : 'bg-white/20'
            )}
          >
            <span
              className={cn(
                'block w-4 h-4 rounded-full transition-transform',
                pasteEnabled ? 'translate-x-4 bg-black' : 'translate-x-0 bg-white/60'
              )}
            />
          </button>
        </div>
        <p className="text-xs text-white/50 px-1">
          The text is always copied to the clipboard. With this on, it is also pasted where your
          cursor is.
        </p>
      </div>

      {permissions && (
        <div className="space-y-3">
          <h3 className="text-sm font-medium text-white/70">Permissions</h3>
          <PermissionRow
            label="Microphone"
            granted={isMicrophoneGranted(permissions)}
            onOpen={() => void openPermissionSettings('microphone')}
          />
          <PermissionRow
            label="Accessibility"
            granted={permissions.accessibility}
            help="Needed to paste into other apps. While running from the repository, allow Electron."
            onOpen={() => void openPermissionSettings('accessibility')}
          />
        </div>
      )}
    </div>
  );
}

interface PermissionRowProps {
  label: string;
  granted: boolean;
  help?: string;
  onOpen: () => void;
}

function PermissionRow({ label, granted, help, onOpen }: PermissionRowProps) {
  return (
    <div>
      <div className="flex items-center justify-between p-3 bg-white/5 rounded-lg">
        <span className="text-sm text-white">{label}</span>
        <div className="flex items-center gap-3">
          <span className={cn('text-xs', granted ? 'text-green-400' : 'text-yellow-500')}>
            {granted ? 'Granted' : 'Not granted'}
          </span>
          {!granted && (
            <button
              onClick={onOpen}
              className="px-3 py-1.5 rounded-md text-xs bg-white/10 text-white hover:bg-white/20 transition-colors"
            >
              Open System Settings
            </button>
          )}
        </div>
      </div>
      {help && <p className="text-xs text-white/50 px-4 pt-2">{help}</p>}
    </div>
  );
}
