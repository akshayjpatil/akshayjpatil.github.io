/**
 * The long grass and the flowers in it. Every blade has a seat in a square patch
 * that wraps round the soldier, and the graphics card alone works out where that
 * is, how high the ground is there and how the wind bends it, so nothing is sent
 * to it while the soldier walks.
 */
import {
  BufferAttribute,
  DoubleSide,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  MeshBasicNodeMaterial,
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
  float,
  Fn,
  max,
  min,
  mix,
  normalize,
  positionGeometry,
  pow,
  select,
  sin,
  smoothstep,
  step,
  texture,
  uniform,
  varyingProperty,
  vec2,
  vec3,
} from 'three/tsl';
import { randomFrom } from '../jet/noise';
import { setPlain } from '../jet/plain';
import { BEACON_RING, SUMMIT_RING } from '../lib/isle';
import { paintOf, type Air } from './air';
import type { Land } from './land';
import type { Painter } from './paint';
import type { Tread } from './tread';
import { HEADING } from './wind';

/** The ground as pictures, seen from above. */
export interface Maps {
  heights: Texture;
  cover: Texture;
}

/** The colour of bare ground at a place, given its cover, height and how level it is. */
export type GroundColour = (
  air: Air,
  cover: Node<'vec4'>,
  place: Node<'vec2'>,
  height: Node<'float'>,
  level: Node<'float'>,
) => Node<'vec3'>;

interface Ring {
  /** Metres across the patch. Blades shrink to nothing toward its edge. */
  across: number;
  blades: number;
  /** Rows of corners between the root and the tip. */
  rows: readonly number[];
  /** Metres from the middle to the edge of a blade nearby, and how much of that is added for each metre away. */
  wide: number;
  grows: number;
  /** Where the middle is: 0 at the soldier, 1 at what the camera looks at. */
  ahead: number;
  /** Whether it shows every step and blast, or only where the soldier stands. */
  trodden: boolean;
}

const RINGS: readonly Ring[] = [
  { across: 46, blades: 46000, rows: [0, 0.36, 0.72], wide: 0.02, grows: 0.0011, ahead: 0.45, trodden: true },
  { across: 88, blades: 34000, rows: [0, 0.45, 0.78], wide: 0.026, grows: 0.0014, ahead: 1, trodden: false },
  { across: 196, blades: 36000, rows: [0, 0.55], wide: 0.05, grows: 0.0024, ahead: 1.4, trodden: false },
];
const FLOWERS = 9000;
/** Nothing grows on the paving round a beacon, nor on the larger ring at the summit. */
const RING_CLEAR = BEACON_RING - 0.1;
const SUMMIT_CLEAR = SUMMIT_RING - 0.1;

/** Seats spread evenly but not in rows, in no order, so that leaving out the last of them thins all alike. */
function seats(count: number, seed: number) {
  const random = randomFrom(seed);
  const side = Math.ceil(Math.sqrt(count));
  const order = Uint32Array.from({ length: side * side }, (_, i) => i);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  const values = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    values[i * 4] = ((order[i] % side) + random()) / side;
    values[i * 4 + 1] = (Math.floor(order[i] / side) + random()) / side;
    values[i * 4 + 2] = random();
    values[i * 4 + 3] = random();
  }
  return new InstancedBufferAttribute(values, 4);
}

/** A blade: x is the side, -1 to 1, and y how far up it is. */
function bladeShape(rows: readonly number[], count: number, seed: number) {
  const points = rows.flatMap((row) => [-1, row, 0, 1, row, 0]);
  points.push(0, 1, 0);
  const index: number[] = [];
  for (let i = 0; i + 1 < rows.length; i++) {
    const a = i * 2;
    index.push(a, a + 1, a + 2, a + 2, a + 1, a + 3);
  }
  const last = (rows.length - 1) * 2;
  index.push(last, last + 1, last + 2);
  const geometry = new InstancedBufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(points), 3));
  geometry.setIndex(index);
  geometry.setAttribute('seat', seats(count, seed));
  geometry.instanceCount = count;
  return geometry;
}

/**
 * A flower of height 1. x and z are for the head, which has a radius of 1. The
 * last number says what a corner is of.
 */
