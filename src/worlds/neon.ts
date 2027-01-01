import { M } from '../core/materials';
import { Builder } from './builder';

interface Tower {
  x0: number; z0: number; x1: number; z1: number;
  top: number;
  wall: number;
  /** Side facing the street: +1 when the street is at higher x. */
  street: 1 | -1;
}

const STOREY = 8;
const STREET_Y = 2;

/** Cyberpunk street between two rows of towers, running along z. */
export function neonAlley(): Uint8Array {
  const b = new Builder(2049);
  const { random } = b;

  b.box(0, 0, 0, 127, 1, 127, M.ASPHALT);
  // Lane markings and kerbs.
  for (let z = 4; z < 128; z += 14) b.box(63, 1, z, 64, 1, z + 6, M.PAINT_YELLOW);
  b.box(0, 2, 0, 47, 2, 127, M.CONCRETE);
  b.box(81, 2, 0, 127, 2, 127, M.CONCRETE);

  const towers: Tower[] = [
    { x0: 8, z0: 3, x1: 42, z1: 34, top: 50, wall: M.CONCRETE, street: 1 },
    { x0: 12, z0: 41, x1: 42, z1: 74, top: 61, wall: M.PANEL, street: 1 },
    { x0: 8, z0: 83, x1: 42, z1: 122, top: 42, wall: M.CONCRETE, street: 1 },
    { x0: 86, z0: 3, x1: 119, z1: 40, top: 59, wall: M.PANEL, street: -1 },
    { x0: 86, z0: 48, x1: 117, z1: 78, top: 43, wall: M.BRICK, street: -1 },
    { x0: 86, z0: 86, x1: 120, z1: 122, top: 52, wall: M.CONCRETE, street: -1 },
  ];
  for (const t of towers) tower(b, t);

  // Blade signs, hung out over the pavement.
  bladeSign(b, 43, 44, 14, 1, 'HOTEL', M.NEON_MAGENTA, M.NEON_CYAN);
  bladeSign(b, 43, 50, 58, 1, 'SOLARIS', M.NEON_CYAN, M.NEON_MAGENTA);
  bladeSign(b, 43, 34, 98, 1, 'BAR', M.NEON_AMBER, M.NEON_MAGENTA);
  bladeSign(b, 85, 52, 30, -1, 'ARCADE', M.NEON_AMBER, M.NEON_CYAN);
  bladeSign(b, 85, 36, 64, -1, 'NOVA', M.NEON_MAGENTA, M.NEON_AMBER);
  bladeSign(b, 85, 42, 106, -1, 'RAMEN', M.NEON_CYAN, M.NEON_AMBER);

  // Lettering flat on the fronts, read from the street.
  board(b, 43, 15, 66, 1, 'NOODLE', M.NEON_AMBER);
  board(b, 85, 15, 10, -1, 'CYBER', M.NEON_CYAN);
  board(b, 85, 15, 91, -1, 'MOTEL', M.NEON_MAGENTA);
  board(b, 43, 15, 32, 1, 'DELI', M.NEON_CYAN);

  skybridge(b, 43, 85, 70, 27);

  stall(b, 48, 16, M.PAINT_RED, M.NEON_AMBER);
  stall(b, 48, 88, M.PAINT_TEAL, M.NEON_CYAN);
  stall(b, 74, 52, M.PAINT_BLUE, M.NEON_MAGENTA);

  for (const [x, z] of [[46, 38], [83, 44], [46, 79], [83, 82]] as const) {
    b.barrel(x, 3, z);
    b.barrel(x, 3, z + 3);
  }
  for (const [x, z] of [[50, 48], [77, 20], [50, 112], [77, 98]] as const) streetLamp(b, x, z);
  car(b, 55, 34, M.PAINT_TEAL);
  car(b, 68, 76, M.PAINT_RED);

  // Cables across the street, pinned to both fronts.
  for (const [z, y] of [[22, 33], [50, 37], [94, 30], [112, 35]] as const) {
    for (let x = 42; x <= 86; x++) {
      const sag = Math.round(3.5 * (1 - ((x - 64) / 22) ** 2));
      b.set(x, y - sag, z, M.PANEL);
      b.set(x, y - sag - 1, z, x % 5 === 0 ? (x % 10 === 0 ? M.NEON_AMBER : M.LAMP) : b.get(x, y - sag - 1, z));
      if (x < 64) b.set(x + 1, y - sag, z, M.PANEL);
      else b.set(x - 1, y - sag, z, M.PANEL);
    }
  }
  for (let k = 0; k < 14; k++) {
    const x = random() < 0.5 ? 44 : 82;
    const z = 6 + Math.floor(random() * 116);
    if (b.get(x, 3, z) === 0 && b.get(x + 1, 3, z + 1) === 0) b.crate(x, 3, z, 2);
  }
  b.puddles(1, 0.11, 0.47, 48, 0, 80, 127, M.ASPHALT);
  return b.data;
}

