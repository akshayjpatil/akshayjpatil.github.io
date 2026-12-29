/** Turns the valley's numbers into things to draw: the land, the lake, and the far peaks. */
import {
  BufferAttribute,
  BufferGeometry,
  ClampToEdgeWrapping,
  DataTexture,
  DataUtils,
  Group,
  HalfFloatType,
  LinearFilter,
  Mesh,
  MeshBasicNodeMaterial,
  MeshLambertNodeMaterial,
  RepeatWrapping,
  RGBAFormat,
  Sphere,
  Vector3,
} from 'three/webgpu';
import {
  attribute,
  cameraPosition,
  dot,
  exp,
  float,
  Fn,
  max,
  mix,
  normalize,
  normalWorldGeometry,
  positionWorld,
  pow,
  reflect,
  smoothstep,
  texture,
  transformNormalToView,
  varying,
  vec2,
  vec3,
} from 'three/tsl';
import type { Material, Node, TextureNode } from 'three/webgpu';
import type { Air } from './air';
import { COLUMNS, HALF_WIDTH, LOOP, MAP_COLUMNS, ROWS, type Land } from './land';
import { plainLand, plainWater, setPlain } from './plain';
import { clamp, mix as blend, noise, smooth } from './noise';
import type { Setting } from './settings';

/** The valley is drawn in this many lengths, so that those out of view cost nothing. */
export const LENGTHS = 8;
export const LENGTH = LOOP / LENGTHS;
const LENGTH_ROWS = ROWS / LENGTHS;
/** How far the edge of a length hangs down, to hide the gap where a finer one meets a coarser one. */
const SKIRT = 14;


/**
 * Darkens a material by the shadow of what stands near the jet, letting go
 * before the shadow map ends, and by how much sun gets past the mountains.
 */
export function shadeBy(material: MeshLambertNodeMaterial, sunlit: Node<'float'>) {
  const far = positionWorld.sub(cameraPosition).length();
  const shaded = (shadow: Node<'float'>) =>
    mix(shadow, float(1), smoothstep(210, 330, far)).mul(sunlit);
  // The published type leaves out the shadow that this is given.
  material.receivedShadowNode = shaded as unknown as () => Node;
}

function landMaterial({ patterns, look }: Air) {
  const material = new MeshLambertNodeMaterial();
  const cover = attribute<'vec4'>('cover', 'vec4');
  const height = positionWorld.y;
  const place = positionWorld.xz;
  // Cliffs are painted from the side, or the patterns would stretch all the way down them.
  const side = vec2(positionWorld.x.mul(0.6).add(positionWorld.z), height);
  const upright = smoothstep(0.82, 0.62, normalWorldGeometry.y);
  const far = positionWorld.sub(cameraPosition).length();

  material.colorNode = Fn(() => {
    const huge = patterns.sample(place.div(1024)).toVar();
    const large = patterns.sample(place.div(256)).toVar();
    const medium = patterns.sample(place.div(64)).toVar();
    const small = patterns.sample(place.div(16)).toVar();
    const close = smoothstep(420, 60, far).toVar();

    // Meadow: green in the damp hollows, straw on the dry rises, and never one flat tone.
    const dry = smoothstep(0.36, 0.66, large.r.mul(0.6).add(huge.g.mul(0.4)).add(height.mul(0.0016)));
    const meadow = mix(look.meadowDamp, look.meadowDry, dry).toVar();
    meadow.mulAssign(medium.g.sub(0.5).mul(1.1).add(1));
    meadow.mulAssign(small.g.sub(0.5).mul(1.2).mul(close).add(1));

    // Forest: crowns lighter than the gaps between them.
    const crowns = patterns.sample(place.div(vec2(88, 96)).add(vec2(0.37, 0.11))).g;
    const tufts = mix(float(0.5), patterns.sample(place.div(40)).g, close.mul(0.8).add(0.2));
    const forest = look.pine.mul(smoothstep(0.32, 0.72, crowns.mul(0.5).add(tufts.mul(0.5))).mul(1.5).add(0.5));
    const wooded = smoothstep(0.28, 0.62, cover.x.add(medium.r.sub(0.5).mul(0.7)));
    const result = mix(meadow, forest, wooded).toVar();

    // Rock in tilted beds, with grass left on the ledges.
    const bedding = patterns.sample(side.div(look.beds)).toVar();
    const beds = bedding.r;
    const grain = mix(medium.g, patterns.sample(side.div(80)).g, upright);
    const rock = mix(look.rockDark, look.rockLight, smoothstep(0.32, 0.7, mix(beds, grain, look.grain))).toVar();
    rock.assign(mix(rock, look.band, smoothstep(0.56, 0.62, bedding.g).mul(look.bands)));
    const bare = smoothstep(0.3, 0.62, cover.y.add(medium.g.sub(0.5).mul(0.8)));
    result.assign(mix(result, rock, bare));

    const warmth = look.riverLight.mul(exp(height.div(-6))).add(1).toVar();
    result.mulAssign(warmth);
    result.assign(mix(result, look.snow, smoothstep(0.35, 0.6, cover.z.add(medium.g.sub(0.5).mul(0.7)))));

    // The beach: pale stones, dark where the water has wet them.
    const stones = mix(look.stonesDark, look.stonesLight, small.g).mul(warmth);
    result.assign(mix(result, stones, smoothstep(0.35, 0.75, cover.w.add(medium.g.sub(0.5).mul(0.5)))));
    result.mulAssign(smoothstep(0.05, 0.55, height).mul(0.55).add(0.45));
    return result;
  })();

  material.normalNode = Fn(() => {
    const bumps = (gap: number) =>
      mix(patterns.sample(place.div(gap)).zw, patterns.sample(side.div(gap)).zw, upright).sub(0.5);
    const medium = bumps(128).toVar();
    const small = bumps(32);
    const rough = cover.y.mul(1.5).add(0.3);
    const bump = medium.mul(1.1).add(small.mul(smoothstep(700, 80, far)).mul(0.9)).mul(rough);
    return transformNormalToView(normalize(normalWorldGeometry.add(vec3(bump.x, 0, bump.y))));
  })();
  shadeBy(material, attribute<'float'>('sunlit', 'float'));
  return material;
}

