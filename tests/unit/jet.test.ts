import { describe, expect, test } from 'vitest';
import {
  advance,
  CEILING,
  enemyKinds,
  FLOOR,
  HULLS,
  newGame,
  pickKind,
  playerX,
  resize,
  scoreOf,
  spawnGapAt,
  speedAt,
  type Enemy,
  type EnemyKind,
  type Game,
} from '../../src/lib/jet';

const WIDTH = 200;
const still = { steer: 0 };
const middling = () => 0.5;

/** A game in which nothing appears or fires by itself. */
function quietGame(changes: Partial<Game> = {}): Game {
  return { ...newGame(WIDTH), nextSpawn: Infinity, nextTracer: Infinity, ...changes };
}

function enemy(kind: EnemyKind, x: number, y: number, changes: Partial<Enemy> = {}): Enemy {
  const { hits } = enemyKinds[kind];
  return { id: 1, kind, x, y, vy: 0, lane: y, age: 0, hits, sinceHit: 9, nextShot: 9, ...changes };
}

const types = (events: { type: string }[]) => events.map(({ type }) => type);

describe('moving', () => {
  test('steering moves the jet up and down', () => {
    for (const steer of [1, -1]) {
      const game = quietGame();
      const { y } = game.player;
      advance(game, { steer }, 0.2, middling);
      expect(Math.sign(game.player.y - y)).toBe(steer);
    }
  });

  test('the jet stays between the ground and the gauges', () => {
    const game = quietGame();
    advance(game, { steer: 1 }, 5, middling);
    expect(game.player.y).toBe(CEILING);
    advance(game, { steer: -1 }, 5, middling);
    expect(game.player.y).toBe(FLOOR);
    advance(game, { steer: 0, dragTo: 500 }, 5, middling);
    expect(game.player.y).toBeCloseTo(CEILING);
  });

  test('a drag wins over the keys and ends where it points', () => {
    const game = quietGame();
    advance(game, { steer: 1, dragTo: 30 }, 1, middling);
    expect(game.player.y).toBeCloseTo(30, 1);
  });

  test('a long frame moves the jet as far as many short ones', () => {
    const [long, short] = [quietGame(), quietGame()];
    advance(long, { steer: 1 }, 0.2, middling);
    for (let i = 0; i < 12; i++) advance(short, { steer: 1 }, 1 / 60, middling);
    expect(long.player.y).toBeCloseTo(short.player.y, 5);
  });

  test('a resize keeps the jet at its place on the stage', () => {
    const game = quietGame();
    resize(game, 400);
    expect(game.player.x).toBe(playerX(400));
    expect(playerX(110)).toBeGreaterThanOrEqual(25);
  });
});

describe('enemies', () => {
  test('they come in from the right, and those that get past are forgotten', () => {
    const game = quietGame({ nextSpawn: 0.01 });
    advance(game, still, 0.02, () => 0.99);
    game.nextSpawn = Infinity;
    expect(game.enemies).toHaveLength(1);
    expect(game.enemies[0].x).toBeGreaterThan(WIDTH);
    advance(game, still, 8, middling);
    expect(game.enemies).toEqual([]);
    expect(game.points).toBe(0);
    expect(game.hulls).toBe(HULLS);
  });

  test('they appear within reach of the player', () => {
    for (const roll of [0, 0.2, 0.5, 0.8, 0.999]) {
      const game = quietGame({ nextSpawn: 0.01, time: 30 });
      advance(game, still, 0.02, () => roll);
      expect(game.enemies[0].y).toBeGreaterThanOrEqual(FLOOR);
      expect(game.enemies[0].y).toBeLessThanOrEqual(CEILING);
    }
  });

  test('a flight opens with cruisers, then weavers and gunners join', () => {
    const kindsAt = (time: number) =>
      new Set([0, 0.2, 0.4, 0.6, 0.8].map((roll) => pickKind(time, () => roll)));
    expect(kindsAt(0)).toEqual(new Set(['cruiser']));
    expect(kindsAt(8)).toEqual(new Set(['cruiser', 'weaver']));
    expect(kindsAt(20)).toEqual(new Set(['cruiser', 'weaver', 'gunner']));
  });

  test('weavers change height and cruisers do not', () => {
    const game = quietGame({ enemies: [enemy('weaver', 190, 40), enemy('cruiser', 190, 40)] });
    advance(game, still, 0.5, middling);
    expect(game.enemies[0].y).not.toBeCloseTo(40);
    expect(game.enemies[1].y).toBe(40);
  });

  test('only gunners shoot', () => {
    const game = quietGame({
      enemies: [enemy('gunner', 180, 20, { nextShot: 0 }), enemy('cruiser', 180, 70, { nextShot: 0 })],
    });
    expect(types(advance(game, still, 0.02, middling))).toEqual(['shot']);
    expect(game.shots).toHaveLength(1);
    expect(game.shots[0].y).toBe(20);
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
      const game = quietGame({ enemies: [enemy(kind, 150, 48)] });
      for (let i = 1; i <= hits; i++) {
        game.tracers = [{ x: game.enemies[0].x - 2, y: game.enemies[0].y, travelled: 0 }];
        const events = advance(game, still, 1 / 60, middling);
        expect(types(events)).toEqual([i < hits ? 'spark' : 'kill']);
        expect(game.tracers).toEqual([]);
      }
      expect(game.enemies).toEqual([]);
      expect(game.points).toBe(points);
    }
  });

  test('a tracer above or below an enemy misses', () => {
    const game = quietGame({
      enemies: [enemy('cruiser', 150, 48)],
      tracers: [{ x: 100, y: 58, travelled: 0 }],
    });
    expect(advance(game, still, 0.4, middling)).toEqual([]);
  });

  test('tracers have the same limited range on every screen', () => {
    const game = quietGame({ width: 900, tracers: [{ x: 60, y: 48, travelled: 0 }] });
    advance(game, still, 1, middling);
    expect(game.tracers).toEqual([]);
  });
});

describe('getting hit', () => {
  const ram = (game: Game) => enemy('cruiser', game.player.x + 10, game.player.y);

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
    game.shots = [{ x: game.player.x + 5, y: game.player.y, travelled: 0 }];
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
    expect(advance(game, { steer: 1 }, 1, middling)).toEqual([]);
    expect(game).toEqual(after);
  });

  test('a jet that never moves is shot down before long', () => {
    // A small repeatable generator, so that this always plays the same games.
    let seed = 7;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 20; i++) {
      const game = newGame(140);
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
