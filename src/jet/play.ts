import { advance, newGame, paceOf, scoreOf, speedAt, type Game } from '../lib/jet';
import { landLoader } from '../lib/lands';
import { STAGE_SECONDS, stages } from '../lib/stages';
import { createRenderer, type Renderer } from './renderer';
import { World } from './scene';
import type { FirstSurvey } from './survey';

type State = 'idle' | 'playing' | 'paused' | 'over';

/** Right and up are 1. */
const STEER: Record<string, readonly [x: number, y: number]> = {
  ArrowUp: [0, 1],
  KeyW: [0, 1],
  ArrowDown: [0, -1],
  KeyS: [0, -1],
  ArrowLeft: [-1, 0],
  KeyA: [-1, 0],
  ArrowRight: [1, 0],
  KeyD: [1, 0],
};
/** Metres that the jet moves while a finger crosses the height of the stage. */
const DRAG_REACH = 62;
/** A taller stage than this asks no more of the finger. */
const DRAG_HEIGHT = 512;
/** Leaves the explosion to be seen before the score covers it. */
const CRASH_SECONDS = 1.1;
/** How long a stage's name stays up. */
const TITLE_SECONDS = 3;
/** The next land is asked for after this long, unless the graphics card is seen to keep up sooner. */
const FETCH_AFTER_SECONDS = 3;
/** The idle scene comes to rest after this long, slowing down over the last part (WCAG 2.2.2). */
const IDLE_MS = 5000;
const IDLE_SLOWING_MS = 1500;
/** When frames take longer than this, on average, the next ones are made simpler. */
const SLOW_MS = 40;
const FRAMES_TO_JUDGE = 45;
/** Judges a very slow graphics card sooner. */
const MS_TO_JUDGE = 1500;
/** Slower than this, it is not worth trying anything between the full world and the plain one. */
const HOPELESS_MS = 250;
/** The longest rest between two pictures that a processor draws. */
const MOST_REST_MS = 200;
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

