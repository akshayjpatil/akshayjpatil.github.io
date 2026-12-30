/**
 * How the creatures move. Nothing here is decided: each pose follows from the
 * state that the rules put a creature in, and how long it has been in it.
 */
import { Group, Quaternion, Vector3 } from 'three/webgpu';
import { clamp, mix, randomFrom, smooth } from '../jet/noise';
import type { Foe, FoeKind, Game } from '../lib/isle';
import type { Air } from './air';
import { Puppets } from './cast-puppet';
import { bend, facing, Frame, fract, squared, toward, X, Y } from './cast-rig';
import type { Shapes } from './cast-sculpt';
import {
  BRAMBLE,
  BRAMBLE_REST,
  CAIRN,
  CAIRN_BODY,
  LANTERN,
  LANTERN_REST,
  LINK_LONG,
  RIBBON_LINKS,
  RIBBONS,
  WARDEN_BODY,
  type Golem,
} from './foes-bodies';
import type { Painter } from './paint';

const { abs, cos, exp, max, min, PI, sin } = Math;
const FULL = PI * 2;
/** Metres from the soldier beyond which nobody could make them out. */
const FAR = 90;
/** How many of each are drawn at most, and seconds until a felled one is gone. */
const MOST: Record<FoeKind, number> = { bramble: 24, lantern: 16, cairn: 14, warden: 1 };
const GONE = 1.5;
/** Brambles are drawn this much larger than they were sculpted, to look out over the grass. */
const BRAMBLE_SIZE = 1.25;

/** What is remembered of a creature between frames. */
interface Memory {
  /** Goes round once for each stride. */
  phase: number;
  /** 0 asleep to 1 wide awake. */
  awake: number;
  /** How far it is drawn back to spring, and stretched out in one. */
  coil: number;
  stretch: number;
  going: number;
  yaw: number;
  /** How far it leans into a turn. */
  lean: number;
  /** Its own rhythm, so that no two breathe together. */
  own: number;
  /** The pose that it was felled in. */
  last: Frame[] | null;
}

const spare = Array.from({ length: 6 }, () => new Vector3());
const [turnA, turnB] = [new Quaternion(), new Quaternion()];
const upset = (foe: Foe) => (foe.hurt < 0.5 ? sin(foe.hurt * 22) * exp(-foe.hurt * 8) : 0);
const attacking = ({ state }: Foe) => state === 'windup' || state === 'strike';

