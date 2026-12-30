/**
 * The island: its shape, what covers it and what stands on it. It is composed by
 * hand like a map, and noise only roughens it. Needs neither a page nor three.js,
 * so that a worker can build it.
 */
import { clamp, mix, noise, randomFrom, smooth } from '../jet/noise';
import type { Camp, FoeKind, Ground, Spot } from '../lib/isle';

export interface Prop {
  kind: PropKind;
  x: number;
  y: number;
  z: number;
  yaw: number;
  scale: number;
  /** 0 to 1, by chance, to vary the colour. */
  tone: number;
}

export type PropKind =
  | 'oak' | 'pine' | 'birch' | 'bush' | 'boulder' | 'slab' | 'pebbles'
  | 'column' | 'stump' | 'arch' | 'wall' | 'log';

export interface LandNumbers {
  /** The square grid around 0,0: how wide it is in metres and in cells. */
  size: number;
  cells: number;
  /** Row by row, z then x. */
  heights: Float32Array<ArrayBuffer>;
  /** For each point the amounts of grass, rock, sand, and bare earth, 0 to 255. */
  cover: Uint8Array<ArrayBuffer>;
  /** The stream from its spring to the lagoon, a step at a time: x, bed height, z, half its width. */
  brook: Float32Array<ArrayBuffer>;
  props: Prop[];
  start: Spot & { yaw: number };
  beacons: (Spot & { name: string })[];
  summit: Spot;
  camps: Camp[];
  sights: (Spot & { name: string; radius: number })[];
}

export type Land = LandNumbers & Ground;

const SIZE = 460;
const CELLS = 300;
const WIDE = CELLS + 1;
const STEP = SIZE / CELLS;
const REACH = 215;
/** Around a beacon the ground is level this far out, and joins the land around it by `CLEARING_EDGE`. */
const CLEARING = 9.5;
const CLEARING_EDGE = 18;
/** The steepest that a path may be. */
const PATH_SLOPE = 0.55;
/** A beacon's tower. */
const TOWER = 1.6;

const START = { x: 6, z: 128, yaw: 1.1 };
const SUMMIT = { x: 0, z: -62 };
const BEACONS = [
  { x: -38, z: 38, name: 'Oldmarket Beacon' },
  { x: 112, z: 92, name: 'Saltglass Beacon' },
  { x: -120, z: -36, name: 'Thornhollow Beacon' },
  { x: 112, z: -62, name: 'Larkfell Beacon' },
];
const SIGHTS = [
  { x: 14, z: 13, name: 'Silverstair Pool', radius: 11 },
  { x: -150, z: 62, name: 'The Unlocked Door', radius: 9 },
  { x: -62, z: -142, name: "Gannet's Lookout", radius: 9 },
  { x: 134, z: 116, name: 'The Three Oarsmen', radius: 10 },
  { x: -64, z: 112, name: 'The Listening Oak', radius: 9 },
  { x: 62, z: -140, name: 'The Quiet Council', radius: 9 },
];

const camp = (x: number, z: number, foes: string, beacon?: number): Camp => ({
  x,
  z,
  foes: foes.split(' ') as FoeKind[],
  ...(beacon === undefined ? {} : { beacon }),
});
/**
 * The first camp at each beacon is near enough to notice whoever lights it.
 * The easy ones are near the start. Those without a beacon are off the paths, to be left alone or not.
 */
const CAMPS = [
  camp(-48, 45, 'bramble bramble', 0),
  camp(122, 98, 'bramble bramble bramble', 1),
  camp(98, 107, 'lantern lantern', 1),
  camp(-131, -32, 'bramble bramble lantern', 2),
  camp(-112, -56, 'cairn bramble', 2),
  camp(122, -68, 'lantern cairn lantern', 3),
  camp(100, -80, 'bramble bramble bramble', 3),
  camp(-88, 78, 'bramble bramble'),
  camp(50, 66, 'bramble bramble'),
  camp(-152, 18, 'lantern bramble lantern'),
  camp(-140, -84, 'cairn lantern'),
  camp(-26, -160, 'cairn bramble bramble'),
  camp(146, -14, 'lantern lantern lantern'),
  camp(94, -123, 'cairn cairn'),
  camp(-5, -68, 'warden'),
];

type Point = readonly [number, number];
/** Where paths meet. */
const DALE: Point = [-4, 88];
const FORK: Point = [36, 12];
const SHOULDER: Point = [33, -33];
const FORD: Point = [92, 42];
const spot = ({ x, z }: Spot): Point => [x, z];
const [RUINS, BEACH, HOLLOW, PLATEAU] = BEACONS.map(spot);
const PATHS: Point[][] = [
  [spot(START), [2, 108], DALE],
  [DALE, [-14, 66], RUINS],
  [RUINS, [-12, 33], [12, 25], FORK, [49, -9], SHOULDER, [18, -50], spot(SUMMIT)],
  [DALE, [32, 98], [74, 104], BEACH],
  [BEACH, [100, 66], FORD, [70, 18], FORK],
  [FORD, [84, 8], [82, -24], PLATEAU],
  [RUINS, [-72, 24], [-98, -6], HOLLOW],
  [HOLLOW, [-108, -84], [-84, -122], spot(SIGHTS[2]), [-24, -138], [30, -122], [54, -86], [54, -52], SHOULDER],
  [PLATEAU, [92, -98], spot(SIGHTS[5]), [30, -122]],
];

