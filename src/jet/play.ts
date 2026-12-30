import { advance, newGame, paceOf, scoreOf, speedAt, type Game } from '../lib/jet';
import { landLoader } from '../lib/lands';
import { STAGE_SECONDS, stages } from '../lib/stages';
import { calm, partsOf, runStage, setText } from '../stage/run';
import { createRenderer } from './renderer';
import { World } from './scene';
import type { FirstSurvey } from './survey';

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

/** Runs the stage. Rejects when neither WebGPU nor WebGL 2 can be used here. */
export async function openStage(stage: HTMLElement, surveyed: FirstSurvey, onLost: () => void) {
  const find = partsOf(stage, 'jet');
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
  const finalScore = find('final');
  const reached = find('reached');
  const best = find('best');
  const news = find('news');

  const numbers = new Intl.NumberFormat('en-US');

  const [opened, world] = await Promise.all([createRenderer(canvas), World.build(surveyed)]);
  const lands = landLoader(world);
  let game: Game | null = null;
  let highest = 0;
  let sinceCrash = 0;
  let drag: {
    pointer: number;
    touched: { x: number; y: number };
    from: { x: number; y: number };
    to: { x: number; y: number };
  } | null = null;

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
    if (control.quick || time > FETCH_AFTER_SECONDS) lands.fetch(next);
    return lands.waitFor(next, crossing > 0 && crossing < 0.5 ? dt : 0);
  }

  function step(dt: number) {
    const { x, y } = control.keys();
    const events =
      control.state === 'playing' && game && !game.over
        ? advance(game, { steerX: x, steerY: y, dragTo: drag?.to, wait: lookAhead(game, dt) }, dt, Math.random)
        : [];
    world.advance(dt, game, events, calm.matches);
    for (const event of events) {
      if (event.type === 'hurt' && event.hulls) news.textContent = `Hit. ${hullsLeft(event.hulls)}.`;
      if (event.type === 'stage') {
        lands.restart();
        visit(event.stage);
      }
    }
    showHud();
    if (control.state === 'playing' && game?.over) {
      sinceCrash += dt;
      if (sinceCrash > CRASH_SECONDS) finish(game);
    }
  }

  function start(from = 0) {
    if (control.closed) return;
    game = newGame(from);
    sinceCrash = 0;
    world.rest();
    lands.restart();
    visit(from);
    showHud();
    control.begin();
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
    control.end();
    const how = finished.won ? '' : 'Shot down. ';
    news.textContent = `${how}${finalScore.textContent}. ${reached.textContent} ${best.textContent}`;
  }

  const control = runStage(
    stage,
    'jet',
    opened,
    {
      world,
      step,
      draw: (three) => world.draw(three, game),
      pose: () => world.advance(0, null, [], calm.matches),
      busy: () => world.effects.busy,
      ended: () => !!game?.over,
      finish: () => game && finish(game),
      release: () => (drag = null),
      leave() {
        game = null;
        world.rest();
        world.show(0);
      },
      // A land may have failed for want of a card.
      renewed: () => lands.restart(),
    },
    onLost,
  );

  find('start').addEventListener('click', () => start());
  // Back to the stage where the jet went down, or to the first after a win.
  find('again').addEventListener('click', () => start(game && !game.won ? game.stage : 0));

  canvas.addEventListener('pointerdown', (event) => {
    if (control.state !== 'playing' || !game || drag || event.button !== 0) return;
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

  await control.open();
  // For taking pictures of the world while working on it. Not part of the built site.
  if (import.meta.env.DEV) {
    Object.assign(window, { jetStudio: { world, renderer: control.renderer, draw: control.draw } });
  }
  return { start };
}
