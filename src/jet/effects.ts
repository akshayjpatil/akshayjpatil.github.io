/** Everything that burns, smokes, sprays or glows. All of it is drawn at once. */
import {
  AddEquation,
  BufferAttribute,
  CustomBlending,
  DoubleSide,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  MeshBasicNodeMaterial,
  OneFactor,
  OneMinusSrcAlphaFactor,
  type Node,
  type Vector3,
} from 'three/webgpu';
import {
  attribute,
  cameraPosition,
  cos,
  cross,
  dot,
  exp,
  float,
  Fn,
  fract,
  If,
  length,
  max,
  mix,
  normalize,
  positionGeometry,
  pow,
  select,
  sin,
  smoothstep,
  varying,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import type { Air } from './air';
import { smooth } from './noise';
import { setPlain } from './plain';

const MOST = 600;
const MOST_PUFFS = 340;

type Rgb = readonly [number, number, number];

/** What a piece looks like. The shader picks its shape by this number. */
const GLOW = 0;
/** A line of light with a hot middle, which fades towards its ends. */
const STREAK = 1;
/** A strip that joins up with the next one. */
const RIBBON = 2;
/** A cloud with torn edges, which can burn from the inside. */
const CLOUD = 3;
const SHOCK = 4;
/** A ring of foam that lies on the water, and a strip that does. */
const FOAM = 5;
const WAKE = 6;
const SHARD = 7;
const FLAME = 8;

/** Light: these are as bright as they look. */
const FLASH: Rgb = [9, 6, 3];
const EMBER: Rgb = [7, 2.1, 0.3];
const RING: Rgb = [0.8, 0.72, 0.6];
/** What burns inside a cloud, from its coolest to its hottest. */
const FIRE: readonly Rgb[] = [
  [0.75, 0.07, 0.01],
  [4.6, 0.95, 0.09],
  [6, 3.4, 0.8],
];
/** An engine's flame near the engine, further out, and in its middle. */
const FLAME_BLUE: Rgb = [0.35, 0.75, 2.6];
const FLAME_ORANGE: Rgb = [2.6, 0.75, 0.18];
const FLAME_CORE: Rgb = [5, 3.6, 2.2];
/** Surfaces: the sun and the sky light these. */
const SMOKE: Rgb = [0.12, 0.112, 0.108];
const TRAIL_SMOKE: Rgb = [0.1, 0.095, 0.095];
const SPRAY: Rgb = [0.42, 0.47, 0.5];
const FOAM_COLOUR: Rgb = [0.5, 0.56, 0.6];
const METAL: Rgb = [0.055, 0.045, 0.045];

/** An explosion lower than this throws up water. */
const NEAR_WATER = 19;
const GRAVITY = 24;

interface Puff {
  kind: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** Below 0 while it waits for its turn. */
  age: number;
  life: number;
  size: number;
  grow: number;
  colour: Rgb;
  /** 0 adds light, and more than that covers what is behind it. */
  cover: number;
  /** How hot a cloud starts, and how soon it cools. */
  heat: number;
  cooling: number;
  /** How soon the air stops it, and how much it falls. */
  drag: number;
  weight: number;
  /** Picks its part of the noise, and which way it is turned. */
  seed: number;
  spin: number;
  /** Seconds until a piece of debris leaves its next bit of smoke. */
  smokeIn: number;
}

const PLAIN_PUFF: Omit<Puff, 'x' | 'y' | 'z' | 'seed'> = {
  kind: CLOUD,
  vx: 0,
  vy: 0,
  vz: 0,
  age: 0,
  life: 1,
  size: 1,
  grow: 0,
  colour: SMOKE,
  cover: 0,
  heat: 0,
  cooling: 5,
  drag: 1.8,
  weight: 0,
  spin: 0,
  smokeIn: 0,
};

const rgb = (colour: Rgb) => vec3(colour[0], colour[1], colour[2]);

export class Effects {
  readonly mesh: Mesh;
  /** 1 as the guns fire, and soon 0 again. */
  firing = 0;
  /** Whether what lies below is lava, which throws up embers and not foam. */
  overLava = false;
  private readonly geometry = new InstancedBufferGeometry();
  private readonly spot = new InstancedBufferAttribute(new Float32Array(MOST * 4), 4);
  private readonly line = new InstancedBufferAttribute(new Float32Array(MOST * 4), 4);
  private readonly tint = new InstancedBufferAttribute(new Float32Array(MOST * 4), 4);
  private readonly look = new InstancedBufferAttribute(new Float32Array(MOST * 4), 4);
  private readonly puffs: Puff[] = [];
  private count = 0;

  constructor(air: Air) {
    const corners = new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]);
    this.geometry.setAttribute('position', new BufferAttribute(corners, 3));
    this.geometry.setIndex([0, 1, 2, 0, 2, 3]);
    for (const name of ['spot', 'line', 'tint', 'look'] as const) {
      this.geometry.setAttribute(name, this[name].setUsage(DynamicDrawUsage));
    }

    const material = effectsMaterial(air, true);
    setPlain(material, effectsMaterial(air, false));
    this.mesh = new Mesh(this.geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 30;
  }

  get busy() {
    return this.puffs.length > 0;
  }

  clear() {
    this.puffs.length = 0;
    this.firing = 0;
  }

  /** Moves everything on. The world moves by `shift` when the valley comes round again. */
  advance(dt: number, shift: number) {
    const { puffs } = this;
    this.firing = Math.max(0, this.firing - dt * 16);
    let kept = 0;
    // Debris adds smoke to the end of the list as this goes along.
    for (let i = 0; i < puffs.length; i++) {
      const puff = puffs[i];
      puff.age += dt;
      puff.z += shift;
      if (puff.age >= puff.life) continue;
      puffs[kept++] = puff;
      if (puff.age < 0) continue;
      const slow = Math.exp(-dt * puff.drag);
      puff.x += puff.vx * dt;
      puff.y += puff.vy * dt;
      puff.z += puff.vz * dt;
      puff.vx *= slow;
      puff.vy = puff.vy * slow - puff.weight * dt;
      puff.vz *= slow;
      puff.size += puff.grow * dt;
      puff.grow *= slow;
      if (puff.kind !== SHARD || puff.age > puff.life * 0.75 || (puff.smokeIn -= dt) > 0) continue;
      puff.smokeIn = 0.045;
      this.puff(puff, {
        ...{ vx: puff.vx * 0.2, vy: puff.vy * 0.2, vz: puff.vz * 0.2, size: 0.45, grow: 3 },
        ...{ life: 0.55, colour: SMOKE, cover: 0.42, heat: 0.95 - puff.age, cooling: 9 },
      });
    }
    puffs.length = kept;
  }

  private puff({ x, y, z }: { x: number; y: number; z: number }, puff: Partial<Puff>) {
    if (this.puffs.length >= MOST_PUFFS) return;
    this.puffs.push({ x, y, z, seed: Math.random(), ...PLAIN_PUFF, ...puff });
  }

  /** A fireball that turns to smoke, with sparks and debris. `drift` is how fast it still flies. */
  explode(at: Vector3, drift: number, large = 1) {
    const any = (reach: number) => (Math.random() * 2 - 1) * reach * large;
    this.puff(at, { kind: GLOW, size: 5 * large, grow: 34, life: 0.1, colour: FLASH, vz: drift });
    this.puff(at, { kind: SHOCK, size: 4 * large, grow: 120 * large, drag: 3.6, life: 0.34, colour: RING, vz: drift });
    // Evenly around, so that it never lumps together on one side.
    const clouds = 11;
    const start = Math.random() * 6.3;
    for (let i = 0; i < clouds; i++) {
      const angle = start + i * 2.4;
      const speed = (i ? 13 + 33 * Math.sqrt(i / clouds) : 0) * (0.8 + Math.random() * 0.4) * large;
      this.puff(at, {
        ...{ vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed * 0.8 + 5, vz: drift * 1.6 + any(26) },
        ...{ drag: 4.6, size: (3.1 - i * 0.1) * large, grow: (15 + Math.random() * 7) * large },
        // The middle clears first, to show what is behind.
        ...{ age: -0.006 * i, life: 0.4 + 0.7 * Math.sqrt(i / clouds) + Math.random() * 0.4 },
        ...{ cover: 0.95, heat: 1.45 - i * 0.035, cooling: 3.5 + Math.random() * 2.2 },
      });
    }
    for (let i = 0; i < 16; i++) {
      this.puff(at, {
        ...{ kind: STREAK, vx: any(62), vy: any(46) + 14, vz: drift + any(50), drag: 1.1, weight: GRAVITY },
        ...{ size: 0.17 + Math.random() * 0.13, life: 0.4 + Math.random() * 0.6, colour: EMBER },
      });
    }
    for (let i = 0; i < 5; i++) {
      this.puff(at, {
        ...{ kind: SHARD, vx: any(30), vy: any(14) + 13, vz: drift + any(16), drag: 0.35, weight: GRAVITY },
        ...{ size: (0.4 + Math.random() * 0.4) * large, age: -0.05, life: 0.9 + Math.random() * 0.5 },
        ...{ colour: METAL, cover: 1, spin: 9 + Math.random() * 12 },
      });
    }
    if (at.y < NEAR_WATER) this.waterRing(at, large * (1.25 - at.y / 40));
  }

  /** What an explosion does to the lake or the lava under it. */
  private waterRing({ x, y, z }: Vector3, large: number) {
    const under = { x, y: 0.35, z };
    const age = -y / 260;
    if (this.overLava) {
      for (let i = 0; i < 18; i++) {
        const angle = Math.random() * 6.3;
        const out = (8 + Math.random() * 16) * large;
        this.puff(under, {
          ...{ kind: STREAK, vx: Math.cos(angle) * out, vy: 14 + Math.random() * 16, vz: Math.sin(angle) * out },
          ...{ drag: 0.8, weight: GRAVITY, size: 0.3, age, life: 0.7 + Math.random() * 0.5, colour: EMBER },
        });
      }
      return;
    }
    this.puff(under, {
      ...{ kind: FOAM, size: 5 * large, grow: 46 * large, drag: 2.2, age, life: 1.15 },
      ...{ colour: FOAM_COLOUR, cover: 0.95 },
    });
    for (let i = 0; i < 14; i++) {
      const angle = ((i + Math.random() * 0.6) / 14) * Math.PI * 2;
      const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
      const out = (17 + Math.random() * 5) * large;
      this.puff({ x: x + cos * 5 * large, y: 0.8, z: z + sin * 5 * large }, {
        ...{ vx: cos * out, vy: 13 + Math.random() * 9, vz: sin * out, drag: 1.4, weight: GRAVITY },
        ...{ size: 1.3 * large, grow: 5, age: age - Math.random() * 0.03, life: 0.7 + Math.random() * 0.35 },
        ...{ colour: SPRAY, cover: 0.6 },
      });
    }
  }

  /** What flies off where something is hit. `drift` is how fast that is moving. */
  spark(at: Vector3, drift = 40) {
    this.puff(at, { kind: GLOW, size: 1.5, grow: 7, life: 0.08, colour: FLASH, vz: drift });
    this.puff(at, { size: 0.8, grow: 8, drag: 4, life: 0.38, cover: 0.4, heat: 0.9, cooling: 12, vz: drift });
    // On past what was hit, and out to the sides.
    for (let i = 0; i < 9; i++) {
      const angle = Math.random() * 6.3;
      const out = 9 + Math.random() * 26;
      this.puff(at, {
        ...{ kind: STREAK, vx: Math.cos(angle) * out, vy: Math.sin(angle) * out + 5, vz: drift - 20 - Math.random() * 70 },
        ...{ drag: 2.5, weight: GRAVITY, size: 0.15, life: 0.16 + Math.random() * 0.26, colour: EMBER },
      });
    }
  }

  /** Smoke that a damaged jet leaves behind. */
  trail(at: Vector3) {
    const heat = Math.random() < 0.35 ? 0.9 : 0.3;
    const moves = { vx: Math.random() * 2 - 1, vy: Math.random() * 2, vz: -48 };
    this.puff(at, { ...moves, size: 0.5, grow: 4.5, life: 0.8, colour: TRAIL_SMOKE, cover: 0.55, heat, cooling: 9 });
  }

  /** Water thrown up by a low pass over the lake. */
  splash(at: Vector3, side: number) {
    const moves = { vx: side * (3 + Math.random() * 6), vy: 6 + Math.random() * 6, vz: -14 };
    this.puff(at, {
      ...{ ...moves, size: 0.6, grow: 5.5, weight: 14, life: 0.5 + Math.random() * 0.25 },
      ...{ colour: SPRAY, cover: 0.42 },
    });
  }

  /** Starts a new picture. Call `glow` and `streak` after it, and then `end`. */
  begin() {
    this.count = 0;
    // The furthest first, because the camera always looks up the valley.
    this.puffs.sort((a, b) => a.z - b.z);
    for (const puff of this.puffs) if (puff.age >= 0) this.drawPuff(puff);
  }

  private drawPuff(puff: Puff) {
    const { kind, x, y, z, vx, vy, vz, age, size, colour, seed } = puff;
    const gone = age / puff.life;
    const left = 1 - gone;
    if (kind === STREAK) {
      const reach = 0.02 * Math.min(1, age * 30);
      this.write(kind, x, y, z, size, vx * reach, vy * reach, vz * reach, colour, Math.sqrt(left), 0, Math.max(0, 0.45 - gone));
    } else if (kind === GLOW) {
      this.write(kind, x, y, z, size, 0, 0, 0, colour, left, 0, 0.8);
    } else if (kind === SHOCK) {
      this.write(kind, x, y, z, size, 0, 0, 0, colour, left * left, 0, seed, gone);
    } else if (kind === SHARD) {
      const turn = age * puff.spin + seed * 6;
      const light = 0.5 + 2 * Math.max(0, Math.sin(turn * 1.3));
      this.write(kind, x, y, z, size, 0, 0, 0, colour, light, Math.min(1, left * 5), turn, Math.cos(turn * 1.3));
    } else {
      // Thick for only a moment, so that nothing behind an explosion stays hidden.
      const thin = puff.heat > 1 ? 1 - 0.74 * smooth(0.08, 0.23, age) : 1;
      const cover = puff.cover * Math.min(1, age * 30) * Math.min(1, left * 1.8) * thin;
      const heat = puff.heat * Math.exp(-age * puff.cooling);
      this.write(kind, x, y, z, size, 0, 0, 0, colour, 1, cover, seed, seed * 40 + age * 0.35, gone, heat);
    }
  }

  private write(
    kind: number,
    x: number,
    y: number,
    z: number,
    size: number,
    lineX: number,
    lineY: number,
    lineZ: number,
    colour: Rgb,
    strength: number,
    cover: number,
    a = 0,
    b = 0,
    c = 0,
    d = 0,
  ) {
    if (this.count >= MOST) return;
    const at = this.count++;
    this.spot.setXYZW(at, x, y, z, size);
    this.line.setXYZW(at, lineX, lineY, lineZ, kind);
    this.tint.setXYZW(at, colour[0] * strength, colour[1] * strength, colour[2] * strength, cover);
    this.look.setXYZW(at, a, b, c, d);
  }

  private strip(
    kind: number,
    from: Vector3,
    to: Vector3,
    size: number,
    colour: Rgb,
    strength: number,
    cover: number,
    a = 0,
    b = 0,
    c = 0,
    d = 0,
  ) {
    const [x, y, z] = [(to.x - from.x) / 2, (to.y - from.y) / 2, (to.z - from.z) / 2];
    this.write(kind, from.x + x, from.y + y, from.z + z, size, x, y, z, colour, strength, cover, a, b, c, d);
  }

  /** A round light. `core` is how white its middle is, and `cover` how much it hides. */
  glow({ x, y, z }: Vector3, size: number, colour: Rgb, strength = 1, core = 0, cover = 0) {
    this.write(GLOW, x, y, z, size, 0, 0, 0, colour, strength, cover, core);
  }

  /** A thin circle that faces the camera. */
  ring({ x, y, z }: Vector3, size: number, colour: Rgb, strength = 1, cover = 0) {
    this.write(SHOCK, x, y, z, size, 0, 0, 0, colour, strength, cover, -1, 0);
  }

  /** A line between two places: of light, or an even one if it has some cover. */
  streak(from: Vector3, to: Vector3, size: number, colour: Rgb, strength = 1, cover = 0) {
    if (cover) this.strip(RIBBON, from, to, size, colour, strength, cover, 1, 1, 1, 0);
    else this.strip(STREAK, from, to, size, colour, strength, 0, 0.3);
  }

  /** A shot: white-hot along its middle, with its own colour around that. */
  bolt(from: Vector3, to: Vector3, size: number, colour: Rgb, strength = 1, cover = 0) {
    this.strip(STREAK, from, to, size, colour, strength, cover, 1);
  }

  /**
   * One piece of a trail of vapour. The strengths are those of its two ends, and
   * `narrow` is how wide it is where it begins, next to where it ends.
   */
  vapour(from: Vector3, to: Vector3, size: number, colour: Rgb, first: number, last: number, narrow = 1) {
    this.strip(RIBBON, from, to, size, colour, 1, 1, first, last, narrow, 0.7);
  }

  /** Foam in a strip on the water, which widens and fades towards `to`. */
  wake(from: Vector3, to: Vector3, size: number, strength: number) {
    this.strip(WAKE, from, to, size, FOAM_COLOUR, 1, strength, 1, 0.55, 0.15, 1);
  }

  /** What burns behind an engine, from its nozzle to where it ends. */
  flame(from: Vector3, to: Vector3, size: number, strength: number) {
    this.strip(FLAME, from, to, size, FLAME_ORANGE, strength, 0);
  }

  end() {
    this.geometry.instanceCount = this.count;
    for (const values of [this.spot, this.line, this.tint, this.look]) {
      // Only what is used is sent to the graphics card.
      values.clearUpdateRanges();
      values.addUpdateRange(0, this.count * 4);
      values.needsUpdate = true;
    }
  }
}

