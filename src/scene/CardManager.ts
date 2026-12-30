import * as THREE from 'three';
import {
  MANOR_LOCATIONS,
  MANOR_SUSPECTS,
  MANOR_WEAPONS,
  type BoardSlot,
  type CameraPreset,
  type CardData,
  type ManorCardDef,
  type SeatId,
  type TableAnimationEvent,
} from '../types';
import { CARD_THICKNESS, CardMesh } from './CardMesh';
import { OPPONENT_HAND_RADIUS } from './tableLayout';

const ALL_MANOR_CARDS: readonly ManorCardDef[] = [
  ...MANOR_SUSPECTS,
  ...MANOR_WEAPONS,
  ...MANOR_LOCATIONS,
];

const CATEGORY_COLOR: Record<ManorCardDef['category'], string> = {
  suspect: '#ef4444',
  weapon: '#f59e0b',
  location: '#14b8a6',
};

interface AnimCardEntry {
  mesh: CardMesh;
  startPos: THREE.Vector3;
  startRotY: number;
  startTiltX: number;
  startFanY: number;
  holdPos: THREE.Vector3;
  holdRotY: number;
  holdTiltX: number;
  holdFanY: number;
  endPos: THREE.Vector3;
  endRotY: number;
  endTiltX: number;
  endFanY: number;
  startQuat?: THREE.Quaternion;
  holdQuat?: THREE.Quaternion;
  endQuat?: THREE.Quaternion;
  startScale?: number;
  holdScale?: number;
  endScale?: number;
  shake?: boolean;
  shrinkOnExit?: boolean;
}

interface ActiveAnimation {
  id: number;
  kind: TableAnimationEvent['kind'];
  elapsed: number;
  enterDuration: number;
  holdDuration: number;
  exitDuration: number;
  hiddenSourceCardId?: string;
  entries: AnimCardEntry[];
}

function easeOutCubic(t: number): number {
  const u = 1 - Math.min(1, Math.max(0, t));
  return 1 - u * u * u;
}

function easeInCubic(t: number): number {
  const u = Math.min(1, Math.max(0, t));
  return u * u * u;
}

export class CardManager {
  public readonly group: THREE.Group;

  private readonly cardMeshes = new Map<string, CardMesh>();
  private readonly cardMeta = new Map<string, { cardKey: string; ownerSeat: number | null }>();
  private readonly activeAnimations: ActiveAnimation[] = [];
  private readonly hiddenByAnimCardIds = new Set<string>();
  private povHandCardIds: string[] = [];
  private povHandCardIdSet = new Set<string>();
  private currentPovMode: 'table' | 'board' = 'table';
  private povHandTuck = 0;
  private hoveredCardId: string | null = null;
  private selectedCardId: string | null = null;
  private readonly tempVec = new THREE.Vector3();
  private readonly camPos = new THREE.Vector3();
  private readonly camQuat = new THREE.Quaternion();
  private readonly localCardPos = new THREE.Vector3();
  private readonly localCardQuat = new THREE.Quaternion();
  private readonly worldCardQuat = new THREE.Quaternion();
  private readonly qCardTilt = new THREE.Quaternion();
  private readonly qCardFan = new THREE.Quaternion();
  private readonly xAxis = new THREE.Vector3(1, 0, 0);
  private readonly zAxis = new THREE.Vector3(0, 0, 1);

  constructor(parentGroup?: THREE.Group) {
    this.group = new THREE.Group();
    this.group.name = 'CardManagerGroup';
    if (parentGroup) {
      parentGroup.add(this.group);
    }
  }

  public getGroup(): THREE.Group {
    return this.group;
  }

