import { describe, expect, test } from 'vitest';
import {
  advance,
  BEACON_RING,
  BEACONS,
  beingLit,
  carryOn,
  foeKinds,
  newGame,
  STEEPEST,
  SUMMIT_RING,
  type Controls,
  type Foe,
  type FoeKind,
  type Game,
  type GameEvent,
  type Ground,
  type Spot,
} from '../../src/lib/isle';

const still: Controls = { x: 0, z: 0 };
const north: Controls = { x: 0, z: -1 };
const east: Controls = { x: 1, z: 0 };
const FRAME = 1 / 60;

type Solid = Spot & { radius: number };

interface Lie extends Partial<Omit<Ground, 'solidsNear' | 'slopeAt'>> {
  solids?: Solid[];
}

/** A flat field, high and dry, with nothing in it but what is asked for. */
function field({ solids = [], ...rest }: Lie = {}): Ground {
  const heightAt = rest.heightAt ?? (() => 5);
  const slopeAt = (x: number, z: number) =>
    Math.hypot(heightAt(x + 0.2, z) - heightAt(x - 0.2, z), heightAt(x, z + 0.2) - heightAt(x, z - 0.2)) / 0.4;
  return {
    reach: 300,
    start: { x: 0, z: 0, yaw: 0 },
    beacons: [
      { x: 0, z: -200, name: 'North' },
      { x: 200, z: 0, name: 'East' },
      { x: 0, z: 200, name: 'South' },
      { x: -200, z: 0, name: 'West' },
    ],
    summit: { x: 200, z: -200 },
    camps: [],
    sights: [],
    ...rest,
    heightAt,
    slopeAt,
    solidsNear: (x, z, within) =>
      solids.filter((solid) => Math.hypot(solid.x - x, solid.z - z) < within + solid.radius),
  };
}

/** A repeatable stand-in for chance. */
function dice(seed = 1) {
  let state = seed;
  return () => {
    state = (state * 16807) % 2147483647;
    return state / 2147483647;
  };
}

type Steer = Controls | ((game: Game) => Controls);

/** Plays on for some seconds, or until `stop` says so, and gives back all that happened. */
function play(
  game: Game,
  ground: Ground,
  seconds: number,
  steer: Steer = still,
  stop: (events: GameEvent[]) => boolean = () => false,
  random = dice(),
): GameEvent[] {
  const all: GameEvent[] = [];
  for (let left = seconds; left > 1e-9 && !game.over; left -= FRAME) {
    const events = advance(game, ground, typeof steer === 'function' ? steer(game) : steer, FRAME, random);
    all.push(...events);
    if (stop(events)) break;
  }
  return all;
}

const camp = (foe: FoeKind, x: number, z: number) => ({ x, z, foes: [foe] });
const wardenOf = (game: Game) => game.foes.find(({ kind }) => kind === 'warden') as Foe;
const gap = (a: Spot, b: Spot) => Math.hypot(a.x - b.x, a.z - b.z);
const count = (events: GameEvent[], type: GameEvent['type']) => events.filter((event) => event.type === type).length;
const speedOf = ({ soldier }: Game) => Math.hypot(soldier.vx, soldier.vz);

/** Takes the rifle away, to look at the creatures alone. */
function unarmed(game: Game) {
  game.range = 0;
  return game;
}

