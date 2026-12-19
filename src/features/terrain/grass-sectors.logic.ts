/** Pointy-top grass sectors on XZ. Distances are world units. The side is the circumradius. */

import { GRASS_LOD } from './terrain.shared';

const scratch = new Float32Array(1);
const littleEndian = new Uint8Array(new Uint32Array([0x01020304]).buffer)[0] === 0x04;

/** Round to f32 the way Rust `as f32` and f32 arithmetic do. */
function f32(value: number): number {
  scratch[0] = value;
  return scratch[0];
}

export interface GrassSectorRequest {
  mapSize: number;
  spacing: number;
  hexSide: number;
  rings: number;
  originX: number;
  originZ: number;
  minWidth: number;
  maxWidth: number;
  minHeight: number;
  maxHeight: number;
  lagoonCenterX: number;
  lagoonCenterZ: number;
  lagoonRadiusX: number;
  lagoonRadiusZ: number;
  lagoonDepth: number;
  minGrassGroundY: number;
  seed: number;
}

export interface GrassSector {
  q: number;
  r: number;
  matrices: Float32Array;
}

export interface CellSample {
  jitterX: number;
  jitterZ: number;
  angle: number;
  width: number;
  height: number;
  x: number;
  z: number;
}

export interface GrassCell {
  q: number;
  r: number;
}

export function ringDistance(a: GrassCell, b: GrassCell): number {
  const dq = a.q - b.q;
  const dr = a.r - b.r;
  return Math.max(Math.abs(dq), Math.abs(dr), Math.abs(dq + dr));
}

export function lodTierFor(ring: number): number {
  const tier = GRASS_LOD.findIndex((entry) => ring <= entry.maxRing);
  return tier < 0 ? GRASS_LOD.length - 1 : tier;
}

/** Deterministically permute whole instance matrices so LOD count cuts stay spatially even. */
export function shuffleGrassMatrices(matrices: Float32Array, seed: number): void {
  if (matrices.length % 16 !== 0) {
    throw new RangeError('El buffer de matrices del pasto debe contener filas de 16 valores.');
  }

  const count = matrices.length / 16;
  const temp = new Float32Array(16);
  let state = seed >>> 0;
  for (let index = count - 1; index > 0; index -= 1) {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
    const other = Math.floor((state / 4_294_967_296) * (index + 1));
    if (other === index) continue;
    temp.set(matrices.subarray(index * 16, index * 16 + 16));
    matrices.copyWithin(index * 16, other * 16, other * 16 + 16);
    matrices.set(temp, other * 16);
  }
}

export function grassSpacing(mapSize: number, grassCount: number): number {
  const columns = Math.ceil(Math.sqrt(grassCount));
  return f32(mapSize / columns);
}

export function hexCenter(q: number, r: number, side: number): { x: number; z: number } {
  const sideF = f32(side);
  const sqrt3 = f32(Math.sqrt(3));
  const x = f32(f32(sideF * sqrt3) * f32(q + r * 0.5));
  const z = f32(f32(sideF * 1.5) * r);
  return { x, z };
}

export function sortGrassCellsByDistance<T extends GrassCell>(
  cells: T[],
  originX: number,
  originZ: number,
  side: number,
): void {
  const sideX = side * Math.sqrt(3);
  const sideZ = side * 1.5;
  cells.sort((a, b) => {
    const aX = sideX * (a.q + a.r * 0.5) - originX;
    const aZ = sideZ * a.r - originZ;
    const bX = sideX * (b.q + b.r * 0.5) - originX;
    const bZ = sideZ * b.r - originZ;
    return aX * aX + aZ * aZ - (bX * bX + bZ * bZ) || a.q - b.q || a.r - b.r;
  });
}

export function cellSeed(col: number, row: number, worldSeed: number): number {
  let hash = (Math.imul(col | 0, 127_411) + Math.imul(row | 0, 311_717)) >>> 0;
  hash = (hash + (worldSeed >>> 0)) >>> 0;
  hash ^= hash >>> 13;
  hash = Math.imul(hash, 0x85ebca6b) >>> 0;
  hash ^= hash >>> 16;
  hash = Math.imul(hash, 0xc2b2ae35) >>> 0;
  hash ^= hash >>> 16;
  return hash >>> 0;
}

export function sampleCell(col: number, row: number, params: GrassSectorRequest): CellSample {
  const state = { value: cellSeed(col, row, params.seed) };
  const jitterX = range(state, -0.3, 0.3);
  const jitterZ = range(state, -0.3, 0.3);
  const angle = range(state, 0, f32(Math.PI * 2));
  const width = range(state, params.minWidth, params.maxWidth);
  const height = range(state, params.minHeight, params.maxHeight);
  const half = f32(params.mapSize * 0.5);
  const x = place(col, jitterX, half, params.spacing);
  const z = place(row, jitterZ, half, params.spacing);
  return { jitterX, jitterZ, angle, width, height, x, z };
}

