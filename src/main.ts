import './style.css';
import { generateKamon, normalizeName, type KamonParams } from './params';
import { buildPlan } from './paths';
import { renderKamon, type RenderOptions } from './render';
import { kamonName, MOTIF_NAMES } from './name';
import { exportPng, exportSvg } from './export';
import { playCeremony, reducedMotion, type Ceremony } from './ceremony';
import { playInkBurst, renderCrestMask, warmInk, brushDurationMs, bloomDurationMs, type InkHandle } from './ink';
import {
  FLUID_THEMES,
  FluidSimulation,
  burstFromContour,
  emitBottomPlume,
  swirlAtCenter,
  type FluidTheme,
  type FluidThemeId,
} from './fluid';
import {
  createRevealTimeline,
  createStageInteractive,
  playInvertFlip,
  playPageEntrance,
  resetRevealVisuals,
  revealResultContainer,
  setupActionButtons,
  setupFluidPanelMotion,
  setupInputMotion,
  setupMagneticPrimaryButton,
  showToast,
  type RevealElements,
} from './motion';

/**
 * 開幕ゲートの上限(ms)。紋マスクと WebGL の支度が整うまで幕を上げないが、
 * 遅い端末で待ちぼうけにならないようここで打ち切る。打ち切った場合の遅れは
 * 墨側の絶対時計が吸収する(正しい位相から描き始める)。
 */
const GATE_MS = 400;

const fluidCanvas = document.getElementById('fluid-canvas') as HTMLCanvasElement;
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
const bloom = document.getElementById('bloom') as HTMLElement;
const shockEl = document.getElementById('shockwave') as HTMLElement;
const shockOuterEl = document.getElementById('shockwave-outer') as HTMLElement;
const splashEl = document.getElementById('splash-layer') as unknown as SVGSVGElement;
const burstLinesEl = document.getElementById('burst-lines') as unknown as SVGSVGElement;
const elementEl = document.getElementById('element-layer') as unknown as SVGSVGElement;
const incantEl = document.getElementById('incant') as HTMLElement;
const shineEl = document.getElementById('shine') as HTMLElement;
const ownerEl = document.getElementById('kamon-owner') as HTMLElement;
const nameEl = document.getElementById('kamon-name') as HTMLElement;
const sealEl = document.getElementById('kamon-seal') as HTMLElement;
const sealRingEl = document.getElementById('seal-ring') as HTMLElement;
const meiCutEl = document.getElementById('mei-cut') as HTMLElement;
const metaEl = document.getElementById('kamon-meta') as HTMLElement;
const saveBtn = document.getElementById('save-btn') as HTMLButtonElement;
const saveSvgBtn = document.getElementById('save-svg-btn') as HTMLButtonElement;
const shareBtn = document.getElementById('share-btn') as HTMLButtonElement;
const invertBtn = document.getElementById('invert-btn') as HTMLButtonElement;
const footerEl = document.querySelector('main footer') as HTMLElement;
const toastEl = document.getElementById('toast') as HTMLElement;

// 流体調律パネル要素
const fluidToggleBtn = document.getElementById('fluid-panel-toggle') as HTMLButtonElement;
const fluidBadgePill = document.getElementById('fluid-badge-pill') as HTMLElement;
const fluidPanel = document.getElementById('fluid-panel') as HTMLElement;
const fluidCloseBtn = document.getElementById('fluid-panel-close') as HTMLButtonElement;
const fluidBackendBadge = document.getElementById('fluid-backend-badge') as HTMLElement;
const themeButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('#theme-switcher .theme-btn'));
const plumeToggle = document.getElementById('plume-toggle') as HTMLInputElement;
const plumeFlavorEl = document.getElementById('plume-flavor') as HTMLElement;
const rangeDissipation = document.getElementById('range-dissipation') as HTMLInputElement;
const valDissipation = document.getElementById('val-dissipation') as HTMLElement;
const rangeCurl = document.getElementById('range-curl') as HTMLInputElement;
const valCurl = document.getElementById('val-curl') as HTMLElement;
const rangeBloom = document.getElementById('range-bloom') as HTMLInputElement;
const valBloom = document.getElementById('val-bloom') as HTMLElement;
const fluidBurstBtn = document.getElementById('fluid-burst-btn') as HTMLButtonElement;
const fluidClearBtn = document.getElementById('fluid-clear-btn') as HTMLButtonElement;

