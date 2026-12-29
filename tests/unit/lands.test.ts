import { describe, expect, test } from 'vitest';
import { landLoader, MOST_WAIT_SECONDS } from '../../src/lib/lands';
import { stages } from '../../src/lib/stages';

/** A world whose lands are ready, or not, when the test says. */
function fakeWorld() {
  const ready = new Set([0]);
  const asked: number[] = [];
  let settle = { done: () => {}, fail: () => {} };
  return {
    asked,
    has: (stage: number) => ready.has(stage),
    load(stage: number) {
      asked.push(stage);
      return new Promise<void>((resolve, reject) => {
        settle = {
          done: () => {
            ready.add(stage);
            resolve();
          },
          fail: () => reject(new Error('No worker')),
        };
      });
    },
    done: async () => settle.done(),
    fail: async () => settle.fail(),
  };
}

describe('getting the next land ready', () => {
  test('a land is asked for once while it is on its way, and not once it is there', async () => {
    const world = fakeWorld();
    const lands = landLoader(world);
    lands.fetch(1);
    lands.fetch(1);
    expect(world.asked).toEqual([1]);
    await world.done();
    lands.fetch(1);
    expect(world.asked).toEqual([1]);
  });

  test('there is nothing beyond the last stage', () => {
    const world = fakeWorld();
    const lands = landLoader(world);
    lands.fetch(stages.length);
    expect(world.asked).toEqual([]);
    expect(lands.waitFor(stages.length, 1)).toBe(false);
  });

  test('the jet waits for a land that is on its way', async () => {
    const world = fakeWorld();
    const lands = landLoader(world);
    lands.fetch(1);
    expect(lands.waitFor(1, 1)).toBe(true);
    await world.done();
    expect(lands.waitFor(1, 1)).toBe(false);
  });

  test('a land that fails is neither waited for nor asked for again in that flight', async () => {
    const world = fakeWorld();
    const lands = landLoader(world);
    lands.fetch(1);
    await world.fail();
    await Promise.resolve();
    expect(lands.waitFor(1, 0)).toBe(false);
    lands.fetch(1);
    expect(world.asked).toEqual([1]);
    lands.restart();
    lands.fetch(1);
    expect(world.asked).toEqual([1, 1]);
    expect(lands.waitFor(1, 0)).toBe(true);
  });

  test('a land that never comes is given up', () => {
    const lands = landLoader(fakeWorld());
    lands.fetch(1);
    for (let i = 0; i < MOST_WAIT_SECONDS - 1; i++) expect(lands.waitFor(1, 1)).toBe(true);
    expect(lands.waitFor(1, 2)).toBe(false);
    expect(lands.waitFor(1, 0)).toBe(false);
    lands.restart();
    expect(lands.waitFor(1, 0)).toBe(true);
  });
});
