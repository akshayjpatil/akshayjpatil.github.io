/** Everything that grows on the island: the grass, the flowers, the trees and the bushes. */
import {
  DoubleSide,
  DynamicDrawUsage,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  Vector3,
  type BufferGeometry,
  type Material,
  type Node,
} from 'three/webgpu';
import {
  attribute,
  cameraPosition,
  cameraWorldMatrix,
  dot,
  float,
  Fn,
  frontFacing,
  max,
  mix,
  normalGeometry,
  normalize,
  positionGeometry,
  positionWorld,
  select,
  sin,
  smoothstep,
  step,
  texture,
  uniform,
  varying,
  varyingProperty,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import { paintOf, type Air } from './air';
import { nearby } from './detail';
import { createGrass } from './grass';
import { groundColour, type createGround } from './ground';
import type { Land, Prop } from './land';
import { cellOf, drawLeaves, type Spray } from './leaves';
import type { Painter } from './paint';
import { isGreat } from './ruins';
import { GROWN, type Species } from './trees';
import type { Tread } from './tread';

interface Coat {
  spray: Spray;
  /** From the deep, cool leaves to those in the sun, each as the first and the second kind of its species. */
  deep: readonly [number, number];
  sunny: readonly [number, number];
  /** What a few of them have turned to. */
  autumn: readonly [number, number];
  /** How many have, from 0 to 1. */
  turned: number;
  wood: number;
  /** One over how high the top is, and metres that it leans in a strong wind. */
  high: number;
  sways: number;
}

const IVY: Coat = {
  spray: 'ivy',
  deep: [0x1f5638, 0x2a6238],
  sunny: [0x6f9c3a, 0x86a840],
  autumn: [0x1f5638, 0x6f9c3a],
  turned: 0,
  wood: 0x6d5442,
  high: 1,
  sways: 0,
};

const COATS: Record<Species, Coat> = {
  oak: {
    spray: 'broad',
    deep: [0x2b6e46, 0x377a40],
    sunny: [0x7da83a, 0x99b340],
    autumn: [0x9a5a1e, 0xe0a336],
    turned: 0.05,
    wood: 0x6d5442,
    high: 1 / 9,
    sways: 0.3,
  },
  birch: {
    spray: 'small',
    deep: [0x3a7a44, 0x4c8440],
    sunny: [0xa6c24a, 0xbccb55],
    autumn: [0xb0701e, 0xf0be42],
    turned: 0.13,
    wood: 0xe6e0d2,
    high: 1 / 9,
    sways: 0.62,
  },
  pine: {
    spray: 'needles',
    deep: [0x123f38, 0x18483a],
    sunny: [0x3f7c4a, 0x558a4a],
    autumn: [0x123f38, 0x3f7c4a],
    turned: 0,
    wood: 0x5f463a,
    high: 1 / 13,
    sways: 0.42,
  },
  bush: {
    spray: 'small',
    deep: [0x24603a, 0x2f6c36],
    sunny: [0x7fa83c, 0x8fae44],
    autumn: [0x8f5524, 0xd98f3a],
    turned: 0.06,
    wood: 0x6d5442,
    high: 1 / 2,
    sways: 0.05,
  },
  arch: IVY,
  wall: IVY,
  column: IVY,
};

/** Metres within which trees are drawn in full, and cast shadows. */
const NEAR = 58;
/** Metres that the soldier walks before it is worked out again which trees those are. */
const STRIDE = 6;

/** 0 between the eye and the soldier, and 1 a step or two away from there: leaves there would hide the game. */
const besideView = (soldier: Node<'vec3'>) => {
  const view = soldier.add(vec3(0, 1.2, 0)).sub(cameraPosition);
  const from = positionWorld.sub(cameraPosition);
  const along = dot(from, view).div(max(dot(view, view), 0.01)).clamp(0, 0.92);
  return smoothstep(0.8, 2.4, from.sub(view.mul(along)).length());
};

function plantMaterial(
  coat: Coat, leaves: ReturnType<typeof drawLeaves>, clear: Node<'float'>, air: Air, paint: Painter,
) {
  // Where it stands and its size, then its turn and its luck.
  const spot = attribute<'vec4'>('spot', 'vec4');
  const kind = attribute<'vec3'>('kind', 'vec3');
  const leaf = attribute<'vec4'>('leaf', 'vec4');
  const tone = attribute<'vec2'>('tone', 'vec2');
  const turned = (v: Node<'vec3'>) =>
    vec3(v.x.mul(kind.x).add(v.z.mul(kind.y)), v.y, v.z.mul(kind.x).sub(v.x.mul(kind.y)));
  const isWood = step(0.75, tone.y);
  const isCard = step(tone.y, 0.25);

  /** How a leaf glints as it turns over in the wind. */
  const flash = varyingProperty('float', 'leafFlash');

  const place = Fn(() => {
    const point = turned(positionGeometry).mul(spot.w).toVar();
    const { clock } = air;
    const wind = air.wind(spot.xz).toVar();
    const { z: gusty } = wind;
    // The trunk leans with the gust and rocks about that, more the higher up, as a mast does.
    const own = kind.z.mul(30);
    const phase = clock.mul(kind.z.mul(0.5).add(1.5)).add(own).toVar();
    const high = point.y.mul(coat.high).toVar();
    const rocks = sin(phase).mul(0.3).add(sin(phase.mul(2.7).add(1)).mul(0.1)).add(gusty);
    const push = high.mul(high).mul(rocks).mul(coat.sways);
    point.addAssign(vec3(wind.x, 0, wind.y).mul(push));
    // Each bough swings a little later than the last, the more the further out it is.
    const out = positionGeometry.xz.length().toVar();
    const bough = sin(phase.mul(1.7).sub(out.mul(0.8)).add(dot(positionGeometry, vec3(0.9, 0.5, 0.7))));
    const swing = bough.mul(out).mul(gusty).mul(isWood.mul(-0.75).add(1)).mul(0.035);
    point.addAssign(vec3(wind.x, 1.2, wind.y).mul(swing).mul(spot.w));
    // Each spray also flutters by itself, hardly at all in a lull.
    const tremble = clock.mul(6.5).add(dot(positionGeometry, vec3(3.1, 2.3, 2.7)).mul(2)).toVar();
    const flutters = gusty.mul(gusty).add(0.08).toVar();
    point.addAssign(normalize(vec3(wind.x, 0.7, wind.y)).mul(sin(tremble)).mul(flutters).mul(0.07).mul(isCard).mul(spot.w));
    const rock = sin(tremble.mul(0.7).add(own)).mul(flutters).mul(0.22);
    flash.assign(sin(tremble.mul(0.8).add(2)).mul(flutters));
    const card = vec2(leaf.x.sub(leaf.y.mul(rock)), leaf.y.add(leaf.x.mul(rock))).mul(isCard).mul(spot.w);
    return point.add(spot.xyz).add(cameraWorldMatrix.mul(vec4(card, 0, 0)).xyz);
  });

  const [left, top] = cellOf(coat.spray);
  const picture = texture(leaves, leaf.zw.mul(0.5).add(vec2(left, top)));
  const normal = varying(turned(normalGeometry));
  const seen = varying(vec3(tone.x, tone.y, kind.z));
  const paintedLeaf = Fn(() => {
    const light = seen.x.add(picture.g.sub(0.78).mul(0.75)).add(normal.y.mul(0.16)).add(flash.mul(0.16));
    const pair = ([a, b]: readonly [number, number]) => mix(paintOf(a), paintOf(b), seen.z.mul(7).fract());
    const lit = smoothstep(0.12, 0.95, light);
    const summer = mix(pair(coat.deep), pair(coat.sunny), lit).mul(smoothstep(-0.1, 0.12, seen.x).mul(0.45).add(0.55));
    const autumn = mix(paintOf(coat.autumn[0]), paintOf(coat.autumn[1]), lit);
    return select(seen.z.greaterThan(1 - coat.turned), autumn, summer);
  })();
  const paintedWood = Fn(() => {
    // Birch has dark dashes round it, and the others furrows that run up.
    const isPale = coat.wood === COATS.birch.wood;
    const grain = air.patterns.sample(
      isPale ? vec2(leaf.z.mul(0.12), leaf.w.mul(0.62)) : vec2(leaf.z.mul(1.4), leaf.w.mul(0.05))
    ).g;
    const marks = isPale ? smoothstep(0.6, 0.68, grain).mul(0.75) : smoothstep(0.35, 0.65, grain).mul(0.4);
    const moss = smoothstep(1.1, 0.1, leaf.w.add(grain)).mul(0.6);
    return mix(paintOf(coat.wood).mul(marks.oneMinus()), paintOf(0x5f7a35), moss).mul(seen.x);
  })();

  const whole = mix(float(1), picture.r, isCard);
  // What is right in front of the eye goes too, trunks included.
  const beyondEye = positionWorld.sub(cameraPosition).length();
  const seenLeaf = clear.mul(smoothstep(3.5, 7, beyondEye));
  // The masses behind the leaves are hollow, and are seen from outside only.
  const outside = select(frontFacing, 1, max(isWood, isCard));
  const cutout = whole.mul(outside).mul(mix(seenLeaf, smoothstep(3.6, 6, beyondEye), isWood));
  const position = place();
  // Bark is ridged.
  const ridges = air.patterns.sample(vec2(leaf.z.mul(2.2), leaf.w.mul(0.12))).ba.sub(0.5);
  const bark = vec3(normal.z, 0, normal.x.negate()).mul(ridges.x.mul(2.4)).add(vec3(0, ridges.y.mul(0.5), 0));
  const material = paint({
    relief: bark.mul(isWood).mul(nearby(40)),
    colour: mix(paintedLeaf, paintedWood, isWood),
    position,
    normal,
    cutout,
    hollow: mix(1.4, 1.6, smoothstep(0.1, 0.8, seen.x)),
    soft: 0.34,
    through: 0.5,
    rim: 0.22,
    side: DoubleSide,
  });
  // The crown's shadow falls a little behind it, so that it does not speckle its own leaves.
  material.castShadowPositionNode = position.sub(air.sun.mul(isWood.oneMinus()).mul(spot.w).mul(0.85));
  material.maskShadowNode = whole.greaterThan(0.5);
  return material;
}

/** Plants of one shape. Those nearby are drawn in full and the others simply. */
class Grove {
  readonly near: Mesh<InstancedBufferGeometry>;
  readonly far: Mesh<InstancedBufferGeometry>;

  constructor(
    private readonly plants: readonly Prop[],
    fine: BufferGeometry,
    coarse: BufferGeometry,
    material: Material,
  ) {
    const make = (shape: BufferGeometry) => {
      const geometry = new InstancedBufferGeometry();
      for (const [name, values] of Object.entries(shape.attributes)) geometry.setAttribute(name, values);
      for (const [name, size] of [['spot', 4], ['kind', 3]] as const) {
        const values = new InstancedBufferAttribute(new Float32Array(plants.length * size), size);
        geometry.setAttribute(name, values.setUsage(DynamicDrawUsage));
      }
      const mesh = new Mesh(geometry, material);
      mesh.frustumCulled = false;
      mesh.receiveShadow = true;
      return mesh;
    };
    this.near = make(fine);
    this.near.castShadow = true;
    this.far = make(coarse);
  }

  sort({ x, z }: Vector3, within: number) {
    for (const mesh of [this.near, this.far]) mesh.geometry.instanceCount = 0;
    for (const plant of this.plants) {
      const { geometry } = Math.hypot(plant.x - x, plant.z - z) < within ? this.near : this.far;
      const at = geometry.instanceCount++;
      geometry.getAttribute('spot').setXYZW(at, plant.x, plant.y, plant.z, plant.scale);
      geometry.getAttribute('kind').setXYZ(at, Math.cos(plant.yaw), Math.sin(plant.yaw), plant.tone);
    }
    for (const mesh of [this.near, this.far]) {
      mesh.visible = mesh.geometry.instanceCount > 0;
      for (const name of ['spot', 'kind']) mesh.geometry.getAttribute(name).needsUpdate = true;
    }
  }
}

export function createFlora(land: Land, ground: ReturnType<typeof createGround>, air: Air, paint: Painter, tread: Tread) {
  const group = new Group();
  const grass = createGrass(land, ground, groundColour, air, paint, tread);
  group.add(...grass.meshes);

  const leaves = drawLeaves();
  const feet = uniform(new Vector3());
  const clear = besideView(feet);
  const groves: Grove[] = [];
  for (const [index, species] of (Object.keys(GROWN) as Species[]).entries()) {
    const plants = land.props.filter((prop) => prop.kind === species && !isGreat(prop, land));
    const material = plantMaterial(COATS[species], leaves, clear, air, paint);
    for (const variant of [0, 1]) {
      const some = plants.filter((_, i) => i % 2 === variant);
      if (!some.length) continue;
      const seed = 4 + index * 14 + variant * 5;
      groves.push(new Grove(some, GROWN[species](seed, true), GROWN[species](seed, false), material));
    }
  }
  for (const { near, far } of groves) group.add(near, far);

  const sorted = new Vector3(Infinity, 0, Infinity);
  let within = NEAR;
  return {
    group,
    /** Keeps what grows around the soldier. `focus` is the middle of what the camera sees. */
    follow(focus: Vector3, soldier: Vector3) {
      grass.follow(focus, soldier);
      feet.value.copy(soldier);
      if (Math.hypot(focus.x - sorted.x, focus.z - sorted.z) < STRIDE) return;
      sorted.copy(focus);
      for (const grove of groves) grove.sort(focus, within);
    },
    /** Draws a smaller share of the grass, and with little of it every tree simply. */
    thin(share: number) {
      grass.thin(share);
      within = share < 0.5 ? 0 : NEAR;
      sorted.set(Infinity, 0, Infinity);
    },
  };
}
