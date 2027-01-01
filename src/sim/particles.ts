import { CLEAR_MASK, M, MATERIALS } from '../core/materials';
import { raycast } from '../core/raycast';
import type { Random } from '../core/random';
import { groundHeight, type VoxelGrid } from '../core/grid';

/** Bouncing chunks of destroyed voxels. */
export const MAX_DEBRIS = 512;
/** Smoke, dust and sparks. */
export const MAX_PUFFS = 320;
const TOTAL = MAX_DEBRIS + MAX_PUFFS;

const GRAVITY = 46;

export interface PuffOptions {
  size: number;
  life: number;
  color: readonly [number, number, number];
  glow?: number;
  /** Upward acceleration. */
  lift?: number;
  velocity?: readonly [number, number, number];
}

/**
 * Two ring buffers in one set of arrays: debris first, puffs after it. When a ring is full the oldest entry goes.
 */
export class Particles {
  readonly capacity = TOTAL;
  readonly x = new Float32Array(TOTAL);
  readonly y = new Float32Array(TOTAL);
  readonly z = new Float32Array(TOTAL);
  readonly vx = new Float32Array(TOTAL);
  readonly vy = new Float32Array(TOTAL);
  readonly vz = new Float32Array(TOTAL);
  readonly size = new Float32Array(TOTAL);
  readonly life = new Float32Array(TOTAL);
  readonly fullLife = new Float32Array(TOTAL);
  readonly color = new Float32Array(TOTAL * 3);
  readonly glow = new Float32Array(TOTAL);
  readonly lift = new Float32Array(TOTAL);
  /** Unit rotation axis and angle. */
  readonly axis = new Float32Array(TOTAL * 3);
  readonly angle = new Float32Array(TOTAL);
  readonly spin = new Float32Array(TOTAL);
  /** Whether the sun reaches the particle, refreshed every few frames. */
  readonly sunlit = new Float32Array(TOTAL);

  private nextDebris = 0;
  private nextPuff = 0;
  private frame = 0;
  private readonly random: Random;

  constructor(random: Random) {
    this.random = random;
  }

  get liveDebris(): number {
    let n = 0;
    for (let i = 0; i < MAX_DEBRIS; i++) if (this.life[i]! > 0) n++;
    return n;
  }

  clear(): void {
    this.life.fill(0);
  }

  debris(x: number, y: number, z: number, vx: number, vy: number, vz: number, material: number, heat: number): void {
    const i = this.nextDebris;
    this.nextDebris = (i + 1) % MAX_DEBRIS;
    const r = this.random;
    this.start(i, x, y, z, vx, vy, vz, 0.35 + r() * 0.6, 2.5 + r() * 3.5);
    const m = MATERIALS[material]!;
    const shade = 0.75 + r() * 0.4;
    for (let c = 0; c < 3; c++) this.color[i * 3 + c] = m.color[c]! * shade;
    this.glow[i] = Math.max(heat, m.emission);
    this.lift[i] = -GRAVITY;
  }

  puff(x: number, y: number, z: number, o: PuffOptions): void {
    const i = MAX_DEBRIS + this.nextPuff;
    this.nextPuff = (this.nextPuff + 1) % MAX_PUFFS;
    const v = o.velocity ?? [0, 0, 0];
    this.start(i, x, y, z, v[0], v[1], v[2], o.size, o.life);
    for (let c = 0; c < 3; c++) this.color[i * 3 + c] = o.color[c]!;
    this.glow[i] = o.glow ?? 0;
    this.lift[i] = o.lift ?? 0;
  }

  step(grid: VoxelGrid, dt: number, sun: readonly [number, number, number]): void {
    this.frame++;
    for (let i = 0; i < TOTAL; i++) {
      if (this.life[i]! <= 0) continue;
      this.life[i]! -= dt;
      this.angle[i]! += this.spin[i]! * dt;
      this.vy[i]! += this.lift[i]! * dt;
      if (i < MAX_DEBRIS) {
        this.glow[i]! *= Math.exp(-1.3 * dt);
        this.bounce(grid, i, dt);
      } else {
        const drag = Math.exp(-2.2 * dt);
        this.vx[i]! *= drag;
        this.vy[i]! *= drag;
        this.vz[i]! *= drag;
        this.glow[i]! *= Math.exp(-5 * dt);
        this.x[i]! += this.vx[i]! * dt;
        this.y[i]! += this.vy[i]! * dt;
        this.z[i]! += this.vz[i]! * dt;
      }
      if (((i + this.frame) & 7) === 0) this.updateSunlit(grid, i, sun);
    }
  }

  private start(
    i: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, life: number,
  ): void {
    const r = this.random;
    this.x[i] = x; this.y[i] = y; this.z[i] = z;
    this.vx[i] = vx; this.vy[i] = vy; this.vz[i] = vz;
    this.size[i] = size;
    this.life[i] = life;
    this.fullLife[i] = life;
    const ax = r() - 0.5, ay = r() - 0.5, az = r() - 0.5;
    const len = Math.hypot(ax, ay, az) || 1;
    this.axis[i * 3] = ax / len;
    this.axis[i * 3 + 1] = ay / len;
    this.axis[i * 3 + 2] = az / len;
    this.angle[i] = r() * 6.28;
    this.spin[i] = (r() - 0.5) * 16;
    this.sunlit[i] = 1;
  }

  private updateSunlit(grid: VoxelGrid, i: number, sun: readonly [number, number, number]): void {
    const hit = raycast(grid, this.x[i]!, this.y[i]!, this.z[i]!, sun[0], sun[1], sun[2], 200, CLEAR_MASK);
    this.sunlit[i] = hit === null ? 1 : 0;
  }

  private bounce(grid: VoxelGrid, i: number, dt: number): void {
    const solid = (x: number, y: number, z: number): boolean => {
      if (y < groundHeight(x, z)) return true;
      const m = grid.get(Math.floor(x), Math.floor(y), Math.floor(z));
      return m !== 0 && m !== M.WATER;
    };
    let x = this.x[i]!, y = this.y[i]!, z = this.z[i]!;
    // Buried by a falling structure or a brush stroke: stay put, rather than tunnelling.
    if (solid(x, y, z)) {
      this.vx[i] = this.vy[i] = this.vz[i] = 0;
      return;
    }
    const nx = x + this.vx[i]! * dt;
    if (solid(nx, y, z)) this.vx[i]! *= -0.45;
    else x = nx;
    const nz = z + this.vz[i]! * dt;
    if (solid(x, y, nz)) this.vz[i]! *= -0.45;
    else z = nz;
    const ny = y + this.vy[i]! * dt;
    if (solid(x, ny, z)) {
      const grounded = this.vy[i]! < 0;
      this.vy[i]! *= -0.42;
      if (grounded) {
        this.vx[i]! *= 0.72;
        this.vz[i]! *= 0.72;
        this.spin[i]! *= 0.6;
      }
    } else {
      y = ny;
    }
    this.x[i] = x; this.y[i] = y; this.z[i] = z;
  }
}
