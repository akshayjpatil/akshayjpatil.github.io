/** The world as it is seen: where the jet, the enemies, the valley and the camera are. */
import {
  DirectionalLight,
  HemisphereLight,
  Group,
  Mesh,
  Color,
  Object3D,
  PerspectiveCamera,
  Scene,
  Vector3,
  type Material,
  type WebGPURenderer,
} from 'three/webgpu';
import { paceOf, speedAt, type Game, type GameEvent } from '../lib/jet';
import { stages } from '../lib/stages';
import { createAir } from './air';
import { Effects } from './effects';
import { createGround, createSurfaces, LENGTH, LENGTHS, type Surfaces } from './ground';
import { LOOP, middle, slant } from './land';
import { clamp, mix, smooth } from './noise';
import { createPlanes, ENGINE, MOST_ENEMIES, WING_TIP } from './planes';
import { plainOf } from './plain';
import { createPlants, createSkins, SHADOW_LAYER, type Skins } from './plants';
import type { LOOK, Post } from './post';
import { settings, type Setting } from './settings';
import { surveyLand, type FirstSurvey, type Surveyed } from './survey';

/** Metres a second at take-off. The valley goes by slower than the enemies come. */
const FLYING_SPEED = 92;
const IDLE_SPEED = 55;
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
const EMBER = [7, 1.9, 0.3] as const;
/** How many embers rise around the jet over lava, and the space that they fill. */
const EMBERS = 34;
const EMBER_SPACE = { across: 90, up: 44, ahead: 256 };
/** Wisps that rush by inside a cloud. */
const WISPS = 16;

const LAVA = stages.findIndex(({ id }) => id === 'lava');

const breathe = () => new Promise<void>((resolve) => setTimeout(resolve));

type Air = ReturnType<typeof createAir>;

/** Everything that is there for one stage only. */
interface Scenery {
  setting: Setting;
  group: Group;
  lengths: ReturnType<ReturnType<typeof createGround>['lengthAt']>[];
  plants: ReturnType<ReturnType<typeof createPlants>>[];
  peaks: Mesh;
  map: ReturnType<typeof createGround>['map'];
  /** What has got it ready to draw: a renderer, or the glow and grading of one. */
  warmFor?: WebGPURenderer | Post;
}

