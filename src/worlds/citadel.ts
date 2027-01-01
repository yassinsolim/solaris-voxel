import { M } from '../core/materials';
import { Builder } from './builder';

const YARD = 6;

/** Walled sandstone town on the sea, with a fountain court and a watchtower. */
export function citadel(): Uint8Array {
  const b = new Builder(1184);
  const { random } = b;

  // Rock platform in shallow water.
  b.box(0, 0, 0, 127, 1, 127, M.WATER);
  for (let z = 6; z <= 121; z++)
    for (let x = 6; x <= 121; x++) {
      const edge = Math.min(x - 6, 121 - x, z - 6, 121 - z);
      const height = Math.min(YARD - 1, Math.floor(edge * 1.3 + random() * 2));
      b.box(x, 0, z, x, height, z, edge < 5 ? M.ROCK : M.SANDSTONE);
    }

  curtainWall(b);

  // Paved court with a worn cross of marble.
  for (let z = 22; z <= 105; z++)
    for (let x = 22; x <= 105; x++)
      if (Math.abs(x - 64) < 4 || Math.abs(z - 64) < 4 || (x * 7 + z * 13) % 29 === 0) b.set(x, YARD - 1, z, M.MARBLE);

  // Canal through the court and two timber bridges over it.
  b.box(22, 2, 84, 105, 2, 92, M.SANDSTONE);
  b.box(22, 3, 84, 105, 5, 92, M.AIR);
  b.box(22, 3, 84, 105, 4, 92, M.WATER);
  for (const x of [44, 80]) bridge(b, x, 82, 94);

  fountain(b, 64, 62);
  watchtower(b, 28, 28);
  keep(b);

  house(b, 84, 24, 101, 40, 11, true);
  house(b, 24, 48, 38, 64, 10, false);
  house(b, 88, 50, 102, 72, 12, false);
  house(b, 24, 97, 46, 104, 9, true);
  house(b, 76, 97, 100, 104, 9, true);

  for (const [x, z] of [[46, 50], [82, 50], [46, 76], [82, 76], [58, 100], [70, 100]] as const) cypress(b, x, z);
  for (const [x, z] of [[42, 66], [52, 101], [84, 44]] as const) orangeTree(b, x, z);
  for (const [x, z] of [[80, 64], [83, 66], [41, 46], [104, 46]] as const) b.barrel(x, YARD, z);
  for (const [x, z, s] of [[50, 78, 3], [54, 79, 2], [78, 78, 3], [40, 72, 2], [86, 78, 2]] as const) b.crate(x, YARD, z, s);
  for (const [x, z] of [[56, 48], [72, 48], [56, 78], [72, 78]] as const) {
    b.box(x, YARD, z, x, YARD + 5, z, M.WOOD);
    b.set(x, YARD + 6, z, M.LAMP);
  }
  return b.data;
}

function curtainWall(b: Builder): void {
  const top = 19;
  b.walls(14, YARD, 14, 113, top, 113, M.SANDSTONE, 5);
  // Battlements on both edges of the walk.
  for (let a = 14; a <= 113; a++) {
    if (a % 4 > 1) continue;
    for (const edge of [14, 113]) {
      b.box(a, top + 1, edge, a, top + 2, edge, M.SANDSTONE);
      b.box(edge, top + 1, a, edge, top + 2, a, M.SANDSTONE);
    }
  }
  // Blind arches inside, a gate on the seaward side and one behind.
  for (let a = 28; a <= 100; a += 12) {
    for (const [from, to] of [[17, 18], [109, 110]] as const) {
      b.archway('x', a, YARD, from, to, 3, 5);
      if (Math.abs(a - 64) > 8) b.archway('z', a, YARD, from, to, 3, 5);
    }
  }
  b.archway('z', 64, YARD, 109, 113, 5, 6);
  b.archway('z', 64, YARD, 14, 18, 4, 5);
  b.box(57, top + 1, 108, 71, top + 6, 114, M.SANDSTONE);
  b.box(59, top + 2, 110, 69, top + 5, 112, M.AIR);
  for (let x = 57; x <= 71; x += 2) b.box(x, top + 7, 108, x, top + 7, 114, M.SANDSTONE);
  b.box(63, top + 3, 114, 65, top + 4, 114, M.LAMP);
  // Landing stage outside the gate.
  b.box(58, 2, 114, 70, YARD - 1, 127, M.WOOD);
  for (const x of [58, 70]) for (const z of [116, 121, 126]) b.box(x, 0, z, x, YARD + 2, z, M.WOOD);
  for (const [cx, cz] of [[101, 16], [111, 111], [16, 111]] as const) {
    b.cylinder(cx, cz, 6, 0, 25, M.SANDSTONE);
    b.cylinder(cx, cz, 7, 26, 27, M.SANDSTONE);
    b.cone(cx, cz, 7, 28, 9, M.TERRACOTTA);
    b.box(cx, 37, cz, cx, 39, cz, M.GOLD);
  }
}