describe('walking', () => {
  test('the soldier gets up to a jog quickly but not at once, and stops as quickly', () => {
    const [game, ground] = [newGame(field()), field()];
    advance(game, ground, north, FRAME, dice());
    expect(speedOf(game)).toBeGreaterThan(0.3);
    expect(speedOf(game)).toBeLessThan(3);
    play(game, ground, 1, north);
    expect(speedOf(game)).toBeCloseTo(6.2, 1);
    expect(game.soldier.z).toBeLessThan(-5);
    play(game, ground, 0.6);
    expect(speedOf(game)).toBeLessThan(0.1);
  });

  test('half a push on the stick is a walk, and a push of more than 1 is no faster', () => {
    const [walk, jog] = [newGame(field()), newGame(field())];
    play(walk, field(), 1, { x: 0.5, z: 0 });
    play(jog, field(), 1, { x: 9, z: 0 });
    expect(speedOf(walk)).toBeCloseTo(3.1, 1);
    expect(speedOf(jog)).toBeCloseTo(6.2, 1);
  });

  test('turns smoothly to where it goes, with the rifle too when there is nothing to aim at', () => {
    const [game, ground] = [newGame(field()), field()];
    advance(game, ground, east, FRAME, dice());
    expect(game.soldier.yaw).toBeLessThan(0);
    expect(game.soldier.yaw).toBeGreaterThan(-0.6);
    play(game, ground, 1, east);
    expect(game.soldier.yaw).toBeCloseTo(-Math.PI / 2, 2);
    expect(game.soldier.aim).toBeCloseTo(-Math.PI / 2, 2);
  });

  test('keeps running through a turn, and comes to a stop first only to go back', () => {
    const slowest = (way: Controls) => {
      const [game, ground] = [newGame(field()), field()];
      play(game, ground, 1, north);
      let least = Infinity;
      play(game, ground, 1, way, () => ((least = Math.min(least, speedOf(game))), false));
      return least;
    };
    expect(slowest(east)).toBeGreaterThan(4);
    expect(slowest({ x: 0, z: 1 })).toBeLessThan(1);
  });

  test('uphill is slower than level ground', () => {
    const hill = field({ heightAt: (_x, z) => 100 - z * 0.6 });
    const game = newGame(hill);
    play(game, hill, 1, north);
    expect(speedOf(game)).toBeLessThan(5.2);
    expect(speedOf(game)).toBeGreaterThan(3.5);
    expect(game.soldier.y).toBeCloseTo(hill.heightAt(game.soldier.x, game.soldier.z));
  });

  test('a cliff cannot be climbed, and one met at an angle is walked along', () => {
    const cliff = field({ heightAt: (_x, z) => 5 + Math.max(0, -4 - z) * 2 });
    const game = newGame(cliff);
    play(game, cliff, 6, north);
    expect(game.soldier.y).toBeLessThan(5.5);
    const before = game.soldier.x;
    play(game, cliff, 2, { x: 0.5, z: -0.86 });
    expect(game.soldier.y).toBeLessThan(5.6);
    expect(game.soldier.x - before).toBeGreaterThan(4.5);
  });

  test('no way up a round hill that is too steep, whichever way the soldier turns', () => {
    const steep = STEEPEST * 1.4;
    const hill = field({ heightAt: (x, z) => 5 + Math.max(0, 20 - Math.hypot(x, z + 25)) * steep });
    const game = newGame(hill);
    const random = dice(4);
    let way = 0;
    play(game, hill, 60, ({ soldier, time }) => {
      if (time % 0.5 < FRAME) way = (random() - 0.5) * 3;
      const angle = Math.atan2(-25 - soldier.z, -soldier.x) + way;
      return { x: Math.cos(angle), z: Math.sin(angle) };
    });
    expect(game.soldier.y).toBeLessThan(7);
  });

  test('wades slowly and does not go in over the waist', () => {
    const shore = field({ heightAt: (_x, z) => 0.5 + z * 0.2 });
    const game = newGame(shore);
    play(game, shore, 1.5, north, () => game.soldier.wading);
    play(game, shore, 0.5, north);
    expect(speedOf(game)).toBeLessThan(4.8);
    play(game, shore, 10, north);
    expect(game.soldier.y).toBeGreaterThan(-1.15);
    expect(game.soldier.y).toBeLessThan(-0.9);
    expect(game.soldier.wading).toBe(true);
    const before = game.soldier.x;
    play(game, shore, 2, { x: 0.7, z: -0.7 });
    expect(game.soldier.x - before).toBeGreaterThan(3);
  });

  test('goes round a tree in the way, never through it, even in long frames', () => {
    const tree = { x: 0, z: -6, radius: 0.5 };
    const wood = field({ solids: [tree] });
    for (const dt of [FRAME, 0.1]) {
      const game = newGame(wood);
      let closest = Infinity;
      for (let time = 0; time < 4; time += dt) {
        advance(game, wood, north, dt, dice());
        closest = Math.min(closest, gap(game.soldier, tree));
      }
      expect(closest).toBeGreaterThan(0.8);
      expect(game.soldier.z).toBeLessThan(-12);
    }
  });

  test('never leaves the island', () => {
    const small = field({ reach: 20 });
    const game = newGame(small);
    play(game, small, 10, { x: 0.8, z: -0.6 });
    expect(Math.hypot(game.soldier.x, game.soldier.z)).toBeLessThanOrEqual(20);
  });
});

