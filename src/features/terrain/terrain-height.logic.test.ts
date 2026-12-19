import { expect, test } from 'bun:test';
import { LAGOON_CONFIG, TERRAIN_CONFIG, TERRAIN_SCALE } from './terrain.shared';
import {
  canGrowGrassAt,
  conformGrassSectorToTerrain,
  terrainHeightAt,
} from './terrain-height.logic';

test('creates a deep lagoon basin with a grassy outer bank', () => {
  const center = terrainHeightAt(LAGOON_CONFIG.centerX, LAGOON_CONFIG.centerZ);
  const bank = terrainHeightAt(TERRAIN_CONFIG.spawnX, TERRAIN_CONFIG.spawnZ);

  expect(LAGOON_CONFIG.depth / TERRAIN_SCALE.worldUnitsPerMeter).toBe(25);
  expect(center).toBeGreaterThanOrEqual(-LAGOON_CONFIG.depth);
  expect(center).toBeLessThan(-230);
  expect(bank).toBeGreaterThan(LAGOON_CONFIG.grassMinHeight);
  expect(canGrowGrassAt(LAGOON_CONFIG.centerX, LAGOON_CONFIG.centerZ)).toBe(false);
  expect(canGrowGrassAt(TERRAIN_CONFIG.spawnX, TERRAIN_CONFIG.spawnZ)).toBe(true);
});

test('makes the lagoon shoreline irregular rather than circular', () => {
  const radii = Array.from({ length: 8 }, (_, index) => {
    const angle = (index / 8) * Math.PI * 2;
    let inside = 0;
    let outside = 1.5;
    for (let step = 0; step < 20; step += 1) {
      const radius = (inside + outside) / 2;
      const x = LAGOON_CONFIG.centerX + Math.cos(angle) * LAGOON_CONFIG.radiusX * radius;
      const z = LAGOON_CONFIG.centerZ + Math.sin(angle) * LAGOON_CONFIG.radiusZ * radius;
      if (terrainHeightAt(x, z) < 0) inside = radius;
      else outside = radius;
    }
    return (inside + outside) / 2;
  });

  expect(Math.max(...radii) - Math.min(...radii)).toBeGreaterThan(0.05);
});

test('spans most of the terrain and keeps the player spawn on a grassy bank', () => {
  const approximateShoreWidth =
    (waterlineDistance(1, 0) + waterlineDistance(-1, 0)) / TERRAIN_SCALE.worldUnitsPerMeter;

  expect(approximateShoreWidth).toBeGreaterThan(700);
  expect(approximateShoreWidth).toBeLessThan(750);
  const terrainWidthMeters = TERRAIN_CONFIG.size / TERRAIN_SCALE.worldUnitsPerMeter;
  expect(terrainWidthMeters).toBe(900);
  expect(terrainWidthMeters).toBeGreaterThan(approximateShoreWidth);
  expect(canGrowGrassAt(TERRAIN_CONFIG.spawnX, TERRAIN_CONFIG.spawnZ)).toBe(true);
});

test('creates rolling uplands around the lagoon', () => {
  const hill = terrainHeightAt(1_000, 4_000);
  const lowland = terrainHeightAt(-4_000, 0);

  expect(hill).toBeGreaterThan(100);
  expect(Math.abs(hill - lowland)).toBeGreaterThan(80);
});

test('keeps grass in deterministic patches instead of covering every bank', () => {
  let eligible = 0;
  let grassy = 0;
  for (let x = -4_500; x <= 4_500; x += 300) {
    for (let z = -4_500; z <= 4_500; z += 300) {
      if (terrainHeightAt(x, z) <= LAGOON_CONFIG.grassMinHeight) continue;
      eligible += 1;
      if (canGrowGrassAt(x, z)) grassy += 1;
    }
  }

  expect(canGrowGrassAt(2_000, 3_500)).toBe(false);
  expect(canGrowGrassAt(0, 4_400)).toBe(true);
  expect(grassy / eligible).toBeGreaterThan(0.25);
  expect(grassy / eligible).toBeLessThan(0.6);
});

test('conforms grass blades to the terrain and clears the deep basin', () => {
  const positions = [
    { x: 0, z: LAGOON_CONFIG.centerZ },
    { x: TERRAIN_CONFIG.spawnX, z: TERRAIN_CONFIG.spawnZ },
    { x: 0, z: 1_450 * 3 },
  ];
  const matrices = new Float32Array(positions.length * 16);
  positions.forEach(({ x, z }, index) => {
    const offset = index * 16;
    matrices[offset] = 1;
    matrices[offset + 5] = 1;
    matrices[offset + 10] = 1;
    matrices[offset + 12] = x;
    matrices[offset + 14] = z;
    matrices[offset + 15] = 1;
  });
  const sector = { q: 0, r: 0, matrices };

  expect(conformGrassSectorToTerrain(sector)).toBe(true);
  expect(sector.matrices).toHaveLength(32);
  expect(sector.matrices[13]).toBeCloseTo(
    terrainHeightAt(TERRAIN_CONFIG.spawnX, TERRAIN_CONFIG.spawnZ),
    5,
  );
  expect(sector.matrices[29]).toBeCloseTo(
    terrainHeightAt(0, 1_450 * 3),
    5,
  );
});

function waterlineDistance(directionX: number, directionZ: number): number {
  let inside = 0;
  let outside = TERRAIN_CONFIG.size / 2;
  for (let step = 0; step < 32; step += 1) {
    const distance = (inside + outside) / 2;
    const x = LAGOON_CONFIG.centerX + directionX * distance;
    const z = LAGOON_CONFIG.centerZ + directionZ * distance;
    if (terrainHeightAt(x, z) < 0) inside = distance;
    else outside = distance;
  }
  return (inside + outside) / 2;
}
