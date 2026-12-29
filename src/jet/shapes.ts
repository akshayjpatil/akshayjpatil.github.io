/** What stands on the land of the later stages. Every shape is 1 high, or 1 from its middle to its edge. */
import { IcosahedronGeometry } from 'three/webgpu';
import type { StageId } from '../lib/stages';
import { mix, noise, randomFrom } from './noise';
import { Shape, type Shapes } from './plants';

type Point = [x: number, y: number, z: number];

const minus = (a: Point, b: Point): Point => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Point, b: Point): Point => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

/** One flat face, its corners anticlockwise as seen from outside. */
function face(shape: Shape, corners: Point[], tone: (point: Point) => number, wood = 0) {
  for (let i = 2; i < corners.length; i++) {
    const [a, b, c] = [corners[0], corners[i - 1], corners[i]];
    const normal = cross(minus(b, a), minus(c, a));
    for (const point of [a, b, c]) shape.corner(point, normal, tone(point), wood);
  }
}

interface Knot {
  at: Point;
  radius: number;
}

/** A round limb through some knots. `ribs` are the furrows of a cactus. */
function limb(shape: Shape, knots: Knot[], sides: number, tone: number, ribs = 0) {
  const ring = ({ at, radius }: Knot, side: number): { point: Point; out: Point; tone: number } => {
    const angle = (side / sides) * Math.PI * 2;
    const deep = side % 2 ? ribs : 0;
    const out: Point = [Math.cos(angle), 0, Math.sin(angle)];
    const reach = radius * (1 - deep);
    return { point: [at[0] + out[0] * reach, at[1], at[2] + out[2] * reach], out, tone: tone * (1 - deep * 1.6) };
  };
  for (let i = 1; i < knots.length; i++) {
    for (let side = 0; side < sides; side++) {
      const [a, b] = [ring(knots[i - 1], side), ring(knots[i - 1], (side + 1) % sides)];
      const [c, d] = [ring(knots[i], side), ring(knots[i], (side + 1) % sides)];
      for (const { point, out, tone: shade } of [a, c, b, b, c, d]) shape.corner(point, out, shade);
    }
  }
}

/** A tall cactus with a few arms that turn upwards. */
function cactus(fine: boolean) {
  const shape = new Shape();
  const [sides, ribs] = fine ? [12, 0.24] : [4, 0];
  const column = (x: number, z: number, foot: number, top: number, radius: number) =>
    [
      { at: [x, foot, z], radius: radius * 0.86 },
      { at: [x, mix(foot, top, 0.6), z], radius },
      { at: [x, top - radius * 0.7, z], radius: radius * 0.85 },
      { at: [x, top, z], radius: radius * 0.2 },
    ] as Knot[];
  limb(shape, column(0, 0, -0.05, 1, 0.068), sides, 1, ribs);
  for (const [angle, foot, top, reach] of [
    [0.4, 0.36, 0.78, 0.19],
    [3.3, 0.48, 0.9, 0.17],
    [1.9, 0.27, 0.52, 0.15],
  ]) {
    const [x, z] = [Math.cos(angle) * reach, Math.sin(angle) * reach];
    const elbow: Knot[] = [
      { at: [x * 0.2, foot - 0.03, z * 0.2], radius: 0.036 },
      { at: [x * 0.75, foot - 0.005, z * 0.75], radius: 0.044 },
    ];
    limb(shape, [...elbow, ...column(x, z, foot + 0.05, top, 0.046)], fine ? 8 : 3, 0.96, ribs);
  }
  return shape.build();
}

/** A clump of stiff, dry blades. */
function tuft(blades: number) {
  const random = randomFrom(blades);
  const shape = new Shape();
  for (let i = 0; i < blades; i++) {
    const angle = i * 2.4;
    const lean = Math.sqrt((i + 0.5) / blades) * 1.25;
    const long = 0.75 + random() * 0.35;
    const [x, z] = [Math.cos(angle), Math.sin(angle)];
    const tip: Point = [x * Math.sin(lean) * long, 0.06 + Math.cos(lean) * long, z * Math.sin(lean) * long];
    const wide = 0.075;
    const normal = [x * 0.6, 1, z * 0.6];
    shape.corner([-z * wide + x * 0.05, 0, x * wide + z * 0.05], normal, 0.5);
    shape.corner(tip, normal, 1.25);
    shape.corner([z * wide + x * 0.05, 0, -x * wide + z * 0.05], normal, 0.5);
  }
  return shape.build();
}

/** A spruce whose branches carry snow. The "wood" of its corners is painted as snow. */
function snowySpruce(skirts: number, points: number) {
  const random = randomFrom(skirts * 17 + points);
  const shape = new Shape();
  for (let k = 0; k < skirts; k++) {
    const t = k / skirts;
    const foot = 0.07 + t * 0.78;
    const top = Math.min(1, foot + 1.6 / skirts);
    const wide = 0.17 * Math.pow(1 - t, 0.8) + 0.02;
    const spin = random() * 7;
    const rim = Array.from({ length: points * 2 }, (_, i): Point => {
      const angle = spin + (i / (points * 2)) * Math.PI * 2;
      const reach = wide * (i % 2 ? 0.6 : 0.95 + random() * 0.3);
      return [Math.cos(angle) * reach, foot + (i % 2 ? 0.03 : -0.045), Math.sin(angle) * reach];
    });
    rim.forEach((a, i) => {
      const next = (i + 1) % rim.length;
      const b = rim[next];
      const up = wide * 1.3;
      shape.corner([0, top, 0], [a[0] + b[0], up, a[2] + b[2]], 1, 0.96);
      shape.corner(b, [b[0], up, b[2]], 0.9, next % 2 ? 0.05 : 0.8);
      shape.corner(a, [a[0], up, a[2]], 0.9, i % 2 ? 0.05 : 0.8);
    });
  }
  return shape.build();
}

