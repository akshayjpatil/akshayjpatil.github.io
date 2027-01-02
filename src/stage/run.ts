/**
 * What the games have in common: the states of a stage and its buttons, the keys,
 * when to draw and when to rest, and what to do when the visitor or the graphics
 * card goes away.
 */
import type { WebGPURenderer } from 'three/webgpu';
import type { Renderer } from '../jet/renderer';
import { fullScreen } from './full';
import { watchForLoss } from './lost';
import { createPace, type Eased } from './pace';

export type State = 'idle' | 'playing' | 'paused' | 'over';

/** Right and up are 1. */
const KEYS: Record<string, readonly [x: number, y: number]> = {
  ArrowUp: [0, 1],
  KeyW: [0, 1],
  ArrowDown: [0, -1],
  KeyS: [0, -1],
  ArrowLeft: [-1, 0],
  KeyA: [-1, 0],
  ArrowRight: [1, 0],
  KeyD: [1, 0],
};
/** The idle scene comes to rest after this long, slowing down over the last part (WCAG 2.2.2). */
const IDLE_MS = 5000;
const IDLE_SLOWING_MS = 1500;

export interface StageWorld extends Eased {
  resize(width: number, height: number): void;
  prepare(three: WebGPURenderer): Promise<void>;
}

/** A game as the stage sees it. */
export interface Play {
  world: StageWorld;
  /** Moves the world on by `dt`, with the game if one is being played, and brings the gauges up to date. */
  step(dt: number): void;
  draw(three: WebGPURenderer): void;
  /** Shows the scene from before a game without moving it on. */
  pose(): void;
  /** Whether something still moves after a game has ended. */
  busy(): boolean;
  /** Whether the game being played has been lost or won, though the stage does not say so yet. */
  ended(): boolean;
  /** Says how the game ended, and calls `end`. */
  finish(): void;
  /** Forgets a finger on the stage. */
  release(): void;
  /** Leaves the game for the scene before it. */
  leave(): void;
  /** There is a new graphics card. The world has to be made ready for it before it is drawn again. */
  renewed(three: WebGPURenderer): Promise<void> | void;
}

/** Finds the parts of a stage, which are named `data-<game>-<part>`. */
export const partsOf =
  (stage: HTMLElement, game: string) =>
  <T extends HTMLElement>(part: string) =>
    stage.querySelector<T>(`[data-${game}-${part}]`)!;

export const setText = (element: HTMLElement, text: string) => {
  if (element.textContent !== text) element.textContent = text;
};

export const calm = matchMedia('(prefers-reduced-motion: reduce)');

