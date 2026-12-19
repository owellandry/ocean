import { invoke } from '@tauri-apps/api/core';
import type { GrassSectorRequest } from '@/features/terrain';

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

export async function generateGrassSectors(params: GrassSectorRequest): Promise<ArrayBuffer> {
  const payload = await invoke<ArrayBuffer | Uint8Array>('generate_grass_sectors', {
    mapSize: params.mapSize,
    spacing: params.spacing,
    hexSide: params.hexSide,
    rings: params.rings,
    originX: params.originX,
    originZ: params.originZ,
    minWidth: params.minWidth,
    maxWidth: params.maxWidth,
    minHeight: params.minHeight,
    maxHeight: params.maxHeight,
    seed: params.seed,
  });

  if (payload instanceof ArrayBuffer) return payload;
  if (ArrayBuffer.isView(payload)) {
    const copy = new ArrayBuffer(payload.byteLength);
    new Uint8Array(copy).set(
      new Uint8Array(payload.buffer, payload.byteOffset, payload.byteLength),
    );
    return copy;
  }
  throw new Error('La respuesta de sectores no es un buffer binario.');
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
