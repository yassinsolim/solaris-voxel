import { M } from '../core/materials';
import { SLICE, UP, SX, SY, SZ, inBounds, index, xOf, yOf, zOf, type VoxelGrid } from '../core/grid';
import type { Random } from '../core/random';
import type { Flash } from './sim';

/** Voxels alight at once. Beyond it nothing new catches fire until some have burnt out. */
export const MAX_BURNING = 2500;
const STEP_SECONDS = 0.1;
const SPREAD_CHANCE = 0.35;
const MAX_LIGHTS = 4;

export interface FireEvents {
  /** Water put this voxel out. */
  onSteam(i: number): void;
  /** Flames reached a barrel. */
  onBarrel(i: number): void;
  onEmber(i: number): void;
}

/** Burning wood. It lights the wood around it, ends as charcoal, and goes out next to water. */
export class Fire {
  /** Flickering lights at the biggest fires, for the renderer. */
  lights: Flash[] = [];

  private cells: { i: number; until: number }[] = [];
  private debt = 0;
  private time = 0;
  private readonly random: Random;

  constructor(random: Random) {
    this.random = random;
  }

  get burning(): number {
    return this.cells.length;
  }

  clear(): void {
    this.cells = [];
    this.lights = [];
    this.debt = 0;
  }

  /** Sets a wood voxel alight. Wet wood does not burn. */
  ignite(grid: VoxelGrid, i: number): boolean {
    if (grid.data[i] !== M.WOOD || this.cells.length >= MAX_BURNING || touches(grid, i, M.WATER) >= 0) return false;
    grid.setIndex(i, M.FIRE);
    this.adopt(i);
    return true;
  }

  /** Takes over a burning voxel that came from a saved world or has just finished falling. */
  adopt(i: number): void {
    this.cells.push({ i, until: this.time + 4 + this.random() * 4 });
  }

  /** Call when water arrives at `i`. Running water is gone again before the next step would notice it. */
  douse(grid: VoxelGrid, i: number, events: FireEvents): void {
    if (this.cells.length === 0) return;
    for (let j = touches(grid, i, M.FIRE); j >= 0; j = touches(grid, i, M.FIRE)) {
      grid.setIndex(j, M.CHARCOAL);
      events.onSteam(j);
    }
  }

  step(grid: VoxelGrid, dt: number, events: FireEvents): void {
    this.time += dt;
    if (this.cells.length === 0) {
      if (this.lights.length > 0) this.lights = [];
      return;
    }
    this.debt += dt;
    while (this.debt >= STEP_SECONDS) {
      this.debt -= STEP_SECONDS;
      this.spread(grid, events);
    }
    this.light();
  }

  private spread(grid: VoxelGrid, events: FireEvents): void {
    const { cells, random } = this;
    // Voxels lit during this step are appended and have to wait for the next one.
    const n = cells.length;
    let kept = 0;
    for (let k = 0; k < n; k++) {
      const cell = cells[k]!;
      const { i, until } = cell;
      if (grid.data[i] !== M.FIRE) continue;
      const wet = touches(grid, i, M.WATER) >= 0;
      if (wet || this.time >= until) {
        grid.setIndex(i, M.CHARCOAL);
        if (wet) events.onSteam(i);
        continue;
      }
      cells[kept++] = cell;
      if (random() > SPREAD_CHANCE) continue;
      const barrel = touches(grid, i, M.BARREL);
      if (barrel >= 0) events.onBarrel(barrel);
      const step = (): number => Math.floor(random() * 3) - 1;
      const x = xOf(i) + step(), y = yOf(i) + step(), z = zOf(i) + step();
      // Only surfaces burn: inside a beam there is no air.
      if (inBounds(x, y, z) && touches(grid, index(x, y, z), M.AIR) >= 0) this.ignite(grid, index(x, y, z));
      if (random() < 6 / n) events.onEmber(i);
    }
    cells.copyWithin(kept, n);
    cells.length -= n - kept;
  }

  /** One light for each of the 16-voxel blocks that burn most. */
  private light(): void {
    const blocks = new Map<number, { n: number; x: number; y: number; z: number }>();
    for (const { i } of this.cells) {
      const key = (xOf(i) >> 4) | ((yOf(i) >> 4) << 3) | ((zOf(i) >> 4) << 6);
      let b = blocks.get(key);
      if (b === undefined) blocks.set(key, (b = { n: 0, x: 0, y: 0, z: 0 }));
      b.n++;
      b.x += xOf(i);
      b.y += yOf(i);
      b.z += zOf(i);
    }
    const biggest = [...blocks].sort((a, b) => b[1].n - a[1].n).slice(0, MAX_LIGHTS);
    this.lights = biggest.map(([key, b]) => {
      const strength = Math.min(1, 0.25 + b.n / 50);
      // The reach flickers and the colour does not, so the order of the lights, and with it their shadow, is steady.
      const flicker = 1 + 0.1 * Math.sin(this.time * 11 + key) + 0.07 * Math.sin(this.time * 23.7 + key * 2.3);
      return {
        x: b.x / b.n + 0.5, y: b.y / b.n + 2.5, z: b.z / b.n + 0.5,
        color: [11 * strength, 4.2 * strength, 0.9 * strength], radius: 26 * flicker, life: 1, fullLife: 1,
      };
    });
  }
}

/** A voxel of `material` sharing a face with `i`, or -1. */
function touches({ data }: VoxelGrid, i: number, material: number): number {
  if (xOf(i) > 0 && data[i - 1] === material) return i - 1;
  if (xOf(i) < SX - 1 && data[i + 1] === material) return i + 1;
  if (yOf(i) > 0 && data[i - UP] === material) return i - UP;
  if (yOf(i) < SY - 1 && data[i + UP] === material) return i + UP;
  if (zOf(i) > 0 && data[i - SLICE] === material) return i - SLICE;
  if (zOf(i) < SZ - 1 && data[i + SLICE] === material) return i + SLICE;
  return -1;
}
