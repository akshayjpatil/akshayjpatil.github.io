/** The world as it is seen: where the jet, the enemies, the valley and the camera are. */
import {
  DirectionalLight,
  HemisphereLight,
  Mesh,
  Color,
  Object3D,
  PerspectiveCamera,
  Scene,
  Vector3,
  type WebGPURenderer,
} from 'three/webgpu';
import { speedAt, type Game, type GameEvent } from '../lib/jet';
import { createAir } from './air';
import { Effects } from './effects';
import { createGround, LENGTH, LENGTHS } from './ground';
import { LOOP, middle, SKYLIGHT, slant, SUN, SUNLIGHT } from './land';
import { clamp, mix, smooth } from './noise';
import { createPlanes, ENGINE, MOST_ENEMIES, WING_TIP } from './planes';
import { plainOf } from './plain';
import { createPlants, SHADOW_LAYER } from './plants';
import type { Post } from './post';
import type { FirstSurvey } from './survey';

/** Metres a second at take-off. The valley goes by slower than the enemies come. */
const FLYING_SPEED = 92;
const IDLE_SPEED = 55;
/** A good place to be seen before the first flight: a lake with an island ahead. */
const FIRST_VIEW = 190;
const SHADOW_REACH = 175;
const SHADOW_SIZE = 1024;
/** Behind the jet, and above it. */
const CHASE = { back: 25, up: 5.6, ahead: 90 };

const TRACER = [0.02, 2.4, 1.9] as const;
const MUZZLE = [4.5, 3, 1.3] as const;
const SHOT = [2.7, 0.04, 0.03] as const;
const NOZZLE = [3, 1.5, 0.7] as const;
const VAPOUR = [0.95, 0.98, 1] as const;
/** Where the guns are, on each side of the jet's middle. */
const GUN = { x: 1.25, y: 0.25, z: -4.2 };
const SIGHT = [1.5, 1.6, 1.6] as const;

export class World {
  /** Leaves out what is fine and near, and the shadows, for a slow graphics card. */
  simple = false;
  /** Draws every material's plain stand-in. */
  private plain = false;
  readonly effects: Effects;
  readonly camera = new PerspectiveCamera(45, 1, 0.5, 14000);
  private readonly scene = new Scene();
  private readonly sun = new DirectionalLight();
  private readonly helper = new Object3D();
  /** How far up the valley the jet is. It goes back to the start at the end of the loop. */
  private along = FIRST_VIEW;
  private player = { x: 0, y: 19, vx: 0, vy: 0 };
  private roll = 0;
  private pitch = 0;
  /** 0 is the view before a flight, and 1 is the view from behind the jet. */
  private chase = 0;
  private shake = 0;
  private seconds = 0;
  private hidden = false;
  private smokeIn = 0;
  private splashIn = 0;
  private trails: { left: Vector3; right: Vector3; strength: number }[] = [];
  private narrow = false;
  private post: Post | null = null;
  /** The renderer that the glow and grading have been asked for. */
  private postFor: WebGPURenderer | null = null;
  private postReady = Promise.resolve();
  private enemiesFor: WebGPURenderer | null = null;

  private constructor(
    private readonly air: ReturnType<typeof createAir>,
    private readonly ground: ReturnType<typeof createGround>,
    private readonly plants: ReturnType<typeof createPlants>,
    private readonly planes: ReturnType<typeof createPlanes>,
  ) {
    this.effects = new Effects(air);
    const { scene, sun } = this;
    scene.fogNode = air.fog;
    sun.color.setRGB(...SUNLIGHT);
    sun.intensity = Math.PI;
    sun.castShadow = true;
    sun.shadow.mapSize.set(SHADOW_SIZE, SHADOW_SIZE);
    sun.shadow.camera.layers.enable(SHADOW_LAYER);
    sun.shadow.radius = 1.5;
    sun.shadow.bias = -0.0006;
    const reach = { left: -SHADOW_REACH, right: SHADOW_REACH, top: SHADOW_REACH, bottom: -SHADOW_REACH };
    Object.assign(sun.shadow.camera, reach, { near: 10, far: 900 });
    const sky = new HemisphereLight(new Color(...SKYLIGHT), new Color(0.2, 0.19, 0.13), Math.PI);
    scene.add(sun, sun.target, sky, air.dome, ground.peaks);
    ground.lengths.forEach(({ group }, index) => {
      group.add(...plants[index].meshes);
      scene.add(group);
    });
    scene.add(planes.player, ...Object.values(planes.enemies).map(({ mesh }) => mesh), this.effects.mesh);
    planes.player.rotation.order = this.helper.rotation.order = 'YXZ';
  }

