import {
  MANOR_CARD_BY_KEY,
  MANOR_ROLES,
  type BoardStateSnapshot,
  type CameraPreset,
  type CardCategory,
  type GameMode,
  type GamePhase,
  type LangMode,
  type ManorCardDef,
} from '../types';

export interface HudCallbacks {
  onCreateRoom: (hostName: string) => void;
  onJoinRoom: (code: string, name: string) => void;
  onAddPlayer: (name: string) => void;
  onRemovePlayer: (seatIndex: number) => void;
  onUpdateSettings: (opts: {
    mode?: GameMode;
    rolesOn?: boolean;
    maxRounds?: number;
  }) => void;
  onStartGame: () => void;
  onBackToLobby: () => void;
  onLeave: () => void;
  onSetLang: (lang: LangMode) => void;
  onCycleNote: (cardKey: string) => void;
  onToggleNotebook?: () => void;
  onTogglePov?: () => void;
  onSuggest: (s: string, w: string, l: string) => void;
  onAccuse: (s: string, w: string, l: string) => void;
  onDisprove: (cardKey: string) => void;
  onWithhold: () => void;
  onUsePower: (targetSeat?: number, cat?: CardCategory) => void;
  onFlip: () => void;
  onEndTurn: () => void;
  onReset: () => void;
  onSeatCountChange: (seatCount: number) => void;
  onModeChange: (mode: GameMode) => void;
  onCameraPreset: (preset: CameraPreset) => void;
  onModalChange?: (isOpen: boolean) => void;
  isMuted?: () => boolean;
  onToggleMute?: () => boolean;
  onCancelGunAim?: () => void;
}

const SEAT_AVATAR_COLORS = [
  '#e3b94e',
  '#58d6a0',
  '#60a5fa',
  '#f472b6',
  '#a78bfa',
  '#fb7185',
];

export class HudOverlay {
  private readonly root: HTMLDivElement;
  private readonly callbacks: HudCallbacks;

  // Top Bar
  private readonly statusPillEl: HTMLSpanElement;
  private readonly gunAmmoPillEl: HTMLSpanElement;
  private readonly settingsBtn: HTMLButtonElement;

  // Menu View
  private readonly menuViewEl: HTMLDivElement;
  private readonly menuNameInput: HTMLInputElement;
  private readonly menuCodeInput: HTMLInputElement;

  // Lobby View
  private readonly lobbyViewEl: HTMLDivElement;
  private readonly lobbyCodeEl: HTMLDivElement;
  private readonly lobbyPlayersHeaderEl: HTMLHeadingElement;
  private readonly lobbyStripEl: HTMLDivElement;
  private readonly lobbyAddInput: HTMLInputElement;
  private readonly lobbyAddBtn: HTMLButtonElement;
  private readonly lobbyModeTeamRadio: HTMLInputElement;
  private readonly lobbyModeFfaRadio: HTMLInputElement;
  private readonly lobbyRolesCheckbox: HTMLInputElement;
  private readonly lobbyRoundsInput: HTMLInputElement;

  // Play View (Minimal HUD for 3D Board Command Tray + 3D Q-Notebook)
  private readonly playViewEl: HTMLDivElement;
  private readonly pstripEl: HTMLDivElement;
  private readonly turnlineEl: HTMLDivElement;
  private readonly lastevEl: HTMLDivElement;
  private readonly chainEl: HTMLDivElement;

  private readonly disproveFloatEl: HTMLDivElement;
  private readonly disproveTitleEl: HTMLDivElement;
  private readonly disproveActionsEl: HTMLDivElement;
  private readonly winFloatEl: HTMLDivElement;
  private readonly winTextEl: HTMLDivElement;

  // Single small Extra Suggest pill (only for Innocent role when unused)
  private readonly extraSuggestBtn: HTMLButtonElement;

  // Modal & Toast
  private readonly modalEl: HTMLDivElement;
  private readonly toastEl: HTMLDivElement;

  private lastPhase: GamePhase | null = null;
  private lastClueSeen: string | null = null;
  private latestSnapshot: BoardStateSnapshot | null = null;
  private openModalKind: 'rules' | 'role' | 'settings' | 'power-cat' | null = null;
  private powerPromptTargetSeat: number | null = null;

