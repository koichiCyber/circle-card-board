import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { Table } from '../server/table';
import { ALL_MANOR_CARDS, type BoardStateSnapshot } from '../src/types';
import { FakePlayer, sit } from './helpers';

const any = <T>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)];
const ids = (cat: string) => ALL_MANOR_CARDS.filter((c) => c.category === cat).map((c) => c.id);

/** Fails if this view holds a card, role or answer its player has no right to. */
function checkView(v: BoardStateSnapshot): void {
  if (v.gameStatus === 'won') return;
  const may = new Set([
    ...v.cards.filter((c) => c.ownerSeat === 0).map((c) => c.cardKey),
    ...v.seenBySeat[0].map((r) => r.cardKey),
    ...v.secretsBySeat[0],
  ]);
  const a = v.lastAnimation;
  if (a?.kind === 'show') {
    if (a.fromSeat !== 0 && a.toSeat !== 0) expect(a.cardKey).toBe('');
    else expect(may.has(a.cardKey)).toBe(true);
  }
  // Suggestions and accusations are made out loud, so take those out and search the rest
  const rest = JSON.stringify({
    ...v,
    history: v.history.map((h) => ({ ...h, s: '', w: '', l: '' })),
    pending: v.pending && { ...v.pending, s: '', w: '', l: '' },
    lastAnimation: a && { ...a, cardKeys: [] },
    lastClueMessage: '',
  });
  for (const c of ALL_MANOR_CARDS) {
    if (may.has(c.id)) continue;
    expect(new RegExp(`\\b${c.id}\\b`).test(rest), `card ${c.id}`).toBe(false);
    expect(rest.includes(c.label), `name ${c.label}`).toBe(false);
  }
  const roles = rest.match(/"(detective|witness|accomplice|police|reporter|innocent)"/g) ?? [];
  expect(roles.length).toBeLessThanOrEqual(1);
  expect(v.revealedSolution).toBeNull();
  if (v.pending && v.pending.disprover !== 0) expect(v.pending.matchCardKeys).toEqual([]);
  const msg = v.lastClueMessage ?? '';
  if (/ showed /.test(msg)) expect(msg).toMatch(/^You showed | showed you /);
  if (/only seize/.test(msg)) expect(v.rolesBySeat[0]).toBe('accomplice');
  for (const key of ['rolesBySeat', 'secretsBySeat', 'seenBySeat', 'usedBySeat', 'countsBySeat'] as const) {
    expect(Object.keys(v[key])).toEqual(['0']);
  }
}

/** A person pressing buttons, sometimes the wrong ones, sometimes none. */
function play(p: FakePlayer): void {
  const v = p.view;
  if (!v || p.isClosed || v.gameStatus !== 'playing' || Math.random() < 0.25) return;
  if (p.me!.botPlaysForYou && Math.random() < 0.3) p.say({ t: 'back' });
  if (p.me!.canLie && Math.random() < 0.3) p.say({ t: 'lie', on: Math.random() < 0.7 });
  if (v.pending?.disprover === 0) return p.say({ t: 'show', card: any(v.pending.matchCardKeys) });
  if (v.pending || v.activeSeat !== 0) return;
  const seat = Math.floor(Math.random() * v.seatCount);
  const cat = any(['suspect', 'weapon', 'location'] as const);
  const guess = { s: any(ids('suspect')), w: any(ids('weapon')), l: any(ids('location')) };
  const r = Math.random();
  if (r < 0.2) p.say({ t: 'power', seat, cat });
  else if (r < 0.25) p.say({ t: 'shoot', seat });
  else if (r < 0.29) p.say({ t: 'accuse', ...guess });
  else if (v.suggestsThisTurn < v.maxSuggestsThisTurn) p.say({ t: 'suggest', ...guess });
  else p.say({ t: 'end' });
}

export function leakTests(games: number): void {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());
  test(`${games} random games end and never leak`, () => {
    let views = 0;
    let problem: unknown;
    for (let g = 0; g < games; g++) {
      const table = new Table('ABCDE', false);
      const people = Array.from({ length: 1 + Math.floor(Math.random() * 6) }, () => sit(table));
      for (const p of people) {
        p.onView = (v) => {
          views++;
          // The table ignores errors thrown while sending, so keep them and fail below
          try {
            checkView(v);
          } catch (e) {
            problem ??= e;
          }
        };
      }
      people[0].say({ t: 'set', size: 3 + Math.floor(Math.random() * 4), mode: any(['team', 'ffa']), rolesOn: Math.random() < 0.85 });
      people[0].say({ t: 'start' });
      let s = 0;
      for (; s < 7200 && people[0].view!.gameStatus === 'playing'; s++) {
        for (const p of people) play(p);
        vi.advanceTimersByTime(1000);
        if (problem) throw problem;
      }
      expect(s, 'game never ended').toBeLessThan(7200);
      table.close('idle');
    }
    expect(views).toBeGreaterThan(games * 20);
  }, 60_000);
}
