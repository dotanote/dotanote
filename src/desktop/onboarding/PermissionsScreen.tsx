import { useEffect } from 'react';

import { usePermissionPolling } from '../../hooks/usePermissionPolling';
import { LinkButton, Wordmark } from '../ui';
import { PermissionsPanel, allPermissionsAllowed } from './PermissionsPanel';

/** What the app shows at start when onboarding is done but a permission was taken away. */
export function PermissionsScreen({ onDone }: { onDone: () => void }) {
  const polling = usePermissionPolling();
  const allowed = allPermissionsAllowed(polling);

  useEffect(() => {
    if (allowed) onDone();
  }, [allowed, onDone]);

  return (
    <div className="flex h-screen flex-col bg-canvas text-ink">
      <header className="pl-5">
        <Wordmark />
      </header>
      <main className="min-h-0 flex-1 overflow-y-auto px-8 py-6">
        <div className="mx-auto max-w-xl space-y-5">
          <h1 className="text-xl font-semibold text-ink">Permissions needed</h1>
          <p className="text-sm text-muted">
            dotanote cannot hear you or paste until these are allowed.
          </p>
          <PermissionsPanel polling={polling} />
          <div className="pt-1">
            <LinkButton onClick={onDone}>Continue anyway</LinkButton>
          </div>
        </div>
      </main>
    </div>
  );
}
