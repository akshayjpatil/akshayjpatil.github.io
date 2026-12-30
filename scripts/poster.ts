/**
 * Takes src/assets/opening-*.avif and isle-*.avif, the still pictures of each
 * game's opening scene that the page can show while the real one loads. Run it
 * again after a world changes, for one of them with `npm run poster jet` or `isle`.
 */
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium, type Browser } from '@playwright/test';
import { dev } from 'astro';
import sharp from 'sharp';

/** A wide one for desktops and a nearly square one for phones. The camera frames each its own way. */
const SHOTS = [
  { name: 'wide', width: 2880, height: 576 },
  { name: 'narrow', width: 1040, height: 1000 },
];
const GAMES = [
  { game: 'jet', file: 'opening' },
  { game: 'isle', file: 'isle' },
].filter(({ game }) => !process.argv[2] || process.argv[2] === game);
/** A processor takes a long while to draw the full world. */
const PATIENCE_MS = 300_000;
/** Keeps each file small, with no steps to be seen in the sky. */
const QUALITY = 46;

const root = fileURLToPath(new URL('..', import.meta.url));
const server = await dev({ root, logLevel: 'warn', devToolbar: { enabled: false } });
let browser: Browser | undefined;
try {
  browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  mkdirSync(`${root}/src/assets`, { recursive: true });

  for (const { game, file: prefix, name, width, height } of GAMES.flatMap((one) => SHOTS.map((shot) => ({ ...one, ...shot })))) {
    // Without motion, the scene before a flight is one still picture.
    const page = await browser.newPage({
      viewport: { width, height },
      deviceScaleFactor: 1,
      reducedMotion: 'reduce',
    });
    page.setDefaultTimeout(PATIENCE_MS);
    const stage = `[data-${game}]`;
    await page.addInitScript(({ stage, height }) => {
      // Draw with WebGL 2, and do not say that a processor does it, which would get the plain world.
      Object.defineProperty(Navigator.prototype, 'gpu', { get: () => undefined });
      const gl = WebGL2RenderingContext.prototype;
      const ask: (this: WebGL2RenderingContext, name: string) => unknown = gl.getExtension;
      Object.assign(gl, {
        getExtension(this: WebGL2RenderingContext, name: string) {
          return name === 'WEBGL_debug_renderer_info' ? null : ask.call(this, name);
        },
      });
      // Only the canvas, at the size of the picture.
      document.addEventListener('DOMContentLoaded', () => {
        const style = document.createElement('style');
        style.textContent = `
          ${stage} { height: ${height}px !important }
          ${stage} .layer, ${stage} .poster, .picker > * { display: none !important }
          ${stage} .view { opacity: 1 !important; transition: none !important }
        `;
        document.head.append(style);
      });
    }, { stage, height });
    await page.goto(`http://localhost:${server.address.port}/`);
    if (game !== 'jet') await page.locator(`input[value="${game}"]`).evaluate((input: HTMLInputElement) => input.click());
    await page.locator(`${stage}[data-ready]`).waitFor();

    // Draw once more, and wait until it is done.
    const size = await page.evaluate(async (game) => {
      const { renderer, draw } = (window as any)[`${game}Studio`];
      draw();
      await renderer.drawn();
      const canvas = document.querySelector<HTMLCanvasElement>(`[data-${game}-canvas] canvas`)!;
      return `${canvas.width}x${canvas.height}`;
    }, game);
    if (size !== `${width}x${height}`) throw new Error(`The ${game}'s ${name} canvas is ${size}`);

    const png = await page.locator(`[data-${game}-canvas] canvas`).screenshot();
    const file = `src/assets/${prefix}-${name}.avif`;
    const { size: bytes } = await sharp(png).avif({ quality: QUALITY, effort: 9 }).toFile(`${root}/${file}`);
    console.log(`${file}: ${width}x${height}, ${(bytes / 1024).toFixed(1)} KB`);
    await page.close();
  }
} finally {
  await browser?.close();
  await server.stop();
}
