import type { Building, ResourceKind, Stockpile, Villager, WorldSnapshot } from "../game/protocol";

export type InspectedTarget = { kind: "resource" | "enemy"; id: number } | null;
export interface SelectionDescription {
  title: string;
  detail: string;
  help: string;
  progress: number | null;
  progressLabel: string;
  units: Villager[];
  center?: Building;
}
const names: Record<ResourceKind, string> = { wood: "Wood", stone: "Stone", gold: "Gold" };
const orders = { gather: "Gathering", move: "Moving", build: "Building", attack: "Attacking", deliver: "Returning cargo" };
export function describeSelection(world: WorldSnapshot | null, ids: ReadonlySet<number>, buildingId: number | null, inspected: InspectedTarget): SelectionDescription {
  const units = world?.villagers.filter((v) => ids.has(v.id) && v.hp > 0) ?? [];
  const base = { units, progress: null, progressLabel: "" };
  if (units.length) {
    const hp = units.reduce((sum, v) => sum + v.hp, 0), max = units.reduce((sum, v) => sum + v.max_hp, 0);
    const unit = units[0];
    const detail = units.length === 1
      ? `HP ${unit.hp}/${unit.max_hp} · ${unit.order ? orders[unit.order.kind] : "Idle"} · ${unit.autonomous ? "Autonomous" : "Manual"}${unit.cargo ? ` · Carrying ${unit.cargo} ${unit.cargo_kind}` : ""}`
      : `${units.filter((v) => v.autonomous).length} autonomous · ${units.filter((v) => v.order === null).length} idle · HP ${hp}/${max}`;
    return { ...base, title: `${units.length} ${units.length === 1 ? "villager" : "villagers"} selected`, detail,
      help: "Right click to move, gather, build or attack. On touch, use Give order then tap a target.",
      progress: hp / max * 100, progressLabel: `Health ${hp} of ${max}` };
  }
  const building = world?.buildings.find((b) => b.id === buildingId && b.owner === "player" && b.hp > 0);
  if (building) {
    const complete = building.progress === 100;
    return { ...base, center: complete ? building : undefined,
      title: complete ? "Town center" : "Town center · under construction",
      detail: complete ? `HP ${building.hp}/${building.max_hp} · Receives resources` : `${building.progress}% built · HP ${building.hp}/${building.max_hp}`,
      help: complete ? "Recruit a villager, then send them to wood or gold." : "Select villagers and order them onto this foundation to finish building.",
      progress: complete ? building.hp / building.max_hp * 100 : building.progress,
      progressLabel: complete ? `Health ${building.hp} of ${building.max_hp}` : `Construction ${building.progress}%` };
  }
  const resource = inspected?.kind === "resource" ? world?.resources.find((r) => r.id === inspected.id) : undefined;
  if (resource) return { ...base, title: `${names[resource.kind]} · ${resource.amount} remaining`,
    detail: resource.amount ? `${resource.amount}/${resource.initial_amount} available` : "Depleted · find another deposit",
    help: "Select villagers, then order them to gather here. They carry resources back to a completed town center.",
    progress: resource.amount / resource.initial_amount * 100, progressLabel: `${resource.amount} remaining` };
  const enemy = inspected?.kind === "enemy" ? world?.buildings.find((b) => b.id === inspected.id && b.hp > 0) : undefined;
  if (enemy) return { ...base, title: "Enemy base", detail: `HP ${enemy.hp}/${enemy.max_hp} · Passive target`,
    help: "Select villagers and order an attack. Destroy this base to win.",
    progress: enemy.hp / enemy.max_hp * 100, progressLabel: `Enemy health ${enemy.hp} of ${enemy.max_hp}` };
  return { ...base, title: "No unit selected", detail: "Your settlement awaits orders.",
    help: "Select a villager or drag a selection. Use Home to return to your town center." };
}
export function resourceShortfall(stockpile: Stockpile, cost: Partial<Stockpile>): string {
  const missing = (Object.keys(cost) as ResourceKind[]).flatMap((kind) => {
    const amount = cost[kind]! - stockpile[kind];
    return amount > 0 ? [`${amount} ${kind}`] : [];
  });
  return missing.length ? `Need ${missing.join(", ")}.` : "";
}
export function nextIdleVillager(units: Villager[], afterId: number | null): Villager | undefined {
  const idle = units.filter((v) => v.hp > 0 && v.order === null).sort((a, b) => a.id - b.id);
  return idle.find((v) => v.id > (afterId ?? 0)) ?? idle[0];
}
