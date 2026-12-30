// Original visual terrain. All legal simulation coordinates remain dry land;
// the shoreline is outside the playable boundary, not a hidden movement rule.
export type TerrainKind = "ocean" | "water" | "shore" | "sand" | "meadow" | "grass" | "scrub";
export const TERRAIN_COLORS: Record<TerrainKind, readonly number[]> = {
  ocean: [34, 91, 131], water: [43, 125, 163], shore: [85, 168, 183],
  sand: [218, 198, 129], meadow: [145, 178, 91], grass: [111, 158, 77], scrub: [122, 148, 79],
};
export function terrainHash(x: number, z: number, seed: number): number {
  let value = Math.imul(x + seed % 997, 374761393) + Math.imul(z + 313, 668265263);
  value = Math.imul(value ^ value >>> 13, 1274126177);
  return (value ^ value >>> 16) >>> 0;
}
function noise(x: number, z: number, seed: number): number {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = x - ix, fz = z - iz;
  const sx = fx * fx * (3 - 2 * fx), sz = fz * fz * (3 - 2 * fz);
  const n = (a: number, b: number): number => (terrainHash(a, b, seed) % 10000) / 10000;
  return (n(ix, iz) * (1 - sx) + n(ix + 1, iz) * sx) * (1 - sz)
    + (n(ix, iz + 1) * (1 - sx) + n(ix + 1, iz + 1) * sx) * sz;
}
export function terrainAt(x: number, z: number, radius: number, seed: number): TerrainKind {
  const coast = radius + 12 + noise(x / 14, z / 14, seed) * 7;
  const edge = (Math.abs(x) ** 4 + Math.abs(z) ** 4) ** .25 - coast;
  if (edge > 5) return "ocean";
  if (edge > 1.2) return "water";
  if (edge > 0) return "shore";
  if (edge > -2.5) return "sand";
  const biome = noise(x / 21, z / 21, seed + 17) + .25 * noise(x / 8, z / 8, seed + 79);
  return biome > .78 ? "scrub" : biome < .48 ? "meadow" : "grass";
}
