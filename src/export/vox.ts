import { SX, SY, SZ, VOLUME, index } from '../core/grid';
import { M, MATERIALS, toSrgb8 } from '../core/materials';

const VERSION = 150;
const HEADER = 12;

const tag = (view: DataView, at: number, id: string): void => {
  for (let k = 0; k < 4; k++) view.setUint8(at + k, id.charCodeAt(k));
};

/**
 * Writes the world as a MagicaVoxel file: MAIN with one SIZE, XYZI and RGBA chunk. MagicaVoxel has z up, so the model is
 * turned a quarter about x: (x, y, z) becomes (x, depth - 1 - z, y). Material ids stay as the palette indices.
 */
export function exportVox(data: Uint8Array): Uint8Array<ArrayBuffer> {
  let count = 0;
  for (const m of data) if (m !== 0) count++;

  const sizeBytes = 12, voxelBytes = 4 + count * 4, paletteBytes = 1024;
  const children = HEADER * 3 + sizeBytes + voxelBytes + paletteBytes;
  const out = new Uint8Array(8 + HEADER + children);
  const view = new DataView(out.buffer);

  let at = 0;
  tag(view, at, 'VOX ');
  view.setInt32(at + 4, VERSION, true);
  at += 8;
  const chunk = (id: string, content: number, nested: number): void => {
    tag(view, at, id);
    view.setInt32(at + 4, content, true);
    view.setInt32(at + 8, nested, true);
    at += HEADER;
  };

  chunk('MAIN', 0, children);

  chunk('SIZE', sizeBytes, 0);
  view.setInt32(at, SX, true);
  view.setInt32(at + 4, SZ, true);
  view.setInt32(at + 8, SY, true);
  at += sizeBytes;

  chunk('XYZI', voxelBytes, 0);
  view.setInt32(at, count, true);
  at += 4;
  for (let z = 0; z < SZ; z++)
    for (let y = 0; y < SY; y++)
      for (let x = 0; x < SX; x++) {
        const m = data[index(x, y, z)]!;
        if (m === 0) continue;
        out[at++] = x;
        out[at++] = SZ - 1 - z;
        out[at++] = y;
        out[at++] = m;
      }

  // Palette entry k holds colour index k + 1.
  chunk('RGBA', paletteBytes, 0);
  for (let id = 1; id <= 256; id++) {
    const color = MATERIALS[id]?.color ?? [0, 0, 0];
    for (const c of color) out[at++] = toSrgb8(c);
    out[at++] = 255;
  }
  return out;
}

/** Larger than any model that fits the map, with room for the chunks MagicaVoxel adds. */
export const MAX_VOX_BYTES = 16 * 1024 * 1024;

/** Why a file was turned down, worded for the player. */
export class VoxError extends Error {}

/** Opaque, dull materials: an unknown colour should not turn into neon, water or dynamite. */
const SUBSTITUTES = MATERIALS.flatMap((m, id) =>
  id === M.AIR || id === M.GLASS || id === M.WATER || id === M.BARREL || m.emission > 0 || m.f0 > 0.5
    ? [] : [{ id, rgb: m.color.map(toSrgb8) }],
);

/**
 * Reads a MagicaVoxel file with one model and returns it as a world. Colours from our own palette come back as the
 * material they were; any other colour becomes the nearest plain material. Models too low to fill the map stand in its
 * middle on a floor.
 */
