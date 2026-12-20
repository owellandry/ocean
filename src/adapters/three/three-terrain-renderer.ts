import * as THREE from 'three';
import { isTauri } from '@tauri-apps/api/core';
import {
  TERRAIN_CONFIG,
  TERRAIN_SCALE,
  LAGOON_CONFIG,
  conformGrassSectorToTerrain,
  terrainHeightAt,
  generateGrassSector,
  grassSpacing,
  sortGrassCellsByDistance,
  type GrassCell,
  type GrassSector,
  type GrassSectorRequest,
  type MotionTuning,
  type TerrainRendererPort,
} from '@/features/terrain';
import {
  generateGrassSectorWithRust,
  generateTerrain,
} from '@/adapters/tauri/terrain-client';
import {
  createGrassSectorWorker,
  GrassSectorStreamer,
  type GrassSectorWorkerResult,
} from '@/adapters/three/grass-sector-streamer';
import { GrassSectorVisibility } from '@/adapters/three/grass-sector-visibility';
import { TerrainPlayerController } from '@/adapters/three/terrain-player-controller';
import { createTerrainScene, type TerrainUniforms } from '@/adapters/three/terrain-scene';

interface DebugWindow extends Window {
  __ocean?: {
    u: TerrainUniforms;
    ground: THREE.Mesh;
    grassMeshes: Map<string, THREE.InstancedMesh>;
    renderer: THREE.WebGLRenderer;
  };
}

