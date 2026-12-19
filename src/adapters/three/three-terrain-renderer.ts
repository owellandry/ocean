import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import {
  TERRAIN_CONFIG,
  TERRAIN_SCALE,
  GRASS_LOD,
  activeGrassCells,
  cellSeed,
  cameraPlanarBasis,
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
  shuffleGrassMatrices,
  stepCharacter,
  wishFromAxes,
  type CharacterMotion,
  type GrassCell,
  type GrassSector,
  type GrassSectorRequest,
  type MotionTuning,
  type TerrainCameraMode,
  type TerrainRendererPort,
} from '@/features/terrain';
import { makeBladeGeometry, makeBladeMaterial, type BladeUniforms } from '@/adapters/three/materials/bladeMaterial';
import { makeGroundMaterial, type GroundUniforms } from '@/adapters/three/materials/groundMaterial';
import { makeSkyDome } from '@/adapters/three/sky';
import { generateGrassSectors as fetchGrassSectors, generateTerrain } from '@/adapters/tauri/terrain-client';

import GrassSectorWorker from '@/adapters/workers/grass.worker.ts?worker';

interface GrassSectorEntry {
  geometries: THREE.BufferGeometry[];
  total: number;
  tier: number;
  revealProgress: number;
}

const GRASS_SECTOR_REVEAL_SECONDS = 0.55;

interface GrassSectorWorkerResult {
  q: number;
  r: number;
  matrices: ArrayBuffer | null;
  error?: string;
}

interface DebugWindow extends Window {
  __ocean?: {
    u: BladeUniforms & GroundUniforms;
    ground: THREE.Mesh;
    grassMeshes: Map<string, THREE.InstancedMesh>;
    renderer: THREE.WebGLRenderer;
  };
}

export class ThreeTerrainRenderer implements TerrainRendererPort {
  private cameraMode: TerrainCameraMode = 'third-person';
  private applyCameraMode: ((mode: TerrainCameraMode) => void) | null = null;
  private paused = false;
  private applyPaused: ((paused: boolean) => void) | null = null;

  setCameraMode(mode: TerrainCameraMode): void {
    this.cameraMode = mode;
    this.applyCameraMode?.(mode);
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
    this.applyPaused?.(paused);
  }

  async mount(canvas: HTMLCanvasElement): Promise<() => void> {
    const renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    const toneMode = new URLSearchParams(window.location.search).get('tone');
    renderer.toneMapping = toneMode === 'neutral'
      ? THREE.NeutralToneMapping
      : toneMode === 'agx'
        ? THREE.AgXToneMapping
        : THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.needsUpdate = true;

    const scene = new THREE.Scene();
    const fogColor = new THREE.Color('#c6ded2');
    scene.background = fogColor;
    scene.fog = new THREE.Fog(fogColor, 130, 420);

    const hemisphere = new THREE.HemisphereLight('#dff1ff', '#7c8f4a', 0.5);
    scene.add(hemisphere);
    const sky = makeSkyDome(fogColor, new THREE.Color('#89b5c6'));
    scene.add(sky);

    const sunlight = new THREE.DirectionalLight('#fff3d6', 3.0);
    sunlight.position.set(-90, 150, 70);
    sunlight.castShadow = true;
    sunlight.shadow.mapSize.width = 2048;
    sunlight.shadow.mapSize.height = 2048;
    sunlight.shadow.camera.near = 0.5;
    sunlight.shadow.camera.far = 500;
    sunlight.shadow.camera.left = -250;
    sunlight.shadow.camera.right = 250;
    sunlight.shadow.camera.top = 250;
    sunlight.shadow.camera.bottom = -250;
    sunlight.shadow.bias = -0.0005;
    scene.add(sunlight);
    scene.add(sunlight.target);

    const worldUnitsPerMeter = TERRAIN_SCALE.worldUnitsPerMeter;
    const characterHeight = TERRAIN_SCALE.characterHeightMeters * worldUnitsPerMeter;
    const characterRadius = TERRAIN_SCALE.characterRadiusMeters * worldUnitsPerMeter;
    const thirdPersonCameraHeight = characterHeight * 1.4;
    const thirdPersonCameraDistance = characterHeight * 2.8;
    const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 900);
    camera.position.set(0, thirdPersonCameraHeight, thirdPersonCameraDistance);

