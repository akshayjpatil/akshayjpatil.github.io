/** The shapes of trees and bushes: big soft masses of leaves, layered pines, and trunks with flared roots. */
import { BufferAttribute, BufferGeometry, IcosahedronGeometry } from 'three/webgpu';
import { mix, noise, randomFrom, smooth } from '../jet/noise';

type Point = readonly [x: number, y: number, z: number];

/** What a corner is of: a card with leaves cut out of it, a solid mass of leaves behind those, or wood. */
const PART = { card: 0, mass: 0.5, wood: 1 };

/** A round mass of leaves. */
interface Mass {
  at: Point;
  radius: number;
}

interface Knot {
  at: Point;
  radius: number;
}

/** Collects the triangles of one plant, in metres, standing on the ground at 0, 0, 0. */
class Plant {
  private points: number[] = [];
  private normals: number[] = [];
  /** How far a corner is from its card's middle, right and up as the eye sees it, and its place in the picture. */
  private leaves: number[] = [];
  /** How light it is, and what it is of. */
  private tones: number[] = [];

  corner(point: Point, normal: Point, tone: number, part: number, leaf: readonly number[] = [0, 0, 0, 0]) {
    const length = Math.hypot(...normal) || 1;
    this.points.push(...point);
    this.normals.push(normal[0] / length, normal[1] / length, normal[2] / length);
    this.leaves.push(...leaf);
    this.tones.push(tone, part);
  }

  /** A card that always faces the eye, so that no crown is ever seen edge-on. */
  card(at: Point, normal: Point, size: number, tone: number, turn: number) {
    const [c, s] = [Math.cos(turn) * size, Math.sin(turn) * size];
    const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(
      ([x, y]) => [x * c - y * s, x * s + y * c, x / 2 + 0.5, y / 2 + 0.5]
    );
    for (const i of [0, 1, 2, 0, 2, 3]) this.corner(at, normal, tone, PART.card, corners[i]);
  }

  /** A round limb through some knots. `flare` spreads the foot into roots. */
  limb(knots: readonly Knot[], sides: number, flare = 0) {
    const ring = ({ at, radius }: Knot, side: number) => {
      const angle = (side / sides) * Math.PI * 2;
      const low = Math.exp(-Math.max(0, at[1]) * 2.6) * flare;
      const reach = radius * (1 + low * (1 + 0.75 * Math.cos(angle * 4 + 0.6)));
      const out: Point = [Math.cos(angle), low * 0.5, Math.sin(angle)];
      return {
        point: [at[0] + out[0] * reach, at[1], at[2] + out[2] * reach] as Point,
        out,
        leaf: [0, 0, side / sides, at[1]],
      };
    };
    for (let i = 1; i < knots.length; i++) {
      for (let side = 0; side < sides; side++) {
        const [a, b] = [ring(knots[i - 1], side), ring(knots[i - 1], side + 1)];
        const [c, d] = [ring(knots[i], side), ring(knots[i], side + 1)];
        for (const { point, out, leaf } of [a, c, b, b, c, d]) {
          this.corner(point, out, mix(0.55, 1, smooth(-0.1, 1.1, point[1])), PART.wood, leaf);
        }
      }
    }
  }

