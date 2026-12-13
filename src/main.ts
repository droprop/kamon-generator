import './style.css';
import { ELEMENTS, type ElementSpec } from './elements';
import { generateKamon, normalizeName, type KamonParams } from './params';
import {
  buildKamon,
  createKamonSvgElement,
  type GeneratedKamon,
  type KamonRenderColors,
} from './kamon-engine';
import {
  FluidSimulation,
  breatheElementalAura,
  burstElementalContour,
  createClimaxSurgeState,
  startElementalClimaxSurge,
  stepElementalClimaxSurge,
  type AuraState,
} from './fluid';
import { FXLayer } from './fx-layer';
import {
  bloomDurationMs,
  brushDurationMs,
  playInkBurst,
  renderCrestMask,
  warmInk,
  type InkHandle,
} from './ink';
import { exportPng, exportSvg } from './export';
import {
  createRevealTimeline,
  createStageInteractive,
  playInvertFlip,
  playPageEntrance,
  reducedMotion,
  resetRevealVisuals,
  revealResultContainer,
  setupActionButtons,
  setupInputMotion,
  setupMagneticPrimaryButton,
  showToast,
  type RevealElements,
} from './motion';

/** マスク生成・WebGL準備の上限待ち時間(ms) */
const GATE_MS = 400;

const fluidCanvas = document.getElementById('fluid-canvas') as HTMLCanvasElement;
const fxCanvas = document.getElementById('fx-canvas') as HTMLCanvasElement;
const climaxFlashEl = document.getElementById('climax-flash') as HTMLElement;
const ambientSvg = document.querySelector<SVGSVGElement>('.ambient svg');
const emblemEl = document.querySelector('header .emblem') as HTMLElement;
const riteEl = document.querySelector('header .rite') as HTMLElement;
const titleEl = document.querySelector('header h1') as HTMLElement;
const leadEl = document.querySelector('header .lead') as HTMLElement;
const headerRuleEl = document.getElementById('header-rule') as HTMLElement;

const form = document.getElementById('form') as HTMLFormElement;
const inputWrap = document.getElementById('input-wrap') as HTMLElement;
const input = document.getElementById('name-input') as HTMLInputElement;
const inputLineActive = document.getElementById('input-line-active') as HTMLElement;
const generateBtn = document.getElementById('generate-btn') as HTMLButtonElement;

const result = document.getElementById('result') as HTMLElement;
const stageEl = document.querySelector('.stage') as HTMLElement;
const frame = document.getElementById('kamon-frame') as HTMLElement;
const stageRingEl = document.getElementById('stage-ring') as unknown as SVGSVGElement;
const container = document.getElementById('kamon-container') as HTMLElement;
const inkCanvas = document.getElementById('ink-canvas') as HTMLCanvasElement;
const incantEl = document.getElementById('incant') as HTMLElement;
const bloom = document.getElementById('bloom') as HTMLElement;
const shockEl = document.getElementById('shockwave') as HTMLElement;
const shockOuterEl = document.getElementById('shockwave-outer') as HTMLElement;
const burstLinesEl = document.getElementById('burst-lines') as unknown as SVGSVGElement;
const shineEl = document.getElementById('shine') as HTMLElement;
const ownerEl = document.getElementById('kamon-owner') as HTMLElement;
const elementBadgeEl = document.getElementById('kamon-element-badge') as HTMLElement;
const readingEl = document.getElementById('kamon-reading') as HTMLElement;
const nameEl = document.getElementById('kamon-name') as HTMLElement;
const sealEl = document.getElementById('kamon-seal') as HTMLElement;
const sealRingEl = document.getElementById('seal-ring') as HTMLElement;
const meiCutEl = document.getElementById('mei-cut') as HTMLElement;
const metaEl = document.getElementById('kamon-meta') as HTMLElement;
const storyEl = document.getElementById('kamon-story') as HTMLElement;
const saveBtn = document.getElementById('save-btn') as HTMLButtonElement;
const saveSvgBtn = document.getElementById('save-svg-btn') as HTMLButtonElement;
const shareBtn = document.getElementById('share-btn') as HTMLButtonElement;
const invertBtn = document.getElementById('invert-btn') as HTMLButtonElement;
const footerEl = document.querySelector('main footer') as HTMLElement;
const toastEl = document.getElementById('toast') as HTMLElement;

