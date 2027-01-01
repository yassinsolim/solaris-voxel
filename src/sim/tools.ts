import { M, type MaterialId } from '../core/materials';
import type { Vec3 } from '../core/raycast';
import type { BrushShape, Sim } from './sim';

export const TOOLS = ['rocket', 'c4', 'laser', 'build', 'chisel'] as const;
export type Tool = (typeof TOOLS)[number];

export interface Aim {
  origin: Vec3;
  dir: Vec3;
  /** Where rockets and the beam leave from: below and beside the eye. */
  muzzle: Vec3;
}

const ROCKET_COOLDOWN = 0.38;
const CUTS_PER_SECOND = 45;
const MAX_CUTS_PER_STEP = 6;
const STROKE_SECONDS = 0.07;
/** A held brush needs this much aim change before the next dab, or it would pile up towards the camera. */
const STROKE_COS = Math.cos(0.014);

/** Turns trigger input into simulation calls. Shared by both cameras. */
export class Tools {
  current: Tool = 'rocket';
  material: MaterialId = M.CONCRETE;
  radius = 3;
  shape: BrushShape = 'sphere';

  private cooldown = 0;
  private cutDebt = 0;
  private lastDir: Vec3 | null = null;
  private held = false;
  private readonly sim: Sim;

  constructor(sim: Sim) {
    this.sim = sim;
  }

  get continuous(): boolean {
    return this.current === 'laser' || this.current === 'build' || this.current === 'chisel';
  }

  get cutting(): boolean {
    return this.held && this.current === 'laser';
  }

  cycle(by: number): void {
    const n = TOOLS.length;
    this.select(TOOLS[(TOOLS.indexOf(this.current) + by + n) % n]!);
  }

  select(tool: Tool): void {
    this.release();
    this.current = tool;
  }

  release(): void {
    this.held = false;
    this.lastDir = null;
    this.cutDebt = 0;
    this.sim.beam = null;
  }

  /** Call every step with the trigger state. `blocked` marks cells the builder must leave free. */
  update(dt: number, trigger: boolean, aim: Aim, blocked?: (x: number, y: number, z: number) => boolean): void {
    this.cooldown = Math.max(0, this.cooldown - dt);
    if (!trigger) {
      if (this.held) this.release();
      return;
    }
    const pressed = !this.held;
    this.held = true;
    const { sim } = this;

    switch (this.current) {
      case 'rocket':
        if (this.cooldown > 0) return;
        this.cooldown = ROCKET_COOLDOWN;
        sim.launchRocket(aim.muzzle, towards(aim, sim));
        return;
      case 'c4':
        if (pressed) sim.stickCharge(aim.origin, aim.dir);
        return;
      case 'laser': {
        // Sweep between the last aim and this one, so that fast turns leave a continuous trench.
        this.cutDebt = Math.min(MAX_CUTS_PER_STEP, this.cutDebt + dt * CUTS_PER_SECOND);
        const from = this.lastDir ?? aim.dir;
        const cuts = Math.max(1, Math.floor(this.cutDebt));
        for (let k = 1; k <= cuts; k++) sim.cut(aim.muzzle, aim.origin, blend(from, aim.dir, k / cuts));
        this.cutDebt = Math.max(0, this.cutDebt - cuts);
        this.lastDir = aim.dir;
        return;
      }
      case 'build':
      case 'chisel': {
        if (this.cooldown > 0) return;
        if (!pressed && this.lastDir !== null && dot(this.lastDir, aim.dir) > STROKE_COS) return;
        const erase = this.current === 'chisel';
        const target = sim.brushTarget(aim.origin, aim.dir, erase);
        if (target === null) return;
        this.cooldown = STROKE_SECONDS;
        this.lastDir = aim.dir;
        if (erase) sim.chisel(target, this.radius, this.shape);
        else sim.build(target, this.radius, this.shape, this.material, blocked);
      }
    }
  }
}

const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

function normalize(v: Vec3): Vec3 {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}

const blend = (a: Vec3, b: Vec3, t: number): Vec3 =>
  normalize([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]);

/** Direction from the muzzle to whatever is under the crosshair. */
function towards(aim: Aim, sim: Sim): Vec3 {
  const reach = sim.aimDistance(aim.origin, aim.dir);
  return normalize([
    aim.origin[0] + aim.dir[0] * reach - aim.muzzle[0],
    aim.origin[1] + aim.dir[1] * reach - aim.muzzle[1],
    aim.origin[2] + aim.dir[2] * reach - aim.muzzle[2],
  ]);
}
