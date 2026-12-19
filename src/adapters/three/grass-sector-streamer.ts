import * as THREE from 'three';
import {
  GRASS_LOD,
  activeGrassCells,
  cellSeed,
  conformGrassSectorToTerrain,
  generateGrassSector,
  grassCellAt,
  grassSectorKey,
  hexCenter,
  lodTierFor,
  planGrassStreaming,
  ringDistance,
  sortGrassCellsByDistance,
  shuffleGrassMatrices,
  type GrassCell,
  type GrassSector,
  type GrassSectorRequest,
} from '@/features/terrain';
import { makeBladeGeometry, makeBladeMaterial } from '@/adapters/three/materials/bladeMaterial';
import { GrassSectorVisibility } from '@/adapters/three/grass-sector-visibility';
import GrassSectorWorker from '@/adapters/workers/grass.worker.ts?worker';
import type { TerrainUniforms } from './terrain-scene';

interface GrassSectorEntry {
  geometries: THREE.BufferGeometry[];
  total: number;
  tier: number;
  revealProgress: number;
}

export interface GrassSectorWorkerResult {
  q: number;
  r: number;
  matrices: ArrayBuffer | null;
  error?: string;
}

type NativeGrassSectorGenerator = (
  request: GrassSectorRequest,
  q: number,
  r: number,
) => Promise<GrassSector | null>;

const GRASS_SECTOR_REVEAL_SECONDS = 0.42;
const LOOKAHEAD_SECONDS = 0.32;
const MAX_LOOKAHEAD_YAW = Math.PI * 0.4;
const MIN_LOOK_SPEED = 0.25;
const LOOK_SPEED_DECAY_SECONDS = 0.18;

export function createGrassSectorWorker(): Worker | null {
  try {
    return new GrassSectorWorker();
  } catch (error) {
    console.warn('Web Worker de pasto no disponible; se usará el generador local:', error);
    return null;
  }
}

export class GrassSectorStreamer {
  private readonly grassMeshes = new Map<string, THREE.InstancedMesh>();
  private readonly grassEntries = new Map<string, GrassSectorEntry>();
  private readonly bladeMaterials: THREE.MeshLambertMaterial[];
  private readonly readySectors: GrassSector[];
  private readonly wantedSectorKeys: Set<string>;
  private readonly prefetchSectorKeys = new Set<string>();
  private readonly pendingLoads: GrassCell[] = [];
  private readonly pendingKeys = new Set<string>();
  private readonly inFlightKeys = new Set<string>();
  private readonly visibility: GrassSectorVisibility;
  private grassAnchor: GrassCell;
  private worker: Worker | null;
  private lastCameraYaw = 0;
  private lookYawVelocity = 0;
  private disposed = false;

  private readonly onWorkerMessage = (event: MessageEvent<GrassSectorWorkerResult>) => {
    const result = event.data;
    const key = grassSectorKey(result);
    this.inFlightKeys.delete(key);
    if (result.error) {
      console.warn(`No se pudo generar el sector ${key}:`, result.error);
      this.stopWorker();
      const failed = [...this.inFlightKeys];
      this.inFlightKeys.clear();
      for (const pending of failed) {
        if (!this.isDesired(pending)) continue;
        const [q, r] = pending.split(',').map(Number);
        this.queueSector({ q: q ?? 0, r: r ?? 0 });
      }
      if (this.isDesired(key)) this.queueSector({ q: result.q, r: result.r });
      return;
    }
    if (!result.matrices || !this.isDesired(key)) return;
    this.readySectors.push({ q: result.q, r: result.r, matrices: new Float32Array(result.matrices) });
  };

  private readonly onWorkerError = () => {
    console.warn('Falló el Web Worker de pasto; se usará la generación local.');
    this.stopWorker();
    const failed = [...this.inFlightKeys];
    this.inFlightKeys.clear();
    for (const key of failed) {
      if (!this.isDesired(key)) continue;
      const [q, r] = key.split(',').map(Number);
      this.queueSector({ q: q ?? 0, r: r ?? 0 });
    }
  };

