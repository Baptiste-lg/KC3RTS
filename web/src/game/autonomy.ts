import type { Villager, VillagerOrder, WorldSnapshot } from "./protocol";

const TARGETS = { wood: 60, stone: 30, gold: 30 };
const distanceSquared = (a: { x: number; z: number }, b: { x: number; z: number }): number => (a.x - b.x) ** 2 + (a.z - b.z) ** 2;

export function autonomousOrder(world: WorldSnapshot, unit: Villager): VillagerOrder {
  if (!unit.autonomous || unit.order || (world.tick + unit.id) % 10 !== 0) return unit.order;
  if (unit.cargo > 0) {
    const centers = world.buildings.filter((b) => b.owner === "player" && b.hp > 0 && b.progress === 100);
    let center = centers[0];
    for (const candidate of centers) if (distanceSquared(unit, candidate) < distanceSquared(unit, center)) center = candidate;
    return center ? { kind: "deliver", id: center.id } : null;
  }
  let best = Infinity;
  let order: VillagerOrder = null;
  for (const building of world.buildings) {
    if (building.owner !== "player" || building.hp <= 0 || building.progress >= 100) continue;
    const builders = world.villagers.filter((v) => v.hp > 0 && v.order?.kind === "build" && v.order.id === building.id).length;
    const score = distanceSquared(unit, building);
    if (builders < 3 && score < best) { best = score; order = { kind: "build", id: building.id }; }
  }
  if (order) return order;
  for (const resource of world.resources) {
    if (resource.amount <= 0) continue;
    const workers = world.villagers.filter((v) => v.hp > 0 && v.order?.kind === "gather" && v.order.id === resource.id).length;
    const score = Math.floor(world.stockpile[resource.kind] * 100 / TARGETS[resource.kind]) + Math.floor(distanceSquared(unit, resource) / 10) + workers * 12;
    if (score < best) { best = score; order = { kind: "gather", id: resource.id }; }
  }
  return order;
}
