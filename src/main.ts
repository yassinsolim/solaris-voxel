import { Sound } from './audio/sound';
import { OrbitCamera, rayThrough, viewFrom } from './camera';
import { Controls } from './controls';
import type { Vec3 } from './core/raycast';
import { MAX_VOX_BYTES, VoxError, exportVox, importVox } from './export/vox';
import { AutoScale, SCALES, type ScaleMode } from './renderer/autoScale';
import { CubeBatch } from './renderer/cubes';
import { environment } from './renderer/environment';
import { Renderer, type View } from './renderer/renderer';
import { Player } from './sim/player';
import { Sim, type SimEvent } from './sim/sim';
import { TOOLS, Tools, type Aim } from './sim/tools';
import { Hud, type CameraMode } from './ui/hud';
import { WORLDS, type World } from './worlds';
import { importedWorld } from './worlds/imported';

const FOV = (62 * Math.PI) / 180;
const LOOK_SPEED = 0.0022;
const ORBIT_SPEED = 0.006;
const MAX_PIXEL_RATIO = 1.5;
/** Time a frame may spend on recomputing glow after a change. */
const LIGHT_BUDGET_MS = 1.5;

const canvas = document.getElementById('view') as HTMLCanvasElement;
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

const sim = new Sim(Date.now() & 0xffff);
const tools = new Tools(sim);
const player = new Player();
const orbit = new OrbitCamera();
const sound = new Sound();
const cubes = new CubeBatch();
const auto = new AutoScale();

let world: World = WORLDS.find((w) => w.id === location.hash.slice(1)) ?? WORLDS[0]!;
let light = 0;
let mode: CameraMode = 'orbit';
let scaleMode: ScaleMode = 'auto';
/** The camera turns slowly until the first input. */
let idle = !calm;
let drift = 0;
let trauma = 0;
let view: View = viewFrom([0, 0, 0], 0, 0, 0, FOV);

const hud = new Hud({
  world: (k) => loadWorld(WORLDS[k]!),
  tool: (t) => { tools.select(t); refresh(); },
  light: (v) => { light = v; refresh(); },
  camera: setCamera,
  scale: (m) => { scaleMode = m; auto.reset(); refresh(); },
  gravity: toggleGravity,
  mute: toggleMute,
  reset: () => loadWorld(world, true),
  exportVox: saveVox,
  importVox: (file) => void openVox(file),
  floating: toggleFloating,
  detonate,
  material: (id) => { tools.material = id; refresh(); },
  radius: (r) => { tools.radius = r; refresh(); },
  shape: (s) => { tools.shape = s; refresh(); },
});

const controls = new Controls(canvas, {
  mode: () => mode,
  continuous: () => tools.continuous,
  orbit: (dx, dy) => orbit.rotate(dx * ORBIT_SPEED, dy * ORBIT_SPEED),
  pan: (dx, dy) => {
    const k = orbit.distance * 0.0016;
    orbit.pan(-dx * k, 0, dy * k);
  },
  zoom: (f) => { idle = false; orbit.zoom(f); },
  look: (dx, dy) => player.look(dx * LOOK_SPEED, dy * LOOK_SPEED),
  cycleTool: (by) => { tools.cycle(by); refresh(); },
  secondary: detonate,
  gesture: () => { idle = false; sound.unlock(); },
  lockChanged: refresh,
  key: (code) => {
    const digit = /^Digit([1-5])$/.exec(code);
    if (digit !== null) { tools.select(TOOLS[Number(digit[1]) - 1]!); refresh(); }
    else if (code === 'KeyE') detonate();
    else if (code === 'KeyG') toggleGravity();
    else if (code === 'KeyM') toggleMute();
    else if (code === 'KeyR') loadWorld(world, true);
    else if (code === 'KeyF') toggleFloating();
    else if (code === 'KeyC') setCamera(mode === 'orbit' ? 'fly' : 'orbit');
    else if (code === 'KeyH') hud.toggleVisible();
  },
});

function refresh(): void {
  hud.render({
    world: WORLDS.indexOf(world), tool: tools.current, light, camera: mode, locked: controls.locked, scale: scaleMode,
    gravity: player.gravity, muted: sound.muted, material: tools.material, radius: tools.radius, shape: tools.shape,
    charges: sim.charges.length, floating: sim.canFloat ? sim.anchored : null,
  });
}