  constructor(
    private readonly scene: THREE.Scene,
    uniforms: TerrainUniforms,
    private readonly request: GrassSectorRequest,
    private readonly dirtMask: Uint8Array,
    initialSectors: GrassSector[],
    worker: Worker | null,
    visibility: GrassSectorVisibility = new GrassSectorVisibility(request),
    private readonly nativeSectorGenerator?: NativeGrassSectorGenerator,
  ) {
    this.worker = worker;
    this.visibility = visibility;
    this.bladeMaterials = GRASS_LOD.map((tier) => makeBladeMaterial(uniforms, tier.widthMul));
    this.readySectors = [...initialSectors];
    this.grassAnchor = grassCellAt(0, 0, request.hexSide);
    const initialWanted = activeGrassCells(0, 0, request.hexSide, request.rings, request.mapSize);
    this.wantedSectorKeys = new Set(initialWanted.map(grassSectorKey));

    if (worker) {
      worker.addEventListener('message', this.onWorkerMessage);
      worker.addEventListener('error', this.onWorkerError);
    }
    console.info(`Sectores iniciales listos para carga progresiva: ${this.readySectors.length}`);
  }

  get meshes(): Map<string, THREE.InstancedMesh> {
    return this.grassMeshes;
  }

  update(x: number, z: number, dt: number, camera: THREE.PerspectiveCamera): void {
    this.updateLookIntent(dt, camera.rotation.y);
    this.sync(x, z, camera);
    this.processStreaming(x, z);
    this.updateReveals(dt);
  }

  dispose(): void {
    this.disposed = true;
    this.stopWorker();
    for (const [key, mesh] of this.grassMeshes) {
      this.scene.remove(mesh);
      mesh.dispose();
      this.grassEntries.get(key)?.geometries.forEach((geometry) => geometry.dispose());
    }
    this.grassMeshes.clear();
    this.grassEntries.clear();
    for (const material of this.bladeMaterials) material.dispose();
    this.readySectors.length = 0;
    this.pendingLoads.length = 0;
    this.pendingKeys.clear();
    this.inFlightKeys.clear();
  }

  private stopWorker(): void {
    if (!this.worker) return;
    this.worker.removeEventListener('message', this.onWorkerMessage);
    this.worker.removeEventListener('error', this.onWorkerError);
    this.worker.terminate();
    this.worker = null;
  }

  private mount(sector: GrassSector): void {
    const key = grassSectorKey(sector);
    if (!this.wantedSectorKeys.has(key) || this.grassMeshes.has(key)) return;
    const sectorSeed = cellSeed(sector.q, sector.r, this.request.seed);
    shuffleGrassMatrices(sector.matrices, sectorSeed);
    const entry = createGrassMesh(
      sector,
      this.dirtMask,
      this.request.hexSide,
      this.request.maxHeight,
      this.grassAnchor,
      this.bladeMaterials,
      sectorSeed,
    );
    if (!entry) return;
    this.scene.add(entry.mesh);
    this.grassMeshes.set(key, entry.mesh);
    this.grassEntries.set(key, entry.state);
  }

  private updateLod(): void {
    for (const [key, mesh] of this.grassMeshes) {
      const [q, r] = key.split(',').map(Number);
      const state = this.grassEntries.get(key);
      if (!state) continue;
      const ring = ringDistance({ q: q ?? 0, r: r ?? 0 }, this.grassAnchor);
      const tier = lodTierWithHysteresis(state.tier, ring);
      if (tier === state.tier) continue;
      state.tier = tier;
      mesh.geometry = state.geometries[tier]!;
      mesh.material = this.bladeMaterials[tier]!;
      mesh.count = Math.ceil(state.total * GRASS_LOD[tier]!.density * state.revealProgress);
    }
  }

