import { describe, expect, it, vi } from 'vitest';
import { ELEMENTS, MOTIF_ELEMENT, type ElementId, type MotifId } from '../src/elements';
import {
  FluidSimulation,
  breatheElementalAura,
  burstElementalContour,
  createClimaxSurgeState,
  startElementalClimaxSurge,
  stepElementalClimaxSurge,
  type AuraState,
} from '../src/fluid';
import { FXLayer } from '../src/fx-layer';
import { buildKamon } from '../src/kamon-engine';
import { generateKamon } from '../src/params';

describe('ELEMENTS & MOTIF_ELEMENT', () => {
  const expectedElements: ElementId[] = ['fire', 'thunder', 'water', 'wind', 'blossom'];
  const allMotifs: MotifId[] = [
    'tomoe', 'katabami', 'kikko', 'ume', 'sakura', 'asa',
    'uroko', 'takanoha', 'kiku', 'seigaiha', 'shippo', 'tsuru',
  ];

  it('5つの属性(fire / thunder / water / wind / blossom)が有効な有限値を持つ', () => {
    for (const id of expectedElements) {
      const e = ELEMENTS[id];
      expect(e.id).toBe(id);
      expect(e.nameJa.length).toBeGreaterThan(0);
      expect(e.subtitleJa.length).toBeGreaterThan(0);
      expect(e.accentHex).toMatch(/^#[0-9a-fA-F]{6}$/);
      expect(e.flashHex).toMatch(/^#[0-9a-fA-F]{6}$/);
      expect(e.modeIndex).toBe(expectedElements.indexOf(id));
      expect(e.burstColors).toHaveLength(2);
      expect(e.particleColors).toHaveLength(4);

      for (const rgb of [e.primaryRgb, e.secondaryRgb, e.highlightRgb, e.atmosphereRgb]) {
        expect(rgb).toHaveLength(3);
        for (const c of rgb) {
          expect(Number.isFinite(c)).toBe(true);
          expect(c).toBeGreaterThanOrEqual(0);
          expect(c).toBeLessThanOrEqual(1);
        }
      }

      expect(e.dyeDissipation).toBeGreaterThan(0);
      expect(e.curl).toBeGreaterThanOrEqual(0);
      expect(e.viscosity).toBeGreaterThanOrEqual(0);
      expect(e.bloomIntensity).toBeGreaterThan(0);
      expect(e.opacityGain).toBeGreaterThan(0);
    }
  });

  it('全12モチーフがいずれかの有効な属性に対応している', () => {
    for (const motif of allMotifs) {
      const el = MOTIF_ELEMENT[motif];
      expect(expectedElements).toContain(el);
    }
  });
});

describe('FluidSimulation', () => {
  it('DOM/WebGL2非対応環境でも例外を投げず安全にフォールバック動作する', () => {
    const sim = new FluidSimulation(null);
    expect(sim.init()).toBe(false);
    expect(sim.getBackendName()).toBe('Canvas2D');

    sim.resize(1280, 720);
    sim.splat(0.5, 0.5, 100, -100, 0.9, 0.4, 0.2);
    sim.step(0.016, 1.0);
    sim.render(1.0, { highlightRgb: ELEMENTS.fire.highlightRgb });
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

  it('Canvas2D モック環境で透明クリア描画・属性色スプラット・輪郭オーラが破綻しない', () => {
    const clearRect = vi.fn();
    const mockCtx = {
      clearRect,
      globalAlpha: 1,
      globalCompositeOperation: 'source-over',
      imageSmoothingEnabled: true,
      imageSmoothingQuality: 'high',
      createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
      putImageData: () => {},
      drawImage: () => {},
      save: () => {},
      restore: () => {},
    };
    const fakeCanvas = {
      width: 640,
      height: 480,
      getContext: (type: string) => (type === '2d' ? mockCtx : null),
    } as unknown as HTMLCanvasElement;

    const sim = new FluidSimulation(fakeCanvas);
    expect(sim.init()).toBe(true);
    expect(sim.getBackendName()).toBe('Canvas2D');

    const built = buildKamon(generateKamon('宮本武蔵'), {
      ink: '#211c14',
      paper: '#fbf8ee',
      solidBg: false,
    });
    const elem = ELEMENTS.thunder;
    const fakeFrame = {
      getBoundingClientRect: () => ({ left: 200, top: 100, width: 240, height: 240 }),
    } as unknown as HTMLElement;

    const auraState: AuraState = { acc: 0, cursor: 0, sparkTimer: 0 };
    burstElementalContour(sim, built.samplePoints, fakeFrame, elem, 12);
    breatheElementalAura(sim, built.samplePoints, fakeFrame, elem, 0.05, 1.2, auraState);
    sim.step(0.016, 0.5);
    sim.render(0.5, {
      highlightRgb: elem.highlightRgb,
      bloomIntensity: elem.bloomIntensity,
      opacityGain: elem.opacityGain,
    });

    expect(clearRect).toHaveBeenCalled();
    sim.clear();
    sim.dispose();
  });

  it('全5属性の二段クライマックスサージが開始・推進・通常余韻への収束まで破綻しない', () => {
    const mockCtx = {
      clearRect: () => {},
      globalAlpha: 1,
      globalCompositeOperation: 'source-over',
      imageSmoothingEnabled: true,
      imageSmoothingQuality: 'high',
      createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
      putImageData: () => {},
      drawImage: () => {},
      save: () => {},
      restore: () => {},
    };
    const fakeCanvas = {
      width: 640,
      height: 480,
      getContext: (type: string) => (type === '2d' ? mockCtx : null),
    } as unknown as HTMLCanvasElement;

    const sim = new FluidSimulation(fakeCanvas);
    sim.init();
    const built = buildKamon(generateKamon('織田信長'), {
      ink: '#211c14',
      paper: '#fbf8ee',
      solidBg: false,
    });
    const fakeFrame = {
      getBoundingClientRect: () => ({ left: 200, top: 100, width: 240, height: 240 }),
    } as unknown as HTMLElement;

    const elementIds: ElementId[] = ['fire', 'thunder', 'water', 'wind', 'blossom'];
    for (const id of elementIds) {
      const elem = ELEMENTS[id];
      const surge = createClimaxSurgeState();
      expect(surge.active).toBe(false);

      startElementalClimaxSurge(sim, built.samplePoints, fakeFrame, elem, surge);
      expect(surge.active).toBe(true);

      let lastRender = { bloomIntensity: 0, opacityGain: 0, awaken: 0, flash: 0 };
      for (let stepIdx = 0; stepIdx < 38; stepIdx++) {
        lastRender = stepElementalClimaxSurge(sim, built.samplePoints, fakeFrame, elem, 0.04, surge);
        expect(Number.isFinite(lastRender.bloomIntensity)).toBe(true);
        expect(Number.isFinite(lastRender.opacityGain)).toBe(true);
        expect(Number.isFinite(lastRender.awaken)).toBe(true);
        expect(Number.isFinite(lastRender.flash)).toBe(true);
        expect(lastRender.bloomIntensity).toBeGreaterThan(0);
        expect(lastRender.opacityGain).toBeGreaterThan(0);
        expect(lastRender.awaken).toBeGreaterThanOrEqual(0);
        expect(lastRender.awaken).toBeLessThanOrEqual(1);
        sim.step(0.016, stepIdx * 0.04);
      }

      expect(surge.active).toBe(false);
      expect(lastRender.awaken).toBe(1);
      expect(lastRender.flash).toBe(0);
      expect(lastRender.bloomIntensity).toBeCloseTo(elem.bloomIntensity, 4);
      expect(lastRender.opacityGain).toBeCloseTo(elem.opacityGain, 4);
      sim.clear();
    }
    sim.dispose();
  });
});

describe('FXLayer', () => {
  function createMockFxCanvas() {
    const clearRect = vi.fn();
    const stroke = vi.fn();
    const fill = vi.fn();
    const ctx = {
      clearRect,
      stroke,
      fill,
      fillStyle: '',
      strokeStyle: '',
      globalAlpha: 1,
      lineWidth: 1,
      lineCap: 'butt',
      lineJoin: 'miter',
      save: () => {},
      restore: () => {},
      setTransform: () => {},
      translate: () => {},
      rotate: () => {},
      scale: () => {},
      beginPath: () => {},
      moveTo: () => {},
      lineTo: () => {},
      quadraticCurveTo: () => {},
      arc: () => {},
      rect: () => {},
      closePath: () => {},
    };
    const canvas = {
      width: 1280,
      height: 800,
      clientWidth: 1280,
      clientHeight: 800,
      getContext: (type: string) => (type === '2d' ? ctx : null),
    } as unknown as HTMLCanvasElement;
    return { canvas, clearRect, stroke, fill };
  }

  it('canvas が null でも例外を投げずに安全に動作する', () => {
    const fx = new FXLayer(null);
    fx.resize(1024, 768);
    fx.triggerElementalBurst(512, 320, 140, [], ELEMENTS.fire);
    fx.emitElementalAmbient(512, 320, 140, [], ELEMENTS.thunder, 0.016, 1.0);
    fx.step(0.016);
    fx.render(1.0);
    fx.clear();
    expect(fx.getCounts()).toEqual({ particles: 0, ripples: 0, bolts: 0, rays: 0 });
  });

  it('全5属性でバースト・環境粒子・稲妻・波紋・スピードレイを描画しクリアできる', () => {
    const { canvas, clearRect, stroke, fill } = createMockFxCanvas();
    const fx = new FXLayer(canvas);
    const built = buildKamon(generateKamon('紫式部'), {
      ink: '#211c14',
      paper: '#fbf8ee',
      solidBg: false,
    });

    const ids: ElementId[] = ['fire', 'thunder', 'water', 'wind', 'blossom'];
    for (const id of ids) {
      const elem = ELEMENTS[id];
      fx.triggerElementalBurst(640, 360, 150, built.samplePoints, elem);
      const afterBurst = fx.getCounts();
      expect(afterBurst.particles).toBeGreaterThanOrEqual(140);
      expect(afterBurst.ripples).toBe(3);
      expect(afterBurst.rays).toBe(24);
      expect(afterBurst.bolts).toBe(id === 'thunder' ? 8 : 0);

      fx.emitElementalAmbient(640, 360, 150, built.samplePoints, elem, 0.25, 2.5);
      fx.step(0.05);
      fx.render(2.5);
      fx.clear();
      expect(fx.getCounts()).toEqual({ particles: 0, ripples: 0, bolts: 0, rays: 0 });
    }

    expect(clearRect).toHaveBeenCalled();
    expect(stroke).toHaveBeenCalled();
    expect(fill).toHaveBeenCalled();
  });
});
