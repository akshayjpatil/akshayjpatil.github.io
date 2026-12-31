/** Boulders, ruins, and the beacons: everything of stone that stands on the island. */
import { Group, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, type Node } from 'three/webgpu';
import {
  attribute,
  Fn,
  mix,
  normalGeometry,
  positionGeometry,
  sin,
  smoothstep,
  varying,
  vec2,
  vec3,
} from 'three/tsl';
import type { Beacon, Spot } from '../lib/isle';
import { paintOf, type Air } from './air';
import { createBeacons, createStates, type Flame, type States } from './beacons';
import { nearby, reliefOf } from './detail';
import type { Land, Prop } from './land';
import type { Painter } from './paint';
import { isGreat, shapeOf, STANDING, type StoneKind } from './ruins';

type Standing = Pick<Prop, 'x' | 'y' | 'z' | 'yaw' | 'scale' | 'tone'>;

/** `states` is for the towers, whose upper parts are lit by their own fire. Their `tone` says which beacon they are. */
function stoneMaterial(air: Air, paint: Painter, states?: States) {
  const spot = attribute<'vec4'>('spot', 'vec4');
  const kind = attribute<'vec3'>('kind', 'vec3');
  const wear = varying(attribute<'vec2'>('wear', 'vec2'));
  const turned = (v: Node<'vec3'>) =>
    vec3(v.x.mul(kind.x).add(v.z.mul(kind.y)), v.y, v.z.mul(kind.x).sub(v.x.mul(kind.y)));
  const own = varying(positionGeometry.mul(spot.w));
  const luck = varying(kind.z);
  const normal = varying(turned(normalGeometry));
  const stone = varying(attribute<'vec3'>('colour', 'vec3'));

  const colour = Fn(() => {
    const across = own.x.add(own.z.mul(0.8));
    const drift = luck.mul(13);
    const broad = air.patterns.sample(vec2(across.mul(0.045), own.y.mul(0.075)).add(drift)).toVar();
    const strokes = air.patterns.sample(vec2(across.mul(0.09), own.y.mul(0.26)).add(drift)).toVar();
    // Few, broad tones, as if each plane were laid on with a flat brush.
    const tone = smoothstep(0.42, 0.5, broad.g).mul(0.14).add(
      smoothstep(0.5, 0.6, strokes.g).mul(0.12)
    ).add(luck.mul(0.14)).add(0.76);
    const worn = smoothstep(0.05, 0.02, wear.x.add(strokes.g.sub(0.44).mul(0.2)));
    const bare = stone.mul(tone).mul(worn.mul(0.34).add(1)).toVar();
    // Damp and dark where it meets the ground.
    bare.mulAssign(smoothstep(-0.2, 0.9, own.y.add(strokes.g.sub(0.5))).mul(0.22).add(0.78));
    const above = normal.y.mul(0.62).add(wear.y.mul(0.5))
      .add(broad.r.sub(0.5).mul(1.1))
      .add(strokes.g.sub(0.5).mul(0.7));
    const low = smoothstep(0.9, 0, own.y).mul(0.22);
    const moss = smoothstep(0.7, 0.78, above.add(low)).mul(smoothstep(0.02, 0.2, wear.y));
    const green = mix(
      paintOf(0x4a7434), paintOf(0x86a23c), smoothstep(0.4, 0.62, strokes.g).mul(0.6).add(normal.y.mul(0.35)),
    );
    return mix(bare, green, moss.mul(0.94));
  })();
  // The bumps go with the stone, and are turned with it.
  const across = own.x.add(own.z.mul(0.8)).add(luck.mul(9));
  const relief = reliefOf(air, normal, own.add(luck.mul(9)), 3.4).mul(1.5).mul(nearby(60));
  const grain = air.patterns.sample(vec2(across, own.y.add(own.x.mul(0.4))).div(1.3)).toVar();
  // Lichen keeps to old stone in pale, round spots.
  const lichen = smoothstep(0.66, 0.7, grain.g).mul(smoothstep(0.5, 0.6, grain.r));
  const detail = vec3(grain.g.sub(0.5).mul(0.6).add(1)).add(vec3(0.3, 0.3, 0.12).mul(lichen)).sub(1).mul(nearby(30)).add(1);
  const position = turned(positionGeometry).mul(spot.w).add(spot.xyz);
  if (!states) return paint({ colour, position, normal, relief, detail, soft: 0.14, rim: 0.28 });

  const lit = varying(states.at(kind.z.toInt()).x);
  const flicker = sin(air.clock.mul(7)).mul(0.08).add(sin(air.clock.mul(11.3)).mul(0.06)).add(1);
  const embers = smoothstep(1.15, 0.7, own.xz.length()).mul(smoothstep(8.38, 8.42, own.y));
  const warmth = smoothstep(4.5, 8.6, own.y).mul(0.42);
  const glow = vec3(1, 0.5, 0.16).mul(lit).mul(flicker).mul(embers.mul(2.4).add(warmth.mul(colour.add(0.1)).mul(1.6)));
  return paint({ colour, position, normal, relief, detail, glow, soft: 0.14, rim: 0.28 });
}

