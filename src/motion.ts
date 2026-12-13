import gsap from 'gsap';
import {
  createKamonSvgElement,
  type GeneratedKamon,
  type KamonRenderColors,
} from './kamon-engine';

/** OSの視差効果削減設定が有効か判定する */
export function reducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export interface EntranceElements {
  ambientSvg: SVGSVGElement | null;
  emblem: HTMLElement;
  rite: HTMLElement;
  title: HTMLElement;
  headerRule: HTMLElement;
  lead: HTMLElement;
  inputWrap: HTMLElement;
  generateBtn: HTMLElement;
  footer: HTMLElement;
}

export interface RevealElements {
  ambientSvg: SVGSVGElement | null;
  stageEl: HTMLElement;
  frame: HTMLElement;
  stageRing: SVGSVGElement;
  container: HTMLElement;
  shineEl: HTMLElement;
  ownerEl: HTMLElement;
  elementBadgeEl: HTMLElement;
  readingEl: HTMLElement;
  nameEl: HTMLElement;
  sealEl: HTMLElement;
  sealRingEl: HTMLElement;
  metaEl: HTMLElement;
  storyEl: HTMLElement;
  actionButtons: HTMLButtonElement[];
}

/** テキストを一文字ずつ span.char に分割する */
export function splitChars(el: HTMLElement): HTMLSpanElement[] {
  const text = el.textContent ?? '';
  const spans = [...text].map((ch) => {
    const s = document.createElement('span');
    s.className = 'char';
    s.textContent = ch;
    return s;
  });
  el.replaceChildren(...spans);
  return spans;
}

/** 初期表示の「ふわっと・ざざっと・じゃきっと」導入演出 */
export function playPageEntrance(els: EntranceElements, opts?: { instant?: boolean }): void {
  const titleChars = splitChars(els.title);
  if (opts?.instant || reducedMotion()) return;

  const tl = gsap.timeline();
  if (els.ambientSvg) {
    tl.from(
      els.ambientSvg,
      {
        opacity: 0,
        scale: 1.06,
        rotation: -6,
        duration: 1.25,
        ease: 'power3.out',
        clearProps: 'transform,opacity',
      },
      0,
    );
  }
  tl.from(
    els.emblem,
    {
      opacity: 0,
      y: -14,
      scale: 0.72,
      rotation: -40,
      duration: 0.72,
      ease: 'back.out(1.6)',
      clearProps: 'transform,opacity',
    },
    0.04,
  )
    .from(
      els.rite,
      {
        opacity: 0,
        y: 10,
        duration: 0.6,
        ease: 'power3.out',
        clearProps: 'transform,opacity',
      },
      0.1,
    )
    .from(
      titleChars,
      {
        opacity: 0,
        y: 18,
        scale: 1.08,
        filter: 'blur(5px)',
        duration: 0.6,
        stagger: 0.048,
        ease: 'power3.out',
        clearProps: 'transform,opacity,filter',
      },
      0.14,
    )
    .from(
      els.headerRule,
      {
        scaleX: 0,
        opacity: 0,
        duration: 0.52,
        ease: 'expo.out',
        clearProps: 'transform,opacity',
      },
      0.28,
    )
    .from(
      els.lead,
      {
        opacity: 0,
        y: 12,
        duration: 0.56,
        ease: 'power3.out',
        clearProps: 'transform,opacity',
      },
      0.32,
    )
    .from(
      els.inputWrap,
      {
        opacity: 0,
        y: 14,
        duration: 0.54,
        ease: 'power3.out',
        clearProps: 'transform,opacity',
      },
      0.42,
    )
    .from(
      els.generateBtn,
      {
        opacity: 0,
        y: 14,
        scale: 0.94,
        duration: 0.55,
        ease: 'back.out(1.8)',
        clearProps: 'transform,opacity',
      },
      0.48,
    )
    .from(
      els.footer,
      {
        opacity: 0,
        y: 10,
        duration: 0.5,
        ease: 'power2.out',
        clearProps: 'transform,opacity',
      },
      0.54,
    );
}

