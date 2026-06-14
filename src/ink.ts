import { mulberry32 } from './rng';

/**
 * 筆紋 — WebGL2 による「毛筆で紋を書き上げる」表現。
 *
 * 完成した紋(SVG)をマスク画像として受け取り、その形に沿って墨を置いていく。
 * 穂先(尖った筆先)が中心から各花弁へ連続して運ばれ(一筆書き)、通り過ぎた所に
 * 墨が定着する。先端へ向かうほど墨がかすれ(かすれ)、運筆の直後は濃く(濡れ際)、
 * 中心や交点には墨がたまる。書き上がったら呼び出し側が本物の SVG へクロスフェードする。
 *
 * 性能/安定: WebGL コンテキストは1キャンバスにつき一度だけ作り、以後使い回す。
 */

const REDGE = 0.92; // 花弁の先端半径(uv空間)

const VERT = `#version 300 es
in vec2 p;
void main() { gl_Position = vec4(p, 0.0, 1.0); }
`;

const FRAG = `#version 300 es
precision highp float;
out vec4 outColor;

uniform vec2 uRes;
uniform float uTime;
uniform sampler2D uCrest;  // 紋のマスク(白=墨)
uniform int uN;            // 運筆数(対称数)
uniform float uBaseRot;    // 書き始めの角度
uniform float uSpin;       // 書き回り(+1/-1)
uniform float uProgress;   // 0..1(運筆全体の進み)
uniform vec2 uHead;        // 穂先の位置(uv空間, 上=+y)
uniform vec2 uHeadDir;     // 穂先の進行方向(単位)
uniform float uHeadOn;     // 穂先の表示量
uniform vec3 uInk;
uniform vec3 uInkThin;

const float TAU = 6.2831853;
const float REDGE = ${REDGE};

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 345.45));
  p += dot(p, p + 34.345);
  return fract(p.x * p.y);
}
float noise(vec2 x) {
  vec2 i = floor(x), f = fract(x);
  float a = hash(i), b = hash(i + vec2(1, 0)), c = hash(i + vec2(0, 1)), d = hash(i + vec2(1, 1));
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { v += a * noise(p); p = p * 2.02 + 11.3; a *= 0.5; }
  return v;
}

void main() {
  vec2 fc = gl_FragCoord.xy / uRes;
  vec2 cuv = vec2(fc.x, 1.0 - fc.y);
  float coverage = texture(uCrest, cuv).r;

  vec2 uv = fc * 2.0 - 1.0;
  uv.y = -uv.y;
  float r = length(uv);
  float ang = atan(uv.x, uv.y);
  float fn = float(uN);

  // 花弁(扇)を割り出し、その中心に運筆を合わせる
  float a = (ang - uBaseRot) * uSpin + 3.1415926 / fn;
  a = a - TAU * floor(a / TAU);
  float sIdx = floor(a / TAU * fn);
  float across = fract(a / TAU * fn);          // 0..1 花弁を横切る位置
  float dry = clamp(r / REDGE, 0.0, 1.0);       // 0=中心 1=先端

  // この画素が筆に書かれる時刻(中心から外へ運ぶ往路で置かれる)
  float tHit = (sIdx + 0.5 * dry) / fn;
  float p = uProgress;
  float reached = smoothstep(tHit - 0.006, tHit + 0.012, p); // 運筆が通り過ぎたら墨が乗る

  // かすれ: 先端側ほど墨が擦れて抜ける。放射に走る筋
  float streak = fbm(vec2(across * 13.0, r * 7.0 + sIdx));
  float kasure = 1.0 - dry * 0.55 * smoothstep(0.45, 0.95, streak);

  float laid = coverage * reached * kasure;

  // 濡れ際: 運筆の直後は濃い
  float wetFront = smoothstep(tHit - 0.05, tHit, p) * (1.0 - smoothstep(tHit, tHit + 0.06, p));
  // 墨だまり: 中心・交点(r 小)
  float pool = (1.0 - dry) * (1.0 - dry) * 0.18;

  // 穂先(毛筆の筆先): 進行方向へ尖る涙滴 + 毛筋。紋の形に依らず少しだけ乗る
  vec2 d = uv - uHead;
  float al = dot(d, uHeadDir);                  // 進行方向(+が前方)
  float pe = dot(d, vec2(-uHeadDir.y, uHeadDir.x));
  float tipLen = 0.17;
  float taper = clamp((tipLen - al) / (tipLen + 0.11), 0.0, 1.0); // 後方太く前方へ尖る
  float hw = 0.052 * taper;
  float hair = 0.78 + 0.22 * sin(pe * 140.0);   // 毛筋
  float tip = smoothstep(hw, hw * 0.15, abs(pe)) * step(al, tipLen) * smoothstep(-0.16, -0.1, al) * hair;
  tip *= uHeadOn;

  float inkA = max(laid, tip * 0.92);
  if (inkA < 0.004) { outColor = vec4(0.0); return; }

  vec3 col = mix(uInkThin, uInk, smoothstep(0.1, 0.7, coverage));
  col -= (wetFront * 0.13 + pool + tip * 0.1);
  float grain = 0.92 + 0.08 * fbm(uv * 9.0);
  col = max(col * grain, vec3(0.0));

  float alpha = clamp(inkA, 0.0, 1.0) * 0.97;
  outColor = vec4(col, alpha);
}
`;

