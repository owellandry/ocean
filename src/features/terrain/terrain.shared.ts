export const TERRAIN_CONFIG = {
  size: 500,
  grassTufts: 400_000,
  groundSegments: 80,
  /** Flat-to-vertex length of a grass sector, in meters. */
  hexSideMeters: 5,
  /** Three rings include the full map; distant grass uses progressively cheaper LODs. */
  activeRings: 3,
} as const;

export const GRASS_LOD = [
  { maxRing: 0, density: 1.0, segments: 5, widthMul: 1.0 },
  { maxRing: 1, density: 1.0, segments: 3, widthMul: 1.0 },
  { maxRing: 2, density: 0.55, segments: 2, widthMul: 1.35 },
  { maxRing: 99, density: 0.3, segments: 1, widthMul: 1.8 },
] as const;

/** The meadow is 50 × 50 m while retaining the existing 500-unit terrain. */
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

export type TerrainCameraMode = 'first-person' | 'third-person';

export interface TerrainRendererPort {
  mount(canvas: HTMLCanvasElement): Promise<() => void>;
  setCameraMode(mode: TerrainCameraMode): void;
  setPaused(paused: boolean): void;
}
