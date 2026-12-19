import { invoke } from '@tauri-apps/api/core';

export interface GrassInstance {
  matrix: number[];
}

export interface TerrainData {
  grass_instances: GrassInstance[];
  instance_count: number;
  dirt_mask: number[];
  patch_mask: number[];
}

export interface TerrainParams {
  size: number;
  grassCount: number;
  grassMinWidth: number;
  grassMaxWidth: number;
  grassMinHeight: number;
  grassMaxHeight: number;
  seed: number;
}

export async function generateTerrain(params: TerrainParams): Promise<TerrainData> {
  return invoke<TerrainData>('generate_terrain', {
    size: params.size,
    grassCount: params.grassCount,
    grassMinWidth: params.grassMinWidth,
    grassMaxWidth: params.grassMaxWidth,
    grassMinHeight: params.grassMinHeight,
    grassMaxHeight: params.grassMaxHeight,
    seed: params.seed,
  });
}
