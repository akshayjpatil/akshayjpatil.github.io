import { expect, test } from 'vitest';
import { REACH } from '../../src/lib/jet';
import { buildLand, CLEAR_WAY, heightAt, LOOP, middle, plant } from '../../src/jet/land';

test('the way through the valley is open water all along', () => {
  for (let along = 0; along < LOOP; along += 8) {
    for (let across = -REACH - 8; across <= REACH + 8; across += 4) {
      expect(heightAt(across, along)).toBeLessThan(0);
    }
  }
});

test('the end of the valley joins up with its start', () => {
  expect(middle(LOOP)).toBeCloseTo(middle(0));
  for (const across of [-900, -200, 60, 150, 1000]) {
    expect(heightAt(across, LOOP)).toBeCloseTo(heightAt(across, 0));
  }
});

test('trees and rocks stand on the ground, on land or in the shallows, and clear of the jet', async () => {
  const land = await buildLand();
  const { conifers, broadleaves, bushes, rocks } = plant(land);
  for (const placed of [conifers, broadleaves, bushes, rocks]) {
    expect(placed.length).toBeGreaterThan(50);
    for (const { x, along, height, size } of placed) {
      expect(Math.abs(x - middle(along)) - size * 0.3).toBeGreaterThanOrEqual(CLEAR_WAY - 1e-6);
      expect(height).toBe(land.groundAt(x, along));
      expect(height).toBeGreaterThan(placed === rocks ? -1.2 : 0);
    }
  }
  expect(CLEAR_WAY).toBeGreaterThan(REACH + 10);
});
