/**
 * Many copies of one sculpture that each hold their own pose, all drawn at
 * once. Every bone of every copy is three rows of numbers in one small
 * picture, which the graphics card looks up for each corner.
 */
import {
  BufferAttribute,
  DataTexture,
  FloatType,
  Group,
  InstancedBufferGeometry,
  Mesh,
  NearestFilter,
  RGBAFormat,
  Vector3,
  type Matrix3,
  type Node,
  type Quaternion,
} from 'three/webgpu';
import {
  attribute,
  dot,
  Fn,
  instanceIndex,
  int,
  ivec2,
  mix,
  normalize,
  positionGeometry,
  normalGeometry,
  textureLoad,
  varying,
  vec3,
  vec4,
} from 'three/tsl';
import type { Point, Shapes } from './cast-sculpt';
import type { Paint, Painter } from './paint';

/** Where the material gets what it paints with. */
export interface Dress {
  /** The corner's own colour, linear. */
  tint: Node<'vec3'>;
  /** The number that its piece was given. */
  extra: Node<'float'>;
  /** Where on the sculpture it is, before any pose. */
  rest: Node<'vec3'>;
  /** Four numbers for each copy, from `mood`. */
  mood: Node<'vec4'>;
}

const turned = new Vector3();
const PLACE = 3;

export class Puppets {
  readonly group = new Group();
  private readonly numbers: Float32Array;
  private readonly picture: DataTexture;
  private readonly wide: number;
  private readonly shapes: InstancedBufferGeometry[] = [];

  /** `rest` is where each bone's joint is before any pose. */
  constructor(
    { soft, hard }: Shapes,
    private readonly rest: readonly Point[],
    private readonly most: number,
    paint: Painter,
    dress: (dress: Dress) => Omit<Paint, 'position' | 'normal'>,
  ) {
    this.wide = rest.length * PLACE + 1;
    this.numbers = new Float32Array(this.wide * most * 4);
    this.picture = new DataTexture(this.numbers, this.wide, most, RGBAFormat, FloatType);
    this.picture.magFilter = this.picture.minFilter = NearestFilter;
    this.picture.needsUpdate = true;

    const skin = attribute<'vec4'>('skin', 'vec4');
    const tint = attribute<'vec4'>('tint', 'vec4');
    const row = (column: Node<'int'>) => textureLoad(this.picture, ivec2(column, int(instanceIndex)));
    /** One row of the two bones' matrices, mixed by how much each holds this corner. */
    const held = (line: number) =>
      mix(row(int(skin.x).mul(PLACE).add(line)), row(int(skin.y).mul(PLACE).add(line)), skin.z);
    const position = Fn(() => {
      const from = vec4(positionGeometry, 1).toVar();
      return vec3(dot(held(0), from), dot(held(1), from), dot(held(2), from));
    })();
    const normal = Fn(() => {
      const from = normalGeometry.toVar();
      return normalize(vec3(dot(held(0).xyz, from), dot(held(1).xyz, from), dot(held(2).xyz, from)));
    })();

    for (const sculpture of [soft, hard]) {
      const { index, ...parts } = sculpture;
      if (!index.length) continue;
      const shape = new InstancedBufferGeometry();
      shape.setAttribute('position', new BufferAttribute(parts.position, 3));
      shape.setAttribute('normal', new BufferAttribute(parts.normal, 3));
      shape.setAttribute('tint', new BufferAttribute(parts.tint, 4));
      shape.setAttribute('skin', new BufferAttribute(parts.skin, 4));
      shape.setIndex(new BufferAttribute(index, 1));
      shape.instanceCount = 0;
      const material = paint({
        hollow: varying(tint.w),
        ...dress({
          tint: varying(tint.xyz),
          extra: varying(skin.w),
          rest: varying(positionGeometry),
          mood: varying(row(int(this.wide - 1))),
        }),
        ...(sculpture === hard && { gloss: 0.5 }),
        position,
        normal: varying(normal),
      });
      const mesh = new Mesh(shape, material);
      mesh.frustumCulled = false;
      mesh.castShadow = mesh.receiveShadow = true;
      this.shapes.push(shape);
      this.group.add(mesh);
    }
  }

  /** Puts a bone of a copy somewhere: where its joint is, how it is turned, and its size. */
  bone(copy: number, bone: number, at: Vector3, turn: Matrix3 | Quaternion, wide = 1, tall = wide) {
    const start = (copy * this.wide + bone * PLACE) * 4;
    const [rx, ry, rz] = this.rest[bone];
    const { numbers } = this;
    for (let axis = 0; axis < 3; axis++) {
      const size = axis === 1 ? tall : wide;
      turned.set(axis === 0 ? size : 0, axis === 1 ? size : 0, axis === 2 ? size : 0);
      if ('isQuaternion' in turn) turned.applyQuaternion(turn as Quaternion);
      else turned.applyMatrix3(turn as Matrix3);
      numbers[start + axis] = turned.x;
      numbers[start + 4 + axis] = turned.y;
      numbers[start + 8 + axis] = turned.z;
    }
    for (let line = 0; line < 3; line++) {
      const k = start + line * 4;
      numbers[k + 3] = at.getComponent(line) - numbers[k] * rx - numbers[k + 1] * ry - numbers[k + 2] * rz;
    }
  }

  mood(copy: number, x: number, y = 0, z = 0, w = 0) {
    this.numbers.set([x, y, z, w], ((copy + 1) * this.wide - 1) * 4);
  }

  show(copies: number) {
    for (const shape of this.shapes) shape.instanceCount = Math.min(copies, this.most);
    this.group.visible = copies > 0;
    this.picture.needsUpdate = copies > 0;
  }
}
