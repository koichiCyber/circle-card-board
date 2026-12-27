import * as THREE from 'three';
import {
  CASE_FILE_SEAT,
  buildEvidenceView,
  notebookMarkKey,
} from '../game/evidence';
import {
  MANOR_LOCATIONS,
  MANOR_SUSPECTS,
  MANOR_WEAPONS,
  SEAT_COLORS,
  type BoardStateSnapshot,
  type ManorCardDef,
  type NotebookMark,
} from '../types';

export interface NotebookCell {
  cardKey: string;
  seat: number;
}

interface CellBound extends NotebookCell {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

const CANVAS_W = 1240;
const CANVAS_H = 1400;
const PAGE_W = 1;
const PAGE_H = CANVAS_H / CANVAS_W;
const VIEW_DISTANCE = 1.1;

const INK = '#1B1A2E';
const FACT_NO = '#6b6255';
const SAID_NO = '#b3a88f';
const PENCIL = '#1d5fd1';
const GUILTY = '#b45309';

const MARK_SYMBOL: Record<NotebookMark, string> = {
  '': '',
  x: '✗',
  q: '?',
  v: '✓',
};

const GROUPS: ReadonlyArray<{
  title: string;
  color: string;
  items: readonly ManorCardDef[];
}> = [
  { title: 'SUSPECTS', color: '#A3212B', items: MANOR_SUSPECTS },
  { title: 'WEAPONS', color: '#8f6a1f', items: MANOR_WEAPONS },
  { title: 'LOCATIONS', color: '#1F6E5C', items: MANOR_LOCATIONS },
];

function cellId(cell: NotebookCell | null): string | null {
  return cell ? notebookMarkKey(cell.cardKey, cell.seat) : null;
}

export class Notebook3DMesh {
  public readonly group = new THREE.Group();

  private readonly pageMesh: THREE.Mesh;
  private readonly coverMesh: THREE.Mesh;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly texture: THREE.CanvasTexture;

  /** Clickable boxes only; boxes the game has already settled are left out. */
  private cellBounds: CellBound[] = [];
  private targetOpen = false;
  private openProgress = 0;
  private hoveredCell: NotebookCell | null = null;
  private lastSnapshot: BoardStateSnapshot | null = null;

  constructor() {
    this.group.visible = false;

    // Drawn over the scene and unlit, so ink contrast never depends on room lighting
    const overlay = { depthTest: false, depthWrite: false, transparent: true, fog: false };

    this.coverMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(PAGE_W + 0.045, PAGE_H + 0.045),
      new THREE.MeshBasicMaterial({ color: 0x2b1810, ...overlay })
    );
    this.coverMesh.renderOrder = 100;
    this.group.add(this.coverMesh);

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
    this.texture.minFilter = THREE.LinearMipmapLinearFilter;
    this.texture.magFilter = THREE.LinearFilter;
    this.texture.anisotropy = 4;