/** The brook falls from a ledge below the summit in two steps, fills the pool and runs to the lagoon. */
const BROOK: Point[] = [
  [2, -35], [6, -24], [9, -8], [13, 4], [14, 13], [24, 22], [38, 34], [58, 40], [76, 52], [104, 60], [126, 66],
];
const POOL = { x: 14, z: 13, radius: 6.5 };
/** Still water behind the beach. */
export const LAGOON = { x: 134, z: 68 };
const STACKS = [
  { x: 168, z: 118, radius: 5.5, height: 21 },
  { x: 180, z: 97, radius: 4.2, height: 15 },
  { x: 156, z: 133, radius: 3.8, height: 11 },
];

/** Noise that never seems to come round again on an island this small. */
const rough = (x: number, z: number, metres: number, seed = 0) =>
  noise(x / metres + 40 + seed * 7.3, z / metres + 40 + seed * 3.1, 256, 256);

/** The face of a cliff from its foot at 0 to its top at 1: sheer, a ledge, and sheer again. */
const stepped = (t: number) => 0.52 * smooth(0, 0.36, t) + 0.05 * clamp(t, 0, 1) + 0.43 * smooth(0.6, 0.94, t);

/** How far in an ellipse a point is, in metres from its edge. Its edge wanders by `wander`. */
function inside(x: number, z: number, cx: number, cz: number, rx: number, rz: number, wander: number, seed: number) {
  const even = (1 - Math.hypot((x - cx) / rx, (z - cz) / rz)) * Math.min(rx, rz);
  // Noise is slow, and changes nothing far outside.
  if (even < wander * -1.4) return even;
  return even + rough(x, z, 30, seed) * wander + rough(x, z, 9, seed + 1) * Math.min(wander * 0.25, 2);
}

/** How sandy the shore is, as opposed to a cliff, by which way it faces: sand from the east round to the south-west. */
function sandy(x: number, z: number) {
  const angle = (Math.atan2(z, x) * 180) / Math.PI;
  return smooth(2, 16, angle) * smooth(150, 132, angle);
}

/** Metres from the shore, more than 0 on land. */
function ashore(x: number, z: number) {
  const angle = Math.atan2(z, x);
  const away = Math.hypot(x, z);
  // Coves and headlands, by degrees round from the east by the south.
  let cut = 0;
  for (const [at, wide, deep] of [
    [-128, 11, 24], [-62, 8, 13], [-18, 9, -9], [34, 9, 7], [72, 10, 17], [104, 13, -9], [131, 9, 17],
  ]) {
    cut += deep * Math.exp(-((((angle * 180) / Math.PI - at) / wide) ** 2));
  }
  const edge =
    187 - cut + 9 * Math.sin(angle * 3 + 0.6) + 6 * Math.sin(angle * 5 + 2.1) +
    rough(x, z, 60, 3) * 10 + rough(x, z, 22, 4) * 5 * (1 - sandy(x, z) * 0.7);
  return edge - away;
}

