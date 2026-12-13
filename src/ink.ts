import { mulberry32 } from './rng';

/**
 * 墨演出(ハイブリッド) — WebGL2。
 *
 *  序・破: 本物の墨拡散シミュレーション。状態(墨濃度)をフレームバッファに持ち、
 *          毎フレーム前フレームを読んでラプラシアン拡散を反復(ping-pong)。
 *          中心にポタッと落ちた墨が、和紙の透過率に沿って指状ににじみ広がり、
 *          やがて乾いて(蒸発)白く引く。
 *  急:     引いた紙の上に、毛筆の穂先が紋を一筆書きで書き上げる。
 *          書き上がったら呼び出し側が本物の SVG へクロスフェードする。
 *
 * メモリ: 状態テクスチャ2枚(半精度)で約1MB。計算は演出中のみ。
 */

const SIM_RES = 320;
const STEP_MS = 8;
const BLOOM_MS = 700; // 拡散がポタッ→広がって引くまで(700msに調整)
const REDGE = 0.92; // 花弁の先端半径(uv空間)

function brushSec(n: number): number {
  return 0.5 + Math.max(3, n) * 0.05;
}
/** 拡散フェーズの長さ(ms) */
export function bloomDurationMs(): number {
  return BLOOM_MS;
}
/** 演出全体(拡散 + 筆)の長さ(ms)。main 側のクロスフェード同期に使う */
export function brushDurationMs(n: number): number {
  return BLOOM_MS + brushSec(n) * 1000;
}

/* ---------------- shaders ---------------- */

const VERT = `#version 300 es
layout(location = 0) in vec2 p;
void main() { gl_Position = vec4(p, 0.0, 1.0); }
`;

const NOISE = `
float hash(vec2 p){ p=fract(p*vec2(123.34,345.45)); p+=dot(p,p+34.345); return fract(p.x*p.y); }
float noise(vec2 x){ vec2 i=floor(x),f=fract(x);
  float a=hash(i),b=hash(i+vec2(1,0)),c=hash(i+vec2(0,1)),d=hash(i+vec2(1,1));
  vec2 u=f*f*f*(f*(f*6.0-15.0)+10.0); return mix(mix(a,b,u.x),mix(c,d,u.x),u.y); }
float fbm(vec2 p){ float v=0.0,a=0.5; for(int i=0;i<4;i++){v+=a*noise(p);p=p*2.02+11.3;a*=0.5;} return v; }
`;

// 拡散の状態更新(9点ラプラシアンで等方的に。十字に伸びないように)
const SIM_FRAG = `#version 300 es
precision highp float;
out vec4 outColor;
uniform sampler2D uState;
uniform vec2 uTexel;
uniform float uDiff, uFront, uLevel, uEvap;
${NOISE}
float S(vec2 uv){ return texture(uState, uv).r; }
void main(){
  vec2 uv = gl_FragCoord.xy * uTexel;
  float c = S(uv);
  vec2 dx = vec2(uTexel.x, 0.0), dy = vec2(0.0, uTexel.y);
  // 等方ラプラシアン(直交 + 斜め)
  float ortho = S(uv+dx)+S(uv-dx)+S(uv+dy)+S(uv-dy);
  float diag = S(uv+dx+dy)+S(uv+dx-dy)+S(uv-dx+dy)+S(uv-dx-dy);
  float lap = 0.2*ortho + 0.05*diag - c;
  float perm = 0.45 + 0.55*fbm(uv*7.0);
  c += uDiff * perm * lap;

  // 広がる墨溜まり(源)。縁は繊維で指状ににじむ
  vec2 q = uv*2.0-1.0;
  vec2 warp = q + (vec2(fbm(q*2.4+3.1), fbm(q*2.4+9.2))-0.5)*0.4;
  float fill = smoothstep(uFront, uFront-0.16, length(warp)) * uLevel;
  c = max(c, fill);

  c *= (1.0 - uEvap);                         // 乾き
  c *= 1.0 - smoothstep(0.97, 1.04, length(q)); // 紋場の外には出さない
  outColor = vec4(clamp(c,0.0,1.0),0.0,0.0,1.0);
}
`;

