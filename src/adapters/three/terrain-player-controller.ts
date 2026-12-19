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
} from '@/features/terrain';

interface TerrainPlayerControllerOptions {
  canvas: HTMLCanvasElement;
  camera: THREE.PerspectiveCamera;
  characterHeight: number;
  motionTuning: MotionTuning;
  spawnX: number;
  spawnZ: number;
}

const MOVE_CODES = new Set([
  'KeyW',
  'KeyA',
  'KeyS',
  'KeyD',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'ShiftLeft',
  'ShiftRight',
  'Space',
  'ControlLeft',
  'ControlRight',
]);

export class TerrainPlayerController {
  private readonly heldKeys = new Set<string>();
  private readonly cameraForward = new THREE.Vector3();
  private motion: CharacterMotion;
  private jumpQueued = false;
  private creativeMode = false;
  private yaw = 0;
  private pitch = -0.18;

  constructor(private readonly options: TerrainPlayerControllerOptions) {
    const { characterHeight, motionTuning, spawnX, spawnZ } = options;
    this.motion = {
      x: spawnX,
      y: motionTuning.groundY + (motionTuning.groundHeightAt?.(spawnX, spawnZ) ?? 0),
      z: spawnZ,
      velocityY: 0,
      grounded: true,
      yaw: 0,
    };
    options.camera.position.set(
      spawnX,
      this.motion.y - characterHeight / 2 + characterHeight * 0.86,
      spawnZ,
    );
    options.camera.rotation.order = 'YXZ';
    options.camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ');

    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    window.addEventListener('mousemove', this.onMouseMove);
    options.canvas.addEventListener('click', this.onCanvasClick);
  }

  get currentMotion(): Readonly<CharacterMotion> {
    return this.motion;
  }

  update(dt: number): void {
    const { camera, characterHeight, motionTuning } = this.options;
    camera.getWorldDirection(this.cameraForward);
    if (this.creativeMode) {
      const basis = cameraFlightBasis(
        this.cameraForward.x,
        this.cameraForward.y,
        this.cameraForward.z,
      );
      const wish = wishFromFlightAxes(
        basis,
        axis(this.heldKeys, 'KeyW', 'ArrowUp', 'KeyS', 'ArrowDown'),
        axis(this.heldKeys, 'KeyD', 'ArrowRight', 'KeyA', 'ArrowLeft'),
        axis(this.heldKeys, 'Space', 'Space', 'ControlLeft', 'ControlRight'),
      );
      this.motion = stepCreativeFlight(
        this.motion,
        { wishX: wish.x, wishY: wish.y, wishZ: wish.z, dt, boost: this.isSprinting() },
        motionTuning,
      );
      camera.position.set(
        this.motion.x,
        this.motion.y - characterHeight / 2 + characterHeight * 0.86,
        this.motion.z,
      );
      camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
      return;
    }

    const basis = cameraPlanarBasis(this.cameraForward.x, this.cameraForward.y, this.cameraForward.z);
    const wish = wishFromAxes(
      basis,
      axis(this.heldKeys, 'KeyW', 'ArrowUp', 'KeyS', 'ArrowDown'),
      axis(this.heldKeys, 'KeyD', 'ArrowRight', 'KeyA', 'ArrowLeft'),
    );
    this.motion = stepCharacter(
      this.motion,
      {
        wishX: wish.x,
        wishZ: wish.z,
        jump: this.jumpQueued,
        dt,
        sprint: this.isSprinting(),
      },
      motionTuning,
    );
    this.jumpQueued = false;

    camera.position.set(
      this.motion.x,
      this.motion.y - characterHeight / 2 + characterHeight * 0.86,
      this.motion.z,
    );
    camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
  }

  dispose(): void {
    const { canvas } = this.options;
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    window.removeEventListener('mousemove', this.onMouseMove);
    canvas.removeEventListener('click', this.onCanvasClick);
    if (document.pointerLockElement === canvas) document.exitPointerLock();
  }

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    if (isTyping(event)) return;
    if (event.code === 'KeyC' && !event.repeat) {
      event.preventDefault();
      this.creativeMode = !this.creativeMode;
      this.jumpQueued = false;
      this.options.canvas.dispatchEvent(
        new CustomEvent<boolean>('ocean:creative-mode-change', { detail: this.creativeMode }),
      );
      return;
    }
    if (event.code === 'Space') {
      event.preventDefault();
      if (!this.creativeMode) {
        this.jumpQueued = true;
        return;
      }
    }
    if (!MOVE_CODES.has(event.code)) return;
    event.preventDefault();
    this.heldKeys.add(event.code);
  };

  private readonly onKeyUp = (event: KeyboardEvent): void => {
    this.heldKeys.delete(event.code);
  };

  private readonly onBlur = (): void => {
    this.heldKeys.clear();
    this.jumpQueued = false;
    if (document.pointerLockElement === this.options.canvas) document.exitPointerLock();
  };

  private readonly onCanvasClick = (): void => {
    if (document.pointerLockElement === this.options.canvas) return;
    try {
      const result = this.options.canvas.requestPointerLock();
      if (result instanceof Promise) void result.catch(() => undefined);
    } catch {
      // Pointer lock is optional; the first-person camera still follows its current heading.
    }
  };

  private readonly onMouseMove = (event: MouseEvent): void => {
    if (document.pointerLockElement !== this.options.canvas) return;
    this.yaw -= event.movementX * 0.002;
    this.pitch = THREE.MathUtils.clamp(this.pitch - event.movementY * 0.002, -1.45, 1.45);
  };

  private isSprinting(): boolean {
    return this.heldKeys.has('ShiftLeft') || this.heldKeys.has('ShiftRight');
  }
}

function axis(keys: ReadonlySet<string>, positive: string, positiveAlias: string, negative: string, negativeAlias: string): number {
  const forward = keys.has(positive) || keys.has(positiveAlias) ? 1 : 0;
  const back = keys.has(negative) || keys.has(negativeAlias) ? 1 : 0;
  return forward - back;
}

function isTyping(event: KeyboardEvent): boolean {
  const target = event.target;
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))
  );
}