    const controls = new OrbitControls(camera, canvas);
    controls.target.set(0, characterHeight * 0.48, 0);
    controls.enableDamping = true;
    controls.dampingFactor = 0.06;
    controls.minDistance = characterHeight * 0.75;
    controls.maxDistance = 430;
    controls.maxPolarAngle = Math.PI * 0.49;
    controls.enablePan = false;
    controls.update();

    // ── Shared uniforms (blades + ground read from the same bag) ─────────────
    const u: BladeUniforms & GroundUniforms = {
      uTime: { value: 0 },

      uWindStrength: { value: 0.1 },
      uWindSpeed: { value: 1.3 },
      uWindFreq: { value: 0.4 },
      uWindTurb: { value: 0.3 },
      uWindLean: { value: 0.5 },
      uWindDir: { value: new THREE.Vector2(1, 0) },

      uGrassBottom: { value: new THREE.Color('#4f7c13') },
      uGrassTop: { value: new THREE.Color('#79a01c') },
      uBrightness: { value: 0.8 },
      uGradStart: { value: 0.15 },
      uGradEnd: { value: 1.0 },
      uGradPower: { value: 1.6 },

      uPatchLush: { value: new THREE.Color('#6f9a2a') },
      uPatchDry: { value: new THREE.Color('#b8a94e') },
      uPatchStrength: { value: 0.35 },
      uPatchScale: { value: 0.15 },
      uPatchBias: { value: 1.6 },

      uShadowStrength: { value: 0.45 },
      uShadowSamples: { value: 4 },
      uShadowSampleY: { value: 0.4 },
      uShadowRadius: { value: 0.3 },
      uCharXZ: { value: new THREE.Vector2(0, 0) },
      uShadowReach: { value: 30 },

      uDirtColor: { value: new THREE.Color('#ac956c') },
      uDirtScale: { value: 0.4 },
      uDirtCoverage: { value: 0.08 },
      uDirtSoftness: { value: 0.06 },
      uDirtWarp: { value: 0.2 },
      uDirtCut: { value: 1.0 },

      uSunDir: { value: new THREE.Vector3(0, 1, 0) },
      uSunColor: { value: new THREE.Color(1, 1, 1) },
      uTransColor: { value: new THREE.Color('#c1e54d') },
      uTransStrength: { value: 1.6 },
      uTransPower: { value: 3.0 },
      uTransTip: { value: 0.6 },
      uTransShadow: { value: 1.0 },

      uWindFixLocal: { value: 1 },

      uRockFlatten: { value: 0.85 },
      uRockBend: { value: 0.25 },
      uRockRadiusMul: { value: 1.0 },
      uRockFalloff: { value: 0.35 },
      uRocks: { value: Array.from({ length: 24 }, () => new THREE.Vector4()) },
      uRockCount: { value: 0 },

      uTintFloor: { value: 1 },
      uFlatFloorNormal: { value: 1 },
      uGndVarColor: { value: new THREE.Color('#c4a77d') },
      uGndVarScale: { value: 1.24 },
      uGndVarStrength: { value: 0.9 },
      uGndGrainScale: { value: 6.7 },
      uGndGrainStrength: { value: 0.95 },
      uGndReliefScale: { value: 0.5 },
      uGndReliefStrength: { value: 0.0 },

      // Pre-baked noise textures from Rust.
      uDirtMask: { value: null },
      uPatchMask: { value: null },
    };

    const sunPosition = sunlight.getWorldPosition(new THREE.Vector3());
    const sunTargetPosition = sunlight.target.getWorldPosition(new THREE.Vector3());
    u.uSunDir.value.subVectors(sunPosition, sunTargetPosition).normalize();
    u.uSunColor.value.copy(sunlight.color).multiplyScalar(sunlight.intensity);