describe('the rifle', () => {
  test('leaves a sleeping creature alone until the soldier walks up to it', () => {
    const ground = field({ camps: [camp('cairn', 0, -20)] });
    const game = newGame(ground);
    expect(count(play(game, ground, 5), 'shot')).toBe(0);
    game.soldier.z = -7;
    const events = play(game, ground, 1);
    expect(count(events, 'shot')).toBeGreaterThan(3);
    expect(events).toContainEqual(expect.objectContaining({ type: 'shot', hit: game.foes[0].id }));
    expect(game.foes[0].health).toBeLessThan(foeKinds.cairn.health);
    expect(game.foes[0].state).not.toBe('idle');
  });

  test('turns first, then fires bursts of three', () => {
    const ground = field({ camps: [camp('cairn', 0, 12)] });
    const game = newGame(ground);
    const times: number[] = [];
    for (let i = 0; i < 90; i++) {
      const shots = count(advance(game, ground, still, FRAME, dice()), 'shot');
      for (let shot = 0; shot < shots; shot++) times.push(game.time);
    }
    expect(times[0]).toBeGreaterThan(0.1);
    const gaps = times.slice(1, 6).map((time, i) => time - times[i]);
    expect(gaps[0]).toBeLessThan(0.13);
    expect(gaps[1]).toBeLessThan(0.13);
    expect(gaps[2]).toBeGreaterThan(0.28);
    expect(gaps[2]).toBeLessThan(0.36);
    expect(gaps[3]).toBeLessThan(0.13);
  });

  test('picks the nearest, and never shoots through walls or hills', () => {
    const camps = [camp('cairn', 0, -12), camp('cairn', 9, 0)];
    const open = field({ camps });
    const game = newGame(open);
    play(game, open, 0.3);
    expect(game.soldier.target).toBe(game.foes[1].id);

    const walled = field({ camps: [camps[1]], solids: [{ x: 5, z: 0, radius: 1 }] });
    const behind = newGame(walled);
    expect(count(play(behind, walled, 2), 'shot')).toBe(0);

    const ridge = field({ camps: [camps[1]], heightAt: (x) => 5 + Math.max(0, 5 - Math.abs(x - 5) * 3) });
    const below = newGame(ridge);
    expect(count(play(below, ridge, 2), 'shot')).toBe(0);
  });

  test('reloads by itself when empty', () => {
    const ground = field({ camps: [camp('warden', 0, -13)] });
    const game = newGame(ground);
    game.soldier.rounds = 2;
    const events = play(game, ground, 5, still, (now) => count(now, 'reload') > 0);
    expect(count(events, 'shot')).toBe(2);
    expect(game.soldier.reloading).toBeGreaterThan(0);
    const start = game.time;
    play(game, ground, 5, still, (now) => count(now, 'reloaded') > 0);
    expect(game.time - start).toBeCloseTo(1.7, 1);
    expect(game.soldier.rounds).toBeGreaterThanOrEqual(29);
  });

  test('and in a lull when under half, but not when over', () => {
    for (const [rounds, reloads] of [[14, 1], [20, 0]]) {
      const game = newGame(field());
      game.soldier.rounds = rounds;
      expect(count(play(game, field(), 1.3), 'reload')).toBe(0);
      expect(count(play(game, field(), 0.4), 'reload')).toBe(reloads);
    }
  });

  test('walking up to a creature while firing is slower, and running from it is not', () => {
    const ground = field({ camps: [camp('warden', 0, -14)] });
    for (const [controls, speed] of [[east, 4.65], [{ x: 0, z: 1 }, 6.2]] as const) {
      const game = newGame(ground);
      game.soldier.z = -1;
      play(game, ground, 0.7, still);
      play(game, ground, 0.6, controls);
      expect(speedOf(game)).toBeCloseTo(speed, 0);
    }
  });
});

