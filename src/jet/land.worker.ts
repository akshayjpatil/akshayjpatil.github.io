/** Does one job away from the page, which can respond meanwhile, and hands over the result. */
import { work, type Job } from './jobs';

addEventListener('message', async ({ data }: MessageEvent<Job>) => {
  const result = await work(data);
  const arrays = result instanceof Uint8Array ? [result] : Object.values(result.numbers);
  postMessage(result, { transfer: arrays.map(({ buffer }) => buffer as ArrayBuffer) });
});