interface State {
  name: string;
  params: KamonParams;
  monName: string;
  inverted: boolean;
}

let state: State | null = null;
let ceremony: Ceremony | null = null;
let ink: InkHandle | null = null;
let fluid: FluidSimulation | null = null;
let revealCtrl: { kill(): void } | null = null;
let invertCtrl: { cancel(): void } | null = null;
let inputMotion: ReturnType<typeof setupInputMotion> | null = null;
let primaryBtnMotion: ReturnType<typeof setupMagneticPrimaryButton> | null = null;
let stageInteractive: ReturnType<typeof createStageInteractive> | null = null;
let drawSeq = 0; // draw 世代。非同期で用意した筆紋が古い生成に紛れ込むのを防ぐ
let revealed = false; // result セクションを一度でも表示したか

let themeId: FluidThemeId = 'gold';
let plumeEnabled = !reducedMotion();
let dyeDissipation = FLUID_THEMES.gold.defaultDissipation;
let curlStrength = FLUID_THEMES.gold.defaultCurl;
let bloomIntensity = FLUID_THEMES.gold.defaultBloom;
let manualActiveUntil = 0;

const revealEls: RevealElements = {
  ambientSvg,
  frame,
  stageRing: stageRingEl,
  container,
  incantEl,
  bloom,
  shockEl,
  shockOuterEl,
  burstLinesEl,
  shineEl,
  meiCutEl,
  ownerEl,
  nameEl,
  sealEl,
  sealRingEl,
  metaEl,
  actionButtons: [saveBtn, saveSvgBtn, shareBtn, invertBtn],
};

const KANJI_NUM: Record<number, string> = {
  3: '三', 4: '四', 5: '五', 6: '六', 7: '七',
  8: '八', 9: '九', 10: '十', 11: '十一', 12: '十二',
};

function currentTheme(): FluidTheme {
  return FLUID_THEMES[themeId];
}

/** 画面プレビュー用配色(通常は背面流体を透かすため transparentBg: true) */
function previewColors(theme: FluidTheme, inverted: boolean): RenderOptions {
  return inverted
    ? { ink: theme.crestCutout, paper: theme.crestInk, transparentBg: false }
    : { ink: theme.crestInk, paper: theme.crestCutout, transparentBg: true };
}

/** 純粋 PNG 書き出し用配色(常に不透明の単体紋として保存) */
function purePngColors(theme: FluidTheme, inverted: boolean): RenderOptions {
  return inverted
    ? { ink: theme.exportBg, paper: theme.crestInk, transparentBg: false }
    : { ink: theme.crestInk, paper: theme.exportBg, transparentBg: false };
}

/** 純粋 SVG 書き出し用配色(通常は背景なしの純粋ベクター、反転時は円盤地付き) */
function pureSvgColors(theme: FluidTheme, inverted: boolean): RenderOptions {
  return inverted
    ? { ink: theme.crestCutout, paper: theme.crestInk, transparentBg: false }
    : { ink: theme.crestInk, paper: theme.crestCutout, transparentBg: true };
}

function clampVal(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Number.isFinite(v) ? v : min));
}

function syncFluidSettingsToEngine(): void {
  fluid?.setSettings({
    dyeDissipation,
    curl: curlStrength,
    bloomIntensity,
  });
}

