/** Loads the fighter jet game behind a still picture of it, or takes its stage away. */
import { surveyFirst } from '../jet/survey';

const root = document.documentElement;
const stage = document.querySelector<HTMLElement>('[data-jet]')!;
const startButton = stage.querySelector<HTMLButtonElement>('[data-jet-start]')!;
const news = stage.querySelector<HTMLElement>('[data-jet-news]')!;

/** After this long, a visitor who pressed "Start flying" has moved on. */
const PATIENCE_MS = 5000;

let opening: Promise<void> | undefined;
let pressedAt: number | null = null;

/**
 * An empty stage is worse than none. A visitor who was using it gets one line
 * instead, in the live region, so that it is read out as well as shown.
 */
function takeAway(message = '') {
  if (!message) return root.classList.remove('flyable');
  stage.dataset.state = 'gone';
  news.classList.remove('visually-hidden');
  news.textContent = message;
}

/** Whether a press made before the game had loaded should still start it. */
function stillWaiting() {
  if (pressedAt === null || performance.now() - pressedAt > PATIENCE_MS) return false;
  const { top, bottom, height } = stage.getBoundingClientRect();
  const shown = Math.min(bottom, innerHeight) - Math.max(top, 0);
  const { activeElement } = document;
  const focusIsHere = activeElement === document.body || stage.contains(activeElement);
  return !document.hidden && shown >= height / 2 && focusIsHere;
}

async function load() {
  try {
    const surveyed = surveyFirst();
    // It is waited for only once the game's code is here, which may be never.
    surveyed.catch(() => {});
    const { openStage } = await import('../jet/play');
    const { start } = await openStage(stage, surveyed, () =>
      takeAway(
        stage.dataset.state === 'idle'
          ? ''
          : 'The jet game lost the graphics card. Reload the page to fly again.',
      ),
    );
    startButton.removeEventListener('click', startEarly);
    startButton.textContent = 'Start flying';
    if (stillWaiting()) start(false);
  } catch {
    takeAway(
      pressedAt === null ? '' : 'The jet game could not load. Reload the page to try again.',
    );
  }
}

const openOnce = () => (opening ??= load());

function startEarly() {
  pressedAt = performance.now();
  startButton.textContent = 'Loading…';
  void openOnce();
}

/** Some browsers have WebGPU or WebGL 2, but no graphics card that it can use. */
async function canDraw() {
  if (await navigator.gpu?.requestAdapter().catch(() => null)) return true;
  const context = document.createElement('canvas').getContext('webgl2');
  context?.getExtension('WEBGL_lose_context')?.loseContext();
  return !!context;
}

async function prepare() {
  if (!(await canDraw())) return takeAway();
  startButton.addEventListener('click', startEarly);
  void openOnce();
}

void prepare();
