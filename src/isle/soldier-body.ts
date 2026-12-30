/**
 * The soldier's body, clothes and rifle, piece by piece, standing straight with
 * arms hanging down. He faces north (-z) and his right hand is at +x. Metres.
 */
import { smooth } from '../jet/noise';
import {
  ball,
  below,
  block,
  board,
  both,
  coat,
  cut,
  egg,
  hanging,
  join,
  limb,
  placed,
  ring,
  swell,
  vine,
  worked,
  type Piece,
  type Point,
  type Skin,
  type Solid,
} from './cast-sculpt';

/** Of each pair this is the left one, and the right one comes after it. */
export const BONE = {
  pelvis: 0,
  spine: 1,
  chest: 2,
  neck: 3,
  head: 4,
  pack: 5,
  thigh: 6,
  /** Turned halfway between the bones above and below, so that a bent joint keeps its bulk. */
  knee: 8,
  shin: 10,
  foot: 12,
  toe: 14,
  arm: 16,
  elbow: 18,
  forearm: 20,
  hand: 22,
  rifle: 24,
  magazine: 25,
  /** Two tails of the scarf, `TAIL` bones each. */
  scarf: 26,
} as const;
export const TAIL = 5;
/** Metres from one bone of a scarf's tail to the next. */
export const LINK = 0.105;

/** The two sides: the left arm and leg are at -x. */
export const SIDES = [-1, 1] as const;

export const JOINT = {
  pelvis: [0, 0.95, 0],
  spine: [0, 1.06, 0.005],
  chest: [0, 1.2, 0.005],
  neck: [0, 1.47, 0.015],
  head: [0, 1.555, 0],
  pack: [0, 1.36, 0.14],
  hip: [0.105, 0.93, 0],
  knee: [0.105, 0.51, 0],
  ankle: [0.105, 0.115, 0],
  toe: [0.105, 0.035, -0.125],
  shoulder: [0.215, 1.405, 0.005],
  elbow: [0.215, 1.13, 0.005],
  wrist: [0.215, 0.885, 0.005],
} as const satisfies Record<string, Point>;

/** On the rifle, whose own middle is where the right hand holds it. It points north. */
export const RIFLE = {
  muzzle: [0, 0.072, -0.6],
  magazine: [0, 0.02, -0.105],
  /** Where the left hand holds the handguard. */
  handguard: [0, 0.035, -0.29],
  /** What goes against the shoulder. */
  butt: [0, 0.055, 0.29],
  sight: [0, 0.135, -0.02],
} as const satisfies Record<string, Point>;

export const REST: Point[] = [];
REST[BONE.pelvis] = JOINT.pelvis;
REST[BONE.spine] = JOINT.spine;
REST[BONE.chest] = JOINT.chest;
REST[BONE.neck] = JOINT.neck;
REST[BONE.head] = JOINT.head;
REST[BONE.pack] = JOINT.pack;
SIDES.forEach((side, i) => {
  const on = ([x, y, z]: Point): Point => [x * side, y, z];
  REST[BONE.thigh + i] = on(JOINT.hip);
  REST[BONE.knee + i] = REST[BONE.shin + i] = on(JOINT.knee);
  REST[BONE.foot + i] = on(JOINT.ankle);
  REST[BONE.toe + i] = on(JOINT.toe);
  REST[BONE.arm + i] = on(JOINT.shoulder);
  REST[BONE.elbow + i] = REST[BONE.forearm + i] = on(JOINT.elbow);
  REST[BONE.hand + i] = on(JOINT.wrist);
  for (let link = 0; link < TAIL; link++) REST[BONE.scarf + i * TAIL + link] = [i * 0.3, -link * LINK, 0];
});
REST[BONE.rifle] = [0, 0, 0];
REST[BONE.magazine] = RIFLE.magazine;

const COLOUR = {
  sand: 0xc3a873,
  sandDark: 0xa58a58,
  olive: 0x66703c,
  oliveDark: 0x4a5430,
  canvas: 0x7d6a40,
  canvasDark: 0x584a2e,
  strap: 0x3f3b28,
  leather: 0x5b3f2a,
  sole: 0x2b2622,
  glove: 0x463a2c,
  skin: 0xd79a6c,
  scarf: 0xcf3a26,
  scarfDark: 0xa82a1e,
  gun: 0x34373b,
  gunDark: 0x202226,
  buckle: 0x8a8468,
} as const;

/** Cloth with folds is painted with faint patches; `extra` says how strongly. */
const CLOTH = 1;
const CANVAS = 0.45;

const [TORSO, HEAD, LEG, ARM, GUN] = [1, 2, 3, 4, 5];
const { abs, sin, cos, PI } = Math;

