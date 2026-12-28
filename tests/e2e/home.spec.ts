import { expect, test, type Page } from '@playwright/test';
import { articles, contributions, profile, projects } from '../../src/data/profile';

const section = (page: Page, name: string) => page.getByRole('region', { name, exact: true });

async function expectEverything(page: Page) {
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(profile.name);
  await expect(page.getByText(profile.intro)).toBeVisible();
  for (const { label, url } of profile.links) {
    await expect(page.getByRole('link', { name: label, exact: true })).toHaveAttribute('href', url);
  }

  for (const { name, summary, links } of projects) {
    await expect(section(page, 'Projects').getByRole('heading', { name })).toBeVisible();
    await expect(section(page, 'Projects').getByText(summary)).toBeVisible();
    for (const { label, url } of links) {
      const link = page.getByRole('link', { name: `${name} on ${label}`, exact: true });
      await expect(link).toHaveAttribute('href', url);
    }
  }

  const entries = section(page, 'Contributions').getByRole('listitem');
  await expect(entries).toHaveCount(contributions.length);
  for (const [i, { repo, pull, summary, year, status }] of contributions.entries()) {
    await expect(entries.nth(i).getByRole('link')).toHaveAttribute(
      'href',
      `https://github.com/${repo}/pull/${pull}`,
    );
    await expect(entries.nth(i)).toContainText(summary);
    await expect(entries.nth(i)).toContainText(status, { ignoreCase: true });
    if (year) await expect(entries.nth(i)).toContainText(String(year));
  }

  const links = section(page, 'Writing').getByRole('link');
  await expect(links).toHaveText(articles.map(({ title }) => title));
}

test('the page shows the projects, contributions and articles', async ({ page }) => {
  await page.goto('/');
  await expectEverything(page);
  await expect(page.getByRole('heading', { level: 2 })).toHaveText([
    'Projects',
    'Contributions',
    'Writing',
  ]);
});

test('no request leaves the site', async ({ page, baseURL }) => {
  const origins = new Set<string>();
  page.on('request', (request) => {
    if (!request.url().startsWith('data:')) origins.add(new URL(request.url()).origin);
  });
  await page.goto('/', { waitUntil: 'networkidle' });
  expect([...origins]).toEqual([baseURL]);
});

test('a focused link has a visible outline', async ({ page }) => {
  await page.goto('/');
  const link = page.getByRole('link', { name: 'GitHub', exact: true });
  await link.focus();
  await expect(link).toHaveCSS('outline-style', 'solid');
  await expect(link).toHaveCSS('outline-width', '3px');
});

for (const colorScheme of ['light', 'dark'] as const) {
  test(`text has enough contrast in ${colorScheme} mode`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    await page.goto('/');
    const ratios = await page.evaluate(() => {
      const luminance = (colour: string) => {
        const [r, g, b] = colour.match(/\d+/g)!.map((part) => {
          const v = Number(part) / 255;
          return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      const paper = luminance(getComputedStyle(document.documentElement).backgroundColor);
      return [...document.querySelectorAll('main :is(h1, h2, h3, p, a)')].map((el) => {
        const text = luminance(getComputedStyle(el).color);
        return (Math.max(text, paper) + 0.05) / (Math.min(text, paper) + 0.05);
      });
    });
    expect(ratios.length).toBeGreaterThan(0);
    expect(Math.min(...ratios)).toBeGreaterThanOrEqual(4.5);
  });
}

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('everything is there and no control is shown', async ({ page }) => {
    await page.goto('/');
    await expectEverything(page);
    await expect(page.getByRole('button')).toHaveCount(0);
  });
});
