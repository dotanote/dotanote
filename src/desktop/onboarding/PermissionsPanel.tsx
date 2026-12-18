import { Check } from 'lucide-react';

import { PermissionKind, PermissionPolling, microphoneAllowed } from '../../hooks/usePermissionPolling';
import { Button, Row, Section } from '../ui';

const ROWS: { kind: PermissionKind; label: string; description: string }[] = [
  {
    kind: 'microphone',
    label: 'Microphone',
    description: 'So dotanote can hear you. Audio is turned into text on this Mac and never uploaded.',
  },
  {
    kind: 'accessibility',
    label: 'Accessibility',
    description:
      'So the shortcut works in every app and dotanote can paste where your cursor is.',
  },
];

/** True when both permissions are allowed. */
export function allPermissionsAllowed({ permissions }: Pick<PermissionPolling, 'permissions'>): boolean {
  return microphoneAllowed(permissions) && permissions?.accessibility === true;
}

/** The two permissions with their Allow buttons, for the assistant and the start-up screen. */
export function PermissionsPanel({ polling }: { polling: PermissionPolling }) {
  const { permissions, waiting, allow } = polling;

  const allowed = (kind: PermissionKind) =>
    kind === 'microphone' ? microphoneAllowed(permissions) : permissions?.accessibility === true;

  return (
    <div className="space-y-3">
      <Section title="Permissions">
        {ROWS.map(({ kind, label, description }) => (
          <div key={kind} role="group" aria-label={label}>
            <Row label={label} description={description}>
              {allowed(kind) ? (
                <span className="flex items-center gap-1.5 text-sm font-medium text-ok">
                  <Check size={14} aria-hidden="true" />
                  Allowed
                </span>
              ) : waiting.includes(kind) ? (
                <Button disabled onClick={() => undefined}>
                  Waiting…
                </Button>
              ) : (
                <Button tone="primary" onClick={() => void allow(kind)}>
                  Allow
                </Button>
              )}
            </Row>
          </div>
        ))}
      </Section>

      <p className="px-1 text-xs text-muted">
        If the shortcut does not respond after allowing Accessibility, quit dotanote from the menu
        bar and open it again.
      </p>
    </div>
  );
}