    // ── Ground ───────────────────────────────────────────────────────────────
    const groundGeo = createGroundGeometry();
    const groundMat = makeGroundMaterial(u, new THREE.Color('#4f7c13'));
    const ground = new THREE.Mesh(groundGeo, groundMat);
    ground.receiveShadow = true;
    ground.renderOrder = 1;
    scene.add(ground);

    // ── Load ground masks and the active grass sectors ──────────────────────
    const grassRequest = createGrassRequest(worldUnitsPerMeter);
    let grassWorker: Worker | null = null;
    try {
      grassWorker = new GrassSectorWorker();
    } catch (error) {
      console.warn('Web Worker de pasto no disponible; se usará el generador local:', error);
    }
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

    let sectors: GrassSector[];
    try {
      sectors = parseGrassSectorBuffer(await fetchGrassSectors(grassRequest));
    } catch (error) {
      console.warn('Sectores de pasto no disponibles, usando el generador local:', error);
      if (grassWorker) {
        try {
          const cells = activeGrassCells(0, 0, grassRequest.hexSide, grassRequest.rings, grassRequest.mapSize);
          sectors = await generateGrassSectorsInWorker(grassWorker, grassRequest, cells);
        } catch (workerError) {
          console.warn('No se pudieron generar los sectores iniciales en el worker:', workerError);
          grassWorker.terminate();
          grassWorker = null;
          sectors = generateGrassSectors(grassRequest);
        }
      } else {
        sectors = generateGrassSectors(grassRequest);
      }
    }

    // ── Create noise textures from baked data ────────────────────────────────
    const dirtTexture = createNoiseTexture(dirtMask);
    const patchTexture = createNoiseTexture(patchMask);
    u.uDirtMask.value = dirtTexture;
    u.uPatchMask.value = patchTexture;

    // ── One instanced mesh per active hex, with geometry/material LODs ───────
    const bladeMaterials = GRASS_LOD.map((tier) => makeBladeMaterial(u, tier.widthMul));
    const grassMeshes = new Map<string, THREE.InstancedMesh>();
    const grassEntries = new Map<string, GrassSectorEntry>();
    const readySectors: GrassSector[] = [...sectors];
    let grassAnchor = grassCellAt(0, 0, grassRequest.hexSide);
    const initialWanted = activeGrassCells(0, 0, grassRequest.hexSide, grassRequest.rings, grassRequest.mapSize);
    const wantedSectorKeys = new Set(initialWanted.map(grassSectorKey));
    const pendingLoads: GrassCell[] = [];
    const pendingKeys = new Set<string>();
    const inFlightKeys = new Set<string>();

    const mountGrass = (sector: GrassSector) => {
      const key = grassSectorKey(sector);
      if (!wantedSectorKeys.has(key) || grassMeshes.has(key)) return;
      const sectorSeed = cellSeed(sector.q, sector.r, grassRequest.seed);
      shuffleGrassMatrices(sector.matrices, sectorSeed);
      const entry = createGrassMesh(
        sector,
        dirtMask,
        grassRequest.hexSide,
        grassRequest.maxHeight,
        grassAnchor,
        bladeMaterials,
        sectorSeed,
      );
      if (!entry) return;
      scene.add(entry.mesh);
      grassMeshes.set(key, entry.mesh);
      grassEntries.set(key, entry.state);
    };
    console.info(`Sectores iniciales listos para carga progresiva: ${readySectors.length}`);

    const updateGrassLod = () => {
      for (const [key, mesh] of grassMeshes) {
        const [q, r] = key.split(',').map(Number);
        const state = grassEntries.get(key);
        if (!state) continue;
        const ring = ringDistance({ q: q ?? 0, r: r ?? 0 }, grassAnchor);
        const tier = lodTierWithHysteresis(state.tier, ring);
        if (tier === state.tier) continue;
        state.tier = tier;
        mesh.geometry = state.geometries[tier]!;
        mesh.material = bladeMaterials[tier]!;
        mesh.count = Math.ceil(state.total * GRASS_LOD[tier]!.density * state.revealProgress);
      }
    };

