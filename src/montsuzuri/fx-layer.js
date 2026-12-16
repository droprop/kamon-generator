(function () {
  window.Montsuzuri = window.Montsuzuri || {};

  const UTIL = window.Montsuzuri.UTIL || {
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

  const { clamp, lerp, rand, hashString, mulberry32 } = UTIL;

  function resolveTheme(theme) {
    const THEMES = window.Montsuzuri.THEMES || {};
    if (typeof theme === 'string' && THEMES[theme]) return THEMES[theme];
    if (theme && typeof theme === 'object' && theme.id) return theme;
    return (
      THEMES.gold || {
        id: 'gold',
        isLightPaper: false,
        bgTopRgb: [0.045, 0.04, 0.06],
        bgBotRgb: [0.014, 0.012, 0.02],
        crestFill: '#f3cf7a',
        crestStroke: '#ffe7a8',
        accentHex: '#e5b85c',
        particleColors: ['#ffe69c', '#e6b84c', '#fff3cc', '#b8862d'],
      }
    );
  }

  function pickColor(theme, fallback) {
    const list = theme && Array.isArray(theme.particleColors) && theme.particleColors.length
      ? theme.particleColors
      : [fallback || '#ffe69c'];
    return list[Math.floor(Math.random() * list.length)];
  }

  function rgb01ToCss(rgb, fallbackCss) {
    if (!Array.isArray(rgb) || rgb.length < 3) return fallbackCss || '#0a090e';
    const r = Math.round(clamp(rgb[0], 0, 1) * 255);
    const g = Math.round(clamp(rgb[1], 0, 1) * 255);
    const b = Math.round(clamp(rgb[2], 0, 1) * 255);
    return `rgb(${r}, ${g}, ${b})`;
  }

  function prepareSvgString(svgString, targetSize) {
    if (typeof svgString !== 'string' || svgString.indexOf('<svg') === -1) {
      throw new Error('有効なSVG文字列が指定されていません。');
    }
    const size = clamp(Math.round(Number.isFinite(targetSize) ? targetSize : 1024), 64, 4096);
    return svgString.replace(/<svg\b([^>]*)>/i, function (_match, attrs) {
      let updated = attrs || '';
      const selfClosing = /\/\s*$/.test(updated);
      if (selfClosing) {
        updated = updated.replace(/\/\s*$/, '');
      }
      if (!/\bxmlns\s*=/i.test(updated)) {
        updated += ' xmlns="http://www.w3.org/2000/svg"';
      }
      if (/\bwidth\s*=/i.test(updated)) {
        updated = updated.replace(/\bwidth\s*=\s*(['"])[^'"]*\1/i, `width="${size}"`);
      } else {
        updated += ` width="${size}"`;
      }
      if (/\bheight\s*=/i.test(updated)) {
        updated = updated.replace(/\bheight\s*=\s*(['"])[^'"]*\1/i, `height="${size}"`);
      } else {
        updated += ` height="${size}"`;
      }
      return `<svg${updated}${selfClosing ? ' /' : ''}>`;
    });
  }

  function loadSvgAsImage(svgString, targetSize) {
    const normalized = prepareSvgString(svgString, targetSize);
    const blob = new Blob([normalized], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);

    return new Promise(function (resolve, reject) {
      const img = new Image();
      img.onload = function () {
        URL.revokeObjectURL(url);
        resolve(img);
      };
      img.onerror = function () {
        URL.revokeObjectURL(url);
        reject(new Error('SVGのラスタライズに失敗しました。'));
      };
      img.src = url;
    });
  }

  function canvasToPngBlob(canvas) {
    return new Promise(function (resolve, reject) {
      if (!canvas || typeof canvas.toBlob !== 'function') {
        reject(new Error('Canvas PNG変換に対応していません。'));
        return;
      }
      try {
        canvas.toBlob(function (blob) {
          if (blob) {
            resolve(blob);
          } else {
            reject(new Error('PNG Blobの生成に失敗しました。'));
          }
        }, 'image/png');
      } catch (err) {
        reject(err);
      }
    });
  }

  function parseStageCenter(stageCenterNorm) {
    if (Array.isArray(stageCenterNorm) && stageCenterNorm.length >= 2) {
      return {
        nx: clamp(Number(stageCenterNorm[0]), 0.1, 0.9),
        ny: clamp(Number(stageCenterNorm[1]), 0.1, 0.9),
      };
    }
    if (stageCenterNorm && typeof stageCenterNorm === 'object') {
      const rawX = stageCenterNorm.x !== undefined ? stageCenterNorm.x : stageCenterNorm.nx;
      const rawY = stageCenterNorm.y !== undefined ? stageCenterNorm.y : stageCenterNorm.ny;
      return {
        nx: clamp(Number.isFinite(rawX) ? rawX : 0.5, 0.1, 0.9),
        ny: clamp(Number.isFinite(rawY) ? rawY : 0.5, 0.1, 0.9),
      };
    }
    return { nx: 0.5, ny: 0.5 };
  }

  function drawCoverImage(ctx, src, destW, destH) {
    const sw = src.width || src.videoWidth || 0;
    const sh = src.height || src.videoHeight || 0;
    if (sw <= 0 || sh <= 0) return false;

    const srcAspect = sw / sh;
    const dstAspect = destW / destH;
    let drawW = destW;
    let drawH = destH;
    let offsetX = 0;
    let offsetY = 0;

    if (srcAspect > dstAspect) {
      drawH = destH;
      drawW = destH * srcAspect;
      offsetX = (destW - drawW) * 0.5;
    } else {
      drawW = destW;
      drawH = destW / srcAspect;
      offsetY = (destH - drawH) * 0.5;
    }

    ctx.drawImage(src, offsetX, offsetY, drawW, drawH);
    return true;
  }

  const ROTATE_VERTICAL_CHARS = {
    'ー': true,
    '―': true,
    '—': true,
    '－': true,
    '〜': true,
    '～': true,
    '（': true,
    '）': true,
    '「': true,
    '」': true,
    '『': true,
    '』': true,
    '・': false,
    '：': true,
  };

  const SMALL_KANA = {
    'ぁ': true, 'ぃ': true, 'ぅ': true, 'ぇ': true, 'ぉ': true,
    'ゃ': true, 'ゅ': true, 'ょ': true, 'っ': true, 'ゎ': true,
    'ァ': true, 'ィ': true, 'ゥ': true, 'ェ': true, 'ォ': true,
    'ャ': true, 'ュ': true, 'ョ': true, 'ッ': true, 'ヮ': true,
  };

  function drawVerticalText(ctx, text, x, startY, maxBottomY, fontSize, lineStep, fontFamily, fillStyle, shadowColor) {
    const chars = Array.from(String(text || '').trim());
    if (!chars.length) return { endY: startY, colCount: 0 };

    const availH = Math.max(fontSize * 3, maxBottomY - startY);
    const maxCharsPerCol = Math.max(4, Math.floor(availH / lineStep));
    const colGap = fontSize * 1.48;

    ctx.save();
    ctx.font = `500 ${fontSize}px ${fontFamily}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = fillStyle;
    if (shadowColor) {
      ctx.shadowColor = shadowColor;
      ctx.shadowBlur = Math.round(fontSize * 0.35);
    }

    let col = 0;
    let row = 0;
    let lastY = startY;

    for (let i = 0; i < chars.length; i++) {
      const ch = chars[i];
      if (ch === '\n' || row >= maxCharsPerCol) {
        col += 1;
        row = 0;
        if (ch === '\n') continue;
      }

      const cx = x - col * colGap;
      const cy = startY + row * lineStep;
      lastY = Math.max(lastY, cy);

      if (ROTATE_VERTICAL_CHARS[ch]) {
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(Math.PI * 0.5);
        ctx.fillText(ch, 0, 0);
        ctx.restore();
      } else if (SMALL_KANA[ch]) {
        ctx.fillText(ch, cx + fontSize * 0.1, cy - fontSize * 0.08);
      } else if (ch === '、' || ch === '。') {
        ctx.fillText(ch, cx + fontSize * 0.28, cy - fontSize * 0.25);
      } else {
        ctx.fillText(ch, cx, cy);
      }
      row += 1;
    }

    ctx.restore();
    return { endY: lastY, colCount: col + 1 };
  }

  function roundedRectPath(ctx, x, y, w, h, r) {
    const rad = Math.max(0, Math.min(r, w * 0.5, h * 0.5));
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.lineTo(x + w - rad, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
    ctx.lineTo(x + w, y + h - rad);
    ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
    ctx.lineTo(x + rad, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
    ctx.lineTo(x, y + rad);
    ctx.quadraticCurveTo(x, y, x + rad, y);
    ctx.closePath();
  }

  function drawVermilionSeal(ctx, cx, cy, size, isLightPaper) {
    const rng = mulberry32(hashString('紋綴-hanko-seal'));
    const half = size * 0.5;
    const sealColor = isLightPaper ? '#b92f22' : '#c9382a';
    const paperTint = isLightPaper ? 'rgba(244, 237, 224, 0.72)' : 'rgba(18, 12, 12, 0.35)';

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-0.026);

    // Subtle soft backing behind stamp on dark lacquer so red cinnabar stays legible
    ctx.fillStyle = paperTint;
    roundedRectPath(ctx, -half - 2, -half - 2, size + 4, size + 4, 5);
    ctx.fill();

    // Hand-carved outer border
    ctx.strokeStyle = sealColor;
    ctx.lineWidth = Math.max(2.2, size * 0.072);
    roundedRectPath(ctx, -half, -half, size, size, Math.max(3, size * 0.08));
    ctx.stroke();

    // Subtle inner hairline
    const inset = size * 0.095;
    ctx.lineWidth = Math.max(0.8, size * 0.02);
    ctx.globalAlpha = 0.72;
    roundedRectPath(ctx, -half + inset, -half + inset, size - inset * 2, size - inset * 2, 2);
    ctx.stroke();

    // Seal kanji stacked vertically (紋 / 綴)
    ctx.globalAlpha = 0.94;
    ctx.fillStyle = sealColor;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const charSize = Math.round(size * 0.36);
    ctx.font = `700 ${charSize}px "Yu Mincho", "Hiragino Mincho ProN", "Noto Serif JP", serif`;
    ctx.fillText('紋', 0, -size * 0.18);
    ctx.fillText('綴', 0, size * 0.21);

    // Subtle aged cinnabar-ink grain speckles
    ctx.fillStyle = isLightPaper ? 'rgba(245, 238, 224, 0.38)' : 'rgba(12, 10, 12, 0.28)';
    for (let i = 0; i < 26; i++) {
      const sx = (rng() - 0.5) * size * 0.92;
      const sy = (rng() - 0.5) * size * 0.92;
      const sr = 0.5 + rng() * 1.1;
      ctx.fillRect(sx, sy, sr, sr);
    }

    ctx.restore();
  }

  class FXLayer {
    constructor(canvas) {
      this.canvas = canvas || null;
      this.ctx = this.canvas ? this.canvas.getContext('2d') : null;
      this.width = 1;
      this.height = 1;
      this.dpr = 1;
      this.particles = [];
      this.ripples = [];
      this.maxParticles = 300;
      this.maxRipples = 24;
      this._plumeAcc = 0;
      this._isClean = false;

      if (this.canvas) {
        const initW = this.canvas.clientWidth || this.canvas.width || 800;
        const initH = this.canvas.clientHeight || this.canvas.height || 600;
        this.resize(initW, initH);
      }
    }

    resize(w, h) {
      const safeW = Math.max(1, Math.round(Number.isFinite(w) ? w : 1));
      const safeH = Math.max(1, Math.round(Number.isFinite(h) ? h : 1));
      const isCompact = Math.min(safeW, safeH) <= 768;
      const dprCap = isCompact ? 1.5 : 1.75;
      const dpr = clamp((typeof window !== 'undefined' && window.devicePixelRatio) || 1, 1, dprCap);

      this.width = safeW;
      this.height = safeH;
      this.dpr = dpr;
      this.maxParticles = isCompact ? 180 : 300;
      this._isClean = false;

      if (this.canvas) {
        this.canvas.width = Math.round(safeW * dpr);
        this.canvas.height = Math.round(safeH * dpr);
      }
    }

    _pushParticle(p) {
      if (this.particles.length >= this.maxParticles) {
        this.particles.shift();
      }
      this.particles.push(p);
    }

    _pushRipple(r) {
      if (this.ripples.length >= this.maxRipples) {
        this.ripples.shift();
      }
      this.ripples.push(r);
    }

    _spawnThemedParticle(theme, x, y, vx, vy, opts) {
      const t = resolveTheme(theme);
      const o = opts || {};
      const speedScale = Number.isFinite(o.speedScale) ? o.speedScale : 1;
      const sizeScale = Number.isFinite(o.sizeScale) ? o.sizeScale : 1;
      const lifeScale = Number.isFinite(o.lifeScale) ? o.lifeScale : 1;

      if (t.id === 'crimson') {
        const isSpark = o.forceKind === 'spark' || Math.random() < 0.42;
        this._pushParticle({
          themeId: 'crimson',
          kind: isSpark ? 'spark' : 'ember',
          x: x,
          y: y,
          vx: vx * speedScale,
          vy: vy * speedScale,
          ax: rand(-12, 12),
          ay: o.ay !== undefined ? o.ay : rand(-140, -65),
          drag: isSpark ? rand(1.1, 2.0) : rand(0.65, 1.35),
          size: (isSpark ? rand(1.3, 2.8) : rand(2.2, 4.6)) * sizeScale,
          color: pickColor(t, '#ff7b3b'),
          alpha: isSpark ? rand(0.75, 1.0) : rand(0.58, 0.92),
          age: 0,
          life: rand(0.65, 1.65) * lifeScale,
          angle: Math.atan2(vy, vx),
          spin: rand(-3, 3),
          tumblePhase: rand(0, Math.PI * 2),
          tumbleSpeed: rand(6, 14),
          turbAmp: rand(45, 125),
          turbFreq: rand(2.8, 6.2),
          turbPhase: rand(0, Math.PI * 2),
          additive: true,
        });
        return;
      }

      if (t.id === 'sumi') {
        const colors = t.particleColors || ['#2a2c30', '#50555e', '#9a3628', '#15171a'];
        const useVermilion = Math.random() < 0.16;
        const color = useVermilion ? '#9a3628' : colors[Math.floor(Math.random() * colors.length)];
        this._pushParticle({
          themeId: 'sumi',
          kind: 'droplet',
          x: x,
          y: y,
          vx: vx * speedScale,
          vy: vy * speedScale,
          ax: 0,
          ay: o.ay !== undefined ? o.ay : rand(-10, 14),
          drag: rand(1.6, 3.0),
          size: rand(1.3, 3.4) * sizeScale,
          color: color,
          alpha: useVermilion ? rand(0.45, 0.72) : rand(0.32, 0.65),
          age: 0,
          life: rand(1.1, 2.6) * lifeScale,
          angle: rand(0, Math.PI * 2),
          spin: rand(-1.2, 1.2),
          tumblePhase: rand(0, Math.PI * 2),
          tumbleSpeed: rand(1.5, 3.5),
          turbAmp: rand(14, 38),
          turbFreq: rand(1.2, 2.8),
          turbPhase: rand(0, Math.PI * 2),
          additive: false,
        });
        return;
      }

      if (t.id === 'indigo') {
        const isBubble = o.forceKind === 'bubble' || (o.forceKind !== 'starlight' && Math.random() < 0.56);
        this._pushParticle({
          themeId: 'indigo',
          kind: isBubble ? 'bubble' : 'starlight',
          x: x,
          y: y,
          vx: vx * speedScale,
          vy: vy * speedScale,
          ax: 0,
          ay: o.ay !== undefined ? o.ay : (isBubble ? rand(-72, -32) : rand(-22, -6)),
          drag: isBubble ? rand(0.85, 1.55) : rand(1.2, 2.2),
          size: (isBubble ? rand(2.2, 5.4) : rand(1.5, 3.3)) * sizeScale,
          color: pickColor(t, '#7fd8ff'),
          alpha: isBubble ? rand(0.48, 0.84) : rand(0.55, 0.95),
          age: 0,
          life: rand(1.0, 2.4) * lifeScale,
          angle: rand(0, Math.PI * 2),
          spin: rand(-1.6, 1.6),
          tumblePhase: rand(0, Math.PI * 2),
          tumbleSpeed: rand(2.5, 6.0),
          turbAmp: isBubble ? rand(24, 58) : rand(14, 34),
          turbFreq: rand(1.8, 4.0),
          turbPhase: rand(0, Math.PI * 2),
          additive: !isBubble,
        });
        return;
      }

      // Default: 'gold' (fluttering gold leaf flecks + warm golden dust motes)
      const isFleck = o.forceKind === 'fleck' || (o.forceKind !== 'dust' && Math.random() < 0.55);
      this._pushParticle({
        themeId: 'gold',
        kind: isFleck ? 'fleck' : 'dust',
        x: x,
        y: y,
        vx: vx * speedScale,
        vy: vy * speedScale,
        ax: 0,
        ay: o.ay !== undefined ? o.ay : (isFleck ? rand(-24, 28) : rand(-42, -12)),
        drag: isFleck ? rand(1.1, 2.1) : rand(1.3, 2.4),
        size: (isFleck ? rand(2.6, 5.6) : rand(1.3, 3.0)) * sizeScale,
        color: pickColor(t, '#ffe69c'),
        alpha: isFleck ? rand(0.68, 0.96) : rand(0.50, 0.88),
        age: 0,
        life: rand(1.1, 2.5) * lifeScale,
        angle: rand(0, Math.PI * 2),
        spin: rand(-3.6, 3.6),
        tumblePhase: rand(0, Math.PI * 2),
        tumbleSpeed: rand(4.5, 11.0),
        turbAmp: isFleck ? rand(32, 74) : rand(16, 40),
        turbFreq: rand(1.6, 3.8),
        turbPhase: rand(0, Math.PI * 2),
        additive: !isFleck,
        isDiamond: Math.random() < 0.52,
      });
    }

    triggerBurst(cx, cy, radiusPx, samplePoints, theme) {
      const t = resolveTheme(theme);
      const safeCx = Number.isFinite(cx) ? cx : this.width * 0.5;
      const safeCy = Number.isFinite(cy) ? cy : this.height * 0.5;
      const safeRadius = Number.isFinite(radiusPx) && radiusPx > 0
        ? radiusPx
        : Math.min(this.width, this.height) * 0.28;
      const scale = safeRadius / 92;

      const pts = Array.isArray(samplePoints) && samplePoints.length > 0
        ? samplePoints
        : null;

      const targetSparks = this.width <= 768 ? 58 : 88;
      const maxSpawned = targetSparks + 10;
      if (pts) {
        const stride = Math.max(1, Math.floor(pts.length / targetSparks));
        let spawned = 0;
        for (let i = 0; i < pts.length && spawned < maxSpawned; i += stride) {
          const pt = pts[i];
          let lx = 0;
          let ly = 0;
          if (Array.isArray(pt) && pt.length >= 2) {
            lx = Number(pt[0]);
            ly = Number(pt[1]);
          } else if (pt && typeof pt === 'object') {
            lx = Number(pt.x);
            ly = Number(pt.y);
          }
          if (!Number.isFinite(lx) || !Number.isFinite(ly)) continue;

          const px = safeCx + lx * scale;
          const py = safeCy + ly * scale;
          const dx = px - safeCx;
          const dy = py - safeCy;
          const dist = Math.hypot(dx, dy);
          const angle = dist > 0.5 ? Math.atan2(dy, dx) : rand(0, Math.PI * 2);
          const nx = Math.cos(angle);
          const ny = Math.sin(angle);
          const tx = -ny;
          const ty = nx;

          const outwardSpeed = rand(70, 220);
          const swirlSpeed = rand(-45, 45);
          const vx = nx * outwardSpeed + tx * swirlSpeed;
          const vy = ny * outwardSpeed + ty * swirlSpeed;

          this._spawnThemedParticle(t, px, py, vx, vy, {
            sizeScale: rand(0.85, 1.28),
            lifeScale: rand(0.85, 1.3),
            ay: t.id === 'crimson' ? rand(-110, -40) : t.id === 'sumi' ? rand(-6, 10) : rand(-28, 12),
          });
          spawned += 1;
        }
      } else {
        const ringCount = this.width <= 768 ? 44 : 64;
        for (let i = 0; i < ringCount; i++) {
          const angle = (i / ringCount) * Math.PI * 2 + rand(-0.08, 0.08);
          const r = safeRadius * rand(0.55, 0.98);
          const px = safeCx + Math.cos(angle) * r;
          const py = safeCy + Math.sin(angle) * r;
          const speed = rand(80, 210);
          this._spawnThemedParticle(t, px, py, Math.cos(angle) * speed, Math.sin(angle) * speed, {
            sizeScale: rand(0.9, 1.25),
            lifeScale: rand(0.9, 1.25),
          });
        }
      }

      // Subtle inner core particles radiating from center
      for (let i = 0; i < 16; i++) {
        const angle = rand(0, Math.PI * 2);
        const speed = rand(40, 140);
        this._spawnThemedParticle(
          t,
          safeCx + rand(-6, 6),
          safeCy + rand(-6, 6),
          Math.cos(angle) * speed,
          Math.sin(angle) * speed,
          { sizeScale: 0.9, lifeScale: 0.9 }
        );
      }

      // Expanding ink / light wave rings
      const isLight = Boolean(t.isLightPaper);
      const primaryColor = isLight ? '#24272d' : (t.crestStroke || '#ffe7a8');
      const secondaryColor = isLight ? '#a83326' : (t.accentHex || '#e5b85c');

      this._pushRipple({
        x: safeCx,
        y: safeCy,
        startR: safeRadius * 0.45,
        r: safeRadius * 0.45,
        maxR: safeRadius * 2.15,
        age: 0,
        life: 0.92,
        lineWidth: 2.5,
        alpha: isLight ? 0.34 : 0.62,
        color: primaryColor,
        additive: !isLight,
      });

      this._pushRipple({
        x: safeCx,
        y: safeCy,
        startR: safeRadius * 0.28,
        r: safeRadius * 0.28,
        maxR: safeRadius * 1.55,
        age: 0,
        life: 1.22,
        lineWidth: 1.5,
        alpha: isLight ? 0.28 : 0.48,
        color: secondaryColor,
        additive: !isLight,
      });
    }

    triggerResonanceRipple(cx, cy, radiusPx, theme) {
      const t = resolveTheme(theme);
      const safeCx = Number.isFinite(cx) ? cx : this.width * 0.5;
      const safeCy = Number.isFinite(cy) ? cy : this.height * 0.5;
      const safeRadius = Number.isFinite(radiusPx) && radiusPx > 0
        ? radiusPx
        : Math.min(this.width, this.height) * 0.28;
      const isLight = Boolean(t.isLightPaper);

      this._pushRipple({
        x: safeCx,
        y: safeCy,
        startR: safeRadius * 0.72,
        r: safeRadius * 0.72,
        maxR: safeRadius * 1.48,
        age: 0,
        life: 0.72,
        lineWidth: 1.4,
        alpha: isLight ? 0.24 : 0.42,
        color: isLight ? '#24272d' : (t.crestStroke || t.accentHex || '#ffe7a8'),
        additive: !isLight,
      });
    }

    triggerSecretBurst(cx, cy, radiusPx, samplePoints, theme) {
      this.triggerBurst(cx, cy, radiusPx, samplePoints, theme);

      const t = resolveTheme(theme);
      const safeCx = Number.isFinite(cx) ? cx : this.width * 0.5;
      const safeCy = Number.isFinite(cy) ? cy : this.height * 0.5;
      const safeRadius = Number.isFinite(radiusPx) && radiusPx > 0
        ? radiusPx
        : Math.min(this.width, this.height) * 0.28;
      const isLight = Boolean(t.isLightPaper);

      this._pushRipple({
        x: safeCx,
        y: safeCy,
        startR: safeRadius * 0.2,
        r: safeRadius * 0.2,
        maxR: safeRadius * 2.65,
        age: 0,
        life: 1.45,
        lineWidth: 2.0,
        alpha: isLight ? 0.32 : 0.65,
        color: t.crestStroke || '#ffe7a8',
        additive: !isLight,
      });

      const sparkCount = 14;
      for (let i = 0; i < sparkCount; i++) {
        const angle = (i / sparkCount) * Math.PI * 2;
        const r = safeRadius * 1.06;
        const px = safeCx + Math.cos(angle) * r;
        const py = safeCy + Math.sin(angle) * r;
        const speed = rand(95, 220);
        this._spawnThemedParticle(t, px, py, Math.cos(angle) * speed, Math.sin(angle) * speed, {
          forceKind: t.id === 'gold' ? 'fleck' : t.id === 'indigo' ? 'starlight' : undefined,
          sizeScale: 1.15,
          lifeScale: 1.25,
        });
      }
    }

    emitPlumeSparks(cx, bottomY, theme, mode, dt, power) {
      const safeDt = clamp(Number.isFinite(dt) ? dt : 0, 0, 0.1);
      if (safeDt <= 0 || mode === 'none') return;

      const t = resolveTheme(theme);
      const safeCx = Number.isFinite(cx) ? cx : this.width * 0.5;
      const safeBottomY = Number.isFinite(bottomY) ? bottomY : this.height * 0.85;
      const safePower = clamp(Number.isFinite(power) ? power : 1.0, 0, 3.0);
      if (safePower <= 0.01) return;

      let rate = 16;
      let spreadX = Math.max(40, Math.min(this.width, this.height) * 0.16);
      let spreadY = 18;
      let minVy = -110;
      let maxVy = -50;
      let vxRange = 28;
      let sizeScale = 0.92;
      let lifeScale = 1.0;

      if (mode === 'eruption') {
        rate = 46;
        spreadX = Math.max(48, Math.min(this.width, this.height) * 0.19);
        spreadY = 24;
        minVy = -250;
        maxVy = -115;
        vxRange = 54;
        sizeScale = 1.08;
        lifeScale = 0.92;
      } else if (mode === 'contour') {
        rate = 14;
        spreadX = Math.max(64, Math.min(this.width, this.height) * 0.24);
        spreadY = Math.max(36, Math.min(this.width, this.height) * 0.16);
        minVy = -55;
        maxVy = -16;
        vxRange = 26;
        sizeScale = 0.82;
        lifeScale = 1.25;
      } else {
        // 'smolder'
        rate = 18;
        spreadX = Math.max(44, Math.min(this.width, this.height) * 0.15);
        spreadY = 16;
        minVy = -115;
        maxVy = -45;
        vxRange = 28;
        sizeScale = 0.88;
        lifeScale = 1.1;
      }

      this._plumeAcc = Math.min(this._plumeAcc + rate * safePower * safeDt, 12);
      const count = Math.floor(this._plumeAcc);
      this._plumeAcc -= count;

      for (let i = 0; i < count; i++) {
        const px = safeCx + rand(-spreadX, spreadX);
        const py = safeBottomY - rand(0, spreadY);
        const vx = rand(-vxRange, vxRange);
        const vy = rand(minVy, maxVy);
        this._spawnThemedParticle(t, px, py, vx, vy, {
          sizeScale: sizeScale,
          lifeScale: lifeScale,
        });
      }
    }

    addPointerSpark(x, y, vx, vy, theme) {
      if (!Number.isFinite(x) || !Number.isFinite(y)) return;
      const safeVx = Number.isFinite(vx) ? vx : 0;
      const safeVy = Number.isFinite(vy) ? vy : 0;
      const speed = Math.hypot(safeVx, safeVy);
      if (speed < 18 && Math.random() > 0.22) return;

      const t = resolveTheme(theme);
      const count = speed > 650 ? 2 : 1;

      for (let i = 0; i < count; i++) {
        const jitterVx = rand(-28, 28);
        const jitterVy = rand(-28, 28);
        this._spawnThemedParticle(
          t,
          x + rand(-4, 4),
          y + rand(-4, 4),
          safeVx * 0.16 + jitterVx,
          safeVy * 0.16 + jitterVy,
          {
            sizeScale: rand(0.62, 0.88),
            lifeScale: rand(0.52, 0.82),
          }
        );
      }
    }

    step(dt) {
      const safeDt = clamp(Number.isFinite(dt) ? dt : 0, 0, 0.1);
      if (safeDt <= 0) return;

      let pWrite = 0;
      for (let i = 0; i < this.particles.length; i++) {
        const p = this.particles[i];
        p.age += safeDt;
        if (p.age >= p.life) continue;

        const tPhase = p.turbPhase + p.age * p.turbFreq;
        const fx = Math.sin(tPhase) * p.turbAmp;
        const fy = Math.cos(tPhase * 0.73 + 1.3) * (p.turbAmp * 0.35);

        p.vx += (p.ax + fx) * safeDt;
        p.vy += (p.ay + fy) * safeDt;

        const damp = Math.exp(-p.drag * safeDt);
        p.vx *= damp;
        p.vy *= damp;

        p.x += p.vx * safeDt;
        p.y += p.vy * safeDt;

        p.angle += p.spin * safeDt;
        p.tumblePhase += p.tumbleSpeed * safeDt;

        this.particles[pWrite++] = p;
      }
      this.particles.length = pWrite;

      let rWrite = 0;
      for (let i = 0; i < this.ripples.length; i++) {
        const r = this.ripples[i];
        r.age += safeDt;
        if (r.age >= r.life) continue;

        const progress = clamp(r.age / r.life, 0, 1);
        const eased = 1 - Math.pow(1 - progress, 3);
        r.r = lerp(r.startR, r.maxR, eased);

        this.ripples[rWrite++] = r;
      }
      this.ripples.length = rWrite;
    }

    _drawParticle(ctx, p, timeSec) {
      const progress = clamp(p.age / p.life, 0, 1);
      const fadeIn = clamp(progress / 0.12, 0, 1);
      const fadeOut = Math.pow(1 - progress, 1.35);
      const alpha = clamp(p.alpha * fadeIn * fadeOut, 0, 1);
      if (alpha <= 0.008) return;
      if (!Number.isFinite(p.x) || !Number.isFinite(p.y) || !Number.isFinite(p.size)) return;

      if (p.kind === 'fleck') {
        const tumble = Math.cos(p.tumblePhase + timeSec * 1.4);
        const scaleX = 0.16 + 0.84 * Math.abs(tumble);
        const glint = Math.pow(Math.abs(tumble), 4);
        const s = p.size;

        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.angle);
        ctx.scale(scaleX, 1);
        ctx.globalAlpha = alpha;
        ctx.fillStyle = p.color;

        ctx.beginPath();
        if (p.isDiamond) {
          ctx.moveTo(0, -s * 1.2);
          ctx.lineTo(s * 0.9, 0);
          ctx.lineTo(0, s * 1.2);
          ctx.lineTo(-s * 0.9, 0);
          ctx.closePath();
        } else {
          ctx.rect(-s * 0.8, -s * 0.8, s * 1.6, s * 1.6);
        }
        ctx.fill();

        if (glint > 0.62) {
          ctx.globalAlpha = alpha * (glint - 0.62) * 1.85;
          ctx.fillStyle = '#fff9df';
          ctx.fill();
        }
        ctx.restore();
        return;
      }

      if (p.kind === 'ember') {
        const speed = Math.hypot(p.vx, p.vy);
        const streak = clamp(speed * 0.04, p.size * 1.2, p.size * 4.5);
        const moveAngle = speed > 1 ? Math.atan2(p.vy, p.vx) : -Math.PI * 0.5;

        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(moveAngle);

        ctx.globalAlpha = alpha * 0.42;
        ctx.strokeStyle = p.color;
        ctx.lineWidth = p.size * 1.65;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(-streak, 0);
        ctx.lineTo(streak * 0.3, 0);
        ctx.stroke();

        ctx.globalAlpha = alpha;
        ctx.strokeStyle = '#fff1c9';
        ctx.lineWidth = Math.max(0.9, p.size * 0.65);
        ctx.beginPath();
        ctx.moveTo(-streak * 0.55, 0);
        ctx.lineTo(streak * 0.25, 0);
        ctx.stroke();
        ctx.restore();
        return;
      }

      if (p.kind === 'spark' || p.kind === 'dust') {
        const twinkle = 0.72 + 0.28 * Math.sin(p.tumblePhase + timeSec * 2.0);
        ctx.save();
        ctx.fillStyle = p.color;
        ctx.globalAlpha = alpha * 0.28 * twinkle;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * 2.2, 0, Math.PI * 2);
        ctx.fill();

        ctx.globalAlpha = alpha * twinkle;
        ctx.fillStyle = p.kind === 'spark' ? '#fff7d6' : p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * 0.85, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        return;
      }

      if (p.kind === 'droplet') {
        ctx.save();
        ctx.fillStyle = p.color;
        ctx.globalAlpha = alpha * 0.26;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * 1.45, 0, Math.PI * 2);
        ctx.fill();

        ctx.globalAlpha = alpha;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * 0.85, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        return;
      }

      if (p.kind === 'bubble') {
        const shimmer = 0.8 + 0.2 * Math.sin(p.tumblePhase);
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.globalAlpha = alpha * 0.14 * shimmer;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(0, 0, p.size, 0, Math.PI * 2);
        ctx.fill();

        ctx.globalAlpha = alpha * 0.78 * shimmer;
        ctx.strokeStyle = p.color;
        ctx.lineWidth = Math.max(0.9, p.size * 0.24);
        ctx.beginPath();
        ctx.arc(0, 0, p.size, 0, Math.PI * 2);
        ctx.stroke();

        // Crisp upper-left water reflection dot/arc
        ctx.globalAlpha = alpha * 0.92;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = Math.max(0.8, p.size * 0.22);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(0, 0, p.size * 0.62, -Math.PI * 0.85, -Math.PI * 0.45);
        ctx.stroke();
        ctx.restore();
        return;
      }

      // 'starlight'
      const pulse = 0.65 + 0.35 * Math.sin(p.tumblePhase + timeSec * 2.6);
      const r = p.size * 2.0 * pulse;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.angle * 0.4);
      ctx.globalAlpha = alpha * 0.24 * pulse;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.9, 0, Math.PI * 2);
      ctx.fill();

      ctx.globalAlpha = alpha * pulse;
      ctx.strokeStyle = '#effaff';
      ctx.lineWidth = Math.max(0.8, p.size * 0.36);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-r, 0);
      ctx.lineTo(r, 0);
      ctx.moveTo(0, -r);
      ctx.lineTo(0, r);
      ctx.stroke();
      ctx.restore();
    }

    _drawRipple(ctx, r) {
      const progress = clamp(r.age / r.life, 0, 1);
      const alpha = clamp(r.alpha * Math.pow(1 - progress, 1.8), 0, 1);
      if (alpha <= 0.005 || !Number.isFinite(r.r) || r.r <= 0.5) return;

      ctx.save();
      ctx.strokeStyle = r.color;
      ctx.lineCap = 'round';

      if (r.additive) {
        ctx.globalAlpha = alpha * 0.28;
        ctx.lineWidth = r.lineWidth * (1 + progress * 1.4) * 2.4;
        ctx.beginPath();
        ctx.arc(r.x, r.y, r.r, 0, Math.PI * 2);
        ctx.stroke();
      }

      ctx.globalAlpha = alpha;
      ctx.lineWidth = Math.max(0.6, r.lineWidth * (1 - progress * 0.45));
      ctx.beginPath();
      ctx.arc(r.x, r.y, r.r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    render(timeSec, theme) {
      if (!this.ctx) return;
      if (this.particles.length === 0 && this.ripples.length === 0) {
        if (this._isClean) return;
        const cleanCtx = this.ctx;
        cleanCtx.save();
        cleanCtx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
        cleanCtx.clearRect(0, 0, this.width, this.height);
        cleanCtx.restore();
        this._isClean = true;
        return;
      }
      this._isClean = false;

      const t = resolveTheme(theme);
      const safeTime = Number.isFinite(timeSec) ? timeSec : 0;
      const ctx = this.ctx;

      ctx.save();
      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      ctx.clearRect(0, 0, this.width, this.height);

      // Pass 1: Normal alpha blending (gold flecks, sumi droplets, indigo bubbles, dark ripples)
      ctx.globalCompositeOperation = 'source-over';
      for (let i = 0; i < this.ripples.length; i++) {
        const r = this.ripples[i];
        if (!r.additive || t.isLightPaper) {
          this._drawRipple(ctx, r);
        }
      }
      for (let i = 0; i < this.particles.length; i++) {
        const p = this.particles[i];
        if (!p.additive || t.isLightPaper) {
          this._drawParticle(ctx, p, safeTime);
        }
      }

      // Pass 2: Additive glow blending (crimson embers/sparks, golden dust, starlight, light ripples)
      if (!t.isLightPaper) {
        ctx.globalCompositeOperation = 'lighter';
        for (let i = 0; i < this.ripples.length; i++) {
          const r = this.ripples[i];
          if (r.additive) {
            this._drawRipple(ctx, r);
          }
        }
        for (let i = 0; i < this.particles.length; i++) {
          const p = this.particles[i];
          if (p.additive) {
            this._drawParticle(ctx, p, safeTime);
          }
        }
      }

      ctx.restore();
    }

    async exportPurePNG(pureSvgString, size = 1024) {
      const targetSize = clamp(Math.round(Number.isFinite(size) ? size : 1024), 64, 4096);
      const img = await loadSvgAsImage(pureSvgString, targetSize);

      const offscreen = document.createElement('canvas');
      offscreen.width = targetSize;
      offscreen.height = targetSize;
      const ctx = offscreen.getContext('2d');
      if (!ctx) {
        throw new Error('オフスクリーンCanvasの生成に失敗しました。');
      }

      ctx.clearRect(0, 0, targetSize, targetSize);
      ctx.drawImage(img, 0, 0, targetSize, targetSize);

      return await canvasToPngBlob(offscreen);
    }

    async exportPosterPNG(options) {
      const opts = options || {};
      const t = resolveTheme(opts.theme);
      const W = clamp(Math.round(Number.isFinite(opts.width) ? opts.width : 1600), 320, 4096);
      const H = clamp(Math.round(Number.isFinite(opts.height) ? opts.height : 1000), 320, 4096);
      const center = parseStageCenter(opts.stageCenterNorm);
      const cx = center.nx * W;
      const cy = center.ny * H;

      const offscreen = document.createElement('canvas');
      offscreen.width = W;
      offscreen.height = H;
      const ctx = offscreen.getContext('2d');
      if (!ctx) {
        throw new Error('ポスター用Canvasの生成に失敗しました。');
      }

      // 1. Background gradient + optional fluidCanvas layer
      const bgGrad = ctx.createLinearGradient(0, 0, 0, H);
      bgGrad.addColorStop(0, rgb01ToCss(t.bgTopRgb, '#0a090e'));
      bgGrad.addColorStop(1, rgb01ToCss(t.bgBotRgb, '#040407'));
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, W, H);

      let drewFluid = false;
      if (opts.fluidCanvas && opts.fluidCanvas.width > 0 && opts.fluidCanvas.height > 0) {
        try {
          drewFluid = drawCoverImage(ctx, opts.fluidCanvas, W, H);
        } catch (_err) {
          drewFluid = false;
        }
      }

      if (!drewFluid && !t.isLightPaper) {
        const radial = ctx.createRadialGradient(cx, cy, W * 0.04, cx, cy, Math.max(W, H) * 0.65);
        radial.addColorStop(0, 'rgba(255, 255, 255, 0.06)');
        radial.addColorStop(1, 'rgba(0, 0, 0, 0.25)');
        ctx.fillStyle = radial;
        ctx.fillRect(0, 0, W, H);
      }

      // Subtle dark/light frame vignette for balanced poster contrast
      const edgeVig = ctx.createRadialGradient(cx, cy, Math.min(W, H) * 0.3, cx, cy, Math.max(W, H) * 0.78);
      if (t.isLightPaper) {
        edgeVig.addColorStop(0, 'rgba(245, 239, 226, 0.0)');
        edgeVig.addColorStop(1, 'rgba(182, 168, 142, 0.26)');
      } else {
        edgeVig.addColorStop(0, 'rgba(0, 0, 0, 0.0)');
        edgeVig.addColorStop(1, 'rgba(2, 2, 5, 0.42)');
      }
      ctx.fillStyle = edgeVig;
      ctx.fillRect(0, 0, W, H);

      // 2. Crisp high-resolution Kamon SVG centered at stageCenterNorm
      const crestSize = Math.round(Math.min(W, H) * 0.64);
      if (typeof opts.pureSvgString === 'string' && opts.pureSvgString.indexOf('<svg') !== -1) {
        const svgImg = await loadSvgAsImage(opts.pureSvgString, crestSize);
        if (!t.isLightPaper) {
          ctx.save();
          const aura = ctx.createRadialGradient(cx, cy, crestSize * 0.1, cx, cy, crestSize * 0.62);
          aura.addColorStop(0, 'rgba(255, 245, 215, 0.08)');
          aura.addColorStop(1, 'rgba(0, 0, 0, 0)');
          ctx.fillStyle = aura;
          ctx.fillRect(cx - crestSize, cy - crestSize, crestSize * 2, crestSize * 2);
          ctx.restore();
        }
        ctx.drawImage(svgImg, cx - crestSize * 0.5, cy - crestSize * 0.5, crestSize, crestSize);
      }

      // 3. Delicate exhibition frame + vertical title + seed + vermilion seal
      const pad = Math.round(Math.min(W, H) * 0.036);
      const inkColor = t.isLightPaper ? '#1e2024' : '#f4ecd8';
      const subInkColor = t.isLightPaper ? 'rgba(42, 45, 50, 0.72)' : 'rgba(244, 236, 216, 0.72)';
      const borderColor = t.isLightPaper ? 'rgba(45, 48, 54, 0.24)' : 'rgba(245, 224, 175, 0.22)';
      const textShadow = t.isLightPaper ? null : 'rgba(0, 0, 0, 0.65)';
      const fontFamily = '"Yu Mincho", "Hiragino Mincho ProN", "Noto Serif JP", "MS PMincho", serif';

      ctx.save();
      ctx.strokeStyle = borderColor;
      ctx.lineWidth = Math.max(1, Math.round(Math.min(W, H) * 0.0014));
      ctx.strokeRect(pad, pad, W - pad * 2, H - pad * 2);
      ctx.restore();

      const scaleUnit = Math.min(W, H) / 1000;
      const sealSize = Math.round(56 * scaleUnit);
      const rightColX = W - pad - Math.round(58 * scaleUnit);
      const topStartY = pad + Math.round(56 * scaleUnit);
      const sealX = rightColX;
      const sealY = H - pad - Math.round(54 * scaleUnit);
      const titleMaxBottom = sealY - sealSize * 0.9 - Math.round(28 * scaleUnit);

      const crestName = String(opts.crestName || '紋綴').trim();
      const titleFontSize = Math.round((crestName.length > 10 ? 32 : 38) * scaleUnit);
      const titleRes = drawVerticalText(
        ctx,
        crestName,
        rightColX,
        topStartY,
        titleMaxBottom,
        titleFontSize,
        Math.round(titleFontSize * 1.24),
        fontFamily,
        inkColor,
        textShadow
      );

      const seedRaw = String(opts.seedText || '').trim();
      if (seedRaw) {
        const seedFontSize = Math.round(20 * scaleUnit);
        const seedX = rightColX - Math.round((titleRes.colCount * titleFontSize * 1.48) + 12 * scaleUnit);
        const seedStartY = topStartY + Math.round(24 * scaleUnit);
        drawVerticalText(
          ctx,
          `「${seedRaw}」`,
          seedX,
          seedStartY,
          sealY,
          seedFontSize,
          Math.round(seedFontSize * 1.28),
          fontFamily,
          subInkColor,
          textShadow
        );
      }

      // Traditional vermilion seal stamp (紋綴) in bottom-right corner
      drawVermilionSeal(ctx, sealX, sealY, sealSize, Boolean(t.isLightPaper));

      // Subtle atelier footer signature in bottom-left corner
      ctx.save();
      ctx.font = `500 ${Math.round(14 * scaleUnit)}px ${fontFamily}`;
      ctx.fillStyle = subInkColor;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'bottom';
      if (textShadow) {
        ctx.shadowColor = textShadow;
        ctx.shadowBlur = 4;
      }
      const themeLabel = t.nameJa ? `　・　${t.nameJa}` : '';
      ctx.fillText(`紋綴 — MONTSUZURI${themeLabel}`, pad + Math.round(24 * scaleUnit), H - pad - Math.round(20 * scaleUnit));
      ctx.restore();

      return await canvasToPngBlob(offscreen);
    }
  }

  window.Montsuzuri.FXLayer = FXLayer;
})();
