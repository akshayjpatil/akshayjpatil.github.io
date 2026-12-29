/**
 * The forms of the land, stage by stage. Each is worked out from a place in the
 * valley alone, and joins up with itself at the end. The lake's is in `land.ts`.
 */
import { clamp, mix, noise, smooth } from './noise';

export const LOOP = 4096;

/** What the ground is like at one place, which decides what covers it. */
export interface Ground {
  across: number;
  along: number;
  height: number;
  /** 0 is level and 1 is upright. */
  slope: number;
  /** Noise, fine and wide. */
  rough: number;
  broad: number;
}

export interface Terrain {
  height(across: number, along: number): number;
  /** Shares of forest, bare rock, snow, and beach. Each setting has its own idea of what they are. */
  cover(ground: Ground): [forest: number, rock: number, snow: number, beach: number];
  /** How far across each column of the land is, from -1 at the left edge to 1 at the right. */
  column(t: number): number;
}

export const layer = (across: number, along: number, cell: number, seed = 0) =>
  noise(across / cell + seed * 7.3, along / cell, 256, LOOP / cell);

export function ridges(across: number, along: number) {
  let sum = 0;
  let weight = 1;
  let size = 0.56;
  for (let cell = 512, i = 1; cell >= 32; cell /= 2, i++) {
    const crest = 1 - Math.abs(layer(across, along, cell, i));
    sum += crest * crest * size * weight;
    weight = clamp(crest * crest * 1.25, 0, 1);
    size /= 2;
  }
  return sum;
}

/** Noise that changes only along the valley, and is another on each side. */
const wave = (across: number, along: number, cell: number, seed: number) =>
  noise(seed + (across > 0 ? 3.5 : 9.5), along / cell, 256, LOOP / cell);

/** Few columns over the water, many where walls stand, and wide ones on the heights behind. */
const steepSided = (t: number) => {
  const step = Math.abs(t) * 60;
  const out = step < 4 ? step * 10 : 40 + (step - 4) * 7.5 + Math.max(0, step - 40) ** 2 * 2.6;
  return Math.sign(t) * out;
};

/** Walls of red rock in steps, with ledges between them, and flat-topped hills on the land above. */
export const canyon: Terrain = {
  height(across, along) {
    const out = Math.abs(across);
    const shore = 54 + 8 * wave(across, along, 256, 0);
    const inland = out - shore;
    if (inland < 0) return -7 * (1 - Math.exp(inland / 9));

    // Sand on the inside of the bends, and hardly any on the outside.
    const flat = 8 + 74 * smooth(-0.25, 0.7, wave(across, along, 512, 20));
    const bays =
      layer(across * 0.6, along, 256, 2) * 64 + layer(across, along, 128, 3) * 30 + layer(across, along, 64, 4) * 9;
    const wall = inland - flat - bays * smooth(0, 50, inland);
    let height = 2.4 * smooth(0, 12, inland) + 3.5 * smooth(15, 80, inland);
    height += layer(across, along, 64, 5) * 2.4 * smooth(10, 40, inland);

    // Each step is a slope of fallen stones below a cliff.
    const pinch = 0.75 + 0.6 * layer(across * 0.3, along, 256, 6);
    for (const [from, rise] of [
      [0, 44],
      [42, 24],
      [78, 66],
      [150, 38],
    ]) {
      const at = wall - from * pinch;
      height += rise * (0.2 * smooth(-22, 2, at) + 0.8 * clamp(at / 9, 0, 1));
    }
    // Hills that the river's side streams have left standing.
    const hill = layer(across, along, 512, 7) + layer(across, along, 128, 8) * 0.16;
    const back = smooth(230, 420, out);
    height += back * (smooth(0.16, 0.2, hill) * 88 + smooth(0.27, 0.31, hill) * 70 + 14 * hill);
    return height + back * layer(across, along, 128, 9) * 8;
  },
  cover({ height, slope, rough, broad }) {
    const rock = smooth(0.07, 0.2, slope + rough * 0.04);
    const scrub = smooth(3, 6, height) * (1 - rock) * smooth(-0.35, 0.3, broad + rough * 0.6);
    return [scrub * 0.36, rock, 0, smooth(3, 1, height + rough)];
  },
  column: steepSided,
};

