import { describe, expect, it } from 'vitest';
import { VOLUME, VoxelGrid, xOf, yOf, zOf } from '../core/grid';
import { CLEAR_MASK, M } from '../core/materials';
import { raycast, type Vec3 } from '../core/raycast';
import { seeded } from '../core/random';

const gridWith = (...voxels: [number, number, number, number][]): VoxelGrid => {
  const grid = new VoxelGrid();
  for (const v of voxels) grid.set(...v);
  return grid;
};
const cast = (g: VoxelGrid, o: Vec3, d: Vec3, max?: number, skip?: number) => raycast(g, ...o, ...d, max, skip);

describe('raycast', () => {
  it.each([
    [[20.5, 30.5, 40.5], [1, 0, 0], [-1, 0, 0]],
    [[80.5, 30.5, 40.5], [-1, 0, 0], [1, 0, 0]],
    [[50.5, 10.5, 40.5], [0, 1, 0], [0, -1, 0]],
    [[50.5, 60.5, 40.5], [0, -1, 0], [0, 1, 0]],
    [[50.5, 30.5, 10.5], [0, 0, 1], [0, 0, -1]],
    [[50.5, 30.5, 90.5], [0, 0, -1], [0, 0, 1]],
  ] as [Vec3, Vec3, Vec3][])('hits the facing side from %j along %j', (o, d, n) => {
    const hit = cast(gridWith([50, 30, 40, M.GOLD]), o, d)!;
    expect([hit.x, hit.y, hit.z, hit.material]).toEqual([50, 30, 40, M.GOLD]);
    expect([hit.nx + 0, hit.ny + 0, hit.nz + 0]).toEqual(n);
    const centre = [50.5, 30.5, 40.5];
    expect(hit.t).toBeCloseTo(Math.hypot(...o.map((v, k) => v - centre[k]!)) - 0.5, 10);
  });

  it('enters the volume from outside with the normal of the side it came through', () => {
    const hit = cast(gridWith([0, 5, 5, M.BRICK]), [-10, 5.5, 5.5], [1, 0, 0])!;
    expect([hit.x, hit.nx, hit.t]).toEqual([0, -1, 10]);
  });

  it('reports t = 0 and no normal when it starts inside a voxel', () => {
    const hit = cast(gridWith([5, 5, 5, M.BRICK]), [5.5, 5.5, 5.5], [0, 1, 0])!;
    expect([hit.t, hit.nx, hit.ny, hit.nz]).toEqual([0, 0, 0, 0]);
  });

  it('misses past the range, beside the volume and into empty space', () => {
    const grid = gridWith([50, 30, 40, M.BRICK]);
    expect(cast(grid, [20.5, 30.5, 40.5], [1, 0, 0], 29)).toBeNull();
    expect(cast(grid, [20.5, 30.5, 40.5], [1, 0, 0], 29.6)).not.toBeNull();
    expect(cast(grid, [20.5, 70, 40.5], [1, 0, 0])).toBeNull();
    expect(cast(grid, [20.5, 31.5, 40.5], [1, 0, 0])).toBeNull();
  });

  it('passes through skipped materials', () => {
    const grid = gridWith([40, 5, 5, M.GLASS], [41, 5, 5, M.WATER], [42, 5, 5, M.STEEL]);
    expect(cast(grid, [30, 5.5, 5.5], [1, 0, 0])!.x).toBe(40);
    expect(cast(grid, [30, 5.5, 5.5], [1, 0, 0], Infinity, CLEAR_MASK)!.x).toBe(42);
  });

  it('agrees with testing every voxel as a box', () => {
    const random = seeded(9);
    const grid = new VoxelGrid();
    for (let k = 0; k < 900; k++) {
      grid.set(40 + Math.floor(random() * 48), Math.floor(random() * 64), 40 + Math.floor(random() * 48), M.BRICK);
    }
    const cells: number[] = [];
    for (let i = 0; i < VOLUME; i++) if (grid.data[i] !== 0) cells.push(i);

    let hits = 0;
    for (let k = 0; k < 400; k++) {
      const o: Vec3 = [random() * 160 - 16, random() * 90 - 10, random() * 160 - 16];
      const d: Vec3 = [40 + random() * 48 - o[0], random() * 64 - o[1], 40 + random() * 48 - o[2]];
      let best = Infinity, at = -1;
      for (const i of cells) {
        const lo = [xOf(i), yOf(i), zOf(i)];
        let near = 0, far = Infinity;
        for (let a = 0; a < 3; a++) {
          const t0 = (lo[a]! - o[a]!) / d[a]!, t1 = (lo[a]! + 1 - o[a]!) / d[a]!;
          near = Math.max(near, Math.min(t0, t1));
          far = Math.min(far, Math.max(t0, t1));
        }
        if (near < far && near < best) { best = near; at = i; }
      }
      const hit = cast(grid, o, d);
      if (at < 0) { expect(hit).toBeNull(); continue; }
      hits++;
      expect([hit!.x, hit!.y, hit!.z]).toEqual([xOf(at), yOf(at), zOf(at)]);
      expect(hit!.t).toBeCloseTo(best, 8);
    }
    expect(hits).toBeGreaterThan(100);
  });
});
