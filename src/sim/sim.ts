import { M, MATERIALS, SCORCHES } from '../core/materials';
import { SLICE, SX, SY, SZ, UP, VoxelGrid, groundHeight, inBounds, index, xOf, yOf, zOf } from '../core/grid';
import { raycast, type RayHit, type Vec3 } from '../core/raycast';
import { noise3, seeded, type Random } from '../core/random';
import { Fire, type FireEvents } from './fire';
import { Fluid } from './fluid';
import { Particles } from './particles';
import { Structure, type Anchor, type StructureEvents } from './structure';

export interface SimEvent {
  type: 'launch' | 'explosion' | 'stick' | 'place' | 'chisel' | 'land';
  x: number;
  y: number;
  z: number;
  /** Blast radius, body size or brush radius, by type. */
  size: number;
}

export interface Rocket {
  x: number; y: number; z: number;
  dx: number; dy: number; dz: number;
  age: number;
}

export interface Charge {
  x: number; y: number; z: number;
  nx: number; ny: number; nz: number;
  age: number;
}

/** A short-lived point light. */
export interface Flash {
  x: number; y: number; z: number;
  color: readonly [number, number, number];
  radius: number;
  life: number;
  fullLife: number;
}

export interface Beam {
  from: Vec3;
  to: Vec3;
}

interface Fuse {
  x: number; y: number; z: number;
  radius: number;
  delay: number;
}

export type BrushShape = 'sphere' | 'cube';

const ROCKET_SPEED = 78;
const ROCKET_RADIUS = 7;
const CHARGE_RADIUS = 9;
const BARREL_RADIUS = 8;
/** Barrels further out than the crater still go off within this multiple of it. */
const BARREL_TRIGGER = 1.7;
const MAX_CHARGES = 32;
/** More than this many blasts in one step would show as a hitch; the rest go off a step later. */
const BLASTS_PER_STEP = 6;
const DEBRIS_PER_BLAST = 90;
const LASER_RADIUS = 1.6;
const MOLTEN_SECONDS = 3.2;
const SUPPORT_CHECK_SECONDS = 0.09;
/** Water and loose rubble move one cell each of these. */
const FLOW_SECONDS = 1 / 45;
const MAX_STEP = 1 / 60;

const SMOKE = [0.16, 0.15, 0.14] as const;
const FIRE = [1, 0.36, 0.07] as const;

/** Everything that moves or breaks. No DOM and no WebGL, so the tests run it as it is. */
export class Sim {
  readonly grid = new VoxelGrid();
  readonly particles: Particles;
  readonly structure: Structure;
  readonly fluid: Fluid;
  readonly fire: Fire;
  readonly rockets: Rocket[] = [];
  readonly charges: Charge[] = [];
  readonly flashes: Flash[] = [];
  beam: Beam | null = null;
  /** Direction to the sun or moon, for lighting particles. */
  sun: Vec3 = [0.4, 0.8, 0.4];
  /** Voxels at the start, for the destruction figure. */
  initialVoxels = 0;
  /** Drained by the main loop for sound and camera shake. */
  events: SimEvent[] = [];

  /** Whether the world's anchors hold. */
  anchored = true;

  private anchors: readonly Anchor[] = [];
  private readonly fuses: Fuse[] = [];
  /** Molten voxels in the order they cool. */
  private molten: { i: number; at: number }[] = [];
  private time = 0;
  private flowDebt = 0;
  private supportCheckAt = Infinity;
  private readonly random: Random;

