import * as THREE from 'three';
import type { CameraPreset, SeatId } from '../types';

export type PovCameraMode = 'table' | 'board';

const TABLE_YAW_RANGE = 1.35;
const TABLE_MIN_PITCH = -0.85;
const TABLE_MAX_PITCH = 0.35;
const TABLE_DEFAULT_PITCH = -0.34;

const BOARD_YAW_RANGE = 0.45;
const BOARD_MIN_PITCH = -0.35;
const BOARD_MAX_PITCH = 0.35;
const BOARD_DEFAULT_PITCH = 0.0;

const POV_RADIUS = 3.05;
const EYE_HEIGHT = 1.92;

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
    // Darker PSX ambient + hemisphere fill
    const hemi = new THREE.HemisphereLight(0x94a3b8, 0x05070a, 0.28);
    hemi.position.set(0, 8, 0);
    scene.add(hemi);
    this.lights.push(hemi);

    const ambient = new THREE.AmbientLight(0xffffff, 0.14);
    scene.add(ambient);
    this.lights.push(ambient);

    // Subtle key light for soft shadows
    const keyLight = new THREE.DirectionalLight(0xfff1d6, 0.95);
    keyLight.position.set(4, 7, 4);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 20;
    const d = 6;
    keyLight.shadow.camera.left = -d;
    keyLight.shadow.camera.right = d;
    keyLight.shadow.camera.top = d;
    keyLight.shadow.camera.bottom = -d;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);
    this.lights.push(keyLight);

    // Cool rim light
    const rimLight = new THREE.DirectionalLight(0x475569, 0.45);
    rimLight.position.set(-5, 5, -5);
    scene.add(rimLight);
    this.lights.push(rimLight);

    // Tight moody overhead interrogation spotlight over the center table
    const interrogationSpot = new THREE.SpotLight(0xfde68a, 4.8, 12, Math.PI * 0.3, 0.65, 1.4);
    interrogationSpot.position.set(0, 3.6, 0);
    interrogationSpot.target.position.set(0, 0, 0);
    scene.add(interrogationSpot);
    scene.add(interrogationSpot.target);
    this.lights.push(interrogationSpot);

    // Subtle dim police blue-red noir precinct accent lights
    const policeBlue = new THREE.PointLight(0x2563eb, 0.4, 11, 1.5);
    policeBlue.position.set(-4.2, 2.2, -4.2);
    scene.add(policeBlue);
    this.lights.push(policeBlue);

    const policeRed = new THREE.PointLight(0xdc2626, 0.32, 11, 1.5);
    policeRed.position.set(4.2, 2.2, -4.2);
    scene.add(policeRed);
    this.lights.push(policeRed);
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
    const posAlpha = 1 - Math.exp(-10 * clampedDt);
    const rotAlpha = 1 - Math.exp(-14 * clampedDt);

    this.camera.position.lerp(this.targetPosition, posAlpha);
    this.currentBaseYaw += (this.targetBaseYaw - this.currentBaseYaw) * posAlpha;
    this.currentYawOffset += (this.targetYawOffset - this.currentYawOffset) * rotAlpha;
    this.currentPitch += (this.targetPitch - this.currentPitch) * rotAlpha;

    this.camera.rotation.set(
      this.currentPitch,
      this.currentBaseYaw + this.currentYawOffset,
      0
    );
  }

  public resize(width: number, height: number): void {
    if (width <= 0 || height <= 0) return;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  public dispose(): void {
    this.domElement.removeEventListener('pointerdown', this.handlePointerDown);
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('pointerup', this.handlePointerUp);
    window.removeEventListener('pointercancel', this.handlePointerUp);
  }
}
