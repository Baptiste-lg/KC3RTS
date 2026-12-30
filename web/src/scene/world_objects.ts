import {
  CanvasTexture,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  NearestFilter,
  PlaneGeometry,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
} from "three";
import type { ResourceNode } from "../game/protocol";
import { generateVillagerPixels } from "./villager_pixels";
import { terrainAt, terrainHash, TERRAIN_COLORS } from "./terrain";
import type { UnitFacing } from "./unit_facing";

type Ink = readonly [number, number, number, number?];
const outline: Ink = [34, 43, 42];

class PixelArt {
  readonly data: Uint8ClampedArray;
  constructor(readonly width: number, readonly height: number) {
    this.data = new Uint8ClampedArray(width * height * 4);
  }
  pixel(x: number, y: number, color: Ink): void {
    if (x < 0 || x >= this.width || y < 0 || y >= this.height) return;
    const offset = (y * this.width + x) * 4;
    this.data[offset] = color[0]; this.data[offset + 1] = color[1];
    this.data[offset + 2] = color[2]; this.data[offset + 3] = color[3] ?? 255;
  }
  rect(x: number, y: number, width: number, height: number, color: Ink): void {
    for (let py = Math.max(0, y); py < Math.min(this.height, y + height); py += 1)
      for (let px = Math.max(0, x); px < Math.min(this.width, x + width); px += 1) this.pixel(px, py, color);
  }
  ellipse(cx: number, cy: number, rx: number, ry: number, color: Ink): void {
    for (let y = cy - ry; y <= cy + ry; y += 1)
      for (let x = cx - rx; x <= cx + rx; x += 1)
        if (((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1) this.pixel(x, y, color);
  }
  polygon(points: readonly (readonly [number, number])[], color: Ink): void {
    for (let y = 0; y < this.height; y += 1) {
      for (let x = 0; x < this.width; x += 1) {
        let inside = false;
        for (let i = 0, j = points.length - 1; i < points.length; j = i, i += 1) {
          const a = points[i], b = points[j];
          if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) inside = !inside;
        }
        if (inside) this.pixel(x, y, color);
      }
    }
  }
  texture(): CanvasTexture {
    const canvas = document.createElement("canvas");
    canvas.width = this.width; canvas.height = this.height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Canvas 2D is required for pixel art");
    const image = context.createImageData(this.width, this.height);
    image.data.set(this.data); context.putImageData(image, 0, 0);
    const texture = new CanvasTexture(canvas);
    texture.magFilter = NearestFilter; texture.minFilter = NearestFilter;
    texture.generateMipmaps = false; texture.colorSpace = SRGBColorSpace;
    return texture;
  }
}

function hash(x: number, y: number): number {
  let value = Math.imul(x + 1169, 374761393) + Math.imul(y + 313, 668265263);
  value = Math.imul(value ^ value >>> 13, 1274126177);
  return (value ^ value >>> 16) >>> 0;
}

function sprite(art: PixelArt, width: number, height: number): Sprite {
  const result = new Sprite(new SpriteMaterial({ map: art.texture(), transparent: true, alphaTest: .05, depthWrite: false }));
  result.center.set(.5, 0); result.scale.set(width, height, 1); result.position.y = .04;
  return result;
}

export function createGround(radius: number, seed = 1): Group {
  const group = new Group(); group.name = "ground";
  const extent = radius + 24;
  const surroundings = new Mesh(new PlaneGeometry(radius * 12, radius * 12),
    new MeshBasicMaterial({ color: 0x225b83, side: DoubleSide }));
  surroundings.rotation.x = -Math.PI / 2; surroundings.position.y = -.02; group.add(surroundings);
  const size = 456;
  const art = new PixelArt(size, size);
  for (let y = 0; y < size; y += 3) for (let x = 0; x < size; x += 3) {
    const wx = (x / size * 2 - 1) * extent, wz = (y / size * 2 - 1) * extent;
    const kind = terrainAt(wx, wz, radius, seed);
    const h = terrainHash(x / 3, y / 3, seed);
    const color = TERRAIN_COLORS[kind];
    const tint = h % 5 - 2;
    art.rect(x, y, 3, 3, [color[0] + tint, color[1] + tint, color[2] + tint]);
    if (["grass", "meadow", "scrub"].includes(kind)) {
      const village = wx * wx / 26 + wz * wz / 16 < 1;
      const path = (Math.abs(wz - wx) < .7 && wx > 0 && wx < 13) ||
        (Math.abs(wz + wx * .86) < .65 && wx > -14 && wx < 14);
      if (village || path) art.rect(x, y, 3, 3, h % 3 ? [173, 157, 105] : [179, 163, 111]);
      else if (h % 17 === 0) {
        art.pixel(x + 1, y + 1, [color[0] - 18, color[1] - 12, color[2] - 10]);
        art.pixel(x + 2, y, [color[0] + 18, color[1] + 13, color[2] + 8]);
      } else if (h % 139 === 0) art.pixel(x + 1, y + 2, [223, 208, 135]);
    } else if (kind === "water" && h % 31 === 0) art.rect(x, y + 1, 2, 1, [75, 156, 185]);
  }
  const surface = new Mesh(new PlaneGeometry(extent * 2, extent * 2),
    new MeshBasicMaterial({ map: art.texture(), side: DoubleSide }));
  surface.rotation.x = -Math.PI / 2; group.add(surface);
  return group;
}

function buildingArt(enemy: boolean): PixelArt {
  const art = new PixelArt(40, 40);
  const roof: Ink = enemy ? [165, 70, 63] : [171, 110, 67];
  const shade: Ink = enemy ? [119, 49, 49] : [124, 76, 51];
  art.ellipse(20, 33, 17, 4, [43, 61, 40, 100]);
  art.rect(5, 15, 30, 19, outline);
  art.rect(7, 17, 26, 15, [205, 194, 150]);
  art.rect(7, 27, 26, 5, [169, 155, 116]);
  art.rect(4, 9, 32, 19, outline);
  art.polygon([[6, 11], [33, 11], [33, 25], [6, 25]], roof);
  art.rect(6, 19, 27, 6, shade);
  art.rect(6, 10, 27, 2, [221, 161, 98]);
  for (let y = 14; y < 25; y += 4) for (let x = 8; x < 32; x += 6) art.rect(x + y % 3, y, 4, 1, shade);
  art.rect(17, 27, 6, 7, [79, 63, 46]);
  art.rect(9, 28, 4, 3, [88, 108, 108]); art.rect(27, 28, 4, 3, [88, 108, 108]);
  art.rect(28, 5, 4, 8, outline); art.rect(29, 6, 2, 6, [152, 144, 120]);
  art.rect(5, 4, 1, 9, outline);
  art.polygon([[6, 4], [15, 4], [12, 8], [6, 8]], enemy ? [236, 104, 76] : [244, 211, 105]);
  return art;
}

export function createTownCenter(): Group {
  const group = new Group(); group.name = "town-center";
  group.add(sprite(buildingArt(false), 6.8, 6.8));
  return group;
}

export function createEnemyBase(): Group {
  const group = new Group(); group.name = "enemy-base";
  group.add(sprite(buildingArt(true), 6.8, 6.8));
  return group;
}

function treeArt(id: number): PixelArt {
  const art = new PixelArt(32, 48);
  const shift = id % 3;
  art.ellipse(16, 44, 12, 3, [45, 76, 53, 100]);
  art.rect(13, 27, 7, 17, outline); art.rect(15, 28, 4, 15, [111, 78, 53]);
  art.ellipse(16, 23, 14, 18, outline);
  art.ellipse(15, 21, 12, 15, [37 + shift * 4, 106 + shift * 8, 58]);
  art.ellipse(12, 16, 8, 8, [63 + shift * 4, 143 + shift * 7, 65]);
  art.ellipse(21, 23, 8, 9, [47 + shift * 3, 127 + shift * 7, 58]);
  for (let i = 0; i < 13; i += 1) {
    const x = 6 + hash(id, i) % 20, y = 9 + hash(i, id) % 21;
    if (art.data[(y * 32 + x) * 4 + 3]) art.rect(x, y, 2, 1, [130, 184, 87]);
  }
  return art;
}

function rockArt(gold: boolean): PixelArt {
  const art = new PixelArt(32, 32);
  art.ellipse(16, 27, 14, 4, [42, 69, 52, 100]);
  art.polygon([[2, 23], [7, 14], [14, 10], [23, 13], [30, 22], [27, 28], [6, 28]], outline);
  art.polygon([[4, 22], [9, 15], [15, 12], [22, 15], [27, 22], [25, 26], [6, 26]], [143, 158, 155]);
  art.polygon([[15, 12], [22, 15], [27, 22], [25, 26], [16, 26]], [104, 120, 123]);
  art.rect(8, 19, 5, 2, [202, 213, 201]);
  if (gold) {
    art.polygon([[9, 19], [14, 14], [18, 16], [16, 22], [11, 24]], [236, 177, 54]);
    art.rect(10, 18, 3, 2, [255, 228, 115]);
    art.rect(21, 21, 5, 3, [226, 162, 48]);
    art.rect(22, 21, 2, 1, [255, 230, 119]);
  }
  return art;
}

export function createResourceNode(node: ResourceNode): Group {
  const group = new Group(); group.name = `resource-${node.id}`;
  group.userData = { kind: "resource", id: node.id };
  group.position.set(node.x, 0, node.z);
  group.add(node.kind === "wood" ? sprite(treeArt(node.id), 3.4, 4.8) : sprite(rockArt(node.kind === "gold"), 4.8, 4.8));
  return group;
}

export function createVillagerSprite(id: number, carrying: boolean, seed = 1, facing: UnitFacing = "right"): Sprite {
  const pixels = generateVillagerPixels(id, carrying, seed, facing);
  const art = new PixelArt(pixels.width, pixels.height);
  art.data.set(pixels.data);
  const result = sprite(art, 1.35, 1.8);
  result.name = `villager-${id}`;
  result.userData = { kind: "villager", id, facing };
  return result;
}