/** 名前入力欄の金罫線・角印・空送信時の振動演出 */
export function setupInputMotion(
  input: HTMLInputElement,
  wrap: HTMLElement,
  activeLine: HTMLElement,
): { shake(): void } {
  const tlCorner = wrap.querySelector<HTMLElement>('.input-corner.tl');
  const brCorner = wrap.querySelector<HTMLElement>('.input-corner.br');

  input.addEventListener('focus', () => {
    if (reducedMotion()) {
      gsap.set(activeLine, { scaleX: 1, opacity: 1 });
      if (tlCorner) gsap.set(tlCorner, { opacity: 0.85, x: 0, y: 0 });
      if (brCorner) gsap.set(brCorner, { opacity: 0.85, x: 0, y: 0 });
      return;
    }
    gsap.to(activeLine, {
      scaleX: 1,
      opacity: 1,
      duration: 0.42,
      ease: 'expo.out',
      overwrite: 'auto',
    });
    if (tlCorner) {
      gsap.to(tlCorner, {
        opacity: 0.85,
        x: 0,
        y: 0,
        duration: 0.34,
        ease: 'power3.out',
        overwrite: 'auto',
      });
    }
    if (brCorner) {
      gsap.to(brCorner, {
        opacity: 0.85,
        x: 0,
        y: 0,
        duration: 0.34,
        ease: 'power3.out',
        overwrite: 'auto',
      });
    }
  });

  input.addEventListener('blur', () => {
    if (reducedMotion()) {
      gsap.set(activeLine, { scaleX: 0, opacity: 0 });
      if (tlCorner) gsap.set(tlCorner, { opacity: 0, x: -4, y: -4 });
      if (brCorner) gsap.set(brCorner, { opacity: 0, x: 4, y: 4 });
      return;
    }
    gsap.to(activeLine, {
      scaleX: 0,
      opacity: 0,
      duration: 0.28,
      ease: 'power2.in',
      overwrite: 'auto',
    });
    if (tlCorner) {
      gsap.to(tlCorner, {
        opacity: 0,
        x: -4,
        y: -4,
        duration: 0.24,
        ease: 'power2.in',
        overwrite: 'auto',
      });
    }
    if (brCorner) {
      gsap.to(brCorner, {
        opacity: 0,
        x: 4,
        y: 4,
        duration: 0.24,
        ease: 'power2.in',
        overwrite: 'auto',
      });
    }
  });

  return {
    shake(): void {
      if (reducedMotion()) return;
      gsap.killTweensOf(wrap, 'x');
      gsap.fromTo(
        wrap,
        { x: 0 },
        {
          keyframes: [
            { x: -8, duration: 0.055 },
            { x: 8, duration: 0.06 },
            { x: -5, duration: 0.06 },
            { x: 5, duration: 0.06 },
            { x: -2, duration: 0.06 },
            { x: 0, duration: 0.065 },
          ],
          ease: 'power2.out',
          clearProps: 'x',
        },
      );
      gsap.fromTo(
        activeLine,
        { scaleX: 0.35, opacity: 0.9 },
        {
          scaleX: 1,
          opacity: document.activeElement === input ? 1 : 0,
          duration: 0.34,
          ease: 'power2.out',
          overwrite: 'auto',
        },
      );
    },
  };
}

/** 主ボタン「紋を結ぶ」のマグネット追従・シマー・クリック閃光 */
export function setupMagneticPrimaryButton(btn: HTMLButtonElement): { pulseSubmit(): void } {
  const glint = btn.querySelector<HTMLElement>('.btn-glint');
  const flash = btn.querySelector<HTMLElement>('.btn-flash');
  const finePointer = window.matchMedia('(pointer: fine)').matches;

  const qx = gsap.quickTo(btn, 'x', { duration: 0.32, ease: 'power3.out' });
  const qy = gsap.quickTo(btn, 'y', { duration: 0.32, ease: 'power3.out' });

  const sweepGlint = (): void => {
    if (!glint || reducedMotion()) return;
    gsap.fromTo(
      glint,
      { xPercent: -140, opacity: 1 },
      { xPercent: 140, opacity: 1, duration: 0.58, ease: 'power2.inOut', overwrite: 'auto' },
    );
  };

  if (finePointer) {
    btn.addEventListener('pointermove', (e) => {
      if (reducedMotion()) return;
      const r = btn.getBoundingClientRect();
      if (!r.width || !r.height) return;
      const nx = Math.max(-0.5, Math.min(0.5, (e.clientX - r.left) / r.width - 0.5));
      const ny = Math.max(-0.5, Math.min(0.5, (e.clientY - r.top) / r.height - 0.5));
      qx(nx * 12);
      qy(ny * 8);
    });
  }

  btn.addEventListener('pointerenter', () => {
    sweepGlint();
  });

  btn.addEventListener('pointerleave', () => {
    if (reducedMotion()) return;
    gsap.to(btn, {
      x: 0,
      y: 0,
      scale: 1,
      duration: 0.62,
      ease: 'elastic.out(1, 0.45)',
      overwrite: 'auto',
    });
  });

  btn.addEventListener('pointerdown', () => {
    if (reducedMotion()) return;
    gsap.to(btn, { scale: 0.95, duration: 0.1, ease: 'power2.out', overwrite: 'auto' });
  });

  const release = (): void => {
    if (reducedMotion()) return;
    gsap.to(btn, { scale: 1, duration: 0.34, ease: 'back.out(2.8)', overwrite: 'auto' });
  };
  btn.addEventListener('pointerup', release);
  btn.addEventListener('pointercancel', release);

  return {
    pulseSubmit(): void {
      if (reducedMotion()) return;
      if (flash) {
        gsap.fromTo(
          flash,
          { opacity: 0 },
          {
            keyframes: [
              { opacity: 0.85, duration: 0.11, ease: 'power2.out' },
              { opacity: 0, duration: 0.23, ease: 'power2.in' },
            ],
            overwrite: 'auto',
          },
        );
      }
      gsap.fromTo(
        btn,
        { scale: 0.94 },
        {
          keyframes: [
            { scale: 1.03, duration: 0.14, ease: 'power2.out' },
            { scale: 1, duration: 0.22, ease: 'back.out(2.4)' },
          ],
          overwrite: 'auto',
        },
      );
      sweepGlint();
    },
  };
}

