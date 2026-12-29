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
import type { Node } from 'three/webgpu';
import type { Air } from './air';
import { COLUMNS, HALF_WIDTH, LOOP, MAP_COLUMNS, ROWS, SUN, SUNLIGHT, SKYLIGHT, type Land } from './land';
import { plainLand, plainWater, setPlain } from './plain';
import { clamp, mix as blend, noise, smooth } from './noise';

/** The valley is drawn in this many lengths, so that those out of view cost nothing. */
export const LENGTHS = 8;
export const LENGTH = LOOP / LENGTHS;
const LENGTH_ROWS = ROWS / LENGTHS;
/** How far the edge of a length hangs down, to hide the gap where a finer one meets a coarser one. */
const SKIRT = 14;

const colour = (r: number, g: number, b: number) => vec3(r, g, b);
const PINE = colour(0.034, 0.062, 0.03);
const TUSSOCK = colour(0.06, 0.1, 0.022);
const DIRT = colour(0.15, 0.108, 0.066);
const FLOWERS_PALE = colour(0.82, 0.78, 0.68);
const FLOWERS_BRIGHT = colour(0.8, 0.5, 0.05);
const ROCK_RUST = colour(0.3, 0.215, 0.15);
const WET_SAND = colour(0.105, 0.088, 0.066);
const LAKE_BED = colour(0.3, 0.275, 0.17);
const SHALLOWS = colour(0.06, 0.19, 0.165);
const FOAM = colour(0.82, 0.86, 0.87);
/** How much sun the wet band by the water throws back, against dry ground. */
const WET_SHADE = 0.85;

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

