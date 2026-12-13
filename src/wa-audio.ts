import type { ElementId } from './elements';

/**
 * montuzuri/js/wa-audio.js 準拠の純 WebAudio 和楽器＆筆音サウンドエンジン。
 * 寺院残響コンボリューションリバーブ上で、以下を生成する：
 * - playClickTick(): 拍子木・木札の微小クリック音
 * - playBrushSweep(): ピンクノイズによる和紙筆運び音
 * - playCrestChime(): 太鼓＋琴（律音階 / 都節音階）アルペジオ＋鈴の和音
 */

interface AudioProfile {
  scale: readonly number[];
  stepOffset: number;
  arpStepSec: number;
  kotoBright: number;
  taikoHz: number;
  suzuLevel: number;
}

interface VoiceToken {
  endTime: number;
  stopFn: (() => void) | null;
}

const MIYAKO_BUSHI: readonly number[] = [50, 51, 55, 57, 60, 62, 63, 67, 69, 72, 74, 75];
const RITSU: readonly number[] = [50, 52, 55, 57, 59, 62, 64, 67, 69, 71, 74];

const ELEMENT_PROFILES: Record<ElementId, AudioProfile> = {
  fire: {
    scale: MIYAKO_BUSHI,
    stepOffset: 0,
    arpStepSec: 0.072,
    kotoBright: 4.8,
    taikoHz: 46,
    suzuLevel: 0.18,
  },
  thunder: {
    scale: RITSU,
    stepOffset: 1,
    arpStepSec: 0.068,
    kotoBright: 4.9,
    taikoHz: 48,
    suzuLevel: 0.28,
  },
  water: {
    scale: RITSU,
    stepOffset: 1,
    arpStepSec: 0.092,
    kotoBright: 3.7,
    taikoHz: 50,
    suzuLevel: 0.3,
  },
  wind: {
    scale: RITSU,
    stepOffset: 0,
    arpStepSec: 0.082,
    kotoBright: 4.2,
    taikoHz: 52,
    suzuLevel: 0.24,
  },
  blossom: {
    scale: MIYAKO_BUSHI,
    stepOffset: 2,
    arpStepSec: 0.098,
    kotoBright: 3.3,
    taikoHz: 55,
    suzuLevel: 0.28,
  },
};

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return v < min ? min : v > max ? max : v;
}

function midiToHz(midi: number): number {
  const safeMidi = clamp(Number.isFinite(midi) ? midi : 62, 24, 108);
  return 440 * Math.pow(2, (safeMidi - 69) / 12);
}

function createPanNode(ctx: AudioContext, panValue: number): AudioNode {
  if (typeof ctx.createStereoPanner === 'function') {
    const panner = ctx.createStereoPanner();
    panner.pan.value = clamp(panValue, -1, 1);
    return panner;
  }
  const fallback = ctx.createGain();
  fallback.gain.value = 1;
  return fallback;
}

export class WaAudio {
  enabled = false;
  private readonly maxVoices = 18;
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private dryGain: GainNode | null = null;
  private wetGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private convolver: ConvolverNode | null = null;
  private reverbDamp: BiquadFilterNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private voices = new Set<VoiceToken>();
  private lastBrushMs = 0;
  private readonly brushCooldownMs = 120;
  private lastClickMs = 0;
  private suspendTimer: ReturnType<typeof setTimeout> | null = null;
  private enablePromise: Promise<boolean> | null = null;
  private chordCursor = 0;

