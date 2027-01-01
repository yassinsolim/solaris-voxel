import { M } from '../core/materials';
import { Builder } from './builder';

const G = 2;

/** Scrapyard with a tower crane, a brick warehouse and far too much fuel. */
export function teardownYard(): Uint8Array {
  const b = new Builder(77);
  const { random } = b;

  b.box(0, 0, 0, 127, 1, 127, M.CONCRETE);
  for (let z = 0; z < 128; z++)
    for (let x = 0; x < 128; x++) {
      if (x % 16 === 0 || z % 16 === 0) b.set(x, 1, z, M.ASPHALT);
      else if (random() < 0.015) b.set(x, 1, z, M.CHARCOAL);
    }

  warehouse(b);
  crane(b, 76, 76);
  overpass(b);
  containers(b);

  // Fuel dump, close enough together to go off as one.
  for (let z = 0; z < 4; z++) for (let x = 0; x < 4; x++) b.barrel(68 + x * 4, G, 50 + z * 4);
  for (const [x, z] of [[14, 62], [18, 62], [16, 66], [56, 30], [56, 34], [108, 62], [112, 62], [110, 66], [22, 116], [26, 116]] as const)
    b.barrel(x, G, z);
  b.box(64, G, 47, 64, G + 1, 66, M.PAINT_YELLOW);
  b.box(84, G, 47, 84, G + 1, 66, M.PAINT_YELLOW);

  // Free-standing test pillars.
  for (let k = 0; k < 4; k++) {
    const x = 92 + k * 9;
    b.box(x, G, 76, x + 3, G + 17 - k * 3, 79, M.CONCRETE);
    b.box(x - 1, G, 75, x + 4, G, 80, M.CONCRETE);
    for (let y = G + 3; y < G + 15 - k * 3; y += 4) b.walls(x, y, 76, x + 3, y, 79, M.PAINT_YELLOW);
  }

  // Scrap heaps and pallets.
  for (const [cx, cz, r] of [[50, 108, 8], [62, 114, 6], [116, 92, 6]] as const)
    for (let z = -r; z <= r; z++)
      for (let x = -r; x <= r; x++) {
        const h = Math.floor((r - Math.hypot(x, z)) * 0.8 + random() * 1.5);
        for (let y = 0; y < h; y++)
          b.set(cx + x, G + y, cz + z, [M.STEEL, M.CHARCOAL, M.PAINT_RED, M.ROCK, M.CHROME, M.STEEL][Math.floor(random() * 6)]!);
      }
  for (const [x, z, s] of [[60, 20, 4], [60, 25, 3], [66, 22, 4], [60, 40, 4]] as const) b.crate(x, G, z, s);
  for (const [x, z] of [[88, 46], [44, 70], [100, 96]] as const) floodlight(b, x, z);
  b.puddles(1, 0.07, 0.3, 50, 60, 120, 120, M.CONCRETE);
  return b.data;
}

