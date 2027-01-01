export const SCALES = { auto: 0, '100': 1, '75': 0.75, '50': 0.5 } as const;
export type ScaleMode = keyof typeof SCALES;

const STEPS = [1, 0.85, 0.72, 0.6, 0.5, 0.42, 0.35] as const;
const WINDOW_MS = 700;
/** Slower than about 52 FPS steps down; a display running at 60 stays just under this. */
const SLOW_MS = 19.2;
/** Anything up to this counts as holding 60, and may try the next step up. */
const FAST_MS = 17.4;

/**
 * Picks the render scale from frame times. A step up that fails is not tried again for a while, and each failure
 * doubles the wait, so the picture does not pump between two sizes.
 */
export class AutoScale {
  private step = 1;
  private sum = 0;
  private frames = 0;
  private calm = 0;
  private patience = 2500;

  get scale(): number {
    return STEPS[this.step]!;
  }

  reset(): void {
    this.sum = 0;
    this.frames = 0;
    this.calm = 0;
  }

  /** Feeds one frame time and returns the scale to use next. */
  feed(ms: number): number {
    // A hidden tab or a stall says nothing about rendering cost.
    if (ms > 250) return this.scale;
    this.sum += ms;
    this.frames++;
    if (this.sum < WINDOW_MS || this.frames < 6) return this.scale;
    const mean = this.sum / this.frames;
    const elapsed = this.sum;
    this.sum = 0;
    this.frames = 0;

    if (mean > SLOW_MS) {
      if (this.step < STEPS.length - 1) this.step += mean > SLOW_MS * 2 && this.step < STEPS.length - 2 ? 2 : 1;
      if (this.calm < 4000) this.patience = Math.min(60_000, this.patience * 2);
      this.calm = 0;
    } else if (mean <= FAST_MS) {
      this.calm += elapsed;
      if (this.calm >= this.patience && this.step > 0) {
        this.step--;
        this.calm = 0;
      }
    }
    return this.scale;
  }
}
