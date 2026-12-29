/**
 * Asks workers for the numbers that the world is built from. This is kept apart
 * from three.js, so that they can start while that is still on its way.
 */
import type { StageId } from '../lib/stages';
import type { Job, survey } from './jobs';
import type { Land, Planting } from './land';
import type { Patterns } from './patterns';

/** Rejects when the browser cannot start the worker, or when the worker fails. */
const inWorker = (job: Job) =>
  new Promise<unknown>((resolve, reject) => {
    const worker = new Worker(new URL('./land.worker.ts', import.meta.url), { type: 'module' });
    const settle = (finish: () => void) => () => {
      worker.terminate();
      finish();
    };
    worker.onmessage = ({ data }) => settle(() => resolve(data))();
    worker.onerror = settle(() => reject(new Error('The worker failed')));
    worker.postMessage(job);
  });

/** Does the job on the page itself where there is no worker for it. */
const run = (job: Job) =>
  inWorker(job).catch(async () => (await import('./jobs')).work(job)) as Promise<unknown>;

export interface Surveyed {
  land: Land;
  planting: Planting;
}

/** The land of a stage, and what grows and stands on it. */
export async function surveyLand(stage: StageId = 'lake'): Promise<Surveyed> {
  const [{ readable }, result] = await Promise.all([
    import('./land'),
    run({ type: 'land', stage }) as ReturnType<typeof survey>,
  ]);
  return { land: readable(result.numbers, stage), planting: result.planting };
}

export const surveyPatterns = () => run({ type: 'patterns' }) as Promise<Patterns>;

/** Everything that the first view needs. */
export const surveyFirst = () => Promise.all([surveyLand(), surveyPatterns()]);
export type FirstSurvey = ReturnType<typeof surveyFirst>;