/** 操作ボタン（保存・シェア・白抜き反転）のホバー掃引と押下スプリング */
export function setupActionButtons(buttons: HTMLButtonElement[]): void {
  for (const btn of buttons) {
    const fill = btn.querySelector<HTMLElement>('.action-fill');

    btn.addEventListener('pointerenter', () => {
      if (reducedMotion()) return;
      if (fill) {
        gsap.set(fill, { transformOrigin: 'left center' });
        gsap.to(fill, { scaleX: 1, duration: 0.28, ease: 'power3.out', overwrite: 'auto' });
      }
      gsap.to(btn, { y: -2, duration: 0.22, ease: 'power2.out', overwrite: 'auto' });
    });

    btn.addEventListener('pointerleave', () => {
      if (reducedMotion()) return;
      if (fill) {
        gsap.set(fill, { transformOrigin: 'right center' });
        gsap.to(fill, { scaleX: 0, duration: 0.22, ease: 'power2.in', overwrite: 'auto' });
      }
      gsap.to(btn, { y: 0, scale: 1, duration: 0.25, ease: 'power2.out', overwrite: 'auto' });
    });

    btn.addEventListener('pointerdown', () => {
      if (reducedMotion()) return;
      gsap.to(btn, { scale: 0.94, duration: 0.09, ease: 'power2.out', overwrite: 'auto' });
    });

    const release = (): void => {
      if (reducedMotion()) return;
      gsap.to(btn, { scale: 1, duration: 0.32, ease: 'back.out(2.8)', overwrite: 'auto' });
    };
    btn.addEventListener('pointerup', release);
    btn.addEventListener('pointercancel', release);
  }
}

/** 結果セクション初回表示時の滑らかな展開(展開完了後に overflow を解放) */
export function revealResultContainer(
  result: HTMLElement,
  stage: HTMLElement,
  isFirst: boolean,
): void {
  result.hidden = false;
  if (!isFirst || reducedMotion()) return;

  const targetH = result.scrollHeight;
  gsap.fromTo(
    result,
    { height: 0, opacity: 0, overflow: 'hidden' },
    {
      height: targetH,
      opacity: 1,
      duration: 0.68,
      ease: 'power3.out',
      clearProps: 'height,overflow,opacity',
    },
  );
  gsap.fromTo(
    stage,
    { y: 26, scale: 0.94 },
    { y: 0, scale: 1, duration: 0.72, ease: 'power3.out', clearProps: 'transform' },
  );
}

