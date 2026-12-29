/**
 * Takes src/assets/opening-*.avif, the still pictures of the opening scene that
 * the page can show while the real game loads. Run it again after the world changes.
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

  for (const { name, width, height } of SHOTS) {
    // Without motion, the scene before a flight is one still picture.
    const page = await browser.newPage({
      viewport: { width, height },
      deviceScaleFactor: 1,
      reducedMotion: 'reduce',
    });
    page.setDefaultTimeout(PATIENCE_MS);
    await page.addInitScript((height) => {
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
          [data-jet] { height: ${height}px !important }
          [data-jet] .layer, [data-jet] .poster { display: none !important }
          [data-jet] .view { opacity: 1 !important; transition: none !important }
        `;
        document.head.append(style);
      });
    }, height);
    await page.goto(`http://localhost:${server.address.port}/`);
    await page.locator('[data-jet][data-ready]').waitFor();

    // Draw once more, and wait until it is done.
    const size = await page.evaluate(async () => {
      const { renderer, draw } = (window as any).jetStudio;
      draw();
      await renderer.drawn();
      const canvas = document.querySelector<HTMLCanvasElement>('[data-jet] canvas')!;
      return `${canvas.width}x${canvas.height}`;
    });
    if (size !== `${width}x${height}`) throw new Error(`The ${name} canvas is ${size}`);

    const png = await page.locator('[data-jet] canvas').screenshot();
    const file = `src/assets/opening-${name}.avif`;
    const { size: bytes } = await sharp(png).avif({ quality: QUALITY, effort: 9 }).toFile(`${root}/${file}`);
    console.log(`${file}: ${width}x${height}, ${(bytes / 1024).toFixed(1)} KB`);
    await page.close();
  }
} finally {
  await browser?.close();
  await server.stop();
}
