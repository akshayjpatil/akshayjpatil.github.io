/** The island's ground: the meadows, the cliffs, the beach and the paths, and the maps that other things read it from. */
import {
  BufferAttribute,
  BufferGeometry,
  DataTexture,
  DataUtils,
  Group,
  HalfFloatType,
  LinearFilter,
  Mesh,
  RedFormat,
  type Node,
} from 'three/webgpu';
import {
  attribute,
  Fn,
  max,
  mix,
  normalWorldGeometry,
  positionLocal,
  positionWorld,
  smoothstep,
  vec2,
  vec3,
} from 'three/tsl';
import { paintOf, type Air } from './air';
import { caustics, nearby, reliefOf } from './detail';
import type { Land } from './land';
import type { Painter } from './paint';

/** The ground is drawn in this many squares each way, so that those out of view cost nothing. */
const SQUARES = 4;

// Darker than they are to look, for the sun is brighter than white.
const MEADOW = paintOf(0x5f9434);
const SUNNY = paintOf(0x8aa53e);
const DEEP = paintOf(0x3b7a35);
const MOSS = paintOf(0x4f7a35);
const CLIFF = paintOf(0x90887a);
const PALE = paintOf(0xb0a48c);
const COOL = paintOf(0x6f7b88);
const CREVICE = paintOf(0x57525a);
const SAND = paintOf(0xd8bf88);
const WET_SAND = paintOf(0xa08656);
const BED = paintOf(0xcfc993);
const EARTH = paintOf(0x7d6547);
const PALE_EARTH = paintOf(0x96794f);

/** The grass by itself, in drifts as broad as brush strokes. The blades take it too. */
const meadow = ({ patterns }: Air, place: Node<'vec2'>) => {
  const huge = patterns.sample(place.div(190)).toVar();
  const broad = patterns.sample(place.div(vec2(74, 58))).toVar();
  const strokes = patterns.sample(place.mul(vec2(1, 0.62)).div(21)).toVar();
  const sunny = broad.r.mul(0.7).add(huge.g.mul(0.3)).add(strokes.g.sub(0.5).mul(0.22));
  const deep = huge.r.mul(0.65).add(broad.g.mul(0.35)).add(strokes.r.sub(0.5).mul(0.2));
  const grass = mix(MEADOW, SUNNY, smoothstep(0.5, 0.6, sunny).mul(0.75)).toVar();
  return mix(grass, DEEP, smoothstep(0.47, 0.58, deep).mul(0.72));
};

/**
 * The colour of the ground at a place in the world. `cover` holds the amounts of
 * grass, rock, sand and earth, and `normalY` tells how steep it is.
 */
