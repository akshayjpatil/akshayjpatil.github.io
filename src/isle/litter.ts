/**
 * Leaves that come loose from the trees. Each one falls as a thin plate does: it
 * swings from side to side, sinks fastest while it is on edge, goes with the wind,
 * and lies where it lands until a gust or a boot lifts it. Those that land on
 * water drift. The sums need no page.
 */
import { clamp, mix, randomFrom } from '../jet/noise';
import { SEA } from '../lib/isle';
import type { Prop } from './land';
import { GALE, type WindAt } from './wind';

const MOST = 340;
/** Leaves stay within this many metres of the soldier. */
const AROUND = 30;
/** How many a tree has shed before anyone comes. */
const EACH = 16;
const GRAVITY = 9.81;
/** Metres a second at which a leaf falls flat in still air. */
const SINKING = 1.15;
/** Seconds that one lies before it is gone, and in which it shrinks away. */
const LIES = 15;
const FADES = 1.5;

/** The colours that the trees lose, and where their crowns are for a size of 1: from how high, to how high, and how wide. */
const TREES = {
  oak: { colours: [0xa9641f, 0xc88a2c, 0x8f4d1c, 0x86973a], low: 2.8, high: 6.4, wide: 3.4, size: 0.17 },
  birch: { colours: [0xe8b53a, 0xd79a2e, 0xc7c04c], low: 2.6, high: 6.5, wide: 1.9, size: 0.125 },
} as const;
type Shedding = keyof typeof TREES;
const sheds = (kind: Prop['kind']): kind is Shedding => kind in TREES;

export interface Leaf {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** Which way it faces, how far it is through its swing, and how far it is tipped. */
  yaw: number;
  phase: number;
  tilt: number;
  size: number;
  colour: number;
  /** Seconds since it came to rest, or -1 in the air. */
  lain: number;
  /** How strong a wind it takes to lift it. */
  grip: number;
}

interface Place {
  props: readonly Prop[];
  heightAt(x: number, z: number): number;
}

/** What moves close by. */
export interface Passer {
  x: number;
  z: number;
  vx: number;
  vz: number;
}

