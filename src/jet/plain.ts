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
  exp,
  max,
  mix,
  normalize,
  normalWorldGeometry,
  positionWorld,
  pow,
  sin,
  smoothstep,
  varying,
  vec3,
  vec4,
} from 'three/tsl';
import type { Air } from './air';

type Colour = Node<'vec3'>;

/** The plain stand-in for each material that has one. */
const stands = new WeakMap<Material, Material>();

export const setPlain = (material: Material, plain: Material) => void stands.set(material, plain);
export const plainOf = (material: Material) => stands.get(material) ?? material;

const lookFrom = () => normalize(positionWorld.sub(cameraPosition));

const farOff = () => positionWorld.sub(cameraPosition).length();

/** Lights a colour by the sun and the sky, and fades it into the mist. */
export function plainMaterial(
  air: Air,
  colour: Colour,
  options: { sunlit?: Node<'float'>; normal?: Colour; position?: Colour; glow?: Colour; side?: Side } = {},
) {
  const material = new MeshBasicNodeMaterial({ fog: false, side: options.side ?? FrontSide });
  const facing = max(dot(normalize(options.normal ?? normalWorldGeometry), air.sun), 0);
  const sunshine = air.look.sunlight.mul(options.sunlit ? facing.mul(options.sunlit) : facing);
  const lit = colour.mul(sunshine.add(air.look.skylight));
  const seen = options.glow ? lit.add(options.glow) : lit;
  if (options.position) material.positionNode = options.position;
  const misty = mix(air.mist(lookFrom()), seen, air.clearness(positionWorld));
  material.colorNode = varying(air.inCloud(misty, farOff()));
  return material;
}

export function plainLand(air: Air) {
  const cover = attribute<'vec4'>('cover', 'vec4');
  // The shares of rock, forest, snow and beach, as the lake's map of the valley mixes them.
  const { look } = air;
  let colour: Colour = mix(look.meadowPlain, look.beachAbove, cover.w);
  colour = mix(colour, look.rockAbove, cover.y);
  colour = mix(colour, look.forestPlain, cover.x);
  const { y: height } = positionWorld;
  colour = mix(colour, look.band, smoothstep(0, 0.6, sin(height.mul(0.1))).mul(cover.y).mul(look.bands));
  colour = colour.mul(look.riverLight.mul(exp(height.div(-6))).add(1));
  colour = mix(colour, look.snowAbove, cover.z);
  return plainMaterial(air, colour, { sunlit: attribute<'float'>('sunlit', 'float') });
}

export function plainWater(air: Air) {
  const material = new MeshBasicNodeMaterial({ fog: false, transparent: true });
  const { patterns, clock, look } = air;
  const deep = attribute<'float'>('deep', 'float');
  const depths = mix(look.shallows, look.depths, smoothstep(0, 5, deep));
  const ripples = patterns.sample(positionWorld.xz.div(90).add(clock.mul(0.012))).g;
  // More of the sky shows the flatter it is looked at, and ripples break it up.
  const shine = varying(pow(lookFrom().y.abs().oneMinus(), 5));
  const mirrored = varying(air.mist(lookFrom()));
  const sun = varying(pow(max(dot(lookFrom().mul(vec3(1, -1, 1)), air.sun), 0), 40));
  const glitter = look.glitter.mul(sun).mul(smoothstep(0.45, 0.65, ripples)).mul(1.5);
  const seen = mix(varying(depths), mirrored, shine.mul(ripples.add(0.4)).clamp(0, 1)).add(glitter);
  material.colorNode = vec4(
    air.inCloud(seen, varying(farOff())),
    varying(smoothstep(0.02, 1.1, deep)),
  );
  return material;
}