/**
 * The lake. It mirrors the sky, and the mountains too: each point follows its
 * reflected ray over the map of the valley until the ray meets the ground.
 */
function waterMaterial(air: Air, seen: TextureNode) {
  const { patterns, clock, look, sun, sky, mist } = air;
  const material = new MeshBasicNodeMaterial({ transparent: true });
  const deep = attribute<'float'>('deep', 'float');
  const far = positionWorld.sub(cameraPosition).length();

  material.colorNode = Fn(() => {
    const place = positionWorld.xz;
    const calm = far.mul(0.0035).add(1);
    const a = patterns.sample(place.div(32).add(vec2(clock.mul(0.021), clock.mul(0.013)))).zw.sub(0.5);
    const b = patterns.sample(place.div(128).sub(vec2(clock.mul(0.007), clock.mul(-0.011)))).zw.sub(0.5);
    // Wind reaches some of the water and leaves the rest smooth.
    const wind = smoothstep(0.36, 0.66, patterns.sample(place.div(512)).r).mul(0.8).add(0.35).toVar();
    const tilt = a.mul(0.7).add(b).mul(0.2).mul(wind).div(calm).toVar();
    const normal = normalize(vec3(tilt.x, 1, tilt.y)).toVar();
    const toEye = normalize(cameraPosition.sub(positionWorld)).toVar();
    const facing = max(dot(normal, toEye), 0);
    const shine = pow(facing.oneMinus(), 5).mul(0.98).add(0.02).toVar();
    const ray = reflect(toEye.negate(), normal).toVar();
    ray.y.assign(max(ray.y.abs(), 0.015));

    const mirrored = sky(ray).toVar();
    const open = float(1).toVar();
    const land = vec3(0).toVar();
    for (let step = 14; step < 1500; step *= 1.62) {
      const x = place.x.add(ray.x.mul(step));
      const along = place.y.add(ray.z.mul(step)).negate();
      const at = vec2(x.div(HALF_WIDTH * 2).add(0.5), along.div(LOOP));
      const ground = seen.sample(at).level(float(0)).toVar();
      const under = ground.w.sub(ray.y.mul(step));
      const met = smoothstep(0, step * 0.12 + 1, under).mul(open).toVar();
      const clear = exp(float(step).add(far).mul(-0.00036));
      land.addAssign(mix(mist(ray), ground.xyz, clear).mul(met));
      open.subAssign(met);
    }
    mirrored.assign(mirrored.mul(open).add(land));

    // Looking down, the lake shows its own colour: the bed near the shore and green-blue farther out.
    const depths = mix(look.shallows, look.depths, smoothstep(0, 5, deep));
    const result = mix(depths, mirrored, shine.mul(0.94).add(0.03)).toVar();

    // The sun, broken up by the ripples.
    const half = normalize(toEye.add(sun));
    const glint = max(dot(normal, half), 0).toVar();
    const sparkle = patterns.sample(place.div(9).add(vec2(clock.mul(0.05), clock.mul(-0.03)))).g;
    const glitter = pow(glint, 700).mul(22).mul(smoothstep(0.46, 0.7, sparkle)).add(pow(glint, 90).mul(0.55));
    result.addAssign(look.glitter.mul(glitter));

    // Small waves break in a thin, uneven line along the shore.
    const wash = patterns.sample(place.div(24).add(vec2(clock.mul(0.012), 0))).g;
    const edge = smoothstep(0.55, 0.05, deep.add(wash.sub(0.5).mul(1.1)));
    return mix(result, look.foam, edge.mul(0.4));
  })();
  material.opacityNode = smoothstep(0.02, 1.1, deep).mul(0.75).add(smoothstep(0, 0.12, deep).mul(0.25));
  return material;
}

