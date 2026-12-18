import { usePermissionPolling } from '../../hooks/usePermissionPolling';
import { Button, LinkButton } from '../ui';
import { PermissionsPanel, allPermissionsAllowed } from './PermissionsPanel';
import { StepLayout } from './StepLayout';

interface PermissionsStepProps {
  onBack: () => void;
  onContinue: () => void;
}

export function PermissionsStep({ onBack, onContinue }: PermissionsStepProps) {
  const polling = usePermissionPolling();

  return (
    <StepLayout
      step={2}
      title="Allow dotanote to listen and paste"
      onBack={onBack}
      actions={
        <>
          <LinkButton onClick={onContinue}>Skip for now</LinkButton>
          <Button tone="primary" disabled={!allPermissionsAllowed(polling)} onClick={onContinue}>
            Continue
          </Button>
        </>
      }
    >
      <PermissionsPanel polling={polling} />
    </StepLayout>
  );
}
