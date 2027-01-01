import { expect } from 'vitest';
import { VOLUME, index } from '../core/grid';
import { M } from '../core/materials';
import { Sim } from '../sim/sim';

/** Inclusive corners and a material. */
export type Box = [x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, material: number];

export const FLOOR: Box = [0, 0, 0, 127, 11, 127, M.CONCRETE];

export function simWith(...boxes: Box[]): Sim {
  const data = new Uint8Array(VOLUME);
  for (const [x0, y0, z0, x1, y1, z1, m] of boxes)
    for (let z = z0; z <= z1; z++)
      for (let y = y0; y <= y1; y++)
        for (let x = x0; x <= x1; x++) data[index(x, y, z)] = m;
  const sim = new Sim(3);
  sim.load(data);
  return sim;
}

export const count = (sim: Sim, m: number): number => sim.grid.data.reduce((n, v) => n + (v === m ? 1 : 0), 0);

export function settle(sim: Sim, seconds = 15): void {
  for (let k = 0; k < seconds * 60 && sim.busy; k++) sim.step(1 / 60);
  expect(sim.busy).toBe(false);
}
