import { useState } from 'react';

import { getDesktopBridge } from '../../services/engines/desktopBridge';
import { DesktopAppInfo, DesktopModelCatalog } from '../../types';
import { ipcFailureMessage } from '../ipc-error';
import { Button, PageTitle, Row, Section } from '../ui';

interface AboutPageProps {
  info: DesktopAppInfo | null;
  catalog: DesktopModelCatalog | null;
  /** Reopens the first-run assistant. */
  onRunSetup?: () => void;
}

export function AboutPage({ info, catalog, onRunSetup }: AboutPageProps) {
  const [error, setError] = useState<string | null>(null);
  const canOpenFolder = typeof getDesktopBridge()?.openDataFolder === 'function';

  const openFolder = async () => {
    setError(null);
    try {
      await getDesktopBridge()?.openDataFolder?.();
    } catch (failure) {
      setError(ipcFailureMessage(failure, 'The folder could not be opened.'));
    }
  };

  return (
    <div className="space-y-5">
      <PageTitle>About</PageTitle>

      <Section title="dotanote">
        <Row label="Version" description="Speak instead of typing, on your Mac.">
          <span className="text-sm text-ink">{info?.version ?? ''}</span>
        </Row>
        <Row label="Made by Sebastian Lopez" description="Free and open source at launch." />
        {info && (
          <Row label="App data folder" description={<span className="break-all">{info.dataPath}</span>}>
            {canOpenFolder && <Button onClick={() => void openFolder()}>Open</Button>}
          </Row>
        )}
        {onRunSetup && (
          <Row label="Setup assistant" description="Go through the first-run steps again.">
            <Button onClick={onRunSetup}>Run setup again</Button>
          </Row>
        )}
        {error && (
          <p role="alert" className="px-4 py-2 text-xs text-danger">
            {error}
          </p>
        )}
      </Section>

      <Section title="Credits">
        <Row
          label="sherpa-onnx"
          description="Speech recognition runs on sherpa-onnx (Apache-2.0) by the k2-fsa project."
        />
      </Section>

      <Section title="Model licenses and attribution">
        {(catalog?.models ?? []).map((entry) => (
          <Row
            key={entry.modelId}
            label={entry.displayName}
            description={entry.license?.attribution}
          >
            {entry.license && (
              <a
                href={entry.license.url}
                target="_blank"
                rel="noreferrer"
                title={entry.license.name}
                className="text-xs text-accent hover:underline"
              >
                {entry.license.id}
              </a>
            )}
          </Row>
        ))}
      </Section>
    </div>
  );
}
