import { TILT } from './mesh';

const frame = /* wgsl */ `
struct Frame {
  size: vec2f,      // of the visible world, which is 100 units tall
  pixel: f32,       // world units per pixel
  time: f32,
  shake: vec2f,
  scroll: f32,
  dark: f32,
  paper: vec4f,
  ink: vec4f,
  teal: vec4f,
  flame: vec4f,
}
@group(0) @binding(0) var<uniform> frame: Frame;

fn toClip(world: vec2f, depth: f32) -> vec4f {
  let at = (world + frame.shake) / frame.size * 2.0 - 1.0;
  return vec4f(at, clamp(0.5 - depth / 400.0, 0.0, 1.0), 1.0);
}

fn hash(cell: i32, seed: i32) -> f32 {
  var h = (bitcast<u32>(cell) * 0x9E3779B1u) ^ (bitcast<u32>(seed) * 0x85EBCA77u);
  h = (h ^ (h >> 15u)) * 0xC2B2AE3Du;
  h = (h ^ (h >> 13u)) * 0x27D4EB2Fu;
  return f32((h ^ (h >> 16u)) & 0xFFFFu) / 65535.0;
}

fn hash2(cell: vec2i, seed: i32) -> f32 {
  return hash(cell.x + cell.y * 7919, seed);
}

fn noise(at: vec2f, seed: i32) -> f32 {
  let cell = vec2i(floor(at));
  let f = fract(at);
  let u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash2(cell, seed), hash2(cell + vec2i(1, 0), seed), u.x),
    mix(hash2(cell + vec2i(0, 1), seed), hash2(cell + vec2i(1, 1), seed), u.x),
    u.y,
  );
}
`;

export const skyShader = /* wgsl */ `${frame}
struct Out { @builtin(position) position: vec4f, @location(0) world: vec2f }

@vertex fn vertex(@builtin(vertex_index) index: u32) -> Out {
  let corner = vec2f(f32((index << 1u) & 2u), f32(index & 2u));
  var out: Out;
  out.position = vec4f(corner * 2.0 - 1.0, 1.0, 1.0);
  out.world = corner * frame.size - frame.shake;
  return out;
}

fn fbm(at: vec2f, seed: i32) -> f32 {
  return noise(at, seed) * 0.5 + noise(at * 2.03, seed + 1) * 0.27
    + noise(at * 4.1, seed + 2) * 0.15 + noise(at * 8.3, seed + 3) * 0.08;
}

// Straight lines between random heights, like folded paper.
fn peaks(x: f32, seed: i32) -> f32 {
  let cell = i32(floor(x));
  // Every other point is low, so that there is always a run of peaks.
  let a = hash(cell, seed) * select(0.45, 1.0, (cell & 1) == 0);
  let b = hash(cell + 1, seed) * select(1.0, 0.45, (cell & 1) == 0);
  return mix(a, b, fract(x));
}

fn ridge(x: f32, width: f32, seed: i32) -> f32 {
  return peaks(x / width, seed) * 0.72 + peaks(x / width * 2.7, seed + 9) * 0.2
    + peaks(x / width * 7.1, seed + 17) * 0.08;
}

@fragment fn fragment(in: Out) -> @location(0) vec4f {
  let at = in.world;
  let up = clamp(at.y / 100.0, 0.0, 1.0);
  let paper = frame.paper.rgb;
  let teal = frame.teal.rgb;
  let dark = frame.dark;

  // Light: deeper overhead, pale at the horizon. Dark: a glow left at the horizon.
  let high = mix(mix(paper, teal, 0.52), mix(paper, vec3f(0.0), 0.25), dark);
  let low = mix(mix(paper, teal, 0.04), mix(paper, teal, 0.5), dark);
  var color = mix(low, high, smoothstep(0.2, 1.05, up));

  // The sun, low behind the mountains.
  let sun = vec2f(frame.size.x * 0.8, 58.0);
  let toSun = distance(at, sun);
  let sunColor = mix(mix(paper, frame.flame.rgb, 0.42), mix(frame.ink.rgb, frame.flame.rgb, 0.3), dark);
  color = mix(color, sunColor, exp(-toSun * 0.03) * 0.4);
  color = mix(color, sunColor, 1.0 - smoothstep(-frame.pixel, frame.pixel, toSun - 15.0));

  // Two sheets of cloud.
  for (var i = 0; i < 2; i++) {
    let near = f32(i);
    let drift = frame.scroll * (0.05 + near * 0.09) + frame.time * 0.4;
    let p = vec2f((at.x + drift) / mix(46.0, 74.0, near), at.y / mix(9.0, 15.0, near));
    let body = fbm(p, 40 + i * 7);
    let shape = smoothstep(0.54, 0.7, body) * smoothstep(0.3, 0.62, up);
    let lit = smoothstep(0.0, 0.14, body - fbm(p + vec2f(0.12, 0.35), 40 + i * 7) + 0.05);
    let cloud = mix(mix(color, paper, mix(0.55, 0.05, dark)), mix(paper, frame.ink.rgb, dark * 0.42), lit);
    color = mix(color, cloud, shape * mix(0.85, 0.55, dark));
  }

  // Four ranges, each nearer, faster and stronger than the one behind it.
  for (var i = 0; i < 4; i++) {
    let near = f32(i) / 3.0;
    let x = at.x + frame.scroll * mix(0.1, 0.62, near * near) + f32(i) * 311.0;
    let width = mix(52.0, 30.0, near);
    let base = mix(25.0, 1.0, near);
    let tall = mix(30.0, 19.0, near);
    let top = base + ridge(x, width, i * 31) * tall;
    // The sunlit side of each slope, leaning so that it follows the peak down.
    let lean = x + (top - at.y) * 0.55;
    let slope = ridge(lean + 0.4, width, i * 31) - ridge(lean - 0.4, width, i * 31);
    let lit = smoothstep(-0.004, 0.004, slope);
    let strength = mix(0.3, 0.86, near);
    let rock = mix(mix(paper, mix(teal, frame.ink.rgb, 0.35 + near * 0.25), strength),
      mix(mix(paper, teal, mix(0.34, 0.16, near)), paper * 0.55, near), dark);
    let shade = mix(rock, mix(paper, rock, mix(0.68, 1.35, dark)), lit);
    // Mist fills each valley and, at the very bottom, becomes the page itself.
    let depth = top - at.y;
    let mist = smoothstep(mix(6.0, 5.0, near), mix(34.0, 19.0, near), depth);
    let haze = mix(low, paper, max(near, 1.0 - smoothstep(0.0, 24.0, at.y)));
    let range = mix(shade, haze, mist * 0.92);
    color = mix(color, range, smoothstep(-frame.pixel, frame.pixel, depth));
  }
  color = mix(paper, color, smoothstep(0.0, 27.0, at.y));
  return vec4f(color, 1.0);
}
`;

