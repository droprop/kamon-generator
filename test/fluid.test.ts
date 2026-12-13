import { describe, expect, it } from 'vitest';
import { FLUID_THEMES, FluidSimulation, type FluidThemeId } from '../src/fluid';
import { generateKamon } from '../src/params';
import { buildPlan } from '../src/paths';

describe('FLUID_THEMES', () => {
  const expectedIds: FluidThemeId[] = ['gold', 'crimson', 'indigo'];

  it('3つのテーマ(gold / crimson / indigo)が有効な有限値を持つ', () => {
    for (const id of expectedIds) {
      const t = FLUID_THEMES[id];
      expect(t.id).toBe(id);
      expect(t.nameJa.length).toBeGreaterThan(0);
      expect(t.plumeLabel.length).toBeGreaterThan(0);

      for (const rgb of [t.bgTopRgb, t.bgBotRgb, t.inkRgb, t.inkThinRgb, t.glowRgb01, t.plumeRgb01, t.plumeRgb01Alt]) {
        expect(rgb).toHaveLength(3);
        for (const c of rgb) {
          expect(Number.isFinite(c)).toBe(true);
          expect(c).toBeGreaterThanOrEqual(0);
          expect(c).toBeLessThanOrEqual(1);
        }
      }

      expect(t.defaultDissipation).toBeGreaterThan(0);
      expect(t.defaultCurl).toBeGreaterThanOrEqual(0);
      expect(t.defaultBloom).toBeGreaterThanOrEqual(0);
    }
  });
});

describe('FluidSimulation', () => {
  it('DOM/WebGL2非対応環境でも例外を投げず安全にフォールバック動作する', () => {
    const sim = new FluidSimulation(null);
    expect(sim.init()).toBe(false);
    expect(sim.getBackendName()).toBe('Canvas2D');

    sim.resize(1280, 720);
    sim.splat(0.5, 0.5, 100, -100, 1, 0.8, 0.2);
    sim.step(0.016, 1.0);
    sim.render(1.0, { themeId: 'gold' });
    sim.clear();
    sim.dispose();
  });

  it('setSettings が範囲外の値や NaN を安全にクランプする', () => {
    const sim = new FluidSimulation(null);
    sim.setSettings({
      dyeDissipation: 99,
      curl: -10,
      bloomIntensity: 50,
      viscosity: -2,
    });
    const clamped = sim.getSettings();
    expect(clamped.dyeDissipation).toBe(5);
    expect(clamped.curl).toBe(0);
    expect(clamped.bloomIntensity).toBe(3);
    expect(clamped.viscosity).toBe(0);

    sim.setSettings({
      dyeDissipation: Number.NaN,
      curl: 32,
    });
    const afterNaN = sim.getSettings();
    expect(afterNaN.dyeDissipation).toBe(5);
    expect(afterNaN.curl).toBe(32);
  });

  it('Canvas2D モック環境でも Splat → Step → Render が破綻しない', () => {
    const mockImageData = { data: new Uint8ClampedArray(64 * 64 * 4) };
    const mockCtx = {
      fillStyle: '',
      globalAlpha: 1,
      globalCompositeOperation: 'source-over',
      imageSmoothingEnabled: true,
      imageSmoothingQuality: 'high',
      createLinearGradient: () => ({ addColorStop() {} }),
      createRadialGradient: () => ({ addColorStop() {} }),
      createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
      putImageData: () => {},
      fillRect: () => {},
      drawImage: () => {},
      save: () => {},
      restore: () => {},
      beginPath: () => {},
      moveTo: () => {},
      lineTo: () => {},
      closePath: () => {},
      fill: () => {},
    };
    const fakeCanvas = {
      width: 640,
      height: 480,
      getContext: (type: string) => (type === '2d' ? mockCtx : null),
    } as unknown as HTMLCanvasElement;

    expect(mockImageData.data.length).toBe(64 * 64 * 4);
    const sim = new FluidSimulation(fakeCanvas);
    expect(sim.init()).toBe(true);
    expect(sim.getBackendName()).toBe('Canvas2D');

    sim.splat(0.5, 0.5, 220, -340, 0.95, 0.76, 0.3, 0.03, 1.0);
    sim.step(0.016, 0.5);
    sim.render(0.5, { themeId: 'crimson', bloomIntensity: 0.9 });
    sim.clear();
    sim.dispose();
  });

  it('純粋プラン生成は従来と互換性を維持する', () => {
    const plan = buildPlan(generateKamon('宮本武蔵'));
    expect(plan.size).toBe(200);
    expect(plan.motifElements.length).toBeGreaterThan(0);
  });
});