interface State {
  name: string;
  params: KamonParams;
  element: ElementSpec;
  generated: GeneratedKamon;
  inverted: boolean;
}

let state: State | null = null;
let ink: InkHandle | null = null;
let fluid: FluidSimulation | null = null;
let fxLayer: FXLayer | null = null;
let revealCtrl: { kill(): void } | null = null;
let invertCtrl: { cancel(): void } | null = null;
let inputMotion: ReturnType<typeof setupInputMotion> | null = null;
let primaryBtnMotion: ReturnType<typeof setupMagneticPrimaryButton> | null = null;
let stageInteractive: ReturnType<typeof createStageInteractive> | null = null;
let drawSeq = 0;
let revealed = false;
let auraReady = false;
const auraState: AuraState = { acc: 0, cursor: 0, sparkTimer: 0 };
const surgeState = createClimaxSurgeState();

const revealEls: RevealElements = {
  ambientSvg,
  stageEl,
  frame,
  stageRing: stageRingEl,
  container,
  inkCanvasEl: inkCanvas,
  incantEl,
  climaxFlashEl,
  bloom,
  shockEl,
  shockOuterEl,
  burstLinesEl,
  shineEl,
  meiCutEl,
  ownerEl,
  elementBadgeEl,
  readingEl,
  nameEl,
  sealEl,
  sealRingEl,
  metaEl,
  storyEl,
  actionButtons: [saveBtn, saveSvgBtn, shareBtn, invertBtn],
};

/** 画面プレビュー用配色（通常は背面流体を和紙ベール越しに透かす） */
function previewColors(inverted: boolean): KamonRenderColors {
  return inverted
    ? { ink: '#fbf8ee', stroke: '#fbf8ee', paper: '#211c14', solidBg: true }
    : { ink: '#211c14', stroke: '#211c14', paper: '#fbf8ee', solidBg: false };
}

/** 純粋 PNG 書き出し用配色（常に不透明の単体紋として保存） */
function purePngColors(inverted: boolean): KamonRenderColors {
  return inverted
    ? { ink: '#fbf8ee', stroke: '#fbf8ee', paper: '#211c14', solidBg: true }
    : { ink: '#211c14', stroke: '#211c14', paper: '#fbf8ee', solidBg: true };
}

/** 純粋 SVG 書き出し用配色（通常は背景なしの純粋ベクター、反転時は墨円盤付き） */
function pureSvgColors(inverted: boolean): KamonRenderColors {
  return inverted
    ? { ink: '#fbf8ee', stroke: '#fbf8ee', paper: '#211c14', solidBg: true }
    : { ink: '#211c14', stroke: '#211c14', paper: '#fbf8ee', solidBg: false };
}

function clampVal(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Number.isFinite(v) ? v : min));
}

function inkStrokeCount(params: KamonParams): number {
  return Math.max(4, Math.min(8, params.symmetry));
}

/** 家紋ステージの画面座標・半径・正規化中心を取得する */
function getStageMetrics(): {
  cx: number;
  cy: number;
  radiusPx: number;
  cxNorm: number;
  cyNorm: number;
} {
  const vw = Math.max(1, window.innerWidth || document.documentElement.clientWidth || 1);
  const vh = Math.max(1, window.innerHeight || document.documentElement.clientHeight || 1);
  const rect = frame.getBoundingClientRect();
  const valid = rect.width > 4 && rect.height > 4;
  const cx = valid ? rect.left + rect.width * 0.5 : vw * 0.5;
  const cy = valid ? rect.top + rect.height * 0.5 : vh * 0.44;
  const radiusPx = valid ? Math.min(rect.width, rect.height) * 0.42 : Math.min(vw, vh) * 0.22;
  return {
    cx,
    cy,
    radiusPx,
    cxNorm: clampVal(cx / vw, 0.05, 0.95),
    cyNorm: clampVal(cy / vh, 0.05, 0.95),
  };
}

