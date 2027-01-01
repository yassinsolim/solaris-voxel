import { describe, expect, it } from 'vitest';
import { SX, SY, SZ, VOLUME, index } from '../core/grid';
import { M, MATERIALS, toSrgb8 } from '../core/materials';
import { exportVox } from '../export/vox';
import { WORLDS } from '../worlds';

interface Chunk { id: string; content: DataView; children: Chunk[] }

/** A reader written from the published format, not from the exporter. */
function parse(file: Uint8Array): { version: number; main: Chunk } {
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  const text = (at: number): string => String.fromCharCode(...file.subarray(at, at + 4));
  const readChunks = (from: number, to: number): Chunk[] => {
    const chunks: Chunk[] = [];
    let at = from;
    while (at < to) {
      const content = view.getInt32(at + 4, true), nested = view.getInt32(at + 8, true);
      const body = at + 12, after = body + content;
      chunks.push({
        id: text(at),
        content: new DataView(file.buffer, file.byteOffset + body, content),
        children: readChunks(after, after + nested),
      });
      at = after + nested;
    }
    expect(at).toBe(to);
    return chunks;
  };
  expect(text(0)).toBe('VOX ');
  const roots = readChunks(8, file.length);
  expect(roots).toHaveLength(1);
  return { version: view.getInt32(4, true), main: roots[0]! };
}

function voxels(file: Uint8Array): Uint8Array {
  const { main } = parse(file);
  const [size, xyzi] = main.children as [Chunk, Chunk];
  const depth = size.content.getInt32(4, true);
  const data = new Uint8Array(VOLUME);
  const count = xyzi.content.getInt32(0, true);
  expect(xyzi.content.byteLength).toBe(4 + count * 4);
  for (let k = 0; k < count; k++) {
    const at = 4 + k * 4, b = (o: number): number => xyzi.content.getUint8(at + o);
    data[index(b(0), b(2), depth - 1 - b(1))] = b(3);
  }
  return data;
}

describe('.vox export', () => {
  it('writes version 150 with the four chunks and the turned size', () => {
    const { version, main } = parse(exportVox(new Uint8Array(VOLUME)));
    expect(version).toBe(150);
    expect(main.id).toBe('MAIN');
    expect(main.content.byteLength).toBe(0);
    expect(main.children.map((c) => c.id)).toEqual(['SIZE', 'XYZI', 'RGBA']);
    const size = main.children[0]!.content;
    expect([0, 4, 8].map((o) => size.getInt32(o, true))).toEqual([SX, SZ, SY]);
  });

  it('puts each colour where its index looks it up', () => {
    const palette = parse(exportVox(new Uint8Array(VOLUME))).main.children[2]!.content;
    expect(palette.byteLength).toBe(1024);
    const gold = (M.GOLD - 1) * 4;
    expect([0, 1, 2, 3].map((o) => palette.getUint8(gold + o))).toEqual([...MATERIALS[M.GOLD]!.color.map(toSrgb8), 255]);
  });

  it.each(WORLDS)('brings $name back voxel for voxel', (world) => {
    const { data } = world.build();
    expect(Buffer.from(voxels(exportVox(data))).equals(Buffer.from(data))).toBe(true);
  });
});
