/** Cards that are painted by the graphics card: flashes, dust, leaves, sparks and rings, all drawn at once. */
import {
  AddEquation,
  BufferAttribute,
  CustomBlending,
  DoubleSide,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  MeshBasicNodeMaterial,
  OneFactor,
  OneMinusSrcAlphaFactor,
  Vector3,
  type Node,
} from 'three/webgpu';
import {
  abs,
  atan,
  attribute,
  cameraPosition,
  cos,
  cross,
  dot,
  exp,
  float,
  Fn,
  If,
  length,
  max,
  min,
  mix,
  normalize,
  positionGeometry,
  select,
  sin,
  smoothstep,
  uniform,
  varying,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import { setPlain } from '../jet/plain';
import type { Air } from './air';

const MOST = 720;

export type Rgb = readonly [number, number, number];

/** What is painted on a card. `a` and `b` mean something else for each. */
export const CARD = {
  /** A soft round light. */
  glow: 0,
  /** A flash with points. `a` turns it. */
  star: 1,
  /** A line of light along `line`, thin at its tail. */
  streak: 2,
  /** A puff with a scalloped edge. `a` is its part of the noise, `b` how far gone it is. */
  puff: 3,
  /** A flat chip that tumbles. `a` turns it and `b` tips it over. */
  chip: 4,
  /** A petal or a leaf, which tumbles too. */
  petal: 5,
  /** A light with four fine rays. */
  twinkle: 6,
  /** The mark on the ground where a boulder comes down. `a` is how soon, 0 to 1. */
  mark: 7,
  /** A piece of a low wall of dust along `line`. `a` is its part of the noise, `b` how far gone it is. */
  crest: 8,
  /** Wings that are `b` open, from -1 to 1. `a` turns them. */
  wings: 9,
  /** A ring that spreads on the ground. `b` is how far gone it is. */
  ring: 10,
} as const;

export interface Card {
  x: number;
  y: number;
  z: number;
  size: number;
  colour: Rgb;
  /** 0 adds light, and 1 hides what is behind. */
  cover: number;
  a?: number;
  b?: number;
  /** How high the ground is there, where a puff or a light thins out instead of being cut. */
  floor?: number;
  /** Half of its length, for those that lie along something. For a mark or a ring, metres up for each along x and z. */
  line?: Rgb;
}

const NO_LINE: Rgb = [0, 0, 0];

export function createCards(air: Air) {
  const geometry = new InstancedBufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  const [spot, line, tint, look] = ['spot', 'line', 'tint', 'look'].map((name) => {
    const values = new InstancedBufferAttribute(new Float32Array(MOST * 4), 4);
    geometry.setAttribute(name, values.setUsage(DynamicDrawUsage));
    return values;
  });
  geometry.instanceCount = 0;
  const feet = uniform(new Vector3());
  const material = cardMaterial(air, feet, true);
  setPlain(material, cardMaterial(air, feet, false));
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 30;
  let count = 0;

  return {
    mesh,
    /** Where the soldier stands: what lies on the ground does not cover his boots. */
    feet: feet.value,
    begin() {
      count = 0;
    },
    draw(
      kind: number,
      { x, y, z, size, colour, cover, a = 0, b = 0, floor = -1e3, line: along = NO_LINE }: Card,
      strength = 1,
    ) {
      if (count >= MOST) return;
      spot.setXYZW(count, x, y, z, size);
      line.setXYZW(count, along[0], along[1], along[2], kind);
      tint.setXYZW(count, colour[0] * strength, colour[1] * strength, colour[2] * strength, cover);
      look.setXYZW(count, a, b, floor, 0);
      count++;
    },
    end() {
      geometry.instanceCount = count;
      mesh.visible = count > 0;
      for (const values of [spot, line, tint, look]) {
        // Only what is used is sent to the graphics card.
        values.clearUpdateRanges();
        values.addUpdateRange(0, count * 4);
        values.needsUpdate = true;
      }
    },
  };
}

/** Without `fine` it leaves out the noise, for computers whose processor has to draw. */
function cardMaterial(air: Air, feet: Node<'vec3'>, fine: boolean) {
  const material = new MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    fog: false,
    side: DoubleSide,
    blending: CustomBlending,
    blendEquation: AddEquation,
    blendSrc: OneFactor,
    blendDst: OneMinusSrcAlphaFactor,
  });
  const spot = attribute<'vec4'>('spot', 'vec4');
  const line = attribute<'vec4'>('line', 'vec4');
  const given = attribute<'vec4'>('look', 'vec4');
  const tint = varying(attribute<'vec4'>('tint', 'vec4'));
  const look = varying(given);
  const kindOf = (value: Node<'float'>) => (kind: number) => value.sub(kind).abs().lessThan(0.5);

  const place = Fn(() => {
    const is = kindOf(line.w);
    const { x, y } = positionGeometry;
    const away = cameraPosition.sub(spot.xyz).toVar();
    const toEye = normalize(away).toVar();
    const right = normalize(cross(vec3(0, 1, 0), toEye)).toVar();
    const up = cross(toEye, right).toVar();
    const at = spot.xyz.add(right.mul(x).add(up.mul(y)).mul(spot.w)).toVar();
    const turned = (px: Node<'float'>, py: Node<'float'>) => {
      const [c, s] = [cos(given.x), sin(given.x)];
      return right.mul(px.mul(c).sub(py.mul(s))).add(up.mul(px.mul(s).add(py.mul(c))));
    };
    If(is(CARD.streak), () => {
      const across = normalize(cross(line.xyz.add(vec3(0, 1e-5, 0)), toEye)).toVar();
      at.assign(spot.xyz.add(line.xyz.mul(y)).add(across.mul(x).mul(spot.w)));
    })
      .ElseIf(is(CARD.crest), () => {
        at.assign(spot.xyz.add(line.xyz.mul(x)).add(vec3(0, y.add(0.7).mul(spot.w), 0)));
      })
      .ElseIf(is(CARD.mark).or(is(CARD.ring)), () => {
        // On the slope of the ground, but drawn over the grass that would hide it.
        const lying = spot.xyz.add(vec3(x, x.mul(line.x).add(y.mul(line.z)), y).mul(spot.w)).toVar();
        const from = lying.sub(cameraPosition).toVar();
        at.assign(cameraPosition.add(from.mul(max(length(from).sub(1.3), 0.3).div(length(from)))));
      })
      .ElseIf(is(CARD.chip).or(is(CARD.petal)), () => {
        at.assign(spot.xyz.add(turned(x.mul(cos(given.y).mul(0.85).add(0.15)), y).mul(spot.w)));
      })
      .ElseIf(is(CARD.wings), () => {
        at.assign(spot.xyz.add(turned(x, y.add(x.abs().mul(given.y).mul(0.9))).mul(spot.w)));
      });
    return at;
  })().toVar();
  material.positionNode = place;

  const clear = varying(air.clearness(spot.xyz));
  const haze = varying(air.haze(normalize(spot.xyz.sub(cameraPosition))));
  const fade = varying(smoothstep(0.4, 1.4, length(cameraPosition.sub(place))));
  const above = varying(place.y.sub(given.z).div(spot.w));
  // How far the sun is to the right of the card, and above it.
  const sunSide = varying(
    Fn(() => {
      const toEye = normalize(cameraPosition.sub(spot.xyz)).toVar();
      const right = normalize(cross(vec3(0, 1, 0), toEye)).toVar();
      return vec2(dot(air.sun, right), dot(air.sun, cross(toEye, right)));
    })(),
  );

  // Whether the way from the camera to here goes through the soldier's legs.
  const passes = varying(place.sub(cameraPosition));
  const ofLegs = Fn(() => {
    const away = feet.sub(cameraPosition);
    const along = dot(away.xz, passes.xz).div(dot(passes.xz, passes.xz));
    const by = passes.mul(along).sub(away).toVar();
    return smoothstep(0.26, 0.2, length(by.xz))
      .mul(smoothstep(-0.12, -0.04, by.y))
      .mul(smoothstep(1.9, 1.8, by.y));
  });

  material.colorNode = Fn(() => {
    const is = kindOf(varying(line.w));
    const { x, y } = positionGeometry;
    const out = length(vec2(x, y)).toVar();
    const angle = atan(y, x).toVar();
    const { sunlight, skylight } = air.look;
    const light = vec3(0).toVar();
    const cover = float(0).toVar();
    // Taken for every kind, because a graphics card cannot take it for only some.
    const where = select(
      is(CARD.crest),
      vec2(x.mul(0.1).add(look.x), y.mul(0.09).sub(look.y.mul(0.05))),
      vec2(x, y)
        .mul(0.13)
        .add(look.x.mul(vec2(7.3, 3.1))),
    );
    const lump = (
      fine ? air.patterns.sample(where).g.mul(0.6).add(air.patterns.sample(where).r.mul(0.4)) : float(0.5)
    ).toVar();
    /** Two tones, like everything on the island. */
    const lit = (facing: Node<'float'>) =>
      tint.xyz.mul(sunlight.mul(smoothstep(-0.12, 0.12, facing).mul(0.75).add(0.2)).add(skylight));

    If(is(CARD.puff), () => {
      const edge = look.y.mul(0.95).add(lump.oneMinus().sub(0.42).mul(1.5));
      const shape = smoothstep(0, 0.09, out.oneMinus().sub(edge.max(0).mul(0.8)));
      cover.assign(shape.mul(tint.w));
      light.assign(lit(dot(vec2(x, y), sunSide).add(lump.sub(0.5).mul(0.8))).mul(cover));
    })
      .ElseIf(is(CARD.crest), () => {
        const tall = y.mul(0.5).add(0.5);
        const top = mix(0.95, 0.25, look.y).mul(lump.mul(1.5).add(0.05));
        cover.assign(
          smoothstep(0, 0.12, top.sub(tall))
            .mul(smoothstep(0, 0.16, tall))
            .mul(smoothstep(1, 0.7, abs(x)))
            .mul(tint.w),
        );
        light.assign(
          mix(lit(tall.sub(0.3)), tint.xyz.mul(2.4), smoothstep(0.2, 0.02, top.sub(tall)).mul(0.7)).mul(cover),
        );
      })
      .ElseIf(is(CARD.star), () => {
        const points = abs(cos(angle.mul(2.5).add(look.x)));
        const reach = mix(0.36, 1, points.mul(points).mul(points)).mul(
          cos(angle.mul(3).add(look.x.mul(3)))
            .mul(0.16)
            .add(0.84),
        );
        const inside = reach.sub(out).toVar();
        const shape = smoothstep(0, 0.05, inside);
        const hot = smoothstep(0.2, 0.28, inside.add(smoothstep(0.4, 0, out).mul(0.2)));
        light.assign(mix(tint.xyz, vec3(1, 0.93, 0.7).mul(tint.x.mul(1.5)), hot).mul(shape));
        cover.assign(shape.mul(tint.w));
      })
      .ElseIf(is(CARD.streak), () => {
        const along = y.mul(0.5).add(0.5);
        const wide = mix(0.15, 1, along.mul(along));
        const shape = smoothstep(wide, wide.mul(0.45), abs(x))
          .mul(smoothstep(1, 0.9, along))
          .mul(smoothstep(0, 0.5, along));
        light.assign(
          mix(tint.xyz, vec3(1, 0.95, 0.8).mul(tint.x.mul(1.3)), smoothstep(0.5, 0.1, abs(x).div(wide))).mul(shape),
        );
        cover.assign(shape.mul(tint.w));
      })
      .ElseIf(is(CARD.chip), () => {
        const inside = max(abs(x).add(y.mul(0.35)), abs(y).add(x.mul(0.4)));
        cover.assign(smoothstep(0.76, 0.66, inside).mul(tint.w));
        light.assign(lit(sin(look.y).add(0.2)).mul(cover));
      })
      .ElseIf(is(CARD.petal), () => {
        const half = y.add(1).mul(y.oneMinus()).mul(0.42).mul(y.mul(-0.3).add(1));
        cover.assign(smoothstep(0, 0.07, half.sub(abs(x))).mul(tint.w));
        light.assign(
          lit(sin(look.y).add(0.35))
            .mul(smoothstep(0, 0.09, abs(x)).mul(0.25).add(0.75))
            .mul(cover),
        );
      })
      .ElseIf(is(CARD.wings), () => {
        // Two round upper wings and two small lower ones, or a bird's when it is far off.
        const px = abs(x);
        const upper = length(vec2(px.sub(0.42), y.sub(0.24).sub(px.mul(0.25)).mul(1.25))).sub(0.46);
        const lower = length(vec2(px.sub(0.27), y.add(0.34))).sub(0.32);
        const body = max(px.sub(0.06), abs(y).sub(0.5));
        const bird = max(abs(y).sub(px.oneMinus().mul(0.13).add(0.02)), px.sub(1));
        const shape = select(tint.w.lessThan(0.95), bird, min(min(upper, lower), body));
        cover.assign(smoothstep(0.05, 0, shape).mul(tint.w));
        const dark = select(body.lessThan(0).or(out.greaterThan(0.82)), 0.12, 1);
        light.assign(tint.xyz.mul(sunlight.mul(0.7).add(skylight)).mul(dark).mul(cover));
      })
      .ElseIf(is(CARD.twinkle), () => {
        const rays = max(
          smoothstep(0.09, 0, abs(x).mul(abs(y)).mul(9).add(out.mul(out).mul(0.09))),
          smoothstep(0.24, 0.1, out),
        );
        light.assign(tint.xyz.mul(rays.mul(smoothstep(1, 0.5, out))));
        cover.assign(rays.mul(smoothstep(1, 0.5, out)).mul(tint.w));
      })
      .ElseIf(is(CARD.mark), () => {
        // A broken ring at the edge, one that tightens onto the middle, and a wash between them.
        const dash = smoothstep(-0.35, -0.2, cos(angle.mul(14)));
        const rim = smoothstep(0.045, 0.02, abs(out.sub(0.93))).mul(dash);
        const closing = mix(0.93, 0.1, look.x);
        const tight = smoothstep(0.05, 0.02, abs(out.sub(closing)));
        const wash = smoothstep(0.93, 0.9, out).mul(look.x.mul(0.3).add(0.12));
        cover.assign(max(max(rim, tight), wash).mul(tint.w));
        light.assign(tint.xyz.mul(cover));
      })
      .ElseIf(is(CARD.ring), () => {
        const width = mix(0.16, 0.03, look.y);
        const band = smoothstep(width, width.mul(0.55), abs(out.sub(0.95).add(width))).mul(look.y.oneMinus());
        light.assign(tint.xyz.mul(band));
        cover.assign(band.mul(tint.w));
      })
      .Else(() => {
        const soft = max(exp(out.mul(out).mul(-3.4)).sub(0.034), 0);
        light.assign(tint.xyz.mul(soft));
        cover.assign(soft.mul(tint.w));
      });
    If(is(CARD.mark).or(is(CARD.ring)), () => {
      const free = ofLegs().oneMinus().toVar();
      light.mulAssign(free);
      cover.mulAssign(free);
    });
    const seen = light.mul(clear).add(haze.mul(clear.oneMinus()).mul(cover));
    return vec4(seen, cover)
      .mul(fade)
      .mul(smoothstep(0, 0.35, above));
  })();
  return material;
}
