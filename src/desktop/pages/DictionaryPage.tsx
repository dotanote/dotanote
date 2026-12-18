import { useState } from 'react';

import { AppSettings } from '../../hooks/useAppSettings';
import { PageTitle } from '../ui';

interface DictionaryPageProps {
  app: AppSettings;
}

/** The words the recognizer should spell right, and the phrases to replace. */
export function DictionaryPage({ app }: DictionaryPageProps) {
  const { settings, update } = app;
  const [draft, setDraft] = useState<string | null>(null);

  const save = () => {
    if (draft === null) return;
    setDraft(null);
    void update({ customWords: draft.split('\n') });
  };

  return (
    <div className="space-y-4">
      <PageTitle>Dictionary</PageTitle>
      <p className="text-sm text-muted">
        One per line. A plain word fixes its spelling. Write <code className="font-mono">wrong -&gt; right</code>{' '}
        to replace a phrase. Example: <code className="font-mono">dota note -&gt; dotanote</code>.
      </p>
      <textarea
        aria-label="Custom words"
        rows={12}
        disabled={!settings}
        value={draft ?? settings?.customWords.join('\n') ?? ''}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={save}
        placeholder={'Kubernetes\ndota note -> dotanote'}
        className="w-full rounded-xl border border-line bg-surface p-3 font-mono text-sm text-ink focus:border-accent focus:outline-none"
      />
    </div>
  );
}
