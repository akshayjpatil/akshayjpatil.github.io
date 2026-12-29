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
  max,
  mix,
  normalGeometry,
  normalize,
  positionGeometry,
  positionWorld,
  pow,
  sin,
  transformNormalToView,
  vec3,
} from 'three/tsl';
import type { Node } from 'three/webgpu';
import type { Air } from './air';
import { LENGTH, shadeBy } from './ground';
import { middle, type Land, type Placed, type Planting } from './land';
import { noise, randomFrom } from './noise';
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

/** A spruce of height 1: ragged, drooping skirts of branches, each narrower than the one below. */
function conifer(skirts: number, points: number) {
  const random = randomFrom(skirts * 31 + points);
  const shape = new Shape();
  if (skirts > 3) shape.trunk(0.022, 0.4);
  for (let k = 0; k < skirts; k++) {
    const t = k / skirts;
    const foot = 0.09 + t * 0.78;
    const top = Math.min(1, foot + 1.55 / skirts + (k === skirts - 1 ? 0.05 : 0.04));
    const wide = 0.2 * Math.pow(1 - t, 0.85) + 0.018;
    const spin = random() * 7;
    const rim = Array.from({ length: points * 2 }, (_, i) => {
      const angle = spin + (i / (points * 2)) * Math.PI * 2;
      const tip = i % 2 === 0;
      const reach = wide * (tip ? 0.9 + random() * 0.35 : 0.56);
      const drop = tip ? -0.028 - random() * 0.03 : 0.03;
      return [Math.cos(angle) * reach, foot + drop, Math.sin(angle) * reach];
    });
    rim.forEach((a, i) => {
      const b = rim[(i + 1) % rim.length];
      const middleOf = [a[0] + b[0], 0, a[2] + b[2]];
      const out = (p: number[], up: number) => [p[0], up * wide, p[2]];
      shape.corner([0, top, 0], out(middleOf, 1.6), 0.5);
      shape.corner(b, out(b, 0.45), (i + 1) % 2 === 0 ? 1.15 : 0.5);
      shape.corner(a, out(a, 0.45), i % 2 === 0 ? 1.15 : 0.5);
    });
  }
  return shape.build();
}

