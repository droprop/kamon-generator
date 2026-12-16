(function () {
  'use strict';

  const M = window.Montsuzuri || {};
  const THEMES = M.THEMES || {};
  const MOTIFS = Array.isArray(M.MOTIFS) ? M.MOTIFS : [];
  const FRAMES = Array.isArray(M.FRAMES) ? M.FRAMES : [];
  const CORES = Array.isArray(M.CORES) ? M.CORES : [];
  const PLUME_MODES = Array.isArray(M.PLUME_MODES) ? M.PLUME_MODES : [];
  const PRESETS = Array.isArray(M.PRESETS) ? M.PRESETS : [];
  const UTIL = M.UTIL || {
    clamp: function (v, min, max) {
      if (!Number.isFinite(v)) return min;
      return v < min ? min : v > max ? max : v;
    },
    lerp: function (a, b, t) {
      return a + (b - a) * t;
    },
    rand: function (min, max) {
      return min + Math.random() * (max - min);
    },
    hashString: function (str) {
      const s = String(str || '紋綴');
      let h = 2166136261 >>> 0;
      for (let i = 0; i < s.length; i++) {
        h ^= s.charCodeAt(i);
        h = Math.imul(h, 16777619);
      }
      return h >>> 0;
    },
    mulberry32: function (seed) {
      let a = seed >>> 0;
      return function () {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    },
  };

  const { clamp, rand } = UTIL;
  const KOYOMI = M.Koyomi || null;
  const SECRET_CRESTS = Array.isArray(M.SECRET_CRESTS) ? M.SECRET_CRESTS : [];
  const GALLERY_STORAGE_KEY = 'montsuzuri_gallery_v1';
  const CODEX_STORAGE_KEY = 'montsuzuri_codex_v1';
  const MAX_GALLERY_ITEMS = 24;

  const dom = {
    fluidCanvas: document.getElementById('fluid-canvas'),
    stageViewport: document.getElementById('stage-viewport'),
    kamonStage: document.getElementById('kamon-stage'),
    kamonAura: document.querySelector('#kamon-stage .kamon-aura'),
    kamonSvg: document.getElementById('kamon-svg'),
    fxCanvas: document.getElementById('fx-canvas'),

    rendererBadge: document.getElementById('renderer-badge'),
    stageCrestCard: document.getElementById('stage-crest-card'),
    stageCrestName: document.getElementById('stage-crest-name'),
    stageReading: document.getElementById('stage-reading'),
    stageSeedPill: document.getElementById('stage-seed-pill'),
    stageOriginStory: document.getElementById('stage-origin-story'),
    stageHint: document.getElementById('stage-hint'),

    heroSeedBar: document.getElementById('hero-seed-bar'),
    heroSeedInput: document.getElementById('hero-seed-input'),
    heroSeedBtn: document.getElementById('hero-seed-btn'),

    btnRandom: document.getElementById('btn-random'),
    btnBurst: document.getElementById('btn-burst'),
    btnGuides: document.getElementById('btn-guides'),
    btnAudio: document.getElementById('btn-audio'),
    btnZen: document.getElementById('btn-zen'),
    btnSaveGallery: document.getElementById('btn-save-gallery'),

    atelierPanel: document.getElementById('atelier-panel'),
    panelBackdrop: document.getElementById('panel-backdrop'),
    btnPanelToggle: document.getElementById('btn-panel-toggle'),
    btnPanelClose: document.getElementById('btn-panel-close'),
    panelCrestName: document.getElementById('panel-crest-name'),
    panelSeedPill: document.getElementById('panel-seed-pill'),
    panelOriginStory: document.getElementById('panel-origin-story'),
    tabButtons: Array.from(document.querySelectorAll('.tab-btn[data-tab]')),
    tabPanes: {
      design: document.getElementById('tab-design'),
      fluid: document.getElementById('tab-fluid'),
      export: document.getElementById('tab-export'),
    },

    inputSeed: document.getElementById('input-seed'),
    btnSeedGen: document.getElementById('btn-seed-gen'),
    btnTodayKoyomi: document.getElementById('btn-today-koyomi'),
    panelKoyomiMoon: document.getElementById('panel-koyomi-moon'),
    panelKoyomiTitle: document.getElementById('panel-koyomi-title'),
    panelKoyomiDesc: document.getElementById('panel-koyomi-desc'),
    presetGrid: document.getElementById('preset-grid'),
    motifGrid: document.getElementById('motif-grid'),
    frameGrid: document.getElementById('frame-grid'),
    selectCore: document.getElementById('select-core'),
    toggleOutline: document.getElementById('toggle-outline'),
    toggleSwords: document.getElementById('toggle-swords'),
    toggleDouble: document.getElementById('toggle-double'),
    toggleGuides: document.getElementById('toggle-guides'),

    rangeSymmetry: document.getElementById('range-symmetry'),
    valSymmetry: document.getElementById('val-symmetry'),
    rangeRotation: document.getElementById('range-rotation'),
    valRotation: document.getElementById('val-rotation'),
    rangeScale: document.getElementById('range-scale'),
    valScale: document.getElementById('val-scale'),
    rangeStroke: document.getElementById('range-stroke'),
    valStroke: document.getElementById('val-stroke'),

    themeGrid: document.getElementById('theme-grid'),
    selectPlume: document.getElementById('select-plume'),
    rangeDissipation: document.getElementById('range-dissipation'),
    valDissipation: document.getElementById('val-dissipation'),
    rangeCurl: document.getElementById('range-curl'),
    valCurl: document.getElementById('val-curl'),
    rangeBloom: document.getElementById('range-bloom'),
    valBloom: document.getElementById('val-bloom'),
    rangePlumePower: document.getElementById('range-plume-power'),
    valPlumePower: document.getElementById('val-plume-power'),
    btnPanelAudio: document.getElementById('btn-panel-audio'),
    btnClearFluid: document.getElementById('btn-clear-fluid'),
    techNote: document.getElementById('tech-note'),

    btnExportSvg: document.getElementById('btn-export-svg'),
    btnExportPng: document.getElementById('btn-export-png'),
    btnExportPoster: document.getElementById('btn-export-poster'),
    btnCopyJson: document.getElementById('btn-copy-json'),
    codexSummary: document.getElementById('codex-summary'),
    codexProgressMeta: document.getElementById('codex-progress-meta'),
    secretCodexGrid: document.getElementById('secret-codex-grid'),
    btnPanelSaveGallery: document.getElementById('btn-panel-save-gallery'),
    galleryList: document.getElementById('gallery-list'),

    toast: document.getElementById('toast'),
  };

  const initialPreset = PRESETS[0] || {
    id: 'tomoe_gold',
    params: {
      motif: 'tomoe',
      frame: 'maru',
      core: 'none',
      symmetry: 3,
      rotation: 0,
      scale: 0.92,
      strokeWidth: 3.2,
      style: 'solid',
      addSwords: false,
      doubleLayer: false,
      showGuides: false,
      seedText: '風林火山',
      theme: 'gold',
      plumeMode: 'smolder',
    },
  };

  const initialTheme = THEMES[initialPreset.params.theme] || THEMES.gold || {
    id: 'gold',
    nameJa: '漆黒×金箔',
    isLightPaper: false,
    inkMode: 0,
    bgCss: 'radial-gradient(circle at 50% 45%, #17141d 0%, #0a090e 58%, #040407 100%)',
    bgTopRgb: [0.045, 0.04, 0.06],
    bgBotRgb: [0.014, 0.012, 0.02],
    crestFill: '#f3cf7a',
    crestStroke: '#ffe7a8',
    accentHex: '#e5b85c',
    glowRgb01: [0.95, 0.76, 0.3],
    plumeRgb01: [0.92, 0.68, 0.22],
    plumeRgb01Alt: [0.68, 0.34, 0.14],
    particleColors: ['#ffe69c', '#e6b84c', '#fff3cc', '#b8862d'],
    defaultDissipation: 0.72,
    defaultCurl: 30,
    defaultBloom: 0.78,
    defaultPlume: 'smolder',
  };

  const state = {
    params: { ...initialPreset.params, secretId: null },
    fluid: {
      dyeDissipation: Number.isFinite(initialTheme.defaultDissipation) ? initialTheme.defaultDissipation : 0.72,
      curl: Number.isFinite(initialTheme.defaultCurl) ? initialTheme.defaultCurl : 30,
      bloomIntensity: Number.isFinite(initialTheme.defaultBloom) ? initialTheme.defaultBloom : 0.78,
      plumePower: 1.0,
    },
    activePresetId: initialPreset.id,
    activeTab: 'design',
    isZen: false,
    isPanelCollapsed: false,
    isTodayKoyomiActive: false,
    todayKoyomi: null,
    currentResult: null,
    metricsDirty: true,
    stageMetrics: {
      viewW: window.innerWidth || 1280,
      viewH: window.innerHeight || 720,
      cx: (window.innerWidth || 1280) * 0.5,
      cy: (window.innerHeight || 720) * 0.5,
      cxNorm: 0.5,
      cyNorm: 0.5,
      radiusPx: 180,
      pxPerSvgUnit: 1.5,
    },
    plumeAcc: 0,
    contourAcc: 0,
    contourCursor: 0,
    resonance: 0,
    resonanceApplied: false,
    lastResonanceRippleMs: 0,
    pointer: {
      down: false,
      pointerId: null,
      lastX: 0,
      lastY: 0,
      lastTime: 0,
    },
    gallery: [],
    codex: {
      motifs: [],
      secrets: [],
      koyomiDays: [],
    },
    toastTimer: null,
    revealRaf: null,
    rafId: null,
    isHidden: typeof document !== 'undefined' ? document.hidden : false,
  };

  const fluidRenderOpts = {
    themeId: initialTheme.id,
    inkMode: initialTheme.inkMode ? 1 : 0,
    bgTopRgb: initialTheme.bgTopRgb,
    bgBotRgb: initialTheme.bgBotRgb,
    bloomIntensity: state.fluid.bloomIntensity,
    bloom: true,
    caustics: false,
    heatGlow: false,
  };

  let fluidInk = null;
  let kamonEngine = null;
  let fxLayer = null;
  let waAudio = null;

  function getCurrentTheme() {
    return THEMES[state.params.theme] || initialTheme;
  }

  function showToast(message) {
    if (!dom.toast) return;
    dom.toast.textContent = String(message || '');
    dom.toast.classList.add('is-visible');
    if (state.toastTimer) {
      clearTimeout(state.toastTimer);
    }
    state.toastTimer = setTimeout(function () {
      dom.toast.classList.remove('is-visible');
      state.toastTimer = null;
    }, 2400);
  }

  function playUiTick() {
    if (waAudio && typeof waAudio.playClickTick === 'function') {
      waAudio.playClickTick();
    }
  }

  function playCrestSound() {
    if (waAudio && typeof waAudio.playCrestChime === 'function') {
      waAudio.playCrestChime(state.params.theme, state.params.symmetry);
    }
  }

  function updateRendererBadge() {
    if (!dom.rendererBadge) return;
    let label = 'Canvas2D';
    if (fluidInk && typeof fluidInk.getBackendName === 'function') {
      label = fluidInk.getBackendName();
    } else if (fluidInk && fluidInk.backend) {
      label = fluidInk.backend;
    }
    dom.rendererBadge.textContent = label;
  }

  function measureStageMetrics() {
    const viewW = Math.max(1, window.innerWidth || document.documentElement.clientWidth || 1);
    const viewH = Math.max(1, window.innerHeight || document.documentElement.clientHeight || 1);
    let cx = viewW * 0.5;
    let cy = viewH * 0.5;
    let svgMinSide = Math.min(viewW, viewH) * 0.45;

    if (dom.kamonSvg) {
      const rect = dom.kamonSvg.getBoundingClientRect();
      if (rect && rect.width > 4 && rect.height > 4) {
        cx = rect.left + rect.width * 0.5;
        cy = rect.top + rect.height * 0.5;
        svgMinSide = Math.min(rect.width, rect.height);
      }
    }

    const pxPerSvgUnit = svgMinSide / 240;
    const radiusPx = Math.max(24, 92 * pxPerSvgUnit);

    state.stageMetrics.viewW = viewW;
    state.stageMetrics.viewH = viewH;
    state.stageMetrics.cx = cx;
    state.stageMetrics.cy = cy;
    state.stageMetrics.cxNorm = clamp(cx / viewW, 0.05, 0.95);
    state.stageMetrics.cyNorm = clamp(cy / viewH, 0.05, 0.95);
    state.stageMetrics.radiusPx = radiusPx;
    state.stageMetrics.pxPerSvgUnit = pxPerSvgUnit;
    state.metricsDirty = false;
  }

  function handleResize() {
    state.metricsDirty = true;
    const viewW = Math.max(1, window.innerWidth || document.documentElement.clientWidth || 1);
    const viewH = Math.max(1, window.innerHeight || document.documentElement.clientHeight || 1);

    if (fluidInk && typeof fluidInk.resize === 'function') {
      fluidInk.resize(viewW, viewH);
    } else if (dom.fluidCanvas) {
      dom.fluidCanvas.width = viewW;
      dom.fluidCanvas.height = viewH;
    }

    if (fxLayer && typeof fxLayer.resize === 'function') {
      fxLayer.resize(viewW, viewH);
    }

    measureStageMetrics();
  }

  function splatFluid(nx, ny, vxPx, vyPx, colorRgb01, radiusNorm, intensity) {
    if (!fluidInk || typeof fluidInk.splat !== 'function') return;
    if (!Number.isFinite(nx) || !Number.isFinite(ny) || !Number.isFinite(vxPx) || !Number.isFinite(vyPx)) {
      return;
    }
    const safeNx = clamp(nx, 0.001, 0.999);
    const safeNy = clamp(ny, 0.001, 0.999);
    const safeVx = clamp(vxPx, -3600, 3600);
    const safeVy = clamp(vyPx, -3600, 3600);
    const col = Array.isArray(colorRgb01) && colorRgb01.length >= 3 ? colorRgb01 : [0.95, 0.76, 0.3];
    const r = Number.isFinite(col[0]) ? col[0] : 0.95;
    const g = Number.isFinite(col[1]) ? col[1] : 0.76;
    const b = Number.isFinite(col[2]) ? col[2] : 0.3;
    const safeRad = Number.isFinite(radiusNorm) ? radiusNorm : 0.025;
    const safeInt = Number.isFinite(intensity) ? intensity : 1.0;

    fluidInk.splat(safeNx, safeNy, safeVx, safeVy, r, g, b, safeRad, safeInt);
  }

  function buildFluidRenderOptions() {
    const theme = getCurrentTheme();
    const bloom = clamp(Number(state.fluid.bloomIntensity), 0, 1.5);
    fluidRenderOpts.themeId = theme.id;
    fluidRenderOpts.inkMode = theme.inkMode ? 1 : 0;
    fluidRenderOpts.bgTopRgb = theme.bgTopRgb;
    fluidRenderOpts.bgBotRgb = theme.bgBotRgb;
    fluidRenderOpts.bloomIntensity = bloom;
    fluidRenderOpts.bloom = bloom > 0.005;
    fluidRenderOpts.caustics = theme.id === 'indigo';
    fluidRenderOpts.heatGlow = theme.id === 'crimson';
    return fluidRenderOpts;
  }

  function syncFluidConfig() {
    if (fluidInk && typeof fluidInk.setSettings === 'function') {
      fluidInk.setSettings({
        dissipation: clamp(Number(state.fluid.dyeDissipation), 0.2, 2.6),
        curl: clamp(Number(state.fluid.curl), 0, 60),
        bloomIntensity: clamp(Number(state.fluid.bloomIntensity), 0, 1.5),
      });
    }
    updateTechNote();
  }

  function updateTechNote(changedKey) {
    if (!dom.techNote) return;
    const theme = getCurrentTheme();
    const plumeObj = PLUME_MODES.find(function (p) {
      return p.id === state.params.plumeMode;
    });
    const modeLine = plumeObj ? plumeObj.desc : '';
    const inkLabel = theme.inkMode === 1
      ? '和紙減算モード (inkMode: 1): 濃淡の墨が和紙繊維へ滲み込む表現'
      : '漆黒加算モード (inkMode: 0): 光彩と色料が暗闇で重なり輝く表現';

    let focusTip = '';
    if (changedKey === 'dissipation') {
      const d = state.fluid.dyeDissipation;
      focusTip = d < 0.6
        ? '余韻 (dyeDissipation) が低いため、墨や炎の軌跡が長く画面に留まります。'
        : d > 1.4
          ? '余韻 (dyeDissipation) が高いため、色料が素早く消え軽やかな立ち昇りになります。'
          : '余韻 (dyeDissipation) は標準域で、渦と消滅の均衡が保たれています。';
    } else if (changedKey === 'curl') {
      const c = state.fluid.curl;
      focusTip = c >= 40
        ? '渦度閉じ込め (curl) が強く、小さな渦が巻き上がり細やかな煙・波文を生み出します。'
        : c <= 12
          ? '渦度閉じ込め (curl) が弱く、滑らかで層流に近い静かな流れになります。'
          : '渦度閉じ込め (curl) により自然な対流のうねりが維持されています。';
    } else if (changedKey === 'bloom') {
      const b = state.fluid.bloomIntensity;
      focusTip = b >= 0.9
        ? '光の滲み (bloomIntensity) が強く、高輝度領域が柔らかなハレーションを帯びます。'
        : b <= 0.35
          ? '光の滲み (bloomIntensity) を抑え、墨の滲みや輪郭美を際立たせています。'
          : '適度なブルームが家紋背面の空気感を演出しています。';
    } else if (changedKey === 'power') {
      focusTip = `噴出の強さ (${state.fluid.plumePower.toFixed(2)}x) により上昇速度と粒子発生レートを乗算調整しています。`;
    } else {
      focusTip = modeLine;
    }

    dom.techNote.textContent = `${focusTip} ／ ${inkLabel}`;
  }

  function applyThemeVisuals(themeId, resetDefaults) {
    const theme = THEMES[themeId] || initialTheme;
    state.params.theme = theme.id;

    Object.keys(THEMES).forEach(function (id) {
      document.body.classList.remove('theme-' + id);
    });
    document.body.classList.add('theme-' + theme.id);
    document.body.setAttribute('data-theme', theme.id);

    if (resetDefaults) {
      state.fluid.dyeDissipation = clamp(Number(theme.defaultDissipation), 0.2, 2.6);
      state.fluid.curl = clamp(Number(theme.defaultCurl), 0, 60);
      state.fluid.bloomIntensity = clamp(Number(theme.defaultBloom), 0, 1.5);
      state.params.plumeMode = theme.defaultPlume || state.params.plumeMode;
    }

    syncFluidControlsToUI();
    syncFluidConfig();
    renderThemeGridState();
  }

  function cancelRevealRitual() {
    if (state.revealRaf !== null) {
      cancelAnimationFrame(state.revealRaf);
      state.revealRaf = null;
    }
    if (dom.stageCrestCard) {
      dom.stageCrestCard.classList.remove('is-revealing');
    }
  }

  function svgLocalPointToScreen(el, localPt) {
    if (!localPt || !Number.isFinite(localPt.x) || !Number.isFinite(localPt.y)) return null;
    try {
      if (dom.kamonSvg && typeof dom.kamonSvg.createSVGPoint === 'function' && typeof el.getScreenCTM === 'function') {
        const ctm = el.getScreenCTM();
        if (ctm) {
          const svgPt = dom.kamonSvg.createSVGPoint();
          svgPt.x = localPt.x;
          svgPt.y = localPt.y;
          const out = svgPt.matrixTransform(ctm);
          if (Number.isFinite(out.x) && Number.isFinite(out.y)) {
            return { x: out.x, y: out.y };
          }
        }
      }
    } catch (_err) {}
    const m = state.stageMetrics;
    return {
      x: m.cx + localPt.x * m.pxPerSvgUnit,
      y: m.cy + localPt.y * m.pxPerSvgUnit,
    };
  }

  function runRevealRitual(result, theme) {
    cancelRevealRitual();
    if (!dom.kamonSvg || !result) {
      triggerKamonBurst();
      return;
    }

    // Mount guides temporarily during the drawing ritual so compass construction leads into the crest
    const fullMarkup = result.guideMarkup
      ? `${result.guideMarkup}${result.innerMarkup || result.svgMarkup || ''}`
      : (result.svgMarkup || result.innerMarkup || '');
    dom.kamonSvg.innerHTML = fullMarkup;

    const shapeSel = 'path, circle, ellipse, polygon, rect, line';
    const guideGroup = dom.kamonSvg.querySelector('.kamon-guides');
    const crestGroup = dom.kamonSvg.querySelector('.kamon-crest');
    const guideEls = guideGroup ? Array.from(guideGroup.querySelectorAll(shapeSel)) : [];
    const crestEls = crestGroup
      ? Array.from(crestGroup.querySelectorAll(shapeSel)).filter(function (el) {
          return !(el.closest && el.closest('defs'));
        })
      : [];

    if (crestEls.length === 0 || typeof crestEls[0].getTotalLength !== 'function') {
      if (!state.params.showGuides) {
        dom.kamonSvg.innerHTML = result.innerMarkup || result.svgMarkup || '';
      }
      triggerKamonBurst();
      return;
    }

    const guideItems = [];
    guideEls.forEach(function (el) {
      let len = 0;
      try {
        len = typeof el.getTotalLength === 'function' ? el.getTotalLength() : 0;
      } catch (_e) {
        len = 0;
      }
      if (!Number.isFinite(len) || len <= 0.5) return;
      const origOp = el.getAttribute('opacity');
      el.style.opacity = '0';
      el.style.strokeDasharray = `${len}`;
      el.style.strokeDashoffset = `${len}`;
      guideItems.push({ el, len, origOp });
    });

    const crestItems = [];
    const drawPenColor = theme.crestStroke || theme.crestFill || '#ffe7a8';
    crestEls.forEach(function (el) {
      let len = 0;
      try {
        len = typeof el.getTotalLength === 'function' ? el.getTotalLength() : 0;
      } catch (_e) {
        len = 0;
      }
      if (!Number.isFinite(len) || len <= 0.5) return;

      const origFill = el.getAttribute('fill');
      const origFillOp = el.getAttribute('fill-opacity');
      const origStroke = el.getAttribute('stroke');
      const origStrokeOp = el.getAttribute('stroke-opacity');
      const origOpacity = el.getAttribute('opacity');
      const hadVisibleStroke = Boolean(origStroke && origStroke !== 'none');
      const targetFillOp = origFillOp !== null ? clamp(parseFloat(origFillOp), 0, 1) : (origFill === 'none' ? 0 : 1);
      const targetStrokeOp = origStrokeOp !== null ? clamp(parseFloat(origStrokeOp), 0, 1) : 1;

      if (!hadVisibleStroke) {
        el.style.stroke = drawPenColor;
        el.style.strokeWidth = String(clamp(state.params.strokeWidth * 0.65, 1.4, 2.8));
      }
      el.style.fillOpacity = '0';
      el.style.strokeOpacity = String(targetStrokeOp);
      el.style.strokeDasharray = `${len}`;
      el.style.strokeDashoffset = `${len}`;

      crestItems.push({
        el,
        len,
        hadVisibleStroke,
        targetFillOp,
        targetStrokeOp,
        origOpacity: origOpacity !== null ? clamp(parseFloat(origOpacity), 0, 1) : 1,
        prevPoint: null,
      });
    });

    if (crestItems.length === 0) {
      if (!state.params.showGuides) {
        dom.kamonSvg.innerHTML = result.innerMarkup || result.svgMarkup || '';
      }
      triggerKamonBurst();
      return;
    }

    if (dom.stageCrestCard) {
      dom.stageCrestCard.classList.remove('is-revealing');
      void dom.stageCrestCard.offsetWidth;
      dom.stageCrestCard.classList.add('is-revealing');
    }

    if (waAudio && typeof waAudio.playBrushSweep === 'function') {
      waAudio.playBrushSweep(0.45, state.stageMetrics.cxNorm);
    }

    const totalMs = 2050;
    const startMs = performance.now();
    let burstFired = false;
    let tipAcc = 0;

    function easeInOutCubic(t) {
      return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
    }

    function finalizeCleanSvg() {
      state.revealRaf = null;
      if (dom.kamonSvg && state.currentResult) {
        dom.kamonSvg.innerHTML = state.params.showGuides
          ? (state.currentResult.svgMarkup || state.currentResult.innerMarkup || '')
          : (state.currentResult.innerMarkup || state.currentResult.svgMarkup || '');
      }
      if (!burstFired) {
        burstFired = true;
        triggerKamonBurst();
      }
    }

    function stepRitual(nowMs) {
      const elapsed = nowMs - startMs;
      const p = clamp(elapsed / totalMs, 0, 1);

      // Phase 1 (0.00 -> 0.30): Draw compass construction guides
      const guideP = clamp(p / 0.30, 0, 1);
      const guideEase = easeInOutCubic(guideP);
      const guideFadeOut = p > 0.78 && !state.params.showGuides ? clamp(1 - (p - 0.78) / 0.22, 0, 1) : 1;
      for (let i = 0; i < guideItems.length; i++) {
        const g = guideItems[i];
        const baseOp = g.origOp !== null ? clamp(parseFloat(g.origOp), 0, 1) : 0.72;
        g.el.style.opacity = String((baseOp * Math.min(1, guideP * 2.2) * guideFadeOut).toFixed(3));
        g.el.style.strokeDashoffset = `${(g.len * (1 - guideEase)).toFixed(2)}`;
      }

      // Phase 2 (0.16 -> 0.78): Progressive stroke drawing with live fluid & particle pen tips
      const count = crestItems.length;
      const drawWindowStart = 0.16;
      const drawWindowEnd = 0.78;
      const span = drawWindowEnd - drawWindowStart;
      const staggerSpan = count > 1 ? span * 0.34 : 0;
      const itemDuration = span - staggerSpan;

      tipAcc += 1;
      const emitTips = tipAcc % 2 === 0;
      let tipsEmitted = 0;

      for (let i = 0; i < count; i++) {
        const item = crestItems[i];
        const itemStart = drawWindowStart + (count > 1 ? (i / (count - 1)) * staggerSpan : 0);
        const rawT = clamp((p - itemStart) / itemDuration, 0, 1);
        const easedT = easeInOutCubic(rawT);

        item.el.style.strokeDashoffset = `${(item.len * (1 - easedT)).toFixed(2)}`;

        if (emitTips && tipsEmitted < 3 && rawT > 0.03 && rawT < 0.97) {
          if (count <= 3 || i % Math.max(1, Math.floor(count / 3)) === 0) {
            try {
              const localPt = item.el.getPointAtLength(easedT * item.len);
              const screenPt = svgLocalPointToScreen(item.el, localPt);
              if (screenPt) {
                const vx = item.prevPoint ? clamp((screenPt.x - item.prevPoint.x) * 28, -420, 420) : rand(-60, 60);
                const vy = item.prevPoint ? clamp((screenPt.y - item.prevPoint.y) * 28, -420, 420) : -80;
                item.prevPoint = screenPt;

                const nx = screenPt.x / state.stageMetrics.viewW;
                const ny = screenPt.y / state.stageMetrics.viewH;
                const col = tipsEmitted % 2 === 0 ? theme.glowRgb01 : theme.plumeRgb01Alt;
                splatFluid(nx, ny, vx, vy, col, 0.015, 0.55);
                if (fxLayer && typeof fxLayer.addPointerSpark === 'function') {
                  fxLayer.addPointerSpark(screenPt.x, screenPt.y, vx * 0.5, vy * 0.5, theme);
                }
                tipsEmitted += 1;
              }
            } catch (_e) {}
          }
        }
      }

      // Phase 3 (0.74 -> 1.00): Fill swells smoothly & burst blooms on completion
      const fillP = clamp((p - 0.74) / 0.26, 0, 1);
      const fillEase = easeInOutCubic(fillP);
      for (let i = 0; i < count; i++) {
        const item = crestItems[i];
        item.el.style.fillOpacity = String((item.targetFillOp * fillEase * item.origOpacity).toFixed(3));
        if (!item.hadVisibleStroke) {
          item.el.style.strokeOpacity = String((item.targetStrokeOp * (1 - fillEase)).toFixed(3));
        }
      }

      if (!burstFired && p >= 0.78) {
        burstFired = true;
        triggerKamonBurst();
      }

      if (p < 1) {
        state.revealRaf = requestAnimationFrame(stepRitual);
      } else {
        finalizeCleanSvg();
      }
    }

    state.revealRaf = requestAnimationFrame(stepRitual);
  }

  function renderKamon(options) {
    const opts = options || {};
    const animate = Boolean(opts.animate);
    const theme = getCurrentTheme();
    let result = null;

    if (!animate) {
      cancelRevealRitual();
    }

    if (kamonEngine && typeof kamonEngine.generate === 'function') {
      result = kamonEngine.generate(state.params, theme);
    }

    const motifObj = MOTIFS.find(function (m) {
      return m.id === state.params.motif;
    });
    const crestName = (result && result.crestName) || (motifObj ? motifObj.nameJa : '紋綴');
    const readingNote = (result && result.readingNote) || '';
    const originStory = (result && result.originStory) || (motifObj ? motifObj.desc : '');

    const seedTxt = String(state.params.seedText || '').trim();
    let formattedSeed = seedTxt ? `銘：${seedTxt}` : '銘：—';
    if (state.isTodayKoyomiActive && state.todayKoyomi && !state.params.secretId) {
      formattedSeed = `暦：${state.todayKoyomi.kou.nameJa}・${state.todayKoyomi.moon.nameJa}`;
    } else if (state.params.secretId) {
      formattedSeed = `秘紋：${seedTxt || crestName}`;
    }
    document.body.classList.toggle('is-secret-crest', Boolean(state.params.secretId));
    if (dom.stageCrestName) dom.stageCrestName.textContent = crestName;
    if (dom.stageReading) dom.stageReading.textContent = readingNote;
    if (dom.stageSeedPill) dom.stageSeedPill.textContent = formattedSeed;
    if (dom.stageOriginStory) dom.stageOriginStory.textContent = originStory;
    if (dom.panelCrestName) dom.panelCrestName.textContent = crestName;
    if (dom.panelSeedPill) dom.panelSeedPill.textContent = formattedSeed;
    if (dom.panelOriginStory) dom.panelOriginStory.textContent = originStory;
    recordCodexDiscovery(state.params);

    state.currentResult = result || {
      crestName: crestName,
      readingNote: readingNote,
      originStory: originStory,
      pureSvgString: '',
      samplePoints: [],
    };
    state.contourCursor = 0;

    measureStageMetrics();

    if (animate && result) {
      runRevealRitual(result, theme);
    } else if (result && dom.kamonSvg) {
      dom.kamonSvg.innerHTML = result.svgMarkup || result.innerMarkup || '';
    }
  }

  function getPureSvgString() {
    if (state.currentResult && typeof state.currentResult.pureSvgString === 'string' && state.currentResult.pureSvgString.indexOf('<svg') !== -1) {
      return state.currentResult.pureSvgString;
    }
    if (!dom.kamonSvg) return '';
    const clone = dom.kamonSvg.cloneNode(true);
    clone.removeAttribute('id');
    clone.removeAttribute('class');
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    clone.setAttribute('viewBox', '-120 -120 240 240');
    clone.querySelectorAll('.kamon-guides, [data-guides]').forEach(function (el) {
      el.remove();
    });
    return new XMLSerializer().serializeToString(clone);
  }

  function triggerKamonBurst() {
    measureStageMetrics();
    state.resonance = 1.0;
    const m = state.stageMetrics;
    const theme = getCurrentTheme();
    const pts = state.currentResult && Array.isArray(state.currentResult.samplePoints)
      ? state.currentResult.samplePoints
      : null;

    if (pts && pts.length > 0) {
      const step = Math.max(1, Math.floor(pts.length / 16));
      for (let i = 0; i < pts.length; i += step) {
        const pt = pts[i];
        if (!pt || !Number.isFinite(pt.x) || !Number.isFinite(pt.y)) continue;
        const px = m.cx + pt.x * m.pxPerSvgUnit;
        const py = m.cy + pt.y * m.pxPerSvgUnit;
        const nx = clamp(px / m.viewW, 0.01, 0.99);
        const ny = clamp(py / m.viewH, 0.01, 0.99);
        const outX = Number.isFinite(pt.nx) ? pt.nx : Math.cos(Math.atan2(pt.y, pt.x));
        const outY = Number.isFinite(pt.ny) ? pt.ny : Math.sin(Math.atan2(pt.y, pt.x));
        const speed = rand(380, 760);
        const vx = outX * speed - outY * 160;
        const vy = outY * speed + outX * 160;
        const color = i % 3 === 0 ? theme.plumeRgb01Alt : theme.glowRgb01;
        splatFluid(nx, ny, vx, vy, color, 0.026, 1.05);
      }
    } else {
      const jetCount = 12;
      for (let i = 0; i < jetCount; i++) {
        const a = (i / jetCount) * Math.PI * 2 + rand(-0.12, 0.12);
        const speed = rand(460, 880);
        const rNorm = (m.radiusPx * 0.42) / Math.min(m.viewW, m.viewH);
        const nx = m.cxNorm + Math.cos(a) * rNorm * 0.65;
        const ny = m.cyNorm + Math.sin(a) * rNorm * 0.65;
        const vx = Math.cos(a) * speed - Math.sin(a) * 180;
        const vy = Math.sin(a) * speed + Math.cos(a) * 180;
        const color = i % 3 === 0 ? theme.plumeRgb01Alt : theme.glowRgb01;
        splatFluid(nx, ny, vx, vy, color, 0.030, 1.15);
      }
    }

    if (state.params.secretId) {
      const haloCount = 8;
      for (let i = 0; i < haloCount; i++) {
        const a = (i / haloCount) * Math.PI * 2;
        const rPx = m.radiusPx * 1.12;
        const nx = clamp((m.cx + Math.cos(a) * rPx) / m.viewW, 0.01, 0.99);
        const ny = clamp((m.cy + Math.sin(a) * rPx) / m.viewH, 0.01, 0.99);
        const vx = Math.cos(a) * 520 + Math.sin(a) * 260;
        const vy = Math.sin(a) * 520 - Math.cos(a) * 260;
        const col = i % 2 === 0 ? theme.glowRgb01 : theme.plumeRgb01Alt;
        splatFluid(nx, ny, vx, vy, col, 0.028, 1.12);
      }
      if (fxLayer && typeof fxLayer.triggerSecretBurst === 'function') {
        fxLayer.triggerSecretBurst(m.cx, m.cy, m.radiusPx, pts, theme);
      } else if (fxLayer && typeof fxLayer.triggerBurst === 'function') {
        fxLayer.triggerBurst(m.cx, m.cy, m.radiusPx, pts, theme);
      }
      if (waAudio && typeof waAudio.playRareFanfare === 'function') {
        waAudio.playRareFanfare(state.params.theme);
      } else {
        playCrestSound();
      }
      return;
    }

    if (fxLayer && typeof fxLayer.triggerBurst === 'function') {
      fxLayer.triggerBurst(m.cx, m.cy, m.radiusPx, pts, theme);
    }

    playCrestSound();
  }

  function applySeedGeneration(sourceInput) {
    const rawFromSource = sourceInput ? sourceInput.value.trim() : '';
    const rawHero = dom.heroSeedInput ? dom.heroSeedInput.value.trim() : '';
    const rawPanel = dom.inputSeed ? dom.inputSeed.value.trim() : '';
    const raw = rawFromSource || rawHero || rawPanel;
    const seed = raw || '紋綴';
    if (dom.inputSeed) dom.inputSeed.value = seed;
    if (dom.heroSeedInput) dom.heroSeedInput.value = seed;

    const prevTheme = state.params.theme;
    let isSecretMatch = false;
    if (kamonEngine && typeof kamonEngine.fromSeedText === 'function') {
      const derived = kamonEngine.fromSeedText(seed, state.params.theme);
      state.params = { ...state.params, ...derived, seedText: seed };
      isSecretMatch = Boolean(derived && derived.secretId);
      if (isSecretMatch) {
        const desiredPlume = derived.plumeMode;
        applyThemeVisuals(state.params.theme, state.params.theme !== prevTheme);
        if (desiredPlume) {
          state.params.plumeMode = desiredPlume;
          syncFluidControlsToUI();
          updateTechNote();
        }
      }
    } else {
      state.params.seedText = seed;
      state.params.secretId = null;
    }
    state.isTodayKoyomiActive = false;
    state.activePresetId = null;

    syncDesignControlsToUI();
    renderKamon({ animate: true });
    if (window.innerWidth <= 960 && sourceInput && typeof sourceInput.blur === 'function') {
      sourceInput.blur();
    }
    const crestTitle = (state.currentResult && state.currentResult.crestName) || seed;
    showToast(
      isSecretMatch
        ? `✦ 秘紋「${crestTitle}」を授かりました（紋図鑑に記録）`
        : `言霊「${seed}」より一紋を綴りました`
    );
  }

  function randomizeCrest() {
    const rolledSecret = KOYOMI && typeof KOYOMI.rollRandomSecret === 'function'
      ? KOYOMI.rollRandomSecret()
      : null;
    if (rolledSecret && KOYOMI && typeof KOYOMI.buildSecretParams === 'function') {
      const secretParams = KOYOMI.buildSecretParams(rolledSecret);
      const prevTheme = state.params.theme;
      state.params = { ...state.params, ...secretParams };
      applyThemeVisuals(state.params.theme, state.params.theme !== prevTheme);
      if (secretParams.plumeMode) {
        state.params.plumeMode = secretParams.plumeMode;
        syncFluidControlsToUI();
        updateTechNote();
      }
    } else if (kamonEngine && typeof kamonEngine.randomCrest === 'function') {
      const next = kamonEngine.randomCrest();
      const prevTheme = state.params.theme;
      state.params = { ...state.params, ...next, secretId: null };
      const themeChanged = state.params.theme !== prevTheme;
      const desiredPlume = next.plumeMode;
      applyThemeVisuals(state.params.theme, themeChanged);
      if (desiredPlume) {
        state.params.plumeMode = desiredPlume;
        syncFluidControlsToUI();
        updateTechNote();
      }
    }
    state.isTodayKoyomiActive = false;
    state.activePresetId = null;

    syncDesignControlsToUI();
    renderKamon({ animate: true });
    const label = dom.stageCrestName ? dom.stageCrestName.textContent : state.params.seedText;
    showToast(
      state.params.secretId
        ? `✦ 稀なる秘紋「${label}」が顕現しました（紋図鑑に記録）`
        : `「${label}」を授かりました`
    );
  }

  function syncDesignControlsToUI() {
    const p = state.params;
    if (dom.inputSeed) dom.inputSeed.value = p.seedText || '';
    if (dom.heroSeedInput) dom.heroSeedInput.value = p.seedText || '';
    if (dom.selectCore) dom.selectCore.value = p.core || 'none';
    if (dom.toggleOutline) dom.toggleOutline.checked = p.style === 'outline';
    if (dom.toggleSwords) dom.toggleSwords.checked = Boolean(p.addSwords);
    if (dom.toggleDouble) dom.toggleDouble.checked = Boolean(p.doubleLayer);
    if (dom.toggleGuides) dom.toggleGuides.checked = Boolean(p.showGuides);

    if (dom.rangeSymmetry) {
      const maxVal = p.symmetry > 16 ? Math.max(24, p.symmetry) : 16;
      dom.rangeSymmetry.max = String(maxVal);
      dom.rangeSymmetry.value = String(p.symmetry);
    }
    if (dom.valSymmetry) dom.valSymmetry.textContent = String(p.symmetry);
    if (dom.rangeRotation) dom.rangeRotation.value = String(p.rotation);
    if (dom.valRotation) dom.valRotation.textContent = `${p.rotation}°`;
    if (dom.rangeScale) dom.rangeScale.value = String(p.scale);
    if (dom.valScale) dom.valScale.textContent = Number(p.scale).toFixed(2);
    if (dom.rangeStroke) dom.rangeStroke.value = String(p.strokeWidth);
    if (dom.valStroke) dom.valStroke.textContent = Number(p.strokeWidth).toFixed(1);

    if (dom.btnGuides) {
      dom.btnGuides.setAttribute('aria-pressed', p.showGuides ? 'true' : 'false');
    }

    if (dom.presetGrid) {
      dom.presetGrid.querySelectorAll('.preset-btn').forEach(function (btn) {
        btn.classList.toggle('is-active', btn.dataset.presetId === state.activePresetId);
      });
    }
    if (dom.motifGrid) {
      dom.motifGrid.querySelectorAll('.motif-btn').forEach(function (btn) {
        btn.classList.toggle('is-active', btn.dataset.motifId === p.motif);
      });
    }
    if (dom.frameGrid) {
      dom.frameGrid.querySelectorAll('.frame-btn').forEach(function (btn) {
        btn.classList.toggle('is-active', btn.dataset.frameId === p.frame);
      });
    }
  }

  function syncFluidControlsToUI() {
    if (dom.selectPlume) dom.selectPlume.value = state.params.plumeMode || 'smolder';

    if (dom.rangeDissipation) dom.rangeDissipation.value = String(state.fluid.dyeDissipation);
    if (dom.valDissipation) dom.valDissipation.textContent = Number(state.fluid.dyeDissipation).toFixed(2);

    if (dom.rangeCurl) dom.rangeCurl.value = String(state.fluid.curl);
    if (dom.valCurl) dom.valCurl.textContent = String(Math.round(state.fluid.curl));

    if (dom.rangeBloom) dom.rangeBloom.value = String(state.fluid.bloomIntensity);
    if (dom.valBloom) dom.valBloom.textContent = Number(state.fluid.bloomIntensity).toFixed(2);

    if (dom.rangePlumePower) dom.rangePlumePower.value = String(state.fluid.plumePower);
    if (dom.valPlumePower) dom.valPlumePower.textContent = Number(state.fluid.plumePower).toFixed(2);
  }

  function renderThemeGridState() {
    if (!dom.themeGrid) return;
    dom.themeGrid.querySelectorAll('.theme-card').forEach(function (btn) {
      btn.classList.toggle('is-active', btn.dataset.themeId === state.params.theme);
    });
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function populateDynamicGrids() {
    if (dom.presetGrid) {
      dom.presetGrid.innerHTML = '';
      PRESETS.forEach(function (preset) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'preset-btn';
        btn.dataset.presetId = preset.id;
        btn.innerHTML =
          `<span class="preset-title">${escapeHtml(preset.title)}</span>` +
          `<span class="preset-desc">${escapeHtml(preset.desc)}</span>`;
        btn.addEventListener('click', function () {
          playUiTick();
          state.params = { ...preset.params, secretId: null };
          state.isTodayKoyomiActive = false;
          state.activePresetId = preset.id;
          applyThemeVisuals(preset.params.theme, true);
          state.params.plumeMode = preset.params.plumeMode;
          syncFluidControlsToUI();
          updateTechNote('plume');
          syncDesignControlsToUI();
          renderKamon({ animate: true });
          showToast(`名紋「${preset.title}」を読み込みました`);
        });
        dom.presetGrid.appendChild(btn);
      });
    }

    if (dom.motifGrid) {
      dom.motifGrid.innerHTML = '';
      MOTIFS.forEach(function (motif) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'motif-btn';
        btn.dataset.motifId = motif.id;
        btn.title = motif.desc;
        btn.innerHTML =
          `<span class="motif-kanji">${escapeHtml(motif.kanji)}</span>` +
          `<span class="motif-name">${escapeHtml(motif.nameJa)}</span>`;
        btn.addEventListener('click', function () {
          playUiTick();
          state.params.motif = motif.id;
          if (Number.isFinite(motif.defaultSymmetry)) {
            state.params.symmetry = motif.defaultSymmetry;
          }
          state.params.secretId = null;
          state.isTodayKoyomiActive = false;
          state.activePresetId = null;
          syncDesignControlsToUI();
          renderKamon();
        });
        dom.motifGrid.appendChild(btn);
      });
    }

    if (dom.frameGrid) {
      dom.frameGrid.innerHTML = '';
      FRAMES.forEach(function (frame) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'frame-btn';
        btn.dataset.frameId = frame.id;
        btn.textContent = frame.nameJa;
        btn.addEventListener('click', function () {
          playUiTick();
          state.params.frame = frame.id;
          state.params.secretId = null;
          state.isTodayKoyomiActive = false;
          state.activePresetId = null;
          syncDesignControlsToUI();
          renderKamon();
        });
        dom.frameGrid.appendChild(btn);
      });
    }

    if (dom.selectCore) {
      dom.selectCore.innerHTML = '';
      CORES.forEach(function (core) {
        const opt = document.createElement('option');
        opt.value = core.id;
        opt.textContent = core.nameJa;
        dom.selectCore.appendChild(opt);
      });
    }

    if (dom.themeGrid) {
      dom.themeGrid.innerHTML = '';
      Object.keys(THEMES).forEach(function (key) {
        const theme = THEMES[key];
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'theme-card';
        btn.dataset.themeId = theme.id;
        btn.innerHTML =
          `<span class="theme-swatch" style="background:${theme.bgCss}"></span>` +
          `<span class="theme-card-name">${escapeHtml(theme.nameJa)}</span>` +
          `<span class="theme-card-sub">${escapeHtml(theme.subtitle)}</span>`;
        btn.addEventListener('click', function () {
          playUiTick();
          state.activePresetId = null;
          applyThemeVisuals(theme.id, true);
          renderKamon();
          triggerKamonBurst();
          showToast(`テーマ「${theme.nameJa}」に切り替えました`);
        });
        dom.themeGrid.appendChild(btn);
      });
    }

    if (dom.selectPlume) {
      dom.selectPlume.innerHTML = '';
      PLUME_MODES.forEach(function (mode) {
        const opt = document.createElement('option');
        opt.value = mode.id;
        opt.textContent = mode.nameJa;
        dom.selectPlume.appendChild(opt);
      });
    }
  }

  function switchTab(tabId) {
    if (!dom.tabPanes[tabId]) return;
    state.activeTab = tabId;

    dom.tabButtons.forEach(function (btn) {
      const active = btn.dataset.tab === tabId;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    });

    Object.keys(dom.tabPanes).forEach(function (key) {
      const pane = dom.tabPanes[key];
      if (pane) {
        pane.classList.toggle('is-active', key === tabId);
      }
    });
  }

  function toggleZenMode(forceVal) {
    state.metricsDirty = true;
    state.isZen = typeof forceVal === 'boolean' ? forceVal : !state.isZen;
    document.body.classList.toggle('is-zen', state.isZen);
    if (dom.btnZen) {
      dom.btnZen.setAttribute('aria-pressed', state.isZen ? 'true' : 'false');
      const span = dom.btnZen.querySelector('span');
      if (span) {
        span.textContent = state.isZen ? '👁 編集に戻る' : '👁 鑑賞モード';
      }
    }
    if (state.isZen) {
      showToast('鑑賞モード（Esc またはボタンで編集へ戻ります）');
    }
    setTimeout(measureStageMetrics, 480);
  }

  function togglePanelCollapsed(forceVal) {
    state.metricsDirty = true;
    state.isPanelCollapsed = typeof forceVal === 'boolean' ? forceVal : !state.isPanelCollapsed;
    document.body.classList.toggle('is-panel-collapsed', state.isPanelCollapsed);
    if (dom.btnPanelToggle) {
      dom.btnPanelToggle.setAttribute('aria-expanded', state.isPanelCollapsed ? 'false' : 'true');
    }
    setTimeout(measureStageMetrics, 480);
  }

  async function toggleAudio() {
    if (!waAudio || typeof waAudio.toggle !== 'function') {
      showToast('和音エンジンが利用できません');
      return;
    }
    const isNowOn = await waAudio.toggle();
    if (dom.btnAudio) {
      dom.btnAudio.setAttribute('aria-pressed', isNowOn ? 'true' : 'false');
      const span = dom.btnAudio.querySelector('span');
      if (span) {
        span.textContent = isNowOn ? '🔊 和音' : '🔇 和音';
      }
    }
    if (dom.btnPanelAudio) {
      dom.btnPanelAudio.setAttribute('aria-pressed', isNowOn ? 'true' : 'false');
      dom.btnPanelAudio.classList.toggle('is-active', isNowOn);
      dom.btnPanelAudio.textContent = isNowOn ? '🔊 和音・筆音：オン' : '🔇 和音・筆音：オフ';
    }
    if (isNowOn) {
      playCrestSound();
      showToast('和音・筆音を有効にしました');
    } else {
      showToast('和音を消音にしました');
    }
  }

  function getExportBasename() {
    const raw = (dom.stageCrestName ? dom.stageCrestName.textContent : '') || state.params.seedText || 'montsuzuri';
    return raw.replace(/[\\/:*?"<>|\s]+/g, '_') || 'montsuzuri';
  }

  function triggerDownloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () {
      URL.revokeObjectURL(url);
    }, 1500);
  }

  function exportPureSvg() {
    try {
      const svgStr = getPureSvgString();
      if (!svgStr) throw new Error('SVGの取得に失敗しました');
      const blob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' });
      triggerDownloadBlob(blob, `${getExportBasename()}.svg`);
      showToast('純粋SVGを保存しました');
    } catch (err) {
      showToast('SVG書き出しに失敗しました');
      console.error(err);
    }
  }

  async function exportTransparentPng() {
    try {
      const svgStr = getPureSvgString();
      if (!svgStr) throw new Error('SVGの取得に失敗しました');
      if (!fxLayer || typeof fxLayer.exportPurePNG !== 'function') {
        throw new Error('PNG書出モジュールが見つかりません');
      }
      const blob = await fxLayer.exportPurePNG(svgStr, 1024);
      triggerDownloadBlob(blob, `${getExportBasename()}_1024px.png`);
      showToast('透過PNG (1024px) を保存しました');
    } catch (err) {
      showToast('透過PNGの書き出しに失敗しました');
      console.error(err);
    }
  }

  async function exportArtPosterPng() {
    try {
      const svgStr = getPureSvgString();
      const theme = getCurrentTheme();
      measureStageMetrics();
      if (fluidInk && typeof fluidInk.render === 'function') {
        fluidInk.render(performance.now() / 1000, buildFluidRenderOptions());
      }

      if (!fxLayer || typeof fxLayer.exportPosterPNG !== 'function') {
        throw new Error('アートPNG書出モジュールが見つかりません');
      }
      const blob = await fxLayer.exportPosterPNG({
        width: 1600,
        height: 1000,
        theme: theme,
        stageCenterNorm: [state.stageMetrics.cxNorm, state.stageMetrics.cyNorm],
        fluidCanvas: dom.fluidCanvas,
        pureSvgString: svgStr,
        crestName: dom.stageCrestName ? dom.stageCrestName.textContent : '紋綴',
        seedText: state.params.seedText,
      });
      triggerDownloadBlob(blob, `${getExportBasename()}_poster.png`);
      showToast('演出込みアートPNGを保存しました');
    } catch (err) {
      showToast('アートPNGの書き出しに失敗しました');
      console.error(err);
    }
  }

  async function copyParamsJson() {
    const payload = JSON.stringify(
      {
        title: dom.stageCrestName ? dom.stageCrestName.textContent : '',
        params: state.params,
        fluid: state.fluid,
      },
      null,
      2
    );

    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(payload);
      } else {
        const ta = document.createElement('textarea');
        ta.value = payload;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
      }
      showToast('パラメータJSONをコピーしました');
    } catch (_err) {
      showToast('クリップボードへのコピーに失敗しました');
    }
  }

  function loadCodex() {
    try {
      const raw = localStorage.getItem(CODEX_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        state.codex.motifs = Array.isArray(parsed.motifs) ? parsed.motifs : [];
        state.codex.secrets = Array.isArray(parsed.secrets) ? parsed.secrets : [];
        state.codex.koyomiDays = Array.isArray(parsed.koyomiDays) ? parsed.koyomiDays : [];
      }
    } catch (_err) {
      // Ignore storage restrictions
    }
  }

  function persistCodex() {
    try {
      localStorage.setItem(CODEX_STORAGE_KEY, JSON.stringify(state.codex));
    } catch (_err) {
      // Ignore storage quota or private-mode restrictions
    }
  }

  function recordCodexDiscovery(params, koyomiDateKey) {
    if (!params || typeof params !== 'object') return false;
    let changed = false;
    if (params.motif && state.codex.motifs.indexOf(params.motif) === -1) {
      state.codex.motifs.push(params.motif);
      changed = true;
    }
    if (params.secretId && state.codex.secrets.indexOf(params.secretId) === -1) {
      state.codex.secrets.push(params.secretId);
      changed = true;
    }
    if (koyomiDateKey && state.codex.koyomiDays.indexOf(koyomiDateKey) === -1) {
      state.codex.koyomiDays.push(koyomiDateKey);
      changed = true;
    }
    if (changed) {
      persistCodex();
      renderCodex();
    }
    return changed;
  }

  function renderCodex() {
    if (dom.codexSummary) {
      dom.codexSummary.textContent = `主紋 ${state.codex.motifs.length}/${MOTIFS.length} ・ 秘紋 ${state.codex.secrets.length}/${SECRET_CRESTS.length}`;
    }
    if (dom.codexProgressMeta) {
      const days = Math.max(1, state.codex.koyomiDays.length);
      dom.codexProgressMeta.textContent = `暦の足跡：${days}日（言霊や無作為から稀少な秘紋が出現します）`;
    }
    if (!dom.secretCodexGrid) return;
    dom.secretCodexGrid.innerHTML = '';

    SECRET_CRESTS.forEach(function (secret) {
      const unlocked = state.codex.secrets.indexOf(secret.id) !== -1;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'secret-slot' + (unlocked ? ' is-discovered' : '');
      btn.dataset.secretId = secret.id;
      btn.title = unlocked ? secret.nameJa : `未発見の秘紋（ヒント: ${secret.hint}）`;
      btn.innerHTML =
        `<span class="secret-slot-icon" aria-hidden="true">${unlocked ? '✦' : '？'}</span>` +
        `<span class="secret-slot-label">${unlocked ? escapeHtml(secret.shortTitle || secret.nameJa) : '未発見'}</span>`;

      btn.addEventListener('click', function () {
        playUiTick();
        if (!unlocked) {
          showToast(`秘紋の気配：${secret.hint}`);
          return;
        }
        if (KOYOMI && typeof KOYOMI.buildSecretParams === 'function') {
          const prevTheme = state.params.theme;
          const secretParams = KOYOMI.buildSecretParams(secret);
          state.params = { ...state.params, ...secretParams };
          state.isTodayKoyomiActive = false;
          state.activePresetId = null;
          applyThemeVisuals(state.params.theme, state.params.theme !== prevTheme);
          if (secretParams.plumeMode) {
            state.params.plumeMode = secretParams.plumeMode;
            syncFluidControlsToUI();
            updateTechNote();
          }
          syncDesignControlsToUI();
          renderKamon({ animate: true });
          showToast(`✦ 秘紋「${secret.nameJa}」を呼び出しました`);
        }
      });

      dom.secretCodexGrid.appendChild(btn);
    });
  }

  function initTodayKoyomiUI() {
    const info = state.todayKoyomi;
    if (!info) return;
    if (dom.panelKoyomiMoon) dom.panelKoyomiMoon.textContent = info.moonLabel;
    if (dom.panelKoyomiTitle) dom.panelKoyomiTitle.textContent = info.shortLabel;
    if (dom.panelKoyomiDesc) dom.panelKoyomiDesc.textContent = info.kou.desc;
  }

  function applyTodayKoyomi(options) {
    const opts = options || {};
    const info = state.todayKoyomi;
    if (!info) {
      applyThemeVisuals(state.params.theme, true);
      syncDesignControlsToUI();
      renderKamon({ animate: Boolean(opts.animate) });
      return;
    }

    const todayParams = info.buildTodayParams();
    state.params = { ...state.params, ...todayParams, secretId: null };
    state.isTodayKoyomiActive = true;
    state.activePresetId = null;

    applyThemeVisuals(state.params.theme, true);
    state.params.plumeMode = todayParams.plumeMode;
    syncFluidControlsToUI();
    updateTechNote();
    syncDesignControlsToUI();
    recordCodexDiscovery(state.params, info.dateKey);
    renderKamon({ animate: opts.animate !== false });

    if (opts.showToastMsg) {
      showToast(`${info.toastMessage} — 本日の暦紋`);
    }
  }

  function loadGallery() {
    try {
      const raw = localStorage.getItem(GALLERY_STORAGE_KEY);
      if (!raw) {
        state.gallery = [];
        return;
      }
      const parsed = JSON.parse(raw);
      state.gallery = Array.isArray(parsed) ? parsed : [];
    } catch (_err) {
      state.gallery = [];
    }
  }

  function persistGallery() {
    try {
      localStorage.setItem(GALLERY_STORAGE_KEY, JSON.stringify(state.gallery));
    } catch (_err) {
      // Ignore storage quota or private-mode restrictions
    }
  }

  function saveCurrentToGallery() {
    const theme = getCurrentTheme();
    const entry = {
      id: 'crest_' + Date.now() + '_' + Math.floor(Math.random() * 1000),
      title: dom.stageCrestName ? dom.stageCrestName.textContent : '紋綴',
      reading: dom.stageReading ? dom.stageReading.textContent : '',
      themeName: theme.nameJa,
      bgCss: theme.bgCss,
      savedAt: new Date().toLocaleDateString('ja-JP'),
      params: { ...state.params },
      fluid: { ...state.fluid },
      pureSvg: getPureSvgString(),
    };

    state.gallery.unshift(entry);
    if (state.gallery.length > MAX_GALLERY_ITEMS) {
      state.gallery.length = MAX_GALLERY_ITEMS;
    }

    persistGallery();
    renderGalleryList();
    playCrestSound();
    showToast(`「${entry.title}」を紋帳に収めました`);
  }

  function renderGalleryList() {
    if (!dom.galleryList) return;
    dom.galleryList.innerHTML = '';

    if (!state.gallery.length) {
      const empty = document.createElement('div');
      empty.className = 'gallery-empty';
      empty.textContent = 'まだ紋帳に収められた家紋はありません。「紋帳に収める」ボタンから記録できます。';
      dom.galleryList.appendChild(empty);
      return;
    }

    state.gallery.forEach(function (item) {
      const row = document.createElement('div');
      row.className = 'gallery-item';

      const thumb = document.createElement('div');
      thumb.className = 'gallery-thumb';
      thumb.style.background = item.bgCss || '#0a090e';
      if (item.pureSvg && item.pureSvg.indexOf('<svg') !== -1) {
        thumb.innerHTML = item.pureSvg;
      }

      const info = document.createElement('div');
      info.className = 'gallery-info';
      const seedLabel = item.params && item.params.seedText ? ` / 「${item.params.seedText}」` : '';
      info.innerHTML =
        `<div class="gallery-title">${escapeHtml(item.title)}</div>` +
        `<div class="gallery-meta">${escapeHtml(item.themeName || '')}${escapeHtml(seedLabel)}</div>`;

      const btns = document.createElement('div');
      btns.className = 'gallery-btns';

      const restoreBtn = document.createElement('button');
      restoreBtn.type = 'button';
      restoreBtn.className = 'gallery-mini-btn';
      restoreBtn.textContent = '呼出';
      restoreBtn.addEventListener('click', function () {
        playUiTick();
        state.params = { ...state.params, secretId: null, ...item.params };
        if (item.fluid) {
          state.fluid = { ...state.fluid, ...item.fluid };
        }
        state.isTodayKoyomiActive = false;
        state.activePresetId = null;
        applyThemeVisuals(state.params.theme, false);
        syncDesignControlsToUI();
        renderKamon({ animate: true });
        showToast(`「${item.title}」を呼び出しました`);
      });

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'gallery-mini-btn is-danger';
      delBtn.textContent = '削除';
      delBtn.addEventListener('click', function () {
        playUiTick();
        state.gallery = state.gallery.filter(function (g) {
          return g.id !== item.id;
        });
        persistGallery();
        renderGalleryList();
        showToast('紋帳から削除しました');
      });

      btns.appendChild(restoreBtn);
      btns.appendChild(delBtn);

      row.appendChild(thumb);
      row.appendChild(info);
      row.appendChild(btns);
      dom.galleryList.appendChild(row);
    });
  }

  function bindEvents() {
    dom.tabButtons.forEach(function (btn) {
      btn.addEventListener('click', function () {
        playUiTick();
        switchTab(btn.dataset.tab);
      });
    });

    if (dom.btnPanelToggle) {
      dom.btnPanelToggle.addEventListener('click', function () {
        playUiTick();
        togglePanelCollapsed();
      });
    }
    if (dom.panelBackdrop) {
      dom.panelBackdrop.addEventListener('click', function () {
        playUiTick();
        togglePanelCollapsed(true);
      });
    }
    if (dom.btnPanelClose) {
      dom.btnPanelClose.addEventListener('click', function () {
        playUiTick();
        togglePanelCollapsed(true);
      });
    }
    if (dom.btnZen) {
      dom.btnZen.addEventListener('click', function () {
        playUiTick();
        toggleZenMode();
      });
    }

    if (dom.btnRandom) {
      dom.btnRandom.addEventListener('click', randomizeCrest);
    }
    if (dom.btnBurst) {
      dom.btnBurst.addEventListener('click', triggerKamonBurst);
    }
    if (dom.btnGuides) {
      dom.btnGuides.addEventListener('click', function () {
        playUiTick();
        state.params.showGuides = !state.params.showGuides;
        syncDesignControlsToUI();
        renderKamon();
      });
    }
    if (dom.btnAudio) {
      dom.btnAudio.addEventListener('click', toggleAudio);
    }
    if (dom.btnSaveGallery) {
      dom.btnSaveGallery.addEventListener('click', saveCurrentToGallery);
    }

    if (dom.btnSeedGen) {
      dom.btnSeedGen.addEventListener('click', function () {
        applySeedGeneration(dom.inputSeed);
      });
    }
    if (dom.btnTodayKoyomi) {
      dom.btnTodayKoyomi.addEventListener('click', function () {
        playUiTick();
        state.todayKoyomi = KOYOMI && typeof KOYOMI.getTodayKoyomi === 'function'
          ? KOYOMI.getTodayKoyomi(new Date())
          : state.todayKoyomi;
        initTodayKoyomiUI();
        applyTodayKoyomi({ animate: true, showToastMsg: true });
      });
    }
    if (dom.inputSeed) {
      dom.inputSeed.addEventListener('input', function () {
        if (dom.heroSeedInput) dom.heroSeedInput.value = dom.inputSeed.value;
      });
      dom.inputSeed.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') {
          e.preventDefault();
          applySeedGeneration(dom.inputSeed);
        }
      });
    }
    if (dom.heroSeedBar) {
      dom.heroSeedBar.addEventListener('submit', function (e) {
        e.preventDefault();
        applySeedGeneration(dom.heroSeedInput);
      });
    }
    if (dom.heroSeedInput) {
      dom.heroSeedInput.addEventListener('input', function () {
        if (dom.inputSeed) dom.inputSeed.value = dom.heroSeedInput.value;
      });
    }

    if (dom.selectCore) {
      dom.selectCore.addEventListener('change', function () {
        playUiTick();
        state.params.core = dom.selectCore.value;
        state.params.secretId = null;
        state.isTodayKoyomiActive = false;
        state.activePresetId = null;
        syncDesignControlsToUI();
        renderKamon();
      });
    }
    if (dom.toggleOutline) {
      dom.toggleOutline.addEventListener('change', function () {
        playUiTick();
        state.params.style = dom.toggleOutline.checked ? 'outline' : 'solid';
        state.params.secretId = null;
        state.isTodayKoyomiActive = false;
        state.activePresetId = null;
        renderKamon();
      });
    }
    if (dom.toggleSwords) {
      dom.toggleSwords.addEventListener('change', function () {
        playUiTick();
        state.params.addSwords = dom.toggleSwords.checked;
        state.params.secretId = null;
        state.isTodayKoyomiActive = false;
        state.activePresetId = null;
        renderKamon();
      });
    }
    if (dom.toggleDouble) {
      dom.toggleDouble.addEventListener('change', function () {
        playUiTick();
        state.params.doubleLayer = dom.toggleDouble.checked;
        state.params.secretId = null;
        state.isTodayKoyomiActive = false;
        state.activePresetId = null;
        renderKamon();
      });
    }
    if (dom.toggleGuides) {
      dom.toggleGuides.addEventListener('change', function () {
        playUiTick();
        state.params.showGuides = dom.toggleGuides.checked;
        syncDesignControlsToUI();
        renderKamon();
      });
    }

    if (dom.rangeSymmetry) {
      dom.rangeSymmetry.addEventListener('input', function () {
        state.params.symmetry = clamp(parseInt(dom.rangeSymmetry.value, 10), 2, 24);
        if (dom.valSymmetry) dom.valSymmetry.textContent = String(state.params.symmetry);
        state.params.secretId = null;
        state.isTodayKoyomiActive = false;
        state.activePresetId = null;
        renderKamon();
      });
    }
    if (dom.rangeRotation) {
      dom.rangeRotation.addEventListener('input', function () {
        state.params.rotation = clamp(parseInt(dom.rangeRotation.value, 10), -180, 180);
        if (dom.valRotation) dom.valRotation.textContent = `${state.params.rotation}°`;
        state.params.secretId = null;
        state.isTodayKoyomiActive = false;
        state.activePresetId = null;
        renderKamon();
      });
    }
    if (dom.rangeScale) {
      dom.rangeScale.addEventListener('input', function () {
        state.params.scale = clamp(parseFloat(dom.rangeScale.value), 0.65, 1.15);
        if (dom.valScale) dom.valScale.textContent = state.params.scale.toFixed(2);
        state.params.secretId = null;
        state.isTodayKoyomiActive = false;
        state.activePresetId = null;
        renderKamon();
      });
    }
    if (dom.rangeStroke) {
      dom.rangeStroke.addEventListener('input', function () {
        state.params.strokeWidth = clamp(parseFloat(dom.rangeStroke.value), 1.2, 5.5);
        if (dom.valStroke) dom.valStroke.textContent = state.params.strokeWidth.toFixed(1);
        state.params.secretId = null;
        state.isTodayKoyomiActive = false;
        state.activePresetId = null;
        renderKamon();
      });
    }

    if (dom.selectPlume) {
      dom.selectPlume.addEventListener('change', function () {
        playUiTick();
        state.params.plumeMode = dom.selectPlume.value;
        state.activePresetId = null;
        updateTechNote('plume');
      });
    }
    if (dom.rangeDissipation) {
      dom.rangeDissipation.addEventListener('input', function () {
        state.fluid.dyeDissipation = clamp(parseFloat(dom.rangeDissipation.value), 0.2, 2.6);
        if (dom.valDissipation) dom.valDissipation.textContent = state.fluid.dyeDissipation.toFixed(2);
        syncFluidConfig();
        updateTechNote('dissipation');
      });
    }
    if (dom.rangeCurl) {
      dom.rangeCurl.addEventListener('input', function () {
        state.fluid.curl = clamp(parseFloat(dom.rangeCurl.value), 0, 60);
        if (dom.valCurl) dom.valCurl.textContent = String(Math.round(state.fluid.curl));
        syncFluidConfig();
        updateTechNote('curl');
      });
    }
    if (dom.rangeBloom) {
      dom.rangeBloom.addEventListener('input', function () {
        state.fluid.bloomIntensity = clamp(parseFloat(dom.rangeBloom.value), 0, 1.5);
        if (dom.valBloom) dom.valBloom.textContent = state.fluid.bloomIntensity.toFixed(2);
        syncFluidConfig();
        updateTechNote('bloom');
      });
    }
    if (dom.rangePlumePower) {
      dom.rangePlumePower.addEventListener('input', function () {
        state.fluid.plumePower = clamp(parseFloat(dom.rangePlumePower.value), 0.2, 2.0);
        if (dom.valPlumePower) dom.valPlumePower.textContent = state.fluid.plumePower.toFixed(2);
        updateTechNote('power');
      });
    }
    if (dom.btnPanelAudio) {
      dom.btnPanelAudio.addEventListener('click', toggleAudio);
    }
    if (dom.btnClearFluid) {
      dom.btnClearFluid.addEventListener('click', function () {
        playUiTick();
        if (fluidInk && typeof fluidInk.clear === 'function') {
          fluidInk.clear();
        }
        showToast('流体場を清めました');
      });
    }

    if (dom.btnExportSvg) dom.btnExportSvg.addEventListener('click', exportPureSvg);
    if (dom.btnExportPng) dom.btnExportPng.addEventListener('click', exportTransparentPng);
    if (dom.btnExportPoster) dom.btnExportPoster.addEventListener('click', exportArtPosterPng);
    if (dom.btnCopyJson) dom.btnCopyJson.addEventListener('click', copyParamsJson);
    if (dom.btnPanelSaveGallery) dom.btnPanelSaveGallery.addEventListener('click', saveCurrentToGallery);

    if (dom.stageViewport) {
      dom.stageViewport.addEventListener('pointerdown', function (e) {
        if (e.button !== 0 && e.pointerType === 'mouse') return;
        if (
          e.target &&
          typeof e.target.closest === 'function' &&
          e.target.closest('button, input, select, label, .hero-seed-bar, .brand-lockup, .floating-dock, .stage-crest-card, .atelier-panel')
        ) {
          return;
        }
        state.pointer.down = true;
        state.pointer.pointerId = e.pointerId;
        state.pointer.lastX = e.clientX;
        state.pointer.lastY = e.clientY;
        state.pointer.lastTime = performance.now();

        if (dom.stageHint) {
          dom.stageHint.classList.add('is-faded');
        }
        if (dom.stageViewport.setPointerCapture) {
          try {
            dom.stageViewport.setPointerCapture(e.pointerId);
          } catch (_err) {}
        }

        const theme = getCurrentTheme();
        const nx = e.clientX / state.stageMetrics.viewW;
        const ny = e.clientY / state.stageMetrics.viewH;
        splatFluid(nx, ny, rand(-160, 160), rand(-220, -60), theme.glowRgb01, 0.025, 0.9);
        if (fxLayer && typeof fxLayer.addPointerSpark === 'function') {
          fxLayer.addPointerSpark(e.clientX, e.clientY, 0, -90, theme);
        }
      });

      dom.stageViewport.addEventListener('pointermove', function (e) {
        if (!state.pointer.down) return;
        const now = performance.now();
        const dt = Math.max(0.004, (now - state.pointer.lastTime) / 1000);
        const dx = e.clientX - state.pointer.lastX;
        const dy = e.clientY - state.pointer.lastY;

        state.pointer.lastX = e.clientX;
        state.pointer.lastY = e.clientY;
        state.pointer.lastTime = now;

        const vx = clamp(dx / dt, -2800, 2800);
        const vy = clamp(dy / dt, -2800, 2800);
        const nx = clamp(e.clientX / state.stageMetrics.viewW, 0.001, 0.999);
        const ny = clamp(e.clientY / state.stageMetrics.viewH, 0.001, 0.999);
        const theme = getCurrentTheme();
        const color = Math.random() < 0.35 ? theme.plumeRgb01Alt : theme.glowRgb01;

        splatFluid(nx, ny, vx, vy, color, 0.024, 0.95);
        if (fxLayer && typeof fxLayer.addPointerSpark === 'function') {
          fxLayer.addPointerSpark(e.clientX, e.clientY, vx, vy, theme);
        }

        const speed = Math.hypot(vx, vy);
        const distToCenter = Math.hypot(e.clientX - state.stageMetrics.cx, e.clientY - state.stageMetrics.cy);
        const nearCrest = distToCenter <= state.stageMetrics.radiusPx * 1.48;
        const speedNorm = clamp(speed / 1400, 0, 1);
        state.resonance = clamp(state.resonance + (nearCrest ? 0.14 + speedNorm * 0.22 : 0.05 * speedNorm), 0, 1);

        if (nearCrest && speed > 320) {
          if (now - state.lastResonanceRippleMs >= 420 && fxLayer && typeof fxLayer.triggerResonanceRipple === 'function') {
            state.lastResonanceRippleMs = now;
            fxLayer.triggerResonanceRipple(state.stageMetrics.cx, state.stageMetrics.cy, state.stageMetrics.radiusPx, theme);
          }
          if (waAudio && typeof waAudio.playResonanceNote === 'function') {
            waAudio.playResonanceNote(nx, ny, theme.id);
          }
        }

        if (waAudio && typeof waAudio.playBrushSweep === 'function') {
          waAudio.playBrushSweep(speedNorm, nx);
        }
      });

      const releasePointer = function () {
        state.pointer.down = false;
        state.pointer.pointerId = null;
      };
      dom.stageViewport.addEventListener('pointerup', releasePointer);
      dom.stageViewport.addEventListener('pointercancel', releasePointer);
    }

    window.addEventListener('keydown', function (e) {
      const tag = document.activeElement ? document.activeElement.tagName : '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (e.key === 'Escape' && state.isZen) {
        e.preventDefault();
        toggleZenMode(false);
      } else if (e.key === 'z' || e.key === 'Z') {
        e.preventDefault();
        toggleZenMode();
      } else if (e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        randomizeCrest();
      } else if (e.code === 'Space') {
        e.preventDefault();
        triggerKamonBurst();
      } else if (e.key === 'g' || e.key === 'G') {
        e.preventDefault();
        state.params.showGuides = !state.params.showGuides;
        syncDesignControlsToUI();
        renderKamon();
      } else if (e.key === 'm' || e.key === 'M') {
        e.preventDefault();
        toggleAudio();
      } else if (e.key === 's' || e.key === 'S') {
        e.preventDefault();
        saveCurrentToGallery();
      }
    });

    window.addEventListener('resize', handleResize);
    document.addEventListener('visibilitychange', function () {
      state.isHidden = document.hidden;
      if (document.hidden) {
        if (state.rafId !== null) {
          cancelAnimationFrame(state.rafId);
          state.rafId = null;
        }
      } else {
        lastFrameMs = performance.now();
        if (state.rafId === null) {
          state.rafId = requestAnimationFrame(frameLoop);
        }
      }
    });
  }

  function emitPlumeFrame(dt, timeSec) {
    const mode = state.params.plumeMode;
    if (!mode || mode === 'none') return;

    const theme = getCurrentTheme();
    const power = clamp(Number(state.fluid.plumePower), 0.2, 2.0);
    const m = state.stageMetrics;

    if (mode === 'eruption') {
      state.plumeAcc = Math.min(state.plumeAcc + dt * 38 * power, 4);
      while (state.plumeAcc >= 1) {
        state.plumeAcc -= 1;
        const osc = Math.sin(timeSec * 2.6) * 0.032 + Math.sin(timeSec * 6.4) * 0.015;
        const nx = clamp(m.cxNorm + osc + rand(-0.025, 0.025), 0.05, 0.95);
        const ny = 0.96;
        const vx = (Math.cos(timeSec * 3.1) * 95 + rand(-130, 130)) * power;
        const vy = -rand(520, 940) * power;
        const color = Math.random() < 0.36 ? theme.plumeRgb01Alt : theme.plumeRgb01;
        splatFluid(nx, ny, vx, vy, color, 0.036, clamp(0.75 * power, 0.25, 1.8));
      }
      if (fxLayer && typeof fxLayer.emitPlumeSparks === 'function') {
        fxLayer.emitPlumeSparks(m.cx, m.viewH * 0.96, theme, 'eruption', dt, power);
      }
      return;
    }

    if (mode === 'smolder') {
      state.plumeAcc = Math.min(state.plumeAcc + dt * 18 * power, 3);
      while (state.plumeAcc >= 1) {
        state.plumeAcc -= 1;
        const sway = Math.sin(timeSec * 1.4) * 0.036;
        const nx = clamp(m.cxNorm + sway + rand(-0.02, 0.02), 0.05, 0.95);
        const ny = 0.90;
        const vx = (Math.cos(timeSec * 1.8) * 36 + rand(-42, 42)) * power;
        const vy = -rand(165, 340) * power;
        const color = Math.random() < 0.25 ? theme.plumeRgb01Alt : theme.plumeRgb01;
        splatFluid(nx, ny, vx, vy, color, 0.030, clamp(0.45 * power, 0.2, 1.2));
      }
      if (fxLayer && typeof fxLayer.emitPlumeSparks === 'function') {
        fxLayer.emitPlumeSparks(m.cx, m.viewH * 0.90, theme, 'smolder', dt, power);
      }
      return;
    }

    if (mode === 'contour') {
      const pts = state.currentResult && Array.isArray(state.currentResult.samplePoints)
        ? state.currentResult.samplePoints
        : null;

      if (pts && pts.length > 0) {
        state.contourAcc = Math.min(state.contourAcc + dt * 20 * power, 5);
        while (state.contourAcc >= 1) {
          state.contourAcc -= 1;
          const pt = pts[state.contourCursor % pts.length];
          state.contourCursor = (state.contourCursor + 7) % pts.length;
          if (!pt || !Number.isFinite(pt.x) || !Number.isFinite(pt.y)) continue;

          const px = m.cx + pt.x * m.pxPerSvgUnit;
          const py = m.cy + pt.y * m.pxPerSvgUnit;
          const nx = clamp(px / m.viewW, 0.002, 0.998);
          const ny = clamp(py / m.viewH, 0.002, 0.998);

          const outX = Number.isFinite(pt.nx) ? pt.nx : Math.cos(Math.atan2(pt.y, pt.x));
          const outY = Number.isFinite(pt.ny) ? pt.ny : Math.sin(Math.atan2(pt.y, pt.x));
          const vx = (outX * 60 - outY * 26) * power;
          const vy = (outY * 60 + outX * 26 - 42) * power;
          const color = Math.random() < 0.3 ? theme.plumeRgb01Alt : theme.plumeRgb01;

          splatFluid(nx, ny, vx, vy, color, 0.018, clamp(0.35 * power, 0.15, 0.95));
          if (fxLayer && typeof fxLayer.addPointerSpark === 'function' && Math.random() < 0.45) {
            fxLayer.addPointerSpark(px, py, vx * 0.65, vy * 0.65, theme);
          }
        }
      }

      if (fxLayer && typeof fxLayer.emitPlumeSparks === 'function') {
        fxLayer.emitPlumeSparks(m.cx, m.cy + m.radiusPx * 0.48, theme, 'contour', dt, power * 0.55);
      }
    }
  }

  let lastFrameMs = performance.now();

  function frameLoop(nowMs) {
    if (state.isHidden) {
      state.rafId = null;
      return;
    }

    const dt = clamp((nowMs - lastFrameMs) / 1000, 0.001, 0.05);
    lastFrameMs = nowMs;
    const timeSec = nowMs / 1000;

    if (state.metricsDirty) {
      measureStageMetrics();
    }

    if (state.resonance > 0.003) {
      state.resonance *= Math.exp(-3.4 * dt);
      const pulse = state.resonance;
      if (dom.kamonSvg) {
        dom.kamonSvg.style.transform = `scale(${(1 + pulse * 0.045).toFixed(4)})`;
      }
      if (dom.kamonAura) {
        dom.kamonAura.style.transform = `scale(${(1 + pulse * 0.12).toFixed(4)})`;
        dom.kamonAura.style.opacity = String(clamp(0.72 + pulse * 0.28, 0.72, 1).toFixed(3));
      }
      state.resonanceApplied = true;
    } else if (state.resonanceApplied) {
      state.resonance = 0;
      if (dom.kamonSvg) dom.kamonSvg.style.transform = '';
      if (dom.kamonAura) {
        dom.kamonAura.style.transform = '';
        dom.kamonAura.style.opacity = '';
      }
      state.resonanceApplied = false;
    }

    emitPlumeFrame(dt, timeSec);

    if (fluidInk) {
      if (typeof fluidInk.step === 'function') {
        fluidInk.step(dt, timeSec);
      }
      if (typeof fluidInk.render === 'function') {
        fluidInk.render(timeSec, buildFluidRenderOptions());
      }
    }

    if (fxLayer) {
      if (typeof fxLayer.step === 'function') {
        fxLayer.step(dt);
      }
      if (typeof fxLayer.render === 'function') {
        fxLayer.render(timeSec, getCurrentTheme());
      }
    }

    state.rafId = requestAnimationFrame(frameLoop);
  }

  function init() {
    const viewW = Math.max(1, window.innerWidth || document.documentElement.clientWidth || 1);
    const viewH = Math.max(1, window.innerHeight || document.documentElement.clientHeight || 1);

    if (dom.fluidCanvas) {
      dom.fluidCanvas.width = viewW;
      dom.fluidCanvas.height = viewH;
    }

    if (typeof M.FluidInk === 'function') {
      fluidInk = new M.FluidInk(dom.fluidCanvas);
      if (typeof fluidInk.init === 'function') {
        fluidInk.init();
      }
    }
    kamonEngine = M.KamonEngine || null;
    if (typeof M.FXLayer === 'function') {
      fxLayer = new M.FXLayer(dom.fxCanvas);
    }
    if (typeof M.WaAudio === 'function') {
      waAudio = new M.WaAudio();
    }

    updateRendererBadge();
    populateDynamicGrids();
    loadGallery();
    renderGalleryList();
    loadCodex();
    state.todayKoyomi = KOYOMI && typeof KOYOMI.getTodayKoyomi === 'function' ? KOYOMI.getTodayKoyomi(new Date()) : null;
    initTodayKoyomiUI();
    bindEvents();

    if (viewW <= 960) {
      state.isPanelCollapsed = true;
      document.body.classList.add('is-panel-collapsed');
      if (dom.btnPanelToggle) {
        dom.btnPanelToggle.setAttribute('aria-expanded', 'false');
      }
    }

    handleResize();
    if (state.todayKoyomi) {
      applyTodayKoyomi({ animate: true, showToastMsg: true });
    } else {
      applyThemeVisuals(state.params.theme, true);
      syncDesignControlsToUI();
      renderKamon({ animate: true });
    }
    renderCodex();
    switchTab('design');

    lastFrameMs = performance.now();
    if (!state.isHidden) {
      state.rafId = requestAnimationFrame(frameLoop);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