  /** Makes everything, stopping often so that the page can respond. */
  static async build(surveyed: FirstSurvey) {
    const breathe = () => new Promise<void>((resolve) => setTimeout(resolve));
    const [{ land, planting }, patterns] = await surveyed;
    const air = createAir(patterns);
    await breathe();
    const ground = createGround(land, air);
    await breathe();
    const plants = createPlants(land, planting, air);
    await breathe();
    return new World(air, ground, plants, createPlanes(air));
  }

  /** Draws what a processor can, for good, because nothing better is left to draw with. */
  makePlain() {
    if (this.plain) return;
    this.plain = this.simple = true;
    this.sun.castShadow = false;
    this.scene.traverse((thing) => {
      if (thing instanceof Mesh) thing.material = plainOf(thing.material);
    });
  }

  get isPlain() {
    return this.plain;
  }

  /** Has the graphics card get everything ready, so that the first frames are not late. */
  async prepare(renderer: WebGPURenderer) {
    this.pose(null);
    if (!this.simple) await this.addPost(renderer);
    if (this.post) return;
    await renderer.compileAsync(this.scene, this.camera);
  }

  /**
   * Gets the enemies ready while nothing is waiting, or they would hold up the
   * frame that first shows them. The next picture hides them again.
   */
  private readyEnemies(renderer: WebGPURenderer) {
    this.enemiesFor = renderer;
    for (const { mesh } of Object.values(this.planes.enemies)) mesh.visible = true;
    void this.post?.prepare().catch(() => {});
  }

  /** Adds the glow and grading. A new renderer needs its own, and the world is drawn without until then. */
  private addPost(renderer: WebGPURenderer) {
    if (this.postFor === renderer) return this.postReady;
    this.postFor = renderer;
    return (this.postReady = this.loadPost(renderer));
  }

  private async loadPost(renderer: WebGPURenderer) {
    try {
      this.post?.close();
      this.post = null;
      const { createPost } = await import('./post');
      if (this.postFor !== renderer) return;
      const post = await createPost(renderer, this.scene, this.camera);
      if (this.postFor === renderer) this.post = post;
      else post.close();
    } catch {
      // The world is still whole without them.
    }
  }

  /** Back to the view before a flight. */
  rest() {
    this.effects.clear();
    this.trails = [];
    this.shake = 0;
    this.hidden = false;
  }

  resize(width: number, height: number) {
    const { camera } = this;
    camera.aspect = width / height;
    // A wide stage sees far to both sides, and a narrow one still sees both sides of the lake.
    const across = Math.tan((62 * Math.PI) / 360) / camera.aspect;
    camera.fov = clamp((Math.atan(across) * 360) / Math.PI, 37, 60);
    this.narrow = camera.aspect < 1.9;
    camera.updateProjectionMatrix();
  }

  /** Where something in the valley is drawn. `z` is metres ahead of the jet. */
  private place(x: number, y: number, z: number, into = new Vector3()) {
    const along = this.along + z;
    return into.set(middle(along) + x, y, -along);
  }

