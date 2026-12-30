/**
 * What disturbs the grass and the water: feet, creatures and blasts. Grass that
 * has been pushed over swings back past upright before it comes to rest, and
 * every step in water sends out a ring.
 */
import { Vector4, type Node } from 'three/webgpu';
import { exp, float, max, sin, smoothstep, uniformArray, vec2, vec3 } from 'three/tsl';
import { SEA, type Game, type GameEvent } from '../lib/isle';

/** How many steps are remembered, and how far apart they are. */
const STEPS = 8;
const APART = 0.75;
const CREATURES = 3;
const BLASTS = 2;
const RINGS = 6;
/** Seconds that a step is felt, a blast is felt, and a ring is seen. */
const STEP_SECONDS = 2.6;
const BLAST_SECONDS = 1.8;
const RING_SECONDS = 2.8;
/** Metres a second that a ring spreads. */
const RING_SPEED = 1.35;

/** How far a blade is still pushed over some seconds after: a spring that loses its swing. Below 0 it leans back. */
export const springBack = (seconds: number, quickness: number, swing: number) =>
  Math.exp(-quickness * seconds) * Math.cos(swing * seconds);

interface Mark {
  x: number;
  z: number;
  age: number;
  strength: number;
}

export function createTread(heightAt: (x: number, z: number) => number) {
  const makeSlots = (count: number) => Array.from({ length: count }, () => new Vector4(0, 0, 1, 0));
  /** Where, how far it reaches, and how strongly it pushes. */
  const pushes = makeSlots(1 + STEPS + CREATURES + BLASTS);
  /** Where, how old, and how high. */
  const rings = makeSlots(RINGS);
  const pushing = uniformArray<'vec4'>(pushes, 'vec4');
  const ringing = uniformArray<'vec4'>(rings, 'vec4');
  let steps: Mark[] = [];
  let blasts: Mark[] = [];
  let ripples: Mark[] = [];
  let sinceRing = 0;

  const older = (marks: Mark[], dt: number, most: number, count: number) => {
    for (const mark of marks) mark.age += dt;
    return marks.filter(({ age }) => age < most).slice(-count);
  };
  const ring = (x: number, z: number, strength: number) => ripples.push({ x, z, age: 0, strength });

  return {
    /** Which way a plant at `place` is pushed, as far as it is strong. */
    aside(place: Node<'vec2'>, all: boolean) {
      let sum: Node<'vec2'> = vec2(0, 0);
      for (let i = 0; i < (all ? pushes.length : 1); i++) {
        const push = pushing.element(i);
        const beside = place.sub(push.xy).toVar();
        const far = beside.length();
        sum = sum.add(beside.div(far.add(0.05)).mul(smoothstep(push.z, push.z.mul(0.2), far)).mul(push.w));
      }
      return sum;
    },
    /** The slope that the rings give the water at `place`, and how much they whiten it. */
    rings(place: Node<'vec2'>) {
      let slope: Node<'vec2'> = vec2(0, 0);
      let white: Node<'float'> = float(0);
      for (let i = 0; i < RINGS; i++) {
        const mark = ringing.element(i);
        const beside = place.sub(mark.xy).toVar();
        const far = max(beside.length(), 0.05).toVar();
        const from = far.sub(mark.z.mul(RING_SPEED)).toVar();
        const near = exp(from.mul(from).mul(-7)).mul(mark.w).mul(exp(mark.z.mul(-1.3)));
        slope = slope.add(beside.div(far).mul(sin(from.mul(13)).mul(near)));
        white = max(white, smoothstep(0.42, 0.7, near.mul(sin(from.mul(13).add(1.4)))));
      }
      return vec3(slope, white);
    },
    update(dt: number, game: Game | null, feet: { x: number; y: number; z: number }, events: readonly GameEvent[]) {
      const last = steps.at(-1);
      steps = older(steps, dt, STEP_SECONDS, STEPS);
      blasts = older(blasts, dt, BLAST_SECONDS, BLASTS);
      ripples = older(ripples, dt, RING_SECONDS, RINGS);
      if (dt && (!last || Math.hypot(last.x - feet.x, last.z - feet.z) > APART)) {
        steps.push({ x: feet.x, z: feet.z, age: 0, strength: 0.95 });
        if (steps.length > STEPS) steps.shift();
      }
      for (const event of events) {
        if (event.type !== 'burst') continue;
        const { x, z, kind } = event;
        if (heightAt(x, z) < SEA) ring(x, z, 1.5);
        else blasts.push({ x, z, age: 0, strength: kind === 'boulder' || kind === 'wave' ? 1.6 : 0.8 });
      }
      sinceRing += dt;
      const speed = game ? Math.hypot(game.soldier.vx, game.soldier.vz) : 0;
      if (feet.y < SEA - 0.04 && sinceRing > (speed > 0.5 ? 0.3 : 1.3)) {
        sinceRing = 0;
        ring(feet.x, feet.z, speed > 0.5 ? 1 : 0.4);
      }

      for (const slot of pushes) slot.w = 0;
      let next = 0;
      pushes[next++].set(feet.x, feet.z, 1.05, 1);
      for (const { x, z, age, strength } of steps) pushes[next++].set(x, z, 0.95, strength * springBack(age, 1.5, 3.6));
      next = 1 + STEPS;
      const close = (game?.foes ?? [])
        .filter(({ kind, state }) => kind !== 'lantern' && state !== 'felled')
        .map((foe) => ({ ...foe, far: Math.hypot(foe.x - feet.x, foe.z - feet.z) }))
        .filter(({ far }) => far < 26)
        .sort((a, b) => a.far - b.far)
        .slice(0, CREATURES);
      for (const { x, z, kind } of close) pushes[next++].set(x, z, kind === 'bramble' ? 1.1 : 2, 1);
      next = 1 + STEPS + CREATURES;
      for (const { x, z, age, strength } of blasts.slice(-BLASTS)) {
        pushes[next++].set(x, z, 2 + age * 5, strength * springBack(age, 2.8, 8));
      }
      rings.forEach((slot, i) => {
        const mark = ripples.at(-1 - i);
        if (mark) slot.set(mark.x, mark.z, mark.age, mark.strength);
        else slot.set(0, 0, 1, 0);
      });
    },
    clear() {
      steps = [];
      blasts = [];
      ripples = [];
    },
  };
}

export type Tread = ReturnType<typeof createTread>;
