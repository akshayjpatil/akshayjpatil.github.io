import { expect, test } from 'vitest';
import { survey } from '../../src/jet/jobs';
import { buildLand, readable } from '../../src/jet/land';
import { surveyLand } from '../../src/jet/survey';

test('what a worker hands over reads the same as the land it was made from', async () => {
  const [land, { numbers }] = await Promise.all([buildLand(), survey('lake')]);
  const copy = readable(structuredClone(numbers));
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
