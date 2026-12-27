import { BALANCE } from './balance';
import {
  MANOR_CARD_BY_KEY,
  type BoardStateSnapshot,
  type CardCategory,
  type GameMode,
} from '../types';

/** Pseudo-seat used for the notebook's "Case file" column (the hidden solution). */
export const CASE_FILE_SEAT = -1;

/**
 * What the local player can know about one notebook box.
 * 'said-no' is weaker than 'not': the Accomplice may lie once when asked.
 */
export type CellFact = 'has' | 'not' | 'said-no' | '';

export function notebookMarkKey(cardKey: string, seat: number): string {
  return `${cardKey}|${seat}`;
}

export function accompliceMinRound(mode: GameMode, seatCount: number): number {
  return mode === 'team'
    ? (BALANCE.seizeFromRound[seatCount] ?? 4)
    : BALANCE.seizeFromRoundFfa;
}

export interface EvidenceView {
  /** Seat known for certain to hold the card, or null. */
  ownerOf: (cardKey: string) => number | null;
  /** True when the card is certainly not part of the solution. */
  isRuledOut: (cardKey: string) => boolean;
  /** True when the card is certainly part of the solution. */
  isSolution: (cardKey: string) => boolean;
  factFor: (cardKey: string, seat: number) => CellFact;
}

/** Builds the local player's certain knowledge. Never reads other players' hidden cards. */
export function buildEvidenceView(snapshot: BoardStateSnapshot): EvidenceView {
  const me = snapshot.localSeat;

  const owners = new Map<string, number>();
  for (const rec of snapshot.seenBySeat[me] ?? []) {
    owners.set(rec.cardKey, rec.bySeat);
  }
  for (const c of snapshot.cards) {
    if (c.ownerSeat === me && c.zone === 'hand') owners.set(c.cardKey, me);
  }

  const solution = new Set<string>(snapshot.secretsBySeat[me] ?? []);
  if (snapshot.revealedSolution) {
    const { s, w, l } = snapshot.revealedSolution;
    solution.add(s).add(w).add(l);
  }
  const solvedCategories = new Set<CardCategory>();
  for (const key of solution) {
    const def = MANOR_CARD_BY_KEY[key];
    if (def) solvedCategories.add(def.category);
  }

  // Only the Accomplice can lie, so a "no" is certain if there is none, if it is you,
  // or if that player has been publicly cleared.
  const nobodyElseLies = !snapshot.rolesOn || snapshot.rolesBySeat[me] === 'accomplice';
  const passes = new Map<number, Set<string>>();
  for (const h of snapshot.history) {
    for (const seat of h.passed) {
      const cards = passes.get(seat) ?? new Set<string>();
      cards.add(h.s).add(h.w).add(h.l);
      passes.set(seat, cards);
    }
  }
  const counts = snapshot.countsBySeat[me] ?? [];

  const ownerOf = (cardKey: string): number | null => owners.get(cardKey) ?? null;
  const isSolution = (cardKey: string): boolean => solution.has(cardKey);
  const isRuledOut = (cardKey: string): boolean => {
    if (isSolution(cardKey)) return false;
    const def = MANOR_CARD_BY_KEY[cardKey];
    return owners.has(cardKey) || Boolean(def && solvedCategories.has(def.category));
  };

  const factFor = (cardKey: string, seat: number): CellFact => {
    if (seat === CASE_FILE_SEAT) {
      if (isSolution(cardKey)) return 'has';
      return isRuledOut(cardKey) ? 'not' : '';
    }
    const owner = ownerOf(cardKey);
    if (owner !== null) return owner === seat ? 'has' : 'not';
    if (seat === me || isSolution(cardKey)) return 'not';
    const category = MANOR_CARD_BY_KEY[cardKey]?.category;
    if (counts.some((c) => c.seat === seat && c.cat === category && c.count === 0)) {
      return 'not';
    }
    if (passes.get(seat)?.has(cardKey)) {
      return nobodyElseLies || snapshot.clearedSeats.includes(seat) ? 'not' : 'said-no';
    }
    return '';
  };

  return { ownerOf, isRuledOut, isSolution, factFor };
}

/** Why the local player cannot suggest/accuse right now, or null when they can. */
export function getActionBlock(
  snapshot: BoardStateSnapshot,
  action: 'suggest' | 'accuse'
): string | null {
  const me = snapshot.localSeat;
  if (snapshot.phase !== 'play' || snapshot.gameStatus !== 'playing') return 'Case closed';
  if (snapshot.eliminatedSeats.includes(me)) return 'You are out';
  if (snapshot.activeSeat !== me) return 'Wait for your turn';
  if (snapshot.pending) return 'Wait for the answer';

  if (action === 'suggest' && snapshot.suggestsThisTurn >= snapshot.maxSuggestsThisTurn) {
    return 'Already suggested this turn';
  }
  if (action === 'accuse' && snapshot.rolesOn && snapshot.rolesBySeat[me] === 'accomplice') {
    const minRound = accompliceMinRound(snapshot.mode, snapshot.seatCount);
    if (snapshot.round < minRound) return `Locked until round ${minRound}`;
  }

  const { s, w, l } = snapshot.selectedHypothesis;
  const missing: string[] = [];
  if (!s) missing.push('suspect');
  if (!w) missing.push('weapon');
  if (!l) missing.push('location');
  if (missing.length === 3) return 'Pick one from each row';
  if (missing.length > 0) return `Pick a ${missing.join(' and ')}`;
  return null;
}
