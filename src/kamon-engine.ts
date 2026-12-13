import { ELEMENTS, type MotifId } from './elements';
import type { CoreId, FrameId, KamonParams } from './params';

/**
 * 12種モチーフ × 8種外郭 × 6種中心核 × 剣添え・二重重ね・陰陽の家紋SVG生成エンジン。
 * viewBox="-120 -120 240 240" の純粋ベクターSVGと輪郭サンプル点・伝統紋名を生成する。
 */

export interface SamplePoint {
  x: number;
  y: number;
  nx: number;
  ny: number;
}

export interface KamonRenderColors {
  ink: string;
  stroke?: string;
  paper?: string;
  solidBg?: boolean;
  guideStroke?: string;
  guideAccent?: string;
}

export interface GeneratedKamon {
  innerMarkup: string;
  guideMarkup: string;
  pureSvgString: string;
  samplePoints: SamplePoint[];
  crestName: string;
  reading: string;
  motifName: string;
  frameName: string;
  originStory: string;
}

interface Point2D {
  x: number;
  y: number;
}

interface BuildCtx {
  isOutline: boolean;
  fillCol: string;
  strokeCol: string;
  innerCutCol: string;
  sw: number;
  doubleLayer: boolean;
}

const PI = Math.PI;
const DEG2RAD = PI / 180;
const SVG_NS = 'http://www.w3.org/2000/svg';

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return v < min ? min : v > max ? max : v;
}

function fmt(v: number): string {
  const n = Number.isFinite(v) ? v : 0;
  return (Math.abs(n) < 0.004 ? 0 : n).toFixed(2);
}

function escAttr(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

// 12時方向 (0, -r) を 0度として時計回り正
function polar(r: number, deg: number): Point2D {
  const rad = deg * DEG2RAD;
  return { x: r * Math.sin(rad), y: -r * Math.cos(rad) };
}

function pt(x: number, y: number): string {
  return `${fmt(x)} ${fmt(y)}`;
}

function normalizeVec(x: number, y: number): { nx: number; ny: number } {
  const len = Math.hypot(x, y);
  if (!Number.isFinite(len) || len < 1e-6) {
    return { nx: 0, ny: -1 };
  }
  return { nx: x / len, ny: y / len };
}

function rotatePoint(p: Point2D, deg: number): Point2D {
  const rad = deg * DEG2RAD;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return { x: p.x * c - p.y * s, y: p.x * s + p.y * c };
}

function circleSubpath(cx: number, cy: number, r: number, ccw: boolean): string {
  const y0 = cy - r;
  const y1 = cy + r;
  const sweep = ccw ? 0 : 1;
  return `M ${pt(cx, y0)} A ${fmt(r)} ${fmt(r)} 0 0 ${sweep} ${pt(cx, y1)} A ${fmt(r)} ${fmt(r)} 0 0 ${sweep} ${pt(cx, y0)} Z`;
}

function polyPath(pts: Point2D[], ccw: boolean): string {
  const list = ccw ? pts.slice().reverse() : pts;
  if (!list.length) return '';
  let d = `M ${pt(list[0].x, list[0].y)}`;
  for (let i = 1; i < list.length; i++) {
    d += ` L ${pt(list[i].x, list[i].y)}`;
  }
  return d + ' Z';
}

function regularPolygonPts(sides: number, r: number, startDeg: number): Point2D[] {
  const n = Math.max(3, Math.round(sides));
  const out: Point2D[] = [];
  for (let i = 0; i < n; i++) {
    out.push(polar(r, startDeg + (360 * i) / n));
  }
  return out;
}

function circleIntersections(
  c1x: number,
  c1y: number,
  r1: number,
  c2x: number,
  c2y: number,
  r2: number,
): [Point2D, Point2D] | null {
  const dx = c2x - c1x;
  const dy = c2y - c1y;
  const d = Math.hypot(dx, dy);
  if (!Number.isFinite(d) || d < 1e-5 || d > r1 + r2 - 1e-4 || d < Math.abs(r1 - r2) + 1e-4) {
    return null;
  }
  const a = (r1 * r1 - r2 * r2 + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, r1 * r1 - a * a));
  const px = c1x + (a * dx) / d;
  const py = c1y + (a * dy) / d;
  const rx = (-dy * h) / d;
  const ry = (dx * h) / d;
  return [
    { x: px + rx, y: py + ry },
    { x: px - rx, y: py - ry },
  ];
}

function angleFromOrigin(p: Point2D): number {
  let deg = Math.atan2(p.x, -p.y) / DEG2RAD;
  if (deg < 0) deg += 360;
  return deg;
}

function shapeAttrs(
  ctx: BuildCtx,
  opts?: { strokeWidth?: number; evenOdd?: boolean; forceSolid?: boolean },
): string {
  const o = opts ?? {};
  const sw = clamp(o.strokeWidth ?? ctx.sw, 0.7, 16);
  if (ctx.isOutline && !o.forceSolid) {
    return `fill="none" stroke="${escAttr(ctx.strokeCol)}" stroke-width="${fmt(sw)}" stroke-linejoin="round" stroke-linecap="round"`;
  }
  const rule = o.evenOdd ? ' fill-rule="evenodd"' : '';
  return `fill="${escAttr(ctx.fillCol)}"${rule}`;
}

function strokeAttrs(col: string, sw: number, extra?: string): string {
  return `fill="none" stroke="${escAttr(col)}" stroke-width="${fmt(clamp(sw, 0.5, 18))}" stroke-linejoin="round" stroke-linecap="round"${extra ? ' ' + extra : ''}`;
}

/* ---------------- 外郭 (8種) ---------------- */

interface RawSample {
  x: number;
  y: number;
  nx: number;
  ny: number;
}