  /**
   * Clothes round masses in leaves. The normals point out of the whole crown as
   * much as out of each mass, so that it takes the sun as a few big shapes.
   */
  crown(masses: readonly Mass[], options: { seed: number; size: number; perMetre: number; core: number }) {
    const { seed, size, perMetre, core } = options;
    const random = randomFrom(seed);
    const lowest = Math.min(...masses.map(({ at, radius }) => at[1] - radius));
    const highest = Math.max(...masses.map(({ at, radius }) => at[1] + radius));
    const heart: Point = [0, mix(lowest, highest, 0.36), 0];
    /** How deep a place is inside the other masses, as a share of their radius: above 0 is inside. */
    const buried = ([x, y, z]: Point, own: Mass) =>
      Math.max(
        -1,
        ...masses
          .filter((mass) => mass !== own)
          .map(({ at, radius }) => 1 - Math.hypot(x - at[0], (y - at[1]) * 1.12, z - at[2]) / radius),
      );
    for (const mass of masses) {
      const { at, radius } = mass;
      const facing = ([x, y, z]: Point): Point => {
        const far = Math.hypot(x - heart[0], y - heart[1], z - heart[2]) || 1;
        const own = Math.hypot(x - at[0], y - at[1], z - at[2]) || 1;
        return [
          ((x - at[0]) / own) * 0.62 + ((x - heart[0]) / far) * 0.5,
          ((y - at[1]) / own) * 0.62 + ((y - heart[1]) / far) * 0.5 + 0.08,
          ((z - at[2]) / own) * 0.62 + ((z - heart[2]) / far) * 0.5,
        ];
      };
      const toneAt = (point: Point) => {
        const high = (point[1] - lowest) / (highest - lowest);
        const own = (point[1] - at[1]) / radius;
        const gap = smooth(-0.38, 0.04, buried(point, mass));
        return Math.max(0.1, 0.36 + high * 0.34 + own * 0.24 - gap * 0.34);
      };
      const ball = new IcosahedronGeometry(1, core).getAttribute('position');
      for (let i = 0; i < ball.count; i++) {
        const [x, y, z] = [ball.getX(i), ball.getY(i), ball.getZ(i)];
        const lump = radius * (0.8 + 0.2 * noise(x * 1.7 + seed, y * 1.7 + z * 1.3 + 30, 256, 256));
        const point: Point = [at[0] + x * lump, at[1] + y * lump * 0.9, at[2] + z * lump];
        this.corner(point, facing(point), toneAt(point) - 0.2, PART.mass);
      }
      const count = Math.round(4 * Math.PI * radius * radius * perMetre);
      for (let i = 0; i < count; i++) {
        const up = 1 - ((i + 0.5) / count) * 2;
        const turn = i * 2.39996 + seed;
        const flat = Math.sqrt(1 - up * up);
        const reach = radius * (0.84 + random() * 0.2);
        const point: Point = [
          at[0] + Math.cos(turn) * flat * reach, at[1] + up * reach * 0.9, at[2] + Math.sin(turn) * flat * reach,
        ];
        const wide = size * (0.8 + random() * 0.45);
        if (buried(point, mass) > 0.22) continue;
        this.card(point, facing(point), wide, toneAt(point) + (random() - 0.5) * 0.14, random() * 7);
      }
    }
  }

  build() {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(this.points), 3));
    geometry.setAttribute('normal', new BufferAttribute(new Float32Array(this.normals), 3));
    geometry.setAttribute('leaf', new BufferAttribute(new Float32Array(this.leaves), 4));
    geometry.setAttribute('tone', new BufferAttribute(new Float32Array(this.tones), 2));
    return geometry;
  }
}

/** An oak 9 m tall: a short, stout trunk that parts into boughs, and a broad crown of heaped masses. */
function oak(seed: number, fine: boolean) {
  const plant = new Plant();
  const random = randomFrom(seed);
  const lean = (random() - 0.5) * 0.7;
  const fork: Point = [lean * 0.5, 2.7, lean * 0.3];
  const trunk = [-0.4, 0, 0.35, 0.9, 1.8, 2.7].map((y): Knot => {
    const bend = Math.sin(y * 1.1) * 0.12;
    return { at: [lean * 0.5 * (y / 2.7) + bend, y, lean * 0.3 * (y / 2.7)], radius: 0.45 * (1 - y * 0.07) };
  });
  plant.limb(fine ? trunk : [trunk[0], trunk[3], trunk[5]], fine ? 12 : 5, 0.85);
  const masses: Mass[] = [
    { at: [lean, 7, 0], radius: 1.95 },
    { at: [lean * 0.7, 5.3, lean], radius: 2.2 },
  ];
  const boughs = 6;
  for (let i = 0; i < boughs; i++) {
    const angle = (i / boughs) * Math.PI * 2 + random() * 0.7 + seed;
    const far = 2 + random() * 0.65;
    const y = 4.15 + random() * 1.7;
    const at: Point = [Math.cos(angle) * far + lean * 0.6, y, Math.sin(angle) * far];
    masses.push({ at, radius: 1.25 + random() * 0.55 });
    if (i % 2 === 0 || fine) {
      const middle: Point = [mix(fork[0], at[0], 0.5), mix(fork[1], at[1], 0.38), mix(fork[2], at[2], 0.5)];
      plant.limb([{ at: fork, radius: 0.27 }, { at: middle, radius: 0.17 }, { at, radius: 0.07 }], fine ? 6 : 3);
    }
  }
  for (let i = 0; i < 2; i++) {
    const angle = seed * 2 + i * 2.6;
    masses.push({ at: [Math.cos(angle) * 1.5, 6.5 + random() * 0.5, Math.sin(angle) * 1.5], radius: 1.35 });
  }
  plant.crown(
    masses, fine ? { seed, size: 0.62, perMetre: 1.7, core: 2 } : { seed, size: 1.05, perMetre: 0.42, core: 1 },
  );
  return plant.build();
}