function syncFluidPanelUI(): void {
  const theme = currentTheme();
  for (const btn of themeButtons) {
    const active = btn.dataset.theme === theme.id;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-pressed', String(active));
  }
  plumeToggle.checked = plumeEnabled;
  plumeFlavorEl.textContent = theme.plumeLabel;

  rangeDissipation.value = dyeDissipation.toFixed(2);
  valDissipation.textContent = dyeDissipation.toFixed(2);

  rangeCurl.value = String(Math.round(curlStrength));
  valCurl.textContent = String(Math.round(curlStrength));

  rangeBloom.value = bloomIntensity.toFixed(2);
  valBloom.textContent = bloomIntensity.toFixed(2);
}

function applyTheme(nextId: FluidThemeId, resetDefaults: boolean): void {
  themeId = nextId;
  const theme = currentTheme();
  document.body.dataset.theme = theme.id;
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) metaTheme.setAttribute('content', theme.exportBg);

  if (resetDefaults) {
    dyeDissipation = theme.defaultDissipation;
    curlStrength = theme.defaultCurl;
    bloomIntensity = theme.defaultBloom;
  }

  syncFluidSettingsToEngine();
  syncFluidPanelUI();
  manualActiveUntil = performance.now() + 4000;

  if (state) {
    const svg = renderKamon(buildPlan(state.params), previewColors(theme, state.inverted));
    container.replaceChildren(svg);
    if (fluid) {
      burstFromContour(fluid, svg, frame, theme, 24);
    }
  } else if (fluid) {
    swirlAtCenter(fluid, frame, theme);
  }
}

/** 銘・落款・紋籍の各テキストを用意する(銘は一文字ずつ span に分割) */
function setTexts(): void {
  if (!state) return;
  const p = state.params;
  ownerEl.textContent = `「${state.name}」の紋`;
  nameEl.replaceChildren(
    ...[...state.monName].map((ch) => {
      const s = document.createElement('span');
      s.textContent = ch;
      return s;
    }),
  );
  sealEl.textContent = [...state.name][0] ?? '紋';
  metaEl.textContent =
    `意匠 ${MOTIF_NAMES[p.motif]} ・ 紋数 ${KANJI_NUM[p.n]} ・ ` +
    `紋籍 第${p.seed.toString(16).toUpperCase().padStart(8, '0')}号`;
}

/** 紋(SVG)から、筆演出が使う白=墨のマスクを起こす。失敗しても演出は続ける */
function buildCrestMask(plan: ReturnType<typeof buildPlan>): Promise<HTMLCanvasElement | undefined> {
  const maskSvg = renderKamon(plan, { ink: '#ffffff', paper: '#000000' });
  maskSvg.setAttribute('width', '360');
  maskSvg.setAttribute('height', '360');
  return renderCrestMask(new XMLSerializer().serializeToString(maskSvg)).catch(() => undefined);
}

