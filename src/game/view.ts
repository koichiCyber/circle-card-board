import type { BoardStateSnapshot, CardData, TableAnimationEvent } from '../types';

const FIRST_IN_ROW = ['suspect', 'weapon', 'location'] as const;

/**
 * What one player may know, turned so that player sits in seat 0, where the scene draws "you".
 * Every field is copied by hand: a new secret in the full state stays private until added here.
 */
export function buildView(
  full: BoardStateSnapshot,
  viewer: number,
  message: string | null
): BoardStateSnapshot {
  const n = full.seatCount;
  const seat = (s: number): number => (s - viewer + n) % n;
  const seats = (list: readonly number[]): number[] => list.map(seat);
  const bySeat = <T>(record: Record<number, T>): Record<number, T> =>
    Object.fromEntries(Object.entries(record).map(([s, v]) => [seat(Number(s)), v]));
  const over = full.gameStatus === 'won';

  const cards = full.cards.map((c): CardData => {
    if (c.isSecretTarget) {
      return over
        ? { ...c }
        : blankCard(`case-${c.slotIndex}`, null, c.slotIndex, FIRST_IN_ROW[c.slotIndex]);
    }
    if (c.ownerSeat === viewer) return { ...c, ownerSeat: 0, faceUp: true };
    const owner = seat(c.ownerSeat ?? 0);
    return blankCard(`hand-${owner}-${c.slotIndex}`, owner, c.slotIndex, 'suspect');
  });

  const p = full.pending;
  const asked = p?.disprover === viewer;

  return {
    phase: full.phase,
    playerNames: full.playerNames.map((_, i) => full.playerNames[(i + viewer) % n]),
    hostSeat: 0,
    botSeats: seats(full.botSeats),
    lang: full.lang,
    history: full.history.map((h) => ({
      id: h.id,
      round: h.round,
      by: seat(h.by),
      s: h.s,
      w: h.w,
      l: h.l,
      passed: seats(h.passed),
      answeredBy: h.answeredBy === null ? null : seat(h.answeredBy),
      done: h.done,
    })),
    nbMarksBySeat: { 0: {} },
    countsBySeat: {
      0: (full.countsBySeat[viewer] ?? []).map((c) => ({ ...c, seat: seat(c.seat) })),
    },
    clearedSeats: seats(full.clearedSeats),
    localSeat: 0,
    seatCount: n,
    activeSeat: seat(full.activeSeat),
    turnNumber: full.turnNumber,
    turnTimeLeft: full.turnTimeLeft,
    turnTimeMax: full.turnTimeMax,
    round: full.round,
    maxRounds: full.maxRounds,
    mode: full.mode,
    rolesOn: full.rolesOn,
    rolesBySeat: { 0: full.rolesBySeat[viewer] },
    secretsBySeat: { 0: [...(full.secretsBySeat[viewer] ?? [])] },
    seenBySeat: {
      0: (full.seenBySeat[viewer] ?? []).map((r) => ({ ...r, bySeat: seat(r.bySeat) })),
    },
    usedBySeat: { 0: { ...full.usedBySeat[viewer] } },
    pending: p && {
      kind: p.kind,
      suggester: seat(p.suggester),
      disprover: p.disprover === null ? null : seat(p.disprover),
      checkingSeat: p.checkingSeat === null ? null : seat(p.checkingSeat),
      checkedSeats: seats(p.checkedSeats),
      s: p.s,
      w: p.w,
      l: p.l,
      cat: p.cat,
      matchCardKeys: asked ? [...p.matchCardKeys] : [],
      canLie: false,
    },
    // The extra suggestion is announced when it is used
    suggestsThisTurn: full.suggestsThisTurn,
    maxSuggestsThisTurn: full.maxSuggestsThisTurn,
    cards,
    // The browser works these out: they are the same for everyone, and large
    slots: [],
    selectedCardId: null,
    gameStatus: full.gameStatus,
    winnerMessage: full.winnerMessage,
    eliminatedSeats: seats(full.eliminatedSeats),
    lastClueMessage: message,
    revealedSolution: over ? full.revealedSolution : null,
    lastAnimation: full.lastAnimation && turnAnimation(full.lastAnimation, viewer, seat),
    selectedHypothesis: { s: null, w: null, l: null },
    notebookOpen: false,
    povMode: 'table',
    gunBulletsLeft: full.gunBulletsLeft,
    gunAiming: false,
    misfiresBySeat: bySeat(full.misfiresBySeat),
    gunCooldownUntilRound: bySeat(full.gunCooldownUntilRound),
  };
}

function blankCard(
  id: string,
  ownerSeat: number | null,
  slotIndex: number,
  category: CardData['category']
): CardData {
  return {
    id,
    cardKey: '',
    category,
    label: '',
    faceUp: false,
    ownerSeat,
    zone: ownerSeat === null ? 'center' : 'hand',
    slotIndex,
    color: '#444444',
    isSecretTarget: ownerSeat === null,
  };
}

function turnAnimation(
  a: TableAnimationEvent,
  viewer: number,
  seat: (s: number) => number
): TableAnimationEvent {
  switch (a.kind) {
    case 'suggest':
      return { id: a.id, kind: a.kind, seat: seat(a.seat), cardKeys: a.cardKeys };
    case 'accuse':
      return { id: a.id, kind: a.kind, seat: seat(a.seat), cardKeys: a.cardKeys, correct: a.correct };
    case 'show': {
      const involved = a.fromSeat === viewer || a.toSeat === viewer;
      return {
        id: a.id,
        kind: a.kind,
        fromSeat: seat(a.fromSeat),
        toSeat: seat(a.toSeat),
        cardKey: involved ? a.cardKey : '',
        faceUpToLocal: involved,
      };
    }
    case 'gunshot':
      return {
        id: a.id,
        kind: a.kind,
        shooterSeat: seat(a.shooterSeat),
        targetSeat: seat(a.targetSeat),
        hitAccomplice: a.hitAccomplice,
        misfireEliminated: a.misfireEliminated,
      };
  }
}
