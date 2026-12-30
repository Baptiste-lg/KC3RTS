import { describe, expect, it } from "vitest";
import { facingFromMovement } from "./unit_facing";

describe("four-direction overhead facing", () => {
  it("faces along the movement axis and retains direction at rest", () => {
    expect(facingFromMovement(1, 0, "left")).toBe("right");
    expect(facingFromMovement(-1, 0, "right")).toBe("left");
    expect(facingFromMovement(0, -1, "left")).toBe("up");
    expect(facingFromMovement(0, 1, "right")).toBe("down");
    expect(facingFromMovement(0, 0, "up")).toBe("up");
  });
});
