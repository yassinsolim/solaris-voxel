import { describe, expect, it } from 'vitest';
import { VOLUME, VoxelGrid, xOf, yOf, zOf } from '../core/grid';
import { M, MATERIALS } from '../core/materials';
import { Sim } from '../sim/sim';
import { Structure } from '../sim/structure';
import { Player } from '../sim/player';
import { WORLDS } from '../worlds';

describe.each(WORLDS)('$name', (world) => {
  const { data, anchors } = world.build();
  const grid = new VoxelGrid();
  grid.load(data);

  it('fills a 128x64x128 volume with known materials', () => {
    expect(data).toHaveLength(VOLUME);
    expect(grid.filled).toBeGreaterThan(40_000);
    expect(grid.filled).toBeLessThan(VOLUME * 0.6);
    expect(data.every((m) => m < MATERIALS.length)).toBe(true);
  });

  it('is the same on every build', () => {
    expect(Buffer.from(world.build().data).equals(Buffer.from(data))).toBe(true);
  });

  it('stands up by itself', () => {
    const loose = new Structure().findUnsupported(grid, anchors);
    const where = loose.map((g) => `${g.length} at ${xOf(g[0]!)},${yOf(g[0]!)},${zOf(g[0]!)} (${MATERIALS[data[g[0]!]!]!.name})`);
    expect(where).toEqual([]);
  });

  it('starts the player in free space', () => {
    const player = new Player();
    player.place(world.spawn.eye, 0, 0);
    for (let i = 0; i < VOLUME; i++) {
      const m = data[i]!;
      if (m !== 0 && m !== M.WATER && player.overlaps(xOf(i), yOf(i), zOf(i))) {
        expect.fail(`blocked by ${MATERIALS[m]!.name} at ${xOf(i)},${yOf(i)},${zOf(i)}`);
      }
    }
  });
});

it('drops a sanctuary island when its crystal heart is destroyed', () => {
  const { data, anchors } = WORLDS.find((w) => w.id === 'sanctuary')!.build();
  const sim = new Sim();
  sim.load(data, anchors);
  const heart = anchors[3]!;
  for (let z = heart.min[2]; z <= heart.max[2]; z++)
    for (let y = heart.min[1]; y <= heart.max[1]; y++)
      for (let x = heart.min[0]; x <= heart.max[0]; x++) sim.chisel([x, y, z], 1, 'cube');
  sim.step(0.3);
  expect(sim.structure.bodies.length).toBeGreaterThan(0);
  const grassBefore = 24;
  for (let k = 0; k < 400 && sim.busy; k++) sim.step(1 / 60);
  expect(sim.busy).toBe(false);
  expect(sim.grid.get(108, grassBefore, 110)).toBe(0);
});