/** The land as it would be without paths and clearings. */
function wild(x: number, z: number) {
  const inland = ashore(x, z);
  const sand = sandy(x, z);
  if (inland < -46) return -15;
  const rolling = inland > 0 ? rough(x, z, 70, 5) * 4.5 + rough(x, z, 28, 6) * 1.6 : 0;
  // A shelf of shallows, then the bed drops away.
  let height =
    inland < 0
      ? mix(-0.4, 0, sand) + inland * 0.11 - 9 * smooth(-14, -44, inland)
      : mix(
          7 * stepped(inland / 6.5) + 3 * smooth(4, 40, inland),
          2.4 * smooth(0, 20, inland) + 0.03 * Math.min(inland, 20),
          sand,
        );
  const meadow = 11 + rolling;
  height = mix(height, meadow, smooth(mix(8, 22, sand), mix(40, 62, sand), inland));

  // The ridge that the start looks out from, and the dale below it.
  height += 5.5 * Math.exp(-(((x - 6) / 60) ** 2) - ((z - 130) / 15) ** 2);
  height -= 3 * Math.exp(-(((x + 2) / 50) ** 2) - ((z - 88) / 18) ** 2);
  // The hollow with its rim.
  let hollow = Math.hypot((x + 120) / 1.05, z + 36);
  if (hollow < 90 && inland > 0) {
    hollow += rough(x, z, 30, 8) * 6;
    height += (7.5 * smooth(16, 40, hollow) * smooth(82, 50, hollow) - 3.5 * smooth(38, 12, hollow)) * smooth(2, 16, inland);
  }
  // The lookout stands higher than the cliffs about it.
  height += 9 * Math.exp(-(((x + 62) / 26) ** 2) - ((z + 146) / 22) ** 2) * smooth(4, 14, inland);

  // The birch plateau.
  height = mix(height, 27 + rough(x, z, 32, 9) * 1.5, stepped(inside(x, z, 114, -56, 45, 40, 6, 10) / 10));
  // The town stood on a terrace against the foot of the mountain.
  height = mix(height, 18.5, stepped(inside(x, z, -34, 30, 42, 29, 3, 12) / 7));

  // The mountain, in three steps. Each has a sloping meadow on top.
  const steps: [cx: number, cz: number, rx: number, rz: number, top: number, face: number, wander: number][] = [
    [-12, -66, 72, 58, 29, 8, 15],
    [4, -60, 43, 41, 45, 9, 9],
    [0, -62, 26, 26, 60, 8, 2.5],
  ];
  steps.forEach(([cx, cz, rx, rz, top, face, wander], i) => {
    const into = inside(x, z, cx, cz, rx, rz, wander, 14 + i * 2);
    height = mix(height, top + (i < 2 ? clamp(into - face, 0, 16) * 0.16 : 0), stepped(into / face));
  });
  // The grassy shoulder that leads up it from the south-east.
  const along = clamp(((x - 12) * 38 + (z + 58) * 46) / (38 * 38 + 46 * 46), 0, 1);
  const off = Math.hypot(x - 12 - 38 * along, z + 58 - 46 * along);
  if (off < 25) height = Math.max(height, mix(height, mix(56, 29, along), smooth(21, 7, off + rough(x, z, 16, 21) * 3)));

  // Gone wild at the shore: the lagoon and its mouth, and the stacks off the beach.
  let lagoon = Math.hypot((x - LAGOON.x) / 1.7, z - LAGOON.z + (x - LAGOON.x) * 0.15);
  if (lagoon < 31) {
    lagoon += rough(x, z, 20, 22) * 3;
    height = mix(height, 1.4, smooth(26, 17, lagoon) * smooth(1.4, 4, height));
    height = mix(height, -0.75, smooth(14, 7, lagoon));
  }
  for (const { x: sx, z: sz, radius, height: top } of STACKS) {
    const away = Math.hypot(x - sx, z - sz);
    if (away > radius + 4) continue;
    const into = radius + 2 - away - rough(x, z, 7, 23) * 1.4;
    height = mix(height, top + rough(x, z, 5, 24), stepped(into / 4.5));
  }
  return height;
}

/** Points about `gap` metres apart along a smooth curve through `through`, which are all among them. */
function curve(through: readonly Point[], gap: number) {
  const points: Point[] = [];
  for (let i = 0; i + 1 < through.length; i++) {
    const [a, b, c, d] = [through[Math.max(i - 1, 0)], through[i], through[i + 1], through[Math.min(i + 2, through.length - 1)]];
    const count = Math.ceil(Math.hypot(c[0] - b[0], c[1] - b[1]) / gap);
    for (let k = 0; k < count; k++) {
      const t = k / count;
      const at = (n: 0 | 1) =>
        b[n] + 0.5 * t * (c[n] - a[n] + t * (2 * a[n] - 5 * b[n] + 4 * c[n] - d[n] + t * (3 * (b[n] - c[n]) + d[n] - a[n])));
      points.push(k ? [at(0), at(1)] : b);
    }
  }
  points.push(through[through.length - 1]);
  return points;
}

const pointAt = (column: number) => column * STEP - SIZE / 2;

function sampler(field: Float32Array) {
  return (x: number, z: number) => {
    const u = clamp((x + SIZE / 2) / STEP, 0, CELLS - 1e-4);
    const v = clamp((z + SIZE / 2) / STEP, 0, CELLS - 1e-4);
    const left = Math.floor(u);
    const at = Math.floor(v) * WIDE + left;
    const fx = u - left;
    const fz = v - Math.floor(v);
    const near = field[at] + (field[at + 1] - field[at]) * fx;
    const far = field[at + WIDE] + (field[at + WIDE + 1] - field[at + WIDE]) * fx;
    return near + (far - near) * fz;
  };
}

const steepness = (heightAt: (x: number, z: number) => number) => (x: number, z: number) =>
  Math.hypot(heightAt(x + 0.8, z) - heightAt(x - 0.8, z), heightAt(x, z + 0.8) - heightAt(x, z - 0.8)) / 1.6;

