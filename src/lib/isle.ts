/**
 * The rules of Beacon Isle, apart from anything that is drawn. Metres and
 * seconds. x is east, y is up and z is south. A `yaw` of 0 faces north (-z) and
 * grows to the left, as `rotation.y` does in three.js, so ahead is
 * (-sin yaw, 0, -cos yaw).
 */

export interface Spot {
  x: number;
  z: number;
}

/** What the rules need to know about the island. `src/isle/land.ts` makes it. */
export interface Ground {
  /** Metres from the middle to where nobody can go any further. */
  reach: number;
  heightAt(x: number, z: number): number;
  /** How steep it is: metres up for each metre along. */
  slopeAt(x: number, z: number): number;
  /** Trunks, rocks and walls that nobody can walk through, as upright cylinders. `within` is to their edge. */
  solidsNear(x: number, z: number, within: number): Iterable<Spot & { radius: number }>;
  start: Spot & { yaw: number };
  beacons: readonly (Spot & { name: string })[];
  /** The great beacon, where the Warden sleeps. */
  summit: Spot;
  /** Where creatures live. Those with a `beacon` guard that one. */
  camps: readonly Camp[];
  /** Named places away from the beacons that are worth finding. */
  sights: readonly (Spot & { name: string; radius: number })[];
}

export interface Camp extends Spot {
  foes: readonly FoeKind[];
  beacon?: number;
}

/** The sea stands at height 0. */
export const SEA = 0;
export const BEACONS = 4;
/** How close to a beacon, and to the great one, the soldier must stand to light it. */
export const BEACON_RING = 6;
export const SUMMIT_RING = 9;
/** The steepest that anyone can climb: metres up for each metre along. */
export const STEEPEST = 1.1;

export type FoeKind = 'bramble' | 'lantern' | 'cairn' | 'warden';
export type FoeState = 'idle' | 'notice' | 'chase' | 'windup' | 'strike' | 'recover' | 'return' | 'felled';

/** What a creature is winding up for or doing, so that each can be told by its look. */
export type Attack = 'rush' | Danger['kind'];

export interface Foe extends Spot {
  id: number;
  kind: FoeKind;
  /** Where it stands on the ground. For a lantern, the middle of the lantern in the air. */
  y: number;
  yaw: number;
  /** Metres a second over the ground. */
  speed: number;
  health: number;
  most: number;
  state: FoeState;
  /** Seconds in this state, and how long it lasts where that is known (0 where it is not). */
  since: number;
  lasts: number;
  /** Seconds since it was last hit. */
  hurt: number;
  home: Spot;
  /** Which of the camps it lives in. */
  camp: number;
  /** The attack of this windup or strike, else the last one. */
  attack: Attack;
  /** How many attacks it has begun, and how many boulders of this one are thrown. */
  attacks: number;
  thrown: number;
  /** Where an idle one is strolling to, and seconds until it thinks of somewhere else. */
  stroll: Spot;
  rest: number;
}

/** What creatures throw and send out. */
export interface Danger extends Spot {
  id: number;
  /** An orb flies straight, a boulder in an arc to `to`, and a wave spreads over the ground. */
  kind: 'orb' | 'boulder' | 'wave';
  y: number;
  /** For a boulder, where it comes down. The ground is marked there. */
  to: Spot;
  /** Of what it hurts now. A wave's grows. */
  radius: number;
  /** 0 to 1 over its life. */
  progress: number;
  /** Where it set out, how high it ends, and the seconds that it lasts. */
  from: Spot & { y: number };
  endY: number;
  seconds: number;
}

export interface Pickup extends Spot {
  id: number;
  y: number;
  /** Seconds since it was dropped. */
  since: number;
}

export interface Soldier extends Spot {
  y: number;
  vx: number;
  vz: number;
  /** Where the legs go, and where the rifle points. */
  yaw: number;
  aim: number;
  /** The creature that the rifle is on, if any. */
  target: number | null;
  health: number;
  rounds: number;
  /** 0 when not reloading, else 0 to 1. */
  reloading: number;
  /** Seconds since the last shot, and since last hurt. */
  sinceShot: number;
  sinceHurt: number;
  /** In water above the knees. */
  wading: boolean;
}

export interface Beacon {
  lit: boolean;
  /** 0 to 1 while the soldier stands in its ring. */
  progress: number;
}

export interface Controls {
  /** Which way to go over the ground, no longer than 1. */
  x: number;
  z: number;
}

export type GameEvent =
  | { type: 'shot'; from: Spot & { y: number }; to: Spot & { y: number }; hit: number | null }
  | { type: 'felled'; foe: Foe; points: number }
  | { type: 'hurt'; health: number }
  | { type: 'reload' }
  | { type: 'reloaded' }
  /** An orb or a boulder ends here, or a wave starts here. */
  | { type: 'burst'; kind: Danger['kind']; x: number; y: number; z: number }
  | { type: 'pickup'; x: number; y: number; z: number }
  | { type: 'beacon'; index: number; points: number; boon: string }
  | { type: 'summit' }
  | { type: 'sight'; name: string; points: number }
  /** The Warden wakes. */
  | { type: 'warden' }
  | { type: 'won' }
  | { type: 'lost' };

export interface Game {
  /** Seconds played. */
  time: number;
  over: boolean;
  won: boolean;
  score: number;
  soldier: Soldier;
  foes: Foe[];
  dangers: Danger[];
  pickups: Pickup[];
  beacons: Beacon[];
  summit: Beacon;
  /** Set once all four beacons are lit. */
  summitOpen: boolean;
  /** Names of the sights that have been found. */
  seen: Set<string>;
  /** What the boons have made of the soldier and the rifle. */
  mostHealth: number;
  magazine: number;
  range: number;
  reloadSeconds: number;
  damage: number;
  /** The beacon that was lit last, where the soldier gets up again. */
  lastLit: number | null;
  /** Seconds that creatures still take no notice, after carrying on. */
  truce: number;
  /** Seconds to the next round, rounds fired of this burst, and seconds without a target. */
  nextShot: number;
  burst: number;
  lull: number;
  nextId: number;
}