describe('creatures', () => {
  test('nobody who stands still in a meadow is ever attacked', () => {
    const camps = [0, 1, 2, 3, 4, 5].map((i) => ({
      x: Math.cos(i) * 20,
      z: Math.sin(i) * 20,
      foes: ['bramble', 'lantern', 'bramble', 'cairn'] as const,
    }));
    const ground = field({ camps });
    const game = newGame(ground);
    const total = game.foes.length;
    const events = play(game, ground, 300);
    expect(events).toEqual([]);
    expect(game.foes).toHaveLength(total);
    expect(game.soldier.health).toBe(6);
    expect(game.dangers).toEqual([]);
  });

  test('camps look alive: brambles stroll about, but keep near home', () => {
    const ground = field({ camps: [{ x: 30, z: 0, foes: ['bramble', 'bramble', 'lantern'] }] });
    const game = newGame(ground);
    let furthest = 0;
    let strolled = false;
    play(game, ground, 60, () => {
      for (const foe of game.foes) {
        furthest = Math.max(furthest, gap(foe, foe.home));
        strolled ||= foe.speed > 0.3;
      }
      return still;
    });
    expect(strolled).toBe(true);
    expect(furthest).toBeGreaterThan(1);
    expect(furthest).toBeLessThan(3.5);
  });

  test('one that notices the soldier stops for a beat, then comes', () => {
    const ground = field({ camps: [camp('bramble', 0, -11)] });
    const game = unarmed(newGame(ground));
    advance(game, ground, still, FRAME, dice());
    expect(game.foes[0].state).toBe('notice');
    play(game, ground, 0.9);
    expect(game.foes[0].state).toBe('chase');
  });

  test('shooting one wakes its mates close by, and no other camp', () => {
    const ground = field({
      camps: [{ x: 0, z: -14, foes: ['bramble', 'bramble', 'bramble'] }, camp('bramble', 0, -40)],
    });
    const game = newGame(ground);
    play(game, ground, 5, still, (events) => count(events, 'shot') > 0);
    expect(game.foes.slice(0, 3).map(({ state }) => state)).not.toContain('idle');
    expect(game.foes[3].state).toBe('idle');
  });

  test('a bramble crouches, rushes, and hurts whoever stands still, once', () => {
    const ground = field({ camps: [camp('bramble', 0, -9)] });
    const game = unarmed(newGame(ground));
    const seen = new Set<string>();
    const events = play(game, ground, 6, () => (seen.add(game.foes[0].state), still), (now) => count(now, 'hurt') > 0);
    expect(count(events, 'hurt')).toBe(1);
    expect(events).toContainEqual({ type: 'hurt', health: 5 });
    expect([...seen]).toEqual(expect.arrayContaining(['notice', 'chase', 'windup', 'strike']));
    expect(count(play(game, ground, 1), 'hurt')).toBe(0);
  });

  const circling = (centre: () => Spot): Steer => ({ soldier }) => {
    const [x, z] = [soldier.x - centre().x, soldier.z - centre().z];
    const far = Math.hypot(x, z) || 1;
    // Mostly sideways, and a little outwards when too close.
    const out = Math.max(-0.4, Math.min(0.4, (11 - far) * 0.2));
    return { x: (-z / far) * 0.9 + (x / far) * out, z: (x / far) * 0.9 + (z / far) * out };
  };

  test.each(['bramble', 'lantern', 'cairn'] as const)('a %s cannot hit one who keeps moving sideways', (kind) => {
    const ground = field({ camps: [camp(kind, 0, -10)] });
    for (const armed of [true, false]) {
      const game = newGame(ground);
      game.foes[0].health = game.foes[0].most = 1e6;
      if (!armed) unarmed(game);
      const states = new Set<string>();
      const events = play(game, ground, 40, (now) => {
        states.add(now.foes[0].state);
        return (circling(() => now.foes[0].home) as (game: Game) => Controls)(now);
      });
      expect(states).toContain('strike');
      expect(count(events, 'hurt')).toBe(0);
    }
  });

  test.each(['lantern', 'cairn'] as const)('a %s does hit one who stands still', (kind) => {
    const ground = field({ camps: [camp(kind, 0, -11)] });
    const game = unarmed(newGame(ground));
    const events = play(game, ground, 12);
    expect(count(events, 'hurt')).toBeGreaterThan(0);
    expect(count(events, 'burst')).toBeGreaterThan(0);
  });

  test('a boulder marks where it comes down, and lands there after a second and a half', () => {
    const ground = field({ camps: [camp('cairn', 0, -11)] });
    const game = unarmed(newGame(ground));
    play(game, ground, 9, still, () => game.dangers.length > 0);
    const [boulder] = game.dangers;
    const { to } = boulder;
    const thrown = game.time;
    expect(gap(to, game.soldier)).toBeLessThan(0.5);
    let highest = 0;
    const events = play(game, ground, 3, () => {
      highest = Math.max(highest, boulder.y);
      return east;
    }, (now) => count(now, 'burst') > 0);
    expect(game.time - thrown).toBeCloseTo(1.5, 1);
    expect(highest).toBeGreaterThan(9);
    expect(events).toContainEqual(expect.objectContaining({ type: 'burst', kind: 'boulder', x: to.x, z: to.z }));
  });

  test('an orb stops at a wall', () => {
    const solids: Solid[] = [];
    const ground = field({ camps: [camp('lantern', 0, -11)], solids });
    const game = unarmed(newGame(ground));
    play(game, ground, 9, still, () => game.dangers.length > 0);
    solids.push({ x: 0, z: -4, radius: 1.5 });
    const events = play(game, ground, 2, still, (now) => count(now, 'burst') > 0);
    expect(count(events, 'burst')).toBe(1);
    expect(count(events, 'hurt')).toBe(0);
  });

  test('one who runs away gets away, and the creature goes home and heals', () => {
    for (const kind of ['bramble', 'lantern', 'cairn', 'warden'] as const) {
      const ground = field({ camps: [camp(kind, 0, -11)] });
      const game = newGame(ground);
      const [foe] = game.foes;
      // Tough enough to live through the shots fired over the shoulder.
      foe.health = foe.most = 1000;
      const events = play(game, ground, 1);
      expect(foe.health).toBeLessThan(foe.most);
      events.push(...play(game, ground, 12, { x: 0, z: 1 }));
      expect(count(events, 'hurt')).toBe(0);
      expect(['return', 'idle']).toContain(foe.state);
      play(game, ground, 30);
      expect(foe.state).toBe('idle');
      expect(foe.health).toBe(foe.most);
      expect(gap(foe, foe.home)).toBeLessThan(3.5);
    }
  });

  test('a creature that is led about never goes further than its leash', () => {
    const ground = field({ camps: [camp('bramble', 0, -10)] });
    const game = unarmed(newGame(ground));
    let furthest = 0;
    play(game, ground, 60, () => {
      furthest = Math.max(furthest, gap(game.foes[0], game.foes[0].home));
      game.soldier.health = 6;
      return { x: 0, z: 0.5 };
    });
    expect(furthest).toBeGreaterThan(10);
    expect(furthest).toBeLessThan(32);
  });

  test('brambles stay out of deep water, and lanterns float over it', () => {
    const lake = field({
      heightAt: (_x, z) => (z > -4 || z < -14 ? 1 : -3),
      camps: [camp('bramble', -3, -16), camp('lantern', 3, -16)],
    });
    const game = unarmed(newGame(lake));
    game.soldier.z = -3;
    for (const foe of game.foes) foe.state = 'chase';
    let nearest = Infinity;
    play(game, lake, 12, () => {
      game.soldier.health = 6;
      nearest = Math.min(nearest, game.foes[1].z);
      expect(lake.heightAt(game.foes[0].x, game.foes[0].z)).toBe(1);
      expect(game.foes[1].y).toBeGreaterThan(1.5);
      return still;
    });
  });

  test('creatures keep apart', () => {
    const ground = field({ camps: [{ x: 0, z: -10, foes: Array<FoeKind>(5).fill('bramble') }] });
    const game = unarmed(newGame(ground));
    play(game, ground, 8, () => {
      game.soldier.health = 6;
      return still;
    });
    for (const a of game.foes) for (const b of game.foes) if (a !== b) expect(gap(a, b)).toBeGreaterThan(0.8);
  });

  test('felling one scores, once, and it never comes back', () => {
    const ground = field({ camps: [camp('bramble', 0, -10)] });
    const game = newGame(ground);
    const events = play(game, ground, 60);
    expect(count(events, 'felled')).toBe(1);
    expect(game.score).toBe(100);
    expect(game.foes[0].state).toBe('felled');
  });

  test('some leave a field dressing, which heals whoever is hurt', () => {
    const ground = field({ camps: [camp('bramble', 0, -10)] });
    const game = newGame(ground);
    play(game, ground, 20, still, (events) => count(events, 'felled') > 0, () => 0);
    expect(game.pickups).toHaveLength(1);
    const [pickup] = game.pickups;
    Object.assign(game.soldier, { x: pickup.x, z: pickup.z });
    play(game, ground, 0.2);
    expect(game.pickups).toHaveLength(1);
    game.soldier.health = 3;
    expect(count(play(game, ground, 0.2), 'pickup')).toBe(1);
    expect(game.soldier.health).toBe(4);
    expect(game.pickups).toEqual([]);
  });
});

