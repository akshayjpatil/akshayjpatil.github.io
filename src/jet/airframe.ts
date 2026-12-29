/** Builds the shapes of aircraft out of rounded bodies, wings and engine petals. */
import { BufferAttribute, BufferGeometry, Color } from 'three/webgpu';

/** What a surface is, so that the paint knows which details belong on it. */
export const BARE = 0;
export const BODY = 1;
export const WING = 2;
export const FIN = 3;
export const GLASS = 4;

export interface Finish {
  colour: number;
  /** 0 is a mirror and 1 is chalk. */
  rough?: number;
  metal?: number;
  glow?: number;
  kind?: number;
}

/** One cross-section: how far back it is, half its width, and how far it reaches up and down. */
export interface Slice {
  z: number;
  wide: number;
  up: number;
  down: number;
  y?: number;
  x?: number;
  /** A larger number gives flatter sides. */
  square?: number;
  colour?: number;
  glow?: number;
}

/** One end of a wing: across, up, and where its front and back edges are. */
export type End = [x: number, y: number, front: number, back: number];

interface WingShape {
  thick: number;
  /** The part of the wing to make: from front (0) to back (1), and from root (0) to tip (1). */
  chord?: [number, number];
  span?: [number, number];
  both?: boolean;
  /** Fewer corners, for what is small or far away. */
  coarse?: boolean;
  /** Leaves out the ends, where a neighbour hides them. */
  open?: boolean;
}

/** Colours that have been worked out already, because every corner asks for one. */
const known = new Map<number, Color>();
function paintOf(hex: number) {
  let colour = known.get(hex);
  if (!colour) known.set(hex, (colour = new Color(hex)));
  return colour;
}

/** The colour inside gaps and hinges, where no light gets in. */
const GAP: Finish = { colour: 0x0d1114, rough: 0.9 };
const FINE_CHORD = [0, 0.012, 0.05, 0.14, 0.32, 0.55, 0.74, 1];
const COARSE_CHORD = [0, 0.3, 1];

/** Half the thickness of an aerofoil, from its front (0) to its back (1). The most it gets is 1. */
const bulge = (c: number) =>
  Math.max(0.025, 10 * (0.2969 * Math.sqrt(c) - 0.126 * c - 0.3516 * c ** 2 + 0.2843 * c ** 3 - 0.1036 * c ** 4));

/** Part of the way along a wing. */
export const between = (a: End, b: End, t: number) => a.map((v, i) => v + (b[i] - v) * t) as End;

/** Adds slices on a smooth curve through the given ones. */
export function smoothed(slices: Slice[], steps: number) {
  const result: Slice[] = [];
  for (let i = 0; i < slices.length - 1; i++) {
    const [a, b] = [slices[i], slices[i + 1]];
    const [before, after] = [slices[i - 1] ?? a, slices[i + 2] ?? b];
    for (let step = 0; step < steps; step++) {
      const t = step / steps;
      const along = (key: 'wide' | 'up' | 'down' | 'x' | 'y' | 'square', other: number) => {
        const [p, q, r, s] = [before, a, b, after].map((slice) => slice[key] ?? other);
        const [pz, sz] = [before.z, after.z];
        const reach = b.z - a.z;
        // Slopes by distance, so that uneven gaps between slices do not make it swing.
        const start = ((r - p) / (b.z - pz)) * reach;
        const stop = ((s - q) / (sz - a.z)) * reach;
        return (
          (2 * t ** 3 - 3 * t * t + 1) * q + (t ** 3 - 2 * t * t + t) * start +
          (3 * t * t - 2 * t ** 3) * r + (t ** 3 - t * t) * stop
        );
      };
      result.push({
        z: a.z + (b.z - a.z) * t,
        wide: along('wide', 0),
        up: along('up', 0),
        down: along('down', 0),
        x: along('x', 0),
        y: along('y', 0),
        square: along('square', 2),
      });
    }
  }
  result.push(slices[slices.length - 1]);
  return result;
}

export class Airframe {
  private points: number[] = [];
  private normals: number[] = [];
  private colours: number[] = [];
  private finishes: number[] = [];
  /** Metres along and across each surface, and what kind it is. The paint draws its seams by these. */
  private skins: number[] = [];
  private order: number[] = [];

  get triangles() {
    return this.order.length / 3;
  }