function bridge(b: Builder, x: number, z0: number, z1: number): void {
  const mid = (z0 + z1) / 2;
  for (let z = z0; z <= z1; z++) {
    const y = YARD - 1 + Math.round(2.4 * Math.cos(((z - mid) / (z1 - z0)) * Math.PI));
    b.box(x - 4, y - 1, z, x + 4, y, z, M.WOOD);
    for (const side of [x - 4, x + 4]) {
      if (z % 3 === 0) b.box(side, y + 1, z, side, y + 2, z, M.WOOD);
      b.set(side, y + 3, z, M.WOOD);
      b.set(side, y + 2, z, M.WOOD);
    }
  }
}

function fountain(b: Builder, x: number, z: number): void {
  const y = YARD;
  b.cylinder(x, z, 11, y, y, M.MARBLE);
  b.cylinder(x, z, 10, y + 1, y + 2, M.MARBLE);
  b.cylinder(x, z, 9, y + 1, y + 2, M.WATER);
  b.cylinder(x, z, 2, y, y + 7, M.MARBLE);
  b.cylinder(x, z, 5, y + 7, y + 8, M.MARBLE);
  b.cylinder(x, z, 4, y + 8, y + 8, M.WATER);
  b.cylinder(x, z, 1, y + 8, y + 12, M.MARBLE);
  b.sphere(x, y + 14, z, 2, M.GOLD);
  for (const [dx, dz] of [[5, 0], [-5, 0], [0, 5], [0, -5]] as const)
    b.box(x + dx, y + 3, z + dz, x + dx, y + 8, z + dz, M.WATER);
}

function watchtower(b: Builder, x: number, z: number): void {
  b.cylinder(x, z, 9, YARD, 42, M.SANDSTONE, 6);
  for (let y = 14; y <= 38; y += 8) b.cylinder(x, z, 8, y, y, M.WOOD);
  for (let y = 12; y <= 36; y += 8)
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const)
      for (let r = 6; r <= 10; r++) {
        b.box(x + dx * r, y, z + dz * r, x + dx * r, y + 3, z + dz * r, M.AIR);
      }
  b.cylinder(x, z, 11, 43, 44, M.SANDSTONE);
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * Math.PI * 2;
    const px = Math.round(x + Math.cos(a) * 9), pz = Math.round(z + Math.sin(a) * 9);
    b.box(px, 45, pz, px, 50, pz, M.SANDSTONE);
  }
  b.cylinder(x, z, 3, 45, 46, M.LAMP);
  b.cylinder(x, z, 11, 51, 51, M.SANDSTONE);
  b.cone(x, z, 11, 52, 10, M.TERRACOTTA);
  b.box(x, 61, z, x, 63, z, M.GOLD);
  b.archway('z', x, YARD, z + 5, z + 10, 2, 5);
}

/** Arcaded hall on the north side. */
function keep(b: Builder): void {
  b.walls(46, YARD, 20, 82, 30, 38, M.SANDSTONE, 2);
  b.box(46, 18, 20, 82, 18, 38, M.WOOD);
  b.box(46, 30, 20, 82, 30, 38, M.SANDSTONE);
  for (let x = 51; x <= 77; x += 13) b.archway('z', x, YARD, 37, 38, 4, 5);
  for (let x = 50; x <= 78; x += 7) {
    b.archway('z', x, 21, 37, 38, 1, 4);
    b.archway('z', x, 21, 20, 21, 1, 4);
    b.box(x - 1, 21, 20, x + 1, 24, 20, M.GLASS);
  }
  b.box(46, 31, 20, 82, 31, 20, M.SANDSTONE);
  for (let x = 46; x <= 82; x += 2) b.box(x, 31, 38, x, 32, 38, M.SANDSTONE);
  b.cylinder(64, 29, 8, 31, 34, M.SANDSTONE, 6);
  b.dome(64, 35, 29, 8, M.GOLD, 6.6);
  b.box(64, 43, 29, 64, 47, 29, M.GOLD);
}