/** Visits every point of the grid within `radius` of a place. */
function near(x: number, z: number, radius: number, visit: (at: number, away: number) => void) {
  const first = (v: number) => clamp(Math.ceil((v - radius + SIZE / 2) / STEP), 0, CELLS);
  const last = (v: number) => clamp(Math.floor((v + radius + SIZE / 2) / STEP), 0, CELLS);
  for (let row = first(z); row <= last(z); row++) {
    for (let column = first(x); column <= last(x); column++) {
      const away = Math.hypot(pointAt(column) - x, pointAt(row) - z);
      if (away <= radius) visit(row * WIDE + column, away);
    }
  }
}

/**
 * Lays the paths over the wild land and returns how far each point is from one.
 * All of them are one net, so that no stretch is steeper than `PATH_SLOPE`, not
 * even across a junction, and those in a clearing are level.
 */
function layPaths(heights: Float32Array) {
  const clearings = [...BEACONS, SUMMIT];
  const heightAt = sampler(heights);
  const points: (Point & { length: 2 })[] = [];
  const known = new Map<string, number>();
  const links: [from: number, to: number, rise: number][] = [];
  for (const path of PATHS) {
    let before = -1;
    for (const point of curve(path, 1.6)) {
      const key = point.join();
      const at = known.get(key) ?? points.push(point as Point & { length: 2 }) - 1;
      known.set(key, at);
      if (before >= 0) {
        const from = points[before];
        const level = clearings.some(({ x, z }) => Math.hypot(point[0] - x, point[1] - z) < CLEARING + 2);
        links.push([before, at, level ? 0 : Math.hypot(point[0] - from[0], point[1] - from[1]) * PATH_SLOPE]);
      }
      before = at;
    }
  }
  // As low and as high as the land and the steepest slope allow: halfway between is never too steep.
  const low = points.map(([x, z]) => heightAt(x, z));
  for (const { x, z } of clearings) {
    points.forEach((point, i) => {
      if (Math.hypot(point[0] - x, point[1] - z) < CLEARING + 2) low[i] = heightAt(x, z);
    });
  }
  const high = low.slice();
  for (let settled = false; !settled; ) {
    settled = true;
    const settle = ([a, b, rise]: (typeof links)[number]) => {
      const [lowA, lowB, highA, highB] = [low[a], low[b], high[a], high[b]];
      low[a] = Math.min(lowA, lowB + rise);
      low[b] = Math.min(lowB, low[a] + rise);
      high[a] = Math.max(highA, highB - rise);
      high[b] = Math.max(highB, high[a] - rise);
      if (low[a] !== lowA || low[b] !== lowB || high[a] !== highA || high[b] !== highB) settled = false;
    };
    links.forEach(settle);
    for (let i = links.length - 1; i >= 0; i--) settle(links[i]);
  }
  const level = low.map((v, i) => (v + high[i]) / 2);

  const reach = 11;
  const sum = new Float32Array(heights.length);
  const weight = new Float32Array(heights.length);
  const apart = new Float32Array(heights.length).fill(99);
  points.forEach(([x, z], i) =>
    near(x, z, reach, (at, away) => {
      const share = (1 - (away / reach) ** 2) ** 6 + 1e-6;
      sum[at] += level[i] * share;
      weight[at] += share;
      apart[at] = Math.min(apart[at], away);
    }),
  );
  for (let at = 0; at < heights.length; at++) {
    if (weight[at]) heights[at] = mix(heights[at], sum[at] / weight[at], smooth(reach, 3, apart[at]));
  }
  for (const { x, z } of clearings) {
    const height = level[known.get(`${x},${z}`)!];
    // The top of the mountain is level right to its brink.
    if (x === SUMMIT.x && z === SUMMIT.z) flatten(heights, x, z, 17.5, 23, height);
    else flatten(heights, x, z, CLEARING, CLEARING_EDGE, height);
  }
  return apart;
}

function flatten(heights: Float32Array, x: number, z: number, level: number, edge: number, height: number, share = 1) {
  near(x, z, edge, (at, away) => (heights[at] = mix(heights[at], height, smooth(edge, level, away) * share)));
}