  private readonly structureEvents: StructureEvents = {
    onCrumble: (i, material, speed) => {
      if (material === M.WATER) return;
      if (this.random() > (speed > 0 ? 0.4 : 0.8)) return;
      const spread = 3 + speed * 0.35;
      this.particles.debris(
        xOf(i) + 0.5, yOf(i) + 0.5, zOf(i) + 0.5,
        (this.random() - 0.5) * spread, this.random() * spread * 0.6, (this.random() - 0.5) * spread, material, 0,
      );
    },
    onBarrelImpact: (i) => this.igniteBarrel(i, 0),
    onImpact: (body, speed) => {
      let x = 0, y = 0, z = 0;
      const n = body.count;
      for (let k = 0; k < n; k++) {
        const i = body.cells[k]!;
        x += xOf(i); y += yOf(i); z += zOf(i);
      }
      const size = Math.cbrt(n) * Math.min(1, speed / 20);
      // The pieces of a broken body land within moments of each other, and its own impact stands for all of them.
      if (!body.fragment) this.events.push({ type: 'land', x: x / n, y: y / n, z: z / n, size });
      const puffs = body.fragment ? 2 : Math.min(24, Math.ceil(size * 1.5));
      for (let k = 0; k < puffs; k++) {
        const i = body.cells[Math.floor(this.random() * Math.min(n, 400))]!;
        this.dust(xOf(i), yOf(i), zOf(i), 1.2 + this.random() * 1.8);
      }
    },
    onRest: (i) => this.keepHot(i),
  };

  private readonly fireEvents: FireEvents = {
    onSteam: (i) => {
      if (this.random() < 0.3) this.smoke(i, [0.5, 0.52, 0.55], 0);
    },
    onBarrel: (i) => this.igniteBarrel(i, 0.05 + this.random() * 0.2),
    onEmber: (i) => this.smoke(i, this.random() < 0.5 ? FIRE : SMOKE, 3),
  };

  constructor(seed = 1) {
    this.random = seeded(seed);
    this.particles = new Particles(this.random);
    this.structure = new Structure(this.random);
    this.fluid = new Fluid(this.structure.owner);
    this.fire = new Fire(this.random);
    this.grid.onWrite = (i, old, material) => {
      if (material === M.AIR && this.structure.vacate(i, old)) this.scheduleSupportCheck();
      this.fluid.changed(this.grid, i, old, material);
      if (material === M.WATER) this.fire.douse(this.grid, i, this.fireEvents);
    };
  }

  load(data: Uint8Array, anchors: readonly Anchor[] = []): void {
    this.grid.load(data);
    this.anchors = anchors;
    this.initialVoxels = this.grid.filled;
    this.anchored = true;
    this.structure.reset();
    this.fluid.load(data);
    this.fire.clear();
    this.particles.clear();
    this.rockets.length = 0;
    this.charges.length = 0;
    this.flashes.length = 0;
    this.fuses.length = 0;
    this.molten = [];
    for (let i = 0; i < data.length; i++) this.keepHot(i);
    this.beam = null;
    this.events = [];
    this.supportCheckAt = Infinity;
  }

  step(dt: number): void {
    const steps = Math.max(1, Math.ceil(dt / MAX_STEP));
    for (let s = 0; s < steps; s++) this.tick(dt / steps);
  }

  /** True while anything in the world is still changing by itself. */
  get busy(): boolean {
    return (
      this.rockets.length > 0 || this.fuses.length > 0 || this.structure.bodies.length > 0 ||
      this.structure.rubble.count > 0 || this.fluid.active > 0 || this.fire.burning > 0 || this.supportCheckAt < Infinity
    );
  }

  /** Point lights to draw: blasts, and the biggest fires. */
  get lights(): readonly Flash[] {
    return this.fire.lights.length === 0 ? this.flashes : [...this.flashes, ...this.fire.lights];
  }

  /** Whether the world has anything that floats by design. */
  get canFloat(): boolean {
    return this.anchors.length > 0;
  }

  /** Turns the world's anchors on or off. Without them, what floats by design falls. */
  setAnchored(on: boolean): void {
    this.anchored = on;
    this.structure.disturbAll();
    this.scheduleSupportCheck();
  }

  /** Distance along the ray to whatever it lands on, for aiming. */
  aimDistance(origin: Vec3, dir: Vec3): number {
    return this.pick(origin, dir, 1 << M.WATER)?.t ?? 200;
  }

  // --- tools -------------------------------------------------------------------------------------------------------

  launchRocket(origin: Vec3, dir: Vec3): void {
    const [x, y, z] = origin;
    this.rockets.push({ x, y, z, dx: dir[0], dy: dir[1], dz: dir[2], age: 0 });
    this.events.push({ type: 'launch', x, y, z, size: 1 });
  }

