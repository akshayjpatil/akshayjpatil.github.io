/** The slow arithmetic behind the island. It needs no page, so workers can do it. */
import { makePatterns } from '../jet/patterns';
import { sculptCast } from './cast-shapes';
import { buildLand } from './land';

export const works = {
  land: () => ({ land: buildLand(), patterns: makePatterns() }),
  /** The bodies of the soldier and the creatures. */
  cast: sculptCast,
};

export type Job = keyof typeof works;
