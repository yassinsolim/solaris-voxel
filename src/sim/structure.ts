import { M } from '../core/materials';
import { SX, SY, SZ, SLICE, UP, VOLUME, index, xOf, yOf, zOf, type VoxelGrid } from '../core/grid';

/** An inclusive box of voxels that holds up whatever is attached to it, for things that float by design. */
export interface Anchor {
  min: readonly [number, number, number];
  max: readonly [number, number, number];
}

/** A detached piece on its way down. Its voxels stay in the grid and move one cell at a time. */
export interface FallingBody {
  id: number;
  /** Voxel indices, lowest first. */
  cells: Int32Array;
  count: number;
  speed: number;
  /** Fraction of a voxel fallen since the last move. */
  carry: number;
}

const MAX_BODIES = 255;
const SMALLEST_BODY = 10;
const FALL_GRAVITY = 42;
const MAX_FALL_SPEED = 64;
/** Landing faster than this crushes the contact layer instead of stopping. */
const CRUSH_SPEED = 13;

export interface StructureEvents {
  /** A voxel broke off and should become debris. It is already out of the grid. */
  onCrumble(i: number, material: number, speed: number): void;
  /** A barrel struck something hard. It is still in the grid. */
  onBarrelImpact(i: number): void;
  onLand(body: FallingBody, speed: number): void;
}

/** Finds what an explosion cut loose and lets it fall. */
export class Structure {
  readonly bodies: FallingBody[] = [];

  /** Id of the falling body that owns each voxel; 0 for everything standing. */
  private readonly owner = new Uint8Array(VOLUME);
  private readonly seen = new Uint8Array(VOLUME);
  private readonly queue = new Int32Array(VOLUME);

  reset(): void {
    this.owner.fill(0);
    this.bodies.length = 0;
  }

  /**
   * Groups of connected voxels with no path to the ground or an anchor. Water is held up by what it touches but
   * holds nothing up itself.
   */
  findUnsupported(grid: VoxelGrid, anchors: readonly Anchor[]): Int32Array[] {
    const { data } = grid;
    const { seen, queue, owner } = this;
    seen.fill(0);
    let tail = 0;
    const seed = (i: number): void => {
      if (data[i] !== 0 && seen[i] === 0 && owner[i] === 0) {
        seen[i] = 1;
        queue[tail++] = i;
      }
    };
    for (let z = 0; z < SZ; z++) for (let x = 0; x < SX; x++) seed(index(x, 0, z));
    for (const a of anchors)
      for (let z = a.min[2]; z <= a.max[2]; z++)
        for (let y = a.min[1]; y <= a.max[1]; y++) for (let x = a.min[0]; x <= a.max[0]; x++) seed(index(x, y, z));
    this.flood(grid, 0, tail, true);

    const groups: Int32Array[] = [];
    for (let i = 0; i < VOLUME; i++) {
      if (data[i] === 0 || seen[i] !== 0 || owner[i] !== 0) continue;
      seen[i] = 1;
      queue[0] = i;
      const end = this.flood(grid, 0, 1, false);
      groups.push(queue.slice(0, end));
    }
    return groups;
  }

  /** Detaches unsupported groups. Crumbs too small to fall as a piece crumble at once. */
  release(grid: VoxelGrid, anchors: readonly Anchor[], events: StructureEvents): void {
    for (const cells of this.findUnsupported(grid, anchors)) {
      const id = cells.length < SMALLEST_BODY ? 0 : this.freeId();
      if (id === 0) {
        for (const i of cells) {
          const m = grid.data[i]!;
          grid.setIndex(i, 0);
          events.onCrumble(i, m, 0);
        }
        continue;
      }
      for (const i of cells) this.owner[i] = id;
      this.bodies.push({ id, cells: sortByHeight(cells), count: cells.length, speed: 0, carry: 0 });
    }
  }

