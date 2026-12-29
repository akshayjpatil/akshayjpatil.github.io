/**
 * Rules of the fighter jet game: movement, spawning, collisions and scoring.
 * Nothing here draws or touches the page. Distances are in metres, measured
 * from the player's place in the valley: x to the right of the middle, y above
 * the lake, z ahead of the player.
 */

export const HULLS = 3;
export const FLOOR = 9;
export const CEILING = 46;
/** How far the jet may go to either side. */
export const REACH = 24;

const STEER_SPEED = 40;
const DRAG_SPEED = 110;
const TRACER_SPEED = 520;
const TRACER_RANGE = 430;
const TRACER_GAP = 0.15;
/** The guns turn a little towards an enemy that is this close to the line of fire. */
const AIM_X = 11;
const AIM_Y = 8;
const SHOT_SPEED = 150;
const SAFE_SECONDS = 1.8;
const FIRST_SPAWN = 1.4;
const SPAWN_AHEAD = 600;
const ENEMY_SPEED = 125;
const WEAVE = 11;
const MAX_STEP = 1 / 60;
const POINTS_PER_SECOND = 10;

export type EnemyKind = 'cruiser' | 'weaver' | 'gunner';

export const enemyKinds: Record<EnemyKind, { hits: number; points: number; pace: number }> = {
  cruiser: { hits: 3, points: 100, pace: 1 },
  weaver: { hits: 3, points: 150, pace: 0.85 },
  gunner: { hits: 5, points: 200, pace: 0.75 },
};

export interface Enemy {
  id: number;
  kind: EnemyKind;
  x: number;
  y: number;
  z: number;
  /** Sideways speed, which the drawing uses to bank the jet. */
  vx: number;
  /** The line that a weaver swings around. */
  lane: number;
  age: number;
  hits: number;
  /** Seconds since it was last hit. */
  sinceHit: number;
  nextShot: number;
}

export interface Bullet {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** Set once it has hit something. */
  spent?: boolean;
}

export interface Game {
  time: number;
  /** Which of the stages this is, from 0, and the seconds spent in it. */
  stage: number;
  stageTime: number;
  /** 0 when not in the cloud between two stages, and else how far through it. */
  crossing: number;
  won: boolean;
  points: number;
  hulls: number;
  over: boolean;
  player: { x: number; y: number; vx: number; vy: number; safeFor: number };
  enemies: Enemy[];
  tracers: Bullet[];
  shots: Bullet[];
  nextTracer: number;
  nextSpawn: number;
  nextId: number;
}

export interface Controls {
  /** -1 is left, 1 is right. */
  steerX: number;
  /** -1 is down, 1 is up. */
  steerY: number;
  /** The place a drag is asking for. It wins over steering. */
  dragTo?: { x: number; y: number } | null;
}

interface Place {
  x: number;
  y: number;
  z: number;
}

export type GameEvent =
  | ({ type: 'tracer' | 'shot' | 'spark' | 'over' } & Place)
  | ({ type: 'kill'; kind: EnemyKind; points: number } & Place)
  | ({ type: 'hurt'; hulls: number } & Place);

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

/** 1 at take-off, rising to 2.5. */
export const speedAt = (time: number) => Math.min(2.5, 1 + time / 60);

export const spawnGapAt = (time: number) => Math.max(0.5, 1.45 - time / 75);

export const scoreOf = (game: Game) => game.points + Math.floor(game.time * POINTS_PER_SECOND);

export function newGame(): Game {
  return {
    time: 0,
    stage: 0,
    stageTime: 0,
    crossing: 0,
    won: false,
    points: 0,
    hulls: HULLS,
    over: false,
    player: { x: 0, y: 24, vx: 0, vy: 0, safeFor: 0 },
    enemies: [],
    tracers: [],
    shots: [],
    nextTracer: 0.7,
    nextSpawn: FIRST_SPAWN,
    nextId: 1,
  };
}

export function pickKind(time: number, random: () => number): EnemyKind {
  const roll = random();
  if (time > 12 && roll < 0.3) return 'gunner';
  if (time > 5 && roll < 0.65) return 'weaver';
  return 'cruiser';
}

