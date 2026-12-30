import { ALL_MANOR_CARDS, type CardCategory, type HistoryEntry } from '../types';

/**
 * Bot reasoning. A bot only gets what a person in that seat could know: its own
 * hand, cards shown to it, its role secrets, and what happened in public.
 *
 * Passes may be lies (the Accomplice can lie once), so it reasons over several
 * "worlds": one where nobody lied, and one per pass that could have been the lie.
 * Worlds that contradict the evidence drop out.
 */
export interface SeatKnowledge {
  seat: number;
  handSizes: number[];
  hand: string[];
  secrets: string[];
  seen: ReadonlyArray<{ bySeat: number; cardKey: string }>;
  counts: ReadonlyArray<{ seat: number; cat: CardCategory; count: number }>;
  history: readonly HistoryEntry[];
  failedAccusations: ReadonlyArray<readonly [string, string, string]>;
  /** Seats that could be the Accomplice, from this seat's point of view. */
  possibleAccomplices: number[];
}

export interface Deduction {
  /** Chance that each card is part of the solution. */
  solutionChance: Record<string, number>;
  best: { s: string; w: string; l: string };
  confidence: number;
  /** Chance that each seat is the Accomplice. */
  accompliceChance: Record<number, number>;
  /** How many cards of a category are still open for a seat. */
  openCount: (seat: number, cat: CardCategory) => number;
}

const CARD_KEYS = ALL_MANOR_CARDS.map((c) => c.id);
const CARD_COUNT = CARD_KEYS.length;
const FULL = (1 << CARD_COUNT) - 1;
const BIT: Record<string, number> = Object.fromEntries(CARD_KEYS.map((k, i) => [k, 1 << i]));
const CATEGORIES: readonly CardCategory[] = ['suspect', 'weapon', 'location'];
const CAT_MASK = Object.fromEntries(
  CATEGORIES.map((cat) => [
    cat,
    ALL_MANOR_CARDS.reduce((m, c) => (c.category === cat ? m | BIT[c.id] : m), 0),
  ])
) as Record<CardCategory, number>;

/** Prior chance that the one allowed lie has already been told. */
const LIE_PRIOR = 0.4;

function popcount(mask: number): number {
  let n = 0;
  for (let m = mask; m; m &= m - 1) n++;
  return n;
}

const isSingle = (mask: number): boolean => mask !== 0 && (mask & (mask - 1)) === 0;
const trio = (e: { s: string; w: string; l: string }): number => BIT[e.s] | BIT[e.w] | BIT[e.l];

interface World {
  yes: number[];
  no: number[];
}

interface Lie {
  seat: number;
  entry: HistoryEntry;
}