const upright = hanging([BONE.pelvis, BONE.spine, BONE.chest], [1.03, 1.16], 0.05);
const everywhere: Solid = block([0, 1, 0], [1, 1.2, 1]);

function torso(): Piece[] {
  const chest = join(
    0.09,
    egg([0, 1.31, 0], [0.185, 0.15, 0.122]),
    egg([0, 1.12, -0.004], [0.15, 0.15, 0.108]),
    limb([-0.15, 1.395, 0.005], [0.15, 1.395, 0.005], 0.07),
    limb([0, 1.36, 0.01], [0, 1.5, 0.015], 0.075, 0.055),
  );
  const hips = join(0.06, egg([0, 0.97, 0], [0.166, 0.1, 0.122]), egg([0, 0.91, 0.03], [0.155, 0.085, 0.112]));
  const shirt = worked(
    chest,
    0.01,
    (x, y, z) => sin(y * 95 + sin(x * 24) * 2.2 + z * 14) * 0.004 * smooth(1.2, 1.05, y),
  );
  /** Something flat that is worn over the chest. */
  const worn = (off: number, thick: number, where: Solid, melt = 0.012) =>
    both(coat(chest, off - 0.02, off + thick), where, melt);
  const pieces: Piece[] = [
    { solid: shirt, colour: COLOUR.sand, skin: upright, step: 0.017, extra: CLOTH },
    { solid: hips, colour: COLOUR.sand, skin: BONE.pelvis, step: 0.017, extra: CLOTH },
    // The plate carrier: a cummerbund, two plates and the straps over the shoulders.
    {
      solid: worn(0.012, 0.014, block([0, 1.15, 0], [0.3, 0.075, 0.3], 0.01)),
      colour: COLOUR.oliveDark,
      skin: upright,
      step: 0.014,
      extra: CANVAS,
    },
    {
      solid: join(
        0.02,
        worn(0.02, 0.026, block([0, 1.235, -0.15], [0.128, 0.155, 0.13], 0.03)),
        worn(0.02, 0.026, block([0, 1.24, 0.15], [0.135, 0.16, 0.13], 0.03)),
      ),
      colour: COLOUR.olive,
      skin: upright,
      step: 0.013,
      extra: CANVAS,
    },
    ...SIDES.map((side): Piece => ({
      solid: worn(0.014, 0.018, block([side * 0.098, 1.42, 0], [0.032, 0.12, 0.2], 0.01), 0.008),
      colour: COLOUR.oliveDark,
      skin: BONE.chest,
      step: 0.012,
      extra: CANVAS,
    })),
    // The belt and what hangs on it.
    {
      solid: both(coat(hips, -0.01, 0.022), block([0, 0.985, 0], [0.3, 0.026, 0.3], 0.006), 0.008),
      colour: COLOUR.strap,
      skin: BONE.pelvis,
      step: 0.012,
    },
    {
      solid: block([0, 0.985, -0.144], [0.026, 0.02, 0.009], 0.005),
      colour: COLOUR.buckle,
      skin: BONE.pelvis,
      step: 0.007,
    },
  ];
  // Three magazines across the front, each with a flap.
  for (const x of [-0.078, 0, 0.078]) {
    const turn: Point = [0, x * -2.4, 0];
    const at: Point = [x, 1.135, -0.166 + abs(x) * 0.22];
    pieces.push(
      {
        solid: placed(block([0, 0, 0], [0.034, 0.066, 0.024], 0.012), at, turn),
        colour: COLOUR.canvas,
        skin: upright,
        step: 0.011,
        extra: CANVAS,
      },
      {
        solid: placed(
          join(
            0.004,
            block([0, 0.05, -0.004], [0.036, 0.024, 0.027], 0.01),
            block([0, 0.022, -0.026], [0.009, 0.018, 0.006], 0.004),
          ),
          at,
          turn,
        ),
        colour: COLOUR.canvasDark,
        skin: upright,
        step: 0.01,
      },
    );
  }
  for (const [x, z, spin] of [
    [-0.168, -0.055, 1.15],
    [0.176, 0.01, -1.45],
    [-0.182, 0.055, 1.75],
  ] as const) {
    const pouch = join(
      0.006,
      block([0, 0, 0], [0.04, 0.052, 0.028], 0.014),
      block([0, 0.034, -0.003], [0.043, 0.022, 0.031], 0.012),
    );
    pieces.push({
      solid: placed(pouch, [x, 0.952, z], [0, spin, 0]),
      colour: COLOUR.canvas,
      skin: BONE.pelvis,
      step: 0.012,
      extra: CANVAS,
    });
  }
  // A radio high on the left, with a short aerial.
  pieces.push({
    solid: join(
      0.004,
      block([-0.105, 1.33, -0.148], [0.026, 0.05, 0.02], 0.007),
      limb([-0.12, 1.37, -0.146], [-0.128, 1.47, -0.135], 0.006, 0.004),
    ),
    colour: COLOUR.gunDark,
    skin: BONE.chest,
    step: 0.0085,
  });
  return pieces.map((piece) => ({ company: TORSO, ...piece }));
}

