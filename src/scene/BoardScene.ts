import * as THREE from 'three';
import type {
  BoardSlot,
  BoardStateSnapshot,
  CameraPreset,
  CardCategory,
  SeatId,
  TableAnimationEvent,
} from '../types';
import { CircleBoardMesh } from './CircleBoardMesh';
import { EvidenceBoardMesh, type EvidenceBoardAction } from './EvidenceBoardMesh';
import { LightingAndCamera, type PovCameraMode } from './LightingAndCamera';
import { Notebook3DMesh } from './Notebook3DMesh';
import { RoomAndPlayersMesh } from './RoomAndPlayersMesh';
import { SeatBells } from './SeatBells';

export class BoardScene {
  private readonly container: HTMLElement;
  private readonly scene: THREE.Scene;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly lightingAndCamera: LightingAndCamera;
  private readonly circleBoard: CircleBoardMesh;
  private readonly roomAndPlayers: RoomAndPlayersMesh;
  private readonly seatBells = new SeatBells();
  private readonly evidenceBoard: EvidenceBoardMesh;
  private readonly notebook3D: Notebook3DMesh;
  private readonly cardGroup: THREE.Group;

  private readonly raycaster = new THREE.Raycaster();
  private readonly pointerNdc = new THREE.Vector2();

  private slotClickCb: ((slotId: string) => void) | null = null;
  private emptyClickCb: (() => void) | null = null;
  private cardClickCb: ((cardId: string) => void) | null = null;
  private cardHoverCb: ((cardId: string | null) => void) | null = null;
  private hypothesisPickCb: ((cat: CardCategory, cardKey: string) => void) | null = null;
  private boardActionCb: ((action: EvidenceBoardAction) => void) | null = null;
  private evidenceBoardClickCb: (() => void) | null = null;
  private notebookCellClickCb: ((cardKey: string, seat: number) => void) | null = null;
  private notebookOutsideClickCb: (() => void) | null = null;
  private turnBellClickCb: (() => void) | null = null;
  private rolePlaqueClickCb: (() => void) | null = null;
  private playerClickCb: ((seatIndex: number) => void) | null = null;
  private centerGunClickCb: (() => void) | null = null;
  private cardRaycasterFn: ((raycaster: THREE.Raycaster) => string | null) | null = null;
  private updateCallbacks: Array<
    (dt: number, camera: THREE.PerspectiveCamera, povMode: PovCameraMode) => void
  > = [];

  private seatCount = 4;
  private povInitialized = false;
  private lastSeat0Angle: number | null = null;
  private lastHoveredCardId: string | null = null;
  private pointerDownPos: { x: number; y: number } | null = null;
  private animationFrameId: number | null = null;
  private lastTimestamp = 0;
  private elapsedTime = 0;
  private resizeObserver: ResizeObserver | null = null;