function clampNum(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return v < min ? min : v > max ? max : v;
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function svgLocalPointToScreen(
  svg: SVGSVGElement,
  el: SVGGeometryElement,
  localPt: DOMPoint | { x: number; y: number },
  frameEl: HTMLElement,
): { x: number; y: number } {
  try {
    if (typeof svg.createSVGPoint === 'function' && typeof el.getScreenCTM === 'function') {
      const ctm = el.getScreenCTM();
      if (ctm) {
        const svgPt = svg.createSVGPoint();
        svgPt.x = localPt.x;
        svgPt.y = localPt.y;
        const out = svgPt.matrixTransform(ctm);
        if (Number.isFinite(out.x) && Number.isFinite(out.y)) {
          return { x: out.x, y: out.y };
        }
      }
    }
  } catch {
    // getScreenCTM 非対応時はステージ中心・寸法からフォールバック算出
  }
  const vw = Math.max(1, window.innerWidth || document.documentElement.clientWidth || 800);
  const vh = Math.max(1, window.innerHeight || document.documentElement.clientHeight || 600);
  const rect = frameEl.getBoundingClientRect();
  const valid = rect.width > 4 && rect.height > 4;
  const cx = valid ? rect.left + rect.width * 0.5 : vw * 0.5;
  const cy = valid ? rect.top + rect.height * 0.5 : vh * 0.45;
  const side = valid ? Math.min(rect.width, rect.height) : Math.min(vw, vh) * 0.56;
  const pxPerUnit = side / 240;
  return {
    x: cx + localPt.x * pxPerUnit,
    y: cy + localPt.y * pxPerUnit,
  };
}

/** 演出無し表示・キャンセル時の要素状態をクリーンに復帰する */
export function resetRevealVisuals(els: RevealElements): void {
  const nameSpans = Array.from(els.nameEl.querySelectorAll('span'));
  const kamonSvg = els.container.querySelector('svg');

  const allTargets: Element[] = [
    els.stageEl,
    els.frame,
    els.stageRing,
    els.shineEl,
    els.ownerEl,
    els.elementBadgeEl,
    els.readingEl,
    els.nameEl,
    els.sealEl,
    els.sealRingEl,
    els.metaEl,
    els.storyEl,
    ...els.actionButtons,
    ...nameSpans,
  ];
  if (kamonSvg) allTargets.push(kamonSvg);
  if (els.ambientSvg) allTargets.push(els.ambientSvg);

  gsap.killTweensOf(allTargets);
  els.frame.classList.remove('is-revealing');

  const steady: Element[] = [
    els.stageEl,
    els.frame,
    els.stageRing,
    els.ownerEl,
    els.elementBadgeEl,
    els.readingEl,
    els.nameEl,
    els.sealEl,
    els.metaEl,
    els.storyEl,
    ...els.actionButtons,
    ...nameSpans,
  ];
  if (kamonSvg) steady.push(kamonSvg);
  gsap.set(steady, { clearProps: 'transform,filter,opacity' });

  gsap.set([els.sealRingEl, els.shineEl], {
    opacity: 0,
    clearProps: 'transform,filter',
  });
}

export interface CrestRevealOptions {
  generated: GeneratedKamon;
  colors: KamonRenderColors;
  strokeWidth: number;
  onPenPoint?: (info: {
    nx: number;
    ny: number;
    screenX: number;
    screenY: number;
    vx: number;
    vy: number;
    tipIndex: number;
  }) => void;
  onBurst?: () => void;
  onFoilReady?: () => void;
}

/**
 * montuzuri/js/main.js (`runRevealRitual`) 準拠の家紋生成演出。
 * 1. Phase 1 (0.00 -> 0.30): 作図コンパスガイド (.kamon-guides) の破線描画
 * 2. Phase 2 (0.16 -> 0.78): ベクター紋線 (.kamon-crest) を描き進め、先端から流体・粒子を散らす
 * 3. Phase 3 (0.74 -> 1.00): 塗りが滑らかに満ち、ガイドと仮描線をフェードアウト
 * 4. p >= 0.78: 完了バースト + 銘・朱印・由来の上品な顕現 -> 完了時にクリーンSVGへ差し替え
 */
export function startCrestRevealRitual(
  els: RevealElements,
  opts: CrestRevealOptions,
): { kill(): void } {
  const mobile = window.matchMedia('(max-width: 600px)').matches;
  const nameSpans = Array.from(els.nameEl.querySelectorAll('span'));
  let rafId: number | null = null;
  let textTl: gsap.core.Timeline | null = null;
  let killed = false;
  let burstFired = false;

  const hideTargets: Element[] = [
    els.ownerEl,
    els.elementBadgeEl,
    els.readingEl,
    els.sealEl,
    els.metaEl,
    els.storyEl,
    ...els.actionButtons,
    ...nameSpans,
  ];
  gsap.set(hideTargets, { opacity: 0 });
  gsap.set([els.sealRingEl, els.shineEl], { opacity: 0 });

  const svg = createKamonSvgElement(opts.generated, opts.colors, { includeGuides: true });
  els.container.replaceChildren(svg);

  const shapeSel = 'path, circle, ellipse, polygon, rect, line';
  const guideGroup = svg.querySelector('.kamon-guides');
  const crestGroup = svg.querySelector('.kamon-crest');
  const guideEls = guideGroup
    ? Array.from(guideGroup.querySelectorAll<SVGGeometryElement>(shapeSel))
    : [];
  const crestEls = crestGroup
    ? Array.from(crestGroup.querySelectorAll<SVGGeometryElement>(shapeSel)).filter(
        (el) => !(el.closest && el.closest('defs')),
      )
    : [];

  const playCompletionTextAndSeal = (): void => {
    textTl?.kill();
    const tl = gsap.timeline();
    textTl = tl;

    if (els.ambientSvg) {
      tl.to(els.ambientSvg, { rotation: '+=18', duration: 1.25, ease: 'expo.out' }, 0);
    }

    if (nameSpans.length > 0) {
      const charFrom = mobile
        ? { opacity: 0, x: -12, y: -3, filter: 'blur(3px)' }
        : { opacity: 0, y: -12, x: 3, filter: 'blur(3px)' };
      tl.fromTo(
        nameSpans,
        charFrom,
        {
          opacity: 1,
          x: 0,
          y: 0,
          filter: 'blur(0px)',
          duration: 0.34,
          stagger: 0.038,
          ease: 'back.out(1.55)',
          clearProps: 'transform,filter',
        },
        0.06,
      );
    }

    // montuzuri の sealStampIn 準拠の朱印スタンプ
    tl.fromTo(
      els.sealEl,
      { opacity: 0, scale: 1.65, rotation: -14 },
      { opacity: 1, scale: 0.94, rotation: 2, duration: 0.22, ease: 'power3.out' },
      0.18,
    )
      .to(
        els.sealEl,
        { scale: 1, rotation: -3, duration: 0.24, ease: 'back.out(2.2)' },
        0.4,
      )
      .fromTo(
        els.sealRingEl,
        { opacity: 0.8, scale: 0.72 },
        { opacity: 0, scale: 1.56, duration: 0.42, ease: 'expo.out' },
        0.38,
      );

    tl.fromTo(
      [els.ownerEl, els.elementBadgeEl, els.readingEl, els.metaEl, els.storyEl],
      { opacity: 0, y: 10 },
      {
        opacity: 1,
        y: 0,
        duration: 0.36,
        stagger: 0.04,
        ease: 'power3.out',
        clearProps: 'transform',
      },
      0.22,
    )
      .fromTo(
        els.actionButtons,
        { opacity: 0, y: 10, scale: 0.96 },
        {
          opacity: 1,
          y: 0,
          scale: 1,
          duration: 0.36,
          stagger: 0.045,
          ease: 'back.out(1.4)',
          clearProps: 'transform',
        },
        0.3,
      )
      .fromTo(
        els.shineEl,
        { opacity: 0, xPercent: -135, rotation: 0 },
        { opacity: 0.85, xPercent: 0, duration: 0.26, ease: 'power2.in' },
        0.16,
      )
      .to(
        els.shineEl,
        { opacity: 0, xPercent: 135, duration: 0.38, ease: 'power2.out' },
        0.42,
      );
  };

  if (crestEls.length === 0 || typeof crestEls[0].getTotalLength !== 'function') {
    const cleanSvg = createKamonSvgElement(opts.generated, opts.colors, { includeGuides: false });
    els.container.replaceChildren(cleanSvg);
    opts.onBurst?.();
    playCompletionTextAndSeal();
    opts.onFoilReady?.();
    return {
      kill(): void {
        killed = true;
        textTl?.kill();
      },
    };
  }

  interface GuideItem {
    el: SVGGeometryElement;
    len: number;
    origOp: string | null;
  }
  const guideItems: GuideItem[] = [];
  for (const el of guideEls) {
    let len = 0;
    try {
      len = typeof el.getTotalLength === 'function' ? el.getTotalLength() : 0;
    } catch {
      len = 0;
    }
    if (!Number.isFinite(len) || len <= 0.5) continue;
    const origOp = el.getAttribute('opacity');
    el.style.opacity = '0';
    el.style.strokeDasharray = `${len}`;
    el.style.strokeDashoffset = `${len}`;
    guideItems.push({ el, len, origOp });
  }

  interface CrestItem {
    el: SVGGeometryElement;
    len: number;
    hadVisibleStroke: boolean;
    targetFillOp: number;
    targetStrokeOp: number;
    origOpacity: number;
    prevPoint: { x: number; y: number } | null;
  }
  const crestItems: CrestItem[] = [];
  const drawPenColor = opts.colors.stroke ?? opts.colors.ink;

  for (const el of crestEls) {
    let len = 0;
    try {
      len = typeof el.getTotalLength === 'function' ? el.getTotalLength() : 0;
    } catch {
      len = 0;
    }
    if (!Number.isFinite(len) || len <= 0.5) continue;

    const origFill = el.getAttribute('fill');
    const origFillOp = el.getAttribute('fill-opacity');
    const origStroke = el.getAttribute('stroke');
    const origStrokeOp = el.getAttribute('stroke-opacity');
    const origOpacity = el.getAttribute('opacity');
    const hadVisibleStroke = Boolean(origStroke && origStroke !== 'none');
    const targetFillOp =
      origFillOp !== null ? clampNum(parseFloat(origFillOp), 0, 1) : origFill === 'none' ? 0 : 1;
    const targetStrokeOp = origStrokeOp !== null ? clampNum(parseFloat(origStrokeOp), 0, 1) : 1;

    if (!hadVisibleStroke) {
      el.style.stroke = drawPenColor;
      el.style.strokeWidth = String(clampNum(opts.strokeWidth * 0.65, 1.4, 2.8));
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
      origOpacity: origOpacity !== null ? clampNum(parseFloat(origOpacity), 0, 1) : 1,
      prevPoint: null,
    });
  }

  if (crestItems.length === 0) {
    const cleanSvg = createKamonSvgElement(opts.generated, opts.colors, { includeGuides: false });
    els.container.replaceChildren(cleanSvg);
    opts.onBurst?.();
    playCompletionTextAndSeal();
    opts.onFoilReady?.();
    return {
      kill(): void {
        killed = true;
        textTl?.kill();
      },
    };
  }

  els.frame.classList.add('is-revealing');

  const totalMs = 2050;
  const startMs = performance.now();
  let tipAcc = 0;

  const finalizeCleanSvg = (): void => {
    rafId = null;
    if (killed) return;
    els.frame.classList.remove('is-revealing');
    const cleanSvg = createKamonSvgElement(opts.generated, opts.colors, { includeGuides: false });
    els.container.replaceChildren(cleanSvg);
    if (!burstFired) {
      burstFired = true;
      opts.onBurst?.();
      playCompletionTextAndSeal();
    }
    opts.onFoilReady?.();
  };

  const stepRitual = (nowMs: number): void => {
    if (killed) return;
    const elapsed = nowMs - startMs;
    const p = clampNum(elapsed / totalMs, 0, 1);

    // Phase 1 (0.00 -> 0.30): 作図コンパスガイド描画（0.78以降でフェードアウト）
    const guideP = clampNum(p / 0.3, 0, 1);
    const guideEase = easeInOutCubic(guideP);
    const guideFadeOut = p > 0.78 ? clampNum(1 - (p - 0.78) / 0.22, 0, 1) : 1;
    for (let i = 0; i < guideItems.length; i++) {
      const g = guideItems[i];
      const baseOp = g.origOp !== null ? clampNum(parseFloat(g.origOp), 0, 1) : 0.72;
      g.el.style.opacity = String((baseOp * Math.min(1, guideP * 2.2) * guideFadeOut).toFixed(3));
      g.el.style.strokeDashoffset = `${(g.len * (1 - guideEase)).toFixed(2)}`;
    }

    // Phase 2 (0.16 -> 0.78): ベクター紋線の順次描画 ＋ ペン先流体・粒子
    const count = crestItems.length;
    const drawWindowStart = 0.16;
    const drawWindowEnd = 0.78;
    const span = drawWindowEnd - drawWindowStart;
    const staggerSpan = count > 1 ? span * 0.34 : 0;
    const itemDuration = span - staggerSpan;

    tipAcc += 1;
    const emitTips = tipAcc % 2 === 0;
    let tipsEmitted = 0;
    const viewW = Math.max(1, window.innerWidth || document.documentElement.clientWidth || 1);
    const viewH = Math.max(1, window.innerHeight || document.documentElement.clientHeight || 1);

    for (let i = 0; i < count; i++) {
      const item = crestItems[i];
      const itemStart = drawWindowStart + (count > 1 ? (i / (count - 1)) * staggerSpan : 0);
      const rawT = clampNum((p - itemStart) / itemDuration, 0, 1);
      const easedT = easeInOutCubic(rawT);

      item.el.style.strokeDashoffset = `${(item.len * (1 - easedT)).toFixed(2)}`;

      if (emitTips && opts.onPenPoint && tipsEmitted < 3 && rawT > 0.03 && rawT < 0.97) {
        if (count <= 3 || i % Math.max(1, Math.floor(count / 3)) === 0) {
          try {
            const localPt = item.el.getPointAtLength(easedT * item.len);
            const screenPt = svgLocalPointToScreen(svg, item.el, localPt, els.frame);
            const vx = item.prevPoint
              ? clampNum((screenPt.x - item.prevPoint.x) * 28, -420, 420)
              : -60 + Math.random() * 120;
            const vy = item.prevPoint
              ? clampNum((screenPt.y - item.prevPoint.y) * 28, -420, 420)
              : -80;
            item.prevPoint = screenPt;

            opts.onPenPoint({
              nx: clampNum(screenPt.x / viewW, 0.001, 0.999),
              ny: clampNum(screenPt.y / viewH, 0.001, 0.999),
              screenX: screenPt.x,
              screenY: screenPt.y,
              vx,
              vy,
              tipIndex: tipsEmitted,
            });
            tipsEmitted += 1;
          } catch {
            // SVG パス計測が失敗した要素はスキップ
          }
        }
      }
    }

    // Phase 3 (0.74 -> 1.00): 塗りが滑らかに満ち、一時ペン線が退く
    const fillP = clampNum((p - 0.74) / 0.26, 0, 1);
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
      els.frame.classList.remove('is-revealing');
      opts.onBurst?.();
      playCompletionTextAndSeal();
    }

    if (p < 1) {
      rafId = requestAnimationFrame(stepRitual);
    } else {
      finalizeCleanSvg();
    }
  };

  rafId = requestAnimationFrame(stepRitual);

  return {
    kill(): void {
      killed = true;
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      textTl?.kill();
      textTl = null;
      els.frame.classList.remove('is-revealing');
      resetRevealVisuals(els);
    },
  };
}

