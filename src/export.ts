import type { ElementSpec } from './elements';

function triggerDownload(blob: Blob, filename: string): void {
  const dlUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = dlUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(dlUrl), 1500);
}

function rasterizeSvg(svg: SVGSVGElement, size: number): Promise<{ img: HTMLImageElement; cleanup: () => void }> {
  const clone = svg.cloneNode(true) as SVGSVGElement;
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  clone.setAttribute('width', String(size));
  clone.setAttribute('height', String(size));
  const xml = new XMLSerializer().serializeToString(clone);
  const url = URL.createObjectURL(new Blob([xml], { type: 'image/svg+xml;charset=utf-8' }));
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve({ img, cleanup: () => URL.revokeObjectURL(url) });
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('SVGの読み込みに失敗しました'));
    };
    img.src = url;
  });
}

function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('PNGの生成に失敗しました'))),
      'image/png',
    );
  });
}

/** 純粋な家紋 SVG をファイルとしてダウンロードする */
export function exportSvg(svg: SVGSVGElement, filename: string, size = 1200): void {
  const clone = svg.cloneNode(true) as SVGSVGElement;
  clone.querySelectorAll('rect[fill="none"]').forEach((el) => el.remove());
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  clone.setAttribute('width', String(size));
  clone.setAttribute('height', String(size));
  const xml = new XMLSerializer().serializeToString(clone);
  triggerDownload(new Blob([xml], { type: 'image/svg+xml;charset=utf-8' }), filename);
}

/** 純粋な家紋単体 SVG → canvas → PNG ダウンロード */
export async function exportPng(svg: SVGSVGElement, filename: string, size = 1200): Promise<void> {
  const { img, cleanup } = await rasterizeSvg(svg, size);
  try {
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('描画コンテキストの初期化に失敗しました');
    ctx.drawImage(img, 0, 0, size, size);
    const blob = await canvasToBlob(canvas);
    triggerDownload(blob, filename);
  } finally {
    cleanup();
  }
}

/* ---------------- 額装アート PNG（1600×1000）書き出し ---------------- */

export interface PosterExportOptions {
  svg: SVGSVGElement;
  fluidCanvas?: HTMLCanvasElement | null;
  filename: string;
  crestName: string;
  ownerName: string;
  element: ElementSpec;
  sealChar: string;
  isNight: boolean;
  inverted: boolean;
  width?: number;
  height?: number;
}

const ROTATE_VERTICAL_CHARS: Record<string, boolean> = {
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
  '：': true,
};

const SMALL_KANA: Record<string, boolean> = {
  'ぁ': true,
  'ぃ': true,
  'ぅ': true,
  'ぇ': true,
  'ぉ': true,
  'ゃ': true,
  'ゅ': true,
  'ょ': true,
  'っ': true,
  'ゎ': true,
  'ァ': true,
  'ィ': true,
  'ゥ': true,
  'ェ': true,
  'ォ': true,
  'ャ': true,
  'ュ': true,
  'ョ': true,
  'ッ': true,
  'ヮ': true,
};

