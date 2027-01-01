import { BRUSH_MATERIALS, MATERIALS, toSrgb8, type MaterialId } from '../core/materials';
import type { ScaleMode } from '../renderer/autoScale';
import type { BrushShape } from '../sim/sim';
import { TOOLS, type Tool } from '../sim/tools';
import { WORLDS } from '../worlds';

export type CameraMode = 'orbit' | 'fly';

export interface HudActions {
  world(index: number): void;
  tool(tool: Tool): void;
  light(value: number): void;
  camera(mode: CameraMode): void;
  scale(mode: ScaleMode): void;
  gravity(): void;
  mute(): void;
  reset(): void;
  exportVox(): void;
  importVox(file: File): void;
  floating(): void;
  detonate(): void;
  material(id: MaterialId): void;
  radius(value: number): void;
  shape(shape: BrushShape): void;
}

/** What the controls show; the HUD never keeps state of its own. */
export interface HudState {
  /** Index of the built-in world, or -1 for one from a file. */
  world: number;
  tool: Tool;
  light: number;
  camera: CameraMode;
  locked: boolean;
  scale: ScaleMode;
  gravity: boolean;
  muted: boolean;
  material: MaterialId;
  radius: number;
  shape: BrushShape;
  charges: number;
  /** Whether islands hold in the air; null where nothing floats. */
  floating: boolean | null;
}

const TOOL_LABELS: Record<Tool, { name: string; icon: string }> = {
  rocket: { name: 'Rocket', icon: '<path d="M21 3c-6 0-10 3-13 8l5 5c5-3 8-7 8-13zM8 11l-5 1 4 4M13 16l-1 5-4-4M6 18l-3 3"/><circle cx="15.500" cy="8.500" r="1.700"/>' },
  c4: { name: 'C4', icon: '<path d="M3 9h18v11H3zM3 13h18M8 9v11M16 9v11M12 9V5c0-2 4-2 4 0"/>' },
  laser: { name: 'Cutter', icon: '<path d="M3 15l8-8 4 4-8 8zM14 8l3-3M18 12h3M12 4V1M20 20l-6-6"/>' },
  build: { name: 'Build', icon: '<path d="M12 3l8 4.500v9L12 21l-8-4.500v-9zM4 7.500l8 4.500 8-4.500M12 12v9"/>' },
  chisel: { name: 'Chisel', icon: '<path d="M4 20l3-7 4 4zM8 12l4 4 3-3-4-4zM13 8l3 3 5-5-3-3z"/>' },
};

const byId = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;

export class Hud {
  private readonly worldButtons: HTMLButtonElement[];
  private readonly toolButtons = new Map<Tool, HTMLButtonElement>();
  private readonly materialButtons = new Map<MaterialId, HTMLButtonElement>();

  constructor(actions: HudActions) {
    this.worldButtons = WORLDS.map((w, k) => {
      const b = button(w.name, () => actions.world(k));
      byId('worlds').append(b);
      return b;
    });
    TOOLS.forEach((tool, k) => {
      const { name, icon } = TOOL_LABELS[tool];
      const b = button('', () => actions.tool(tool));
      b.dataset.tool = tool;
      b.innerHTML =
        `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.600" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">${icon}</svg>` +
        `<span><kbd>${k + 1}</kbd> ${name}</span>`;
      byId('tools').append(b);
      this.toolButtons.set(tool, b);
    });
    for (const id of BRUSH_MATERIALS) {
      const m = MATERIALS[id]!;
      const b = button('', () => actions.material(id));
      b.title = m.name;
      b.setAttribute('aria-label', m.name);
      const rgb = m.color.map(toSrgb8).join(' ');
      b.style.background = `rgb(${rgb})`;
      if (m.emission > 0) b.style.boxShadow = `0 0 9px rgb(${rgb})`;
      byId('materials').append(b);
      this.materialButtons.set(id, b);
    }

    byId<HTMLInputElement>('light').addEventListener('input', (e) => actions.light(Number((e.target as HTMLInputElement).value)));
    byId<HTMLInputElement>('radius').addEventListener('input', (e) => actions.radius(Number((e.target as HTMLInputElement).value)));
    onSegment('camera', (v) => actions.camera(v as CameraMode));
    onSegment('scale', (v) => actions.scale(v as ScaleMode));
    onSegment('shape', (v) => actions.shape(v as BrushShape));
    byId('gravity').addEventListener('click', actions.gravity);
    byId('mute').addEventListener('click', actions.mute);
    byId('reset').addEventListener('click', actions.reset);
    byId('export').addEventListener('click', actions.exportVox);
    byId('floating').addEventListener('click', actions.floating);
    const picker = byId<HTMLInputElement>('file');
    byId('import').addEventListener('click', () => picker.click());
    picker.addEventListener('change', () => {
      const file = picker.files?.[0];
      // Cleared, so that picking the same file again counts as a change.
      picker.value = '';
      if (file !== undefined) actions.importVox(file);
    });
    acceptDrops(actions.importVox);
    byId('detonate').addEventListener('click', actions.detonate);

    const toggle = byId('panel-toggle');
    if (matchMedia('(max-width: 820px), (max-height: 520px)').matches) toggle.setAttribute('aria-expanded', 'false');
    toggle.addEventListener('click', () => {
      toggle.setAttribute('aria-expanded', String(toggle.getAttribute('aria-expanded') !== 'true'));
    });
    // A clicked button would otherwise keep focus and take the next press of Space.
    byId('hud').addEventListener('pointerup', () => (document.activeElement as HTMLElement | null)?.blur());
  }

