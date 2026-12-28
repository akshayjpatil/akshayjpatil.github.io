/**
 * Rules of the fighter jet game: movement, spawning, collisions and scoring.
 * Nothing here draws or touches the page. The world is 100 units tall and as
 * wide as the stage allows, with y pointing up.
 */

export const HEIGHT = 100;
export const HULLS = 3;
export const FLOOR = 15;
export const CEILING = 75;

const STEER_SPEED = 92;
const DRAG_SPEED = 230;
const TRACER_SPEED = 330;
/** Limited so that a wide screen gives no extra time to shoot. */
const TRACER_RANGE = 190;
const TRACER_GAP = 0.15;
const SAFE_SECONDS = 1.8;
const FIRST_SPAWN = 1.4;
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
  /** Vertical speed, which the drawing uses to bank the jet. */
  vy: number;
  /** The height that a weaver swings around. */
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
  travelled: number;
}

export interface Game {
  width: number;
  time: number;
  points: number;
  hulls: number;
  over: boolean;
  player: { x: number; y: number; vy: number; safeFor: number };
  enemies: Enemy[];
  tracers: Bullet[];
  shots: Bullet[];
  nextTracer: number;
  nextSpawn: number;
  nextId: number;
}

export interface Controls {
  /** -1 is down, 1 is up. */
  steer: number;
  /** The height a drag is asking for. It wins over `steer`. */
  dragTo?: number | null;
}

export type GameEvent =
  | { type: 'tracer' | 'shot' | 'spark' | 'over'; x: number; y: number }
  | { type: 'kill'; x: number; y: number; kind: EnemyKind; points: number }
  | { type: 'hurt'; x: number; y: number; hulls: number };

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

/** Where the player sits across a stage of this width. */
export const playerX = (width: number) => clamp(width * 0.16, 25, 64);

/** 1 at take-off, rising to 2.5. */
export const speedAt = (time: number) => Math.min(2.5, 1 + time / 60);

export const spawnGapAt = (time: number) => Math.max(0.5, 1.45 - time / 75);

export const scoreOf = (game: Game) => game.points + Math.floor(game.time * POINTS_PER_SECOND);

export function newGame(width: number): Game {
  return {
    width,
    time: 0,
    points: 0,
    hulls: HULLS,
    over: false,
    player: { x: playerX(width), y: 48, vy: 0, safeFor: 0 },
    enemies: [],
    tracers: [],
    shots: [],
    nextTracer: 0.7,
    nextSpawn: FIRST_SPAWN,
    nextId: 1,
  };
}

export function resize(game: Game, width: number) {
  game.width = width;
  game.player.x = playerX(width);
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
  const y = aimed ? game.player.y : FLOOR + random() * (CEILING - FLOOR);
  const lane = kind === 'weaver' ? clamp(y, FLOOR + 14, CEILING - 14) : y;
  game.enemies.push({
    id: game.nextId++,
    kind,
    x: game.width + 18,
    y: lane,
    vy: 0,
    lane,
    age: 0,
    hits: enemyKinds[kind].hits,
    sinceHit: 9,
    nextShot: 0.9,
  });
}

function movePlayer({ player }: Game, { steer, dragTo }: Controls, dt: number) {
  if (dragTo != null) {
    const wanted = (clamp(dragTo, FLOOR, CEILING) - player.y) * 14;
    player.vy = clamp(wanted, -DRAG_SPEED, DRAG_SPEED);
  } else {
    player.vy += (steer * STEER_SPEED - player.vy) * Math.min(1, dt * 11);
  }
  const y = player.y + player.vy * dt;
  player.y = clamp(y, FLOOR, CEILING);
  if (y !== player.y) player.vy = 0;
  player.safeFor = Math.max(0, player.safeFor - dt);
}

