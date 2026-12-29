/** Trees, bushes, rocks and a few signs of people, for one length of the valley at a time. */
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  IcosahedronGeometry,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  MeshLambertNodeMaterial,
  Sphere,
  Vector3,
} from 'three/webgpu';
import {
  attribute,
  cameraPosition,
  dot,
  float,
  Fn,
  fwidth,
  max,
  mix,
  normalGeometry,
  normalize,
  positionGeometry,
  positionWorld,
  pow,
  sin,
  smoothstep,
  transformNormalToView,
  vec2,
  vec3,
} from 'three/tsl';
import type { Node } from 'three/webgpu';
import type { Air } from './air';
import { LENGTH, shadeBy } from './ground';
import { LOOP, middle, type Land, type Placed, type Planting } from './land';
import { mix as blend, noise, randomFrom } from './noise';
import { plainMaterial, setPlain } from './plain';
import type { Setting } from './settings';

/** Collects triangles with a shade for each corner. */
export class Shape {
  points: number[] = [];
  normals: number[] = [];
  /** How light each corner is: dark near the trunk, light at the tips. The second number is 1 for wood. */
  tones: number[] = [];

  corner(point: number[], normal: number[], tone: number, wood = 0) {
    this.points.push(...point);
    const length = Math.hypot(...normal) || 1;
    this.normals.push(...normal.map((n) => n / length));
    this.tones.push(tone, wood);
  }

  trunk(radius: number, top: number) {
    for (let i = 0; i < 4; i++) {
      const [a, b] = [i, i + 1].map((side) => (side / 4) * Math.PI * 2);
      const foot = (angle: number) => [Math.cos(angle) * radius, -0.06, Math.sin(angle) * radius];
      this.corner(foot(a), foot(a), 0.8, 1);
      this.corner([0, top, 0], foot(a), 0.6, 1);
      this.corner(foot(b), foot(b), 0.8, 1);
    }
  }

  build() {
    const geometry = new InstancedBufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(this.points), 3));
    geometry.setAttribute('normal', new BufferAttribute(new Float32Array(this.normals), 3));
    geometry.setAttribute('tone', new BufferAttribute(new Float32Array(this.tones), 2));
    return geometry;
  }
}

/** A spruce of height 1: ragged, drooping layers of branches, each narrower than the one below. */
function conifer(skirts: number, points: number) {
  const random = randomFrom(skirts * 31 + points);
  const shape = new Shape();
  const fine = skirts > 3;
  if (fine) shape.trunk(0.02, 0.5);
  for (let k = 0; k < skirts; k++) {
    const t = k / skirts;
    const foot = 0.09 + t * 0.78;
    const top = Math.min(1, foot + 1.55 / skirts + (k === skirts - 1 ? 0.05 : 0.04));
    // Every other layer is short, so that the outline steps in and out as a real one does.
    const uneven = fine ? 0.86 + random() * 0.3 - (k % 2) * 0.1 : 1;
    const wide = (0.2 * Math.pow(1 - t, 0.85) + 0.018) * uneven;
    const spin = random() * 7;
    const rim = Array.from({ length: points * 2 }, (_, i) => {
      const angle = spin + (i / (points * 2)) * Math.PI * 2 + (fine ? (random() - 0.5) * 0.3 : 0);
      const tip = i % 2 === 0;
      const reach = wide * (tip ? 0.9 + random() * (fine ? 0.6 : 0.35) : fine ? 0.42 : 0.56);
      const drop = tip ? -0.028 - random() * 0.03 : 0.03;
      return [Math.cos(angle) * reach, foot + drop, Math.sin(angle) * reach];
    });
    // Dark inside, where the layer above keeps the light out, and light at the tips.
    const [inside, notch, tipTone] = fine ? [0.34 + t * 0.3, 0.38 + t * 0.2, 1.3] : [0.5, 0.5, 1.15];
    rim.forEach((a, i) => {
      const b = rim[(i + 1) % rim.length];
      const middleOf = [a[0] + b[0], 0, a[2] + b[2]];
      const out = (p: number[], up: number) => [p[0], up * wide, p[2]];
      shape.corner([0, top, 0], out(middleOf, 1.6), inside);
      shape.corner(b, out(b, 0.45), (i + 1) % 2 === 0 ? tipTone : notch);
      shape.corner(a, out(a, 0.45), i % 2 === 0 ? tipTone : notch);
    });
  }
  return shape.build();
}

/** A dead spruce of height 1: a bare, pale trunk with a few broken branches. */
function snag() {
  const random = randomFrom(3);
  const shape = new Shape();
  shape.trunk(0.024, 0.92);
  for (let i = 0; i < 11; i++) {
    const angle = i * 2.4;
    const [x, z] = [Math.cos(angle), Math.sin(angle)];
    const y = 0.25 + i * 0.05;
    const reach = (0.16 - i * 0.009) * (0.5 + random() * 0.8);
    shape.corner([0, y + 0.012, 0], [x, 1, z], 0.8, 1);
    shape.corner([0, y - 0.012, 0], [x, -1, z], 0.6, 1);
    shape.corner([x * reach, y - 0.02 + random() * 0.04, z * reach], [x, 1, z], 1, 1);
  }
  return shape.build();
}

