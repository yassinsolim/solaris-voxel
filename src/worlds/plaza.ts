import { M } from '../core/materials';
import { Builder } from './builder';

const G = 2;
/** Underside of the first floor above the lobby. */
const LOBBY = 12;
const STOREY = 6;

interface Tower {
  x0: number; z0: number; x1: number; z1: number;
  storeys: number;
  neon: number;
}

/** A glass high-rise on eight columns and a lift core, with a water tank on top and a fountain in front. */
export function glassPlaza(): Uint8Array {
  const b = new Builder(1972);
  b.box(0, 0, 0, 127, 1, 127, M.CONCRETE);
  for (let z = 0; z < 114; z++)
    for (let x = 0; x < 128; x++) if ((x >> 2) % 4 === 0 || (z >> 2) % 4 === 0) b.set(x, 1, z, M.MARBLE);
  b.box(0, 1, 114, 127, 1, 127, M.ASPHALT);
  for (let x = 3; x < 124; x += 12) b.box(x, 1, 120, x + 6, 1, 120, M.PAINT_YELLOW);

  const high: Tower = { x0: 44, z0: 26, x1: 83, z1: 65, storeys: 7, neon: M.NEON_CYAN };
  const low: Tower = { x0: 98, z0: 34, x1: 121, z1: 57, storeys: 4, neon: M.NEON_MAGENTA };
  tower(b, high);
  tower(b, low);
  rooftop(b, high);
  skybridge(b, high.x1 + 2, low.x0 - 1, 42, LOBBY + STOREY * 2);

  fountain(b, 64, 92);
  market(b, 6, 24);
  pergola(b, 14, 84);
  pergola(b, 92, 84);

  for (const [x, z] of [[40, 78], [88, 78], [40, 106], [88, 106], [8, 78], [120, 78], [8, 106], [120, 106]] as const) tree(b, x, z);
  for (const x of [48, 80]) for (const z of [84, 98]) {
    b.box(x, G, z, x, G, z + 5, M.STEEL);
    b.box(x - 1, G + 1, z, x + 1, G + 1, z + 5, M.WOOD);
  }
  for (const x of [20, 44, 84, 108]) {
    b.box(x, G, 112, x, 12, 112, M.STEEL);
    b.box(x - 1, 13, 111, x + 1, 13, 113, M.LAMP);
  }
  // Generators behind the towers.
  for (let k = 0; k < 4; k++) b.barrel(52 + k * 4, G, 20);
  for (let k = 0; k < 3; k++) b.barrel(104 + k * 4, G, 27);
  return b.data;
}

function tower(b: Builder, { x0, z0, x1, z1, storeys, neon }: Tower): void {
  const { random } = b;
  const top = LOBBY + storeys * STOREY;
  const cx = (x0 + x1) >> 1, cz = (z0 + z1) >> 1;

  for (let y = LOBBY; y <= top; y += STOREY) {
    b.box(x0, y, z0, x1, y, z1, M.CONCRETE);
    b.walls(x0, y, z0, x1, y, z1, M.CHROME);
    if (y === top) break;
    b.walls(x0, y + 1, z0, x1, y + STOREY - 1, z1, M.GLASS);
    for (let x = x0; x <= x1; x += 6) for (const z of [z0, z1]) b.box(x, y + 1, z, x, y + STOREY - 1, z, M.STEEL);
    for (let z = z0; z <= z1; z += 6) for (const x of [x0, x1]) b.box(x, y + 1, z, x, y + STOREY - 1, z, M.STEEL);
    b.box(x1, y + 1, z1, x1, y + STOREY - 1, z1, M.STEEL);
    // Desks, and lights left on here and there.
    for (let z = z0 + 4; z < z1 - 4; z += 6)
      for (let x = x0 + 4; x < x1 - 4; x += 6) {
        if (random() < 0.45) b.box(x, y + 1, z, x + 2, y + 1, z + 1, M.WOOD);
        if (random() < 0.3) b.box(x, y + STOREY - 1, z, x + 2, y + STOREY - 1, z, M.LAMP);
      }
  }

  // The only ground contact: columns at the corners and half way along each side, and the lift core.
  for (const x of [x0 + 1, cx, x1 - 2])
    for (const z of [z0 + 1, cz, z1 - 2]) if (x !== cx || z !== cz) b.box(x, G, z, x + 1, top, z + 1, M.STEEL);
  b.box(cx - 3, G, cz - 3, cx + 4, top, cz + 4, M.AIR);
  b.walls(cx - 3, G, cz - 3, cx + 4, top, cz + 4, M.CONCRETE);
  b.box(cx, G, cz + 4, cx + 1, G + 6, cz + 4, M.AIR);
  b.box(cx - 3, top, cz - 3, cx + 4, top, cz + 4, M.CONCRETE);

  // The lobby glazing stands free: a slot under the ceiling keeps it from carrying the building.
  b.walls(x0 + 4, G, z0 + 4, x1 - 4, LOBBY - 3, z1 - 4, M.GLASS);
  b.box(cx - 3, G, z1 - 4, cx + 4, G + 6, z1 - 4, M.AIR);
  b.walls(x0, LOBBY - 1, z0, x1, LOBBY - 1, z1, neon);
  b.box(x0 + 7, LOBBY - 1, z1 - 8, x1 - 7, LOBBY - 1, z1 - 8, M.NEON_AMBER);
  b.box(cx - 5, G, z1 - 11, cx + 6, G + 2, z1 - 10, M.WOOD);
  b.box(cx - 5, G + 3, z1 - 11, cx + 6, G + 3, z1 - 10, M.MARBLE);
}

