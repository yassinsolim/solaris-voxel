/** Voxel materials. One table drives the shader, the physics and the .vox palette. */

export const M = {
  AIR: 0,
  CONCRETE: 1,
  BRICK: 2,
  SANDSTONE: 3,
  WOOD: 4,
  STEEL: 5,
  GOLD: 6,
  GLASS: 7,
  WATER: 8,
  BARREL: 9,
  NEON_CYAN: 10,
  NEON_MAGENTA: 11,
  NEON_AMBER: 12,
  CHARCOAL: 13,
  ASPHALT: 14,
  FOLIAGE: 15,
  TERRACOTTA: 16,
  MARBLE: 17,
  MOLTEN: 18,
  CHROME: 19,
  LAMP: 20,
  PAINT_BLUE: 21,
  PAINT_YELLOW: 22,
  PAINT_TEAL: 23,
  ROCK: 24,
  PANEL: 25,
  BLOSSOM: 26,
  PAINT_RED: 27,
  FIRE: 28,
} as const;

export type MaterialId = (typeof M)[keyof typeof M];

/** Surface patterns; the numbers match `pattern()` in the trace shader. */
export const Pattern = { NOISE: 0, BRICK: 1, WOOD: 2, MASONRY: 3, PANELS: 4, RIBBED: 5, BARREL: 6, LEAVES: 7 } as const;

export interface Material {
  name: string;
  /** Linear-light base colour. */
  color: readonly [number, number, number];
  /** Emitted radiance as a multiple of `color`. */
  emission: number;
  /** Reflectance at normal incidence. */
  f0: number;
  pattern: number;
  /** Per-voxel brightness variation. */
  variation: number;
  /** Multiplier on the blast radius: below 1 resists, above 1 shatters. */
  blast: number;
}

const mat = (
  name: string,
  color: readonly [number, number, number],
  extra: Partial<Omit<Material, 'name' | 'color'>> = {},
): Material => ({ name, color, emission: 0, f0: 0, pattern: Pattern.NOISE, variation: 0.12, blast: 1, ...extra });

/** Indexed by material id. */
export const MATERIALS: readonly Material[] = [
  mat('Air', [0, 0, 0]),
  mat('Concrete', [0.42, 0.41, 0.39], { pattern: Pattern.PANELS, variation: 0.1, blast: 0.9 }),
  mat('Red Brick', [0.4, 0.115, 0.07], { pattern: Pattern.BRICK, variation: 0.3 }),
  mat('Sandstone', [0.68, 0.47, 0.25], { pattern: Pattern.MASONRY, variation: 0.16 }),
  mat('Wood', [0.33, 0.17, 0.07], { pattern: Pattern.WOOD, variation: 0.25, blast: 1.15 }),
  mat('Steel', [0.3, 0.33, 0.37], { pattern: Pattern.RIBBED, f0: 0.28, variation: 0.08, blast: 0.72 }),
  mat('Gold', [1.0, 0.62, 0.2], { f0: 0.85, variation: 0.05, blast: 0.8 }),
  mat('Glass', [0.62, 0.85, 0.88], { f0: 0.1, variation: 0, blast: 1.4 }),
  mat('Water', [0.03, 0.2, 0.24], { f0: 0.05, variation: 0, blast: 0.8 }),
  mat('Explosive Barrel', [0.62, 0.035, 0.02], { pattern: Pattern.BARREL, f0: 0.05, variation: 0.06 }),
  mat('Neon Cyan', [0.02, 0.72, 1.0], { emission: 3.4, variation: 0, blast: 1.2 }),
  mat('Neon Magenta', [1.0, 0.05, 0.5], { emission: 3.4, variation: 0, blast: 1.2 }),
  mat('Neon Amber', [1.0, 0.42, 0.04], { emission: 3.2, variation: 0, blast: 1.2 }),
  mat('Charcoal', [0.035, 0.03, 0.028], { variation: 0.5 }),
  mat('Asphalt', [0.055, 0.058, 0.068], { variation: 0.3, blast: 0.85 }),
  mat('Foliage', [0.09, 0.24, 0.045], { pattern: Pattern.LEAVES, variation: 0.5, blast: 1.2 }),
  mat('Terracotta', [0.56, 0.17, 0.065], { pattern: Pattern.WOOD, variation: 0.24 }),
  mat('Marble', [0.78, 0.75, 0.7], { pattern: Pattern.MASONRY, variation: 0.07, f0: 0.03 }),
  mat('Molten', [1.0, 0.25, 0.03], { emission: 5, variation: 0.3 }),
  mat('Chrome', [0.86, 0.9, 0.95], { f0: 0.9, variation: 0, blast: 0.8 }),
  mat('Lamp', [1.0, 0.66, 0.34], { emission: 1.5, variation: 0.2, blast: 1.3 }),
  mat('Blue Paint', [0.045, 0.14, 0.38], { pattern: Pattern.RIBBED, variation: 0.08, blast: 0.85 }),
  mat('Yellow Paint', [0.74, 0.42, 0.025], { variation: 0.08, blast: 0.78 }),
  mat('Teal Paint', [0.045, 0.27, 0.25], { pattern: Pattern.RIBBED, variation: 0.08, blast: 0.85 }),
  mat('Rock', [0.23, 0.2, 0.19], { variation: 0.35, blast: 0.9 }),
  mat('Dark Panel', [0.045, 0.05, 0.07], { pattern: Pattern.PANELS, f0: 0.05, variation: 0.1 }),
  mat('Blossom', [0.72, 0.24, 0.36], { pattern: Pattern.LEAVES, variation: 0.35, blast: 1.2 }),
  mat('Red Paint', [0.43, 0.075, 0.04], { pattern: Pattern.RIBBED, variation: 0.08, blast: 0.85 }),
  mat('Fire', [1.0, 0.3, 0.035], { emission: 2.6, variation: 0.25, blast: 1.15 }),
];

/** What the builder brush offers, in palette order. */
export const BRUSH_MATERIALS: readonly MaterialId[] = [
  M.CONCRETE, M.BRICK, M.SANDSTONE, M.WOOD, M.STEEL, M.GOLD,
  M.GLASS, M.WATER, M.BARREL, M.NEON_CYAN, M.NEON_MAGENTA, M.NEON_AMBER,
];

const flags = (ids: readonly number[]): Uint8Array => {
  const table = new Uint8Array(256);
  for (const id of ids) table[id] = 1;
  return table;
};

export const IS_EMISSIVE = flags(MATERIALS.flatMap((m, id) => (m.emission > 0 ? [id] : [])));

/** Blocks light in the coarse light volume. */
export const BLOCKS_LIGHT = flags(
  MATERIALS.flatMap((m, id) => (id !== M.AIR && id !== M.GLASS && id !== M.WATER && m.emission === 0 ? [id] : [])),
);

/** Turned to charcoal at the rim of a blast. */
export const SCORCHES = flags(
  MATERIALS.flatMap((m, id) =>
    id === M.AIR || id === M.GLASS || id === M.WATER || id === M.BARREL || m.emission > 0 || m.f0 > 0.5 ? [] : [id],
  ),
);

/** Materials light passes through, as the bit mask the shaders and `raycast` take. */
export const CLEAR_MASK = (1 << M.GLASS) | (1 << M.WATER);

/** Linear component to an 8-bit sRGB one. */
export function toSrgb8(c: number): number {
  const v = c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
  return Math.round(Math.min(1, Math.max(0, v)) * 255);
}
