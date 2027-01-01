import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';

const SHOTS = process.env.SHOTS_DIR ?? 'shots';
const WORLDS = ['Neon Rain Alley', 'Mediterranean Citadel', 'Industrial Teardown Yard', 'Floating Sky Sanctuary'];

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

test('ray traces all four worlds', async ({ page }) => {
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
  await page.screenshot({ path: `${SHOTS}/5-rocket-crater.png` });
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
  await page.screenshot({ path: `${SHOTS}/6-charges.png` });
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
  await page.screenshot({ path: `${SHOTS}/7-plasma-cutter.png` });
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
  await page.screenshot({ path: `${SHOTS}/8-first-person.png` });
});
