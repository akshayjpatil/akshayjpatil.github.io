import { describe, expect, test } from 'vitest';
import { BEACONS, SEA, type Spot } from '../../src/lib/isle';
import { buildLand, readable } from '../../src/isle/land';

const numbers = buildLand();
const land = readable(numbers);
const { start, beacons, summit, sights, camps, props } = land;
const apart = (a: Spot, b: Spot) => Math.hypot(a.x - b.x, a.z - b.z);

/** Everywhere that a soldier half a metre wide can get to on dry, gentle ground, a metre at a time. */
const walked = (() => {
  const half = Math.ceil(land.reach);
  const wide = half * 2 + 1;
  const reached = new Uint8Array(wide * wide);
  const key = (x: number, z: number) => (z + half) * wide + x + half;
  const queue: [number, number][] = [[start.x, start.z]];
  reached[key(start.x, start.z)] = 1;
  for (const [x, z] of queue) {
    for (const [nextX, nextZ] of [[x + 1, z], [x - 1, z], [x, z + 1], [x, z - 1]]) {
      if (Math.hypot(nextX, nextZ) >= half || reached[key(nextX, nextZ)]) continue;
      if (land.slopeAt(nextX, nextZ) > 0.8 || land.heightAt(nextX, nextZ) < SEA) continue;
      if ([...land.solidsNear(nextX, nextZ, 0.5)].length) continue;
      reached[key(nextX, nextZ)] = 1;
      queue.push([nextX, nextZ]);
    }
  }
  /** Whether the soldier got to within `radius` of a place. */
  return ({ x, z }: Spot, radius: number) => {
    for (let dz = -radius; dz <= radius; dz++) {
      for (let dx = -radius; dx <= radius; dx++) {
        if (Math.hypot(dx, dz) <= radius && reached[key(Math.round(x + dx), Math.round(z + dz))]) return true;
      }
    }
    return false;
  };
})();

describe('the way on foot from the start', () => {
  test.each(beacons)('reaches $name', (beacon) => expect(walked(beacon, 4)).toBe(true));
  test('reaches the summit', () => expect(walked(summit, 1)).toBe(true));
  test.each(sights)('reaches $name', (sight) => expect(walked(sight, sight.radius - 2)).toBe(true));
  test('reaches every camp', () => {
    for (const camp of camps) expect(walked(camp, 2), `${camp.x}, ${camp.z}`).toBe(true);
  });
});

test('the rings are level, with only the tower in them', () => {
  expect(beacons).toHaveLength(BEACONS);
  for (const spot of [...beacons, summit]) {
    const height = land.heightAt(spot.x, spot.z);
    for (let angle = 0; angle < 6.2; angle += 0.4) {
      for (const away of [3, 6, 8.5]) {
        const there = land.heightAt(spot.x + Math.cos(angle) * away, spot.z + Math.sin(angle) * away);
        expect(Math.abs(there - height)).toBeLessThan(0.15);
      }
    }
  }
  for (const beacon of beacons) {
    const tower = { x: beacon.x, z: beacon.z, radius: 1.6 };
    expect([...land.solidsNear(beacon.x, beacon.z, 8.5)]).toEqual([tower]);
    expect([...land.solidsNear(beacon.x + 6, beacon.z, 1)]).toEqual([]);
  }
  expect([...land.solidsNear(summit.x, summit.z, 12)]).toEqual([]);
});

test('the summit stands over the island', () => {
  const top = land.heightAt(summit.x, summit.z);
  expect(top).toBeGreaterThan(54);
  expect(top).toBeLessThan(65);
  expect(numbers.heights.reduce((most, height) => Math.max(most, height))).toBeLessThan(top + 2);
});

test('the sea is all round it', () => {
  for (let angle = 0; angle < 6.28; angle += 0.05) {
    expect(land.heightAt(Math.cos(angle) * land.reach, Math.sin(angle) * land.reach)).toBeLessThan(SEA - 1);
  }
});

test('everything stands on dry land, but for rocks in the shallows', () => {
  for (const { kind, x, y, z } of props) {
    const ground = land.heightAt(x, z);
    expect(y, `${kind} at ${x}, ${z}`).toBeLessThanOrEqual(ground + 1e-3);
    expect(y).toBeGreaterThan(ground - 3);
    expect(ground, `${kind} at ${x}, ${z}`).toBeGreaterThan(kind === 'boulder' ? -1.01 : SEA + 0.3);
  }
  for (const spot of [start, ...beacons, summit, ...sights, ...camps]) {
    expect(land.heightAt(spot.x, spot.z)).toBeGreaterThan(SEA + 0.5);
  }
});

test('creatures leave the start alone, and have room', () => {
  for (const camp of camps) {
    expect(apart(camp, start)).toBeGreaterThan(45);
    expect(camp.foes.length).toBeLessThanOrEqual(4);
    expect([...land.solidsNear(camp.x, camp.z, 4)]).toEqual([]);
    if (camp.beacon !== undefined) {
      expect(apart(camp, beacons[camp.beacon])).toBeGreaterThan(9);
      expect(apart(camp, beacons[camp.beacon])).toBeLessThan(25);
    }
  }
  // Each beacon has a guard that notices whoever lights it.
  beacons.forEach((beacon, i) => {
    const guards = camps.filter((camp) => camp.beacon === i).map((camp) => apart(camp, beacon));
    expect(Math.min(...guards)).toBeLessThan(13);
  });
  expect(new Set(camps.map(({ beacon }) => beacon))).toEqual(new Set([undefined, 0, 1, 2, 3]));
  expect(camps.filter(({ foes }) => foes.includes('warden')).map((camp) => apart(camp, summit) < 14)).toEqual([true]);
});

test('solids are found from any side', () => {
  const oak = props.find(({ kind }) => kind === 'oak')!;
  const found = (x: number, z: number, within: number) => [...land.solidsNear(x, z, within)].some((s) => s.x === oak.x && s.z === oak.z);
  for (const [dx, dz] of [[9, 0], [-9, 0], [0, 9], [0, -9]]) {
    expect(found(oak.x + dx, oak.z + dz, 9)).toBe(true);
    expect(found(oak.x + dx, oak.z + dz, 7)).toBe(false);
  }
});

test('it is the same island every time', () => expect(buildLand()).toEqual(numbers));
