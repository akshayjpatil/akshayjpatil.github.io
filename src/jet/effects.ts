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
  type Vector3,
} from 'three/webgpu';
import {
  attribute,
  cameraPosition,
  cross,
  exp,
  Fn,
  length,
  max,
  mix,
  normalize,
  positionGeometry,
  smoothstep,
  step,
  varying,
  vec3,
  vec4,
} from 'three/tsl';

const MOST = 260;
const MOST_PUFFS = 130;

type Rgb = readonly [number, number, number];

interface Puff {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  life: number;
  size: number;
  grow: number;
  colour: Rgb;
  /** 0 adds light, and more than that covers what is behind it. */
  cover: number;
}

const FLASH: Rgb = [14, 9, 4];
const FIRE: Rgb = [7, 2.6, 0.6];
const EMBER: Rgb = [9, 5, 1.6];
const SMOKE: Rgb = [0.2, 0.19, 0.19];
const SPRAY: Rgb = [0.75, 0.82, 0.86];

export class Effects {
  readonly mesh: Mesh;
  private readonly geometry = new InstancedBufferGeometry();
  private readonly spot = new InstancedBufferAttribute(new Float32Array(MOST * 4), 4);
  private readonly line = new InstancedBufferAttribute(new Float32Array(MOST * 4), 4);
  private readonly tint = new InstancedBufferAttribute(new Float32Array(MOST * 4), 4);
  private puffs: Puff[] = [];
  private count = 0;