export function grassCellAt(x: number, z: number, side: number): GrassCell {
  return axialRound(worldToAxial(x, z, side));
}

export function grassSectorKey(cell: GrassCell): string {
  return `${cell.q},${cell.r}`;
}

/** Hexes around the player that still meet the map, including ones with no blades. */
export function activeGrassCells(
  originX: number,
  originZ: number,
  hexSide: number,
  rings: number,
  mapSize: number,
): GrassCell[] {
  const center = grassCellAt(originX, originZ, hexSide);
  const half = f32(mapSize * 0.5);
  return neighborhood(center, rings).filter((cell) => hexIntersectsSquare(cell, hexSide, half));
}

/** Sectors to upload and sectors whose GPU buffers can be released. */
export function planGrassStreaming(
  loaded: readonly GrassCell[],
  wanted: readonly GrassCell[],
): { load: GrassCell[]; drop: GrassCell[] } {
  const loadedKeys = new Set(loaded.map(grassSectorKey));
  const wantedKeys = new Set(wanted.map(grassSectorKey));
  return {
    load: wanted.filter((cell) => !loadedKeys.has(grassSectorKey(cell))),
    drop: loaded.filter((cell) => !wantedKeys.has(grassSectorKey(cell))),
  };
}

export function generateGrassSector(params: GrassSectorRequest, q: number, r: number): GrassSector | null {
  const cell = { q, r };
  const half = f32(params.mapSize * 0.5);
  if (!hexIntersectsSquare(cell, params.hexSide, half)) return null;
  const matrices = bladesInHex(cell, params, half);
  if (matrices.length === 0) return null;
  return { q, r, matrices };
}

export function generateGrassSectors(params: GrassSectorRequest): GrassSector[] {
  const sectors: GrassSector[] = [];
  for (const cell of activeGrassCells(
    params.originX,
    params.originZ,
    params.hexSide,
    params.rings,
    params.mapSize,
  )) {
    const sector = generateGrassSector(params, cell.q, cell.r);
    if (sector) sectors.push(sector);
  }
  return sectors;
}

export function parseGrassSectorBuffer(buffer: ArrayBuffer): GrassSector[] {
  const view = new DataView(buffer);
  let offset = 0;
  const read = (bytes: number) => {
    if (offset + bytes > view.byteLength) {
      throw new Error('El buffer de pasto está incompleto.');
    }
  };

  read(4);
  const sectorCount = view.getUint32(offset, true);
  offset += 4;
  const sectors: GrassSector[] = [];

  for (let index = 0; index < sectorCount; index += 1) {
    read(12);
    const q = view.getInt32(offset, true);
    offset += 4;
    const r = view.getInt32(offset, true);
    offset += 4;
    const bladeCount = view.getUint32(offset, true);
    offset += 4;
    const matrixLength = bladeCount * 16;
    const matrixByteLength = matrixLength * Float32Array.BYTES_PER_ELEMENT;
    read(matrixByteLength);
    let matrices: Float32Array;
    if (littleEndian) {
      matrices = new Float32Array(buffer, offset, matrixLength);
      offset += matrixByteLength;
    } else {
      matrices = new Float32Array(matrixLength);
      for (let floatIndex = 0; floatIndex < matrices.length; floatIndex += 1) {
        matrices[floatIndex] = view.getFloat32(offset, true);
        offset += Float32Array.BYTES_PER_ELEMENT;
      }
    }
    sectors.push({ q, r, matrices });
  }

  return sectors;
}

function range(state: { value: number }, min: number, max: number): number {
  const sample = lcgNext(state);
  const span = f32(f32(max) - f32(min));
  return f32(f32(min) + f32(sample * span));
}

function lcgNext(state: { value: number }): number {
  state.value = (Math.imul(state.value, 1_664_525) + 1_013_904_223) >>> 0;
  return f32(f32(state.value) / 4_294_967_296);
}

function place(index: number, jitter: number, half: number, spacing: number): number {
  const base = f32(f32(f32(index) + 0.5) + jitter);
  return f32(f32(-half) + f32(base * f32(spacing)));
}

function worldToAxial(x: number, z: number, side: number): { q: number; r: number } {
  const sideF = f32(side);
  const sqrt3 = f32(Math.sqrt(3));
  const q = f32(f32(f32(f32(sqrt3 / 3) * x) - f32(z / 3)) / sideF);
  const r = f32(f32(f32(2 / 3) * z) / sideF);
  return { q, r };
}