  constructor(container: HTMLElement, callbacks: HudCallbacks) {
    this.callbacks = callbacks;

    this.root = document.createElement('div');
    this.root.className = 'hud-root is-modal-phase';

    // 1. Top Bar (.top2)
    const topBar = document.createElement('header');
    topBar.className = 'top2';

    const topLeft = document.createElement('div');
    topLeft.className = 'r2';

    const titleEl = document.createElement('h1');
    titleEl.className = 'hud-brand-title';
    titleEl.textContent = 'Manor Mystery';

    this.statusPillEl = document.createElement('span');
    this.statusPillEl.className = 'pill is-hidden';
    this.statusPillEl.textContent = 'Room ----';

    this.gunAmmoPillEl = document.createElement('span');
    this.gunAmmoPillEl.className = 'pill hud-gun-pill is-hidden';
    this.gunAmmoPillEl.textContent = '🔫 3/3';
    this.gunAmmoPillEl.dataset.testid = 'gun-ammo-pill';

    topLeft.append(titleEl, this.statusPillEl, this.gunAmmoPillEl);

    const topRight = document.createElement('div');
    topRight.className = 'r2';

    this.settingsBtn = document.createElement('button');
    this.settingsBtn.type = 'button';
    this.settingsBtn.className = 'pill hud-settings-btn';
    this.settingsBtn.textContent = '⚙ Settings';
    this.settingsBtn.dataset.action = 'settings';
    this.settingsBtn.addEventListener('click', () => this.showSettingsModal());

    topRight.append(this.settingsBtn);
    topBar.append(topLeft, topRight);

    // 2. Menu View
    this.menuViewEl = document.createElement('div');
    this.menuViewEl.className = 'home';

    const menuPanel = document.createElement('div');
    menuPanel.className = 'panel';

    const menuHeading = document.createElement('h3');
    menuHeading.textContent = 'Join the Game';

    const nameLab = document.createElement('div');
    nameLab.className = 'lab';
    nameLab.textContent = 'YOUR NAME';

    this.menuNameInput = document.createElement('input');
    this.menuNameInput.type = 'text';
    this.menuNameInput.placeholder = 'Detective Name';
    this.menuNameInput.value = 'Detective 1';
    this.menuNameInput.dataset.field = 'player-name';

    const createBtn = document.createElement('button');
    createBtn.type = 'button';
    createBtn.className = 'btn hud-full-btn';
    createBtn.dataset.action = 'create-room';
    createBtn.textContent = 'Create New Room';
    createBtn.addEventListener('click', () => {
      this.callbacks.onCreateRoom(this.menuNameInput.value.trim() || 'Detective 1');
    });

    const orLab = document.createElement('div');
    orLab.className = 'lab';
    orLab.style.marginTop = '14px';
    orLab.textContent = 'OR ENTER A ROOM CODE';

    const joinRow = document.createElement('div');
    joinRow.className = 'row';

    this.menuCodeInput = document.createElement('input');
    this.menuCodeInput.type = 'text';
    this.menuCodeInput.placeholder = 'ABCD';
    this.menuCodeInput.maxLength = 6;
    this.menuCodeInput.style.flex = '1';
    this.menuCodeInput.dataset.field = 'room-code';

    const joinBtn = document.createElement('button');
    joinBtn.type = 'button';
    joinBtn.className = 'btn sec';
    joinBtn.textContent = 'Join';
    joinBtn.dataset.action = 'join-room';
    joinBtn.addEventListener('click', () => {
      this.callbacks.onJoinRoom(
        this.menuCodeInput.value.trim().toUpperCase() || 'MANR',
        this.menuNameInput.value.trim() || 'Guest',
      );
    });

    joinRow.append(this.menuCodeInput, joinBtn);
    menuPanel.append(menuHeading, nameLab, this.menuNameInput, createBtn, orLab, joinRow);
    this.menuViewEl.appendChild(menuPanel);

    // 3. Lobby View
    this.lobbyViewEl = document.createElement('div');
    this.lobbyViewEl.className = 'wrap is-hidden';

    const codePanel = document.createElement('div');
    codePanel.className = 'panel hud-center-text';
    const codeLabel = document.createElement('div');
    codeLabel.className = 'lab';
    codeLabel.textContent = 'ROOM CODE';
    this.lobbyCodeEl = document.createElement('div');
    this.lobbyCodeEl.className = 'big';
    this.lobbyCodeEl.textContent = 'ABCD';
    codePanel.append(codeLabel, this.lobbyCodeEl);

    const playersPanel = document.createElement('div');
    playersPanel.className = 'panel';
    this.lobbyPlayersHeaderEl = document.createElement('h3');
    this.lobbyPlayersHeaderEl.textContent = 'Players (4/6)';
    this.lobbyStripEl = document.createElement('div');
    this.lobbyStripEl.className = 'strip';

    const addPlayerRow = document.createElement('div');
    addPlayerRow.className = 'row';
    this.lobbyAddInput = document.createElement('input');
    this.lobbyAddInput.type = 'text';
    this.lobbyAddInput.placeholder = 'New AI / player name...';
    this.lobbyAddInput.style.flex = '1';
    this.lobbyAddBtn = document.createElement('button');
    this.lobbyAddBtn.type = 'button';
    this.lobbyAddBtn.className = 'btn sec';
    this.lobbyAddBtn.textContent = 'Add Player';
    this.lobbyAddBtn.dataset.action = 'add-player';
    this.lobbyAddBtn.addEventListener('click', () => {
      const name = this.lobbyAddInput.value.trim();
      this.callbacks.onAddPlayer(name || `Detective ${Date.now() % 100}`);
      this.lobbyAddInput.value = '';
    });
    addPlayerRow.append(this.lobbyAddInput, this.lobbyAddBtn);
    playersPanel.append(this.lobbyPlayersHeaderEl, this.lobbyStripEl, addPlayerRow);

    const settingsPanel = document.createElement('div');
    settingsPanel.className = 'panel';
    const settingsHeading = document.createElement('h3');
    settingsHeading.textContent = 'Case Settings';

    const modeRow = document.createElement('div');
    modeRow.className = 'hud-setting-row';
    const teamLabel = document.createElement('label');
    teamLabel.className = 'hud-radio-label';
    this.lobbyModeTeamRadio = document.createElement('input');
    this.lobbyModeTeamRadio.type = 'radio';
    this.lobbyModeTeamRadio.name = 'manor-mode';
    this.lobbyModeTeamRadio.value = 'team';
    this.lobbyModeTeamRadio.addEventListener('change', () => {
      if (this.lobbyModeTeamRadio.checked) this.callbacks.onUpdateSettings({ mode: 'team' });
    });
    teamLabel.append(this.lobbyModeTeamRadio, ' Team mode: Good vs Accomplice');

    const ffaLabel = document.createElement('label');
    ffaLabel.className = 'hud-radio-label';
    this.lobbyModeFfaRadio = document.createElement('input');
    this.lobbyModeFfaRadio.type = 'radio';
    this.lobbyModeFfaRadio.name = 'manor-mode';
    this.lobbyModeFfaRadio.value = 'ffa';
    this.lobbyModeFfaRadio.addEventListener('change', () => {
      if (this.lobbyModeFfaRadio.checked) this.callbacks.onUpdateSettings({ mode: 'ffa' });
    });
    ffaLabel.append(this.lobbyModeFfaRadio, ' Free-for-all');
    modeRow.append(teamLabel, ffaLabel);

    const rolesRow = document.createElement('div');
    rolesRow.className = 'hud-setting-row';
    const rolesLabel = document.createElement('label');
    rolesLabel.className = 'hud-radio-label';
    this.lobbyRolesCheckbox = document.createElement('input');
    this.lobbyRolesCheckbox.type = 'checkbox';
    this.lobbyRolesCheckbox.addEventListener('change', () => {
      this.callbacks.onUpdateSettings({ rolesOn: this.lobbyRolesCheckbox.checked });
    });
    rolesLabel.append(this.lobbyRolesCheckbox, ' Use role cards (3+ players)');
    rolesRow.append(rolesLabel);

    const roundsRow = document.createElement('div');
    roundsRow.className = 'row';
    const roundsLabel = document.createElement('span');
    roundsLabel.className = 'lab';
    roundsLabel.textContent = 'ROUND LIMIT';
    this.lobbyRoundsInput = document.createElement('input');
    this.lobbyRoundsInput.type = 'number';
    this.lobbyRoundsInput.min = '4';
    this.lobbyRoundsInput.max = '20';
    this.lobbyRoundsInput.value = '8';
    this.lobbyRoundsInput.style.width = '84px';
    this.lobbyRoundsInput.addEventListener('change', () => {
      const val = Math.max(4, Math.min(20, Number(this.lobbyRoundsInput.value) || 8));
      this.callbacks.onUpdateSettings({ maxRounds: val });
    });
    roundsRow.append(roundsLabel, this.lobbyRoundsInput);

    const startBtn = document.createElement('button');
    startBtn.type = 'button';
    startBtn.className = 'btn hud-full-btn';
    startBtn.dataset.action = 'start-game';
    startBtn.textContent = 'Start Game';
    startBtn.addEventListener('click', () => this.callbacks.onStartGame());

    settingsPanel.append(settingsHeading, modeRow, rolesRow, roundsRow, startBtn);
    this.lobbyViewEl.append(codePanel, playersPanel, settingsPanel);

    // 4. Play View (Minimal HUD; 3D table is Command Tray, Q opens 3D Notebook)
    this.playViewEl = document.createElement('div');
    this.playViewEl.className = 'hud-play-stage is-hidden';

    const topHudGroup = document.createElement('div');
    topHudGroup.className = 'hud-play-top';

    this.pstripEl = document.createElement('div');
    this.pstripEl.className = 'pstrip';

    this.turnlineEl = document.createElement('div');
    this.turnlineEl.className = 'turnline';

    this.lastevEl = document.createElement('div');
    this.lastevEl.className = 'lastev';

    this.chainEl = document.createElement('div');
    this.chainEl.className = 'chain is-hidden';

    topHudGroup.append(this.pstripEl, this.turnlineEl, this.lastevEl, this.chainEl);

    // Centered Disprove / Win floats
    const centerFloats = document.createElement('div');
    centerFloats.className = 'hud-center-floats';

    this.disproveFloatEl = document.createElement('div');
    this.disproveFloatEl.className = 'panel hud-disprove-float is-hidden';
    this.disproveTitleEl = document.createElement('h3');
    this.disproveActionsEl = document.createElement('div');
    this.disproveActionsEl.className = 'row';
    this.disproveFloatEl.append(this.disproveTitleEl, this.disproveActionsEl);

    this.winFloatEl = document.createElement('div');
    this.winFloatEl.className = 'win hud-win-float is-hidden';
    this.winTextEl = document.createElement('div');
    const winBtns = document.createElement('div');
    winBtns.className = 'row';
    const newCaseBtn = document.createElement('button');
    newCaseBtn.type = 'button';
    newCaseBtn.className = 'btn sec';
    newCaseBtn.textContent = 'New Case';
    newCaseBtn.dataset.action = 'new-case';
    newCaseBtn.addEventListener('click', () => this.callbacks.onReset());
    const toLobbyBtn = document.createElement('button');
    toLobbyBtn.type = 'button';
    toLobbyBtn.className = 'btn sec';
    toLobbyBtn.textContent = 'Lobby';
    toLobbyBtn.addEventListener('click', () => this.callbacks.onBackToLobby());
    winBtns.append(newCaseBtn, toLobbyBtn);
    this.winFloatEl.append(this.winTextEl, winBtns);

    centerFloats.append(this.disproveFloatEl, this.winFloatEl);

    // Single compact pill for Innocent Extra Suggest (hidden unless Innocent & unused)
    this.extraSuggestBtn = document.createElement('button');
    this.extraSuggestBtn.type = 'button';
    this.extraSuggestBtn.className = 'pill hud-action-pill hud-extra-suggest-pill is-hidden';
    this.extraSuggestBtn.textContent = '+1 Suggest';
    this.extraSuggestBtn.dataset.action = 'use-power';
    this.extraSuggestBtn.addEventListener('click', () => {
      this.callbacks.onUsePower();
    });

    this.playViewEl.append(topHudGroup, centerFloats, this.extraSuggestBtn);

    // 5. Modal & Toast
    this.modalEl = document.createElement('div');
    this.modalEl.id = 'modal';

    this.toastEl = document.createElement('div');
    this.toastEl.id = 'toast';

    this.root.append(
      topBar,
      this.menuViewEl,
      this.lobbyViewEl,
      this.playViewEl,
      this.modalEl,
      this.toastEl,
    );
    container.appendChild(this.root);
  }

