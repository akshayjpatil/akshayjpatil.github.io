/** The island as it is seen: puts its parts together, and says where the camera and the sun's shadows are. */
import {
  DirectionalLight,
  Mesh,
  PerspectiveCamera,
  Scene,
  Vector3,
  type Object3D,
  type WebGPURenderer,
} from 'three/webgpu';
import { uniform } from 'three/tsl';
import { mix, smooth } from '../jet/noise';
import { plainOf } from '../jet/plain';
import type { Post } from '../jet/post';
import { beingLit, newGame, SEA, turnBetween, type Game, type GameEvent } from '../lib/isle';
import { createAir, SUN, type Air } from './air';
import { createCast } from './cast';
import { createDrift } from './drift';
import { createEffects } from './effects';
import { createFlora } from './flora';
import { createGround } from './ground';
import { readable, type Land } from './land';
import { createPaint } from './paint';
import { createStones } from './stones';
import type { Surveyed } from './survey';
import { createTread, type Tread } from './tread';
import { createWater } from './water';

const SHADOW_REACH = 42;
const SHADOW_SIZE = 2048;
/** Behind the soldier and above the ground. In a fight the camera stands further back. */
const CHASE = { back: 6.6, up: 3.1, fight: 2.4, wonder: 5 };
/** Seconds that a new light is looked up at. */
const WONDER_SECONDS = 3;
/** Radians a second that the camera swings round to where the soldier goes, at most. */
const SWING = 1.15;
/** How closely the camera keeps up, so that he pulls ahead a little as he sets off and is caught up with as he stops. */
const KEEP_UP = 11;
/** Further than this he has not run but is somewhere else, and the camera with him. */
const ELSEWHERE = 2.5;
/** Before a game: low and close behind, looking north to the summit. */
const OPENING = { back: 5, up: 2, side: 1.5, gaze: 1.5, yaw: 0 };
/** The same on a stage narrower than 1.9 times its height, where the button would cover the soldier. */
const OPENING_NARROW = { side: -1.2, gaze: 0.2 };
/** Seconds from that view to the one in play. */
const SETTLE_SECONDS = 1.6;

const LOOK = {
  glow: uniform(0.2),
  glowFrom: uniform(2.4),
  contrast: uniform(0.16),
  colour: uniform(1.12),
  corners: uniform(0.1),
};

/** Across the shadow map, and up it. */
const RIGHT = new Vector3(0, 1, 0).cross(SUN).normalize();
const UP = SUN.clone().cross(RIGHT);

const breathe = () => new Promise<void>((resolve) => setTimeout(resolve));

interface Parts {
  air: Air;
  flora: ReturnType<typeof createFlora>;
  stones: ReturnType<typeof createStones>;
  cast: ReturnType<typeof createCast>;
  effects: ReturnType<typeof createEffects>;
  water: ReturnType<typeof createWater>;
  drift: ReturnType<typeof createDrift>;
  tread: Tread;
}

export class World {
  /** Which way the camera looks, as a heading. "Up" on the screen is this way over the ground. */
  yaw = OPENING.yaw;
  readonly camera = new PerspectiveCamera(50, 1, 0.3, 1600);
  private readonly scene = new Scene();
  private readonly sun = new DirectionalLight();
  private readonly focus = new Vector3();
  private readonly eye = new Vector3();
  private readonly gaze = new Vector3();
  private readonly muzzle = new Vector3();
  /** Where the camera takes the soldier to be. */
  private readonly followed = { x: 0, z: 0 };
  private seconds = 0;
  /** 0 is the view before a game, and 1 the view in play. */
  private settled = 0;
  private fighting = 0;
  /** 0 to 1 as the camera stands back to take in a beacon being lit, and the seconds that it stays so. */
  private wonder = 0;
  private wonderLeft = 0;
  private shake = 0;
  private lift = 0;
  private narrow = 0;
  private plain = false;
  private thinned = false;
  private post: Post | null = null;
  private postFor: WebGPURenderer | null = null;
  /** What the beacons and creatures look like while nobody plays. */
  private resting: Game;

  private constructor(
    readonly land: Land,
    private readonly parts: Parts,
    scenery: Object3D[],
  ) {
    const { scene, sun } = this;
    const { air, flora, stones, cast, effects, water, drift } = parts;
    this.resting = newGame(land);
    scene.fogNode = air.fog;
    sun.color.setRGB(...air.look.sunlight.value.toArray());
    sun.intensity = 1;
    sun.castShadow = true;
    sun.shadow.mapSize.set(SHADOW_SIZE, SHADOW_SIZE);
    sun.shadow.bias = -0.0008;
    sun.shadow.normalBias = 0.12;
    sun.shadow.radius = 1.6;
    const edges = { left: -SHADOW_REACH, right: SHADOW_REACH, top: SHADOW_REACH, bottom: -SHADOW_REACH };
    Object.assign(sun.shadow.camera, edges, { near: 10, far: 320 });
    scene.add(sun, sun.target, air.dome, ...scenery, flora.group, stones.group, cast.group, effects.group, water.group, drift.mesh);
    this.advance(0, null, [], true);
  }

