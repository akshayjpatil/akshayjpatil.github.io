/**
 * The valley: a long, narrow lake between mountains, 4 km of it, which joins up
 * with itself so that a flight never ends. Everything is worked out once, as
 * plain numbers. `along` is the distance up the valley and `across` the distance
 * from its middle line, both in metres. The lake is at height 0.
 */
import { clamp, mix, noise, randomFrom, smooth } from './noise';

export const LOOP = 4096;
export const COLUMNS = 120;
export const ROWS = 512;
/** Half the width of the land that is built. Mist and distant peaks cover the rest. */
export const HALF_WIDTH = 1500;
export const MAP_COLUMNS = 256;

/** The sun is ahead on the left, late in the afternoon. World directions: x right, y up, -z ahead. */
const elevation = (21 * Math.PI) / 180;
const bearing = (46 * Math.PI) / 180;
export const SUN = {
  x: -Math.sin(bearing) * Math.cos(elevation),
  y: Math.sin(elevation),
  z: -Math.cos(bearing) * Math.cos(elevation),
};

const turn = (Math.PI * 2) / LOOP;

/** Light from the sun and from the sky: red, green and blue. */
export const SUNLIGHT = [3.1, 2.5, 1.75] as const;
export const SKYLIGHT = [0.42, 0.55, 0.78] as const;

/** Where the middle of the valley is. */
export const middle = (along: number) =>
  130 * Math.sin(along * turn * 2 + 0.6) + 18 * Math.sin(along * turn * 5 + 2.1);

/** How much further to the right the middle is for each metre along. */
export const slant = (along: number) =>
  turn * (260 * Math.cos(along * turn * 2 + 0.6) + 90 * Math.cos(along * turn * 5 + 2.1));

/** Wooded islands, near enough to pass closely and never in the way. */
const islands = [
  { along: 340, across: 96, radius: 40, height: 9 },
  { along: 420, across: 128, radius: 26, height: 5 },
  { along: 1130, across: -92, radius: 34, height: 8 },
  { along: 1890, across: 84, radius: 27, height: 6 },
  { along: 2480, across: -104, radius: 46, height: 11 },
  { along: 2570, across: -76, radius: 17, height: 3 },
  { along: 3300, across: 100, radius: 36, height: 8 },
];

const layer = (across: number, along: number, cell: number, seed = 0) =>
  noise(across / cell + seed * 7.3, along / cell, 256, LOOP / cell);

function ridges(across: number, along: number) {
  let sum = 0;
  let weight = 1;
  let size = 0.56;
  for (let cell = 512, i = 1; cell >= 32; cell /= 2, i++) {
    const crest = 1 - Math.abs(layer(across, along, cell, i));
    sum += crest * crest * size * weight;
    weight = clamp(crest * crest * 1.25, 0, 1);
    size /= 2;
  }
  return sum;
}

/** The height of the ground, from 14 m under the lake to about 700 m. */
export function heightAt(across: number, along: number) {
  const out = Math.abs(across);
  const right = across > 0;
  const wander = layer(across, along, 256, 2) * 46 + layer(across, along, 64, 3) * 15;
  const shore = 112 + 74 * noise(right ? 3.5 : 9.5, along / 512, 256, LOOP / 512);
  const inland = out + wander * smooth(20, 90, out) - shore;

  let height: number;
  if (inland < 0) {
    height = -13 * (1 - Math.exp(inland / 30));
  } else {
    // A narrow beach, a sloping shelf, and then the mountainside.
    height = 2.6 * smooth(0, 16, inland) + inland * 0.05;
    height += layer(across, along, 128, 5) * 7 * smooth(10, 120, inland);
    const climb = Math.max(0, inland - 26 - 40 * layer(across, along, 256, 6)) / 760;
    const steep = Math.pow(Math.min(climb, 1.15), 1.22);
    const crags = ridges(across * 0.8, along);
    height += (right ? 640 : 330) * steep * mix(0.42, 1.55, crags);
    height += layer(across, along, 64, 8) * 26 * smooth(0.05, 0.4, climb);
  }

  for (const island of islands) {
    const far = Math.hypot(across - island.across, along - island.along);
    if (far > island.radius * 1.5) continue;
    const edge = far + layer(across, along, 32, 9) * 9;
    height = Math.max(height, mix(-13, island.height, smooth(island.radius * 1.3, island.radius * 0.2, edge)));
  }

  // The jet's way through is always clear.
  return Math.min(height, 3 + Math.max(0, out - 42) * 0.55 + Math.max(0, out - 110) * 4);
}

/** The numbers alone, which can be handed over by a worker. */
export interface LandNumbers {
  /** Three numbers for each corner: x, height, and distance along. */
  points: Float32Array;
  normals: Float32Array;
  /** Four shares for each corner: forest, rock, snow, and beach. */
  cover: Float32Array;
  /** How much of the sun reaches each corner past the mountains. */
  sunlit: Float32Array;
  /** The same land seen from above: red, green, blue and height. The lake mirrors it. */
  map: Float32Array;
}

