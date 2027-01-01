import { describe, expect, it } from 'vitest';
import {
  BX, BY, LX, LY, SX, SY, SZ, VOLUME, VoxelGrid, brickOf, inBounds, index, lightCellOf, xOf, yOf, zOf,
} from '../core/grid';
import { M } from '../core/materials';
import { seeded } from '../core/random';

describe('indexing', () => {
  it('matches the x, y, z layout of the 3D texture and inverts exactly', () => {
    for (const [x, y, z] of [[0, 0, 0], [127, 63, 127], [1, 0, 0], [0, 1, 0], [0, 0, 1], [77, 41, 103]] as const) {
      const i = index(x, y, z);
      expect(i).toBe(x + SX * (y + SY * z));
      expect([xOf(i), yOf(i), zOf(i)]).toEqual([x, y, z]);
      expect(brickOf(i)).toBe((x >> 3) + BX * ((y >> 3) + BY * (z >> 3)));
      expect(lightCellOf(i)).toBe((x >> 2) + LX * ((y >> 2) + LY * (z >> 2)));
    }
    expect(index(SX - 1, SY - 1, SZ - 1)).toBe(VOLUME - 1);
  });

  it('rejects every side of the volume', () => {
    const grid = new VoxelGrid();
    for (const [x, y, z] of [[-1, 0, 0], [128, 0, 0], [0, -1, 0], [0, 64, 0], [0, 0, -1], [0, 0, 128]] as const) {
      expect(inBounds(x, y, z)).toBe(false);
      expect(grid.set(x, y, z, M.BRICK)).toBe(false);
      expect(grid.get(x, y, z)).toBe(0);
    }
    expect(grid.filled).toBe(0);
  });
});

describe('derived maps', () => {
  it('clears a brick only when its last voxel goes', () => {
    const grid = new VoxelGrid();
    const a = index(8, 8, 8), b = index(15, 15, 15);
    grid.setIndex(a, M.BRICK);
    grid.setIndex(b, M.BRICK);
    grid.setIndex(b, M.STEEL);
    grid.setIndex(a, 0);
    expect(grid.bricks[brickOf(a)]).toBe(1);
    grid.setIndex(b, 0);
    expect(grid.bricks[brickOf(a)]).toBe(0);
  });

  it('stays identical to a full rebuild after random edits', () => {
    const random = seeded(5);
    const grid = new VoxelGrid();
    const materials = [0, 0, M.CONCRETE, M.GLASS, M.NEON_CYAN, M.WATER, M.MOLTEN, M.LAMP];
    for (let k = 0; k < 60_000; k++) {
      // A small region, so that bricks fill up and empty again.
      const i = index(Math.floor(random() * 24), Math.floor(random() * 16), Math.floor(random() * 24));
      grid.setIndex(i, materials[Math.floor(random() * materials.length)]!);
    }
    const fresh = new VoxelGrid();
    fresh.load(grid.data);
    expect(grid.filled).toBe(fresh.filled);
    expect(grid.bricks).toEqual(fresh.bricks);
    expect(grid.cellSolid).toEqual(fresh.cellSolid);
    expect(grid.cellEmit).toEqual(fresh.cellEmit);
  });

  it('reports only the changed slices, as runs', () => {
    const grid = new VoxelGrid();
    expect(grid.takeDirtySlices()).toEqual([{ z: 0, count: SZ }]);
    expect(grid.takeDirtySlices()).toEqual([]);
    for (const z of [4, 5, 6, 90]) grid.set(3, 3, z, M.WOOD);
    grid.set(3, 3, 50, 0);
    expect(grid.takeDirtySlices()).toEqual([{ z: 4, count: 3 }, { z: 90, count: 1 }]);
  });
});