  stickCharge(origin: Vec3, dir: Vec3): boolean {
    const hit = this.pick(origin, dir);
    if (hit === null || this.charges.length >= MAX_CHARGES) return false;
    const x = origin[0] + dir[0] * hit.t, y = origin[1] + dir[1] * hit.t, z = origin[2] + dir[2] * hit.t;
    this.charges.push({ x, y, z, nx: hit.nx, ny: hit.ny, nz: hit.nz, age: 0 });
    this.events.push({ type: 'stick', x, y, z, size: 1 });
    return true;
  }

  /** Sets off every charge. Returns how many there were. */
  detonate(): number {
    const n = this.charges.length;
    for (const c of this.charges) this.fuses.push({ x: c.x, y: c.y, z: c.z, radius: CHARGE_RADIUS, delay: 0 });
    this.charges.length = 0;
    return n;
  }

  /** One slice of the plasma cutter: burns a hole where the ray lands and leaves its walls molten. */
  cut(muzzle: Vec3, origin: Vec3, dir: Vec3): boolean {
    const hit = this.pick(origin, dir, 1 << M.WATER);
    const reach = hit?.t ?? 220;
    const to: Vec3 = [origin[0] + dir[0] * reach, origin[1] + dir[1] * reach, origin[2] + dir[2] * reach];
    this.beam = { from: muzzle, to };
    if (hit === null || !inBounds(hit.x, hit.y, hit.z)) return false;

    const cx = to[0] - hit.nx * 0.5, cy = to[1] - hit.ny * 0.5, cz = to[2] - hit.nz * 0.5;
    const rim = LASER_RADIUS + 1.1;
    this.eachCell(cx, cy, cz, rim, (i, d) => {
      const m = this.grid.data[i]!;
      if (m === 0 || m === M.WATER) return;
      if (m === M.BARREL) this.igniteBarrel(i, 0.05);
      else if (d <= LASER_RADIUS) this.grid.setIndex(i, M.AIR);
      else if (m === M.WOOD) this.fire.ignite(this.grid, i);
      else if (SCORCHES[m] !== 0) this.melt(i);
    });
    if (this.random() < 0.5) {
      const r = (): number => (this.random() - 0.5) * 14;
      this.particles.debris(to[0] + hit.nx, to[1] + hit.ny, to[2] + hit.nz,
        hit.nx * 9 + r(), hit.ny * 9 + 5 + r(), hit.nz * 9 + r(), M.MOLTEN, 5);
    }
    return true;
  }

  /** Where a brush stroke along this ray would be centred, or null off the map. */
  brushTarget(origin: Vec3, dir: Vec3, erase: boolean): Vec3 | null {
    const hit = this.pick(origin, dir, erase ? 1 << M.WATER : 0);
    if (hit === null) return null;
    const out = erase ? 0 : 1;
    const c: Vec3 = [hit.x + hit.nx * out, hit.y + hit.ny * out, hit.z + hit.nz * out];
    return inBounds(...c) ? c : null;
  }

  /** Paints into empty space and water; `blocked` keeps voxels out of the player. Returns the number placed. */
  build(
    center: Vec3, radius: number, shape: BrushShape, material: number,
    blocked: (x: number, y: number, z: number) => boolean = () => false,
  ): number {
    let placed = 0;
    this.brushCells(center, radius, shape, (i) => {
      const old = this.grid.data[i]!;
      if ((old !== 0 && old !== M.WATER) || blocked(xOf(i), yOf(i), zOf(i))) return;
      if (this.grid.setIndex(i, material)) placed++;
    });
    if (placed > 0) this.events.push({ type: 'place', x: center[0], y: center[1], z: center[2], size: radius });
    return placed;
  }

  /** Removes voxels without a blast. Returns the number removed. */
  chisel(center: Vec3, radius: number, shape: BrushShape): number {
    let removed = 0;
    this.brushCells(center, radius, shape, (i) => {
      const m = this.grid.data[i]!;
      if (m === 0) return;
      this.grid.setIndex(i, M.AIR);
      removed++;
      if (removed % 9 === 1) {
        const r = (): number => (this.random() - 0.5) * 7;
        this.particles.debris(xOf(i) + 0.5, yOf(i) + 0.5, zOf(i) + 0.5, r(), 4 + r() * 0.5, r(), m, 0);
      }
    });
    if (removed > 0) this.events.push({ type: 'chisel', x: center[0], y: center[1], z: center[2], size: radius });
    return removed;
  }

