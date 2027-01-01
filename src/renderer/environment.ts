import type { Vec3 } from '../core/raycast';

/** Sky and light for one position of the day-to-night slider. */
export interface Environment {
  /** Towards the sun, or the moon once it has taken over. */
  lightDir: Vec3;
  lightColor: Vec3;
  /** Towards the sun even below the horizon, for the glow in the sky. */
  sunDir: Vec3;
  zenith: Vec3;
  horizon: Vec3;
  /** Colour of the sky around the sun. */
  glow: Vec3;
  ambient: Vec3;
  stars: number;
  exposure: number;
}

interface Key {
  at: number;
  /** Sun elevation in degrees. */
  elevation: number;
  light: Vec3;
  zenith: Vec3;
  horizon: Vec3;
  glow: Vec3;
  ambient: Vec3;
  stars: number;
  exposure: number;
}

const KEYS: readonly Key[] = [
  { at: 0, elevation: 52, light: [3.5, 3.2, 2.75], zenith: [0.13, 0.32, 0.78], horizon: [0.56, 0.72, 0.9], glow: [0.5, 0.42, 0.3],
    ambient: [0.36, 0.46, 0.64], stars: 0, exposure: 0.52 },
  { at: 0.3, elevation: 28, light: [3.6, 2.75, 1.85], zenith: [0.13, 0.29, 0.66], horizon: [0.76, 0.7, 0.66], glow: [0.9, 0.55, 0.25],
    ambient: [0.38, 0.42, 0.54], stars: 0, exposure: 0.54 },
  { at: 0.5, elevation: 15, light: [3.9, 1.9, 0.78], zenith: [0.12, 0.2, 0.46], horizon: [0.95, 0.53, 0.32], glow: [1.5, 0.62, 0.18],
    ambient: [0.42, 0.38, 0.47], stars: 0, exposure: 0.66 },
  { at: 0.64, elevation: 6, light: [3.0, 0.95, 0.34], zenith: [0.09, 0.1, 0.3], horizon: [0.85, 0.31, 0.26], glow: [1.6, 0.42, 0.16],
    ambient: [0.3, 0.24, 0.38], stars: 0.15, exposure: 0.85 },
  { at: 0.78, elevation: -3, light: [0, 0, 0], zenith: [0.03, 0.035, 0.12], horizon: [0.26, 0.11, 0.2], glow: [0.55, 0.14, 0.14],
    ambient: [0.13, 0.12, 0.22], stars: 0.6, exposure: 1 },
  { at: 1, elevation: -18, light: [0.16, 0.24, 0.44], zenith: [0.006, 0.01, 0.032], horizon: [0.045, 0.04, 0.085], glow: [0, 0, 0],
    ambient: [0.055, 0.07, 0.125], stars: 1, exposure: 0.85 },
];

/** Past the key where the sun's light reaches zero, the moon provides it. */
const MOONRISE = 0.78;
const MOON_ELEVATION = 48;

const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
const mix3 = (a: Vec3, b: Vec3, t: number): Vec3 => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];

function direction(elevation: number, azimuth: number): Vec3 {
  const e = (elevation * Math.PI) / 180;
  return [Math.cos(e) * Math.cos(azimuth), Math.sin(e), Math.cos(e) * Math.sin(azimuth)];
}

/** `time` runs from 0 (day) through 0.5 (golden hour) to 1 (night). */
export function environment(time: number, azimuth: number): Environment {
  const t = Math.min(1, Math.max(0, time));
  const k = Math.min(KEYS.length - 2, KEYS.findLastIndex((key) => key.at <= t));
  const a = KEYS[k]!, b = KEYS[k + 1]!;
  const f = (t - a.at) / (b.at - a.at);
  const sunDir = direction(mix(a.elevation, b.elevation, f), azimuth);
  return {
    sunDir,
    lightDir: t < MOONRISE ? sunDir : direction(MOON_ELEVATION, azimuth + 2.4),
    lightColor: mix3(a.light, b.light, f),
    zenith: mix3(a.zenith, b.zenith, f),
    horizon: mix3(a.horizon, b.horizon, f),
    glow: mix3(a.glow, b.glow, f),
    ambient: mix3(a.ambient, b.ambient, f),
    stars: mix(a.stars, b.stars, f),
    exposure: mix(a.exposure, b.exposure, f),
  };
}