/** Runs the stage. Rejects when neither WebGPU nor WebGL 2 can be used here. */
export async function openStage(stage: HTMLElement, surveyed: FirstSurvey, onLost: () => void) {
  const find = <T extends HTMLElement>(name: string) =>
    stage.querySelector<T>(`[data-jet-${name}]`)!;
  const canvas = find('canvas');
  const hud = {
    score: find('score'),
    mach: find('mach'),
    hulls: find('hulls'),
    hullsText: find('hulls-text'),
    leg: find('leg'),
    flown: find('flown'),
  };
  const title = { number: find('title-number'), name: find('title-name') };
  const quitButton = find<HTMLButtonElement>('quit');
  const startButton = find<HTMLButtonElement>('start');
  const againButton = find<HTMLButtonElement>('again');
  const resumeButton = find<HTMLButtonElement>('resume');
  const finalScore = find('final');
  const reached = find('reached');
  const best = find('best');
  const news = find('news');

  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const numbers = new Intl.NumberFormat('en-US');

  const [opened, world] = await Promise.all([createRenderer(canvas), World.build(surveyed)]);
  let renderer: Renderer = opened;
  const lands = landLoader(world);
  let state: State = 'idle';
  let game: Game | null = null;
  let highest = 0;
  let sinceCrash = 0;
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
  const losses: number[] = [];
  const held = new Set<string>();
  let drag: {
    pointer: number;
    touched: { x: number; y: number };
    from: { x: number; y: number };
    to: { x: number; y: number };
  } | null = null;
  let judged = { frames: 0, ms: 0 };
  /** Whether the graphics card has been seen to keep up. */
  let quick = false;

  function setState(next: State) {
    state = next;
    stage.dataset.state = next;
  }

  const steer = () => {
    let [x, y] = [0, 0];
    for (const code of held) {
      x += STEER[code][0];
      y += STEER[code][1];
    }
    return { steerX: Math.sign(x), steerY: Math.sign(y) };
  };

  const setText = (element: HTMLElement, text: string) => {
    if (element.textContent !== text) element.textContent = text;
  };

  const hullsLeft = (hulls: number) => `${hulls} ${hulls === 1 ? 'hull' : 'hulls'} left`;

  const stageName = (index: number) => `Stage ${index + 1}: ${stages[index].name}`;

  /** Changes to a stage's land. If it could not be made, the jet flies on over the one it has. */
  function visit(index: number) {
    const there = world.has(index);
    if (there) world.show(index);
    setText(title.number, `Stage ${index + 1}`);
    setText(title.name, there ? stages[index].name : '');
    news.textContent = there ? `${stageName(index)}.` : `Stage ${index + 1}.`;
  }

  function showHud() {
    if (!game) return;
    canvas.dataset.place = `${game.player.x.toFixed(1)} ${game.player.y.toFixed(1)}`;
    setText(hud.score, numbers.format(scoreOf(game)));
    setText(hud.mach, `Mach ${(Math.sqrt(speedAt(paceOf(game))) * 0.9).toFixed(1)}`);
    hud.hulls.dataset.left = String(game.hulls);
    setText(hud.hullsText, hullsLeft(game.hulls));
    setText(hud.leg, `Stage ${game.stage + 1} of ${stages.length}`);
    hud.flown.style.transform = `scaleX(${(game.stageTime / STAGE_SECONDS).toFixed(3)})`;
    const opening = !game.over && game.crossing === 0 && game.stageTime < TITLE_SECONDS;
    stage.toggleAttribute('data-titled', opening);
  }

  /** Gets the next land under way, and says whether the jet should stay in the cloud for it. */
  function lookAhead({ stage: index, time, crossing }: Game, dt: number) {
    const next = index + 1;
    if (quick || time > FETCH_AFTER_SECONDS) lands.fetch(next);
    return lands.waitFor(next, crossing > 0 && crossing < 0.5 ? dt : 0);
  }

  const draw = () => {
    if (prepared && !recovering && !closed) world.draw(renderer.three, game);
  };

  const shouldRun = () =>
    prepared &&
    !recovering &&
    !closed &&
    inView &&
    !document.hidden &&
    (state === 'playing' ||
      (state === 'idle' && !calm.matches && (restAt === null || performance.now() < restAt)) ||
      (state === 'over' && world.effects.busy));

  /** Asks less of a graphics card that cannot keep up: first fewer pixels, then a simpler world. */
  function judge(ms: number) {
    if (!ms || world.isPlain) return;
    judged.frames++;
    judged.ms += ms;
    if (judged.frames < 2 || (judged.frames < FRAMES_TO_JUDGE && judged.ms < MS_TO_JUDGE)) return;
    const average = judged.ms / judged.frames;
    quick = average <= SLOW_MS;
    if (average > HOPELESS_MS) goPlain();
    else if (average > SLOW_MS && !renderer.ease(1)) {
      if (world.simple && !renderer.ease(0.5)) goPlain();
      world.simple = true;
    }
    judged = { frames: 0, ms: 0 };
  }

  /** For a processor that has to do the drawing, or a graphics card that is no faster. */
  function goPlain() {
    world.makePlain();
    while (renderer.ease(0.5));
  }

  /**
   * Waits for the last picture, because pictures that queue up would keep the
   * rest of the page from responding. A processor then rests for as long as the
   * picture kept it busy.
   */
  async function rest() {
    resting = true;
    const from = performance.now();
    await Promise.race([renderer.drawn().catch(() => {}), renderer.lost]);
    const wait = world.isPlain ? Math.min(performance.now() - from, MOST_REST_MS) : 0;
    if (wait) await new Promise((resolve) => setTimeout(resolve, wait));
    resting = false;
    run(false);
  }

  function tick(now: number) {
    frame = 0;
    if (!shouldRun()) return;
    let dt = Math.min((now - last) / 1000, 0.1);
    judge(now - last);
    last = now;
    if (state === 'idle') {
      restAt ??= now + IDLE_MS;
      dt *= Math.min(1, Math.max(0, (restAt - now) / IDLE_SLOWING_MS));
    }
    const events =
      state === 'playing' && game && !game.over
        ? advance(game, { ...steer(), dragTo: drag?.to, wait: lookAhead(game, dt) }, dt, Math.random)
        : [];
    world.advance(dt, game, events, calm.matches);
    for (const event of events) {
      if (event.type === 'hurt' && event.hulls) news.textContent = `Hit. ${hullsLeft(event.hulls)}.`;
      if (event.type === 'stage') {
        lands.restart();
        visit(event.stage);
      }
    }
    draw();
    showHud();
    if (state === 'playing' && game?.over) {
      sinceCrash += dt;
      if (sinceCrash > CRASH_SECONDS) finish(game);
    }
    if (world.isPlain || !quick) void rest();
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
    drag = null;
  }

  /** Where the page was scrolled to when the game took over the screen. */
  let pageAt = 0;

  /**
   * Gives the game the whole screen. Where a browser cannot, as on an iPhone, or
   * will not, the stage still fills the window.
   */
  function enterFull() {
    if (!stage.hasAttribute('data-full')) pageAt = scrollY;
    stage.toggleAttribute('data-full', true);
    if (document.fullscreenElement || !stage.requestFullscreen) return;
    stage
      .requestFullscreen({ navigationUI: 'hide' })
      // The game may have been quit while the browser was about it.
      .then(() => (stage.hasAttribute('data-full') ? undefined : document.exitFullscreen()))
      .catch(() => {});
  }

  /** Puts the stage back in the page. */
  function leaveFull(scrollBack = true) {
    if (!stage.hasAttribute('data-full')) return;
    stage.removeAttribute('data-full');
    if (document.fullscreenElement === stage) void document.exitFullscreen().catch(() => {});
    if (scrollBack) scrollTo({ top: pageAt, behavior: 'instant' });
  }

  function start(from = 0) {
    if (closed) return;
    letGo();
    game = newGame(from);
    sinceCrash = 0;
    world.rest();
    lands.restart();
    visit(from);
    enterFull();
    canvas.focus({ preventScroll: true });
    setState('playing');
    showHud();
    run();
  }

  function finish(finished: Game) {
    const score = scoreOf(finished);
    const record = score > highest;
    const first = highest === 0;
    highest = Math.max(highest, score);
    finalScore.textContent = `${numbers.format(score)} points`;
    reached.textContent = finished.won
      ? 'All four stages flown.'
      : `You reached stage ${finished.stage + 1}, ${stages[finished.stage].name}.`;
    best.textContent = first ? '' : record ? 'Your best yet.' : `Your best is ${numbers.format(highest)}.`;
    // Keys that are still down stay in `held`, so that they do not scroll the page.
    drag = null;
    const hadFocus = stage.contains(document.activeElement);
    setState('over');
    if (hadFocus) againButton.focus({ preventScroll: true });
    const how = finished.won ? '' : 'Shot down. ';
    news.textContent = `${how}${finalScore.textContent}. ${reached.textContent} ${best.textContent}`;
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
    enterFull();
    canvas.focus({ preventScroll: true });
    setState('playing');
    news.textContent = '';
    run();
  }

  function quit() {
    if (closed || state === 'idle') return;
    const hadFocus = stage.contains(document.activeElement);
    letGo();
    game = null;
    restAt = null;
    world.rest();
    world.show(0);
    setState('idle');
    leaveFull();
    news.textContent = '';
    if (hadFocus) startButton.focus({ preventScroll: true });
    // Without motion there is no flight back, so jump to the idle pose.
    if (calm.matches) world.advance(0, null, [], true);
    draw();
    run();
  }

  // Safari takes focus off the game when a button is pressed, which would pause
  // it and hide the button before the click arrives.
  stage.addEventListener('mousedown', (event) => {
    if ((event.target as Element).closest('button')) event.preventDefault();
  });
  startButton.addEventListener('click', () => start());
  // Back to the stage where the jet went down, or to the first after a win.
  againButton.addEventListener('click', () => start(game && !game.won ? game.stage : 0));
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
    if (stage.contains(relatedTarget as Node | null)) return;
    pause();
    // Focus that has gone on to the rest of the page must not be left behind the game.
    if (relatedTarget instanceof Element) {
      leaveFull(false);
      relatedTarget.scrollIntoView({ block: 'nearest' });
    }
  });
  // Escape, or a swipe, can take the screen back without asking the game.
  document.addEventListener('fullscreenchange', () => {
    if (document.fullscreenElement) return;
    pause();
    leaveFull();
  });

  canvas.addEventListener('pointerdown', (event) => {
    if (state !== 'playing' || !game || drag || event.button !== 0) return;
    canvas.setPointerCapture(event.pointerId);
    const { x, y } = game.player;
    const touched = { x: event.clientX, y: event.clientY };
    drag = { pointer: event.pointerId, touched, from: { x, y }, to: { x, y } };
  });
  canvas.addEventListener('pointermove', (event) => {
    if (drag?.pointer !== event.pointerId) return;
    const metres = DRAG_REACH / Math.min(canvas.clientHeight, DRAG_HEIGHT);
    drag.to = {
      x: drag.from.x + (event.clientX - drag.touched.x) * metres,
      y: drag.from.y - (event.clientY - drag.touched.y) * metres,
    };
  });
  for (const type of ['pointerup', 'pointercancel'] as const) {
    canvas.addEventListener(type, ({ pointerId }) => {
      if (drag?.pointer === pointerId) drag = null;
    });
  }

  function fit() {
    const { clientWidth, clientHeight } = canvas;
    if (!clientWidth || !clientHeight || closed) return;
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
    if (state === 'idle') world.advance(0, null, [], calm.matches);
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
        renderer.close();
        renderer = await createRenderer(canvas);
        recovering = false;
        // A land may have failed for want of a card.
        lands.restart();
        if (renderer.software) world.makePlain();
        fit();
        watch();
        run();
      } catch {
        closed = true;
        leaveFull();
        cancelAnimationFrame(frame);
        onLost();
      }
    });
  }

  watch();
  setState('idle');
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
  // For taking pictures of the world while working on it. Not part of the built site.
  if (import.meta.env.DEV) Object.assign(window, { jetStudio: { world, renderer, draw } });
  return { start };
}
