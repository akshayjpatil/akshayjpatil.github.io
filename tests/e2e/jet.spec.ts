import { expect, test, type Page } from '@playwright/test';
import { profile } from '../../src/data/profile';

// Draws for real, with WebGPU running on the processor. The Vulkan flags are
// what make the picture reach the page and not only the canvas.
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

const stage = (page: Page) => page.getByRole('region', { name: 'Fighter jet game' });
const canvas = (page: Page) => page.getByRole('application');
const button = (page: Page, name: string) => stage(page).getByRole('button', { name });
const start = (page: Page) => button(page, 'Start flying');
const scrollTop = (page: Page) => page.evaluate(() => scrollY);
const frames = (page: Page) =>
  page.evaluate(() => (window as unknown as { submitted: number }).submitted);

/** Presses a key and says whether the page was left to act on it, such as by scrolling. */
async function pageKeeps(page: Page, key: string) {
  const kept = page.evaluate(
    () =>
      new Promise<boolean>((resolve) => {
        addEventListener('keydown', (event) => resolve(!event.defaultPrevented), { once: true });
      }),
  );
  await page.evaluate(() => {});
  await page.keyboard.press(key);
  return kept;
}

async function expectState(page: Page, state: string) {
  await expect(stage(page)).toHaveAttribute('data-state', state);
}

/** How many colours the stage shows on the page. A blank one shows only a few. */
async function coloursShown(page: Page) {
  // The sky, away from the text and buttons.
  const { x, y, width, height } = (await stage(page).boundingBox())!;
  const clip = { x: x + width / 2, y: y + height * 0.2, width: width / 2, height: height * 0.4 };
  // Without the still picture behind the game, which has colours of its own.
  const style = '.poster { visibility: hidden }';
  const image = (await page.screenshot({ clip, style })).toString('base64');
  return page.evaluate(async (data) => {
    const picture = new Image();
    picture.src = `data:image/png;base64,${data}`;
    await picture.decode();
    const copy = new OffscreenCanvas(64, 64);
    const context = copy.getContext('2d')!;
    context.drawImage(picture, 0, 0, 64, 64);
    return new Set(new Uint32Array(context.getImageData(0, 0, 64, 64).data.buffer)).size;
  }, image);
}

/** Waits until half a second goes by without a frame being drawn. */
async function expectStill(page: Page, timeout = 10_000) {
  await expect(async () => {
    const before = await frames(page);
    await page.waitForTimeout(500);
    expect(await frames(page)).toBe(before);
  }).toPass({ timeout });
}

async function openPage(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  await page.addInitScript(() => {
    Object.assign(window, { submitted: 0 });
    const { submit } = GPUQueue.prototype;
    GPUQueue.prototype.submit = function (...args) {
      (window as unknown as { submitted: number }).submitted++;
      return submit.apply(this, args);
    };
  });
  await page.goto('/');
  await expect(stage(page)).toHaveAttribute('data-ready', '');
  return errors;
}

test('the idle scene is drawn and nothing plays', async ({ page }) => {
  const errors = await openPage(page);
  await expect(start(page)).toBeVisible();
  await expect.poll(() => coloursShown(page)).toBeGreaterThan(400);
  await expectState(page, 'idle');
  await expect(button(page, 'Quit')).toBeHidden();
  expect(errors).toEqual([]);
});