function pack(): Piece[] {
  const bag = worked(
    join(0.03, block([0, 1.27, 0.225], [0.138, 0.158, 0.075], 0.05), egg([0, 1.2, 0.25], [0.135, 0.11, 0.085])),
    0.008,
    (x, y) => sin(x * 60 + y * 25) * sin(y * 48) * 0.004,
  );
  const lid = both(
    swell(bag, 0.014),
    below(everywhere, (_x, z) => 1.3 + (0.3 - z) * 0.12 + 0.4),
    0.01,
  );
  const flap = both(lid, { ...everywhere, away: (_x, y, z) => 1.345 + (z - 0.25) * 0.35 - y }, 0.012);
  const strap = (x: number) => both(coat(bag, 0, 0.021), block([x, 1.2, 0.3], [0.013, 0.2, 0.11], 0.004), 0.006);
  const roll = worked(
    limb([-0.185, 0, 0], [0.185, 0, 0], 0.06),
    0.004,
    (x, y, z) => sin(Math.atan2(y, z) * 2 + Math.hypot(y, z) * 130) * 0.002 + sin(x * 70) * 0.0015,
  );
  const ends = both(roll, block([0, 0, 0], [0.205, 0.1, 0.1], 0.02), 0.012);
  const pieces: Piece[] = [
    { solid: bag, colour: COLOUR.canvas, skin: BONE.pack, step: 0.014, extra: CANVAS },
    { solid: flap, colour: COLOUR.canvasDark, skin: BONE.pack, step: 0.014, extra: CANVAS },
    {
      solid: join(
        0.006,
        block([0, 1.19, 0.327], [0.082, 0.06, 0.022], 0.018),
        block([0, 1.228, 0.332], [0.085, 0.022, 0.024], 0.012),
      ),
      colour: COLOUR.canvasDark,
      skin: BONE.pack,
      step: 0.012,
      extra: CANVAS,
    },
    { solid: placed(ends, [0, 1.095, 0.245]), colour: COLOUR.sandDark, skin: BONE.pack, step: 0.014, extra: CLOTH },
    ...[-0.088, 0.088].flatMap((x): Piece[] => [
      { solid: strap(x), colour: COLOUR.strap, skin: BONE.pack, step: 0.011 },
      {
        solid: placed(block([0, 0, 0], [0.018, 0.014, 0.008], 0.004), [x, 1.312, 0.318], [-0.1, 0, 0]),
        colour: COLOUR.buckle,
        skin: BONE.pack,
        step: 0.007,
      },
      {
        solid: placed(ring([0, 0, 0], 0.062, 0.062, 0.007, 0.013), [x * 1.25, 1.095, 0.245], [0, 0, PI / 2]),
        colour: COLOUR.strap,
        skin: BONE.pack,
        step: 0.0095,
      },
    ]),
    ...SIDES.map((side): Piece => ({
      solid: join(
        0.008,
        block([side * 0.152, 1.225, 0.225], [0.028, 0.07, 0.045], 0.02),
        block([side * 0.154, 1.272, 0.225], [0.031, 0.022, 0.048], 0.014),
      ),
      colour: COLOUR.canvasDark,
      skin: BONE.pack,
      step: 0.013,
      extra: CANVAS,
    })),
  ];
  return pieces.map((piece) => ({ company: TORSO, ...piece }));
}

