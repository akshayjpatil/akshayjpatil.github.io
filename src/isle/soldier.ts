/**
 * How the soldier moves. Every pose is worked out from the state of the game:
 * the legs follow the feet (see footwork.ts), the upper body turns
 * to what the rifle points at, and both hands reach for the rifle.
 */
import { Quaternion, Vector3 } from 'three/webgpu';
import { clamp, mix, smooth } from '../jet/noise';
import { foeKinds, type Foe, type Soldier } from '../lib/isle';
import { Puppets } from './cast-puppet';
import { bend, facing, Frame, squared, toward, way, wrap, X, Y, Z } from './cast-rig';
import type { Shapes } from './cast-sculpt';
import type { Air } from './air';
import { createFootwork } from './footwork';
import type { Painter } from './paint';
import { BONE, JOINT, LINK, REST, RIFLE, SIDES, TAIL } from './soldier-body';

const { abs, atan2, cos, exp, hypot, max, min, PI, sin, sqrt } = Math;
const FULL = PI * 2;
const spare = Array.from({ length: 5 }, () => new Vector3());
const [turnA, turnB] = [new Quaternion(), new Quaternion()];
/** Slightly heroic: these parts are larger than they were sculpted. */
const HEAD = 1.1;
const HAND = 1.2;
const FOOT = 1.13;
const ARM = 1.07;
const GUN = 0.95;
const NECK_IN = 0.04;
/** Radians a second that his hips turn, at most. */
const TURN = 10;
/** Metres that his hips sink to keep a foot on the ground, at most. */
const DIP = 0.13;
const [THIGH, SHIN] = [JOINT.knee[1] - JOINT.hip[1], JOINT.ankle[1] - JOINT.knee[1]].map(abs);
const [UPPER, FORE] = [JOINT.elbow[1] - JOINT.shoulder[1], JOINT.wrist[1] - JOINT.elbow[1]].map((v) => abs(v) * ARM);
/** From the ankle down to the ground, and forward to the ball of the foot. */
const ANKLE = JOINT.ankle[1] * FOOT;
const BALL = -JOINT.toe[2] * FOOT;

const frame = (at: readonly [number, number, number], turn = new Quaternion()) => {
  const made = new Frame();
  made.at.set(...at);
  made.turn.copy(turn);
  return made;
};
/** A hand as seen from the rifle: which way are its up, and its right? The rod that it holds goes through its fist. */
const grasp = (side: number, point: readonly [number, number, number], up: Vector3, right: Vector3) => {
  const turn = squared(new Quaternion(), up, right);
  const inFist = new Vector3(-0.022 * side, -0.088, 0).multiplyScalar(HAND / GUN).applyQuaternion(turn);
  return frame([point[0] - inFist.x, point[1] - inFist.y, point[2] - inFist.z], turn);
};
/** Where the hands go on the rifle. */
const GRIP = grasp(1, [0, -0.02, 0.026], new Vector3(0, 0.24, 0.97), X);
const HOLD = {
  handguard: grasp(-1, RIFLE.handguard, new Vector3(-0.72, -0.52, 0.55), new Vector3(-0.42, 0.85, 0.1)),
  magazine: grasp(-1, [0, -0.1, -0.12], new Vector3(-0.35, -0.3, 0.9), new Vector3(1, 0, 0.35)),
  bolt: grasp(-1, [-0.03, 0.06, -0.03], new Vector3(-0.75, -0.3, 0.6), new Vector3(0.5, 0.2, 0.8)),
};
/** The rifle as seen from the chest: ready at the shoulder is worked out from the aim, these are not. */
const LOW = frame([0.1, 1.145, -0.27], facing(new Quaternion(), 0.85, -0.62, 0.25));
const CARRY = frame([0.13, 1.16, -0.255], facing(new Quaternion(), 1.0, -0.12, 0.2));
const RAISED = frame([0.3, 1.86, -0.16], facing(new Quaternion(), 0.35, 1.15, 0));
const FIST = frame([-0.36, 1.3, -0.24], facing(new Quaternion(), 0.3, 2.5, 0.25));
/** Where the rifle's magazine would be when the left hand is at the pouch. */
const POUCH = frame([0.02, 1.16, -0.16], facing(new Quaternion(), 0.25, 0.5, 0));
/** Where the scarf's tails are tied, from the chest. */
const TIED = [new Vector3(-0.055, 1.455, 0.13), new Vector3(-0.085, 1.46, 0.11)];
/** Up and back for each link of the scarf when it hangs over the pack. */
const DRAPE = [
  [0.35, 1],
  [0, 1],
  [-0.55, 0.9],
  [-1, 0.32],
  [-1, 0.1],
] as const;