/** Cuts the bed of the stream, which never rises, and returns it. */
function cutBrook(heights: Float32Array) {
  const heightAt = sampler(heights);
  const pool = heightAt(POOL.x, POOL.z) - 0.1;
  near(POOL.x, POOL.z, POOL.radius + 7, (at, away) => {
    if (heights[at] < pool + 4) heights[at] = mix(heights[at], pool, smooth(POOL.radius + 7, POOL.radius, away));
  });
  const course = curve(BROOK, 1);
  const numbers = new Float32Array(course.length * 4);
  let bed = Infinity;
  course.forEach(([x, z], i) => {
    const fromPool = Math.hypot(x - POOL.x, z - POOL.z);
    bed = Math.max(Math.min(bed, heightAt(x, z) - 0.45), -0.5);
    // The pool is a place where the brook is wide.
    const half = Math.max(
      1.5 + 0.5 * rough(x, z, 9, 30) + 0.9 * smooth(60, 150, i),
      Math.sqrt(Math.max(POOL.radius ** 2 - fromPool ** 2, 0)),
    );
    if (fromPool < POOL.radius) bed = Math.min(bed, pool - 0.45);
    numbers.set([x, bed, z, half], i * 4);
  });
  const wet = new Float32Array(heights.length).fill(99);
  const lowest = new Float32Array(heights.length);
  for (let i = 0; i < numbers.length; i += 4) {
    const [x, y, z, half] = numbers.subarray(i, i + 4);
    near(x, z, half + 7, (at, away) => {
      if (away - half >= wet[at]) return;
      wet[at] = away - half;
      lowest[at] = y;
    });
  }
  for (let at = 0; at < heights.length; at++) {
    if (wet[at] < 7) heights[at] = mix(heights[at], Math.min(heights[at], lowest[at]), smooth(6.5, 0.2, wet[at]));
  }
  return { brook: numbers, wet };
}

function paintCover(heights: Float32Array, apart: Float32Array, wet: Float32Array) {
  const cover = new Uint8Array(heights.length * 4);
  const rings = new Float32Array(heights.length);
  for (const { x, z } of [...BEACONS, SUMMIT]) {
    near(x, z, 9, (at, away) => (rings[at] = 0.62 * smooth(8.5, 4.5, away)));
  }
  for (const { x, z } of CAMPS) near(x, z, 5, (at, away) => (rings[at] = Math.max(rings[at], 0.55 * smooth(5, 1.5, away))));
  for (let row = 0, at = 0; row < WIDE; row++) {
    for (let column = 0; column < WIDE; column++, at++) {
      const x = pointAt(column);
      const z = pointAt(row);
      const height = heights[at];
      const right = column < CELLS ? at + 1 : at;
      const below = row < CELLS ? at + WIDE : at;
      const steep = Math.max(
        Math.hypot(heights[right] - height, heights[below] - height),
        Math.hypot(height - heights[column ? at - 1 : at], height - heights[row ? at - WIDE : at]),
      ) / STEP;
      const rock = smooth(0.72, 1.1, steep);
      const beach = Math.max(
        height > 5 ? 0 : smooth(3.4, 1.7, height + rough(x, z, 14, 40) * 1.1) * Math.max(sandy(x, z), smooth(0.6, 0, height)),
        0.85 * smooth(0.9, -0.3, wet[at]),
      ) * (1 - rock);
      const worn = Math.max(
        apart[at] > 4 ? 0 : 0.85 * smooth(2.5, 0.7, apart[at] + rough(x, z, 6, 41) * 1.1) * (0.8 + rough(x, z, 13, 42) * 0.5),
        rings[at] && rings[at] + rough(x, z, 5, 43) * 0.35,
      );
      const earth = clamp(worn, 0, 1) * (1 - rock) * (1 - beach);
      const grass = (1 - rock) * (1 - beach) * (1 - earth);
      cover[at * 4] = grass * 255;
      cover[at * 4 + 1] = rock * 255;
      cover[at * 4 + 2] = beach * 255;
      cover[at * 4 + 3] = earth * 255;
    }
  }
  return cover;
}

type Solid = Spot & { radius: number };

/** The upright cylinders that a prop is to somebody who walks into it, or none. */
function solidsOf({ kind, x, z, yaw, scale }: Prop): Solid[] {
  const row = (radius: number, ...places: number[]) =>
    places.map((place) => ({
      x: x + Math.cos(yaw) * place * scale,
      z: z - Math.sin(yaw) * place * scale,
      radius: radius * scale,
    }));
  switch (kind) {
    case 'oak': return row(0.5, 0);
    case 'pine': return row(0.4, 0);
    case 'birch': return row(0.26, 0);
    case 'boulder': return row(1.3, 0);
    case 'slab': return row(1.15, -1, 1);
    case 'column': case 'stump': return row(0.68, 0);
    case 'arch': return row(0.95, -3, 3);
    case 'wall': return row(0.55, -2.6, -1.75, -0.87, 0, 0.87, 1.75, 2.6);
    case 'log': return row(0.45, -1.6, -0.8, 0, 0.8, 1.6);
    default: return [];
  }
}

/** How much room the crown or the body of a prop takes, and how far its foot reaches on a slope. */
const ROOM: Record<PropKind, [room: number, foot: number]> = {
  oak: [3.6, 0.6], pine: [2.4, 0.5], birch: [2.1, 0.3], bush: [1.1, 0.7], boulder: [1.5, 1.1], slab: [2.2, 1.7],
  pebbles: [0.8, 0.4], column: [0.8, 0.6], stump: [0.8, 0.6], arch: [3.9, 0.9], wall: [3, 0.6], log: [2, 0.5],
};