  public syncCards(
    cards: CardData[],
    slots: BoardSlot[],
    selectedCardId: string | null,
    povSeat: SeatId = 0,
    cameraPreset: CameraPreset = 'seat',
    povMode: 'table' | 'board' = 'table',
    highlightCardKeys?: string[]
  ): void {
    this.selectedCardId = selectedCardId;
    this.currentPovMode = povMode;
    const highlightKeySet = new Set(highlightCardKeys ?? []);

    const slotByCardId = new Map<string, BoardSlot>();
    const slotByKey = new Map<string, BoardSlot>();
    const fallbackSlotByZone = new Map<string, BoardSlot>();
    const handSlotsBySeat = new Map<SeatId, BoardSlot[]>();

    for (const slot of slots) {
      if (slot.occupiedByCardId) {
        slotByCardId.set(slot.occupiedByCardId, slot);
      }
      const key = `${slot.zone}:${slot.seatIndex ?? 'none'}:${slot.slotIndex}`;
      slotByKey.set(key, slot);
      if (!fallbackSlotByZone.has(slot.zone)) {
        fallbackSlotByZone.set(slot.zone, slot);
      }
      if (slot.zone === 'hand' && slot.seatIndex !== null) {
        const list = handSlotsBySeat.get(slot.seatIndex) ?? [];
        list.push(slot);
        handSlotsBySeat.set(slot.seatIndex, list);
      }
    }

    // Group hand cards per seat so we can fan them cleanly
    const handCardsBySeat = new Map<SeatId, CardData[]>();
    for (const card of cards) {
      if (card.zone === 'hand' && card.ownerSeat !== null) {
        const list = handCardsBySeat.get(card.ownerSeat) ?? [];
        list.push(card);
        handCardsBySeat.set(card.ownerSeat, list);
      }
    }
    for (const list of handCardsBySeat.values()) {
      list.sort((a, b) => a.slotIndex - b.slotIndex);
    }

    // Precompute center seat angle for each seat from its hand slots
    const seatCenterAngle = new Map<SeatId, number>();
    for (const [seat, seatSlots] of handSlotsBySeat.entries()) {
      seatSlots.sort((a, b) => a.slotIndex - b.slotIndex);
      const midSlot = seatSlots[Math.floor(seatSlots.length / 2)];
      seatCenterAngle.set(seat, midSlot ? midSlot.rotationY : 0);
    }

    // Track Seat 0 POV hand cards in sorted order for camera-anchored bottom-of-POV layout
    const povHand = handCardsBySeat.get(povSeat) ?? [];
    this.povHandCardIds = povHand.map((c) => c.id);
    this.povHandCardIdSet = new Set(this.povHandCardIds);

    // Track stack counts per slot so deck/discard piles stack cleanly
    const stackCountBySlotId = new Map<string, number>();
    const activeIds = new Set<string>();

    for (const card of cards) {
      activeIds.add(card.id);
      this.cardMeta.set(card.id, { cardKey: card.cardKey, ownerSeat: card.ownerSeat });

      const isHandCard = card.zone === 'hand' && card.ownerSeat !== null;
      const isActivePlayerHand = isHandCard && card.ownerSeat === povSeat;
      const isOpponentHand = isHandCard && card.ownerSeat !== povSeat;

      const effectiveFaceUp = isActivePlayerHand
        ? true
        : isOpponentHand
          ? false
          : card.faceUp;

      let mesh = this.cardMeshes.get(card.id);
      const isNew = !mesh;
      if (!mesh) {
        mesh = new CardMesh(card);
        mesh.updateCardData(card, effectiveFaceUp);
        this.cardMeshes.set(card.id, mesh);
        this.group.add(mesh.root);
      } else {
        mesh.updateCardData(card, effectiveFaceUp);
      }

      if (isHandCard && card.ownerSeat !== null) {
        const seatHand = handCardsBySeat.get(card.ownerSeat) ?? [card];
        const idxInHand = Math.max(
          0,
          seatHand.findIndex((c) => c.id === card.id)
        );
        const centeredIdx = idxInHand - (seatHand.length - 1) / 2;
        const seatAngle = seatCenterAngle.get(card.ownerSeat) ?? 0;

        let baseRadius: number;
        let baseY: number;
        let tiltX: number;
        let arcAngleStep: number;
        let fanStep: number;
        let archDrop: number;
        let depthStep: number;

        const spanCount = Math.max(1, seatHand.length - 1);

        if (isActivePlayerHand && cameraPreset === 'seat') {
          // Initial fallback position before update(dt, camera) anchors to camera POV
          baseRadius = 2.35;
          baseY = 0.85;
          tiltX = 0.85;
          arcAngleStep = seatHand.length > 5 ? Math.min(0.14, 0.72 / spanCount) : 0.14;
          fanStep = -(seatHand.length > 5 ? Math.min(0.075, 0.42 / spanCount) : 0.075);
          archDrop = seatHand.length > 5 ? 0.018 : 0.035;
          depthStep = 0.012;
        } else if (isActivePlayerHand) {
          baseRadius = 2.35;
          baseY = 0.85;
          tiltX = 0.52;
          arcAngleStep = seatHand.length > 5 ? Math.min(0.16, 0.82 / spanCount) : 0.16;
          fanStep = -(seatHand.length > 5 ? Math.min(0.06, 0.34 / spanCount) : 0.06);
          archDrop = seatHand.length > 5 ? 0.014 : 0.025;
          depthStep = 0.01;
        } else {
          // Opponent Victorian figure rests small cards (0.28) on the table edge, so their face and clothes show
          baseRadius = OPPONENT_HAND_RADIUS;
          baseY = 0.22;
          tiltX = effectiveFaceUp ? 0.98 : -0.98;
          arcAngleStep = seatHand.length > 5 ? Math.min(0.08, 0.42 / spanCount) : 0.08;
          const rawFan = seatHand.length > 5 ? Math.min(0.045, 0.24 / spanCount) : 0.045;
          fanStep = effectiveFaceUp ? -rawFan : rawFan;
          archDrop = 0.008;
          depthStep = 0.006;
        }

        const cardAngle = seatAngle + centeredIdx * arcAngleStep;
        const r = baseRadius + centeredIdx * depthStep;
        const y = baseY - Math.abs(centeredIdx) * archDrop;

        this.tempVec.set(Math.sin(cardAngle) * r, y, Math.cos(cardAngle) * r);
        if (!(isActivePlayerHand && cameraPreset === 'seat' && mesh.isPovAnchored())) {
          mesh.setTargetTransform(
            this.tempVec,
            seatAngle,
            isNew,
            tiltX,
            centeredIdx * fanStep,
            isOpponentHand ? 0.28 : 0.46
          );
        }
      } else {
        mesh.root.visible = true;
        const slot =
          slotByCardId.get(card.id) ??
          slotByKey.get(`${card.zone}:${card.ownerSeat ?? 'none'}:${card.slotIndex}`) ??
          fallbackSlotByZone.get(card.zone);

        if (slot) {
          const stackIdx = stackCountBySlotId.get(slot.id) ?? 0;
          stackCountBySlotId.set(slot.id, stackIdx + 1);

          const tableScale = 0.62;
          const stackOffsetY =
            slot.zone === 'deck' || slot.zone === 'discard'
              ? stackIdx * (CARD_THICKNESS * tableScale + 0.004)
              : 0;

          this.tempVec.set(
            slot.position.x,
            slot.position.y + CARD_THICKNESS * tableScale * 0.5 + 0.015 + stackOffsetY,
            slot.position.z
          );
          mesh.setTargetTransform(this.tempVec, slot.rotationY, isNew, 0, 0, tableScale);
        } else {
          this.tempVec.set(0, CARD_THICKNESS * 0.62 * 0.5 + 0.015, 0);
          mesh.setTargetTransform(this.tempVec, 0, isNew, 0, 0, 0.62);
        }
      }

      mesh.setSelected(card.id === this.selectedCardId);
      mesh.setHovered(card.id === this.hoveredCardId);
      mesh.setActionHighlight(
        isActivePlayerHand && highlightKeySet.has(card.cardKey)
      );
      if (this.hiddenByAnimCardIds.has(card.id)) {
        mesh.root.visible = false;
      }
    }

    // Remove cards that no longer exist
    for (const [id, mesh] of this.cardMeshes.entries()) {
      if (!activeIds.has(id)) {
        this.group.remove(mesh.root);
        mesh.dispose();
        this.cardMeshes.delete(id);
        this.cardMeta.delete(id);
        this.hiddenByAnimCardIds.delete(id);
        if (this.hoveredCardId === id) {
          this.hoveredCardId = null;
        }
      }
    }
  }

