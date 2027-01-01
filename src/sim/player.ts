import { M } from '../core/materials';
import { groundHeight, type VoxelGrid } from '../core/grid';
import type { Vec3 } from '../core/raycast';

const HALF_WIDTH = 0.9;
const HEIGHT = 5.4;
export const EYE_HEIGHT = 4.9;
const WALK_SPEED = 21;
const FLY_SPEED = 38;
const SPRINT = 1.75;
const JUMP_SPEED = 21;
const GRAVITY = 52;
/** Ledges up to this high are walked up without a jump. */
const STEP_HEIGHT = 2;

export interface MoveInput {
  /** -1..1 along the view and to its right. */
  forward: number;
  right: number;
  up: boolean;
  down: boolean;
}

/** First-person body: free flight, or walking when gravity is on. Both collide with the world. */
export class Player {
  /** Feet, centred. */
  position: Vec3 = [64, 20, 64];
  velocity: Vec3 = [0, 0, 0];
  yaw = 0;
  pitch = 0;
  gravity = false;
  grounded = false;

  get eye(): Vec3 {
    return [this.position[0], this.position[1] + EYE_HEIGHT, this.position[2]];
  }

  place(eye: Vec3, yaw: number, pitch: number): void {
    this.position = [eye[0], eye[1] - EYE_HEIGHT, eye[2]];
    this.velocity = [0, 0, 0];
    this.yaw = yaw;
    this.pitch = pitch;
  }

  look(dx: number, dy: number): void {
    this.yaw -= dx;
    this.pitch = Math.max(-1.54, Math.min(1.54, this.pitch - dy));
  }

  /** Whether the voxel at these coordinates overlaps the body. */
  overlaps(x: number, y: number, z: number): boolean {
    const [px, py, pz] = this.position;
    return (
      x + 1 > px - HALF_WIDTH && x < px + HALF_WIDTH &&
      z + 1 > pz - HALF_WIDTH && z < pz + HALF_WIDTH &&
      y + 1 > py && y < py + HEIGHT
    );
  }

  step(grid: VoxelGrid, input: MoveInput, dt: number): void {
    const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
    // In flight, forward follows the pitch of the view.
    const flat = this.gravity ? 1 : Math.cos(this.pitch);
    let wx = -sin * flat * input.forward + cos * input.right;
    let wz = -cos * flat * input.forward - sin * input.right;
    let wy = 0;
    if (!this.gravity) wy = Math.sin(this.pitch) * input.forward + (input.up ? 1 : 0) - (input.down ? 1 : 0);
    const length = Math.hypot(wx, wy, wz);
    const speed = this.gravity ? WALK_SPEED * (input.down ? SPRINT : 1) : FLY_SPEED;
    const scale = length > 1 ? speed / length : speed;
    wx *= scale;
    wy *= scale;
    wz *= scale;

    const blend = 1 - Math.exp(-(this.gravity && !this.grounded ? 4 : 11) * dt);
    const v = this.velocity;
    v[0] += (wx - v[0]) * blend;
    v[2] += (wz - v[2]) * blend;
    if (this.gravity) {
      if (this.grounded && input.up) v[1] = JUMP_SPEED;
      else v[1] = Math.max(-90, v[1] - GRAVITY * dt);
    } else {
      v[1] += (wy - v[1]) * blend;
    }

    const wasGrounded = this.grounded;
    this.grounded = false;
    const travel = Math.max(Math.abs(v[0]), Math.abs(v[1]), Math.abs(v[2])) * dt;
    const parts = Math.max(1, Math.ceil(travel / 0.4));
    for (let k = 0; k < parts; k++) {
      this.slide(grid, 0, (v[0] * dt) / parts, wasGrounded);
      this.slide(grid, 2, (v[2] * dt) / parts, wasGrounded);
      this.slide(grid, 1, (v[1] * dt) / parts, false);
    }
  }

  private slide(grid: VoxelGrid, axis: 0 | 1 | 2, delta: number, canClimb: boolean): void {
    if (delta === 0) return;
    const p = this.position;
    const before = p[axis];
    const wasStuck = this.collides(grid);
    p[axis] += delta;
    // Something was built or fell on the player: let them move out.
    if (wasStuck || !this.collides(grid)) return;
    if (canClimb && this.gravity) {
      const y = p[1];
      for (let up = 1; up <= STEP_HEIGHT; up++) {
        p[1] = Math.floor(y + 1e-3) + up;
        if (!this.collides(grid)) return;
      }
      p[1] = y;
    }
    p[axis] = before;
    if (axis === 1 && delta < 0) {
      this.grounded = true;
      // Settle on the surface rather than a fraction above it.
      p[1] = Math.floor(before + 1e-3);
      if (this.collides(grid)) p[1] = before;
    }
    this.velocity[axis] = 0;
  }

  private collides(grid: VoxelGrid): boolean {
    const [px, py, pz] = this.position;
    if (py < groundHeight(px, pz)) return true;
    for (let z = Math.floor(pz - HALF_WIDTH); z <= Math.floor(pz + HALF_WIDTH); z++)
      for (let y = Math.floor(py); y < py + HEIGHT; y++)
        for (let x = Math.floor(px - HALF_WIDTH); x <= Math.floor(px + HALF_WIDTH); x++) {
          const m = grid.get(x, y, z);
          if (m !== 0 && m !== M.WATER) return true;
        }
    return false;
  }
}