// 拡散の表示(墨濃度 → 和紙の上の墨色)
const DISP_FRAG = `#version 300 es
precision highp float;
out vec4 outColor;
uniform sampler2D uState;
uniform vec2 uTexel, uRes;
uniform vec3 uInk, uInkThin;
${NOISE}
void main(){
  vec2 uv = gl_FragCoord.xy / uRes;
  float c = texture(uState, uv).r;
  float lap = (texture(uState,uv+vec2(uTexel.x,0)).r + texture(uState,uv-vec2(uTexel.x,0)).r
             + texture(uState,uv+vec2(0,uTexel.y)).r + texture(uState,uv-vec2(0,uTexel.y)).r) - 4.0*c;
  float rim = clamp(-lap*6.0, 0.0, 1.0);
  float grain = 0.9 + 0.1*fbm(uv*22.0);
  vec3 col = mix(uInkThin, uInk, smoothstep(0.06,0.5,c));
  col = max(col*grain - rim*0.12, vec3(0.0));
  float alpha = smoothstep(0.02,0.2,c) * 0.95;
  outColor = vec4(col, alpha);
}
`;

// 毛筆で紋を書く(単パス。紋マスクの形に沿って穂先が運筆)
const BRUSH_FRAG = `#version 300 es
precision highp float;
out vec4 outColor;
uniform vec2 uRes;
uniform sampler2D uCrest;
uniform int uN;
uniform float uBaseRot, uSpin, uProgress, uHeadOn;
uniform vec2 uHead, uHeadDir;
uniform vec3 uInk, uInkThin;
const float TAU = 6.2831853;
const float REDGE = ${REDGE};
${NOISE}
void main(){
  vec2 fc = gl_FragCoord.xy / uRes;
  vec2 cuv = vec2(fc.x, 1.0 - fc.y);
  float coverage = texture(uCrest, cuv).r;
  vec2 uv = fc*2.0-1.0; uv.y=-uv.y;
  float r = length(uv);
  float ang = atan(uv.x, uv.y);
  float fn = float(uN);
  float a = (ang - uBaseRot)*uSpin + 3.1415926/fn;
  a = a - TAU*floor(a/TAU);
  float sIdx = floor(a/TAU*fn);
  float across = fract(a/TAU*fn);
  float dry = clamp(r/REDGE, 0.0, 1.0);
  float tHit = (sIdx + 0.5*dry)/fn;
  float p = uProgress;
  float reached = smoothstep(tHit-0.006, tHit+0.012, p);
  float streak = fbm(vec2(across*13.0, r*7.0+sIdx));
  float kasure = 1.0 - dry*0.55*smoothstep(0.45,0.95,streak);
  float laid = coverage * reached * kasure;
  float wetFront = smoothstep(tHit-0.05,tHit,p)*(1.0-smoothstep(tHit,tHit+0.06,p));

  vec2 d = uv - uHead;
  float al = dot(d, uHeadDir);
  float pe = dot(d, vec2(-uHeadDir.y, uHeadDir.x));
  float tipLen = 0.17;
  float taper = clamp((tipLen-al)/(tipLen+0.11),0.0,1.0);
  float hw = 0.052*taper;
  float hair = 0.78+0.22*sin(pe*140.0);
  float tip = smoothstep(hw, hw*0.15, abs(pe)) * step(al, tipLen) * smoothstep(-0.16,-0.1,al) * hair * uHeadOn;

  float inkA = max(laid, tip*0.92);
  if(inkA < 0.004){ outColor = vec4(0.0); return; }
  vec3 col = mix(uInkThin, uInk, smoothstep(0.1,0.7,coverage));
  col -= (wetFront*0.13 + tip*0.1);
  float grain = 0.92 + 0.08*fbm(uv*9.0);
  col = max(col*grain, vec3(0.0));
  outColor = vec4(col, clamp(inkA,0.0,1.0)*0.97);
}
`;

/* ---------------- bloom 係数 / 筆の穂先 ---------------- */

