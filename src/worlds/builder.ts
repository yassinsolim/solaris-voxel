import { M } from '../core/materials';
import { SX, SY, SZ, VOLUME, inBounds, index } from '../core/grid';
import { noise3, seeded, type Random } from '../core/random';

/** 3x5 capitals, one string of 15 bits per letter, top row first. */
const FONT: Record<string, string> = {
  A: '010101111101101', B: '110101110101110', C: '011100100100011', D: '110101101101110', E: '111100110100111',
  F: '111100110100100', G: '011100101101011', H: '101101111101101', I: '111010010010111', K: '101101110101101',
  L: '100100100100111', M: '101111111101101', N: '110101101101101', O: '111101101101111', P: '110101110100100',
  R: '110101110101101', S: '011100010001110', T: '111010010010010', U: '101101101101111', V: '101101101101010',
  X: '101101010101101', Y: '101101010010010', Z: '111001010100111', '2': '110001010100111', '4': '101101111001001',
  '7': '111001010010010', '0': '111101101101111', '-': '000000111000000',
};

/** Drawing helpers over a raw voxel array. Boxes are inclusive on both ends. */
export class Builder {
  readonly data = new Uint8Array(VOLUME);
  readonly random: Random;

  constructor(seed: number) {
    this.random = seeded(seed);
  }

  set(x: number, y: number, z: number, m: number): void {
    if (inBounds(x, y, z)) this.data[index(x, y, z)] = m;
  }

  get(x: number, y: number, z: number): number {
    return inBounds(x, y, z) ? this.data[index(x, y, z)]! : 0;
  }

  box(xa: number, y0: number, za: number, xb: number, y1: number, zb: number, m: number): void {
    const x0 = Math.max(0, Math.min(xa, xb)), x1 = Math.min(SX - 1, Math.max(xa, xb));
    const z0 = Math.max(0, Math.min(za, zb)), z1 = Math.min(SZ - 1, Math.max(za, zb));
    for (let z = z0; z <= z1; z++)
      for (let y = Math.max(0, y0); y <= Math.min(SY - 1, y1); y++)
        for (let x = x0; x <= x1; x++) this.data[index(x, y, z)] = m;
  }

  /** Four walls, no floor or roof. */
  walls(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, m: number, thick = 1): void {
    const t = thick - 1;
    this.box(x0, y0, z0, x1, y1, z0 + t, m);
    this.box(x0, y0, z1 - t, x1, y1, z1, m);
    this.box(x0, y0, z0, x0 + t, y1, z1, m);
    this.box(x1 - t, y0, z0, x1, y1, z1, m);
  }

  cylinder(cx: number, cz: number, radius: number, y0: number, y1: number, m: number, inner = -1): void {
    const r = Math.ceil(radius);
    for (let z = -r; z <= r; z++)
      for (let x = -r; x <= r; x++) {
        const d = Math.hypot(x, z);
        if (d > radius + 0.3 || d <= inner + 0.3) continue;
        for (let y = y0; y <= y1; y++) this.set(cx + x, y, cz + z, m);
      }
  }

  cone(cx: number, cz: number, radius: number, y0: number, height: number, m: number): void {
    for (let y = 0; y < height; y++) this.cylinder(cx, cz, radius * (1 - y / height), y0 + y, y0 + y, m);
  }

  sphere(cx: number, cy: number, cz: number, radius: number, m: number, ragged = 0, onlyAir = false): void {
    const r = Math.ceil(radius);
    for (let z = -r; z <= r; z++)
      for (let y = -r; y <= r; y++)
        for (let x = -r; x <= r; x++) {
          if (Math.hypot(x, y, z) > radius + 0.3 - (ragged > 0 ? this.random() * ragged : 0)) continue;
          if (!onlyAir || this.get(cx + x, cy + y, cz + z) === 0) this.set(cx + x, cy + y, cz + z, m);
        }
  }

  dome(cx: number, cy: number, cz: number, radius: number, m: number, inner: number): void {
    const r = Math.ceil(radius);
    for (let z = -r; z <= r; z++)
      for (let y = 0; y <= r; y++)
        for (let x = -r; x <= r; x++) {
          const d = Math.hypot(x, y, z);
          if (d <= radius + 0.3 && d > inner + 0.3) this.set(cx + x, cy + y, cz + z, m);
        }
  }

  /** Cuts a round-headed opening through a wall. `axis` is the direction one walks through it. */
  archway(axis: 'x' | 'z', center: number, y0: number, from: number, to: number, halfWidth: number, rise: number): void {
    for (let a = -halfWidth; a <= halfWidth; a++) {
      const top = y0 + rise + Math.floor(Math.sqrt(Math.max(0, (halfWidth + 0.5) ** 2 - a * a)));
      if (axis === 'z') this.box(center + a, y0, from, center + a, top, to, M.AIR);
      else this.box(from, y0, center + a, to, top, center + a, M.AIR);
    }
  }

  /** Draws text from (x, y, z), its top left, advancing along (dx, dz). */
  text(s: string, x: number, y: number, z: number, dx: number, dz: number, m: number): void {
    [...s].forEach((letter, k) => this.letter(letter, x + dx * k * 4, y, z + dz * k * 4, dx, dz, m));
  }

  letter(letter: string, x: number, y: number, z: number, dx: number, dz: number, m: number): void {
    const bits = FONT[letter];
    if (bits === undefined) return;
    for (let k = 0; k < 15; k++) if (bits[k] === '1') this.set(x + dx * (k % 3), y - Math.floor(k / 3), z + dz * (k % 3), m);
  }

  /** A fuel drum on the ground at y. */
  barrel(x: number, y: number, z: number): void {
    this.box(x - 1, y, z, x + 1, y + 3, z, M.BARREL);
    this.box(x, y, z - 1, x, y + 3, z + 1, M.BARREL);
  }

  crate(x: number, y: number, z: number, size: number): void {
    this.box(x, y, z, x + size - 1, y + size - 1, z + size - 1, M.WOOD);
  }

  /** Floods hollows of the noise field in the top layer `y` with water. */
  puddles(y: number, scale: number, level: number, x0: number, z0: number, x1: number, z1: number, over: number): void {
    for (let z = z0; z <= z1; z++)
      for (let x = x0; x <= x1; x++)
        if (this.get(x, y, z) === over && this.get(x, y + 1, z) === 0 && noise3(x * scale, 7, z * scale) < level)
          this.set(x, y, z, M.WATER);
  }
}
