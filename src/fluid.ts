/**
 * リアルタイム 2D 流体シミュレーション (WebGL2 Ping-Pong FBO + Canvas2D フォールバック)
 *
 * Navier-Stokes 方程式の離散解法:
 *   Splat → Curl → Vorticity Confinement → Divergence → Pressure (Jacobi 18回) → Gradient Subtract → Advection
 * さらに 1/4・1/8 解像度の分離ガウシアンブルーム、周辺減光(ビネット)、ディザリングを合成する。
 * EXT_color_buffer_float / EXT_color_buffer_half_float 非対応環境では同一 API の Canvas2D ソルバへ自動切替する。
 */

export type FluidThemeId = 'gold' | 'crimson' | 'indigo';
export type Rgb01 = [number, number, number];

export interface FluidTheme {
  id: FluidThemeId;
  nameJa: string;
  plumeLabel: string;
  bgTopRgb: Rgb01;
  bgBotRgb: Rgb01;
  crestInk: string;
  crestCutout: string;
  exportBg: string;
  inkRgb: Rgb01;
  inkThinRgb: Rgb01;
  splashColor: string;
  burstColors: [string, string];
  glowRgb01: Rgb01;
  plumeRgb01: Rgb01;
  plumeRgb01Alt: Rgb01;
  defaultDissipation: number;
  defaultCurl: number;
  defaultBloom: number;
  caustics: boolean;
  heatGlow: boolean;
}

export const FLUID_THEMES: Record<FluidThemeId, FluidTheme> = {
  gold: {
    id: 'gold',
    nameJa: '漆黒×金箔',
    plumeLabel: '金煙・燻り',
    bgTopRgb: [0.045, 0.04, 0.06],
    bgBotRgb: [0.014, 0.012, 0.02],
    crestInk: '#f3cf7a',
    crestCutout: '#0c0b12',
    exportBg: '#0a090e',
    inkRgb: [0.95, 0.81, 0.48],
    inkThinRgb: [0.72, 0.54, 0.22],
    splashColor: '#e5b85c',
    burstColors: ['#f3cf7a', '#b8862d'],
    glowRgb01: [0.95, 0.76, 0.3],
    plumeRgb01: [0.92, 0.68, 0.22],
    plumeRgb01Alt: [0.68, 0.34, 0.14],
    defaultDissipation: 0.65,
    defaultCurl: 30,
    defaultBloom: 0.82,
    caustics: false,
    heatGlow: false,
  },
  crimson: {
    id: 'crimson',
    nameJa: '紅蓮の炎',
    plumeLabel: '紅蓮の炎',
    bgTopRgb: [0.045, 0.018, 0.022],
    bgBotRgb: [0.11, 0.025, 0.014],
    crestInk: '#ffebd2',
    crestCutout: '#14080a',
    exportBg: '#100709',
    inkRgb: [1.0, 0.88, 0.72],
    inkThinRgb: [0.96, 0.38, 0.14],
    splashColor: '#ff6b3d',
    burstColors: ['#ff8a4c', '#ff3e1d'],
    glowRgb01: [1.0, 0.42, 0.14],
    plumeRgb01: [1.0, 0.36, 0.08],
    plumeRgb01Alt: [1.0, 0.74, 0.22],
    defaultDissipation: 0.88,
    defaultCurl: 36,
    defaultBloom: 0.96,
    caustics: false,
    heatGlow: true,
  },
  indigo: {
    id: 'indigo',
    nameJa: '深藍の霧',
    plumeLabel: '深藍の霧',
    bgTopRgb: [0.032, 0.095, 0.195],
    bgBotRgb: [0.008, 0.025, 0.068],
    crestInk: '#e6f4ff',
    crestCutout: '#071326',
    exportBg: '#061124',
    inkRgb: [0.9, 0.96, 1.0],
    inkThinRgb: [0.32, 0.72, 0.98],
    splashColor: '#52c4ff',
    burstColors: ['#7fd4ff', '#3ca0e8'],
    glowRgb01: [0.24, 0.72, 0.98],
    plumeRgb01: [0.18, 0.62, 0.96],
    plumeRgb01Alt: [0.65, 0.92, 1.0],
    defaultDissipation: 0.6,
    defaultCurl: 26,
    defaultBloom: 0.76,
    caustics: true,
    heatGlow: false,
  },
};

export interface FluidSettings {
  dyeDissipation: number;
  curl: number;
  bloomIntensity: number;
  viscosity: number;
}

export interface FluidRenderOptions {
  themeId?: FluidThemeId;
  bgTopRgb?: Rgb01;
  bgBotRgb?: Rgb01;
  bloomIntensity?: number;
  bloom?: boolean;
  caustics?: boolean;
  heatGlow?: boolean;
}

export interface ContourPoint {
  nx: number;
  ny: number;
  outX: number;
  outY: number;
}

const MAX_SIM_VEL_TEXELS = 800.0;
const MAX_DYE_CHANNEL = 2.6;
const JACOBI_ITERATIONS = 18;
const SIM_BASE_RES = 224;
const DYE_MAX_SHORT_SIDE = 768;

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return v < min ? min : v > max ? max : v;
}

function rgb01ToCss(rgb: Rgb01, alpha?: number): string {
  const r = Math.round(clamp(rgb[0], 0, 1) * 255);
  const g = Math.round(clamp(rgb[1], 0, 1) * 255);
  const b = Math.round(clamp(rgb[2], 0, 1) * 255);
  if (alpha === undefined) return `rgb(${r},${g},${b})`;
  return `rgba(${r},${g},${b},${clamp(alpha, 0, 1).toFixed(3)})`;
}

/* ---------------- GLSL ES 3.00 シェーダ群 ---------------- */

const VS_BASE = `#version 300 es
precision highp float;
in vec2 aPosition;
out vec2 vUv;
void main() {
  vUv = aPosition * 0.5 + 0.5;
  gl_Position = vec4(aPosition, 0.0, 1.0);
}`;

const FS_CLEAR = `#version 300 es
precision highp float;
precision highp sampler2D;
in vec2 vUv;
uniform sampler2D uTexture;
uniform float uValue;
out vec4 fragColor;
void main() {
  fragColor = uValue * texture(uTexture, vUv);
}`;

const FS_COPY = `#version 300 es
precision highp float;
precision highp sampler2D;
in vec2 vUv;
uniform sampler2D uTexture;
out vec4 fragColor;
void main() {
  fragColor = texture(uTexture, vUv);
}`;

const FS_SPLAT = `#version 300 es
precision highp float;
precision highp sampler2D;
in vec2 vUv;
uniform sampler2D uTarget;
uniform vec2 uPoint;
uniform vec2 uAspectScale;
uniform vec3 uSplatValue;
uniform float uRadius;
uniform float uIsVelocity;
uniform float uMaxSpeed;
out vec4 fragColor;
void main() {
  vec2 diff = (vUv - uPoint) * uAspectScale;
  float r = max(uRadius, 0.0005);
  float splat = exp(-dot(diff, diff) / (r * r));
  vec4 base = texture(uTarget, vUv);
  if (uIsVelocity > 0.5) {
    vec2 vel = base.xy + splat * uSplatValue.xy;
    float spd = length(vel);
    if (spd > uMaxSpeed && spd > 0.0001) {
      vel *= (uMaxSpeed / spd);
    }
    fragColor = vec4(vel, 0.0, 1.0);
  } else {
    vec3 prev = max(base.rgb, vec3(0.0));
    vec3 headroom = max(vec3(0.06), 1.0 - prev * 0.36);
    vec3 res = prev + splat * uSplatValue * headroom;
    res = clamp(res, vec3(0.0), vec3(${MAX_DYE_CHANNEL.toFixed(1)}));
    fragColor = vec4(res, 1.0);
  }
}`;

const FS_CURL = `#version 300 es
precision highp float;
precision highp sampler2D;
in vec2 vUv;
uniform sampler2D uVelocity;
uniform vec2 uTexelSize;
out vec4 fragColor;
void main() {
  float L = texture(uVelocity, vUv - vec2(uTexelSize.x, 0.0)).y;
  float R = texture(uVelocity, vUv + vec2(uTexelSize.x, 0.0)).y;
  float B = texture(uVelocity, vUv - vec2(0.0, uTexelSize.y)).x;
  float T = texture(uVelocity, vUv + vec2(0.0, uTexelSize.y)).x;
  float vorticity = 0.5 * ((R - L) - (T - B));
  fragColor = vec4(vorticity, 0.0, 0.0, 1.0);
}`;

const FS_VORTICITY = `#version 300 es
precision highp float;
precision highp sampler2D;
in vec2 vUv;
uniform sampler2D uVelocity;
uniform sampler2D uCurl;
uniform vec2 uTexelSize;
uniform float uCurlStrength;
uniform float uDt;
uniform float uMaxSpeed;
out vec4 fragColor;
void main() {
  float L = texture(uCurl, vUv - vec2(uTexelSize.x, 0.0)).x;
  float R = texture(uCurl, vUv + vec2(uTexelSize.x, 0.0)).x;
  float B = texture(uCurl, vUv - vec2(0.0, uTexelSize.y)).x;
  float T = texture(uCurl, vUv + vec2(0.0, uTexelSize.y)).x;
  float C = texture(uCurl, vUv).x;
  vec2 force = 0.5 * vec2(abs(T) - abs(B), abs(L) - abs(R));
  force /= length(force) + 0.0001;
  force *= (uCurlStrength * 0.65) * C;
  vec2 vel = texture(uVelocity, vUv).xy + force * uDt;
  float spd = length(vel);
  if (spd > uMaxSpeed && spd > 0.0001) {
    vel *= (uMaxSpeed / spd);
  }
  fragColor = vec4(vel, 0.0, 1.0);
}`;

