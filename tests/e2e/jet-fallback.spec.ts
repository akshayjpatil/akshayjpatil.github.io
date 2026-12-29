import { expect, test, type Page } from '@playwright/test';

// Without the flags in jet.spec.ts, this browser has WebGPU but no adapter for it.
// It draws WebGL 2 on the processor.
test.use({
  launchOptions: { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] },
});

const stage = (page: Page) => page.locator('[data-jet]');
const score = (page: Page) => page.locator('[data-jet-score]');

/** Makes a browser that has neither WebGPU nor a graphics card for WebGL 2. */
async function takeWebGlAway(page: Page) {
  await page.addInitScript(() => (HTMLCanvasElement.prototype.getContext = () => null));
}

async function expectNoStage(page: Page) {
  await expect(stage(page)).toBeHidden();
  await expect(page.getByRole('button', { name: 'Start flying' })).toHaveCount(0);
  const heading = await page.getByRole('heading', { level: 1 }).boundingBox();
  expect(heading!.y).toBeLessThan(100);
}

for (const [name, hasWebGpu] of [
  ['without a WebGPU adapter', true],
  ['without WebGPU', false],
] as const) {
  test(`${name} the game is played with WebGL 2`, async ({ page }) => {
    if (page.viewportSize()!.width > 640) await page.setViewportSize({ width: 640, height: 480 });
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text());
    });
    if (!hasWebGpu) {
      await page.addInitScript(() => {
        Object.defineProperty(Navigator.prototype, 'gpu', { value: undefined });
      });
    }
    await page.goto('/');
    await expect(stage(page)).toHaveAttribute('data-ready', '');
    await page.getByRole('button', { name: 'Start flying' }).click();
    await expect(score(page)).not.toHaveText('0');
    await page.keyboard.press('Escape');
    await expect(stage(page)).toHaveAttribute('data-state', 'idle');
    expect(errors).toEqual([]);
  });
}

test('a lost WebGL 2 context pauses the game and is replaced', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 560 });
  await page.goto('/');
  await expect(stage(page)).toHaveAttribute('data-ready', '');
  await page.getByRole('button', { name: 'Start flying' }).click();
  await stage(page)
    .locator('canvas')
    .evaluate((canvas: HTMLCanvasElement) =>
      canvas.getContext('webgl2')!.getExtension('WEBGL_lose_context')!.loseContext(),
    );
  await expect(stage(page)).toHaveAttribute('data-state', 'paused');
  await page.getByRole('button', { name: 'Keep flying' }).click();
  const before = await score(page).textContent();
  await expect(score(page)).not.toHaveText(before!, { timeout: 15_000 });
});

test('with neither WebGPU nor WebGL 2 the page starts at the name, and no game code is loaded', async ({ page }) => {
  await takeWebGlAway(page);
  const errors: Error[] = [];
  page.on('pageerror', (error) => errors.push(error));
  const scripts: string[] = [];
  page.on('request', (request) => scripts.push(request.url()));
  await page.goto('/', { waitUntil: 'networkidle' });
  await expectNoStage(page);
  expect(errors).toEqual([]);
  expect(scripts.filter((url) => /\/play\./.test(url))).toEqual([]);
});

test('a browser that knows neither never keeps any room', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, 'gpu', { value: undefined });
    Object.defineProperty(window, 'WebGL2RenderingContext', { value: undefined });
    HTMLCanvasElement.prototype.getContext = () => null;
    let tallest = 0;
    Object.assign(window, { tallest: () => tallest });
    new MutationObserver(() => {
      tallest = Math.max(tallest, document.querySelector<HTMLElement>('[data-jet]')?.offsetHeight ?? 0);
    }).observe(document, { childList: true, subtree: true, attributes: true });
  });
  await page.goto('/', { waitUntil: 'networkidle' });
  await expectNoStage(page);
  expect(await page.evaluate(() => (window as unknown as { tallest: () => number }).tallest())).toBe(0);
});

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('the page starts at the name', async ({ page }) => {
    await page.goto('/');
    await expectNoStage(page);
  });
});