  /**
   * Adds corners and the triangles between them, rounded wherever corners are
   * shared. `twins` are pairs of corners in one place, to be rounded together.
   */
  private add(
    points: number[],
    skins: number[],
    order: number[],
    finish: Finish,
    { twins = [] as number[][], tints = [] as (Slice | undefined)[] } = {},
  ) {
    const { colour, rough = 0.5, metal = 0.1, glow = 0, kind = BARE } = finish;
    const count = points.length / 3;
    const normals = new Float64Array(points.length);
    for (let i = 0; i < order.length; i += 3) {
      const a = order[i] * 3;
      const b = order[i + 1] * 3;
      const c = order[i + 2] * 3;
      const ux = points[b] - points[a];
      const uy = points[b + 1] - points[a + 1];
      const uz = points[b + 2] - points[a + 2];
      const vx = points[c] - points[a];
      const vy = points[c + 1] - points[a + 1];
      const vz = points[c + 2] - points[a + 2];
      const nx = uy * vz - uz * vy;
      const ny = uz * vx - ux * vz;
      const nz = ux * vy - uy * vx;
      for (let corner = 0; corner < 3; corner++) {
        const at = order[i + corner] * 3;
        normals[at] += nx;
        normals[at + 1] += ny;
        normals[at + 2] += nz;
      }
    }
    for (const [a, b] of twins) {
      for (let i = 0; i < 3; i++) normals[a * 3 + i] = normals[b * 3 + i] = normals[a * 3 + i] + normals[b * 3 + i];
    }
    const first = this.points.length / 3;
    for (let i = 0; i < count; i++) {
      const at = i * 3;
      const length = Math.hypot(normals[at], normals[at + 1], normals[at + 2]) || 1;
      this.points.push(points[at], points[at + 1], points[at + 2]);
      this.normals.push(normals[at] / length, normals[at + 1] / length, normals[at + 2] / length);
      const own = tints[i];
      const { r, g, b } = paintOf(own?.colour ?? colour);
      this.colours.push(r, g, b);
      this.finishes.push(rough, metal, own?.glow ?? glow);
      this.skins.push(skins[i * 2] ?? 0, skins[i * 2 + 1] ?? 0, kind);
    }
    for (const corner of order) this.order.push(first + corner);
  }

  /** A flat face through corners that go round it, with its front on the side where they go anticlockwise. */
  private face(corners: number[][], finish: Finish, turned = false) {
    const order: number[] = [];
    for (let i = 1; i < corners.length - 1; i++) order.push(0, ...(turned ? [i + 1, i] : [i, i + 1]));
    this.add(corners.flat(), [], order, finish);
  }

  /** A body through the given cross-sections. A larger `square` gives it flatter sides. */
  body(slices: Slice[], finish: Finish, { square = 2, sides = 16, ends = true, inside = false, lean = 0 } = {}) {
    const points: number[] = [];
    const skins: number[] = [];
    const order: number[] = [];
    const tints: Slice[] = [];
    const twins: number[][] = [];
    const across = sides + 1;
    const round = Math.max(...slices.map(({ wide, up, down }) => (wide * 2 + up + down) / 4));
    slices.forEach((slice, row) => {
      const { z, wide, up, down, y = 0, x = 0 } = slice;
      const power = 2 / (slice.square ?? square);
      for (let i = 0; i <= sides; i++) {
        // Starting underneath hides where the paint's pattern begins and ends.
        const angle = ((i % sides) / sides - 0.25) * Math.PI * 2;
        const c = Math.cos(angle);
        const s = Math.sin(angle);
        const high = Math.sign(s) * Math.abs(s) ** power * (s > 0 ? up : down);
        points.push(x + Math.sign(c) * Math.abs(c) ** power * wide, y + high, z + high * lean);
        skins.push(z, (i / sides - 0.5) * Math.PI * 2 * round);
        tints.push(slice);
        if (!row || i === sides) continue;
        const a = (row - 1) * across + i;
        const d = row * across + i;
        if (inside) order.push(a, d, a + 1, a + 1, d, d + 1);
        else order.push(a, a + 1, d, a + 1, d + 1, d);
      }
      twins.push([row * across, row * across + sides]);
    });
    this.add(points, skins, order, finish, { twins, tints });
    if (!ends) return;
    for (const row of [0, slices.length - 1]) {
      const rim = Array.from({ length: sides }, (_, i) => points.slice((row * across + i) * 3, (row * across + i) * 3 + 3));
      const { colour = finish.colour, glow = finish.glow } = slices[row];
      this.face(rim, { ...finish, colour, glow, kind: BARE }, !row);
    }
  }