export const groundColour = (
  air: Air,
  cover: Node<'vec4'>,
  place: Node<'vec2'>,
  height: Node<'float'>,
  normalY: Node<'float'>,
) =>
  Fn(() => {
    const { patterns } = air;
    const medium = patterns.sample(place.div(13)).toVar();
    const small = patterns.sample(place.div(4.1)).toVar();
    const ragged = medium.g.sub(0.5).add(small.g.sub(0.5).mul(0.6)).toVar();
    const colour = meadow(air, place).toVar();

    // Trodden earth: bare in the middle, with tufts that reach in from its sides.
    const earth = mix(EARTH, PALE_EARTH, smoothstep(0.42, 0.6, medium.r.mul(0.6).add(small.g.mul(0.4))));
    colour.assign(mix(colour, earth, smoothstep(0.24, 0.52, cover.w.add(ragged.mul(0.55))).mul(0.9)));

    // Sand, damp where the waves reach and pale under water.
    const wash = height.add(medium.g.sub(0.5).mul(0.7)).toVar();
    const sand = mix(SAND, PALE_EARTH, smoothstep(0.52, 0.68, medium.r).mul(0.35)).toVar();
    sand.assign(mix(WET_SAND, sand, smoothstep(0.22, 0.4, wash)));
    sand.assign(mix(sand, BED, smoothstep(0.02, -0.25, height)));
    colour.assign(mix(colour, sand, smoothstep(0.34, 0.62, cover.z.add(ragged.mul(0.5)))));

    // Cliffs in level beds, broad and calm, that rise and dip only a little over many metres.
    const dip = patterns.sample(place.div(140)).r.sub(0.5).mul(9);
    const level = height.add(dip).toVar();
    const along = place.x.add(place.y);
    const beds = patterns.sample(vec2(along.div(420), level.div(34))).toVar();
    const strokes = patterns.sample(vec2(along.div(95), level.div(13))).toVar();
    const rock = mix(CLIFF, PALE, smoothstep(0.5, 0.56, beds.g.mul(0.8).add(strokes.g.mul(0.2)))).toVar();
    rock.assign(mix(rock, COOL, smoothstep(0.48, 0.42, beds.r.mul(0.75).add(strokes.r.mul(0.25))).mul(0.7)));
    // Dark lines where one bed lies on the next.
    const seam = level.div(4.2).add(strokes.r.sub(0.5).mul(0.7)).fract();
    rock.assign(mix(rock, CREVICE, smoothstep(0.9, 0.96, seam).mul(smoothstep(0.42, 0.52, strokes.g)).mul(0.55)));
    // Upright joints, read from above: a steep face draws them out from its top to its foot.
    const joints = patterns.sample(place.div(24)).toVar();
    rock.mulAssign(smoothstep(0.36, 0.62, joints.r).mul(0.3).add(0.84));
    rock.assign(mix(rock, CREVICE, smoothstep(0.36, 0.31, joints.g).mul(0.6)));
    // Chips and flakes, for whoever stands before it.
    const flakes = patterns.sample(vec2(along.div(14), level.div(3.4))).toVar();
    rock.mulAssign(smoothstep(0.49, 0.53, flakes.g).mul(0.13).add(0.93));
    rock.mulAssign(smoothstep(0.4, 0.36, flakes.r.mul(0.6).add(small.g.mul(0.4))).mul(0.25).oneMinus());
    // Moss keeps to whatever is nearly level.
    const ledge = smoothstep(0.6, 0.72, normalY.add(ragged.mul(0.4)));
    const moss = mix(MOSS, DEEP, smoothstep(0.5, 0.54, small.g)).toVar();
    rock.assign(mix(rock, moss, ledge.mul(smoothstep(0.8, 2.5, height)).mul(0.85)));
    // Wet and dark along the foot of the cliffs in the sea.
    rock.mulAssign(smoothstep(-0.1, 0.7, wash).mul(0.4).add(0.6));

    const steep = smoothstep(0.8, 0.72, normalY.add(ragged.mul(0.12)));
    // The amounts are read a metre and a half apart. Steepness keeps the edge of the cliff sharp between them.
    const bare = max(steep, smoothstep(0.5, 0.75, cover.y.add(ragged.mul(0.4))).mul(smoothstep(0.92, 0.84, normalY)));
    return mix(colour, rock, bare);
  })();