export interface Land extends LandNumbers {
  groundAt(x: number, along: number): number;
  sunAt(x: number, along: number): number;
  /** How likely trees are, from 0 to 1. */
  forestAt(x: number, along: number): number;
}

/** Columns are close together over the lake and spread out up the mountains. */
const spread = Float32Array.from({ length: COLUMNS + 1 }, (_, i) => {
  const t = (i / COLUMNS) * 2 - 1;
  return HALF_WIDTH * (0.2 * t + 0.8 * t * t * t);
});

function columnOf(across: number) {
  let low = 0;
  let high = COLUMNS;
  while (high - low > 1) {
    const half = (low + high) >> 1;
    if (spread[half] <= across) low = half;
    else high = half;
  }
  return low + clamp((across - spread[low]) / (spread[high] - spread[low]), 0, 1);
}

/** Reads one value for each corner at any place, blending between corners. */
function read(values: Float32Array, size: number, offset: number, x: number, along: number) {
  const wide = COLUMNS + 1;
  const step = LOOP / ROWS;
  const wrapped = ((along % LOOP) + LOOP) % LOOP;
  const row = Math.min(Math.floor(wrapped / step), ROWS - 1);
  const down = wrapped / step - row;
  const place = columnOf(x - middle(wrapped));
  const column = Math.min(Math.floor(place), COLUMNS - 1);
  const right = place - column;
  const at = (row * wide + column) * size + offset;
  const below = at + wide * size;
  return mix(
    mix(values[at], values[at + size], right),
    mix(values[below], values[below + size], right),
    down,
  );
}

/** Adds the ways to look a place up, which a worker cannot hand over. */
export const readable = (numbers: LandNumbers): Land => ({
  ...numbers,
  groundAt: (x, along) => read(numbers.points, 3, 1, x, along),
  sunAt: (x, along) => read(numbers.sunlit, 1, 0, x, along),
  forestAt: (x, along) => read(numbers.cover, 4, 0, x, along),
});

/** Lets the page respond between two pieces of work. */
const breathe = () => new Promise<void>((resolve) => setTimeout(resolve));

export async function buildLand(): Promise<Land> {
  const wide = COLUMNS + 1;
  const count = wide * (ROWS + 1);
  const step = LOOP / ROWS;
  const points = new Float32Array(count * 3);
  const normals = new Float32Array(count * 3);
  const cover = new Float32Array(count * 4);
  const sunlit = new Float32Array(count);

  for (let row = 0; row <= ROWS; row++) {
    if (row % 128 === 127) await breathe();
    const along = row * step;
    for (let column = 0; column < wide; column++) {
      const at = (row * wide + column) * 3;
      points[at] = middle(along) + spread[column];
      points[at + 1] =
        row === ROWS ? points[column * 3 + 1] : heightAt(spread[column], along);
      points[at + 2] = along;
    }
  }

  const groundAt = (x: number, along: number) => read(points, 3, 1, x, along);

  await breathe();
  for (let row = 0; row <= ROWS; row++) {
    const before = row === 0 ? ROWS - 1 : row - 1;
    const after = row === ROWS ? 1 : row + 1;
    for (let column = 0; column < wide; column++) {
      const at = row * wide + column;
      const left = (at - (column ? 1 : 0)) * 3;
      const right = (at + (column < COLUMNS ? 1 : 0)) * 3;
      const down = (before * wide + column) * 3;
      const up = (after * wide + column) * 3;
      const slopeX = (points[right + 1] - points[left + 1]) / (points[right] - points[left]);
      // Going along a column also moves sideways, because the valley bends.
      const slopeAlong =
        (points[up + 1] - points[down + 1]) / (2 * step) - slopeX * slant(row * step);
      const length = Math.hypot(slopeX, 1, slopeAlong);
      normals[at * 3] = -slopeX / length;
      normals[at * 3 + 1] = 1 / length;
      normals[at * 3 + 2] = slopeAlong / length;
    }
  }

  await breathe();
  for (let row = 0; row <= ROWS; row++) {
    if (row % 128 === 127) await breathe();
    const along = row * step;
    for (let column = 0; column < wide; column++) {
      const at = row * wide + column;
      const across = spread[column];
      const height = points[at * 3 + 1];
      const slope = 1 - normals[at * 3 + 1];
      const rough = layer(across, along, 64, 12);
      const broad = layer(across, along, 256, 13);
      const rock = clamp(
        smooth(0.24, 0.42, slope + rough * 0.07) + smooth(330, 520, height + broad * 120) * 0.75,
        0,
        1,
      );
      const snow = smooth(400, 520, height + broad * 90 + rough * 50) * smooth(0.62, 0.34, slope);
      const clearing = smooth(-0.32, 0.12, broad + rough * 0.45 + smooth(25, 120, height) * 0.55);
      const forest =
        smooth(2.6, 6, height) *
        smooth(390, 250, height + broad * 110) *
        smooth(0.46, 0.3, slope) *
        clearing;
      cover.set([forest, rock * (1 - forest * 0.7), snow, smooth(2.4, 0.5, height + rough)], at * 4);

      // Walk towards the sun, and see how far the way clears the mountains.
      let clear = 1;
      const rise = SUN.y / Math.hypot(SUN.x, SUN.z);
      const [stepX, stepAlong] = [SUN.x, -SUN.z].map((v) => v / Math.hypot(SUN.x, SUN.z));
      for (let far = 24; far < 1500 && clear > 0; far *= 1.28) {
        const ground = groundAt(points[at * 3] + stepX * far, along + stepAlong * far);
        clear = Math.min(clear, 0.5 + (height + 3 + rise * far - ground) / (far * 0.09));
      }
      sunlit[at] = smooth(0, 1, clear);
    }
  }

  await breathe();
  const map = new Float32Array(MAP_COLUMNS * ROWS * 4);
  for (let row = 0; row < ROWS; row++) {
    const along = row * step;
    for (let column = 0; column < MAP_COLUMNS; column++) {
      const x = ((column + 0.5) / MAP_COLUMNS - 0.5) * HALF_WIDTH * 2;
      const place = columnOf(x - middle(along));
      const near = row * wide + Math.round(place);
      const [forest, rock, snow, beach] = cover.subarray(near * 4, near * 4 + 4);
      const [nx, ny, nz] = normals.subarray(near * 3, near * 3 + 3);
      const facing = Math.max(0, nx * SUN.x + ny * SUN.y + nz * SUN.z) * sunlit[near];
      const colour = [
        [0.16, 0.03, 0.21, 0.72, 0.3],
        [0.17, 0.055, 0.19, 0.76, 0.25],
        [0.06, 0.028, 0.17, 0.84, 0.17],
      ].map((parts, i) => {
        let value = mix(mix(parts[0], parts[4], beach), parts[2], rock);
        value = mix(mix(value, parts[1], forest), parts[3], snow);
        return value * (facing * SUNLIGHT[i] + SKYLIGHT[i]);
      });
      const height = groundAt(x, along) + forest * 13;
      map.set([...colour, height], (row * MAP_COLUMNS + column) * 4);
    }
  }

  return readable({ points, normals, cover, sunlit, map });
}