/** A round-headed tree of height 1, made of a few overlapping masses of leaves. */
function broadleaf(detail: number) {
  const shape = new Shape();
  const masses = detail
    ? [
        [0, 0.68, 0, 0.27],
        [0.2, 0.47, 0.08, 0.21],
        [-0.13, 0.5, -0.17, 0.22],
      ]
    : [[0, 0.56, 0, 0.36]];
  if (detail) shape.trunk(0.035, 0.5);
  for (const [cx, cy, cz, radius] of masses) {
    const ball = new IcosahedronGeometry(1, detail);
    const at = ball.getAttribute('position');
    for (let i = 0; i < at.count; i++) {
      const [x, y, z] = [at.getX(i), at.getY(i), at.getZ(i)];
      const lump = 1 + 0.32 * noise(x * 2.1 + 40 + cx * 9, y * 2.1 + z * 1.7 + 40, 256, 256);
      const point = [cx + x * radius * lump, cy + y * radius * 0.92 * lump, cz + z * radius * lump];
      shape.corner(point, [point[0], (point[1] - 0.42) * 1.1, point[2]], 0.55 + (point[1] - 0.25) * 0.9 + (lump - 1));
    }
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

function plantMaterial(air: Air, low: Node<'vec3'>, high: Node<'vec3'>, options: { sways?: boolean; through?: number } = {}) {
  const material = new MeshLambertNodeMaterial(options.sways ? { side: DoubleSide } : {});
  // Where it stands and its size, then its turn, its luck, and how much sun gets there.
  const spot = attribute<'vec4'>('spot', 'vec4');
  const kind = attribute<'vec4'>('kind', 'vec4');
  const tone = attribute<'vec2'>('tone', 'vec2');
  const turned = (v: Node<'vec3'>) =>
    vec3(v.x.mul(kind.x).sub(v.z.mul(kind.y)), v.y, v.x.mul(kind.y).add(v.z.mul(kind.x)));

  material.positionNode = Fn(() => {
    const girth = kind.z.mul(0.5).add(0.8);
    const point = turned(positionGeometry.mul(vec3(girth, 1, girth))).mul(spot.w).toVar();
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
  const plain = plainMaterial(air, material.colorNode as Node<'vec3'>, {
    sunlit: kind.w,
    normal,
    position: point,
    side: material.side,
  });
  setPlain(material, plain);
  return material;
}

function instances(shape: InstancedBufferGeometry, placed: Placed[], sink: number) {
  const geometry = new InstancedBufferGeometry();
  for (const name of ['position', 'normal', 'tone']) geometry.setAttribute(name, shape.getAttribute(name));
  const spot = new Float32Array(placed.length * 4);
  const kind = new Float32Array(placed.length * 4);
  placed.forEach(({ x, along, height, size, turn, luck, sun }, i) => {
    spot.set([x, height - size * sink, -(along % LENGTH), size], i * 4);
    kind.set([Math.cos(turn), Math.sin(turn), luck, sun], i * 4);
  });
  geometry.setAttribute('spot', new InstancedBufferAttribute(spot, 4));
  geometry.setAttribute('kind', new InstancedBufferAttribute(kind, 4));
  geometry.instanceCount = placed.length;
  geometry.boundingSphere = new Sphere(new Vector3(middle(placed[0]?.along ?? 0), 60, -LENGTH / 2), 660);
  return geometry;
}

/** Cabins by the water and small sailing boats, so that the size of everything else can be told. */
function people(land: Land, index: number, { homes: settled, boats }: Setting) {
  const random = randomFrom(index + 77);
  const points: number[] = [];
  const colours: number[] = [];
  const face = (corners: number[][], hex: number) => {
    const { r, g, b } = new Color(hex);
    for (let i = 2; i < corners.length; i++) {
      for (const corner of [corners[0], corners[i - 1], corners[i]]) {
        points.push(...corner);
        colours.push(r, g, b);
      }
    }
  };
  /** Turns and moves a shape's corners into place. */
  const placer = (x: number, y: number, z: number, turn: number) => (px: number, py: number, pz: number) => [
    x + px * Math.cos(turn) - pz * Math.sin(turn),
    y + py,
    z + px * Math.sin(turn) + pz * Math.cos(turn),
  ];

  const cabin = (x: number, y: number, z: number, turn: number, wall: number) => {
    const at = placer(x, y, z, turn);
    const [w, h, d, top] = [3.4 + random(), 3, 5 + random() * 2, 5.8];
    const roof = 0x5b4a41;
    face([at(-w, -2, d), at(w, -2, d), at(w, h, d), at(0, top, d), at(-w, h, d)], wall);
    face([at(w, -2, -d), at(-w, -2, -d), at(-w, h, -d), at(0, top, -d), at(w, h, -d)], wall);
    face([at(w, -2, d), at(w, -2, -d), at(w, h, -d), at(w, h, d)], wall);
    face([at(-w, -2, -d), at(-w, -2, d), at(-w, h, d), at(-w, h, -d)], wall);
    const e = 0.7;
    face([at(0, top + 0.2, d + e), at(w + e, h - 0.5, d + e), at(w + e, h - 0.5, -d - e), at(0, top + 0.2, -d - e)], roof);
    face([at(0, top + 0.2, -d - e), at(-w - e, h - 0.5, -d - e), at(-w - e, h - 0.5, d + e), at(0, top + 0.2, d + e)], roof);
    for (const side of [-1.5, 1.5]) {
      face([at(side - 0.6, 0.8, d + 0.05), at(side + 0.6, 0.8, d + 0.05), at(side + 0.6, 2.1, d + 0.05), at(side - 0.6, 2.1, d + 0.05)], 0x2b3540);
    }
  };
  const boat = (x: number, z: number, turn: number) => {
    const at = placer(x, 0, z, turn);
    const hull = 0xe9e4da;
    const [bow, left, right, back] = [at(0, 1, -4.4), at(-1.4, 0.9, 1.5), at(1.4, 0.9, 1.5), at(0, 0.9, 3.4)];
    const keel = at(0, -0.6, 0.6);
    face([bow, left, keel], hull);
    face([left, back, keel], hull);
    face([back, right, keel], hull);
    face([right, bow, keel], hull);
    face([bow, right, back, left], 0x8a6a48);
    const sail = [at(0.08, 1.6, -0.4), at(0.7, 1.6, 3.2), at(0.08, 11, -0.2)];
    const jib = [at(0, 1.4, -4.1), at(0.45, 1.6, -0.7), at(0, 9.4, -0.4)];
    for (const cloth of [sail, jib]) {
      face(cloth, 0xf3ead8);
      face([...cloth].reverse(), 0xe6dac4);
    }
  };

  const start = index * LENGTH;
  const homes: { x: number; along: number }[] = [];
  if (settled && index % 2 === 0) {
    const side = index % 4 ? -1 : 1;
    const heart = start + 200 + random() * 160;
    for (let i = 0; i < 6; i++) {
      const along = heart + (i - 3) * 24 + random() * 9;
      // From the lake outwards, to the first dry and level place.
      for (let across = 46; across < 330; across += 3) {
        const x = middle(along) + across * side;
        const height = land.groundAt(x, along);
        if (height < 3) continue;
        const back = across + 6 + random() * 24;
        const home = middle(along) + back * side;
        const wall = [0x9c4a36, 0xd9cdb8, 0x7a5b44][i % 3];
        homes.push({ x: home, along });
        cabin(home, land.groundAt(home, along), start - along, side * -1.4 + random() * 0.7, wall);
        break;
      }
    }
  }
  for (let i = 0; i < boats; i++) {
    const along = start + random() * LENGTH;
    const across = (random() < 0.5 ? -1 : 1) * (38 + random() * 34);
    const x = middle(along) + across;
    if (land.groundAt(x, along) < -4) boat(x, start - along, random() * 7);
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(points), 3));
  geometry.setAttribute('color', new BufferAttribute(new Float32Array(colours), 3));
  geometry.computeVertexNormals();
  return { geometry, homes };
}

/** What everything that stands on the land is made of, in every stage. */
export function createSkins(air: Air) {
  const { look } = air;
  const spruce = plantMaterial(air, look.spruceLow, look.spruceHigh, { sways: true, through: 0.5 });
  const leafy = plantMaterial(air, look.leafLow, look.leafHigh, { sways: true, through: 1 });
  const stone = plantMaterial(air, look.stoneLow, look.stoneHigh);
  const painted = new MeshLambertNodeMaterial({ side: DoubleSide });
  // Without a node of its own, three would not tell this material that the air has changed.
  painted.colorNode = attribute<'vec3'>('color', 'vec3');
  shadeBy(painted, float(1));
  setPlain(painted, plainMaterial(air, attribute<'vec3'>('color', 'vec3'), { side: DoubleSide }));
  return { spruce, leafy, stone, painted };
}
export type Skins = ReturnType<typeof createSkins>;

/** The near and the far shape of each kind of thing. */
export type Shapes = Record<'conifers' | 'broadleaves' | 'rocks', InstancedBufferGeometry[]>;

/** Gives back a way to plant one length of the valley, so that the page can respond in between. */
export function createPlants(land: Land, planting: Planting, skins: Skins, setting: Setting, own: Partial<Shapes> = {}) {
  const { spruce, leafy, stone, painted } = skins;
  const shapes: Shapes = {
    conifers: own.conifers ?? [conifer(5, 6), conifer(3, 3)],
    broadleaves: own.broadleaves ?? [broadleaf(1), broadleaf(0)],
    rocks: own.rocks ?? [boulder()],
  };

  return (index: number) => {
    const { geometry, homes } = people(land, index, setting);
    const inTheWay = (plant: Placed) =>
      homes.some(({ x, along }) => Math.hypot(plant.x - x, plant.along - along) < 11);
    const here = (placed: Placed[]) =>
      // In no order, so that leaving out the last of them thins the woods evenly.
      placed
        .filter(({ along }) => Math.floor(along / LENGTH) === index)
        .filter((plant) => !inTheWay(plant))
        .sort((a, b) => a.turn - b.turn);
    const make = (shape: InstancedBufferGeometry, placed: Placed[], material: MeshLambertNodeMaterial, sink: number) => {
      const mesh = new Mesh(instances(shape, placed, sink), material);
      mesh.receiveShadow = true;
      mesh.userData.count = placed.length;
      return mesh;
    };
    const conifers = here(planting.conifers);
    const broadleaves = here(planting.broadleaves);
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
      make(shapes.conifers[0], conifers, spruce, 0.02),
      make(shapes.broadleaves[0], broadleaves, leafy, 0.05),
      make(shapes.rocks[0], here(planting.rocks), stone, 0.12),
    ];
    const bushes = make(shapes.broadleaves[1], here(planting.bushes), leafy, 0.3);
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