    this.pageMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(PAGE_W, PAGE_H),
      new THREE.MeshBasicMaterial({ map: this.texture, toneMapped: false, ...overlay })
    );
    this.pageMesh.renderOrder = 101;
    this.group.add(this.pageMesh);
  }

  public sync(snapshot: BoardStateSnapshot): void {
    this.lastSnapshot = snapshot;
    this.targetOpen = Boolean(snapshot.notebookOpen) && snapshot.phase === 'play';
    if (this.targetOpen) {
      this.redraw(snapshot);
    }
  }

  public setHoveredCell(cell: NotebookCell | null): void {
    if (cellId(this.hoveredCell) === cellId(cell)) return;
    this.hoveredCell = cell;
    if (this.lastSnapshot && this.targetOpen) {
      this.redraw(this.lastSnapshot);
    }
  }

  public isOpen(): boolean {
    return this.targetOpen && this.openProgress > 0.35;
  }

  public containsRay(raycaster: THREE.Raycaster): boolean {
    if (!this.isOpen()) return false;
    return raycaster.intersectObjects([this.pageMesh, this.coverMesh], false).length > 0;
  }

  public raycastCell(raycaster: THREE.Raycaster): NotebookCell | null {
    if (!this.isOpen()) return null;
    const uv = raycaster.intersectObject(this.pageMesh, false)[0]?.uv;
    if (!uv) return null;
    const x = uv.x * CANVAS_W;
    const y = (1 - uv.y) * CANVAS_H;
    const hit = this.cellBounds.find((b) => x >= b.x0 && x < b.x1 && y >= b.y0 && y < b.y1);
    return hit ? { cardKey: hit.cardKey, seat: hit.seat } : null;
  }

  /** Shortens text with an ellipsis until it fits. */
  private fitText(text: string, maxWidth: number): string {
    if (this.ctx.measureText(text).width <= maxWidth) return text;
    let out = text;
    while (out.length > 1 && this.ctx.measureText(`${out}…`).width > maxWidth) {
      out = out.slice(0, -1);
    }
    return `${out.trimEnd()}…`;
  }

  private redraw(snapshot: BoardStateSnapshot): void {
    const ctx = this.ctx;
    const me = snapshot.localSeat;
    const view = buildEvidenceView(snapshot);
    const marks = snapshot.nbMarksBySeat[me] ?? {};
    const hoveredId = cellId(this.hoveredCell);
    this.cellBounds = [];

    const left = 28;
    const right = CANVAS_W - 28;
    const nameW = 340;
    const columns = [
      ...Array.from({ length: snapshot.seatCount }, (_, seat) => seat),
      CASE_FILE_SEAT,
    ];
    const gridX = left + nameW;
    const colW = (right - gridX) / columns.length;

    ctx.fillStyle = '#FBF4E4';
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
    ctx.textBaseline = 'middle';

    // Title
    ctx.fillStyle = INK;
    ctx.font = 'bold 38px Georgia, serif';
    ctx.textAlign = 'left';
    ctx.fillText('Detective Notebook', left + 6, 46);
    ctx.fillStyle = FACT_NO;
    ctx.font = '600 24px sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText('Q to close', right - 6, 46);

    // Column headers: player colour + name
    const headerY = 84;
    const headerH = 70;
    columns.forEach((seat, i) => {
      const x = gridX + colW * i;
      const isCase = seat === CASE_FILE_SEAT;
      ctx.fillStyle = isCase ? INK : SEAT_COLORS[seat % SEAT_COLORS.length];
      ctx.fillRect(x + 3, headerY, colW - 6, 10);
      const name = isCase
        ? 'Case file'
        : seat === me
          ? 'You'
          : (snapshot.playerNames[seat] ?? `P${seat + 1}`);
      ctx.fillStyle = INK;
      ctx.font = `bold ${columns.length > 6 ? 21 : 25}px sans-serif`;
      ctx.textAlign = 'center';
      // Two lines keep "Detective 2" and "Detective 3" apart in narrow columns
      const words = name.split(' ');
      const wraps = words.length > 1 && ctx.measureText(name).width > colW - 10;
      const lines = wraps ? [words.slice(0, -1).join(' '), words[words.length - 1]] : [name];
      lines.forEach((line, n) => {
        const lineY = headerY + (wraps ? 28 + n * 24 : 40);
        ctx.fillText(this.fitText(line, colW - 6), x + colW / 2, lineY);
      });
    });

    let y = headerY + headerH;
    const groupH = 34;
    const rowH = 50;
    const gridTop = y;

    for (const grp of GROUPS) {
      ctx.fillStyle = grp.color;
      ctx.fillRect(left, y, right - left, groupH);
      ctx.fillStyle = '#FFFFFF';
      ctx.font = 'bold 22px sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(grp.title, left + 10, y + groupH / 2 + 1);
      y += groupH;

      for (const item of grp.items) {
        const midY = y + rowH / 2 + 1;
        const guilty = view.isSolution(item.id);
        const ruledOut = view.isRuledOut(item.id);

        if (guilty) {
          ctx.fillStyle = '#F6DC94';
          ctx.fillRect(left, y, right - left, rowH);
        } else if (ruledOut) {
          ctx.fillStyle = '#EBE2CD';
          ctx.fillRect(left, y, right - left, rowH);
        }

        ctx.fillStyle = ruledOut ? FACT_NO : INK;
        ctx.font = `${ruledOut ? '500' : 'bold'} 28px sans-serif`;
        ctx.textAlign = 'left';
        const label = this.fitText(item.label, nameW - 20);
        ctx.fillText(label, left + 10, midY);
        if (ruledOut) {
          ctx.fillRect(left + 10, midY - 1, ctx.measureText(label).width, 2);
        }

        columns.forEach((seat, i) => {
          const x = gridX + colW * i;
          const cx = x + colW / 2;
          const fact = view.factFor(item.id, seat);
          const id = notebookMarkKey(item.id, seat);
          const mark = marks[id] ?? '';

          if (fact === '' || fact === 'said-no') {
            this.cellBounds.push({
              cardKey: item.id,
              seat,
              x0: x,
              x1: x + colW,
              y0: y,
              y1: y + rowH,
            });
            if (hoveredId === id) {
              ctx.fillStyle = 'rgba(29, 95, 209, 0.16)';
              ctx.fillRect(x, y, colW, rowH);
            }
          }

          ctx.textAlign = 'center';
          if (fact === 'has') {
            ctx.fillStyle = seat === CASE_FILE_SEAT ? GUILTY : INK;
            ctx.font = 'bold 36px sans-serif';
            ctx.fillText(seat === CASE_FILE_SEAT ? '★' : '✓', cx, midY);
          } else if (fact === 'not') {
            ctx.fillStyle = FACT_NO;
            ctx.font = 'bold 28px sans-serif';
            ctx.fillText('✗', cx, midY);
          } else {
            if (fact === 'said-no') {
              // Stays visible in the corner when the player adds their own mark
              ctx.fillStyle = SAID_NO;
              ctx.font = `${mark ? 20 : 28}px sans-serif`;
              ctx.fillText('✗', mark ? x + 18 : cx, midY);
            }
            if (mark) {
              ctx.fillStyle = PENCIL;
              ctx.font = 'bold 36px sans-serif';
              const symbol =
                mark === 'v' && seat === CASE_FILE_SEAT ? '★' : MARK_SYMBOL[mark];
              ctx.fillText(symbol, cx, midY);
            }
          }
        });

        ctx.fillStyle = '#DCD0B4';
        ctx.fillRect(left, y + rowH - 1, right - left, 1.5);
        y += rowH;
      }
    }

    // Column rules; the case-file column gets a heavier one
    columns.forEach((seat, i) => {
      ctx.fillStyle = seat === CASE_FILE_SEAT ? INK : '#DCD0B4';
      ctx.fillRect(gridX + colW * i - 1, gridTop, seat === CASE_FILE_SEAT ? 3 : 1.5, y - gridTop);
    });

    // Legend
    ctx.textAlign = 'left';
    ctx.font = '600 23px sans-serif';
    const legendY = y + 42;
    let x = left + 6;
    const legend: Array<[string, string, string]> = [
      ['✓ ✗', INK, 'Certain'],
      ['✗', SAID_NO, 'Said no, could be a lie'],
      ['✓ ✗ ?', PENCIL, 'Your marks: click any open box'],
    ];
    for (const [symbol, color, text] of legend) {
      ctx.fillStyle = color;
      ctx.fillText(symbol, x, legendY);
      x += ctx.measureText(symbol).width + 12;
      ctx.fillStyle = INK;
      ctx.fillText(text, x, legendY);
      x += ctx.measureText(text).width + 44;
    }

    this.texture.needsUpdate = true;
  }

  public update(dt: number, camera: THREE.PerspectiveCamera): void {
    const goal = this.targetOpen ? 1 : 0;
    const step = 1 - Math.exp(-11 * Math.min(dt, 0.1));
    this.openProgress += (goal - this.openProgress) * step;

    if (!this.targetOpen && this.openProgress < 0.015) {
      this.openProgress = 0;
      this.group.visible = false;
      return;
    }
    this.group.visible = true;

    // Fit the page to the viewport below the top bar, flat to the camera
    const viewH = 2 * VIEW_DISTANCE * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
    const viewW = viewH * camera.aspect;
    const scale = Math.min((viewH * 0.83) / PAGE_H, (viewW * 0.94) / PAGE_W);
    const openX = -viewW / 2 + viewW * 0.03 + (PAGE_W * scale) / 2;
    const closedX = -viewW / 2 - PAGE_W * scale;

    this.group.scale.setScalar(scale);
    this.group.position
      .set(
        THREE.MathUtils.lerp(closedX, openX, this.openProgress),
        -viewH * 0.055,
        -VIEW_DISTANCE
      )
      .applyQuaternion(camera.quaternion)
      .add(camera.position);
    this.group.quaternion.copy(camera.quaternion);
  }

  public dispose(): void {
    this.pageMesh.geometry.dispose();
    (this.pageMesh.material as THREE.Material).dispose();
    this.coverMesh.geometry.dispose();
    (this.coverMesh.material as THREE.Material).dispose();
    this.texture.dispose();
  }
}
