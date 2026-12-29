import { describe, expect, test } from 'vitest';
import {
  advance,
  CEILING,
  enemyKinds,
  FLOOR,
  HULLS,
  newGame,
  paceOf,
  pickKind,
  REACH,
  scoreOf,
  spawnGapAt,
  speedAt,
  type Bullet,
  type Enemy,
  type EnemyKind,
  type Game,
  type GameEvent,
} from '../../src/lib/jet';
import { CROSSING_SECONDS, STAGE_SECONDS, stages } from '../../src/lib/stages';

const still = { steerX: 0, steerY: 0 };
const middling = () => 0.5;

/** A game in which nothing appears or fires by itself. */
function quietGame(changes: Partial<Game> = {}): Game {
  return { ...newGame(), nextSpawn: Infinity, nextTracer: Infinity, ...changes };
}

function enemy(kind: EnemyKind, z: number, changes: Partial<Enemy> = {}): Enemy {
  const { hits } = enemyKinds[kind];
  const x = changes.x ?? 0;
  return { id: 1, kind, x, y: 24, z, vx: 0, lane: x, age: 0, hits, sinceHit: 9, nextShot: 9, ...changes };
}

const bullet = (changes: Partial<Bullet>): Bullet => ({ x: 0, y: 24, z: 0, vx: 0, vy: 0, vz: 0, ...changes });

const types = (events: { type: string }[]) => events.map(({ type }) => type);

describe('moving', () => {
  test('steering moves the jet up, down, left and right', () => {
    for (const direction of [1, -1]) {
      const game = quietGame();
      const { x, y } = game.player;
      advance(game, { steerX: direction, steerY: 0 }, 0.2, middling);
      expect(Math.sign(game.player.x - x)).toBe(direction);
      expect(game.player.y).toBe(y);
      advance(game, { steerX: 0, steerY: direction }, 0.2, middling);
      expect(Math.sign(game.player.y - y)).toBe(direction);
    }
  });

  test('the jet stays above the lake, below the clouds and between the shores', () => {
    const game = quietGame();
    advance(game, { steerX: 1, steerY: 1 }, 5, middling);
    expect(game.player).toMatchObject({ x: REACH, y: CEILING });
    advance(game, { steerX: -1, steerY: -1 }, 5, middling);
    expect(game.player).toMatchObject({ x: -REACH, y: FLOOR });
    advance(game, { ...still, dragTo: { x: 500, y: 500 } }, 5, middling);
    expect(game.player.x).toBeCloseTo(REACH);
    expect(game.player.y).toBeCloseTo(CEILING);
  });

  test('a drag wins over the keys and ends where it points', () => {
    const game = quietGame();
    advance(game, { steerX: 1, steerY: 1, dragTo: { x: -9, y: 15 } }, 1, middling);
    expect(game.player.x).toBeCloseTo(-9, 1);
    expect(game.player.y).toBeCloseTo(15, 1);
  });

  test('a long frame moves the jet as far as many short ones', () => {
    const [long, short] = [quietGame(), quietGame()];
    const controls = { steerX: 1, steerY: 1 };
    advance(long, controls, 0.2, middling);
    for (let i = 0; i < 12; i++) advance(short, controls, 1 / 60, middling);
    expect(long.player.x).toBeCloseTo(short.player.x, 5);
    expect(long.player.y).toBeCloseTo(short.player.y, 5);
  });
});

