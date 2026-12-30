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
  type Node,
  type Object3D,
  type Texture,
} from 'three/webgpu';
import {
  attribute,
  cameraPosition,
  dot,
  float,
  Fn,
  max,
  mix,
  normalize,
  positionWorld,
  pow,
  sin,
  smoothstep,
  texture,
  varying,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import { smooth } from '../jet/noise';
import { setPlain } from '../jet/plain';
import { SEA } from '../lib/isle';
import { paintOf, type Air } from './air';
import { LAGOON, type Land } from './land';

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

/** A flat disc. Its rings are close together near the island, where the plain sea needs its corners. */
function disc() {
  const across = 72;
  const radii = [0, 70, 120, 150, 165, 178, 190, 202, 214, 228, 250, 300, 380, 520, 760, 1100, 1700, HORIZON];
  const position: number[] = [];
  const order: number[] = [];
  radii.forEach((radius, ring) => {
    for (let i = 0; i <= across; i++) {
      const angle = (i / across) * Math.PI * 2;
      position.push(Math.cos(angle) * radius, SEA, Math.sin(angle) * radius);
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

const lookFrom = () => normalize(positionWorld.sub(cameraPosition));

/** What a lit, flat thing gets from the sun and the sky together. */
const daylight = (air: Air) => air.look.sunlight.mul(0.5).add(air.look.skylight.mul(0.9));

/** From the paint box of the sea, by depth, in tones that run into each other quickly. */
const depths = (deep: Node<'float'>) => {
  const shelf = mix(SHALLOW, TURQUOISE, smoothstep(0.1, 1.15, deep));
  return mix(mix(shelf, BLUE, smoothstep(1.8, 6.5, deep)), DEEP, smoothstep(7, 14, deep));
};

function seaMaterial({ size, ...land }: Land, air: Air, heights: Texture) {
  const { patterns, clock, look, sun } = air;
  const place = positionWorld.xz;
  const map = place.div(size).add(0.5);
  const shore = shoreMap({ size, ...land });
  const material = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false });

  const painted = Fn(() => {
    const far = positionWorld.sub(cameraPosition).length().toVar();
    const deep = texture(heights, map).r.negate().toVar();
    const away = texture(shore, map).r.toVar();
    const ray = lookFrom().toVar();
    const slow = patterns.sample(place.div(150).add(vec2(clock.mul(0.004), clock.mul(-0.003)))).toVar();
    const drift = patterns.sample(place.div(31).add(vec2(clock.mul(-0.011), clock.mul(0.008)))).toVar();
    const ripple = patterns.sample(place.div(vec2(11, 9)).add(vec2(clock.mul(0.023), clock.mul(0.017)))).toVar();
    const near = smoothstep(420, 40, far).toVar();

    // The depth is read off a wavering line, so that the tones meet like brush strokes.
    const wavering = drift.g.sub(0.5).mul(deep.clamp(0, 4)).mul(0.9).add(slow.r.sub(0.5).mul(4).mul(smoothstep(1, 6, deep)));
    const colour = depths(deep.add(wavering)).toVar();
    // Long, flat patches where the wind ruffles it.
    const ruffled = smoothstep(0.5, 0.56, slow.g.mul(0.45).add(drift.r.mul(0.55)));
    colour.assign(mix(colour, colour.mul(1.22).add(vec3(0.004, 0.02, 0.022)), ruffled.mul(0.6)));
    // Crests that show as lighter dashes, the finer the nearer.
    const crest = smoothstep(0.575, 0.6, ripple.g.mul(0.68).add(drift.g.mul(0.32)));
    colour.assign(mix(colour, colour.mul(1.25).add(vec3(0.03, 0.07, 0.07)), crest.mul(near).mul(0.65)));
    colour.mulAssign(daylight(air));

    // The flatter it is looked at, the more it gives back of the sky.
    const flat = pow(ray.y.abs().oneMinus(), 5).toVar();
    const above = normalize(vec3(ray.x, ray.y.abs(), ray.z));
    const mirrored = mix(air.haze(above), look.upper, smoothstep(0.02, 0.4, above.y));
    colour.assign(mix(colour, mirrored, flat.mul(0.55).mul(ripple.r.mul(0.7).add(0.6).clamp(0, 1))));

    // The sun, in flakes that come and go where two ripples meet.
    const toward = max(dot(vec3(ray.x, ray.y.negate(), ray.z), sun), 0).toVar();
    const flakes = patterns.sample(place.div(vec2(6.5, 5)).add(vec2(clock.mul(-0.041), clock.mul(0.029)))).g;
    const flash = smoothstep(0.645, 0.675, flakes.mul(0.5).add(ripple.g.mul(0.5)).add(pow(toward, 6).mul(0.045)));
    colour.addAssign(look.glow.mul(flash.mul(pow(toward, 3).mul(3.2).add(0.25)).mul(smoothstep(900, 200, far))));
    colour.addAssign(look.glow.mul(pow(toward, 24).mul(0.35)));

    // Foam in crisp shapes: a collar at the shore that comes and goes, and lines that roll in and break up.
    const frayed = ripple.g.sub(0.5).mul(1.1).add(drift.g.sub(0.5).mul(1.5)).toVar();
    const lap = sin(clock.mul(0.8).add(slow.r.mul(40))).mul(0.3).add(0.75);
    const collar = smoothstep(0.1, -0.1, away.add(frayed).sub(lap));
    const line = away.div(3.4).add(clock.mul(0.16)).add(frayed.mul(0.42)).add(slow.g.mul(3)).fract();
    const thin = smoothstep(8.5, 1, away).mul(0.3);
    const holes = smoothstep(0.43, 0.47, flakes.mul(0.4).add(drift.r.mul(0.6)));
    const lines = smoothstep(thin, thin.sub(0.05), line).mul(smoothstep(8.5, 7, away)).mul(holes);
    const foam = max(collar, lines.mul(0.85)).toVar();
    colour.assign(mix(colour, FOAM.mul(daylight(air)).mul(1.08), foam));

    const thick = smoothstep(0, 0.5, deep).mul(0.3).add(smoothstep(0.5, 2.5, deep).mul(0.2)).add(0.5);
    return vec4(colour, max(max(thick, flat.mul(0.9)), foam));
  })();
  material.colorNode = painted.rgb;
  material.opacityNode = painted.a;

  const plain = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false });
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

function brookMaterial(air: Air) {
  const { patterns, clock, look } = air;
  const flow = attribute<'vec4'>('flow', 'vec4');
  const seen = (light: Node<'vec3'>) => {
    const { x: along, y: side, z: steep, w: foam } = flow;
    const strands = patterns.sample(vec2(side.div(9), along.div(60).sub(clock.mul(0.13)))).g;
    const chop = patterns.sample(vec2(side.div(12), along.div(16).sub(clock.mul(0.07)))).g;
    const calm = mix(SHALLOW, TURQUOISE, smoothstep(0.35, 0.55, chop).mul(0.7).add(0.3));
    const white = max(
      smoothstep(0.42, 0.5, strands).mul(0.75).add(0.25).mul(steep),
      smoothstep(0.7, 0.74, chop.add(foam.mul(0.36))),
    );
    return vec4(mix(calm, FOAM, white).mul(light), max(white, float(0.9)).mul(attribute<'float'>('ending', 'float')));
  };
  const material = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
  const painted = seen(daylight(air));
  const ray = lookFrom();
  material.colorNode = mix(painted.rgb, look.upper, pow(ray.y.abs().oneMinus(), 4).mul(0.25).mul(flow.z.oneMinus()));
  material.opacityNode = painted.a;
  const plain = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false });
  const simple = seen(varying(daylight(air)));
  plain.colorNode = mix(varying(air.haze(ray)), simple.rgb, varying(air.clearness(positionWorld)));
  plain.opacityNode = simple.a;
  setPlain(material, plain);
  return material;
}

/** `heights` is the ground's map of them. */
export function createWater(land: Land, air: Air, heights: Texture): Object3D {
  const sea = new Mesh(disc(), seaMaterial(land, air, heights));
  sea.frustumCulled = false;
  sea.renderOrder = 20;
  const brook = new Mesh(ribbon(land), brookMaterial(air));
  brook.renderOrder = 21;
  const group = new Group();
  group.add(sea, brook);
  return group;
}
