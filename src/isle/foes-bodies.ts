/** The creatures' bodies, piece by piece. All face north (-z). Metres. */
import { mix, noise, randomFrom, smooth } from '../jet/noise';
import {
  block,
  both,
  coat,
  cut,
  egg,
  hanging,
  join,
  limb,
  placed,
  ring,
  vine,
  worked,
  type Piece,
  type Point,
  type Solid,
} from './cast-sculpt';

const { abs, atan2, cos, hypot, max, PI, sin, sqrt } = Math;
const TURN = PI * 2;

/** `extra` is how much light of its own a piece has. */
const EYE = 1;

const blend = (one: number, two: number, share: number) => {
  let mixed = 0;
  for (const shift of [16, 8, 0]) mixed |= Math.round(mix((one >> shift) & 255, (two >> shift) & 255, share)) << shift;
  return mixed;
};

// Bramble

/** Of each pair the left one comes first. The legs are front left, front right, back left and back right. */
export const BRAMBLE = { chest: 0, hips: 1, head: 2, jaw: 3, tail: 4, thigh: 7, shin: 11 } as const;
export const BRAMBLE_REST: Point[] = [
  [0, 0.56, -0.16],
  [0, 0.56, 0.18],
  [0, 0.66, -0.4],
  [0, 0.6, -0.44],
  [0, 0.62, 0.42],
  [0, 0.72, 0.6],
  [0, 0.86, 0.74],
  ...[-0.17, 0.32].flatMap((z) => [-1, 1].map((side): Point => [side * 0.2, 0.52, z])),
  ...[-0.17, 0.32].flatMap((z) => [-1, 1].map((side): Point => [side * 0.2, 0.27, z])),
];

