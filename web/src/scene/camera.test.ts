import { describe, expect, it } from "vitest";
import { OrthographicCamera, Vector3 } from "three";
import { createWorldCamera, resizeWorldCamera } from "./camera";

describe("overhead world camera", () => {
  it("keeps east right and north up for selection and minimap alignment", () => {
    const camera = createWorldCamera(16 / 9, 52);
    const center = new Vector3(0, 0, 0).project(camera);
    const east = new Vector3(10, 0, 0).project(camera);
    const north = new Vector3(0, 0, -10).project(camera);

    expect(camera).toBeInstanceOf(OrthographicCamera);
    expect(east.x).toBeGreaterThan(0);
    expect(east.y).toBeCloseTo(0);
    expect(north.y).toBeGreaterThan(0);
    expect(north.x).toBeCloseTo(0);
    expect(camera.position.y).toBeGreaterThan(0);
    expect(center.x).toBeCloseTo(0);
    expect(center.y).toBeCloseTo(0);
  });

  it("widens the visible field to keep the map on narrow viewports", () => {
    const camera = createWorldCamera(16 / 9, 52);
    const height = camera.top - camera.bottom;

    resizeWorldCamera(camera, 1);

    expect(camera.top - camera.bottom).toBeGreaterThan(height);
    expect(camera.right - camera.left).toBeCloseTo(112);
    expect(camera.top - camera.bottom).toBeCloseTo(112);
  });
});
