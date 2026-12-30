/**
 * A small sculptor's kit. A solid is a function that says how far a point is
 * from its surface (less than 0 inside), so solids can melt into each other
 * like clay. `sculpt` lays a mesh over them. Nothing here needs three.js.
 */

export type Point = readonly [x: number, y: number, z: number];

export interface Solid {
  away(x: number, y: number, z: number): number;
  /** The corners of a box that holds it. */
  low: Point;
  high: Point;
}

/** Which two bones hold a point, and how much of it the second one holds. */
export type Skin = readonly [bone: number, other: number, share: number];

export interface Piece {
  solid: Solid;
  /** 0xrrggbb, or how it changes from place to place. */
  colour: number | ((x: number, y: number, z: number) => number);
  skin: number | ((x: number, y: number, z: number) => Skin);
  /** Metres between corners of the mesh. */
  step: number;
  /** A number for the material to use as it likes. */
  extra?: number;
  /** Pieces of the same company throw shade on each other. */
  company?: number;
  /** Metal and glass, which are drawn with a highlight. */
  hard?: boolean;
  /** Made for the right side: the left one is added, on the bones that come just before. */
  twin?: boolean;
}

export interface Sculpture {
  position: Float32Array;
  normal: Float32Array;
  /** Colour, linear, and how open the place is. */
  tint: Float32Array;
  /** The two bones, the share of the second, and `extra`. */
  skin: Float32Array;
  index: Uint32Array;
}

const { abs, cos, max, min, sin, sqrt } = Math;
/** `Math.hypot` takes care of numbers that never come up here, and is many times slower. */
const hypot = (x: number, y: number, z = 0) => sqrt(x * x + y * y + z * z);
const within = (value: number, low: number, high: number) => max(low, min(high, value));
const boxed = (at: Point, half: Point) => ({
  low: [at[0] - half[0], at[1] - half[1], at[2] - half[2]] as Point,
  high: [at[0] + half[0], at[1] + half[1], at[2] + half[2]] as Point,
});

export const egg = (at: Point, radii: Point): Solid => {
  const [cx, cy, cz] = at;
  const [a, b, c] = radii;
  return {
    ...boxed(at, radii),
    away(x, y, z) {
      const [u, v, w] = [(x - cx) / a, (y - cy) / b, (z - cz) / c];
      const near = hypot(u, v, w);
      const slope = hypot(u / a, v / b, w / c);
      return slope < 1e-6 ? -min(a, b, c) : (near * (near - 1)) / slope;
    },
  };
};

export const ball = (at: Point, radius: number) => egg(at, [radius, radius, radius]);

/** A round limb from one point to another, which may grow thinner. */
export const limb = (a: Point, b: Point, ra: number, rb = ra): Solid => {
  const [dx, dy, dz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const long = dx * dx + dy * dy + dz * dz || 1;
  return {
    low: [min(a[0] - ra, b[0] - rb), min(a[1] - ra, b[1] - rb), min(a[2] - ra, b[2] - rb)],
    high: [max(a[0] + ra, b[0] + rb), max(a[1] + ra, b[1] + rb), max(a[2] + ra, b[2] + rb)],
    away(x, y, z) {
      const [px, py, pz] = [x - a[0], y - a[1], z - a[2]];
      const t = within((px * dx + py * dy + pz * dz) / long, 0, 1);
      return hypot(px - dx * t, py - dy * t, pz - dz * t) - ra - (rb - ra) * t;
    },
  };
};

/** A limb through many points, each with its own radius. */
export const vine = (knots: readonly (readonly [x: number, y: number, z: number, radius: number])[], melt = 0.01) =>
  join(
    melt,
    ...knots.slice(1).map(([x, y, z, r], i) => {
      const [px, py, pz, pr] = knots[i];
      return limb([px, py, pz], [x, y, z], pr, r);
    }),
  );

/** A box with rounded edges. */
export const block = (at: Point, half: Point, round = 0.01): Solid => ({
  ...boxed(at, half),
  away(x, y, z) {
    const u = abs(x - at[0]) - half[0] + round;
    const v = abs(y - at[1]) - half[1] + round;
    const w = abs(z - at[2]) - half[2] + round;
    return hypot(max(u, 0), max(v, 0), max(w, 0)) + min(max(u, v, w), 0) - round;
  },
});

/** A ring that lies flat, `deep` along z where that differs from `wide` along x. */
export const ring = (at: Point, wide: number, deep: number, thick: number, tall = thick): Solid => ({
  ...boxed(at, [wide + thick, tall, deep + thick]),
  away(x, y, z) {
    const [u, w] = [x - at[0], z - at[2]];
    const far = hypot(u, w) || 1e-6;
    const edge = 1 / hypot(u / far / wide, w / far / deep);
    return hypot(far - edge, ((y - at[1]) * thick) / tall) - thick;
  },
});

/** A flat shape cut out of a board: its outline is given along z and y, and it is `half` thick to each side. */
export const board = (
  outline: readonly (readonly [z: number, y: number])[],
  half: number,
  round = 0.003,
  x0 = 0,
): Solid => {
  const zs = outline.map(([z]) => z);
  const ys = outline.map(([, y]) => y);
  return {
    low: [x0 - half, min(...ys), min(...zs)],
    high: [x0 + half, max(...ys), max(...zs)],
    away(x, y, z) {
      let near = Infinity;
      let inside = false;
      for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
        const [az, ay] = outline[i];
        const [bz, by] = outline[j];
        const [ez, ey, wz, wy] = [bz - az, by - ay, z - az, y - ay];
        const t = within((wz * ez + wy * ey) / (ez * ez + ey * ey), 0, 1);
        near = min(near, (wz - ez * t) ** 2 + (wy - ey * t) ** 2);
        if (ay > y !== by > y && wz < (ez * wy) / ey) inside = !inside;
      }
      const flat = (inside ? -1 : 1) * sqrt(near) + round;
      const side = abs(x - x0) - half + round;
      return hypot(max(flat, 0), max(side, 0)) + min(max(flat, side), 0) - round;
    },
  };
};