  private buildReverbImpulse(ctx: AudioContext): AudioBuffer {
    const duration = 2.8;
    const sampleRate = ctx.sampleRate || 44100;
    const length = Math.max(1, Math.floor(sampleRate * duration));
    const impulse = ctx.createBuffer(2, length, sampleRate);
    const chL = impulse.getChannelData(0);
    const chR = impulse.getChannelData(1);

    const earlyTaps: readonly [number, number, number][] = [
      [0.014, 0.32, 0.18],
      [0.023, 0.16, 0.3],
      [0.037, 0.24, 0.14],
      [0.052, 0.12, 0.23],
      [0.071, 0.19, 0.15],
      [0.094, 0.11, 0.16],
      [0.122, 0.13, 0.09],
    ];
    for (let i = 0; i < earlyTaps.length; i++) {
      const idxL = Math.min(length - 1, Math.floor(earlyTaps[i][0] * sampleRate));
      const idxR = Math.min(length - 1, Math.floor((earlyTaps[i][0] + 0.004) * sampleRate));
      chL[idxL] += earlyTaps[i][1];
      chR[idxR] += earlyTaps[i][2];
    }

    let seed = 0x51a7c93d;
    const nextNoise = (): number => {
      seed = (seed + 0x6d2b79f5) >>> 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return (((t ^ (t >>> 14)) >>> 0) / 4294967296) * 2 - 1;
    };

    let lpL = 0;
    let lpR = 0;
    for (let i = 0; i < length; i++) {
      const t = i / sampleRate;
      const norm = i / length;
      const env = Math.exp(-t * 2.15) * Math.pow(1 - norm, 1.55);
      const fadeIn = norm < 0.018 ? norm / 0.018 : 1;
      const damp = clamp(0.45 + norm * 0.48, 0.45, 0.93);

      const nL = nextNoise() * env * fadeIn * 0.42;
      const nR = nextNoise() * env * fadeIn * 0.42;

      lpL = lpL * damp + nL * (1 - damp);
      lpR = lpR * damp + nR * (1 - damp);

      chL[i] += lpL;
      chR[i] += lpR;
    }

    return impulse;
  }

