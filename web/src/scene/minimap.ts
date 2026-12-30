import type { GroundPoint, WorldSnapshot } from "../game/protocol";
import { terrainAt, TERRAIN_COLORS } from "./terrain";

export function mapToMini(point: GroundPoint, radius: number, size: number): GroundPoint {
  return { x: (point.x / radius + 1) * size / 2, z: (point.z / radius + 1) * size / 2 };
}

export function miniToMap(x: number, y: number, radius: number, size: number): GroundPoint {
  return {
    x: Math.max(-radius, Math.min(radius, (x / size * 2 - 1) * radius)),
    z: Math.max(-radius, Math.min(radius, (y / size * 2 - 1) * radius)),
  };
}

export class Minimap {
  private world: WorldSnapshot | null = null;
  private focus: GroundPoint = { x: 0, z: 0 };
  private pointer: number | null = null;
  private terrain: { seed: number; radius: number; colors: string[] } | null = null;
  constructor(private readonly canvas: HTMLCanvasElement, private readonly onFocus: (point: GroundPoint) => void) {
    canvas.addEventListener("pointerdown", this.pointerDown);
    canvas.addEventListener("pointermove", this.pointerMove);
    canvas.addEventListener("pointerup", this.pointerUp);
    canvas.addEventListener("pointercancel", this.pointerUp);
    canvas.addEventListener("keydown", this.keyDown);
  }
  draw(world: WorldSnapshot, focus: GroundPoint, viewport: GroundPoint[]): void {
    this.world = world; this.focus = focus;
    const ctx = this.canvas.getContext("2d");
    if (!ctx) return;
    const size = this.canvas.width;
    ctx.clearRect(0, 0, size, size);
    const extent = world.map_radius + 24;
    if (!this.terrain || this.terrain.seed !== world.seed || this.terrain.radius !== extent) {
      const colors: string[] = [];
      for (let z = 0; z < 32; z++) for (let x = 0; x < 32; x++) {
        const kind = terrainAt((x / 32 * 2 - 1) * extent, (z / 32 * 2 - 1) * extent, world.map_radius, world.seed);
        colors.push(`rgb(${TERRAIN_COLORS[kind].join(",")})`);
      }
      this.terrain = { seed: world.seed, radius: extent, colors };
    }
    this.terrain.colors.forEach((color, i) => { ctx.fillStyle = color; ctx.fillRect(i % 32 * size / 32, Math.floor(i / 32) * size / 32, size / 32 + 1, size / 32 + 1); });
    for (const node of world.resources) {
      if (node.amount <= 0) continue;
      const p = mapToMini(node, extent, size);
      ctx.fillStyle = node.kind === "wood" ? "#164b2a" : node.kind === "stone" ? "#d4dbce" : "#f4c85f";
      ctx.fillRect(p.x - 2, p.z - 2, 4, 4);
    }
    for (const building of world.buildings) {
      if (building.hp <= 0) continue;
      const p = mapToMini(building, extent, size);
      ctx.fillStyle = building.owner === "enemy" ? "#e56858" : "#75c9de";
      if (building.owner === "enemy") {
        ctx.beginPath(); ctx.moveTo(p.x, p.z - 6); ctx.lineTo(p.x + 6, p.z);
        ctx.lineTo(p.x, p.z + 6); ctx.lineTo(p.x - 6, p.z); ctx.closePath(); ctx.fill();
      } else ctx.fillRect(p.x - 5, p.z - 5, 10, 10);
      ctx.strokeStyle = "#13291c"; ctx.strokeRect(p.x - 5, p.z - 5, 10, 10);
    }
    ctx.fillStyle = "#fff4c5";
    for (const villager of world.villagers) {
      if (villager.hp <= 0) continue;
      const p = mapToMini(villager, extent, size);
      ctx.beginPath(); ctx.arc(p.x, p.z, 2.4, 0, Math.PI * 2); ctx.fill();
    }
    const camera = mapToMini(focus, extent, size);
    ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 1.5;
    if (viewport.length === 4) {
      ctx.beginPath();
      viewport.forEach((corner, index) => {
        const p = mapToMini(corner, extent, size);
        if (index === 0) ctx.moveTo(p.x, p.z); else ctx.lineTo(p.x, p.z);
      });
      ctx.closePath(); ctx.stroke();
    }
    ctx.fillStyle = "#ffffff"; ctx.fillRect(camera.x - 2, camera.z - 2, 4, 4);
    ctx.strokeStyle = "rgba(0, 0, 0, .65)"; ctx.strokeRect(1, 1, size - 2, size - 2);
  }
  dispose(): void {
    this.releasePointer();
    this.canvas.removeEventListener("pointerdown", this.pointerDown);
    this.canvas.removeEventListener("pointermove", this.pointerMove);
    this.canvas.removeEventListener("pointerup", this.pointerUp);
    this.canvas.removeEventListener("pointercancel", this.pointerUp);
    this.canvas.removeEventListener("keydown", this.keyDown);
  }
  private moveTo(event: PointerEvent): void {
    if (!this.world) return;
    const rect = this.canvas.getBoundingClientRect();
    this.focus = miniToMap((event.clientX - rect.left) / rect.width * this.canvas.width,
      (event.clientY - rect.top) / rect.height * this.canvas.height, this.world.map_radius + 24, this.canvas.width);
    this.focus = { x: Math.max(-this.world.map_radius, Math.min(this.world.map_radius, this.focus.x)), z: Math.max(-this.world.map_radius, Math.min(this.world.map_radius, this.focus.z)) };
    this.onFocus(this.focus);
  }
  private readonly pointerDown = (event: PointerEvent): void => {
    if (!this.world || event.button > 0) return;
    this.pointer = event.pointerId;
    this.canvas.setPointerCapture?.(event.pointerId);
    this.moveTo(event);
  };
  private readonly pointerMove = (event: PointerEvent): void => { if (this.pointer !== null && event.pointerId === this.pointer) this.moveTo(event); };
  private releasePointer(): void {
    if (this.pointer !== null && this.canvas.hasPointerCapture?.(this.pointer)) this.canvas.releasePointerCapture(this.pointer);
    this.pointer = null;
  }
  private readonly pointerUp = (event: PointerEvent): void => { if (event.pointerId === this.pointer) this.releasePointer(); };
  private readonly keyDown = (event: KeyboardEvent): void => {
    if (!this.world) return;
    const direction: Record<string, GroundPoint> = { ArrowLeft: { x: -1, z: 0 }, ArrowRight: { x: 1, z: 0 }, ArrowUp: { x: 0, z: -1 }, ArrowDown: { x: 0, z: 1 } };
    const delta = direction[event.code];
    if (!delta) return;
    event.preventDefault(); event.stopPropagation();
    const step = this.world.map_radius / 8, radius = this.world.map_radius;
    this.focus = { x: Math.max(-radius, Math.min(radius, this.focus.x + delta.x * step)), z: Math.max(-radius, Math.min(radius, this.focus.z + delta.z * step)) };
    this.onFocus(this.focus);
  };
}
