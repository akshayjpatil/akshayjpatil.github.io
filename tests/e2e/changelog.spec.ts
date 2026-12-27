import { expect, test, type Page } from '@playwright/test';
import { articles, highlights } from '../../src/data/profile';
import { isVisibleAt, majorOf, releaseKind } from '../../src/lib/versions';
import { field, readField, versions } from './releases';

const latest = versions[0];

const versionsAt = (current: string) => versions.filter((v) => isVisibleAt(v, current));
const roleAt = (current: string) => field(majorOf(current, versions), 'roleThen');

const picker = (page: Page) => page.getByRole('combobox', { name: 'Version' });
const visibleReleases = (page: Page) => page.locator('[data-release]:visible');
const heading = (page: Page, name: string) => page.getByRole('heading', { level: 2, name });
const highlightItems = (page: Page) =>
  page.getByRole('region', { name: 'Highlights' }).getByRole('listitem');
const docItems = (page: Page) => page.getByRole('region', { name: 'Docs' }).getByRole('listitem');

async function expectVersion(page: Page, version: string) {
  await expect(picker(page)).toHaveValue(version);
  const shown = visibleReleases(page);
  const expected = versionsAt(version);
  await expect(shown).toHaveCount(expected.length);
  expect(
    await shown.evaluateAll((els) => els.map((el) => el.getAttribute('data-since'))),
  ).toEqual(expected);
  await expect(page.locator('[data-role]')).toHaveText(roleAt(version));
}

test('the latest version shows everything', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Akshay Patil');
  await expectVersion(page, latest);
  await expect(visibleReleases(page)).toHaveCount(versions.length);
  for (const title of ['caveman', 'storybook-addon-semantic-version', 'MS in Computer Science']) {
    await expect(page.getByRole('heading', { level: 3, name: title })).toBeVisible();
  }
  await expect(highlightItems(page)).toHaveCount(highlights.length);
  await expect(docItems(page)).toHaveCount(articles.length);
  await expect(page.getByRole('button', { name: 'Back to latest' })).toBeHidden();
  await expect(page.getByRole('link', { name: 'Stable release' })).toHaveAttribute(
    'href',
    '/resume/',
  );
});

const openReleases = (page: Page) =>
  page
    .locator('[data-release]:has(details[open])')
    .evaluateAll((els) => els.map((el) => el.getAttribute('data-since')!));

test('the newest major and every minor start open', async ({ page }) => {
  await page.goto('/');
  const newestMajor = majorOf(latest, versions);
  expect(await openReleases(page)).toEqual(
    versions.filter((v) => v === newestMajor || releaseKind(v) === 'minor'),
  );
  await expect(page.getByRole('img', { name: /Storybook/ })).toBeVisible();
  // 1.0.0 has no body and no image, so there is nothing to open.
  await expect(page.locator('[data-since="1.0.0"] details')).toHaveCount(0);
});

test('rewinding opens the current major and closes nothing', async ({ page }) => {
  await page.goto('/');
  await page.locator('[data-since="2.0.0"] summary').click();
  await picker(page).selectOption('3.0.0');
  await expect(page.locator('[data-since="3.0.0"] details')).toHaveAttribute('open');
  await expect(page.locator('[data-since="2.0.0"] details')).toHaveAttribute('open');
  await page.getByRole('button', { name: 'Back to latest' }).click();
  expect(await openReleases(page)).toEqual(expect.arrayContaining(['3.0.0', '2.0.0']));
});

test('versions are shown with a "v" and the newest is marked', async ({ page }) => {
  await page.goto('/');
  expect((await picker(page).locator('option').allTextContents()).map((t) => t.trim())).toEqual(
    versions.map((v) => `v${v}`),
  );
  await expect(page.locator(`[data-since="${latest}"] .number`)).toHaveText(`v${latest}`);
  const marker = page.locator('header').getByText('Latest', { exact: true });
  await expect(marker).toBeVisible();
  await picker(page).selectOption('4.1.0');
  await expect(marker).toBeHidden();
});