  // --- blasts ------------------------------------------------------------------------------------------------------

  /** Carves a ragged crater, scorches its rim, throws debris and sets off barrels. Returns the voxels destroyed. */
  explode(x: number, y: number, z: number, radius: number): number {
    const { grid, random } = this;
    const reach = radius * BARREL_TRIGGER;
    let destroyed = 0;
    const thrown: number[] = [];

    this.eachCell(x, y, z, reach, (i, d) => {
      const m = grid.data[i]!;
      if (m === 0) return;
      if (m === M.BARREL) {
        this.igniteBarrel(i, 0.07 + d * 0.012 + random() * 0.08);
        return;
      }
      const ragged = 0.8 + 0.42 * noise3(xOf(i) * 0.38, yOf(i) * 0.38, zOf(i) * 0.38);
      const crater = radius * ragged * MATERIALS[m]!.blast;
      if (d < crater) {
        destroyed++;
        // Reservoir sample, so that debris comes from the whole crater.
        if (m !== M.WATER) {
          if (thrown.length < DEBRIS_PER_BLAST * 2) thrown.push(i, m);
          else {
            const k = Math.floor(random() * destroyed);
            if (k < DEBRIS_PER_BLAST) { thrown[k * 2] = i; thrown[k * 2 + 1] = m; }
          }
        }
        grid.setIndex(i, M.AIR);
      } else if (m === M.WOOD && d < crater + 3) {
        const roll = random();
        if (roll < 0.55) this.fire.ignite(grid, i);
        else if (roll < 0.75) grid.setIndex(i, M.CHARCOAL);
      } else if (d < crater + 1.9 && SCORCHES[m] !== 0) {
        const roll = random();
        if (roll < 0.14) this.melt(i);
        else if (roll < 0.86) grid.setIndex(i, M.CHARCOAL);
      }
    });

    for (let k = 0; k < thrown.length; k += 2) {
      const i = thrown[k]!;
      const px = xOf(i) + 0.5, py = yOf(i) + 0.5, pz = zOf(i) + 0.5;
      const ox = px - x, oy = py - y, oz = pz - z;
      const d = Math.hypot(ox, oy, oz) + 0.5;
      const push = (radius * 3.4 * (0.5 + random())) / d;
      this.particles.debris(px, py, pz,
        ox * push + (random() - 0.5) * 9, oy * push + 9 + random() * 13, oz * push + (random() - 0.5) * 9,
        thrown[k + 1]!, random() < 0.55 ? 4.5 : 0.4);
    }
    this.fireball(x, y, z, radius);

    // Charges caught in the blast go with it.
    for (let k = this.charges.length - 1; k >= 0; k--) {
      const c = this.charges[k]!;
      if (Math.hypot(c.x - x, c.y - y, c.z - z) > radius) continue;
      this.charges.splice(k, 1);
      this.fuses.push({ x: c.x, y: c.y, z: c.z, radius: CHARGE_RADIUS, delay: 0.08 });
    }
    this.events.push({ type: 'explosion', x, y, z, size: radius });
    return destroyed;
  }

  /** Burns up the whole barrel that contains voxel `i` and lights its fuse. */
  private igniteBarrel(i: number, delay: number): void {
    const { grid } = this;
    if (grid.data[i] !== M.BARREL) return;
    const cells = [i];
    grid.setIndex(i, M.AIR);
    for (let head = 0; head < cells.length && cells.length < 160; head++) {
      const c = cells[head]!;
      const x = xOf(c), y = yOf(c), z = zOf(c);
      const visit = (j: number, inside: boolean): void => {
        if (!inside || grid.data[j] !== M.BARREL) return;
        grid.setIndex(j, M.AIR);
        cells.push(j);
      };
      visit(c - 1, x > 0);
      visit(c + 1, x < SX - 1);
      visit(c - UP, y > 0);
      visit(c + UP, y < SY - 1);
      visit(c - SLICE, z > 0);
      visit(c + SLICE, z < SZ - 1);
    }
    let x = 0, y = 0, z = 0;
    for (const c of cells) { x += xOf(c); y += yOf(c); z += zOf(c); }
    const n = cells.length;
    const radius = BARREL_RADIUS * Math.min(1.35, Math.max(0.6, Math.cbrt(n / 30)));
    this.fuses.push({ x: x / n + 0.5, y: y / n + 0.5, z: z / n + 0.5, radius, delay });
  }

