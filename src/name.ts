import type { Accent, Composition, KamonParams, Motif, OuterRing } from './params';

/**
 * パラメータから決定論的に和風の紋名を合成する。
 * radial 形式: {外環}{陰?}{副紋?}{数詞}{モチーフ}(例:「丸に剣六つ花」「細輪に三つ巴」)
 * cross/embrace 形式: {外環}{陰?}{違い|抱き}{モチーフ}(例:「丸に違い葉」「抱き菱」)
 */

export const MOTIF_NAMES: Record<Motif, string> = {
  petal: '花',
  leaf: '葉',
  diamond: '菱',
  scale: '鱗',
  star: '星',
  wave: '波',
  cloud: '雲',
  tomoe: '巴',
};

const COUNT_NAMES: Record<number, string> = {
  3: '三つ', 4: '四つ', 5: '五つ', 6: '六つ', 7: '七つ',
  8: '八つ', 9: '九つ', 10: '十', 11: '十一', 12: '十二',
};

const RING_PREFIX: Record<OuterRing, string> = {
  none: '',
  thin: '細輪に',
  thick: '丸に',
  double: '二重輪に',
};

const ACCENT_NAMES: Record<Accent, string> = {
  none: '',
  ken: '剣', // 剣片喰などの「剣」
  hoshi: '星', // 星梅鉢などの「星」
};

const COMP_PREFIX: Record<Composition, string> = {
  radial: '',
  cross: '違い', // 違い鷹羽などの「違い」
  embrace: '抱き', // 抱き茗荷などの「抱き」
};

export function kamonName(p: KamonParams): string {
  const kage = p.lineStyle === 'stroke' ? '陰' : ''; // 陰=輪郭線のみの紋の伝統的呼称
  // cross/embrace は数詞・副紋を持たず、構図名を冠する
  const body =
    p.composition === 'radial'
      ? `${ACCENT_NAMES[p.accent]}${COUNT_NAMES[p.n]}`
      : COMP_PREFIX[p.composition];
  return `${RING_PREFIX[p.outerRing]}${kage}${body}${MOTIF_NAMES[p.motif]}`;
}
