/** The fine things that are seen from nearby: bumps in stone and earth, grain, and light that plays on the sea bed. */
import type { Node } from 'three/webgpu';
import { abs, cameraPosition, mix, normalize, positionWorld, smoothstep, vec2, vec3 } from 'three/tsl';
import type { Air } from './air';

/** 1 close to the eye, and 0 from `far` metres on, where bumps would only flicker. */
export const nearby = (far: number) => smoothstep(far, far * 0.2, positionWorld.sub(cameraPosition).length());

/** Two sizes of bump at a place in a picture, right and up. */
const bumps = ({ patterns }: Air, at: Node<'vec2'>) =>
  patterns.sample(at).ba.sub(0.5).add(patterns.sample(at.mul(3.7)).ba.sub(0.5).mul(0.6));

/**
 * What bumps add to the way that a surface faces, at a place in metres. Level
 * ground takes them from above, and a wall from whichever side it faces most.
 */
export function reliefOf(air: Air, normal: Node<'vec3'>, place: Node<'vec3'>, metres: number) {
  const at = place.div(metres);
  const steep = smoothstep(0.86, 0.6, normal.y.abs());
  const side = normalize(vec3(normal.z, 0, normal.x.negate()).add(vec3(1e-4, 0, 0)));
  const lying = bumps(air, at.xz);
  // Rock breaks in ledges: broad, wider than they are high, and with a little of the small bumps on top.
  const upright = (along: Node<'float'>) => {
    const face = vec2(along.mul(0.55), at.y);
    const ledges = air.patterns.sample(face).ba.sub(0.5);
    return ledges.add(air.patterns.sample(face.mul(2.9)).ba.sub(0.5).mul(0.35).mul(nearby(30)));
  };
  const standing = mix(upright(at.x), upright(at.z), smoothstep(0.35, 0.65, normal.x.mul(normal.x).div(normal.xz.dot(normal.xz).add(1e-4))));
  return vec3(lying.x, 0, lying.y).mul(steep.oneMinus()).add(side.mul(standing.x).add(vec3(0, standing.y, 0)).mul(steep));
}

/** The net of light that waves throw on what lies under them. */
export function caustics({ patterns, clock }: Air, place: Node<'vec2'>) {
  const one = patterns.sample(place.div(7.5).add(vec2(clock.mul(0.021), clock.mul(0.013)))).g;
  const other = patterns.sample(place.div(6.3).sub(vec2(clock.mul(0.017), clock.mul(0.023))).add(0.37)).g;
  return smoothstep(0.075, 0, abs(one.sub(other)));
}