interface Nature {
  health: number;
  points: number;
  /** Metres to its side, and up to where it is shot at from `y`. */
  radius: number;
  chest: number;
  pace: number;
  /** How near the soldier wakes it, and how far from home it goes. */
  notice: number;
  leash: number;
  /** How near it wants to be, and seconds of warning and of rest around an attack. */
  reach: number;
  windup: number;
  recover: number;
  /** The chance that it leaves a field dressing. */
  dressing: number;
}

export const foeKinds: Record<FoeKind, Nature> = {
  bramble: {
    health: 4, points: 100, radius: 0.6, chest: 0.6, pace: 5.4, notice: 13, leash: 28,
    reach: 6.5, windup: 0.6, recover: 1, dressing: 0.25,
  },
  lantern: {
    health: 5, points: 150, radius: 0.55, chest: 0, pace: 3, notice: 13, leash: 28,
    reach: 13, windup: 1.1, recover: 1.7, dressing: 0.35,
  },
  cairn: {
    health: 16, points: 300, radius: 1.2, chest: 1.7, pace: 2.2, notice: 13, leash: 28,
    reach: 16, windup: 1.2, recover: 1.9, dressing: 0.6,
  },
  warden: {
    health: 90, points: 2000, radius: 2.6, chest: 4, pace: 2.4, notice: 18, leash: 24,
    reach: 19, windup: 1.1, recover: 1.1, dressing: 1,
  },
};

const HEALTH = 6;
const MAGAZINE = 30;
const JOG = 6.2;
/** How quickly the soldier gets going, and stops: a beat to get up to speed, and less to pull up. */
const SET_OFF = 7.5;
const PULL_UP = 10;
/** Radians a second that the soldier turns, at most. */
const TURNS = 10;
/** How much of the jog is left while firing, except when running away. */
const FIRING_PACE = 0.75;
const BODY = 0.35;
const CHEST = 1.3;
const KNEES = 0.5;
const WAIST = 1.1;
const SAFE_SECONDS = 1.1;

const RANGE = 24;
/** The rifle leaves creatures that have not noticed the soldier alone until this near. */
const WALKED_UP = 14;
const RELOAD_SECONDS = 1.7;
const ROUND_GAP = 0.1;
const BURST_GAP = 0.32;
const BURST = 3;
const ON_TARGET = (6 * Math.PI) / 180;
const LULL_SECONDS = 1.5;

const BEACON_SECONDS = 3;
const SUMMIT_SECONDS = 8;
/** Seconds for a full ring to drain when nobody is in it. */
const DRAIN_SECONDS = 15;
const BEACON_POINTS = 1000;
const SUMMIT_POINTS = 3000;
const SIGHT_POINTS = 250;
const TRUCE_SECONDS = 4;

const NOTICE_SECONDS = 0.5;
const WAKE_MATES = 10;
/** Creatures further from the soldier than this do nothing that anyone could see. */
const OUT_OF_SIGHT = 70;
const STROLL = 2;
/** No more than this many attack at once, so that there is always a way out. */
const ATTACKERS = 2;
/** An attack goes to where the soldier was this long before it starts. */
const COMMIT = 0.3;
const RUSH_SPEED = 11;
const RUSH_SECONDS = 0.65;
const HOVER = 2.2;
const ORB_SPEED = 9;
const ORB_SECONDS = 3.2;
const ORB_RADIUS = 0.5;
const BOULDER_SECONDS = 1.5;
const BOULDER_RADIUS = 2.4;
const BOULDER_RISE = 6;
const BOULDER_LEAD = 0.3;
const VOLLEY = 3;
const VOLLEY_GAP = 0.5;
/** Slower than a jog, and done at `WAVE_REACH`. Nobody behind something solid is hurt. */
const WAVE_SPEED = 6;
const WAVE_REACH = 15;
const WAVE_EDGE = 0.5;
const WAVE_NEAR = 10;

const MAX_STEP = 1 / 30;

const boons: readonly { name: string; give(game: Game): void }[] = [
  { name: 'Quicker reload', give: (game) => void (game.reloadSeconds = 1) },
  { name: 'Longer range', give: (game) => void (game.range = 30) },
  { name: 'More health', give: (game) => void (game.mostHealth = HEALTH + 2) },
  { name: 'Harder hits', give: (game) => void (game.damage = 1.5) },
];

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
const mix = (a: number, b: number, share: number) => a + (b - a) * share;
const between = (a: Spot, b: Spot) => Math.hypot(a.x - b.x, a.z - b.z);
const yawTo = (x: number, z: number) => Math.atan2(-x, -z);
/** The short way round from one yaw to another. */
export const turnBetween = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

/** Turns towards a yaw, quickly at first and gently at the end. */
function turn(from: number, to: number, quickness: number, dt: number, most = Infinity) {
  const whole = turnBetween(from, to);
  const step = Math.max(Math.abs(whole) * (1 - Math.exp(-quickness * dt)), dt * 1.5);
  const yaw = from + Math.sign(whole) * Math.min(Math.abs(whole), step, most * dt);
  return Math.atan2(Math.sin(yaw), Math.cos(yaw));
}

// Getting about

interface Walker extends Spot {
  radius: number;
  /** How deep it wades, or Infinity for what floats, which no slope stops either. */
  deepest: number;
}

/** Which way is up, over about a metre, so that small bumps do not count. */
const uphill = (ground: Ground, x: number, z: number): Spot => ({
  x: ground.heightAt(x + 0.4, z) - ground.heightAt(x - 0.4, z),
  z: ground.heightAt(x, z + 0.4) - ground.heightAt(x, z - 0.4),
});

function canStep(ground: Ground, { x, z, deepest }: Walker, toX: number, toZ: number) {
  if (Math.hypot(toX, toZ) > ground.reach) return false;
  if (deepest === Infinity) return true;
  const rise = ground.heightAt(toX, toZ) - ground.heightAt(x, z);
  if (rise <= 0) return rise === 0 || SEA - ground.heightAt(toX, toZ) <= deepest;
  // Along a contour there is always a little up and down.
  return rise <= Math.hypot(toX - x, toZ - z) * 0.1 || ground.slopeAt(toX, toZ) <= STEEPEST;
}

