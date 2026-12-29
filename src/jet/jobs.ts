/** The slow arithmetic behind the world. It needs no page, so a worker can do it. */
import type { StageId } from '../lib/stages';
import { buildLand, plant } from './land';
import { makePatterns } from './patterns';

export type Job = { type: 'patterns' } | { type: 'land'; stage: StageId };

export async function survey(stage: StageId) {
  const land = await buildLand(stage);
  const planting = plant(land, stage);
  const { points, normals, cover, sunlit, map } = land;
  return { numbers: { points, normals, cover, sunlit, map }, planting };
}

export const work = (job: Job) => (job.type === 'patterns' ? makePatterns() : survey(job.stage));