function landMaterial({ patterns, sun }: Air) {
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
    const meadow = mix(colour(0.085, 0.128, 0.034), colour(0.29, 0.232, 0.085), dry).toVar();
    meadow.mulAssign(medium.g.sub(0.5).mul(1.1).add(1));
    meadow.mulAssign(small.g.sub(0.5).mul(1.2).mul(close).add(1));

    // Tussocks with clear edges, and bare earth where the grass is worn away.
    const tussocks = smoothstep(0.5, 0.6, small.g.mul(0.6).add(medium.g.mul(0.4)));
    meadow.assign(mix(meadow, TUSSOCK, tussocks.mul(close).mul(0.6)));
    const worn = smoothstep(0.4, 0.34, medium.r.add(small.g.sub(0.5).mul(0.3)));
    meadow.assign(mix(meadow, DIRT, worn.mul(0.55)));

    // Blades: drawn out along the valley, so that they still show when looked at from low down.
    const blades = patterns.sample(place.div(vec2(9, 64)).add(vec2(medium.r.mul(0.35), 0))).toVar();
    const near = smoothstep(320, 50, far).toVar();
    meadow.mulAssign(mix(float(1), smoothstep(0.32, 0.68, blades.g).mul(1.1).add(0.45), near));
    const flowers = smoothstep(0.54, 0.62, large.g).mul(smoothstep(0.62, 0.7, blades.w)).mul(smoothstep(0.5, 0.6, small.z)).mul(near);
    meadow.assign(mix(meadow, mix(FLOWERS_PALE, FLOWERS_BRIGHT, smoothstep(0.45, 0.55, huge.r)), flowers.mul(0.8)));

    // Forest: crowns lighter than the gaps between them.
    const crownsAt = place.div(vec2(56, 64)).add(vec2(0.37, 0.11)).toVar();
    const crowns = patterns.sample(crownsAt).g.toVar();
    const tufts = mix(float(0.5), patterns.sample(place.div(32)).g, close.mul(0.8).add(0.2));
    const forest = PINE.mul(smoothstep(0.32, 0.72, crowns.mul(0.5).add(tufts.mul(0.5))).mul(0.8).add(0.5)).toVar();
    // A crown is bright where the next step towards the sun is lower, and dark where it is higher.
    const sunward = patterns.sample(crownsAt.add(normalize(sun.xz).mul(0.016))).g;
    forest.mulAssign(crowns.sub(sunward).mul(1.3).add(1).clamp(0.6, 1.4));
    // Up close: undergrowth in the shade of the trees.
    forest.mulAssign(mix(float(1), smoothstep(0.36, 0.7, blades.g.mul(0.6).add(small.g.mul(0.4))).mul(1.1).add(0.3), near));
    const wooded = smoothstep(0.28, 0.62, cover.x.add(medium.r.sub(0.5).mul(0.7)));
    const result = mix(meadow, forest, wooded).toVar();

    // Rock in tilted beds, with grass left on the ledges.
    const beds = patterns.sample(side.div(vec2(512, 170))).r;
    const tilted = height.add(side.x.mul(0.125)).add(medium.r.mul(4)).add(large.r.mul(34));
    const layers = vec2(side.x.div(1024), tilted.div(150)).toVar();
    const strata = patterns.sample(layers).g.toVar();
    const above = patterns.sample(layers.add(vec2(0, 0.011))).g;
    // Upright joints. Only the deepest count, so that they melt away with distance instead of flickering.
    const joints = patterns.sample(vec2(place.y.add(place.x.mul(0.2)).div(64), height.add(medium.r.mul(20)).div(260))).toVar();
    const grain = mix(medium.g, joints.g, upright);
    const tone = beds.mul(0.4).add(strata.mul(0.4)).add(grain.mul(0.2));
    const rock = mix(colour(0.115, 0.108, 0.105), colour(0.34, 0.31, 0.28), smoothstep(0.36, 0.64, tone)).toVar();
    rock.assign(mix(rock, ROCK_RUST, smoothstep(0.5, 0.68, large.r).mul(0.45)));
    // The top of a bed catches the light, and the one below it lies in its shadow.
    rock.mulAssign(strata.sub(above).mul(mix(1.1, 3.2, close)).add(1).clamp(0.5, 1.4));
    rock.mulAssign(smoothstep(0.38, 0.28, joints.g).mul(upright).mul(0.5).oneMinus());
    const bare = smoothstep(0.3, 0.62, cover.y.add(medium.g.sub(0.5).mul(0.5)).add(strata.sub(0.5).mul(0.7)));
    result.assign(mix(result, rock, bare));

    result.assign(mix(result, colour(0.78, 0.82, 0.88), smoothstep(0.35, 0.6, cover.z.add(medium.g.sub(0.5).mul(0.7)))));

    // The beach: pale stones, dark where the water has wet them.
    const stones = mix(colour(0.2, 0.175, 0.14), colour(0.4, 0.36, 0.3), small.g).toVar();
    stones.mulAssign(mix(float(1), smoothstep(0.34, 0.62, small.z).mul(1.1).add(0.45), close));
    const wash = height.add(medium.g.sub(0.5).mul(0.9)).toVar();
    stones.assign(mix(WET_SAND, stones, smoothstep(0.3, 0.62, wash)));
    // Under water: a pale bed. At the highest reach of the waves: a line of weed and driftwood.
    stones.assign(mix(stones, LAKE_BED.mul(small.g.add(0.5)), smoothstep(-0.05, -0.4, height)));
    const drift = smoothstep(0.75, 0.95, wash).mul(smoothstep(1.2, 1, wash)).mul(smoothstep(0.46, 0.56, small.w));
    stones.mulAssign(drift.mul(0.6).oneMinus());
    result.assign(mix(result, stones, smoothstep(0.35, 0.75, cover.w.add(medium.g.sub(0.5).mul(0.5)))));
    result.mulAssign(smoothstep(0.05, 0.55, height).mul(1 - WET_SHADE).add(WET_SHADE));
    return result;
  })();

  material.normalNode = Fn(() => {
    // On cliffs they are wide and low, as ledges are.
    const bumps = (gap: number) =>
      mix(patterns.sample(place.div(gap)).zw, patterns.sample(side.div(vec2(gap * 4, gap))).zw, upright).sub(0.5);
    const medium = bumps(128).toVar();
    const small = bumps(32);
    const rough = cover.y.mul(1.2).add(0.35).sub(cover.x.mul(0.2));
    const bump = medium.mul(1.1).add(small.mul(smoothstep(700, 80, far)).mul(1.1)).mul(rough);
    return transformNormalToView(normalize(normalWorldGeometry.add(vec3(bump.x, 0, bump.y))));
  })();
  shadeBy(material, attribute<'float'>('sunlit', 'float'));
  return material;
}