function warehouse(b: Builder): void {
  const x0 = 6, z0 = 6, x1 = 52, z1 = 54, top = 22;
  b.walls(x0, G, z0, x1, top, z1, M.BRICK, 2);
  b.box(x0, 1, z0, x1, 1, z1, M.CONCRETE);
  for (let z = z0; z <= z1; z += 8) {
    b.box(x0 - 1, G, z, x0 - 1, top, z + 1, M.BRICK);
    b.box(x1 + 1, G, z, x1 + 1, top, z + 1, M.BRICK);
  }
  // Tall windows.
  for (let z = z0 + 4; z < z1 - 4; z += 8)
    for (const x of [x0, x1 - 1]) {
      b.box(x, 9, z, x + 1, 17, z + 3, M.AIR);
      b.box(x, 9, z, x, 17, z + 3, M.GLASS);
      b.box(x, 13, z, x, 13, z + 3, M.STEEL);
    }
  // Loading doors.
  b.box(18, G, z1 - 1, 40, 14, z1, M.AIR);
  b.box(17, 15, z1 - 1, 41, 15, z1 + 1, M.PAINT_YELLOW);
  b.box(x1 - 1, G, 24, x1 + 1, 7, 30, M.AIR);

  // Saw-tooth roof: glass to the north, steel to the south, on trusses and posts.
  for (let bay = 0; bay < 4; bay++) {
    const z = z0 + bay * 12;
    for (let k = 0; k <= 12; k++) {
      const y = top + 1 + Math.floor(k * 0.6);
      if (z + k <= z1) b.box(x0, y, z + k, x1, y, z + k, M.STEEL);
    }
    const end = Math.min(z1, z + 12);
    b.box(x0, top + 1, end, x1, top + 8, end, M.GLASS);
    for (let x = x0; x <= x1; x += 6) b.box(x, top + 1, end, x, top + 8, end, M.STEEL);
    for (let k = 0; k <= 12 && z + k <= z1; k++) {
      const y = top + Math.floor(k * 0.6);
      b.box(x0, top, z + k, x0, y, z + k, M.BRICK);
      b.box(x1, top, z + k, x1, y, z + k, M.BRICK);
    }
    b.box(x0, top, z, x1, top, z, M.STEEL);
    for (const x of [22, 36]) b.box(x, G, z + 1, x, top + 1, z + 1, M.STEEL);
  }
  b.box(x0, top + 1, z0, x1, top + 1, z0, M.STEEL);

  for (const x of [14, 29, 44]) for (const z of [18, 42]) {
    b.box(x, top - 3, z, x, top + 4, z, M.STEEL);
    b.box(x - 1, top - 4, z - 1, x + 1, top - 4, z + 1, M.LAMP);
  }
  // Racking, with fuel on the bottom shelf.
  for (const x of [11, 30]) {
    for (let z = 12; z <= 36; z += 8) b.box(x, G, z, x, 15, z, M.PAINT_BLUE);
    for (const y of [6, 11]) b.box(x, y, 12, x + 3, y, 36, M.WOOD);
    for (let z = 14; z <= 34; z += 5) {
      b.crate(x + 1, 7, z, 3);
      if (b.random() < 0.7) b.crate(x + 1, 12, z + 1, 2);
    }
    b.barrel(x + 2, G, 16);
    b.barrel(x + 2, G, 30);
  }
}

/** Lattice mast and jib; the load hangs on an unbroken cable. */
function crane(b: Builder, x: number, z: number): void {
  const top = 54;
  b.box(x - 4, G, z - 4, x + 7, G + 2, z + 7, M.CONCRETE);
  for (let y = G; y <= top; y++) {
    for (const px of [x, x + 3]) for (const pz of [z, z + 3]) b.set(px, y, pz, M.PAINT_YELLOW);
    const k = y % 8;
    const a = k < 4 ? k : 7 - k;
    b.set(x + a, y, z, M.PAINT_YELLOW);
    b.set(x + 3 - a, y, z + 3, M.PAINT_YELLOW);
    b.set(x, y, z + a, M.PAINT_YELLOW);
    b.set(x + 3, y, z + 3 - a, M.PAINT_YELLOW);
    if (k === 0) b.walls(x, y, z, x + 3, y, z + 3, M.PAINT_YELLOW);
  }
  b.box(x - 1, top, z - 1, x + 4, top, z + 4, M.STEEL);
  // Cab.
  b.box(x - 1, top - 6, z + 4, x + 4, top - 1, z + 8, M.GLASS);
  b.box(x - 1, top - 6, z + 4, x + 4, top - 6, z + 8, M.PAINT_RED);
  b.box(x - 1, top - 1, z + 4, x + 4, top - 1, z + 8, M.PAINT_RED);

  // Jib towards -x, counter-jib towards +x.
  for (let px = x - 62; px <= x + 24; px++) {
    b.set(px, top + 1, z, M.PAINT_YELLOW);
    b.set(px, top + 1, z + 3, M.PAINT_YELLOW);
    b.set(px, top + 4, z + 1, M.PAINT_YELLOW);
    b.set(px, top + 4, z + 2, M.PAINT_YELLOW);
    if (px % 4 === 0) {
      b.box(px, top + 1, z, px, top + 1, z + 3, M.PAINT_YELLOW);
      b.box(px, top + 2, z, px, top + 3, z, M.PAINT_YELLOW);
      b.box(px, top + 2, z + 3, px, top + 3, z + 3, M.PAINT_YELLOW);
      b.box(px, top + 4, z, px, top + 4, z + 3, M.PAINT_YELLOW);
    }
  }
  b.box(x + 16, top - 3, z, x + 24, top + 3, z + 3, M.CONCRETE);
  b.box(x + 1, top + 1, z + 1, x + 2, 62, z + 2, M.PAINT_YELLOW);
  b.set(x + 1, 63, z + 1, M.NEON_MAGENTA);

  // Trolley, cable, hook block and a hanging container.
  const hx = x - 40;
  b.box(hx - 2, top, z, hx + 2, top, z + 3, M.STEEL);
  b.box(hx, 32, z + 1, hx, top, z + 1, M.STEEL);
  b.box(hx - 1, 30, z, hx + 1, 31, z + 2, M.PAINT_YELLOW);
  b.box(hx - 7, 29, z + 1, hx + 7, 29, z + 1, M.STEEL);
  container(b, hx - 9, 21, z - 3, 19, M.PAINT_RED, true);
}