async function draw(withCeremony: boolean): Promise<void> {
  if (!state) return;
  const seq = ++drawSeq; // draw 世代。非同期の支度が古い生成に紛れ込むのを防ぐ
  ceremony?.cancel();
  ceremony = null;
  ink?.cancel();
  ink = null;
  revealCtrl?.kill();
  revealCtrl = null;
  invertCtrl?.cancel();
  invertCtrl = null;
  stageInteractive?.stop();

  const plan = buildPlan(state.params);
  const theme = currentTheme();
  const animated = withCeremony && !reducedMotion();

  /*
   * 開幕ゲート — 支度が済むまで幕を上げない。
   */
  let mask: HTMLCanvasElement | undefined;
  let pending: Promise<HTMLCanvasElement | undefined> | undefined;
  if (animated) {
    pending = buildCrestMask(plan);
    warmInk(inkCanvas);
    mask = await Promise.race([
      pending,
      new Promise<undefined>((r) => setTimeout(() => r(undefined), GATE_MS)),
    ]);
    if (seq !== drawSeq) return; // 待つ間に次の生成が始まっていた
  }

  const svg = renderKamon(plan, previewColors(theme, state.inverted));
  container.replaceChildren(svg);
  setTexts();
  const isFirstReveal = !revealed;
  revealed = true;
  revealResultContainer(result, stageEl, isFirstReveal);

  if (!animated) {
    // 儀式を伴わない表示(共有リンクからの復元など)でも箔押し・チルト・輪郭バーストを効かせる
    resetRevealVisuals(revealEls);
    stageInteractive?.start();
    manualActiveUntil = performance.now() + 4500;
    requestAnimationFrame(() => {
      if (seq === drawSeq && fluid) {
        burstFromContour(fluid, container.querySelector('svg'), frame, currentTheme(), 20);
      }
    });
    return;
  }

  {
    const { seed, n } = state.params;

    if (fluid) {
      swirlAtCenter(fluid, frame, theme);
    }

    // 拍子(拡散フェーズ + 筆フェーズ)。ink.ts と揃える
    const totalMs = brushDurationMs(n);
    const bloomMs = bloomDurationMs();
    const startMs = 500; // 最初の一滴まで(詠唱テキストを単独で浮かび上がらせる時間)
    const writeStartMs = startMs + bloomMs; // 筆フェーズ開始(拡散が引いた後)
    const writeMs = totalMs - bloomMs; // 筆フェーズの長さ
    const climaxAt = writeStartMs + writeMs; // 紋の書き上がり = 決めの時刻

    // 演出全体で共有する時計の原点。GSAP も WebGL もここからの経過で動かす
    const t0 = performance.now();

    ceremony = playCeremony(svg, plan, {
      inverted: state.inverted,
      seed,
      splash: splashEl,
      element: elementEl,
      motif: state.params.motif,
      minimal: true,
      burstAt: writeStartMs,
      climaxAt,
      splashColor: theme.splashColor,
    });

    const startInk = (crest: HTMLCanvasElement): void => {
      ink = playInkBurst(inkCanvas, {
        seed,
        n,
        startAt: t0 + startMs,
        durationMs: totalMs + 400,
        crest,
        inkRgb: theme.inkRgb,
        inkThinRgb: theme.inkThinRgb,
      });
    };
    if (mask) {
      startInk(mask);
    } else {
      pending?.then((late) => {
        if (seq !== drawSeq || !late) return;
        startInk(late);
      });
    }

    revealCtrl = createRevealTimeline(revealEls, {
      writeStartMs,
      climaxAtMs: climaxAt,
      seed,
      n,
      burstColors: theme.burstColors,
      onClimax: () => {
        if (seq !== drawSeq || !fluid) return;
        manualActiveUntil = performance.now() + 5000;
        burstFromContour(fluid, container.querySelector('svg'), frame, currentTheme(), 24);
      },
      onFoilReady: () => stageInteractive?.start(),
    });
  }
}

function generate(rawName: string, withCeremony: boolean = true): void {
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
  state = { name, params, monName: kamonName(params), inverted: state?.inverted ?? false };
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
    }, 400);
  }
});

// 純粋な家紋単体 PNG 書き出し(背面流体エフェクトと分離)
saveBtn.addEventListener('click', () => {
  if (!state) return;
  const pureSvg = renderKamon(buildPlan(state.params), purePngColors(currentTheme(), state.inverted));
  exportPng(pureSvg, `kamon-${state.name}.png`)
    .then(() => {
      showToast(toastEl, '純粋PNGを保存しました');
    })
    .catch((err) => {
      console.error(err);
      showToast(toastEl, '画像の保存に失敗しました');
    });
});

