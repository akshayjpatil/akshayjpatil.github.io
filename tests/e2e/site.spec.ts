import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { versions } from './releases';

test('an unknown address gets a page that links home', async ({ page }) => {
  const response = await page.goto('/no/such/page');
  expect(response!.status()).toBe(404);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'This version was never released.',
  );
  await page.getByRole('link', { name: 'Go to the latest version' }).click();
  await expect(page).toHaveURL('/');
});

for (const path of ['/play/', '/no/such/page']) {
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

for (const path of ['/', '/play/']) {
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
const dist = fileURLToPath(new URL('../../dist', import.meta.url));
const builtFiles = () => readdirSync(dist, { recursive: true, encoding: 'utf8' });
const textFiles = () =>
  builtFiles().filter((name) => /\.(html|js|mjs|css|json|xml|txt|svg|webmanifest)$/.test(name));

function expectAbsent(forbidden: Record<string, RegExp>) {
  for (const file of textFiles()) {
    const text = readFileSync(join(dist, file), 'utf8');
    for (const [label, pattern] of Object.entries(forbidden)) {
      expect(pattern.exec(text)?.[0], `${label} in ${file}`).toBeUndefined();
    }
  }
}

test('the built site contains no private details', () => {
  expect(textFiles()).toEqual(
    expect.arrayContaining(['index.html', '404.html', 'robots.txt', join('play', 'index.html')]),
  );
  expectAbsent({
    'an email address': /mailto:|[\w.+-]+@[\w-]+\.[a-z]{2,}/i,
    'a phone number': /\btel:|\(?\b\d{3}\)?[-. ]\d{3}[-. ]\d{4}\b/,
  });
});

test('the built site has no résumé or work history', () => {
  expect(builtFiles().filter((name) => name.startsWith('resume'))).toEqual([]);
  expectAbsent({
    'a résumé': /r(é|&eacute;)sum(é|&eacute;)|\/resume\b/i,
    'an employer or school': /Homesite|Marlabs|\bADP\b|thegeneral|CostcoChoice|Pace University/i,
  });
});

test('the favicon shows the latest major version', () => {
  const svg = readFileSync(join(dist, 'favicon.svg'), 'utf8');
  expect(svg).toContain(`<title>v${versions[0].split('.')[0]}</title>`);
});
