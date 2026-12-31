/** The bright sea around the island, and the brook that falls down the mountain into it. */
import {
  BufferAttribute,
  BufferGeometry,
  DataTexture,
  DataUtils,
  Group,
  HalfFloatType,
  LinearFilter,
  Mesh,
  MeshBasicNodeMaterial,
  RedFormat,
  Vector2,
  type Node,
  type Texture,
  type Vector3,
} from 'three/webgpu';
import {
  attribute,
  cameraPosition,
  cos,
  dot,
  exp,
  float,
  Fn,
  max,
  mix,
  normalize,
  positionGeometry,
  positionWorld,
  pow,
  reflect,
  sin,
  smoothstep,
  texture,
  uniform,
  varying,
  varyingProperty,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import { smooth } from '../jet/noise';
import { setPlain } from '../jet/plain';
import { SEA } from '../lib/isle';
import { paintOf, type Air } from './air';
import { LAGOON, type Land } from './land';
import type { Tread } from './tread';
import { HEADING } from './wind';

/** As far as the sea is drawn. By then the haze has long swallowed it. */
const HORIZON = 2800;
/** How deep the brook is over its bed. */
const BROOK_DEPTH = 0.36;

const SHALLOW = paintOf(0x46bfb0);
const TURQUOISE = paintOf(0x209fb3);
const BLUE = paintOf(0x1467a3);
const DEEP = paintOf(0x0f4788);
const FOAM = paintOf(0xf7fcf6);

/** Metres from the shore or from a rock that stands in the water, for each cell of the island's square. */
function shoreMap({ size, cells, heightAt, props }: Land) {
  const step = size / cells;
  const at = (i: number) => (i + 0.5) * step - size / 2;
  const heights = new Float32Array(cells * cells);
  for (let row = 0, i = 0; row < cells; row++) {
    for (let column = 0; column < cells; column++) heights[i++] = heightAt(at(column), at(row)) - SEA;
  }
  const away = heights.map((height) => (height > 0 ? 0 : 999));
  for (let row = 1; row < cells - 1; row++) {
    for (let column = 1; column < cells - 1; column++) {
      const i = row * cells + column;
      if (heights[i] > 0) continue;
      for (const other of [i - 1, i + 1, i - cells, i + cells]) {
        const there = heights[other];
        if (there > 0) away[i] = Math.min(away[i], (step * heights[i]) / (heights[i] - there));
      }
    }
  }
  for (const { kind, x, z, scale } of props) {
    if (kind !== 'boulder' || heightAt(x, z) > SEA) continue;
    const [column, row] = [Math.round((x + size / 2) / step - 0.5), Math.round((z + size / 2) / step - 0.5)];
    for (let r = Math.max(row - 3, 0); r <= Math.min(row + 3, cells - 1); r++) {
      for (let c = Math.max(column - 3, 0); c <= Math.min(column + 3, cells - 1); c++) {
        const i = r * cells + c;
        away[i] = Math.min(away[i], Math.max(Math.hypot(at(c) - x, at(r) - z) - 1.3 * scale, 0));
      }
    }
  }
  // Two sweeps carry the distance outward, there and back.
  const slant = step * Math.SQRT2;
  const spread = (i: number, back: number) => {
    away[i] = Math.min(
      away[i],
      away[i - back] + step,
      away[i - back * cells] + step,
      away[i - back * (cells + 1)] + slant,
      away[i - back * (cells - 1)] + slant,
    );
  };
  for (let i = cells + 1; i < away.length; i++) spread(i, 1);
  for (let i = away.length - cells - 2; i >= 0; i--) spread(i, -1);
  // No waves roll into the lagoon, nor break on its shore.
  for (let i = 0; i < away.length; i++) {
    const still = Math.hypot(at(i % cells) - LAGOON.x, (at(Math.floor(i / cells)) - LAGOON.z) * 1.7) < 34;
    if (still) away[i] += away[i] > 1 ? 8 : 0.8;
  }
  const map = new DataTexture(Uint16Array.from(away, DataUtils.toHalfFloat), cells, cells, RedFormat, HalfFloatType);
  map.magFilter = map.minFilter = LinearFilter;
  map.needsUpdate = true;
  return map;
}

/** Rings round a middle that goes with the soldier, close together there, where the waves are drawn as they are. */
function disc() {
  const across = 128;
  const radii = [0, 1.5, 3];
  while (radii[radii.length - 1] < HORIZON) radii.push(radii[radii.length - 1] * 1.065 + 0.35);
  const position: number[] = [];
  const order: number[] = [];
  radii.forEach((radius, ring) => {
    for (let i = 0; i <= across; i++) {
      const angle = (i / across) * Math.PI * 2;
      position.push(Math.cos(angle) * radius, 0, Math.sin(angle) * radius);
      if (!ring || !i) continue;
      const at = ring * (across + 1) + i;
      const inner = at - across - 1;
      order.push(inner - 1, inner, at, inner - 1, at, at - 1);
    }
  });
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  geometry.setIndex(order);
  return geometry;
}

/** The swell: how long each wave is, how high, and how far it is turned from the wind, in radians. */
const SWELL = [
  { long: 21, high: 0.13, turn: 0.18 },
  { long: 13, high: 0.085, turn: -0.42 },
  { long: 7.9, high: 0.05, turn: 0.62 },
  { long: 4.7, high: 0.028, turn: -0.16 },
  { long: 2.9, high: 0.015, turn: 0.95 },
].map(({ long, high, turn }) => {
  const k = (Math.PI * 2) / long;
  const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
  const way = vec2(HEADING.x * cos - HEADING.z * sin, HEADING.z * cos + HEADING.x * sin);
  // In deep water long waves run faster than short ones.
  return { long, high, k, way, pace: Math.sqrt(9.81 * k) };
});

const lookFrom = () => normalize(positionWorld.sub(cameraPosition));

/** What a lit, flat thing gets from the sun and the sky together. */
const daylight = (air: Air, sunny: Node<'float'> = float(1)) =>
  air.look.sunlight.mul(sunny.mul(0.5)).add(air.look.skylight.mul(0.9));

/** From the paint box of the sea, by depth, in tones that run into each other quickly. */
const depths = (deep: Node<'float'>) => {
  const shelf = mix(SHALLOW, TURQUOISE, smoothstep(0.1, 1.15, deep));
  return mix(mix(shelf, BLUE, smoothstep(1.8, 6.5, deep)), DEEP, smoothstep(7, 14, deep));
};

function seaMaterial({ size, ...land }: Land, air: Air, heights: Texture, tread: Tread, middle: Node<'vec2'>) {
  const { patterns, clock, look, sun } = air;
  const place = positionWorld.xz;
  /** How much of the swell gets to a place: little into the shallows, and none into the lagoon. */
  const opened = (at: Node<'vec2'>, deep: Node<'float'>) =>
    smoothstep(0.1, 4, deep).mul(0.9).add(0.1)
      .mul(smoothstep(32, 46, at.sub(vec2(LAGOON.x, LAGOON.z)).mul(vec2(1, 1.7)).length()));
  /** How far up the beach the water has washed, from -1 to 1. */
  const washing = (at: Node<'vec2'>) => sin(clock.mul(0.8).add(patterns.sample(at.div(150)).r.mul(40)));
  const map = place.div(size).add(0.5);
  const shore = shoreMap({ size, ...land });
  const material = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
  const level = vec3(positionGeometry.x.add(middle.x), SEA, positionGeometry.z.add(middle.y));
  const crest = varyingProperty('float', 'seaCrest');

  // Each drop goes round in a circle, so that crests are sharper than troughs.
  material.positionNode = Fn(() => {
    const at = level.xz.toVar();
    const uv = at.div(size).add(0.5);
    const out = positionGeometry.xz.length();
    const open = opened(at, texture(heights, uv).r.negate()).toVar();
    const moved = vec3(0).toVar();
    for (const { long, high, k, way, pace } of SWELL) {
      const phase = dot(at, way).mul(k).sub(clock.mul(pace)).toVar();
      const drawn = smoothstep(long * 6, long * 3, out).mul(high);
      moved.addAssign(vec3(way.x.mul(cos(phase)).mul(-0.8), sin(phase), way.y.mul(cos(phase)).mul(-0.8)).mul(drawn));
    }
    moved.mulAssign(open);
    crest.assign(moved.y);
    moved.y.addAssign(washing(at).mul(0.055).mul(smoothstep(9, 0, texture(shore, uv).r)));
    return level.add(moved);
  })();

  const painted = Fn(() => {
    const far = positionWorld.sub(cameraPosition).length().toVar();
    const deep = texture(heights, map).r.negate().toVar();
    const away = texture(shore, map).r.toVar();
    const ray = lookFrom().toVar();
    const slow = patterns.sample(place.div(150).add(vec2(clock.mul(0.004), clock.mul(-0.003)))).toVar();
    const drift = patterns.sample(place.div(31).add(vec2(clock.mul(-0.011), clock.mul(0.008)))).toVar();
    const ripple = patterns.sample(place.div(vec2(11, 9)).add(vec2(clock.mul(0.023), clock.mul(0.017)))).toVar();
    const near = smoothstep(420, 40, far).toVar();
    const wind = air.wind(place).z.toVar();
    const open = opened(place, deep).toVar();

    // Which way the water faces: the swell, then ripples that a gust roughens, then the rings of steps.
    const slope = vec2(0).toVar();
    for (const { long, high, k, way, pace } of SWELL) {
      const phase = dot(place, way).mul(k).sub(clock.mul(pace));
      slope.addAssign(way.mul(cos(phase)).mul(k * high).mul(smoothstep(long * 45, long * 8, far)));
    }
    slope.mulAssign(open);
    const chop = (metres: number, x: number, z: number, reach: number) =>
      patterns.sample(place.div(metres).sub(vec2(clock.mul(x), clock.mul(z)))).ba.sub(0.5).mul(smoothstep(reach, reach * 0.15, far));
    const rough = wind.mul(0.75).add(0.25).mul(open.mul(0.6).add(0.4));
    slope.addAssign(chop(17, 0.07, 0.03, 900).add(chop(7.3, 0.12, 0.09, 380)).add(chop(2.6, 0.26, 0.11, 90)).mul(rough).mul(0.62));
    const rings = tread.rings(place).toVar();
    slope.addAssign(rings.xy.mul(0.7));
    const facing = normalize(vec3(slope.x.negate(), 1, slope.y.negate())).toVar();

    // The depth is read off a wavering line, so that the tones meet like brush strokes.
    const wavering = drift.g.sub(0.5).mul(deep.clamp(0, 4)).mul(0.7).add(slow.r.sub(0.5).mul(4).mul(smoothstep(1, 6, deep)));
    const colour = depths(deep.add(wavering)).toVar();
    // Darker where a gust ruffles it, and light shines through the crests.
    colour.mulAssign(wind.mul(-0.22).add(1.1));
    colour.assign(mix(colour, colour.mul(1.35).add(vec3(0.0, 0.07, 0.06)), smoothstep(0.02, 0.2, crest)));
    const sunny = air.sunshine(place).toVar();
    const light = daylight(air, sunny).toVar();
    // The side of a wave that faces the sun is lit.
    colour.mulAssign(light.mul(dot(facing, sun).mul(0.55).add(0.72)));

    // The flatter it is looked at, the more it gives back of the sky.
    const back = max(dot(facing, ray.negate()), 0.02);
    const mirrors = pow(back.oneMinus(), 5).mul(0.96).add(0.025).toVar();
    const bounced = reflect(ray, facing).toVar();
    bounced.y.assign(bounced.y.abs());
    colour.assign(mix(colour, air.mirror(bounced), mirrors.mul(0.8)));

    // The sun, broken up by every ripple.
    const toward = max(dot(bounced, sun), 0).toVar();
    const glint = pow(toward, 420).mul(9).add(pow(toward, 60).mul(0.55)).add(pow(toward, 9).mul(0.08));
    colour.addAssign(look.glow.mul(glint).mul(sunny).mul(smoothstep(1400, 200, far)));

    // Foam: a collar at the shore that comes and goes, and lines that roll in and break up.
    const frayed = ripple.g.sub(0.5).mul(1.1).add(drift.g.sub(0.5).mul(1.5)).toVar();
    const lace = patterns.sample(place.div(2.3).add(vec2(clock.mul(0.02), clock.mul(-0.014)))).g
      .mul(0.6).add(ripple.g.mul(0.4)).toVar();
    const lap = washing(place).mul(0.3).add(0.75).toVar();
    const collar = smoothstep(0.12, -0.12, away.add(frayed).sub(lap));
    // What a wave leaves as it draws back: a net that thins out.
    const left = smoothstep(2.6, 0.4, away.add(frayed)).mul(smoothstep(0.5, 0.58, lace));
    const line = away.div(3.4).add(clock.mul(0.16)).add(frayed.mul(0.42)).add(slow.g.mul(3)).fract().toVar();
    const thin = smoothstep(8.5, 1, away).mul(0.3);
    const holes = smoothstep(0.42, 0.5, lace.mul(0.5).add(drift.r.mul(0.5)));
    const lines = smoothstep(thin, thin.sub(0.05), line).mul(smoothstep(8.5, 7, away)).mul(holes);
    const trailing = smoothstep(0.62, thin, line).mul(smoothstep(7, 4, away)).mul(smoothstep(0.54, 0.6, lace)).mul(0.5);
    // White tops, where a gust meets a crest.
    const tops = smoothstep(0.13, 0.24, crest.add(wind.mul(0.06))).mul(smoothstep(0.5, 0.6, lace)).mul(near).mul(0.7);
    const foam = max(max(max(collar, left.mul(0.65)), max(lines.mul(0.9), trailing)), max(tops, rings.z.mul(0.8))).toVar();
    colour.assign(mix(colour, FOAM.mul(light).mul(lace.mul(0.35).add(0.88)), foam));

    // Clear at the edge, and the longer the way through it the less is seen of the bed.
    const through = max(deep, 0).div(max(ray.y.abs(), 0.25));
    const thick = exp(through.mul(-0.62)).oneMinus().mul(0.8).add(0.2);
    return vec4(colour, max(max(thick, mirrors), foam).mul(smoothstep(-0.12, 0.05, deep.add(0.06))));
  })();
  material.colorNode = painted.rgb;
  material.opacityNode = painted.a;

  const plain = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false });
  plain.positionNode = level;
  const deep = texture(heights, map).r.negate();
  const away = texture(shore, map).r;
  const ray = lookFrom();
  const clear = varying(air.clearness(positionWorld));
  const haze = varying(air.haze(ray));
  const light = varying(daylight(air));
  const waver = patterns.sample(place.div(31).add(clock.mul(0.01))).g.sub(0.5);
  const foam = smoothstep(0.15, -0.1, away.add(waver.mul(2)).sub(0.7));
  const lit = mix(depths(deep).mul(waver.mul(0.5).add(1)), FOAM, foam).mul(light);
  const flat = varying(pow(ray.y.abs().oneMinus(), 5).mul(0.55));
  plain.colorNode = mix(haze, mix(lit, haze, flat), clear);
  plain.opacityNode = max(smoothstep(0, 3.2, deep).mul(0.45).add(0.55), foam);
  setPlain(material, plain);
  return material;
}

