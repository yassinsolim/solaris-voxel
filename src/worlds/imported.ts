import { M } from '../core/materials';
import { VOLUME, xOf, yOf, zOf } from '../core/grid';
import { WORLDS, type World } from '.';

/** Wraps voxels from a file as a world. A file saved here gets its old surroundings back, going by its name. */
export function importedWorld(data: Uint8Array, fileName: string): World {
  const id = /^solaris-([a-z]+)/.exec(fileName)?.[1];
  const saved = WORLDS.find((w) => w.id === id);
  if (saved !== undefined) return { ...saved, build: () => ({ data, anchors: saved.build().anchors }) };

  let x0 = 127, x1 = 0, top = 0, z0 = 127, z1 = 0;
  for (let i = 0; i < VOLUME; i++) {
    // The floor under a small model is not what one wants to look at.
    if (data[i] === M.AIR || yOf(i) < 2) continue;
    x0 = Math.min(x0, xOf(i));
    x1 = Math.max(x1, xOf(i));
    top = Math.max(top, yOf(i));
    z0 = Math.min(z0, zOf(i));
    z1 = Math.max(z1, zOf(i));
  }
  const extent = Math.max(24, Math.hypot(x1 - x0, top, z1 - z0));
  return {
    id: 'import',
    name: fileName,
    build: () => ({ data, anchors: [] }),
    light: 0.2,
    azimuth: 0.9,
    ground: { color: [0.2, 0.2, 0.2], reflect: 0, water: false },
    rain: false,
    orbit: { target: [64, top / 2, 64], yaw: 0.6, pitch: 0.4, distance: Math.min(150, extent * 1.3), sway: 0.5 },
    spawn: { eye: [64, top + 9, Math.min(124, z1 + 12)], yaw: 0, pitch: -0.45 },
  };
}
