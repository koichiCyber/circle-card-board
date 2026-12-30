import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { cleanName } from '../server/names';
import { Table, TIMES } from '../server/table';
import { BoardStateManager } from '../src/game/boardState';
import { SILENCE_MAX } from '../src/net/protocol';
import { FakePlayer, sit } from './helpers';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());
const wait = (s: number) => vi.advanceTimersByTime(s * 1000);
const guess = { s: 's0', w: 'w0', l: 'l0' };

/** Runs until someone's turn comes round. */
function untilTurnOf(people: FakePlayer[], limit = 600): FakePlayer {
  for (let i = 0; i < limit; i++) {
    const p = people.find((q) => q.view!.activeSeat === 0 && !q.view!.pending);
    if (p) return p;
    for (const q of people) {
      const pending = q.view!.pending;
      if (pending?.disprover === 0) q.say({ t: 'show', card: pending.matchCardKeys[0] });
    }
    wait(1);
  }
  throw new Error('no turn came');
}

describe('lobby', () => {
  test('friends join, bots fill to the chosen size', () => {
    const t = new Table('ABCDE', false);
    const [a, b] = [sit(t, 'Ann'), sit(t, 'Bo')];
    b.say({ t: 'start' });
    expect(b.view).toBeNull();
    a.say({ t: 'set', size: 5, mode: 'ffa', maxRounds: 999 });
    expect(b.lobby).toMatchObject({ size: 5, mode: 'ffa', maxRounds: 20 });
    a.say({ t: 'start' });
    expect(a.view!.seatCount).toBe(5);
    expect(a.view!.botSeats).toHaveLength(3);
    expect(a.view!.playerNames[0]).toBe('Ann');
    expect(b.view!.playerNames[0]).toBe('Bo');
    expect(new Set(a.view!.playerNames).size).toBe(5);
    expect(sit(t, 'Late').refused).toBe('started');
  });

  test('a public table counts down, fills to four and is listed', () => {
    const seen: [number, boolean][] = [];
    const t = new Table('ABCDE', true, { onListing: (n, open) => seen.push([n, open]) });
    const a = sit(t);
    a.say({ t: 'start' });
    expect(a.view).toBeNull();
    expect(a.lobby!.startsIn).toBe(TIMES.countdown);
    wait(TIMES.countdown);
    expect(a.view!.seatCount).toBe(4);
    expect(seen[0]).toEqual([1, true]);
    expect(seen.at(-1)).toEqual([1, false]);
  });

  test('six people start a public table at once; a seventh is refused', () => {
    const t = new Table('ABCDE', true);
    const all = Array.from({ length: 6 }, () => sit(t));
    expect(all.every((p) => p.view!.seatCount === 6 && p.view!.botSeats.length === 0)).toBe(true);
    const p = new Table('ABCDE', false);
    for (let i = 0; i < 6; i++) sit(p);
    expect(sit(p).refused).toBe('full');
  });

  test('host keeps the role through a reload, and it passes on when they leave', () => {
    const t = new Table('ABCDE', false);
    const [a, b] = [sit(t, 'Ann'), sit(t, 'Bo')];
    a.hangUp();
    const again = sit(t, 'x', a.token);
    expect(again.lobby!.players[0]).toMatchObject({ name: 'Ann', host: true, you: true });
    again.hangUp();
    wait(TIMES.awayInLobby);
    expect(b.lobby!.players).toEqual([{ name: 'Bo', host: true, you: true, away: false }]);
  });
});