    const updateGrassReveals = (dt: number) => {
      for (const [key, state] of grassEntries) {
        if (state.revealProgress >= 1) continue;
        state.revealProgress = Math.min(1, state.revealProgress + dt / GRASS_SECTOR_REVEAL_SECONDS);
        const mesh = grassMeshes.get(key);
        if (mesh) {
          mesh.count = Math.ceil(state.total * GRASS_LOD[state.tier]!.density * state.revealProgress);
        }
      }
    };

    const queueSector = (cell: GrassCell) => {
      const key = grassSectorKey(cell);
      if (pendingKeys.has(key) || inFlightKeys.has(key) || grassMeshes.has(key)) return;
      pendingLoads.push(cell);
      pendingKeys.add(key);
    };

    const onWorkerMessage = (event: MessageEvent<GrassSectorWorkerResult>) => {
      const result = event.data;
      const key = grassSectorKey(result);
      inFlightKeys.delete(key);
      if (result.error) {
        console.warn(`No se pudo generar el sector ${key}:`, result.error);
        grassWorker?.terminate();
        grassWorker = null;
        const failed = [...inFlightKeys];
        inFlightKeys.clear();
        for (const pending of failed) {
          if (!wantedSectorKeys.has(pending)) continue;
          const [q, r] = pending.split(',').map(Number);
          queueSector({ q: q ?? 0, r: r ?? 0 });
        }
        if (wantedSectorKeys.has(key)) queueSector({ q: result.q, r: result.r });
        return;
      }
      if (!result.matrices || !wantedSectorKeys.has(key)) return;
      readySectors.push({ q: result.q, r: result.r, matrices: new Float32Array(result.matrices) });
    };

    if (grassWorker) {
      grassWorker.addEventListener('message', onWorkerMessage);
      grassWorker.addEventListener('error', () => {
        console.warn('Falló el Web Worker de pasto; se usará la generación local.');
        grassWorker?.terminate();
        grassWorker = null;
        const failed = [...inFlightKeys];
        inFlightKeys.clear();
        for (const key of failed) {
          if (!wantedSectorKeys.has(key)) continue;
          const [q, r] = key.split(',').map(Number);
          queueSector({ q: q ?? 0, r: r ?? 0 });
        }
      });
    }

    const processGrassStreaming = () => {
      const ready = readySectors.shift();
      if (ready) {
        mountGrass(ready);
        return;
      }

      while (pendingLoads.length > 0) {
        const next = pendingLoads.shift();
        if (!next) break;
        const key = grassSectorKey(next);
        pendingKeys.delete(key);
        if (!wantedSectorKeys.has(key) || grassMeshes.has(key) || inFlightKeys.has(key)) continue;

        if (grassWorker) {
          inFlightKeys.add(key);
          grassWorker.postMessage({ request: grassRequest, q: next.q, r: next.r });
        } else {
          const sector = generateGrassSector(grassRequest, next.q, next.r);
          if (sector && wantedSectorKeys.has(key)) mountGrass(sector);
        }
        break;
      }
    };