  /** A flat round end that faces back, such as the inside of an engine. */
  disc(x: number, y: number, z: number, radius: number, middle: Finish, rim: Finish = middle, sides = 14) {
    const points = [x, y, z];
    const order: number[] = [];
    for (let i = 0; i < sides; i++) {
      const angle = (i / sides) * Math.PI * 2;
      points.push(x + Math.cos(angle) * radius, y + Math.sin(angle) * radius, z);
      order.push(0, i + 1, ((i + 1) % sides) + 1);
    }
    const slice = ({ colour, glow }: Finish): Slice => ({ z, wide: 0, up: 0, down: 0, colour, glow });
    const tints = [slice(middle), ...Array.from({ length: sides }, () => slice(rim))];
    this.add(points, [], order, middle, { tints });
  }

  /** A wing or a fin, or a part of one, as thick as an aerofoil is all the way along. */
  wing(root: End, tip: End, finish: Finish, shape: WingShape) {
    const { thick, chord = [0, 1], span = [0, 1], both = true, coarse = false, open = false } = shape;
    const [dx, dy] = [tip[0] - root[0], tip[1] - root[1]];
    const length = Math.hypot(dx, dy);
    // Across the plate, at right angles to the line from root to tip.
    const [ox, oy] = [-dy / length, dx / length];
    const [from, to] = chord;
    const stops = [from, ...(coarse ? COARSE_CHORD : FINE_CHORD).filter((c) => c > from && c < to), to];
    const deep = (root[3] - root[2] + tip[3] - tip[2]) / 2;
    const ends = span.map((t) => ({ t, at: between(root, tip, t), depth: thick * (1 - 0.6 * t) }));

    for (const side of both ? [1, -1] : [1]) {
      const turned = side < 0;
      const points: number[] = [];
      const skins: number[] = [];
      const order: number[] = [];
      // From the back edge over the top to the front, and home again underneath.
      const loop = [...stops.map((c) => [c, 1]).reverse(), ...stops.slice(from ? 0 : 1).map((c) => [c, -1])];
      const rims = ends.map(({ t, at: [x, y, front, back], depth }) =>
        loop.map(([c, up]) => {
          const off = up * bulge(c) * depth;
          skins.push(c * deep, t * length);
          return [(x + ox * off) * side, y + oy * off, front + (back - front) * c];
        }),
      );
      points.push(...rims.flat(2));
      const count = loop.length;
      const top = stops.length - 1;
      for (let i = 0; i < count - 1; i++) {
        // A cut front is closed by a face of its own.
        if (from && i === top) continue;
        const [a, b] = [i, i + count];
        order.push(...(turned ? [a, a + 1, b, a + 1, b + 1, b] : [a, b, a + 1, a + 1, b, b + 1]));
      }
      this.add(points, skins, order, finish);
      const [near, far] = rims;
      if (from) this.face([near[top], near[top + 1], far[top + 1], far[top]], GAP, !turned);
      this.face([near[0], far[0], far[count - 1], near[count - 1]], to < 1 ? GAP : finish, !turned);
      if (open) continue;
      this.face(far, finish.kind === undefined ? finish : { ...finish, kind: BARE }, turned);
      if (span[0]) this.face(near, GAP, !turned);
    }
  }

  /** The hot end of an engine: separate plates around a ring, each a little rounded and pointed. */
  petals(x: number, y: number, rows: Slice[], count: number, finish: Finish) {
    const step = (Math.PI * 2) / count;
    for (let i = 0; i < count; i++) {
      const middle = (i + 0.5) * step;
      const points: number[] = [];
      const order: number[] = [];
      const tints: Slice[] = [];
      rows.forEach((row, index) => {
        const last = index === rows.length - 1;
        for (const [turn, sink, back] of [[-0.45, 0.05, 0], [-0.42, 0.012, 0], [0, 0, 0.09], [0.42, 0.012, 0], [0.45, 0.05, 0]]) {
          const angle = middle + turn * step;
          const radius = row.wide - sink;
          points.push(x + Math.cos(angle) * radius, y + Math.sin(angle) * radius, row.z + (last ? back : 0));
          tints.push(row);
        }
        if (!index) return;
        for (let j = 0; j < 4; j++) {
          const [a, d] = [(index - 1) * 5 + j, index * 5 + j];
          order.push(a, a + 1, d, a + 1, d + 1, d);
        }
      });
      this.add(points, [], order, finish, { tints });
    }
  }

  build() {
    const geometry = new BufferGeometry();
    for (const [name, values] of [
      ['position', this.points],
      ['normal', this.normals],
      ['color', this.colours],
      ['finish', this.finishes],
      ['skin', this.skins],
    ] as const) {
      geometry.setAttribute(name, new BufferAttribute(new Float32Array(values), 3));
    }
    geometry.setIndex(new BufferAttribute(new Uint16Array(this.order), 1));
    geometry.computeBoundingSphere();
    return geometry;
  }
}