export interface InkBurst {
  cancel(): void;
}
export interface InkHandle extends InkBurst {
  total: number; // 全運筆が走り終えるまでの秒(クロスフェード同期用)
}

interface StrokePlan {
  n: number;
  baseRot: number;
  spin: number;
  total: number; // 秒
}

/** 運筆の編成を名前のシードと対称数から決定論的に作る */
function composeStrokes(seed: number, n: number): StrokePlan {
  const rng = mulberry32(seed ^ 0x5bf03635);
  const baseRot = rng() * Math.PI * 2;
  const spin = rng() < 0.5 ? 1 : -1;
  return { n, baseRot, spin, total: brushDurationSec(n) };
}

function brushDurationSec(n: number): number {
  return 0.45 + n * 0.055;
}

/** 筆書きの所要時間(ms)。main 側のクロスフェード同期に使う */
export function brushDurationMs(n: number): number {
  return brushDurationSec(Math.max(3, n)) * 1000;
}

/** 進み p(0..1) における穂先の位置・向き・表示量(中心⇄花弁の往復運筆) */
function headAt(plan: StrokePlan, p: number): { x: number; y: number; dx: number; dy: number; on: number } {
  const { n, baseRot, spin } = plan;
  const seg = Math.min(p, 0.99999) * n;
  const k = Math.floor(seg);
  const local = seg - k;
  const out = local < 0.5;
  const hr = (out ? local / 0.5 : 1 - (local - 0.5) / 0.5) * REDGE;
  const ang = baseRot + (spin * (2 * Math.PI * k)) / n;
  const s = Math.sin(ang), c = Math.cos(ang);
  const sign = out ? 1 : -1;
  // 書き始め/書き終わりは穂先を伏せる
  const on = Math.min(1, p * 14) * (1 - Math.max(0, (p - 0.94) / 0.06));
  return { x: hr * s, y: hr * c, dx: s * sign, dy: c * sign, on: Math.max(0, on) };
}

interface Renderer {
  setStrokes(seed: number, n: number): StrokePlan;
  setCrest(src: TexImageSource): void;
  draw(t: number): void;
  clear(): void;
  ok: boolean;
}

function compile(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader {
  const sh = gl.createShader(type)!;
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    throw new Error(gl.getShaderInfoLog(sh) ?? 'shader compile error');
  }
  return sh;
}

const renderers = new WeakMap<HTMLCanvasElement, Renderer>();

