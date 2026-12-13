import { MOTIF_ELEMENT, type ElementId, type MotifId } from './elements';
import { hashString, mulberry32 } from './rng';

export type FrameId =
  | 'none'
  | 'maru'
  | 'double_maru'
  | 'sumikiri'
  | 'hishi'
  | 'yukiwa'
  | 'mokko'
  | 'hakkaku';

export type CoreId = 'none' | 'hoshi' | 'hanabishi' | 'kotomoe' | 'ken' | 'kikusin';

export type CrestStyle = 'solid' | 'outline';

export interface KamonParams {
  seed: number;
  motif: MotifId;
  element: ElementId;
  frame: FrameId;
  core: CoreId;
  symmetry: number;
  rotation: number;
  scale: number;
  strokeWidth: number;
  style: CrestStyle;
  addSwords: boolean;
  doubleLayer: boolean;
}

/** NFKC正規化 + trim。大文字小文字や漢字/かなの違いはそのまま紋に反映する。 */
export function normalizeName(raw: string): string {
  return raw.normalize('NFKC').trim();
}

function pickWeighted<T>(rng: () => number, items: [T, number][]): T {
  const total = items.reduce((s, [, w]) => s + w, 0);
  let r = rng() * total;
  for (const [item, w] of items) {
    r -= w;
    if (r < 0) return item;
  }
  return items[items.length - 1][0];
}

// 5属性が概ね均等に現れるよう重み付けした12種モチーフ
const MOTIF_WEIGHTS: [MotifId, number][] = [
  ['takanoha', 7],
  ['uroko', 7],
  ['kiku', 7],
  ['tomoe', 11],
  ['asa', 9],
  ['seigaiha', 7],
  ['kikko', 7],
  ['shippo', 7],
  ['katabami', 10],
  ['tsuru', 10],
  ['sakura', 10],
  ['ume', 10],
];

const FRAME_WEIGHTS: [FrameId, number][] = [
  ['none', 14],
  ['maru', 22],
  ['double_maru', 14],
  ['sumikiri', 13],
  ['hishi', 10],
  ['yukiwa', 9],
  ['mokko', 9],
  ['hakkaku', 9],
];

const SYMMETRY_POOLS: Record<MotifId, number[]> = {
  tomoe: [2, 3, 3, 4, 5],
  katabami: [3, 3, 3, 4, 5],
  kikko: [6, 6, 6, 8],
  ume: [5, 5, 5, 6],
  sakura: [5, 5, 5, 6],
  asa: [6, 6, 8],
  uroko: [3, 3, 3, 4, 6],
  takanoha: [2, 2, 2, 3, 4],
  kiku: [12, 16, 16, 20, 24],
  seigaiha: [4, 6, 6, 8],
  shippo: [4, 4, 4, 6],
  tsuru: [2, 2, 2, 3],
};

const ROTATION_POOL = [0, 0, 0, 0, 15, -15, 30, -30, 45];

/** 名前から紋のパラメータを決定論的に生成する純関数。 */
export function generateKamon(name: string): KamonParams {
  const seed = hashString(normalizeName(name));
  const rng = mulberry32(seed);

  const motif = pickWeighted(rng, MOTIF_WEIGHTS);
  const element = MOTIF_ELEMENT[motif];
  const frame = pickWeighted(rng, FRAME_WEIGHTS);

  const corePool: CoreId[] =
    motif === 'seigaiha' || motif === 'tsuru'
      ? ['none', 'none', 'none', 'hoshi', 'kotomoe']
      : ['none', 'none', 'hoshi', 'hanabishi', 'kotomoe', 'ken', 'kikusin'];
  const core = corePool[Math.floor(rng() * corePool.length)];

  const symPool = SYMMETRY_POOLS[motif];
  const symmetry = symPool[Math.floor(rng() * symPool.length)];

  const style: CrestStyle = rng() < 0.72 ? 'solid' : 'outline';
  const addSwords =
    motif === 'katabami' || motif === 'ume' ? rng() < 0.45 : rng() < 0.16;
  const doubleLayer =
    motif === 'kiku' || motif === 'sakura' || motif === 'kikko'
      ? rng() < 0.55
      : rng() < 0.28;

  const rotation =
    motif === 'tsuru' || motif === 'takanoha'
      ? 0
      : ROTATION_POOL[Math.floor(rng() * ROTATION_POOL.length)];

  const scale = Number((0.88 + rng() * 0.08).toFixed(2));
  const strokeWidth = Number((2.2 + rng() * 1.4).toFixed(1));

  return {
    seed,
    motif,
    element,
    frame,
    core,
    symmetry,
    rotation,
    scale,
    strokeWidth,
    style,
    addSwords,
    doubleLayer,
  };
}