/**
 * Takes out of a movement the part that goes into something, and gives what is
 * left some of the speed back, so that one finger is enough to get along it.
 * With `always` even walking straight at it leads round.
 */
function deflect(way: Spot, x: number, z: number, always: boolean) {
  const size = Math.hypot(x, z);
  const into = size && (way.x * x + way.z * z) / size;
  if (into <= 0) return;
  const whole = Math.hypot(way.x, way.z);
  const along = (way.z * x - way.x * z) / size;
  let left = Math.abs(along);
  if (always || left > whole * 0.12) left = Math.max(left, whole * 0.6);
  const side = along < 0 ? -left : left;
  way.x = (-z / size) * side;
  way.z = (x / size) * side;
}

/** Bends a wished-for velocity round what is just ahead. */
function steerRound(ground: Ground, walker: Walker, wish: Spot, solids: readonly (Spot & { radius: number })[]) {
  const speed = Math.hypot(wish.x, wish.z);
  if (speed < 0.01) return;
  for (const solid of solids) {
    if (between(solid, walker) > solid.radius + walker.radius + 0.12) continue;
    deflect(wish, solid.x - walker.x, solid.z - walker.z, solid.radius < 1.5);
  }
  if (walker.deepest === Infinity) return;
  const [x, z] = [walker.x + (wish.x / speed) * 0.35, walker.z + (wish.z / speed) * 0.35];
  const up = uphill(ground, x, z);
  if (ground.slopeAt(x, z) > STEEPEST) deflect(wish, up.x, up.z, false);
  if (SEA - ground.heightAt(x, z) > walker.deepest) deflect(wish, -up.x, -up.z, false);
}

/** Moves by a velocity, round solids, along cliffs and never out of bounds. */
function walk(ground: Ground, walker: Walker, by: Spot, dt: number, solids: readonly (Spot & { radius: number })[]) {
  let x = walker.x + by.x * dt;
  let z = walker.z + by.z * dt;
  const far = Math.hypot(x, z);
  if (far > ground.reach) {
    x *= (ground.reach / far) * (1 - 1e-9);
    z *= (ground.reach / far) * (1 - 1e-9);
  }
  // Twice, for corners between two.
  for (let turnOf = 0; turnOf < 2; turnOf++) {
    for (const solid of solids) {
      const room = solid.radius + walker.radius;
      const apart = Math.hypot(x - solid.x, z - solid.z);
      if (apart >= room || apart === 0) continue;
      x = solid.x + ((x - solid.x) / apart) * room;
      z = solid.z + ((z - solid.z) / apart) * room;
    }
  }
  if (!canStep(ground, walker, x, z)) {
    // What is left is the way along the slope, if that is open.
    const up = uphill(ground, x, z);
    const steepness = up.x ** 2 + up.z ** 2 || 1;
    const share = ((x - walker.x) * up.x + (z - walker.z) * up.z) / steepness;
    x -= up.x * share;
    z -= up.z * share;
    if (!canStep(ground, walker, x, z)) return;
  }
  walker.x = x;
  walker.z = z;
}

const solidsBy = (ground: Ground, { x, z }: Spot, radius: number) => [...ground.solidsNear(x, z, radius + 0.5)];

/** The nearest place to stand, clear of solids, cliffs, water and everyone given. */
function clearSpot(ground: Ground, by: Spot, radius: number, others: readonly (Spot & { radius: number })[] = []) {
  for (let i = 0; i < 90; i++) {
    const [angle, out] = [i * 2.4, Math.sqrt(i) * 0.7];
    const spot = { x: by.x + Math.cos(angle) * out, z: by.z + Math.sin(angle) * out };
    const free = (other: Spot & { radius: number }) => between(spot, other) > other.radius + radius + 0.1;
    if (Math.hypot(spot.x, spot.z) > ground.reach || ground.heightAt(spot.x, spot.z) < SEA + 0.2) continue;
    if (ground.slopeAt(spot.x, spot.z) > 0.8 || !others.every(free)) continue;
    if (solidsBy(ground, spot, radius).every(free)) return spot;
  }
  return { x: by.x, z: by.z };
}

/** Whether nothing solid, and no hill, is between two places. */
function inTheOpen(ground: Ground, from: Spot & { y: number }, to: Spot & { y: number }) {
  const [x, z] = [to.x - from.x, to.z - from.z];
  const far = Math.hypot(x, z);
  if (far < 0.01) return true;
  for (const solid of ground.solidsNear(from.x + x / 2, from.z + z / 2, far / 2)) {
    const along = clamp(((solid.x - from.x) * x + (solid.z - from.z) * z) / far ** 2, 0, 1);
    if (Math.hypot(from.x + x * along - solid.x, from.z + z * along - solid.z) < solid.radius) return false;
  }
  const steps = Math.ceil(far / 1.2);
  for (let i = 1; i < steps; i++) {
    const share = i / steps;
    if (ground.heightAt(from.x + x * share, from.z + z * share) > from.y + (to.y - from.y) * share) return false;
  }
  return true;
}

const chestOf = ({ x, y, z }: Soldier) => ({ x, y: y + CHEST, z });
const heartOf = ({ x, y, z, kind }: Foe) => ({ x, y: y + foeKinds[kind].chest, z });

// Beginning, and beginning again

const footing = (ground: Ground, kind: FoeKind, { x, z }: Spot) =>
  kind === 'lantern' ? Math.max(SEA, ground.heightAt(x, z)) + HOVER : ground.heightAt(x, z);

function settle(foe: Foe, ground: Ground) {
  Object.assign(foe, { ...foe.home, state: 'idle', since: 0, lasts: 0, speed: 0, health: foe.most, hurt: 99 });
  foe.y = footing(ground, foe.kind, foe);
  foe.stroll = { ...foe.home };
}

