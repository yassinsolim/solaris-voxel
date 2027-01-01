import { describe, expect, it } from 'vitest';
import { VOLUME, index, xOf, yOf, zOf } from '../core/grid';
import { M } from '../core/materials';
import type { Vec3 } from '../core/raycast';
import { Player } from '../sim/player';
import { Sim } from '../sim/sim';
import { Tools, type Aim } from '../sim/tools';

type Box = [number, number, number, number, number, number, number];

function simWith(...boxes: Box[]): Sim {
  const data = new Uint8Array(VOLUME);
  for (const [x0, y0, z0, x1, y1, z1, m] of boxes)
    for (let z = z0; z <= z1; z++)
      for (let y = y0; y <= y1; y++)
        for (let x = x0; x <= x1; x++) data[index(x, y, z)] = m;
  const sim = new Sim(3);
  sim.load(data);
  return sim;
}

const count = (sim: Sim, m: number): number => sim.grid.data.reduce((n, v) => n + (v === m ? 1 : 0), 0);
function settle(sim: Sim): void {
  for (let k = 0; k < 900 && sim.busy; k++) sim.step(1 / 60);
  expect(sim.busy).toBe(false);
}
const FLOOR: Box = [0, 0, 0, 127, 11, 127, M.CONCRETE];

describe('blasts', () => {
  it('carves a ragged crater with a scorched rim and nothing beyond it', () => {
    const sim = simWith(FLOOR);
    const before = sim.grid.filled;
    const destroyed = sim.explode(64, 12, 64, 7);
    expect(before - sim.grid.filled).toBe(destroyed);
    expect(destroyed).toBeGreaterThan(300);
    expect(sim.grid.get(64, 9, 64)).toBe(0);
    expect(count(sim, M.CHARCOAL)).toBeGreaterThan(50);
    for (let i = 0; i < VOLUME; i++) {
      const d = Math.hypot(xOf(i) + 0.5 - 64, yOf(i) + 0.5 - 12, zOf(i) + 0.5 - 64);
      if (d > 7 * 1.25 + 2 && yOf(i) < 12 && sim.grid.data[i] !== M.CONCRETE) expect.fail(`changed ${d} away`);
    }
  });

  it('throws debris, lights a flash and keeps within the debris limit', () => {
    const sim = simWith(FLOOR);
    for (let k = 0; k < 12; k++) sim.explode(10 + k * 9, 12, 64, 7);
    expect(sim.flashes.length).toBe(12);
    expect(sim.particles.liveDebris).toBeGreaterThan(300);
  });

  it('passes from barrel to barrel, and only as far as they reach', () => {
    const barrel = (x: number): Box => [x, 12, 62, x + 2, 15, 64, M.BARREL];
    const sim = simWith(FLOOR, barrel(20), barrel(31), barrel(42), barrel(53), barrel(110));
    sim.explode(18, 14, 63, 4);
    settle(sim);
    expect(sim.events.filter((e) => e.type === 'explosion').length).toBe(5);
    expect(count(sim, M.BARREL)).toBe(3 * 4 * 3);
    expect(sim.grid.get(111, 13, 63)).toBe(M.BARREL);
  });

  it('flies a rocket into the first wall', () => {
    const sim = simWith(FLOOR, [60, 12, 40, 63, 40, 90, M.BRICK], [90, 12, 40, 93, 40, 90, M.BRICK]);
    sim.launchRocket([20, 25, 64], [1, 0, 0]);
    settle(sim);
    expect(sim.grid.get(61, 25, 64)).toBe(0);
    expect(sim.grid.get(91, 25, 64)).toBe(M.BRICK);
  });

  it('drops what a cut pillar held up', () => {
    const sim = simWith(FLOOR, [60, 12, 60, 63, 30, 63, M.CONCRETE], [50, 31, 50, 73, 33, 73, M.WOOD]);
    for (let y = 18; y <= 20; y++) sim.chisel([61, y, 61], 3, 'cube');
    settle(sim);
    const top = (sim: Sim): number => {
      let y = 0;
      for (let i = 0; i < VOLUME; i++) if (sim.grid.data[i] === M.WOOD) y = Math.max(y, yOf(i));
      return y;
    };
    expect(top(sim)).toBeLessThan(33);
    expect(count(sim, M.WOOD)).toBeGreaterThan(500);
  });
});