function buildFrame(
  frameId: FrameId,
  ctx: BuildCtx,
): { markup: string; motifFit: number; samples: RawSample[] } {
  const samples: RawSample[] = [];
  let markup = '';

  if (frameId === 'none') {
    return { markup: '', motifFit: 1.14, samples };
  }

  const sw = ctx.sw;
  const rOut = 92;

  if (frameId === 'maru') {
    const thick = clamp(7.5 + sw * 0.85, 8.2, 12.8);
    const rIn = rOut - thick;
    if (ctx.isOutline) {
      const lineSw = sw * 0.78;
      markup += `<circle cx="0" cy="0" r="${fmt(rOut)}" ${strokeAttrs(ctx.strokeCol, lineSw)}/>`;
      markup += `<circle cx="0" cy="0" r="${fmt(rIn)}" ${strokeAttrs(ctx.strokeCol, lineSw)}/>`;
      if (ctx.doubleLayer) {
        markup += `<circle cx="0" cy="0" r="${fmt(rIn - 3.6)}" ${strokeAttrs(ctx.strokeCol, lineSw * 0.52, 'opacity="0.7"')}/>`;
      }
    } else {
      const d = circleSubpath(0, 0, rOut, false) + ' ' + circleSubpath(0, 0, rIn, true);
      markup += `<path d="${d}" ${shapeAttrs(ctx, { evenOdd: true })}/>`;
      if (ctx.doubleLayer) {
        markup += `<circle cx="0" cy="0" r="${fmt(rIn - 3.8)}" ${strokeAttrs(ctx.strokeCol, Math.max(1.1, sw * 0.45), 'opacity="0.82"')}/>`;
      }
    }
    for (let i = 0; i < 16; i++) {
      const p = polar(rOut, (360 * i) / 16);
      const n = normalizeVec(p.x, p.y);
      samples.push({ x: p.x, y: p.y, nx: n.nx, ny: n.ny });
    }
    return { markup, motifFit: 1.0, samples };
  }

  if (frameId === 'double_maru') {
    const tOut = clamp(5.0 + sw * 0.55, 5.4, 8.2);
    const tIn = clamp(2.0 + sw * 0.35, 2.2, 4.0);
    const rOutIn = rOut - tOut;
    const rSecond = rOutIn - 5.2;
    const rSecondIn = rSecond - tIn;
    if (ctx.isOutline) {
      const lsw = sw * 0.72;
      markup += `<circle cx="0" cy="0" r="${fmt(rOut)}" ${strokeAttrs(ctx.strokeCol, lsw)}/>`;
      markup += `<circle cx="0" cy="0" r="${fmt(rOutIn)}" ${strokeAttrs(ctx.strokeCol, lsw)}/>`;
      markup += `<circle cx="0" cy="0" r="${fmt((rSecond + rSecondIn) * 0.5)}" ${strokeAttrs(ctx.strokeCol, lsw * 0.88)}/>`;
    } else {
      const d1 = circleSubpath(0, 0, rOut, false) + ' ' + circleSubpath(0, 0, rOutIn, true);
      const d2 = circleSubpath(0, 0, rSecond, false) + ' ' + circleSubpath(0, 0, rSecondIn, true);
      markup += `<path d="${d1}" ${shapeAttrs(ctx, { evenOdd: true })}/>`;
      markup += `<path d="${d2}" ${shapeAttrs(ctx, { evenOdd: true })}/>`;
    }
    for (let i = 0; i < 16; i++) {
      const p = polar(rOut, (360 * i) / 16);
      const n = normalizeVec(p.x, p.y);
      samples.push({ x: p.x, y: p.y, nx: n.nx, ny: n.ny });
    }
    return { markup, motifFit: 0.94, samples };
  }

  if (frameId === 'sumikiri') {
    const aOut = 80;
    const bOut = 46;
    const thick = clamp(8.0 + sw * 0.85, 8.5, 13.0);
    const aIn = aOut - thick;
    const bIn = bOut - thick * (Math.SQRT2 - 1);

    const outerPts: Point2D[] = [
      { x: -bOut, y: -aOut }, { x: bOut, y: -aOut },
      { x: aOut, y: -bOut }, { x: aOut, y: bOut },
      { x: bOut, y: aOut }, { x: -bOut, y: aOut },
      { x: -aOut, y: bOut }, { x: -aOut, y: -bOut },
    ];
    const innerPts: Point2D[] = [
      { x: -bIn, y: -aIn }, { x: bIn, y: -aIn },
      { x: aIn, y: -bIn }, { x: aIn, y: bIn },
      { x: bIn, y: aIn }, { x: -bIn, y: aIn },
      { x: -aIn, y: bIn }, { x: -aIn, y: -bIn },
    ];

    if (ctx.isOutline) {
      const lsw = sw * 0.78;
      markup += `<path d="${polyPath(outerPts, false)}" ${strokeAttrs(ctx.strokeCol, lsw)}/>`;
      markup += `<path d="${polyPath(innerPts, false)}" ${strokeAttrs(ctx.strokeCol, lsw)}/>`;
    } else {
      const d = polyPath(outerPts, false) + ' ' + polyPath(innerPts, true);
      markup += `<path d="${d}" ${shapeAttrs(ctx, { evenOdd: true })}/>`;
    }
    if (ctx.doubleLayer) {
      const aD = aIn - 3.6;
      const bD = bIn - 3.6 * (Math.SQRT2 - 1);
      const dPts: Point2D[] = [
        { x: -bD, y: -aD }, { x: bD, y: -aD },
        { x: aD, y: -bD }, { x: aD, y: bD },
        { x: bD, y: aD }, { x: -bD, y: aD },
        { x: -aD, y: bD }, { x: -aD, y: -bD },
      ];
      markup += `<path d="${polyPath(dPts, false)}" ${strokeAttrs(ctx.strokeCol, Math.max(1.0, sw * 0.44), 'opacity="0.78"')}/>`;
    }

    for (let i = 0; i < 8; i++) {
      const p1 = outerPts[i];
      const p2 = outerPts[(i + 1) % 8];
      const n1 = normalizeVec(p1.x, p1.y);
      samples.push({ x: p1.x, y: p1.y, nx: n1.nx, ny: n1.ny });
      const mx = (p1.x + p2.x) * 0.5;
      const my = (p1.y + p2.y) * 0.5;
      const nm = normalizeVec(-(p2.y - p1.y), p2.x - p1.x);
      const dot = nm.nx * mx + nm.ny * my;
      samples.push({ x: mx, y: my, nx: dot >= 0 ? nm.nx : -nm.nx, ny: dot >= 0 ? nm.ny : -nm.ny });
    }
    return { markup, motifFit: 0.96, samples };
  }

  if (frameId === 'hishi') {
    const rxOut = 98;
    const ryOut = 80;
    const thick = clamp(8.5 + sw * 0.9, 9.0, 13.5);
    const rxIn = rxOut - thick * 1.25;
    const ryIn = ryOut - thick * 1.05;

    const outerPts: Point2D[] = [
      { x: 0, y: -ryOut },
      { x: rxOut, y: 0 },
      { x: 0, y: ryOut },
      { x: -rxOut, y: 0 },
    ];
    const innerPts: Point2D[] = [
      { x: 0, y: -ryIn },
      { x: rxIn, y: 0 },
      { x: 0, y: ryIn },
      { x: -rxIn, y: 0 },
    ];

    if (ctx.isOutline) {
      const lsw = sw * 0.78;
      markup += `<path d="${polyPath(outerPts, false)}" ${strokeAttrs(ctx.strokeCol, lsw)}/>`;
      markup += `<path d="${polyPath(innerPts, false)}" ${strokeAttrs(ctx.strokeCol, lsw)}/>`;
    } else {
      const d = polyPath(outerPts, false) + ' ' + polyPath(innerPts, true);
      markup += `<path d="${d}" ${shapeAttrs(ctx, { evenOdd: true })}/>`;
    }
    if (ctx.doubleLayer) {
      const dPts: Point2D[] = [
        { x: 0, y: -(ryIn - 4.2) },
        { x: rxIn - 5.0, y: 0 },
        { x: 0, y: ryIn - 4.2 },
        { x: -(rxIn - 5.0), y: 0 },
      ];
      markup += `<path d="${polyPath(dPts, false)}" ${strokeAttrs(ctx.strokeCol, Math.max(1.0, sw * 0.44), 'opacity="0.78"')}/>`;
    }

    for (let i = 0; i < 4; i++) {
      const p1 = outerPts[i];
      const p2 = outerPts[(i + 1) % 4];
      const nv = normalizeVec(p1.x, p1.y);
      samples.push({ x: p1.x, y: p1.y, nx: nv.nx, ny: nv.ny });
      for (let k = 1; k <= 3; k++) {
        const t = k / 4;
        const x = p1.x + (p2.x - p1.x) * t;
        const y = p1.y + (p2.y - p1.y) * t;
        const edgeNormal = normalizeVec(-(p2.y - p1.y), p2.x - p1.x);
        const dot = edgeNormal.nx * x + edgeNormal.ny * y;
        samples.push({
          x,
          y,
          nx: dot >= 0 ? edgeNormal.nx : -edgeNormal.nx,
          ny: dot >= 0 ? edgeNormal.ny : -edgeNormal.ny,
        });
      }
    }
    return { markup, motifFit: 0.8, samples };
  }

  if (frameId === 'yukiwa') {
    const thick = clamp(7.2 + sw * 0.75, 7.6, 11.4);
    const rc = 91;
    const rbOut = 14.5;
    const rbIn = rbOut + thick;
    const rInCircle = rOut - thick;

    const buildYukiwaLoop = (rMain: number, rBite: number, ccw: boolean): string => {
      const segs: { pEntry: Point2D; pExit: Point2D }[] = [];
      for (let i = 0; i < 6; i++) {
        const c = polar(rc, 30 + i * 60);
        const hits = circleIntersections(0, 0, rMain, c.x, c.y, rBite);
        if (!hits) continue;
        const a0 = angleFromOrigin(hits[0]);
        const a1 = angleFromOrigin(hits[1]);
        const diff = (a1 - a0 + 360) % 360;
        segs.push({
          pEntry: diff < 180 ? hits[0] : hits[1],
          pExit: diff < 180 ? hits[1] : hits[0],
        });
      }
      if (segs.length !== 6) return circleSubpath(0, 0, rMain, ccw);
      if (!ccw) {
        let d = `M ${pt(segs[0].pExit.x, segs[0].pExit.y)}`;
        for (let i = 0; i < 6; i++) {
          const next = segs[(i + 1) % 6];
          d += ` A ${fmt(rMain)} ${fmt(rMain)} 0 0 1 ${pt(next.pEntry.x, next.pEntry.y)}`;
          d += ` A ${fmt(rBite)} ${fmt(rBite)} 0 0 0 ${pt(next.pExit.x, next.pExit.y)}`;
        }
        return d + ' Z';
      }
      let d = `M ${pt(segs[0].pExit.x, segs[0].pExit.y)}`;
      for (let i = 5; i >= 0; i--) {
        const cur = segs[i];
        const nextEntry = segs[(i + 1) % 6].pEntry;
        d += ` A ${fmt(rBite)} ${fmt(rBite)} 0 0 1 ${pt(nextEntry.x, nextEntry.y)}`;
        d += ` A ${fmt(rMain)} ${fmt(rMain)} 0 0 0 ${pt(cur.pExit.x, cur.pExit.y)}`;
      }
      return d + ' Z';
    };

    const outerD = buildYukiwaLoop(rOut, rbOut, false);
    const innerD = buildYukiwaLoop(rInCircle, rbIn, true);
    if (ctx.isOutline) {
      const lsw = sw * 0.78;
      markup += `<path d="${outerD}" ${strokeAttrs(ctx.strokeCol, lsw)}/>`;
      markup += `<path d="${innerD}" ${strokeAttrs(ctx.strokeCol, lsw)}/>`;
    } else {
      markup += `<path d="${outerD} ${innerD}" ${shapeAttrs(ctx, { evenOdd: true })}/>`;
    }
    if (ctx.doubleLayer) {
      const midD = buildYukiwaLoop(rInCircle - 3.4, rbIn + 3.4, false);
      markup += `<path d="${midD}" ${strokeAttrs(ctx.strokeCol, Math.max(1.0, sw * 0.42), 'opacity="0.72"')}/>`;
    }

    for (let i = 0; i < 6; i++) {
      const degLobe = i * 60;
      const pLobe = polar(rOut, degLobe);
      const nLobe = normalizeVec(pLobe.x, pLobe.y);
      samples.push({ x: pLobe.x, y: pLobe.y, nx: nLobe.nx, ny: nLobe.ny });

      const pFlank = polar(rOut, degLobe + 18);
      const nFlank = normalizeVec(pFlank.x, pFlank.y);
      samples.push({ x: pFlank.x, y: pFlank.y, nx: nFlank.nx, ny: nFlank.ny });

      const pBite = polar(rc - rbOut, degLobe + 30);
      const nBite = normalizeVec(pBite.x, pBite.y);
      samples.push({ x: pBite.x, y: pBite.y, nx: nBite.nx, ny: nBite.ny });
    }
    return { markup, motifFit: 0.86, samples: samples.slice(0, 16) };
  }

  if (frameId === 'mokko') {
    const offset = 32;
    const rLobeOut = 60;
    const thick = clamp(8.2 + sw * 0.85, 8.8, 12.6);
    const rLobeIn = rLobeOut - thick;

    const buildMokkoLoop = (rLobe: number, ccw: boolean): string => {
      const centers = [0, 90, 180, 270].map((d) => polar(offset, d));
      const valleys: Point2D[] = [];
      for (let i = 0; i < 4; i++) {
        const cA = centers[i];
        const cB = centers[(i + 1) % 4];
        const hits = circleIntersections(cA.x, cA.y, rLobe, cB.x, cB.y, rLobe);
        if (!hits) continue;
        const d0 = Math.hypot(hits[0].x, hits[0].y);
        const d1 = Math.hypot(hits[1].x, hits[1].y);
        valleys.push(d0 >= d1 ? hits[0] : hits[1]);
      }
      if (valleys.length !== 4) return circleSubpath(0, 0, rLobe + offset, ccw);
      if (!ccw) {
        let d = `M ${pt(valleys[3].x, valleys[3].y)}`;
        for (let i = 0; i < 4; i++) {
          d += ` A ${fmt(rLobe)} ${fmt(rLobe)} 0 0 1 ${pt(valleys[i].x, valleys[i].y)}`;
        }
        return d + ' Z';
      }
      let d = `M ${pt(valleys[3].x, valleys[3].y)}`;
      for (let i = 3; i >= 0; i--) {
        const prev = valleys[(i + 3) % 4];
        d += ` A ${fmt(rLobe)} ${fmt(rLobe)} 0 0 0 ${pt(prev.x, prev.y)}`;
      }
      return d + ' Z';
    };

    const outerD = buildMokkoLoop(rLobeOut, false);
    const innerD = buildMokkoLoop(rLobeIn, true);
    if (ctx.isOutline) {
      const lsw = sw * 0.78;
      markup += `<path d="${outerD}" ${strokeAttrs(ctx.strokeCol, lsw)}/>`;
      markup += `<path d="${innerD}" ${strokeAttrs(ctx.strokeCol, lsw)}/>`;
    } else {
      markup += `<path d="${outerD} ${innerD}" ${shapeAttrs(ctx, { evenOdd: true })}/>`;
    }
    if (ctx.doubleLayer) {
      const midD = buildMokkoLoop(rLobeIn - 3.6, false);
      markup += `<path d="${midD}" ${strokeAttrs(ctx.strokeCol, Math.max(1.0, sw * 0.44), 'opacity="0.76"')}/>`;
    }

    for (let i = 0; i < 4; i++) {
      const c = polar(offset, i * 90);
      for (let k = -1; k <= 2; k++) {
        const a = i * 90 + k * 22;
        const p: Point2D = {
          x: c.x + rLobeOut * Math.sin(a * DEG2RAD),
          y: c.y - rLobeOut * Math.cos(a * DEG2RAD),
        };
        const n = normalizeVec(p.x - c.x, p.y - c.y);
        samples.push({ x: p.x, y: p.y, nx: n.nx, ny: n.ny });
      }
    }
    return { markup, motifFit: 0.86, samples: samples.slice(0, 16) };
  }

  // hakkaku (八角)
  const thick = clamp(8.2 + sw * 0.85, 8.8, 12.8);
  const rIn = rOut - thick;
  const outerPts = regularPolygonPts(8, rOut, 22.5);
  const innerPts = regularPolygonPts(8, rIn, 22.5);

  if (ctx.isOutline) {
    const lsw = sw * 0.78;
    markup += `<path d="${polyPath(outerPts, false)}" ${strokeAttrs(ctx.strokeCol, lsw)}/>`;
    markup += `<path d="${polyPath(innerPts, false)}" ${strokeAttrs(ctx.strokeCol, lsw)}/>`;
  } else {
    markup += `<path d="${polyPath(outerPts, false)} ${polyPath(innerPts, true)}" ${shapeAttrs(ctx, { evenOdd: true })}/>`;
  }
  if (ctx.doubleLayer) {
    const dPts = regularPolygonPts(8, rIn - 3.8, 22.5);
    markup += `<path d="${polyPath(dPts, false)}" ${strokeAttrs(ctx.strokeCol, Math.max(1.0, sw * 0.44), 'opacity="0.76"')}/>`;
  }

  for (let i = 0; i < 8; i++) {
    const p1 = outerPts[i];
    const p2 = outerPts[(i + 1) % 8];
    const nv = normalizeVec(p1.x, p1.y);
    samples.push({ x: p1.x, y: p1.y, nx: nv.nx, ny: nv.ny });
    const mx = (p1.x + p2.x) * 0.5;
    const my = (p1.y + p2.y) * 0.5;
    const nm = normalizeVec(mx, my);
    samples.push({ x: mx, y: my, nx: nm.nx, ny: nm.ny });
  }
  return { markup, motifFit: 0.94, samples };
}

/* ---------------- 剣 (Sword Accents) ---------------- */

