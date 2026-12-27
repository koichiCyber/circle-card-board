import {
  ALL_MANOR_CARDS,
  MANOR_CARD_BY_KEY,
  MANOR_LOCATIONS,
  MANOR_ROLES,
  MANOR_SUSPECTS,
  MANOR_WEAPONS,
  type BoardSlot,
  type BoardStateSnapshot,
  type CardCategory,
  type CardData,
  type GameMode,
  type GamePhase,
  type GameRuleHooks,
  type LangMode,
  type LogEntry,
  type NotebookMark,
  type PendingDisprove,
  type PovMode,
  type RoleType,
  type SeatId,
  type SeatUsageState,
  type SeenCardRecord,
  type TableAnimationEvent,
} from '../types';

export type BoardStateListener = (snapshot: BoardStateSnapshot) => void;

const ROLE_ORDER: RoleType[] = [
  'detective',
  'witness',
  'accomplice',
  'police',
  'reporter',
  'innocent',
];

const TEAM_BY_ROLE: Record<RoleType, 'good' | 'bad'> = {
  detective: 'good',
  witness: 'good',
  police: 'good',
  reporter: 'good',
  innocent: 'good',
  accomplice: 'bad',
};

const CATEGORY_COLORS: Record<CardCategory, string> = {
  suspect: '#e11d48',
  weapon: '#d97706',
  location: '#0d9488',
};

const CATEGORY_LABELS: Record<CardCategory, { vi: string; en: string }> = {
  suspect: { vi: 'suspect', en: 'suspect' },
  weapon: { vi: 'weapon', en: 'weapon' },
  location: { vi: 'location', en: 'location' },
};

const DEFAULT_PLAYER_NAMES = ['Detective 1', 'Detective 2', 'Detective 3', 'Detective 4'];
const ROOM_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const BOARD_SLOTS_PER_SEAT = 3;
const TURN_TIME_MAX = 30;
const AI_THINK_DELAY_MS = 1400;
const AI_END_TURN_DELAY_MS = 1500;
const SUGGEST_STEP_DELAY_MS = 750;
const AI_DISPROVE_DELAY_MS = 900;

function shuffleArray<T>(items: readonly T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function generateRoomCode(): string {
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += ROOM_CHARS[Math.floor(Math.random() * ROOM_CHARS.length)];
  }
  return code;
}

function cardEn(cardKey: string): string {
  return MANOR_CARD_BY_KEY[cardKey]?.en ?? cardKey;
}

export class BoardStateManager {
  public readonly localSeat = 0;
  private aiTimer: number | null = null;
  private turnTimerId: number | null = null;
  private timerPaused = false;
  private aiRecentTriplets: Record<number, Set<string>> = {};

  public setTimerPaused(paused: boolean): void {
    this.timerPaused = paused;
  }
  private phase: GamePhase = 'menu';
  private roomCode = '';
  private playerNames: string[] = [...DEFAULT_PLAYER_NAMES];
  private hostSeat = 0;
  private lang: LangMode = 'en';
  private log: LogEntry[] = [];
  private nbMarksBySeat: Record<number, Record<string, NotebookMark>> = {};

  private seatCount: number;
  private activeSeat: SeatId = 0;
  private turnNumber = 1;
  private turnTimeMax = TURN_TIME_MAX;
  private turnTimeLeft = TURN_TIME_MAX;
  private round = 1;
  private maxRounds = 8;
  private mode: GameMode = 'team';
  private rolesSetting = true;
  private rolesOn = true;
  private rolesBySeat: Record<number, RoleType> = {};
  private secretsBySeat: Record<number, string[]> = {};
  private seenBySeat: Record<number, SeenCardRecord[]> = {};
  private notesBySeat: Record<number, string[]> = {};
  private usedBySeat: Record<number, SeatUsageState> = {};
  private pending: PendingDisprove | null = null;
  private pendingSearchOrder: number[] = [];
  private pendingSearchPos = 0;
  private suggestsThisTurn = 0;
  private maxSuggestsThisTurn = 1;
  private solution: { s: string; w: string; l: string } = { s: 's0', w: 'w0', l: 'l0' };
  private cards: CardData[] = [];
  private slots: BoardSlot[] = [];
  private selectedCardId: string | null = null;
  private gameStatus: 'playing' | 'won' = 'playing';
  private winnerMessage: string | null = null;
  private eliminatedSeats: number[] = [];
  private lastClueMessage: string | null = null;
  private revealedSolution: { s: string; w: string; l: string } | null = null;
  private animCounter = 0;
  private lastAnimation: TableAnimationEvent | null = null;
  private selectedHypothesis: { s: string | null; w: string | null; l: string | null } = {
    s: null,
    w: null,
    l: null,
  };
  private notebookOpen = false;
  private povMode: PovMode = 'table';
  private gunBulletsLeft = 3;
  private gunAiming = false;
  private misfiresBySeat: Record<number, number> = {};
  private gunCooldownUntilRound: Record<number, number> = {};
  private ruleHooks: GameRuleHooks = {};
  private listeners = new Set<BoardStateListener>();

  constructor(seatCount = 4, mode: GameMode = 'team') {
    this.seatCount = this.clampSeatCount(seatCount);
    this.mode = mode;
    this.slots = this.generateCircularSlots(this.seatCount);
    this.initEmptySeatMaps();
  }

  private clampSeatCount(count: number): number {
    return Math.max(2, Math.min(6, Math.round(count)));
  }

  private playerName(seat: number): string {
    return this.playerNames[seat] || `Seat ${seat + 1}`;
  }

  private pushLog(vi: string, en: string): void {
    this.log.push({ vi, en });
    if (this.log.length > 200) {
      this.log.shift();
    }
  }

  private initEmptySeatMaps(): void {
    for (let seat = 0; seat < this.seatCount; seat++) {
      this.seenBySeat[seat] = this.seenBySeat[seat] ?? [];
      this.notesBySeat[seat] = this.notesBySeat[seat] ?? [];
      this.usedBySeat[seat] = this.usedBySeat[seat] ?? {
        power: false,
        lie: false,
        retry: false,
      };
      this.nbMarksBySeat[seat] = this.nbMarksBySeat[seat] ?? {};
    }
  }