describe('tools', () => {
  const wall: Box = [60, 12, 30, 62, 50, 98, M.BRICK];
  const aim = (y = 25, z = 64): Aim => {
    const origin: Vec3 = [20, y, z];
    return { origin, dir: [1, 0, 0], muzzle: origin };
  };
  const press = (tools: Tools, at: Aim): void => { tools.update(1 / 60, true, at); tools.update(1 / 60, false, at); };

  it('sticks charges one per click and sets them all off together', () => {
    const sim = simWith(FLOOR, wall);
    const tools = new Tools(sim);
    tools.select('c4');
    for (let k = 0; k < 5; k++) tools.update(1 / 60, true, aim());
    tools.update(1 / 60, false, aim());
    press(tools, aim(25, 84));
    expect(sim.charges.length).toBe(2);
    expect(sim.charges[0]).toMatchObject({ x: 60, nx: -1 });
    expect(sim.detonate()).toBe(2);
    settle(sim);
    expect(sim.grid.get(61, 25, 64)).toBe(0);
    expect(sim.grid.get(61, 25, 84)).toBe(0);
  });

  it('burns right through a wall, leaving a molten edge that cools', () => {
    const sim = simWith(FLOOR, wall);
    const tools = new Tools(sim);
    tools.select('laser');
    for (let k = 0; k < 20; k++) { tools.update(1 / 60, true, aim()); sim.step(1 / 60); }
    expect([60, 61, 62].map((x) => sim.grid.get(x, 25, 64))).toEqual([0, 0, 0]);
    expect(count(sim, M.MOLTEN)).toBeGreaterThan(10);
    tools.update(1 / 60, false, aim());
    expect(sim.beam).toBeNull();
    sim.step(4);
    expect(count(sim, M.MOLTEN)).toBe(0);
  });

  it('builds on the face aimed at, without replacing or trapping anything', () => {
    const sim = simWith(FLOOR, wall);
    const tools = new Tools(sim);
    tools.select('build');
    tools.material = M.GOLD;
    tools.radius = 2;
    tools.shape = 'cube';
    tools.update(1 / 60, true, aim(), (x) => x === 58);
    expect(count(sim, M.BRICK)).toBe(3 * 39 * 69);
    // Centred on x = 59: 58 is blocked, 60 is the wall.
    expect(count(sim, M.GOLD)).toBe(9);
  });

  it('chisels cleanly: no blast, no scorch', () => {
    const sim = simWith(FLOOR, wall);
    const removed = sim.chisel([61, 30, 64], 1, 'sphere');
    expect(removed).toBe(1);
    sim.step(0.5);
    expect(count(sim, M.CHARCOAL)).toBe(0);
    expect(sim.events.some((e) => e.type === 'explosion')).toBe(false);
  });
});

describe('player', () => {
  const still = { forward: 0, right: 0, up: false, down: false };
  const walk = (sim: Sim, player: Player, seconds: number, input = still): void => {
    for (let t = 0; t < seconds; t += 1 / 60) player.step(sim.grid, input, 1 / 60);
  };

  it('lands on the floor, climbs a step and stops at a wall', () => {
    const sim = simWith(FLOOR, [0, 12, 40, 127, 13, 50, M.WOOD], [0, 12, 30, 127, 40, 33, M.BRICK]);
    const player = new Player();
    player.place([64, 30, 60], 0, 0);
    player.gravity = true;
    walk(sim, player, 2);
    expect(player.position[1]).toBe(12);
    walk(sim, player, 0.7, { ...still, forward: 1 });
    expect(player.position[1]).toBe(14);
    walk(sim, player, 3, { ...still, forward: 1 });
    expect(player.position[1]).toBe(12);
    expect(player.position[2]).toBeGreaterThan(34);
    expect(player.position[2]).toBeLessThan(36);
  });

  it('does not tunnel through a wall on a slow frame', () => {
    const sim = simWith([0, 0, 60, 127, 63, 60, M.GLASS]);
    const player = new Player();
    player.place([64, 30, 64], 0, 0);
    for (let k = 0; k < 20; k++) player.step(sim.grid, { ...still, forward: 1 }, 0.25);
    expect(player.position[2]).toBeGreaterThan(61);
  });
});