export const jetShader = /* wgsl */ `${frame}
struct In {
  @location(0) position: vec3f,
  @location(1) normal: vec3f,
  @location(2) material: f32,
  @location(3) at: vec4f,       // x, y, z, scale
  @location(4) turn: vec4f,     // roll, pitch, facing, flash
  @location(5) light: vec4f,    // colour in the light, opacity
  @location(6) shadow: vec4f,
  @location(7) accent: vec4f,
}
struct Out {
  @builtin(position) position: vec4f,
  @location(0) @interpolate(flat) color: vec4f,
}

fn turned(v: vec3f, turn: vec4f) -> vec3f {
  let r = vec2f(cos(turn.x), sin(turn.x));
  let p = vec2f(cos(turn.y), sin(turn.y));
  let t = vec2f(${Math.cos(TILT)}, ${Math.sin(TILT)});
  let a = vec3f(v.x, v.y * r.x - v.z * r.y, v.y * r.y + v.z * r.x);
  let b = vec3f(a.x * p.x - a.y * p.y, a.x * p.y + a.y * p.x, a.z);
  return vec3f(b.x * turn.z, b.y * t.x - b.z * t.y, b.y * t.y + b.z * t.x);
}

@vertex fn vertex(in: In) -> Out {
  let normal = turned(in.normal, in.turn);
  let offset = turned(in.position, in.turn) * in.at.w;
  let sun = max(dot(normal, normalize(vec3f(0.35, 0.8, 0.42))), 0.0);
  let bounce = max(-normal.y, 0.0) * 0.12;
  let glint = pow(max(dot(normal, normalize(vec3f(0.2, 0.62, 0.75))), 0.0), 18.0);

  var light = in.light.rgb;
  var shadow = in.shadow.rgb;
  var shine = 0.25;
  if (in.material > 2.5) {
    light = mix(in.shadow.rgb, vec3f(0.0), 0.25);
    shadow = mix(in.shadow.rgb, vec3f(0.0), 0.5);
  } else if (in.material > 1.5) {
    light = mix(in.accent.rgb, vec3f(1.0), 0.35);
    shadow = mix(in.accent.rgb, vec3f(0.0), 0.35);
    shine = 0.9;
  } else if (in.material > 0.5) {
    light = in.accent.rgb;
    shadow = mix(in.accent.rgb, vec3f(0.0), 0.35);
  }
  var color = mix(shadow, light, clamp(0.12 + sun * 0.95 + bounce, 0.0, 1.0));
  color = mix(color, vec3f(1.0), glint * shine);
  color = mix(color, vec3f(1.0), in.turn.w);

  var out: Out;
  out.position = toClip(in.at.xy + offset.xy, in.at.z + offset.z);
  out.color = vec4f(color * in.light.a, in.light.a);
  return out;
}

@fragment fn fragment(in: Out) -> @location(0) vec4f {
  return in.color;
}
`;

