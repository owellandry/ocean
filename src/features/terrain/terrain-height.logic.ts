import { LAGOON_CONFIG } from './terrain.shared';
import type { GrassSector } from './grass-sectors.logic';

const GRASS_PATCH_THRESHOLD = 0.58;

export function terrainHeightAt(x: number, z: number): number {
  const dx = (x - LAGOON_CONFIG.centerX) / LAGOON_CONFIG.radiusX;
  const dz = (z - LAGOON_CONFIG.centerZ) / LAGOON_CONFIG.radiusZ;
  const angle = Math.atan2(dz, dx);
  const edgeNoise =
    0.04 * Math.sin(angle * 3 + 0.6) +
    0.025 * Math.sin(angle * 5 - 1.1) +
    0.015 * Math.sin(angle * 9 + 0.8) +
    (valueNoise(x * 0.0018, z * 0.0018, 71) - 0.5) * 0.02;
  const radius = Math.hypot(dx, dz) / (1 + edgeNoise);
  const broadNoise = valueNoise(x * 0.0026, z * 0.0026, 17);
  const fineNoise = valueNoise(x * 0.0078, z * 0.0078, 43);
  const hillNoise = valueNoise(x * 0.00075, z * 0.00075, 211);
  const ridgeNoise = valueNoise(x * 0.0022, z * 0.0022, 229);
  const floorVariation = Math.abs((broadNoise - 0.5) * 18 + (fineNoise - 0.5) * 6);
  const basinFloor = -LAGOON_CONFIG.depth + floorVariation;
  const surroundingGround = 22 + (broadNoise - 0.5) * 24 + (fineNoise - 0.5) * 8;
  const shore = smoothstep(0.66, 1.1, radius);
  const uplandRelief = 160 + (hillNoise - 0.5) * 180 + (ridgeNoise - 0.5) * 70;
  const uplandFade = smoothstep(1.0, 1.4, radius);
  return basinFloor + (surroundingGround - basinFloor) * shore + uplandRelief * uplandFade;
}

export function grassPatchScoreAt(x: number, z: number): number {
  const broadPatches = valueNoise(x * 0.0024, z * 0.0024, 113);
  const smallPatches = valueNoise(x * 0.0065, z * 0.0065, 127);
  return broadPatches * 0.72 + smallPatches * 0.28;
}

export function canGrowGrassAt(x: number, z: number): boolean {
  return (
    terrainHeightAt(x, z) > LAGOON_CONFIG.grassMinHeight &&
    grassPatchScoreAt(x, z) > GRASS_PATCH_THRESHOLD
  );
}

export function conformGrassSectorToTerrain(sector: GrassSector): boolean {
  const matrices = sector.matrices;
  let writeOffset = 0;
  for (let readOffset = 0; readOffset < matrices.length; readOffset += 16) {
    const x = matrices[readOffset + 12]!;
    const z = matrices[readOffset + 14]!;
    const height = terrainHeightAt(x, z);
    if (height <= LAGOON_CONFIG.grassMinHeight || grassPatchScoreAt(x, z) <= GRASS_PATCH_THRESHOLD) continue;
    if (writeOffset !== readOffset) {
      matrices.copyWithin(writeOffset, readOffset, readOffset + 16);
    }
    matrices[writeOffset + 13] = height;
    writeOffset += 16;
  }
  if (writeOffset === 0) return false;
  if (writeOffset < matrices.length) sector.matrices = matrices.slice(0, writeOffset);
  return true;
}

function smoothstep(edge0: number, edge1: number, value: number): number {
  const t = Math.max(0, Math.min(1, (value - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function valueNoise(x: number, z: number, seed: number): number {
  const x0 = Math.floor(x);
  const z0 = Math.floor(z);
  const tx = smoothstep(0, 1, x - x0);
  const tz = smoothstep(0, 1, z - z0);
  const top = mix(latticeNoise(x0, z0, seed), latticeNoise(x0 + 1, z0, seed), tx);
  const bottom = mix(latticeNoise(x0, z0 + 1, seed), latticeNoise(x0 + 1, z0 + 1, seed), tx);
  return mix(top, bottom, tz);
}

function latticeNoise(x: number, z: number, seed: number): number {
  let hash = Math.imul(x, 374_761_393) + Math.imul(z, 668_265_263) + Math.imul(seed, 1_442_695_041);
  hash = Math.imul(hash ^ (hash >>> 13), 1_274_126_177);
  hash ^= hash >>> 16;
  return (hash >>> 0) / 4_294_967_295;
}

function mix(a: number, b: number, amount: number): number {
  return a + (b - a) * amount;
}
