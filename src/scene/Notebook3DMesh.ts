import * as THREE from 'three';
import {
  MANOR_LOCATIONS,
  MANOR_SUSPECTS,
  MANOR_WEAPONS,
  type BoardStateSnapshot,
  type CardCategory,
  type ManorCardDef,
  type NotebookMark,
} from '../types';

interface RowBound {
  cardKey: string;
  vMin: number;
  vMax: number;
}

const CANVAS_W = 1024;
const CANVAS_H = 1344;

const MARK_SYMBOL: Record<NotebookMark, string> = {
  '': '·',
  x: '✗',
  q: '?',
  v: '✓',
};

const MARK_COLOR: Record<NotebookMark, string> = {
  '': '#94a3b8',
  x: '#b91c1c',
  q: '#b45309',
  v: '#15803d',
};

export class Notebook3DMesh {
  public readonly group = new THREE.Group();

  private readonly pageMesh: THREE.Mesh;
  private readonly coverMesh: THREE.Mesh;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly texture: THREE.CanvasTexture;

  private rowBounds: RowBound[] = [];
  private targetOpen = false;
  private openProgress = 0;
  private hoveredCardKey: string | null = null;
  private lastSnapshot: BoardStateSnapshot | null = null;

  private readonly tempForward = new THREE.Vector3();
  private readonly tempRight = new THREE.Vector3();
  private readonly tempUp = new THREE.Vector3();
  private readonly tiltQuat = new THREE.Quaternion().setFromAxisAngle(
    new THREE.Vector3(0, 1, 0),
    0.24
  );

  constructor() {
    this.group.visible = false;

    // Leather-bound backing cover
    const coverGeo = new THREE.BoxGeometry(0.92, 1.18, 0.025);
    const coverMat = new THREE.MeshStandardMaterial({
      color: 0x2b1810,
      roughness: 0.72,
      metalness: 0.15,
    });
    this.coverMesh = new THREE.Mesh(coverGeo, coverMat);
    this.coverMesh.position.z = -0.015;
    this.group.add(this.coverMesh);

    // Cream paper page with high-res CanvasTexture
    this.canvas = document.createElement('canvas');
    this.canvas.width = CANVAS_W;
    this.canvas.height = CANVAS_H;
    const ctx = this.canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Could not create 2D context for Notebook3DMesh');
    }
    this.ctx = ctx;

    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.minFilter = THREE.LinearFilter;
    this.texture.magFilter = THREE.LinearFilter;
    this.texture.anisotropy = 4;