  public update(snapshot: BoardStateSnapshot): void {
    this.latestSnapshot = snapshot;

    const isModalPhase = snapshot.phase !== 'play';
    this.root.classList.toggle('is-modal-phase', isModalPhase);
    this.root.classList.toggle('is-board-pov', snapshot.phase === 'play' && snapshot.povMode === 'board');
    this.root.classList.toggle('is-notebook-open', snapshot.phase === 'play' && Boolean(snapshot.notebookOpen));
    this.menuViewEl.classList.toggle('is-hidden', snapshot.phase !== 'menu');
    this.lobbyViewEl.classList.toggle('is-hidden', snapshot.phase !== 'lobby');
    this.playViewEl.classList.toggle('is-hidden', snapshot.phase !== 'play');

    this.statusPillEl.classList.toggle('is-hidden', snapshot.phase === 'menu');
    this.gunAmmoPillEl.classList.toggle('is-hidden', snapshot.phase !== 'play');
    if (snapshot.phase === 'lobby') {
      this.statusPillEl.textContent = `Room ${snapshot.roomCode || '----'}`;
    } else if (snapshot.phase === 'play') {
      const modeLabel = snapshot.mode === 'team' ? 'Team' : 'Solo';
      this.statusPillEl.textContent = `Room ${snapshot.roomCode || '----'} · R${snapshot.round}/${snapshot.maxRounds} · ${modeLabel}`;
      this.gunAmmoPillEl.textContent = `🔫 ${snapshot.gunBulletsLeft}/3`;
      this.gunAmmoPillEl.classList.toggle('is-empty', snapshot.gunBulletsLeft <= 0);
    }

    if (snapshot.phase === 'lobby') {
      this.renderLobby(snapshot);
    } else if (snapshot.phase === 'play') {
      this.renderPlay(snapshot);
    }

    if (this.lastPhase !== 'play' && snapshot.phase === 'play' && snapshot.rolesOn) {
      this.showRoleModal();
    }
    this.lastPhase = snapshot.phase;

    if (this.openModalKind === 'role') {
      this.showRoleModal();
    } else if (this.openModalKind === 'rules') {
      this.showRulesModal();
    } else if (this.openModalKind === 'settings') {
      this.showSettingsModal();
    }
  }