function plant(heights: Float32Array, apart: Float32Array, wet: Float32Array) {
  const heightAt = sampler(heights);
  const slopeAt = steepness(heightAt);
  const apartAt = sampler(apart);
  const wetAt = sampler(wet);
  const random = randomFrom(2026);
  const props: Prop[] = [];
  const rooms: { x: number; z: number; room: number; kind: PropKind }[] = [];
  const clear = [
    ...BEACONS.map((at) => ({ ...at, room: CLEARING + 0.5 })),
    { ...SUMMIT, room: 15 },
    { ...START, room: 9 },
    ...CAMPS.map((at) => ({ ...at, room: 6 })),
    ...SIGHTS.map((at) => ({ ...at, room: 3.5 })),
  ];

  /** Stands a prop on the lowest ground under its foot, so that no edge of it hangs in the air. */
  const set = (kind: PropKind, x: number, z: number, yaw: number, scale: number) => {
    const [room, foot] = ROOM[kind];
    let y = heightAt(x, z);
    for (let i = 0; i < 6; i++) {
      y = Math.min(y, heightAt(x + Math.cos(i * 1.047) * foot * scale, z + Math.sin(i * 1.047) * foot * scale));
    }
    props.push({ kind, x, y, z, yaw, scale, tone: random() });
    rooms.push({ x, z, room: room * scale, kind });
  };

  /** Where chance may put one: not in clearings, on paths, in the brook, up a cliff or into another. */
  const fits = (kind: PropKind, x: number, z: number, scale: number) => {
    const room = ROOM[kind][0] * scale;
    const height = heightAt(x, z);
    const tree = kind === 'oak' || kind === 'pine' || kind === 'birch';
    const tall = tree || kind === 'boulder' || kind === 'slab';
    if (kind === 'boulder' ? height < -1 : height < (tree ? 2.4 : 0.9)) return false;
    if (slopeAt(x, z) > (tall ? 0.75 : 0.65)) return false;
    if (apartAt(x, z) < (tree ? 3.4 : tall ? 2.4 + room : 2 + room * 0.6)) return false;
    if (wetAt(x, z) < 0.6 + (tall ? room * 0.7 : 0.4)) return false;
    // The view from the start to the mountain stays open.
    if (tree && z > 34 && z < 130 && Math.abs(x - 3 * ((z - 50) / 80)) < 13 + (130 - z) * 0.13) return false;
    if (clear.some((spot) => Math.hypot(spot.x - x, spot.z - z) < spot.room + (tree ? 1 : room))) return false;
    const share = tree ? 0.75 : 0.8;
    return rooms.every((other) => {
      const soft = other.kind === 'bush' || kind === 'bush' || other.kind === 'pebbles' ? 0.45 : share;
      return Math.hypot(other.x - x, other.z - z) > (other.room + room) * soft;
    });
  };

  /** Sows a loose clump, thickest in its middle, with sizes that differ. */
  const sow = (kind: PropKind, count: number, x: number, z: number, spread: number, from = 0.7, to = 1.25) => {
    for (let tries = count * 14; count > 0 && tries > 0; tries--) {
      const angle = random() * Math.PI * 2;
      const away = spread * random() ** 0.62;
      const scale = mix(from, to, random() ** 1.4);
      const place: Point = [x + Math.cos(angle) * away, z + Math.sin(angle) * away];
      if (!fits(kind, ...place, scale)) continue;
      set(kind, ...place, random() * Math.PI * 2, scale);
      count--;
    }
  };

  // The market street: a colonnade, the corner of a hall, and what has come down.
  for (const [i, kind] of (['column', 'column', 'stump', 'column', 'stump'] as const).entries()) {
    set(kind, -56 + i * 4.6, 23.5 - i * 0.6, random() * 6, 0.92 + random() * 0.14);
    if (i !== 1) set(i === 3 ? 'column' : 'stump', -55.4 + i * 4.6, 17.8 - i * 0.6, random() * 6, 0.9 + random() * 0.14);
  }
  set('arch', -29.5, 18.2, 0.13, 0.95);
  set('wall', -20, 48.5, Math.PI / 2 + 0.08, 1.05);
  set('wall', -23.2, 52.2, 0.08, 1);
  set('wall', -19.6, 41.4, Math.PI / 2 + 0.08, 0.72);
  set('wall', -62, 34, 0.1 + Math.PI / 2, 0.95);
  set('wall', -61.5, 28, Math.PI / 2 - 0.05, 0.7);
  for (const [x, z, yaw] of [[-49, 26.6, 0.5], [-26, 28.6, 2.4], [-24.4, 45.6, 0.9], [-58.6, 39, 1.8]]) {
    set('slab', x, z, yaw, 0.55 + random() * 0.3);
  }
  // Way stones along the road in from the meadow, older than the path.
  set('stump', -22, 76, 1, 0.9);
  set('column', -28.5, 66.5, 2, 0.8);
  set('stump', 9.5, 72, 4, 0.75);
  // The door that stands alone on the western bluff, open to the sea.
  set('arch', -157, 64.5, 1.85, 1.15);
  set('stump', -152.4, 71.8, 0, 0.9);
  set('stump', -147, 54.4, 0, 1);
  set('slab', -144.4, 66.4, 0.7, 0.6);
  // A ring of columns at the summit, broken where the ways come up.
  for (const [i, kind] of (['column', 'stump', 'column', 'column', 'stump', 'column', 'stump'] as const).entries()) {
    const angle = 2.05 + i * 0.66;
    set(kind, SUMMIT.x + Math.cos(angle) * 14.6, SUMMIT.z + Math.sin(angle) * 14.6, angle, 1 + (i % 3) * 0.12);
  }
  // The shrine in the hollow, the gate to the plateau and the jetty house on the beach.
  set('wall', -133.4, -46.5, 0.7, 0.9);
  set('stump', -128.6, -49.4, 0, 1);
  set('column', -109, -24.6, 0, 0.85);
  set('column', 96, -45.4, 0, 0.95);
  set('stump', 103.6, -40.6, 0, 1.05);
  set('wall', 124, -46, -0.5, 0.85);
  set('stump', 118, -43, 1, 0.8);
  set('wall', 121, 79.6, 0.25, 0.9);
  set('wall', 126.2, 83.4, 0.25 + Math.PI / 2, 0.7);
  set('stump', 104, 79.6, 0, 1.1);
  set('stump', -70, -131, 0, 0.8);
  // Houses that nobody has gone back to: a corner or a doorstep in the grass.
  for (const [x, z, yaw] of [[-104, 84, 0.4], [44, 96, -0.7], [104, 26, 1.1], [-8, -110, 0.2]]) {
    const [right, down] = [Math.cos(yaw), -Math.sin(yaw)];
    set('wall', x, z, yaw, 0.95);
    set('wall', x + right * 3.2 + down * 2.9, z + down * 3.2 - right * 2.9, yaw + Math.PI / 2, 0.8);
    set('stump', x - right * 3.6 - down * 3.4, z - down * 3.6 + right * 3.4, yaw, 0.7);
    set('slab', x - right * 0.4 - down * 3, z - down * 0.4 + right * 3, yaw + 0.3, 0.5);
  }
  // The council: tall stones that lean together in a ring, nine metres from the middle.
  for (let i = 0; i < 9; i++) {
    const angle = i * 0.7 + 0.35;
    const [x, z] = [SIGHTS[5].x + Math.cos(angle) * 7.6, SIGHTS[5].z + Math.sin(angle) * 7.6];
    if (apartAt(x, z) > 2.6) set('stump', x, z, angle, 1.05 + random() * 0.5);
  }
  // The oak that the sight is named after.
  set('oak', -67.5, 108, 0.6, 1.75);
  sow('bush', 5, -67, 108, 9, 0.5, 0.9);
  // Rocks among the shallows, by the stacks and under the cliffs.
  for (const { x, z, radius } of STACKS) sow('boulder', 3, x, z, radius + 9, 0.7, 1.9);

  // Woods.
  sow('pine', 58, -120, -36, 48, 0.75, 1.35);
  sow('pine', 22, -142, -66, 26, 0.7, 1.3);
  sow('pine', 16, -92, -96, 24, 0.7, 1.25);
  sow('pine', 13, -20, -150, 26, 0.65, 1.1);
  sow('pine', 9, 24, -140, 18, 0.7, 1.15);
  sow('pine', 6, -38, -92, 14, 0.55, 0.85);
  sow('pine', 6, -46, -44, 14, 0.55, 0.9);
  sow('birch', 24, 122, -44, 22, 0.75, 1.2);
  sow('birch', 18, 128, -82, 20, 0.75, 1.2);
  sow('birch', 11, 88, -66, 18, 0.7, 1.15);
  sow('birch', 9, 66, -8, 16, 0.75, 1.1);
  sow('birch', 7, 30, 30, 15, 0.7, 1);
  sow('oak', 9, -78, 58, 24, 0.7, 1.2);
  sow('oak', 8, 62, 82, 22, 0.75, 1.25);
  sow('oak', 8, -116, 62, 26, 0.75, 1.2);
  sow('oak', 7, 72, 40, 20, 0.7, 1.1);
  sow('oak', 5, -36, 124, 20, 0.7, 1.05);
  sow('oak', 5, 66, 122, 20, 0.6, 0.95);
  sow('oak', 6, 130, 8, 22, 0.7, 1.1);
  sow('oak', 4, -78, -20, 20, 0.7, 1.1);
  sow('birch', 6, -60, 80, 14, 0.7, 1.05);
  sow('oak', 4, 74, -112, 18, 0.65, 0.95);

  // Undergrowth in and around them.
  for (const [count, x, z, spread] of [
    [28, -120, -36, 46], [12, -100, -100, 28], [20, 114, -58, 40], [16, 64, 82, 28], [16, -80, 58, 30],
    [14, -112, 62, 30], [14, 72, 34, 26], [12, 66, -10, 22], [10, -36, 122, 26], [10, 62, 122, 26], [12, -20, -148, 34],
    [8, -36, 26, 26], [8, 130, 4, 26], [8, 14, 26, 24], [7, 20, 70, 26],
  ]) sow('bush', count, x, z, spread, 0.55, 1.2);

  // Stones: big ones in threes and fours where the land breaks, small ones about them.
  for (const [x, z, most] of [
    [-6, 14, 1.3], [-62, -8, 1.8], [64, -62, 1.6], [-52, -112, 1.7], [72, -30, 1.5], [-160, -30, 1.6], [-30, 70, 1.1],
    [46, 118, 0.9], [84, 84, 1.2], [148, 92, 1.2], [120, 122, 1], [-100, 104, 1.4], [150, 44, 1.3], [104, -108, 1.5],
    [22, 104, 0.8], [-34, 150, 1.1], [28, -104, 1.4], [-150, 44, 1.4], [150, -40, 1.4], [22, 3, 1],
  ]) {
    sow('boulder', 3, x, z, 9, 0.35 * most, most);
    sow('slab', 1, x, z, 10, 0.5, 0.95);
    sow('pebbles', 3, x, z, 11, 0.7, 1.7);
    sow('bush', 1, x, z, 8, 0.5, 0.9);
  }
  sow('boulder', 9, LAGOON.x, LAGOON.z, 24, 0.3, 0.8);
  sow('pebbles', 12, 118, 104, 40, 0.8, 1.8);
  for (const [x, z] of [[-96, -20], [-130, -12], [-134, -60], [98, 26], [-84, -88], [74, 72], [146, 78], [40, -134]]) {
    sow('log', 1, x, z, 12, 0.7, 1.15);
  }
  return props;
}

