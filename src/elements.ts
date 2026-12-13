/**
 * 家紋の5属性（炎・雷・水・風・花）と12モチーフの属性マッピング。
 * 紋が選ばれると対応する属性が自動で決まり、完成瞬間の全画面 WebGL2 流体・
 * 空間エフェクト・パーティクル・閃光がすべて一体となって解き放たれる。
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
  modeIndex: number;
  nameJa: string;
  subtitleJa: string;
  accentHex: string;
  nightAccentHex: string;
  flashHex: string;
  nightBgTopHex: string;
  nightBgBotHex: string;
  burstColors: [string, string];
  particleColors: [string, string, string, string];
  primaryRgb: Rgb01;
  secondaryRgb: Rgb01;
  highlightRgb: Rgb01;
  atmosphereRgb: Rgb01;
  dyeDissipation: number;
  curl: number;
  viscosity: number;
  bloomIntensity: number;
  opacityGain: number;
}

export const ELEMENTS: Record<ElementId, ElementSpec> = {
  fire: {
    id: 'fire',
    modeIndex: 0,
    nameJa: '炎',
    subtitleJa: '紅蓮の気配',
    accentHex: '#c03922',
    nightAccentHex: '#ff6b3d',
    flashHex: '#ffb552',
    nightBgTopHex: '#1e0b0a',
    nightBgBotHex: '#070304',
    burstColors: ['#e02b14', '#ff8c24'],
    particleColors: ['#e02b14', '#ff6e1a', '#ffbe3b', '#fff0b8'],
    primaryRgb: [0.92, 0.16, 0.05],
    secondaryRgb: [1.0, 0.48, 0.08],
    highlightRgb: [1.0, 0.88, 0.42],
    atmosphereRgb: [0.85, 0.24, 0.08],
    dyeDissipation: 0.56,
    curl: 46,
    viscosity: 0.09,
    bloomIntensity: 1.15,
    opacityGain: 2.05,
  },
  thunder: {
    id: 'thunder',
    modeIndex: 1,
    nameJa: '雷',
    subtitleJa: '紫電の気配',
    accentHex: '#554096',
    nightAccentHex: '#b494ff',
    flashHex: '#ffe875',
    nightBgTopHex: '#151028',
    nightBgBotHex: '#05040b',
    burstColors: ['#5a2ec2', '#f2bd1d'],
    particleColors: ['#4a24a8', '#8354e8', '#ffcf26', '#fff8cc'],
    primaryRgb: [0.28, 0.14, 0.72],
    secondaryRgb: [1.0, 0.8, 0.14],
    highlightRgb: [1.0, 0.96, 0.65],
    atmosphereRgb: [0.22, 0.14, 0.52],
    dyeDissipation: 0.68,
    curl: 58,
    viscosity: 0.08,
    bloomIntensity: 1.25,
    opacityGain: 2.1,
  },
  water: {
    id: 'water',
    modeIndex: 2,
    nameJa: '水',
    subtitleJa: '蒼海の気配',
    accentHex: '#235c8f',
    nightAccentHex: '#52c4ff',
    flashHex: '#7be3ff',
    nightBgTopHex: '#0d203c',
    nightBgBotHex: '#020812',
    burstColors: ['#104296', '#21a0b8'],
    particleColors: ['#103b82', '#177da8', '#48bfe3', '#d8f6ff'],
    primaryRgb: [0.06, 0.28, 0.72],
    secondaryRgb: [0.08, 0.62, 0.76],
    highlightRgb: [0.45, 0.88, 1.0],
    atmosphereRgb: [0.08, 0.34, 0.66],
    dyeDissipation: 0.36,
    curl: 26,
    viscosity: 0.18,
    bloomIntensity: 1.0,
    opacityGain: 1.95,
  },
  wind: {
    id: 'wind',
    modeIndex: 3,
    nameJa: '風',
    subtitleJa: '翠風の気配',
    accentHex: '#2c6f59',
    nightAccentHex: '#e5b85c',
    flashHex: '#b8f0a8',
    nightBgTopHex: '#101d19',
    nightBgBotHex: '#040807',
    burstColors: ['#166e50', '#96ad36'],
    particleColors: ['#105c43', '#2a946b', '#a8bf3a', '#f2e89d'],
    primaryRgb: [0.06, 0.5, 0.36],
    secondaryRgb: [0.38, 0.74, 0.34],
    highlightRgb: [0.88, 0.92, 0.52],
    atmosphereRgb: [0.1, 0.46, 0.34],
    dyeDissipation: 0.46,
    curl: 36,
    viscosity: 0.11,
    bloomIntensity: 1.02,
    opacityGain: 1.95,
  },
  blossom: {
    id: 'blossom',
    modeIndex: 4,
    nameJa: '花',
    subtitleJa: '花霞の気配',
    accentHex: '#b84660',
    nightAccentHex: '#ff8cb0',
    flashHex: '#ffbdd0',
    nightBgTopHex: '#220f17',
    nightBgBotHex: '#070306',
    burstColors: ['#c22755', '#e8a256'],
    particleColors: ['#b51d49', '#eb4d79', '#ff9ab5', '#f2cb6e'],
    primaryRgb: [0.82, 0.14, 0.36],
    secondaryRgb: [0.98, 0.44, 0.58],
    highlightRgb: [1.0, 0.84, 0.78],
    atmosphereRgb: [0.8, 0.24, 0.44],
    dyeDissipation: 0.38,
    curl: 24,
    viscosity: 0.14,
    bloomIntensity: 1.08,
    opacityGain: 1.98,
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