function bramble(): Piece[] {
  const [dark, moss, wood, thorn, leaf, pod, bloom] = [
    0x33502e, 0x5d7a34, 0x57394a, 0xe0c88c, 0x86b23c, 0x93405f, 0xe0528c,
  ];
  const { chest, hips, head, jaw, tail } = BRAMBLE;
  const spine = (_x: number, _y: number, z: number) => [chest, hips, smooth(-0.12, 0.16, z)] as const;
  /** How thick the body is along its length. */
  const girth = (z: number) => 0.255 * sqrt(max(0, 1 - ((z - 0.02) / 0.47) ** 2)) * (z < 0 ? 1.06 : 0.94);
  const around = (z: number, angle: number, off = 0): Point => {
    const r = girth(z) + off;
    return [cos(angle) * r, 0.57 + sin(angle) * r * 0.92, z];
  };
  const wound = (start: number, turns: number, thick: number) =>
    vine(
      Array.from({ length: 9 }, (_, i) => {
        const t = i / 8;
        return [
          ...around(mix(-0.41, 0.42, t), start + t * turns, -0.012),
          thick * (0.65 + 0.35 * sin(t * PI)),
        ] as const;
      }),
      0.012,
    );
  const pieces: Piece[] = [
    { solid: egg([0, 0.57, 0.01], [0.225, 0.21, 0.42]), colour: 0x2a3a28, skin: spine, step: 0.05, company: 1 },
    ...[0, 1, 2, 3, 4, 5].map((i): Piece => ({
      solid: wound(i * (TURN / 6), i % 2 ? 2.7 : -2.1, i % 2 ? 0.052 : 0.06),
      colour: [dark, wood, moss][i % 3],
      skin: spine,
      step: 0.034,
      company: 1,
    })),
    // The pod: two shells that open, with sepals behind them like a ruff.
    {
      solid: worked(
        both(
          egg([0, 0.7, -0.57], [0.185, 0.17, 0.235]),
          { low: [-1, 0.63, -2], high: [1, 1, 1], away: (_x, y, z) => 0.665 + (z + 0.57) * 0.12 - y },
          0.02,
        ),
        0.012,
        (x, y, z) => cos(atan2(x, y - 0.66) * 8) * 0.009 * smooth(-0.8, -0.5, z),
      ),
      colour: (_x, y, z) => blend(pod, 0x5c2a4a, smooth(0.82, 0.68, y) * smooth(-0.8, -0.45, z)),
      skin: head,
      step: 0.03,
      company: 1,
    },
    {
      solid: both(
        egg([0, 0.68, -0.55], [0.168, 0.135, 0.215]),
        { low: [-1, 0, -2], high: [1, 0.68, 1], away: (_x, y, z) => y - 0.65 - (z + 0.57) * 0.12 },
        0.02,
      ),
      colour: 0x6a2f4e,
      skin: jaw,
      step: 0.03,
      company: 1,
    },
    // Teeth are thorns too.
    ...[jaw, head].map((bone, up): Piece => ({
      solid: join(
        0,
        ...[-0.11, -0.04, 0.04, 0.11].map((x) => {
          const z = -0.76 + x * x * 4.5;
          return limb([x, up ? 0.665 : 0.63, z], [x * 1.05, up ? 0.595 : 0.705, z - 0.02], 0.017, 0.004);
        }),
      ),
      colour: thorn,
      skin: bone,
      step: 0.016,
    })),
    ...[-1, 1].flatMap((side): Piece[] => [
      {
        solid: placed(
          egg([0, 0, 0], [0.026, 0.04, 0.056]),
          [side * 0.14, 0.755, -0.64],
          [0.3, side * 0.42, side * 0.45],
        ),
        colour: 0xffa91f,
        skin: head,
        step: 0.016,
        extra: EYE,
      },
      {
        solid: placed(
          egg([0, 0, 0], [0.012, 0.032, 0.013]),
          [side * 0.158, 0.757, -0.662],
          [0.3, side * 0.42, side * 0.45],
        ),
        colour: 0x1c0d10,
        skin: head,
        step: 0.012,
      },
      // A heavy brow.
      {
        solid: limb([side * 0.06, 0.802, -0.72], [side * 0.18, 0.84, -0.56], 0.026, 0.02),
        colour: wood,
        skin: head,
        step: 0.022,
      },
    ]),
    ...Array.from({ length: 9 }, (_, i): Piece => {
      const angle = ((i + 0.5) / 9) * PI * 1.5 - PI * 0.25;
      const [c, s] = [cos(angle), sin(angle)];
      const long = 0.17 + (i % 2) * 0.07;
      const blade = join(
        0.03,
        egg([0, long * 0.5, 0], [0.052, long * 0.55, 0.014]),
        limb([0, 0, 0], [0, long * 1.15, 0.02], 0.02, 0.006),
      );
      return {
        solid: placed(blade, [c * 0.12, 0.69 + s * 0.11, -0.4], [0.75, 0, angle - PI / 2]),
        colour: i % 2 ? leaf : moss,
        skin: head,
        step: 0.026,
      };
    }),
    // The tail ends in a thistle.
    {
      solid: vine(
        [
          [0, 0.6, 0.36, 0.055],
          [0, 0.64, 0.46, 0.045],
          [0, 0.72, 0.6, 0.036],
          [0, 0.86, 0.74, 0.028],
          [0, 0.95, 0.78, 0.03],
        ],
        0.02,
      ),
      colour: moss,
      skin: (_x, y, z) =>
        z < 0.55 ? [tail, tail + 1, smooth(0.45, 0.55, z)] : [tail + 1, tail + 2, smooth(0.76, 0.84, y)],
      step: 0.03,
    },
    { solid: egg([0, 0.97, 0.79], [0.07, 0.065, 0.07]), colour: leaf, skin: tail + 2, step: 0.026 },
    {
      solid: join(
        0.012,
        ...Array.from({ length: 11 }, (_, i) => {
          const a = i * 2.4;
          const r = sqrt(i / 11) * 0.12;
          return limb(
            [cos(a) * r * 0.4, 0.99, 0.79 + sin(a) * r * 0.4],
            [cos(a) * r, 1.13 - r * 0.4, 0.8 + sin(a) * r],
            0.022,
            0.012,
          );
        }),
      ),
      colour: bloom,
      skin: tail + 2,
      step: 0.022,
    },
  ];
  // Long thorns along the back and the flanks.
  const spikes = (z0: number, z1: number, count: number) =>
    join(
      0,
      ...Array.from({ length: count }, (_, i) => {
        const angle = PI / 2 + ((i % 3) - 1) * 0.75 + (i % 2) * 0.2;
        const z = mix(z0, z1, i / (count - 1));
        const [root, tip] = [around(z, angle, 0), around(z, angle, 0.13 + (i % 3 === 1 ? 0.07 : 0))];
        return limb(root, [tip[0], tip[1], tip[2] + 0.07], 0.03, 0.004);
      }),
    );
  pieces.push(
    { solid: spikes(-0.3, 0.0, 7), colour: thorn, skin: chest, step: 0.022 },
    { solid: spikes(0.05, 0.34, 7), colour: thorn, skin: hips, step: 0.022 },
  );
  for (const [pair, z] of [
    [0, -0.17],
    [2, 0.32],
  ] as const) {
    const [thigh, shin] = [BRAMBLE.thigh + pair + 1, BRAMBLE.shin + pair + 1];
    pieces.push(
      {
        solid: join(
          0.03,
          limb([0.2, 0.53, z], [0.2, 0.27, z], 0.082, 0.045),
          limb([0.16, 0.56, z + 0.05], [0.22, 0.36, z - 0.03], 0.05, 0.03),
        ),
        colour: pair ? wood : dark,
        skin: thigh,
        step: 0.032,
        twin: true,
      },
      {
        solid: join(
          0.015,
          limb([0.2, 0.27, z], [0.2, 0.05, z], 0.046, 0.034),
          ...[-0.045, 0, 0.045].map((x) =>
            limb([0.2, 0.05, z], [0.2 + x, 0.018, z - 0.09 + abs(x) * 0.5], 0.026, 0.01),
          ),
        ),
        colour: moss,
        skin: shin,
        step: 0.025,
        twin: true,
      },
      {
        solid: limb([0.22, 0.3, z + 0.01], [0.25, 0.36, z + 0.13], 0.024, 0.004),
        colour: thorn,
        skin: shin,
        step: 0.02,
        twin: true,
      },
    );
  }
  return pieces;
}

