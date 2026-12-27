import {
  MANOR_CARD_BY_KEY,
  MANOR_ROLES,
  INVESTIGATORS,
  SEAT_COLORS,
  type BoardStateSnapshot,
  type CameraPreset,
  type CardCategory,
  type GameMode,
  type GamePhase,
  type LangMode,
  type ManorCardDef,
} from '../types';
import { CASE_INTRO } from '../game/stories';
import type { OnlineGame } from '../net/OnlineGame';
import { CODE_PATTERN, NAME_MAX } from '../net/protocol';
import { OnlinePanel } from './OnlinePanel';

export interface HudCallbacks {
  /** Null while no game server is set up. */
  online: {
    find: (name: string) => void;
    create: (name: string) => void;
    join: (code: string, name: string) => void;
    game: OnlineGame;
  } | null;
  onCreateRoom: (hostName: string) => void;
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

const NAME_KEY = 'manor-name';

function savedName(): string {
  try {
    return localStorage.getItem(NAME_KEY) || 'Detective';
  } catch {
    return 'Detective';
  }
}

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

  // Lobby View
  private readonly lobbyViewEl: HTMLDivElement;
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
  private readonly turnlineEl: HTMLDivElement;
  private readonly cardPreviewEl: HTMLDivElement;
  private readonly chainEl: HTMLDivElement;
  private readonly boardToolBtn: HTMLButtonElement;
  private readonly notebookToolBtn: HTMLButtonElement;
  private readonly historyEl: HTMLElement;
  private readonly historyBtn: HTMLButtonElement;
  private readonly historyListEl: HTMLOListElement;
  /** Remembered per view: the list would cover tiles on the Evidence Board, so it starts closed there. */
  private readonly historyOpen = { table: false, board: false };
  private historySignature = '';

  private readonly disproveFloatEl: HTMLDivElement;
  private readonly disproveTitleEl: HTMLDivElement;
  private readonly disproveActionsEl: HTMLDivElement;
  private readonly winFloatEl: HTMLDivElement;
  private readonly winTextEl: HTMLDivElement;

  // Single small Extra Suggest pill (only for Innocent role when unused)
  private readonly extraSuggestBtn: HTMLButtonElement;

  // Online play
  private readonly onlinePanel: OnlinePanel | null;
  private readonly codeInput: HTMLInputElement;
  private readonly onlineBarEl: HTMLDivElement;
  private readonly onlineBarText: HTMLSpanElement;
  private readonly imBackBtn: HTMLButtonElement;
  private readonly lieBtn: HTMLButtonElement;
  private readonly newCaseBtn: HTMLButtonElement;
  private readonly toLobbyBtn: HTMLButtonElement;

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

    const caseIntro = document.createElement('p');
    caseIntro.className = 'case-intro';
    caseIntro.textContent = CASE_INTRO;

    const nameLab = document.createElement('div');
    nameLab.className = 'lab';
    nameLab.textContent = 'YOUR NAME';

    this.menuNameInput = document.createElement('input');
    this.menuNameInput.type = 'text';
    this.menuNameInput.placeholder = 'Detective Name';
    this.menuNameInput.value = savedName();
    this.menuNameInput.maxLength = NAME_MAX;
    this.menuNameInput.dataset.field = 'player-name';

    const createBtn = document.createElement('button');
    createBtn.type = 'button';
    createBtn.className = 'btn hud-full-btn';
    createBtn.dataset.action = 'create-room';
    createBtn.textContent = callbacks.online ? 'Play Solo' : 'Play';
    createBtn.addEventListener('click', () => this.callbacks.onCreateRoom(this.takeName()));