const FS_DIVERGENCE = `#version 300 es
precision highp float;
precision highp sampler2D;
in vec2 vUv;
uniform sampler2D uVelocity;
uniform vec2 uTexelSize;
out vec4 fragColor;
void main() {
  vec2 C = texture(uVelocity, vUv).xy;
  float L = texture(uVelocity, vUv - vec2(uTexelSize.x, 0.0)).x;
  float R = texture(uVelocity, vUv + vec2(uTexelSize.x, 0.0)).x;
  float B = texture(uVelocity, vUv - vec2(0.0, uTexelSize.y)).y;
  float T = texture(uVelocity, vUv + vec2(0.0, uTexelSize.y)).y;
  if (vUv.x - uTexelSize.x < 0.0) L = -C.x;
  if (vUv.x + uTexelSize.x > 1.0) R = -C.x;
  if (vUv.y - uTexelSize.y < 0.0) B = -C.y;
  if (vUv.y + uTexelSize.y > 1.0) T = -C.y;
  float div = 0.5 * ((R - L) + (T - B));
  fragColor = vec4(div, 0.0, 0.0, 1.0);
}`;

const FS_PRESSURE = `#version 300 es
precision highp float;
precision highp sampler2D;
in vec2 vUv;
uniform sampler2D uPressure;
uniform sampler2D uDivergence;
uniform vec2 uTexelSize;
out vec4 fragColor;
void main() {
  float L = texture(uPressure, vUv - vec2(uTexelSize.x, 0.0)).x;
  float R = texture(uPressure, vUv + vec2(uTexelSize.x, 0.0)).x;
  float B = texture(uPressure, vUv - vec2(0.0, uTexelSize.y)).x;
  float T = texture(uPressure, vUv + vec2(0.0, uTexelSize.y)).x;
  float div = texture(uDivergence, vUv).x;
  float p = (L + R + B + T - div) * 0.25;
  fragColor = vec4(p, 0.0, 0.0, 1.0);
}`;

const FS_GRADIENT_SUBTRACT = `#version 300 es
precision highp float;
precision highp sampler2D;
in vec2 vUv;
uniform sampler2D uPressure;
uniform sampler2D uVelocity;
uniform vec2 uTexelSize;
out vec4 fragColor;
void main() {
  float L = texture(uPressure, vUv - vec2(uTexelSize.x, 0.0)).x;
  float R = texture(uPressure, vUv + vec2(uTexelSize.x, 0.0)).x;
  float B = texture(uPressure, vUv - vec2(0.0, uTexelSize.y)).x;
  float T = texture(uPressure, vUv + vec2(0.0, uTexelSize.y)).x;
  vec2 vel = texture(uVelocity, vUv).xy;
  vel -= 0.5 * vec2(R - L, T - B);
  fragColor = vec4(vel, 0.0, 1.0);
}`;

const FS_ADVECTION = `#version 300 es
precision highp float;
precision highp sampler2D;
in vec2 vUv;
uniform sampler2D uVelocity;
uniform sampler2D uSource;
uniform vec2 uVelTexelSize;
uniform vec2 uSourceTexelSize;
uniform float uDt;
uniform float uDissipation;
uniform float uDiffusionAlpha;
uniform float uIsVelocity;
out vec4 fragColor;
void main() {
  vec2 vel = texture(uVelocity, vUv).xy;
  vec2 coord = clamp(vUv - uDt * vel * uVelTexelSize, vec2(0.0), vec2(1.0));
  vec3 result = texture(uSource, coord).rgb;
  if (uDiffusionAlpha > 0.0001) {
    vec3 sL = texture(uSource, coord - vec2(uSourceTexelSize.x, 0.0)).rgb;
    vec3 sR = texture(uSource, coord + vec2(uSourceTexelSize.x, 0.0)).rgb;
    vec3 sB = texture(uSource, coord - vec2(0.0, uSourceTexelSize.y)).rgb;
    vec3 sT = texture(uSource, coord + vec2(0.0, uSourceTexelSize.y)).rgb;
    result += uDiffusionAlpha * (sL + sR + sB + sT - 4.0 * result);
  }
  float decay = exp(-max(uDissipation, 0.0) * uDt);
  result *= decay;
  if (uIsVelocity < 0.5) {
    result = max(result, vec3(0.0));
  }
  fragColor = vec4(result, 1.0);
}`;

const FS_BLOOM_PREFILTER = `#version 300 es
precision highp float;
precision highp sampler2D;
in vec2 vUv;
uniform sampler2D uTexture;
uniform float uThreshold;
uniform float uKnee;
out vec4 fragColor;
void main() {
  vec3 c = max(texture(uTexture, vUv).rgb, vec3(0.0));
  float br = max(c.r, max(c.g, c.b));
  float rq = clamp(br - uThreshold + uKnee, 0.0, 2.0 * uKnee);
  rq = (rq * rq) / max(4.0 * uKnee, 0.0001);
  float weight = max(rq, br - uThreshold) / max(br, 0.0001);
  fragColor = vec4(c * max(weight, 0.0), 1.0);
}`;

const FS_BLUR = `#version 300 es
precision highp float;
precision highp sampler2D;
in vec2 vUv;
uniform sampler2D uTexture;
uniform vec2 uDirection;
out vec4 fragColor;
void main() {
  vec3 sum = texture(uTexture, vUv).rgb * 0.2270270;
  vec2 d1 = uDirection * 1.25;
  vec2 d2 = uDirection * 2.50;
  vec2 d3 = uDirection * 3.75;
  vec2 d4 = uDirection * 5.00;
  sum += (texture(uTexture, vUv + d1).rgb + texture(uTexture, vUv - d1).rgb) * 0.1945946;
  sum += (texture(uTexture, vUv + d2).rgb + texture(uTexture, vUv - d2).rgb) * 0.1216216;
  sum += (texture(uTexture, vUv + d3).rgb + texture(uTexture, vUv - d3).rgb) * 0.0540540;
  sum += (texture(uTexture, vUv + d4).rgb + texture(uTexture, vUv - d4).rgb) * 0.0162162;
  fragColor = vec4(max(sum, vec3(0.0)), 1.0);
}`;

const FS_DISPLAY = `#version 300 es
precision highp float;
precision highp sampler2D;
in vec2 vUv;
uniform sampler2D uDyeTex;
uniform sampler2D uVelocityTex;
uniform sampler2D uBloomQuarter;
uniform sampler2D uBloomEighth;
uniform vec3 uBgTopRgb;
uniform vec3 uBgBotRgb;
uniform float uBloomIntensity;
uniform float uCaustics;
uniform float uHeatGlow;
uniform float uTime;
uniform float uAspect;
out vec4 fragColor;

float hash21(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float noise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
  for (int i = 0; i < 4; i++) {
    v += a * noise2(p);
    p = rot * p * 2.03 + vec2(17.1, 31.7);
    a *= 0.5;
  }
  return v;
}

void main() {
  vec2 aspectUv = vec2(vUv.x * uAspect, vUv.y);
  vec2 vel = texture(uVelocityTex, vUv).xy;
  vec3 dye = max(texture(uDyeTex, vUv).rgb, vec3(0.0));
  vec3 b4 = max(texture(uBloomQuarter, vUv).rgb, vec3(0.0));
  vec3 b8 = max(texture(uBloomEighth, vUv).rgb, vec3(0.0));

  vec2 centered = (vUv - vec2(0.5, 0.52)) * vec2(max(uAspect, 1.0), max(1.0 / max(uAspect, 0.1), 1.0));
  float radialDist = length(centered);

  vec3 bg = mix(uBgBotRgb, uBgTopRgb, smoothstep(0.0, 1.0, vUv.y));
  float stageGlow = exp(-dot(centered, centered) * 2.4);
  bg += mix(uBgBotRgb, uBgTopRgb, 0.65) * stageGlow * 0.45;

  // 深藍の霧: 水面光条(コースティクス)
  if (uCaustics > 0.5) {
    vec2 refracted = aspectUv + vel * 0.00022;
    float ray1 = sin(refracted.x * 7.5 + refracted.y * 2.8 - uTime * 0.65 + fbm(refracted * 2.6 + uTime * 0.18) * 3.0);
    float ray2 = sin(refracted.x * 12.0 + refracted.y * 4.2 - uTime * 0.92 + fbm(refracted * 3.8 - uTime * 0.14) * 2.6);
    float shafts = pow(clamp(ray1 * 0.5 + 0.5, 0.0, 1.0), 4.0) * 0.65 +
                   pow(clamp(ray2 * 0.5 + 0.5, 0.0, 1.0), 6.0) * 0.45;
    float depthFade = smoothstep(0.04, 0.95, vUv.y) * (0.45 + 0.55 * exp(-pow(vUv.x - 0.5, 2.0) * 2.6));
    float causticFine = pow(clamp(1.0 - abs(noise2(refracted * 9.5 + vec2(uTime * 0.28, -uTime * 0.22)) * 2.0 - 1.0), 0.0, 1.0), 3.0);
    vec3 causticCol = vec3(0.16, 0.56, 0.92) * shafts * depthFade * 0.24 +
                      vec3(0.32, 0.78, 1.00) * causticFine * depthFade * 0.10;
    bg += causticCol;
  }

  // 紅蓮の炎: 下部からの熱揺らぎ・残り火グロウ
  if (uHeatGlow > 0.5) {
    vec2 heatUv = aspectUv + vel * 0.00018;
    float shimmer = fbm(vec2(heatUv.x * 4.2, heatUv.y * 3.0 - uTime * 0.45));
    float rising = pow(clamp(1.0 - vUv.y, 0.0, 1.0), 2.15);
    float pulse = 0.85 + 0.15 * sin(uTime * 1.45 + shimmer * 3.2);
    float xFocus = 0.55 + 0.45 * exp(-pow(vUv.x - 0.5, 2.0) * 3.2);
    vec3 ember = mix(vec3(0.75, 0.12, 0.03), vec3(1.0, 0.46, 0.08), shimmer * rising);
    bg += ember * rising * (0.38 + 0.48 * shimmer) * pulse * xFocus;
  }

  // 色料 + 1/4・1/8 マルチパスブルーム合成
  vec3 bloom = (b4 * 0.64 + b8 * 0.50) * max(uBloomIntensity, 0.0);
  vec3 coreDye = dye / (1.0 + 0.22 * max(dye - 0.4, 0.0));
  vec3 color = bg + coreDye * 1.08 + bloom;

  // フィルミックなハイライト抑え
  color = color / (1.0 + 0.24 * max(color - 0.75, 0.0));

  // 微細な周辺減光(ビネット)
  float vignette = 1.0 - 0.34 * pow(clamp(radialDist * 0.92, 0.0, 1.2), 2.0);
  color *= clamp(vignette, 0.45, 1.0);

  // 暗部階調のバンディング抑制ディザ
  float dither = (hash21(gl_FragCoord.xy + fract(uTime) * 100.0) - 0.5) / 255.0;
  color = clamp(color + dither, 0.0, 1.0);
  fragColor = vec4(color, 1.0);
}`;

