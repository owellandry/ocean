export const TERRAIN_CONFIG = {
  size: 500,
  grassTufts: 400_000,
  groundSegments: 80,
  /** Flat-to-vertex length of a grass sector, in meters. */
  hexSideMeters: 5,
  /** Rings around the player's cell. Two rings plus the center are 19 sectors. */
  activeRings: 2,
} as const;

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
}
