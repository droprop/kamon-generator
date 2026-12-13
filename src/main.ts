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
import { WaAudio } from './wa-audio';
import { exportPng, exportPosterPng, exportSvg } from './export';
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
const atmosphereBtn = document.getElementById('atmosphere-btn') as HTMLButtonElement;
const audioBtn = document.getElementById('audio-btn') as HTMLButtonElement;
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
const savePosterBtn = document.getElementById('save-poster-btn') as HTMLButtonElement;
const saveSvgBtn = document.getElementById('save-svg-btn') as HTMLButtonElement;
const shareBtn = document.getElementById('share-btn') as HTMLButtonElement;
const invertBtn = document.getElementById('invert-btn') as HTMLButtonElement;
const footerEl = document.querySelector('main footer') as HTMLElement;
const toastEl = document.getElementById('toast') as HTMLElement;
const themeColorMeta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');

interface State {
  name: string;
  params: KamonParams;
  element: ElementSpec;
  generated: GeneratedKamon;
  inverted: boolean;
}

const waAudio = new WaAudio();
let isNight = false;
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
  actionButtons: [saveBtn, savePosterBtn, saveSvgBtn, shareBtn, invertBtn],
};

/** 画面プレビュー用配色（昼は和紙×墨、夜は漆黒硝子×金箔調、反転時は互いに入れ替え） */
function previewColors(inverted: boolean, night: boolean): KamonRenderColors {
  if (night) {
    return inverted
      ? {
          ink: '#211c14',
          stroke: '#211c14',
          paper: '#fbf8ee',
          solidBg: true,
          guideStroke: '#8f7536',
          guideAccent: '#bc4232',
        }
      : {
          ink: '#f5ebd4',
          stroke: '#ffe7a8',
          paper: '#16131d',
          solidBg: false,
          guideStroke: '#e5b85c',
          guideAccent: '#ff7e66',
        };
  }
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
function purePngColors(inverted: boolean, night: boolean): KamonRenderColors {
  if (night) {
    return inverted
      ? { ink: '#211c14', stroke: '#211c14', paper: '#fbf8ee', solidBg: true }
      : { ink: '#f5ebd4', stroke: '#ffe7a8', paper: '#16131d', solidBg: true };
  }
  return inverted
    ? { ink: '#fbf8ee', stroke: '#fbf8ee', paper: '#211c14', solidBg: true }
    : { ink: '#211c14', stroke: '#211c14', paper: '#fbf8ee', solidBg: true };
}

/** 純粋 SVG 書き出し用配色（昼通常時は背景なしの純粋ベクター、漆黒/反転時は対応背景付き） */
function pureSvgColors(inverted: boolean, night: boolean): KamonRenderColors {
  if (night) {
    return inverted
      ? { ink: '#211c14', stroke: '#211c14', paper: '#fbf8ee', solidBg: true }
      : { ink: '#f5ebd4', stroke: '#ffe7a8', paper: '#16131d', solidBg: true };
  }
  return inverted
    ? { ink: '#fbf8ee', stroke: '#fbf8ee', paper: '#211c14', solidBg: true }
    : { ink: '#211c14', stroke: '#211c14', paper: '#fbf8ee', solidBg: false };
}

/** 額装アートPNG 書き出し用SVG配色（背景円盤はCanvas2D側で合成するため背景矩形なし） */
function posterSvgColors(inverted: boolean, night: boolean): KamonRenderColors {
  if (night) {
    return inverted
      ? { ink: '#211c14', stroke: '#211c14', paper: '#fbf8ee', solidBg: false }
      : { ink: '#f5ebd4', stroke: '#ffe7a8', paper: '#16131d', solidBg: false };
  }
  return inverted
    ? { ink: '#fbf8ee', stroke: '#fbf8ee', paper: '#211c14', solidBg: false }
    : { ink: '#211c14', stroke: '#211c14', paper: '#f8f3e7', solidBg: false };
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

/** 昼（和紙）と夜（漆黒）の舞台クラス・トグル表示・属性背景変数を同期する */
function applyAtmosphereTheme(): void {
  document.documentElement.classList.toggle('is-night', isNight);
  document.body.classList.toggle('is-night', isNight);
  atmosphereBtn.setAttribute('aria-pressed', String(isNight));
  atmosphereBtn.title = isNight
    ? '昼（和紙）の舞台へ切り替える'
    : '夜（漆黒）の舞台へ切り替える';
  if (themeColorMeta) {
    themeColorMeta.content = isNight ? (state?.element.nightBgTopHex ?? '#17141d') : '#f1ead8';
  }
}

/** 紋の銘・属性バッジ・読み・紋籍・由来と属性テーマ色をUIへ反映する */
function setTexts(): void {
  if (!state) return;
  const { name, params, element, generated } = state;
  const activeAccent = isNight ? element.nightAccentHex : element.accentHex;
  document.documentElement.style.setProperty('--elem-accent', activeAccent);
  document.documentElement.style.setProperty('--elem-flash', element.flashHex);
  document.documentElement.style.setProperty('--night-top', element.nightBgTopHex);
  document.documentElement.style.setProperty('--night-bot', element.nightBgBotHex);
  result.style.setProperty('--elem-accent', activeAccent);
  result.style.setProperty('--elem-flash', element.flashHex);
  if (themeColorMeta && isNight) {
    themeColorMeta.content = element.nightBgTopHex;
  }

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
  const colors = previewColors(current.inverted, isNight);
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

function renderCurrentFluidFrame(timeSec: number, current: State): void {
  if (!fluid) return;
  fluid.render(timeSec, {
    highlightRgb: current.element.highlightRgb,
    bloomIntensity: current.element.bloomIntensity,
    opacityGain: current.element.opacityGain,
    bloom: current.element.bloomIntensity > 0.005,
    nightMode: isNight,
  });
}

/** montuzuri (`triggerKamonBurst`) そのままの完成後バーストと和音共鳴を実行する */
function fireMontsuzuriBurst(current: State, withChime = true): void {
  const m = getStageMetrics();
  auraReady = true;
  auraStartAtMs = performance.now() + 1100;
  setAwakenedState(true);
  if (fluid) {
    triggerMontsuzuriBurst(fluid, current.generated.samplePoints, frame, current.element);
  }
  if (fxLayer) {
    fxLayer.triggerBurst(m.cx, m.cy, m.radiusPx, current.generated.samplePoints, current.element, {
      isNight,
    });
  }
  if (withChime) {
    waAudio.playCrestChime(current.element.id, current.params.symmetry);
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

  const colors = previewColors(current.inverted, isNight);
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
          fireMontsuzuriBurst(state, false);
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
      const speedNorm = clampVal(Math.hypot(vx, vy) / 480, 0.14, 0.95);
      waAudio.playBrushSweep(speedNorm, nx);
    },
    onBurst: () => {
      if (seq !== drawSeq || !state) return;
      fireMontsuzuriBurst(state, true);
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
    waAudio.playClickTick();
  }
  const params = generateKamon(name);
  const element = ELEMENTS[params.element];
  const inverted = state?.inverted ?? false;
  const generated = buildKamon(params, previewColors(inverted, isNight));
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

atmosphereBtn.addEventListener('click', () => {
  isNight = !isNight;
  applyAtmosphereTheme();
  waAudio.playClickTick();

  if (state && !revealCtrl) {
    const current = state;
    setTexts();
    renderPreviewStage(current);
    stageInteractive?.sweepFoil();
    if (!reducedMotion()) {
      fireMontsuzuriBurst(current, false);
    }
  } else if (state) {
    setTexts();
  }
  showToast(toastEl, isNight ? '夜「漆黒」の舞台へ切り替えました' : '昼「和紙」の舞台へ切り替えました');
});

audioBtn.addEventListener('click', () => {
  void waAudio.toggle().then((active) => {
    audioBtn.setAttribute('aria-pressed', String(active));
    const iconEl = audioBtn.querySelector('.toggle-icon');
    if (iconEl) iconEl.textContent = active ? '🔊' : '🔇';
    if (active) {
      if (state) {
        waAudio.playCrestChime(state.element.id, state.params.symmetry);
      } else {
        waAudio.playClickTick();
      }
      showToast(toastEl, '和音・筆音を有効にしました');
    } else {
      showToast(toastEl, '和音を消音にしました');
    }
  });
});

// 純粋な家紋単体 PNG 書き出し（背面流体・FXエフェクトと分離）
saveBtn.addEventListener('click', () => {
  if (!state) return;
  waAudio.playClickTick();
  const colors = purePngColors(state.inverted, isNight);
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

// 流体・結界盤・縦書き銘・朱印入りの額装アート PNG 書き出し
savePosterBtn.addEventListener('click', () => {
  if (!state) return;
  const current = state;
  waAudio.playClickTick();
  if (!reducedMotion()) {
    renderCurrentFluidFrame(performance.now() / 1000, current);
  }
  const colors = posterSvgColors(current.inverted, isNight);
  const pureBuilt = buildKamon(current.params, colors);
  const pureSvg = createKamonSvgElement(pureBuilt, colors, { includeGuides: false });
  exportPosterPng({
    svg: pureSvg,
    fluidCanvas: reducedMotion() ? null : fluidCanvas,
    filename: `kamon-poster-${current.name}.png`,
    crestName: current.generated.crestName,
    ownerName: current.name,
    element: current.element,
    sealChar: [...current.name][0] ?? '紋',
    isNight,
    inverted: current.inverted,
  })
    .then(() => {
      showToast(toastEl, '額装アートPNGを保存しました');
    })
    .catch((err) => {
      console.error(err);
      showToast(toastEl, '額装PNGの保存に失敗しました');
    });
});

// 純粋な家紋単体 SVG 書き出し（背面流体・FXエフェクトと分離）
saveSvgBtn.addEventListener('click', () => {
  if (!state) return;
  waAudio.playClickTick();
  try {
    const colors = pureSvgColors(state.inverted, isNight);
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
  waAudio.playClickTick();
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
  waAudio.playClickTick();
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
        fireMontsuzuriBurst(current, false);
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
        renderCurrentFluidFrame(timeSec, state);
        fxLayer?.step(dt);
        fxLayer?.render(timeSec, { isNight });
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
  document.querySelector<HTMLElement>('.stage-toggles')?.setAttribute('hidden', '');
  const grid = document.createElement('div');
  grid.id = 'gallery';
  const colors = purePngColors(false, false);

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
  applyAtmosphereTheme();
  inputMotion = setupInputMotion(input, inputWrap, inputLineActive);
  primaryBtnMotion = setupMagneticPrimaryButton(generateBtn);
  setupActionButtons([saveBtn, savePosterBtn, saveSvgBtn, shareBtn, invertBtn]);
  stageInteractive = createStageInteractive(frame, stageRingEl, shineEl, () => {
    if (state && !reducedMotion()) {
      fireMontsuzuriBurst(state, true);
    }
  });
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
