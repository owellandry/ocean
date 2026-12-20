export const TERRAIN_CONFIG = {
  grassEnabled: false,
  size: 9_000,
  grassTufts: 129_600_000,
  groundSegments: 240,
  spawnX: 0,
  spawnZ: 3_780,
  /** Flat-to-vertex length of a grass sector, in meters. */
  hexSideMeters: 5,
  /** Four candidate rings extend visibility; the camera frustum filters out unseen sectors. */
  activeRings: 4,
} as const;

export const LAGOON_CONFIG = {
  centerX: 0,
  centerZ: 0,
  radiusX: 3_570,
  radiusZ: 3_150,
  depth: 250,
  grassMinHeight: -60,
} as const;

export const GRASS_LOD = [
  { maxRing: 0, density: 1.0, segments: 5, widthMul: 1.0 },
  { maxRing: 1, density: 1.0, segments: 3, widthMul: 1.0 },
  { maxRing: 2, density: 0.55, segments: 2, widthMul: 1.35 },
  { maxRing: 99, density: 0.3, segments: 1, widthMul: 1.8 },
] as const;

/** World dimensions use 10 units per meter. */
export const TERRAIN_SCALE = {
  worldUnitsPerMeter: 10,
  characterHeightMeters: 1.8,
  characterRadiusMeters: 0.28,
  walkSpeedMeters: 3.6,
  jumpSpeedMeters: 4.6,
  gravityMeters: 9.81,
  grassMinHeightMeters: 0.18,
  grassMaxHeightMeters: 0.6,
  grassMinWidthMeters: 0.025,
  grassMaxWidthMeters: 0.05,
} as const;

export interface TerrainRendererPort {
  mount(canvas: HTMLCanvasElement): Promise<() => void>;
}