/**
 * The lake. It mirrors the sky, and the mountains too: each point follows its
 * reflected ray over the map of the valley until the ray meets the ground.
 */
function waterMaterial(air: Air, map: DataTexture) {
  const { patterns, clock, sun, sky, mist } = air;
  const seen = texture(map);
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
    // Gusts leave long lanes of rougher and smoother water, a little across the valley.
    const lanes = patterns.sample(vec2(place.x.add(place.y.mul(0.25)).div(128), place.y.div(1024)).add(vec2(clock.mul(0.004), 0))).g.toVar();
    wind.mulAssign(smoothstep(0.34, 0.62, lanes).mul(0.95).add(0.45));
    // The finest ripples, only where they are near enough to be seen.
    const fine = patterns.sample(place.div(8).add(vec2(clock.mul(0.055), clock.mul(-0.032)))).toVar();
    const ripples = fine.zw.sub(0.5).mul(smoothstep(170, 25, far)).mul(0.55);
    const tilt = a.mul(0.7).add(b).add(ripples).mul(0.2).mul(wind).div(calm).toVar();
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
    const depths = mix(colour(0.17, 0.185, 0.12), colour(0.012, 0.062, 0.072), smoothstep(0, 5, deep)).toVar();
    depths.assign(mix(depths, SHALLOWS, smoothstep(0.4, 2.2, deep).mul(smoothstep(7, 2.6, deep)).mul(0.6)));
    const result = mix(depths, mirrored, shine.mul(0.94).add(0.03)).toVar();

    // The sun, broken up by the ripples.
    const half = normalize(toEye.add(sun));
    const glint = max(dot(normal, half), 0).toVar();
    // Two patterns drift past each other, and it flashes where the bright parts of both meet.
    const across = patterns.sample(place.div(16).add(vec2(clock.mul(-0.03), clock.mul(0.021)))).g;
    const sparkle = smoothstep(0.52, 0.64, fine.g.mul(0.55).add(across.mul(0.45)));
    const glitter = pow(glint, 700).mul(34).mul(sparkle).add(pow(glint, 90).mul(sparkle.mul(0.5).add(0.32)));
    result.addAssign(vec3(1, 0.8, 0.52).mul(glitter));

    // Small waves break in a thin, uneven line along the shore.
    const wash = patterns.sample(place.div(24).add(vec2(clock.mul(0.012), 0))).g;
    const edge = smoothstep(0.55, 0.05, deep.add(wash.sub(0.5).mul(1.1)));
    // Behind it more lines come in, one after another, and die away at the shore.
    const wave = deep.mul(0.85).add(clock.mul(0.16)).add(wash.sub(0.5).mul(1.6)).fract();
    const crest = smoothstep(0.6, 0.92, wave).mul(smoothstep(1, 0.95, wave));
    const lines = crest.mul(smoothstep(2.4, 0.5, deep)).mul(smoothstep(0.42, 0.52, fine.g.mul(0.5).add(wash.mul(0.5))));
    const reach = smoothstep(600, 150, far);
    return mix(result, FOAM, max(edge.mul(0.55), lines.mul(reach).mul(0.8)));
  })();
  // The bed shows through where it is shallow, unless the water is seen so flat that it only mirrors.
  const flat = pow(normalize(cameraPosition.sub(positionWorld)).y.oneMinus(), 6);
  const thick = smoothstep(0, 3.6, deep).mul(0.8).add(smoothstep(0, 0.12, deep).mul(0.2));
  material.opacityNode = mix(thick, smoothstep(0, 0.5, deep), flat);
  return material;
}

