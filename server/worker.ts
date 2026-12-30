import { DurableObject } from 'cloudflare:workers';
import { CODE_PATTERN, MAX_SEATS, type ServerMessage } from '../src/net/protocol';
import { Table } from './table';

interface Env {
  ROOMS: DurableObjectNamespace<Room>;
  MATCHMAKER: DurableObjectNamespace<Matchmaker>;
  NEW_TABLES: RateLimit;
  /** Sites allowed to connect, separated by commas. */
  SITES: string;
}

const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
/** A public lobby lasts 20 seconds, so an older listing belongs to a table that died. */
const LISTING_LIFE = 40_000;
/** How long a seat is kept for someone who was sent to a table and is still connecting. */
const HOLD = 4_000;

function newCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(5));
  // 24 letters do not divide 256 exactly; the tiny bias does not matter for a table code
  return Array.from(bytes, (b) => LETTERS[b % LETTERS.length]).join('');
}

/** One table, alive for as long as people are at it. */
export class Room extends DurableObject<Env> {
  private table: Table | null = null;

  open(code: string, isPublic: boolean): boolean {
    if (this.table) return false;
    this.table = new Table(code, isPublic, {
      onListing: (people, open) => {
        this.ctx.waitUntil(this.env.MATCHMAKER.getByName('main').list(code, people, open));
      },
      onClosed: () => {
        this.table = null;
      },
    });
    return true;
  }

  async fetch(): Promise<Response> {
    const { 0: client, 1: socket } = new WebSocketPair();
    socket.accept();
    const table = this.table;
    if (!table) {
      const gone: ServerMessage = { t: 'refused', why: 'gone' };
      socket.send(JSON.stringify(gone));
      socket.close();
    } else {
      socket.addEventListener('message', (e) => table.receive(socket, e.data));
      socket.addEventListener('close', () => table.drop(socket));
      socket.addEventListener('error', () => table.drop(socket));
    }
    return new Response(null, { status: 101, webSocket: client });
  }
}

/** Sends people looking for a game to the fullest open table. */
export class Matchmaker extends DurableObject<Env> {
  private readonly tables = new Map<string, { people: number; at: number; holds: number[] }>();

  list(code: string, people: number, open: boolean): void {
    if (!open || people === 0) {
      this.tables.delete(code);
      return;
    }
    const holds = this.tables.get(code)?.holds ?? [];
    // Someone new sat down, so one of the held seats is used
    if (people > (this.tables.get(code)?.people ?? 0)) holds.shift();
    this.tables.set(code, { people, at: Date.now(), holds });
  }

  async find(not: string | null): Promise<string> {
    const now = Date.now();
    let best: string | null = null;
    let most = -1;
    for (const [code, t] of this.tables) {
      if (now - t.at > LISTING_LIFE) {
        this.tables.delete(code);
        continue;
      }
      t.holds = t.holds.filter((h) => now - h < HOLD);
      const people = t.people + t.holds.length;
      if (code !== not && people < MAX_SEATS && people > most) {
        best = code;
        most = people;
      }
    }
    if (best) {
      this.tables.get(best)!.holds.push(now);
      return best;
    }
    // Listed before the table exists, so people arriving together share it
    const code = newCode();
    this.tables.set(code, { people: 0, at: now, holds: [now] });
    await openRoom(this.env, code, true);
    return code;
  }
}

async function openRoom(env: Env, code: string, isPublic: boolean): Promise<boolean> {
  return env.ROOMS.getByName(code).open(code, isPublic);
}

function siteAllowed(origin: string | null, env: Env): boolean {
  if (!origin) return false;
  if (env.SITES.split(',').includes(origin)) return true;
  try {
    return ['localhost', '127.0.0.1'].includes(new URL(origin).hostname);
  } catch {
    return false;
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const origin = request.headers.get('Origin');
    if (!siteAllowed(origin, env)) return new Response('Not allowed', { status: 403 });
    const headers = { 'Access-Control-Allow-Origin': origin!, Vary: 'Origin' };

    if (request.method === 'POST' && (url.pathname === '/find' || url.pathname === '/new')) {
      const ip = request.headers.get('CF-Connecting-IP') ?? 'local';
      const { success } = await env.NEW_TABLES.limit({ key: ip });
      if (!success) return new Response('Too many tables', { status: 429, headers });
      if (url.pathname === '/find') {
        const code = await env.MATCHMAKER.getByName('main').find(url.searchParams.get('not'));
        return Response.json({ code }, { headers });
      }
      for (;;) {
        const code = newCode();
        if (await openRoom(env, code, false)) return Response.json({ code }, { headers });
      }
    }

    const code = url.pathname.match(/^\/room\/([A-Z]+)$/)?.[1];
    if (code && CODE_PATTERN.test(code)) {
      if (request.headers.get('Upgrade') !== 'websocket') {
        return new Response('Expected a WebSocket', { status: 426, headers });
      }
      return env.ROOMS.getByName(code).fetch(request);
    }
    return new Response('Not found', { status: 404, headers });
  },
} satisfies ExportedHandler<Env>;
