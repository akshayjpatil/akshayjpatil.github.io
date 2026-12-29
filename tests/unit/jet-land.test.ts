import { describe, expect, test } from 'vitest';
import { REACH } from '../../src/lib/jet';
import { buildLand, CLEAR_WAY, heightAt, LOOP, middle, plant } from '../../src/jet/land';
import { settings } from '../../src/jet/settings';
import { stages } from '../../src/lib/stages';

describe.each(stages)('$name', ({ id }) => {
  test('the way through the valley is open water all along', () => {
    for (let along = 0; along < LOOP; along += 8) {
      for (let across = -42; across <= 42; across += 2) {
        expect(heightAt(across, along, id)).toBeLessThan(Math.abs(across) <= REACH + 8 ? 0 : 3.01);
      }
    }
  });

  test('the end of the valley joins up with its start', () => {
    expect(middle(LOOP)).toBeCloseTo(middle(0));
    for (const across of [-900, -200, 60, 150, 1000]) {
      expect(heightAt(across, LOOP, id)).toBeCloseTo(heightAt(across, 0, id));
      // A step here would show as a wall across the valley.
      expect(Math.abs(heightAt(across, LOOP - 1, id) - heightAt(across, 0, id))).toBeLessThan(12);
    }
  });

  test('trees and rocks stand on the ground, on land or in the shallows, and clear of the jet', async () => {
    const land = await buildLand(id);
    const planting = plant(land, id);
    const { growth, afloat } = settings[id];
    for (const [kind, placed] of Object.entries(planting)) {
      const drifts = kind === 'rocks' ? afloat.floes : kind === 'broadleaves' ? afloat.bergs : 0;
      if (growth[kind as keyof typeof growth] || drifts) expect(placed.length).toBeGreaterThan(20);
      else expect(placed).toHaveLength(0);
      for (const { x, along, height, size } of placed) {
        expect(Math.abs(x - middle(along)) - size * 0.3).toBeGreaterThanOrEqual(CLEAR_WAY - 1e-6);
        const ground = land.groundAt(x, along);
        // Ice floats, but only where the water is deep enough for it.
        if (drifts && height === 0 && ground < 0) continue;
        expect(height).toBe(ground);
        expect(height).toBeGreaterThan(kind === 'rocks' ? -1.2 : 0);
      }
    }
    expect(CLEAR_WAY).toBeGreaterThan(REACH + 10);
  });

  test('a flight arrives within the valley', () => {
    expect(settings[id].start).toBeGreaterThanOrEqual(0);
    expect(settings[id].start).toBeLessThan(LOOP);
  });
});

test('the lake is as it always was', async () => {
  for (const [across, along, height] of [
    [0, 0, -12.906398],
    [100, 340, 8.979013],
    [-300, 1000, 57.367234],
    [250, 2100, 34.35969],
    [-700, 3000, 284.448629],
  ]) {
    expect(heightAt(across, along)).toBeCloseTo(height, 5);
  }
  const land = await buildLand();
  const planting = plant(land);
  expect(Object.values(planting).map(({ length }) => length)).toEqual([5312, 666, 451, 1087]);
  const [first] = planting.conifers;
  expect(first.x).toBeCloseTo(-465.329785, 5);
  expect(first.size).toBeCloseTo(18.73658, 5);
});
