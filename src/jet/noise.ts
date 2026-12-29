/** Repeatable random numbers, and noise that comes round again so that the valley can loop. */

export const clamp = (v: number, low: number, high: number) => (v < low ? low : v > high ? high : v);
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (from: number, to: number, v: number) => {
  const t = clamp((v - from) / (to - from), 0, 1);
  return t * t * (3 - 2 * t);
};

export function randomFrom(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), state | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const random = randomFrom(11);
const order = Uint8Array.from({ length: 256 }, (_, i) => i);
for (let i = 255; i > 0; i--) {
  const j = Math.floor(random() * (i + 1));
  [order[i], order[j]] = [order[j], order[i]];
}
const gradients = Float32Array.from({ length: 512 }, (_, i) => {
  const angle = ((i >> 1) / 256) * Math.PI * 2;
  return i % 2 ? Math.sin(angle) : Math.cos(angle);
});

/** Gradient noise from about -1 to 1. It repeats after `aroundX` and `aroundY` cells. */
export function noise(x: number, y: number, aroundX: number, aroundY: number) {
  const left = Math.floor(x);
  const top = Math.floor(y);
  const fx = x - left;
  const fy = y - top;
  const corner = (cx: number, cy: number) => {
    const wrappedX = (((left + cx) % aroundX) + aroundX) % aroundX;
    const wrappedY = (((top + cy) % aroundY) + aroundY) % aroundY;
    const g = order[(order[wrappedX & 255] + wrappedY) & 255] * 2;
    return gradients[g] * (fx - cx) + gradients[g + 1] * (fy - cy);
  };
  const sx = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
  const sy = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
  return 1.5 * mix(mix(corner(0, 0), corner(1, 0), sx), mix(corner(0, 1), corner(1, 1), sx), sy);
}