function syncFlashOrigin(): ReturnType<typeof getStageMetrics> {
  const m = getStageMetrics();
  document.documentElement.style.setProperty('--flash-x', `${(m.cxNorm * 100).toFixed(2)}%`);
  document.documentElement.style.setProperty('--flash-y', `${(m.cyNorm * 100).toFixed(2)}%`);
  return m;
}

function setAwakenedState(awakened: boolean): void {
  document.body.classList.toggle('is-awakened', awakened);
  container.classList.toggle('is-awakened', awakened);
}

/** 紋の白=墨マスク画像を生成する（生成が失敗してもタイムライン側は継続） */
function buildCrestMask(params: KamonParams): Promise<HTMLCanvasElement | undefined> {
  const maskBuilt = buildKamon(params, {
    ink: '#ffffff',
    stroke: '#ffffff',
    paper: '#000000',
    solidBg: true,
  });
  return renderCrestMask(maskBuilt.pureSvgString, 360).catch(() => undefined);
}

/** 紋の銘・属性バッジ・読み・紋籍・由来と属性テーマ色をUIへ反映する */
function setTexts(): void {
  if (!state) return;
  const { name, params, element, generated } = state;
  document.documentElement.style.setProperty('--elem-accent', element.accentHex);
  document.documentElement.style.setProperty('--elem-flash', element.flashHex);
  result.style.setProperty('--elem-accent', element.accentHex);
  result.style.setProperty('--elem-flash', element.flashHex);

  ownerEl.textContent = `「${name}」の紋`;
  elementBadgeEl.textContent = `属性 ${element.nameJa} ・ ${element.subtitleJa}`;
  readingEl.textContent = `読み：${generated.reading}`;
  nameEl.replaceChildren(
    ...[...generated.crestName].map((ch) => {
      const s = document.createElement('span');
      s.textContent = ch;
      return s;
    }),
  );
  sealEl.textContent = [...name][0] ?? '紋';
  metaEl.textContent =
    `${generated.motifName} / ${generated.frameName} ・ ` +
    `紋籍 第${params.seed.toString(16).toUpperCase().padStart(8, '0')}号`;
  storyEl.textContent = generated.originStory;
}

/** プレビュー用 SVG を描画してステージへ差し込む */
function renderPreviewStage(current: State): SVGSVGElement {
  const colors = previewColors(current.inverted);
  const built = buildKamon(current.params, colors);
  current.generated = built;
  const svg = createKamonSvgElement(built, colors);
  container.classList.toggle('is-inverted', current.inverted);
  frame.classList.toggle('is-inverted', current.inverted);
  container.replaceChildren(svg);
  return svg;
}

/** 属性に合わせた背面流体パラメータへ切り替え、前回の残滓・FXを清める */
function applyElementFluidSettings(element: ElementSpec): void {
  auraState.acc = 0;
  auraState.cursor = 0;
  auraState.sparkTimer = 0;
  surgeState.active = false;
  surgeState.elapsed = 0;
  surgeState.waveAcc = 0;
  surgeState.phase = 0;
  fxLayer?.clear();
  if (!fluid) return;
  fluid.clear();
  fluid.setSettings({
    dyeDissipation: element.dyeDissipation,
    curl: element.curl,
    viscosity: element.viscosity,
    bloomIntensity: element.bloomIntensity,
  });
}

function fireClimaxSpectacle(current: State): void {
  const m = syncFlashOrigin();
  auraReady = true;
  setAwakenedState(true);
  if (fluid) {
    startElementalClimaxSurge(fluid, current.generated.samplePoints, frame, current.element, surgeState);
  }
  if (fxLayer) {
    fxLayer.triggerElementalBurst(
      m.cx,
      m.cy,
      m.radiusPx,
      current.generated.samplePoints,
      current.element,
    );
  }
}

