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
  triggerMontsuzuriBurst,
  type AuraState,
} from './fluid';
import { FXLayer } from './fx-layer';
import { exportPng, exportSvg } from './export';
import {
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
  startCrestRevealRitual,
  type RevealElements,
} from './motion';

const fluidCanvas = document.getElementById('fluid-canvas') as HTMLCanvasElement;
const fxCanvas = document.getElementById('fx-canvas') as HTMLCanvasElement;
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
const shineEl = document.getElementById('shine') as HTMLElement;
const ownerEl = document.getElementById('kamon-owner') as HTMLElement;
const elementBadgeEl = document.getElementById('kamon-element-badge') as HTMLElement;
const readingEl = document.getElementById('kamon-reading') as HTMLElement;
const nameEl = document.getElementById('kamon-name') as HTMLElement;
const sealEl = document.getElementById('kamon-seal') as HTMLElement;
const sealRingEl = document.getElementById('seal-ring') as HTMLElement;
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
let auraStartAtMs = 0;
const auraState: AuraState = { acc: 0, cursor: 0 };

const revealEls: RevealElements = {
  ambientSvg,
  stageEl,
  frame,
  stageRing: stageRingEl,
  container,
  shineEl,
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
    ? {
        ink: '#fbf8ee',
        stroke: '#fbf8ee',
        paper: '#211c14',
        solidBg: true,
        guideStroke: '#d4b870',
        guideAccent: '#e87664',
      }
    : {
        ink: '#211c14',
        stroke: '#211c14',
        paper: '#fbf8ee',
        solidBg: false,
        guideStroke: '#8f7536',
        guideAccent: '#bc4232',
      };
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

/** 家紋ステージの画面座標・半径を取得する（montuzuri/js/main.js measureStageMetrics 準拠） */
function getStageMetrics(): { cx: number; cy: number; radiusPx: number } {
  const vw = Math.max(1, window.innerWidth || document.documentElement.clientWidth || 1);
  const vh = Math.max(1, window.innerHeight || document.documentElement.clientHeight || 1);
  const rect = frame.getBoundingClientRect();
  const valid = rect.width > 4 && rect.height > 4;
  const cx = valid ? rect.left + rect.width * 0.5 : vw * 0.5;
  const cy = valid ? rect.top + rect.height * 0.5 : vh * 0.45;
  const side = valid ? Math.min(rect.width, rect.height) : Math.min(vw, vh) * 0.56;
  const pxPerSvgUnit = side / 240;
  const radiusPx = Math.max(24, 92 * pxPerSvgUnit);
  return { cx, cy, radiusPx };
}

function setAwakenedState(awakened: boolean): void {
  document.body.classList.toggle('is-awakened', awakened);
  container.classList.toggle('is-awakened', awakened);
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

/** プレビュー用クリーン SVG を描画してステージへ差し込む */
function renderPreviewStage(current: State): SVGSVGElement {
  const colors = previewColors(current.inverted);
  const built = buildKamon(current.params, colors);
  current.generated = built;
  const svg = createKamonSvgElement(built, colors, { includeGuides: false });
  container.classList.toggle('is-inverted', current.inverted);
  frame.classList.toggle('is-inverted', current.inverted);
  container.replaceChildren(svg);
  return svg;
}

/** 属性に合わせた背面流体パラメータへ切り替え、前回の残滓・FXを清める */
function applyElementFluidSettings(element: ElementSpec): void {
  auraState.acc = 0;
  auraState.cursor = 0;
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

/** montuzuri (`triggerKamonBurst`) そのままの完成後バーストを実行する */
function fireMontsuzuriBurst(current: State): void {
  const m = getStageMetrics();
  auraReady = true;
  auraStartAtMs = performance.now() + 1100;
  setAwakenedState(true);
  if (fluid) {
    triggerMontsuzuriBurst(fluid, current.generated.samplePoints, frame, current.element);
  }
  if (fxLayer) {
    fxLayer.triggerBurst(m.cx, m.cy, m.radiusPx, current.generated.samplePoints, current.element);
  }
}

function draw(withCeremony: boolean): void {
  if (!state) return;
  const current = state;
  const seq = ++drawSeq;
  revealCtrl?.kill();
  revealCtrl = null;
  invertCtrl?.cancel();
  invertCtrl = null;
  stageInteractive?.stop();

  auraReady = false;
  auraStartAtMs = 0;
  setAwakenedState(false);
  applyElementFluidSettings(current.element);

  const colors = previewColors(current.inverted);
  current.generated = buildKamon(current.params, colors);
  container.classList.toggle('is-inverted', current.inverted);
  frame.classList.toggle('is-inverted', current.inverted);

  setTexts();

  const isFirstReveal = !revealed;
  revealed = true;
  revealResultContainer(result, stageEl, isFirstReveal);

  const animated = withCeremony && !reducedMotion();
  if (!animated) {
    renderPreviewStage(current);
    resetRevealVisuals(revealEls);
    stageInteractive?.start();
    if (!reducedMotion()) {
      requestAnimationFrame(() => {
        if (seq === drawSeq && state) {
          fireMontsuzuriBurst(state);
        }
      });
    }
    return;
  }

  revealCtrl = startCrestRevealRitual(revealEls, {
    generated: current.generated,
    colors,
    strokeWidth: current.params.strokeWidth,
    onPenPoint: ({ nx, ny, screenX, screenY, vx, vy, tipIndex }) => {
      if (seq !== drawSeq || !state) return;
      const col = tipIndex % 2 === 0 ? state.element.primaryRgb : state.element.secondaryRgb;
      fluid?.splat(nx, ny, vx, vy, col[0], col[1], col[2], 0.015, 0.55);
      fxLayer?.addPointerSpark(screenX, screenY, vx * 0.5, vy * 0.5, state.element);
    },
    onBurst: () => {
      if (seq !== drawSeq || !state) return;
      fireMontsuzuriBurst(state);
    },
    onFoilReady: () => {
      if (seq === drawSeq) {
        revealCtrl = null;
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
  draw(withCeremony);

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
  const pureSvg = createKamonSvgElement(pureBuilt, colors, { includeGuides: false });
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
    const pureSvg = createKamonSvgElement(pureBuilt, colors, { includeGuides: false });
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
  revealCtrl?.kill();
  revealCtrl = null;
  invertCtrl?.cancel();
  invertCtrl = null;
  stageInteractive?.stop();

  state.inverted = !state.inverted;
  invertBtn.setAttribute('aria-pressed', String(state.inverted));
  auraReady = false;
  setAwakenedState(false);
  const current = state;

  invertCtrl = playInvertFlip(
    container,
    stageRingEl,
    () => {
      renderPreviewStage(current);
      setTexts();
      result.hidden = false;
      revealed = true;
      resetRevealVisuals(revealEls);
    },
    () => {
      invertCtrl = null;
      stageInteractive?.start();
      stageInteractive?.sweepFoil();
      if (!reducedMotion()) {
        fireMontsuzuriBurst(current);
      }
    },
  );
});

/* ---------------- 背面流体 + FX メインループ ---------------- */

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

      if (state && !reducedMotion()) {
        if (auraReady && nowMs >= auraStartAtMs) {
          breatheElementalAura(
            fluid,
            state.generated.samplePoints,
            frame,
            state.element,
            dt,
            timeSec,
            auraState,
          );
        }
        fluid.step(dt, timeSec);
        fluid.render(timeSec, {
          highlightRgb: state.element.highlightRgb,
          bloomIntensity: state.element.bloomIntensity,
          opacityGain: state.element.opacityGain,
          bloom: state.element.bloomIntensity > 0.005,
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
    fig.appendChild(createKamonSvgElement(generated, colors, { includeGuides: false }));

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
  renderGallery();
} else {
  inputMotion = setupInputMotion(input, inputWrap, inputLineActive);
  primaryBtnMotion = setupMagneticPrimaryButton(generateBtn);
  setupActionButtons([saveBtn, saveSvgBtn, shareBtn, invertBtn]);
  stageInteractive = createStageInteractive(frame, stageRingEl, shineEl);
  initVisualLayers();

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
