import { expect, test } from 'vitest';
import { drawnRatio } from '../../src/jet/renderer';

test('the picture is as sharp as the screen, up to twice and about 2 million pixels', () => {
  expect(drawnRatio(390, 279, 1)).toBe(1);
  expect(drawnRatio(390, 279, 3)).toBe(2);
  for (const [width, height] of [
    [2560, 416],
    [6000, 416],
  ]) {
    const ratio = drawnRatio(width, height, 2);
    expect(width * height * ratio ** 2).toBeCloseTo(2_000_000, 0);
  }
});
