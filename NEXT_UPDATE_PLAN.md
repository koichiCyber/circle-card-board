# Next Update Plan — Manor Mystery (US & England)

> Synthesized from **5 Iterative Playtest → Critique → Improve Rounds** (`playtester`, `critic`, `improver`, `planner`) on `circle-card-board` (Three.js + Vite + TypeScript).

---

## 1. Summary of Improvements Already Shipped (Rounds 1–5)

Across Rounds 1–4 and the Round 5 full regression pass (`1280x720` headless Edge, `npx.cmd tsc --noEmit`, `npm.cmd run build`, **0 console errors / 0 page errors**), the following P0/P1 improvements are already live:

1. **Round 1 — Core HUD, PSX Readability & Timer Fixes**:
   - **Evidence Board (`[B]`) Framing**: Pulled `board` POV camera back (`z = -0.75, y = 2.18` in `src/scene/LightingAndCamera.ts`) so the full board, top plaque, and bottom action pads fit cleanly.
   - **HUD Overlap Removal**: Added `.is-board-pov` and `.is-notebook-open` in `src/ui/HudOverlay.ts` & `src/style.css` to fade out `.pstrip` (and `.lastev` in Board POV).
   - **Clickable Disprove Buttons & Toast Separation**: Added `Show: <Card>` buttons in `.hud-disprove-float` (`src/ui/HudOverlay.ts`), raised `.hud-center-floats` (`bottom: 72px`), and moved `#toast` to `top: 96px; right: 16px` (capped at 3).
   - **PSX Legibility & Modal Timer Pause**: Bumped render scale to `0.68x` (`src/scene/BoardScene.ts`), upgraded `EvidenceBoardMesh` tile canvases (`320x240`, `LinearFilter`), bolded `Notebook3DMesh` labels, widened `.pp` (`74px`), padded `.pl` chips (`padding-right: 28px`), and added `BoardStateManager.setTimerPaused(boolean)` (`src/game/boardState.ts`, `src/main.ts`) so the 30s timer pauses while modals are open.

2. **Round 2 — `[B]` Evidence Board & `[Q]` 3D Notebook Ergonomics**:
   - **Board POV `.turnline` Dock**: Docked `.turnline` to bottom-left (`left: 14px; bottom: 14px`) in `.is-board-pov` so the `"EVIDENCE BOARD"` plaque is 100% unobstructed.
   - **Known Card Badges & Pushpins**: Moved red pushpins to tile top-right (`src/scene/EvidenceBoardMesh.ts`) and rendered `✓ KNOWN` badges + dimmed styling for cards in hand, seen in disproves, or known via role secrets.
   - **3D Notebook Contrast & Dismissal**: Added warm paper emissive (`0xfff8e7`, `0.22`) + `LinearFilter` and auto-marked `secretsBySeat[localSeat]` with `★` (`src/scene/Notebook3DMesh.ts`), plus `Escape` dismissal (`src/main.ts`).

3. **Round 3 — AI Intelligence & Role Powers**:
   - **AI Role Powers**: `detective`, `reporter`, `innocent`, and `police` AIs now actively use their powers in `runAiTurnAction` (`src/game/boardState.ts`).
   - **Smarter Accomplice & Disprove Selection**: Accomplice AI saves `Withhold (Lie)` for Round 3+ or multi-match pressure (`>= 2` cards), AIs avoid repeating `(s, w, l)` triplets (`aiRecentTriplets`), and disproving AIs prefer cards already shown to the suggester.
   - **Notebook Outside-Click Dismissal**: Added `Notebook3DMesh.containsRay()` and `BoardScene.onNotebookOutsideClick`.

4. **Round 4 — Procedural WebAudio PSX Sound Engine**:
   - **Zero-Asset WebAudio Synth**: Added `src/audio/SoundEngine.ts` with lazy `AudioContext` unlock, `localStorage` mute persistence, and PSX-styled cues (`playHover`, `playCardSnap`, `playPin`, `playTurnBell`, `playChainTick`, `playSuggest`, `playReveal`, `playPower`, `playTimerTick`, `playAccuse`).
   - **Settings Mute Toggle**: Added `🔊 Sound: On` / `🔇 Sound: Muted` in `⚙ Settings` (`src/ui/HudOverlay.ts`) and wired state diffs in `src/main.ts`.

5. **Round 5 — Full Regression Verified**:
   - Verified 2-player FFA (Roles OFF), 6-player Team (Roles ON), and 4-player Team (Roles ON) with live WebAudio (`10+` nodes), `[Q]` Notebook, `[B]` Evidence Board, and Disprove buttons.

---

## 2. Next Update Plan (Milestones)

### Milestone 1: Polish, Readability & Code Cleanup
**Goal**: Eliminate remaining P2 tech debt from the English-only refactor and refine minor UI/UX edges.

