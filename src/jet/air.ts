/**
 * The sky, the sun and the mist, for everything that is drawn. Distant land
 * fades into exactly the colour of the sky behind it, because both ask here.
 *
 * The sky and mist are adapted from "The kit" in world-taste. MIT License,
 * Copyright (c) 2026 Prasenjit Nayak. The licence is in public/third-party-licenses.txt.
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
  Vector2,
  Vector3,
} from 'three/webgpu';
import {
  cameraPosition,
  cameraProjectionMatrix,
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
  smoothstep,
  texture,
  uniform,
  varying,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import type { Node } from 'three/webgpu';
import { SUN } from './land';
import { noise } from './noise';
import { setPlain } from './plain';

const NOISE_SIZE = 256;

/**
 * Noise that repeats without a seam: broad in red, fine in green, and in blue
 * and alpha the slopes of a bumpy surface.
 */
function makeNoise() {
  const layers = (u: number, v: number, cells: number, count: number) => {
    let sum = 0;
    for (let i = 0, size = 0.5; i < count; i++, size /= 2) {
      const n = cells * 2 ** i;
      sum += noise(u * n + i * 5, v * n + i * 3, n, n) * size;
    }
    return sum;
  };
  const size = NOISE_SIZE;
  const bumps = new Float32Array(size * size);
  const data = new Uint8Array(size * size * 4);
  const each = (visit: (x: number, y: number, at: number) => void) => {
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) visit(x, y, y * size + x);
  };
  each((x, y, at) => (bumps[at] = layers(x / size, y / size, 10, 4)));
  const byte = (value: number) => Math.min(255, Math.max(0, Math.round(value * 255)));
  each((x, y, at) => {
    const right = bumps[y * size + ((x + 1) % size)];
    const down = bumps[((y + 1) % size) * size + x];
    data.set(
      [
        byte(0.5 + layers(x / size, y / size, 4, 5) * 0.8),
        byte(0.5 + layers(x / size, y / size, 18, 3) * 0.8),
        byte(0.5 + (bumps[at] - right) * 4),
        byte(0.5 + (bumps[at] - down) * 4),
      ],
      at * 4,
    );
  });
  const result = new DataTexture(data, size, size);
  result.wrapS = result.wrapT = RepeatWrapping;
  result.magFilter = LinearFilter;
  result.minFilter = LinearMipmapLinearFilter;
  result.generateMipmaps = true;
  result.anisotropy = 4;
  result.needsUpdate = true;
  return result;
}

const shade = (hex: number, strength = 1) => {
  const { r, g, b } = new Color(hex);
  return vec3(r * strength, g * strength, b * strength);
};

export function createAir() {
  const patterns = texture(makeNoise());
  /** Seconds that the world has been moving. It stands still when the game does. */
  const clock = uniform(0);
  const sun = vec3(SUN.x, SUN.y, SUN.z);
  const flat = new Vector2(SUN.x, SUN.z).normalize();
  const sunFlat = vec2(flat.x, flat.y);

  const zenith = shade(0x3a6fb0, 0.8);
  const upper = shade(0x86b1dc, 0.95);
  const horizonAway = shade(0xc2d6e8, 0.95);
  const horizonSun = shade(0xffe2b8, 1.25);
  const mistAway = shade(0xb3cbe2, 0.95);
  const mistSun = shade(0xfae6cb, 1.12);
  const glow = shade(0xffc887);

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
    const colour = mix(mix(horizonAway, horizonSun, side), upper, smoothstep(0, 0.26, up)).toVar();
    colour.assign(mix(colour, zenith, smoothstep(0.1, 0.8, up)));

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
    const cloud = mix(shade(0x93a6bf, 0.92), shade(0xfff3df, 1.35), lit).add(
      glow.mul(pow(near, 6).mul(body.oneMinus()).mul(0.7)),
    );
    colour.assign(mix(colour, cloud, body.mul(0.9)));
    // High, thin streaks.
    const streak = patterns.sample(plane.mul(vec2(0.045, 0.14)).add(vec2(0.4, 0.1))).g;
    const veil = smoothstep(0.5, 0.78, streak).mul(smoothstep(0.08, 0.35, up)).mul(0.35);
    colour.assign(mix(colour, shade(0xfff1dd, 1.15), veil.mul(body.oneMinus())));

    // Meet the mist at the horizon, so that no seam shows between land and sky.
    return mix(mist(ray), colour, smoothstep(0, 0.1, up));
  });

  /** The sun itself: a hot middle that melts into a wide glow, as a lens sees it. */
  const sunDisc = Fn(([direction]: [Node<'vec3'>]) => {
    const off = normalize(direction).sub(sun).length().toVar();
    const core = exp(off.mul(off).mul(-1 / 0.022 ** 2)).mul(16);
    const halo = exp(off.mul(-1 / 0.05)).mul(1.5).add(exp(off.mul(-1 / 0.18)).mul(0.35));
    return vec3(1, 0.87, 0.66).mul(core.add(halo));
  });

  /** How much of a thing still shows through the mist, and thicker mist low in the valley. */
  const clearness = Fn(([place]: [Node<'vec3'>]) => {
    const distance = place.sub(cameraPosition).length().toVar();
    const low = exp(max(place.y, 0).mul(-1 / 70)).mul(0.75).add(0.7);
    const depth = max(distance.sub(90), 0).mul(0.00034).mul(low);
    return exp(vec3(0.86, 1, 1.2).mul(depth.negate())).mul(
      smoothstep(2700, 3650, distance).oneMinus(),
    );
  });

  const fog = Fn(() => {
    const ray = normalize(positionWorld.sub(cameraPosition));
    const clear = clearness(positionWorld).toVar();
    return vec4(output.rgb.mul(clear).add(mist(ray).mul(clear.oneMinus())), output.a);
  })();

  const material = new MeshBasicNodeMaterial({ side: BackSide, depthWrite: false, fog: false });
  material.colorNode = sky(positionLocal).add(sunDisc(positionLocal));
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
    const colour = mix(mix(horizonAway, upper, smoothstep(0.05, 0.26, ray.y)), zenith, smoothstep(0.1, 0.8, ray.y));
    return mix(varying(mist(positionLocal)), colour, smoothstep(0, 0.12, ray.y)).add(glow.mul(pow(near, 24)));
  })();
  const dome = new Mesh(new SphereGeometry(1, 32, 16), material);
  dome.frustumCulled = false;
  setPlain(material, clearSky);
  // After the land, so that only the sky that shows is worked out.
  dome.renderOrder = 10;

  return { clock, patterns, sun, sunVector: new Vector3(SUN.x, SUN.y, SUN.z), mist, sky, fog, clearness, dome };
}

export type Air = ReturnType<typeof createAir>;
