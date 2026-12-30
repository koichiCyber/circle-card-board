import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { INVESTIGATORS, type SeatId } from '../types';
import { CHAIR_RADIUS } from './tableLayout';

interface PlayerRig {
  seatIndex: number;
  root: THREE.Group;
  headGroup: THREE.Group;
  bodyGroup: THREE.Group;
  visorMat: THREE.MeshStandardMaterial;
  accentMat: THREE.MeshStandardMaterial;
  chairTrimMat: THREE.MeshStandardMaterial;
  flinchTimer: number;
}

const SEAT_COLORS = [
  0xd97706, // Seat 0: Amber Gold
  0x0284c7, // Seat 1: Sky Blue
  0x7e22ce, // Seat 2: Violet
  0x059669, // Seat 3: Emerald
  0xe11d48, // Seat 4: Rose
  0x0d9488, // Seat 5: Teal
];

const FLOOR_Y = -1.35;
const WALL_HEIGHT = 5.4;
const ROOM_HALF_SIZE = 5.0;

export class RoomAndPlayersMesh {
  public readonly group = new THREE.Group();

  private readonly roomGroup = new THREE.Group();
  private readonly pedestalGroup = new THREE.Group();
  private readonly pendantGroup = new THREE.Group();
  private readonly playersGroup = new THREE.Group();

  private playerRigs: PlayerRig[] = [];
  private seatAngles = new Map<SeatId, number>();
  private lastSeatCount = -1;
  private activeSeat: SeatId = 0;
  private hoveredPlayerSeat: number | null = null;
  private eliminatedSeats = new Set<number>();
  private hideActivePlayerBody = true;
  private boardView = false;

  private playerTemplate: THREE.Group | null = null;
  private readonly castTemplates = new Map<string, THREE.Group>();
  private readonly castLoads = new Map<string, Promise<void>>();
  /** Which investigator model sits where: cast[seat - 1]. */
  private cast: string[] = [];
  private readonly disposableGeometries: THREE.BufferGeometry[] = [];
  private readonly disposableMaterials: THREE.Material[] = [];

  constructor() {
    this.group.add(this.roomGroup);
    this.group.add(this.pedestalGroup);
    this.group.add(this.pendantGroup);
    this.group.add(this.playersGroup);

    this.buildRoom();
    this.buildPendantLight();
    this.buildTableGlow();
    this.loadPlayerModel();
  }

  private loadPlayerModel(): void {
    const loader = new GLTFLoader();
    loader.load(
      '/models/player_parlor.glb',
      (gltf) => {
        this.playerTemplate = gltf.scene;
        this.rebuildPlayers(Math.max(1, this.lastSeatCount));
        this.refreshActiveSeatVisuals();
      },
      undefined,
      () => {
        // Fallback box-player rig remains active
      }
    );
  }

  /** Seat everyone under their own name. Players with a custom name get whoever is left. */
  public setCast(playerNames: string[]): void {
    const idOf = (name: string) => INVESTIGATORS.find((p) => p.name === name)?.id;
    const opponents = playerNames.slice(1).map(idOf);
    const spare = INVESTIGATORS.map((p) => p.id).filter((id) => !opponents.includes(id));
    const cast = opponents.map((id) => id ?? spare.shift()!);
    if (cast.join() === this.cast.join()) return;
    this.cast = cast;
    if (this.lastSeatCount > 0) {
      this.rebuildPlayers(this.lastSeatCount);
      this.refreshActiveSeatVisuals();
    }
  }

  /** Fetch only the people this table needs, then rebuild once when they are all in. */
  private loadCast(seatCount: number): void {
    const missing = this.cast
      .slice(0, Math.max(0, seatCount - 1))
      .filter((id) => !this.castLoads.has(id));
    if (missing.length === 0) return;

    const loader = new GLTFLoader();
    const loads = missing.map((id) => {
      const load = loader
        .loadAsync(`/models/${id}.glb`)
        .then((gltf) => {
          this.castTemplates.set(id, gltf.scene);
        })
        .catch(() => {
          // The masked player keeps the seat
        });
      this.castLoads.set(id, load);
      return load;
    });
    void Promise.all(loads).then(() => {
      this.rebuildPlayers(Math.max(1, this.lastSeatCount));
      this.refreshActiveSeatVisuals();
    });
  }

