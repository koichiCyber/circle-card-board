import type { BoardStateSnapshot, CardCategory, GameMode } from '../types';

export const MAX_SEATS = 6;
export const NAME_MAX = 16;
export const PING_EVERY = 5000;
/** Seconds of silence after which either side gives a connection up. */
export const SILENCE_MAX = 16;
export const CODE_PATTERN = /^[A-HJ-NP-Z]{5}$/;

export type ClientMessage =
  | { t: 'join'; name: string; token?: string }
  | { t: 'set'; mode?: GameMode; rolesOn?: boolean; maxRounds?: number; size?: number }
  | { t: 'start' }
  | { t: 'suggest' | 'accuse'; s: string; w: string; l: string }
  | { t: 'show'; card: string }
  | { t: 'power'; seat?: number; cat?: CardCategory }
  | { t: 'shoot'; seat: number }
  | { t: 'lie'; on: boolean }
  | { t: 'end' }
  | { t: 'back' }
  | { t: 'again' }
  | { t: 'leave' }
  /** Sent every few seconds: a lost phone signal closes nothing by itself. */
  | { t: 'ping' };

export interface LobbyInfo {
  code: string;
  isPublic: boolean;
  players: { name: string; host: boolean; you: boolean; away: boolean }[];
  size: number;
  mode: GameMode;
  rolesOn: boolean;
  maxRounds: number;
  /** Seconds until a public table starts. */
  startsIn: number | null;
}

/** Things about your own seat that the solo game never needs. */
export interface SeatInfo {
  gameId: string;
  /** A bot is playing for you because you were idle. */
  botPlaysForYou: boolean;
  canLie: boolean;
  lieArmed: boolean;
  answerTimeLeft: number | null;
}

export type JoinError = 'full' | 'started' | 'gone';

export type ServerMessage =
  | { t: 'you'; token: string }
  | { t: 'pong' }
  | { t: 'lobby'; lobby: LobbyInfo }
  | { t: 'view'; view: BoardStateSnapshot; me: SeatInfo }
  | { t: 'tick'; left: number; answer: number | null }
  | { t: 'refused'; why: JoinError }
  | { t: 'closed'; why: 'empty' | 'idle' | 'elsewhere' | 'flood' };

/** What the screens need to know about an online game, on top of the board. */
export interface OnlineInfo {
  stage: 'finding' | 'connecting' | 'lobby' | 'game';
  reconnecting: boolean;
  lobby: LobbyInfo | null;
  me: SeatInfo | null;
}
