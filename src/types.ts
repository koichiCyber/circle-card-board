import type { OnlineInfo } from './net/protocol';

export type SeatId = number;

export type ZoneType = 'hand' | 'board_slot' | 'center' | 'deck' | 'discard';

export type CameraPreset = 'perspective' | 'top' | 'seat';

export type PovMode = 'table' | 'board';

export type CardCategory = 'suspect' | 'weapon' | 'location';

export type RoleType =
  | 'detective'
  | 'witness'
  | 'accomplice'
  | 'police'
  | 'reporter'
  | 'innocent';

export type GameMode = 'team' | 'ffa';

export type GamePhase = 'menu' | 'lobby' | 'play';

export type LangMode = 'vi' | 'en' | 'both';

export const SEAT_COLORS: readonly string[] = [
  '#e3b94e',
  '#58d6a0',
  '#60a5fa',
  '#f472b6',
  '#a78bfa',
  '#fb7185',
];

export type NotebookMark = '' | 'x' | 'q' | 'v';

export interface ManorCardDef {
  id: string;
  label: string;
  vi: string;
  en: string;
  category: CardCategory;
}

export interface ManorRoleDef {
  id: RoleType;
  vi: string;
  en: string;
  team: 'good' | 'bad';
  descVi: string;
  descEn: string;
}

/**
 * The people at the table, played by bots. They look into the murder; the suspects are
 * only on the cards, so nobody you can see is ever the answer. Models: /models/<id>.glb.
 */
export const INVESTIGATORS: ReadonlyArray<{ id: string; name: string; job: string }> = [
  { id: 'i0', name: 'Constable Briggs', job: 'Constable' },
  { id: 'i1', name: 'Miss Harlow', job: 'Journalist' },
  { id: 'i2', name: 'Dr. Crane', job: 'Coroner' },
  { id: 'i3', name: 'Mr. Adeyemi', job: 'Lawyer' },
  { id: 'i4', name: 'Mrs. Pike', job: 'Housekeeper' },
  { id: 'i5', name: 'Miss Rhodes', job: 'Private investigator' },
];

export const MANOR_SUSPECTS: readonly ManorCardDef[] = [
  { id: 's0', label: 'Lady Evelyn', vi: 'Lady Evelyn', en: 'Lady Evelyn', category: 'suspect' },
  { id: 's1', label: 'Inspector Graves', vi: 'Inspector Graves', en: 'Inspector Graves', category: 'suspect' },
  { id: 's2', label: 'Dr. Montgomery', vi: 'Dr. Montgomery', en: 'Dr. Montgomery', category: 'suspect' },
  { id: 's3', label: 'Detective Miller', vi: 'Detective Miller', en: 'Detective Miller', category: 'suspect' },
  { id: 's4', label: 'Baroness Vance', vi: 'Baroness Vance', en: 'Baroness Vance', category: 'suspect' },
  { id: 's5', label: 'Sheriff Callahan', vi: 'Sheriff Callahan', en: 'Sheriff Callahan', category: 'suspect' },
] as const;

export const MANOR_WEAPONS: readonly ManorCardDef[] = [
  { id: 'w0', label: 'Brass Candlestick', vi: 'Brass Candlestick', en: 'Brass Candlestick', category: 'weapon' },
  { id: 'w1', label: 'Silver Letter Opener', vi: 'Silver Letter Opener', en: 'Silver Letter Opener', category: 'weapon' },
  { id: 'w2', label: 'Revolver', vi: 'Revolver', en: 'Revolver', category: 'weapon' },
  { id: 'w3', label: 'Lead Pipe', vi: 'Lead Pipe', en: 'Lead Pipe', category: 'weapon' },
  { id: 'w4', label: 'Poisoned Whiskey', vi: 'Poisoned Whiskey', en: 'Poisoned Whiskey', category: 'weapon' },
  { id: 'w5', label: 'Wrench', vi: 'Wrench', en: 'Wrench', category: 'weapon' },
] as const;

