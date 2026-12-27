import * as THREE from 'three';
import type { CardCategory, CardData } from '../types';
import { CARD_STORIES } from '../game/stories';

export const CARD_WIDTH = 1.05;
export const CARD_THICKNESS = 0.036;
export const CARD_DEPTH = 1.48;

const UP_AXIS = new THREE.Vector3(0, 1, 0);
const X_AXIS = new THREE.Vector3(1, 0, 0);
const Z_AXIS = new THREE.Vector3(0, 0, 1);

let sharedCardBackTexture: THREE.CanvasTexture | null = null;
let sharedSecretBackTexture: THREE.CanvasTexture | null = null;
let sharedCardGeometry: THREE.BoxGeometry | null = null;
let sharedEdgeMaterial: THREE.MeshStandardMaterial | null = null;
let sharedHighlightGeometry: THREE.PlaneGeometry | null = null;
let sharedTrimHorizGeo: THREE.BoxGeometry | null = null;
let sharedTrimVertGeo: THREE.BoxGeometry | null = null;
let sharedCornerStudGeo: THREE.CylinderGeometry | null = null;

const CATEGORY_THEME: Record<
  CardCategory,
  { label: string; headerBg: string; accent: string; trimHex: number }
> = {
  suspect: {
    label: 'SUSPECT',
    headerBg: '#7f1d1d',
    accent: '#ef4444',
    trimHex: 0xc24141,
  },
  weapon: {
    label: 'WEAPON',
    headerBg: '#78350f',
    accent: '#f59e0b',
    trimHex: 0xd99429,
  },
  location: {
    label: 'LOCATION',
    headerBg: '#134e4a',
    accent: '#14b8a6',
    trimHex: 0x22998e,
  },
};

function getSharedCardGeometry(): THREE.BoxGeometry {
  if (!sharedCardGeometry) {
    sharedCardGeometry = new THREE.BoxGeometry(CARD_WIDTH, CARD_THICKNESS, CARD_DEPTH);
  }
  return sharedCardGeometry;
}

function getSharedEdgeMaterial(): THREE.MeshStandardMaterial {
  if (!sharedEdgeMaterial) {
    sharedEdgeMaterial = new THREE.MeshStandardMaterial({
      color: 0x161c28,
      roughness: 0.45,
      metalness: 0.35,
    });
  }
  return sharedEdgeMaterial;
}

function getSharedHighlightGeometry(): THREE.PlaneGeometry {
  if (!sharedHighlightGeometry) {
    sharedHighlightGeometry = new THREE.PlaneGeometry(CARD_WIDTH + 0.16, CARD_DEPTH + 0.16);
    sharedHighlightGeometry.rotateX(-Math.PI / 2);
  }
  return sharedHighlightGeometry;
}

function getTrimGeometries(): {
  horiz: THREE.BoxGeometry;
  vert: THREE.BoxGeometry;
  stud: THREE.CylinderGeometry;
} {
  if (!sharedTrimHorizGeo) {
    sharedTrimHorizGeo = new THREE.BoxGeometry(CARD_WIDTH + 0.012, 0.012, 0.036);
  }
  if (!sharedTrimVertGeo) {
    sharedTrimVertGeo = new THREE.BoxGeometry(0.036, 0.012, CARD_DEPTH - 0.048);
  }
  if (!sharedCornerStudGeo) {
    sharedCornerStudGeo = new THREE.CylinderGeometry(0.022, 0.022, 0.015, 8);
  }
  return {
    horiz: sharedTrimHorizGeo,
    vert: sharedTrimVertGeo,
    stud: sharedCornerStudGeo,
  };
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function getSharedCardBackTexture(): THREE.CanvasTexture {
  if (sharedCardBackTexture) {
    return sharedCardBackTexture;
  }

  const width = 512;
  const height = 720;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;

  const bgGrad = ctx.createRadialGradient(
    width / 2,
    height / 2,
    40,
    width / 2,
    height / 2,
    height * 0.65
  );
  bgGrad.addColorStop(0, '#182138');
  bgGrad.addColorStop(0.55, '#0c1322');
  bgGrad.addColorStop(1, '#05070e');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, width, height);

  drawRoundedRectPath(ctx, 20, 20, width - 40, height - 40, 24);
  ctx.strokeStyle = 'rgba(212, 175, 55, 0.85)';
  ctx.lineWidth = 4;
  ctx.stroke();

  drawRoundedRectPath(ctx, 34, 34, width - 68, height - 68, 16);
  ctx.strokeStyle = 'rgba(212, 175, 55, 0.35)';
  ctx.lineWidth = 2;
  ctx.stroke();

  const cx = width / 2;
  const cy = height / 2;

  const rings = [174, 150, 118, 76];
  rings.forEach((r, idx) => {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.strokeStyle =
      idx % 2 === 0 ? 'rgba(212, 175, 55, 0.72)' : 'rgba(251, 191, 36, 0.32)';
    ctx.lineWidth = idx === 0 ? 3.5 : 2;
    ctx.stroke();
  });

  for (let i = 0; i < 16; i++) {
    const angle = (i / 16) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(angle) * 76, cy + Math.sin(angle) * 76);
    ctx.lineTo(cx + Math.cos(angle) * 150, cy + Math.sin(angle) * 150);
    ctx.strokeStyle =
      i % 4 === 0 ? 'rgba(212, 175, 55, 0.6)' : 'rgba(148, 163, 184, 0.22)';
    ctx.lineWidth = i % 4 === 0 ? 2.2 : 1.2;
    ctx.stroke();
  }

  ctx.save();
  ctx.translate(cx, cy);
  ctx.beginPath();
  ctx.arc(0, -14, 22, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(212, 175, 55, 0.22)';
  ctx.fill();
  ctx.strokeStyle = '#d4af37';
  ctx.lineWidth = 3;
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(-12, 6);
  ctx.lineTo(12, 6);
  ctx.lineTo(18, 42);
  ctx.lineTo(-18, 42);
  ctx.closePath();
  ctx.fillStyle = 'rgba(212, 175, 55, 0.22)';
  ctx.fill();
  ctx.strokeStyle = '#d4af37';
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.restore();

  ctx.fillStyle = '#d4af37';
  ctx.font = '700 28px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('MANOR', cx, 90);
  ctx.fillText('MYSTERY', cx, height - 90);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 8;
  sharedCardBackTexture = texture;
  return texture;
}

