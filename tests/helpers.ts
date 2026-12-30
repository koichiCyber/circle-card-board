import { Table, type Connection } from '../server/table';
import type { ClientMessage, LobbyInfo, SeatInfo, ServerMessage } from '../src/net/protocol';
import type { BoardStateSnapshot } from '../src/types';

export class FakePlayer implements Connection {
  token = '';
  lobby: LobbyInfo | null = null;
  view: BoardStateSnapshot | null = null;
  me: SeatInfo | null = null;
  refused: string | null = null;
  closedWhy: string | null = null;
  isClosed = false;
  /** Stops answering, like a phone that lost its signal. */
  dead = false;
  private pingedAt = 0;
  onView?: (view: BoardStateSnapshot) => void;

  constructor(readonly table: Table) {}
  send(data: string): void {
    if (this.dead) return;
    if (this.token && Date.now() - this.pingedAt >= 5000) {
      this.pingedAt = Date.now();
      this.say({ t: 'ping' });
    }
    const m = JSON.parse(data) as ServerMessage;
    if (m.t === 'you') this.token = m.token;
    else if (m.t === 'lobby') this.lobby = m.lobby;
    else if (m.t === 'view') {
      this.view = m.view;
      this.me = m.me;
      this.onView?.(m.view);
    } else if (m.t === 'tick') {
      this.view!.turnTimeLeft = m.left;
      this.me!.answerTimeLeft = m.answer;
    } else if (m.t === 'refused') this.refused = m.why;
    else if (m.t === 'closed') this.closedWhy = m.why;
  }
  close(): void {
    this.isClosed = true;
  }
  say(m: ClientMessage | Record<string, unknown>): void {
    this.table.receive(this, JSON.stringify(m));
  }
  hangUp(): void {
    this.table.drop(this);
  }
}

export function sit(table: Table, name = 'Detective', token?: string): FakePlayer {
  const p = new FakePlayer(table);
  p.say({ t: 'join', name, token });
  return p;
}