async function draw(withCeremony: boolean): Promise<void> {
  if (!state) return;
  const current = state;
  const seq = ++drawSeq;
  ink?.cancel();
  ink = null;
  revealCtrl?.kill();
  revealCtrl = null;
  invertCtrl?.cancel();
  invertCtrl = null;
  stageInteractive?.stop();

  auraReady = false;
  setAwakenedState(false);
  applyElementFluidSettings(current.element);

  const animated = withCeremony && !reducedMotion();

  let mask: HTMLCanvasElement | undefined;
  let pendingMask: Promise<HTMLCanvasElement | undefined> | undefined;
  let inkOk = false;

  if (animated) {
    pendingMask = buildCrestMask(current.params);
    inkOk = warmInk(inkCanvas);
    mask = await Promise.race([
      pendingMask,
      new Promise<undefined>((r) => setTimeout(() => r(undefined), GATE_MS)),
    ]);
    if (seq !== drawSeq) return;
  }

  renderPreviewStage(current);
  setTexts();

  const isFirstReveal = !revealed;
  revealed = true;
  revealResultContainer(result, stageEl, isFirstReveal);
  syncFlashOrigin();

  if (!animated) {
    resetRevealVisuals(revealEls);
    stageInteractive?.start();
    if (!reducedMotion()) {
      requestAnimationFrame(() => {
        if (seq === drawSeq && state) {
          fireClimaxSpectacle(state);
        }
      });
    }
    return;
  }

  const inkN = inkStrokeCount(current.params);
  const startMs = 420;
  const totalMs = brushDurationMs(inkN);
  const writeStartMs = startMs + bloomDurationMs();
  const climaxAt = startMs + totalMs;
  const t0 = performance.now();

  const inkRgb: [number, number, number] = current.inverted
    ? [0xfb / 255, 0xf8 / 255, 0xee / 255]
    : [0x21 / 255, 0x1c / 255, 0x14 / 255];
  const inkThinRgb: [number, number, number] = current.inverted
    ? [0xd4 / 255, 0xcc / 255, 0xba / 255]
    : [0x45 / 255, 0x40 / 255, 0x34 / 255];

  const startInk = (crest: HTMLCanvasElement): void => {
    ink = playInkBurst(inkCanvas, {
      seed: current.params.seed,
      n: inkN,
      startAt: t0 + startMs,
      durationMs: totalMs + 420,
      crest,
      inkRgb,
      inkThinRgb,
    });
  };

  if (inkOk) {
    if (mask) {
      startInk(mask);
    } else {
      pendingMask?.then((late) => {
        if (seq !== drawSeq || !late) return;
        startInk(late);
      });
    }
  }

  revealCtrl = createRevealTimeline(revealEls, {
    writeStartMs,
    climaxAtMs: climaxAt,
    inkAvailable: inkOk,
    seed: current.params.seed,
    n: current.params.symmetry,
    burstColors: current.element.burstColors,
    onClimax: () => {
      if (seq !== drawSeq || !state) return;
      fireClimaxSpectacle(state);
    },
    onFoilReady: () => {
      if (seq === drawSeq) {
        stageInteractive?.start();
      }
    },
  });
}

function generate(rawName: string, withCeremony = true): void {
  const name = normalizeName(rawName);
  if (!name) {
    inputMotion?.shake();
    input.focus();
    return;
  }
  if (withCeremony) {
    primaryBtnMotion?.pulseSubmit();
  }
  const params = generateKamon(name);
  const element = ELEMENTS[params.element];
  const inverted = state?.inverted ?? false;
  const generated = buildKamon(params, previewColors(inverted));
  state = { name, params, element, generated, inverted };

  input.blur();
  void draw(withCeremony);

  const url = new URL(location.href);
  url.searchParams.set('n', name);
  history.replaceState(null, '', url);
}

