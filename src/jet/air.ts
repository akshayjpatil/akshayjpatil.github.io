/**
 * The sky, the sun and the mist, for everything that is drawn. Distant land
 * fades into exactly the colour of the sky behind it, because both ask here.
 *
 * The sky and mist are adapted from "The kit" in world-taste. MIT License,
 * Copyright (c) 2026 Prasenjit Nayak. The licence is in public/third-party-licenses.txt.
 */
import {
  BackSide,
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  MeshBasicNodeMaterial,
  RepeatWrapping,
  SphereGeometry,
  Vector2,
  Vector3,
} from 'three/webgpu';
import {
  cameraPosition,
  cameraProjectionMatrix,
  dot,
  exp,
  float,
  Fn,
  max,
  mix,
  modelViewMatrix,
  normalize,
  output,
  positionLocal,
  positionWorld,
  pow,
  smoothstep,
  texture,
  uniform,
  varying,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import type { Node } from 'three/webgpu';
import { NOISE_SIZE, type Patterns } from './patterns';
import { setPlain } from './plain';
import { settings, type Look, type Rgb } from './settings';

function patternTexture(data: Patterns) {
  const result = new DataTexture(data, NOISE_SIZE, NOISE_SIZE);
  result.wrapS = result.wrapT = RepeatWrapping;
  result.magFilter = LinearFilter;
  result.minFilter = LinearMipmapLinearFilter;
  result.generateMipmaps = true;
  result.anisotropy = 4;
  result.needsUpdate = true;
  return result;
}

type Colours = { [K in keyof Look as Look[K] extends Rgb ? K : never]: Look[K] };
type Amounts = { [K in keyof Look as Look[K] extends number ? K : never]: Look[K] };

const entries = <T extends object>(from: T) => Object.entries(from) as [keyof T & string, T[keyof T]][];

/** A uniform for every part of a look, and a way to put on another one. */
function createLook(from: Look) {
  const colours = {} as Record<keyof Colours, ReturnType<typeof uniform<'vec3', Vector3>>>;
  const amounts = {} as Record<keyof Amounts, ReturnType<typeof uniform<'float', number>>>;
  const beds = uniform(new Vector2(...from.beds));
  for (const [name, value] of entries(from)) {
    if (typeof value === 'number') amounts[name as keyof Amounts] = uniform(value);
    else if (name !== 'beds') colours[name as keyof Colours] = uniform(new Vector3(...(value as Rgb)));
  }
  const wear = (next: Look) => {
    beds.value.set(...next.beds);
    for (const name of Object.keys(colours) as (keyof Colours)[]) colours[name].value.set(...next[name]);
    for (const name of Object.keys(amounts) as (keyof Amounts)[]) amounts[name].value = next[name];
  };
  return { look: { ...colours, ...amounts, beds }, wear };
}

export function createAir(data: Patterns) {
  const patterns = texture(patternTexture(data));
  /** Seconds that the world has been moving. It stands still when the game does. */
  const clock = uniform(0);
  const { look, wear } = createLook(settings.lake.look);
  const { sun, glow, mistAway, mistSun } = look;
  const sunFlat = normalize(sun.xz);
  /** The cloud between two stages: its colour, and how much of it there is in each metre. */
  const cloud = { colour: uniform(new Vector3()), thickness: uniform(0) };

  /** Hides a colour in that cloud, but not one as near as the jet. */
  const inCloud = Fn(([colour, distance]: [Node<'vec3'>, Node<'float'>]) =>
    mix(cloud.colour, colour, exp(max(distance.sub(31), 0).mul(cloud.thickness).negate())),
  );
  const FAR = float(6000);

  /** The colour of the air along a ray, which distant things fade into. */
  const mist = Fn(([ray]: [Node<'vec3'>]) => {
    const across = normalize(ray.xz.add(vec2(1e-5, 0)));
    const toward = max(dot(across, sunFlat), 0);
    const near = max(dot(ray, sun), 0).toVar();
    return mix(mistAway, mistSun, pow(toward, 2.5)).add(
      glow.mul(pow(near, 12).mul(0.16).add(pow(near, 48).mul(0.35))),
    );
  });

  const sky = Fn(([direction]: [Node<'vec3'>]) => {
    const ray = normalize(direction).toVar();
    const up = max(ray.y, 0).toVar();
    const across = normalize(ray.xz.add(vec2(1e-5, 0)));
    const side = pow(max(dot(across, sunFlat).mul(0.5).add(0.5), 0), 3);
    const colour = mix(mix(look.horizonAway, look.horizonSun, side), look.upper, smoothstep(0, 0.26, up)).toVar();
    colour.assign(mix(colour, look.zenith, smoothstep(0.1, 0.8, up)));

    const near = max(dot(ray, sun), 0).toVar();
    colour.addAssign(
      glow.mul(pow(near, 6).mul(0.16).add(pow(near, 40).mul(0.4)).add(pow(near, 300).mul(1.6))),
    );

    // Fair-weather clouds, lit by comparing how thick they are a step nearer the sun.
    const plane = ray.xz.div(up.add(0.13)).toVar();
    const drift = vec2(clock.mul(0.0011), clock.mul(0.0005));
    const at = plane.mul(0.1).add(drift).add(vec2(0.13, 0.31)).toVar();
    const thick = (place: Node<'vec2'>) =>
      patterns.sample(place).r.mul(0.72).add(patterns.sample(place.mul(3.3)).g.mul(0.28));
    const here = thick(at).toVar();
    const lit = here.sub(thick(at.add(sunFlat.mul(0.018)))).mul(5).add(0.55).clamp(0, 1);
    const body = smoothstep(0.53, 0.68, here).mul(smoothstep(0.03, 0.2, up)).toVar();
    const cloud = mix(look.cloudDark, look.cloudLight, lit).add(
      glow.mul(pow(near, 6).mul(body.oneMinus()).mul(0.7)),
    );
    colour.assign(mix(colour, cloud, body.mul(look.cloudy)));
    // High, thin streaks.
    const streak = patterns.sample(plane.mul(vec2(0.045, 0.14)).add(vec2(0.4, 0.1))).g;
    const veil = smoothstep(0.5, 0.78, streak).mul(smoothstep(0.08, 0.35, up)).mul(0.35);
    colour.assign(mix(colour, look.streaks, veil.mul(body.oneMinus())));

    // Meet the mist at the horizon, so that no seam shows between land and sky.
    return mix(mist(ray), colour, smoothstep(0, 0.1, up));
  });

  /** The sun itself: a hot middle that melts into a wide glow, as a lens sees it. */
  const sunDisc = Fn(([direction]: [Node<'vec3'>]) => {
    const off = normalize(direction).sub(sun).length().toVar();
    const core = exp(off.mul(off).mul(-1 / 0.022 ** 2)).mul(16);
    const halo = exp(off.mul(-1 / 0.05)).mul(1.5).add(exp(off.mul(-1 / 0.18)).mul(0.35));
    return look.disc.mul(core.add(halo));
  });

  /** How much of a thing still shows through the mist, and thicker mist low in the valley. */
  const clearness = Fn(([place]: [Node<'vec3'>]) => {
    const distance = place.sub(cameraPosition).length().toVar();
    const low = exp(max(place.y, 0).mul(-1 / 70)).mul(0.75).add(0.7);
    const depth = max(distance.sub(90), 0).mul(look.mistiness).mul(low);
    return exp(vec3(0.86, 1, 1.2).mul(depth.negate())).mul(
      smoothstep(2700, 3650, distance).oneMinus(),
    );
  });

  const fog = Fn(() => {
    const toHere = positionWorld.sub(cameraPosition).toVar();
    const clear = clearness(positionWorld).toVar();
    const seen = output.rgb.mul(clear).add(mist(normalize(toHere)).mul(clear.oneMinus()));
    return vec4(inCloud(seen, toHere.length()), output.a);
  })();

  const material = new MeshBasicNodeMaterial({ side: BackSide, depthWrite: false, fog: false });
  material.colorNode = inCloud(sky(positionLocal).add(sunDisc(positionLocal)), FAR);
  // Always behind everything, however far away that is.
  material.vertexNode = Fn(() => {
    const turned = modelViewMatrix.mul(vec4(positionLocal, 0)).xyz;
    const clip = cameraProjectionMatrix.mul(vec4(turned, 1));
    return vec4(clip.xy, clip.w.mul(0.999999), clip.w);
  })();
  // The same without its clouds, for `plain.ts`.
  const clearSky = new MeshBasicNodeMaterial({ side: BackSide, depthWrite: false, fog: false });
  clearSky.vertexNode = material.vertexNode;
  clearSky.colorNode = Fn(() => {
    const ray = normalize(positionLocal).toVar();
    const near = max(dot(ray, sun), 0);
    const colour = mix(mix(look.horizonAway, look.upper, smoothstep(0.05, 0.26, ray.y)), look.zenith, smoothstep(0.1, 0.8, ray.y));
    const seen = mix(varying(mist(positionLocal)), colour, smoothstep(0, 0.12, ray.y));
    return inCloud(seen.add(glow.mul(pow(near, 24))), FAR);
  })();
  const dome = new Mesh(new SphereGeometry(1, 32, 16), material);
  dome.frustumCulled = false;
  setPlain(material, clearSky);
  // After the land, so that only the sky that shows is worked out.
  dome.renderOrder = 10;

  return { clock, patterns, look, wear, sun, mist, sky, fog, clearness, cloud, inCloud, dome };
}

export type Air = ReturnType<typeof createAir>;
