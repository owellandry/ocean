import { ActionButton, FeatureCard, ResultMessage } from '../../shared/ui';
import type { SystemTimeViewModel } from './system-time.shared';

export function SystemTimeVisual({ result, onRequest }: SystemTimeViewModel) {
  return (
    <FeatureCard title="Hora del sistema">
      <ActionButton onClick={onRequest}>Obtener hora</ActionButton>
      <ResultMessage>{result}</ResultMessage>
    </FeatureCard>
  );
}
