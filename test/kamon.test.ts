import { describe, expect, it } from 'vitest';
import { hashString, mulberry32 } from '../src/rng';
import { ELEMENTS, MOTIF_ELEMENT, type ElementId, type MotifId } from '../src/elements';
import {
  generateKamon,
  normalizeName,
  type CoreId,
  type CrestStyle,
  type FrameId,
  type KamonParams,
} from '../src/params';
import { buildKamon } from '../src/kamon-engine';

const SAMPLE_NAMES = [
  '山田太郎', '佐藤花子', 'すずき', 'タナカ', 'watanabe', 'ito hiroshi',
  '高橋', '小林一茶', '紫式部', '宮本武蔵', 'あい', 'ん',
  'Claude', 'Anthropic', 'kamon', '紋', '雪月花', '風林火山',
  '春夏秋冬', 'a', 'zz', '12345', '🌸', '田中　太郎',
];

const ALL_MOTIFS: MotifId[] = [
  'tomoe', 'katabami', 'kikko', 'ume', 'sakura', 'asa',
  'uroko', 'takanoha', 'kiku', 'seigaiha', 'shippo', 'tsuru',
];

const ALL_FRAMES: FrameId[] = [
  'none', 'maru', 'double_maru', 'sumikiri', 'hishi', 'yukiwa', 'mokko', 'hakkaku',
];

const ALL_CORES: CoreId[] = [
  'none', 'hoshi', 'hanabishi', 'kotomoe', 'ken', 'kikusin',
];