/** A round-headed tree of height 1, made of a few overlapping masses of leaves. */
function broadleaf(detail: number) {
  const shape = new Shape();
  const random = randomFrom(detail + 21);
  const masses = detail
    ? [
        [0, 0.72, 0, 0.24],
        [0.19, 0.52, 0.08, 0.2],
        [-0.12, 0.55, -0.16, 0.2],
        [-0.13, 0.43, 0.15, 0.17],
      ]
    : [[0, 0.56, 0, 0.36]];
  if (detail) shape.trunk(0.03, 0.5);
  for (const [cx, cy, cz, radius] of masses) {
    const ball = new IcosahedronGeometry(1, detail);
    const at = ball.getAttribute('position');
    for (let i = 0; i < at.count; i += 3) {
      // Up close each face is a spray of leaves of its own, tilted and overlapping, for a ragged edge.
      const spray = detail ? 0.94 + random() * 0.2 : 1;
      const light = detail ? (random() - 0.5) * 0.3 : 0;
      for (let j = i; j < i + 3; j++) {
        const [x, y, z] = [at.getX(j), at.getY(j), at.getZ(j)];
        const lump = 1 + 0.32 * noise(x * 2.1 + 40 + cx * 9, y * 2.1 + z * 1.7 + 40, 256, 256);
        const reach = radius * lump * spray * (detail ? 0.9 + random() * 0.28 : 1);
        const point = [cx + x * reach, cy + y * reach * 0.92, cz + z * reach];
        const inside = detail ? Math.min(0, Math.hypot(point[0], point[2]) + point[1] - 0.72) : 0;
        const tone = 0.55 + (point[1] - 0.25) * 0.9 + (lump - 1) + light + inside;
        shape.corner(point, [point[0], (point[1] - 0.42) * 1.1, point[2]], Math.max(0.16, tone));
      }
    }
  }
  return shape.build();
}

/** A clump of long grass or reeds of height 1: single blades that lean outwards. */
function tuft() {
  const random = randomFrom(9);
  const shape = new Shape();
  for (let i = 0; i < 12; i++) {
    const angle = i * 2.4 + random();
    const [x, z] = [Math.cos(angle), Math.sin(angle)];
    const root = 0.1 + random() * 0.75;
    const lean = root + 0.08 + random() * 0.3;
    const width = 0.07 + random() * 0.05;
    const up = [x * 0.4, 1, z * 0.4];
    shape.corner([x * root - z * width, -0.15, z * root + x * width], up, 0.45);
    shape.corner([x * root + z * width, -0.15, z * root - x * width], up, 0.45);
    shape.corner([x * lean, 0.55 + random() * 0.45, z * lean], up, 1.25);
  }
  return shape.build();
}

function boulder() {
  const shape = new Shape();
  const ball = new IcosahedronGeometry(1, 1);
  const at = ball.getAttribute('position');
  const corner = (i: number) => {
    const [x, y, z] = [at.getX(i), at.getY(i), at.getZ(i)];
    const lump = 0.62 + 0.3 * noise(x * 1.4 + 20, y * 1.4 + z * 1.9 + 20, 256, 256);
    return [x * lump, y * lump * 0.72, z * lump * 0.85];
  };
  for (let i = 0; i < at.count; i += 3) {
    const [a, b, c] = [corner(i), corner(i + 1), corner(i + 2)];
    const [u, v] = [b, c].map((p) => p.map((n, axis) => n - a[axis]));
    const normal = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    for (const point of [a, b, c]) shape.corner(point, normal, 0.7 + point[1] * 0.5);
  }
  return shape.build();
}

/** Things that only the sun's shadow camera draws. */
export const SHADOW_LAYER = 1;

interface PlantOptions {
  sways?: boolean;
  through?: number;
  /** How far a tall one leans over at the top, and how much its outline varies. */
  bends?: number;
  /** Sprays of leaves, or cracks in a stone: how many to a height of 1, and how much they show. */
  mottle?: readonly [number, number];
}

