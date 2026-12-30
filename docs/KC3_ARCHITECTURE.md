# KC3 boundary spike (ruleset 4, protocol 1)

The playable local Phoenix match still runs in Elixir. The Pages preview runs
in TypeScript. `kc3/worker.kc3` is a separately tested gameplay spike and is
not yet wired to `WorldServer`. Do not describe the current playable match as
KC3 backed.

## Proven interface

`scripts/setup-kc3.sh` pins `kc3-lang/kc3` to commit
`4bdffa88b35a496ca0a856a9eb58486cf6e2029c`, checks out its pinned
submodules, and builds `kc3s` and JSON into ignored `.toolchain/kc3`. CI runs
the same setup. KC3 upstream is a prototype; its commit and native ABI are
locked together. Packaging must include upstream license notices.

Phoenix starts one `kc3s --load kc3/worker.kc3` process for one match through
`KC3Worker` and sends UTF-8 JSON lines. The script opens `/dev/stdin` using
KC3's `buf_fd_open_r` and writes one JSON reply per line to stdout. This
explicit descriptor is necessary because `kc3s --load` temporarily binds its
normal input buffer to the script file. A `cat` pipe prototype was rejected:
the interpreter and `cat` could compete for stdin and hang a persistent port.
The pinned JSON writer truncates fractional numbers and does not support
lists. `kc3/wire.kc3` writes maps and lists recursively, uses the runtime's
decimal string conversion for floats, and delegates strings, integers, booleans
and null to upstream JSON. It produces one compact line. A regression test
checks nested/empty arrays, negative and fractional numbers, quotes and escaped
newlines. This is a project boundary adapter; the pinned runtime is unmodified.
The worker caches encoded resources by value. Unchanged geography reuses that
JSON; a changed resource list invalidates it. A regression checks both unchanged
ticks and changed amounts. Other state fields and revisions are encoded freshly.
The stdin binding uses `S64`, matching `t_fd` in the pinned native ABI.

Every request contains `protocol_version: 1`, `ruleset_version: 4`, a positive
`request_id`, `match_id`, `expected_revision`, and `operation`. `new_match`
also includes `seed`; `command` includes `actor_slot` and `command`. The
worker replies with the same versions and request ID, `accepted`, `reason`,
`revision`, and `state`. `snapshot` reads state without changing revision.
Accepted commands and tick requests each increase revision by one. Rejected
requests leave it unchanged. A command with a stale expected revision is
rejected. Elixir bounds request size to 4096 bytes and output lines to 64000
bytes. Only one call may be pending per worker.

## Canonical ruleset 4

`game.kc3` owns stockpile, resources, buildings, real villagers, orders, cargo,
IDs, ticks and outcome. `units.kc3` owns spawning, movement and local unit
spacing. `map_generation.kc3` owns the seeded opening geography. The worker
adds `created`, `match_id` and `revision` to this canonical world. Its `villagers`
field is now a list; stockpiles live under `stockpile`, and the enemy is in
`buildings`. The previous worker count and `center_2_*` fields are removed.
The state retains browser snapshot `protocol_version: 4`, independently of
transport protocol 1 and KC3 ruleset 4.

Commands use the existing browser shapes: `spawn_villager`, `order`, `stop`
and `build`, plus `autonomy` with a boolean `enabled`, all using `villager_ids`
for selections. Orders support `move`, `gather`, `build`, `deliver` and `attack`. The former experimental `build_center` command
is removed. The Elixir adapter validates message structure and limits; KC3
checks selection, target, bounds, costs, site, actor and revision. Rulesets 1–3 are incompatible with this state and are rejected.

Implemented rules include free recruitment slots, sequential movement with
local steering, staggered harvest ticks, capacity five, depletion, delivery
to the closest living completed player center and returning an old cargo
before changing resource kind. Construction reserves its cost immediately,
then progresses only when a builder is within range. Stopping every builder
pauses the work; several builders contribute in unit order. Attack applies
five damage at each unit's interval; destroying the passive enemy base ends
the game. Later commands return `game_over`, and simulation ticks freeze.
`autonomy.kc3` issues ordinary work orders on a staggered ten-tick cadence.
Workers deliver carried goods first, assist unfinished centers, then rank
resources by stocks, distance and assignments. Manual commands disable it.
See [ruleset 4 balance](BALANCE_V1.md) for scores and tie-breaking.
The transport revision still advances for each accepted tick request; rejected
commands and snapshots leave it unchanged.

