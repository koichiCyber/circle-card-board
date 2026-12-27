# Online play: build plan

**Goal:** strangers and friends share a table, bots fill the rest, and no browser ever receives a hidden value.

**Architecture:** the existing rules class runs on the server inside a host-neutral `Table`. A Cloudflare
Durable Object wraps each `Table`; another one hands out public tables. The browser swaps the solo rules
class for an `OnlineGame` with the same methods, so the 3D scene hardly changes.

**Spec:** [online play design](../specs/2026-12-27-online-play-design.md). Built in this session, without
separate commits until the owner asks for them.

## Fixed values

Turn 30 s · show a card 12 s · countdown 20 s · bot after 15 s away or 2 missed turns · empty table closes
after 2 min · 6 seats, bots fill to 4 (public) · 5-letter codes · names 16 characters.

## Tasks

1. **Rules with several people** (`src/game/boardState.ts`)
   - `startTable({ names, humanSeats, mode, rolesOn, maxRounds })`, `setHuman(seat, on)`,
     `armLie(seat, on)`, `online` option, `onTurnTimeout(seat)` callback.
   - Private messages go through `tell(seat, text)`. This includes refusals: "Accomplice can only seize
     from round 4" would otherwise announce the Accomplice to the table.
   - Test: full games with 0 to 6 people end; a lie takes as long as an honest "none"; solo is unchanged.
2. **Private view** (`src/game/view.ts`)
   - `buildView(manager, seat): BoardStateSnapshot`, rotated so the viewer is seat 0, built from an allow-list.
   - Test: 200 games; walk every view and fail on any card key, role or answer the viewer should not have.
3. **Table** (`server/table.ts`, messages in `src/net/protocol.ts`)
   - Joining, host, settings, countdown, start, actions, takeover, return, closing.
   - Test with a fake clock: wrong seat, wrong moment, bad values, flooding, reconnect, host leaving.
4. **Worker** (`server/worker.ts`, `server/wrangler.jsonc`)
   - `POST /find`, `POST /new`, `GET /room/CODE` (WebSocket). Origin check.
5. **Client** (`src/net/OnlineGame.ts`, `src/ui/OnlinePanel.ts`, `src/main.ts`, HUD)
   - Menu, lobby, link, countdown, "Lie next time", "I'm back", Bot tags, reconnecting notice.
6. **Browsers**: several real browsers against the local server finish private and public games.

## Most likely to bite

- Two people arrive with the same name, or a bot's name: the second becomes "Name 2".
- A public table starts while you are joining: the client looks for another.
- The same seat opens in two tabs: the newer one plays, the older one says so and stops.
- A person returns during the bot's turn: they get at least 10 seconds.
- The server is unreachable: a clear message, and solo still works.
