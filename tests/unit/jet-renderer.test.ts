import { expect, test } from 'vitest';
import { drawnRatio, isSoftware } from '../../src/jet/renderer';

test('the picture is as sharp as the screen, up to twice and a full screen of 2560 by 1440', () => {
  expect(drawnRatio(390, 279, 1)).toBe(1);
  expect(drawnRatio(390, 279, 3)).toBe(2);
  for (const [width, height] of [
    [2560, 416],
    [6000, 416],
  ]) {
    const ratio = drawnRatio(width, height, 2);
    expect(width * height * ratio ** 2).toBeCloseTo(3_700_000, 0);
  }
});

test('drivers that draw with the processor are told from graphics cards', () => {
  for (const name of [
    'swiftshader ',
    'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)',
    'llvmpipe (LLVM 15.0.7, 256 bits)',
    'ANGLE (Microsoft, Microsoft Basic Render Driver Direct3D11 vs_5_0 ps_5_0, D3D11)',
  ]) {
    expect(isSoftware(name), name).toBe(true);
  }
  for (const name of ['Apple GPU', 'metal-3 ', 'ANGLE (Apple, ANGLE Metal Renderer: Apple M2)', 'Adreno (TM) 740']) {
    expect(isSoftware(name), name).toBe(false);
  }
});
