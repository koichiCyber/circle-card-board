# Online play: design

Status: approved 2026-12-27; live since 2026-12-27

## Why

Manor Mystery is live but is one person against bots. Players should be able to sit down with
other people, including strangers, and never wait long for a full table.

**Goals**
- Strangers can find a game in one click. Friends can share a private link.
- Bots fill every empty seat, so a game always starts.
- Nobody can learn a hidden card, role or answer by inspecting their browser.
- Solo play stays exactly as it is and works without the server.

**Not in the first version:** accounts, rankings, chat, spectators, joining a game in progress
(except to return to your own seat).

**It has failed if** one person leaving ruins the game for the rest, or a player can cheat with
the browser's developer tools.

## What players see

**Menu:** Play Solo · Find a Game · Play with Friends · How to Play.

**Find a Game**
1. You join the open public table with the most people, or a new one.
2. A 20-second countdown starts with the first player. It starts at once when 6 people are in.
3. At zero, bots fill the table to at least 4 seats, and the game starts.
4. Public tables always use Team mode, roles on, 8 rounds.

**Play with Friends**
1. The host gets a link and a 5-letter code. Friends use either one.
2. The host picks the mode, rounds and table size (3 to 6). Bots hold the empty seats and each
   friend replaces one.
3. The host starts the game. If the host leaves the lobby, the next person becomes host.

**At the table**
- You always see yourself at the front. Seats are shuffled at the start, so the first turn is random.
- Bots carry a "Bot" tag.
- After the game: Play Again (same table) or Leave.

## Rules that change online

| Situation | What happens |
|---|---|
| Your turn | 30 seconds, never pauses |
| You must show a card | 12 seconds, then the server shows one for you |
| You miss two turns in a row | A bot takes over until you press "I'm back" |
| You disconnect | Same clock for 15 seconds, then a bot takes over. Reopening the page returns your seat |
| You lose signal without closing the page | Noticed after 16 seconds of silence, then treated as a disconnect |
| No people left | The table closes after 2 minutes |
| Accomplice's lie | Chosen **in advance** with a "Lie next time" switch |

The last rule closes a leak. Today the Accomplice is asked whether to lie at that moment. Online,
the pause before "I have none" would give them away. A lie must take exactly as long as an honest
"none". Solo keeps the current prompt.

## Approaches

1. **Host's browser runs the game.** Least work, but the host can read the answer. Rejected: open to strangers.
2. **Browsers connect directly.** Same problem, and it fails on some networks.
3. **A server runs the game. Chosen by the user.** Where it runs is my call:
   - *Vercel Functions + Redis:* one account, but connections end every 5 minutes on the free plan,
     and one table's players may land on different instances. Clocks and bots would need shared
     storage and locks.
   - *Cloudflare Durable Objects (picked):* each table is one small server that holds its game, its
     clock and its players. The current rules class runs there nearly unchanged.

The website stays on Vercel. Only the game server is on Cloudflare.

**Cost:** the free plan allows 13,000 GB-seconds a day. At 128 MB a table that is about 28 hours of
table time, or roughly 65 games of 25 minutes. Past that, online play stops until 00:00 UTC; solo
keeps working. No card is needed to start.

## How it is built

    src/game/      rules, shared by solo and server
    src/net/       client connection, message types
    server/        Cloudflare Worker: Room and Matchmaker

- **Rules class:** replace "seat 0 is the human, the rest are bots" with a set of human seats.
  Every action names the seat that takes it. Use plain timers instead of `window` ones.
- **Per-player screen state** (board or table view, notebook open, theory, selected card, gun aim)
  leaves the shared rules and stays in each browser. Notebook marks are kept in the browser too.
- **Room:** one per table. Checks every message: right seat, right moment, valid values, rate limit.
- **Matchmaker:** one, which hands out the open public table.
- **View per player:** the server builds a separate snapshot for each seat, rotated so the viewer is
  seat 0. The scene code already expects that, so it hardly changes.
- **Returning:** each seat has a random secret token kept in that browser.

**What the view must hide**

| Data | Who gets it |
|---|---|
| Card names and card ids (ids contain the name) | The owner only; others get a blank card |
| The answer | Nobody until the game ends |
| Roles, secrets, seen cards, counts | Own seat only |
| Used powers, including "has lied" | Own seat only |
| Which cards match a suggestion, "can lie" | The player being asked only |
| Name of a shown card, in animation and message | The two players involved |

The view is built from an allow-list, so new fields stay private until someone adds them.

**Names:** 16 characters, basic bad-word filter, no duplicates. With no chat, names are the only
thing strangers can say to each other.

**Site security:** the Content-Security-Policy gains the game server's address, nothing wider. The
server accepts connections only from the game's site and localhost.

**Known limit:** updating the server ends games in progress. Players see "The table closed" and
return to the menu.

## Order of work

1. Rules class works with any mix of people and bots; solo unchanged.
2. Private view per seat, with tests that search each view for anything hidden.
3. Room server and client; two browsers finish a private game.
4. Bots taking over, returning, and clocks.
5. Find a Game.
6. Deploy the server, then the site.

Steps 1 to 5 run on this computer with no account. Step 6 needs the owner's Cloudflare login.

## Done when

- Tests play 200 full games with random mixes of people and bots, and no view ever contains a hidden value.
- Four browsers finish a game, including one that disconnects and returns and one that never returns.
- An action sent for another seat, or out of turn, is refused.
- Solo still plays to the end with the server switched off.
