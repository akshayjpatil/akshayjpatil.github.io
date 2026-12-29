import { expect, test } from 'vitest';
import { survey } from '../../src/jet/jobs';
import { buildLand, readable } from '../../src/jet/land';
import { surveyLand } from '../../src/jet/survey';
import { stages } from '../../src/lib/stages';

test.each(stages)('what a worker hands over of $id reads the same as the land it was made from', async ({ id }) => {
  const [land, { numbers }] = await Promise.all([buildLand(id), survey(id)]);
  const copy = readable(structuredClone(numbers), id);
  for (const [x, along] of [[-300, 10], [0, 2000], [240, 4090]]) {
    expect(copy.groundAt(x, along)).toBe(land.groundAt(x, along));
    expect(copy.sunAt(x, along)).toBe(land.sunAt(x, along));
    expect(copy.forestAt(x, along)).toBe(land.forestAt(x, along));
  }
});

test('the page does the work itself where there are no workers', async () => {
  expect(globalThis.Worker).toBeUndefined();
  const { land, planting } = await surveyLand();
  expect(land.groundAt(0, 100)).toBeLessThan(0);
  expect(planting.conifers.length).toBeGreaterThan(50);
});
