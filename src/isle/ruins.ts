/** The shapes of the stones on the island: boulders, what is left of old buildings, and the beacon towers. */
import { randomFrom } from '../jet/noise';
import type { Land, Prop } from './land';
import { Masonry, placed, still, unit, type Finish, type Plane, type Point } from './masonry';

const ROCK: Finish = { colour: 0x8f8f88, moss: 0.62 };
const PALE: Finish = { colour: 0xcfbf98, moss: 0.42 };
const DEEP: Finish = { colour: 0xb5a47f, moss: 0.5 };
const RELIEF: Finish = { colour: 0xd9cda9, moss: 0 };
const BARK: Finish = { colour: 0x6b5340, moss: 0.85 };
const HEARTWOOD: Finish = { colour: 0xc79f68, moss: 0.05 };
const IRON: Finish = { colour: 0x4a4c50, moss: 0 };
const BRONZE: Finish = { colour: 0xb07a3a, moss: 0 };

/** Within this of the summit the columns are the standing stones of the great beacon. */
const GREAT_RING = 17;
export const isGreat = ({ kind, x, z }: Prop, { summit }: Land) =>
  (kind === 'column' || kind === 'stump') && Math.hypot(x - summit.x, z - summit.z) < GREAT_RING;

/** The top of a tower's bowl, where the fire is. */
export const BOWL_TOP = 8.7;
/** How high a whole standing stone is, and a broken one. */
export const STANDING = 6.2;
const BROKEN = 2.9;

type Shape = (stone: Masonry, seed: number) => void;

const boulder: Shape = (stone, seed) => {
  const random = randomFrom(seed);
  stone.rough([1.55, 1.35, 1.3], seed, placed([0, 0.55, 0], 0, (random() - 0.5) * 0.4), ROCK, 24);
  // Smaller ones lean on it, so that no two outlines are alike.
  for (let i = 0; i < 2; i++) {
    const angle = random() * 7;
    const size = 0.5 + random() * 0.35;
    stone.rough(
      [size * 1.2, size, size],
      seed + i + 1,
      placed([Math.cos(angle) * 1.25, size * 0.35, Math.sin(angle) * 1.15], angle, 0.3),
      ROCK,
      14,
    );
  }
};

const slab: Shape = (stone, seed) => {
  stone.rough([2.15, 0.6, 1.4], seed, placed([0, 0.32, 0], 0, 0.06), ROCK, 22);
  stone.rough([1.3, 0.36, 0.95], seed + 1, placed([-0.35, 0.92, 0.1], 0.4, -0.05), ROCK, 18);
};

const pebbles: Shape = (stone, seed) => {
  const random = randomFrom(seed);
  for (let i = 0; i < 8; i++) {
    const angle = i * 2.4;
    const far = Math.sqrt(i / 8) * 0.95;
    const size = 0.09 + random() ** 2 * 0.24;
    stone.rough(
      [size * 1.3, size * 0.8, size],
      seed + i,
      placed([Math.cos(angle) * far, size * 0.3, Math.sin(angle) * far], angle),
      ROCK,
      10,
    );
  }
};

const log: Shape = (stone, seed) => {
  const random = randomFrom(seed);
  // Built standing up, then laid along x.
  const lying = ([x, y, z]: Point): Point => [y, 0.3 + x, z];
  const sides = 11;
  const profile = [-2, -1.9, -0.6, 0.7, 1.9, 2].map(
    (y) => [0.4 + Math.sin(y * 3 + seed) * 0.03 - y * 0.02, y] as const
  );
  stone.turned(profile, sides, ([x, y, z]) => lying([-x, y, z]), BARK, 0.06);
  for (const end of [-1, 1]) {
    const rim = Array.from({ length: sides }, (_, i): Point => {
      const angle = (end * i * Math.PI * 2) / sides;
      return lying([Math.cos(angle) * 0.38, end * 2.005, Math.sin(angle) * 0.38]);
    });
    stone.face(rim, HEARTWOOD);
  }
  const angle = 0.5 + random() * 0.4;
  stone.prism(
    {
      sides: 6,
      radius: 0.13,
      low: 0,
      high: 0.62,
      taper: 0.05,
      place: placed([0.7, 0.5, 0.1], 0.6, angle),
      finish: BARK,
    }
  );
};

