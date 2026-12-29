/** The one picture that every surface takes its roughness from. */
import { noise } from './noise';

export type Patterns = Uint8Array<ArrayBuffer>;

export const NOISE_SIZE = 256;

/**
 * Noise that repeats without a seam: broad in red, fine in green, and in blue
 * and alpha the slopes of a bumpy surface.
 */
export function makePatterns() {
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
  return data;
}
