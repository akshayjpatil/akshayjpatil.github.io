/**
 * Where the soldier puts his feet. A foot that is down stays where it is on the
 * ground until its next step, and one in the air never leaps, however suddenly
 * he starts, stops or turns. Kept apart from his body, so that it can be tested.
 */
import { Vector3 } from 'three/webgpu';
import { clamp, mix, smooth } from '../jet/noise';
import { fract, toward, wrap } from './cast-rig';
import { SIDES } from './soldier-body';

const { abs, cos, hypot, max, min, PI, sin } = Math;
/** Slower than this he stands, and only shuffles his feet under him. */
const STANDS = 0.35;
/** Strides a second, at least: short ones when slow, and quick ones to catch himself as he stops. */
const AMBLE = 0.85;
const CATCH = 2.1;
/** How far a foot that is down may be turned from the hips before it turns on its ball. */
const PIVOT = 0.7;
/** Radians a second that a foot turns, at most. */
const SPIN = 14;
/** Metres over the ground that he stands on from where a foot is held back from going higher. */
const HIGH = 0.28;
/** A foot this far from where it is comfortable, or turned this much, takes a step. */
const AWKWARD = { off: 0.13, turned: 0.4 };

export interface Foot {
  /** Where the ball of the foot is, and where it was when it left the ground. */
  at: Vector3;
  from: Vector3;
  yaw: number;
  /** Above 0 the heel is up, below 0 the toes. */
  pitch: number;
  planted: boolean;
  /** How much the hips have to stay within its reach: 1 when down, and rising as it lands. */
  weight: number;
  /** 0 to 1 through a single step to stand comfortably, or 1 when there is none. */
  step: number;
}

/** How he goes. `dirX` and `dirZ` are which way, and `hips` which way his hips face. */
export interface Going {
  at: Vector3;
  hips: number;
  speed: number;
  dirX: number;
  dirZ: number;
  /** 0 to 1: coming to a stop. */
  braking: number;
}

