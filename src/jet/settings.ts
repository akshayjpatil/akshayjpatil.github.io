/**
 * What makes each stage look the way it does: its light, its air and its
 * colours. The materials are the same everywhere and read these from uniforms,
 * so that going from one stage to the next compiles nothing.
 */
import type { StageId } from '../lib/stages';

export type Rgb = readonly [red: number, green: number, blue: number];

export interface Look {
  /** Towards the sun, or the moon: x right, y up, -z ahead. */
  sun: Rgb;
  /** Light from the sun, from the sky, and thrown up from the ground. */
  sunlight: Rgb;
  skylight: Rgb;
  bounce: Rgb;

  zenith: Rgb;
  upper: Rgb;
  horizonAway: Rgb;
  horizonSun: Rgb;
  mistAway: Rgb;
  mistSun: Rgb;
  /** The air around the sun, and the sun itself. */
  glow: Rgb;
  disc: Rgb;
  cloudDark: Rgb;
  cloudLight: Rgb;
  streaks: Rgb;
  /** How much the clouds hide. */
  cloudy: number;
  /** How much mist there is in each metre. */
  mistiness: number;
  /** The colour inside the cloud that the jet crosses on its way here. */
  crossing: Rgb;

  meadowDamp: Rgb;
  meadowDry: Rgb;
  tussock: Rgb;
  dirt: Rgb;
  flowersPale: Rgb;
  flowersBright: Rgb;
  pine: Rgb;
  rockDark: Rgb;
  rockLight: Rgb;
  rust: Rgb;
  /** Metres that the pattern of the rock's beds covers, along and up, and how steeply they tilt. */
  beds: readonly [along: number, up: number];
  tilt: number;
  /** How far its beds and cracks stand out, and the stones of the beach. */
  relief: number;
  /** Some beds are of another colour, by this much. */
  bands: number;
  band: Rgb;
  snow: Rgb;
  stonesDark: Rgb;
  stonesLight: Rgb;
  wetSand: Rgb;
  /** What lies on the bottom of the water. */
  bed: Rgb;
  /** How much a glowing river lights the banks. */
  riverLight: Rgb;

  shallows: Rgb;
  depths: Rgb;
  /** Between the two. */
  shelf: Rgb;
  glitter: Rgb;
  foam: Rgb;
  /** What shines up at the belly of a jet. */
  below: Rgb;

  peakRock: Rgb;
  peakSnow: Rgb;
  /** The two mixed, for the plain world. */
  peakPlain: Rgb;
  /** How far the peaks stand out of the mist. */
  peakClear: number;

  spruceLow: Rgb;
  spruceHigh: Rgb;
  leafLow: Rgb;
  leafHigh: Rgb;
  /** Light that comes through a leaf. */
  leafGlow: Rgb;
  stoneLow: Rgb;
  stoneHigh: Rgb;
  wood: Rgb;
  deadWood: Rgb;
  grassGreen: Rgb;
  grassStraw: Rgb;
  /** How much plants give way to the wind. */
  sway: number;
  /** How much their outlines vary. */
  bend: number;
  /** How spotted their leaves are. */
  mottle: number;

  /** Colours of the land seen from far above, which the water mirrors. */
  meadowAbove: Rgb;
  forestAbove: Rgb;
  rockAbove: Rgb;
  snowAbove: Rgb;
  beachAbove: Rgb;
  /** The same two for the plain world. */
  meadowPlain: Rgb;
  forestPlain: Rgb;
}

/** What the camera adds: see `LOOK` in `post.ts`. */
export type Picture = Record<'glow' | 'glowFrom' | 'contrast' | 'colour' | 'corners', number>;

export interface Setting {
  /** How far along the valley a flight arrives, where the view is good. */
  start: number;
  look: Look;
  picture: Picture;
  /** How large what stands here is, next to what stands by the lake. 0 is none. */
  growth: { conifers: number; broadleaves: number; bushes: number; rocks: number };
  /** What is only seen from near: grass, young trees between the grown ones, and the share that are dead. */
  undergrowth: { grass: boolean; saplings: boolean; snags: number };
  /** Pieces of ice in the water. */
  afloat: { bergs: number; floes: number };
  /** Signs of people. */
  homes: boolean;
  boats: number;
  /** Distant mountains: how high their feet and their crests are, and their form. */
  peaks: { base: number; crest: number; form: 'ridges' | 'tables' | 'cones' };
}

