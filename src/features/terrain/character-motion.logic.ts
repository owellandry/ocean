/** Planar movement on XZ. Y is up. Character forward is local −Z. */

export interface PlanarBasis {
  forwardX: number;
  forwardZ: number;
  /** Right is `forward × up`. For a level forward of (0, 0, −1), right is (1, 0, 0). */
  rightX: number;
  rightZ: number;
}

export interface FlightBasis {
  forwardX: number;
  forwardY: number;
  forwardZ: number;
  rightX: number;
  rightY: number;
  rightZ: number;
}

export interface CharacterMotion {
  x: number;
  y: number;
  z: number;
  velocityY: number;
  grounded: boolean;
  /** Radians. `rotation.y` of an object whose front is local −Z. */
  yaw: number;
}

export interface MotionInput {
  wishX: number;
  wishZ: number;
  jump: boolean;
  dt: number;
  sprint?: boolean;
}

export interface FlightInput {
  wishX: number;
  wishY: number;
  wishZ: number;
  dt: number;
  boost?: boolean;
}

const SPRINT_SPEED_MULTIPLIER = 3;
const CREATIVE_SPEED_MULTIPLIER = 12;
const CREATIVE_BOOST_MULTIPLIER = 6;

export interface MotionTuning {
  walkSpeed: number;
  gravity: number;
  jumpSpeed: number;
  /** Capsule center when the feet rest on the ground. */
  groundY: number;
  groundHeightAt?: (x: number, z: number) => number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

/**
 * Drop the vertical part of a camera forward vector.
 * If the camera looks straight up or down, fall back to world −Z.
 */
export function cameraPlanarBasis(forwardX: number, forwardY: number, forwardZ: number): PlanarBasis {
  void forwardY;
  let x = forwardX;
  let z = forwardZ;
  const length = Math.hypot(x, z);
  if (length < 1e-5) {
    x = 0;
    z = -1;
  } else {
    x /= length;
    z /= length;
  }
  return { forwardX: x, forwardZ: z, rightX: -z, rightZ: x };
}

export function cameraFlightBasis(forwardX: number, forwardY: number, forwardZ: number): FlightBasis {
  const length = Math.hypot(forwardX, forwardY, forwardZ);
  const normalizedForward = length < 1e-5
    ? { x: 0, y: 0, z: -1 }
    : { x: forwardX / length, y: forwardY / length, z: forwardZ / length };
  const rightLength = Math.hypot(normalizedForward.x, normalizedForward.z);
  const right = rightLength < 1e-5
    ? { x: 1, y: 0, z: 0 }
    : {
        x: -normalizedForward.z / rightLength,
        y: 0,
        z: normalizedForward.x / rightLength,
      };

  return {
    forwardX: normalizedForward.x,
    forwardY: normalizedForward.y,
    forwardZ: normalizedForward.z,
    rightX: right.x,
    rightY: right.y,
    rightZ: right.z,
  };
}

/** Camera-relative stick. Diagonal input is normalized later by the step. */
export function wishFromAxes(basis: PlanarBasis, forwardAxis: number, strafeAxis: number): { x: number; z: number } {
  return {
    x: basis.forwardX * forwardAxis + basis.rightX * strafeAxis,
    z: basis.forwardZ * forwardAxis + basis.rightZ * strafeAxis,
  };
}

export function wishFromFlightAxes(
  basis: FlightBasis,
  forwardAxis: number,
  strafeAxis: number,
  verticalAxis: number,
): { x: number; y: number; z: number } {
  return {
    x: basis.forwardX * forwardAxis + basis.rightX * strafeAxis,
    y: basis.forwardY * forwardAxis + basis.rightY * strafeAxis + verticalAxis,
    z: basis.forwardZ * forwardAxis + basis.rightZ * strafeAxis,
  };
}

/** Yaw that points local −Z along `(dirX, dirZ)`. */
export function yawFacingNegativeZ(dirX: number, dirZ: number): number {
  return Math.atan2(-dirX, -dirZ);
}

export function stepCharacter(state: CharacterMotion, input: MotionInput, tuning: MotionTuning): CharacterMotion {
  const dt = Math.min(Math.max(input.dt, 0), 0.05);
  let { x, y, z, velocityY, grounded, yaw } = state;
  const wishLength = Math.hypot(input.wishX, input.wishZ);

  if (wishLength > 1e-6) {
    const dirX = input.wishX / wishLength;
    const dirZ = input.wishZ / wishLength;
    const speed = tuning.walkSpeed * (input.sprint ? SPRINT_SPEED_MULTIPLIER : 1);
    x += dirX * speed * dt;
    z += dirZ * speed * dt;
    yaw = yawFacingNegativeZ(dirX, dirZ);
  }

  x = clamp(x, tuning.minX, tuning.maxX);
  z = clamp(z, tuning.minZ, tuning.maxZ);
  const groundY = tuning.groundY + (tuning.groundHeightAt?.(x, z) ?? 0);

  if (input.jump && grounded) {
    velocityY = tuning.jumpSpeed;
    grounded = false;
  }

  velocityY -= tuning.gravity * dt;
  y += velocityY * dt;

  if (y <= groundY) {
    y = groundY;
    velocityY = 0;
    grounded = true;
  }

  return { x, y, z, velocityY, grounded, yaw };
}

export function stepCreativeFlight(
  state: CharacterMotion,
  input: FlightInput,
  tuning: MotionTuning,
): CharacterMotion {
  const dt = Math.min(Math.max(input.dt, 0), 0.05);
  const wishLength = Math.hypot(input.wishX, input.wishY, input.wishZ);
  if (wishLength <= 1e-6 || dt === 0) {
    return { ...state, velocityY: 0, grounded: false };
  }

  const speed = tuning.walkSpeed *
    CREATIVE_SPEED_MULTIPLIER *
    (input.boost ? CREATIVE_BOOST_MULTIPLIER : 1);
  const x = clamp(state.x + (input.wishX / wishLength) * speed * dt, tuning.minX, tuning.maxX);
  const y = state.y + (input.wishY / wishLength) * speed * dt;
  const z = clamp(state.z + (input.wishZ / wishLength) * speed * dt, tuning.minZ, tuning.maxZ);
  const horizontalLength = Math.hypot(input.wishX, input.wishZ);
  const yaw = horizontalLength > 1e-6
    ? yawFacingNegativeZ(input.wishX, input.wishZ)
    : state.yaw;
  return { x, y, z, velocityY: 0, grounded: false, yaw };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
