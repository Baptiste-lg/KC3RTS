# Overhead settlement and autonomous labor — 2026-12-30

## Scope and reference

All project edits stay in `KC3RTS`. The reference is WorldBox's readable
overhead world and the ability to watch inhabitants work, as described on its
[official site](https://www.superworldbox.com/) and
[changelog](https://www.superworldbox.com/changelog), checked December 30.
No WorldBox assets, branding or private behavior algorithms are used. The
repository's source notes are in PLAN.md §B; no separate collection of academic
papers is present.

This pass adds an original north-up map and optional civilian task selection.
The enemy remains a passive objective. Population growth, hunger, factions,
opponent AI and terrain navigation remain future systems.

## Visible changes

- Orthographic overhead camera, seeded coast, shallow water, sand and three
  grassy regions, plus original paths and small terrain details.
- Smaller buildings and resources; four-direction villagers with visible cargo.
  Health bars appear when selected or damaged. Movement and work remain animated.
- The minimap samples the same terrain function and clamps navigation to the
  simulation's map bounds. Every legal movement point remains on dry land.
  Water and biome colors are visual, with no concealed movement penalties.
- **Auto work (L)** acts on the selected workers, or the whole village when no
  workers are selected. Its label reports the number enabled. **Stop (X)** is
  available even when autonomous workers are waiting for their next decision.
- The field guide explains automatic work and manual control. Short landscape
  layouts place recruitment and autonomy side by side to expose more map.

## Work rules and compatibility

The [balance contract](BALANCE_V1.md) specifies cadence, scoring, construction
limits and tie-breaking. Workers deliver existing cargo first, assist unfinished
centers, then choose a resource using current stocks, distance and assignments.
They reconsider after delivery. Manual commands disable autonomy, and neither
switching mode nor stopping destroys cargo. The policy grants no resources and
makes no purchases or attacks.

The same rules execute in `kc3/autonomy.kc3`, Elixir and TypeScript. Browser
protocol 4 requires an `autonomous` boolean on each unit. KC3 ruleset 4 uses the
existing transport protocol 1. Older protocol/ruleset clients are incompatible.
The playable network mode still uses Elixir; Pages still uses TypeScript.
KC3 integration into the live network loop remains blocked on the performance
and recovery requirements documented in [KC3_ARCHITECTURE.md](KC3_ARCHITECTURE.md).

### Arrival regression found by complete replay comparison

The autonomous construction replay exposed a builder arriving at 3.5 units
whose floating point distance was a fraction above the threshold in one
runtime. That altered completion time and subsequent job selection. A failing
arrival test reproduces this with distance `3.5000000001`; the three engines now
use `3.5 + 1e-8` for construction and delivery. Travel speed and spacing are
unchanged.

The v3 golden fixture is retained. The reviewed v4 changes in old scenarios are:

| Replay | v3 → v4 consequence |
| --- | --- |
| `crowded_orders_and_delivery` | resource 15 ends at 110 → 111; delivered stock stays 45 wood; cargo/movement timing changes |
| `construction_stop_and_nearby_delivery` | stone node 1 ends at 470 → 465; delivered stone becomes 5 → 15; a worker no longer stalls at the new center |
| Other six old replays | identical apart from protocol 4 and `autonomous: false` |

Two added replays exercise autonomous economy/manual override and carried cargo
followed by construction assistance. All ten compare complete canonical states,
normalizing coordinates to six decimals. Separate tests check conservation of
resources, no remaining deposits, a missing delivery center, malformed channel
switches, stopping, and depleted-resource retargeting.

## Visual review

Seed 12345, Chromium/SwiftShader, DPR 1:

| Viewport | Capture |
| --- | --- |
| 1366×768 opening | [Opening](screenshots/living-world-opening-1366x768.png) |
| 1366×768 after work | [Desktop](screenshots/living-world/settlement-seed-12345-1366x768.png) |
| 1100×550 | [Compact desktop](screenshots/living-world/settlement-seed-12345-1100x550.png) |
| 390×844 | [Portrait](screenshots/living-world/settlement-seed-12345-390x844.png) |
| 844×390 | [Landscape](screenshots/living-world/settlement-seed-12345-844x390.png) |

The previous [isometric captures](IMPROVEMENTS_2026-12-29.md) remain available for
comparison. Trees, ore and buildings stay distinct; shoreline and region colors
make the wider map readable. The workers are deliberately small, so zoom and
the idle/select-all controls help selection. Automated layout checks cover both
text sizes and the town/worker command states. These checks do not replace
human playtests, dense midgame review or hardware-GPU measurements.

## Verification

See the final run results below and the repository CI run linked in the delivery
message. Local tools and logs are ignored under `.toolchain/`.

- Browser: 67 tests, 94.35% statements, 87.45% branches, 96.90% functions,
  98.88% lines. Existing coverage thresholds are retained.
- Server with pinned KC3: 60 tests pass; Elixir coverage is 92.88%. This does
  not measure KC3 source coverage. All ten KC3 full-state replays and six map
  fixtures pass, as do persistent worker/revision/failure checks and the CI probe.
- Lint, TypeScript, server formatting, strict Credo and `mix hex.audit` pass.
- Standard and Pages production builds pass; the existing renderer bundle-size
  advisory remains visible.
- Browser smoke exercises recruitment, direct selection/orders, delivery,
  autonomous delivery and manual override, idle/home/touch controls, pause and
  graphics restoration. Phoenix and Pages pass; Pages passes both low and
  normal quality. The Pages review additionally checks four viewports.

No performance claim is made from the screenshots. Existing KC3 timings are
ruleset 3 measurements; worker autonomy requires its own sustained-load profile
before use in a hosted KC3 match.