export function createLitter({ props, heightAt }: Place, windAt: WindAt) {
  const random = randomFrom(83);
  const trees = props.filter(({ kind }) => sheds(kind));
  const leaves: Leaf[] = [];
  let due = 0;
  let near: Prop[] = [];
  let sorted = { x: Infinity, z: Infinity };

  /** One of the trees near by, mostly one that is close enough for its leaves to be seen. */
  const choose = (x: number, z: number) => {
    const far = (tree: Prop) => Math.hypot(tree.x - x, tree.z - z);
    return [0, 1, 2].map(() => near[Math.floor(random() * near.length)]).reduce((a, b) => (far(b) < far(a) ? b : a));
  };

  const shed = (tree: Prop, seconds: number, fallen: boolean) => {
    const { colours, low, high, wide, size } = TREES[tree.kind as Shedding];
    const angle = random() * Math.PI * 2;
    // More of those on the ground lie downwind.
    const far = Math.sqrt(random()) * wide * tree.scale * (fallen ? 1.7 : 0.95);
    const wind = fallen ? windAt(tree.x, tree.z, seconds) : { x: 0, z: 0 };
    const x = tree.x + Math.cos(angle) * far + wind.x * 2.5;
    const z = tree.z + Math.sin(angle) * far + wind.z * 2.5;
    const ground = heightAt(x, z);
    const y = fallen ? Math.max(ground, SEA) : Math.max(tree.y + mix(low, high, random()) * tree.scale, ground + 0.5);
    leaves.push({
      x, y, z, vx: 0, vy: 0, vz: 0,
      yaw: random() * 7,
      phase: random() * 7,
      tilt: 0,
      size: size * (0.75 + random() * 0.5),
      colour: colours[Math.floor(random() * colours.length)],
      lain: fallen ? random() * LIES * 0.6 : -1,
      grip: 0.62 + random() * 0.7,
    });
  };

  return {
    leaves,
    /** How large it is drawn, for one that has lain long shrinks away. */
    sizeOf: ({ size, lain }: Leaf) => size * clamp((LIES - lain) / FADES, 0, 1),
    update(dt: number, seconds: number, passer: Passer) {
      if (Math.hypot(passer.x - sorted.x, passer.z - sorted.z) > 8) {
        sorted = { x: passer.x, z: passer.z };
        const before = new Set(near);
        near = trees.filter(({ x, z }) => Math.hypot(x - passer.x, z - passer.z) < AROUND);
        // A tree that comes near has shed some leaves already.
        for (const tree of near) {
          if (before.has(tree)) continue;
          for (let i = 0; i < EACH && leaves.length < MOST * 0.7; i++) shed(tree, seconds, i % 3 > 0);
        }
      }
      if (!dt) return;
      if (near.length) {
        // A gust brings down many at once.
        const tree = choose(passer.x, passer.z);
        const { strength } = windAt(tree.x, tree.z, seconds);
        due = Math.min(due + dt * (8 + strength ** 3 * 30), 4);
        for (; due >= 1; due--) if (leaves.length < MOST) shed(tree, seconds, false);
      }
      const running = Math.hypot(passer.vx, passer.vz);
      for (const leaf of leaves) {
        const ground = heightAt(leaf.x, leaf.z);
        const floor = Math.max(ground, SEA);
        const wind = windAt(leaf.x, leaf.z, seconds);
        if (leaf.lain >= 0) {
          leaf.lain += dt;
          if (ground < SEA) {
            // It floats, and the wind draws it along slowly.
            leaf.x += wind.x * 0.45 * dt;
            leaf.z += wind.z * 0.45 * dt;
            leaf.y = SEA + 0.03;
            leaf.yaw += dt * 0.25 * wind.strength;
            continue;
          }
          const [aside, ahead] = [leaf.x - passer.x, leaf.z - passer.z];
          const kicked = running > 2 && Math.hypot(aside, ahead) < 0.7;
          if (!kicked && (wind.strength < leaf.grip || random() > dt * 3)) continue;
          leaf.lain = -1;
          leaf.vx = kicked ? passer.vx * 0.5 + aside * 2 : wind.x * 2;
          leaf.vz = kicked ? passer.vz * 0.5 + ahead * 2 : wind.z * 2;
          leaf.vy = kicked ? 1.6 + random() * 1.4 : 0.9 + random();
        }
        leaf.phase += dt * (3.4 + 0.02 / leaf.size) * (0.8 + wind.strength * 0.5);
        leaf.tilt = Math.sin(leaf.phase) * 0.95;
        leaf.yaw += dt * Math.cos(leaf.phase * 0.5) * 1.6;
        // The ground holds the wind back, so it is weaker low down.
        const up = leaf.y - floor;
        const share = 0.3 + 0.7 * clamp(up / 5, 0, 1);
        const glide = Math.cos(leaf.phase) * 1.05;
        const toX = wind.x * GALE * share * 0.4 + Math.cos(leaf.yaw) * glide;
        const toZ = wind.z * GALE * share * 0.4 + Math.sin(leaf.yaw) * glide;
        const toY = -SINKING * (0.62 + 0.75 * Math.sin(leaf.phase) ** 2) + (wind.strength - 0.5) * 0.5;
        // Air drag brings so light a thing to its settled speed almost at once.
        const settled = 1 - Math.exp((-GRAVITY / SINKING) * 0.7 * dt);
        leaf.vx += (toX - leaf.vx) * settled;
        leaf.vy += (toY - leaf.vy) * settled;
        leaf.vz += (toZ - leaf.vz) * settled;
        leaf.x += leaf.vx * dt;
        leaf.y += leaf.vy * dt;
        leaf.z += leaf.vz * dt;
        if (leaf.y <= Math.max(heightAt(leaf.x, leaf.z), SEA) + 0.02) {
          leaf.y = Math.max(heightAt(leaf.x, leaf.z), SEA) + 0.02;
          leaf.lain = 0;
          leaf.tilt *= 0.25;
        }
      }
      for (let i = leaves.length - 1; i >= 0; i--) {
        const { x, z, lain } = leaves[i];
        if (lain < LIES && Math.hypot(x - passer.x, z - passer.z) < AROUND * 1.5) continue;
        leaves[i] = leaves[leaves.length - 1];
        leaves.pop();
      }
    },
  };
}

export type Litter = ReturnType<typeof createLitter>;
export const MOST_LEAVES = MOST;
