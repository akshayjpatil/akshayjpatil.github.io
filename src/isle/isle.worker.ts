/** Does one job away from the page, which can respond meanwhile, and hands over the result. */
import { works, type Job } from './jobs';

/** Every list of numbers in a result, however deep. */
const arraysIn = (part: unknown): ArrayBufferView[] =>
  ArrayBuffer.isView(part) ? [part] : part && typeof part === 'object' ? Object.values(part).flatMap(arraysIn) : [];

addEventListener('message', ({ data }: MessageEvent<Job>) => {
  const result = works[data]();
  const buffers = new Set(arraysIn(result).map(({ buffer }) => buffer as ArrayBuffer));
  postMessage(result, { transfer: [...buffers] });
});
