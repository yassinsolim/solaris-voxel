import { M } from '../core/materials';
import { SX, SY, SZ, SLICE, UP, VOLUME, xOf, yOf, zOf, type VoxelGrid } from '../core/grid';
import { seeded, type Random } from '../core/random';
import { LOOSE, Rubble } from './rubble';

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
  /** Broken off a bigger body: it crumbles on a hard landing instead of breaking up again. */
  fragment: boolean;
  /** Moves spent waiting for something below that is falling too. */
  waited: number;
}

/** Ids are bytes: 0 is standing and the last one marks loose rubble. */
const MAX_BODIES = LOOSE - 1;
const SMALLEST_BODY = 10;
const FALL_GRAVITY = 42;
const MAX_FALL_SPEED = 64;
/** Landing faster than this, about two voxels of fall, breaks a body up. */
const BREAK_SPEED = 13;
const VOXELS_PER_FRAGMENT = 90;
const MAX_FRAGMENTS = 40;
/** A piece touching down on less than this share of its underside topples, which here means it crumbles. */
const BALANCE = { whole: 0.04, fragment: 0.12 };
/** Two bodies can interlock and wait for each other; after this many moves the lower one counts as ground. */
const MAX_WAIT = 12;

export interface StructureEvents {
  /** A voxel broke off and should become debris. It is already out of the grid. */
  onCrumble(i: number, material: number, speed: number): void;
  /** A barrel struck something hard. It is still in the grid. */
  onBarrelImpact(i: number): void;
  /** A body struck something. Called before it breaks up. */
  onImpact(body: FallingBody, speed: number): void;
  /** A voxel that had been falling is standing again. */
  onRest(i: number): void;
}

/** Finds what has lost its path to the ground, lets it fall and breaks it up where it lands. */
export class Structure {
  readonly bodies: FallingBody[] = [];
  /** Id of the falling body that owns each voxel, or `LOOSE`; 0 for everything standing. */
  readonly owner = new Uint8Array(VOLUME);
  readonly rubble = new Rubble(this.owner);

  /** Number of the search that reached each voxel last. Searches are never renumbered, so it needs no clearing. */
  private readonly reached = new Uint32Array(VOLUME);
  private searches = 0;
  private readonly stack = new Int32Array(VOLUME);
  private readonly found = new Int32Array(VOLUME);
  /** Cells that changed since the last check; only what touches them can have come loose. */
  private disturbed: number[] = [];
  private everything = false;
  private readonly random: Random;

  constructor(random: Random = seeded(1)) {
    this.random = random;
  }

  reset(): void {
    this.owner.fill(0);
    this.bodies.length = 0;
    this.rubble.clear();
    this.disturbed = [];
    this.everything = false;
  }

  /** Call when a voxel is taken away. Returns whether that can have cut something loose. */
  vacate(i: number, old: number): boolean {
    const standing = this.owner[i] === 0 && old !== M.WATER;
    this.owner[i] = 0;
    if (standing) this.disturbed.push(i);
    return standing;
  }

  /** Makes the next check cover the whole world, for when the anchors change. */
  disturbAll(): void {
    this.everything = true;
  }

  /** Groups of connected solid voxels with no path to the ground or an anchor, anywhere in the world. */
  findUnsupported(grid: VoxelGrid, anchors: readonly Anchor[]): Int32Array[] {
    const groups: Int32Array[] = [];
    const first = this.searches + 1;
    for (let i = 0; i < VOLUME; i++) if (grid.data[i] !== 0) this.search(grid, anchors, i, first, groups);
    return groups;
  }

  /** Detaches what the changes since the last call cut loose. Crumbs too small to fall as a piece turn to rubble. */
  release(grid: VoxelGrid, anchors: readonly Anchor[], events: StructureEvents): void {
    const groups = this.everything ? this.findUnsupported(grid, anchors) : this.findDisturbed(grid, anchors);
    this.everything = false;
    this.disturbed = [];
    for (const cells of groups) {
      const id = cells.length < SMALLEST_BODY ? 0 : this.freeIds(1)[0] ?? 0;
      if (id === 0) {
        for (const i of cells) this.crumble(grid, i, 0, 0.5, events);
        continue;
      }
      for (const i of cells) this.owner[i] = id;
      const all = this.withWater(grid, cells);
      for (const i of all) this.owner[i] = id;
      this.bodies.push({
        id, cells: sortByHeight(all), count: all.length, speed: 0, carry: 0, fragment: false, waited: 0,
      });
    }
  }