const melted = (a: number, b: number, melt: number) => {
  const h = max(melt - abs(a - b), 0);
  return min(a, b) - (melt ? (h * h) / melt / 4 : 0);
};

export function join(melt: number, ...solids: Solid[]): Solid {
  const edge = (pick: (...values: number[]) => number, side: 'low' | 'high', grow: number) =>
    [0, 1, 2].map((axis) => pick(...solids.map((solid) => solid[side][axis])) + grow) as unknown as Point;
  return {
    low: edge(min, 'low', -melt / 4),
    high: edge(max, 'high', melt / 4),
    away(x, y, z) {
      let near = solids[0].away(x, y, z);
      for (let i = 1; i < solids.length; i++) near = melted(near, solids[i].away(x, y, z), melt);
      return near;
    },
  };
}

/** What is left of `solid` without `tool`. */
export const cut = (solid: Solid, tool: Solid, melt = 0.004): Solid => ({
  ...solid,
  away: (x, y, z) => -melted(-solid.away(x, y, z), tool.away(x, y, z), melt),
});

/** Only what is in both. */
export const both = (a: Solid, b: Solid, melt = 0.004): Solid => ({
  low: a.low.map((value, axis) => max(value, b.low[axis])) as unknown as Point,
  high: a.high.map((value, axis) => min(value, b.high[axis])) as unknown as Point,
  away: (x, y, z) => -melted(-a.away(x, y, z), -b.away(x, y, z), melt),
});

/** The same solid with a thicker skin. */
export const swell = (solid: Solid, by: number): Solid => ({
  low: solid.low.map((value) => value - by) as unknown as Point,
  high: solid.high.map((value) => value + by) as unknown as Point,
  away: (x, y, z) => solid.away(x, y, z) - by,
});

/** Something worn over a solid: the room between two distances from it. */
export const coat = (solid: Solid, inner: number, outer: number): Solid => ({
  ...swell(solid, outer),
  away(x, y, z) {
    const far = solid.away(x, y, z);
    return max(far - outer, inner - far);
  },
});

/** Pushed in and out from place to place: folds, dents, bark. `by` may be no more than `most`. */
export const worked = (solid: Solid, most: number, by: (x: number, y: number, z: number) => number): Solid => ({
  ...swell(solid, most),
  away: (x, y, z) => solid.away(x, y, z) - by(x, y, z),
});

/** Everything on one side: below `height(x, z)`. */
export const below = (box: Solid, height: (x: number, z: number) => number): Solid => ({
  low: box.low,
  high: box.high,
  away: (x, y, z) => y - height(x, z),
});

/** Turned about its own origin (x first, then y, then z), then put somewhere. */
export function placed(solid: Solid, at: Point, [rx, ry, rz]: Point = [0, 0, 0]): Solid {
  const [cx, sx, cy, sy, cz, sz] = [cos(rx), sin(rx), cos(ry), sin(ry), cos(rz), sin(rz)];
  const rows = [
    [cz * cy, cz * sy * sx - sz * cx, cz * sy * cx + sz * sx],
    [sz * cy, sz * sy * sx + cz * cx, sz * sy * cx - cz * sx],
    [-sy, cy * sx, cy * cx],
  ];
  const [low, high] = [
    [1e9, 1e9, 1e9],
    [-1e9, -1e9, -1e9],
  ];
  for (let corner = 0; corner < 8; corner++) {
    const from = [0, 1, 2].map((axis) => (corner & (1 << axis) ? solid.high : solid.low)[axis]);
    rows.forEach((row, axis) => {
      const value = at[axis] + row[0] * from[0] + row[1] * from[1] + row[2] * from[2];
      low[axis] = min(low[axis], value);
      high[axis] = max(high[axis], value);
    });
  }
  const [[a, b, c], [d, e, f], [g, h, i]] = rows;
  return {
    low: low as unknown as Point,
    high: high as unknown as Point,
    away(px, py, pz) {
      const [x, y, z] = [px - at[0], py - at[1], pz - at[2]];
      return solid.away(a * x + d * y + g * z, b * x + e * y + h * z, c * x + f * y + i * z);
    },
  };
}

