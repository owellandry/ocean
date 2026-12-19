import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import {
  TERRAIN_CONFIG,
  TERRAIN_SCALE,
  type TerrainCameraMode,
  type TerrainRendererPort,
} from '@/features/terrain';
import { makeBladeGeometry, makeBladeMaterial, type BladeUniforms } from '@/adapters/three/materials/bladeMaterial';
import { makeGroundMaterial, type GroundUniforms } from '@/adapters/three/materials/groundMaterial';

interface GrassField {
  mesh: THREE.InstancedMesh;
  material: THREE.MeshLambertMaterial;
  uniforms: BladeUniforms & GroundUniforms;
  updateWind(time: number): void;
}

export class ThreeTerrainRenderer implements TerrainRendererPort {
  private cameraMode: TerrainCameraMode = 'third-person';
  private applyCameraMode: ((mode: TerrainCameraMode) => void) | null = null;

  setCameraMode(mode: TerrainCameraMode): void {
    this.cameraMode = mode;
    this.applyCameraMode?.(mode);
  }

  mount(canvas: HTMLCanvasElement): () => void {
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

    const random = createRandom(0x0cea71);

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
      // Keep grass albedo spatially uniform; lighting and shadows come from the sun.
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
    };

    const sunPosition = sunlight.getWorldPosition(new THREE.Vector3());
    const sunTargetPosition = sunlight.target.getWorldPosition(new THREE.Vector3());
    u.uSunDir.value.subVectors(sunPosition, sunTargetPosition).normalize();
    u.uSunColor.value.copy(sunlight.color).multiplyScalar(sunlight.intensity);

    // ── Ground ───────────────────────────────────────────────────────────────
    const groundGeo = createGroundGeometry(random);
    const groundMat = makeGroundMaterial(u, new THREE.Color('#4f7c13'));
    const ground = new THREE.Mesh(groundGeo, groundMat);
    ground.receiveShadow = true;
    scene.add(ground);

    // ── Grass ────────────────────────────────────────────────────────────────
    const bladeGeo = makeBladeGeometry(3);
    const bladeMat = makeBladeMaterial(u);

    const { size, grassTufts } = TERRAIN_CONFIG;
    const mesh = new THREE.InstancedMesh(bladeGeo, bladeMat, grassTufts);

    const columns = Math.ceil(Math.sqrt(grassTufts));
    const spacing = size / columns;
    const halfSize = size / 2;
    const position = new THREE.Vector3();
    const rotation = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    const matrix = new THREE.Matrix4();
    const up = new THREE.Vector3(0, 1, 0);
    let instance = 0;

    for (let row = 0; row < columns && instance < grassTufts; row += 1) {
      for (let column = 0; column < columns && instance < grassTufts; column += 1) {
        const x = -halfSize + (column + 0.5 + (random() - 0.5) * 0.6) * spacing;
        const z = -halfSize + (row + 0.5 + (random() - 0.5) * 0.6) * spacing;
        position.set(x, 0, z);
        rotation.setFromAxisAngle(up, random() * Math.PI * 2);
        const width =
          (TERRAIN_SCALE.grassMinWidthMeters +
            random() * (TERRAIN_SCALE.grassMaxWidthMeters - TERRAIN_SCALE.grassMinWidthMeters)) *
          worldUnitsPerMeter;
        const length =
          (TERRAIN_SCALE.grassMinHeightMeters +
            random() *
              (TERRAIN_SCALE.grassMaxHeightMeters - TERRAIN_SCALE.grassMinHeightMeters)) *
          worldUnitsPerMeter;
        scale.set(width, length, width);
        matrix.compose(position, rotation, scale);
        mesh.setMatrixAt(instance, matrix);
        instance += 1;
      }
    }

    mesh.count = instance;
    mesh.instanceMatrix.needsUpdate = true;
    // The shared dirt mask controls where grass thins out. Avoid dense grass
    // casting onto itself; self-shadowing 400k tufts creates false dark bands.
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    scene.add(mesh);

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

    const grass: GrassField = {
      mesh,
      material: bladeMat,
      uniforms: u,
      updateWind: (time: number) => {
        u.uTime.value = time;
      },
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
      grass.updateWind(t);

      renderer.render(scene, camera);
    };
    animationFrame = window.requestAnimationFrame(animate);

    return () => {
      window.cancelAnimationFrame(animationFrame);
      resizeObserver.disconnect();
      controls.dispose();
      ground.geometry.dispose();
      ground.material.dispose();
      bladeGeo.dispose();
      bladeMat.dispose();
      mesh.geometry.dispose();
      mesh.material.dispose();
      character.geometry.dispose();
      character.material.dispose();
      renderer.dispose();
      if (this.applyCameraMode === applyCameraMode) this.applyCameraMode = null;
    };
  }
}

function createGroundGeometry(random: () => number): THREE.BufferGeometry {
  const { size, groundSegments } = TERRAIN_CONFIG;
  const indexed = new THREE.PlaneGeometry(size, size, groundSegments, groundSegments);
  const geometry = indexed.toNonIndexed();
  indexed.dispose();

  const palette = ['#b2c486', '#bdca8b', '#a8bd7d', '#c4c98c'].map(
    (color) => new THREE.Color(color),
  );
  const colors = new Float32Array(geometry.getAttribute('position').count * 3);
  const cells = groundSegments * groundSegments;

  for (let cell = 0; cell < cells; cell += 1) {
    const color = palette[Math.floor(random() * palette.length)]
      .clone()
      .multiplyScalar(0.94 + random() * 0.12);
    const firstVertex = cell * 6;

    for (let vertex = firstVertex; vertex < firstVertex + 6; vertex += 1) {
      colors[vertex * 3] = color.r;
      colors[vertex * 3 + 1] = color.g;
      colors[vertex * 3 + 2] = color.b;
    }
  }

  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.rotateX(-Math.PI / 2);
  geometry.computeVertexNormals();
  return geometry;
}

function createRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
    return state / 4_294_967_296;
  };
}
