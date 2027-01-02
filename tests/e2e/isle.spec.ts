import { expect, test, type Page } from '@playwright/test';

// Draws for real on the processor, as jet.spec.ts does.
test.use({
  launchOptions: {
    args: [
      '--enable-unsafe-webgpu',
      '--use-webgpu-adapter=swiftshader',
      '--use-angle=swiftshader',
      '--enable-features=Vulkan',
      '--use-vulkan=swiftshader',
    ],
  },
});

const jet = (page: Page) => page.locator('[data-jet]');
const stage = (page: Page) => page.locator('[data-isle]');
const choice = (page: Page, name: string) => page.getByRole('radio', { name });
const button = (page: Page, name: string) => stage(page).getByRole('button', { name });
const start = (page: Page) => button(page, 'Start roaming');
const picker = (page: Page) => page.getByRole('radiogroup', { name: 'Choose a game' });

async function expectState(page: Page, state: string) {
  await expect(stage(page)).toHaveAttribute('data-state', state);
}

/** Opens the page and returns the errors and the addresses that it asks for from then on. */
async function openPage(page: Page) {
  const errors: string[] = [];
  const asked: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  page.on('request', (request) => {
    if (!request.url().startsWith('data:')) asked.push(request.url());
  });
  await page.goto('/');
  await expect(jet(page)).toHaveAttribute('data-ready', '');
  return { errors, asked };
}

async function openIsle(page: Page) {
  const opened = await openPage(page);
  await choice(page, 'Beacon Isle').check();
  await expect(stage(page)).toHaveAttribute('data-ready', '');
  return opened;
}

/** Where the soldier is: metres east and south of the middle of the island. */
async function soldierAt(page: Page) {
  await expect(stage(page).getByRole('application')).toHaveAttribute('data-place', /\d/);
  const place = await stage(page).getByRole('application').getAttribute('data-place');
  return place!.split(' ').map(Number);
}

/** Waits until the soldier is some way from where he was. */
async function expectMoved(page: Page, [x, z]: number[]) {
  await expect
    .poll(async () => {
      const [nowX, nowZ] = await soldierAt(page);
      return Math.hypot(nowX - x, nowZ - z);
    })
    .toBeGreaterThan(1.5);
}

/** Nothing makes the page scroll sideways, or reaches past the edges of what it is in. */
async function expectAllToFit(page: Page) {
  const cutOff = await page.evaluate(() => {
    const { scrollWidth, clientWidth } = document.documentElement;
    const parts = '.picker label, [data-isle] :is(button, svg, canvas, p:not(.visually-hidden))';
    const out = [...document.querySelectorAll(parts)].filter((el) => {
      const { left, right, top, bottom, width } = el.getBoundingClientRect();
      const box = document.querySelector('[data-isle]')!.getBoundingClientRect();
      // The canvas is measured in whole pixels.
      return width && (left < -1 || right > innerWidth + 1 || top < box.top - 1 || bottom > box.bottom + 1);
    });
    return [scrollWidth - clientWidth, ...out.map((el) => el.outerHTML)];
  });
  expect(cutOff).toEqual([0]);
}

test('the jet game comes first, and Beacon Isle is loaded only once it is picked', async ({ page, baseURL, context }) => {
  const { errors, asked } = await openPage(page);
  const isleFiles = () => asked.filter((url) => /isle/.test(url));
  const games = () => asked.filter((url) => /\/play\./.test(url));
  await expect(choice(page, 'Fighter jet')).toBeChecked();
  await expect(stage(page)).toBeHidden();
  expect(isleFiles()).toEqual([]);
  expect(games()).toHaveLength(1);
  const before = await jet(page).boundingBox();

  await choice(page, 'Beacon Isle').check();
  await expect(jet(page)).toBeHidden();
  await expect(stage(page)).toHaveAttribute('data-ready', '');
  expect(await stage(page).boundingBox()).toEqual(before);
  expect(isleFiles()).not.toEqual([]);
  expect(games()).toHaveLength(2);

  await choice(page, 'Fighter jet').check();
  await expect(stage(page)).toBeHidden();
  await expect(page.getByRole('button', { name: 'Start flying' })).toBeVisible();
  expect(await jet(page).boundingBox()).toEqual(before);

  expect(errors).toEqual([]);
  expect([...new Set(asked.map((url) => new URL(url).origin))]).toEqual([baseURL]);
  expect(await page.evaluate(() => localStorage.length + sessionStorage.length)).toBe(0);
  expect(await context.cookies()).toEqual([]);
});

test('the picker works with the keyboard and is easy to hit', async ({ page }) => {
  await openPage(page);
  await expect(picker(page).getByRole('radio')).toHaveCount(2);
  for (const label of await picker(page).locator('label').all()) {
    const { width, height } = (await label.boundingBox())!;
    expect(Math.min(width, height)).toBeGreaterThanOrEqual(44);
  }
  await page.keyboard.press('Tab');
  await expect(choice(page, 'Fighter jet')).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(choice(page, 'Beacon Isle')).toBeChecked();
  await expect(stage(page)).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(stage(page).getByRole('button')).toBeFocused();
});

