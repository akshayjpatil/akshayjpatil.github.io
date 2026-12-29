/**
 * The aircraft, shaped here from cross-sections and thin wings. They are not
 * models of any real ones. Noses point towards -z, and sizes are in metres.
 */
import {
  BufferAttribute,
  BufferGeometry,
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
  Fn,
  fract,
  instancedBufferAttribute,
  max,
  mix,
  normalize,
  normalWorld,
  positionGeometry,
  positionWorld,
  pow,
  reflect,
  smoothstep,
  uniform,
  vec2,
  vec3,
} from 'three/tsl';
import type { EnemyKind } from '../lib/jet';
import type { Air } from './air';
import { plainMaterial, setPlain } from './plain';

interface Finish {
  colour: number;
  /** 0 is a mirror and 1 is chalk. */
  rough?: number;
  metal?: number;
  glow?: number;
}

/** One cross-section: how far back it is, half its width, and how far it reaches up and down. */
interface Slice {
  z: number;
  wide: number;
  up: number;
  down: number;
  y?: number;
  x?: number;
}

class Airframe {
  private points: number[] = [];
  private normals: number[] = [];
  private colours: number[] = [];
  private finishes: number[] = [];

  private add(points: number[][], order: number[], finish: Finish, smooth: boolean) {
    const { colour, rough = 0.5, metal = 0.1, glow = 0 } = finish;
    let geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(points.flat()), 3));
    geometry.setIndex(order);
    if (smooth) geometry.computeVertexNormals();
    geometry = geometry.toNonIndexed();
    if (!smooth) geometry.computeVertexNormals();
    this.points.push(...geometry.getAttribute('position').array);
    this.normals.push(...geometry.getAttribute('normal').array);
    const { r, g, b } = new Color(colour);
    for (let i = 0; i < order.length; i++) {
      this.colours.push(r, g, b);
      this.finishes.push(rough, metal, glow);
    }
  }

  /** A body through the given cross-sections. A larger `square` gives it flatter sides. */
  body(slices: Slice[], finish: Finish, { square = 2, sides = 16, ends = true, inside = false } = {}) {
    const points: number[][] = [];
    const order: number[] = [];
    slices.forEach(({ z, wide, up, down, y = 0, x = 0 }, row) => {
      for (let i = 0; i < sides; i++) {
        const angle = (i / sides) * Math.PI * 2;
        const [c, s] = [Math.cos(angle), Math.sin(angle)];
        const bend = (v: number) => Math.sign(v) * Math.abs(v) ** (2 / square);
        points.push([x + bend(c) * wide, y + bend(s) * (s > 0 ? up : down), z]);
        if (!row) continue;
        const next = (i + 1) % sides;
        const [a, b] = [(row - 1) * sides + i, (row - 1) * sides + next];
        const [d, e] = [row * sides + i, row * sides + next];
        order.push(...(inside ? [a, d, b, b, d, e] : [a, b, d, b, e, d]));
      }
    });
    if (ends) {
      for (const row of [0, slices.length - 1]) {
        const { z, y = 0, x = 0 } = slices[row];
        const heart = points.push([x, y, z]) - 1;
        for (let i = 0; i < sides; i++) {
          const [a, b] = [row * sides + i, row * sides + ((i + 1) % sides)];
          order.push(...(row ? [heart, a, b] : [heart, b, a]));
        }
      }
    }
    this.add(points, order, finish, true);
  }

  /** A flat round end that faces back, such as the inside of an engine. */
  disc(x: number, y: number, z: number, radius: number, finish: Finish) {
    const points = [[x, y, z]];
    const order: number[] = [];
    for (let i = 0; i < 14; i++) {
      const angle = (i / 14) * Math.PI * 2;
      points.push([x + Math.cos(angle) * radius, y + Math.sin(angle) * radius, z]);
      order.push(0, i + 1, ((i + 1) % 14) + 1);
    }
    this.add(points, order, finish, false);
  }

  /**
   * A wing or a fin: a thin plate, thickest a third of the way back, from its
   * root to its tip. Both ends are given as [x, y, front z, back z].
   */
  wing(root: number[], tip: number[], thick: number, finish: Finish, both = true) {
    const [rx, ry, rf, rb] = root;
    const [tx, ty, tf, tb] = tip;
    // Across the plate, at right angles to the line from root to tip.
    const length = Math.hypot(tx - rx, ty - ry);
    const [ox, oy] = [-(ty - ry) / length, (tx - rx) / length];
    for (const side of both ? [1, -1] : [1]) {
      const chord = (x: number, y: number, front: number, back: number, depth: number) => {
        const thickest = front + (back - front) * 0.38;
        return [
          [x * side, y, front],
          [(x + ox * depth) * side, y + oy * depth, thickest],
          [x * side, y, back],
          [(x - ox * depth) * side, y - oy * depth, thickest],
        ];
      };
      const points = [...chord(rx, ry, rf, rb, thick), ...chord(tx, ty, tf, tb, thick * 0.35)];
      const order: number[] = [];
      for (let i = 0; i < 4; i++) {
        const j = (i + 1) % 4;
        order.push(...(side > 0 ? [i, j, i + 4, j, j + 4, i + 4] : [i, i + 4, j, j, i + 4, j + 4]));
      }
      order.push(...(side > 0 ? [4, 5, 6, 4, 6, 7] : [4, 6, 5, 4, 7, 6]));
      this.add(points, order, finish, false);
    }
  }

  build() {
    const geometry = new BufferGeometry();
    for (const [name, values] of [
      ['position', this.points],
      ['normal', this.normals],
      ['color', this.colours],
      ['finish', this.finishes],
    ] as const) {
      geometry.setAttribute(name, new BufferAttribute(new Float32Array(values), 3));
    }
    geometry.computeBoundingSphere();
    return geometry;
  }
}

