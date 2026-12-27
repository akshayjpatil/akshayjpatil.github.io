import { playerX, speedAt, type Game, type GameEvent } from '../lib/jet';
import { Effects, Shape, type Paint } from './effects';
import { nozzles, turn } from './mesh';
import type { Layers, Renderer, Rgb, View } from './renderer';

const PLAYER_SCALE = 14;
const ENEMY_SCALE = 12.5;
/** Seconds to fly between the idle pose and the game. */
const ENTRY = 1.1;

const mix = (a: Rgb, b: Rgb, t: number) => a.map((v, i) => v + (b[i] - v) * t) as Rgb;
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const ease = (t: number) => t * t * (3 - 2 * t);
const clamp = (v: number, low: number, high: number) => Math.min(high, Math.max(low, v));

interface Metal {
  light: Rgb;
  shadow: Rgb;
  accent: Rgb;
}

export interface Theme extends Paint, Pick<View, 'dark' | 'paper' | 'ink' | 'teal'> {
  player: Metal;
  enemy: Metal;
}

/** Reads the site's colour tokens as they are now, in light or dark. */
export function readTheme(): Theme {
  const style = getComputedStyle(document.documentElement);
  const token = (name: string): Rgb => {
    const hex = style.getPropertyValue(name).trim().slice(1);
    const pairs = hex.length === 3 ? [...hex].map((c) => c + c) : hex.match(/../g)!;
    return pairs.slice(0, 3).map((pair) => parseInt(pair, 16) / 255) as Rgb;
  };
  const paper = token('--paper');
  const ink = token('--ink');
  const teal = token('--teal');
  const patch = token('--patch');
  const docs = token('--docs');
  const dark = paper[0] + paper[1] + paper[2] < 1.5;
  // The amber at full brightness, so that fire glows on a pale sky too.
  const flame = patch.map((v) => (v / Math.max(...patch)) ** (dark ? 1.8 : 1)) as Rgb;
  const [bright, deep] = dark ? [ink, paper] : [paper, ink];
  return {
    dark,
    paper,
    ink,
    teal,
    flame,
    spark: mix(flame, [1, 1, 1], 0.4),
    smoke: dark ? mix(paper, ink, 0.3) : mix(paper, ink, 0.42),
    player: {
      light: dark ? bright : mix(deep, bright, 0.5),
      shadow: dark ? mix(bright, deep, 0.62) : deep,
      accent: dark ? teal : mix(teal, [0, 0.9, 0.8], 0.35),
    },
    enemy: {
      light: dark ? docs : mix(docs, bright, 0.3),
      shadow: dark ? mix(docs, deep, 0.7) : mix(docs, [0, 0, 0], 0.45),
      accent: flame,
    },
  };
}

interface Pose {
  x: number;
  y: number;
  scale: number;
  roll: number;
  pitch: number;
}

/** Everything that is drawn: the player's jet, what it meets, and the effects. */
export class Scene {
  readonly effects = new Effects();
  theme = readTheme();
  private time = 0;
  private scroll = 0;
  private speed = 0.55;
  /** 0 in the idle pose, 1 in the game. */
  private entry = 0;
  private roll = 0;
  private pitch = 0;
  private trail = 0;
  /** Set after a crash, until the next flight. */
  private wrecked = false;

  constructor(private readonly calm: boolean) {}

  /** Clears the last flight away. */
  rest() {
    this.effects.clear();
    this.wrecked = false;
  }

  private paintEvents(game: Game, events: GameEvent[]) {
    const { effects, theme } = this;
    for (const event of events) {
      const { x, y } = event;
      if (event.type === 'tracer') {
        effects.add({ shape: Shape.puff, x, y, color: theme.spark, size: 3.4, life: 0.06, glow: 0.4 });
      } else if (event.type === 'shot') {
        effects.add({ shape: Shape.puff, x, y, color: theme.spark, size: 6, life: 0.12, glow: 0.3 });
      } else if (event.type === 'spark') {
        for (let i = 0; i < 3; i++) {
          effects.spark(x, y, 0, Math.PI + (Math.random() - 0.5) * 2, 40 + Math.random() * 60, theme);
        }
      } else if (event.type === 'kill') {
        const size = event.kind === 'gunner' ? 1.25 : 1;
        effects.explode(x, y, -30 * speedAt(game.time), size, theme.enemy.light, theme);
        effects.shake = Math.max(effects.shake, 0.22);
      } else if (event.type === 'hurt') {
        effects.shake = 1;
        effects.explode(x + 6, y, 0, 0.6, theme.player.light, theme);
      } else {
        this.wrecked = true;
        effects.explode(x, y, 12, 1.9, theme.player.light, theme);
      }
    }
  }

  advance(dt: number, game: Game | null, events: GameEvent[]) {
    this.time += dt;
    this.entry = clamp(this.entry + (game ? dt : -dt) / ENTRY, 0, 1);
    const cruising = game ? 1.35 * speedAt(game.time) : 0.42;
    this.speed += (cruising * (this.calm ? 0.4 : 1) - this.speed) * Math.min(1, dt * 1.6);
    this.scroll += this.speed * 34 * dt;

    const vy = game ? game.player.vy : 0;
    this.roll += (clamp(vy / 92, -1.3, 1.3) * -0.62 - this.roll) * Math.min(1, dt * 9);
    this.pitch += (clamp(vy / 92, -1.3, 1.3) * 0.2 - this.pitch) * Math.min(1, dt * 9);

    if (game) this.paintEvents(game, events);
    this.effects.advance(dt);
    if (game && !this.wrecked) this.leaveTrail(game, dt);
  }

