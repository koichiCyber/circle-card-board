import * as THREE from 'three';
import {
  MANOR_LOCATIONS,
  MANOR_SUSPECTS,
  MANOR_WEAPONS,
  type BoardStateSnapshot,
  type CardCategory,
  type ManorCardDef,
} from '../types';

export type EvidenceBoardAction = 'suggest' | 'accuse' | 'back';

interface EvidenceTileVisual {
  def: ManorCardDef;
  group: THREE.Group;
  hitMesh: THREE.Mesh;
  faceMat: THREE.MeshStandardMaterial;
  borderMat: THREE.MeshStandardMaterial;
  texture: THREE.CanvasTexture;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  selected: boolean;
}

interface EvidencePadVisual {
  action: EvidenceBoardAction;
  group: THREE.Group;
  hitMesh: THREE.Mesh;
  faceMat: THREE.MeshStandardMaterial;
  borderMat: THREE.MeshStandardMaterial;
  enabled: boolean;
}

export class EvidenceBoardMesh {
  public readonly group = new THREE.Group();

  private readonly bgHitMesh: THREE.Mesh;
  private readonly tiles = new Map<string, EvidenceTileVisual>();
  private readonly pads = new Map<EvidenceBoardAction, EvidencePadVisual>();

  private tilesSynced = false;
  private knownSignature = '';
  private knownKeys = new Set<string>();
  private hoveredTileKey: string | null = null;
  private hoveredActionKey: EvidenceBoardAction | null = null;

  private readonly disposableGeometries: THREE.BufferGeometry[] = [];
  private readonly disposableMaterials: THREE.Material[] = [];