/** Makes a stage from its numbers, stopping often so that no picture is late. */
async function createScenery(
  stage: number,
  { land, planting }: Surveyed,
  surfaces: Surfaces,
  skins: Skins,
  air: Air,
): Promise<Scenery> {
  const { id } = stages[stage];
  const setting = settings[id];
  const group = new Group();
  // Only the first stage is needed at once. The rest of the code comes with the later ones.
  const own = id === 'lake' ? {} : (await import('./shapes')).shapesOf(id);
  await breathe();
  let river;
  if (id === 'lava') {
    const { createRiver, createStars } = await import('./lava');
    river = createRiver(air);
    group.add(createStars(air));
    await breathe();
  }
  const { lengthAt, peaks, map } = createGround(land, surfaces, setting.peaks, river);
  group.add(peaks);
  await breathe();
  const plantsAt = createPlants(land, planting, skins, setting, own);
  const [lengths, plants]: [Scenery['lengths'], Scenery['plants']] = [[], []];
  for (let index = 0; index < LENGTHS; index++) {
    await breathe();
    lengths.push(lengthAt(index));
    await breathe();
    plants.push(plantsAt(index));
    lengths[index].group.add(...plants[index].meshes);
    group.add(lengths[index].group);
  }
  return { setting, group, lengths, plants, peaks, map };
}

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
  private along = settings.lake.start;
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
  /** How strong the glow and grading are, once they are there. */
  private grading: typeof LOOK | null = null;

  /** The stage that is seen, counted from 0. */
  shown = 0;
  /** What is ready of each stage, and what is still being made. */
  private readonly sceneries: (Scenery | undefined)[] = [];
  private readonly loading = new Map<number, Promise<void>>();
  /** The renderer in use, which can be another after the graphics card was lost. */
  private renderer: WebGPURenderer | null = null;
  private readonly sky = new HemisphereLight(new Color(), new Color(), Math.PI);
  private readonly toSun = new Vector3();
  private readonly oldCloud = new Vector3();

  private constructor(
    private readonly air: Air,
    private readonly surfaces: Surfaces,
    private readonly skins: Skins,
    lake: Scenery,
    private readonly planes: ReturnType<typeof createPlanes>,
  ) {
    this.effects = new Effects(air);
    const { scene, sun, sky } = this;
    scene.fogNode = air.fog;
    sun.intensity = Math.PI;
    sun.castShadow = true;
    sun.shadow.mapSize.set(SHADOW_SIZE, SHADOW_SIZE);
    sun.shadow.camera.layers.enable(SHADOW_LAYER);
    sun.shadow.radius = 1.5;
    sun.shadow.bias = -0.0006;
    const reach = { left: -SHADOW_REACH, right: SHADOW_REACH, top: SHADOW_REACH, bottom: -SHADOW_REACH };
    Object.assign(sun.shadow.camera, reach, { near: 10, far: 900 });
    scene.add(sun, sun.target, sky, air.dome);
    this.sceneries[0] = lake;
    this.putUp(lake);
    scene.add(planes.player, ...Object.values(planes.enemies).map(({ mesh }) => mesh), this.effects.mesh);
    planes.player.rotation.order = this.helper.rotation.order = 'YXZ';
  }

  /** Makes everything, stopping often so that the page can respond. */
  static async build(surveyed: FirstSurvey) {
    const [land, patterns] = await surveyed;
    const air = createAir(patterns);
    await breathe();
    const surfaces = createSurfaces(air);
    const skins = createSkins(air);
    await breathe();
    const lake = await createScenery(0, land, surfaces, skins, air);
    await breathe();
    return new World(air, surfaces, skins, lake, createPlanes(air));
  }

  /** Whether a stage can be shown at once. */
  has(stage: number) {
    return this.sceneries[stage] !== undefined;
  }

  /**
   * Makes a stage ready to be shown, without holding up the pictures. If the
   * graphics card has been replaced since, it is made ready for the new one.
   */
  load(stage: number): Promise<void> {
    const busy = this.loading.get(stage);
    if (busy) return busy;
    const work = this.make(stage).finally(() => this.loading.delete(stage));
    this.loading.set(stage, work);
    return work;
  }

  private async make(stage: number) {
    let scenery = this.sceneries[stage];
    if (!scenery) {
      const surveyed = await surveyLand(stages[stage].id);
      scenery = await createScenery(stage, surveyed, this.surfaces, this.skins, this.air);
      if (this.plain) this.dressPlainly(scenery.group);
    }
    await this.warm(stage, scenery);
    this.sceneries[stage] = scenery;
  }

  /** What draws the world now. Each gets its materials ready in its own way. */
  private get drawer() {
    return this.post?.renderer === this.renderer ? this.post : this.renderer;
  }

  /** Has the graphics card take in a stage that is not shown yet, a little at a time. */
  private async warm(stage: number, scenery: Scenery) {
    await this.postReady;
    const { drawer, renderer, scene, camera } = this;
    // What is on show already gets ready by being drawn.
    if (!drawer || !renderer || stage === this.shown || scenery.warmFor === drawer) return;
    // What to get ready is listed at once, and only what is seen counts. So the new stage
    // takes the place of the old one for that moment, all of it, before the next picture.
    const { group } = scenery;
    const old = this.sceneries[this.shown]!.group;
    const hidden: Object3D[] = [];
    const culled: Object3D[] = [];
    group.traverse((thing) => {
      if (!thing.visible) hidden.push(thing);
      if (thing.frustumCulled) culled.push(thing);
      thing.visible = true;
      thing.frustumCulled = false;
    });
    old.visible = false;
    scene.add(group);
    const work = drawer === renderer ? renderer.compileAsync(scene, camera) : (drawer as Post).prepare();
    group.removeFromParent();
    old.visible = true;
    for (const thing of hidden) thing.visible = false;
    for (const thing of culled) thing.frustumCulled = true;
    await work.catch(() => {});
    scenery.warmFor = drawer;
    // What draws the world may have changed in the meantime.
    if (this.drawer !== drawer) await this.warm(stage, scenery);
  }

  /** Gets the stages that wait their turn ready again, after what draws them has changed. */
  private warmAgain() {
    this.sceneries.forEach((scenery, stage) => {
      if (scenery && stage && stage !== this.shown) void this.load(stage);
    });
  }

  /** Changes to a stage at once. It has to be loaded. */
  show(stage: number) {
    const next = this.sceneries[stage];
    if (!next || stage === this.shown) return;
    const old = this.sceneries[this.shown];
    this.shown = stage;
    this.putUp(next);
    old?.group.removeFromParent();
    this.along = next.setting.start;
    this.trails = [];
    this.effects.clear();
    // The first stage is where every flight begins, so it stays.
    this.sceneries.forEach((scenery, index) => {
      if (!scenery || !index || index === stage || index === stage + 1) return;
      this.takeDown(scenery);
      this.sceneries[index] = undefined;
    });
  }

  private putUp({ setting: { look }, group, map }: Scenery) {
    const { sun, sky } = this;
    this.effects.overLava = this.shown === LAVA;
    this.grade();
    this.scene.add(group);
    this.surfaces.seen.value = map;
    this.air.wear(look);
    this.toSun.set(...look.sun);
    sun.color.setRGB(...look.sunlight);
    sky.color.setRGB(...look.skylight);
    sky.groundColor.setRGB(...look.bounce);
  }

  /** Sets the glow and grading to what suits the stage. */
  private grade() {
    const { picture } = settings[stages[this.shown].id];
    for (const [name, part] of Object.entries(this.grading ?? {})) part.value = picture[name as keyof typeof picture];
  }

  /** Gives back the memory of a stage. Its materials belong to all of them, but for those of the lava. */
  private takeDown({ group, map }: Scenery) {
    const shared = new Set<unknown>([this.surfaces.land, this.surfaces.water, this.surfaces.peaks, ...Object.values(this.skins)]);
    for (const material of [...shared]) shared.add(plainOf(material as Material));
    group.traverse((thing) => {
      if (!(thing instanceof Mesh)) return;
      thing.geometry.dispose();
      if (!shared.has(thing.material)) thing.material.dispose();
    });
    map.dispose();
  }

  /** Draws what a processor can, for good, because nothing better is left to draw with. */
  makePlain() {
    if (this.plain) return;
    this.plain = this.simple = true;
    this.sun.castShadow = false;
    this.dressPlainly(this.scene);
    for (const scenery of this.sceneries) {
      if (!scenery) continue;
      this.dressPlainly(scenery.group);
      scenery.warmFor = undefined;
    }
    this.warmAgain();
  }

  private dressPlainly(all: Object3D) {
    all.traverse((thing) => {
      if (thing instanceof Mesh) thing.material = plainOf(thing.material);
    });
  }

  get isPlain() {
    return this.plain;
  }

  /** Has the graphics card get everything ready, so that the first frames are not late. */
  async prepare(renderer: WebGPURenderer) {
    this.renderer = renderer;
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
      const { createPost, LOOK } = await import('./post');
      this.grading = LOOK;
      this.grade();
      if (this.postFor !== renderer) return;
      const post = await createPost(renderer, this.scene, this.camera);
      if (this.postFor !== renderer || this.simple) return post.close();
      this.post = post;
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
    // A phone held upright fills the screen, and needs a taller view to see to the sides.
    const most = camera.aspect < 0.8 ? 78 : 60;
    camera.fov = clamp((Math.atan(across) * 360) / Math.PI, 37, most);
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
    const wanted = game ? FLYING_SPEED * Math.sqrt(speedAt(paceOf(game))) : IDLE_SPEED;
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
      if (!('x' in event)) continue;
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
    if (flying && player.y < 13.5 && this.shown !== LAVA && (this.splashIn -= dt) <= 0) {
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
    this.poseCloud(game);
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
    const { camera, sun, simple, plain, toSun } = this;
    const { lengths, plants, peaks } = this.sceneries[this.shown]!;
    const first = Math.floor(-camera.position.z / LENGTH);
    for (let ahead = 0; ahead < LENGTHS; ahead++) {
      const place = first + ahead;
      const index = ((place % LENGTHS) + LENGTHS) % LENGTHS;
      lengths[index].group.position.z = -place * LENGTH;
      lengths[index].setFine(ahead < 2 && !simple);
      plants[index].setFine(ahead < 2 && !simple, ahead > (simple ? 1 : 3), plain && ahead > 3);
    }
    peaks.position.set(camera.position.x, 0, camera.position.z);

    sun.shadow.intensity = simple ? 0 : 1;
    sun.shadow.autoUpdate = !simple;

    // The shadows follow the jet in whole steps of the shadow map, so that their edges keep still.
    const ahead = this.place(0, 0, 135);
    const step = (SHADOW_REACH * 2) / SHADOW_SIZE;
    const right = new Vector3(0, 1, 0).cross(toSun).normalize();
    const up = toSun.clone().cross(right);
    const snapped = new Vector3()
      .addScaledVector(right, Math.round(ahead.dot(right) / step) * step)
      .addScaledVector(up, Math.round(ahead.dot(up) / step) * step)
      .addScaledVector(toSun, ahead.dot(toSun));
    sun.target.position.copy(snapped);
    sun.position.copy(snapped).addScaledVector(toSun, 450);
  }

  /** Hides everything but the jet half way through a crossing, when the land changes. */
  private poseCloud(game: Game | null) {
    const crossing = game?.crossing ?? 0;
    const { colour, thickness } = this.air.cloud;
    thickness.value = 0.9 * Math.sin(Math.PI * crossing) ** 12;
    if (!crossing) return;
    // The stage on show is the old one up to half way, and then the new one.
    const from = clamp(crossing < 0.5 ? this.shown : this.shown - 1, 0, stages.length - 1);
    const to = Math.min(from + 1, stages.length - 1);
    const [before, after] = [from, to].map((stage) => settings[stages[stage].id].look.crossing);
    colour.value.set(...before).lerp(this.oldCloud.set(...after), smooth(0.2, 0.8, crossing));
  }

  /** Embers that rise past the jet over lava, and wisps of the cloud between two stages. */
  private drawAir(crossing: number) {
    const { effects, seconds, camera } = this;
    const at = new Vector3();
    const luck = (i: number) => Math.abs(Math.sin(i * 127.1) * 43758.5) % 1;
    if (this.shown === LAVA && !(crossing > 0.3 && crossing < 0.7)) {
      for (let i = 0; i < EMBERS; i++) {
        const [a, b, c] = [luck(i + 1), luck(i + 71), luck(i + 151)];
        const { across, up, ahead } = EMBER_SPACE;
        const height = ((a * up + seconds * (3 + b * 5)) % up) / up;
        const z = -((((this.along + c * ahead) % ahead) + ahead) % ahead) + ahead;
        this.place((b * 2 - 1) * across + Math.sin(seconds * 1.7 + i) * 2, 1 + height * up, z - 15, at);
        effects.glow(at, 0.2 + a * 0.22, EMBER, (1 - height) * (0.6 + 0.4 * Math.sin(seconds * 9 + i * 2)));
      }
    }
    const inside = smooth(0.12, 0.4, crossing) * smooth(0.88, 0.6, crossing);
    if (!inside) return;
    const { x, y, z } = this.air.cloud.colour.value;
    for (let i = 0; i < WISPS; i++) {
      const [a, b, c] = [luck(i + 5), luck(i + 45), luck(i + 95)];
      const near = (c + seconds * (0.7 + b * 0.5)) % 1;
      const angle = a * Math.PI * 2;
      const far = 12 + b * 26;
      at.set(Math.cos(angle) * far, Math.sin(angle) * far * 0.6, -190 * (1 - near) - 6);
      at.applyMatrix4(camera.matrixWorld);
      const strength = 0.16 * inside * smooth(0, 0.3, near) * smooth(1, 0.8, near);
      effects.glow(at, 9 + c * 12, [x, y, z], strength);
    }
  }

  private drawEffects(game: Game | null) {
    const { effects } = this;
    const [a, b] = [new Vector3(), new Vector3()];
    effects.begin();
    this.drawAir(game?.crossing ?? 0);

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
      const low = game && !game.over && this.shown !== LAVA ? smooth(15, 9.5, this.player.y) * this.chase : 0;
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
    const replaced = this.renderer !== renderer;
    this.renderer = renderer;
    if (replaced) this.warmAgain();
    this.pose(game);
    if (this.simple) {
      if (this.post) {
        this.post.close();
        this.post = null;
        this.warmAgain();
      }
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
