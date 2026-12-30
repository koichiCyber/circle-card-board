import {
  INVESTIGATORS,
  ALL_MANOR_CARDS,
  MANOR_CARD_BY_KEY,
  MANOR_LOCATIONS,
  MANOR_SUSPECTS,
  MANOR_WEAPONS,
  type BoardSlot,
  type BoardStateSnapshot,
  type CategoryCount,
  type CardCategory,
  type CardData,
  type GameMode,
  type GamePhase,
  type GameRuleHooks,
  type LangMode,
  type HistoryEntry,
  type NotebookMark,
  type PendingDisprove,
  type PovMode,
  type RoleType,
  type SeatId,
  type SeatUsageState,
  type SeenCardRecord,
  type TableAnimationEvent,
} from '../types';

import { BALANCE } from './balance';
import { deduce, type Deduction } from './deduction';
import { accompliceMinRound, notebookMarkKey } from './evidence';
import { generateCircularSlots } from './slots';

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

const TURN_TIME_MAX = 30;

function shuffledCrew(): string[] {
  const names = INVESTIGATORS.map((p) => p.name);
  for (let i = names.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [names[i], names[j]] = [names[j], names[i]];
  }
  return names;
}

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

function cardEn(cardKey: string): string {
  return MANOR_CARD_BY_KEY[cardKey]?.en ?? cardKey;
}

export class BoardStateManager {
  public readonly localSeat = 0;
  /** Seats played by people. Everyone else is a bot. */
  private humans = new Set<number>([0]);
  /** Online the Accomplice decides to lie beforehand, so a pause cannot give the lie away. */
  private lieArmed = new Set<number>();
  /** Online only: seconds a person has to show a card. Null waits forever. */
  private readonly answerTimeMax: number | null;
  private answerTimeLeft = 0;
  private readonly onTurnTimeout?: (seat: number) => void;
  private aiTimer: ReturnType<typeof setTimeout> | null = null;
  private turnTimerId: ReturnType<typeof setInterval> | null = null;
  private timerPaused = false;

  public setTimerPaused(paused: boolean): void {
    this.timerPaused = paused;
  }
  private phase: GamePhase = 'menu';
  /** The bots' order at the table, shuffled for each room. */
  private crew: string[] = shuffledCrew();
  private roomsOpened = 0;
  private playerNames: string[] = ['Detective', ...this.crew.slice(0, 3)];
  private hostSeat = 0;
  private lang: LangMode = 'en';
  private history: HistoryEntry[] = [];
  private failedAccusations: Array<[string, string, string]> = [];
  private countsBySeat: Record<number, CategoryCount[]> = {};
  /** Seats publicly shown not to be the Accomplice (used a good role's power, cleared by an arrest or shot). */
  private clearedSeats = new Set<number>();
  private noticed = new Map<string, boolean>();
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
  private publicClue: string | null = null;
  /** Newer messages meant for one seat only. */
  private clueBySeat: Record<number, string> = {};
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

  constructor(
    seatCount = 4,
    mode: GameMode = 'team',
    online?: { answerSeconds: number; onTurnTimeout: (seat: number) => void }
  ) {
    this.answerTimeMax = online?.answerSeconds ?? null;
    this.onTurnTimeout = online?.onTurnTimeout;
    this.seatCount = this.clampSeatCount(seatCount);
    this.mode = mode;
    this.slots = generateCircularSlots(this.seatCount);
    this.initEmptySeatMaps();
  }

  private isBot(seat: number): boolean {
    return !this.humans.has(seat);
  }

  /** Says something to the whole table. */
  private set lastClueMessage(text: string | null) {
    this.publicClue = text;
    this.clueBySeat = {};
  }

  /** Says something to one player. Refusals go here too: they can give a role away. */
  private tell(seat: number, text: string): void {
    this.clueBySeat[seat] = text;
  }

  public clueFor(seat: number): string | null {
    return this.clueBySeat[seat] ?? this.publicClue;
  }