/** Ice that comes down to the water between the walls. */
const glaciers = [
  { along: 380, side: -1, wide: 70 },
  { along: 900, side: 1, wide: 92 },
  { along: 1480, side: -1, wide: 120 },
  { along: 2050, side: 1, wide: 66 },
  { along: 2640, side: -1, wide: 84 },
  { along: 3160, side: 1, wide: 104 },
  { along: 3720, side: -1, wide: 76 },
];

/** How far a place is from the middle of the nearest glacier, where 1 is its edge. */
function offIce(across: number, along: number) {
  const out = Math.abs(across);
  let nearest = 9;
  for (const { along: middle, side, wide } of glaciers) {
    if (side !== Math.sign(across)) continue;
    const bend = 80 * Math.sin(out / 210 + middle) - 80 * Math.sin(100 / 210 + middle);
    const off = along - middle - bend + layer(across, along, 128, 10) * 16;
    nearest = Math.min(nearest, Math.abs(off) / (wide * (1 + smooth(150, 900, out) * 0.9)));
  }
  return nearest;
}

/** Walls that stand in deep water, snow on every ledge, and glaciers between them. */
export const fjord: Terrain = {
  height(across, along) {
    const out = Math.abs(across);
    const shore = 92 + 26 * wave(across, along, 512, 40);
    const bays =
      layer(across * 0.5, along, 256, 11) * 52 + layer(across, along, 128, 12) * 20 + layer(across, along, 64, 13) * 7;
    const inland = out - shore - bays * smooth(60, 100, out) * 0.7;
    const tall = 0.95 + 0.5 * wave(across, along, 1024, 60) + 0.4 * layer(across, along, 256, 14);

    let height: number;
    if (inland < 0) height = -16 * (1 - Math.exp(inland / 16));
    else {
      height = 5 * smooth(0, 10, inland) + 0.12 * inland;
      // Cliff above cliff, each with a ledge that holds the snow.
      const stagger = layer(across, along, 128, 23) * 16;
      for (const [from, rise] of [
        [8, 64],
        [34, 78],
        [62, 60],
        [112, 96],
      ]) {
        height += tall * rise * clamp((inland - from - stagger * smooth(8, 40, from)) / 13, 0, 1);
      }
      const climb = Math.max(0, inland - 130) / 700;
      height += 520 * climb ** 1.1 * mix(0.35, 1.5, ridges(across, along));
      height += layer(across, along, 64, 15) * 16 * smooth(10, 60, inland);
    }

    const off = offIce(across, along);
    if (off < 1.5) {
      const reach = out - 84 - layer(0, along, 64, 16) * 16;
      // It ends in a cliff of ice at the water, and is higher in its middle.
      const bulge = 12 * (1 - Math.min(off, 1) ** 2) * smooth(0, 60, reach);
      const ice = reach < 0 ? height : 19 * smooth(0, 9, reach) + 0.21 * reach + bulge + layer(across, along, 32, 17) * 3;
      height = mix(ice, height, smooth(0.92, 1.42, off));
    }
    return Math.min(height, 2.5 + Math.max(0, out - 46) * 3.4);
  },
  cover({ across, along, height, slope, rough, broad }) {
    const off = offIce(across, along);
    const ice = smooth(1.02, 0.88, off + rough * 0.05) * smooth(0.5, 1.5, height);
    const snow = smooth(0.5, 0.26, slope + rough * 0.1) * smooth(0.4, 1.6, height + rough);
    // On the glacier it lies only on the upper part, and lets the ice show.
    const lying = mix(snow, snow * (0.24 + 0.3 * smooth(80, 260, height)), ice);
    const wood =
      smooth(3, 8, height) * smooth(300, 170, height) * smooth(0.62, 0.42, slope) * smooth(-0.3, 0.15, broad + rough * 0.5);
    return [wood * (1 - ice), (1 - snow * 0.9) * (1 - ice), lying, ice];
  },
  column: steepSided,
};