describe('the Warden', () => {
  test('sleeps at the summit even where no camp says so', () => {
    const game = newGame(field());
    expect(game.foes.map(({ kind }) => kind)).toEqual(['warden']);
    expect(gap(game.foes[0], field().summit)).toBeLessThan(15);
  });

  test('throws boulders by threes and sends a wave when one comes close', () => {
    const ground = field({ camps: [camp('warden', 0, -8)] });
    const game = unarmed(newGame(ground));
    let boulders = 0;
    const events = play(game, ground, 25, () => {
      game.soldier.health = 6;
      boulders = Math.max(boulders, game.dangers.filter(({ kind }) => kind === 'boulder').length);
      return still;
    });
    expect(count(events, 'warden')).toBe(1);
    expect(boulders).toBe(3);
    expect(events).toContainEqual(expect.objectContaining({ type: 'burst', kind: 'wave' }));
  });

  test('one who runs from the wave as it is wound up is not caught by it', () => {
    const ground = field({ camps: [camp('warden', 0, -8)] });
    const game = unarmed(newGame(ground));
    const [warden] = game.foes;
    play(game, ground, 40, () => {
      game.soldier.health = 6;
      return still;
    }, () => warden.state === 'windup' && warden.attack === 'wave');
    game.dangers = [];
    game.soldier.sinceHurt = 9;
    const events = play(game, ground, 4, { x: 0, z: 1 });
    expect(events).toContainEqual(expect.objectContaining({ type: 'burst', kind: 'wave' }));
    expect(count(events, 'hurt')).toBe(0);
  });
});