  private updateReveals(dt: number): void {
    for (const [key, state] of this.grassEntries) {
      if (state.revealProgress >= 1) continue;
      state.revealProgress = Math.min(1, state.revealProgress + dt / GRASS_SECTOR_REVEAL_SECONDS);
      const mesh = this.grassMeshes.get(key);
      if (mesh) {
        mesh.count = Math.ceil(state.total * GRASS_LOD[state.tier]!.density * state.revealProgress);
      }
    }
  }

  private queueSector(cell: GrassCell): void {
    const key = grassSectorKey(cell);
    if (
      !this.isDesired(key) ||
      this.pendingKeys.has(key) ||
      this.inFlightKeys.has(key) ||
      this.grassMeshes.has(key) ||
      this.readySectors.some((sector) => grassSectorKey(sector) === key)
    ) return;
    this.pendingLoads.push(cell);
    this.pendingKeys.add(key);
  }

  private processStreaming(x: number, z: number): void {
    sortGrassCellsByDistance(this.readySectors, x, z, this.request.hexSide);
    const readyIndex = this.readySectors.findIndex((sector) => this.wantedSectorKeys.has(grassSectorKey(sector)));
    if (readyIndex >= 0) {
      const [ready] = this.readySectors.splice(readyIndex, 1);
      if (ready) this.mount(ready);
      return;
    }

    sortGrassCellsByDistance(this.pendingLoads, x, z, this.request.hexSide);
    const visibleIndex = this.pendingLoads.findIndex((pending) => this.wantedSectorKeys.has(grassSectorKey(pending)));
    const [next] = visibleIndex >= 0
      ? this.pendingLoads.splice(visibleIndex, 1)
      : this.pendingLoads.splice(0, 1);
    if (next) {
      const key = grassSectorKey(next);
      this.pendingKeys.delete(key);
      if (!this.isDesired(key) || this.grassMeshes.has(key) || this.inFlightKeys.has(key)) return;

      this.requestSector(next);
    }
  }

  private sync(x: number, z: number, camera: THREE.PerspectiveCamera): void {
    const cell = grassCellAt(x, z, this.request.hexSide);
    const wanted = this.visibleCells(x, z, camera);
    const wantedKeys = new Set(wanted.map(grassSectorKey));
    const yawOffset = THREE.MathUtils.clamp(
      this.lookYawVelocity * LOOKAHEAD_SECONDS,
      -MAX_LOOKAHEAD_YAW,
      MAX_LOOKAHEAD_YAW,
    );
    const prefetch = Math.abs(this.lookYawVelocity) >= MIN_LOOK_SPEED
      ? this.visibility.cellsInPredictedView(x, z, camera, yawOffset)
          .filter((candidate) => !wantedKeys.has(grassSectorKey(candidate)))
      : [];
    const prefetchKeys = new Set(prefetch.map(grassSectorKey));
    const sameView =
      cell.q === this.grassAnchor.q &&
      cell.r === this.grassAnchor.r &&
      sameKeys(wantedKeys, this.wantedSectorKeys) &&
      sameKeys(prefetchKeys, this.prefetchSectorKeys);
    if (sameView) return;
    this.grassAnchor = cell;

    this.wantedSectorKeys.clear();
    for (const key of wantedKeys) this.wantedSectorKeys.add(key);
    this.prefetchSectorKeys.clear();
    for (const key of prefetchKeys) this.prefetchSectorKeys.add(key);

    for (const key of this.grassMeshes.keys()) {
      if (this.wantedSectorKeys.has(key)) continue;
      const [q, r] = key.split(',').map(Number);
      this.drop({ q: q ?? 0, r: r ?? 0 });
    }

    const loaded: GrassCell[] = [
      ...this.grassMeshes.keys(),
      ...this.pendingKeys,
      ...this.inFlightKeys,
      ...this.readySectors.map(grassSectorKey),
    ].map((key) => {
      const [q, r] = key.split(',').map(Number);
      return { q: q ?? 0, r: r ?? 0 };
    });
    const plan = planGrassStreaming(loaded, [...wanted, ...prefetch]);
    for (const drop of plan.drop) this.drop(drop);
    for (let index = this.readySectors.length - 1; index >= 0; index -= 1) {
      const ready = this.readySectors[index];
      if (ready && !this.isDesired(grassSectorKey(ready))) this.readySectors.splice(index, 1);
    }
    for (let index = this.pendingLoads.length - 1; index >= 0; index -= 1) {
      const queued = this.pendingLoads[index];
      if (!queued || this.isDesired(grassSectorKey(queued))) continue;
      this.pendingKeys.delete(grassSectorKey(queued));
      this.pendingLoads.splice(index, 1);
    }
    for (const enter of plan.load) this.queueSector(enter);
    this.updateLod();
    console.info(`Pasto activo: ${this.grassMeshes.size} sectores`);
  }