  /** Damage smokes. Hard turns pull vapour off the wingtips. */
  private leaveTrail(game: Game, dt: number) {
    const { x, y, vy } = game.player;
    this.trail += dt;
    if (this.trail < 0.03 || this.entry < 1) return;
    this.trail = 0;
    const drift = -60 * this.speed;
    if (game.hulls < 3) {
      this.effects.add({
        shape: Shape.puff, layer: 'back', x: x - 11, y: y + 1, vx: drift, vy: 5 + Math.random() * 6,
        color: this.theme.smoke, size: 2.2, grow: 8, life: 0.7, alpha: game.hulls === 1 ? 0.75 : 0.35,
      });
    }
    if (Math.abs(vy) > 55) {
      for (const side of [-1, 1]) {
        const [dx, dy] = turn([-0.55, 0, 0.86 * side], this.roll, this.pitch, 1);
        this.effects.add({
          shape: Shape.puff, layer: 'back', x: x + dx * PLAYER_SCALE - 2, y: y + dy * PLAYER_SCALE,
          vx: drift, color: this.theme.dark ? this.theme.ink : [1, 1, 1],
          size: 1.1, stretch: 2.6, grow: 1.5, life: 0.35, alpha: 0.55,
        });
      }
    }
  }

  private pose(width: number, game: Game | null): Pose {
    const t = ease(this.entry);
    const sway = this.calm ? 0 : 1;
    const x = lerp(width < 200 ? width * 0.56 : width * 0.55, playerX(width), t);
    const y = lerp(61 + Math.sin(this.time * 0.9) * 1.6 * sway, game?.player.y ?? 48, t);
    return {
      x,
      y,
      scale: lerp(Math.min(35, width * 0.21), PLAYER_SCALE, t),
      roll: lerp(0.3 + Math.sin(this.time * 0.6) * 0.09 * sway, 0.22 + this.roll, t),
      pitch: lerp(0.13 + Math.sin(this.time * 0.9 + 1) * 0.02 * sway, this.pitch, t),
    };
  }

  private exhaust(layers: Layers, pose: Pose, model: 0 | 1, facing: 1 | -1, power: number) {
    const { flame } = this.theme;
    const flicker = this.calm ? 1 : 0.92 + Math.sin(this.time * 71 + pose.y) * 0.08;
    for (const nozzle of nozzles[model]) {
      const [dx, dy] = turn(nozzle, pose.roll, pose.pitch, facing);
      const x = pose.x + dx * pose.scale;
      const y = pose.y + dy * pose.scale;
      const length = pose.scale * 0.42 * power * flicker;
      const angle = pose.pitch * facing + (facing === 1 ? 0 : Math.PI);
      const [cx, cy] = [x - Math.cos(angle) * length, y - Math.sin(angle) * length];
      layers.back.add(
        cx, cy, length, pose.scale * 0.085,
        angle, Shape.flame, 0.15, 0,
        ...flame, 0.95,
      );
      layers.back.add(
        x, y, pose.scale * 0.34, pose.scale * 0.34,
        0, Shape.puff, 0.5, 0,
        ...flame, 0.4,
      );
    }
  }

  private jet(batch: Layers['players'], pose: Pose, facing: 1 | -1, metal: Metal, flash: number, alpha = 1) {
    batch.add(
      pose.x, pose.y, 0, pose.scale,
      pose.roll, pose.pitch, facing, flash,
      ...metal.light, alpha,
      ...metal.shadow, 1,
      ...metal.accent, 1,
    );
  }

  draw(renderer: Renderer, width: number, game: Game | null) {
    const { layers } = renderer;
    const { theme, effects } = this;
    for (const batch of Object.values(layers)) batch.count = 0;

    this.effects.draw(layers);

    if (!this.wrecked) {
      const pose = this.pose(width, game);
      const { safeFor = 0 } = game?.player ?? {};
      const faded = safeFor > 0 && Math.sin(safeFor * 24) > 0;
      this.exhaust(layers, pose, 0, 1, lerp(0.85, 1 + this.pitch, ease(this.entry)));
      this.jet(layers.players, pose, 1, theme.player, 0, faded ? 0.4 : 1);
    }

    for (const enemy of game?.enemies ?? []) {
      const pose = {
        x: enemy.x,
        y: enemy.y,
        scale: ENEMY_SCALE * (enemy.kind === 'gunner' ? 1.2 : 1),
        roll: 0.2 - enemy.vy * 0.014,
        pitch: enemy.vy * 0.005,
      };
      this.exhaust(layers, pose, 1, -1, 0.8);
      this.jet(layers.enemies, pose, -1, theme.enemy, Math.max(0, 0.75 - enemy.sinceHit * 9));
    }

    for (const { x, y } of game?.tracers ?? []) {
      layers.front.add(x, y, 7, 1.1, 0, Shape.tracer, 0, 0, ...(theme.dark ? theme.teal : theme.player.accent), 1);
    }
    for (const { x, y } of game?.shots ?? []) {
      layers.front.add(x, y, 5, 5, 0, Shape.puff, 0.3, 0, ...theme.flame, 0.7);
      layers.front.add(x, y, 4.2, 1.5, Math.PI, Shape.tracer, 0, 0, ...theme.flame, 1);
    }

    const force = this.calm ? 0 : effects.shake ** 2 * 2.6;
    renderer.draw({
      width,
      time: this.time,
      scroll: this.scroll,
      shake: [Math.sin(this.time * 83) * force, Math.cos(this.time * 67) * force],
      dark: theme.dark,
      paper: theme.paper,
      ink: theme.ink,
      teal: theme.teal,
      flame: theme.flame,
    });
  }
}
