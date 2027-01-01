import type { CameraMode } from './ui/hud';

const CLICK_SLOP = 6;
/** A press held this long without moving starts a continuous tool instead of an orbit. */
const HOLD_MS = 170;

export interface ControlHandlers {
  mode(): CameraMode;
  /** Whether the current tool works for as long as it is held. */
  continuous(): boolean;
  orbit(dx: number, dy: number): void;
  pan(dx: number, dy: number): void;
  zoom(factor: number): void;
  look(dx: number, dy: number): void;
  cycleTool(by: number): void;
  secondary(): void;
  key(code: string): void;
  gesture(): void;
  lockChanged(locked: boolean): void;
}

interface Press {
  id: number;
  button: number;
  startX: number;
  startY: number;
  moved: boolean;
  firing: boolean;
  hold: number;
}

/** Mouse, touch and keyboard, for both cameras. */
export class Controls {
  /** Pointer position in the picture, -1..1 with y up. */
  pointer = { x: 0, y: 0 };
  locked = false;
  readonly keys = new Set<string>();

  private readonly canvas: HTMLCanvasElement;
  private readonly on: ControlHandlers;
  private press: Press | null = null;
  private readonly touches = new Map<number, { x: number; y: number }>();
  private clicks = 0;
  private clickDown = false;
  private lockedTrigger = false;

  constructor(canvas: HTMLCanvasElement, handlers: ControlHandlers) {
    this.canvas = canvas;
    this.on = handlers;
    canvas.addEventListener('pointerdown', (e) => this.down(e));
    canvas.addEventListener('pointermove', (e) => this.move(e));
    canvas.addEventListener('pointerup', (e) => this.up(e, false));
    canvas.addEventListener('pointercancel', (e) => this.up(e, true));
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('wheel', (e) => this.wheel(e), { passive: false });
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === canvas;
      this.lockedTrigger = false;
      handlers.lockChanged(this.locked);
    });
    addEventListener('keydown', (e) => this.keydown(e));
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => {
      this.keys.clear();
      this.lockedTrigger = false;
      this.cancelPress();
    });
  }

  /** The trigger for this frame. A click that came and went between frames still counts once. */
  takeTrigger(): boolean {
    if (this.clickDown) {
      // Let go for one frame, or a second click right behind would look like the same long press.
      this.clickDown = false;
      return false;
    }
    if (this.clicks > 0) {
      this.clicks--;
      this.clickDown = true;
      return true;
    }
    return this.lockedTrigger || this.press?.firing === true;
  }

  axis(negative: string, positive: string): number {
    return (this.keys.has(positive) ? 1 : 0) - (this.keys.has(negative) ? 1 : 0);
  }

  releaseLock(): void {
    if (this.locked) document.exitPointerLock();
  }

  private down(e: PointerEvent): void {
    this.on.gesture();
    this.canvas.focus({ preventScroll: true });
    if (this.locked) {
      if (e.button === 0) {
        this.lockedTrigger = true;
        this.clicks++;
      } else if (e.button === 2) this.on.secondary();
      return;
    }
    this.place(e);
    this.canvas.setPointerCapture(e.pointerId);
    if (e.pointerType === 'touch') {
      this.touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.touches.size > 1) {
        this.cancelPress();
        return;
      }
    }
    if (this.press !== null) return;
    const press: Press = {
      id: e.pointerId, button: e.button, startX: e.clientX, startY: e.clientY, moved: false, firing: false, hold: 0,
    };
    if (e.button === 0 && this.on.mode() === 'orbit' && this.on.continuous()) {
      press.hold = window.setTimeout(() => {
        if (!press.moved) press.firing = true;
      }, HOLD_MS);
    }
    this.press = press;
  }

  private move(e: PointerEvent): void {
    if (this.locked) {
      // With the pointer locked, the buttons that go down after the first arrive as moves.
      this.lockedTrigger = (e.buttons & 1) !== 0;
      if (e.button === 2 && (e.buttons & 2) !== 0) this.on.secondary();
      this.on.look(e.movementX, e.movementY);
      return;
    }
    const last = this.touches.get(e.pointerId);
    if (last !== undefined && this.touches.size === 2) {
      this.pinch(e, last);
      return;
    }
    const dx = e.clientX - (last?.x ?? this.lastX), dy = e.clientY - (last?.y ?? this.lastY);
    if (last !== undefined) this.touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    this.place(e);
    const p = this.press;
    if (p === null || p.id !== e.pointerId || p.firing) return;
    if (!p.moved) {
      if (Math.hypot(e.clientX - p.startX, e.clientY - p.startY) < CLICK_SLOP) return;
      p.moved = true;
      clearTimeout(p.hold);
    }
    if (this.on.mode() === 'fly') this.on.look(dx, dy);
    else if (p.button === 0) this.on.orbit(dx, dy);
    else this.on.pan(dx, dy);
  }

  private up(e: PointerEvent, cancelled: boolean): void {
    this.lockedTrigger = false;
    this.touches.delete(e.pointerId);
    const p = this.press;
    if (p === null || p.id !== e.pointerId) return;
    this.cancelPress();
    if (cancelled || p.moved || p.firing) return;
    if (this.on.mode() === 'fly') {
      // Touch screens have no pointer lock: there a tap fires at the crosshair.
      if (e.pointerType === 'mouse') void this.lock();
      else this.clicks++;
    } else if (p.button === 0) this.clicks++;
    else if (p.button === 2) this.on.secondary();
  }

  private async lock(): Promise<void> {
    try {
      await this.canvas.requestPointerLock();
    } catch {
      // Refused, for instance right after Escape. Dragging still looks around, and the next click asks again.
    }
  }

  private pinch(e: PointerEvent, last: { x: number; y: number }): void {
    const other = [...this.touches].find(([id]) => id !== e.pointerId)![1];
    const before = Math.hypot(last.x - other.x, last.y - other.y);
    const after = Math.hypot(e.clientX - other.x, e.clientY - other.y);
    if (after > 0) this.on.zoom(before / after);
    this.on.pan((e.clientX - last.x) / 2, (e.clientY - last.y) / 2);
    this.touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
  }

  private wheel(e: WheelEvent): void {
    e.preventDefault();
    if (this.on.mode() === 'fly') this.on.cycleTool(Math.sign(e.deltaY));
    else this.on.zoom(Math.exp(Math.max(-60, Math.min(60, e.deltaY)) * 0.002));
  }

  private keydown(e: KeyboardEvent): void {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const onButton = e.target instanceof HTMLButtonElement && (e.code === 'Space' || e.code === 'Enter');
    if (onButton) return;
    if (e.code === 'Space') e.preventDefault();
    this.keys.add(e.code);
    if (e.repeat) return;
    this.on.gesture();
    this.on.key(e.code);
  }

  private cancelPress(): void {
    if (this.press === null) return;
    clearTimeout(this.press.hold);
    this.press = null;
  }

  private lastX = 0;
  private lastY = 0;

  private place(e: PointerEvent): void {
    this.lastX = e.clientX;
    this.lastY = e.clientY;
    const r = this.canvas.getBoundingClientRect();
    this.pointer = { x: ((e.clientX - r.left) / r.width) * 2 - 1, y: 1 - ((e.clientY - r.top) / r.height) * 2 };
  }
}