  private visibleCells(x: number, z: number, camera: THREE.PerspectiveCamera): GrassCell[] {
    return this.visibility.cellsInView(x, z, camera);
  }

  private updateLookIntent(dt: number, cameraYaw: number): void {
    const yawDelta = Math.atan2(
      Math.sin(cameraYaw - this.lastCameraYaw),
      Math.cos(cameraYaw - this.lastCameraYaw),
    );
    this.lastCameraYaw = cameraYaw;
    if (dt <= 0) return;
    if (Math.abs(yawDelta) > 0.0001) {
      this.lookYawVelocity = yawDelta / dt;
      return;
    }
    this.lookYawVelocity *= Math.exp(-dt / LOOK_SPEED_DECAY_SECONDS);
    if (Math.abs(this.lookYawVelocity) < MIN_LOOK_SPEED) this.lookYawVelocity = 0;
  }

  private isDesired(key: string): boolean {
    return this.wantedSectorKeys.has(key) || this.prefetchSectorKeys.has(key);
  }

  private requestSector(cell: GrassCell): void {
    const key = grassSectorKey(cell);
    if (this.nativeSectorGenerator) {
      this.inFlightKeys.add(key);
      void this.nativeSectorGenerator(this.request, cell.q, cell.r).then((sector) => {
        this.inFlightKeys.delete(key);
        if (this.disposed || !sector || !this.isDesired(key)) return;
        this.readySectors.push(sector);
      }).catch((error: unknown) => {
        this.inFlightKeys.delete(key);
        if (this.disposed || !this.isDesired(key)) return;
        console.warn(`No se pudo generar el sector ${key} en Rust; se usará el respaldo:`, error);
        this.generateWithWorkerOrLocally(cell);
      });
      return;
    }
    this.generateWithWorkerOrLocally(cell);
  }

  private generateWithWorkerOrLocally(cell: GrassCell): void {
    const key = grassSectorKey(cell);
    if (!this.isDesired(key)) return;
    if (this.worker) {
      this.inFlightKeys.add(key);
      this.worker.postMessage({ request: this.request, q: cell.q, r: cell.r });
      return;
    }
    const sector = generateGrassSector(this.request, cell.q, cell.r);
    if (sector && conformGrassSectorToTerrain(sector) && this.isDesired(key)) {
      if (this.wantedSectorKeys.has(key)) this.mount(sector);
      else this.readySectors.push(sector);
    }
  }

  private drop(cell: GrassCell): void {
    const key = grassSectorKey(cell);
    const mesh = this.grassMeshes.get(key);
    if (!mesh) return;
    this.scene.remove(mesh);
    mesh.dispose();
    this.grassMeshes.delete(key);
    this.grassEntries.get(key)?.geometries.forEach((geometry) => geometry.dispose());
    this.grassEntries.delete(key);
  }
}

function sameKeys(left: ReadonlySet<string>, right: ReadonlySet<string>): boolean {
  return left.size === right.size && [...left].every((key) => right.has(key));
}