// 純粋な家紋単体 SVG 書き出し(背面流体エフェクトと分離)
saveSvgBtn.addEventListener('click', () => {
  if (!state) return;
  try {
    const pureSvg = renderKamon(buildPlan(state.params), pureSvgColors(currentTheme(), state.inverted));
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
  const text = `「${state.name}」の紋は「${state.monName}」でした。 #あなたの紋`;
  const intent = new URL('https://twitter.com/intent/tweet');
  intent.searchParams.set('text', text);
  intent.searchParams.set('url', url.toString());
  window.open(intent, '_blank', 'noopener');
  showToast(toastEl, 'Xの共有画面を開きました');
});

invertBtn.addEventListener('click', () => {
  if (!state) return;
  ++drawSeq; // 待機中の非同期ゲートがあれば無効化
  ceremony?.cancel();
  ceremony = null;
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
      const plan = buildPlan(current.params);
      const svg = renderKamon(plan, previewColors(currentTheme(), current.inverted));
      container.replaceChildren(svg);
      setTexts();
      result.hidden = false;
      revealed = true;
      resetRevealVisuals(revealEls);
    },
    () => {
      invertCtrl = null;
      stageInteractive?.start();
      stageInteractive?.sweepFoil();
      if (fluid) {
        manualActiveUntil = performance.now() + 4500;
        burstFromContour(fluid, container.querySelector('svg'), frame, currentTheme(), 20);
      }
    },
  );
});

/* ---------------- 流体メインループ・ドラッグ連動・調律UI初期化 ---------------- */

