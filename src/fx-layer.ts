import type { ElementId, ElementSpec } from './elements';
import type { SamplePoint } from './kamon-engine';

/**
 * 完成瞬間の「パーン！」と弾ける全画面FXレイヤー。
 * 炎の火の粉・金箔、雷の分岐電撃、水の気泡・星光、風の鎌鼬・若葉、花の桜吹雪に加え、
 * 放射集中線（スピードレイ）と三重衝撃波リングをCanvas2Dで鮮明に描画する。
 */

type ParticleKind =
  | 'ember'
  | 'spark'
  | 'fleck'
  | 'bubble'
  | 'starlight'
  | 'droplet'
  | 'leaf'
  | 'wind-slash'
  | 'petal';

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
  strokeColor: string;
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
  isDiamond?: boolean;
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
  glowColor: string;
}

interface BoltSegment {
  points: [number, number][];
  widthMul: number;
}

interface LightningBolt {
  segments: BoltSegment[];
  outerColor: string;
  midColor: string;
  age: number;
  life: number;
  seedOffset: number;
}

interface SpeedRay {
  x: number;
  y: number;
  angle: number;
  innerR: number;
  outerR: number;
  width: number;
  color: string;
  age: number;
  life: number;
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

/** 中点変位法でギザギザの稲妻折れ線を生成する */
function buildJaggedPolyline(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  depth: number,
  dispAmp: number,
): [number, number][] {
  let pts: [number, number][] = [
    [x0, y0],
    [x1, y1],
  ];
  let amp = dispAmp;
  for (let d = 0; d < depth; d++) {
    const next: [number, number][] = [pts[0]];
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const mx = (a[0] + b[0]) * 0.5;
      const my = (a[1] + b[1]) * 0.5;
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len;
      const ny = dx / len;
      const offset = (Math.random() - 0.5) * 2 * amp;
      next.push([mx + nx * offset, my + ny * offset]);
      next.push(b);
    }
    pts = next;
    amp *= 0.54;
  }
  return pts;
}

export class FXLayer {
  private canvas: HTMLCanvasElement | null;
  private ctx: CanvasRenderingContext2D | null;
  private width = 800;
  private height = 600;
  private dpr = 1;

  private particles: Particle[] = [];
  private ripples: Ripple[] = [];
  private bolts: LightningBolt[] = [];
  private rays: SpeedRay[] = [];

  private readonly maxParticles = 540;
  private readonly maxRipples = 28;
  private readonly maxBolts = 24;
  private readonly maxRays = 64;

