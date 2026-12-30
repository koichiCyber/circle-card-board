import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { BoardStateManager } from '../src/game/boardState';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

test.each([2, 3, 4, 5, 6])('solo with %i seats runs to the end without a server', (seats) => {
  for (let g = 0; g < 10; g++) {
    const m = new BoardStateManager(4, 'team');
    m.createRoom('Ann');
    while (m.getSnapshot().seatCount < seats) m.addLobbyPlayer('');
    while (m.getSnapshot().seatCount > seats) m.removeLobbyPlayer(1);
    m.startGame();
    let asked = false;
    for (let s = 0; s < 3600 && m.getSnapshot().gameStatus === 'playing'; s++) {
      const v = m.getSnapshot();
      if (v.pending?.disprover === 0) {
        // Solo never shows a card for you: it waits
        if (!asked) {
          asked = true;
          vi.advanceTimersByTime(60_000);
          expect(m.getSnapshot().pending?.disprover).toBe(0);
        }
        if (v.pending.canLie) m.withholdAsAccomplice();
        else m.disproveWithCard(v.pending.matchCardKeys[0]);
      } else if (v.activeSeat === 0 && !v.pending && s % 3 === 0) {
        if (!m.suggest('s1', 'w1', 'l1')) m.endTurn();
      }
      vi.advanceTimersByTime(1000);
    }
    expect(m.getSnapshot().gameStatus).toBe('won');
    m.dispose();
  }
});