/** A birch 9 m tall: a slim pale trunk, and an airy crown of small masses that thin out toward the top. */
function birch(seed: number, fine: boolean) {
  const plant = new Plant();
  const random = randomFrom(seed);
  const lean = 0.35 + random() * 0.5;
  const bend = (y: number): Point => [Math.sin(y * 0.36) * lean, y, Math.sin(y * 0.6 + seed) * 0.16];
  const heights = fine ? [-0.4, 0, 0.4, 1.4, 2.8, 4.4, 6.2, 8] : [-0.4, 0.6, 4, 8];
  plant.limb(heights.map((y) => ({ at: bend(y), radius: 0.2 * (1.02 - y / 9) + 0.02 })), fine ? 8 : 4, 0.5);
  const masses: Mass[] = [];
  const count = 9;
  for (let i = 0; i < count; i++) {
    const t = i / (count - 1);
    const y = mix(3.5, 8.3, t);
    const angle = i * 2.4 + seed;
    const far = 1.35 * Math.sin(Math.PI * mix(0.24, 0.97, t)) * (0.75 + random() * 0.4);
    const [x, , z] = bend(y);
    const at: Point = [x + Math.cos(angle) * far, y, z + Math.sin(angle) * far];
    masses.push({ at, radius: mix(1.12, 0.68, t) * (0.85 + random() * 0.3) });
    if (fine) plant.limb([{ at: bend(y - 0.9), radius: 0.07 }, { at, radius: 0.02 }], 4);
  }
  plant.crown(
    masses, fine ? { seed, size: 0.55, perMetre: 2.3, core: 1 } : { seed, size: 0.85, perMetre: 0.75, core: 0 },
  );
  return plant.build();
}

/** A pine 13 m tall: tiers of boughs that droop, long and ragged at the foot and short at the top. */
function pine(seed: number, fine: boolean) {
  const plant = new Plant();
  const random = randomFrom(seed);
  const lean = (random() - 0.5) * 0.6;
  const bend = (y: number): [number, number] => [Math.sin(y * 0.2) * lean, Math.sin(y * 0.13 + 1) * lean * 0.6];
  const heights = fine ? [-0.4, 0, 0.5, 1.6, 6, 12.6] : [-0.4, 1.6, 12];
  plant.limb(
    heights.map((y) => ({ at: [bend(y)[0], y, bend(y)[1]], radius: 0.33 * (1.03 - y / 13) + 0.01 })),
    fine ? 9 : 4,
    0.7,
  );
  const tiers = fine ? 12 : 9;
  for (let k = 0; k < tiers; k++) {
    const t = k / (tiers - 1);
    const foot = mix(1.9, 11.7, t ** 0.92) + (fine ? (random() - 0.5) * 0.35 : 0);
    const [x, z] = bend(foot);
    const long = (0.62 + 3 * (1 - t) ** 0.82) * (fine ? 0.86 + random() * 0.26 : 1.06);
    const boughs = fine ? Math.round(mix(10, 6, t)) : 7;
    const spin = random() * 7;
    // A dark cone behind the needles, so that the sky does not show through the middle.
    const sides = fine ? 7 : 5;
    for (let i = 0; i < sides; i++) {
      const rim = [i, i + 1].map((side): Point => {
        const angle = (side / sides) * Math.PI * 2;
        return [x + Math.cos(angle) * long * 0.46, foot - 0.3, z + Math.sin(angle) * long * 0.46];
      });
      const top: Point = [x, foot + mix(2.2, 1.2, t), z];
      // It faces down, where the sun never is.
      for (const point of [top, rim[1], rim[0]]) plant.corner(point, [0, -1, 0], 0, PART.mass);
    }
    for (let i = 0; i < boughs; i++) {
      const angle = spin + ((i + random() * 0.6) / boughs) * Math.PI * 2;
      const reach = long * (0.74 + random() * 0.42);
      const [c, s] = [Math.cos(angle), Math.sin(angle)];
      const half = reach * (fine ? 0.42 : 0.6) + 0.2;
      const rise = mix(0.16, 0.7, t) * reach;
      const drop = reach * (0.5 + random() * 0.24);
      const root = foot + 0.5 + random() * 0.4;
      const steps = fine ? 3 : 1;
      const at = (along: number, side: number): Point => {
        const far = along * reach + 0.05;
        const y = root + rise * along - drop * along * along * 1.35 - Math.abs(side) * half * (0.3 + along * 0.3);
        return [x + c * far - s * side * half, y, z + s * far + c * side * half];
      };
      for (let j = 0; j < steps; j++) {
        for (const side of [-1, 1]) {
          const [near, far] = [j / steps, (j + 1) / steps];
          const corners: readonly [number, number][] = [[near, 0], [far, 0], [far, side], [near, side]];
          for (const n of side > 0 ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3]) {
            const [along, across] = corners[n];
            const out: Point = [c * 0.8 - s * across * 0.35, 0.55, s * 0.8 + c * across * 0.35];
            plant.corner(
              at(along, across), out, 0.2 + along * 0.52 + t * 0.14, PART.card, [0, 0, along, across / 2 + 0.5],
            );
          }
        }
      }
    }
  }
  return plant.build();
}