test('"Back to latest" appears without moving anything', async ({ page }) => {
  await page.goto('/');
  // This browser cannot draw the jet game, whose stage goes away while the page loads.
  await expect(page.locator('[data-jet]')).toBeHidden();
  const below = page.getByRole('link', { name: 'Stable release' });
  const before = await below.boundingBox();
  // Same role as the latest version, so only the button differs.
  const major = majorOf(latest, versions);
  await picker(page).selectOption(major === latest ? versions[1] : major);
  await expect(page.getByRole('button', { name: 'Back to latest' })).toBeVisible();
  expect(await below.boundingBox()).toEqual(before);
});

test('choosing 3.0.0 rewinds the page', async ({ page }) => {
  await page.goto('/');
  await picker(page).selectOption('3.0.0');
  await expect(page).toHaveURL('/?v=3.0.0');
  await expectVersion(page, '3.0.0');
  for (const title of ['Full-Stack Engineer', 'Application Developer', 'MS in Computer Science']) {
    await expect(page.getByRole('heading', { level: 3, name: title, exact: true })).toBeVisible();
  }
  await expect(page.locator('[data-role]')).toHaveText('Full-stack engineer');
  await expect(page.locator('[data-place]')).toHaveText('Boston, MA');
  await expect(highlightItems(page)).toHaveCount(
    highlights.filter((h) => isVisibleAt(h.since, '3.0.0')).length,
  );
  await expect(page.getByText('Cut AI spending by 40% with a shared prompt library')).toBeHidden();
  await expect(heading(page, 'Docs')).toBeHidden();
  await expect(page.getByRole('status')).toHaveText('Showing v3.0.0, Full-stack engineer');
});

test('a shared link opens at its version', async ({ page }) => {
  await page.goto('/?v=2.0.0');
  await expectVersion(page, '2.0.0');
  await expect(page.locator('[data-place]')).toHaveText('Piscataway, NJ');
  await expect(heading(page, 'Highlights')).toBeHidden();
  await expect(heading(page, 'Docs')).toBeHidden();
});

test('a shared link never paints the latest version first', async ({ page }) => {
  // Record whether a later release is showing at every step of the page load.
  await page.addInitScript(() => {
    const seen: boolean[] = [];
    Object.assign(window, { seen });
    new MutationObserver(() => {
      const release = document.querySelector('[data-since="4.0.0"]');
      if (release) seen.push(release.checkVisibility({ visibilityProperty: true }));
    }).observe(document, { childList: true, subtree: true, attributes: true });
  });
  await page.goto('/?v=2.0.0');
  await expectVersion(page, '2.0.0');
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
  await picker(page).selectOption('3.0.0');
  await expectVersion(page, '3.0.0');
  await page.goBack();
  await expect(page).toHaveURL('/');
  await expectVersion(page, latest);
  await expect(docItems(page)).toHaveCount(articles.length);
  await page.goForward();
  await expect(page).toHaveURL('/?v=3.0.0');
  await expectVersion(page, '3.0.0');
});

test('"Back to latest" returns to the latest version', async ({ page }) => {
  await page.goto('/?v=2.0.0');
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
  await picker(page).selectOption('4.0.0');
  await page.clock.fastForward(5000);
  await picker(page).selectOption('3.0.0');
  await page.goBack();
  await expect(page).toHaveURL('/?v=4.0.0');
  await expectVersion(page, '4.0.0');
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
  await page.goto('/?v=2.0.0');
  expect((await failed).message).toBe('Broken on purpose');
  await expect(visibleReleases(page)).toHaveCount(versions.length);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.locator('header').getByText(`v${latest}`).first()).toBeVisible();
  await expect(picker(page)).toBeHidden();
});

for (const path of ['/', '/?v=2.0.0']) {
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
    expect(readField(`title: "x"\nroleThen: ${yaml}\nplaceThen: "y"`, 'roleThen')).toBe("It's fine");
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
    await page.goto('/?v=2.0.0');
    await expect(visibleReleases(page)).toHaveCount(versions.length);
    await expect(highlightItems(page)).toHaveCount(highlights.length);
    await expect(docItems(page)).toHaveCount(articles.length);
    await expect(page.locator('main').getByText(`v${latest}`, { exact: true }).first()).toBeVisible();
    await expect(page.locator('select')).toBeHidden();
    await expect(page.getByRole('button')).toHaveCount(0);
    await expect(page.getByText('Pick an older version')).toBeHidden();
  });
});