form.addEventListener('submit', (e) => {
  e.preventDefault();
  generate(input.value, true);
  if (window.matchMedia('(max-width: 600px)').matches) {
    setTimeout(() => {
      frame.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 360);
  }
});

// 純粋な家紋単体 PNG 書き出し（背面流体・FXエフェクトと分離）
saveBtn.addEventListener('click', () => {
  if (!state) return;
  const colors = purePngColors(state.inverted);
  const pureBuilt = buildKamon(state.params, colors);
  const pureSvg = createKamonSvgElement(pureBuilt, colors);
  exportPng(pureSvg, `kamon-${state.name}.png`)
    .then(() => {
      showToast(toastEl, '純粋PNGを保存しました');
    })
    .catch((err) => {
      console.error(err);
      showToast(toastEl, '画像の保存に失敗しました');
    });
});

// 純粋な家紋単体 SVG 書き出し（背面流体・FXエフェクトと分離）
saveSvgBtn.addEventListener('click', () => {
  if (!state) return;
  try {
    const colors = pureSvgColors(state.inverted);
    const pureBuilt = buildKamon(state.params, colors);
    const pureSvg = createKamonSvgElement(pureBuilt, colors);
    exportSvg(pureSvg, `kamon-${state.name}.svg`);
    showToast(toastEl, '純粋SVGを保存しました');
  } catch (err) {
    console.error(err);
    showToast(toastEl, 'SVGの保存に失敗しました');
  }
});

shareBtn.addEventListener('click', () => {
  if (!state) return;
  const url = new URL(location.href);
  const text = `「${state.name}」の紋は「${state.generated.crestName}」（属性：${state.element.nameJa}）でした。 #あなたの紋`;
  const intent = new URL('https://twitter.com/intent/tweet');
  intent.searchParams.set('text', text);
  intent.searchParams.set('url', url.toString());
  window.open(intent, '_blank', 'noopener');
  showToast(toastEl, 'Xの共有画面を開きました');
});

invertBtn.addEventListener('click', () => {
  if (!state) return;
  ++drawSeq;
  ink?.cancel();
  ink = null;
  revealCtrl?.kill();
  revealCtrl = null;
  invertCtrl?.cancel();
  invertCtrl = null;
  stageInteractive?.stop();

  state.inverted = !state.inverted;
  invertBtn.setAttribute('aria-pressed', String(state.inverted));
  const current = state;

  invertCtrl = playInvertFlip(
    container,
    stageRingEl,
    () => {
      renderPreviewStage(current);
      setTexts();
      result.hidden = false;
      revealed = true;
      auraReady = true;
      setAwakenedState(true);
      resetRevealVisuals(revealEls);
    },
    () => {
      invertCtrl = null;
      stageInteractive?.start();
      stageInteractive?.sweepFoil();
      if (!reducedMotion()) {
        const m = syncFlashOrigin();
        if (fluid) {
          burstElementalContour(fluid, current.generated.samplePoints, frame, current.element);
        }
        if (fxLayer) {
          fxLayer.triggerElementalBurst(
            m.cx,
            m.cy,
            m.radiusPx,
            current.generated.samplePoints,
            current.element,
          );
        }
      }
    },
  );
});

/* ---------------- 背面属性流体 + 全画面FX メインループ ---------------- */

function initVisualLayers(): void {
  fluid = new FluidSimulation(fluidCanvas);
  fluid.init();
  fluid.resize(window.innerWidth, window.innerHeight);

  fxLayer = new FXLayer(fxCanvas);
  fxLayer.resize(window.innerWidth, window.innerHeight);

  window.addEventListener('resize', () => {
    fluid?.resize(window.innerWidth, window.innerHeight);
    fxLayer?.resize(window.innerWidth, window.innerHeight);
  });

  let lastFrameMs = performance.now();
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
      lastFrameMs = performance.now();
    }
  });

  const frameLoop = (nowMs: number): void => {
    if (!document.hidden && fluid) {
      const dt = clampVal((nowMs - lastFrameMs) / 1000, 0.001, 0.05);
      lastFrameMs = nowMs;
      const timeSec = nowMs / 1000;

      if (state && auraReady && !reducedMotion()) {
        const m = getStageMetrics();
        const surgeRender = stepElementalClimaxSurge(
          fluid,
          state.generated.samplePoints,
          frame,
          state.element,
          dt,
          surgeState,
        );
        if (!surgeState.active || surgeState.elapsed >= surgeState.duration) {
          breatheElementalAura(
            fluid,
            state.generated.samplePoints,
            frame,
            state.element,
            dt,
            timeSec,
            auraState,
          );
          fxLayer?.emitElementalAmbient(
            m.cx,
            m.cy,
            m.radiusPx,
            state.generated.samplePoints,
            state.element,
            dt,
            timeSec,
          );
        }
        fluid.step(dt, timeSec);
        fluid.render(timeSec, {
          primaryRgb: state.element.primaryRgb,
          secondaryRgb: state.element.secondaryRgb,
          highlightRgb: state.element.highlightRgb,
          atmosphereRgb: state.element.atmosphereRgb,
          elementMode: state.element.modeIndex,
          awaken: surgeRender.awaken,
          flash: surgeRender.flash,
          stageCenter: [m.cxNorm, m.cyNorm],
          bloomIntensity: surgeRender.bloomIntensity,
          opacityGain: surgeRender.opacityGain,
          bloom: surgeRender.bloomIntensity > 0.005,
        });
        fxLayer?.step(dt);
        fxLayer?.render(timeSec);
      }
    } else {
      lastFrameMs = nowMs;
    }
    requestAnimationFrame(frameLoop);
  };

  requestAnimationFrame(frameLoop);
}