function head(): Piece[] {
  const skull = join(
    0.05,
    egg([0, 1.672, 0.004], [0.088, 0.108, 0.102]),
    egg([0, 1.598, -0.034], [0.066, 0.05, 0.062]),
    ball([0, 1.572, -0.074], 0.022),
  );
  const face = join(
    0.018,
    skull,
    limb([0, 1.668, -0.098], [0, 1.632, -0.118], 0.011, 0.015),
    limb([-0.052, 1.688, -0.082], [0.052, 1.688, -0.082], 0.014),
    ...SIDES.map((side) => egg([side * 0.05, 1.634, -0.072], [0.024, 0.02, 0.022])),
    egg([0, 1.594, -0.092], [0.024, 0.01, 0.012]),
  );
  const shaved = (x: number, y: number, z: number) =>
    y < 1.612 - abs(x) * 0.1 + smooth(-0.06, 0, z) * 0.05 && !(abs(x) < 0.022 && y > 1.588) ? 0xb98460 : COLOUR.skin;
  const throat = limb([0, 1.44, 0.02], [0, 1.6, 0.012], 0.056, 0.053);
  const shell = egg([0, 1.71, 0.008], [0.122, 0.132, 0.146]);
  const brim = (_x: number, z: number) => 1.655 + 0.045 * smooth(0.0, -0.13, z) - 0.04 * smooth(-0.03, 0.06, z);
  const helmet = worked(
    cut(
      both(shell, { ...everywhere, away: (x, y, z) => brim(x, z) - y }, 0.012),
      egg([0, 1.692, 0.002], [0.09, 0.106, 0.106]),
    ),
    0.003,
    (x, y, z) => sin(x * 55 + z * 30) * sin(y * 60 + z * 40) * 0.0018,
  );
  const round = (off: number, thick: number, tall: number, level: number, tilt: number): Solid =>
    both(
      coat(shell, off - 0.02, off + thick),
      {
        ...everywhere,
        away: (_x, y, z) => abs(y - level - z * tilt) - tall,
      },
      0.006,
    );
  const goggle = placed(
    join(0.01, egg([-0.042, 0, 0], [0.05, 0.036, 0.03]), egg([0.042, 0, 0], [0.05, 0.036, 0.03])),
    [0, 1.768, -0.118],
    [-0.42, 0, 0],
  );
  const pieces: Piece[] = [
    { solid: face, colour: shaved, skin: BONE.head, step: 0.0085 },
    { solid: throat, colour: COLOUR.skin, skin: hanging([BONE.head, BONE.neck], [1.54], 0.03), step: 0.014 },
    { solid: helmet, colour: COLOUR.sandDark, skin: BONE.head, step: 0.0115, extra: CLOTH },
    {
      solid: both(
        coat(shell, -0.034, 0.008),
        { ...everywhere, away: (x, y, z) => abs(y - brim(x, z) - 0.004) - 0.013 },
        0.007,
      ),
      colour: COLOUR.canvasDark,
      skin: BONE.head,
      step: 0.009,
    },
    { solid: round(0.004, 0.006, 0.015, 1.752, -0.13), colour: COLOUR.strap, skin: BONE.head, step: 0.0095 },
    { solid: goggle, colour: COLOUR.gunDark, skin: BONE.head, step: 0.0095 },
    {
      solid: placed(
        join(0.008, egg([-0.041, 0, 0], [0.039, 0.026, 0.026]), egg([0.041, 0, 0], [0.039, 0.026, 0.026])),
        [0, 1.77, -0.127],
        [-0.42, 0, 0],
      ),
      colour: 0xd9822e,
      skin: BONE.head,
      step: 0.008,
      hard: true,
    },
    {
      solid: block([0, 1.735, 0.152], [0.022, 0.012, 0.008], 0.004),
      colour: COLOUR.buckle,
      skin: BONE.head,
      step: 0.0075,
    },
    {
      solid: vine([
        [-0.099, 1.66, 0.012, 0.006],
        [-0.078, 1.592, -0.03, 0.006],
        [-0.03, 1.552, -0.074, 0.006],
        [0.03, 1.552, -0.074, 0.006],
        [0.078, 1.592, -0.03, 0.006],
        [0.099, 1.66, 0.012, 0.006],
      ]),
      colour: COLOUR.strap,
      skin: BONE.head,
      step: 0.008,
    },
    { solid: egg([0, 1.603, -0.1], [0.019, 0.0035, 0.008]), colour: 0x7d4534, skin: BONE.head, step: 0.005 },
    // Hair at the back, under the helmet.
    {
      solid: both(swell(skull, 0.007), { ...everywhere, away: (_x, y, z) => Math.max(1.6 - y, 0.03 - z) }, 0.01),
      colour: 0x3b2a1e,
      skin: BONE.head,
      step: 0.011,
    },
    ...SIDES.flatMap((side): Piece[] => [
      {
        solid: egg([side * 0.036, 1.661, -0.089], [0.0165, 0.0105, 0.011]),
        colour: 0xf2ebdd,
        skin: BONE.head,
        step: 0.0055,
      },
      {
        solid: egg([side * 0.0345, 1.661, -0.097], [0.0078, 0.0095, 0.0055]),
        colour: 0x2d3a34,
        skin: BONE.head,
        step: 0.0045,
      },
      {
        solid: limb([side * 0.016, 1.681, -0.103], [side * 0.057, 1.684, -0.087], 0.0055, 0.004),
        colour: 0x35251a,
        skin: BONE.head,
        step: 0.005,
      },
      {
        solid: egg([side * 0.091, 1.643, 0.012], [0.012, 0.024, 0.017]),
        colour: COLOUR.skin,
        skin: BONE.head,
        step: 0.0085,
      },
    ]),
  ];
  // The scarf sits round the neck, over the collar.
  const wrap = worked(
    join(
      0.03,
      placed(ring([0, 0, 0], 0.074, 0.076, 0.031, 0.032), [0, 1.487, 0.004], [0.2, 0, 0.05]),
      placed(ring([0, 0, 0], 0.09, 0.09, 0.025, 0.024), [0, 1.455, 0], [0.12, 0, -0.08]),
      egg([0, 1.445, -0.095], [0.06, 0.046, 0.03]),
    ),
    0.009,
    (x, y, z) => sin(y * 190 + sin(Math.atan2(x, z) * 2) * 3) * 0.0055,
  );
  pieces.push(
    { solid: wrap, colour: COLOUR.scarf, skin: hanging([BONE.neck, BONE.chest], [1.45], 0.04), step: 0.0125 },
    { solid: egg([-0.055, 1.468, 0.1], [0.03, 0.026, 0.026]), colour: COLOUR.scarfDark, skin: BONE.chest, step: 0.011 },
  );
  return pieces.map((piece) => ({ company: HEAD, ...piece }));
}