export function buildLand(): LandNumbers {
  const heights = new Float32Array(WIDE * WIDE);
  for (let row = 0, at = 0; row < WIDE; row++) {
    for (let column = 0; column < WIDE; column++) heights[at++] = wild(pointAt(column), pointAt(row));
  }
  const heightAt = sampler(heights);
  const apart = layPaths(heights);
  for (const { x, z } of CAMPS.slice(0, -1)) flatten(heights, x, z, 5, 13, heightAt(x, z), 0.85);
  for (const { x, z, radius } of SIGHTS.slice(1)) flatten(heights, x, z, radius * 0.5, radius + 5, heightAt(x, z), 0.8);
  // A camp beside a clearing must not dent it.
  for (const { x, z } of [...BEACONS, SUMMIT]) flatten(heights, x, z, CLEARING, CLEARING + 4, heightAt(x, z));
  const { brook, wet } = cutBrook(heights);
  return {
    size: SIZE,
    cells: CELLS,
    heights,
    cover: paintCover(heights, apart, wet),
    brook,
    props: plant(heights, apart, wet),
    start: START,
    beacons: BEACONS,
    summit: SUMMIT,
    camps: CAMPS,
    sights: SIGHTS,
  };
}

/** Solids are kept in squares this wide, by their middles. */
const SQUARE = 8;
const SQUARES = Math.ceil(SIZE / SQUARE);
const NONE: readonly Solid[] = [];

