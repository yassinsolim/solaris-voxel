import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import type { Sim } from '../src/sim/sim';

const SHOTS = process.env.SHOTS_DIR ?? 'shots';
const WORLDS = ['Neon Rain Alley', 'Mediterranean Citadel', 'Industrial Teardown Yard', 'Floating Sky Sanctuary',
  'Suspension Bridge Canyon', 'Glass Skyscraper Plaza'];

const problems: string[] = [];

test.beforeEach(async ({ page }) => {
  problems.length = 0;
  page.on('pageerror', (e) => problems.push(`page: ${e.message}`));
  page.on('console', (m) => {
    // Chromium's own note about the test's screenshots reading the canvas back.
    if (m.text().includes('GPU stall due to ReadPixels')) return;
    if (m.type() === 'error' || m.type() === 'warning') problems.push(`${m.type()}: ${m.text()}`);
  });
});
test.beforeEach(({ page }) => {
  page.on('response', (r) => { if (r.status() >= 400) problems.push(`${r.status()} ${r.url()}`); });
  page.on('requestfailed', (r) => problems.push(`${r.failure()?.errorText} ${r.url()}`));
});
test.afterEach(() => expect(problems).toEqual([]));

async function open(page: Page, world: string): Promise<void> {
  await page.goto(`./#${world}`);
  await expect(page.locator('#notice')).toBeHidden();
  await expect(page.locator('#voxels')).toHaveAttribute('data-count', /^\d{5,}$/);
  if (process.env.GPU !== '1') await page.locator('#scale button', { hasText: '50%' }).click();
}

const voxelCount = async (page: Page): Promise<number> => Number(await page.locator('#voxels').getAttribute('data-count'));

/** Mean and spread of brightness, and the number of distinct colours, of what the page shows with the HUD hidden. */
async function picture(page: Page): Promise<{ mean: number; spread: number; colours: number }> {
  await page.keyboard.press('h');
  const png = (await page.screenshot()).toString('base64');
  await page.keyboard.press('h');
  return page.evaluate(async (data) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const c = new OffscreenCanvas(200, 112), g = c.getContext('2d')!;
    g.drawImage(image, 0, 0, 200, 112);
    const px = g.getImageData(0, 0, 200, 112).data;
    let sum = 0, squares = 0;
    const colours = new Set<number>();
    for (let k = 0; k < px.length; k += 4) {
      const l = (px[k]! + px[k + 1]! + px[k + 2]!) / 3;
      sum += l;
      squares += l * l;
      colours.add((px[k]! >> 3) | ((px[k + 1]! >> 3) << 5) | ((px[k + 2]! >> 3) << 10));
    }
    const n = px.length / 4;
    return { mean: sum / n, spread: Math.sqrt(squares / n - (sum / n) ** 2), colours: colours.size };
  }, png);
}

test('ray traces all six worlds', async ({ page }) => {
  await open(page, 'neon');
  const counts = new Set<number>();
  for (const [k, name] of WORLDS.entries()) {
    await page.getByRole('button', { name, exact: true }).click();
    await expect(page.getByRole('button', { name, exact: true })).toHaveAttribute('aria-current', 'true');
    await expect.poll(async () => { const n = await voxelCount(page); return counts.has(n) ? 0 : n; }).toBeGreaterThan(40_000);
    counts.add(await voxelCount(page));
    await page.waitForTimeout(1200);
    const p = await picture(page);
    expect(p.mean, name).toBeGreaterThan(8);
    expect(p.mean, name).toBeLessThan(235);
    expect(p.spread, name).toBeGreaterThan(12);
    expect(p.colours, name).toBeGreaterThan(150);
    await page.screenshot({ path: `${SHOTS}/${k + 1}-${name.toLowerCase().replaceAll(' ', '-')}.png` });
  }
  await expect(page.locator('#fps')).toHaveText(/^[1-9]\d*$/);
});

test('a rocket fired with a click carves a crater', async ({ page }) => {
  await open(page, 'yard');
  const before = await voxelCount(page);
  const size = page.viewportSize()!;
  await page.mouse.click(size.width / 2, size.height * 0.55);
  await expect.poll(() => voxelCount(page)).toBeLessThan(before - 200);
  await expect(page.locator('#destroyed')).not.toHaveText('0.0%');
  await page.screenshot({ path: `${SHOTS}/7-rocket-crater.png` });
});