/** The bones of a pair on the right side. */
const RIGHT = Object.fromEntries(Object.entries(BONE).map(([name, bone]) => [name, bone + 1])) as Record<
  keyof typeof BONE,
  number
>;

/** Everything of one leg, for the right side. */
function leg(): Piece[] {
  const [x] = JOINT.hip;
  const holds = hanging([RIGHT.thigh, RIGHT.knee, RIGHT.shin], [0.575, 0.445], 0.055);
  const trousers = worked(
    join(
      0.05,
      limb([x - 0.008, 0.91, 0.008], [x, 0.54, 0], 0.097, 0.069),
      limb([x, 0.53, 0], [x, 0.27, 0.014], 0.069, 0.064),
      egg([x, 0.39, 0.026], [0.066, 0.12, 0.068]),
      egg([x, 0.245, 0.004], [0.074, 0.05, 0.078]),
    ),
    0.012,
    (px, y, z) => {
      const round = Math.atan2(px - x, z);
      const knee = smooth(0.16, 0, abs(y - 0.5)) * smooth(-0.02, 0.05, z);
      const foot = smooth(0.36, 0.25, y);
      return sin(y * 105 + round * 1.7) * 0.0055 * (knee + foot * 0.8) + sin(y * 32 + round * 2) * 0.004;
    },
  );
  const boot = join(
    0.035,
    limb([x, 0.235, 0.004], [x, 0.12, 0.004], 0.06, 0.053),
    egg([x, 0.075, 0.03], [0.049, 0.06, 0.058]),
    limb([x, 0.075, -0.03], [x + 0.006, 0.055, -0.13], 0.05, 0.046),
    egg([x + 0.006, 0.052, -0.145], [0.055, 0.047, 0.06]),
  );
  const flat = { ...everywhere, away: (_x: number, y: number) => 0.012 - y };
  const upper = both(boot, { ...everywhere, away: (_x, y) => 0.03 - y }, 0.006);
  const sole = join(
    0.03,
    both(egg([x + 0.005, 0.02, -0.11], [0.064, 0.09, 0.1]), block([x, 0.02, -0.11], [0.08, 0.0205, 0.12], 0.008), 0.01),
    both(egg([x, 0.02, 0.022], [0.055, 0.09, 0.075]), block([x, 0.022, 0.022], [0.08, 0.0225, 0.09], 0.008), 0.01),
  );
  const steps = (_x: number, y: number, z: number): Skin => {
    if (z > -0.05 || y > 0.14) return y > 0.16 ? [RIGHT.foot, RIGHT.shin, smooth(0.16, 0.25, y)] : [RIGHT.foot, 0, 0];
    return [RIGHT.foot, RIGHT.toe, smooth(-0.09, -0.15, z)];
  };
  const cap = join(
    0.02,
    egg([x, 0.515, -0.055], [0.058, 0.074, 0.036]),
    egg([x, 0.525, -0.072], [0.036, 0.044, 0.028]),
  );
  const ribbon = (y: number, wide: number) =>
    both(coat(trousers, -0.015, 0.007), block([x, y, 0.02], [0.13, wide, 0.1], 0.004), 0.005);
  const pieces: Piece[] = [
    { solid: trousers, colour: COLOUR.sand, skin: holds, step: 0.0155, extra: CLOTH },
    { solid: upper, colour: COLOUR.leather, skin: steps, step: 0.0125 },
    {
      solid: ring([x, 0.232, 0.004], 0.056, 0.057, 0.012, 0.014),
      colour: COLOUR.canvasDark,
      skin: RIGHT.shin,
      step: 0.011,
    },
    { solid: both(sole, flat, 0.002), colour: COLOUR.sole, skin: steps, step: 0.0115 },
    { solid: cap, colour: COLOUR.oliveDark, skin: RIGHT.knee, step: 0.0115, extra: CANVAS },
    { solid: ribbon(0.553, 0.011), colour: COLOUR.strap, skin: holds, step: 0.011 },
    { solid: ribbon(0.468, 0.011), colour: COLOUR.strap, skin: holds, step: 0.011 },
    {
      solid: join(
        0.006,
        block([x + 0.092, 0.71, 0.012], [0.02, 0.07, 0.056], 0.014),
        block([x + 0.095, 0.762, 0.012], [0.022, 0.022, 0.06], 0.01),
      ),
      colour: COLOUR.sandDark,
      skin: RIGHT.thigh,
      step: 0.013,
      extra: CLOTH,
    },
  ];
  // Laces.
  for (let i = 0; i < 4; i++) {
    const y = 0.108 + i * 0.03;
    pieces.push({
      solid: limb([x - 0.026, y, -0.052 + i * 0.002], [x + 0.026, y + 0.006, -0.052 + i * 0.002], 0.006),
      colour: COLOUR.sandDark,
      skin: RIGHT.foot,
      step: 0.009,
    });
  }
  return pieces;
}