// Lantern

export const RIBBONS = 6;
export const RIBBON_LINKS = 4;
export const LINK_LONG = 0.34;
export const LANTERN = { bell: 0, cap: 1, ribbon: 2 } as const;
const ribbonAt = (i: number): Point => {
  const angle = ((i + 0.5) / RIBBONS) * TURN;
  return [cos(angle) * 0.19, -0.38, sin(angle) * 0.19];
};
export const LANTERN_REST: Point[] = [
  [0, 0, 0],
  [0, 0.33, 0],
  ...Array.from({ length: RIBBONS * RIBBON_LINKS }, (_, i): Point => {
    const [x, y, z] = ribbonAt(Math.floor(i / RIBBON_LINKS));
    return [x, y - (i % RIBBON_LINKS) * LINK_LONG, z];
  }),
];

function lantern(): Piece[] {
  const [paper, warm, coral, plum, teal, tip] = [0xffd27a, 0xf99a3c, 0xd9482f, 0x4c2f55, 0x2f9c96, 0xbfe6cf];
  /** Widest above its middle, as a jellyfish is. */
  const wide = (y: number) => 0.13 + 0.33 * sqrt(max(0, 1 - ((y - 0.08) / (y > 0.08 ? 0.31 : 0.52)) ** 2));
  // Paper that is drawn in at each hoop.
  const hoops = (y: number) => abs(sin((y + 0.36) * (PI / 0.125)));
  const bell: Solid = {
    low: [-0.55, -0.38, -0.55],
    high: [0.55, 0.38, 0.55],
    away: (x, y, z) => {
      const scallop = abs(cos(atan2(x, z) * 6)) * 0.022;
      return max((hypot(x, z) - wide(y) - hoops(y) * 0.02 - scallop) * 0.72, abs(y) - 0.37);
    },
  };
  const face = (side: number) =>
    placed(egg([0, 0, 0], [0.05, 0.072, 0.03]), [side * 0.15, 0.02, -0.455], [0, side * 0.32, side * -0.2]);
  return [
    {
      solid: bell,
      colour: (_x, y) =>
        blend(
          blend(paper, warm, smooth(0.02, 0.18, abs(y + 0.02))),
          coral,
          max(smooth(0.12, 0.34, abs(y + 0.02)), hoops(y) < 0.3 ? 0.55 : 0),
        ),
      skin: LANTERN.bell,
      step: 0.036,
      extra: 0.42,
    },
    {
      solid: join(
        0.02,
        ring([0, 0.37, 0], 0.15, 0.15, 0.045, 0.035),
        egg([0, 0.41, 0], [0.16, 0.07, 0.16]),
        limb([0, 0.42, 0], [0, 0.52, 0], 0.05, 0.03),
      ),
      colour: plum,
      skin: LANTERN.cap,
      step: 0.032,
    },
    // A crook that it might hang by, and a knot of cord.
    {
      solid: vine(
        [
          [0, 0.5, 0, 0.026],
          [0.01, 0.62, 0, 0.024],
          [0.07, 0.7, 0, 0.022],
          [0.14, 0.68, 0, 0.02],
          [0.16, 0.6, 0, 0.017],
        ],
        0.01,
      ),
      colour: plum,
      skin: LANTERN.cap,
      step: 0.024,
    },
    {
      solid: join(
        0.02,
        egg([0.16, 0.56, 0], [0.034, 0.034, 0.034]),
        limb([0.16, 0.53, 0], [0.17, 0.43, 0], 0.02, 0.034),
      ),
      colour: 0xd8433a,
      skin: LANTERN.cap,
      step: 0.024,
    },
    {
      solid: join(
        0.015,
        ring([0, -0.37, 0], 0.17, 0.17, 0.035, 0.03),
        ...Array.from({ length: 8 }, (_, i) => {
          const a = (i / 8) * TURN;
          return egg([cos(a) * 0.2, -0.4, sin(a) * 0.2], [0.062, 0.075, 0.062]);
        }),
      ),
      colour: plum,
      skin: LANTERN.bell,
      step: 0.032,
    },
    { solid: egg([0, -0.43, 0], [0.11, 0.12, 0.11]), colour: 0xffd070, skin: LANTERN.bell, step: 0.04, extra: 1.1 },
    ...[-1, 1].map((side): Piece => ({ solid: face(side), colour: 0x3a1f33, skin: LANTERN.bell, step: 0.022 })),
    ...[-1, 1].map((side): Piece => ({
      solid: egg([side * 0.165, 0.05, -0.483], [0.014, 0.018, 0.01]),
      colour: 0xfff6dc,
      skin: LANTERN.bell,
      step: 0.012,
      extra: 0.8,
    })),
    ...Array.from({ length: RIBBONS }, (_, i): Piece => {
      const first = LANTERN.ribbon + i * RIBBON_LINKS;
      const [x, y, z] = ribbonAt(i);
      const long = LINK_LONG * RIBBON_LINKS * (i % 2 ? 0.98 : 0.8);
      const strip = both(
        block([0, -long / 2, 0], [0.11, long / 2, 0.013], 0.012),
        {
          low: [-1, -9, -1],
          high: [1, 1, 1],
          away: (px, py) => abs(px) - 0.06 - 0.026 * sin(py * 9 + i) - 0.02 * smooth(0, -long, py),
        },
        0.006,
      );
      const joints = Array.from({ length: RIBBON_LINKS - 1 }, (_n, k) => y - (k + 1) * LINK_LONG);
      const down = hanging(
        Array.from({ length: RIBBON_LINKS }, (_n, k) => first + k),
        joints,
        0.11,
      );
      return {
        solid: placed(strip, [x, y, z], [0, -((i + 0.5) / RIBBONS) * TURN + PI / 2, 0]),
        colour: (_x, py) => blend(i % 2 ? teal : coral, i % 2 ? tip : paper, smooth(y - long * 0.55, y - long, py)),
        skin: down,
        step: 0.032,
        extra: 0.1,
      };
    }),
  ];
}