/** A tree that burnt: a bent trunk and the stumps of its branches. */
function charredTree(fine: boolean) {
  const random = randomFrom(23);
  const shape = new Shape();
  const bend = (y: number): Point => [Math.sin(y * 3) * 0.035, y, Math.sin(y * 4 + 1) * 0.028];
  const trunk = [-0.05, 0.3, 0.62, 0.9, 1].map((y) => ({ at: bend(y), radius: 0.03 * (1.06 - y) }));
  limb(shape, trunk, fine ? 6 : 3, 1);
  for (let i = 0; i < (fine ? 9 : 4); i++) {
    const y = 0.3 + (i / (fine ? 9 : 4)) * 0.6;
    const angle = i * 2.3;
    const long = (0.12 + random() * 0.16) * (1.25 - y);
    const from = bend(y);
    const middle: Point = [from[0] + Math.cos(angle) * long, y + long * 0.35, from[2] + Math.sin(angle) * long];
    const tip: Point = [middle[0] + Math.cos(angle) * long * 0.3, y + long * 1.1, middle[2] + Math.sin(angle) * long * 0.3];
    limb(shape, [{ at: from, radius: 0.012 }, { at: middle, radius: 0.007 }, { at: tip, radius: 0.001 }], 3, 0.9);
  }
  return shape.build();
}

/** Black columns with six sides, broken off at different heights. */
function basalt(columns: number) {
  const random = randomFrom(9);
  const shape = new Shape();
  for (let i = 0; i < columns; i++) {
    const far = Math.sqrt(i / columns) * 0.3;
    const [x, z] = [Math.cos(i * 2.4) * far, Math.sin(i * 2.4) * far];
    const top = (1 - far * 1.9) * (0.8 + random() * 0.25);
    const radius = 0.32 / Math.sqrt(columns);
    const ring = (y: number, tilt: number) =>
      Array.from({ length: 6 }, (_, side): Point => {
        const angle = (-side / 6) * Math.PI * 2;
        return [x + Math.cos(angle) * radius, y + Math.cos(angle) * tilt, z + Math.sin(angle) * radius];
      });
    const [foot, head] = [ring(-0.15, 0), ring(top, 0.03)];
    const tone = ([, y]: Point) => 0.55 + y * 0.6;
    face(shape, head, () => 1.5);
    foot.forEach((corner, side) => {
      const next = (side + 1) % 6;
      face(shape, [corner, foot[next], head[next], head[side]], tone);
    });
  }
  return shape.build();
}

/** A piece of a glacier, split along flat planes. */
function iceberg(detail: number) {
  const shape = new Shape();
  const ball = new IcosahedronGeometry(1, detail);
  const at = ball.getAttribute('position');
  const corner = (i: number): Point => {
    const [x, y, z] = [at.getX(i), at.getY(i), at.getZ(i)];
    const lump = 0.78 + 0.62 * noise(x * 2.3 + 50, y * 1.9 + z * 2.6 + 50, 256, 256);
    // One side leans over the other.
    const tall = y > 0 ? 0.62 + 0.42 * x + 0.2 * z : 0.3;
    return [x * lump * 0.72, Math.max(y * tall * lump * 1.15, -0.2), z * lump * 0.52];
  };
  for (let i = 0; i < at.count; i += 3) {
    face(shape, [corner(i), corner(i + 1), corner(i + 2)], ([, y]) => (y < 0.07 ? 0.62 : 0.86 + y * 0.35));
  }
  return shape.build();
}

/** A flat piece of sea ice, 1 from its middle to its edge. */
function floe() {
  const random = randomFrom(41);
  const shape = new Shape();
  const rim = Array.from({ length: 9 }, (_, i) => {
    const angle = (-i / 9) * Math.PI * 2 + random() * 0.4;
    const reach = 0.72 + random() * 0.32;
    return [Math.cos(angle) * reach, Math.sin(angle) * reach];
  });
  const [top, foot] = [0.19, 0.06];
  face(shape, rim.map(([x, z]): Point => [x, top, z]), () => 1.05);
  rim.forEach(([x, z], i) => {
    const [nextX, nextZ] = rim[(i + 1) % rim.length];
    face(shape, [[x, foot, z], [nextX, foot, nextZ], [nextX, top, nextZ], [x, top, z]], () => 0.62);
  });
  return shape.build();
}

/** The lake's own shapes are in `plants.ts`, and stand in for any that a stage leaves out. */
export const shapesOf = (stage: StageId): Partial<Shapes> => {
  if (stage === 'canyon') {
    return { conifers: [cactus(true), cactus(false)], broadleaves: [tuft(26), tuft(9)], saplings: [cactus(false)] };
  }
  if (stage === 'fjord') {
    return {
      conifers: [snowySpruce(5, 6), snowySpruce(3, 3)],
      broadleaves: [iceberg(1), iceberg(0)],
      rocks: [floe()],
      saplings: [snowySpruce(3, 4)],
    };
  }
  if (stage === 'lava') {
    return { conifers: [charredTree(true), charredTree(false)], broadleaves: [basalt(12), basalt(4)] };
  }
  return {};
};