describe('hashString / mulberry32', () => {
  it('同じ文字列から同じハッシュ', () => {
    expect(hashString('山田太郎')).toBe(hashString('山田太郎'));
  });

  it('mulberry32 は [0,1) の決定論的な列を返す', () => {
    const a = mulberry32(42);
    const b = mulberry32(42);
    for (let i = 0; i < 100; i++) {
      const v = a();
      expect(v).toBe(b());
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });
});

describe('normalizeName', () => {
  it('前後の空白をtrimする(全角含む)', () => {
    expect(normalizeName('  山田 ')).toBe('山田');
    expect(normalizeName('　山田　')).toBe('山田');
  });

  it('NFKC正規化: 合成済みと結合文字が同一視される', () => {
    expect(normalizeName('ガ')).toBe(normalizeName('ガ'));
  });

  it('NFKC正規化: 全角英数が半角に揃う', () => {
    expect(normalizeName('Ａｂｃ')).toBe('Abc');
  });

  it('小文字化はしない', () => {
    expect(normalizeName('ABC')).not.toBe(normalizeName('abc'));
  });
});

describe('generateKamon', () => {
  it('同じ名前なら必ず同じパラメータ', () => {
    for (const name of SAMPLE_NAMES) {
      expect(generateKamon(name)).toEqual(generateKamon(name));
    }
  });

  it('正規化が等価な入力は同じ紋になる', () => {
    expect(generateKamon(' 山田太郎 ')).toEqual(generateKamon('山田太郎'));
    expect(generateKamon('Ａｂｃ')).toEqual(generateKamon('Abc'));
  });

  it('パラメータと属性紐づけが仕様の範囲に収まる', () => {
    for (const name of SAMPLE_NAMES) {
      const p = generateKamon(name);
      expect(ALL_MOTIFS).toContain(p.motif);
      expect(ALL_FRAMES).toContain(p.frame);
      expect(ALL_CORES).toContain(p.core);
      expect(p.element).toBe(MOTIF_ELEMENT[p.motif]);
      expect(ELEMENTS[p.element].id).toBe(p.element);
      expect(p.symmetry).toBeGreaterThanOrEqual(2);
      expect(p.symmetry).toBeLessThanOrEqual(24);
      expect(p.scale).toBeGreaterThanOrEqual(0.88);
      expect(p.scale).toBeLessThanOrEqual(0.96);
      expect(p.strokeWidth).toBeGreaterThanOrEqual(2.2);
      expect(p.strokeWidth).toBeLessThanOrEqual(3.6);
    }
  });

  it('異なる名前はほぼ確実に異なるシードになり、多様な属性・モチーフ・外枠が現れる', () => {
    const seeds = new Set<number>();
    const elements = new Set<ElementId>();
    const motifs = new Set<MotifId>();
    const frames = new Set<FrameId>();
    const count = 200;

    for (let i = 0; i < count; i++) {
      const p = generateKamon(`名札テスト-${i}-号`);
      seeds.add(p.seed);
      elements.add(p.element);
      motifs.add(p.motif);
      frames.add(p.frame);
    }

    expect(seeds.size).toBeGreaterThan(count - 2);
    expect(elements.size).toBe(5);
    expect(motifs.size).toBeGreaterThanOrEqual(10);
    expect(frames.size).toBeGreaterThanOrEqual(6);
  });
});

describe('buildKamon', () => {
  it('同じパラメータから同一のSVG文字列・輪郭サンプル点・銘・由来を生成する', () => {
    const p = generateKamon('決定論');
    const colors = { ink: '#211c14', stroke: '#211c14', paper: '#fbf8ee', solidBg: false };
    expect(buildKamon(p, colors)).toEqual(buildKamon(p, colors));
  });

  it('12モチーフ × 8枠 × 6芯 × solid/outline 全組み合わせで破綻なく32輪郭点と純粋SVGを生成する', () => {
    const styles: CrestStyle[] = ['solid', 'outline'];
    const colors = { ink: '#211c14', stroke: '#211c14', paper: '#fbf8ee', solidBg: false };

    let checked = 0;
    for (const motif of ALL_MOTIFS) {
      for (const frame of ALL_FRAMES) {
        for (const core of ALL_CORES) {
          for (const style of styles) {
            const params: KamonParams = {
              seed: checked + 101,
              motif,
              element: MOTIF_ELEMENT[motif],
              frame,
              core,
              symmetry: motif === 'kiku' ? 16 : motif === 'tsuru' || motif === 'takanoha' ? 2 : 5,
              rotation: 0,
              scale: 0.92,
              strokeWidth: 2.8,
              style,
              addSwords: checked % 3 === 0,
              doubleLayer: checked % 2 === 0,
            };
            const built = buildKamon(params, colors);
            expect(built.pureSvgString.startsWith('<svg ')).toBe(true);
            expect(built.pureSvgString.endsWith('</svg>')).toBe(true);
            expect(built.pureSvgString).toContain('class="kamon-crest"');
            expect(built.pureSvgString).not.toContain('class="kamon-guides"');
            expect(built.pureSvgString).not.toContain('NaN');
            expect(built.pureSvgString).not.toContain('Infinity');
            expect(built.pureSvgString).not.toContain('undefined');

            expect(built.guideMarkup).toContain('class="kamon-guides"');
            expect(built.guideMarkup).not.toContain('NaN');
            expect(built.guideMarkup).not.toContain('Infinity');
            expect(built.guideMarkup).not.toContain('undefined');

            expect(built.crestName.length).toBeGreaterThan(1);
            expect(built.reading.length).toBeGreaterThan(1);
            expect(built.motifName.length).toBeGreaterThan(0);
            expect(built.frameName.length).toBeGreaterThan(0);
            expect(built.originStory.length).toBeGreaterThan(10);

            expect(built.samplePoints).toHaveLength(32);
            for (const pt of built.samplePoints) {
              expect(Number.isFinite(pt.x)).toBe(true);
              expect(Number.isFinite(pt.y)).toBe(true);
              expect(Number.isFinite(pt.nx)).toBe(true);
              expect(Number.isFinite(pt.ny)).toBe(true);
              expect(Math.abs(pt.x)).toBeLessThanOrEqual(100);
              expect(Math.abs(pt.y)).toBeLessThanOrEqual(100);
              expect(Math.hypot(pt.nx, pt.ny)).toBeCloseTo(1, 2);
            }
            checked++;
          }
        }
      }
    }
    expect(checked).toBe(12 * 8 * 6 * 2);
  });

  it('solidBg の有無で純粋SVGの背景矩形が切り替わる', () => {
    const p = generateKamon('織田信長');
    const transparent = buildKamon(p, { ink: '#211c14', paper: '#fbf8ee', solidBg: false });
    const opaque = buildKamon(p, { ink: '#211c14', paper: '#fbf8ee', solidBg: true });
    expect(transparent.pureSvgString).not.toContain('<rect x="-120" y="-120" width="240" height="240"');
    expect(opaque.pureSvgString).toContain('<rect x="-120" y="-120" width="240" height="240" fill="#fbf8ee"/>');
  });
});
