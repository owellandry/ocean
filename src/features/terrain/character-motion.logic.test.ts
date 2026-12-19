import { expect, test } from 'bun:test';
import * as THREE from 'three';
import {
  cameraFlightBasis,
  cameraPlanarBasis,
  stepCreativeFlight,
  stepCharacter,
  wishFromFlightAxes,
  wishFromAxes,
  type CharacterMotion,
  type MotionTuning,
} from './character-motion.logic';

const tuning: MotionTuning = {
  walkSpeed: 36,
  gravity: 98.1,
  jumpSpeed: 46,
  groundY: 9,
  minX: -247,
  maxX: 247,
  minZ: -247,
  maxZ: 247,
};

function resting(): CharacterMotion {
  return { x: 0, y: tuning.groundY, z: 0, velocityY: 0, grounded: true, yaw: 0 };
}

/** Camera sitting on +Z, looking at the origin: planar forward is −Z, right is +X. */
function cameraBehindPlayer(): THREE.PerspectiveCamera {
  const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 900);
  camera.position.set(0, 25, 50);
  camera.lookAt(0, 9, 0);
  camera.updateMatrixWorld(true);
  return camera;
}

function basisOf(camera: THREE.Camera) {
  const forward = new THREE.Vector3();
  camera.getWorldDirection(forward);
  return cameraPlanarBasis(forward.x, forward.y, forward.z);
}

test('la derecha de la cámara es forward × up', () => {
  const basis = basisOf(cameraBehindPlayer());
  const forward = new THREE.Vector3(basis.forwardX, 0, basis.forwardZ);
  const right = new THREE.Vector3().crossVectors(forward, new THREE.Vector3(0, 1, 0));

  expect(basis.forwardZ).toBeLessThan(-0.9);
  expect(Math.abs(basis.forwardX)).toBeLessThan(0.05);
  expect(right.x).toBeCloseTo(basis.rightX, 5);
  expect(right.z).toBeCloseTo(basis.rightZ, 5);
  expect(basis.rightX).toBeGreaterThan(0.9);
});

test('WASD respecto a una cámara detrás del personaje', () => {
  const basis = basisOf(cameraBehindPlayer());
  const cases = [
    { forward: 1, strafe: 0, axis: 'z' as const, sign: -1 },
    { forward: -1, strafe: 0, axis: 'z' as const, sign: 1 },
    { forward: 0, strafe: 1, axis: 'x' as const, sign: 1 },
    { forward: 0, strafe: -1, axis: 'x' as const, sign: -1 },
  ];

  for (const sample of cases) {
    let state = resting();
    const wish = wishFromAxes(basis, sample.forward, sample.strafe);
    for (let frame = 0; frame < 30; frame += 1) {
      state = stepCharacter(state, { wishX: wish.x, wishZ: wish.z, jump: false, dt: 1 / 60 }, tuning);
    }

    const moved = new THREE.Vector3(state.x, 0, state.z);
    expect(moved.length()).toBeGreaterThan(1);
    const along = sample.axis === 'x' ? state.x : state.z;
    expect(Math.sign(along)).toBe(sample.sign);

    const body = new THREE.Object3D();
    body.rotation.y = state.yaw;
    body.updateMatrixWorld(true);
    const facing = new THREE.Vector3(0, 0, -1).applyQuaternion(body.quaternion);
    expect(facing.dot(moved.normalize())).toBeGreaterThan(0.9);
  }
});

test('el salto despega y vuelve al suelo', () => {
  let state = resting();
  state = stepCharacter(state, { wishX: 0, wishZ: 0, jump: true, dt: 1 / 60 }, tuning);
  expect(state.grounded).toBe(false);
  expect(state.y).toBeGreaterThan(tuning.groundY);

  const airborne = state.y;
  const rising = state.velocityY;
  state = stepCharacter(state, { wishX: 0, wishZ: 0, jump: true, dt: 1 / 60 }, tuning);
  expect(state.velocityY).toBeLessThan(rising);

  for (let frame = 0; frame < 180; frame += 1) {
    state = stepCharacter(state, { wishX: 0, wishZ: 0, jump: false, dt: 1 / 60 }, tuning);
  }
  expect(state.grounded).toBe(true);
  expect(state.y).toBe(tuning.groundY);
  expect(state.velocityY).toBe(0);
  expect(airborne).toBeGreaterThan(tuning.groundY);
});

test('mantener shift aumenta la velocidad sin cambiar la dirección', () => {
  const normal = stepCharacter(
    resting(),
    { wishX: 0, wishZ: -1, jump: false, dt: 1 / 60 },
    tuning,
  );
  const sprinting = stepCharacter(
    resting(),
    { wishX: 0, wishZ: -1, jump: false, dt: 1 / 60, sprint: true },
    tuning,
  );

  expect(sprinting.z).toBeLessThan(normal.z);
  expect(Math.abs(sprinting.z / normal.z)).toBeCloseTo(3);
});

test('el modo creativo vuela en tres ejes y shift activa el turbo', () => {
  const basis = cameraFlightBasis(0, 0.6, -0.8);
  const wish = wishFromFlightAxes(basis, 1, 0, 0);
  const normalFlight = stepCreativeFlight(
    resting(),
    { wishX: wish.x, wishY: wish.y, wishZ: wish.z, dt: 1 / 60 },
    tuning,
  );
  const boostedFlight = stepCreativeFlight(
    resting(),
    { wishX: wish.x, wishY: wish.y, wishZ: wish.z, dt: 1 / 60, boost: true },
    tuning,
  );

  expect(normalFlight.y).toBeGreaterThan(resting().y);
  expect(normalFlight.z).toBeLessThan(resting().z);
  expect(boostedFlight.y - resting().y).toBeCloseTo((normalFlight.y - resting().y) * 6);
  expect(boostedFlight.grounded).toBe(false);
});

test('el modo creativo permite subir y bajar verticalmente y respeta los límites del mapa', () => {
  const ascending = stepCreativeFlight(
    resting(),
    { wishX: 0, wishY: 1, wishZ: 0, dt: 1 / 60 },
    tuning,
  );
  const descending = stepCreativeFlight(
    { ...resting(), y: 30 },
    { wishX: 0, wishY: -1, wishZ: 0, dt: 1 / 60 },
    tuning,
  );
  const atBoundary = stepCreativeFlight(
    { ...resting(), x: tuning.maxX },
    { wishX: 1, wishY: 0, wishZ: 0, dt: 1 / 60 },
    tuning,
  );

  expect(ascending.y).toBeGreaterThan(resting().y);
  expect(descending.y).toBeLessThan(30);
  expect(atBoundary.x).toBe(tuning.maxX);
});

test('el personaje no sale del prado', () => {
  let state = resting();
  state.x = tuning.maxX;
  const basis = cameraPlanarBasis(0, 0, -1);
  const wish = wishFromAxes(basis, 0, 1);
  state = stepCharacter(state, { wishX: wish.x, wishZ: wish.z, jump: false, dt: 1 / 60 }, tuning);
  expect(state.x).toBe(tuning.maxX);
});

test('el suelo sigue la altura del terreno al desplazarse', () => {
  const slopedTuning = { ...tuning, groundHeightAt: (x: number) => x * 2 };
  const state = stepCharacter(
    resting(),
    { wishX: 1, wishZ: 0, jump: false, dt: 0.05 },
    slopedTuning,
  );

  expect(state.x).toBeCloseTo(1.8);
  expect(state.y).toBeCloseTo(tuning.groundY + state.x * 2);
  expect(state.grounded).toBe(true);
});