function flowerShape(count: number) {
  const [stem, petal, heart] = [0, 1, 2];
  const points: number[] = [];
  const corner = (x: number, y: number, z: number, part: number) => points.push(x, y, z, part);
  for (const [x, y] of [[-0.09, -1], [0.09, -1], [0, 0]]) corner(x, y, 0, stem);
  const petals = 5;
  for (let i = 0; i < petals; i++) {
    const at = (turn: number, reach: number): [number, number] => {
      const angle = ((i + turn) / petals) * Math.PI * 2;
      return [Math.cos(angle) * reach, Math.sin(angle) * reach];
    };
    const [root, left, right, tip] = [at(0, 0.1), at(-0.4, 0.8), at(0.4, 0.8), at(0, 1.05)];
    for (const [x, z] of [root, left, tip, root, tip, right]) corner(x, Math.hypot(x, z) * 0.35, z, petal);
  }
  for (let i = 0; i < 4; i++) {
    const [a, b] = [i, i + 1].map((k) => (k / 4) * Math.PI * 2);
    corner(0, 0.3, 0, heart);
    corner(Math.cos(a) * 0.3, 0.2, Math.sin(a) * 0.3, heart);
    corner(Math.cos(b) * 0.3, 0.2, Math.sin(b) * 0.3, heart);
  }
  const geometry = new InstancedBufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(points), 4));
  geometry.setAttribute('seat', seats(count, 77));
  geometry.instanceCount = count;
  return geometry;
}

/** For the world without a graphics card, whose processor has better things to do. */
const nothing = new MeshBasicNodeMaterial();
nothing.visible = false;