test('charges wait for the detonator', async ({ page }) => {
  await open(page, 'citadel');
  const before = await voxelCount(page);
  const { width, height } = page.viewportSize()!;
  await page.keyboard.press('2');
  // Back to back: both clicks have to count even when they reach neighbouring frames.
  await page.mouse.click(width * 0.45, height * 0.55);
  await page.mouse.click(width * 0.55, height * 0.5);
  await expect(page.locator('#charges')).toHaveText('2');
  expect(await voxelCount(page)).toBe(before);
  await page.keyboard.press('e');
  await expect.poll(() => voxelCount(page)).toBeLessThan(before - 300);
  await expect(page.locator('#detonate')).toBeHidden();
  await page.screenshot({ path: `${SHOTS}/8-charges.png` });
});

test('building adds voxels, the chisel takes them away, the cutter melts', async ({ page }) => {
  await open(page, 'yard');
  const { width, height } = page.viewportSize()!;
  let count = await voxelCount(page);
  await page.keyboard.press('4');
  await page.getByRole('button', { name: 'Gold', exact: true }).click();
  await page.mouse.click(width * 0.5, height * 0.6);
  await expect.poll(() => voxelCount(page)).toBeGreaterThan(count);
  count = await voxelCount(page);
  await page.keyboard.press('5');
  await page.mouse.click(width * 0.5, height * 0.6);
  await expect.poll(() => voxelCount(page)).toBeLessThan(count);
  count = await voxelCount(page);
  await page.keyboard.press('3');
  await page.mouse.move(width * 0.4, height * 0.5);
  await page.mouse.down();
  await page.waitForTimeout(500);
  await page.mouse.move(width * 0.55, height * 0.5, { steps: 15 });
  await page.screenshot({ path: `${SHOTS}/9-plasma-cutter.png` });
  await page.mouse.up();
  await expect.poll(() => voxelCount(page)).toBeLessThan(count);
});

test('saves the world as it stands', async ({ page }) => {
  await open(page, 'sanctuary');
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Save .vox' }).click(),
  ]);
  expect(download.suggestedFilename()).toBe('solaris-sanctuary.vox');
  const file = await readFile(await download.path());
  expect(file.toString('latin1', 0, 4)).toBe('VOX ');
  expect(file.readInt32LE(4)).toBe(150);
  // XYZI content starts after the file header, MAIN, SIZE and its own header.
  expect(file.readInt32LE(8 + 12 + 24 + 12)).toBe(await voxelCount(page));
});

test('light slider and first person view change the picture', async ({ page }) => {
  await open(page, 'citadel');
  await page.locator('#light').fill('0');
  await page.waitForTimeout(800);
  const day = await picture(page);
  await page.locator('#light').fill('1');
  await expect(page.locator('#light-name')).toHaveText('Night');
  await page.waitForTimeout(800);
  const night = await picture(page);
  expect(day.mean).toBeGreaterThan(night.mean + 25);

  await page.locator('#light').fill('0.5');
  await page.getByRole('button', { name: 'First person' }).click();
  await expect(page.locator('#crosshair')).toBeVisible();
  await page.waitForTimeout(800);
  expect((await picture(page)).spread).toBeGreaterThan(8);
  await page.screenshot({ path: `${SHOTS}/10-first-person.png` });
});

/** Runs in the page with the live simulation, for blasts that have to land on an exact voxel. */
const inSim = <T, A>(page: Page, fn: (sim: Sim, arg: A) => T, arg: A): Promise<T> =>
  page.evaluate(`(${fn.toString()})(window.solaris.sim, ${JSON.stringify(arg)})`) as Promise<T>;

const blast = (page: Page, at: [number, number, number, number][]): Promise<void> =>
  inSim(page, (sim, list) => { for (const [x, y, z, r] of list) sim.explode(x, y, z, r); }, at);