  private ambientAcc = 0;
  private boltTimer = 1.2;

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
    this.bolts = [];
    this.rays = [];
    this.ambientAcc = 0;
    this.boltTimer = 1.2;
    if (this.ctx && typeof this.ctx.clearRect === 'function') {
      this.ctx.save?.();
      this.ctx.setTransform?.(1, 0, 0, 1, 0, 0);
      this.ctx.clearRect(0, 0, this.canvas?.width || this.width, this.canvas?.height || this.height);
      this.ctx.restore?.();
    }
  }

  getCounts(): { particles: number; ripples: number; bolts: number; rays: number } {
    return {
      particles: this.particles.length,
      ripples: this.ripples.length,
      bolts: this.bolts.length,
      rays: this.rays.length,
    };
  }

  private pushParticle(p: Particle): void {
    if (this.particles.length >= this.maxParticles) this.particles.shift();
    this.particles.push(p);
  }

  private pushRipple(r: Ripple): void {
    if (this.ripples.length >= this.maxRipples) this.ripples.shift();
    this.ripples.push(r);
  }

  private pushBolt(b: LightningBolt): void {
    if (this.bolts.length >= this.maxBolts) this.bolts.shift();
    this.bolts.push(b);
  }

  private pushRay(r: SpeedRay): void {
    if (this.rays.length >= this.maxRays) this.rays.shift();
    this.rays.push(r);
  }

  private spawnElementParticle(
    element: ElementSpec,
    x: number,
    y: number,
    vx: number,
    vy: number,
    opts: { speedScale?: number; sizeScale?: number; lifeScale?: number; ay?: number; forceKind?: ParticleKind } = {},
  ): void {
    const id = element.id;
    const cols = element.particleColors;
    const speedScale = opts.speedScale ?? 1;
    const sizeScale = opts.sizeScale ?? 1;
    const lifeScale = opts.lifeScale ?? 1;
    const svx = vx * speedScale;
    const svy = vy * speedScale;

    let kind: ParticleKind;
    if (opts.forceKind) {
      kind = opts.forceKind;
    } else if (id === 'fire') {
      const r = Math.random();
      kind = r < 0.45 ? 'ember' : r < 0.78 ? 'spark' : 'fleck';
    } else if (id === 'thunder') {
      kind = Math.random() < 0.72 ? 'spark' : 'starlight';
    } else if (id === 'water') {
      const r = Math.random();
      kind = r < 0.5 ? 'bubble' : r < 0.78 ? 'droplet' : 'starlight';
    } else if (id === 'wind') {
      const r = Math.random();
      kind = r < 0.24 ? 'wind-slash' : r < 0.7 ? 'leaf' : 'fleck';
    } else {
      kind = Math.random() < 0.68 ? 'petal' : 'fleck';
    }

    const color =
      kind === 'fleck' ? '#d4a12a' : kind === 'wind-slash' ? cols[1] : pick(cols);
    const strokeColor = id === 'thunder' ? cols[0] : element.accentHex;

    const defaultsByKind: Record<
      ParticleKind,
      { ay: number; drag: number; size: [number, number]; life: [number, number]; alpha: [number, number]; turb: [number, number] }
    > = {
      ember: { ay: -155, drag: 0.9, size: [2.8, 5.4], life: [0.85, 1.75], alpha: [0.78, 0.98], turb: [45, 115] },
      spark: { ay: id === 'thunder' ? -15 : -85, drag: 1.5, size: [1.9, 3.8], life: [0.5, 1.25], alpha: [0.82, 1.0], turb: [25, 80] },
      fleck: { ay: -18, drag: 1.45, size: [3.2, 6.2], life: [1.1, 2.3], alpha: [0.74, 0.96], turb: [34, 78] },
      bubble: { ay: -68, drag: 1.1, size: [3.6, 8.2], life: [1.15, 2.5], alpha: [0.68, 0.94], turb: [28, 66] },
      starlight: { ay: -16, drag: 1.7, size: [2.4, 4.6], life: [0.75, 1.65], alpha: [0.72, 0.96], turb: [16, 40] },
      droplet: { ay: 18, drag: 1.8, size: [2.2, 4.8], life: [0.85, 1.85], alpha: [0.65, 0.9], turb: [22, 55] },
      leaf: { ay: -14, drag: 1.15, size: [4.0, 7.6], life: [1.1, 2.35], alpha: [0.76, 0.96], turb: [38, 92] },
      'wind-slash': { ay: -12, drag: 1.25, size: [8.0, 14.0], life: [0.45, 0.9], alpha: [0.65, 0.92], turb: [24, 58] },
      petal: { ay: 22, drag: 1.28, size: [4.2, 8.2], life: [1.3, 2.75], alpha: [0.78, 0.96], turb: [44, 96] },
    };
    const cfg = defaultsByKind[kind];

    this.pushParticle({
      elementId: id,
      kind,
      x,
      y,
      vx: svx,
      vy: svy,
      ax: id === 'wind' ? rand(26, 75) : rand(-14, 14),
      ay: opts.ay !== undefined ? opts.ay : cfg.ay + rand(-18, 18),
      drag: cfg.drag * rand(0.85, 1.15),
      size: rand(cfg.size[0], cfg.size[1]) * sizeScale,
      color,
      strokeColor,
      alpha: rand(cfg.alpha[0], cfg.alpha[1]),
      age: 0,
      life: rand(cfg.life[0], cfg.life[1]) * lifeScale,
      angle: kind === 'wind-slash' || kind === 'ember' ? Math.atan2(svy, svx) : rand(0, Math.PI * 2),
      spin: kind === 'wind-slash' ? rand(-1.8, 1.8) : rand(-4.2, 4.2),
      tumblePhase: rand(0, Math.PI * 2),
      tumbleSpeed: rand(4.0, 10.5),
      turbAmp: rand(cfg.turb[0], cfg.turb[1]),
      turbFreq: rand(1.8, 4.5),
      turbPhase: rand(0, Math.PI * 2),
      isDiamond: Math.random() < 0.55,
    });
  }

  private spawnLightningBolt(
    cx: number,
    cy: number,
    angle: number,
    startR: number,
    endR: number,
    element: ElementSpec,
    life = 0.44,
    withForks = true,
  ): void {
    const x0 = cx + Math.cos(angle) * startR;
    const y0 = cy + Math.sin(angle) * startR;
    const x1 = cx + Math.cos(angle) * endR;
    const y1 = cy + Math.sin(angle) * endR;
    const trunk = buildJaggedPolyline(x0, y0, x1, y1, 4, (endR - startR) * 0.2);

    const segments: BoltSegment[] = [{ points: trunk, widthMul: 1.0 }];
    if (withForks && trunk.length > 6) {
      const forkCount = Math.random() < 0.55 ? 2 : 1;
      for (let f = 0; f < forkCount; f++) {
        const idx = Math.floor(lerp(3, trunk.length - 4, rand(0.25, 0.75)));
        const origin = trunk[idx];
        const forkAngle = angle + (f % 2 === 0 ? 1 : -1) * rand(0.32, 0.72);
        const forkLen = (endR - startR) * rand(0.34, 0.58);
        const fx1 = origin[0] + Math.cos(forkAngle) * forkLen;
        const fy1 = origin[1] + Math.sin(forkAngle) * forkLen;
        segments.push({
          points: buildJaggedPolyline(origin[0], origin[1], fx1, fy1, 3, forkLen * 0.22),
          widthMul: 0.62,
        });
      }
    }

    this.pushBolt({
      segments,
      outerColor: element.particleColors[0],
      midColor: element.particleColors[2],
      age: 0,
      life,
      seedOffset: rand(0, 100),
    });
  }

  /** 家紋完成の瞬間に「パーン！」と弾け飛ぶ派手な属性別バーストを発火する */
  triggerElementalBurst(
    cx: number,
    cy: number,
    radiusPx: number,
    samplePoints: SamplePoint[],
    element: ElementSpec,
  ): void {
    const safeCx = Number.isFinite(cx) ? cx : this.width * 0.5;
    const safeCy = Number.isFinite(cy) ? cy : this.height * 0.45;
    const r = Number.isFinite(radiusPx) && radiusPx > 0
      ? radiusPx
      : Math.min(this.width, this.height) * 0.24;
    const unitScale = r / 92;

    // 1. 放射スピードレイ（24本）
    const rayCount = 24;
    for (let i = 0; i < rayCount; i++) {
      const angle = (i / rayCount) * Math.PI * 2 + rand(-0.07, 0.07);
      this.pushRay({
        x: safeCx,
        y: safeCy,
        angle,
        innerR: r * rand(0.55, 0.82),
        outerR: r * rand(2.5, 4.1),
        width: rand(1.4, 3.0),
        color: i % 3 === 0 ? element.particleColors[2] : element.particleColors[1],
        age: 0,
        life: rand(0.36, 0.52),
      });
    }

    // 2. 三重衝撃波リング
    this.pushRipple({
      x: safeCx,
      y: safeCy,
      startR: r * 0.45,
      r: r * 0.45,
      maxR: r * 2.4,
      age: 0,
      life: 0.72,
      lineWidth: 3.4,
      alpha: 0.88,
      color: element.particleColors[2],
      glowColor: element.accentHex,
    });
    this.pushRipple({
      x: safeCx,
      y: safeCy,
      startR: r * 0.6,
      r: r * 0.6,
      maxR: r * 3.6,
      age: 0,
      life: 1.05,
      lineWidth: 2.5,
      alpha: 0.72,
      color: element.accentHex,
      glowColor: element.particleColors[1],
    });
    this.pushRipple({
      x: safeCx,
      y: safeCy,
      startR: r * 0.85,
      r: r * 0.85,
      maxR: r * 5.0,
      age: 0,
      life: 1.45,
      lineWidth: 1.8,
      alpha: 0.5,
      color: element.particleColors[0],
      glowColor: element.particleColors[2],
    });

    // 3. 雷属性専用の分岐稲妻（8本）
    if (element.id === 'thunder') {
      for (let b = 0; b < 8; b++) {
        const ang = (b / 8) * Math.PI * 2 + rand(-0.22, 0.22);
        this.spawnLightningBolt(
          safeCx,
          safeCy,
          ang,
          r * 0.88,
          r * rand(2.8, 3.9),
          element,
          rand(0.38, 0.5),
          true,
        );
      }
    }

    // 4. 輪郭および中心からの160+パーティクル解放
    const pts = samplePoints.length > 0 ? samplePoints : null;
    const perimeterSpawns = 144;
    for (let i = 0; i < perimeterSpawns; i++) {
      let px = safeCx;
      let py = safeCy;
      let nx = 0;
      let ny = -1;

      if (pts) {
        const pt = pts[i % pts.length];
        px = safeCx + pt.x * unitScale * rand(1.02, 1.14);
        py = safeCy + pt.y * unitScale * rand(1.02, 1.14);
        nx = pt.nx;
        ny = pt.ny;
      } else {
        const a = (i / perimeterSpawns) * Math.PI * 2 + rand(-0.08, 0.08);
        const rad = r * rand(0.75, 1.08);
        nx = Math.cos(a);
        ny = Math.sin(a);
        px = safeCx + nx * rad;
        py = safeCy + ny * rad;
      }

      const tx = -ny;
      const ty = nx;
      const outSpeed = rand(180, 460);
      const swirlSpeed =
        element.id === 'water'
          ? rand(70, 160)
          : element.id === 'thunder'
            ? (i % 2 === 0 ? 1 : -1) * rand(90, 190)
            : rand(-80, 80);

      let vx = nx * outSpeed + tx * swirlSpeed;
      let vy = ny * outSpeed + ty * swirlSpeed;
      if (element.id === 'wind') {
        vx += rand(90, 210);
        vy -= rand(40, 120);
      } else if (element.id === 'fire') {
        vy -= rand(60, 170);
      }

      this.spawnElementParticle(element, px, py, vx, vy, {
        sizeScale: rand(0.92, 1.38),
        lifeScale: rand(0.95, 1.4),
      });
    }

    // 中心からの追加フラッシュ粒（24粒）
    for (let i = 0; i < 24; i++) {
      const ang = rand(0, Math.PI * 2);
      const spd = rand(120, 320);
      this.spawnElementParticle(
        element,
        safeCx + rand(-10, 10),
        safeCy + rand(-10, 10),
        Math.cos(ang) * spd,
        Math.sin(ang) * spd,
        { sizeScale: rand(0.85, 1.2), lifeScale: rand(0.85, 1.2) },
      );
    }
  }

  /** クライマックス後に紋の縁まわりから属性粒子を穏やかに放ち続ける（画面下部は使わない） */
  emitElementalAmbient(
    cx: number,
    cy: number,
    radiusPx: number,
    samplePoints: SamplePoint[],
    element: ElementSpec,
    dt: number,
    timeSec: number,
  ): void {
    const safeDt = clamp(Number.isFinite(dt) ? dt : 0, 0, 0.08);
    if (safeDt <= 0) return;

    const safeCx = Number.isFinite(cx) ? cx : this.width * 0.5;
    const safeCy = Number.isFinite(cy) ? cy : this.height * 0.45;
    const r = Number.isFinite(radiusPx) && radiusPx > 0
      ? radiusPx
      : Math.min(this.width, this.height) * 0.24;
    const unitScale = r / 92;

    const rate =
      element.id === 'blossom'
        ? 11
        : element.id === 'fire'
          ? 12
          : element.id === 'wind'
            ? 9
            : element.id === 'water'
              ? 8
              : 10;

    this.ambientAcc = Math.min(this.ambientAcc + safeDt * rate, 6);
    while (this.ambientAcc >= 1) {
      this.ambientAcc -= 1;
      let px = safeCx;
      let py = safeCy;
      let nx = 0;
      let ny = -1;

      if (samplePoints.length > 0) {
        const pt = pick(samplePoints);
        const rim = rand(1.04, 1.25);
        px = safeCx + pt.x * unitScale * rim;
        py = safeCy + pt.y * unitScale * rim;
        nx = pt.nx;
        ny = pt.ny;
      } else {
        const a = rand(0, Math.PI * 2);
        const rad = r * rand(1.02, 1.22);
        nx = Math.cos(a);
        ny = Math.sin(a);
        px = safeCx + nx * rad;
        py = safeCy + ny * rad;
      }

      let vx = nx * rand(28, 76) - ny * rand(-35, 35);
      let vy = ny * rand(28, 76) + nx * rand(-35, 35);
      if (element.id === 'fire') {
        vx += Math.sin(timeSec * 3.1) * 28;
        vy -= rand(48, 105);
      } else if (element.id === 'wind') {
        vx += rand(65, 130);
        vy -= rand(18, 52);
      } else if (element.id === 'blossom') {
        vx += rand(-30, 55);
        vy += rand(-18, 26);
      } else if (element.id === 'water') {
        vx = -ny * rand(40, 88) + nx * 24;
        vy = nx * rand(40, 88) + ny * 24 - 18;
      }

      this.spawnElementParticle(element, px, py, vx, vy, {
        sizeScale: rand(0.75, 1.05),
        lifeScale: rand(0.85, 1.15),
      });
    }

    if (element.id === 'thunder') {
      this.boltTimer -= safeDt;
      if (this.boltTimer <= 0) {
        this.boltTimer = rand(1.4, 2.4);
        const ang = rand(0, Math.PI * 2);
        this.spawnLightningBolt(
          safeCx,
          safeCy,
          ang,
          r * 1.0,
          r * rand(1.55, 2.05),
          element,
          0.26,
          false,
        );
      }
    }
  }

  step(dt: number): void {
    const safeDt = clamp(Number.isFinite(dt) ? dt : 0, 0, 0.1);
    if (safeDt <= 0) return;

    let pWrite = 0;
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      p.age += safeDt;
      if (p.age >= p.life) continue;

      const phase = p.turbPhase + p.age * p.turbFreq;
      const fx = Math.sin(phase) * p.turbAmp;
      const fy = Math.cos(phase * 0.78 + 1.1) * (p.turbAmp * 0.42);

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
      const rp = this.ripples[i];
      rp.age += safeDt;
      if (rp.age >= rp.life) continue;
      const prog = clamp(rp.age / rp.life, 0, 1);
      const eased = 1 - Math.pow(1 - prog, 3);
      rp.r = lerp(rp.startR, rp.maxR, eased);
      this.ripples[rWrite++] = rp;
    }
    this.ripples.length = rWrite;

    let bWrite = 0;
    for (let i = 0; i < this.bolts.length; i++) {
      const b = this.bolts[i];
      b.age += safeDt;
      if (b.age >= b.life) continue;
      this.bolts[bWrite++] = b;
    }
    this.bolts.length = bWrite;

    let rayWrite = 0;
    for (let i = 0; i < this.rays.length; i++) {
      const ray = this.rays[i];
      ray.age += safeDt;
      if (ray.age >= ray.life) continue;
      this.rays[rayWrite++] = ray;
    }
    this.rays.length = rayWrite;
  }

  private drawParticle(ctx: CanvasRenderingContext2D, p: Particle, timeSec: number): void {
    const progress = clamp(p.age / p.life, 0, 1);
    const fadeIn = clamp(progress / 0.1, 0, 1);
    const fadeOut = Math.pow(1 - progress, 1.3);
    const alpha = clamp(p.alpha * fadeIn * fadeOut, 0, 1);
    if (alpha <= 0.01) return;

    if (p.kind === 'ember') {
      const speed = Math.hypot(p.vx, p.vy);
      const streak = clamp(speed * 0.055, p.size * 1.5, p.size * 5.2);
      const moveAngle = speed > 1 ? Math.atan2(p.vy, p.vx) : -Math.PI * 0.5;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(moveAngle);
      ctx.lineCap = 'round';

      ctx.globalAlpha = alpha * 0.82;
      ctx.strokeStyle = p.color;
      ctx.lineWidth = p.size * 1.5;
      ctx.beginPath();
      ctx.moveTo(-streak, 0);
      ctx.lineTo(streak * 0.35, 0);
      ctx.stroke();

      ctx.globalAlpha = alpha;
      ctx.strokeStyle = '#fff5d4';
      ctx.lineWidth = Math.max(1.0, p.size * 0.56);
      ctx.beginPath();
      ctx.moveTo(-streak * 0.55, 0);
      ctx.lineTo(streak * 0.28, 0);
      ctx.stroke();
      ctx.restore();
      return;
    }

    if (p.kind === 'spark') {
      const speed = Math.hypot(p.vx, p.vy);
      const twinkle = 0.74 + 0.26 * Math.sin(p.tumblePhase + timeSec * 4.0);
      ctx.save();
      ctx.translate(p.x, p.y);
      if (speed > 20) {
        ctx.rotate(Math.atan2(p.vy, p.vx));
        const len = clamp(speed * 0.032, p.size * 1.4, p.size * 4.2);
        ctx.lineCap = 'round';
        ctx.globalAlpha = alpha * twinkle * 0.65;
        ctx.strokeStyle = p.strokeColor;
        ctx.lineWidth = p.size * 1.6;
        ctx.beginPath();
        ctx.moveTo(-len, 0);
        ctx.lineTo(len * 0.3, 0);
        ctx.stroke();

        ctx.globalAlpha = alpha * twinkle;
        ctx.strokeStyle = p.color;
        ctx.lineWidth = Math.max(1.0, p.size * 0.72);
        ctx.beginPath();
        ctx.moveTo(-len * 0.6, 0);
        ctx.lineTo(len * 0.25, 0);
        ctx.stroke();
      } else {
        ctx.globalAlpha = alpha * 0.4 * twinkle;
        ctx.fillStyle = p.strokeColor;
        ctx.beginPath();
        ctx.arc(0, 0, p.size * 2.1, 0, Math.PI * 2);
        ctx.fill();

        ctx.globalAlpha = alpha * twinkle;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(0, 0, p.size * 0.9, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
      return;
    }

    if (p.kind === 'fleck') {
      const tumble = Math.cos(p.tumblePhase + timeSec * 1.6);
      const scaleX = 0.2 + 0.8 * Math.abs(tumble);
      const glint = Math.pow(Math.abs(tumble), 4);
      const s = p.size;

      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.angle);
      ctx.scale(scaleX, 1);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.color;
      ctx.strokeStyle = 'rgba(33, 28, 20, 0.22)';
      ctx.lineWidth = 0.7;

      ctx.beginPath();
      if (p.isDiamond) {
        ctx.moveTo(0, -s * 1.25);
        ctx.lineTo(s * 0.92, 0);
        ctx.lineTo(0, s * 1.25);
        ctx.lineTo(-s * 0.92, 0);
        ctx.closePath();
      } else {
        ctx.rect(-s * 0.8, -s * 0.8, s * 1.6, s * 1.6);
      }
      ctx.fill();
      ctx.stroke();

      if (glint > 0.58) {
        ctx.globalAlpha = alpha * (glint - 0.58) * 1.9;
        ctx.fillStyle = '#fff9df';
        ctx.fill();
      }
      ctx.restore();
      return;
    }

    if (p.kind === 'bubble') {
      const shimmer = 0.8 + 0.2 * Math.sin(p.tumblePhase);
      ctx.save();
      ctx.translate(p.x, p.y);

      ctx.globalAlpha = alpha * 0.24 * shimmer;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(0, 0, p.size, 0, Math.PI * 2);
      ctx.fill();

      ctx.globalAlpha = alpha * 0.86 * shimmer;
      ctx.strokeStyle = p.strokeColor;
      ctx.lineWidth = Math.max(1.1, p.size * 0.26);
      ctx.beginPath();
      ctx.arc(0, 0, p.size, 0, Math.PI * 2);
      ctx.stroke();

      ctx.globalAlpha = alpha * 0.95;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = Math.max(0.9, p.size * 0.22);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(0, 0, p.size * 0.62, -Math.PI * 0.85, -Math.PI * 0.42);
      ctx.stroke();
      ctx.restore();
      return;
    }

    if (p.kind === 'droplet') {
      ctx.save();
      ctx.fillStyle = p.color;
      ctx.globalAlpha = alpha * 0.3;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * 1.55, 0, Math.PI * 2);
      ctx.fill();

      ctx.globalAlpha = alpha;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * 0.88, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      return;
    }

    if (p.kind === 'wind-slash') {
      const r = p.size;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.angle);
      ctx.lineCap = 'round';

      ctx.globalAlpha = alpha * 0.85;
      ctx.strokeStyle = p.color;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(0, 0, r, -0.75, 0.75);
      ctx.stroke();

      ctx.globalAlpha = alpha * 0.72;
      ctx.strokeStyle = '#f5f2d8';
      ctx.lineWidth = 1.0;
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.82, -0.55, 0.55);
      ctx.stroke();
      ctx.restore();
      return;
    }

    if (p.kind === 'leaf') {
      const scaleY = 0.28 + 0.72 * Math.abs(Math.cos(p.tumblePhase));
      const s = p.size;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.angle);
      ctx.scale(1, scaleY);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.color;
      ctx.strokeStyle = 'rgba(16, 62, 45, 0.38)';
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(-s * 1.25, 0);
      ctx.quadraticCurveTo(0, -s * 0.72, s * 1.25, 0);
      ctx.quadraticCurveTo(0, s * 0.72, -s * 1.25, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
      return;
    }

    if (p.kind === 'petal') {
      const scaleY = 0.25 + 0.75 * Math.abs(Math.cos(p.tumblePhase));
      const s = p.size;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.angle);
      ctx.scale(1, scaleY);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.color;
      ctx.strokeStyle = 'rgba(150, 28, 66, 0.36)';
      ctx.lineWidth = 0.8;
      // 桜の花弁（先端に切り欠きを持つ和紋形）
      ctx.beginPath();
      ctx.moveTo(-s * 1.15, 0);
      ctx.quadraticCurveTo(-s * 0.25, -s * 0.9, s * 1.05, -s * 0.45);
      ctx.lineTo(s * 0.72, 0);
      ctx.lineTo(s * 1.05, s * 0.45);
      ctx.quadraticCurveTo(-s * 0.25, s * 0.9, -s * 1.15, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
      return;
    }

    // 'starlight'
    const pulse = 0.68 + 0.32 * Math.sin(p.tumblePhase + timeSec * 3.0);
    const r = p.size * 2.1 * pulse;
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(p.angle * 0.35);

    ctx.globalAlpha = alpha * 0.38 * pulse;
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.85, 0, Math.PI * 2);
    ctx.fill();

    ctx.globalAlpha = alpha * pulse;
    ctx.strokeStyle = p.strokeColor;
    ctx.lineWidth = Math.max(1.2, p.size * 0.46);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-r, 0);
    ctx.lineTo(r, 0);
    ctx.moveTo(0, -r);
    ctx.lineTo(0, r);
    ctx.stroke();

    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = Math.max(0.7, p.size * 0.2);
    ctx.stroke();
    ctx.restore();
  }

  private drawRipple(ctx: CanvasRenderingContext2D, r: Ripple): void {
    const progress = clamp(r.age / r.life, 0, 1);
    const alpha = clamp(r.alpha * Math.pow(1 - progress, 1.55), 0, 1);
    if (alpha <= 0.008 || r.r <= 0.5) return;

    ctx.save();
    ctx.lineCap = 'round';
    ctx.globalAlpha = alpha * 0.34;
    ctx.strokeStyle = r.glowColor;
    ctx.lineWidth = r.lineWidth * (1 + progress * 1.5) * 2.4;
    ctx.beginPath();
    ctx.arc(r.x, r.y, r.r, 0, Math.PI * 2);
    ctx.stroke();

    ctx.globalAlpha = alpha;
    ctx.strokeStyle = r.color;
    ctx.lineWidth = Math.max(0.8, r.lineWidth * (1 - progress * 0.4));
    ctx.beginPath();
    ctx.arc(r.x, r.y, r.r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  private drawBolt(ctx: CanvasRenderingContext2D, b: LightningBolt, timeSec: number): void {
    const progress = clamp(b.age / b.life, 0, 1);
    const flicker = 0.65 + 0.35 * Math.sin(timeSec * 62 + b.seedOffset);
    const alpha = clamp(Math.pow(1 - progress, 1.2) * flicker, 0, 1);
    if (alpha <= 0.02) return;

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    for (const seg of b.segments) {
      if (seg.points.length < 2) continue;
      ctx.beginPath();
      ctx.moveTo(seg.points[0][0], seg.points[0][1]);
      for (let i = 1; i < seg.points.length; i++) {
        ctx.lineTo(seg.points[i][0], seg.points[i][1]);
      }

      // 紫電の外郭グロー
      ctx.globalAlpha = alpha * 0.52;
      ctx.strokeStyle = b.outerColor;
      ctx.lineWidth = 6.2 * seg.widthMul;
      ctx.stroke();

      // 黄金の中核
      ctx.globalAlpha = alpha * 0.92;
      ctx.strokeStyle = b.midColor;
      ctx.lineWidth = 2.8 * seg.widthMul;
      ctx.stroke();

      // 白光の電撃芯
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = '#fffce6';
      ctx.lineWidth = 1.2 * seg.widthMul;
      ctx.stroke();
    }

    ctx.restore();
  }

  private drawRay(ctx: CanvasRenderingContext2D, ray: SpeedRay): void {
    const progress = clamp(ray.age / ray.life, 0, 1);
    const alpha = clamp((1 - progress) * (1 - progress) * 0.78, 0, 1);
    if (alpha <= 0.01) return;

    const rStart = lerp(ray.innerR, ray.outerR * 0.68, progress);
    const rEnd = lerp(ray.innerR * 1.15, ray.outerR, Math.sqrt(progress));
    const cos = Math.cos(ray.angle);
    const sin = Math.sin(ray.angle);

    ctx.save();
    ctx.lineCap = 'round';
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = ray.color;
    ctx.lineWidth = ray.width * (1 - progress * 0.5);
    ctx.beginPath();
    ctx.moveTo(ray.x + cos * rStart, ray.y + sin * rStart);
    ctx.lineTo(ray.x + cos * rEnd, ray.y + sin * rEnd);
    ctx.stroke();
    ctx.restore();
  }

  render(timeSec: number): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const safeTime = Number.isFinite(timeSec) ? timeSec : 0;

    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.width, this.height);

    for (let i = 0; i < this.rays.length; i++) {
      this.drawRay(ctx, this.rays[i]);
    }
    for (let i = 0; i < this.ripples.length; i++) {
      this.drawRipple(ctx, this.ripples[i]);
    }
    for (let i = 0; i < this.bolts.length; i++) {
      this.drawBolt(ctx, this.bolts[i], safeTime);
    }
    for (let i = 0; i < this.particles.length; i++) {
      this.drawParticle(ctx, this.particles[i], safeTime);
    }

    ctx.restore();
  }
}