  /** Makes everything, stopping often so that the page can respond. */
  static async build({ land: numbers, patterns, cast: shapes }: Surveyed) {
    const land = readable(numbers);
    const air = createAir(patterns);
    const paint = createPaint(air);
    await breathe();
    const ground = createGround(land, air, paint);
    await breathe();
    const tread = createTread(land.heightAt);
    const water = createWater(land, air, ground.heights, tread);
    await breathe();
    const flora = createFlora(land, ground, air, paint, tread);
    await breathe();
    const stones = createStones(land, air, paint);
    await breathe();
    const cast = createCast(air, paint, shapes, land.heightAt);
    await breathe();
    const effects = createEffects(air, land.heightAt);
    const drift = createDrift(land, air, paint);
    return new World(land, { air, flora, stones, cast, effects, water, drift, tread }, [ground.group]);
  }

  /** Something still moves after a game has ended. */
  get busy() {
    return this.parts.effects.busy;
  }

  /** Leaves out the shadows, the glow and much of the grass, for a slow graphics card. */
  get simple() {
    return this.thinned;
  }

  set simple(on: boolean) {
    this.thinned = on;
    this.parts.flora.thin(on ? 0.35 : 1);
    // Taking the shadows out for good would have every material made again, all at once.
    this.sun.shadow.intensity = on ? 0 : 1;
    this.sun.shadow.autoUpdate = !on;
    if (on) this.dropPost();
  }

  get isPlain() {
    return this.plain;
  }

  /** Draws what a processor can, for good, because nothing better is left to draw with. */
  makePlain() {
    if (this.plain) return;
    this.simple = true;
    this.plain = true;
    this.sun.castShadow = false;
    this.parts.flora.thin(0);
    this.scene.traverse((thing) => {
      if (thing instanceof Mesh) thing.material = plainOf(thing.material);
    });
  }

  private dropPost() {
    this.post?.close();
    this.post = null;
  }

  /** Has the graphics card get everything ready, so that the first frames are not late. */
  async prepare(three: WebGPURenderer) {
    this.dropPost();
    this.postFor = three;
    const hidden: Object3D[] = [];
    // Creatures and beams that come later would hold up the frame that first shows them.
    this.scene.traverse((thing) => {
      if (!thing.visible) hidden.push(thing);
      thing.visible = true;
    });
    try {
      if (this.simple) await three.compileAsync(this.scene, this.camera);
      else {
        const { createPost } = await import('../jet/post');
        const post = await createPost(three, this.scene, this.camera, LOOK);
        if (this.simple || this.postFor !== three) post.close();
        else this.post = post;
      }
    } catch {
      // The world is still whole without the glow, and gets ready as it is drawn.
    } finally {
      for (const thing of hidden) thing.visible = false;
    }
  }

  /** Back to the view before a game. */
  rest() {
    this.parts.effects.clear();
    this.parts.tread.clear();
    this.settled = this.fighting = this.shake = this.wonder = this.wonderLeft = 0;
    this.yaw = OPENING.yaw;
  }

  resize(width: number, height: number) {
    const { camera } = this;
    camera.aspect = width / height;
    // A phone held upright sees less to the sides, so it looks from further back and wider.
    this.narrow = smooth(1.1, 0.5, camera.aspect);
    camera.fov = mix(camera.aspect > 2.6 ? 40 : 48, 62, this.narrow);
    camera.updateProjectionMatrix();
  }

  /** Moves the world on by `dt`. `calm` keeps the camera from shaking. */
  advance(dt: number, game: Game | null, events: readonly GameEvent[], calm: boolean) {
    const { air, flora, stones, cast, effects, water, drift, tread } = this.parts;
    const { land, resting } = this;
    this.seconds += dt;
    air.clock.value = this.seconds;
    const seen = game ?? resting;
    const { start } = land;
    if (!game) cast.pose({ ...start, y: land.heightAt(start.x, start.z) });
    cast.update(game, dt);
    effects.update(dt, game, events, cast.muzzle(this.muzzle));
    stones.show(seen.beacons, seen.summit, seen.summitOpen, this.seconds);
    for (const event of events) {
      if (event.type === 'beacon' || event.type === 'won') this.wonderLeft = WONDER_SECONDS;
      if (event.type === 'hurt') this.shake = 0.5;
      if (event.type === 'burst' && event.kind === 'boulder') this.shake = Math.max(this.shake, 0.3);
    }
    this.shake = calm ? 0 : this.shake * Math.exp(-dt * 6);
    this.look(dt, game);
    const { soldier } = seen;
    const feet = this.muzzle.set(soldier.x, soldier.y, soldier.z);
    tread.update(dt, game, feet, events);
    drift.update(dt, soldier);
    water.follow(feet);
    flora.follow(this.focus, feet);
    this.shine();
  }