function hashSeed(str: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function drawCoverImage(
  ctx: CanvasRenderingContext2D,
  src: HTMLCanvasElement,
  destW: number,
  destH: number,
): boolean {
  const sw = src.width || 0;
  const sh = src.height || 0;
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

function drawVerticalText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  startY: number,
  maxBottomY: number,
  fontSize: number,
  lineStep: number,
  fontFamily: string,
  fillStyle: string,
  shadowColor: string | null,
): { colCount: number } {
  const chars = Array.from(text.trim());
  if (!chars.length) return { colCount: 0 };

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

  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    if (ch === '\n' || row >= maxCharsPerCol) {
      col += 1;
      row = 0;
      if (ch === '\n') continue;
    }

    const cx = x - col * colGap;
    const cy = startY + row * lineStep;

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
  return { colCount: col + 1 };
}

function roundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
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

function drawVermilionSeal(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  sealChar: string,
  isLightPaper: boolean,
  fontFamily: string,
): void {
  const rng = mulberry32(hashSeed(`あなたの紋-seal-${sealChar}`));
  const half = size * 0.5;
  const sealColor = isLightPaper ? '#b92f22' : '#cf3d2e';
  const paperTint = isLightPaper ? 'rgba(251, 248, 238, 0.78)' : 'rgba(18, 12, 16, 0.45)';
  const glyphs = Array.from(sealChar.trim() || '紋').slice(0, 2);

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(-0.045);

  ctx.fillStyle = paperTint;
  roundedRectPath(ctx, -half - 2, -half - 2, size + 4, size + 4, 6);
  ctx.fill();

  ctx.strokeStyle = sealColor;
  ctx.lineWidth = Math.max(2.2, size * 0.072);
  roundedRectPath(ctx, -half, -half, size, size, Math.max(3, size * 0.08));
  ctx.stroke();

  const inset = size * 0.095;
  ctx.lineWidth = Math.max(0.8, size * 0.02);
  ctx.globalAlpha = 0.72;
  roundedRectPath(ctx, -half + inset, -half + inset, size - inset * 2, size - inset * 2, 2);
  ctx.stroke();

  ctx.globalAlpha = 0.95;
  ctx.fillStyle = sealColor;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  if (glyphs.length >= 2) {
    const charSize = Math.round(size * 0.36);
    ctx.font = `700 ${charSize}px ${fontFamily}`;
    ctx.fillText(glyphs[0], 0, -size * 0.18);
    ctx.fillText(glyphs[1], 0, size * 0.21);
  } else {
    const charSize = Math.round(size * 0.54);
    ctx.font = `700 ${charSize}px ${fontFamily}`;
    ctx.fillText(glyphs[0], 0, size * 0.02);
  }

  ctx.fillStyle = isLightPaper ? 'rgba(248, 243, 231, 0.36)' : 'rgba(12, 10, 14, 0.28)';
  for (let i = 0; i < 24; i++) {
    const sx = (rng() - 0.5) * size * 0.9;
    const sy = (rng() - 0.5) * size * 0.9;
    const sr = 0.6 + rng() * 1.1;
    ctx.fillRect(sx, sy, sr, sr);
  }

  ctx.restore();
}

/**
 * 背面流体キャンバス・結界円盤・紋章SVG・縦書き紋名・所有者名・朱印を一枚に収める
 * 1600×1000 額装アートPNG 書き出し（montuzuri/js/fx-layer.js exportPosterPNG 準拠）。
 */
export async function exportPosterPng(opts: PosterExportOptions): Promise<void> {
  const W = Math.max(640, Math.round(opts.width ?? 1600));
  const H = Math.max(400, Math.round(opts.height ?? 1000));
  const cx = W * 0.5;
  const cy = H * 0.5;
  const isLightPaper = !opts.isNight;

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('ポスター用Canvasの初期化に失敗しました');

  // 1. 昼（和紙） / 夜（属性別漆黒グラデーション）の背景
  if (isLightPaper) {
    const bgGrad = ctx.createRadialGradient(cx, H * 0.24, W * 0.04, cx, cy, Math.max(W, H) * 0.72);
    bgGrad.addColorStop(0, '#f8f3e7');
    bgGrad.addColorStop(0.58, '#f1ead8');
    bgGrad.addColorStop(1, '#e4d9bf');
    ctx.fillStyle = bgGrad;
  } else {
    const bgGrad = ctx.createRadialGradient(cx, H * 0.38, W * 0.03, cx, cy, Math.max(W, H) * 0.74);
    bgGrad.addColorStop(0, opts.element.nightBgTopHex);
    bgGrad.addColorStop(0.65, opts.element.nightBgBotHex);
    bgGrad.addColorStop(1, '#030306');
    ctx.fillStyle = bgGrad;
  }
  ctx.fillRect(0, 0, W, H);

  // WebGL2 の drawBuffer が有効な同期ターン内に流体キャンバスをカバー合成する
  let drewFluid = false;
  if (opts.fluidCanvas && opts.fluidCanvas.width > 0 && opts.fluidCanvas.height > 0) {
    try {
      drewFluid = drawCoverImage(ctx, opts.fluidCanvas, W, H);
    } catch {
      drewFluid = false;
    }
  }

  if (!drewFluid && !isLightPaper) {
    const fallbackAura = ctx.createRadialGradient(cx, cy, W * 0.04, cx, cy, Math.max(W, H) * 0.55);
    fallbackAura.addColorStop(0, `${opts.element.nightAccentHex}2e`);
    fallbackAura.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = fallbackAura;
    ctx.fillRect(0, 0, W, H);
  }

  // 四隅を穏やかに締める額装ビネット
  const edgeVig = ctx.createRadialGradient(cx, cy, Math.min(W, H) * 0.32, cx, cy, Math.max(W, H) * 0.78);
  if (isLightPaper) {
    edgeVig.addColorStop(0, 'rgba(248, 243, 231, 0)');
    edgeVig.addColorStop(1, 'rgba(182, 168, 142, 0.24)');
  } else {
    edgeVig.addColorStop(0, 'rgba(0, 0, 0, 0)');
    edgeVig.addColorStop(1, 'rgba(2, 2, 6, 0.44)');
  }
  ctx.fillStyle = edgeVig;
  ctx.fillRect(0, 0, W, H);

  // 2. 中央の家紋結界メダリオン ＋ 高解像度ベクター家紋
  const crestSize = Math.round(Math.min(W, H) * 0.62);
  const discR = crestSize * 0.5;
  const { img: svgImg, cleanup } = await rasterizeSvg(opts.svg, crestSize);

  try {
    if (!isLightPaper) {
      ctx.save();
      const aura = ctx.createRadialGradient(cx, cy, discR * 0.2, cx, cy, discR * 1.45);
      aura.addColorStop(0, `${opts.element.nightAccentHex}40`);
      aura.addColorStop(0.55, `${opts.element.nightAccentHex}14`);
      aura.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = aura;
      ctx.fillRect(cx - discR * 1.5, cy - discR * 1.5, discR * 3, discR * 3);
      ctx.restore();
    }

    // 舞台上の丸い結界盤（和紙ベール / 漆黒硝子 / 反転円盤）を忠実に再現
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, discR, 0, Math.PI * 2);
    if (opts.inverted) {
      ctx.fillStyle = isLightPaper ? '#211c14' : '#fbf8ee';
    } else if (isLightPaper) {
      const veil = ctx.createRadialGradient(cx, cy - discR * 0.1, 0, cx, cy, discR);
      veil.addColorStop(0, 'rgba(251, 248, 238, 0.84)');
      veil.addColorStop(0.68, 'rgba(251, 248, 238, 0.66)');
      veil.addColorStop(1, 'rgba(251, 248, 238, 0.42)');
      ctx.fillStyle = veil;
    } else {
      const glass = ctx.createRadialGradient(cx, cy - discR * 0.1, 0, cx, cy, discR);
      glass.addColorStop(0, 'rgba(24, 21, 32, 0.78)');
      glass.addColorStop(0.7, 'rgba(14, 12, 20, 0.64)');
      glass.addColorStop(1, 'rgba(8, 7, 13, 0.44)');
      ctx.fillStyle = glass;
    }
    ctx.fill();

    ctx.clip();
    ctx.drawImage(svgImg, cx - discR, cy - discR, crestSize, crestSize);
    ctx.restore();

    // 結界縁の金細線リング
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, discR, 0, Math.PI * 2);
    ctx.strokeStyle = isLightPaper ? 'rgba(143, 117, 54, 0.42)' : 'rgba(229, 184, 92, 0.44)';
    ctx.lineWidth = Math.max(1.5, crestSize * 0.0028);
    ctx.stroke();
    ctx.restore();
  } finally {
    cleanup();
  }

  // 3. 展覧会風の額装細線枠・縦書き紋銘・入力名・朱印・属性署名
  const pad = Math.round(Math.min(W, H) * 0.036);
  const inkColor = isLightPaper ? '#211c14' : '#f5ebd4';
  const subInkColor = isLightPaper ? 'rgba(42, 36, 26, 0.74)' : 'rgba(245, 235, 212, 0.74)';
  const borderColor = isLightPaper ? 'rgba(143, 117, 54, 0.34)' : 'rgba(229, 184, 92, 0.28)';
  const textShadow = isLightPaper ? null : 'rgba(0, 0, 0, 0.65)';
  const fontFamily =
    '"Shippori Mincho B1", "Hiragino Mincho ProN", "Yu Mincho", "Noto Serif JP", serif';

  ctx.save();
  ctx.strokeStyle = borderColor;
  ctx.lineWidth = Math.max(1.2, Math.round(Math.min(W, H) * 0.0015));
  ctx.strokeRect(pad, pad, W - pad * 2, H - pad * 2);
  ctx.restore();

  const scaleUnit = Math.min(W, H) / 1000;
  const sealSize = Math.round(56 * scaleUnit);
  const rightColX = W - pad - Math.round(58 * scaleUnit);
  const topStartY = pad + Math.round(56 * scaleUnit);
  const sealX = rightColX;
  const sealY = H - pad - Math.round(54 * scaleUnit);
  const titleMaxBottom = sealY - sealSize * 0.9 - Math.round(28 * scaleUnit);

  const crestName = (opts.crestName || 'あなたの紋').trim();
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
    textShadow,
  );

  const ownerRaw = opts.ownerName.trim();
  if (ownerRaw) {
    const ownerFontSize = Math.round(20 * scaleUnit);
    const ownerX =
      rightColX - Math.round(titleRes.colCount * titleFontSize * 1.48 + 12 * scaleUnit);
    const ownerStartY = topStartY + Math.round(24 * scaleUnit);
    drawVerticalText(
      ctx,
      `「${ownerRaw}」`,
      ownerX,
      ownerStartY,
      sealY,
      ownerFontSize,
      Math.round(ownerFontSize * 1.28),
      fontFamily,
      subInkColor,
      textShadow,
    );
  }

  drawVermilionSeal(ctx, sealX, sealY, sealSize, opts.sealChar, isLightPaper, fontFamily);

  // 左下：作品署名・属性表記
  ctx.save();
  ctx.font = `500 ${Math.round(15 * scaleUnit)}px ${fontFamily}`;
  ctx.fillStyle = subInkColor;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'bottom';
  if (textShadow) {
    ctx.shadowColor = textShadow;
    ctx.shadowBlur = 4;
  }
  ctx.fillText(
    `あなたの紋　・　属性 ${opts.element.nameJa}（${opts.element.subtitleJa}）`,
    pad + Math.round(24 * scaleUnit),
    H - pad - Math.round(20 * scaleUnit),
  );
  ctx.restore();

  const blob = await canvasToBlob(canvas);
  triggerDownload(blob, opts.filename);
}