function smooth(e0: number, e1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

// 拡散フェーズの係数(bp = 0..1)。紋は保持せず、最後は白く引き切る
function bloomCoeffs(bp: number): { diff: number; front: number; level: number; evap: number } {
  const front = 0.1 + smooth(0.0, 0.5, bp) * 1.15;
  const level = bp < 0.45 ? 0.95 : 0.0;
  const diff = 0.16 * (1 - smooth(0.55, 0.9, bp));
  const evap = smooth(0.5, 0.62, bp) * 0.12; // 後半で一気に乾く
  return { diff, front, level, evap };
}

interface BrushPlan { n: number; baseRot: number; spin: number }
function composeBrush(seed: number, n: number): BrushPlan {
  const rng = mulberry32(seed ^ 0x5bf03635);
  return { n: Math.max(3, n), baseRot: rng() * Math.PI * 2, spin: rng() < 0.5 ? 1 : -1 };
}
function headAt(plan: BrushPlan, p: number): { x: number; y: number; dx: number; dy: number; on: number } {
  const { n, baseRot, spin } = plan;
  const seg = Math.min(p, 0.99999) * n;
  const k = Math.floor(seg);
  const local = seg - k;
  const out = local < 0.5;
  const hr = (out ? local / 0.5 : 1 - (local - 0.5) / 0.5) * REDGE;
  const ang = baseRot + (spin * (2 * Math.PI * k)) / n;
  const s = Math.sin(ang), c = Math.cos(ang);
  const sign = out ? 1 : -1;
  const on = Math.min(1, p * 14) * (1 - Math.max(0, (p - 0.94) / 0.06));
  return { x: hr * s, y: hr * c, dx: s * sign, dy: c * sign, on: Math.max(0, on) };
}

/* ---------------- renderer ---------------- */

export interface InkBurst { cancel(): void }
export interface InkHandle extends InkBurst { total: number }

interface Renderer {
  ok: boolean;
  setCrest(src: TexImageSource): void;
  setBrush(seed: number, n: number): void;
  setColors(ink: [number, number, number], thin: [number, number, number]): void;
  resetBloom(): void;
  bloomTo(sec: number): void;
  brushAt(p: number): void;
  clear(): void;
}

/**
 * コンパイル結果はここでは照会しない。
 * getShaderParameter(COMPILE_STATUS) はドライバの完了待ちを強制するので、
 * 1本ずつ聞くとコンパイルが直列化してしまう。結果は linkAll でまとめて回収する。
 */
function compile(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader {
  const sh = gl.createShader(type)!;
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  return sh;
}

/**
 * 全プログラムのリンクを投げてから結果を回収する。
 * KHR_parallel_shader_compile が効く環境では各シェーダが並行してコンパイルされ、
 * 初回に一度だけ発生する停止時間がまとまって短くなる。
 */
function linkAll(gl: WebGL2RenderingContext, frags: string[]): WebGLProgram[] {
  const progs = frags.map((frag) => {
    const p = gl.createProgram()!;
    gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, VERT));
    gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, frag));
    gl.linkProgram(p);
    return p;
  });
  for (const p of progs) {
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? 'link');
  }
  return progs;
}

const renderers = new WeakMap<HTMLCanvasElement, Renderer>();
const warmed = new WeakSet<HTMLCanvasElement>();

