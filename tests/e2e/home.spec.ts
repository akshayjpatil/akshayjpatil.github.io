import { expect, test, type Page } from '@playwright/test';
import saved from '../../src/data/contributions.json' with { type: 'json' };
import { articles, profile, projects } from '../../src/data/profile';
import { formatDate, summarize, totalLine } from '../../src/lib/contributions';
import { filled, today } from './filled';

const contributions = summarize(saved, new Date(today));

const section = (page: Page, name: string) => page.getByRole('region', { name, exact: true });

async function expectEverything(page: Page) {
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(profile.name);
  await expect(page.getByText(profile.intro)).toBeVisible();
  for (const { label, url } of profile.links) {
    await expect(page.getByRole('link', { name: label, exact: true })).toHaveAttribute('href', url);
    await expect(page.getByRole('link', { name: label, exact: true }).locator('svg')).toBeVisible();
  }

  for (const { name, summary, links } of projects) {
    await expect(section(page, 'Projects').getByRole('heading', { name })).toBeVisible();
    await expect(section(page, 'Projects').getByText(summary)).toBeVisible();
    for (const { label, url } of links) {
      const link = page.getByRole('link', { name: `${name} on ${label}`, exact: true });
      await expect(link).toHaveAttribute('href', url);
      await expect(link.locator('svg')).toBeVisible();
    }
  }

  const region = section(page, 'Contributions');
  await expect(region.getByText(totalLine(contributions))).toBeVisible();
  await expect(region.getByRole('heading', { level: 3 })).toHaveText(
    contributions.repos.map(({ repo }) => repo),
  );
  await expect(region.locator('.pulls > li')).toHaveCount(contributions.merged + contributions.open);
  for (const { repo, pulls } of contributions.repos) {
    const card = region
      .locator('.strip')
      .filter({ has: page.getByRole('heading', { name: repo, exact: true }) });
    await expect(card.getByRole('link', { name: repo, exact: true })).toHaveAttribute(
      'href',
      `https://github.com/${repo}`,
    );
    for (const [i, { number, title, createdAt, mergedAt }] of pulls.entries()) {
      const entry = card.locator('.pulls > li').nth(i);
      await expect(entry.getByRole('link', { name: title, exact: true })).toHaveAttribute(
        'href',
        `https://github.com/${repo}/pull/${number}`,
      );
      await expect(entry).toContainText(mergedAt ? 'Merged' : 'Open');
      await expect(entry).toContainText(formatDate(mergedAt ?? createdAt));
    }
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

test('certificates and the contact form stay away until their values are set', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('form')).toHaveCount(0);
  await expect(page.locator('a[href*="credly"]')).toHaveCount(0);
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
  // The filled site has every section.
  test(`text has enough contrast in ${colorScheme} mode`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    await page.goto(filled.url);
    const ratios = await page.evaluate(() => {
      const luminance = (colour: string) => {
        const [r, g, b] = colour.match(/\d+/g)!.map((part) => {
          const v = Number(part) / 255;
          return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      const behind = (el: Element | null): string => {
        const colour = getComputedStyle(el ?? document.documentElement).backgroundColor;
        return el && colour === 'rgba(0, 0, 0, 0)' ? behind(el.parentElement) : colour;
      };
      const text = 'h1, h2, h3, p, a, time, .state, label, input, textarea, button';
      return [...document.querySelectorAll(`main :is(${text})`)].map((el) => {
        const paper = luminance(behind(el));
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