/* ---------------- WebGL2 ヘルパー・フォーマット検証 ---------------- */

interface CompiledProgram {
  program: WebGLProgram;
  uniforms: Record<string, WebGLUniformLocation | null>;
}

interface TextureFormatSpec {
  internalFormat: number;
  format: number;
  type: number;
}

interface FloatFormatSet {
  rgba: TextureFormatSpec;
  rg: TextureFormatSpec;
  r: TextureFormatSpec;
  linearFilter: boolean;
}

interface FBO {
  texture: WebGLTexture;
  fbo: WebGLFramebuffer;
  width: number;
  height: number;
  texelSizeX: number;
  texelSizeY: number;
  attach(unit: number): number;
}

interface DoubleFBO {
  width: number;
  height: number;
  texelSizeX: number;
  texelSizeY: number;
  read: FBO;
  write: FBO;
  swap(): void;
}

function createShader(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

function createProgram(
  gl: WebGL2RenderingContext,
  vsSource: string,
  fsSource: string,
): CompiledProgram | null {
  const vs = createShader(gl, gl.VERTEX_SHADER, vsSource);
  const fs = createShader(gl, gl.FRAGMENT_SHADER, fsSource);
  if (!vs || !fs) {
    if (vs) gl.deleteShader(vs);
    if (fs) gl.deleteShader(fs);
    return null;
  }
  const program = gl.createProgram();
  if (!program) {
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    return null;
  }
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.bindAttribLocation(program, 0, 'aPosition');
  gl.linkProgram(program);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    return null;
  }
  const uniforms: Record<string, WebGLUniformLocation | null> = {};
  const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS) as number;
  for (let i = 0; i < count; i++) {
    const info = gl.getActiveUniform(program, i);
    if (info && info.name) {
      uniforms[info.name] = gl.getUniformLocation(program, info.name);
    }
  }
  return { program, uniforms };
}

function isRenderableFormat(
  gl: WebGL2RenderingContext,
  internalFormat: number,
  format: number,
  type: number,
): boolean {
  const tex = gl.createTexture();
  const fbo = gl.createFramebuffer();
  if (!tex || !fbo) {
    if (tex) gl.deleteTexture(tex);
    if (fbo) gl.deleteFramebuffer(fbo);
    return false;
  }
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, 8, 8, 0, format, type, null);

  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);

  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.bindTexture(gl.TEXTURE_2D, null);
  gl.deleteFramebuffer(fbo);
  gl.deleteTexture(tex);
  return status === gl.FRAMEBUFFER_COMPLETE;
}

function selectFloatFormats(gl: WebGL2RenderingContext): FloatFormatSet | null {
  const extColorFloat = gl.getExtension('EXT_color_buffer_float');
  const extColorHalf = gl.getExtension('EXT_color_buffer_half_float');
  const extFloatLinear = gl.getExtension('OES_texture_float_linear');
  gl.getExtension('OES_texture_half_float_linear');

  if (!extColorFloat && !extColorHalf) return null;

  const halfType = gl.HALF_FLOAT;
  if (isRenderableFormat(gl, gl.RGBA16F, gl.RGBA, halfType)) {
    const rgFmt = isRenderableFormat(gl, gl.RG16F, gl.RG, halfType)
      ? { internalFormat: gl.RG16F, format: gl.RG, type: halfType }
      : { internalFormat: gl.RGBA16F, format: gl.RGBA, type: halfType };
    const rFmt = isRenderableFormat(gl, gl.R16F, gl.RED, halfType)
      ? { internalFormat: gl.R16F, format: gl.RED, type: halfType }
      : { internalFormat: gl.RGBA16F, format: gl.RGBA, type: halfType };
    return {
      rgba: { internalFormat: gl.RGBA16F, format: gl.RGBA, type: halfType },
      rg: rgFmt,
      r: rFmt,
      linearFilter: true,
    };
  }

  if (extColorFloat && extFloatLinear && isRenderableFormat(gl, gl.RGBA32F, gl.RGBA, gl.FLOAT)) {
    const rgba = { internalFormat: gl.RGBA32F, format: gl.RGBA, type: gl.FLOAT };
    return { rgba, rg: rgba, r: rgba, linearFilter: true };
  }

  return null;
}

function probeWebGL2FloatSupport(): boolean {
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') {
    return false;
  }
  let tempCanvas: HTMLCanvasElement | null = null;
  let gl: WebGL2RenderingContext | null = null;
  try {
    tempCanvas = document.createElement('canvas');
    tempCanvas.width = 16;
    tempCanvas.height = 16;
    gl = tempCanvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: false,
    });
    if (!gl) return false;
    if (!selectFloatFormats(gl)) return false;
    const testProg = createProgram(gl, VS_BASE, FS_DISPLAY);
    if (!testProg) return false;
    gl.deleteProgram(testProg.program);
    return true;
  } catch {
    return false;
  } finally {
    if (gl) {
      try {
        gl.getExtension('WEBGL_lose_context')?.loseContext();
      } catch {
        // 解放時の例外は無視する
      }
    }
    if (tempCanvas) {
      tempCanvas.width = 0;
      tempCanvas.height = 0;
    }
  }
}

/* ---------------- 内蔵 Canvas2D フォールバックエンジン ---------------- */

interface ResolvedRenderConfig {
  bgTopRgb: Rgb01;
  bgBotRgb: Rgb01;
  bloomIntensity: number;
  caustics: boolean;
  heatGlow: boolean;
}

class Canvas2DFluidBackend {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D | null = null;
  private gridW = 48;
  private gridH = 36;
  private width = 800;
  private height = 600;

  private vx = new Float32Array(0);
  private vy = new Float32Array(0);
  private vx0 = new Float32Array(0);
  private vy0 = new Float32Array(0);
  private div = new Float32Array(0);
  private p = new Float32Array(0);
  private p0 = new Float32Array(0);
  private dyeR = new Float32Array(0);
  private dyeG = new Float32Array(0);
  private dyeB = new Float32Array(0);
  private dyeR0 = new Float32Array(0);
  private dyeG0 = new Float32Array(0);
  private dyeB0 = new Float32Array(0);
  private curlBuf = new Float32Array(0);