/** Where a round shaft broke: planes that cut its top off askew. */
const breaks = (high: number, seed: number): Plane[] => {
  const random = randomFrom(seed);
  return [0, 1, 2].map((i) => {
    const turn = i * 2.1 + random();
    const normal = unit([Math.cos(turn) * (0.35 + random() * 0.4), 1, Math.sin(turn) * (0.35 + random() * 0.4)]);
    return { normal, away: normal[1] * (high - 0.1 + random() * 0.25) };
  });
};

const shaftFoot = (stone: Masonry, seed: number) => {
  stone.block([0.82, 0.32, 0.82], seed, placed([0, -0.02, 0]), DEEP);
  stone.turned([[0.74, 0.3], [0.78, 0.38], [0.74, 0.47], [0.64, 0.52]], 16, still, PALE);
};

/** Fluted drums that have slipped a little on each other. */
const drums = (stone: Masonry, count: number, seed: number) => {
  const random = randomFrom(seed);
  for (let i = 0; i < count; i++) {
    const [low, high] = [0.5 + i * 1.12, 0.5 + (i + 1) * 1.12];
    const place = placed([(random() - 0.5) * 0.07, 0, (random() - 0.5) * 0.07], random() * 7);
    const radius = 0.6 - i * 0.012;
    stone.turned(
      [[radius - 0.05, low], [radius, low + 0.05], [radius - 0.008, high - 0.05], [radius - 0.05, high]],
      20,
      place,
      i % 2 ? DEEP : PALE,
      0.09,
    );
  }
};

const column: Shape = (stone, seed) => {
  shaftFoot(stone, seed);
  drums(stone, 4, seed);
  stone.turned([[0.54, 4.98], [0.6, 5.08], [0.56, 5.16], [0.82, 5.5], [0.82, 5.56]], 16, still, PALE);
  stone.block([0.86, 0.2, 0.86], seed + 1, placed([0.03, 5.75, 0], 0.03), PALE, 1.4);
};

const stump: Shape = (stone, seed) => {
  shaftFoot(stone, seed);
  drums(stone, seed % 2 ? 1 : 0, seed);
  const low = seed % 2 ? 1.62 : 0.5;
  stone.prism({ sides: 12, radius: 0.57, low, high: 3, slants: breaks(low + 0.75, seed), finish: PALE });
  const turn = seed * 1.7;
  stone.prism({
    sides: 12, radius: 0.5, low: -0.4, high: 0.45, slants: breaks(0.4, seed + 3),
    place: placed([Math.cos(turn) * 1.35, 0.24, Math.sin(turn) * 1.35], turn, 1.35), finish: DEEP,
  });
  stone.rough(
    [0.26, 0.2, 0.22], seed, placed([Math.cos(turn + 1.4) * 1.15, 0.06, Math.sin(turn + 1.4) * 1.15]), PALE, 12,
  );
};

const arch: Shape = (stone, seed) => {
  const random = randomFrom(seed);
  const spring = 3.55;
  for (const side of [-1, 1]) {
    stone.block([0.98, 0.3, 0.92], seed + side + 1, placed([side * 3, 0.05, 0]), DEEP);
    for (let i = 0; i < 4; i++) {
      const slip = () => (random() - 0.5) * 0.06;
      stone.block(
        [0.74, 0.385, 0.7],
        seed + i * 2 + side + 7,
        placed([side * 3 + slip(), 0.73 + i * 0.77, slip()], slip()),
        i % 2 ? DEEP : PALE,
      );
    }
    stone.block([0.9, 0.16, 0.84], seed + side + 30, placed([side * 3, spring - 0.02, 0]), PALE);
  }
  const count = 9;
  for (let i = 0; i < count; i++) {
    const angle = Math.PI * ((i + 0.5) / count);
    const key = i === (count - 1) / 2;
    const reach = key ? 3.12 : 3;
    // Upright at the top, and lying down where the arch springs from its legs.
    const place = placed([Math.cos(angle) * reach, spring + 0.12 + Math.sin(angle) * reach, 0], 0, Math.PI / 2 - angle);
    stone.block([0.51, key ? 0.78 : 0.62, key ? 0.76 : 0.66], seed + i + 50, place, i % 2 ? PALE : DEEP, 1.2);
  }
  for (const side of [1, -1]) {
    const on = ([x, y, z]: Point): Point => [x * side, spring + 3.36 + y, (0.76 + z) * side];
    stone.mark(0.5, on, RELIEF);
  }
  // Courses that are left of the wall it was once part of.
  stone.block([0.62, 0.36, 0.55], seed + 80, placed([-2.75, 6.1, 0], 0.05, 0.03), DEEP, 1.6);
};