function container(b: Builder, x: number, y: number, z: number, length: number, paint: number, alongX: boolean): void {
  const x1 = x + (alongX ? length : 8) - 1, z1 = z + (alongX ? 8 : length) - 1;
  b.box(x, y, z, x1, y + 7, z1, paint);
  b.box(x + 1, y + 1, z + 1, x1 - 1, y + 6, z1 - 1, M.AIR);
  for (const px of [x, x1]) for (const pz of [z, z1]) b.box(px, y, pz, px, y + 7, pz, M.STEEL);
  if (alongX) b.box(x1, y + 1, z + 3, x1, y + 6, z + 4, M.STEEL);
  else b.box(x + 3, y + 1, z1, x + 4, y + 6, z1, M.STEEL);
}

function containers(b: Builder): void {
  const paints = [M.PAINT_BLUE, M.PAINT_TEAL, M.PAINT_RED, M.PAINT_YELLOW];
  const stack = (x: number, z: number, heights: number, alongX: boolean, first: number): void => {
    for (let k = 0; k < heights; k++) container(b, x, G + k * 8, z, 20, paints[(first + k) % 4]!, alongX);
  };
  stack(92, 8, 3, false, 0);
  stack(101, 8, 2, false, 2);
  stack(110, 9, 4, false, 1);
  stack(92, 32, 2, true, 3);
  stack(6, 88, 2, true, 1);
  stack(8, 98, 3, true, 2);
  stack(30, 92, 1, false, 0);
}

/** A cut-off length of elevated road on pillars. */
function overpass(b: Builder): void {
  const z0 = 100, z1 = 118, y = 24;
  for (const x of [72, 94, 116]) {
    b.box(x, G, z0 + 6, x + 4, y - 3, z1 - 6, M.CONCRETE);
    b.box(x - 1, y - 3, z0 + 1, x + 5, y - 1, z1 - 1, M.CONCRETE);
  }
  b.box(66, y, z0, 127, y + 1, z1, M.CONCRETE);
  b.box(66, y + 2, z0 + 2, 127, y + 2, z1 - 2, M.ASPHALT);
  for (let x = 68; x < 126; x += 9) b.box(x, y + 2, (z0 + z1) >> 1, x + 4, y + 2, (z0 + z1) >> 1, M.MARBLE);
  for (const z of [z0, z1]) {
    b.box(66, y + 2, z, 127, y + 3, z, M.CONCRETE);
    for (let x = 66; x < 128; x += 5) b.box(x, y + 4, z, x, y + 5, z, M.STEEL);
    b.box(66, y + 5, z, 127, y + 5, z, M.STEEL);
  }
  // Torn end, with the reinforcement showing.
  for (let z = z0; z <= z1; z++) {
    const bite = Math.floor(b.random() * 5);
    b.box(66, y, z, 66 + bite, y + 5, z, M.AIR);
    if (z % 3 === 0) b.box(63, y, z, 67 + bite, y, z, M.STEEL);
  }
}

function floodlight(b: Builder, x: number, z: number): void {
  b.box(x, G, z, x, 24, z, M.STEEL);
  b.box(x - 2, 25, z, x + 2, 27, z, M.STEEL);
  b.box(x - 2, 25, z + 1, x + 2, 27, z + 1, M.LAMP);
}
