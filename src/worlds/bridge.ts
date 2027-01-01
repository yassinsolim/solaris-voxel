import { M } from '../core/materials';
import { noise3 } from '../core/random';
import { Builder } from './builder';

/** Top of the canyon walls and, one above it, the underside of the deck. */
const RIM = 29;
/** Road surface. */
const ROAD = 31;
const TOWERS = [43, 84] as const;
/** Ends of the span. One free voxel separates them from the abutments, so that only the towers carry it. */
const WEST = 32, EAST = 95;
const Z0 = 57, Z1 = 71;
const TOP = 62;

/** A red suspension bridge over a river gorge. Its cables are tied to its own deck, so without towers it all comes down. */
export function bridgeCanyon(): Uint8Array {
  const b = new Builder(1937);
  b.box(0, 0, 0, 127, 1, 127, M.WATER);
  canyon(b);
  for (const [xa, xb, face] of [[0, WEST - 2, WEST - 9], [EAST + 2, 127, EAST + 9]] as const) {
    b.box(xa, RIM + 1, Z0, xb, ROAD - 1, Z1, M.CONCRETE);
    b.box(face, 0, Z0 - 2, xa === 0 ? xb : xa, RIM, Z1 + 2, M.CONCRETE);
    road(b, xa, xb);
  }

  b.box(WEST, RIM + 1, Z0, EAST, ROAD - 1, Z1, M.CONCRETE);
  for (const z of [Z0 + 2, Z1 - 2]) b.box(WEST, RIM, z, EAST, RIM, z, M.STEEL);
  road(b, WEST, EAST);
  for (const x of TOWERS) tower(b, x);
  for (const z of [Z0, Z1]) cable(b, z);

  cargo(b);
  barge(b, 58, 92);
  woods(b);
  return b.data;
}

function canyon(b: Builder): void {
  const strata = [M.ROCK, M.ROCK, M.TERRACOTTA, M.SANDSTONE, M.ROCK, M.TERRACOTTA, M.SANDSTONE, M.SANDSTONE];
  for (let z = 0; z < 128; z++)
    for (let y = 0; y <= RIM; y++) {
      const layer = strata[Math.min(7, Math.floor((y + 3 * noise3(z * 0.05, 1, 0)) / 4))]!;
      for (const east of [false, true]) {
        // Harder layers stand out as ledges, and the whole wall leans back.
        const ledge = layer === M.SANDSTONE ? 2 : layer === M.ROCK ? 1 : 0;
        const wall = 21 + 9 * noise3(y * 0.1, east ? 40 : 3, z * 0.06) + ledge + (RIM - y) * 0.12;
        const depth = Math.min(WEST - 2, Math.round(wall));
        const m = y === RIM && noise3(z * 0.13, east ? 9 : 5, 2) < 0.62 ? M.FOLIAGE : layer;
        b.box(east ? 127 : 0, y, z, east ? 127 - depth : depth, y, z, m);
      }
    }
}

function road(b: Builder, xa: number, xb: number): void {
  b.box(xa, ROAD, Z0, xb, ROAD, Z1, M.ASPHALT);
  for (const z of [Z0, Z1]) {
    b.box(xa, ROAD, z, xb, ROAD + 1, z, M.CONCRETE);
    b.box(xa, ROAD + 2, z, xb, ROAD + 2, z, M.STEEL);
  }
  for (let x = xa; x <= xb; x++) if (x % 7 < 4) b.set(x, ROAD, (Z0 + Z1) / 2, M.PAINT_YELLOW);
}

function tower(b: Builder, x: number): void {
  for (const z of [Z0 - 4, Z1 + 1]) {
    b.box(x - 3, 0, z - 1, x + 4, 4, z + 4, M.CONCRETE);
    b.box(x - 1, 5, z, x + 2, TOP, z + 3, M.PAINT_RED);
    b.box(x, TOP + 1, z + 1, x + 1, TOP + 1, z + 2, M.NEON_MAGENTA);
  }
  for (const [y0, y1] of [[RIM - 2, RIM], [44, 46], [TOP - 3, TOP - 1]] as const)
    b.box(x, y0, Z0 - 4, x + 1, y1, Z1 + 4, M.PAINT_RED);
}