  constructor() {
    // Mounted on the compact back wall at z = -4.65, y = 2.15
    this.group.position.set(0, 2.15, -4.65);

    const frameMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x1e130c,
        roughness: 0.72,
        metalness: 0.15,
      })
    );
    const corkMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x3f2b1c,
        roughness: 0.95,
        metalness: 0.02,
      })
    );
    const brassMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xd97706,
        emissive: 0x78350f,
        emissiveIntensity: 0.25,
        roughness: 0.35,
        metalness: 0.75,
      })
    );

    const boardW = 5.2;
    const boardH = 2.85;

    const frame = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(boardW + 0.36, boardH + 0.36, 0.18)),
      frameMat
    );
    this.group.add(frame);

    const cork = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(boardW, boardH, 0.2)),
      corkMat
    );
    cork.position.z = 0.02;
    cork.userData.evidenceBoardBg = true;
    this.group.add(cork);
    this.bgHitMesh = cork;

    // Brass title plaque at top of board
    const plaqueCanvas = document.createElement('canvas');
    plaqueCanvas.width = 512;
    plaqueCanvas.height = 64;
    const pCtx = plaqueCanvas.getContext('2d')!;
    pCtx.fillStyle = '#1b1a2e';
    pCtx.fillRect(0, 0, 512, 64);
    pCtx.strokeStyle = '#E3B94E';
    pCtx.lineWidth = 4;
    pCtx.strokeRect(3, 3, 506, 58);
    pCtx.fillStyle = '#F5ECD7';
    pCtx.font = 'bold 30px Georgia, serif';
    pCtx.textAlign = 'center';
    pCtx.textBaseline = 'middle';
    pCtx.fillText('EVIDENCE BOARD', 256, 33);

    const plaqueTex = new THREE.CanvasTexture(plaqueCanvas);
    plaqueTex.colorSpace = THREE.SRGBColorSpace;
    plaqueTex.minFilter = THREE.LinearFilter;
    plaqueTex.magFilter = THREE.LinearFilter;
    const plaqueMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: plaqueTex,
        emissive: 0x3b2f13,
        emissiveIntensity: 0.25,
        roughness: 0.4,
      })
    );
    const plaque = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(2.4, 0.26)), plaqueMat);
    plaque.position.set(0, boardH / 2 - 0.08, 0.14);
    this.group.add(plaque);

    // Subtle overhead gallery light bar illuminating the Evidence Board
    const lampBar = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(3.4, 0.08, 0.2)),
      brassMat
    );
    lampBar.position.set(0, boardH / 2 + 0.2, 0.28);
    this.group.add(lampBar);

    const boardSpot = new THREE.PointLight(0xfde68a, 1.45, 9, 1.2);
    boardSpot.position.set(0, boardH / 2 + 0.3, 1.6);
    this.group.add(boardSpot);

    this.buildTilesAndPads();
  }

  private trackGeo<T extends THREE.BufferGeometry>(geo: T): T {
    this.disposableGeometries.push(geo);
    return geo;
  }

  private trackMat<T extends THREE.Material>(mat: T): T {
    this.disposableMaterials.push(mat);
    return mat;
  }

  private createBorderGeometry(w: number, h: number, thickness: number): THREE.BufferGeometry {
    const hw = w / 2;
    const hh = h / 2;
    const shape = new THREE.Shape();
    shape.moveTo(-hw, -hh);
    shape.lineTo(hw, -hh);
    shape.lineTo(hw, hh);
    shape.lineTo(-hw, hh);
    shape.closePath();

    const hole = new THREE.Path();
    const ihw = hw - thickness;
    const ihh = hh - thickness;
    hole.moveTo(-ihw, -ihh);
    hole.lineTo(ihw, -ihh);
    hole.lineTo(ihw, ihh);
    hole.lineTo(-ihw, ihh);
    hole.closePath();
    shape.holes.push(hole);

    return this.trackGeo(new THREE.ShapeGeometry(shape));
  }

  private buildTilesAndPads(): void {
    const rows: Array<{
      items: readonly ManorCardDef[];
      y: number;
      w: number;
      h: number;
      gap: number;
      headerColor: string;
      catLabel: string;
    }> = [
      {
        items: MANOR_SUSPECTS,
        y: 0.86,
        w: 0.68,
        h: 0.49,
        gap: 0.08,
        headerColor: '#A3212B',
        catLabel: 'SUSPECT',
      },
      {
        items: MANOR_WEAPONS,
        y: 0.28,
        w: 0.68,
        h: 0.49,
        gap: 0.08,
        headerColor: '#8f6a1f',
        catLabel: 'WEAPON',
      },
      {
        items: MANOR_LOCATIONS,
        y: -0.3,
        w: 0.49,
        h: 0.47,
        gap: 0.05,
        headerColor: '#1F6E5C',
        catLabel: 'LOCATION',
      },
    ];

    const pinMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xef4444,
        emissive: 0x991b1b,
        emissiveIntensity: 0.35,
        roughness: 0.3,
      })
    );
    const pinGeo = this.trackGeo(new THREE.SphereGeometry(0.045, 10, 10));

    for (const row of rows) {
      const count = row.items.length;
      const step = row.w + row.gap;
      const startX = -((count - 1) * step) / 2;

      const cardGeo = this.trackGeo(new THREE.PlaneGeometry(row.w, row.h));
      const borderGeo = this.createBorderGeometry(row.w + 0.07, row.h + 0.07, 0.04);

      row.items.forEach((def, idx) => {
        const x = startX + idx * step;

        const tileGroup = new THREE.Group();
        tileGroup.position.set(x, row.y, 0.14);

        const canvas = document.createElement('canvas');
        canvas.width = 320;
        canvas.height = 240;
        const ctx = canvas.getContext('2d')!;
        const texture = new THREE.CanvasTexture(canvas);
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.minFilter = THREE.LinearFilter;
        texture.magFilter = THREE.LinearFilter;

        const faceMat = this.trackMat(
          new THREE.MeshStandardMaterial({
            map: texture,
            roughness: 0.55,
            metalness: 0.05,
            emissive: 0x111827,
            emissiveIntensity: 0.12,
          })
        );
        const faceMesh = new THREE.Mesh(cardGeo, faceMat);
        faceMesh.userData.hypothesisPick = { cat: def.category, cardKey: def.id };
        tileGroup.add(faceMesh);

        const borderMat = this.trackMat(
          new THREE.MeshStandardMaterial({
            color: 0x334155,
            emissive: 0x0f172a,
            emissiveIntensity: 0.15,
            roughness: 0.35,
            metalness: 0.6,
            side: THREE.DoubleSide,
          })
        );
        const borderMesh = new THREE.Mesh(borderGeo, borderMat);
        borderMesh.position.z = 0.004;
        tileGroup.add(borderMesh);

        const pin = new THREE.Mesh(pinGeo, pinMat);
        pin.position.set(row.w / 2 - 0.06, row.h / 2 - 0.05, 0.03);
        tileGroup.add(pin);

        this.group.add(tileGroup);

        const visual: EvidenceTileVisual = {
          def,
          group: tileGroup,
          hitMesh: faceMesh,
          faceMat,
          borderMat,
          texture,
          canvas,
          ctx,
          selected: false,
        };
        this.drawTileTexture(visual, row.headerColor, row.catLabel);
        this.tiles.set(def.id, visual);
      });
    }

    // Bottom action pads: SUGGEST | ACCUSE! | BACK TO TABLE
    const actions: Array<{
      action: EvidenceBoardAction;
      label: string;
      bg: string;
      accent: number;
      x: number;
    }> = [
      { action: 'suggest', label: 'SUGGEST', bg: '#1e3a5f', accent: 0x38bdf8, x: -1.45 },
      { action: 'accuse', label: 'ACCUSE!', bg: '#7f1d1d', accent: 0xfbbf24, x: 0 },
      { action: 'back', label: 'BACK TO TABLE', bg: '#1e293b', accent: 0x2e9d7b, x: 1.45 },
    ];

    const padW = 1.26;
    const padH = 0.38;
    const padGeo = this.trackGeo(new THREE.PlaneGeometry(padW, padH));
    const padBorderGeo = this.createBorderGeometry(padW + 0.05, padH + 0.05, 0.03);

    for (const cfg of actions) {
      const padGroup = new THREE.Group();
      padGroup.position.set(cfg.x, -0.96, 0.15);

      const canvas = document.createElement('canvas');
      canvas.width = 420;
      canvas.height = 128;
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = cfg.bg;
      ctx.fillRect(0, 0, 420, 128);
      ctx.strokeStyle = '#E3B94E';
      ctx.lineWidth = 6;
      ctx.strokeRect(4, 4, 412, 120);
      ctx.fillStyle = '#F5ECD7';
      ctx.font = 'bold 38px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(cfg.label, 210, 66);

      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.minFilter = THREE.LinearFilter;
      tex.magFilter = THREE.LinearFilter;

      const faceMat = this.trackMat(
        new THREE.MeshStandardMaterial({
          map: tex,
          roughness: 0.45,
          metalness: 0.1,
          emissive: cfg.accent,
          emissiveIntensity: 0.15,
          transparent: true,
          opacity: 1,
        })
      );
      const faceMesh = new THREE.Mesh(padGeo, faceMat);
      faceMesh.userData.boardAction = cfg.action;
      padGroup.add(faceMesh);

      const borderMat = this.trackMat(
        new THREE.MeshStandardMaterial({
          color: cfg.accent,
          emissive: cfg.accent,
          emissiveIntensity: 0.3,
          roughness: 0.3,
          metalness: 0.7,
          side: THREE.DoubleSide,
        })
      );
      const borderMesh = new THREE.Mesh(padBorderGeo, borderMat);
      borderMesh.position.z = 0.005;
      padGroup.add(borderMesh);

      this.group.add(padGroup);

      this.pads.set(cfg.action, {
        action: cfg.action,
        group: padGroup,
        hitMesh: faceMesh,
        faceMat,
        borderMat,
        enabled: true,
      });
    }
  }

  private drawTileTexture(
    visual: EvidenceTileVisual,
    headerColor: string,
    catLabel: string,
    isKnown = false
  ): void {
    const { ctx, canvas, def } = visual;
    const w = canvas.width;
    const h = canvas.height;

    ctx.fillStyle = isKnown ? '#E5DEC9' : '#FBF4E4';
    ctx.fillRect(0, 0, w, h);

    ctx.fillStyle = headerColor;
    ctx.fillRect(0, 0, w, 58);

    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 24px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(catLabel, w / 2, 30);

    const label = def.label;

    ctx.fillStyle = isKnown ? '#475569' : '#1B1A2E';
    ctx.font = 'bold 34px sans-serif';
    const words = label.split(' ');
    if (words.length >= 2 && label.length > 11) {
      const mid = Math.ceil(words.length / 2);
      ctx.fillText(words.slice(0, mid).join(' '), w / 2, 118, w - 24);
      ctx.fillText(words.slice(mid).join(' '), w / 2, 162, w - 24);
    } else {
      ctx.fillText(label, w / 2, 140, w - 24);
    }

    if (isKnown) {
      ctx.fillStyle = '#15803d';
      ctx.fillRect(w - 118, h - 38, 110, 30);
      ctx.fillStyle = '#FFFFFF';
      ctx.font = 'bold 18px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('✓ KNOWN', w - 63, h - 22);
    }

    visual.texture.needsUpdate = true;
  }

  public sync(snapshot: BoardStateSnapshot): void {
    const localSeat = snapshot.localSeat;
    const nextKnown = new Set<string>();
    for (const c of snapshot.cards) {
      if (c.ownerSeat === localSeat && c.zone === 'hand') {
        nextKnown.add(c.cardKey);
      }
    }
    for (const rec of snapshot.seenBySeat[localSeat] ?? []) {
      nextKnown.add(rec.cardKey);
    }
    for (const key of snapshot.secretsBySeat[localSeat] ?? []) {
      nextKnown.add(key);
    }
    const nextSig = Array.from(nextKnown).sort().join(',');

    if (!this.tilesSynced || nextSig !== this.knownSignature) {
      this.tilesSynced = true;
      this.knownKeys = nextKnown;
      this.knownSignature = nextSig;
      const catMeta: Record<CardCategory, { color: string; label: string }> = {
        suspect: { color: '#A3212B', label: 'SUSPECT' },
        weapon: { color: '#8f6a1f', label: 'WEAPON' },
        location: { color: '#1F6E5C', label: 'LOCATION' },
      };
      for (const tile of this.tiles.values()) {
        const meta = catMeta[tile.def.category];
        this.drawTileTexture(tile, meta.color, meta.label, this.knownKeys.has(tile.def.id));
      }
    }

    const sel = snapshot.selectedHypothesis ?? { s: null, w: null, l: null };
    for (const tile of this.tiles.values()) {
      tile.selected =
        tile.def.id === sel.s || tile.def.id === sel.w || tile.def.id === sel.l;
    }

    const canAct =
      snapshot.phase === 'play' &&
      snapshot.gameStatus === 'playing' &&
      snapshot.activeSeat === snapshot.localSeat &&
      !snapshot.pending;
    const hasCombo = Boolean(sel.s && sel.w && sel.l);
    const suggestsLeft = snapshot.suggestsThisTurn < snapshot.maxSuggestsThisTurn;

    const suggestPad = this.pads.get('suggest');
    if (suggestPad) suggestPad.enabled = canAct && hasCombo && suggestsLeft;

    const accusePad = this.pads.get('accuse');
    if (accusePad) accusePad.enabled = canAct && hasCombo;

    const backPad = this.pads.get('back');
    if (backPad) backPad.enabled = true;

    this.refreshVisuals();
  }

  public setHoveredTarget(
    tileKey: string | null,
    actionKey: EvidenceBoardAction | null
  ): void {
    if (this.hoveredTileKey === tileKey && this.hoveredActionKey === actionKey) return;
    this.hoveredTileKey = tileKey;
    this.hoveredActionKey = actionKey;
    this.refreshVisuals();
  }

  private refreshVisuals(): void {
    for (const [key, tile] of this.tiles.entries()) {
      const isHovered = this.hoveredTileKey === key;
      if (tile.selected) {
        tile.borderMat.color.setHex(0xfbbf24);
        tile.borderMat.emissive.setHex(0xf59e0b);
        tile.borderMat.emissiveIntensity = isHovered ? 1.3 : 0.95;
        tile.faceMat.emissiveIntensity = 0.25;
        tile.group.position.z = isHovered ? 0.19 : 0.165;
      } else if (isHovered) {
        tile.borderMat.color.setHex(0x38bdf8);
        tile.borderMat.emissive.setHex(0x0ea5e9);
        tile.borderMat.emissiveIntensity = 0.85;
        tile.faceMat.emissiveIntensity = 0.22;
        tile.group.position.z = 0.17;
      } else {
        tile.borderMat.color.setHex(0x334155);
        tile.borderMat.emissive.setHex(0x0f172a);
        tile.borderMat.emissiveIntensity = 0.15;
        tile.faceMat.emissiveIntensity = 0.1;
        tile.group.position.z = 0.14;
      }
    }

    for (const [action, pad] of this.pads.entries()) {
      const isHovered = this.hoveredActionKey === action;
      if (!pad.enabled) {
        pad.faceMat.opacity = 0.42;
        pad.faceMat.emissiveIntensity = 0.05;
        pad.borderMat.emissiveIntensity = 0.08;
        pad.group.position.z = 0.15;
      } else {
        pad.faceMat.opacity = 1;
        pad.faceMat.emissiveIntensity = isHovered ? 0.45 : 0.2;
        pad.borderMat.emissiveIntensity = isHovered ? 1.1 : 0.45;
        pad.group.position.z = isHovered ? 0.185 : 0.15;
      }
    }
  }

  public getInteractiveMeshes(): THREE.Object3D[] {
    const meshes: THREE.Object3D[] = [];
    for (const tile of this.tiles.values()) {
      meshes.push(tile.hitMesh);
    }
    for (const pad of this.pads.values()) {
      meshes.push(pad.hitMesh);
    }
    meshes.push(this.bgHitMesh);
    return meshes;
  }

  public update(elapsedTime: number): void {
    // Pulse SUGGEST and ACCUSE! pads when all 3 cards are selected and ready
    const pulse = 0.65 + Math.sin(elapsedTime * 5.0) * 0.45;
    for (const action of ['suggest', 'accuse'] as const) {
      const pad = this.pads.get(action);
      if (pad && pad.enabled && this.hoveredActionKey !== action) {
        pad.borderMat.emissiveIntensity = pulse;
        pad.faceMat.emissiveIntensity = 0.25 + Math.sin(elapsedTime * 5.0) * 0.12;
      }
    }
  }

  public dispose(): void {
    for (const tile of this.tiles.values()) {
      tile.texture.dispose();
    }
    for (const pad of this.pads.values()) {
      pad.faceMat.map?.dispose();
    }
    for (const geo of this.disposableGeometries) geo.dispose();
    for (const mat of this.disposableMaterials) mat.dispose();
  }
}
