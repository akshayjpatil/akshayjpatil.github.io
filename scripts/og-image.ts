/** Draws public/og.png, the link preview image, in the site's own type and colours. */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { profile } from '../src/data/profile.ts';

const path = (relative: string) => fileURLToPath(new URL(`../${relative}`, import.meta.url));
const font = readFileSync(
  path('node_modules/@fontsource-variable/schibsted-grotesk/files/schibsted-grotesk-latin-wght-normal.woff2'),
  'base64',
);

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, colorScheme: 'light' });
await page.setContent(`
  <style>
    @font-face { font-family: 'Schibsted Grotesk Variable'; font-weight: 400 900; src: url(data:font/woff2;base64,${font}) }
    ${readFileSync(path('src/styles/tokens.css'), 'utf8')}
    body { display: flex; flex-direction: column; justify-content: center; box-sizing: border-box; height: 630px; margin: 0; padding: 80px; background: var(--paper); color: var(--ink); font-family: var(--font-text) }
    p { margin: 0; line-height: 1.2 }
    .name { font-size: 80px; font-weight: 700; letter-spacing: -0.02em }
    .intro { margin-top: 20px; font-size: 40px }
  </style>
  <p class="name">${profile.name}</p>
  <p class="intro">${profile.intro}</p>
`);
await page.evaluate(() => document.fonts.ready);
await page.screenshot({ path: path('public/og.png') });
await browser.close();
