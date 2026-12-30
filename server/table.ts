import { BoardStateManager } from '../src/game/boardState';
import { buildView } from '../src/game/view';
import {
  MAX_SEATS,
  SILENCE_MAX,
  type ClientMessage,
  type JoinError,
  type LobbyInfo,
  type SeatInfo,
  type ServerMessage,
} from '../src/net/protocol';
import { INVESTIGATORS, MANOR_CARD_BY_KEY, type CardCategory, type GameMode } from '../src/types';
import { cleanName } from './names';

export const TIMES = {
  answer: 12,
  countdown: 20,
  /** Seconds away before a bot takes the seat. */
  awayInGame: 15,
  awayInLobby: 10,
  missedTurns: 2,
  empty: 120,
  finished: 600,
  lobby: 1800,
};
const PUBLIC_MIN_SEATS = 4;
const MAX_MESSAGE = 1000;
const BURST = 25;
const PER_SECOND = 8;

/** One browser's connection. */
export interface Connection {
  send(data: string): void;
  close(): void;
}

interface Player {
  token: string;
  name: string;
  connection: Connection | null;
  seat: number | null;
  /** Seconds since this connection last said anything. */
  silent: number;
  /** Seconds since the connection dropped. */
  away: number;
  missed: number;
  idle: boolean;
  /** The last full view sent, without its clocks, so a passing second costs a few bytes. */
  lastView: string;
}

export interface TableHooks {
  /** Called when a public table opens, fills up or stops taking people. */
  onListing?: (people: number, open: boolean) => void;
  onClosed?: () => void;
}