  private offCanvas: HTMLCanvasElement | null = null;
  private offCtx: CanvasRenderingContext2D | null = null;
  private offImg: ImageData | null = null;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
  }

  init(width: number, height: number): boolean {
    if (typeof this.canvas.getContext !== 'function') return false;
    this.ctx = this.canvas.getContext('2d', { alpha: false }) ?? this.canvas.getContext('2d');
    if (!this.ctx) return false;
    this.resize(width, height);
    return true;
  }

  resize(width: number, height: number): void {
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    const aspect = this.width / this.height;
    const gw = aspect >= 1 ? clamp(Math.round(44 * aspect), 24, 92) : 44;
    const gh = aspect >= 1 ? 44 : clamp(Math.round(44 / aspect), 24, 92);

    if (this.vx.length > 0 && gw === this.gridW && gh === this.gridH) {
      return;
    }

    this.gridW = gw;
    this.gridH = gh;
    const n = gw * gh;
    this.vx = new Float32Array(n);
    this.vy = new Float32Array(n);
    this.vx0 = new Float32Array(n);
    this.vy0 = new Float32Array(n);
    this.div = new Float32Array(n);
    this.p = new Float32Array(n);
    this.p0 = new Float32Array(n);
    this.dyeR = new Float32Array(n);
    this.dyeG = new Float32Array(n);
    this.dyeB = new Float32Array(n);
    this.dyeR0 = new Float32Array(n);
    this.dyeG0 = new Float32Array(n);
    this.dyeB0 = new Float32Array(n);
    this.curlBuf = new Float32Array(n);

    this.offCanvas = null;
    this.offCtx = null;
    this.offImg = null;
    if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
      try {
        this.offCanvas = document.createElement('canvas');
        this.offCanvas.width = gw;
        this.offCanvas.height = gh;
        this.offCtx = this.offCanvas.getContext('2d');
        if (this.offCtx && typeof this.offCtx.createImageData === 'function') {
          this.offImg = this.offCtx.createImageData(gw, gh);
        }
      } catch {
        this.offCanvas = null;
        this.offCtx = null;
        this.offImg = null;
      }
    }
  }

  clear(): void {
    this.vx.fill(0);
    this.vy.fill(0);
    this.vx0.fill(0);
    this.vy0.fill(0);
    this.div.fill(0);
    this.p.fill(0);
    this.p0.fill(0);
    this.dyeR.fill(0);
    this.dyeG.fill(0);
    this.dyeB.fill(0);
    this.dyeR0.fill(0);
    this.dyeG0.fill(0);
    this.dyeB0.fill(0);
    this.curlBuf.fill(0);
  }

  splat(
    nx: number,
    ny: number,
    vxPx: number,
    vyPx: number,
    r: number,
    g: number,
    b: number,
    radiusNorm: number,
    intensity: number,
  ): void {
    if (this.vx.length === 0) return;
    const w = this.gridW;
    const h = this.gridH;
    const cx = nx * w;
    const cy = ny * h;
    const refGrid = Math.min(w, h);
    const rad = Math.max(1.2, radiusNorm * refGrid * 1.45);
    const invR2 = 1.0 / (rad * rad);

    const velGain = 0.55 * clamp(intensity, 0.05, 1.8);
    const vxGrid = (vxPx / Math.max(1, this.width)) * w * velGain;
    const vyGrid = (vyPx / Math.max(1, this.height)) * h * velGain;
    const dyeGain = 0.68 * intensity;

    const x0 = Math.max(0, Math.floor(cx - rad * 2.5));
    const x1 = Math.min(w - 1, Math.ceil(cx + rad * 2.5));
    const y0 = Math.max(0, Math.floor(cy - rad * 2.5));
    const y1 = Math.min(h - 1, Math.ceil(cy + rad * 2.5));

    for (let y = y0; y <= y1; y++) {
      const dy = y - cy;
      for (let x = x0; x <= x1; x++) {
        const dx = x - cx;
        const weight = Math.exp(-(dx * dx + dy * dy) * invR2);
        if (weight < 0.002) continue;
        const idx = y * w + x;
        let nvx = this.vx[idx] + vxGrid * weight;
        let nvy = this.vy[idx] + vyGrid * weight;
        const spd = Math.hypot(nvx, nvy);
        if (spd > 120) {
          const s = 120 / spd;
          nvx *= s;
          nvy *= s;
        }
        this.vx[idx] = nvx;
        this.vy[idx] = nvy;

        const hrR = Math.max(0.06, 1.0 - this.dyeR[idx] * 0.36);
        const hrG = Math.max(0.06, 1.0 - this.dyeG[idx] * 0.36);
        const hrB = Math.max(0.06, 1.0 - this.dyeB[idx] * 0.36);
        this.dyeR[idx] = clamp(this.dyeR[idx] + weight * r * dyeGain * hrR, 0, MAX_DYE_CHANNEL);
        this.dyeG[idx] = clamp(this.dyeG[idx] + weight * g * dyeGain * hrG, 0, MAX_DYE_CHANNEL);
        this.dyeB[idx] = clamp(this.dyeB[idx] + weight * b * dyeGain * hrB, 0, MAX_DYE_CHANNEL);
      }
    }
  }

  private sampleBilinear(arr: Float32Array, x: number, y: number): number {
    const w = this.gridW;
    const h = this.gridH;
    const cx = clamp(x, 0, w - 1.0001);
    const cy = clamp(y, 0, h - 1.0001);
    const x0 = Math.floor(cx);
    const y0 = Math.floor(cy);
    const x1 = Math.min(w - 1, x0 + 1);
    const y1 = Math.min(h - 1, y0 + 1);
    const tx = cx - x0;
    const ty = cy - y0;
    const i00 = y0 * w + x0;
    const i10 = y0 * w + x1;
    const i01 = y1 * w + x0;
    const i11 = y1 * w + x1;
    const a = arr[i00] + (arr[i10] - arr[i00]) * tx;
    const b = arr[i01] + (arr[i11] - arr[i01]) * tx;
    return a + (b - a) * ty;
  }

  step(dt: number, settings: FluidSettings): void {
    if (this.vx.length === 0 || dt <= 0) return;
    const w = this.gridW;
    const h = this.gridH;

    // 1. Curl & Vorticity Confinement
    for (let y = 0; y < h; y++) {
      const yU = y > 0 ? y - 1 : 0;
      const yD = y < h - 1 ? y + 1 : h - 1;
      for (let x = 0; x < w; x++) {
        const xL = x > 0 ? x - 1 : 0;
        const xR = x < w - 1 ? x + 1 : w - 1;
        const idx = y * w + x;
        this.curlBuf[idx] =
          0.5 * (this.vy[y * w + xR] - this.vy[y * w + xL] - (this.vx[yD * w + x] - this.vx[yU * w + x]));
      }
    }
    const curlGain = settings.curl * 0.55 * dt;
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const idx = y * w + x;
        const cL = Math.abs(this.curlBuf[idx - 1]);
        const cR = Math.abs(this.curlBuf[idx + 1]);
        const cU = Math.abs(this.curlBuf[idx - w]);
        const cD = Math.abs(this.curlBuf[idx + w]);
        let fx = 0.5 * (cU - cD);
        let fy = 0.5 * (cR - cL);
        const len = Math.hypot(fx, fy) + 0.0001;
        fx = (fx / len) * this.curlBuf[idx] * curlGain;
        fy = (fy / len) * this.curlBuf[idx] * curlGain;
        this.vx[idx] = clamp(this.vx[idx] + fx, -120, 120);
        this.vy[idx] = clamp(this.vy[idx] + fy, -120, 120);
      }
    }

    // 2. Divergence & Pressure Jacobi (10回) & Gradient Subtract
    for (let y = 0; y < h; y++) {
      const yU = y > 0 ? y - 1 : 0;
      const yD = y < h - 1 ? y + 1 : h - 1;
      for (let x = 0; x < w; x++) {
        const xL = x > 0 ? x - 1 : 0;
        const xR = x < w - 1 ? x + 1 : w - 1;
        const idx = y * w + x;
        const L = x === 0 ? -this.vx[idx] : this.vx[y * w + xL];
        const R = x === w - 1 ? -this.vx[idx] : this.vx[y * w + xR];
        const U = y === 0 ? -this.vy[idx] : this.vy[yU * w + x];
        const D = y === h - 1 ? -this.vy[idx] : this.vy[yD * w + x];
        this.div[idx] = 0.5 * (R - L + (D - U));
        this.p[idx] *= 0.75;
      }
    }
    for (let it = 0; it < 10; it++) {
      for (let y = 0; y < h; y++) {
        const yU = y > 0 ? y - 1 : 0;
        const yD = y < h - 1 ? y + 1 : h - 1;
        for (let x = 0; x < w; x++) {
          const xL = x > 0 ? x - 1 : 0;
          const xR = x < w - 1 ? x + 1 : w - 1;
          const idx = y * w + x;
          this.p0[idx] =
            0.25 *
            (this.p[y * w + xL] +
              this.p[y * w + xR] +
              this.p[yU * w + x] +
              this.p[yD * w + x] -
              this.div[idx]);
        }
      }
      const tmp = this.p;
      this.p = this.p0;
      this.p0 = tmp;
    }
    for (let y = 0; y < h; y++) {
      const yU = y > 0 ? y - 1 : 0;
      const yD = y < h - 1 ? y + 1 : h - 1;
      for (let x = 0; x < w; x++) {
        const xL = x > 0 ? x - 1 : 0;
        const xR = x < w - 1 ? x + 1 : w - 1;
        const idx = y * w + x;
        this.vx[idx] -= 0.5 * (this.p[y * w + xR] - this.p[y * w + xL]);
        this.vy[idx] -= 0.5 * (this.p[yD * w + x] - this.p[yU * w + x]);
      }
    }

    // 3. Advection & Dissipation
    const velDecay = Math.exp(-(0.38 + settings.viscosity * 2.2) * dt);
    const dyeDecay = Math.exp(-Math.max(0, settings.dyeDissipation) * dt);

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const idx = y * w + x;
        const sx = x - this.vx[idx] * dt;
        const sy = y - this.vy[idx] * dt;
        this.vx0[idx] = this.sampleBilinear(this.vx, sx, sy) * velDecay;
        this.vy0[idx] = this.sampleBilinear(this.vy, sx, sy) * velDecay;
        this.dyeR0[idx] = Math.max(0, this.sampleBilinear(this.dyeR, sx, sy) * dyeDecay);
        this.dyeG0[idx] = Math.max(0, this.sampleBilinear(this.dyeG, sx, sy) * dyeDecay);
        this.dyeB0[idx] = Math.max(0, this.sampleBilinear(this.dyeB, sx, sy) * dyeDecay);
      }
    }

    let tmp = this.vx;
    this.vx = this.vx0;
    this.vx0 = tmp;
    tmp = this.vy;
    this.vy = this.vy0;
    this.vy0 = tmp;
    tmp = this.dyeR;
    this.dyeR = this.dyeR0;
    this.dyeR0 = tmp;
    tmp = this.dyeG;
    this.dyeG = this.dyeG0;
    this.dyeG0 = tmp;
    tmp = this.dyeB;
    this.dyeB = this.dyeB0;
    this.dyeB0 = tmp;
  }

  render(timeSec: number, cfg: ResolvedRenderConfig): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const cw = this.canvas.width || this.width;
    const ch = this.canvas.height || this.height;

    if (typeof ctx.createLinearGradient === 'function') {
      const grad = ctx.createLinearGradient(0, 0, 0, ch);
      grad.addColorStop(0, rgb01ToCss(cfg.bgTopRgb));
      grad.addColorStop(1, rgb01ToCss(cfg.bgBotRgb));
      ctx.fillStyle = grad;
    } else {
      ctx.fillStyle = rgb01ToCss(cfg.bgTopRgb);
    }
    ctx.fillRect(0, 0, cw, ch);

    if (cfg.caustics && typeof ctx.createLinearGradient === 'function') {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 5; i++) {
        const x0 = cw * (0.15 + i * 0.18 + 0.05 * Math.sin(timeSec * 0.5 + i * 1.4));
        const g = ctx.createLinearGradient(x0, 0, x0 + cw * 0.14, ch * 0.9);
        g.addColorStop(0, 'rgba(72,185,255,0.10)');
        g.addColorStop(1, 'rgba(20,80,160,0.0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(x0 - cw * 0.05, 0);
        ctx.lineTo(x0 + cw * 0.06, 0);
        ctx.lineTo(x0 + cw * 0.22, ch);
        ctx.lineTo(x0 + cw * 0.02, ch);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }

    if (cfg.heatGlow && typeof ctx.createRadialGradient === 'function') {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const pulse = 0.26 + 0.06 * Math.sin(timeSec * 1.5);
      const rg = ctx.createRadialGradient(
        cw * 0.5,
        ch * 1.05,
        ch * 0.05,
        cw * 0.5,
        ch * 0.95,
        Math.max(cw, ch) * 0.65,
      );
      rg.addColorStop(0, `rgba(255,95,25,${pulse.toFixed(3)})`);
      rg.addColorStop(0.5, 'rgba(180,30,12,0.12)');
      rg.addColorStop(1, 'rgba(80,10,5,0)');
      ctx.fillStyle = rg;
      ctx.fillRect(0, 0, cw, ch);
      ctx.restore();
    }

    if (this.offImg && this.offCtx && this.offCanvas) {
      const data = this.offImg.data;
      const len = this.gridW * this.gridH;
      for (let i = 0; i < len; i++) {
        const p = i * 4;
        data[p] = Math.round(clamp(this.dyeR[i], 0, 1.4) * 195);
        data[p + 1] = Math.round(clamp(this.dyeG[i], 0, 1.4) * 195);
        data[p + 2] = Math.round(clamp(this.dyeB[i], 0, 1.4) * 195);
        data[p + 3] = 255;
      }
      this.offCtx.putImageData(this.offImg, 0, 0);

      ctx.save();
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.globalCompositeOperation = 'lighter';
      ctx.drawImage(this.offCanvas, 0, 0, cw, ch);
      if (cfg.bloomIntensity > 0.05) {
        ctx.globalAlpha = clamp(cfg.bloomIntensity * 0.48, 0, 0.78);
        ctx.drawImage(this.offCanvas, -cw * 0.014, -ch * 0.014, cw * 1.028, ch * 1.028);
      }
      ctx.restore();
    }

    // 周辺減光(ビネット)
    if (typeof ctx.createRadialGradient === 'function') {
      ctx.save();
      const vig = ctx.createRadialGradient(
        cw * 0.5,
        ch * 0.48,
        Math.min(cw, ch) * 0.28,
        cw * 0.5,
        ch * 0.5,
        Math.max(cw, ch) * 0.75,
      );
      vig.addColorStop(0, 'rgba(0,0,0,0)');
      vig.addColorStop(1, 'rgba(0,0,0,0.42)');
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, cw, ch);
      ctx.restore();
    }
  }
}