  /** Moves every falling body. Returns true when one landed, which may have changed what is supported. */
  step(grid: VoxelGrid, dt: number, events: StructureEvents): boolean {
    let landed = false;
    for (let b = this.bodies.length - 1; b >= 0; b--) {
      const body = this.bodies[b]!;
      body.speed = Math.min(MAX_FALL_SPEED, body.speed + FALL_GRAVITY * dt);
      body.carry += body.speed * dt;
      let falling = true;
      while (falling && body.carry >= 1) {
        body.carry -= 1;
        falling = this.drop(grid, body, events);
      }
      if (falling) continue;
      for (let k = 0; k < body.count; k++) this.owner[body.cells[k]!] = 0;
      this.bodies.splice(b, 1);
      events.onLand(body, body.speed);
      landed = true;
    }
    return landed;
  }

  private freeId(): number {
    for (let id = 1; id <= MAX_BODIES; id++) if (!this.bodies.some((b) => b.id === id)) return id;
    return 0;
  }

  /** Breadth-first fill of `seen` from queue[head..tail). Returns the new tail. */
  private flood(grid: VoxelGrid, head: number, tail: number, waterIsWeak: boolean): number {
    const { data } = grid;
    const { seen, queue, owner } = this;
    while (head < tail) {
      const i = queue[head++]!;
      const onlyWater = waterIsWeak && data[i] === M.WATER;
      const x = xOf(i), y = yOf(i), z = zOf(i);
      for (let side = 0; side < 6; side++) {
        let j: number;
        if (side === 0) { if (x === 0) continue; j = i - 1; }
        else if (side === 1) { if (x === SX - 1) continue; j = i + 1; }
        else if (side === 2) { if (y === 0) continue; j = i - UP; }
        else if (side === 3) { if (y === SY - 1) continue; j = i + UP; }
        else if (side === 4) { if (z === 0) continue; j = i - SLICE; }
        else { if (z === SZ - 1) continue; j = i + SLICE; }
        const m = data[j]!;
        if (m === 0 || seen[j] !== 0 || owner[j] !== 0 || (onlyWater && m !== M.WATER)) continue;
        seen[j] = 1;
        queue[tail++] = j;
      }
    }
    return tail;
  }

  /** One voxel down. Returns false when the body came to rest or nothing is left of it. */
  private drop(grid: VoxelGrid, body: FallingBody, events: StructureEvents): boolean {
    const { data } = grid;
    const { owner } = this;
    const { cells, id } = body;

    // Forget voxels that were blasted away since the last move.
    let n = 0;
    for (let k = 0; k < body.count; k++) {
      const i = cells[k]!;
      if (data[i] !== 0) cells[n++] = i;
      else owner[i] = 0;
    }
    body.count = n;
    if (n === 0) return false;

    const rests = (i: number): boolean => {
      if (yOf(i) === 0) return true;
      const below = data[i - UP]!;
      return below !== 0 && below !== M.WATER && owner[i - UP] !== id;
    };
    let contacts = 0;
    for (let k = 0; k < n; k++) if (rests(cells[k]!)) contacts++;

    if (contacts > 0) {
      if (body.speed < CRUSH_SPEED || contacts > n * 0.6) return false;
      const impact = body.speed;
      let kept = 0;
      for (let k = 0; k < n; k++) {
        const i = cells[k]!;
        if (!rests(i)) {
          cells[kept++] = i;
          continue;
        }
        const m = data[i]!;
        owner[i] = 0;
        if (m === M.BARREL) {
          events.onBarrelImpact(i);
          continue;
        }
        grid.setIndex(i, 0);
        events.onCrumble(i, m, impact);
      }
      body.count = kept;
      body.speed *= 0.74;
      return kept > 0;
    }

    for (let k = 0; k < n; k++) {
      const i = cells[k]!;
      const below = i - UP;
      grid.setIndex(below, data[i]!);
      owner[below] = id;
      const coveredFromAbove = yOf(i) < SY - 1 && owner[i + UP] === id && data[i + UP] !== 0;
      if (!coveredFromAbove) {
        grid.setIndex(i, 0);
        owner[i] = 0;
      }
      cells[k] = below;
    }
    return true;
  }
}

function sortByHeight(cells: Int32Array): Int32Array {
  const start = new Int32Array(SY + 1);
  for (const i of cells) start[yOf(i) + 1]!++;
  for (let y = 0; y < SY; y++) start[y + 1]! += start[y]!;
  const sorted = new Int32Array(cells.length);
  for (const i of cells) sorted[start[yOf(i)]!++] = i;
  return sorted;
}