  private getSeatOrigin(
    seat: number,
    slots: BoardSlot[]
  ): { pos: THREE.Vector3; angle: number } {
    const seatSlots = slots
      .filter((s) => s.zone === 'hand' && s.seatIndex === seat)
      .sort((a, b) => a.slotIndex - b.slotIndex);
    const midSlot = seatSlots[Math.floor(seatSlots.length / 2)];
    const angle = midSlot ? midSlot.rotationY : 0;
    const radius = OPPONENT_HAND_RADIUS;
    return {
      pos: new THREE.Vector3(Math.sin(angle) * radius, 0.46, Math.cos(angle) * radius),
      angle,
    };
  }

  private createTempCardData(
    cardKey: string,
    animId: number,
    suffix: string,
    faceUp: boolean
  ): CardData {
    const def = ALL_MANOR_CARDS.find((c) => c.id === cardKey) ?? ALL_MANOR_CARDS[0];
    return {
      id: `__anim_${animId}_${suffix}`,
      cardKey: def.id,
      category: def.category,
      label: def.label,
      faceUp,
      ownerSeat: null,
      zone: 'center',
      slotIndex: 0,
      color: CATEGORY_COLOR[def.category],
      isSecretTarget: false,
    };
  }

  public triggerAnimation(anim: TableAnimationEvent, slots: BoardSlot[]): void {
    const entries: AnimCardEntry[] = [];

    if (anim.kind === 'suggest') {
      const origin = this.getSeatOrigin(anim.seat, slots);
      const offsetsX = [-0.72, 0, 0.72];
      const offsetsY = [0.62, 0.68, 0.62];
      const fanAngles = [-0.12, 0, 0.12];

      anim.cardKeys.forEach((key, idx) => {
        const cardData = this.createTempCardData(key, anim.id, `sug_${idx}`, true);
        const mesh = new CardMesh(cardData);
        mesh.setCustomHighlight(0xfbbf24);
        mesh.setTargetTransform(origin.pos, origin.angle, true, 0.6, 0, 0.46);
        this.group.add(mesh.root);

        entries.push({
          mesh,
          startPos: origin.pos.clone(),
          startRotY: origin.angle,
          startTiltX: 0.6,
          startFanY: 0,
          holdPos: new THREE.Vector3(offsetsX[idx], offsetsY[idx], 1.4),
          holdRotY: 0,
          holdTiltX: 0.85,
          holdFanY: fanAngles[idx],
          endPos: new THREE.Vector3(offsetsX[idx], 0.12, 1.4),
          endRotY: 0,
          endTiltX: 0.3,
          endFanY: fanAngles[idx],
          startScale: 0.46,
          holdScale: 0.62,
          endScale: 0.01,
          shrinkOnExit: true,
        });
      });

      this.activeAnimations.push({
        id: anim.id,
        kind: 'suggest',
        elapsed: 0,
        enterDuration: 0.45,
        holdDuration: 2.2,
        exitDuration: 0.45,
        entries,
      });
    } else if (anim.kind === 'show') {
      const fromOrigin = this.getSeatOrigin(anim.fromSeat, slots);
      const toOrigin = this.getSeatOrigin(anim.toSeat, slots);
      const showFaceUp = anim.faceUpToLocal;

      // Locate exact CardMesh in fromSeat's hand
      let sourceCardId: string | undefined;
      let sourceMesh: CardMesh | undefined;
      for (const [id, meta] of this.cardMeta.entries()) {
        if (meta.cardKey === anim.cardKey && meta.ownerSeat === anim.fromSeat) {
          sourceCardId = id;
          sourceMesh = this.cardMeshes.get(id);
          break;
        }
      }

      const startPos = sourceMesh
        ? sourceMesh.root.position.clone()
        : fromOrigin.pos.clone();
      const startQuat = sourceMesh ? sourceMesh.root.quaternion.clone() : undefined;
      const startScale = sourceMesh ? sourceMesh.root.scale.x : 0.34;

      if (sourceMesh && sourceCardId) {
        sourceMesh.root.visible = false;
        this.hiddenByAnimCardIds.add(sourceCardId);
      }

      const cardData = this.createTempCardData(anim.cardKey, anim.id, 'show', showFaceUp);
      const mesh = new CardMesh(cardData);
      mesh.setCustomHighlight(0x38bdf8);
      if (startQuat) {
        mesh.setWorldPose(startPos, startQuat, startScale);
      } else {
        mesh.setTargetTransform(startPos, fromOrigin.angle, true, 0.6, 0, startScale);
      }
      this.group.add(mesh.root);

      let holdPos: THREE.Vector3;
      let holdRotY: number;
      let holdTiltX: number;

      if (anim.toSeat === 0 && showFaceUp) {
        // Glide across the compact table in front of Seat 0's POV
        holdPos = new THREE.Vector3(0, 1.25, 2.3);
        holdRotY = 0;
        holdTiltX = 0.85;
      } else {
        holdPos = fromOrigin.pos.clone().lerp(toOrigin.pos, 0.55);
        holdPos.y = 1.25;
        holdRotY = toOrigin.angle;
        holdTiltX = showFaceUp ? 0.8 : -0.8;
      }

      const holdQuat = new THREE.Quaternion()
        .setFromAxisAngle(new THREE.Vector3(0, 1, 0), holdRotY)
        .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), holdTiltX))
        .multiply(
          new THREE.Quaternion().setFromAxisAngle(
            new THREE.Vector3(0, 0, 1),
            showFaceUp ? 0 : Math.PI
          )
        );

      entries.push({
        mesh,
        startPos,
        startRotY: fromOrigin.angle,
        startTiltX: 0.6,
        startFanY: 0,
        holdPos,
        holdRotY,
        holdTiltX,
        holdFanY: 0,
        endPos: startPos.clone(),
        endRotY: fromOrigin.angle,
        endTiltX: 0.6,
        endFanY: 0,
        startQuat,
        holdQuat,
        endQuat: startQuat ? startQuat.clone() : undefined,
        startScale,
        holdScale: 0.64,
        endScale: startScale,
        shrinkOnExit: false,
      });

      this.activeAnimations.push({
        id: anim.id,
        kind: 'show',
        elapsed: 0,
        enterDuration: 0.45,
        holdDuration: 1.8,
        exitDuration: 0.45,
        hiddenSourceCardId: sourceCardId,
        entries,
      });
    } else if (anim.kind === 'accuse') {
      const origin = this.getSeatOrigin(anim.seat, slots);
      const startLift = origin.pos.clone();
      startLift.y += 0.85;

      const offsetsX = [-0.72, 0, 0.72];
      const highlightColor = anim.correct ? 0xfbbf24 : 0xef4444;

      anim.cardKeys.forEach((key, idx) => {
        const cardData = this.createTempCardData(key, anim.id, `acc_${idx}`, true);
        const mesh = new CardMesh(cardData);
        mesh.setCustomHighlight(highlightColor);
        mesh.setTargetTransform(startLift, origin.angle, true, 0.4, 0, 0.46);
        this.group.add(mesh.root);

        entries.push({
          mesh,
          startPos: startLift.clone(),
          startRotY: origin.angle,
          startTiltX: 0.4,
          startFanY: 0,
          holdPos: new THREE.Vector3(offsetsX[idx], 0.35, 1),
          holdRotY: 0,
          holdTiltX: 0.28,
          holdFanY: 0,
          endPos: new THREE.Vector3(offsetsX[idx], 0.04, 1),
          endRotY: 0,
          endTiltX: 0.05,
          endFanY: 0,
          startScale: 0.46,
          holdScale: 0.62,
          endScale: 0.01,
          shake: !anim.correct,
          shrinkOnExit: true,
        });
      });

      this.activeAnimations.push({
        id: anim.id,
        kind: 'accuse',
        elapsed: 0,
        enterDuration: 0.38,
        holdDuration: 2.5,
        exitDuration: 0.45,
        entries,
      });
    }
  }

  private updateAnimations(dt: number): void {
    for (let i = this.activeAnimations.length - 1; i >= 0; i--) {
      const anim = this.activeAnimations[i];
      anim.elapsed += dt;

      const total = anim.enterDuration + anim.holdDuration + anim.exitDuration;
      if (anim.elapsed >= total) {
        for (const entry of anim.entries) {
          this.group.remove(entry.mesh.root);
          entry.mesh.dispose();
        }
        if (anim.hiddenSourceCardId) {
          this.hiddenByAnimCardIds.delete(anim.hiddenSourceCardId);
          const src = this.cardMeshes.get(anim.hiddenSourceCardId);
          if (src) {
            src.root.visible = true;
          }
        }
        this.activeAnimations.splice(i, 1);
        continue;
      }

      for (const entry of anim.entries) {
        if (anim.elapsed < anim.enterDuration) {
          const t = easeOutCubic(anim.elapsed / anim.enterDuration);
          this.tempVec.lerpVectors(entry.startPos, entry.holdPos, t);
          if (entry.startQuat && entry.holdQuat) {
            this.worldCardQuat.slerpQuaternions(entry.startQuat, entry.holdQuat, t);
            const s = THREE.MathUtils.lerp(entry.startScale ?? 1, entry.holdScale ?? 1.04, t);
            entry.mesh.setWorldPose(this.tempVec, this.worldCardQuat, s);
          } else {
            const rotY = THREE.MathUtils.lerp(entry.startRotY, entry.holdRotY, t);
            const tiltX = THREE.MathUtils.lerp(entry.startTiltX, entry.holdTiltX, t);
            const fanY = THREE.MathUtils.lerp(entry.startFanY, entry.holdFanY, t);
            const s = THREE.MathUtils.lerp(entry.startScale ?? 0.46, entry.holdScale ?? 0.62, t);
            entry.mesh.setTargetTransform(this.tempVec, rotY, true, tiltX, fanY, s);
          }
        } else if (anim.elapsed < anim.enterDuration + anim.holdDuration) {
          const holdElapsed = anim.elapsed - anim.enterDuration;
          this.tempVec.copy(entry.holdPos);
          if (entry.shake && holdElapsed < 0.7) {
            const decay = 1 - holdElapsed / 0.7;
            this.tempVec.x += Math.sin(holdElapsed * 48) * 0.11 * decay;
          }
          if (entry.holdQuat) {
            entry.mesh.setWorldPose(this.tempVec, entry.holdQuat, entry.holdScale ?? 0.64);
          } else {
            entry.mesh.setTargetTransform(
              this.tempVec,
              entry.holdRotY,
              true,
              entry.holdTiltX,
              entry.holdFanY,
              entry.holdScale ?? 0.62
            );
          }
        } else {
          const exitElapsed = anim.elapsed - anim.enterDuration - anim.holdDuration;
          const t = easeInCubic(exitElapsed / anim.exitDuration);
          this.tempVec.lerpVectors(entry.holdPos, entry.endPos, t);
          if (entry.holdQuat && entry.endQuat) {
            this.worldCardQuat.slerpQuaternions(entry.holdQuat, entry.endQuat, t);
            const s = THREE.MathUtils.lerp(entry.holdScale ?? 0.64, entry.endScale ?? 0.46, t);
            entry.mesh.setWorldPose(this.tempVec, this.worldCardQuat, s);
          } else {
            const rotY = THREE.MathUtils.lerp(entry.holdRotY, entry.endRotY, t);
            const tiltX = THREE.MathUtils.lerp(entry.holdTiltX, entry.endTiltX, t);
            const fanY = THREE.MathUtils.lerp(entry.holdFanY, entry.endFanY, t);
            const s = entry.shrinkOnExit
              ? Math.max(0.01, (entry.holdScale ?? 0.62) * (1 - t))
              : entry.holdScale ?? 0.62;
            entry.mesh.setTargetTransform(this.tempVec, rotY, true, tiltX, fanY, s);
          }
        }
        entry.mesh.update(dt);
      }
    }
  }

  private updatePovHandCards(camera: THREE.Camera): void {
    const count = this.povHandCardIds.length;
    if (count === 0) return;

    camera.updateMatrixWorld();
    camera.getWorldPosition(this.camPos);
    camera.getWorldQuaternion(this.camQuat);

    const span = Math.max(1, count - 1);
    const spacingX = count > 5 ? Math.min(0.115, 0.72 / span) : 0.115;
    const fanStep = count > 5 ? Math.min(0.042, 0.22 / span) : 0.042;
    const baseScale = (count > 6 ? 0.106 : 0.116) * (1 - this.povHandTuck * 0.45);
    const tuckDrop = this.povHandTuck * 0.55;

    for (let i = 0; i < count; i++) {
      const cardId = this.povHandCardIds[i];
      const mesh = this.cardMeshes.get(cardId);
      if (!mesh) continue;

      mesh.root.visible =
        this.povHandTuck < 0.96 && !this.hiddenByAnimCardIds.has(cardId);
      if (!mesh.root.visible) continue;

      const centeredIdx = i - (count - 1) / 2;
      const lift = mesh.getPovLift();

      // Tucked low at bottom of POV; Inscryption-style hover pop-up lifts up & closer
      const localX = centeredIdx * spacingX;
      const localY = -0.56 - Math.abs(centeredIdx) * 0.006 + lift - tuckDrop;
      const localZ = -1.58 + centeredIdx * 0.004 + lift * 1.45;

      this.localCardPos.set(localX, localY, localZ).applyQuaternion(this.camQuat);
      this.tempVec.copy(this.camPos).add(this.localCardPos);

      // Rotate card front (+Y) toward camera (+Z) with slight upward tilt, plus gentle fan
      this.qCardFan.setFromAxisAngle(this.zAxis, -centeredIdx * fanStep);
      this.qCardTilt.setFromAxisAngle(this.xAxis, Math.PI / 2 - 0.24);
      this.localCardQuat.copy(this.qCardFan).multiply(this.qCardTilt);
      this.worldCardQuat.copy(this.camQuat).multiply(this.localCardQuat);

      mesh.setCameraAnchoredTransform(this.tempVec, this.worldCardQuat, baseScale);
    }
  }

  public update(dt: number, camera?: THREE.Camera): void {
    const clampedDt = Math.min(Math.max(dt, 0), 0.1);
    const targetTuck = this.currentPovMode === 'board' ? 1 : 0;
    this.povHandTuck = THREE.MathUtils.lerp(
      this.povHandTuck,
      targetTuck,
      1 - Math.exp(-12 * clampedDt)
    );
    if (camera) {
      this.updatePovHandCards(camera);
    }
    for (const mesh of this.cardMeshes.values()) {
      mesh.update(clampedDt);
    }
    this.updateAnimations(clampedDt);
  }

  public raycastCard(raycaster: THREE.Raycaster): string | null {
    const hits = raycaster.intersectObjects(this.group.children, true);
    for (const hit of hits) {
      let obj: THREE.Object3D | null = hit.object;
      while (obj && obj !== this.group) {
        if (typeof obj.userData.cardId === 'string') {
          if (obj.userData.cardId.startsWith('__anim_')) {
            break;
          }
          if (
            this.currentPovMode === 'board' &&
            this.povHandCardIdSet.has(obj.userData.cardId)
          ) {
            break;
          }
          return obj.userData.cardId;
        }
        obj = obj.parent;
      }
    }
    return null;
  }

  public setHoveredCard(cardId: string | null): void {
    if (this.hoveredCardId === cardId) {
      return;
    }
    if (this.hoveredCardId) {
      this.cardMeshes.get(this.hoveredCardId)?.setHovered(false);
    }
    this.hoveredCardId = cardId;
    if (this.hoveredCardId) {
      this.cardMeshes.get(this.hoveredCardId)?.setHovered(true);
    }
  }

  public getCardFaceCanvas(cardId: string): HTMLCanvasElement | null {
    return this.cardMeshes.get(cardId)?.getFaceCanvas() ?? null;
  }

  public getHoveredCardId(): string | null {
    return this.hoveredCardId;
  }

  public dispose(): void {
    for (const mesh of this.cardMeshes.values()) {
      this.group.remove(mesh.root);
      mesh.dispose();
    }
    this.cardMeshes.clear();

    for (const anim of this.activeAnimations) {
      for (const entry of anim.entries) {
        this.group.remove(entry.mesh.root);
        entry.mesh.dispose();
      }
    }
    this.activeAnimations.length = 0;

    this.hoveredCardId = null;
    this.selectedCardId = null;
  }
}