function plantMaterial(air: Air, low: Node<'vec3'>, high: Node<'vec3'>, options: PlantOptions = {}) {
  const material = new MeshLambertNodeMaterial(options.sways ? { side: DoubleSide } : {});
  // Where it stands and its size, then its turn, its luck, and how much sun gets there.
  const spot = attribute<'vec4'>('spot', 'vec4');
  const kind = attribute<'vec4'>('kind', 'vec4');
  const tone = attribute<'vec2'>('tone', 'vec2');
  const turned = (v: Node<'vec3'>) =>
    vec3(v.x.mul(kind.x).sub(v.z.mul(kind.y)), v.y, v.x.mul(kind.y).add(v.z.mul(kind.x)));

  material.positionNode = Fn(() => {
    const girth = kind.z.mul(0.5).add(0.8);
    const own = positionGeometry.mul(vec3(girth, 1, girth)).toVar();
    if (options.bends) {
      // Each is fuller at a different height, and its top leans to its own side.
      const { y } = positionGeometry;
      own.xz.mulAssign(sin(y.mul(11).add(kind.z.mul(50))).mul(air.look.bend).mul(0.16).add(1));
      own.x.addAssign(pow(y, 3).mul(kind.z.mul(97).fract().sub(0.4)).mul(options.bends).mul(air.look.bend));
    }
    const point = turned(own).mul(spot.w).toVar();
    if (options.sways) {
      const push = sin(air.clock.mul(1.3).add(spot.x.mul(0.05)).add(kind.z.mul(6)));
      point.x.addAssign(push.mul(pow(positionGeometry.y, 2)).mul(0.22).mul(air.look.sway));
    }
    return point.add(spot.xyz);
  })();
  const normal = turned(normalGeometry);
  material.normalNode = transformNormalToView(normalize(normal));
  material.colorNode = Fn(() => {
    const leaf = mix(low, high, kind.z).mul(tone.x);
    return mix(leaf, air.look.wood, tone.y);
  })();
  const colour = material.colorNode as Node<'vec3'>;
  if (options.mottle) {
    // The pattern fades to its middle value by itself where it is too small to see.
    const [scale, strength] = options.mottle;
    const place = vec2(positionGeometry.x.add(positionGeometry.z.mul(0.8)), positionGeometry.y);
    const spots = air.patterns.sample(place.mul(scale).add(kind.z.mul(7))).g;
    material.colorNode = colour.mul(smoothstep(0.34, 0.66, spots).sub(0.5).mul(air.look.mottle).mul(strength).add(1));
  }
  if (options.through) {
    // Leaves glow a little when the sun is behind them.
    const into = max(dot(normalize(positionWorld.sub(cameraPosition)), air.sun), 0);
    const leaf = mix(low, high, kind.z).mul(tone.x);
    material.emissiveNode = leaf
      .mul(air.look.leafGlow)
      .mul(pow(into, 3))
      .mul(kind.w)
      .mul(float(1).sub(tone.y))
      .mul(options.through);
  }
  shadeBy(material, kind.w);
  const point = turned(positionGeometry.mul(spot.w)).add(spot.xyz);
  const plain = plainMaterial(air, colour, {
    sunlit: kind.w,
    normal,
    position: point,
    side: material.side,
  });
  setPlain(material, plain);
  return material;
}

/** Where the plants stand, for the graphics card. Shapes of the same plants share it. */
function standing(placed: Placed[], sink: number) {
  const spot = new Float32Array(placed.length * 4);
  const kind = new Float32Array(placed.length * 4);
  for (let i = 0, at = 0; i < placed.length; i++, at += 4) {
    const { x, along, height, size, turn, luck, sun } = placed[i];
    spot[at] = x;
    spot[at + 1] = height - size * sink;
    spot[at + 2] = -(along % LENGTH);
    spot[at + 3] = size;
    kind[at] = Math.cos(turn);
    kind[at + 1] = Math.sin(turn);
    kind[at + 2] = luck;
    kind[at + 3] = sun;
  }
  return { spot: new InstancedBufferAttribute(spot, 4), kind: new InstancedBufferAttribute(kind, 4) };
}

const stands = new WeakMap<Placed[], ReturnType<typeof standing>>();

function instances(shape: InstancedBufferGeometry, placed: Placed[], sink: number) {
  const geometry = new InstancedBufferGeometry();
  for (const name of ['position', 'normal', 'tone']) geometry.setAttribute(name, shape.getAttribute(name));
  const stand = stands.get(placed) ?? standing(placed, sink);
  stands.set(placed, stand);
  geometry.setAttribute('spot', stand.spot);
  geometry.setAttribute('kind', stand.kind);
  geometry.instanceCount = placed.length;
  geometry.boundingSphere = new Sphere(new Vector3(middle(placed[0]?.along ?? 0), 60, -LENGTH / 2), 660);
  return geometry;
}

/** Long grass on the banks and reeds at the water's edge, in patches along both shores. */
function grass(land: Land, index: number) {
  const random = randomFrom(index + 401);
  const placed: Placed[] = [];
  const step = 16;
  for (let start = index * LENGTH; start < (index + 1) * LENGTH; start += step) {
    for (const side of [-1, 1]) {
      let shore = 42;
      while (shore < 230 && land.groundAt(middle(start) + shore * side, start) < 0.2) shore += 5;
      const thick = 6 + 26 * random();
      for (let i = 0; i < thick; i++) {
        const along = Math.min(start + random() * step, (index + 1) * LENGTH - 0.01);
        const x = middle(along) + (shore - 7 + 55 * random() ** 1.7) * side;
        const height = land.groundAt(x, along);
        // Not on the open beach, where the stones are.
        if (height < -0.5 || (height > 0.15 && height < 1.5) || height > 16) continue;
        if (height > 2.6 && land.forestAt(x, along) > 0.4) continue;
        const reeds = height < 1;
        const luck = reeds ? 0.15 + random() * 0.4 : 0.25 + random() * 0.75;
        const size = reeds ? 1.7 + random() * 0.9 : 0.6 + random() * 0.7;
        placed.push({ x, along, height, size, turn: random() * 7, luck, sun: land.sunAt(x, along) });
      }
    }
  }
  return placed;
}

