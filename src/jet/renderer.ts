import { ACESFilmicToneMapping, PCFShadowMap, WebGPURenderer } from 'three/webgpu';

/** More pixels than this cost more than they show. */
const MOST_PIXELS = 3_700_000;

/** Pixels to draw for each one of the page's: as sharp as the screen, up to twice. */
export const drawnRatio = (width: number, height: number, screenRatio: number) =>
  Math.min(screenRatio, 2, Math.sqrt(MOST_PIXELS / (width * height)));

export interface Renderer {
  three: WebGPURenderer;
  resize(width: number, height: number): void;
  /** Draws fewer pixels from now on, down to `least` for each of the page's. Says whether it could. */
  ease(least: number): boolean;
  /** Whether a processor does the drawing, because there is no graphics card. */
  software: boolean;
  /** Resolves when the graphics card has finished what it was asked to draw. */
  drawn(): Promise<unknown>;
  /** Resolves when the graphics card has been taken away. */
  lost: Promise<void>;
  close(): void;
}

/** A processor draws this many pixels for each one of the page's. */
const SOFTWARE_RATIO = 0.5;

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

const contextOf = (three: WebGPURenderer) =>
  (three.backend as { gl?: WebGL2RenderingContext }).gl ?? null;
const deviceOf = (three: WebGPURenderer) =>
  (three.backend as { device?: GPUDevice | null }).device ?? null;

/** Whether the names that a driver gives itself belong to one that draws with the processor. */
export const isSoftware = (name: string) =>
  /swiftshader|llvmpipe|softpipe|software|basic render/i.test(name);

function drawsInSoftware(gl: WebGL2RenderingContext | null) {
  const names = gl?.getExtension('WEBGL_debug_renderer_info');
  return !!names && isSoftware(String(gl!.getParameter(names.UNMASKED_RENDERER_WEBGL)));
}

async function open(adapter: GPUAdapter | null) {
  let software: boolean;
  if (adapter) {
    const { info } = adapter;
    software = info.isFallbackAdapter || isSoftware(`${info.architecture} ${info.description}`);
  } else {
    const probe = document.createElement('canvas').getContext('webgl2');
    software = drawsInSoftware(probe);
    probe?.getExtension('WEBGL_lose_context')?.loseContext();
  }
  const canvas = document.createElement('canvas');
  const three = new WebGPURenderer({
    canvas,
    antialias: !software,
    alpha: false,
    forceWebGL: !adapter,
  });
  const lost = new Promise<void>((resolve) => {
    three.onDeviceLost = () => resolve();
  });
  await three.init();
  return { canvas, three, lost, software: software || drawsInSoftware(contextOf(three)) };
}

/**
 * Draws with WebGPU, or with WebGL 2 where there is none or it does not start.
 * Puts a new canvas in `holder`, because one that has lost its graphics card
 * cannot be used again.
 */
export async function createRenderer(holder: HTMLElement): Promise<Renderer> {
  const adapter = (await navigator.gpu?.requestAdapter().catch(() => null)) ?? null;
  const opened = adapter ? open(adapter).catch(() => open(null)) : open(null);
  const { canvas, three, lost, software } = await opened;
  three.toneMapping = ACESFilmicToneMapping;
  three.toneMappingExposure = 0.8;
  three.shadowMap.enabled = !software;
  three.shadowMap.type = PCFShadowMap;
  holder.replaceChildren(canvas);

  let share = 1;
  let size = [0, 0];
  const fullRatio = () => {
    const ratio = drawnRatio(size[0], size[1], devicePixelRatio);
    return software ? Math.min(ratio, SOFTWARE_RATIO) : ratio;
  };
  const resize = (width: number, height: number) => {
    size = [width, height];
    three.setPixelRatio(fullRatio() * share);
    three.setSize(width, height, false);
  };
  return {
    three,
    software,
    resize,
    ease(least) {
      const full = fullRatio();
      if (full * share <= least) return false;
      share = Math.max(share * 0.7, Math.min(1, least / full));
      resize(size[0], size[1]);
      return true;
    },
    async drawn() {
      const device = deviceOf(three);
      if (device) return device.queue.onSubmittedWorkDone();
      const gl = contextOf(three);
      const fence = gl?.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      if (!gl || !fence) return;
      gl.flush();
      // A lost context answers that the wait has failed.
      while (gl.clientWaitSync(fence, 0, 0) === gl.TIMEOUT_EXPIRED) await pause(4);
      gl.deleteSync(fence);
    },
    lost,
    close() {
      try {
        three.dispose();
      } catch {
        // Nothing is left to give back once the card is gone.
      }
    },
  };
}