/** A direction from degrees above the horizon and degrees to the left of straight ahead. */
function towards(elevation: number, bearing: number): Rgb {
  const [up, left] = [elevation, bearing].map((degrees) => (degrees * Math.PI) / 180);
  return [-Math.sin(left) * Math.cos(up), Math.sin(up), -Math.cos(left) * Math.cos(up)];
}

/** A colour of the page as light. */
function shade(hex: number, strength = 1): Rgb {
  const part = (shift: number) => {
    const c = ((hex >> shift) & 255) / 255;
    return (c < 0.04045 ? c * 0.0773993808 : Math.pow(c * 0.9478672986 + 0.0521327014, 2.4)) * strength;
  };
  return [part(16), part(8), part(0)];
}

const NONE: Rgb = [0, 0, 0];

/** The sun is ahead on the left, late in the afternoon. */
const lake: Look = {
  sun: towards(21, 46),
  sunlight: [3.1, 2.5, 1.75],
  skylight: [0.42, 0.55, 0.78],
  bounce: [0.2, 0.19, 0.13],

  zenith: shade(0x3a6fb0, 0.8),
  upper: shade(0x86b1dc, 0.95),
  horizonAway: shade(0xc2d6e8, 0.95),
  horizonSun: shade(0xffe2b8, 1.25),
  mistAway: shade(0xb3cbe2, 0.95),
  mistSun: shade(0xfae6cb, 1.12),
  glow: shade(0xffc887),
  disc: [1, 0.87, 0.66],
  cloudDark: shade(0x93a6bf, 0.92),
  cloudLight: shade(0xfff3df, 1.35),
  streaks: shade(0xfff1dd, 1.15),
  cloudy: 0.9,
  mistiness: 0.00034,
  crossing: shade(0xdfe6ea, 1.05),

  meadowDamp: [0.085, 0.128, 0.034],
  meadowDry: [0.29, 0.232, 0.085],
  tussock: [0.06, 0.1, 0.022],
  dirt: [0.15, 0.108, 0.066],
  flowersPale: [0.82, 0.78, 0.68],
  flowersBright: [0.8, 0.5, 0.05],
  pine: [0.034, 0.062, 0.03],
  rockDark: [0.115, 0.108, 0.105],
  rockLight: [0.34, 0.31, 0.28],
  rust: [0.3, 0.215, 0.15],
  beds: [1024, 150],
  tilt: 0.125,
  relief: 1,
  bands: 0,
  band: NONE,
  snow: [0.78, 0.82, 0.88],
  stonesDark: [0.2, 0.175, 0.14],
  stonesLight: [0.4, 0.36, 0.3],
  wetSand: [0.105, 0.088, 0.066],
  bed: [0.3, 0.275, 0.17],
  riverLight: NONE,

  shallows: [0.17, 0.185, 0.12],
  depths: [0.012, 0.062, 0.072],
  shelf: [0.06, 0.19, 0.165],
  glitter: [1, 0.8, 0.52],
  foam: [0.82, 0.86, 0.87],
  below: [0.07, 0.11, 0.1],

  peakRock: [0.1, 0.12, 0.12],
  peakSnow: [0.75, 0.8, 0.88],
  peakPlain: [0.55, 0.6, 0.67],
  peakClear: 0.36,

  spruceLow: [0.026, 0.05, 0.026],
  spruceHigh: [0.062, 0.095, 0.036],
  leafLow: [0.038, 0.066, 0.018],
  leafHigh: [0.115, 0.105, 0.028],
  leafGlow: [2.6, 2.4, 0.9],
  stoneLow: [0.13, 0.125, 0.12],
  stoneHigh: [0.31, 0.28, 0.25],
  wood: [0.1, 0.075, 0.055],
  deadWood: [0.26, 0.235, 0.205],
  grassGreen: [0.075, 0.12, 0.03],
  grassStraw: [0.27, 0.215, 0.085],
  sway: 1,
  bend: 1,
  mottle: 1,

  meadowAbove: [0.16, 0.17, 0.06],
  forestAbove: [0.03, 0.055, 0.028],
  rockAbove: [0.21, 0.19, 0.17],
  snowAbove: [0.72, 0.76, 0.84],
  beachAbove: [0.3, 0.25, 0.17],
  meadowPlain: [0.17, 0.17, 0.06],
  forestPlain: [0.034, 0.06, 0.03],
};