  constructor(container: HTMLElement) {
    this.container = container;

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x030407);
    this.scene.fog = new THREE.FogExp2(0x030407, 0.095);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, matchMedia('(pointer: coarse)').matches ? 1.5 : 2));
    this.renderer.setSize(width, height, true);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;

    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.container.appendChild(this.renderer.domElement);

    this.lightingAndCamera = new LightingAndCamera(
      this.scene,
      this.renderer.domElement,
      width,
      height
    );

    this.circleBoard = new CircleBoardMesh();
    this.scene.add(this.circleBoard.group);
    this.scene.add(this.seatBells.group);

    this.roomAndPlayers = new RoomAndPlayersMesh();
    this.roomAndPlayers.setPovMode(true);
    this.roomAndPlayers.setTopViewMode(false);
    this.scene.add(this.roomAndPlayers.group);

    this.evidenceBoard = new EvidenceBoardMesh();
    this.scene.add(this.evidenceBoard.group);

    this.notebook3D = new Notebook3DMesh();
    this.scene.add(this.notebook3D.group);

    this.cardGroup = new THREE.Group();
    this.cardGroup.name = 'BoardSceneCardGroup';
    this.scene.add(this.cardGroup);

    this.bindEvents();
    this.handleResize();
    this.startLoop();
  }

  private bindEvents(): void {
    const dom = this.renderer.domElement;
    dom.addEventListener('pointerdown', this.handlePointerDown);
    dom.addEventListener('pointerup', this.handlePointerUp);
    dom.addEventListener('pointermove', this.handlePointerMove);
    dom.addEventListener('pointerleave', this.handlePointerLeave);

    window.addEventListener('resize', this.handleResize);
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.handleResize());
      this.resizeObserver.observe(this.container);
    }
  }

  private handleResize = (): void => {
    const width = this.container.clientWidth || window.innerWidth;
    const height = this.container.clientHeight || window.innerHeight;
    if (width <= 0 || height <= 0) return;

    this.lightingAndCamera.resize(width, height);
    this.seatBells.setCompact(height < 480);
    this.renderer.setSize(width, height, true);
  };

  private updatePointerNdc(event: PointerEvent): void {
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    this.pointerNdc.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNdc.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
  }

  private raycastCards(): string | null {
    if (this.cardRaycasterFn) {
      return this.cardRaycasterFn(this.raycaster);
    }
    const hits = this.raycaster.intersectObjects(this.cardGroup.children, true);
    for (const hit of hits) {
      let obj: THREE.Object3D | null = hit.object;
      while (obj && obj !== this.cardGroup) {
        if (typeof obj.userData.cardId === 'string') {
          return obj.userData.cardId;
        }
        obj = obj.parent;
      }
    }
    return null;
  }

  private raycastEvidenceBoard():
    | { type: 'pick'; cat: CardCategory; cardKey: string }
    | { type: 'action'; action: EvidenceBoardAction }
    | { type: 'bg' }
    | null {
    const meshes = this.evidenceBoard.getInteractiveMeshes();
    if (meshes.length === 0) return null;
    const hits = this.raycaster.intersectObjects(meshes, false);
    for (const hit of hits) {
      const pick = hit.object.userData.hypothesisPick as
        | { cat: CardCategory; cardKey: string }
        | undefined;
      if (pick) {
        return { type: 'pick', cat: pick.cat, cardKey: pick.cardKey };
      }
      const action = hit.object.userData.boardAction as EvidenceBoardAction | undefined;
      if (action) {
        return { type: 'action', action };
      }
      if (hit.object.userData.evidenceBoardBg) {
        return { type: 'bg' };
      }
    }
    return null;
  }

  private raycastSlot(): string | null {
    const hits = this.raycaster.intersectObjects(this.circleBoard.getSlotMeshes(), false);
    for (const hit of hits) {
      if (typeof hit.object.userData.slotId === 'string') {
        return hit.object.userData.slotId;
      }
    }
    return null;
  }

  private raycastTableProp(): 'bell' | 'role' | null {
    const meshes = this.circleBoard.getInteractivePropMeshes();
    if (meshes.length === 0) return null;
    const hits = this.raycaster.intersectObjects(meshes, false);
    for (const hit of hits) {
      const prop = hit.object.userData.tableProp;
      if (prop === 'bell' || prop === 'role') {
        return prop;
      }
    }
    return null;
  }

  private raycastOpponentPlayer(): number | null {
    const meshes = this.roomAndPlayers.getInteractivePlayerMeshes();
    if (meshes.length === 0) return null;
    const hits = this.raycaster.intersectObjects(meshes, true);
    for (const hit of hits) {
      if (typeof hit.object.userData.playerSeat === 'number') {
        return hit.object.userData.playerSeat;
      }
    }
    return null;
  }

  private raycastCenterGun(): boolean {
    const meshes = this.circleBoard.getCenterGunMeshes();
    if (meshes.length === 0) return false;
    const hits = this.raycaster.intersectObjects(meshes, false);
    return hits.some((h) => Boolean(h.object.userData.isCenterGun));
  }

  private handlePointerDown = (event: PointerEvent): void => {
    if (event.button !== 0) return;
    this.pointerDownPos = { x: event.clientX, y: event.clientY };
  };

  private handlePointerMove = (event: PointerEvent): void => {
    this.updatePointerNdc(event);
    this.raycaster.setFromCamera(this.pointerNdc, this.lightingAndCamera.camera);

    // 1. 3D Notebook if open
    const nbCell = this.notebook3D.raycastCell(this.raycaster);
    this.notebook3D.setHoveredCell(nbCell);
    if (nbCell || this.notebook3D.containsRay(this.raycaster)) {
      if (this.lastHoveredCardId !== null) {
        this.lastHoveredCardId = null;
        this.cardHoverCb?.(null);
      }
      this.evidenceBoard.setHoveredTarget(null, null);
      this.circleBoard.setGunHovered(false);
      this.circleBoard.setHoveredProp(null);
      this.roomAndPlayers.setHoveredPlayer(null);
      this.circleBoard.setHoveredSlot(null);
      this.renderer.domElement.style.cursor = nbCell ? 'pointer' : 'default';
      return;
    }

    // 2. Cards (when in table POV)
    const povMode = this.lightingAndCamera.getPovMode();
    const hitCardId = povMode === 'table' ? this.raycastCards() : null;
    if (hitCardId !== this.lastHoveredCardId) {
      this.lastHoveredCardId = hitCardId;
      this.cardHoverCb?.(hitCardId);
    }

    if (hitCardId) {
      this.evidenceBoard.setHoveredTarget(null, null);
      this.circleBoard.setHoveredProp(null);
      this.roomAndPlayers.setHoveredPlayer(null);
      this.circleBoard.setHoveredSlot(null);
      this.renderer.domElement.style.cursor = 'pointer';
      return;
    }

    // 2.5 Interactive table props (Center Gun, Turn Bell & Role Plaque) in table POV
    if (povMode === 'table') {
      const hitGun = this.raycastCenterGun();
      this.circleBoard.setGunHovered(hitGun);
      if (hitGun) {
        this.circleBoard.setHoveredProp(null);
        this.evidenceBoard.setHoveredTarget(null, null);
        this.roomAndPlayers.setHoveredPlayer(null);
        this.circleBoard.setHoveredSlot(null);
        this.renderer.domElement.style.cursor = 'pointer';
        return;
      }

      const prop = this.raycastTableProp();
      this.circleBoard.setHoveredProp(prop);
      if (prop) {
        this.evidenceBoard.setHoveredTarget(null, null);
        this.roomAndPlayers.setHoveredPlayer(null);
        this.circleBoard.setHoveredSlot(null);
        this.renderer.domElement.style.cursor = 'pointer';
        return;
      }

      const oppSeat = this.raycastOpponentPlayer();
      this.roomAndPlayers.setHoveredPlayer(oppSeat);
      if (oppSeat !== null) {
        this.circleBoard.setGunAimTarget(this.roomAndPlayers.getPlayerTargetPos(oppSeat));
        this.evidenceBoard.setHoveredTarget(null, null);
        this.circleBoard.setHoveredSlot(null);
        this.renderer.domElement.style.cursor = 'pointer';
        return;
      }
      this.circleBoard.setGunAimTarget(null);
    } else {
      this.circleBoard.setGunHovered(false);
      this.circleBoard.setHoveredProp(null);
      this.roomAndPlayers.setHoveredPlayer(null);
    }

    // 3. Big Back-Wall Evidence Board
    const ebHit = this.raycastEvidenceBoard();
    if (ebHit) {
      this.circleBoard.setHoveredSlot(null);
      if (povMode === 'board') {
        if (ebHit.type === 'pick') {
          this.evidenceBoard.setHoveredTarget(ebHit.cardKey, null);
        } else if (ebHit.type === 'action') {
          this.evidenceBoard.setHoveredTarget(null, ebHit.action);
        } else {
          this.evidenceBoard.setHoveredTarget(null, null);
        }
      } else {
        this.evidenceBoard.setHoveredTarget(null, null);
      }
      this.renderer.domElement.style.cursor = 'pointer';
      return;
    }
    this.evidenceBoard.setHoveredTarget(null, null);

    // 4. Table Slots
    const hitSlotId = this.raycastSlot();
    this.circleBoard.setHoveredSlot(hitSlotId);
    this.renderer.domElement.style.cursor = hitSlotId ? 'pointer' : 'grab';
  };

  private handlePointerLeave = (): void => {
    this.notebook3D.setHoveredCell(null);
    this.evidenceBoard.setHoveredTarget(null, null);
    this.circleBoard.setGunHovered(false);
    this.circleBoard.setHoveredProp(null);
    this.roomAndPlayers.setHoveredPlayer(null);
    if (this.lastHoveredCardId !== null) {
      this.lastHoveredCardId = null;
      this.cardHoverCb?.(null);
    }
    this.circleBoard.setHoveredSlot(null);
    this.renderer.domElement.style.cursor = 'default';
  };

  private handlePointerUp = (event: PointerEvent): void => {
    if (event.button !== 0 || !this.pointerDownPos) return;
    const dx = event.clientX - this.pointerDownPos.x;
    const dy = event.clientY - this.pointerDownPos.y;
    this.pointerDownPos = null;

    // Ignore orbit/pan drags
    if (Math.hypot(dx, dy) > 6) return;

    this.updatePointerNdc(event);
    this.raycaster.setFromCamera(this.pointerNdc, this.lightingAndCamera.camera);

    const nbCell = this.notebook3D.raycastCell(this.raycaster);
    if (nbCell) {
      this.notebookCellClickCb?.(nbCell.cardKey, nbCell.seat);
      return;
    }

    if (this.notebook3D.isOpen()) {
      // The page swallows clicks so they never reach the table behind it
      if (!this.notebook3D.containsRay(this.raycaster)) {
        this.notebookOutsideClickCb?.();
      }
      return;
    }

    const povMode = this.lightingAndCamera.getPovMode();
    if (povMode === 'table') {
      const hitCardId = this.raycastCards();
      if (hitCardId && this.cardClickCb) {
        this.cardClickCb(hitCardId);
        return;
      }

      if (this.raycastCenterGun()) {
        this.centerGunClickCb?.();
        return;
      }

      const prop = this.raycastTableProp();
      if (prop === 'bell') {
        this.turnBellClickCb?.();
        return;
      }
      if (prop === 'role') {
        this.rolePlaqueClickCb?.();
        return;
      }

      const oppSeat = this.raycastOpponentPlayer();
      if (oppSeat !== null) {
        this.playerClickCb?.(oppSeat);
        return;
      }
    }

    const ebHit = this.raycastEvidenceBoard();
    if (ebHit) {
      if (povMode === 'table') {
        this.evidenceBoardClickCb?.();
      } else if (ebHit.type === 'pick') {
        this.hypothesisPickCb?.(ebHit.cat, ebHit.cardKey);
      } else if (ebHit.type === 'action') {
        this.boardActionCb?.(ebHit.action);
      }
      return;
    }

    const hitSlotId = this.raycastSlot();
    if (hitSlotId) {
      this.slotClickCb?.(hitSlotId);
      return;
    }

    this.emptyClickCb?.();
  };

  private startLoop(): void {
    this.lastTimestamp = performance.now();
    const tick = (now: number) => {
      this.animationFrameId = requestAnimationFrame(tick);
      const dt = Math.min((now - this.lastTimestamp) / 1000, 0.1);
      this.lastTimestamp = now;
      this.elapsedTime += dt;

      this.lightingAndCamera.update(dt);
      this.circleBoard.update(dt, this.elapsedTime);
      this.seatBells.update(dt, this.elapsedTime);
      this.roomAndPlayers.update(dt, this.elapsedTime);
      this.evidenceBoard.update(this.elapsedTime);
      this.notebook3D.update(dt, this.lightingAndCamera.camera);

      const povMode = this.lightingAndCamera.getPovMode();
      for (const cb of this.updateCallbacks) {
        cb(dt, this.lightingAndCamera.camera, povMode);
      }

      this.renderer.render(this.scene, this.lightingAndCamera.camera);
    };
    this.animationFrameId = requestAnimationFrame(tick);
  }

  public syncSlots(slots: BoardSlot[], activeSeat: SeatId): void {
    const seats = new Set<number>();
    for (const s of slots) {
      if (s.seatIndex !== null) seats.add(s.seatIndex);
    }
    if (seats.size > 0) {
      this.seatCount = seats.size;
    }
    this.circleBoard.syncSlots(slots);
    this.seatBells.syncSeats(this.circleBoard.getSeatAngles());
    this.roomAndPlayers.syncSeats(this.circleBoard.getSeatAngles(), this.seatCount, activeSeat);

    const seat0Angle = this.circleBoard.getSeatAngle(0);
    if (seat0Angle !== null && (!this.povInitialized || this.lastSeat0Angle !== seat0Angle)) {
      this.povInitialized = true;
      this.lastSeat0Angle = seat0Angle;
      this.lightingAndCamera.lockSeat0Pov(seat0Angle, true);
    }
  }

  public highlightValidSlots(slotIds: string[]): void {
    this.circleBoard.setHighlightedSlots(slotIds);
  }

  public triggerAnimationEffect(anim: TableAnimationEvent): void {
    if (anim.kind === 'suggest') {
      // Warm amber/gold pulse on the center table ring
      this.circleBoard.triggerRingPulse(0xfbbf24, 0xf59e0b, 2.2, 2);
    } else if (anim.kind === 'show') {
      // Bright cyan/gold pulse on the table ring
      this.circleBoard.triggerRingPulse(0x38bdf8, 0x0ea5e9, 1.8, 2);
    } else if (anim.kind === 'accuse') {
      if (anim.correct) {
        // Dramatic gold celebration pulse
        this.circleBoard.triggerRingPulse(0xfde047, 0xfbbf24, 2.8, 3);
      } else {
        // Crimson warning flash
        this.circleBoard.triggerRingPulse(0xef4444, 0xdc2626, 2.2, 4);
      }
    } else if (anim.kind === 'gunshot') {
      const targetPos = this.roomAndPlayers.getPlayerTargetPos(anim.targetSeat);
      this.circleBoard.triggerGunshot(targetPos);
      this.lightingAndCamera.triggerGunshotShake();
      this.roomAndPlayers.triggerGunshotReaction(
        anim.targetSeat,
        anim.shooterSeat,
        anim.hitAccomplice,
        anim.misfireEliminated
      );
      this.circleBoard.triggerRingPulse(
        anim.hitAccomplice ? 0xfde047 : 0xef4444,
        anim.hitAccomplice ? 0xfbbf24 : 0xdc2626,
        2.0,
        anim.hitAccomplice ? 3 : 2
      );
    }
  }

  public setCameraPreset(_preset: CameraPreset, _activeSeat: SeatId): void {
    const seat0Angle = this.circleBoard.getSeatAngle(0);
    this.roomAndPlayers.setPovMode(true);
    this.roomAndPlayers.setTopViewMode(false);
    this.lightingAndCamera.setPreset('seat', 0, this.seatCount, seat0Angle);
  }

  public onSlotClick(cb: (slotId: string) => void): void {
    this.slotClickCb = cb;
  }

  public onEmptyClick(cb: () => void): void {
    this.emptyClickCb = cb;
  }

  public onCardClick(cb: (cardId: string) => void): void {
    this.cardClickCb = cb;
  }

  public onCardHover(cb: (cardId: string | null) => void): void {
    this.cardHoverCb = cb;
  }

  public setPovMode(mode: PovCameraMode): void {
    this.roomAndPlayers.setBoardView(mode === 'board');
    this.seatBells.setBoardView(mode === 'board');
    if (this.lightingAndCamera.getPovMode() !== mode) {
      this.lightingAndCamera.setPovMode(mode, false);
    }
  }

  public syncCommandTray(snapshot: BoardStateSnapshot): void {
    this.roomAndPlayers.setCast(snapshot.playerNames);
    this.evidenceBoard.sync(snapshot);
    this.seatBells.sync(snapshot);
    const bellReady =
      snapshot.phase === 'play' &&
      snapshot.gameStatus === 'playing' &&
      snapshot.activeSeat === snapshot.localSeat &&
      !snapshot.pending &&
      snapshot.suggestsThisTurn >= snapshot.maxSuggestsThisTurn;
    this.circleBoard.setTurnBellReady(bellReady);
    this.roomAndPlayers.setEliminatedSeats(snapshot.eliminatedSeats);
  }

  public syncCenterGun(snapshot: BoardStateSnapshot): void {
    const bulletsLeft = snapshot.gunBulletsLeft ?? 3;
    const aiming = Boolean(snapshot.gunAiming);
    const urgent =
      snapshot.phase === 'play' &&
      snapshot.gameStatus === 'playing' &&
      snapshot.activeSeat === snapshot.localSeat &&
      snapshot.turnTimeLeft <= 8;
    this.circleBoard.syncCenterGun(bulletsLeft, aiming);
    this.lightingAndCamera.setTensionState(aiming, urgent);
  }

  public syncNotebook3D(snapshot: BoardStateSnapshot, _camera?: THREE.Camera): void {
    this.notebook3D.sync(snapshot);
  }

  public onEvidenceBoardClick(cb: () => void): void {
    this.evidenceBoardClickCb = cb;
  }

  public onHypothesisPick(cb: (cat: CardCategory, cardKey: string) => void): void {
    this.hypothesisPickCb = cb;
  }

  public onBoardAction(cb: (action: EvidenceBoardAction) => void): void {
    this.boardActionCb = cb;
  }

  public onNotebookCellClick(cb: (cardKey: string, seat: number) => void): void {
    this.notebookCellClickCb = cb;
  }

  public onNotebookOutsideClick(cb: () => void): void {
    this.notebookOutsideClickCb = cb;
  }

  public onTurnBellClick(cb: () => void): void {
    this.turnBellClickCb = cb;
  }

  public onRolePlaqueClick(cb: () => void): void {
    this.rolePlaqueClickCb = cb;
  }

  public onPlayerClick(cb: (seatIndex: number) => void): void {
    this.playerClickCb = cb;
  }

  public onCenterGunClick(cb: () => void): void {
    this.centerGunClickCb = cb;
  }

  public setCardRaycaster(fn: (raycaster: THREE.Raycaster) => string | null): void {
    this.cardRaycasterFn = fn;
  }

  public onUpdate(
    cb: (dt: number, camera: THREE.PerspectiveCamera, povMode: PovCameraMode) => void
  ): () => void {
    this.updateCallbacks.push(cb);
    return () => {
      this.updateCallbacks = this.updateCallbacks.filter((item) => item !== cb);
    };
  }

  public getCamera(): THREE.PerspectiveCamera {
    return this.lightingAndCamera.camera;
  }

  public getCardGroup(): THREE.Group {
    return this.cardGroup;
  }

  public dispose(): void {
    if (this.animationFrameId !== null) {
      cancelAnimationFrame(this.animationFrameId);
      this.animationFrameId = null;
    }

    const dom = this.renderer.domElement;
    dom.removeEventListener('pointerdown', this.handlePointerDown);
    dom.removeEventListener('pointerup', this.handlePointerUp);
    dom.removeEventListener('pointermove', this.handlePointerMove);
    dom.removeEventListener('pointerleave', this.handlePointerLeave);

    window.removeEventListener('resize', this.handleResize);
    this.resizeObserver?.disconnect();

    this.circleBoard.dispose();
    this.seatBells.dispose();
    this.roomAndPlayers.dispose();
    this.evidenceBoard.dispose();
    this.notebook3D.dispose();
    this.lightingAndCamera.dispose();
    this.renderer.dispose();
    if (dom.parentElement === this.container) {
      this.container.removeChild(dom);
    }
  }
}
