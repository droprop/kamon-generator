import gsap from 'gsap';
import { reducedMotion } from './ceremony';
import { mulberry32 } from './rng';

const SVG_NS = 'http://www.w3.org/2000/svg';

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
  frame: HTMLElement;
  stageRing: SVGSVGElement;
  container: HTMLElement;
  incantEl: HTMLElement;
  bloom: HTMLElement;
  shockEl: HTMLElement;
  shockOuterEl: HTMLElement;
  burstLinesEl: SVGSVGElement;
  shineEl: HTMLElement;
  meiCutEl: HTMLElement;
  ownerEl: HTMLElement;
  nameEl: HTMLElement;
  sealEl: HTMLElement;
  sealRingEl: HTMLElement;
  metaEl: HTMLElement;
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

/** 決めの瞬間に放射状に走る集中線を生成する */
export function populateBurstLines(
  svg: SVGSVGElement,
  seed: number,
  n: number,
  colors?: [string, string],
): SVGPathElement[] {
  svg.replaceChildren();
  const rng = mulberry32(seed ^ 0x27d4eb2d);
  const count = Math.max(12, n * 2);
  const paths: SVGPathElement[] = [];
  const primaryCol = colors?.[0] ?? '#211c14';
  const secondaryCol = colors?.[1] ?? '#8f7536';

  for (let i = 0; i < count; i++) {
    const a = ((Math.PI * 2) / count) * i + (rng() - 0.5) * 0.22;
    const ux = Math.sin(a);
    const uy = -Math.cos(a);
    const px = -uy;
    const py = ux;

    const r0 = 66 + rng() * 7;
    const r1 = 88 + rng() * 11;
    const rm = (r0 + r1) * 0.45;
    const halfW = 0.85 + rng() * 1.15;

    const x0 = 100 + ux * r0;
    const y0 = 100 + uy * r0;
    const x1 = 100 + ux * r1;
    const y1 = 100 + uy * r1;
    const mx1 = 100 + ux * rm + px * halfW;
    const my1 = 100 + uy * rm + py * halfW;
    const mx2 = 100 + ux * rm - px * halfW;
    const my2 = 100 + uy * rm - py * halfW;

    const d =
      `M ${x0.toFixed(1)} ${y0.toFixed(1)} ` +
      `L ${mx1.toFixed(1)} ${my1.toFixed(1)} ` +
      `L ${x1.toFixed(1)} ${y1.toFixed(1)} ` +
      `L ${mx2.toFixed(1)} ${my2.toFixed(1)} Z`;

    const el = document.createElementNS(SVG_NS, 'path');
    el.setAttribute('d', d);
    el.setAttribute('fill', rng() < 0.25 ? secondaryCol : primaryCol);
    el.setAttribute('opacity', '0');
    el.style.transformOrigin = '100px 100px';
    svg.appendChild(el);
    paths.push(el);
  }

  return paths;
}

/** 演出無し表示・キャンセル時の要素状態をクリーンに復帰する */
export function resetRevealVisuals(els: RevealElements): void {
  const nameSpans = Array.from(els.nameEl.querySelectorAll('span'));
  const kamonSvg = els.container.querySelector('svg');

  const allTargets: Element[] = [
    els.frame,
    els.stageRing,
    els.incantEl,
    els.bloom,
    els.shockEl,
    els.shockOuterEl,
    els.shineEl,
    els.meiCutEl,
    els.ownerEl,
    els.nameEl,
    els.sealEl,
    els.sealRingEl,
    els.metaEl,
    ...els.actionButtons,
    ...nameSpans,
  ];
  if (kamonSvg) allTargets.push(kamonSvg);
  if (els.ambientSvg) allTargets.push(els.ambientSvg);

  gsap.killTweensOf(allTargets);
  els.burstLinesEl.replaceChildren();

  const steady: Element[] = [
    els.frame,
    els.stageRing,
    els.ownerEl,
    els.nameEl,
    els.sealEl,
    els.metaEl,
    ...els.actionButtons,
    ...nameSpans,
  ];
  if (kamonSvg) steady.push(kamonSvg);
  gsap.set(steady, { clearProps: 'transform,filter,opacity' });

  gsap.set([els.incantEl, els.bloom, els.shockEl, els.shockOuterEl, els.sealRingEl, els.shineEl], {
    opacity: 0,
    clearProps: 'transform,filter',
  });
  gsap.set(els.meiCutEl, {
    opacity: 0,
    clearProps: 'transform,transformOrigin',
  });
}

