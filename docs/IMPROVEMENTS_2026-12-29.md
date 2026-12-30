# Settlement field desk — 2026-12-29

This records the first pass. The subsequent [KC3 map migration](KC3_MAP_MIGRATION_2026-12-29.md)
adds opening-geography parity, dependency updates and new server/Chromium checks.

Working tree based on `e5bebfe`. This package implements the HUD and interaction
portion of PLAN.md phases 2–4. It does not complete the roadmap or migrate
playable rules into KC3. The visual rationale and research links are in
[ART_DIRECTION.md](ART_DIRECTION.md).

## Changes

- Replaced translucent, rounded cards with a compact resource strip, an
  earth-and-ink command desk and a separate minimap. Added consistent color,
  spacing and typography tokens, labelled resource silhouettes, hotkeys and
  a larger-text option. Settings survive reload when storage is available.
- Added a field guide explaining the actual gather → expand → attack loop,
  a result screen, same-seed replay and fresh-map controls. The passive enemy
  is explicitly described. `npm run dev:solo` starts browser-only play.
- Solo menus, hidden tabs and graphics interruption pause simulation. A paused
  connection rejects commands and does not catch up elapsed pause time on
  resume. Server menus explicitly remain live. A reconnect action is available
  after server connection failure. A new match seed disposes the previous scene.
- Selection now describes foundations, construction progress, unit/group
  health, carried goods, resource depletion and exact resource deficits.
  Browser economy and HUD share recruitment/build cost constants; the balance
  and protocol are unchanged and canonical parity fixtures still pass.
- Added cycling through idle villagers (`I`), return to town (`Home`), explicit
  tap orders (`O`), zoom buttons, touch-drag camera movement and draggable,
  keyboard-accessible minimap navigation. Enemy minimap markers use diamonds.
- Camera input ignores Ctrl/Meta/Alt shortcuts and editable controls. Blur and
  pointer cancellation clear held input without committing an order. Minimap
  camera bounds update on pan, zoom and resize even while solo is paused.
- Added WebGL loss/restore feedback, reload/retry affordances and an honest
  loading timeout. Reduced-motion preference removes worker hops and lunges
  while retaining position updates and game rules.

## Verification

| Check | Result |
| --- | --- |
| ESLint, zero warnings | Passed |
| TypeScript, no emit | Passed |
| Vitest | 61 tests passed in 14 files |
| Coverage | 94.46% statements; 87.83% branches; 96.68% functions; 98.79% lines; existing thresholds passed |
| Canonical browser/Elixir fixtures | Passed as part of browser suite; fixtures unchanged |
| Pages production build | Passed; 574.29 KB JS / 147.77 KB gzip; existing >500 KB warning remains |
| Standard production build | Passed |
| Low-quality desktop browser smoke | Passed at 1366×768 |
| Normal-quality browser smoke | Passed at 1100×550 |
| Low-quality mobile browser smoke | Passed at 390×844, including a CDP touch-start/touch-end order |
| HUD bounds and overlap checks | Passed at 1366×768, 1100×550, 390×844, 844×390, standard and larger text |

Browser smoke checks WebGL, initial economy, recruitment, ordered wood delivery,
stop, field-guide opening, solo pause/resume, idle/home controls, explicit target
orders and graphics context loss/restore. The UI review mode captures the actual
map after recruitment and delivery. The main entry point and renderer event
wiring are exercised by browser smoke; the coverage percentage describes the
modules exercised by Vitest, not the entire application.

Environment: OpenBSD 8.0, Node 24.24.0, Chromium with SwiftShader, DPR 1.
Node/Elixir were initially absent. Node and required shared libraries were
extracted into ignored `.toolchain/`; no system installation was performed.
This filesystem does not permit Node's JIT. Local verification used `--jitless`,
the upstream JavaScript lexer fallbacks in the ignored Vite/Vitest installation,
and `node-fetch`/`ws` in an ignored preload for the smoke runner. These are local
tool adaptations, not production dependencies or committed package changes.
CI on the supported Linux toolchain was not run in this pass. Elixir,
Phoenix live smoke and the pinned KC3 integration suite were checked in the
subsequent continuation linked above.

## Captures

All captures use seed 12345. They are original gameplay frames from this working
tree. The post-delivery captures have four villagers and an idle economy; they
are not a crowded-midgame acceptance test.

| State | Capture |
| --- | --- |
| Opening, low, 1366×768 | [PNG](screenshots/field-desk-opening-1366x768.png) |
| Opening, low, 390×844 | [PNG](screenshots/field-desk-opening-390x844.png) |
| Opening, normal, 1100×550 | [PNG](screenshots/field-desk-normal-1100x550.png) |
| After delivery, low, 1366×768 | [PNG](screenshots/field-desk-seed-12345-1366x768.png) |
| After delivery, low, 1100×550 | [PNG](screenshots/field-desk-seed-12345-1100x550.png) |
| After delivery, low, 390×844 | [PNG](screenshots/field-desk-seed-12345-390x844.png) |
| After delivery, low, 844×390 | [PNG](screenshots/field-desk-seed-12345-844x390.png) |
| Field guide in short landscape viewport | [PNG](screenshots/field-guide.png) |

Review: the resource/minimap overlap is removed. Actions and counts are readable
at the checked sizes and the middle of the map stays clear. The short landscape
guide scrolls within the viewport. The narrow map still makes villagers small;
the camera/sprite redesign in phase 2 remains necessary. The current game is
still isometric with one terrain type. These captures do not establish native
GPU performance, all zoom levels or human usability acceptance.

To repeat the browser layout review on a standard supported toolchain:

```sh
cd web
npm run build:pages
KC3RTS_VIEWPORT_WIDTH=1366 KC3RTS_VIEWPORT_HEIGHT=768 \
KC3RTS_UI_REVIEW_DIR=../docs/screenshots \
node scripts/smoke.mjs --pages
```

Use `KC3RTS_SMOKE_QUALITY=normal` for normal rendering and the existing screenshot
variables for opening/working captures. The quality setting can also be changed
inside the field guide without restarting the current game.

## Remaining priorities

1. Finish KC3-owned simulation and its authoritative playable boundary; keep
   the separate Phoenix and browser modes labelled accurately until then.
2. Implement obstacle pathfinding, deliberate geography and the overhead
   camera/sprite prototypes, with shared protocol and parity evidence.
3. Add a balanced active opponent capable of winning; the current result
   screen does not imply a complete 1vAI game.
4. Check crowded scenes, all zoom levels, real mobile devices and a hardware
   GPU. Arrange external playtests. Complete victory/defeat/replay and reconnect
   browser scenarios against a running Phoenix service where applicable.