function initFluidLayer(): void {
  fluid = new FluidSimulation(fluidCanvas);
  fluid.init();
  fluid.resize(window.innerWidth, window.innerHeight);
  syncFluidSettingsToEngine();

  const backendName = fluid.getBackendName();
  fluidBackendBadge.textContent = backendName;
  fluidBadgePill.textContent = backendName === 'WebGL2 GPU' ? 'WebGL2' : 'Canvas2D';

  const panelCtrl = setupFluidPanelMotion(fluidPanel, fluidToggleBtn, fluidCloseBtn);
  panelCtrl.setOpen(window.innerWidth >= 1100, true);
  syncFluidPanelUI();

  for (const btn of themeButtons) {
    btn.addEventListener('click', () => {
      const next = btn.dataset.theme as FluidThemeId | undefined;
      if (!next || !(next in FLUID_THEMES) || next === themeId) return;
      applyTheme(next, true);
      showToast(toastEl, `テーマ「${currentTheme().nameJa}」に切り替えました`);
    });
  }

  plumeToggle.addEventListener('change', () => {
    plumeEnabled = plumeToggle.checked;
    manualActiveUntil = performance.now() + 3000;
    showToast(toastEl, plumeEnabled ? '常時プルームをONにしました' : '常時プルームをOFFにしました');
  });

  rangeDissipation.addEventListener('input', () => {
    dyeDissipation = clampVal(parseFloat(rangeDissipation.value), 0.15, 2.4);
    valDissipation.textContent = dyeDissipation.toFixed(2);
    syncFluidSettingsToEngine();
  });

  rangeCurl.addEventListener('input', () => {
    curlStrength = clampVal(parseFloat(rangeCurl.value), 0, 60);
    valCurl.textContent = String(Math.round(curlStrength));
    syncFluidSettingsToEngine();
  });

  rangeBloom.addEventListener('input', () => {
    bloomIntensity = clampVal(parseFloat(rangeBloom.value), 0, 1.5);
    valBloom.textContent = bloomIntensity.toFixed(2);
    syncFluidSettingsToEngine();
  });

  fluidBurstBtn.addEventListener('click', () => {
    if (!fluid) return;
    manualActiveUntil = performance.now() + 5000;
    const theme = currentTheme();
    if (state) {
      burstFromContour(fluid, container.querySelector('svg'), frame, theme, 26);
    } else {
      swirlAtCenter(fluid, frame, theme);
    }
  });

  fluidClearBtn.addEventListener('click', () => {
    fluid?.clear();
    showToast(toastEl, '流体を清めました');
  });

  // 背景ドラッグによる流体スプラット
  let dragging = false;
  let lastX = 0;
  let lastY = 0;
  let lastTime = 0;

  window.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('input, button, select, label, a, #fluid-panel, #fluid-panel-toggle')) {
      return;
    }
    dragging = true;
    lastX = e.clientX;
    lastY = e.clientY;
    lastTime = performance.now();
    manualActiveUntil = lastTime + 5000;

    if (fluid) {
      const viewW = Math.max(1, window.innerWidth);
      const viewH = Math.max(1, window.innerHeight);
      const theme = currentTheme();
      const col = theme.glowRgb01;
      fluid.splat(
        e.clientX / viewW,
        e.clientY / viewH,
        (Math.random() - 0.5) * 260,
        -80 - Math.random() * 140,
        col[0],
        col[1],
        col[2],
        0.024,
        0.85,
      );
    }
  });

  window.addEventListener('pointermove', (e) => {
    if (!dragging || !fluid) return;
    const now = performance.now();
    const dt = Math.max(0.004, (now - lastTime) / 1000);
    const dx = e.clientX - lastX;
    const dy = e.clientY - lastY;
    lastX = e.clientX;
    lastY = e.clientY;
    lastTime = now;
    manualActiveUntil = now + 5000;

    const viewW = Math.max(1, window.innerWidth);
    const viewH = Math.max(1, window.innerHeight);
    const vx = clampVal(dx / dt, -2600, 2600);
    const vy = clampVal(dy / dt, -2600, 2600);
    const theme = currentTheme();
    const col = Math.random() < 0.35 ? theme.plumeRgb01Alt : theme.glowRgb01;
    fluid.splat(e.clientX / viewW, e.clientY / viewH, vx, vy, col[0], col[1], col[2], 0.024, 0.92);
  });

  const endDrag = (): void => {
    dragging = false;
  };
  window.addEventListener('pointerup', endDrag);
  window.addEventListener('pointercancel', endDrag);

  window.addEventListener('resize', () => {
    fluid?.resize(window.innerWidth, window.innerHeight);
  });

  const plumeAcc = { value: 0 };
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
      const theme = currentTheme();

      let centerXNorm = 0.5;
      if (!result.hidden) {
        const rect = frame.getBoundingClientRect();
        if (rect.width > 4) {
          centerXNorm = clampVal((rect.left + rect.width * 0.5) / Math.max(1, window.innerWidth), 0.15, 0.85);
        }
      }

      if (plumeEnabled) {
        emitBottomPlume(fluid, theme, dt, timeSec, centerXNorm, plumeAcc);
      }

      if (!reducedMotion() || plumeEnabled || nowMs < manualActiveUntil) {
        fluid.step(dt, timeSec);
      }
      fluid.render(timeSec, {
        themeId: theme.id,
        bgTopRgb: theme.bgTopRgb,
        bgBotRgb: theme.bgBotRgb,
        bloomIntensity,
        bloom: bloomIntensity > 0.005,
        caustics: theme.caustics,
        heatGlow: theme.heatGlow,
      });
    } else {
      lastFrameMs = nowMs;
    }
    requestAnimationFrame(frameLoop);
  };

  if (!reducedMotion()) {
    swirlAtCenter(fluid, frame, currentTheme());
  }
  requestAnimationFrame(frameLoop);
}

/* デバッグギャラリー: ?debug=gallery で多数のシードを一覧表示 */
function renderGallery(): void {
  const names = [
    '山田太郎', '佐藤花子', 'すずき', 'タナカ', 'watanabe', 'ito hiroshi',
    '高橋', '小林一茶', '紫式部', '宮本武蔵', 'あい', 'ん',
    'Claude', 'Anthropic', 'kamon', '紋', '雪月花', '風林火山',
    '春夏秋冬', 'a', 'zz', '12345', '田中田中田中', '東京都港区',
  ];
  document.querySelector('main')!.style.display = 'none';
  const grid = document.createElement('div');
  grid.id = 'gallery';
  const q = new URLSearchParams(location.search);
  const forceMotif = q.get('motif') as KamonParams['motif'] | null;
  const forceStyle = q.get('style') as KamonParams['lineStyle'] | null;
  const forceComp = q.get('comp') as KamonParams['composition'] | null;
  const theme = currentTheme();
  names.forEach((n, i) => {
    let params = generateKamon(n);
    if (forceMotif) params = { ...params, motif: forceMotif, n: 3 + (i % 10) };
    if (forceStyle) params = { ...params, lineStyle: forceStyle };
    if (forceComp) params = { ...params, composition: forceComp, accent: 'none' };
    const fig = document.createElement('figure');
    fig.appendChild(renderKamon(buildPlan(params), purePngColors(theme, false)));
    const cap = document.createElement('figcaption');
    cap.textContent = `${n} — ${kamonName(params)}`;
    fig.appendChild(cap);
    grid.appendChild(fig);
  });
  document.body.appendChild(grid);
}