/** Builds a world from scratch. `keepView` leaves the camera and the light alone. */
function loadWorld(next: World, keepView = false): void {
  world = next;
  const { data, anchors } = world.build();
  tools.release();
  sim.load(data, anchors);
  sound.setRain(world.rain);
  trauma = 0;
  if (!keepView) {
    light = world.light;
    orbit.target = [...world.orbit.target];
    orbit.yaw = world.orbit.yaw;
    orbit.pitch = world.orbit.pitch;
    orbit.distance = world.orbit.distance;
    player.place(world.spawn.eye, world.spawn.yaw, world.spawn.pitch);
    history.replaceState(null, '', `#${world.id}`);
  }
  auto.reset();
  refresh();
}

function setCamera(next: CameraMode): void {
  mode = next;
  idle = false;
  tools.release();
  if (next === 'orbit') controls.releaseLock();
  refresh();
}

function toggleGravity(): void {
  player.gravity = !player.gravity;
  if (player.gravity && mode === 'orbit') setCamera('fly');
  refresh();
}

function toggleMute(): void {
  sound.setMuted(!sound.muted);
  refresh();
}

/** Lets islands that float by design fall, or holds up what is left of them. */
function toggleFloating(): void {
  if (!sim.canFloat) return;
  sim.setAnchored(!sim.anchored);
  refresh();
}

function detonate(): void {
  if (sim.detonate() > 0) refresh();
}

