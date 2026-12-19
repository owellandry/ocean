/** Planar movement on XZ. Y is up. Character forward is local −Z. */

export interface PlanarBasis {
  forwardX: number;
  forwardZ: number;
  /** Right is `forward × up`. For a level forward of (0, 0, −1), right is (1, 0, 0). */
  rightX: number;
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

const SPRINT_SPEED_MULTIPLIER = 1.6;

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

/** Camera-relative stick. Diagonal input is normalized later by the step. */
export function wishFromAxes(basis: PlanarBasis, forwardAxis: number, strafeAxis: number): { x: number; z: number } {
  return {
    x: basis.forwardX * forwardAxis + basis.rightX * strafeAxis,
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

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