describe('beacons', () => {
  const at = (spot: Spot) => field({ start: { x: spot.x + 3, z: spot.z, yaw: 0 } });
  const [first] = field().beacons;

  test('three seconds in the ring light one: points, a boon and full health', () => {
    const ground = at(first);
    const game = newGame(ground);
    game.soldier.health = 2;
    play(game, ground, 1.5);
    expect(game.beacons[0].progress).toBeCloseTo(0.5, 1);
    const events = play(game, ground, 1.6);
    expect(events).toEqual([{ type: 'beacon', index: 0, points: 1000, boon: 'Quicker reload' }]);
    expect(game.beacons[0]).toEqual({ lit: true, progress: 1 });
    expect(game).toMatchObject({ score: 1000, summitOpen: false });
    expect(game.soldier.health).toBe(6);
    expect(game.reloadSeconds).toBeLessThan(1.7);
    expect(play(game, ground, 5)).toEqual([]);
  });

  test('a beacon is being lit only while the soldier stands in its ring', () => {
    const ground = field();
    const game = newGame(ground);
    const [first] = ground.beacons;
    expect(beingLit(game, ground)).toBeNull();
    Object.assign(game.soldier, { x: first.x, z: first.z });
    play(game, ground, 0.5);
    expect(beingLit(game, ground)).toBe(0);
    game.soldier.x = first.x + BEACON_RING + 1;
    play(game, ground, 0.1);
    expect(game.beacons[0].progress).toBeGreaterThan(0);
    expect(beingLit(game, ground)).toBeNull();

    Object.assign(game.soldier, { x: ground.summit.x, z: ground.summit.z });
    play(game, ground, 0.1);
    expect(beingLit(game, ground)).toBeNull();
    game.summitOpen = true;
    play(game, ground, 0.1);
    expect(beingLit(game, ground)).toBe('summit');
  });

  test('progress drains slowly outside the ring, and waits for a second after a hurt', () => {
    const ground = at(first);
    const game = newGame(ground);
    play(game, ground, 1.5);
    game.soldier.x = first.x + BEACON_RING + 1;
    play(game, ground, 1);
    expect(game.beacons[0].progress).toBeGreaterThan(0.3);
    expect(game.beacons[0].progress).toBeLessThan(0.49);
    const before = game.beacons[0].progress;
    game.soldier.x = first.x + 3;
    game.soldier.sinceHurt = 0;
    play(game, ground, 0.9);
    expect(game.beacons[0].progress).toBeCloseTo(before);
    play(game, ground, 1);
    expect(game.beacons[0].progress).toBeGreaterThan(before);
  });

  test('each boon in turn, and the summit wakes with the fourth', () => {
    const ground = field();
    const game = newGame(ground);
    const events: GameEvent[] = [];
    for (const index of [2, 0, 3, 1]) {
      Object.assign(game.soldier, { x: ground.beacons[index].x + 3, z: ground.beacons[index].z });
      events.push(...play(game, ground, 3.2));
    }
    const boons = events.flatMap((event) => (event.type === 'beacon' ? [event.boon] : []));
    expect(boons).toEqual(['Quicker reload', 'Longer range', 'More health', 'Harder hits']);
    expect(events.at(-1)).toEqual({ type: 'summit' });
    expect(game.summitOpen).toBe(true);
    expect(game.range).toBeGreaterThan(24);
    expect(game.mostHealth).toBeGreaterThan(6);
    expect(game.soldier.health).toBe(game.mostHealth);
    expect(game.damage).toBeGreaterThan(1);
  });

  test('the summit does nothing until it is open, then takes eight seconds to win', () => {
    const ground = at(field().summit);
    const game = unarmed(newGame(ground));
    wardenOf(game).state = 'felled';
    play(game, ground, 9);
    expect(game.summit.progress).toBe(0);
    game.summitOpen = true;
    play(game, ground, 7.8);
    expect(game.won).toBe(false);
    const events = play(game, ground, 0.5);
    expect(events).toEqual([{ type: 'won' }]);
    expect(game).toMatchObject({ won: true, over: true, score: 3000 });
    expect(advance(game, ground, north, 1, dice())).toEqual([]);
  });

  test('a sight counts once', () => {
    const ground = field({ sights: [{ x: 0, z: -10, radius: 5, name: 'The Old Bridge' }] });
    const game = newGame(ground);
    const events = play(game, ground, 3, north);
    expect(events).toEqual([{ type: 'sight', name: 'The Old Bridge', points: 250 }]);
    expect(game.seen).toEqual(new Set(['The Old Bridge']));
    expect(game.score).toBe(250);
  });
});

