import { invoke } from '@tauri-apps/api/core';
import {
  hexCenter,
  parseGrassSectorBuffer,
  type GrassSector,
  type GrassSectorRequest,
} from '@/features/terrain';

export interface TerrainData {
  dirtMask: Uint8Array;
  patchMask: Uint8Array;
}

export interface TerrainParams {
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
    lagoonCenterX: params.lagoonCenterX,
    lagoonCenterZ: params.lagoonCenterZ,
    lagoonRadiusX: params.lagoonRadiusX,
    lagoonRadiusZ: params.lagoonRadiusZ,
    lagoonDepth: params.lagoonDepth,
    minGrassGroundY: params.minGrassGroundY,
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

export async function generateGrassSectorWithRust(
  params: GrassSectorRequest,
  q: number,
  r: number,
): Promise<GrassSector | null> {
  const center = hexCenter(q, r, params.hexSide);
  const buffer = await generateGrassSectors({
    ...params,
    rings: 0,
    originX: center.x,
    originZ: center.z,
  });
  return parseGrassSectorBuffer(buffer).find((sector) => sector.q === q && sector.r === r) ?? null;
}

export async function generateTerrain(params: TerrainParams): Promise<TerrainData> {
  const response = await invoke<ArrayBuffer | Uint8Array>('generate_terrain', { seed: params.seed });
  const bytes = response instanceof ArrayBuffer
    ? new Uint8Array(response)
    : new Uint8Array(response.buffer, response.byteOffset, response.byteLength);
  const maskLength = 256 * 256;
  if (bytes.length !== maskLength * 2) {
    throw new Error('La respuesta binaria de las máscaras tiene un tamaño incorrecto.');
  }
  return {
    dirtMask: bytes.slice(0, maskLength),
    patchMask: bytes.slice(maskLength),
  };
}