  private look(dt: number, game: Game | null) {
    const { camera, land, eye, gaze } = this;
    const subject = game?.soldier ?? { ...land.start, y: land.heightAt(land.start.x, land.start.z) };
    const { y } = subject;
    const fresh = this.settled === 0;
    const { followed } = this;
    const away = Math.hypot(subject.x - followed.x, subject.z - followed.z);
    const near = fresh || away > ELSEWHERE ? 1 : 1 - Math.exp(-dt * KEEP_UP);
    followed.x = mix(followed.x, subject.x, near);
    followed.z = mix(followed.z, subject.z, near);
    const { x, z } = followed;
    if (!game) this.settled = 0;
    else if (dt) this.settled = Math.min(1, this.settled + dt / SETTLE_SECONDS);
    if (game) {
      const { vx, vz, target } = game.soldier;
      const speed = Math.hypot(vx, vz);
      this.fighting += ((target === null ? 0 : 1) - this.fighting) * (1 - Math.exp(-dt * 2));
      const lighting = beingLit(game, land) !== null;
      this.wonderLeft = Math.max(0, this.wonderLeft - dt);
      this.wonder += ((lighting || this.wonderLeft ? 1 : 0) - this.wonder) * (1 - Math.exp(-dt * 1.6));
      // Turned most by going sideways, and not at all by coming back toward the camera.
      if (speed > 0.5) {
        const turn = turnBetween(this.yaw, Math.atan2(-vx, -vz));
        const pull = Math.sin(turn) * Math.min(1, speed / 5);
        this.yaw += pull * SWING * mix(1, 0.45, this.fighting) * dt;
      }
    }
    const play = smooth(0, 1, this.settled);
    // Hills and steps are followed gently, so that the picture does not jolt.
    this.lift = dt && !fresh ? this.lift + (y - this.lift) * (1 - Math.exp(-dt * 7)) : y;
    const back = mix(OPENING.back, CHASE.back + CHASE.fight * this.fighting + CHASE.wonder * this.wonder + this.narrow * 2.6, play);
    const up = mix(OPENING.up, CHASE.up + this.fighting * 0.9 + this.narrow * 1.1, play);
    const opening = camera.aspect < 1.9 ? OPENING_NARROW : OPENING;
    const side = mix(opening.side, 0, play);
    const [sin, cos] = [Math.sin(this.yaw), Math.cos(this.yaw)];
    eye.set(x + sin * back + cos * side, this.lift + up, z + cos * back - sin * side);
    // Over any rise between the camera and the soldier, and never in the sea.
    for (const part of [1, 0.66, 0.33]) {
      const ground = land.heightAt(mix(x, eye.x, part), mix(z, eye.z, part));
      eye.y = Math.max(eye.y, (Math.max(ground, SEA) + 0.7 - (this.lift + 1.2) * (1 - part)) / part);
    }
    const ahead = mix(9, 5, play);
    gaze.set(x - sin * ahead, this.lift + mix(opening.gaze, 1.35 + this.wonder * 2.6, play), z - cos * ahead);
    if (this.shake > 0.01) {
      eye.x += Math.sin(this.seconds * 71) * this.shake * 0.12;
      eye.y += Math.sin(this.seconds * 83) * this.shake * 0.12;
    }
    camera.position.copy(eye);
    camera.lookAt(gaze);
    this.focus.set(x - sin * 14, y, z - cos * 14);
  }

  /** Keeps the shadows around what the camera sees, in whole steps of the shadow map, so that their edges keep still. */
  private shine() {
    const { sun, focus } = this;
    const step = (SHADOW_REACH * 2) / SHADOW_SIZE;
    sun.target.position
      .set(0, 0, 0)
      .addScaledVector(RIGHT, Math.round(focus.dot(RIGHT) / step) * step)
      .addScaledVector(UP, Math.round(focus.dot(UP) / step) * step)
      .addScaledVector(SUN, focus.dot(SUN));
    sun.position.copy(sun.target.position).addScaledVector(SUN, 160);
  }

  draw(three: WebGPURenderer) {
    if (this.post?.renderer === three) this.post.render();
    else three.render(this.scene, this.camera);
  }
}
