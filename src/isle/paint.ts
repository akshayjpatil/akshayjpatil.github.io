/**
 * The one material that everything on the island is painted with: broad tones
 * with a soft edge between sun and shade, a warm rim, and shade that takes its
 * colour from the sky. Each has a plain stand-in for computers without a
 * graphics card, whose processor works light and haze out for each corner.
 */
import {
  FrontSide,
  LightingModel,
  MeshBasicNodeMaterial,
  NodeMaterial,
  type Node,
  type Side,
} from 'three/webgpu';
import {
  cameraPosition,
  cameraViewMatrix as viewOf,
  diffuseColor,
  dot,
  max,
  mix,
  normalize,
  normalView,
  normalWorld,
  normalWorldGeometry,
  positionViewDirection,
  positionWorld,
  pow,
  smoothstep,
  varying,
  vec3,
} from 'three/tsl';
import { setPlain } from '../jet/plain';
import type { Air } from './air';

export interface Paint {
  /** Linear, as `paintOf` gives it. May come from a texture, an attribute or `instanceColor`-like data. */
  colour: Node<'vec3'>;
  /** Where each corner goes, before the model matrix (`material.positionNode`). */
  position?: Node<'vec3'>;
  /** Which way the surface faces, in the world. Leaf cards use one that points out of the whole crown. */
  normal?: Node<'vec3'>;
  /** 0 to 1: how much of the drawing is there. Below a half it is cut out. */
  cutout?: Node<'float'>;
  /** Light of its own, added on top. Above about 2.6 it glows. */
  glow?: Node<'vec3'>;
  /** How dark the hollows are: 1 is open. It dims the shade only. */
  hollow?: Node<'float'>;
  /** How soft the edge between sun and shade is. 0.08 is crisp, 0.5 is round. */
  soft?: number;
  /** How much sun comes through from behind, as in leaves and grass. */
  through?: number;
  /** The lit edge against the background. */
  rim?: number;
  /** A small, hard highlight, as on metal and wet stone. */
  gloss?: number;
  /** Bumps, as what they add to the way that the surface faces. Left out of the plain stand-in, like `detail`. */
  relief?: Node<'vec3'>;
  /** Fine grain, which the colour is multiplied by. */
  detail?: Node<'vec3'>;
  side?: Side;
}

/** How much of the light falls off as it does on real things, and not in broad tones. */
const REAL = 0.5;

class PaintLight extends LightingModel {
  constructor(
    private readonly paint: Paint,
    private readonly air: Air,
  ) {
    super();
  }

  direct({ lightDirection, lightColor, reflectedLight }: Parameters<LightingModel['direct']>[0]) {
    const { soft = 0.12, through = 0, rim = 0.35, gloss = 0 } = this.paint;
    const direction = lightDirection as Node<'vec3'>;
    const light = (lightColor as Node<'vec3'>).mul(varying(this.air.sunshine(positionWorld.xz))).toVar();
    const facing = dot(normalView, direction).toVar();
    // Two broad tones, the second a little brighter where the sun strikes full on.
    const broad = smoothstep(-soft * 0.4, soft, facing).mul(0.82).add(smoothstep(0.45, 0.62, facing).mul(0.18));
    // Under them runs the light as it really falls off, which brings out the bumps.
    const tone = mix(broad, max(facing, 0).pow(0.85).mul(1.12), REAL);
    const behind = max(dot(positionViewDirection, direction).negate(), 0);
    const leak = pow(behind, 3).mul(through).add(through * 0.25);
    const edge = max(dot(normalView, positionViewDirection), 0).oneMinus();
    const rimmed = smoothstep(0.62, 0.8, edge).mul(smoothstep(-0.2, 0.5, facing)).mul(rim);
    const sunny = diffuseColor.rgb.mul(tone.add(leak.mul(tone.oneMinus().mul(0.7).add(0.3)))).add(
      mix(diffuseColor.rgb, vec3(1), 0.35).mul(rimmed),
    );
    (reflectedLight.directDiffuse as Node<'vec3'>).addAssign(sunny.mul(light));
    if (gloss) {
      const half = normalize(direction.add(positionViewDirection));
      const spot = smoothstep(0.86, 0.93, dot(normalView, half)).mul(gloss);
      (reflectedLight.directSpecular as Node<'vec3'>).addAssign(light.mul(spot));
    }
  }

  indirect() {}
}

class PaintMaterial extends NodeMaterial {
  /** The colour in the shade, and any light of its own. */
  emissiveNode: Node<'vec3'> | null = null;

  constructor(
    private readonly paint: Paint,
    private readonly air: Air,
  ) {
    super();
    this.lights = true;
  }

  setupLightingModel() {
    return new PaintLight(this.paint, this.air);
  }
}

export function createPaint(air: Air) {
  return (paint: Paint) => {
    const { colour, position, normal, cutout, glow, hollow, relief, detail, side = FrontSide } = paint;
    const material = new PaintMaterial(paint, air);
    const bumpy = relief ? normalize((normal ?? normalWorldGeometry).add(relief)) : normal;
    const shade = air.shade(bumpy ?? normalWorld);
    const fine = detail ? colour.mul(detail) : colour;
    const shaded = fine.mul(hollow ? shade.mul(hollow) : shade);
    material.side = side;
    material.colorNode = fine;
    material.emissiveNode = glow ? shaded.add(glow) : shaded;
    if (position) material.positionNode = position;
    if (bumpy) material.normalNode = bumpy.transformDirection(viewOf);
    if (cutout) {
      material.opacityNode = cutout;
      material.alphaTest = 0.5;
    }

    const plain = new MeshBasicNodeMaterial({ fog: false, side });
    const facing = normalize(normal ?? normalWorldGeometry);
    const sunlit = smoothstep(-0.05, 0.4, dot(facing, air.sun)).mul(air.look.sunlight);
    let seen: Node<'vec3'> = colour.mul(sunlit.add(air.shade(facing)));
    if (glow) seen = seen.add(glow);
    if (position) plain.positionNode = position;
    if (cutout) {
      plain.opacityNode = cutout;
      plain.alphaTest = 0.5;
    }
    plain.colorNode = varying(
      mix(air.haze(normalize(positionWorld.sub(cameraPosition))), seen, air.clearness(positionWorld)),
    );
    setPlain(material, plain);
    return material;
  };
}

export type Painter = ReturnType<typeof createPaint>;