    const syncGrass = (x: number, z: number) => {
      const cell = grassCellAt(x, z, grassRequest.hexSide);
      if (cell.q === grassAnchor.q && cell.r === grassAnchor.r) return;
      grassAnchor = cell;

      const wanted = activeGrassCells(x, z, grassRequest.hexSide, grassRequest.rings, grassRequest.mapSize);
      wantedSectorKeys.clear();
      for (const sector of wanted) wantedSectorKeys.add(grassSectorKey(sector));

      const loaded: GrassCell[] = [
        ...grassMeshes.keys(),
        ...pendingKeys,
        ...inFlightKeys,
        ...readySectors.map(grassSectorKey),
      ].map((key) => {
        const [q, r] = key.split(',').map(Number);
        return { q: q ?? 0, r: r ?? 0 };
      });
      const plan = planGrassStreaming(loaded, wanted);
      for (const drop of plan.drop) {
        const key = grassSectorKey(drop);
        const mesh = grassMeshes.get(key);
        if (mesh) {
          scene.remove(mesh);
          mesh.dispose();
          grassMeshes.delete(key);
          const entry = grassEntries.get(key);
          entry?.geometries.forEach((geometry) => geometry.dispose());
          grassEntries.delete(key);
        }
      }
      for (let index = readySectors.length - 1; index >= 0; index -= 1) {
        const ready = readySectors[index];
        if (ready && !wantedSectorKeys.has(grassSectorKey(ready))) readySectors.splice(index, 1);
      }
      for (let index = pendingLoads.length - 1; index >= 0; index -= 1) {
        const queued = pendingLoads[index];
        if (!queued || wantedSectorKeys.has(grassSectorKey(queued))) continue;
        pendingKeys.delete(grassSectorKey(queued));
        pendingLoads.splice(index, 1);
      }
      for (const enter of plan.load) queueSector(enter);
      updateGrassLod();
      console.info(`Pasto activo: ${grassMeshes.size} sectores`);
    };

