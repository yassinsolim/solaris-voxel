import { describe, expect, it } from 'vitest';
import { SX, SY, SZ, VOLUME, index } from '../core/grid';
import { M, MATERIALS, toSrgb8 } from '../core/materials';
import { MAX_VOX_BYTES, VoxError, exportVox, importVox } from '../export/vox';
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

/** A file put together from the published format. `chunks` holds ids with their content. */
function build(chunks: [string, number[]][], version = 150): Uint8Array {
  const int = (n: number): number[] => [n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >> 24) & 255];
  const text = (s: string): number[] => [...s].map((c) => c.charCodeAt(0));
  const body = chunks.flatMap(([id, content]) => [...text(id), ...int(content.length), ...int(0), ...content]);
  return Uint8Array.from([...text('VOX '), ...int(version), ...text('MAIN'), ...int(0), ...int(body.length), ...body]);
}
const size = (x: number, y: number, z: number): [string, number[]] =>
  ['SIZE', [x, y, z].flatMap((n) => [n & 255, n >> 8, 0, 0])];
const xyzi = (...voxels: [number, number, number, number][]): [string, number[]] =>
  ['XYZI', [voxels.length, 0, 0, 0, ...voxels.flat()]];

describe('.vox import', () => {
  it.each(WORLDS)('reads back $name as it was saved', (world) => {
    const { data } = world.build();
    expect(Buffer.from(importVox(exportVox(data))).equals(Buffer.from(data))).toBe(true);
  });

  it('stands a small model in the middle on a floor, upright and not mirrored', () => {
    const palette = new Array<number>(1024).fill(255);
    palette.splice(0, 8, 255, 0, 0, 255, 0, 0, 0, 255);
    // An L: three up from (0, 0) at a height of 5, and a foot along +y, which is away from the viewer.
    const data = importVox(build([size(2, 4, 20), xyzi([0, 0, 5, 2], [0, 0, 6, 2], [0, 0, 7, 1], [0, 3, 5, 2]), ['RGBA', palette]], 200));
    const at = (x: number, y: number, z: number): number => data[index(x, y, z)]!;
    expect(at(0, 0, 0)).toBe(M.CONCRETE);
    expect(at(127, 1, 127)).toBe(M.CONCRETE);
    expect([at(63, 2, 65), at(63, 3, 65), at(63, 2, 62)]).toEqual([M.CHARCOAL, M.CHARCOAL, M.CHARCOAL]);
    expect(MATERIALS[at(63, 4, 65)]!.color[0]).toBeGreaterThan(MATERIALS[at(63, 4, 65)]!.color[1] * 3);
    expect(data.reduce((n, m) => n + (m !== 0 ? 1 : 0), 0)).toBe(128 * 128 * 2 + 4);
  });

  it('falls back to the MagicaVoxel palette and never makes strange colours dangerous', () => {
    const all = Array.from({ length: 255 }, (_, k): [number, number, number, number] => [k & 15, k >> 4, 0, k + 1]);
    const data = importVox(build([size(16, 16, 1), xyzi(...all)]));
    const used = new Set(data);
    for (const m of [M.BARREL, M.FIRE, M.MOLTEN, M.WATER, M.NEON_CYAN]) expect(used.has(m)).toBe(false);
    // Entry 1 is white and the last one nearly black.
    expect(data[index(56, 2, 71)]).toBe(M.MARBLE);
    expect(data[index(56 + 14, 2, 71 - 15)]).toBe(M.CHARCOAL);
  });

  const one = xyzi([0, 0, 0, 1]);
  const good = build([size(1, 1, 1), one]);
  const patched = (at: number, ...bytes: number[]): Uint8Array => { const f = good.slice(); f.set(bytes, at); return f; };
  it.each<[string, Uint8Array, RegExp]>([
    ['an empty file', new Uint8Array(0), /not a MagicaVoxel/],
    ['another format', new TextEncoder().encode('PNG and then something long enough'), /not a MagicaVoxel/],
    ['an unknown version', build([size(1, 1, 1), one], 9999), /Version 9999/],
    ['a file cut short', good.slice(0, good.length - 3), /damaged/],
    ['a negative chunk length', patched(24, 255, 255, 255, 255), /damaged/],
    ['a chunk longer than the file', patched(24, 255, 255, 255, 127), /damaged/],
    ['a voxel count beyond its chunk', patched(20 + 24 + 12, 255, 255, 255, 127), /damaged/],
    ['a voxel outside the model', build([size(2, 2, 2), xyzi([2, 0, 0, 1])]), /damaged/],
    ['a zero size', build([size(0, 1, 1), one]), /damaged/],
    ['no size', build([one]), /damaged/],
    ['a short palette', build([size(1, 1, 1), one, ['RGBA', [1, 2, 3]]]), /damaged/],
    ['no voxels', build([size(1, 1, 1), xyzi()]), /empty/],
    ['a model wider than the map', build([size(129, 1, 1), one]), /129×1×1.*128×128×64/],
    ['a model taller than the map', build([size(1, 1, 65), one]), /1×1×65/],
    ['two models', build([size(1, 1, 1), one, size(1, 1, 1), one]), /2 models/],
    ['a huge file', new Uint8Array(MAX_VOX_BYTES + 1), /too big/],
  ])('turns down %s', (_, file, reason) => {
    expect(() => importVox(file)).toThrow(VoxError);
    expect(() => importVox(file)).toThrow(reason);
  });
});