  public subscribe(listener: BoardStateListener): () => void {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private clearAiTimer(): void {
    if (this.aiTimer !== null) {
      window.clearTimeout(this.aiTimer);
      this.aiTimer = null;
    }
  }

  private clearTurnTimer(): void {
    if (this.turnTimerId !== null) {
      window.clearInterval(this.turnTimerId);
      this.turnTimerId = null;
    }
  }

  private startTurnTimer(): void {
    this.clearTurnTimer();
    this.turnTimerId = window.setInterval(() => {
      if (this.phase !== 'play' || this.gameStatus !== 'playing') {
        return;
      }
      if (this.timerPaused || this.pending || this.activeSeat !== this.localSeat) {
        return;
      }
      this.turnTimeLeft = Math.max(0, this.turnTimeLeft - 1);
      if (this.turnTimeLeft <= 0) {
        this.endTurn();
      } else {
        this.notifyListenersOnly();
      }
    }, 1000);
  }

  public dispose(): void {
    this.clearAiTimer();
    this.clearTurnTimer();
  }

  private scheduleAiIfNeeded(): void {
    this.clearAiTimer();
    if (this.phase !== 'play' || this.gameStatus !== 'playing') {
      return;
    }

    // Case 1: Suggest "no skip" clockwise step-by-step check
    if (
      this.pending &&
      this.pending.kind === 'suggest' &&
      this.pending.disprover === null &&
      this.pending.checkingSeat !== null
    ) {
      this.aiTimer = window.setTimeout(() => {
        this.aiTimer = null;
        this.stepSuggestChain();
      }, SUGGEST_STEP_DELAY_MS);
      return;
    }

    // Case 2: An AI seat (> 0) must disprove a pending suggestion/reveal
    if (
      this.pending &&
      this.pending.disprover !== null &&
      this.pending.disprover > this.localSeat
    ) {
      this.aiTimer = window.setTimeout(() => {
        this.aiTimer = null;
        if (
          this.phase !== 'play' ||
          this.gameStatus !== 'playing' ||
          !this.pending ||
          this.pending.disprover === null ||
          this.pending.disprover <= this.localSeat
        ) {
          return;
        }
        if (this.pending.canLie && this.pending.kind === 'suggest') {
          const shouldWithhold =
            this.round >= 3 || this.pending.matchCardKeys.length >= 2;
          if (shouldWithhold) {
            this.withholdAsAccomplice();
            return;
          }
        }
        const keys = this.pending.matchCardKeys;
        const alreadySeen = new Set(
          (this.seenBySeat[this.pending.suggester] ?? []).map((r) => r.cardKey)
        );
        const recycled = keys.filter((k) => alreadySeen.has(k));
        const pool = recycled.length > 0 ? recycled : keys;
        const pickKey = pool[Math.floor(Math.random() * pool.length)];
        if (pickKey) {
          this.disproveWithCard(pickKey);
        }
      }, AI_DISPROVE_DELAY_MS);
      return;
    }

    // Case 3: It is an AI seat's (> 0) turn and no pending disprove is active
    if (!this.pending && this.activeSeat > this.localSeat) {
      if (this.suggestsThisTurn < this.maxSuggestsThisTurn) {
        this.aiTimer = window.setTimeout(() => {
          this.aiTimer = null;
          if (
            this.phase !== 'play' ||
            this.gameStatus !== 'playing' ||
            this.pending ||
            this.activeSeat <= this.localSeat
          ) {
            return;
          }
          this.runAiTurnAction(this.activeSeat);
        }, AI_THINK_DELAY_MS);
      } else {
        this.aiTimer = window.setTimeout(() => {
          this.aiTimer = null;
          if (
            this.phase !== 'play' ||
            this.gameStatus !== 'playing' ||
            this.pending ||
            this.activeSeat <= this.localSeat
          ) {
            return;
          }
          this.endTurn();
        }, AI_END_TURN_DELAY_MS);
      }
    }
  }

  private stepSuggestChain(): void {
    if (
      this.phase !== 'play' ||
      this.gameStatus !== 'playing' ||
      !this.pending ||
      this.pending.kind !== 'suggest' ||
      this.pending.disprover !== null ||
      this.pending.checkingSeat === null
    ) {
      return;
    }

    const seat = this.pending.checkingSeat;
    const targets = [
      this.pending.s ?? '',
      this.pending.w ?? '',
      this.pending.l ?? '',
    ];
    const matchKeys = this.cards
      .filter(
        (c) => !c.isSecretTarget && c.ownerSeat === seat && targets.includes(c.cardKey)
      )
      .map((c) => c.cardKey);

    if (matchKeys.length > 0) {
      this.pending.disprover = seat;
      this.pending.checkingSeat = null;
      this.pending.matchCardKeys = matchKeys;
      this.pending.canLie =
        this.rolesOn &&
        this.rolesBySeat[seat] === 'accomplice' &&
        !this.usedBySeat[seat].lie;
      if (seat === this.localSeat) {
        this.povMode = 'table';
      }
      this.lastClueMessage = `${this.playerName(seat)} must disprove!`;
      this.notify();
      return;
    }

    this.pending.checkedSeats.push(seat);
    this.pendingSearchPos += 1;

    if (this.pendingSearchPos < this.pendingSearchOrder.length) {
      const nextSeat = this.pendingSearchOrder[this.pendingSearchPos];
      this.pending.checkingSeat = nextSeat;
      this.lastClueMessage = `${this.playerName(seat)} has none — Checking ${this.playerName(nextSeat)}...`;
      this.notify();
      return;
    }

    this.pending = null;
    this.pushLog(
      'Nobody could disprove the suggestion!',
      'Nobody could disprove the suggestion!'
    );
    this.lastClueMessage = 'Nobody could disprove the suggestion!';
    this.notify();
  }

  private runAiTurnAction(aiSeat: number): void {
    // AI shoots Centerpiece Gun only when a player has triggered Withhold (high confidence)
    if (
      this.rolesOn &&
      this.round >= 3 &&
      this.gunBulletsLeft > 0 &&
      (this.misfiresBySeat[aiSeat] ?? 0) < 1 &&
      (this.gunCooldownUntilRound[aiSeat] ?? 0) <= this.round &&
      this.rolesBySeat[aiSeat] !== 'accomplice'
    ) {
      const liarTarget = Array.from({ length: this.seatCount }, (_, i) => i).find(
        (s) =>
          s !== aiSeat &&
          !this.eliminatedSeats.includes(s) &&
          this.usedBySeat[s]?.lie === true
      );
      if (liarTarget !== undefined) {
        this.shootPlayer(liarTarget);
        return;
      }
    }

    const known = new Set<string>();
    for (const c of this.cards) {
      if (!c.isSecretTarget && c.ownerSeat === aiSeat) {
        known.add(c.cardKey);
      }
    }
    for (const rec of this.seenBySeat[aiSeat] ?? []) {
      known.add(rec.cardKey);
    }
    for (const sec of this.secretsBySeat[aiSeat] ?? []) {
      known.add(sec);
    }

    const unknownS = MANOR_SUSPECTS.map((c) => c.id).filter((id) => !known.has(id));
    const unknownW = MANOR_WEAPONS.map((c) => c.id).filter((id) => !known.has(id));
    const unknownL = MANOR_LOCATIONS.map((c) => c.id).filter((id) => !known.has(id));

    // If AI has narrowed down to exactly 1 suspect, 1 weapon, and 1 location, accuse!
    if (unknownS.length === 1 && unknownW.length === 1 && unknownL.length === 1) {
      const role = this.rolesBySeat[aiSeat];
      const minRound = this.mode === 'team' ? 4 : 5;
      const canAccuseNow =
        !this.rolesOn || role !== 'accomplice' || this.round >= minRound;
      if (canAccuseNow) {
        this.accuse(unknownS[0], unknownW[0], unknownL[0]);
        return;
      }
    }

    // Smart AI Role Power usage before suggesting
    if (this.rolesOn) {
      const role = this.rolesBySeat[aiSeat];
      const usage = this.usedBySeat[aiSeat] ?? { power: false, lie: false, lastRound: 0 };
      const aliveOthers = Array.from({ length: this.seatCount }, (_, i) => i).filter(
        (s) => s !== aiSeat && !this.eliminatedSeats.includes(s)
      );
      const catsRanked: Array<{ cat: CardCategory; count: number }> = [
        { cat: 'suspect' as const, count: unknownS.length },
        { cat: 'weapon' as const, count: unknownW.length },
        { cat: 'location' as const, count: unknownL.length },
      ].sort((a, b) => b.count - a.count);
      const bestCat = catsRanked[0].cat;

      if (role === 'detective' && usage.lastRound !== this.round && aliveOthers.length > 0) {
        const target = aliveOthers[Math.floor(Math.random() * aliveOthers.length)];
        const okPower = this.useRolePower(target, bestCat);
        if (okPower && this.pending) {
          return;
        }
      } else if (role === 'reporter' && !usage.power && this.round >= 2 && aliveOthers.length > 0) {
        const target = aliveOthers[Math.floor(Math.random() * aliveOthers.length)];
        this.useRolePower(target, bestCat);
      } else if (
        role === 'innocent' &&
        !usage.power &&
        unknownS.length + unknownW.length + unknownL.length > 5
      ) {
        this.useRolePower();
      } else if (role === 'police' && !usage.power && this.round >= 3) {
        const suspectLiar = aliveOthers.find((s) => this.usedBySeat[s]?.lie);
        if (suspectLiar !== undefined) {
          this.useRolePower(suspectLiar);
          return;
        }
      }
    }

    const pickFrom = (preferred: string[], fallback: readonly { id: string }[]): string => {
      const pool = preferred.length > 0 ? preferred : fallback.map((c) => c.id);
      return pool[Math.floor(Math.random() * pool.length)];
    };

    if (!this.aiRecentTriplets[aiSeat]) {
      this.aiRecentTriplets[aiSeat] = new Set<string>();
    }
    const seenTriplets = this.aiRecentTriplets[aiSeat];
    let s = pickFrom(unknownS, MANOR_SUSPECTS);
    let w = pickFrom(unknownW, MANOR_WEAPONS);
    let l = pickFrom(unknownL, MANOR_LOCATIONS);
    for (let attempt = 0; attempt < 10; attempt++) {
      const key = `${s}|${w}|${l}`;
      if (!seenTriplets.has(key)) {
        seenTriplets.add(key);
        break;
      }
      s = pickFrom(unknownS, MANOR_SUSPECTS);
      w = pickFrom(unknownW, MANOR_WEAPONS);
      l = pickFrom(unknownL, MANOR_LOCATIONS);
    }
    seenTriplets.add(`${s}|${w}|${l}`);

    const ok = this.suggest(s, w, l);
    if (!ok) {
      this.endTurn();
    }
  }

  private notifyListenersOnly(): void {
    const snapshot = this.getSnapshot();
    for (const listener of this.listeners) {
      listener(snapshot);
    }
  }

  private notify(): void {
    this.notifyListenersOnly();
    this.scheduleAiIfNeeded();
  }

  public getSnapshot(): BoardStateSnapshot {
    const secretsCopy: Record<number, string[]> = {};
    for (const [k, v] of Object.entries(this.secretsBySeat)) {
      secretsCopy[Number(k)] = [...v];
    }

    const seenCopy: Record<number, SeenCardRecord[]> = {};
    for (const [k, v] of Object.entries(this.seenBySeat)) {
      seenCopy[Number(k)] = v.map((r) => ({ ...r }));
    }

    const notesCopy: Record<number, string[]> = {};
    for (const [k, v] of Object.entries(this.notesBySeat)) {
      notesCopy[Number(k)] = [...v];
    }

    const usedCopy: Record<number, SeatUsageState> = {};
    for (const [k, v] of Object.entries(this.usedBySeat)) {
      usedCopy[Number(k)] = { ...v };
    }

    const nbMarksCopy: Record<number, Record<string, NotebookMark>> = {};
    for (const [k, v] of Object.entries(this.nbMarksBySeat)) {
      nbMarksCopy[Number(k)] = { ...v };
    }

    return {
      phase: this.phase,
      roomCode: this.roomCode,
      playerNames: [...this.playerNames],
      hostSeat: this.hostSeat,
      lang: this.lang,
      log: this.log.map((entry) => ({ ...entry })),
      nbMarksBySeat: nbMarksCopy,
      localSeat: this.localSeat,
      seatCount: this.seatCount,
      activeSeat: this.activeSeat,
      turnNumber: this.turnNumber,
      turnTimeLeft: this.turnTimeLeft,
      turnTimeMax: this.turnTimeMax,
      round: this.round,
      maxRounds: this.maxRounds,
      mode: this.mode,
      rolesOn: this.rolesOn,
      rolesBySeat: { ...this.rolesBySeat },
      secretsBySeat: secretsCopy,
      seenBySeat: seenCopy,
      notesBySeat: notesCopy,
      usedBySeat: usedCopy,
      pending: this.pending
        ? {
            ...this.pending,
            checkedSeats: [...this.pending.checkedSeats],
            matchCardKeys: [...this.pending.matchCardKeys],
          }
        : null,
      suggestsThisTurn: this.suggestsThisTurn,
      maxSuggestsThisTurn: this.maxSuggestsThisTurn,
      cards: this.cards.map((c) => ({ ...c })),
      slots: this.slots.map((s) => ({
        ...s,
        position: { ...s.position },
      })),
      selectedCardId: this.selectedCardId,
      gameStatus: this.gameStatus,
      winnerMessage: this.winnerMessage,
      eliminatedSeats: [...this.eliminatedSeats],
      lastClueMessage: this.lastClueMessage,
      revealedSolution: this.revealedSolution ? { ...this.revealedSolution } : null,
      lastAnimation: this.lastAnimation ? { ...this.lastAnimation } : null,
      selectedHypothesis: { ...this.selectedHypothesis },
      notebookOpen: this.notebookOpen,
      povMode: this.povMode,
      gunBulletsLeft: this.gunBulletsLeft,
      gunAiming: this.gunAiming,
      misfiresBySeat: { ...this.misfiresBySeat },
      gunCooldownUntilRound: { ...this.gunCooldownUntilRound },
    };
  }

  public setRuleHooks(hooks: GameRuleHooks): void {
    this.ruleHooks = { ...hooks };
  }

  public setLang(_lang: LangMode): void {
    this.lang = 'en';
    this.notify();
  }

  public createRoom(hostName: string): void {
    const cleanHost = hostName.trim().slice(0, 16) || 'Detective 1';
    this.roomCode = generateRoomCode();
    this.hostSeat = 0;
    this.playerNames = [cleanHost, 'Detective 2', 'Detective 3', 'Detective 4'];
    this.seatCount = this.playerNames.length;
    this.rolesSetting = true;
    this.rolesOn = this.seatCount >= 3;
    this.mode = 'team';
    this.maxRounds = 8;
    this.phase = 'lobby';
    this.slots = this.generateCircularSlots(this.seatCount);
    this.cards = [];
    this.log = [];
    this.notify();
  }

  public joinRoom(code: string, name: string): void {
    const cleanCode =
      code
        .toUpperCase()
        .replace(/[^A-Z]/g, '')
        .slice(0, 4) || generateRoomCode();
    const cleanName = name.trim().slice(0, 16) || 'Guest';
    this.roomCode = cleanCode;
    this.hostSeat = 0;
    this.playerNames = ['Host', cleanName, 'Detective 3', 'Detective 4'];
    this.seatCount = this.playerNames.length;
    this.rolesSetting = true;
    this.rolesOn = this.seatCount >= 3;
    this.phase = 'lobby';
    this.slots = this.generateCircularSlots(this.seatCount);
    this.cards = [];
    this.log = [];
    this.notify();
  }

  public addLobbyPlayer(name: string): boolean {
    if (this.playerNames.length >= 6) return false;
    const clean = name.trim().slice(0, 16) || `Detective ${this.playerNames.length + 1}`;
    this.playerNames.push(clean);
    this.seatCount = this.playerNames.length;
    this.rolesOn = this.rolesSetting && this.seatCount >= 3;
    this.slots = this.generateCircularSlots(this.seatCount);
    this.notify();
    return true;
  }

  public removeLobbyPlayer(seatIndex: number): boolean {
    if (this.playerNames.length <= 2) return false;
    if (seatIndex === this.hostSeat || seatIndex < 0 || seatIndex >= this.playerNames.length) {
      return false;
    }
    this.playerNames.splice(seatIndex, 1);
    this.seatCount = this.playerNames.length;
    this.rolesOn = this.rolesSetting && this.seatCount >= 3;
    this.slots = this.generateCircularSlots(this.seatCount);
    this.notify();
    return true;
  }

  public updateSettings(opts: {
    mode?: GameMode;
    rolesOn?: boolean;
    maxRounds?: number;
  }): void {
    if (opts.mode !== undefined) {
      this.mode = opts.mode;
    }
    if (opts.rolesOn !== undefined) {
      this.rolesSetting = opts.rolesOn;
    }
    if (opts.maxRounds !== undefined && !Number.isNaN(opts.maxRounds)) {
      this.maxRounds = Math.max(4, Math.min(20, Math.round(opts.maxRounds)));
    }
    this.rolesOn = this.rolesSetting && this.seatCount >= 3;
    this.notify();
  }

  public startGame(): void {
    this.phase = 'play';
    this.resetBoard(this.playerNames.length, this.mode);
  }

  public backToLobby(): void {
    this.clearAiTimer();
    this.clearTurnTimer();
    this.phase = 'lobby';
    this.pending = null;
    this.cards = [];
    this.lastAnimation = null;
    this.selectedHypothesis = { s: null, w: null, l: null };
    this.aiRecentTriplets = {};
    this.notebookOpen = false;
    this.povMode = 'table';
    this.gunAiming = false;
    this.notify();
  }

  public leaveToMenu(): void {
    this.clearAiTimer();
    this.clearTurnTimer();
    this.phase = 'menu';
    this.roomCode = '';
    this.pending = null;
    this.cards = [];
    this.log = [];
    this.lastAnimation = null;
    this.selectedHypothesis = { s: null, w: null, l: null };
    this.aiRecentTriplets = {};
    this.notebookOpen = false;
    this.povMode = 'table';
    this.gunAiming = false;
    this.notify();
  }

  public toggleGunAim(): boolean {
    if (
      this.phase !== 'play' ||
      this.gameStatus !== 'playing' ||
      this.activeSeat !== this.localSeat ||
      this.pending ||
      this.povMode !== 'table' ||
      this.gunBulletsLeft <= 0 ||
      this.eliminatedSeats.includes(this.localSeat)
    ) {
      return false;
    }
    const cooldownUntil = this.gunCooldownUntilRound[this.localSeat] ?? 0;
    if (this.round < cooldownUntil) {
      this.lastClueMessage = `Revolver is on cooldown until Round ${cooldownUntil}.`;
      this.notify();
      return false;
    }
    this.gunAiming = !this.gunAiming;
    this.notify();
    return true;
  }

  public shootPlayer(targetSeat: number): boolean {
    if (
      this.phase !== 'play' ||
      this.gameStatus !== 'playing' ||
      this.pending ||
      this.gunBulletsLeft <= 0 ||
      this.eliminatedSeats.includes(this.activeSeat)
    ) {
      return false;
    }
    if (
      targetSeat === this.activeSeat ||
      targetSeat < 0 ||
      targetSeat >= this.seatCount ||
      this.eliminatedSeats.includes(targetSeat)
    ) {
      return false;
    }
    const cooldownUntil = this.gunCooldownUntilRound[this.activeSeat] ?? 0;
    if (this.round < cooldownUntil) {
      this.lastClueMessage = `Revolver is on cooldown until Round ${cooldownUntil}.`;
      this.notify();
      return false;
    }

    this.gunBulletsLeft -= 1;
    this.gunAiming = false;

    const hitAccomplice =
      this.rolesOn && this.rolesBySeat[targetSeat] === 'accomplice';

    if (hitAccomplice) {
      this.lastAnimation = {
        id: ++this.animCounter,
        kind: 'gunshot',
        shooterSeat: this.activeSeat,
        targetSeat,
        hitAccomplice: true,
        misfireEliminated: false,
      };
      this.eliminatedSeats.push(targetSeat);
      if (this.mode === 'team') {
        const msg = `BANG! ${this.playerName(this.activeSeat)} shot ${this.playerName(targetSeat)} (the Accomplice)! The Good team wins!`;
        this.finishGame(msg, msg);
      } else {
        const msg = `BANG! ${this.playerName(this.activeSeat)} shot ${this.playerName(targetSeat)} (the Accomplice)!`;
        this.pushLog(msg, msg);
        this.lastClueMessage = msg;
        if (!this.checkEndCondition()) {
          this.advanceTurnInternal();
        }
      }
      this.notify();
      return true;
    }

    // Wrong-Target Punish Mechanic
    const misfires = (this.misfiresBySeat[this.activeSeat] ?? 0) + 1;
    this.misfiresBySeat[this.activeSeat] = misfires;
    this.gunCooldownUntilRound[this.activeSeat] = this.round + 1;

    // Punish 1: Public Card Leak from shooter's hand to all alive seats
    const shooterHand = this.cards.filter(
      (c) => !c.isSecretTarget && c.ownerSeat === this.activeSeat
    );
    let leakedLabel = 'nothing';
    if (shooterHand.length > 0) {
      const unshown = shooterHand.filter((c) => {
        for (let s = 0; s < this.seatCount; s++) {
          if (s === this.activeSeat || this.eliminatedSeats.includes(s)) continue;
          const seenList = this.seenBySeat[s] ?? [];
          if (!seenList.some((r) => r.cardKey === c.cardKey)) {
            return true;
          }
        }
        return false;
      });
      const pool = unshown.length > 0 ? unshown : shooterHand;
      const leaked = pool[Math.floor(Math.random() * pool.length)];
      leakedLabel = cardEn(leaked.cardKey);

      for (let s = 0; s < this.seatCount; s++) {
        if (s === this.activeSeat) continue;
        if (!this.seenBySeat[s]) this.seenBySeat[s] = [];
        if (!this.seenBySeat[s].some((r) => r.cardKey === leaked.cardKey)) {
          this.seenBySeat[s].push({
            bySeat: this.activeSeat,
            cardKey: leaked.cardKey,
            kind: 'reveal',
          });
        }
      }
    }

    const misfireEliminated = misfires >= 2;
    this.lastAnimation = {
      id: ++this.animCounter,
      kind: 'gunshot',
      shooterSeat: this.activeSeat,
      targetSeat,
      hitAccomplice: false,
      misfireEliminated,
    };

    const misfireMsg = `Misfire! ${this.playerName(this.activeSeat)} shot an innocent and leaked ${leakedLabel} to everyone!`;
    this.pushLog(misfireMsg, misfireMsg);

    if (misfireEliminated) {
      this.eliminatedSeats.push(this.activeSeat);
      const elimMsg = `2nd Misfire! ${this.playerName(this.activeSeat)} is eliminated!`;
      this.pushLog(elimMsg, elimMsg);
      this.lastClueMessage = `Misfire! ${this.playerName(this.activeSeat)} leaked ${leakedLabel} and is ELIMINATED!`;
      if (this.checkEndCondition()) {
        this.notify();
        return true;
      }
    } else {
      this.lastClueMessage = misfireMsg;
    }

    this.advanceTurnInternal();
    this.notify();
    return true;
  }

  public setPovMode(mode: PovMode): void {
    if (this.phase !== 'play') return;
    if (this.povMode === mode) return;
    this.povMode = mode;
    this.notify();
  }

  public togglePovMode(): void {
    if (this.phase !== 'play') return;
    this.povMode = this.povMode === 'table' ? 'board' : 'table';
    this.notify();
  }

  public pickHypothesisCard(cat: CardCategory, cardKey: string): void {
    if (this.phase !== 'play' || this.gameStatus === 'won') return;
    const key = cat === 'suspect' ? 's' : cat === 'weapon' ? 'w' : 'l';
    this.selectedHypothesis[key] =
      this.selectedHypothesis[key] === cardKey ? null : cardKey;
    this.notify();
  }

  public toggleNotebook(): void {
    if (this.phase !== 'play') return;
    this.notebookOpen = !this.notebookOpen;
    this.notify();
  }

  public setNotebookOpen(open: boolean): void {
    if (this.phase !== 'play') return;
    this.notebookOpen = open;
    this.notify();
  }

  public cycleNotebookMark(cardKey: string): void {
    const order: NotebookMark[] = ['', 'x', 'q', 'v'];
    const seatMarks = this.nbMarksBySeat[this.localSeat] ?? {};
    const current = seatMarks[cardKey] ?? '';
    const next = order[(order.indexOf(current) + 1) % order.length];
    seatMarks[cardKey] = next;
    this.nbMarksBySeat[this.localSeat] = seatMarks;
    this.notify();
  }

  public setGameMode(mode: GameMode): void {
    this.mode = mode;
    if (this.phase === 'play') {
      this.resetBoard(this.seatCount, mode);
    } else {
      this.notify();
    }
  }

  public resetBoard(newSeatCount?: number, newMode?: GameMode): void {
    if (newSeatCount !== undefined) {
      this.seatCount = this.clampSeatCount(newSeatCount);
      while (this.playerNames.length < this.seatCount) {
        this.playerNames.push(`Detective ${this.playerNames.length + 1}`);
      }
      if (this.playerNames.length > this.seatCount) {
        this.playerNames = this.playerNames.slice(0, this.seatCount);
      }
    }
    if (newMode !== undefined) {
      this.mode = newMode;
    }

    this.activeSeat = 0;
    this.turnNumber = 1;
    this.turnTimeLeft = this.turnTimeMax;
    this.round = 1;
    this.rolesOn = this.rolesSetting && this.seatCount >= 3;
    this.rolesBySeat = {};
    this.secretsBySeat = {};
    this.seenBySeat = {};
    this.notesBySeat = {};
    this.usedBySeat = {};
    this.nbMarksBySeat = {};
    this.pending = null;
    this.pendingSearchOrder = [];
    this.pendingSearchPos = 0;
    this.suggestsThisTurn = 0;
    this.maxSuggestsThisTurn = 1;
    this.selectedCardId = null;
    this.gameStatus = 'playing';
    this.winnerMessage = null;
    this.eliminatedSeats = [];
    this.lastClueMessage = null;
    this.revealedSolution = null;
    this.lastAnimation = null;
    this.selectedHypothesis = { s: null, w: null, l: null };
    this.notebookOpen = false;
    this.povMode = 'table';
    this.gunBulletsLeft = 3;
    this.gunAiming = false;
    this.misfiresBySeat = {};
    this.gunCooldownUntilRound = {};
    this.log = [];

    this.slots = this.generateCircularSlots(this.seatCount);

    const sPick = MANOR_SUSPECTS[Math.floor(Math.random() * MANOR_SUSPECTS.length)];
    const wPick = MANOR_WEAPONS[Math.floor(Math.random() * MANOR_WEAPONS.length)];
    const lPick = MANOR_LOCATIONS[Math.floor(Math.random() * MANOR_LOCATIONS.length)];
    this.solution = { s: sPick.id, w: wPick.id, l: lPick.id };

    const solutionKeys = [this.solution.s, this.solution.w, this.solution.l];
    const cards: CardData[] = [];

    solutionKeys.forEach((key, idx) => {
      const def = MANOR_CARD_BY_KEY[key];
      const slot = this.slots.find((s) => s.zone === 'center' && s.slotIndex === idx);
      const card: CardData = {
        id: `secret-${key}`,
        cardKey: key,
        category: def.category,
        label: def.label,
        faceUp: false,
        ownerSeat: null,
        zone: 'center',
        slotIndex: idx,
        color: CATEGORY_COLORS[def.category],
        isSecretTarget: true,
      };
      cards.push(card);
      if (slot) {
        slot.occupiedByCardId = card.id;
      }
    });

    const shuffledRoles = shuffleArray(ROLE_ORDER.slice(0, this.seatCount));
    for (let seat = 0; seat < this.seatCount; seat++) {
      this.seenBySeat[seat] = [];
      this.notesBySeat[seat] = [];
      this.usedBySeat[seat] = { power: false, lie: false, retry: false };
      this.nbMarksBySeat[seat] = {};
      this.misfiresBySeat[seat] = 0;
      this.gunCooldownUntilRound[seat] = 0;
      if (this.rolesOn) {
        const role = shuffledRoles[seat];
        this.rolesBySeat[seat] = role;
        if (role === 'witness') {
          this.secretsBySeat[seat] = [this.solution.l];
        } else if (role === 'accomplice') {
          this.secretsBySeat[seat] = [this.solution.s, this.solution.w];
        } else {
          this.secretsBySeat[seat] = [];
        }
      } else {
        this.rolesBySeat[seat] = 'innocent';
        this.secretsBySeat[seat] = [];
      }
    }

    const remainingDefs = shuffleArray(
      ALL_MANOR_CARDS.filter((c) => !solutionKeys.includes(c.id))
    );
    const handCountBySeat: Record<number, number> = {};
    for (let seat = 0; seat < this.seatCount; seat++) {
      handCountBySeat[seat] = 0;
    }

    remainingDefs.forEach((def, idx) => {
      const seat = idx % this.seatCount;
      const slotIndex = handCountBySeat[seat];
      handCountBySeat[seat] = slotIndex + 1;

      const handSlot = this.slots.find(
        (s) => s.zone === 'hand' && s.seatIndex === seat && s.slotIndex === slotIndex
      );

      const card: CardData = {
        id: `card-${def.id}`,
        cardKey: def.id,
        category: def.category,
        label: def.label,
        faceUp: seat === this.localSeat,
        ownerSeat: seat,
        zone: 'hand',
        slotIndex,
        color: CATEGORY_COLORS[def.category],
        isSecretTarget: false,
      };
      cards.push(card);
      if (handSlot) {
        handSlot.occupiedByCardId = card.id;
      }
    });

    this.cards = cards;
    const startMsg = `New game with ${this.seatCount} players, ${this.rolesOn ? (this.mode === 'team' ? 'Team mode' : 'Free-for-all') : 'no roles'}. ${this.playerName(0)} goes first.`;
    this.pushLog(startMsg, startMsg);
    if (this.phase === 'play') {
      this.startTurnTimer();
    }
    this.notify();
  }

  private generateCircularSlots(seatCount: number): BoardSlot[] {
    const slots: BoardSlot[] = [];

    slots.push({
      id: 'deck-0',
      zone: 'deck',
      seatIndex: null,
      slotIndex: 0,
      position: { x: -1.35, y: 0.04, z: 0 },
      rotationY: 0,
      occupiedByCardId: null,
    });

    slots.push({
      id: 'discard-0',
      zone: 'discard',
      seatIndex: null,
      slotIndex: 0,
      position: { x: 1.35, y: 0.04, z: 0 },
      rotationY: 0,
      occupiedByCardId: null,
    });

    const centerCount = 3;
    const centerRadius = 1.9;
    for (let i = 0; i < centerCount; i++) {
      const angle = (i / centerCount) * Math.PI * 2;
      slots.push({
        id: `center-${i}`,
        zone: 'center',
        seatIndex: null,
        slotIndex: i,
        position: {
          x: Math.sin(angle) * centerRadius,
          y: 0.04,
          z: Math.cos(angle) * centerRadius,
        },
        rotationY: angle,
        occupiedByCardId: null,
      });
    }

    const sectorSpan = (Math.PI * 2) / seatCount;
    const boardRadius = 3.95;
    const handRadius = 5.95;
    const handSlotsPerSeat = Math.max(5, Math.ceil(18 / seatCount));

    for (let seat = 0; seat < seatCount; seat++) {
      const seatAngle = seat * sectorSpan;

      const boardArcStep = Math.min(0.32, sectorSpan * 0.22);
      const boardHalf = (BOARD_SLOTS_PER_SEAT - 1) / 2;
      for (let i = 0; i < BOARD_SLOTS_PER_SEAT; i++) {
        const angle = seatAngle + (i - boardHalf) * boardArcStep;
        slots.push({
          id: `board_slot-${seat}-${i}`,
          zone: 'board_slot',
          seatIndex: seat,
          slotIndex: i,
          position: {
            x: Math.sin(angle) * boardRadius,
            y: 0.04,
            z: Math.cos(angle) * boardRadius,
          },
          rotationY: angle,
          occupiedByCardId: null,
        });
      }

      const handArcStep = Math.min(0.18, (sectorSpan * 0.72) / handSlotsPerSeat);
      const handHalf = (handSlotsPerSeat - 1) / 2;
      for (let i = 0; i < handSlotsPerSeat; i++) {
        const angle = seatAngle + (i - handHalf) * handArcStep;
        slots.push({
          id: `hand-${seat}-${i}`,
          zone: 'hand',
          seatIndex: seat,
          slotIndex: i,
          position: {
            x: Math.sin(angle) * handRadius,
            y: 0.05,
            z: Math.cos(angle) * handRadius,
          },
          rotationY: angle,
          occupiedByCardId: null,
        });
      }
    }

    return slots;
  }

  public selectCard(cardId: string | null): void {
    if (this.gameStatus === 'won' || this.phase !== 'play') return;
    if (cardId !== null) {
      const card = this.cards.find((c) => c.id === cardId);
      if (!card || card.isSecretTarget) return;
    }
    this.selectedCardId = this.selectedCardId === cardId ? null : cardId;
    this.notify();
  }

  public flipSelectedCard(): boolean {
    if (!this.selectedCardId || this.gameStatus === 'won' || this.phase !== 'play') {
      return false;
    }
    const card = this.cards.find((c) => c.id === this.selectedCardId);
    if (!card || card.isSecretTarget) return false;
    card.faceUp = !card.faceUp;
    this.notify();
    return true;
  }

  public getValidTargetSlotIds(_cardId: string): string[] {
    return [];
  }

  public suggest(s: string, w: string, l: string): boolean {
    if (this.phase !== 'play' || this.gameStatus === 'won' || this.pending) return false;
    if (this.eliminatedSeats.includes(this.activeSeat)) return false;
    if (this.suggestsThisTurn >= this.maxSuggestsThisTurn) {
      this.povMode = 'table';
      this.lastClueMessage = 'No suggestions left this turn.';
      this.notify();
      return false;
    }
    if (!MANOR_CARD_BY_KEY[s] || !MANOR_CARD_BY_KEY[w] || !MANOR_CARD_BY_KEY[l]) {
      return false;
    }

    this.suggestsThisTurn += 1;
    this.povMode = 'table';
    this.lastAnimation = {
      id: ++this.animCounter,
      kind: 'suggest',
      seat: this.activeSeat,
      cardKeys: [s, w, l],
    };
    const suggestMsg = `${this.playerName(this.activeSeat)} suggests: ${cardEn(s)} · ${cardEn(w)} · ${cardEn(l)}`;
    this.pushLog(suggestMsg, suggestMsg);

    const order: number[] = [];
    for (let k = 1; k < this.seatCount; k++) {
      order.push((this.activeSeat + k) % this.seatCount);
    }
    this.pendingSearchOrder = order;
    this.pendingSearchPos = 0;

    const firstSeat = order[0] ?? null;
    this.pending = {
      kind: 'suggest',
      suggester: this.activeSeat,
      disprover: null,
      checkingSeat: firstSeat,
      checkedSeats: [],
      s,
      w,
      l,
      matchCardKeys: [],
      canLie: false,
    };

    if (firstSeat !== null) {
      this.lastClueMessage = `${this.playerName(this.activeSeat)} suggested ${cardEn(s)} · ${cardEn(w)} · ${cardEn(l)} — Checking ${this.playerName(firstSeat)}...`;
    } else {
      this.pending = null;
      this.lastClueMessage = `${this.playerName(this.activeSeat)} suggested ${cardEn(s)} · ${cardEn(w)} · ${cardEn(l)} — Nobody could disprove!`;
    }

    this.notify();
    return true;
  }

  public disproveWithCard(cardKey: string): boolean {
    if (!this.pending || this.pending.disprover === null) return false;
    if (!this.pending.matchCardKeys.includes(cardKey)) return false;

    const { suggester, disprover, kind } = this.pending;
    if (!this.seenBySeat[suggester]) {
      this.seenBySeat[suggester] = [];
    }
    this.seenBySeat[suggester].push({
      bySeat: disprover,
      cardKey,
      kind,
    });

    this.lastAnimation = {
      id: ++this.animCounter,
      kind: 'show',
      fromSeat: disprover,
      toSeat: suggester,
      cardKey,
      faceUpToLocal: suggester === this.localSeat || disprover === this.localSeat,
    };

    const showMsg = `${this.playerName(disprover)} secretly showed ${this.playerName(suggester)} a card.`;
    this.pushLog(showMsg, showMsg);
    this.lastClueMessage = `${this.playerName(disprover)} showed ${cardEn(cardKey)} to ${this.playerName(suggester)}.`;
    this.pending = null;
    this.notify();
    return true;
  }

  public withholdAsAccomplice(): boolean {
    if (
      !this.pending ||
      this.pending.kind !== 'suggest' ||
      !this.pending.canLie ||
      this.pending.disprover === null
    ) {
      return false;
    }

    const liar = this.pending.disprover;
    this.usedBySeat[liar].lie = true;
    this.pending.checkedSeats.push(liar);
    this.pending.disprover = null;
    this.pending.matchCardKeys = [];
    this.pending.canLie = false;
    this.pendingSearchPos += 1;

    const withholdMsg = `${this.playerName(liar)} says they have none.`;
    this.pushLog(withholdMsg, withholdMsg);

    if (this.pendingSearchPos < this.pendingSearchOrder.length) {
      const nextSeat = this.pendingSearchOrder[this.pendingSearchPos];
      this.pending.checkingSeat = nextSeat;
      this.lastClueMessage = `${this.playerName(liar)} withheld — Checking ${this.playerName(nextSeat)}...`;
    } else {
      this.pending = null;
      this.pushLog('Nobody could disprove the suggestion!', 'Nobody could disprove the suggestion!');
      this.lastClueMessage = `${this.playerName(liar)} withheld — Nobody could disprove!`;
    }

    this.notify();
    return true;
  }

  public accuse(s: string, w: string, l: string): boolean {
    if (this.phase !== 'play' || this.gameStatus === 'won' || this.pending) return false;
    if (this.eliminatedSeats.includes(this.activeSeat)) return false;
    if (!MANOR_CARD_BY_KEY[s] || !MANOR_CARD_BY_KEY[w] || !MANOR_CARD_BY_KEY[l]) {
      return false;
    }

    const role = this.rolesBySeat[this.activeSeat];
    if (this.rolesOn && role === 'accomplice') {
      const minRound = this.mode === 'team' ? 4 : 5;
      if (this.round < minRound) {
        this.povMode = 'table';
        this.lastClueMessage = `Accomplice can only seize the answer from Round ${minRound}!`;
        this.notify();
        return false;
      }
    }

    const accuseMsg = `${this.playerName(this.activeSeat)} accuses: ${cardEn(s)} · ${cardEn(w)} · ${cardEn(l)}`;
    this.pushLog(accuseMsg, accuseMsg);

    const isCorrect =
      s === this.solution.s && w === this.solution.w && l === this.solution.l;

    this.povMode = 'table';
    this.lastAnimation = {
      id: ++this.animCounter,
      kind: 'accuse',
      seat: this.activeSeat,
      cardKeys: [s, w, l],
      correct: isCorrect,
    };

    if (isCorrect) {
      let msgEn: string;
      if (this.rolesOn && this.mode === 'team' && role === 'accomplice') {
        msgEn = `${this.playerName(this.activeSeat)} is the Accomplice and seized the answer! The Bad team wins!`;
      } else if (this.rolesOn && this.mode === 'team') {
        msgEn = `${this.playerName(this.activeSeat)} is right! The Good team wins!`;
      } else {
        msgEn = `${this.playerName(this.activeSeat)} is right and wins!`;
      }
      this.finishGame(msgEn, msgEn);
      return true;
    }

    if (this.rolesOn && role === 'detective' && !this.usedBySeat[this.activeSeat].retry) {
      this.usedBySeat[this.activeSeat].retry = true;
      const retryMsg = `Wrong! Detective ${this.playerName(this.activeSeat)} survives (free retry used).`;
      this.pushLog(retryMsg, retryMsg);
      this.lastClueMessage = retryMsg;
      this.advanceTurnInternal();
      this.notify();
      return false;
    }

    this.eliminatedSeats.push(this.activeSeat);
    const elimMsg = `Wrong! ${this.playerName(this.activeSeat)} is eliminated (still shows cards when asked).`;
    this.pushLog(elimMsg, elimMsg);
    this.lastClueMessage = `Wrong accusation! ${this.playerName(this.activeSeat)} is eliminated.`;

    if (this.checkEndCondition()) {
      this.notify();
      return false;
    }

    this.advanceTurnInternal();
    this.notify();
    return false;
  }

  public useRolePower(targetSeat?: number, cat?: CardCategory): boolean {
    if (this.phase !== 'play' || this.gameStatus === 'won' || this.pending || !this.rolesOn) {
      return false;
    }
    if (this.eliminatedSeats.includes(this.activeSeat)) return false;

    const role = this.rolesBySeat[this.activeSeat];
    const usage = this.usedBySeat[this.activeSeat];

    if (role === 'detective') {
      if (usage.lastRound === this.round) {
        this.lastClueMessage = 'Detective already used Reveal this round.';
        this.notify();
        return false;
      }
      if (
        targetSeat === undefined ||
        targetSeat === this.activeSeat ||
        targetSeat < 0 ||
        targetSeat >= this.seatCount ||
        !cat
      ) {
        return false;
      }
      usage.lastRound = this.round;
      const catL = CATEGORY_LABELS[cat];
      const detMsg = `${this.playerName(this.activeSeat)} (${MANOR_ROLES.detective.en}) makes ${this.playerName(targetSeat)} show 1 ${catL.en} card.`;
      this.pushLog(detMsg, detMsg);

      const matchKeys = this.cards
        .filter((c) => !c.isSecretTarget && c.ownerSeat === targetSeat && c.category === cat)
        .map((c) => c.cardKey);

      if (matchKeys.length === 0) {
        this.notesBySeat[this.activeSeat].push(
          `${this.playerName(targetSeat)} holds no ${cat} cards.`
        );
        this.lastClueMessage = `Detective checked ${this.playerName(targetSeat)}: 0 ${cat} cards.`;
        this.notify();
        return true;
      }

      this.pending = {
        kind: 'reveal',
        suggester: this.activeSeat,
        disprover: targetSeat,
        checkingSeat: null,
        checkedSeats: [],
        cat,
        matchCardKeys: matchKeys,
        canLie: false,
      };
      this.lastClueMessage = `Detective demands ${this.playerName(targetSeat)} reveal a ${cat} card.`;
      this.notify();
      return true;
    }

    if (usage.power) {
      this.lastClueMessage = 'You already used your role power this game.';
      this.notify();
      return false;
    }

    if (role === 'police') {
      if (
        targetSeat === undefined ||
        targetSeat === this.activeSeat ||
        targetSeat < 0 ||
        targetSeat >= this.seatCount ||
        this.eliminatedSeats.includes(targetSeat)
      ) {
        return false;
      }
      usage.power = true;
      const arrestMsg = `${this.playerName(this.activeSeat)} (Inspector) arrests ${this.playerName(targetSeat)}!`;
      this.pushLog(arrestMsg, arrestMsg);

      if (this.rolesBySeat[targetSeat] === 'accomplice') {
        const msgEn =
          this.mode === 'team'
            ? `${this.playerName(targetSeat)} is the Accomplice! Inspector ${this.playerName(this.activeSeat)} made the arrest and the Good team wins!`
            : `${this.playerName(targetSeat)} is the Accomplice! Inspector ${this.playerName(this.activeSeat)} wins alone!`;
        this.finishGame(msgEn, msgEn);
        return true;
      }

      this.eliminatedSeats.push(this.activeSeat);
      const wrongArrestMsg = `${this.playerName(targetSeat)} is innocent! Inspector ${this.playerName(this.activeSeat)} arrested the wrong person and is out.`;
      this.pushLog(wrongArrestMsg, wrongArrestMsg);
      this.lastClueMessage = `${this.playerName(targetSeat)} is innocent! Inspector ${this.playerName(this.activeSeat)} is eliminated.`;
      if (this.checkEndCondition()) {
        this.notify();
        return true;
      }
      this.advanceTurnInternal();
      this.notify();
      return true;
    }

    if (role === 'reporter') {
      if (
        targetSeat === undefined ||
        targetSeat === this.activeSeat ||
        targetSeat < 0 ||
        targetSeat >= this.seatCount ||
        !cat
      ) {
        return false;
      }
      usage.power = true;
      const catL = CATEGORY_LABELS[cat];
      const count = this.cards.filter(
        (c) => !c.isSecretTarget && c.ownerSeat === targetSeat && c.category === cat
      ).length;
      this.notesBySeat[this.activeSeat].push(
        `${this.playerName(targetSeat)} holds ${count} ${cat} card(s).`
      );
      const repMsg = `${this.playerName(this.activeSeat)} (Reporter) asks ${this.playerName(targetSeat)} about ${catL.en} cards.`;
      this.pushLog(repMsg, repMsg);
      this.lastClueMessage = `Reporter learned ${this.playerName(targetSeat)} has ${count} ${cat} card(s).`;
      this.notify();
      return true;
    }

    if (role === 'innocent') {
      usage.power = true;
      this.maxSuggestsThisTurn += 1;
      const innMsg = `${this.playerName(this.activeSeat)} (Bystander) may make a second suggestion this turn.`;
      this.pushLog(innMsg, innMsg);
      this.lastClueMessage = `${this.playerName(this.activeSeat)} gained +1 Suggest this turn!`;
      this.notify();
      return true;
    }

    return false;
  }

  private checkEndCondition(): boolean {
    const alive = Array.from({ length: this.seatCount }, (_, i) => i).filter(
      (s) => !this.eliminatedSeats.includes(s)
    );

    if (this.rolesOn && this.mode === 'team') {
      const goodAlive = alive.filter((s) => TEAM_BY_ROLE[this.rolesBySeat[s]] === 'good');
      const badAlive = alive.filter((s) => TEAM_BY_ROLE[this.rolesBySeat[s]] === 'bad');
      if (goodAlive.length === 0) {
        const msg = 'All Good players are out. The Accomplice wins!';
        this.finishGame(msg, msg);
        return true;
      }
      if (badAlive.length === 0) {
        const msg = 'The Accomplice is out. The Good team wins!';
        this.finishGame(msg, msg);
        return true;
      }
    } else {
      if (alive.length === 1) {
        const msg = `${this.playerName(alive[0])} is the last one standing and wins!`;
        this.finishGame(msg, msg);
        return true;
      }
      if (alive.length === 0) {
        const msg = 'Everyone is out. Nobody wins.';
        this.finishGame(msg, msg);
        return true;
      }
    }
    return false;
  }

  private finishGame(msgVi: string, msgEn: string): void {
    this.clearAiTimer();
    this.clearTurnTimer();
    this.gameStatus = 'won';
    this.gunAiming = false;
    this.winnerMessage = msgEn;
    this.lastClueMessage = msgEn;
    this.pending = null;
    this.revealedSolution = { ...this.solution };
    for (const card of this.cards) {
      if (card.isSecretTarget) {
        card.faceUp = true;
      }
    }
    this.pushLog(`🏁 ${msgVi}`, `🏁 ${msgEn}`);
  }

  private advanceTurnInternal(): void {
    if (this.gameStatus === 'won') return;

    let next = this.activeSeat;
    let wrapped = false;
    for (let k = 0; k < this.seatCount; k++) {
      next = (next + 1) % this.seatCount;
      if (next === 0) wrapped = true;
      if (!this.eliminatedSeats.includes(next)) break;
    }

    this.activeSeat = next;
    this.turnNumber += 1;
    this.turnTimeLeft = this.turnTimeMax;
    this.gunAiming = false;
    this.suggestsThisTurn = 0;
    this.maxSuggestsThisTurn = 1;
    this.selectedCardId = null;

    if (wrapped) {
      this.round += 1;
      if (this.round > this.maxRounds) {
        if (this.rolesOn && this.mode === 'team') {
          const msg = `${this.maxRounds} rounds passed with no correct accusation. The Accomplice wins!`;
          this.finishGame(msg, msg);
        } else {
          const msg = `${this.maxRounds} rounds passed. Nobody wins.`;
          this.finishGame(msg, msg);
        }
      }
    }
  }

  public endTurn(): void {
    if (this.phase !== 'play' || this.gameStatus === 'won' || this.pending) return;
    if (this.ruleHooks.onTurnEnd) {
      this.ruleHooks.onTurnEnd(this.activeSeat, this.getSnapshot());
    }
    this.advanceTurnInternal();
    this.notify();
  }
}