  advance(dt: number, game: Game | null, events: GameEvent[], calm: boolean) {
    this.seconds += dt;
    this.air.clock.value = this.seconds;
    const flying = game !== null && !game.over;
    const wanted = game ? FLYING_SPEED * Math.sqrt(speedAt(game.time)) : IDLE_SPEED;
    const speed = game?.over ? wanted * 0.25 : wanted;

    this.along += speed * dt;
    let shift = 0;
    if (this.along >= LOOP) {
      this.along -= LOOP;
      shift = LOOP;
      for (const { left, right } of this.trails) {
        left.z += LOOP;
        right.z += LOOP;
      }
    }
    this.effects.advance(dt, shift);

    const { player } = this;
    const before = { ...player };
    if (game) {
      const { x, y, vx, vy } = game.player;
      Object.assign(player, { vx, vy });
      // From the idle pose, slide over to where the game has the jet.
      const catchUp = calm ? 1 : clamp(this.chase * 1.2, 0, 1) ** 2;
      player.x = mix(before.x, x, catchUp);
      player.y = mix(before.y, y, catchUp);
    } else {
      const ease = calm ? 1 : 1 - Math.exp(-dt * 1.6);
      const [x, y] = [Math.sin(this.seconds * 0.5) * 2.2, 19 + Math.sin(this.seconds * 0.8) * 0.9];
      player.x = mix(player.x, x, ease);
      player.y = mix(player.y, y, ease);
      player.vx = player.vy = 0;
    }
    this.chase = calm ? Number(!!game) : clamp(this.chase + (game ? dt / 1.1 : -dt / 1.5), 0, 1);

    // Lean into the valley's turns and into the player's own.
    const turning = (slant(this.along + 30) - slant(this.along - 30)) * 1.9;
    const ease = 1 - Math.exp(-dt * 7);
    this.roll = mix(this.roll, clamp(-player.vx * 0.024 - turning, -1.15, 1.15), ease);
    this.pitch = mix(this.pitch, clamp(player.vy * 0.0085, -0.4, 0.4), ease);
    this.shake = calm ? 0 : Math.max(0, this.shake - dt * 2.2);

    const at = new Vector3();
    for (const event of events) {
      this.place(event.x, event.y, event.z, at);
      if (event.type === 'tracer') this.effects.firing = 1;
      if (event.type === 'spark') this.effects.spark(at);
      if (event.type === 'kill') this.effects.explode(at, 40, event.kind === 'gunner' ? 1.4 : 1);
      if (event.type === 'hurt') {
        this.effects.spark(at, -speed);
        this.shake = calm ? 0 : 1;
      }
      if (event.type === 'over') {
        this.effects.explode(at, -30, 1.05);
        this.hidden = true;
      }
    }

    if (flying && game.hulls < 2 && (this.smokeIn -= dt) <= 0) {
      this.smokeIn = 0.05;
      this.effects.trail(this.onJet(-1, 0.2, 5, at));
    }
    // Water kicked up by flying low.
    if (flying && player.y < 13.5 && (this.splashIn -= dt) <= 0) {
      this.splashIn = 0.022;
      const side = Math.random() < 0.5 ? -1 : 1;
      // Ahead of the jet, because the camera does not see the water right below it.
      const ahead = 13 + Math.random() * 20;
      this.effects.splash(this.place(player.x + side * (9.5 - ahead * 0.17), 0.5, ahead, at), side);
    }

    const pull = clamp(Math.abs(this.roll) * 1.3 + Math.abs(this.pitch) * 1.6 - 0.35, 0, 1);
    this.pose(game);
    if (!this.hidden && dt > 0) {
      const [x, y, z] = WING_TIP;
      this.trails.push({ left: this.onJet(-x, y, z), right: this.onJet(x, y, z), strength: pull });
      if (this.trails.length > 30) this.trails.shift();
    } else {
      this.trails.shift();
    }
  }

  /** A place on the jet, as it is posed now. */
  private onJet(x: number, y: number, z: number, into = new Vector3()) {
    return into.set(x, y, z).applyMatrix4(this.planes.player.matrixWorld);
  }

  /** Puts everything where it belongs for one picture. */
  private pose(game: Game | null) {
    const { player, planes } = this;
    const jet = planes.player;
    this.place(player.x, player.y, 0, jet.position);
    jet.rotation.set(this.pitch, -Math.atan(slant(this.along) + player.vx * 0.004), this.roll);
    jet.updateMatrixWorld();
    // It blinks for as long as nothing can hit it.
    const safe = game?.player.safeFor ?? 0;
    jet.visible = !this.hidden && !(safe > 0 && Math.sin(safe * 26) > 0.35);
    planes.burn.value = 3.4 + Math.sin(this.seconds * 47) * 0.5 + Math.sin(this.seconds * 31) * 0.4;

    this.poseCamera();
    this.poseEnemies(game);
    this.poseValley();
    this.drawEffects(game);
  }