describe('enemies', () => {
  test('they come from far ahead, and those that get past are forgotten', () => {
    const game = quietGame({ nextSpawn: 0.01 });
    advance(game, still, 0.02, () => 0.99);
    game.nextSpawn = Infinity;
    expect(game.enemies).toHaveLength(1);
    expect(game.enemies[0].z).toBeGreaterThan(500);
    advance(game, still, 8, middling);
    expect(game.enemies).toEqual([]);
    expect(game.points).toBe(0);
    expect(game.hulls).toBe(HULLS);
  });

  test('they appear within reach of the player', () => {
    for (const roll of [0, 0.2, 0.5, 0.8, 0.999]) {
      const game = quietGame({ nextSpawn: 0.01, time: 30 });
      advance(game, still, 0.02, () => roll);
      const [{ x, y }] = game.enemies;
      expect(Math.abs(x)).toBeLessThanOrEqual(REACH);
      expect(y).toBeGreaterThanOrEqual(FLOOR);
      expect(y).toBeLessThanOrEqual(CEILING);
    }
  });

  test('a flight opens with cruisers, then weavers and gunners join', () => {
    const kindsAt = (time: number) =>
      new Set([0, 0.2, 0.4, 0.6, 0.8].map((roll) => pickKind(time, () => roll)));
    expect(kindsAt(0)).toEqual(new Set(['cruiser']));
    expect(kindsAt(8)).toEqual(new Set(['cruiser', 'weaver']));
    expect(kindsAt(20)).toEqual(new Set(['cruiser', 'weaver', 'gunner']));
  });

  test('weavers swing from side to side and cruisers do not', () => {
    const game = quietGame({ enemies: [enemy('weaver', 400), enemy('cruiser', 400)] });
    advance(game, still, 0.5, middling);
    expect(game.enemies[0].x).not.toBeCloseTo(0);
    expect(game.enemies[1].x).toBe(0);
  });

  test('only gunners shoot, and at where the player is', () => {
    const game = quietGame({
      enemies: [
        enemy('gunner', 400, { x: 20, y: 40, nextShot: 0 }),
        enemy('cruiser', 400, { x: -20, nextShot: 0 }),
      ],
    });
    expect(types(advance(game, still, 0.02, middling))).toEqual(['shot']);
    expect(game.shots).toHaveLength(1);
    const [{ x, y, z, vx, vy, vz }] = game.shots;
    const seconds = z / -vz;
    expect(x + vx * seconds).toBeCloseTo(game.player.x);
    expect(y + vy * seconds).toBeCloseTo(game.player.y);
  });

  test('the pace rises to a limit', () => {
    expect(speedAt(0)).toBe(1);
    expect(speedAt(30)).toBeGreaterThan(speedAt(10));
    expect(speedAt(9999)).toBe(speedAt(999));
    expect(spawnGapAt(30)).toBeLessThan(spawnGapAt(10));
    expect(spawnGapAt(9999)).toBeGreaterThan(0);
  });
});

describe('shooting', () => {
  test('the guns fire by themselves', () => {
    const game = quietGame({ nextTracer: 0 });
    expect(types(advance(game, still, 0.4, middling))).toContain('tracer');
  });

  test('an enemy goes down after enough hits and pays its points', () => {
    for (const kind of Object.keys(enemyKinds) as EnemyKind[]) {
      const { hits, points } = enemyKinds[kind];
      const game = quietGame({ enemies: [enemy(kind, 250)] });
      for (let i = 1; i <= hits; i++) {
        const { x, y, z } = game.enemies[0];
        game.tracers = [bullet({ x, y, z })];
        const events = advance(game, still, 1 / 60, middling);
        expect(types(events)).toEqual([i < hits ? 'spark' : 'kill']);
        expect(game.tracers).toEqual([]);
      }
      expect(game.enemies).toEqual([]);
      expect(game.points).toBe(points);
    }
  });

  test('a tracer above, below or beside an enemy misses', () => {
    for (const place of [{ y: 34 }, { y: 14 }, { x: 10 }, { x: -10 }]) {
      const game = quietGame({
        enemies: [enemy('cruiser', 250)],
        tracers: [bullet({ z: 100, vz: 520, ...place })],
      });
      expect(advance(game, still, 0.5, middling)).toEqual([]);
    }
  });

  test('the guns turn a little towards an enemy that is nearly in line', () => {
    const hitsAt = (x: number) => {
      const game = quietGame({ nextTracer: 0, enemies: [enemy('cruiser', 300, { x })] });
      return types(advance(game, still, 0.6, middling)).filter((type) => type === 'spark').length;
    };
    expect(hitsAt(9)).toBeGreaterThan(0);
    expect(hitsAt(18)).toBe(0);
  });

  test('tracers have a limited range', () => {
    const game = quietGame({ tracers: [bullet({ z: 10, vz: 520 })] });
    advance(game, still, 1, middling);
    expect(game.tracers).toEqual([]);
  });
});