/** Part of the way along a wing, for painting its tip another colour. */
const between = (a: number[], b: number[], t: number) => a.map((v, i) => v + (b[i] - v) * t);

function playerShape() {
  const frame = new Airframe();
  const skin = { colour: 0x7f8b96, rough: 0.55, metal: 0.05 };
  const back = { colour: 0x586672, rough: 0.58, metal: 0.05 };
  const dark = { colour: 0x2b333a, rough: 0.6 };
  const teal = { colour: 0x066056, rough: 0.6 };
  const steel = { colour: 0x4b4642, rough: 0.35, metal: 0.7 };

  frame.body(
    [
      { z: -9, wide: 0.04, up: 0.04, down: 0.04, y: -0.12 },
      { z: -8.2, wide: 0.24, up: 0.2, down: 0.22, y: -0.1 },
      { z: -7.1, wide: 0.46, up: 0.36, down: 0.4, y: -0.06 },
    ],
    dark,
  );
  frame.body(
    [
      { z: -7.1, wide: 0.46, up: 0.36, down: 0.4, y: -0.06 },
      { z: -5.6, wide: 0.68, up: 0.54, down: 0.58 },
      { z: -4, wide: 0.82, up: 0.72, down: 0.68 },
      { z: -2, wide: 0.98, up: 0.86, down: 0.7 },
      { z: 0.5, wide: 1.2, up: 0.82, down: 0.66 },
      { z: 3.5, wide: 1.28, up: 0.66, down: 0.6 },
      { z: 6, wide: 1.1, up: 0.44, down: 0.46 },
    ],
    skin,
    { square: 2.3, sides: 20 },
  );
  // A darker spine from the cockpit to the tail.
  frame.body(
    [
      { z: -3, wide: 0.4, up: 0.98, down: 0.1 },
      { z: -1, wide: 0.46, up: 1.12, down: 0.1 },
      { z: 2.5, wide: 0.42, up: 0.94, down: 0.1 },
      { z: 6.2, wide: 0.22, up: 0.5, down: 0.1 },
    ],
    back,
    { sides: 10 },
  );
  // The canopy.
  frame.body(
    [
      { z: -6.1, wide: 0.1, up: 0.05, down: 0.1, y: 0.42 },
      { z: -5.3, wide: 0.36, up: 0.44, down: 0.1, y: 0.42 },
      { z: -4.4, wide: 0.43, up: 0.66, down: 0.1, y: 0.42 },
      { z: -3.4, wide: 0.4, up: 0.66, down: 0.1, y: 0.44 },
      { z: -2.3, wide: 0.24, up: 0.5, down: 0.1, y: 0.46 },
    ],
    { colour: 0x16262f, rough: 0.08, metal: 0.5 },
    { sides: 14 },
  );
  for (const side of [1, -1]) {
    const x = side * 1.32;
    // The intake and the engine behind it.
    frame.body(
      [
        { z: -2.7, wide: 0.4, up: 0.5, down: 0.46, x, y: -0.12 },
        { z: -0.5, wide: 0.5, up: 0.56, down: 0.5, x, y: -0.1 },
        { z: 3, wide: 0.52, up: 0.54, down: 0.52, x: side * 1.18, y: -0.06 },
        { z: 5.8, wide: 0.5, up: 0.5, down: 0.5, x: side * 0.76, y: -0.02 },
      ],
      skin,
      { square: 4, sides: 16 },
    );
    frame.body(
      [
        { z: -2.76, wide: 0.33, up: 0.42, down: 0.38, x, y: -0.12 },
        { z: -2.72, wide: 0.33, up: 0.42, down: 0.38, x, y: -0.12 },
      ],
      { colour: 0x11161a, rough: 0.9 },
      { square: 4 },
    );
    const engine = side * 0.7;
    const ring = (z: number, r: number) => ({ z, wide: r, up: r, down: r, x: engine, y: -0.02 });
    frame.body([ring(5.6, 0.54), ring(6.6, 0.53), ring(7.5, 0.43)], steel, { ends: false });
    const throat = { colour: 0x2a1c14, rough: 0.8, glow: 0.35 };
    frame.body([ring(6.6, 0.4), ring(7.5, 0.43)], throat, { ends: false, inside: true });
    frame.disc(engine, -0.02, 6.7, 0.41, { colour: 0xffa54d, glow: 1 });
  }

  // Strakes that run into the wings, the wings, and the tail.
  frame.wing([0.6, 0.12, -5, 0.4], [1.75, 0.06, -1.3, 0.4], 0.07, skin);
  const [root, tip] = [[1.3, 0.05, -1.9, 4.3], [5.6, -0.12, 2.6, 4.35]];
  const band = between(root, tip, 0.8);
  frame.wing(root, band, 0.15, skin);
  frame.wing(band, tip, 0.05, teal);
  frame.wing([1.1, -0.02, 4.9, 7.4], [3.3, -0.12, 6.9, 8], 0.08, back);
  const [foot, top] = [[1.12, 0.4, 3.1, 6.5], [2.05, 3.05, 5.7, 7.2]];
  const stripe = between(foot, top, 0.76);
  frame.wing(foot, stripe, 0.1, back);
  frame.wing(stripe, top, 0.04, teal);
  return frame.build();
}

