import * as THREE from 'three';
import { expect, test } from 'bun:test';
import { GrassSectorVisibility } from '@/adapters/three/grass-sector-visibility';
import type { GrassSectorRequest } from '@/features/terrain';

const request: GrassSectorRequest = {
  mapSize: 500,
  spacing: 0.8,
  hexSide: 50,
  rings: 4,
  originX: 0,
  originZ: 0,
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
  seed: 1,
};

test('only keeps sectors inside the first-person camera frustum', () => {
  const visibility = new GrassSectorVisibility(request);
  const camera = new THREE.PerspectiveCamera(42, 4 / 3, 0.1, 900);
  camera.position.set(0, 15, 0);
  camera.rotation.order = 'YXZ';
  camera.updateProjectionMatrix();

  const forward = visibility.cellsInView(0, 0, camera).map(({ q, r }) => `${q},${r}`);
  expect(forward).toHaveLength(15);
  expect(forward).toContain('1,-2');
  expect(forward).not.toContain('-1,2');

  camera.rotation.y = Math.PI;
  const backward = visibility.cellsInView(0, 0, camera).map(({ q, r }) => `${q},${r}`);
  expect(backward).toContain('-1,2');
  expect(backward).not.toContain('1,-2');
});

test('predicts sectors in the direction the camera is turning', () => {
  const visibility = new GrassSectorVisibility(request);
  const camera = new THREE.PerspectiveCamera(42, 4 / 3, 0.1, 900);
  camera.position.set(0, 15, 0);
  camera.rotation.order = 'YXZ';
  camera.updateProjectionMatrix();

  const predicted = visibility.cellsInPredictedView(0, 0, camera, Math.PI);
  expect(predicted.map(({ q, r }) => `${q},${r}`)).toContain('-1,2');
});