/** Everyone who lives on the island. The Warden is at the summit, whether or not a camp says so. */
function populate(ground: Ground): Foe[] {
  const { summit } = ground;
  const camps = [...ground.camps];
  if (!camps.some(({ foes }) => foes.includes('warden'))) {
    camps.push({ x: summit.x, z: summit.z + 7, foes: ['warden'] });
  }
  const foes: Foe[] = [];
  camps.forEach((camp, index) => {
    camp.foes.forEach((kind, i) => {
      const angle = (i / camp.foes.length) * Math.PI * 2 + index * 1.7;
      const out = camp.foes.length > 1 ? 2.6 + (i % 2) * 0.7 : 0;
      const by = { x: camp.x + Math.cos(angle) * out, z: camp.z + Math.sin(angle) * out };
      const { health, radius } = foeKinds[kind];
      const others = foes.map((foe) => ({ ...foe.home, radius: foeKinds[foe.kind].radius }));
      const home = clearSpot(ground, by, radius, others);
      const foe: Foe = {
        id: foes.length + 1,
        kind,
        ...home,
        y: 0,
        yaw: angle * 2.3,
        speed: 0,
        health,
        most: health,
        state: 'idle',
        since: 0,
        lasts: 0,
        hurt: 99,
        home,
        camp: index,
        attack: 'rush',
        attacks: 0,
        thrown: 0,
        stroll: home,
        rest: i,
      };
      settle(foe, ground);
      foes.push(foe);
    });
  });
  return foes;
}

function freshSoldier(ground: Ground, { x, z }: Spot, yaw: number, health: number, rounds: number): Soldier {
  return {
    x,
    y: ground.heightAt(x, z),
    z,
    vx: 0,
    vz: 0,
    yaw,
    aim: yaw,
    target: null,
    health,
    rounds,
    reloading: 0,
    sinceShot: 99,
    sinceHurt: 99,
    wading: false,
  };
}

export function newGame(ground: Ground): Game {
  const foes = populate(ground);
  return {
    time: 0,
    over: false,
    won: false,
    score: 0,
    soldier: freshSoldier(ground, ground.start, ground.start.yaw, HEALTH, MAGAZINE),
    foes,
    dangers: [],
    pickups: [],
    beacons: Array.from({ length: BEACONS }, () => ({ lit: false, progress: 0 })),
    summit: { lit: false, progress: 0 },
    summitOpen: false,
    seen: new Set(),
    mostHealth: HEALTH,
    magazine: MAGAZINE,
    range: RANGE,
    reloadSeconds: RELOAD_SECONDS,
    damage: 1,
    lastLit: null,
    truce: 0,
    nextShot: 0,
    burst: 0,
    lull: 0,
    nextId: foes.length + 1,
  };
}

/** Gets up again at the beacon that was lit last, with everything kept but a fifth of the score. */
export function carryOn(game: Game, ground: Ground): void {
  let place: Spot = ground.start;
  let { yaw } = ground.start;
  if (game.lastLit !== null) {
    const beacon = ground.beacons[game.lastLit];
    // On the way to the middle of the island, which is never the sea.
    const far = Math.hypot(beacon.x, beacon.z) || 1;
    const out = BEACON_RING - 1;
    place = clearSpot(ground, { x: beacon.x * (1 - out / far), z: beacon.z * (1 - out / far) }, BODY);
    yaw = yawTo(ground.summit.x - place.x, ground.summit.z - place.z);
  }
  game.soldier = freshSoldier(ground, place, yaw, game.mostHealth, game.magazine);
  game.score = Math.floor(game.score * 0.8);
  game.over = false;
  game.dangers = [];
  game.truce = TRUCE_SECONDS;
  game.nextShot = game.burst = game.lull = 0;
  for (const beacon of [...game.beacons, game.summit]) if (!beacon.lit) beacon.progress = 0;
  for (const foe of game.foes) if (foe.state !== 'felled') settle(foe, ground);
}

// The soldier

/**
 * Brings the velocity nearer to the wished-for one. Going on another way is an
 * arc that keeps the speed up, and only turning back goes through a stop.
 */
function gather(soldier: Soldier, wish: Spot, dt: number) {
  const [speed, wished] = [Math.hypot(soldier.vx, soldier.vz), Math.hypot(wish.x, wish.z)];
  const along = speed && wished ? (soldier.vx * wish.x + soldier.vz * wish.z) / (speed * wished) : 1;
  const ease = 1 - Math.exp(-dt * (wished < speed ? PULL_UP : mix(PULL_UP, SET_OFF, clamp(along, 0, 1))));
  const vx = soldier.vx + (wish.x - soldier.vx) * ease;
  const vz = soldier.vz + (wish.z - soldier.vz) * ease;
  const left = Math.hypot(vx, vz);
  // From a right angle on, less and less of the speed is kept.
  const kept = mix(left, speed + (wished - speed) * ease, clamp(1 + along * 2, 0, 1));
  const scale = left > 0.01 ? Math.max(1, kept / left) : 1;
  soldier.vx = vx * scale;
  soldier.vz = vz * scale;
}