  render(s: HudState): void {
    this.worldButtons.forEach((b, k) => b.setAttribute('aria-current', String(k === s.world)));
    for (const [tool, b] of this.toolButtons) b.setAttribute('aria-pressed', String(tool === s.tool));
    for (const [id, b] of this.materialButtons) b.setAttribute('aria-pressed', String(id === s.material));
    byId<HTMLInputElement>('light').value = String(s.light);
    byId('light-name').textContent = s.light < 0.35 ? 'Day' : s.light < 0.72 ? 'Golden hour' : 'Night';
    byId<HTMLInputElement>('radius').value = String(s.radius);
    byId('radius-value').textContent = String(s.radius);
    pressSegment('camera', s.camera);
    pressSegment('scale', s.scale);
    pressSegment('shape', s.shape);
    byId('gravity').setAttribute('aria-pressed', String(s.gravity));
    byId('mute').setAttribute('aria-pressed', String(s.muted));
    byId('floating').hidden = s.floating === null;
    byId('floating').setAttribute('aria-pressed', String(s.floating === true));
    byId('brush').hidden = s.tool !== 'build' && s.tool !== 'chisel';
    byId('materials').hidden = s.tool !== 'build';
    byId('detonate').hidden = s.charges === 0;
    byId('charges').textContent = String(s.charges);
    byId('crosshair').hidden = s.camera !== 'fly';
    byId('hint').textContent = hint(s);
  }

  stats(fps: number, voxels: number, destroyed: number, width: number, height: number): void {
    byId('fps').textContent = String(Math.round(fps));
    byId('voxels').textContent = voxels.toLocaleString('en-US');
    byId('voxels').dataset.count = String(voxels);
    byId('destroyed').textContent = `${(destroyed * 100).toFixed(1)}%`;
    byId('size').textContent = `${width}×${height}`;
  }

  notice(text: string | null): void {
    byId('notice').hidden = text === null;
    byId('notice').textContent = text ?? '';
  }

  /** A notice that goes away by itself. */
  warn(text: string): void {
    this.notice(text);
    setTimeout(() => {
      if (byId('notice').textContent === text) this.notice(null);
    }, 6000);
  }

  toggleVisible(): void {
    byId('hud').hidden = !byId('hud').hidden;
  }
}

/** Takes a file dropped anywhere on the page. */
function acceptDrops(open: (file: File) => void): void {
  const target = byId('drop');
  addEventListener('dragover', (e) => {
    if (e.dataTransfer?.types.includes('Files') !== true) return;
    e.preventDefault();
    target.hidden = false;
  });
  // No related target: the pointer has left the window, not just crossed from one element to the next.
  addEventListener('dragleave', (e) => { if (e.relatedTarget === null) target.hidden = true; });
  addEventListener('drop', (e) => {
    target.hidden = true;
    const file = e.dataTransfer?.files[0];
    if (file === undefined) return;
    e.preventDefault();
    open(file);
  });
}

function hint(s: HudState): string {
  if (s.camera === 'fly' && !s.locked) return 'Click the world to take control. Escape lets go.';
  const move = s.camera === 'fly'
    ? s.gravity ? 'WASD to walk, Space to jump, Shift to run.' : 'WASD to fly, Space and Shift for up and down.'
    : 'Drag to orbit, scroll to zoom.';
  const use: Record<Tool, string> = {
    rocket: 'Click to fire.',
    c4: s.charges > 0 ? 'Click to stick another, right-click or E to detonate.' : 'Click a surface to stick a charge.',
    laser: 'Hold still to cut, then sweep.',
    build: 'Click to place, hold and sweep to paint.',
    chisel: 'Click to carve, hold and sweep to keep carving.',
  };
  return `${use[s.tool]} ${move}`;
}

function button(text: string, onClick: () => void): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = text;
  b.addEventListener('click', onClick);
  return b;
}

function onSegment(id: string, pick: (value: string) => void): void {
  for (const b of byId(id).querySelectorAll('button')) b.addEventListener('click', () => pick(b.dataset.value!));
}

function pressSegment(id: string, value: string): void {
  for (const b of byId(id).querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.value === value));
}