/** The main cable over both towers, tied to the ends of the deck, with its hangers. */
function cable(b: Builder, z: number): void {
  const [west, east] = TOWERS;
  const middle = (west + east + 1) / 2, half = middle - west;
  const height = (x: number): number => {
    if (x < west) return Math.round(ROAD + 2 + (TOP - 2 - ROAD - 2) * ((x - WEST) / (west - WEST)));
    if (x > east + 1) return Math.round(ROAD + 2 + (TOP - 2 - ROAD - 2) * ((EAST - x) / (EAST - east - 1)));
    return Math.round(ROAD + 5 + (TOP - 2 - ROAD - 5) * ((x - middle) / half) ** 2);
  };
  for (let x = WEST; x <= EAST; x++) {
    const y = height(x), next = x < EAST ? height(x + 1) : y;
    b.box(x, Math.min(y, next), z, x, Math.max(y, next), z, M.PAINT_RED);
    if ((x - west) % 4 !== 2) continue;
    b.box(x, ROAD + 3, z, x, y - 1, z, M.STEEL);
    b.set(x, y, z, M.LAMP);
  }
}

/** Two trucks that should not have been parked here, and what they were carrying. */
function cargo(b: Builder): void {
  const y = ROAD + 1;
  const truck = (x: number, z: number, paint: number): void => {
    for (const wx of [x + 1, x + 8, x + 13]) for (const wz of [z, z + 4]) b.box(wx, y, wz, wx + 1, y + 1, wz, M.CHARCOAL);
    b.box(x, y + 1, z, x + 15, y + 1, z + 4, M.STEEL);
    b.box(x, y + 2, z, x + 10, y + 6, z + 4, paint);
    b.box(x + 1, y + 2, z + 1, x + 9, y + 5, z + 3, M.BARREL);
    b.box(x + 12, y + 2, z, x + 15, y + 5, z + 4, M.MARBLE);
    b.box(x + 15, y + 4, z + 1, x + 15, y + 5, z + 3, M.GLASS);
    for (const wz of [z, z + 4]) b.set(x + 15, y + 2, wz, M.LAMP);
  };
  truck(48, 65, M.PAINT_BLUE);
  truck(66, 59, M.PAINT_TEAL);
  for (const [x, z, size] of [[50, 59, 4], [55, 59, 4], [52, 63, 2], [69, 66, 4], [74, 66, 4], [35, 60, 3], [90, 66, 3]] as const)
    b.crate(x, y, z, size);
  b.crate(51, y + 4, 59, 3);
  b.crate(72, y + 4, 66, 3);
  for (const [x, z] of [[61, 60], [64, 61], [66, 67], [80, 67], [36, 66], [91, 61]] as const) b.barrel(x, y, z);
}

function barge(b: Builder, x: number, z: number): void {
  b.box(x, 0, z, x + 9, 2, z + 25, M.STEEL);
  b.walls(x, 3, z, x + 9, 3, z + 25, M.PAINT_RED);
  b.box(x + 2, 3, z + 18, x + 7, 7, z + 23, M.MARBLE);
  b.box(x + 2, 5, z + 18, x + 7, 6, z + 18, M.GLASS);
  b.box(x + 1, 8, z + 17, x + 8, 8, z + 24, M.PAINT_BLUE);
  for (let k = 0; k < 3; k++) {
    b.crate(x + 1, 3, z + 2 + k * 5, 4);
    b.barrel(x + 7, 3, z + 3 + k * 5);
  }
}

/** Pines on both rims, clear of the road. */
function woods(b: Builder): void {
  const { random } = b;
  for (let k = 0; k < 44; k++) {
    const inland = 3 + Math.floor(random() * 15), x = k % 2 === 0 ? inland : 127 - inland;
    const z = 4 + Math.floor(random() * 120), height = 9 + Math.floor(random() * 7);
    if (z > Z0 - 8 && z < Z1 + 8) continue;
    b.box(x, RIM + 1, z, x, RIM + height - 2, z, M.WOOD);
    for (let y = 3; y < height; y++) {
      const r = ((height - y) / height) * 3.6 * (y % 3 === 0 ? 1 : 0.72);
      b.cylinder(x, z, r, RIM + y, RIM + y, M.FOLIAGE);
    }
    b.box(x, RIM + 1, z, x, RIM + height - 3, z, M.WOOD);
  }
}
