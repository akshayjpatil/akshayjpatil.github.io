/**
 * The wind over the island. Gusts travel across it, so the grass bows first, then
 * the tree behind it, then the water beyond. These are the numbers. `air.ts` has
 * the same sums for the graphics card. Needs neither a page nor three.js.
 */
import { NOISE_SIZE, type Patterns } from '../jet/patterns';
import { smooth } from '../jet/noise';

/** The way that it mostly blows, over the ground. */
export const HEADING = { x: 0.8535, z: 0.5211 };
/** Metres a second that gusts travel. */
export const GUST_SPEED = 7.5;
/** How long a gust is, along the wind and across it, and the smaller ones that ride on it. */
export const GUST = { long: 105, wide: 170, small: 41 };
/** The eddies that turn it aside: how large they are, and by how much, in radians. */
export const EDDY = { size: 58, turn: 2.2 };
/** The strength of a lull, on a scale on which 1 is the height of a gust. */
export const LULL = 0.2;
/** Metres a second at the height of a gust, well above the ground. */
export const GALE = 7;

export interface Breeze {
  /** The way it pushes, as long as it is strong. */
  x: number;
  z: number;
  /** From `LULL` to 1. */
  strength: number;
}

/** Reads the wind anywhere, at any time in seconds. */
export function windOf(patterns: Patterns) {
  const size = NOISE_SIZE;
  /** One channel of the pattern as a graphics card reads it: blended, and repeating. */
  const read = (u: number, v: number, channel: number) => {
    const [x, y] = [u * size - 0.5, v * size - 0.5];
    const [left, top] = [Math.floor(x), Math.floor(y)];
    const [fx, fy] = [x - left, y - top];
    const at = (cx: number, cy: number) =>
      patterns[((((top + cy) % size) + size) % size * size + (((left + cx) % size) + size) % size) * 4 + channel] / 255;
    return (at(0, 0) * (1 - fx) + at(1, 0) * fx) * (1 - fy) + (at(0, 1) * (1 - fx) + at(1, 1) * fx) * fy;
  };
  return (x: number, z: number, seconds: number): Breeze => {
    const along = x * HEADING.x + z * HEADING.z - seconds * GUST_SPEED;
    const across = z * HEADING.x - x * HEADING.z;
    const front = read(along / GUST.long, across / GUST.wide, 0) * 0.68 + read(along / GUST.small, across / GUST.small, 0) * 0.32;
    const strength = LULL + (1 - LULL) * smooth(0.38, 0.66, front);
    const turn = (read(along / EDDY.size, across / EDDY.size, 1) - 0.5) * EDDY.turn;
    const [cos, sin] = [Math.cos(turn) * strength, Math.sin(turn) * strength];
    return { x: HEADING.x * cos - HEADING.z * sin, z: HEADING.z * cos + HEADING.x * sin, strength };
  };
}

export type WindAt = ReturnType<typeof windOf>;
