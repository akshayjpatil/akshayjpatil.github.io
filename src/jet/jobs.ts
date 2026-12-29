/** The slow arithmetic behind the world. It needs no page, so a worker can do it. */
import { buildLand, plant } from './land';
import { makePatterns } from './patterns';

export type Stage = 'lake';

export type Job = { type: 'patterns' } | { type: 'land'; stage: Stage };

export async function survey(_stage: Stage) {
  const land = await buildLand();
  const planting = plant(land);
  const { points, normals, cover, sunlit, map } = land;
  return { numbers: { points, normals, cover, sunlit, map }, planting };
}

export const work = (job: Job) => (job.type === 'patterns' ? makePatterns() : survey(job.stage));