const HULLS = { cruiser: 0x99281c, weaver: 0xa8480f, gunner: 0x5c1f3f };

function enemyShape(kind: EnemyKind) {
  const frame = new Airframe();
  const hull = { colour: HULLS[kind], rough: 0.5, metal: 0.15 };
  const trim = { colour: 0xe08a2e, rough: 0.5 };
  const wide = kind === 'gunner' ? 1.45 : 1;
  frame.body(
    [
      { z: -6.5, wide: 0.08, up: 0.06, down: 0.08 },
      { z: -4.5, wide: 0.62 * wide, up: 0.5, down: 0.42 },
      { z: -1, wide: 0.95 * wide, up: 0.8, down: 0.62 },
      { z: 3, wide: 0.9 * wide, up: 0.62, down: 0.55 },
      { z: 5.4, wide: 0.6 * wide, up: 0.46, down: 0.46 },
    ],
    hull,
    { square: 2.6, sides: 14 },
  );
  frame.body(
    [
      { z: -4.2, wide: 0.1, up: 0.1, down: 0.1, y: 0.4 },
      { z: -3, wide: 0.36, up: 0.56, down: 0.1, y: 0.4 },
      { z: -1.2, wide: 0.24, up: 0.42, down: 0.1, y: 0.5 },
    ],
    { colour: 0x1c1410, rough: 0.1, metal: 0.5 },
    { sides: 10 },
  );
  frame.disc(0, 0, 5.45, 0.42, { colour: 0xff9a4a, glow: 1 });
  const plate = (root: number[], tip: number[], thick: number) => {
    const band = between(root, tip, 0.72);
    frame.wing(root, band, thick, hull);
    frame.wing(band, tip, thick * 0.4, trim);
  };
  if (kind === 'cruiser') {
    plate([0.6, 0, -2.4, 4.4], [4.9, -0.1, 3.6, 4.7], 0.15);
    frame.wing([0, 0.5, 1.4, 5], [0.001, 3.2, 4.4, 5.6], 0.09, trim, false);
  } else if (kind === 'weaver') {
    // Wings that sweep forwards, with small ones ahead of them.
    plate([0.6, 0.1, 0.6, 4.4], [4.9, 0.7, -1.6, 0.1], 0.14);
    frame.wing([0.5, 0.1, -3.6, -2.2], [2.2, 0.3, -2.7, -2], 0.07, trim);
    frame.wing([0.6, 0.4, 2.8, 5], [1.7, 2.5, 4.5, 5.5], 0.08, hull);
  } else {
    // A broad flying wing with a gun under each side.
    plate([0.9, 0, -3.4, 4.6], [6.8, 0.3, 3, 4.7], 0.32);
    frame.wing([2.2, 0.2, 2.2, 4.8], [2.5, 2, 4, 5.2], 0.09, trim);
    for (const x of [-2.6, 2.6]) {
      const tube = (z: number, r: number) => ({ z, wide: r, up: r, down: r, x, y: -0.4 });
      const slices = [tube(-3.8, 0.1), tube(-1.6, 0.14), tube(-1.4, 0.34), tube(2.4, 0.3)];
      frame.body(slices, { colour: 0x241a1c, rough: 0.6 }, { sides: 8 });
    }
  }
  return frame.build();
}

