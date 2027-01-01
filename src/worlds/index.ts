import type { Vec3 } from '../core/raycast';
import type { Anchor } from '../sim/structure';
import { bridgeCanyon } from './bridge';
import { citadel } from './citadel';
import { neonAlley } from './neon';
import { glassPlaza } from './plaza';
import { skySanctuary } from './sanctuary';
import { teardownYard } from './yard';

export interface World {
  id: string;
  name: string;
  build(): { data: Uint8Array; anchors: readonly Anchor[] };
  /** Starting position of the light slider: 0 day, 0.5 golden hour, 1 night. */
  light: number;
  /** Compass direction of the sun in radians, from +x towards +z. */
  azimuth: number;
  /** Ground beyond the map. */
  ground: { color: Vec3; reflect: number; water: boolean };
  /** Rain streaks, ripples and wet surfaces. */
  rain: boolean;
  /** `sway` is how far the camera drifts either way until the first input, in radians. */
  orbit: { target: Vec3; yaw: number; pitch: number; distance: number; sway: number };
  spawn: { eye: Vec3; yaw: number; pitch: number };
}

export const WORLDS: readonly World[] = [
  {
    id: 'neon',
    name: 'Neon Rain Alley',
    build: () => ({ data: neonAlley(), anchors: [] }),
    light: 1,
    azimuth: 2.2,
    ground: { color: [0.03, 0.032, 0.04], reflect: 0.5, water: false },
    rain: true,
    orbit: { target: [64, 20, 66], yaw: 0.06, pitch: 0.2, distance: 92, sway: 0.1 },
    spawn: { eye: [64, 7.9, 120], yaw: 0, pitch: 0.12 },
  },
  {
    id: 'citadel',
    name: 'Mediterranean Citadel',
    build: () => ({ data: citadel(), anchors: [] }),
    light: 0.42,
    azimuth: 0.75,
    ground: { color: [0.015, 0.14, 0.18], reflect: 1, water: true },
    rain: false,
    orbit: { target: [64, 14, 64], yaw: 0.55, pitch: 0.5, distance: 130, sway: 0.5 },
    spawn: { eye: [64, 11.9, 104], yaw: 0, pitch: 0.05 },
  },
  {
    id: 'yard',
    name: 'Industrial Teardown Yard',
    build: () => ({ data: teardownYard(), anchors: [] }),
    light: 0.08,
    azimuth: 0.9,
    ground: { color: [0.24, 0.21, 0.17], reflect: 0, water: false },
    rain: false,
    orbit: { target: [62, 18, 62], yaw: 0.72, pitch: 0.42, distance: 132, sway: 0.5 },
    spawn: { eye: [60, 7.9, 96], yaw: 0.1, pitch: 0.08 },
  },
  {
    id: 'sanctuary',
    name: 'Floating Sky Sanctuary',
    build: skySanctuary,
    light: 0.56,
    azimuth: -1.0,
    ground: { color: [0.02, 0.1, 0.14], reflect: 1, water: true },
    rain: false,
    orbit: { target: [64, 30, 64], yaw: 0.5, pitch: 0.16, distance: 132, sway: 0.5 },
    spawn: { eye: [64, 36.9, 100], yaw: 0, pitch: 0.1 },
  },
  {
    id: 'bridge',
    name: 'Suspension Bridge Canyon',
    build: () => ({ data: bridgeCanyon(), anchors: [] }),
    light: 0.36,
    azimuth: 1.15,
    ground: { color: [0.02, 0.1, 0.12], reflect: 1, water: true },
    rain: false,
    orbit: { target: [64, 27, 64], yaw: 0.42, pitch: 0.3, distance: 124, sway: 0.4 },
    spawn: { eye: [8, 37.9, 62], yaw: -1.57, pitch: 0.05 },
  },
  {
    id: 'plaza',
    name: 'Glass Skyscraper Plaza',
    build: () => ({ data: glassPlaza(), anchors: [] }),
    light: 0.44,
    azimuth: 1.1,
    ground: { color: [0.1, 0.1, 0.11], reflect: 0, water: false },
    rain: false,
    orbit: { target: [64, 25, 62], yaw: 0.5, pitch: 0.3, distance: 136, sway: 0.5 },
    spawn: { eye: [64, 7.9, 122], yaw: 0, pitch: 0.15 },
  },
];