  public openRoleModal(): void {
    this.showRoleModal();
  }

  public promptPowerCategory(targetSeat: number): void {
    const snap = this.latestSnapshot;
    const targetName = snap?.playerNames[targetSeat] ?? `P${targetSeat + 1}`;
    this.powerPromptTargetSeat = targetSeat;
    this.openModalKind = 'power-cat';
    this.callbacks.onModalChange?.(true);
    this.modalEl.innerHTML = '';

    const back = document.createElement('div');
    back.className = 'back';
    const box = document.createElement('div');
    box.className = 'box';

    const h3 = document.createElement('h3');
    h3.textContent = `Use Role Power on ${targetName}`;

    const p = document.createElement('p');
    p.textContent = 'Choose a card category:';

    const row = document.createElement('div');
    row.className = 'row';
    for (const c of [
      { id: 'suspect' as CardCategory, label: 'Suspect' },
      { id: 'weapon' as CardCategory, label: 'Weapon' },
      { id: 'location' as CardCategory, label: 'Location' },
    ]) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn';
      btn.textContent = c.label;
      btn.dataset.powerCat = c.id;
      btn.addEventListener('click', () => {
        const seat = this.powerPromptTargetSeat ?? targetSeat;
        this.closeModal();
        this.callbacks.onUsePower(seat, c.id);
      });
      row.appendChild(btn);
    }

    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'btn sec';
    cancelBtn.textContent = 'Cancel';
    cancelBtn.style.marginTop = '12px';
    cancelBtn.addEventListener('click', () => this.closeModal());

