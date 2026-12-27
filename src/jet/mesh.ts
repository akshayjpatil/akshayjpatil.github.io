/**
 * The two jets, built from a few tapered shapes. Models face +x with y up and
 * z towards the viewer, and are about two units long.
 */

type Vec3 = readonly [number, number, number];

/** What a face is made of. The shader picks its colour by this number. */
const BODY = 0;
const ACCENT = 1;
const GLASS = 2;
const NOZZLE = 3;

/** Position, normal, material. */
export const FLOATS_PER_VERTEX = 7;

const subtract = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const mirror = ([x, y, z]: Vec3): Vec3 => [x, y, -z];

class Builder {
  readonly data: number[] = [];

  /** A flat triangle whose lit side faces away from `inside`. */
  triangle(a: Vec3, b: Vec3, c: Vec3, inside: Vec3, material: number) {
    let normal = cross(subtract(b, a), subtract(c, a));
    const length = Math.hypot(...normal);
    if (length < 1e-9) return;
    const side = dot(normal, subtract(a, inside)) < 0 ? -1 : 1;
    normal = [(normal[0] * side) / length, (normal[1] * side) / length, (normal[2] * side) / length];
    for (const point of [a, b, c]) this.data.push(...point, ...normal, material);
  }

  quad(a: Vec3, b: Vec3, c: Vec3, d: Vec3, inside: Vec3, material: number) {
    this.triangle(a, b, c, inside, material);
    this.triangle(a, c, d, inside, material);
  }

  /** A tube through `rings` of [x, half width, half height, centre y]. */
  tube(rings: [number, number, number, number][], z: number, material: number, sides = 12) {
    const point = (ring: number, side: number): Vec3 => {
      const [x, width, height, y] = rings[ring];
      const angle = (side / sides) * Math.PI * 2;
      return [x, y + Math.sin(angle) * height, z + Math.cos(angle) * width];
    };
    for (let ring = 0; ring < rings.length - 1; ring++) {
      const middle: Vec3 = [
        (rings[ring][0] + rings[ring + 1][0]) / 2,
        (rings[ring][3] + rings[ring + 1][3]) / 2,
        z,
      ];
      for (let side = 0; side < sides; side++) {
        this.quad(
          point(ring, side),
          point(ring, side + 1),
          point(ring + 1, side + 1),
          point(ring + 1, side),
          middle,
          material,
        );
      }
    }
  }

  /** A wing or tail: sharp at both edges and thickest along its middle. */
  fin(rootFront: Vec3, tipFront: Vec3, tipBack: Vec3, rootBack: Vec3, thickness: number, material: number) {
    const across = cross(subtract(tipFront, rootFront), subtract(rootBack, rootFront));
    const length = Math.hypot(...across);
    const lift = (a: Vec3, b: Vec3, amount: number): Vec3 => [
      a[0] * 0.6 + b[0] * 0.4 + (across[0] / length) * amount,
      a[1] * 0.6 + b[1] * 0.4 + (across[1] / length) * amount,
      a[2] * 0.6 + b[2] * 0.4 + (across[2] / length) * amount,
    ];
    const inside = lift(lift(rootFront, rootBack, 0), lift(tipFront, tipBack, 0), 0);
    for (const side of [thickness, -thickness]) {
      const root = lift(rootFront, rootBack, side);
      const tip = lift(tipFront, tipBack, side * 0.25);
      this.quad(rootFront, tipFront, tip, root, inside, material);
      this.quad(root, tip, tipBack, rootBack, inside, material);
    }
  }

  fins(rootFront: Vec3, tipFront: Vec3, tipBack: Vec3, rootBack: Vec3, thickness: number, material: number) {
    this.fin(rootFront, tipFront, tipBack, rootBack, thickness, material);
    this.fin(mirror(rootFront), mirror(tipFront), mirror(tipBack), mirror(rootBack), thickness, material);
  }
}