/* ---------------- メイン FluidSimulation クラス ---------------- */

interface FluidPrograms {
  clear: CompiledProgram;
  copy: CompiledProgram;
  splat: CompiledProgram;
  curl: CompiledProgram;
  vorticity: CompiledProgram;
  divergence: CompiledProgram;
  pressure: CompiledProgram;
  gradientSubtract: CompiledProgram;
  advection: CompiledProgram;
  bloomPrefilter: CompiledProgram;
  blur: CompiledProgram;
  display: CompiledProgram;
}

interface FluidFBOs {
  velocity: DoubleFBO;
  dye: DoubleFBO;
  divergence: FBO;
  curl: FBO;
  pressure: DoubleFBO;
  bloomQuarter: FBO;
  bloomQuarterTemp: FBO;
  bloomEighth: FBO;
  bloomEighthTemp: FBO;
}

export class FluidSimulation {
  private canvas: HTMLCanvasElement | null;
  private gl: WebGL2RenderingContext | null = null;
  private backend: 'WebGL2 GPU' | 'Canvas2D' | null = null;
  private c2d: Canvas2DFluidBackend | null = null;
  private initialized = false;
  private contextLost = false;

  private width = 800;
  private height = 600;
  private simWidth = 256;
  private simHeight = 192;

  private settings: FluidSettings = {
    dyeDissipation: FLUID_THEMES.gold.defaultDissipation,
    curl: FLUID_THEMES.gold.defaultCurl,
    bloomIntensity: FLUID_THEMES.gold.defaultBloom,
    viscosity: 0.15,
  };

  private formats: FloatFormatSet | null = null;
  private vao: WebGLVertexArrayObject | null = null;
  private vbo: WebGLBuffer | null = null;
  private programs: FluidPrograms | null = null;
  private fbos: FluidFBOs | null = null;

  private onContextLost: ((e: Event) => void) | null = null;
  private onContextRestored: (() => void) | null = null;

  constructor(canvas: HTMLCanvasElement | null) {
    this.canvas = canvas;
    if (canvas) {
      this.width = Math.max(1, canvas.width || 800);
      this.height = Math.max(1, canvas.height || 600);
    }
  }

  init(): boolean {
    if (!this.canvas || typeof this.canvas.getContext !== 'function') {
      return false;
    }
    if (this.initialized && this.backend) {
      return true;
    }

    if (probeWebGL2FloatSupport() && this.initWebGL2()) {
      this.backend = 'WebGL2 GPU';
      this.initialized = true;
      return true;
    }

    const c2d = new Canvas2DFluidBackend(this.canvas);
    if (c2d.init(this.width, this.height)) {
      this.c2d = c2d;
      this.backend = 'Canvas2D';
      this.initialized = true;
      return true;
    }

    return false;
  }

  private initWebGL2(): boolean {
    if (!this.canvas) return false;
    try {
      const gl = this.canvas.getContext('webgl2', {
        alpha: false,
        antialias: false,
        depth: false,
        stencil: false,
        preserveDrawingBuffer: false,
      });
      if (!gl) return false;

      const formats = selectFloatFormats(gl);
      if (!formats) return false;

      this.gl = gl;
      this.formats = formats;

      const vao = gl.createVertexArray();
      const vbo = gl.createBuffer();
      if (!vao || !vbo) {
        if (vao) gl.deleteVertexArray(vao);
        if (vbo) gl.deleteBuffer(vbo);
        return false;
      }
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      gl.bindVertexArray(null);
      this.vao = vao;
      this.vbo = vbo;

      const clear = createProgram(gl, VS_BASE, FS_CLEAR);
      const copy = createProgram(gl, VS_BASE, FS_COPY);
      const splat = createProgram(gl, VS_BASE, FS_SPLAT);
      const curl = createProgram(gl, VS_BASE, FS_CURL);
      const vorticity = createProgram(gl, VS_BASE, FS_VORTICITY);
      const divergence = createProgram(gl, VS_BASE, FS_DIVERGENCE);
      const pressure = createProgram(gl, VS_BASE, FS_PRESSURE);
      const gradientSubtract = createProgram(gl, VS_BASE, FS_GRADIENT_SUBTRACT);
      const advection = createProgram(gl, VS_BASE, FS_ADVECTION);
      const bloomPrefilter = createProgram(gl, VS_BASE, FS_BLOOM_PREFILTER);
      const blur = createProgram(gl, VS_BASE, FS_BLUR);
      const display = createProgram(gl, VS_BASE, FS_DISPLAY);

      if (
        !clear ||
        !copy ||
        !splat ||
        !curl ||
        !vorticity ||
        !divergence ||
        !pressure ||
        !gradientSubtract ||
        !advection ||
        !bloomPrefilter ||
        !blur ||
        !display
      ) {
        for (const prog of [
          clear,
          copy,
          splat,
          curl,
          vorticity,
          divergence,
          pressure,
          gradientSubtract,
          advection,
          bloomPrefilter,
          blur,
          display,
        ]) {
          if (prog) gl.deleteProgram(prog.program);
        }
        this.disposeWebGL2Resources();
        return false;
      }

      this.programs = {
        clear,
        copy,
        splat,
        curl,
        vorticity,
        divergence,
        pressure,
        gradientSubtract,
        advection,
        bloomPrefilter,
        blur,
        display,
      };

      if (!this.buildAllFBOs(false)) {
        this.disposeWebGL2Resources();
        return false;
      }

      this.attachContextListeners();
      return true;
    } catch {
      this.disposeWebGL2Resources();
      return false;
    }
  }

  private attachContextListeners(): void {
    if (!this.canvas || typeof this.canvas.addEventListener !== 'function' || this.onContextLost) {
      return;
    }
    this.onContextLost = (e: Event) => {
      if (typeof e.preventDefault === 'function') e.preventDefault();
      this.contextLost = true;
    };
    this.onContextRestored = () => {
      this.contextLost = false;
      this.programs = null;
      this.fbos = null;
      this.initWebGL2();
    };
    this.canvas.addEventListener('webglcontextlost', this.onContextLost, false);
    this.canvas.addEventListener('webglcontextrestored', this.onContextRestored, false);
  }