const wall: Shape = (stone, seed) => {
  const random = randomFrom(seed);
  const rows = 4;
  const high = 0.56;
  for (let row = 0; row < rows; row++) {
    let x = -3;
    while (x < 2.9) {
      const wide = Math.min(3 - x, (x === -3 && row % 2 ? 0.55 : 1.05) + random() * 0.3);
      const middle = x + wide / 2;
      x += wide;
      if (wide < 0.25) continue;
      // The upper rows have fallen from one end, so that it steps down.
      const left = seed % 2 ? 3 - middle : middle + 3;
      if (row === 3 && (left > 3.1 || random() < 0.2)) continue;
      if (row === 2 && left > 4.7) continue;
      const place = placed([middle, high * (row + 0.5) - 0.12, (random() - 0.5) * 0.07], (random() - 0.5) * 0.03);
      stone.block(
        [wide / 2 - 0.012, high / 2 - 0.008, 0.42 + random() * 0.04],
        seed * 31 + row * 9 + Math.round(x * 7),
        place,
        random() < 0.4 ? DEEP : PALE,
      );
    }
  }
  const lean = seed % 2 ? 1 : -1;
  for (const side of [1, -1]) stone.mark(
    0.62, ([x, y, z]) => [(x + lean * 1.1 * side) * side, 1.12 + y, (0.45 + z) * side], RELIEF,
  );
  for (let i = 0; i < 3; i++) {
    const place = placed([-lean * (1.4 + i * 0.75), 0.14, 0.8 + random() * 0.5], random() * 3, random() * 0.5);
    stone.block([0.42, 0.24, 0.3], seed + 70 + i, place, DEEP, 1.8);
  }
};

/** A tall, tapering stone of the great beacon. +z faces the middle of the ring. */
const standing = (whole: boolean): Shape => (stone, seed) => {
  const high = whole ? STANDING : BROKEN;
  const taper = 0.045;
  const wide = 0.82;
  const deep = 0.5;
  const planes: Plane[] = [{ normal: [0, -1, 0], away: 0.6 }];
  for (
    const [x, z, away] of [
      [1, 0, wide],
      [-1, 0, wide],
      [0, 1, deep],
      [0, -1, deep],
      [0.7, 0.7, 0.86],
      [-0.7, 0.7, 0.85],
      [0.7, -0.7, 0.8],
      [-0.7, -0.7, 0.83],
    ]
  ) {
    const normal = unit([x, taper, z]);
    planes.push({ normal, away });
  }
  if (whole) planes.push(
    { normal: unit([0.32, 1, 0.1]), away: high * 0.95 }, { normal: unit([-0.75, 1, -0.1]), away: high * 0.83 },
  );
  else planes.push(...breaks(high, seed));
  stone.cut(planes, still, PALE);
  stone.block([1.02, 0.24, 0.72], seed, placed([0, 0.02, 0]), DEEP);
  const lean = (y: number) => deep - y * taper;
  if (whole) stone.mark(0.52, ([x, y, z]) => [x, 4 + y, lean(4 + y) + z], RELIEF);
  else {
    const turn = seed * 2.1;
    stone.cut(
      [...planes.slice(1, 9), { normal: [0, -1, 0], away: 0.7 }, ...breaks(1.1, seed + 2)],
      placed([Math.cos(turn) * 1.7, 0.4, Math.sin(turn) * 1.3], turn, 1.45),
      DEEP,
    );
  }
};