describe('getting hit', () => {
  const ram = ({ player: { x, y } }: Game) => enemy('cruiser', 5, { x, y });

  test('a collision costs a hull, takes the enemy too and earns nothing', () => {
    const game = quietGame();
    game.enemies = [ram(game)];
    expect(types(advance(game, still, 1 / 60, middling))).toEqual(['kill', 'hurt']);
    expect(game.hulls).toBe(HULLS - 1);
    expect(game.enemies).toEqual([]);
    expect(game.points).toBe(0);
  });

  test('a shot costs a hull', () => {
    const game = quietGame();
    game.shots = [bullet({ z: 3 })];
    expect(types(advance(game, still, 1 / 60, middling))).toEqual(['hurt']);
    expect(game.hulls).toBe(HULLS - 1);
    expect(game.shots).toEqual([]);
  });

  test('the jet is safe for a moment after a hit, and then not', () => {
    const game = quietGame();
    game.enemies = [ram(game)];
    advance(game, still, 1 / 60, middling);
    game.enemies = [ram(game)];
    advance(game, still, 1 / 60, middling);
    expect(game.hulls).toBe(HULLS - 1);
    game.enemies = [];
    advance(game, still, 3, middling);
    game.enemies = [ram(game)];
    advance(game, still, 1 / 60, middling);
    expect(game.hulls).toBe(HULLS - 2);
  });

  test('the last hull ends the game, and then nothing moves', () => {
    const game = quietGame({ hulls: 1 });
    game.enemies = [ram(game)];
    expect(types(advance(game, still, 1 / 60, middling))).toEqual(['kill', 'hurt', 'over']);
    expect(game.over).toBe(true);
    const after = structuredClone(game);
    expect(advance(game, { steerX: 1, steerY: 1 }, 1, middling)).toEqual([]);
    expect(game).toEqual(after);
  });

  test('a jet that never moves is shot down before long', () => {
    // A small repeatable generator, so that this always plays the same games.
    let seed = 7;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 20; i++) {
      const game = newGame();
      advance(game, still, 180, random);
      expect(game.over).toBe(true);
    }
  });
});

test('the score counts time in the air as well as kills', () => {
  const game = quietGame({ points: 250 });
  advance(game, still, 2.05, middling);
  expect(scoreOf(game)).toBe(270);
});

const LAST = stages.length - 1;
const HALF_CROSSING = CROSSING_SECONDS / 2;

/** A quiet game whose stage is over, so that the jet is about to go into cloud. */
const atStageEnd = (changes: Partial<Game> = {}) =>
  quietGame({ stageTime: STAGE_SECONDS, nextTracer: 0, nextSpawn: 0, ...changes });

