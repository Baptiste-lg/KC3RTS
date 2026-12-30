import { describe, expect, it } from "vitest";
import { generateMap, RESOURCE_COUNTS } from "./map_generation";
import maps from "../../../fixtures/maps_v1.json";
import { createLocalWorld } from "./local_world";

const distance = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);

describe("map generation", () => {
  it("matches the complete opening maps shared with Elixir and KC3", () => {
    expect(maps.version).toBe(1);
    for (const { input_seed: seed, state } of maps.maps) {
      const world = createLocalWorld(seed);
      const actual = { seed: world.seed, map_radius: world.map_radius,
        enemy: world.buildings.find((building) => building.owner === "enemy"),
        resources: world.resources };
      // The boundary is JSON: normalize JavaScript's -0 in the same way as the wire.
      expect(JSON.parse(JSON.stringify(actual)), `seed ${seed}`).toEqual(state);
    }
  });

  it("places reliable forests and sparse, durable ore across many seeds", () => {
    for (let seed = 1; seed <= 80; seed += 1) {
      const map = generateMap(seed);
      expect(generateMap(seed)).toEqual(map);
      for (const kind of ["wood", "stone", "gold"] as const) {
        expect(map.resources.filter((r) => r.kind === kind)).toHaveLength(RESOURCE_COUNTS[kind]);
      }
      expect(map.resources.filter((r) => r.kind === "wood" && distance(r, { x: 13, z: 13 }) < 8).length).toBeGreaterThanOrEqual(8);
      expect(map.resources.every((r) => Math.abs(r.x) <= 48 && Math.abs(r.z) <= 48 && distance(r, { x: 0, z: 0 }) >= 9)).toBe(true);
      expect(distance(map.enemy, { x: 0, z: 0 })).toBeGreaterThanOrEqual(34);
    }
  });
});