export const MANOR_LOCATIONS: readonly ManorCardDef[] = [
  { id: 'l0', label: 'Victorian Study', vi: 'Victorian Study', en: 'Victorian Study', category: 'location' },
  { id: 'l1', label: 'Thames Pier', vi: 'Thames Pier', en: 'Thames Pier', category: 'location' },
  { id: 'l2', label: 'Boston Speakeasy', vi: 'Boston Speakeasy', en: 'Boston Speakeasy', category: 'location' },
  { id: 'l3', label: 'Scotland Yard Archive', vi: 'Scotland Yard Archive', en: 'Scotland Yard Archive', category: 'location' },
  { id: 'l4', label: 'Conservatory', vi: 'Conservatory', en: 'Conservatory', category: 'location' },
  { id: 'l5', label: 'Clocktower', vi: 'Clocktower', en: 'Clocktower', category: 'location' },
  { id: 'l6', label: 'Subway Platform', vi: 'Subway Platform', en: 'Subway Platform', category: 'location' },
  { id: 'l7', label: 'Billiard Room', vi: 'Billiard Room', en: 'Billiard Room', category: 'location' },
  { id: 'l8', label: 'Manor Cellar', vi: 'Manor Cellar', en: 'Manor Cellar', category: 'location' },
] as const;

export const MANOR_ROLES: Record<RoleType, ManorRoleDef> = {
  detective: {
    id: 'detective',
    vi: 'Detective',
    en: 'Detective',
    team: 'good',
    descVi: 'Once per round, force a player to reveal 1 card of a category + 1 free wrong-accusation retry.',
    descEn: 'Once per round, force a player to reveal 1 card of a category + 1 free wrong-accusation retry.',
  },
  witness: {
    id: 'witness',
    vi: 'Witness',
    en: 'Witness',
    team: 'good',
    descVi: 'Knows the secret Location from the start.',
    descEn: 'Knows the secret Location from the start.',
  },
  accomplice: {
    id: 'accomplice',
    vi: 'Accomplice',
    en: 'Accomplice',
    team: 'bad',
    descVi: 'Knows Suspect & Weapon. May withhold once; can only accuse in later rounds (the ACCUSE button shows when).',
    descEn: 'Knows Suspect & Weapon. May withhold once; can only accuse in later rounds (the ACCUSE button shows when).',
  },
  police: {
    id: 'police',
    vi: 'Inspector',
    en: 'Inspector',
    team: 'good',
    descVi: 'Arrest 1 player (once/game): instant win if Accomplice, eliminated if wrong.',
    descEn: 'Arrest 1 player (once/game): instant win if Accomplice, eliminated if wrong.',
  },
  reporter: {
    id: 'reporter',
    vi: 'Reporter',
    en: 'Reporter',
    team: 'good',
    descVi: 'Count how many cards of a category another player holds (once/game).',
    descEn: 'Count how many cards of a category another player holds (once/game).',
  },
  innocent: {
    id: 'innocent',
    vi: 'Bystander',
    en: 'Bystander',
    team: 'good',
    descVi: 'Make a second suggestion in one turn (once/game).',
    descEn: 'Make a second suggestion in one turn (once/game).',
  },
};

export const ALL_MANOR_CARDS: readonly ManorCardDef[] = [
  ...MANOR_SUSPECTS,
  ...MANOR_WEAPONS,
  ...MANOR_LOCATIONS,
];

export const MANOR_CARD_BY_KEY: Record<string, ManorCardDef> = Object.fromEntries(
  ALL_MANOR_CARDS.map((c) => [c.id, c])
);

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface CardData {
  id: string;
  cardKey: string;
  category: CardCategory;
  label: string;
  faceUp: boolean;
  ownerSeat: SeatId | null;
  zone: ZoneType;
  slotIndex: number;
  color: string;
  isSecretTarget?: boolean;
}

export interface BoardSlot {
  id: string;
  zone: ZoneType;
  seatIndex: number | null;
  slotIndex: number;
  position: Vec3;
  rotationY: number;
  occupiedByCardId: string | null;
}