  private poseCamera() {
    const { player, camera, chase, narrow } = this;
    const t = chase * chase * (3 - 2 * chase);
    const from = this.place(
      mix(player.x + (narrow ? -7.5 : -13), player.x * 0.8, t),
      mix(player.y + 2.4, player.y * 0.86 + CHASE.up + (narrow ? 4 : 1.6), t),
      mix(narrow ? -21 : -16, narrow ? -CHASE.back - 4 : -CHASE.back, t),
    );
    const to = this.place(
      mix(player.x + (narrow ? 1 : -4), player.x * 0.86, t),
      mix(player.y - 0.5, player.y * 0.88 + 0.5, t),
      mix(narrow ? 12 : 8, CHASE.ahead, t),
    );
    if (this.shake) {
      const strength = this.shake ** 2 * 0.7;
      from.x += Math.sin(this.seconds * 71) * strength;
      from.y += Math.sin(this.seconds * 53) * strength;
    }
    camera.position.copy(from);
    camera.lookAt(to);
    camera.rotateZ(this.roll * 0.1 * t);
    camera.updateMatrixWorld();
  }

  private poseEnemies(game: Game | null) {
    const { helper, planes } = this;
    for (const [kind, { mesh, flash }] of Object.entries(planes.enemies)) {
      const here = game?.enemies.filter((enemy) => enemy.kind === kind).slice(0, MOST_ENEMIES) ?? [];
      here.forEach((enemy, i) => {
        this.place(enemy.x, enemy.y, enemy.z, helper.position);
        const heading = Math.PI - Math.atan(slant(this.along + enemy.z));
        helper.rotation.set(0, heading, clamp(enemy.vx * 0.045, -1, 1));
        helper.scale.setScalar(1.9 * smooth(0, 0.5, enemy.age));
        helper.updateMatrix();
        mesh.setMatrixAt(i, helper.matrix);
        flash.setX(i, Math.max(0, 1 - enemy.sinceHit * 9));
      });
      mesh.count = here.length;
      mesh.visible = here.length > 0;
      mesh.instanceMatrix.needsUpdate = true;
      flash.needsUpdate = true;
    }
  }

  private poseValley() {
    const { camera, sun, ground, plants, simple, plain } = this;
    const first = Math.floor(-camera.position.z / LENGTH);
    for (let ahead = 0; ahead < LENGTHS; ahead++) {
      const place = first + ahead;
      const index = ((place % LENGTHS) + LENGTHS) % LENGTHS;
      ground.lengths[index].group.position.z = -place * LENGTH;
      ground.lengths[index].setFine(ahead < 2 && !simple);
      plants[index].setFine(ahead < 2 && !simple, ahead > (simple ? 1 : 3), plain && ahead > 3);
    }
    ground.peaks.position.set(camera.position.x, 0, camera.position.z);

    sun.shadow.intensity = simple ? 0 : 1;
    sun.shadow.autoUpdate = !simple;

    // The shadows follow the jet in whole steps of the shadow map, so that their edges keep still.
    const ahead = this.place(0, 0, 135);
    const step = (SHADOW_REACH * 2) / SHADOW_SIZE;
    const toSun = new Vector3(SUN.x, SUN.y, SUN.z);
    const right = new Vector3(0, 1, 0).cross(toSun).normalize();
    const up = toSun.clone().cross(right);
    const snapped = new Vector3()
      .addScaledVector(right, Math.round(ahead.dot(right) / step) * step)
      .addScaledVector(up, Math.round(ahead.dot(up) / step) * step)
      .addScaledVector(toSun, ahead.dot(toSun));
    sun.target.position.copy(snapped);
    sun.position.copy(snapped).addScaledVector(toSun, 450);
  }

