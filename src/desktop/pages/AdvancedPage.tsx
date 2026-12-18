import { useState } from 'react';

import { AppSettings } from '../../hooks/useAppSettings';
import { getDesktopBridge } from '../../services/engines/desktopBridge';
import { PillPosition } from '../../types';
import { Button, PageTitle, Row, Section, Select, Switch } from '../ui';

const PILL_POSITIONS: { value: PillPosition; label: string }[] = [
  { value: 'bottom-left', label: 'Bottom left' },
  { value: 'bottom-center', label: 'Bottom center' },
  { value: 'bottom-right', label: 'Bottom right' },
  { value: 'top-left', label: 'Top left' },
  { value: 'top-center', label: 'Top center' },
  { value: 'top-right', label: 'Top right' },
];

const CUSTOM_WORDS_HELP =
  'One per line. A plain word fixes its spelling ("Kubernetes"). Use "wrong -> right" to replace a phrase ("dota note -> dotanote").';

interface AdvancedPageProps {
  app: AppSettings;
  experimental: boolean;
  onExperimentalChange: (enabled: boolean) => void;
}

export function AdvancedPage({ app, experimental, onExperimentalChange }: AdvancedPageProps) {
  const { settings, update } = app;
  const [wordsDraft, setWordsDraft] = useState<string | null>(null);
  const canMovePill = typeof getDesktopBridge()?.openPillChooser === 'function';

  const saveWords = () => {
    if (wordsDraft === null) return;
    const entries = wordsDraft.split('\n');
    setWordsDraft(null);
    void update({ customWords: entries });
  };

  return (
    <div className="space-y-5">
      <PageTitle>Advanced</PageTitle>

      <Section title="App">
        <Row label="Open at login" description="Starts dotanote hidden in the menu bar. Installed app only.">
          <Switch
            label="Open at login"
            checked={settings?.openAtLogin ?? false}
            disabled={!settings}
            onChange={(value) => void update({ openAtLogin: value })}
          />
        </Row>
        <Row
          label="Show recording pill"
          description="A small pill shows recording and transcribing while you work in another app."
        >
          <Switch
            label="Show recording pill"
            checked={settings?.showRecordingPill ?? false}
            disabled={!settings}
            onChange={(value) => void update({ showRecordingPill: value })}
          />
        </Row>
        <Row label="Pill position" description="Where the pill floats on the screen.">
          <Select
            label="Pill position"
            value={settings?.pillPosition ?? 'bottom-center'}
            disabled={!settings}
            options={PILL_POSITIONS}
            onChange={(value) => void update({ pillPosition: value as PillPosition })}
          />
          {canMovePill && <Button onClick={() => getDesktopBridge()?.openPillChooser?.()}>Move…</Button>}
        </Row>
        <Row
          label="Unload model after 5 minutes"
          description="Frees about 1 GB of memory. The next dictation loads it again."
        >
          <Switch
            label="Unload model after 5 minutes"
            checked={settings?.unloadAfterIdle ?? false}
            disabled={!settings}
            onChange={(value) => void update({ unloadAfterIdle: value })}
          />
        </Row>
      </Section>

      <Section title="Transcription">
        <Row
          label="Voice detection (VAD)"
          description={
            settings?.vadNote ?? 'Trims silence and skips the paste when nobody spoke.'
          }
        >
          <Switch
            label="Voice detection (VAD)"
            checked={settings?.vad ?? false}
            disabled={!settings}
            onChange={(value) => void update({ vad: value })}
          />
        </Row>
        <Row
          label="Remove filler words"
          description='Drops "eh", "um" and repeated stutters. Real words stay.'
        >
          <Switch
            label="Remove filler words"
            checked={settings?.removeFillers ?? false}
            disabled={!settings}
            onChange={(value) => void update({ removeFillers: value })}
          />
        </Row>
        <div className="space-y-2 px-4 py-3">
          <div className="text-sm font-medium text-ink">Custom words</div>
          <p className="text-xs text-muted">{CUSTOM_WORDS_HELP}</p>
          <textarea
            aria-label="Custom words"
            rows={4}
            disabled={!settings}
            value={wordsDraft ?? settings?.customWords.join('\n') ?? ''}
            onChange={(event) => setWordsDraft(event.target.value)}
            onBlur={saveWords}
            placeholder={'Kubernetes\ndota note -> dotanote'}
            className="w-full rounded-lg border border-line bg-canvas p-3 font-mono text-sm text-ink focus:border-accent focus:outline-none"
          />
        </div>
      </Section>

      <Section title="Experimental">
        <Row
          label="Experimental: cloud features"
          description="Magic Format and your own API keys. Off by default; dictation never needs them."
        >
          <Switch
            label="Experimental: cloud features"
            checked={experimental}
            onChange={onExperimentalChange}
          />
        </Row>
      </Section>

      {app.message && (
        <p
          role="alert"
          className={app.message.kind === 'error' ? 'text-xs text-danger' : 'text-xs text-warn'}
        >
          {app.message.text}
        </p>
      )}
    </div>
  );
}
