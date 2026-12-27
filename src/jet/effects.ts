import type { Layers, Rgb } from './renderer';

/** Shape numbers used by the sprite shader. */
export const Shape = { puff: 0, tracer: 1, flame: 2, ring: 3, shard: 4, fire: 5 } as const;

interface Particle {
  shape: number;
  layer: 'back' | 'front';
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** How quickly it slows down, and how quickly it falls. */
  drag: number;
  fall: number;
  turn: number;
  spin: number;
  size: number;
  grow: number;
  stretch: number;
  color: Rgb;
  alpha: number;
  glow: number;
  age: number;
  life: number;
}

export interface Paint {
  flame: Rgb;
  smoke: Rgb;
  spark: Rgb;
}

const MAX_PARTICLES = 900;
const between = (low: number, high: number) => low + Math.random() * (high - low);

/** Smoke, fire and sparks. They never change the game, so they use plain randomness. */
export class Effects {
  private particles: Particle[] = [];
  /** 0 to 1. How hard the picture is shaking. */
  shake = 0;

  get busy() {
    return this.particles.length > 0;
  }

  clear() {
    this.particles = [];
    this.shake = 0;
  }

  add(particle: Partial<Particle> & Pick<Particle, 'shape' | 'x' | 'y' | 'color' | 'size' | 'life'>) {
    if (this.particles.length >= MAX_PARTICLES) this.particles.shift();
    this.particles.push({
      layer: 'front',
      vx: 0,
      vy: 0,
      drag: 0,
      fall: 0,
      turn: 0,
      spin: 0,
      grow: 0,
      stretch: 1,
      alpha: 1,
      glow: 0,
      age: 0,
      ...particle,
    });
  }

  /** `size` is 1 for an enemy. `vx` is the speed the wreck carries on at. */
  explode(x: number, y: number, vx: number, size: number, metal: Rgb, paint: Paint) {
    this.add({ shape: Shape.puff, x, y, vx, color: [1, 0.96, 0.85], size: 26 * size, grow: 40, life: 0.16, glow: 0.4 });
    this.add({ shape: Shape.ring, x, y, vx, color: paint.spark, size: 5 * size, grow: 85 * size, life: 0.38, alpha: 0.8 });
    for (let i = 0; i < 8 * size; i++) {
      this.add({
        shape: Shape.puff,
        layer: 'back',
        x: x + between(-5, 5) * size,
        y: y + between(-3, 3) * size,
        vx: vx * 0.7 + between(-22, 22),
        vy: between(-10, 20),
        drag: 1.4,
        color: paint.smoke,
        size: between(6, 11) * size,
        grow: 9,
        life: between(0.8, 1.5),
        alpha: 0.6,
      });
    }
    for (let i = 0; i < 9 * size; i++) {
      const angle = Math.random() * Math.PI * 2;
      const push = between(4, 42) * size;
      this.add({
        shape: Shape.fire,
        x: x + Math.cos(angle) * 3 * size,
        y: y + Math.sin(angle) * 2 * size,
        vx: vx * 0.8 + Math.cos(angle) * push,
        vy: Math.sin(angle) * push * 0.75,
        drag: 3,
        turn: Math.random() * 6,
        color: paint.flame,
        size: between(6, 11) * size,
        grow: 12,
        life: between(0.35, 0.75),
      });
    }
    for (let i = 0; i < 16 * size; i++) {
      this.spark(x, y, vx, Math.random() * Math.PI * 2, between(50, 150) * Math.sqrt(size), paint);
    }
    for (let i = 0; i < 7 * size; i++) {
      this.add({
        shape: Shape.shard,
        x,
        y,
        vx: vx * 0.8 + between(-60, 60),
        vy: between(-30, 70),
        fall: 95,
        turn: Math.random() * 6,
        spin: between(-14, 14),
        color: metal,
        size: between(1, 2.6) * size,
        life: between(0.7, 1.3),
      });
    }
  }

  spark(x: number, y: number, vx: number, angle: number, speed: number, paint: Paint) {
    this.add({
      shape: Shape.tracer,
      x,
      y,
      vx: vx * 0.5 + Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      drag: 3.5,
      fall: 50,
      color: paint.flame,
      size: 0.75,
      stretch: 5,
      life: between(0.2, 0.55),
    });
  }

  advance(dt: number) {
    this.shake = Math.max(0, this.shake - dt * 2.4);
    for (const particle of this.particles) {
      particle.age += dt;
      const slow = Math.exp(-particle.drag * dt);
      particle.vx *= slow;
      particle.vy = particle.vy * slow - particle.fall * dt;
      particle.x += particle.vx * dt;
      particle.y += particle.vy * dt;
      particle.turn += particle.spin * dt;
      particle.size += particle.grow * dt;
    }
    this.particles = this.particles.filter(({ age, life }) => age < life);
  }

  draw(layers: Layers) {
    for (const p of this.particles) {
      const age = p.age / p.life;
      // Fire is eaten away by the shader instead of fading.
      const alpha = p.alpha * (p.shape === Shape.fire ? 1 : 1 - age * age);
      const turn = p.shape === Shape.tracer ? Math.atan2(p.vy, p.vx) : p.turn;
      layers[p.layer].add(
        p.x, p.y, p.size * p.stretch, p.size,
        turn, p.shape, p.glow, age,
        ...p.color, alpha,
      );
    }
  }
}
