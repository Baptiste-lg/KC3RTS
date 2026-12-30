import { describe, expect, it } from "vitest";
import { createLocalWorld } from "../game/local_world";
import { describeSelection, nextIdleVillager, resourceShortfall } from "./selection";

describe("selection feedback", () => {
  it("shows construction progress and prevents treating a foundation as a training center", () => {
    const world = createLocalWorld(12345);
    world.buildings[0] = { ...world.buildings[0], progress: 35 };
    const selection = describeSelection(world, new Set(), 1, null);
    expect(selection.title).toBe("Town center · under construction");
    expect(selection.detail).toContain("35%");
    expect(selection.progress).toBe(35);
    expect(selection.center).toBeUndefined();
  });
  it("describes selected workers, carried goods and meaningful group health", () => {
    const world = createLocalWorld(12345);
    world.villagers[0] = { ...world.villagers[0], cargo: 3, cargo_kind: "wood", hp: 10 };
    const single = describeSelection(world, new Set([1]), null, null);
    expect(single.detail).toContain("Carrying 3 wood");
    const group = describeSelection(world, new Set([1, 2, 999]), null, null);
    expect(group.title).toBe("2 villagers selected");
    expect(group.progress).toBeCloseTo((10 + world.villagers[1].hp) / (world.villagers[0].max_hp + world.villagers[1].max_hp) * 100);
  });
  it("handles depleted resources, enemy targets and stale selections", () => {
    const world = createLocalWorld(12345);
    const resource = world.resources[0];
    resource.amount = 0;
    expect(describeSelection(world, new Set(), null, { kind: "resource", id: resource.id }).detail).toContain("Depleted");
    const enemy = world.buildings.find((b) => b.owner === "enemy")!;
    expect(describeSelection(world, new Set(), null, { kind: "enemy", id: enemy.id }).title).toBe("Enemy base");
    enemy.hp = 0;
    expect(describeSelection(world, new Set(), null, { kind: "enemy", id: enemy.id }).title).toBe("No unit selected");
    expect(describeSelection(null, new Set(), null, null).progress).toBeNull();
  });
  it("cycles living idle villagers in stable ID order without selecting busy units", () => {
    const world = createLocalWorld(12345);
    world.villagers[1].order = { kind: "move", x: 10, z: 10 };
    expect(nextIdleVillager(world.villagers, null)?.id).toBe(1);
    expect(nextIdleVillager(world.villagers, 1)?.id).toBe(3);
    expect(nextIdleVillager(world.villagers, 3)?.id).toBe(1);
    world.villagers[0].hp = 0;
    world.villagers[2].order = { kind: "move", x: 10, z: 10 };
    expect(nextIdleVillager(world.villagers, 3)).toBeUndefined();
  });
  it("explains only missing resources, including exact deficits", () => {
    expect(resourceShortfall({ wood: 3, stone: 15, gold: 2 }, { wood: 5, gold: 5 })).toBe("Need 2 wood, 3 gold.");
    expect(resourceShortfall({ wood: 30, stone: 15, gold: 20 }, { wood: 25, stone: 15 })).toBe("");
  });
});