/** House with a gabled tile roof; `alongX` is the direction of the ridge. */
function house(b: Builder, x0: number, z0: number, x1: number, z1: number, height: number, alongX: boolean): void {
  const top = YARD + height;
  const wall = b.random() < 0.5 ? M.MARBLE : M.SANDSTONE;
  b.walls(x0, YARD, z0, x1, top, z1, wall);
  b.box(x0, YARD + 5, z0, x1, YARD + 5, z1, M.WOOD);
  const span = alongX ? z1 - z0 : x1 - x0;
  for (let k = 0; k <= Math.ceil(span / 2) + 1; k++) {
    const y = top + Math.floor(k * 0.7);
    if (alongX) {
      b.box(x0 - 1, y, z0 - 1 + k, x1 + 1, y + 1, z0 - 1 + k, M.TERRACOTTA);
      b.box(x0 - 1, y, z1 + 1 - k, x1 + 1, y + 1, z1 + 1 - k, M.TERRACOTTA);
      for (const x of [x0, x1]) b.box(x, top, z0 + k, x, y, Math.max(z0 + k, z1 - k), wall);
    } else {
      b.box(x0 - 1 + k, y, z0 - 1, x0 - 1 + k, y + 1, z1 + 1, M.TERRACOTTA);
      b.box(x1 + 1 - k, y, z0 - 1, x1 + 1 - k, y + 1, z1 + 1, M.TERRACOTTA);
      for (const z of [z0, z1]) b.box(x0 + k, top, z, Math.max(x0 + k, x1 - k), y, z, wall);
    }
  }
  // Door and shuttered windows on the two long sides.
  const mx = (x0 + x1) >> 1, mz = (z0 + z1) >> 1;
  if (alongX) {
    for (const z of [z0, z1]) {
      b.archway('z', mx, YARD, z, z, 1, 3);
      for (let x = x0 + 3; x < x1 - 2; x += 5) {
        b.box(x, YARD + 7, z, x + 1, YARD + 8, z, M.GLASS);
        b.set(x - 1, YARD + 7, z, M.PAINT_TEAL);
        b.set(x - 1, YARD + 8, z, M.PAINT_TEAL);
      }
    }
  } else {
    for (const x of [x0, x1]) {
      b.archway('x', mz, YARD, x, x, 1, 3);
      for (let z = z0 + 3; z < z1 - 2; z += 5) {
        b.box(x, YARD + 7, z, x, YARD + 8, z + 1, M.GLASS);
        b.set(x, YARD + 7, z - 1, M.PAINT_TEAL);
        b.set(x, YARD + 8, z - 1, M.PAINT_TEAL);
      }
    }
  }
}

function cypress(b: Builder, x: number, z: number): void {
  b.box(x, YARD - 1, z, x, YARD + 3, z, M.WOOD);
  for (let k = 0; k < 15; k++) {
    const r = 2.3 * Math.sin(Math.min(1, (k + 2) / 8) * Math.PI * 0.5) * (1 - Math.max(0, k - 7) / 9);
    b.cylinder(x, z, r, YARD + 2 + k, YARD + 2 + k, M.FOLIAGE);
  }
}

function orangeTree(b: Builder, x: number, z: number): void {
  b.box(x, YARD - 1, z, x, YARD + 5, z, M.WOOD);
  b.sphere(x, YARD + 8, z, 4, M.FOLIAGE, 0.5);
  for (const [dx, dy, dz] of [[4, 0, 0], [-4, 1, 0], [0, 0, 4], [2, 3, 1], [-1, 0, -4]] as const)
    if (b.get(x + dx, YARD + 8 + dy, z + dz) === M.FOLIAGE) b.set(x + dx, YARD + 8 + dy, z + dz, M.PAINT_YELLOW);
}