/** 生成セレモニー「ふわっと・ざざっと・じゃきっと」タイムライン */
export function createRevealTimeline(
  els: RevealElements,
  opts: {
    writeStartMs: number;
    climaxAtMs: number;
    seed: number;
    n: number;
    burstColors?: [string, string];
    onClimax?: () => void;
    onFoilReady: () => void;
  },
): { kill(): void } {
  const writeStartSec = opts.writeStartMs / 1000;
  const climaxSec = opts.climaxAtMs / 1000;
  const climaxStart = Math.max(0, climaxSec - 0.08);
  const mobile = window.matchMedia('(max-width: 600px)').matches;

  const burstPaths = populateBurstLines(els.burstLinesEl, opts.seed, opts.n, opts.burstColors);
  const kamonSvg = els.container.querySelector('svg');
  const nameSpans = Array.from(els.nameEl.querySelectorAll('span'));

  const tl = gsap.timeline();

  const hideAtStart: Element[] = [
    els.ownerEl,
    els.sealEl,
    els.metaEl,
    ...els.actionButtons,
    ...nameSpans,
  ];
  if (kamonSvg) hideAtStart.push(kamonSvg);
  tl.set(hideAtStart, { opacity: 0 }, 0);
  tl.set(
    [els.incantEl, els.bloom, els.shockEl, els.shockOuterEl, els.sealRingEl, els.shineEl, els.meiCutEl],
    { opacity: 0 },
    0,
  );

  // 詠唱: ふわっと現れ、筆が走る直前に霧散する
  tl.fromTo(
    els.incantEl,
    { opacity: 0, y: 10, scale: 1, filter: 'blur(5px)' },
    { opacity: 0.86, y: 0, scale: 1, filter: 'blur(0px)', duration: 0.42, ease: 'power2.out' },
    0,
  ).to(
    els.incantEl,
    { opacity: 0, y: -12, scale: 1.06, filter: 'blur(6px)', duration: 0.36, ease: 'power2.in' },
    Math.max(0.45, writeStartSec - 0.08),
  );

  // 紋場・結界環の溜め
  tl.fromTo(
    els.frame,
    { scale: 0.93 },
    { scale: 1, duration: Math.max(0.2, climaxSec - 0.16), ease: 'power2.out' },
    0,
  ).fromTo(
    els.stageRing,
    { scale: 0.88, opacity: 0.25, rotation: -42 },
    {
      scale: 1.035,
      opacity: 0.88,
      rotation: 8,
      duration: Math.max(0.25, climaxSec - 0.08),
      ease: 'power2.inOut',
    },
    0,
  );

  // 打ち込みの圧縮と反発
  tl.to(
    els.frame,
    {
      keyframes: [
        { scale: 0.962, duration: 0.1, ease: 'power2.in' },
        { scale: 1.022, duration: 0.12, ease: 'power2.out' },
        { scale: 1, duration: 0.24, ease: 'back.out(2)' },
      ],
      clearProps: 'transform',
    },
    Math.max(0, climaxSec - 0.14),
  );

  // 決め: 結界ロック・二重衝撃波・集中線・朱残光・背景微回転
  tl.to(
    els.stageRing,
    {
      rotation: 0,
      scale: 1,
      opacity: 1,
      duration: 0.42,
      ease: 'back.out(2.6)',
      clearProps: 'transform,opacity',
    },
    climaxStart,
  )
    .fromTo(
      els.shockEl,
      { opacity: 0.9, scale: 0.92 },
      { opacity: 0, scale: 1.32, duration: 0.58, ease: 'expo.out' },
      climaxStart,
    )
    .fromTo(
      els.shockOuterEl,
      { opacity: 0.48, scale: 0.94 },
      { opacity: 0, scale: 1.44, duration: 0.72, ease: 'expo.out' },
      Math.max(0, climaxSec - 0.02),
    )
    .fromTo(
      burstPaths,
      { opacity: 0, scale: 0.55 },
      {
        opacity: 0.88,
        scale: 1.06,
        duration: 0.16,
        ease: 'expo.out',
        stagger: { amount: 0.05, from: 'random' },
      },
      climaxStart,
    )
    .to(
      burstPaths,
      { opacity: 0, scale: 1.18, duration: 0.34, ease: 'power2.out' },
      climaxStart + 0.16,
    )
    .fromTo(
      els.bloom,
      { opacity: 0, scale: 0.92 },
      { opacity: 0.88, scale: 1.04, duration: 0.26, ease: 'power2.out' },
      climaxStart,
    )
    .to(
      els.bloom,
      { opacity: 0, scale: 1.08, duration: 0.78, ease: 'power2.out' },
      climaxStart + 0.26,
    );

  if (els.ambientSvg) {
    tl.to(
      els.ambientSvg,
      { rotation: '+=12', duration: 1.35, ease: 'expo.out' },
      climaxStart,
    );
  }
  if (opts.onClimax) {
    tl.call(opts.onClimax, [], climaxStart);
  }

  // 完成 SVG への手渡し
  if (kamonSvg) {
    tl.fromTo(
      kamonSvg,
      { opacity: 0 },
      { opacity: 1, duration: 0.24, ease: 'power2.out', clearProps: 'opacity,transform' },
      climaxSec,
    );
  }

  // 所有者名
  tl.fromTo(
    els.ownerEl,
    { opacity: 0, y: 12 },
    { opacity: 1, y: 0, duration: 0.44, ease: 'power3.out', clearProps: 'transform' },
    climaxSec + 0.08,
  );

  // 納刀の一閃
  const cutAt = climaxSec + 0.16;
  if (!mobile) {
    tl.set(
      els.meiCutEl,
      { xPercent: -50, yPercent: 0, scaleX: 1, scaleY: 0, opacity: 0, transformOrigin: 'center top' },
      cutAt,
    )
      .to(els.meiCutEl, { scaleY: 1, opacity: 1, duration: 0.16, ease: 'expo.out' }, cutAt)
      .set(els.meiCutEl, { transformOrigin: 'center bottom' }, cutAt + 0.16)
      .to(els.meiCutEl, { scaleY: 0, opacity: 0, duration: 0.22, ease: 'expo.in' }, cutAt + 0.16);
  } else {
    tl.set(
      els.meiCutEl,
      { xPercent: 0, yPercent: -50, scaleY: 1, scaleX: 0, opacity: 0, transformOrigin: 'left center' },
      cutAt,
    )
      .to(els.meiCutEl, { scaleX: 1, opacity: 1, duration: 0.16, ease: 'expo.out' }, cutAt)
      .set(els.meiCutEl, { transformOrigin: 'right center' }, cutAt + 0.16)
      .to(els.meiCutEl, { scaleX: 0, opacity: 0, duration: 0.22, ease: 'expo.in' }, cutAt + 0.16);
  }

  // 銘の顕現(一文字ずつざざっと)
  if (nameSpans.length > 0) {
    const charFrom = mobile
      ? { opacity: 0, x: -16, y: -5, scale: 1.16, filter: 'blur(5px)' }
      : { opacity: 0, y: -18, x: 5, scale: 1.18, filter: 'blur(5px)' };
    tl.fromTo(
      nameSpans,
      charFrom,
      {
        opacity: 1,
        x: 0,
        y: 0,
        scale: 1,
        filter: 'blur(0px)',
        duration: 0.36,
        stagger: 0.045,
        ease: 'back.out(1.7)',
        clearProps: 'transform,filter',
      },
      climaxSec + 0.22,
    );
  }

  // 箔押し一閃 → 完了後に3Dチルト＆追従を解放
  tl.fromTo(
    els.shineEl,
    { opacity: 0, xPercent: -135, rotation: 0 },
    { opacity: 0.95, xPercent: 0, duration: 0.3, ease: 'power2.in' },
    climaxSec + 0.28,
  ).to(
    els.shineEl,
    { opacity: 0, xPercent: 135, duration: 0.42, ease: 'power2.out', onComplete: opts.onFoilReady },
    climaxSec + 0.58,
  );

  // 落款の捺印 + 朱波紋
  tl.fromTo(
    els.sealEl,
    { opacity: 0, scale: 2.7, rotation: -22 },
    { opacity: 1, scale: 0.84, rotation: 2, duration: 0.14, ease: 'power4.in' },
    climaxSec + 0.48,
  )
    .to(
      els.sealEl,
      { scale: 1, rotation: -3, duration: 0.24, ease: 'back.out(2.8)' },
      climaxSec + 0.62,
    )
    .fromTo(
      els.sealRingEl,
      { opacity: 0.85, scale: 0.72 },
      { opacity: 0, scale: 1.58, duration: 0.42, ease: 'expo.out' },
      climaxSec + 0.62,
    );

  // 紋籍メタ・操作ボタン群
  tl.fromTo(
    els.metaEl,
    { opacity: 0, y: 10 },
    { opacity: 1, y: 0, duration: 0.42, ease: 'power3.out', clearProps: 'transform' },
    climaxSec + 0.64,
  ).fromTo(
    els.actionButtons,
    { opacity: 0, y: 14, scale: 0.94 },
    {
      opacity: 1,
      y: 0,
      scale: 1,
      duration: 0.42,
      stagger: 0.065,
      ease: 'back.out(1.6)',
      clearProps: 'transform',
    },
    climaxSec + 0.68,
  );

  return {
    kill(): void {
      tl.kill();
      els.burstLinesEl.replaceChildren();
      gsap.set(
        [els.incantEl, els.bloom, els.shockEl, els.shockOuterEl, els.sealRingEl, els.shineEl],
        { opacity: 0, clearProps: 'transform,filter' },
      );
      gsap.set(els.meiCutEl, { opacity: 0, clearProps: 'transform,transformOrigin' });
    },
  };
}

