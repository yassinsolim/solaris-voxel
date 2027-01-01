import { M } from '../core/materials';
import { noise3 } from '../core/random';
import type { Anchor } from '../sim/structure';
import { Builder } from './builder';

const TOP = 30;

/**
 * Islands over a lagoon. Each hangs on a buried crystal heart: those boxes are the anchors, and an island whose heart
 * is destroyed comes down.
 */
export function skySanctuary(): { data: Uint8Array; anchors: Anchor[] } {
  const b = new Builder(404);
  const anchors: Anchor[] = [];

  b.box(0, 0, 0, 127, 1, 127, M.WATER);
  lagoonRuins(b);

  const island = (cx: number, top: number, cz: number, radius: number, depth: number, glow: number): void => {
    for (let z = -radius; z <= radius; z++)
      for (let x = -radius; x <= radius; x++) {
        const d = Math.hypot(x, z) / (radius * (0.82 + 0.3 * noise3((cx + x) * 0.13, 3, (cz + z) * 0.13)));
        if (d > 1) continue;
        const down = Math.max(2, depth * (1 - d ** 1.6) * (0.65 + 0.6 * noise3((cx + x) * 0.24, 9, (cz + z) * 0.24)));
        b.box(cx + x, Math.round(top - down), cz + z, cx + x, top - 1, cz + z, M.ROCK);
        b.set(cx + x, top, cz + z, M.FOLIAGE);
      }
    // The heart, with veins that show through the underside.
    const h = Math.max(2, Math.round(depth * 0.22));
    const hy = Math.round(top - depth * 0.45);
    b.sphere(cx, hy, cz, h, glow);
    b.box(cx, Math.round(top - depth * 1.05), cz, cx, hy, cz, glow);
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const)
      b.box(cx + dx, Math.round(top - depth * 0.95), cz + dz, cx + dx, hy, cz + dz, glow);
    anchors.push({ min: [cx - h, hy - h, cz - h], max: [cx + h, hy + h, cz + h] });
  };

  island(64, TOP, 66, 41, 21, M.NEON_CYAN);
  island(18, 38, 24, 14, 12, M.NEON_MAGENTA);
  island(108, 42, 22, 13, 12, M.NEON_AMBER);
  island(114, 24, 110, 11, 9, M.NEON_MAGENTA);

  temple(b, 64, 64);

  // Shrines on the small islands.
  shrine(b, 18, 39, 24, M.NEON_MAGENTA);
  shrine(b, 108, 43, 22, M.NEON_AMBER);
  blossomTree(b, 114, 25, 110, 7);

  ropeBridge(b, [28, 38, 30], [42, 31, 42]);
  ropeBridge(b, [99, 42, 29], [85, 31, 42]);

  for (const [x, z] of [[38, 82], [90, 84], [36, 56], [94, 58], [50, 97]] as const) blossomTree(b, x, TOP + 1, z, 6);

  // Spring, stream and two falls into the lagoon.
  for (const dir of [-1, 1] as const) {
    let x = 64 + dir * 20;
    for (let k = 0; k < 40; k++) {
      const z = 78 + Math.round(3 * Math.sin(k * 0.3));
      if (b.get(x, TOP, z) === 0) {
        b.box(x, 2, z - 1, x, TOP, z + 1, M.WATER);
        b.box(x - dir, TOP, z - 1, x - dir, TOP, z + 1, M.WATER);
        break;
      }
      b.box(x, TOP, z - 1, x, TOP, z + 1, M.WATER);
      x += dir;
    }
  }
  return { data: b.data, anchors };
}

