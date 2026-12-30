/** Sprays of leaves as cut-out pictures, drawn here rather than loaded: four in a square. */
import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RGFormat } from 'three/webgpu';
import { randomFrom } from '../jet/noise';

export type Spray = 'broad' | 'small' | 'needles' | 'ivy';

const SIZE = 512;
const CELL = SIZE / 2;
const CELLS: Record<Spray, readonly [number, number]> = { broad: [0, 0], small: [1, 0], needles: [0, 1], ivy: [1, 1] };

/** Where in the picture a spray is: its corner, each spray being half as wide as the whole. */
export const cellOf = (spray: Spray): [number, number] => [CELLS[spray][0] / 2, CELLS[spray][1] / 2];

interface Leaf {
  x: number;
  y: number;
  long: number;
  wide: number;
  angle: number;
  tone: number;
  /** Lobes along its edge. */
  lobes?: number;
}

/** How much of a spray is there in red, and how light it is in green. */
export function drawLeaves() {
  const data = new Uint8Array(SIZE * SIZE * 2);
  const random = randomFrom(301);

  /** Lays one leaf over what is there. Its edge is soft, so that it stays clean when it is cut out. */
  const lay = ([left, top]: readonly [number, number], { x, y, long, wide, angle, tone, lobes = 0 }: Leaf) => {
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    const reach = Math.ceil(Math.max(long, wide) * CELL) + 3;
    const [cx, cy] = [x * CELL, y * CELL];
    for (let py = Math.max(2, Math.floor(cy - reach)); py < Math.min(CELL - 2, cy + reach); py++) {
      for (let px = Math.max(2, Math.floor(cx - reach)); px < Math.min(CELL - 2, cx + reach); px++) {
        const [dx, dy] = [(px - cx) / CELL, (py - cy) / CELL];
        // Along the leaf from its stalk at 0 to its tip at 1, and across it.
        const along = (dx * cos + dy * sin) / long;
        const across = (dy * cos - dx * sin) / wide;
        if (along < 0 || along > 1) continue;
        const girth = Math.sin(Math.PI * along ** 0.8) ** 0.75 * (
          1 + (lobes ? 0.22 * Math.sin(along * lobes * Math.PI * 2) : 0)
        );
        const inside = (girth - Math.abs(across)) * wide * CELL;
        const there = Math.min(1, Math.max(0, inside * 0.35 + 0.5));
        if (!there) continue;
        const at = ((top * CELL + py) * SIZE + left * CELL + px) * 2;
        data[at] = Math.max(data[at], there * 255);
        // Lighter at the tip, with one half in the shade of the fold.
        const light = tone * (0.84 + along * 0.2) * (across > 0 ? 1 : 0.9);
        data[at + 1] = data[at + 1] * (1 - there) + Math.min(1, light) * 255 * there;
      }
    }
  };

  /** Leaves that point outwards from the middle, the lowest ones laid first and darkest. */
  const rosette = (spray: Spray, count: number, spread: number, make: (t: number) => Partial<Leaf>) => {
    for (let i = 0; i < count; i++) {
      const t = i / count;
      const turn = i * 2.4 + random() * 0.6;
      const far = Math.sqrt(1 - t) * spread;
      lay(CELLS[spray], {
        x: 0.5 + Math.cos(turn) * far,
        y: 0.5 + Math.sin(turn) * far,
        long: 0.2,
        wide: 0.08,
        angle: turn + (random() - 0.5) * 1.1,
        tone: 0.62 + t * 0.26 + random() * 0.14,
        ...make(t),
      });
    }
  };
  rosette('broad', 46, 0.31, () => ({ long: 0.15 + random() * 0.05, wide: 0.05 + random() * 0.015, lobes: 2.5 }));
  rosette('small', 95, 0.36, () => ({ long: 0.095 + random() * 0.035, wide: 0.032 + random() * 0.01 }));
  rosette('ivy', 60, 0.36, () => ({ long: 0.12 + random() * 0.04, wide: 0.062 + random() * 0.015, lobes: 1.5 }));

  // A bough of a pine, from its root at the left to its tip: twigs on both sides of a
  // stalk, each with its needles, and gaps between them so that the edge is ragged.
  const twigs = 12;
  for (let i = twigs; i > 0; i--) {
    for (const side of [-1, 1]) {
      const t = (i - (side > 0 ? 0.5 : 0) + random() * 0.3) / (twigs + 0.5);
      const root = t * 0.84;
      const long = 0.43 * Math.sin(Math.PI * Math.min(1, t * 0.78 + 0.2)) ** 0.8 * (0.82 + random() * 0.28);
      const angle = side * (0.95 - t * 0.35 + (random() - 0.5) * 0.12);
      const [c, sn] = [Math.cos(angle), Math.sin(angle)];
      const needles = 13;
      for (let n = 0; n < needles; n++) {
        const far = (n / needles) * long * 0.8;
        const tone = 0.44 + (far / 0.43) * 0.6 + random() * 0.12;
        const needle = { x: root + c * far, y: 0.5 + sn * far, long: 0.085 - far * 0.06, wide: 0.012, tone };
        for (const turn of [-0.62, 0.62]) lay(CELLS.needles, { ...needle, angle: angle + turn });
      }
      lay(CELLS.needles, { x: root, y: 0.5, long, wide: 0.016, angle, tone: 0.9 });
    }
  }
  lay(CELLS.needles, { x: 0.01, y: 0.5, long: 0.97, wide: 0.03, angle: 0, tone: 0.8 });

  // Green has no holes, or the edges of leaves would turn dark where the picture is seen small.
  for (let i = 0; i < data.length; i += 2) if (!data[i + 1]) data[i + 1] = 190;

  const picture = new DataTexture(data, SIZE, SIZE, RGFormat);
  picture.magFilter = LinearFilter;
  picture.minFilter = LinearMipmapLinearFilter;
  picture.generateMipmaps = true;
  picture.anisotropy = 4;
  picture.needsUpdate = true;
  return picture;
}