  private createFBO(w: number, h: number, fmt: TextureFormatSpec, filter: number): FBO | null {
    const gl = this.gl;
    if (!gl) return null;
    const tex = gl.createTexture();
    const fbo = gl.createFramebuffer();
    if (!tex || !fbo) {
      if (tex) gl.deleteTexture(tex);
      if (fbo) gl.deleteFramebuffer(fbo);
      return null;
    }

    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, fmt.internalFormat, w, h, 0, fmt.format, fmt.type, null);

    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);

    const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    if (status !== gl.FRAMEBUFFER_COMPLETE) {
      gl.deleteFramebuffer(fbo);
      gl.deleteTexture(tex);
      return null;
    }

    return {
      texture: tex,
      fbo,
      width: w,
      height: h,
      texelSizeX: 1.0 / w,
      texelSizeY: 1.0 / h,
      attach(unit: number): number {
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D, tex);
        return unit;
      },
    };
  }

  private createDoubleFBO(
    w: number,
    h: number,
    fmt: TextureFormatSpec,
    filter: number,
  ): DoubleFBO | null {
    let a = this.createFBO(w, h, fmt, filter);
    let b = this.createFBO(w, h, fmt, filter);
    if (!a || !b) {
      if (a) this.deleteFBO(a);
      if (b) this.deleteFBO(b);
      return null;
    }
    return {
      width: w,
      height: h,
      texelSizeX: 1.0 / w,
      texelSizeY: 1.0 / h,
      get read(): FBO {
        return a!;
      },
      set read(v: FBO) {
        a = v;
      },
      get write(): FBO {
        return b!;
      },
      set write(v: FBO) {
        b = v;
      },
      swap(): void {
        const t = a;
        a = b;
        b = t;
      },
    };
  }

  private deleteFBO(target: FBO | DoubleFBO | null | undefined): void {
    if (!target || !this.gl) return;
    if ('read' in target) {
      this.deleteFBO(target.read);
      this.deleteFBO(target.write);
      return;
    }
    this.gl.deleteFramebuffer(target.fbo);
    this.gl.deleteTexture(target.texture);
  }

  private disposeWebGL2Resources(): void {
    const gl = this.gl;
    if (!gl) return;
    if (this.fbos) {
      for (const fbo of Object.values(this.fbos)) {
        this.deleteFBO(fbo as FBO | DoubleFBO);
      }
      this.fbos = null;
    }
    if (this.programs) {
      for (const prog of Object.values(this.programs)) {
        gl.deleteProgram((prog as CompiledProgram).program);
      }
      this.programs = null;
    }
    if (this.vbo) gl.deleteBuffer(this.vbo);
    if (this.vao) gl.deleteVertexArray(this.vao);
    this.vbo = null;
    this.vao = null;
  }

  private computeTargetResolutions(): {
    simW: number;
    simH: number;
    dyeW: number;
    dyeH: number;
    bloom4W: number;
    bloom4H: number;
    bloom8W: number;
    bloom8H: number;
  } {
    const canvasW = Math.max(
      1,
      (this.gl && this.gl.drawingBufferWidth) || (this.canvas && this.canvas.width) || this.width,
    );
    const canvasH = Math.max(
      1,
      (this.gl && this.gl.drawingBufferHeight) || (this.canvas && this.canvas.height) || this.height,
    );
    const aspect = canvasW / canvasH;

    const simW = aspect >= 1 ? clamp(Math.round(SIM_BASE_RES * aspect), 64, 512) : SIM_BASE_RES;
    const simH = aspect >= 1 ? SIM_BASE_RES : clamp(Math.round(SIM_BASE_RES / aspect), 64, 512);

    const shortCanvas = Math.min(canvasW, canvasH);
    const dyeShort = clamp(Math.round(shortCanvas), 320, DYE_MAX_SHORT_SIDE);
    const dyeW = aspect >= 1 ? clamp(Math.round(dyeShort * aspect), 320, 1536) : dyeShort;
    const dyeH = aspect >= 1 ? dyeShort : clamp(Math.round(dyeShort / aspect), 320, 1536);

    return {
      simW,
      simH,
      dyeW,
      dyeH,
      bloom4W: Math.max(16, Math.floor(canvasW / 4)),
      bloom4H: Math.max(16, Math.floor(canvasH / 4)),
      bloom8W: Math.max(8, Math.floor(canvasW / 8)),
      bloom8H: Math.max(8, Math.floor(canvasH / 8)),
    };
  }

  private copyIntoFBO(src: FBO, dst: FBO): void {
    const gl = this.gl;
    if (!gl || !this.programs) return;
    const p = this.programs.copy;
    gl.useProgram(p.program);
    gl.uniform1i(p.uniforms.uTexture, src.attach(0));
    this.blit(dst);
  }

  private buildAllFBOs(preserveContent: boolean): boolean {
    const gl = this.gl;
    const formats = this.formats;
    if (!gl || !formats) return false;

    const res = this.computeTargetResolutions();
    this.simWidth = res.simW;
    this.simHeight = res.simH;

    const oldFbos = this.fbos;
    const filter = formats.linearFilter ? gl.LINEAR : gl.NEAREST;

    const velocity = this.createDoubleFBO(res.simW, res.simH, formats.rg, filter);
    const dye = this.createDoubleFBO(res.dyeW, res.dyeH, formats.rgba, filter);
    const divergence = this.createFBO(res.simW, res.simH, formats.r, gl.NEAREST);
    const curl = this.createFBO(res.simW, res.simH, formats.r, gl.NEAREST);
    const pressure = this.createDoubleFBO(res.simW, res.simH, formats.r, gl.NEAREST);
    const bloomQuarter = this.createFBO(res.bloom4W, res.bloom4H, formats.rgba, filter);
    const bloomQuarterTemp = this.createFBO(res.bloom4W, res.bloom4H, formats.rgba, filter);
    const bloomEighth = this.createFBO(res.bloom8W, res.bloom8H, formats.rgba, filter);
    const bloomEighthTemp = this.createFBO(res.bloom8W, res.bloom8H, formats.rgba, filter);

    if (
      !velocity ||
      !dye ||
      !divergence ||
      !curl ||
      !pressure ||
      !bloomQuarter ||
      !bloomQuarterTemp ||
      !bloomEighth ||
      !bloomEighthTemp
    ) {
      this.deleteFBO(velocity);
      this.deleteFBO(dye);
      this.deleteFBO(divergence);
      this.deleteFBO(curl);
      this.deleteFBO(pressure);
      this.deleteFBO(bloomQuarter);
      this.deleteFBO(bloomQuarterTemp);
      this.deleteFBO(bloomEighth);
      this.deleteFBO(bloomEighthTemp);
      return false;
    }

    const next: FluidFBOs = {
      velocity,
      dye,
      divergence,
      curl,
      pressure,
      bloomQuarter,
      bloomQuarterTemp,
      bloomEighth,
      bloomEighthTemp,
    };

    if (preserveContent && oldFbos) {
      this.copyIntoFBO(oldFbos.velocity.read, next.velocity.read);
      this.copyIntoFBO(oldFbos.dye.read, next.dye.read);
    }

    if (oldFbos) {
      for (const fbo of Object.values(oldFbos)) {
        this.deleteFBO(fbo as FBO | DoubleFBO);
      }
    }
    this.fbos = next;
    return true;
  }

  private blit(target: FBO | null): void {
    const gl = this.gl;
    if (!gl || !this.canvas) return;
    if (!target) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(
        0,
        0,
        gl.drawingBufferWidth || this.canvas.width,
        gl.drawingBufferHeight || this.canvas.height,
      );
    } else {
      gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
      gl.viewport(0, 0, target.width, target.height);
    }
    gl.bindVertexArray(this.vao);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  resize(width: number, height: number): void {
    const w = Math.max(1, Number(width) || 1);
    const h = Math.max(1, Number(height) || 1);
    const dpr =
      typeof window !== 'undefined' ? clamp(window.devicePixelRatio || 1, 1, 1.5) : 1;

    if (this.canvas) {
      const targetW = Math.round(w * dpr);
      const targetH = Math.round(h * dpr);
      if (Math.abs(this.canvas.width - targetW) > 1 || Math.abs(this.canvas.height - targetH) > 1) {
        this.canvas.width = targetW;
        this.canvas.height = targetH;
      }
    }

    this.width = w;
    this.height = h;

    if (this.backend === 'WebGL2 GPU' && this.gl && !this.contextLost) {
      const res = this.computeTargetResolutions();
      if (
        !this.fbos ||
        this.fbos.dye.width !== res.dyeW ||
        this.fbos.dye.height !== res.dyeH ||
        this.fbos.bloomQuarter.width !== res.bloom4W ||
        this.fbos.bloomQuarter.height !== res.bloom4H
      ) {
        this.buildAllFBOs(true);
      }
    } else if (this.backend === 'Canvas2D' && this.c2d) {
      this.c2d.resize(w, h);
    }
  }

  splat(
    nx: number,
    ny: number,
    vxPx: number,
    vyPx: number,
    r: number,
    g: number,
    b: number,
    radiusNorm = 0.025,
    intensity = 1.0,
  ): void {
    if (!this.initialized || this.contextLost) return;
    if (!Number.isFinite(nx) || !Number.isFinite(ny)) return;

    const safeNx = clamp(nx, -0.25, 1.25);
    const safeNy = clamp(ny, -0.25, 1.25);
    const safeVx = Number.isFinite(vxPx) ? vxPx : 0;
    const safeVy = Number.isFinite(vyPx) ? vyPx : 0;
    const safeR = clamp(Number.isFinite(r) ? r : 0, 0, 2.0);
    const safeG = clamp(Number.isFinite(g) ? g : 0, 0, 2.0);
    const safeB = clamp(Number.isFinite(b) ? b : 0, 0, 2.0);
    const safeRadius = clamp(Number.isFinite(radiusNorm) ? radiusNorm : 0.025, 0.002, 0.5);
    const safeIntensity = clamp(Number.isFinite(intensity) ? intensity : 1.0, 0, 5.0);

    if (safeIntensity <= 0.0001) return;

    if (this.backend === 'Canvas2D' && this.c2d) {
      this.c2d.splat(safeNx, safeNy, safeVx, safeVy, safeR, safeG, safeB, safeRadius, safeIntensity);
      return;
    }

    if (this.backend !== 'WebGL2 GPU' || !this.gl || !this.fbos || !this.programs) return;

    const gl = this.gl;
    const prog = this.programs.splat;
    const glX = safeNx;
    const glY = 1.0 - safeNy;

    const refDim = Math.max(1, Math.min(this.width, this.height));
    const aspectX = this.width / refDim;
    const aspectY = this.height / refDim;

    const velScale = 0.55 * clamp(safeIntensity, 0.05, 1.8);
    const vxSim = (safeVx / Math.max(1, this.width)) * this.simWidth * velScale;
    const vySim = (-safeVy / Math.max(1, this.height)) * this.simHeight * velScale;

    gl.disable(gl.BLEND);
    gl.useProgram(prog.program);
    gl.uniform2f(prog.uniforms.uPoint, glX, glY);
    gl.uniform2f(prog.uniforms.uAspectScale, aspectX, aspectY);
    gl.uniform1f(prog.uniforms.uRadius, safeRadius);
    gl.uniform1f(prog.uniforms.uMaxSpeed, MAX_SIM_VEL_TEXELS);

    gl.uniform1i(prog.uniforms.uTarget, this.fbos.velocity.read.attach(0));
    gl.uniform3f(prog.uniforms.uSplatValue, vxSim, vySim, 0.0);
    gl.uniform1f(prog.uniforms.uIsVelocity, 1.0);
    this.blit(this.fbos.velocity.write);
    this.fbos.velocity.swap();

    const dyeGain = 0.65 * safeIntensity;
    gl.uniform1i(prog.uniforms.uTarget, this.fbos.dye.read.attach(0));
    gl.uniform3f(prog.uniforms.uSplatValue, safeR * dyeGain, safeG * dyeGain, safeB * dyeGain);
    gl.uniform1f(prog.uniforms.uIsVelocity, 0.0);
    this.blit(this.fbos.dye.write);
    this.fbos.dye.swap();
  }

  step(dt: number, timeSec = 0): void {
    void timeSec;
    if (!this.initialized || this.contextLost) return;
    if (!Number.isFinite(dt) || dt <= 0) return;
    const safeDt = clamp(dt, 0.0005, 0.033);

    if (this.backend === 'Canvas2D' && this.c2d) {
      this.c2d.step(safeDt, this.settings);
      return;
    }

    if (this.backend !== 'WebGL2 GPU' || !this.gl || !this.fbos || !this.programs) return;

    const gl = this.gl;
    const f = this.fbos;
    const p = this.programs;
    const simTx = f.velocity.texelSizeX;
    const simTy = f.velocity.texelSizeY;

    gl.disable(gl.BLEND);

    // 1. Curl
    gl.useProgram(p.curl.program);
    gl.uniform2f(p.curl.uniforms.uTexelSize, simTx, simTy);
    gl.uniform1i(p.curl.uniforms.uVelocity, f.velocity.read.attach(0));
    this.blit(f.curl);

    // 2. Vorticity Confinement
    gl.useProgram(p.vorticity.program);
    gl.uniform2f(p.vorticity.uniforms.uTexelSize, simTx, simTy);
    gl.uniform1i(p.vorticity.uniforms.uVelocity, f.velocity.read.attach(0));
    gl.uniform1i(p.vorticity.uniforms.uCurl, f.curl.attach(1));
    gl.uniform1f(p.vorticity.uniforms.uCurlStrength, this.settings.curl);
    gl.uniform1f(p.vorticity.uniforms.uDt, safeDt);
    gl.uniform1f(p.vorticity.uniforms.uMaxSpeed, MAX_SIM_VEL_TEXELS);
    this.blit(f.velocity.write);
    f.velocity.swap();

    // 3. Divergence
    gl.useProgram(p.divergence.program);
    gl.uniform2f(p.divergence.uniforms.uTexelSize, simTx, simTy);
    gl.uniform1i(p.divergence.uniforms.uVelocity, f.velocity.read.attach(0));
    this.blit(f.divergence);

    // 4. Pressure Jacobi 反復
    gl.useProgram(p.clear.program);
    gl.uniform1i(p.clear.uniforms.uTexture, f.pressure.read.attach(0));
    gl.uniform1f(p.clear.uniforms.uValue, 0.8);
    this.blit(f.pressure.write);
    f.pressure.swap();

    gl.useProgram(p.pressure.program);
    gl.uniform2f(p.pressure.uniforms.uTexelSize, simTx, simTy);
    gl.uniform1i(p.pressure.uniforms.uDivergence, f.divergence.attach(1));
    for (let i = 0; i < JACOBI_ITERATIONS; i++) {
      gl.uniform1i(p.pressure.uniforms.uPressure, f.pressure.read.attach(0));
      this.blit(f.pressure.write);
      f.pressure.swap();
    }

    // 5. Gradient Subtract
    gl.useProgram(p.gradientSubtract.program);
    gl.uniform2f(p.gradientSubtract.uniforms.uTexelSize, simTx, simTy);
    gl.uniform1i(p.gradientSubtract.uniforms.uPressure, f.pressure.read.attach(0));
    gl.uniform1i(p.gradientSubtract.uniforms.uVelocity, f.velocity.read.attach(1));
    this.blit(f.velocity.write);
    f.velocity.swap();

    // 6. Advection (Velocity → Dye)
    const velDissipation = 0.35 + this.settings.viscosity * 2.2;
    const viscAlpha = clamp(this.settings.viscosity * safeDt * 7.5, 0.0, 0.2);

    gl.useProgram(p.advection.program);
    gl.uniform2f(p.advection.uniforms.uVelTexelSize, simTx, simTy);
    gl.uniform2f(p.advection.uniforms.uSourceTexelSize, simTx, simTy);
    gl.uniform1i(p.advection.uniforms.uVelocity, f.velocity.read.attach(0));
    gl.uniform1i(p.advection.uniforms.uSource, f.velocity.read.attach(1));
    gl.uniform1f(p.advection.uniforms.uDt, safeDt);
    gl.uniform1f(p.advection.uniforms.uDissipation, velDissipation);
    gl.uniform1f(p.advection.uniforms.uDiffusionAlpha, viscAlpha);
    gl.uniform1f(p.advection.uniforms.uIsVelocity, 1.0);
    this.blit(f.velocity.write);
    f.velocity.swap();

    gl.uniform2f(p.advection.uniforms.uSourceTexelSize, f.dye.texelSizeX, f.dye.texelSizeY);
    gl.uniform1i(p.advection.uniforms.uVelocity, f.velocity.read.attach(0));
    gl.uniform1i(p.advection.uniforms.uSource, f.dye.read.attach(1));
    gl.uniform1f(p.advection.uniforms.uDissipation, this.settings.dyeDissipation);
    gl.uniform1f(p.advection.uniforms.uDiffusionAlpha, 0.0);
    gl.uniform1f(p.advection.uniforms.uIsVelocity, 0.0);
    this.blit(f.dye.write);
    f.dye.swap();
  }

  private resolveRenderConfig(options?: FluidRenderOptions): ResolvedRenderConfig {
    const opts = options ?? {};
    const theme = opts.themeId ? FLUID_THEMES[opts.themeId] : FLUID_THEMES.gold;
    const bloomEnabled = opts.bloom !== false;
    const rawBloom =
      opts.bloomIntensity !== undefined && Number.isFinite(opts.bloomIntensity)
        ? opts.bloomIntensity
        : this.settings.bloomIntensity;

    return {
      bgTopRgb: opts.bgTopRgb ?? theme.bgTopRgb,
      bgBotRgb: opts.bgBotRgb ?? theme.bgBotRgb,
      bloomIntensity: bloomEnabled ? clamp(rawBloom, 0, 3.0) : 0.0,
      caustics: opts.caustics !== undefined ? opts.caustics : theme.caustics,
      heatGlow: opts.heatGlow !== undefined ? opts.heatGlow : theme.heatGlow,
    };
  }

  render(timeSec: number, options?: FluidRenderOptions): void {
    if (!this.initialized || this.contextLost) return;
    const safeTime = Number.isFinite(timeSec) ? timeSec : 0;
    const cfg = this.resolveRenderConfig(options);

    if (this.backend === 'Canvas2D' && this.c2d) {
      this.c2d.render(safeTime, cfg);
      return;
    }

    if (this.backend !== 'WebGL2 GPU' || !this.gl || !this.fbos || !this.programs) return;

    const gl = this.gl;
    const f = this.fbos;
    const p = this.programs;
    gl.disable(gl.BLEND);

    if (cfg.bloomIntensity > 0.001) {
      // 1. Prefilter → 1/4 解像度
      gl.useProgram(p.bloomPrefilter.program);
      gl.uniform1i(p.bloomPrefilter.uniforms.uTexture, f.dye.read.attach(0));
      gl.uniform1f(p.bloomPrefilter.uniforms.uThreshold, 0.22);
      gl.uniform1f(p.bloomPrefilter.uniforms.uKnee, 0.35);
      this.blit(f.bloomQuarter);

      // 2. 1/4 解像度 水平・垂直ぼかし
      gl.useProgram(p.blur.program);
      gl.uniform1i(p.blur.uniforms.uTexture, f.bloomQuarter.attach(0));
      gl.uniform2f(p.blur.uniforms.uDirection, f.bloomQuarter.texelSizeX, 0.0);
      this.blit(f.bloomQuarterTemp);

      gl.uniform1i(p.blur.uniforms.uTexture, f.bloomQuarterTemp.attach(0));
      gl.uniform2f(p.blur.uniforms.uDirection, 0.0, f.bloomQuarter.texelSizeY);
      this.blit(f.bloomQuarter);

      // 3. 1/4 → 1/8 ダウンサンプル
      gl.useProgram(p.copy.program);
      gl.uniform1i(p.copy.uniforms.uTexture, f.bloomQuarter.attach(0));
      this.blit(f.bloomEighth);

      // 4. 1/8 解像度 水平・垂直ぼかし
      gl.useProgram(p.blur.program);
      gl.uniform1i(p.blur.uniforms.uTexture, f.bloomEighth.attach(0));
      gl.uniform2f(p.blur.uniforms.uDirection, f.bloomEighth.texelSizeX, 0.0);
      this.blit(f.bloomEighthTemp);

      gl.uniform1i(p.blur.uniforms.uTexture, f.bloomEighthTemp.attach(0));
      gl.uniform2f(p.blur.uniforms.uDirection, 0.0, f.bloomEighth.texelSizeY);
      this.blit(f.bloomEighth);
    }

    // 5. 最終合成(背景・色素・マルチパスブルーム・ビネット・ディザ)
    const aspect = this.width / Math.max(1, this.height);
    gl.useProgram(p.display.program);
    gl.uniform1i(p.display.uniforms.uDyeTex, f.dye.read.attach(0));
    gl.uniform1i(p.display.uniforms.uVelocityTex, f.velocity.read.attach(1));
    gl.uniform1i(p.display.uniforms.uBloomQuarter, f.bloomQuarter.attach(2));
    gl.uniform1i(p.display.uniforms.uBloomEighth, f.bloomEighth.attach(3));
    gl.uniform3f(p.display.uniforms.uBgTopRgb, cfg.bgTopRgb[0], cfg.bgTopRgb[1], cfg.bgTopRgb[2]);
    gl.uniform3f(p.display.uniforms.uBgBotRgb, cfg.bgBotRgb[0], cfg.bgBotRgb[1], cfg.bgBotRgb[2]);
    gl.uniform1f(p.display.uniforms.uBloomIntensity, cfg.bloomIntensity);
    gl.uniform1f(p.display.uniforms.uCaustics, cfg.caustics ? 1.0 : 0.0);
    gl.uniform1f(p.display.uniforms.uHeatGlow, cfg.heatGlow ? 1.0 : 0.0);
    gl.uniform1f(p.display.uniforms.uTime, safeTime);
    gl.uniform1f(p.display.uniforms.uAspect, aspect);
    this.blit(null);
  }

  setSettings(opts: Partial<FluidSettings>): void {
    if (opts.dyeDissipation !== undefined && Number.isFinite(opts.dyeDissipation)) {
      this.settings.dyeDissipation = clamp(opts.dyeDissipation, 0.0, 5.0);
    }
    if (opts.curl !== undefined && Number.isFinite(opts.curl)) {
      this.settings.curl = clamp(opts.curl, 0.0, 120.0);
    }
    if (opts.bloomIntensity !== undefined && Number.isFinite(opts.bloomIntensity)) {
      this.settings.bloomIntensity = clamp(opts.bloomIntensity, 0.0, 3.0);
    }
    if (opts.viscosity !== undefined && Number.isFinite(opts.viscosity)) {
      this.settings.viscosity = clamp(opts.viscosity, 0.0, 2.0);
    }
  }

  getSettings(): Readonly<FluidSettings> {
    return { ...this.settings };
  }

  clear(): void {
    if (!this.initialized) return;
    if (this.backend === 'Canvas2D' && this.c2d) {
      this.c2d.clear();
      return;
    }
    if (this.backend !== 'WebGL2 GPU' || !this.gl || !this.fbos || this.contextLost) return;
    const gl = this.gl;
    gl.disable(gl.BLEND);
    gl.clearColor(0, 0, 0, 1);
    const targets: FBO[] = [
      this.fbos.velocity.read,
      this.fbos.velocity.write,
      this.fbos.dye.read,
      this.fbos.dye.write,
      this.fbos.divergence,
      this.fbos.curl,
      this.fbos.pressure.read,
      this.fbos.pressure.write,
      this.fbos.bloomQuarter,
      this.fbos.bloomQuarterTemp,
      this.fbos.bloomEighth,
      this.fbos.bloomEighthTemp,
    ];
    for (const t of targets) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo);
      gl.viewport(0, 0, t.width, t.height);
      gl.clear(gl.COLOR_BUFFER_BIT);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  getBackendName(): 'WebGL2 GPU' | 'Canvas2D' {
    return this.backend ?? 'Canvas2D';
  }

  dispose(): void {
    if (this.canvas && this.onContextLost && this.onContextRestored) {
      this.canvas.removeEventListener('webglcontextlost', this.onContextLost);
      this.canvas.removeEventListener('webglcontextrestored', this.onContextRestored);
    }
    this.onContextLost = null;
    this.onContextRestored = null;
    this.disposeWebGL2Resources();
    this.gl = null;
    this.c2d = null;
    this.backend = null;
    this.initialized = false;
  }
}

