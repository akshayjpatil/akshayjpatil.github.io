import { describe, expect, test } from 'vitest';
import { makePatterns } from '../../src/jet/patterns';
import { buildLand, readable } from '../../src/isle/land';
import { createLitter } from '../../src/isle/litter';
import { springBack } from '../../src/isle/tread';
import { GUST_SPEED, HEADING, LULL, windOf } from '../../src/isle/wind';
import { SEA } from '../../src/lib/isle';

const land = readable(buildLand());
const windAt = windOf(makePatterns());
const still = { vx: 0, vz: 0 };
const calm = () => ({ x: 0, z: 0, strength: 0 });

describe('the wind', () => {
  const samples = Array.from({ length: 4000 }, (_, i) => windAt((i * 37.7) % 400 - 200, (i * 91.3) % 400 - 200, i * 0.05));

  test('has lulls and gusts, and blows mostly one way', () => {
    const strengths = samples.map(({ strength }) => strength);
    expect(Math.min(...strengths)).toBeCloseTo(LULL);
    expect(Math.max(...strengths)).toBeCloseTo(1);
    const along = samples.map(({ x, z }) => x * HEADING.x + z * HEADING.z);
    expect(along.filter((push) => push > 0).length / along.length).toBeGreaterThan(0.95);
    for (const { x, z, strength } of samples) expect(Math.hypot(x, z)).toBeCloseTo(strength);
  });

  test('carries a gust downwind', () => {
    const [here, later] = [windAt(10, 20, 3), windAt(10 + HEADING.x * GUST_SPEED * 2, 20 + HEADING.z * GUST_SPEED * 2, 5)];
    expect(later.strength).toBeCloseTo(here.strength, 1);
  });
});

describe('fallen leaves', () => {
  const oak = land.props.find(({ kind, y }) => kind === 'oak' && y > 3)!;
  const under = { x: oak.x, z: oak.z, ...still };

  test('fall, come to rest on the ground or the water, and go', () => {
    const litter = createLitter(land, windAt);
    let [flew, lay, lowest, fastest] = [0, 0, 0, 0];
    for (let i = 0; i < 1800; i++) {
      litter.update(1 / 30, i / 30, under);
      for (const { x, y, z, lain, vy } of litter.leaves) {
        lowest = Math.min(lowest, y - Math.max(land.heightAt(x, z), SEA));
        fastest = Math.max(fastest, Math.abs(vy));
        if (lain < 0) flew++;
        else lay++;
      }
    }
    expect(lowest).toBeGreaterThan(-0.35);
    expect(fastest).toBeLessThan(4);
    expect(flew).toBeGreaterThan(2000);
    expect(lay).toBeGreaterThan(2000);
    expect(litter.leaves.length).toBeLessThanOrEqual(340);
  });

  test('sink slowly in still air, and swing as they do', () => {
    const litter = createLitter(land, calm);
    litter.update(0, 0, under);
    const leaf = litter.leaves.find(({ lain }) => lain < 0)!;
    const from = leaf.y;
    const tilts: number[] = [];
    let seconds = 0;
    for (; seconds < 1.5 && leaf.lain < 0; seconds += 1 / 60) {
      litter.update(1 / 60, seconds, under);
      tilts.push(leaf.tilt);
    }
    expect((from - leaf.y) / seconds).toBeGreaterThan(0.5);
    expect((from - leaf.y) / seconds).toBeLessThan(2);
    expect(Math.max(...tilts) - Math.min(...tilts)).toBeGreaterThan(0.8);
  });

  test('stay where they lie until somebody runs through them', () => {
    const litter = createLitter(land, calm);
    litter.update(0, 0, under);
    const leaf = litter.leaves.find(({ lain, x, z }) => lain >= 0 && land.heightAt(x, z) > SEA)!;
    const { x, z } = leaf;
    litter.update(1 / 60, 0, under);
    expect([leaf.x, leaf.z]).toEqual([x, z]);
    litter.update(1 / 60, 0, { x, z, vx: 5, vz: 0 });
    expect(leaf.lain).toBe(-1);
    expect(leaf.vy).toBeGreaterThan(0);
  });
});

test('grass that was trodden down swings past upright and comes to rest', () => {
  expect(springBack(0, 1.5, 3.6)).toBe(1);
  expect(springBack(0.8, 1.5, 3.6)).toBeLessThan(-0.1);
  expect(Math.abs(springBack(3, 1.5, 3.6))).toBeLessThan(0.02);
});
