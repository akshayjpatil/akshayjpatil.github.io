/** What happens for a moment, and the small life in the air: shots, dust, sparks, butterflies and birds. */
import { Group, Quaternion, Vector3 } from 'three/webgpu';
import { clamp, randomFrom, smooth } from '../jet/noise';
import type { Danger, Foe, FoeKind, Game, GameEvent } from '../lib/isle';
import type { Air } from './air';
import { Puppets } from './cast-puppet';
import { facing, toward } from './cast-rig';
import { egg, join, limb, placed, shapesOf, type Piece } from './cast-sculpt';
import { CARD, createCards, type Rgb } from './effects-cards';
import { boulderPiece } from './foes-bodies';
import { createPaint } from './paint';

const { abs, atan2, cos, exp, hypot, max, min, PI, sin, sqrt } = Math;
const FULL = PI * 2;
const MOST_BITS = 430;
const GRAVITY = 11;
/** Seconds that pollen hangs in the air. Nothing that a fight throws about lasts as long. */
const AMBIENT = 4;

/** Light: as bright as it looks. */
const FLASH: Rgb = [3.6, 1.05, 0.12];
const TRACER: Rgb = [3.4, 1.7, 0.35];
const ORB: Rgb = [3.4, 0.8, 0.12];
const GOLD: Rgb = [2.3, 1.15, 0.14];
const HEAL: Rgb = [0.8, 1.7, 0.25];
const WARN: Rgb = [2.0, 0.24, 0.08];
/** Things: the sun and the sky light these. */
const DUST: Rgb = [0.3, 0.235, 0.145];
const SPRAY: Rgb = [0.36, 0.45, 0.48];
const STONE: Rgb = [0.27, 0.235, 0.175];
const MOSS: Rgb = [0.2, 0.3, 0.06];
const BRASS: Rgb = [0.75, 0.48, 0.12];
const LEAF: Rgb = [0.24, 0.42, 0.07];
const PETAL: Rgb = [0.66, 0.09, 0.27];
const PAPER: Rgb = [0.75, 0.22, 0.05];
const WHITE: Rgb = [0.42, 0.39, 0.32];
const BUTTERFLIES: readonly Rgb[] = [
  [0.62, 0.62, 0.58],
  [0.7, 0.13, 0.03],
  [0.07, 0.2, 0.62],
];
const BIRD: Rgb = [0.08, 0.09, 0.1];

/** What flies off each kind of creature. */
const CHIPS: Record<FoeKind, readonly [kind: number, colours: readonly Rgb[]]> = {
  bramble: [CARD.petal, [PETAL, LEAF, LEAF]],
  lantern: [CARD.petal, [PAPER, [0.85, 0.6, 0.25], [0.05, 0.3, 0.28]]],
  cairn: [CARD.chip, [STONE, STONE, MOSS]],
  warden: [CARD.chip, [STONE, STONE, MOSS]],
};
const HEART: Record<FoeKind, number> = { bramble: 0.55, lantern: 0, cairn: 1.6, warden: 4 };

interface Bit {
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
  cover: number;
  /** How soon the air stops it, and how much of its weight it feels. */
  drag: number;
  weight: number;
  turn: number;
  spin: number;
  /** Metres that a line of light is long for each metre a second. */
  long: number;
}

const PLAIN: Omit<Bit, 'x' | 'y' | 'z' | 'turn'> = {
  kind: CARD.puff,
  vx: 0,
  vy: 0,
  vz: 0,
  age: 0,
  life: 1,
  size: 0.3,
  grow: 0,
  colour: DUST,
  cover: 0.9,
  drag: 2,
  weight: 0,
  spin: 0,
  long: 0.05,
};

/** A rolled bandage that lies in a leaf, about half a metre long. */
function dressing(): Piece[] {
  const roll = (z: number, colour: number, radius: number): Piece => ({
    solid: limb([-0.13, 0.16, z], [0.13, 0.16, z], radius),
    colour,
    skin: 0,
    step: 0.022,
    company: 1,
  });
  const leaf = (side: number, long: number, colour: number): Piece => ({
    solid: placed(
      join(0.03, egg([0, 0, 0], [long, 0.032, 0.19]), limb([-long, 0, 0], [long * 1.25, 0.05, 0], 0.02, 0.012)),
      [0, 0.05, side * 0.13],
      [side * 0.55, side * 0.25, 0.06],
    ),
    colour,
    skin: 0,
    step: 0.024,
    company: 1,
  });
  return [
    roll(0, 0xe9dcbc, 0.105),
    { ...roll(0, 0xc9b78c, 0.05), solid: limb([-0.248, 0.16, 0], [0.248, 0.16, 0], 0.045) },
    { solid: egg([0, 0.16, 0], [0.03, 0.115, 0.115]), colour: 0xcf3a26, skin: 0, step: 0.018, company: 1 },
    leaf(-1, 0.3, 0x6fa332),
    leaf(1, 0.28, 0x86b84a),
  ];
}