/** Peaks beyond the valley. They keep their distance, as distant things seem to. */
function peakShape({ base, crest: most, form }: Setting['peaks']) {
  const across = 150;
  const rings = 9;
  const points: number[] = [];
  const order: number[] = [];
  const heightOf = (angle: number, ring: number) => {
    const t = angle * 9;
    let crest = 0;
    for (let i = 0, size = 0.55; i < 5; i++, size *= 0.52) {
      crest += (1 - Math.abs(noise(t * 2 ** i * 0.55 + i * 9, ring * 0.45 * 1.6 ** i + 3, 256, 256))) ** 2 * size;
    }
    const shape = Math.sin((ring / (rings - 1)) * Math.PI);
    if (form === 'tables') {
      const land = noise(t * 0.9, ring * 0.3 + 5, 256, 256) + 0.25 * noise(t * 5, ring + 9, 256, 256);
      return -120 + (base * smooth(-0.1, 0, land) + most * smooth(0.22, 0.3, land)) * Math.min(1, shape * 2.2);
    }
    if (form === 'cones') {
      // Three volcanoes, whose tops have fallen in, above low hills.
      for (const [place, wide, tall] of [[-5.5, 5.5, 0.55], [1.5, 5.5, 1], [8.5, 5.5, 0.5]]) {
        const up = 1 - Math.hypot(t - place, (ring - 4) * 0.55) / wide;
        crest = Math.max(crest * 0.35, up > 0 ? tall * Math.min(up, 0.86) ** 1.3 * 1.4 : 0);
      }
    }
    return -120 + (base + most * crest) * Math.pow(shape, 0.8) * blend(0.62, 1.05, smooth(-0.3, 0.5, noise(t * 0.5, 7, 256, 256)));
  };
  for (let ring = 0; ring < rings; ring++) {
    for (let i = 0; i <= across; i++) {
      const angle = (i / across - 0.5) * Math.PI * 1.25;
      const radius = 4600 + ring * 560;
      points.push(Math.sin(angle) * radius, heightOf(angle, ring), -Math.cos(angle) * radius);
      if (ring && i) {
        const at = ring * (across + 1) + i;
        const below = at - across - 1;
        order.push(below - 1, below, at - 1, below, at, at - 1);
      }
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(points), 3));
  geometry.setIndex(order);
  geometry.computeVertexNormals();
  return geometry;
}

function peakMaterial(air: Air) {
  const { patterns, mist, look, sun, inCloud } = air;
  const material = new MeshBasicNodeMaterial({ fog: false });
  material.colorNode = Fn(() => {
    const ray = normalize(positionWorld.sub(cameraPosition)).toVar();
    const height = positionWorld.y;
    const rough = patterns.sample(vec2(positionWorld.x.add(positionWorld.z), height.mul(1.6)).div(2400)).g;
    const facing = max(dot(normalize(normalWorldGeometry), sun), 0);
    const snow = smoothstep(760, 1150, height.add(rough.sub(0.5).mul(1300)));
    const ground = mix(look.peakRock, look.peakSnow, snow);
    const lit = ground.mul(look.sunlight.mul(facing).add(look.skylight));
    // Mist fills the valleys between them and thins towards the tops.
    const clear = smoothstep(150, 1700, height).mul(look.peakClear);
    return inCloud(mix(mist(ray), lit, clear), float(5000));
  })();
  const plain = new MeshBasicNodeMaterial({ fog: false });
  plain.colorNode = Fn(() => {
    const facing = max(dot(normalWorldGeometry, sun), 0);
    const lit = look.peakPlain.mul(look.sunlight.mul(facing).add(look.skylight));
    const clear = smoothstep(150, 1700, positionWorld.y).mul(look.peakClear);
    return inCloud(varying(mix(mist(normalize(positionWorld.sub(cameraPosition))), lit, clear)), float(5000));
  })();
  setPlain(material, plain);
  return material;
}