function paint(air: Air, burn: Node<'float'>, flash?: Node<'float'>) {
  const material = new MeshStandardNodeMaterial();
  const finish = attribute<'vec3'>('finish', 'vec3');
  const tone = attribute<'vec3'>('color', 'vec3');
  material.colorNode = Fn(() => {
    // Seams between the panels, and a little wear.
    const seam = (v: Node<'float'>, gap: number) =>
      smoothstep(0.012, 0.035, abs(fract(v.div(gap)).sub(0.5)));
    const seams = seam(positionGeometry.z, 1.55).mul(seam(abs(positionGeometry.x).add(0.35), 1.9));
    const wear = air.patterns.sample(positionGeometry.xz.div(vec2(5, 9))).g.sub(0.5).mul(0.35).add(1);
    const lines = mix(float1, seams.mul(0.35).add(0.65), smoothstep(0.2, 0.4, finish.x));
    return tone.mul(lines).mul(wear);
  })();
  material.roughnessNode = finish.x;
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
    const light = seen.mul(polish).add(vec3(1, 0.76, 0.48).mul(rim).mul(0.14)).add(tone.mul(finish.z).mul(burn));
    // Enemies keep some of their own colour in shade and mist, so that they can be seen in time.
    return flash ? light.add(tone.mul(0.7)).add(vec3(1.6, 1.2, 0.7).mul(flash)) : light;
  })();
  const own = flash ? tone.mul(0.7).add(vec3(1.6, 1.2, 0.7).mul(flash)) : tone.mul(0.12);
  const glow = own.add(tone.mul(finish.z).mul(burn));
  setPlain(material, plainMaterial(air, tone, { normal: normalWorld, glow }));
  return material;
}

const float1 = float(1);

export const MOST_ENEMIES = 12;

export function createPlanes(air: Air) {
  /** How hard the player's engines burn. */
  const burn = uniform(4);
  const player = new Mesh(playerShape(), paint(air, burn));
  player.castShadow = true;
  player.frustumCulled = false;

  const enemy = (kind: EnemyKind) => {
    // Lit up for a moment after a hit.
    const flash = new InstancedBufferAttribute(new Float32Array(MOST_ENEMIES), 1);
    flash.setUsage(DynamicDrawUsage);
    const material = paint(air, uniform(3), instancedBufferAttribute<'float'>(flash, 'float'));
    const mesh = new InstancedMesh(enemyShape(kind), material, MOST_ENEMIES);
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.frustumCulled = false;
    return { mesh, flash };
  };
  const enemies = { cruiser: enemy('cruiser'), weaver: enemy('weaver'), gunner: enemy('gunner') };
  return { player, burn, enemies };
}

/** Places on the player's jet, from its middle. */
export const WING_TIP = [5.5, -0.1, 4.2] as const;
export const ENGINE = [0.7, -0.02, 7.4] as const;
