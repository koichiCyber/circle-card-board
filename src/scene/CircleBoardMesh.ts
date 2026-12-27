import * as THREE from 'three';
import type { BoardSlot, SeatId, ZoneType } from '../types';

interface SlotVisual {
  slot: BoardSlot;
  group: THREE.Group;
  hitMesh: THREE.Mesh;
  frameMesh: THREE.Mesh;
  fillMesh: THREE.Mesh;
  baseFrameColor: number;
  baseFillColor: number;
}

interface SeatBeacon {
  seatIndex: number;
  angle: number;
  gemMesh: THREE.Mesh;
  ringMesh: THREE.Mesh;
}

interface RingPulseState {
  colorHex: number;
  emissiveHex: number;
  elapsed: number;
  duration: number;
  flashCount: number;
}

interface TableRingRef {
  mat: THREE.MeshStandardMaterial;
  baseColor: number;
  baseEmissive: number;
  baseIntensity: number;
}

const ZONE_STYLE: Record<ZoneType, { frame: number; fill: number; fillOpacity: number }> = {
  deck: { frame: 0xd97706, fill: 0x0f141e, fillOpacity: 0.72 },
  discard: { frame: 0xb91c1c, fill: 0x1a0e14, fillOpacity: 0.68 },
  center: { frame: 0xd97706, fill: 0x11131d, fillOpacity: 0.65 },
  board_slot: { frame: 0x1d4ed8, fill: 0x0b1320, fillOpacity: 0.5 },
  hand: { frame: 0x475569, fill: 0x0b0f18, fillOpacity: 0.4 },
};

export class CircleBoardMesh {
  public readonly group = new THREE.Group();

  private readonly tableGroup = new THREE.Group();
  private readonly sectorLinesGroup = new THREE.Group();
  private readonly slotsGroup = new THREE.Group();
  private readonly beaconsGroup = new THREE.Group();

  private slotVisuals = new Map<string, SlotVisual>();
  private seatBeacons: SeatBeacon[] = [];
  private tableRings: TableRingRef[] = [];
  private effectRingMesh: THREE.Mesh | null = null;
  private activeRingPulse: RingPulseState | null = null;
  private seatAngles = new Map<SeatId, number>();
  private highlightedSlotIds = new Set<string>();
  private hoveredSlotId: string | null = null;
  private activeSeat: SeatId = 0;
  private lastSeatCount = -1;

  // Interactive Seat 0 table props (Turn Bell & Role Dossier Plaque)
  private bellGroup: THREE.Group | null = null;
  private bellDomeMat: THREE.MeshStandardMaterial | null = null;
  private bellRingMat: THREE.MeshStandardMaterial | null = null;
  private roleGroup: THREE.Group | null = null;
  private roleMat: THREE.MeshStandardMaterial | null = null;
  private roleBorderMat: THREE.MeshStandardMaterial | null = null;
  private interactivePropMeshes: THREE.Object3D[] = [];
  private turnBellReady = false;
  private hoveredProp: 'bell' | 'role' | null = null;

  // 3D Centerpiece Revolver
  private gunGroup: THREE.Group | null = null;
  private gunBodyGroup: THREE.Group | null = null;
  private gunMetalMat: THREE.MeshStandardMaterial | null = null;
  private gunFlashMesh: THREE.Mesh | null = null;
  private gunFlashLight: THREE.PointLight | null = null;
  private gunSmokePuffs: Array<{
    mesh: THREE.Mesh;
    vel: THREE.Vector3;
    age: number;
    maxAge: number;
  }> = [];
  private gunMeshes: THREE.Object3D[] = [];
  private gunBulletsLeft = 3;
  private gunAiming = false;
  private gunHovered = false;
  private gunAimTarget = new THREE.Vector3(0, 0.55, -2.5);
  private gunFlashTimer = 0;
  private gunRecoil = 0;
  private readonly gunRestPos = new THREE.Vector3(0.72, 0.09, 0.18);
  private readonly gunAimPos = new THREE.Vector3(0.35, 1.35, 2.25);

  // Compact pad dimensions for the 3 center solution slots
  private readonly padWidth = 0.86;
  private readonly padHeight = 1.18;
  private readonly hitGeo = new THREE.PlaneGeometry(0.92, 1.24);
  private readonly fillGeo = new THREE.PlaneGeometry(this.padWidth, this.padHeight);
  private readonly frameGeo: THREE.BufferGeometry;

  private readonly disposableGeometries: THREE.BufferGeometry[] = [];
  private readonly disposableMaterials: THREE.Material[] = [];

  constructor() {
    this.frameGeo = this.createPadFrameGeometry(this.padWidth + 0.06, this.padHeight + 0.06, 0.032);
    this.disposableGeometries.push(this.hitGeo, this.fillGeo, this.frameGeo);

    this.group.add(this.tableGroup);
    this.group.add(this.sectorLinesGroup);
    this.group.add(this.slotsGroup);
    this.group.add(this.beaconsGroup);

    this.buildTableBase();
  }

  private createPadFrameGeometry(w: number, h: number, thickness: number): THREE.BufferGeometry {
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

    return new THREE.ShapeGeometry(shape);
  }