function buildSwords(sym: number, R: number, hasCore: boolean, ctx: BuildCtx): string {
  const count = sym === 2 ? 2 : clamp(Math.round(sym), 3, 8);
  const offset = sym === 2 ? 0 : 180 / count;
  const step = 360 / count;
  const rBase = hasCore ? 19.5 : 13.0;
  const rShoulder = R * 0.64;
  const rTip = R * 1.01;
  const halfW = clamp(R * (count <= 4 ? 0.115 : 0.085), 4.2, 8.2);
  const gap = 0.72;

  let markup = '';
  for (let i = 0; i < count; i++) {
    const ang = offset + i * step;
    if (ctx.isOutline) {
      const dOutline = `M ${pt(0, -rBase)} L ${pt(halfW, -rShoulder)} L ${pt(0, -rTip)} L ${pt(-halfW, -rShoulder)} Z`;
      const dRidge = `M ${pt(0, -rBase - 1.5)} L ${pt(0, -rTip + 2)}`;
      markup += `<g transform="rotate(${fmt(ang)})">`;
      markup += `<path d="${dOutline}" ${strokeAttrs(ctx.strokeCol, ctx.sw * 0.78)}/>`;
      markup += `<path d="${dRidge}" ${strokeAttrs(ctx.strokeCol, ctx.sw * 0.52)}/>`;
      markup += `</g>`;
    } else {
      const dLeft = `M ${pt(-gap, -rBase)} L ${pt(-halfW, -rShoulder)} L ${pt(-gap * 0.5, -rTip + 1.4)} L ${pt(-gap, -rBase)} Z`;
      const dRight = `M ${pt(gap, -rBase)} L ${pt(gap * 0.5, -rTip + 1.4)} L ${pt(halfW, -rShoulder)} Z`;
      markup += `<g transform="rotate(${fmt(ang)})">`;
      markup += `<path d="${dLeft}" ${shapeAttrs(ctx)}/>`;
      markup += `<path d="${dRight}" ${shapeAttrs(ctx)}/>`;
      markup += `</g>`;
    }
  }
  return markup;
}

/* ---------------- 中心核 (6種) ---------------- */

function buildCore(coreId: CoreId, motifFit: number, sym: number, ctx: BuildCtx): string {
  if (coreId === 'none') return '';
  const s = clamp(motifFit, 0.78, 1.15);
  const rC = 14.5 * s;
  let markup = '';

  if (coreId === 'hoshi') {
    const pts: Point2D[] = [];
    for (let i = 0; i < 16; i++) {
      const r = i % 2 === 0 ? rC : rC * 0.44;
      pts.push(polar(r, i * 22.5));
    }
    if (ctx.isOutline) {
      markup += `<path d="${polyPath(pts, false)}" ${strokeAttrs(ctx.strokeCol, ctx.sw * 0.72)}/>`;
      markup += `<circle cx="0" cy="0" r="${fmt(rC * 0.22)}" fill="${escAttr(ctx.fillCol)}"/>`;
    } else {
      const hole = circleSubpath(0, 0, rC * 0.23, true);
      markup += `<path d="${polyPath(pts, false)} ${hole}" ${shapeAttrs(ctx, { evenOdd: true })}/>`;
      markup += `<circle cx="0" cy="0" r="${fmt(rC * 0.11)}" ${shapeAttrs(ctx)}/>`;
    }
    return markup;
  }

  if (coreId === 'hanabishi') {
    const rPet = rC * 1.04;
    const rGap = rC * 0.24;
    const halfW = rC * 0.34;
    for (let i = 0; i < 4; i++) {
      const ang = i * 90;
      const d = `M ${pt(0, -rGap)} L ${pt(halfW, -(rGap + rPet) * 0.52)} L ${pt(0, -rPet)} L ${pt(-halfW, -(rGap + rPet) * 0.52)} Z`;
      markup += `<path d="${d}" transform="rotate(${fmt(ang)})" ${shapeAttrs(ctx, { strokeWidth: ctx.sw * 0.68 })}/>`;
    }
    markup += `<circle cx="0" cy="0" r="${fmt(rC * 0.14)}" ${shapeAttrs(ctx, { strokeWidth: ctx.sw * 0.65 })}/>`;
    return markup;
  }

  if (coreId === 'kotomoe') {
    const rRing = rC * 0.96;
    const d = rRing * 0.44;
    const rh = rRing * 0.28;
    const aNeck = 138 * DEG2RAD;
    const aCrown = 24 * DEG2RAD;
    const pNeck: Point2D = { x: rh * Math.sin(aNeck), y: -d - rh * Math.cos(aNeck) };
    const pCrown: Point2D = { x: rh * Math.sin(aCrown), y: -d - rh * Math.cos(aCrown) };
    const pJoin = polar(rRing, 42);
    const pTail = polar(rRing * 0.96, 108);
    const pInnerMid = polar(rRing * 0.72, 72);
    const cCrownHead: Point2D = {
      x: pCrown.x + rh * 0.68 * Math.cos(aCrown),
      y: pCrown.y + rh * 0.68 * Math.sin(aCrown),
    };
    const cCrownOut = polar(rRing * 0.92, 18);
    const pathD =
      `M ${pt(pNeck.x, pNeck.y)} ` +
      `A ${fmt(rh)} ${fmt(rh)} 0 1 1 ${pt(pCrown.x, pCrown.y)} ` +
      `C ${pt(cCrownHead.x, cCrownHead.y)} ${pt(cCrownOut.x, cCrownOut.y)} ${pt(pJoin.x, pJoin.y)} ` +
      `A ${fmt(rRing)} ${fmt(rRing)} 0 0 1 ${pt(pTail.x, pTail.y)} ` +
      `Q ${pt(pInnerMid.x, pInnerMid.y)} ${pt(pNeck.x, pNeck.y)} Z`;
    for (let i = 0; i < 3; i++) {
      markup += `<path d="${pathD}" transform="rotate(${fmt(i * 120)})" ${shapeAttrs(ctx, { strokeWidth: ctx.sw * 0.62 })}/>`;
    }
    if (ctx.isOutline) {
      markup += `<circle cx="0" cy="0" r="${fmt(rRing + 1.2)}" ${strokeAttrs(ctx.strokeCol, ctx.sw * 0.55, 'opacity="0.75"')}/>`;
    }
    return markup;
  }

  if (coreId === 'ken') {
    const kCount = sym === 2 ? 4 : clamp(Math.round(sym), 4, 8);
    const r0 = rC * 0.24;
    const r1 = rC * 1.05;
    const w = rC * 0.24;
    for (let i = 0; i < kCount; i++) {
      const ang = (360 * i) / kCount;
      const d = `M ${pt(0, -r0)} L ${pt(w, -(r0 + r1) * 0.54)} L ${pt(0, -r1)} L ${pt(-w, -(r0 + r1) * 0.54)} Z`;
      markup += `<path d="${d}" transform="rotate(${fmt(ang)})" ${shapeAttrs(ctx, { strokeWidth: ctx.sw * 0.65 })}/>`;
    }
    markup += `<circle cx="0" cy="0" r="${fmt(rC * 0.15)}" ${shapeAttrs(ctx, { strokeWidth: ctx.sw * 0.6 })}/>`;
    return markup;
  }

  // kikusin (菊芯)
  const petals = 12;
  const rDot = rC * 0.38;
  const rRingIn = rC * 0.52;
  const rRingOut = rC * 0.98;
  let petalPath = '';
  for (let i = 0; i < petals; i++) {
    const a0 = (360 * i) / petals;
    const a1 = a0 + 360 / petals;
    const aMid = (a0 + a1) * 0.5;
    const p0 = polar(rRingIn, a0 + 3);
    const p1 = polar(rRingOut * 0.88, a0 + 5);
    const pTip = polar(rRingOut, aMid);
    const p2 = polar(rRingOut * 0.88, a1 - 5);
    const p3 = polar(rRingIn, a1 - 3);
    petalPath += `M ${pt(p0.x, p0.y)} L ${pt(p1.x, p1.y)} Q ${pt(pTip.x * 1.06, pTip.y * 1.06)} ${pt(p2.x, p2.y)} L ${pt(p3.x, p3.y)} Z `;
  }
  if (ctx.isOutline) {
    markup += `<circle cx="0" cy="0" r="${fmt(rDot)}" ${strokeAttrs(ctx.strokeCol, ctx.sw * 0.7)}/>`;
    markup += `<path d="${petalPath.trim()}" ${strokeAttrs(ctx.strokeCol, ctx.sw * 0.58)}/>`;
  } else {
    markup += `<circle cx="0" cy="0" r="${fmt(rDot)}" ${shapeAttrs(ctx)}/>`;
    markup += `<path d="${petalPath.trim()}" ${shapeAttrs(ctx)}/>`;
  }
  return markup;
}

/* ---------------- 主紋様 (12種) ---------------- */

