import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { education, profile, skills } from '../../src/data/profile';
import { releaseKind } from '../../src/lib/versions';
import { field, versions } from './releases';

const titles = (kept: string[]) => kept.map((version) => field(version, 'title'));
const jobs = versions.filter((v) => releaseKind(v) === 'major' && v !== '1.0.0');
const projects = versions.filter((v) => releaseKind(v) === 'minor');

const section = (page: Page, name: string) => page.getByRole('region', { name });
const entryTitles = (page: Page, name: string) =>
  section(page, name).getByRole('heading', { level: 3 });
const printButton = (page: Page) => page.getByRole('button', { name: 'Print or save as PDF' });
const backLink = (page: Page) => page.getByRole('link', { name: 'Back to the changelog' });

/** WCAG relative luminance of a computed `rgb()` colour. */
function luminance(color: string) {
  const [r, g, b] = color.match(/[\d.]+/g)!.map((value) => {
    const c = Number(value) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

test('the résumé lists jobs, projects, skills and education', async ({ page }) => {
  await page.goto('/resume/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(profile.name);
  expect(jobs.length).toBeGreaterThanOrEqual(3);
  expect(projects.length).toBeGreaterThanOrEqual(2);
  await expect(entryTitles(page, 'Experience')).toHaveText(titles(jobs));
  await expect(entryTitles(page, 'Open source')).toHaveText(titles(projects));
  for (const { label, items } of skills) {
    const row = section(page, 'Skills').getByRole('listitem').filter({ hasText: label });
    await expect(row).toContainText(items.join(', '));
  }
  await expect(section(page, 'Education')).toContainText(education.degree);
  await expect(section(page, 'Education')).toContainText(education.school);
});

test('the résumé leaves out hobbies and version numbers', async ({ page }) => {
  await page.goto('/resume/');
  const text = await page.locator('main').innerText();
  for (const version of versions) expect(text).not.toContain(version);
  await expect(page.getByRole('heading', { level: 3 })).toHaveCount(
    jobs.length + projects.length + 1, // and the degree
  );
});

test('caveman is credited to its author', async ({ page }) => {
  await page.goto('/resume/');
  await expect(
    page.getByText('Caveman is an open source project by Julius Brussee.'),
  ).toBeVisible();
});

test('the résumé links to GitHub, LinkedIn and the changelog', async ({ page }) => {
  await page.goto('/resume/');
  for (const { url } of profile.links.filter(({ label }) => label !== 'npm')) {
    await expect(page.locator(`header a[href="${url}"]`)).toBeVisible();
  }
  await expect(backLink(page)).toHaveAttribute('href', '/');
});

test('the print button opens the print dialog', async ({ page }) => {
  await page.addInitScript(() => {
    window.print = () => document.body.setAttribute('data-printed', '');
  });
  await page.goto('/resume/');
  await printButton(page).click();
  await expect(page.locator('body')).toHaveAttribute('data-printed');
});

test.describe('printing from dark mode', () => {
  test.use({ colorScheme: 'dark' });

  test('the résumé fits one Letter page', async ({ page }) => {
    await page.goto('/resume/', { waitUntil: 'networkidle' });
    await expect(entryTitles(page, 'Experience')).toHaveCount(jobs.length);
    const pdf = (await page.pdf({ format: 'Letter', preferCSSPageSize: true })).toString('latin1');
    expect(pdf.match(/\/Type\s*\/Page(?!s)/g)).toHaveLength(1);
    expect(pdf).toMatch(/\/MediaBox\s*\[0 0 612 792\]/);
  });

  test('it prints dark text on white, 9pt or larger, without the controls', async ({ page }) => {
    await page.goto('/resume/');
    await page.emulateMedia({ media: 'print', colorScheme: 'dark' });
    await expect(page.locator('html')).toHaveCSS('background-color', 'rgb(255, 255, 255)');
    await expect(printButton(page)).toBeHidden();
    await expect(backLink(page)).toBeHidden();

    const text = await page.locator('main :visible').evaluateAll((els) =>
      els
        .filter((el) => [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim()))
        .map((el) => {
          const { color, fontSize } = getComputedStyle(el);
          return { color, px: parseFloat(fontSize) };
        }),
    );
    expect(text.length).toBeGreaterThan(20);
    expect(Math.min(...text.map(({ px }) => px))).toBeGreaterThanOrEqual(12); // 12px is 9pt
    for (const { color } of text) {
      expect(1.05 / (luminance(color) + 0.05)).toBeGreaterThanOrEqual(4.5);
    }
  });
});

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('the résumé is complete and has no print button', async ({ page }) => {
    await page.goto('/resume/');
    await expect(entryTitles(page, 'Experience')).toHaveText(titles(jobs));
    await expect(page.getByText('Julius Brussee')).toBeVisible();
    await expect(page.getByRole('button')).toHaveCount(0);
  });
});

test('an unknown address gets a page that links home', async ({ page }) => {
  const response = await page.goto('/no/such/page');
  expect(response!.status()).toBe(404);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'This version was never released.',
  );
  await page.getByRole('link', { name: 'Go to the latest version' }).click();
  await expect(page).toHaveURL('/');
});

for (const path of ['/resume/', '/no/such/page']) {
  test(`nothing overflows sideways at 320px on ${path}`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto(path);
    const overflow = await page.evaluate(() => {
      const { scrollWidth, clientWidth } = document.documentElement;
      return scrollWidth - clientWidth;
    });
    expect(overflow).toBeLessThanOrEqual(0);
  });
}

for (const path of ['/', '/resume/', '/play/']) {
  test(`${path} describes itself to search engines and link previews`, async ({
    page,
    request,
  }) => {
    await page.goto(path);
    const url = `https://akshayjpatil.github.io${path}`;
    const meta = (key: string) => page.locator(`meta[property="${key}"], meta[name="${key}"]`);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', url);
    await expect(meta('og:url')).toHaveAttribute('content', url);
    await expect(meta('og:title')).toHaveAttribute('content', await page.title());
    await expect(meta('twitter:card')).toHaveAttribute('content', 'summary_large_image');
    await expect(meta('og:image')).toHaveAttribute(
      'content',
      'https://akshayjpatil.github.io/og.png',
    );
    for (const file of ['/og.png', '/favicon.svg', '/robots.txt']) {
      expect((await request.get(file)).status(), file).toBe(200);
    }
  });
}

// Playwright builds the site before any test runs, so dist/ is always current.
test('the built site contains no private details', () => {
  const dist = fileURLToPath(new URL('../../dist', import.meta.url));
  const files = readdirSync(dist, { recursive: true, encoding: 'utf8' }).filter((name) =>
    /\.(html|js|mjs|css|json|xml|txt|svg|webmanifest)$/.test(name),
  );
  expect(files).toEqual(
    expect.arrayContaining([
      'index.html',
      '404.html',
      'robots.txt',
      join('resume', 'index.html'),
      join('play', 'index.html'),
    ]),
  );
  const forbidden = {
    'an email address': /mailto:|[\w.+-]+@[\w-]+\.[a-z]{2,}/i,
    'a phone number': /\btel:|\(?\b\d{3}\)?[-. ]\d{3}[-. ]\d{4}\b/,
  };
  for (const file of files) {
    const text = readFileSync(join(dist, file), 'utf8');
    for (const [label, pattern] of Object.entries(forbidden)) {
      expect(pattern.exec(text)?.[0], `${label} in ${file}`).toBeUndefined();
    }
  }
});