function moveEnemy(game: Game, enemy: Enemy, dt: number, events: GameEvent[]) {
  const speed = 52 * speedAt(game.time) * enemyKinds[enemy.kind].pace;
  enemy.x -= speed * dt;
  enemy.age += dt;
  enemy.sinceHit += dt;
  if (enemy.kind === 'weaver') {
    enemy.y = enemy.lane + Math.sin(enemy.age * 2.6) * 14;
    enemy.vy = Math.cos(enemy.age * 2.6) * 2.6 * 14;
  }
  if (enemy.kind !== 'gunner') return;
  enemy.nextShot -= dt;
  const inRange = enemy.x < game.width - 6 && enemy.x > game.player.x + 45;
  if (enemy.nextShot <= 0 && inRange) {
    enemy.nextShot = 1.5;
    const shot = { x: enemy.x - 14, y: enemy.y, travelled: 0 };
    game.shots.push(shot);
    events.push({ type: 'shot', x: shot.x, y: shot.y });
  }
}

function hurt(game: Game, events: GameEvent[]) {
  const { player } = game;
  game.hulls--;
  player.safeFor = SAFE_SECONDS;
  events.push({ type: 'hurt', x: player.x, y: player.y, hulls: game.hulls });
  if (game.hulls > 0) return;
  game.over = true;
  events.push({ type: 'over', x: player.x, y: player.y });
}

function kill(game: Game, enemy: Enemy, events: GameEvent[]) {
  const { points } = enemyKinds[enemy.kind];
  enemy.hits = 0;
  game.points += points;
  events.push({ type: 'kill', x: enemy.x, y: enemy.y, kind: enemy.kind, points });
}

function collide(game: Game, events: GameEvent[]) {
  const { player } = game;
  for (const tracer of game.tracers) {
    const target = game.enemies.find(
      ({ x, y, hits }) => hits > 0 && Math.abs(x - tracer.x) < 11 && Math.abs(y - tracer.y) < 5.5,
    );
    if (!target) continue;
    tracer.travelled = Infinity;
    target.hits--;
    target.sinceHit = 0;
    if (target.hits > 0) events.push({ type: 'spark', x: tracer.x, y: tracer.y });
    else kill(game, target, events);
  }

  for (const enemy of game.enemies) {
    if (game.over || player.safeFor > 0 || enemy.hits <= 0) continue;
    if (Math.abs(enemy.x - player.x) < 19 && Math.abs(enemy.y - player.y) < 6) {
      // Ramming destroys the enemy, but earns nothing.
      enemy.hits = 0;
      events.push({ type: 'kill', x: enemy.x, y: enemy.y, kind: enemy.kind, points: 0 });
      hurt(game, events);
    }
  }

  for (const shot of game.shots) {
    if (game.over || player.safeFor > 0) continue;
    if (Math.abs(shot.x - player.x) < 12 && Math.abs(shot.y - player.y) < 4) {
      shot.travelled = Infinity;
      hurt(game, events);
    }
  }
}

function tick(game: Game, controls: Controls, dt: number, random: () => number, events: GameEvent[]) {
  game.time += dt;
  movePlayer(game, controls, dt);

  game.nextTracer -= dt;
  if (game.nextTracer <= 0) {
    game.nextTracer += TRACER_GAP;
    const tracer = { x: game.player.x + 15, y: game.player.y - 0.5, travelled: 0 };
    game.tracers.push(tracer);
    events.push({ type: 'tracer', x: tracer.x, y: tracer.y });
  }

  game.nextSpawn -= dt;
  if (game.nextSpawn <= 0) {
    game.nextSpawn += spawnGapAt(game.time);
    spawn(game, random);
  }

  for (const enemy of game.enemies) moveEnemy(game, enemy, dt, events);
  for (const tracer of game.tracers) {
    tracer.x += TRACER_SPEED * dt;
    tracer.travelled += TRACER_SPEED * dt;
  }
  const shotSpeed = 95 * Math.sqrt(speedAt(game.time));
  for (const shot of game.shots) shot.x -= shotSpeed * dt;

  collide(game, events);

  game.enemies = game.enemies.filter(({ x, hits }) => hits > 0 && x > -20);
  game.tracers = game.tracers.filter(
    ({ x, travelled }) => travelled < TRACER_RANGE && x < game.width + 10,
  );
  game.shots = game.shots.filter(({ x, travelled }) => travelled < Infinity && x > -10);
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