/** 完成後の紋場 3D チルト・結界環パララックス・箔押し追従・タップ光沢 */
export function createStageInteractive(
  frame: HTMLElement,
  stageRing: SVGSVGElement,
  shineEl: HTMLElement,
  onTap?: () => void,
): { start(): void; stop(): void; sweepFoil(): void } {
  type QuickSetter = (value: number) => gsap.core.Tween;

  let active = false;
  let sweeping = false;
  let qRotX: QuickSetter | null = null;
  let qRotY: QuickSetter | null = null;
  let qRingX: QuickSetter | null = null;
  let qRingY: QuickSetter | null = null;
  let qShineX: QuickSetter | null = null;
  let qShineRot: QuickSetter | null = null;
  let qShineOp: QuickSetter | null = null;

  const initShineQuickTo = (): void => {
    qShineX = gsap.quickTo(shineEl, 'xPercent', { duration: 0.32, ease: 'power2.out' });
    qShineRot = gsap.quickTo(shineEl, 'rotation', { duration: 0.32, ease: 'power2.out' });
    qShineOp = gsap.quickTo(shineEl, 'opacity', { duration: 0.32, ease: 'power2.out' });
  };

  const onMove = (e: PointerEvent): void => {
    if (!active) return;
    const r = frame.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const x = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
    const y = Math.max(0, Math.min(1, (e.clientY - r.top) / r.height));
    const dx = x - 0.5;
    const dy = y - 0.5;

    qRotX?.(-dy * 16);
    qRotY?.(dx * 16);
    qRingX?.(dx * 12);
    qRingY?.(dy * 12);

    if (!sweeping) {
      qShineX?.(dx * 230);
      qShineRot?.(dy * -14);
      qShineOp?.(0.35 + (1 - Math.abs(dx) * 2) * 0.5);
    }
  };

  const onLeave = (): void => {
    if (!active) return;
    qRotX?.(0);
    qRotY?.(0);
    qRingX?.(0);
    qRingY?.(0);
    if (!sweeping) qShineOp?.(0);
  };

  const sweepFoil = (): void => {
    if (reducedMotion()) return;
    sweeping = true;
    gsap.fromTo(
      shineEl,
      { xPercent: -135, rotation: 0, opacity: 0 },
      {
        keyframes: [
          { opacity: 0.92, xPercent: 0, duration: 0.28, ease: 'power2.in' },
          { opacity: 0, xPercent: 135, duration: 0.34, ease: 'power2.out' },
        ],
        overwrite: 'auto',
        onComplete: () => {
          sweeping = false;
          if (active) initShineQuickTo();
        },
      },
    );
  };

  const onClick = (): void => {
    if (!active || reducedMotion()) return;
    gsap.fromTo(
      frame,
      { scale: 0.972 },
      { scale: 1, duration: 0.32, ease: 'back.out(2.6)' },
    );
    sweepFoil();
    onTap?.();
  };

  return {
    start(): void {
      if (active || reducedMotion()) return;
      active = true;
      gsap.set(shineEl, { x: 0, xPercent: -135, rotation: 0, opacity: 0 });
      qRotX = gsap.quickTo(frame, 'rotateX', { duration: 0.52, ease: 'power3.out' });
      qRotY = gsap.quickTo(frame, 'rotateY', { duration: 0.52, ease: 'power3.out' });
      qRingX = gsap.quickTo(stageRing, 'x', { duration: 0.55, ease: 'power3.out' });
      qRingY = gsap.quickTo(stageRing, 'y', { duration: 0.55, ease: 'power3.out' });
      initShineQuickTo();
      frame.addEventListener('pointermove', onMove);
      frame.addEventListener('pointerleave', onLeave);
      frame.addEventListener('pointercancel', onLeave);
      frame.addEventListener('click', onClick);
    },
    stop(): void {
      if (!active) return;
      active = false;
      sweeping = false;
      frame.removeEventListener('pointermove', onMove);
      frame.removeEventListener('pointerleave', onLeave);
      frame.removeEventListener('pointercancel', onLeave);
      frame.removeEventListener('click', onClick);
      gsap.killTweensOf([frame, stageRing, shineEl]);
      qRotX = qRotY = qRingX = qRingY = qShineX = qShineRot = qShineOp = null;
      gsap.set(frame, { rotateX: 0, rotateY: 0, scale: 1, clearProps: 'transform' });
      gsap.set(stageRing, { x: 0, y: 0, clearProps: 'transform' });
      gsap.set(shineEl, { opacity: 0, xPercent: -135, rotation: 0 });
    },
    sweepFoil,
  };
}