export class ThreeTerrainRenderer implements TerrainRendererPort {
  async mount(canvas: HTMLCanvasElement): Promise<() => void> {
    const terrainScene = createTerrainScene(canvas);
    const {
      renderer,
      scene,
      sky,
      ground,
      water,
      camera,
      uniforms: u,
      worldUnitsPerMeter,
      characterHeight,
      characterRadius,
    } = terrainScene;

    // ── Load ground masks and the active grass sectors ──────────────────────
    const grassRequest = createGrassRequest(worldUnitsPerMeter);
    let dirtMask: Uint8Array;
    let patchMask: Uint8Array;
    try {
      const terrainData = await generateTerrain({ seed: grassRequest.seed });
      dirtMask = terrainData.dirtMask;
      patchMask = terrainData.patchMask;
    } catch (error) {
      console.warn('Tauri not available, using fallback masks:', error);
      const flat = new Uint8Array(256 * 256).fill(128);
      dirtMask = flat;
      patchMask = flat.slice();
    }

    let grassStreamer: GrassSectorStreamer | null = null;
    if (TERRAIN_CONFIG.grassEnabled) {
      let grassWorker = createGrassSectorWorker();
      let nativeSectorGenerator = isTauri() ? generateGrassSectorWithRust : undefined;
      const visibility = new GrassSectorVisibility(grassRequest);
      const initialCells = visibility.cellsInView(TERRAIN_CONFIG.spawnX, TERRAIN_CONFIG.spawnZ, camera);
      sortGrassCellsByDistance(initialCells, TERRAIN_CONFIG.spawnX, TERRAIN_CONFIG.spawnZ, grassRequest.hexSide);
      let sectors: GrassSector[];
      const generateWithRust = nativeSectorGenerator;
      if (generateWithRust) {
        try {
          const generated = await Promise.all(
            initialCells.map((cell) => generateWithRust(grassRequest, cell.q, cell.r)),
          );
          sectors = generated.filter((sector): sector is GrassSector => sector !== null);
        } catch (error) {
          console.warn('No se pudieron generar los sectores iniciales en Rust; se usará el worker:', error);
          nativeSectorGenerator = undefined;
          sectors = [];
        }
      } else {
        sectors = [];
      }

      if (!nativeSectorGenerator) {
        if (grassWorker) {
          try {
            sectors = await generateGrassSectorsInWorker(grassWorker, grassRequest, initialCells);
          } catch (error) {
            console.warn('No se pudieron generar los sectores iniciales en el worker:', error);
            grassWorker.terminate();
            grassWorker = null;
            sectors = generateGrassSectorsForCells(grassRequest, initialCells);
          }
        } else {
          sectors = generateGrassSectorsForCells(grassRequest, initialCells);
        }
      }

      grassStreamer = new GrassSectorStreamer(
        scene,
        u,
        grassRequest,
        dirtMask,
        sectors,
        grassWorker,
        visibility,
        nativeSectorGenerator,
      );
    }

    // ── Create noise textures from baked data ────────────────────────────────
    const dirtTexture = createNoiseTexture(dirtMask);
    const patchTexture = createNoiseTexture(patchMask);
    u.uDirtMask.value = dirtTexture;
    u.uPatchMask.value = patchTexture;

    const grassMeshes = grassStreamer?.meshes ?? new Map<string, THREE.InstancedMesh>();

    const halfMap = TERRAIN_CONFIG.size / 2 - characterRadius;
    const motionTuning: MotionTuning = {
      walkSpeed: TERRAIN_SCALE.walkSpeedMeters * worldUnitsPerMeter,
      gravity: TERRAIN_SCALE.gravityMeters * worldUnitsPerMeter,
      jumpSpeed: TERRAIN_SCALE.jumpSpeedMeters * worldUnitsPerMeter,
      groundY: characterHeight / 2,
      minX: -halfMap,
      maxX: halfMap,
      minZ: -halfMap,
      maxZ: halfMap,
      groundHeightAt: terrainHeightAt,
    };
    const playerController = new TerrainPlayerController({
      canvas,
      camera,
      characterHeight,
      motionTuning,
      spawnX: TERRAIN_CONFIG.spawnX,
      spawnZ: TERRAIN_CONFIG.spawnZ,
    });

    const updateWind = (time: number) => {
      u.uTime.value = time;
    };

    const startTime = performance.now();
    let previousTime = startTime;
    let animationFrame = 0;
    let touchingWater = false;
    let waterStepDistance = 0;
    let lastWaterPosition: { x: number; z: number } | null = null;
    let lastWaterSplashTime = Number.NEGATIVE_INFINITY;
    let lastShadowX = playerController.currentMotion.x;
    let lastShadowY = playerController.currentMotion.y;
    let lastShadowZ = playerController.currentMotion.z;
    const debug = new URLSearchParams(window.location.search).has('debug');
    let debugFrames = 0;
    let debugElapsedMs = 0;
    let debugPreviousTime = startTime;
    let debugState: DebugWindow['__ocean'];

    if (debug) {
      debugState = { u, ground, grassMeshes, renderer };
      (window as DebugWindow).__ocean = debugState;
    }

    const onWebGLContextLost = (event: Event) => {
      event.preventDefault();
      console.warn('Se perdió el contexto WebGL; se recargará al restaurarlo.');
    };
    const onWebGLContextRestored = () => window.location.reload();

    const animate = (time: number) => {
      animationFrame = window.requestAnimationFrame(animate);
      const dt = Math.min(Math.max((time - previousTime) / 1000, 0), 0.05);
      previousTime = time;

      playerController.update(dt);
      const motion = playerController.currentMotion;
      grassStreamer?.update(motion.x, motion.z, dt, camera);
      u.uCharXZ.value.set(motion.x, motion.z);
      const waterTime = (time - startTime) / 1000;
      const footHeight = motion.y - characterHeight / 2;
      const inWater = terrainHeightAt(motion.x, motion.z) < 0 && footHeight <= 0.8;
      if (inWater) {
        if (touchingWater && lastWaterPosition) {
          waterStepDistance += Math.hypot(motion.x - lastWaterPosition.x, motion.z - lastWaterPosition.z);
        }
        if (!touchingWater || (waterStepDistance >= 28 && waterTime - lastWaterSplashTime >= 0.35)) {
          water.splash(motion.x, motion.z, waterTime, touchingWater ? 0.75 : 1.25);
          waterStepDistance = 0;
          lastWaterSplashTime = waterTime;
        }
        lastWaterPosition = { x: motion.x, z: motion.z };
      } else {
        waterStepDistance = 0;
        lastWaterPosition = null;
      }
      touchingWater = inWater;
      water.setPlayerContact(motion.x, motion.z, inWater);

      if (motion.x !== lastShadowX || motion.y !== lastShadowY || motion.z !== lastShadowZ) {
        renderer.shadowMap.needsUpdate = true;
        lastShadowX = motion.x;
        lastShadowY = motion.y;
        lastShadowZ = motion.z;
      }

      updateWind((time - startTime) / 1000);
      water.update(waterTime);
      sky.position.copy(camera.position);
      renderer.render(scene, camera);
      if (debug) {
        debugElapsedMs += time - debugPreviousTime;
        debugPreviousTime = time;
        debugFrames += 1;
        if (debugFrames === 60) {
          const { calls, triangles } = renderer.info.render;
          console.info(`frame ${(debugElapsedMs / debugFrames).toFixed(2)} ms · calls ${calls} · tris ${triangles}`);
          debugFrames = 0;
          debugElapsedMs = 0;
        }
      }
    };
    canvas.addEventListener('webglcontextlost', onWebGLContextLost);
    canvas.addEventListener('webglcontextrestored', onWebGLContextRestored);
    animationFrame = window.requestAnimationFrame(animate);

    return () => {
      window.cancelAnimationFrame(animationFrame);
      canvas.removeEventListener('webglcontextlost', onWebGLContextLost);
      canvas.removeEventListener('webglcontextrestored', onWebGLContextRestored);
      playerController.dispose();
      grassStreamer?.dispose();
      terrainScene.dispose();
      dirtTexture.dispose();
      patchTexture.dispose();
      if (debug && (window as DebugWindow).__ocean === debugState) delete (window as DebugWindow).__ocean;
    };
  }
}