export function importVox(file: Uint8Array): Uint8Array<ArrayBuffer> {
  if (file.length > MAX_VOX_BYTES) throw new VoxError('That file is too big. The limit is 16 MB.');
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  const id = (at: number): string => String.fromCharCode(...file.subarray(at, at + 4));
  if (file.length < 8 + HEADER || id(0) !== 'VOX ' || id(8) !== 'MAIN') throw new VoxError('That is not a MagicaVoxel .vox file.');
  const version = view.getInt32(4, true);
  if (version !== VERSION && version !== 200) throw new VoxError(`Version ${version} of the .vox format is not supported.`);

  const damaged = (): VoxError => new VoxError('That .vox file is damaged.');
  const first = 8 + HEADER + view.getInt32(12, true), end = first + view.getInt32(16, true);
  if (first < 8 + HEADER || end < first || end > file.length) throw damaged();

  let size = -1, voxels = -1, count = 0, models = 0, palette = -1;
  for (let at = first; at < end; ) {
    if (at + HEADER > end) throw damaged();
    const body = at + HEADER, content = view.getInt32(at + 4, true), nested = view.getInt32(at + 8, true);
    if (content < 0 || nested < 0 || body + content + nested > end) throw damaged();
    switch (id(at)) {
      case 'SIZE':
        if (content < 12) throw damaged();
        size = body;
        break;
      case 'XYZI':
        if (content < 4) throw damaged();
        count = view.getInt32(body, true);
        if (count < 0 || count > (content - 4) / 4) throw damaged();
        voxels = body + 4;
        models++;
        break;
      case 'RGBA':
        if (content < 1024) throw damaged();
        palette = body;
        break;
    }
    at = body + content + nested;
  }
  if (models > 1) throw new VoxError(`That file holds ${models} models. Merge them into one in MagicaVoxel first.`);
  if (size < 0 || voxels < 0) throw damaged();
  if (count === 0) throw new VoxError('That model is empty.');

  // MagicaVoxel has z up: see `exportVox`.
  const width = view.getInt32(size, true), depth = view.getInt32(size + 4, true), height = view.getInt32(size + 8, true);
  if (width < 1 || depth < 1 || height < 1) throw damaged();
  if (width > SX || depth > SZ || height > SY) {
    throw new VoxError(`That model is ${width}×${depth}×${height}. The limit is ${SX}×${SZ}×${SY}.`);
  }

  const materials = new Uint8Array(256);
  for (let k = 1; k < 256; k++) {
    const at = palette + (k - 1) * 4;
    materials[k] = materialFor(k, palette < 0 ? defaultColor(k) : [file[at]!, file[at + 1]!, file[at + 2]!]);
  }

  const data = new Uint8Array(VOLUME);
  const floor = height <= SY - 2 ? 2 : 0;
  let lowest = floor === 0 ? 0 : height;
  if (floor > 0) {
    for (let k = 0; k < count; k++) lowest = Math.min(lowest, file[voxels + k * 4 + 2]!);
    for (let z = 0; z < SZ; z++) for (let y = 0; y < floor; y++) data.fill(M.CONCRETE, index(0, y, z), index(0, y, z) + SX);
  }
  const x0 = (SX - width) >> 1, z0 = (SZ - depth) >> 1;
  for (let k = 0; k < count; k++) {
    const at = voxels + k * 4;
    const x = file[at]!, y = file[at + 1]!, z = file[at + 2]!, colour = file[at + 3]!;
    if (x >= width || y >= depth || z >= height) throw damaged();
    if (colour !== 0) data[index(x0 + x, floor + z - lowest, z0 + depth - 1 - y)] = materials[colour]!;
  }
  return data;
}

function materialFor(k: number, rgb: readonly number[]): number {
  const own = MATERIALS[k];
  if (own !== undefined && own.color.every((c, n) => toSrgb8(c) === rgb[n])) return k;
  let best: number = M.CONCRETE, nearest = Infinity;
  for (const s of SUBSTITUTES) {
    const d = (s.rgb[0]! - rgb[0]!) ** 2 + (s.rgb[1]! - rgb[1]!) ** 2 + (s.rgb[2]! - rgb[2]!) ** 2;
    if (d < nearest) { nearest = d; best = s.id; }
  }
  return best;
}

/** MagicaVoxel's palette for files that bring none: a 6x6x6 colour cube without black, then four ramps of ten. */
function defaultColor(k: number): [number, number, number] {
  const n = k - 1;
  if (n < 215) return [255 - Math.floor(n / 36) * 51, 255 - (Math.floor(n / 6) % 6) * 51, 255 - (n % 6) * 51];
  const shade = [0xee, 0xdd, 0xbb, 0xaa, 0x88, 0x77, 0x55, 0x44, 0x22, 0x11][(n - 215) % 10]!;
  const ramp = Math.floor((n - 215) / 10);
  return [ramp === 0 || ramp === 3 ? shade : 0, ramp === 1 || ramp === 3 ? shade : 0, ramp >= 2 ? shade : 0];
}
