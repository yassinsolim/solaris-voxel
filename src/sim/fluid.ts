import { M } from '../core/materials';
import { SY, UP, VOLUME, yOf, type VoxelGrid } from '../core/grid';
import type { Random } from '../core/random';
import { beside } from './rubble';

/** Cells looked at per step. A bigger flood takes more steps instead of more time. */
export const FLOW_BUDGET = 768;
/** A step stops early after this long, whatever the machine. */
const FLOW_BUDGET_MS = 0.7;
/** How far water on a level surface feels for an edge to run over. */
const REACH = 6;

/**
 * Water that runs downhill, one whole voxel at a time. Only cells next to a change are looked at; the rest sleep.
 * A cell moves only to fall or towards a nearby drop, so every flood comes to rest.
 */
export class Fluid {
  /** Water voxels in the world. */
  total = 0;

  /** Ring of cells to look at; a cell is in it at most once, so it cannot overflow. */
  private readonly ring = new Int32Array(VOLUME);
  private readonly queued = new Uint8Array(VOLUME);
  private head = 0;
  private waiting = 0;
  private readonly owner: Uint8Array;

  constructor(owner: Uint8Array) {
    this.owner = owner;
  }

  /** Cells still to be looked at. */
  get active(): number {
    return this.waiting;
  }

  /** Starts over with the water of a new world asleep. */
  load(data: Uint8Array): void {
    this.queued.fill(0);
    this.head = this.waiting = 0;
    this.total = 0;
    for (const m of data) if (m === M.WATER) this.total++;
  }

  /** Call after every write to the grid. */
  changed(grid: VoxelGrid, i: number, old: number, material: number): void {
    if (old === M.WATER) this.total--;
    if (material === M.WATER) {
      this.total++;
      this.wake(i);
    } else if (material === 0 && this.total > 0) {
      this.wakeAround(grid, i);
    }
  }

  step(grid: VoxelGrid, random: Random): void {
    const { data } = grid;
    const deadline = performance.now() + FLOW_BUDGET_MS;
    for (let n = Math.min(this.waiting, FLOW_BUDGET); n > 0; n--) {
      if ((n & 31) === 0 && performance.now() > deadline) return;
      const i = this.ring[this.head]!;
      this.head = (this.head + 1) % VOLUME;
      this.waiting--;
      this.queued[i] = 0;
      if (data[i] !== M.WATER || this.owner[i] !== 0 || yOf(i) === 0) continue;
      const to = this.open(data, i - UP) ? i - UP : this.downhill(data, i, random);
      if (to < 0) continue;
      grid.setIndex(i, 0);
      grid.setIndex(to, M.WATER);
    }
  }

  private open(data: Uint8Array, i: number): boolean {
    return data[i] === 0 && this.owner[i] === 0;
  }

  /** The cell beside `i` that leads to the nearest drop, or -1. */
  private downhill(data: Uint8Array, i: number, random: Random): number {
    const turn = Math.floor(random() * 4);
    let best = -1, nearest = REACH + 1;
    for (let k = 0; k < 4; k++) {
      const direction = (turn + k) & 3;
      let j = i;
      for (let d = 1; d < nearest; d++) {
        j = beside(j, direction);
        if (j < 0 || !this.open(data, j)) break;
        if (this.open(data, j - UP)) {
          nearest = d;
          best = beside(i, direction);
        }
      }
    }
    return best;
  }

  private wake(i: number): void {
    if (this.queued[i] !== 0) return;
    this.queued[i] = 1;
    this.ring[(this.head + this.waiting++) % VOLUME] = i;
  }

  /** Wakes whatever could now move: the exact reverse of what `downhill` looks for. */
  private wakeAround(grid: VoxelGrid, i: number): void {
    const { data } = grid;
    if (yOf(i) > 0) this.wakeLevel(data, i);
    if (yOf(i) === SY - 1) return;
    if (data[i + UP] === M.WATER) this.wake(i + UP);
    else if (data[i + UP] === 0) this.wakeLevel(data, i + UP);
  }

  private wakeLevel(data: Uint8Array, i: number): void {
    for (let direction = 0; direction < 4; direction++) {
      let j = i;
      for (let d = 0; d < REACH; d++) {
        j = beside(j, direction);
        if (j < 0) break;
        if (data[j] === M.WATER) this.wake(j);
        if (data[j] !== 0) break;
      }
    }
  }
}
