/**
 * The aircraft, shaped here from cross-sections and thin wings. They are not
 * models of any real ones. Noses point towards -z, and sizes are in metres.
 */
import {
  Color,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedMesh,
  Mesh,
  MeshStandardNodeMaterial,
  type Node,
} from 'three/webgpu';
import {
  abs,
  attribute,
  cameraPosition,
  dot,
  float,
  floor,
  Fn,
  fract,
  fwidth,
  If,
  instancedBufferAttribute,
  max,
  min,
  mix,
  modelWorldMatrixInverse,
  normalGeometry,
  normalize,
  normalWorld,
  positionGeometry,
  positionWorld,
  pow,
  reflect,
  sin,
  smoothstep,
  step,
  uniform,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import type { EnemyKind } from '../lib/jet';
import type { Air } from './air';
import { Airframe, BODY, type End, FIN, type Finish, GLASS, type Slice, smoothed, WING } from './airframe';
import { plainMaterial, setPlain } from './plain';

/** Paint, in the colours it has in daylight. */
const PALE = 0x7b8791;
const SLATE = 0x273540;
const TEAL = 0x066056;
const GOLD = 0xb87a1c;
const SOOT = 0x14110f;
const SEAL = 0x23292e;
const RUBBER = 0x15191c;
/** The bare metal of the engines, coloured by heat from its front to its hot back edge. */
const HEATED = [0x6d6862, 0x86705a, 0x7c5a3a, 0x5a4354, 0x35424f, 0x1d1b1b];
const FIRE = 0xff9a3c;
const EMBER = 0xc2430f;
const HELMET = [0.36, 0.38, 0.36] as const;
const VISOR = [0.1, 0.05, 0.02] as const;
const SEAT = [0.1, 0.085, 0.07] as const;
const COCKPIT = [0.012, 0.018, 0.022] as const;

const HULLS = { cruiser: 0x9c2116, weaver: 0xb04c0c, gunner: 0x5c1f45 };
const SHADES = { cruiser: 0x4a0f10, weaver: 0x3a1a10, gunner: 0x2a1226 };
const TRIM = 0xe08a2e;
/** How strongly an enemy shows its own colour in shade and mist. */
const ENEMY_GLOW = 0.7;

/** Metres between the seams of a body and of a wing, along and across. */
const PANELS = { along: 1.3, across: 0.62 };

const skin: Finish = { colour: PALE, rough: 0.68, metal: 0.05, kind: BODY };
const slate: Finish = { ...skin, colour: SLATE, rough: 0.74 };
const teal: Finish = { colour: TEAL, rough: 0.55, metal: 0.05 };
const gold: Finish = { colour: GOLD, rough: 0.5, metal: 0.2 };
const steel: Finish = { colour: 0x59544e, rough: 0.32, metal: 0.7 };
const dark: Finish = { colour: SEAL, rough: 0.6 };
const rubber: Finish = { colour: RUBBER, rough: 0.9 };
const glass: Finish = { colour: 0x0d1a21, rough: 0.06, metal: 0.4, kind: GLASS };

/** A missile and its fins, from its nose backwards. */
function missile(frame: Airframe, x: number, y: number, z: number, long: number, thick: number) {
  const ring = (back: number, r: number, colour: number): Slice => ({ z: z + back, wide: r, up: r, down: r, x, y, colour });
  const [seeker, white, band] = [0x20262b, 0xa9aca8, GOLD];
  frame.body(
    [
      ring(0, thick * 0.3, seeker),
      ring(thick * 1.4, thick * 0.9, seeker),
      ring(thick * 2.2, thick, seeker),
      ring(thick * 2.2, thick, white),
      ring(long * 0.34, thick, white),
      ring(long * 0.34, thick, band),
      ring(long * 0.38, thick, band),
      ring(long * 0.38, thick, white),
      ring(long, thick * 0.92, white),
    ],
    { colour: white, rough: 0.45 },
    { sides: 8 },
  );
  const fin: Finish = { colour: 0x8d918f, rough: 0.5 };
  for (const [front, back, reach] of [[0.2, 0.28, 2.6], [0.84, 1.01, 3.3]]) {
    for (const [dx, dy] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const out = (r: number, start: number): End => [
        x + dx * r * thick * 0.71, y + dy * r * thick * 0.71, z + long * start, z + long * back,
      ];
      frame.wing(out(0.9, front), out(reach, (front + back) / 2), fin, { thick: 0.018, both: false, coarse: true, open: true });
    }
  }
}

function playerShape() {
  const frame = new Airframe();
  const both = [1, -1];

  // The nose: a dark cap for the radar, with a probe on its tip.
  const nose: Slice[] = [
    { z: -9, wide: 0.05, up: 0.05, down: 0.05, y: -0.12 },
    { z: -8.75, wide: 0.12, up: 0.11, down: 0.11, y: -0.12 },
    { z: -8.2, wide: 0.25, up: 0.21, down: 0.23, y: -0.1 },
    { z: -7.1, wide: 0.46, up: 0.37, down: 0.41, y: -0.06, square: 2.1 },
    { z: -5.6, wide: 0.68, up: 0.54, down: 0.58, square: 2.2 },
    { z: -4, wide: 0.82, up: 0.7, down: 0.68, square: 2.3 },
    { z: -2, wide: 0.98, up: 0.8, down: 0.7, square: 2.4 },
    { z: 0.5, wide: 1.2, up: 0.78, down: 0.66, square: 2.5 },
    { z: 3.5, wide: 1.24, up: 0.64, down: 0.6, square: 2.5 },
    { z: 5.9, wide: 0.95, up: 0.46, down: 0.46, square: 2.3 },
  ];
  frame.body(smoothed(nose.slice(0, 4), 2), { ...dark, rough: 0.5 }, { sides: 18 });
  frame.body(smoothed([{ ...nose[3], z: -7.12 }, { ...nose[3], z: -7.02, wide: 0.475, up: 0.385, down: 0.425 }], 1), gold, {
    sides: 18,
  });
  frame.body(smoothed(nose.slice(3), 2), skin, { sides: 24 });
  const probe = (z: number, r: number): Slice => ({ z, wide: r, up: r, down: r, y: -0.12 });
  frame.body([probe(-10.3, 0.012), probe(-9.7, 0.02), probe(-9.69, 0.036), probe(-8.95, 0.045)], steel, { sides: 6 });

  // A dark spine from the cockpit to the tail, with aerials on it.
  frame.body(
    smoothed(
      [
        { z: -3.2, wide: 0.42, up: 1.0, down: 0.1 },
        { z: -1, wide: 0.46, up: 1.06, down: 0.1 },
        { z: 2.5, wide: 0.42, up: 0.9, down: 0.1 },
        { z: 5.2, wide: 0.26, up: 0.62, down: 0.1 },
        { z: 6.9, wide: 0.14, up: 0.24, down: 0.1 },
      ],
      2,
    ),
    slate,
    { sides: 14 },
  );
  frame.body(
    [
      { z: 5.4, wide: 0.13, up: 0.3, down: 0.3 },
      { z: 7.6, wide: 0.11, up: 0.13, down: 0.12 },
      { z: 7.95, wide: 0.05, up: 0.06, down: 0.06 },
    ],
    dark,
    { sides: 8 },
  );
  frame.wing([0, 0.95, -0.7, -0.2], [0, 1.42, -0.35, -0.1], dark, { thick: 0.03, both: false, coarse: true });
  frame.wing([0, 0.8, 2.7, 3.1], [0, 1.16, 2.95, 3.15], dark, { thick: 0.03, both: false, coarse: true });
  // The air brake: a plate that stands a little off the spine, with its jack under it.
  frame.body(
    [
      { z: 0.35, wide: 0.27, up: 0.07, down: 0.1, y: 0.965 },
      { z: 2.1, wide: 0.23, up: 0.07, down: 0.1, y: 0.895 },
    ],
    { ...skin, colour: 0x5d6c78 },
    { square: 5, sides: 12 },
  );

  // The canopy and the frame that holds it.
  const hood: Slice[] = [
    { z: -6.2, wide: 0.12, up: 0.06, down: 0.1, y: 0.42 },
    { z: -5.4, wide: 0.37, up: 0.52, down: 0.1, y: 0.42 },
    { z: -4.5, wide: 0.45, up: 0.84, down: 0.1, y: 0.42 },
    { z: -3.6, wide: 0.44, up: 0.84, down: 0.1, y: 0.42 },
    { z: -2.5, wide: 0.36, up: 0.66, down: 0.1, y: 0.42 },
  ];
  const dome = smoothed(hood, 4);
  frame.body(dome, glass, { sides: 18 });
  const bow = (at: number, to: number) => {
    const slices = dome.slice(at, to + 1).map((slice) => ({
      ...slice, wide: slice.wide + 0.018, up: slice.up + 0.018,
    }));
    const [a, b] = [slices[0], slices[slices.length - 1]];
    b.z = a.z + Math.min(b.z - a.z, 0.1);
    frame.body(slices, slate, { sides: 18 });
  };
  bow(5, 6);
  bow(12, 13);
  frame.body(
    dome.map((slice) => ({ ...slice, wide: slice.wide + 0.05, up: Math.min(0.27, slice.up + 0.04), down: 0.1 })),
    slate,
    { square: 3, sides: 14 },
  );

  for (const side of both) {
    // The intake, cut at a slant, and the housing that runs back to a round engine.
    const intake: Slice[] = [
      { z: -2.45, wide: 0.42, up: 0.51, down: 0.49, x: side * 1.36, y: -0.12, square: 5 },
      { z: -0.8, wide: 0.5, up: 0.56, down: 0.52, x: side * 1.34, y: -0.1, square: 4.5 },
      { z: 2.4, wide: 0.55, up: 0.58, down: 0.54, x: side * 1.16, y: -0.06, square: 3.2 },
      { z: 4.8, wide: 0.57, up: 0.58, down: 0.56, x: side * 0.84, y: -0.02, square: 2.3 },
      { z: 6.1, wide: 0.555, up: 0.555, down: 0.555, x: side * 0.7, y: -0.02 },
    ];
    frame.body(smoothed(intake, 3), skin, { sides: 20, ends: false });
    const mouth = { x: side * 1.36, y: -0.12, square: 5 };
    frame.body(
      [
        { z: -2.98, wide: 0.42, up: 0.51, down: 0.49, ...mouth },
        { z: -2.3, wide: 0.44, up: 0.53, down: 0.51, ...mouth },
      ],
      slate,
      { sides: 20, ends: false, lean: -0.45 },
    );
    frame.body(
      [
        { z: -2.98, wide: 0.42, up: 0.51, down: 0.49, ...mouth, colour: SLATE },
        { z: -2.46, wide: 0.36, up: 0.43, down: 0.41, ...mouth, colour: 0x0a0d0f },
      ],
      rubber,
      { sides: 20, ends: false, inside: true, lean: -0.45 },
    );
    frame.body([{ ...intake[0], z: -2.47 }, { ...intake[0], z: -2.44 }], rubber, { sides: 20 });
    // The plate that keeps slow air next to the body out of the engine.
    frame.wing([side * 0.93, 0.42, -3.5, -2.2], [side * 0.93, -0.62, -3.2, -2.2], slate, {
      thick: 0.035, both: false, coarse: true,
    });

    const engine = side * 0.7;
    const ring = (z: number, r: number, colour?: number, glow?: number): Slice => ({
      z, wide: r, up: r, down: r, x: engine, y: -0.02, colour, glow,
    });
    frame.body([ring(6, 0.57), ring(6.14, 0.575)], dark, { sides: 20 });
    frame.body([ring(6.1, 0.55, HEATED[0]), ring(6.42, 0.555, HEATED[0]), ring(6.5, 0.535, HEATED[1])], steel, {
      sides: 20,
    });
    frame.petals(
      engine, -0.02,
      [ring(6.44, 0.56, HEATED[1]), ring(6.8, 0.552, HEATED[2]), ring(7.12, 0.515, HEATED[3]), ring(7.36, 0.47, HEATED[4]), ring(7.5, 0.438, HEATED[5])],
      14, steel,
    );
    frame.body([ring(6.4, 0.5), ring(7.1, 0.475), ring(7.44, 0.41)], { colour: SOOT, rough: 0.8 }, { sides: 14, ends: false });
    // Inside, it glows more the deeper it goes, as far as the ring that holds the flame.
    frame.body(
      [
        ring(5.7, 0.43, EMBER, 0.3), ring(6.2, 0.42, 0x8a2a0a, 0.14), ring(6.75, 0.38, 0x3a1a10, 0.05),
        ring(7.1, 0.385, 0x1f1512, 0.02), ring(7.48, 0.412, SOOT, 0),
      ],
      { colour: SOOT, rough: 0.8 },
      { sides: 14, ends: false, inside: true },
    );
    frame.disc(engine, -0.02, 5.72, 0.43, { colour: FIRE, glow: 0.75 }, { colour: 0xd04a10, glow: 0.45 }, 16);
    const holder: Finish = { colour: 0x2a0d06, rough: 0.9, glow: 0.1 };
    for (const r of [0.31, 0.17]) {
      frame.body([ring(5.95, r), ring(6.02, r + 0.018), ring(6.02, r - 0.03), ring(5.95, r - 0.015)], holder, {
        sides: 14, ends: false,
      });
    }
    for (let i = 0; i < 6; i++) {
      const angle = ((i + 0.5) / 6) * Math.PI * 2;
      const at = (r: number): End => [engine + Math.cos(angle) * r, -0.02 + Math.sin(angle) * r, 5.96, 6.02];
      frame.wing(at(0.06), at(0.4), holder, { thick: 0.022, both: false, coarse: true, open: true });
    }
  }

  // Strakes that run into the wings, and the wings with slats, flaps and ailerons of their own.
  const upper: Finish = { ...skin, kind: WING };
  frame.wing([0.6, 0.14, -5.2, 0.6], [1.85, 0.07, -1.25, 0.6], upper, { thick: 0.07 });
  const root: End = [1.3, 0.05, -1.9, 4.3];
  const tip: End = [5.6, -0.12, 2.6, 4.35];
  const wing = { thick: 0.17 };
  const deep: [number, number] = [0.135, 0.725];
  frame.wing(root, tip, upper, { ...wing, chord: deep, span: [0, 0.8] });
  frame.wing(root, tip, gold, { ...wing, chord: deep, span: [0.8, 0.815], open: true });
  frame.wing(root, tip, teal, { ...wing, chord: deep, span: [0.815, 1] });
  frame.wing(root, tip, { ...upper, colour: 0x6b7984 }, { ...wing, chord: [0, 0.128], span: [0.1, 0.56] });
  frame.wing(root, tip, { ...upper, colour: 0x6b7984 }, { ...wing, chord: [0, 0.128], span: [0.568, 0.975] });
  frame.wing(root, tip, { ...upper, colour: SLATE }, { ...wing, chord: [0.742, 1], span: [0.03, 0.47] });
  frame.wing(root, tip, upper, { ...wing, chord: [0.742, 1], span: [0.482, 0.8] });
  frame.wing(root, tip, teal, { ...wing, chord: [0.742, 1], span: [0.815, 0.98] });
  // A fence across each wing, and the housings of the flaps' jacks behind it.
  for (const side of both) {
    frame.wing([side * 4.3, 0.0, 1.3, 3.1], [side * 4.32, 0.2, 1.6, 2.9], slate, { thick: 0.02, both: false, coarse: true });
    for (const x of [2.2, 4.05]) {
      const y = 0.02 - (x - 1.3) * 0.04;
      const pod = (z: number, r: number): Slice => ({ z, wide: r * 0.7, up: 0.03, down: r * 1.5, x: side * x, y: y - 0.04 });
      frame.body([pod(2.6, 0.03), pod(3.4, 0.11), pod(4.55, 0.02)], skin, { sides: 6 });
    }
  }

  // The tail, all of which turns, and the fins with their rudders.
  frame.wing([1.12, -0.02, 4.9, 7.4], [3.4, -0.14, 6.85, 8], { ...upper, colour: SLATE }, { thick: 0.09, span: [0, 0.8] });
  frame.wing([1.12, -0.02, 4.9, 7.4], [3.4, -0.14, 6.85, 8], { ...upper, colour: PALE }, { thick: 0.09, span: [0.8, 1] });
  const foot: End = [1.12, 0.36, 3.1, 6.5];
  const top: End = [2.05, 3.05, 5.7, 7.2];
  const fin: Finish = { ...skin, kind: FIN };
  const upright = { thick: 0.12 };
  frame.wing(foot, top, fin, { ...upright, chord: [0, 0.7], span: [0, 0.74] });
  frame.wing(foot, top, gold, { ...upright, chord: [0, 0.7], span: [0.74, 0.765], open: true });
  frame.wing(foot, top, teal, { ...upright, chord: [0, 0.7], span: [0.765, 1] });
  frame.wing(foot, top, { ...fin, colour: SLATE }, { ...upright, chord: [0.725, 1], span: [0.09, 0.74] });
  frame.wing(foot, top, teal, { ...upright, chord: [0.7, 1], span: [0.765, 1] });

  // What hangs from the wings: missiles on the tips, and more on pylons underneath.
  const rail: End = [5.58, -0.05, 2.2, 4.5];
  frame.wing(rail, [5.72, -0.06, 2.4, 4.5], dark, { thick: 0.09 });
  for (const side of both) {
    missile(frame, side * 5.82, -0.07, 1.35, 3.25, 0.085);
    for (const [x, front] of [[2.75, 0.4], [4.2, 1.5]]) {
      frame.wing([side * x, -0.08, front + 0.5, front + 2.4], [side * x, -0.5, front + 0.75, front + 2.2], slate, {
        thick: 0.06, both: false, coarse: true,
      });
      missile(frame, side * x, -0.6, front - 0.2, 3.1, 0.105);
    }
    // Lights: red on the left, green on the right.
    const lamp = (x: number, y: number, z: number, colour: number, r = 0.06) =>
      frame.body(
        [
          { z: z - r, wide: r * 0.5, up: r * 0.5, down: r * 0.5, x, y },
          { z, wide: r, up: r, down: r, x, y },
          { z: z + r * 1.6, wide: r * 0.4, up: r * 0.4, down: r * 0.4, x, y },
        ],
        { colour, glow: 0.5 },
        { sides: 6 },
      );
    lamp(side * 5.66, 0.05, 3.5, side < 0 ? 0xff1c0c : 0x08e040);
    lamp(side * 2.05, 3.02, 7.24, 0xffc890, 0.03);
  }
  return frame;
}

function enemyShape(kind: EnemyKind) {
  const frame = new Airframe();
  const hull: Finish = { colour: HULLS[kind], rough: 0.5, metal: 0.15, kind: BODY };
  const shade: Finish = { ...hull, colour: SHADES[kind] };
  const sheet: Finish = { ...hull, kind: WING };
  const trim: Finish = { colour: TRIM, rough: 0.5 };
  const metal: Finish = { colour: 0x4d4340, rough: 0.35, metal: 0.6 };
  const window: Finish = { colour: 0x1a1210, rough: 0.08, metal: 0.5 };
  const ring = (z: number, r: number, x = 0, y = 0): Slice => ({ z, wide: r, up: r, down: r, x, y });
  /** Wings with a bright tip, and a gap in front of what steers them. */
  const plate = (root: End, tip: End, thick: number, bright = 0.76) => {
    frame.wing(root, tip, sheet, { thick, chord: [0, 0.74], span: [0, bright], coarse: true });
    frame.wing(root, tip, trim, { thick, chord: [0, 0.74], span: [bright, 1], coarse: true });
    frame.wing(root, tip, shade, { thick, chord: [0.765, 1], span: [0.04, bright], coarse: true });
    frame.wing(root, tip, trim, { thick, chord: [0.765, 1], span: [bright, 1], coarse: true });
  };
  const jet = (x: number, y: number, z: number, r: number) => {
    frame.body([ring(z - 0.9, r * 1.08, x, y), ring(z - 0.1, r * 1.02, x, y), ring(z + 0.35, r * 0.86, x, y)], metal, {
      sides: 12, ends: false,
    });
    frame.body([ring(z - 0.4, r * 0.7, x, y), ring(z + 0.35, r * 0.84, x, y)], { ...rubber, glow: 0.05 }, {
      sides: 12, ends: false, inside: true,
    });
    frame.disc(x, y, z - 0.38, r * 0.72, { colour: 0xffb060, glow: 1 }, { colour: 0xe0601a, glow: 0.8 }, 12);
  };

  if (kind === 'cruiser') {
    // A round mouth with a cone in it, swept wings and one tall fin.
    frame.body([ring(-6.3, 0.6), ring(-6.15, 0.69), ring(-5.75, 0.74)], trim, { sides: 18, ends: false });
    frame.body([ring(-6.3, 0.6), ring(-5.3, 0.48)], { colour: 0x120a09, rough: 0.9 }, { sides: 18, ends: false, inside: true });
    frame.body([ring(-5.3, 0.5), ring(-5.29, 0.5)], rubber, { sides: 12 });
    frame.body([ring(-7.2, 0.02), ring(-6.6, 0.16), ring(-5.4, 0.36)], { colour: 0xb9a48c, rough: 0.4, metal: 0.3 }, { sides: 12 });
    frame.body(
      smoothed(
        [ring(-5.75, 0.74), { ...ring(-3.5, 0.88), up: 0.9 }, { ...ring(-0.5, 0.98), up: 0.95 }, ring(3, 0.88), ring(5, 0.66)],
        2,
      ),
      hull,
      { sides: 18, ends: false },
    );
    frame.body(
      smoothed(
        [
          { z: -2, wide: 0.34, up: 0.72, down: 0.1, y: 0.5 },
          { z: 1.5, wide: 0.3, up: 0.55, down: 0.1, y: 0.5 },
          { z: 4.6, wide: 0.12, up: 0.2, down: 0.1, y: 0.5 },
        ],
        2,
      ),
      shade,
      { sides: 10 },
    );
    canopy(frame, window, trim, -4.5, 2.6, 0.42, 0.72, 0.62);
    plate([0.75, -0.1, -2.9, 4.2], [4.9, -0.32, 3, 4.6], 0.17);
    frame.wing([0, 0.6, 0.8, 4.9], [0, 3.5, 4.2, 5.7], sheet, { thick: 0.13, chord: [0, 0.72], span: [0, 0.74], both: false, coarse: true });
    frame.wing([0, 0.6, 0.8, 4.9], [0, 3.5, 4.2, 5.7], trim, { thick: 0.13, chord: [0, 0.72], span: [0.74, 1], both: false, coarse: true });
    frame.wing([0, 0.6, 0.8, 4.9], [0, 3.5, 4.2, 5.7], shade, { thick: 0.13, chord: [0.75, 1], span: [0.08, 1], both: false, coarse: true });
    frame.wing([0.6, 0, 3.4, 5.2], [2.5, -0.1, 4.9, 5.8], shade, { thick: 0.08, coarse: true });
    frame.wing([0.4, -0.6, 2.6, 4.6], [0.9, -1.35, 3.9, 4.8], shade, { thick: 0.07, coarse: true });
    // Fuel tanks under the wings.
    for (const x of [-2.5, 2.5]) {
      const tank = (z: number, r: number) => ring(z, r, x, -0.68);
      frame.body([tank(-2.2, 0.03), tank(-1.4, 0.22), tank(-0.2, 0.28), tank(1.4, 0.26), tank(2.8, 0.05)], trim, { sides: 10 });
      frame.wing([x, -0.18, -0.2, 1.8], [x, -0.5, 0, 1.6], shade, { thick: 0.06, both: false, coarse: true });
    }
    jet(0, 0, 5.2, 0.62);
  } else if (kind === 'weaver') {
    // A needle nose, a square mouth on each side, and wings that sweep forwards.
    frame.body(
      smoothed(
        [
          { z: -7.4, wide: 0.04, up: 0.04, down: 0.04, y: -0.1, colour: SHADES.weaver },
          { z: -5.8, wide: 0.36, up: 0.3, down: 0.28, y: -0.06 },
          { z: -3.6, wide: 0.6, up: 0.56, down: 0.44 },
          { z: -1, wide: 0.8, up: 0.7, down: 0.55 },
          { z: 2.6, wide: 0.8, up: 0.58, down: 0.52 },
          { z: 5, wide: 0.58, up: 0.48, down: 0.48 },
        ],
        2,
      ),
      hull,
      { square: 2.5, sides: 16 },
    );
    frame.body([{ ...ring(-7.6, 0.03), y: -0.1 }, { ...ring(-6.4, 0.255), y: -0.08 }], shade, { sides: 12 });
    canopy(frame, window, shade, -4.7, 2.9, 0.36, 0.6, 0.4);
    for (const side of [1, -1]) {
      const at = { x: side * 1.05, y: -0.05, square: 5 };
      frame.body(
        [
          { z: -2.6, wide: 0.36, up: 0.44, down: 0.42, ...at },
          { z: 0, wide: 0.42, up: 0.46, down: 0.42, ...at },
          { z: 3.6, wide: 0.3, up: 0.4, down: 0.38, ...at, x: side * 0.7, square: 3 },
        ],
        hull,
        { sides: 12 },
      );
      frame.body([{ z: -2.75, wide: 0.38, up: 0.46, down: 0.44, ...at }, { z: -2.5, wide: 0.4, up: 0.48, down: 0.46, ...at }], trim, {
        sides: 12, ends: false,
      });
      frame.body([{ z: -2.75, wide: 0.38, up: 0.46, down: 0.44, ...at }, { z: -2.59, wide: 0.29, up: 0.35, down: 0.33, ...at }], rubber, {
        sides: 12, ends: false, inside: true,
      });
      frame.body([{ z: -2.62, wide: 0.33, up: 0.4, down: 0.38, ...at }, { z: -2.61, wide: 0.33, up: 0.4, down: 0.38, ...at }], rubber, {
        sides: 12,
      });
    }
    // Dark stripes across the wings, narrower towards the tips.
    const [root, tip]: End[] = [[0.9, 0.12, 0.4, 4.3], [5.1, 0.85, -2.1, -0.4]];
    const stops = [0, 0.26, 0.36, 0.52, 0.6, 0.74, 0.8, 1];
    for (let i = 0; i < stops.length - 1; i++) {
      const finish = i === stops.length - 2 ? trim : i % 2 ? shade : sheet;
      frame.wing(root, tip, finish, { thick: 0.17, chord: [0, 0.76], span: [stops[i], stops[i + 1]], coarse: true, open: i < stops.length - 2 });
    }
    frame.wing(root, tip, shade, { thick: 0.17, chord: [0.785, 1], span: [0.05, 0.96], coarse: true });
    frame.wing([0.55, 0.2, -4.3, -2.9], [2.6, 0.5, -3.1, -2.4], trim, { thick: 0.07, coarse: true });
    const fins: [End, End] = [[0.75, 0.35, 2.4, 5], [2.05, 2.7, 4.5, 5.6]];
    frame.wing(...fins, sheet, { thick: 0.1, span: [0, 0.68], coarse: true });
    frame.wing(...fins, trim, { thick: 0.1, span: [0.68, 1], coarse: true });
    jet(0, 0, 5.2, 0.5);
  } else {
    // A broad flying wing with an engine on each shoulder and a cluster of guns under each side.
    frame.body(
      smoothed(
        [
          { z: -6.4, wide: 0.3, up: 0.14, down: 0.2, y: -0.1 },
          { z: -5.6, wide: 0.9, up: 0.42, down: 0.42, y: -0.05 },
          { z: -3.4, wide: 1.35, up: 0.72, down: 0.55 },
          { z: 0, wide: 1.45, up: 0.78, down: 0.6 },
          { z: 3.2, wide: 1.2, up: 0.56, down: 0.5 },
          { z: 5.2, wide: 0.8, up: 0.3, down: 0.3 },
        ],
        2,
      ),
      hull,
      { square: 2.8, sides: 18 },
    );
    canopy(frame, window, trim, -5.2, 2.5, 0.6, 0.56, 0.42);
    // A chin with a lamp-like sight in it.
    frame.body([ring(-5.7, 0.16, 0, -0.5), ring(-5.4, 0.26, 0, -0.5), ring(-4.2, 0.2, 0, -0.45)], shade, { sides: 10 });
    plate([1, 0, -3.6, 4.4], [6.9, 0.35, 3, 4.8], 0.36, 0.84);
    frame.wing([6.75, 0.34, 2.7, 4.9], [7.1, 1.35, 4, 5.1], trim, { thick: 0.07, coarse: true });
    frame.wing([2.7, 0.3, 1.9, 4.8], [3.1, 2.2, 3.9, 5.2], shade, { thick: 0.12, span: [0, 0.7], coarse: true });
    frame.wing([2.7, 0.3, 1.9, 4.8], [3.1, 2.2, 3.9, 5.2], trim, { thick: 0.12, span: [0.7, 1], coarse: true });
    for (const side of [1, -1]) {
      const x = side * 1.75;
      const pod = (z: number, r: number) => ring(z, r, x, 0.62);
      frame.body([pod(-1.9, 0.5), pod(-0.4, 0.6), pod(2.4, 0.56), pod(4.2, 0.42)], hull, { sides: 14, ends: false });
      frame.body([pod(-2.15, 0.47), pod(-1.85, 0.53)], trim, { sides: 14, ends: false });
      frame.body([pod(-2.15, 0.47), pod(-1.5, 0.38)], rubber, { sides: 14, ends: false, inside: true });
      frame.body([pod(-1.5, 0.42), pod(-1.49, 0.42)], rubber, { sides: 10 });
      frame.body([pod(-2, 0.03), pod(-1.5, 0.17)], metal, { sides: 8 });
      jet(x, 0.62, 4.3, 0.42);

      const gun = side * 3.5;
      const barrel = (z: number, r: number, dx = 0, dy = 0) => ring(z, r, gun + dx, -0.5 + dy);
      frame.body([barrel(-2.2, 0.36), barrel(-1.9, 0.42), barrel(1.4, 0.38), barrel(2.8, 0.12)], shade, { sides: 12 });
      frame.body([barrel(-2.3, 0.37), barrel(-2.1, 0.4)], trim, { sides: 12 });
      for (const [dx, dy] of [[0, 0.17], [0.16, -0.1], [-0.16, -0.1]]) {
        frame.body([barrel(-4.4, 0.085, dx, dy), barrel(-2.2, 0.085, dx, dy)], metal, { sides: 7 });
      }
      frame.body([barrel(-3.9, 0.29), barrel(-3.75, 0.29)], shade, { sides: 10 });
      frame.wing([gun, 0.1, -1.4, 2], [gun, -0.3, -1.2, 1.8], shade, { thick: 0.1, both: false, coarse: true });
    }
  }
  return frame;
}

/** An enemy's canopy, with a frame across it. */
function canopy(frame: Airframe, glass: Finish, bar: Finish, z: number, long: number, wide: number, up: number, y: number) {
  const at = (t: number, size: number): Slice => ({ z: z + long * t, wide: wide * size, up: up * size, down: 0.1, y });
  const slices = [at(0, 0.15), at(0.16, 0.62), at(0.38, 0.95), at(0.6, 1), at(1, 0.6)];
  frame.body(slices, glass, { sides: 12 });
  for (const t of [0.36, 0.7]) frame.body([at(t, 1.04), at(t + 0.05, 1.05)], bar, { sides: 12 });
}

/** The details that only the player's jet has, because it is always near. */
function markings(tone: Node<'vec3'>, kind: Node<'float'>) {
  const colour = tone.toVar();
  const place = positionGeometry;
  const across = abs(place.x).toVar();
  const is = (wanted: number) => kind.sub(wanted).abs().lessThan(0.5);
  /** 1 inside a shape and 0 outside, from the distance to its edge. */
  const inside = (distance: Node<'float'>) => distance.div(max(fwidth(distance), 1e-4)).negate().add(0.5).clamp(0, 1);
  const lay = (hex: number, share: Node<'float'>) => {
    const { r, g, b } = new Color(hex);
    colour.assign(mix(colour, vec3(r, g, b), share));
  };
  /** The badge: a white mountain on a teal lake, in a pale ring. */
  const badge = (at: Node<'vec2'>, size: number) => {
    const far = at.length().toVar();
    lay(SLATE, inside(far.sub(size)));
    lay(0xc9cdca, inside(far.sub(size * 0.93)));
    lay(TEAL, inside(far.sub(size * 0.76)));
    const slope = (x: number, y: number) => abs(at.x.sub(x * size)).mul(0.8).add(at.y.sub(y * size).mul(0.6));
    const peaks = min(slope(-0.14, 0.42), slope(0.24, 0.16));
    lay(0xd9dcd8, inside(max(max(peaks, at.y.negate().sub(size * 0.3)), far.sub(size * 0.7))));
  };

  // Darker paint on top, in sharp angles that point forwards.
  const top = normalGeometry.y.greaterThan(0.25);
  If(is(WING).and(top), () => {
    lay(SLATE, inside(place.z.sub(across.mul(1.05)).add(1.55)));
    badge(vec2(place.x.sign().mul(across.sub(3.35)), place.z.sub(1.95).negate()), 0.62);
    // Where the crew may walk.
    const walk = abs(across.sub(1.98)).sub(0.022);
    lay(RUBBER, inside(max(walk, abs(place.z.sub(1.2)).sub(1.75))).mul(step(0.35, fract(place.z.mul(2.4)))));
  });
  If(is(FIN), () => badge(vec2(place.z.sub(5.02), place.y.sub(1.5)), 0.5));
  If(is(BODY).and(top), () => {
    const edge = across.sub(0.62).add(abs(fract(place.z.mul(0.3)).sub(0.5)).mul(0.5));
    lay(SLATE, inside(max(edge, place.z.add(7).negate())));
    // Over the engines too, behind a slanting edge.
    lay(SLATE, inside(float(2.6).sub(place.z).add(across.mul(1.05))));
  });
  return colour;
}

/** What shows through the canopy: a pilot in a seat, found by following each ray inside. */
function throughGlass(ray: Node<'vec3'>) {
  const from = positionGeometry;
  const colour = vec3(...COCKPIT).toVar();
  const ball = (middle: Node<'vec3'>, radius: number) => {
    const to = middle.sub(from);
    const near = dot(to, ray);
    return dot(to, to).sub(near.mul(near)).sqrt().sub(radius);
  };
  // The seat, as a tall soft box, then the helmet over it with its visor in front.
  const reach = float(-3.86).sub(from.z).div(ray.z.abs().max(0.05).mul(ray.z.sign()));
  const seat = from.add(ray.mul(reach)).toVar();
  const beside = max(abs(seat.x).sub(0.2), abs(seat.y.sub(0.78)).sub(0.36));
  colour.assign(mix(vec3(...SEAT), colour, smoothstep(-0.02, 0.02, beside)));
  colour.assign(mix(vec3(...HELMET), colour, smoothstep(-0.015, 0.015, ball(vec3(0, 0.98, -4.15), 0.17))));
  colour.assign(mix(vec3(...VISOR), colour, smoothstep(-0.015, 0.015, ball(vec3(0, 0.96, -4.22), 0.145))));
  return colour;
}

function paint(air: Air, burn: Node<'float'>, flash?: Node<'float'>) {
  const material = new MeshStandardNodeMaterial();
  const finish = attribute<'vec3'>('finish', 'vec3');
  const tone = attribute<'vec3'>('color', 'vec3');
  const surface = attribute<'vec3'>('skin', 'vec3');
  const place = positionGeometry;

  /** The painted colour, and in alpha how much rougher or smoother this spot is. */
  const painted = Fn(() => {
    const kind = surface.z;
    const metres = surface.xy;
    const pixel = max(fwidth(metres), 1e-4).toVar();
    const isPanel = smoothstep(0.5, 0.6, kind).mul(step(kind, 3.5)).toVar();
    const colour = (flash ? tone : markings(tone, kind)).toVar();

    // Plates that overlap like bricks, each a slightly different shade.
    const size = vec2(PANELS.along, PANELS.across);
    const row = floor(metres.y.div(size.y));
    const cell = vec2(metres.x.div(size.x).add(fract(row.mul(0.37)).mul(1.7)), metres.y.div(size.y)).toVar();
    const plate = floor(cell);
    const chance = fract(sin(dot(plate, vec2(12.99, 78.23))).mul(4375.5)).toVar();
    const off = fract(cell).sub(0.5).abs().sub(0.5).abs().mul(size).toVar();
    // Seams thinner than a pixel fade instead of flickering.
    const line = (distance: Node<'float'>, wide: number, pixels: Node<'float'>) =>
      float(wide).add(pixels.mul(0.5)).sub(distance).div(pixels).clamp(0, 1).mul(min(1, float(wide * 2).div(pixels)));
    const seams = max(line(off.x, 0.014, pixel.x), line(off.y, 0.014, pixel.y)).toVar();
    const near = smoothstep(0.5, 0.15, pixel.x.max(pixel.y));
    colour.mulAssign(chance.sub(0.5).mul(0.22).mul(near).mul(isPanel).add(1));
    colour.mulAssign(seams.mul(isPanel).mul(-0.62).add(1));

    // Grime, drawn out along the way the air flows.
    const grime = air.patterns.sample(flash ? place.xz.div(vec2(5, 9)) : place.xz.add(place.yy).div(vec2(2.2, 14))).g.toVar();
    colour.mulAssign(grime.sub(0.5).mul(flash ? 0.35 : 0.5).add(1));
    if (!flash) {
      // Rivets beside the seams, only for as long as they are big enough to see.
      const close = smoothstep(0.022, 0.009, pixel.x.max(pixel.y)).mul(isPanel);
      const stud = vec2(fract(metres.x.div(0.09)).sub(0.5).mul(0.09), off.y.sub(0.05)).length();
      const other = vec2(fract(metres.y.div(0.09)).sub(0.5).mul(0.09), off.x.sub(0.05)).length();
      colour.mulAssign(smoothstep(0.016, 0.008, min(stud, other)).mul(close).mul(-0.3).add(1));
      // Soot from the engines, over the tail.
      const smoky = smoothstep(3.2, 6.2, place.z).mul(smoothstep(2.6, 0.8, abs(place.x))).mul(smoothstep(1.6, 0.4, place.y));
      const sooty = smoky.mul(smoothstep(0.2, 0.75, grime)).mul(1.1).mul(isPanel).clamp(0, 0.85);
      colour.assign(mix(colour, vec3(0.018, 0.015, 0.013), sooty));
    }
    return vec4(colour, chance.sub(0.5).mul(isPanel).mul(0.16).add(seams.mul(isPanel).mul(0.2)));
  })().toVar();

  material.colorNode = painted.rgb;
  material.roughnessNode = finish.x.add(painted.a).clamp(0.05, 1);
  material.metalnessNode = finish.y;
  material.emissiveNode = Fn(() => {
    // The sky and the lake, seen in the paint and most of all in the glass.
    const toEye = normalize(cameraPosition.sub(positionWorld)).toVar();
    const normal = normalize(normalWorld).toVar();
    const ray = reflect(toEye.negate(), normal).toVar();
    const facing = max(dot(normal, toEye), 0);
    const edge = pow(facing.oneMinus(), 4).toVar();
    const seen = mix(vec3(0.07, 0.11, 0.1), air.mist(ray).mul(0.9), smoothstep(-0.15, 0.25, ray.y));
    const polish = finish.x.oneMinus().mul(edge.mul(0.3).add(finish.y.mul(0.3)).add(0.03));
    // A rim of sunlight, only on the edges that the sun can reach.
    const rim = pow(facing.oneMinus(), 3).mul(max(dot(normal, air.sun).add(0.25), 0));
    const light = seen.mul(polish).add(vec3(1, 0.76, 0.48).mul(rim).mul(0.14)).add(tone.mul(finish.z).mul(burn)).toVar();
    if (flash) {
      // Enemies keep some of their own colour in shade and mist, so that they can be seen in time.
      return light.add(painted.rgb.mul(ENEMY_GLOW)).add(vec3(1.6, 1.2, 0.7).mul(flash));
    }
    If(surface.z.greaterThan(3.5), () => {
      const eye = modelWorldMatrixInverse.mul(vec4(cameraPosition, 1)).xyz;
      light.addAssign(throughGlass(normalize(positionGeometry.sub(eye))).mul(edge.oneMinus()));
    });
    return light;
  })();
  const own = flash ? tone.mul(ENEMY_GLOW).add(vec3(1.6, 1.2, 0.7).mul(flash)) : tone.mul(0.12);
  const glow = own.add(tone.mul(finish.z).mul(burn));
  setPlain(material, plainMaterial(air, tone, { normal: normalWorld, glow }));
  return material;
}

export const MOST_ENEMIES = 12;

export function createPlanes(air: Air) {
  /** How hard the player's engines burn. */
  const burn = uniform(4);
  const player = new Mesh(playerShape().build(), paint(air, burn));
  player.castShadow = true;
  player.frustumCulled = false;

  const enemy = (kind: EnemyKind) => {
    // Lit up for a moment after a hit.
    const flash = new InstancedBufferAttribute(new Float32Array(MOST_ENEMIES), 1);
    flash.setUsage(DynamicDrawUsage);
    const material = paint(air, uniform(3), instancedBufferAttribute<'float'>(flash, 'float'));
    const mesh = new InstancedMesh(enemyShape(kind).build(), material, MOST_ENEMIES);
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.frustumCulled = false;
    return { mesh, flash };
  };
  const enemies = { cruiser: enemy('cruiser'), weaver: enemy('weaver'), gunner: enemy('gunner') };
  return { player, burn, enemies };
}

/** Places on the player's jet, from its middle. */
export const WING_TIP = [5.8, -0.07, 4.6] as const;
export const ENGINE = [0.7, -0.02, 7.65] as const;