  /** One low warm light over the table, so faces and clothes do not vanish into the dark room. */
  private buildTableGlow(): void {
    const glow = new THREE.PointLight(0xffc98a, 1.5, 6, 0.35);
    glow.position.set(0, 0.75, 0);
    this.group.add(glow);
  }

  private trackGeo<T extends THREE.BufferGeometry>(geo: T): T {
    this.disposableGeometries.push(geo);
    return geo;
  }

  private trackMat<T extends THREE.Material>(mat: T): T {
    this.disposableMaterials.push(mat);
    return mat;
  }

  private buildRoom(): void {
    // 1. Dark gritty PSX floor
    const floorGeo = this.trackGeo(new THREE.PlaneGeometry(ROOM_HALF_SIZE * 2, ROOM_HALF_SIZE * 2));
    const floorMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x090b10,
        roughness: 0.9,
        metalness: 0.08,
      })
    );
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = FLOOR_Y;
    floor.receiveShadow = true;
    this.roomGroup.add(floor);

    // Compact area rug under table & chairs
    const rugGeo = this.trackGeo(new THREE.CylinderGeometry(4.5, 4.55, 0.03, 24));
    const rugMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x0e131d,
        roughness: 0.96,
        metalness: 0.02,
      })
    );
    const rug = new THREE.Mesh(rugGeo, rugMat);
    rug.position.y = FLOOR_Y + 0.015;
    rug.receiveShadow = true;
    this.roomGroup.add(rug);

    // 2. Four dark precinct walls
    const wallMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x0d111a,
        roughness: 0.92,
        metalness: 0.05,
      })
    );
    const wainscotMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x080b11,
        roughness: 0.78,
        metalness: 0.12,
      })
    );
    const trimMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x1e293b,
        roughness: 0.55,
        metalness: 0.3,
      })
    );

    const wallGeo = this.trackGeo(new THREE.PlaneGeometry(ROOM_HALF_SIZE * 2, WALL_HEIGHT));
    const wainscotGeo = this.trackGeo(new THREE.BoxGeometry(ROOM_HALF_SIZE * 2, 1.35, 0.15));
    const railGeo = this.trackGeo(new THREE.BoxGeometry(ROOM_HALF_SIZE * 2, 0.1, 0.2));
    const pilasterGeo = this.trackGeo(new THREE.BoxGeometry(0.28, WALL_HEIGHT, 0.2));

    const wallConfigs = [
      { x: 0, z: -ROOM_HALF_SIZE, rotY: 0 },
      { x: 0, z: ROOM_HALF_SIZE, rotY: Math.PI },
      { x: -ROOM_HALF_SIZE, z: 0, rotY: Math.PI / 2 },
      { x: ROOM_HALF_SIZE, z: 0, rotY: -Math.PI / 2 },
    ];

    const wallCenterY = FLOOR_Y + WALL_HEIGHT / 2;

    for (const cfg of wallConfigs) {
      const wallGroup = new THREE.Group();
      wallGroup.position.set(cfg.x, 0, cfg.z);
      wallGroup.rotation.y = cfg.rotY;

      const wall = new THREE.Mesh(wallGeo, wallMat);
      wall.position.y = wallCenterY;
      wall.receiveShadow = true;
      wallGroup.add(wall);

      const wainscot = new THREE.Mesh(wainscotGeo, wainscotMat);
      wainscot.position.set(0, FLOOR_Y + 0.68, 0.08);
      wainscot.receiveShadow = true;
      wallGroup.add(wainscot);

      const rail = new THREE.Mesh(railGeo, trimMat);
      rail.position.set(0, FLOOR_Y + 1.38, 0.1);
      wallGroup.add(rail);

      for (const offset of [-3.6, 3.6]) {
        const pilaster = new THREE.Mesh(pilasterGeo, wainscotMat);
        pilaster.position.set(offset, wallCenterY, 0.08);
        wallGroup.add(pilaster);
      }

      this.roomGroup.add(wallGroup);
    }

    // 3. Ceiling
    const ceilingGeo = this.trackGeo(new THREE.PlaneGeometry(ROOM_HALF_SIZE * 2, ROOM_HALF_SIZE * 2));
    const ceilingMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x06080d,
        roughness: 0.95,
        metalness: 0.05,
        side: THREE.FrontSide,
      })
    );
    const ceiling = new THREE.Mesh(ceilingGeo, ceilingMat);
    ceiling.rotation.x = Math.PI / 2;
    ceiling.position.y = FLOOR_Y + WALL_HEIGHT;
    this.roomGroup.add(ceiling);
  }

  private buildPendantLight(): void {
    const ceilingY = FLOOR_Y + WALL_HEIGHT;
    const shadeY = 3.25;

    const rodMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x1e293b,
        roughness: 0.4,
        metalness: 0.8,
      })
    );
    const shadeMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x0f172a,
        roughness: 0.45,
        metalness: 0.65,
        side: THREE.DoubleSide,
      })
    );
    const diffuserMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xfef3c7,
        emissive: 0xfde68a,
        emissiveIntensity: 1.5,
        roughness: 0.3,
      })
    );

    const rodHeight = ceilingY - shadeY;
    const rodGeo = this.trackGeo(new THREE.CylinderGeometry(0.03, 0.03, rodHeight, 8));
    const rod = new THREE.Mesh(rodGeo, rodMat);
    rod.position.y = shadeY + rodHeight / 2;
    this.pendantGroup.add(rod);

    const shadeGeo = this.trackGeo(new THREE.ConeGeometry(0.85, 0.35, 16, 1, true));
    const shade = new THREE.Mesh(shadeGeo, shadeMat);
    shade.position.y = shadeY;
    this.pendantGroup.add(shade);

    const diffuserGeo = this.trackGeo(new THREE.CircleGeometry(0.75, 16));
    const diffuser = new THREE.Mesh(diffuserGeo, diffuserMat);
    diffuser.rotation.x = Math.PI / 2;
    diffuser.position.y = shadeY - 0.15;
    this.pendantGroup.add(diffuser);

    // Glowing interrogation bulb + protective PSX wire cage
    const bulbGeo = this.trackGeo(new THREE.SphereGeometry(0.14, 10, 8));
    const bulb = new THREE.Mesh(bulbGeo, diffuserMat);
    bulb.position.y = shadeY - 0.24;
    this.pendantGroup.add(bulb);

    const cageRingGeo = this.trackGeo(new THREE.TorusGeometry(0.24, 0.014, 6, 12));
    const cageRing = new THREE.Mesh(cageRingGeo, rodMat);
    cageRing.rotation.x = Math.PI / 2;
    cageRing.position.y = shadeY - 0.36;
    this.pendantGroup.add(cageRing);

    const cageRibGeo = this.trackGeo(new THREE.CylinderGeometry(0.012, 0.012, 0.28, 6));
    for (let r = 0; r < 4; r++) {
      const ribAng = (r / 4) * Math.PI * 2;
      const rib = new THREE.Mesh(cageRibGeo, rodMat);
      rib.position.set(Math.cos(ribAng) * 0.22, shadeY - 0.24, Math.sin(ribAng) * 0.22);
      this.pendantGroup.add(rib);
    }
  }

  public syncSeats(seatAngles: Map<SeatId, number>, seatCount: number, activeSeat: SeatId): void {
    this.activeSeat = activeSeat;

    let needsRebuild = seatCount !== this.lastSeatCount || this.playerRigs.length !== seatCount;
    if (!needsRebuild) {
      for (const [seatId, angle] of seatAngles.entries()) {
        if (this.seatAngles.get(seatId) !== angle) {
          needsRebuild = true;
          break;
        }
      }
    }

    if (needsRebuild) {
      this.seatAngles = new Map(seatAngles);
      this.lastSeatCount = seatCount;
      this.rebuildPlayers(seatCount);
    }

    this.refreshActiveSeatVisuals();
  }

  public setPovMode(isPov: boolean): void {
    this.hideActivePlayerBody = isPov;
    this.refreshActiveSeatVisuals();
  }

  /** Close up on the Evidence Board, the players and chairs in front of it would cover the buttons. */
  public setBoardView(isBoardView: boolean): void {
    if (this.boardView === isBoardView) return;
    this.boardView = isBoardView;
    this.refreshActiveSeatVisuals();
  }

  public setTopViewMode(isTop: boolean): void {
    this.pendantGroup.visible = !isTop;
  }

  private rebuildPlayers(seatCount: number): void {
    while (this.playersGroup.children.length > 0) {
      const child = this.playersGroup.children[0];
      this.playersGroup.remove(child);
    }
    this.playerRigs = [];
    this.loadCast(seatCount);

    const chairRadius = CHAIR_RADIUS;

    const chairWoodMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x111520,
        roughness: 0.65,
        metalness: 0.2,
      })
    );
    const cushionMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x182030,
        roughness: 0.88,
        metalness: 0.05,
      })
    );
    const playerSkinMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x1e293b,
        roughness: 0.6,
        metalness: 0.2,
      })
    );

    const legGeo = this.trackGeo(new THREE.BoxGeometry(0.1, 1.05, 0.1));
    const seatGeo = this.trackGeo(new THREE.BoxGeometry(1.15, 0.14, 1.1));
    const backGeo = this.trackGeo(new THREE.BoxGeometry(1.15, 1.3, 0.14));
    const chairArmGeo = this.trackGeo(new THREE.BoxGeometry(0.1, 0.1, 0.98));
    const armPostGeo = this.trackGeo(new THREE.BoxGeometry(0.09, 0.45, 0.09));

    const torsoGeo = this.trackGeo(new THREE.BoxGeometry(0.84, 1.0, 0.52));
    const shoulderTrimGeo = this.trackGeo(new THREE.BoxGeometry(0.88, 0.13, 0.56));
    const lapelGeo = this.trackGeo(new THREE.BoxGeometry(0.14, 0.52, 0.05));
    const badgeGeo = this.trackGeo(new THREE.CylinderGeometry(0.08, 0.08, 0.03, 6));
    const headGeo = this.trackGeo(new THREE.BoxGeometry(0.54, 0.54, 0.54));
    const visorGeo = this.trackGeo(new THREE.BoxGeometry(0.42, 0.13, 0.05));
    const playerArmGeo = this.trackGeo(new THREE.BoxGeometry(0.18, 0.18, 0.72));

    const fedoraBrimGeo = this.trackGeo(new THREE.BoxGeometry(0.8, 0.05, 0.8));
    const fedoraCrownGeo = this.trackGeo(new THREE.BoxGeometry(0.5, 0.24, 0.5));
    const fedoraBandGeo = this.trackGeo(new THREE.BoxGeometry(0.52, 0.06, 0.52));

    const policeCapCrownGeo = this.trackGeo(new THREE.BoxGeometry(0.56, 0.2, 0.56));
    const policeCapVisorGeo = this.trackGeo(new THREE.BoxGeometry(0.5, 0.05, 0.24));
    const beanieGeo = this.trackGeo(new THREE.BoxGeometry(0.56, 0.2, 0.56));

    const goldBadgeMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xd97706,
        emissive: 0x92400e,
        emissiveIntensity: 0.35,
        roughness: 0.3,
        metalness: 0.8,
      })
    );
    const darkHatMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x0f172a,
        roughness: 0.75,
        metalness: 0.15,
      })
    );
    const policeHatMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x090e1a,
        roughness: 0.65,
        metalness: 0.2,
      })
    );

    for (let i = 0; i < seatCount; i++) {
      const angle = this.seatAngles.get(i) ?? (i / seatCount) * Math.PI * 2;
      const colorHex = SEAT_COLORS[i % SEAT_COLORS.length];

      const root = new THREE.Group();
      root.position.set(Math.cos(angle) * chairRadius, 0, Math.sin(angle) * chairRadius);
      root.lookAt(0, 0, 0);

      // --- Chair ---
      const chairGroup = new THREE.Group();
      const legOffsets = [
        [-0.46, -0.44],
        [0.46, -0.44],
        [-0.46, 0.44],
        [0.46, 0.44],
      ];
      for (const [lx, lz] of legOffsets) {
        const leg = new THREE.Mesh(legGeo, chairWoodMat);
        leg.position.set(lx, FLOOR_Y + 0.52, lz);
        leg.castShadow = true;
        chairGroup.add(leg);
      }

      const seatCushion = new THREE.Mesh(seatGeo, cushionMat);
      seatCushion.position.set(0, FLOOR_Y + 1.12, 0);
      seatCushion.castShadow = true;
      seatCushion.receiveShadow = true;
      chairGroup.add(seatCushion);

      const backrest = new THREE.Mesh(backGeo, cushionMat);
      backrest.position.set(0, FLOOR_Y + 1.82, -0.48);
      backrest.castShadow = true;
      chairGroup.add(backrest);

      const chairTrimMat = this.trackMat(
        new THREE.MeshStandardMaterial({
          color: colorHex,
          emissive: colorHex,
          emissiveIntensity: 0.15,
          roughness: 0.45,
          metalness: 0.45,
        })
      );
      const backTrim = new THREE.Mesh(
        this.trackGeo(new THREE.BoxGeometry(0.96, 0.08, 0.16)),
        chairTrimMat
      );
      backTrim.position.set(0, FLOOR_Y + 2.38, -0.48);
      chairGroup.add(backTrim);

      for (const side of [-0.52, 0.52]) {
        const armrest = new THREE.Mesh(chairArmGeo, chairWoodMat);
        armrest.position.set(side, FLOOR_Y + 1.56, -0.02);
        chairGroup.add(armrest);

        const post = new THREE.Mesh(armPostGeo, chairWoodMat);
        post.position.set(side, FLOOR_Y + 1.32, 0.36);
        chairGroup.add(post);
      }

      root.add(chairGroup);

      // --- Stylized Box Player (or Blender player_parlor.glb) ---
      let bodyGroup: THREE.Group;
      let headGroup: THREE.Group;
      let visorMat: THREE.MeshStandardMaterial;
      let accentMat: THREE.MeshStandardMaterial;

      const investigator = i > 0 ? this.castTemplates.get(this.cast[i - 1]) : undefined;
      const template = investigator ?? this.playerTemplate;

      if (template) {
        const clone = template.clone(true);
        clone.position.set(0, FLOOR_Y + 0.94, 0.02);

        let foundBody: THREE.Group | null = null;
        let foundHead: THREE.Group | null = null;
        let foundVisorMat: THREE.MeshStandardMaterial | null = null;
        let foundAccentMat: THREE.MeshStandardMaterial | null = null;

        clone.traverse((obj) => {
          if (obj.name === 'BodyGroup') foundBody = obj as THREE.Group;
          if (obj.name === 'HeadGroup') foundHead = obj as THREE.Group;
          const mesh = obj as THREE.Mesh;
          if (mesh.isMesh) {
            // Jewels, eyes and trims are too small for a shadow anyone would see
            mesh.castShadow = !/Eye|Shiny|Metal/.test(mesh.name);
            mesh.receiveShadow = true;
            mesh.userData.playerSeat = i;
            if (Array.isArray(mesh.material)) {
              mesh.material = mesh.material.map((m) => m.clone());
            } else if (mesh.material) {
              const clonedMat = (mesh.material as THREE.MeshStandardMaterial).clone();
              mesh.material = clonedMat;
              if (clonedMat.name === 'SeatAccent') {
                clonedMat.color.setHex(colorHex);
                clonedMat.emissive.setHex(colorHex);
                clonedMat.emissiveIntensity = 0.15;
                foundAccentMat = clonedMat;
              } else if (clonedMat.name === 'SuspectCloth') {
                // Clothes glow softly in their own colour on this player's turn
                clonedMat.emissive.copy(clonedMat.color);
                foundAccentMat = clonedMat;
              } else if (clonedMat.name === 'MaskAccent') {
                clonedMat.color.setHex(colorHex);
                clonedMat.emissive.setHex(colorHex);
                clonedMat.emissiveIntensity = 0.7;
                foundVisorMat = clonedMat;
              }
            }
          }
        });

        bodyGroup = foundBody ?? clone;
        headGroup = foundHead ?? new THREE.Group();
        accentMat =
          foundAccentMat ??
          this.trackMat(
            new THREE.MeshStandardMaterial({ color: colorHex, emissive: colorHex })
          );
        visorMat =
          foundVisorMat ??
          this.trackMat(
            new THREE.MeshStandardMaterial({ color: colorHex, emissive: colorHex })
          );
        root.add(clone);
      } else {
        bodyGroup = new THREE.Group();
        accentMat = this.trackMat(
          new THREE.MeshStandardMaterial({
            color: colorHex,
            emissive: colorHex,
            emissiveIntensity: 0.15,
            roughness: 0.5,
            metalness: 0.2,
          })
        );

        const torso = new THREE.Mesh(torsoGeo, accentMat);
        torso.position.set(0, FLOOR_Y + 1.5, -0.03);
        torso.castShadow = true;
        bodyGroup.add(torso);

        const shoulderTrim = new THREE.Mesh(shoulderTrimGeo, playerSkinMat);
        shoulderTrim.position.set(0, FLOOR_Y + 1.95, -0.03);
        bodyGroup.add(shoulderTrim);

        for (const side of [-0.14, 0.14]) {
          const lapel = new THREE.Mesh(lapelGeo, playerSkinMat);
          lapel.position.set(side, FLOOR_Y + 1.62, 0.24);
          lapel.rotation.z = side > 0 ? -0.18 : 0.18;
          bodyGroup.add(lapel);
        }
        if (i % 3 !== 2) {
          const badge = new THREE.Mesh(badgeGeo, goldBadgeMat);
          badge.rotation.x = Math.PI / 2;
          badge.position.set(-0.22, FLOOR_Y + 1.72, 0.26);
          bodyGroup.add(badge);
        }

        for (const side of [-0.52, 0.52]) {
          const arm = new THREE.Mesh(playerArmGeo, accentMat);
          arm.position.set(side, FLOOR_Y + 1.62, 0.34);
          arm.rotation.x = 0.28;
          arm.castShadow = true;
          bodyGroup.add(arm);

          const forearm = new THREE.Mesh(
            this.trackGeo(new THREE.BoxGeometry(0.15, 0.15, 0.44)),
            playerSkinMat
          );
          forearm.position.set(side * 0.88, FLOOR_Y + 1.52, 0.68);
          forearm.rotation.y = side > 0 ? -0.18 : 0.18;
          forearm.castShadow = true;
          bodyGroup.add(forearm);
        }

        const collar = new THREE.Mesh(
          this.trackGeo(new THREE.BoxGeometry(0.56, 0.14, 0.42)),
          playerSkinMat
        );
        collar.position.set(0, FLOOR_Y + 2.04, -0.02);
        bodyGroup.add(collar);

        root.add(bodyGroup);

        headGroup = new THREE.Group();
        headGroup.position.set(0, FLOOR_Y + 2.35, 0.01);

        const headMesh = new THREE.Mesh(headGeo, playerSkinMat);
        headMesh.castShadow = true;
        headGroup.add(headMesh);

        visorMat = this.trackMat(
          new THREE.MeshStandardMaterial({
            color: colorHex,
            emissive: colorHex,
            emissiveIntensity: 0.7,
            roughness: 0.25,
            metalness: 0.35,
          })
        );
        const visor = new THREE.Mesh(visorGeo, visorMat);
        visor.position.set(0, 0.04, 0.27);
        headGroup.add(visor);

        const role = i % 3;
        if (role === 0) {
          const brim = new THREE.Mesh(fedoraBrimGeo, darkHatMat);
          brim.position.set(0, 0.28, 0.02);
          headGroup.add(brim);

          const band = new THREE.Mesh(fedoraBandGeo, accentMat);
          band.position.set(0, 0.32, 0);
          headGroup.add(band);

          const crown = new THREE.Mesh(fedoraCrownGeo, darkHatMat);
          crown.position.set(0, 0.42, 0);
          headGroup.add(crown);
        } else if (role === 1) {
          const capCrown = new THREE.Mesh(policeCapCrownGeo, policeHatMat);
          capCrown.position.set(0, 0.34, 0);
          headGroup.add(capCrown);

          const capVisor = new THREE.Mesh(policeCapVisorGeo, darkHatMat);
          capVisor.position.set(0, 0.26, 0.3);
          capVisor.rotation.x = 0.12;
          headGroup.add(capVisor);

          const capBadge = new THREE.Mesh(badgeGeo, goldBadgeMat);
          capBadge.rotation.x = Math.PI / 2;
          capBadge.position.set(0, 0.35, 0.29);
          headGroup.add(capBadge);
        } else {
          const beanie = new THREE.Mesh(beanieGeo, darkHatMat);
          beanie.position.set(0, 0.32, 0);
          headGroup.add(beanie);
        }

        root.add(headGroup);

        const tagSeat = (obj: THREE.Object3D) => {
          obj.userData.playerSeat = i;
        };
        bodyGroup.traverse(tagSeat);
        headGroup.traverse(tagSeat);
      }

      this.playersGroup.add(root);
      this.playerRigs.push({
        seatIndex: i,
        root,
        headGroup,
        bodyGroup,
        visorMat,
        accentMat,
        chairTrimMat,
        flinchTimer: 0,
      });
    }
  }

  public setHoveredPlayer(seatIndex: number | null): void {
    if (this.hoveredPlayerSeat === seatIndex) return;
    this.hoveredPlayerSeat = seatIndex;
    this.refreshActiveSeatVisuals();
  }

  public getInteractivePlayerMeshes(): THREE.Object3D[] {
    const meshes: THREE.Object3D[] = [];
    for (const rig of this.playerRigs) {
      if (rig.seatIndex === 0) continue; // Only opponents (seats 1..N-1) are clickable
      meshes.push(rig.bodyGroup, rig.headGroup);
    }
    return meshes;
  }

  public setEliminatedSeats(seats: number[]): void {
    this.eliminatedSeats = new Set(seats);
    this.refreshActiveSeatVisuals();
  }

  public getPlayerTargetPos(seatIndex: number): THREE.Vector3 | null {
    const rig = this.playerRigs.find((r) => r.seatIndex === seatIndex);
    if (!rig) return null;
    const pos = new THREE.Vector3();
    rig.headGroup.getWorldPosition(pos);
    pos.y -= 0.25; // aim at upper chest/head
    return pos;
  }

  public triggerGunshotReaction(
    targetSeat: number,
    shooterSeat: number,
    hitAccomplice: boolean,
    misfireEliminated: boolean
  ): void {
    for (const rig of this.playerRigs) {
      if (rig.seatIndex === targetSeat) {
        if (hitAccomplice) {
          this.eliminatedSeats.add(targetSeat);
        } else {
          rig.flinchTimer = 0.6;
        }
      }
      if (misfireEliminated && rig.seatIndex === shooterSeat) {
        this.eliminatedSeats.add(shooterSeat);
      }
    }
    this.refreshActiveSeatVisuals();
  }

  private refreshActiveSeatVisuals(): void {
    for (const rig of this.playerRigs) {
      const isActive = rig.seatIndex === this.activeSeat;
      const isHovered = rig.seatIndex === this.hoveredPlayerSeat;
      const isEliminated = this.eliminatedSeats.has(rig.seatIndex);

      // Always hide Seat 0's own head & body so it never blocks the camera
      const hidden = rig.seatIndex === 0 && this.hideActivePlayerBody;
      rig.root.visible = !this.boardView;
      rig.headGroup.visible = !hidden;
      rig.bodyGroup.visible = !hidden;

      if (isEliminated) {
        rig.visorMat.emissiveIntensity = 0.05;
        rig.accentMat.emissiveIntensity = 0.02;
        rig.chairTrimMat.emissiveIntensity = 0.05;
      } else {
        rig.visorMat.emissiveIntensity = isHovered ? 1.85 : isActive ? 1.4 : 0.45;
        rig.accentMat.emissiveIntensity = isHovered ? 0.65 : isActive ? 0.3 : 0.1;
        rig.chairTrimMat.emissiveIntensity = isHovered ? 1.25 : isActive ? 0.85 : 0.12;
      }
    }
  }

  public update(dt: number, elapsedTime: number): void {
    for (const rig of this.playerRigs) {
      const isEliminated = this.eliminatedSeats.has(rig.seatIndex);
      if (isEliminated) {
        // Slumped forward pose
        rig.headGroup.rotation.x += (0.58 - rig.headGroup.rotation.x) * Math.min(1, dt * 8);
        rig.bodyGroup.rotation.x += (0.38 - rig.bodyGroup.rotation.x) * Math.min(1, dt * 8);
        rig.visorMat.emissiveIntensity = 0.05;
        continue;
      }

      if (rig.flinchTimer > 0) {
        rig.flinchTimer = Math.max(0, rig.flinchTimer - dt);
        const f = Math.sin((rig.flinchTimer / 0.6) * Math.PI);
        rig.headGroup.rotation.x = -0.35 * f;
        rig.bodyGroup.rotation.x = -0.22 * f;
      } else {
        rig.headGroup.rotation.x += (0 - rig.headGroup.rotation.x) * Math.min(1, dt * 10);
        rig.bodyGroup.rotation.x += (0 - rig.bodyGroup.rotation.x) * Math.min(1, dt * 10);
      }

      if (rig.seatIndex === this.hoveredPlayerSeat) {
        rig.visorMat.emissiveIntensity = 1.85;
      } else if (rig.seatIndex === this.activeSeat) {
        rig.visorMat.emissiveIntensity = 1.15 + Math.sin(elapsedTime * 3.2) * 0.35;
      }
    }
  }

  public dispose(): void {
    for (const geo of this.disposableGeometries) geo.dispose();
    for (const mat of this.disposableMaterials) mat.dispose();
  }
}