// Cairns

export const CAIRN = {
  hips: 0,
  belly: 1,
  chest: 2,
  head: 3,
  crest: 4,
  arm: 5,
  forearm: 7,
  leg: 9,
  foot: 11,
  rock: 13,
} as const;

export interface Golem {
  rest: Point[];
  /** Metres from shoulder to elbow and on to the fist, and from hip to knee and on to the ankle. */
  arm: readonly [number, number];
  leg: readonly [number, number];
}

function golem(
  points: Record<
    'hips' | 'belly' | 'chest' | 'head' | 'crest' | 'shoulder' | 'elbow' | 'fist' | 'hip' | 'knee' | 'ankle',
    Point
  >,
): Golem {
  const { shoulder, elbow, fist, hip, knee, ankle } = points;
  const pair = ([x, y, z]: Point): Point[] => [
    [-x, y, z],
    [x, y, z],
  ];
  return {
    rest: [
      points.hips,
      points.belly,
      points.chest,
      points.head,
      points.crest,
      ...pair(shoulder),
      ...pair(elbow),
      ...pair(hip),
      ...pair(knee),
      [0, 0, 0],
    ],
    arm: [shoulder[1] - elbow[1], elbow[1] - fist[1]],
    leg: [hip[1] - knee[1], knee[1] - ankle[1]],
  };
}