function createGrassMesh(
  sector: GrassSector,
  dirtMask: Uint8Array,
  hexSide: number,
  maxHeight: number,
  anchor: GrassCell,
  materials: THREE.MeshLambertMaterial[],
  seed: number,
): { mesh: THREE.InstancedMesh; state: GrassSectorEntry } | null {
  const count = sector.matrices.length / 16;
  if (count === 0) return null;

  const instanceData = new Float32Array(count * 2);
  let randomState = seed >>> 0;
  let minGroundY = Infinity;
  let maxGroundY = -Infinity;
  for (let index = 0; index < count; index += 1) {
    randomState = (Math.imul(randomState, 1_664_525) + 1_013_904_223) >>> 0;
    const matrixOffset = index * 16;
    const groundY = sector.matrices[matrixOffset + 13]!;
    minGroundY = Math.min(minGroundY, groundY);
    maxGroundY = Math.max(maxGroundY, groundY);
    instanceData[index * 2] = sampleMaskRed(
      dirtMask,
      sector.matrices[matrixOffset + 12]!,
      sector.matrices[matrixOffset + 14]!,
    );
    instanceData[index * 2 + 1] = randomState / 4_294_967_296;
  }

  const aDirtAndRandom = new THREE.InstancedBufferAttribute(instanceData, 2);
  aDirtAndRandom.setUsage(THREE.StaticDrawUsage);
  const geometries = GRASS_LOD.map((tier) => {
    const geometry = makeBladeGeometry(tier.segments);
    geometry.setAttribute('aDirtAndRandom', aDirtAndRandom);
    return geometry;
  });
  const total = count;
  const tier = lodTierFor(ringDistance(sector, anchor));
  const mesh = new THREE.InstancedMesh(geometries[tier]!, materials[tier]!, count);
  const destination = mesh.instanceMatrix.array;
  if (!(destination instanceof Float32Array) || destination.length !== sector.matrices.length) {
    throw new Error('No se pudo reservar el buffer de instancias del pasto.');
  }
  destination.set(sector.matrices);
  mesh.count = 0;
  mesh.instanceMatrix.setUsage(THREE.StaticDrawUsage);
  mesh.instanceMatrix.needsUpdate = true;
  mesh.castShadow = false;
  mesh.receiveShadow = true;

  const center = hexCenter(sector.q, sector.r, hexSide);
  const maxBladeY = maxGroundY + maxHeight;
  const boundsCenterY = (minGroundY + maxBladeY) / 2;
  const boundsHalfHeight = (maxBladeY - minGroundY) / 2;
  mesh.boundingSphere = new THREE.Sphere(
    new THREE.Vector3(center.x, boundsCenterY, center.z),
    Math.hypot(hexSide + maxHeight, boundsHalfHeight),
  );
  return { mesh, state: { geometries, total, tier, revealProgress: 0 } };
}

function sampleMaskRed(mask: Uint8Array, x: number, z: number): number {
  const size = 256;
  const texelX = ((x + 250) / 500) * size - 0.5;
  const texelY = ((z + 250) / 500) * size - 0.5;
  const x0 = Math.floor(texelX);
  const y0 = Math.floor(texelY);
  const fx = texelX - x0;
  const fy = texelY - y0;
  const wrap = (index: number) => ((index % size) + size) % size;
  const at = (ix: number, iy: number) => mask[wrap(iy) * size + wrap(ix)]! / 255;
  const top = at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx;
  const bottom = at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx;
  return top * (1 - fy) + bottom * fy;
}

function lodTierWithHysteresis(currentTier: number, ring: number): number {
  let tier = currentTier;
  while (tier < GRASS_LOD.length - 1 && ring > GRASS_LOD[tier]!.maxRing + 0.25) tier += 1;
  while (tier > 0 && ring < GRASS_LOD[tier - 1]!.maxRing + 0.75) tier -= 1;
  return tier;
}