function buildMotif(
  params: KamonParams,
  motifFit: number,
  ctx: BuildCtx,
  defsList: string[],
  clipPrefix: string,
): { markup: string; samples: RawSample[]; R: number } {
  const motifId = params.motif;
  const R = 67 * motifFit;
  const hasCore = params.core !== 'none';
  const rHub = hasCore ? 17.5 * clamp(motifFit, 0.82, 1.12) : 6.0;
  const sym = params.symmetry;
  const samples: RawSample[] = [];
  let markup = '';
  let clipSeq = 0;

  // 1. 巴 (tomoe)
  if (motifId === 'tomoe') {
    const n = clamp(Math.round(sym), 2, 8);
    const stepDeg = 360 / n;
    const dHead = R * (hasCore ? (n === 2 ? 0.52 : 0.54) : n === 2 ? 0.4 : n === 3 ? 0.44 : 0.48);
    const maxHead = dHead * Math.sin(PI / n) * 0.82;
    const maxInner = hasCore ? Math.max(4, dHead - (rHub + 2.0)) : R;
    const rh = Math.min(R * (hasCore ? 0.24 : n === 2 ? 0.34 : 0.3), maxHead, maxInner);
    const sweepDeg = stepDeg * (n === 2 ? 0.9 : 0.94);

    for (let i = 0; i < n; i++) {
      const ang = i * stepDeg;
      const hx = 0;
      const hy = -dHead;
      const aNeck = 135 * DEG2RAD;
      const aCrown = 22 * DEG2RAD;
      const pNeck: Point2D = { x: hx + rh * Math.sin(aNeck), y: hy - rh * Math.cos(aNeck) };
      const pCrown: Point2D = { x: hx + rh * Math.sin(aCrown), y: hy - rh * Math.cos(aCrown) };
      const outerJoinDeg = n === 2 ? 46 : 38;
      const pJoin = polar(R, outerJoinDeg);
      const pTail = polar(R * 0.97, sweepDeg);
      const pInnerMid = polar(R * (n === 2 ? 0.68 : 0.72), (outerJoinDeg + sweepDeg) * 0.56);
      const cCrownOut = polar(R * 0.94, outerJoinDeg * 0.52);
      const cCrownHead: Point2D = {
        x: pCrown.x + rh * 0.74 * Math.cos(aCrown),
        y: pCrown.y + rh * 0.74 * Math.sin(aCrown),
      };

      const dComma =
        `M ${pt(pNeck.x, pNeck.y)} ` +
        `A ${fmt(rh)} ${fmt(rh)} 0 1 1 ${pt(pCrown.x, pCrown.y)} ` +
        `C ${pt(cCrownHead.x, cCrownHead.y)} ${pt(cCrownOut.x, cCrownOut.y)} ${pt(pJoin.x, pJoin.y)} ` +
        `A ${fmt(R)} ${fmt(R)} 0 0 1 ${pt(pTail.x, pTail.y)} ` +
        `Q ${pt(pInnerMid.x, pInnerMid.y)} ${pt(pNeck.x, pNeck.y)} Z`;

      markup += `<path d="${dComma}" transform="rotate(${fmt(ang)})" ${shapeAttrs(ctx)}/>`;
      if (ctx.doubleLayer) {
        const pInTail = polar(R * 0.89, sweepDeg * 0.86);
        const pInStart = polar(dHead + rh * 0.35, 16);
        const pInMid = polar(R * 0.86, sweepDeg * 0.45);
        const dAccent = `M ${pt(pInStart.x, pInStart.y)} Q ${pt(pInMid.x, pInMid.y)} ${pt(pInTail.x, pInTail.y)}`;
        markup += `<path d="${dAccent}" transform="rotate(${fmt(ang)})" ${strokeAttrs(ctx.innerCutCol, Math.max(1.0, ctx.sw * 0.46), 'opacity="0.82"')}/>`;
      }

      const sAngles = [0, sweepDeg * 0.38, sweepDeg * 0.72, sweepDeg * 0.96];
      for (let k = 0; k < sAngles.length; k++) {
        const sp = polar(k === 0 ? dHead + rh : R, ang + sAngles[k]);
        const sn = normalizeVec(sp.x, sp.y);
        samples.push({ x: sp.x, y: sp.y, nx: sn.nx, ny: sn.ny });
      }
    }

    if (ctx.doubleLayer) {
      markup += `<circle cx="0" cy="0" r="${fmt(R * 1.03)}" ${strokeAttrs(ctx.strokeCol, Math.max(0.9, ctx.sw * 0.38), 'opacity="0.65"')}/>`;
    }
    return { markup, samples, R };
  }

  // 2. 片喰 (katabami)
  if (motifId === 'katabami') {
    const n = clamp(Math.round(sym), 3, 6);
    const stepDeg = 360 / n;
    const wScale = clamp(3 / n, 0.52, 1.0);
    const rStart = hasCore ? rHub + 1.5 : 8.5;
    const rCleft = R * 0.76;
    const rLobe = R * 1.01;
    const wMax = R * 0.43 * wScale;
    const wShould = R * 0.3 * wScale;

    for (let i = 0; i < n; i++) {
      const ang = i * stepDeg;
      const dLeaf =
        `M ${pt(-R * 0.045 * wScale, -rStart)} ` +
        `C ${pt(-wMax * 0.65, -R * 0.42)} ${pt(-wMax * 1.15, -R * 0.72)} ${pt(-wShould, -rLobe)} ` +
        `C ${pt(-wShould * 0.42, -R * 1.06)} ${pt(-wShould * 0.14, -R * 0.9)} ${pt(0, -rCleft)} ` +
        `C ${pt(wShould * 0.14, -R * 0.9)} ${pt(wShould * 0.42, -R * 1.06)} ${pt(wShould, -rLobe)} ` +
        `C ${pt(wMax * 1.15, -R * 0.72)} ${pt(wMax * 0.65, -R * 0.42)} ${pt(R * 0.045 * wScale, -rStart)} Z`;

      markup += `<path d="${dLeaf}" transform="rotate(${fmt(ang)})" ${shapeAttrs(ctx)}/>`;
      if (ctx.doubleLayer) {
        const dVein = `M ${pt(0, -rStart - 4)} L ${pt(0, -rCleft + 4)}`;
        markup += `<path d="${dVein}" transform="rotate(${fmt(ang)})" ${strokeAttrs(ctx.innerCutCol, Math.max(1.0, ctx.sw * 0.45), 'opacity="0.85"')}/>`;
      }

      const ptsLocal = [
        { p: { x: -wShould, y: -R * 0.97 }, n: { x: -0.5, y: -0.86 } },
        { p: { x: 0, y: -rCleft }, n: { x: 0, y: -1 } },
        { p: { x: wShould, y: -R * 0.97 }, n: { x: 0.5, y: -0.86 } },
        { p: { x: wMax * 0.92, y: -R * 0.66 }, n: { x: 0.92, y: -0.38 } },
      ];
      for (const lp of ptsLocal) {
        const rp = rotatePoint(lp.p, ang);
        const rnPre = rotatePoint(lp.n, ang);
        const rn = normalizeVec(rnPre.x, rnPre.y);
        samples.push({ x: rp.x, y: rp.y, nx: rn.nx, ny: rn.ny });
      }
    }
    return { markup, samples, R };
  }

  // 3. 亀甲 (kikko)
  if (motifId === 'kikko') {
    const rHexOut = R * 1.05;
    const rHexMid = R * 0.8;
    const rHexIn = R * 0.69;
    const rHexIn2 = R * 0.62;
    const outer = regularPolygonPts(6, rHexOut, 0);
    const mid = regularPolygonPts(6, rHexMid, 0);
    const inner1 = regularPolygonPts(6, rHexIn, 0);
    const inner2 = regularPolygonPts(6, rHexIn2, 0);

    if (ctx.isOutline) {
      markup += `<path d="${polyPath(outer, false)}" ${strokeAttrs(ctx.strokeCol, ctx.sw * 0.85)}/>`;
      markup += `<path d="${polyPath(mid, false)}" ${strokeAttrs(ctx.strokeCol, ctx.sw * 0.78)}/>`;
      markup += `<path d="${polyPath(inner1, false)}" ${strokeAttrs(ctx.strokeCol, ctx.sw * 0.62)}/>`;
    } else {
      markup += `<path d="${polyPath(outer, false)} ${polyPath(mid, true)}" ${shapeAttrs(ctx, { evenOdd: true })}/>`;
      markup += `<path d="${polyPath(inner1, false)} ${polyPath(inner2, true)}" ${shapeAttrs(ctx, { evenOdd: true })}/>`;
    }

    if (ctx.doubleLayer) {
      const inner3 = regularPolygonPts(6, rHexIn2 * 0.78, 0);
      markup += `<path d="${polyPath(inner3, false)}" ${strokeAttrs(ctx.strokeCol, Math.max(1.0, ctx.sw * 0.48), 'opacity="0.78"')}/>`;
    }

    if (!hasCore) {
      const rays = clamp(Math.round(sym), 3, 12);
      const rRayOut = rHexIn2 * 0.66;
      for (let i = 0; i < rays; i++) {
        const ang = (360 * i) / rays;
        const dRay = `M ${pt(0, -4)} L ${pt(4.5, -rRayOut * 0.55)} L ${pt(0, -rRayOut)} L ${pt(-4.5, -rRayOut * 0.55)} Z`;
        markup += `<path d="${dRay}" transform="rotate(${fmt(ang)})" ${shapeAttrs(ctx, { strokeWidth: ctx.sw * 0.6 })}/>`;
      }
    }

    for (let i = 0; i < 6; i++) {
      const p1 = outer[i];
      const p2 = outer[(i + 1) % 6];
      const nv = normalizeVec(p1.x, p1.y);
      samples.push({ x: p1.x, y: p1.y, nx: nv.nx, ny: nv.ny });
      const mx = (p1.x + p2.x) * 0.5;
      const my = (p1.y + p2.y) * 0.5;
      const nm = normalizeVec(mx, my);
      samples.push({ x: mx, y: my, nx: nm.nx, ny: nm.ny });
    }
    return { markup, samples, R };
  }

  // 4. 梅鉢 (ume)
  if (motifId === 'ume') {
    const n = clamp(Math.round(sym), 3, 10);
    const stepDeg = 360 / n;
    const dPet = R * 0.6;
    const maxPet = dPet * Math.sin(PI / n) * 0.86;
    const rPet = Math.min(R * 0.36, maxPet);
    const rNeck = hasCore ? rHub + 1.5 : R * 0.16;

    for (let i = 0; i < n; i++) {
      const ang = i * stepDeg;
      const cPetY = -dPet;
      const dPetPath =
        `M ${pt(0, -rNeck)} ` +
        `C ${pt(-rPet * 0.46, -rNeck - rPet * 0.35)} ${pt(-rPet * 1.04, cPetY + rPet * 0.55)} ${pt(-rPet, cPetY)} ` +
        `A ${fmt(rPet)} ${fmt(rPet)} 0 1 1 ${pt(rPet, cPetY)} ` +
        `C ${pt(rPet * 1.04, cPetY + rPet * 0.55)} ${pt(rPet * 0.46, -rNeck - rPet * 0.35)} ${pt(0, -rNeck)} Z`;

      markup += `<path d="${dPetPath}" transform="rotate(${fmt(ang)})" ${shapeAttrs(ctx)}/>`;
      if (ctx.doubleLayer) {
        markup += `<circle cx="0" cy="${fmt(-dPet)}" r="${fmt(rPet * 0.62)}" transform="rotate(${fmt(ang)})" ${strokeAttrs(ctx.innerCutCol, Math.max(0.9, ctx.sw * 0.42), 'opacity="0.82"')}/>`;
      }

      const bisAng = ang + stepDeg * 0.5;
      const rStamStart = hasCore ? rHub : R * 0.14;
      const rStamEnd = R * 0.48;
      const pS0 = polar(rStamStart, bisAng);
      const pS1 = polar(rStamEnd, bisAng);
      markup += `<line x1="${fmt(pS0.x)}" y1="${fmt(pS0.y)}" x2="${fmt(pS1.x)}" y2="${fmt(pS1.y)}" ${strokeAttrs(ctx.strokeCol, Math.max(1.2, ctx.sw * 0.48))}/>`;
      markup += `<circle cx="${fmt(pS1.x)}" cy="${fmt(pS1.y)}" r="${fmt(clamp(R * 0.042, 2.0, 3.2))}" ${shapeAttrs(ctx, { forceSolid: true })}/>`;

      for (let k = -1; k <= 1; k++) {
        const sp = rotatePoint({ x: rPet * Math.sin(k * 0.72), y: -dPet - rPet * Math.cos(k * 0.72) }, ang);
        const sn = normalizeVec(sp.x, sp.y);
        samples.push({ x: sp.x, y: sp.y, nx: sn.nx, ny: sn.ny });
      }
    }
    if (!hasCore) {
      markup += `<circle cx="0" cy="0" r="${fmt(R * 0.11)}" ${shapeAttrs(ctx)}/>`;
    }
    return { markup, samples, R };
  }

  // 5. 桜 (sakura)
  if (motifId === 'sakura') {
    const n = clamp(Math.round(sym), 3, 10);
    const stepDeg = 360 / n;
    const wScale = clamp(5 / n, 0.52, 1.05);
    const rStart = hasCore ? rHub + 1.0 : R * 0.12;
    const rNotch = R * 0.77;
    const rTip = R * 0.99;
    const wMax = R * 0.36 * wScale;
    const wShoulder = R * 0.21 * wScale;

    const petalPath = (s: number): string =>
      `M ${pt(-R * 0.03 * wScale * s, -rStart)} ` +
      `C ${pt(-wMax * 0.62 * s, -R * 0.44 * s)} ${pt(-wMax * 1.12 * s, -R * 0.74 * s)} ${pt(-wShoulder * s, -rTip * s)} ` +
      `Q ${pt(-wShoulder * 0.52 * s, -R * 1.02 * s)} ${pt(0, -rNotch * s)} ` +
      `Q ${pt(wShoulder * 0.52 * s, -R * 1.02 * s)} ${pt(wShoulder * s, -rTip * s)} ` +
      `C ${pt(wMax * 1.12 * s, -R * 0.74 * s)} ${pt(wMax * 0.62 * s, -R * 0.44 * s)} ${pt(R * 0.03 * wScale * s, -rStart)} Z`;

    if (ctx.doubleLayer) {
      const underD = petalPath(0.86);
      for (let i = 0; i < n; i++) {
        const uAng = (i + 0.5) * stepDeg;
        markup += `<path d="${underD}" transform="rotate(${fmt(uAng)})" ${shapeAttrs(ctx, { strokeWidth: ctx.sw * 0.68 })} opacity="0.72"/>`;
      }
    }

    const mainD = petalPath(1.0);
    for (let i = 0; i < n; i++) {
      const ang = i * stepDeg;
      markup += `<path d="${mainD}" transform="rotate(${fmt(ang)})" ${shapeAttrs(ctx)}/>`;

      if (!hasCore) {
        const pStam0 = polar(R * 0.1, ang + stepDeg * 0.5);
        const pStam1 = polar(R * 0.34, ang + stepDeg * 0.5);
        markup += `<line x1="${fmt(pStam0.x)}" y1="${fmt(pStam0.y)}" x2="${fmt(pStam1.x)}" y2="${fmt(pStam1.y)}" ${strokeAttrs(ctx.strokeCol, Math.max(0.9, ctx.sw * 0.38))}/>`;
        markup += `<circle cx="${fmt(pStam1.x)}" cy="${fmt(pStam1.y)}" r="1.8" fill="${escAttr(ctx.fillCol)}"/>`;
      }

      const localPts: Point2D[] = [
        { x: -wShoulder, y: -rTip },
        { x: 0, y: -rNotch },
        { x: wShoulder, y: -rTip },
      ];
      for (const lp of localPts) {
        const rp = rotatePoint(lp, ang);
        const rn = normalizeVec(rp.x, rp.y);
        samples.push({ x: rp.x, y: rp.y, nx: rn.nx, ny: rn.ny });
      }
    }
    if (!hasCore) {
      markup += `<circle cx="0" cy="0" r="${fmt(R * 0.09)}" ${shapeAttrs(ctx)}/>`;
    }
    return { markup, samples, R };
  }

  // 6. 麻の葉 (asa)
  if (motifId === 'asa') {
    const n = clamp(Math.round(sym), 4, 12);
    const stepDeg = 360 / n;
    const rMid = R * 0.58;
    const rInner = hasCore ? Math.max(rHub + 4, R * 0.34) : R * 0.3;
    const rCenter = hasCore ? rHub + 1.5 : 0;
    const outerVerts = regularPolygonPts(n, R, 0);

    if (ctx.isOutline) {
      markup += `<path d="${polyPath(outerVerts, false)}" ${strokeAttrs(ctx.strokeCol, ctx.sw * 0.82)}/>`;
      for (let i = 0; i < n; i++) {
        const a0 = i * stepDeg;
        const aBis = a0 + stepDeg * 0.5;
        const a1 = (i + 1) * stepDeg;
        const pOut0 = polar(R, a0);
        const pOut1 = polar(R, a1);
        const pMidEdge: Point2D = { x: (pOut0.x + pOut1.x) * 0.5, y: (pOut0.y + pOut1.y) * 0.5 };
        const pCenter0 = polar(rCenter, a0);
        const pInner = polar(rInner, aBis);
        const pCenter1 = polar(rCenter, a1);
        const pFacet = polar(rMid, aBis);

        markup += `<line x1="${fmt(pCenter0.x)}" y1="${fmt(pCenter0.y)}" x2="${fmt(pOut0.x)}" y2="${fmt(pOut0.y)}" ${strokeAttrs(ctx.strokeCol, ctx.sw * 0.65)}/>`;
        markup += `<line x1="${fmt(pInner.x)}" y1="${fmt(pInner.y)}" x2="${fmt(pMidEdge.x)}" y2="${fmt(pMidEdge.y)}" ${strokeAttrs(ctx.strokeCol, ctx.sw * 0.65)}/>`;
        markup += `<line x1="${fmt(pInner.x)}" y1="${fmt(pInner.y)}" x2="${fmt(pOut0.x)}" y2="${fmt(pOut0.y)}" ${strokeAttrs(ctx.strokeCol, ctx.sw * 0.56)}/>`;
        markup += `<line x1="${fmt(pInner.x)}" y1="${fmt(pInner.y)}" x2="${fmt(pOut1.x)}" y2="${fmt(pOut1.y)}" ${strokeAttrs(ctx.strokeCol, ctx.sw * 0.56)}/>`;
        if (ctx.doubleLayer) {
          markup += `<line x1="${fmt(pCenter0.x)}" y1="${fmt(pCenter0.y)}" x2="${fmt(pFacet.x)}" y2="${fmt(pFacet.y)}" ${strokeAttrs(ctx.strokeCol, ctx.sw * 0.42, 'opacity="0.65"')}/>`;
          markup += `<line x1="${fmt(pCenter1.x)}" y1="${fmt(pCenter1.y)}" x2="${fmt(pFacet.x)}" y2="${fmt(pFacet.y)}" ${strokeAttrs(ctx.strokeCol, ctx.sw * 0.42, 'opacity="0.65"')}/>`;
        }
      }
    } else {
      const insetTriangle = (pA: Point2D, pB: Point2D, pC: Point2D, inset: number): string => {
        const cx = (pA.x + pB.x + pC.x) / 3;
        const cy = (pA.y + pB.y + pC.y) / 3;
        const shrink = (p: Point2D): Point2D => {
          const dx = p.x - cx;
          const dy = p.y - cy;
          const d = Math.hypot(dx, dy) || 1;
          const factor = Math.max(0.2, (d - inset) / d);
          return { x: cx + dx * factor, y: cy + dy * factor };
        };
        return polyPath([shrink(pA), shrink(pB), shrink(pC)], false);
      };

      const gut = clamp(ctx.sw * 0.72, 1.5, 3.2);
      for (let i = 0; i < n; i++) {
        const a0 = i * stepDeg;
        const aBis = a0 + stepDeg * 0.5;
        const a1 = (i + 1) * stepDeg;
        const pOut0 = polar(R, a0);
        const pOut1 = polar(R, a1);
        const pMid: Point2D = { x: (pOut0.x + pOut1.x) * 0.5, y: (pOut0.y + pOut1.y) * 0.5 };
        const pIn = polar(rInner, aBis);
        const pHub0 = polar(rCenter, a0);
        const pHub1 = polar(rCenter, a1);

        markup += `<path d="${insetTriangle(pOut0, pMid, pIn, gut)}" ${shapeAttrs(ctx)}/>`;
        markup += `<path d="${insetTriangle(pMid, pOut1, pIn, gut)}" ${shapeAttrs(ctx)}/>`;
        markup += `<path d="${insetTriangle(pHub0, pOut0, pIn, gut)}" ${shapeAttrs(ctx)}/>`;
        if (ctx.doubleLayer) {
          markup += `<path d="${insetTriangle(pHub0, pHub1, pIn, gut * 0.9)}" ${shapeAttrs(ctx)} opacity="0.72"/>`;
        }
      }
    }

    for (let i = 0; i < n; i++) {
      const p1 = outerVerts[i];
      const p2 = outerVerts[(i + 1) % n];
      const n1 = normalizeVec(p1.x, p1.y);
      samples.push({ x: p1.x, y: p1.y, nx: n1.nx, ny: n1.ny });
      const mx = (p1.x + p2.x) * 0.5;
      const my = (p1.y + p2.y) * 0.5;
      const nm = normalizeVec(mx, my);
      samples.push({ x: mx, y: my, nx: nm.nx, ny: nm.ny });
    }
    return { markup, samples, R };
  }

  // 7. 鱗 (uroko)
  if (motifId === 'uroko') {
    const n = clamp(Math.round(sym), 2, 8);
    const addTriangle = (pts: Point2D[], allowInner: boolean): void => {
      if (ctx.isOutline) {
        markup += `<path d="${polyPath(pts, false)}" ${strokeAttrs(ctx.strokeCol, ctx.sw * 0.85)}/>`;
        if (ctx.doubleLayer && allowInner) {
          const cx = (pts[0].x + pts[1].x + pts[2].x) / 3;
          const cy = (pts[0].y + pts[1].y + pts[2].y) / 3;
          const inner = pts.map((p) => ({ x: cx + (p.x - cx) * 0.58, y: cy + (p.y - cy) * 0.58 }));
          markup += `<path d="${polyPath(inner, false)}" ${strokeAttrs(ctx.strokeCol, ctx.sw * 0.5, 'opacity="0.75"')}/>`;
        }
      } else if (ctx.doubleLayer && allowInner) {
        const cx = (pts[0].x + pts[1].x + pts[2].x) / 3;
        const cy = (pts[0].y + pts[1].y + pts[2].y) / 3;
        const inner = pts.map((p) => ({ x: cx + (p.x - cx) * 0.55, y: cy + (p.y - cy) * 0.55 }));
        markup += `<path d="${polyPath(pts, false)} ${polyPath(inner, true)}" ${shapeAttrs(ctx, { evenOdd: true })}/>`;
      } else {
        markup += `<path d="${polyPath(pts, false)}" ${shapeAttrs(ctx)}/>`;
      }
    };

    if (n === 3 && !hasCore) {
      const H = R * 1.48;
      const topY = -R * 0.84;
      const midY = topY + H * 0.5;
      const botY = topY + H;
      const halfBase = H / Math.sqrt(3);
      const gap = 1.6;

      addTriangle(
        [
          { x: 0, y: topY },
          { x: halfBase * 0.5 - gap, y: midY - gap },
          { x: -halfBase * 0.5 + gap, y: midY - gap },
        ],
        true,
      );
      addTriangle(
        [
          { x: -halfBase * 0.5 - gap * 0.5, y: midY + gap },
          { x: -gap, y: botY },
          { x: -halfBase, y: botY },
        ],
        true,
      );
      addTriangle(
        [
          { x: halfBase * 0.5 + gap * 0.5, y: midY + gap },
          { x: halfBase, y: botY },
          { x: gap, y: botY },
        ],
        true,
      );

      const pyramidOuter: Point2D[] = [
        { x: 0, y: topY },
        { x: halfBase, y: botY },
        { x: -halfBase, y: botY },
      ];
      for (let i = 0; i < 3; i++) {
        const p1 = pyramidOuter[i];
        const p2 = pyramidOuter[(i + 1) % 3];
        for (let k = 0; k < 5; k++) {
          const t = k / 5;
          const px = p1.x + (p2.x - p1.x) * t;
          const py = p1.y + (p2.y - p1.y) * t;
          const pn = normalizeVec(px, py);
          samples.push({ x: px, y: py, nx: pn.nx, ny: pn.ny });
        }
      }
    } else {
      const stepDeg = 360 / n;
      const rBase = hasCore ? rHub + 3 : R * 0.22;
      const w = Math.min(R * 0.38, R * Math.sin(PI / n) * 0.86);
      for (let i = 0; i < n; i++) {
        const ang = i * stepDeg;
        const pts: Point2D[] = [
          rotatePoint({ x: 0, y: -R }, ang),
          rotatePoint({ x: w, y: -rBase }, ang),
          rotatePoint({ x: -w, y: -rBase }, ang),
        ];
        addTriangle(pts, true);
        for (let k = 0; k < 3; k++) {
          const pA = pts[k];
          const pB = pts[(k + 1) % 3];
          const pM = { x: (pA.x + pB.x) * 0.5, y: (pA.y + pB.y) * 0.5 };
          const nA = normalizeVec(pA.x, pA.y);
          const nM = normalizeVec(pM.x, pM.y);
          samples.push({ x: pA.x, y: pA.y, nx: nA.nx, ny: nA.ny });
          samples.push({ x: pM.x, y: pM.y, nx: nM.nx, ny: nM.ny });
        }
      }
    }
    return { markup, samples, R };
  }

  // 8. 鷹の羽 (takanoha)
  if (motifId === 'takanoha') {
    const n = clamp(Math.round(sym), 2, 8);
    const singleFeatherPath = (len: number, halfW: number, yShift: number): string => {
      const yTop = -len * 0.5 + yShift;
      const yBot = len * 0.5 + yShift;
      const yNotch = yTop + len * 0.28;
      const yNotchDeep = yTop + len * 0.34;
      const yQuillStart = yBot - len * 0.16;
      return (
        `M ${pt(0, yBot)} ` +
        `L ${pt(-halfW * 0.22, yQuillStart)} ` +
        `C ${pt(-halfW * 0.96, yBot - len * 0.32)} ${pt(-halfW * 1.05, yNotchDeep)} ${pt(-halfW * 0.88, yNotch)} ` +
        `L ${pt(-halfW * 0.52, yNotch + len * 0.03)} ` +
        `L ${pt(-halfW * 0.86, yNotch - len * 0.04)} ` +
        `C ${pt(-halfW * 0.8, yTop + len * 0.08)} ${pt(-halfW * 0.42, yTop)} ${pt(0, yTop)} ` +
        `C ${pt(halfW * 0.42, yTop)} ${pt(halfW * 0.8, yTop + len * 0.08)} ${pt(halfW * 0.86, yNotch - len * 0.04)} ` +
        `L ${pt(halfW * 0.52, yNotch + len * 0.03)} ` +
        `L ${pt(halfW * 0.88, yNotch)} ` +
        `C ${pt(halfW * 1.05, yNotchDeep)} ${pt(halfW * 0.96, yBot - len * 0.32)} ${pt(halfW * 0.22, yQuillStart)} Z`
      );
    };

    if (n === 2) {
      const len = R * 1.72;
      const hw = R * 0.25;
      const tilt = 35;
      const dF = singleFeatherPath(len, hw, 0);
      let crossedMarkup = '';

      for (let i = 0; i < 2; i++) {
        const ang = i === 0 ? -tilt : tilt;
        crossedMarkup += `<g transform="rotate(${fmt(ang)})">`;
        crossedMarkup += `<path d="${dF}" ${shapeAttrs(ctx)}/>`;
        crossedMarkup += `<line x1="0" y1="${fmt(-len * 0.46)}" x2="0" y2="${fmt(len * 0.48)}" ${strokeAttrs(ctx.innerCutCol, Math.max(1.0, ctx.sw * 0.44), 'opacity="0.85"')}/>`;
        if (ctx.doubleLayer) {
          for (let b = -2; b <= 2; b++) {
            const yb = b * (len * 0.11);
            crossedMarkup += `<line x1="0" y1="${fmt(yb)}" x2="${fmt(-hw * 0.55)}" y2="${fmt(yb + 6)}" ${strokeAttrs(ctx.innerCutCol, Math.max(0.8, ctx.sw * 0.34), 'opacity="0.72"')}/>`;
            crossedMarkup += `<line x1="0" y1="${fmt(yb)}" x2="${fmt(hw * 0.55)}" y2="${fmt(yb + 6)}" ${strokeAttrs(ctx.innerCutCol, Math.max(0.8, ctx.sw * 0.34), 'opacity="0.72"')}/>`;
          }
        }
        crossedMarkup += `</g>`;

        const localPts: Point2D[] = [
          { x: 0, y: -len * 0.5 },
          { x: hw * 0.88, y: -len * 0.22 },
          { x: hw * 0.96, y: 0 },
          { x: hw * 0.72, y: len * 0.25 },
          { x: 0, y: len * 0.5 },
          { x: -hw * 0.72, y: len * 0.25 },
          { x: -hw * 0.96, y: 0 },
          { x: -hw * 0.88, y: -len * 0.22 },
        ];
        for (const lp of localPts) {
          const rp = rotatePoint(lp, ang);
          const rn = normalizeVec(rp.x, rp.y);
          samples.push({ x: rp.x, y: rp.y, nx: rn.nx, ny: rn.ny });
        }
      }
      if (hasCore) {
        const clipId = `${clipPrefix}-${++clipSeq}`;
        const clipD = circleSubpath(0, 0, R * 1.15, false) + ' ' + circleSubpath(0, 0, rHub + 1.8, true);
        defsList.push(`<clipPath id="${clipId}" clip-rule="evenodd"><path d="${clipD}"/></clipPath>`);
        markup += `<g clip-path="url(#${clipId})">${crossedMarkup}</g>`;
      } else {
        markup += crossedMarkup;
      }
    } else {
      const stepDeg = 360 / n;
      const len = R - rHub;
      const hw = Math.min(R * 0.23, R * Math.sin(PI / n) * 0.62);
      const yShift = -(rHub + len * 0.5);
      const dF = singleFeatherPath(len, hw, yShift);
      for (let i = 0; i < n; i++) {
        const ang = i * stepDeg;
        markup += `<g transform="rotate(${fmt(ang)})">`;
        markup += `<path d="${dF}" ${shapeAttrs(ctx)}/>`;
        markup += `<line x1="0" y1="${fmt(-R + 4)}" x2="0" y2="${fmt(-rHub - 2)}" ${strokeAttrs(ctx.innerCutCol, Math.max(0.9, ctx.sw * 0.42), 'opacity="0.85"')}/>`;
        markup += `</g>`;
        const pTip = polar(R, ang);
        const nTip = normalizeVec(pTip.x, pTip.y);
        samples.push({ x: pTip.x, y: pTip.y, nx: nTip.nx, ny: nTip.ny });
        const pSide = rotatePoint({ x: hw * 0.88, y: -(rHub + len * 0.6) }, ang);
        const nSide = normalizeVec(pSide.x, pSide.y);
        samples.push({ x: pSide.x, y: pSide.y, nx: nSide.nx, ny: nSide.ny });
      }
    }
    return { markup, samples, R };
  }

  // 9. 菊花 (kiku)
  if (motifId === 'kiku') {
    const n = clamp(Math.round(sym), 6, 24);
    const stepDeg = 360 / n;
    const rIn = hasCore ? rHub + 1.5 : R * 0.22;
    const rOut = ctx.doubleLayer ? R * 0.96 : R * 1.01;
    const halfA = (180 / n) * 0.66;

    if (ctx.doubleLayer) {
      const rUnder = R * 1.03;
      const uHalf = (180 / n) * 0.52;
      for (let i = 0; i < n; i++) {
        const uAng = (i + 0.5) * stepDeg;
        const pL = polar(rOut * 0.72, uAng - uHalf);
        const pR = polar(rOut * 0.72, uAng + uHalf);
        const pTip = polar(rUnder, uAng);
        if (ctx.isOutline) {
          const dUnder = `M ${pt(pL.x, pL.y)} Q ${pt(pTip.x * 1.04, pTip.y * 1.04)} ${pt(pR.x, pR.y)}`;
          markup += `<path d="${dUnder}" ${strokeAttrs(ctx.strokeCol, ctx.sw * 0.72)}/>`;
        } else {
          const pBaseL = polar(rOut * 0.62, uAng - uHalf * 0.7);
          const pBaseR = polar(rOut * 0.62, uAng + uHalf * 0.7);
          const dFilled = `M ${pt(pBaseL.x, pBaseL.y)} L ${pt(pL.x, pL.y)} Q ${pt(pTip.x * 1.05, pTip.y * 1.05)} ${pt(pR.x, pR.y)} L ${pt(pBaseR.x, pBaseR.y)} Z`;
          markup += `<path d="${dFilled}" ${shapeAttrs(ctx)} opacity="0.72"/>`;
        }
      }
    }

    for (let i = 0; i < n; i++) {
      const ang = i * stepDeg;
      const wIn = Math.max(1.1, rIn * Math.sin(halfA * DEG2RAD) * 0.68);
      const wOut = Math.max(2.2, rOut * Math.sin(halfA * DEG2RAD));
      const rCap = wOut;
      const yCap = -(rOut - rCap);
      const dPetal =
        `M ${pt(-wIn, -rIn)} ` +
        `L ${pt(-wOut, yCap)} ` +
        `A ${fmt(rCap)} ${fmt(rCap)} 0 0 1 ${pt(wOut, yCap)} ` +
        `L ${pt(wIn, -rIn)} Z`;
      markup += `<path d="${dPetal}" transform="rotate(${fmt(ang)})" ${shapeAttrs(ctx)}/>`;

      if (i % Math.max(1, Math.floor(n / 16)) === 0) {
        const pTip = polar(rOut, ang);
        const nTip = normalizeVec(pTip.x, pTip.y);
        samples.push({ x: pTip.x, y: pTip.y, nx: nTip.nx, ny: nTip.ny });
      }
    }

    if (!hasCore) {
      markup += `<circle cx="0" cy="0" r="${fmt(rIn * 0.72)}" ${shapeAttrs(ctx)}/>`;
    }
    return { markup, samples, R };
  }

  // 10. 青海波 (seigaiha)
  if (motifId === 'seigaiha') {
    const clipId = `${clipPrefix}-${++clipSeq}`;
    const rClip = R * 0.96;
    let clipD = circleSubpath(0, 0, rClip, false);
    if (hasCore) {
      clipD += ' ' + circleSubpath(0, 0, rHub + 2.0, true);
    }
    defsList.push(`<clipPath id="${clipId}" clip-rule="evenodd"><path d="${clipD}"/></clipPath>`);

    const densityFactor = clamp(6 / sym, 0.72, 1.38);
    const wf = R * 0.42 * densityFactor;
    const dxHalf = wf * 0.92;
    const dy = wf * 0.6;

    const visibleWaveArc = (cx: number, cy: number, r: number): string => {
      const lowerCenters = [
        { x: cx - dxHalf, y: cy + dy },
        { x: cx + dxHalf, y: cy + dy },
        { x: cx, y: cy + 2 * dy },
      ];
      const steps = 48;
      let firstVis = -1;
      let lastVis = -1;
      for (let s = 0; s <= steps; s++) {
        const deg = -180 + (180 * s) / steps;
        const rad = deg * DEG2RAD;
        const px = cx + r * Math.cos(rad);
        const py = cy + r * Math.sin(rad);
        let hidden = false;
        for (const lc of lowerCenters) {
          if (Math.hypot(px - lc.x, py - lc.y) < wf - 0.35) {
            hidden = true;
            break;
          }
        }
        if (!hidden) {
          if (firstVis < 0) firstVis = deg;
          lastVis = deg;
        }
      }
      if (firstVis < 0 || lastVis - firstVis < 6) return '';
      const a0 = firstVis * DEG2RAD;
      const a1 = lastVis * DEG2RAD;
      const p0 = { x: cx + r * Math.cos(a0), y: cy + r * Math.sin(a0) };
      const p1 = { x: cx + r * Math.cos(a1), y: cy + r * Math.sin(a1) };
      return `M ${pt(p0.x, p0.y)} A ${fmt(r)} ${fmt(r)} 0 0 1 ${pt(p1.x, p1.y)}`;
    };

    let waves = '';
    const rowCount = Math.ceil((rClip * 2.4) / dy) + 2;
    const colCount = Math.ceil((rClip * 2.4) / (dxHalf * 2)) + 2;
    const startY = -rClip - wf * 0.2;
    const ringFracs = ctx.doubleLayer ? [0.95, 0.74, 0.53, 0.32] : [0.94, 0.66, 0.38];
    const waveSw = ctx.isOutline
      ? Math.max(1.0, ctx.sw * 0.72)
      : clamp(wf * (ctx.doubleLayer ? 0.11 : 0.145), 2.0, 4.6);

    for (let row = 0; row <= rowCount; row++) {
      const cy = startY + row * dy;
      const xOff = (row % 2) * dxHalf;
      for (let col = -colCount; col <= colCount; col++) {
        const cx = col * (dxHalf * 2) + xOff;
        if (Math.hypot(cx, cy) > rClip + wf * 1.25) continue;
        for (const frac of ringFracs) {
          const dArc = visibleWaveArc(cx, cy, wf * frac);
          if (dArc) {
            waves += `<path d="${dArc}" ${strokeAttrs(ctx.strokeCol, waveSw)}/>`;
          }
        }
        if (!ctx.isOutline) {
          const dInner = visibleWaveArc(cx, cy, wf * 0.14);
          if (dInner) {
            waves += `<path d="${dInner}" ${strokeAttrs(ctx.strokeCol, waveSw * 0.9)}/>`;
          }
        }
      }
    }

    markup += `<g clip-path="url(#${clipId})">${waves}</g>`;
    markup += `<circle cx="0" cy="0" r="${fmt(rClip)}" ${strokeAttrs(ctx.strokeCol, Math.max(1.4, ctx.sw * 0.78))}/>`;
    if (hasCore) {
      markup += `<circle cx="0" cy="0" r="${fmt(rHub + 2.0)}" ${strokeAttrs(ctx.strokeCol, Math.max(1.1, ctx.sw * 0.55))}/>`;
    }

    for (let i = 0; i < 16; i++) {
      const p = polar(rClip, (360 * i) / 16);
      const n = normalizeVec(p.x, p.y);
      samples.push({ x: p.x, y: p.y, nx: n.nx, ny: n.ny });
    }
    return { markup, samples, R };
  }

  // 11. 七宝 (shippo)
  if (motifId === 'shippo') {
    const n = clamp(Math.round(sym), 3, 8);
    const stepDeg = 360 / n;
    const rRingOut = R * 1.0;
    const rRingIn = R * 0.9;
    const rPetTip = rRingIn + 1.2;
    const rPetRoot = hasCore ? rHub + 1.5 : 3.0;
    const chord = rPetTip - rPetRoot;
    const alpha = (180 / n) * (ctx.isOutline ? 0.68 : 0.56) * DEG2RAD;
    const rArc = Math.max(chord * 0.56, chord / (2 * Math.sin(clamp(alpha, 0.25, 1.15))));

    if (ctx.isOutline) {
      markup += `<circle cx="0" cy="0" r="${fmt(rRingOut)}" ${strokeAttrs(ctx.strokeCol, ctx.sw * 0.8)}/>`;
      markup += `<circle cx="0" cy="0" r="${fmt(rRingIn)}" ${strokeAttrs(ctx.strokeCol, ctx.sw * 0.65)}/>`;
    } else {
      markup += `<path d="${circleSubpath(0, 0, rRingOut, false)} ${circleSubpath(0, 0, rRingIn, true)}" ${shapeAttrs(ctx, { evenOdd: true })}/>`;
    }

    for (let i = 0; i < n; i++) {
      const ang = i * stepDeg;
      const dLens =
        `M ${pt(0, -rPetRoot)} ` +
        `A ${fmt(rArc)} ${fmt(rArc)} 0 0 1 ${pt(0, -rPetTip)} ` +
        `A ${fmt(rArc)} ${fmt(rArc)} 0 0 1 ${pt(0, -rPetRoot)} Z`;
      markup += `<path d="${dLens}" transform="rotate(${fmt(ang)})" ${shapeAttrs(ctx)}/>`;

      if (ctx.doubleLayer) {
        const rInTip = rPetRoot + chord * 0.72;
        const rInRoot = rPetRoot + chord * 0.14;
        const rInArc = rArc * 0.66;
        const dIn =
          `M ${pt(0, -rInRoot)} ` +
          `A ${fmt(rInArc)} ${fmt(rInArc)} 0 0 1 ${pt(0, -rInTip)} ` +
          `A ${fmt(rInArc)} ${fmt(rInArc)} 0 0 1 ${pt(0, -rInRoot)} Z`;
        markup += `<path d="${dIn}" transform="rotate(${fmt(ang + stepDeg * 0.5)})" ${strokeAttrs(ctx.strokeCol, Math.max(1.0, ctx.sw * 0.45), 'opacity="0.72"')}/>`;
      }

      const pTip = polar(rRingOut, ang);
      const pMid = polar(rRingOut, ang + stepDeg * 0.5);
      const nTip = normalizeVec(pTip.x, pTip.y);
      const nMid = normalizeVec(pMid.x, pMid.y);
      samples.push({ x: pTip.x, y: pTip.y, nx: nTip.nx, ny: nTip.ny });
      samples.push({ x: pMid.x, y: pMid.y, nx: nMid.nx, ny: nMid.ny });
    }
    return { markup, samples, R };
  }

  // 12. 対い鶴 / 飛び鶴 (tsuru)
  const n = clamp(Math.round(sym), 2, 6);
  if (n === 2) {
    const xHubClear = hasCore ? Math.max(0.24, rHub / R + 0.04) : 0.14;
    const drawCraneWingAndBody = (mirrorX: boolean): string => {
      const s = mirrorX ? -1 : 1;
      const sx = (f: number) => R * f * s;
      const sy = (f: number) => R * f;
      const dCrane =
        `M ${pt(sx(0.06), sy(-0.66))} ` +
        `L ${pt(sx(0.18), sy(-0.72))} ` +
        `C ${pt(sx(0.28), sy(-0.73))} ${pt(sx(0.3), sy(-0.46))} ${pt(sx(xHubClear + 0.06), sy(-0.24))} ` +
        `C ${pt(sx(0.42), sy(-0.82))} ${pt(sx(0.76), sy(-0.62))} ${pt(sx(0.92), sy(-0.26))} ` +
        `C ${pt(sx(0.98), sy(-0.12))} ${pt(sx(0.94), sy(-0.01))} ${pt(sx(0.78), sy(-0.07))} ` +
        `L ${pt(sx(0.92), sy(0.09))} ` +
        `C ${pt(sx(0.94), sy(0.2))} ${pt(sx(0.86), sy(0.26))} ${pt(sx(0.72), sy(0.16))} ` +
        `L ${pt(sx(0.82), sy(0.32))} ` +
        `C ${pt(sx(0.82), sy(0.42))} ${pt(sx(0.72), sy(0.44))} ${pt(sx(0.6), sy(0.32))} ` +
        `L ${pt(sx(0.66), sy(0.5))} ` +
        `C ${pt(sx(0.64), sy(0.58))} ${pt(sx(0.54), sy(0.56))} ${pt(sx(0.44), sy(0.42))} ` +
        `C ${pt(sx(0.34), sy(0.6))} ${pt(sx(0.24), sy(0.8))} ${pt(sx(0.12), sy(0.9))} ` +
        `L ${pt(sx(0.1), sy(0.68))} ` +
        `L ${pt(sx(xHubClear + 0.06), sy(0.5))} ` +
        `C ${pt(sx(xHubClear), sy(0.18))} ${pt(sx(xHubClear + 0.02), sy(-0.18))} ${pt(sx(0.21), sy(-0.5))} ` +
        `C ${pt(sx(0.21), sy(-0.59))} ${pt(sx(0.14), sy(-0.61))} ${pt(sx(0.06), sy(-0.66))} Z`;

      let part = `<path d="${dCrane}" ${shapeAttrs(ctx)}/>`;
      if (ctx.doubleLayer) {
        const ribs: [number, number, number, number][] = [
          [0.28, -0.34, 0.8, -0.18],
          [0.26, -0.16, 0.76, 0.1],
          [0.24, 0.02, 0.64, 0.28],
        ];
        for (const rb of ribs) {
          part += `<line x1="${fmt(sx(rb[0]))}" y1="${fmt(sy(rb[1]))}" x2="${fmt(sx(rb[2]))}" y2="${fmt(sy(rb[3]))}" ${strokeAttrs(ctx.innerCutCol, Math.max(0.85, ctx.sw * 0.38), 'opacity="0.78"')}/>`;
        }
      }
      return part;
    };

    markup += drawCraneWingAndBody(false);
    markup += drawCraneWingAndBody(true);

    if (!hasCore) {
      markup += `<circle cx="0" cy="${fmt(-R * 0.7)}" r="${fmt(clamp(R * 0.052, 2.4, 4.0))}" ${shapeAttrs(ctx)}/>`;
    }

    const cranePts: Point2D[] = [
      { x: R * 0.18, y: -R * 0.72 },
      { x: R * 0.56, y: -R * 0.62 },
      { x: R * 0.92, y: -R * 0.26 },
      { x: R * 0.92, y: R * 0.1 },
      { x: R * 0.82, y: R * 0.34 },
      { x: R * 0.64, y: R * 0.52 },
      { x: R * 0.26, y: R * 0.74 },
      { x: R * 0.12, y: R * 0.9 },
    ];
    for (let m = 0; m < 2; m++) {
      const s = m === 0 ? 1 : -1;
      for (const cp of cranePts) {
        const px = cp.x * s;
        const py = cp.y;
        const pn = normalizeVec(px, py);
        samples.push({ x: px, y: py, nx: pn.nx, ny: pn.ny });
      }
    }
    return { markup, samples, R };
  }

  // 飛び鶴 (3〜6羽)
  const stepDeg = 360 / n;
  const rMid = R * 0.58;
  const wScale = clamp(3 / n, 0.55, 1.0);
  for (let i = 0; i < n; i++) {
    const ang = i * stepDeg;
    const dBird =
      `M ${pt(0, -R * 0.96)} ` +
      `L ${pt(R * 0.06 * wScale, -R * 0.74)} ` +
      `C ${pt(R * 0.36 * wScale, -R * 0.82)} ${pt(R * 0.44 * wScale, -R * 0.58)} ${pt(R * 0.3 * wScale, -R * 0.44)} ` +
      `L ${pt(R * 0.08 * wScale, -R * 0.48)} ` +
      `L ${pt(R * 0.1 * wScale, -rMid * 0.45)} ` +
      `L ${pt(0, -rMid * 0.56)} ` +
      `L ${pt(-R * 0.1 * wScale, -rMid * 0.45)} ` +
      `L ${pt(-R * 0.08 * wScale, -R * 0.48)} ` +
      `L ${pt(-R * 0.3 * wScale, -R * 0.44)} ` +
      `C ${pt(-R * 0.44 * wScale, -R * 0.58)} ${pt(-R * 0.36 * wScale, -R * 0.82)} ${pt(-R * 0.06 * wScale, -R * 0.74)} Z`;
    markup += `<path d="${dBird}" transform="rotate(${fmt(ang)})" ${shapeAttrs(ctx)}/>`;

    const pT = polar(R * 0.96, ang);
    const nT = normalizeVec(pT.x, pT.y);
    samples.push({ x: pT.x, y: pT.y, nx: nT.nx, ny: nT.ny });
    const pW = polar(R * 0.74, ang + 20 * wScale);
    const nW = normalizeVec(pW.x, pW.y);
    samples.push({ x: pW.x, y: pW.y, nx: nW.nx, ny: nW.ny });
  }
  return { markup, samples, R };
}