describe('going down', () => {
  function downed(ground: Ground) {
    const game = newGame(ground);
    game.soldier.health = 1;
    const events = play(unarmed(game), ground, 30);
    game.range = 24;
    return { game, events };
  }

  test('the last hurt ends it', () => {
    const { game, events } = downed(field({ camps: [camp('bramble', 0, -9)] }));
    expect(events.at(-1)).toEqual({ type: 'lost' });
    expect(game).toMatchObject({ over: true, won: false });
    expect(game.soldier.health).toBe(0);
  });

  test('carrying on keeps all but a fifth of the score, with every creature calm at home', () => {
    const ground = field({ camps: [camp('bramble', 0, -9), camp('cairn', 9, 0), camp('bramble', 40, 0)] });
    const { game } = downed(ground);
    game.score = 1005;
    game.beacons[1] = { lit: true, progress: 1 };
    game.foes[2].state = 'felled';
    game.foes[2].health = 0;
    game.foes[1].health = 3;
    carryOn(game, ground);
    expect(game).toMatchObject({ over: false, score: 804, dangers: [] });
    expect(game.soldier).toMatchObject({ x: 0, z: 0, health: 6, rounds: 30, reloading: 0 });
    expect(game.beacons[1].lit).toBe(true);
    expect(game.foes[2].state).toBe('felled');
    for (const foe of game.foes.slice(0, 2)) {
      expect(foe).toMatchObject({ state: 'idle', health: foe.most, ...foe.home });
    }
    // A moment to get away again, even when they are close.
    expect(play(game, ground, 3)).toEqual([]);
  });

  test('and gets up beside the beacon that was lit last, clear of its stones', () => {
    const [tower] = field().beacons;
    const ground = field({ start: { x: 3, z: -200, yaw: 0 }, solids: [{ ...tower, radius: 2.5 }] });
    const game = newGame(ground);
    play(game, ground, 3.2);
    Object.assign(game.soldier, { x: 90, z: 90, health: 0 });
    game.over = true;
    carryOn(game, ground);
    expect(gap(game.soldier, tower)).toBeGreaterThan(2.8);
    expect(gap(game.soldier, tower)).toBeLessThan(BEACON_RING + 2);
  });
});

