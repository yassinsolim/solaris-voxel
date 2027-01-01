import { describe, expect, it } from 'vitest';
import { VOLUME, xOf, yOf } from '../core/grid';
import { M } from '../core/materials';
import type { Sim } from '../sim/sim';
import { Structure } from '../sim/structure';
import { WORLDS } from '../worlds';
import { FLOOR, count, settle, simWith, type Box } from './helpers';

const highest = (sim: Sim, m: number): number => {
  let y = -1;
  for (let i = 0; i < VOLUME; i++) if (sim.grid.data[i] === m) y = Math.max(y, yOf(i));
  return y;
};
const nothingFloats = (sim: Sim): void => expect(new Structure().findUnsupported(sim.grid, [])).toEqual([]);

const PILLAR_A: Box = [30, 12, 62, 32, 39, 64, M.BRICK];
const PILLAR_B: Box = [90, 12, 62, 92, 39, 64, M.BRICK];
const DECK: Box = [26, 40, 58, 96, 42, 68, M.MARBLE];

describe('ground connectivity', () => {
  it('keeps a bridge up on its last pillar and drops it when that one goes', () => {
    const sim = simWith(FLOOR, PILLAR_A, PILLAR_B, DECK);
    const whole = count(sim, M.MARBLE);
    sim.chisel([31, 20, 63], 3, 'cube');
    sim.step(0.5);
    expect(count(sim, M.MARBLE)).toBe(whole);
    expect(highest(sim, M.MARBLE)).toBe(42);

    sim.chisel([91, 20, 63], 3, 'cube');
    sim.step(0.2);
    expect(sim.structure.bodies.length).toBe(1);
    expect(sim.structure.bodies[0]!.count).toBeGreaterThan(whole);
    settle(sim);
    expect(highest(sim, M.MARBLE)).toBeLessThan(30);
    expect(count(sim, M.MARBLE)).toBeLessThan(whole);
    expect(sim.particles.liveDebris).toBeGreaterThan(0);
    expect(sim.events.some((e) => e.type === 'land')).toBe(true);
    nothingFloats(sim);
  });

  it('cuts a span in two and drops only the severed half', () => {
    const sim = simWith(FLOOR, PILLAR_A, DECK);
    for (const z of [60, 63, 66]) sim.chisel([60, 41, z], 3, 'cube');
    settle(sim);
    let far = 0, near = 0;
    for (let i = 0; i < VOLUME; i++) {
      if (sim.grid.data[i] !== M.MARBLE || yOf(i) < 40) continue;
      if (xOf(i) > 62) far++;
      else near++;
    }
    expect(far).toBe(0);
    expect(near).toBe(32 * 3 * 11);
    nothingFloats(sim);
  });

  it('does not count water as support', () => {
    const sim = simWith(FLOOR, [40, 12, 40, 60, 19, 60, M.WATER], [39, 12, 39, 61, 20, 39, M.BRICK],
      [39, 12, 61, 61, 20, 61, M.BRICK], [39, 12, 39, 39, 20, 61, M.BRICK], [61, 12, 39, 61, 20, 61, M.BRICK],
      [50, 20, 50, 53, 30, 53, M.MARBLE], [54, 30, 52, 70, 30, 52, M.MARBLE], [70, 12, 52, 70, 29, 52, M.BRICK]);
    const water = count(sim, M.WATER);
    sim.chisel([70, 20, 52], 2, 'cube');
    settle(sim);
    expect(sim.grid.get(51, 12, 51)).toBe(M.MARBLE);
    expect(count(sim, M.WATER)).toBe(water);
    nothingFloats(sim);
  });

  it('holds islands on their anchors until they are switched off', () => {
    const { data, anchors } = WORLDS.find((w) => w.id === 'sanctuary')!.build();
    const sim = simWith();
    sim.load(data, anchors);
    sim.explode(64, 31, 64, 5);
    settle(sim, 40);
    expect(new Structure().findUnsupported(sim.grid, anchors)).toEqual([]);
    expect(new Structure().findUnsupported(sim.grid, []).length).toBeGreaterThan(0);
    sim.setAnchored(false);
    settle(sim, 60);
    nothingFloats(sim);
  });
});

describe('landmarks', () => {
  const load = (id: string): Sim => {
    const sim = simWith();
    sim.load(WORLDS.find((w) => w.id === id)!.build().data);
    return sim;
  };

  it('drops the whole suspension bridge once both towers are blown', () => {
    const sim = load('bridge');
    for (const z of [55, 73]) sim.explode(44, 12, z, 9);
    sim.step(0.5);
    expect(sim.grid.get(64, 30, 64)).toBe(M.CONCRETE);
    for (const z of [55, 73]) sim.explode(85, 12, z, 9);
    settle(sim, 60);
    for (let x = 32; x <= 95; x++) expect(sim.grid.get(x, 30, 64)).toBe(0);
    // The approaches rest on the canyon walls.
    expect(sim.grid.get(10, 30, 64)).toBe(M.CONCRETE);
    expect(sim.grid.get(117, 30, 64)).toBe(M.CONCRETE);
    nothingFloats(sim);
  }, 30_000);

  it('brings the skyscraper down when its columns and core are cut', () => {
    const sim = load('plaza');
    for (let z = 26; z <= 65; z += 4) for (let x = 44; x <= 83; x += 4) sim.chisel([x + 1, 8, z + 1], 3, 'cube');
    sim.step(0.3);
    expect(sim.structure.bodies.some((b) => b.count > 15_000)).toBe(true);
    settle(sim, 60);
    expect(highest(sim, M.PAINT_TEAL)).toBeLessThan(50);
    // The lower tower and its skybridge are a building of their own.
    expect(sim.grid.get(98, 36, 34)).toBe(M.CHROME);
    expect(sim.grid.get(88, 24, 44)).toBe(M.CHROME);
    nothingFloats(sim);
  }, 30_000);
});
