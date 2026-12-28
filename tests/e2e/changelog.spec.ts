import { expect, test, type Page } from '@playwright/test';
import { articles, profile } from '../../src/data/profile';
import { isVisibleAt } from '../../src/lib/versions';
import { field, readField, versions } from './releases';

const latest = versions[0];
const oldest = versions.at(-1)!;
/** Neither the latest nor the oldest. */
const middle = versions[1];

const versionsAt = (current: string) => versions.filter((v) => isVisibleAt(v, current));

const picker = (page: Page) => page.getByRole('combobox', { name: 'Version' });
const visibleReleases = (page: Page) => page.locator('[data-release]:visible');
const heading = (page: Page, name: string) => page.getByRole('heading', { level: 2, name });
const docItems = (page: Page) => page.getByRole('region', { name: 'Docs' }).getByRole('listitem');

const docsAt = (current: string) =>
  articles.filter(({ since }) => isVisibleAt(since, current)).length;

async function expectVersion(page: Page, version: string) {
  await expect(picker(page)).toHaveValue(version);
  const shown = visibleReleases(page);
  const expected = versionsAt(version);
  await expect(shown).toHaveCount(expected.length);
  expect(
    await shown.evaluateAll((els) => els.map((el) => el.getAttribute('data-since'))),
  ).toEqual(expected);
  await expect(docItems(page)).toHaveCount(docsAt(version));
}

test('the latest version shows everything', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Akshay Patil');
  await expectVersion(page, latest);
  await expect(visibleReleases(page)).toHaveCount(versions.length);
  for (const version of versions) {
    const name = field(version, 'title');
    await expect(page.getByRole('heading', { level: 3, name, exact: true })).toBeVisible();
  }
  await expect(docItems(page)).toHaveCount(articles.length);
  await expect(page.getByRole('button', { name: 'Back to latest' })).toBeHidden();
});

const openReleases = (page: Page) =>
  page
    .locator('[data-release]:has(details[open])')
    .evaluateAll((els) => els.map((el) => el.getAttribute('data-since')!));

test('every release starts open', async ({ page }) => {
  await page.goto('/');
  expect(await openReleases(page)).toEqual(versions);
  await expect(page.getByRole('img', { name: /Storybook/ })).toBeVisible();
});

test('rewinding leaves what is open or closed as it was', async ({ page }) => {
  await page.goto('/');
  await page.locator(`[data-since="${oldest}"] summary`).click();
  const open = versions.filter((v) => v !== oldest);
  await picker(page).selectOption(middle);
  expect(await openReleases(page)).toEqual(open);
  await page.getByRole('button', { name: 'Back to latest' }).click();
  expect(await openReleases(page)).toEqual(open);
});

test('versions are shown with a "v" and the newest is marked', async ({ page }) => {
  await page.goto('/');
  expect((await picker(page).locator('option').allTextContents()).map((t) => t.trim())).toEqual(
    versions.map((v) => `v${v}`),
  );
  await expect(page.locator(`[data-since="${latest}"] .number`)).toHaveText(`v${latest}`);
  const marker = page.locator('header').getByText('Latest', { exact: true });
  await expect(marker).toBeVisible();
  await picker(page).selectOption(middle);
  await expect(marker).toBeHidden();
});

test('"Back to latest" appears without moving anything', async ({ page }) => {
  await page.goto('/');
  // This browser cannot draw the jet game, whose stage goes away while the page loads.
  await expect(page.locator('[data-jet]')).toBeHidden();
  const below = page.getByRole('link', { name: 'Play: guess the version bump' });
  const before = await below.boundingBox();
  await picker(page).selectOption(middle);
  await expect(page.getByRole('button', { name: 'Back to latest' })).toBeVisible();
  expect(await below.boundingBox()).toEqual(before);
});

test('choosing an older version rewinds the page', async ({ page }) => {
  await page.goto('/');
  await picker(page).selectOption(middle);
  await expect(page).toHaveURL(`/?v=${middle}`);
  await expectVersion(page, middle);
  await expect(page.getByRole('status')).toHaveText(
    `Showing v${middle}, ${field(middle, 'title')}`,
  );
});

test('the role and city stay the same at every version', async ({ page }) => {
  for (const version of versions) {
    await page.goto(`/?v=${version}`);
    await expect(picker(page)).toHaveValue(version);
    await expect(page.locator('header').getByText(profile.role)).toBeVisible();
    await expect(page.locator('header').getByText(profile.place)).toBeVisible();
  }
});

test('a shared link opens at its version', async ({ page }) => {
  await page.goto(`/?v=${oldest}`);
  await expectVersion(page, oldest);
});

test('a section with nothing to show yet is hidden', async ({ page }) => {
  // Every article predates the oldest release, so stand in one that does not.
  await page.route(/\/(\?.*)?$/, async (route) => {
    const response = await route.fetch();
    const body = (await response.text()).replace(/<li data-since="[^"]+"/g, `<li data-since="${latest}"`);
    await route.fulfill({ response, body });
  });
  await page.goto(`/?v=${oldest}`);
  await expect(picker(page)).toHaveValue(oldest);
  await expect(heading(page, 'Docs')).toBeHidden();
  await picker(page).selectOption(latest);
  await expect(heading(page, 'Docs')).toBeVisible();
});

test('caveman is credited to its author', async ({ page }) => {
  await page.goto('/');
  await expect(
    page.getByText('Caveman is an open source project by Julius Brussee.'),
  ).toBeVisible();
});