    const pageGeo = new THREE.PlaneGeometry(0.86, 1.12);
    const pageMat = new THREE.MeshStandardMaterial({
      map: this.texture,
      emissive: 0xfff8e7,
      emissiveIntensity: 0.22,
      roughness: 0.85,
      metalness: 0.02,
    });
    this.pageMesh = new THREE.Mesh(pageGeo, pageMat);
    this.pageMesh.position.z = 0.002;
    this.group.add(this.pageMesh);
  }

  public sync(snapshot: BoardStateSnapshot): void {
    this.lastSnapshot = snapshot;
    this.targetOpen = Boolean(snapshot.notebookOpen) && snapshot.phase === 'play';
    this.redraw(snapshot);
  }

  public setHoveredCardKey(cardKey: string | null): void {
    if (this.hoveredCardKey === cardKey) return;
    this.hoveredCardKey = cardKey;
    if (this.lastSnapshot) {
      this.redraw(this.lastSnapshot);
    }
  }

  public isOpen(): boolean {
    return this.targetOpen && this.openProgress > 0.35;
  }

  public containsRay(raycaster: THREE.Raycaster): boolean {
    if (!this.group.visible || this.openProgress < 0.35) return false;
    return raycaster.intersectObjects([this.pageMesh, this.coverMesh], false).length > 0;
  }

  public raycastCell(raycaster: THREE.Raycaster): string | null {
    if (!this.group.visible || this.openProgress < 0.35) return null;
    const hits = raycaster.intersectObject(this.pageMesh, false);
    if (hits.length === 0) return null;
    const uv = hits[0].uv;
    if (!uv) return null;

    for (const row of this.rowBounds) {
      if (uv.y >= row.vMin && uv.y <= row.vMax) {
        return row.cardKey;
      }
    }
    return null;
  }

  private getCardName(def: ManorCardDef): string {
    return def.label;
  }

  private redraw(snapshot: BoardStateSnapshot): void {
    const ctx = this.ctx;
    this.rowBounds = [];

    // Cream paper background
    ctx.fillStyle = '#FBF4E4';
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

    // Subtle paper border
    ctx.strokeStyle = '#d6c7a9';
    ctx.lineWidth = 4;
    ctx.strokeRect(10, 10, CANVAS_W - 20, CANVAS_H - 20);

    // Title header
    ctx.fillStyle = '#1B1A2E';
    ctx.font = 'bold 34px Georgia, serif';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    const title = 'DETECTIVE NOTEBOOK';
    ctx.fillText(title, 34, 48);

    ctx.fillStyle = '#64748b';
    ctx.font = 'bold 22px sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText('[Q] Close', CANVAS_W - 34, 48);

    // Column layout
    const seatCount = Math.max(2, snapshot.seatCount);
    const nameColX = 34;
    const nameColW = 470;
    const colAreaW = CANVAS_W - 34 - (nameColX + nameColW);
    const colW = colAreaW / seatCount;

    // Column headers (You, P2..PN)
    const headerY = 92;
    ctx.fillStyle = '#334155';
    ctx.font = 'bold 22px sans-serif';
    ctx.textAlign = 'center';
    for (let s = 0; s < seatCount; s++) {
      const cx = nameColX + nameColW + colW * (s + 0.5);
      ctx.fillText(s === snapshot.localSeat ? 'You' : `P${s + 1}`, cx, headerY);
    }

    // Build lookup sets for Seat 0
    const localSeat = snapshot.localSeat;
    const heldKeys = new Set(
      snapshot.cards
        .filter((c) => c.ownerSeat === localSeat && c.zone === 'hand')
        .map((c) => c.cardKey)
    );
    const secretKeys = new Set(snapshot.secretsBySeat[localSeat] ?? []);
    const seenBySeatMap = new Map<string, Set<number>>();
    for (const rec of snapshot.seenBySeat[localSeat] ?? []) {
      const set = seenBySeatMap.get(rec.cardKey) ?? new Set<number>();
      set.add(rec.bySeat);
      seenBySeatMap.set(rec.cardKey, set);
    }
    const marks = snapshot.nbMarksBySeat[localSeat] ?? {};
    const solutionKeys = new Set<string>();
    if (snapshot.revealedSolution) {
      solutionKeys.add(snapshot.revealedSolution.s);
      solutionKeys.add(snapshot.revealedSolution.w);
      solutionKeys.add(snapshot.revealedSolution.l);
    }

    const groups: Array<{
      cat: CardCategory;
      title: string;
      color: string;
      items: readonly ManorCardDef[];
    }> = [
      { cat: 'suspect', title: 'SUSPECTS', color: '#A3212B', items: MANOR_SUSPECTS },
      { cat: 'weapon', title: 'WEAPONS', color: '#8f6a1f', items: MANOR_WEAPONS },
      { cat: 'location', title: 'LOCATIONS', color: '#1F6E5C', items: MANOR_LOCATIONS },
    ];

    let y = 116;
    const groupH = 38;
    const rowH = 48;

    for (const grp of groups) {
      // Group banner
      ctx.fillStyle = grp.color;
      ctx.fillRect(26, y, CANVAS_W - 52, groupH);
      ctx.fillStyle = '#FFFFFF';
      ctx.font = 'bold 22px sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(grp.title, 40, y + groupH / 2 + 1);
      y += groupH + 2;

      for (const item of grp.items) {
        const isHeld = heldKeys.has(item.id);
        const isSecret = secretKeys.has(item.id);
        const isKnown = isHeld || isSecret;
        const isSol = solutionKeys.has(item.id);
        const isHovered = this.hoveredCardKey === item.id;

        if (isSol) {
          ctx.fillStyle = 'rgba(227, 185, 78, 0.38)';
          ctx.fillRect(26, y, CANVAS_W - 52, rowH);
        } else if (isHovered) {
          ctx.fillStyle = 'rgba(56, 189, 248, 0.18)';
          ctx.fillRect(26, y, CANVAS_W - 52, rowH);
        } else if (isKnown) {
          ctx.fillStyle = 'rgba(148, 163, 184, 0.14)';
          ctx.fillRect(26, y, CANVAS_W - 52, rowH);
        }

        // Row bottom divider
        ctx.strokeStyle = '#e5dcc7';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(26, y + rowH);
        ctx.lineTo(CANVAS_W - 26, y + rowH);
        ctx.stroke();

        // Card name
        const label = this.getCardName(item);
        ctx.fillStyle = isKnown ? '#64748b' : '#1B1A2E';
        ctx.font = isSol ? 'bold 26px sans-serif' : 'bold 24px sans-serif';
        ctx.textAlign = 'left';
        ctx.fillText(label, nameColX + 6, y + rowH / 2 + 1, nameColW - 18);

        if (isKnown) {
          const textW = Math.min(nameColW - 24, ctx.measureText(label).width);
          ctx.strokeStyle = '#64748b';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(nameColX + 6, y + rowH / 2 + 1);
          ctx.lineTo(nameColX + 6 + textW, y + rowH / 2 + 1);
          ctx.stroke();
        }

        // Cell marks per seat
        const seenSet = seenBySeatMap.get(item.id);
        const manualMark = marks[item.id] ?? '';
        ctx.textAlign = 'center';
        ctx.font = 'bold 26px sans-serif';

        for (let s = 0; s < seatCount; s++) {
          const cx = nameColX + nameColW + colW * (s + 0.5);
          if (s === localSeat) {
            const sym = isHeld ? '✓' : isSecret ? '★' : MARK_SYMBOL[manualMark];
            ctx.fillStyle = isHeld ? '#15803d' : isSecret ? '#b45309' : MARK_COLOR[manualMark];
            ctx.fillText(sym, cx, y + rowH / 2 + 1);
          } else if (seenSet?.has(s)) {
            ctx.fillStyle = '#0369a1';
            ctx.fillText('✓', cx, y + rowH / 2 + 1);
          } else {
            ctx.fillStyle = '#cbd5e1';
            ctx.fillText('·', cx, y + rowH / 2 + 1);
          }
        }

        // Store UV bounds (note: canvas y=0 is UV v=1)
        const vMax = 1 - y / CANVAS_H;
        const vMin = 1 - (y + rowH) / CANVAS_H;
        this.rowBounds.push({ cardKey: item.id, vMin, vMax });

        y += rowH;
      }
    }

    this.texture.needsUpdate = true;
  }

  public update(dt: number, camera: THREE.Camera): void {
    const goal = this.targetOpen ? 1 : 0;
    const step = 1 - Math.exp(-11 * Math.min(dt, 0.1));
    this.openProgress += (goal - this.openProgress) * step;

    if (!this.targetOpen && this.openProgress < 0.015) {
      this.openProgress = 0;
      this.group.visible = false;
      return;
    }

    this.group.visible = true;

    this.tempForward.set(0, 0, -1).applyQuaternion(camera.quaternion);
    this.tempRight.set(1, 0, 0).applyQuaternion(camera.quaternion);
    this.tempUp.set(0, 1, 0).applyQuaternion(camera.quaternion);

    // Slide cleanly from lower-left into Seat 0's left-front POV
    const rightOffset = THREE.MathUtils.lerp(-1.2, -0.74, this.openProgress);
    const upOffset = THREE.MathUtils.lerp(-0.95, 0.02, this.openProgress);
    const forwardOffset = THREE.MathUtils.lerp(1.25, 1.56, this.openProgress);

    this.group.position
      .copy(camera.position)
      .addScaledVector(this.tempForward, forwardOffset)
      .addScaledVector(this.tempRight, rightOffset)
      .addScaledVector(this.tempUp, upOffset);

    this.group.quaternion.copy(camera.quaternion).multiply(this.tiltQuat);
  }

  public dispose(): void {
    this.pageMesh.geometry.dispose();
    (this.pageMesh.material as THREE.Material).dispose();
    this.coverMesh.geometry.dispose();
    (this.coverMesh.material as THREE.Material).dispose();
    this.texture.dispose();
  }
}
