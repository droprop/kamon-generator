import { beforeAll, describe, expect, it } from 'vitest';

let M: MontsuzuriNamespace;

beforeAll(async () => {
  const g = globalThis as unknown as { window?: unknown };
  if (!g.window) {
    g.window = globalThis;
  }
  await import('../src/montsuzuri/config.js');
  await import('../src/montsuzuri/fluid-ink.js');
  await import('../src/montsuzuri/kamon-engine.js');
  await import('../src/montsuzuri/fx-layer.js');
  await import('../src/montsuzuri/wa-audio.js');
  M = (g.window as Window).Montsuzuri!;
});

describe('Montsuzuri Config & Utilities', () => {
  it('defines 4 themes, 12 motifs, 8 frames, 6 cores, 4 plume modes, and 6 presets', () => {
    expect(Object.keys(M.THEMES ?? {})).toEqual(['gold', 'crimson', 'sumi', 'indigo']);
    expect(M.MOTIFS).toHaveLength(12);
    expect(M.FRAMES).toHaveLength(8);
    expect(M.CORES).toHaveLength(6);
    expect(M.PLUME_MODES).toHaveLength(4);
    expect(M.PRESETS).toHaveLength(6);
  });

  it('produces deterministic hashes and PRNG streams', () => {
    const util = M.UTIL!;
    const h1 = util.hashString('風林火山');
    const h2 = util.hashString('風林火山');
    const h3 = util.hashString('織田信長');
    expect(h1).toBe(h2);
    expect(h1).not.toBe(h3);

    const rngA = util.mulberry32(h1);
    const rngB = util.mulberry32(h1);
    for (let i = 0; i < 10; i++) {
      const a = rngA();
      const b = rngB();
      expect(a).toBe(b);
      expect(a).toBeGreaterThanOrEqual(0);
      expect(a).toBeLessThan(1);
    }

    const rgb = util.hexToRgb01('#ff8000');
    expect(rgb[0]).toBeCloseTo(1, 3);
    expect(rgb[1]).toBeCloseTo(128 / 255, 3);
    expect(rgb[2]).toBeCloseTo(0, 3);
  });
});

describe('Montsuzuri KamonEngine', () => {
  it('deterministically generates crest parameters from seed text', () => {
    const engine = M.KamonEngine!;
    const p1 = engine.fromSeedText('織田信長');
    const p2 = engine.fromSeedText('織田信長');
    expect(p1).toEqual(p2);

    const fallback = engine.fromSeedText('   ');
    expect(fallback.seedText).toBe('紋綴');

    const pinned = engine.fromSeedText('蒼海', 'indigo');
    expect(pinned.theme).toBe('indigo');
  });

  it('renders valid SVG markup without NaN or Infinity across all motifs and frames', () => {
    const engine = M.KamonEngine!;
    const motifs = M.MOTIFS!;
    const frames = M.FRAMES!;

    for (const motif of motifs) {
      for (const frame of frames) {
        const res = engine.generate({
          motif: motif.id,
          frame: frame.id,
          core: 'hoshi',
          symmetry: motif.defaultSymmetry,
          style: 'solid',
          addSwords: motif.id === 'katabami',
          doubleLayer: motif.id === 'kiku',
          theme: 'gold',
        });

        expect(res.crestName.length).toBeGreaterThan(0);
        expect(res.readingNote.length).toBeGreaterThan(0);
        expect(res.originStory.length).toBeGreaterThan(0);
        expect(res.pureSvgString).toContain('<svg ');
        expect(res.pureSvgString).toContain('</svg>');
        expect(res.pureSvgString).not.toMatch(/NaN|Infinity|undefined/);
        expect(res.samplePoints.length).toBeGreaterThan(10);
      }
    }
  });

  it('renders every preset preset cleanly in both solid and outline styles', () => {
    const engine = M.KamonEngine!;
    for (const preset of M.PRESETS!) {
      for (const style of ['solid', 'outline'] as const) {
        const res = engine.generate({ ...preset.params, style });
        expect(res.pureSvgString).toContain('<svg ');
        expect(res.pureSvgString).not.toMatch(/NaN|Infinity|undefined/);
      }
    }
  });

  it('renders non-empty seigaiha wave arcs across solid and outline modes', () => {
    const engine = M.KamonEngine!;
    for (const style of ['solid', 'outline'] as const) {
      const res = engine.generate({
        motif: 'seigaiha',
        frame: 'maru',
        symmetry: 6,
        style,
        theme: 'indigo',
      });
      const wavePaths = res.pureSvgString.match(/<path d="M [^"]+ A [^"]+"/g) || [];
      expect(wavePaths.length).toBeGreaterThanOrEqual(12);
    }
  });
});

describe('Montsuzuri FluidInk, FXLayer & WaAudio', () => {
  it('safely handles null canvas in FluidInk and clamps settings', () => {
    const fluid = new M.FluidInk!(null);
    expect(fluid.init()).toBe(false);
    expect(fluid.getBackendName()).toBe('Canvas2D');

    fluid.setSettings({ dissipation: 99, curl: -10, bloomIntensity: 2.5 });
    expect(fluid.settings.dissipation).toBe(5);
    expect(fluid.settings.curl).toBe(0);
    expect(fluid.settings.bloomIntensity).toBe(2.5);
    expect(() => fluid.clear()).not.toThrow();
  });

  it('spawns and decays FXLayer burst particles and ripples cleanly', () => {
    const fx = new M.FXLayer!(null);
    expect((fx as { maxParticles?: number }).maxParticles).toBeGreaterThanOrEqual(400);
    fx.resize(1280, 720);
    const crest = M.KamonEngine!.generate(M.PRESETS![0].params);

    fx.triggerBurst(640, 360, 160, crest.samplePoints, 'crimson');
    expect(fx.particles.length).toBeGreaterThan(20);
    expect(fx.ripples.length).toBeGreaterThanOrEqual(2);

    for (let i = 0; i < 10; i++) {
      fx.step(0.016);
    }
    for (const p of fx.particles) {
      expect(Number.isFinite(p.x)).toBe(true);
      expect(Number.isFinite(p.y)).toBe(true);
    }

    for (let i = 0; i < 300; i++) {
      fx.step(0.05);
    }
    expect(fx.particles.length).toBe(0);
    expect(fx.ripples.length).toBe(0);
  });

  it('constructs WaAudio disabled by default and safely no-ops when disabled', () => {
    const audio = new M.WaAudio!();
    expect(audio.enabled).toBe(false);
    expect(() => audio.playClickTick()).not.toThrow();
    expect(() => audio.playCrestChime('gold', 3)).not.toThrow();
    expect(() => audio.playBrushSweep(0.6, 0.5)).not.toThrow();
  });
});
