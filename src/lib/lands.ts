/**
 * Gets each stage's land ready before the jet reaches it, and says whether it is
 * still worth waiting in the cloud for one.
 */

import { stages } from './stages';

/** A land that has kept the jet waiting this long is given up. */
export const MOST_WAIT_SECONDS = 20;

interface Lands {
  has(stage: number): boolean;
  load(stage: number): Promise<void>;
}

export function landLoader(world: Lands) {
  const coming = new Set<number>();
  const failed = new Set<number>();
  let waited = 0;
  const missing = (stage: number) => stage < stages.length && !world.has(stage) && !failed.has(stage);

  return {
    /** Asks for a land, unless it is there, on its way or has failed. */
    fetch(stage: number) {
      if (!missing(stage) || coming.has(stage)) return;
      coming.add(stage);
      world
        .load(stage)
        .catch(() => failed.add(stage))
        .finally(() => coming.delete(stage));
    },
    /** Whether to wait for a land. `seconds` is how much longer the jet has now waited. */
    waitFor(stage: number, seconds: number) {
      if (!missing(stage)) return false;
      waited += seconds;
      return waited < MOST_WAIT_SECONDS;
    },
    /** For a new flight or a new stage: waits afresh and tries failed lands again. */
    restart() {
      waited = 0;
      failed.clear();
    },
  };
}