/** 完成後の紋場 3D チルト・結界環パララックス・箔押し追従・タップ光沢 */
export function createStageInteractive(
  frame: HTMLElement,
  stageRing: SVGSVGElement,
  shineEl: HTMLElement,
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

/** 流体調律パネルの開閉アニメーション制御 */
export function setupFluidPanelMotion(
  panel: HTMLElement,
  toggleBtn: HTMLButtonElement,
  closeBtn: HTMLButtonElement,
): { setOpen(open: boolean, instant?: boolean): void; isOpen(): boolean } {
  let openState = false;

  const applyOpen = (open: boolean, instant = false): void => {
    openState = open;
    panel.classList.toggle('is-open', open);
    panel.setAttribute('aria-hidden', String(!open));
    toggleBtn.setAttribute('aria-expanded', String(open));
    gsap.killTweensOf(panel);

    const mobile = window.matchMedia('(max-width: 720px)').matches;
    if (instant || reducedMotion()) {
      gsap.set(panel, {
        x: 0,
        y: 0,
        opacity: open ? 1 : 0,
        pointerEvents: open ? 'auto' : 'none',
      });
      return;
    }

    if (open) {
      gsap.set(panel, { pointerEvents: 'auto' });
      gsap.fromTo(
        panel,
        mobile ? { y: 20, x: 0, opacity: 0 } : { x: 24, y: 0, opacity: 0 },
        { x: 0, y: 0, opacity: 1, duration: 0.38, ease: 'power3.out', clearProps: 'transform' },
      );
    } else {
      gsap.to(panel, {
        x: mobile ? 0 : 22,
        y: mobile ? 18 : 0,
        opacity: 0,
        duration: 0.24,
        ease: 'power2.in',
        onComplete: () => {
          if (!openState) {
            gsap.set(panel, { pointerEvents: 'none' });
          }
        },
      });
    }
  };

  toggleBtn.addEventListener('click', () => applyOpen(!openState));
  closeBtn.addEventListener('click', () => applyOpen(false));

  return {
    setOpen(open: boolean, instant = false): void {
      applyOpen(open, instant);
    },
    isOpen(): boolean {
      return openState;
    },
  };
}