function getRenderer(canvas: HTMLCanvasElement): Renderer {
  const cached = renderers.get(canvas);
  if (cached) return cached;

  const broken: Renderer = {
    setStrokes: (_s, n) => ({ n, baseRot: 0, spin: 1, total: brushDurationSec(n) }),
    setCrest() {},
    draw() {},
    clear() {},
    ok: false,
  };

  let gl: WebGL2RenderingContext | null;
  try {
    // preserveDrawingBuffer は描画バッファのコピーを常時保持し最適化も切るため
    // GPU メモリ/負荷を食う。デバッグ(凍結フレームの読み出し)時だけ有効にする。
    const debug = location.search.includes('debug=ink');
    gl = canvas.getContext('webgl2', {
      premultipliedAlpha: false,
      alpha: true,
      antialias: true,
      preserveDrawingBuffer: debug,
    });
  } catch {
    gl = null;
  }
  if (!gl) {
    renderers.set(canvas, broken);
    return broken;
  }

  let program: WebGLProgram;
  try {
    program = gl.createProgram()!;
    gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, VERT));
    gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error(gl.getProgramInfoLog(program) ?? 'link error');
    }
  } catch (e) {
    console.warn('ink: shader unavailable', e);
    renderers.set(canvas, broken);
    return broken;
  }

  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(program, 'p');
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

  gl.useProgram(program);
  gl.enable(gl.BLEND);
  gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

  const tex = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));

  const U = (name: string): WebGLUniformLocation | null => gl!.getUniformLocation(program, name);
  const uTime = U('uTime');
  const uRes = U('uRes');
  const uN = U('uN');
  const uBaseRot = U('uBaseRot');
  const uSpin = U('uSpin');
  const uProgress = U('uProgress');
  const uHead = U('uHead');
  const uHeadDir = U('uHeadDir');
  const uHeadOn = U('uHeadOn');
  gl.uniform1i(U('uCrest'), 0);
  gl.uniform3f(U('uInk'), 0x21 / 255, 0x1c / 255, 0x14 / 255);
  gl.uniform3f(U('uInkThin'), 0x45 / 255, 0x40 / 255, 0x34 / 255);

  let cur: StrokePlan = { n: 6, baseRot: 0, spin: 1, total: brushDurationSec(6) };

  const resize = (): void => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = canvas.getBoundingClientRect();
    const side = Math.max(2, Math.round(Math.min(rect.width, rect.height) * dpr));
    if (canvas.width !== side) {
      canvas.width = side;
      canvas.height = side;
    }
    gl!.viewport(0, 0, canvas.width, canvas.height);
    gl!.uniform2f(uRes, canvas.width, canvas.height);
  };

  const renderer: Renderer = {
    ok: true,
    setStrokes(seed: number, n: number): StrokePlan {
      resize();
      cur = composeStrokes(seed, Math.max(3, n));
      gl!.uniform1i(uN, cur.n);
      gl!.uniform1f(uBaseRot, cur.baseRot);
      gl!.uniform1f(uSpin, cur.spin);
      return cur;
    },
    setCrest(src: TexImageSource): void {
      gl!.activeTexture(gl!.TEXTURE0);
      gl!.bindTexture(gl!.TEXTURE_2D, tex);
      gl!.texImage2D(gl!.TEXTURE_2D, 0, gl!.RGBA, gl!.RGBA, gl!.UNSIGNED_BYTE, src);
    },
    draw(t: number): void {
      const p = Math.max(0, Math.min(1, t / cur.total));
      const h = headAt(cur, p);
      const len = Math.hypot(h.dx, h.dy) || 1;
      gl!.clearColor(0, 0, 0, 0);
      gl!.clear(gl!.COLOR_BUFFER_BIT);
      gl!.uniform1f(uTime, t);
      gl!.uniform1f(uProgress, p);
      gl!.uniform2f(uHead, h.x, h.y);
      gl!.uniform2f(uHeadDir, h.dx / len, h.dy / len);
      gl!.uniform1f(uHeadOn, h.on);
      gl!.drawArrays(gl!.TRIANGLES, 0, 3);
    },
    clear(): void {
      gl!.clearColor(0, 0, 0, 0);
      gl!.clear(gl!.COLOR_BUFFER_BIT);
    },
  };

  renderers.set(canvas, renderer);
  return renderer;
}

const NOOP: InkHandle = { cancel() {}, total: 0 };

/**
 * 筆紋を一度だけ再生する。
 * @param opts.crest 紋のマスク画像(白=墨)。形に沿って筆を運ぶ
 * @param opts.n 対称数 / opts.delayMs 開始待ち / opts.durationMs 自走長
 * @param opts.freezeAt 指定時は当該秒の1フレームだけ凍結描画(デバッグ)
 */
export function playInkBurst(
  canvas: HTMLCanvasElement,
  opts: {
    seed: number;
    n: number;
    delayMs: number;
    durationMs: number;
    crest?: TexImageSource;
    freezeAt?: number;
  },
): InkHandle {
  const r = getRenderer(canvas);
  if (!r.ok || !opts.crest) return NOOP;
  const plan = r.setStrokes(opts.seed, opts.n);
  r.setCrest(opts.crest);

  if (opts.freezeAt !== undefined) {
    r.draw(opts.freezeAt);
    return { cancel: () => r.clear(), total: plan.total };
  }

  let raf = 0;
  let startT = 0;
  let cancelled = false;
  const durSec = opts.durationMs / 1000;

  const tick = (now: number): void => {
    if (cancelled) return;
    if (!startT) startT = now;
    const t = (now - startT) / 1000;
    if (t >= durSec) {
      r.clear();
      return;
    }
    r.draw(t);
    raf = requestAnimationFrame(tick);
  };

  const startTimer = window.setTimeout(() => {
    if (!cancelled) raf = requestAnimationFrame(tick);
  }, Math.max(0, opts.delayMs));

  return {
    total: plan.total,
    cancel(): void {
      cancelled = true;
      clearTimeout(startTimer);
      cancelAnimationFrame(raf);
      r.clear();
    },
  };
}

/** 紋(SVG文字列)から白=墨のマスク画像を作る。筆紋のテクスチャに使う */
export async function renderCrestMask(svgString: string, size = 360): Promise<HTMLCanvasElement> {
  const url = URL.createObjectURL(new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' }));
  try {
    const img = new Image();
    await new Promise<void>((res, rej) => {
      img.onload = () => res();
      img.onerror = () => rej(new Error('crest mask load failed'));
      img.src = url;
    });
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    c.getContext('2d')!.drawImage(img, 0, 0, size, size);
    return c;
  } finally {
    URL.revokeObjectURL(url);
  }
}
