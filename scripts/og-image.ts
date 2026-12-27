/** Draws public/og.png, the link preview image, in the site's own type and colours. */
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { profile } from '../src/data/profile.ts';
import { compareVersions, majorOf } from '../src/lib/versions.ts';

const path = (relative: string) => fileURLToPath(new URL(`../${relative}`, import.meta.url));
const releases = path('src/content/releases');

const versions = readdirSync(releases)
  .map((name) => name.replace(/\.md$/, ''))
  .sort(compareVersions);
const latest = versions.at(-1)!;
const major = readFileSync(`${releases}/${majorOf(latest, versions)}.md`, 'utf8');
const role = /^roleThen:\s*["']?(.+?)["']?\s*$/m.exec(major)![1];

const font = (file: string) =>
  `url(data:font/woff2;base64,${readFileSync(path(`node_modules/@fontsource-variable/${file}`), 'base64')})`;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, colorScheme: 'light' });
await page.setContent(`
  <style>
    @font-face { font-family: 'Martian Mono Variable'; font-weight: 100 800; src: ${font('martian-mono/files/martian-mono-latin-standard-normal.woff2')} }
    @font-face { font-family: 'Schibsted Grotesk Variable'; font-weight: 400 900; src: ${font('schibsted-grotesk/files/schibsted-grotesk-latin-wght-normal.woff2')} }
    ${readFileSync(path('src/styles/tokens.css'), 'utf8')}
    body { display: flex; flex-direction: column; justify-content: space-between; box-sizing: border-box; height: 630px; margin: 0; padding: 72px 80px 80px; background: var(--paper); color: var(--ink); font-family: var(--font-text) }
    p { margin: 0; line-height: 1.2 }
    .name { font-size: 72px; font-weight: 750; letter-spacing: -0.02em }
    .role { margin-top: 12px; font-size: 40px }
    .version { margin-left: -0.03em; color: var(--teal); font: 700 230px/1 var(--font-version) }
  </style>
  <div><p class="name">${profile.name}</p><p class="role">${role}</p></div>
  <p class="version">v${latest}</p>
`);
await page.evaluate(() => document.fonts.ready);
await page.screenshot({ path: path('public/og.png') });
await browser.close();