function temple(b: Builder, cx: number, cz: number): void {
  const y = TOP + 1;
  // Stepped base.
  for (let k = 0; k < 3; k++) b.cylinder(cx, cz, 22 - k * 2, y + k - 1, y + k, M.MARBLE);
  b.cylinder(cx, cz, 15, y + 2, y + 2, M.GOLD, 13.6);
  const floor = y + 3;
  // Ring of columns under an entablature.
  for (let k = 0; k < 12; k++) {
    const a = ((k + 0.5) / 12) * Math.PI * 2;
    const x = Math.round(cx + Math.cos(a) * 15), z = Math.round(cz + Math.sin(a) * 15);
    b.box(x - 1, floor, z - 1, x + 1, floor, z + 1, M.MARBLE);
    b.cylinder(x, z, 1, floor, floor + 12, M.MARBLE);
    b.box(x - 1, floor + 12, z - 1, x + 1, floor + 13, z + 1, M.GOLD);
  }
  b.cylinder(cx, cz, 17, floor + 14, floor + 15, M.MARBLE, 11.5);
  b.cylinder(cx, cz, 17, floor + 16, floor + 16, M.GOLD, 15.5);
  // Ribs of an open dome, leaving the crystal in the sky's light.
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2;
    for (let s = 0; s <= 40; s++) {
      const e = (s / 40) * Math.PI * 0.44;
      const r = 14 * Math.cos(e), h = 12 * Math.sin(e);
      const x = Math.round(cx + Math.cos(a) * r), z = Math.round(cz + Math.sin(a) * r);
      b.box(x, floor + 15 + Math.floor(h), z, x + 1, Math.min(63, floor + 16 + Math.floor(h)), z + 1, M.MARBLE);
    }
  }
  b.cylinder(cx, cz, 4, Math.min(62, floor + 26), Math.min(63, floor + 28), M.GOLD, 2.5);

  // Obelisk of crystal in a reflecting pool.
  b.cylinder(cx, cz, 9, floor - 1, floor - 1, M.WATER);
  b.cylinder(cx, cz, 9, floor - 2, floor - 2, M.CHROME);
  b.cylinder(cx, cz, 3, floor - 2, floor, M.GOLD);
  for (let h = 0; h < 19; h++) {
    const half = h < 4 ? 2 : h < 14 ? 1.6 : Math.max(0, 1.6 - (h - 13) * 0.35);
    b.cylinder(cx, cz, half, floor + 1 + h, floor + 1 + h, h % 6 === 5 ? M.NEON_MAGENTA : M.NEON_CYAN);
  }

  // Processional arches to the four sides.
  for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const)
    for (const r of [27, 33]) arch(b, cx + dx * r, y - 1, cz + dz * r, dx === 0);
}

function arch(b: Builder, x: number, y: number, z: number, alongX: boolean): void {
  const half = 5, rise = 7;
  for (let a = -half; a <= half; a++) {
    const inner = Math.abs(a) >= half - 1 ? y : y + rise + Math.floor(Math.sqrt(Math.max(0, 12 - a * a)));
    for (let t = 0; t <= 1; t++) {
      if (alongX) b.box(x + a, inner, z + t, x + a, y + rise + 5, z + t, M.MARBLE);
      else b.box(x + t, inner, z + a, x + t, y + rise + 5, z + a, M.MARBLE);
    }
  }
  if (alongX) b.box(x - half - 1, y + rise + 6, z, x + half + 1, y + rise + 6, z + 1, M.GOLD);
  else b.box(x, y + rise + 6, z - half - 1, x + 1, y + rise + 6, z + half + 1, M.GOLD);
}

function shrine(b: Builder, x: number, y: number, z: number, glow: number): void {
  b.cylinder(x, z, 6, y, y, M.MARBLE);
  for (const dx of [-4, 4]) for (const dz of [-4, 4]) b.box(x + dx, y, z + dz, x + dx, y + 8, z + dz, M.MARBLE);
  b.box(x - 5, y + 9, z - 5, x + 5, y + 9, z + 5, M.GOLD);
  b.box(x - 3, y + 10, z - 3, x + 3, y + 10, z + 3, M.MARBLE);
  b.box(x, y + 1, z, x, y + 5, z, glow);
  b.box(x - 1, y + 2, z, x + 1, y + 4, z, glow);
  b.box(x, y + 2, z - 1, x, y + 4, z + 1, glow);
}

function blossomTree(b: Builder, x: number, y: number, z: number, height: number): void {
  b.box(x, y - 1, z, x + 1, y + height, z + 1, M.WOOD);
  b.sphere(x, y + height + 2, z, 4, M.BLOSSOM, 0.9);
  b.sphere(x + 3, y + height, z + 2, 3, M.BLOSSOM, 0.9);
  b.sphere(x - 3, y + height + 1, z - 1, 3, M.BLOSSOM, 0.9);
}

function ropeBridge(b: Builder, from: readonly [number, number, number], to: readonly [number, number, number]): void {
  const steps = Math.ceil(Math.hypot(to[0] - from[0], to[2] - from[2]) * 2);
  for (let k = 0; k <= steps; k++) {
    const t = k / steps;
    const x = Math.round(from[0] + (to[0] - from[0]) * t);
    const z = Math.round(from[2] + (to[2] - from[2]) * t);
    const y = Math.round(from[1] + (to[1] - from[1]) * t - 3 * Math.sin(t * Math.PI));
    b.box(x - 1, y - 1, z - 1, x + 1, y, z + 1, M.WOOD);
  }
}

/** Broken arches standing in the shallows. */
function lagoonRuins(b: Builder): void {
  for (const [x, z, alongX] of [[18, 92, true], [34, 112, false], [96, 96, true], [20, 62, false]] as const) {
    b.box(x - 6, 0, z - 6, x + 6, 1, z + 6, M.ROCK);
    arch(b, x, 2, z, alongX);
    b.box(x - 1, 13, z - 1, x + 2, 16, z + 2, M.AIR);
    b.box(x + 3, 2, z + 4, x + 5, 3, z + 6, M.MARBLE);
  }
}