function shuffle<T>(items: readonly T[]): T[] {
  const list = [...items];
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

const isCategory = (v: unknown): v is CardCategory =>
  v === 'suspect' || v === 'weapon' || v === 'location';
const isCard = (v: unknown, category: CardCategory): v is string =>
  typeof v === 'string' &&
  Object.hasOwn(MANOR_CARD_BY_KEY, v) &&
  MANOR_CARD_BY_KEY[v].category === category;

/** One table: its people, its lobby and its game. Knows nothing about Cloudflare. */
export class Table {
  private players: Player[] = [];
  private hostToken = '';
  private size = 4;
  private mode: GameMode = 'team';
  private rolesOn = true;
  private maxRounds = 8;
  private startsIn: number | null = null;
  private emptyFor = 0;
  private stageFor = 0;
  private gameId = '';
  private closed = false;
  private stage: 'lobby' | 'game' = 'lobby';
  private readonly budgets = new Map<Connection, { left: number; at: number }>();
  private readonly clock: ReturnType<typeof setInterval>;
  private readonly game = new BoardStateManager(4, 'team', {
    answerSeconds: TIMES.answer,
    onTurnTimeout: (seat) => this.missTurn(seat),
  });

  constructor(
    private readonly code: string,
    private readonly isPublic: boolean,
    private readonly hooks: TableHooks = {}
  ) {
    this.clock = setInterval(() => this.tick(), 1000);
    this.game.subscribe(() => this.sendViews());
  }

  public receive(connection: Connection, raw: unknown): void {
    if (this.closed) return;
    if (typeof raw !== 'string' || raw.length > MAX_MESSAGE || !this.withinBudget(connection)) {
      this.send(connection, { t: 'closed', why: 'flood' });
      this.drop(connection);
      connection.close();
      return;
    }
    let msg: ClientMessage;
    try {
      msg = JSON.parse(raw) as ClientMessage;
    } catch {
      return;
    }
    if (typeof msg !== 'object' || msg === null) return;
    const player = this.players.find((p) => p.connection === connection);
    if (msg.t === 'join') {
      if (!player) this.join(connection, msg.name, msg.token);
      return;
    }
    if (!player) return;
    player.silent = 0;
    if (msg.t === 'ping') this.send(connection, { t: 'pong' });
    else this.handle(player, msg);
  }

  public drop(connection: Connection): void {
    this.budgets.delete(connection);
    const player = this.players.find((p) => p.connection === connection);
    if (!player) return;
    player.connection = null;
    player.away = 0;
    if (this.stage === 'lobby') this.lobbyChanged();
  }

  public close(why: 'empty' | 'idle'): void {
    if (this.closed) return;
    this.closed = true;
    clearInterval(this.clock);
    this.game.dispose();
    for (const p of this.players) {
      if (!p.connection) continue;
      this.send(p.connection, { t: 'closed', why });
      p.connection.close();
    }
    this.players = [];
    if (this.isPublic) this.hooks.onListing?.(0, false);
    this.hooks.onClosed?.();
  }

  private withinBudget(connection: Connection): boolean {
    const now = Date.now();
    const b = this.budgets.get(connection) ?? { left: BURST, at: now };
    b.left = Math.min(BURST, b.left + ((now - b.at) / 1000) * PER_SECOND) - 1;
    b.at = now;
    this.budgets.set(connection, b);
    return b.left >= 0;
  }

  private join(connection: Connection, name: unknown, token: unknown): void {
    const known = this.players.find((p) => typeof token === 'string' && p.token === token);
    if (known) {
      if (known.connection) {
        const old = known.connection;
        known.connection = null;
        this.send(old, { t: 'closed', why: 'elsewhere' });
        old.close();
      }
      known.connection = connection;
      known.silent = 0;
      known.away = 0;
      known.lastView = '';
      this.send(connection, { t: 'you', token: known.token });
      if (this.stage === 'lobby') this.lobbyChanged();
      else {
        this.takeSeatBack(known);
        this.sendViews();
      }
      return;
    }
    const refuse = (why: JoinError) => {
      this.send(connection, { t: 'refused', why });
      connection.close();
    };
    if (this.stage !== 'lobby') return refuse('started');
    if (this.players.length >= MAX_SEATS) return refuse('full');

    const player: Player = {
      token: crypto.randomUUID(),
      name: cleanName(name, this.players.map((p) => p.name)),
      connection,
      seat: null,
      silent: 0,
      away: 0,
      missed: 0,
      idle: false,
      lastView: '',
    };
    this.players.push(player);
    this.send(connection, { t: 'you', token: player.token });
    this.lobbyChanged();
    this.startIfFull();
  }

  private handle(player: Player, msg: ClientMessage): void {
    if (msg.t === 'leave') {
      this.remove(player);
      return;
    }
    if (this.stage === 'lobby') {
      if (this.isPublic || player.token !== this.hostToken) return;
      if (msg.t === 'set') {
        if (msg.mode === 'team' || msg.mode === 'ffa') this.mode = msg.mode;
        if (typeof msg.rolesOn === 'boolean') this.rolesOn = msg.rolesOn;
        if (Number.isFinite(msg.maxRounds)) {
          this.maxRounds = Math.max(4, Math.min(20, Math.round(msg.maxRounds!)));
        }
        if (Number.isFinite(msg.size)) {
          this.size = Math.max(3, Math.min(MAX_SEATS, Math.round(msg.size!)));
        }
        this.lobbyChanged();
      } else if (msg.t === 'start') {
        this.start();
      }
      return;
    }

    const seat = player.seat;
    if (seat === null) return;
    const state = this.game.getSnapshot();
    if (msg.t === 'again') {
      if (state.gameStatus === 'won') this.backToLobby();
      return;
    }
    if (msg.t === 'back') {
      this.takeSeatBack(player);
      this.sendViews();
      return;
    }
    if (player.idle || state.gameStatus !== 'playing') return;
    if (msg.t === 'lie') {
      this.game.armLie(seat, msg.on === true);
      return;
    }
    if (msg.t === 'show') {
      if (state.pending?.disprover === seat && typeof msg.card === 'string') {
        this.game.disproveWithCard(msg.card);
      }
      return;
    }

    // Everything else is for the player whose turn it is
    if (state.activeSeat !== seat || state.pending) return;
    player.missed = 0;
    switch (msg.t) {
      case 'suggest':
      case 'accuse':
        if (!isCard(msg.s, 'suspect') || !isCard(msg.w, 'weapon') || !isCard(msg.l, 'location')) return;
        this.game[msg.t](msg.s, msg.w, msg.l);
        break;
      case 'power': {
        const target = this.toSeat(player, msg.seat);
        this.game.useRolePower(target, isCategory(msg.cat) ? msg.cat : undefined);
        break;
      }
      case 'shoot': {
        const target = this.toSeat(player, msg.seat);
        if (target !== undefined) this.game.shootPlayer(target);
        break;
      }
      case 'end':
        this.game.endTurn();
        break;
    }
  }

  /** Each player counts seats from their own chair. */
  private toSeat(player: Player, seen: unknown): number | undefined {
    const n = this.game.getSnapshot().seatCount;
    if (!Number.isInteger(seen) || (seen as number) < 0 || (seen as number) >= n) return undefined;
    return ((seen as number) + player.seat!) % n;
  }

  private remove(player: Player): void {
    const connection = player.connection;
    player.connection = null;
    this.players = this.players.filter((p) => p !== player);
    connection?.close();
    if (this.stage === 'lobby') this.lobbyChanged();
    else if (player.seat !== null) this.game.setHuman(player.seat, false);
  }

  private start(): void {
    const people = shuffle(this.players.filter((p) => p.connection));
    if (people.length === 0) return;
    this.players = this.players.filter((p) => p.connection);
    const seats = Math.max(people.length, this.isPublic ? PUBLIC_MIN_SEATS : this.size);
    const bots = shuffle(INVESTIGATORS.map((i) => i.name)).slice(0, seats - people.length);
    const order = shuffle<Player | string>([...people, ...bots]);
    order.forEach((who, seat) => {
      if (typeof who === 'string') return;
      who.seat = seat;
      who.missed = 0;
      who.idle = false;
      who.lastView = '';
    });
    this.gameId = crypto.randomUUID();
    this.stage = 'game';
    this.startsIn = null;
    this.stageFor = 0;
    this.list();
    this.game.startTable({
      names: order.map((who) => (typeof who === 'string' ? who : who.name)),
      humanSeats: people.map((p) => p.seat!),
      mode: this.mode,
      rolesOn: this.rolesOn,
      maxRounds: this.maxRounds,
    });
  }

  private startIfFull(): void {
    if (this.isPublic && this.players.filter((p) => p.connection).length >= MAX_SEATS) this.start();
  }

  private backToLobby(): void {
    this.stage = 'lobby';
    this.stageFor = 0;
    this.startsIn = null;
    this.game.backToLobby();
    this.players = this.players.filter((p) => p.connection);
    for (const p of this.players) p.seat = null;
    this.lobbyChanged();
    this.startIfFull();
  }

  private missTurn(seat: number): void {
    const player = this.players.find((p) => p.seat === seat);
    if (!player) return;
    player.missed += 1;
    if (player.missed < TIMES.missedTurns) return;
    player.idle = true;
    this.game.setHuman(seat, false);
    this.sendViews();
  }

  private takeSeatBack(player: Player): void {
    player.idle = false;
    player.missed = 0;
    if (player.seat !== null) this.game.setHuman(player.seat, true);
  }

  private tick(): void {
    for (const p of [...this.players]) {
      if (!p.connection || ++p.silent < SILENCE_MAX) continue;
      const lost = p.connection;
      this.drop(lost);
      lost.close();
    }
    const here = this.players.filter((p) => p.connection).length;
    this.emptyFor = here === 0 ? this.emptyFor + 1 : 0;
    if (this.emptyFor >= TIMES.empty) return this.close('empty');

    for (const p of [...this.players]) {
      if (p.connection) continue;
      p.away += 1;
      if (this.stage === 'lobby') {
        if (p.away >= TIMES.awayInLobby) this.remove(p);
      } else if (p.away === TIMES.awayInGame && p.seat !== null) {
        this.game.setHuman(p.seat, false);
      }
    }

    const finished = this.stage === 'game' && this.game.getSnapshot().gameStatus === 'won';
    if (this.stage === 'lobby' || finished) {
      this.stageFor += 1;
      if (this.stageFor >= (finished ? TIMES.finished : TIMES.lobby)) return this.close('idle');
    }

    if (this.stage === 'lobby' && this.startsIn !== null) {
      this.startsIn -= 1;
      if (this.startsIn <= 0) this.start();
      else this.sendLobby();
    }
  }

  private lobbyChanged(): void {
    const here = this.players.filter((p) => p.connection);
    if (!here.some((p) => p.token === this.hostToken)) {
      // Keep a host who may be reloading, unless they are gone for good
      const host = this.players.find((p) => p.token === this.hostToken);
      if (!host) this.hostToken = (here[0] ?? this.players[0])?.token ?? '';
    }
    this.size = Math.max(this.size, this.players.length);
    if (this.isPublic) {
      if (here.length === 0) this.startsIn = null;
      else this.startsIn ??= TIMES.countdown;
    }
    this.list();
    this.sendLobby();
  }

  private list(): void {
    if (!this.isPublic) return;
    const open = this.stage === 'lobby' && this.players.length < MAX_SEATS;
    this.hooks.onListing?.(this.players.length, open);
  }

  private sendLobby(): void {
    for (const p of this.players) {
      if (!p.connection) continue;
      const lobby: LobbyInfo = {
        code: this.code,
        isPublic: this.isPublic,
        players: this.players.map((q) => ({
          name: q.name,
          host: !this.isPublic && q.token === this.hostToken,
          you: q === p,
          away: !q.connection,
        })),
        size: this.size,
        mode: this.mode,
        rolesOn: this.rolesOn,
        maxRounds: this.maxRounds,
        startsIn: this.startsIn,
      };
      this.send(p.connection, { t: 'lobby', lobby });
    }
  }

  private sendViews(): void {
    if (this.stage !== 'game') return;
    const full = this.game.getSnapshot();
    for (const p of this.players) {
      if (!p.connection || p.seat === null) continue;
      const view = buildView(full, p.seat, this.game.clueFor(p.seat));
      const me: SeatInfo = {
        gameId: this.gameId,
        botPlaysForYou: p.idle,
        canLie: this.game.canLie(p.seat),
        lieArmed: this.game.isLieArmed(p.seat),
        answerTimeLeft: this.game.getAnswerTimeLeft(),
      };
      const still = JSON.stringify([{ ...view, turnTimeLeft: 0 }, { ...me, answerTimeLeft: 0 }]);
      if (still === p.lastView) {
        this.send(p.connection, { t: 'tick', left: view.turnTimeLeft, answer: me.answerTimeLeft });
      } else {
        p.lastView = still;
        this.send(p.connection, { t: 'view', view, me });
      }
    }
  }

  private send(connection: Connection, msg: ServerMessage): void {
    try {
      connection.send(JSON.stringify(msg));
    } catch {
      // The close event follows and frees the seat
    }
  }
}