/** Everything of one arm, for the right side. The hand is closed round something that runs from front to back. */
function arm(): Piece[] {
  const [x, , z] = JOINT.shoulder;
  const sleeve = worked(
    join(0.04, egg([x - 0.004, 1.385, z], [0.077, 0.082, 0.076]), limb([x, 1.36, z], [x, 1.2, z], 0.063, 0.057)),
    0.008,
    (px, y, pz) => sin(y * 80 + Math.atan2(px - x, pz) * 2) * 0.004,
  );
  const bare = join(
    0.035,
    limb([x, 1.24, z], [x, 1.13, z], 0.047, 0.041),
    egg([x + 0.002, 1.075, z - 0.004], [0.046, 0.075, 0.047]),
    limb([x, 1.09, z], [x, 0.9, z], 0.04, 0.029),
  );
  const holds = hanging([RIGHT.arm, RIGHT.elbow, RIGHT.forearm], [1.155, 1.1], 0.03);
  const wrist = hanging([RIGHT.forearm, RIGHT.hand], [0.9], 0.02);
  // The palm is flat toward the body, and the fingers curl round to it.
  const palm = join(
    0.02,
    block([x + 0.012, 0.832, z], [0.021, 0.046, 0.046], 0.019),
    limb([x, 0.9, z], [x + 0.004, 0.855, z], 0.03, 0.03),
  );
  const finger = (along: number, long: number) =>
    vine(
      [
        [x + 0.018, 0.8, z + along, 0.0155],
        [x + 0.006, 0.768 - long, z + along, 0.015],
        [x - 0.028, 0.764 - long, z + along, 0.014],
        [x - 0.046, 0.79 - long, z + along * 0.95, 0.0125],
      ],
      0.008,
    );
  const thumb = vine(
    [
      [x + 0.008, 0.862, z - 0.036, 0.018],
      [x - 0.012, 0.832, z - 0.058, 0.0165],
      [x - 0.038, 0.806, z - 0.052, 0.0135],
    ],
    0.01,
  );
  const glove = join(
    0.008,
    palm,
    thumb,
    ...[-0.036, -0.0125, 0.0115, 0.034].map((along, i) => finger(along, [0.002, 0.007, 0.005, -0.004][i])),
  );
  return [
    { solid: sleeve, colour: COLOUR.sand, skin: RIGHT.arm, step: 0.0145, extra: CLOTH },
    {
      solid: worked(
        join(0.01, ring([x, 1.196, z], 0.05, 0.05, 0.017, 0.018), ring([x, 1.218, z], 0.051, 0.051, 0.017, 0.016)),
        0.004,
        (px, y, pz) => sin(Math.atan2(px - x, pz) * 5 + y * 60) * 0.002,
      ),
      colour: COLOUR.sandDark,
      skin: RIGHT.arm,
      step: 0.012,
      extra: CLOTH,
    },
    { solid: bare, colour: COLOUR.skin, skin: holds, step: 0.013 },
    { solid: glove, colour: COLOUR.glove, skin: wrist, step: 0.0088 },
    { solid: ring([x, 0.904, z], 0.026, 0.026, 0.013, 0.019), colour: COLOUR.oliveDark, skin: wrist, step: 0.0095 },
    {
      solid: block([x + 0.034, 0.812, z], [0.008, 0.017, 0.04], 0.007),
      colour: COLOUR.oliveDark,
      skin: RIGHT.hand,
      step: 0.009,
    },
  ];
}

