# Performance baseline (2026-09-29)

Run `cd server && mix run --no-start scripts/benchmark.exs` to repeat the
server numbers. The script uses seed 12345, 1000 ticks, and measures one
`World.step/1` at a time with a monotonic microsecond clock. It starts 3 or
100 idle workers, and also runs a 100-worker shared-destination movement case.
The 100-worker cases recruit from a test-only large stockpile. Snapshot size
is compact Jason JSON at the final tick. The first table below preserves the
pre-hitbox baseline.

| Workers | Tick p50 | Tick p95 | Snapshot bytes | 10 Hz payload/client |
| ---: | ---: | ---: | ---: | ---: |
| 3 | 1 µs | 1 µs | 9,735 | 97,350 B/s |
| 100 | 6 µs | 20 µs | 20,721 | 207,210 B/s |

Machine: Intel Core i5-10310U 1.70 GHz, 8 logical CPUs, 16.9 GB RAM,
OpenBSD, Elixir 1.20.4 and OTP 28. The BEAM reported 4 online schedulers.
These measurements cover an idle legacy Elixir world only. They do not
measure KC3, active gathering/combat, Phoenix serialization or transport,
browser frame time, GPU draw calls, or memory. A 10 Hz full snapshot is already
costly even when idle. Use fixed active scenarios and browser traces before
choosing an optimization.

After adding 0.45-radius unit hitboxes, free recruitment positions and
collision steering, the same seed and 1,000-tick benchmark measured:

| Workers | Workload | Tick p50 | Tick p95 | Snapshot bytes |
| ---: | --- | ---: | ---: | ---: |
| 3 | idle | 2 µs | 4 µs | 9,764 |
| 100 | idle | 139 µs | 160 µs | 22,455 |
| 100 | move to one point | 1,725 µs | 4,654 µs | 26,191 |

The crowded case initially measured 18,676 µs p95 with full-list collision
checks. A local 1.8-unit spatial grid reduced it to 4,654 µs p95 on the
same machine, below the provisional 10 ms server tick budget. These figures
are local runs, not a CI performance guarantee, and exclude KC3 and browser
rendering. The crowded command is intentionally severe: all 100 units target
the same point, and some can remain waiting in dense traffic.

Current Vite build warning: server bundle 580.96 KB JS / 149.15 KB gzip;
Pages bundle 563.45 KB JS / 144.63 KB gzip. Bundle size alone does not show
runtime speed.

The 2026-09-29 local browser simulation audit measured 100 villagers moving
to one shared point for 220 ticks, excluding the first 20 warmup ticks. A
one-off bundled Node benchmark on the same machine measured 0.460 ms median
and 0.768 ms p95 per tick before collision cells, versus 0.267 ms median and
0.544 ms p95 after collision cells and copy-on-write resources/buildings.
The simulation still checks unit spacing in tests. These single-run timings
are directional and exclude rendering, network transport and GC variance.

For the browser baseline, run `npm run build:pages` in `web/`, then run:

```sh
KC3RTS_VIEWPORT_WIDTH=1100 KC3RTS_VIEWPORT_HEIGHT=550 \
KC3RTS_METRICS_PATH=../docs/browser-baseline-low-1100x550.json \
node scripts/smoke.mjs --pages
```

The [captured JSON](browser-baseline-low-1100x550.json) records seed 12345,
low quality, DPR 1, Chromium 153.0.8010.52 on SwiftShader, 134 draw calls,
122 textures, 4 geometries, 322 triangles, a 2.9 ms CPU `renderer.render`
call, 4.26 MB reported JS heap, and 1336 DOM nodes. Over 60 animation
callbacks, p50/p95 frame intervals were 283/700 ms. This headless software
renderer is much slower than the target GPU and its rAF intervals are only a
proxy for user-visible frame time. `renderer.render` wall time is not GPU
execution time; no GPU timer query has been measured. Repeat on stated
reference graphics hardware before optimizing or judging 60 fps readiness.

## KC3 geography boundary — 2026-12-29