export function createFoes(shapes: Record<FoeKind, Shapes>, air: Air, paint: Painter) {
  const make = (kind: FoeKind, rest: Golem['rest']) =>
    new Puppets(shapes[kind], rest, MOST[kind], paint, ({ tint, extra, rest: place, mood }) => {
      const dab = air.patterns.sample(place.xy.mul(kind === 'warden' ? 0.16 : 0.5).add(place.zz.mul(0.31))).g;
      const colour = tint.mul(dab.smoothstep(0.5, 0.56).mul(0.14).oneMinus()).mul(mood.y.mul(0.6).oneMinus());
      const flash = tint.add(0.22).mul(mood.x.mul(0.42));
      return { colour, glow: tint.mul(extra).mul(mood.z).add(flash), soft: kind === 'lantern' ? 0.4 : 0.1, rim: 0.45 };
    });
  const crowd: Record<FoeKind, Puppets> = {
    bramble: make('bramble', BRAMBLE_REST),
    lantern: make('lantern', LANTERN_REST),
    cairn: make('cairn', CAIRN_BODY.rest),
    warden: make('warden', WARDEN_BODY.rest),
  };
  const group = new Group();
  group.add(...Object.values(crowd).map((puppets) => puppets.group));
  const memories = new WeakMap<Foe, Memory>();
  const frames = Array.from({ length: LANTERN_REST.length }, () => new Frame());
  const root = new Frame();
  let clock = 0;

  /** Puts a bone where its joint is on another one, turned a little further. */
  function hang(rest: Golem['rest'], bone: number, from: number, pitch = 0, yaw = 0, roll = 0) {
    const [a, b] = [rest[from], rest[bone]];
    const on = spare[0].set(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    return frames[bone].on(frames[from], on, facing(turnB, yaw, pitch, roll));
  }

  function bramble(foe: Foe, own: Memory) {
    const { awake, coil, stretch, going, phase } = own;
    const { chest, hips, head, jaw, tail, thigh, shin } = BRAMBLE;
    const beat = clock + own.own * 9;
    const run = smooth(1.5, 5, going);
    const gallop = sin(FULL * phase);
    const tremble = coil * sin(clock * 70) * 0.012;
    const breath = sin(beat * (1.6 + awake * 2)) * 0.012;
    const weary =
      foe.state === 'recover' ? smooth(0, 0.15, foe.since) * (1 - smooth(foe.lasts - 0.35, foe.lasts, foe.since)) : 0;
    const start = foe.state === 'notice' ? sin(min(foe.since / 0.35, 1) * PI) : 0;
    // It sleeps curled up low, and springs from a crouch.
    const high = mix(-0.27, 0, awake) - coil * 0.19 + start * 0.16 + breath + abs(gallop) * run * 0.09 - weary * 0.07;
    const pitch = gallop * run * 0.13 + coil * 0.16 - stretch * 0.1 + start * 0.35;
    const place = (bone: number, back: number) => {
      const [, y, z] = BRAMBLE_REST[bone];
      frames[bone].on(
        root,
        spare[0].set(tremble, y + high - pitch * z + back, z + coil * 0.16 - stretch * (z < 0 ? 0.14 : -0.1)),
        facing(turnB, 0, pitch, own.lean),
      );
    };
    place(chest, coil * -0.06);
    place(hips, coil * 0.09);
    frames[hips].turn.multiply(turnA.setFromAxisAngle(Y, (1 - awake) * -0.7 + sin(FULL * phase) * 0.08));
    frames[chest].turn.multiply(turnA.setFromAxisAngle(Y, (1 - awake) * 0.55));
    const look =
      sin(beat * 0.7) * 0.35 * awake * (attacking(foe) ? 0 : 0.5) + weary * sin(clock * 17) * 0.4 + upset(foe) * 0.7;
    hang(
      BRAMBLE_REST,
      head,
      chest,
      -pitch * 0.8 + (1 - awake) * -0.35 - coil * 0.12 + start * 0.25 - weary * 0.35 + breath * 2,
      look,
      upset(foe) * 0.5,
    );
    const open = stretch * 0.75 + start * 0.6 + weary * (0.25 + sin(clock * 12) * 0.12) + coil * 0.18;
    hang(BRAMBLE_REST, jaw, head, -open);
    for (let k = 0; k < 3; k++) {
      const wag = sin(beat * (2 + awake * 3) - k * 0.9) * (0.12 + awake * 0.16);
      hang(BRAMBLE_REST, tail + k, k ? tail + k - 1 : hips, -0.25 * coil + (1 - awake) * 0.5 - stretch * 0.3 * k, wag);
    }
    for (let i = 0; i < 4; i++) {
      const [side, rear] = [i % 2 ? 1 : -1, i > 1];
      // Trots with opposite legs together, and gallops with both front legs.
      const here = fract(phase + mix(i === 0 || i === 3 ? 0 : 0.5, (rear ? 0.5 : 0) + (i % 2) * 0.12, run));
      const stride = 0.34 + going * 0.045;
      const duty = 0.5;
      const forward = here < duty ? mix(stride, -stride, here / duty) : mix(-stride, stride, smooth(duty, 1, here));
      const lift = here < duty ? 0 : sin(((here - duty) / (1 - duty)) * PI) * (0.1 + run * 0.12);
      const moving = smooth(0.1, 0.8, going) * (1 - stretch);
      const [x, , z] = BRAMBLE_REST[thigh + i];
      hang(BRAMBLE_REST, thigh + i, rear ? hips : chest);
      const splay = 0.05 + coil * 0.1 + (1 - awake) * 0.1;
      const goal = spare[2].set(
        x + side * splay,
        0.03 + lift * moving + stretch * (rear ? 0.12 : 0.36),
        z - forward * moving - stretch * (rear ? -0.42 : 0.4) + (1 - awake) * (rear ? -0.12 : -0.1),
      );
      goal.applyQuaternion(root.turn).add(root.at);
      const pole = spare[3].set(side * 0.5, 0.1, rear ? -1 : 1).applyQuaternion(root.turn);
      bend(frames[thigh + i], frames[shin + i], goal, [0.25, 0.25], pole, rear ? 1 : -1);
    }
    return { glow: mix(0.15, 1.5, awake) + coil * 2.6 + stretch * 1.2, bones: BRAMBLE_REST.length };
  }

  function lantern(foe: Foe, own: Memory) {
    const { awake, coil, stretch, going } = own;
    const beat = clock + own.own * 9;
    const pulse = sin(beat * mix(1.1, 2.4, awake));
    root.at.y += sin(beat * 0.9) * 0.14 + (1 - awake) * -0.35;
    const tilt = -clamp(going * 0.09, 0, 0.35) + stretch * 0.4 + upset(foe) * 0.5;
    facing(root.turn, own.yaw, tilt + sin(beat * 0.7) * 0.05, own.lean + sin(beat * 0.53) * 0.06);
    const { bell, cap, ribbon } = LANTERN;
    frames[bell].copy(root);
    hang(LANTERN_REST, cap, bell, 0, 0, sin(beat * 1.3) * 0.08);
    frames[cap].at.addScaledVector(
      spare[0].set(0, 1, 0).applyQuaternion(root.turn),
      pulse * 0.015 + coil * 0.1 - stretch * 0.1,
    );
    for (let i = 0; i < RIBBONS; i++) {
      const angle = ((i + 0.5) / RIBBONS) * FULL;
      const first = LANTERN.ribbon + i * RIBBON_LINKS;
      const joint = hang(LANTERN_REST, first, bell).at;
      const right = spare[4].set(-sin(angle), 0, cos(angle)).applyQuaternion(root.turn);
      for (let k = 0; k < RIBBON_LINKS; k++) {
        const wave = beat * mix(1.5, 3, awake) - k * 0.95 + i * 1.3;
        const out = 0.16 + coil * 0.75 - stretch * 0.4 + sin(wave) * (0.2 + k * 0.1);
        const down = spare[1].set(
          cos(angle) * out,
          -1,
          sin(angle) * out + going * 0.16 * (k + 1) * 0.6 + sin(wave * 0.7) * 0.12,
        );
        down.applyQuaternion(root.turn).normalize();
        const bone = frames[first + k];
        if (k) bone.at.copy(joint);
        squared(bone.turn, spare[2].copy(down).negate(), spare[3].copy(right).addScaledVector(X, 0.001));
        // The strips were made facing outward, so their own turn comes off again.
        bone.turn.multiply(turnA.setFromAxisAngle(Y, angle - PI / 2));
        if (k + 1 < RIBBON_LINKS) frames[first + k + 1].at.copy(bone.at).addScaledVector(down, LINK_LONG);
        joint.copy(frames[min(first + k + 1, ribbon + RIBBONS * RIBBON_LINKS - 1)].at);
      }
      hang(LANTERN_REST, first, bell).turn.copy(frames[first].turn);
    }
    return { glow: mix(0.55, 1.15, awake) + pulse * 0.12 + coil * 2.4, bones: LANTERN_REST.length };
  }

  /** The cairn, and the Warden, which is the same but larger and slower. */
  function cairn(foe: Foe, own: Memory, { rest, arm, leg }: Golem, tall: number) {
    const { awake, going, phase } = own;
    const { hips, belly, chest, head, crest, arm: upper, forearm, leg: thigh, foot, rock } = CAIRN;
    const beat = clock * (tall > 1 ? 0.6 : 1) + own.own * 9;
    const { state, since, attack } = foe;
    const t = foe.lasts ? min(since / foe.lasts, 1) : 0;
    const slam = attack === 'wave';
    // Stoops for a rock (or not), lifts it over its head, and brings both arms down.
    let [stoop, lift, throwing, carried] = [0, 0, 0, 0];
    if (state === 'windup') {
      stoop = slam ? 0 : smooth(0, 0.28, t) * (1 - smooth(0.34, 0.68, t));
      // Both fists are down just as the wave sets out.
      throwing = slam ? smooth(0.88, 1, t) : 0;
      lift = smooth(slam ? 0.05 : 0.34, slam ? 0.6 : 0.74, t) * (1 - throwing);
      carried = slam ? 0 : smooth(0.24, 0.36, t);
    } else if (state === 'strike') {
      const again = foe.kind === 'warden' && !slam ? since % 0.5 : since;
      const last = foe.kind !== 'warden' || slam || foe.thrown >= 3;
      throwing = (slam ? 1 : smooth(0, 0.13, again)) * (last ? 1 : 1 - smooth(0.18, 0.42, again));
      lift = 1 - throwing;
      carried = last ? 0 : smooth(0.2, 0.42, again);
    } else if (state === 'recover') throwing = 1 - smooth(0.05, 0.6, t);
    const start = state === 'notice' ? sin(min(since / max(foe.lasts, 0.1), 1) * PI) : 0;
    const moving = smooth(0.1, 0.9, going);
    const rock01 = sin(FULL * phase);
    const breath = sin(beat * 1.3) * 0.02;
    const jolt = upset(foe);

    const low =
      mix(rest[hips][1] * 0.62, rest[hips][1], awake) - stoop * 0.3 * tall - throwing * (slam ? 0.35 : 0.12) * tall;
    frames[hips].on(
      root,
      spare[0].set(
        rock01 * 0.07 * moving * tall,
        low + abs(cos(FULL * phase)) * 0.06 * moving * tall,
        throwing * -0.12 * tall,
      ),
      facing(turnB, 0, -stoop * 0.3, -rock01 * 0.05 * moving),
    );
    const bow =
      (1 - awake) * 0.34 + stoop * 0.42 + throwing * (slam ? 0.5 : 0.34) - lift * 0.18 - start * 0.12 + jolt * -0.12;
    hang(rest, belly, hips, -bow * 0.4 + breath, 0, rock01 * 0.05 * moving);
    hang(rest, chest, belly, -bow * 0.6 + breath, rock01 * 0.1 * moving, rock01 * 0.04 * moving + jolt * 0.06);
    const look = sin(beat * 0.5) * 0.3 * awake * (attacking(foe) ? 0 : 1);
    hang(
      rest,
      head,
      chest,
      bow * 0.6 * awake - (1 - awake) * 0.3 + start * 0.2,
      look + (start ? sin(since * 30) * 0.1 : 0),
      jolt * 0.25 + (1 - awake) * 0.12,
    );
    hang(rest, crest, head, 0, 0, sin(beat * 2.1) * 0.03 + jolt * 0.3 + rock01 * 0.06 * moving);

    for (let i = 0; i < 2; i++) {
      const side = i ? 1 : -1;
      const swing = i ? rock01 : -rock01;
      hang(rest, upper + i, chest);
      const hand = spare[2].set(
        side * mix(0.98, 0.86, awake),
        mix(0.42, 0.86, awake) + breath,
        -0.12 - swing * 0.42 * moving - start * 0.25 + (1 - awake) * -0.2,
      );
      hand.y += start * 0.55 + abs(swing) * 0.08 * moving;
      hand.lerp(spare[3].set(side * 0.42, 0.42, -0.95), stoop);
      hand.lerp(spare[3].set(side * (slam ? 0.4 : 0.52), 2.95 + sin(clock * 34) * 0.015, slam ? 0.25 : 0.12), lift);
      hand.lerp(spare[3].set(side * (slam ? 0.55 : 0.4), slam ? 0.32 : 1.25, slam ? -1.35 : -1.3), throwing);
      hand.multiplyScalar(tall).applyQuaternion(root.turn).add(root.at);
      const pole = spare[3].set(side * 1.1, 0.1 + lift * 0.4, 0.8).applyQuaternion(root.turn);
      bend(frames[upper + i], frames[forearm + i], hand, arm, pole, -1);

      hang(rest, thigh + i, hips);
      const here = fract(phase + i * 0.5);
      const stride = (0.3 + (0.1 * going) / tall) * tall;
      const forward = here < 0.55 ? mix(stride, -stride, here / 0.55) : mix(-stride, stride, smooth(0.55, 1, here));
      const up = here < 0.55 ? 0 : sin(((here - 0.55) / 0.45) * PI) * 0.17 * tall;
      const ankle = spare[2].set(
        side * (rest[thigh + 1][0] + 0.06 * tall * (1 - awake + stoop)),
        0.14 * tall + up * moving,
        -forward * moving - (1 - awake) * 0.22 * tall,
      );
      ankle.applyQuaternion(root.turn).add(root.at);
      bend(
        frames[thigh + i],
        frames[foot + i],
        ankle,
        leg,
        spare[3].set(side * 0.45, 0, -1).applyQuaternion(root.turn),
        1,
      );
      // The feet stay level.
      frames[foot + i].turn.slerp(root.turn, 0.8);
    }
    // What it holds is between its hands.
    const held = frames[rock];
    const between = spare[2]
      .copy(frames[forearm].at)
      .add(frames[forearm + 1].at)
      .multiplyScalar(0.5);
    held.at
      .set(0, 0.28 * mix(1, 0.7, stoop) + (arm[1] * 0.55 * (lift - stoop)) / tall, stoop * -0.42)
      .multiplyScalar(tall)
      .applyQuaternion(root.turn)
      .add(between);
    if (stoop > 0) held.at.y = mix(held.at.y, root.at.y + 0.45 * tall, stoop);
    held.turn.copy(root.turn).multiply(turnA.setFromAxisAngle(X, clock * 0.6));
    return { glow: awake * awake * 1.9 + lift * 2.4 + start * 1.5, bones: rest.length, carried };
  }

  /** Falls to pieces, each on its own way, and shrinks into the ground. */
  function crumble(own: Memory, foe: Foe, rest: Golem['rest'], tall: number) {
    const random = randomFrom(foe.id * 71);
    const { since } = foe;
    own.last ??= frames.slice(0, rest.length).map((frame) => new Frame().copy(frame));
    own.last.forEach((from, i) => {
      const bone = frames[i];
      const angle = random() * FULL;
      const [out, up, spin] = [
        (0.6 + random() * 1.8) * tall ** 0.6,
        (1.2 + random() * 2.4) * tall ** 0.6,
        (random() - 0.5) * 7,
      ];
      const floor = root.at.y + 0.16 * tall;
      const fall = from.at.y - floor + up * since - 7 * since * since;
      const landed = fall < 0;
      const flown = landed ? min(since, (up + Math.sqrt(up * up + 28 * max(from.at.y - floor, 0))) / 14) : since;
      bone.at.set(from.at.x + cos(angle) * out * flown, floor + max(fall, 0), from.at.z + sin(angle) * out * flown);
      bone.turn
        .copy(from.turn)
        .multiply(turnA.setFromAxisAngle(spare[0].set(cos(angle), 0.3, sin(angle)).normalize(), spin * flown));
    });
  }

  function draw(foe: Foe, copy: number, dt: number) {
    let own = memories.get(foe);
    if (!own) {
      own = {
        phase: fract(foe.id * 0.37),
        awake: foe.state === 'idle' ? 0 : 1,
        coil: 0,
        stretch: 0,
        going: 0,
        yaw: foe.yaw,
        lean: 0,
        own: fract(foe.id * 0.618),
        last: null,
      };
      memories.set(foe, own);
    }
    const { state, kind, since } = foe;
    const felled = state === 'felled';
    const tall = kind === 'warden' ? WARDEN_BODY.rest[0][1] / CAIRN_BODY.rest[0][1] : 1;
    const stone = kind === 'cairn' || kind === 'warden';
    if (!felled) own.last = null;
    // Brambles and lanterns that stroll about at home are half awake.
    const waking = state === 'idle' ? (!stone && foe.speed > 0.1 ? 0.75 : stone ? 0 : 0.35) : 1;
    own.awake += (waking - own.awake) * toward(state === 'idle' ? 2.2 : 11 / tall, dt);
    own.coil += ((state === 'windup' ? 1 : 0) - own.coil) * toward(state === 'windup' ? 7 : 22, dt);
    own.stretch += ((state === 'strike' ? 1 : 0) - own.stretch) * toward(state === 'strike' ? 20 : 8, dt);
    own.going += (foe.speed - own.going) * toward(9, dt);
    own.phase = fract(
      own.phase + (dt * foe.speed) / (stone ? 1.1 * tall : 0.68 * (2 + foe.speed * 0.27) * BRAMBLE_SIZE),
    );
    const turned = Math.atan2(sin(foe.yaw - own.yaw), cos(foe.yaw - own.yaw));
    own.yaw = foe.yaw;
    own.lean += ((dt ? clamp((turned / dt) * 0.07, -0.3, 0.3) : own.lean) - own.lean) * toward(8, dt);
    root.at.set(foe.x, foe.y, foe.z);
    facing(root.turn, foe.yaw);

    const puppets = crowd[kind];
    const { glow, bones, carried }: { glow: number; bones: number; carried?: number } =
      kind === 'bramble'
        ? bramble(foe, own)
        : kind === 'lantern'
          ? lantern(foe, own)
          : cairn(foe, own, kind === 'warden' ? WARDEN_BODY : CAIRN_BODY, tall);
    const gone = felled ? smooth(stone ? 0.75 : 0.35, GONE, since) : 0;
    if (felled && stone) crumble(own, foe, kind === 'warden' ? WARDEN_BODY.rest : CAIRN_BODY.rest, tall);
    const swell =
      kind === 'lantern' ? 1 + own.coil * 0.26 - own.stretch * 0.14 + sin(clock * 2 + own.own * 9) * 0.02 : 1;
    for (let bone = 0; bone < bones; bone++) {
      const { at, turn } = frames[bone];
      if (kind === 'bramble') at.sub(root.at).multiplyScalar(BRAMBLE_SIZE).add(root.at);
      let size = (1 - gone) * (kind === 'bramble' ? BRAMBLE_SIZE : 1);
      let long = size;
      if (felled && !stone) {
        // Wilts: it sinks into itself, turns about and is gone.
        const wilt = smooth(0, 0.9, since);
        const floor = kind === 'lantern' ? foe.y - 1.9 * smooth(0, 1, since) : foe.y;
        at.x = mix(at.x, foe.x, wilt * 0.35);
        at.z = mix(at.z, foe.z, wilt * 0.35);
        at.y =
          kind === 'lantern'
            ? floor + (at.y - foe.y) * (1 - wilt * 0.6)
            : floor + 0.05 + (at.y - floor) * (1 - wilt * 0.8);
        turn.premultiply(turnA.setFromAxisAngle(X, sin(bone * 2.3) * wilt * 0.7));
      } else if (kind === 'lantern' && bone === LANTERN.bell) {
        size *= swell;
        long *= 1 + own.coil * 0.12 + own.stretch * 0.18;
      } else if (stone && bone === CAIRN.rock) size = long = (carried ?? 0) * tall * 0.95 * (felled ? 0 : 1);
      puppets.bone(copy, bone, at, turn, max(size, 0.0001), max(long, 0.0001));
    }
    puppets.mood(
      copy,
      max(0, 1 - foe.hurt * 10) * (felled ? max(0, 1 - since * 5) : 1),
      felled ? smooth(0.1, 1, since) : 0,
      felled ? max(0, 1 - since * 1.6) * glow : glow,
    );
  }

  return {
    group,
    update(game: Game | null, dt: number) {
      clock += dt;
      const drawn: Record<FoeKind, number> = { bramble: 0, lantern: 0, cairn: 0, warden: 0 };
      for (const foe of game?.foes ?? []) {
        const { kind } = foe;
        const [x, z] = [foe.x - game!.soldier.x, foe.z - game!.soldier.z];
        if (x * x + z * z > FAR * FAR || (foe.state === 'felled' && foe.since > GONE) || drawn[kind] >= MOST[kind])
          continue;
        draw(foe, drawn[kind]++, dt);
      }
      for (const [kind, puppets] of Object.entries(crowd)) puppets.show(drawn[kind as FoeKind]);
    },
  };
}
