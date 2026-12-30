/** Asks workers for the numbers that the island is built from. Kept apart from three.js, so that they can start first. */
import type { Job, works } from './jobs';

type Result<J extends Job> = ReturnType<(typeof works)[J]>;

const inWorker = <J extends Job>(job: J) =>
  new Promise<Result<J>>((resolve, reject) => {
    const worker = new Worker(new URL('./isle.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }: MessageEvent<Result<J>>) => {
      worker.terminate();
      resolve(data);
    };
    worker.onerror = () => {
      worker.terminate();
      reject(new Error('The worker failed'));
    };
    worker.postMessage(job);
  });

/** Does it on the page itself where the browser cannot start the worker. */
const run = <J extends Job>(job: J) =>
  inWorker(job).catch(async () => (await import('./jobs')).works[job]() as Result<J>);

export async function surveyIsle() {
  const [{ land, patterns }, cast] = await Promise.all([run('land'), run('cast')]);
  return { land, patterns, cast };
}

export type Surveyed = Awaited<ReturnType<typeof surveyIsle>>;