    box.append(h3, p, row, cancelBtn);
    back.appendChild(box);
    back.addEventListener('click', (e) => {
      if (e.target === back) this.closeModal();
    });
    this.modalEl.appendChild(back);
  }

  public setActiveCameraPreset(_preset: CameraPreset): void {
    // Strictly Seat 0 POV.
  }

  public destroy(): void {
    this.root.remove();
  }

  private renderLobby(snapshot: BoardStateSnapshot): void {
    this.lobbyCodeEl.textContent = snapshot.roomCode || '----';
    this.lobbyPlayersHeaderEl.textContent = `Players (${snapshot.seatCount}/6)`;

    this.lobbyStripEl.innerHTML = '';
    for (let i = 0; i < snapshot.seatCount; i++) {
      const card = document.createElement('div');
      card.className = 'pl';

      const nameDiv = document.createElement('div');
      nameDiv.className = 'n';
      const dot = document.createElement('span');
      dot.className = 'dot';
      const label =
        i === snapshot.localSeat
          ? `${snapshot.playerNames[i] ?? 'You'} (You)`
          : (snapshot.playerNames[i] ?? `Detective ${i + 1}`);
      nameDiv.append(dot, document.createTextNode(label));

      const subDiv = document.createElement('div');
      subDiv.className = 's';
      subDiv.textContent = i === snapshot.hostSeat ? '★ Host (Human)' : 'AI Detective';

      card.append(nameDiv, subDiv);

      if (snapshot.seatCount > 2 && i !== snapshot.hostSeat) {
        const rmBtn = document.createElement('button');
        rmBtn.type = 'button';
        rmBtn.className = 'hud-remove-seat';
        rmBtn.textContent = '×';
        rmBtn.addEventListener('click', () => this.callbacks.onRemovePlayer(i));
        card.appendChild(rmBtn);
      }

      this.lobbyStripEl.appendChild(card);
    }

    this.lobbyAddBtn.disabled = snapshot.seatCount >= 6;
    this.lobbyAddInput.disabled = snapshot.seatCount >= 6;
    this.lobbyModeTeamRadio.checked = snapshot.mode === 'team';
    this.lobbyModeFfaRadio.checked = snapshot.mode === 'ffa';
    this.lobbyRolesCheckbox.checked = snapshot.rolesOn;
    this.lobbyRolesCheckbox.disabled = snapshot.seatCount < 3;
    this.lobbyRoundsInput.value = String(snapshot.maxRounds);
  }

  private renderPlay(snapshot: BoardStateSnapshot): void {
    const lang = snapshot.lang;
    const localSeat = snapshot.localSeat;

    // 1. Player Strip (.pstrip)
    this.pstripEl.innerHTML = '';
    for (let i = 0; i < snapshot.seatCount; i++) {
      const pp = document.createElement('div');
      pp.className = 'pp';
      if (i === snapshot.activeSeat) pp.classList.add('turn');
      if (snapshot.eliminatedSeats.includes(i)) pp.classList.add('elim');

      const fr = document.createElement('div');
      fr.className = 'fr';

      const av = document.createElement('div');
      av.className = 'hud-avatar';
      av.style.background = SEAT_AVATAR_COLORS[i % SEAT_AVATAR_COLORS.length];
      av.textContent = `P${i + 1}`;
      fr.appendChild(av);

      if (i === snapshot.activeSeat) {
        const em = document.createElement('em');
        em.textContent = 'TURN';
        fr.appendChild(em);
      }

      const handCount = snapshot.cards.filter(
        (c) => c.zone === 'hand' && c.ownerSeat === i,
      ).length;
      const u = document.createElement('u');
      u.textContent = String(handCount);
      fr.appendChild(u);

      if (snapshot.eliminatedSeats.includes(i)) {
        const x = document.createElement('div');
        x.className = 'x';
        x.textContent = '✗';
        fr.appendChild(x);
      } else if ((snapshot.misfiresBySeat?.[i] ?? 0) === 1) {
        const warn = document.createElement('span');
        warn.className = 'hud-misfire-badge';
        warn.textContent = '⚠1';
        fr.appendChild(warn);
      }

      const nm = document.createElement('div');
      nm.className = 'n';
      const base = snapshot.playerNames[i] ?? `P${i + 1}`;
      nm.textContent = i === localSeat ? `${base} (You)` : base;

      pp.append(fr, nm);
      this.pstripEl.appendChild(pp);
    }

    // 2. Turnline + Timer + Last Event + Next-Step Guidance
    const pending = snapshot.pending;
    const isWon = snapshot.gameStatus === 'won';
    const isMyTurn = snapshot.activeSeat === localSeat;
    const canSuggestMore = snapshot.suggestsThisTurn < snapshot.maxSuggestsThisTurn;
    const activeName = snapshot.playerNames[snapshot.activeSeat] ?? `P${snapshot.activeSeat + 1}`;
    this.turnlineEl.className = snapshot.gunAiming
      ? 'turnline me is-aiming'
      : isMyTurn
        ? 'turnline me'
        : 'turnline';

    let turnText: string;
    const myRole = snapshot.rolesOn ? snapshot.rolesBySeat[localSeat] : undefined;
    const powerUnused = !(snapshot.usedBySeat[localSeat]?.power ?? false);
    const canTargetPlayer =
      isMyTurn &&
      !pending &&
      !isWon &&
      powerUnused &&
      (myRole === 'detective' || myRole === 'police' || myRole === 'reporter');

    if (isWon) {
      turnText = snapshot.winnerMessage ?? 'Case Closed!';
    } else if (snapshot.gunAiming && isMyTurn && !pending) {
      turnText =
        'AIMING REVOLVER — Click an opponent across the table to shoot! (Wrong shot: leaks 1 card + ends turn; 2nd misfire = OUT)';
    } else if (pending?.disprover === localSeat) {
      turnText = 'Action Needed: Click a highlighted card in your hand to reveal!';
    } else if (isMyTurn && !pending) {
      if (snapshot.povMode === 'board') {
        turnText = 'Evidence Board POV — Pick Suspect / Weapon / Location & click SUGGEST or ACCUSE! [B]';
      } else if (canSuggestMore) {
        turnText = 'Step 1: Click the Evidence Board (or press B) to Suggest/Accuse';
      } else {
        turnText = 'Step 2: Click the 3D Bell on the table to End Turn';
      }
      if (canTargetPlayer && snapshot.povMode === 'table') {
        turnText += ' • Click a player across the table to use your Role Power';
      }
    } else {
      turnText = `${activeName} is taking their turn…`;
    }

    this.turnlineEl.textContent = '';
    const turnSpan = document.createElement('span');
    turnSpan.textContent = turnText;
    const timerBadge = document.createElement('span');
    timerBadge.className = 'hud-timer-badge';
    if (snapshot.turnTimeLeft <= 8) {
      timerBadge.classList.add('is-low');
    }
    timerBadge.textContent = `⏱ ${Math.max(0, Math.ceil(snapshot.turnTimeLeft))}s`;
    this.turnlineEl.append(turnSpan, timerBadge);

    if (snapshot.gunAiming && isMyTurn && !pending && !isWon) {
      const cancelAimBtn = document.createElement('button');
      cancelAimBtn.type = 'button';
      cancelAimBtn.className = 'pill hud-cancel-aim-btn';
      cancelAimBtn.textContent = 'Cancel Aim';
      cancelAimBtn.dataset.action = 'cancel-aim';
      cancelAimBtn.addEventListener('click', () => {
        if (this.callbacks.onCancelGunAim) {
          this.callbacks.onCancelGunAim();
        } else {
          window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        }
      });
      this.turnlineEl.appendChild(cancelAimBtn);
    }

    this.lastevEl.textContent = snapshot.lastClueMessage ?? 'Case opened. Pick cards on the 3D table.';
    if (snapshot.lastClueMessage && snapshot.lastClueMessage !== this.lastClueSeen) {
      this.lastClueSeen = snapshot.lastClueMessage;
      this.pushToast(snapshot.lastClueMessage);
    }

    // 3. No-Skip Clockwise Disprove Chain (.chain)
    if (pending) {
      this.chainEl.classList.remove('is-hidden');
      this.chainEl.innerHTML = '';
      const order: number[] = [];
      for (let step = 1; step < snapshot.seatCount; step++) {
        const s = (pending.suggester + step) % snapshot.seatCount;
        if (snapshot.eliminatedSeats.includes(s)) continue;
        order.push(s);
        if (pending.disprover !== null && s === pending.disprover) break;
      }
      for (let idx = 0; idx < order.length; idx++) {
        const s = order[idx];
        const isDisprover = pending.disprover !== null && s === pending.disprover;
        const isChecking = pending.disprover === null && s === pending.checkingSeat;
        const isChecked = pending.checkedSeats.includes(s);

        const ch = document.createElement('div');
        ch.className = isDisprover
          ? 'ch ans'
          : isChecking
            ? 'ch cur'
            : isChecked
              ? 'ch checked'
              : 'ch wait';

        const av = document.createElement('div');
        av.className = 'av';
        av.textContent = s === localSeat ? 'You' : `P${s + 1}`;

        const st = document.createElement('span');
        if (isDisprover) {
          st.className = 'g';
          st.textContent = s === localSeat ? '?' : '✓';
        } else if (isChecking) {
          st.className = 'dots';
          st.textContent = '…';
        } else if (isChecked) {
          st.className = 'r';
          st.textContent = '✗';
        } else {
          st.className = 'wait-dot';
          st.textContent = '·';
        }

        ch.append(av, st);
        this.chainEl.appendChild(ch);
        if (idx < order.length - 1) {
          const arr = document.createElement('span');
          arr.className = 'arr';
          arr.textContent = '→';
          this.chainEl.appendChild(arr);
        }
      }
    } else {
      this.chainEl.classList.add('is-hidden');
    }

    // 4. Disprove Prompt for Seat 0 (ultra-minimal)
    if (pending && pending.disprover === localSeat) {
      this.disproveFloatEl.classList.remove('is-hidden');
      this.disproveFloatEl.classList.add('next-step');
      this.disproveTitleEl.textContent = 'Click a highlighted card in your hand to reveal';
      this.disproveActionsEl.innerHTML = '';

      if (pending.canLie) {
        const lieBtn = document.createElement('button');
        lieBtn.type = 'button';
        lieBtn.className = 'btn red';
        lieBtn.textContent = 'Withhold (Lie)';
        lieBtn.dataset.action = 'withhold';
        lieBtn.addEventListener('click', () => this.callbacks.onWithhold());
        this.disproveActionsEl.appendChild(lieBtn);
      }
    } else {
      this.disproveFloatEl.classList.add('is-hidden');
      this.disproveFloatEl.classList.remove('next-step');
    }

    // 5. Win Banner
    if (isWon) {
      this.winFloatEl.classList.remove('is-hidden');
      const sol = snapshot.revealedSolution;
      const solText = sol
        ? ` — ${this.formatCardKey(sol.s, lang)} • ${this.formatCardKey(sol.w, lang)} • ${this.formatCardKey(sol.l, lang)}`
        : '';
      this.winTextEl.textContent = `${snapshot.winnerMessage ?? 'Case Closed!'}${solText}`;
    } else {
      this.winFloatEl.classList.add('is-hidden');
    }

    // 6. Innocent Extra Suggest compact pill (only when Innocent & unused)
    const showInnocentPill =
      !isWon && isMyTurn && !pending && myRole === 'innocent' && powerUnused;
    this.extraSuggestBtn.classList.toggle('is-hidden', !showInnocentPill);
  }

  private showSettingsModal(): void {
    const snap = this.latestSnapshot;
    this.openModalKind = 'settings';
    this.callbacks.onModalChange?.(true);
    this.modalEl.innerHTML = '';

    const back = document.createElement('div');
    back.className = 'back';
    const box = document.createElement('div');
    box.className = 'box';

    const h3 = document.createElement('h3');
    h3.textContent = '⚙ Settings';

    box.append(h3);

    // Quick Actions in Play phase
    if (snap?.phase === 'play') {
      const actionsLabel = document.createElement('div');
      actionsLabel.className = 'lab';
      actionsLabel.style.marginTop = '12px';
      actionsLabel.textContent = 'QUICK ACTIONS';

      const actionsRow = document.createElement('div');
      actionsRow.className = 'row';

      const boardBtn = document.createElement('button');
      boardBtn.type = 'button';
      boardBtn.className = snap.povMode === 'board' ? 'btn' : 'btn sec';
      boardBtn.textContent =
        snap.povMode === 'board' ? 'Back to Table [B]' : 'Evidence Board [B]';
      boardBtn.dataset.action = 'toggle-pov';
      boardBtn.addEventListener('click', () => {
        this.closeModal();
        if (this.callbacks.onTogglePov) {
          this.callbacks.onTogglePov();
        } else {
          window.dispatchEvent(new KeyboardEvent('keydown', { key: 'b' }));
        }
      });

      const nbBtn = document.createElement('button');
      nbBtn.type = 'button';
      nbBtn.className = snap.notebookOpen ? 'btn' : 'btn sec';
      nbBtn.textContent = 'Notebook [Q]';
      nbBtn.dataset.action = 'toggle-notebook';
      nbBtn.addEventListener('click', () => {
        this.closeModal();
        if (this.callbacks.onToggleNotebook) {
          this.callbacks.onToggleNotebook();
        } else {
          window.dispatchEvent(new KeyboardEvent('keydown', { key: 'q' }));
        }
      });

      actionsRow.append(boardBtn, nbBtn);

      if (snap.rolesOn) {
        const roleBtn = document.createElement('button');
        roleBtn.type = 'button';
        roleBtn.className = 'btn sec';
        roleBtn.textContent = 'Show Role';
        roleBtn.addEventListener('click', () => this.showRoleModal());
        actionsRow.appendChild(roleBtn);
      }

      box.append(actionsLabel, actionsRow);
    }

    // Audio toggle
    if (this.callbacks.onToggleMute) {
      const audioLabel = document.createElement('div');
      audioLabel.className = 'lab';
      audioLabel.style.marginTop = '12px';
      audioLabel.textContent = 'AUDIO';

      const audioRow = document.createElement('div');
      audioRow.className = 'row';

      const muteBtn = document.createElement('button');
      muteBtn.type = 'button';
      const updateMuteBtn = (muted: boolean) => {
        muteBtn.className = muted ? 'btn red' : 'btn sec';
        muteBtn.textContent = muted ? '🔇 Sound: Muted' : '🔊 Sound: On';
      };
      updateMuteBtn(Boolean(this.callbacks.isMuted?.()));
      muteBtn.dataset.action = 'toggle-mute';
      muteBtn.addEventListener('click', () => {
        const nextMuted = this.callbacks.onToggleMute ? this.callbacks.onToggleMute() : false;
        updateMuteBtn(nextMuted);
      });

      audioRow.appendChild(muteBtn);
      box.append(audioLabel, audioRow);
    }

    // Footer actions: Rules, Leave Room, Close
    const footerRow = document.createElement('div');
    footerRow.className = 'row';
    footerRow.style.marginTop = '16px';

    const rulesBtn = document.createElement('button');
    rulesBtn.type = 'button';
    rulesBtn.className = 'btn sec';
    rulesBtn.textContent = 'Rules';
    rulesBtn.dataset.action = 'rules';
    rulesBtn.addEventListener('click', () => this.showRulesModal());
    footerRow.appendChild(rulesBtn);

    if (snap && snap.phase !== 'menu') {
      const leaveBtn = document.createElement('button');
      leaveBtn.type = 'button';
      leaveBtn.className = 'btn red';
      leaveBtn.textContent = 'Leave Room';
      leaveBtn.dataset.action = 'leave';
      leaveBtn.addEventListener('click', () => {
        this.closeModal();
        this.callbacks.onLeave();
      });
      footerRow.appendChild(leaveBtn);
    }

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'btn';
    closeBtn.textContent = 'Close';
    closeBtn.style.marginLeft = 'auto';
    closeBtn.addEventListener('click', () => this.closeModal());
    footerRow.appendChild(closeBtn);

    box.appendChild(footerRow);
    back.appendChild(box);
    back.addEventListener('click', (e) => {
      if (e.target === back) this.closeModal();
    });
    this.modalEl.appendChild(back);
  }

  private showRulesModal(): void {
    this.openModalKind = 'rules';
    this.callbacks.onModalChange?.(true);
    this.modalEl.innerHTML = '';
    const back = document.createElement('div');
    back.className = 'back';
    const box = document.createElement('div');
    box.className = 'box';

    const h3 = document.createElement('h3');
    h3.textContent = 'Manor Mystery Rules';

    const body = document.createElement('div');
    body.style.margin = '10px 0 14px';
    body.innerHTML = `
      <p><b>Evidence Board:</b> Click a Suspect, Weapon, and Location on the back-wall Evidence Board (press <b>B</b>), then click <b>SUGGEST</b> or <b>ACCUSE!</b></p>
      <p><b>Notebook:</b> Press <b>Q</b> (or open from <b>⚙ Settings</b>) to view your 3D Detective Notebook.</p>
      <p><b>Accuse:</b> Declare the exact 3 cards. Right = win! Wrong = eliminated (Detective gets 1 free retry).</p>
    `;

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'btn';
    closeBtn.textContent = 'Close';
    closeBtn.addEventListener('click', () => this.closeModal());

    box.append(h3, body, closeBtn);
    back.appendChild(box);
    back.addEventListener('click', (e) => {
      if (e.target === back) this.closeModal();
    });
    this.modalEl.appendChild(back);
  }

  private showRoleModal(): void {
    const snap = this.latestSnapshot;
    if (!snap || !snap.rolesOn) return;
    const seat = snap.localSeat;
    const role = snap.rolesBySeat[seat];
    if (!role) return;
    const def = MANOR_ROLES[role];
    const secrets = snap.secretsBySeat[seat] ?? [];

    this.openModalKind = 'role';
    this.callbacks.onModalChange?.(true);
    this.modalEl.innerHTML = '';
    const back = document.createElement('div');
    back.className = 'back';
    const box = document.createElement('div');
    box.className = 'box';

    const h3 = document.createElement('h3');
    h3.textContent = `Your Secret Role — ${snap.playerNames[seat] ?? 'You'}`;

    const roleTitle = document.createElement('div');
    roleTitle.style.cssText = 'font-size:16px;font-weight:700;color:var(--gold);margin:8px 0';
    roleTitle.textContent = `${def.en} (${def.team === 'bad' ? 'Accomplice Team' : 'Good Team'})`;

    const desc = document.createElement('p');
    desc.textContent = def.descEn;

    box.append(h3, roleTitle, desc);

    if (secrets.length > 0) {
      const secretNote = document.createElement('div');
      secretNote.className = 'note';
      secretNote.textContent = `Secret Knowledge: ${secrets.map((k) => this.formatCardKey(k, snap.lang)).join(', ')}`;
      box.appendChild(secretNote);
    }

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'btn';
    closeBtn.textContent = 'Got it';
    closeBtn.dataset.action = 'close-modal';
    closeBtn.addEventListener('click', () => this.closeModal());

    box.appendChild(closeBtn);
    back.appendChild(box);
    back.addEventListener('click', (e) => {
      if (e.target === back) this.closeModal();
    });
    this.modalEl.appendChild(back);
  }

  private closeModal(): void {
    this.openModalKind = null;
    this.modalEl.innerHTML = '';
    this.callbacks.onModalChange?.(false);
  }

  private pushToast(message: string): void {
    while (this.toastEl.children.length >= 3) {
      this.toastEl.firstElementChild?.remove();
    }
    const div = document.createElement('div');
    div.textContent = message;
    this.toastEl.appendChild(div);
    window.setTimeout(() => {
      div.remove();
    }, 3400);
  }

  private formatCardKey(key: string, lang: LangMode): string {
    const def = MANOR_CARD_BY_KEY[key];
    return def ? this.formatCardDef(def, lang) : key;
  }

  private formatCardDef(def: ManorCardDef, _lang: LangMode): string {
    return def.label;
  }
}