/* ---------------- 家紋輪郭連動・下部常時プルーム ---------------- */

function rand(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

/** 家紋 SVG の輪郭パス上から複数点をランダム抽出し、画面正規化座標と外向きベクトルを返す */
export function sampleKamonContour(
  svg: SVGSVGElement | null,
  fallbackEl: HTMLElement,
  count = 22,
): ContourPoint[] {
  const viewW = Math.max(1, window.innerWidth || document.documentElement.clientWidth || 1);
  const viewH = Math.max(1, window.innerHeight || document.documentElement.clientHeight || 1);
  const rect = fallbackEl.getBoundingClientRect();
  const cx = rect.width > 4 ? rect.left + rect.width * 0.5 : viewW * 0.5;
  const cy = rect.height > 4 ? rect.top + rect.height * 0.5 : viewH * 0.5;

  const points: ContourPoint[] = [];

  if (svg) {
    const geometries = Array.from(svg.querySelectorAll('path, circle')).filter(
      (el): el is SVGGeometryElement => typeof (el as SVGGeometryElement).getTotalLength === 'function',
    );
    const totalCount = geometries.length;
    if (totalCount > 0) {
      const lengths = geometries.map((el) => {
        try {
          return Math.max(0, el.getTotalLength());
        } catch {
          return 0;
        }
      });
      const validIndices = lengths
        .map((len, idx) => (len > 1 ? idx : -1))
        .filter((idx) => idx >= 0);

      if (validIndices.length > 0) {
        for (let i = 0; i < count; i++) {
          const elIdx = validIndices[Math.floor(Math.random() * validIndices.length)];
          const el = geometries[elIdx];
          const len = lengths[elIdx];
          const ctm = el.getScreenCTM();
          if (!ctm) continue;
          try {
            const localPt = el.getPointAtLength(Math.random() * len);
            const sx = localPt.x * ctm.a + localPt.y * ctm.c + ctm.e;
            const sy = localPt.x * ctm.b + localPt.y * ctm.d + ctm.f;
            const dx = sx - cx;
            const dy = sy - cy;
            const dist = Math.hypot(dx, dy);
            const angle = dist > 0.5 ? Math.atan2(dy, dx) : Math.random() * Math.PI * 2;
            points.push({
              nx: clamp(sx / viewW, 0.02, 0.98),
              ny: clamp(sy / viewH, 0.02, 0.98),
              outX: Math.cos(angle),
              outY: Math.sin(angle),
            });
          } catch {
            // SVGGeometry の変換失敗時はスキップしてフォールバックに任せる
          }
        }
      }
    }
  }

  if (points.length === 0) {
    const rPx = Math.max(40, (Math.min(rect.width, rect.height) || 260) * 0.4);
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + rand(-0.18, 0.18);
      const sx = cx + Math.cos(a) * rPx * rand(0.75, 1.05);
      const sy = cy + Math.sin(a) * rPx * rand(0.75, 1.05);
      points.push({
        nx: clamp(sx / viewW, 0.02, 0.98),
        ny: clamp(sy / viewH, 0.02, 0.98),
        outX: Math.cos(a),
        outY: Math.sin(a),
      });
    }
  }

  return points;
}