  /** Online: seats everyone and deals. */
  public startTable(opts: {
    names: string[];
    humanSeats: number[];
    mode: GameMode;
    rolesOn: boolean;
    maxRounds: number;
  }): void {
    this.playerNames = [...opts.names];
    this.humans = new Set(opts.humanSeats);
    this.lieArmed.clear();
    this.rolesSetting = opts.rolesOn;
    this.maxRounds = opts.maxRounds;
    this.phase = 'play';
    this.resetBoard(opts.names.length, opts.mode);
  }

  /** A bot takes the seat over, or its player comes back. */
  public setHuman(seat: number, human: boolean): void {
    if (this.humans.has(seat) === human) return;
    if (human) {
      this.humans.add(seat);
      // Coming back mid-turn must leave time to do something
      if (seat === this.activeSeat) this.turnTimeLeft = Math.max(10, this.turnTimeLeft);
      if (this.pending?.disprover === seat) this.answerTimeLeft = this.answerTimeMax ?? 0;
    } else {
      this.humans.delete(seat);
      this.lieArmed.delete(seat);
    }
    this.notify();
  }

  public armLie(seat: number, on: boolean): void {
    if (on && this.canLie(seat)) this.lieArmed.add(seat);
    else this.lieArmed.delete(seat);
    this.notifyListenersOnly();
  }

  public isLieArmed(seat: number): boolean {
    return this.lieArmed.has(seat);
  }

  public getAnswerTimeLeft(): number | null {
    const seat = this.pending?.disprover ?? null;
    return this.answerTimeMax !== null && seat !== null && !this.isBot(seat)
      ? this.answerTimeLeft
      : null;
  }

  private clampSeatCount(count: number): number {
    return Math.max(2, Math.min(6, Math.round(count)));
  }

  private playerName(seat: number): string {
    return this.playerNames[seat] || `Seat ${seat + 1}`;
  }

  private initEmptySeatMaps(): void {
    for (let seat = 0; seat < this.seatCount; seat++) {
      this.seenBySeat[seat] = this.seenBySeat[seat] ?? [];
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
      clearTimeout(this.aiTimer);
      this.aiTimer = null;
    }
  }

  private clearTurnTimer(): void {
    if (this.turnTimerId !== null) {
      clearInterval(this.turnTimerId);
      this.turnTimerId = null;
    }
  }