/** `ballOf` is how far the ball of the foot is ahead of the ankle. */
export function createFootwork(heightAt: (x: number, z: number) => number, ballOf: number) {
  const feet = SIDES.map((): Foot => ({
    at: new Vector3(),
    from: new Vector3(),
    yaw: 0,
    pitch: 0,
    planted: true,
    weight: 1,
    step: 1,
  }));
  let phase = 0;
  let standing = true;
  /** Which way he goes, as his legs follow it: when he turns, they swing over rather than being there at once. */
  const way = { x: 0, z: 0 };
  const goal = new Vector3();
  const was = new Vector3();

  /** Where the ball of a foot is when he stands. The left one is a little ahead. */
  function comfortable(i: number, { at, hips }: Pick<Going, 'at' | 'hips'>, into: Vector3) {
    const [side, ahead] = [SIDES[i] * 0.125, (i ? -0.02 : 0.1) + ballOf * 0.5];
    const [s, c] = [sin(hips), cos(hips)];
    const [x, z] = [at.x + c * side - s * ahead, at.z - s * side - c * ahead];
    return into.set(x, heightAt(x, z), z);
  }

  /** Forgets how he moved: he stands somewhere else now. */
  function settle(at: Vector3, hips: number) {
    phase = 0;
    standing = true;
    feet.forEach((foot, i) => {
      comfortable(i, { at, hips }, foot.at);
      foot.from.copy(foot.at);
      Object.assign(foot, { yaw: hips - SIDES[i] * 0.16, pitch: 0, planted: true, weight: 1, step: 1 });
    });
  }

  /** Shuffles the feet under him, one after the other. */
  function stand(going: Going, dt: number) {
    const yaws = SIDES.map((side) => going.hips - side * 0.16);
    const awkward = feet.map((foot, i) => {
      comfortable(i, going, goal);
      const off = hypot(goal.x - foot.at.x, goal.z - foot.at.z);
      const turned = abs(wrap(yaws[i] - foot.yaw));
      return off > AWKWARD.off || turned > AWKWARD.turned ? off + turned * 0.3 : 0;
    });
    feet.forEach((foot, i) => {
      const other = feet[1 - i];
      const begin = foot.step === 1 && awkward[i] > 0 && other.step > 0.55 && (other.step < 1 || awkward[i] >= awkward[1 - i]);
      // One that is in the air already comes down from there.
      if (begin || (foot.step === 1 && !foot.planted)) {
        foot.from.copy(foot.at);
        foot.step = 0;
        foot.planted = false;
      }
      if (foot.step < 1) {
        comfortable(i, going, goal);
        const far = hypot(goal.x - foot.from.x, goal.z - foot.from.z);
        foot.step = min(1, foot.step + dt / (0.22 + 0.1 * min(far, 1)));
        const t = smooth(0, 1, foot.step);
        foot.at.lerpVectors(foot.from, goal, t);
        foot.at.y += sin(t * PI) * (0.045 + 0.05 * min(far, 1));
        foot.yaw += wrap(yaws[i] - foot.yaw) * t;
        foot.planted = foot.step === 1;
        foot.weight = foot.planted ? 1 : smooth(0.6, 1, foot.step);
      } else {
        foot.at.y = heightAt(foot.at.x, foot.at.z);
        foot.weight = 1;
      }
      foot.pitch += (sin(foot.step * PI) * 0.35 - foot.pitch) * toward(14, dt);
    });
  }

  /** Puts the feet where they are now, and says how the rest of him goes along. */
  function update(going: Going, dt: number) {
    const { at, hips, speed, dirX, dirZ, braking } = going;
    const run = smooth(1.6, 4.6, speed);
    const stride = max(min(0.8 + 0.44 * speed, speed / AMBLE), 0.3);
    const [s, c] = [sin(hips), cos(hips)];
    /** 1 when he runs the way that his hips face, -1 when backward. */
    const onward = -(dirX * s + dirZ * c);
    const stance = min(stride * mix(0.6, 0.3, run), 0.94) * mix(0.62, 1, onward * onward);
    const duty = stance / stride;
    if (speed <= STANDS) {
      standing = true;
      stand(going, dt);
      return { run, onward, duty, phase, bounce: 0 };
    }

    if (standing) {
      // Sets off with the foot that is in the air already, or else the one that is further behind.
      standing = false;
      way.x = dirX;
      way.z = dirZ;
      const behind = feet.map((foot) => (foot.planted ? 0 : 9) - (foot.at.x - at.x) * dirX - (foot.at.z - at.z) * dirZ);
      phase = fract(duty - (behind[1] > behind[0] ? 0.5 : 0));
      for (const foot of feet) foot.step = 1;
      for (const foot of feet) foot.from.copy(foot.at);
    }
    way.x += (dirX - way.x) * toward(18, dt);
    way.z += (dirZ - way.z) * toward(18, dt);
    const aloft = feet.some(({ planted }) => !planted);
    phase = fract(phase + max(speed / stride, aloft ? CATCH * braking : 0) * dt);

    feet.forEach((foot, i) => {
      const ball = foot.at;
      const yaw = hips - SIDES[i] * mix(0.16, 0.05, run);
      foot.step = 1;
      const here = fract(phase + i * 0.5);
      if (here < duty) {
        foot.planted = true;
        foot.weight = 1;
        const u = here / duty;
        ball.y += (heightAt(ball.x, ball.z) - ball.y) * toward(60, dt);
        ball.y = max(ball.y, heightAt(ball.x, ball.z));
        const turned = wrap(foot.yaw - yaw);
        foot.yaw += clamp(clamp(turned, -PIVOT, PIVOT) - turned, -SPIN * dt, SPIN * dt);
        const strike = -0.28 * (1 - run * 0.5) * smooth(0.22, 0, u);
        const roll =
          onward > -0.2
            ? strike + mix(0.75, 1.0, run) * smooth(0.5, 1, u) ** 1.4
            : 0.5 * (smooth(0.35, 0, u) + 0.4 * smooth(0.7, 1, u));
        foot.pitch += (roll - foot.pitch) * toward(45, dt);
        return;
      }
      const t = (here - duty) / (1 - duty);
      // Where he will be when it comes down, and ahead of that.
      const left = (1 - t) * (1 - duty) * stride;
      const ahead = left + stance * mix(0.5, 0.43, run) + ballOf * 0.55 * onward;
      const side = SIDES[i] * mix(0.11, 0.075, run);
      const [x, z] = [at.x + way.x * ahead + c * side, at.z + way.z * ahead - s * side];
      if (foot.planted) {
        foot.from.copy(ball);
        foot.planted = false;
      }
      const share = mix(t, smooth(0, 1, t), 0.55);
      was.copy(ball);
      ball.set(mix(foot.from.x, x, share), 0, mix(foot.from.z, z, share));
      const lift = mix(0.075, 0.3, run) * sin(PI * t ** 0.8) * mix(0.6, onward < 0 ? 0.55 : 1, abs(onward));
      ball.y = mix(foot.from.y, heightAt(x, z), share) + lift;
      const [moved, most] = [hypot(ball.x - was.x, ball.z - was.z), (2.5 + 1.45 * speed) * dt];
      if (moved > most) {
        ball.x = mix(was.x, ball.x, most / moved);
        ball.z = mix(was.z, ball.z, most / moved);
      }
      // Downhill it leaves from above him, and is not to come up to his hips.
      const high = ball.y - at.y - HIGH;
      if (high > 0) ball.y = at.y + HIGH + 0.1 * Math.tanh(high * 10);
      ball.y = max(ball.y, heightAt(ball.x, ball.z) + 0.06 * sin(PI * t));
      foot.weight = smooth(0.7, 1, t);
      foot.yaw += clamp(wrap(yaw - foot.yaw) * max(t, toward(10, dt)), -SPIN * dt, SPIN * dt);
      const swung = mix(1.0, -0.28 * (1 - run * 0.5), smooth(0.25, 1, t)) + run * 0.45 * sin(PI * min(t * 1.6, 1));
      const swing = onward > -0.2 ? swung : 0.5 * sin(PI * t) + 0.3;
      foot.pitch += (swing - foot.pitch) * toward(45, dt);
    });
    // Down on each foot, and up between them; the other way round when walking.
    return { run, onward, duty, phase, bounce: cos(PI * 4 * (phase - duty / 2)) };
  }

  return { feet, settle, update };
}
