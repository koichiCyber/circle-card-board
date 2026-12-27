import * as THREE from 'three';
import type { BoardStateSnapshot, SeatId } from '../types';
import { SEAT_COLORS } from '../types';
import { CHAIR_RADIUS } from './tableLayout';

interface SeatBell {
  seat: SeatId;
  group: THREE.Group;
  bell: THREE.Group;
  domeMat: THREE.MeshStandardMaterial;
  ringMat: THREE.MeshBasicMaterial;
  ringGeo: THREE.RingGeometry;
  label: THREE.Sprite;
  ctx: CanvasRenderingContext2D;
  texture: THREE.CanvasTexture;
  labelKey: string;
}

const RING_SEGMENTS = 60;
const LOW_TIME = 8;
const LABEL_W = 384;
const LABEL_H = 176;

/** Where each bell stands: beside the player's cards, on the table edge. */
const BELL_RADIUS = 2.82;
const BELL_SIDE = 0.8;
/** Your own bell, which you also click to end your turn. */
export const OWN_BELL_POS = new THREE.Vector3(1.2, 0.125, 1.95);

/**
 * One brass bell per player. The bell of whoever is playing lights up, rings once, and
 * counts the turn down; a small tag over every bell carries the name and card count.
 * A headlight hangs over the current player.
 */
export class SeatBells {
  public readonly group = new THREE.Group();

  private readonly bellsGroup = new THREE.Group();
  private bells: SeatBell[] = [];
  private angles = new Map<SeatId, number>();
  private activeSeat: SeatId | null = null;
  private timeLeft = 0;
  private ringTimer = 0;
  private boardView = false;

  private readonly baseGeo = new THREE.CylinderGeometry(0.15, 0.17, 0.04, 16);
  private readonly domeGeo = new THREE.SphereGeometry(0.12, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.55);
  private readonly plungerGeo = new THREE.CylinderGeometry(0.022, 0.022, 0.04, 8);
  private readonly baseMat = new THREE.MeshStandardMaterial({
    color: 0x161922,
    roughness: 0.55,
    metalness: 0.35,
  });

  private readonly headlight = new THREE.SpotLight(0xfff0d0, 0, 7, 0.26, 0.6, 0.9);
  private readonly beam: THREE.Mesh<THREE.ConeGeometry, THREE.ShaderMaterial>;
  private readonly aim = new THREE.Vector3(0, 0.7, -CHAIR_RADIUS);
  private readonly lamp = new THREE.Vector3(0, 3.6, -CHAIR_RADIUS * 0.7);
  private readonly wantAim = new THREE.Vector3();
  private readonly wantLamp = new THREE.Vector3();