/* ---------------- サンプル点正規化 ([-100, 100] に 32 点) ---------------- */

function finalizeSamplePoints(
  frameSamples: RawSample[],
  motifSamples: RawSample[],
  params: KamonParams,
): SamplePoint[] {
  const targetCount = 32;
  const raw: RawSample[] = [];

  if (params.frame !== 'none' && frameSamples.length > 0 && motifSamples.length > 0) {
    for (let i = 0; i < 16; i++) {
      raw.push(frameSamples[Math.floor((i * frameSamples.length) / 16)]);
    }
    for (let i = 0; i < 16; i++) {
      raw.push(motifSamples[Math.floor((i * motifSamples.length) / 16)]);
    }
  } else {
    const pool = motifSamples.length > 0 ? motifSamples : frameSamples;
    if (pool.length > 0) {
      for (let i = 0; i < targetCount; i++) {
        raw.push(pool[Math.floor((i * pool.length) / targetCount)]);
      }
    }
  }

  while (raw.length < targetCount) {
    const a = (360 * raw.length) / targetCount;
    const p = polar(70, a);
    const n = normalizeVec(p.x, p.y);
    raw.push({ x: p.x, y: p.y, nx: n.nx, ny: n.ny });
  }

  const out: SamplePoint[] = [];
  for (let i = 0; i < targetCount; i++) {
    const item = raw[i];
    const scaled: Point2D = { x: item.x * params.scale, y: item.y * params.scale };
    const rotP = rotatePoint(scaled, params.rotation);
    const rotN = rotatePoint({ x: item.nx, y: item.ny }, params.rotation);
    const nUnit = normalizeVec(rotN.x, rotN.y);
    out.push({
      x: Number(clamp(rotP.x, -100, 100).toFixed(2)),
      y: Number(clamp(rotP.y, -100, 100).toFixed(2)),
      nx: Number(nUnit.nx.toFixed(4)),
      ny: Number(nUnit.ny.toFixed(4)),
    });
  }
  return out;
}