/** 初回生成前に墨筆用 WebGL パイプラインを空打ちして引っかかりをなくす */
function scheduleWarm(): void {
  const warm = (): void => {
    warmInk(inkCanvas);
  };
  const idle = (window as unknown as {
    requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => void;
  }).requestIdleCallback;
  if (idle) idle(warm, { timeout: 300 });
  else setTimeout(warm, 200);
  input.addEventListener('focus', () => setTimeout(warm, 0), { once: true });
}

/* デバッグギャラリー: ?debug=gallery で全紋様・属性のサンプルを一覧表示 */
function renderGallery(): void {
  const names = [
    '山田太郎', '佐藤花子', 'すずき', 'タナカ', 'watanabe', 'ito hiroshi',
    '高橋', '小林一茶', '紫式部', '宮本武蔵', '織田信長', '源義経',
    'Claude', 'Anthropic', 'kamon', '紋', '雪月花', '風林火山',
    '春夏秋冬', '鳴神', '龍神', '嵐山', 'さくら', '鶴亀',
  ];
  document.querySelector('main')!.style.display = 'none';
  const grid = document.createElement('div');
  grid.id = 'gallery';
  const colors = purePngColors(false);

  names.forEach((n) => {
    const params = generateKamon(n);
    const elem = ELEMENTS[params.element];
    const generated = buildKamon(params, colors);
    const fig = document.createElement('figure');
    fig.appendChild(createKamonSvgElement(generated, colors));

    const cap = document.createElement('figcaption');
    cap.textContent = `${n} — ${generated.crestName}`;
    const elemTag = document.createElement('span');
    elemTag.className = 'gallery-elem';
    elemTag.textContent = `属性:${elem.nameJa} / ${generated.reading}`;
    cap.appendChild(document.createElement('br'));
    cap.appendChild(elemTag);
    fig.appendChild(cap);
    grid.appendChild(fig);
  });
  document.body.appendChild(grid);
}

const query = new URLSearchParams(location.search);
if (query.get('debug') === 'gallery') {
  fluidCanvas.hidden = true;
  fxCanvas.hidden = true;
  climaxFlashEl.hidden = true;
  renderGallery();
} else {
  inputMotion = setupInputMotion(input, inputWrap, inputLineActive);
  primaryBtnMotion = setupMagneticPrimaryButton(generateBtn);
  setupActionButtons([saveBtn, saveSvgBtn, shareBtn, invertBtn]);
  stageInteractive = createStageInteractive(frame, stageRingEl, shineEl);
  initVisualLayers();
  scheduleWarm();

  const initial = query.get('n');
  playPageEntrance(
    {
      ambientSvg,
      emblem: emblemEl,
      rite: riteEl,
      title: titleEl,
      headerRule: headerRuleEl,
      lead: leadEl,
      inputWrap,
      generateBtn,
      footer: footerEl,
    },
    { instant: Boolean(initial) },
  );

  if (initial) {
    input.value = initial;
    generate(initial, false);
  }
}