/** Young trees between the grown ones, to fill the floor of the woods that is flown past closely. */
function saplings(land: Land, conifers: Placed[], growth: number) {
  const random = randomFrom(conifers.length);
  return [...conifers, ...conifers].flatMap((tree): Placed[] => {
    if (tree.height > 45) return [];
    const [x, along] = [tree.x + (random() - 0.5) * 16, tree.along + (random() - 0.5) * 12];
    const height = land.groundAt(x, along);
    const beyond = Math.floor(along / LENGTH) !== Math.floor(tree.along / LENGTH);
    if (height < 3 || beyond) return [];
    return [{ ...tree, x, along, height, size: (2 + random() * 4.5) * growth, luck: random() }];
  });
}

type Point = number[];
/** Moves and turns a corner of a thing to where it stands. */
type Placer = (x: number, y: number, z: number) => Point;

/** The colours that people paint things, and what they build with. */
const PAINT = {
  walls: [0x9c4a36, 0xd9cdb8, 0x7a5b44],
  roof: 0x5b4a41,
  ridge: 0x7a675b,
  trim: 0xefe7d8,
  glass: 0x1f2c38,
  door: 0x3f5a4c,
  brick: 0x8b6a5a,
  planks: 0x8f7d68,
  posts: 0x5e5145,
  path: 0x93795a,
  hulls: [0xeeeae2, 0x274b6b, 0x9c3f33],
  stripe: 0xb4452f,
  deck: 0xa5835a,
  cockpit: 0x4a3a2c,
  mast: 0xd8d2c4,
  sails: [0xf3ead8, 0xdfe6ea, 0xc9b48c],
};

const mixed = new Map<number, Color>();
function paintOf(hex: number) {
  let colour = mixed.get(hex);
  if (!colour) mixed.set(hex, (colour = new Color(hex)));
  return colour;
}

/** Turns and moves a shape's corners into place. */
const placer = (x: number, y: number, z: number, turn: number): Placer => {
  const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
  return (px, py, pz) => [x + px * cos - pz * sin, y + py, z + px * sin + pz * cos];
};
const still = placer(0, 0, 0, 0);

/** Collects the painted faces of things that people have made. */
class Paintwork {
  private count = 0;
  private points = new Float32Array(3 * 3000);
  private normals = new Float32Array(3 * 3000);
  private colours = new Float32Array(3 * 3000);
  /** Where a corner is among the boards or seams, how dark those are, how much light comes through, and `sun`. */
  private weave = new Float32Array(4 * 3000);
  /** How much of the sun reaches what is being built. */
  sun = 1;

  private makeRoom(more: number) {
    if ((this.count + more) * 3 <= this.points.length) return;
    const grown = (from: Float32Array) => {
      const to = new Float32Array(from.length * 2);
      to.set(from);
      return to;
    };
    this.points = grown(this.points);
    this.normals = grown(this.normals);
    this.colours = grown(this.colours);
    this.weave = grown(this.weave);
    this.makeRoom(more);
  }

  face(
    corners: Point[],
    hex: number,
    { lines, dark = 0, through = 0 }: { lines?: number[]; dark?: number; through?: number } = {},
  ) {
    this.makeRoom((corners.length - 2) * 3);
    const paint = paintOf(hex);
    // Every face is flat, so one direction does for all of it.
    const [a, b, c] = corners;
    const [ux, uy, uz, vx, vy, vz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2], c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const [nx, ny, nz] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    const length = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
    for (let i = 2; i < corners.length; i++) {
      for (let k = 0; k < 3; k++) {
        const corner = k && i + k - 2;
        const at = this.count++ * 3;
        for (let axis = 0; axis < 3; axis++) this.points[at + axis] = corners[corner][axis];
        this.normals[at] = nx / length;
        this.normals[at + 1] = ny / length;
        this.normals[at + 2] = nz / length;
        this.colours[at] = paint.r;
        this.colours[at + 1] = paint.g;
        this.colours[at + 2] = paint.b;
        const line = (this.count - 1) * 4;
        this.weave[line] = lines ? lines[corner] : 0;
        this.weave[line + 1] = dark;
        this.weave[line + 2] = through;
        this.weave[line + 3] = this.sun;
      }
    }
  }

  /** A box without a bottom, from one corner to the other. */
  box(at: Placer, [x, y, z]: Point, [X, Y, Z]: Point, hex: number) {
    this.face([at(x, Y, z), at(x, Y, Z), at(X, Y, Z), at(X, Y, z)], hex);
    this.face([at(x, y, Z), at(X, y, Z), at(X, Y, Z), at(x, Y, Z)], hex);
    this.face([at(X, y, z), at(x, y, z), at(x, Y, z), at(X, Y, z)], hex);
    this.face([at(X, y, Z), at(X, y, z), at(X, Y, z), at(X, Y, Z)], hex);
    this.face([at(x, y, z), at(x, y, Z), at(x, Y, Z), at(x, Y, z)], hex);
  }