function tower(b: Builder, t: Tower): void {
  const { random } = b;
  const { x0, z0, x1, z1, top, wall } = t;
  const front = t.street === 1 ? x1 : x0;
  b.walls(x0, STREET_Y, z0, x1, top, z1, wall);

  // Lift core: what the whole building hangs on once the walls are gone.
  const cx = (x0 + x1) >> 1, cz = (z0 + z1) >> 1;
  b.walls(cx - 4, STREET_Y, cz - 4, cx + 4, top, cz + 4, M.CONCRETE);

  for (let y = STREET_Y; y <= top; y += STOREY) {
    b.box(x0, y, z0, x1, y, z1, M.CONCRETE);
    const sill = y + 2, head = y + 5;
    if (head >= top) break;
    const ground = y === STREET_Y;
    const window = (alongX: boolean, at: number, fixed: number): void => {
      const lit = random();
      const m = lit < 0.3 ? M.LAMP : lit < 0.35 ? M.NEON_CYAN : M.GLASS;
      for (let a = at; a < at + 3; a++)
        for (let yy = sill; yy <= head; yy++) {
          // Lit rooms show a dark frame around the light.
          const edge = m !== M.GLASS && (yy === sill || (random() < 0.06));
          const v = edge ? M.PANEL : m;
          if (alongX) b.set(a, yy, fixed, v);
          else b.set(fixed, yy, a, v);
        }
    };
    for (let x = x0 + 3; x + 3 < x1; x += 5) {
      window(true, x, z0);
      window(true, x, z1);
    }
    for (let z = z0 + 3; z + 3 < z1; z += 5) {
      window(false, z, t.street === 1 ? x0 : x1);
      if (!ground) window(false, z, front);
    }
    if (ground) {
      // Shop fronts under a neon strip.
      for (let z = z0 + 2; z < z1 - 8; z += 10) {
        b.box(front, y + 1, z, front, y + 5, z + 7, M.GLASS);
        b.box(front, y + 1, z + 3, front, y + 4, z + 4, M.AIR);
      }
      b.box(front + t.street, y + 7, z0 + 1, front + t.street * 3, y + 7, z1 - 1, M.PANEL);
      b.box(front + t.street * 3, y + 6, z0 + 1, front + t.street * 3, y + 6, z1 - 1, random() < 0.5 ? M.NEON_CYAN : M.NEON_MAGENTA);
    } else if (random() < 0.7) {
      // A balcony with a rail and an air conditioner.
      const z = z0 + 3 + Math.floor(random() * (z1 - z0 - 14));
      const out = front + t.street;
      b.box(Math.min(out, out + t.street * 2), y, z, Math.max(out, out + t.street * 2), y, z + 8, M.CONCRETE);
      b.box(out + t.street * 2, y + 1, z, out + t.street * 2, y + 2, z + 8, M.STEEL);
      b.box(Math.min(out, out + t.street), y + 1, z + 1, Math.max(out, out + t.street), y + 2, z + 3, M.MARBLE);
    }
  }

  // Ribs at the corners and a drainpipe.
  for (const x of [x0, x1]) for (const z of [z0, z1]) b.box(x, STREET_Y, z, x, top, z, M.PANEL);
  b.box(front + t.street, STREET_Y + 1, z1 - 1, front + t.street, top - 2, z1 - 1, M.STEEL);

  b.box(x0, top, z0, x1, top, z1, M.CONCRETE);
  b.walls(x0, top, z0, x1, Math.min(63, top + 1), z1, wall);
  if (top > 60) return;
  for (let k = 0; k < 4; k++) {
    const x = x0 + 3 + Math.floor(random() * (x1 - x0 - 10));
    const z = z0 + 3 + Math.floor(random() * (z1 - z0 - 10));
    b.box(x, top + 1, z, x + 4, Math.min(63, top + 3), z + 4, M.MARBLE);
    b.box(x + 1, Math.min(63, top + 3), z + 1, x + 3, Math.min(63, top + 3), z + 3, M.PANEL);
  }
  if (top < 54) {
    // Water tank and mast.
    b.box(x0 + 3, top + 1, z0 + 3, x0 + 3, top + 3, z0 + 3, M.STEEL);
    b.box(x0 + 7, top + 1, z0 + 7, x0 + 7, top + 3, z0 + 7, M.STEEL);
    b.cylinder(x0 + 5, z0 + 5, 3, top + 4, top + 8, M.WOOD);
    b.cylinder(x0 + 5, z0 + 5, 2, top + 5, top + 8, M.WATER);
    b.box(x1 - 3, top + 1, z1 - 3, x1 - 3, 62, z1 - 3, M.STEEL);
    b.set(x1 - 3, 63, z1 - 3, M.NEON_MAGENTA);
  }
}

