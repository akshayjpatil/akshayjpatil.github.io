/** Loads the fighter jet game once the page is up, or takes its stage away. */

const root = document.documentElement;
const stage = document.querySelector<HTMLElement>('[data-jet]')!;
const startButton = stage.querySelector<HTMLButtonElement>('[data-jet-start]')!;

let opening: Promise<void> | undefined;
let wanted = false;

/** An empty stage is worse than none. Say why only if the visitor was using it. */
function takeAway(explain: boolean) {
  if (explain) stage.dataset.state = 'gone';
  else root.classList.remove('webgpu');
}

function open() {
  opening ??= import('../jet/play')
    .then(({ openStage }) => openStage(stage, () => takeAway(stage.dataset.state !== 'idle')))
    .then(() => {
      startButton.removeEventListener('click', startEarly);
      startButton.textContent = 'Start flying';
      if (wanted) startButton.click();
    })
    .catch(() => takeAway(wanted));
  return opening;
}

function startEarly() {
  wanted = true;
  startButton.textContent = 'Loading…';
  void open();
}

async function prepare() {
  if (!navigator.gpu) return;
  // Some browsers have WebGPU but no graphics card that it can use.
  const adapter = await navigator.gpu.requestAdapter().catch(() => null);
  if (!adapter) return takeAway(false);
  startButton.addEventListener('click', startEarly);
  const whenQuiet = () =>
    'requestIdleCallback' in window
      ? requestIdleCallback(() => void open(), { timeout: 1500 })
      : setTimeout(open, 200);
  if (document.readyState === 'complete') whenQuiet();
  else window.addEventListener('load', whenQuiet, { once: true });
}

void prepare();
