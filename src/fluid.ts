import type { ElementSpec, Rgb01 } from './elements';
import type { SamplePoint } from './kamon-engine';

/**
 * 和紙上の透過顔料ベース・リアルタイム 2D 流体シミュレーション
 * (WebGL2 Ping-Pong FBO + Canvas2D フォールバック)
 *
 * Navier-Stokes 解法:
 *   Splat → Curl → Vorticity Confinement → Divergence → Pressure (Jacobi 18回) → Gradient Subtract → Advection
 * さらに 1/4・1/8 解像度の分離ガウシアンブルーム・微細ビネットを透明アルファ合成する。
 */

export interface FluidSettings {
  dyeDissipation: number;
  curl: number;
  bloomIntensity: number;
  viscosity: number;
}

export interface FluidRenderOptions {
  highlightRgb?: Rgb01;
  primaryRgb?: Rgb01;
  secondaryRgb?: Rgb01;
  atmosphereRgb?: Rgb01;
  elementMode?: number;
  awaken?: number;
  flash?: number;
  stageCenter?: [number, number];
  bloomIntensity?: number;
  opacityGain?: number;
  bloom?: boolean;
}

const MAX_SIM_VEL_TEXELS = 1100.0;
const MAX_DYE_CHANNEL = 3.2;
const JACOBI_ITERATIONS = 18;
const SIM_BASE_RES = 224;
const DYE_MAX_SHORT_SIDE = 768;

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return v < min ? min : v > max ? max : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function rand(min: number, max: number): number {
  return min + Math.random() * (max - min);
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

// 和紙の明るい地色に対して透明顔料のモワモワ(色料 + ブルーム + 属性別全画面演出 + クライマックス閃光)を描く
const FS_DISPLAY = `#version 300 es
precision highp float;
precision highp sampler2D;
in vec2 vUv;
uniform sampler2D uDyeTex;
uniform sampler2D uBloomQuarter;
uniform sampler2D uBloomEighth;
uniform sampler2D uVelocityTex;
uniform vec3 uPrimaryRgb;
uniform vec3 uSecondaryRgb;
uniform vec3 uHighlightRgb;
uniform vec3 uAtmosphereRgb;
uniform float uBloomIntensity;
uniform float uOpacityGain;
uniform float uAspect;
uniform float uTime;
uniform float uAwaken;
uniform float uFlash;
uniform float uElementMode;
uniform vec2 uStageCenter;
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
  float safeAspect = max(uAspect, 0.1);
  vec2 aspectUv = vec2(vUv.x * safeAspect, vUv.y);
  vec2 vel = texture(uVelocityTex, vUv).xy;
  vec3 dye = max(texture(uDyeTex, vUv).rgb, vec3(0.0));
  vec3 b4 = max(texture(uBloomQuarter, vUv).rgb, vec3(0.0));
  vec3 b8 = max(texture(uBloomEighth, vUv).rgb, vec3(0.0));

  float awaken = clamp(uAwaken, 0.0, 1.0);
  float flash = clamp(uFlash, 0.0, 1.0);

  vec3 bloom = (b4 * 0.72 + b8 * 0.62) * max(uBloomIntensity, 0.0);
  vec3 totalDye = dye + bloom;
  float conc = max(totalDye.r, max(totalDye.g, totalDye.b));
  if (conc < 0.0005 && awaken < 0.001 && flash < 0.001) {
    fragColor = vec4(0.0);
    return;
  }

  vec2 toStage = (vUv - uStageCenter) * vec2(safeAspect, 1.0);
  float stageDist = length(toStage);
  vec2 cornerCentered = (vUv - vec2(0.5)) * vec2(max(uAspect, 1.0), max(1.0 / safeAspect, 1.0));
  float radialEdge = length(cornerCentered);
  float outerFrame = smoothstep(0.18, 0.88, radialEdge);
  float rimCorona = exp(-pow(max(stageDist - 0.17, 0.0), 2.0) * 16.0);

  vec3 atmRgb = uAtmosphereRgb;
  float atmAlpha = 0.0;

  if (awaken > 0.001) {
    if (uElementMode < 0.5) {
      // 炎: 立ち昇る熱気fBm + 外周紅蓮の揺らぎ + 紋縁コロナ
      vec2 heatUv = aspectUv + vel * 0.00022;
      float heat = fbm(vec2(heatUv.x * 3.8, heatUv.y * 2.8 - uTime * 0.58));
      float bottomLift = pow(clamp(1.0 - vUv.y, 0.0, 1.0), 1.45);
      atmRgb = mix(uAtmosphereRgb, uSecondaryRgb, clamp(heat * 0.7 + rimCorona * 0.45, 0.0, 1.0));
      atmAlpha = (outerFrame * (0.14 + 0.12 * heat) + bottomLift * heat * 0.12 + rimCorona * 0.18) * awaken;
    } else if (uElementMode < 1.5) {
      // 雷: 紫電の外周気配 + 放射電撃コロナ
      float ang = atan(toStage.y, toStage.x + 0.00001);
      float arc = pow(clamp(abs(sin(ang * 7.0 + uTime * 4.5 + fbm(toStage * 6.0 + uTime * 0.9) * 4.0)), 0.0, 1.0), 6.0);
      float arcBand = arc * exp(-abs(stageDist - 0.24) * 7.5);
      atmRgb = mix(uAtmosphereRgb, uHighlightRgb, clamp(arcBand * 0.85, 0.0, 1.0));
      atmAlpha = (outerFrame * 0.20 + arcBand * 0.26 + rimCorona * 0.14) * awaken;
    } else if (uElementMode < 2.5) {
      // 水: 速度場で揺らぐ水中コースティクス光条 + 蒼海オーラ
      vec2 ref = aspectUv + vel * 0.00025;
      float r1 = sin(ref.x * 7.2 + ref.y * 2.6 - uTime * 0.72 + fbm(ref * 2.6 + uTime * 0.18) * 3.0);
      float r2 = sin(ref.x * 11.4 + ref.y * 4.0 - uTime * 0.96 + fbm(ref * 3.8 - uTime * 0.14) * 2.4);
      float shafts = pow(clamp(r1 * 0.5 + 0.5, 0.0, 1.0), 3.6) * 0.65 +
                     pow(clamp(r2 * 0.5 + 0.5, 0.0, 1.0), 5.0) * 0.45;
      float fine = pow(clamp(1.0 - abs(noise2(ref * 8.5 + vec2(uTime * 0.28, -uTime * 0.22)) * 2.0 - 1.0), 0.0, 1.0), 3.0);
      atmRgb = mix(uAtmosphereRgb, uHighlightRgb, clamp(shafts * 0.52 + fine * 0.35, 0.0, 1.0));
      atmAlpha = (outerFrame * 0.18 + shafts * 0.12 + fine * 0.07 + rimCorona * 0.15) * awaken;
    } else if (uElementMode < 3.5) {
      // 風: 斜めに抜ける翠風リボン + 爽風オーラ
      vec2 windUv = aspectUv + vel * 0.0002;
      float ribbon = pow(clamp(sin((windUv.x * 4.2 - windUv.y * 2.6) * 2.1 - uTime * 1.45 + fbm(windUv * 3.2 + uTime * 0.24) * 3.0) * 0.5 + 0.5, 0.0, 1.0), 4.0);
      atmRgb = mix(uAtmosphereRgb, uHighlightRgb, clamp(ribbon * 0.55 + rimCorona * 0.35, 0.0, 1.0));
      atmAlpha = (outerFrame * 0.16 + ribbon * 0.14 + rimCorona * 0.15) * awaken;
    } else {
      // 花: 柔らかな祝祭光芒（サンビーム） + 花霞オーラ
      float ang = atan(toStage.y, toStage.x + 0.00001);
      float beams = pow(clamp(cos(ang * 6.0 - uTime * 0.36 + fbm(toStage * 2.8) * 1.8) * 0.5 + 0.5, 0.0, 1.0), 3.2);
      atmRgb = mix(uAtmosphereRgb, uSecondaryRgb, clamp(beams * 0.6 + rimCorona * 0.4, 0.0, 1.0));
      atmAlpha = (outerFrame * 0.15 + beams * (0.10 + 0.08 * outerFrame) + rimCorona * 0.18) * awaken;
    }
  }

  float dyeAlpha = 0.0;
  vec3 dyeCol = uPrimaryRgb;
  if (conc >= 0.0005) {
    vec3 hue = totalDye / conc;
    float coreMix = smoothstep(0.38, 1.75, conc) * 0.48;
    dyeCol = mix(hue, uHighlightRgb, coreMix);
    float fiber = 0.90 + 0.10 * fbm(aspectUv * 18.0);
    dyeCol = clamp(dyeCol * (0.94 + 0.06 * fiber), 0.0, 1.0);
    dyeAlpha = (1.0 - exp(-conc * uOpacityGain)) * 0.90;
    dyeAlpha *= 1.0 - 0.18 * smoothstep(0.75, 1.45, radialEdge);
  }

  float shockR = (1.0 - flash) * 0.72 + 0.14;
  float shockRing = exp(-pow((stageDist - shockR) / 0.055, 2.0)) * flash;
  float flashGlow = exp(-stageDist * stageDist * 6.2) * flash;

  vec3 baseCol = mix(atmRgb, dyeCol, clamp(dyeAlpha * 1.15, 0.0, 1.0));
  vec3 flashCol = mix(uSecondaryRgb, uHighlightRgb, 0.68);
  vec3 outCol = clamp(mix(baseCol, flashCol, clamp(shockRing * 0.8 + flashGlow * 0.55, 0.0, 0.9)), 0.0, 1.0);
  float outAlpha = clamp(max(dyeAlpha, atmAlpha) + (shockRing * 0.5 + flashGlow * 0.42), 0.0, 0.96);

  fragColor = vec4(outCol * outAlpha, outAlpha);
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
      alpha: true,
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
        // 解放時エラーは無視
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
  highlightRgb: Rgb01;
  primaryRgb: Rgb01;
  secondaryRgb: Rgb01;
  atmosphereRgb: Rgb01;
  elementMode: number;
  awaken: number;
  flash: number;
  stageCenter: [number, number];
  bloomIntensity: number;
  opacityGain: number;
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
    this.ctx = this.canvas.getContext('2d', { alpha: true }) ?? this.canvas.getContext('2d');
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

  render(_timeSec: number, cfg: ResolvedRenderConfig): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const cw = this.canvas.width || this.width;
    const ch = this.canvas.height || this.height;

    if (typeof ctx.clearRect === 'function') {
      ctx.clearRect(0, 0, cw, ch);
    }

    // Canvas2Dフォールバックでも覚醒後オーラ・フラッシュを発色させる
    if (cfg.awaken > 0.01 && typeof ctx.createRadialGradient === 'function' && typeof ctx.fillRect === 'function') {
      const scx = cfg.stageCenter[0] * cw;
      const scy = cfg.stageCenter[1] * ch;
      const maxR = Math.hypot(cw, ch) * 0.65;
      const ar = Math.round(clamp(cfg.atmosphereRgb[0], 0, 1) * 255);
      const ag = Math.round(clamp(cfg.atmosphereRgb[1], 0, 1) * 255);
      const ab = Math.round(clamp(cfg.atmosphereRgb[2], 0, 1) * 255);
      const grad = ctx.createRadialGradient(scx, scy, maxR * 0.14, scx, scy, maxR);
      grad.addColorStop(0, `rgba(${ar},${ag},${ab},${(0.14 * cfg.awaken).toFixed(3)})`);
      grad.addColorStop(0.55, `rgba(${ar},${ag},${ab},${(0.08 * cfg.awaken).toFixed(3)})`);
      grad.addColorStop(1, `rgba(${ar},${ag},${ab},${(0.22 * cfg.awaken).toFixed(3)})`);
      ctx.save?.();
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, cw, ch);
      ctx.restore?.();
    }

    if (this.offImg && this.offCtx && this.offCanvas) {
      const data = this.offImg.data;
      const len = this.gridW * this.gridH;
      const hi = cfg.highlightRgb;
      for (let i = 0; i < len; i++) {
        const r = this.dyeR[i];
        const g = this.dyeG[i];
        const b = this.dyeB[i];
        const conc = Math.max(r, g, b);
        const p = i * 4;
        if (conc < 0.002) {
          data[p] = 0;
          data[p + 1] = 0;
          data[p + 2] = 0;
          data[p + 3] = 0;
          continue;
        }
        const coreMix = clamp((conc - 0.38) / 1.35, 0, 1) * 0.48;
        const cr = lerp(r / conc, hi[0], coreMix);
        const cg = lerp(g / conc, hi[1], coreMix);
        const cb = lerp(b / conc, hi[2], coreMix);
        const alpha = clamp((1.0 - Math.exp(-conc * cfg.opacityGain)) * 0.88, 0, 0.94);
        data[p] = Math.round(clamp(cr, 0, 1) * 255);
        data[p + 1] = Math.round(clamp(cg, 0, 1) * 255);
        data[p + 2] = Math.round(clamp(cb, 0, 1) * 255);
        data[p + 3] = Math.round(alpha * 255);
      }
      this.offCtx.putImageData(this.offImg, 0, 0);

      ctx.save();
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.globalCompositeOperation = 'source-over';
      ctx.drawImage(this.offCanvas, 0, 0, cw, ch);
      if (cfg.bloomIntensity > 0.05) {
        ctx.globalAlpha = clamp(cfg.bloomIntensity * 0.48, 0, 0.72);
        ctx.drawImage(this.offCanvas, -cw * 0.018, -ch * 0.018, cw * 1.036, ch * 1.036);
      }
      ctx.restore();
    }

    if (cfg.flash > 0.01 && typeof ctx.createRadialGradient === 'function' && typeof ctx.fillRect === 'function') {
      const scx = cfg.stageCenter[0] * cw;
      const scy = cfg.stageCenter[1] * ch;
      const maxR = Math.hypot(cw, ch) * 0.48;
      const hr = Math.round(clamp(cfg.highlightRgb[0], 0, 1) * 255);
      const hg = Math.round(clamp(cfg.highlightRgb[1], 0, 1) * 255);
      const hb = Math.round(clamp(cfg.highlightRgb[2], 0, 1) * 255);
      const fGrad = ctx.createRadialGradient(scx, scy, 0, scx, scy, maxR);
      fGrad.addColorStop(0, `rgba(255,252,238,${(0.45 * cfg.flash).toFixed(3)})`);
      fGrad.addColorStop(0.4, `rgba(${hr},${hg},${hb},${(0.28 * cfg.flash).toFixed(3)})`);
      fGrad.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.save?.();
      ctx.fillStyle = fGrad;
      ctx.fillRect(0, 0, cw, ch);
      ctx.restore?.();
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
    dyeDissipation: 0.6,
    curl: 30,
    bloomIntensity: 0.65,
    viscosity: 0.16,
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
        alpha: true,
        premultipliedAlpha: true,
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
    const dpr = typeof window !== 'undefined' ? clamp(window.devicePixelRatio || 1, 1, 1.5) : 1;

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

    const velScale = 0.78 * clamp(safeIntensity, 0.05, 2.8);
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

    const dyeGain = 0.72 * safeIntensity;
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

    // 4. Pressure Jacobi (18反復)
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

    // 6. Advection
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
    gl.uniform1f(p.advection.uniforms.uDiffusionAlpha, 0.01);
    gl.uniform1f(p.advection.uniforms.uIsVelocity, 0.0);
    this.blit(f.dye.write);
    f.dye.swap();
  }

  private resolveRenderConfig(options?: FluidRenderOptions): ResolvedRenderConfig {
    const opts = options ?? {};
    const bloomEnabled = opts.bloom !== false;
    const rawBloom =
      opts.bloomIntensity !== undefined && Number.isFinite(opts.bloomIntensity)
        ? opts.bloomIntensity
        : this.settings.bloomIntensity;
    const sc = opts.stageCenter ?? [0.5, 0.45];
    return {
      highlightRgb: opts.highlightRgb ?? [1.0, 0.85, 0.45],
      primaryRgb: opts.primaryRgb ?? [0.85, 0.25, 0.12],
      secondaryRgb: opts.secondaryRgb ?? [0.95, 0.6, 0.2],
      atmosphereRgb: opts.atmosphereRgb ?? [0.8, 0.28, 0.14],
      elementMode: opts.elementMode !== undefined && Number.isFinite(opts.elementMode) ? opts.elementMode : 0,
      awaken: opts.awaken !== undefined && Number.isFinite(opts.awaken) ? clamp(opts.awaken, 0, 1) : 0,
      flash: opts.flash !== undefined && Number.isFinite(opts.flash) ? clamp(opts.flash, 0, 1) : 0,
      stageCenter: [clamp(sc[0], 0.05, 0.95), clamp(sc[1], 0.05, 0.95)],
      bloomIntensity: bloomEnabled ? clamp(rawBloom, 0, 3.0) : 0.0,
      opacityGain:
        opts.opacityGain !== undefined && Number.isFinite(opts.opacityGain)
          ? clamp(opts.opacityGain, 0.2, 3.0)
          : 1.85,
    };
  }

  render(timeSec: number, options?: FluidRenderOptions): void {
    if (!this.initialized || this.contextLost) return;
    const cfg = this.resolveRenderConfig(options);

    if (this.backend === 'Canvas2D' && this.c2d) {
      this.c2d.render(timeSec, cfg);
      return;
    }

    if (this.backend !== 'WebGL2 GPU' || !this.gl || !this.fbos || !this.programs) return;

    const gl = this.gl;
    const f = this.fbos;
    const p = this.programs;
    gl.disable(gl.BLEND);

    if (cfg.bloomIntensity > 0.001) {
      gl.useProgram(p.bloomPrefilter.program);
      gl.uniform1i(p.bloomPrefilter.uniforms.uTexture, f.dye.read.attach(0));
      gl.uniform1f(p.bloomPrefilter.uniforms.uThreshold, 0.1);
      gl.uniform1f(p.bloomPrefilter.uniforms.uKnee, 0.3);
      this.blit(f.bloomQuarter);

      gl.useProgram(p.blur.program);
      gl.uniform1i(p.blur.uniforms.uTexture, f.bloomQuarter.attach(0));
      gl.uniform2f(p.blur.uniforms.uDirection, f.bloomQuarter.texelSizeX, 0.0);
      this.blit(f.bloomQuarterTemp);

      gl.uniform1i(p.blur.uniforms.uTexture, f.bloomQuarterTemp.attach(0));
      gl.uniform2f(p.blur.uniforms.uDirection, 0.0, f.bloomQuarter.texelSizeY);
      this.blit(f.bloomQuarter);

      gl.useProgram(p.copy.program);
      gl.uniform1i(p.copy.uniforms.uTexture, f.bloomQuarter.attach(0));
      this.blit(f.bloomEighth);

      gl.useProgram(p.blur.program);
      gl.uniform1i(p.blur.uniforms.uTexture, f.bloomEighth.attach(0));
      gl.uniform2f(p.blur.uniforms.uDirection, f.bloomEighth.texelSizeX, 0.0);
      this.blit(f.bloomEighthTemp);

      gl.uniform1i(p.blur.uniforms.uTexture, f.bloomEighthTemp.attach(0));
      gl.uniform2f(p.blur.uniforms.uDirection, 0.0, f.bloomEighth.texelSizeY);
      this.blit(f.bloomEighth);
    }

    const aspect = this.width / Math.max(1, this.height);
    gl.useProgram(p.display.program);
    gl.uniform1i(p.display.uniforms.uDyeTex, f.dye.read.attach(0));
    gl.uniform1i(p.display.uniforms.uBloomQuarter, f.bloomQuarter.attach(1));
    gl.uniform1i(p.display.uniforms.uBloomEighth, f.bloomEighth.attach(2));
    gl.uniform1i(p.display.uniforms.uVelocityTex, f.velocity.read.attach(3));
    gl.uniform3f(
      p.display.uniforms.uPrimaryRgb,
      cfg.primaryRgb[0],
      cfg.primaryRgb[1],
      cfg.primaryRgb[2],
    );
    gl.uniform3f(
      p.display.uniforms.uSecondaryRgb,
      cfg.secondaryRgb[0],
      cfg.secondaryRgb[1],
      cfg.secondaryRgb[2],
    );
    gl.uniform3f(
      p.display.uniforms.uHighlightRgb,
      cfg.highlightRgb[0],
      cfg.highlightRgb[1],
      cfg.highlightRgb[2],
    );
    gl.uniform3f(
      p.display.uniforms.uAtmosphereRgb,
      cfg.atmosphereRgb[0],
      cfg.atmosphereRgb[1],
      cfg.atmosphereRgb[2],
    );
    gl.uniform1f(p.display.uniforms.uBloomIntensity, cfg.bloomIntensity);
    gl.uniform1f(p.display.uniforms.uOpacityGain, cfg.opacityGain);
    gl.uniform1f(p.display.uniforms.uAspect, aspect);
    gl.uniform1f(p.display.uniforms.uTime, Number.isFinite(timeSec) ? timeSec : 0);
    gl.uniform1f(p.display.uniforms.uAwaken, cfg.awaken);
    gl.uniform1f(p.display.uniforms.uFlash, cfg.flash);
    gl.uniform1f(p.display.uniforms.uElementMode, cfg.elementMode);
    gl.uniform2f(p.display.uniforms.uStageCenter, cfg.stageCenter[0], 1.0 - cfg.stageCenter[1]);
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
    gl.clearColor(0, 0, 0, 0);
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
    gl.viewport(0, 0, gl.drawingBufferWidth || this.canvas!.width, gl.drawingBufferHeight || this.canvas!.height);
    gl.clear(gl.COLOR_BUFFER_BIT);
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

/* ---------------- 属性別・紋の背面オーラ(モワモワ)連動 ---------------- */

interface MappedContourPoint {
  nx: number;
  ny: number;
  outX: number;
  outY: number;
}

function mapSamplePoint(
  pt: SamplePoint,
  frameEl: HTMLElement,
  radialScale = 1.0,
): MappedContourPoint {
  const winW = typeof window !== 'undefined' ? window.innerWidth : 0;
  const winH = typeof window !== 'undefined' ? window.innerHeight : 0;
  const docEl = typeof document !== 'undefined' ? document.documentElement : null;
  const viewW = Math.max(1, winW || docEl?.clientWidth || 800);
  const viewH = Math.max(1, winH || docEl?.clientHeight || 600);
  const rect = frameEl.getBoundingClientRect();
  const cx = rect.width > 4 ? rect.left + rect.width * 0.5 : viewW * 0.5;
  const cy = rect.height > 4 ? rect.top + rect.height * 0.5 : viewH * 0.5;
  const scalePx = (Math.min(rect.width, rect.height) || 260) / 240;

  const px = cx + pt.x * scalePx * radialScale;
  const py = cy + pt.y * scalePx * radialScale;
  return {
    nx: clamp(px / viewW, 0.02, 0.98),
    ny: clamp(py / viewH, 0.02, 0.98),
    outX: pt.nx,
    outY: pt.ny,
  };
}

/** 属性ごとの指向性を持った単発コンターバースト速度・色算出 */
function computeElementBurstMotion(
  mp: MappedContourPoint,
  element: ElementSpec,
  index: number,
  speedMul = 1.0,
): { vx: number; vy: number; radius: number; intensity: number; color: Rgb01 } {
  const color =
    index % 6 === 0
      ? element.highlightRgb
      : index % 2 === 0
        ? element.secondaryRgb
        : element.primaryRgb;

  if (element.id === 'fire') {
    const speed = rand(460, 820) * speedMul;
    const swirl = rand(-150, 150) * speedMul;
    return {
      vx: mp.outX * speed - mp.outY * swirl,
      vy: mp.outY * speed + mp.outX * swirl - rand(190, 340) * speedMul,
      radius: 0.032,
      intensity: 1.08,
      color,
    };
  }
  if (element.id === 'thunder') {
    const speed = rand(620, 1080) * speedMul;
    const sign = index % 2 === 0 ? 1 : -1;
    const swirl = sign * rand(220, 400) * speedMul;
    return {
      vx: mp.outX * speed - mp.outY * swirl,
      vy: mp.outY * speed + mp.outX * swirl,
      radius: 0.028,
      intensity: 1.15,
      color,
    };
  }
  if (element.id === 'water') {
    const speed = rand(360, 620) * speedMul;
    const swirl = rand(240, 390) * speedMul;
    return {
      vx: mp.outX * speed - mp.outY * swirl,
      vy: mp.outY * speed + mp.outX * swirl,
      radius: 0.035,
      intensity: 1.0,
      color,
    };
  }
  if (element.id === 'wind') {
    const speed = rand(420, 720) * speedMul;
    return {
      vx: mp.outX * speed + rand(170, 320) * speedMul,
      vy: mp.outY * speed - rand(110, 240) * speedMul,
      radius: 0.034,
      intensity: 0.98,
      color,
    };
  }
  // blossom
  const speed = rand(320, 560) * speedMul;
  const swirl = rand(140, 260) * speedMul;
  return {
    vx: mp.outX * speed - mp.outY * swirl,
    vy: mp.outY * speed + mp.outX * swirl - rand(70, 160) * speedMul,
    radius: 0.036,
    intensity: 0.98,
    color,
  };
}

/** 家紋の輪郭サンプル点から複数点を選び、属性別の初動バーストを注入する */
export function burstElementalContour(
  fluid: FluidSimulation,
  samplePoints: SamplePoint[],
  frameEl: HTMLElement,
  element: ElementSpec,
  count = 24,
): void {
  if (samplePoints.length === 0) return;

  const chosenCount = Math.min(count, samplePoints.length);
  const pool = samplePoints.slice();
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const t = pool[i];
    pool[i] = pool[j];
    pool[j] = t;
  }

  for (let i = 0; i < chosenCount; i++) {
    const mp = mapSamplePoint(pool[i], frameEl, 1.12);
    const burst = computeElementBurstMotion(mp, element, i, 1.0);
    fluid.splat(
      mp.nx,
      mp.ny,
      burst.vx,
      burst.vy,
      burst.color[0],
      burst.color[1],
      burst.color[2],
      burst.radius,
      burst.intensity,
    );
  }
}

export interface ClimaxSurgeState {
  active: boolean;
  elapsed: number;
  duration: number;
  waveAcc: number;
  phase: number;
}

/** 完成瞬間の二段サージ（パーン！ぶわっと全周大解放 → ぐあっと属性渦潮流）の状態を生成する */
export function createClimaxSurgeState(): ClimaxSurgeState {
  return { active: false, elapsed: 0, duration: 0.62, waveAcc: 0, phase: 0 };
}

/**
 * 紋が完成した瞬間に発動する二段 WebGL2 サージの起点（第1波「パーン！ぶわっと」全周大開放）。
 * 和紙ベール外縁（radialScale 1.14）32点＋外殻衝撃ジェット12点から画面全体へ勢いよく色彩を放つ。
 */
export function startElementalClimaxSurge(
  fluid: FluidSimulation,
  samplePoints: SamplePoint[],
  frameEl: HTMLElement,
  element: ElementSpec,
  surgeState: ClimaxSurgeState,
): void {
  if (samplePoints.length === 0) return;

  const count = Math.min(32, samplePoints.length);
  for (let i = 0; i < count; i++) {
    const idx = Math.floor((i * samplePoints.length) / count);
    const mp = mapSamplePoint(samplePoints[idx], frameEl, 1.14);
    const radialSpeed = rand(1350, 2350);
    const color =
      i % 5 === 0
        ? element.highlightRgb
        : i % 2 === 0
          ? element.secondaryRgb
          : element.primaryRgb;

    let biasVx = 0;
    let biasVy = 0;
    if (element.id === 'fire') {
      biasVy = -rand(260, 460);
    } else if (element.id === 'thunder') {
      const sign = i % 2 === 0 ? 1 : -1;
      biasVx = -mp.outY * sign * rand(380, 620);
      biasVy = mp.outX * sign * rand(380, 620);
    } else if (element.id === 'water') {
      biasVx = -mp.outY * rand(340, 560);
      biasVy = mp.outX * rand(340, 560);
    } else if (element.id === 'wind') {
      biasVx = rand(300, 520);
      biasVy = -rand(160, 320);
    } else {
      biasVy = -rand(110, 240);
    }

    fluid.splat(
      mp.nx,
      mp.ny,
      mp.outX * radialSpeed + biasVx,
      mp.outY * radialSpeed + biasVy,
      color[0],
      color[1],
      color[2],
      rand(0.044, 0.058),
      rand(1.75, 2.25),
    );
  }

  // 外殻衝撃ジェット（12点）で画面の四隅方向まで一気に気迫を伸ばす
  const outerCount = 12;
  for (let i = 0; i < outerCount; i++) {
    const idx = Math.floor((i * samplePoints.length) / outerCount);
    const mp = mapSamplePoint(samplePoints[idx], frameEl, 1.38);
    const spd = rand(1600, 2600);
    const color = i % 2 === 0 ? element.highlightRgb : element.secondaryRgb;
    fluid.splat(
      mp.nx,
      mp.ny,
      mp.outX * spd,
      mp.outY * spd - (element.id === 'fire' ? 240 : 0),
      color[0],
      color[1],
      color[2],
      0.062,
      1.85,
    );
  }

  fluid.setSettings({
    curl: element.curl * 1.45,
    bloomIntensity: element.bloomIntensity * 1.65,
  });

  surgeState.active = true;
  surgeState.elapsed = 0;
  surgeState.duration = 0.62;
  surgeState.waveAcc = 0;
  surgeState.phase = 0;
}

/**
 * 二段サージの第2波（0〜0.62s に「ぐあっと」うねりながら画面全体へ属性別の渦潮を広げ、
 * ~1.35s かけて通常の余韻へ滑らかに収束させつつ、背景覚醒・閃光係数を返す）。
 */
export function stepElementalClimaxSurge(
  fluid: FluidSimulation,
  samplePoints: SamplePoint[],
  frameEl: HTMLElement,
  element: ElementSpec,
  dt: number,
  surgeState: ClimaxSurgeState,
): { bloomIntensity: number; opacityGain: number; awaken: number; flash: number } {
  if (!surgeState.active) {
    return {
      bloomIntensity: element.bloomIntensity,
      opacityGain: element.opacityGain,
      awaken: surgeState.elapsed > 0 ? 1 : 0,
      flash: 0,
    };
  }

  const safeDt = clamp(dt, 0, 0.05);
  surgeState.elapsed += safeDt;

  const totalSettle = 1.35;
  const u = clamp(surgeState.elapsed / Math.max(0.01, surgeState.duration), 0, 1);
  const settleU = clamp(surgeState.elapsed / totalSettle, 0, 1);
  const smoothOut = 1 - Math.pow(1 - settleU, 2);

  const awaken = clamp(surgeState.elapsed / 0.28, 0, 1);
  const flash = Math.pow(clamp(1 - surgeState.elapsed / 0.55, 0, 1), 1.6);

  if (surgeState.elapsed <= surgeState.duration && samplePoints.length > 0) {
    surgeState.waveAcc = Math.min(surgeState.waveAcc + safeDt * 85, 6);
    const env = Math.max(0.24, Math.sin(u * Math.PI));
    const radialScale = 1.18 + u * 0.24;

    while (surgeState.waveAcc >= 1) {
      surgeState.waveAcc -= 1;
      surgeState.phase = (surgeState.phase + 1) % samplePoints.length;
      const pt = samplePoints[surgeState.phase];
      const mp = mapSamplePoint(pt, frameEl, radialScale);

      const mod = surgeState.phase % 3;
      const col =
        mod === 0 ? element.primaryRgb : mod === 1 ? element.secondaryRgb : element.highlightRgb;

      let vx = 0;
      let vy = 0;
      let rad = 0.042;
      let intensity = 1.2 * env;

      if (element.id === 'fire') {
        const out = rand(1100, 1680) * env;
        const swirl = (surgeState.phase % 2 === 0 ? 1 : -1) * 420 * env;
        vx = mp.outX * out - mp.outY * swirl;
        vy = mp.outY * out + mp.outX * swirl - rand(540, 880) * env;
        rad = 0.044;
        intensity = 1.32 * env;
      } else if (element.id === 'thunder') {
        const out = rand(1450, 2200) * env;
        const sign = surgeState.phase % 2 === 0 ? 1 : -1;
        const swirl = sign * 640 * env;
        vx = mp.outX * out - mp.outY * swirl;
        vy = mp.outY * out + mp.outX * swirl;
        rad = 0.034;
        intensity = 1.42 * env;
      } else if (element.id === 'water') {
        const out = rand(980, 1480) * env;
        const swirl = rand(560, 840) * env;
        vx = mp.outX * out - mp.outY * swirl;
        vy = mp.outY * out + mp.outX * swirl;
        rad = 0.048;
        intensity = 1.24 * env;
      } else if (element.id === 'wind') {
        const out = rand(950, 1450) * env;
        vx = mp.outX * out + rand(580, 920) * env;
        vy = mp.outY * out - rand(300, 520) * env;
        rad = 0.045;
        intensity = 1.22 * env;
      } else {
        // blossom
        const out = rand(880, 1360) * env;
        const swirl = rand(360, 580) * env;
        vx = mp.outX * out - mp.outY * swirl;
        vy = mp.outY * out + mp.outX * swirl - rand(140, 260) * env;
        rad = 0.048;
        intensity = 1.24 * env;
      }

      fluid.splat(mp.nx, mp.ny, vx, vy, col[0], col[1], col[2], rad, intensity);
    }
  }

  const nextCurl = lerp(element.curl * 1.45, element.curl, u);
  const nextBloom = lerp(element.bloomIntensity * 1.65, element.bloomIntensity, smoothOut);
  const nextOpacityGain = lerp(element.opacityGain * 1.3, element.opacityGain, smoothOut);

  if (surgeState.elapsed >= totalSettle) {
    surgeState.active = false;
    fluid.setSettings({
      curl: element.curl,
      bloomIntensity: element.bloomIntensity,
    });
    return {
      bloomIntensity: element.bloomIntensity,
      opacityGain: element.opacityGain,
      awaken: 1,
      flash: 0,
    };
  }

  fluid.setSettings({
    curl: nextCurl,
    bloomIntensity: nextBloom,
  });
  return {
    bloomIntensity: nextBloom,
    opacityGain: nextOpacityGain,
    awaken,
    flash,
  };
}

export interface AuraState {
  acc: number;
  cursor: number;
  sparkTimer: number;
}

/** 家紋の輪郭外縁から属性別に穏やかな「後ろのモワモワ」を持続供給する */
export function breatheElementalAura(
  fluid: FluidSimulation,
  samplePoints: SamplePoint[],
  frameEl: HTMLElement,
  element: ElementSpec,
  dt: number,
  timeSec: number,
  stateRef: AuraState,
): void {
  if (samplePoints.length === 0) return;
  const safeDt = clamp(dt, 0, 0.05);
  if (safeDt <= 0) return;

  const rate =
    element.id === 'fire'
      ? 14
      : element.id === 'thunder'
        ? 10
        : element.id === 'water'
          ? 12
          : element.id === 'wind'
            ? 11
            : 9;

  stateRef.acc = Math.min(stateRef.acc + safeDt * rate, 4);

  while (stateRef.acc >= 1) {
    stateRef.acc -= 1;
    stateRef.cursor = (stateRef.cursor + 7) % samplePoints.length;
    const pt = samplePoints[stateRef.cursor];
    const mp = mapSamplePoint(pt, frameEl, 1.16);
    const col = Math.random() < 0.35 ? element.secondaryRgb : element.primaryRgb;

    if (element.id === 'fire') {
      const sway = Math.sin(timeSec * 3.4 + stateRef.cursor) * 75;
      const vx = mp.outX * 65 + sway;
      const vy = mp.outY * 45 - rand(130, 230);
      fluid.splat(mp.nx, mp.ny, vx, vy, col[0], col[1], col[2], 0.022, 0.36);
    } else if (element.id === 'thunder') {
      const swirl = (stateRef.cursor % 2 === 0 ? 1 : -1) * 110;
      const vx = mp.outX * 85 - mp.outY * swirl;
      const vy = mp.outY * 85 + mp.outX * swirl;
      fluid.splat(mp.nx, mp.ny, vx, vy, col[0], col[1], col[2], 0.019, 0.3);
    } else if (element.id === 'water') {
      const vx = mp.outX * 36 - mp.outY * 145;
      const vy = mp.outY * 36 + mp.outX * 145;
      fluid.splat(mp.nx, mp.ny, vx, vy, col[0], col[1], col[2], 0.025, 0.32);
    } else if (element.id === 'wind') {
      const breeze = Math.sin(timeSec * 0.95) * 90 + 135;
      const vx = mp.outX * 55 + breeze;
      const vy = mp.outY * 55 - 70 + Math.cos(timeSec * 1.4) * 45;
      fluid.splat(mp.nx, mp.ny, vx, vy, col[0], col[1], col[2], 0.024, 0.3);
    } else {
      // blossom
      const vx = mp.outX * 48 - mp.outY * 80;
      const vy = mp.outY * 48 + mp.outX * 80 - rand(25, 70);
      fluid.splat(mp.nx, mp.ny, vx, vy, col[0], col[1], col[2], 0.025, 0.28);
    }
  }

  // 雷属性: 周期的な対向スパークパルス
  if (element.id === 'thunder') {
    stateRef.sparkTimer -= safeDt;
    if (stateRef.sparkTimer <= 0) {
      stateRef.sparkTimer = rand(1.3, 2.1);
      const idxA = Math.floor(Math.random() * samplePoints.length);
      const idxB = (idxA + Math.floor(samplePoints.length / 2)) % samplePoints.length;
      for (const [idx, isGold] of [
        [idxA, true],
        [idxB, false],
      ] as const) {
        const mp = mapSamplePoint(samplePoints[idx], frameEl, 1.16);
        const c = isGold ? element.secondaryRgb : element.primaryRgb;
        const spd = rand(360, 560);
        const vx = mp.outX * spd - mp.outY * 180;
        const vy = mp.outY * spd + mp.outX * 180;
        fluid.splat(mp.nx, mp.ny, vx, vy, c[0], c[1], c[2], 0.018, 0.72);
      }
    }
  }
}
