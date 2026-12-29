/** What only the last stage has: a river of lava, and stars. */
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Mesh,
  MeshBasicNodeMaterial,
} from 'three/webgpu';
import {
  attribute,
  cameraPosition,
  dot,
  exp,
  float,
  floor,
  Fn,
  fract,
  max,
  min,
  mix,
  mod,
  normalize,
  positionWorld,
  pow,
  sin,
  smoothstep,
  varying,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import type { Node } from 'three/webgpu';
import type { Air } from './air';
import { LOOP } from './land';
import { randomFrom } from './noise';
import { setPlain } from './plain';

/** Metres a second that the crust drifts down the river. */
const DRIFT = 7;
/** Metres across a plate of the crust. */
const PLATE = 16;

/** From black through red and orange to yellow. */
const heatColour = (heat: Node<'float'>) =>
  vec3(2.4, 0.22, 0.012).mul(heat).add(vec3(2.9, 0.95, 0.055).mul(pow(heat, 3)));

/** A dark crust in plates that drift, with fire in the cracks between them. */
export function createRiver(air: Air) {
  const { patterns, clock, look, mist, clearness, inCloud } = air;
  const deep = attribute<'float'>('deep', 'float');
  const ray = positionWorld.sub(cameraPosition);
  const place = positionWorld.xz;
  const flow = vec2(0, clock.mul(-DRIFT));
  /** 1 in a crack, and less the farther from it. */
  const crack = (off: Node<'float'>, wide: Node<'float'> | number) =>
    smoothstep(0, 1, off.div(wide)).oneMinus();

  /**
   * How far a place is from the nearest seam between two plates, where 1 is the
   * width of a plate. Each plate is all that lies nearest to its own middle.
   */
  const seam = Fn(([at]: [Node<'vec2'>]) => {
    const cell = floor(at).toVar();
    const inside = at.sub(cell).toVar();
    const first = float(9).toVar();
    const second = float(9).toVar();
    for (const x of [-1, 0, 1]) {
      for (const y of [-1, 0, 1]) {
        const corner = vec2(x, y);
        const id = cell.add(corner);
        // The valley comes round again after a whole number of plates.
        const mixed = vec2(id.x, mod(id.y, LOOP / PLATE));
        const luck = fract(sin(vec2(dot(mixed, vec2(12.7, 31.1)), dot(mixed, vec2(26.9, 18.3)))).mul(4375.5));
        const far = corner.add(luck).sub(inside).length().toVar();
        second.assign(min(second, max(first, far)));
        first.assign(min(first, far));
      }
    }
    return second.sub(first);
  });

  const material = new MeshBasicNodeMaterial({ transparent: true });
  material.colorNode = Fn(() => {
    const drifting = place.add(flow).toVar();
    const bend = patterns.sample(drifting.div(64)).toVar();
    const bent = drifting.add(bend.zw.sub(0.5).mul(9)).add(bend.xy.sub(0.5).mul(9)).toVar();
    // In some reaches the crust is thick and in others it has hardly begun to set.
    const open = smoothstep(0.42, 0.66, patterns.sample(place.add(flow.mul(0.6)).div(512)).r).toVar();
    open.mulAssign(smoothstep(0.5, 4, deep));
    const grit = patterns.sample(bent.div(32)).toVar();
    const off = seam(bent.div(vec2(PLATE, PLATE * 1.6))).toVar();
    const heat = crack(off, mix(float(0.06), 0.17, open)).toVar();
    // Finer cracks across the plates.
    heat.assign(max(heat, crack(grit.r.sub(0.5).abs(), 0.02).mul(open.mul(0.35).add(0.08))));
    heat.mulAssign(grit.g.mul(0.9).add(0.45));
    // Where the river meets its banks it tears the crust.
    const edge = smoothstep(1.6, 0.2, deep.add(grit.g.sub(0.5).mul(2.4)));
    heat.assign(max(heat, edge.mul(0.5)));
    // Next to a crack the fire shows through.
    const dull = crack(off, 0.55).mul(open.mul(0.16).add(0.07));
    const crust = look.stonesLight.mul(grit.r).mul(0.6).mul(grit.z.sub(0.5).mul(3).add(1).max(0));
    const shine = pow(normalize(ray).y.abs().oneMinus(), 6).mul(0.3);
    return crust
      .add(heatColour(heat.add(dull)))
      .add(mist(normalize(ray)).mul(shine));
  })();
  material.opacityNode = smoothstep(0, 0.25, deep);

  const plain = new MeshBasicNodeMaterial({ fog: false, transparent: true });
  const plates = patterns.sample(place.add(flow).div(256)).r;
  const pieces = patterns.sample(place.add(flow).div(256)).g;
  const hot = max(crack(plates.sub(0.5).abs(), 0.022), crack(pieces.sub(0.5).abs(), 0.03).mul(0.6)).add(varying(smoothstep(3, 0.5, deep).mul(0.4)));
  const seen = mix(
    varying(mist(normalize(ray))),
    heatColour(hot).add(vec3(0.05, 0.02, 0.016)),
    varying(clearness(positionWorld)),
  );
  plain.colorNode = vec4(inCloud(seen, varying(ray.length())), varying(smoothstep(0, 0.4, deep)));
  setPlain(material, plain);
  return material;
}

/** Small lights on the dome of the sky, drawn after it and behind everything else. */
export function createStars({ dome, cloud, clock }: Air) {
  const random = randomFrom(3);
  const points: number[] = [];
  const lights: number[] = [];
  for (let i = 0; i < 700; i++) {
    const angle = random() * Math.PI * 2;
    const up = 0.04 + 0.7 * random();
    const level = Math.sqrt(1 - up * up);
    const [x, y, z] = [Math.cos(angle) * level, up, Math.sin(angle) * level];
    const size = 0.0013 + 0.0018 * random() ** 4;
    const light = (0.4 + 2.4 * random() ** 4) * Math.min(1, (up - 0.04) * 6);
    const warm = random();
    const [right, above] = [
      [-Math.sin(angle), 0, Math.cos(angle)],
      [-Math.cos(angle) * up, level, -Math.sin(angle) * up],
    ];
    for (const [a, b] of [[-1, 0], [0, -1], [0, 1], [0, 1], [0, -1], [1, 0]]) {
      points.push(...[x, y, z].map((v, axis) => v + (right[axis] * a + above[axis] * b) * size));
      lights.push(light * (0.75 + warm * 0.25), light * 0.85, light * (1 - warm * 0.35), i);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(points), 3));
  geometry.setAttribute('light', new BufferAttribute(new Float32Array(lights), 4));
  const material = new MeshBasicNodeMaterial({
    transparent: true,
    blending: AdditiveBlending,
    depthWrite: false,
    fog: false,
    side: 2,
  });
  material.vertexNode = (dome.material as MeshBasicNodeMaterial).vertexNode;
  const light = attribute<'vec4'>('light', 'vec4');
  const twinkle = sin(clock.mul(2.2).add(light.w)).mul(0.25).add(0.85);
  material.colorNode = varying(light.xyz.mul(twinkle).mul(exp(cloud.thickness.mul(-6000))));
  const stars = new Mesh(geometry, material);
  stars.frustumCulled = false;
  stars.renderOrder = 11;
  return stars;
}