const WATER = 8, WOOD = 4, FIRE = 28;
const material = (page: Page, m: number, below = 64): Promise<number> =>
  inSim(page, (sim, [id, top]) => {
    let n = 0;
    sim.grid.data.forEach((v, i) => { if (v === id && ((i >> 7) & 63) < top!) n++; });
    return n;
  }, [m, below]);
const deck = (page: Page): Promise<number> => inSim(page, (sim) => {
  let n = 0;
  for (let x = 32; x <= 95; x++) if (sim.grid.get(x, 30, 64) !== 0) n++;
  return n;
}, null);

test('the bridge stands on one tower and falls into the river without any', async ({ page }) => {
  await open(page, 'bridge');
  expect(await deck(page)).toBe(64);
  await blast(page, [[44, 12, 55, 9], [44, 12, 73, 9]]);
  await expect.poll(() => inSim(page, (sim) => sim.particles.liveDebris, null)).toBeGreaterThan(0);
  await page.waitForTimeout(600);
  expect(await deck(page)).toBe(64);
  await blast(page, [[85, 12, 55, 9], [85, 12, 73, 9]]);
  await expect.poll(() => inSim(page, (sim) => sim.structure.bodies.length, null), { intervals: [20] }).toBeGreaterThan(0);
  await page.waitForTimeout(350);
  await page.screenshot({ path: `${SHOTS}/11-bridge-falling.png` });
  await expect.poll(() => deck(page)).toBe(0);
  await expect.poll(() => inSim(page, (sim) => sim.structure.bodies.length + sim.structure.rubble.count, null)).toBe(0);
  await page.screenshot({ path: `${SHOTS}/12-bridge-in-the-river.png` });
});

test('the skyscraper comes down when its columns and core are blown', async ({ page }) => {
  await open(page, 'plaza');
  const before = await voxelCount(page);
  const at: [number, number, number, number][] = [];
  for (const x of [46, 63, 81]) for (const z of [28, 45, 63]) at.push([x, 7, z, 8]);
  await blast(page, at);
  await expect.poll(() => inSim(page, (sim) => Math.max(0, ...sim.structure.bodies.map((b) => b.count)), null), { intervals: [20] })
    .toBeGreaterThan(10_000);
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${SHOTS}/13-skyscraper-falling.png` });
  await expect.poll(() => inSim(page, (sim) => sim.structure.bodies.length, null)).toBe(0);
  await expect.poll(() => voxelCount(page)).toBeLessThan(before - 3000);
  await page.screenshot({ path: `${SHOTS}/14-skyscraper-rubble.png` });
});

test('a breached roof tank floods the plaza', async ({ page }) => {
  await open(page, 'plaza');
  const streets = await material(page, WATER, 12);
  await blast(page, [[74, 60, 65, 5]]);
  await expect.poll(() => material(page, WATER, 12)).toBeGreaterThan(streets + 100);
  await page.screenshot({ path: `${SHOTS}/15-water-spill.png` });
  await expect.poll(() => inSim(page, (sim) => sim.fluid.active, null)).toBe(0);
});

test('a blast sets the market roof on fire, and water puts it out', async ({ page }) => {
  await open(page, 'plaza');
  await page.locator('#light').fill('0.85');
  const wood = await material(page, WOOD);
  await blast(page, [[18, 17, 44, 5]]);
  const first = await material(page, FIRE);
  expect(first).toBeGreaterThan(10);
  await expect.poll(() => material(page, FIRE)).toBeGreaterThan(first + 20);
  expect(await material(page, WOOD)).toBeLessThan(wood);
  expect(await inSim(page, (sim) => sim.lights.length, null)).toBeGreaterThan(0);
  await page.screenshot({ path: `${SHOTS}/16-roof-fire.png` });
  const [burning, after] = await inSim(page, (sim) => {
    const fire: number[] = [];
    sim.grid.data.forEach((v, i) => { if (v === 28) fire.push(i); });
    for (const i of fire) if (sim.grid.data[i + 128] === 0) sim.grid.setIndex(i + 128, 8);
    sim.step(0.2);
    return [fire.length, fire.filter((i) => sim.grid.data[i] === 28).length];
  }, null);
  expect(after).toBeLessThan(burning! * 0.6);
});

test('islands float until told otherwise', async ({ page }) => {
  await open(page, 'plaza');
  await expect(page.locator('#floating')).toBeHidden();
  await page.getByRole('button', { name: 'Floating Sky Sanctuary' }).click();
  const toggle = page.locator('#floating');
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await page.waitForTimeout(500);
  expect(await inSim(page, (sim) => sim.structure.bodies.length, null)).toBe(0);
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await expect.poll(() => inSim(page, (sim) => sim.structure.bodies.length, null), { intervals: [20] }).toBeGreaterThan(2);
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${SHOTS}/17-islands-falling.png` });
});

