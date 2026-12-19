import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TERRAIN_CONFIG } from '../../features/terrain';
import type { TerrainRendererPort } from '../../features/terrain';

interface DirtPatch {
  x: number;
  z: number;
  radiusX: number;
  radiusZ: number;
  rotation: number;
}

interface GrassField {
  mesh: THREE.InstancedMesh;
  material: THREE.MeshStandardMaterial;
  updateWind(time: number): void;
}

export class ThreeTerrainRenderer implements TerrainRendererPort {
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

    const scene = new THREE.Scene();
    const fogColor = new THREE.Color('#c6ded2');
    scene.background = fogColor;
    scene.fog = new THREE.Fog(fogColor, 170, 560);
    scene.add(new THREE.HemisphereLight('#e4f5ff', '#586f43', 1.8));

    const sunlight = new THREE.DirectionalLight('#fff1ca', 2.1);
    sunlight.position.set(-90, 150, 70);
    scene.add(sunlight);

    const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 900);
    camera.position.set(0, 90, 140);

    const controls = new OrbitControls(camera, canvas);
    controls.target.set(0, 0, 0);
    controls.enableDamping = true;
    controls.dampingFactor = 0.06;
    controls.minDistance = 12;
    controls.maxDistance = 430;
    controls.maxPolarAngle = Math.PI * 0.49;
    controls.update();

    const random = createRandom(0x0cea71);
    const patches = createDirtPatches(random);
    const groundTexture = createGroundTexture(patches, createRandom(0x51a7d));
    groundTexture.anisotropy = renderer.capabilities.getMaxAnisotropy();

    const groundMaterial = new THREE.MeshStandardMaterial({
      map: groundTexture,
      vertexColors: true,
      roughness: 1,
      flatShading: true,
    });
    const ground = new THREE.Mesh(createGroundGeometry(createRandom(0x4a29)), groundMaterial);
    ground.receiveShadow = true;
    scene.add(ground);

    const grass = createGrassField(patches, createRandom(0x6a551));
    scene.add(grass.mesh);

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
      controls.update();
      grass.updateWind((time - startTime) / 1000);
      renderer.render(scene, camera);
    };
    animationFrame = window.requestAnimationFrame(animate);

    return () => {
      window.cancelAnimationFrame(animationFrame);
      resizeObserver.disconnect();
      controls.dispose();
      ground.geometry.dispose();
      ground.material.dispose();
      groundTexture.dispose();
      grass.mesh.geometry.dispose();
      grass.material.dispose();
      renderer.dispose();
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

function createGrassField(patches: DirtPatch[], random: () => number): GrassField {
  const { size, grassTufts } = TERRAIN_CONFIG;
  const geometry = createGrassTuftGeometry();
  const material = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    roughness: 0.92,
    flatShading: true,
    side: THREE.DoubleSide,
  });

  let updateWind = (_time: number) => {};
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = { value: 0 };
    shader.vertexShader = shader.vertexShader.replace(
      '#include <common>',
      '#include <common>\nuniform float uTime;',
    );
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
        #ifdef USE_INSTANCING
          float bladeHeight = max(transformed.y, 0.0);
          float phase = uTime * 0.8 + instanceMatrix[3].x * 0.035 + instanceMatrix[3].z * 0.027;
          transformed.x += sin(phase) * bladeHeight * 0.14;
          transformed.z += cos(phase * 0.76) * bladeHeight * 0.08;
        #endif`,
    );
    updateWind = (time) => {
      shader.uniforms.uTime.value = time;
    };
  };
  material.customProgramCacheKey = () => 'ocean-grass-wind-v1';

  const mesh = new THREE.InstancedMesh(geometry, material, grassTufts);
  const colors = ['#4c713a', '#5a7d3b', '#718f43', '#819b4a', '#a2ad55'].map(
    (color) => new THREE.Color(color),
  );
  const columns = Math.ceil(Math.sqrt(grassTufts));
  const spacing = size / columns;
  const halfSize = size / 2;
  const position = new THREE.Vector3();
  const scale = new THREE.Vector3();
  const rotation = new THREE.Quaternion();
  const matrix = new THREE.Matrix4();
  const up = new THREE.Vector3(0, 1, 0);
  let instance = 0;

  for (let row = 0; row < columns && instance < grassTufts; row += 1) {
    for (let column = 0; column < columns && instance < grassTufts; column += 1) {
      const x = -halfSize + (column + 0.5 + (random() - 0.5) * 1.15) * spacing;
      const z = -halfSize + (row + 0.5 + (random() - 0.5) * 1.15) * spacing;
      if (isInsideDirtPatch(x, z, patches)) continue;

      position.set(x, 0, z);
      rotation.setFromAxisAngle(up, random() * Math.PI * 2);
      const width = 0.9 + random() * 0.65;
      scale.set(width, 1.35 + random() * 1.2, width);
      matrix.compose(position, rotation, scale);
      mesh.setMatrixAt(instance, matrix);
      mesh.setColorAt(instance, colors[Math.floor(random() * colors.length)]);
      instance += 1;
    }
  }

  mesh.count = instance;
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.computeBoundingSphere();

  return { mesh, material, updateWind };
}

function createGrassTuftGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const bladeCount = 4;
  const baseWidth = 0.14;

  for (let blade = 0; blade < bladeCount; blade += 1) {
    const angle = (blade / bladeCount) * Math.PI;
    const directionX = Math.cos(angle);
    const directionZ = Math.sin(angle);
    const sideX = -directionZ;
    const sideZ = directionX;

    const baseLeft = [-sideX * baseWidth, 0.015, -sideZ * baseWidth];
    const baseRight = [sideX * baseWidth, 0.015, sideZ * baseWidth];
    const middleLeft = [
      directionX * 0.05 - sideX * baseWidth * 0.55,
      0.52,
      directionZ * 0.05 - sideZ * baseWidth * 0.55,
    ];
    const middleRight = [
      directionX * 0.05 + sideX * baseWidth * 0.55,
      0.52,
      directionZ * 0.05 + sideZ * baseWidth * 0.55,
    ];
    const tip = [directionX * 0.28, 1, directionZ * 0.28];

    appendTriangle(positions, baseLeft, baseRight, middleRight);
    appendTriangle(positions, baseLeft, middleRight, middleLeft);
    appendTriangle(positions, middleLeft, middleRight, tip);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  return geometry;
}

function appendTriangle(
  positions: number[],
  a: number[],
  b: number[],
  c: number[],
): void {
  positions.push(...a, ...b, ...c);
}

function createDirtPatches(random: () => number): DirtPatch[] {
  const margin = TERRAIN_CONFIG.size * 0.06;
  const halfSize = TERRAIN_CONFIG.size / 2;

  return Array.from({ length: 42 }, () => ({
    x: (random() * 2 - 1) * (halfSize - margin),
    z: (random() * 2 - 1) * (halfSize - margin),
    radiusX: 5 + random() * 12,
    radiusZ: 4 + random() * 9,
    rotation: random() * Math.PI,
  }));
}

function isInsideDirtPatch(x: number, z: number, patches: DirtPatch[]): boolean {
  return patches.some((patch) => {
    const dx = (x - patch.x) / patch.radiusX;
    const dz = (z - patch.z) / patch.radiusZ;
    return dx * dx + dz * dz < 0.72;
  });
}

function createGroundTexture(
  patches: DirtPatch[],
  random: () => number,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 1024;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('No se pudo crear la textura del terreno.');

  context.fillStyle = '#71894e';
  context.fillRect(0, 0, canvas.width, canvas.height);

  const grassPaint = ['#91a45e', '#607e46', '#a3a967', '#7b9651'];
  for (let stroke = 0; stroke < 620; stroke += 1) {
    context.globalAlpha = 0.08 + random() * 0.14;
    context.fillStyle = grassPaint[Math.floor(random() * grassPaint.length)];
    context.beginPath();
    context.ellipse(
      random() * canvas.width,
      random() * canvas.height,
      8 + random() * 42,
      5 + random() * 26,
      random() * Math.PI,
      0,
      Math.PI * 2,
    );
    context.fill();
  }

  for (let stroke = 0; stroke < 2300; stroke += 1) {
    const x = random() * canvas.width;
    const y = random() * canvas.height;
    context.globalAlpha = 0.12 + random() * 0.18;
    context.strokeStyle = grassPaint[Math.floor(random() * grassPaint.length)];
    context.lineWidth = 1 + random() * 2.5;
    context.beginPath();
    context.moveTo(x, y);
    context.lineTo(x + 2 + random() * 15, y - 1 + random() * 3);
    context.stroke();
  }

  for (const patch of patches) {
    paintDirtPatch(context, patch, random);
  }

  context.globalAlpha = 1;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.generateMipmaps = true;
  return texture;
}

function paintDirtPatch(
  context: CanvasRenderingContext2D,
  patch: DirtPatch,
  random: () => number,
): void {
  const { size } = TERRAIN_CONFIG;
  const width = context.canvas.width;
  const height = context.canvas.height;
  const x = (patch.x / size + 0.5) * width;
  const y = (0.5 - patch.z / size) * height;

  context.save();
  context.translate(x, y);
  context.rotate(-patch.rotation);
  context.scale((patch.radiusX * width) / size, (patch.radiusZ * height) / size);
  context.beginPath();

  for (let point = 0; point < 18; point += 1) {
    const angle = (point / 18) * Math.PI * 2;
    const radius = 0.78 + random() * 0.32;
    const px = Math.cos(angle) * radius;
    const py = Math.sin(angle) * radius;
    if (point === 0) context.moveTo(px, py);
    else context.lineTo(px, py);
  }

  context.closePath();
  context.globalAlpha = 0.78;
  context.fillStyle = '#927d57';
  context.fill();
  context.globalAlpha = 0.2;
  context.strokeStyle = '#c1a775';
  context.lineWidth = 0.18;
  context.stroke();
  context.restore();
}

function createRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
    return state / 4_294_967_296;
  };
}