function squareOf({ size, cells, heights, cover }: Land, left: number, top: number) {
  const wide = cells + 1;
  const count = cells / SQUARES;
  const step = size / cells;
  const position = new Float32Array((count + 1) ** 2 * 3);
  const normal = new Float32Array(position.length);
  const covers = new Uint8Array((count + 1) ** 2 * 4);
  const order = new Uint16Array(count * count * 6);
  const at = (column: number, row: number) =>
    heights[Math.min(Math.max(row, 0), cells) * wide + Math.min(Math.max(column, 0), cells)];
  let next = 0;
  for (let r = 0, i = 0; r <= count; r++) {
    for (let c = 0; c <= count; c++, i++) {
      const column = left * count + c;
      const row = top * count + r;
      position[i * 3] = column * step - size / 2;
      position[i * 3 + 1] = at(column, row);
      position[i * 3 + 2] = row * step - size / 2;
      const x = at(column - 1, row) - at(column + 1, row);
      const z = at(column, row - 1) - at(column, row + 1);
      const long = Math.hypot(x, step * 2, z);
      normal[i * 3] = x / long;
      normal[i * 3 + 1] = (step * 2) / long;
      normal[i * 3 + 2] = z / long;
      for (let k = 0; k < 4; k++) covers[i * 4 + k] = cover[(row * wide + column) * 4 + k];
      if (r === count || c === count) continue;
      const [b, d, e] = [i + 1, i + count + 1, i + count + 2];
      // Cut along the flatter diagonal, so that the edges of cliffs are not saw teeth.
      const rising = Math.abs(at(column, row) - at(column + 1, row + 1)) < Math.abs(at(column + 1, row) - at(column, row + 1));
      order.set(rising ? [i, d, e, i, e, b] : [i, d, b, b, d, e], next);
      next += 6;
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(position, 3));
  geometry.setAttribute('normal', new BufferAttribute(normal, 3));
  geometry.setAttribute('cover', new BufferAttribute(covers, 4, true));
  geometry.setIndex(new BufferAttribute(order, 1));
  return geometry;
}

/** The heights and the cover as pictures, for whatever grows on the ground or washes over it. */
function maps({ size, cells, cover, heightAt }: Land) {
  // Finer than the ground itself, so that what is read between two points is still where the ground is.
  const fine = cells * 2;
  const heights = new Uint16Array(fine * fine);
  const at = (i: number) => ((i + 0.5) / fine - 0.5) * size;
  for (let row = 0; row < fine; row++) {
    for (let column = 0; column < fine; column++) {
      heights[row * fine + column] = DataUtils.toHalfFloat(heightAt(at(column), at(row)));
    }
  }
  // The middle of each cell is the middle of a dot of the picture.
  const covers = new Uint8Array(cells * cells * 4);
  const row = (cells + 1) * 4;
  for (let i = 0; i < covers.length; i++) {
    const from = i + Math.floor(i / (cells * 4)) * 4;
    covers[i] = (cover[from] + cover[from + 4] + cover[from + row] + cover[from + row + 4]) / 4;
  }
  const height = new DataTexture(heights, fine, fine, RedFormat, HalfFloatType);
  const covering = new DataTexture(covers, cells, cells);
  for (const map of [height, covering]) {
    map.magFilter = map.minFilter = LinearFilter;
    map.needsUpdate = true;
  }
  return { heights: height, cover: covering };
}

export function createGround(land: Land, air: Air, paint: Painter) {
  const cover = attribute<'vec4'>('cover', 'vec4');
  const place = positionWorld.xz;
  const { patterns } = air;
  const grain = patterns.sample(place.div(1.9)).toVar();
  // Rock is the roughest, then earth, and the turf under the blades is soft.
  const rough = max(cover.y.mul(2), max(cover.w.mul(1.1), smoothstep(0.86, 0.7, normalWorldGeometry.y).mul(2))).add(0.5);
  const fine = patterns.sample(place.div(0.62)).g.toVar();
  const pebbles = smoothstep(0.66, 0.72, fine.mul(0.5).add(grain.g.mul(0.5))).mul(smoothstep(0.35, 0.7, cover.w));
  const under = smoothstep(0.02, -0.3, positionWorld.y).mul(smoothstep(-7, -1, positionWorld.y));
  const material = paint({
    relief: reliefOf(air, normalWorldGeometry, positionWorld, 5.6).mul(rough).mul(nearby(90)),
    detail: vec3(fine.sub(0.5).mul(0.6).mul(nearby(16)).add(grain.g.sub(0.5).mul(0.55).mul(nearby(34))).add(1).add(pebbles.mul(nearby(26)).mul(0.4)))
      .add(vec3(0.75, 0.9, 0.8).mul(caustics(air, place)).mul(under).mul(nearby(70)).mul(0.8)),
    colour: groundColour(air, cover, positionWorld.xz, positionWorld.y, normalWorldGeometry.y),
    soft: 0.16,
    rim: 0,
  });
  // What casts the shade lies a little behind the ground, or slopes along the sun would shade themselves in stripes.
  material.castShadowPositionNode = positionLocal.sub(air.sun.mul(0.45));
  const group = new Group();
  for (let top = 0; top < SQUARES; top++) {
    for (let left = 0; left < SQUARES; left++) {
      const square = new Mesh(squareOf(land, left, top), material);
      square.castShadow = square.receiveShadow = true;
      group.add(square);
    }
  }
  return { group, ...maps(land) };
}
