import { createRenderer } from '../jet/renderer';
import { advance, BEACONS, beingLit, carryOn, newGame, type Game, type GameEvent } from '../lib/isle';
import { calm, partsOf, runStage, setText } from '../stage/run';
import { createMap } from './map';
import { World } from './scene';
import type { Surveyed } from './survey';

/** How far a finger goes from where it touched for the soldier to run. */
const TILT = 60;
/** Less than this much of it is a finger that lies still. */
const STILL = 0.12;
/** Leaves the fall, or the light of the summit, to be seen before the score covers it. */
const LOST_SECONDS = 1.4;
const WON_SECONDS = 3;
/** How long an announcement stays up. */
const NOTE_SECONDS = 3.5;
/** The edges of the picture warm at this much health. */
const WEAK = 2;

interface Note {
  title: string;
  detail: string;
}

/** Runs the stage. Rejects when neither WebGPU nor WebGL 2 can be used here. */
export async function openStage(stage: HTMLElement, surveying: Promise<Surveyed>, onLost: () => void) {
  const find = partsOf(stage, 'isle');
  const canvas = find('canvas');
  const hud = {
    score: find('score'),
    pips: find('pips'),
    health: find('health'),
    magazine: find('magazine'),
    rounds: find('rounds'),
    ready: find('ready'),
    lit: find('lit'),
    lighting: find('lighting'),
    progress: find('progress'),
    title: find('title'),
    detail: find('detail'),
  };
  const stick = find('stick');
  const knob = stick.firstElementChild as HTMLElement;
  const outcome = find('outcome');
  const finalScore = find('final');
  const story = find('story');
  const againButton = find('again');
  const news = find('news');

  const numbers = new Intl.NumberFormat('en-US');
  const points = (amount: number) => `${numbers.format(amount)} points`;

  const [opened, world] = await Promise.all([createRenderer(canvas), surveying.then((surveyed) => World.build(surveyed))]);
  const { land } = world;
  const map = createMap(find<HTMLCanvasElement>('map'), land);
  let game: Game | null = null;
  /** The best score of the games won since the page was opened. */
  let highest = 0;
  let sinceEnd = 0;
  let drag: { pointer: number; base: { x: number; y: number }; x: number; y: number } | null = null;
  /** The first one is up, for `noteLeft` more seconds. */
  let notes: Note[] = [];
  let noteLeft = 0;

  const healthLeft = ({ soldier, mostHealth }: Game) => `${soldier.health} of ${mostHealth} health left`;
  const litCount = ({ beacons }: Game) => `${beacons.filter(({ lit }) => lit).length} of ${BEACONS}`;

  /** Where the finger or the keys point, over the ground. Up is the way that the camera looks. */
  function heading() {
    const keys = control.keys();
    let [right, ahead] = drag ? [drag.x, drag.y] : [keys.x, keys.y];
    const length = Math.hypot(right, ahead);
    if (length < STILL) return { x: 0, z: 0 };
    if (length > 1) [right, ahead] = [right / length, ahead / length];
    const [sin, cos] = [Math.sin(world.yaw), Math.cos(world.yaw)];
    return { x: right * cos - ahead * sin, z: -right * sin - ahead * cos };
  }

  function showPips({ soldier, mostHealth }: Game) {
    while (hud.pips.children.length < mostHealth) hud.pips.append(document.createElement('i'));
    while (hud.pips.children.length > mostHealth) hud.pips.lastChild!.remove();
    [...hud.pips.children].forEach((pip, index) => pip.classList.toggle('spent', index >= soldier.health));
  }

  /** The beacon whose ring the soldier stands in, and how far it has got. */
  function lighting(playing: Game) {
    const index = beingLit(playing, land);
    if (index === null) return null;
    if (index === 'summit') return { name: 'the great beacon', progress: playing.summit.progress };
    return { name: land.beacons[index].name, progress: playing.beacons[index].progress };
  }

  function showHud() {
    if (!game) return;
    const { soldier, magazine } = game;
    canvas.dataset.place = `${soldier.x.toFixed(1)} ${soldier.z.toFixed(1)}`;
    setText(hud.score, numbers.format(game.score));
    showPips(game);
    setText(hud.health, healthLeft(game));
    setText(hud.rounds, String(soldier.rounds));
    hud.magazine.toggleAttribute('data-reloading', soldier.reloading > 0);
    hud.ready.style.transform = `scaleX(${(soldier.reloading || soldier.rounds / magazine).toFixed(3)})`;
    setText(hud.lit, litCount(game));
    stage.toggleAttribute('data-weak', soldier.health <= WEAK);
    const lit = lighting(game);
    stage.toggleAttribute('data-lighting', !!lit);
    if (lit) {
      setText(hud.lighting, `Lighting ${lit.name}`);
      hud.progress.style.transform = `scaleX(${lit.progress.toFixed(3)})`;
    }
    map.draw(game, world.yaw);
  }

  /** Shows the first of the notes, and has it read out. */
  function showNote() {
    const [note] = notes;
    stage.toggleAttribute('data-titled', !!note);
    if (!note) return;
    noteLeft = NOTE_SECONDS;
    setText(hud.title, note.title);
    setText(hud.detail, note.detail);
    news.textContent = `${note.title}. ${note.detail}`;
  }

  function announce(title: string, detail: string) {
    notes.push({ title, detail });
    if (notes.length === 1) showNote();
  }

  function passNotes(dt: number) {
    if (!notes.length) return;
    noteLeft -= dt;
    if (noteLeft > 0) return;
    notes.shift();
    showNote();
  }

  function tell(event: GameEvent, playing: Game) {
    if (event.type === 'hurt' && event.health > 0) news.textContent = `Hit. ${healthLeft(playing)}.`;
    if (event.type === 'pickup') news.textContent = `Field dressing. ${healthLeft(playing)}.`;
    if (event.type === 'sight') announce(event.name, `Place found, ${points(event.points)}.`);
    if (event.type === 'beacon') announce(`${land.beacons[event.index].name} is lit`, `${event.boon}.`);
    if (event.type === 'summit') announce('The great beacon is awake', 'Climb to the summit and light it.');
    if (event.type === 'warden') {
      const way = playing.summitOpen ? 'Beat it, or just stand in the ring.' : 'Beat it now, or light the four beacons first.';
      announce('The Warden is awake', way);
    }
    if (event.type === 'felled' && event.foe.kind === 'warden') announce('The Warden has fallen', `${points(event.points)}.`);
  }

  function step(dt: number) {
    const playing = control.state === 'playing' && game && !game.over ? game : null;
    const events = playing ? advance(playing, land, heading(), dt, Math.random) : [];
    world.advance(dt, game, events, calm.matches);
    if (playing) for (const event of events) tell(event, playing);
    passNotes(dt);
    showHud();
    if (control.state === 'playing' && game?.over) {
      sinceEnd += dt;
      if (sinceEnd > (game.won ? WON_SECONDS : LOST_SECONDS)) finish(game);
    }
  }

  /** Starts over, or goes on from the last lit beacon with a game that was lost. */
  function start(lost: Game | null = null) {
    if (control.closed) return;
    if (lost) carryOn(lost, land);
    game = lost ?? newGame(land);
    sinceEnd = 0;
    notes = [];
    showNote();
    world.rest();
    if (lost) world.yaw = game.soldier.yaw;
    if (lost) news.textContent = `${litCount(game)} beacons lit.`;
    else announce('Light the four beacons', 'In any order. The map shows the way.');
    showHud();
    control.begin();
  }

  function finish(finished: Game) {
    const { score, won, time } = finished;
    // One that is still waiting would be read out over the result.
    notes = [];
    showNote();
    outcome.textContent = won ? 'The island is lit' : 'You are down';
    finalScore.textContent = points(score);
    if (won) {
      const first = highest === 0;
      const record = score > highest;
      highest = Math.max(highest, score);
      const minutes = `${Math.floor(time / 60)}:${String(Math.floor(time % 60)).padStart(2, '0')}`;
      const best = first ? '' : record ? ' Your best yet.' : ` Your best is ${numbers.format(highest)}.`;
      story.textContent = `It took you ${minutes}.${best}`;
    } else {
      story.textContent = `${litCount(finished)} beacons lit. They stay lit if you carry on, for a fifth of your score.`;
    }
    againButton.textContent = won ? 'Roam again' : 'Carry on';
    control.end();
    news.textContent = `${outcome.textContent}. ${finalScore.textContent}. ${story.textContent}`;
  }

  /** Puts the ring where the finger pulls from, and the knob under the finger. */
  function showStick() {
    stick.toggleAttribute('data-held', !!drag);
    if (!drag) return;
    stick.style.transform = `translate(${drag.base.x}px, ${drag.base.y}px)`;
    knob.style.transform = `translate(${drag.x * TILT}px, ${-drag.y * TILT}px)`;
  }

  const control = runStage(
    stage,
    'isle',
    opened,
    {
      world,
      step,
      draw: (three) => world.draw(three),
      pose: () => world.advance(0, null, [], calm.matches),
      busy: () => world.busy,
      ended: () => !!game?.over,
      finish: () => game && finish(game),
      release() {
        drag = null;
        showStick();
      },
      leave() {
        game = null;
        notes = [];
        showNote();
        world.rest();
      },
      renewed: (three) => world.prepare(three),
    },
    onLost,
  );

  find('start').addEventListener('click', () => start());
  againButton.addEventListener('click', () => start(game && !game.won ? game : null));

  canvas.addEventListener('pointerdown', (event) => {
    if (control.state !== 'playing' || drag || event.button !== 0) return;
    canvas.setPointerCapture(event.pointerId);
    const { left, top } = canvas.getBoundingClientRect();
    drag = { pointer: event.pointerId, base: { x: event.clientX - left, y: event.clientY - top }, x: 0, y: 0 };
    showStick();
  });
  canvas.addEventListener('pointermove', (event) => {
    if (drag?.pointer !== event.pointerId) return;
    const { base } = drag;
    const { left, top } = canvas.getBoundingClientRect();
    const [x, y] = [event.clientX - left - base.x, event.clientY - top - base.y];
    const pulled = Math.hypot(x, y);
    // The ring comes along with a finger that goes further, so that it can turn back at once.
    const share = pulled > TILT ? 1 - TILT / pulled : 0;
    base.x += x * share;
    base.y += y * share;
    drag.x = (x * (1 - share)) / TILT;
    drag.y = (-y * (1 - share)) / TILT;
    showStick();
  });
  for (const type of ['pointerup', 'pointercancel'] as const) {
    canvas.addEventListener(type, ({ pointerId }) => {
      if (drag?.pointer !== pointerId) return;
      drag = null;
      showStick();
    });
  }

  await control.open();
  // For taking pictures of the world while working on it. Not part of the built site.
  if (import.meta.env.DEV) {
    Object.assign(window, { isleStudio: { world, renderer: control.renderer, draw: control.draw, game: () => game } });
  }
  return { start: () => start() };
}
