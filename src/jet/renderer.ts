import { ACESFilmicToneMapping, PCFShadowMap, WebGPURenderer } from 'three/webgpu';

/** More pixels than this cost more than they show. */
const MOST_PIXELS = 2_000_000;

/** Pixels to draw for each one of the page's: as sharp as the screen, up to twice. */
export const drawnRatio = (width: number, height: number, screenRatio: number) =>
  Math.min(screenRatio, 2, Math.sqrt(MOST_PIXELS / (width * height)));

export interface Renderer {
  three: WebGPURenderer;
  resize(width: number, height: number): void;
  /** Draws fewer pixels from now on, down to `least` for each of the page's. Says whether it could. */
  ease(least: number): boolean;
  /** Resolves when the graphics card has finished what it was asked to draw. */
  drawn(): Promise<unknown>;
  /** Resolves when the graphics card has been taken away. */
  lost: Promise<void>;
  close(): void;
}

/**
 * Draws with WebGPU, or with WebGL 2 where there is none. Puts a new canvas in
 * `holder`, because one that has lost its graphics card cannot be used again.
 */
export async function createRenderer(holder: HTMLElement): Promise<Renderer> {
  const canvas = document.createElement('canvas');
  const adapter = await navigator.gpu?.requestAdapter().catch(() => null);
  const three = new WebGPURenderer({ canvas, antialias: true, alpha: false, forceWebGL: !adapter });
  const lost = new Promise<void>((resolve) => {
    three.onDeviceLost = () => resolve();
  });
  await three.init();
  three.toneMapping = ACESFilmicToneMapping;
  three.toneMappingExposure = 0.8;
  three.shadowMap.enabled = true;
  three.shadowMap.type = PCFShadowMap;
  holder.replaceChildren(canvas);

  let share = 1;
  let size = [0, 0];
  const resize = (width: number, height: number) => {
    size = [width, height];
    const ratio = drawnRatio(width, height, devicePixelRatio);
    three.setPixelRatio(ratio * share);
    three.setSize(width, height, false);
  };
  return {
    three,
    resize,
    ease(least) {
      const [width, height] = size;
      const full = drawnRatio(width, height, devicePixelRatio);
      if (full * share <= least) return false;
      share = Math.max(share * 0.7, Math.min(1, least / full));
      resize(width, height);
      return true;
    },
    async drawn() {
      // Only WebGPU can say. WebGL 2 is ready soon enough.
      const { device } = three.backend as { device?: GPUDevice | null };
      await device?.queue.onSubmittedWorkDone();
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
