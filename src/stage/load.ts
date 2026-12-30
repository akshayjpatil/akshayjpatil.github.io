/** Loads a game behind a still picture of it, or takes its stage away. */

/** After this long, a visitor who pressed the start button has moved on. */
const PATIENCE_MS = 5000;

export interface Loading {
  /** The game's name in the attributes of its stage, `data-<name>-<part>`. */
  name: string;
  /** What the start button says once the game is here. */
  start: string;
  /** Shown in place of the game when it cannot be played after all. */
  failed: string;
  lost: string;
  /** Loads the game and shows its stage. */
  open(stage: HTMLElement, onLost: () => void): Promise<{ start(): void }>;
}

export function stageLoader({ name, start: startLabel, failed, lost, open }: Loading) {
  const stage = document.querySelector<HTMLElement>(`[data-${name}]`)!;
  const startButton = stage.querySelector<HTMLButtonElement>(`[data-${name}-start]`)!;
  const news = stage.querySelector<HTMLElement>(`[data-${name}-news]`)!;
  let opening: Promise<void> | undefined;
  let pressedAt: number | null = null;

  /**
   * An empty stage is worse than none, so one line takes its place. It is in the
   * live region, so that it is read out as well. The other game can still be picked.
   */
  function takeAway(message: string) {
    stage.dataset.state = 'gone';
    news.classList.remove('visually-hidden');
    news.textContent = message;
  }

  /** Whether a press made before the game had loaded should still start it. */
  function stillWaiting() {
    if (stage.hidden || pressedAt === null || performance.now() - pressedAt > PATIENCE_MS) return false;
    const { top, bottom, height } = stage.getBoundingClientRect();
    const shown = Math.min(bottom, innerHeight) - Math.max(top, 0);
    const { activeElement } = document;
    const focusIsHere = activeElement === document.body || stage.contains(activeElement);
    return !document.hidden && shown >= height / 2 && focusIsHere;
  }

  async function load() {
    try {
      const { start } = await open(stage, () => takeAway(lost));
      startButton.removeEventListener('click', startEarly);
      startButton.textContent = startLabel;
      if (stillWaiting()) start();
    } catch {
      takeAway(failed);
    }
  }

  const openOnce = () => void (opening ??= load());

  function startEarly() {
    pressedAt = performance.now();
    startButton.textContent = 'Loading…';
    openOnce();
  }

  startButton.addEventListener('click', startEarly);
  return { load: openOnce };
}
