import { index, SX, SY, SZ, type VoxelGrid } from './grid';

export type Vec3 = [number, number, number];

export interface RayHit {
  x: number;
  y: number;
  z: number;
  /** Face normal; all zero when the ray starts inside the voxel. */
  nx: number;
  ny: number;
  nz: number;
  t: number;
  material: number;
}

/**
 * Amanatides-Woo traversal, the CPU twin of `trace()` in the shader. `dir` need not be normalised; `t` is in units of it.
 * `skip` is a bit mask of material ids to pass through.
 */
export function raycast(
  grid: VoxelGrid,
  ox: number, oy: number, oz: number,
  dx: number, dy: number, dz: number,
  maxT = Infinity,
  skip = 0,
): RayHit | null {
  let near = 0;
  let far = maxT;
  let nx = 0, ny = 0, nz = 0;

  // Clip to the volume, one slab per axis.
  const o = [ox, oy, oz], d = [dx, dy, dz], size = [SX, SY, SZ];
  for (let a = 0; a < 3; a++) {
    if (d[a] === 0) {
      if (o[a]! < 0 || o[a]! >= size[a]!) return null;
      continue;
    }
    const t0 = -o[a]! / d[a]!;
    const t1 = (size[a]! - o[a]!) / d[a]!;
    const enter = Math.min(t0, t1);
    if (enter > near) {
      near = enter;
      const s = -Math.sign(d[a]!);
      nx = a === 0 ? s : 0;
      ny = a === 1 ? s : 0;
      nz = a === 2 ? s : 0;
    }
    far = Math.min(far, Math.max(t0, t1));
  }
  if (near >= far) return null;

  const clampCell = (v: number, n: number): number => Math.min(n - 1, Math.max(0, Math.floor(v)));
  let x = clampCell(ox + dx * near, SX);
  let y = clampCell(oy + dy * near, SY);
  let z = clampCell(oz + dz * near, SZ);
  const sx = dx > 0 ? 1 : -1, sy = dy > 0 ? 1 : -1, sz = dz > 0 ? 1 : -1;
  const stepX = Math.abs(1 / dx), stepY = Math.abs(1 / dy), stepZ = Math.abs(1 / dz);
  let tx = dx === 0 ? Infinity : (x + (sx > 0 ? 1 : 0) - ox) / dx;
  let ty = dy === 0 ? Infinity : (y + (sy > 0 ? 1 : 0) - oy) / dy;
  let tz = dz === 0 ? Infinity : (z + (sz > 0 ? 1 : 0) - oz) / dz;
  let t = near;

  while (t <= far) {
    const material = grid.data[index(x, y, z)]!;
    if (material !== 0 && ((skip >>> material) & 1) === 0) return { x, y, z, nx, ny, nz, t, material };
    if (tx < ty && tx < tz) {
      x += sx;
      if (x < 0 || x >= SX) return null;
      t = tx;
      tx += stepX;
      nx = -sx; ny = 0; nz = 0;
    } else if (ty < tz) {
      y += sy;
      if (y < 0 || y >= SY) return null;
      t = ty;
      ty += stepY;
      nx = 0; ny = -sy; nz = 0;
    } else {
      z += sz;
      if (z < 0 || z >= SZ) return null;
      t = tz;
      tz += stepZ;
      nx = 0; ny = 0; nz = -sz;
    }
  }
  return null;
}