  private fireball(x: number, y: number, z: number, radius: number): void {
    const { random, particles } = this;
    this.flashes.push({ x, y: y + 1, z, color: [26, 11, 3], radius: radius * 7, life: 0.55, fullLife: 0.55 });
    for (let k = 0; k < radius * 3; k++) {
      const a = random() * 6.283, h = random() * 2 - 1, r = Math.sqrt(1 - h * h);
      const s = radius * (1.4 + random() * 2.2);
      const hot = k % 2 === 0;
      particles.puff(x, y, z, {
        size: hot ? 1.3 + random() * 1.6 : 1.8 + random() * 2.2,
        life: hot ? 0.3 + random() * 0.4 : 1.1 + random() * 1.5,
        color: hot ? FIRE : SMOKE,
        glow: hot ? 7 : 0.8,
        lift: 9,
        velocity: [Math.cos(a) * r * s, h * s + 4, Math.sin(a) * r * s],
      });
    }
  }

  private dust(x: number, y: number, z: number, size: number): void {
    const r = (): number => (this.random() - 0.5) * 16;
    this.particles.puff(x, y, z, {
      size, life: 0.9 + this.random() * 1.2, color: [0.36, 0.33, 0.29], lift: 2, velocity: [r(), 2 + this.random() * 4, r()],
    });
  }

  // --- stepping ----------------------------------------------------------------------------------------------------

  private tick(dt: number): void {
    this.time += dt;
    this.stepRockets(dt);
    for (const c of this.charges) c.age += dt;

    let blasts = 0;
    for (const f of this.fuses) f.delay -= dt;
    for (let k = 0; k < this.fuses.length && blasts < BLASTS_PER_STEP; ) {
      const f = this.fuses[k]!;
      if (f.delay > 0) { k++; continue; }
      this.fuses.splice(k, 1);
      this.explode(f.x, f.y, f.z, f.radius);
      blasts++;
    }

    let cooled = 0;
    while (cooled < this.molten.length && this.molten[cooled]!.at <= this.time) {
      const { i } = this.molten[cooled++]!;
      if (this.grid.data[i] === M.MOLTEN) this.grid.setIndex(i, M.CHARCOAL);
    }
    if (cooled > 0) this.molten.splice(0, cooled);

    if (this.time >= this.supportCheckAt) {
      this.supportCheckAt = Infinity;
      this.structure.release(this.grid, this.anchored ? this.anchors : [], this.structureEvents);
    }
    if (this.structure.step(this.grid, dt, this.structureEvents)) this.scheduleSupportCheck();
    this.flowDebt += dt;
    while (this.flowDebt >= FLOW_SECONDS) {
      this.flowDebt -= FLOW_SECONDS;
      this.structure.rubble.step(this.grid, this.random, this.structureEvents.onRest);
      this.fluid.step(this.grid, this.random);
    }
    this.fire.step(this.grid, dt, this.fireEvents);

    for (let k = this.flashes.length - 1; k >= 0; k--) {
      const f = this.flashes[k]!;
      f.life -= dt;
      if (f.life <= 0) this.flashes.splice(k, 1);
    }
    this.particles.step(this.grid, dt, this.sun);
  }