/** A bush 1.2 m from its middle to its edge. */
function bush(seed: number, fine: boolean) {
  const plant = new Plant();
  const random = randomFrom(seed);
  const masses: Mass[] = [{ at: [0, 0.62, 0], radius: 0.72 }];
  for (let i = 0; i < 5; i++) {
    const angle = i * 1.26 + random() * 0.6 + seed;
    const far = 0.55 + random() * 0.22;
    masses.push(
      { at: [Math.cos(angle) * far, 0.3 + random() * 0.22, Math.sin(angle) * far], radius: 0.42 + random() * 0.14 }
    );
  }
  plant.crown(masses, fine ? { seed, size: 0.27, perMetre: 9, core: 1 } : { seed, size: 0.42, perMetre: 2.6, core: 0 });
  return plant.build();
}

type Climb = (
  random: () => number, variant: number,
) => { from: number; to: number; at: (along: number, off: number) => [Point, Point] };

/** Where ivy climbs: `at` takes how high it is and how far aside, and gives a place and which way it faces. */
const climbs: Record<'arch' | 'wall' | 'column', Climb> = {
  arch: (random) => {
    const turn = random() * 7;
    return {
      from: 0,
      to: 2.2 + random() * 2.6,
      at: (y, off) => {
        const angle = turn + off * 0.8;
        const out: Point = [Math.cos(angle), 0.25, Math.sin(angle)];
        const square = 0.78 / Math.max(Math.abs(out[0]), Math.abs(out[2]));
        return [[-3 + out[0] * square, y, out[2] * square], out];
      },
    };
  },
  wall: (random, variant) => {
    const side = random() < 0.5 ? -1 : 1;
    // The end that still stands to its full height.
    const root = (variant ? -1 : 1) * (random() < 0.7 ? 1.9 + random() * 0.8 : -1.4 + random() * 0.8);
    const full = root * (variant ? -1 : 1) > 0;
    const top = full ? 2.12 : 1;
    return {
      from: 0,
      to: top + 0.2,
      at: (y, off) => [
        [root + off * 0.7, Math.min(y, top + 0.05), (y > top ? 0.2 : 0.5) * side], [0, y > top ? 1 : 0.3, side],
      ],
    };
  },
  column: (random) => {
    const turn = random() * 7;
    return {
      from: 0.1,
      to: 2 + random() * 2.4,
      at: (y, off) => {
        const angle = turn + y * 0.9 + off;
        return [[Math.cos(angle) * 0.66, y, Math.sin(angle) * 0.66], [Math.cos(angle), 0.25, Math.sin(angle)]];
      },
    };
  },
};

/** Ivy for a ruin of nominal size: thick at the foot, with single stems that reach further up. */
const ivy = (on: keyof typeof climbs) => (seed: number, fine: boolean) => {
  const plant = new Plant();
  const random = randomFrom(seed);
  const stems = on === 'arch' ? 5 : on === 'wall' ? 4 : 2;
  for (let stem = 0; stem < stems; stem++) {
    const { from, to, at } = climbs[on](random, seed % 2);
    const count = Math.round((to - from) * (fine ? 26 : 9));
    let aside = 0;
    for (let i = 0; i < count; i++) {
      const up = i / count;
      aside += (random() - 0.5) * 0.24;
      const [point, out] = at(mix(from, to, up), aside + (random() - 0.5) * (1.3 - up));
      plant.card(point, out, (fine ? 0.17 : 0.3) * (1.25 - up * 0.45), 0.35 + random() * 0.4, random() * 7);
    }
  }
  return plant.build();
};

/** Two shapes of each, seen from nearby and from far off. Ivy goes by the ruin that it is on. */
export const GROWN = { oak, birch, pine, bush, arch: ivy('arch'), wall: ivy('wall'), column: ivy('column') };
export type Species = keyof typeof GROWN;