/** The one material for all of it. Without `fine` it leaves out the noise, for `plain.ts`. */
function effectsMaterial(air: Air, fine: boolean) {
  const material = new MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    fog: false,
    side: DoubleSide,
    blending: CustomBlending,
    blendEquation: AddEquation,
    blendSrc: OneFactor,
    blendDst: OneMinusSrcAlphaFactor,
  });
  // The place and the width. Half of the length as a direction, then the kind.
  const spot = attribute<'vec4'>('spot', 'vec4');
  const line = attribute<'vec4'>('line', 'vec4');
  // The colour and its cover, then four numbers that mean something else for each kind.
  const tint = varying(attribute<'vec4'>('tint', 'vec4'));
  const given = attribute<'vec4'>('look', 'vec4');
  const look = varying(given);
  const kindOf = (value: Node<'float'>) => (kind: number) => value.sub(kind).abs().lessThan(0.5);

  /** How far the sun is to the right of something that faces the camera, and how far above it. */
  const sunFacing = Fn(() => {
    const toEye = normalize(cameraPosition.sub(spot.xyz)).toVar();
    const right = normalize(cross(vec3(0, 1, 0), toEye)).toVar();
    return vec2(dot(air.sun, right), dot(air.sun, cross(toEye, right)));
  });

  const place = Fn(() => {
    const is = kindOf(line.w);
    const { x, y } = positionGeometry;
    const toEye = normalize(cameraPosition.sub(spot.xyz)).toVar();
    const right = normalize(cross(vec3(0, 1, 0), toEye)).toVar();
    const side = right.mul(x).toVar();
    const up = cross(toEye, right).mul(y).toVar();
    If(is(STREAK).or(is(RIBBON)).or(is(FLAME)), () => {
      const across = normalize(cross(line.xyz.add(vec3(0, 1e-5, 0)), toEye)).toVar();
      side.assign(across.mul(x).mul(select(is(RIBBON), mix(given.z, 1, y.mul(0.5).add(0.5)), 1)));
      // Its own width is added to its ends, so that it still shows when seen from behind.
      const ends = select(is(STREAK), spot.w, 0);
      up.assign(line.xyz.add(cross(toEye, across).mul(ends)).mul(y).div(spot.w));
    })
      .ElseIf(is(WAKE), () => {
        const across = normalize(cross(line.xyz, vec3(0, 1, 0)));
        side.assign(across.mul(x).mul(mix(given.z, 1, y.mul(0.5).add(0.5))));
        up.assign(line.xyz.mul(y).div(spot.w));
      })
      .ElseIf(is(FOAM), () => {
        side.assign(vec3(x, 0, 0));
        up.assign(vec3(0, 0, y));
      })
      .ElseIf(is(SHARD), () => {
        // It turns over as well as round.
        const flat = vec2(x.mul(given.y), y).toVar();
        const [c, s] = [cos(given.x), sin(given.x)];
        side.assign(right.mul(flat.x.mul(c).sub(flat.y.mul(s))));
        up.assign(cross(toEye, right).mul(flat.x.mul(s).add(flat.y.mul(c))));
      })
      .ElseIf(is(SHOCK).and(given.x.greaterThan(-0.5)), () => {
        const axis = normalize(toEye.add(vec3(given.x.sub(0.5).mul(1.6), 0.75, 0))).toVar();
        const level = normalize(cross(vec3(0, 1, 0), axis)).toVar();
        side.assign(level.mul(x));
        up.assign(cross(axis, level).mul(y));
      });
    return spot.xyz.add(side.add(up).mul(spot.w));
  })().toVar();
  material.positionNode = place;

  // Things melt away near the camera instead of being cut off by it.
  const loose = kindOf(line.w)(SHARD);
  const round = select(kindOf(line.w)(CLOUD), spot.w.mul(1.5), select(loose, 24, select(kindOf(line.w)(STREAK), 14, 0)));
  const near = smoothstep(select(loose, 8, 1.5), round.add(5), length(cameraPosition.sub(place)));
  const clear = varying(air.clearness(spot.xyz));
  const mist = varying(air.mist(normalize(spot.xyz.sub(cameraPosition))));
  const fade = varying(near);
  const height = varying(place.y);
  const sunSide = varying(sunFacing());

  // Each cloud has its own part of the noise, turned its own way. What lies on the
  // water or hangs in the air takes the part that is there, so that pieces join up.
  const turned = Fn(([v]: [Node<'vec2'>]) => {
    const [c, s] = [cos(given.y), sin(given.y)];
    return vec2(v.x.mul(c).sub(v.y.mul(s)), v.x.mul(s).add(v.y.mul(c)));
  });
  const inWorld = place.xz.add(vec2(0, place.y)).div(32);
  // Along the wind that a low jet drags with it.
  const onLake = place.xz.div(vec2(5, 64));
  const inCloud = turned(positionGeometry.xy).mul(0.17).add(vec2(given.x.mul(7.3), given.x.mul(3.1)));
  const inFlame = vec2(positionGeometry.x.mul(0.05).add(spot.x), positionGeometry.y.mul(0.09).sub(air.clock.mul(1.7)));
  const cloudy = kindOf(line.w)(CLOUD);
  const where = varying(select(cloudy, inCloud, select(kindOf(line.w)(FLAME), inFlame, select(kindOf(line.w)(WAKE), onLake, inWorld))));
  const sunStep = varying(select(cloudy, turned(sunFacing()).mul(0.03), vec2(0, 0)));

  material.colorNode = Fn(() => {
    const is = kindOf(varying(line.w));
    const { x, y } = positionGeometry;
    const out = x.mul(x).add(y.mul(y)).toVar();
    const light = vec3(0).toVar();
    const cover = float(0).toVar();
    // Both are taken for every kind, because a graphics card cannot take them for only some.
    const thickness = (at: Node<'vec2'>) => {
      const found = air.patterns.sample(at);
      return found.r.mul(0.68).add(found.g.mul(0.32));
    };
    const thick = (fine ? thickness(where) : float(0.5)).toVar();
    const thickSunward = (fine ? thickness(where.add(sunStep)) : float(0.5)).toVar();
    const { sunlight, skylight } = air.look;

    If(is(CLOUD), () => {
      const body = out.oneMinus().toVar();
      const gone = look.z;
      const lump = thick.sub(0.5).mul(3.4);
      const depth = body.mul(0.95).add(lump).sub(mix(0.12, 0.85, gone)).toVar();
      const shape = smoothstep(0, mix(0.22, 0.6, gone), depth).mul(smoothstep(0, 0.3, body)).toVar();
      const lit = thick.sub(thickSunward).mul(6).add(dot(vec2(x, y), sunSide).mul(0.42)).add(0.36);
      const smoke = tint.xyz.mul(sunlight.mul(lit.clamp(0.04, 1.1)).add(skylight));
      cover.assign(shape.mul(tint.w));
      // The hottest where it is thickest, so that it cools from its edges inwards.
      const heat = look.w.mul(depth.mul(0.62).add(lump.mul(0.8)).add(0.4)).toVar();
      const fire = rgb(FIRE[0]).mul(smoothstep(0.1, 0.3, heat)).toVar();
      fire.assign(mix(fire, rgb(FIRE[1]), smoothstep(0.24, 0.62, heat)));
      fire.assign(mix(fire, rgb(FIRE[2]), smoothstep(0.75, 1.3, heat)));
      const burning = smoothstep(0.12, 0.4, heat);
      light.assign(mix(smoke, fire, burning).mul(cover));
      // Where the cloud meets the lake it thins out, instead of being cut.
      const above = smoothstep(-0.1, 1.8, height);
      light.mulAssign(above);
      cover.mulAssign(above);
    })
      .ElseIf(is(RIBBON), () => {
        const strength = mix(look.x, look.y, y.mul(0.5).add(0.5));
        const wisps = mix(1, smoothstep(0.34, 0.66, thick), look.w);
        const edge = max(exp(x.mul(x).mul(-3.2)).sub(0.04), 0);
        cover.assign(edge.mul(strength).mul(wisps).mul(tint.w));
        light.assign(tint.xyz.mul(edge).mul(strength).mul(wisps));
      })
      .ElseIf(is(SHOCK), () => {
        const from = out.sqrt().sub(0.88).toVar();
        // Sharp outside, and trailing off towards the middle.
        const band = smoothstep(0.05, 0, from).mul(exp(from.min(0).mul(mix(30, 18, look.y)))).toVar();
        light.assign(tint.xyz.mul(band));
        cover.assign(tint.w.mul(band));
      })
      .ElseIf(is(FOAM), () => {
        const from = out.sqrt().sub(0.78);
        const width = mix(0.4, 0.17, look.z);
        const band = smoothstep(width, 0, from.abs()).add(smoothstep(0.8, 0, out).mul(0.35));
        const foam = smoothstep(0, 0.3, band.mul(0.62).add(thick.sub(0.5).mul(2.2)).sub(look.z.mul(0.5).add(0.06)));
        cover.assign(foam.mul(band.min(1)).mul(tint.w));
        light.assign(tint.xyz.mul(sunlight.mul(0.4).add(skylight)).mul(cover));
      })
      .ElseIf(is(WAKE), () => {
        const along = y.mul(0.5).add(0.5);
        const band = smoothstep(1, 0, x.abs()).mul(smoothstep(0, 0.45, along)).mul(smoothstep(1, 0.8, along));
        const foam = smoothstep(0.42, 0.72, thick.add(band.mul(0.12)));
        cover.assign(foam.mul(band).mul(tint.w));
        light.assign(tint.xyz.mul(sunlight.mul(0.4).add(skylight)).mul(cover));
      })
      .ElseIf(is(SHARD), () => {
        const inside = max(x.abs().add(y.mul(0.35)), y.abs().add(x.mul(0.45)));
        cover.assign(smoothstep(0.72, 0.6, inside).mul(tint.w));
        // One torn end of it still glows.
        const hot = smoothstep(0.3, 0.75, y.add(thick.sub(0.5).mul(1.5))).mul(0.55);
        light.assign(mix(tint.xyz.mul(skylight.add(sunlight.mul(0.5))), rgb(FIRE[1]), hot).mul(cover));
      })
      .ElseIf(is(FLAME), () => {
        const along = y.mul(0.5).add(0.5).toVar();
        const shake = thick.sub(0.5).mul(1.3);
        const reach = max(along.add(shake.mul(along)).oneMinus(), 0).toVar();
        const wide = x.div(mix(0.78, 0.4, along)).toVar();
        const around = exp(wide.mul(wide).mul(-3)).mul(smoothstep(1, 0.8, x.abs()));
        const core = exp(wide.mul(wide).mul(-14)).mul(pow(reach, 1.6));
        // Shock diamonds: bright knots along the middle, each weaker than the last.
        const knot = fract(along.mul(5.5).add(0.15)).sub(0.5).mul(2.6);
        const diamond = exp(knot.mul(knot).add(wide.mul(wide).mul(5)).add(knot.mul(wide).abs().mul(3)).mul(-2.2));
        const colour = mix(rgb(FLAME_BLUE), tint.xyz, smoothstep(0.05, 0.5, along.add(shake.mul(0.3))));
        light.assign(colour.mul(around).mul(pow(reach, 1.1)).mul(0.8));
        const middle = core.mul(reach).mul(0.4).add(diamond.mul(pow(reach, 1.2)).mul(1.2));
        light.addAssign(rgb(FLAME_CORE).mul(middle).mul(tint.x.div(FLAME_ORANGE[0])));
        light.mulAssign(smoothstep(0, 0.04, along));
      })
      .Else(() => {
        // A round light or a line of it: its own colour outside, and white-hot inside.
        const soft = max(exp(out.mul(-3.6)).sub(0.03), 0).toVar();
        const core = exp(out.mul(-16)).mul(look.x);
        const brightest = max(tint.x, max(tint.y, tint.z));
        light.assign(mix(tint.xyz.mul(soft), vec3(1, 0.96, 0.86).mul(brightest), core));
        cover.assign(max(soft, core).mul(tint.w));
      });
    const seen = light.mul(clear).add(mist.mul(clear.oneMinus()).mul(cover));
    return vec4(seen, cover).mul(fade);
  })();
  return material;
}
