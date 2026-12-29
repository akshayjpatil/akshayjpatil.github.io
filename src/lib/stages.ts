/** The stages of the jet game, in the order they are flown. */

/** How long each stage lasts. */
export const STAGE_SECONDS = 60;
/** How long the jet is in cloud between two stages. The land changes half way through. */
export const CROSSING_SECONDS = 4;

export const stages = [
  { id: 'lake', name: 'Alpine lake' },
  { id: 'canyon', name: 'Red canyon' },
  { id: 'fjord', name: 'Frozen fjord' },
  { id: 'lava', name: 'Lava fields' },
] as const;

export type StageId = (typeof stages)[number]['id'];
