import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import {
  TERRAIN_CONFIG,
  TERRAIN_SCALE,
  generateGrassSectors,
  grassSpacing,
  hexCenter,
  parseGrassSectorBuffer,
  type GrassSector,
  type GrassSectorRequest,
  type TerrainCameraMode,
  type TerrainRendererPort,
} from '@/features/terrain';
import { makeBladeGeometry, makeBladeMaterial, type BladeUniforms } from '@/adapters/three/materials/bladeMaterial';
import { makeGroundMaterial, type GroundUniforms } from '@/adapters/three/materials/groundMaterial';
import { generateGrassSectors as fetchGrassSectors, generateTerrain } from '@/adapters/tauri/terrain-client';

export class ThreeTerrainRenderer implements TerrainRendererPort {
  private cameraMode: TerrainCameraMode = 'third-person';
  private applyCameraMode: ((mode: TerrainCameraMode) => void) | null = null;

  setCameraMode(mode: TerrainCameraMode): void {
    this.cameraMode = mode;
    this.applyCameraMode?.(mode);
  }

  async mount(canvas: HTMLCanvasElement): Promise<() => void> {
    const renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const scene = new THREE.Scene();
    const fogColor = new THREE.Color('#c6ded2');
    scene.background = fogColor;
    scene.fog = new THREE.Fog(fogColor, 170, 560);

    const ambient = new THREE.AmbientLight('#f5f8ff', 0.32);
    scene.add(ambient);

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
      uPatchStrength: { value: 0.0 },
      uPatchScale: { value: 0.15 },
      uPatchBias: { value: 1.6 },

      uShadowStrength: { value: 0.45 },
      uShadowSamples: { value: 4 },
      uShadowSampleY: { value: 0.4 },
      uShadowRadius: { value: 0.3 },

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
    scene.add(ground);

    // ── Load ground masks and the active grass sectors ──────────────────────
    const grassRequest = createGrassRequest(worldUnitsPerMeter);
    let dirtMask: number[];
    let patchMask: number[];
    try {
      const terrainData = await generateTerrain({
        size: TERRAIN_CONFIG.size,
        grassCount: TERRAIN_CONFIG.grassTufts,
        grassMinWidth: grassRequest.minWidth,
        grassMaxWidth: grassRequest.maxWidth,
        grassMinHeight: grassRequest.minHeight,
        grassMaxHeight: grassRequest.maxHeight,
        seed: grassRequest.seed,
      });
      dirtMask = terrainData.dirt_mask;
      patchMask = terrainData.patch_mask;
    } catch (error) {
      console.warn('Tauri not available, using fallback masks:', error);
      const flat = new Array<number>(256 * 256 * 4).fill(128);
      dirtMask = flat;
      patchMask = flat.slice();
    }

    let sectors: GrassSector[];
    try {
      sectors = parseGrassSectorBuffer(await fetchGrassSectors(grassRequest));
    } catch (error) {
      console.warn('Sectores de pasto no disponibles, usando el generador local:', error);
      sectors = generateGrassSectors(grassRequest);
    }

    // ── Create noise textures from baked data ────────────────────────────────
    const dirtTexture = createNoiseTexture(dirtMask);
    const patchTexture = createNoiseTexture(patchMask);
    u.uDirtMask.value = dirtTexture;
    u.uPatchMask.value = patchTexture;

    // ── One instanced mesh per active hex, sharing blade geometry ───────────
    const bladeGeo = makeBladeGeometry(3);
    const bladeMat = makeBladeMaterial(u);
    const grassMeshes = createGrassMeshes(
      scene,
      bladeGeo,
      bladeMat,
      sectors,
      grassRequest.hexSide,
      grassRequest.maxHeight,
    );

    const character = new THREE.Mesh(
      new THREE.CapsuleGeometry(characterRadius, characterHeight - characterRadius * 2, 5, 10),
      new THREE.MeshLambertMaterial({ color: '#e7a34a' }),
    );
    character.position.set(0, characterHeight / 2, 0);
    character.castShadow = true;
    character.receiveShadow = true;
    scene.add(character);

    let activeCameraMode: TerrainCameraMode = this.cameraMode;
    const applyCameraMode = (mode: TerrainCameraMode) => {
      activeCameraMode = mode;

      if (mode === 'first-person') {
        const eyeHeight = characterHeight * 0.86;
        character.visible = false;
        controls.enabled = false;
        camera.position.set(character.position.x, eyeHeight, character.position.z);
        camera.lookAt(character.position.x, eyeHeight, character.position.z - 20);
        return;
      }

      character.visible = true;
      controls.enabled = true;
      controls.target.set(character.position.x, characterHeight * 0.48, character.position.z);
      camera.position.set(
        character.position.x,
        thirdPersonCameraHeight,
        character.position.z + thirdPersonCameraDistance,
      );
      controls.update();
    };
    this.applyCameraMode = applyCameraMode;
    applyCameraMode(this.cameraMode);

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
    let animationFrame = 0;
    const animate = (time: number) => {
      animationFrame = window.requestAnimationFrame(animate);
      if (activeCameraMode === 'third-person') controls.update();

      const t = (time - startTime) / 1000;
      updateWind(t);

      renderer.render(scene, camera);
    };
    animationFrame = window.requestAnimationFrame(animate);

    return () => {
      window.cancelAnimationFrame(animationFrame);
      resizeObserver.disconnect();
      controls.dispose();
      ground.geometry.dispose();
      ground.material.dispose();
      for (const grassMesh of grassMeshes) grassMesh.dispose();
      bladeGeo.dispose();
      bladeMat.dispose();
      character.geometry.dispose();
      character.material.dispose();
      dirtTexture.dispose();
      patchTexture.dispose();
      renderer.dispose();
      if (this.applyCameraMode === applyCameraMode) this.applyCameraMode = null;
    };
  }
}