    const character = new THREE.Mesh(
      new THREE.CapsuleGeometry(characterRadius, characterHeight - characterRadius * 2, 5, 10),
      new THREE.MeshLambertMaterial({ color: '#e7a34a' }),
    );
    character.position.set(0, characterHeight / 2, 0);
    character.castShadow = true;
    character.receiveShadow = true;
    const nose = new THREE.Mesh(
      new THREE.SphereGeometry(characterRadius * 0.28, 10, 8),
      new THREE.MeshLambertMaterial({ color: '#c46a2a' }),
    );
    // Local −Z is the front. The sphere sits on the face so the heading is visible.
    nose.position.set(0, characterHeight * 0.16, -(characterRadius + 0.8));
    nose.castShadow = true;
    character.add(nose);
    scene.add(character);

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
    };
    let motion: CharacterMotion = {
      x: 0,
      y: characterHeight / 2,
      z: 0,
      velocityY: 0,
      grounded: true,
      yaw: 0,
    };
    const heldKeys = new Set<string>();
    let jumpQueued = false;
    let isPaused = this.paused;
    let firstPersonYaw = motion.yaw;
    let firstPersonPitch = 0;
    const cameraForward = new THREE.Vector3();
    const characterFacing = new THREE.Vector3();
    const focus = new THREE.Vector3();

    const feetY = () => character.position.y - characterHeight / 2;

    const readFacing = () => {
      character.updateMatrixWorld(true);
      characterFacing.set(0, 0, -1).applyQuaternion(character.quaternion);
      characterFacing.y = 0;
      if (characterFacing.lengthSq() < 1e-8) characterFacing.set(0, 0, -1);
      else characterFacing.normalize();
      return characterFacing;
    };

    let activeCameraMode: TerrainCameraMode = this.cameraMode;
    const applyCameraMode = (mode: TerrainCameraMode) => {
      activeCameraMode = mode;
      const facing = readFacing();
      renderer.shadowMap.needsUpdate = true;

      if (mode === 'first-person') {
        if (document.pointerLockElement === canvas) document.exitPointerLock();
        character.visible = false;
        controls.enabled = false;
        firstPersonYaw = motion.yaw;
        firstPersonPitch = 0;
        camera.position.set(character.position.x, feetY() + characterHeight * 0.86, character.position.z);
        camera.rotation.order = 'YXZ';
        camera.rotation.set(firstPersonPitch, firstPersonYaw, 0, 'YXZ');
        return;
      }

      if (document.pointerLockElement === canvas) document.exitPointerLock();
      character.visible = true;
      controls.enabled = !isPaused;
      focus.set(character.position.x, feetY() + characterHeight * 0.48, character.position.z);
      controls.target.copy(focus);
      camera.position.set(
        focus.x - facing.x * thirdPersonCameraDistance,
        feetY() + thirdPersonCameraHeight,
        focus.z - facing.z * thirdPersonCameraDistance,
      );
      controls.update();
    };
    this.applyCameraMode = applyCameraMode;
    applyCameraMode(this.cameraMode);

    const applyPaused = (paused: boolean) => {
      isPaused = paused;
      heldKeys.clear();
      jumpQueued = false;
      controls.enabled = !paused && activeCameraMode === 'third-person';
      if (paused && document.pointerLockElement === canvas) document.exitPointerLock();
    };
    this.applyPaused = applyPaused;
    applyPaused(this.paused);

    const updateWind = (time: number) => {
      u.uTime.value = time;
    };

    const resize = () => {
      const width = canvas.clientWidth || window.innerWidth;
      const height = canvas.clientHeight || window.innerHeight;
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    };
    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(canvas);
    resize();

    const startTime = performance.now();
    let previousTime = startTime;
    let animationFrame = 0;
    let lastShadowX = motion.x;
    let lastShadowY = motion.y;
    let lastShadowZ = motion.z;
    const debug = new URLSearchParams(window.location.search).has('debug');
    let debugFrames = 0;
    let debugElapsedMs = 0;
    let debugPreviousTime = startTime;
    let debugState: DebugWindow['__ocean'];

    if (debug) {
      debugState = { u, ground, grassMeshes, renderer };
      (window as DebugWindow).__ocean = debugState;
    }

    const isTyping = (event: KeyboardEvent) => {
      const target = event.target;
      return (
        target instanceof HTMLElement &&
        (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))
      );
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (isPaused || isTyping(event)) return;
      if (event.code === 'Space') {
        event.preventDefault();
        jumpQueued = true;
        return;
      }
      if (!MOVE_CODES.has(event.code)) return;
      event.preventDefault();
      heldKeys.add(event.code);
    };

    const onKeyUp = (event: KeyboardEvent) => {
      heldKeys.delete(event.code);
    };

    const onBlur = () => {
      heldKeys.clear();
      jumpQueued = false;
      if (document.pointerLockElement === canvas) document.exitPointerLock();
    };

    const onCanvasClick = () => {
      if (activeCameraMode !== 'first-person' || isPaused || document.pointerLockElement === canvas) return;
      try {
        const result = canvas.requestPointerLock();
        if (result instanceof Promise) void result.catch(() => undefined);
      } catch {
        // Pointer lock is optional; the first-person camera still follows its current heading.
      }
    };

    const onMouseMove = (event: MouseEvent) => {
      if (activeCameraMode !== 'first-person' || isPaused || document.pointerLockElement !== canvas) return;
      firstPersonYaw -= event.movementX * 0.002;
      firstPersonPitch = THREE.MathUtils.clamp(firstPersonPitch - event.movementY * 0.002, -1.45, 1.45);
    };

    const onWebGLContextLost = (event: Event) => {
      event.preventDefault();
      console.warn('Se perdió el contexto WebGL; se recargará al restaurarlo.');
    };
    const onWebGLContextRestored = () => window.location.reload();

    const animate = (time: number) => {
      animationFrame = window.requestAnimationFrame(animate);
      const dt = Math.min(Math.max((time - previousTime) / 1000, 0), 0.05);
      previousTime = time;

      camera.getWorldDirection(cameraForward);
      const basis = cameraPlanarBasis(cameraForward.x, cameraForward.y, cameraForward.z);
      if (!isPaused) {
        const wish = wishFromAxes(
          basis,
          axis(heldKeys, 'KeyW', 'ArrowUp', 'KeyS', 'ArrowDown'),
          axis(heldKeys, 'KeyD', 'ArrowRight', 'KeyA', 'ArrowLeft'),
        );
        motion = stepCharacter(motion, { wishX: wish.x, wishZ: wish.z, jump: jumpQueued, dt }, motionTuning);
      }
      jumpQueued = false;
      character.position.set(motion.x, motion.y, motion.z);
      character.rotation.y = motion.yaw;
      syncGrass(motion.x, motion.z);
      processGrassStreaming();
      updateGrassReveals(dt);
      u.uCharXZ.value.set(motion.x, motion.z);

      if (motion.x !== lastShadowX || motion.y !== lastShadowY || motion.z !== lastShadowZ) {
        renderer.shadowMap.needsUpdate = true;
        lastShadowX = motion.x;
        lastShadowY = motion.y;
        lastShadowZ = motion.z;
      }

      if (activeCameraMode === 'first-person') {
        camera.position.set(character.position.x, feetY() + characterHeight * 0.86, character.position.z);
        camera.rotation.set(firstPersonPitch, firstPersonYaw, 0, 'YXZ');
      } else {
        const nextFocusY = feetY() + characterHeight * 0.48;
        camera.position.x += character.position.x - focus.x;
        camera.position.y += nextFocusY - focus.y;
        camera.position.z += character.position.z - focus.z;
        focus.set(character.position.x, nextFocusY, character.position.z);
        controls.target.copy(focus);
        controls.update();
      }

      updateWind((time - startTime) / 1000);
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
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    window.addEventListener('mousemove', onMouseMove);
    canvas.addEventListener('click', onCanvasClick);
    canvas.addEventListener('webglcontextlost', onWebGLContextLost);
    canvas.addEventListener('webglcontextrestored', onWebGLContextRestored);
    animationFrame = window.requestAnimationFrame(animate);

    return () => {
      window.cancelAnimationFrame(animationFrame);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('mousemove', onMouseMove);
      canvas.removeEventListener('click', onCanvasClick);
      canvas.removeEventListener('webglcontextlost', onWebGLContextLost);
      canvas.removeEventListener('webglcontextrestored', onWebGLContextRestored);
      if (document.pointerLockElement === canvas) document.exitPointerLock();
      resizeObserver.disconnect();
      controls.dispose();
      grassWorker?.terminate();
      ground.geometry.dispose();
      ground.material.dispose();
      for (const grassMesh of grassMeshes.values()) grassMesh.dispose();
      for (const entry of grassEntries.values()) entry.geometries.forEach((geometry) => geometry.dispose());
      for (const bladeMaterial of bladeMaterials) bladeMaterial.dispose();
      sky.geometry.dispose();
      sky.material.dispose();
      character.geometry.dispose();
      disposeMaterial(character.material);
      nose.geometry.dispose();
      disposeMaterial(nose.material);
      dirtTexture.dispose();
      patchTexture.dispose();
      renderer.dispose();
      if (this.applyCameraMode === applyCameraMode) this.applyCameraMode = null;
      if (this.applyPaused === applyPaused) this.applyPaused = null;
      if (debug && (window as DebugWindow).__ocean === debugState) delete (window as DebugWindow).__ocean;
    };
  }
}