/** Four legs that carry a carved shaft, and on that a bowl of iron and bronze. */
const tower: Shape = (stone, seed) => {
  const random = randomFrom(seed);
  stone.turned(
    [[1.72, -0.4], [1.72, 0.17], [1.67, 0.22], [1.42, 0.22], [1.42, 0.4], [1.37, 0.45], [0, 0.45]], 24, still, DEEP,
  );
  for (let leg = 0; leg < 4; leg++) {
    const turn = Math.PI / 4 + (leg * Math.PI) / 2;
    for (let i = 0; i < 4; i++) {
      // Each block a little further in than the one under it.
      const far = 1.08 - i * 0.05;
      const slip = (random() - 0.5) * 0.05;
      const place = placed([Math.sin(turn) * far, 0.82 + i * 0.74, Math.cos(turn) * far], turn + slip);
      stone.block([0.29 - i * 0.008, 0.37, 0.27], seed + leg * 5 + i, place, (i + leg) % 2 ? PALE : DEEP);
    }
    // A stone that leans in from each leg, so that the openings are pointed.
    for (const side of [-1, 1]) {
      const beside = turn + side * 0.38;
      const place = placed([Math.sin(beside) * 0.95, 3.2, Math.cos(beside) * 0.95], beside - Math.PI / 2);
      stone.block([0.17, 0.24, 0.24], seed + leg * 2 + side + 40, place, PALE);
    }
  }
  const eight = placed([0, 0, 0], Math.PI / 8);
  stone.prism({ sides: 8, radius: 1.24, low: 3.42, high: 3.8, place: eight, finish: PALE });
  stone.prism({ sides: 8, radius: 1.1, low: 3.8, high: 3.95, place: eight, finish: DEEP });
  const courses = 4;
  for (let i = 0; i < courses; i++) {
    const low = 3.95 + i * 0.78;
    const place = placed([0, 0, 0], Math.PI / 8 + (random() - 0.5) * 0.03);
    stone.prism(
      {
        sides: 8,
        radius: 1.06 - low * 0.03 + 0.1,
        low,
        high: low + 0.77,
        taper: 0.03,
        place,
        finish: i % 2 ? DEEP : PALE,
        tone: 0.95 + random() * 0.12,
      }
    );
  }
  for (let side = 0; side < 4; side++) {
    const turn = (side * Math.PI) / 2;
    const on = placed([0, 0, 0], turn);
    stone.mark(0.52, ([x, y, z]) => on([x, 5.62 + y, 0.985 - y * 0.03 + z]), RELIEF);
  }
  stone.turned([[0.92, 7.06], [1.02, 7.1], [1.02, 7.2], [0.92, 7.24]], 20, still, BRONZE);
  stone.prism({ sides: 8, radius: 1.16, low: 7.22, high: 7.45, place: eight, finish: PALE });
  // The bowl, held up by six claws.
  stone.turned([[0.5, 7.45], [0.42, 7.6], [0.62, 7.72], [1.05, 8.12], [1.24, 8.5]], 20, still, IRON);
  stone.turned(
    [[1.24, 8.44], [1.34, 8.47], [1.36, 8.64], [1.28, BOWL_TOP], [1.16, BOWL_TOP - 0.02], [1.1, 8.5]],
    20,
    still,
    BRONZE,
  );
  stone.turned([[1.1, 8.5], [0.7, 8.42], [0, 8.52]], 12, still, { colour: 0x2f2a28, moss: 0 });
  for (let i = 0; i < 6; i++) {
    const turn = (i / 6) * Math.PI * 2;
    const arm: readonly Point[] = [[0, 7.44, 0.98], [0, 7.8, 1.26], [0, 8.25, 1.4], [0, 8.86, 1.36], [0, 9.06, 1.5]];
    for (let k = 1; k < arm.length; k++) {
      const [a, b] = [arm[k - 1], arm[k]];
      const wide = 0.07 - k * 0.008;
      const at = placed([0, 0, 0], turn);
      const ring = ([, y, z]: Point): Point[] => [
        [-wide, y, z + wide], [wide, y, z + wide], [wide, y, z - wide], [-wide, y, z - wide],
      ].map(([px, py, pz]) => at([px, py, pz]));
      const [low, high] = [ring(a), ring(b)];
      for (let side = 0; side < 4; side++) {
        const next = (side + 1) % 4;
        stone.face([low[side], low[next], high[next], high[side]], IRON);
      }
    }
  }
};

const SHAPES = {
  boulder, slab, pebbles, log, column, stump, arch, wall, tower,
  standing: standing(true),
  broken: standing(false),
};
export type StoneKind = keyof typeof SHAPES;

export function shapeOf(kind: StoneKind, seed: number) {
  const stone = new Masonry();
  SHAPES[kind](stone, seed);
  return stone.build();
}