  constructor() {
    this.group.add(this.bellsGroup, this.headlight, this.headlight.target);

    // Cone with its tip at the lamp and its axis along +Z, so lookAt() aims it
    const beamGeo = new THREE.ConeGeometry(0.85, 1, 28, 1, true);
    beamGeo.translate(0, -0.5, 0);
    beamGeo.rotateX(-Math.PI / 2);
    // Soft light in dusty air: fades towards the cone's outline and towards its far end
    const beamMat = new THREE.ShaderMaterial({
      uniforms: { strength: { value: 0 }, tint: { value: new THREE.Color(0xffe2ae) } },
      vertexShader: `
        varying vec3 vNormalView;
        varying vec3 vToEye;
        varying float vAlong;
        void main() {
          vec4 p = modelViewMatrix * vec4(position, 1.0);
          vNormalView = normalize(normalMatrix * normal);
          vToEye = -p.xyz;
          vAlong = position.z;
          gl_Position = projectionMatrix * p;
        }`,
      fragmentShader: `
        uniform float strength;
        uniform vec3 tint;
        varying vec3 vNormalView;
        varying vec3 vToEye;
        varying float vAlong;
        void main() {
          float facing = abs(dot(normalize(vNormalView), normalize(vToEye)));
          float fade = pow(facing, 2.5) * smoothstep(1.0, 0.25, vAlong) * smoothstep(0.0, 0.1, vAlong);
          gl_FragColor = vec4(tint, strength * fade);
        }`,
      transparent: true,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.beam = new THREE.Mesh(beamGeo, beamMat);
    this.beam.raycast = () => {};
    this.group.add(this.beam);
  }

  public syncSeats(angles: Map<SeatId, number>): void {
    const same =
      angles.size === this.angles.size &&
      [...angles].every(([seat, angle]) => this.angles.get(seat) === angle);
    if (same) return;
    this.angles = new Map(angles);
    this.clearBells();
    for (const [seat, angle] of this.angles) this.buildBell(seat, angle);
  }

  private buildBell(seat: SeatId, angle: number): void {
    const own = seat === 0;
    const group = new THREE.Group();
    if (own) {
      group.position.copy(OWN_BELL_POS);
    } else {
      group.position.set(
        Math.cos(angle) * BELL_RADIUS - Math.sin(angle) * BELL_SIDE,
        0.125,
        Math.sin(angle) * BELL_RADIUS + Math.cos(angle) * BELL_SIDE
      );
    }

    const domeMat = new THREE.MeshStandardMaterial({
      color: 0xe3b94e,
      emissive: 0x92400e,
      emissiveIntensity: 0.2,
      roughness: 0.25,
      metalness: 0.85,
    });
    const bell = new THREE.Group();
    const base = new THREE.Mesh(this.baseGeo, this.baseMat);
    base.position.y = 0.02;
    const dome = new THREE.Mesh(this.domeGeo, domeMat);
    dome.position.y = 0.04;
    const plunger = new THREE.Mesh(this.plungerGeo, domeMat);
    plunger.position.y = 0.17;
    bell.add(base, dome, plunger);
    bell.visible = !own; // Your own, clickable bell is part of the table
    group.add(bell);

    // The countdown: a ring of light round the bell that runs out with the turn
    const inner = own ? 0.29 : 0.2;
    const ringGeo = new THREE.RingGeometry(inner, inner + 0.07, RING_SEGMENTS, 1, Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x4ff0a0,
      side: THREE.DoubleSide,
      transparent: true,
      depthWrite: false,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.014;
    group.add(ring);

    const canvas = document.createElement('canvas');
    canvas.width = LABEL_W;
    canvas.height = LABEL_H;
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const label = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false, fog: false })
    );
    label.center.set(0.5, 0);
    this.sizeLabel(label, seat);
    label.position.y = own ? 0.3 : 0.22;
    label.raycast = () => {};
    group.add(label);

    this.bellsGroup.add(group);
    this.bells.push({
      seat,
      group,
      bell,
      domeMat,
      ringMat,
      ringGeo,
      label,
      ctx: canvas.getContext('2d')!,
      texture,
      labelKey: '',
    });
  }

  public sync(snapshot: BoardStateSnapshot): void {
    const playing = snapshot.phase === 'play' && snapshot.gameStatus === 'playing';
    const active = playing ? snapshot.activeSeat : null;
    if (active !== null && active !== this.activeSeat) this.ringTimer = 0.7;
    this.activeSeat = active;
    this.timeLeft = Math.max(0, Math.ceil(snapshot.turnTimeLeft));
    const share = Math.min(1, snapshot.turnTimeLeft / snapshot.turnTimeMax);

    for (const b of this.bells) {
      const isActive = b.seat === active;
      const low = isActive && this.timeLeft <= LOW_TIME;
      b.ringMat.visible = isActive;
      b.ringMat.color.setHex(low ? 0xff5a4a : 0x4ff0a0);
      b.ringGeo.setDrawRange(0, Math.ceil(share * RING_SEGMENTS) * 6);

      const cards = snapshot.cards.filter((c) => c.zone === 'hand' && c.ownerSeat === b.seat).length;
      const name =
        b.seat === snapshot.localSeat ? 'You' : snapshot.playerNames[b.seat] ?? `P${b.seat + 1}`;
      const out = snapshot.eliminatedSeats.includes(b.seat);
      const missed = !out && (snapshot.misfiresBySeat?.[b.seat] ?? 0) > 0;
      const note = out
        ? 'Out'
        : `${snapshot.online && snapshot.botSeats.includes(b.seat) ? 'Bot, ' : ''}${cards} ${cards === 1 ? 'card' : 'cards'}${missed ? ', 1 misfire' : ''}`;
      this.drawLabel(b, name, note, isActive ? this.timeLeft : null, low, out);
    }
  }

