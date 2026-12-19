export const TERRAIN_CONFIG = {
  size: 500,
  grassTufts: 400_000,
  groundSegments: 80,
} as const;

export type TerrainCameraMode = 'first-person' | 'third-person';

export interface TerrainRendererPort {
  mount(canvas: HTMLCanvasElement): () => void;
  setCameraMode(mode: TerrainCameraMode): void;
}