function getRenderer(canvas: HTMLCanvasElement): Renderer {
  const cached = renderers.get(canvas);
  if (cached) return cached;
  const broken: Renderer = { ok: false, setCrest() {}, setBrush() {}, setColors() {}, resetBloom() {}, bloomTo() {}, brushAt() {}, clear() {} };

  let gl: WebGL2RenderingContext | null;
  try {
    const debug = location.search.includes('debug=ink');
    gl = canvas.getContext('webgl2', { premultipliedAlpha: false, alpha: true, preserveDrawingBuffer: debug });
  } catch {
    gl = null;
  }
  if (!gl) { renderers.set(canvas, broken); return broken; }

  const hasFloat = !!gl.getExtension('EXT_color_buffer_float');
  const internal = hasFloat ? gl.RGBA16F : gl.RGBA8;
  const ftype = hasFloat ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE;
  gl.getExtension('KHR_parallel_shader_compile'); // 有効化するだけでリンクが並行化する

  let simProg: WebGLProgram, dispProg: WebGLProgram, brushProg: WebGLProgram;
  try {
    [simProg, dispProg, brushProg] = linkAll(gl, [SIM_FRAG, DISP_FRAG, BRUSH_FRAG]);
  } catch (e) {
    console.warn('ink: shader unavailable', e);
    renderers.set(canvas, broken);
    return broken;
  }

  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  const mkTarget = (): { tex: WebGLTexture; fbo: WebGLFramebuffer } => {
    const tex = gl!.createTexture()!;
    gl!.bindTexture(gl!.TEXTURE_2D, tex);
    gl!.texParameteri(gl!.TEXTURE_2D, gl!.TEXTURE_WRAP_S, gl!.CLAMP_TO_EDGE);
    gl!.texParameteri(gl!.TEXTURE_2D, gl!.TEXTURE_WRAP_T, gl!.CLAMP_TO_EDGE);
    gl!.texParameteri(gl!.TEXTURE_2D, gl!.TEXTURE_MIN_FILTER, gl!.LINEAR);
    gl!.texParameteri(gl!.TEXTURE_2D, gl!.TEXTURE_MAG_FILTER, gl!.LINEAR);
    gl!.texImage2D(gl!.TEXTURE_2D, 0, internal, SIM_RES, SIM_RES, 0, gl!.RGBA, ftype, null);
    const fbo = gl!.createFramebuffer()!;
    gl!.bindFramebuffer(gl!.FRAMEBUFFER, fbo);
    gl!.framebufferTexture2D(gl!.FRAMEBUFFER, gl!.COLOR_ATTACHMENT0, gl!.TEXTURE_2D, tex, 0);
    return { tex, fbo };
  };
  let a = mkTarget();
  let b = mkTarget();

  const crestTex = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, crestTex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));

  const INK: [number, number, number] = [0x21 / 255, 0x1c / 255, 0x14 / 255];
  const THIN: [number, number, number] = [0x45 / 255, 0x40 / 255, 0x34 / 255];
  const texel = 1 / SIM_RES;

  gl.useProgram(simProg);
  const si = {
    state: gl.getUniformLocation(simProg, 'uState'), texel: gl.getUniformLocation(simProg, 'uTexel'),
    diff: gl.getUniformLocation(simProg, 'uDiff'), front: gl.getUniformLocation(simProg, 'uFront'),
    level: gl.getUniformLocation(simProg, 'uLevel'), evap: gl.getUniformLocation(simProg, 'uEvap'),
  };
  gl.uniform1i(si.state, 0);
  gl.uniform2f(si.texel, texel, texel);

  gl.useProgram(dispProg);
  const di = {
    state: gl.getUniformLocation(dispProg, 'uState'), texel: gl.getUniformLocation(dispProg, 'uTexel'),
    res: gl.getUniformLocation(dispProg, 'uRes'), ink: gl.getUniformLocation(dispProg, 'uInk'),
    thin: gl.getUniformLocation(dispProg, 'uInkThin'),
  };
  gl.uniform1i(di.state, 0);
  gl.uniform2f(di.texel, texel, texel);
  gl.uniform3f(di.ink, ...INK);
  gl.uniform3f(di.thin, ...THIN);

  gl.useProgram(brushProg);
  const bi = {
    res: gl.getUniformLocation(brushProg, 'uRes'), crest: gl.getUniformLocation(brushProg, 'uCrest'),
    n: gl.getUniformLocation(brushProg, 'uN'), baseRot: gl.getUniformLocation(brushProg, 'uBaseRot'),
    spin: gl.getUniformLocation(brushProg, 'uSpin'), prog: gl.getUniformLocation(brushProg, 'uProgress'),
    head: gl.getUniformLocation(brushProg, 'uHead'), headDir: gl.getUniformLocation(brushProg, 'uHeadDir'),
    headOn: gl.getUniformLocation(brushProg, 'uHeadOn'), ink: gl.getUniformLocation(brushProg, 'uInk'),
    thin: gl.getUniformLocation(brushProg, 'uInkThin'),
  };
  gl.uniform1i(bi.crest, 1);
  gl.uniform3f(bi.ink, ...INK);
  gl.uniform3f(bi.thin, ...THIN);

  let brush: BrushPlan = { n: 6, baseRot: 0, spin: 1 };
  let simSec = 0;

  const sizeCanvas = (): void => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = canvas.getBoundingClientRect();
    const side = Math.max(2, Math.round(Math.min(rect.width, rect.height) * dpr));
    if (canvas.width !== side) { canvas.width = side; canvas.height = side; }
  };
  const clearTarget = (t: { fbo: WebGLFramebuffer }): void => {
    gl!.bindFramebuffer(gl!.FRAMEBUFFER, t.fbo);
    gl!.viewport(0, 0, SIM_RES, SIM_RES);
    gl!.clearColor(0, 0, 0, 1);
    gl!.clear(gl!.COLOR_BUFFER_BIT);
  };
  const clearScreen = (): void => {
    gl!.bindFramebuffer(gl!.FRAMEBUFFER, null);
    gl!.viewport(0, 0, canvas.width, canvas.height);
    gl!.clearColor(0, 0, 0, 0);
    gl!.clear(gl!.COLOR_BUFFER_BIT);
  };

  const step = (): void => {
    const k = bloomCoeffs(Math.min(1, simSec / (BLOOM_MS / 1000)));
    gl!.useProgram(simProg);
    gl!.bindVertexArray(vao);
    gl!.disable(gl!.BLEND);
    gl!.bindFramebuffer(gl!.FRAMEBUFFER, b.fbo);
    gl!.viewport(0, 0, SIM_RES, SIM_RES);
    gl!.activeTexture(gl!.TEXTURE0);
    gl!.bindTexture(gl!.TEXTURE_2D, a.tex);
    gl!.uniform1f(si.diff, k.diff);
    gl!.uniform1f(si.front, k.front);
    gl!.uniform1f(si.level, k.level);
    gl!.uniform1f(si.evap, k.evap);
    gl!.drawArrays(gl!.TRIANGLES, 0, 3);
    [a, b] = [b, a];
    simSec += STEP_MS / 1000;
  };
  const displayBloom = (): void => {
    gl!.useProgram(dispProg);
    gl!.bindVertexArray(vao);
    gl!.uniform2f(di.res, canvas.width, canvas.height);
    clearScreen();
    gl!.enable(gl!.BLEND);
    gl!.blendFuncSeparate(gl!.SRC_ALPHA, gl!.ONE_MINUS_SRC_ALPHA, gl!.ONE, gl!.ONE_MINUS_SRC_ALPHA);
    gl!.activeTexture(gl!.TEXTURE0);
    gl!.bindTexture(gl!.TEXTURE_2D, a.tex);
    gl!.drawArrays(gl!.TRIANGLES, 0, 3);
  };

  const renderer: Renderer = {
    ok: true,
    setCrest(src: TexImageSource): void {
      gl!.activeTexture(gl!.TEXTURE1);
      gl!.bindTexture(gl!.TEXTURE_2D, crestTex);
      gl!.texImage2D(gl!.TEXTURE_2D, 0, gl!.RGBA, gl!.RGBA, gl!.UNSIGNED_BYTE, src);
    },
    setBrush(seed: number, n: number): void {
      sizeCanvas();
      brush = composeBrush(seed, n);
      gl!.useProgram(brushProg);
      gl!.uniform1i(bi.n, brush.n);
      gl!.uniform1f(bi.baseRot, brush.baseRot);
      gl!.uniform1f(bi.spin, brush.spin);
    },
    setColors(ink: [number, number, number], thin: [number, number, number]): void {
      gl!.useProgram(dispProg);
      gl!.uniform3f(di.ink, ...ink);
      gl!.uniform3f(di.thin, ...thin);
      gl!.useProgram(brushProg);
      gl!.uniform3f(bi.ink, ...ink);
      gl!.uniform3f(bi.thin, ...thin);
    },
    resetBloom(): void {
      sizeCanvas();
      simSec = 0;
      clearTarget(a);
      clearTarget(b);
    },
    bloomTo(target: number): void {
      let guard = 0;
      while (simSec < target && guard < 4000) { step(); guard++; }
      displayBloom();
    },
    brushAt(p: number): void {
      const h = headAt(brush, p);
      const len = Math.hypot(h.dx, h.dy) || 1;
      gl!.useProgram(brushProg);
      gl!.bindVertexArray(vao);
      gl!.uniform2f(bi.res, canvas.width, canvas.height);
      gl!.uniform1f(bi.prog, p);
      gl!.uniform2f(bi.head, h.x, h.y);
      gl!.uniform2f(bi.headDir, h.dx / len, h.dy / len);
      gl!.uniform1f(bi.headOn, h.on);
      clearScreen();
      gl!.enable(gl!.BLEND);
      gl!.blendFuncSeparate(gl!.SRC_ALPHA, gl!.ONE_MINUS_SRC_ALPHA, gl!.ONE, gl!.ONE_MINUS_SRC_ALPHA);
      gl!.activeTexture(gl!.TEXTURE1);
      gl!.bindTexture(gl!.TEXTURE_2D, crestTex);
      gl!.drawArrays(gl!.TRIANGLES, 0, 3);
    },
    clear(): void { clearScreen(); },
  };

  renderers.set(canvas, renderer);
  return renderer;
}