export interface SeenCardRecord {
  bySeat: number;
  cardKey: string;
  kind: 'suggest' | 'reveal';
}

export interface SeatUsageState {
  power: boolean;
  lie: boolean;
  retry: boolean;
  lastRound?: number;
}

export interface PendingDisprove {
  kind: 'suggest' | 'reveal';
  suggester: number;
  disprover: number | null;
  checkingSeat: number | null;
  checkedSeats: number[];
  s?: string;
  w?: string;
  l?: string;
  cat?: CardCategory;
  matchCardKeys: string[];
  canLie: boolean;
}

/** One suggestion, as everyone at the table saw it. */
export interface HistoryEntry {
  id: number;
  round: number;
  by: number;
  s: string;
  w: string;
  l: string;
  /** Seats that said they have none, in the order they were asked. */
  passed: number[];
  answeredBy: number | null;
  done: boolean;
}

export interface CategoryCount {
  seat: number;
  cat: CardCategory;
  count: number;
}

export type TableAnimationEvent =
  | { id: number; kind: 'suggest'; seat: number; cardKeys: [string, string, string] }
  | { id: number; kind: 'show'; fromSeat: number; toSeat: number; cardKey: string; faceUpToLocal: boolean }
  | { id: number; kind: 'accuse'; seat: number; cardKeys: [string, string, string]; correct: boolean }
  | {
      id: number;
      kind: 'gunshot';
      shooterSeat: number;
      targetSeat: number;
      hitAccomplice: boolean;
      misfireEliminated: boolean;
    };

export interface BoardStateSnapshot {
  /** Set only while playing on the server. */
  online?: OnlineInfo;
  phase: GamePhase;
  playerNames: string[];
  hostSeat: number;
  /** Seats played by bots right now. */
  botSeats: number[];
  lang: LangMode;
  history: HistoryEntry[];
  /** Player-made notebook marks, keyed by notebookMarkKey(cardKey, columnSeat). */
  nbMarksBySeat: Record<number, Record<string, NotebookMark>>;
  /** Private answers from the Detective and Reporter powers. */
  countsBySeat: Record<number, CategoryCount[]>;
  /** Seats publicly shown not to be the Accomplice. */
  clearedSeats: number[];
  localSeat: number;
  seatCount: number;
  activeSeat: SeatId;
  turnNumber: number;
  turnTimeLeft: number;
  turnTimeMax: number;
  round: number;
  maxRounds: number;
  mode: GameMode;
  rolesOn: boolean;
  rolesBySeat: Record<number, RoleType>;
  secretsBySeat: Record<number, string[]>;
  seenBySeat: Record<number, SeenCardRecord[]>;
  usedBySeat: Record<number, SeatUsageState>;
  pending: PendingDisprove | null;
  suggestsThisTurn: number;
  maxSuggestsThisTurn: number;
  cards: CardData[];
  slots: BoardSlot[];
  selectedCardId: string | null;
  gameStatus: 'playing' | 'won';
  winnerMessage: string | null;
  eliminatedSeats: number[];
  lastClueMessage: string | null;
  revealedSolution: { s: string; w: string; l: string } | null;
  lastAnimation: TableAnimationEvent | null;
  selectedHypothesis: { s: string | null; w: string | null; l: string | null };
  notebookOpen: boolean;
  povMode: PovMode;
  gunBulletsLeft: number;
  gunAiming: boolean;
  misfiresBySeat: Record<number, number>;
  gunCooldownUntilRound: Record<number, number>;
}

export interface GameRuleHooks {
  canPlayCard?: (
    card: CardData,
    targetSlot: BoardSlot,
    state: BoardStateSnapshot
  ) => boolean;
  onCardPlayed?: (
    card: CardData,
    targetSlot: BoardSlot,
    state: BoardStateSnapshot
  ) => void;
  onTurnEnd?: (currentSeat: SeatId, state: BoardStateSnapshot) => void;
}