export function createGrass(land: Land, maps: Maps, groundColour: GroundColour, air: Air, paint: Painter, tread: Tread) {
  /** Fewer blades are drawn wider, so that the field stays full. */
  const fuller = uniform(1);
  const seat = attribute<'vec4'>('seat', 'vec4');
  const heights = texture(maps.heights);
  const cover = texture(maps.cover);
  const noiseAt = (place: Node<'vec2'>) => air.patterns.sample(place);
  const clearings = [
    ...land.beacons.map((spot) => ({ ...spot, clear: RING_CLEAR })), { ...land.summit, clear: SUMMIT_CLEAR },
  ];

  /** Everything that a plant in the patch needs to know about where it stands. */
  const standing = (across: number, centre: Node<'vec2'>, trodden: boolean) => {
    const place = seat.xy.add(centre.div(across).sub(seat.xy).add(0.5).floor()).mul(across).toVar();
    const at = place.div(land.size).add(0.5).toVar();
    const height = heights.sample(at).r.toVar();
    const reach = 0.7;
    const east = heights.sample(at.add(vec2(reach / land.size, 0))).r;
    const south = heights.sample(at.add(vec2(0, reach / land.size))).r;
    const up = normalize(vec3(height.sub(east), reach, height.sub(south))).toVar();
    const covered = cover.sample(at).toVar();
    const bare = max(max(covered.g, covered.b), covered.a);
    const edge = smoothstep(0.78, 1, place.sub(centre).length().mul(2 / across).add(seat.z.mul(0.12))).oneMinus();
    let grows = edge
      .mul(smoothstep(0.2, 0.6, covered.r.sub(seat.w.mul(0.25))))
      .mul(smoothstep(0.35, 0.7, bare.add(seat.z.mul(0.2))).oneMinus())
      .mul(smoothstep(0.72, 0.82, up.y))
      .mul(smoothstep(0.5, 1.2, height));
    for (const { x, z, clear } of clearings) {
      grows = grows.mul(smoothstep(clear - 0.4, clear + 0.6, place.sub(vec2(x, z)).length().sub(seat.z.mul(0.5))));
    }
    /** Which way legs and blasts push it over, and how far. */
    const aside = tread.aside(place, trodden).toVar();
    const pressed = min(aside.length(), 1).toVar();
    return { place, height, up, covered, grows: grows.toVar(), pressed, aside, wind: air.wind(place).toVar() };
  };

  const bladeMaterial = ({ across, wide, grows: wider, trodden }: Ring, centre: Node<'vec2'>) => {
    const tint = varyingProperty('vec3', 'grassTint');
    const facing = varyingProperty('vec3', 'grassFacing');
    const open = varyingProperty('float', 'grassOpen');
    /** Across the blade and up it, and how near it is. */
    const spot = varyingProperty('vec3', 'grassSpot');

    const position = Fn(() => {
      const { place, height, up, covered, grows, pressed, aside, wind } = standing(across, centre, trodden);
      const [side, along] = [positionGeometry.x, positionGeometry.y];
      const luck = seat.z;

      // Tufts of a few hands across, and drifts of tall grass that has gone to seed.
      const tuft = noiseAt(place.mul(0.19)).toVar();
      const drift = noiseAt(place.mul(0.0135).add(0.37)).toVar();
      const tall = smoothstep(0.54, 0.66, drift.r.add(tuft.g.sub(0.5).mul(0.16))).toVar();
      const seeded = step(seat.w, tall.mul(0.55)).toVar();
      const short = smoothstep(0.3, 0.7, tuft.g).mul(0.26).add(luck.mul(0.16)).add(0.25);
      const long = mix(short, luck.mul(0.35).add(0.62), tall).mul(grows).mul(pressed.mul(0.3).oneMinus()).toVar();

      // Blades of a tuft lean together, each a little its own way, and the wind bends the tall ones most.
      const turn = tuft.r.mul(17).add(luck.mul(2.6)).toVar();
      const own = vec2(cos(turn), sin(turn));
      // Long blades are slacker. Rolling waves run downwind through them, and each one quivers at its own pace.
      const slack = long.mul(0.9).add(0.35).toVar();
      const gusty = wind.z;
      const beat = air.clock.mul(luck.mul(2.6).add(5.2).div(slack)).add(seat.w.mul(40));
      const roll = sin(dot(place, vec2(HEADING.x, HEADING.z)).mul(1.05).sub(air.clock.mul(5.6)).add(tuft.r.mul(5)));
      const quiver = sin(beat.sub(along.mul(1.6))).mul(0.13).mul(gusty.mul(gusty)).add(roll.mul(0.24).mul(gusty.mul(gusty)));
      const lean = own
        .mul(seat.w.mul(0.45).add(0.12))
        .add(wind.xy.mul(slack.mul(1.05)))
        .add(wind.xy.mul(quiver.mul(slack).div(max(gusty, 0.1))))
        .add(own.yx.mul(sin(beat.mul(0.73)).mul(0.07).mul(gusty)))
        .add(aside.mul(1.7))
        .toVar();
      // It bends along an arc and keeps its length.
      const pull = max(lean.length(), 0.02).toVar();
      const arc = min(pull.mul(1.15), 1.75).toVar();
      const swept = cos(arc.mul(along)).oneMinus().div(arc);
      const stands = sin(arc.mul(along)).div(arc);

      const toEye = cameraPosition.xz.sub(place).toVar();
      const away = toEye.length().toVar();
      const across2 = normalize(vec2(toEye.y.negate(), toEye.x).div(away).mul(1.1).add(own));
      const taper = pow(along, 1.7).oneMinus().mul(smoothstep(-0.5, 0.3, along));
      // A seed head: a thin stalk that swells before its tip.
      const head = smoothstep(0.5, 0.78, along).mul(along.oneMinus().mul(4.5)).add(0.3);
      const half = mix(taper, head, seeded).mul(away.mul(wider).add(wide)).mul(fuller).mul(grows)
        .mul(luck.mul(0.5).add(0.75));
      const over = lean.div(pull).mul(swept).mul(long).add(across2.mul(side).mul(half));

      // Roots are the colour of the ground, and tips are lighter and warmer, more so where a gust turns them over.
      const root = groundColour(air, covered, place, height, up.y).toVar();
      const patch = smoothstep(0.38, 0.64, drift.g);
      const fresh = mix(paintOf(0x4f9434), paintOf(0x93ad3a), patch);
      const tip = mix(fresh, paintOf(0xcfb068), tall.mul(0.3).add(seeded.mul(0.5)));
      const gust = smoothstep(0.35, 1, gusty).mul(roll.mul(0.25).add(0.8));
      const rise = pow(along, 1.25).toVar();
      const lit = mix(root, tip.mul(luck.mul(0.24).add(0.86)), rise.mul(0.62));
      tint.assign(lit.mul(gust.mul(rise).mul(0.55).add(0.9)));
      facing.assign(
        up.add(vec3(lean.x, 0, lean.y).mul(rise.mul(0.42))).add(vec3(across2.x, 0, across2.y).mul(side.mul(0.16)))
      );
      const nearby = smoothstep(50, 8, away);
      spot.assign(vec3(side, along, smoothstep(22, 5, away)));
      open.assign(mix(float(1), mix(tall.mul(-0.1).add(0.42), 1, smoothstep(0, 0.7, along)), nearby));

      const point = vec3(
        place.x.add(over.x), height.add(stands.mul(long)).sub(0.03), place.y.add(over.y),
      );
      // One that does not grow has no size, so none of its corners may be apart.
      return select(grows.lessThan(0.05), vec3(place.x, height.sub(2), place.y), point);
    })();

    // From nearby a blade has a pale rib and fine, long furrows, and is dry at some tips.
    const rib = smoothstep(0.24, 0.05, spot.x.abs()).mul(0.2);
    const furrows = sin(spot.x.mul(17)).mul(0.07);
    const dry = vec3(0.16, 0.06, -0.06).mul(smoothstep(0.72, 1, spot.y));
    const detail = vec3(rib.add(furrows)).add(dry).mul(spot.z).add(1);
    const material = paint({
      colour: tint, detail, position, normal: facing, hollow: open, side: DoubleSide, through: 0.62, rim: 0, soft: 0.3, gloss: 0.05,
    });
    setPlain(material, nothing);
    return material;
  };

  const flowerMaterial = (across: number, centre: Node<'vec2'>) => {
    const tint = varyingProperty('vec3', 'flowerTint');
    const corner = attribute<'vec4'>('position', 'vec4');
    const position = Fn(() => {
      const { place, height, grows, pressed, aside, wind } = standing(across, centre, true);
      // Each kind keeps to its own drifts, thick in the middle and thin at the edge.
      const drift = noiseAt(place.mul(0.031).add(0.61)).toVar();
      const kind = noiseAt(place.mul(0.0082).add(0.13)).g;
      const here = smoothstep(0.575, 0.65, drift.g.mul(0.6).add(drift.r.mul(0.4)));
      const blooms = step(seat.w, here).mul(step(0.4, grows)).toVar();
      const long = seat.z.mul(0.24).add(0.34).mul(pressed.mul(0.6).oneMinus());
      const nod = sin(air.clock.mul(seat.z.mul(2).add(4)).add(seat.w.mul(50))).mul(0.3).mul(wind.z).add(1);
      const lean = wind.xy.mul(nod.mul(0.17)).add(aside.mul(0.35));
      const away = cameraPosition.xz.sub(place).length();
      const size = away.mul(0.0016).add(0.046).mul(seat.w.mul(0.4).add(0.8)).mul(blooms);
      const [part, up] = [corner.w, corner.y];
      const isStem = step(part, 0.5);
      const turn = seat.z.mul(40);
      const [c, s] = [cos(turn), sin(turn)];
      const head = vec3(corner.x.mul(c).sub(corner.z.mul(s)), up, corner.x.mul(s).add(corner.z.mul(c))).toVar();
      // Heads look up and a little toward the south, where the camera mostly is.
      head.assign(vec3(head.x, head.y.sub(head.z.mul(0.45)), head.z.add(head.y.mul(0.4))));
      const top = vec3(place.x.add(lean.x), height.add(long).sub(dot(lean, lean).mul(1.4)), place.y.add(lean.y));
      const stem = vec3(place.x.add(corner.x.mul(size).mul(1.6)), height, place.y);
      const petals = select(
        kind.lessThan(0.46), paintOf(0xfdfaf0), select(kind.lessThan(0.56), paintOf(0xffd23f), paintOf(0x9c78e0)),
      );
      const heart = select(
        kind.lessThan(0.46), paintOf(0xf6b92c), select(kind.lessThan(0.56), paintOf(0xe08a1e), paintOf(0xfbe8a0)),
      );
      tint.assign(select(isStem.greaterThan(0.5), paintOf(0x6fa23c), select(part.greaterThan(1.5), heart, petals)));
      const bloom = mix(top.add(head.mul(size)), select(up.lessThan(-0.5), stem, top), isStem);
      return select(blooms.lessThan(0.5), vec3(place.x, height.sub(2), place.y), bloom);
    })();
    const material = paint(
      { colour: tint, position, normal: vec3(-0.25, 0.9, -0.2), side: DoubleSide, through: 0.5, rim: 0, soft: 0.3 }
    );
    setPlain(material, nothing);
    return material;
  };

  const rings = RINGS.map((ring, i) => {
    const centre = uniform(new Vector2());
    const mesh = new Mesh(bladeShape(ring.rows, ring.blades, 91 + i), bladeMaterial(ring, centre));
    return { mesh, centre, count: ring.blades, ahead: ring.ahead };
  });
  const meadow = uniform(new Vector2());
  const flowers = new Mesh(flowerShape(FLOWERS), flowerMaterial(54, meadow));
  const all = [...rings, { mesh: flowers, centre: meadow, count: FLOWERS, ahead: 0.9 }];
  for (const { mesh } of all) {
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
  }

  return {
    meshes: all.map(({ mesh }) => mesh),
    follow(focus: Vector3, feet: Vector3) {
      for (const { centre, ahead } of all) {
        centre.value.set(feet.x + (focus.x - feet.x) * ahead, feet.z + (focus.z - feet.z) * ahead);
      }
    },
    /** Draws a smaller share of the blades. */
    thin(share: number) {
      fuller.value = share > 0 ? Math.min(1.7, 1 / Math.sqrt(share)) : 1;
      for (const { mesh, count } of all) {
        mesh.geometry.instanceCount = Math.ceil(count * share);
        mesh.visible = share > 0;
      }
    },
  };
}