The ten complete replays in `fixtures/parity_v4.json` compare all fields
across KC3, Elixir and TypeScript. Coordinates follow the existing six-decimal
comparison convention, not a claim of bitwise floating point identity. Each
KC3 replay starts from its seed. Fixture-only resource/building setup is
applied by a temporary test script; the production port exposes no state
injection operation. The previous v3 fixture is retained. Ruleset 4 adds a 1e-8 build/delivery
arrival tolerance; two legacy replays change when a worker no longer stalls at
the distance boundary. See [the reviewed diff](LIVING_WORLD_2026-12-30.md).
Six opening-map fixtures also compare every resource and the enemy, and the
port tests compare the full opening, construction and gathering checkpoints.

This worker remains separate from `WorldServer`. Integration tests prove
rules and framing, not a hosted KC3 game or adequate performance. Recovery,
process capacity, tick scheduling, snapshots/patches and session routing must
be proven together before replacing the playable Elixir authority.

The generator keeps reference RNG draw order and F64 calculations. Search
attempts are bounded (enemy 100, ore 10,000, cluster center 2,000, trees 20,000).
If ore/forest placement exhausts its budget, the process exits instead of
publishing an incomplete economy. The six parity maps are regression evidence,
not an exhaustive guarantee for every seed. The browser now paints an original
seeded coast and terrain regions outside/inside the existing movement bounds.
These visuals do not yet add terrain blockers or navigation data.

From the repository root after `sh scripts/setup-kc3.sh`, this trace shows KC3
change wood/gold from 30/20 to 25/15 and workers from 3 to 4:

```sh
printf '%s\n' \
  '{"protocol_version":1,"ruleset_version":4,"request_id":1,"match_id":"demo","expected_revision":0,"operation":"new_match","seed":12345}' \
  '{"protocol_version":1,"ruleset_version":4,"request_id":2,"match_id":"demo","expected_revision":1,"operation":"command","actor_slot":1,"command":{"type":"spawn_villager","building_id":1}}' \
  | .toolchain/kc3/kc3s/kc3s --load kc3/worker.kc3
```

The worker resolves its imports to absolute paths before loading them. The
pinned KC3 runtime stores expanded `__DIR__` values in `.kc3c` caches; relative
imports can otherwise fail when a later replay or adapter changes working
directory. Direct replay scripts must also load `game.kc3` by absolute path.
The loader regression starts with uncached sources, warms them through the
relative CLI command, then checks a replay and the adapter from other working
directories. Generated `.kc3c` files are local caches, not portable artifacts.

The process contract is **fail closed**: timeout, malformed reply, oversized
reply, or worker exit stops the adapter. The match cannot silently switch
rules. The present spike does not restore state after a crash. Before routing
Phoenix gameplay through KC3, add replay/checkpoints, recovery tests, one
writer scheduling, command acknowledgments, and player-specific views.

## Migration boundary

```text
Browser intent → Phoenix session / match routing → KC3 rules and state
                                             ↘ Phoenix authorized view → browser
```

The long-term state needs deterministic IDs, integer ticks, explicit seeded
RNG, terrain, resources, ownership, queues, combat and outcome. Use KC3 facts
for a game relationship only after the query and cost are demonstrated. The
current worker does not yet use facts. Full-state fixtures protect the
existing game during migration; they do not prove future AI or terrain rules. Run `mix run scripts/benchmark_kc3.exs` with
`KC3RTS_KC3S` set to measure worker startup, opening generation, complete tick
round trips, snapshot size and resident memory. Pass `--gather` to measure
three active gatherers and resource serialization invalidation. See [PERFORMANCE.md](PERFORMANCE.md)
for the measured workload and its limits.