/** 家紋輪郭パスから外向きに色と速度を注入し、余韻が渦を巻く演出を発生させる */
export function burstFromContour(
  fluid: FluidSimulation,
  svg: SVGSVGElement | null,
  fallbackEl: HTMLElement,
  theme: FluidTheme,
  count = 24,
): void {
  const pts = sampleKamonContour(svg, fallbackEl, count);
  for (let i = 0; i < pts.length; i++) {
    const pt = pts[i];
    const speed = rand(380, 820);
    const swirl = rand(120, 230);
    const vx = pt.outX * speed - pt.outY * swirl;
    const vy = pt.outY * speed + pt.outX * swirl;
    const col = i % 3 === 0 ? theme.plumeRgb01Alt : theme.glowRgb01;
    fluid.splat(pt.nx, pt.ny, vx, vy, col[0], col[1], col[2], 0.026, 1.08);
  }
}

/** 紋場中央付近へ穏やかな引き込み渦を注入する */
export function swirlAtCenter(
  fluid: FluidSimulation,
  fallbackEl: HTMLElement,
  theme: FluidTheme,
): void {
  const viewW = Math.max(1, window.innerWidth || document.documentElement.clientWidth || 1);
  const viewH = Math.max(1, window.innerHeight || document.documentElement.clientHeight || 1);
  const rect = fallbackEl.getBoundingClientRect();
  const cxNorm = rect.width > 4 ? clamp((rect.left + rect.width * 0.5) / viewW, 0.1, 0.9) : 0.5;
  const cyNorm = rect.height > 4 ? clamp((rect.top + rect.height * 0.5) / viewH, 0.1, 0.9) : 0.48;
  const radiusNorm =
    (Math.max(48, Math.min(rect.width, rect.height) * 0.35) || 85) / Math.min(viewW, viewH);

  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + rand(-0.15, 0.15);
    const nx = clamp(cxNorm + Math.cos(a) * radiusNorm, 0.03, 0.97);
    const ny = clamp(cyNorm + Math.sin(a) * radiusNorm, 0.03, 0.97);
    const speed = rand(180, 320);
    const vx = -Math.sin(a) * speed + Math.cos(a) * 60;
    const vy = Math.cos(a) * speed + Math.sin(a) * 60;
    const col = i % 2 === 0 ? theme.plumeRgb01 : theme.plumeRgb01Alt;
    fluid.splat(nx, ny, vx, vy, col[0], col[1], col[2], 0.028, 0.65);
  }
}

/** 下部から sin(time) で揺らぎながら立ち昇る常時プルームを注入する */
export function emitBottomPlume(
  fluid: FluidSimulation,
  theme: FluidTheme,
  dt: number,
  timeSec: number,
  centerXNorm: number,
  accRef: { value: number },
): void {
  const safeDt = clamp(dt, 0, 0.05);
  if (safeDt <= 0) return;

  if (theme.id === 'crimson') {
    // 紅蓮の炎: 力強く揺らめき昇る上昇炎
    accRef.value = Math.min(accRef.value + safeDt * 34, 4);
    while (accRef.value >= 1) {
      accRef.value -= 1;
      const osc = Math.sin(timeSec * 2.4) * 0.036 + Math.sin(timeSec * 5.8) * 0.014;
      const nx = clamp(centerXNorm + osc + rand(-0.03, 0.03), 0.06, 0.94);
      const ny = 0.96;
      const vx = Math.cos(timeSec * 3.0) * 85 + rand(-120, 120);
      const vy = -rand(480, 860);
      const col = Math.random() < 0.36 ? theme.plumeRgb01Alt : theme.plumeRgb01;
      fluid.splat(nx, ny, vx, vy, col[0], col[1], col[2], 0.034, 0.72);
    }
    return;
  }

  if (theme.id === 'indigo') {
    // 深藍の霧: 静かに漂い昇る蒼霧
    accRef.value = Math.min(accRef.value + safeDt * 15, 3);
    while (accRef.value >= 1) {
      accRef.value -= 1;
      const sway = Math.sin(timeSec * 1.15) * 0.05;
      const nx = clamp(centerXNorm + sway + rand(-0.04, 0.04), 0.06, 0.94);
      const ny = 0.93;
      const vx = Math.cos(timeSec * 1.5) * 44 + rand(-40, 40);
      const vy = -rand(150, 300);
      const col = Math.random() < 0.28 ? theme.plumeRgb01Alt : theme.plumeRgb01;
      fluid.splat(nx, ny, vx, vy, col[0], col[1], col[2], 0.034, 0.42);
    }
    return;
  }

  // 漆黒×金箔: 緩やかに揺らぎ立ち昇る金煙・燻り
  accRef.value = Math.min(accRef.value + safeDt * 17, 3);
  while (accRef.value >= 1) {
    accRef.value -= 1;
    const sway = Math.sin(timeSec * 1.35) * 0.042;
    const nx = clamp(centerXNorm + sway + rand(-0.025, 0.025), 0.06, 0.94);
    const ny = 0.92;
    const vx = Math.cos(timeSec * 1.7) * 38 + rand(-45, 45);
    const vy = -rand(165, 340);
    const col = Math.random() < 0.26 ? theme.plumeRgb01Alt : theme.plumeRgb01;
    fluid.splat(nx, ny, vx, vy, col[0], col[1], col[2], 0.03, 0.46);
  }
}
