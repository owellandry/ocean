import * as THREE from 'three';
import {
  TERRAIN_CONFIG,
  TERRAIN_SCALE,
  grassPatchScoreAt,
  terrainHeightAt,
} from '@/features/terrain';
import { makeGroundMaterial, type GroundUniforms } from '@/adapters/three/materials/groundMaterial';
import { makeSkyDome } from '@/adapters/three/sky';
import { createLagoonWater, type LagoonWater } from '@/adapters/three/lagoon-water';
import type { BladeUniforms } from '@/adapters/three/materials/bladeMaterial';

export type TerrainUniforms = BladeUniforms & GroundUniforms;

export interface TerrainScene {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  sky: THREE.Mesh;
  ground: THREE.Mesh;
  water: LagoonWater;
  uniforms: TerrainUniforms;
  worldUnitsPerMeter: number;
  characterHeight: number;
  characterRadius: number;
  dispose(): void;
}

export function createTerrainScene(canvas: HTMLCanvasElement): TerrainScene {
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
  scene.fog = new THREE.Fog(fogColor, TERRAIN_CONFIG.size * 0.4, TERRAIN_CONFIG.size * 1.2);

  const hemisphere = new THREE.HemisphereLight('#dff1ff', '#7c8f4a', 0.5);
  scene.add(hemisphere);
  const sky = makeSkyDome(fogColor, new THREE.Color('#89b5c6'));
  scene.add(sky);

  const halfMap = TERRAIN_CONFIG.size / 2;
  const sunlight = new THREE.DirectionalLight('#fff3d6', 3.0);
  sunlight.position.set(
    -TERRAIN_CONFIG.size * 0.18,
    TERRAIN_CONFIG.size * 0.3,
    TERRAIN_CONFIG.size * 0.14,
  );
  sunlight.castShadow = true;
  sunlight.shadow.mapSize.width = 2048;
  sunlight.shadow.mapSize.height = 2048;
  sunlight.shadow.camera.near = 0.5;
  sunlight.shadow.camera.far = TERRAIN_CONFIG.size * 1.5;
  sunlight.shadow.camera.left = -halfMap;
  sunlight.shadow.camera.right = halfMap;
  sunlight.shadow.camera.top = halfMap;
  sunlight.shadow.camera.bottom = -halfMap;
  sunlight.shadow.bias = -0.0005;
  scene.add(sunlight);
  scene.add(sunlight.target);

  const worldUnitsPerMeter = TERRAIN_SCALE.worldUnitsPerMeter;
  const characterHeight = TERRAIN_SCALE.characterHeightMeters * worldUnitsPerMeter;
  const characterRadius = TERRAIN_SCALE.characterRadiusMeters * worldUnitsPerMeter;
  const camera = new THREE.PerspectiveCamera(42, 1, 0.1, TERRAIN_CONFIG.size * 1.35);
  camera.position.set(
    TERRAIN_CONFIG.spawnX,
    characterHeight * 0.86 + terrainHeightAt(TERRAIN_CONFIG.spawnX, TERRAIN_CONFIG.spawnZ),
    TERRAIN_CONFIG.spawnZ,
  );
  camera.rotation.order = 'YXZ';

  const uniforms: TerrainUniforms = {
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
    uTintFloor: { value: 0 },
    uFlatFloorNormal: { value: 0 },
    uGndVarColor: { value: new THREE.Color('#c4a77d') },
    uGndVarScale: { value: 1.24 },
    uGndVarStrength: { value: 0.9 },
    uGndGrainScale: { value: 6.7 },
    uGndGrainStrength: { value: 0.95 },
    uGndReliefScale: { value: 0.5 },
    uGndReliefStrength: { value: 0.0 },
    uDirtMask: { value: null },
    uPatchMask: { value: null },
  };

  const sunPosition = sunlight.getWorldPosition(new THREE.Vector3());
  const sunTargetPosition = sunlight.target.getWorldPosition(new THREE.Vector3());
  uniforms.uSunDir.value.subVectors(sunPosition, sunTargetPosition).normalize();
  uniforms.uSunColor.value.copy(sunlight.color).multiplyScalar(sunlight.intensity);

  const groundGeometry = createGroundGeometry();
  const groundMaterial = makeGroundMaterial(uniforms, new THREE.Color('#ffffff'));
  const ground = new THREE.Mesh(groundGeometry, groundMaterial);
  ground.receiveShadow = true;
  ground.renderOrder = 1;
  scene.add(ground);

  const water = createLagoonWater();
  scene.add(water.mesh);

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

  return {
    renderer,
    scene,
    camera,
    sky,
    ground,
    water,
    uniforms,
    worldUnitsPerMeter,
    characterHeight,
    characterRadius,
    dispose() {
      resizeObserver.disconnect();
      ground.geometry.dispose();
      ground.material.dispose();
      water.dispose();
      sky.geometry.dispose();
      sky.material.dispose();
      renderer.dispose();
    },
  };
}

function createGroundGeometry(): THREE.BufferGeometry {
  const { size, groundSegments } = TERRAIN_CONFIG;
  const indexedGeometry = new THREE.PlaneGeometry(size, size, groundSegments, groundSegments);
  indexedGeometry.rotateX(-Math.PI / 2);
  const indexedPositions = indexedGeometry.getAttribute('position');
  const patchScores = new Float32Array(indexedPositions.count);
  for (let index = 0; index < indexedPositions.count; index += 1) {
    const x = indexedPositions.getX(index);
    const z = indexedPositions.getZ(index);
    indexedPositions.setY(index, terrainHeightAt(x, z));
    patchScores[index] = grassPatchScoreAt(x, z);
  }
  indexedGeometry.setAttribute('grassPatchScore', new THREE.BufferAttribute(patchScores, 1));
  indexedPositions.needsUpdate = true;

  const geometry = indexedGeometry.toNonIndexed();
  indexedGeometry.dispose();
  const positions = geometry.getAttribute('position');
  const grassPatchScores = geometry.getAttribute('grassPatchScore');
  const colors = new Float32Array(positions.count * 3);
  const basin = new THREE.Color('#98815d');
  const shore = new THREE.Color('#777644');
  const bareGround = new THREE.Color('#9c8b69');
  const meadow = new THREE.Color('#527a25');
  const color = new THREE.Color();
  for (let index = 0; index < positions.count; index += 1) {
    const height = positions.getY(index);
    const patchScore = grassPatchScores.getX(index);
    if (height < 0) color.copy(basin).lerp(shore, smoothstep(-10, 0, height));
    else if (height < 10) color.copy(shore).lerp(bareGround, smoothstep(0, 10, height));
    else color.copy(bareGround).lerp(meadow, smoothstep(0.5, 0.68, patchScore));
    color.toArray(colors, index * 3);
  }
  geometry.deleteAttribute('grassPatchScore');
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  return geometry;
}

function smoothstep(edge0: number, edge1: number, value: number): number {
  const t = THREE.MathUtils.clamp((value - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}