  private drawLabel(
    b: SeatBell,
    name: string,
    note: string,
    seconds: number | null,
    low: boolean,
    out: boolean
  ): void {
    const key = [name, note, seconds, low, out].join('|');
    if (key === b.labelKey) return;
    b.labelKey = key;

    const { ctx } = b;
    ctx.clearRect(0, 0, LABEL_W, LABEL_H);
    ctx.globalAlpha = out ? 0.6 : 1;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    if (seconds !== null) {
      ctx.fillStyle = low ? '#ff6a5a' : '#7dffbd';
      ctx.font = '800 72px Inter, sans-serif';
      ctx.fillText(String(seconds), LABEL_W / 2, 40);
    }

    ctx.fillStyle = 'rgba(10, 12, 18, 0.86)';
    ctx.beginPath();
    ctx.roundRect(4, 82, LABEL_W - 8, 90, 18);
    ctx.fill();
    ctx.lineWidth = 5;
    ctx.strokeStyle = seconds !== null ? (low ? '#ff6a5a' : '#4ff0a0') : 'rgba(217, 174, 70, 0.35)';
    ctx.stroke();

    ctx.fillStyle = SEAT_COLORS[b.seat % SEAT_COLORS.length];
    ctx.beginPath();
    ctx.arc(34, 108, 11, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#f5ecd7';
    ctx.font = '700 38px Inter, sans-serif';
    ctx.fillText(name, LABEL_W / 2 + 10, 109, LABEL_W - 90);
    ctx.fillStyle = out ? '#ff8a8a' : '#cfc6b0';
    ctx.font = '600 29px Inter, sans-serif';
    ctx.fillText(note, LABEL_W / 2, 148, LABEL_W - 30);
    ctx.globalAlpha = 1;
    b.texture.needsUpdate = true;
  }

  /** Bigger name tags for small screens. */
  public setCompact(compact: boolean): void {
    this.bellsGroup.userData.tagScale = compact ? 1.45 : 1;
    for (const b of this.bells) this.sizeLabel(b.label, b.seat);
  }

  private sizeLabel(label: THREE.Sprite, seat: SeatId): void {
    const width = (seat === 0 ? 0.62 : 0.92) * (this.bellsGroup.userData.tagScale ?? 1);
    label.scale.set(width, (width * LABEL_H) / LABEL_W, 1);
  }

  /** At the Evidence Board the tags and the beam would stand in front of the tiles. */
  public setBoardView(boardView: boolean): void {
    this.boardView = boardView;
    this.bellsGroup.visible = !boardView;
  }

  public update(dt: number, elapsed: number): void {
    this.ringTimer = Math.max(0, this.ringTimer - dt);
    for (const b of this.bells) {
      const isActive = b.seat === this.activeSeat;
      const low = isActive && this.timeLeft <= LOW_TIME;
      b.bell.rotation.z = isActive ? Math.sin(this.ringTimer * 48) * 0.3 * this.ringTimer : 0;
      b.domeMat.emissive.setHex(low ? 0xdc2626 : isActive ? 0x2e9d7b : 0x92400e);
      b.domeMat.emissiveIntensity = isActive ? 0.75 + Math.sin(elapsed * (low ? 9 : 4)) * 0.3 : 0.2;
    }

    const angle = this.activeSeat === null ? undefined : this.angles.get(this.activeSeat);
    const on = angle !== undefined && !this.boardView;
    if (angle !== undefined) {
      const x = Math.cos(angle);
      const z = Math.sin(angle);
      // On your own turn it lights the table in front of you, not the back of your cards
      const aimRadius = this.activeSeat === 0 ? 2.2 : CHAIR_RADIUS - 0.1;
      this.wantAim.set(x * aimRadius, this.activeSeat === 0 ? 0.12 : 0.55, z * aimRadius);
      // Hung well in front of the player, so it lights the face and not just the hat
      const lampRadius = this.activeSeat === 0 ? 1.6 : 1.5;
      this.wantLamp.set(x * lampRadius, 3.3, z * lampRadius);
      const alpha = 1 - Math.exp(-6 * dt);
      this.aim.lerp(this.wantAim, alpha);
      this.lamp.lerp(this.wantLamp, alpha);
      this.headlight.position.copy(this.lamp);
      this.headlight.target.position.copy(this.aim);
      this.beam.position.copy(this.lamp);
      this.beam.lookAt(this.aim);
      this.beam.scale.set(1, 1, this.lamp.distanceTo(this.aim));
    }
    const fade = 1 - Math.exp(-8 * dt);
    this.headlight.intensity += ((on ? (this.activeSeat === 0 ? 12 : 26) : 0) - this.headlight.intensity) * fade;
    const strength = this.beam.material.uniforms.strength;
    strength.value += ((on && this.activeSeat !== 0 ? 0.13 : 0) - strength.value) * fade;
    this.beam.visible = strength.value > 0.002;
  }

  private clearBells(): void {
    for (const b of this.bells) {
      this.bellsGroup.remove(b.group);
      b.domeMat.dispose();
      b.ringMat.dispose();
      b.ringGeo.dispose();
      b.texture.dispose();
      b.label.material.dispose();
    }
    this.bells = [];
  }

  public dispose(): void {
    this.clearBells();
    this.baseGeo.dispose();
    this.domeGeo.dispose();
    this.plungerGeo.dispose();
    this.baseMat.dispose();
    this.beam.geometry.dispose();
    this.beam.material.dispose();
    this.headlight.dispose();
  }
}