function rifle(): Piece[] {
  const round = (z0: number, z1: number, y: number, r0: number, r1 = r0) => limb([0, y, z0], [0, y, z1], r0, r1);
  const barrel = (z0: number, z1: number, radius: number): Solid => ({
    low: [-radius, 0.072 - radius, z1],
    high: [radius, 0.072 + radius, z0],
    away: (x, y, z) => Math.max(Math.hypot(x, y - 0.072) - radius, z1 - z, z - z0),
  });
  const tube = (z0: number, z1: number, y: number, radius: number): Solid => ({
    low: [-radius, y - radius, z0],
    high: [radius, y + radius, z1],
    away: (x, py, z) => Math.max(Math.hypot(x, py - y) - radius, z0 - z, z - z1),
  });
  const upper = board(
    [
      [-0.17, 0.05],
      [-0.17, 0.095],
      [0.075, 0.095],
      [0.085, 0.085],
      [0.085, 0.05],
    ],
    0.0165,
    0.005,
  );
  const lower = board(
    [
      [-0.15, 0.052],
      [-0.15, 0.012],
      [-0.142, -0.012],
      [-0.07, -0.012],
      [-0.062, 0.016],
      [0.055, 0.016],
      [0.085, 0.035],
      [0.085, 0.055],
    ],
    0.0145,
    0.004,
  );
  const guard = cut(
    board(
      [
        [-0.045, 0.02],
        [-0.045, 0.006],
        [-0.02, -0.01],
        [0.004, -0.01],
        [0.008, 0.02],
      ],
      0.006,
      0.002,
    ),
    board(
      [
        [-0.039, 0.016],
        [-0.037, 0.008],
        [-0.018, -0.004],
        [-0.002, -0.004],
        [-0.002, 0.016],
      ],
      0.02,
      0.001,
    ),
    0.001,
  );
  const grip = board(
    [
      [-0.006, 0.02],
      [0.034, 0.024],
      [0.056, -0.066],
      [0.046, -0.08],
      [0.018, -0.074],
    ],
    0.0155,
    0.011,
  );
  // Eight sides, with a rail along each and rows of slots.
  const handguard = worked(
    {
      ...tube(-0.445, -0.168, 0.068, 0.036),
      away: (x, y, z) => {
        const [u, v] = [abs(x), abs(y - 0.068)];
        return Math.max(u - 0.026, v - 0.0275, (u + v) * 0.7071 - 0.0285, -0.445 - z, z + 0.168);
      },
    },
    0.001,
    (x, y, z) => (abs(x) > 0.016 && abs(y - 0.068) < 0.011 && abs(((z + 0.45) % 0.052) - 0.026) < 0.018 ? -0.0055 : 0),
  );
  const teeth = (z0: number, z1: number) =>
    worked(block([0, 0.1, (z0 + z1) / 2], [0.0105, 0.0065, (z1 - z0) / 2], 0.002), 0.001, (_x, y, z) =>
      y > 0.1 && (z + 1) % 0.02 < 0.007 ? -0.004 : 0,
    );
  const stock = join(
    0.004,
    cut(
      board(
        [
          [0.15, 0.092],
          [0.28, 0.092],
          [0.292, 0.084],
          [0.292, -0.032],
          [0.27, -0.04],
          [0.256, -0.022],
          [0.2, 0.034],
          [0.15, 0.042],
        ],
        0.0175,
        0.007,
      ),
      board(
        [
          [0.215, 0.036],
          [0.262, 0.036],
          [0.262, -0.006],
        ],
        0.03,
        0.004,
      ),
      0.003,
    ),
    block([0, 0.028, 0.294], [0.0185, 0.062, 0.009], 0.006),
  );
  const optic = join(
    0.003,
    tube(-0.075, 0.035, 0.137, 0.0215),
    tube(-0.082, -0.06, 0.137, 0.0245),
    tube(0.02, 0.042, 0.137, 0.0235),
    block([0, 0.112, -0.02], [0.012, 0.012, 0.026], 0.004),
    block([0, 0.161, -0.018], [0.009, 0.007, 0.01], 0.003),
  );
  // Thirty rounds in a curve.
  const curve = Array.from({ length: 9 }, (_, i) => {
    const down = (i / 8) * 0.185;
    return { y: 0.012 - down * 0.985, z: -0.105 - down * down * 1.15 };
  });
  const magazine = board(
    [
      ...curve.map(({ y, z }) => [z - 0.031, y] as const),
      ...curve.toReversed().map(({ y, z }) => [z + 0.03, y + 0.012] as const),
    ],
    0.0125,
    0.004,
  );
  const ribbed = worked(magazine, 0.002, (_x, y, z) =>
    abs(z + 0.105) < 0.05 && (y + 1) % 0.024 < 0.006 && y < -0.04 ? -0.0025 : 0,
  );
  const gun: Piece[] = [
    { solid: join(0.003, upper, lower), colour: COLOUR.gun, skin: BONE.rifle, step: 0.0085 },
    { solid: guard, colour: COLOUR.gunDark, skin: BONE.rifle, step: 0.0055 },
    { solid: grip, colour: COLOUR.canvasDark, skin: BONE.rifle, step: 0.0085 },
    { solid: handguard, colour: 0x8a7650, skin: BONE.rifle, step: 0.0082 },
    { solid: teeth(-0.44, 0.07), colour: COLOUR.gunDark, skin: BONE.rifle, step: 0.0062 },
    {
      solid: join(0.002, barrel(-0.44, -0.6, 0.0095), barrel(-0.545, -0.6, 0.0145)),
      colour: COLOUR.gunDark,
      skin: BONE.rifle,
      step: 0.0066,
    },
    { solid: tube(0.08, 0.2, 0.067, 0.0165), colour: COLOUR.gunDark, skin: BONE.rifle, step: 0.0085 },
    { solid: stock, colour: 0x8a7650, skin: BONE.rifle, step: 0.0088 },
    { solid: optic, colour: COLOUR.gunDark, skin: BONE.rifle, step: 0.0078 },
    { solid: egg([0, 0.137, 0.041], [0.018, 0.018, 0.005]), colour: 0x7fd0e6, skin: BONE.rifle, step: 0.006 },
    { solid: egg([0, 0.137, -0.081], [0.0195, 0.0195, 0.005]), colour: 0xe08a3c, skin: BONE.rifle, step: 0.006 },
    {
      solid: join(0.003, block([0, 0.112, -0.43], [0.006, 0.02, 0.008], 0.003), round(-0.43, -0.425, 0.128, 0.004)),
      colour: COLOUR.gunDark,
      skin: BONE.rifle,
      step: 0.006,
    },
    { solid: ribbed, colour: COLOUR.gunDark, skin: BONE.magazine, step: 0.0082 },
    {
      solid: block([0.017, 0.07, -0.03], [0.002, 0.011, 0.032], 0.0015),
      colour: COLOUR.gunDark,
      skin: BONE.rifle,
      step: 0.005,
    },
  ];
  return gun.map((piece) => ({ ...piece, company: GUN, hard: true }));
}