function spawn(game: Game, random: () => number) {
  const kind = pickKind(game.time, random);
  // Some head straight for the player, so staying still is never safe for long.
  const aimed = random() < 0.45;
  const x = aimed ? game.player.x : (random() * 2 - 1) * REACH;
  const y = aimed ? game.player.y : FLOOR + random() * (CEILING - FLOOR);
  const lane = kind === 'weaver' ? clamp(x, WEAVE - REACH, REACH - WEAVE) : x;
  game.enemies.push({
    id: game.nextId++,
    kind,
    x: lane,
    y,
    z: SPAWN_AHEAD,
    vx: 0,
    lane,
    age: 0,
    hits: enemyKinds[kind].hits,
    sinceHit: 9,
    nextShot: 1.2,
  });
}

function movePlayer({ player }: Game, { steerX, steerY, dragTo }: Controls, dt: number) {
  if (dragTo) {
    const x = (clamp(dragTo.x, -REACH, REACH) - player.x) * 12;
    const y = (clamp(dragTo.y, FLOOR, CEILING) - player.y) * 12;
    const limit = Math.min(1, DRAG_SPEED / Math.max(1, Math.hypot(x, y)));
    player.vx = x * limit;
    player.vy = y * limit;
  } else {
    // No faster along a diagonal.
    const share = steerX && steerY ? Math.SQRT1_2 : 1;
    const ease = Math.min(1, dt * 7);
    player.vx += (steerX * share * STEER_SPEED - player.vx) * ease;
    player.vy += (steerY * share * STEER_SPEED - player.vy) * ease;
  }
  const x = player.x + player.vx * dt;
  const y = player.y + player.vy * dt;
  player.x = clamp(x, -REACH, REACH);
  player.y = clamp(y, FLOOR, CEILING);
  if (x !== player.x) player.vx = 0;
  if (y !== player.y) player.vy = 0;
  player.safeFor = Math.max(0, player.safeFor - dt);
}

function fire(game: Game, events: GameEvent[]) {
  const { x, y } = game.player;
  let target: Enemy | undefined;
  for (const enemy of game.enemies) {
    const inLine = Math.abs(enemy.x - x) < AIM_X && Math.abs(enemy.y - y) < AIM_Y;
    if (inLine && enemy.z > 20 && enemy.z < TRACER_RANGE && enemy.z < (target?.z ?? Infinity)) {
      target = enemy;
    }
  }
  const tracer: Bullet = { x, y: y - 0.5, z: 9, vx: 0, vy: 0, vz: TRACER_SPEED };
  if (target) {
    const seconds = (target.z - tracer.z) / (TRACER_SPEED + enemySpeed(game, target));
    tracer.vx = (target.x + target.vx * seconds - tracer.x) / seconds;
    tracer.vy = (target.y - tracer.y) / seconds;
  }
  game.tracers.push(tracer);
  events.push({ type: 'tracer', x: tracer.x, y: tracer.y, z: tracer.z });
}

const enemySpeed = (game: Game, { kind }: Enemy) =>
  ENEMY_SPEED * speedAt(game.time) * enemyKinds[kind].pace;

function moveEnemy(game: Game, enemy: Enemy, dt: number, events: GameEvent[]) {
  enemy.z -= enemySpeed(game, enemy) * dt;
  enemy.age += dt;
  enemy.sinceHit += dt;
  if (enemy.kind === 'weaver') {
    enemy.x = enemy.lane + Math.sin(enemy.age * 2.1) * WEAVE;
    enemy.vx = Math.cos(enemy.age * 2.1) * 2.1 * WEAVE;
  }
  if (enemy.kind !== 'gunner') return;
  enemy.nextShot -= dt;
  if (enemy.nextShot <= 0 && enemy.z > 130) {
    enemy.nextShot = 1.5;
    const vz = -SHOT_SPEED * Math.sqrt(speedAt(game.time)) - enemySpeed(game, enemy) * 0.4;
    const shot: Bullet = { x: enemy.x, y: enemy.y, z: enemy.z - 8, vx: 0, vy: 0, vz };
    // Aimed at where the player is now, so moving on avoids it.
    shot.vx = ((game.player.x - shot.x) / shot.z) * -vz;
    shot.vy = ((game.player.y - shot.y) / shot.z) * -vz;
    game.shots.push(shot);
    events.push({ type: 'shot', x: shot.x, y: shot.y, z: shot.z });
  }
}

