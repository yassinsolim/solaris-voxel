import type { Vec3 } from './core/raycast';
import type { View } from './renderer/renderer';

const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** View basis for yaw 0 looking along -z; `roll` tilts it, for camera shake. */
export function viewFrom(eye: Vec3, yaw: number, pitch: number, roll: number, fov: number): View {
  const cp = Math.cos(pitch), sy = Math.sin(yaw), cy = Math.cos(yaw);
  const forward: Vec3 = [-sy * cp, Math.sin(pitch), -cy * cp];
  const level: Vec3 = [cy, 0, -sy];
  const upright = cross(level, forward);
  const c = Math.cos(roll), s = Math.sin(roll);
  const right = level.map((v, k) => v * c + upright[k]! * s) as Vec3;
  return { eye, right, up: cross(right, forward), forward, fov };
}

/** Direction through a point of the picture, in -1..1 with y up. */
export function rayThrough(view: View, x: number, y: number, aspect: number): Vec3 {
  const ty = Math.tan(view.fov / 2) * y, tx = Math.tan(view.fov / 2) * aspect * x;
  const d = view.forward.map((f, k) => f + view.right[k]! * tx + view.up[k]! * ty) as Vec3;
  const l = Math.hypot(...d);
  return [d[0] / l, d[1] / l, d[2] / l];
}

export class OrbitCamera {
  target: Vec3 = [64, 20, 64];
  yaw = 0;
  /** Height of the camera above the target's horizon, in radians. */
  pitch = 0.4;
  distance = 120;

  rotate(dx: number, dy: number): void {
    this.yaw -= dx;
    this.pitch = Math.max(-0.35, Math.min(1.5, this.pitch + dy));
  }

  zoom(factor: number): void {
    this.distance = Math.max(8, Math.min(260, this.distance * factor));
  }

  /** Moves the target in the ground plane, and up. */
  pan(right: number, forward: number, up: number): void {
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw);
    const clamp = (v: number, hi: number): number => Math.max(0, Math.min(hi, v));
    this.target = [
      clamp(this.target[0] + c * right - s * forward, 128),
      clamp(this.target[1] + up, 64),
      clamp(this.target[2] - s * right - c * forward, 128),
    ];
  }

  get eye(): Vec3 {
    const cp = Math.cos(this.pitch);
    return [
      this.target[0] + Math.sin(this.yaw) * cp * this.distance,
      Math.max(3.5, this.target[1] + Math.sin(this.pitch) * this.distance),
      this.target[2] + Math.cos(this.yaw) * cp * this.distance,
    ];
  }

  /** Pitch of the line of sight, which differs from `pitch` when the ground stops the camera. */
  get viewPitch(): number {
    const flat = Math.cos(this.pitch) * this.distance;
    return -Math.atan2(this.eye[1] - this.target[1], flat);
  }
}
