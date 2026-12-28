import { FLOATS_PER_VERTEX, meshes } from './mesh';
import { jetShader, skyShader, spriteShader } from './shaders';

// TypeScript's DOM types leave out these two globals.
declare const GPUBufferUsage: Record<'COPY_DST' | 'UNIFORM' | 'VERTEX', number>;
declare const GPUTextureUsage: Record<'RENDER_ATTACHMENT', number>;

export type Rgb = [number, number, number];

export interface View {
  width: number;
  time: number;
  scroll: number;
  shake: [number, number];
  dark: boolean;
  paper: Rgb;
  ink: Rgb;
  teal: Rgb;
  flame: Rgb;
}

const JET_FLOATS = 20;
const SPRITE_FLOATS = 12;
const MAX_JETS = 48;
const MAX_SPRITES = 1400;
const FRAME_FLOATS = 24;
const SAMPLES = 4;
const MAX_PIXELS = 2_000_000;

/** How finely to draw. Large or dense screens are held back to save power. */
export const drawnRatio = (cssWidth: number, cssHeight: number, pixelRatio: number) =>
  Math.min(pixelRatio, 2, Math.sqrt(MAX_PIXELS / (cssWidth * cssHeight)));

/** Instances to draw, collected in one array that is reused for every frame. */
class Batch {
  readonly data: Float32Array<ArrayBuffer>;
  count = 0;

  constructor(
    readonly floats: number,
    readonly limit: number,
  ) {
    this.data = new Float32Array(floats * limit);
  }

  add(...values: number[]) {
    if (this.count < this.limit) this.data.set(values, this.count++ * this.floats);
  }
}

/** What one frame shows. `back` is drawn behind the jets and `front` over them. */
export interface Layers {
  players: Batch;
  enemies: Batch;
  back: Batch;
  front: Batch;
}

export interface Renderer {
  layers: Layers;
  /** Resolves when the GPU goes away, unless `destroy` was called. */
  lost: Promise<void>;
  resize(cssWidth: number, cssHeight: number, pixelRatio: number): void;
  draw(view: View): void;
  destroy(): void;
}

const attributes = (formats: GPUVertexFormat[], sizes: number[], first: number) => {
  let offset = 0;
  return formats.map((format, i): GPUVertexAttribute => {
    const attribute = { format, offset, shaderLocation: first + i };
    offset += sizes[i] * 4;
    return attribute;
  });
};

const blend: GPUBlendState = {
  color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' },
  alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' },
};

/** Rejects when this browser or machine cannot draw the game. */
export async function createRenderer(canvas: HTMLCanvasElement): Promise<Renderer> {
  const adapter = await navigator.gpu?.requestAdapter();
  if (!adapter) throw new Error('No WebGPU adapter');
  const device = await adapter.requestDevice();
  try {
    return await build(canvas, device, adapter.info?.isFallbackAdapter ?? false);
  } catch (error) {
    device.destroy();
    throw error;
  }
}

