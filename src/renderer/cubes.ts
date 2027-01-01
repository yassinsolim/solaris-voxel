import type { Vec3 } from '../core/raycast';
import type { Sim } from '../sim/sim';
import { MAX_DEBRIS } from '../sim/particles';

/** Floats per instance: position 3, scale 3, quaternion 4, colour and emission 4, sunlit 1. */
export const CUBE_STRIDE = 15;
const MAX_CUBES = 1024;

type Quat = readonly [number, number, number, number];
const UPRIGHT: Quat = [0, 0, 0, 1];

/** Instance data for everything drawn as a cube on top of the traced picture. */
export class CubeBatch {
  readonly data = new Float32Array(MAX_CUBES * CUBE_STRIDE);
  count = 0;

  add(
    x: number, y: number, z: number, sx: number, sy: number, sz: number, q: Quat,
    r: number, g: number, b: number, emission: number, sunlit: number,
  ): void {
    if (this.count >= MAX_CUBES) return;
    const d = this.data, o = this.count++ * CUBE_STRIDE;
    d[o] = x; d[o + 1] = y; d[o + 2] = z;
    d[o + 3] = sx; d[o + 4] = sy; d[o + 5] = sz;
    d[o + 6] = q[0]; d[o + 7] = q[1]; d[o + 8] = q[2]; d[o + 9] = q[3];
    d[o + 10] = r; d[o + 11] = g; d[o + 12] = b; d[o + 13] = emission;
    d[o + 14] = sunlit;
  }

  fill(sim: Sim, time: number): void {
    this.count = 0;
    for (const r of sim.rockets) {
      const q = facing([r.dx, r.dy, r.dz]);
      this.add(r.x, r.y, r.z, 0.5, 0.5, 2, q, 0.7, 0.68, 0.62, 0.25, 1);
      this.add(r.x + r.dx * 1.1, r.y + r.dy * 1.1, r.z + r.dz * 1.1, 0.36, 0.36, 0.5, q, 0.8, 0.08, 0.03, 0.6, 1);
      this.add(r.x - r.dx * 1.4, r.y - r.dy * 1.4, r.z - r.dz * 1.4, 0.42, 0.42, 1.1, q, 1, 0.45, 0.1, 12, 1);
    }
    for (const c of sim.charges) {
      const q = facing([c.nx, c.ny, c.nz]);
      const on = Math.sin(time * 9 + c.age) > 0.2;
      const at = (d: number): Vec3 => [c.x + c.nx * d, c.y + c.ny * d, c.z + c.nz * d];
      const body = at(0.3), lamp = at(0.72);
      this.add(...body, 1.5, 1.1, 0.6, q, 0.34, 0.3, 0.2, 0.05, 1);
      this.add(...lamp, 0.34, 0.34, 0.26, q, 1, 0.05, 0.02, on ? 16 : 0.3, 1);
    }
    if (sim.beam !== null) {
      const { from, to } = sim.beam;
      const d: Vec3 = [to[0] - from[0], to[1] - from[1], to[2] - from[2]];
      const length = Math.hypot(...d);
      const q = facing([d[0] / length, d[1] / length, d[2] / length]);
      const width = 0.13 + 0.04 * Math.sin(time * 70);
      this.add((from[0] + to[0]) / 2, (from[1] + to[1]) / 2, (from[2] + to[2]) / 2, width, width, length, q, 0.3, 0.9, 1, 16, 0);
      this.add(...to, 0.9, 0.9, 0.9, q, 1, 0.75, 0.4, 14, 0);
    }

    const p = sim.particles;
    for (let i = 0; i < p.capacity; i++) {
      const life = p.life[i]!;
      if (life <= 0) continue;
      const age = life / p.fullLife[i]!;
      // Debris shrinks away at the very end; puffs swell, then thin out.
      const size = p.size[i]! * (i < MAX_DEBRIS ? Math.min(1, life * 2.5) : Math.min(1, (1 - age) * 7 + 0.35) * Math.sqrt(age));
      const half = p.angle[i]! / 2, s = Math.sin(half);
      const q: Quat = [p.axis[i * 3]! * s, p.axis[i * 3 + 1]! * s, p.axis[i * 3 + 2]! * s, Math.cos(half)];
      this.add(p.x[i]!, p.y[i]!, p.z[i]!, size, size, size, q,
        p.color[i * 3]!, p.color[i * 3 + 1]!, p.color[i * 3 + 2]!, p.glow[i]!, p.sunlit[i]!);
    }
  }
}

/** Shortest rotation taking +z onto `d`. */
export function facing(d: Vec3): Quat {
  const w = 1 + d[2];
  if (w < 1e-4) return [1, 0, 0, 0];
  const l = Math.hypot(d[0], d[1], w);
  return l === 0 ? UPRIGHT : [-d[1] / l, d[0] / l, 0, w / l];
}
