# Worker autonomy — ruleset 4

This adds optional village labor to the existing RTS. It does not add enemy AI,
free resources, automatic purchases, hunger, breeding or a simulated civilization.

| Rule | Value |
| --- | --- |
| Initial stockpile / workers | 30 wood, 15 stone, 20 gold / 3 manual workers |
| Recruitment / center cost | 5 wood + 5 gold / 25 wood + 15 stone |
| Movement / spacing / cargo | 0.55 per tick / 0.9 / 5 |
| Build / delivery arrival | distance ≤ 3.5 + 1e-8; rounding tolerance prevents stalled arrivals across runtimes |
| Harvest / builder work | one resource every 3 staggered ticks / +1 progress per builder in range per tick |
| Autonomous decision cadence | `(tick + unit_id) mod 10 == 0`, only when no current order |
| Economy stock targets | wood 60, stone 30, gold 30 |
| Resource score, lower wins | `floor(stock * 100 / target) + floor(distance_squared / 10) + 12 * workers_assigned_to_node` |
| Ties | first entity in canonical creation order |
| Construction | nearest alive unfinished player center with fewer than 3 assigned builders, before harvesting |
| Task completion | after delivering cargo, autonomous workers clear their gather order and reconsider their job |
| Manual override | move/gather/build/attack and stop disable autonomy for that selection |
| Enable / disable | explicit `autonomy` command, atomic valid selection, boolean `enabled`; clear current order, preserve cargo |

An autonomous worker carrying resources returns to the nearest completed, living
player center with a `deliver` order before choosing new work. Cargo is preserved
when no center is available. Delivery needs no resource node. Empty-handed
workers ignore exhausted deposits. Players place foundations and recruit;
autonomy does not spend resources or attack.
Policies run inside each simulation, with the same deterministic decisions in
KC3, Elixir and TypeScript. Browser protocol 4 requires an `autonomous` boolean
on each villager; incompatible older snapshots are rejected.
