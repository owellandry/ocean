import { expect, test } from 'bun:test';
import { terrainHeightAt } from '@/features/terrain';
import { createLagoonWaterGeometry } from '@/adapters/three/lagoon-water';

test('fits the lagoon water perimeter to the terrain shoreline', () => {
  const geometry = createLagoonWaterGeometry();
  const positions = geometry.getAttribute('position');
  const edgeFades = geometry.getAttribute('waterEdgeFade');
  const shoreDistances = geometry.getAttribute('shoreDistance');
  let maximumShorelineOffset = 0;
  let maximumBoundaryDistance = 0;

  for (let index = 0; index < positions.count; index += 1) {
    if (edgeFades.getX(index) !== 0) continue;
    const height = terrainHeightAt(positions.getX(index), positions.getZ(index));
    maximumShorelineOffset = Math.max(maximumShorelineOffset, Math.abs(height));
    maximumBoundaryDistance = Math.max(maximumBoundaryDistance, shoreDistances.getX(index));
  }

  expect(positions.count).toBe(1 + 24 * 192);
  expect(geometry.index?.count).toBe(192 * 3 + 23 * 192 * 6);
  expect(maximumShorelineOffset).toBeLessThan(0.02);
  expect(maximumBoundaryDistance).toBe(0);
  geometry.dispose();
});