  private buildNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const sampleRate = ctx.sampleRate || 44100;
    const length = Math.max(1, Math.floor(sampleRate * 1.5));
    const buffer = ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.95 * b2 + white * 0.048;
      data[i] = clamp((b0 + b1 + b2 + white * 0.22) * 0.55, -1, 1);
    }
    return buffer;
  }

  private ensureGraph(): boolean {
    if (this.ctx) return true;
    if (typeof window === 'undefined') return false;
    const w = window as unknown as {
      AudioContext?: typeof AudioContext;
      webkitAudioContext?: typeof AudioContext;
    };
    const AudioCtx = w.AudioContext ?? w.webkitAudioContext;
    if (typeof AudioCtx !== 'function') return false;

    const ctx = new AudioCtx();
    const masterGain = ctx.createGain();
    masterGain.gain.value = 0.0001;

    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -16;
    compressor.knee.value = 18;
    compressor.ratio.value = 4;
    compressor.attack.value = 0.004;
    compressor.release.value = 0.18;

    const dryGain = ctx.createGain();
    dryGain.gain.value = 0.86;

    const wetGain = ctx.createGain();
    wetGain.gain.value = 0.36;

    const convolver = ctx.createConvolver();
    convolver.buffer = this.buildReverbImpulse(ctx);

    const reverbDamp = ctx.createBiquadFilter();
    reverbDamp.type = 'lowpass';
    reverbDamp.frequency.value = 3800;
    reverbDamp.Q.value = 0.6;

    dryGain.connect(compressor);
    wetGain.connect(convolver);
    convolver.connect(reverbDamp);
    reverbDamp.connect(compressor);
    compressor.connect(masterGain);
    masterGain.connect(ctx.destination);

    this.ctx = ctx;
    this.masterGain = masterGain;
    this.compressor = compressor;
    this.dryGain = dryGain;
    this.wetGain = wetGain;
    this.convolver = convolver;
    this.reverbDamp = reverbDamp;
    this.noiseBuffer = this.buildNoiseBuffer(ctx);
    return true;
  }

  async enable(): Promise<boolean> {
    if (this.suspendTimer !== null) {
      clearTimeout(this.suspendTimer);
      this.suspendTimer = null;
    }

    if (this.enablePromise) {
      return await this.enablePromise;
    }

    const task = this.doEnable();
    this.enablePromise = task;
    try {
      return await task;
    } finally {
      if (this.enablePromise === task) {
        this.enablePromise = null;
      }
    }
  }

  private async doEnable(): Promise<boolean> {
    try {
      if (!this.ensureGraph() || !this.ctx || !this.masterGain) {
        this.enabled = false;
        return false;
      }

      if (this.ctx.state === 'suspended') {
        let timeoutId: ReturnType<typeof setTimeout> | null = null;
        await Promise.race([
          this.ctx.resume().catch(() => {}),
          new Promise<void>((resolve) => {
            timeoutId = setTimeout(resolve, 1000);
          }),
        ]);
        if (timeoutId !== null) clearTimeout(timeoutId);
      }

      if (this.ctx.state !== 'running') {
        this.enabled = false;
        return false;
      }

      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setValueAtTime(Math.max(0.0001, this.masterGain.gain.value), now);
      this.masterGain.gain.linearRampToValueAtTime(0.85, now + 0.05);
      this.enabled = true;
      return true;
    } catch {
      this.enabled = false;
      return false;
    }
  }

  disable(): void {
    this.enabled = false;
    if (!this.ctx || !this.masterGain) return;

    try {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setValueAtTime(Math.max(0.0001, this.masterGain.gain.value), now);
      this.masterGain.gain.linearRampToValueAtTime(0.0001, now + 0.045);

      if (this.suspendTimer !== null) clearTimeout(this.suspendTimer);
      this.suspendTimer = setTimeout(() => {
        this.suspendTimer = null;
        if (!this.enabled && this.ctx && this.ctx.state === 'running') {
          this.ctx.suspend().catch(() => {});
        }
      }, 65);
    } catch {
      // 終了時のエラーは無視
    }
  }

  async toggle(): Promise<boolean> {
    if (this.enabled) {
      this.disable();
      return false;
    }
    return await this.enable();
  }

  private pruneVoices(now: number): void {
    for (const token of this.voices) {
      if (now >= token.endTime) {
        this.voices.delete(token);
      }
    }
  }

  private acquireVoice(
    endTime: number,
    allowSteal: boolean,
    stopFn: (() => void) | null,
  ): (() => void) | null {
    if (!this.ctx) return null;
    const now = this.ctx.currentTime;
    this.pruneVoices(now);

    if (this.voices.size >= this.maxVoices) {
      if (!allowSteal) return null;
      const oldest = this.voices.values().next().value;
      if (oldest) {
        this.voices.delete(oldest);
        if (typeof oldest.stopFn === 'function') {
          try {
            oldest.stopFn();
          } catch {
            // クリーンアップエラーは無視
          }
        }
      }
    }

    if (this.voices.size >= this.maxVoices) return null;

    const token: VoiceToken = { endTime, stopFn };
    this.voices.add(token);
    return () => {
      this.voices.delete(token);
    };
  }

  isReady(): boolean {
    return Boolean(this.enabled && this.ctx && this.ctx.state === 'running');
  }

  private playTaikoThump(startTime: number, baseHz: number, gainLevel: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.dryGain || !this.wetGain) return;
    const dur = 0.68;
    const safeHz = clamp(baseHz, 36, 90);

    const oscMain = ctx.createOscillator();
    const oscBody = ctx.createOscillator();
    const bodyGain = ctx.createGain();
    const env = ctx.createGain();
    const drySend = ctx.createGain();
    const wetSend = ctx.createGain();

    let cleaned = false;
    const stopVoice = (): void => {
      if (cleaned) return;
      cleaned = true;
      try {
        oscMain.stop();
        oscBody.stop();
      } catch {
        // already stopped
      }
      try {
        env.disconnect();
      } catch {
        // already disconnected
      }
    };

    const release = this.acquireVoice(startTime + dur + 0.05, true, stopVoice);
    if (!release) return;

    oscMain.type = 'sine';
    oscMain.frequency.setValueAtTime(safeHz * 2.15, startTime);
    oscMain.frequency.exponentialRampToValueAtTime(safeHz, startTime + 0.095);
    oscMain.frequency.exponentialRampToValueAtTime(safeHz * 0.88, startTime + dur);

    oscBody.type = 'triangle';
    oscBody.frequency.setValueAtTime(safeHz * 2.0, startTime);
    oscBody.frequency.exponentialRampToValueAtTime(safeHz * 1.45, startTime + 0.14);
    bodyGain.gain.setValueAtTime(0.16, startTime);
    bodyGain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.18);

    env.gain.setValueAtTime(0.0001, startTime);
    env.gain.linearRampToValueAtTime(gainLevel, startTime + 0.008);
    env.gain.exponentialRampToValueAtTime(0.0001, startTime + dur);

    drySend.gain.value = 0.85;
    wetSend.gain.value = 0.45;

    oscMain.connect(env);
    oscBody.connect(bodyGain);
    bodyGain.connect(env);

    env.connect(drySend);
    env.connect(wetSend);
    drySend.connect(this.dryGain);
    wetSend.connect(this.wetGain);

    oscMain.onended = () => {
      release();
      stopVoice();
    };

    oscMain.start(startTime);
    oscBody.start(startTime);
    oscMain.stop(startTime + dur + 0.02);
    oscBody.stop(startTime + dur + 0.02);
  }

  private playKotoPluck(
    startTime: number,
    freq: number,
    brightness: number,
    pan: number,
    gainLevel: number,
    bendCents: number,
  ): void {
    const ctx = this.ctx;
    if (!ctx || !this.dryGain || !this.wetGain) return;
    const dur = 1.35;
    const safeFreq = clamp(freq, 80, 3200);

    const oscA = ctx.createOscillator();
    const oscB = ctx.createOscillator();
    const oscBGain = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    const env = ctx.createGain();
    const panner = createPanNode(ctx, pan);
    const drySend = ctx.createGain();
    const wetSend = ctx.createGain();

    let pluckSrc: AudioBufferSourceNode | null = null;
    let cleaned = false;
    const stopVoice = (): void => {
      if (cleaned) return;
      cleaned = true;
      try {
        oscA.stop();
        oscB.stop();
        if (pluckSrc) pluckSrc.stop();
      } catch {
        // already stopped
      }
      try {
        panner.disconnect();
      } catch {
        // already disconnected
      }
    };

    const release = this.acquireVoice(startTime + dur + 0.05, true, stopVoice);
    if (!release) return;

    const startFreq = bendCents ? safeFreq * Math.pow(2, bendCents / 1200) : safeFreq;
    oscA.type = 'sawtooth';
    oscA.frequency.setValueAtTime(startFreq, startTime);
    if (bendCents) {
      oscA.frequency.exponentialRampToValueAtTime(safeFreq, startTime + 0.09);
    }

    oscB.type = 'triangle';
    oscB.frequency.setValueAtTime(startFreq * 2.0, startTime);
    if (bendCents) {
      oscB.frequency.exponentialRampToValueAtTime(safeFreq * 2.0, startTime + 0.09);
    }
    oscBGain.gain.value = 0.28;

    filter.type = 'lowpass';
    filter.Q.value = 1.7;
    filter.frequency.setValueAtTime(clamp(safeFreq * brightness, 400, 9500), startTime);
    filter.frequency.exponentialRampToValueAtTime(clamp(safeFreq * 1.35, 180, 4000), startTime + 0.42);

    env.gain.setValueAtTime(0.0001, startTime);
    env.gain.linearRampToValueAtTime(gainLevel, startTime + 0.005);
    env.gain.exponentialRampToValueAtTime(gainLevel * 0.24, startTime + 0.24);
    env.gain.exponentialRampToValueAtTime(0.0001, startTime + dur);

    drySend.gain.value = 0.78;
    wetSend.gain.value = 0.56;

    oscA.connect(filter);
    oscB.connect(oscBGain);
    oscBGain.connect(filter);

    if (this.noiseBuffer) {
      pluckSrc = ctx.createBufferSource();
      pluckSrc.buffer = this.noiseBuffer;
      const pluckBP = ctx.createBiquadFilter();
      pluckBP.type = 'bandpass';
      pluckBP.frequency.value = clamp(safeFreq * 2.4, 600, 5200);
      pluckBP.Q.value = 2.6;
      const pluckGain = ctx.createGain();
      pluckGain.gain.setValueAtTime(gainLevel * 0.42, startTime);
      pluckGain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.016);
      pluckSrc.connect(pluckBP);
      pluckBP.connect(pluckGain);
      pluckGain.connect(filter);
      pluckSrc.start(startTime);
      pluckSrc.stop(startTime + 0.025);
    }

    filter.connect(env);
    env.connect(panner);
    panner.connect(drySend);
    panner.connect(wetSend);
    drySend.connect(this.dryGain);
    wetSend.connect(this.wetGain);

    oscA.onended = () => {
      release();
      stopVoice();
    };

    oscA.start(startTime);
    oscB.start(startTime);
    oscA.stop(startTime + dur + 0.02);
    oscB.stop(startTime + dur + 0.02);
  }

  private playSuzuBell(startTime: number, freq: number, pan: number, gainLevel: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.dryGain || !this.wetGain) return;
    const dur = 1.65;
    const safeFreq = clamp(freq, 400, 5400);

    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const osc2Gain = ctx.createGain();
    const env = ctx.createGain();
    const panner = createPanNode(ctx, pan);
    const drySend = ctx.createGain();
    const wetSend = ctx.createGain();

    let cleaned = false;
    const stopVoice = (): void => {
      if (cleaned) return;
      cleaned = true;
      try {
        osc1.stop();
        osc2.stop();
      } catch {
        // already stopped
      }
      try {
        panner.disconnect();
      } catch {
        // already disconnected
      }
    };

    const release = this.acquireVoice(startTime + dur + 0.05, false, stopVoice);
    if (!release) return;

    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(safeFreq, startTime);

    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(clamp(safeFreq * 2.756, 500, 12000), startTime);
    osc2Gain.gain.setValueAtTime(0.22, startTime);
    osc2Gain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.45);

    env.gain.setValueAtTime(0.0001, startTime);
    env.gain.linearRampToValueAtTime(gainLevel, startTime + 0.014);
    env.gain.exponentialRampToValueAtTime(0.0001, startTime + dur);

    drySend.gain.value = 0.42;
    wetSend.gain.value = 0.88;

    osc1.connect(env);
    osc2.connect(osc2Gain);
    osc2Gain.connect(env);

    env.connect(panner);
    panner.connect(drySend);
    panner.connect(wetSend);
    drySend.connect(this.dryGain);
    wetSend.connect(this.wetGain);

    osc1.onended = () => {
      release();
      stopVoice();
    };

    osc1.start(startTime);
    osc2.start(startTime);
    osc1.stop(startTime + dur + 0.02);
    osc2.stop(startTime + dur + 0.02);
  }

  playCrestChime(elementId: ElementId, symmetry = 5): void {
    if (!this.isReady() || !this.ctx) return;

    const profile = ELEMENT_PROFILES[elementId] ?? ELEMENT_PROFILES.wind;
    const scale = profile.scale;
    const safeSym = clamp(Math.round(Number.isFinite(symmetry) ? symmetry : 5), 2, 24);
    const noteCount = clamp(safeSym <= 3 ? 4 : safeSym <= 6 ? 5 : 6, 4, 6);
    const now = this.ctx.currentTime + 0.008;

    this.playTaikoThump(now, profile.taikoHz, 0.24);

    this.chordCursor = (this.chordCursor + 1) % 3;
    const startIdx = (profile.stepOffset + this.chordCursor) % Math.max(1, scale.length - noteCount - 1);
    const intervals = [0, 2, 3, 5, 6, 8];

    for (let i = 0; i < noteCount; i++) {
      const idx = Math.min(scale.length - 1, startIdx + intervals[i]);
      const midi = scale[idx];
      const freq = midiToHz(midi);
      const t = now + 0.02 + i * profile.arpStepSec;
      const pan = ((i / Math.max(1, noteCount - 1)) * 2 - 1) * 0.45;
      const gain = 0.13 - i * 0.01;
      const bend = i === 1 ? -24 : 0;
      this.playKotoPluck(t, freq, profile.kotoBright, pan, gain, bend);
    }

    const suzuMidi = scale[Math.min(scale.length - 1, startIdx + 5)] + 12;
    const suzuMidi2 = scale[Math.min(scale.length - 1, startIdx + 7)] + 12;
    this.playSuzuBell(now + 0.12, midiToHz(suzuMidi), -0.25, 0.055 * (profile.suzuLevel / 0.24));
    if (noteCount >= 5) {
      this.playSuzuBell(now + 0.26, midiToHz(suzuMidi2), 0.32, 0.042 * (profile.suzuLevel / 0.24));
    }
  }

  playBrushSweep(speedNorm = 0.5, nx = 0.5): void {
    if (!this.isReady() || !this.ctx || !this.noiseBuffer || !this.dryGain || !this.wetGain) return;

    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (nowMs - this.lastBrushMs < this.brushCooldownMs) return;

    const speed = clamp(Number.isFinite(speedNorm) ? speedNorm : 0.5, 0, 1);
    if (speed < 0.04) return;
    this.lastBrushMs = nowMs;

    const safeNx = clamp(Number.isFinite(nx) ? nx : 0.5, 0, 1);
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const dur = 0.17 + speed * 0.11;

    const src = ctx.createBufferSource();
    const bp = ctx.createBiquadFilter();
    const lp = ctx.createBiquadFilter();
    const env = ctx.createGain();
    const panner = createPanNode(ctx, (safeNx * 2 - 1) * 0.65);
    const drySend = ctx.createGain();
    const wetSend = ctx.createGain();

    let cleaned = false;
    const stopVoice = (): void => {
      if (cleaned) return;
      cleaned = true;
      try {
        src.stop();
      } catch {
        // already stopped
      }
      try {
        panner.disconnect();
      } catch {
        // already disconnected
      }
    };

    const release = this.acquireVoice(now + dur + 0.04, false, stopVoice);
    if (!release) return;

    src.buffer = this.noiseBuffer;
    const offset = Math.random() * Math.max(0.1, this.noiseBuffer.duration - dur - 0.05);

    const centerHz = 360 + speed * 1180;
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(centerHz * 0.82, now);
    bp.frequency.exponentialRampToValueAtTime(centerHz * 1.18, now + dur * 0.65);
    bp.Q.value = 1.6 + speed * 1.1;

    lp.type = 'lowpass';
    lp.frequency.value = 2600;

    const peakGain = 0.016 + speed * 0.052;
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(peakGain, now + 0.028);
    env.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    drySend.gain.value = 0.72;
    wetSend.gain.value = 0.35;

    src.connect(bp);
    bp.connect(lp);
    lp.connect(env);
    env.connect(panner);
    panner.connect(drySend);
    panner.connect(wetSend);
    drySend.connect(this.dryGain);
    wetSend.connect(this.wetGain);

    src.onended = () => {
      release();
      stopVoice();
    };

    src.start(now, offset, dur + 0.02);
  }

  playClickTick(): void {
    if (!this.isReady() || !this.ctx || !this.dryGain || !this.wetGain) return;

    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (nowMs - this.lastClickMs < 28) return;
    this.lastClickMs = nowMs;

    const ctx = this.ctx;
    const now = ctx.currentTime;
    const dur = 0.042;

    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const osc2Gain = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    const env = ctx.createGain();
    const drySend = ctx.createGain();
    const wetSend = ctx.createGain();

    let tapSrc: AudioBufferSourceNode | null = null;
    let cleaned = false;
    const stopVoice = (): void => {
      if (cleaned) return;
      cleaned = true;
      try {
        osc1.stop();
        osc2.stop();
        if (tapSrc) tapSrc.stop();
      } catch {
        // already stopped
      }
      try {
        env.disconnect();
      } catch {
        // already disconnected
      }
    };

    const release = this.acquireVoice(now + dur + 0.02, false, stopVoice);
    if (!release) return;

    osc1.type = 'triangle';
    osc1.frequency.setValueAtTime(1240, now);
    osc1.frequency.exponentialRampToValueAtTime(980, now + 0.018);

    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(1920, now);
    osc2Gain.gain.value = 0.45;

    filter.type = 'bandpass';
    filter.frequency.value = 1480;
    filter.Q.value = 2.2;

    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(0.14, now + 0.002);
    env.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    drySend.gain.value = 0.92;
    wetSend.gain.value = 0.14;

    osc1.connect(filter);
    osc2.connect(osc2Gain);
    osc2Gain.connect(filter);

    if (this.noiseBuffer) {
      tapSrc = ctx.createBufferSource();
      tapSrc.buffer = this.noiseBuffer;
      const tapBP = ctx.createBiquadFilter();
      tapBP.type = 'bandpass';
      tapBP.frequency.value = 2500;
      tapBP.Q.value = 3.2;
      const tapGain = ctx.createGain();
      tapGain.gain.setValueAtTime(0.11, now);
      tapGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.009);
      tapSrc.connect(tapBP);
      tapBP.connect(tapGain);
      tapGain.connect(env);
      tapSrc.start(now);
      tapSrc.stop(now + 0.012);
    }

    filter.connect(env);
    env.connect(drySend);
    env.connect(wetSend);
    drySend.connect(this.dryGain);
    wetSend.connect(this.wetGain);

    osc1.onended = () => {
      release();
      stopVoice();
    };

    osc1.start(now);
    osc2.start(now);
    osc1.stop(now + dur + 0.005);
    osc2.stop(now + dur + 0.005);
  }

  dispose(): void {
    this.disable();
    for (const token of Array.from(this.voices)) {
      try {
        token.stopFn?.();
      } catch {
        // ignore
      }
    }
    this.voices.clear();
    if (this.compressor) {
      try {
        this.compressor.disconnect();
      } catch {
        // ignore
      }
    }
    if (this.convolver) {
      try {
        this.convolver.disconnect();
      } catch {
        // ignore
      }
    }
    if (this.reverbDamp) {
      try {
        this.reverbDamp.disconnect();
      } catch {
        // ignore
      }
    }
    this.ctx?.close?.().catch(() => {});
    this.ctx = null;
  }
}