function createGroundGeometry(): THREE.BufferGeometry {
  const { size, groundSegments } = TERRAIN_CONFIG;
  const geometry = new THREE.PlaneGeometry(size, size, groundSegments, groundSegments);
  geometry.rotateX(-Math.PI / 2);
  geometry.computeVertexNormals();
  return geometry;
}

function createNoiseTexture(data: number[]): THREE.DataTexture {
  const size = 256;
  const rgba = new Uint8Array(data.length);
  for (let i = 0; i < data.length; i++) {
    rgba[i] = data[i];
  }
  const texture = new THREE.DataTexture(rgba, size, size, THREE.RGBAFormat);
  texture.needsUpdate = true;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.minFilter = THREE.LinearFilter;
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

function createGrassMeshes(
  scene: THREE.Scene,
  bladeGeo: THREE.BufferGeometry,
  bladeMat: THREE.Material,
  sectors: GrassSector[],
  hexSide: number,
  maxHeight: number,
): THREE.InstancedMesh[] {
  const meshes: THREE.InstancedMesh[] = [];
  let total = 0;

  for (const sector of sectors) {
    const count = sector.matrices.length / 16;
    if (count === 0) continue;

    const mesh = new THREE.InstancedMesh(bladeGeo, bladeMat, count);
    const destination = mesh.instanceMatrix.array;
    if (!(destination instanceof Float32Array) || destination.length !== sector.matrices.length) {
      throw new Error('No se pudo reservar el buffer de instancias del pasto.');
    }
    destination.set(sector.matrices);
    mesh.instanceMatrix.needsUpdate = true;
    mesh.castShadow = false;
    mesh.receiveShadow = true;

    // The shared blade geometry sits at the origin. Without a sphere on the
    // mesh, frustum culling hides a sector as soon as the camera leaves (0, 0).
    const center = hexCenter(sector.q, sector.r, hexSide);
    mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(center.x, 0, center.z), hexSide + maxHeight);
    scene.add(mesh);
    meshes.push(mesh);
    total += count;
  }

  console.info(`Pasto activo: ${meshes.length} sectores, ${total} instancias`);
  return meshes;
}