async function build(canvas: HTMLCanvasElement, device: GPUDevice, slow: boolean): Promise<Renderer> {
  const context = canvas.getContext('webgpu') as GPUCanvasContext | null;
  if (!context) throw new Error('No WebGPU canvas');
  const format = navigator.gpu.getPreferredCanvasFormat();
  context.configure({ device, format, alphaMode: 'opaque' });

  const bindings = device.createBindGroupLayout({
    // 1 is the vertex stage and 2 the fragment stage.
    entries: [{ binding: 0, visibility: 1 | 2, buffer: { type: 'uniform' } }],
  });
  const layout = device.createPipelineLayout({ bindGroupLayouts: [bindings] });

  const pipeline = (
    code: string,
    buffers: GPUVertexBufferLayout[],
    depth: boolean,
    topology: GPUPrimitiveTopology,
  ) => {
    const module = device.createShaderModule({ code });
    return device.createRenderPipelineAsync({
      layout,
      vertex: { module, entryPoint: 'vertex', buffers },
      fragment: { module, entryPoint: 'fragment', targets: [{ format, blend }] },
      primitive: { topology },
      depthStencil: {
        format: 'depth24plus',
        depthWriteEnabled: depth,
        depthCompare: depth ? 'less' : 'always',
      },
      multisample: { count: SAMPLES },
    });
  };

  const [sky, jets, sprites] = await Promise.all([
    pipeline(skyShader, [], false, 'triangle-list'),
    pipeline(
      jetShader,
      [
        {
          arrayStride: FLOATS_PER_VERTEX * 4,
          attributes: attributes(['float32x3', 'float32x3', 'float32'], [3, 3, 1], 0),
        },
        {
          arrayStride: JET_FLOATS * 4,
          stepMode: 'instance',
          attributes: attributes(Array(5).fill('float32x4'), Array(5).fill(4), 3),
        },
      ],
      true,
      'triangle-list',
    ),
    pipeline(
      spriteShader,
      [
        {
          arrayStride: SPRITE_FLOATS * 4,
          stepMode: 'instance',
          attributes: attributes(Array(3).fill('float32x4'), Array(3).fill(4), 0),
        },
      ],
      false,
      'triangle-strip',
    ),
  ]);

  const buffer = (size: number, usage: number) =>
    device.createBuffer({ size, usage: usage | GPUBufferUsage.COPY_DST });

  const frameData = new Float32Array(FRAME_FLOATS);
  const frameBuffer = buffer(frameData.byteLength, GPUBufferUsage.UNIFORM);
  const bindGroup = device.createBindGroup({
    layout: bindings,
    entries: [{ binding: 0, resource: { buffer: frameBuffer } }],
  });

  const models = meshes.map((mesh) => {
    const vertices = buffer(mesh.byteLength, GPUBufferUsage.VERTEX);
    device.queue.writeBuffer(vertices, 0, mesh);
    return { vertices, count: mesh.length / FLOATS_PER_VERTEX };
  });

  const layers: Layers = {
    players: new Batch(JET_FLOATS, 1),
    enemies: new Batch(JET_FLOATS, MAX_JETS),
    back: new Batch(SPRITE_FLOATS, MAX_SPRITES),
    front: new Batch(SPRITE_FLOATS, MAX_SPRITES),
  };
  const buffers = new Map(
    Object.values(layers).map((batch: Batch) => [
      batch,
      buffer(batch.data.byteLength, GPUBufferUsage.VERTEX),
    ]),
  );

  let targets: { color: GPUTexture; depth: GPUTexture } | undefined;

  const freeTargets = () => {
    targets?.color.destroy();
    targets?.depth.destroy();
    targets = undefined;
  };

  function makeTargets() {
    const texture = (textureFormat: GPUTextureFormat) =>
      device.createTexture({
        size: [canvas.width, canvas.height],
        sampleCount: SAMPLES,
        format: textureFormat,
        usage: GPUTextureUsage.RENDER_ATTACHMENT,
      });
    return { color: texture(format), depth: texture('depth24plus') };
  }

  return {
    layers,
    lost: new Promise((resolve) => {
      void device.lost.then(({ reason }) => {
        if (reason !== 'destroyed') resolve();
      });
    }),

    resize(cssWidth, cssHeight, pixelRatio) {
      // Software rendering cannot keep up with a dense screen.
      const ratio = drawnRatio(cssWidth, cssHeight, slow ? 1 : pixelRatio);
      const limit = device.limits.maxTextureDimension2D;
      const width = Math.max(1, Math.min(limit, Math.round(cssWidth * ratio)));
      const height = Math.max(1, Math.min(limit, Math.round(cssHeight * ratio)));
      if (canvas.width === width && canvas.height === height) return;
      canvas.width = width;
      canvas.height = height;
      freeTargets();
    },

    draw(view) {
      targets ??= makeTargets();
      frameData.set([view.width, 100, 100 / canvas.height, view.time]);
      frameData.set([...view.shake, view.scroll, view.dark ? 1 : 0], 4);
      frameData.set([...view.paper, 1, ...view.ink, 1, ...view.teal, 1, ...view.flame, 1], 8);
      device.queue.writeBuffer(frameBuffer, 0, frameData);
      for (const [batch, target] of buffers) {
        if (batch.count) {
          device.queue.writeBuffer(target, 0, batch.data, 0, batch.count * batch.floats);
        }
      }

      const encoder = device.createCommandEncoder();
      const pass = encoder.beginRenderPass({
        colorAttachments: [
          {
            view: targets.color.createView(),
            resolveTarget: context.getCurrentTexture().createView(),
            clearValue: [0, 0, 0, 1],
            loadOp: 'clear',
            storeOp: 'discard',
          },
        ],
        depthStencilAttachment: {
          view: targets.depth.createView(),
          depthClearValue: 1,
          depthLoadOp: 'clear',
          depthStoreOp: 'discard',
        },
      });
      pass.setBindGroup(0, bindGroup);
      pass.setPipeline(sky);
      pass.draw(3);

      const drawSprites = (batch: Batch) => {
        if (!batch.count) return;
        pass.setPipeline(sprites);
        pass.setVertexBuffer(0, buffers.get(batch)!);
        pass.draw(4, batch.count);
      };
      drawSprites(layers.back);
      pass.setPipeline(jets);
      [layers.players, layers.enemies].forEach((batch, i) => {
        if (!batch.count) return;
        pass.setVertexBuffer(0, models[i].vertices);
        pass.setVertexBuffer(1, buffers.get(batch)!);
        pass.draw(models[i].count, batch.count);
      });
      drawSprites(layers.front);
      pass.end();
      device.queue.submit([encoder.finish()]);
    },

    destroy() {
      freeTargets();
      device.destroy();
    },
  };
}