/** A low, hot sun behind the left rim, and dust in the air. */
const canyon: Look = {
  ...lake,
  sun: towards(29, 66),
  sunlight: [3.8, 2.6, 1.5],
  skylight: [0.5, 0.46, 0.5],
  bounce: [0.42, 0.2, 0.1],

  zenith: shade(0x3f7fae, 0.75),
  upper: shade(0x9fbfc6, 0.95),
  horizonAway: shade(0xf0d3ae, 1),
  horizonSun: shade(0xffd096, 1.3),
  mistAway: shade(0xe0ab80, 0.92),
  mistSun: shade(0xffc98c, 1.15),
  glow: shade(0xffa95c),
  disc: [1, 0.82, 0.55],
  cloudDark: shade(0xc79a86, 0.95),
  cloudLight: shade(0xffe6c4, 1.35),
  streaks: shade(0xffe2bd, 1.15),
  cloudy: 0.55,
  mistiness: 0.00036,
  crossing: shade(0xf0cfa8, 1.05),

  meadowDamp: [0.3, 0.135, 0.06],
  meadowDry: [0.5, 0.265, 0.125],
  tussock: [0.24, 0.17, 0.065],
  dirt: [0.4, 0.17, 0.075],
  flowersPale: [0.56, 0.42, 0.24],
  flowersBright: [0.62, 0.36, 0.1],
  pine: [0.12, 0.1, 0.045],
  rockDark: [0.2, 0.055, 0.028],
  rockLight: [0.52, 0.2, 0.085],
  rust: [0.46, 0.13, 0.05],
  beds: [4096, 150],
  tilt: 0.015,
  relief: 0.5,
  bands: 0.62,
  band: [0.54, 0.27, 0.145],
  stonesDark: [0.27, 0.14, 0.075],
  stonesLight: [0.5, 0.31, 0.18],
  wetSand: [0.17, 0.09, 0.05],
  bed: [0.3, 0.2, 0.105],

  shallows: [0.235, 0.15, 0.075],
  depths: [0.062, 0.078, 0.036],
  shelf: [0.15, 0.125, 0.06],
  glitter: [1, 0.72, 0.4],
  foam: [0.66, 0.55, 0.42],
  below: [0.2, 0.12, 0.07],

  peakRock: [0.36, 0.14, 0.07],
  peakSnow: [0.5, 0.25, 0.14],
  peakPlain: [0.42, 0.18, 0.1],
  peakClear: 0.42,

  spruceLow: [0.055, 0.085, 0.03],
  spruceHigh: [0.105, 0.135, 0.05],
  leafLow: [0.09, 0.085, 0.032],
  leafHigh: [0.21, 0.165, 0.062],
  leafGlow: [1.4, 1.1, 0.4],
  deadWood: [0.3, 0.2, 0.13],
  grassGreen: [0.2, 0.17, 0.06],
  grassStraw: [0.42, 0.28, 0.11],
  stoneLow: [0.26, 0.095, 0.05],
  stoneHigh: [0.52, 0.24, 0.12],
  sway: 0,
  bend: 0.12,
  mottle: 0.5,

  meadowAbove: [0.42, 0.2, 0.09],
  forestAbove: [0.13, 0.105, 0.045],
  rockAbove: [0.34, 0.105, 0.046],
  beachAbove: [0.4, 0.24, 0.13],
  meadowPlain: [0.42, 0.2, 0.09],
  forestPlain: [0.13, 0.105, 0.045],
};