export const CAIRN_BODY = golem({
  hips: [0, 0.95, 0],
  belly: [0, 1.2, 0],
  chest: [0, 1.55, 0],
  head: [0, 2.2, -0.16],
  crest: [0, 2.62, -0.12],
  shoulder: [0.74, 1.98, 0],
  elbow: [0.74, 1.36, 0],
  fist: [0.74, 0.78, 0],
  hip: [0.33, 0.86, 0],
  knee: [0.33, 0.48, 0],
  ankle: [0.33, 0.14, 0],
});
export const WARDEN_BODY = golem({
  hips: [0, 2.5, 0],
  belly: [0, 3.1, 0],
  chest: [0, 4.1, 0],
  head: [0, 5.35, -0.95],
  crest: [0, 6.2, -0.9],
  shoulder: [2.05, 5.2, 0],
  elbow: [2.05, 3.5, 0],
  fist: [2.05, 1.9, 0],
  hip: [1, 2.3, 0],
  knee: [1, 1.3, 0],
  ankle: [1, 0.35, 0],
});

const [STONE, STONE_DARK, STONE_WARM, MOSS, MOSS_LIGHT] = [0xb0a68e, 0x7d766a, 0xc4b28c, 0x6f8b34, 0x96ab45];

/** A stone with broad, worn faces. */
function stone(at: Point, radii: Point, seed: number, faces = 14): Solid {
  const random = randomFrom(seed);
  const small = Math.min(...radii);
  const planes = Array.from({ length: faces }, (_, i) => {
    const up = 1 - ((i + 0.5) / faces) * 2;
    const flat = sqrt(1 - up * up);
    const angle = i * 2.4 + random() * 0.8;
    return [cos(angle) * flat, up, sin(angle) * flat, 0.7 + random() * 0.2];
  });
  const [cx, cy, cz] = at;
  return {
    low: [cx - radii[0], cy - radii[1], cz - radii[2]],
    high: [cx + radii[0], cy + radii[1], cz + radii[2]],
    away(x, y, z) {
      const [u, v, w] = [(x - cx) / radii[0], (y - cy) / radii[1], (z - cz) / radii[2]];
      let far = hypot(u, v, w) - 0.98;
      for (const [nx, ny, nz, off] of planes) {
        const side = u * nx + v * ny + w * nz - off;
        const h = max(0.055 - abs(far - side), 0);
        far = max(far, side) + (h * h) / 0.22;
      }
      return far * small;
    },
  };
}

/** Moss lies on top of the stones, and lichen in patches. */
const mossy =
  (cy: number, tall: number, seed: number, amount = 0.5, base = STONE) =>
  (x: number, y: number, z: number) => {
    const patch = noise((x * 2.1) / tall + 40 + seed, (z * 2.1) / tall + y / tall + 40, 256, 256);
    const top = (y - cy) / tall + patch * 0.55;
    const bare = blend(
      blend(base, STONE_DARK, smooth(0.1, -0.7, (y - cy) / tall)),
      STONE_WARM,
      smooth(0.15, 0.4, noise((x * 3) / tall + 9, ((y + z) * 3) / tall + seed, 256, 256)) * 0.7,
    );
    if (top < 1 - amount) return bare;
    return top < 1.12 - amount ? MOSS : MOSS_LIGHT;
  };

function stones(step: number, company: number) {
  return (
    bone: number,
    at: Point,
    radii: Point,
    seed: number,
    { moss = 0.5, base = STONE, twin = false } = {},
  ): Piece => ({
    solid: stone(at, radii, seed),
    colour: mossy(at[1], radii[1], seed, moss, base),
    skin: bone,
    step,
    company,
    twin,
  });
}