function lengthOfLand(land: Land, index: number, step: number) {
  const wide = COLUMNS + 1;
  const columns = COLUMNS / step + 1;
  const rows = LENGTH_ROWS / step + 1;
  const start = index * LENGTH;
  // The first and last rows are there twice. The outer copies hang down.
  const count = columns * (rows + 2);
  const position = new Float32Array(count * 3);
  const normal = new Float32Array(count * 3);
  const cover = new Float32Array(count * 4);
  const sunlit = new Float32Array(count);
  const order: number[] = [];
  const wet: number[] = [];
  const deep = new Float32Array(count);
  for (let r = 0; r < rows + 2; r++) {
    const row = index * LENGTH_ROWS + clamp(r - 1, 0, rows - 1) * step;
    const hang = r === 0 || r === rows + 1 ? SKIRT : 0;
    for (let c = 0; c < columns; c++) {
      const from = row * wide + c * step;
      const at = r * columns + c;
      const height = land.points[from * 3 + 1];
      position.set([land.points[from * 3], height - hang, start - land.points[from * 3 + 2]], at * 3);
      normal.set(land.normals.subarray(from * 3, from * 3 + 3), at * 3);
      cover.set(land.cover.subarray(from * 4, from * 4 + 4), at * 4);
      sunlit[at] = land.sunlit[from];
      deep[at] = -height;
      if (!r || !c) continue;
      const below = at - columns;
      const face = [below - 1, below, at - 1, below, at, at - 1];
      order.push(...face);
      if (!hang && r > 1 && Math.max(deep[at], deep[at - 1], deep[below], deep[below - 1]) > 0) {
        wet.push(...face);
      }
    }
  }
  const ground = new BufferGeometry();
  ground.setAttribute('position', new BufferAttribute(position, 3));
  ground.setAttribute('normal', new BufferAttribute(normal, 3));
  ground.setAttribute('cover', new BufferAttribute(cover, 4));
  ground.setAttribute('sunlit', new BufferAttribute(sunlit, 1));
  ground.setIndex(order);
  ground.computeBoundingSphere();

  const water = new BufferGeometry();
  const level = position.slice();
  for (let i = 1; i < level.length; i += 3) level[i] = 0;
  water.setAttribute('position', new BufferAttribute(level, 3));
  water.setAttribute('deep', new BufferAttribute(deep, 1));
  water.setIndex(wet);
  water.boundingSphere = new Sphere(new Vector3(position[(columns >> 1) * 3], 0, -LENGTH / 2), 560);
  return { ground, water };
}

function mapTexture(land: Land) {
  const data = new Uint16Array(land.map.length);
  for (let i = 0; i < data.length; i++) data[i] = DataUtils.toHalfFloat(land.map[i]);
  const map = new DataTexture(data, MAP_COLUMNS, ROWS, RGBAFormat, HalfFloatType);
  map.wrapS = ClampToEdgeWrapping;
  map.wrapT = RepeatWrapping;
  map.magFilter = map.minFilter = LinearFilter;
  map.needsUpdate = true;
  return map;
}

/** What the land, the water and the peaks of every stage are made of. */
export function createSurfaces(air: Air) {
  /** The valley that the water mirrors. Each stage puts its own here. */
  const seen = texture(new DataTexture());
  const land = landMaterial(air);
  const water = waterMaterial(air, seen);
  setPlain(land, plainLand(air));
  setPlain(water, plainWater(air));
  return { seen, land, water, peaks: peakMaterial(air) };
}
export type Surfaces = ReturnType<typeof createSurfaces>;

export function createGround(land: Land, surfaces: Surfaces, peakForm: Setting['peaks'], river: Material = surfaces.water) {
  const peaks = new Mesh(peakShape(peakForm), surfaces.peaks);
  peaks.frustumCulled = false;
  peaks.renderOrder = 5;

  const lengthAt = (index: number) => {
    const group = new Group();
    const levels = [1, 2].map((step) => {
      const { ground, water } = lengthOfLand(land, index, step);
      const level = new Group();
      const earth = new Mesh(ground, surfaces.land);
      earth.receiveShadow = true;
      const lake = new Mesh(water, river);
      lake.renderOrder = 20;
      level.add(earth, lake);
      group.add(level);
      return level;
    });
    return {
      group,
      setFine(fine: boolean) {
        levels[0].visible = fine;
        levels[1].visible = !fine;
      },
    };
  };
  return { lengthAt, peaks, map: mapTexture(land) };
}