  private drawEffects(game: Game | null) {
    const { effects } = this;
    const [a, b] = [new Vector3(), new Vector3()];
    effects.begin();

    if (!this.hidden) {
      const [x, y, z] = ENGINE;
      // Longer the faster it goes, and in a turn.
      const length = 4.4 + this.chase * 1.6 + Math.abs(this.roll) * 0.8;
      for (const side of [-1, 1]) {
        const flicker = 1 + 0.05 * Math.sin(this.seconds * 60 + side) + 0.04 * Math.sin(this.seconds * 37 - side);
        this.onJet(x * side, y, z - 0.15, a);
        effects.flame(a, this.onJet(x * side, y, z + length * flicker, b), 0.62, 0.95 * flicker);
        effects.glow(a, 0.5, NOZZLE, 0.45, 0.5);
      }
      this.drawVapour(a, b);
      if (effects.firing) {
        for (const side of [-1, 1]) {
          const reach = 1.1 + effects.firing;
          this.onJet(GUN.x * side, GUN.y, GUN.z, a);
          effects.bolt(a, this.onJet(GUN.x * side * 1.15, GUN.y + 0.1, GUN.z - reach, b), 0.3, MUZZLE, effects.firing);
          effects.glow(a, 0.55, MUZZLE, effects.firing, 1);
        }
      }
      // The water is swept white where a low jet passes over it.
      const low = game && !game.over ? smooth(15, 9.5, this.player.y) * this.chase : 0;
      if (low > 0.02) {
        for (const side of [-1, 1]) {
          this.place(this.player.x + side * 1.5, 0.3, 42, a);
          effects.wake(a, this.place(this.player.x + side * 11, 0.3, -14, b), 4.6, low * 0.85);
        }
      }
    }

    if (game && !game.over) {
      // Two sights show where the guns point.
      for (const [far, size] of [
        [95, 2.6],
        [230, 4.4],
      ]) {
        const { x, y } = this.player;
        for (const [sx, sy] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) {
          const corner = this.place(x + sx * size, y + sy * size, far);
          const width = far * 0.0019;
          this.place(x + sx * size * 0.55, y + sy * size, far, a);
          effects.streak(corner, a, width, SIGHT, this.chase, 0.85 * this.chase);
          this.place(x + sx * size, y + sy * size * 0.55, far, a);
          effects.streak(corner, a, width, SIGHT, this.chase, 0.85 * this.chase);
        }
      }
    }
    for (const { x, y, z, vx, vy, vz } of game?.tracers ?? []) {
      const back = Math.min(13, z + 2) / vz;
      // One from each side of the jet, meeting where the sights are.
      const apart = GUN.x * Math.max(0.2, 1 - z / 110);
      const size = 0.28 + z * 0.0022;
      for (const side of [-apart, apart]) {
        this.place(x + side, y, z, a);
        this.place(x + side - vx * back, y - vy * back, z - vz * back, b);
        effects.bolt(b, a, size, TRACER, 1, 0.7);
      }
    }
    for (const { x, y, z } of game?.shots ?? []) {
      this.place(x, y, z, a);
      // Never too small to notice, however far away it is.
      const size = Math.max(1.5, (z + CHASE.back) * 0.011);
      const pulse = Math.sin(this.seconds * 24);
      effects.bolt(a, this.place(x, y, z + 9, b), size * 0.6, SHOT, 0.7, 0.6);
      effects.glow(a, size * (1.12 + pulse * 0.14), SHOT, 1, 1, 0.85);
      effects.ring(a, size * (1.75 + pulse * 0.25), SHOT, 0.8, 0.8);
    }
    effects.end();
  }

  /** Vapour behind the wing tips, and over the wings in a hard turn. */
  private drawVapour(a: Vector3, b: Vector3) {
    const { effects, trails } = this;
    const most = trails.length - 1;
    // It is thickest a little behind the wing, and widens as it fades.
    const seen = (i: number) => (trails[i].strength * 0.85 * (i / most) ** 1.4) * smooth(-0.5, 3, most - i);
    for (let i = 1; i <= most; i++) {
      const [first, last] = [seen(i - 1), seen(i)];
      if (first + last < 0.02) continue;
      const wide = 0.09 + 0.26 * (1 - i / most);
      const narrow = (wide + 0.26 / most) / wide;
      effects.vapour(trails[i - 1].left, trails[i].left, wide, VAPOUR, first, last, narrow);
      effects.vapour(trails[i - 1].right, trails[i].right, wide, VAPOUR, first, last, narrow);
    }
    const strength = smooth(0.35, 1, trails[most]?.strength ?? 0) * 0.5;
    if (strength < 0.02) return;
    for (const side of [-1, 1]) {
      this.onJet(side * 1.1, 0.55, 0.2, a);
      this.onJet(side * 3.1, 0.6, 1.8, b);
      effects.vapour(a, b, 0.75, VAPOUR, 0, strength, 0.7);
      effects.vapour(b, this.onJet(side * 5.3, 0.15, 3.6, a), 0.75, VAPOUR, strength, 0, 1);
    }
  }

  draw(renderer: WebGPURenderer, game: Game | null) {
    this.pose(game);
    if (this.simple) {
      this.post?.close();
      this.post = null;
    }
    if (this.post?.renderer === renderer) {
      this.post.render();
      if (this.enemiesFor !== renderer) this.readyEnemies(renderer);
      return;
    }
    renderer.render(this.scene, this.camera);
    if (this.postFor !== renderer && !this.simple) void this.addPost(renderer);
  }
}