for (const viewport of [
  { width: 390, height: 664 },
  { width: 1280, height: 720 },
]) {
  test(`the name shows without scrolling at ${viewport.width}x${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await openPage(page);
    await expect(page.getByRole('heading', { level: 1 })).toBeInViewport({ ratio: 1 });
    await expect(page.getByText(profile.intro)).toBeInViewport({ ratio: 1 });
  });
}

test('starting, steering with the keys and quitting with Escape', async ({ page }) => {
  const errors = await openPage(page);
  await start(page).click();
  await expectState(page, 'playing');
  await expect(canvas(page)).toBeFocused();
  await expect(page.locator('[data-jet-score]')).not.toHaveText('0');

  await page.keyboard.down('ArrowDown');
  await page.waitForTimeout(200);
  await page.keyboard.up('ArrowDown');
  await page.keyboard.press('Space');
  expect(await scrollTop(page)).toBe(0);

  await page.keyboard.press('Escape');
  await expectState(page, 'idle');
  await expect(start(page)).toBeFocused();
  expect(errors).toEqual([]);
});

test('the Quit button ends the game', async ({ page }) => {
  await openPage(page);
  await start(page).click();
  await button(page, 'Quit').click();
  await expectState(page, 'idle');
});

test('buttons work in browsers that take focus away when one is pressed', async ({ page }) => {
  // As Safari does. Focus can reach the rest of the page only while the game has
  // the window and not the screen, so the screen is not on offer here.
  await page.addInitScript(() => {
    Object.assign(Element.prototype, { requestFullscreen: undefined });
    addEventListener('mousedown', (event) => {
      const pressed = (event.target as Element).closest('button');
      if (pressed && !event.defaultPrevented) (document.activeElement as HTMLElement).blur();
    });
  });
  await openPage(page);
  await start(page).click();
  await expectState(page, 'playing');
  await button(page, 'Quit').click();
  await expectState(page, 'idle');

  await start(page).click();
  await page.getByRole('link', { name: 'GitHub', exact: true }).focus();
  await button(page, 'Keep flying').click();
  await expectState(page, 'playing');
});

/** Opens the page with the game's code held back until `release` is called. */
async function openPageSlowly(page: Page) {
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(/\/_astro\/play\.[^/]+\.js$/, async (route) => {
    await held;
    await route.continue();
  });
  await page.goto('/');
  await start(page).click();
  await expect(button(page, 'Loading…')).toBeVisible();
  return release;
}

for (const [name, width] of [
  ['narrow', 390],
  ['wide', 1280],
] as const) {
  test(`the ${name} picture of the scene shows while the game loads`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await openPageSlowly(page);
    const poster = stage(page).locator('.poster');
    const shown = () =>
      poster.evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth && image.currentSrc);
    await expect.poll(shown).toContain(`opening-${name}`);
    await expect(poster).toBeInViewport({ ratio: 1 });
  });
}

test('a click before the game has loaded still starts it', async ({ page }) => {
  const release = await openPageSlowly(page);
  release();
  await expectState(page, 'playing');
});

test('an early click is forgotten once the visitor has scrolled on', async ({ page }) => {
  const release = await openPageSlowly(page);
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
  const before = await scrollTop(page);
  release();
  await expect(stage(page)).toHaveAttribute('data-ready', '');
  await expect(start(page)).toBeAttached();
  await expectState(page, 'idle');
  expect(await scrollTop(page)).toBe(before);
});

test('an early click is forgotten when loading takes too long', async ({ page }) => {
  const release = await openPageSlowly(page);
  await page.waitForTimeout(5100);
  release();
  await expect(start(page)).toBeVisible();
  await expect(stage(page)).toHaveAttribute('data-ready', '');
  await expectState(page, 'idle');
});

test('an early click gets an answer when the game cannot load', async ({ page }) => {
  // The click comes first, and then the load fails.
  let fail = () => {};
  const clicked = new Promise<void>((resolve) => (fail = resolve));
  await page.route(/\/_astro\/play\.[^/]+\.js$/, async (route) => {
    await clicked;
    await route.abort();
  });
  await page.goto('/');
  await start(page).click();
  fail();
  const line = stage(page).getByText('The jet game could not load.');
  await expect(line).toBeVisible();
  await expect(line).toHaveAttribute('aria-live', 'polite');
  await expect(stage(page).getByRole('button')).toHaveCount(0);
});

test('keys are left to the page while no game is running', async ({ page }) => {
  await openPage(page);
  await start(page).focus();
  for (const key of ['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'w', 'a', 's', 'd', 'Escape']) {
    expect(await pageKeeps(page, key), key).toBe(true);
  }
  await expectState(page, 'idle');
  await start(page).click();
  expect(await pageKeeps(page, 'ArrowDown')).toBe(false);
});

test('moving focus away pauses the game and gives the keys back', async ({ page }) => {
  // The rest of the page is within reach only when the game has filled the window and not the screen.
  await page.addInitScript(() => Object.assign(Element.prototype, { requestFullscreen: undefined }));
  await openPage(page);
  await start(page).click();
  await page.getByRole('link', { name: 'GitHub', exact: true }).focus();
  await expectState(page, 'paused');
  await page.getByRole('link', { name: 'LinkedIn' }).focus();
  expect(await pageKeeps(page, 'ArrowDown')).toBe(true);
  await button(page, 'Keep flying').click();
  await expectState(page, 'playing');
  await expect(canvas(page)).toBeFocused();
});

/** Whether the stage covers the window, and whether the browser has given it the screen. */
const filled = (page: Page) =>
  stage(page).evaluate((element) => {
    const { x, y, width, height } = element.getBoundingClientRect();
    const { clientWidth, clientHeight } = document.documentElement;
    return {
      window: x === 0 && y === 0 && width === clientWidth && height === clientHeight,
      screen: document.fullscreenElement === element,
    };
  });

test('a game takes the whole screen, and quitting gives it back', async ({ page }) => {
  const errors = await openPage(page);
  const before = (await stage(page).boundingBox())!;
  await start(page).click();
  await expect.poll(() => filled(page)).toEqual({ window: true, screen: true });
  await button(page, 'Quit').click();
  await expect.poll(() => filled(page)).toEqual({ window: false, screen: false });
  expect(await stage(page).boundingBox()).toEqual(before);
  expect(await scrollTop(page)).toBe(0);
  expect(errors).toEqual([]);
});

test('a browser that will not give up the screen still fills the window', async ({ page }) => {
  // As on an iPhone.
  await page.addInitScript(() => Object.assign(Element.prototype, { requestFullscreen: undefined }));
  await openPage(page);
  await start(page).click();
  await expect.poll(() => filled(page)).toEqual({ window: true, screen: false });
  await page.keyboard.press('Escape');
  await expect.poll(() => filled(page)).toEqual({ window: false, screen: false });
});

test('leaving full screen pauses the game and stops drawing', async ({ page }) => {
  await openPage(page);
  await start(page).click();
  await expect.poll(async () => (await filled(page)).screen).toBe(true);
  await page.evaluate(() => document.exitFullscreen());
  await expectState(page, 'paused');
  await expect.poll(() => filled(page)).toEqual({ window: false, screen: false });
  await expectStill(page);
  await button(page, 'Keep flying').click();
  await expect.poll(() => filled(page)).toEqual({ window: true, screen: true });
});

test('the idle scene stops being drawn out of view', async ({ page }) => {
  await openPage(page);
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
  // Sooner than it would come to rest by itself.
  await expectStill(page, 3000);
});

test('the idle scene comes to rest by itself and stays in view', async ({ page }) => {
  await openPage(page);
  const before = await frames(page);
  await expect.poll(() => frames(page)).toBeGreaterThan(before);
  await page.waitForTimeout(5000);
  await expectStill(page);
  expect(await coloursShown(page)).toBeGreaterThan(400);
  await start(page).click();
  await expect(page.locator('[data-jet-score]')).not.toHaveText('0');
});

test('the idle scene is still when motion is unwelcome', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openPage(page);
  await expectStill(page);
  expect(await frames(page)).toBeGreaterThan(0);
  // It is still drawn, and the game still works.
  await expect.poll(() => coloursShown(page)).toBeGreaterThan(400);
  await start(page).click();
  await expect(page.locator('[data-jet-score]')).not.toHaveText('0');
});

test('a drag on the stage scrolls the page unless a game is running', async ({ page }) => {
  await openPage(page);
  await expect(canvas(page)).toHaveCSS('touch-action', 'auto');
  await start(page).click();
  await expect(canvas(page)).toHaveCSS('touch-action', 'none');
  await page.keyboard.press('Escape');
  await expect(canvas(page)).toHaveCSS('touch-action', 'auto');
});

test('a finger drag steers the jet without scrolling the page', async ({ page, context }) => {
  /** Where the jet is: metres to the right of the middle, and metres above the lake. */
  const jetAt = async () => (await canvas(page).getAttribute('data-place'))!.split(' ').map(Number);
  await openPage(page);
  const box = (await stage(page).boundingBox())!;
  await start(page).click();
  await expect.poll(jetAt).toEqual([0, 24]);

  const touch = await context.newCDPSession(page);
  const at = (part: number) => [
    { x: box.x + box.width / 2 + box.height * (0.7 - part), y: box.y + box.height * part },
  ];
  await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(0.7) });
  for (const part of [0.65, 0.6, 0.55, 0.5]) {
    await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(part) });
  }
  await expect.poll(async () => (await jetAt())[0]).toBeGreaterThan(9);
  await expect.poll(async () => (await jetAt())[1]).toBeGreaterThan(33);
  await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  expect(await scrollTop(page)).toBe(0);
});

test('losing all three hulls ends the game, and "Fly again" starts another', async ({ page }) => {
  test.setTimeout(150_000);
  // Small, so that the processor can draw it quickly.
  await page.setViewportSize({ width: 320, height: 500 });
  // Every enemy heads for the player, who does not move, and before long they all shoot.
  await page.addInitScript(() => (Math.random = () => 0.2));
  await openPage(page);
  await start(page).click();
  await expect(stage(page)).toHaveAttribute('data-state', 'over', { timeout: 120_000 });
  await expect(stage(page).getByText(/^[\d,]+ points$/)).toBeVisible();
  await expect(page.locator('[data-jet-news]')).toContainText('Shot down.');
  await expect(button(page, 'Fly again')).toBeFocused();
  await button(page, 'Fly again').click();
  await expectState(page, 'playing');
  await expect(page.locator('[data-jet-hulls]')).toHaveAttribute('data-left', '3');
  await expect(stage(page).getByText('3 hulls left')).toBeAttached();
});

/** Lets a test take the graphics device away. `devices` counts those asked for so far. */
async function openPageWithFragileGpu(page: Page) {
  await page.addInitScript(() => {
    const lost: ((info: { reason: string }) => void)[] = [];
    Object.assign(window, {
      devices: () => lost.length,
      loseDevice: () => lost.at(-1)!({ reason: 'unknown' }),
    });
    Object.defineProperty(GPUDevice.prototype, 'lost', {
      get: () => new Promise((resolve) => lost.push(resolve)),
    });
  });
  await openPage(page);
  type Fragile = { devices: () => number; loseDevice: () => void };
  return {
    devices: () => page.evaluate(() => (window as unknown as Fragile).devices()),
    lose: () => page.evaluate(() => (window as unknown as Fragile).loseDevice()),
  };
}

async function expectGone(page: Page) {
  await expect(stage(page).getByText('Reload the page to fly again.')).toBeVisible();
  await expect(stage(page).getByRole('button')).toHaveCount(0);
  // The browser takes a moment to give the screen back.
  await expect.poll(async () => (await stage(page).boundingBox())!.height).toBeLessThan(100);
}

test('a lost graphics device pauses the game and is replaced', async ({ page }) => {
  const { lose } = await openPageWithFragileGpu(page);
  await start(page).click();
  await expectState(page, 'playing');
  await lose();
  await expectState(page, 'paused');
  await button(page, 'Keep flying').click();
  const before = await frames(page);
  await expect.poll(() => frames(page)).toBeGreaterThan(before);

  // When there is no device to go back to, one line takes the place of the stage.
  await page.evaluate(() => {
    GPU.prototype.requestAdapter = async () => null;
    HTMLCanvasElement.prototype.getContext = () => null;
  });
  await lose();
  await expectGone(page);
  await page.keyboard.press('Escape');
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
  await expectState(page, 'gone');
});

test('the game goes on with WebGL 2 when WebGPU does not come back', async ({ page }) => {
  const { lose } = await openPageWithFragileGpu(page);
  await start(page).click();
  await page.evaluate(() => (GPU.prototype.requestAdapter = async () => null));
  await lose();
  await button(page, 'Keep flying').click();
  await expectState(page, 'playing');
  const score = page.locator('[data-jet-score]');
  const before = await score.textContent();
  await expect(score).not.toHaveText(before!);
  await expect.poll(() => coloursShown(page)).toBeGreaterThan(400);
});

test('a graphics card that is too slow gets the plain world, and the page still responds', async ({ page }) => {
  test.setTimeout(120_000);
  // The processor passes for a graphics card here, so it gets the full world at first.
  await page.addInitScript(() => {
    Object.defineProperties(GPUAdapterInfo.prototype, {
      isFallbackAdapter: { get: () => false },
      architecture: { get: () => 'some-gpu' },
    });
  });
  await page.goto('/');
  await expect(stage(page)).toHaveAttribute('data-ready', '', { timeout: 60_000 });
  await start(page).click({ timeout: 30_000 });
  const pixelsAcross = () =>
    stage(page)
      .locator('canvas')
      .evaluate((canvas: HTMLCanvasElement) => canvas.width / canvas.clientWidth);
  await expect.poll(pixelsAcross, { timeout: 60_000 }).toBeCloseTo(0.5, 1);
  const score = page.locator('[data-jet-score]');
  const before = await score.textContent();
  await expect(score).not.toHaveText(before!);
  await button(page, 'Quit').click();
  await expectState(page, 'idle');
});

test('WebGL 2 takes over when WebGPU has a graphics card but does not start', async ({ page }) => {
  await page.addInitScript(() => {
    GPUAdapter.prototype.requestDevice = () => Promise.reject(new Error('No device'));
  });
  await page.goto('/');
  await expect(stage(page)).toHaveAttribute('data-ready', '');
  await start(page).click();
  await expect(page.locator('[data-jet-score]')).not.toHaveText('0');
  await expect.poll(() => coloursShown(page)).toBeGreaterThan(400);
});

test('a graphics device that keeps getting lost is given up', async ({ page }) => {
  const { devices, lose } = await openPageWithFragileGpu(page);
  await start(page).click();
  for (const count of [2, 3]) {
    await lose();
    await expect.poll(devices).toBe(count);
  }
  await lose();
  await expectGone(page);
  expect(await devices()).toBe(3);
});

test('a hidden page waits to be seen before it asks for a new device', async ({ page }) => {
  const { devices, lose } = await openPageWithFragileGpu(page);
  const setHidden = (hidden: boolean) =>
    page.evaluate((value) => {
      Object.defineProperty(document, 'hidden', { value, configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    }, hidden);
  await setHidden(true);
  await lose();
  await page.waitForTimeout(500);
  expect(await devices()).toBe(1);
  const before = await frames(page);
  await setHidden(false);
  await expect.poll(devices).toBe(2);
  await expect.poll(() => frames(page)).toBeGreaterThan(before);
});

/** Nothing makes the page scroll sideways, or reaches past the edges of the stage. */
async function expectAllToFit(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  const cutOff = await stage(page)
    .locator('button:visible, p:visible:not(.visually-hidden), svg:visible')
    .evaluateAll((els) =>
      els.filter((el) => {
        const { left, right, top, bottom } = el.getBoundingClientRect();
        const box = el.closest('section')!.getBoundingClientRect();
        return left < 0 || right > innerWidth || top < box.top || bottom > box.bottom;
      }).length,
    );
  expect(cutOff).toBe(0);
}

test('nothing overflows at 320px, idle or in play', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await openPage(page);
  await expectAllToFit(page);
  await start(page).click();
  // The widest that the score gets in practice.
  await page.locator('[data-jet-score]').evaluate((el) => (el.textContent = '88,888'));
  await expectAllToFit(page);
});

/**
 * Opens the page with a clock that the test can hurry. While it does, every
 * frame covers a tenth of a second and nothing is drawn. Every enemy is a
 * cruiser that passes well clear of a jet that does not move.
 */
async function openPageWithFastClock(page: Page) {
  await page.addInitScript(() => {
    // Very nearly the same number every time. Three.js tells its parts apart
    // with random numbers, so they may not be quite equal.
    let roll = 0.9;
    let rolls = 0;
    Math.random = () => roll + (rolls++ % 1_000_000) * 1e-9;
    Object.assign(window, { aimAtTheJet: () => (roll = 0.2) });
    const now = performance.now.bind(performance);
    const nextFrame = requestAnimationFrame.bind(window);
    const { submit } = GPUQueue.prototype;
    let ahead = 0;
    let hurrying = false;
    performance.now = () => now() + ahead;
    window.requestAnimationFrame = (callback) => {
      if (!hurrying) return nextFrame((at) => callback(at + ahead));
      return window.setTimeout(() => {
        ahead += 100;
        callback(performance.now());
      }, 5);
    };
    GPUQueue.prototype.submit = function (...args) {
      if (!hurrying) submit.apply(this, args);
    };
    Object.assign(window, { hurry: (on: boolean) => (hurrying = on) });
  });
  return openPage(page);
}

/** Flies on quickly until something on the stage matches, then carries on as usual. */
async function hurryUntil(page: Page, selector: string, text = '') {
  await page.evaluate(() => (window as unknown as { hurry: (on: boolean) => void }).hurry(true));
  await page.waitForFunction(
    ([selector, text]) => {
      const there = document.querySelector(selector)?.textContent?.includes(text);
      if (there) (window as unknown as { hurry: (on: boolean) => void }).hurry(false);
      return there;
    },
    [selector, text] as const,
    { polling: 20, timeout: 240_000 },
  );
}

const leg = (page: Page) => page.locator('[data-jet-leg]');
const title = (page: Page) => stage(page).locator('.title');

test('after a minute the jet flies through cloud to the next stage', async ({ page }) => {
  test.setTimeout(300_000);
  const errors = await openPageWithFastClock(page);
  await start(page).click();
  await expect(leg(page)).toHaveText('Stage 1 of 4');
  await expect(title(page)).toBeVisible();
  await expect(title(page)).toContainText('Alpine lake');
  await expect(page.locator('[data-jet-news]')).toHaveText('Stage 1: Alpine lake.');

  await hurryUntil(page, '[data-jet-leg]', 'Stage 2 of 4');
  await expect(page.locator('[data-jet-news]')).toHaveText('Stage 2: Red canyon.');
  // The name comes up as the jet leaves the cloud, and goes again.
  await hurryUntil(page, '[data-jet][data-titled]');
  await expect(title(page)).toBeVisible();
  await expect(title(page)).toContainText('Red canyon');
  await expect(title(page)).toBeHidden({ timeout: 60_000 });
  expect(errors).toEqual([]);
});

test('"Fly again" starts at the stage reached, and quitting goes back to the first', async ({ page }) => {
  test.setTimeout(300_000);
  await page.setViewportSize({ width: 320, height: 568 });
  await openPageWithFastClock(page);
  await start(page).click();
  await hurryUntil(page, '[data-jet][data-titled] [data-jet-title-number]', 'Stage 2');
  await expectAllToFit(page);
  // The stage's name stays clear of the gauges above it.
  const gauges = (await stage(page).locator('.gauges').boundingBox())!;
  expect((await title(page).boundingBox())!.y).toBeGreaterThanOrEqual(gauges.y + gauges.height);
  // From now on every enemy heads for the player, and before long they all shoot.
  await page.evaluate(() => (window as unknown as { aimAtTheJet: () => void }).aimAtTheJet());
  await hurryUntil(page, '[data-jet][data-state="over"]');
  await expect(page.locator('[data-jet-reached]')).toHaveText('You reached stage 2, Red canyon.');
  await expectAllToFit(page);

  await button(page, 'Fly again').click();
  await expect(leg(page)).toHaveText('Stage 2 of 4');
  await expect(title(page)).toContainText('Red canyon');
  await expect(page.locator('[data-jet-hulls]')).toHaveAttribute('data-left', '3');

  await button(page, 'Quit').click();
  await start(page).click();
  await expect(leg(page)).toHaveText('Stage 1 of 4');
});

test('flying all four stages wins, and "Fly again" starts over', async ({ page }) => {
  test.setTimeout(400_000);
  await page.setViewportSize({ width: 320, height: 568 });
  const errors = await openPageWithFastClock(page);
  await start(page).click();
  await hurryUntil(page, '[data-jet][data-state="over"]');
  await expect(page.locator('[data-jet-reached]')).toHaveText('All four stages flown.');
  await expect(stage(page).getByText(/^[\d,]+ points$/)).toBeVisible();
  await expect(page.locator('[data-jet-news]')).toContainText('All four stages flown.');
  await expect(page.locator('[data-jet-news]')).not.toContainText('Shot down.');
  await expectAllToFit(page);
  await expect(button(page, 'Fly again')).toBeFocused();
  await button(page, 'Fly again').click();
  await expect(leg(page)).toHaveText('Stage 1 of 4');
  expect(errors).toEqual([]);
});

test('the stage is not printed', async ({ page }) => {
  await openPage(page);
  await page.emulateMedia({ media: 'print' });
  await expect(stage(page)).toBeHidden();
});

test('a game makes no request to another site and stores nothing', async ({ page, context, baseURL }) => {
  const origins = new Set<string>();
  page.on('request', (request) => {
    if (!request.url().startsWith('data:')) origins.add(new URL(request.url()).origin);
  });
  await openPage(page);
  await start(page).click();
  await page.keyboard.press('Escape');
  expect([...origins]).toEqual([baseURL]);
  expect(await page.evaluate(() => localStorage.length + sessionStorage.length)).toBe(0);
  expect(await context.cookies()).toEqual([]);
});
