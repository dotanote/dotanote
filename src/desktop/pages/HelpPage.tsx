import { useState } from 'react';

import { getDesktopBridge } from '../../services/engines/desktopBridge';
import { ipcFailureMessage } from '../ipc-error';
import { Button, PageTitle, Row, Section } from '../ui';

const TROUBLESHOOTING_URL = 'https://github.com/dotanote/dotanote/blob/main/docs/usage.md#troubleshooting';

export function HelpPage() {
  const [error, setError] = useState<string | null>(null);
  const canOpenSettings = typeof getDesktopBridge()?.openPermissionSettings === 'function';

  const openAccessibility = async () => {
    setError(null);
    try {
      await getDesktopBridge()?.openPermissionSettings?.('accessibility');
    } catch (failure) {
      setError(ipcFailureMessage(failure, 'System Settings could not be opened.'));
    }
  };

  return (
    <div className="space-y-5">
      <PageTitle>Help</PageTitle>

      <Section title="Frequent questions">
        <Row
          label="How do I know dictation is ready?"
          description={
            'The bar at the bottom of the window says Ready with the dictation key, Recording, Transcribing, ' +
            'or that the key is not active, and the menu bar icon changes the same way. ' +
            'The floating pill only shows while you record or transcribe. ' +
            'Without the key, the microphone button next to it starts and stops a recording: ' +
            'the text is only copied if you stay in dotanote, and pasted if you switch to another app meanwhile.'
          }
        />
        <Row
          label="Fn stopped working after an update or a reinstall"
          description={
            'macOS ties the Accessibility permission to one build of the app, so a new build can lose it ' +
            'while the switch still looks on. Dictation then falls back to Cmd + Shift + Space. ' +
            'In Privacy & Security > Accessibility, remove dotanote with the − button, add it again with +, ' +
            'then quit and reopen dotanote. Run from the repository, the entry is called Electron.'
          }
        >
          {canOpenSettings && (
            <Button onClick={() => void openAccessibility()}>Open Accessibility</Button>
          )}
        </Row>
        <Row
          label="Another app also uses Fn"
          description={
            'dotanote only listens to Fn, so other apps that use it (Claude, macOS dictation, the emoji picker) ' +
            'react to the same press, and macOS cannot tell dotanote which other apps listen to it. ' +
            'Change the key in the other app, set System Settings > Keyboard > "Press fn key to" to Do Nothing, ' +
            'or choose another key in Settings > General > Shortcut.'
          }
        />
        <Row
          label="The text is copied but not pasted"
          description={
            'Pasting needs the Accessibility permission and "Paste into the app you are using" turned on. ' +
            'When dotanote itself is focused, the text is only saved and copied.'
          }
        />
        <Row
          label="The recording is silent"
          description="Allow dotanote under Privacy & Security > Microphone. Without it macOS records silence."
        />
        {error && (
          <p role="alert" className="px-4 py-2 text-xs text-danger">
            {error}
          </p>
        )}
      </Section>

      <Section title="More help">
        <Row label="Troubleshooting guide" description="Every known problem and its fix, in the documentation.">
          <a
            href={TROUBLESHOOTING_URL}
            target="_blank"
            rel="noreferrer"
            className="text-xs text-accent hover:underline"
          >
            Troubleshooting guide
          </a>
        </Row>
      </Section>
    </div>
  );
}
