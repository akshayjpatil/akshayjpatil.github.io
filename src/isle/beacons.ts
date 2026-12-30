/** The carved rings round the beacons, their fires, and the pillars of light that show from afar where they are. */
import {
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  MeshBasicNodeMaterial,
  PlaneGeometry,
  Vector4,
} from 'three/webgpu';
import {
  abs,
  atan,
  attribute,
  cameraPosition,
  exp,
  float,
  Fn,
  max,
  mix,
  normalize,
  positionGeometry,
  positionWorld,
  select,
  sin,
  smoothstep,
  step,
  uniformArray,
  varying,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import { setPlain } from '../jet/plain';
import { BEACON_RING, SUMMIT_RING, type Beacon, type Spot } from '../lib/isle';
import { paintOf, type Air } from './air';
import type { Land } from './land';
import type { Painter } from './paint';
import { BOWL_TOP } from './ruins';

/** Metres that the paving lies above the ground that it follows. */
const PROUD = 0.05;
const TALL = 150;
const TAU = Math.PI * 2;
/** Seconds in which a fire comes up. */
const KINDLE = 1.4;

export interface Flame extends Spot {
  y: number;
  size: number;
  /** Which beacon it belongs to. The summit comes last. */
  beacon: number;
}

/**
 * What each beacon looks like now: how far its fire has come up, how much of its
 * ring is filled, and whether its pillar shows at all. The summit comes last.
 */
export function createStates(count: number) {
  const values = Array.from({ length: count }, () => new Vector4());
  const states = uniformArray<'vec4'>(values, 'vec4');
  let last = -1;
  return {
    at: (index: Parameters<typeof states.element>[0]) => states.element(index),
    show(beacons: readonly Beacon[], summit: Beacon, open: boolean, seconds: number) {
      const step = last < 0 ? Infinity : Math.max(0, seconds - last);
      last = seconds;
      const ease = 1 - Math.exp(-step / KINDLE);
      [...beacons, summit].forEach(({ lit, progress }, i) => {
        const state = values[i];
        const awake = i < beacons.length || open || lit;
        state.x += ((lit ? 1 : 0) - state.x) * ease;
        state.y = lit ? 1 : progress;
        state.z += ((awake ? 1 : 0) - state.z) * ease;
      });
    },
  };
}
export type States = ReturnType<typeof createStates>;

/** Round paving that follows the ground, for all of the beacons at once. */
function pavingShape(land: Land, rings: readonly (Spot & { radius: number })[]) {
  const sides = 72;
  const points: number[] = [];
  const places: number[] = [];
  const order: number[] = [];
  rings.forEach(({ x, z, radius }, index) => {
    const steps = 8;
    const first = points.length / 3;
    for (let i = 0; i <= steps; i++) {
      const reach = (radius + 0.25) * (i / steps);
      for (let side = 0; side <= sides; side++) {
        const angle = (side / sides) * TAU;
        const [px, pz] = [Math.cos(angle) * reach, Math.sin(angle) * reach];
        points.push(x + px, land.heightAt(x + px, z + pz) + PROUD, z + pz);
        places.push(px, pz, radius, index);
        if (i === steps || side === sides) continue;
        const at = first + i * (sides + 1) + side;
        order.push(at, at + 1, at + sides + 1, at + 1, at + sides + 2, at + sides + 1);
      }
    }
  });
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(points), 3));
  geometry.setAttribute('place', new BufferAttribute(new Float32Array(places), 4));
  geometry.setIndex(order);
  geometry.computeVertexNormals();
  return geometry;
}

