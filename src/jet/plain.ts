/**
 * The same world for a computer without a graphics card, whose processor has to
 * do the drawing. Colour, light and mist are worked out for each corner instead
 * of each pixel, and nothing casts a shadow.
 */
import { FrontSide, MeshBasicNodeMaterial, type Material, type Node, type Side } from 'three/webgpu';
import {
  attribute,
  cameraPosition,
  dot,
  max,
  mix,
  normalize,
  normalWorldGeometry,
  positionWorld,
  pow,
  smoothstep,
  varying,
  vec3,
  vec4,
} from 'three/tsl';
import type { Air } from './air';
import { SKYLIGHT, SUNLIGHT } from './land';

type Colour = Node<'vec3'>;

/** The plain stand-in for each material that has one. */
const stands = new WeakMap<Material, Material>();

export const setPlain = (material: Material, plain: Material) => void stands.set(material, plain);
export const plainOf = (material: Material) => stands.get(material) ?? material;

const lookFrom = () => normalize(positionWorld.sub(cameraPosition));

/** Lights a colour by the sun and the sky, and fades it into the mist. */
export function plainMaterial(
  air: Air,
  colour: Colour,
  options: { sunlit?: Node<'float'>; normal?: Colour; position?: Colour; glow?: Colour; side?: Side } = {},
) {
  const material = new MeshBasicNodeMaterial({ fog: false, side: options.side ?? FrontSide });
  const facing = max(dot(normalize(options.normal ?? normalWorldGeometry), air.sun), 0);
  const sunshine = vec3(...SUNLIGHT).mul(options.sunlit ? facing.mul(options.sunlit) : facing);
  const lit = colour.mul(sunshine.add(vec3(...SKYLIGHT)));
  const seen = options.glow ? lit.add(options.glow) : lit;
  if (options.position) material.positionNode = options.position;
  material.colorNode = varying(mix(air.mist(lookFrom()), seen, air.clearness(positionWorld)));
  return material;
}

export function plainLand(air: Air) {
  const cover = attribute<'vec4'>('cover', 'vec4');
  // The shares of rock, forest, snow and beach, as the lake's map of the valley mixes them.
  let colour: Colour = mix(vec3(0.17, 0.17, 0.06), vec3(0.3, 0.25, 0.17), cover.w);
  colour = mix(colour, vec3(0.21, 0.19, 0.17), cover.y);
  colour = mix(colour, vec3(0.034, 0.06, 0.03), cover.x);
  colour = mix(colour, vec3(0.72, 0.76, 0.84), cover.z);
  return plainMaterial(air, colour, { sunlit: attribute<'float'>('sunlit', 'float') });
}

export function plainWater(air: Air) {
  const material = new MeshBasicNodeMaterial({ fog: false, transparent: true });
  const { patterns, clock } = air;
  const deep = attribute<'float'>('deep', 'float');
  const depths = mix(vec3(0.17, 0.185, 0.12), vec3(0.012, 0.062, 0.072), smoothstep(0, 5, deep));
  const ripples = patterns.sample(positionWorld.xz.div(90).add(clock.mul(0.012))).g;
  // More of the sky shows the flatter it is looked at, and ripples break it up.
  const shine = varying(pow(lookFrom().y.abs().oneMinus(), 5));
  const mirrored = varying(air.mist(lookFrom()));
  const sun = varying(pow(max(dot(lookFrom().mul(vec3(1, -1, 1)), air.sun), 0), 40));
  const glitter = vec3(1, 0.8, 0.52).mul(sun).mul(smoothstep(0.45, 0.65, ripples)).mul(1.5);
  material.colorNode = vec4(
    mix(varying(depths), mirrored, shine.mul(ripples.add(0.4)).clamp(0, 1)).add(glitter),
    varying(smoothstep(0.02, 1.1, deep)),
  );
  return material;
}