/** A head with one deep slit across it, and light far inside. */
const face = (
  bone: number,
  head: Solid,
  colour: Piece['colour'],
  [x, y, z]: Point,
  tall: number,
  step: number,
): Piece[] => {
  const slit = (half: Point, back: number, round: number) =>
    placed(
      block([0, 0, 0], half.map((value) => value * tall) as unknown as Point, round * tall),
      [x, y, z + back * tall],
      [0.05, 0, 0.05],
    );
  return [
    { solid: cut(head, slit([0.235, 0.062, 0.13], 0, 0.045), 0.02 * tall), colour, skin: bone, step, company: 1 },
    { solid: slit([0.22, 0.056, 0.02], 0.12, 0.015), colour: 0x2a2526, skin: bone, step: step * 0.7 },
    { solid: slit([0.165, 0.024, 0.02], 0.1, 0.018), colour: 0xffd78a, skin: bone, step: step * 0.45, extra: EYE },
  ];
};

function cairn(): Piece[] {
  const lay = stones(0.068, 1);
  const { hips, belly, chest, head, crest, arm, forearm, leg, foot, rock } = CAIRN;
  return [
    lay(hips, [0, 0.92, 0.02], [0.46, 0.24, 0.38], 3, { moss: 0.1 }),
    lay(belly, [0.03, 1.25, 0], [0.56, 0.25, 0.44], 8, { base: STONE_WARM, moss: 0.25 }),
    lay(chest, [0, 1.78, 0.02], [0.82, 0.42, 0.55], 21, { moss: 0.75 }),
    lay(chest, [-0.5, 2.14, 0.08], [0.28, 0.17, 0.26], 5, { moss: 0.9 }),
    ...face(
      head,
      stone([0, 2.38, -0.16], [0.38, 0.29, 0.36], 14),
      mossy(2.38, 0.29, 14, 0.45, STONE_WARM),
      [0, 2.36, -0.5],
      1,
      0.056,
    ),
    // Someone's little cairn is still on its head.
    lay(crest, [0.02, 2.7, -0.13], [0.22, 0.09, 0.2], 31, { moss: 0.3 }),
    lay(crest, [-0.02, 2.84, -0.12], [0.14, 0.07, 0.13], 33, { base: STONE_WARM, moss: 0.1 }),
    lay(crest, [0.02, 2.95, -0.13], [0.08, 0.055, 0.08], 35, { moss: 0 }),
    lay(arm + 1, [0.76, 1.98, 0], [0.3, 0.27, 0.3], 41, { moss: 0.8, twin: true }),
    lay(arm + 1, [0.76, 1.6, 0], [0.2, 0.24, 0.2], 44, { moss: 0.1, twin: true }),
    lay(forearm + 1, [0.75, 1.32, 0], [0.15, 0.13, 0.15], 47, { moss: 0, base: STONE_DARK, twin: true }),
    lay(forearm + 1, [0.77, 0.88, -0.01], [0.31, 0.42, 0.3], 52, { moss: 0.4, base: STONE_WARM, twin: true }),
    lay(leg + 1, [0.33, 0.62, 0], [0.2, 0.25, 0.2], 61, { moss: 0, twin: true }),
    lay(foot + 1, [0.33, 0.4, 0], [0.15, 0.13, 0.15], 63, { moss: 0, base: STONE_DARK, twin: true }),
    lay(foot + 1, [0.34, 0.17, -0.07], [0.27, 0.19, 0.34], 66, { moss: 0.3, twin: true }),
    lay(rock, [0, 0, 0], [0.5, 0.46, 0.48], 71, { moss: 0.2 }),
  ];
}