/** Metres up for each metre along x and z. */
const slope = (ground: (x: number, z: number) => number, x: number, z: number, by: number): Rgb => [
  (ground(x + by, z) - ground(x - by, z)) / by / 2,
  0,
  (ground(x, z + by) - ground(x, z - by)) / by / 2,
];
const spare = new Vector3();
const turn = new Quaternion();

/** `heightAt` tells dust and rings where the ground is. */
export function createEffects(air: Air, heightAt: (x: number, z: number) => number) {
  const paint = createPaint(air);
  const cards = createCards(air);
  const solid = (pieces: Piece[], most: number) =>
    new Puppets(shapesOf(pieces, 1), [[0, 0, 0]], most, paint, ({ tint, mood }) => ({
      colour: tint,
      glow: tint.mul(mood.x),
      rim: 0.5,
    }));
  const boulders = solid([boulderPiece()], 8);
  const dressings = solid(dressing(), 12);
  const group = new Group();
  group.add(cards.mesh, boulders.group, dressings.group);

  const bits: Bit[] = [];
  let [clock, dustIn, quiet, moteIn, level, side] = [0, 0, 0, 0, 0, 1];
  /** When each danger last left something behind. */
  const trails = new Map<number, number>();
  const random = randomFrom(5);
  const butterflies = Array.from({ length: 4 }, (_, i) => ({
    at: new Vector3(),
    way: random() * FULL,
    seed: random() * 50,
    colour: BUTTERFLIES[i % 3],
    known: false,
  }));

  const any = (reach: number) => (Math.random() * 2 - 1) * reach;
  const oneOf = <T>(list: readonly T[]) => list[Math.floor(Math.random() * list.length)];
  function bit({ x, y, z }: { x: number; y: number; z: number }, more: Partial<Bit>) {
    if (bits.length < MOST_BITS) bits.push({ ...PLAIN, x, y, z, turn: Math.random() * FULL, ...more });
  }

  /** Bits that fly off in all directions, a little more upward. */
  function scatter(
    at: { x: number; y: number; z: number },
    many: number,
    speed: number,
    more: Partial<Bit>,
    reach = 0,
  ) {
    for (let i = 0; i < many; i++) {
      const [angle, up] = [i * 2.4 + Math.random(), Math.random() * 1.5 - 0.4];
      const go = speed * (0.45 + Math.random() * 0.75);
      const out = sqrt(max(1 - up * up * 0.5, 0.1));
      bit(
        { x: at.x + any(reach), y: at.y + any(reach), z: at.z + any(reach) },
        {
          vx: cos(angle) * go * out,
          vy: up * go + speed * 0.25,
          vz: sin(angle) * go * out,
          spin: any(12),
          ...more,
          ...(more.life && { life: more.life * (0.7 + Math.random() * 0.6) }),
          ...(more.size && { size: more.size * (0.65 + Math.random() * 0.7) }),
        },
      );
    }
  }

  /** Dust that rolls outward over the ground. */
  function roll(at: { x: number; y: number; z: number }, many: number, speed: number, size: number, colour = DUST) {
    const start = Math.random() * FULL;
    for (let i = 0; i < many; i++) {
      const angle = start + (i / many) * FULL + any(0.25);
      const go = speed * (0.7 + Math.random() * 0.6);
      bit(
        { x: at.x + cos(angle) * size * 0.6, y: at.y + size * 0.35, z: at.z + sin(angle) * size * 0.6 },
        {
          vx: cos(angle) * go,
          vy: 0.5 + Math.random() * 1.1,
          vz: sin(angle) * go,
          drag: 3.4,
          colour,
          size: size * (0.6 + Math.random() * 0.5),
          grow: size * 1.5,
          life: 0.65 + Math.random() * 0.5,
          cover: 0.88,
        },
      );
    }
  }

  /** Gold that shoots up and drifts down again. */
  function rejoice(at: { x: number; y: number; z: number }, large: number) {
    bit(
      { ...at, y: at.y + 1.2 },
      { kind: CARD.glow, colour: [2.6, 1.5, 0.35], cover: 0.4, size: 2.4 * large, grow: 4, life: 0.6 },
    );
    for (const wait of [0, 0.16, 0.34]) {
      bit(
        { ...at, y: at.y + 0.15 },
        { kind: CARD.ring, colour: GOLD, cover: 0.85, size: 0.6, grow: 12 * large, drag: 1.4, life: 1.1, age: -wait },
      );
    }
    for (let i = 0; i < 60 * large; i++) {
      const angle = i * 2.4;
      const out = 0.7 + Math.random() * 3.4 * large;
      bit(
        { ...at, y: at.y + 0.3 },
        {
          kind: i % 3 ? CARD.twinkle : CARD.streak,
          colour: GOLD,
          cover: 0.8,
          age: -Math.random() * 0.4,
          life: 1.1 + Math.random() * 1.3,
          vx: cos(angle) * out,
          vy: 4 + Math.random() * 7 * large,
          vz: sin(angle) * out,
          drag: 1.5,
          weight: 0.25,
          size: i % 3 ? 0.2 + Math.random() * 0.24 : 0.05,
          long: 0.07,
        },
      );
    }
  }

  function felled(foe: Foe) {
    const { kind, x, z } = foe;
    const at = { x, y: foe.y + HEART[kind], z };
    const [card, colours] = CHIPS[kind];
    const large = kind === 'warden' ? 2.6 : kind === 'cairn' ? 1.5 : 1;
    for (const colour of colours) {
      scatter(
        at,
        9 * large,
        4.2 * sqrt(large),
        {
          kind: card,
          colour,
          cover: 1,
          size: 0.12 * large,
          life: 1.2,
          weight: card === CARD.chip ? 1 : 0.22,
          drag: card === CARD.chip ? 0.5 : 2.2,
        },
        0.35 * large,
      );
    }
    roll(
      { x, y: kind === 'lantern' ? at.y - 0.3 : foe.y, z },
      6 * large,
      3 * sqrt(large),
      0.45 * large,
      kind === 'bramble' ? [0.2, 0.22, 0.1] : kind === 'lantern' ? [0.5, 0.26, 0.12] : DUST,
    );
    bit(at, {
      kind: CARD.glow,
      colour: kind === 'lantern' ? [4, 1.6, 0.4] : [1.9, 1.3, 0.45],
      cover: 0.5,
      size: 1.0 * large,
      grow: 3,
      life: 0.2,
    });
    // What was in it goes home to the sky.
    for (let i = 0; i < 12 * large; i++) {
      bit(
        { x: at.x + any(0.4 * large), y: at.y + any(0.4 * large), z: at.z + any(0.4 * large) },
        {
          kind: CARD.twinkle,
          colour: kind === 'bramble' ? [2.2, 0.35, 1.2] : kind === 'lantern' ? [2.6, 1.0, 0.15] : [2.0, 1.4, 0.4],
          cover: 0.8,
          vx: any(0.8),
          vy: 1 + Math.random() * 1.8,
          vz: any(0.8),
          drag: 0.5,
          size: 0.13 + Math.random() * 0.12,
          age: -0.15 - Math.random() * 0.5,
          life: 1.2 + Math.random() * 0.7,
        },
      );
    }
  }

  function shot(event: Extract<GameEvent, { type: 'shot' }>, muzzle: Vector3, foes: readonly Foe[]) {
    const { to } = event;
    const way = spare.set(to.x - muzzle.x, to.y - muzzle.y, to.z - muzzle.z);
    const far = way.length() || 1;
    way.divideScalar(far);
    const ahead = { x: muzzle.x + way.x * 0.12, y: muzzle.y + way.y * 0.12, z: muzzle.z + way.z * 0.12 };
    bit(ahead, { kind: CARD.star, colour: FLASH, cover: 0.95, size: 0.24 + Math.random() * 0.1, life: 0.045 });
    bit(ahead, { kind: CARD.glow, colour: [2.4, 1.05, 0.25], cover: 0.35, size: 0.6, life: 0.07 });
    bit(ahead, {
      size: 0.07,
      grow: 0.9,
      life: 0.4,
      vx: way.x * 1.6,
      vy: 0.5,
      vz: way.z * 1.6,
      colour: WHITE,
      cover: 0.3,
    });
    const speed = 130;
    bit(
      { x: muzzle.x + way.x * 1.2, y: muzzle.y + way.y * 1.2, z: muzzle.z + way.z * 1.2 },
      {
        kind: CARD.streak,
        colour: TRACER,
        cover: 0.6,
        size: 0.03,
        long: 0.011,
        drag: 0,
        life: max(far - 1.2, 0.5) / speed,
        vx: way.x * speed,
        vy: way.y * speed,
        vz: way.z * speed,
      },
    );
    // The case hops out to the right of the rifle.
    bit(
      { x: muzzle.x - way.x * 0.52, y: muzzle.y - way.y * 0.52 + 0.02, z: muzzle.z - way.z * 0.52 },
      {
        kind: CARD.chip,
        colour: BRASS,
        cover: 1,
        size: 0.026,
        life: 0.8,
        drag: 0.2,
        weight: 1,
        spin: 22,
        vx: -way.z * 2.2 + any(0.4),
        vy: 2.1 + Math.random(),
        vz: way.x * 2.2 + any(0.4),
      },
    );
    const wait = -far / speed;
    const foe = foes.find(({ id }) => id === event.hit);
    const [kind, colours] = foe ? CHIPS[foe.kind] : ([CARD.chip, [STONE, LEAF]] as const);
    // On the side that it came from.
    const out = foe ? { bramble: 0.3, lantern: 0.45, cairn: 0.55, warden: 1.4 }[foe.kind] : 0;
    const spot = { x: to.x - way.x * out, y: to.y - way.y * out, z: to.z - way.z * out };
    const [bx, bz] = [-way.x, -way.z];
    bit(spot, { kind: CARD.star, colour: [2.6, 1.0, 0.15], cover: 0.9, size: 0.2, life: 0.06, age: wait });
    bit(spot, {
      size: 0.12,
      grow: 0.8,
      life: 0.35,
      colour: foe?.kind === 'lantern' ? PAPER : DUST,
      cover: 0.6,
      age: wait,
      vx: bx,
      vz: bz,
      vy: 0.4,
    });
    for (let i = 0; i < 5; i++) {
      bit(spot, {
        kind,
        colour: oneOf(colours),
        cover: 1,
        size: 0.045 + Math.random() * 0.05,
        age: wait,
        life: 0.5 + Math.random() * 0.4,
        drag: 1,
        spin: any(16),
        weight: kind === CARD.chip ? 1 : 0.5,
        vx: bx * 2.4 + any(2),
        vy: 1.2 + Math.random() * 2.2,
        vz: bz * 2.4 + any(2),
      });
    }
  }

  function burst({ kind, x, y, z }: Extract<GameEvent, { type: 'burst' }>) {
    const at = { x, y, z };
    if (kind === 'orb') {
      bit(at, { kind: CARD.star, colour: ORB, cover: 0.95, size: 0.75, life: 0.1 });
      bit(at, { kind: CARD.glow, colour: ORB, cover: 0.5, size: 1.2, grow: 3, life: 0.22 });
      scatter(at, 14, 4, { kind: CARD.streak, colour: ORB, cover: 0, size: 0.035, life: 0.4, weight: 0.4, long: 0.06 });
      scatter(at, 5, 1.2, { colour: [0.45, 0.22, 0.12], size: 0.28, grow: 0.5, life: 0.5, cover: 0.7 });
      return;
    }
    const large = kind === 'wave' ? 1.7 : 1;
    roll(at, 12 * large, 7 * large, 0.5 * large);
    bit(
      { ...at, y: y + 0.12 },
      { kind: CARD.ring, colour: WHITE, cover: 0.7, size: 0.8, grow: 12 * large, drag: 2.6, life: 0.5 },
    );
    scatter(
      at,
      16 * large,
      6.5,
      { kind: CARD.chip, colour: STONE, cover: 1, size: 0.15, life: 0.9, weight: 1, drag: 0.4 },
      0.3,
    );
    scatter(at, 8, 5, { kind: CARD.petal, colour: LEAF, cover: 1, size: 0.09, life: 1, weight: 0.5, drag: 1.2 }, 0.4);
    scatter({ x, y: y + 0.5, z }, 5, 1.4, { colour: DUST, size: 0.6 * large, grow: 1, life: 0.6, cover: 0.8 }, 0.4);
  }

  function happen(event: GameEvent, game: Game, muzzle: Vector3) {
    const { soldier } = game;
    if (event.type === 'shot') shot(event, muzzle, game.foes);
    else if (event.type === 'felled') felled(event.foe);
    else if (event.type === 'burst') burst(event);
    else if (event.type === 'hurt') {
      const at = { x: soldier.x, y: soldier.y + 1.2, z: soldier.z };
      bit(at, { kind: CARD.star, colour: [2.6, 0.35, 0.1], cover: 0.9, size: 0.55, life: 0.09 });
      scatter(
        at,
        7,
        2.5,
        { kind: CARD.petal, colour: [0.7, 0.08, 0.05], cover: 1, size: 0.05, life: 0.6, weight: 0.6 },
        0.2,
      );
    } else if (event.type === 'pickup') {
      const at = { x: event.x, y: event.y + 0.6, z: event.z };
      bit(at, { kind: CARD.ring, colour: HEAL, cover: 0.8, size: 0.3, grow: 4, life: 0.5 });
      for (let i = 0; i < 18; i++) {
        const angle = i * 0.7;
        bit(
          { x: soldier.x + cos(angle) * 0.6, y: soldier.y + 0.2 + i * 0.03, z: soldier.z + sin(angle) * 0.6 },
          {
            kind: i % 4 ? CARD.twinkle : CARD.petal,
            colour: i % 4 ? HEAL : LEAF,
            cover: i % 4 ? 0.8 : 1,
            size: 0.13,
            life: 0.9,
            age: -i * 0.025,
            vy: 1.7,
            vx: -sin(angle) * 1.1,
            vz: cos(angle) * 1.1,
            drag: 0.7,
          },
        );
      }
    } else if (event.type === 'beacon') rejoice(soldier, 1);
    else if (event.type === 'won') rejoice(soldier, 1.9);
    else if (event.type === 'sight') {
      for (let i = 0; i < 16; i++)
        bit(
          { x: soldier.x + any(1.4), y: soldier.y + 0.4 + Math.random() * 1.6, z: soldier.z + any(1.4) },
          { kind: CARD.twinkle, colour: GOLD, cover: 0.8, size: 0.2, age: -Math.random() * 0.5, life: 1, vy: 0.6 },
        );
    } else if (event.type === 'warden') {
      const foe = game.foes.find(({ kind }) => kind === 'warden');
      if (foe) roll(foe, 22, 5, 1.6);
    }
  }

  function advance(dt: number, ground: (x: number, z: number) => number) {
    let kept = 0;
    for (const one of bits) {
      one.age += dt;
      if (one.age >= one.life) continue;
      bits[kept++] = one;
      if (one.age < 0) continue;
      const slow = exp(-dt * one.drag);
      one.x += one.vx * dt;
      one.y += one.vy * dt;
      one.z += one.vz * dt;
      one.vx *= slow;
      one.vy = one.vy * slow - one.weight * GRAVITY * dt;
      one.vz *= slow;
      one.size += one.grow * dt;
      one.grow *= slow;
      one.turn += one.spin * dt;
      // Chips hop once or twice and lie still.
      if (one.weight < 0.9 || one.vy > 0) continue;
      const floor = ground(one.x, one.z) + one.size * 0.5;
      if (one.y > floor) continue;
      Object.assign(one, {
        y: floor,
        vy: abs(one.vy) > 1 ? abs(one.vy) * 0.35 : 0,
        vx: one.vx * 0.5,
        vz: one.vz * 0.5,
        spin: one.spin * 0.4,
      });
    }
    bits.length = kept;
  }

  function drawBits(ground: (x: number, z: number) => number) {
    for (const one of bits) {
      if (one.age < 0) continue;
      const gone = one.age / one.life;
      const { kind, colour, vx, vy, vz, long } = one;
      const light =
        kind === CARD.twinkle
          ? smooth(1, 0.5, gone) * (0.65 + 0.35 * sin(one.turn + one.age * 17))
          : kind === CARD.glow || kind === CARD.streak
            ? 1 - gone * gone
            : 1;
      const size = kind === CARD.chip || kind === CARD.petal ? one.size * smooth(1, 0.75, gone) : one.size;
      cards.draw(
        kind,
        {
          x: one.x,
          y: one.y,
          z: one.z,
          size,
          colour,
          cover: one.cover,
          a: kind === CARD.puff ? one.turn / FULL : one.turn,
          b: kind === CARD.chip || kind === CARD.petal ? one.turn * 1.7 : gone,
          line: [vx * long, vy * long, vz * long],
          ...(kind === CARD.ring && { line: slope(ground, one.x, one.z, 1.5) }),
          ...((kind === CARD.puff || kind === CARD.glow) && { floor: ground(one.x, one.z) }),
        },
        light,
      );
    }
  }

  /** What creatures have sent out, and what it leaves behind. */
  function drawDangers(dangers: readonly Danger[], dt: number, ground: (x: number, z: number) => number) {
    let flying = 0;
    for (const danger of dangers) {
      const { id, kind, x, y, z, progress, radius } = danger;
      const since = (trails.get(id) ?? 0) - dt;
      const due = dt > 0 && since <= 0;
      trails.set(id, due ? (kind === 'orb' ? 0.028 : kind === 'boulder' ? 0.05 : 0.07) : since);
      if (kind === 'orb') {
        const beat = 1 + sin(clock * 19 + id) * 0.08;
        cards.draw(CARD.glow, { x, y, z, size: 1.05 * beat, colour: [1.7, 0.5, 0.1], cover: 0.45 });
        cards.draw(CARD.glow, { x, y, z, size: 0.46 * beat, colour: ORB, cover: 0.9 });
        cards.draw(CARD.star, { x, y, z, size: 0.33 * beat, colour: [3.4, 1.3, 0.2], cover: 0.9, a: clock * 5 + id });
        if (due) {
          bit(
            { x: x + any(0.12), y: y + any(0.12), z: z + any(0.12) },
            { kind: CARD.glow, colour: [2.6, 0.75, 0.2], cover: 0.2, size: 0.3, grow: -0.35, life: 0.45 },
          );
          if (Math.random() < 0.4)
            bit(
              { x, y, z },
              {
                kind: CARD.twinkle,
                colour: ORB,
                cover: 0,
                size: 0.13,
                life: 0.6,
                vx: any(0.7),
                vy: any(0.7),
                vz: any(0.7),
              },
            );
        }
      } else if (kind === 'boulder') {
        const size = 0.95 * smooth(0, 0.06, progress) + 0.35;
        boulders.bone(
          flying,
          0,
          spare.set(x, y, z),
          turn.setFromAxisAngle(spare.clone().set(cos(id), 0.3, sin(id)).normalize(), progress * 9 + id),
          size,
        );
        boulders.mood(flying++, 0);
        const beat = 0.75 + 0.25 * sin(progress * progress * 34);
        const [tx, tz] = [danger.to.x, danger.to.z];
        cards.draw(
          CARD.mark,
          {
            x: tx,
            y: danger.endY + 0.14,
            z: tz,
            size: radius,
            colour: WARN,
            cover: 0.85,
            a: progress,
            line: slope(ground, tx, tz, radius),
          },
          beat,
        );
        if (due)
          bit({ x: x + any(0.3), y: y + any(0.3), z: z + any(0.3) }, { size: 0.24, grow: 0.5, life: 0.5, cover: 0.65 });
      } else {
        // A low wall of dust and light that runs outward over the ground.
        const pieces = Math.ceil(clamp(radius * 4, 12, 46));
        const fade = smooth(1, 0.8, progress);
        for (let i = 0; i < pieces; i++) {
          const angle = (i / pieces) * FULL;
          const [px, pz] = [x + cos(angle) * radius, z + sin(angle) * radius];
          const half = (PI * radius * 1.35) / pieces;
          cards.draw(CARD.crest, {
            x: px,
            y: ground(px, pz),
            z: pz,
            size: 0.75 * smooth(0, 0.12, progress) + 0.25,
            colour: [0.42, 0.29, 0.14],
            cover: 0.92 * fade,
            a: i * 0.137 + clock * 0.4,
            b: 1 - fade,
            line: [-sin(angle) * half, 0, cos(angle) * half],
          });
        }
        if (due) {
          for (let i = 0; i < 7; i++) {
            const angle = Math.random() * FULL;
            const [px, pz] = [x + cos(angle) * radius, z + sin(angle) * radius];
            bit(
              { x: px, y: ground(px, pz) + 0.2, z: pz },
              { size: 0.35, grow: 0.8, life: 0.55, cover: 0.75, vx: cos(angle) * 2, vz: sin(angle) * 2, vy: 0.8 },
            );
            bit(
              { x: px, y: ground(px, pz) + 0.3, z: pz },
              {
                kind: CARD.chip,
                colour: STONE,
                cover: 1,
                size: 0.08,
                life: 0.6,
                weight: 1,
                drag: 0.4,
                spin: any(14),
                vx: cos(angle) * 4,
                vz: sin(angle) * 4,
                vy: 3,
              },
            );
          }
        }
      }
    }
    if (trails.size > dangers.length + 20) trails.clear();
    boulders.show(min(flying, 8));
  }

  function drawPickups(game: Game | null) {
    const pickups = (game?.pickups ?? []).slice(-12);
    pickups.forEach(({ x, y, z, since, id }, i) => {
      const drop = min(since / 0.45, 1);
      const height = y + 0.42 + sin(clock * 2.1 + id) * 0.08 + sin(drop * PI) * 0.7;
      const size = smooth(0, 0.3, since) * 1.15;
      dressings.bone(i, 0, spare.set(x, height - 0.16, z), facing(turn, clock * 0.9 + id, 0.16), max(size, 0.001));
      dressings.mood(i, 0.08);
      const beat = 0.8 + 0.2 * sin(clock * 3 + id);
      cards.draw(CARD.glow, { x, y: height, z, size: 0.75, colour: [0.6, 1.2, 0.16], cover: 0.45 }, beat);
      cards.draw(CARD.ring, {
        x,
        y: y + 0.12,
        z,
        size: 0.55 + ((clock * 0.5 + id * 0.3) % 1) * 0.35,
        colour: HEAL,
        cover: 0.7,
        b: 0.45 + ((clock * 0.5 + id * 0.3) % 1) * 0.55,
      });
      const angle = clock * 1.7 + id;
      cards.draw(CARD.twinkle, {
        x: x + cos(angle) * 0.36,
        y: height + sin(angle * 1.7) * 0.2,
        z: z + sin(angle) * 0.36,
        size: 0.15,
        colour: HEAL,
        cover: 0.8,
      });
    });
    dressings.show(pickups.length);
  }

  /** The small life of the island, which hides from a fight. */
  function live(
    focus: { x: number; y: number; z: number },
    calm: boolean,
    dt: number,
    ground: (x: number, z: number) => number,
  ) {
    quiet += ((calm ? 1 : 0) - quiet) * toward(calm ? 0.7 : 4, dt);
    const { sun } = air;
    moteIn -= dt;
    if (moteIn < 0 && dt > 0) {
      moteIn = 0.16;
      // Pollen hangs in the light and goes with the wind.
      if (calm)
        bit(
          { x: focus.x + any(9), y: focus.y + 0.3 + Math.random() * 2.6, z: focus.z + any(9) },
          {
            kind: CARD.glow,
            colour: [1.5, 1.15, 0.4],
            cover: 0.75,
            size: 0.02 + Math.random() * 0.014,
            life: AMBIENT,
            drag: 0,
            vx: 0.45,
            vy: 0.06 + any(0.1),
            vz: 0.36,
            long: 0,
          },
        );
      if (calm && Math.random() < 0.07)
        bit(
          { x: focus.x + any(8) - 3, y: focus.y + 2.5 + Math.random() * 2, z: focus.z + any(8) - 3 },
          {
            kind: CARD.petal,
            colour: oneOf([[0.75, 0.62, 0.6], LEAF]),
            cover: 1,
            size: 0.05,
            life: AMBIENT,
            drag: 0.2,
            weight: 0.012,
            spin: 2.5,
            vx: 0.9,
            vy: -0.25,
            vz: 0.75,
          },
        );
    }
    butterflies.forEach((one, i) => {
      const far = hypot(one.at.x - focus.x, one.at.z - focus.z);
      if (!one.known || far > 16) {
        const angle = one.seed + clock;
        const [x, z] = [focus.x + cos(angle) * (4 + i * 1.6), focus.z + sin(angle) * (4 + i * 1.6)];
        one.at.set(x, ground(x, z) + 0.9, z);
        one.known = true;
      }
      // It wanders, and turns back when it is far from him.
      one.way += (sin(clock * 1.7 + one.seed) * 2.2 + sin(clock * 4.1 + one.seed * 3) * 1.8) * dt;
      if (far > 7)
        one.way +=
          clamp(
            atan2(
              sin(atan2(focus.z - one.at.z, focus.x - one.at.x) - one.way),
              cos(atan2(focus.z - one.at.z, focus.x - one.at.x) - one.way),
            ),
            -1,
            1,
          ) *
          2.6 *
          dt;
      one.at.x += cos(one.way) * 0.95 * dt;
      one.at.z += sin(one.way) * 0.95 * dt;
      const height = ground(one.at.x, one.at.z) + 0.95 + sin(clock * 0.8 + one.seed) * 0.35;
      one.at.y += (height - one.at.y) * toward(2, dt);
      const beat = sin(clock * 21 + one.seed);
      const size = 0.062 * smooth(0.2, 0.8, quiet) * smooth(16, 12, far);
      if (size < 0.004) return;
      cards.draw(CARD.wings, {
        x: one.at.x,
        y: one.at.y + beat * 0.02 + sin(clock * 5 + one.seed) * 0.05,
        z: one.at.z,
        size,
        colour: one.colour,
        cover: 1,
        a: sin(one.way) * 0.4,
        b: beat,
      });
    });
    // Two flocks wheel far off, over the sea and over the woods.
    for (let i = 0; i < 13; i++) {
      const flock = i < 8 ? 0 : 1;
      const k = i - flock * 8;
      const round = clock * (flock ? -0.035 : 0.045) + flock * 2.4 - k * 0.035;
      const reach = (flock ? 150 : 115) + (k % 3) * 5 + sin(clock * 0.11 + k) * 4;
      const beat = sin(clock * (6 + (k % 3)) + k * 1.9) * smooth(-0.3, 0.3, sin(clock * 0.5 + k * 0.6));
      cards.draw(CARD.wings, {
        x: focus.x + cos(round) * reach - sun.value.x * 40,
        y: 40 + flock * 14 + (k % 4) * 1.8 + sin(clock * 0.4 + k) * 1.4,
        z: focus.z + sin(round) * reach - sun.value.z * 40,
        size: 0.95,
        colour: BIRD,
        cover: 0.9,
        a: (flock ? 0.2 : -0.2) + sin(k) * 0.1,
        b: beat * 0.75 + 0.12,
      });
    }
  }

  function footsteps(game: Game, dt: number) {
    const { x, y, z, vx, vz, wading } = game.soldier;
    const speed = hypot(vx, vz);
    dustIn -= dt * smooth(1.5, 4, speed) * speed;
    if (dustIn > 0 || speed < 1.5 || game.over) return;
    dustIn = 1.65;
    side = -side;
    const [rx, rz] = [(-vz / speed) * 0.12 * side, (vx / speed) * 0.12 * side];
    if (wading) {
      bit({ x, y: 0.06, z }, { kind: CARD.ring, colour: SPRAY, cover: 0.7, size: 0.25, grow: 2.2, life: 0.8 });
      scatter({ x, y: 0.1, z }, 5, 1.8, { colour: SPRAY, size: 0.1, life: 0.45, weight: 0.7, cover: 0.9 }, 0.15);
      return;
    }
    const at = { x: x + rx - (vx / speed) * 0.35, y: y + 0.08, z: z + rz - (vz / speed) * 0.35 };
    for (let i = 0; i < 2; i++)
      bit(at, {
        size: 0.09 + Math.random() * 0.06,
        grow: 0.5,
        life: 0.5,
        cover: 0.6,
        vx: vx * 0.12 + any(0.4),
        vy: 0.45,
        vz: vz * 0.12 + any(0.4),
      });
    if (Math.random() < 0.6)
      bit(at, {
        kind: CARD.petal,
        colour: LEAF,
        cover: 1,
        size: 0.045,
        life: 0.6,
        weight: 0.5,
        spin: any(12),
        vx: any(0.8),
        vy: 1.6,
        vz: any(0.8),
      });
  }

  return {
    group,
    get busy() {
      // Pollen and the like never end, so they do not count.
      return bits.some(({ life }) => life < AMBIENT);
    },
    update(dt: number, game: Game | null, events: readonly GameEvent[], muzzle: Vector3) {
      clock += dt;
      level = game ? game.soldier.y : muzzle.y - 1.1;
      if (game) {
        for (const event of events) happen(event, game, muzzle);
        if (dt) footsteps(game, dt);
      }
      advance(dt, heightAt);
      cards.begin();
      drawDangers(game?.dangers ?? [], dt, heightAt);
      drawPickups(game);
      const focus = game ? game.soldier : { x: muzzle.x, y: level, z: muzzle.z };
      const calm =
        !game ||
        (game.soldier.target === null &&
          !game.foes.some(
            ({ state, x, z }) => state !== 'idle' && state !== 'felled' && hypot(x - focus.x, z - focus.z) < 30,
          ));
      cards.feet.set(focus.x, focus.y, focus.z);
      live(focus, calm, dt, heightAt);
      drawBits(heightAt);
      cards.end();
    },
    clear() {
      bits.length = 0;
      trails.clear();
      for (const one of butterflies) one.known = false;
      [boulders, dressings].forEach((puppets) => puppets.show(0));
      cards.begin();
      cards.end();
    },
  };
}
