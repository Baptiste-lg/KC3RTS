import { describe, expect, it } from "vitest";
import { applyLocalCommand, createLocalWorld, stepLocalWorld } from "./local_world";

describe("autonomous village workers", () => {
  it("works at arrival boundaries despite floating point rounding", () => {
    const world = createLocalWorld(91);
    const worker = { ...world.villagers[0], x: 3.5000000001, z: 0 };
    const delivering = stepLocalWorld({ ...world, villagers: [{ ...worker, cargo: 2, cargo_kind: "wood", order: { kind: "deliver", id: 1 } }] });
    expect(delivering.stockpile.wood).toBe(32);
    const building = stepLocalWorld({ ...world, buildings: world.buildings.map((b) => b.id === 1 ? { ...b, progress: 20 } : b), villagers: [{ ...worker, order: { kind: "build", id: 1 } }] });
    expect(building.buildings[0].progress).toBe(21);
  });

  it("shares jobs and deposits real resources without player target orders", () => {
    const initial = createLocalWorld(91);
    const enabled = applyLocalCommand(initial, { type: "autonomy", villager_ids: [1, 2, 3], enabled: true });
    expect(enabled.ok).toBe(true);
    if (!enabled.ok) return;
    const working = stepLocalWorld(enabled.world, 10);
    expect(working.villagers.every((v) => v.autonomous && v.order !== null)).toBe(true);
    const finished = stepLocalWorld(working, 290);
    expect(Object.values(finished.stockpile).reduce((a, b) => a + b)).toBeGreaterThan(65);
    const consumed = finished.resources.reduce((sum, r) => sum + r.initial_amount - r.amount, 0);
    const delivered = Object.values(finished.stockpile).reduce((a, b) => a + b) - 65;
    expect(consumed).toBe(delivered + finished.villagers.reduce((sum, v) => sum + v.cargo, 0));
  });

  it("manual commands and stop disable autonomy without losing cargo", () => {
    const enabled = applyLocalCommand(createLocalWorld(91), { type: "autonomy", villager_ids: [1], enabled: true });
    if (!enabled.ok) throw new Error("autonomy rejected");
    const world = stepLocalWorld(enabled.world, 35);
    const stopped = applyLocalCommand(world, { type: "stop", villager_ids: [1] });
    if (!stopped.ok) throw new Error("stop rejected");
    const paused = stepLocalWorld(stopped.world, 40);
    expect(paused.villagers[0]).toEqual({ ...world.villagers[0], autonomous: false, order: null });
    const moved = applyLocalCommand(enabled.world, { type: "order", villager_ids: [1], order: { kind: "move", x: -8, z: 0 } });
    if (!moved.ok) throw new Error("move rejected");
    expect(moved.world.villagers[0].autonomous).toBe(false);
  });

  it("retargets exhausted wood and assists an existing foundation", () => {
    let world = createLocalWorld(91);
    world = { ...world, resources: world.resources.map((r) => ({ ...r, amount: r.kind === "wood" ? 0 : r.amount })) };
    const enabled = applyLocalCommand(world, { type: "autonomy", villager_ids: [1, 2], enabled: true });
    if (!enabled.ok) throw new Error("autonomy rejected");
    const working = stepLocalWorld(enabled.world, 10);
    expect(working.villagers.slice(0, 2).every((v) => {
      const order = v.order;
      return order?.kind === "gather" && working.resources.find((r) => r.id === order.id)?.kind !== "wood";
    })).toBe(true);
    const built = applyLocalCommand(working, { type: "build", villager_ids: [3], x: 22.125, z: -22.5 });
    if (!built.ok) throw new Error("construction rejected");
    const done = stepLocalWorld(built.world, 250);
    expect(done.buildings.find((b) => b.id === 3)?.progress).toBe(100);
    expect(done.villagers[0].autonomous).toBe(true);
  });
});
