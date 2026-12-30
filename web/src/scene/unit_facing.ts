export type UnitFacing = "left" | "right" | "up" | "down";

export function facingFromMovement(dx: number, dz: number, previous: UnitFacing): UnitFacing {
  if (Math.hypot(dx, dz) < .01) return previous;
  if (Math.abs(dx) > Math.abs(dz)) return dx > 0 ? "right" : "left";
  return dz > 0 ? "down" : "up";
}