  private buildTableBase(): void {
    // 1. Compact dark PSX slate/wood outer plinth (radius ~2.95)
    const outerRimGeo = new THREE.CylinderGeometry(2.96, 3.08, 0.28, 32);
    const outerRimMat = new THREE.MeshStandardMaterial({
      color: 0x0e1017,
      roughness: 0.72,
      metalness: 0.2,
    });
    const outerRim = new THREE.Mesh(outerRimGeo, outerRimMat);
    outerRim.position.y = -0.15;
    outerRim.receiveShadow = true;
    this.tableGroup.add(outerRim);
    this.disposableGeometries.push(outerRimGeo);
    this.disposableMaterials.push(outerRimMat);

    // 2. Dark gunmetal bevel ring
    const bevelGeo = new THREE.TorusGeometry(2.88, 0.06, 10, 32);
    const bevelMat = new THREE.MeshStandardMaterial({
      color: 0x262d3d,
      roughness: 0.45,
      metalness: 0.65,
    });
    const bevel = new THREE.Mesh(bevelGeo, bevelMat);
    bevel.rotation.x = Math.PI / 2;
    bevel.position.y = 0.0;
    bevel.receiveShadow = true;
    this.tableGroup.add(bevel);
    this.disposableGeometries.push(bevelGeo);
    this.disposableMaterials.push(bevelMat);

    // 3. Compact dark felt play surface (radius 2.82)
    const feltGeo = new THREE.CylinderGeometry(2.82, 2.82, 0.08, 32);
    const feltMat = new THREE.MeshStandardMaterial({
      color: 0x080e17,
      roughness: 0.95,
      metalness: 0.04,
    });
    const felt = new THREE.Mesh(feltGeo, feltMat);
    felt.position.y = -0.04;
    felt.receiveShadow = true;
    this.tableGroup.add(felt);
    this.disposableGeometries.push(feltGeo);
    this.disposableMaterials.push(feltMat);

    // 4. Central Case Envelope ring + outer divider ring
    const ringSpecs = [
      { radius: 2.28, width: 0.04, color: 0xb45309, emissive: 0x78350f, emissiveIntensity: 0.35 },
      { radius: 1.05, width: 0.035, color: 0x475569, emissive: 0x1e293b, emissiveIntensity: 0.2 },
    ];

    for (const spec of ringSpecs) {
      const ringGeo = new THREE.RingGeometry(spec.radius - spec.width / 2, spec.radius + spec.width / 2, 32);
      const ringMat = new THREE.MeshStandardMaterial({
        color: spec.color,
        emissive: spec.emissive,
        emissiveIntensity: spec.emissiveIntensity,
        roughness: 0.4,
        metalness: 0.65,
        side: THREE.DoubleSide,
      });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.004;
      ring.receiveShadow = true;
      this.tableGroup.add(ring);
      this.tableRings.push({
        mat: ringMat,
        baseColor: spec.color,
        baseEmissive: spec.emissive,
        baseIntensity: spec.emissiveIntensity,
      });
      this.disposableGeometries.push(ringGeo);
      this.disposableMaterials.push(ringMat);
    }

    // Glowing effect ring overlay for Suggest / Show / Accuse animations
    const effectGeo = new THREE.RingGeometry(2.14, 2.42, 32);
    const effectMat = new THREE.MeshStandardMaterial({
      color: 0xfbbf24,
      emissive: 0xf59e0b,
      emissiveIntensity: 1.4,
      transparent: true,
      opacity: 0,
      roughness: 0.3,
      metalness: 0.4,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const effectRing = new THREE.Mesh(effectGeo, effectMat);
    effectRing.rotation.x = -Math.PI / 2;
    effectRing.position.y = 0.009;
    this.tableGroup.add(effectRing);
    this.effectRingMesh = effectRing;
    this.disposableGeometries.push(effectGeo);
    this.disposableMaterials.push(effectMat);

    // 5. Brass rim studs around the bevel ring
    const studGeo = new THREE.CylinderGeometry(0.042, 0.052, 0.03, 8);
    const studMat = new THREE.MeshStandardMaterial({
      color: 0xd97706,
      roughness: 0.3,
      metalness: 0.85,
    });
    this.disposableGeometries.push(studGeo);
    this.disposableMaterials.push(studMat);
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const stud = new THREE.Mesh(studGeo, studMat);
      stud.position.set(Math.cos(a) * 2.88, 0.045, Math.sin(a) * 2.88);
      this.tableGroup.add(stud);
    }

    // 6. Central 3D Case File Folder with red "TOP SECRET" ribbon & wax seal
    const folderGroup = new THREE.Group();
    folderGroup.position.set(0, 0.012, 0);
    folderGroup.rotation.y = 0.1;

    const folderGeo = new THREE.BoxGeometry(1.38, 0.024, 1.0);
    const folderMat = new THREE.MeshStandardMaterial({
      color: 0x8c6d46,
      roughness: 0.85,
      metalness: 0.05,
    });
    const folder = new THREE.Mesh(folderGeo, folderMat);
    folder.receiveShadow = true;
    folderGroup.add(folder);

    const tabGeo = new THREE.BoxGeometry(0.42, 0.024, 0.1);
    const tab = new THREE.Mesh(tabGeo, folderMat);
    tab.position.set(-0.34, 0, -0.54);
    folderGroup.add(tab);

    const ribbonGeo = new THREE.BoxGeometry(1.4, 0.028, 0.15);
    const ribbonMat = new THREE.MeshStandardMaterial({
      color: 0x991b1b,
      emissive: 0x450a0a,
      emissiveIntensity: 0.25,
      roughness: 0.65,
    });
    const ribbon = new THREE.Mesh(ribbonGeo, ribbonMat);
    ribbon.position.y = 0.004;
    folderGroup.add(ribbon);

    const sealGeo = new THREE.CylinderGeometry(0.12, 0.13, 0.036, 10);
    const sealMat = new THREE.MeshStandardMaterial({
      color: 0xdc2626,
      emissive: 0x7f1d1d,
      emissiveIntensity: 0.35,
      roughness: 0.35,
      metalness: 0.15,
    });
    const seal = new THREE.Mesh(sealGeo, sealMat);
    seal.position.set(0, 0.012, 0);
    folderGroup.add(seal);

    const sealInnerGeo = new THREE.CylinderGeometry(0.07, 0.07, 0.04, 8);
    const sealInner = new THREE.Mesh(sealInnerGeo, studMat);
    sealInner.position.set(0, 0.014, 0);
    folderGroup.add(sealInner);

    this.tableGroup.add(folderGroup);
    this.disposableGeometries.push(folderGeo, tabGeo, ribbonGeo, sealGeo, sealInnerGeo);
    this.disposableMaterials.push(folderMat, ribbonMat, sealMat);

    // 7. Interactive 3D Brass Turn Bell (right of Seat 0) & Role Dossier Plaque (left of Seat 0)
    this.buildInteractiveProps(studMat);
    this.buildCenterGun(studMat);
  }

  private buildCenterGun(brassMat: THREE.MeshStandardMaterial): void {
    const gunGroup = new THREE.Group();
    gunGroup.position.copy(this.gunRestPos);

    const gunBodyGroup = new THREE.Group();
    gunGroup.add(gunBodyGroup);

    const gunMetalMat = new THREE.MeshStandardMaterial({
      color: 0x262d3d,
      emissive: 0x0f172a,
      emissiveIntensity: 0.15,
      roughness: 0.35,
      metalness: 0.85,
    });
    const woodGripMat = new THREE.MeshStandardMaterial({
      color: 0x4a2c18,
      roughness: 0.78,
      metalness: 0.08,
    });
    const flashMat = new THREE.MeshBasicMaterial({
      color: 0xfef08a,
      transparent: true,
      opacity: 0.95,
    });

    // Frame
    const frameGeo = new THREE.BoxGeometry(0.065, 0.085, 0.22);
    const frame = new THREE.Mesh(frameGeo, gunMetalMat);
    frame.position.set(0, 0, 0);
    frame.castShadow = true;
    gunBodyGroup.add(frame);

    // Fluted Cylinder
    const cylGeo = new THREE.CylinderGeometry(0.058, 0.058, 0.11, 8);
    const cylinder = new THREE.Mesh(cylGeo, gunMetalMat);
    cylinder.rotation.x = Math.PI / 2;
    cylinder.position.set(0, 0.015, -0.02);
    cylinder.castShadow = true;
    gunBodyGroup.add(cylinder);

    // Octagonal Barrel pointing along -Z
    const barrelGeo = new THREE.CylinderGeometry(0.024, 0.028, 0.3, 6);
    const barrel = new THREE.Mesh(barrelGeo, gunMetalMat);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.032, -0.22);
    barrel.castShadow = true;
    gunBodyGroup.add(barrel);

    // Top sight
    const sightGeo = new THREE.BoxGeometry(0.015, 0.025, 0.03);
    const sight = new THREE.Mesh(sightGeo, brassMat);
    sight.position.set(0, 0.06, -0.35);
    gunBodyGroup.add(sight);

    // Wooden Grip
    const gripGeo = new THREE.BoxGeometry(0.058, 0.19, 0.085);
    const grip = new THREE.Mesh(gripGeo, woodGripMat);
    grip.position.set(0, -0.09, 0.12);
    grip.rotation.x = 0.42;
    grip.castShadow = true;
    gunBodyGroup.add(grip);

    // Brass trigger guard
    const guardGeo = new THREE.BoxGeometry(0.03, 0.05, 0.07);
    const guard = new THREE.Mesh(guardGeo, brassMat);
    guard.position.set(0, -0.055, 0.03);
    gunBodyGroup.add(guard);

    // Hammer spur
    const hammerGeo = new THREE.BoxGeometry(0.024, 0.045, 0.035);
    const hammer = new THREE.Mesh(hammerGeo, brassMat);
    hammer.position.set(0, 0.055, 0.1);
    hammer.rotation.x = -0.35;
    gunBodyGroup.add(hammer);

    // Muzzle Flash (spiky PSX octahedron at barrel tip)
    const flashGeo = new THREE.OctahedronGeometry(0.16, 0);
    const flashMesh = new THREE.Mesh(flashGeo, flashMat);
    flashMesh.position.set(0, 0.032, -0.4);
    flashMesh.scale.set(0.8, 0.8, 1.8);
    flashMesh.visible = false;
    gunBodyGroup.add(flashMesh);

    const flashLight = new THREE.PointLight(0xfde047, 0, 7, 1.5);
    flashLight.position.set(0, 0.05, -0.42);
    gunBodyGroup.add(flashLight);

    // Tag all gun meshes for raycasting
    gunBodyGroup.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh && obj !== flashMesh) {
        obj.userData.isCenterGun = true;
        this.gunMeshes.push(obj);
      }
    });

    this.group.add(gunGroup);
    this.gunGroup = gunGroup;
    this.gunBodyGroup = gunBodyGroup;
    this.gunMetalMat = gunMetalMat;
    this.gunFlashMesh = flashMesh;
    this.gunFlashLight = flashLight;

    this.disposableGeometries.push(
      frameGeo,
      cylGeo,
      barrelGeo,
      sightGeo,
      gripGeo,
      guardGeo,
      hammerGeo,
      flashGeo
    );
    this.disposableMaterials.push(gunMetalMat, woodGripMat, flashMat);
  }

  public syncCenterGun(bulletsLeft: number, aiming: boolean): void {
    this.gunBulletsLeft = bulletsLeft;
    this.gunAiming = aiming;
    if (this.gunGroup) {
      this.gunGroup.visible = bulletsLeft > 0 || this.gunFlashTimer > 0;
    }
  }

  public setGunHovered(hovered: boolean): void {
    this.gunHovered = hovered;
  }

  public setGunAimTarget(target: THREE.Vector3 | null): void {
    if (target) {
      this.gunAimTarget.copy(target);
    } else {
      this.gunAimTarget.set(0, 0.55, -2.5);
    }
  }

  public getCenterGunMeshes(): THREE.Object3D[] {
    if (!this.gunGroup || !this.gunGroup.visible || this.gunBulletsLeft <= 0) return [];
    return this.gunMeshes;
  }

  public triggerGunshot(targetPos: THREE.Vector3 | null): void {
    if (targetPos) {
      this.gunAimTarget.copy(targetPos);
    }
    this.gunFlashTimer = 0.14;
    this.gunRecoil = 1.0;

    if (this.gunFlashMesh) {
      this.gunFlashMesh.visible = true;
      this.gunFlashMesh.rotation.z = Math.random() * Math.PI;
    }
    if (this.gunFlashLight) {
      this.gunFlashLight.intensity = 6.5;
    }

    // Spawn 3 rising grey PSX cube smoke puffs at the barrel tip
    const worldTip = new THREE.Vector3(0, 0.04, -0.4);
    if (this.gunBodyGroup) {
      this.gunBodyGroup.localToWorld(worldTip);
    }
    const puffGeo = new THREE.BoxGeometry(0.08, 0.08, 0.08);
    for (let i = 0; i < 3; i++) {
      const puffMat = new THREE.MeshStandardMaterial({
        color: 0x94a3b8,
        roughness: 0.95,
        transparent: true,
        opacity: 0.85,
      });
      const puff = new THREE.Mesh(puffGeo, puffMat);
      puff.position.copy(worldTip).add(
        new THREE.Vector3(
          (Math.random() - 0.5) * 0.12,
          i * 0.05,
          (Math.random() - 0.5) * 0.12
        )
      );
      this.group.add(puff);
      this.gunSmokePuffs.push({
        mesh: puff,
        vel: new THREE.Vector3(
          (Math.random() - 0.5) * 0.22,
          0.55 + Math.random() * 0.3,
          (Math.random() - 0.5) * 0.22
        ),
        age: 0,
        maxAge: 0.85 + Math.random() * 0.25,
      });
    }
  }

  private buildInteractiveProps(brassMat: THREE.MeshStandardMaterial): void {
    // --- Brass Turn Bell (x = 1.15, z = 2.02) ---
    const bellGroup = new THREE.Group();
    bellGroup.position.set(1.15, 0.01, 2.02);

    const bellBaseGeo = new THREE.CylinderGeometry(0.22, 0.25, 0.05, 16);
    const bellBaseMat = new THREE.MeshStandardMaterial({
      color: 0x161922,
      roughness: 0.55,
      metalness: 0.35,
    });
    const bellBase = new THREE.Mesh(bellBaseGeo, bellBaseMat);
    bellBase.position.y = 0.025;
    bellBase.castShadow = true;
    bellBase.userData.tableProp = 'bell';
    bellGroup.add(bellBase);

    const bellDomeGeo = new THREE.SphereGeometry(0.16, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.55);
    const bellDomeMat = new THREE.MeshStandardMaterial({
      color: 0xe3b94e,
      emissive: 0x92400e,
      emissiveIntensity: 0.25,
      roughness: 0.25,
      metalness: 0.85,
    });
    const bellDome = new THREE.Mesh(bellDomeGeo, bellDomeMat);
    bellDome.position.y = 0.05;
    bellDome.castShadow = true;
    bellDome.userData.tableProp = 'bell';
    bellGroup.add(bellDome);

    const plungerGeo = new THREE.CylinderGeometry(0.035, 0.035, 0.05, 10);
    const plunger = new THREE.Mesh(plungerGeo, brassMat);
    plunger.position.y = 0.22;
    plunger.userData.tableProp = 'bell';
    bellGroup.add(plunger);

    const bellRingGeo = new THREE.RingGeometry(0.25, 0.31, 16);
    const bellRingMat = new THREE.MeshStandardMaterial({
      color: 0x2e9d7b,
      emissive: 0x2e9d7b,
      emissiveIntensity: 0.2,
      transparent: true,
      opacity: 0.35,
      side: THREE.DoubleSide,
    });
    const bellRing = new THREE.Mesh(bellRingGeo, bellRingMat);
    bellRing.rotation.x = -Math.PI / 2;
    bellRing.position.y = 0.008;
    bellGroup.add(bellRing);

    this.tableGroup.add(bellGroup);
    this.bellGroup = bellGroup;
    this.bellDomeMat = bellDomeMat;
    this.bellRingMat = bellRingMat;

    // --- Role Dossier Plaque (x = -1.15, z = 2.02) ---
    const roleGroup = new THREE.Group();
    roleGroup.position.set(-1.15, 0.015, 2.02);
    roleGroup.rotation.y = 0.24;

    const plaqueGeo = new THREE.BoxGeometry(0.56, 0.03, 0.38);
    const plaqueCanvas = document.createElement('canvas');
    plaqueCanvas.width = 256;
    plaqueCanvas.height = 176;
    const ctx = plaqueCanvas.getContext('2d')!;
    ctx.fillStyle = '#1b1628';
    ctx.fillRect(0, 0, 256, 176);
    ctx.strokeStyle = '#E3B94E';
    ctx.lineWidth = 8;
    ctx.strokeRect(6, 6, 244, 164);
    ctx.fillStyle = '#E3B94E';
    ctx.font = 'bold 28px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('SECRET', 128, 66);
    ctx.fillStyle = '#F5ECD7';
    ctx.font = 'bold 26px sans-serif';
    ctx.fillText('ROLE', 128, 112);

    const roleTex = new THREE.CanvasTexture(plaqueCanvas);
    roleTex.colorSpace = THREE.SRGBColorSpace;
    roleTex.minFilter = THREE.NearestFilter;
    roleTex.magFilter = THREE.NearestFilter;

    const roleMat = new THREE.MeshStandardMaterial({
      map: roleTex,
      emissive: 0x3b2f13,
      emissiveIntensity: 0.22,
      roughness: 0.5,
      metalness: 0.2,
    });
    const plaqueMesh = new THREE.Mesh(plaqueGeo, roleMat);
    plaqueMesh.castShadow = true;
    plaqueMesh.userData.tableProp = 'role';
    roleGroup.add(plaqueMesh);

    const roleBorderGeo = this.createPadFrameGeometry(0.6, 0.42, 0.03);
    const roleBorderMat = new THREE.MeshStandardMaterial({
      color: 0xe3b94e,
      emissive: 0x92400e,
      emissiveIntensity: 0.25,
      roughness: 0.35,
      metalness: 0.7,
      side: THREE.DoubleSide,
    });
    const roleBorder = new THREE.Mesh(roleBorderGeo, roleBorderMat);
    roleBorder.rotation.x = -Math.PI / 2;
    roleBorder.position.y = 0.017;
    roleGroup.add(roleBorder);

    this.tableGroup.add(roleGroup);
    this.roleGroup = roleGroup;
    this.roleMat = roleMat;
    this.roleBorderMat = roleBorderMat;

    this.interactivePropMeshes = [bellBase, bellDome, plunger, plaqueMesh];
    this.disposableGeometries.push(
      bellBaseGeo,
      bellDomeGeo,
      plungerGeo,
      bellRingGeo,
      plaqueGeo,
      roleBorderGeo
    );
    this.disposableMaterials.push(bellBaseMat, bellDomeMat, bellRingMat, roleMat, roleBorderMat);
  }

  public setTurnBellReady(ready: boolean): void {
    this.turnBellReady = ready;
  }

  public setHoveredProp(prop: 'bell' | 'role' | null): void {
    if (this.hoveredProp === prop) return;
    this.hoveredProp = prop;
    if (this.bellGroup) {
      this.bellGroup.position.y = prop === 'bell' ? 0.03 : 0.01;
    }
    if (this.roleGroup) {
      this.roleGroup.position.y = prop === 'role' ? 0.035 : 0.015;
    }
    if (this.roleMat && this.roleBorderMat) {
      this.roleMat.emissiveIntensity = prop === 'role' ? 0.55 : 0.22;
      this.roleBorderMat.emissiveIntensity = prop === 'role' ? 0.9 : 0.25;
    }
  }

  public getInteractivePropMeshes(): THREE.Object3D[] {
    return this.interactivePropMeshes;
  }

  public syncSlots(slots: BoardSlot[], activeSeat: SeatId): void {
    this.activeSeat = activeSeat;

    // Derive seat angles from hand or board_slot slots so beacons & sectors match
    this.seatAngles.clear();
    const seatVectors = new Map<SeatId, { x: number; z: number; count: number }>();

    for (const slot of slots) {
      if (slot.seatIndex !== null && (slot.zone === 'hand' || slot.zone === 'board_slot')) {
        const entry = seatVectors.get(slot.seatIndex) ?? { x: 0, z: 0, count: 0 };
        entry.x += slot.position.x;
        entry.z += slot.position.z;
        entry.count += 1;
        seatVectors.set(slot.seatIndex, entry);
      }
    }

    for (const [seatId, vec] of seatVectors.entries()) {
      if (vec.count > 0) {
        this.seatAngles.set(seatId, Math.atan2(vec.z, vec.x));
      }
    }

    const seatCount = Math.max(1, this.seatAngles.size || 4);
    if (seatCount !== this.lastSeatCount || this.seatBeacons.length !== seatCount) {
      this.rebuildSectorLines(seatCount);
      this.rebuildSeatBeacons(seatCount);
      this.lastSeatCount = seatCount;
    }

    // Keep ONLY the 3 center solution slots on the compact table (remove unused outer hand/board_slot pads)
    const centerSlots = slots.filter((s) => s.zone === 'center');
    const incomingIds = new Set(centerSlots.map((s) => s.id));
    let needsRebuild = incomingIds.size !== this.slotVisuals.size;
    if (!needsRebuild) {
      for (const id of incomingIds) {
        if (!this.slotVisuals.has(id)) {
          needsRebuild = true;
          break;
        }
      }
    }

    if (needsRebuild) {
      this.clearSlotVisuals();
      for (const slot of centerSlots) {
        this.createSlotVisual(slot);
      }
    } else {
      for (const slot of centerSlots) {
        const visual = this.slotVisuals.get(slot.id);
        if (visual) {
          visual.slot = slot;
          // Pull center slot positions inward slightly to fit inside the 2.28 Case Envelope ring
          visual.group.position.set(slot.position.x * 0.72, slot.position.y + 0.006, slot.position.z * 0.72);
          visual.group.rotation.y = slot.rotationY;
        }
      }
    }

    this.refreshSlotMaterials();
    this.refreshBeacons();
  }

  private rebuildSectorLines(seatCount: number): void {
    while (this.sectorLinesGroup.children.length > 0) {
      const child = this.sectorLinesGroup.children[0] as THREE.Mesh;
      this.sectorLinesGroup.remove(child);
      child.geometry.dispose();
      (child.material as THREE.Material).dispose();
    }

    if (seatCount < 2) return;

    const sortedAngles = Array.from(this.seatAngles.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([, ang]) => ang);

    const innerR = 2.28;
    const outerR = 2.82;
    const length = outerR - innerR;
    const midR = (innerR + outerR) / 2;

    for (let i = 0; i < seatCount; i++) {
      let boundaryAngle: number;
      if (sortedAngles.length === seatCount) {
        const a1 = sortedAngles[i];
        const a2 = sortedAngles[(i + 1) % seatCount];
        let diff = a2 - a1;
        while (diff <= 0) diff += Math.PI * 2;
        boundaryAngle = a1 + diff / 2;
      } else {
        boundaryAngle = ((i + 0.5) / seatCount) * Math.PI * 2;
      }

      const lineGeo = new THREE.PlaneGeometry(length, 0.02);
      const lineMat = new THREE.MeshStandardMaterial({
        color: 0x334155,
        emissive: 0x0f172a,
        roughness: 0.6,
        metalness: 0.5,
        transparent: true,
        opacity: 0.5,
      });
      const line = new THREE.Mesh(lineGeo, lineMat);
      line.rotation.x = -Math.PI / 2;
      line.rotation.z = -boundaryAngle;
      line.position.set(Math.cos(boundaryAngle) * midR, 0.004, Math.sin(boundaryAngle) * midR);
      this.sectorLinesGroup.add(line);
    }
  }

  private rebuildSeatBeacons(seatCount: number): void {
    while (this.beaconsGroup.children.length > 0) {
      const child = this.beaconsGroup.children[0] as THREE.Mesh;
      this.beaconsGroup.remove(child);
      child.geometry.dispose();
      (child.material as THREE.Material).dispose();
    }
    this.seatBeacons = [];

    const radius = 2.88;
    for (let i = 0; i < seatCount; i++) {
      const angle = this.seatAngles.get(i) ?? (i / seatCount) * Math.PI * 2;
      const x = Math.cos(angle) * radius;
      const z = Math.sin(angle) * radius;

      const baseGeo = new THREE.CylinderGeometry(0.11, 0.13, 0.05, 12);
      const baseMat = new THREE.MeshStandardMaterial({
        color: 0x1e293b,
        roughness: 0.45,
        metalness: 0.7,
      });
      const baseMesh = new THREE.Mesh(baseGeo, baseMat);
      baseMesh.position.set(x, 0.02, z);
      this.beaconsGroup.add(baseMesh);

      const gemGeo = new THREE.CylinderGeometry(0.065, 0.065, 0.06, 12);
      const gemMat = new THREE.MeshStandardMaterial({
        color: 0x475569,
        emissive: 0x000000,
        emissiveIntensity: 0.4,
        roughness: 0.3,
        metalness: 0.3,
      });
      const gemMesh = new THREE.Mesh(gemGeo, gemMat);
      gemMesh.position.set(x, 0.045, z);
      this.beaconsGroup.add(gemMesh);

      this.seatBeacons.push({ seatIndex: i, angle, gemMesh, ringMesh: baseMesh });
    }
  }

  private clearSlotVisuals(): void {
    for (const visual of this.slotVisuals.values()) {
      this.slotsGroup.remove(visual.group);
      (visual.frameMesh.material as THREE.Material).dispose();
      (visual.fillMesh.material as THREE.Material).dispose();
      (visual.hitMesh.material as THREE.Material).dispose();
    }
    this.slotVisuals.clear();
  }

  private createSlotVisual(slot: BoardSlot): void {
    const style = ZONE_STYLE[slot.zone];
    const group = new THREE.Group();
    group.position.set(slot.position.x * 0.72, slot.position.y + 0.006, slot.position.z * 0.72);
    group.rotation.y = slot.rotationY;

    const fillMat = new THREE.MeshStandardMaterial({
      color: style.fill,
      roughness: 0.9,
      metalness: 0.08,
      transparent: true,
      opacity: style.fillOpacity,
    });
    const fillMesh = new THREE.Mesh(this.fillGeo, fillMat);
    fillMesh.rotation.x = -Math.PI / 2;
    fillMesh.receiveShadow = true;
    group.add(fillMesh);

    const frameMat = new THREE.MeshStandardMaterial({
      color: style.frame,
      emissive: style.frame,
      emissiveIntensity: 0.2,
      roughness: 0.4,
      metalness: 0.5,
      side: THREE.DoubleSide,
    });
    const frameMesh = new THREE.Mesh(this.frameGeo, frameMat);
    frameMesh.rotation.x = -Math.PI / 2;
    frameMesh.position.y = 0.002;
    group.add(frameMesh);

    const hitMat = new THREE.MeshBasicMaterial({ visible: false });
    const hitMesh = new THREE.Mesh(this.hitGeo, hitMat);
    hitMesh.rotation.x = -Math.PI / 2;
    hitMesh.position.y = 0.01;
    hitMesh.userData.slotId = slot.id;
    group.add(hitMesh);

    this.slotsGroup.add(group);
    this.slotVisuals.set(slot.id, {
      slot,
      group,
      hitMesh,
      frameMesh,
      fillMesh,
      baseFrameColor: style.frame,
      baseFillColor: style.fill,
    });
  }

  public setHighlightedSlots(slotIds: string[]): void {
    this.highlightedSlotIds = new Set(slotIds);
    this.refreshSlotMaterials();
  }

  public setHoveredSlot(slotId: string | null): void {
    if (this.hoveredSlotId === slotId) return;
    this.hoveredSlotId = slotId;
    this.refreshSlotMaterials();
  }

  private refreshSlotMaterials(): void {
    for (const [id, visual] of this.slotVisuals.entries()) {
      const isHighlighted = this.highlightedSlotIds.has(id);
      const isHovered = this.hoveredSlotId === id;

      const frameMat = visual.frameMesh.material as THREE.MeshStandardMaterial;
      const fillMat = visual.fillMesh.material as THREE.MeshStandardMaterial;

      if (isHovered && isHighlighted) {
        frameMat.color.setHex(0xfef08a);
        frameMat.emissive.setHex(0xfacc15);
        frameMat.emissiveIntensity = 1.1;
        fillMat.color.setHex(0x164e63);
        fillMat.opacity = 0.85;
        visual.group.position.y = visual.slot.position.y + 0.02;
      } else if (isHighlighted) {
        frameMat.color.setHex(0x22d3ee);
        frameMat.emissive.setHex(0x06b6d4);
        frameMat.emissiveIntensity = 0.75;
        fillMat.color.setHex(0x0e3a4c);
        fillMat.opacity = 0.75;
        visual.group.position.y = visual.slot.position.y + 0.012;
      } else if (isHovered) {
        frameMat.color.setHex(0xe2e8f0);
        frameMat.emissive.setHex(0x94a3b8);
        frameMat.emissiveIntensity = 0.5;
        fillMat.color.setHex(visual.baseFillColor);
        fillMat.opacity = 0.7;
        visual.group.position.y = visual.slot.position.y + 0.012;
      } else {
        frameMat.color.setHex(visual.baseFrameColor);
        frameMat.emissive.setHex(visual.baseFrameColor);
        frameMat.emissiveIntensity = 0.16;
        fillMat.color.setHex(visual.baseFillColor);
        fillMat.opacity = ZONE_STYLE[visual.slot.zone].fillOpacity;
        visual.group.position.y = visual.slot.position.y + 0.006;
      }
    }
  }

  private refreshBeacons(): void {
    for (const beacon of this.seatBeacons) {
      const mat = beacon.gemMesh.material as THREE.MeshStandardMaterial;
      if (beacon.seatIndex === this.activeSeat) {
        mat.color.setHex(0xfbbf24);
        mat.emissive.setHex(0xf59e0b);
        mat.emissiveIntensity = 1.1;
      } else {
        mat.color.setHex(0x334155);
        mat.emissive.setHex(0x090d16);
        mat.emissiveIntensity = 0.1;
      }
    }
  }

  public getSlotMeshes(): THREE.Object3D[] {
    const meshes: THREE.Object3D[] = [];
    for (const visual of this.slotVisuals.values()) {
      meshes.push(visual.hitMesh);
    }
    return meshes;
  }

  public getSeatAngle(seatId: SeatId): number | null {
    return this.seatAngles.get(seatId) ?? null;
  }

  public getSeatAngles(): Map<SeatId, number> {
    return new Map(this.seatAngles);
  }

  public triggerRingPulse(
    colorHex: number,
    emissiveHex: number,
    durationSec = 2.0,
    flashCount = 2
  ): void {
    this.activeRingPulse = {
      colorHex,
      emissiveHex,
      elapsed: 0,
      duration: Math.max(0.2, durationSec),
      flashCount: Math.max(1, flashCount),
    };
  }

  public update(dt: number, elapsedTime: number): void {
    // Update 3D Centerpiece Revolver position, aim, recoil, muzzle flash & smoke puffs
    if (this.gunGroup && this.gunBodyGroup && this.gunMetalMat) {
      const alpha = 1 - Math.exp(-12 * Math.min(dt, 0.1));
      const desiredPos = this.gunAiming ? this.gunAimPos : this.gunRestPos;
      this.gunGroup.position.lerp(desiredPos, alpha);

      if (this.gunAiming) {
        this.gunGroup.lookAt(this.gunAimTarget);
        this.gunBodyGroup.rotation.z += (0 - this.gunBodyGroup.rotation.z) * alpha;
        // gunBodyGroup barrel points along local -Z, while Object3D.lookAt aims +Z
        this.gunBodyGroup.rotation.y = Math.PI;
        this.gunMetalMat.emissive.setHex(0xe11d48);
        this.gunMetalMat.emissiveIntensity = 0.45 + Math.sin(elapsedTime * 6) * 0.2;
      } else {
        // Rest flat on its side next to Case File Folder
        const restQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0.55, 0));
        this.gunGroup.quaternion.slerp(restQuat, alpha);
        this.gunBodyGroup.rotation.z += (Math.PI / 2 - this.gunBodyGroup.rotation.z) * alpha;
        this.gunBodyGroup.rotation.y += (0 - this.gunBodyGroup.rotation.y) * alpha;
        this.gunMetalMat.emissive.setHex(this.gunHovered ? 0xfbbf24 : 0x0f172a);
        this.gunMetalMat.emissiveIntensity = this.gunHovered ? 0.65 : 0.15;
      }

      if (this.gunRecoil > 0) {
        this.gunRecoil = Math.max(0, this.gunRecoil - dt * 5.5);
        this.gunBodyGroup.position.z = this.gunRecoil * 0.14;
        this.gunBodyGroup.rotation.x = this.gunRecoil * 0.35;
      } else {
        this.gunBodyGroup.position.z = 0;
        this.gunBodyGroup.rotation.x = 0;
      }

      if (this.gunFlashTimer > 0) {
        this.gunFlashTimer -= dt;
        if (this.gunFlashTimer <= 0) {
          this.gunFlashTimer = 0;
          if (this.gunFlashMesh) this.gunFlashMesh.visible = false;
          if (this.gunFlashLight) this.gunFlashLight.intensity = 0;
          this.gunGroup.visible = this.gunBulletsLeft > 0;
        }
      }
    }

    if (this.gunSmokePuffs.length > 0) {
      for (let i = this.gunSmokePuffs.length - 1; i >= 0; i--) {
        const p = this.gunSmokePuffs[i];
        p.age += dt;
        const t = p.age / p.maxAge;
        if (t >= 1) {
          this.group.remove(p.mesh);
          p.mesh.geometry.dispose();
          (p.mesh.material as THREE.Material).dispose();
          this.gunSmokePuffs.splice(i, 1);
        } else {
          p.mesh.position.addScaledVector(p.vel, dt);
          const s = 1 + t * 1.6;
          p.mesh.scale.set(s, s, s);
          (p.mesh.material as THREE.MeshStandardMaterial).opacity = 0.85 * (1 - t);
        }
      }
    }

    if (this.bellDomeMat && this.bellRingMat) {
      const isHover = this.hoveredProp === 'bell';
      if (this.turnBellReady) {
        const pulse = 0.75 + Math.sin(elapsedTime * 5.2) * 0.45;
        this.bellDomeMat.emissive.setHex(0x2e9d7b);
        this.bellDomeMat.emissiveIntensity = isHover ? 1.15 : pulse * 0.7;
        this.bellRingMat.opacity = 0.85;
        this.bellRingMat.emissiveIntensity = pulse * 1.3;
      } else {
        this.bellDomeMat.emissive.setHex(0x92400e);
        this.bellDomeMat.emissiveIntensity = isHover ? 0.75 : 0.22;
        this.bellRingMat.opacity = isHover ? 0.65 : 0.25;
        this.bellRingMat.emissiveIntensity = isHover ? 0.7 : 0.2;
      }
    }

    for (const beacon of this.seatBeacons) {
      if (beacon.seatIndex === this.activeSeat) {
        const mat = beacon.gemMesh.material as THREE.MeshStandardMaterial;
        mat.emissiveIntensity = 0.95 + Math.sin(elapsedTime * 3.2) * 0.35;
      }
    }

    if (this.highlightedSlotIds.size > 0) {
      const pulse = 0.65 + Math.sin(elapsedTime * 4.0) * 0.25;
      for (const id of this.highlightedSlotIds) {
        if (id === this.hoveredSlotId) continue;
        const visual = this.slotVisuals.get(id);
        if (visual) {
          const frameMat = visual.frameMesh.material as THREE.MeshStandardMaterial;
          frameMat.emissiveIntensity = pulse;
        }
      }
    }

    if (this.activeRingPulse && this.effectRingMesh) {
      this.activeRingPulse.elapsed += dt;
      const t = Math.min(1, this.activeRingPulse.elapsed / this.activeRingPulse.duration);
      const wave = Math.abs(Math.sin(t * Math.PI * this.activeRingPulse.flashCount));
      const envelope = (1 - t * 0.7) * wave;

      const effectMat = this.effectRingMesh.material as THREE.MeshStandardMaterial;
      effectMat.color.setHex(this.activeRingPulse.colorHex);
      effectMat.emissive.setHex(this.activeRingPulse.emissiveHex);
      effectMat.emissiveIntensity = 0.8 + envelope * 2.2;
      effectMat.opacity = Math.min(0.92, envelope * 0.95);
      const scale = 1 + envelope * 0.05;
      this.effectRingMesh.scale.set(scale, scale, 1);

      for (let i = 0; i < Math.min(2, this.tableRings.length); i++) {
        const ring = this.tableRings[i];
        ring.mat.emissive.setHex(this.activeRingPulse.emissiveHex);
        ring.mat.emissiveIntensity = ring.baseIntensity + envelope * 1.4;
      }

      if (t >= 1) {
        this.activeRingPulse = null;
        effectMat.opacity = 0;
        this.effectRingMesh.scale.set(1, 1, 1);
        for (const ring of this.tableRings) {
          ring.mat.color.setHex(ring.baseColor);
          ring.mat.emissive.setHex(ring.baseEmissive);
          ring.mat.emissiveIntensity = ring.baseIntensity;
        }
      }
    }
  }

  public dispose(): void {
    this.clearSlotVisuals();
    for (const geo of this.disposableGeometries) geo.dispose();
    for (const mat of this.disposableMaterials) mat.dispose();
  }
}
