/**
 * What a camera adds to the finished picture: a glow around what is very
 * bright, a little more colour and contrast, and darker corners.
 */
import { RenderPipeline, type Camera, type Scene, type WebGPURenderer } from 'three/webgpu';
import { float, luminance, mix, pass, renderOutput, smoothstep, uniform, uv, vec3, vec4 } from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';

/** How strong each part is. A stage by night wants other values than one by day. */
export const LOOK = {
  glow: uniform(0.22),
  /** Light has to be brighter than this to glow. The daytime sky is not. */
  glowFrom: uniform(2.6),
  contrast: uniform(0.14),
  /** 1 leaves the colours as they are. */
  colour: uniform(1.1),
  corners: uniform(0.16),
};
/** The blur is worked out on a picture this much smaller. */
const GLOW_SCALE = 0.35;

export type Post = Awaited<ReturnType<typeof createPost>>;

/** Gets everything ready before it is first used, so that no frame is late. */
export async function createPost(renderer: WebGPURenderer, scene: Scene, camera: Camera, look = LOOK) {
  const picture = pass(scene, camera);
  const colour = picture.getTextureNode();
  const glow = bloom(colour);
  glow.strength = look.glow;
  glow.threshold = look.glowFrom;
  glow.radius.value = 0.45;
  glow.setResolutionScale(GLOW_SCALE);

  const pipeline = new RenderPipeline(renderer);
  // The colours are graded as they will be seen, after the tone mapping.
  pipeline.outputColorTransform = false;
  const seen = renderOutput(colour.add(glow)).rgb.clamp(0, 1).toVar();
  const curved = seen.mul(seen).mul(float(3).sub(seen.mul(2)));
  const deeper = mix(seen, curved, look.contrast).toVar();
  const richer = mix(vec3(luminance(deeper)), deeper, look.colour);
  const corner = smoothstep(0.35, 0.95, uv().sub(0.5).length().mul(1.4));
  pipeline.outputNode = vec4(richer.mul(corner.mul(look.corners).oneMinus()), 1);

  const prepare = () => picture.compileAsync(renderer);
  await prepare();
  return {
    renderer,
    /** Gets whatever can be seen in the scene ready to be drawn. */
    prepare,
    render: () => pipeline.render(),
    close() {
      pipeline.dispose();
      glow.dispose();
      picture.dispose();
    },
  };
}
