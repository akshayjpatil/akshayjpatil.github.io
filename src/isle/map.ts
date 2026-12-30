/** The round map in the corner. Up on it is the way that the camera looks, and the soldier is in the middle. */
import { SEA, type Game, type Spot } from '../lib/isle';
import type { Land } from './land';

/** How far the map reaches from the soldier, in metres. */
const REACH = 120;
/** Creatures further off than this are not marked. */
const FOES_WITHIN = 70;
/** Room at the rim for the pointers to what lies beyond it. */
const RIM = 14;

const INK = '#0e2a47';
const WATER = [62, 132, 158];
const GRASS = [128, 164, 84];
const MEADOW = [104, 146, 70];
const ROCK = [150, 148, 140];
const SAND = [224, 206, 158];
const EARTH = [186, 158, 112];

/** The island from above, with a point of the land for each pixel, lit from the north-west. */
function drawIsland({ size, cells, heights, cover }: Land) {
  const across = cells + 1;
  const picture = document.createElement('canvas');
  picture.width = picture.height = across;
  const context = picture.getContext('2d')!;
  const image = context.createImageData(across, across);
  const step = size / cells;
  for (let row = 0; row < across; row++) {
    for (let column = 0; column < across; column++) {
      const at = row * across + column;
      const height = heights[at];
      const wet = height < SEA;
      const [grass, rock, sand, earth] = cover.subarray(at * 4, at * 4 + 4);
      const right = heights[at + (column < cells ? 1 : 0)];
      const below = heights[at + (row < cells ? across : 0)];
      const light = wet
        ? Math.max(0.72, 1 + (height - SEA) * 0.03)
        : Math.min(1.25, Math.max(0.6, 1 + ((right - height) * 0.6 + (below - height) * 0.6) / step));
      for (let part = 0; part < 3; part++) {
        let colour = WATER[part];
        if (!wet) {
          colour = MEADOW[part] + ((GRASS[part] - MEADOW[part]) * grass) / 255;
          for (const [amount, to] of [[sand, SAND], [earth, EARTH], [rock, ROCK]] as const) {
            colour += ((to[part] - colour) * amount) / 255;
          }
        }
        image.data[at * 4 + part] = colour * light;
      }
      image.data[at * 4 + 3] = 255;
    }
  }
  context.putImageData(image, 0, 0);
  return picture;
}

export function createMap(canvas: HTMLCanvasElement, land: Land) {
  const context = canvas.getContext('2d')!;
  const island = drawIsland(land);
  const middle = canvas.width / 2;
  const rim = middle - RIM;
  const scale = rim / REACH;

  function mark(path: () => void, fill: string, outline = INK) {
    context.beginPath();
    path();
    context.closePath();
    context.fillStyle = fill;
    context.strokeStyle = outline;
    context.lineWidth = 5;
    context.lineJoin = 'round';
    context.stroke();
    context.fill();
  }

  const outline = (points: readonly (readonly [number, number])[]) => () => {
    for (const [x, y] of points) context.lineTo(x, y);
  };
  const dot = (radius: number) => () => context.arc(0, 0, radius, 0, Math.PI * 2);

  /** Draws at a place, turned so that "up" points away from the soldier if it lies beyond the rim. */
  function at(spot: Spot, { soldier }: Game, yaw: number, paint: (beyond: boolean) => void) {
    const [x, z] = [spot.x - soldier.x, spot.z - soldier.z];
    const away = Math.hypot(x, z) * scale;
    const beyond = away > rim;
    const angle = Math.atan2(z, x) + yaw;
    const distance = beyond ? rim : away;
    context.save();
    context.translate(middle + Math.cos(angle) * distance, middle + Math.sin(angle) * distance);
    if (beyond) context.rotate(angle + Math.PI / 2);
    paint(beyond);
    context.restore();
  }

  /** Somewhere to go: a diamond, or a pointer at the rim. */
  const goal = (size: number) => (beyond: boolean) =>
    mark(outline(beyond ? [[0, -size], [size, size * 0.7], [-size, size * 0.7]] : [[0, -size], [size, 0], [0, size], [-size, 0]]), '#fff');

  return {
    draw(game: Game, yaw: number) {
      const { soldier } = game;
      context.clearRect(0, 0, canvas.width, canvas.height);
      context.save();
      context.beginPath();
      context.arc(middle, middle, rim, 0, Math.PI * 2);
      context.clip();
      context.fillStyle = `rgb(${WATER.map((part) => part * 0.72).join(' ')})`;
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.translate(middle, middle);
      context.rotate(yaw);
      context.scale(scale, scale);
      const edge = -land.size / 2;
      context.drawImage(island, edge - soldier.x, edge - soldier.z, land.size, land.size);
      context.restore();
      context.beginPath();
      context.arc(middle, middle, rim, 0, Math.PI * 2);
      context.lineWidth = 4;
      context.strokeStyle = INK;
      context.stroke();

      for (const foe of game.foes) {
        const away = Math.hypot(foe.x - soldier.x, foe.z - soldier.z);
        const awake = !['idle', 'return', 'felled'].includes(foe.state);
        if (awake && away < FOES_WITHIN) at(foe, game, yaw, () => mark(dot(7), '#d23c22', '#fff'));
      }
      game.beacons.forEach(({ lit }, index) => {
        at(land.beacons[index], game, yaw, (beyond) => {
          if (!lit) goal(13)(beyond);
          else if (!beyond) mark(dot(9), '#ffc940');
        });
      });
      if (game.summitOpen) at(land.summit, game, yaw, goal(18));

      context.save();
      context.translate(middle, middle);
      context.rotate(yaw - soldier.yaw);
      mark(outline([[0, -17], [12, 13], [0, 6], [-12, 13]]), '#ffc940');
      context.restore();
    },
  };
}