describe('a whole game', () => {
  const guarded = (): Ground => {
    const { beacons, summit } = field();
    const around = [
      { x: 60, z: -60 },
      { x: -70, z: 50 },
      { x: 80, z: 70 },
      { x: -60, z: -80 },
    ];
    const trees = Array.from({ length: 800 }, (_, i) => {
      const [angle, far] = [i * 2.39996, 15 + 10 * Math.sqrt(i)];
      return { x: Math.cos(angle) * far, z: Math.sin(angle) * far, radius: 0.45 };
    });
    const clear = trees.filter((tree) => [...beacons, summit].every((spot) => gap(spot, tree) > 10));
    // Sorted into squares, as the real island does it, or this would take most of the time.
    const squares = new Map<string, Solid[]>();
    for (const tree of clear) {
      const key = `${Math.floor(tree.x / 20)} ${Math.floor(tree.z / 20)}`;
      squares.set(key, [...(squares.get(key) ?? []), tree]);
    }
    const solidsNear: Ground['solidsNear'] = (x, z, within) => {
      const found: Solid[] = [];
      const reach = within + 1;
      for (let row = Math.floor((z - reach) / 20); row <= Math.floor((z + reach) / 20); row++) {
        for (let column = Math.floor((x - reach) / 20); column <= Math.floor((x + reach) / 20); column++) {
          const trees = squares.get(`${column} ${row}`) ?? [];
          found.push(...trees.filter((tree) => gap(tree, { x, z }) < within + tree.radius));
        }
      }
      return found;
    };
    const ground = field({
      camps: [
        ...beacons.map((spot, beacon) => ({
          x: spot.x * 0.94,
          z: spot.z * 0.94,
          beacon,
          foes: (['bramble', 'bramble', 'lantern', 'cairn'] as const).slice(0, 3 + (beacon % 2)),
        })),
        ...around.map((spot) => ({ ...spot, foes: ['bramble', 'bramble', 'bramble', 'lantern', 'lantern'] as const })),
        { x: summit.x, z: summit.z + 9, foes: ['warden'] as const },
      ],
    });
    return { ...ground, solidsNear };
  };

  /** Walks to each beacon in turn, sidestepping whatever is awake, as a new player might. */
  const bot = (ground: Ground): Steer => (game) => {
    const next = game.beacons.findIndex(({ lit }) => !lit);
    const goal = next < 0 ? ground.summit : ground.beacons[next];
    const { soldier } = game;
    const far = gap(goal, soldier) || 1;
    const [x, z] = [(goal.x - soldier.x) / far, (goal.z - soldier.z) / far];
    // Round and round inside the ring while it fills.
    if (far < (next < 0 ? SUMMIT_RING : BEACON_RING) - 1) return { x: -z * 0.9 - x * 0.2, z: x * 0.9 - z * 0.2 };
    const foe = game.foes.find(({ id }) => id === soldier.target);
    if (!foe || foe.kind === 'warden') return { x, z };
    const [ox, oz] = [foe.x - soldier.x, foe.z - soldier.z];
    const apart = Math.hypot(ox, oz) || 1;
    const closer = apart > 10 ? 0.4 : -0.3;
    return { x: (-oz / apart) * 0.9 + (ox / apart) * closer, z: (ox / apart) * 0.9 + (oz / apart) * closer };
  };

  test('light four beacons, light the summit, win, in minutes', () => {
    for (const seed of [1, 2, 3]) {
      const ground = guarded();
      const game = newGame(ground);
      const random = dice(seed);
      let falls = 0;
      while (!game.won && game.time < 900) {
        play(game, ground, 900 - game.time, bot(ground), undefined, random);
        if (game.won || !game.over) break;
        falls++;
        carryOn(game, ground);
      }
      expect(game.won).toBe(true);
      expect(falls).toBeLessThan(4);
      expect(game.time).toBeGreaterThan(120);
      expect(game.time).toBeLessThan(600);
      expect(game.beacons.filter(({ lit }) => lit)).toHaveLength(BEACONS);
      expect(game.score).toBeGreaterThan(5500);
    }
  });

  test('is the same every time, given the same chances', () => {
    const [one, two] = [1, 2].map(() => {
      const ground = guarded();
      const game = newGame(ground);
      play(game, ground, 60, bot(ground), undefined, dice(7));
      return game;
    });
    expect(one).toEqual(two);
  });

  test('a step costs next to nothing', () => {
    const ground = guarded();
    const game = newGame(ground);
    const steer = bot(ground);
    play(game, ground, 20, steer);
    const start = performance.now();
    const frames = 60 / FRAME;
    play(game, ground, 60, steer);
    // Generous, as the machines that run this are slow and shared.
    expect((performance.now() - start) / frames).toBeLessThan(0.3);
  });
});