  /** A rounded hull, open at the top, from a pointed bow at -z to a flat stern. */
  hull(at: Placer, long: number, wide: number, deep: number, hex: number, stripe: number) {
    const count = 6;
    // Around one side: the rail, below the stripe, the turn of the hull, and the keel.
    const ring = (i: number) => {
      const t = i / count;
      const girth = wide * Math.sin(Math.min(1, t * 1.55 + 0.02) * Math.PI * 0.5) * (1 - 0.25 * t * t);
      const sheer = deep * (0.75 + 0.45 * (1 - t) ** 2);
      const z = (t - 0.5) * long;
      const rake = (1 - t) ** 3 * long * 0.06;
      return [[girth, sheer, z - rake], [girth * 0.97, sheer - deep * 0.22, z - rake * 0.8], [girth * 0.72, -0.1, z], [0, -0.35, z]];
    };
    for (let i = 0; i < count; i++) {
      const [ahead, behind] = [ring(i), ring(i + 1)];
      for (const side of [-1, 1]) {
        const on = ([x, y, z]: Point) => at(x * side, y, z);
        for (let k = 0; k < 3; k++) {
          this.face([on(ahead[k]), on(behind[k]), on(behind[k + 1]), on(ahead[k + 1])], k ? hex : stripe);
        }
      }
      const inside = i > 2 && i < 5 ? PAINT.cockpit : PAINT.deck;
      const [a, b] = [ahead[0], behind[0]];
      this.face([at(-a[0], a[1] - 0.06, a[2]), at(a[0], a[1] - 0.06, a[2]), at(b[0], b[1] - 0.06, b[2]), at(-b[0], b[1] - 0.06, b[2])], inside);
    }
    const back = ring(count);
    this.face([...back.map(([x, y, z]) => at(x, y, z)), ...back.slice(0, 3).reverse().map(([x, y, z]) => at(-x, y, z))], hex);
  }

  /** Cloth held by three corners, with its belly blown out to one side. */
  sail(tack: Point, clew: Point, head: Point, belly: number, hex: number) {
    const rows = 5;
    const between = (a: Point, b: Point, t: number) => a.map((value, axis) => blend(value, b[axis], t));
    const row = (i: number) => {
      const t = i / rows;
      const [fore, aft] = [between(tack, head, t), between(clew, head, t)];
      const centre = between(fore, aft, 0.4);
      centre[0] += belly * (1 - t) * (0.5 + t);
      aft[0] += belly * 0.5 * t * (1 - t);
      return [fore, centre, aft];
    };
    for (let i = 0; i < rows; i++) {
      const [low, high] = [row(i), row(i + 1)];
      const cloth = { dark: 0.3, through: 1, lines: [i, i, i + 1, i + 1].map((line) => line * 1.6) };
      for (const k of [0, 1]) {
        this.face([low[k], low[k + 1], high[k + 1], high[k]], hex, cloth);
      }
    }
  }

  /** Puts down a copy of something built before. */
  stamp(thing: Paintwork, x: number, z: number, turn: number) {
    const { count } = thing;
    this.makeRoom(count);
    const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
    const copy = (from: Float32Array, to: Float32Array, left: number, ahead: number) => {
      for (let i = 0, at = this.count * 3; i < count * 3; i += 3, at += 3) {
        to[at] = left + from[i] * cos - from[i + 2] * sin;
        to[at + 1] = from[i + 1];
        to[at + 2] = ahead + from[i] * sin + from[i + 2] * cos;
      }
    };
    copy(thing.points, this.points, x, z);
    copy(thing.normals, this.normals, 0, 0);
    this.colours.set(thing.colours.subarray(0, count * 3), this.count * 3);
    this.weave.set(thing.weave.subarray(0, count * 4), this.count * 4);
    for (let i = 0; i < count; i++) this.weave[(this.count + i) * 4 + 3] = this.sun;
    this.count += count;
  }

  build() {
    const geometry = new BufferGeometry();
    const parts = { position: this.points, normal: this.normals, color: this.colours, weave: this.weave };
    for (const [name, values] of Object.entries(parts)) {
      const size = name === 'weave' ? 4 : 3;
      geometry.setAttribute(name, new BufferAttribute(values.slice(0, this.count * size), size));
    }
    return geometry;
  }
}

/** Builds each kind of a thing once. */
function onceEach(build: (work: Paintwork, kind: number) => void) {
  const built: Paintwork[] = [];
  return (kind: number) => {
    if (!built[kind]) build((built[kind] = new Paintwork()), kind);
    return built[kind];
  };
}

const sailingBoat = onceEach((work, kind) => {
  work.hull(still, 8.4, 1.35, 1.15, PAINT.hulls[kind], kind ? PAINT.trim : PAINT.stripe);
  work.box(still, [-0.62, 0.8, -1.7], [0.62, 1.5, 0.5], PAINT.trim);
  work.box(still, [-0.64, 1.08, -1.4], [0.64, 1.32, 0.2], PAINT.glass);
  work.box(still, [-0.07, 1, -0.62], [0.07, 11.4, -0.48], PAINT.mast);
  work.box(still, [0.02, 1.95, -0.5], [0.16, 2.08, 3.5], PAINT.mast);
  work.sail([0.04, 2.15, -0.42], [0.55, 2.1, 3.4], [0.04, 11.2, -0.45], 0.55, PAINT.sails[0]);
  work.sail([0, 1.6, -4.3], [0.5, 1.8, -0.4], [0, 9.8, -0.7], 0.5, PAINT.sails[kind]);
});