export interface Placed {
  x: number;
  along: number;
  height: number;
  size: number;
  turn: number;
  /** From 0 to 1, for variety. */
  luck: number;
  sun: number;
}

export interface Planting {
  conifers: Placed[];
  broadleaves: Placed[];
  bushes: Placed[];
  rocks: Placed[];
}

/** Nothing stands nearer to the middle than this, which keeps the flight clear. */
export const CLEAR_WAY = 40;

/** Puts trees in stands with clearings between them, and rocks and bushes along the shore. */
export function plant(land: Land): Planting {
  const random = randomFrom(5);
  const planting: Planting = { conifers: [], broadleaves: [], bushes: [], rocks: [] };
  const place = (across: number, along: number, size: number): Placed | null => {
    if (Math.abs(across) < CLEAR_WAY + size * 0.3) return null;
    const x = middle(along) + across;
    const height = land.groundAt(x, along);
    return { x, along, height, size, turn: random() * 7, luck: random(), sun: land.sunAt(x, along) };
  };

  const spacing = 13;
  for (let along = 0; along < LOOP; along += spacing) {
    for (let across = -560; across < 560; across += spacing) {
      const jitterAcross = across + (random() - 0.5) * spacing * 1.7;
      const jitterAlong = (along + (random() - 0.5) * spacing * 1.7 + LOOP) % LOOP;
      const chance = random();
      const out = Math.abs(jitterAcross);
      if (out < CLEAR_WAY) continue;
      const forest = land.forestAt(middle(jitterAlong) + jitterAcross, jitterAlong);
      // Fewer up the slope, where the ground's own colour carries the forest.
      if (chance > forest * mix(0.8, 0.3, smooth(130, 420, out))) continue;
      const size = 7 + 15 * Math.pow(random(), 1.4) + 4 * smooth(200, 500, out);
      const tree = place(jitterAcross, jitterAlong, size);
      if (!tree) continue;
      const lowland = smooth(60, 8, tree.height);
      if (tree.luck < 0.38 * lowland) planting.broadleaves.push({ ...tree, size: size * 0.72 });
      else planting.conifers.push(tree);
    }
  }

  for (let i = 0; i < 16000; i++) {
    const along = random() * LOOP;
    const across = (random() < 0.5 ? -1 : 1) * (CLEAR_WAY + random() * 190);
    const size = 0.7 + 5.5 * Math.pow(random(), 5);
    const rock = place(across, along, size);
    if (!rock) continue;
    if (rock.height > -1.1 && rock.height < 2.4) planting.rocks.push(rock);
    else if (rock.height > 2 && rock.height < 14 && rock.luck < 0.12) {
      planting.bushes.push({ ...rock, size: 1.6 + rock.luck * 18 });
    }
  }
  return planting;
}