function pavingMaterial(air: Air, paint: Painter, states: States) {
  const place = varying(attribute<'vec4'>('place', 'vec4'));
  const state = varying(states.at(attribute<'vec4'>('place', 'vec4').w.toInt()));
  // The same at every corner, but not quite so in between.
  const radius = place.z.round();
  const reach = place.xy.length().toVar();
  const turn = atan(place.y, place.x).div(TAU).add(0.5).toVar();
  const rough = air.patterns.sample(place.xy.mul(0.09).add(place.w.mul(0.37))).toVar();
  const fine = air.patterns.sample(place.xy.mul(0.31).add(place.w.mul(0.17))).toVar();
  /** The furrow near the rim that fills with light. */
  const furrow = smoothstep(0.2, 0.15, abs(reach.sub(radius.sub(0.72))));

  const colour = Fn(() => {
    // Rings of slabs, each ring laid with its own number of them.
    const from = reach.sub(radius.sub(1.1)).negate().toVar();
    const row = from.div(1.05).floor().toVar();
    const isRim = step(from, 0);
    const count = select(isRim.greaterThan(0.5), radius.mul(5).floor(), max(radius.mul(4).sub(row.mul(4)).floor(), 5));
    const along = turn.mul(count).add(row.mul(0.37)).toVar();
    const slab = along.floor().add(row.mul(17)).toVar();
    const luck = sin(slab.mul(91.7).add(place.w.mul(7))).mul(43.7).fract();
    const across = abs(along.fract().sub(0.5)).mul(-2).add(1).mul(reach).mul(TAU / 2).div(count);
    const inward = abs(
      select(isRim.greaterThan(0.5), from, from.div(1.05).fract().sub(0.5).abs().mul(-1.05).add(0.525))
    );
    const joint = max(smoothstep(0.07, 0.03, across.add(fine.g.sub(0.5).mul(0.02))), smoothstep(0.07, 0.03, inward));
    const stone = mix(
      paintOf(0x8d8267), paintOf(0xaba07f), luck.mul(0.7).add(smoothstep(0.42, 0.6, rough.g).mul(0.3)),
    ).toVar();
    // Three waves run round it inside the rim.
    const swell = sin(turn.mul(TAU).mul(radius.mul(4).floor())).mul(0.07);
    const line = reach.sub(radius.sub(1.62)).add(swell);
    const waves = smoothstep(
      0.055, 0.03, abs(line.div(0.3).add(1.5).fract().sub(0.5)).mul(0.3),
    ).mul(step(abs(line), 0.45));
    stone.assign(mix(stone, paintOf(0x7d725c), waves.mul(0.75)));
    // Rays of the sun, about the middle.
    const rays = smoothstep(0.42, 0.36, abs(turn.mul(24).fract().sub(0.5)))
      .mul(step(abs(reach.div(radius).sub(0.44)), 0.09));
    stone.assign(mix(stone, paintOf(0xc6b98f), rays.mul(0.7)));
    stone.assign(mix(stone, paintOf(0x4a4338), max(joint, furrow)));
    const moss = smoothstep(
      0.53, 0.62, rough.r.add(joint.mul(0.07)).add(smoothstep(0.7, 1.05, reach.div(radius)).mul(0.05)),
    );
    return mix(stone, mix(paintOf(0x4f7a35), paintOf(0x7d9c3c), fine.g), moss.mul(furrow.oneMinus()).mul(0.85));
  })();

  const filled = smoothstep(state.y.add(0.004), state.y.sub(0.004), turn).mul(step(0.001, state.y));
  const breath = sin(air.clock.mul(2)).mul(0.12).add(1);
  const core = furrow.mul(filled).mul(mix(2.5, 1.7, state.x)).mul(breath);
  const spill = exp(abs(reach.sub(radius.sub(0.72))).mul(-2.2)).mul(filled).mul(0.22);
  const glow = vec3(1, 0.36, 0.035).mul(core.add(spill));
  const ragged = reach.add(rough.g.sub(0.5).mul(1.1)).add(fine.g.sub(0.5).mul(0.5));
  const cutout = step(ragged, radius.add(0.08));
  const material = paint({ colour, glow, cutout, rim: 0, soft: 0.3 });
  // The ring has to be read even in the plain world, so there too it is worked out for each dot.
  const plain = new MeshBasicNodeMaterial({ fog: false, alphaTest: 0.5 });
  const light = air.look.sunlight.mul(0.7).add(air.look.skylight);
  const haze = varying(air.haze(normalize(positionWorld.sub(cameraPosition))));
  plain.colorNode = mix(haze, colour.mul(light).add(glow), varying(air.clearness(positionWorld)));
  plain.opacityNode = cutout;
  setPlain(material, plain);
  return material;
}

/** A tall card for each beacon that turns about its upright axis to face the eye. */
function pillars(air: Air, states: States, feet: readonly (Spot & { y: number })[]) {
  const geometry = new InstancedBufferGeometry();
  const card = new PlaneGeometry(2, 1, 1, 12).translate(0, 0.5, 0);
  geometry.setAttribute('position', card.getAttribute('position'));
  geometry.setIndex(card.getIndex());
  const values = new Float32Array(feet.flatMap(({ x, y, z }, i) => [x, y, z, i]));
  geometry.setAttribute('foot', new InstancedBufferAttribute(values, 4));
  geometry.instanceCount = feet.length;

  const material = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: DoubleSide });
  const foot = attribute<'vec4'>('foot', 'vec4');
  const own = states.at(foot.w.toInt());
  const state = varying(own);
  const toEye = cameraPosition.xz.sub(foot.xz);
  const away = toEye.length();
  // Never thinner than a few dots of the picture, however far off it is.
  const half = max(mix(float(0.55), 2.3, own.x), away.mul(mix(float(0.0028), 0.009, own.x)));
  const right = normalize(vec2(toEye.y, toEye.x.negate()));
  const { x, y } = positionGeometry;
  material.positionNode = vec3(
    foot.x.add(right.x.mul(x).mul(half)), foot.y.add(y.mul(TALL)), foot.z.add(right.y.mul(x).mul(half)),
  );
  const side = varying(x);
  const up = varying(y);
  const near = varying(smoothstep(4, 22, away));
  const drift = air.patterns.sample(vec2(side.mul(0.05).add(foot.w.mul(0.3)), up.mul(1.1).sub(air.clock.mul(0.05)))).g;
  const soft = exp(side.mul(side).mul(-4.5)).sub(0.011);
  const core = exp(side.mul(side).mul(-38));
  const fades = smoothstep(1, 0.25, up).mul(smoothstep(0, 0.012, up));
  const strength = mix(float(0.34), 0.72, state.x).mul(state.z).mul(near.mul(0.6).add(0.4));
  const pale = mix(vec3(1.25, 1.17, 0.98), vec3(1.9, 0.92, 0.17), state.x);
  material.colorNode = vec4(
    mix(pale, vec3(2.7, 1.7, 0.55), core.mul(state.x).mul(0.8)),
    soft.add(core.mul(0.5)).mul(fades).mul(strength).mul(drift.mul(0.9).add(0.55)).clamp(0, 0.95),
  );
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 30;
  return mesh;
}