function getSharedSecretBackTexture(): THREE.CanvasTexture {
  if (sharedSecretBackTexture) {
    return sharedSecretBackTexture;
  }

  const width = 512;
  const height = 720;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;

  const bgGrad = ctx.createRadialGradient(
    width / 2,
    height / 2,
    40,
    width / 2,
    height / 2,
    height * 0.68
  );
  bgGrad.addColorStop(0, '#4c0d19');
  bgGrad.addColorStop(0.55, '#2b070e');
  bgGrad.addColorStop(1, '#140306');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, width, height);

  drawRoundedRectPath(ctx, 20, 20, width - 40, height - 40, 24);
  ctx.strokeStyle = '#d4af37';
  ctx.lineWidth = 5;
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(26, 26);
  ctx.lineTo(width / 2, height * 0.44);
  ctx.lineTo(width - 26, 26);
  ctx.strokeStyle = 'rgba(212, 175, 55, 0.55)';
  ctx.lineWidth = 3;
  ctx.stroke();

  const cx = width / 2;
  const cy = height * 0.46;

  ctx.beginPath();
  ctx.arc(cx, cy, 68, 0, Math.PI * 2);
  ctx.fillStyle = '#991b1b';
  ctx.fill();
  ctx.strokeStyle = '#fbbf24';
  ctx.lineWidth = 4;
  ctx.stroke();

  ctx.fillStyle = '#fef3c7';
  ctx.font = '800 34px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('★', cx, cy + 2);

  drawRoundedRectPath(ctx, 56, height * 0.64, width - 112, 120, 14);
  ctx.fillStyle = 'rgba(15, 23, 42, 0.6)';
  ctx.fill();
  ctx.strokeStyle = '#d4af37';
  ctx.lineWidth = 2.5;
  ctx.stroke();

  ctx.fillStyle = '#fbbf24';
  ctx.font = '800 30px system-ui, -apple-system, Segoe UI, sans-serif';
  ctx.fillText('CONFIDENTIAL', cx, height * 0.64 + 42);

  ctx.fillStyle = '#fde68a';
  ctx.font = '700 22px system-ui, -apple-system, Segoe UI, sans-serif';
  ctx.fillText('CASE FILE • SOLUTION', cx, height * 0.64 + 84);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 8;
  sharedSecretBackTexture = texture;
  return texture;
}

/** Cards with a rendered picture (built by the scripts in /art). The rest use the drawn art below. */
const RENDERED_ART: Record<string, string> = {
  s0: '/cards/s0.webp',
  s1: '/cards/s1.webp',
  s2: '/cards/s2.webp',
  s3: '/cards/s3.webp',
  s4: '/cards/s4.webp',
  s5: '/cards/s5.webp',
};
const renderedArtCache = new Map<string, Promise<HTMLImageElement>>();

function loadRenderedArt(url: string): Promise<HTMLImageElement> {
  let pending = renderedArtCache.get(url);
  if (!pending) {
    pending = new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error(`Could not load ${url}`));
      img.src = url;
    });
    renderedArtCache.set(url, pending);
  }
  return pending;
}