function moveSoldier(game: Game, ground: Ground, controls: Controls, dt: number) {
  const { soldier } = game;
  const push = Math.hypot(controls.x, controls.z);
  const most = push > 1 ? 1 / push : 1;
  const wish = { x: controls.x * most * JOG, z: controls.z * most * JOG };

  if (push > 0.01) {
    const [aheadX, aheadZ] = [controls.x / push, controls.z / push];
    const up = uphill(ground, soldier.x, soldier.z);
    const climb = clamp((up.x * aheadX + up.z * aheadZ) / 0.8, 0, STEEPEST);
    let pace = 1 / (1 + climb * 0.5);
    const depth = SEA - soldier.y;
    if (depth > KNEES) pace *= 0.75 - 0.3 * Math.min(1, (depth - KNEES) / (WAIST - KNEES));
    // Looking back while running away costs nothing, or nobody could get away.
    const away = Math.cos(turnBetween(soldier.aim, yawTo(aheadX, aheadZ))) < -0.4;
    if (soldier.sinceShot < BURST_GAP + 0.1 && !away) pace *= FIRING_PACE;
    wish.x *= pace;
    wish.z *= pace;
  }

  const solids = solidsBy(ground, soldier, BODY);
  for (const { x, z, kind, state } of game.foes) {
    if (state === 'felled' || Math.abs(x - soldier.x) > 5 || Math.abs(z - soldier.z) > 5) continue;
    // A little less than the creature takes up, as it makes way too.
    solids.push({ x, z, radius: foeKinds[kind].radius * 0.85 });
  }
  const walker: Walker = { x: soldier.x, z: soldier.z, radius: BODY, deepest: WAIST };
  steerRound(ground, walker, wish, solids);
  gather(soldier, wish, dt);
  walk(ground, walker, { x: soldier.vx, z: soldier.vz }, dt, solids);

  // What it came to. Being pushed out of something is not running.
  const [vx, vz] = [(walker.x - soldier.x) / dt, (walker.z - soldier.z) / dt];
  const slow = Math.min(1, JOG / (Math.hypot(vx, vz) || 1));
  soldier.vx = vx * slow;
  soldier.vz = vz * slow;
  soldier.x = walker.x;
  soldier.z = walker.z;
  soldier.y = ground.heightAt(soldier.x, soldier.z);
  soldier.wading = SEA - soldier.y > KNEES;
  if (Math.hypot(soldier.vx, soldier.vz) > 0.4) {
    soldier.yaw = turn(soldier.yaw, yawTo(soldier.vx, soldier.vz), 11, dt, TURNS);
  }
}

/** The nearest creature that the rifle may be turned on. */
function findTarget(game: Game, ground: Ground): Foe | undefined {
  const { soldier } = game;
  const near: { foe: Foe; far: number }[] = [];
  for (const foe of game.foes) {
    if (foe.state === 'felled') continue;
    const calm = foe.state === 'idle' || foe.state === 'return';
    if (calm && game.truce > 0) continue;
    const far = between(foe, soldier);
    if (far > game.range || (calm && far > WALKED_UP)) continue;
    // Stays with the one it is on unless another is clearly nearer.
    near.push({ foe, far: foe.id === soldier.target ? far - 1 : far });
  }
  near.sort((a, b) => a.far - b.far);
  const eye = chestOf(soldier);
  return near.find(({ foe }) => inTheOpen(ground, eye, heartOf(foe)))?.foe;
}

function useRifle(game: Game, ground: Ground, dt: number, random: () => number, events: GameEvent[]) {
  const { soldier } = game;
  const target = findTarget(game, ground);
  soldier.target = target?.id ?? null;
  const goal = target ? yawTo(target.x - soldier.x, target.z - soldier.z) : soldier.yaw;
  soldier.aim = turn(soldier.aim, goal, 14, dt);
  game.lull = target ? 0 : game.lull + dt;
  game.nextShot = Math.max(-dt, game.nextShot - dt);

  if (soldier.reloading > 0) {
    soldier.reloading += dt / game.reloadSeconds;
    if (soldier.reloading < 1) return;
    soldier.reloading = 0;
    soldier.rounds = game.magazine;
    events.push({ type: 'reloaded' });
  }
  if (soldier.rounds <= 0 || (game.lull > LULL_SECONDS && soldier.rounds < game.magazine / 2)) {
    soldier.reloading = 0.001;
    game.burst = 0;
    events.push({ type: 'reload' });
    return;
  }
  if (!target) {
    game.burst = 0;
    return;
  }
  if (game.nextShot > 0 || Math.abs(turnBetween(soldier.aim, goal)) > ON_TARGET) return;
  shoot(game, target, random, events);
}

function shoot(game: Game, foe: Foe, random: () => number, events: GameEvent[]) {
  const { soldier } = game;
  soldier.rounds--;
  soldier.sinceShot = 0;
  game.burst++;
  // Carries over what was left of the step, so that slow screens fire as fast.
  game.nextShot += game.burst < BURST ? ROUND_GAP : BURST_GAP;
  if (game.burst >= BURST) game.burst = 0;

  const heart = heartOf(foe);
  const spread = foeKinds[foe.kind].radius * 0.5;
  const to = {
    x: heart.x + (random() - 0.5) * spread,
    y: heart.y + (random() - 0.5) * spread,
    z: heart.z + (random() - 0.5) * spread,
  };
  const from = {
    x: soldier.x - Math.sin(soldier.aim) * 0.8,
    y: soldier.y + CHEST,
    z: soldier.z - Math.cos(soldier.aim) * 0.8,
  };
  events.push({ type: 'shot', from, to, hit: foe.id });

  foe.health -= game.damage;
  foe.hurt = 0;
  if (foe.health <= 0) fell(game, foe, random, events);
  else if (foe.state === 'idle') wake(foe, events);
  else if (foe.state === 'return' && !isOutOfBounds(game, foe)) enter(foe, 'chase');
  for (const mate of game.foes) {
    if (mate.state !== 'idle' || mate.camp !== foe.camp || between(mate, foe) > WAKE_MATES) continue;
    wake(mate, events);
  }
}

function fell(game: Game, foe: Foe, random: () => number, events: GameEvent[]) {
  const { points, dressing } = foeKinds[foe.kind];
  foe.health = 0;
  foe.speed = 0;
  enter(foe, 'felled');
  game.score += points;
  events.push({ type: 'felled', foe, points });
  if (random() >= dressing) return;
  const y = foe.kind === 'lantern' ? foe.y - HOVER : foe.y;
  game.pickups.push({ id: game.nextId++, x: foe.x, y, z: foe.z, since: 0 });
}

function hurt(game: Game, events: GameEvent[]) {
  const { soldier } = game;
  if (soldier.sinceHurt < SAFE_SECONDS || game.over) return;
  soldier.health--;
  soldier.sinceHurt = 0;
  events.push({ type: 'hurt', health: soldier.health });
  if (soldier.health > 0) return;
  game.over = true;
  events.push({ type: 'lost' });
}