describe('stages', () => {
  test('a flight starts at the first stage, or at the one asked for', () => {
    expect(newGame()).toMatchObject({ stage: 0, stageTime: 0, crossing: 0, won: false });
    expect(newGame(2)).toMatchObject({ stage: 2, stageTime: 0, crossing: 0, time: 0, hulls: HULLS });
  });

  test('a stage lasts a minute, and then the jet goes into cloud', () => {
    const game = quietGame();
    advance(game, still, STAGE_SECONDS - 0.5, middling);
    expect(game.stageTime).toBeCloseTo(STAGE_SECONDS - 0.5);
    expect(game.crossing).toBe(0);
    advance(game, still, 1.5, middling);
    expect(game.stageTime).toBe(STAGE_SECONDS);
    expect(game.crossing).toBeCloseTo(1 / CROSSING_SECONDS, 1);
  });

  test('the guns stop and nothing new appears or shoots in cloud', () => {
    const gunner = enemy('gunner', 500, { x: 20, nextShot: 0 });
    const game = atStageEnd({ enemies: [gunner] });
    expect(advance(game, still, 1, middling)).toEqual([]);
    expect(game.enemies).toHaveLength(1);
    expect(game.tracers).toEqual([]);
    expect(game.shots).toEqual([]);
  });

  test('the jet cannot be hurt in cloud', () => {
    const game = atStageEnd({ crossing: 0.1 });
    game.enemies = [enemy('cruiser', 5, { x: game.player.x, y: game.player.y })];
    game.shots = [bullet({ z: 3 })];
    expect(advance(game, still, 1 / 60, middling)).toEqual([]);
    expect(game.hulls).toBe(HULLS);
  });

  test('what is still about stays until half way, where the cloud is thickest', () => {
    const game = atStageEnd({
      enemies: [enemy('cruiser', 590)],
      shots: [bullet({ x: 20, z: 500 })],
      tracers: [bullet({ x: 20, z: 1, vz: 1 })],
    });
    advance(game, still, HALF_CROSSING - 0.1, middling);
    expect(game.enemies).toHaveLength(1);
    expect(game.shots).toHaveLength(1);
    advance(game, still, 0.2, middling);
    expect([game.enemies, game.shots, game.tracers]).toEqual([[], [], []]);
  });

  test('half way through the cloud the next stage begins and a hull comes back', () => {
    const game = atStageEnd({ hulls: 1 });
    expect(advance(game, still, HALF_CROSSING - 0.1, middling)).toEqual([]);
    expect(game.stage).toBe(0);
    const events = advance(game, still, 0.2, middling);
    expect(events).toMatchObject([{ type: 'stage', stage: 1 }]);
    expect(game).toMatchObject({ stage: 1, stageTime: 0, hulls: 2 });
    expect(game.crossing).toBeGreaterThanOrEqual(0.5);
  });

  test('a whole jet gets no extra hull', () => {
    const game = atStageEnd();
    advance(game, still, CROSSING_SECONDS, middling);
    expect(game.hulls).toBe(HULLS);
  });

  test('the new stage starts once the jet is out of the cloud', () => {
    const game = atStageEnd({ nextSpawn: Infinity });
    advance(game, still, CROSSING_SECONDS - 0.1, middling);
    expect(game.stageTime).toBe(0);
    expect(game.tracers).toEqual([]);
    advance(game, still, 1.1, middling);
    expect(game.crossing).toBe(0);
    expect(game.stageTime).toBeCloseTo(1, 1);
  });

  test('enemies and guns come back after the cloud', () => {
    const game = atStageEnd();
    advance(game, still, CROSSING_SECONDS, middling);
    const events = advance(game, still, 2, () => 0.9);
    expect(types(events)).toContain('tracer');
    expect(game.enemies.length).toBeGreaterThan(0);
  });

  test('the cloud holds just under half way while the next land is not ready', () => {
    const game = atStageEnd();
    expect(advance(game, { ...still, wait: true }, 20, middling)).toEqual([]);
    expect(game.stage).toBe(0);
    expect(game.crossing).toBeLessThan(0.5);
    expect(game.crossing).toBeGreaterThan(0.49);
    expect(types(advance(game, still, 0.1, middling))).toEqual(['stage']);
  });

  test('waiting does not stop a jet that is already on its way out', () => {
    const game = atStageEnd();
    advance(game, still, HALF_CROSSING + 0.1, middling);
    advance(game, { ...still, wait: true }, HALF_CROSSING, middling);
    expect(game.crossing).toBe(0);
  });

  test('flying out of the last stage wins, and then nothing moves', () => {
    const game = atStageEnd({ stage: LAST, enemies: [enemy('cruiser', 590)] });
    // There is no next land to wait for.
    const controls = { ...still, wait: true };
    expect(advance(game, controls, CROSSING_SECONDS - 0.1, middling)).toEqual([]);
    expect(game.enemies).toEqual([]);
    expect(types(advance(game, controls, 0.2, middling))).toEqual(['won']);
    expect(game).toMatchObject({ stage: LAST, won: true, over: true, crossing: 0 });
    const after = structuredClone(game);
    expect(advance(game, controls, 1, middling)).toEqual([]);
    expect(game).toEqual(after);
  });

  test('the last stage is flown in full once it is reached', () => {
    const game = atStageEnd({ stage: LAST - 1, nextSpawn: Infinity });
    expect(types(advance(game, still, CROSSING_SECONDS, middling))).toEqual(['stage']);
    expect(game).toMatchObject({ stage: LAST, crossing: 0, won: false, over: false });
  });

  test('a jet that is shot down has not won', () => {
    const game = quietGame({ stage: LAST, hulls: 1, shots: [bullet({ z: 3 })] });
    advance(game, still, 1 / 60, middling);
    expect(game).toMatchObject({ over: true, won: false });
  });

  test('flying time goes on counting in cloud', () => {
    const game = atStageEnd({ time: STAGE_SECONDS });
    advance(game, still, CROSSING_SECONDS, middling);
    expect(game.time).toBeCloseTo(STAGE_SECONDS + CROSSING_SECONDS);
  });

  test('a whole flight comes out the same whatever the frame length', () => {
    const fly = (frame: number) => {
      const game = quietGame();
      const events: GameEvent[] = [];
      const seconds = stages.length * (STAGE_SECONDS + CROSSING_SECONDS) + 1;
      for (let flown = 0; flown < seconds - 1e-6; flown += frame) {
        events.push(...advance(game, still, frame, middling));
      }
      const turns = types(events).filter((type) => type === 'stage' || type === 'won');
      return { events: turns, time: Math.round(game.time), stage: game.stage };
    };
    const expected = {
      events: ['stage', 'stage', 'stage', 'won'],
      time: stages.length * (STAGE_SECONDS + CROSSING_SECONDS),
      stage: LAST,
    };
    for (const frame of [1 / 144, 1 / 60, 1 / 25, 0.1]) expect(fly(frame)).toEqual(expected);
  });
});