test('a game that is not shown is not drawn', async ({ page }) => {
  await page.addInitScript(() => {
    Object.assign(window, { submitted: 0 });
    const { submit } = GPUQueue.prototype;
    GPUQueue.prototype.submit = function (...args) {
      (window as unknown as { submitted: number }).submitted++;
      return submit.apply(this, args);
    };
  });
  await openPage(page);
  // The island never arrives, so anything drawn from now on is the jet game's.
  await page.route(/\/play\.[^/]+\.js$/, () => {});
  await choice(page, 'Beacon Isle').check();
  const frames = () => page.evaluate(() => (window as unknown as { submitted: number }).submitted);
  // Sooner than the jet's idle scene would come to rest by itself.
  await expect(async () => {
    const before = await frames();
    await page.waitForTimeout(500);
    expect(await frames()).toBe(before);
  }).toPass({ timeout: 3000 });
});

test('starting, walking with the keys, pausing and quitting', async ({ page }) => {
  const { errors } = await openIsle(page);
  await start(page).click();
  await expectState(page, 'playing');
  await expect(picker(page)).toBeHidden();
  await expect(stage(page).getByRole('application')).toBeFocused();
  await expect.poll(() => page.evaluate(() => document.fullscreenElement?.hasAttribute('data-isle'))).toBe(true);
  await expect(page.locator('[data-isle-lit]')).toHaveText('0 of 4');
  await expect(page.locator('[data-isle-news]')).toContainText('Light the four beacons');

  const from = await soldierAt(page);
  await page.keyboard.down('ArrowUp');
  await expectMoved(page, from);
  await page.keyboard.up('ArrowUp');

  await page.evaluate(() => document.exitFullscreen());
  await expectState(page, 'paused');
  await button(page, 'Keep roaming').click();
  await expectState(page, 'playing');
  await button(page, 'Quit').click();
  await expectState(page, 'idle');
  await expect(start(page)).toBeFocused();
  await expect(picker(page)).toBeVisible();

  await start(page).click();
  await page.keyboard.press('Escape');
  await expectState(page, 'idle');
  expect(await page.evaluate(() => scrollY)).toBe(0);
  expect(errors).toEqual([]);
});

test('starting again right after quitting is not paused by the browser giving the screen back late', async ({ page }) => {
  // Full screen that tells of its end only when the test says so.
  await page.addInitScript(() => {
    let full: Element | null = null;
    const tell = () => document.dispatchEvent(new Event('fullscreenchange'));
    Object.defineProperty(Document.prototype, 'fullscreenElement', { get: () => full });
    Element.prototype.requestFullscreen = async function () {
      full = this;
      tell();
    };
    Document.prototype.exitFullscreen = async () => void (full = null);
    Object.assign(window, { tell, takeBack: () => ((full = null), tell()) });
  });
  const tellNow = (what: string) => page.evaluate((what) => (window as unknown as Record<string, () => void>)[what](), what);
  await openIsle(page);
  await start(page).click();
  await page.keyboard.press('Escape');
  await expectState(page, 'idle');
  await page.evaluate(() => Object.assign(Element.prototype, { requestFullscreen: undefined }));
  await start(page).click();
  await tellNow('tell');
  await expectState(page, 'playing');
  // One that nobody asked for still pauses.
  await tellNow('takeBack');
  await expectState(page, 'paused');
});

test('one finger anywhere on the stage moves the soldier', async ({ page, context }) => {
  await openIsle(page);
  await start(page).click();
  const from = await soldierAt(page);
  const { width, height } = page.viewportSize()!;
  const touch = await context.newCDPSession(page);
  const at = (up: number) => [{ x: width * 0.3, y: height * 0.7 - up }];
  await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(0) });
  await expect(page.locator('[data-isle-stick]')).toBeVisible();
  for (const up of [20, 50, 90]) {
    await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(up) });
  }
  await expectMoved(page, from);
  await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect(page.locator('[data-isle-stick]')).toBeHidden();
  expect(await page.evaluate(() => scrollY)).toBe(0);
});

test('nothing overflows on a small phone, upright or on its side', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await openIsle(page);
  for (const viewport of [
    { width: 320, height: 568 },
    { width: 844, height: 390 },
  ]) {
    // The window can lag behind the page in giving the screen back, and cannot be resized until then.
    await expect(() => page.setViewportSize(viewport)).toPass();
    await expectAllToFit(page);
    await start(page).click();
    await expect(page.locator('[data-isle-title]')).toBeVisible();
    // The widest that the score gets.
    await page.locator('[data-isle-score]').evaluate((el) => (el.textContent = '18,888'));
    await expectAllToFit(page);
    await page.keyboard.press('Escape');
    await expectState(page, 'idle');
    await expect.poll(() => page.evaluate(() => document.fullscreenElement)).toBe(null);
  }
});

test('Beacon Isle is played with WebGL 2 when WebGPU does not start', async ({ page }) => {
  await page.addInitScript(() => {
    GPUAdapter.prototype.requestDevice = () => Promise.reject(new Error('No device'));
  });
  await openIsle(page);
  await start(page).click();
  const from = await soldierAt(page);
  await page.keyboard.down('KeyW');
  await expectMoved(page, from);
});

test('when the island cannot load, one line says so and the jet can still be picked', async ({ page }) => {
  await openPage(page);
  await page.route(/\/play\.[^/]+\.js$/, (route) => route.abort());
  await choice(page, 'Beacon Isle').check();
  await expect(stage(page).getByText('Beacon Isle could not load.')).toBeVisible();
  await expect(stage(page).getByRole('button')).toHaveCount(0);
  await choice(page, 'Fighter jet').check();
  await expect(page.getByRole('button', { name: 'Start flying' })).toBeVisible();
});