// The creatures

function enter(foe: Foe, state: FoeState, lasts = 0) {
  foe.state = state;
  foe.since = 0;
  foe.lasts = lasts;
}

function wake(foe: Foe, events: GameEvent[]) {
  enter(foe, 'notice', foe.kind === 'warden' ? NOTICE_SECONDS * 2 : NOTICE_SECONDS);
  if (foe.kind === 'warden') events.push({ type: 'warden' });
}

/** Whether it, or the soldier that it is after, has come too far from its home. */
function isOutOfBounds({ soldier }: Game, foe: Foe) {
  const { leash } = foeKinds[foe.kind];
  return between(foe, foe.home) > leash || between(soldier, foe.home) > leash + 4;
}

/** Walks or floats a way at a speed. Gives back whether it got anywhere. */
function go(foe: Foe, ground: Ground, x: number, z: number, speed: number, dt: number) {
  const { radius } = foeKinds[foe.kind];
  const size = Math.hypot(x, z) || 1;
  const wish = { x: (x / size) * speed, z: (z / size) * speed };
  const walker: Walker = { x: foe.x, z: foe.z, radius, deepest: foe.kind === 'lantern' ? Infinity : 0.6 };
  const solids = solidsBy(ground, foe, radius);
  if (foe.state !== 'strike') steerRound(ground, walker, wish, solids);
  walk(ground, walker, wish, dt, solids);
  foe.speed = between(walker, foe) / dt;
  foe.x = walker.x;
  foe.z = walker.z;
  return foe.speed > speed * 0.3;
}

function face(foe: Foe, x: number, z: number, dt: number) {
  const quickness = foe.kind === 'warden' ? 2.5 : foe.kind === 'cairn' ? 4 : 8;
  foe.yaw = turn(foe.yaw, yawTo(x, z), quickness, dt);
}

function idle(foe: Foe, game: Game, ground: Ground, dt: number, random: () => number, events: GameEvent[]) {
  const { notice, chest } = foeKinds[foe.kind];
  if (game.truce <= 0 && between(foe, game.soldier) < notice) {
    const eyes = { x: foe.x, y: foe.y + chest, z: foe.z };
    if (inTheOpen(ground, eyes, chestOf(game.soldier))) return wake(foe, events);
  }
  // Stones sleep where they are.
  if (foe.kind === 'cairn' || foe.kind === 'warden') return;
  foe.rest -= dt;
  if (foe.rest <= 0) {
    const [angle, out] = [random() * Math.PI * 2, STROLL * Math.sqrt(random())];
    foe.stroll = { x: foe.home.x + Math.cos(angle) * out, z: foe.home.z + Math.sin(angle) * out };
    foe.rest = 2.5 + random() * 5;
  }
  const [x, z] = [foe.stroll.x - foe.x, foe.stroll.z - foe.z];
  if (Math.hypot(x, z) < 0.15) return;
  face(foe, x, z, dt);
  if (!go(foe, ground, x, z, 0.9, dt)) foe.stroll = { x: foe.x, z: foe.z };
}

const isAttacking = ({ state }: Foe) => state === 'windup' || state === 'strike';

function chase(foe: Foe, game: Game, ground: Ground, attackers: number, dt: number) {
  if (isOutOfBounds(game, foe)) return enter(foe, 'return');
  const { soldier } = game;
  const { pace, reach, windup } = foeKinds[foe.kind];
  const [x, z] = [soldier.x - foe.x, soldier.z - foe.z];
  const far = Math.hypot(x, z);
  face(foe, x, z, dt);
  const sees = far < reach && inTheOpen(ground, heartOf(foe), chestOf(soldier));
  if (sees && attackers < ATTACKERS && foe.since > 0.25) {
    if (foe.kind === 'bramble') foe.attack = 'rush';
    else if (foe.kind === 'lantern') foe.attack = 'orb';
    else foe.attack = foe.kind === 'warden' && far < WAVE_NEAR && foe.attacks % 2 === 1 ? 'wave' : 'boulder';
    foe.attacks++;
    foe.thrown = 0;
    return enter(foe, 'windup', windup);
  }
  // Those that have to wait their turn go round, one to the left and one to the right.
  const side = foe.id % 2 ? 1 : -1;
  if (!sees) go(foe, ground, x, z, pace, dt);
  else if (foe.kind === 'lantern' && far < 6) go(foe, ground, -x, -z, pace, dt);
  else if (foe.kind !== 'warden') go(foe, ground, -z * side, x * side, pace * 0.4, dt);
}

function strike(foe: Foe, game: Game, ground: Ground, dt: number, events: GameEvent[]) {
  const { soldier } = game;
  const { recover } = foeKinds[foe.kind];
  if (foe.attack === 'rush') {
    const moved = go(foe, ground, -Math.sin(foe.yaw), -Math.cos(foe.yaw), RUSH_SPEED, dt);
    const caught = between(foe, soldier) < 1.05;
    if (caught) hurt(game, events);
    if (caught || !moved || foe.since >= foe.lasts) enter(foe, 'recover', recover);
    return;
  }
  if (foe.attack === 'boulder') {
    const volley = foe.kind === 'warden' ? VOLLEY : 1;
    if (foe.thrown < volley && foe.since >= foe.thrown * VOLLEY_GAP) {
      foe.thrown++;
      throwBoulder(foe, game, ground);
    }
    face(foe, soldier.x - foe.x, soldier.z - foe.z, dt);
  }
  if (foe.since >= foe.lasts) enter(foe, 'recover', recover);
}

