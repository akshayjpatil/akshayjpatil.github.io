/** Cuts stone: rough boulders, worn blocks and round drums, each a few flat planes with a light, worn edge. */
import { BufferAttribute, BufferGeometry, Color } from 'three/webgpu';
import { randomFrom } from '../jet/noise';

export type Point = readonly [x: number, y: number, z: number];
/** Moves a corner of a piece to where the piece belongs. */
export type Placer = (point: Point) => Point;

export interface Plane {
  normal: Point;
  /** How far out it is from the piece's middle. */
  away: number;
}

export interface Finish {
  colour: number;
  /** 0 to 1: how readily moss takes to it. */
  moss?: number;
}

const dot = (a: Point, b: Point) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Point, b: Point): Point => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const minus = (a: Point, b: Point): Point => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const unit = (v: Point): Point => {
  const long = Math.hypot(...v) || 1;
  return [v[0] / long, v[1] / long, v[2] / long];
};
const between = (a: Point, b: Point, t: number): Point => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

export const still: Placer = (point) => point;

/** Moves a piece to `at`, tipped over by `tilt` toward x and then turned by `yaw`. */
export const placed = (at: Point, yaw = 0, tilt = 0): Placer => {
  const [c, s] = [Math.cos(yaw), Math.sin(yaw)];
  const [ct, st] = [Math.cos(tilt), Math.sin(tilt)];
  return ([x, y, z]) => {
    const [tx, ty] = [x * ct + y * st, y * ct - x * st];
    return [at[0] + tx * c + z * s, at[1] + ty, at[2] + z * c - tx * s];
  };
};

/** Collects pieces of stone. */
export class Masonry {
  private points: number[] = [];
  private normals: number[] = [];
  private colours: number[] = [];
  /** Metres to the nearest edge, and how much moss likes it. */
  private wear: number[] = [];

  private corner(point: Point, normal: Point, colour: Color, tone: number, edge: number, moss: number) {
    this.points.push(...point);
    this.normals.push(...normal);
    this.colours.push(colour.r * tone, colour.g * tone, colour.b * tone);
    this.wear.push(edge, moss);
  }

  /** A flat face, its corners anticlockwise as seen from outside. */
  face(corners: readonly Point[], { colour, moss = 0.5 }: Finish, tone = 1) {
    const count = corners.length;
    const [x, y, z] = corners.reduce<Point>((sum, p) => [sum[0] + p[0], sum[1] + p[1], sum[2] + p[2]], [0, 0, 0]);
    const heart: Point = [x / count, y / count, z / count];
    // By all of its corners, because two of them may be in nearly the same place.
    const normal = unit(
      corners.reduce<Point>((sum, a, i) => {
        const part = cross(minus(a, heart), minus(corners[(i + 1) % count], heart));
        return [sum[0] + part[0], sum[1] + part[1], sum[2] + part[2]];
      }, [0, 0, 0]),
    );
    const paint = new Color(colour);
    corners.forEach((a, i) => {
      const b = corners[(i + 1) % count];
      const inward = Math.hypot(...cross(unit(minus(b, a)), minus(heart, a)));
      this.corner(heart, normal, paint, tone, inward, moss);
      this.corner(a, normal, paint, tone, 0, moss);
      this.corner(b, normal, paint, tone, 0, moss);
    });
  }

