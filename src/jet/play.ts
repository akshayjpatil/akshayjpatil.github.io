import { advance, HEIGHT, newGame, resize, scoreOf, speedAt, type Game } from '../lib/jet';
import { createRenderer, type Renderer } from './renderer';
import { readTheme, Scene } from './scene';

type State = 'idle' | 'playing' | 'paused' | 'over';

const STEER: Record<string, 1 | -1> = {
  ArrowUp: 1,
  KeyW: 1,
  ArrowDown: -1,
  KeyS: -1,
};
/** A finger moves the jet this much further than it moves itself. */
const DRAG_GAIN = 1.35;
/** Leaves the explosion to be seen before the score covers it. */
const CRASH_SECONDS = 1.1;
/** The idle scene comes to rest after this long, slowing down over the last part (WCAG 2.2.2). */
const IDLE_MS = 5000;
const IDLE_SLOWING_MS = 1500;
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

/** Runs the stage. Rejects when WebGPU cannot be used here. */
export async function openStage(stage: HTMLElement, onLost: () => void) {
  const find = <T extends HTMLElement>(name: string) =>
    stage.querySelector<T>(`[data-jet-${name}]`)!;
  const canvas = find<HTMLCanvasElement>('canvas');
  const hud = {
    score: find('score'),
    mach: find('mach'),
    hulls: find('hulls'),
    hullsText: find('hulls-text'),
  };
  const quitButton = find<HTMLButtonElement>('quit');
  const startButton = find<HTMLButtonElement>('start');
  const againButton = find<HTMLButtonElement>('again');
  const resumeButton = find<HTMLButtonElement>('resume');
  const finalScore = find('final');
  const best = find('best');
  const news = find('news');

  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const numbers = new Intl.NumberFormat('en-US');

  let renderer: Renderer = await createRenderer(canvas);
  let scene = new Scene(calm.matches);
  let state: State = 'idle';
  let game: Game | null = null;
  let width = 100;
  let highest = 0;
  let sinceCrash = 0;
  let inView = true;
  let frame = 0;
  let last = 0;
  let recovering = false;
  let closed = false;
  /** When the idle scene comes to rest. Set by its first frame. */
  let restAt: number | null = null;
  const losses: number[] = [];
  const held = new Set<string>();
  let drag: { pointer: number; fromY: number; fromHeight: number; to: number } | null = null;

  function setState(next: State) {
    state = next;
    stage.dataset.state = next;
  }

  const steer = () => {
    let direction = 0;
    for (const code of held) direction += STEER[code];
    return Math.sign(direction);
  };

  const setText = (element: HTMLElement, text: string) => {
    if (element.textContent !== text) element.textContent = text;
  };

  const hullsLeft = (hulls: number) => `${hulls} ${hulls === 1 ? 'hull' : 'hulls'} left`;

  function showHud() {
    if (!game) return;
    setText(hud.score, numbers.format(scoreOf(game)));
    setText(hud.mach, `Mach ${(speedAt(game.time) * 0.9).toFixed(1)}`);
    hud.hulls.dataset.left = String(game.hulls);
    setText(hud.hullsText, hullsLeft(game.hulls));
  }

  const draw = () => {
    if (!recovering && !closed) scene.draw(renderer, width, game);
  };

  const shouldRun = () =>
    !recovering &&
    !closed &&
    inView &&
    !document.hidden &&
    (state === 'playing' ||
      (state === 'idle' && !calm.matches && (restAt === null || performance.now() < restAt)) ||
      (state === 'over' && scene.effects.busy));

  function tick(now: number) {
    frame = 0;
    if (!shouldRun()) return;
    let dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    if (state === 'idle') {
      restAt ??= now + IDLE_MS;
      dt *= Math.min(1, Math.max(0, (restAt - now) / IDLE_SLOWING_MS));
    }
    const events =
      state === 'playing' && game && !game.over
        ? advance(game, { steer: steer(), dragTo: drag?.to }, dt, Math.random)
        : [];
    scene.advance(dt, game, events);
    for (const event of events) {
      if (event.type === 'hurt' && event.hulls) news.textContent = `Hit. ${hullsLeft(event.hulls)}.`;
    }
    draw();
    showHud();
    if (state === 'playing' && game?.over) {
      sinceCrash += dt;
      if (sinceCrash > CRASH_SECONDS) finish(game);
    }
    run();
  }

  function run() {
    if (frame || !shouldRun()) return;
    // The first step after a rest covers no time.
    if (performance.now() - last > 100) last = performance.now();
    frame = requestAnimationFrame(tick);
  }

  function letGo() {
    held.clear();
    drag = null;
  }

  function start(scroll = true) {
    if (closed) return;
    letGo();
    game = newGame(width);
    sinceCrash = 0;
    scene.rest();
    news.textContent = '';
    canvas.focus({ preventScroll: true });
    setState('playing');
    if (scroll) stage.scrollIntoView({ block: 'nearest' });
    showHud();
    run();
  }

  function finish(finished: Game) {
    const score = scoreOf(finished);
    const record = score > highest;
    const first = highest === 0;
    highest = Math.max(highest, score);
    finalScore.textContent = `${numbers.format(score)} points`;
    best.textContent = first ? '' : record ? 'Your best yet.' : `Your best is ${numbers.format(highest)}.`;
    // Keys that are still down stay in `held`, so that they do not scroll the page.
    drag = null;
    const hadFocus = stage.contains(document.activeElement);
    setState('over');
    if (hadFocus) againButton.focus({ preventScroll: true });
    news.textContent = `Shot down. ${finalScore.textContent}. ${best.textContent}`;
  }

  function pause() {
    if (closed || state !== 'playing' || !game) return;
    if (game.over) return finish(game);
    letGo();
    setState('paused');
    news.textContent = 'Paused.';
  }

  function resume() {
    if (closed || state !== 'paused') return;
    letGo();
    canvas.focus({ preventScroll: true });
    setState('playing');
    stage.scrollIntoView({ block: 'nearest' });
    news.textContent = '';
    run();
  }

  function quit() {
    if (closed || state === 'idle') return;
    const hadFocus = stage.contains(document.activeElement);
    letGo();
    game = null;
    restAt = null;
    scene.rest();
    setState('idle');
    news.textContent = '';
    if (hadFocus) startButton.focus({ preventScroll: true });
    // Without motion there is no flight back, so jump to the idle pose.
    if (calm.matches) scene = new Scene(true);
    draw();
    run();
  }

  // Safari takes focus off the game when a button is pressed, which would pause
  // it and hide the button before the click arrives.
  stage.addEventListener('mousedown', (event) => {
    if ((event.target as Element).closest('button')) event.preventDefault();
  });
  startButton.addEventListener('click', () => start());
  againButton.addEventListener('click', () => start());
  resumeButton.addEventListener('click', resume);
  for (const button of [quitButton, ...stage.querySelectorAll('[data-jet-leave]')]) {
    button.addEventListener('click', quit);
  }

  stage.addEventListener('keydown', (event) => {
    if (closed || state === 'idle' || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      return quit();
    }
    const steers = event.code in STEER;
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
    if (!stage.contains(relatedTarget as Node | null)) pause();
  });

  canvas.addEventListener('pointerdown', (event) => {
    if (state !== 'playing' || !game || drag || event.button !== 0) return;
    canvas.setPointerCapture(event.pointerId);
    const { y } = game.player;
    drag = { pointer: event.pointerId, fromY: event.clientY, fromHeight: y, to: y };
  });
  canvas.addEventListener('pointermove', (event) => {
    if (drag?.pointer !== event.pointerId) return;
    const moved = ((drag.fromY - event.clientY) / canvas.clientHeight) * HEIGHT;
    drag.to = drag.fromHeight + moved * DRAG_GAIN;
  });
  for (const type of ['pointerup', 'pointercancel'] as const) {
    canvas.addEventListener(type, ({ pointerId }) => {
      if (drag?.pointer === pointerId) drag = null;
    });
  }

  function fit() {
    const { clientWidth, clientHeight } = canvas;
    if (!clientWidth || !clientHeight || closed) return;
    width = (clientWidth / clientHeight) * HEIGHT;
    if (game) resize(game, width);
    if (recovering) return;
    renderer.resize(clientWidth, clientHeight, devicePixelRatio);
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
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    scene.theme = readTheme();
    draw();
  });
  calm.addEventListener('change', () => {
    if (state === 'idle') scene = new Scene(calm.matches);
    draw();
    run();
  });

  /** Some drivers drop the GPU now and then. Ask for it back, but not for ever. */
  function watch() {
    void renderer.lost.then(async () => {
      recovering = true;
      pause();
      const now = performance.now();
      losses.push(now);
      try {
        if (losses.filter((at) => now - at < LOSS_PERIOD_MS).length >= MAX_LOSSES) {
          throw new Error('The GPU keeps getting lost');
        }
        await whenVisible();
        renderer = await createRenderer(canvas);
        recovering = false;
        fit();
        watch();
        run();
      } catch {
        closed = true;
        cancelAnimationFrame(frame);
        onLost();
      }
    });
  }

  watch();
  setState('idle');
  fit();
  stage.dataset.ready = '';
  run();
  return { start };
}