const rowingBoat = onceEach((work, kind) => {
  work.hull(still, 5, 0.85, 0.7, PAINT.hulls[kind], PAINT.trim);
  for (const seat of [-0.7, 0.9]) work.box(still, [-0.75, 0.4, seat], [0.75, 0.62, seat + 0.35], PAINT.trim);
});

/** Cabins by the water and small sailing boats, so that the size of everything else can be told. */
function people(land: Land, index: number, { homes: settled, boats }: Setting) {
  const random = randomFrom(index + 77);
  const work = new Paintwork();

  /** A cabin whose front, at +z, has a porch. */
  const cabin = (x: number, y: number, z: number, turn: number, wall: number) => {
    const at = placer(x, y, z, turn);
    const [w, h, d, top] = [3.4 + random(), 3, 5 + random() * 2, 5.8];
    const boards = { dark: 0.4, lines: [-2, -2, h, top, h].map((height) => height * 2.4) };
    work.face([at(-w, -2, d), at(w, -2, d), at(w, h, d), at(0, top, d), at(-w, h, d)], wall, boards);
    work.face([at(w, -2, -d), at(-w, -2, -d), at(-w, h, -d), at(0, top, -d), at(w, h, -d)], wall, boards);
    const sides = { dark: 0.4, lines: [-2, -2, h, h].map((height) => height * 2.4) };
    work.face([at(w, -2, d), at(w, -2, -d), at(w, h, -d), at(w, h, d)], wall, sides);
    work.face([at(-w, -2, -d), at(-w, -2, d), at(-w, h, d), at(-w, h, -d)], wall, sides);

    const e = 0.7;
    const porch = 2.6;
    const shingles = { dark: 0.45, lines: [0, 9, 9, 0] };
    for (const side of [-1, 1]) {
      const [eave, low] = [(w + e) * side, h - 0.5];
      const slope = [at(0, top + 0.2, d + e), at(eave, low, d + e), at(eave, low, -d - e), at(0, top + 0.2, -d - e)];
      work.face(slope, PAINT.roof, shingles);
      // The roof's pale edge, which outlines it against the trees.
      for (const end of [d + e, -d - e]) {
        work.face([at(0, top + 0.25, end), at(eave, low + 0.05, end), at(eave, low - 0.3, end), at(0, top - 0.15, end)], PAINT.trim);
      }
      work.face([at(eave, low + 0.02, d + e), at(eave, low + 0.02, -d - e), at(eave, low - 0.28, -d - e), at(eave, low - 0.28, d + e)], PAINT.trim);
    }
    work.box(at, [-0.2, top, -d - e], [0.2, top + 0.32, d + e], PAINT.ridge);
    const stack = (random() < 0.5 ? -1 : 1) * w * 0.45;
    work.box(at, [stack - 0.5, h, -d * 0.5 - 0.5], [stack + 0.5, top + 1.3, -d * 0.5 + 0.5], PAINT.brick);
    work.box(at, [stack - 0.62, top + 1.3, -d * 0.5 - 0.62], [stack + 0.62, top + 1.55, -d * 0.5 + 0.62], PAINT.trim);

    /** A flat thing on a wall, `out` from it. The wall is an end, or a side for `long`. */
    const panel = (middleOf: number, low: number, half: number, high: number, out: number, hex: number, long: number) => {
      const on = (across: number, height: number) =>
        long ? at((w + out) * long, height, across) : at(across, height, d + out);
      work.face([on(middleOf - half, low), on(middleOf + half, low), on(middleOf + half, high), on(middleOf - half, high)], hex);
    };
    const pane = (middleOf: number, low: number, long: number) => {
      panel(middleOf, low - 0.16, 0.78, low + 1.46, 0.06, PAINT.trim, long);
      for (const half of [-0.32, 0.32]) panel(middleOf + half, low, 0.27, low + 1.3, 0.12, PAINT.glass, long);
    };
    for (const across of [-w * 0.6, w * 0.6]) pane(across, 0.9, 0);
    panel(0, 0, 0.72, 2.3, 0.06, PAINT.trim, 0);
    panel(0, 0, 0.55, 2.15, 0.12, PAINT.door, 0);
    pane(0, 3.25, 0);
    for (const long of [-1, 1]) for (const across of [-d * 0.5, d * 0.4]) pane(across, 0.9, long);

    // The porch: a deck, a roof over it, and what holds that up.
    work.box(at, [-w, -1.6, d], [w, -0.05, d + porch], PAINT.planks);
    work.face([at(-w, 2.95, d), at(w, 2.95, d), at(w, 2.45, d + porch), at(-w, 2.45, d + porch)], PAINT.roof, {
      dark: 0.45,
      lines: [0, 0, 5, 5],
    });
    for (const across of [-w + 0.15, -w * 0.35, w * 0.35, w - 0.15]) {
      work.box(at, [across - 0.1, -0.05, d + porch - 0.3], [across + 0.1, 2.5, d + porch - 0.1], PAINT.trim);
    }
    for (const side of [-1, 1]) {
      work.box(at, [side * w * 0.67 - w * 0.33, 0.75, d + porch - 0.25], [side * w * 0.67 + w * 0.33, 0.87, d + porch - 0.15], PAINT.trim);
    }
  };

  /** A strip that lies on the ground from one place to another. */
  const path = (from: Point, to: Point, wide: number, start: number) => {
    const count = Math.ceil(Math.hypot(to[0] - from[0], to[1] - from[1]) / 2.5);
    const edge = (i: number) => {
      const t = i / count;
      const x = blend(from[0], to[0], t) + Math.sin(t * Math.PI) * Math.sin(t * 7 + from[0]) * 1.6;
      const along = blend(from[1], to[1], t);
      return [-wide, wide].map((off) => {
        const height = Math.max(land.groundAt(x - 1.5, along + off), land.groundAt(x + 1.5, along + off));
        return [x, height + 0.14, start - along - off];
      });
    };
    for (let i = 0; i < count; i++) {
      const [[a, b], [c, d]] = [edge(i), edge(i + 1)];
      work.face([a, b, d, c], PAINT.path);
    }
  };

  /** A landing stage from the shore out over the lake, with a rowing boat or two tied to it. */
  const jetty = (shore: number, along: number, side: number, start: number) => {
    const at = placer(shore, 0, start - along, 0);
    const long = 13 + random() * 4;
    const [foot, end] = [3 * side, -long * side];
    const [low, high] = [Math.min(foot, end), Math.max(foot, end)];
    work.box(at, [low, 0.75, -1], [high, 1, 1], PAINT.planks);
    work.box(at, [end - 1.4, 0.75, -3], [end + 1.4, 1.02, 3], PAINT.planks);
    for (let i = 0; i < 4; i++) {
      const far = end + side * i * 3.8;
      for (const across of [-1, 1]) work.box(at, [far - 0.14, -1.5, across - 0.14], [far + 0.14, 1.75, across + 0.14], PAINT.posts);
    }
    const boats = 1 + Math.floor(random() * 2);
    for (let i = 0; i < boats; i++) {
      const beside = i ? -2.4 : 2.4;
      const turn = Math.PI / 2 + (random() - 0.5) * 0.3;
      work.stamp(rowingBoat((i + index) % 3), shore - side * (long * 0.62), start - along + beside, turn);
    }
  };

  const start = index * LENGTH;
  const homes: { x: number; along: number }[] = [];
  if (settled && index % 2 === 0) {
    const side = index % 4 ? -1 : 1;
    const heart = start + 200 + random() * 160;
    for (let i = 0; i < 6; i++) {
      const along = heart + (i - 3) * 24 + random() * 9;
      let shore = 0;
      // From the lake outwards, to the first dry and level place.
      for (let across = 46; across < 330; across += 3) {
        const x = middle(along) + across * side;
        const height = land.groundAt(x, along);
        if (height > 0.3) shore ||= x;
        if (height < 3) continue;
        const back = across + 6 + random() * 24;
        const home = middle(along) + back * side;
        const wall = PAINT.walls[i % 3];
        homes.push({ x: home, along });
        const turn = side * 1.4 + random() * 0.7 - 0.35;
        work.sun = land.sunAt(home, along);
        cabin(home, land.groundAt(home, along), start - along, turn, wall);
        path([home - side * 7, along], [shore, along], 0.65, start);
        if (i % 2) jetty(shore, along, side, start);
        break;
      }
    }
  }
  for (let i = 0; i < boats; i++) {
    const along = start + random() * LENGTH;
    const across = (random() < 0.5 ? -1 : 1) * (38 + random() * 34);
    const x = middle(along) + across;
    work.sun = land.sunAt(x, along);
    if (land.groundAt(x, along) < -4) work.stamp(sailingBoat(Math.floor(random() * 3)), x, start - along, random() * 7);
  }

  return { geometry: work.build(), homes };
}