describe('play', () => {
  function two() {
    const t = new Table('ABCDE', false);
    const people = [sit(t, 'Ann'), sit(t, 'Bo')];
    people[0].say({ t: 'set', rolesOn: false });
    people[0].say({ t: 'start' });
    return { t, people };
  }

  test('only the player whose turn it is may act, and only with real cards', () => {
    const { people } = two();
    const p = untilTurnOf(people);
    const other = people.find((q) => q !== p)!;
    const turn = p.view!.turnNumber;
    other.say({ t: 'end' });
    other.say({ t: 'suggest', ...guess });
    p.say({ t: 'suggest', s: 'w0', w: 'w0', l: 'l0' });
    p.say({ t: 'suggest', s: '__proto__', w: 'w0', l: 'l0' });
    p.say({ t: 'shoot', seat: 1.5 });
    p.say({ t: 'nonsense' });
    p.table.receive(p, 'not json');
    p.table.receive(p, 'null');
    expect(p.view!.turnNumber).toBe(turn);
    expect(p.view!.history.filter((h) => h.by === 0)).toHaveLength(0);
    p.say({ t: 'suggest', ...guess });
    expect(p.view!.history.at(-1)).toMatchObject({ by: 0, ...guess });
  });

  test('after two missed turns a bot plays, until "back"', () => {
    const { people } = two();
    const p = people[0];
    for (let i = 0; i < 1500 && !p.me!.botPlaysForYou; i++) {
      expect(p.view!.gameStatus).toBe('playing');
      wait(1);
    }
    expect(p.me!.botPlaysForYou).toBe(true);
    expect(p.view!.botSeats).toContain(0);
    p.say({ t: 'back' });
    expect(p.me!.botPlaysForYou).toBe(false);
    expect(p.view!.botSeats).not.toContain(0);
  });

  test('a card is shown for you after 12 seconds', () => {
    for (let tries = 0; tries < 200; tries++) {
      const { t, people } = two();
      const p = untilTurnOf(people);
      const other = people.find((q) => q !== p)!;
      p.say({ t: 'suggest', ...guess });
      for (let i = 0; i < 12 && p.view!.pending && other.view!.pending?.disprover !== 0; i++) wait(1);
      if (other.view!.pending?.disprover !== 0) {
        t.close('idle');
        continue;
      }
      wait(TIMES.answer - 2); // the clock ticks on whole seconds
      expect(other.view!.pending?.disprover).toBe(0);
      wait(3);
      expect(other.view!.pending).toBeNull();
      expect(p.view!.lastClueMessage).toMatch(/showed you/);
      return;
    }
    throw new Error('never asked');
  });

  test('a dropped player gets the same seat back, after a bot held it', () => {
    const { t, people } = two();
    const [a, b] = people;
    const hand = a.view!.cards.filter((c) => c.ownerSeat === 0).map((c) => c.cardKey);
    a.hangUp();
    wait(TIMES.awayInGame + 1);
    expect(b.view!.botSeats).toHaveLength(3);
    const back = sit(t, 'whoever', a.token);
    expect(back.view!.playerNames[0]).toBe('Ann');
    expect(back.view!.cards.filter((c) => c.ownerSeat === 0).map((c) => c.cardKey)).toEqual(hand);
    expect(b.view!.botSeats).toHaveLength(2);
    const second = sit(t, 'whoever', a.token);
    expect(back.closedWhy).toBe('elsewhere');
    back.hangUp();
    expect(second.view).not.toBeNull();
    wait(TIMES.awayInGame + 1);
    expect(b.view!.botSeats).toHaveLength(2);
  });

  test('a player who goes silent without hanging up is replaced too', () => {
    const { people } = two();
    const [a, b] = people;
    a.dead = true;
    wait(SILENCE_MAX + TIMES.awayInGame + 1);
    expect(a.isClosed).toBe(true);
    expect(b.isClosed).toBe(false);
    expect(b.view!.botSeats).toHaveLength(3);
  });

  test('everyone gone: the table closes', () => {
    const closed = vi.fn();
    const t = new Table('ABCDE', false, { onClosed: closed });
    const a = sit(t);
    a.say({ t: 'start' });
    a.say({ t: 'leave' });
    wait(TIMES.empty - 1);
    expect(closed).not.toHaveBeenCalled();
    wait(2);
    expect(closed).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  test('flooding and huge messages are cut off', () => {
    const t = new Table('ABCDE', false);
    const a = sit(t);
    for (let i = 0; i < 60; i++) a.say({ t: 'end' });
    expect(a.closedWhy).toBe('flood');
    const b = sit(t);
    b.say({ t: 'join', name: 'x'.repeat(5000) });
    expect(b.isClosed).toBe(true);
  });

  test('play again returns everyone to the lobby', () => {
    const { people } = two();
    for (let i = 0; i < 7200 && people[0].view!.gameStatus === 'playing'; i++) wait(1);
    people[1].say({ t: 'again' });
    expect(people[0].lobby!.players).toHaveLength(2);
    people[0].view = null;
    people[0].say({ t: 'start' });
    expect(people[0].view).not.toBeNull();
  });
});

test('a lie looks and takes exactly as long as an honest "none"', () => {
  const timeline = (lie: boolean): string | null => {
    const m = new BoardStateManager(3, 'team', { answerSeconds: 12, onTurnTimeout: () => {} });
    m.startTable({ names: ['A', 'B', 'C'], humanSeats: [0, 1, 2], mode: 'team', rolesOn: true, maxRounds: 8 });
    const s = m.getSnapshot();
    const cards = (seat: number, cat: string) =>
      s.cards.find((c) => c.ownerSeat === seat && c.category === cat)?.cardKey;
    if (s.rolesBySeat[1] !== 'accomplice') return m.dispose(), null;
    const from = (cat: string) => (lie ? cards(1, cat) : undefined) ?? cards(0, cat);
    const [a, b, c] = [from('suspect'), from('weapon'), from('location')];
    if (!a || !b || !c || (lie && ![a, b, c].some((k) => s.cards.some((x) => x.cardKey === k && x.ownerSeat === 1)))) {
      return m.dispose(), null;
    }
    m.armLie(1, lie);
    const out: string[] = [];
    const t0 = Date.now();
    m.subscribe((v) => out.push(`${Date.now() - t0} ${v.pending?.checkingSeat} ${v.pending?.disprover} ${m.clueFor(2)}`));
    m.suggest(a, b, c);
    vi.advanceTimersByTime(3000);
    m.dispose();
    return out.join('\n');
  };
  const run = (lie: boolean): string => {
    for (let i = 0; i < 500; i++) {
      const t = timeline(lie);
      if (t) return t;
    }
    throw new Error('no deal fits');
  };
  expect(run(true)).toBe(run(false));
});

test('names are tidied, filtered and unique', () => {
  expect(cleanName('  Ann   Lee ', [])).toBe('Ann Lee');
  expect(cleanName('Ann', ['ann'])).toBe('Ann 2');
  expect(cleanName('Miss Rhodes', [])).toBe('Miss Rhodes 2');
  expect(cleanName('Cassandra', [])).toBe('Cassandra');
  expect(cleanName('F.u-c k', [])).toBe('Guest');
  expect(cleanName('\u202e<b>', [])).toBe('b');
  expect(cleanName(null, [])).toBe('Guest');
  expect(cleanName('Nguyễn Đạt', [])).toBe('Nguyễn Đạt');
  expect([...cleanName('x'.repeat(40), ['x'.repeat(16)])].length).toBeLessThanOrEqual(16);
});
