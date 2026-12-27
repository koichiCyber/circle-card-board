import * as THREE from 'three';
import type { CameraPreset, SeatId } from '../types';
import { CAMERA_RADIUS } from './tableLayout';

export type PovCameraMode = 'table' | 'board';

const TABLE_YAW_RANGE = 1.35;
const TABLE_MIN_PITCH = -0.85;
const TABLE_MAX_PITCH = 0.35;
const TABLE_DEFAULT_PITCH = -0.34;

const BOARD_YAW_RANGE = 0.45;
const BOARD_MIN_PITCH = -0.35;
const BOARD_MAX_PITCH = 0.35;
const BOARD_DEFAULT_PITCH = 0.0;

const POV_RADIUS = CAMERA_RADIUS;
const EYE_HEIGHT = 1.8;

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export class LightingAndCamera {
  public readonly camera: THREE.PerspectiveCamera;

  private readonly domElement: HTMLElement;
  private readonly lights: THREE.Light[] = [];

  private povMode: PovCameraMode = 'table';
  private lockedSeatAngle = Math.PI / 2;

  private targetPosition = new THREE.Vector3(0, EYE_HEIGHT, POV_RADIUS);
  private currentBaseYaw = 0;
  private targetBaseYaw = 0;

  private currentYawOffset = 0;
  private targetYawOffset = 0;
  private currentPitch = TABLE_DEFAULT_PITCH;
  private targetPitch = TABLE_DEFAULT_PITCH;

  private yawRange = TABLE_YAW_RANGE;
  private minPitch = TABLE_MIN_PITCH;
  private maxPitch = TABLE_MAX_PITCH;

  private isDragging = false;
  private lastPointer = { x: 0, y: 0 };

  private overheadSpot: THREE.SpotLight | null = null;
  private rimLight: THREE.DirectionalLight | null = null;
  private hemiLight: THREE.HemisphereLight | null = null;
  private ambientLight: THREE.AmbientLight | null = null;

  private isAiming = false;
  private isUrgent = false;
  private elapsedTime = 0;
  private shakeTimer = 0;
  private currentFov = 50;
  private baseFov = 50;

  constructor(scene: THREE.Scene, domElement: HTMLElement, width: number, height: number) {
    this.domElement = domElement;
    const aspect = width > 0 && height > 0 ? width / height : 16 / 9;
    this.camera = new THREE.PerspectiveCamera(50, aspect, 0.1, 120);
    this.camera.rotation.order = 'YXZ';

    this.domElement.style.touchAction = 'none';
    this.bindLookEvents();
    this.lockSeat0Pov(this.lockedSeatAngle, true);
    this.setupLighting(scene);
  }

  private bindLookEvents(): void {
    this.domElement.addEventListener('pointerdown', this.handlePointerDown);
    window.addEventListener('pointermove', this.handlePointerMove);
    window.addEventListener('pointerup', this.handlePointerUp);
    window.addEventListener('pointercancel', this.handlePointerUp);
  }

  private handlePointerDown = (e: PointerEvent): void => {
    if (e.button !== 0) return;
    this.isDragging = true;
    this.lastPointer = { x: e.clientX, y: e.clientY };
  };

  private handlePointerMove = (e: PointerEvent): void => {
    if (!this.isDragging) return;
    const dx = e.clientX - this.lastPointer.x;
    const dy = e.clientY - this.lastPointer.y;
    this.lastPointer = { x: e.clientX, y: e.clientY };

    const sensitivity = 0.0042;
    this.targetYawOffset = clamp(
      this.targetYawOffset + dx * sensitivity,
      -this.yawRange,
      this.yawRange
    );
    this.targetPitch = clamp(
      this.targetPitch + dy * sensitivity,
      this.minPitch,
      this.maxPitch
    );
  };

  private handlePointerUp = (): void => {
    this.isDragging = false;
  };

  private setupLighting(scene: THREE.Scene): void {
    // Deep Victorian Parlor chiaroscuro: cold 6500K shadow fill vs warm 2700K overhead tungsten
    const hemi = new THREE.HemisphereLight(0x475569, 0x030407, 0.22);
    hemi.position.set(0, 8, 0);
    scene.add(hemi);
    this.lights.push(hemi);
    this.hemiLight = hemi;

    const ambient = new THREE.AmbientLight(0xffffff, 0.1);
    scene.add(ambient);
    this.lights.push(ambient);
    this.ambientLight = ambient;

    // Subtle warm key light with 2048x2048 soft shadows
    const keyLight = new THREE.DirectionalLight(0xffdfb0, 0.85);
    keyLight.position.set(3.5, 7, 3.5);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(2048, 2048);
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 20;
    const d = 6;
    keyLight.shadow.camera.left = -d;
    keyLight.shadow.camera.right = d;
    keyLight.shadow.camera.top = d;
    keyLight.shadow.camera.bottom = -d;
    keyLight.shadow.bias = -0.0004;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);
    this.lights.push(keyLight);

    // Cold 6500K rim light for eerie silhouettes in the dark
    const rimLight = new THREE.DirectionalLight(0x8ab4f8, 0.65);
    rimLight.position.set(-5, 5, -5);
    scene.add(rimLight);
    this.lights.push(rimLight);
    this.rimLight = rimLight;

    // Flickering warm 2700K overhead tungsten spotlight over the blood-debt table
    const interrogationSpot = new THREE.SpotLight(0xffd9a0, 6.2, 13, Math.PI * 0.3, 0.72, 1.35);
    interrogationSpot.position.set(0, 3.55, 0);
    interrogationSpot.target.position.set(0, 0, 0);
    interrogationSpot.castShadow = true;
    interrogationSpot.shadow.mapSize.set(1024, 1024);
    interrogationSpot.shadow.bias = -0.0005;
    scene.add(interrogationSpot);
    scene.add(interrogationSpot.target);
    this.lights.push(interrogationSpot);
    this.overheadSpot = interrogationSpot;
  }

  public setTensionState(aiming: boolean, urgent: boolean): void {
    this.isAiming = aiming;
    this.isUrgent = urgent;
  }

  public triggerGunshotShake(): void {
    this.shakeTimer = 0.24;
  }

  public setPovMode(mode: PovCameraMode, immediate = false): void {
    this.povMode = mode;
    if (mode === 'board') {
      this.targetPosition.set(0, 2.18, -0.75);
      this.targetBaseYaw = 0;
      this.yawRange = BOARD_YAW_RANGE;
      this.minPitch = BOARD_MIN_PITCH;
      this.maxPitch = BOARD_MAX_PITCH;
      this.targetYawOffset = 0;
      this.targetPitch = BOARD_DEFAULT_PITCH;
    } else {
      this.targetPosition.set(
        Math.cos(this.lockedSeatAngle) * POV_RADIUS,
        EYE_HEIGHT,
        Math.sin(this.lockedSeatAngle) * POV_RADIUS
      );
      this.targetBaseYaw = Math.atan2(
        Math.cos(this.lockedSeatAngle),
        Math.sin(this.lockedSeatAngle)
      );
      this.yawRange = TABLE_YAW_RANGE;
      this.minPitch = TABLE_MIN_PITCH;
      this.maxPitch = TABLE_MAX_PITCH;
      this.targetYawOffset = 0;
      this.targetPitch = TABLE_DEFAULT_PITCH;
    }

    if (immediate) {
      this.camera.position.copy(this.targetPosition);
      this.currentBaseYaw = this.targetBaseYaw;
      this.currentYawOffset = this.targetYawOffset;
      this.currentPitch = this.targetPitch;
      this.camera.rotation.set(
        this.currentPitch,
        this.currentBaseYaw + this.currentYawOffset,
        0
      );
    }
  }

  public getPovMode(): PovCameraMode {
    return this.povMode;
  }

  public lockSeat0Pov(seatAngle: number, immediate = false): void {
    this.lockedSeatAngle = seatAngle;
    if (this.povMode === 'table') {
      this.setPovMode('table', immediate);
    }
  }

  public setPreset(
    _preset: CameraPreset,
    _activeSeat: SeatId,
    _seatCount: number,
    seatAngleOverride?: number | null
  ): void {
    const angle =
      seatAngleOverride !== undefined && seatAngleOverride !== null
        ? seatAngleOverride
        : this.lockedSeatAngle;
    this.lockSeat0Pov(angle, false);
  }

  public update(dt: number): void {
    const clampedDt = Math.min(dt, 0.1);
    this.elapsedTime += clampedDt;
    const posAlpha = 1 - Math.exp(-10 * clampedDt);
    const rotAlpha = 1 - Math.exp(-14 * clampedDt);

    this.camera.position.lerp(this.targetPosition, posAlpha);
    this.currentBaseYaw += (this.targetBaseYaw - this.currentBaseYaw) * posAlpha;
    this.currentYawOffset += (this.targetYawOffset - this.currentYawOffset) * rotAlpha;
    this.currentPitch += (this.targetPitch - this.currentPitch) * rotAlpha;

    // Organic camera breathing (quickens under urgent timer or Aim Mode)
    const stressed = this.isAiming || this.isUrgent;
    const breathSpeed = stressed ? 3.4 : 1.25;
    const breathAmp = stressed ? 0.0042 : 0.0016;
    const breathPitch = Math.sin(this.elapsedTime * breathSpeed) * breathAmp;
    const breathYaw = Math.cos(this.elapsedTime * breathSpeed * 0.5) * breathAmp * 0.6;

    // Gunshot camera recoil / shake
    let shakePitch = 0;
    let shakeYaw = 0;
    if (this.shakeTimer > 0) {
      this.shakeTimer = Math.max(0, this.shakeTimer - clampedDt);
      const decay = this.shakeTimer / 0.24;
      shakePitch = 0.045 * decay + (Math.random() - 0.5) * 0.03 * decay;
      shakeYaw = (Math.random() - 0.5) * 0.035 * decay;
    }

    this.camera.rotation.set(
      this.currentPitch + breathPitch + shakePitch,
      this.currentBaseYaw + this.currentYawOffset + breathYaw + shakeYaw,
      0
    );

    // Aim Mode FOV tunnel vision (8° tighter)
    const targetFov = this.isAiming && this.povMode === 'table' ? this.baseFov - 8 : this.baseFov;
    if (Math.abs(this.currentFov - targetFov) > 0.05) {
      this.currentFov += (targetFov - this.currentFov) * Math.min(1, clampedDt * 8);
      this.camera.fov = this.currentFov;
      this.camera.updateProjectionMatrix();
    }

    // Subtle organic tungsten overhead flicker & perimeter dimming in Aim Mode
    if (this.overheadSpot) {
      const flicker =
        Math.sin(this.elapsedTime * 19.0) * 0.12 +
        Math.sin(this.elapsedTime * 43.0) * 0.08 +
        (Math.random() < 0.025 ? -0.65 : 0);
      this.overheadSpot.intensity = Math.max(4.5, 6.2 + flicker);
    }
    if (this.hemiLight && this.ambientLight && this.rimLight) {
      const dim = this.isAiming ? 0.55 : 1.0;
      this.hemiLight.intensity = 0.22 * dim;
      this.ambientLight.intensity = 0.1 * dim;
      this.rimLight.intensity = 0.65 * (this.isAiming ? 0.8 : 1.0);
    }
  }

  public resize(width: number, height: number): void {
    if (width <= 0 || height <= 0) return;
    this.camera.aspect = width / height;
    // Narrow screens look wider, or the players and the board would fall outside the picture
    this.baseFov = THREE.MathUtils.clamp(50 * (1.6 / this.camera.aspect), 50, 82);
    this.camera.updateProjectionMatrix();
  }

  public dispose(): void {
    this.domElement.removeEventListener('pointerdown', this.handlePointerDown);
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('pointerup', this.handlePointerUp);
    window.removeEventListener('pointercancel', this.handlePointerUp);
  }
}