describe('pace', () => {
  const pace = (stage: number, stageTime: number) => paceOf({ ...newGame(stage), stageTime });

  test('each stage starts a little easier than the last one ended, and harder than it began', () => {
    expect(pace(0, 0)).toBe(0);
    for (let stage = 1; stage <= LAST; stage++) {
      expect(pace(stage, 0)).toBeLessThan(pace(stage - 1, STAGE_SECONDS));
      expect(pace(stage, 0)).toBeGreaterThan(pace(stage - 1, 0));
    }
    expect(pace(1, 30)).toBe(41);
  });

  test('enemies, their guns and their speed follow the stage, not the time flown', () => {
    const [first, third] = [quietGame({ nextSpawn: 0.01 }), quietGame({ nextSpawn: 0.01, stage: 2 })];
    advance(first, still, 0.02, () => 0.2);
    advance(third, still, 0.02, () => 0.2);
    expect(first.enemies[0].kind).toBe('cruiser');
    expect(third.enemies[0].kind).toBe('gunner');

    const closing = (stage: number) => {
      const game = quietGame({ stage, time: 500, enemies: [enemy('cruiser', 500)] });
      advance(game, still, 1, middling);
      return 500 - game.enemies[0].z;
    };
    expect(closing(0)).toBeLessThan(closing(2));
  });
});