  /** Moves every falling body. Returns true when one came to rest, which may have changed what is supported. */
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
      this.bodies.splice(b, 1);
      landed = true;
    }
    return landed;
  }

  private freeIds(wanted: number): number[] {
    const used = new Set(this.bodies.map((b) => b.id));
    const ids: number[] = [];
    for (let id = 1; id <= MAX_BODIES && ids.length < wanted; id++) if (!used.has(id)) ids.push(id);
    return ids;
  }

  private findDisturbed(grid: VoxelGrid, anchors: readonly Anchor[]): Int32Array[] {
    const groups: Int32Array[] = [];
    const first = this.searches + 1;
    for (const i of this.disturbed) {
      this.search(grid, anchors, i, first, groups);
      for (let side = 0; side < 6; side++) {
        const j = neighbour(i, side);
        if (j >= 0) this.search(grid, anchors, j, first, groups);
      }
    }
    return groups;
  }

  /**
   * Looks for a way from `start` to the ground and adds the whole connected group to `groups` when there is none.
   * It tries downwards first, so anything still standing is settled after a few steps. Running into a voxel that an
   * earlier search of the same check reached also settles it: a search that found no ground has left nothing to run into.
   */
  private search(grid: VoxelGrid, anchors: readonly Anchor[], start: number, first: number, groups: Int32Array[]): void {
    const { data } = grid;
    const { reached, stack, found, owner } = this;
    const solid = (i: number): boolean => data[i] !== 0 && data[i] !== M.WATER && owner[i] === 0;
    if (!solid(start) || reached[start]! >= first) return;
    const held = (i: number): boolean => yOf(i) === 0 || anchors.some((a) => within(a, i));
    if (held(start)) return;

    const own = ++this.searches;
    reached[start] = own;
    stack[0] = start;
    found[0] = start;
    let top = 1, count = 1;
    while (top > 0) {
      const i = stack[--top]!;
      for (let side = 0; side < 6; side++) {
        const j = neighbour(i, side);
        if (j < 0 || reached[j] === own || !solid(j)) continue;
        if (reached[j]! >= first || held(j)) return;
        reached[j] = own;
        stack[top++] = j;
        found[count++] = j;
      }
    }
    groups.push(found.slice(0, count));
  }

  /** Adds the water that only a detached group holds, such as the contents of a tank. */
  private withWater(grid: VoxelGrid, cells: Int32Array): Int32Array {
    const { data } = grid;
    const { reached, stack, found, owner } = this;
    const id = owner[cells[0]!]!;
    const first = this.searches + 1;
    found.set(cells);
    let count = cells.length;
    for (const cell of cells)
      for (let side = 0; side < 6; side++) {
        const start = neighbour(cell, side);
        if (start < 0 || data[start] !== M.WATER || owner[start] !== 0 || reached[start]! >= first) continue;
        const own = ++this.searches;
        const before = count;
        let carried = yOf(start) > 0;
        reached[start] = own;
        stack[0] = start;
        found[count++] = start;
        for (let top = 1; carried && top > 0; ) {
          const i = stack[--top]!;
          for (let s = 0; s < 6 && carried; s++) {
            const j = neighbour(i, s);
            if (j < 0 || data[j] === 0 || owner[j] === id || reached[j] === own) continue;
            // Something else touches this water as well, or an earlier search found that out.
            if (data[j] !== M.WATER || owner[j] !== 0 || reached[j]! >= first || yOf(j) === 0) carried = false;
            else {
              reached[j] = own;
              stack[top++] = j;
              found[count++] = j;
            }
          }
        }
        if (!carried) count = before;
      }
    return found.slice(0, count);
  }

  /** One voxel down. Returns false once the body is gone: at rest, broken up or blasted away. */
  private drop(grid: VoxelGrid, body: FallingBody, events: StructureEvents): boolean {
    const { data } = grid;
    const { owner } = this;
    const { cells, id } = body;

    // Forget voxels that were blasted away since the last move, and spill water that reached something.
    let n = 0, solids = 0;
    for (let k = 0; k < body.count; k++) {
      const i = cells[k]!;
      if (owner[i] !== id) continue;
      if (data[i] !== M.WATER) solids++;
      else if (this.under(grid, i, id) !== 'air') {
        this.spill(grid, i);
        continue;
      }
      cells[n++] = i;
    }
    body.count = n;
    if (solids === 0) {
      for (let k = 0; k < n; k++) this.spill(grid, cells[k]!);
      return false;
    }

    let underside = 0, contacts = 0, moving = 0;
    for (let k = 0; k < n; k++) {
      const i = cells[k]!;
      if (data[i] === M.WATER) continue;
      const on = this.under(grid, i, id);
      if (on === 'self') continue;
      underside++;
      if (on === 'standing') contacts++;
      else if (on === 'moving') moving++;
    }
    if (contacts === 0 && moving > 0) {
      if (++body.waited <= MAX_WAIT) {
        body.speed = Math.min(body.speed, BREAK_SPEED);
        return true;
      }
      contacts = moving;
    }
    if (contacts > 0) return this.land(grid, body, contacts / underside, events);
    body.waited = 0;

    // Water in the way goes round the body: it turns up again in the cells left free above.
    let displaced = 0;
    for (let k = 0; k < n; k++) {
      const i = cells[k]!;
      const below = i - UP;
      if (data[below] === M.WATER && owner[below] !== id) displaced++;
      grid.setIndex(below, data[i]!);
      owner[below] = id;
      if (yOf(i) === SY - 1 || owner[i + UP] !== id) {
        grid.setIndex(i, displaced > 0 ? M.WATER : 0);
        owner[i] = 0;
        if (displaced > 0) displaced--;
      }
      cells[k] = below;
    }
    return true;
  }

  private under(grid: VoxelGrid, i: number, id: number): 'self' | 'air' | 'moving' | 'standing' {
    if (yOf(i) === 0) return 'standing';
    const below = i - UP;
    const by = this.owner[below]!;
    if (by === id) return grid.data[below] === M.WATER ? 'air' : 'self';
    const m = grid.data[below]!;
    return m === 0 || m === M.WATER ? 'air' : by !== 0 ? 'moving' : 'standing';
  }

  private land(grid: VoxelGrid, body: FallingBody, footing: number, events: StructureEvents): boolean {
    const { owner } = this;
    const { cells, id, count, speed } = body;
    const hard = speed >= BREAK_SPEED;

    if (hard && body.fragment) {
      // Crush the layer that touched down and carry on, slower.
      let kept = 0;
      for (let k = 0; k < count; k++) {
        const i = cells[k]!;
        if (grid.data[i] !== M.WATER && this.under(grid, i, id) === 'standing') this.crumble(grid, i, speed, 0.4, events);
        else cells[kept++] = i;
      }
      body.count = kept;
      body.speed *= 0.6;
      return kept > 0;
    }
    events.onImpact(body, speed);
    if (hard) {
      this.shatter(grid, body, events);
      return false;
    }
    if (footing < (body.fragment ? BALANCE.fragment : BALANCE.whole)) {
      for (let k = 0; k < count; k++) this.crumble(grid, cells[k]!, speed, 0.3, events);
      return false;
    }
    for (let k = 0; k < count; k++) {
      const i = cells[k]!;
      if (grid.data[i] === M.WATER) {
        this.spill(grid, i);
        continue;
      }
      owner[i] = 0;
      // A piece can be in several parts, and not all of them need have touched down.
      this.disturbed.push(i);
      events.onRest(i);
    }
    return false;
  }

  /** Splits a body along the borders between randomly placed sites. Each part falls on by itself. */
  private shatter(grid: VoxelGrid, body: FallingBody, events: StructureEvents): void {
    const { random, owner } = this;
    const { cells, id, count, speed } = body;
    const ids = this.freeIds(Math.min(MAX_FRAGMENTS, Math.max(2, Math.ceil(count / VOXELS_PER_FRAGMENT))));
    const sites = ids.map(() => cells[Math.floor(random() * count)]!);
    const sx = Int16Array.from(sites, xOf), sy = Int16Array.from(sites, yOf), sz = Int16Array.from(sites, zOf);
    const struck = new Uint8Array(count);
    for (let k = 0; k < count; k++) struck[k] = this.under(grid, cells[k]!, id) === 'standing' ? 1 : 0;

    const parts: number[][] = ids.map(() => []);
    for (let k = 0; k < count; k++) {
      const i = cells[k]!;
      if (grid.data[i] === M.WATER || struck[k] === 1 || ids.length === 0) {
        this.crumble(grid, i, speed, 0.4, events);
        continue;
      }
      const x = xOf(i), y = yOf(i), z = zOf(i);
      let best = 0, nearest = Infinity;
      for (let s = 0; s < sites.length; s++) {
        const d = (x - sx[s]!) ** 2 + (y - sy[s]!) ** 2 + (z - sz[s]!) ** 2;
        if (d < nearest) { nearest = d; best = s; }
      }
      owner[i] = ids[best]!;
      parts[best]!.push(i);
    }

    parts.forEach((part, s) => {
      const own = ids[s]!;
      // Half of the voxels along a crack come off.
      const whole = part.filter((i) => {
        let cracked = false;
        for (let side = 1; side < 6; side += 2) {
          const j = neighbour(i, side);
          if (j >= 0 && owner[j] !== own && owner[j] !== 0 && owner[j] !== LOOSE) cracked = true;
        }
        if (!cracked || random() < 0.5) return true;
        this.crumble(grid, i, speed, 0.4, events);
        return false;
      });
      if (whole.length < SMALLEST_BODY) {
        for (const i of whole) this.crumble(grid, i, speed, 0.4, events);
        return;
      }
      this.bodies.push({
        id: own, cells: Int32Array.from(whole), count: whole.length, speed: speed * (0.3 + random() * 0.4), carry: random(),
        fragment: true, waited: 0,
      });
    });
  }

  /** Breaks one voxel off: into debris with probability `gone`, into loose rubble otherwise. */
  private crumble(grid: VoxelGrid, i: number, speed: number, gone: number, events: StructureEvents): void {
    const m = grid.data[i]!;
    if (m === M.WATER) {
      this.spill(grid, i);
    } else if (m === M.BARREL && speed > 0) {
      this.owner[i] = 0;
      events.onBarrelImpact(i);
    } else if (this.random() < gone) {
      this.owner[i] = LOOSE;
      grid.setIndex(i, 0);
      this.owner[i] = 0;
      events.onCrumble(i, m, speed);
    } else {
      this.rubble.add(i);
    }
  }

  /** Lets go of a voxel of water. Writing it anew wakes it, so that it runs off from here. */
  private spill(grid: VoxelGrid, i: number): void {
    grid.setIndex(i, 0);
    this.owner[i] = 0;
    grid.setIndex(i, M.WATER);
  }
}

/** Index next to `i`, or -1 off the map. Down comes last, which makes a stack try it first. */
function neighbour(i: number, side: number): number {
  switch (side) {
    case 0: return xOf(i) === 0 ? -1 : i - 1;
    case 1: return xOf(i) === SX - 1 ? -1 : i + 1;
    case 2: return zOf(i) === 0 ? -1 : i - SLICE;
    case 3: return zOf(i) === SZ - 1 ? -1 : i + SLICE;
    case 4: return yOf(i) === SY - 1 ? -1 : i + UP;
    default: return yOf(i) === 0 ? -1 : i - UP;
  }
}

function within({ min, max }: Anchor, i: number): boolean {
  const x = xOf(i), y = yOf(i), z = zOf(i);
  return x >= min[0] && x <= max[0] && y >= min[1] && y <= max[1] && z >= min[2] && z <= max[2];
}

function sortByHeight(cells: Int32Array): Int32Array {
  const start = new Int32Array(SY + 1);
  for (const i of cells) start[yOf(i) + 1]!++;
  for (let y = 0; y < SY; y++) start[y + 1]! += start[y]!;
  const sorted = new Int32Array(cells.length);
  for (const i of cells) sorted[start[yOf(i)]!++] = i;
  return sorted;
}
