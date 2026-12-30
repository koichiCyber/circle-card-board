import { BALANCE } from '../game/balance';
import { BoardStateManager, type BoardStateListener } from '../game/boardState';
import { notebookMarkKey } from '../game/evidence';
import { generateCircularSlots } from '../game/slots';
import type { BoardStateSnapshot, CardCategory, NotebookMark, PovMode } from '../types';
import {
  PING_EVERY,
  SILENCE_MAX,
  type ClientMessage,
  type OnlineInfo,
  type ServerMessage,
} from './protocol';

/** Everything the table, the menus and the keyboard can ask of a game, solo or online. */
export type GameDriver = Pick<
  BoardStateManager,
  | 'localSeat'
  | 'subscribe'
  | 'getSnapshot'
  | 'suggest'
  | 'accuse'
  | 'disproveWithCard'
  | 'withholdAsAccomplice'
  | 'useRolePower'
  | 'endTurn'
  | 'toggleGunAim'
  | 'shootPlayer'
  | 'setPovMode'
  | 'togglePovMode'
  | 'pickHypothesisCard'
  | 'toggleNotebook'
  | 'cycleNotebookMark'
  | 'selectCard'
  | 'flipSelectedCard'
>;

const SERVER: string =
  import.meta.env.VITE_GAME_SERVER ?? (import.meta.env.DEV ? 'http://127.0.0.1:8787' : '');
/** Without a server address the online buttons stay hidden. */
export const ONLINE_AVAILABLE = SERVER !== '';

const REQUEST_TIMEOUT = 8000;
const RECONNECT_FOR = 90_000;
const FIND_TRIES = 5;
const UNREACHABLE = 'Could not reach the game server. Check your connection, or play solo.';

