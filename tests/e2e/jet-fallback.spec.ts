import { expect, test, type Page } from '@playwright/test';

// Without the flags in jet.spec.ts, this browser has WebGPU but no adapter for it.

const stage = (page: Page) => page.locator('[data-jet]');

async function expectNoStage(page: Page) {
  await expect(stage(page)).toBeHidden();
  await expect(page.getByRole('button', { name: 'Start flying' })).toHaveCount(0);
  const heading = await page.getByRole('heading', { level: 1 }).boundingBox();
  expect(heading!.y).toBeLessThan(100);
}

test('without a usable adapter the page starts at the name', async ({ page }) => {
  const errors: Error[] = [];
  page.on('pageerror', (error) => errors.push(error));
  await page.goto('/');
  await expectNoStage(page);
  expect(errors).toEqual([]);
});

test('without WebGPU no room is ever kept and no game code is loaded', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, 'gpu', { value: undefined });
    let tallest = 0;
    Object.assign(window, { tallest: () => tallest });
    new MutationObserver(() => {
      tallest = Math.max(tallest, document.querySelector<HTMLElement>('[data-jet]')?.offsetHeight ?? 0);
    }).observe(document, { childList: true, subtree: true, attributes: true });
  });
  const scripts: string[] = [];
  page.on('request', (request) => scripts.push(request.url()));
  await page.goto('/', { waitUntil: 'networkidle' });
  await expectNoStage(page);
  expect(await page.evaluate(() => (window as unknown as { tallest: () => number }).tallest())).toBe(0);
  expect(scripts.filter((url) => /\/play\./.test(url))).toEqual([]);
});

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('the page starts at the name', async ({ page }) => {
    await page.goto('/');
    await expectNoStage(page);
  });
});