/** Painted wood, shingles and cloth, with thin lines across them that fade before they flicker. */
function paintedMaterial(air: Air) {
  const material = new MeshLambertNodeMaterial({ side: DoubleSide });
  const paint = attribute<'vec3'>('color', 'vec3');
  const weave = attribute<'vec4'>('weave', 'vec4');
  const line = weave.x.fract().sub(0.5).abs().mul(2);
  const clear = smoothstep(0.5, 0.15, fwidth(weave.x));
  material.colorNode = paint.mul(smoothstep(0.7, 1, line).mul(clear).mul(weave.y).oneMinus());
  // The sun shines through a sail from behind.
  const into = max(dot(normalize(positionWorld.sub(cameraPosition)), air.sun), 0);
  material.emissiveNode = paint.mul(air.look.sunlight).mul(weave.z.mul(weave.w)).mul(into.mul(0.2).add(0.06));
  shadeBy(material, weave.w);
  setPlain(material, plainMaterial(air, paint, { side: DoubleSide, sunlit: weave.w }));
  return material;
}

/** What everything that stands on the land is made of, in every stage. */
export function createSkins(air: Air) {
  const { look } = air;
  return {
    spruce: plantMaterial(air, look.spruceLow, look.spruceHigh, {
      sways: true,
      through: 0.5,
      bends: 0.14,
      mottle: [2.4, 1.1],
    }),
    leafy: plantMaterial(air, look.leafLow, look.leafHigh, { sways: true, through: 1, mottle: [0.9, 1.3] }),
    stone: plantMaterial(air, look.stoneLow, look.stoneHigh, { mottle: [0.16, 0.9] }),
    dead: plantMaterial(air, look.deadWood, look.deadWood, { sways: true, bends: 0.2 }),
    grassy: plantMaterial(air, look.grassGreen, look.grassStraw, { sways: true, through: 0.12 }),
    painted: paintedMaterial(air),
  };
}
export type Skins = ReturnType<typeof createSkins>;

