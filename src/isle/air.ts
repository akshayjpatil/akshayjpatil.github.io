/**
 * The light, the sky and the haze of the island. Far things fade into exactly
 * the colour of the sky behind them, because both ask here.
 */
import {
  BackSide,
  Color,
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  MeshBasicNodeMaterial,
  RepeatWrapping,
  SphereGeometry,
  Vector3,
  type Node,
} from 'three/webgpu';
import {
  cameraPosition,
  cameraProjectionMatrix,
  cos,
  dot,
  exp,
  Fn,
  max,
  mix,
  modelViewMatrix,
  normalize,
  output,
  positionLocal,
  positionWorld,
  pow,
  sin,
  smoothstep,
  texture,
  uniform,
  varying,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import { NOISE_SIZE, type Patterns } from '../jet/patterns';
import { setPlain } from '../jet/plain';
import { EDDY, GUST, GUST_SPEED, HEADING, LULL, windOf } from './wind';

/** A colour as it is written in a paint box, for use in a material. */
export const paintOf = (hex: number) => {
  const { r, g, b } = new Color(hex);
  return vec3(r, g, b);
};

const colour = (hex: number, strength = 1) => {
  const { r, g, b } = new Color(hex);
  return uniform(new Vector3(r, g, b).multiplyScalar(strength));
};

/** Where the sun is: a clear late afternoon, with long but not lying shadows. */
export const SUN = new Vector3(-0.8, 0.52, -0.06).normalize();

export function createAir(data: Patterns) {
  const pattern = new DataTexture(data, NOISE_SIZE, NOISE_SIZE);
  pattern.wrapS = pattern.wrapT = RepeatWrapping;
  pattern.magFilter = LinearFilter;
  pattern.minFilter = LinearMipmapLinearFilter;
  pattern.generateMipmaps = true;
  pattern.anisotropy = 4;
  pattern.needsUpdate = true;
  /** Broad noise in red, fine noise in green, the slopes of a bumpy surface in blue and alpha. */
  const patterns = texture(pattern);
  /** Seconds that the world has been moving. It stands still when the game does. */
  const clock = uniform(0);
  const sun = uniform(SUN.clone());
  const look = {
    /** What the sun gives, and what the open sky and the grass give to the shade. */
    sunlight: colour(0xffe3b0, 2.35),
    skylight: colour(0xa9c2ee, 1.32),
    bounce: colour(0xb4b48c, 0.72),
    zenith: colour(0x2f7fcb),
    upper: colour(0x74bbe6),
    horizon: colour(0xd8ecdf),
    /** The haze toward the sun, and away from it. */
    hazeSun: colour(0xf6e6cc, 0.98),
    hazeAway: colour(0xa9d2ea),
    glow: colour(0xffd9a0),
    cloudLight: colour(0xfffaf0, 1.5),
    cloudShade: colour(0xb4cbe6),
    peaks: colour(0x5f93c4),
  };
  const sunFlat = normalize(sun.xz);
  /** The way that the wind blows, and across it. */
  const ahead = vec2(HEADING.x, HEADING.z);
  const across = vec2(-HEADING.z, HEADING.x);

  /** The colour of the air along a ray, which far things fade into. */
  const haze = Fn(([ray]: [Node<'vec3'>]) => {
    const level = normalize(ray.xz.add(vec2(1e-5, 0)));
    const toward = max(dot(level, sunFlat), 0);
    const near = max(dot(ray, sun), 0);
    return mix(look.hazeAway, look.hazeSun, pow(toward, 3)).add(look.glow.mul(pow(near, 14).mul(0.25)));
  });

  const sky = Fn(([direction]: [Node<'vec3'>]) => {
    const ray = normalize(direction).toVar();
    const up = max(ray.y, 0).toVar();
    const seen = mix(look.horizon, look.upper, smoothstep(0, 0.28, up)).toVar();
    seen.assign(mix(seen, look.zenith, smoothstep(0.18, 0.85, up)));
    const near = max(dot(ray, sun), 0).toVar();
    seen.addAssign(look.glow.mul(pow(near, 8).mul(0.18).add(pow(near, 60).mul(0.35)).add(pow(near, 900).mul(6))));

    // Heaped clouds with few, broad tones, as if laid on with a flat brush.
    const plane = ray.xz.div(up.add(0.16)).toVar();
    const at = plane.mul(0.085).sub(ahead.mul(clock.mul(0.0014))).add(vec2(0.31, 0.12)).toVar();
    const heap = (place: Node<'vec2'>) =>
      patterns.sample(place).r.mul(0.7).add(patterns.sample(place.mul(2.7)).g.mul(0.22)).add(patterns.sample(place.mul(7.3)).g.mul(0.08));
    const here = heap(at).toVar();
    const toSun = here.sub(heap(at.add(sunFlat.mul(0.022)))).mul(6);
    const lit = smoothstep(-0.22, 0.1, toSun).mul(0.6).add(smoothstep(0.1, 0.42, toSun).mul(0.4));
    const body = smoothstep(0.545, 0.6, here).mul(smoothstep(0.02, 0.12, up)).toVar();
    seen.assign(mix(seen, mix(look.cloudShade, look.cloudLight, lit), body.mul(0.94)));
    const wisp = patterns.sample(plane.mul(vec2(0.03, 0.12))).g;
    seen.assign(mix(seen, look.cloudLight, smoothstep(0.52, 0.8, wisp).mul(smoothstep(0.1, 0.4, up)).mul(body.oneMinus()).mul(0.35)));

    // Mountains across the sea, one ridge behind the other.
    const turn = ray.xz.div(ray.xz.length().add(1e-4)).toVar();
    for (const [scale, foot, rise, share, seed] of [
      [0.21, 0.035, 0.2, 0.38, 0.1],
      [0.33, 0.012, 0.13, 0.62, 0.57],
    ]) {
      const place = turn.mul(scale).add(seed);
      const ridge = patterns.sample(place).r.sub(0.36).mul(rise * 2.2).add(patterns.sample(place.mul(4)).g.sub(0.5).mul(rise * 0.34)).add(foot);
      const inside = smoothstep(ridge.sub(0.003), ridge.add(0.001), ray.y).oneMinus();
      const snow = smoothstep(rise * 0.62, rise * 0.8, ray.y.add(patterns.sample(vec2(place.x.add(place.y).mul(5), ray.y.mul(3))).g.sub(0.5).mul(0.07)));
      const stone = mix(look.peaks, look.cloudLight, snow.mul(0.75));
      const clear = smoothstep(-0.02, rise * 0.9, ray.y).mul(0.55).add(0.25).mul(share).mul(1.5);
      seen.assign(mix(seen, mix(haze(ray), stone, clear), inside));
    }
    return mix(haze(ray), seen, smoothstep(-0.005, 0.03, ray.y));
  });

  /** How much of a thing still shows through the haze. */
  const clearness = Fn(([place]: [Node<'vec3'>]) => {
    const away = max(place.sub(cameraPosition).length().sub(25), 0);
    const low = exp(max(place.y, 0).mul(-1 / 45)).mul(0.6).add(0.55);
    return exp(away.mul(low).mul(-0.0016));
  });

  const fog = Fn(() => {
    const clear = clearness(positionWorld).toVar();
    const ray = normalize(positionWorld.sub(cameraPosition));
    return vec4(output.rgb.mul(clear).add(haze(ray).mul(clear.oneMinus())), output.a);
  })();

  /** Which way the wind pushes at a place, and how strongly: the same as `windAt` says, for the graphics card. */
  const wind = Fn(([place]: [Node<'vec2'>]) => {
    const at = vec2(dot(place, ahead).sub(clock.mul(GUST_SPEED)), dot(place, across)).toVar();
    const front = patterns.sample(at.div(vec2(GUST.long, GUST.wide))).r.mul(0.68)
      .add(patterns.sample(at.div(GUST.small)).r.mul(0.32));
    const strength = smoothstep(0.38, 0.66, front).mul(1 - LULL).add(LULL).toVar();
    const turn = patterns.sample(at.div(EDDY.size)).g.sub(0.5).mul(EDDY.turn).toVar();
    return vec3(ahead.mul(cos(turn)).add(across.mul(sin(turn))).mul(strength), strength);
  });

  /** How much of the sun gets past the clouds, whose shadows cross the island with the wind. */
  const sunshine = Fn(([place]: [Node<'vec2'>]) => {
    const at = place.sub(ahead.mul(clock.mul(5.5)));
    const cloud = patterns.sample(at.div(620).add(vec2(0.07, 0.36))).r;
    return smoothstep(0.52, 0.61, cloud).mul(0.62).oneMinus();
  });

  /** What still or moving water gives back along a ray that goes up from it: the sky, with the clouds as soft patches. */
  const mirror = Fn(([ray]: [Node<'vec3'>]) => {
    const up = max(ray.y, 0.01).toVar();
    const clear = mix(mix(haze(ray), look.upper, smoothstep(0.02, 0.35, up)), look.zenith, smoothstep(0.25, 0.95, up));
    const cloud = patterns.sample(ray.xz.div(up.add(0.16)).mul(0.085).sub(ahead.mul(clock.mul(0.0014))).add(vec2(0.31, 0.12))).r;
    return mix(clear, look.cloudShade.mul(1.12), smoothstep(0.53, 0.64, cloud).mul(smoothstep(0.02, 0.2, up)).mul(0.75));
  });

  /** The light in the shade, for a surface that faces `normal`. */
  const shade = (normal: Node<'vec3'>) => mix(look.bounce, look.skylight, normal.y.mul(0.5).add(0.5));

  const behindAll = Fn(() => {
    const turned = modelViewMatrix.mul(vec4(positionLocal, 0)).xyz;
    const clip = cameraProjectionMatrix.mul(vec4(turned, 1));
    return vec4(clip.xy, clip.w.mul(0.999999), clip.w);
  })();
  const material = new MeshBasicNodeMaterial({ side: BackSide, depthWrite: false, fog: false });
  material.vertexNode = behindAll;
  material.colorNode = sky(positionLocal);
  const plainSky = new MeshBasicNodeMaterial({ side: BackSide, depthWrite: false, fog: false });
  plainSky.vertexNode = behindAll;
  plainSky.colorNode = varying(
    mix(haze(normalize(positionLocal)), mix(look.upper, look.zenith, smoothstep(0.2, 0.8, positionLocal.y)), smoothstep(0, 0.3, positionLocal.y)),
  );
  setPlain(material, plainSky);
  const dome = new Mesh(new SphereGeometry(1, 48, 24), material);
  dome.frustumCulled = false;
  // After the land, so that only the sky that shows is worked out.
  dome.renderOrder = 10;

  const breezeAt = windOf(data);
  /** The wind at a place now. */
  const windAt = (x: number, z: number) => breezeAt(x, z, clock.value);

  return { clock, patterns, sun, look, haze, mirror, fog, clearness, wind, windAt, breezeAt, sunshine, shade, dome };
}

export type Air = ReturnType<typeof createAir>;