function drawSuspectPortrait(
  ctx: CanvasRenderingContext2D,
  cardKey: string,
  cx: number,
  cy: number
): void {
  // Dramatic noir spotlight behind portrait
  const spot = ctx.createRadialGradient(cx, cy - 10, 12, cx, cy, 130);
  spot.addColorStop(0, 'rgba(227, 185, 78, 0.35)');
  spot.addColorStop(0.6, 'rgba(127, 29, 29, 0.25)');
  spot.addColorStop(1, 'rgba(10, 12, 20, 0.92)');
  ctx.fillStyle = spot;
  ctx.fillRect(cx - 190, cy - 125, 380, 250);

  // Shoulders / torso base
  const coatColors: Record<string, string> = {
    s0: '#7f1d1d', // Lady Evelyn burgundy gown
    s1: '#44403c', // Inspector Graves tweed
    s2: '#e2e8f0', // Dr. Montgomery lab coat
    s3: '#92400e', // Detective Miller trenchcoat
    s4: '#065f46', // Baroness Vance emerald wrap
    s5: '#78350f', // Sheriff Callahan vest/jacket
  };
  ctx.fillStyle = coatColors[cardKey] ?? '#334155';
  ctx.beginPath();
  ctx.moveTo(cx - 88, cy + 125);
  ctx.quadraticCurveTo(cx - 72, cy + 44, cx, cy + 44);
  ctx.quadraticCurveTo(cx + 72, cy + 44, cx + 88, cy + 125);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 3;
  ctx.stroke();

  // Neck & Head
  ctx.fillStyle = '#e5b895';
  ctx.fillRect(cx - 14, cy + 20, 28, 30);

  ctx.beginPath();
  ctx.ellipse(cx, cy - 12, 42, 50, 0, 0, Math.PI * 2);
  ctx.fillStyle = '#f2ccb0';
  ctx.fill();
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 3;
  ctx.stroke();

  // Eyes
  ctx.fillStyle = '#0f172a';
  ctx.beginPath();
  ctx.arc(cx - 15, cy - 16, 4.2, 0, Math.PI * 2);
  ctx.arc(cx + 15, cy - 16, 4.2, 0, Math.PI * 2);
  ctx.fill();

  // Character-specific details (US & England Mystery)
  if (cardKey === 's0') {
    // Lady Evelyn: Victorian updo + sapphire tiara + pearl necklace
    ctx.fillStyle = '#292524';
    ctx.beginPath();
    ctx.arc(cx, cy - 64, 24, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(cx, cy - 42, 44, 22, 0, Math.PI, Math.PI * 2);
    ctx.fill();
    // Tiara
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(cx - 28, cy - 56);
    ctx.lineTo(cx, cy - 72);
    ctx.lineTo(cx + 28, cy - 56);
    ctx.stroke();
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.arc(cx, cy - 72, 6, 0, Math.PI * 2);
    ctx.fill();
    // Pearl necklace
    ctx.fillStyle = '#fef3c7';
    for (let i = -3; i <= 3; i++) {
      ctx.beginPath();
      ctx.arc(cx + i * 9, cy + 52 + (9 - i * i) * 0.8, 3.8, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (cardKey === 's1') {
    // Inspector Graves: British bowler hat + monocle + mustache
    ctx.fillStyle = '#111827';
    ctx.beginPath();
    ctx.ellipse(cx, cy - 44, 56, 10, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(cx, cy - 46, 38, Math.PI, 0);
    ctx.fill();
    // Monocle
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(cx + 15, cy - 16, 12, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx + 27, cy - 16);
    ctx.lineTo(cx + 32, cy + 28);
    ctx.stroke();
    // Mustache
    ctx.fillStyle = '#334155';
    ctx.beginPath();
    ctx.ellipse(cx - 10, cy + 6, 12, 5, -0.2, 0, Math.PI * 2);
    ctx.ellipse(cx + 10, cy + 6, 12, 5, 0.2, 0, Math.PI * 2);
    ctx.fill();
  } else if (cardKey === 's2') {
    // Dr. Montgomery: silver hair + spectacles + stethoscope
    ctx.fillStyle = '#cbd5e1';
    ctx.beginPath();
    ctx.arc(cx, cy - 36, 44, Math.PI, 0);
    ctx.fill();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(cx - 15, cy - 16, 11, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx + 15, cy - 16, 11, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx - 4, cy - 16);
    ctx.lineTo(cx + 4, cy - 16);
    ctx.stroke();
    // Stethoscope
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(cx, cy + 58, 30, 0, Math.PI);
    ctx.stroke();
  } else if (cardKey === 's3') {
    // Detective Miller: classic noir fedora + trenchcoat lapels
    ctx.fillStyle = '#78350f';
    ctx.beginPath();
    ctx.ellipse(cx, cy - 42, 64, 11, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(cx - 40, cy - 42);
    ctx.lineTo(cx - 32, cy - 84);
    ctx.lineTo(cx + 32, cy - 84);
    ctx.lineTo(cx + 40, cy - 42);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(cx - 38, cy - 52, 76, 10);
    // Upturned trench collar
    ctx.fillStyle = '#b45309';
    ctx.beginPath();
    ctx.moveTo(cx - 32, cy + 44);
    ctx.lineTo(cx - 48, cy + 16);
    ctx.lineTo(cx - 12, cy + 56);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(cx + 32, cy + 44);
    ctx.lineTo(cx + 48, cy + 16);
    ctx.lineTo(cx + 12, cy + 56);
    ctx.closePath();
    ctx.fill();
  } else if (cardKey === 's4') {
    // Baroness Vance: feathered fascinator hat + emerald fur collar
    ctx.fillStyle = '#1e1b4b';
    ctx.beginPath();
    ctx.arc(cx, cy - 22, 46, Math.PI * 0.9, Math.PI * 2.1);
    ctx.fill();
    ctx.fillStyle = '#dc2626';
    ctx.beginPath();
    ctx.ellipse(cx + 22, cy - 56, 30, 14, -0.35, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(cx + 22, cy - 56);
    ctx.quadraticCurveTo(cx + 58, cy - 88, cx + 68, cy - 64);
    ctx.stroke();
    // Pearl drop earrings
    ctx.fillStyle = '#fef3c7';
    ctx.beginPath();
    ctx.arc(cx - 42, cy + 2, 5, 0, Math.PI * 2);
    ctx.arc(cx + 42, cy + 2, 5, 0, Math.PI * 2);
    ctx.fill();
  } else {
    // Sheriff Callahan: wide-brimmed sheriff hat + gold star badge
    ctx.fillStyle = '#451a03';
    ctx.beginPath();
    ctx.ellipse(cx, cy - 42, 72, 12, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(cx - 40, cy - 42);
    ctx.lineTo(cx - 28, cy - 84);
    ctx.lineTo(cx, cy - 76);
    ctx.lineTo(cx + 28, cy - 84);
    ctx.lineTo(cx + 40, cy - 42);
    ctx.closePath();
    ctx.fill();
    // Gold sheriff star on hat & chest
    ctx.fillStyle = '#fbbf24';
    ctx.beginPath();
    ctx.arc(cx, cy - 58, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(cx - 32, cy + 78, 12, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawWeaponIllustration(
  ctx: CanvasRenderingContext2D,
  cardKey: string,
  cx: number,
  cy: number
): void {
  const spot = ctx.createRadialGradient(cx, cy, 10, cx, cy, 135);
  spot.addColorStop(0, 'rgba(245, 158, 11, 0.3)');
  spot.addColorStop(1, 'rgba(15, 17, 26, 0.94)');
  ctx.fillStyle = spot;
  ctx.fillRect(cx - 190, cy - 125, 380, 250);

  if (cardKey === 'w0') {
    // Brass Candlestick
    ctx.fillStyle = '#d97706';
    ctx.fillRect(cx - 40, cy + 82, 80, 16);
    ctx.fillRect(cx - 10, cy - 16, 20, 98);
    ctx.fillRect(cx - 26, cy + 16, 52, 12);
    ctx.fillStyle = '#fef3c7';
    ctx.fillRect(cx - 12, cy - 64, 24, 48);
    ctx.fillStyle = '#f97316';
    ctx.beginPath();
    ctx.ellipse(cx, cy - 86, 12, 22, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fde047';
    ctx.beginPath();
    ctx.ellipse(cx, cy - 82, 6, 12, 0, 0, Math.PI * 2);
    ctx.fill();
  } else if (cardKey === 'w1') {
    // Silver Letter Opener
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-0.6);
    ctx.fillStyle = '#e2e8f0';
    ctx.beginPath();
    ctx.moveTo(-25, -9);
    ctx.lineTo(118, 0);
    ctx.lineTo(-25, 9);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 2;
    ctx.stroke();
    // Ornate silver crossguard & hilt
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(-32, -24, 10, 48);
    ctx.fillStyle = '#64748b';
    drawRoundedRectPath(ctx, -96, -8, 66, 16, 8);
    ctx.fill();
    ctx.restore();
  } else if (cardKey === 'w2') {
    // Revolver
    ctx.fillStyle = '#475569';
    ctx.fillRect(cx - 24, cy - 26, 110, 20);
    ctx.fillRect(cx - 28, cy - 6, 52, 32);
    // Cylinder
    ctx.fillStyle = '#94a3b8';
    drawRoundedRectPath(ctx, cx - 18, cy - 10, 34, 26, 4);
    ctx.fill();
    // Walnut grip
    ctx.fillStyle = '#78350f';
    ctx.beginPath();
    ctx.moveTo(cx - 24, cy + 20);
    ctx.lineTo(cx - 64, cy + 76);
    ctx.lineTo(cx - 34, cy + 84);
    ctx.lineTo(cx - 4, cy + 26);
    ctx.closePath();
    ctx.fill();
  } else if (cardKey === 'w3') {
    // Lead Pipe
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-0.4);
    ctx.fillStyle = '#64748b';
    drawRoundedRectPath(ctx, -110, -16, 200, 32, 8);
    ctx.fill();
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 3;
    ctx.stroke();
    // Pipe elbow joint
    ctx.fillStyle = '#475569';
    ctx.fillRect(72, -22, 32, 44);
    ctx.strokeRect(72, -22, 32, 44);
    ctx.restore();
  } else if (cardKey === 'w4') {
    // Poisoned Whiskey
    ctx.fillStyle = '#78350f';
    drawRoundedRectPath(ctx, cx - 42, cy - 26, 84, 114, 14);
    ctx.fill();
    ctx.strokeStyle = '#fde68a';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fillStyle = '#b45309';
    ctx.fillRect(cx - 34, cy + 16, 68, 64);
    // Bottle neck & cork
    ctx.fillStyle = '#451a03';
    ctx.fillRect(cx - 14, cy - 68, 28, 44);
    ctx.fillStyle = '#d97706';
    ctx.fillRect(cx - 16, cy - 80, 32, 14);
    // Green poison drop emblem
    ctx.fillStyle = '#22c55e';
    ctx.beginPath();
    ctx.arc(cx, cy + 46, 14, 0, Math.PI * 2);
    ctx.fill();
  } else {
    // Wrench
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-0.55);
    ctx.fillStyle = '#94a3b8';
    drawRoundedRectPath(ctx, -104, -12, 176, 24, 6);
    ctx.fill();
    ctx.fillStyle = '#64748b';
    ctx.beginPath();
    ctx.arc(76, 0, 32, 0.5, Math.PI * 2 - 0.5);
    ctx.lineTo(76, 0);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
  }
}

function drawLocationIllustration(
  ctx: CanvasRenderingContext2D,
  cardKey: string,
  cx: number,
  cy: number
): void {
  const sky = ctx.createLinearGradient(0, cy - 125, 0, cy + 125);
  sky.addColorStop(0, '#0b1b26');
  sky.addColorStop(1, '#132a2e');
  ctx.fillStyle = sky;
  ctx.fillRect(cx - 190, cy - 125, 380, 250);

  if (cardKey === 'l0') {
    // Victorian Study: bookshelves + green banker's lamp
    ctx.fillStyle = '#451a03';
    ctx.fillRect(cx - 165, cy - 95, 110, 190);
    ctx.fillRect(cx + 55, cy - 95, 110, 190);
    const colors = ['#dc2626', '#d97706', '#0d9488', '#3b82f6'];
    for (let row = 0; row < 4; row++) {
      for (let b = 0; b < 5; b++) {
        ctx.fillStyle = colors[(row + b) % colors.length];
        ctx.fillRect(cx - 155 + b * 19, cy - 82 + row * 44, 14, 34);
        ctx.fillRect(cx + 65 + b * 19, cy - 82 + row * 44, 14, 34);
      }
    }
    ctx.fillStyle = '#15803d';
    ctx.beginPath();
    ctx.ellipse(cx, cy + 10, 28, 14, 0, Math.PI, 0);
    ctx.fill();
    ctx.fillStyle = '#d4af37';
    ctx.fillRect(cx - 4, cy + 10, 8, 38);
  } else if (cardKey === 'l1') {
    // Thames Pier: misty water + wooden pilings + gas streetlamp
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(cx - 190, cy + 28, 380, 97);
    ctx.fillStyle = '#451a03';
    ctx.fillRect(cx - 160, cy + 12, 320, 18);
    ctx.fillRect(cx - 110, cy + 30, 16, 70);
    ctx.fillRect(cx + 94, cy + 30, 16, 70);
    // Streetlamp
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(cx - 4, cy - 82, 8, 100);
    ctx.fillStyle = '#fde047';
    ctx.beginPath();
    ctx.arc(cx, cy - 86, 16, 0, Math.PI * 2);
    ctx.fill();
  } else if (cardKey === 'l2') {
    // Boston Speakeasy: brick wall + heavy door + glowing amber sign
    ctx.fillStyle = '#450a0a';
    ctx.fillRect(cx - 170, cy - 105, 340, 210);
    ctx.fillStyle = '#292524';
    ctx.fillRect(cx - 52, cy - 52, 104, 157);
    ctx.fillStyle = '#fbbf24';
    ctx.fillRect(cx - 20, cy - 22, 40, 14);
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 4;
    ctx.strokeRect(cx - 90, cy - 92, 180, 30);
  } else if (cardKey === 'l3') {
    // Scotland Yard Archive: steel filing cabinets + green shade lamp
    ctx.fillStyle = '#334155';
    ctx.fillRect(cx - 135, cy - 72, 78, 172);
    ctx.fillRect(cx - 39, cy - 72, 78, 172);
    ctx.fillRect(cx + 57, cy - 72, 78, 172);
    ctx.fillStyle = '#94a3b8';
    for (let r = 0; r < 3; r++) {
      ctx.fillRect(cx - 115, cy - 48 + r * 52, 38, 8);
      ctx.fillRect(cx - 19, cy - 48 + r * 52, 38, 8);
      ctx.fillRect(cx + 77, cy - 48 + r * 52, 38, 8);
    }
  } else if (cardKey === 'l4') {
    // Conservatory: glass greenhouse arches + palms
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(cx, cy + 40, 125, Math.PI, 0);
    ctx.stroke();
    ctx.fillStyle = '#15803d';
    ctx.beginPath();
    ctx.ellipse(cx - 48, cy + 40, 44, 18, -0.4, 0, Math.PI * 2);
    ctx.ellipse(cx + 48, cy + 40, 44, 18, 0.4, 0, Math.PI * 2);
    ctx.fill();
  } else if (cardKey === 'l5') {
    // Clocktower: stone tower + glowing round clock face
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(cx - 64, cy - 82, 128, 190);
    ctx.beginPath();
    ctx.moveTo(cx - 72, cy - 82);
    ctx.lineTo(cx, cy - 122);
    ctx.lineTo(cx + 72, cy - 82);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#fef3c7';
    ctx.beginPath();
    ctx.arc(cx, cy - 22, 42, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(cx, cy - 22);
    ctx.lineTo(cx, cy - 50);
    ctx.moveTo(cx, cy - 22);
    ctx.lineTo(cx + 24, cy - 12);
    ctx.stroke();
  } else if (cardKey === 'l6') {
    // Subway Platform: tiled tunnel + yellow platform strip + tracks
    ctx.fillStyle = '#1e293b';
    ctx.beginPath();
    ctx.arc(cx, cy + 40, 132, Math.PI, 0);
    ctx.fill();
    ctx.fillStyle = '#eab308';
    ctx.fillRect(cx - 170, cy + 48, 340, 14);
    ctx.fillStyle = '#64748b';
    ctx.fillRect(cx - 170, cy + 62, 340, 48);
  } else if (cardKey === 'l7') {
    // Billiard Room: emerald pool table + cue + hanging lamp
    ctx.fillStyle = '#451a03';
    ctx.fillRect(cx - 125, cy + 16, 250, 46);
    ctx.fillStyle = '#15803d';
    ctx.fillRect(cx - 110, cy + 6, 220, 22);
    ctx.fillStyle = '#f8fafc';
    ctx.beginPath();
    ctx.arc(cx - 32, cy + 14, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ef4444';
    ctx.beginPath();
    ctx.arc(cx + 26, cy + 14, 7, 0, Math.PI * 2);
    ctx.fill();
  } else {
    // Manor Cellar: vaulted stone arches + wine casks + lantern
    ctx.fillStyle = '#78350f';
    const barrels = [
      [cx - 64, cy + 48],
      [cx + 64, cy + 48],
      [cx, cy - 12],
    ];
    for (const [bx, by] of barrels) {
      ctx.beginPath();
      ctx.arc(bx, by, 44, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#d97706';
      ctx.lineWidth = 4;
      ctx.stroke();
    }
  }
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length === 0) return ['Unknown'];
  const lines: string[] = [];
  let current = words[0];

  for (let i = 1; i < words.length; i++) {
    const test = `${current} ${words[i]}`;
    if (ctx.measureText(test).width <= maxWidth) {
      current = test;
    } else {
      lines.push(current);
      current = words[i];
    }
  }
  lines.push(current);
  return lines;
}

function createCardFrontTexture(card: CardData): THREE.CanvasTexture {
  const width = 512;
  const height = 720;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;

  const theme = CATEGORY_THEME[card.category] ?? CATEGORY_THEME.suspect;
  const accent = card.color || theme.accent;

  // Warm aged parchment card face
  const faceGrad = ctx.createLinearGradient(0, 0, 0, height);
  faceGrad.addColorStop(0, '#f5efe0');
  faceGrad.addColorStop(1, '#dfd2b8');
  ctx.fillStyle = faceGrad;
  ctx.fillRect(0, 0, width, height);

  // Subtle parchment grain dots
  ctx.fillStyle = 'rgba(120, 90, 45, 0.05)';
  for (let i = 0; i < 120; i++) {
    const gx = (i * 73) % width;
    const gy = (i * 137) % height;
    ctx.fillRect(gx, gy, 3, 3);
  }

  // Outer border
  drawRoundedRectPath(ctx, 18, 18, width - 36, height - 36, 20);
  ctx.strokeStyle = card.isSecretTarget ? '#d4af37' : accent;
  ctx.lineWidth = 7;
  ctx.stroke();

  // Category Header Bar
  drawRoundedRectPath(ctx, 34, 34, width - 68, 78, 12);
  ctx.fillStyle = theme.headerBg;
  ctx.fill();
  ctx.strokeStyle = accent;
  ctx.lineWidth = 3;
  ctx.stroke();

  ctx.fillStyle = '#f8fafc';
  ctx.font = '800 30px system-ui, -apple-system, Segoe UI, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(theme.label, 54, 73);

  // Card key pill
  ctx.fillStyle = 'rgba(15, 23, 42, 0.6)';
  drawRoundedRectPath(ctx, width - 126, 48, 72, 50, 10);
  ctx.fill();
  ctx.fillStyle = '#fde68a';
  ctx.font = '700 22px system-ui, -apple-system, Segoe UI, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText((card.cardKey || '').toUpperCase(), width - 90, 73);

  // Framed Illustration Viewport
  const artX = 46;
  const artY = 130;
  const artW = width - 92;
  const artH = 266;
  ctx.save();
  drawRoundedRectPath(ctx, artX, artY, artW, artH, 14);
  ctx.clip();
  const artCx = artX + artW / 2;
  const artCy = artY + artH / 2;
  if (card.category === 'suspect') {
    drawSuspectPortrait(ctx, card.cardKey, artCx, artCy);
  } else if (card.category === 'weapon') {
    drawWeaponIllustration(ctx, card.cardKey, artCx, artCy);
  } else {
    drawLocationIllustration(ctx, card.cardKey, artCx, artCy);
  }
  ctx.restore();

  const strokeArtFrame = (): void => {
    drawRoundedRectPath(ctx, artX, artY, artW, artH, 14);
    ctx.strokeStyle = '#d4af37';
    ctx.lineWidth = 4;
    ctx.stroke();
  };
  strokeArtFrame();

  // Label Plate
  drawRoundedRectPath(ctx, 44, 412, width - 88, 230, 14);
  ctx.fillStyle = '#fbf7ed';
  ctx.fill();
  ctx.strokeStyle = accent;
  ctx.lineWidth = 3;
  ctx.stroke();

  ctx.fillStyle = '#0f172a';
  ctx.font = '800 36px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(card.label || 'Unknown', width / 2, 446, width - 116);

  ctx.fillStyle = accent;
  ctx.fillRect(width / 2 - 60, 473, 120, 3);

  // Story
  const story = CARD_STORIES[card.cardKey];
  if (story) {
    ctx.fillStyle = '#292118';
    ctx.font = '600 26px Georgia, serif';
    const lines = wrapTextLines(ctx, story, width - 124);
    const lineHeight = 31;
    const startY = 558 - ((lines.length - 1) * lineHeight) / 2;
    lines.forEach((line, idx) => {
      ctx.fillText(line, width / 2, startY + idx * lineHeight, width - 116);
    });
  }

  // Footer
  ctx.fillStyle = '#475569';
  ctx.font = '700 18px system-ui, -apple-system, Segoe UI, sans-serif';
  ctx.fillText(
    card.isSecretTarget ? 'CONFIDENTIAL SOLUTION CARD' : 'MANOR MYSTERY EVIDENCE',
    width / 2,
    670
  );

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 8;

  const artUrl = RENDERED_ART[card.cardKey];
  if (artUrl) {
    loadRenderedArt(artUrl)
      .then((img) => {
        ctx.save();
        drawRoundedRectPath(ctx, artX, artY, artW, artH, 14);
        ctx.clip();
        ctx.drawImage(img, artX, artY, artW, artH);
        ctx.restore();
        strokeArtFrame();
        texture.needsUpdate = true;
      })
      .catch((err) => console.warn(err)); // the drawn portrait stays
  }
  return texture;
}

export class CardMesh {
  public readonly cardId: string;
  public readonly root: THREE.Group;

  private readonly bodyMesh: THREE.Mesh;
  private readonly frontMaterial: THREE.MeshStandardMaterial;
  private readonly backMaterial: THREE.MeshStandardMaterial;
  private readonly trimMaterial: THREE.MeshStandardMaterial;
  private frontTexture: THREE.CanvasTexture;
  private readonly highlightMesh: THREE.Mesh;
  private readonly highlightMaterial: THREE.MeshBasicMaterial;

  private targetPosition = new THREE.Vector3();
  private targetRotationY = 0;
  private targetTiltX = 0;
  private targetFanY = 0;
  private targetFaceUp = false;
  private targetQuaternion = new THREE.Quaternion();
  private readonly qYaw = new THREE.Quaternion();
  private readonly qTilt = new THREE.Quaternion();
  private readonly qFan = new THREE.Quaternion();
  private readonly qFlip = new THREE.Quaternion();

  private isHovered = false;
  private isSelected = false;
  private isActionHighlighted = false;
  private customHighlightHex: number | null = null;
  private scaleOverride: number | null = null;
  private povAnchored = false;
  private povLift = 0;
  private povScale = 1;
  private pulseTime = 0;
  private currentSignature = '';
  private currentIsSecret = false;

  constructor(card: CardData) {
    this.cardId = card.id;
    this.root = new THREE.Group();
    this.root.name = `Card_${card.id}`;
    this.root.userData.cardId = card.id;

    this.frontTexture = createCardFrontTexture(card);
    this.currentSignature = this.getSignature(card);
    this.currentIsSecret = Boolean(card.isSecretTarget);

    this.frontMaterial = new THREE.MeshStandardMaterial({
      map: this.frontTexture,
      roughness: 0.38,
      metalness: 0.05,
    });

    this.backMaterial = new THREE.MeshStandardMaterial({
      map: this.currentIsSecret
        ? getSharedSecretBackTexture()
        : getSharedCardBackTexture(),
      roughness: 0.42,
      metalness: 0.15,
    });

    const edge = getSharedEdgeMaterial();
    const materials = [
      edge,
      edge,
      this.frontMaterial,
      this.backMaterial,
      edge,
      edge,
    ];

    this.bodyMesh = new THREE.Mesh(getSharedCardGeometry(), materials);
    this.bodyMesh.castShadow = true;
    this.bodyMesh.receiveShadow = true;
    this.bodyMesh.userData.cardId = card.id;
    this.root.add(this.bodyMesh);

    // Raised 3D layered bezel/trim around the card front (+Y)
    const theme = CATEGORY_THEME[card.category] ?? CATEGORY_THEME.suspect;
    this.trimMaterial = new THREE.MeshStandardMaterial({
      color: this.currentIsSecret ? 0xd4af37 : theme.trimHex,
      roughness: 0.35,
      metalness: 0.65,
    });
    const trimGeos = getTrimGeometries();
    const trimY = CARD_THICKNESS * 0.5 + 0.004;

    const topBar = new THREE.Mesh(trimGeos.horiz, this.trimMaterial);
    topBar.position.set(0, trimY, -CARD_DEPTH * 0.5 + 0.018);
    const botBar = new THREE.Mesh(trimGeos.horiz, this.trimMaterial);
    botBar.position.set(0, trimY, CARD_DEPTH * 0.5 - 0.018);
    const leftBar = new THREE.Mesh(trimGeos.vert, this.trimMaterial);
    leftBar.position.set(-CARD_WIDTH * 0.5 + 0.018, trimY, 0);
    const rightBar = new THREE.Mesh(trimGeos.vert, this.trimMaterial);
    rightBar.position.set(CARD_WIDTH * 0.5 - 0.018, trimY, 0);

    const corners = [
      [-CARD_WIDTH * 0.5 + 0.022, -CARD_DEPTH * 0.5 + 0.022],
      [CARD_WIDTH * 0.5 - 0.022, -CARD_DEPTH * 0.5 + 0.022],
      [-CARD_WIDTH * 0.5 + 0.022, CARD_DEPTH * 0.5 - 0.022],
      [CARD_WIDTH * 0.5 - 0.022, CARD_DEPTH * 0.5 - 0.022],
    ];
    for (const [cx, cz] of corners) {
      const stud = new THREE.Mesh(trimGeos.stud, this.trimMaterial);
      stud.position.set(cx, trimY + 0.002, cz);
      stud.userData.cardId = card.id;
      this.root.add(stud);
    }

    for (const bar of [topBar, botBar, leftBar, rightBar]) {
      bar.userData.cardId = card.id;
      this.root.add(bar);
    }

    this.highlightMaterial = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    this.highlightMesh = new THREE.Mesh(getSharedHighlightGeometry(), this.highlightMaterial);
    this.highlightMesh.position.y = -CARD_THICKNESS * 0.5 - 0.004;
    this.highlightMesh.visible = false;
    this.root.add(this.highlightMesh);

    this.targetFaceUp = card.faceUp;
    this.updateTargetQuaternion();
    this.root.quaternion.copy(this.targetQuaternion);
  }

  private getSignature(card: CardData): string {
    return [
      card.cardKey,
      card.category,
      card.label,
      card.color,
      card.isSecretTarget ? '1' : '0',
    ].join('|');
  }

  /** The drawn card front, for showing a large copy in the HUD. */
  public getFaceCanvas(): HTMLCanvasElement {
    return this.frontTexture.image as HTMLCanvasElement;
  }

  public updateCardData(card: CardData, faceUpOverride?: boolean): void {
    const nextIsSecret = Boolean(card.isSecretTarget);
    if (nextIsSecret !== this.currentIsSecret) {
      this.currentIsSecret = nextIsSecret;
      this.backMaterial.map = nextIsSecret
        ? getSharedSecretBackTexture()
        : getSharedCardBackTexture();
      this.backMaterial.needsUpdate = true;
    }

    const nextSig = this.getSignature(card);
    if (nextSig !== this.currentSignature) {
      this.currentSignature = nextSig;
      this.frontTexture.dispose();
      this.frontTexture = createCardFrontTexture(card);
      this.frontMaterial.map = this.frontTexture;
      this.frontMaterial.needsUpdate = true;

      const theme = CATEGORY_THEME[card.category] ?? CATEGORY_THEME.suspect;
      this.trimMaterial.color.setHex(nextIsSecret ? 0xd4af37 : theme.trimHex);
    }

    const effectiveFaceUp = faceUpOverride !== undefined ? faceUpOverride : card.faceUp;
    if (this.targetFaceUp !== effectiveFaceUp) {
      this.targetFaceUp = effectiveFaceUp;
      this.updateTargetQuaternion();
    }
  }

  public setTargetTransform(
    position: THREE.Vector3,
    rotationY: number,
    immediate = false,
    tiltX = 0,
    fanY = 0,
    scaleOverride: number | null = null
  ): void {
    this.povAnchored = false;
    this.scaleOverride = scaleOverride;
    this.targetPosition.copy(position);
    if (
      this.targetRotationY !== rotationY ||
      this.targetTiltX !== tiltX ||
      this.targetFanY !== fanY
    ) {
      this.targetRotationY = rotationY;
      this.targetTiltX = tiltX;
      this.targetFanY = fanY;
      this.updateTargetQuaternion();
    }
    if (immediate) {
      this.root.position.copy(this.targetPosition);
      this.root.quaternion.copy(this.targetQuaternion);
    }
  }

  public setCameraAnchoredTransform(
    worldPosition: THREE.Vector3,
    worldQuaternion: THREE.Quaternion,
    baseScale: number
  ): void {
    this.povAnchored = true;
    this.povScale = baseScale;
    this.root.position.copy(worldPosition);
    this.root.quaternion.copy(worldQuaternion);
  }

  public setWorldPose(
    position: THREE.Vector3,
    quaternion: THREE.Quaternion,
    scale: number
  ): void {
    this.povAnchored = true;
    this.root.position.copy(position);
    this.root.quaternion.copy(quaternion);
    this.root.scale.setScalar(Math.max(0.001, scale));
  }

  public getPovLift(): number {
    return this.povLift;
  }

  public isPovAnchored(): boolean {
    return this.povAnchored;
  }

  public setHovered(hovered: boolean): void {
    this.isHovered = hovered;
  }

  public setSelected(selected: boolean): void {
    this.isSelected = selected;
  }

  public setActionHighlight(highlighted: boolean): void {
    this.isActionHighlighted = highlighted;
  }

  public setCustomHighlight(colorHex: number | null): void {
    this.customHighlightHex = colorHex;
  }

  public setScaleOverride(scale: number | null): void {
    this.scaleOverride = scale;
  }

  private updateTargetQuaternion(): void {
    this.qYaw.setFromAxisAngle(UP_AXIS, this.targetRotationY);
    this.qTilt.setFromAxisAngle(X_AXIS, this.targetTiltX);
    this.qFan.setFromAxisAngle(UP_AXIS, this.targetFanY);
    this.qFlip.setFromAxisAngle(Z_AXIS, this.targetFaceUp ? 0 : Math.PI);
    this.targetQuaternion
      .copy(this.qYaw)
      .multiply(this.qTilt)
      .multiply(this.qFan)
      .multiply(this.qFlip);
  }

  public update(dt: number): void {
    const posAlpha = 1 - Math.exp(-12 * dt);
    const rotAlpha = 1 - Math.exp(-11 * dt);

    if (this.povAnchored) {
      const targetLift =
        this.isSelected || this.isActionHighlighted ? 0.15 : this.isHovered ? 0.13 : 0;
      this.povLift = THREE.MathUtils.lerp(this.povLift, targetLift, posAlpha);
      const scaleMult =
        this.isSelected || this.isActionHighlighted ? 1.42 : this.isHovered ? 1.35 : 1.0;
      const nextScale = THREE.MathUtils.lerp(
        this.root.scale.x,
        this.povScale * scaleMult,
        posAlpha
      );
      this.root.scale.setScalar(Math.max(0.001, nextScale));
    } else {
      const liftY =
        this.isSelected || this.isActionHighlighted ? 0.24 : this.isHovered ? 0.14 : 0;
      const desiredX = this.targetPosition.x;
      const desiredY = this.targetPosition.y + liftY;
      const desiredZ = this.targetPosition.z;

      this.root.position.x = THREE.MathUtils.lerp(this.root.position.x, desiredX, posAlpha);
      this.root.position.y = THREE.MathUtils.lerp(this.root.position.y, desiredY, posAlpha);
      this.root.position.z = THREE.MathUtils.lerp(this.root.position.z, desiredZ, posAlpha);

      this.root.quaternion.slerp(this.targetQuaternion, rotAlpha);

      if (this.scaleOverride !== null) {
        this.root.scale.setScalar(Math.max(0.001, this.scaleOverride));
      } else {
        const targetScale = this.isSelected ? 1.06 : this.isHovered ? 1.035 : 1.0;
        const nextScale = THREE.MathUtils.lerp(this.root.scale.x, targetScale, posAlpha);
        this.root.scale.setScalar(nextScale);
      }
    }

    if (
      this.customHighlightHex !== null ||
      this.isSelected ||
      this.isActionHighlighted ||
      this.isHovered
    ) {
      this.pulseTime += dt * 4.5;
      this.highlightMesh.visible = true;
      if (this.customHighlightHex !== null) {
        this.highlightMaterial.color.setHex(this.customHighlightHex);
        this.highlightMaterial.opacity = 0.65 + Math.sin(this.pulseTime * 1.4) * 0.2;
      } else if (this.isSelected || this.isActionHighlighted) {
        this.highlightMaterial.color.setHex(0xfbbf24);
        this.highlightMaterial.opacity = 0.6 + Math.sin(this.pulseTime) * 0.22;
      } else {
        this.highlightMaterial.color.setHex(0x38bdf8);
        this.highlightMaterial.opacity = 0.4;
      }
    } else {
      this.highlightMesh.visible = false;
      this.highlightMaterial.opacity = 0;
    }
  }

  public dispose(): void {
    this.frontTexture.dispose();
    this.frontMaterial.dispose();
    this.backMaterial.dispose();
    this.trimMaterial.dispose();
    this.highlightMaterial.dispose();
  }
}