  /** Whatever is left when everything beyond each plane is cut away. */
  cut(planes: readonly Plane[], place: Placer, finish: Finish, tone = 1) {
    planes.forEach((plane, own) => {
      const { normal, away } = plane;
      const side = unit(cross(Math.abs(normal[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0], normal));
      const up = cross(normal, side);
      const wide = 50;
      let corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]): Point => {
        const on = (k: 0 | 1 | 2) => normal[k] * away + (side[k] * u + up[k] * v) * wide;
        return [on(0), on(1), on(2)];
      });
      planes.forEach((other, index) => {
        if (index === own) return;
        const beyond = corners.map((point) => dot(point, other.normal) - other.away);
        corners = corners.flatMap((point, i) => {
          const next = (i + 1) % corners.length;
          const kept = beyond[i] <= 0 ? [point] : [];
          if (beyond[i] <= 0 !== beyond[next] <= 0) {
            kept.push(between(point, corners[next], beyond[i] / (beyond[i] - beyond[next])));
          }
          return kept;
        });
      });
      if (corners.length > 2) this.face(corners.map(place), finish, tone);
    });
  }

  /** A rough stone that reaches about `half` metres each way from its middle. */
  rough(half: Point, seed: number, place: Placer, finish: Finish, faces = 20) {
    const random = randomFrom(seed);
    const planes = Array.from({ length: faces }, (_, i): Plane => {
      const up = 1 - ((i + 0.5) / faces) * 2 + (random() - 0.5) * 0.2;
      const turn = i * 2.4 + random() * 0.9;
      const flat = Math.sqrt(Math.max(0, 1 - up * up));
      const normal = unit([Math.cos(turn) * flat, up, Math.sin(turn) * flat]);
      const reach = Math.hypot(normal[0] * half[0], normal[1] * half[1], normal[2] * half[2]);
      return { normal, away: reach * (0.78 + random() * 0.24) };
    });
    this.cut(planes, place, finish);
  }

  /** A squared block with rubbed edges and a chip or two out of its corners. `half` is from its middle to its sides. */
  block([x, y, z]: Point, seed: number, place: Placer, finish: Finish, worn = 1) {
    const random = randomFrom(seed);
    const planes: Plane[] = [];
    const cutAt = (toward: Point, off: number) => {
      const normal = unit(toward);
      planes.push(
        { normal, away: Math.abs(normal[0]) * x + Math.abs(normal[1]) * y + Math.abs(normal[2]) * z - off * worn }
      );
    };
    for (const side of [-1, 1]) {
      cutAt([side, 0, 0], 0);
      cutAt([0, side, 0], 0);
      cutAt([0, 0, side], 0);
      for (const other of [-1, 1]) {
        for (const edge of [[side, other, 0], [side, 0, other], [0, side, other]] as const) {
          if (random() > 0.25) cutAt(edge, 0.015 + random() ** 2 * 0.08);
        }
        if (random() < 0.4) cutAt([side, random() < 0.5 ? 1 : -1, other], 0.05 + random() * 0.14);
      }
    }
    this.cut(planes, place, finish, 0.9 + random() * 0.18);
  }

  /** An upright piece with flat sides all round. `slants` cut its top off askew, as where it broke. */
  prism(options: {
    sides: number;
    radius: number;
    low: number;
    high: number;
    /** Metres that it narrows for each metre up. */
    taper?: number;
    slants?: readonly Plane[];
    place?: Placer;
    finish: Finish;
    tone?: number;
  }) {
    const { sides, radius, low, high, taper = 0, slants = [], place = still, finish, tone } = options;
    const planes: Plane[] = [{ normal: [0, 1, 0], away: high }, { normal: [0, -1, 0], away: -low }, ...slants];
    for (let i = 0; i < sides; i++) {
      const angle = (i / sides) * Math.PI * 2;
      const away = (radius + low * taper) / Math.hypot(1, taper);
      planes.push({ normal: unit([Math.cos(angle), taper, Math.sin(angle)]), away });
    }
    this.cut(planes, place, finish, tone);
  }

  /** Something turned on a wheel, from its foot up. `grooves` are flutes cut into its sides. */
  turned(
    profile: readonly (readonly [radius: number, y: number])[],
    sides: number,
    place: Placer,
    finish: Finish,
    grooves = 0,
  ) {
    const paint = new Color(finish.colour);
    const { moss = 0.5 } = finish;
    const ring = ([radius, y]: readonly [number, number], side: number) => {
      const angle = (side / sides) * Math.PI * 2;
      const reach = radius * (side % 2 ? 1 - grooves : 1);
      return place([Math.cos(angle) * reach, y, Math.sin(angle) * reach]);
    };
    for (let i = 1; i < profile.length; i++) {
      for (let side = 0; side < sides; side++) {
        const [low, high] = [profile[i - 1], profile[i]];
        const corners = [ring(low, side), ring(high, side), ring(high, side + 1), ring(low, side + 1)];
        const normal = unit(cross(minus(corners[2], corners[0]), minus(corners[3], corners[1])));
        for (const n of [0, 1, 2, 0, 2, 3]) {
          const deep = grooves && (side + (n > 1 ? 1 : 0)) % 2;
          this.corner(corners[n], normal, paint, deep ? 0.72 : 1, 1, moss);
        }
      }
    }
  }

  /**
   * The mark of the people who lit the beacons, in shallow relief: a sun that
   * rises over three waves. `on` takes right, up and out of the wall.
   */
  mark(size: number, on: Placer, finish: Finish) {
    const deep = 0.08 * size;
    const strip = (at: (t: number) => readonly [number, number], wide: number, steps: number) => {
      const points = Array.from({ length: steps + 1 }, (_, i) => at(i / steps));
      const edge = (i: number, side: number, out: number): Point => {
        const [before, after] = [points[Math.max(0, i - 1)], points[Math.min(steps, i + 1)]];
        const [x, y] = [after[0] - before[0], after[1] - before[1]];
        const reach = (side * wide * (out ? 0.5 : 0.8)) / (Math.hypot(x, y) || 1);
        return on([(points[i][0] - y * reach) * size, (points[i][1] + x * reach) * size, out]);
      };
      for (let i = 0; i < steps; i++) {
        this.face([edge(i, -1, deep), edge(i + 1, -1, deep), edge(i + 1, 1, deep), edge(i, 1, deep)], finish, 1.15);
        this.face([edge(i, 1, deep), edge(i + 1, 1, deep), edge(i + 1, 1, 0), edge(i, 1, 0)], finish, 0.7);
        this.face([edge(i, -1, 0), edge(i + 1, -1, 0), edge(i + 1, -1, deep), edge(i, -1, deep)], finish, 0.7);
      }
    };
    const [low, high] = [-0.12, Math.PI + 0.12];
    const steps = 12;
    const rim = (reach: number, out: number) =>
      Array.from({ length: steps + 1 }, (_, i): Point => {
        const angle = low + ((high - low) * i) / steps;
        return on([Math.cos(angle) * reach * size, Math.sin(angle) * reach * size, out]);
      });
    const [top, foot] = [rim(0.48, deep), rim(0.53, 0)];
    this.face(top, finish, 1.18);
    for (let i = 1; i <= steps; i++) this.face([foot[i - 1], foot[i], top[i], top[i - 1]], finish, 0.75);
    strip((t) => [Math.cos(high - (high - low) * t) * 0.74, Math.sin(high - (high - low) * t) * 0.74], 0.09, 14);
    for (let i = 0; i < 3; i++) {
      strip((t) => [(t - 0.5) * (1.9 - i * 0.3), -0.27 - i * 0.24 + Math.sin(t * Math.PI * (6 - i)) * 0.06], 0.1, 14);
    }
  }

  build() {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(this.points), 3));
    geometry.setAttribute('normal', new BufferAttribute(new Float32Array(this.normals), 3));
    geometry.setAttribute('colour', new BufferAttribute(new Float32Array(this.colours), 3));
    geometry.setAttribute('wear', new BufferAttribute(new Float32Array(this.wear), 2));
    return geometry;
  }
}
