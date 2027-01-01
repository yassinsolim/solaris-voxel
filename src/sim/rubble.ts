import { M } from '../core/materials';
import { SLICE, SX, SZ, UP, xOf, yOf, zOf, type VoxelGrid } from '../core/grid';
import type { Random } from '../core/random';

/** Owner mark of a loose voxel, above every body id. */
export const LOOSE = 255;
/** Voxels moved per step. A bigger heap takes turns instead of more time. */
export const RUBBLE_BUDGET = 2500;

/** Single voxels that trickle down, one cell a step, and slide off each other into heaps. */
export class Rubble {
  private cells: number[] = [];
  private readonly owner: Uint8Array;

  constructor(owner: Uint8Array) {
    this.owner = owner;
  }

  get count(): number {
    return this.cells.length;
  }

  clear(): void {
    this.cells = [];
  }

  /** Sets a voxel of the grid loose. */
  add(i: number): void {
    this.owner[i] = LOOSE;
    this.cells.push(i);
  }

  step(grid: VoxelGrid, random: Random, onRest: (i: number) => void): void {
    const { cells, owner } = this;
    const { data } = grid;
    const open = (i: number): boolean => owner[i] === 0 && (data[i] === 0 || data[i] === M.WATER);
    const turn = cells.splice(0, RUBBLE_BUDGET);
    for (const i of turn) {
      // Blasted away meanwhile.
      if (owner[i] !== LOOSE) continue;
      let to = -1;
      if (yOf(i) > 0) {
        if (open(i - UP)) to = i - UP;
        else if (owner[i - UP] !== 0) {
          // What lies below is still moving.
          cells.push(i);
          continue;
        } else {
          const first = Math.floor(random() * 4);
          for (let k = 0; k < 4 && to < 0; k++) {
            const side = beside(i, (first + k) & 3);
            if (side >= 0 && open(side) && open(side - UP)) to = side - UP;
          }
        }
      }
      if (to < 0) {
        owner[i] = 0;
        onRest(i);
        continue;
      }
      // Swapping places keeps the water it falls through.
      const under = data[to]!;
      grid.setIndex(to, data[i]!);
      grid.setIndex(i, under);
      owner[i] = 0;
      owner[to] = LOOSE;
      cells.push(to);
    }
  }
}

/** Index one cell sideways, or -1 off the map. */
export function beside(i: number, direction: number): number {
  switch (direction) {
    case 0: return xOf(i) === 0 ? -1 : i - 1;
    case 1: return xOf(i) === SX - 1 ? -1 : i + 1;
    case 2: return zOf(i) === 0 ? -1 : i - SLICE;
    default: return zOf(i) === SZ - 1 ? -1 : i + SLICE;
  }
}
