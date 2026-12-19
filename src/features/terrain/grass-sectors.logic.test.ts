import { expect, test } from 'bun:test';
import {
  activeGrassCells,
  cellSeed,
  generateGrassSector,
  generateGrassSectors,
  grassCellAt,
  grassSectorKey,
  grassSpacing,
  hexCenter,
  lodTierFor,
  parseGrassSectorBuffer,
  planGrassStreaming,
  ringDistance,
  sampleCell,
  sortGrassCellsByDistance,
  shuffleGrassMatrices,
  type GrassSectorRequest,
} from './grass-sectors.logic';

const meadow = (originX: number, originZ: number): GrassSectorRequest => ({
  mapSize: 500,
  spacing: grassSpacing(500, 400_000),
  hexSide: 50,
  rings: 2,
  originX,
  originZ,
  minWidth: 0.25,
  maxWidth: 0.5,
  minHeight: 1.8,
  maxHeight: 6,
  lagoonCenterX: 0,
  lagoonCenterZ: 0,
  lagoonRadiusX: 120,
  lagoonRadiusZ: 100,
  lagoonDepth: 25,
  minGrassGroundY: -6,
  seed: 0x0cea71,
});

function bits(value: number): number {
  const view = new DataView(new ArrayBuffer(4));
  view.setFloat32(0, value, true);
  return view.getUint32(0, true);
}

test('la celda 0,0 coincide con el generador de Rust', () => {
  const params = meadow(0, 0);
  const sample = sampleCell(0, 0, params);
  expect(cellSeed(0, 0, params.seed)).toBe(0x0fc0ea8b);
  expect(bits(params.spacing)).toBe(0x3f4a3631);
  expect(bits(sample.jitterX)).toBe(0x3e3bcfc8);
  expect(bits(sample.jitterZ)).toBe(0x3e39abe2);
  expect(bits(sample.angle)).toBe(0x402b083b);
  expect(bits(sample.width)).toBe(0x3eb4ca4c);
  expect(bits(sample.height)).toBe(0x409cf54c);
  expect(bits(sample.x)).toBe(0xc37975ce);
  expect(bits(sample.z)).toBe(0xc379763b);
});

test('el spawn genera 19 sectores y el centro conserva la densidad', () => {
  const sectors = generateGrassSectors(meadow(0, 0));
  expect(sectors).toHaveLength(19);
  const center = sectors.find((sector) => sector.q === 0 && sector.r === 0);
  expect(center).toBeDefined();
  const count = (center?.matrices.length ?? 0) / 16;
  const area = (3 * Math.sqrt(3)) / 2 * 50 * 50;
  const density = (633 / 500) ** 2;
  expect(Math.abs(count - area * density) / (area * density)).toBeLessThan(0.02);
  expect(count).toBe(10_387);
  const total = sectors.reduce((sum, sector) => sum + sector.matrices.length / 16, 0);
  expect(total).toBe(197_845);
});

test('una esquina recorta sectores y briznas al cuadrado', () => {
  const sectors = generateGrassSectors(meadow(250, 250));
  expect(sectors.length).toBeLessThan(19);
  expect(sectors.length).toBeGreaterThan(0);
  for (const sector of sectors) {
    for (let index = 0; index < sector.matrices.length; index += 16) {
      expect(Math.abs(sector.matrices[index + 12])).toBeLessThanOrEqual(250);
      expect(Math.abs(sector.matrices[index + 14])).toBeLessThanOrEqual(250);
    }
  }
});

test('dos sectores vecinos no comparten briznas', () => {
  const params = meadow(0, 0);
  const sectors = generateGrassSectors({ ...params, originX: hexCenter(0, 0, 50).x, originZ: 0 });
  const left = sectors.find((sector) => sector.q === 0 && sector.r === 0);
  const right = sectors.find((sector) => sector.q === 1 && sector.r === 0);
  expect(left).toBeDefined();
  expect(right).toBeDefined();
  const owned = new Set<string>();
  for (const sector of [left, right]) {
    if (!sector) continue;
    for (let index = 0; index < sector.matrices.length; index += 16) {
      const key = `${Math.round(sector.matrices[index + 12] * 1000)},${Math.round(sector.matrices[index + 14] * 1000)}`;
      expect(owned.has(key)).toBe(false);
      owned.add(key);
    }
  }
});