function axialRound(frac: { q: number; r: number }): GrassCell {
  const q = f32(frac.q);
  const r = f32(frac.r);
  const s = f32(-q - r);
  let rq = roundHalfAway(q);
  let rr = roundHalfAway(r);
  const rs = roundHalfAway(s);
  const qDiff = Math.abs(rq - q);
  const rDiff = Math.abs(rr - r);
  const sDiff = Math.abs(rs - s);

  if (qDiff > rDiff && qDiff > sDiff) rq = -rr - rs;
  else if (rDiff > sDiff) rr = -rq - rs;

  return { q: rq, r: rr };
}

function roundHalfAway(value: number): number {
  const rounded = f32(value);
  return Math.sign(rounded) * Math.round(Math.abs(rounded));
}

function neighborhood(center: GrassCell, rings: number): GrassCell[] {
  const cells: GrassCell[] = [];
  for (let dq = -rings; dq <= rings; dq += 1) {
    for (let dr = -rings; dr <= rings; dr += 1) {
      const ds = -dq - dr;
      if (Math.abs(ds) <= rings) cells.push({ q: center.q + dq, r: center.r + dr });
    }
  }
  return cells;
}

function hexIntersectsSquare(cell: GrassCell, side: number, half: number): boolean {
  const center = hexCenter(cell.q, cell.r, side);
  if (insideSquare(center.x, center.z, half)) return true;

  const sideF = f32(side);
  for (let index = 0; index < 6; index += 1) {
    const angle = f32(f32(Math.PI / 3) * index - f32(Math.PI / 6));
    const x = f32(center.x + f32(sideF * Math.cos(angle)));
    const z = f32(center.z + f32(sideF * Math.sin(angle)));
    if (insideSquare(x, z, half)) return true;
  }

  for (const x of [-half, half]) {
    for (const z of [-half, half]) {
      if (sameCell(axialRound(worldToAxial(x, z, side)), cell)) return true;
    }
  }
  return false;
}

function bladesInHex(cell: GrassCell, params: GrassSectorRequest, half: number): Float32Array {
  const center = hexCenter(cell.q, cell.r, params.hexSide);
  const sqrt3 = f32(Math.sqrt(3));
  const reachX = f32(f32(params.hexSide) * f32(sqrt3 * 0.5));
  const reachZ = f32(params.hexSide);
  const [colMin, colMax] = latticeRange(center.x, reachX, half, params.spacing);
  const [rowMin, rowMax] = latticeRange(center.z, reachZ, half, params.spacing);
  const hexArea = (3 * Math.sqrt(3) * params.hexSide * params.hexSide) / 2;
  let rows = new Float32Array(Math.max(1, Math.ceil((hexArea / (params.spacing * params.spacing)) * 1.1)) * 16);
  let used = 0;

  for (let row = rowMin; row <= rowMax; row += 1) {
    for (let col = colMin; col <= colMax; col += 1) {
      const sample = sampleCell(col, row, params);
      if (!insideSquare(sample.x, sample.z, half)) continue;
      const owner = axialRound(worldToAxial(sample.x, sample.z, params.hexSide));
      if (!sameCell(owner, cell)) continue;
      if (used + 16 > rows.length) {
        const grown = new Float32Array(Math.max(rows.length * 2, used + 16));
        grown.set(rows);
        rows = grown;
      }
      writeBladeMatrix(rows, used, sample);
      used += 16;
    }
  }

  return rows.slice(0, used);
}

function latticeRange(center: number, reach: number, half: number, spacing: number): [number, number] {
  const jitter = f32(0.3 * f32(spacing));
  const toIndex = (world: number) => f32(f32(f32(world + half) / f32(spacing)) - 0.5);
  const minIndex = Math.floor(toIndex(f32(f32(center - reach) - jitter))) - 1;
  const maxIndex = Math.ceil(toIndex(f32(f32(center + reach) + jitter))) + 1;
  return [minIndex, maxIndex];
}

function writeBladeMatrix(destination: Float32Array, offset: number, sample: CellSample): void {
  const sine = Math.sin(sample.angle);
  const cosine = Math.cos(sample.angle);
  const width = sample.width;
  destination[offset + 0] = f32(cosine * width);
  destination[offset + 1] = 0;
  destination[offset + 2] = f32(-sine * width);
  destination[offset + 3] = 0;
  destination[offset + 4] = 0;
  destination[offset + 5] = sample.height;
  destination[offset + 6] = 0;
  destination[offset + 7] = 0;
  destination[offset + 8] = f32(sine * width);
  destination[offset + 9] = 0;
  destination[offset + 10] = f32(cosine * width);
  destination[offset + 11] = 0;
  destination[offset + 12] = sample.x;
  destination[offset + 13] = 0;
  destination[offset + 14] = sample.z;
  destination[offset + 15] = 1;
}

function insideSquare(x: number, z: number, half: number): boolean {
  return Math.abs(x) <= half && Math.abs(z) <= half;
}

function sameCell(a: GrassCell, b: GrassCell): boolean {
  return a.q === b.q && a.r === b.r;
}