function rooftop(b: Builder, { x0, z0, x1, z1, storeys }: Tower): void {
  const roof = LOBBY + storeys * STOREY;
  b.walls(x0, roof + 1, z0, x1, roof + 1, z1, M.CHROME);
  // Water tank, open at the top, near the front edge.
  const xa = x1 - 17, za = z1 - 16;
  for (const x of [xa + 1, xa + 12]) for (const z of [za + 1, za + 12]) b.box(x, roof + 1, z, x + 1, roof + 2, z + 1, M.STEEL);
  b.box(xa, roof + 3, za, xa + 14, 63, za + 14, M.WATER);
  b.box(xa, roof + 3, za, xa + 14, roof + 3, za + 14, M.STEEL);
  b.walls(xa, roof + 3, za, xa + 14, 63, za + 14, M.PAINT_TEAL);
  b.box(xa + 1, 63, za + 1, xa + 13, 63, za + 13, M.AIR);
  // Helipad.
  b.box(x0 + 4, roof, z0 + 4, x0 + 16, roof, z0 + 16, M.ASPHALT);
  b.walls(x0 + 4, roof, z0 + 4, x0 + 16, roof, z0 + 16, M.PAINT_YELLOW);
  for (const x of [x0 + 8, x0 + 12]) b.box(x, roof, z0 + 7, x, roof, z0 + 13, M.MARBLE);
  b.box(x0 + 8, roof, z0 + 10, x0 + 12, roof, z0 + 10, M.MARBLE);
  b.box(x1 - 4, roof + 1, z0 + 4, x1 - 4, 62, z0 + 4, M.STEEL);
  b.set(x1 - 4, 63, z0 + 4, M.NEON_MAGENTA);
}

/** Hangs on the lower tower alone; the joint at the other end lets the two fall separately. */
function skybridge(b: Builder, xa: number, xb: number, z: number, y: number): void {
  b.box(xa, y, z, xb, y, z + 6, M.CHROME);
  b.box(xa, y + 6, z, xb, y + 6, z + 6, M.CHROME);
  for (const side of [z, z + 6]) {
    b.box(xa, y + 1, side, xb, y + 5, side, M.GLASS);
    for (let x = xb; x >= xa; x -= 4) b.box(x, y + 1, side, x, y + 5, side, M.STEEL);
  }
  b.box(xa + 1, y + 5, z + 3, xb - 1, y + 5, z + 3, M.LAMP);
}

/** Two bowls over a basin, all full to the brim. */
function fountain(b: Builder, x: number, z: number): void {
  b.cylinder(x, z, 11, G, G + 2, M.MARBLE);
  b.cylinder(x, z, 9, G, G + 2, M.WATER);
  b.cylinder(x, z, 9, G - 1, G - 1, M.NEON_CYAN, 7);
  for (const [radius, y] of [[6, 7], [3, 11]] as const) {
    b.cylinder(x, z, radius, y, y + 2, M.MARBLE);
    b.cylinder(x, z, radius - 1, y + 1, y + 2, M.WATER);
  }
  b.cylinder(x, z, 1, G, 14, M.MARBLE);
  b.set(x, 15, z, M.GOLD);
}

/** A brick hall under a timber roof. */
function market(b: Builder, x: number, z: number): void {
  const w = 25, d = 41;
  b.walls(x, G, z, x + w, 11, z + d, M.BRICK);
  for (let k = z + 4; k < z + d - 5; k += 8) b.archway('x', k + 2, G, x + w, x + w, 2, 4);
  b.archway('z', x + 12, G, z + d, z + d, 3, 4);
  for (let k = 0; k <= 13; k++) {
    b.box(x + k - 1, 12 + (k >> 1), z - 1, x + k, 12 + (k >> 1), z + d + 1, M.WOOD);
    b.box(x + w - k, 12 + (k >> 1), z - 1, x + w - k + 1, 12 + (k >> 1), z + d + 1, M.WOOD);
  }
  for (const end of [z, z + d]) for (let k = 0; k < 12; k++) b.box(x + k + 1, 12, end, x + w - k - 1, 11 + (k >> 1), end, M.WOOD);
  for (let k = z + 4; k < z + d - 6; k += 9) {
    b.crate(x + 5, G, k, 4);
    b.crate(x + 16, G, k + 2, 3);
    b.box(x + 1, 11, k, x + w - 1, 11, k, M.WOOD);
    b.set(x + 12, 10, k, M.LAMP);
  }
}

function pergola(b: Builder, x: number, z: number): void {
  for (const px of [x, x + 11, x + 22]) for (const pz of [z, z + 18]) b.box(px, G, pz, px, 9, pz, M.WOOD);
  for (const pz of [z, z + 18]) b.box(x - 1, 10, pz, x + 23, 10, pz, M.WOOD);
  for (let px = x; px <= x + 22; px += 2) b.box(px, 11, z - 1, px, 11, z + 19, M.WOOD);
  for (const [tx, tz] of [[x + 5, z + 5], [x + 15, z + 5], [x + 5, z + 12], [x + 15, z + 12]] as const) {
    b.box(tx + 1, G, tz + 1, tx + 1, G + 1, tz + 1, M.STEEL);
    b.box(tx, G + 2, tz, tx + 2, G + 2, tz + 2, M.WOOD);
  }
}

function tree(b: Builder, x: number, z: number): void {
  b.walls(x - 2, G, z - 2, x + 2, G + 1, z + 2, M.MARBLE);
  b.box(x - 1, G, z - 1, x + 1, G, z + 1, M.FOLIAGE);
  b.box(x, G, z, x, 10, z, M.WOOD);
  b.sphere(x, 12, z, 4, M.BLOSSOM, 0.5, true);
}