/** Private windows can block storage; the game works without it. */
const store = {
  get(key: string): string | null {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set(key: string, value: string): void {
    try {
      localStorage.setItem(key, value);
    } catch {
      // Only returning to a seat after closing the page is lost
    }
  },
  remove(key: string): void {
    try {
      localStorage.removeItem(key);
    } catch {
      // Nothing was stored
    }
  },
};

const seatKey = (code: string): string => `manor-seat-${code}`;
const MARKS_KEY = 'manor-marks';

export function hasSeatAt(code: string): boolean {
  return store.get(seatKey(code)) !== null;
}

/** A game played on the server. This side only draws it, and keeps what is yours alone. */
export class OnlineGame implements GameDriver {
  public readonly localSeat = 0;
  private readonly listeners = new Set<BoardStateListener>();
  private readonly blank = new BoardStateManager(4, 'team').getSnapshot();
  private socket: WebSocket | null = null;
  private view: BoardStateSnapshot | null = null;
  private online: OnlineInfo = { stage: 'finding', reconnecting: false, lobby: null, me: null };
  private code = '';
  private name = '';
  private searching = 0;
  private lostAt: number | null = null;
  private retryTimer: number | null = null;
  /** Goes up whenever a table is joined or left, so late answers to old requests are ignored. */
  private visit = 0;
  private pingedAt = 0;
  private heardAt = 0;

  private povMode: PovMode = 'table';
  private notebookOpen = false;
  private gunAiming = false;
  private selectedCardId: string | null = null;
  private hypothesis: BoardStateSnapshot['selectedHypothesis'] = { s: null, w: null, l: null };
  private marks: Record<string, NotebookMark> = {};
  private notice: string | null = null;

  /** @param onEnded the game is over for this browser; the message says why, if it was not your choice. */
  constructor(
    private readonly onEnded: (message: string | null) => void,
    private readonly onCode: (code: string) => void
  ) {
    window.setInterval(() => this.keepAlive(), PING_EVERY);
  }

  private keepAlive(): void {
    if (this.socket?.readyState !== WebSocket.OPEN) return;
    const now = Date.now();
    if (now - this.heardAt > SILENCE_MAX * 1000) {
      // Closing a dead connection can take a minute to report back, so do not wait for it
      this.dropSocket();
      this.lostConnection();
    } else if (now - this.pingedAt >= PING_EVERY - 500) {
      this.pingedAt = now;
      this.say({ t: 'ping' });
    }
  }

  public async find(name: string): Promise<void> {
    this.begin(name, 'finding');
    this.searching = FIND_TRIES;
    await this.findNext('');
  }

  public async createTable(name: string): Promise<void> {
    this.begin(name, 'connecting');
    const visit = this.visit;
    const code = await this.ask('/new');
    if (visit !== this.visit) return;
    if (code) this.connect(code);
    else this.end(UNREACHABLE);
  }

  public joinTable(code: string, name: string): void {
    this.begin(name, 'connecting');
    this.connect(code);
  }

  public leave(): void {
    this.say({ t: 'leave' });
    this.end(null);
  }

  public setOptions(options: Omit<Extract<ClientMessage, { t: 'set' }>, 't'>): void {
    this.say({ t: 'set', ...options });
  }

  public start(): void {
    this.say({ t: 'start' });
  }

  public playAgain(): void {
    this.say({ t: 'again' });
  }

  public imBack(): void {
    this.say({ t: 'back' });
  }

  public armLie(on: boolean): void {
    this.say({ t: 'lie', on });
  }

  private begin(name: string, stage: OnlineInfo['stage']): void {
    this.visit++;
    this.name = name;
    this.searching = 0;
    this.lostAt = null;
    this.view = null;
    this.online = { stage, reconnecting: false, lobby: null, me: null };
    this.notify();
  }

  private async findNext(not: string): Promise<void> {
    const visit = this.visit;
    this.searching--;
    const code = await this.ask(`/find${not ? `?not=${not}` : ''}`);
    if (visit !== this.visit) return;
    if (code) this.connect(code);
    else this.end(UNREACHABLE);
  }

  private async ask(path: string): Promise<string | null> {
    try {
      const res = await fetch(SERVER + path, {
        method: 'POST',
        signal: AbortSignal.timeout(REQUEST_TIMEOUT),
      });
      if (!res.ok) return null;
      return ((await res.json()) as { code: string }).code;
    } catch {
      return null;
    }
  }

  private connect(code: string): void {
    this.code = code;
    const socket = new WebSocket(`${SERVER.replace(/^http/, 'ws')}/room/${code}`);
    this.socket = socket;
    const patience = window.setTimeout(() => socket.close(), REQUEST_TIMEOUT);
    socket.addEventListener('open', () => {
      window.clearTimeout(patience);
      this.heardAt = Date.now();
      this.say({ t: 'join', name: this.name, token: store.get(seatKey(code)) ?? undefined });
    });
    socket.addEventListener('message', (e) => {
      if (socket !== this.socket) return;
      this.heardAt = Date.now();
      this.hear(JSON.parse(String(e.data)) as ServerMessage);
      // Browsers slow timers down in hidden tabs, but not messages: answer those instead
      this.keepAlive();
    });
    socket.addEventListener('close', () => {
      window.clearTimeout(patience);
      if (socket === this.socket) this.lostConnection();
    });
  }

  private lostConnection(): void {
    this.socket = null;
    const neverSat = !this.online.lobby && !this.view;
    // A page that reloads mid-game deserves the same patience as a dropped one
    if (neverSat && !hasSeatAt(this.code)) {
      this.end(UNREACHABLE);
      return;
    }
    this.lostAt ??= Date.now();
    if (Date.now() - this.lostAt > RECONNECT_FOR) {
      this.end('The connection to the table was lost.');
      return;
    }
    this.online = { ...this.online, reconnecting: true };
    this.gunAiming = false;
    this.retryTimer = window.setTimeout(() => this.connect(this.code), 1500);
    this.notify();
  }

  private hear(m: ServerMessage): void {
    switch (m.t) {
      case 'pong':
        return;
      case 'you':
        store.set(seatKey(this.code), m.token);
        this.searching = 0;
        this.lostAt = null;
        this.online = { ...this.online, reconnecting: false };
        this.onCode(this.code);
        return;
      case 'lobby':
        this.view = null;
        this.online = { ...this.online, stage: 'lobby', lobby: m.lobby, me: null };
        break;
      case 'view':
        this.takeView(m.view, m.me);
        break;
      case 'tick':
        if (!this.view || !this.online.me) return;
        this.view.turnTimeLeft = m.left;
        this.online = { ...this.online, me: { ...this.online.me, answerTimeLeft: m.answer } };
        break;
      case 'refused':
        if (this.searching > 0) {
          this.dropSocket();
          void this.findNext(this.code);
          return;
        }
        store.remove(seatKey(this.code));
        this.end(
          m.why === 'full'
            ? 'That table is full.'
            : m.why === 'started'
              ? 'That game has already started.'
              : 'That table is closed.'
        );
        return;
      case 'closed':
        if (m.why !== 'elsewhere') store.remove(seatKey(this.code));
        this.end(
          m.why === 'elsewhere'
            ? 'You are playing this game in another tab.'
            : m.why === 'flood'
              ? 'You were disconnected for sending too much at once.'
              : 'The table closed because nobody was playing.'
        );
        return;
    }
    this.notify();
  }

  private takeView(view: BoardStateSnapshot, me: NonNullable<OnlineInfo['me']>): void {
    const before = this.view;
    if (this.online.me?.gameId !== me.gameId) {
      this.povMode = 'table';
      this.notebookOpen = false;
      this.gunAiming = false;
      this.selectedCardId = null;
      this.hypothesis = { s: null, w: null, l: null };
      this.marks = this.loadMarks(me.gameId);
    }
    if (before?.turnNumber !== view.turnNumber || view.pending || view.gameStatus === 'won') {
      this.gunAiming = false;
      this.selectedCardId = null;
    }
    // Your card is needed, so look at your hand
    if (view.pending?.disprover === 0 && before?.pending?.disprover !== 0) this.povMode = 'table';
    if (before?.lastClueMessage !== view.lastClueMessage) this.notice = null;

    view.slots =
      before?.seatCount === view.seatCount ? before.slots : generateCircularSlots(view.seatCount);
    this.view = view;
    this.online = { ...this.online, stage: 'game', me };
  }

  private loadMarks(gameId: string): Record<string, NotebookMark> {
    try {
      const saved = JSON.parse(store.get(MARKS_KEY) ?? '{}');
      return saved.gameId === gameId ? saved.marks : {};
    } catch {
      return {};
    }
  }

  private dropSocket(): void {
    const socket = this.socket;
    this.socket = null;
    socket?.close();
  }

  private end(message: string | null): void {
    this.visit++;
    if (this.retryTimer !== null) window.clearTimeout(this.retryTimer);
    this.retryTimer = null;
    if (message === null) store.remove(seatKey(this.code));
    this.dropSocket();
    this.view = null;
    this.onEnded(message);
  }

  private say(message: ClientMessage): void {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(message));
  }

  private notify(): void {
    const snapshot = this.getSnapshot();
    for (const listener of this.listeners) listener(snapshot);
  }

  public subscribe(listener: BoardStateListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  public getSnapshot(): BoardStateSnapshot {
    if (!this.view) return { ...this.blank, phase: 'lobby', online: this.online };
    return {
      ...this.view,
      online: this.online,
      lastClueMessage: this.notice ?? this.view.lastClueMessage,
      nbMarksBySeat: { 0: this.marks },
      povMode: this.povMode,
      notebookOpen: this.notebookOpen,
      gunAiming: this.gunAiming,
      selectedCardId: this.selectedCardId,
      selectedHypothesis: { ...this.hypothesis },
    };
  }

  /** It is your turn and nothing is waiting for an answer. */
  private myMove(): BoardStateSnapshot | null {
    const v = this.view;
    return v && v.gameStatus === 'playing' && v.activeSeat === 0 && !v.pending ? v : null;
  }

  public suggest(s: string, w: string, l: string): boolean {
    return this.guess('suggest', s, w, l);
  }

  public accuse(s: string, w: string, l: string): boolean {
    return this.guess('accuse', s, w, l);
  }

  private guess(t: 'suggest' | 'accuse', s: string, w: string, l: string): boolean {
    if (!this.myMove()) return false;
    this.say({ t, s, w, l });
    this.setPovMode('table');
    return true;
  }

  public disproveWithCard(card: string): boolean {
    if (this.view?.pending?.disprover !== 0) return false;
    this.say({ t: 'show', card });
    return true;
  }

  /** Online the Accomplice decides beforehand: see armLie. */
  public withholdAsAccomplice(): boolean {
    return false;
  }

  public useRolePower(seat?: number, cat?: CardCategory): boolean {
    if (!this.myMove()) return false;
    this.say({ t: 'power', seat, cat });
    return true;
  }

  public endTurn(): void {
    if (this.myMove()) this.say({ t: 'end' });
  }

  public toggleGunAim(): boolean {
    const v = this.myMove();
    if (!v || this.povMode !== 'table' || v.gunBulletsLeft <= 0 || v.eliminatedSeats.includes(0)) {
      return false;
    }
    const ready = Math.max(BALANCE.gunFromRound, v.gunCooldownUntilRound[0] ?? 0);
    if (v.seatCount < BALANCE.gunMinPlayers) {
      this.notice = `The revolver needs at least ${BALANCE.gunMinPlayers} players.`;
    } else if (v.round < ready) {
      this.notice = `The revolver is locked until round ${ready}.`;
    } else {
      this.gunAiming = !this.gunAiming;
      this.notify();
      return true;
    }
    this.notify();
    return false;
  }

  public shootPlayer(seat: number): boolean {
    if (!this.myMove()) return false;
    this.gunAiming = false;
    this.say({ t: 'shoot', seat });
    this.notify();
    return true;
  }

  public setPovMode(mode: PovMode): void {
    if (!this.view || this.povMode === mode) return;
    this.povMode = mode;
    this.notify();
  }

  public togglePovMode(): void {
    this.setPovMode(this.povMode === 'table' ? 'board' : 'table');
  }

  public pickHypothesisCard(cat: CardCategory, cardKey: string): void {
    if (this.view?.gameStatus !== 'playing') return;
    const key = cat === 'suspect' ? 's' : cat === 'weapon' ? 'w' : 'l';
    this.hypothesis[key] = this.hypothesis[key] === cardKey ? null : cardKey;
    this.notify();
  }

  public toggleNotebook(): void {
    if (!this.view) return;
    this.notebookOpen = !this.notebookOpen;
    this.notify();
  }

  public cycleNotebookMark(cardKey: string, seat: number): void {
    const key = notebookMarkKey(cardKey, seat);
    const order: NotebookMark[] = ['', 'x', 'q', 'v'];
    const next = order[(order.indexOf(this.marks[key] ?? '') + 1) % order.length];
    this.marks = { ...this.marks, [key]: next };
    store.set(MARKS_KEY, JSON.stringify({ gameId: this.online.me?.gameId, marks: this.marks }));
    this.notify();
  }

  public selectCard(cardId: string | null): void {
    if (this.view?.gameStatus !== 'playing') return;
    this.selectedCardId = this.selectedCardId === cardId ? null : cardId;
    this.notify();
  }

  public flipSelectedCard(): boolean {
    return false;
  }
}