/** Twin engines, twin canted tails and swept wings. */
function playerJet() {
  const jet = new Builder();
  jet.tube(
    [
      [1.12, 0, 0, -0.02],
      [0.95, 0.035, 0.03, -0.015],
      [0.7, 0.075, 0.068, 0],
      [0.42, 0.105, 0.1, 0.012],
      [0.1, 0.13, 0.115, 0.012],
      [-0.4, 0.15, 0.1, 0],
      [-0.86, 0.12, 0.07, 0],
    ],
    0,
    BODY,
  );
  jet.tube(
    [
      [0.7, 0, 0, 0.06],
      [0.6, 0.045, 0.06, 0.08],
      [0.44, 0.062, 0.088, 0.1],
      [0.26, 0.055, 0.07, 0.1],
      [0.02, 0, 0, 0.11],
    ],
    0,
    GLASS,
    10,
  );
  for (const z of [0.12, -0.12]) {
    jet.tube(
      [
        [0.34, 0.03, 0.05, -0.02],
        [0.3, 0.07, 0.085, -0.025],
        [-0.5, 0.085, 0.09, -0.01],
        [-0.92, 0.07, 0.072, 0],
      ],
      z,
      BODY,
      8,
    );
    jet.tube(
      [
        [-0.92, 0.068, 0.07, 0],
        [-1.06, 0.05, 0.052, 0],
        [-1.0, 0, 0, 0],
      ],
      z,
      NOZZLE,
      10,
    );
  }
  // Leading edge extensions, wings, wingtips, tailplanes and tails.
  jet.fins([0.62, 0.02, 0.06], [0.22, 0.02, 0.24], [0, 0.02, 0.24], [0, 0.02, 0.08], 0.02, BODY);
  jet.fins([0.24, 0.02, 0.14], [-0.42, 0, 0.82], [-0.64, 0, 0.82], [-0.6, 0.02, 0.14], 0.035, BODY);
  jet.fins([-0.38, 0, 0.8], [-0.46, 0, 0.88], [-0.7, 0, 0.88], [-0.64, 0, 0.8], 0.02, ACCENT);
  jet.fins([-0.68, 0, 0.16], [-0.98, -0.01, 0.48], [-1.14, -0.01, 0.48], [-1.0, 0, 0.16], 0.02, BODY);
  jet.fins([-0.42, 0.06, 0.13], [-0.8, 0.36, 0.22], [-0.98, 0.36, 0.22], [-0.86, 0.06, 0.13], 0.022, BODY);
  jet.fins([-0.79, 0.35, 0.217], [-0.86, 0.43, 0.24], [-1.02, 0.43, 0.24], [-0.98, 0.35, 0.217], 0.014, ACCENT);
  return jet.data;
}

/** One engine, one tail, a delta wing and small wings by the nose. */
function enemyJet() {
  const jet = new Builder();
  jet.tube(
    [
      [1.08, 0, 0, 0],
      [0.88, 0.045, 0.045, 0],
      [0.6, 0.085, 0.09, 0],
      [0.2, 0.125, 0.13, 0],
      [-0.5, 0.135, 0.125, 0],
      [-0.84, 0.1, 0.1, 0],
    ],
    0,
    BODY,
  );
  jet.tube(
    [
      [-0.84, 0.095, 0.095, 0],
      [-1.0, 0.075, 0.075, 0],
      [-0.94, 0, 0, 0],
    ],
    0,
    NOZZLE,
  );
  jet.tube(
    [
      [0.72, 0, 0, 0.05],
      [0.6, 0.045, 0.06, 0.08],
      [0.42, 0.06, 0.08, 0.11],
      [0.1, 0, 0, 0.13],
    ],
    0,
    GLASS,
    10,
  );
  jet.tube(
    [
      [0.38, 0.05, 0.03, -0.12],
      [0.3, 0.08, 0.06, -0.12],
      [-0.4, 0.06, 0.04, -0.1],
    ],
    0,
    BODY,
    8,
  );
  jet.fins([0.66, 0.05, 0.07], [0.42, 0.06, 0.34], [0.32, 0.06, 0.34], [0.42, 0.05, 0.08], 0.014, ACCENT);
  jet.fins([0.32, -0.03, 0.1], [-0.56, -0.05, 0.74], [-0.72, -0.05, 0.74], [-0.74, -0.03, 0.1], 0.035, BODY);
  jet.fin([-0.18, 0.1, 0], [-0.74, 0.5, 0], [-0.94, 0.5, 0], [-0.82, 0.08, 0], 0.028, BODY);
  jet.fin([-0.7, 0.48, 0], [-0.8, 0.57, 0], [-0.98, 0.57, 0], [-0.94, 0.48, 0], 0.016, ACCENT);
  return jet.data;
}

export const meshes = [new Float32Array(playerJet()), new Float32Array(enemyJet())] as const;

/** Where the exhaust leaves each jet. */
export const nozzles: readonly Vec3[][] = [
  [
    [-1.05, 0, -0.12],
    [-1.05, 0, 0.12],
  ],
  [[-0.99, 0, 0]],
];

/** The camera looks down on the jets a little, which shows their wings. */
export const TILT = 0.4;

/** Turns a point on a model into an offset in the world, as the vertex shader does. */
export function turn([x, y, z]: Vec3, roll: number, pitch: number, facing: 1 | -1): Vec3 {
  const y1 = y * Math.cos(roll) - z * Math.sin(roll);
  const z1 = y * Math.sin(roll) + z * Math.cos(roll);
  const x2 = x * Math.cos(pitch) - y1 * Math.sin(pitch);
  const y2 = x * Math.sin(pitch) + y1 * Math.cos(pitch);
  return [
    x2 * facing,
    y2 * Math.cos(TILT) - z1 * Math.sin(TILT),
    y2 * Math.sin(TILT) + z1 * Math.cos(TILT),
  ];
}