function warden(): Piece[] {
  const lay = stones(0.15, 1);
  const { hips, belly, chest, head, crest, arm, forearm, leg, foot, rock } = CAIRN;
  /** The arch that it carries: cut blocks round a half circle, and some have fallen out. */
  const arch: Piece[] = [];
  const [cy, r] = [4.75, 2.35];
  for (let i = 0; i < 11; i++) {
    if (i === 7 || i === 8) continue;
    const angle = PI * (-0.03 + (i / 10) * 1.06);
    const key = i === 5;
    const at: Point = [cos(angle) * r, cy + sin(angle) * r * 1.02, 0.28];
    const cutStone = worked(
      placed(block([0, 0, 0], [key ? 0.52 : 0.44, 0.33, key ? 0.72 : 0.6], 0.09), at, [0, 0, angle]),
      0.05,
      (x, y, z) => noise(x * 1.3 + 30, y * 1.3 + z + 30, 256, 256) * 0.05,
    );
    arch.push({
      solid: cutStone,
      colour: mossy(at[1] - 0.1, 0.6, i, sin(angle) > 0.5 ? 0.72 : 0.2, 0xbdb39c),
      skin: chest,
      step: 0.14,
      company: 1,
    });
  }
  // A course of carved rings goes round the inside.
  arch.push({
    solid: both(
      coat(placed(ring([0, 0, 0], 1.83, 1.83, 0.1, 0.42), [0, cy, 0.28], [PI / 2, 0, 0]), -1, 0),
      {
        low: [-3, 4.4, -1],
        high: [3, 8, 2],
        away: (x, y) => max(4.5 - y, atan2(y - cy, x) > 1.95 && atan2(y - cy, x) < 2.75 ? 0.1 : -1),
      },
      0.02,
    ),
    colour: 0x8d8674,
    skin: chest,
    step: 0.12,
    company: 1,
  });
  const pine = [0, 1, 2, 3].map((i): Piece => {
    const [foot2, wide] = [6.1 + i * 0.62, 1.0 - i * 0.2];
    return {
      solid: worked(
        {
          low: [0.95 - wide, foot2 - 0.1, 0.55 - wide],
          high: [0.95 + wide, foot2 + 1.15, 0.55 + wide],
          away: (x, y, z) =>
            max(
              (hypot(x - 0.95, z - 0.55) - (wide * (foot2 + 1.1 - y)) / 1.1) * 0.7,
              foot2 - y + hypot(x - 0.95, z - 0.55) * -0.12,
            ),
        },
        0.09,
        (x, _y, z) => cos(atan2(x - 0.95, z - 0.55) * 7 + i) * 0.08,
      ),
      colour: (_x, y) => blend(0x2f5a34, 0x6d9440, smooth(foot2 + 0.1, foot2 + 0.9, y) * 0.6 + i * 0.1),
      skin: chest,
      step: 0.13,
    };
  });
  return [
    lay(hips, [0, 2.45, 0.05], [1.6, 0.68, 1.15], 3, { moss: 0.1 }),
    lay(belly, [0.08, 3.3, 0], [1.8, 0.74, 1.3], 8, { base: STONE_WARM, moss: 0.25 }),
    lay(chest, [0, 4.6, 0.1], [2.2, 1.1, 1.45], 21, { moss: 0.7 }),
    ...arch,
    ...pine,
    {
      solid: vine([
        [0.95, 5.2, 0.55, 0.2],
        [0.98, 6.2, 0.55, 0.13],
        [0.95, 8.4, 0.55, 0.03],
      ]),
      colour: 0x6b4a34,
      skin: chest,
      step: 0.13,
    },
    ...face(
      head,
      stone([0, 5.55, -1.0], [0.96, 0.74, 0.88], 14),
      mossy(5.55, 0.74, 14, 0.4, STONE_WARM),
      [0, 5.48, -1.82],
      2.5,
      0.12,
    ),
    lay(crest, [0.05, 6.3, -0.95], [0.55, 0.2, 0.5], 31, { moss: 0.5 }),
    lay(arm + 1, [2.12, 5.25, 0], [0.85, 0.72, 0.8], 41, { moss: 0.75, twin: true }),
    lay(arm + 1, [2.1, 4.25, 0], [0.55, 0.68, 0.55], 44, { moss: 0.1, twin: true }),
    lay(forearm + 1, [2.08, 3.42, 0], [0.42, 0.36, 0.42], 47, { moss: 0, base: STONE_DARK, twin: true }),
    lay(forearm + 1, [2.12, 2.25, -0.03], [0.82, 1.12, 0.8], 52, { moss: 0.4, base: STONE_WARM, twin: true }),
    lay(leg + 1, [1.0, 1.72, 0], [0.78, 0.74, 0.76], 61, { moss: 0, twin: true }),
    lay(foot + 1, [1.0, 1.1, 0], [0.55, 0.4, 0.55], 63, { moss: 0, base: STONE_DARK, twin: true }),
    lay(foot + 1, [1.05, 0.46, -0.2], [0.95, 0.56, 1.15], 66, { moss: 0.3, twin: true }),
    lay(rock, [0, 0, 0], [0.62, 0.58, 0.6], 71, { moss: 0.2 }),
  ];
}

/** The boulder on its own, for when it flies. It is about 1 across. */
export const boulderPiece = (): Piece => stones(0.075, 1)(0, [0, 0, 0], [0.5, 0.46, 0.48], 71, { moss: 0.2 });

export const foePieces = { bramble, lantern, cairn, warden };