  private stepRockets(dt: number): void {
    for (let k = this.rockets.length - 1; k >= 0; k--) {
      const r = this.rockets[k]!;
      r.age += dt;
      const travel = ROCKET_SPEED * dt;
      const hit = this.pick([r.x, r.y, r.z], [r.dx, r.dy, r.dz], 1 << M.WATER);
      if (hit !== null && hit.t <= travel) {
        this.rockets.splice(k, 1);
        this.explode(r.x + r.dx * hit.t, r.y + r.dy * hit.t, r.z + r.dz * hit.t, ROCKET_RADIUS);
        continue;
      }
      r.x += r.dx * travel;
      r.y += r.dy * travel;
      r.z += r.dz * travel;
      const back = 1.6;
      this.particles.puff(r.x - r.dx * back, r.y - r.dy * back, r.z - r.dz * back, {
        size: 0.7 + this.random() * 0.5,
        life: 0.5 + this.random() * 0.5,
        color: this.random() < 0.35 ? FIRE : SMOKE,
        glow: 3,
        lift: 2,
        velocity: [(this.random() - 0.5) * 4, (this.random() - 0.5) * 4, (this.random() - 0.5) * 4],
      });
      if (r.age > 4) this.rockets.splice(k, 1);
    }
  }

  // --- helpers -----------------------------------------------------------------------------------------------------

  /** Nearest voxel along the ray, or the ground plane. */
  private pick(o: Vec3, d: Vec3, skip = 0): RayHit | null {
    const hit = raycast(this.grid, o[0], o[1], o[2], d[0], d[1], d[2], 400, skip);
    if (hit !== null) return hit;
    if (d[1] >= 0) return null;
    for (const level of [2, 0]) {
      const t = (level - o[1]) / d[1];
      const x = o[0] + d[0] * t, z = o[2] + d[2] * t;
      if (t < 0 || t > 400 || groundHeight(x, z) !== level) continue;
      return { x: Math.floor(x), y: level - 1, z: Math.floor(z), nx: 0, ny: 1, nz: 0, t, material: 0 };
    }
    return null;
  }

  /** Gives a glowing voxel the timer that ends it. */
  private keepHot(i: number): void {
    const m = this.grid.data[i];
    if (m === M.FIRE) this.fire.adopt(i);
    else if (m === M.MOLTEN) this.molten.push({ i, at: this.time + MOLTEN_SECONDS });
  }

  private smoke(i: number, color: readonly [number, number, number], glow: number): void {
    const r = (): number => (this.random() - 0.5) * 2;
    this.particles.puff(xOf(i) + 0.5, yOf(i) + 1, zOf(i) + 0.5, {
      size: 0.5 + this.random() * 0.7, life: 0.8 + this.random(), color, glow, lift: 5, velocity: [r(), 3 + r(), r()],
    });
  }

  private melt(i: number): void {
    if (this.grid.setIndex(i, M.MOLTEN)) this.molten.push({ i, at: this.time + MOLTEN_SECONDS });
  }

  private scheduleSupportCheck(): void {
    if (this.supportCheckAt === Infinity) this.supportCheckAt = this.time + SUPPORT_CHECK_SECONDS;
  }

  /** Visits the cells whose centres lie within `radius`, with their distance. */
  private eachCell(x: number, y: number, z: number, radius: number, visit: (i: number, d: number) => void): void {
    const lo = (v: number): number => Math.max(0, Math.floor(v - radius));
    const hi = (v: number, n: number): number => Math.min(n - 1, Math.ceil(v + radius));
    for (let cz = lo(z); cz <= hi(z, SZ); cz++)
      for (let cy = lo(y); cy <= hi(y, SY); cy++)
        for (let cx = lo(x); cx <= hi(x, SX); cx++) {
          const d = Math.hypot(cx + 0.5 - x, cy + 0.5 - y, cz + 0.5 - z);
          if (d <= radius) visit(index(cx, cy, cz), d);
        }
  }

  private brushCells(c: Vec3, radius: number, shape: BrushShape, visit: (i: number) => void): void {
    const r = radius - 1;
    const limit = (radius - 0.5) ** 2;
    for (let dz = -r; dz <= r; dz++)
      for (let dy = -r; dy <= r; dy++)
        for (let dx = -r; dx <= r; dx++) {
          if (shape === 'sphere' && dx * dx + dy * dy + dz * dz > limit) continue;
          const x = c[0] + dx, y = c[1] + dy, z = c[2] + dz;
          if (inBounds(x, y, z)) visit(index(x, y, z));
        }
  }
}