export function runStage(stage: HTMLElement, name: string, opened: Renderer, play: Play, onLost: () => void) {
  const { world } = play;
  const find = partsOf(stage, name);
  const canvas = find('canvas');
  const news = find('news');
  const startButton = find('start');
  const againButton = find('again');
  const full = fullScreen(stage);
  let renderer = opened;
  const pace = createPace(world, () => renderer);
  let state: State = 'idle';
  let inView = true;
  let frame = 0;
  let last = 0;
  let resting = false;
  let recovering = false;
  let closed = false;
  /** Drawing any sooner would hold the page up until every material is ready. */
  let prepared = false;
  /** When the idle scene comes to rest. Set by its first frame. */
  let restAt: number | null = null;
  const held = new Set<string>();

  function setState(next: State) {
    state = next;
    stage.dataset.state = next;
  }

  const draw = () => {
    if (prepared && !recovering && !closed) play.draw(renderer.three);
  };

  const shouldRun = () =>
    prepared &&
    !recovering &&
    !closed &&
    inView &&
    !document.hidden &&
    (state === 'playing' ||
      (state === 'idle' && !calm.matches && (restAt === null || performance.now() < restAt)) ||
      (state === 'over' && play.busy()));

  async function rest() {
    resting = true;
    await pace.rest();
    resting = false;
    run(false);
  }

  function tick(now: number) {
    frame = 0;
    if (!shouldRun()) return;
    let dt = Math.min((now - last) / 1000, 0.1);
    pace.judge(now - last);
    last = now;
    if (state === 'idle') {
      restAt ??= now + IDLE_MS;
      dt *= Math.min(1, Math.max(0, (restAt - now) / IDLE_SLOWING_MS));
    }
    play.step(dt);
    draw();
    if (world.isPlain || !pace.quick) void rest();
    else run();
  }

  function run(afresh = true) {
    if (frame || resting || !shouldRun()) return;
    // The first step after a stop covers no time.
    if (afresh && performance.now() - last > 100) last = performance.now();
    frame = requestAnimationFrame(tick);
  }

  function letGo() {
    held.clear();
    play.release();
  }

  /** Gives the game the screen and the keys, from the start or from where it was paused. */
  function begin() {
    letGo();
    full.enter();
    canvas.focus({ preventScroll: true });
    setState('playing');
    run();
  }

  /** Shows the panel for a game that was lost or won. */
  function end() {
    // Keys that are still down stay in `held`, so that they do not scroll the page.
    play.release();
    const hadFocus = stage.contains(document.activeElement);
    setState('over');
    if (hadFocus) againButton.focus({ preventScroll: true });
  }

  function pause() {
    if (closed || state !== 'playing') return;
    if (play.ended()) return play.finish();
    letGo();
    setState('paused');
    news.textContent = 'Paused.';
  }

  function resume() {
    if (closed || state !== 'paused') return;
    news.textContent = '';
    begin();
  }

  function quit() {
    if (closed || state === 'idle') return;
    const hadFocus = stage.contains(document.activeElement);
    letGo();
    restAt = null;
    play.leave();
    setState('idle');
    full.leave();
    news.textContent = '';
    if (hadFocus) startButton.focus({ preventScroll: true });
    // Without motion there is no way back to see, so jump to the idle pose.
    if (calm.matches) play.pose();
    draw();
    run();
  }

  // Safari takes focus off the game when a button is pressed, which would pause
  // it and hide the button before the click arrives.
  stage.addEventListener('mousedown', (event) => {
    if ((event.target as Element).closest('button')) event.preventDefault();
  });
  find('resume').addEventListener('click', resume);
  for (const button of [find('quit'), ...stage.querySelectorAll(`[data-${name}-leave]`)]) {
    button.addEventListener('click', quit);
  }

  stage.addEventListener('keydown', (event) => {
    if (closed || state === 'idle' || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      return quit();
    }
    const steers = event.code in KEYS;
    if (state === 'playing') {
      if (steers) held.add(event.code);
      // Space would scroll the page, except on a button, which it presses.
      if (steers || (event.code === 'Space' && event.target === canvas)) event.preventDefault();
    } else if (steers && event.repeat && held.has(event.code)) {
      event.preventDefault();
    }
  });
  window.addEventListener('keyup', ({ code }) => held.delete(code));

  stage.addEventListener('focusout', ({ relatedTarget }) => {
    if (stage.contains(relatedTarget as Node | null)) return;
    pause();
    // Focus that has gone on to the rest of the page must not be left behind the game.
    if (relatedTarget instanceof Element) {
      full.leave(false);
      relatedTarget.scrollIntoView({ block: 'nearest' });
    }
  });
  // Escape, or a swipe, can take the screen back without asking the game.
  document.addEventListener('fullscreenchange', () => {
    if (document.fullscreenElement || full.leftAsAsked()) return;
    pause();
    full.leave();
  });

  function fit() {
    const { clientWidth, clientHeight } = canvas;
    if (closed) return;
    if (stage.hidden && !recovering) {
      // The other game is shown. A tiny picture gives back the memory of the last one.
      renderer.resize(16, 16);
      return draw();
    }
    if (!clientWidth || !clientHeight) return;
    world.resize(clientWidth, clientHeight);
    if (recovering) return;
    renderer.resize(clientWidth, clientHeight);
    draw();
  }

  new ResizeObserver(fit).observe(canvas);
  new IntersectionObserver(
    (entries) => {
      const entry = entries.at(-1)!;
      inView = entry.isIntersecting;
      if (entry.intersectionRatio < 0.5) pause();
      run();
    },
    { threshold: [0, 0.5] },
  ).observe(stage);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return pause();
    // Some browsers drop the picture of a hidden tab.
    draw();
    run();
  });
  calm.addEventListener('change', () => {
    if (state === 'idle') play.pose();
    draw();
    run();
  });
  watchForLoss(canvas, opened, {
    lost() {
      recovering = true;
      pause();
    },
    async renewed(next) {
      renderer = next;
      if (renderer.software) world.makePlain();
      await play.renewed(renderer.three);
      recovering = false;
      fit();
      run();
    },
    gone() {
      closed = true;
      full.leave();
      cancelAnimationFrame(frame);
      onLost();
    },
  });
  setState('idle');

  return {
    get state() {
      return state;
    },
    get closed() {
      return closed;
    },
    get quick() {
      return pace.quick;
    },
    get renderer() {
      return renderer;
    },
    /** Which way the keys that are down point. Right and up are 1. */
    keys() {
      let [x, y] = [0, 0];
      for (const code of held) {
        x += KEYS[code][0];
        y += KEYS[code][1];
      }
      return { x: Math.sign(x), y: Math.sign(y) };
    },
    begin,
    end,
    draw,
    /** Draws the first picture. */
    async open() {
      if (renderer.software) world.makePlain();
      fit();
      await world.prepare(renderer.three);
      prepared = true;
      draw();
      // The first picture can take a slow graphics card seconds. A game may start meanwhile.
      void renderer
        .drawn()
        .catch(() => {})
        .then(() => {
          stage.dataset.ready = '';
          restAt = null;
          run();
        });
    },
  };
}
