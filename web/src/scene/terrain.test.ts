import { describe, expect, it } from "vitest";
import { terrainAt } from "./terrain";

describe("seeded visual terrain", () => {
  it("keeps every playable position dry and places ocean outside the island", () => {
    for (const seed of [1, 42, 91, 12345, 2147483646]) {
      const types = new Set<string>();
      for (let x = -49; x <= 49; x += 2) for (let z = -49; z <= 49; z += 2) {
        const type = terrainAt(x, z, 52, seed);
        expect(["grass", "meadow", "scrub"]).toContain(type);
        types.add(type);
      }
      expect(types.size).toBe(3);
      expect(terrainAt(90, 90, 52, seed)).toBe("ocean");
    }
  });
});
