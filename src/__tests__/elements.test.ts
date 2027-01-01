import { describe, expect, it, vi } from 'vitest';
import { VOLUME, index, yOf } from '../core/grid';
import { M } from '../core/materials';
import { FLOW_BUDGET } from '../sim/fluid';
import { MAX_BURNING } from '../sim/fire';
import { FLOOR, count, settle, simWith, type Box } from './helpers';

/** A walled tank on legs, full of water, and a dry basin sunk into the floor next to it. */
const TANK: Box[] = [
  FLOOR,
  [80, 6, 50, 100, 11, 70, M.AIR],
  [50, 12, 55, 65, 20, 70, M.BRICK],
  [51, 21, 56, 64, 30, 69, M.BRICK],
  [52, 22, 57, 63, 30, 68, M.WATER],
  [66, 12, 50, 79, 12, 50, M.BRICK],
  [66, 12, 75, 79, 12, 75, M.BRICK],
];

describe('water', () => {
  it('sleeps until something changes next to it', () => {
    const sim = simWith(...TANK);
    sim.step(1);
    expect(sim.busy).toBe(false);
    expect(sim.grid.get(63, 30, 68)).toBe(M.WATER);
  });

  it('spills through a hole, runs to the lower basin and comes to rest without losing a voxel', () => {
    const sim = simWith(...TANK);
    for (let y = 22; y <= 24; y++) sim.chisel([64, y, 62], 2, 'cube');
    const before = count(sim, M.WATER);
    settle(sim, 60);
    expect(count(sim, M.WATER)).toBe(before);
    expect(sim.fluid.total).toBe(before);
    let basin = 0;
    for (let i = 0; i < VOLUME; i++) if (sim.grid.data[i] === M.WATER && yOf(i) < 12) basin++;
    expect(basin).toBeGreaterThan(before * 0.4);
    expect(sim.grid.get(55, 30, 60)).toBe(0);
  });

  it('looks at a bounded number of cells per step', () => {
    const sim = simWith(FLOOR, [20, 40, 20, 100, 47, 100, M.WATER]);
    for (let x = 20; x <= 100; x++) for (let z = 20; z <= 100; z++) sim.grid.set(x, 40, z, M.AIR);
    expect(sim.fluid.active).toBeGreaterThan(FLOW_BUDGET);
    const write = vi.spyOn(sim.grid, 'setIndex');
    sim.fluid.step(sim.grid, () => 0.5);
    // Each move clears one cell and fills another.
    expect(write.mock.calls.length).toBeGreaterThan(0);
    expect(write.mock.calls.length).toBeLessThanOrEqual(FLOW_BUDGET * 2);
  });
});

describe('fire', () => {
  const ROOF: Box = [50, 20, 50, 70, 20, 70, M.WOOD];
  const WALL: Box = [50, 12, 50, 50, 19, 70, M.BRICK];

  it('spreads over a wooden roof, lights the scene and burns out to charcoal', () => {
    const sim = simWith(FLOOR, WALL, ROOF);
    const wood = count(sim, M.WOOD);
    sim.fire.ignite(sim.grid, sim.grid.data.indexOf(M.WOOD));
    sim.step(6);
    expect(count(sim, M.FIRE)).toBeGreaterThan(5);
    expect(sim.lights.length).toBeGreaterThan(0);
    settle(sim, 240);
    expect(count(sim, M.FIRE)).toBe(0);
    expect(count(sim, M.CHARCOAL)).toBeGreaterThan(wood * 0.5);
    expect(sim.lights.length).toBe(0);
    expect(count(sim, M.CONCRETE)).toBe(128 * 128 * 12);
  });

  it('goes out next to water, and wet wood does not catch', () => {
    const sim = simWith(FLOOR, WALL, ROOF);
    for (let i = 0; i < VOLUME; i++) if (sim.grid.data[i] === M.WOOD) sim.fire.ignite(sim.grid, i);
    expect(sim.fire.burning).toBe(21 * 21);
    for (let x = 50; x <= 70; x++) for (let z = 50; z <= 70; z++) sim.grid.set(x, 21, z, M.WATER);
    sim.step(0.25);
    expect(count(sim, M.FIRE)).toBeLessThan(21 * 21 * 0.2);

    const wet = simWith(FLOOR, [50, 12, 50, 50, 12, 50, M.WOOD], [51, 12, 50, 51, 12, 50, M.WATER]);
    expect(wet.fire.ignite(wet.grid, wet.grid.data.indexOf(M.WOOD))).toBe(false);
  });

  it('goes out at once where water only runs past', () => {
    const sim = simWith(FLOOR, [50, 12, 50, 50, 20, 50, M.WOOD]);
    for (let y = 12; y <= 20; y++) sim.fire.ignite(sim.grid, index(50, y, 50));
    expect(count(sim, M.FIRE)).toBe(9);
    sim.grid.set(51, 16, 50, M.WATER);
    sim.grid.set(51, 16, 50, M.AIR);
    expect(count(sim, M.FIRE)).toBe(8);
    expect(sim.grid.get(50, 16, 50)).toBe(M.CHARCOAL);
  });

  it('starts from a blast and from the plasma cutter, and sets off barrels', () => {
    const blast = simWith(FLOOR, [50, 12, 50, 52, 30, 80, M.WOOD]);
    blast.explode(51, 20, 65, 5);
    expect(count(blast, M.FIRE)).toBeGreaterThan(10);

    const cut = simWith(FLOOR, [50, 12, 50, 52, 30, 80, M.WOOD]);
    cut.cut([20, 20, 65], [20, 20.5, 65.5], [1, 0, 0]);
    expect(count(cut, M.FIRE)).toBeGreaterThan(3);

    const fuel = simWith(FLOOR, [50, 12, 50, 52, 12, 52, M.WOOD], [53, 12, 50, 55, 15, 52, M.BARREL]);
    for (let i = 0; i < VOLUME; i++) if (fuel.grid.data[i] === M.WOOD) fuel.fire.ignite(fuel.grid, i);
    fuel.step(4);
    expect(fuel.events.some((e) => e.type === 'explosion')).toBe(true);
  });

  it('never has more than the limit alight', () => {
    const sim = simWith([0, 0, 0, 127, 0, 127, M.WOOD]);
    for (let i = 0; i < VOLUME; i++) if (sim.grid.data[i] === M.WOOD) sim.fire.ignite(sim.grid, i);
    expect(sim.fire.burning).toBe(MAX_BURNING);
    sim.step(2);
    expect(sim.fire.burning).toBeLessThanOrEqual(MAX_BURNING);
  });
});