export function createStones(land: Land, air: Air, paint: Painter) {
  const group = new Group();
  const { beacons, summit } = land;
  const states = createStates(beacons.length + 1);
  const material = stoneMaterial(air, paint);

  const make = (kind: StoneKind, seed: number, places: readonly Standing[], skin = material) => {
    if (!places.length) return;
    const shape = shapeOf(kind, seed);
    const geometry = new InstancedBufferGeometry();
    for (const [name, values] of Object.entries(shape.attributes)) geometry.setAttribute(name, values);
    const spot = places.flatMap(({ x, y, z, scale }) => [x, y, z, scale]);
    const turn = places.flatMap(({ yaw, tone }) => [Math.cos(yaw), Math.sin(yaw), tone]);
    geometry.setAttribute('spot', new InstancedBufferAttribute(new Float32Array(spot), 4));
    geometry.setAttribute('kind', new InstancedBufferAttribute(new Float32Array(turn), 3));
    geometry.instanceCount = places.length;
    const mesh = new Mesh(geometry, skin);
    mesh.frustumCulled = false;
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
  };

  const great = land.props.filter((prop) => isGreat(prop, land)).map((stone) => ({
    ...stone,
    // Their carved sides face the middle of the ring.
    yaw: Math.atan2(summit.x - stone.x, summit.z - stone.z),
  }));
  make('standing', 5, great.filter(({ kind }) => kind === 'column'));
  make('broken', 6, great.filter(({ kind }) => kind === 'stump'));

  const kinds = ['boulder', 'slab', 'pebbles', 'log', 'column', 'stump', 'arch', 'wall'] as const;
  for (const [index, kind] of kinds.entries()) {
    const places = land.props.filter((prop) => prop.kind === kind && !isGreat(prop, land));
    for (const variant of [0, 1]) make(kind, 11 + index * 12 + variant, places.filter((_, i) => i % 2 === variant));
  }

  const upright = ({ x, z }: Spot) => ({ x, y: land.heightAt(x, z), z, scale: 1 });
  make(
    'tower',
    3,
    beacons.map((spot, tone) => ({ ...upright(spot), yaw: tone * 1.3 + 0.4, tone })),
    stoneMaterial(air, paint, states),
  );
  const torches = great
    .filter(({ kind }) => kind === 'column')
    .map(({ x, y, z, scale }): Flame => ({ x, y: y + STANDING * scale * 0.88, z, size: 0.62, beacon: beacons.length }));
  group.add(createBeacons(land, air, paint, states, torches));

  return {
    group,
    /** How the beacons look now. `open` is whether the great one has woken. */
    show: (all: readonly Beacon[], top: Beacon, open: boolean, seconds: number) => states.show(all, top, open, seconds),
  };
}