export interface Standing {
  x: number;
  y: number;
  z: number;
  yaw: number;
}

export function createSoldier(shapes: Shapes, air: Air, paint: Painter, heightAt: (x: number, z: number) => number) {
  const puppets = new Puppets(shapes, REST, 1, paint, ({ tint, extra, rest, mood }) => {
    // Faint patches on the cloth, as if dabbed on with a broad brush.
    const dab = air.patterns.sample(rest.xy.mul(1.35).add(rest.zz.mul(0.8))).r;
    const fleck = air.patterns.sample(rest.yx.mul(2.4).add(rest.zz.mul(1.7))).g;
    const patch = dab.smoothstep(0.5, 0.54).mul(0.2).add(fleck.smoothstep(0.56, 0.6).mul(0.13));
    const dyed = tint.mul(patch.mul(extra).oneMinus()).mul(rest.y.smoothstep(0.1, 0.5).mul(0.12).add(0.88));
    return { colour: dyed, glow: air.look.sunlight.mul(mood.x.mul(0.35)).mul(tint.add(0.3)), soft: 0.13, rim: 0.4 };
  });
  puppets.show(1);

  const bones = REST.map(() => new Frame());
  const [pelvis, spine, chest, neck, head] = [BONE.pelvis, BONE.spine, BONE.chest, BONE.neck, BONE.head].map(
    (bone) => bones[bone],
  );
  const [rifle, magazine] = [bones[BONE.rifle], bones[BONE.magazine]];
  const footwork = createFootwork(heightAt, BALL);
  const { feet } = footwork;
  /** Which way each link of the scarf's two tails points. */
  const ways = SIDES.map(() => Array.from({ length: TAIL }, () => new Vector3()));
  const at = new Vector3();
  /** How far he leans, and how fast that changes: he sways a little before he is still. */
  const lean = new Vector3();
  const swaying = new Vector3();
  const before = new Vector3();
  const [ready, low, held, hand] = [new Frame(), new Frame(), new Frame(), new Frame()];
  const [chestTurn, headTurn, still] = [new Quaternion(), new Quaternion(), new Quaternion()];
  let [clock, hips, aim, pitch, shouldered, going, back, fallen, cheer, seen, dip] = [
    0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
  ];
  let fresh = true;

  const place = (bone: number, parent: Frame, from: readonly number[], to: readonly number[]) =>
    bones[bone].at
      .set(to[0] - from[0], to[1] - from[1], to[2] - from[2])
      .applyQuaternion(parent.turn)
      .add(parent.at);

  /** The bone of a joint: where the lower one starts, turned halfway. */
  function halfway(joint: number, upper: number, lower: number) {
    bones[joint].at.copy(bones[lower].at);
    bones[joint].turn.copy(bones[upper].turn).slerp(bones[lower].turn, 0.5);
  }

  /** Forgets how he moved: he is somewhere else now. */
  function settle(yaw: number, aiming: number) {
    [hips, aim, going, back, dip] = [yaw, aiming, 0, 0, 0];
    lean.set(0, 0, 0);
    swaying.set(0, 0, 0);
    footwork.settle(at, hips);
    fresh = true;
  }

  /** How much the ground rises a metre toward a heading. */
  function slope(x: number, z: number, yaw: number) {
    const [dx, dz] = [-sin(yaw) * 0.15, -cos(yaw) * 0.15];
    return clamp((heightAt(x + dx, z + dz) - heightAt(x - dx, z - dz)) / 0.3, -1, 1);
  }

  function legs(kneeling: number) {
    SIDES.forEach((side, i) => {
      const { hip, ankle, toe } = JOINT;
      const foot = feet[i];
      place(BONE.thigh + i, pelvis, JOINT.pelvis, [hip[0] * side, hip[1], hip[2]]);
      const { at: ankleAt, turn } = bones[BONE.foot + i];
      const { x, z } = foot.at;
      // Near the ground the sole lies along it.
      const near = foot.weight * (1 - kneeling);
      const rise = atan2(slope(x, z, foot.yaw), 1) * near;
      const tilt = atan2(slope(x, z, foot.yaw - PI / 2), 1) * near * 0.8;
      const pole = spare[3].set(-sin(foot.yaw) - sin(hips), 0.25, -cos(foot.yaw) - cos(hips));
      pole.addScaledVector(X, side * cos(hips) * 0.22).addScaledVector(Z, -side * sin(hips) * 0.22);
      let heel = foot.pitch;
      for (let tries = 0; tries < 4; tries++) {
        // It rolls over its ball as the heel comes up, and over the heel as the toes do.
        facing(turn, foot.yaw, rise - heel, tilt);
        ankleAt
          .set(0, ANKLE - toe[1] * FOOT, BALL)
          .applyQuaternion(turn)
          .add(foot.at);
        ankleAt.y += toe[1] * FOOT + max(-heel, 0) * (BALL + 0.07);
        const short = bend(bones[BONE.thigh + i], bones[BONE.shin + i], ankleAt, [THIGH, SHIN], pole, 1);
        if (!short) break;
        // A leg that is left behind comes up on its toes, and only then off the ground.
        if (foot.planted && heel < 1.1 && tries < 3) heel = min(heel + short * 5 + 0.02, 1.1);
        else {
          ankleAt.addScaledVector(way, -short);
          break;
        }
      }
      halfway(BONE.knee + i, BONE.thigh + i, BONE.shin + i);
      const front = bones[BONE.toe + i];
      front.at
        .set((toe[0] - ankle[0]) * side, toe[1] - ankle[1], toe[2] - ankle[2])
        .multiplyScalar(FOOT)
        .applyQuaternion(turn)
        .add(ankleAt);
      // The toes stay flat on the ground while the heel comes up.
      facing(front.turn, foot.yaw, rise + (foot.planted ? max(-heel, 0) : -heel * 0.75), tilt);
    });
  }

  /** The left hand's way through a reload, and the magazine with it. */
  function leftHand(reloading: number) {
    const t = reloading;
    held.copy(rifle);
    if (t <= 0) {
      hand.on(rifle, HOLD.handguard.at, HOLD.handguard.turn, GUN);
      magazine.on(rifle, new Vector3(...RIFLE.magazine), still, GUN);
      return;
    }
    // `held` is where the rifle would have to be for the hand to be on its magazine.
    const pouch = low.on(chest, spare[0].subVectors(POUCH.at, chestRest), POUCH.turn);
    const out = smooth(0.2, 0.33, t) * (1 - smooth(0.62, 0.74, t));
    const away = smooth(0.29, 0.46, t) * (1 - smooth(0.5, 0.67, t));
    held.at.addScaledVector(spare[1].set(0, -0.985, -0.17).applyQuaternion(rifle.turn), out * 0.2);
    held.toward(pouch, away);
    const carried = t > 0.18 && t < 0.76;
    magazine.on(carried ? held : rifle, spare[2].set(...RIFLE.magazine), still, GUN);
    hand.on(held, HOLD.magazine.at, HOLD.magazine.turn, GUN);
    const guard = new Frame().on(rifle, HOLD.handguard.at, HOLD.handguard.turn, GUN);
    const bolt = new Frame().on(rifle, HOLD.bolt.at, HOLD.bolt.turn, GUN);
    hand.toward(guard, 1 - smooth(0, 0.15, t));
    hand.toward(bolt, smooth(0.76, 0.84, t));
    hand.toward(guard, smooth(0.87, 0.99, t));
  }

  function arms() {
    SIDES.forEach((side, i) => {
      const { shoulder } = JOINT;
      const first = bones[BONE.arm + i];
      place(BONE.arm + i, chest, JOINT.chest, [shoulder[0] * side, shoulder[1], shoulder[2]]);
      const target = bones[BONE.hand + i];
      if (i) target.on(rifle, GRIP.at, GRIP.turn, GUN);
      else target.copy(hand);
      // The shoulder follows a little way.
      const pull = spare[0].subVectors(target.at, first.at);
      first.at.addScaledVector(pull, 0.09).addScaledVector(Y, -0.012);
      const pole = new Vector3(side * (i ? 0.42 : 0.5), -1, 0.35 + cheer * 1.2).applyQuaternion(chest.turn);
      const short = bend(bones[BONE.arm + i], bones[BONE.forearm + i], target.at, [UPPER, FORE], pole, -1);
      if (short) target.at.addScaledVector(way, -short);
      halfway(BONE.elbow + i, BONE.arm + i, BONE.forearm + i);
      // The forearm turns along with half of what the hand does.
      const { turn } = bones[BONE.forearm + i];
      turnB.copy(turn).invert().multiply(target.turn);
      const twist = 2 * atan2(turnB.y, turnB.w);
      turn.multiply(turnA.setFromAxisAngle(Y, clamp(wrap(twist), -2, 2) * 0.5));
    });
  }

  /**
   * The scarf's tails lie over the pack while he stands and stream out as he
   * runs. A wave goes down them, and each link follows a little later.
   */
  function scarf(dt: number) {
    const breeze = air.windAt(chest.at.x, chest.at.z);
    const gust = breeze.strength;
    const flying = smooth(1.2, 5, going);
    const right = spare[3].set(1, 0, 0).applyQuaternion(chest.turn);
    ways.forEach((tail, i) => {
      const joint = spare[1].subVectors(TIED[i], chestRest).applyQuaternion(chest.turn).add(chest.at);
      tail.forEach((way, k) => {
        const wave = clock * mix(3.2, 11, flying) - k * 1.05 + i * 2.1;
        const loose = (0.06 + 0.07 * k) * mix(0.35 + gust * 0.6, 1.5, flying);
        const lifted = max(flying, gust * 0.22 * (k / TAIL));
        const [up, off] = DRAPE[k];
        const goal = spare[0].set(
          (i ? -0.6 : -0.12) * (0.3 + flying) + sin(wave * 0.6 + 1) * loose * 1.3 + 0.1 * gust,
          mix(up, 0.42 - k * 0.09, lifted) + sin(wave) * loose * 1.9,
          mix(off, 1, lifted),
        );
        goal.normalize().applyQuaternion(chest.turn);
        // The loose ends go with the wind.
        goal.x += breeze.x * 0.22 * (k + 1);
        goal.z += breeze.z * 0.22 * (k + 1);
        goal.normalize();
        way.lerp(goal, fresh ? 1 : toward(24 - k * 3.2, dt)).normalize();
        const bone = bones[BONE.scarf + i * TAIL + k];
        bone.at.copy(joint);
        squared(
          bone.turn,
          spare[4].copy(way).negate(),
          spare[2].copy(right).addScaledVector(Y, sin(wave * 0.5) * 0.3 + (i ? -0.3 : 0.2)),
        );
        joint.addScaledVector(way, LINK);
      });
    });
  }

  const chestRest = new Vector3(...JOINT.chest);

  /** Everything at once, for a soldier who is somewhere in the game or stands there before it. */
  function update(
    state: Omit<Soldier, 'target' | 'rounds' | 'health'>,
    target: Foe | null,
    lost: boolean,
    won: boolean,
    dt: number,
  ) {
    const moved = hypot(state.x - before.x, state.z - before.z);
    const jumped = moved > 2.5 + dt * 12;
    before.set(state.x, state.y, state.z);
    at.copy(before);
    if (jumped || seen === 0) settle(state.yaw, state.aim);
    seen = 1;
    clock += dt;

    const speed = lost ? 0 : hypot(state.vx, state.vz);
    const [dirX, dirZ] = speed > 0.01 ? [state.vx / speed, state.vz / speed] : [-sin(hips), -cos(hips)];
    const wasGoing = going;
    const braking = smooth(0.4, 1.4, going - speed);
    going += (speed - going) * toward(9, dt);
    fallen = clamp(fallen + (lost ? dt : -dt * 2.4), 0, 1.4);
    cheer += ((won ? 1 : 0) - cheer) * toward(4, dt);
    const armed = !lost && !won && (target !== null || state.sinceShot < 1.1 || state.reloading > 0);
    shouldered += ((armed ? 1 : 0) - shouldered) * toward(state.sinceShot < 0.2 ? 40 : armed ? 14 : 5, dt);
    aim += wrap(state.aim - aim) * toward(15, dt);
    let rise = 0;
    if (target) {
      rise = atan2(
        target.y + foeKinds[target.kind].chest - state.y - 1.42,
        max(hypot(target.x - state.x, target.z - state.z), 1),
      );
    }
    pitch += (clamp(rise, -0.7, 0.9) - pitch) * toward(12, dt);

    // The hips face the way he goes, or the other way when that is behind the rifle.
    const oldHips = hips;
    if (speed > 0.35) {
      const travel = atan2(-dirX, -dirZ);
      const behind = abs(wrap(travel - aim));
      // Only with something to shoot at does he run backward. Otherwise he turns round, the way that the rifle does.
      if (behind > 1.9 && armed) back = 1;
      else if (behind < 1.6 || back === 2) back = 0;
      const base = (armed || back ? travel : state.yaw) + back * PI;
      const turn = wrap(base + clamp(wrap(aim - base) * 0.42, -0.65, 0.65) - hips);
      hips += clamp(turn * toward(armed ? 11 : 18, dt), -TURN * dt, TURN * dt);
    } else if (abs(wrap(aim - hips)) > (armed ? 0.55 : 0.75) || back === 2) {
      back = 2;
      hips += clamp(wrap(aim + (armed ? -0.3 : 0) - hips) * toward(9, dt), -TURN * dt, TURN * dt);
      if (abs(wrap(aim + (armed ? -0.3 : 0) - hips)) < 0.05) back = 0;
    }
    hips = wrap(hips);
    const { run, onward, duty, phase, bounce } = footwork.update(
      { at, hips, speed, dirX, dirZ, braking },
      dt,
    );

    // He leans into where he goes, into turns, and back as he stops.
    const turning = dt ? clamp(wrap(hips - oldHips) / dt, -5, 5) : 0;
    const push = dt ? clamp((going - wasGoing) / dt, -14, 14) * 0.012 : 0;
    if (dt) {
      const side = clamp(-turning * going * 0.011, -0.2, 0.2);
      const [c, s] = [cos(hips), sin(hips)];
      const ahead = 0.045 * going * 0.75 + push;
      const goal = spare[0].set(dirX * ahead + c * side, 0, dirZ * ahead - s * side);
      // In small steps, so that a slow screen does not throw him about.
      const parts = Math.ceil(dt * 60);
      for (let i = 0; i < parts; i++) {
        swaying.addScaledVector(spare[1].subVectors(goal, lean), (110 * dt) / parts);
        swaying.multiplyScalar(exp((-15 * dt) / parts));
        lean.addScaledVector(swaying, dt / parts);
      }
    }
    const [c, s] = [cos(hips), sin(hips)];
    const tiltAhead = -(lean.x * s + lean.z * c);
    const tiltSide = lean.x * c - lean.z * s;
    const breath = sin(clock * 1.9) * (1 - run);
    const swing = cos(FULL * (phase + 0.5)) * smooth(0.35, 2, going) * onward;
    const kneel = smooth(0, 0.4, fallen);
    const down = smooth(0.3, 0.85, fallen);

    // Hips. They stay low enough for both feet to reach the ground.
    const crouch = 0.03 + shouldered * 0.035 + run * 0.045 + abs(slope(at.x, at.z, atan2(-dirX, -dirZ))) * 0.05;
    const sway = sin(clock * 0.45) * 0.018 * (1 - smooth(0.2, 1, going));
    pelvis.at.set(
      at.x + c * sway,
      at.y + JOINT.pelvis[1] - crouch - bounce * mix(-0.014, 0.036, run) * smooth(0.35, 2, going),
      at.z - s * sway,
    );
    facing(
      pelvis.turn,
      hips + swing * mix(0.07, 0.15, run),
      -tiltAhead * 0.55,
      -tiltSide * 0.7 + sin(FULL * (phase + 0.25 - duty / 2)) * 0.045 * smooth(0.35, 2, going),
    );
    let wanted = 0;
    for (const foot of feet) {
      const heel = max(foot.pitch, 0);
      const [fx, fz] = [foot.at.x + sin(foot.yaw) * BALL * cos(heel), foot.at.z + cos(foot.yaw) * BALL * cos(heel)];
      const flat = hypot(fx - pelvis.at.x, fz - pelvis.at.z) - 0.07;
      const long = THIGH + SHIN - 0.012;
      const highest =
        foot.at.y +
        ANKLE +
        sin(heel) * BALL -
        slope(foot.at.x, foot.at.z, foot.yaw) * BALL * cos(heel) +
        sqrt(max(long * long - max(flat, 0) ** 2, 0.1)) +
        JOINT.pelvis[1] -
        JOINT.hip[1];
      wanted = max(wanted, (pelvis.at.y - highest) * foot.weight);
    }
    // They give a little at a time, and no further than a knee bends at a run: past that the heel comes up.
    wanted = min(wanted, DIP);
    dip = fresh ? wanted : dip + (wanted - dip) * toward(wanted > dip ? 26 : 13, dt);
    pelvis.at.y -= dip;
    if (fallen) {
      pelvis.at.y = mix(
        mix(pelvis.at.y, at.y + 0.5, kneel),
        heightAt(pelvis.at.x - s * 0.35, pelvis.at.z - c * 0.35) + 0.17,
        down,
      );
      pelvis.at.x -= s * (kneel * 0.12 + down * 0.4);
      pelvis.at.z -= c * (kneel * 0.12 + down * 0.4);
      pelvis.turn.multiply(turnB.setFromAxisAngle(X, -kneel * 0.15 - down * 1.32));
      feet.forEach((foot, i) => {
        const [side, behind] = [SIDES[i] * (0.13 + down * 0.05), mix(0.02, i ? 0.26 : 0.4, kneel) + down * 0.12];
        const [x, z] = [at.x + c * side + s * behind, at.z - s * side + c * behind];
        foot.at.lerp(spare[0].set(x, heightAt(x, z), z), kneel);
        foot.pitch = mix(foot.pitch, 1.25 + down * 0.25, kneel);
        foot.planted = false;
      });
    }

    // The chest turns to the aim, right shoulder back to take the rifle.
    const flinch = state.sinceHurt < 0.6 ? sin(state.sinceHurt * 16) * exp(-state.sinceHurt * 7) : 0;
    const kick = state.sinceShot < 0.4 ? exp(-state.sinceShot * 24) : 0;
    const blade = -0.55 * shouldered * (1 - cheer);
    const twist = clamp(wrap(aim - hips), -1.85, 1.85);
    const relaxed = 1 - shouldered;
    facing(
      chestTurn,
      hips + twist + blade - swing * mix(0.1, 0.24, run) * mix(0.35, 1, relaxed) + flinch * 0.3,
      -tiltAhead * mix(0.6, 1, relaxed) -
        0.05 -
        shouldered * 0.05 +
        pitch * 0.4 * shouldered +
        breath * 0.012 +
        flinch * 0.42 +
        kick * 0.02 +
        cheer * 0.14 +
        bounce * run * 0.025,
      -tiltSide * 0.8 + flinch * 0.16,
    );
    if (fallen) {
      const flat = pelvis.turn;
      turnB.copy(flat).multiply(new Quaternion().setFromAxisAngle(X, 0.1 - down * 0.02));
      chestTurn.slerp(turnB, max(down, kneel * 0.4));
    }
    place(BONE.spine, pelvis, JOINT.pelvis, JOINT.spine);
    spine.turn.copy(pelvis.turn).slerp(chestTurn, 0.5);
    place(BONE.chest, spine, JOINT.spine, JOINT.chest);
    chest.turn.copy(chestTurn);
    chest.at.y += breath * 0.0035;
    const pack = bones[BONE.pack];
    place(BONE.pack, chest, JOINT.chest, JOINT.pack);
    pack.turn.copy(chest.turn).multiply(turnB.setFromAxisAngle(X, -bounce * run * 0.035 - 0.01));

    // He looks about when nothing happens.
    const idle = relaxed * (1 - smooth(0.3, 2, going)) * (1 - cheer);
    const glance = (smooth(-0.3, 0.3, sin(clock * 0.61)) - smooth(-0.3, 0.3, sin(clock * 0.43 + 2))) * 0.62 * idle;
    facing(
      headTurn,
      hips + twist + glance,
      pitch * 0.8 * shouldered -
        tiltAhead * 0.25 -
        shouldered * 0.1 +
        sin(clock * 0.37) * 0.06 * idle +
        flinch * 0.2 +
        cheer * 0.28,
      -shouldered * (1 - state.reloading) * 0.14,
    );
    if (state.reloading)
      headTurn.multiply(
        turnB.setFromAxisAngle(X, -0.4 * smooth(0, 0.15, state.reloading) * (1 - smooth(0.8, 1, state.reloading))),
      );
    if (fallen) headTurn.slerp(turnB.copy(chest.turn).multiply(new Quaternion().setFromAxisAngle(Y, 0.7)), down);
    place(BONE.neck, chest, JOINT.chest, JOINT.neck);
    neck.turn.copy(chest.turn).slerp(headTurn, 0.45);
    place(BONE.head, neck, [0, JOINT.neck[1] + NECK_IN, JOINT.neck[2]], JOINT.head);
    head.turn.copy(headTurn);

    // The rifle: at the shoulder along the aim, or hanging low across the body.
    const busy = smooth(0, 0.12, state.reloading) * (1 - smooth(0.88, 1, state.reloading));
    facing(ready.turn, aim + busy * 0.18, pitch + kick * 0.035 + busy * 0.3, busy * -0.32);
    ready.at
      .set(...RIFLE.butt)
      .multiplyScalar(-GUN)
      .applyQuaternion(ready.turn);
    ready.at
      .add(
        spare[0]
          .set(0.115, 1.452 - busy * 0.07, -0.085)
          .sub(chestRest)
          .applyQuaternion(chest.turn),
      )
      .add(chest.at);
    ready.at.addScaledVector(spare[0].set(0, 0, 1).applyQuaternion(ready.turn), kick * 0.032);
    const carried = smooth(2, 4.5, going);
    low.on(
      chest,
      spare[0].copy(LOW.at).lerp(CARRY.at, carried).sub(chestRest),
      turnB.copy(LOW.turn).slerp(CARRY.turn, carried),
    );
    low.at.y += breath * 0.006 - bounce * run * 0.018;
    if (cheer > 0.01) {
      const up = new Frame().on(
        chest,
        spare[0]
          .copy(RAISED.at)
          .sub(chestRest)
          .addScaledVector(Y, sin(clock * 7) * 0.03),
        RAISED.turn,
      );
      low.toward(up, smooth(0, 1, cheer));
    }
    if (down) {
      const [x, z] = [at.x - s * 1.25 + c * 0.32, at.z - c * 1.25 - s * 0.32];
      held.at.set(x, heightAt(x, z) + 0.03, z);
      facing(held.turn, hips + 0.5, 0, 1.45);
      low.toward(held, down);
    }
    rifle.copy(low).toward(ready, smooth(0, 1, shouldered) * (1 - kneel));
    leftHand(lost ? 0 : state.reloading);
    if (cheer > 0.01)
      hand.toward(
        new Frame().on(
          chest,
          spare[0]
            .copy(FIST.at)
            .sub(chestRest)
            .addScaledVector(Y, sin(clock * 7) * 0.05),
          FIST.turn,
        ),
        smooth(0, 1, cheer),
      );
    if (down) {
      const [x, z] = [at.x - s * 1.12 - c * 0.42, at.z - c * 1.12 + s * 0.42];
      held.at.set(x, heightAt(x, z) + 0.06, z);
      facing(held.turn, hips + 0.3, 1.5, 0);
      hand.toward(held, down);
    }
    arms();
    legs(kneel);
    scarf(dt);
    fresh = false;

    bones.forEach((bone, i) => {
      const large =
        i === BONE.head
          ? HEAD
          : i >= BONE.hand && i < BONE.rifle
            ? HAND
            : i >= BONE.foot && i < BONE.arm
              ? FOOT
              : i === BONE.rifle || i === BONE.magazine
                ? GUN
                : 1;
      const long = i >= BONE.arm && i < BONE.hand ? ARM : large;
      puppets.bone(0, i, bone.at, bone.turn, large, long);
    });
    puppets.mood(0, max(0, 1 - state.sinceHurt * 5));
    puppets.show(1);
  }

  return {
    group: puppets.group,
    update,
    /** Before a game: he stands at a spot, looks about and holds his rifle low. */
    stand({ x, y, z, yaw }: Standing, dt: number) {
      update(
        { x, y, z, yaw, aim: yaw, vx: 0, vz: 0, reloading: 0, sinceShot: 99, sinceHurt: 99, wading: false },
        null,
        false,
        false,
        dt,
      );
    },
    muzzle: (into: Vector3) =>
      into
        .set(...RIFLE.muzzle)
        .multiplyScalar(GUN)
        .applyQuaternion(rifle.turn)
        .add(rifle.at),
  };
}
