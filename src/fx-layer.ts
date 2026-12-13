import type { ElementId, ElementSpec } from './elements';
import type { SamplePoint } from './kamon-engine';

/**
 * montuzuri/js/fx-layer.js 準拠のパーティクル＆二重波紋レイヤー。
 * - 形成中: addPointerSpark() で SVG ペン先から微粒子を散らす
 * - 完成時: triggerBurst() で輪郭・中心から粒子と 2 つの同心波紋リングを放つ
 * 和紙（明背景）上でも白飛びしないよう、source-over 合成と濃淡のある輪郭・色彩で描画する。
 */

type ParticleKind = 'fleck' | 'dust' | 'ember' | 'spark' | 'bubble' | 'starlight' | 'droplet';

interface Particle {
  elementId: ElementId;
  kind: ParticleKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  ax: number;
  ay: number;
  drag: number;
  size: number;
  color: string;
  coreColor: string;
  alpha: number;
  age: number;
  life: number;
  angle: number;
  spin: number;
  tumblePhase: number;
  tumbleSpeed: number;
  turbAmp: number;
  turbFreq: number;
  turbPhase: number;
  isDiamond: boolean;
  additive: boolean;
}

interface Ripple {
  x: number;
  y: number;
  startR: number;
  r: number;
  maxR: number;
  age: number;
  life: number;
  lineWidth: number;
  alpha: number;
  color: string;
  additive: boolean;
}

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return v < min ? min : v > max ? max : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function rand(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

function pick<T>(arr: readonly T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

export class FXLayer {
  private canvas: HTMLCanvasElement | null;
  private ctx: CanvasRenderingContext2D | null;
  private width = 800;
  private height = 600;
  private dpr = 1;

  private particles: Particle[] = [];
  private ripples: Ripple[] = [];
  private readonly maxParticles = 420;
  private readonly maxRipples = 24;

  constructor(canvas: HTMLCanvasElement | null) {
    this.canvas = canvas;
    this.ctx = canvas && typeof canvas.getContext === 'function' ? canvas.getContext('2d') : null;
    if (this.canvas) {
      const initW = this.canvas.clientWidth || this.canvas.width || 800;
      const initH = this.canvas.clientHeight || this.canvas.height || 600;
      this.resize(initW, initH);
    }
  }

  resize(width: number, height: number): void {
    const safeW = Math.max(1, Math.round(Number.isFinite(width) ? width : 1));
    const safeH = Math.max(1, Math.round(Number.isFinite(height) ? height : 1));
    const dpr = typeof window !== 'undefined' ? clamp(window.devicePixelRatio || 1, 1, 2) : 1;

    this.width = safeW;
    this.height = safeH;
    this.dpr = dpr;

    if (this.canvas) {
      const targetW = Math.round(safeW * dpr);
      const targetH = Math.round(safeH * dpr);
      if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
        this.canvas.width = targetW;
        this.canvas.height = targetH;
      }
    }
  }

  clear(): void {
    this.particles = [];
    this.ripples = [];
    if (this.ctx && typeof this.ctx.clearRect === 'function') {
      this.ctx.save?.();
      this.ctx.setTransform?.(1, 0, 0, 1, 0, 0);
      this.ctx.clearRect(0, 0, this.canvas?.width || this.width, this.canvas?.height || this.height);
      this.ctx.restore?.();
    }
  }

  getCounts(): { particles: number; ripples: number } {
    return {
      particles: this.particles.length,
      ripples: this.ripples.length,
    };
  }

  private pushParticle(p: Particle): void {
    if (this.particles.length >= this.maxParticles) {
      this.particles.shift();
    }
    this.particles.push(p);
  }

  private pushRipple(r: Ripple): void {
    if (this.ripples.length >= this.maxRipples) {
      this.ripples.shift();
    }
    this.ripples.push(r);
  }

  private spawnElementParticle(
    element: ElementSpec,
    x: number,
    y: number,
    vx: number,
    vy: number,
    opts: { speedScale?: number; sizeScale?: number; lifeScale?: number; ay?: number } = {},
  ): void {
    const speedScale = Number.isFinite(opts.speedScale) ? opts.speedScale! : 1;
    const sizeScale = Number.isFinite(opts.sizeScale) ? opts.sizeScale! : 1;
    const lifeScale = Number.isFinite(opts.lifeScale) ? opts.lifeScale! : 1;
    const cols = element.particleColors;
    const id = element.id;

    if (id === 'fire') {
      const isSpark = Math.random() < 0.42;
      this.pushParticle({
        elementId: id,
        kind: isSpark ? 'spark' : 'ember',
        x,
        y,
        vx: vx * speedScale,
        vy: vy * speedScale,
        ax: rand(-12, 12),
        ay: opts.ay !== undefined ? opts.ay : rand(-140, -65),
        drag: isSpark ? rand(1.1, 2.0) : rand(0.65, 1.35),
        size: (isSpark ? rand(1.4, 2.9) : rand(2.3, 4.8)) * sizeScale,
        color: pick([cols[0], cols[1], cols[2]]),
        coreColor: '#fff1c9',
        alpha: isSpark ? rand(0.75, 0.96) : rand(0.62, 0.92),
        age: 0,
        life: rand(0.65, 1.65) * lifeScale,
        angle: Math.atan2(vy, vx),
        spin: rand(-3, 3),
        tumblePhase: rand(0, Math.PI * 2),
        tumbleSpeed: rand(6, 14),
        turbAmp: rand(45, 125),
        turbFreq: rand(2.8, 6.2),
        turbPhase: rand(0, Math.PI * 2),
        isDiamond: false,
        additive: true,
      });
      return;
    }

    if (id === 'water') {
      const isBubble = Math.random() < 0.56;
      this.pushParticle({
        elementId: id,
        kind: isBubble ? 'bubble' : 'starlight',
        x,
        y,
        vx: vx * speedScale,
        vy: vy * speedScale,
        ax: 0,
        ay: opts.ay !== undefined ? opts.ay : isBubble ? rand(-72, -32) : rand(-22, -6),
        drag: isBubble ? rand(0.85, 1.55) : rand(1.2, 2.2),
        size: (isBubble ? rand(2.4, 5.6) : rand(1.6, 3.4)) * sizeScale,
        color: pick([cols[0], cols[1], cols[2]]),
        coreColor: cols[3],
        alpha: isBubble ? rand(0.55, 0.88) : rand(0.65, 0.95),
        age: 0,
        life: rand(1.0, 2.4) * lifeScale,
        angle: rand(0, Math.PI * 2),
        spin: rand(-1.6, 1.6),
        tumblePhase: rand(0, Math.PI * 2),
        tumbleSpeed: rand(2.5, 6.0),
        turbAmp: isBubble ? rand(24, 58) : rand(14, 34),
        turbFreq: rand(1.8, 4.0),
        turbPhase: rand(0, Math.PI * 2),
        isDiamond: false,
        additive: !isBubble,
      });
      return;
    }

    if (id === 'thunder') {
      const isSpark = Math.random() < 0.55;
      this.pushParticle({
        elementId: id,
        kind: isSpark ? 'spark' : 'fleck',
        x,
        y,
        vx: vx * speedScale,
        vy: vy * speedScale,
        ax: 0,
        ay: opts.ay !== undefined ? opts.ay : isSpark ? rand(-42, -12) : rand(-24, 28),
        drag: isSpark ? rand(1.3, 2.3) : rand(1.1, 2.1),
        size: (isSpark ? rand(1.6, 3.2) : rand(2.6, 5.4)) * sizeScale,
        color: isSpark ? pick([cols[0], cols[1], cols[2]]) : pick([cols[2], '#d4a12a', cols[1]]),
        coreColor: '#fff5c0',
        alpha: isSpark ? rand(0.72, 0.95) : rand(0.68, 0.96),
        age: 0,
        life: rand(0.95, 2.2) * lifeScale,
        angle: rand(0, Math.PI * 2),
        spin: rand(-3.6, 3.6),
        tumblePhase: rand(0, Math.PI * 2),
        tumbleSpeed: rand(4.5, 11.0),
        turbAmp: isSpark ? rand(20, 46) : rand(32, 74),
        turbFreq: rand(1.8, 4.0),
        turbPhase: rand(0, Math.PI * 2),
        isDiamond: Math.random() < 0.52,
        additive: isSpark,
      });
      return;
    }

    if (id === 'wind') {
      const isFleck = Math.random() < 0.56;
      this.pushParticle({
        elementId: id,
        kind: isFleck ? 'fleck' : 'dust',
        x,
        y,
        vx: vx * speedScale,
        vy: vy * speedScale,
        ax: rand(8, 28),
        ay: opts.ay !== undefined ? opts.ay : isFleck ? rand(-24, 22) : rand(-36, -10),
        drag: isFleck ? rand(1.1, 2.0) : rand(1.3, 2.3),
        size: (isFleck ? rand(2.6, 5.4) : rand(1.5, 3.0)) * sizeScale,
        color: pick([cols[0], cols[1], cols[2]]),
        coreColor: cols[3],
        alpha: isFleck ? rand(0.65, 0.92) : rand(0.55, 0.88),
        age: 0,
        life: rand(1.0, 2.4) * lifeScale,
        angle: rand(0, Math.PI * 2),
        spin: rand(-3.6, 3.6),
        tumblePhase: rand(0, Math.PI * 2),
        tumbleSpeed: rand(4.5, 10.5),
        turbAmp: isFleck ? rand(32, 72) : rand(18, 42),
        turbFreq: rand(1.6, 3.8),
        turbPhase: rand(0, Math.PI * 2),
        isDiamond: Math.random() < 0.52,
        additive: !isFleck,
      });
      return;
    }

    // blossom: 紅・桜・金箔の細片と淡い花塵
    const isFleck = Math.random() < 0.6;
    this.pushParticle({
      elementId: id,
      kind: isFleck ? 'fleck' : 'dust',
      x,
      y,
      vx: vx * speedScale,
      vy: vy * speedScale,
      ax: 0,
      ay: opts.ay !== undefined ? opts.ay : isFleck ? rand(-12, 24) : rand(-28, -8),
      drag: isFleck ? rand(1.15, 2.1) : rand(1.3, 2.3),
      size: (isFleck ? rand(2.8, 5.6) : rand(1.5, 3.0)) * sizeScale,
      color: pick([cols[0], cols[1], cols[2], cols[3]]),
      coreColor: '#fff5f0',
      alpha: isFleck ? rand(0.68, 0.94) : rand(0.54, 0.86),
      age: 0,
      life: rand(1.1, 2.5) * lifeScale,
      angle: rand(0, Math.PI * 2),
      spin: rand(-3.6, 3.6),
      tumblePhase: rand(0, Math.PI * 2),
      tumbleSpeed: rand(4.5, 11.0),
      turbAmp: isFleck ? rand(32, 74) : rand(16, 40),
      turbFreq: rand(1.6, 3.8),
      turbPhase: rand(0, Math.PI * 2),
      isDiamond: Math.random() < 0.52,
      additive: !isFleck,
    });
  }

  /**
   * 紋形成中の SVG ペン先位置から粒子を控えめに散らす（montuzuri/js/fx-layer.js addPointerSpark 準拠）。
   */
  addPointerSpark(x: number, y: number, vx: number, vy: number, element: ElementSpec): void {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    const safeVx = Number.isFinite(vx) ? vx : 0;
    const safeVy = Number.isFinite(vy) ? vy : 0;
    const speed = Math.hypot(safeVx, safeVy);
    if (speed < 18 && Math.random() > 0.22) return;

    const count = speed > 650 ? 2 : 1;
    for (let i = 0; i < count; i++) {
      this.spawnElementParticle(
        element,
        x + rand(-4, 4),
        y + rand(-4, 4),
        safeVx * 0.16 + rand(-28, 28),
        safeVy * 0.16 + rand(-28, 28),
        {
          sizeScale: rand(0.62, 0.88),
          lifeScale: rand(0.52, 0.82),
        },
      );
    }
  }

  /**
   * montuzuri/js/fx-layer.js triggerBurst そのままの完成時バースト。
   * 輪郭サンプル点からの外向き＆渦パーティクル ＋ 中心16粒子 ＋ 2重同心波紋リング。
   */
  triggerBurst(
    cx: number,
    cy: number,
    radiusPx: number,
    samplePoints: SamplePoint[],
    element: ElementSpec,
    opts?: { isNight?: boolean },
  ): void {
    const isNight = Boolean(opts?.isNight);
    const safeCx = Number.isFinite(cx) ? cx : this.width * 0.5;
    const safeCy = Number.isFinite(cy) ? cy : this.height * 0.5;
    const safeRadius =
      Number.isFinite(radiusPx) && radiusPx > 0
        ? radiusPx
        : Math.min(this.width, this.height) * 0.28;
    const scale = safeRadius / 92;

    const pts = Array.isArray(samplePoints) && samplePoints.length > 0 ? samplePoints : null;
    const targetSparks = 96;

    if (pts) {
      const stride = Math.max(1, Math.floor(pts.length / targetSparks));
      let spawned = 0;
      for (let i = 0; i < pts.length && spawned < 110; i += stride) {
        const pt = pts[i];
        if (!pt || !Number.isFinite(pt.x) || !Number.isFinite(pt.y)) continue;

        const px = safeCx + pt.x * scale;
        const py = safeCy + pt.y * scale;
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

        this.spawnElementParticle(element, px, py, vx, vy, {
          sizeScale: rand(0.85, 1.28),
          lifeScale: rand(0.85, 1.3),
          ay: element.id === 'fire' ? rand(-110, -40) : rand(-28, 12),
        });
        spawned += 1;
      }
    } else {
      for (let i = 0; i < 64; i++) {
        const angle = (i / 64) * Math.PI * 2 + rand(-0.08, 0.08);
        const r = safeRadius * rand(0.55, 0.98);
        const px = safeCx + Math.cos(angle) * r;
        const py = safeCy + Math.sin(angle) * r;
        const speed = rand(80, 210);
        this.spawnElementParticle(element, px, py, Math.cos(angle) * speed, Math.sin(angle) * speed, {
          sizeScale: rand(0.9, 1.25),
          lifeScale: rand(0.9, 1.25),
        });
      }
    }

    // 中心コアから放射する16粒の微粒子
    for (let i = 0; i < 16; i++) {
      const angle = rand(0, Math.PI * 2);
      const speed = rand(40, 140);
      this.spawnElementParticle(
        element,
        safeCx + rand(-6, 6),
        safeCy + rand(-6, 6),
        Math.cos(angle) * speed,
        Math.sin(angle) * speed,
        { sizeScale: 0.9, lifeScale: 0.9 },
      );
    }

    // 広がる二重波紋リング（和紙では属性アクセント、漆黒夜では夜用発光色で描写）
    this.pushRipple({
      x: safeCx,
      y: safeCy,
      startR: safeRadius * 0.45,
      r: safeRadius * 0.45,
      maxR: safeRadius * 2.15,
      age: 0,
      life: 0.92,
      lineWidth: 2.5,
      alpha: isNight ? 0.62 : 0.48,
      color: isNight ? element.nightAccentHex : element.accentHex,
      additive: true,
    });

    this.pushRipple({
      x: safeCx,
      y: safeCy,
      startR: safeRadius * 0.28,
      r: safeRadius * 0.28,
      maxR: safeRadius * 1.55,
      age: 0,
      life: 1.22,
      lineWidth: 1.5,
      alpha: isNight ? 0.46 : 0.36,
      color: isNight ? element.flashHex : (element.burstColors[1] || element.accentHex),
      additive: true,
    });
  }

  step(dt: number): void {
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

  private drawParticle(ctx: CanvasRenderingContext2D, p: Particle, timeSec: number): void {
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

      ctx.globalAlpha = alpha * 0.52;
      ctx.strokeStyle = p.color;
      ctx.lineWidth = p.size * 1.65;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-streak, 0);
      ctx.lineTo(streak * 0.3, 0);
      ctx.stroke();

      ctx.globalAlpha = alpha;
      ctx.strokeStyle = p.coreColor;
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
      ctx.globalAlpha = alpha * 0.34 * twinkle;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * 2.1, 0, Math.PI * 2);
      ctx.fill();

      ctx.globalAlpha = alpha * twinkle;
      ctx.fillStyle = p.kind === 'spark' ? p.coreColor : p.color;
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
      ctx.globalAlpha = alpha * 0.18 * shimmer;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(0, 0, p.size, 0, Math.PI * 2);
      ctx.fill();

      ctx.globalAlpha = alpha * 0.82 * shimmer;
      ctx.strokeStyle = p.color;
      ctx.lineWidth = Math.max(0.9, p.size * 0.24);
      ctx.beginPath();
      ctx.arc(0, 0, p.size, 0, Math.PI * 2);
      ctx.stroke();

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
    ctx.globalAlpha = alpha * 0.28 * pulse;
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.9, 0, Math.PI * 2);
    ctx.fill();

    ctx.globalAlpha = alpha * pulse;
    ctx.strokeStyle = p.coreColor;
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

  private drawRipple(ctx: CanvasRenderingContext2D, r: Ripple, isNight: boolean): void {
    const progress = clamp(r.age / r.life, 0, 1);
    const alpha = clamp(r.alpha * Math.pow(1 - progress, 1.8), 0, 1);
    if (alpha <= 0.005 || !Number.isFinite(r.r) || r.r <= 0.5) return;

    ctx.save();
    ctx.strokeStyle = r.color;
    ctx.lineCap = 'round';
    if (isNight && r.additive) {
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

  render(timeSec: number, opts?: { isNight?: boolean }): void {
    if (!this.ctx) return;
    const isNight = Boolean(opts?.isNight);
    const safeTime = Number.isFinite(timeSec) ? timeSec : 0;
    const ctx = this.ctx;

    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.width, this.height);

    // Pass 1: 通常ブレンド（和紙全般、漆黒モード時の非発光箔片・気泡）
    ctx.globalCompositeOperation = 'source-over';
    for (let i = 0; i < this.ripples.length; i++) {
      const r = this.ripples[i];
      if (!isNight || !r.additive) {
        this.drawRipple(ctx, r, isNight);
      }
    }
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      if (!isNight || !p.additive) {
        this.drawParticle(ctx, p, safeTime);
      }
    }

    // Pass 2: 漆黒(夜)モード時の加算発光ブレンド（火花・星芒・波紋ハロー）
    if (isNight) {
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < this.ripples.length; i++) {
        const r = this.ripples[i];
        if (r.additive) {
          this.drawRipple(ctx, r, true);
        }
      }
      for (let i = 0; i < this.particles.length; i++) {
        const p = this.particles[i];
        if (p.additive) {
          this.drawParticle(ctx, p, safeTime);
        }
      }
    }

    ctx.restore();
  }
}