/* ---------------- 伝統紋名・読み・来歴 ---------------- */

const MOTIF_META: Record<MotifId, { nameJa: string; desc: string }> = {
  tomoe: { nameJa: '巴', desc: '水の渦や雷神の太鼓を象る、回転と調和の代表的な和紋。' },
  katabami: { nameJa: '片喰', desc: '繁殖力の強さから「家運隆盛・子孫繁栄」を願う武家の名紋。' },
  kikko: { nameJa: '亀甲', desc: '長寿吉兆の象徴である亀の甲羅を正六角形で象る端正な紋。' },
  ume: { nameJa: '梅鉢', desc: '寒中に百花に先駆けて咲く生命力と学問・高潔の象徴。' },
  sakura: { nameJa: '桜', desc: '先端の繊細な切れ込みを持つ優美な日本の花紋。' },
  asa: { nameJa: '麻の葉', desc: 'まっすぐ健やかに育つ麻を正三角形の幾何学で表現した伝統文様。' },
  uroko: { nameJa: '鱗', desc: '龍や蛇の鱗を模した魔除けと再生の三角形紋。' },
  takanoha: { nameJa: '鷹の羽', desc: '鋭い威厳と尚武の精神を象徴する矢羽根・猛禽の紋。' },
  kiku: { nameJa: '菊花', desc: '高貴さと延命長寿を願う、精密な放射花弁の紋章。' },
  seigaiha: { nameJa: '青海波', desc: '無限に広がる穏やかな波のごとく平穏と繁栄が続く吉祥紋。' },
  shippo: { nameJa: '七宝', desc: '円弧の交差が無限の縁（円）を繋ぐ円満と調和の文様。' },
  tsuru: { nameJa: '対い鶴', desc: '翼を広げ向かい合う鶴を幾何学的に象った瑞祥・長寿の紋。' },
};