test('el vecindario sigue la celda del jugador y no rehace el pasto que se queda', () => {
  const side = 50;
  const atSpawn = activeGrassCells(0, 0, side, 2, 500);
  expect(atSpawn).toHaveLength(19);
  expect(grassCellAt(10, 0, side)).toEqual({ q: 0, r: 0 });
  expect(activeGrassCells(10, 0, side, 2, 500).map(grassSectorKey)).toEqual(atSpawn.map(grassSectorKey));

  const next = hexCenter(1, 0, side);
  expect(grassCellAt(next.x, next.z, side)).toEqual({ q: 1, r: 0 });
  const followed = activeGrassCells(next.x, next.z, side, 2, 500);
  expect(followed).toHaveLength(19);
  const plan = planGrassStreaming(atSpawn, followed);
  expect(plan.load.length).toBeGreaterThan(0);
  expect(plan.drop.length).toBeGreaterThan(0);
  expect(plan.drop.some((cell) => cell.q === -2 && cell.r === 0)).toBe(true);
  expect(plan.load.some((cell) => cell.q === 3 && cell.r === 0)).toBe(true);
  expect(plan.load.some((cell) => cell.q === 0 && cell.r === 0)).toBe(false);
  expect(plan.drop.some((cell) => cell.q === 0 && cell.r === 0)).toBe(false);

  const params = meadow(0, 0);
  const again = generateGrassSector(params, 0, 0);
  const original = generateGrassSectors(params).find((sector) => sector.q === 0 && sector.r === 0);
  expect(again?.matrices).toEqual(original?.matrices);
});

test('el buffer little-endian recupera q, r y la matriz', () => {
  const buffer = new ArrayBuffer(16 + 64);
  const view = new DataView(buffer);
  view.setUint32(0, 1, true);
  view.setInt32(4, 1, true);
  view.setInt32(8, -2, true);
  view.setUint32(12, 1, true);
  for (let index = 0; index < 16; index += 1) view.setFloat32(16 + index * 4, 0.5, true);

  const sectors = parseGrassSectorBuffer(buffer);
  expect(sectors).toHaveLength(1);
  expect(sectors[0]?.q).toBe(1);
  expect(sectors[0]?.r).toBe(-2);
  expect(sectors[0]?.matrices[0]).toBeCloseTo(0.5);
  expect(sectors[0]?.matrices.length).toBe(16);
});

test('la distancia hexagonal es simétrica y mide los anillos axiales', () => {
  const origin = { q: 0, r: 0 };
  const cell = { q: -2, r: 3 };
  expect(ringDistance(origin, cell)).toBe(3);
  expect(ringDistance(cell, origin)).toBe(3);
  expect(ringDistance(origin, { q: 2, r: -2 })).toBe(2);
});

test('ordena los sectores desde el más cercano al jugador', () => {
  const cells = [{ q: 1, r: -2 }, { q: 0, r: -1 }, { q: 0, r: 0 }];

  sortGrassCellsByDistance(cells, 0, 0, 50);

  expect(cells).toEqual([{ q: 0, r: 0 }, { q: 0, r: -1 }, { q: 1, r: -2 }]);
});

test('cuatro anillos cubren los 55 sectores que intersectan el mapa', () => {
  expect(activeGrassCells(0, 0, 50, 4, 500)).toHaveLength(55);
});

test('el LOD selecciona el nivel de los anillos configurados', () => {
  expect([0, 1, 2, 3].map(lodTierFor)).toEqual([0, 1, 2, 3]);
});

test('la mezcla de briznas es determinista y conserva todas las matrices', () => {
  const original = Float32Array.from({ length: 16 * 12 }, (_, index) => index);
  const first = original.slice();
  const second = original.slice();

  shuffleGrassMatrices(first, 0x12345678);
  shuffleGrassMatrices(second, 0x12345678);

  expect(first).toEqual(second);
  expect([...first].sort((a, b) => a - b)).toEqual([...original].sort((a, b) => a - b));
});
