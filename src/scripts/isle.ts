/** Loads Beacon Isle, once a visitor has chosen it. */
import { stageLoader } from '../stage/load';

export const isle = stageLoader({
  name: 'isle',
  start: 'Start roaming',
  failed: 'Beacon Isle could not load. Reload the page to try again.',
  lost: 'Beacon Isle lost the graphics card. Reload the page to roam again.',
  async open(stage, onLost) {
    const surveyed = import('../isle/survey').then(({ surveyIsle }) => surveyIsle());
    // It is waited for only once the game's code is here, which may be never.
    surveyed.catch(() => {});
    const { openStage } = await import('../isle/play');
    return openStage(stage, surveyed, onLost);
  },
});