test('a shared link never paints the latest version first', async ({ page }) => {
  // Record whether a later release is showing at every step of the page load.
  await page.addInitScript((newest) => {
    const seen: boolean[] = [];
    Object.assign(window, { seen });
    new MutationObserver(() => {
      const release = document.querySelector(`[data-since="${newest}"]`);
      if (release) seen.push(release.checkVisibility({ visibilityProperty: true }));
    }).observe(document, { childList: true, subtree: true, attributes: true });
  }, latest);
  await page.goto(`/?v=${oldest}`);
  await expectVersion(page, oldest);
  const seen = await page.evaluate(() => (window as unknown as { seen: boolean[] }).seen);
  expect(seen.length).toBeGreaterThan(0);
  expect(seen).not.toContain(true);
});

for (const query of ['banana', '9.9.9', '', '%3Cscript%3E', '3.0']) {
  test(`?v=${query} falls back to the latest version`, async ({ page }) => {
    const errors: Error[] = [];
    page.on('pageerror', (error) => errors.push(error));
    await page.goto(`/?v=${query}`);
    await expectVersion(page, latest);
    await expect(heading(page, 'Docs')).toBeVisible();
    expect(errors).toEqual([]);
  });
}

test('back and forward restore the version in the dropdown and the list', async ({ page }) => {
  await page.goto('/');
  await picker(page).selectOption(middle);
  await expectVersion(page, middle);
  await page.goBack();
  await expect(page).toHaveURL('/');
  await expectVersion(page, latest);
  await expect(docItems(page)).toHaveCount(articles.length);
  await page.goForward();
  await expect(page).toHaveURL(`/?v=${middle}`);
  await expectVersion(page, middle);
});

test('"Back to latest" returns to the latest version', async ({ page }) => {
  await page.goto(`/?v=${oldest}`);
  await page.getByRole('button', { name: 'Back to latest' }).click();
  await expect(page).toHaveURL('/');
  await expectVersion(page, latest);
  await expect(page.getByRole('button', { name: 'Back to latest' })).toBeHidden();
  // The button is gone, so focus has to go somewhere useful.
  await expect(picker(page)).toBeFocused();
});

test('the version can be changed by keyboard', async ({ page }) => {
  await page.goto('/');
  for (let i = 0; i < 5; i++) {
    await page.keyboard.press('Tab');
    if (await picker(page).evaluate((el) => el === document.activeElement)) break;
  }
  await expect(picker(page)).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expectVersion(page, versions[1]);
  await expect(page).toHaveURL(`/?v=${versions[1]}`);
});

test('arrowing quickly through versions leaves one history entry', async ({ page }) => {
  await page.goto('/');
  await picker(page).focus();
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowDown');
  await expectVersion(page, versions[3]);
  await expect(page).toHaveURL(`/?v=${versions[3]}`);
  await page.goBack();
  await expect(page).toHaveURL('/');
  await expectVersion(page, latest);
});

test('unhurried changes each get a history entry', async ({ page }) => {
  await page.clock.install();
  await page.goto('/');
  await picker(page).selectOption(middle);
  await page.clock.fastForward(5000);
  await picker(page).selectOption(oldest);
  await page.goBack();
  await expect(page).toHaveURL(`/?v=${middle}`);
  await expectVersion(page, middle);
});

test('the focused dropdown has a visible outline', async ({ page }) => {
  await page.goto('/');
  await picker(page).focus();
  await expect(picker(page)).toHaveCSS('outline-style', 'solid');
  await expect(picker(page)).toHaveCSS('outline-width', '3px');
});

test('a shared link still shows everything when the script fails', async ({ page }) => {
  // Only the rewind script calls get(); the inline one that hides the page calls has().
  await page.addInitScript(() => {
    URLSearchParams.prototype.get = () => {
      throw new Error('Broken on purpose');
    };
  });
  const failed = page.waitForEvent('pageerror');
  await page.goto(`/?v=${oldest}`);
  expect((await failed).message).toBe('Broken on purpose');
  await expect(visibleReleases(page)).toHaveCount(versions.length);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.locator('header').getByText(`v${latest}`).first()).toBeVisible();
  await expect(picker(page)).toBeHidden();
});

for (const path of ['/', `/?v=${oldest}`]) {
  test(`nothing overflows sideways at 320px on ${path}`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto(path);
    await page
      .locator('details')
      .evaluateAll((els) => els.forEach((el) => el.setAttribute('open', '')));
    const overflow = await page.evaluate(() => {
      const { scrollWidth, clientWidth } = document.documentElement;
      return scrollWidth - clientWidth;
    });
    expect(overflow).toBeLessThanOrEqual(0);
  });
}

test('field values are read whatever quotes the YAML uses', () => {
  for (const yaml of [`"It's fine"`, `'It''s fine'`, `It's fine`]) {
    expect(readField(`version: "x"\ntitle: ${yaml}\nwhen: "y"`, 'title')).toBe("It's fine");
  }
});

test('no request leaves the site', async ({ page, baseURL }) => {
  const origins = new Set<string>();
  page.on('request', (request) => {
    if (!request.url().startsWith('data:')) origins.add(new URL(request.url()).origin);
  });
  await page.goto('/', { waitUntil: 'networkidle' });
  expect([...origins]).toEqual([baseURL]);
});

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('everything is readable and no control is shown', async ({ page }) => {
    await page.goto(`/?v=${oldest}`);
    await expect(visibleReleases(page)).toHaveCount(versions.length);
      await expect(docItems(page)).toHaveCount(articles.length);
    await expect(page.locator('main').getByText(`v${latest}`, { exact: true }).first()).toBeVisible();
    await expect(page.locator('select')).toBeHidden();
    await expect(page.getByRole('button')).toHaveCount(0);
    await expect(page.getByText('Pick an older version')).toBeHidden();
  });
});