function hurt(game: Game, events: GameEvent[]) {
  const { player } = game;
  const place = { x: player.x, y: player.y, z: 0 };
  game.hulls--;
  player.safeFor = SAFE_SECONDS;
  events.push({ type: 'hurt', ...place, hulls: game.hulls });
  if (game.hulls > 0) return;
  game.over = true;
  events.push({ type: 'over', ...place });
}

function collide(game: Game, events: GameEvent[]) {
  const { player } = game;
  const near = (a: Place, b: Place, x: number, y: number, z: number) =>
    Math.abs(a.x - b.x) < x && Math.abs(a.y - b.y) < y && Math.abs(a.z - b.z) < z;

  for (const tracer of game.tracers) {
    const target = game.enemies.find((enemy) => enemy.hits > 0 && near(enemy, tracer, 6, 4.5, 9));
    if (!target) continue;
    tracer.spent = true;
    target.hits--;
    target.sinceHit = 0;
    if (target.hits > 0) {
      events.push({ type: 'spark', x: tracer.x, y: tracer.y, z: target.z });
      continue;
    }
    const { points } = enemyKinds[target.kind];
    game.points += points;
    events.push({ type: 'kill', x: target.x, y: target.y, z: target.z, kind: target.kind, points });
  }

  const here = { x: player.x, y: player.y, z: 0 };
  for (const enemy of game.enemies) {
    if (game.over || player.safeFor > 0 || enemy.hits <= 0) continue;
    if (!near(enemy, here, 7.5, 3.6, 8)) continue;
    // Ramming destroys the enemy, but earns nothing.
    enemy.hits = 0;
    events.push({ type: 'kill', x: enemy.x, y: enemy.y, z: enemy.z, kind: enemy.kind, points: 0 });
    hurt(game, events);
  }

  for (const shot of game.shots) {
    if (game.over || player.safeFor > 0 || !near(shot, here, 3.4, 2.4, 5)) continue;
    shot.spent = true;
    hurt(game, events);
  }
}

function tick(game: Game, controls: Controls, dt: number, random: () => number, events: GameEvent[]) {
  game.time += dt;
  movePlayer(game, controls, dt);

  game.nextTracer -= dt;
  if (game.nextTracer <= 0) {
    game.nextTracer += TRACER_GAP;
    fire(game, events);
  }

  game.nextSpawn -= dt;
  if (game.nextSpawn <= 0) {
    game.nextSpawn += spawnGapAt(game.time);
    spawn(game, random);
  }

  for (const enemy of game.enemies) moveEnemy(game, enemy, dt, events);
  for (const bullets of [game.tracers, game.shots]) {
    for (const bullet of bullets) {
      bullet.x += bullet.vx * dt;
      bullet.y += bullet.vy * dt;
      bullet.z += bullet.vz * dt;
    }
  }

  collide(game, events);

  game.enemies = game.enemies.filter(({ z, hits }) => hits > 0 && z > -30);
  game.tracers = game.tracers.filter(({ z, spent }) => !spent && z < TRACER_RANGE);
  game.shots = game.shots.filter(({ z, spent }) => !spent && z > -30);
}

/** Moves the game on by `seconds` and says what happened. `random` works like `Math.random`. */
export function advance(
  game: Game,
  controls: Controls,
  seconds: number,
  random: () => number,
): GameEvent[] {
  const events: GameEvent[] = [];
  // Small steps, so that nothing jumps over what it should hit on a slow screen.
  for (let left = seconds; left > 1e-9 && !game.over; left -= MAX_STEP) {
    tick(game, controls, Math.min(left, MAX_STEP), random, events);
  }
  return events;
}