function startStrike(foe: Foe, game: Game, ground: Ground, events: GameEvent[]) {
  if (foe.attack === 'orb') sendOrb(foe, game);
  if (foe.attack === 'wave') {
    const { x, z } = foe;
    const y = ground.heightAt(x, z);
    const [from, to] = [{ x, y, z }, { x, z }];
    launch(game, { kind: 'wave', x, y, z, to, radius: 0, from, endY: y, seconds: WAVE_REACH / WAVE_SPEED });
    events.push({ type: 'burst', kind: 'wave', x, y, z });
  }
  const volley = foe.kind === 'warden' && foe.attack === 'boulder' ? VOLLEY_GAP * (VOLLEY - 1) : 0;
  enter(foe, 'strike', foe.attack === 'rush' ? RUSH_SECONDS : 0.4 + volley);
}

function goHome(foe: Foe, game: Game, ground: Ground, dt: number) {
  foe.health = Math.min(foe.most, foe.health + foe.most * 0.25 * dt);
  const [x, z] = [foe.home.x - foe.x, foe.home.z - foe.z];
  // One that got stuck behind something gets home once nobody is looking.
  if (foe.since > 15 && between(foe, game.soldier) > OUT_OF_SIGHT) settle(foe, ground);
  if (Math.hypot(x, z) < 0.6) {
    foe.health = foe.most;
    foe.stroll = { x: foe.x, z: foe.z };
    return enter(foe, 'idle');
  }
  face(foe, x, z, dt);
  go(foe, ground, x, z, foeKinds[foe.kind].pace, dt);
}

function moveFoe(
  foe: Foe, game: Game, ground: Ground, attackers: number, dt: number, random: () => number, events: GameEvent[],
) {
  const { soldier } = game;
  foe.speed = 0;
  switch (foe.state) {
    case 'idle':
      idle(foe, game, ground, dt, random, events);
      break;
    case 'notice':
      face(foe, soldier.x - foe.x, soldier.z - foe.z, dt);
      if (foe.since >= foe.lasts) enter(foe, 'chase');
      break;
    case 'chase':
      chase(foe, game, ground, attackers, dt);
      break;
    case 'windup':
      if (foe.since < foe.lasts - COMMIT) face(foe, soldier.x - foe.x, soldier.z - foe.z, dt);
      if (foe.since >= foe.lasts) startStrike(foe, game, ground, events);
      break;
    case 'strike':
      strike(foe, game, ground, dt, events);
      break;
    case 'recover':
      if (foe.since >= foe.lasts) enter(foe, 'chase');
      break;
    case 'return':
      goHome(foe, game, ground, dt);
  }
  // Lanterns rise and sink gently over uneven ground.
  const y = footing(ground, foe.kind, foe);
  foe.y = foe.kind === 'lantern' ? foe.y + (y - foe.y) * Math.min(1, dt * 4) : y;
}

function keepApart(near: readonly Foe[], ground: Ground) {
  for (let i = 0; i < near.length; i++) {
    for (let j = i + 1; j < near.length; j++) {
      const [a, b] = [near[i], near[j]];
      const room = foeKinds[a.kind].radius + foeKinds[b.kind].radius + 0.1;
      const [x, z] = [b.x - a.x, b.z - a.z];
      const apart = Math.hypot(x, z);
      if (apart >= room) continue;
      const [nx, nz] = apart > 0 ? [x / apart, z / apart] : [1, 0];
      // The bigger one hardly gives way.
      const [bulkA, bulkB] = [foeKinds[a.kind].radius ** 2, foeKinds[b.kind].radius ** 2];
      const shareOfA = bulkB / (bulkA + bulkB);
      nudge(a, -nx * (room - apart) * shareOfA, -nz * (room - apart) * shareOfA, ground);
      nudge(b, nx * (room - apart) * (1 - shareOfA), nz * (room - apart) * (1 - shareOfA), ground);
    }
  }
}

function nudge(foe: Foe, x: number, z: number, ground: Ground) {
  const { radius } = foeKinds[foe.kind];
  const walker: Walker = { x: foe.x, z: foe.z, radius, deepest: foe.kind === 'lantern' ? Infinity : 0.6 };
  walk(ground, walker, { x, z }, 1, solidsBy(ground, foe, radius));
  foe.x = walker.x;
  foe.z = walker.z;
}

function moveFoes(game: Game, ground: Ground, dt: number, random: () => number, events: GameEvent[]) {
  const { soldier } = game;
  const near: Foe[] = [];
  let attackers = 0;
  for (const foe of game.foes) {
    foe.since += dt;
    foe.hurt += dt;
    if (foe.state === 'felled') continue;
    if (isAttacking(foe)) attackers++;
    const far = Math.max(Math.abs(foe.x - soldier.x), Math.abs(foe.z - soldier.z));
    if (foe.state !== 'idle' || far < OUT_OF_SIGHT) near.push(foe);
  }
  for (const foe of near) {
    const before = isAttacking(foe);
    moveFoe(foe, game, ground, attackers, dt, random, events);
    if (!before && isAttacking(foe)) attackers++;
    if (game.over) return;
  }
  keepApart(near, ground);
}

// What they throw

const launch = (game: Game, danger: Omit<Danger, 'id' | 'progress'>) =>
  void game.dangers.push({ id: game.nextId++, progress: 0, ...danger });

/** Straight on from where the lantern looks, down to the height of the soldier's chest. */
function sendOrb(foe: Foe, game: Game) {
  const { soldier } = game;
  const from = { x: foe.x, y: foe.y, z: foe.z };
  const long = ORB_SPEED * ORB_SECONDS;
  const to = { x: foe.x - Math.sin(foe.yaw) * long, z: foe.z - Math.cos(foe.yaw) * long };
  const drop = (soldier.y + CHEST - foe.y) / Math.max(3, between(foe, soldier));
  const endY = foe.y + drop * long;
  launch(game, { kind: 'orb', ...from, to, radius: ORB_RADIUS, from, endY, seconds: ORB_SECONDS });
}

function throwBoulder(foe: Foe, game: Game, ground: Ground) {
  const { soldier } = game;
  const { chest } = foeKinds[foe.kind];
  const from = { x: foe.x, y: foe.y + chest * 1.7, z: foe.z };
  const to = { x: soldier.x + soldier.vx * BOULDER_LEAD, z: soldier.z + soldier.vz * BOULDER_LEAD };
  const endY = Math.max(SEA, ground.heightAt(to.x, to.z));
  launch(game, { kind: 'boulder', ...from, to, radius: BOULDER_RADIUS, from, endY, seconds: BOULDER_SECONDS });
}