/** Before the sun is properly up: a pale glow ahead on the right, and cold, clear air. */
const fjord: Look = {
  ...lake,
  sun: towards(13, -34),
  sunlight: [2.9, 2.05, 1.6],
  skylight: [0.56, 0.72, 0.96],
  bounce: [0.26, 0.32, 0.38],

  zenith: shade(0x3f6796, 0.8),
  upper: shade(0x8fb0cf, 0.95),
  horizonAway: shade(0xb9cbdc, 0.95),
  horizonSun: shade(0xffdcc4, 1.15),
  mistAway: shade(0xa9c2da, 0.9),
  mistSun: shade(0xeddfdc, 1.05),
  glow: shade(0xffc6a2, 0.8),
  disc: [1, 0.85, 0.72],
  cloudDark: shade(0x8d9db4, 0.9),
  cloudLight: shade(0xffe9de, 1.2),
  streaks: shade(0xffe4dc, 1.1),
  cloudy: 0.7,
  mistiness: 0.00038,
  crossing: shade(0xd3e0ec, 1.02),

  meadowDamp: [0.5, 0.56, 0.62],
  meadowDry: [0.68, 0.73, 0.79],
  tussock: [0.6, 0.67, 0.74],
  dirt: [0.36, 0.4, 0.45],
  flowersPale: [0.86, 0.9, 0.95],
  flowersBright: [0.86, 0.9, 0.95],
  pine: [0.2, 0.25, 0.28],
  rockDark: [0.1, 0.112, 0.133],
  rockLight: [0.215, 0.235, 0.27],
  rust: [0.13, 0.15, 0.18],
  beds: [1300, 170],
  tilt: 0.06,
  relief: 0.6,
  // Snow that clings to the cliffs.
  bands: 0.2,
  band: [0.7, 0.77, 0.86],
  snow: [0.8, 0.86, 0.94],
  // The glaciers, whose ice is blue where it is old.
  stonesDark: [0.46, 0.67, 0.79],
  stonesLight: [0.62, 0.8, 0.9],
  wetSand: [0.12, 0.2, 0.26],
  bed: [0.13, 0.22, 0.25],

  shallows: [0.03, 0.09, 0.11],
  depths: [0.006, 0.026, 0.04],
  shelf: [0.03, 0.13, 0.155],
  glitter: [1, 0.82, 0.68],
  foam: [0.74, 0.82, 0.88],
  below: [0.07, 0.1, 0.13],

  peakRock: [0.12, 0.15, 0.2],
  peakSnow: [0.82, 0.86, 0.94],
  peakPlain: [0.62, 0.67, 0.75],
  peakClear: 0.42,

  spruceLow: [0.022, 0.042, 0.034],
  spruceHigh: [0.042, 0.066, 0.046],
  leafLow: [0.42, 0.62, 0.72],
  leafHigh: [0.7, 0.82, 0.9],
  leafGlow: [0.25, 0.5, 0.6],
  stoneLow: [0.72, 0.82, 0.9],
  stoneHigh: [0.9, 0.95, 1],
  wood: [0.76, 0.82, 0.9],
  deadWood: [0.2, 0.2, 0.21],
  sway: 0,
  mottle: 0.12,

  meadowAbove: [0.6, 0.66, 0.72],
  forestAbove: [0.24, 0.29, 0.31],
  rockAbove: [0.13, 0.14, 0.16],
  snowAbove: [0.76, 0.81, 0.89],
  beachAbove: [0.4, 0.6, 0.72],
  meadowPlain: [0.6, 0.66, 0.72],
  forestPlain: [0.24, 0.29, 0.31],
};

