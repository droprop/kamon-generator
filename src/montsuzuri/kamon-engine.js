(function () {
  window.Montsuzuri = window.Montsuzuri || {};

  const M = window.Montsuzuri;
  const THEMES = M.THEMES || {};
  const MOTIFS = M.MOTIFS || [];
  const FRAMES = M.FRAMES || [];
  const CORES = M.CORES || [];
  const PLUME_MODES = M.PLUME_MODES || [];
  const UTIL = M.UTIL || {};

  const clamp =
    typeof UTIL.clamp === 'function'
      ? UTIL.clamp
      : function (v, min, max) {
          if (!Number.isFinite(v)) return min;
          return v < min ? min : v > max ? max : v;
        };

  const hashString =
    typeof UTIL.hashString === 'function'
      ? UTIL.hashString
      : function (str) {
          const s = String(str || '紋綴');
          let h = 2166136261 >>> 0;
          for (let i = 0; i < s.length; i++) {
            h ^= s.charCodeAt(i);
            h = Math.imul(h, 16777619);
          }
          return h >>> 0;
        };

  const mulberry32 =
    typeof UTIL.mulberry32 === 'function'
      ? UTIL.mulberry32
      : function (seed) {
          let a = seed >>> 0;
          return function () {
            a = (a + 0x6d2b79f5) >>> 0;
            let t = Math.imul(a ^ (a >>> 15), 1 | a);
            t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
          };
        };

  const PI = Math.PI;
  const TAU = Math.PI * 2;
  const DEG2RAD = PI / 180;
  let clipIdSeq = 0;

  function safeNum(v, fallback) {
    return Number.isFinite(v) ? v : fallback !== undefined ? fallback : 0;
  }

  function fmt(v) {
    const n = safeNum(v, 0);
    return (Math.abs(n) < 0.004 ? 0 : n).toFixed(2);
  }

  function escAttr(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/"/g, '&quot;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  // Angle 0 is 12 o'clock (0, -r); increases clockwise.
  function polar(r, deg) {
    const rad = safeNum(deg, 0) * DEG2RAD;
    const radR = safeNum(r, 0);
    return {
      x: radR * Math.sin(rad),
      y: -radR * Math.cos(rad),
    };
  }

  function pt(x, y) {
    return `${fmt(x)} ${fmt(y)}`;
  }

  function normalizeVec(x, y) {
    const sx = safeNum(x, 0);
    const sy = safeNum(y, -1);
    const len = Math.hypot(sx, sy);
    if (!Number.isFinite(len) || len < 1e-6) {
      return { nx: 0, ny: -1 };
    }
    return { nx: sx / len, ny: sy / len };
  }

  function rotatePoint(p, deg) {
    const rad = safeNum(deg, 0) * DEG2RAD;
    const c = Math.cos(rad);
    const s = Math.sin(rad);
    const x = safeNum(p.x, 0);
    const y = safeNum(p.y, 0);
    return {
      x: x * c - y * s,
      y: x * s + y * c,
    };
  }

  function circleSubpath(cx, cy, r, ccw) {
    const x0 = cx;
    const y0 = cy - r;
    const y1 = cy + r;
    const sweep = ccw ? 0 : 1;
    return `M ${pt(x0, y0)} A ${fmt(r)} ${fmt(r)} 0 0 ${sweep} ${pt(x0, y1)} A ${fmt(r)} ${fmt(r)} 0 0 ${sweep} ${pt(x0, y0)} Z`;
  }

  function polyPath(pts, ccw) {
    const list = ccw ? pts.slice().reverse() : pts;
    if (!list.length) return '';
    let d = `M ${pt(list[0].x, list[0].y)}`;
    for (let i = 1; i < list.length; i++) {
      d += ` L ${pt(list[i].x, list[i].y)}`;
    }
    return d + ' Z';
  }

  function regularPolygonPts(sides, r, startDeg) {
    const n = Math.max(3, Math.round(sides));
    const s = safeNum(startDeg, 0);
    const out = [];
    for (let i = 0; i < n; i++) {
      out.push(polar(r, s + (360 * i) / n));
    }
    return out;
  }

  function circleIntersections(c1x, c1y, r1, c2x, c2y, r2) {
    const dx = c2x - c1x;
    const dy = c2y - c1y;
    const d = Math.hypot(dx, dy);
    if (!Number.isFinite(d) || d < 1e-5 || d > r1 + r2 - 1e-4 || d < Math.abs(r1 - r2) + 1e-4) {
      return null;
    }
    const a = (r1 * r1 - r2 * r2 + d * d) / (2 * d);
    const hSq = Math.max(0, r1 * r1 - a * a);
    const h = Math.sqrt(hSq);
    const px = c1x + (a * dx) / d;
    const py = c1y + (a * dy) / d;
    const rx = (-dy * h) / d;
    const ry = (dx * h) / d;
    return [
      { x: px + rx, y: py + ry },
      { x: px - rx, y: py - ry },
    ];
  }

  function angleFromOrigin(p) {
    // Clockwise from 12 o'clock (-Y)
    let deg = Math.atan2(p.x, -p.y) / DEG2RAD;
    if (deg < 0) deg += 360;
    return deg;
  }

  function findById(list, id, fallbackId) {
    for (let i = 0; i < list.length; i++) {
      if (list[i].id === id) return list[i];
    }
    for (let i = 0; i < list.length; i++) {
      if (list[i].id === fallbackId) return list[i];
    }
    return list[0] || { id: fallbackId, nameJa: '', prefixJa: '' };
  }

  function resolveTheme(params, themeArg) {
    if (themeArg && typeof themeArg === 'object' && themeArg.crestFill) return themeArg;
    if (typeof themeArg === 'string' && THEMES[themeArg]) return THEMES[themeArg];
    if (params && typeof params.theme === 'string' && THEMES[params.theme]) return THEMES[params.theme];
    if (params && params.theme && typeof params.theme === 'object' && params.theme.crestFill) return params.theme;
    return THEMES.gold || {
      id: 'gold',
      nameJa: '漆黒×金箔',
      crestFill: '#f3cf7a',
      crestStroke: '#ffe7a8',
      accentHex: '#e5b85c',
      defaultPlume: 'smolder',
    };
  }

  function normalizeParams(raw) {
    const p = raw && typeof raw === 'object' ? raw : {};
    const motifObj = findById(MOTIFS, p.motif, 'tomoe');
    const frameObj = findById(FRAMES, p.frame, 'maru');
    const coreObj = findById(CORES, p.core, 'none');

    const rawSym = Number.isFinite(Number(p.symmetry)) ? Number(p.symmetry) : motifObj.defaultSymmetry || 3;
    const symmetry = Math.round(clamp(rawSym, 2, 24));

    return {
      motif: motifObj.id,
      frame: frameObj.id,
      core: coreObj.id,
      symmetry: symmetry,
      rotation: clamp(Number.isFinite(Number(p.rotation)) ? Number(p.rotation) : 0, -180, 180),
      scale: clamp(Number.isFinite(Number(p.scale)) ? Number(p.scale) : 0.92, 0.65, 1.15),
      strokeWidth: clamp(Number.isFinite(Number(p.strokeWidth)) ? Number(p.strokeWidth) : 3.0, 1.2, 5.5),
      style: p.style === 'outline' ? 'outline' : 'solid',
      addSwords: Boolean(p.addSwords),
      doubleLayer: Boolean(p.doubleLayer),
      showGuides: Boolean(p.showGuides),
      seedText: typeof p.seedText === 'string' && p.seedText.trim() ? p.seedText.trim() : '紋綴',
      theme: typeof p.theme === 'string' && THEMES[p.theme] ? p.theme : 'gold',
      plumeMode: typeof p.plumeMode === 'string' ? p.plumeMode : 'smolder',
      secretId: typeof p.secretId === 'string' && p.secretId.trim() ? p.secretId.trim() : null,
    };
  }

  function shapeAttrs(ctx, opts) {
    const o = opts || {};
    const sw = clamp(safeNum(o.strokeWidth, ctx.sw), 0.7, 16);
    if (ctx.isOutline && !o.forceSolid) {
      const col = o.strokeColor || ctx.strokeCol;
      return `fill="none" stroke="${escAttr(col)}" stroke-width="${fmt(sw)}" stroke-linejoin="round" stroke-linecap="round"`;
    }
    const fill = o.fillColor || ctx.fillCol;
    const rule = o.evenOdd ? ' fill-rule="evenodd"' : '';
    if (o.withStroke) {
      const scol = o.strokeColor || ctx.strokeCol;
      return `fill="${escAttr(fill)}"${rule} stroke="${escAttr(scol)}" stroke-width="${fmt(sw)}" stroke-linejoin="round" stroke-linecap="round"`;
    }
    return `fill="${escAttr(fill)}"${rule}`;
  }

  function strokeAttrs(col, sw, extra) {
    return `fill="none" stroke="${escAttr(col)}" stroke-width="${fmt(clamp(sw, 0.5, 18))}" stroke-linejoin="round" stroke-linecap="round"${extra ? ' ' + extra : ''}`;
  }

  // ---------------------------------------------------------------------------
  // FRAMES (Outer radius ~92)
  // ---------------------------------------------------------------------------
  function buildFrame(frameId, ctx) {
    const samples = [];
    let markup = '';
    let motifFit = 1.0;

    if (frameId === 'none') {
      return { markup: '', motifFit: 1.14, samples: samples };
    }

    const sw = ctx.sw;
    const rOut = 92;

    if (frameId === 'maru') {
      const thick = clamp(7.5 + sw * 0.85, 8.2, 12.8);
      const rIn = rOut - thick;
      motifFit = 1.0;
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
        const a = (360 * i) / 16;
        const p = polar(rOut, a);
        const n = normalizeVec(p.x, p.y);
        samples.push({ x: p.x, y: p.y, nx: n.nx, ny: n.ny });
      }
      return { markup, motifFit, samples };
    }

    if (frameId === 'double_maru') {
      const tOut = clamp(5.0 + sw * 0.55, 5.4, 8.2);
      const tIn = clamp(2.0 + sw * 0.35, 2.2, 4.0);
      const rOutIn = rOut - tOut;
      const rSecond = rOutIn - 5.2;
      const rSecondIn = rSecond - tIn;
      motifFit = 0.94;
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
        const a = (360 * i) / 16;
        const p = polar(rOut, a);
        const n = normalizeVec(p.x, p.y);
        samples.push({ x: p.x, y: p.y, nx: n.nx, ny: n.ny });
      }
      return { markup, motifFit, samples };
    }

    if (frameId === 'sumikiri') {
      // Chamfered square: half-side A=80, bevel cut at corner=34 -> vertices at (±46, ±80) & (±80, ±46), max R=92.28
      const aOut = 80;
      const bOut = 46;
      const thick = clamp(8.0 + sw * 0.85, 8.5, 13.0);
      const aIn = aOut - thick;
      const bIn = bOut - thick * (Math.SQRT2 - 1);
      motifFit = 0.96;

      const outerPts = [
        { x: -bOut, y: -aOut }, { x: bOut, y: -aOut },
        { x: aOut, y: -bOut }, { x: aOut, y: bOut },
        { x: bOut, y: aOut }, { x: -bOut, y: aOut },
        { x: -aOut, y: bOut }, { x: -aOut, y: -bOut },
      ];
      const innerPts = [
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
        const dPts = [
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
        // Ensure outward normal points away from origin
        const dot = nm.nx * mx + nm.ny * my;
        samples.push({ x: mx, y: my, nx: dot >= 0 ? nm.nx : -nm.nx, ny: dot >= 0 ? nm.ny : -nm.ny });
      }
      return { markup, motifFit, samples };
    }

    if (frameId === 'hishi') {
      const rxOut = 98;
      const ryOut = 80;
      const thick = clamp(8.5 + sw * 0.9, 9.0, 13.5);
      const rxIn = rxOut - thick * 1.25;
      const ryIn = ryOut - thick * 1.05;
      motifFit = 0.80;

      const outerPts = [
        { x: 0, y: -ryOut },
        { x: rxOut, y: 0 },
        { x: 0, y: ryOut },
        { x: -rxOut, y: 0 },
      ];
      const innerPts = [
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
        const dPts = [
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
          const en = normalizeVec(y, -x);
          const edgeNormal = normalizeVec(-(p2.y - p1.y), p2.x - p1.x);
          const dot = edgeNormal.nx * x + edgeNormal.ny * y;
          samples.push({
            x,
            y,
            nx: dot >= 0 ? edgeNormal.nx : -edgeNormal.nx,
            ny: dot >= 0 ? edgeNormal.ny : -edgeNormal.ny,
          });
          void en;
        }
      }
      return { markup, motifFit, samples };
    }

    if (frameId === 'yukiwa') {
      // 6-lobed traditional snow ring: outer lobes at 0,60,120,... concave crystal bites at 30,90,150,...
      const thick = clamp(7.2 + sw * 0.75, 7.6, 11.4);
      const rc = 91;
      const rbOut = 14.5;
      const rbIn = rbOut + thick;
      const rInCircle = rOut - thick;
      motifFit = 0.86;

      function buildYukiwaLoop(rMain, rBite, ccw) {
        const segs = [];
        for (let i = 0; i < 6; i++) {
          const bDeg = 30 + i * 60;
          const c = polar(rc, bDeg);
          const hits = circleIntersections(0, 0, rMain, c.x, c.y, rBite);
          if (!hits) continue;
          const a0 = angleFromOrigin(hits[0]);
          const a1 = angleFromOrigin(hits[1]);
          let diff = (a1 - a0 + 360) % 360;
          // Order entry/exit cleanly clockwise around origin
          const pEntry = diff < 180 ? hits[0] : hits[1];
          const pExit = diff < 180 ? hits[1] : hits[0];
          segs.push({ pEntry, pExit, bDeg });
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
        } else {
          let d = `M ${pt(segs[0].pExit.x, segs[0].pExit.y)}`;
          for (let i = 5; i >= 0; i--) {
            const cur = segs[i];
            const prev = segs[(i + 5) % 6];
            // Reverse bite then reverse main arc
            d += ` A ${fmt(rBite)} ${fmt(rBite)} 0 0 1 ${pt(segs[(i + 1) % 6].pEntry.x, segs[(i + 1) % 6].pEntry.y)}`;
            d += ` A ${fmt(rMain)} ${fmt(rMain)} 0 0 0 ${pt(cur.pExit.x, cur.pExit.y)}`;
            void prev;
          }
          return d + ' Z';
        }
      }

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
        // Lobe crest + flank + bite valley
        const degLobe = i * 60;
        const pLobe = polar(rOut, degLobe);
        const nLobe = normalizeVec(pLobe.x, pLobe.y);
        samples.push({ x: pLobe.x, y: pLobe.y, nx: nLobe.nx, ny: nLobe.ny });

        const pFlank = polar(rOut, degLobe + 18);
        const nFlank = normalizeVec(pFlank.x, pFlank.y);
        samples.push({ x: pFlank.x, y: pFlank.y, nx: nFlank.nx, ny: nFlank.ny });

        const degBite = degLobe + 30;
        const rValley = rc - rbOut;
        const pBite = polar(rValley, degBite);
        const nBite = normalizeVec(pBite.x, pBite.y);
        samples.push({ x: pBite.x, y: pBite.y, nx: nBite.nx, ny: nBite.ny });
      }
      return { markup, motifFit, samples: samples.slice(0, 16) };
    }

    if (frameId === 'mokko') {
      // 4-lobed traditional quince frame: 4 lobe circles centered at polar(32, i*90) with r=60
      const offset = 32;
      const rLobeOut = 60;
      const thick = clamp(8.2 + sw * 0.85, 8.8, 12.6);
      const rLobeIn = rLobeOut - thick;
      motifFit = 0.86;

      function buildMokkoLoop(rLobe, ccw) {
        const centers = [0, 90, 180, 270].map((d) => polar(offset, d));
        const valleys = [];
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
        } else {
          let d = `M ${pt(valleys[3].x, valleys[3].y)}`;
          for (let i = 3; i >= 0; i--) {
            const prev = valleys[(i + 3) % 4];
            d += ` A ${fmt(rLobe)} ${fmt(rLobe)} 0 0 0 ${pt(prev.x, prev.y)}`;
          }
          return d + ' Z';
        }
      }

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
          const p = {
            x: c.x + rLobeOut * Math.sin(a * DEG2RAD),
            y: c.y - rLobeOut * Math.cos(a * DEG2RAD),
          };
          const n = normalizeVec(p.x - c.x, p.y - c.y);
          samples.push({ x: p.x, y: p.y, nx: n.nx, ny: n.ny });
        }
      }
      return { markup, motifFit, samples: samples.slice(0, 16) };
    }

    // hakkaku (crisp regular octagon, flat top/bottom edges)
    const thick = clamp(8.2 + sw * 0.85, 8.8, 12.8);
    const rIn = rOut - thick;
    const outerPts = regularPolygonPts(8, rOut, 22.5);
    const innerPts = regularPolygonPts(8, rIn, 22.5);
    motifFit = 0.94;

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
    return { markup, motifFit, samples };
  }

  // ---------------------------------------------------------------------------
  // SWORDS (剣)
  // ---------------------------------------------------------------------------
  function buildSwords(sym, R, hasCore, ctx) {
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
        // Two bevel halves with crisp central shinogi spine gap (transparent)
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

  // ---------------------------------------------------------------------------
  // CORES (6 traditional medallions)
  // ---------------------------------------------------------------------------
  function buildCore(coreId, motifFit, sym, ctx) {
    if (coreId === 'none') return '';
    const s = clamp(motifFit, 0.78, 1.15);
    const rC = 14.5 * s;
    let markup = '';

    if (coreId === 'hoshi') {
      // Crisp 8-pointed celestial star with center ring/dot
      const pts = [];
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
      // Traditional 4-petal diamond flower (花菱)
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
      // Miniature 3-fold whirl inside crisp hairline
      const rRing = rC * 0.96;
      const d = rRing * 0.44;
      const rh = rRing * 0.28;
      const aNeck = 138 * DEG2RAD;
      const aCrown = 24 * DEG2RAD;
      const pNeck = { x: rh * Math.sin(aNeck), y: -d - rh * Math.cos(aNeck) };
      const pCrown = { x: rh * Math.sin(aCrown), y: -d - rh * Math.cos(aCrown) };
      const pJoin = polar(rRing, 42);
      const pTail = polar(rRing * 0.96, 108);
      const pInnerMid = polar(rRing * 0.72, 72);
      const cCrownHead = {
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
        const ang = i * 120;
        markup += `<path d="${pathD}" transform="rotate(${fmt(ang)})" ${shapeAttrs(ctx, { strokeWidth: ctx.sw * 0.62 })}/>`;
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

    // kikusin (classic rounded chrysanthemum core medallion)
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

  // ---------------------------------------------------------------------------
  // ALL 12 MOTIFS
  // ---------------------------------------------------------------------------
  function buildMotif(motifId, params, motifFit, ctx, defsList) {
    const R = 67 * motifFit;
    const hasCore = params.core !== 'none';
    const rHub = hasCore ? 17.5 * clamp(motifFit, 0.82, 1.12) : 6.0;
    const sym = params.symmetry;
    const samples = [];
    let markup = '';

    // 1. TOMOE (巴)
    if (motifId === 'tomoe') {
      const n = clamp(Math.round(sym), 2, 8);
      const stepDeg = 360 / n;
      const dHead = R * (hasCore ? (n === 2 ? 0.52 : 0.54) : (n === 2 ? 0.40 : n === 3 ? 0.44 : 0.48));
      const maxHead = dHead * Math.sin(PI / n) * 0.82;
      const maxInner = hasCore ? Math.max(4, dHead - (rHub + 2.0)) : R;
      const rh = Math.min(R * (hasCore ? 0.24 : n === 2 ? 0.34 : 0.30), maxHead, maxInner);
      const sweepDeg = stepDeg * (n === 2 ? 0.90 : 0.94);

      for (let i = 0; i < n; i++) {
        const ang = i * stepDeg;
        // Head center at (0, -dHead); clockwise from 135 deg around left/top crown to 22 deg spans 247 deg (>180)
        const hx = 0;
        const hy = -dHead;
        const aNeck = 135 * DEG2RAD;
        const aCrown = 22 * DEG2RAD;
        const pNeck = { x: hx + rh * Math.sin(aNeck), y: hy - rh * Math.cos(aNeck) };
        const pCrown = { x: hx + rh * Math.sin(aCrown), y: hy - rh * Math.cos(aCrown) };

        const outerJoinDeg = n === 2 ? 46 : 38;
        const pJoin = polar(R, outerJoinDeg);
        const pTail = polar(R * 0.97, sweepDeg);
        const pInnerMid = polar(R * (n === 2 ? 0.68 : 0.72), (outerJoinDeg + sweepDeg) * 0.56);

        const cCrownOut = polar(R * 0.94, outerJoinDeg * 0.52);
        const cCrownHead = {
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
          markup += `<path d="${dAccent}" transform="rotate(${fmt(ang)})" ${strokeAttrs(ctx.isOutline ? ctx.fillCol : ctx.strokeCol, Math.max(1.0, ctx.sw * 0.46), 'opacity="0.72"')}/>`;
        }

        // Samples along crown, outer sweep, and tail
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

    // 2. KATABAMI (片喰)
    if (motifId === 'katabami') {
      const n = clamp(Math.round(sym), 3, 6);
      const stepDeg = 360 / n;
      const wScale = clamp(3 / n, 0.52, 1.0);
      const rStart = hasCore ? rHub + 1.5 : 8.5;
      const rCleft = R * 0.76;
      const rLobe = R * 1.01;
      const wMax = R * 0.43 * wScale;
      const wShould = R * 0.30 * wScale;

      for (let i = 0; i < n; i++) {
        const ang = i * stepDeg;
        const dLeaf =
          `M ${pt(-R * 0.045 * wScale, -rStart)} ` +
          `C ${pt(-wMax * 0.65, -R * 0.42)} ${pt(-wMax * 1.15, -R * 0.72)} ${pt(-wShould, -rLobe)} ` +
          `C ${pt(-wShould * 0.42, -R * 1.06)} ${pt(-wShould * 0.14, -R * 0.90)} ${pt(0, -rCleft)} ` +
          `C ${pt(wShould * 0.14, -R * 0.90)} ${pt(wShould * 0.42, -R * 1.06)} ${pt(wShould, -rLobe)} ` +
          `C ${pt(wMax * 1.15, -R * 0.72)} ${pt(wMax * 0.65, -R * 0.42)} ${pt(R * 0.045 * wScale, -rStart)} Z`;

        markup += `<path d="${dLeaf}" transform="rotate(${fmt(ang)})" ${shapeAttrs(ctx)}/>`;
        if (ctx.doubleLayer) {
          const dVein = `M ${pt(0, -rStart - 4)} L ${pt(0, -rCleft + 4)}`;
          markup += `<path d="${dVein}" transform="rotate(${fmt(ang)})" ${strokeAttrs(ctx.isOutline ? ctx.strokeCol : ctx.strokeCol, Math.max(1.0, ctx.sw * 0.45), 'opacity="0.65"')}/>`;
        }

        const ptsLocal = [
          { p: { x: -wShould, y: -R * 0.97 }, n: { x: -0.5, y: -0.86 } },
          { p: { x: 0, y: -rCleft }, n: { x: 0, y: -1 } },
          { p: { x: wShould, y: -R * 0.97 }, n: { x: 0.5, y: -0.86 } },
          { p: { x: wMax * 0.92, y: -R * 0.66 }, n: { x: 0.92, y: -0.38 } },
        ];
        for (let k = 0; k < ptsLocal.length; k++) {
          const rp = rotatePoint(ptsLocal[k].p, ang);
          const rn = normalizeVec(
            rotatePoint(ptsLocal[k].n, ang).x,
            rotatePoint(ptsLocal[k].n, ang).y
          );
          samples.push({ x: rp.x, y: rp.y, nx: rn.nx, ny: rn.ny });
        }
      }
      return { markup, samples, R };
    }

    // 3. KIKKO (亀甲)
    if (motifId === 'kikko') {
      const rHexOut = R * 1.05;
      const rHexMid = R * 0.80;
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

      // If no core, place subtle traditional star-bevel spokes honoring symmetry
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

    // 4. UME (梅鉢)
    if (motifId === 'ume') {
      const n = clamp(Math.round(sym), 3, 10);
      const stepDeg = 360 / n;
      const dPet = R * 0.60;
      const maxPet = dPet * Math.sin(PI / n) * 0.86;
      const rPet = Math.min(R * 0.36, maxPet);
      const rNeck = hasCore ? rHub + 1.5 : R * 0.16;

      for (let i = 0; i < n; i++) {
        const ang = i * stepDeg;
        // Plump ovate/circular petal centered at (0, -dPet)
        const cPet = { x: 0, y: -dPet };
        const dPetPath =
          `M ${pt(0, -rNeck)} ` +
          `C ${pt(-rPet * 0.46, -rNeck - rPet * 0.35)} ${pt(-rPet * 1.04, cPet.y + rPet * 0.55)} ${pt(-rPet, cPet.y)} ` +
          `A ${fmt(rPet)} ${fmt(rPet)} 0 1 1 ${pt(rPet, cPet.y)} ` +
          `C ${pt(rPet * 1.04, cPet.y + rPet * 0.55)} ${pt(rPet * 0.46, -rNeck - rPet * 0.35)} ${pt(0, -rNeck)} Z`;

        markup += `<path d="${dPetPath}" transform="rotate(${fmt(ang)})" ${shapeAttrs(ctx)}/>`;
        if (ctx.doubleLayer) {
          markup += `<circle cx="0" cy="${fmt(-dPet)}" r="${fmt(rPet * 0.62)}" transform="rotate(${fmt(ang)})" ${strokeAttrs(ctx.isOutline ? ctx.strokeCol : ctx.strokeCol, Math.max(0.9, ctx.sw * 0.42), 'opacity="0.62"')}/>`;
        }

        // Slender stamen filament + anther dot in valley
        const bisAng = ang + stepDeg * 0.5;
        const rStamStart = hasCore ? rHub : R * 0.14;
        const rStamEnd = R * 0.48;
        const pS0 = polar(rStamStart, bisAng);
        const pS1 = polar(rStamEnd, bisAng);
        markup += `<line x1="${fmt(pS0.x)}" y1="${fmt(pS0.y)}" x2="${fmt(pS1.x)}" y2="${fmt(pS1.y)}" ${strokeAttrs(ctx.isOutline ? ctx.strokeCol : ctx.fillCol, Math.max(1.2, ctx.sw * 0.48))}/>`;
        markup += `<circle cx="${fmt(pS1.x)}" cy="${fmt(pS1.y)}" r="${fmt(clamp(R * 0.042, 2.0, 3.2))}" ${shapeAttrs(ctx, { forceSolid: true })}/>`;

        // Samples on petal rim + stamen tip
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

    // 5. SAKURA (桜)
    if (motifId === 'sakura') {
      const n = clamp(Math.round(sym), 3, 10);
      const stepDeg = 360 / n;
      const wScale = clamp(5 / n, 0.52, 1.05);
      const rStart = hasCore ? rHub + 1.0 : R * 0.12;
      const rNotch = R * 0.77;
      const rTip = R * 0.99;
      const wMax = R * 0.36 * wScale;
      const wShoulder = R * 0.21 * wScale;

      function petalPath(scaleFactor) {
        const s = scaleFactor;
        return (
          `M ${pt(-R * 0.03 * wScale * s, -rStart)} ` +
          `C ${pt(-wMax * 0.62 * s, -R * 0.44 * s)} ${pt(-wMax * 1.12 * s, -R * 0.74 * s)} ${pt(-wShoulder * s, -rTip * s)} ` +
          `Q ${pt(-wShoulder * 0.52 * s, -R * 1.02 * s)} ${pt(0, -rNotch * s)} ` +
          `Q ${pt(wShoulder * 0.52 * s, -R * 1.02 * s)} ${pt(wShoulder * s, -rTip * s)} ` +
          `C ${pt(wMax * 1.12 * s, -R * 0.74 * s)} ${pt(wMax * 0.62 * s, -R * 0.44 * s)} ${pt(R * 0.03 * wScale * s, -rStart)} Z`
        );
      }

      if (ctx.doubleLayer) {
        // Yaezakura staggered under-petals
        const underD = petalPath(0.86);
        for (let i = 0; i < n; i++) {
          const uAng = (i + 0.5) * stepDeg;
          markup += `<path d="${underD}" transform="rotate(${fmt(uAng)})" ${shapeAttrs(ctx, { strokeWidth: ctx.sw * 0.68 })} opacity="0.82"/>`;
        }
      }

      const mainD = petalPath(1.0);
      for (let i = 0; i < n; i++) {
        const ang = i * stepDeg;
        markup += `<path d="${mainD}" transform="rotate(${fmt(ang)})" ${shapeAttrs(ctx)}/>`;

        if (!hasCore) {
          const pStam0 = polar(R * 0.10, ang + stepDeg * 0.5);
          const pStam1 = polar(R * 0.34, ang + stepDeg * 0.5);
          markup += `<line x1="${fmt(pStam0.x)}" y1="${fmt(pStam0.y)}" x2="${fmt(pStam1.x)}" y2="${fmt(pStam1.y)}" ${strokeAttrs(ctx.isOutline ? ctx.strokeCol : ctx.strokeCol, Math.max(0.9, ctx.sw * 0.38))}/>`;
          markup += `<circle cx="${fmt(pStam1.x)}" cy="${fmt(pStam1.y)}" r="1.8" fill="${escAttr(ctx.fillCol)}"/>`;
        }

        const localPts = [
          { x: -wShoulder, y: -rTip },
          { x: 0, y: -rNotch },
          { x: wShoulder, y: -rTip },
        ];
        for (let k = 0; k < localPts.length; k++) {
          const rp = rotatePoint(localPts[k], ang);
          const rn = normalizeVec(rp.x, rp.y);
          samples.push({ x: rp.x, y: rp.y, nx: rn.nx, ny: rn.ny });
        }
      }
      if (!hasCore) {
        markup += `<circle cx="0" cy="0" r="${fmt(R * 0.09)}" ${shapeAttrs(ctx)}/>`;
      }
      return { markup, samples, R };
    }

    // 6. ASA (麻の葉)
    if (motifId === 'asa') {
      const n = clamp(Math.round(sym), 4, 12);
      const stepDeg = 360 / n;
      const rMid = R * 0.58;
      const rInner = hasCore ? Math.max(rHub + 4, R * 0.34) : R * 0.30;
      const rCenter = hasCore ? rHub + 1.5 : 0;

      // Crisp polygonal frame + star-facet subdivision
      const outerVerts = regularPolygonPts(n, R, 0);
      if (ctx.isOutline) {
        markup += `<path d="${polyPath(outerVerts, false)}" ${strokeAttrs(ctx.strokeCol, ctx.sw * 0.82)}/>`;
        for (let i = 0; i < n; i++) {
          const a0 = i * stepDeg;
          const aBis = a0 + stepDeg * 0.5;
          const a1 = (i + 1) * stepDeg;
          const pOut0 = polar(R, a0);
          const pOut1 = polar(R, a1);
          const pMidEdge = { x: (pOut0.x + pOut1.x) * 0.5, y: (pOut0.y + pOut1.y) * 0.5 };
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
        // Inset faceted triangles leaving crisp open geometric channels (100% transparent gutters)
        function insetTriangle(pA, pB, pC, inset) {
          const cx = (pA.x + pB.x + pC.x) / 3;
          const cy = (pA.y + pB.y + pC.y) / 3;
          const shrink = (p) => {
            const dx = p.x - cx;
            const dy = p.y - cy;
            const d = Math.hypot(dx, dy) || 1;
            const f = Math.max(0.2, (d - inset) / d);
            return { x: cx + dx * f, y: cy + dy * f };
          };
          return polyPath([shrink(pA), shrink(pB), shrink(pC)], false);
        }

        const gut = clamp(ctx.sw * 0.72, 1.5, 3.2);
        for (let i = 0; i < n; i++) {
          const a0 = i * stepDeg;
          const aBis = a0 + stepDeg * 0.5;
          const a1 = (i + 1) * stepDeg;
          const pOut0 = polar(R, a0);
          const pOut1 = polar(R, a1);
          const pMid = { x: (pOut0.x + pOut1.x) * 0.5, y: (pOut0.y + pOut1.y) * 0.5 };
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

    // 7. UROKO (鱗)
    if (motifId === 'uroko') {
      const n = clamp(Math.round(sym), 2, 8);

      function addTriangle(pts, allowInner) {
        if (ctx.isOutline) {
          markup += `<path d="${polyPath(pts, false)}" ${strokeAttrs(ctx.strokeCol, ctx.sw * 0.85)}/>`;
          if (ctx.doubleLayer && allowInner) {
            const cx = (pts[0].x + pts[1].x + pts[2].x) / 3;
            const cy = (pts[0].y + pts[1].y + pts[2].y) / 3;
            const inner = pts.map((p) => ({ x: cx + (p.x - cx) * 0.58, y: cy + (p.y - cy) * 0.58 }));
            markup += `<path d="${polyPath(inner, false)}" ${strokeAttrs(ctx.strokeCol, ctx.sw * 0.5, 'opacity="0.75"')}/>`;
          }
        } else {
          if (ctx.doubleLayer && allowInner) {
            const cx = (pts[0].x + pts[1].x + pts[2].x) / 3;
            const cy = (pts[0].y + pts[1].y + pts[2].y) / 3;
            const inner = pts.map((p) => ({ x: cx + (p.x - cx) * 0.55, y: cy + (p.y - cy) * 0.55 }));
            markup += `<path d="${polyPath(pts, false)} ${polyPath(inner, true)}" ${shapeAttrs(ctx, { evenOdd: true })}/>`;
          } else {
            markup += `<path d="${polyPath(pts, false)}" ${shapeAttrs(ctx)}/>`;
          }
        }
      }

      if (n === 3 && !hasCore) {
        // Classic Hojo Mitsu-uroko (1 top + 2 bottom dragon-scale pyramid)
        const H = R * 1.48;
        const topY = -R * 0.84;
        const midY = topY + H * 0.5;
        const botY = topY + H;
        const halfBase = H / Math.sqrt(3);
        const gap = 1.6;

        const triTop = [
          { x: 0, y: topY },
          { x: halfBase * 0.5 - gap, y: midY - gap },
          { x: -halfBase * 0.5 + gap, y: midY - gap },
        ];
        const triBL = [
          { x: -halfBase * 0.5 - gap * 0.5, y: midY + gap },
          { x: -gap, y: botY },
          { x: -halfBase, y: botY },
        ];
        const triBR = [
          { x: halfBase * 0.5 + gap * 0.5, y: midY + gap },
          { x: halfBase, y: botY },
          { x: gap, y: botY },
        ];
        addTriangle(triTop, true);
        addTriangle(triBL, true);
        addTriangle(triBR, true);

        const pyramidOuter = [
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
        // Radial dragon-scale ring around center (supports core cleanly!)
        const stepDeg = 360 / n;
        const rBase = hasCore ? rHub + 3 : R * 0.22;
        const w = Math.min(R * 0.38, R * Math.sin(PI / n) * 0.86);
        for (let i = 0; i < n; i++) {
          const ang = i * stepDeg;
          const pts = [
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

    // 8. TAKANOHA (鷹の羽)
    if (motifId === 'takanoha') {
      const n = clamp(Math.round(sym), 2, 8);

      function singleFeatherPath(len, halfW, yShift) {
        const yTop = -len * 0.5 + yShift;
        const yBot = len * 0.5 + yShift;
        const yNotch = yTop + len * 0.28;
        const yNotchDeep = yTop + len * 0.34;
        const yQuillStart = yBot - len * 0.16;
        // Notched hawk feather silhouette with curved vane & tapered shaft
        return (
          `M ${pt(0, yBot)} ` +
          `L ${pt(-halfW * 0.22, yQuillStart)} ` +
          `C ${pt(-halfW * 0.96, yBot - len * 0.32)} ${pt(-halfW * 1.05, yNotchDeep)} ${pt(-halfW * 0.88, yNotch)} ` +
          `L ${pt(-halfW * 0.52, yNotch + len * 0.03)} ` +
          `L ${pt(-halfW * 0.86, yNotch - len * 0.04)} ` +
          `C ${pt(-halfW * 0.80, yTop + len * 0.08)} ${pt(-halfW * 0.42, yTop)} ${pt(0, yTop)} ` +
          `C ${pt(halfW * 0.42, yTop)} ${pt(halfW * 0.80, yTop + len * 0.08)} ${pt(halfW * 0.86, yNotch - len * 0.04)} ` +
          `L ${pt(halfW * 0.52, yNotch + len * 0.03)} ` +
          `L ${pt(halfW * 0.88, yNotch)} ` +
          `C ${pt(halfW * 1.05, yNotchDeep)} ${pt(halfW * 0.96, yBot - len * 0.32)} ${pt(halfW * 0.22, yQuillStart)} Z`
        );
      }

      if (n === 2) {
        // Classic crossed Chigai-takanoha (違い鷹の羽)
        const len = R * 1.72;
        const hw = R * 0.25;
        const tilt = 35;
        const dF = singleFeatherPath(len, hw, 0);
        let crossedMarkup = '';

        for (let i = 0; i < 2; i++) {
          const ang = i === 0 ? -tilt : tilt;
          crossedMarkup += `<g transform="rotate(${fmt(ang)})">`;
          crossedMarkup += `<path d="${dF}" ${shapeAttrs(ctx)}/>`;
          // Central rachis spine line
          crossedMarkup += `<line x1="0" y1="${fmt(-len * 0.46)}" x2="0" y2="${fmt(len * 0.48)}" ${strokeAttrs(ctx.isOutline ? ctx.strokeCol : ctx.strokeCol, Math.max(1.0, ctx.sw * 0.44), 'opacity="0.72"')}/>`;
          if (ctx.doubleLayer) {
            for (let b = -2; b <= 2; b++) {
              const yb = b * (len * 0.11);
              crossedMarkup += `<line x1="0" y1="${fmt(yb)}" x2="${fmt(-hw * 0.55)}" y2="${fmt(yb + 6)}" ${strokeAttrs(ctx.strokeCol, Math.max(0.8, ctx.sw * 0.34), 'opacity="0.55"')}/>`;
              crossedMarkup += `<line x1="0" y1="${fmt(yb)}" x2="${fmt(hw * 0.55)}" y2="${fmt(yb + 6)}" ${strokeAttrs(ctx.strokeCol, Math.max(0.8, ctx.sw * 0.34), 'opacity="0.55"')}/>`;
            }
          }
          crossedMarkup += `</g>`;

          const localPts = [
            { x: 0, y: -len * 0.5 },
            { x: hw * 0.88, y: -len * 0.22 },
            { x: hw * 0.96, y: 0 },
            { x: hw * 0.72, y: len * 0.25 },
            { x: 0, y: len * 0.5 },
            { x: -hw * 0.72, y: len * 0.25 },
            { x: -hw * 0.96, y: 0 },
            { x: -hw * 0.88, y: -len * 0.22 },
          ];
          for (let k = 0; k < localPts.length; k++) {
            const rp = rotatePoint(localPts[k], ang);
            const rn = normalizeVec(rp.x, rp.y);
            samples.push({ x: rp.x, y: rp.y, nx: rn.nx, ny: rn.ny });
          }
        }
        if (hasCore) {
          const clipId = `mz-clip-${++clipIdSeq}`;
          const clipD = circleSubpath(0, 0, R * 1.15, false) + ' ' + circleSubpath(0, 0, rHub + 1.8, true);
          defsList.push(`<clipPath id="${clipId}" clip-rule="evenodd"><path d="${clipD}"/></clipPath>`);
          markup += `<g clip-path="url(#${clipId})">${crossedMarkup}</g>`;
        } else {
          markup += crossedMarkup;
        }
      } else {
        // Radial hawk feathers
        const stepDeg = 360 / n;
        const len = R - rHub;
        const hw = Math.min(R * 0.23, R * Math.sin(PI / n) * 0.62);
        const yShift = -(rHub + len * 0.5);
        const dF = singleFeatherPath(len, hw, yShift);
        for (let i = 0; i < n; i++) {
          const ang = i * stepDeg;
          markup += `<g transform="rotate(${fmt(ang)})">`;
          markup += `<path d="${dF}" ${shapeAttrs(ctx)}/>`;
          markup += `<line x1="0" y1="${fmt(-R + 4)}" x2="0" y2="${fmt(-rHub - 2)}" ${strokeAttrs(ctx.strokeCol, Math.max(0.9, ctx.sw * 0.42), 'opacity="0.72"')}/>`;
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

    // 9. KIKU (菊花)
    if (motifId === 'kiku') {
      const n = clamp(Math.round(sym), 6, 24);
      const stepDeg = 360 / n;
      const rIn = hasCore ? rHub + 1.5 : R * 0.22;
      const rOut = ctx.doubleLayer ? R * 0.96 : R * 1.01;
      const halfA = (180 / n) * 0.66;

      if (ctx.doubleLayer) {
        // Staggered under-petals (裏菊 / 八重菊) peeking cleanly between main petals
        const rUnder = R * 1.03;
        const uHalf = (180 / n) * 0.52;
        for (let i = 0; i < n; i++) {
          const uAng = (i + 0.5) * stepDeg;
          const pL = polar(rOut * 0.72, uAng - uHalf);
          const pR = polar(rOut * 0.72, uAng + uHalf);
          const pTip = polar(rUnder, uAng);
          const dUnder = `M ${pt(pL.x, pL.y)} Q ${pt(pTip.x * 1.04, pTip.y * 1.04)} ${pt(pR.x, pR.y)}`;
          if (ctx.isOutline) {
            markup += `<path d="${dUnder}" ${strokeAttrs(ctx.strokeCol, ctx.sw * 0.72)}/>`;
          } else {
            const pBaseL = polar(rOut * 0.62, uAng - uHalf * 0.7);
            const pBaseR = polar(rOut * 0.62, uAng + uHalf * 0.7);
            const dFilled = `M ${pt(pBaseL.x, pBaseL.y)} L ${pt(pL.x, pL.y)} Q ${pt(pTip.x * 1.05, pTip.y * 1.05)} ${pt(pR.x, pR.y)} L ${pt(pBaseR.x, pBaseR.y)} Z`;
            markup += `<path d="${dFilled}" ${shapeAttrs(ctx)} opacity="0.88"/>`;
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

    // 10. SEIGAIHA (青海波) - Pure vector wave bands clipped cleanly inside unique clipPath
    if (motifId === 'seigaiha') {
      const clipId = `mz-clip-${++clipIdSeq}`;
      const rClip = R * 0.96;
      let clipD = circleSubpath(0, 0, rClip, false);
      if (hasCore) {
        clipD += ' ' + circleSubpath(0, 0, rHub + 2.0, true);
      }
      defsList.push(
        `<clipPath id="${clipId}" clip-rule="evenodd"><path d="${clipD}"/></clipPath>`
      );

      // Wave radius driven subtly by symmetry
      const densityFactor = clamp(6 / sym, 0.72, 1.38);
      const wf = R * 0.42 * densityFactor;
      const dxHalf = wf * 0.92;
      const dy = wf * 0.60;

      // Exact visible arc interval on upper wave circle (cx, cy, r) not occluded by lower-row fans
      function visibleWaveArc(cx, cy, r) {
        const lowerCenters = [
          { x: cx - dxHalf, y: cy + dy },
          { x: cx + dxHalf, y: cy + dy },
          { x: cx, y: cy + 2 * dy },
        ];
        // Test along upper arc -180..0 (9 o'clock through 12 o'clock to 3 o'clock)
        const steps = 48;
        let firstVis = null;
        let lastVis = null;
        for (let s = 0; s <= steps; s++) {
          const deg = -180 + (180 * s) / steps;
          const rad = deg * DEG2RAD; // standard SVG angle where -90 is up
          const px = cx + r * Math.cos(rad);
          const py = cy + r * Math.sin(rad);
          let hidden = false;
          for (let j = 0; j < lowerCenters.length; j++) {
            const lc = lowerCenters[j];
            if (Math.hypot(px - lc.x, py - lc.y) < wf - 0.35) {
              hidden = true;
              break;
            }
          }
          if (!hidden) {
            if (firstVis === null) firstVis = deg;
            lastVis = deg;
          }
        }
        if (firstVis === null || lastVis === null || lastVis - firstVis < 6) return '';
        const a0 = firstVis * DEG2RAD;
        const a1 = lastVis * DEG2RAD;
        const p0 = { x: cx + r * Math.cos(a0), y: cy + r * Math.sin(a0) };
        const p1 = { x: cx + r * Math.cos(a1), y: cy + r * Math.sin(a1) };
        return `M ${pt(p0.x, p0.y)} A ${fmt(r)} ${fmt(r)} 0 0 1 ${pt(p1.x, p1.y)}`;
      }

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
          for (let k = 0; k < ringFracs.length; k++) {
            const rArc = wf * ringFracs[k];
            const dArc = visibleWaveArc(cx, cy, rArc);
            if (dArc) {
              waves += `<path d="${dArc}" ${strokeAttrs(ctx.isOutline ? ctx.strokeCol : ctx.fillCol, waveSw)}/>`;
            }
          }
          if (!ctx.isOutline) {
            const dInner = visibleWaveArc(cx, cy, wf * 0.14);
            if (dInner) {
              waves += `<path d="${dInner}" ${strokeAttrs(ctx.fillCol, waveSw * 0.9)}/>`;
            }
          }
        }
      }

      markup += `<g clip-path="url(#${clipId})">${waves}</g>`;
      markup += `<circle cx="0" cy="0" r="${fmt(rClip)}" ${strokeAttrs(ctx.isOutline ? ctx.strokeCol : ctx.fillCol, Math.max(1.4, ctx.sw * 0.78))}/>`;
      if (hasCore) {
        markup += `<circle cx="0" cy="0" r="${fmt(rHub + 2.0)}" ${strokeAttrs(ctx.isOutline ? ctx.strokeCol : ctx.fillCol, Math.max(1.1, ctx.sw * 0.55))}/>`;
      }

      for (let i = 0; i < 16; i++) {
        const p = polar(rClip, (360 * i) / 16);
        const n = normalizeVec(p.x, p.y);
        samples.push({ x: p.x, y: p.y, nx: n.nx, ny: n.ny });
      }
      return { markup, samples, R };
    }

    // 11. SHIPPO (七宝)
    if (motifId === 'shippo') {
      const n = clamp(Math.round(sym), 3, 8);
      const stepDeg = 360 / n;
      const rRingOut = R * 1.00;
      const rRingIn = R * 0.90;
      const rPetTip = rRingIn + 1.2;
      const rPetRoot = hasCore ? rHub + 1.5 : 3.0;
      const chord = rPetTip - rPetRoot;
      const alpha = (180 / n) * (ctx.isOutline ? 0.68 : 0.56) * DEG2RAD;
      const rArc = Math.max(chord * 0.56, chord / (2 * Math.sin(clamp(alpha, 0.25, 1.15))));

      // Outer enclosing ring
      if (ctx.isOutline) {
        markup += `<circle cx="0" cy="0" r="${fmt(rRingOut)}" ${strokeAttrs(ctx.strokeCol, ctx.sw * 0.8)}/>`;
        markup += `<circle cx="0" cy="0" r="${fmt(rRingIn)}" ${strokeAttrs(ctx.strokeCol, ctx.sw * 0.65)}/>`;
      } else {
        markup += `<path d="${circleSubpath(0, 0, rRingOut, false)} ${circleSubpath(0, 0, rRingIn, true)}" ${shapeAttrs(ctx, { evenOdd: true })}/>`;
      }

      // Shippo almond lenses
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
          markup += `<path d="${dIn}" transform="rotate(${fmt(ang + stepDeg * 0.5)})" ${strokeAttrs(ctx.isOutline ? ctx.strokeCol : ctx.strokeCol, Math.max(1.0, ctx.sw * 0.45), 'opacity="0.72"')}/>`;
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

    // 12. TSURU (対い鶴 / 向かい鶴 / 飛び鶴)
    const n = clamp(Math.round(sym), 2, 6);
    if (n === 2) {
      // Classic heraldic confronting cranes (対い鶴), scaled strictly by R
      const xHubClear = hasCore ? Math.max(0.24, rHub / R + 0.04) : 0.14;
      function drawCraneWingAndBody(mirrorX) {
        const s = mirrorX ? -1 : 1;
        const sx = (f) => R * f * s;
        const sy = (f) => R * f;
        // Graceful crane silhouette facing inward toward x = 0 near top
        const dCrane =
          // Crown, beak pointing inward left/right to ±0.06*R
          `M ${pt(sx(0.06), sy(-0.66))} ` +
          `L ${pt(sx(0.18), sy(-0.72))} ` +
          // Back of head and sweeping S-neck down to breast
          `C ${pt(sx(0.28), sy(-0.73))} ${pt(sx(0.30), sy(-0.46))} ${pt(sx(xHubClear + 0.06), sy(-0.24))} ` +
          // Upper shoulder sweeping outward into scalloped 5-feather heraldic wing
          `C ${pt(sx(0.42), sy(-0.82))} ${pt(sx(0.76), sy(-0.62))} ${pt(sx(0.92), sy(-0.26))} ` +
          `C ${pt(sx(0.98), sy(-0.12))} ${pt(sx(0.94), sy(-0.01))} ${pt(sx(0.78), sy(-0.07))} ` +
          // Feather notch 1
          `L ${pt(sx(0.92), sy(0.09))} ` +
          `C ${pt(sx(0.94), sy(0.20))} ${pt(sx(0.86), sy(0.26))} ${pt(sx(0.72), sy(0.16))} ` +
          // Feather notch 2
          `L ${pt(sx(0.82), sy(0.32))} ` +
          `C ${pt(sx(0.82), sy(0.42))} ${pt(sx(0.72), sy(0.44))} ${pt(sx(0.60), sy(0.32))} ` +
          // Feather notch 3
          `L ${pt(sx(0.66), sy(0.50))} ` +
          `C ${pt(sx(0.64), sy(0.58))} ${pt(sx(0.54), sy(0.56))} ${pt(sx(0.44), sy(0.42))} ` +
          // Lower wing edge sweeping into tail plumes
          `C ${pt(sx(0.34), sy(0.60))} ${pt(sx(0.24), sy(0.80))} ${pt(sx(0.12), sy(0.90))} ` +
          `L ${pt(sx(0.10), sy(0.68))} ` +
          `L ${pt(sx(xHubClear + 0.06), sy(0.50))} ` +
          // Slender breast curving cleanly back up the front of the neck to throat & beak
          `C ${pt(sx(xHubClear), sy(0.18))} ${pt(sx(xHubClear + 0.02), sy(-0.18))} ${pt(sx(0.21), sy(-0.50))} ` +
          `C ${pt(sx(0.21), sy(-0.59))} ${pt(sx(0.14), sy(-0.61))} ${pt(sx(0.06), sy(-0.66))} Z`;

        let part = `<path d="${dCrane}" ${shapeAttrs(ctx)}/>`;
        if (ctx.doubleLayer) {
          // Wing feather inner rib lines
          const ribs = [
            [0.28, -0.34, 0.80, -0.18],
            [0.26, -0.16, 0.76, 0.10],
            [0.24, 0.02, 0.64, 0.28],
          ];
          for (let r = 0; r < ribs.length; r++) {
            const rb = ribs[r];
            part += `<line x1="${fmt(sx(rb[0]))}" y1="${fmt(sy(rb[1]))}" x2="${fmt(sx(rb[2]))}" y2="${fmt(sy(rb[3]))}" ${strokeAttrs(ctx.strokeCol, Math.max(0.85, ctx.sw * 0.38), 'opacity="0.62"')}/>`;
          }
        }
        return part;
      }

      markup += drawCraneWingAndBody(false);
      markup += drawCraneWingAndBody(true);

      if (!hasCore) {
        // Subtle tiny sun pearl between the confronting beaks
        markup += `<circle cx="0" cy="${fmt(-R * 0.70)}" r="${fmt(clamp(R * 0.052, 2.4, 4.0))}" ${shapeAttrs(ctx)}/>`;
      }

      const cranePts = [
        { x: R * 0.18, y: -R * 0.72 },
        { x: R * 0.56, y: -R * 0.62 },
        { x: R * 0.92, y: -R * 0.26 },
        { x: R * 0.92, y: R * 0.10 },
        { x: R * 0.82, y: R * 0.34 },
        { x: R * 0.64, y: R * 0.52 },
        { x: R * 0.26, y: R * 0.74 },
        { x: R * 0.12, y: R * 0.90 },
      ];
      for (let m = 0; m < 2; m++) {
        const s = m === 0 ? 1 : -1;
        for (let k = 0; k < cranePts.length; k++) {
          const px = cranePts[k].x * s;
          const py = cranePts[k].y;
          const pn = normalizeVec(px, py);
          samples.push({ x: px, y: py, nx: pn.nx, ny: pn.ny });
        }
      }
      return { markup, samples, R };
    } else {
      // Radial flying cranes (三つ飛び鶴 .. 六つ鶴)
      const stepDeg = 360 / n;
      const rMid = R * 0.58;
      const wScale = clamp(3 / n, 0.55, 1.0);
      for (let i = 0; i < n; i++) {
        const ang = i * stepDeg;
        const dBird =
          `M ${pt(0, -R * 0.96)} ` +
          `L ${pt(R * 0.06 * wScale, -R * 0.74)} ` +
          `C ${pt(R * 0.36 * wScale, -R * 0.82)} ${pt(R * 0.44 * wScale, -R * 0.58)} ${pt(R * 0.30 * wScale, -R * 0.44)} ` +
          `L ${pt(R * 0.08 * wScale, -R * 0.48)} ` +
          `L ${pt(R * 0.10 * wScale, -rMid * 0.45)} ` +
          `L ${pt(0, -rMid * 0.56)} ` +
          `L ${pt(-R * 0.10 * wScale, -rMid * 0.45)} ` +
          `L ${pt(-R * 0.08 * wScale, -R * 0.48)} ` +
          `L ${pt(-R * 0.30 * wScale, -R * 0.44)} ` +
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
  }

  // ---------------------------------------------------------------------------
  // CONSTRUCTION GUIDES (Compass circles, golden ratio ticks, symmetry axes)
  // ---------------------------------------------------------------------------
  function buildGuides(params, theme) {
    const strokeCol = theme.crestStroke || theme.accentHex || '#e5b85c';
    const accCol = theme.accentHex || strokeCol;
    const sym = clamp(Math.round(params.symmetry), 2, 24);
    const scale = params.scale;
    const rot = params.rotation;

    const radii = [92, 67, 67 / 1.618, 17];
    let g = `<g class="kamon-guides" fill="none" stroke="${escAttr(strokeCol)}" stroke-linecap="round">`;
    g += `<g transform="rotate(${fmt(rot)}) scale(${fmt(scale)})">`;

    for (let i = 0; i < radii.length; i++) {
      g += `<circle cx="0" cy="0" r="${fmt(radii[i])}" stroke-width="0.65" stroke-dasharray="2.4 2.4" opacity="0.34"/>`;
    }

    // Symmetry axes
    const axisCount = Math.min(sym, 16);
    for (let i = 0; i < axisCount; i++) {
      const a = (360 * i) / axisCount;
      const p1 = polar(100, a);
      const p2 = polar(8, a);
      g += `<line x1="${fmt(p2.x)}" y1="${fmt(p2.y)}" x2="${fmt(p1.x)}" y2="${fmt(p1.y)}" stroke-width="0.55" stroke-dasharray="3.5 3" opacity="0.28"/>`;
    }

    // Outer compass degree ticks (outside crest)
    for (let i = 0; i < 24; i++) {
      const a = i * 15;
      const major = i % 6 === 0;
      const p0 = polar(major ? 96 : 99, a);
      const p1 = polar(105, a);
      g += `<line x1="${fmt(p0.x)}" y1="${fmt(p0.y)}" x2="${fmt(p1.x)}" y2="${fmt(p1.y)}" stroke="${escAttr(accCol)}" stroke-width="${major ? '0.9' : '0.5'}" opacity="${major ? '0.52' : '0.28'}"/>`;
    }

    // Center reticle
    g += `<line x1="-6" y1="0" x2="6" y2="0" stroke="${escAttr(accCol)}" stroke-width="0.65" opacity="0.5"/>`;
    g += `<line x1="0" y1="-6" x2="0" y2="6" stroke="${escAttr(accCol)}" stroke-width="0.65" opacity="0.5"/>`;
    g += `</g></g>`;
    return g;
  }

  // ---------------------------------------------------------------------------
  // SAMPLE POINTS NORMALIZER (strictly 28..36 points in [-100, 100])
  // ---------------------------------------------------------------------------
  function finalizeSamplePoints(frameSamples, motifSamples, params) {
    const targetCount = 32;
    const raw = [];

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

    // Fallback ring if somehow empty
    while (raw.length < targetCount) {
      const a = (360 * raw.length) / targetCount;
      const p = polar(70, a);
      const n = normalizeVec(p.x, p.y);
      raw.push({ x: p.x, y: p.y, nx: n.nx, ny: n.ny });
    }

    const out = [];
    for (let i = 0; i < targetCount; i++) {
      const item = raw[i];
      const scaled = {
        x: safeNum(item.x, 0) * params.scale,
        y: safeNum(item.y, 0) * params.scale,
      };
      const rotP = rotatePoint(scaled, params.rotation);
      const rotN = rotatePoint({ x: safeNum(item.nx, 0), y: safeNum(item.ny, -1) }, params.rotation);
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

  // ---------------------------------------------------------------------------
  // JAPANESE NAMING, READING, AND ORIGIN STORY
  // ---------------------------------------------------------------------------
  const KANJI_NUMS = {
    2: '二', 3: '三', 4: '四', 5: '五', 6: '六', 7: '七', 8: '八',
    9: '九', 10: '十', 11: '十一', 12: '十二', 13: '十三', 14: '十四',
    15: '十五', 16: '十六', 17: '十七', 18: '十八', 19: '十九', 20: '二十',
    21: '二十一', 22: '二十二', 23: '二十三', 24: '二十四',
  };

  const KANA_NUMS_TSU = {
    2: 'ふたつ', 3: 'みつ', 4: 'よつ', 5: 'いつつ', 6: 'むつ', 7: 'ななつ', 8: 'やつ',
  };

  const KANA_NUMS_KIKU = {
    6: 'むつ', 8: 'やえ', 10: 'とお', 12: 'じゅうに', 14: 'じゅうし',
    16: 'じゅうろく', 18: 'じゅうはち', 20: 'にじゅう', 24: 'にじゅうし',
  };

  const CORE_READINGS = {
    none: '',
    hoshi: 'ほしかく',
    hanabishi: 'はなびし',
    kotomoe: 'こともえ',
    ken: 'けんほうしゃ',
    kikusin: 'きくしん',
  };

  const FRAME_READINGS = {
    none: '',
    maru: 'まるに',
    double_maru: 'にじゅうまるに',
    sumikiri: 'すみきりかくに',
    hishi: 'ひしに',
    yukiwa: 'ゆきわに',
    mokko: 'もっこうに',
    hakkaku: 'はっかくに',
  };

  const FRAME_LORE = {
    none: '外郭を設けぬ開放の構えは、囚われなき気風と紋様そのものの純粋な威光を際立たせます。',
    maru: '外郭の「丸輪」は天地円満と永劫の調和を表し、内の紋章を護り包む王道の構えです。',
    double_maru: '「二重丸」の重層した輪郭は、幾重にも重なるご縁と盤石の守護を願う端正な外郭です。',
    sumikiri: '角を落とした「隅切り角」は、四方の角を立てぬ謙譲と邪気を払う武門の気概を示します。',
    hishi: '端正な「菱輪」は繁殖力豊かな菱の実に由来し、鋭敏な知性と家運の繁栄を象ります。',
    yukiwa: '結晶を象る「雪輪」は、雪解け水が豊穣をもたらす吉兆と清廉な美意識の象徴です。',
    mokko: '神紋にも通じる「木瓜」の四弁は、鳥の巣を象り子孫繁栄と家の安寧を寿ぎます。',
    hakkaku: '末広がりの「八角」は八方からの守護と完全性を象徴し、威厳ある秩序を授けます。',
  };

  function buildSecretOrnament(secretId, ctx) {
    const K = M.Koyomi;
    const secret = K && typeof K.getSecretById === 'function' ? K.getSecretById(secretId) : null;
    if (!secret) return '';

    const accent = ctx.accentCol || ctx.strokeCol || '#e5b85c';
    const strokeCol = ctx.strokeCol || ctx.fillCol || '#ffe7a8';
    const ornament = secret.ornament;
    let body = '';

    if (ornament === 'sun_rays') {
      body += `<circle cx="0" cy="0" r="97.00" ${strokeAttrs(accent, 0.95, 'opacity="0.55"')}/>`;
      for (let i = 0; i < 24; i++) {
        const ang = i * 15;
        const outerR = i % 2 === 0 ? 111 : 104;
        const p0 = polar(97.5, ang);
        const p1 = polar(outerR, ang);
        body += `<line x1="${fmt(p0.x)}" y1="${fmt(p0.y)}" x2="${fmt(p1.x)}" y2="${fmt(p1.y)}" ${strokeAttrs(strokeCol, i % 2 === 0 ? 1.55 : 0.95, `opacity="${i % 2 === 0 ? '0.82' : '0.50'}"`)}/>`;
      }
    } else if (ornament === 'lunar_halo') {
      body += `<circle cx="0" cy="0" r="100.00" ${strokeAttrs(strokeCol, 1.0, 'opacity="0.46"')}/>`;
      body += `<circle cx="0" cy="0" r="106.50" ${strokeAttrs(accent, 0.85, 'stroke-dasharray="4 5" opacity="0.52"')}/>`;
      // Sleek crescent silhouette crowning 12 o'clock
      const dMoon =
        `M -8.50 -101.00 A 8.5 8.5 0 1 1 8.50 -101.00 ` +
        `A 6.4 6.4 0 1 0 -8.50 -101.00 Z`;
      body += `<path d="${dMoon}" fill="${escAttr(strokeCol)}" opacity="0.88"/>`;
    } else if (ornament === 'dragon_ring') {
      body += `<circle cx="0" cy="0" r="100.50" ${strokeAttrs(accent, 1.0, 'opacity="0.42"')}/>`;
      for (let i = 0; i < 4; i++) {
        const deg = 45 + i * 90;
        const pA = polar(101, deg - 22);
        const pC1 = polar(111, deg - 8);
        const pC2 = polar(111, deg + 8);
        const pB = polar(101, deg + 22);
        body += `<path d="M ${pt(pA.x, pA.y)} C ${pt(pC1.x, pC1.y)} ${pt(pC2.x, pC2.y)} ${pt(pB.x, pB.y)}" ${strokeAttrs(strokeCol, 1.45, 'opacity="0.72"')}/>`;
        const bTip = polar(110.5, i * 90);
        const bL = polar(101.5, i * 90 - 5);
        const bR = polar(101.5, i * 90 + 5);
        body += `<path d="M ${pt(bL.x, bL.y)} L ${pt(bTip.x, bTip.y)} L ${pt(bR.x, bR.y)}" ${strokeAttrs(accent, 1.35, 'opacity="0.82"')}/>`;
      }
    } else if (ornament === 'phoenix_crown') {
      body += `<circle cx="0" cy="0" r="99.00" ${strokeAttrs(accent, 0.9, 'opacity="0.44"')}/>`;
      // Top phoenix flame crest at 12 o'clock and sweeping lower flank plumes
      const crown =
        `M 0.00 -112.00 C 5.50 -106.00 4.50 -101.50 0.00 -98.50 ` +
        `C -4.50 -101.50 -5.50 -106.00 0.00 -112.00 Z`;
      body += `<path d="${crown}" fill="${escAttr(strokeCol)}" opacity="0.88"/>`;
      for (let side = -1; side <= 1; side += 2) {
        const sDeg = side * 24;
        const pStart = polar(99, sDeg * 0.5);
        const pCtrl = polar(112, sDeg * 1.15);
        const pEnd = polar(101, sDeg * 1.75);
        body += `<path d="M ${pt(pStart.x, pStart.y)} Q ${pt(pCtrl.x, pCtrl.y)} ${pt(pEnd.x, pEnd.y)}" ${strokeAttrs(strokeCol, 1.4, 'opacity="0.76"')}/>`;

        const tStart = polar(100, 180 + side * 14);
        const tCtrl = polar(112, 180 + side * 32);
        const tEnd = polar(101, 180 + side * 48);
        body += `<path d="M ${pt(tStart.x, tStart.y)} Q ${pt(tCtrl.x, tCtrl.y)} ${pt(tEnd.x, tEnd.y)}" ${strokeAttrs(accent, 1.5, 'opacity="0.78"')}/>`;
      }
    } else if (ornament === 'petal_ring') {
      body += `<circle cx="0" cy="0" r="98.00" ${strokeAttrs(accent, 0.85, 'opacity="0.38"')}/>`;
      for (let i = 0; i < 8; i++) {
        const ang = i * 45 + 22.5;
        const dPetal =
          `M 0.00 -109.00 C 3.40 -105.00 3.20 -100.50 0.00 -99.50 ` +
          `C -3.20 -100.50 -3.40 -105.00 0.00 -109.00 Z`;
        body += `<path d="${dPetal}" transform="rotate(${fmt(ang)})" ${strokeAttrs(strokeCol, 1.15, 'opacity="0.80"')}/>`;
      }
    } else if (ornament === 'star_ring') {
      body += `<circle cx="0" cy="0" r="100.00" ${strokeAttrs(accent, 0.85, 'stroke-dasharray="2 4" opacity="0.45"')}/>`;
      const starAngles = [-58, -38, -20, -2, 18, 40, 60];
      let linePath = '';
      for (let i = 0; i < starAngles.length; i++) {
        const c = polar(105, starAngles[i]);
        linePath += (i === 0 ? `M ${pt(c.x, c.y)}` : ` L ${pt(c.x, c.y)}`);
      }
      body += `<path d="${linePath}" ${strokeAttrs(accent, 0.85, 'opacity="0.48"')}/>`;
      for (let i = 0; i < starAngles.length; i++) {
        const c = polar(105, starAngles[i]);
        const rStar = i === 3 ? 3.8 : 2.9;
        const dStar =
          `M ${pt(c.x, c.y - rStar)} L ${pt(c.x + rStar * 0.34, c.y - rStar * 0.34)} ` +
          `L ${pt(c.x + rStar, c.y)} L ${pt(c.x + rStar * 0.34, c.y + rStar * 0.34)} ` +
          `L ${pt(c.x, c.y + rStar)} L ${pt(c.x - rStar * 0.34, c.y + rStar * 0.34)} ` +
          `L ${pt(c.x - rStar, c.y)} L ${pt(c.x - rStar * 0.34, c.y - rStar * 0.34)} Z`;
        body += `<path d="${dStar}" fill="${escAttr(strokeCol)}" opacity="0.90"/>`;
      }
    }

    return body ? `<g class="kamon-secret-ornament">${body}</g>` : '';
  }

  function buildCrestMetadata(params, theme) {
    const K = M.Koyomi;
    const secret = params.secretId && K && typeof K.getSecretById === 'function'
      ? K.getSecretById(params.secretId)
      : null;
    if (secret) {
      return {
        crestName: secret.nameJa,
        readingNote: `秘紋 ・ ${secret.reading}`,
        originStory: secret.story,
      };
    }

    const motifObj = findById(MOTIFS, params.motif, 'tomoe');
    const frameObj = findById(FRAMES, params.frame, 'maru');
    const coreObj = findById(CORES, params.core, 'none');
    const sym = params.symmetry;
    const isOut = params.style === 'outline';
    const styleWord = isOut ? '陰' : '';
    const styleKana = isOut ? 'かげ' : '';

    let motifKanji = motifObj.nameJa;
    let motifKana = motifObj.nameJa;

    if (params.motif === 'tomoe') {
      const n = clamp(sym, 2, 8);
      const kNum = KANJI_NUMS[n] || String(n);
      motifKanji = `${kNum}つ巴`;
      motifKana = `${KANA_NUMS_TSU[n] || n}どもえ`;
    } else if (params.motif === 'katabami') {
      const swK = params.addSwords ? '剣' : '';
      const swR = params.addSwords ? 'けん' : '';
      const prefixN = sym !== 3 ? (KANJI_NUMS[sym] || sym) + 'つ' : '';
      const prefixR = sym !== 3 ? (KANA_NUMS_TSU[sym] || sym) : '';
      motifKanji = `${swK}${prefixN}片喰`;
      motifKana = `${swR}${prefixR}かたばみ`;
    } else if (params.motif === 'kikko') {
      motifKanji = `${params.doubleLayer ? '二重' : ''}亀甲`;
      motifKana = `${params.doubleLayer ? 'にじゅう' : ''}きっこう`;
    } else if (params.motif === 'ume') {
      const swK = params.addSwords ? '剣' : '';
      const swR = params.addSwords ? 'けん' : '';
      motifKanji = `${swK}梅鉢`;
      motifKana = `${swR}うめばち`;
    } else if (params.motif === 'sakura') {
      const dblK = params.doubleLayer ? '八重' : '';
      const dblR = params.doubleLayer ? 'やえ' : '';
      motifKanji = `${dblK}桜`;
      motifKana = `${dblR}さくら`;
    } else if (params.motif === 'asa') {
      motifKanji = '麻の葉';
      motifKana = 'あさのは';
    } else if (params.motif === 'uroko') {
      const n = clamp(sym, 2, 8);
      motifKanji = `${KANJI_NUMS[n] || n}つ鱗`;
      motifKana = `${KANA_NUMS_TSU[n] || n}うろこ`;
    } else if (params.motif === 'takanoha') {
      if (sym === 2) {
        motifKanji = '違い鷹の羽';
        motifKana = 'ちがいたかのは';
      } else {
        motifKanji = `${KANJI_NUMS[sym] || sym}つ鷹の羽`;
        motifKana = `${KANA_NUMS_TSU[sym] || sym}たかのは`;
      }
    } else if (params.motif === 'kiku') {
      const dblK = params.doubleLayer ? '八重' : '';
      const dblR = params.doubleLayer ? 'やえ' : '';
      const kNum = KANJI_NUMS[sym] || String(sym);
      const rNum = KANA_NUMS_KIKU[sym] || `${sym}`;
      motifKanji = `${dblK}${kNum}菊`;
      motifKana = `${dblR}${rNum}ぎく`;
    } else if (params.motif === 'seigaiha') {
      motifKanji = '青海波';
      motifKana = 'せいがいは';
    } else if (params.motif === 'shippo') {
      motifKanji = '七宝';
      motifKana = 'しっぽう';
    } else if (params.motif === 'tsuru') {
      if (sym === 2) {
        motifKanji = '対い鶴';
        motifKana = 'むかいつる';
      } else {
        motifKanji = `${KANJI_NUMS[sym] || sym}羽鶴`;
        motifKana = `${KANA_NUMS_TSU[sym] || sym}ばづる`;
      }
    }

    if (params.addSwords && params.motif !== 'katabami' && params.motif !== 'ume') {
      motifKanji = `剣${motifKanji}`;
      motifKana = `けん${motifKana}`;
    }

    const coreSuffix =
      params.frame === 'none' && params.core !== 'none'
        ? `に${coreObj.nameJa}`
        : '';
    const coreReadSuffix =
      params.frame === 'none' && params.core !== 'none'
        ? `に${CORE_READINGS[params.core] || coreObj.nameJa}`
        : '';

    const crestName = `${frameObj.prefixJa}${styleWord}${motifKanji}${coreSuffix}`;
    const styleLabel = isOut ? '陰紋' : '陽紋';
    const coreNote = params.core !== 'none' && params.frame !== 'none' ? ` ・ ${coreObj.nameJa}` : '';
    const readingNote = `${FRAME_READINGS[params.frame] || ''}${styleKana}${motifKana}${coreReadSuffix} ・ ${styleLabel}${coreNote}`;

    const seedExcerpt = params.seedText && params.seedText !== '紋綴' ? `「${params.seedText}」の言霊と` : '';
    const themeLabel = theme && theme.nameJa ? `${theme.nameJa}の趣` : '伝統の趣';
    const originStory =
      `${motifObj.desc} ${seedExcerpt}${themeLabel}を宿す${styleLabel}として仕立て、` +
      `${FRAME_LORE[params.frame] || FRAME_LORE.maru}`;

    return { crestName, readingNote, originStory };
  }

  // ---------------------------------------------------------------------------
  // MAIN GENERATOR
  // ---------------------------------------------------------------------------
  function generate(rawParams, themeArg) {
    const params = normalizeParams(rawParams);
    const theme = resolveTheme(params, themeArg);

    const ctx = {
      isOutline: params.style === 'outline',
      fillCol: theme.crestFill || '#f3cf7a',
      strokeCol: theme.crestStroke || theme.crestFill || '#ffe7a8',
      accentCol: theme.accentHex || '#e5b85c',
      sw: params.strokeWidth,
      doubleLayer: params.doubleLayer,
    };

    const defsList = [];
    const frameRes = buildFrame(params.frame, ctx);
    const motifRes = buildMotif(params.motif, params, frameRes.motifFit, ctx, defsList);
    const swordsMarkup = params.addSwords
      ? buildSwords(params.symmetry, motifRes.R, params.core !== 'none', ctx)
      : '';
    const coreMarkup = buildCore(params.core, frameRes.motifFit, params.symmetry, ctx);

    const defsMarkup = defsList.length ? `<defs>${defsList.join('')}</defs>` : '';
    const secretOrnament = params.secretId ? buildSecretOrnament(params.secretId, ctx) : '';
    const crestTransform = `rotate(${fmt(params.rotation)}) scale(${fmt(params.scale)})`;
    const crestBody = `<g transform="${crestTransform}">${secretOrnament}${frameRes.markup}${swordsMarkup}${motifRes.markup}${coreMarkup}</g>`;

    const innerMarkup = `<g class="kamon-crest">${defsMarkup}${crestBody}</g>`;
    const guideMarkup = buildGuides(params, theme);
    const svgMarkup = params.showGuides ? `${guideMarkup}${innerMarkup}` : innerMarkup;

    const pureSvgString =
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-120 -120 240 240" width="1024" height="1024">` +
      `${defsMarkup}<g class="kamon-crest">${crestBody}</g></svg>`;

    const samplePoints = finalizeSamplePoints(frameRes.samples, motifRes.samples, params);
    const meta = buildCrestMetadata(params, theme);

    return {
      svgMarkup: svgMarkup,
      innerMarkup: innerMarkup,
      guideMarkup: guideMarkup,
      pureSvgString: pureSvgString,
      samplePoints: samplePoints,
      crestName: meta.crestName,
      readingNote: meta.readingNote,
      originStory: meta.originStory,
    };
  }

  // ---------------------------------------------------------------------------
  // DETERMINISTIC SEED GENERATOR & RANDOM HARMONIOUS GENERATOR
  // ---------------------------------------------------------------------------
  const SYMMETRY_POOLS = {
    tomoe: [2, 3, 3, 4, 5],
    katabami: [3, 3, 3, 4, 5],
    kikko: [6, 6, 6, 8],
    ume: [5, 5, 5, 6],
    sakura: [5, 5, 5, 6],
    asa: [6, 6, 8],
    uroko: [3, 3, 3, 4, 6],
    takanoha: [2, 2, 2, 3, 4],
    kiku: [12, 16, 16, 20, 24],
    seigaiha: [4, 6, 6, 8],
    shippo: [4, 4, 4, 6],
    tsuru: [2, 2, 2, 3],
  };

  function buildHarmoniousParams(rng, seedText, keepThemeId) {
    const motifObj = MOTIFS[Math.floor(rng() * MOTIFS.length)] || { id: 'tomoe', defaultSymmetry: 3 };
    const frameObj = FRAMES[Math.floor(rng() * FRAMES.length)] || { id: 'maru' };
    const corePool =
      motifObj.id === 'seigaiha' || motifObj.id === 'tsuru'
        ? ['none', 'none', 'none', 'hoshi', 'kotomoe']
        : ['none', 'none', 'hoshi', 'hanabishi', 'kotomoe', 'ken', 'kikusin'];
    const coreId = corePool[Math.floor(rng() * corePool.length)];

    const symPool = SYMMETRY_POOLS[motifObj.id] || [motifObj.defaultSymmetry || 4];
    const symmetry = symPool[Math.floor(rng() * symPool.length)];

    const themeKeys = Object.keys(THEMES);
    const themeId =
      typeof keepThemeId === 'string' && THEMES[keepThemeId]
        ? keepThemeId
        : themeKeys[Math.floor(rng() * themeKeys.length)] || 'gold';
    const themeObj = THEMES[themeId] || THEMES.gold;

    const style = rng() < 0.72 ? 'solid' : 'outline';
    const addSwords =
      motifObj.id === 'katabami' || motifObj.id === 'ume'
        ? rng() < 0.45
        : rng() < 0.16;
    const doubleLayer =
      motifObj.id === 'kiku' || motifObj.id === 'sakura' || motifObj.id === 'kikko'
        ? rng() < 0.55
        : rng() < 0.28;

    const rotPool = [0, 0, 0, 0, 15, -15, 30, -30, 45];
    const rotation =
      motifObj.id === 'tsuru' || motifObj.id === 'takanoha'
        ? 0
        : rotPool[Math.floor(rng() * rotPool.length)];

    const scale = Number((0.88 + rng() * 0.08).toFixed(2));
    const strokeWidth = Number((2.2 + rng() * 1.4).toFixed(1));
    const plumeOptions = PLUME_MODES.map((pm) => pm.id).filter((id) => id !== 'none');
    const plumeMode =
      rng() < 0.55 && themeObj && themeObj.defaultPlume
        ? themeObj.defaultPlume
        : plumeOptions[Math.floor(rng() * plumeOptions.length)] || 'smolder';

    return {
      motif: motifObj.id,
      frame: frameObj.id,
      core: coreId,
      symmetry: symmetry,
      rotation: rotation,
      scale: scale,
      strokeWidth: strokeWidth,
      style: style,
      addSwords: addSwords,
      doubleLayer: doubleLayer,
      showGuides: false,
      seedText: seedText,
      theme: themeId,
      plumeMode: plumeMode,
      secretId: null,
    };
  }

  function fromSeedText(text, keepThemeId) {
    const clean = typeof text === 'string' && text.trim() ? text.trim() : '紋綴';
    const K = M.Koyomi;
    if (K && typeof K.matchSecretKeyword === 'function' && typeof K.buildSecretParams === 'function') {
      const secret = K.matchSecretKeyword(clean);
      if (secret) {
        return K.buildSecretParams(secret, clean);
      }
    }
    const seed = hashString(clean);
    const rng = mulberry32(seed);
    return buildHarmoniousParams(rng, clean, keepThemeId);
  }

  const POETIC_SEEDS = [
    '風林火山', '雪月花', '花鳥風月', '明鏡止水',
    '月下美人', '雲外蒼天', '百花繚乱', '金剛不壊',
    '星霜千年', '天衣無縫', '蒼海一粟', '紫電清霜',
  ];

  function randomCrest(keepThemeId) {
    const word = POETIC_SEEDS[Math.floor(Math.random() * POETIC_SEEDS.length)];
    return buildHarmoniousParams(Math.random, word, keepThemeId);
  }

  window.Montsuzuri.KamonEngine = {
    generate: generate,
    fromSeedText: fromSeedText,
    randomCrest: randomCrest,
  };
})();
