/** Loads the fighter jet game once the page is up, or takes its stage away. */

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
  if (!message) return root.classList.remove('webgpu');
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
    const { openStage } = await import('../jet/play');
    const { start } = await openStage(stage, () =>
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

async function prepare() {
  if (!navigator.gpu) return;
  // Some browsers have WebGPU but no graphics card that it can use.
  const adapter = await navigator.gpu.requestAdapter().catch(() => null);
  if (!adapter) return takeAway();
  startButton.addEventListener('click', startEarly);
  const whenQuiet = () =>
    'requestIdleCallback' in window
      ? requestIdleCallback(() => void openOnce(), { timeout: 1500 })
      : setTimeout(openOnce, 200);
  if (document.readyState === 'complete') whenQuiet();
  else window.addEventListener('load', whenQuiet, { once: true });
}

void prepare();
