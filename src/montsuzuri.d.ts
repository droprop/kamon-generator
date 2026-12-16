declare module '*.js' {
  const value: unknown;
  export default value;
}

interface MontsuzuriTheme {
  id: string;
  nameJa: string;
  subtitle: string;
  isLightPaper: boolean;
  inkMode: number;
  bgCss: string;
  bgTopRgb: [number, number, number];
  bgBotRgb: [number, number, number];
  crestFill: string;
  crestStroke: string;
  accentHex: string;
  glowRgb01: [number, number, number];
  plumeRgb01: [number, number, number];
  plumeRgb01Alt: [number, number, number];
  particleColors: string[];
  defaultDissipation: number;
  defaultCurl: number;
  defaultBloom: number;
  defaultPlume: string;
}

interface MontsuzuriSamplePoint {
  x: number;
  y: number;
  nx?: number;
  ny?: number;
}

interface MontsuzuriGeneratedCrest {
  svgMarkup: string;
  innerMarkup: string;
  guideMarkup: string;
  pureSvgString: string;
  samplePoints: MontsuzuriSamplePoint[];
  crestName: string;
  readingNote: string;
  originStory: string;
}

interface MontsuzuriNamespace {
  THEMES?: Record<string, MontsuzuriTheme>;
  MOTIFS?: Array<{ id: string; nameJa: string; kanji: string; defaultSymmetry: number; desc: string }>;
  FRAMES?: Array<{ id: string; nameJa: string; prefixJa: string }>;
  CORES?: Array<{ id: string; nameJa: string }>;
  PLUME_MODES?: Array<{ id: string; nameJa: string; desc: string }>;
  PRESETS?: Array<{ id: string; title: string; desc: string; params: Record<string, unknown> }>;
  UTIL?: {
    clamp: (v: number, min: number, max: number) => number;
    lerp: (a: number, b: number, t: number) => number;
    rand: (min: number, max: number) => number;
    hashString: (str: string) => number;
    mulberry32: (seed: number) => () => number;
    hexToRgb01: (hex: string) => [number, number, number];
  };
  KamonEngine?: {
    generate: (params: Record<string, unknown>, themeArg?: string | MontsuzuriTheme) => MontsuzuriGeneratedCrest;
    fromSeedText: (text: string, keepThemeId?: string) => Record<string, unknown>;
    randomCrest: (keepThemeId?: string) => Record<string, unknown>;
  };
  FluidInk?: new (canvas: HTMLCanvasElement | null) => {
    backend: string | null;
    jacobiIterations: number;
    settings: { dissipation: number; curl: number; bloomIntensity: number; viscosity: number };
    init: () => boolean;
    getBackendName: () => string;
    resize: (w: number, h: number, dpr?: number) => void;
    splat: (x: number, y: number, vx: number, vy: number, color: number[], radius?: number, dye?: number) => void;
    step: (dt: number, timeSec: number) => void;
    render: (timeSec: number, opts?: Record<string, unknown>) => void;
    setSettings: (opts: Record<string, number>) => void;
    clear: () => void;
  };
  FXLayer?: new (canvas: HTMLCanvasElement | null) => {
    dpr: number;
    maxParticles: number;
    particles: Array<{ x: number; y: number; age: number; life: number }>;
    ripples: Array<{ r: number; age: number; life: number }>;
    clear?: () => void;
    resize: (w: number, h: number) => void;
    triggerBurst: (
      cx: number,
      cy: number,
      radiusPx: number,
      samplePoints: MontsuzuriSamplePoint[] | null,
      theme: string | MontsuzuriTheme,
    ) => void;
    emitPlumeSparks: (cx: number, bottomY: number, theme: string | MontsuzuriTheme, mode: string, dt: number, power: number) => void;
    addPointerSpark: (x: number, y: number, vx: number, vy: number, theme: string | MontsuzuriTheme) => void;
    step: (dt: number) => void;
    render: (timeSec: number, theme: string | MontsuzuriTheme) => void;
    svgToPngBlob: (svgString: string, targetSize?: number) => Promise<Blob>;
    exportPosterPng: (opts: Record<string, unknown>) => Promise<Blob>;
  };
  WaAudio?: new () => {
    enabled: boolean;
    enable: () => Promise<boolean>;
    disable: () => void;
    toggle: () => Promise<boolean>;
    playCrestChime: (themeId?: string, symmetry?: number) => void;
    playBrushSweep: (speedNorm?: number, nx?: number) => void;
    playClickTick: () => void;
  };
}

interface Window {
  Montsuzuri?: MontsuzuriNamespace;
}