function saveVox(): void {
  const url = URL.createObjectURL(new Blob([exportVox(sim.grid.data)], { type: 'application/octet-stream' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `solaris-${world.id}.vox`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

async function openVox(file: File): Promise<void> {
  try {
    if (file.size > MAX_VOX_BYTES) throw new VoxError('That file is too big. The limit is 16 MB.');
    loadWorld(importedWorld(importVox(new Uint8Array(await file.arrayBuffer())), file.name));
    hud.notice(null);
  } catch (error) {
    if (!(error instanceof VoxError)) throw error;
    hud.warn(error.message);
  }
}

const along = (o: Vec3, d: Vec3, t: number): Vec3 => [o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t];

function aim(): Aim {
  const { eye: origin, right, up, forward } = view;
  const hip = along(along(along(origin, right, 0.9), up, -0.8), forward, 1.6);
  if (mode === 'fly') return { origin, dir: forward, muzzle: hip };
  const dir = rayThrough(view, controls.pointer.x, controls.pointer.y, canvas.clientWidth / canvas.clientHeight);
  // From orbit the camera is far off: a rocket starts part of the way there, so that it lands promptly.
  const muzzle = tools.current === 'rocket' ? along(origin, dir, Math.max(3, sim.aimDistance(origin, dir) - 42)) : hip;
  return { origin, dir, muzzle };
}

function moveCamera(dt: number): void {
  const forward = controls.axis('KeyS', 'KeyW'), right = controls.axis('KeyA', 'KeyD');
  if (mode === 'fly') {
    player.step(sim.grid, { forward, right, up: controls.keys.has('Space'), down: controls.keys.has('ShiftLeft') }, dt);
  } else {
    const k = orbit.distance * 0.6 * dt;
    orbit.pan(right * k, forward * k, controls.axis('ShiftLeft', 'Space') * k);
    if (idle) {
      drift += dt * 0.12;
      orbit.yaw = world.orbit.yaw + Math.sin(drift) * world.orbit.sway;
    }
  }
  trauma = Math.max(0, trauma - dt * 1.5);
  const t = performance.now() / 1000, s = calm ? 0 : trauma * trauma * 0.045;
  const shake = (f: number, phase: number): number => s * (Math.sin(t * f + phase) + Math.sin(t * f * 1.73 + phase * 2));
  view = mode === 'fly'
    ? viewFrom(player.eye, player.yaw + shake(37, 0), player.pitch + shake(41, 2), shake(29, 4), FOV)
    : viewFrom(orbit.eye, orbit.yaw + shake(37, 0) * 0.5, orbit.viewPitch + shake(41, 2) * 0.5, shake(29, 4) * 0.5, FOV * 0.82);
}

function react(events: readonly SimEvent[]): void {
  for (const e of events) {
    const to: Vec3 = [e.x - view.eye[0], e.y - view.eye[1], e.z - view.eye[2]];
    const d = Math.hypot(...to);
    const side = d === 0 ? 0 : (to[0] * view.right[0] + to[1] * view.right[1] + to[2] * view.right[2]) / d;
    sound.play(e, { gain: 1 / (1 + d / 60), pan: side * 0.7 });
    const jolt = e.type === 'explosion' ? e.size / 9 : e.type === 'land' ? Math.min(0.9, e.size / 18) : 0;
    trauma = Math.min(1, trauma + jolt / (1 + (d / 55) ** 2));
  }
}

async function main(): Promise<void> {
  loadWorld(world);
  let renderer = await Renderer.create(canvas);
  hud.notice(null);
  // For the browser console and the benchmark in the README.
  Object.assign(window, { solaris: { sim, orbit, player, upload: () => renderer.lastUpload } });

  let lost = false;
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    lost = true;
    hud.notice('The graphics driver was reset. Restarting…');
  });
  canvas.addEventListener('webglcontextrestored', () => {
    void Renderer.create(canvas).then((fresh) => {
      renderer = fresh;
      sim.grid.load(sim.grid.data.slice());
      lost = false;
      hud.notice(null);
    });
  });

  let last = performance.now();
  let charges = 0;
  let statsAt = 0, frames = 0, statsFrom = last;

  const frame = (now: number): void => {
    requestAnimationFrame(frame);
    if (lost) return;
    const ms = now - last;
    last = now;
    const dt = Math.min(0.1, Math.max(0.001, ms / 1000));

    moveCamera(dt);
    sim.sun = environment(light, world.azimuth).lightDir;
    const aiming = aim();
    const blocked = mode === 'fly' ? (x: number, y: number, z: number) => player.overlaps(x, y, z) : undefined;
    tools.update(dt, controls.takeTrigger(), aiming, blocked);
    sound.setLaser(tools.cutting);
    sim.step(dt);
    react(sim.events);
    sim.events = [];
    if (sim.charges.length !== charges) {
      charges = sim.charges.length;
      refresh();
    }

    const scale = scaleMode === 'auto' ? auto.feed(ms) : SCALES[scaleMode];
    const ratio = Math.min(devicePixelRatio, MAX_PIXEL_RATIO);
    renderer.resize(Math.max(1, Math.round(canvas.clientWidth * ratio)), Math.max(1, Math.round(canvas.clientHeight * ratio)), scale);
    renderer.sync(sim.grid, LIGHT_BUDGET_MS);
    cubes.fill(sim, now / 1000);
    renderer.draw({
      view, world, light, time: now / 1000, flashes: sim.lights, cubes, brush: brushPreview(aiming),
      eyeMaterial: sim.grid.get(Math.floor(view.eye[0]), Math.floor(view.eye[1]), Math.floor(view.eye[2])),
    });

    frames++;
    if (now >= statsAt) {
      const gone = sim.initialVoxels === 0 ? 0 : Math.max(0, 1 - sim.grid.filled / sim.initialVoxels);
      hud.stats((frames * 1000) / Math.max(1, now - statsFrom), sim.grid.filled, gone, renderer.width, renderer.height);
      frames = 0;
      statsFrom = now;
      statsAt = now + 300;
    }
  };
  requestAnimationFrame(frame);
}

function brushPreview(a: Aim): { center: Vec3; radius: number; cube: boolean } | null {
  if (tools.current !== 'build' && tools.current !== 'chisel') return null;
  const c = sim.brushTarget(a.origin, a.dir, tools.current === 'chisel');
  if (c === null) return null;
  return { center: [c[0] + 0.5, c[1] + 0.5, c[2] + 0.5], radius: tools.radius - 0.5, cube: tools.shape === 'cube' };
}

main().catch((error: unknown) => {
  console.error(error);
  hud.notice(error instanceof Error ? error.message : 'The ray tracer could not start.');
});