/* ---------------- public ---------------- */

const NOOP: InkHandle = { cancel() {}, total: 0 };

/**
 * WebGL の初期化を、演出が始まる前の暇な時間に済ませておく。
 *
 * コンテキスト生成・シェーダのコンパイル/リンク・ドライバのパイプライン生成は
 * 初回だけで数百ms かかる同期処理で(冷えた GPU プロセスでは実測 650ms 超)、
 * これを演出中に踏むとメインスレッドが止まり、詠唱と墨の拍子が丸ごと崩れる。
 * 2回目以降はキャッシュに当たって即座に返る。
 *
 * @returns この canvas で墨演出が使えるか
 */
export function warmInk(canvas: HTMLCanvasElement): boolean {
  const r = getRenderer(canvas);
  if (!r.ok || warmed.has(canvas)) return r.ok;
  warmed.add(canvas);
  // パイプライン生成はプログラムごとに最初の drawArrays で走る。
  // 3本すべてを一度だけ空打ちし、同じタスク内で消すので画面には出ない。
  r.setBrush(0, 6);
  r.resetBloom();
  r.bloomTo(STEP_MS / 1000); // sim + disp
  r.brushAt(0); // brush
  r.clear();
  return true;
}

export function playInkBurst(
  canvas: HTMLCanvasElement,
  opts: {
    seed: number;
    n: number;
    /**
     * 墨が落ち始める絶対時刻(performance.now() 基準)。
     * 相対遅延にすると、マスク生成や GL 初期化にかかった時間だけ墨だけが後ろへ
     * ずれ、WAAPI で組んだ他の演出と拍子が合わなくなる。演出全体で同じ時計を使う。
     */
    startAt: number;
    durationMs: number;
    crest?: TexImageSource;
    freezeAt?: number;
    inkRgb?: [number, number, number];
    inkThinRgb?: [number, number, number];
  },
): InkHandle {
  const r = getRenderer(canvas);
  if (!r.ok || !opts.crest) return NOOP;
  r.setColors(
    opts.inkRgb ?? [0x21 / 255, 0x1c / 255, 0x14 / 255],
    opts.inkThinRgb ?? [0x45 / 255, 0x40 / 255, 0x34 / 255],
  );
  r.setCrest(opts.crest);
  r.setBrush(opts.seed, opts.n);

  const bloomSec = BLOOM_MS / 1000;
  const brushDur = brushSec(opts.n);
  const total = bloomSec + brushDur;

  // 経過秒 → 描画(拡散フェーズ or 筆フェーズ)
  const renderAt = (elapsed: number): void => {
    if (elapsed < bloomSec) {
      r.bloomTo(elapsed);
    } else {
      r.brushAt(Math.min(1, (elapsed - bloomSec) / brushDur));
    }
  };

  if (opts.freezeAt !== undefined) {
    if (opts.freezeAt < bloomSec) {
      r.resetBloom();
      r.bloomTo(opts.freezeAt);
    } else {
      r.brushAt(Math.min(1, (opts.freezeAt - bloomSec) / brushDur));
    }
    return { cancel: () => r.clear(), total };
  }

  let raf = 0;
  let cancelled = false;
  let bloomStarted = false;
  const durSec = opts.durationMs / 1000;

  // 経過は常に startAt からの絶対差で測る。開始が遅れても、その時刻に本来
  // 描かれているべき位相から描き始めるので、他の演出と重なることがない。
  const tick = (now: number): void => {
    if (cancelled) return;
    const elapsed = (now - opts.startAt) / 1000;
    if (elapsed >= durSec) { r.clear(); return; }
    if (elapsed >= 0) {
      if (elapsed < bloomSec && !bloomStarted) { r.resetBloom(); bloomStarted = true; }
      renderAt(elapsed);
    }
    raf = requestAnimationFrame(tick);
  };

  const startTimer = window.setTimeout(() => {
    if (!cancelled) raf = requestAnimationFrame(tick);
  }, Math.max(0, opts.startAt - performance.now()));

  return {
    total,
    cancel(): void {
      cancelled = true;
      clearTimeout(startTimer);
      cancelAnimationFrame(raf);
      r.clear();
    },
  };
}

/** 紋(SVG文字列)から白=墨のマスク画像を作る */
export async function renderCrestMask(svgString: string, size = 360): Promise<HTMLCanvasElement> {
  const url = URL.createObjectURL(new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' }));
  try {
    const img = new Image();
    img.decoding = 'async';
    await new Promise<void>((res, rej) => {
      img.onload = () => res();
      img.onerror = () => rej(new Error('crest mask load failed'));
      img.src = url;
    });
    // 先にデコードを済ませておくと、続く drawImage がラスタライズを抱えずに済む
    await img.decode().catch(() => undefined);
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    c.getContext('2d')!.drawImage(img, 0, 0, size, size);
    return c;
  } finally {
    URL.revokeObjectURL(url);
  }
}
