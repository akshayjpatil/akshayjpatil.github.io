/** Loads the fighter jet game, which comes first, as soon as the page is here. */
import { surveyFirst } from '../jet/survey';
import { stageLoader } from '../stage/load';

/** Some browsers have WebGPU or WebGL 2, but no graphics card that it can use. */
async function canDraw() {
  if (await navigator.gpu?.requestAdapter().catch(() => null)) return true;
  const context = document.createElement('canvas').getContext('webgl2');
  context?.getExtension('WEBGL_lose_context')?.loseContext();
  return !!context;
}

async function prepare() {
  if (!(await canDraw())) return document.documentElement.classList.remove('flyable');
  stageLoader({
    name: 'jet',
    start: 'Start flying',
    failed: 'The jet game could not load. Reload the page to try again.',
    lost: 'The jet game lost the graphics card. Reload the page to fly again.',
    async open(stage, onLost) {
      const surveyed = surveyFirst();
      // It is waited for only once the game's code is here, which may be never.
      surveyed.catch(() => {});
      const { openStage } = await import('../jet/play');
      return openStage(stage, surveyed, onLost);
    },
  }).load();
}

void prepare();