/** 白抜き反転時の 3D フリップ演出 */
export function playInvertFlip(
  container: HTMLElement,
  stageRing: SVGSVGElement,
  swapFn: () => void,
  onDone: () => void,
): { cancel(): void } {
  if (reducedMotion()) {
    swapFn();
    onDone();
    return { cancel() {} };
  }

  let finished = false;
  const tl = gsap.timeline({
    onComplete: () => {
      finished = true;
      onDone();
    },
  });

  tl.to(
    container,
    { rotateY: 90, scale: 0.93, duration: 0.15, ease: 'power2.in' },
    0,
  )
    .to(stageRing, { rotation: 18, duration: 0.15, ease: 'power2.in' }, 0)
    .add(() => {
      swapFn();
      gsap.set(container, { rotateY: -90 });
    })
    .to(container, {
      rotateY: 0,
      scale: 1,
      duration: 0.34,
      ease: 'back.out(1.7)',
      clearProps: 'transform',
    })
    .to(
      stageRing,
      { rotation: 0, duration: 0.38, ease: 'back.out(2.2)', clearProps: 'transform' },
      '<',
    );

  return {
    cancel(): void {
      if (finished) return;
      tl.kill();
      gsap.set([container, stageRing], { clearProps: 'transform' });
    },
  };
}

let activeToastTl: gsap.core.Timeline | null = null;
let activeToastTimer = 0;

/** 画面下部に「ふわっと」現れる通知トースト */
export function showToast(toastEl: HTMLElement, message: string): void {
  activeToastTl?.kill();
  activeToastTl = null;
  window.clearTimeout(activeToastTimer);
  toastEl.textContent = message;

  if (reducedMotion()) {
    gsap.set(toastEl, { xPercent: -50, x: 0, y: 0, scale: 1, opacity: 1 });
    activeToastTimer = window.setTimeout(() => {
      gsap.set(toastEl, { opacity: 0 });
    }, 2200);
    return;
  }

  activeToastTl = gsap
    .timeline()
    .fromTo(
      toastEl,
      { xPercent: -50, x: 0, y: 14, scale: 0.96, opacity: 0 },
      { xPercent: -50, x: 0, y: 0, scale: 1, opacity: 1, duration: 0.32, ease: 'power3.out' },
    )
    .to(
      toastEl,
      { xPercent: -50, x: 0, y: -6, opacity: 0, duration: 0.26, ease: 'power2.in' },
      '+=2.0',
    );
}
