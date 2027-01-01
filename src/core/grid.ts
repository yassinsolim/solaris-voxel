import { BLOCKS_LIGHT, IS_EMISSIVE, MATERIALS } from './materials';

export const SX = 128;
export const SY = 64;
export const SZ = 128;
export const VOLUME = SX * SY * SZ;
export const SLICE = SX * SY;

/** Index step of one voxel up. */
export const UP = SX;

/** Empty-space bricks: 8x8x8 voxels. */
export const BX = 16;
export const BY = 8;
export const BZ = 16;

/** Light volume cells: 4x4x4 voxels. */
export const LX = 32;
export const LY = 16;
export const LZ = 32;

export const index = (x: number, y: number, z: number): number => x | (y << 7) | (z << 13);
export const xOf = (i: number): number => i & 127;
export const yOf = (i: number): number => (i >> 7) & 63;
export const zOf = (i: number): number => i >> 13;
export const inBounds = (x: number, y: number, z: number): boolean =>
  x >= 0 && y >= 0 && z >= 0 && x < SX && y < SY && z < SZ;

/** Height of the ground plane: level with the two base layers outside the map, under them inside it. */
export const groundHeight = (x: number, z: number): number => (x >= 0 && z >= 0 && x < SX && z < SZ ? 0 : 2);

export const brickOf = (i: number): number => ((i & 127) >> 3) | (((i >> 10) & 7) << 4) | ((i >> 16) << 7);
export const lightCellOf = (i: number): number => ((i & 127) >> 2) | (((i >> 9) & 15) << 5) | ((i >> 15) << 9);

/** Emitted light per voxel in fixed point, so that incremental sums never drift. */
const EMIT_SCALE = 256;
const EMIT = new Int32Array(256 * 3);
MATERIALS.forEach((m, id) => {
  for (let c = 0; c < 3; c++) EMIT[id * 3 + c] = Math.round(m.color[c]! * m.emission * EMIT_SCALE);
});

export interface SliceRun {
  z: number;
  count: number;
}

/**
 * The world: one material id per voxel, laid out x, then y, then z, which is the layout of the 3D texture.
 * Every write keeps the brick map, the light-volume inputs and the dirty slices in step.
 */
export class VoxelGrid {
  readonly data = new Uint8Array(VOLUME);
  /** 1 where the brick holds any voxel. This is the texture the ray tracer skips with. */
  readonly bricks = new Uint8Array(BX * BY * BZ);
  /** Light-blocking voxels per light cell, 0..64. */
  readonly cellSolid = new Uint8Array(LX * LY * LZ);
  /** Summed RGB emission per light cell, in 1/256ths. */
  readonly cellEmit = new Int32Array(LX * LY * LZ * 3);
  filled = 0;
  bricksDirty = true;
  lightDirty = true;
  /** Told about every change of a voxel, after it was made. */
  onWrite: ((i: number, old: number, material: number) => void) | null = null;

  private readonly brickCount = new Uint16Array(BX * BY * BZ);
  private readonly dirtySlices = new Uint8Array(SZ).fill(1);

  get(x: number, y: number, z: number): number {
    return inBounds(x, y, z) ? this.data[index(x, y, z)]! : 0;
  }

  /** Writes one voxel. Out-of-bounds writes are ignored. Returns whether anything changed. */
  set(x: number, y: number, z: number, material: number): boolean {
    return inBounds(x, y, z) && this.setIndex(index(x, y, z), material);
  }

  setIndex(i: number, material: number): boolean {
    const old = this.data[i]!;
    if (old === material) return false;
    this.data[i] = material;
    this.dirtySlices[zOf(i)] = 1;

    const delta = (material !== 0 ? 1 : 0) - (old !== 0 ? 1 : 0);
    if (delta !== 0) {
      this.filled += delta;
      const b = brickOf(i);
      const count = (this.brickCount[b]! += delta);
      const occupied = count > 0 ? 1 : 0;
      if (this.bricks[b] !== occupied) {
        this.bricks[b] = occupied;
        this.bricksDirty = true;
      }
    }

    const solid = BLOCKS_LIGHT[material]! - BLOCKS_LIGHT[old]!;
    if (solid !== 0) {
      this.cellSolid[lightCellOf(i)]! += solid;
      this.lightDirty = true;
    }
    if (IS_EMISSIVE[old] !== 0 || IS_EMISSIVE[material] !== 0) {
      const cell = lightCellOf(i) * 3;
      for (let c = 0; c < 3; c++) this.cellEmit[cell + c]! += EMIT[material * 3 + c]! - EMIT[old * 3 + c]!;
      this.lightDirty = true;
    }
    this.onWrite?.(i, old, material);
    return true;
  }

  /** Replaces the whole world and rebuilds everything derived from it. */
  load(data: Uint8Array): void {
    if (data.length !== VOLUME) throw new RangeError(`expected ${VOLUME} voxels, got ${data.length}`);
    this.data.set(data);
    this.brickCount.fill(0);
    this.cellSolid.fill(0);
    this.cellEmit.fill(0);
    this.filled = 0;
    for (let i = 0; i < VOLUME; i++) {
      const m = this.data[i]!;
      if (m === 0) continue;
      this.filled++;
      this.brickCount[brickOf(i)]!++;
      const cell = lightCellOf(i);
      this.cellSolid[cell]! += BLOCKS_LIGHT[m]!;
      if (IS_EMISSIVE[m] !== 0) for (let c = 0; c < 3; c++) this.cellEmit[cell * 3 + c]! += EMIT[m * 3 + c]!;
    }
    for (let b = 0; b < this.bricks.length; b++) this.bricks[b] = this.brickCount[b]! > 0 ? 1 : 0;
    this.dirtySlices.fill(1);
    this.bricksDirty = true;
    this.lightDirty = true;
  }

  /** Returns the changed Z slices as contiguous runs and marks them clean. */
  takeDirtySlices(): SliceRun[] {
    const runs: SliceRun[] = [];
    for (let z = 0; z < SZ; z++) {
      if (this.dirtySlices[z] === 0) continue;
      this.dirtySlices[z] = 0;
      const last = runs[runs.length - 1];
      if (last !== undefined && last.z + last.count === z) last.count++;
      else runs.push({ z, count: 1 });
    }
    return runs;
  }
}

/** RGB emission of a light cell as floats. */
export const emitToFloat = (fixed: number): number => fixed / EMIT_SCALE;
