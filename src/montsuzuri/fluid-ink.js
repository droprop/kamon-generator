(function (root) {
  'use strict';

  root.Montsuzuri = root.Montsuzuri || {};
  const M = root.Montsuzuri;

  const MAX_SIM_VEL_TEXELS = 800.0;
  const MAX_DYE_CHANNEL = 2.6;
  const JACOBI_ITERATIONS = 18;
  const SIM_BASE_RES = 224;
  const DYE_MAX_SHORT_SIDE = 768;

  function clamp(v, min, max) {
    if (!Number.isFinite(v)) return min;
    return v < min ? min : v > max ? max : v;
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function isFiniteRgb(arr) {
    return (
      Array.isArray(arr) &&
      arr.length >= 3 &&
      Number.isFinite(arr[0]) &&
      Number.isFinite(arr[1]) &&
      Number.isFinite(arr[2])
    );
  }

  function getThemeFallback(themeId) {
    const themes = M.THEMES || {};
    if (themeId && themes[themeId]) return themes[themeId];
    if (themes.gold) return themes.gold;
    return {
      id: 'gold',
      inkMode: 0,
      isLightPaper: false,
      bgTopRgb: [0.045, 0.04, 0.06],
      bgBotRgb: [0.014, 0.012, 0.02],
      defaultDissipation: 0.72,
      defaultCurl: 30,
      defaultBloom: 0.78,
    };
  }

  function rgb01ToCss(rgb, alpha) {
    const r = Math.round(clamp(rgb[0], 0, 1) * 255);
    const g = Math.round(clamp(rgb[1], 0, 1) * 255);
    const b = Math.round(clamp(rgb[2], 0, 1) * 255);
    if (alpha === undefined) return 'rgb(' + r + ',' + g + ',' + b + ')';
    return 'rgba(' + r + ',' + g + ',' + b + ',' + clamp(alpha, 0, 1).toFixed(3) + ')';
  }

  // ---------------------------------------------------------------------------
  // GLSL ES 3.00 Shaders (Zero leading whitespace before #version 300 es)
  // ---------------------------------------------------------------------------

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
uniform float uInkMode;
out vec4 fragColor;
void main() {
  vec3 c = max(texture(uTexture, vUv).rgb, vec3(0.0));
  if (uInkMode > 0.5) {
    // In sumi ink mode, propagate soft concentration halo for wet-paper under-bleed
    fragColor = vec4(c * 0.85, 1.0);
    return;
  }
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
  vec2 d12 = uDirection * 1.7307692;
  vec2 d34 = uDirection * 4.0384615;
  sum += (texture(uTexture, vUv + d12).rgb + texture(uTexture, vUv - d12).rgb) * 0.3162162;
  sum += (texture(uTexture, vUv + d34).rgb + texture(uTexture, vUv - d34).rgb) * 0.0702702;
  fragColor = vec4(max(sum, vec3(0.0)), 1.0);
}`;

  const FS_WASHI_BAKE = `#version 300 es
precision highp float;
in vec2 vUv;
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

float fiberLayer(vec2 p, float angle) {
  float c = cos(angle);
  float s = sin(angle);
  vec2 rp = mat2(c, -s, s, c) * p;
  float n = noise2(vec2(rp.x * 1.4, rp.y * 19.0));
  float strand = pow(1.0 - abs(n * 2.0 - 1.0), 7.0);
  float mask = smoothstep(0.35, 0.85, noise2(rp * 2.2 + 5.3));
  return strand * mask;
}

void main() {
  vec2 aspectUv = vec2(vUv.x * uAspect, vUv.y);
  float grain01 = fbm(aspectUv * 28.0);
  float microTooth01 = noise2(aspectUv * 165.0);
  float kozoFibers =
    fiberLayer(aspectUv * 6.5, 0.38) * 0.45 +
    fiberLayer(aspectUv * 8.2 + 3.1, -0.72) * 0.40 +
    fiberLayer(aspectUv * 5.1 + 7.4, 1.18) * 0.35;
  fragColor = vec4(grain01, microTooth01, clamp(kozoFibers * 0.8, 0.0, 1.0), 1.0);
}`;

  const FS_DISPLAY = `#version 300 es
precision highp float;
precision highp sampler2D;
in vec2 vUv;
uniform sampler2D uDyeTex;
uniform sampler2D uVelocityTex;
uniform sampler2D uBloomQuarter;
uniform sampler2D uBloomEighth;
uniform sampler2D uWashiTex;
uniform vec2 uDyeTexelSize;
uniform vec3 uBgTopRgb;
uniform vec3 uBgBotRgb;
uniform float uInkMode;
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

vec3 computeInkPigment(vec3 dye) {
  float maxC = max(dye.r, max(dye.g, dye.b));
  if (maxC < 0.0001) return vec3(0.05, 0.06, 0.08);
  vec3 normCol = dye / maxC;
  float minN = min(normCol.r, min(normCol.g, normCol.b));
  float chroma = 1.0 - minN;
  // Cool Echizen sumi charcoal/pine-soot vs mineral vermilion/ochre pigment
  vec3 sumiInk = mix(vec3(0.052, 0.058, 0.078), vec3(0.036, 0.045, 0.068), clamp((normCol.b - normCol.r) * 2.5 + 0.5, 0.0, 1.0));
  vec3 mineralInk = normCol * vec3(0.70, 0.48, 0.44);
  return mix(sumiInk, mineralInk, smoothstep(0.14, 0.68, chroma));
}

void main() {
  vec2 aspectUv = vec2(vUv.x * uAspect, vUv.y);
  vec2 vel = texture(uVelocityTex, vUv).xy;
  vec3 dye = max(texture(uDyeTex, vUv).rgb, vec3(0.0));
  vec3 b4 = max(texture(uBloomQuarter, vUv).rgb, vec3(0.0));
  vec3 b8 = max(texture(uBloomEighth, vUv).rgb, vec3(0.0));

  vec2 centered = (vUv - vec2(0.5, 0.52)) * vec2(max(uAspect, 1.0), max(1.0 / max(uAspect, 0.1), 1.0));
  float radialDist = length(centered);

  if (uInkMode > 0.5) {
    // --- Echizen Washi & Sumi Ink Absorption Mode ---
    vec3 paper = mix(uBgBotRgb, uBgTopRgb, smoothstep(0.0, 1.0, vUv.y));
    float centerLift = exp(-dot(centered, centered) * 2.2);
    paper *= mix(0.955, 1.02, centerLift);

    // Pre-baked Kozo mulberry fibers and fine paper grain
    vec3 washi = texture(uWashiTex, vUv).rgb;
    float grain = washi.r - 0.5;
    float microTooth = washi.g - 0.5;
    float kozoFibers = washi.b * 1.25;
    paper += vec3(0.018, 0.016, 0.011) * grain;
    paper += vec3(0.012, 0.011, 0.008) * microTooth;
    paper += vec3(0.030, 0.026, 0.019) * kozoFibers;

    // Sample neighborhood for wet-edge capillary bleeding (Nijimi)
    vec2 stepUv = uDyeTexelSize * 2.2;
    vec3 dL = max(texture(uDyeTex, vUv - vec2(stepUv.x, 0.0)).rgb, vec3(0.0));
    vec3 dR = max(texture(uDyeTex, vUv + vec2(stepUv.x, 0.0)).rgb, vec3(0.0));
    vec3 dB = max(texture(uDyeTex, vUv - vec2(0.0, stepUv.y)).rgb, vec3(0.0));
    vec3 dT = max(texture(uDyeTex, vUv + vec2(0.0, stepUv.y)).rgb, vec3(0.0));

    float c0 = mix(dot(dye, vec3(0.3, 0.59, 0.11)), max(dye.r, max(dye.g, dye.b)), 0.65);
    float cL = max(dL.r, max(dL.g, dL.b));
    float cR = max(dR.r, max(dR.g, dR.b));
    float cB = max(dB.r, max(dB.g, dB.b));
    float cT = max(dT.r, max(dT.g, dT.b));
    float grad = length(vec2(cR - cL, cT - cB));
    float wetRim = grad * smoothstep(0.015, 0.24, c0) * (0.65 + 0.7 * kozoFibers);

    vec3 bleedDye = mix(b4, b8, 0.48);
    float bleedConc = max(bleedDye.r, max(bleedDye.g, bleedDye.b)) * clamp(uBloomIntensity, 0.0, 1.5);
    float fiberWick = (kozoFibers * 0.18 + (grain + 0.5) * 0.06) * smoothstep(0.02, 0.4, c0 + bleedConc);

    float totalConc = c0 + wetRim * 0.48 + bleedConc * 0.34 + fiberWick;
    vec3 dominantDye = dye + bleedDye * 0.35;
    vec3 pigment = computeInkPigment(dominantDye);

    // Beer-Lambert optical ink absorption into warm Washi fibers
    float absorb = 1.0 - exp(-totalConc * 1.95);
    vec3 washPigment = mix(pigment * 1.35 + vec3(0.04, 0.05, 0.07), pigment, smoothstep(0.15, 0.85, absorb));
    vec3 inkFilter = mix(vec3(1.0), clamp(washPigment, 0.02, 0.96), clamp(absorb, 0.0, 0.965));
    vec3 color = paper * inkFilter;

    // Soft warm museum edge vignette + TPDF dither
    float vig = smoothstep(0.32, 1.18, radialDist);
    color *= mix(vec3(1.0), vec3(0.91, 0.88, 0.83), vig * 0.62);
    float wDither = (hash21(gl_FragCoord.xy) - hash21(gl_FragCoord.xy + vec2(37.0, 17.0))) * (0.65 / 255.0);
    color = clamp(color + wDither, 0.0, 1.0);
    fragColor = vec4(color, 1.0);
    return;
  }

  // --- Luminous Mode (Gold Lacquer / Crimson Volcano / Awa Indigo) ---
  vec3 bg = mix(uBgBotRgb, uBgTopRgb, smoothstep(0.0, 1.0, vUv.y));
  float stageGlow = exp(-dot(centered, centered) * 2.4);
  bg += mix(uBgBotRgb, uBgTopRgb, 0.65) * stageGlow * 0.45;

  // Optional water caustics light shafts (Indigo)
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

  // Optional bottom geothermal / magma ember glow (Crimson)
  if (uHeatGlow > 0.5) {
    vec2 heatUv = aspectUv + vel * 0.00018;
    float shimmer = fbm(vec2(heatUv.x * 4.2, heatUv.y * 3.0 - uTime * 0.45));
    float rising = pow(clamp(1.0 - vUv.y, 0.0, 1.0), 2.15);
    float pulse = 0.85 + 0.15 * sin(uTime * 1.45 + shimmer * 3.2);
    float xFocus = 0.55 + 0.45 * exp(-pow(vUv.x - 0.5, 2.0) * 3.2);
    vec3 ember = mix(vec3(0.75, 0.12, 0.03), vec3(1.0, 0.46, 0.08), shimmer * rising);
    bg += ember * rising * (0.38 + 0.48 * shimmer) * pulse * xFocus;
  }

  // Dye + velocity-guided silk sheen + dual-pass (1/4 + 1/8) bloom composite
  vec3 bloom = (b4 * 0.64 + b8 * 0.50) * max(uBloomIntensity, 0.0);
  vec3 coreDye = dye / (1.0 + 0.22 * max(dye - 0.4, 0.0));
  float speed = length(vel);
  float silkStrength = smoothstep(10.0, 260.0, speed);
  vec2 velDir = vel * (1.0 / max(speed, 1e-4));
  float dirReflect = 0.55 + 0.45 * clamp(dot(velDir, vec2(0.58, 0.81)), -1.0, 1.0);
  vec3 silkSheen = coreDye * silkStrength * dirReflect * 0.14;
  vec3 color = bg + coreDye * 1.08 + silkSheen + bloom;

  // Soft filmic shoulder to preserve warm bright highlights without harsh channel clipping
  color = color / (1.0 + 0.24 * max(color - 0.75, 0.0));

  // Subtle dark edge vignette
  float vignette = 1.0 - 0.34 * pow(clamp(radialDist * 0.92, 0.0, 1.2), 2.0);
  color *= clamp(vignette, 0.45, 1.0);

  // True 2-tap symmetric triangular dither to eliminate 8-bit gradient banding
  vec2 dSeed = gl_FragCoord.xy + fract(uTime) * 100.0;
  float dither = (hash21(dSeed) - hash21(dSeed + vec2(37.0, 17.0))) * (0.65 / 255.0);
  color = clamp(color + dither, 0.0, 1.0);
  fragColor = vec4(color, 1.0);
}`;

  // ---------------------------------------------------------------------------
  // WebGL2 Float / Half-Float Support Probing (Isolated Temporary Canvas)
  // ---------------------------------------------------------------------------

  function createShader(gl, type, source) {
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

  function createProgram(gl, vsSource, fsSource) {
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
    const uniforms = {};
    const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < count; i++) {
      const info = gl.getActiveUniform(program, i);
      if (info && info.name) {
        uniforms[info.name] = gl.getUniformLocation(program, info.name);
      }
    }
    return { program, uniforms };
  }

  function isRenderableFormat(gl, internalFormat, format, type) {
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

  function selectFloatFormats(gl) {
    const extColorFloat = gl.getExtension('EXT_color_buffer_float');
    const extColorHalf = gl.getExtension('EXT_color_buffer_half_float');
    const extFloatLinear = gl.getExtension('OES_texture_float_linear');
    gl.getExtension('OES_texture_half_float_linear');

    if (!extColorFloat && !extColorHalf) return null;

    // Prefer HALF_FLOAT (RGBA16F is natively LINEAR-filterable in core WebGL2)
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

    // Fallback to FLOAT only if linear filtering is supported
    if (extColorFloat && extFloatLinear && isRenderableFormat(gl, gl.RGBA32F, gl.RGBA, gl.FLOAT)) {
      const rgba = { internalFormat: gl.RGBA32F, format: gl.RGBA, type: gl.FLOAT };
      return { rgba, rg: rgba, r: rgba, linearFilter: true };
    }

    return null;
  }

  function probeWebGL2FloatSupport() {
    if (typeof document === 'undefined' || typeof document.createElement !== 'function') {
      return { supported: false };
    }
    let tempCanvas = null;
    let gl = null;
    try {
      tempCanvas = document.createElement('canvas');
      tempCanvas.width = 16;
      tempCanvas.height = 16;
      gl = tempCanvas.getContext('webgl2', {
        alpha: false,
        antialias: false,
        depth: false,
        stencil: false,
        preserveDrawingBuffer: true,
      });
      if (!gl) return { supported: false };

      const formats = selectFloatFormats(gl);
      if (!formats) return { supported: false };

      const testProg = createProgram(gl, VS_BASE, FS_CLEAR);
      if (!testProg) return { supported: false };
      gl.deleteProgram(testProg.program);

      return { supported: true };
    } catch (_) {
      return { supported: false };
    } finally {
      if (gl) {
        try {
          const loseExt = gl.getExtension('WEBGL_lose_context');
          if (loseExt) loseExt.loseContext();
        } catch (_) {
          // Ignore cleanup errors
        }
      }
      if (tempCanvas) {
        tempCanvas.width = 0;
        tempCanvas.height = 0;
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Built-in Canvas2D Fluid Fallback Engine
  // ---------------------------------------------------------------------------

  class Canvas2DFluidBackend {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = null;
      this.gridW = 48;
      this.gridH = 36;
      this.width = 800;
      this.height = 600;
      this.vx = null;
      this.vy = null;
      this.vx0 = null;
      this.vy0 = null;
      this.div = null;
      this.p = null;
      this.p0 = null;
      this.dyeR = null;
      this.dyeG = null;
      this.dyeB = null;
      this.dyeR0 = null;
      this.dyeG0 = null;
      this.dyeB0 = null;
      this.curlBuf = null;
      this.offCanvas = null;
      this.offCtx = null;
      this.offImg = null;
      this.paperPattern = null;
    }

    init(width, height) {
      if (!this.canvas || typeof this.canvas.getContext !== 'function') return false;
      this.ctx = this.canvas.getContext('2d', { alpha: false }) || this.canvas.getContext('2d');
      if (!this.ctx) return false;
      this.resize(width, height);
      return true;
    }

    resize(width, height) {
      this.width = Math.max(1, width);
      this.height = Math.max(1, height);
      const aspect = this.width / this.height;
      let gw;
      let gh;
      if (aspect >= 1) {
        gh = 44;
        gw = clamp(Math.round(gh * aspect), 24, 92);
      } else {
        gw = 44;
        gh = clamp(Math.round(gw / aspect), 24, 92);
      }
      if (this.vx && gw === this.gridW && gh === this.gridH) {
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
          if (!this.paperPattern) {
            this.paperPattern = this._buildPaperPattern();
          }
        } catch (_) {
          this.offCanvas = null;
          this.offCtx = null;
          this.offImg = null;
        }
      }
    }

    _buildPaperPattern() {
      if (typeof document === 'undefined' || !this.ctx || typeof this.ctx.createPattern !== 'function') {
        return null;
      }
      try {
        const pc = document.createElement('canvas');
        pc.width = 96;
        pc.height = 96;
        const pctx = pc.getContext('2d');
        if (!pctx) return null;
        pctx.clearRect(0, 0, 96, 96);
        let seed = 1337;
        const nextRand = function () {
          seed = (seed * 1664525 + 1013904223) >>> 0;
          return seed / 4294967296;
        };
        pctx.lineWidth = 0.7;
        for (let i = 0; i < 64; i++) {
          const x = nextRand() * 96;
          const y = nextRand() * 96;
          const ang = nextRand() * Math.PI * 2;
          const len = 8 + nextRand() * 18;
          pctx.strokeStyle = i % 2 === 0 ? 'rgba(130,115,92,0.06)' : 'rgba(255,250,240,0.10)';
          pctx.beginPath();
          pctx.moveTo(x, y);
          pctx.quadraticCurveTo(
            x + Math.cos(ang + 0.3) * len * 0.5,
            y + Math.sin(ang + 0.3) * len * 0.5,
            x + Math.cos(ang) * len,
            y + Math.sin(ang) * len
          );
          pctx.stroke();
        }
        return this.ctx.createPattern(pc, 'repeat');
      } catch (_) {
        return null;
      }
    }

    clear() {
      if (!this.vx) return;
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

    splat(nx, ny, vxPx, vyPx, r, g, b, radiusNorm, intensity) {
      if (!this.vx) return;
      const w = this.gridW;
      const h = this.gridH;
      const cx = nx * w;
      const cy = ny * h;
      const refGrid = Math.min(w, h);
      const rad = Math.max(1.2, radiusNorm * refGrid * 1.45);
      const invR2 = 1.0 / (rad * rad);

      const vxGrid = ((vxPx / Math.max(1, this.width)) * w) * 0.55 * clamp(intensity, 0.05, 1.8);
      const vyGrid = ((vyPx / Math.max(1, this.height)) * h) * 0.55 * clamp(intensity, 0.05, 1.8);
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

    _sampleBilinear(arr, x, y) {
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

    step(dt, settings) {
      if (!this.vx || dt <= 0) return;
      const w = this.gridW;
      const h = this.gridH;

      // 1. Curl & Vorticity confinement
      for (let y = 0; y < h; y++) {
        const yU = y > 0 ? y - 1 : 0;
        const yD = y < h - 1 ? y + 1 : h - 1;
        for (let x = 0; x < w; x++) {
          const xL = x > 0 ? x - 1 : 0;
          const xR = x < w - 1 ? x + 1 : w - 1;
          const idx = y * w + x;
          // Screen-space (+y down): curl = dvy/dx - dvx/dy
          this.curlBuf[idx] = 0.5 * ((this.vy[y * w + xR] - this.vy[y * w + xL]) - (this.vx[yD * w + x] - this.vx[yU * w + x]));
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

      // 2. Divergence & Pressure projection (10 iterations)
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
          this.div[idx] = 0.5 * ((R - L) + (D - U));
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

      // 3. Advect velocity & dye
      const velDecay = Math.exp(-(0.38 + settings.viscosity * 2.2) * dt);
      const dyeDecay = Math.exp(-Math.max(0, settings.dissipation) * dt);

      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const idx = y * w + x;
          const sx = x - this.vx[idx] * dt;
          const sy = y - this.vy[idx] * dt;
          this.vx0[idx] = this._sampleBilinear(this.vx, sx, sy) * velDecay;
          this.vy0[idx] = this._sampleBilinear(this.vy, sx, sy) * velDecay;
          this.dyeR0[idx] = Math.max(0, this._sampleBilinear(this.dyeR, sx, sy) * dyeDecay);
          this.dyeG0[idx] = Math.max(0, this._sampleBilinear(this.dyeG, sx, sy) * dyeDecay);
          this.dyeB0[idx] = Math.max(0, this._sampleBilinear(this.dyeB, sx, sy) * dyeDecay);
        }
      }

      let tmp = this.vx; this.vx = this.vx0; this.vx0 = tmp;
      tmp = this.vy; this.vy = this.vy0; this.vy0 = tmp;
      tmp = this.dyeR; this.dyeR = this.dyeR0; this.dyeR0 = tmp;
      tmp = this.dyeG; this.dyeG = this.dyeG0; this.dyeG0 = tmp;
      tmp = this.dyeB; this.dyeB = this.dyeB0; this.dyeB0 = tmp;
    }

    render(timeSec, renderCfg) {
      const ctx = this.ctx;
      if (!ctx) return;
      const cw = this.canvas.width || this.width;
      const ch = this.canvas.height || this.height;

      // 1. Background gradient
      if (typeof ctx.createLinearGradient === 'function') {
        const grad = ctx.createLinearGradient(0, 0, 0, ch);
        grad.addColorStop(0, rgb01ToCss(renderCfg.bgTopRgb));
        grad.addColorStop(1, rgb01ToCss(renderCfg.bgBotRgb));
        ctx.fillStyle = grad;
      } else {
        ctx.fillStyle = rgb01ToCss(renderCfg.bgTopRgb);
      }
      if (typeof ctx.fillRect === 'function') {
        ctx.fillRect(0, 0, cw, ch);
      }

      // 2. Optional caustics / heat glow / Washi paper overlay
      if (!renderCfg.inkMode && renderCfg.caustics && typeof ctx.createLinearGradient === 'function') {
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
      if (!renderCfg.inkMode && renderCfg.heatGlow && typeof ctx.createRadialGradient === 'function') {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const pulse = 0.26 + 0.06 * Math.sin(timeSec * 1.5);
        const rg = ctx.createRadialGradient(cw * 0.5, ch * 1.05, ch * 0.05, cw * 0.5, ch * 0.95, Math.max(cw, ch) * 0.65);
        rg.addColorStop(0, 'rgba(255,95,25,' + pulse.toFixed(3) + ')');
        rg.addColorStop(0.5, 'rgba(180,30,12,0.12)');
        rg.addColorStop(1, 'rgba(80,10,5,0)');
        ctx.fillStyle = rg;
        ctx.fillRect(0, 0, cw, ch);
        ctx.restore();
      }
      if (renderCfg.inkMode && this.paperPattern && typeof ctx.fillRect === 'function') {
        ctx.save();
        ctx.fillStyle = this.paperPattern;
        ctx.fillRect(0, 0, cw, ch);
        ctx.restore();
      }

      // 3. Fluid dye buffer composite
      if (this.offImg && this.offCtx && this.offCanvas) {
        const data = this.offImg.data;
        const len = this.gridW * this.gridH;
        if (renderCfg.inkMode) {
          for (let i = 0; i < len; i++) {
            const r = this.dyeR[i];
            const g = this.dyeG[i];
            const b = this.dyeB[i];
            const maxC = Math.max(r, g, b);
            const p = i * 4;
            if (maxC < 0.004) {
              data[p] = 255;
              data[p + 1] = 255;
              data[p + 2] = 255;
              data[p + 3] = 255;
              continue;
            }
            const nr = r / maxC;
            const ng = g / maxC;
            const nb = b / maxC;
            const chroma = 1.0 - Math.min(nr, ng, nb);
            const t = clamp((chroma - 0.14) / 0.54, 0, 1);
            const pigR = lerp(0.05, nr * 0.70, t);
            const pigG = lerp(0.06, ng * 0.48, t);
            const pigB = lerp(0.08, nb * 0.44, t);
            const absorb = clamp(1.0 - Math.exp(-maxC * 1.9), 0, 0.95);
            data[p] = Math.round(lerp(255, pigR * 255, absorb));
            data[p + 1] = Math.round(lerp(255, pigG * 255, absorb));
            data[p + 2] = Math.round(lerp(255, pigB * 255, absorb));
            data[p + 3] = 255;
          }
          this.offCtx.putImageData(this.offImg, 0, 0);
          ctx.save();
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          ctx.globalCompositeOperation = 'multiply';
          ctx.drawImage(this.offCanvas, 0, 0, cw, ch);
          ctx.restore();
        } else {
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
          if (renderCfg.bloomIntensity > 0.05) {
            ctx.globalAlpha = clamp(renderCfg.bloomIntensity * 0.45, 0, 0.75);
            ctx.drawImage(this.offCanvas, -cw * 0.01, -ch * 0.01, cw * 1.02, ch * 1.02);
          }
          ctx.restore();
        }
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Main FluidInk Class (WebGL2 Primary + Automatic Canvas2D Fallback)
  // ---------------------------------------------------------------------------

  class FluidInk {
    constructor(canvas) {
      this.canvas = canvas || null;
      this.gl = null;
      this.backend = null;
      this.c2d = null;
      this.initialized = false;
      this.contextLost = false;

      this.width = (canvas && canvas.width) || 800;
      this.height = (canvas && canvas.height) || 600;
      this.simWidth = 256;
      this.simHeight = 192;
      this.dyeWidth = 512;
      this.dyeHeight = 384;

      this.settings = {
        dissipation: 0.72,
        curl: 30,
        bloomIntensity: 0.78,
        viscosity: 0.15,
      };
      this.lastInkMode = 0;

      // WebGL2 resources
      this.formats = null;
      this.vao = null;
      this.vbo = null;
      this.programs = {};
      this.fbos = {};
      this._vpW = -1;
      this._vpH = -1;
      this._boundVao = null;
      this._renderCfg = {
        inkMode: 0,
        bgTopRgb: [0.02, 0.02, 0.03],
        bgBotRgb: [0.01, 0.01, 0.02],
        bloomIntensity: 0.72,
        caustics: false,
        heatGlow: false,
      };

      this._onContextLost = null;
      this._onContextRestored = null;
    }

    init() {
      if (!this.canvas || typeof this.canvas.getContext !== 'function') {
        return false;
      }
      if (this.initialized && this.backend) {
        return true;
      }

      // Probe WebGL2 + float/half-float FBO support on an isolated temp canvas first
      const probe = probeWebGL2FloatSupport();
      if (probe.supported) {
        const ok = this._initWebGL2();
        if (ok) {
          this.backend = 'WebGL2 GPU';
          this.initialized = true;
          return true;
        }
      }

      // Automatic aesthetic Canvas2D fallback
      const c2d = new Canvas2DFluidBackend(this.canvas);
      if (c2d.init(this.width, this.height)) {
        this.c2d = c2d;
        this.backend = 'Canvas2D';
        this.initialized = true;
        return true;
      }
      return false;
    }

    _initWebGL2() {
      try {
        const gl = this.canvas.getContext('webgl2', {
          alpha: false,
          antialias: false,
          depth: false,
          stencil: false,
          preserveDrawingBuffer: true,
        });
        if (!gl) return false;

        const formats = selectFloatFormats(gl);
        if (!formats) return false;

        this.gl = gl;
        this.formats = formats;

        // Fullscreen quad VAO/VBO
        const vao = gl.createVertexArray();
        const vbo = gl.createBuffer();
        gl.bindVertexArray(vao);
        gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
        gl.bufferData(
          gl.ARRAY_BUFFER,
          new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
          gl.STATIC_DRAW
        );
        gl.enableVertexAttribArray(0);
        gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
        this.vao = vao;
        this.vbo = vbo;
        this._boundVao = vao;

        // Compile all Navier-Stokes + Bloom + Washi Bake + Display shader programs
        const specs = {
          clear: FS_CLEAR,
          copy: FS_COPY,
          splat: FS_SPLAT,
          curl: FS_CURL,
          vorticity: FS_VORTICITY,
          divergence: FS_DIVERGENCE,
          pressure: FS_PRESSURE,
          gradientSubtract: FS_GRADIENT_SUBTRACT,
          advection: FS_ADVECTION,
          bloomPrefilter: FS_BLOOM_PREFILTER,
          blur: FS_BLUR,
          washiBake: FS_WASHI_BAKE,
          display: FS_DISPLAY,
        };
        const keys = Object.keys(specs);
        for (let i = 0; i < keys.length; i++) {
          const key = keys[i];
          const prog = createProgram(gl, VS_BASE, specs[key]);
          if (!prog) {
            this._disposeWebGL2Resources();
            return false;
          }
          this.programs[key] = prog;
        }

        if (!this._buildAllFBOs(false)) {
          this._disposeWebGL2Resources();
          return false;
        }

        this._attachContextListeners();
        return true;
      } catch (_) {
        this._disposeWebGL2Resources();
        return false;
      }
    }

    _attachContextListeners() {
      if (!this.canvas || typeof this.canvas.addEventListener !== 'function') return;
      if (!this._onContextLost) {
        this._onContextLost = (e) => {
          if (e && typeof e.preventDefault === 'function') e.preventDefault();
          this.contextLost = true;
        };
        this._onContextRestored = () => {
          this.contextLost = false;
          this.programs = {};
          this.fbos = {};
          this._initWebGL2();
        };
        this.canvas.addEventListener('webglcontextlost', this._onContextLost, false);
        this.canvas.addEventListener('webglcontextrestored', this._onContextRestored, false);
      }
    }

    _createFBO(w, h, fmtSpec, filter) {
      const gl = this.gl;
      const tex = gl.createTexture();
      const fbo = gl.createFramebuffer();
      if (!tex || !fbo) return null;

      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        fmtSpec.internalFormat,
        w,
        h,
        0,
        fmtSpec.format,
        fmtSpec.type,
        null
      );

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
        attach: (unit) => {
          gl.activeTexture(gl.TEXTURE0 + unit);
          gl.bindTexture(gl.TEXTURE_2D, tex);
          return unit;
        },
      };
    }

    _createDoubleFBO(w, h, fmtSpec, filter) {
      let a = this._createFBO(w, h, fmtSpec, filter);
      let b = this._createFBO(w, h, fmtSpec, filter);
      if (!a || !b) {
        this._deleteFBO(a);
        this._deleteFBO(b);
        return null;
      }
      return {
        width: w,
        height: h,
        texelSizeX: 1.0 / w,
        texelSizeY: 1.0 / h,
        get read() {
          return a;
        },
        set read(v) {
          a = v;
        },
        get write() {
          return b;
        },
        set write(v) {
          b = v;
        },
        swap() {
          const t = a;
          a = b;
          b = t;
        },
      };
    }

    _deleteFBO(target) {
      if (!target || !this.gl) return;
      if (target.read || target.write) {
        this._deleteFBO(target.read);
        this._deleteFBO(target.write);
        return;
      }
      if (target.fbo) this.gl.deleteFramebuffer(target.fbo);
      if (target.texture) this.gl.deleteTexture(target.texture);
    }

    _disposeWebGL2Resources() {
      const gl = this.gl;
      if (!gl) return;
      Object.keys(this.fbos).forEach((k) => this._deleteFBO(this.fbos[k]));
      this.fbos = {};
      Object.keys(this.programs).forEach((k) => {
        if (this.programs[k] && this.programs[k].program) {
          gl.deleteProgram(this.programs[k].program);
        }
      });
      this.programs = {};
      if (this.vbo) gl.deleteBuffer(this.vbo);
      if (this.vao) gl.deleteVertexArray(this.vao);
      this.vbo = null;
      this.vao = null;
      this._vpW = -1;
      this._vpH = -1;
      this._boundVao = null;
    }

    _computeTargetResolutions() {
      const canvasW = Math.max(1, (this.gl && this.gl.drawingBufferWidth) || this.canvas.width || this.width);
      const canvasH = Math.max(1, (this.gl && this.gl.drawingBufferHeight) || this.canvas.height || this.height);
      const aspect = canvasW / canvasH;

      let simW;
      let simH;
      if (aspect >= 1) {
        simH = SIM_BASE_RES;
        simW = clamp(Math.round(simH * aspect), 64, 512);
      } else {
        simW = SIM_BASE_RES;
        simH = clamp(Math.round(simW / aspect), 64, 512);
      }

      const shortCanvas = Math.min(canvasW, canvasH);
      const dyeShort = clamp(Math.round(shortCanvas), 320, DYE_MAX_SHORT_SIDE);
      let dyeW;
      let dyeH;
      if (aspect >= 1) {
        dyeH = dyeShort;
        dyeW = clamp(Math.round(dyeH * aspect), 320, 1536);
      } else {
        dyeW = dyeShort;
        dyeH = clamp(Math.round(dyeW / aspect), 320, 1536);
      }

      return {
        canvasW,
        canvasH,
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

    _copyIntoFBO(srcFBO, dstFBO) {
      if (!srcFBO || !dstFBO || !this.programs.copy) return;
      const gl = this.gl;
      const p = this.programs.copy;
      gl.useProgram(p.program);
      gl.uniform1i(p.uniforms.uTexture, srcFBO.attach(0));
      this._blit(dstFBO);
    }

    _buildAllFBOs(preserveContent) {
      const gl = this.gl;
      const res = this._computeTargetResolutions();
      this.simWidth = res.simW;
      this.simHeight = res.simH;
      this.dyeWidth = res.dyeW;
      this.dyeHeight = res.dyeH;

      const oldFbos = this.fbos;
      const filter = this.formats.linearFilter ? gl.LINEAR : gl.NEAREST;

      const velocity = this._createDoubleFBO(res.simW, res.simH, this.formats.rg, filter);
      const dye = this._createDoubleFBO(res.dyeW, res.dyeH, this.formats.rgba, filter);
      const divergence = this._createFBO(res.simW, res.simH, this.formats.r, gl.NEAREST);
      const curl = this._createFBO(res.simW, res.simH, this.formats.r, gl.NEAREST);
      const pressure = this._createDoubleFBO(res.simW, res.simH, this.formats.r, gl.NEAREST);

      const bloomQuarter = this._createFBO(res.bloom4W, res.bloom4H, this.formats.rgba, filter);
      const bloomQuarterTemp = this._createFBO(res.bloom4W, res.bloom4H, this.formats.rgba, filter);
      const bloomEighth = this._createFBO(res.bloom8W, res.bloom8H, this.formats.rgba, filter);
      const bloomEighthTemp = this._createFBO(res.bloom8W, res.bloom8H, this.formats.rgba, filter);
      const washiTex = this._createFBO(
        res.canvasW,
        res.canvasH,
        { internalFormat: gl.RGBA8, format: gl.RGBA, type: gl.UNSIGNED_BYTE },
        gl.LINEAR
      );

      const next = {
        velocity,
        dye,
        divergence,
        curl,
        pressure,
        bloomQuarter,
        bloomQuarterTemp,
        bloomEighth,
        bloomEighthTemp,
        washiTex,
      };

      const allValid = Object.keys(next).every((k) => Boolean(next[k]));
      if (!allValid) {
        Object.keys(next).forEach((k) => this._deleteFBO(next[k]));
        this._vpW = -1;
        this._vpH = -1;
        return false;
      }

      this._vpW = -1;
      this._vpH = -1;
      this._boundVao = null;

      if (this.programs.washiBake && next.washiTex) {
        const pWashi = this.programs.washiBake;
        gl.disable(gl.BLEND);
        gl.useProgram(pWashi.program);
        gl.uniform1f(pWashi.uniforms.uAspect, res.canvasW / Math.max(1, res.canvasH));
        this._blit(next.washiTex);
      }

      if (preserveContent && oldFbos.dye && oldFbos.velocity) {
        this._copyIntoFBO(oldFbos.velocity.read, next.velocity.read);
        this._copyIntoFBO(oldFbos.dye.read, next.dye.read);
      }

      Object.keys(oldFbos).forEach((k) => this._deleteFBO(oldFbos[k]));
      this.fbos = next;
      return true;
    }

    _blit(target) {
      const gl = this.gl;
      let vw;
      let vh;
      if (!target) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        vw = gl.drawingBufferWidth || this.canvas.width;
        vh = gl.drawingBufferHeight || this.canvas.height;
      } else {
        gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
        vw = target.width;
        vh = target.height;
      }
      if (this._vpW !== vw || this._vpH !== vh) {
        gl.viewport(0, 0, vw, vh);
        this._vpW = vw;
        this._vpH = vh;
      }
      if (this._boundVao !== this.vao) {
        gl.bindVertexArray(this.vao);
        this._boundVao = this.vao;
      }
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }

    resize(width, height) {
      const w = Math.max(1, Number(width) || 1);
      const h = Math.max(1, Number(height) || 1);
      if (!Number.isFinite(w) || !Number.isFinite(h)) return;

      // Preserve pre-configured HiDPI backing store if caller resized canvas with DPR first
      if (this.canvas) {
        const curW = this.canvas.width || 0;
        const curH = this.canvas.height || 0;
        const ratioX = curW / w;
        const ratioY = curH / h;
        const dpr = typeof window !== 'undefined' && window.devicePixelRatio ? window.devicePixelRatio : 1;
        const matchesDprBacking =
          curW > 0 &&
          curH > 0 &&
          ratioX >= 1.15 &&
          ratioX <= 3.5 &&
          Math.abs(ratioX - ratioY) < 0.03 &&
          Math.abs(ratioX - dpr) < 0.25;

        if (!matchesDprBacking && (Math.abs(curW - Math.round(w)) > 1 || Math.abs(curH - Math.round(h)) > 1)) {
          this.canvas.width = Math.round(w);
          this.canvas.height = Math.round(h);
        }
      }

      this.width = w;
      this.height = h;

      if (this.backend === 'WebGL2 GPU' && this.gl && !this.contextLost) {
        const res = this._computeTargetResolutions();
        if (
          !this.fbos.dye ||
          !this.fbos.washiTex ||
          this.fbos.washiTex.width !== res.canvasW ||
          this.fbos.washiTex.height !== res.canvasH ||
          this.fbos.dye.width !== res.dyeW ||
          this.fbos.dye.height !== res.dyeH ||
          this.fbos.bloomQuarter.width !== res.bloom4W ||
          this.fbos.bloomQuarter.height !== res.bloom4H
        ) {
          this._buildAllFBOs(true);
        }
      } else if (this.backend === 'Canvas2D' && this.c2d) {
        this.c2d.resize(w, h);
      }
    }

    splat(nx, ny, vxPx, vyPx, r, g, b, radiusNorm = 0.025, intensity = 1.0) {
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

      if (this.backend !== 'WebGL2 GPU' || !this.gl || !this.fbos.velocity || !this.fbos.dye) return;

      const gl = this.gl;
      const prog = this.programs.splat;
      const glX = safeNx;
      const glY = 1.0 - safeNy;

      const refDim = Math.max(1, Math.min(this.width, this.height));
      const aspectX = this.width / refDim;
      const aspectY = this.height / refDim;

      // Convert px/sec (+x right, +y down) -> WebGL sim-texel/sec (+x right, +y up)
      const velScale = 0.55 * clamp(safeIntensity, 0.05, 1.8);
      const vxSim = (safeVx / Math.max(1, this.width)) * this.simWidth * velScale;
      const vySim = (-safeVy / Math.max(1, this.height)) * this.simHeight * velScale;

      gl.useProgram(prog.program);
      gl.uniform2f(prog.uniforms.uPoint, glX, glY);
      gl.uniform2f(prog.uniforms.uAspectScale, aspectX, aspectY);
      gl.uniform1f(prog.uniforms.uRadius, safeRadius);
      gl.uniform1f(prog.uniforms.uMaxSpeed, MAX_SIM_VEL_TEXELS);

      // 1. Splat velocity
      gl.uniform1i(prog.uniforms.uTarget, this.fbos.velocity.read.attach(0));
      gl.uniform3f(prog.uniforms.uSplatValue, vxSim, vySim, 0.0);
      gl.uniform1f(prog.uniforms.uIsVelocity, 1.0);
      this._blit(this.fbos.velocity.write);
      this.fbos.velocity.swap();

      // 2. Splat dye
      const dyeGain = 0.65 * safeIntensity;
      gl.uniform1i(prog.uniforms.uTarget, this.fbos.dye.read.attach(0));
      gl.uniform3f(prog.uniforms.uSplatValue, safeR * dyeGain, safeG * dyeGain, safeB * dyeGain);
      gl.uniform1f(prog.uniforms.uIsVelocity, 0.0);
      this._blit(this.fbos.dye.write);
      this.fbos.dye.swap();
    }

    step(dt, timeSec) {
      if (!this.initialized || this.contextLost) return;
      if (!Number.isFinite(dt) || dt <= 0) return;
      const safeDt = clamp(dt, 0.0005, 0.033);
      void timeSec;

      if (this.backend === 'Canvas2D' && this.c2d) {
        this.c2d.step(safeDt, this.settings);
        return;
      }

      if (this.backend !== 'WebGL2 GPU' || !this.gl || !this.fbos.velocity) return;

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
      this._blit(f.curl);

      // 2. Vorticity Confinement
      gl.useProgram(p.vorticity.program);
      gl.uniform2f(p.vorticity.uniforms.uTexelSize, simTx, simTy);
      gl.uniform1i(p.vorticity.uniforms.uVelocity, f.velocity.read.attach(0));
      gl.uniform1i(p.vorticity.uniforms.uCurl, f.curl.attach(1));
      gl.uniform1f(p.vorticity.uniforms.uCurlStrength, this.settings.curl);
      gl.uniform1f(p.vorticity.uniforms.uDt, safeDt);
      gl.uniform1f(p.vorticity.uniforms.uMaxSpeed, MAX_SIM_VEL_TEXELS);
      this._blit(f.velocity.write);
      f.velocity.swap();

      // 3. Divergence
      gl.useProgram(p.divergence.program);
      gl.uniform2f(p.divergence.uniforms.uTexelSize, simTx, simTy);
      gl.uniform1i(p.divergence.uniforms.uVelocity, f.velocity.read.attach(0));
      this._blit(f.divergence);

      // 4. Pressure warm-start & Jacobi (18 iterations)
      gl.useProgram(p.clear.program);
      gl.uniform1i(p.clear.uniforms.uTexture, f.pressure.read.attach(0));
      gl.uniform1f(p.clear.uniforms.uValue, 0.8);
      this._blit(f.pressure.write);
      f.pressure.swap();

      gl.useProgram(p.pressure.program);
      gl.uniform2f(p.pressure.uniforms.uTexelSize, simTx, simTy);
      gl.uniform1i(p.pressure.uniforms.uDivergence, f.divergence.attach(1));
      for (let i = 0; i < JACOBI_ITERATIONS; i++) {
        gl.uniform1i(p.pressure.uniforms.uPressure, f.pressure.read.attach(0));
        this._blit(f.pressure.write);
        f.pressure.swap();
      }

      // 5. Gradient Subtract
      gl.useProgram(p.gradientSubtract.program);
      gl.uniform2f(p.gradientSubtract.uniforms.uTexelSize, simTx, simTy);
      gl.uniform1i(p.gradientSubtract.uniforms.uPressure, f.pressure.read.attach(0));
      gl.uniform1i(p.gradientSubtract.uniforms.uVelocity, f.velocity.read.attach(1));
      this._blit(f.velocity.write);
      f.velocity.swap();

      // 6. Advection (Velocity with viscous diffusion, then Dye)
      const velDissipation = 0.35 + this.settings.viscosity * 2.2;
      const viscAlpha = clamp(this.settings.viscosity * safeDt * 7.5, 0.0, 0.20);

      gl.useProgram(p.advection.program);
      gl.uniform2f(p.advection.uniforms.uVelTexelSize, simTx, simTy);
      gl.uniform2f(p.advection.uniforms.uSourceTexelSize, simTx, simTy);
      gl.uniform1i(p.advection.uniforms.uVelocity, f.velocity.read.attach(0));
      gl.uniform1i(p.advection.uniforms.uSource, f.velocity.read.attach(1));
      gl.uniform1f(p.advection.uniforms.uDt, safeDt);
      gl.uniform1f(p.advection.uniforms.uDissipation, velDissipation);
      gl.uniform1f(p.advection.uniforms.uDiffusionAlpha, viscAlpha);
      gl.uniform1f(p.advection.uniforms.uIsVelocity, 1.0);
      this._blit(f.velocity.write);
      f.velocity.swap();

      const dyeDiff = this.lastInkMode > 0.5 ? 0.016 : 0.0;
      gl.uniform2f(p.advection.uniforms.uSourceTexelSize, f.dye.texelSizeX, f.dye.texelSizeY);
      gl.uniform1i(p.advection.uniforms.uVelocity, f.velocity.read.attach(0));
      gl.uniform1i(p.advection.uniforms.uSource, f.dye.read.attach(1));
      gl.uniform1f(p.advection.uniforms.uDissipation, this.settings.dissipation);
      gl.uniform1f(p.advection.uniforms.uDiffusionAlpha, dyeDiff);
      gl.uniform1f(p.advection.uniforms.uIsVelocity, 0.0);
      this._blit(f.dye.write);
      f.dye.swap();
    }

    _resolveRenderConfig(options) {
      const opts = options && typeof options === 'object' ? options : {};
      const theme = getThemeFallback(opts.themeId);
      const inkMode =
        opts.inkMode !== undefined
          ? opts.inkMode
            ? 1
            : 0
          : theme.inkMode !== undefined
          ? theme.inkMode
            ? 1
            : 0
          : theme.isLightPaper
          ? 1
          : 0;

      const bgTopRgb = isFiniteRgb(opts.bgTopRgb) ? opts.bgTopRgb : theme.bgTopRgb;
      const bgBotRgb = isFiniteRgb(opts.bgBotRgb) ? opts.bgBotRgb : theme.bgBotRgb;
      const bloomEnabled = opts.bloom !== false;
      const rawBloom = Number.isFinite(opts.bloomIntensity)
        ? opts.bloomIntensity
        : this.settings.bloomIntensity;
      const bloomIntensity = bloomEnabled ? clamp(rawBloom, 0, 3.0) : 0.0;
      const caustics = opts.caustics !== undefined ? Boolean(opts.caustics) : theme.id === 'indigo';
      const heatGlow = opts.heatGlow !== undefined ? Boolean(opts.heatGlow) : theme.id === 'crimson';

      const out = this._renderCfg;
      out.inkMode = inkMode;
      out.bgTopRgb = bgTopRgb;
      out.bgBotRgb = bgBotRgb;
      out.bloomIntensity = bloomIntensity;
      out.caustics = caustics;
      out.heatGlow = heatGlow;
      return out;
    }

    render(timeSec, options) {
      if (!this.initialized || this.contextLost) return;
      const safeTime = Number.isFinite(timeSec) ? timeSec : 0;
      const cfg = this._resolveRenderConfig(options);
      this.lastInkMode = cfg.inkMode;

      if (this.backend === 'Canvas2D' && this.c2d) {
        this.c2d.render(safeTime, cfg);
        return;
      }

      if (this.backend !== 'WebGL2 GPU' || !this.gl || !this.fbos.dye) return;

      const gl = this.gl;
      const f = this.fbos;
      const p = this.programs;
      gl.disable(gl.BLEND);

      // Bloom Prefilter + 2-pass Separable Gaussian Blur (1/4 & 1/8)
      if (cfg.bloomIntensity > 0.001) {
        // 1. Prefilter -> 1/4 res
        gl.useProgram(p.bloomPrefilter.program);
        gl.uniform1i(p.bloomPrefilter.uniforms.uTexture, f.dye.read.attach(0));
        gl.uniform1f(p.bloomPrefilter.uniforms.uThreshold, 0.22);
        gl.uniform1f(p.bloomPrefilter.uniforms.uKnee, 0.35);
        gl.uniform1f(p.bloomPrefilter.uniforms.uInkMode, cfg.inkMode);
        this._blit(f.bloomQuarter);

        // 2. 2-pass Separable Gaussian Blur at 1/4 res (H then V)
        gl.useProgram(p.blur.program);
        gl.uniform1i(p.blur.uniforms.uTexture, f.bloomQuarter.attach(0));
        gl.uniform2f(p.blur.uniforms.uDirection, f.bloomQuarter.texelSizeX, 0.0);
        this._blit(f.bloomQuarterTemp);

        gl.uniform1i(p.blur.uniforms.uTexture, f.bloomQuarterTemp.attach(0));
        gl.uniform2f(p.blur.uniforms.uDirection, 0.0, f.bloomQuarter.texelSizeY);
        this._blit(f.bloomQuarter);

        // 3. Downsample 1/4 -> 1/8 res
        gl.useProgram(p.copy.program);
        gl.uniform1i(p.copy.uniforms.uTexture, f.bloomQuarter.attach(0));
        this._blit(f.bloomEighth);

        // 4. 2-pass Separable Gaussian Blur at 1/8 res (H then V)
        gl.useProgram(p.blur.program);
        gl.uniform1i(p.blur.uniforms.uTexture, f.bloomEighth.attach(0));
        gl.uniform2f(p.blur.uniforms.uDirection, f.bloomEighth.texelSizeX, 0.0);
        this._blit(f.bloomEighthTemp);

        gl.uniform1i(p.blur.uniforms.uTexture, f.bloomEighthTemp.attach(0));
        gl.uniform2f(p.blur.uniforms.uDirection, 0.0, f.bloomEighth.texelSizeY);
        this._blit(f.bloomEighth);
      }

      // 5. Display Composite onto Canvas
      const aspect = this.width / Math.max(1, this.height);
      gl.useProgram(p.display.program);
      gl.uniform1i(p.display.uniforms.uDyeTex, f.dye.read.attach(0));
      gl.uniform1i(p.display.uniforms.uVelocityTex, f.velocity.read.attach(1));
      gl.uniform1i(p.display.uniforms.uBloomQuarter, f.bloomQuarter.attach(2));
      gl.uniform1i(p.display.uniforms.uBloomEighth, f.bloomEighth.attach(3));
      if (p.display.uniforms.uWashiTex && f.washiTex) {
        gl.uniform1i(p.display.uniforms.uWashiTex, f.washiTex.attach(4));
      }
      gl.uniform2f(p.display.uniforms.uDyeTexelSize, f.dye.texelSizeX, f.dye.texelSizeY);
      gl.uniform3f(p.display.uniforms.uBgTopRgb, cfg.bgTopRgb[0], cfg.bgTopRgb[1], cfg.bgTopRgb[2]);
      gl.uniform3f(p.display.uniforms.uBgBotRgb, cfg.bgBotRgb[0], cfg.bgBotRgb[1], cfg.bgBotRgb[2]);
      gl.uniform1f(p.display.uniforms.uInkMode, cfg.inkMode);
      gl.uniform1f(p.display.uniforms.uBloomIntensity, cfg.bloomIntensity);
      gl.uniform1f(p.display.uniforms.uCaustics, cfg.caustics ? 1.0 : 0.0);
      gl.uniform1f(p.display.uniforms.uHeatGlow, cfg.heatGlow ? 1.0 : 0.0);
      gl.uniform1f(p.display.uniforms.uTime, safeTime);
      gl.uniform1f(p.display.uniforms.uAspect, aspect);
      this._blit(null);
    }

    setSettings(opts) {
      if (!opts || typeof opts !== 'object') return;
      if (Number.isFinite(opts.dissipation)) {
        this.settings.dissipation = clamp(opts.dissipation, 0.0, 5.0);
      }
      if (Number.isFinite(opts.curl)) {
        this.settings.curl = clamp(opts.curl, 0.0, 120.0);
      }
      if (Number.isFinite(opts.bloomIntensity)) {
        this.settings.bloomIntensity = clamp(opts.bloomIntensity, 0.0, 3.0);
      }
      if (Number.isFinite(opts.viscosity)) {
        this.settings.viscosity = clamp(opts.viscosity, 0.0, 2.0);
      }
    }

    clear() {
      if (!this.initialized) return;
      if (this.backend === 'Canvas2D' && this.c2d) {
        this.c2d.clear();
        return;
      }
      if (this.backend !== 'WebGL2 GPU' || !this.gl || this.contextLost) return;
      const gl = this.gl;
      gl.disable(gl.BLEND);
      gl.clearColor(0, 0, 0, 1);
      const targets = [
        this.fbos.velocity && this.fbos.velocity.read,
        this.fbos.velocity && this.fbos.velocity.write,
        this.fbos.dye && this.fbos.dye.read,
        this.fbos.dye && this.fbos.dye.write,
        this.fbos.divergence,
        this.fbos.curl,
        this.fbos.pressure && this.fbos.pressure.read,
        this.fbos.pressure && this.fbos.pressure.write,
        this.fbos.bloomQuarter,
        this.fbos.bloomQuarterTemp,
        this.fbos.bloomEighth,
        this.fbos.bloomEighthTemp,
      ];
      for (let i = 0; i < targets.length; i++) {
        const t = targets[i];
        if (!t) continue;
        gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo);
        gl.viewport(0, 0, t.width, t.height);
        gl.clear(gl.COLOR_BUFFER_BIT);
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      this._vpW = -1;
      this._vpH = -1;
    }

    getBackendName() {
      return this.backend || 'Canvas2D';
    }
  }

  M.FluidInk = FluidInk;
})(typeof window !== 'undefined' ? window : globalThis);
