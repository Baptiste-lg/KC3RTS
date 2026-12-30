# KC3RTS

A KC3 RTS project with a browser prototype, a persistent KC3 rules worker,
an Elixir/Phoenix development server and a TypeScript/Three.js client.
An overhead island starts with a town center and three villagers. Original
procedural pixel art supplies coastlines, sand, meadow, grass, woodland and
small buildings. The minimap uses the same seeded terrain. Geography is visual:
legal movement bounds and resource placement remain explicit simulation rules.

Select workers to move, gather wood/stone/gold, build another center or attack
the passive enemy base. **Auto work (L)** lets selected workers choose resources
according to stocks, distance and current assignments, deliver cargo, and help
unfinished centers. With no workers selected, it applies to the whole village.
Workers begin under manual control. Direct orders and **Stop (X)** disable their
autonomy while preserving cargo. No purchases or attacks happen automatically.
Destroying the enemy base wins the match.

Villagers turn in four directions, carry visible goods and animate their work.
Units steer around each other; recruitment finds free ground around a center.
Health bars appear for selected or damaged entities. All artwork is generated
in code and remains original to this project.

## Play now: offline solo prototype

[Play the offline prototype on GitHub Pages](https://baptiste-lg.github.io/KC3RTS/). This is a
solo match simulated in your browser, so it needs no running Phoenix server.
Each visit starts a fresh match; there are no accounts or saved games yet.
Pushes to `main` publish only when all CI checks pass.
Pages executes its solo rules in the browser. The local Phoenix game executes
its playable rules in Elixir. The KC3 rules worker has its own executable
integration tests and is not the engine for either playable mode.

![Overhead settlement, seed 12345](docs/screenshots/living-world-opening-1366x768.png)

## Play locally

For solo play without a server:

```sh
cd web
npm ci
npm run dev:solo
```

Open <http://127.0.0.1:5173/>. **Menu** opens the field guide and pauses the
solo simulation. It includes graphics quality, text size, replay of the current
map and a fresh map. Switching tabs also pauses solo until you resume. In
server mode, the menu explicitly says that the match continues.

For the Phoenix server mode:

Requirements: Elixir 1.20 with Erlang/OTP 28, Node.js 22.12 or newer, and npm.

Start the game server in one terminal:

```sh
cd server
mix deps.get
mix run --no-halt
```

Start the browser client in another terminal:

```sh
cd web
npm ci
npm run dev
```

Open <http://127.0.0.1:5173/>. Vite relays `/api`, `/socket` and `/health` to the
Phoenix server at `127.0.0.1:4000` during development. Each browser tab creates
an isolated guest match. Its capability is kept in that tab's session storage
for reloads and reconnects. Guest matches expire after 30 minutes without
activity, and the server holds at most 32 at once.

Select villagers with a left click or drag a selection box. Shift-click adds
or removes a villager from the selection; double-click selects all visible
villagers. **Ctrl+A** selects all your villagers. Save a selection with
**Ctrl+1–9**, recall it with **1–9**, and press the number twice to center the
camera on that group. Right-click terrain to move, a
resource to gather, an unfinished town center to build, or the enemy base to
attack. Select a completed town center and press **V** or the recruitment button
to recruit a villager for 5 wood and 5 gold. Select one or more villagers and
press **B** or the construction button, then click free ground to place a town
center for 25 wood and 15 stone. Villagers carry up to 5 units and deliver to
the nearest completed town center. Press **X** to stop selected villagers.
**I** selects and centers the next idle villager; **Home** returns to the town
center. **O** or **Give order** lets you tap a destination or target, and touch
drag pans the map. **Escape** cancels placement/order mode, then selection,
then opens the field guide. Construction progress and resource shortfalls are
shown beside contextual actions. A completed match opens the result screen.
The minimap supports click, drag and focused arrow-key navigation.
**WASD**, arrow keys or the screen edges pan the camera; the mouse wheel zooms. Click the
mini-map to center the camera elsewhere. The command panel shows the selected
unit's health, current order and cargo. Each new match uses a fresh map seed,
shown in the HUD. The enemy base spawns at a random location and has
250 HP but no AI. There is no opposing army yet.
Add `?quality=low` to the page URL on machines with slow graphics rendering.
Add `?seed=12345` to replay a specific solo map; omit it for a fresh random map.

## Quality checks

Run the same checks as CI from the repository root:

```sh
cd server
mix format --check-formatted
mix hex.audit
mix credo --strict
mix test
cd ../web
npm ci
npm run lint
npm run typecheck
npm run test:coverage
npm run build
npm run smoke
npm run smoke:pages
```

The browser smoke command starts both services and headless Chrome, then checks
the live WebGL map, WebSocket connection, recruitment, manual/autonomous
delivery, manual override, responsive controls and graphics recovery.
Chrome or Chromium is required for both smoke commands; set `KC3RTS_CHROME` to its
executable if it is outside the common system paths. `smoke:pages` builds the
static site at `/KC3RTS/` and checks the solo play loop without Phoenix.

To build the pinned KC3 runtime and run the complete server suite with KC3
integration tests and coverage:

```sh
sh scripts/setup-kc3.sh
cd server
export LD_LIBRARY_PATH="../.toolchain/kc3/libkc3:../.toolchain/kc3/lib/kc3/0.1"
KC3RTS_KC3S=../.toolchain/kc3/kc3s/kc3s mix test --cover
```

The setup script checks out KC3 commit `4bdffa88b35a496ca0a856a9eb58486cf6e2029c`
and its pinned submodules into ignored `.toolchain/`. It also builds pinned
`kmx_sort` and `runj` tools there; no system installation of either is needed.
On Ubuntu 26.04 its system build prerequisites are `build-essential`,
`clang`, `libtool-bin`, `libffi-dev`, `libbsd-dev`, `libevent-dev`,
`libgit2-dev`, `libtls-dev`, `pkg-config`, `ruby` and `git`. CI builds the same
commit from a clean checkout. The separate KC3 worker owns the seeded map,
recruitment, movement, gathering/delivery, construction, combat and victory.
Its ruleset 4 state and commands, including optional worker autonomy, match
the Elixir and browser implementations in shared replays.

## Architecture

- `kc3/`: pure deterministic gameplay (`game.kc3`), unit movement (`units.kc3`),
  autonomous work (`autonomy.kc3`), map generation and a persistent JSON worker. `KC3Worker` starts and monitors
  it through a bounded Elixir port. Its state is separate from the currently
  playable modes.
- `server/`: playable Elixir simulation and Phoenix WebSocket endpoint.
- `web/`: TypeScript client, Vite development server and Three.js renderer.
- GitHub Pages serves the static browser build with a local deterministic
  simulation. The local development build uses the authoritative Phoenix
  server. The solo build is intended for one visitor per match.
- Rust is reserved for operations shown by profiling to exceed the simulation
  tick budget.

`fixtures/parity_v4.json` compares complete KC3, Elixir and browser states
for ten seeded command streams: crowded movement, depletion, changing cargo,
construction, nearby delivery, combat, autonomous work and manual overrides.
Coordinates use the existing six-decimal replay comparison. `fixtures/maps_v1.json` additionally compares six complete opening
maps across KC3, Elixir and TypeScript. The browser suite passes 67 tests with
94.35% statement coverage; CI enforces coverage floors and audits locked server
dependencies. See [the KC3 continuation record](docs/KC3_GAME_MIGRATION_2026-12-30.md)
for the new checks, measurements and remaining migration work.

Known limitations: no opposing army or opponent AI, no food or population, no pathfinding
around buildings or resources, no saved match recovery, and no online
multiplayer. Unit steering prevents overlap but can still stall in dense crowds.
The network mode now uses isolated guest matches, revisioned command replies,
compact tick patches and full snapshot resync after a gap. A failed match stops
instead of restarting with a different state. The playable rules are still in
Elixir; this is not yet a KC3-backed public demo.
See [PLAN.md](PLAN.md) for the ordered roadmap and
[KC3 architecture notes](docs/KC3_ARCHITECTURE.md) for the proven boundary.
The [art direction](docs/ART_DIRECTION.md), [autonomy rules](docs/BALANCE_V1.md) and
[overhead village record](docs/LIVING_WORLD_2026-12-30.md) describe the current
visuals, verified behavior and remaining roadmap work.
The [visual baseline](docs/VISUAL_BASELINE.md) and
[performance baseline](docs/PERFORMANCE.md) record current limitations and
repeatable measurements.
The [latest code and CI audit](docs/AUDIT_2026-09-29.md) records verified fixes
and the remaining release risks.

## GitHub Pages setup

This repository publishes through **Settings → Pages → Build and deployment →
Source: GitHub Actions**. When copying the workflow to a new repository, select
that source once. The `pages` CI job builds `web/dist` with the `/KC3RTS/` base
path and publishes it after the server, web and both browser checks succeed on a
push to `main`. Pull requests run checks but cannot publish.

## License

MIT. See [LICENSE](LICENSE).
See [asset and dependency attribution](docs/ASSETS.md).