/** Night: a small cold moon, and the river lights the land from below. */
const lava: Look = {
  ...lake,
  sun: towards(33, 38),
  sunlight: [0.32, 0.42, 0.68],
  skylight: [0.12, 0.1, 0.12],
  bounce: [0.1, 0.03, 0.014],

  zenith: [0.004, 0.006, 0.016],
  upper: [0.026, 0.013, 0.022],
  horizonAway: [0.075, 0.018, 0.014],
  horizonSun: [0.17, 0.036, 0.018],
  mistAway: [0.055, 0.013, 0.011],
  mistSun: [0.11, 0.024, 0.013],
  glow: [0.03, 0.045, 0.08],
  disc: [0.12, 0.15, 0.2],
  cloudDark: [0.02, 0.012, 0.016],
  cloudLight: [0.075, 0.022, 0.018],
  streaks: [0.05, 0.025, 0.03],
  cloudy: 0.7,
  mistiness: 0.0005,
  crossing: [0.1, 0.034, 0.026],

  meadowDamp: [0.018, 0.016, 0.017],
  meadowDry: [0.042, 0.038, 0.038],
  tussock: [0.012, 0.011, 0.012],
  dirt: [0.05, 0.03, 0.026],
  flowersPale: [0.06, 0.05, 0.05],
  flowersBright: [0.06, 0.05, 0.05],
  pine: [0.02, 0.017, 0.016],
  rockDark: [0.012, 0.011, 0.013],
  rockLight: [0.075, 0.066, 0.066],
  rust: [0.07, 0.034, 0.028],
  // There is no snow here. In its place is rock that still glows.
  snow: [4.5, 0.55, 0.03],
  stonesDark: [0.02, 0.016, 0.016],
  stonesLight: [0.07, 0.055, 0.05],
  wetSand: [0.03, 0.02, 0.018],
  bed: [0.05, 0.02, 0.015],
  riverLight: [7, 1.35, 0.2],

  shallows: [1.9, 0.3, 0.03],
  depths: [1.5, 0.22, 0.02],
  shelf: [1.5, 0.22, 0.02],
  below: [0.55, 0.12, 0.03],

  peakRock: [0.05, 0.03, 0.04],
  peakSnow: [0.09, 0.07, 0.09],
  peakPlain: [0.07, 0.05, 0.06],
  peakClear: 0.92,

  spruceLow: [0.035, 0.022, 0.018],
  spruceHigh: [0.075, 0.045, 0.036],
  leafGlow: NONE,
  leafLow: [0.05, 0.026, 0.02],
  leafHigh: [0.13, 0.062, 0.045],
  stoneLow: [0.05, 0.026, 0.021],
  stoneHigh: [0.14, 0.07, 0.052],
  wood: [0.03, 0.024, 0.022],
  deadWood: [0.03, 0.024, 0.022],
  sway: 0,
  bend: 0.5,

  meadowAbove: [0.03, 0.026, 0.026],
  forestAbove: [0.02, 0.017, 0.016],
  rockAbove: [0.035, 0.03, 0.03],
  snowAbove: [3.5, 0.4, 0.02],
  beachAbove: [0.05, 0.035, 0.03],
  meadowPlain: [0.03, 0.026, 0.026],
  forestPlain: [0.02, 0.017, 0.016],
};

export const settings: Record<StageId, Setting> = {
  lake: {
    start: 190,
    look: lake,
    picture: { glow: 0.22, glowFrom: 2.6, contrast: 0.14, colour: 1.1, corners: 0.16 },
    growth: { conifers: 1, broadleaves: 1, bushes: 1, rocks: 1 },
    undergrowth: { grass: true, saplings: true, snags: 0.035 },
    afloat: { bergs: 0, floes: 0 },
    homes: true,
    boats: 3,
    peaks: { base: 900, crest: 1500, form: 'ridges' },
  },
  canyon: {
    start: 300,
    look: canyon,
    picture: { glow: 0.2, glowFrom: 2.8, contrast: 0.08, colour: 1.02, corners: 0.18 },
    growth: { conifers: 0.55, broadleaves: 0.34, bushes: 0.8, rocks: 1.5 },
    undergrowth: { grass: true, saplings: true, snags: 0 },
    afloat: { bergs: 0, floes: 0 },
    homes: false,
    boats: 0,
    peaks: { base: 520, crest: 700, form: 'tables' },
  },
  fjord: {
    start: 700,
    look: fjord,
    picture: { glow: 0.24, glowFrom: 2.4, contrast: 0.08, colour: 1.08, corners: 0.18 },
    growth: { conifers: 0.95, broadleaves: 0, bushes: 0, rocks: 1 },
    undergrowth: { grass: false, saplings: true, snags: 0.05 },
    afloat: { bergs: 110, floes: 1500 },
    homes: false,
    boats: 0,
    peaks: { base: 1050, crest: 1700, form: 'ridges' },
  },
  lava: {
    start: 500,
    look: lava,
    picture: { glow: 0.17, glowFrom: 2.2, contrast: 0, colour: 1.05, corners: 0.2 },
    growth: { conifers: 0.75, broadleaves: 0.7, bushes: 0, rocks: 1.6 },
    undergrowth: { grass: false, saplings: false, snags: 0 },
    afloat: { bergs: 0, floes: 0 },
    homes: false,
    boats: 0,
    peaks: { base: 420, crest: 1050, form: 'cones' },
  },
};