function createNoiseTexture(data: Uint8Array): THREE.DataTexture {
  const size = 256;
  if (data.length !== size * size) {
    throw new Error('La máscara de ruido debe contener 256 × 256 texeles R8.');
  }
  const texture = new THREE.DataTexture(data, size, size, THREE.RedFormat);
  texture.needsUpdate = true;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  return texture;
}

function createGrassRequest(worldUnitsPerMeter: number): GrassSectorRequest {
  return {
    mapSize: TERRAIN_CONFIG.size,
    spacing: grassSpacing(TERRAIN_CONFIG.size, TERRAIN_CONFIG.grassTufts),
    hexSide: TERRAIN_CONFIG.hexSideMeters * worldUnitsPerMeter,
    rings: TERRAIN_CONFIG.activeRings,
    originX: 0,
    originZ: 0,
    minWidth: TERRAIN_SCALE.grassMinWidthMeters * worldUnitsPerMeter,
    maxWidth: TERRAIN_SCALE.grassMaxWidthMeters * worldUnitsPerMeter,
    minHeight: TERRAIN_SCALE.grassMinHeightMeters * worldUnitsPerMeter,
    maxHeight: TERRAIN_SCALE.grassMaxHeightMeters * worldUnitsPerMeter,
    lagoonCenterX: LAGOON_CONFIG.centerX,
    lagoonCenterZ: LAGOON_CONFIG.centerZ,
    lagoonRadiusX: LAGOON_CONFIG.radiusX,
    lagoonRadiusZ: LAGOON_CONFIG.radiusZ,
    lagoonDepth: LAGOON_CONFIG.depth,
    minGrassGroundY: LAGOON_CONFIG.grassMinHeight,
    seed: 0x0cea71,
  };
}

function generateGrassSectorsForCells(
  request: GrassSectorRequest,
  cells: readonly GrassCell[],
): GrassSector[] {
  const sectors: GrassSector[] = [];
  for (const cell of cells) {
    const sector = generateGrassSector(request, cell.q, cell.r);
    if (sector && conformGrassSectorToTerrain(sector)) sectors.push(sector);
  }
  return sectors;
}

function generateGrassSectorsInWorker(
  worker: Worker,
  request: GrassSectorRequest,
  cells: readonly GrassCell[],
): Promise<GrassSector[]> {
  if (cells.length === 0) return Promise.resolve([]);

  return new Promise((resolve, reject) => {
    const sectors: GrassSector[] = [];
    let remaining = cells.length;
    let settled = false;
    const cleanup = () => {
      worker.removeEventListener('message', onMessage);
      worker.removeEventListener('error', onError);
    };
    const onMessage = (event: MessageEvent<GrassSectorWorkerResult>) => {
      const result = event.data;
      if (result.error) {
        settled = true;
        cleanup();
        reject(new Error(result.error));
        return;
      }
      if (result.matrices) {
        sectors.push({ q: result.q, r: result.r, matrices: new Float32Array(result.matrices) });
      }
      remaining -= 1;
      if (remaining === 0 && !settled) {
        settled = true;
        cleanup();
        resolve(sectors);
      }
    };
    const onError = (event: ErrorEvent) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error(event.message || 'Falló el worker al crear los sectores iniciales.'));
    };

    worker.addEventListener('message', onMessage);
    worker.addEventListener('error', onError);
    try {
      for (const cell of cells) worker.postMessage({ request, q: cell.q, r: cell.r });
    } catch (error) {
      settled = true;
      cleanup();
      reject(error);
    }
  });
}