    const online = callbacks.online;
    const onlineBox = document.createElement('div');
    onlineBox.className = 'menu-online';
    this.codeInput = document.createElement('input');
    if (online) {
      const menuButton = (text: string, action: string, onClick: () => void) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'btn sec';
        b.textContent = text;
        b.dataset.action = action;
        b.addEventListener('click', onClick);
        return b;
      };
      const joinByCode = () => {
        const code = this.codeInput.value.trim().toUpperCase();
        if (CODE_PATTERN.test(code)) online.join(code, this.takeName());
        else this.pushToast('A table code has five letters.');
      };
      this.codeInput.type = 'text';
      this.codeInput.placeholder = 'Table code';
      this.codeInput.setAttribute('aria-label', 'Table code');
      this.codeInput.maxLength = 5;
      this.codeInput.autocomplete = 'off';
      this.codeInput.dataset.field = 'code';
      this.codeInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') joinByCode();
      });
      onlineBox.append(
        menuButton('Find a Game', 'find-game', () => online.find(this.takeName())),
        menuButton('Play with Friends', 'friends', () => online.create(this.takeName())),
        this.codeInput,
        menuButton('Join', 'join-code', joinByCode)
      );
    }
    this.onlinePanel = online
      ? new OnlinePanel({
          setOptions: (o) => online.game.setOptions(o),
          start: () => online.game.start(),
          leave: () => this.callbacks.onLeave(),
        })
      : null;

    const rulesBtn = document.createElement('button');
    rulesBtn.type = 'button';
    rulesBtn.className = 'btn sec hud-full-btn';
    rulesBtn.textContent = 'How to Play';
    rulesBtn.addEventListener('click', () => this.showRulesModal());

    menuPanel.append(caseIntro, nameLab, this.menuNameInput, createBtn, onlineBox, rulesBtn);
    this.menuViewEl.appendChild(menuPanel);

    // 3. Lobby View
    this.lobbyViewEl = document.createElement('div');
    this.lobbyViewEl.className = 'wrap is-hidden';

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
    this.lobbyAddInput.placeholder = 'Bot name (optional)';
    this.lobbyAddInput.style.flex = '1';
    this.lobbyAddBtn = document.createElement('button');
    this.lobbyAddBtn.type = 'button';
    this.lobbyAddBtn.className = 'btn sec';
    this.lobbyAddBtn.textContent = 'Add Player';
    this.lobbyAddBtn.dataset.action = 'add-player';
    this.lobbyAddBtn.addEventListener('click', () => {
      const name = this.lobbyAddInput.value.trim();
      this.callbacks.onAddPlayer(name);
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
    this.lobbyViewEl.append(playersPanel, settingsPanel);

    // 4. Play View (Minimal HUD; 3D table is Command Tray, Q opens 3D Notebook)
    this.playViewEl = document.createElement('div');
    this.playViewEl.className = 'hud-play-stage is-hidden';

    const topHudGroup = document.createElement('div');
    topHudGroup.className = 'hud-play-top';

    this.cardPreviewEl = document.createElement('div');
    this.cardPreviewEl.className = 'card-preview is-hidden';
    this.root.appendChild(this.cardPreviewEl);

    this.turnlineEl = document.createElement('div');
    this.turnlineEl.className = 'turnline';

    this.chainEl = document.createElement('div');
    this.chainEl.className = 'chain is-hidden';

    const rotateTip = document.createElement('div');
    rotateTip.className = 'hud-rotate';
    rotateTip.textContent = 'Turn your phone sideways to see the whole table';

    topHudGroup.append(rotateTip, this.turnlineEl, this.chainEl);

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
    const newCaseBtn = (this.newCaseBtn = document.createElement('button'));
    newCaseBtn.type = 'button';
    newCaseBtn.className = 'btn sec';
    newCaseBtn.textContent = 'New Case';
    newCaseBtn.dataset.action = 'new-case';
    newCaseBtn.addEventListener('click', () => {
      if (this.latestSnapshot?.online) online?.game.playAgain();
      else this.callbacks.onReset();
    });
    const toLobbyBtn = (this.toLobbyBtn = document.createElement('button'));
    toLobbyBtn.type = 'button';
    toLobbyBtn.className = 'btn sec';
    toLobbyBtn.textContent = 'Lobby';
    toLobbyBtn.addEventListener('click', () => {
      if (this.latestSnapshot?.online) this.callbacks.onLeave();
      else this.callbacks.onBackToLobby();
    });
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

    // Suggestion history: who asked what, who had none, who answered
    this.historyEl = document.createElement('section');
    this.historyEl.className = 'hist';
    this.historyEl.setAttribute('aria-label', 'Suggestion history');
    this.historyBtn = document.createElement('button');
    this.historyBtn.type = 'button';
    this.historyBtn.className = 'pill hist-toggle';
    this.historyBtn.dataset.action = 'toggle-history';
    this.historyBtn.addEventListener('click', () => this.toggleHistory());
    this.historyListEl = document.createElement('ol');
    this.historyListEl.className = 'hist-list';
    this.historyEl.append(this.historyBtn, this.historyListEl);

    // Always on screen, so nothing depends on having a keyboard
    const tools = document.createElement('nav');
    tools.className = 'hud-tools';
    this.boardToolBtn = document.createElement('button');
    this.boardToolBtn.type = 'button';
    this.boardToolBtn.className = 'pill hud-action-pill';
    this.boardToolBtn.title = 'Press B';
    this.boardToolBtn.addEventListener('click', () => this.callbacks.onTogglePov?.());
    this.notebookToolBtn = document.createElement('button');
    this.notebookToolBtn.type = 'button';
    this.notebookToolBtn.className = 'pill hud-action-pill';
    this.notebookToolBtn.title = 'Press Q';
    this.notebookToolBtn.addEventListener('click', () => this.callbacks.onToggleNotebook?.());
    tools.append(this.boardToolBtn, this.notebookToolBtn);

    // Only online: the lie is chosen ahead, and a bot may be sitting in for you
    this.lieBtn = document.createElement('button');
    this.lieBtn.type = 'button';
    this.lieBtn.className = 'pill hud-action-pill hud-lie is-hidden';
    this.lieBtn.dataset.action = 'arm-lie';
    this.lieBtn.addEventListener('click', () =>
      online?.game.armLie(!this.latestSnapshot?.online?.me?.lieArmed)
    );
    tools.append(this.lieBtn);

    this.onlineBarEl = document.createElement('div');
    this.onlineBarEl.className = 'online-bar is-hidden';
    this.onlineBarEl.setAttribute('role', 'status');
    this.onlineBarText = document.createElement('span');
    this.imBackBtn = document.createElement('button');
    this.imBackBtn.type = 'button';
    this.imBackBtn.className = 'btn';
    this.imBackBtn.textContent = "I'm back";
    this.imBackBtn.dataset.action = 'im-back';
    this.imBackBtn.addEventListener('click', () => online?.game.imBack());
    this.onlineBarEl.append(this.onlineBarText, this.imBackBtn);

    this.playViewEl.append(this.onlineBarEl, topHudGroup, centerFloats, this.extraSuggestBtn, this.historyEl, tools);

    // 5. Modal & Toast
    this.modalEl = document.createElement('div');
    this.modalEl.id = 'modal';

    this.toastEl = document.createElement('div');
    this.toastEl.id = 'toast';

    this.root.append(
      topBar,
      this.menuViewEl,
      this.lobbyViewEl,
      ...(this.onlinePanel ? [this.onlinePanel.root] : []),
      this.playViewEl,
      this.modalEl,
      this.toastEl,
    );
    container.appendChild(this.root);
  }

  public setCardPreview(face: HTMLCanvasElement | null): void {
    this.cardPreviewEl.replaceChildren(...(face ? [face] : []));
    this.cardPreviewEl.classList.toggle('is-hidden', !face);
  }

  public update(snapshot: BoardStateSnapshot): void {
    this.latestSnapshot = snapshot;

    const isModalPhase = snapshot.phase !== 'play';
    const isPlaying = snapshot.phase === 'play';
    const isDanger =
      isPlaying &&
      snapshot.gameStatus === 'playing' &&
      (snapshot.gunAiming ||
        snapshot.turnTimeLeft <= 8 ||
        (snapshot.misfiresBySeat?.[snapshot.localSeat] ?? 0) > 0);
    this.root.classList.toggle('is-modal-phase', isModalPhase);
    if (!isPlaying || snapshot.povMode === 'board' || snapshot.notebookOpen) {
      this.setCardPreview(null);
    }
    this.root.classList.toggle('is-board-pov', isPlaying && snapshot.povMode === 'board');
    this.root.classList.toggle('is-notebook-open', isPlaying && Boolean(snapshot.notebookOpen));
    this.root.classList.toggle('is-aiming', isPlaying && Boolean(snapshot.gunAiming));
    this.root.classList.toggle('is-danger', isDanger);
    this.menuViewEl.classList.toggle('is-hidden', snapshot.phase !== 'menu');
    this.lobbyViewEl.classList.toggle('is-hidden', snapshot.phase !== 'lobby' || Boolean(snapshot.online));
    this.onlinePanel?.update(snapshot.online);
    this.playViewEl.classList.toggle('is-hidden', snapshot.phase !== 'play');

    this.statusPillEl.classList.toggle('is-hidden', snapshot.phase !== 'play');
    this.gunAmmoPillEl.classList.toggle('is-hidden', snapshot.phase !== 'play');
    if (snapshot.phase === 'play') {
      const modeLabel = snapshot.mode === 'team' ? 'Team' : 'Free-for-all';
      this.statusPillEl.textContent = `Round ${snapshot.round} of ${snapshot.maxRounds} · ${modeLabel}`;
      this.gunAmmoPillEl.textContent = `🔫 ${snapshot.gunBulletsLeft}/3`;
      this.gunAmmoPillEl.classList.toggle('is-empty', snapshot.gunBulletsLeft <= 0);
    }

    if (snapshot.phase === 'lobby' && !snapshot.online) {
      this.renderLobby(snapshot);
    } else if (snapshot.phase === 'play') {
      this.renderPlay(snapshot);
    }

    if (this.lastPhase !== 'play' && snapshot.phase === 'play' && snapshot.rolesOn) {
      this.showRoleModal();
    }
    // The open window is rebuilt only when it must change, or a click could miss its button
    const phaseChanged = this.lastPhase !== snapshot.phase;
    this.lastPhase = snapshot.phase;
    if (!phaseChanged) return;
    if (snapshot.phase !== 'play' && this.openModalKind === 'role') this.closeModal();

    if (this.openModalKind === 'role') {
      this.showRoleModal();
    } else if (this.openModalKind === 'rules') {
      this.showRulesModal();
    } else if (this.openModalKind === 'settings') {
      this.showSettingsModal();
    }
  }

  public toggleHistory(): void {
    const snap = this.latestSnapshot;
    if (!snap || snap.phase !== 'play') return;
    this.historyOpen[snap.povMode] = !this.historyOpen[snap.povMode];
    this.renderHistory(snap);
  }

  private renderHistory(snapshot: BoardStateSnapshot): void {
    const open = this.historyOpen[snapshot.povMode];
    const signature = JSON.stringify([open, snapshot.history, snapshot.pending?.checkingSeat]);
    if (signature === this.historySignature) return;
    this.historySignature = signature;

    const count = snapshot.history.length;
    this.historyBtn.textContent = `History (${count}) ${open ? '▾' : '▸'}`;
    this.historyBtn.title = 'Press H';
    this.historyBtn.setAttribute('aria-expanded', String(open));
    this.historyListEl.classList.toggle('is-hidden', !open);
    if (!open) return;

    const add = (parent: HTMLElement, tag: string, className: string, text = ''): HTMLElement => {
      const el = document.createElement(tag);
      el.className = className;
      el.textContent = text;
      parent.appendChild(el);
      return el;
    };
    const nameOf = (seat: number): string =>
      seat === snapshot.localSeat ? 'You' : (snapshot.playerNames[seat] ?? `P${seat + 1}`);
    const addPlayer = (parent: HTMLElement, seat: number, className: string, suffix: string) => {
      const el = add(parent, 'span', className);
      add(el, 'i', 'hist-dot').style.background = SEAT_COLORS[seat % SEAT_COLORS.length];
      el.append(`${nameOf(seat)}${suffix}`);
    };

    this.historyListEl.textContent = '';
    if (count === 0) {
      add(this.historyListEl, 'li', 'hist-empty', 'No suggestions yet.');
      return;
    }
    for (const h of [...snapshot.history].reverse()) {
      const row = add(this.historyListEl, 'li', 'hist-row');
      const head = add(row, 'div', 'hist-head');
      addPlayer(head, h.by, 'hist-by', ' suggested');
      add(head, 'span', 'hist-round', `Round ${h.round}`);

      const cards = add(row, 'div', 'hist-cards');
      for (const key of [h.s, h.w, h.l]) {
        const def = MANOR_CARD_BY_KEY[key];
        add(cards, 'span', `hist-card is-${def.category}`, def.label);
      }

      const replies = add(row, 'div', 'hist-replies');
      for (const seat of h.passed) addPlayer(replies, seat, 'hist-reply is-no', ' ✗');
      if (h.answeredBy !== null) {
        addPlayer(replies, h.answeredBy, 'hist-reply is-yes', ' ✓ showed a card');
      } else if (h.done) {
        add(replies, 'span', 'hist-reply is-none', 'Nobody could disprove it');
      } else {
        const asking = snapshot.pending?.checkingSeat ?? snapshot.pending?.disprover;
        if (asking !== null && asking !== undefined) {
          addPlayer(replies, asking, 'hist-reply is-asking', ' …');
        }
      }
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

  /** The name typed in the menu, kept for next time. */
  private takeName(): string {
    const name = this.menuNameInput.value.trim() || 'Detective';
    try {
      localStorage.setItem(NAME_KEY, name);
    } catch {
      // Private windows may refuse
    }
    return name;
  }

  /** Someone opened a friend's link: the code is filled in, only the name is missing. */
  public offerTable(code: string): void {
    this.codeInput.value = code;
    this.menuNameInput.focus();
    this.menuNameInput.select();
  }

  public showMessage(text: string): void {
    this.pushToast(text);
  }

  private renderOnline(snapshot: BoardStateSnapshot): void {
    const { online } = snapshot;
    const me = online?.me;
    this.newCaseBtn.textContent = online ? 'Play Again' : 'New Case';
    this.toLobbyBtn.textContent = online ? 'Leave' : 'Lobby';

    const playing = snapshot.gameStatus === 'playing';
    const botPlays = Boolean(me?.botPlaysForYou) && playing;
    this.onlineBarEl.classList.toggle('is-hidden', !online?.reconnecting && !botPlays);
    this.onlineBarText.textContent = online?.reconnecting
      ? 'Connection lost. Reconnecting…'
      : 'You missed two turns, so a bot is playing for you.';
    this.imBackBtn.classList.toggle('is-hidden', Boolean(online?.reconnecting));

    this.lieBtn.classList.toggle('is-hidden', !me?.canLie || !playing);
    this.lieBtn.classList.toggle('is-on', Boolean(me?.lieArmed));
    this.lieBtn.setAttribute('aria-pressed', String(Boolean(me?.lieArmed)));
    this.lieBtn.textContent = me?.lieArmed ? 'Lying next time' : 'Lie next time';
    this.lieBtn.title =
      'The next time you are asked for a card you hold, the table hears that you have none. Once a game.';
  }

  private renderLobby(snapshot: BoardStateSnapshot): void {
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
      subDiv.textContent = i === snapshot.hostSeat ? '★ Host (Human)' : INVESTIGATORS.find((p) => p.name === snapshot.playerNames[i])?.job ?? 'AI player';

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

    // Whose turn it is, and the clock, are shown by the bells on the table.
    // This line only says what you can do next.
    const pending = snapshot.pending;
    const isWon = snapshot.gameStatus === 'won';
    const isMyTurn = snapshot.activeSeat === localSeat;
    const canSuggestMore = snapshot.suggestsThisTurn < snapshot.maxSuggestsThisTurn;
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
        turnText = 'Pick a suspect, weapon and location';
      } else if (canSuggestMore) {
        turnText = 'Click the Evidence Board (B) to Suggest or Accuse';
      } else {
        turnText = 'Ring your bell on the table to end your turn';
      }
      if (canTargetPlayer && snapshot.povMode === 'table') {
        turnText += ' • Click a player to use your power';
      }
    } else {
      turnText =
        snapshot.povMode === 'board'
          ? `${snapshot.playerNames[snapshot.activeSeat] ?? `P${snapshot.activeSeat + 1}`} is taking their turn…`
          : '';
    }

    this.turnlineEl.classList.toggle('is-hidden', turnText === '');
    this.turnlineEl.textContent = '';
    const turnSpan = document.createElement('span');
    turnSpan.textContent = turnText;
    this.turnlineEl.append(turnSpan);
    if (snapshot.povMode === 'board' && isMyTurn && !isWon) {
      // The bells are out of view at the Evidence Board, so the clock comes along
      const timerBadge = document.createElement('span');
      timerBadge.className = 'hud-timer-badge';
      if (snapshot.turnTimeLeft <= 8) timerBadge.classList.add('is-low');
      timerBadge.textContent = `⏱ ${Math.max(0, Math.ceil(snapshot.turnTimeLeft))}s`;
      this.turnlineEl.append(timerBadge);
    }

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

    if (snapshot.lastClueMessage && snapshot.lastClueMessage !== this.lastClueSeen) {
      this.lastClueSeen = snapshot.lastClueMessage;
      this.pushToast(snapshot.lastClueMessage);
    }

    this.renderOnline(snapshot);
    this.renderHistory(snapshot);
    this.boardToolBtn.textContent = snapshot.povMode === 'board' ? 'Table' : 'Evidence';
    this.notebookToolBtn.textContent = snapshot.notebookOpen ? 'Close Notebook' : 'Notebook';
    this.notebookToolBtn.parentElement?.classList.toggle('is-notebook-open', snapshot.notebookOpen);

    // 3. No-Skip Clockwise Disprove Chain (.chain)
    if (pending) {
      this.chainEl.classList.remove('is-hidden');
      this.chainEl.innerHTML = '';
      const order: number[] = [];
      // A Detective question goes straight to one player; nobody else is asked
      if (pending.kind === 'reveal' && pending.disprover !== null) order.push(pending.disprover);
      for (let step = 1; pending.kind === 'suggest' && step < snapshot.seatCount; step++) {
        const s = (pending.suggester + step) % snapshot.seatCount;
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
        av.textContent = s === localSeat ? 'You' : (snapshot.playerNames[s] ?? `P${s + 1}`);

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
      const left = snapshot.online?.me?.answerTimeLeft;
      this.disproveTitleEl.textContent =
        typeof left === 'number'
          ? `Click a highlighted card in your hand to reveal (${left}s)`
          : 'Click a highlighted card in your hand to reveal';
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
      leaveBtn.textContent = 'Leave Game';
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
      <p><b>Goal:</b> Three cards are sealed in the case file: one suspect, one weapon and one place. Be the first to name all three. The other cards are dealt out, so any card a player holds cannot be in the case file.</p>
      <p><b>Your turn:</b> Open the <b>Evidence Board</b> (B), pick one card from each row and press <b>Suggest</b>. Going round the table, the first player who holds one of them must show you one. Then ring your bell to end your turn. You have 30 seconds.</p>
      <p><b>Accuse:</b> When you are sure, pick the three cards and press <b>Accuse</b>. Right, and you win. Wrong, and you are out (the Detective gets one free retry).</p>
      <p><b>The Accomplice:</b> The people at the table are investigators; the six suspects are only on the cards. But one player may be the Accomplice, who secretly protects the killer and can lie once about having no card.</p>
      <p><b>Roles:</b> Everyone gets a secret role with its own power. Tap <b>Secret Role</b> on the table to read yours.</p>
      <p><b>Revolver:</b> With four or more players it unlocks in round 5. Shoot the Accomplice to stop them. Miss, and you reveal a card and lose your turn; miss twice and you are out.</p>
      <p><b>Keeping track:</b> The <b>Notebook</b> (Q) fills in what you know for certain, and you can add your own marks. <b>History</b> (H) lists every suggestion: who had none (✗) and who showed a card (✓).</p>
      ${this.callbacks.online ? `<p><b>Online:</b> The clock never stops. You have 12 seconds to show a card before one is shown for you, and a bot takes over if you miss two turns. The Accomplice decides to lie ahead of time with <b>Lie next time</b>.</p>` : ''}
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
    }, 5000);
  }

  private formatCardKey(key: string, lang: LangMode): string {
    const def = MANOR_CARD_BY_KEY[key];
    return def ? this.formatCardDef(def, lang) : key;
  }

  private formatCardDef(def: ManorCardDef, _lang: LangMode): string {
    return def.label;
  }
}