/** Peaks beyond the valley. They keep their distance, as distant things seem to. */
function farPeaks(air: Air) {
  const { patterns, mist } = air;
  const across = 320;
  const rings = 21;
  /** Rings are this much of the way between the broad folds of the land. */
  const fold = 8 / (rings - 1);
  const points: number[] = [];
  const order: number[] = [];
  const heightOf = (angle: number, ring: number) => {
    const t = angle * 9;
    let crest = 0;
    for (let i = 0, size = 0.55; i < 6; i++, size *= 0.52) {
      crest += (1 - Math.abs(noise(t * 2 ** i * 0.55 + i * 9, ring * fold * 0.45 * 1.6 ** i + 3, 256, 256))) ** 2 * size;
    }
    const shape = Math.sin((ring / (rings - 1)) * Math.PI);
    return -120 + (900 + 1500 * crest) * Math.pow(shape, 0.8) * blend(0.62, 1.05, smooth(-0.3, 0.5, noise(t * 0.5, 7, 256, 256)));
  };
  for (let ring = 0; ring < rings; ring++) {
    for (let i = 0; i <= across; i++) {
      const angle = (i / across - 0.5) * Math.PI * 1.25;
      const radius = 4600 + ring * fold * 560;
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

  const material = new MeshBasicNodeMaterial({ fog: false });
  material.colorNode = Fn(() => {
    const ray = normalize(positionWorld.sub(cameraPosition)).toVar();
    const height = positionWorld.y;
    const rough = patterns.sample(vec2(positionWorld.x.add(positionWorld.z), height.mul(1.6)).div(2400)).g;
    const facing = max(dot(normalize(normalWorldGeometry), vec3(SUN.x, SUN.y, SUN.z)), 0);
    // Snow does not stay where it is steep, which lets the ridges show.
    const steep = smoothstep(0.62, 0.36, normalWorldGeometry.y.add(rough.sub(0.5).mul(0.5)));
    const snow = smoothstep(760, 1150, height.add(rough.sub(0.5).mul(1300))).mul(steep.mul(0.75).oneMinus());
    const ground = mix(colour(0.1, 0.12, 0.12), colour(0.75, 0.8, 0.88), snow);
    const lit = ground.mul(vec3(...SUNLIGHT).mul(facing).add(vec3(...SKYLIGHT)));
    // Mist fills the valleys between them and thins towards the tops.
    const clear = smoothstep(150, 1700, height).mul(0.36);
    return mix(mist(ray), lit, clear);
  })();
  const plain = new MeshBasicNodeMaterial({ fog: false });
  plain.colorNode = Fn(() => {
    const facing = max(dot(normalWorldGeometry, vec3(SUN.x, SUN.y, SUN.z)), 0);
    const lit = colour(0.55, 0.6, 0.67).mul(vec3(...SUNLIGHT).mul(facing).add(vec3(...SKYLIGHT)));
    const clear = smoothstep(150, 1700, positionWorld.y).mul(0.36);
    return varying(mix(mist(normalize(positionWorld.sub(cameraPosition))), lit, clear));
  })();
  setPlain(material, plain);
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 5;
  return mesh;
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

export function createGround(land: Land, air: Air) {
  const data = new Uint16Array(land.map.length);
  for (let i = 0; i < data.length; i++) data[i] = DataUtils.toHalfFloat(land.map[i]);
  const map = new DataTexture(data, MAP_COLUMNS, ROWS, RGBAFormat, HalfFloatType);
  map.wrapS = ClampToEdgeWrapping;
  map.wrapT = RepeatWrapping;
  map.magFilter = map.minFilter = LinearFilter;
  map.needsUpdate = true;

  const landSurface = landMaterial(air);
  const waterSurface = waterMaterial(air, map);
  setPlain(landSurface, plainLand(air));
  setPlain(waterSurface, plainWater(air));

  const lengths = Array.from({ length: LENGTHS }, (_, index) => {
    const group = new Group();
    const levels = [1, 2].map((step) => {
      const { ground, water } = lengthOfLand(land, index, step);
      const level = new Group();
      const earth = new Mesh(ground, landSurface);
      earth.receiveShadow = true;
      const lake = new Mesh(water, waterSurface);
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
  });
  return { lengths, peaks: farPeaks(air) };
}
