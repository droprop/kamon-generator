import { describe, expect, it, vi } from 'vitest';
import { ELEMENTS, MOTIF_ELEMENT, type ElementId, type MotifId } from '../src/elements';
import {
  FluidSimulation,
  breatheElementalAura,
  triggerMontsuzuriBurst,
  type AuraState,
} from '../src/fluid';
import { FXLayer } from '../src/fx-layer';
import { WaAudio } from '../src/wa-audio';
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
      expect(e.nightAccentHex).toMatch(/^#[0-9a-fA-F]{6}$/);
      expect(e.flashHex).toMatch(/^#[0-9a-fA-F]{6}$/);
      expect(e.nightBgTopHex).toMatch(/^#[0-9a-fA-F]{6}$/);
      expect(e.nightBgBotHex).toMatch(/^#[0-9a-fA-F]{6}$/);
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

    const auraState: AuraState = { acc: 0, cursor: 0 };
    triggerMontsuzuriBurst(sim, built.samplePoints, fakeFrame, elem);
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

  it('全5属性で montuzuri 準拠バースト(輪郭注入・フォールバック)と余韻オーラが破綻しない', () => {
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
      const auraState: AuraState = { acc: 0, cursor: 0 };

      sim.setSettings({
        dyeDissipation: elem.dyeDissipation,
        curl: elem.curl,
        viscosity: elem.viscosity,
        bloomIntensity: elem.bloomIntensity,
      });

      triggerMontsuzuriBurst(sim, built.samplePoints, fakeFrame, elem);
      triggerMontsuzuriBurst(sim, [], fakeFrame, elem);

      for (let stepIdx = 0; stepIdx < 16; stepIdx++) {
        breatheElementalAura(sim, built.samplePoints, fakeFrame, elem, 0.04, stepIdx * 0.04, auraState);
        sim.step(0.016, stepIdx * 0.04);
      }
      sim.render(0.64, {
        highlightRgb: elem.highlightRgb,
        bloomIntensity: elem.bloomIntensity,
        opacityGain: elem.opacityGain,
        nightMode: false,
      });
      sim.render(0.66, {
        highlightRgb: elem.highlightRgb,
        bloomIntensity: elem.bloomIntensity,
        opacityGain: elem.opacityGain,
        nightMode: true,
      });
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
    fx.addPointerSpark(512, 320, 120, -80, ELEMENTS.fire);
    fx.triggerBurst(512, 320, 140, [], ELEMENTS.fire);
    fx.step(0.016);
    fx.render(1.0);
    fx.clear();
    expect(fx.getCounts()).toEqual({ particles: 0, ripples: 0 });
  });

  it('全5属性でペン先スパークと montuzuri 準拠バースト(二重波紋＋粒子群)を描画しクリアできる', () => {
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

      fx.addPointerSpark(600, 320, 240, -120, elem);
      expect(fx.getCounts().particles).toBeGreaterThanOrEqual(1);
      fx.clear();

      fx.triggerBurst(640, 360, 150, built.samplePoints, elem);
      expect(fx.getCounts()).toEqual({ particles: 48, ripples: 2 });

      fx.step(0.05);
      fx.render(2.5);
      fx.clear();

      fx.triggerBurst(640, 360, 150, [], elem);
      expect(fx.getCounts()).toEqual({ particles: 80, ripples: 2 });

      fx.clear();
      expect(fx.getCounts()).toEqual({ particles: 0, ripples: 0 });
    }

    expect(clearRect).toHaveBeenCalled();
    expect(stroke).toHaveBeenCalled();
    expect(fill).toHaveBeenCalled();
  });

  it('昼(和紙) / 夜(漆黒) 両モードで二層合成レンダリング(source-over / lighter)が破綻しない', () => {
    const ops: string[] = [];
    const ctx = {
      clearRect: () => {},
      stroke: () => {},
      fill: () => {},
      fillStyle: '',
      strokeStyle: '',
      globalAlpha: 1,
      set globalCompositeOperation(v: string) {
        ops.push(v);
      },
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

    const fx = new FXLayer(canvas);
    fx.triggerBurst(640, 400, 140, [], ELEMENTS.wind, { isNight: false });
    fx.step(0.04);
    fx.render(1.0, { isNight: false });
    expect(ops).toContain('source-over');
    expect(ops).not.toContain('lighter');

    ops.length = 0;
    fx.triggerBurst(640, 400, 140, [], ELEMENTS.fire, { isNight: true });
    fx.step(0.04);
    fx.render(1.2, { isNight: true });
    expect(ops).toContain('source-over');
    expect(ops).toContain('lighter');
  });
});

describe('WaAudio', () => {
  it('AudioContext 非存在環境でも例外を投げず安全に無効状態へフォールバックする', async () => {
    const audio = new WaAudio();
    expect(audio.enabled).toBe(false);
    expect(audio.isReady()).toBe(false);
    expect(await audio.toggle()).toBe(false);
    expect(audio.isReady()).toBe(false);

    audio.playClickTick();
    audio.playBrushSweep(0.7, 0.4);
    audio.playCrestChime('fire', 5);
    audio.disable();
    audio.dispose();
  });
});
