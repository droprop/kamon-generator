/**
 * 家紋の5属性（炎・雷・水・風・花）と12モチーフの属性マッピング。
 * 紋が選ばれると対応する属性が自動で決まり、背面 WebGL2 流体の色・渦・粘性・ブルームが切り替わる。
 */

export type ElementId = 'fire' | 'thunder' | 'water' | 'wind' | 'blossom';

export type MotifId =
  | 'tomoe'
  | 'katabami'
  | 'kikko'
  | 'ume'
  | 'sakura'
  | 'asa'
  | 'uroko'
  | 'takanoha'
  | 'kiku'
  | 'seigaiha'
  | 'shippo'
  | 'tsuru';

export type Rgb01 = [number, number, number];

export interface ElementSpec {
  id: ElementId;
  nameJa: string;
  subtitleJa: string;
  accentHex: string;
  burstColors: [string, string];
  primaryRgb: Rgb01;
  secondaryRgb: Rgb01;
  highlightRgb: Rgb01;
  dyeDissipation: number;
  curl: number;
  viscosity: number;
  bloomIntensity: number;
  opacityGain: number;
}

export const ELEMENTS: Record<ElementId, ElementSpec> = {
  fire: {
    id: 'fire',
    nameJa: '炎',
    subtitleJa: '紅蓮の気配',
    accentHex: '#c03922',
    burstColors: ['#c03922', '#d97724'],
    primaryRgb: [0.88, 0.22, 0.08],
    secondaryRgb: [0.95, 0.54, 0.12],
    highlightRgb: [1.0, 0.78, 0.28],
    dyeDissipation: 0.76,
    curl: 40,
    viscosity: 0.12,
    bloomIntensity: 0.72,
    opacityGain: 1.25,
  },
  thunder: {
    id: 'thunder',
    nameJa: '雷',
    subtitleJa: '紫電の気配',
    accentHex: '#554096',
    burstColors: ['#554096', '#c99b26'],
    primaryRgb: [0.26, 0.2, 0.62],
    secondaryRgb: [0.92, 0.72, 0.16],
    highlightRgb: [1.0, 0.9, 0.42],
    dyeDissipation: 0.9,
    curl: 52,
    viscosity: 0.1,
    bloomIntensity: 0.8,
    opacityGain: 1.22,
  },
  water: {
    id: 'water',
    nameJa: '水',
    subtitleJa: '蒼海の気配',
    accentHex: '#235c8f',
    burstColors: ['#235c8f', '#2f8a96'],
    primaryRgb: [0.1, 0.34, 0.66],
    secondaryRgb: [0.16, 0.56, 0.66],
    highlightRgb: [0.34, 0.74, 0.86],
    dyeDissipation: 0.44,
    curl: 20,
    viscosity: 0.24,
    bloomIntensity: 0.6,
    opacityGain: 1.15,
  },
  wind: {
    id: 'wind',
    nameJa: '風',
    subtitleJa: '翠風の気配',
    accentHex: '#2c6f59',
    burstColors: ['#2c6f59', '#8f8436'],
    primaryRgb: [0.14, 0.48, 0.38],
    secondaryRgb: [0.54, 0.66, 0.3],
    highlightRgb: [0.76, 0.84, 0.48],
    dyeDissipation: 0.6,
    curl: 28,
    viscosity: 0.16,
    bloomIntensity: 0.62,
    opacityGain: 1.12,
  },
  blossom: {
    id: 'blossom',
    nameJa: '花',
    subtitleJa: '花霞の気配',
    accentHex: '#b84660',
    burstColors: ['#b84660', '#c48e44'],
    primaryRgb: [0.84, 0.26, 0.4],
    secondaryRgb: [0.94, 0.54, 0.58],
    highlightRgb: [0.98, 0.74, 0.72],
    dyeDissipation: 0.48,
    curl: 18,
    viscosity: 0.2,
    bloomIntensity: 0.66,
    opacityGain: 1.14,
  },
};

export const MOTIF_ELEMENT: Record<MotifId, ElementId> = {
  takanoha: 'fire',
  uroko: 'fire',
  kiku: 'fire',
  tomoe: 'thunder',
  asa: 'thunder',
  seigaiha: 'water',
  kikko: 'water',
  shippo: 'water',
  katabami: 'wind',
  tsuru: 'wind',
  sakura: 'blossom',
  ume: 'blossom',
};