/** Fires with flat, clean-edged tongues, one card each. */
function flames(air: Air, states: States, fires: readonly Flame[]) {
  const geometry = new InstancedBufferGeometry();
  const card = new PlaneGeometry(2, 1).translate(0, 0.5, 0);
  geometry.setAttribute('position', card.getAttribute('position'));
  geometry.setIndex(card.getIndex());
  geometry.setAttribute(
    'foot', new InstancedBufferAttribute(new Float32Array(fires.flatMap(({ x, y, z, size }) => [x, y, z, size])), 4),
  );
  geometry.setAttribute('beacon', new InstancedBufferAttribute(new Float32Array(fires.map(({ beacon }) => beacon)), 1));
  geometry.instanceCount = fires.length;

  const material = new MeshBasicNodeMaterial({ fog: false, side: DoubleSide });
  const foot = attribute<'vec4'>('foot', 'vec4');
  const lit = states.at(attribute<'float'>('beacon', 'float').toInt()).x;
  const toEye = normalize(cameraPosition.xz.sub(foot.xz));
  const { x, y } = positionGeometry;
  const size = foot.w.mul(smoothstep(0.02, 0.7, lit));
  // Flames lean over with the wind, their tips the most.
  const lean = air.wind(foot.xz).xy.mul(y.mul(y).mul(size).mul(1.1));
  material.positionNode = vec3(
    foot.x.add(lean.x).add(toEye.y.mul(x).mul(size)),
    foot.y.add(y.mul(size).mul(2.9)),
    foot.z.add(lean.y).sub(toEye.x.mul(x).mul(size)),
  );
  const place = varying(vec2(x, y));
  const seed = varying(foot.x.mul(0.31).add(foot.z.mul(0.17)));
  const rise = place.y;
  const lick = air.patterns.sample(vec2(place.x.mul(0.1).add(seed), rise.mul(0.16).sub(air.clock.mul(0.2)))).g.sub(0.5);
  const curl = air.patterns.sample(
    vec2(place.x.mul(0.22).add(seed), rise.mul(0.3).sub(air.clock.mul(0.34)))
  ).g.sub(0.5);
  const bent = place.x.add(lick.mul(rise).mul(1.5));
  // How far inside the flame a place is: round at the foot, and drawn out to tongues above.
  const girth = smoothstep(-0.12, 0.16, rise).mul(rise.oneMinus().max(0).pow(0.85)).mul(0.98);
  const inside = girth.sub(abs(bent)).add(curl.mul(rise.mul(0.9).add(0.05))).toVar();
  const hot = inside.sub(rise.mul(0.22));
  const colour = mix(
    vec3(1.9, 0.42, 0.07),
    mix(vec3(2.7, 1.15, 0.2), vec3(3.6, 2.7, 1.2), smoothstep(0.42, 0.46, hot)),
    smoothstep(0.2, 0.24, hot),
  );
  const clear = varying(air.clearness(positionWorld));
  material.colorNode = mix(
    varying(air.haze(normalize(positionWorld.sub(cameraPosition)))), colour, clear.mul(0.7).add(0.3),
  );
  material.opacityNode = step(0.06, inside);
  material.alphaTest = 0.5;
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  return mesh;
}

export function createBeacons(land: Land, air: Air, paint: Painter, states: States, torches: readonly Flame[]) {
  const group = new Group();
  const { beacons, summit } = land;
  const paving = new Mesh(
    pavingShape(
      land, [...beacons.map((spot) => ({ ...spot, radius: BEACON_RING })), { ...summit, radius: SUMMIT_RING }],
    ),
    pavingMaterial(air, paint, states),
  );
  paving.receiveShadow = true;
  const standing = ({ x, z }: Spot, above: number) => ({ x, z, y: land.heightAt(x, z) + above });
  const bowls = beacons.map((spot, beacon): Flame => ({ ...standing(spot, BOWL_TOP - 0.35), size: 1.15, beacon }));
  group.add(
    paving,
    flames(air, states, [...bowls, ...torches]),
    pillars(air, states, [...beacons.map((spot) => standing(spot, BOWL_TOP)), standing(summit, 0)]),
  );
  return group;
}
