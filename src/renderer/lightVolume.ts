import { LX, LY, LZ, emitToFloat, type VoxelGrid } from '../core/grid';

const CELLS = LX * LY * LZ;
/** Cells an emitter reaches, 4 voxels each. */
const REACH = 7;
/** One layer of wall across a 4-voxel cell fills a quarter of it and should stop most light. */
const OPACITY = 3.4 / 64;

interface Offset {
  dx: number; dy: number; dz: number;
  falloff: number;
  /** Flat x, y, z steps of the cells crossed on the way, both ends excluded. */
  path: Int8Array;
}

/** Precomputed cells within reach of an emitter, with the line of cells between. */
const OFFSETS: readonly Offset[] = (() => {
  const list: Offset[] = [];
  for (let dz = -REACH; dz <= REACH; dz++)
    for (let dy = -REACH; dy <= REACH; dy++)
      for (let dx = -REACH; dx <= REACH; dx++) {
        const d = Math.hypot(dx, dy, dz);
        if (d > REACH) continue;
        const steps = Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz));
        const path: number[] = [];
        for (let s = 1; s < steps; s++) {
          path.push(Math.round((dx * s) / steps), Math.round((dy * s) / steps), Math.round((dz * s) / steps));
        }
        const edge = 1 - (d / (REACH + 0.5)) ** 2;
        list.push({ dx, dy, dz, falloff: (edge * edge) / (1 + d * d * 1.3), path: Int8Array.from(path) });
      }
  return list;
})();

/** Upward directions the sky visibility averages over. */
const SKYWARD = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]] as const;

/**
 * Coarse volume of light from emissive voxels (RGB) and how much open sky each cell sees (A). Recomputed a few emitters
 * per frame after a change, and published in one piece when complete.
 */
export class LightVolume {
  /** RGBA per cell, the contents of the light texture. */
  readonly output = new Float32Array(CELLS * 4);
  /** Set when `output` has changed; the renderer clears it after uploading. */
  ready = false;

  private readonly work = new Float32Array(CELLS * 4);
  private readonly clear = new Float32Array(CELLS);
  private emitters: number[] = [];
  private next = -1;

  /** Advances the computation for up to `budgetMs`. */
  update(grid: VoxelGrid, budgetMs: number): void {
    if (this.next < 0) {
      if (!grid.lightDirty) return;
      grid.lightDirty = false;
      this.begin(grid);
    }
    const end = performance.now() + budgetMs;
    while (this.next < this.emitters.length) {
      this.spread(grid, this.emitters[this.next++]!);
      if ((this.next & 3) === 0 && performance.now() >= end) return;
    }
    this.next = -1;
    this.output.set(this.work);
    this.ready = true;
  }

  private begin(grid: VoxelGrid): void {
    this.emitters = [];
    this.next = 0;
    for (let c = 0; c < CELLS; c++) {
      this.clear[c] = Math.max(0, 1 - grid.cellSolid[c]! * OPACITY);
      if (grid.cellEmit[c * 3]! + grid.cellEmit[c * 3 + 1]! + grid.cellEmit[c * 3 + 2]! > 0) this.emitters.push(c);
    }
    this.work.fill(0);
    this.skyVisibility();
  }

  private skyVisibility(): void {
    const { work, clear } = this;
    for (const [dx, dz] of SKYWARD) {
      const through = new Float32Array(CELLS);
      for (let y = LY - 1; y >= 0; y--)
        for (let z = 0; z < LZ; z++)
          for (let x = 0; x < LX; x++) {
            const c = x + LX * (y + LY * z);
            const ux = x + dx, uz = z + dz;
            const open = y === LY - 1 || ux < 0 || uz < 0 || ux >= LX || uz >= LZ;
            const up = ux + LX * (y + 1 + LY * uz);
            through[c] = open ? 1 : through[up]! * clear[up]!;
            work[c * 4 + 3]! += through[c]! / SKYWARD.length;
          }
    }
  }

  private spread(grid: VoxelGrid, cell: number): void {
    const { work, clear } = this;
    const x = cell % LX, y = ((cell / LX) | 0) % LY, z = (cell / (LX * LY)) | 0;
    const r = emitToFloat(grid.cellEmit[cell * 3]!);
    const g = emitToFloat(grid.cellEmit[cell * 3 + 1]!);
    const b = emitToFloat(grid.cellEmit[cell * 3 + 2]!);
    for (const o of OFFSETS) {
      const tx = x + o.dx, ty = y + o.dy, tz = z + o.dz;
      if (tx < 0 || ty < 0 || tz < 0 || tx >= LX || ty >= LY || tz >= LZ) continue;
      let light = o.falloff;
      for (let k = 0; k < o.path.length && light > 0.001; k += 3) {
        light *= clear[x + o.path[k]! + LX * (y + o.path[k + 1]! + LY * (z + o.path[k + 2]!))]!;
      }
      if (light <= 0.001) continue;
      const t = (tx + LX * (ty + LY * tz)) * 4;
      work[t]! += r * light;
      work[t + 1]! += g * light;
      work[t + 2]! += b * light;
    }
  }
}
