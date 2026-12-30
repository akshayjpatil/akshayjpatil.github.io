/** Watches how long pictures take, and asks less of a graphics card that cannot keep up. */
import type { Renderer } from '../jet/renderer';

/** When frames take longer than this, on average, the next ones are made simpler. */
const SLOW_MS = 40;
const FRAMES_TO_JUDGE = 45;
/** Judges a very slow graphics card sooner. */
const MS_TO_JUDGE = 1500;
/** Slower than this, it is not worth trying anything between the full world and the plain one. */
const HOPELESS_MS = 250;
/** The longest rest between two pictures that a processor draws. */
const MOST_REST_MS = 200;

/** What a world can leave out. */
export interface Eased {
  simple: boolean;
  readonly isPlain: boolean;
  makePlain(): void;
}

export function createPace(world: Eased, rendererNow: () => Renderer) {
  let judged = { frames: 0, ms: 0 };
  let quick = false;
  /** The next frame also makes the change to a simpler world, which says nothing about its speed. */
  let changing = false;

  /** For a processor that has to do the drawing, or a graphics card that is no faster. */
  function goPlain() {
    world.makePlain();
    while (rendererNow().ease(0.5));
  }

  return {
    /** Whether the graphics card has been seen to keep up. */
    get quick() {
      return quick;
    },
    /** Takes note of how long a frame took. First come fewer pixels, then a simpler world. */
    judge(ms: number) {
      if (!ms || world.isPlain) return;
      if (changing) return void (changing = false);
      judged.frames++;
      judged.ms += ms;
      if (judged.frames < 2 || (judged.frames < FRAMES_TO_JUDGE && judged.ms < MS_TO_JUDGE)) return;
      const average = judged.ms / judged.frames;
      quick = average <= SLOW_MS;
      if (average > HOPELESS_MS) goPlain();
      else if (average > SLOW_MS && !rendererNow().ease(1)) {
        if (world.simple && !rendererNow().ease(0.5)) goPlain();
        changing = !world.simple;
        world.simple = true;
      }
      judged = { frames: 0, ms: 0 };
    },
    /**
     * Waits for the last picture, because pictures that queue up would keep the
     * rest of the page from responding. A processor then rests for as long as the
     * picture kept it busy.
     */
    async rest() {
      const from = performance.now();
      await Promise.race([rendererNow().drawn().catch(() => {}), rendererNow().lost]);
      const wait = world.isPlain ? Math.min(performance.now() - from, MOST_REST_MS) : 0;
      if (wait) await new Promise((resolve) => setTimeout(resolve, wait));
    },
  };
}
