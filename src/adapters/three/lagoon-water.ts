import * as THREE from 'three';
import { LAGOON_CONFIG, TERRAIN_CONFIG, terrainHeightAt } from '@/features/terrain';
import { makeLagoonWaterMaterial } from '@/adapters/three/materials/lagoonWaterMaterial';

const SHORELINE_SEGMENTS = 192;
const RADIAL_SEGMENTS = 24;
const SHORELINE_SEARCH_STEPS = 28;
const WATER_SURFACE_OFFSET = 0.8;

export interface LagoonWater {
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  update(time: number): void;
  splash(x: number, z: number, time: number, strength?: number): void;
  setPlayerContact(x: number, z: number, active: boolean): void;
  dispose(): void;
}

export function createLagoonWater(): LagoonWater {
  const geometry = createLagoonWaterGeometry();
  const waterMaterial = makeLagoonWaterMaterial();
  const mesh = new THREE.Mesh(geometry, waterMaterial.shader);
  mesh.position.y = WATER_SURFACE_OFFSET;
  mesh.renderOrder = 2;
  mesh.frustumCulled = false;

  return {
    mesh,
    update(time) {
      waterMaterial.update(time);
    },
    splash(x, z, time, strength) {
      waterMaterial.splash(x, z, time, strength);
    },
    setPlayerContact(x, z, active) {
      waterMaterial.setPlayerContact(x, z, active);
    },
    dispose() {
      geometry.dispose();
      waterMaterial.shader.dispose();
    },
  };
}

export function createLagoonWaterGeometry(): THREE.BufferGeometry {
  const vertexCount = 1 + RADIAL_SEGMENTS * SHORELINE_SEGMENTS;
  const positions = new Float32Array(vertexCount * 3);
  const edgeFades = new Float32Array(vertexCount);
  const shoreDistances = new Float32Array(vertexCount);
  const indices: number[] = [];
  edgeFades[0] = 1;
  shoreDistances[0] = Number.MAX_SAFE_INTEGER;
  const shorelineRadii = Array.from({ length: SHORELINE_SEGMENTS }, (_, index) =>
    shorelineRadiusAt((index / SHORELINE_SEGMENTS) * Math.PI * 2),
  );

  for (let radial = 1; radial <= RADIAL_SEGMENTS; radial += 1) {
    const fraction = radial / RADIAL_SEGMENTS;
    const ringStart = 1 + (radial - 1) * SHORELINE_SEGMENTS;
    for (let angular = 0; angular < SHORELINE_SEGMENTS; angular += 1) {
      const angle = (angular / SHORELINE_SEGMENTS) * Math.PI * 2;
      const radius = shorelineRadii[angular]! * fraction;
      const vertex = ringStart + angular;
      positions[vertex * 3] = LAGOON_CONFIG.centerX + Math.cos(angle) * LAGOON_CONFIG.radiusX * radius;
      positions[vertex * 3 + 2] = LAGOON_CONFIG.centerZ + Math.sin(angle) * LAGOON_CONFIG.radiusZ * radius;
      edgeFades[vertex] = smoothstep(0, 0.22, 1 - fraction);
      const shoreRadius = shorelineRadii[angular]! *
        Math.hypot(LAGOON_CONFIG.radiusX * Math.cos(angle), LAGOON_CONFIG.radiusZ * Math.sin(angle));
      shoreDistances[vertex] = shoreRadius * (1 - fraction);
    }
  }

  const firstRingStart = 1;
  for (let angular = 0; angular < SHORELINE_SEGMENTS; angular += 1) {
    const next = (angular + 1) % SHORELINE_SEGMENTS;
    indices.push(0, firstRingStart + next, firstRingStart + angular);
  }
  for (let radial = 1; radial < RADIAL_SEGMENTS; radial += 1) {
    const innerStart = 1 + (radial - 1) * SHORELINE_SEGMENTS;
    const outerStart = innerStart + SHORELINE_SEGMENTS;
    for (let angular = 0; angular < SHORELINE_SEGMENTS; angular += 1) {
      const next = (angular + 1) % SHORELINE_SEGMENTS;
      const inner = innerStart + angular;
      const innerNext = innerStart + next;
      const outer = outerStart + angular;
      const outerNext = outerStart + next;
      indices.push(inner, outerNext, outer, inner, innerNext, outerNext);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('waterEdgeFade', new THREE.Float32BufferAttribute(edgeFades, 1));
  geometry.setAttribute('shoreDistance', new THREE.Float32BufferAttribute(shoreDistances, 1));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

function shorelineRadiusAt(angle: number): number {
  let inside = 0;
  let outside = shorelineSearchLimit(angle);

  for (let step = 0; step < SHORELINE_SEARCH_STEPS; step += 1) {
    const radius = (inside + outside) / 2;
    const x = LAGOON_CONFIG.centerX + Math.cos(angle) * LAGOON_CONFIG.radiusX * radius;
    const z = LAGOON_CONFIG.centerZ + Math.sin(angle) * LAGOON_CONFIG.radiusZ * radius;
    if (terrainHeightAt(x, z) < 0) inside = radius;
    else outside = radius;
  }

  return (inside + outside) / 2;
}

function shorelineSearchLimit(angle: number): number {
  const halfMap = TERRAIN_CONFIG.size / 2;
  const xDirection = Math.abs(Math.cos(angle)) * LAGOON_CONFIG.radiusX;
  const zDirection = Math.abs(Math.sin(angle)) * LAGOON_CONFIG.radiusZ;
  const xLimit = xDirection === 0 ? Infinity : halfMap / xDirection;
  const zLimit = zDirection === 0 ? Infinity : halfMap / zDirection;
  return Math.min(xLimit, zLimit, 1.25);
}

function smoothstep(edge0: number, edge1: number, value: number): number {
  const t = THREE.MathUtils.clamp((value - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}