const FRAME_META: Record<FrameId, { nameJa: string; prefixJa: string; reading: string; lore: string }> = {
  none: {
    nameJa: '外郭なし',
    prefixJa: '',
    reading: '',
    lore: '外郭を設けぬ開放の構えは、囚われなき気風と紋様そのものの純粋な威光を際立たせます。',
  },
  maru: {
    nameJa: '丸輪',
    prefixJa: '丸に',
    reading: 'まるに',
    lore: '外郭の「丸輪」は天地円満と永劫の調和を表し、内の紋章を護り包む王道の構えです。',
  },
  double_maru: {
    nameJa: '二重丸',
    prefixJa: '二重丸に',
    reading: 'にじゅうまるに',
    lore: '「二重丸」の重層した輪郭は、幾重にも重なるご縁と盤石の守護を願う端正な外郭です。',
  },
  sumikiri: {
    nameJa: '隅切り角',
    prefixJa: '隅切り角に',
    reading: 'すみきりかくに',
    lore: '角を落とした「隅切り角」は、四方の角を立てぬ謙譲と邪気を払う武門の気概を示します。',
  },
  hishi: {
    nameJa: '菱輪',
    prefixJa: '菱に',
    reading: 'ひしに',
    lore: '端正な「菱輪」は繁殖力豊かな菱の実に由来し、鋭敏な知性と家運の繁栄を象ります。',
  },
  yukiwa: {
    nameJa: '雪輪',
    prefixJa: '雪輪に',
    reading: 'ゆきわに',
    lore: '結晶を象る「雪輪」は、雪解け水が豊穣をもたらす吉兆と清廉な美意識の象徴です。',
  },
  mokko: {
    nameJa: '木瓜',
    prefixJa: '木瓜に',
    reading: 'もっこうに',
    lore: '神紋にも通じる「木瓜」の四弁は、鳥の巣を象り子孫繁栄と家の安寧を寿ぎます。',
  },
  hakkaku: {
    nameJa: '八角',
    prefixJa: '八角に',
    reading: 'はっかくに',
    lore: '末広がりの「八角」は八方からの守護と完全性を象徴し、威厳ある秩序を授けます。',
  },
};