/**
 * The brook as a ribbon over its bed. `flow` holds metres along and across, how
 * steep it falls, and its foam. `ending` is 1 until it melts into the lagoon.
 */
function ribbon({ brook }: Land) {
  // It ends where the lagoon takes it in.
  let count = brook.length / 4;
  while (brook[count * 4 - 3] < -0.35) count--;
  const across = 6;
  const bed = (i: number) => brook[Math.min(Math.max(i, 0), count - 1) * 4 + 1];
  const fall = (i: number) => smooth(0.5, 1.6, (bed(i - 1) - bed(i + 1)) / 2);
  const position: number[] = [];
  const flow: number[] = [];
  const ending: number[] = [];
  const order: number[] = [];
  for (let i = 0; i < count; i++) {
    const [x, , z, half] = brook.subarray(i * 4, i * 4 + 4);
    const before = Math.max(i - 1, 0) * 4;
    const after = Math.min(i + 1, count - 1) * 4;
    const [dx, dz] = [brook[after] - brook[before], brook[after + 2] - brook[before + 2]];
    const long = Math.hypot(dx, dz);
    const drop = (bed(i - 1) - bed(i + 1)) / long;
    const steep = Math.hypot(drop, 1);
    // Out from the face of a fall, or up from the bed where it is level.
    const lift = (BROOK_DEPTH + fall(i) * 0.5) / steep;
    let foam = 0;
    for (let k = 0; k < 6; k++) foam = Math.max(foam, fall(i - k) * (1 - k / 6));
    const height = Math.max((bed(i - 1) + bed(i) * 2 + bed(i + 1)) / 4 + lift, SEA + 0.03);
    const wide = half + (fall(i) ? 0.5 : 1.7);
    for (let k = 0; k <= across; k++) {
      const side = ((k / across) * 2 - 1) * wide;
      position.push(x - (dz / long) * side + (dx / long) * drop * lift, height, z + (dx / long) * side + (dz / long) * drop * lift);
      flow.push(i + (bed(0) - bed(i)) * 0.8, side, fall(i), foam);
      ending.push(smooth(count - 1, count - 7, i));
      if (!i || !k) continue;
      const at = i * (across + 1) + k;
      const back = at - across - 1;
      order.push(back - 1, back, at - 1, back, at, at - 1);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  geometry.setAttribute('flow', new BufferAttribute(new Float32Array(flow), 4));
  geometry.setAttribute('ending', new BufferAttribute(new Float32Array(ending), 1));
  geometry.setIndex(order);
  return geometry;
}

function brookMaterial(air: Air, tread: Tread) {
  const { patterns, clock, look } = air;
  const flow = attribute<'vec4'>('flow', 'vec4');
  const seen = (light: Node<'vec3'>) => {
    const { x: along, y: side, z: steep, w: foam } = flow;
    const strands = patterns.sample(vec2(side.div(9), along.div(60).sub(clock.mul(0.13)))).g;
    const chop = patterns.sample(vec2(side.div(12), along.div(16).sub(clock.mul(0.07)))).g;
    const lace = patterns.sample(vec2(side.div(3.1), along.div(4.4).sub(clock.mul(0.24)))).g;
    const calm = mix(SHALLOW, TURQUOISE, smoothstep(0.35, 0.55, chop).mul(0.4).add(0.6));
    const white = max(
      smoothstep(0.42, 0.5, strands).mul(0.75).add(0.25).mul(steep),
      smoothstep(0.68, 0.84, chop.add(foam.mul(0.36))).mul(smoothstep(0.46, 0.6, lace)),
    );
    return vec4(mix(calm, FOAM, white).mul(light), max(white, float(0.9)).mul(attribute<'float'>('ending', 'float')));
  };
  const material = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
  const place = positionWorld.xz;
  const painted = Fn(() => {
    const { x: along, y: side, z: steep, w: foam } = flow;
    const ray = lookFrom().toVar();
    const sunny = air.sunshine(place).toVar();
    const water = seen(daylight(air, sunny)).toVar();
    // Ripples run down it, two sizes at two paces, and are lost in the white of a fall.
    const run = (metres: number, pace: number) =>
      patterns.sample(vec2(side.div(metres), along.div(metres * 2.2).sub(clock.mul(pace)))).ba.sub(0.5);
    const rings = tread.rings(place).toVar();
    const slope = run(5.5, 0.16).add(run(1.9, 0.34).mul(0.7)).mul(steep.mul(1.2).add(foam.mul(0.4)).add(0.22)).add(rings.xy.mul(0.7));
    const facing = normalize(vec3(slope.x, 1, slope.y)).toVar();
    const bounced = reflect(ray, facing).toVar();
    bounced.y.assign(bounced.y.abs());
    const level = steep.oneMinus();
    const mirrors = pow(max(dot(facing, ray.negate()), 0.02).oneMinus(), 5).mul(0.9).add(0.03).mul(level).toVar();
    const toward = max(dot(bounced, air.sun), 0);
    const glint = pow(toward, 260).mul(7).add(pow(toward, 40).mul(0.4)).mul(sunny).mul(level);
    const colour = mix(water.rgb, air.mirror(bounced), mirrors.mul(0.85)).add(look.glow.mul(glint));
    const white = max(smoothstep(0.55, 0.9, water.g), rings.z).toVar();
    // Clear where it is calm, so that its bed shows.
    const clear = mix(float(0.84), 1, max(max(white, steep), mirrors));
    // A fall is made of many threads, some in front of others.
    const threads = patterns.sample(vec2(side.div(3.4), along.div(46).sub(clock.mul(0.17)))).g
      .add(patterns.sample(vec2(side.div(1.3), along.div(19).sub(clock.mul(0.44)))).g).mul(0.5);
    const falls = mix(float(1), smoothstep(0.32, 0.66, threads).mul(0.6).add(0.5), steep);
    return vec4(mix(colour, FOAM.mul(daylight(air, sunny)), rings.z.mul(0.8)).mul(falls), water.a.mul(clear));
  })();
  const ray = lookFrom();
  material.colorNode = painted.rgb;
  material.opacityNode = painted.a;
  const plain = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false });
  const simple = seen(varying(daylight(air)));
  plain.colorNode = mix(varying(air.haze(ray)), simple.rgb, varying(air.clearness(positionWorld)));
  plain.opacityNode = simple.a;
  setPlain(material, plain);
  return material;
}

/** `heights` is the ground's map of them. */
export function createWater(land: Land, air: Air, heights: Texture, tread: Tread) {
  const middle = uniform(new Vector2());
  const sea = new Mesh(disc(), seaMaterial(land, air, heights, tread, middle));
  sea.frustumCulled = false;
  sea.renderOrder = 20;
  const brook = new Mesh(ribbon(land), brookMaterial(air, tread));
  brook.renderOrder = 21;
  const group = new Group();
  group.add(sea, brook);
  return {
    group,
    /** Keeps the drawn waves around the soldier. */
    follow: ({ x, z }: Vector3) => void middle.value.set(x, z),
  };
}