/** The skin of a limb that hangs down through some bones, which hand over to each other at `joints`. */
export const hanging =
  (bones: readonly number[], joints: readonly number[], soft: number) =>
  (_x: number, y: number): Skin => {
    for (let i = 0; i < joints.length; i++) {
      const share = within((joints[i] - y) / soft / 2 + 0.5, 0, 1);
      if (share < 1) return [bones[i], bones[i + 1], share * share * (3 - 2 * share)];
    }
    return [bones[joints.length], 0, 0];
  };

const linear = (part: number) => (part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4);
const BLOCK = 4;
/** The four cells round an edge along each axis, in turn. */
const ROUND = [
  [0, 1, 0, 0, 0, 1],
  [0, 0, 1, 1, 0, 0],
  [1, 0, 0, 0, 1, 0],
];

/** How far from a piece others still darken it. */
const SHADE = 0.12;

/**
 * Lays a mesh over each piece. The colours, bones and shade are worked out for
 * each corner; `all` throw the shade. `coarse` makes every step that much longer.
 */
export function sculpt(pieces: readonly Piece[], all = pieces, coarse = 1): Sculpture {
  const position: number[] = [];
  const normal: number[] = [];
  const tint: number[] = [];
  const skin: number[] = [];
  const index: number[] = [];
  const mirror = (firstCorner: number, firstIndex: number) => {
    const [corners, ends] = [position.length / 3, index.length];
    for (let i = firstCorner; i < corners; i++) {
      position.push(-position[i * 3], position[i * 3 + 1], position[i * 3 + 2]);
      normal.push(-normal[i * 3], normal[i * 3 + 1], normal[i * 3 + 2]);
      for (let k = 0; k < 4; k++) tint.push(tint[i * 4 + k]);
      skin.push(skin[i * 4] - 1, skin[i * 4 + 1] - 1, skin[i * 4 + 2], skin[i * 4 + 3]);
    }
    for (let i = firstIndex; i < ends; i += 3) {
      const [a, b, c] = [index[i], index[i + 1], index[i + 2]].map((corner) => corner + corners - firstCorner);
      index.push(a, c, b);
    }
  };

  for (const piece of pieces) {
    const { away, low, high } = piece.solid;
    const { extra = 0 } = piece;
    const step = piece.step * coarse;
    const [firstCorner, firstIndex] = [position.length / 3, index.length];
    const from = low.map((value) => value - step * 1.5);
    const [nx, ny, nz] = high.map((value, axis) => Math.ceil((value + step * 1.5 - from[axis]) / step) + 1);
    const values = new Float32Array(nx * ny * nz);
    const deep = nx * ny;
    const at = (i: number, j: number, k: number) => (k * ny + j) * nx + i;
    // Whole blocks that are far from the surface are asked about only once.
    const reach = (BLOCK - 1) * 0.5 * sqrt(3) * step * 1.25 + step;
    for (let k = 0; k < nz; k += BLOCK)
      for (let j = 0; j < ny; j += BLOCK)
        for (let i = 0; i < nx; i += BLOCK) {
          const [ie, je, ke] = [min(i + BLOCK, nx), min(j + BLOCK, ny), min(k + BLOCK, nz)];
          const half = (BLOCK - 1) / 2;
          const middle = away(from[0] + (i + half) * step, from[1] + (j + half) * step, from[2] + (k + half) * step);
          const far = abs(middle) > reach;
          for (let c = k; c < ke; c++)
            for (let b = j; b < je; b++)
              for (let a = i; a < ie; a++) {
                values[at(a, b, c)] = far ? middle : away(from[0] + a * step, from[1] + b * step, from[2] + c * step);
              }
        }

    const company = all.filter(
      ({ company: other, solid }) =>
        other !== undefined &&
        other === piece.company &&
        solid.low.every((value, axis) => value < high[axis] + SHADE && solid.high[axis] > low[axis] - SHADE),
    );
    const corners = new Int32Array(nx * ny * nz).fill(-1);
    const e = step * 0.3;
    for (let k = 0; k < nz - 1; k++)
      for (let j = 0; j < ny - 1; j++)
        for (let i = 0; i < nx - 1; i++) {
          // Most cells are all in or all out.
          const cell = at(i, j, k);
          const inside =
            +(values[cell] < 0) +
            +(values[cell + 1] < 0) +
            +(values[cell + nx] < 0) +
            +(values[cell + nx + 1] < 0) +
            +(values[cell + deep] < 0) +
            +(values[cell + deep + 1] < 0) +
            +(values[cell + deep + nx] < 0) +
            +(values[cell + deep + nx + 1] < 0);
          if (inside === 0 || inside === 8) continue;
          let [count, sx, sy, sz] = [0, 0, 0, 0];
          for (let axis = 0; axis < 3; axis++)
            for (let side = 0; side < 4; side++) {
              const [u, v] = [side & 1, side >> 1];
              const [a, b, c] = axis === 0 ? [0, u, v] : axis === 1 ? [u, 0, v] : [u, v, 0];
              const one = values[at(i + a, j + b, k + c)];
              const two = values[at(i + a + +(axis === 0), j + b + +(axis === 1), k + c + +(axis === 2))];
              if (one < 0 === two < 0) continue;
              const t = one / (one - two);
              sx += a + (axis === 0 ? t : 0);
              sy += b + (axis === 1 ? t : 0);
              sz += c + (axis === 2 ? t : 0);
              count++;
            }
          let x = from[0] + (i + sx / count) * step;
          let y = from[1] + (j + sy / count) * step;
          let z = from[2] + (k + sz / count) * step;
          let [gx, gy, gz] = [0, 1, 0];
          for (let turn = 0; turn < 2; turn++) {
            gx = away(x + e, y, z) - away(x - e, y, z);
            gy = away(x, y + e, z) - away(x, y - e, z);
            gz = away(x, y, z + e) - away(x, y, z - e);
            const long = hypot(gx, gy, gz) || 1;
            [gx, gy, gz] = [gx / long, gy / long, gz / long];
            if (turn === 1) break;
            // Back onto the surface, but never out of reach of its own cell.
            const off = within(away(x, y, z), -step * 0.6, step * 0.6);
            [x, y, z] = [x - gx * off, y - gy * off, z - gz * off];
          }
          corners[cell] = position.length / 3;
          position.push(x, y, z);
          normal.push(gx, gy, gz);
          let shut = 0;
          for (const [far, weight] of [
            [0.02, 0.35],
            [0.05, 0.4],
            [SHADE, 0.45],
          ]) {
            const [px, py, pz] = [x + gx * far, y + gy * far, z + gz * far];
            let near = far;
            for (const { solid } of company) {
              const { low: l, high: h } = solid;
              const outside = max(l[0] - px, px - h[0], l[1] - py, py - h[1], l[2] - pz, pz - h[2]);
              if (outside < near) near = min(near, solid.away(px, py, pz));
            }
            shut += within(1 - near / far, 0, 1.2) * weight;
          }
          const hex = typeof piece.colour === 'number' ? piece.colour : piece.colour(x, y, z);
          tint.push(linear((hex >> 16) / 255), linear(((hex >> 8) & 255) / 255), linear((hex & 255) / 255));
          tint.push(within(1 - shut * 0.75, 0.25, 1));
          skin.push(...(typeof piece.skin === 'number' ? [piece.skin, 0, 0] : piece.skin(x, y, z)), extra);
        }

    for (let k = 1; k < nz - 1; k++)
      for (let j = 1; j < ny - 1; j++)
        for (let i = 1; i < nx - 1; i++) {
          const cell = at(i, j, k);
          const here = values[cell] < 0;
          for (let axis = 0; axis < 3; axis++) {
            const there = values[cell + (axis === 0 ? 1 : axis === 1 ? nx : deep)] < 0;
            if (here === there) continue;
            const [ux, uy, uz, vx, vy, vz] = ROUND[axis];
            const a = corners[cell];
            const b = corners[at(i - ux, j - uy, k - uz)];
            const c = corners[at(i - ux - vx, j - uy - vy, k - uz - vz)];
            const d = corners[at(i - vx, j - vy, k - vz)];
            if (here) index.push(a, b, c, a, c, d);
            else index.push(a, c, b, a, d, c);
          }
        }
    if (piece.twin) mirror(firstCorner, firstIndex);
  }
  return {
    position: new Float32Array(position),
    normal: new Float32Array(normal),
    tint: new Float32Array(tint),
    skin: new Float32Array(skin),
    index: new Uint32Array(index),
  };
}

/** One sculpture in two parts: `hard` pieces are drawn with a highlight. */
export interface Shapes {
  soft: Sculpture;
  hard: Sculpture;
}

export const shapesOf = (pieces: readonly Piece[], coarse: number): Shapes => ({
  soft: sculpt(
    pieces.filter((piece) => !piece.hard),
    pieces,
    coarse,
  ),
  hard: sculpt(
    pieces.filter((piece) => piece.hard),
    pieces,
    coarse,
  ),
});