/* デバッグ: ?debug=ink&n=名前&t=秒 で筆紋を任意時刻で凍結表示 */
async function freezeInk(): Promise<void> {
  const q = new URLSearchParams(location.search);
  const name = normalizeName(q.get('n') ?? '宮本武蔵');
  const params = generateKamon(name);
  const theme = currentTheme();
  state = { name, params, monName: kamonName(params), inverted: false };
  const plan = buildPlan(params);
  container.replaceChildren(renderKamon(plan, purePngColors(theme, false)));
  setTexts();
  result.hidden = false;
  document.querySelector('.stage')?.scrollIntoView({ block: 'center' });

  const maskSvg = renderKamon(plan, { ink: '#ffffff', paper: '#000000' });
  maskSvg.setAttribute('width', '360');
  maskSvg.setAttribute('height', '360');
  const mask = await renderCrestMask(new XMLSerializer().serializeToString(maskSvg));

  const freeze = (t: number): void => {
    ink?.cancel();
    ink = playInkBurst(inkCanvas, {
      seed: params.seed,
      n: params.n,
      startAt: performance.now(),
      durationMs: 2000,
      crest: mask,
      freezeAt: t,
      inkRgb: theme.inkRgb,
      inkThinRgb: theme.inkThinRgb,
    });
  };
  freeze(Number(q.get('t') ?? '0.5'));

  interface InkDebug { freeze: (t: number) => void; cap: () => string }
  (window as unknown as { ink: InkDebug }).ink = {
    freeze,
    cap: (): string => {
      const side = 480;
      const out = document.createElement('canvas');
      out.width = side;
      out.height = side;
      const ctx = out.getContext('2d')!;
      ctx.fillStyle = theme.exportBg;
      ctx.fillRect(0, 0, side, side);
      ctx.drawImage(inkCanvas, 0, 0, side, side);
      return out.toDataURL('image/png').split(',')[1];
    },
  };
}

function scheduleWarm(): void {
  const warm = (): void => { warmInk(inkCanvas); };
  const idle = (window as unknown as {
    requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => void;
  }).requestIdleCallback;
  if (idle) idle(warm, { timeout: 300 });
  else setTimeout(warm, 200);
  input.addEventListener('focus', () => setTimeout(warm, 0), { once: true });
}

const query = new URLSearchParams(location.search);
if (query.get('debug') === 'ink') {
  fluidPanel.hidden = true;
  fluidToggleBtn.hidden = true;
  fluidCanvas.hidden = true;
  freezeInk();
} else if (query.get('debug') === 'gallery') {
  fluidPanel.hidden = true;
  fluidToggleBtn.hidden = true;
  fluidCanvas.hidden = true;
  renderGallery();
} else {
  inputMotion = setupInputMotion(input, inputWrap, inputLineActive);
  primaryBtnMotion = setupMagneticPrimaryButton(generateBtn);
  setupActionButtons([saveBtn, saveSvgBtn, shareBtn, invertBtn]);
  stageInteractive = createStageInteractive(frame, stageRingEl, shineEl);
  initFluidLayer();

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
  scheduleWarm();
  if (initial) {
    input.value = initial;
    generate(initial, false);
  }
}
