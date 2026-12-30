# KC3 gameplay migration — 2026-12-30

## Scope and roadmap

This continues phase 1 of `PLAN.md`: move existing simulation rules into the
pinned KC3 runtime before changing the live authority. The art direction and
the field-desk HUD from December 29 remain the presentation baseline. This
pass adds no assets or new balance rules. It implements the existing economy,
movement and combat loop in KC3, following the small, verifiable migration
steps required by the project plan.

## Implemented

- `kc3/game.kc3` is a pure simulation: complete opening state, recruitment,
  selection/target checks, move/gather/build/attack/stop, stockpiles, sequential
  unit updates and victory. The persistent worker calls these rules directly.
- `kc3/units.kc3` owns free spawn slots, bounds, 0.55 movement speed, 0.9 unit
  spacing and deterministic alternate directions. Neighbor membership follows
  the legacy 1.8-unit collision cells. It currently scans the unit list to
  find those neighbors; it is not an indexed spatial grid or obstacle planner.
- Villagers carry at most five resources, harvest at their staggered tick,
  return to the nearest living completed center, deliver an old cargo before
  changing resource kind, and stop after an exhausted resource is delivered.
  Resource depletion is applied immediately in unit order.
- Construction reserves 25 wood and 15 stone, assigns real builders and
  advances only with workers in range. Stopping workers pauses construction.
  Other workers can resume it, and a completed center permits recruitment.
  Depleted resources no longer block construction sites.
- Attacks use the existing range, five damage and per-unit interval. The
  passive enemy base can be destroyed; victory freezes simulation ticks and
  rejects new commands. There is still no opponent AI or defeat path.
- Ruleset 3 uses canonical lists of villagers and buildings and a nested
  stockpile. The old count-only state, automatic building timer and
  `build_center` command are removed. Commands now share the browser shapes.
  Transport protocol 1 and browser protocol 3 retain their separate roles.
- The adapter bounds selection lists and validates nested order structure.
  Tests cover wrong match, duplicate creation, stale revisions, duplicate and
  mixed selections, malformed orders and requests from the wrong actor.

## Evidence

The original five complete golden replays remain unchanged. Three scenarios
were added to the same fixture corpus, exercised by Elixir, TypeScript and KC3:

| Replay | Main behavior |
| --- | --- |
| `cargo_switch_and_ore_delivery` | Return carried wood before gold, then stone; reject duplicate, empty, mixed and missing-target selections |
| `live_combat_and_frozen_victory` | Approach the enemy, deal staggered damage, win at tick 183, reject further commands and freeze the simulation |
| `construction_stop_and_nearby_delivery` | Stop/resume a construction crew, recruit at the completed center and deliver stone there |

The KC3 replay harness starts from `RTSGame.new(seed)`. Explicit fixture setup
for depleted resources or a dead target is applied only in a temporary test
script. There is no state-injection command on the persistent worker. Every
final field and command result is compared, with the established six-decimal
normalization for floating coordinates. Six complete map fixtures additionally
check seeded geography and the persistent worker's opening state.

Persistent-port tests compare full states during 100 gathering ticks and
construction travel/work checkpoints. They exercise resource-cache invalidation
through actual harvesting, not just synthetic encoder inputs. Pure replay
tests cover the longer multi-unit scenarios without serializing every tick.

The pinned runtime needs explicit parentheses around negated operands in
compound conditions. This was reproduced locally and corrected in both
gameplay and match guards. The pinned checkout remains unmodified.

Local checks: **53 server tests with KC3 pass, 93.53% Elixir coverage**, and
**62 browser tests pass**. Format, strict Credo, ESLint and TypeScript checks
pass. Elixir coverage does not measure KC3 source coverage. The browser
renderer and playable authority were not changed during this pass; the browser
smoke runs and builds recorded on December 29 were not repeated here.
The final eight replays were rerun successfully from KC3-generated openings.
The updated CI probe contract also passes locally, `mix hex.audit` reports no
advisory packages, and the pinned KC3 checkout has no modifications.

## Remaining work

Measured on the documented local OpenBSD host, 50-tick samples give **85.10 ms
idle p50** and **141.13 ms p50 / 193.13 ms p95 with three active gatherers**.
These include full JSON round trips. The active median exceeds the 100 ms
simulation interval; this configuration is not ready for the live loop.

The normal Phoenix game still runs the Elixir world; Pages still runs
TypeScript. Complete replay parity is evidence for the migration, not a claim
that KC3 is already the live engine. Next work is active-load profiling,
checkpoint/replay recovery, process capacity and integrating the existing
session, revision, patch and scheduling code with the KC3 worker.

The original terrain/pathfinding, overhead art, AI, food/population and human
playtest milestones remain open. Local unit steering still crosses buildings
and resource nodes, as in the reference game. No remote CI run or deployment
was performed by this continuation.

See [KC3 architecture](KC3_ARCHITECTURE.md) for the versioned interface and
[performance measurements](PERFORMANCE.md) for the workload and limits.
