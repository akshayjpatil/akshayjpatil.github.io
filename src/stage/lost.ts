/** Some drivers drop the GPU now and then. This asks for it back, but not for ever. */
import { createRenderer, type Renderer } from '../jet/renderer';

/** A GPU that is lost this many times within the period is not worth asking for again. */
const MAX_LOSSES = 3;
const LOSS_PERIOD_MS = 60_000;

/** Resolves at once, or as soon as the visitor comes back to this tab. */
const whenVisible = () =>
  new Promise<void>((resolve) => {
    const check = () => {
      if (document.hidden) return;
      document.removeEventListener('visibilitychange', check);
      resolve();
    };
    document.addEventListener('visibilitychange', check);
    check();
  });

export interface Losses {
  /** The graphics card has gone. Nothing can be drawn until `renewed`. */
  lost(): void;
  /** There is a new renderer to draw with. */
  renewed(renderer: Renderer): Promise<void>;
  /** There will not be another one. */
  gone(): void;
}

export function watchForLoss(holder: HTMLElement, first: Renderer, told: Losses) {
  const losses: number[] = [];
  const watch = (renderer: Renderer) =>
    void renderer.lost.then(async () => {
      told.lost();
      const now = performance.now();
      losses.push(now);
      try {
        if (losses.filter((at) => now - at < LOSS_PERIOD_MS).length >= MAX_LOSSES) {
          throw new Error('The GPU keeps getting lost');
        }
        await whenVisible();
        renderer.close();
        const next = await createRenderer(holder);
        await told.renewed(next);
        watch(next);
      } catch {
        told.gone();
      }
    });
  watch(first);
}