/** Applies the rules until nothing changes. Returns null on contradiction. */
function solveWorld(k: SeatKnowledge, lie: Lie | null): World | null {
  const seats = k.handSizes.length;
  const file = seats; // the case file acts as one more holder
  const yes = new Array<number>(seats + 1).fill(0);
  const no = new Array<number>(seats + 1).fill(0);

  for (const c of k.hand) yes[k.seat] |= BIT[c];
  no[k.seat] = FULL & ~yes[k.seat];
  for (const r of k.seen) yes[r.bySeat] |= BIT[r.cardKey];
  for (const c of k.secrets) yes[file] |= BIT[c];

  const holdsOneOf: Array<[number, number]> = [];
  for (const e of k.history) {
    for (const p of e.passed) {
      if (lie && lie.entry === e && lie.seat === p) holdsOneOf.push([p, trio(e)]);
      else no[p] |= trio(e);
    }
    if (e.answeredBy !== null) holdsOneOf.push([e.answeredBy, trio(e)]);
  }

  // Limits of the form "holder has exactly N cards inside this mask"
  const exact: Array<[number, number, number]> = [];
  k.handSizes.forEach((size, seat) => exact.push([seat, FULL, size]));
  for (const cat of CATEGORIES) exact.push([file, CAT_MASK[cat], 1]);
  for (const c of k.counts) exact.push([c.seat, CAT_MASK[c.cat], c.count]);

  for (let changed = true; changed; ) {
    const before = yes.join() + no.join();

    for (let i = 0; i < CARD_COUNT; i++) {
      const bit = 1 << i;
      let holder = -1;
      let open = -1;
      let openCount = 0;
      for (let h = 0; h <= seats; h++) {
        if (yes[h] & bit) {
          if (holder >= 0 || no[h] & bit) return null;
          holder = h;
        } else if (!(no[h] & bit)) {
          open = h;
          openCount++;
        }
      }
      if (holder >= 0) {
        for (let h = 0; h <= seats; h++) if (h !== holder) no[h] |= bit;
      } else if (openCount === 0) {
        return null;
      } else if (openCount === 1) {
        yes[open] |= bit;
      }
    }

    for (const [h, mask, count] of exact) {
      const have = popcount(yes[h] & mask);
      const possible = mask & ~no[h];
      const max = popcount(possible);
      if (have > count || max < count) return null;
      if (have === count) no[h] |= mask & ~yes[h];
      else if (max === count) yes[h] |= possible;
    }

    for (const [h, mask] of holdsOneOf) {
      const possible = mask & ~no[h];
      if (!possible) return null;
      if (isSingle(possible)) yes[h] |= possible;
    }

    for (const [s, w, l] of k.failedAccusations) {
      const mask = BIT[s] | BIT[w] | BIT[l];
      const left = mask & ~yes[file];
      if (!left) return null;
      if (isSingle(left)) no[file] |= left;
    }

    changed = before !== yes.join() + no.join();
  }
  return { yes, no };
}

export function deduce(k: SeatKnowledge): Deduction {
  const seats = k.handSizes.length;
  const file = seats;
  const suspects = k.possibleAccomplices;

  const lies: Lie[] = [];
  for (const entry of k.history) {
    for (const seat of entry.passed) {
      if (suspects.includes(seat)) lies.push({ seat, entry });
    }
  }

  const worlds: Array<{ world: World; weight: number; liar: number | null }> = [];
  const honest = solveWorld(k, null);
  if (honest) {
    worlds.push({ world: honest, weight: lies.length ? 1 - LIE_PRIOR : 1, liar: null });
  }
  for (const lie of lies) {
    const world = solveWorld(k, lie);
    if (world) worlds.push({ world, weight: LIE_PRIOR / lies.length, liar: lie.seat });
  }

  const solutionChance: Record<string, number> = Object.fromEntries(CARD_KEYS.map((c) => [c, 0]));
  const accompliceChance: Record<number, number> = {};
  for (let s = 0; s < seats; s++) accompliceChance[s] = 0;
  const total = worlds.reduce((sum, w) => sum + w.weight, 0) || 1;

  for (const { world, weight, liar } of worlds) {
    const share = weight / total;
    for (const cat of CATEGORIES) {
      const options = CAT_MASK[cat] & ~world.no[file];
      const each = share / popcount(options);
      CARD_KEYS.forEach((c) => {
        if (options & BIT[c]) solutionChance[c] += each;
      });
    }
    if (liar !== null) accompliceChance[liar] += share;
    else for (const s of suspects) accompliceChance[s] += share / suspects.length;
  }

  const top = (cat: CardCategory): string =>
    CARD_KEYS.filter((c) => CAT_MASK[cat] & BIT[c]).reduce((a, b) =>
      solutionChance[b] > solutionChance[a] ? b : a
    );
  const best = { s: top('suspect'), w: top('weapon'), l: top('location') };

  let confidence = 0;
  for (const { world, weight } of worlds) {
    if (trio(best) & world.no[file]) continue;
    let p = weight / total;
    for (const cat of CATEGORIES) p /= popcount(CAT_MASK[cat] & ~world.no[file]);
    confidence += p;
  }

  const main = worlds[0]?.world;
  return {
    solutionChance,
    best,
    confidence,
    accompliceChance,
    openCount: (seat, cat) =>
      main ? popcount(CAT_MASK[cat] & ~main.no[seat] & ~main.yes[seat]) : 0,
  };
}