  private startTurnTimer(): void {
    this.clearTurnTimer();
    this.turnTimerId = setInterval(() => {
      if (this.phase !== 'play' || this.gameStatus !== 'playing') {
        return;
      }
      if (this.timerPaused) return;
      if (this.pending) {
        if (this.getAnswerTimeLeft() === null) return;
        this.answerTimeLeft -= 1;
        if (this.answerTimeLeft <= 0) this.showLeastRevealing();
        else this.notifyListenersOnly();
        return;
      }
      this.turnTimeLeft = Math.max(0, this.turnTimeLeft - 1);
      // Bots show the same clock, but they always finish on their own
      if (this.turnTimeLeft <= 0 && !this.isBot(this.activeSeat)) {
        const seat = this.activeSeat;
        this.tell(seat, 'Time ran out, so your turn ended.');
        this.endTurn();
        this.onTurnTimeout?.(seat);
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
      this.aiTimer = setTimeout(() => {
        this.aiTimer = null;
        this.stepSuggestChain();
      }, SUGGEST_STEP_DELAY_MS);
      return;
    }

    // Case 2: An AI seat (> 0) must disprove a pending suggestion/reveal
    if (
      this.pending &&
      this.pending.disprover !== null &&
      this.isBot(this.pending.disprover)
    ) {
      this.aiTimer = setTimeout(() => {
        this.aiTimer = null;
        if (
          this.phase !== 'play' ||
          this.gameStatus !== 'playing' ||
          !this.pending ||
          this.pending.disprover === null ||
          !this.isBot(this.pending.disprover)
        ) {
          return;
        }
        this.showLeastRevealing();
      }, AI_DISPROVE_DELAY_MS);
      return;
    }

    // Case 3: It is an AI seat's (> 0) turn and no pending disprove is active
    if (!this.pending && this.isBot(this.activeSeat)) {
      if (this.suggestsThisTurn < this.maxSuggestsThisTurn) {
        this.aiTimer = setTimeout(() => {
          this.aiTimer = null;
          if (
            this.phase !== 'play' ||
            this.gameStatus !== 'playing' ||
            this.pending ||
            !this.isBot(this.activeSeat)
          ) {
            return;
          }
          this.runAiTurnAction(this.activeSeat);
        }, AI_THINK_DELAY_MS);
      } else {
        this.aiTimer = setTimeout(() => {
          this.aiTimer = null;
          if (
            this.phase !== 'play' ||
            this.gameStatus !== 'playing' ||
            this.pending ||
            !this.isBot(this.activeSeat)
          ) {
            return;
          }
          // What the suggestion revealed may already settle the case
          if (!this.tryAiAccuse(this.activeSeat, this.thinkFor(this.activeSeat))) {
            this.endTurn();
          }
        }, AI_END_TURN_DELAY_MS);
      }
    }
  }

  /** Repeat a card this player has seen, else the one most others have seen. */
  private showLeastRevealing(): void {
    if (!this.pending || this.pending.disprover === null) return;
    const { matchCardKeys: keys, suggester, disprover: holder } = this.pending;
    const exposure = (key: string): number => {
      let score = Math.random();
      for (let s = 0; s < this.seatCount; s++) {
        if (this.hasSeen(s, key, holder)) score += s === suggester ? 100 : 1;
      }
      return score;
    };
    this.disproveWithCard(keys.reduce((a, b) => (exposure(b) > exposure(a) ? b : a)));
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

    // A lying bot must look exactly like a player who has nothing
    const lies = this.isBot(seat)
      ? this.aiWantsToLie(seat, matchKeys)
      : this.lieArmed.has(seat) && this.canLie(seat);
    if (matchKeys.length > 0 && lies) {
      this.usedBySeat[seat].lie = true;
      this.lieArmed.delete(seat);
      if (!this.isBot(seat)) this.tell(seat, 'You lied: the table heard that you have none.');
    } else if (matchKeys.length > 0) {
      this.pending.disprover = seat;
      this.pending.checkingSeat = null;
      this.pending.matchCardKeys = matchKeys;
      this.pending.canLie = this.answerTimeMax === null && this.canLie(seat);
      this.answerTimeLeft = this.answerTimeMax ?? 0;
      if (seat === this.localSeat) {
        this.povMode = 'table';
      }
      this.notify();
      return;
    }

    this.passPending(seat);
    this.notify();
  }

  /** The seat being asked says it has none; move on, or close the suggestion. */
  private passPending(seat: number): void {
    if (!this.pending) return;
    const entry = this.history[this.history.length - 1];
    this.pending.checkedSeats.push(seat);
    entry.passed.push(seat);
    this.pendingSearchPos += 1;

    if (this.pendingSearchPos < this.pendingSearchOrder.length) {
      this.pending.checkingSeat = this.pendingSearchOrder[this.pendingSearchPos];
      return;
    }
    entry.done = true;
    this.pending = null;
  }

  private hasSeen(viewer: number, cardKey: string, holder: number): boolean {
    return (this.seenBySeat[viewer] ?? []).some(
      (r) => r.cardKey === cardKey && r.bySeat === holder
    );
  }

  public canLie(seat: number): boolean {
    return (
      this.rolesOn && this.rolesBySeat[seat] === 'accomplice' && !this.usedBySeat[seat]?.lie
    );
  }

  private aiWantsToLie(seat: number, matchKeys: string[]): boolean {
    if (matchKeys.length === 0 || !this.canLie(seat)) return false;
    // Never deny a card someone has already seen: they would know at once
    for (let viewer = 0; viewer < this.seatCount; viewer++) {
      if (matchKeys.some((key) => this.hasSeen(viewer, key, seat))) return false;
    }
    return Math.random() < BALANCE.lieChance;
  }

  /** Bots always follow their own exchanges, but miss some of the others. */
  private botNoticed(seat: number, h: HistoryEntry): boolean {
    if (h.by === seat || h.answeredBy === seat) return true;
    return this.rollNoticed(`${seat}|${h.id}`, BALANCE.botAttention);
  }

  /** Decided once per bot and event, so a bot does not flicker between knowing and not. */
  private rollNoticed(key: string, chance: number): boolean {
    let noticed = this.noticed.get(key);
    if (noticed === undefined) {
      noticed = Math.random() < chance;
      this.noticed.set(key, noticed);
    }
    return noticed;
  }

  /** Gives a bot only what a person in that seat would know. */
  private thinkFor(seat: number): Deduction {
    const seats = Array.from({ length: this.seatCount }, (_, i) => i);
    const hands = seats.map((s) =>
      this.cards.filter((c) => !c.isSecretTarget && c.ownerSeat === s).map((c) => c.cardKey)
    );
    const couldBeAccomplice = (s: number): boolean =>
      s !== seat &&
      !(
        this.clearedSeats.has(s) &&
        this.rollNoticed(`${seat}|cleared|${s}`, BALANCE.botNoticesCleared)
      ) &&
      // In Team mode the game would have ended if an eliminated player were the Accomplice
      !(this.mode === 'team' && this.eliminatedSeats.includes(s));
    return deduce({
      seat,
      handSizes: hands.map((h) => h.length),
      hand: hands[seat],
      secrets: this.secretsBySeat[seat] ?? [],
      seen: this.seenBySeat[seat] ?? [],
      counts: this.countsBySeat[seat] ?? [],
      history: this.history.filter((h) => this.botNoticed(seat, h)),
      failedAccusations: this.failedAccusations,
      possibleAccomplices:
        this.rolesOn && this.rolesBySeat[seat] !== 'accomplice'
          ? seats.filter(couldBeAccomplice)
          : [],
    });
  }

  private tryAiAccuse(seat: number, mind: Deduction): boolean {
    let needed = this.round >= this.maxRounds ? BALANCE.accuseLastRoundAt : BALANCE.accuseAt;
    if (this.rolesOn && this.rolesBySeat[seat] === 'accomplice') {
      if (this.round < accompliceMinRound(this.mode, this.seatCount)) return false;
      if (this.mode === 'team') needed = BALANCE.seizeAt;
    }
    if (mind.confidence < needed) return false;
    this.accuse(mind.best.s, mind.best.w, mind.best.l);
    return true;
  }

  private runAiTurnAction(seat: number): void {
    const mind = this.thinkFor(seat);
    const role = this.rolesOn ? this.rolesBySeat[seat] : null;
    const usage = this.usedBySeat[seat];
    const others = Array.from({ length: this.seatCount }, (_, i) => i).filter((s) => s !== seat);
    const aliveOthers = others.filter((s) => !this.eliminatedSeats.includes(s));

    if (this.tryAiAccuse(seat, mind)) return;

    // Act against a suspected Accomplice
    if (role && role !== 'accomplice' && aliveOthers.length > 0) {
      const target = aliveOthers.reduce((a, b) =>
        mind.accompliceChance[b] > mind.accompliceChance[a] ? b : a
      );
      const suspicion = mind.accompliceChance[target];
      if (role === 'police' && !usage.power && suspicion >= BALANCE.arrestAt) {
        this.useRolePower(target);
        return;
      }
      const gunReady =
        this.gunBulletsLeft > 0 &&
        (this.misfiresBySeat[seat] ?? 0) === 0 &&
        this.gunBlock(seat) === null;
      if (gunReady && suspicion >= BALANCE.shootAt) {
        this.shootPlayer(target);
        return;
      }
    }

    // Spend information powers where the most is still unknown
    const questions = others
      .flatMap((s) =>
        (['suspect', 'weapon', 'location'] as const).map((cat) => ({
          seat: s,
          cat,
          open: mind.openCount(s, cat) + Math.random() * 0.5,
        }))
      )
      .sort((a, b) => b.open - a.open);
    if (role === 'detective' && usage.lastRound !== this.round) {
      this.useRolePower(questions[0].seat, questions[0].cat);
      if (this.pending) return;
    } else if (role === 'reporter' && !usage.power && this.round >= 2) {
      this.useRolePower(questions[0].seat, questions[0].cat);
    } else if (role === 'innocent' && !usage.power && this.round >= 2) {
      this.useRolePower();
    }

    const pick = this.chooseAiSuggestion(seat, mind);
    if (!this.suggest(pick.s, pick.w, pick.l)) {
      this.endTurn();
    }
  }

  /**
   * Asks about cards that may be the answer. For a category that is already
   * settled it names a card nobody can show, so the reply is about the others.
   */
  private chooseAiSuggestion(
    seat: number,
    mind: Deduction
  ): { s: string; w: string; l: string } {
    const own = new Set(this.cards.filter((c) => c.ownerSeat === seat).map((c) => c.cardKey));
    const isAccomplice = this.rolesOn && this.rolesBySeat[seat] === 'accomplice';
    const choose = (defs: readonly { id: string }[]): string => {
      const ids = defs.map((d) => d.id);
      const open = ids.filter((id) => mind.solutionChance[id] > 0.001);
      const settled = open.length === 1;
      const mine = ids.filter((id) => own.has(id));
      // The Accomplice avoids naming the true card, which would point others to it
      if (settled && isAccomplice) {
        const cover = mine.length > 0 ? mine : ids.filter((id) => id !== open[0]);
        return cover[Math.floor(Math.random() * cover.length)];
      }
      if (settled && mine.length > 0 && Math.random() < 0.5) {
        return mine[Math.floor(Math.random() * mine.length)];
      }
      return open.reduce(
        (best, id) => {
          const score = mind.solutionChance[id] + Math.random() * 0.15;
          return score > best.score ? { id, score } : best;
        },
        { id: open[0], score: -1 }
      ).id;
    };
    return {
      s: choose(MANOR_SUSPECTS),
      w: choose(MANOR_WEAPONS),
      l: choose(MANOR_LOCATIONS),
    };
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
      playerNames: [...this.playerNames],
      hostSeat: this.hostSeat,
      lang: this.lang,
      history: this.history.map((h) => ({ ...h, passed: [...h.passed] })),
      nbMarksBySeat: nbMarksCopy,
      countsBySeat: Object.fromEntries(
        Object.entries(this.countsBySeat).map(([k, v]) => [k, v.map((c) => ({ ...c }))])
      ),
      clearedSeats: [...this.clearedSeats],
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
      lastClueMessage: this.clueFor(this.localSeat),
      botSeats: Array.from({ length: this.seatCount }, (_, i) => i).filter((i) => this.isBot(i)),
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
    const cleanHost = hostName.trim().slice(0, 16) || 'Detective';
    // The first room keeps the crew whose models already loaded behind the menu
    if (this.roomsOpened++ > 0) this.crew = shuffledCrew();
    this.hostSeat = 0;
    this.playerNames = [cleanHost, ...this.crew.slice(0, 3)];
    this.seatCount = this.playerNames.length;
    this.rolesSetting = true;
    this.rolesOn = this.seatCount >= 3;
    this.mode = 'team';
    this.maxRounds = 8;
    this.phase = 'lobby';
    this.slots = generateCircularSlots(this.seatCount);
    this.cards = [];
    this.notify();
  }

  private nextCrewName(): string {
    return (
      this.crew.find((n) => !this.playerNames.includes(n)) ?? `Guest ${this.playerNames.length + 1}`
    );
  }

  public addLobbyPlayer(name: string): boolean {
    if (this.playerNames.length >= 6) return false;
    const clean = name.trim().slice(0, 16) || this.nextCrewName();
    this.playerNames.push(clean);
    this.seatCount = this.playerNames.length;
    this.rolesOn = this.rolesSetting && this.seatCount >= 3;
    this.slots = generateCircularSlots(this.seatCount);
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
    this.slots = generateCircularSlots(this.seatCount);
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
    this.notebookOpen = false;
    this.povMode = 'table';
    this.gunAiming = false;
    this.notify();
  }

  public leaveToMenu(): void {
    this.clearAiTimer();
    this.clearTurnTimer();
    this.phase = 'menu';
    this.pending = null;
    this.cards = [];
    this.lastAnimation = null;
    this.selectedHypothesis = { s: null, w: null, l: null };
    this.notebookOpen = false;
    this.povMode = 'table';
    this.gunAiming = false;
    this.notify();
  }

  /** Why the revolver cannot be used by this seat right now, or null. */
  private gunBlock(seat: number): string | null {
    if (this.seatCount < BALANCE.gunMinPlayers) {
      return `The revolver needs at least ${BALANCE.gunMinPlayers} players.`;
    }
    const readyRound = Math.max(BALANCE.gunFromRound, this.gunCooldownUntilRound[seat] ?? 0);
    return this.round < readyRound ? `The revolver is locked until round ${readyRound}.` : null;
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
    const gunBlock = this.gunBlock(this.localSeat);
    if (gunBlock) {
      this.tell(this.localSeat, gunBlock);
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
    const gunBlock = this.gunBlock(this.activeSeat);
    if (gunBlock) {
      this.tell(this.activeSeat, gunBlock);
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
        this.finishGame(msg);
      } else {
        const msg = `BANG! ${this.playerName(this.activeSeat)} shot ${this.playerName(targetSeat)} (the Accomplice)!`;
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

    this.clearedSeats.add(targetSeat);

    const misfireMsg = `Misfire! ${this.playerName(this.activeSeat)} shot an innocent and leaked ${leakedLabel} to everyone!`;

    if (misfireEliminated) {
      this.eliminatedSeats.push(this.activeSeat);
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

  public cycleNotebookMark(cardKey: string, columnSeat: number): void {
    const markKey = notebookMarkKey(cardKey, columnSeat);
    const order: NotebookMark[] = ['', 'x', 'q', 'v'];
    const seatMarks = this.nbMarksBySeat[this.localSeat] ?? {};
    const current = seatMarks[markKey] ?? '';
    const next = order[(order.indexOf(current) + 1) % order.length];
    seatMarks[markKey] = next;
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
        this.playerNames.push(this.nextCrewName());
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
    this.usedBySeat = {};
    this.nbMarksBySeat = {};
    this.history = [];
    this.failedAccusations = [];
    this.countsBySeat = {};
    this.clearedSeats = new Set();
    this.noticed.clear();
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

    this.slots = generateCircularSlots(this.seatCount);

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
    if (this.phase === 'play') {
      this.startTurnTimer();
    }
    this.notify();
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
      this.tell(this.activeSeat, 'No suggestions left this turn.');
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

    this.history.push({
      id: this.animCounter,
      round: this.round,
      by: this.activeSeat,
      s,
      w,
      l,
      passed: [],
      answeredBy: null,
      done: false,
    });

    const order: number[] = [];
    for (let k = 1; k < this.seatCount; k++) {
      order.push((this.activeSeat + k) % this.seatCount);
    }
    this.pendingSearchOrder = order;
    this.pendingSearchPos = 0;

    this.pending = {
      kind: 'suggest',
      suggester: this.activeSeat,
      disprover: null,
      checkingSeat: order[0],
      checkedSeats: [],
      s,
      w,
      l,
      matchCardKeys: [],
      canLie: false,
    };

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

    if (kind === 'suggest') {
      const entry = this.history[this.history.length - 1];
      entry.answeredBy = disprover;
      entry.done = true;
    }
    // Only the two players involved learn which card it was
    this.tell(suggester, `${this.playerName(disprover)} showed you ${cardEn(cardKey)}.`);
    this.tell(disprover, `You showed ${this.playerName(suggester)} ${cardEn(cardKey)}.`);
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
    this.pending.disprover = null;
    this.pending.matchCardKeys = [];
    this.pending.canLie = false;
    this.passPending(liar);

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
      const minRound = accompliceMinRound(this.mode, this.seatCount);
      if (this.round < minRound) {
        this.povMode = 'table';
        this.tell(
          this.activeSeat,
          `Accomplice can only seize the answer from Round ${minRound}!`
        );
        this.notify();
        return false;
      }
    }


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
      this.finishGame(msgEn);
      this.notify();
      return true;
    }

    this.failedAccusations.push([s, w, l]);
    const accused = `${this.playerName(this.activeSeat)} accused ${cardEn(s)} · ${cardEn(w)} · ${cardEn(l)}. Wrong!`;

    if (this.rolesOn && role === 'detective' && !this.usedBySeat[this.activeSeat].retry) {
      this.usedBySeat[this.activeSeat].retry = true;
      this.clearedSeats.add(this.activeSeat);
      this.lastClueMessage = `${accused} As the Detective, they stay in (one free miss).`;
      this.advanceTurnInternal();
      this.notify();
      return false;
    }

    this.eliminatedSeats.push(this.activeSeat);
    this.lastClueMessage = `${accused} They are out, but still answer suggestions.`;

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
        this.tell(this.activeSeat, 'Detective already used Reveal this round.');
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
      this.clearedSeats.add(this.activeSeat);

      const matchKeys = this.cards
        .filter((c) => !c.isSecretTarget && c.ownerSeat === targetSeat && c.category === cat)
        .map((c) => c.cardKey);

      if (matchKeys.length === 0) {
        this.recordCount(this.activeSeat, targetSeat, cat, 0);
        this.lastClueMessage = `${this.playerName(this.activeSeat)} (Detective) questioned ${this.playerName(targetSeat)} about ${cat} cards.`;
        this.tell(this.activeSeat, `${this.playerName(targetSeat)} holds no ${cat} cards.`);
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
      this.answerTimeLeft = this.answerTimeMax ?? 0;
      this.lastClueMessage = `${this.playerName(this.activeSeat)} (Detective) questioned ${this.playerName(targetSeat)} about ${cat} cards.`;
      this.notify();
      return true;
    }

    if (usage.power) {
      this.tell(this.activeSeat, 'You already used your role power this game.');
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

      if (this.rolesBySeat[targetSeat] === 'accomplice') {
        const msgEn =
          this.mode === 'team'
            ? `${this.playerName(targetSeat)} is the Accomplice! Inspector ${this.playerName(this.activeSeat)} made the arrest and the Good team wins!`
            : `${this.playerName(targetSeat)} is the Accomplice! Inspector ${this.playerName(this.activeSeat)} wins alone!`;
        this.finishGame(msgEn);
        this.notify();
        return true;
      }

      this.clearedSeats.add(targetSeat).add(this.activeSeat);
      this.eliminatedSeats.push(this.activeSeat);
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
      const count = this.cards.filter(
        (c) => !c.isSecretTarget && c.ownerSeat === targetSeat && c.category === cat
      ).length;
      this.recordCount(this.activeSeat, targetSeat, cat, count);
      this.clearedSeats.add(this.activeSeat);
      this.lastClueMessage = `${this.playerName(this.activeSeat)} (Reporter) asked ${this.playerName(targetSeat)} about ${cat} cards.`;
      this.tell(
        this.activeSeat,
        `${this.playerName(targetSeat)} holds ${count} ${cat} ${count === 1 ? 'card' : 'cards'}.`
      );
      this.notify();
      return true;
    }

    if (role === 'innocent') {
      usage.power = true;
      this.maxSuggestsThisTurn += 1;
      this.clearedSeats.add(this.activeSeat);
      this.lastClueMessage = `${this.playerName(this.activeSeat)} (Bystander) may suggest twice this turn.`;
      this.notify();
      return true;
    }

    return false;
  }

  private recordCount(viewer: number, seat: number, cat: CardCategory, count: number): void {
    (this.countsBySeat[viewer] ??= []).push({ seat, cat, count });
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
        this.finishGame(msg);
        return true;
      }
      if (badAlive.length === 0) {
        const msg = 'The Accomplice is out. The Good team wins!';
        this.finishGame(msg);
        return true;
      }
    } else {
      if (alive.length === 1) {
        const msg = `${this.playerName(alive[0])} is the last one standing and wins!`;
        this.finishGame(msg);
        return true;
      }
      if (alive.length === 0) {
        const msg = 'Everyone is out. Nobody wins.';
        this.finishGame(msg);
        return true;
      }
    }
    return false;
  }

  private finishGame(msgEn: string): void {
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
          this.finishGame(msg);
        } else {
          const msg = `${this.maxRounds} rounds passed. Nobody wins.`;
          this.finishGame(msg);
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
