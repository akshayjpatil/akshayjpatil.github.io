import { Vector3 } from 'three/webgpu';
import { describe, expect, test } from 'vitest';
import { createFootwork, type Foot } from '../../src/isle/footwork';
import { advance, newGame, type Controls, type Ground } from '../../src/lib/isle';

const FRAME = 1 / 60;
const flat: Ground['heightAt'] = () => 50;
const still: Controls = { x: 0, z: 0 };
const north: Controls = { x: 0, z: -1 };
const south: Controls = { x: 0, z: 1 };

const field = (heightAt: Ground['heightAt']): Ground => ({
  reach: 900,
  start: { x: 0, z: 0, yaw: 0 },
  beacons: [0, 1, 2, 3].map((i) => ({ x: 400, z: i * 50, name: String(i) })),
  summit: { x: -400, z: 0 },
  camps: [],
  sights: [],
  heightAt,
  slopeAt: (x, z) =>
    Math.hypot(heightAt(x + 0.2, z) - heightAt(x - 0.2, z), heightAt(x, z + 0.2) - heightAt(x, z - 0.2)) / 0.4,
  solidsNear: () => [],
});

interface Seen {
  feet: Foot[];
  before: Foot[];
  at: Vector3;
  speed: number;
}

const copyOf = (foot: Foot): Foot => ({ ...foot, at: foot.at.clone(), from: foot.from.clone() });

/** Steers a soldier by the real rules, and looks at his feet in every frame. */
function follow(steer: (seconds: number) => Controls, seconds: number, look: (seen: Seen) => void, heightAt = flat) {
  const ground = field(heightAt);
  const game = newGame(ground);
  const footwork = createFootwork(heightAt, 0.14);
  const at = new Vector3(0, heightAt(0, 0), 0);
  footwork.settle(at, 0);
  for (let t = 0; t < seconds; t += FRAME) {
    advance(game, ground, steer(t), FRAME, Math.random);
    const { x, y, z, vx, vz, yaw } = game.soldier;
    const before = footwork.feet.map(copyOf);
    const speed = Math.hypot(vx, vz);
    at.set(x, y, z);
    const way = speed > 0.01 ? { dirX: vx / speed, dirZ: vz / speed } : { dirX: 0, dirZ: -1 };
    footwork.update({ at, hips: yaw, speed, ...way, braking: 0 }, FRAME);
    look({ feet: footwork.feet, before, at, speed });
  }
  return { ...footwork, at };
}

const moved = (a: Foot, b: Foot) => Math.hypot(a.at.x - b.at.x, a.at.z - b.at.z);
const ways: [string, (t: number) => Controls][] = [
  ['running', () => north],
  ['walking', () => ({ x: 0, z: -0.3 })],
  ['stopping', (t) => (t < 1 ? north : still)],
  ['turning back', (t) => (t < 1 ? north : south)],
  ['going in circles', (t) => ({ x: Math.sin(t * 2), z: -Math.cos(t * 2) })],
  ['tapping', (t) => (t % 0.5 < 0.12 ? { x: Math.sin(t * 9), z: Math.cos(t * 9) } : still)],
];

describe.each(ways)('the feet when %s', (_name, steer) => {
  test('stay where they are while they are down', () => {
    follow(steer, 3, ({ feet, before }) =>
      feet.forEach((foot, i) => {
        if (foot.planted && before[i].planted) expect(moved(foot, before[i])).toBeLessThan(1e-6);
      }),
    );
  });

  test('never leap', () => {
    follow(steer, 3, ({ feet, before, speed }) =>
      feet.forEach((foot, i) => expect(moved(foot, before[i]) / FRAME).toBeLessThan(6 + speed * 1.5)),
    );
  });

  test('keep on or over bumpy ground, and below his hips', () => {
    const bumps = (x: number, z: number) => 50 + Math.sin(z * 1.1) * 0.25 + Math.sin(x * 0.9) * 0.2 - z * 0.2;
    follow(
      steer,
      3,
      ({ feet, at }) => {
        for (const { at: ball } of feet) {
          expect(ball.y).toBeGreaterThan(bumps(ball.x, ball.z) - 1e-6);
          expect(ball.y - at.y).toBeLessThan(0.75);
        }
      },
      bumps,
    );
  });
});

test('soon after he stops both feet are down and under him, and then keep still', () => {
  const { feet, at } = follow((t) => (t < 1 ? north : still), 2.2, () => {});
  for (const foot of feet) {
    expect(foot.planted).toBe(true);
    expect(Math.hypot(foot.at.x - at.x, foot.at.z - at.z)).toBeLessThan(0.35);
  }
});

test('one foot is always down when he walks, and both are in the air for a moment when he runs', () => {
  const aloft = (push: number) => {
    let frames = 0;
    follow(() => ({ x: 0, z: -push }), 3, ({ feet }) => void (frames += Number(feet.every(({ planted }) => !planted))));
    return frames;
  };
  expect(aloft(0.25)).toBe(0);
  expect(aloft(1)).toBeGreaterThan(5);
});