Run the new diagnostic from `server/`, with the pinned runtime built:

```sh
KC3RTS_KC3S=../.toolchain/kc3/kc3s/kc3s mix run scripts/benchmark_kc3.exs
```

On Linux, set the runtime library path as described in README. The script starts
one worker, creates seed 12345, sends 50 sequential idle ticks and one snapshot,
then stops the worker. Each tick returns the entire experimental state, including
118 resource nodes. The measurements include KC3 execution, JSON serialization,
the Elixir port and Jason decoding. Port-start time does not mean the interpreter
is ready; initialization is included in the opening request. This is not a
measurement of the active game or pure simulation CPU time.

[Raw measurements](kc3-boundary-2026-12-29.json) record the base commit, pinned KC3
revision, environment and all three samples. Hardware: i5-10310U, 8 logical CPUs,
16.9 GB RAM, OpenBSD 8.0, Elixir 1.20.5, OTP 28 with four BEAM schedulers.

| Resource serialization | Opening round trip | Tick p50 | Tick p95 | Snapshot round trip | Reply bytes | Worker RSS |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Every reply | 2,656 ms | 64.12 ms | 201.95 ms | 55.55 ms | 9,514 | 15,648 KiB |
| Cached by value, final run | 2,701 ms | 50.19 ms | 59.49 ms | 40.81 ms | 9,514 | 16,432 KiB |

The cache removes repeated resource encoding and its invalidation is tested.
Median latency fell in these samples. This is not a stable throughput guarantee:
an additional cached run overlapping another KC3 opening probe measured 223.20 ms
p95. The host was not isolated, RSS includes shared mappings, and 50 idle ticks
do not establish sustained capacity. Do not select process-per-match versus
multiplexing from this alone.

The boundary still exceeds the provisional 10 ms budget even with no movement
or combat. Opening latency, full-state copying/serialization and the pinned
runtime's output path need profiling before live adoption. The runtime also
prints large-string diagnostics to stderr; stdout remains strict JSON. Keep
KC3 execution separate from the playable server until complete-rule parity,
active-load performance and process-failure behavior meet the phase 1 gates.

## KC3 canonical gameplay boundary — 2026-12-30

Ruleset 3 now includes real unit state and simulation. The same script accepts
`--gather` to order the three starting villagers to resource 15 before sampling:

```sh
KC3RTS_KC3S=../.toolchain/kc3/kc3s/kc3s mix run scripts/benchmark_kc3.exs
KC3RTS_KC3S=../.toolchain/kc3/kc3s/kc3s mix run scripts/benchmark_kc3.exs --gather
```

[Raw measurements](kc3-gameplay-2026-12-30.json) use the same local machine and
runtime as December 29. Each run creates seed 12345, sends 50 sequential ticks
with full replies, takes a snapshot and stops. Runs were sequential with no
other project KC3 probe executing. The host was still shared.

| Workload, three units | Opening | Tick p50 | Tick p95 | Snapshot | Reply bytes | RSS |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Idle | 2,603 ms | 85.10 ms | 120.43 ms | 71.80 ms | 9,987 | 17,292 KiB |
| Moving/harvesting | 2,891 ms | 141.13 ms | 193.13 ms | 56.48 ms | 10,086 | 17,432 KiB |

The active sample harvested 15 wood into cargo, invalidating the resource JSON
cache on harvest ticks. It ends before delivery; longer replay and persistent
port tests verify delivery separately. These are boundary round trips,
including simulation, serialization, IPC and decoding. They neither isolate
the hot function nor establish performance for 100/300/1000 units. The previous
ruleset had only a villager count, so its idle figures are a different workload.

The active median exceeds even the current 100 ms simulation interval, and
both workloads exceed the provisional 10 ms budget. This blocks adoption in
the live loop on this measured configuration. Profile the rule execution and
output path separately, then measure indexed neighbor lookup, reduced copying
and incremental state publication before choosing a process topology. The
current KC3 neighbor lookup scans the unit list; it preserves collision-cell
semantics but does not yet have the reference implementation's spatial index.