/** A board standing out from a front at x, lettered down both faces. */
function bladeSign(b: Builder, x: number, top: number, z: number, out: 1 | -1, text: string, ink: number, frame: number): void {
  const bottom = top - text.length * 6 - 1;
  const xa = out === 1 ? x + 1 : x - 7, xb = xa + 6;
  b.box(xa, bottom, z, xb, top, z + 2, M.PANEL);
  for (const face of [z, z + 2]) {
    b.box(xa, bottom, face, xb, bottom, face, frame);
    b.box(xa, top, face, xb, top, face, frame);
    b.box(xa, bottom, face, xa, top, face, frame);
    b.box(xb, bottom, face, xb, top, face, frame);
  }
  [...text].forEach((letter, k) => {
    const y = top - 1 - k * 6;
    b.letter(letter, xb - 2, y, z, -1, 0, ink);
    b.letter(letter, xa + 2, y, z + 2, 1, 0, ink);
  });
  // Brackets back to the wall.
  for (const y of [bottom + 3, top - 3]) b.box(Math.min(x, xa), y, z + 1, Math.max(x, xa), y, z + 1, M.STEEL);
}

/** Letters on a dark board against a front. `side` is the way the front faces. */
function board(b: Builder, x: number, y: number, z: number, side: 1 | -1, text: string, ink: number): void {
  const length = text.length * 4 + 1;
  const along = side === 1 ? -1 : 1;
  const za = side === 1 ? z - length + 1 : z;
  b.box(x, y - 6, za, x, y, za + length - 1, M.PANEL);
  b.text(text, x + side, y - 1, side === 1 ? z - 1 : z + 1, 0, along, ink);
}

function skybridge(b: Builder, xa: number, xb: number, z: number, y: number): void {
  b.box(xa - 1, y, z, xb + 1, y, z + 6, M.STEEL);
  b.box(xa - 1, y + 7, z, xb + 1, y + 7, z + 6, M.STEEL);
  for (const side of [z, z + 6]) {
    b.box(xa, y + 1, side, xb, y + 6, side, M.GLASS);
    for (let x = xa; x <= xb; x += 6) b.box(x, y + 1, side, x, y + 6, side, M.STEEL);
    b.box(xa, y, side, xb, y, side, M.NEON_CYAN);
  }
  b.box(xa + 2, y + 6, z + 3, xb - 2, y + 6, z + 3, M.LAMP);
  // Doorways through both fronts.
  b.box(xa - 1, y + 1, z + 2, xa - 1, y + 5, z + 4, M.AIR);
  b.box(xb + 1, y + 1, z + 2, xb + 1, y + 5, z + 4, M.AIR);
}

function stall(b: Builder, x: number, z: number, cloth: number, light: number): void {
  const y = STREET_Y;
  for (const px of [x, x + 6]) for (const pz of [z, z + 9]) b.box(px, y, pz, px, y + 7, pz, M.STEEL);
  for (let k = 0; k <= 11; k++) b.box(x - 1, y + 8, z - 1 + k, x + 7, y + 8, z - 1 + k, k % 4 < 2 ? cloth : M.MARBLE);
  b.box(x, y, z + 1, x + 1, y + 2, z + 8, M.WOOD);
  b.box(x, y + 3, z + 1, x + 1, y + 3, z + 8, M.STEEL);
  b.box(x + 1, y + 7, z + 1, x + 5, y + 7, z + 1, light);
  b.box(x + 1, y + 7, z + 8, x + 5, y + 7, z + 8, light);
  b.box(x + 4, y, z + 2, x + 4, y + 1, z + 2, M.WOOD);
  b.box(x + 4, y, z + 6, x + 4, y + 1, z + 6, M.WOOD);
}

function streetLamp(b: Builder, x: number, z: number): void {
  const reach = x < 64 ? 1 : -1;
  b.box(x, STREET_Y, z, x, 16, z, M.STEEL);
  b.box(Math.min(x, x + reach * 4), 16, z, Math.max(x, x + reach * 4), 16, z, M.STEEL);
  b.box(Math.min(x + reach * 2, x + reach * 4), 15, z, Math.max(x + reach * 2, x + reach * 4), 15, z, M.LAMP);
}

function car(b: Builder, x: number, z: number, paint: number): void {
  for (const wx of [x, x + 6]) for (const wz of [z + 2, z + 10]) b.box(wx, 2, wz, wx, 3, wz + 1, M.CHARCOAL);
  b.box(x, 3, z, x + 6, 4, z + 13, paint);
  for (const wx of [x, x + 6]) for (const wz of [z + 2, z + 10]) b.box(wx, 3, wz, wx, 3, wz + 1, M.CHARCOAL);
  b.box(x + 1, 5, z + 4, x + 5, 6, z + 10, M.GLASS);
  b.box(x + 1, 7, z + 4, x + 5, 7, z + 10, paint);
  b.box(x + 1, 4, z, x + 1, 4, z, M.LAMP);
  b.box(x + 5, 4, z, x + 5, 4, z, M.LAMP);
  b.box(x + 1, 4, z + 13, x + 5, 4, z + 13, M.NEON_MAGENTA);
}