/** A strip of cloth that hangs from its first bone, grows wider and ends in a fringe. */
function tails(): Piece[] {
  const long = LINK * TAIL;
  return SIDES.map((_side, i): Piece => {
    const first = BONE.scarf + i * TAIL;
    const x = i * 0.3;
    const wide = (y: number) => 0.034 + 0.034 * smooth(0, -long * 0.8, y);
    const half = i ? 0.9 : 1;
    const cloth: Solid = {
      low: [x - 0.08, -long * half, -0.03],
      high: [x + 0.08, 0.015, 0.03],
      away: (px, y, z) => {
        const across = abs(px - x) - wide(y);
        const thick = abs(z - sin((px - x) * 48) * 0.004) - 0.0068;
        return Math.max(across, thick, -long * half + cos((px - x) * 200) * 0.006 - y, y - 0.01) * 0.85;
      },
    };
    const holds = hanging(
      Array.from({ length: TAIL }, (_, link) => first + link),
      Array.from({ length: TAIL - 1 }, (_, link) => -(link + 1) * LINK + LINK * 0.1),
      LINK * 0.45,
    );
    return {
      solid: cloth,
      colour: (_x, y) =>
        y < -long * half + 0.055 && y > -long * half + 0.03 ? 0xe9c98a : i ? COLOUR.scarfDark : COLOUR.scarf,
      skin: holds,
      step: 0.0125,
    };
  });
}

export function soldierPieces(): Piece[] {
  const pair = (pieces: Piece[], company: number) => pieces.map((piece): Piece => ({ ...piece, company, twin: true }));
  return [...torso(), ...pack(), ...head(), ...pair(leg(), LEG), ...pair(arm(), ARM), ...rifle(), ...tails()];
}