export function readable(numbers: LandNumbers): Land {
  const heightAt = sampler(numbers.heights);
  const squares: Solid[][] = Array.from({ length: SQUARES * SQUARES }, () => []);
  const square = (v: number) => clamp(Math.floor((v + SIZE / 2) / SQUARE), 0, SQUARES - 1);
  let widest = 0;
  for (const solid of [
    ...numbers.props.flatMap(solidsOf),
    ...numbers.beacons.map(({ x, z }) => ({ x, z, radius: TOWER })),
  ]) {
    squares[square(solid.z) * SQUARES + square(solid.x)].push(solid);
    widest = Math.max(widest, solid.radius);
  }
  return {
    ...numbers,
    reach: REACH,
    heightAt,
    slopeAt: steepness(heightAt),
    solidsNear(x, z, within) {
      const reach = within + widest;
      const right = square(x + reach);
      const last = square(z + reach);
      let found: Solid[] | undefined;
      for (let row = square(z - reach); row <= last; row++) {
        for (let column = square(x - reach); column <= right; column++) {
          for (const solid of squares[row * SQUARES + column]) {
            const far = within + solid.radius;
            if ((solid.x - x) ** 2 + (solid.z - z) ** 2 < far * far) (found ??= []).push(solid);
          }
        }
      }
      return found ?? NONE;
    },
  };
}
