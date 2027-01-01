import { SX, SY, SZ, index } from '../core/grid';
import { MATERIALS, toSrgb8 } from '../core/materials';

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