const MOVE_CODES = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);

function axis(keys: ReadonlySet<string>, positive: string, positiveAlias: string, negative: string, negativeAlias: string): number {
  const forward = keys.has(positive) || keys.has(positiveAlias) ? 1 : 0;
  const back = keys.has(negative) || keys.has(negativeAlias) ? 1 : 0;
  return forward - back;
}

function disposeMaterial(material: THREE.Material | THREE.Material[]): void {
  if (Array.isArray(material)) {
    for (const entry of material) entry.dispose();
    return;
  }
  material.dispose();
}

function createGroundGeometry(): THREE.BufferGeometry {
  const { size, groundSegments } = TERRAIN_CONFIG;
  const geometry = new THREE.PlaneGeometry(size, size, groundSegments, groundSegments);
  geometry.rotateX(-Math.PI / 2);
  geometry.computeVertexNormals();
  return geometry;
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
    seed: 0x0cea71,
  };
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
  for (let index = 0; index < count; index += 1) {
    randomState = (Math.imul(randomState, 1_664_525) + 1_013_904_223) >>> 0;
    instanceData[index * 2] = sampleMaskRed(dirtMask, sector.matrices[index * 16 + 12]!, sector.matrices[index * 16 + 14]!);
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

  // The shared blade geometry sits at the origin. Without a sphere on the
  // mesh, frustum culling hides a sector as soon as the camera leaves (0, 0).
  const center = hexCenter(sector.q, sector.r, hexSide);
  mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(center.x, 0, center.z), hexSide + maxHeight);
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
