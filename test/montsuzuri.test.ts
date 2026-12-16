import { beforeAll, describe, expect, it } from 'vitest';

let M: MontsuzuriNamespace;

beforeAll(async () => {
  const g = globalThis as unknown as { window?: unknown };
  if (!g.window) {
    g.window = globalThis;
  }
  await import('../src/montsuzuri/config.js');
  await import('../src/montsuzuri/koyomi.js');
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
        if (motif.id === 'seigaiha') {
          expect(res.pureSvgString).not.toMatch(/clip-path="[^"]+"><\/g>/);
          if (frame.id === 'maru') {
            const pathCount = (res.pureSvgString.match(/<path\b/g) || []).length;
            expect(pathCount).toBeGreaterThanOrEqual(12);
            expect(pathCount).toBeLessThanOrEqual(65);
          }
        }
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
    expect(() => audio.playResonanceNote(0.5, 0.4, 'gold')).not.toThrow();
    expect(() => audio.playRareFanfare('crimson')).not.toThrow();
  });

  it('caps compact mobile FXLayer particle budget and supports resonance & secret bursts', () => {
    const fx = new M.FXLayer!(null);
    fx.resize(390, 844);
    expect(fx.maxParticles).toBeLessThanOrEqual(200);
    expect(fx.dpr).toBeLessThanOrEqual(1.5);

    const crest = M.KamonEngine!.generate(M.PRESETS![0].params);
    fx.triggerResonanceRipple(195, 422, 160, 'gold');
    expect(fx.ripples.length).toBe(1);

    fx.triggerSecretBurst(195, 422, 160, crest.samplePoints, 'gold');
    expect(fx.ripples.length).toBeGreaterThanOrEqual(3);
    expect(fx.particles.length).toBeGreaterThan(20);
  });
});

describe('Montsuzuri Koyomi & Secret Crests', () => {
  it('computes 72 microseasons, moon phase, and time-of-day koku deterministically', () => {
    const koyomi = M.Koyomi!;
    expect(koyomi.SEVENTY_TWO_KOU.length).toBe(72);

    const sampleDates = [
      new Date(2026, 2, 26, 13, 0, 0),
      new Date(2026, 6, 15, 17, 0, 0),
      new Date(2026, 9, 15, 9, 0, 0),
      new Date(2026, 11, 17, 23, 0, 0),
    ];

    for (const d of sampleDates) {
      const info = koyomi.getTodayKoyomi(d);
      expect(info.kou.nameJa.length).toBeGreaterThan(0);
      expect(info.moon.age).toBeGreaterThanOrEqual(0);
      expect(info.moon.age).toBeLessThan(30);
      expect(info.koku.nameJa.length).toBeGreaterThan(0);

      const p1 = info.buildTodayParams();
      const p2 = info.buildTodayParams();
      expect(p1).toEqual(p2);

      const svg = M.KamonEngine!.generate(p1);
      expect(svg.pureSvgString).toContain('<svg ');
      expect(svg.pureSvgString).not.toMatch(/NaN|Infinity|undefined/);
    }

    const fullMoon = koyomi.getMoonPhase(new Date(Date.UTC(2026, 4, 31, 8, 45, 0)));
    expect(fullMoon.isFullMoon).toBe(true);
  });

  it('matches secret crest keywords without affecting ordinary seeds and renders all 6 secret crests', () => {
    const koyomi = M.Koyomi!;
    const secrets = M.SECRET_CRESTS!;
    expect(secrets).toHaveLength(6);

    const matched = koyomi.matchSecretKeyword('天照');
    expect(matched?.id).toBe('amaterasu');
    expect(koyomi.matchSecretKeyword('織田信長')).toBeNull();
    expect(koyomi.rollRandomSecret(() => 0.05, 0.12)).not.toBeNull();
    expect(koyomi.rollRandomSecret(() => 0.9, 0.12)).toBeNull();

    const seedRes = M.KamonEngine!.fromSeedText('桜吹雪');
    expect(seedRes.secretId).toBe('yozakura');
    const ordinaryRes = M.KamonEngine!.fromSeedText('織田信長');
    expect(ordinaryRes.secretId).toBeNull();

    for (const secret of secrets) {
      const params = koyomi.buildSecretParams(secret);
      expect(params).not.toBeNull();
      const res = M.KamonEngine!.generate(params!);
      expect(res.crestName).toBe(secret.nameJa);
      expect(res.readingNote).toContain('秘紋');
      expect(res.pureSvgString).toContain('<svg ');
      expect(res.pureSvgString).not.toContain('kamon-secret-ornament');
      expect(res.pureSvgString).not.toMatch(/NaN|Infinity|undefined/);
    }
  });
});