/** The near and the far shape of each kind of thing, and what is only ever near. */
export type Shapes = Record<
  'conifers' | 'broadleaves' | 'rocks' | 'snags' | 'tufts' | 'saplings',
  InstancedBufferGeometry[]
>;

/** Gives back a way to plant one length of the valley, so that the page can respond in between. */
export function createPlants(land: Land, planting: Planting, skins: Skins, setting: Setting, own: Partial<Shapes> = {}) {
  const { spruce, leafy, stone, dead, grassy, painted } = skins;
  const { undergrowth, growth } = setting;
  const shapes: Shapes = {
    conifers: own.conifers ?? [conifer(8, 7), conifer(3, 3)],
    broadleaves: own.broadleaves ?? [broadleaf(1), broadleaf(0)],
    rocks: own.rocks ?? [boulder()],
    snags: own.snags ?? [snag()],
    tufts: own.tufts ?? [tuft()],
    saplings: own.saplings ?? [conifer(4, 4)],
  };

  /** Sorted into the lengths of the valley. In no order there, so that leaving out the last of them thins the woods evenly. */
  const sorted = (placed: Placed[]) => {
    const lengths = Array.from({ length: LOOP / LENGTH }, (): Placed[] => []);
    for (const plant of placed) lengths[Math.floor(plant.along / LENGTH)]?.push(plant);
    return lengths.map((plants) => plants.sort((a, b) => a.turn - b.turn));
  };
  const [allConifers, allBroadleaves, allBushes, allRocks] = [
    planting.conifers,
    planting.broadleaves,
    planting.bushes,
    planting.rocks,
  ].map(sorted);

  return (index: number) => {
    const { geometry, homes } = people(land, index, setting);
    const inTheWay = (plant: Placed) =>
      homes.some(({ x, along }) => Math.abs(plant.along - along) < 11 && Math.hypot(plant.x - x, plant.along - along) < 11);
    const here = (placed: Placed[][]) => placed[index].filter((plant) => !inTheWay(plant));
    const make = (shape: InstancedBufferGeometry, placed: Placed[], material: MeshLambertNodeMaterial, sink: number) => {
      const mesh = new Mesh(instances(shape, placed, sink), material);
      mesh.receiveShadow = true;
      mesh.userData.count = placed.length;
      return mesh;
    };
    const conifers = here(allConifers);
    const broadleaves = here(allBroadleaves);
    const isDead = ({ luck }: Placed) => (luck * 41) % 1 < undergrowth.snags;
    const tufts = (undergrowth.grass ? grass(land, index) : []).filter((plant) => !inTheWay(plant));
    /** Seen only by the sun: simple shapes are enough for a shadow. */
    const shadowsOnly = [
      make(shapes.conifers[1], conifers, spruce, 0.02),
      make(shapes.broadleaves[1], broadleaves, leafy, 0.05),
    ];
    for (const mesh of shadowsOnly) {
      mesh.layers.set(SHADOW_LAYER);
      mesh.castShadow = true;
    }
    const fine = [
      make(shapes.conifers[0], conifers.filter((tree) => !isDead(tree)), spruce, 0.02),
      make(shapes.snags[0], conifers.filter(isDead), dead, 0.02),
      make(shapes.tufts[0], tufts, grassy, 0),
      make(shapes.saplings[0], undergrowth.saplings ? saplings(land, conifers, growth.conifers) : [], spruce, 0.02),
      make(shapes.broadleaves[0], broadleaves, leafy, 0.05),
      make(shapes.rocks[0], here(allRocks), stone, 0.12),
    ];
    const bushes = make(shapes.broadleaves[1], here(allBushes), leafy, 0.3);
    const coarse = [
      make(shapes.conifers[1], conifers, spruce, 0.02),
      make(shapes.broadleaves[1], broadleaves, leafy, 0.05),
    ];
    const built = new Mesh(geometry, painted);
    built.receiveShadow = true;
    const all = [...fine, ...coarse, ...shadowsOnly, bushes, built];
    return {
      meshes: all.filter(({ geometry, userData }) => userData.count ?? geometry.getAttribute('position').count),
      /** Fine shapes nearby, plain ones far away, and none where it is bare. Only what is near casts a shadow. */
      setFine(isFine: boolean, isFar: boolean, isBare = false) {
        for (const mesh of [...fine, ...shadowsOnly, bushes]) mesh.visible = isFine;
        for (const mesh of coarse) {
          mesh.visible = !isFine && !isBare;
          // Mist hides that the farthest woods are thinner.
          mesh.geometry.instanceCount = Math.ceil(mesh.userData.count * (isFar ? 0.55 : 1));
        }
        built.castShadow = isFine;
      },
    };
  };
}

