/** What everyone in the cast moves by: places with a turn, and limbs of two bones that reach for something. */
import { Quaternion, Vector3 } from 'three/webgpu';
import { clamp } from '../jet/noise';

const { abs, exp, PI, max, sqrt } = Math;
const FULL = PI * 2;

export const wrap = (angle: number) => angle - FULL * Math.round(angle / FULL);
/** How much of the way to go in `dt` when closing in at `rate`. */
export const toward = (rate: number, dt: number) => 1 - exp(-rate * dt);
export const fract = (value: number) => value - Math.floor(value);
export const [X, Y, Z] = [new Vector3(1, 0, 0), new Vector3(0, 1, 0), new Vector3(0, 0, 1)];

/** A place and a turn. */
export class Frame {
  readonly at = new Vector3();
  readonly turn = new Quaternion();

  /** As it is, on something else that has moved. */
  on(other: Frame, at: Vector3, turn: Quaternion, scale = 1) {
    this.at.copy(at).multiplyScalar(scale).applyQuaternion(other.turn).add(other.at);
    this.turn.copy(other.turn).multiply(turn);
    return this;
  }

  copy(other: Frame) {
    this.at.copy(other.at);
    this.turn.copy(other.turn);
    return this;
  }

  toward(other: Frame, share: number) {
    this.at.lerp(other.at, share);
    this.turn.slerp(other.turn, share);
    return this;
  }
}

const spare = Array.from({ length: 7 }, () => new Vector3());
const part = new Quaternion();
/** Turns about y, then x, then z, each seen from the last. */
export const facing = (into: Quaternion, yaw: number, pitch = 0, roll = 0) =>
  into.setFromAxisAngle(Y, yaw).multiply(part.setFromAxisAngle(X, pitch)).multiply(part.setFromAxisAngle(Z, roll));
/** The turn whose y is `up` and whose x lies nearest to `right`. */
export function squared(into: Quaternion, up: Vector3, right: Vector3) {
  const [x, y, z] = [spare[0], spare[1].copy(up).normalize(), spare[2]];
  z.crossVectors(right, y).normalize();
  x.crossVectors(y, z);
  // Shepperd's way, from the three columns.
  const trace = x.x + y.y + z.z;
  if (trace > 0) {
    const s = sqrt(trace + 1) * 2;
    into.set((y.z - z.y) / s, (z.x - x.z) / s, (x.y - y.x) / s, s / 4);
  } else if (x.x > y.y && x.x > z.z) {
    const s = sqrt(1 + x.x - y.y - z.z) * 2;
    into.set(s / 4, (y.x + x.y) / s, (z.x + x.z) / s, (y.z - z.y) / s);
  } else if (y.y > z.z) {
    const s = sqrt(1 + y.y - x.x - z.z) * 2;
    into.set((y.x + x.y) / s, s / 4, (z.y + y.z) / s, (z.x - x.z) / s);
  } else {
    const s = sqrt(1 + z.z - x.x - y.y) * 2;
    into.set((z.x + x.z) / s, (z.y + y.z) / s, s / 4, (x.y - y.x) / s);
  }
  return into;
}

/** Which way the last `bend` reached. */
export const way = new Vector3();

/**
 * Two bones that reach from where the first one is to `target`, and bend toward
 * `pole`. A leg bends forward and an arm backward, which `front` says. Gives
 * back by how much they fall short.
 */
export function bend(
  first: Frame,
  second: Frame,
  target: Vector3,
  long: readonly [number, number],
  pole: Vector3,
  front: 1 | -1,
) {
  const [side, up, right, end] = spare.slice(3);
  way.subVectors(target, first.at);
  const far = way.length();
  const most = (long[0] + long[1]) * 0.997;
  const near = clamp(far, abs(long[0] - long[1]) + 0.02, most);
  way.divideScalar(far || 1);
  side.copy(pole).addScaledVector(way, -pole.dot(way)).normalize();
  const reached = (long[0] ** 2 - long[1] ** 2 + near ** 2) / (2 * near);
  const out = sqrt(max(long[0] ** 2 - reached ** 2, 0));
  second.at.copy(first.at).addScaledVector(way, reached).addScaledVector(side, out);
  right.crossVectors(way, side).multiplyScalar(front);
  squared(first.turn, up.subVectors(first.at, second.at), right);
  end.copy(first.at).addScaledVector(way, near);
  squared(second.turn, up.subVectors(second.at, end), right);
  return max(far - most, 0);
}