test('opens a saved world again, by picker and by drop, and turns down a broken file', async ({ page }) => {
  await open(page, 'citadel');
  await blast(page, [[64, 20, 64, 9]]);
  await expect.poll(() => inSim(page, (sim) => sim.busy, null), { timeout: 90_000 }).toBe(false);
  const saved = await inSim(page, (sim) => sim.grid.filled, null);
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Save .vox' }).click(),
  ]);
  const buffer = await readFile(await download.path());

  await page.getByRole('button', { name: 'Rebuild' }).click();
  await expect.poll(() => voxelCount(page)).not.toBe(saved);
  const [picker] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'Open .vox' }).click()]);
  await picker.setFiles({ name: 'solaris-citadel.vox', mimeType: 'application/octet-stream', buffer });
  await expect.poll(() => voxelCount(page)).toBe(saved);

  const drop = async (name: string, bytes: Buffer): Promise<void> => {
    const transfer = await page.evaluateHandle(([n, data]) => {
      const t = new DataTransfer();
      t.items.add(new File([Uint8Array.from(atob(data!), (c) => c.charCodeAt(0))], n!));
      return t;
    }, [name, bytes.toString('base64')]);
    await page.dispatchEvent('#view', 'dragover', { dataTransfer: transfer });
    await expect(page.locator('#drop')).toBeVisible();
    await page.dispatchEvent('#view', 'drop', { dataTransfer: transfer });
    await expect(page.locator('#drop')).toBeHidden();
  };
  await drop('broken.vox', buffer.subarray(0, 5000));
  await expect(page.locator('#notice')).toContainText('damaged');
  expect(await voxelCount(page)).toBe(saved);
  await drop('my-castle.vox', buffer);
  await expect(page.locator('#worlds [aria-current="true"]')).toHaveCount(0);
  await expect(page.locator('#notice')).toBeHidden();
  await expect.poll(() => voxelCount(page)).toBe(saved);
  await page.waitForTimeout(1000);
  await page.screenshot({ path: `${SHOTS}/18-imported.png` });
});

test('holds 60 FPS through a collapse, a flood and a fire', async ({ page }) => {
  test.skip(process.env.GPU !== '1', 'needs a real GPU');
  await open(page, 'plaza');
  await page.locator('#scale button', { hasText: '100%' }).click();
  await page.waitForTimeout(1000);
  const result = await page.evaluate(async () => {
    const { sim } = (window as unknown as { solaris: { sim: Sim } }).solaris;
    const gaps: number[] = [], steps: number[] = [];
    const step = sim.step.bind(sim);
    sim.step = (dt) => { const t = performance.now(); step(dt); steps.push(performance.now() - t); };
    sim.explode(74, 60, 65, 5);
    sim.explode(18, 17, 44, 5);
    for (const x of [46, 63, 81]) for (const z of [28, 45, 63]) sim.explode(x, 7, z, 8);
    const start = performance.now();
    for (let last = start; last - start < 8000; ) {
      const now = await new Promise<number>(requestAnimationFrame);
      gaps.push(now - last);
      last = now;
    }
    const sorted = (a: number[]): number[] => a.slice().sort((p, q) => p - q);
    const g = sorted(gaps), s = sorted(steps);
    return {
      fps: (gaps.length * 1000) / (performance.now() - start), gap99: g[Math.floor(g.length * 0.99)]!,
      stepMedian: s[s.length >> 1]!, step99: s[Math.floor(s.length * 0.99)]!, stepMax: s[s.length - 1]!,
    };
  });
  console.log(result);
  expect(result.fps).toBeGreaterThan(58);
});