const CORE_META: Record<CoreId, { nameJa: string; reading: string }> = {
  none: { nameJa: '', reading: '' },
  hoshi: { nameJa: '星核', reading: 'ほしかく' },
  hanabishi: { nameJa: '花菱', reading: 'はなびし' },
  kotomoe: { nameJa: '小巴', reading: 'こともえ' },
  ken: { nameJa: '剣放射', reading: 'けんほうしゃ' },
  kikusin: { nameJa: '菊芯', reading: 'きくしん' },
};

const KANJI_NUMS: Record<number, string> = {
  2: '二', 3: '三', 4: '四', 5: '五', 6: '六', 7: '七', 8: '八',
  9: '九', 10: '十', 11: '十一', 12: '十二', 13: '十三', 14: '十四',
  15: '十五', 16: '十六', 17: '十七', 18: '十八', 19: '十九', 20: '二十',
  21: '二十一', 22: '二十二', 23: '二十三', 24: '二十四',
};

const KANA_NUMS_TSU: Record<number, string> = {
  2: 'ふたつ', 3: 'みつ', 4: 'よつ', 5: 'いつつ', 6: 'むつ', 7: 'ななつ', 8: 'やつ',
};

const KANA_NUMS_KIKU: Record<number, string> = {
  6: 'むつ', 8: 'やえ', 10: 'とお', 12: 'じゅうに', 14: 'じゅうし',
  16: 'じゅうろく', 18: 'じゅうはち', 20: 'にじゅう', 24: 'にじゅうし',
};

function buildCrestMetadata(params: KamonParams): {
  crestName: string;
  reading: string;
  motifName: string;
  frameName: string;
  originStory: string;
} {
  const motifInfo = MOTIF_META[params.motif];
  const frameInfo = FRAME_META[params.frame];
  const coreInfo = CORE_META[params.core];
  const elemInfo = ELEMENTS[params.element];
  const sym = params.symmetry;
  const isOut = params.style === 'outline';
  const styleWord = isOut ? '陰' : '';
  const styleKana = isOut ? 'かげ' : '';

  let motifKanji = motifInfo.nameJa;
  let motifKana = motifInfo.nameJa;

  switch (params.motif) {
    case 'tomoe': {
      const n = clamp(sym, 2, 8);
      motifKanji = `${KANJI_NUMS[n] ?? n}つ巴`;
      motifKana = `${KANA_NUMS_TSU[n] ?? n}どもえ`;
      break;
    }
    case 'katabami': {
      const swK = params.addSwords ? '剣' : '';
      const swR = params.addSwords ? 'けん' : '';
      const prefixN = sym !== 3 ? `${KANJI_NUMS[sym] ?? sym}つ` : '';
      const prefixR = sym !== 3 ? `${KANA_NUMS_TSU[sym] ?? sym}` : '';
      motifKanji = `${swK}${prefixN}片喰`;
      motifKana = `${swR}${prefixR}かたばみ`;
      break;
    }
    case 'kikko':
      motifKanji = `${params.doubleLayer ? '二重' : ''}亀甲`;
      motifKana = `${params.doubleLayer ? 'にじゅう' : ''}きっこう`;
      break;
    case 'ume': {
      const swK = params.addSwords ? '剣' : '';
      const swR = params.addSwords ? 'けん' : '';
      motifKanji = `${swK}梅鉢`;
      motifKana = `${swR}うめばち`;
      break;
    }
    case 'sakura':
      motifKanji = `${params.doubleLayer ? '八重' : ''}桜`;
      motifKana = `${params.doubleLayer ? 'やえ' : ''}さくら`;
      break;
    case 'asa':
      motifKanji = '麻の葉';
      motifKana = 'あさのは';
      break;
    case 'uroko': {
      const n = clamp(sym, 2, 8);
      motifKanji = `${KANJI_NUMS[n] ?? n}つ鱗`;
      motifKana = `${KANA_NUMS_TSU[n] ?? n}うろこ`;
      break;
    }
    case 'takanoha':
      if (sym === 2) {
        motifKanji = '違い鷹の羽';
        motifKana = 'ちがいたかのは';
      } else {
        motifKanji = `${KANJI_NUMS[sym] ?? sym}つ鷹の羽`;
        motifKana = `${KANA_NUMS_TSU[sym] ?? sym}たかのは`;
      }
      break;
    case 'kiku': {
      const dblK = params.doubleLayer ? '八重' : '';
      const dblR = params.doubleLayer ? 'やえ' : '';
      motifKanji = `${dblK}${KANJI_NUMS[sym] ?? sym}菊`;
      motifKana = `${dblR}${KANA_NUMS_KIKU[sym] ?? sym}ぎく`;
      break;
    }
    case 'seigaiha':
      motifKanji = '青海波';
      motifKana = 'せいがいは';
      break;
    case 'shippo':
      motifKanji = '七宝';
      motifKana = 'しっぽう';
      break;
    case 'tsuru':
      if (sym === 2) {
        motifKanji = '対い鶴';
        motifKana = 'むかいつる';
      } else {
        motifKanji = `${KANJI_NUMS[sym] ?? sym}羽鶴`;
        motifKana = `${KANA_NUMS_TSU[sym] ?? sym}ばづる`;
      }
      break;
  }

  if (params.addSwords && params.motif !== 'katabami' && params.motif !== 'ume') {
    motifKanji = `剣${motifKanji}`;
    motifKana = `けん${motifKana}`;
  }

  const coreSuffix = params.frame === 'none' && params.core !== 'none' ? `に${coreInfo.nameJa}` : '';
  const coreReadSuffix =
    params.frame === 'none' && params.core !== 'none' ? `に${coreInfo.reading}` : '';

  const crestName = `${frameInfo.prefixJa}${styleWord}${motifKanji}${coreSuffix}`;
  const styleLabel = isOut ? '陰紋' : '陽紋';
  const coreNote = params.core !== 'none' && params.frame !== 'none' ? ` ・ ${coreInfo.nameJa}` : '';
  const reading = `${frameInfo.reading}${styleKana}${motifKana}${coreReadSuffix} ・ ${styleLabel}${coreNote}`;
  const originStory = `${motifInfo.desc} 「${elemInfo.nameJa}（${elemInfo.subtitleJa}）」の気配を宿す${styleLabel}として仕立て、${frameInfo.lore}`;

  return {
    crestName,
    reading,
    motifName: motifInfo.nameJa,
    frameName: frameInfo.nameJa,
    originStory,
  };
}

/* ---------------- 作図コンパスガイド（形成演出専用・純粋SVG出力には含めない） ---------------- */

function buildGuides(params: KamonParams, colors: KamonRenderColors): string {
  const strokeCol = colors.guideStroke ?? colors.stroke ?? colors.ink ?? '#8f7536';
  const accCol = colors.guideAccent ?? colors.guideStroke ?? '#bc4232';
  const sym = clamp(Math.round(params.symmetry), 2, 24);
  const scale = params.scale;
  const rot = params.rotation;

  const radii = [92, 67, 67 / 1.618, 17];
  let g = `<g class="kamon-guides" fill="none" stroke="${escAttr(strokeCol)}" stroke-linecap="round">`;
  g += `<g transform="rotate(${fmt(rot)}) scale(${fmt(scale)})">`;

  for (let i = 0; i < radii.length; i++) {
    g += `<circle cx="0" cy="0" r="${fmt(radii[i])}" stroke-width="0.65" stroke-dasharray="2.4 2.4" opacity="0.34"/>`;
  }

  // 対称軸ガイド線
  const axisCount = Math.min(sym, 16);
  for (let i = 0; i < axisCount; i++) {
    const a = (360 * i) / axisCount;
    const p1 = polar(100, a);
    const p2 = polar(8, a);
    g += `<line x1="${fmt(p2.x)}" y1="${fmt(p2.y)}" x2="${fmt(p1.x)}" y2="${fmt(p1.y)}" stroke-width="0.55" stroke-dasharray="3.5 3" opacity="0.28"/>`;
  }

  // 外周方位目盛
  for (let i = 0; i < 24; i++) {
    const a = i * 15;
    const major = i % 6 === 0;
    const p0 = polar(major ? 96 : 99, a);
    const p1 = polar(105, a);
    g += `<line x1="${fmt(p0.x)}" y1="${fmt(p0.y)}" x2="${fmt(p1.x)}" y2="${fmt(p1.y)}" stroke="${escAttr(accCol)}" stroke-width="${major ? '0.9' : '0.5'}" opacity="${major ? '0.52' : '0.28'}"/>`;
  }

  // 中心レティクル
  g += `<line x1="-6" y1="0" x2="6" y2="0" stroke="${escAttr(accCol)}" stroke-width="0.65" opacity="0.5"/>`;
  g += `<line x1="0" y1="-6" x2="0" y2="6" stroke="${escAttr(accCol)}" stroke-width="0.65" opacity="0.5"/>`;
  g += `</g></g>`;
  return g;
}

/* ---------------- 公開 API ---------------- */

export function buildKamon(params: KamonParams, colors: KamonRenderColors): GeneratedKamon {
  const ctx: BuildCtx = {
    isOutline: params.style === 'outline',
    fillCol: colors.ink,
    strokeCol: colors.stroke ?? colors.ink,
    innerCutCol:
      params.style === 'outline' ? colors.stroke ?? colors.ink : colors.paper ?? '#fbf8ee',
    sw: params.strokeWidth,
    doubleLayer: params.doubleLayer,
  };

  const defsList: string[] = [];
  const clipPrefix = `kamon-clip-${params.seed.toString(16)}`;
  const frameRes = buildFrame(params.frame, ctx);
  const motifRes = buildMotif(params, frameRes.motifFit, ctx, defsList, clipPrefix);
  const swordsMarkup = params.addSwords
    ? buildSwords(params.symmetry, motifRes.R, params.core !== 'none', ctx)
    : '';
  const coreMarkup = buildCore(params.core, frameRes.motifFit, params.symmetry, ctx);

  const defsMarkup = defsList.length ? `<defs>${defsList.join('')}</defs>` : '';
  const crestTransform = `rotate(${fmt(params.rotation)}) scale(${fmt(params.scale)})`;
  const innerMarkup = `<g class="kamon-crest">${defsMarkup}<g transform="${crestTransform}">${frameRes.markup}${swordsMarkup}${motifRes.markup}${coreMarkup}</g></g>`;
  const guideMarkup = buildGuides(params, colors);

  const bgRect = colors.solidBg
    ? `<rect x="-120" y="-120" width="240" height="240" fill="${escAttr(colors.paper ?? '#fbf8ee')}"/>`
    : '';
  const pureSvgString =
    `<svg xmlns="${SVG_NS}" viewBox="-120 -120 240 240" width="1200" height="1200">` +
    `${bgRect}${innerMarkup}</svg>`;

  const samplePoints = finalizeSamplePoints(frameRes.samples, motifRes.samples, params);
  const meta = buildCrestMetadata(params);

  return {
    innerMarkup,
    guideMarkup,
    pureSvgString,
    samplePoints,
    ...meta,
  };
}

export function createKamonSvgElement(
  generated: GeneratedKamon,
  colors: KamonRenderColors,
  opts?: { includeGuides?: boolean },
): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('xmlns', SVG_NS);
  svg.setAttribute('viewBox', '-120 -120 240 240');
  const bgRect = colors.solidBg
    ? `<rect x="-120" y="-120" width="240" height="240" fill="${escAttr(colors.paper ?? '#fbf8ee')}"/>`
    : '';
  const guides = opts?.includeGuides ? generated.guideMarkup : '';
  svg.innerHTML = `${bgRect}${guides}${generated.innerMarkup}`;
  return svg;
}