/** Hills of cinders with fire in their craters. `river` is where their lava reaches the water's edge. */
const cones = [
  { along: 330, across: -420, radius: 270, height: 215 },
  { along: 780, across: 330, radius: 210, height: 160 },
  { along: 1380, across: -300, radius: 180, height: 128 },
  { along: 1660, across: 520, radius: 330, height: 285 },
  { along: 2300, across: -470, radius: 300, height: 240 },
  { along: 2760, across: 310, radius: 190, height: 140 },
  { along: 3180, across: -330, radius: 210, height: 165 },
  { along: 3700, across: 430, radius: 280, height: 220 },
];

/** Metres along from a stream of lava that runs from a cone down to the river. */
function offStream(across: number, along: number) {
  let nearest = 999;
  for (const cone of cones) {
    const out = across / cone.across;
    if (out < 0 || out > 1) continue;
    const bend = Math.sin(out * 6.3) * 34 + Math.sin(out * 15 + cone.along) * 9;
    nearest = Math.min(nearest, Math.abs(along - cone.along + 90 * (1 - out) - bend));
  }
  return nearest;
}

/** Black rock that set in jags and folds, with cones of cinders, and streams that have not set yet. */
export const lava: Terrain = {
  height(across, along) {
    const out = Math.abs(across);
    const shore = 63 + 12 * wave(across, along, 256, 80) + 5 * wave(across, along, 32, 90);
    const inland = out - shore;
    if (inland < 0) return -6 * (1 - Math.exp(inland / 6));

    const crest = (cell: number, seed: number) => Math.max(0, 0.42 - Math.abs(layer(across, along, cell, seed)));
    const jags = crest(32, 18) * 20 + crest(64, 19) * 38;
    let height = 3.5 * smooth(0, 7, inland) + 0.035 * inland + jags * smooth(0, 45, inland);
    // Old flows end in steps.
    height += 13 * smooth(0.05, 0.16, layer(across, along, 256, 20)) * smooth(10, 60, inland);
    const climb = Math.max(0, out - 420) / 1000;
    height += 330 * climb ** 1.15 * mix(0.2, 1.6, ridges(across, along));

    for (const cone of cones) {
      const far = Math.hypot(across - cone.across, along - cone.along);
      if (far > cone.radius) continue;
      const up = 1 - far / cone.radius;
      const side = cone.height * (up ** 1.25 + 0.07 * layer(across, along, 64, 21) * smooth(0, 0.3, up));
      const rim = 0.8;
      const crater = cone.height * (rim ** 1.25 - 2.4 * (up - rim));
      height = Math.max(height * (1 - up), 0) + (up > rim ? Math.max(crater, cone.height * 0.45) : side);
    }
    const stream = offStream(across, along);
    return height - 3.5 * smooth(26, 10, stream) * smooth(0, 20, inland) * smooth(9, 14, height);
  },
  cover({ across, along, height, slope, rough, broad }) {
    let hot = smooth(17, 5, offStream(across, along)) * 0.72;
    for (const cone of cones) {
      const far = Math.hypot(across - cone.across, along - cone.along) / cone.radius;
      // The floor of the crater, and cracks around its rim.
      hot = Math.max(hot, smooth(0.2, 0.13, far), smooth(0.3, 0.2, far) * 0.42);
    }
    // Cracks in the low ground, where the crust is thin.
    const crack = smooth(0.1, 0.02, Math.abs(layer(across, along, 128, 22)));
    hot = Math.max(hot, crack * smooth(60, 14, height) * smooth(0.1, 0.3, broad + 0.2) * 0.42);
    const rock = smooth(0.03, 0.2, slope + rough * 0.05);
    const trees = smooth(5, 9, height) * smooth(80, 45, height) * smooth(0.4, 0.25, slope) * smooth(0, 0.35, broad);
    return [trees * 0.4 * (1 - hot), rock, hot * smooth(0.6, 2, height), smooth(2.4, 0.5, height + rough)];
  },
  column: steepSided,
};