  constructor() {
    const corners = new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]);
    this.geometry.setAttribute('position', new BufferAttribute(corners, 3));
    this.geometry.setIndex([0, 1, 2, 0, 2, 3]);
    for (const [name, values] of [
      ['spot', this.spot],
      ['line', this.line],
      ['tint', this.tint],
    ] as const) {
      this.geometry.setAttribute(name, values.setUsage(DynamicDrawUsage));
    }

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
    // The place and the width, then half of the length as a direction, then the light and its cover.
    const spot = attribute<'vec4'>('spot', 'vec4');
    const line = attribute<'vec4'>('line', 'vec4');
    material.positionNode = Fn(() => {
      const toEye = normalize(cameraPosition.sub(spot.xyz)).toVar();
      const round = step(length(line.xyz), 0.001).toVar();
      const right = normalize(cross(vec3(0, 1, 0), toEye)).toVar();
      const across = normalize(cross(line.xyz.add(vec3(0, 1e-5, 0)), toEye));
      const side = mix(across, right, round).mul(spot.w);
      const up = mix(line.xyz, cross(toEye, right).mul(spot.w), round);
      return spot.xyz.add(side.mul(positionGeometry.x)).add(up.mul(positionGeometry.y));
    })();
    const tint = varying(attribute<'vec4'>('tint', 'vec4'));
    const even = varying(line.w);
    material.colorNode = Fn(() => {
      const { x, y } = positionGeometry;
      const spread = mix(x.mul(x).add(y.mul(y)), x.mul(x), even).toVar();
      const soft = max(exp(spread.mul(-3.2)).sub(0.04), 0).mul(smoothstep(0.75, 1, spread).oneMinus());
      return vec4(tint.xyz.mul(soft), tint.w.mul(soft));
    })();

    this.mesh = new Mesh(this.geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 30;
  }

  get busy() {
    return this.puffs.length > 0;
  }

  clear() {
    this.puffs = [];
  }

  /** Moves everything on. The world moves by `shift` when the valley comes round again. */
  advance(dt: number, shift: number) {
    const slow = Math.exp(-dt * 1.8);
    for (const puff of this.puffs) {
      puff.age += dt;
      puff.x += puff.vx * dt;
      puff.y += puff.vy * dt;
      puff.z += puff.vz * dt + shift;
      puff.vx *= slow;
      puff.vy *= slow;
      puff.vz *= slow;
      puff.size += puff.grow * dt;
    }
    this.puffs = this.puffs.filter(({ age, life }) => age < life);
  }

  private puff({ x, y, z }: Vector3, puff: Partial<Puff>) {
    if (this.puffs.length >= MOST_PUFFS) this.puffs.shift();
    const plain = { vx: 0, vy: 0, vz: 0, age: 0, life: 1, size: 1, grow: 0, colour: FIRE, cover: 0 };
    this.puffs.push({ x, y, z, ...plain, ...puff });
  }

  /** A fireball that turns to smoke, with sparks. `drift` is how fast it still flies. */
  explode(at: Vector3, drift: number, large = 1) {
    const any = (reach: number) => (Math.random() * 2 - 1) * reach * large;
    this.puff(at, { size: 9 * large, grow: 30, life: 0.16, colour: FLASH });
    for (let i = 0; i < 8; i++) {
      const life = 0.9 + Math.random() * 0.8;
      const moves = { vx: any(12), vy: any(9) + 4, vz: drift + any(12) };
      this.puff(at, { ...moves, size: 2.2 * large, grow: 5, life, colour: SMOKE, cover: 0.62 });
    }
    for (let i = 0; i < 7; i++) {
      const life = 0.4 + Math.random() * 0.35;
      this.puff(at, { vx: any(17), vy: any(15), vz: drift + any(17), size: 2.4 * large, grow: 6, life });
    }
    for (let i = 0; i < 9; i++) {
      const life = 0.5 + Math.random() * 0.4;
      this.puff(at, { vx: any(60), vy: any(50), vz: drift + any(60), size: 0.4, life, colour: EMBER });
    }
  }

  spark(at: Vector3) {
    this.puff(at, { size: 2.6, grow: 8, life: 0.12, colour: EMBER });
  }

  /** Smoke that a damaged jet leaves behind. */
  trail(at: Vector3) {
    this.puff(at, { size: 0.7, grow: 4, colour: SMOKE, cover: 0.4 });
  }

  /** Water thrown up by a low pass over the lake. */
  splash(at: Vector3, side: number) {
    const moves = { vx: side * (3 + Math.random() * 4), vy: 4 + Math.random() * 5 };
    this.puff(at, { ...moves, size: 0.8, grow: 5, life: 0.7, colour: SPRAY, cover: 0.3 });
  }

  /** Starts a new picture. Call `glow` and `streak` after it, and then `end`. */
  begin() {
    this.count = 0;
    for (const { x, y, z, age, life, size, colour, cover } of this.puffs) {
      const left = 1 - age / life;
      const strength = cover ? Math.min(1, left * 1.6) * Math.min(1, age * 14) * cover : left;
      this.write([x, y, z, size], [0, 0, 0, 0], colour, strength, cover ? strength : 0);
    }
  }

  private write(spot: number[], line: number[], colour: Rgb, strength: number, cover: number) {
    if (this.count >= MOST) return;
    const at = this.count++ * 4;
    this.spot.set(spot, at);
    this.line.set(line, at);
    this.tint.set([...colour.map((c) => c * strength), cover], at);
  }

  glow({ x, y, z }: Vector3, size: number, colour: Rgb, strength = 1) {
    this.write([x, y, z, size], [0, 0, 0, 0], colour, strength, 0);
  }

  /** A line of light between two places, or of vapour if it has some cover. */
  streak(from: Vector3, to: Vector3, size: number, colour: Rgb, strength = 1, cover = 0) {
    this.write(
      [(from.x + to.x) / 2, (from.y + to.y) / 2, (from.z + to.z) / 2, size],
      // Pieces of vapour join up, so they do not fade towards their ends.
      [(to.x - from.x) / 2, (to.y - from.y) / 2, (to.z - from.z) / 2, cover ? 1 : 0],
      colour,
      strength,
      cover,
    );
  }

  end() {
    this.geometry.instanceCount = this.count;
    for (const values of [this.spot, this.line, this.tint]) values.needsUpdate = true;
  }
}