/** Moves one on. Gives back whether it is still there. */
function moveDanger(danger: Danger, game: Game, ground: Ground, dt: number, events: GameEvent[]) {
  const { soldier } = game;
  const { from, to, kind } = danger;
  const before = danger.radius;
  danger.progress = Math.min(1, danger.progress + dt / danger.seconds);
  const { progress } = danger;

  if (kind === 'wave') {
    danger.radius = progress * WAVE_REACH;
    const far = between(danger, soldier);
    const reached = far > before - WAVE_EDGE && far < danger.radius + WAVE_EDGE;
    if (reached && inTheOpen(ground, { ...from, y: from.y + CHEST }, chestOf(soldier))) hurt(game, events);
    return progress < 1;
  }

  danger.x = from.x + (to.x - from.x) * progress;
  danger.z = from.z + (to.z - from.z) * progress;
  danger.y = from.y + (danger.endY - from.y) * progress;
  const { x, z } = danger;
  let done = progress >= 1;
  if (kind === 'boulder') {
    danger.y += BOULDER_RISE * 4 * progress * (1 - progress);
    if (done && between(danger, soldier) < BOULDER_RADIUS) hurt(game, events);
  } else {
    const inReach = danger.y > soldier.y - 0.4 && danger.y < soldier.y + 2.3;
    if (inReach && between(danger, soldier) < ORB_RADIUS + BODY) {
      hurt(game, events);
      done = true;
    }
    done ||= danger.y < Math.max(SEA, ground.heightAt(x, z));
    done ||= [...ground.solidsNear(x, z, 0)].length > 0;
  }
  if (done) events.push({ type: 'burst', kind, x, y: danger.y, z });
  return !done;
}

// Beacons, sights and pickups

/** Fills or drains one ring. Gives back whether that lit it. */
function tend(beacon: Beacon, soldier: Soldier, spot: Spot, ring: number, seconds: number, dt: number) {
  if (beacon.lit) return false;
  if (between(soldier, spot) > ring) beacon.progress = Math.max(0, beacon.progress - dt / DRAIN_SECONDS);
  else if (soldier.sinceHurt >= 1) beacon.progress = Math.min(1, beacon.progress + dt / seconds);
  beacon.lit = beacon.progress > 1 - 1e-9;
  if (beacon.lit) beacon.progress = 1;
  return beacon.lit;
}

/** Which beacon the soldier is lighting: its number, the summit's great one, or none. */
export function beingLit({ soldier, beacons, summit, summitOpen }: Game, ground: Ground): number | 'summit' | null {
  const underWay = ({ lit, progress }: Beacon, spot: Spot, ring: number) =>
    !lit && progress > 0 && between(soldier, spot) <= ring;
  const index = beacons.findIndex((beacon, i) => underWay(beacon, ground.beacons[i], BEACON_RING));
  if (index >= 0) return index;
  return summitOpen && underWay(summit, ground.summit, SUMMIT_RING) ? 'summit' : null;
}

function explore(game: Game, ground: Ground, dt: number, events: GameEvent[]) {
  const { soldier, beacons, summit } = game;
  beacons.forEach((beacon, index) => {
    if (!tend(beacon, soldier, ground.beacons[index], BEACON_RING, BEACON_SECONDS, dt)) return;
    const alight = beacons.filter(({ lit }) => lit).length;
    const boon = boons[alight - 1];
    boon.give(game);
    soldier.health = game.mostHealth;
    game.lastLit = index;
    game.score += BEACON_POINTS;
    events.push({ type: 'beacon', index, points: BEACON_POINTS, boon: boon.name });
    if (alight < BEACONS) return;
    game.summitOpen = true;
    events.push({ type: 'summit' });
  });

  for (const sight of ground.sights) {
    if (game.seen.has(sight.name) || between(soldier, sight) > sight.radius) continue;
    game.seen.add(sight.name);
    game.score += SIGHT_POINTS;
    events.push({ type: 'sight', name: sight.name, points: SIGHT_POINTS });
  }

  for (const pickup of game.pickups) pickup.since += dt;
  game.pickups = game.pickups.filter((pickup) => {
    if (soldier.health >= game.mostHealth || between(pickup, soldier) > 1.5) return true;
    soldier.health++;
    events.push({ type: 'pickup', x: pickup.x, y: pickup.y, z: pickup.z });
    return false;
  });

  if (!game.summitOpen || !tend(summit, soldier, ground.summit, SUMMIT_RING, SUMMIT_SECONDS, dt)) return;
  game.score += SUMMIT_POINTS;
  game.won = true;
  game.over = true;
  events.push({ type: 'won' });
}

function tick(game: Game, ground: Ground, controls: Controls, dt: number, random: () => number, events: GameEvent[]) {
  const { soldier } = game;
  game.time += dt;
  game.truce = Math.max(0, game.truce - dt);
  soldier.sinceShot += dt;
  soldier.sinceHurt += dt;
  moveSoldier(game, ground, controls, dt);
  useRifle(game, ground, dt, random, events);
  moveFoes(game, ground, dt, random, events);
  game.dangers = game.dangers.filter((danger) => moveDanger(danger, game, ground, dt, events));
  if (!game.over) explore(game, ground, dt, events);
}

/** Plays on by `dt` seconds. Once the game is over nothing moves until `carryOn`. */
export function advance(
  game: Game,
  ground: Ground,
  controls: Controls,
  dt: number,
  random: () => number,
): GameEvent[] {
  const events: GameEvent[] = [];
  // Small steps, so that nothing jumps over what it should hit on a slow screen.
  const steps = Math.ceil(dt / MAX_STEP - 1e-6);
  for (let i = 0; i < steps && !game.over; i++) tick(game, ground, controls, dt / steps, random, events);
  return events;
}