- **File Targets**:
  - `src/game/boardState.ts`
  - `src/ui/HudOverlay.ts`
  - `src/scene/BoardScene.ts`
  - `src/scene/EvidenceBoardMesh.ts`
- **Action Items**:
  1. **Remove Legacy Dual-Language Signatures**: Clean up unused `msgVi` parameters in `BoardStateManager.pushLog` and `BoardStateManager.finishGame`, plus any leftover `vi` fields in `CATEGORY_LABELS` (`src/game/boardState.ts`).
  2. **Remove Unused Stubs**: Audit and remove or implement stubbed helpers (`getValidTargetSlotIds`, `setActiveCameraPreset`).
  3. **Role Power Reveal Banner**: When a `Detective` or `Reporter` power resolves, display a dedicated brief highlight card/banner in `.hud-center-floats` (in addition to `#toast` / `.lastev`) so the player never misses the reveal.
  4. **PSX Crispness Preset in `⚙ Settings`**: Add a `Render: Crisp (0.85x)` / `PSX (0.68x)` / `Retro (0.5x)` selector in `HudOverlay.ts` + `BoardScene.ts` for players on high-DPI or smaller screens.
- **Acceptance Criteria**:
  - `npx.cmd tsc --noEmit` and `npm.cmd run build` pass with 0 warnings/errors.
  - No unused `vi` parameters or dead stubs remain in `src/`.
  - `Detective` / `Reporter` power results are clearly visible in center HUD for 3 seconds.

---

### Milestone 2: Deeper AI Deduction & Role Power Strategy
**Goal**: Upgrade AI opponents from personal-knowledge tracking to full table deduction.

- **File Targets**:
  - `src/game/boardState.ts`
  - `src/types.ts`
- **Action Items**:
  1. **Public Negative Deduction**: Parse clockwise disprove passes (`checkedSeats` where a seat could not disprove `(s, w, l)`) into a per-AI `eliminatedCardsBySeat[aiSeat][otherSeat]` matrix so AIs infer which cards opponents *cannot* hold.
  2. **Cross-Clue Elimination**: Combine `Reporter` 0-card category results and `Detective` reveals with negative deductions to narrow `unknownS` / `unknownW` / `unknownL` faster and trigger smarter early accusations.
  3. **Team Mode Coordination**: In Team mode (`Detective + Police + Innocent + Witness`), bias AI suggestions away from cards already held/revealed to teammates when `team` is enabled, and have `Police` AI prioritize arresting seats that repeatedly pass/act suspiciously after `Withhold` events.
  4. **Automated Unit Tests for Deduction**: Add deterministic Vitest/Node unit tests for `BoardStateManager` (dealing, clockwise disprove, Accomplice `Withhold`, `Police` arrest, and negative deduction).
- **Acceptance Criteria**:
  - AI win rate against baseline random-unknown AI increases measurably in simulated 4-player and 6-player matches.
  - Unit tests cover all 6 roles, Team vs. FFA win conditions, and clockwise disprove edge cases.

---

### Milestone 3: PSX Audio/Juice & Multiplayer / Progression
**Goal**: Elevate atmosphere and replayability with ambient audio, subtle 3D juice, and optional online rooms/stats.

- **File Targets**:
  - `src/audio/SoundEngine.ts`
  - `src/scene/CardMesh.ts`
  - `src/scene/LightingAndCamera.ts`
  - `src/ui/HudOverlay.ts`
  - `src/game/boardState.ts`
- **Action Items**:
  1. **Audio Volume Slider & Ambient Bed**: Add an optional subtle rain/fireplace PSX ambient loop in `SoundEngine.ts` with separate `SFX` and `Ambience` toggles/sliders in `⚙ Settings`.
  2. **Accusation & Reveal Camera/Card Juice**: Add a subtle camera zoom/shake on `ACCUSE!` and wrong-accusation elimination, plus a brief golden rim pulse on winning cards.
  3. **Local Detective Career Stats**: Persist `gamesPlayed`, `wins`, `winRateByRole`, and `bestRound` in `localStorage` and display a compact `Case Record` summary in the Menu/Victory modal.
  4. **Optional Online Multiplayer Sync (Future Phase)**: Introduce a lightweight WebSocket room transport (`src/net/RoomClient.ts`) behind the existing `BoardStateManager` action API so real players can join the 6-seat table alongside AI bots.
- **Acceptance Criteria**:
  - `SoundEngine` ambient loop cleanly starts/stops with the Settings toggle and produces 0 WebAudio errors in headless/restricted browsers.
  - Career stats persist across reloads without affecting guest/offline play.
  - `1280x720` and `1920x1080` regression checks pass with 0 console/page errors across 2–6 seats, Team & FFA, Win & Loss.