export const spriteShader = /* wgsl */ `${frame}
struct In {
  @builtin(vertex_index) index: u32,
  @location(0) box: vec4f,      // centre, half size
  @location(1) look: vec4f,     // turn, shape, glow, age
  @location(2) color: vec4f,
}
struct Out {
  @builtin(position) position: vec4f,
  @location(0) uv: vec2f,
  @location(1) @interpolate(flat) look: vec4f,
  @location(2) @interpolate(flat) color: vec4f,
  @location(3) @interpolate(flat) seed: vec2f,
}

@vertex fn vertex(in: In) -> Out {
  let corner = vec2f(f32(in.index & 1u), f32(in.index >> 1u)) * 2.0 - 1.0;
  let local = corner * in.box.zw;
  let c = cos(in.look.x);
  let s = sin(in.look.x);
  var out: Out;
  out.position = toClip(in.box.xy + vec2f(local.x * c - local.y * s, local.x * s + local.y * c), 0.0);
  out.uv = corner;
  out.look = in.look;
  out.color = in.color;
  out.seed = vec2f(in.look.x * 17.0, in.look.x * 5.0);
  return out;
}

@fragment fn fragment(in: Out) -> @location(0) vec4f {
  let uv = in.uv;
  let r = length(uv);
  let age = in.look.w;
  var color = in.color.rgb;
  var alpha = 0.0;
  switch i32(in.look.y) {
    // A soft puff.
    case 0: {
      alpha = pow(max(1.0 - r, 0.0), 1.6);
    }
    // A tracer: white hot along the middle, brighter at the front.
    case 1: {
      let across = abs(uv.y);
      alpha = (1.0 - smoothstep(0.2, 1.0, across)) * smoothstep(-1.0, 0.5, uv.x) * (1.0 - smoothstep(0.85, 1.0, uv.x));
      color = mix(color, vec3f(1.0), (1.0 - smoothstep(0.05, 0.4, across)) * mix(0.3, 0.85, frame.dark));
    }
    // Exhaust, from the nozzle at uv.x = 1 to the tip at -1.
    case 2: {
      // Clamped, as pow() is undefined below 0 and edge pixels can fall outside.
      let along = clamp((1.0 - uv.x) * 0.5, 0.0, 1.0);
      let wide = mix(0.8, 0.05, pow(along, 0.8));
      let across = abs(uv.y) / wide;
      let ripple = 0.75 + 0.25 * cos(along * 26.0 - frame.time * 40.0);
      alpha = (1.0 - smoothstep(0.35, 1.0, across)) * (1.0 - smoothstep(0.45, 1.0, along));
      color = mix(color, vec3f(1.0, 0.98, 0.9), (1.0 - smoothstep(0.0, 0.7, across)) * (1.0 - along) * ripple);
    }
    // A shock wave.
    case 3: {
      let width = mix(0.3, 0.04, age);
      alpha = smoothstep(1.0 - width, 1.0 - width * 0.4, r) * (1.0 - smoothstep(0.96, 1.0, r));
    }
    // A shard of metal.
    case 4: {
      alpha = 1.0 - smoothstep(0.9, 1.0, abs(uv.y) * 2.0 + uv.x);
    }
    // A fireball that is eaten away as it ages.
    default: {
      let n = noise(uv * 2.4 + in.seed, 71) * 0.65 + noise(uv * 5.5 + in.seed, 72) * 0.35;
      let edge = (1.0 - r) * 1.5 + n * 0.8 - 0.35 - age * 1.25;
      alpha = smoothstep(0.0, 0.16, edge);
      color = mix(color, vec3f(1.0, 0.97, 0.86), smoothstep(0.35, 1.0, edge) * (1.0 - age * 0.6));
    }
  }
  alpha *= in.color.a;
  // Glow adds light instead of covering what is behind it.
  return vec4f(color * alpha, alpha * (1.0 - in.look.z));
}
`;
