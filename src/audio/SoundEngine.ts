const MUTE_STORAGE_KEY = 'manor_mystery_muted';

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private muted = false;
  private noiseBuffer: AudioBuffer | null = null;

  constructor() {
    try {
      this.muted = window.localStorage.getItem(MUTE_STORAGE_KEY) === '1';
    } catch {
      this.muted = false;
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    try {
      window.localStorage.setItem(MUTE_STORAGE_KEY, muted ? '1' : '0');
    } catch {
      // Ignore storage errors in restricted environments
    }
  }

  public toggleMuted(): boolean {
    this.setMuted(!this.muted);
    if (!this.muted) {
      this.unlock();
      this.playPin();
    }
    return this.muted;
  }

  public unlock(): void {
    const ctx = this.ensureContext();
    if (ctx && ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
  }

  private ensureContext(): AudioContext | null {
    if (this.muted) return null;
    if (!this.ctx) {
      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return null;
        this.ctx = new AudioCtx();
      } catch {
        return null;
      }
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private getNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.noiseBuffer && this.noiseBuffer.sampleRate === ctx.sampleRate) {
      return this.noiseBuffer;
    }
    const len = Math.floor(ctx.sampleRate * 0.12);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buf;
    return buf;
  }

  private tone(
    freq: number,
    endFreq: number,
    duration: number,
    type: OscillatorType,
    gainPeak: number,
    delay = 0
  ): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    try {
      const t0 = ctx.currentTime + delay;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, t0);
      if (endFreq !== freq) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t0 + duration);
      }
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.linearRampToValueAtTime(gainPeak, t0 + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + duration + 0.01);
    } catch {
      // Ignore audio errors
    }
  }

  private noiseBurst(duration: number, filterFreq: number, gainPeak: number): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    try {
      const t0 = ctx.currentTime;
      const src = ctx.createBufferSource();
      src.buffer = this.getNoiseBuffer(ctx);
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(filterFreq, t0);
      filter.Q.setValueAtTime(1.8, t0);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.linearRampToValueAtTime(gainPeak, t0 + 0.005);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      src.start(t0);
      src.stop(t0 + duration + 0.01);
    } catch {
      // Ignore audio errors
    }
  }

  public playHover(): void {
    this.tone(720, 880, 0.04, 'triangle', 0.03);
  }

  public playCardSnap(): void {
    this.noiseBurst(0.065, 1900, 0.11);
    this.tone(320, 180, 0.055, 'triangle', 0.05);
  }

  public playPin(): void {
    this.tone(240, 110, 0.07, 'sine', 0.12);
    this.noiseBurst(0.04, 1200, 0.06);
  }

  public playTurnBell(): void {
    this.tone(587.33, 587.33, 0.16, 'triangle', 0.09, 0);
    this.tone(880, 880, 0.24, 'triangle', 0.08, 0.09);
  }

  public playChainTick(): void {
    this.tone(460, 390, 0.045, 'square', 0.025);
  }

  public playSuggest(): void {
    this.tone(220, 220, 0.26, 'triangle', 0.08, 0);
    this.tone(261.63, 261.63, 0.26, 'triangle', 0.07, 0.04);
    this.tone(329.63, 329.63, 0.3, 'triangle', 0.06, 0.08);
  }

  public playReveal(): void {
    this.tone(523.25, 523.25, 0.14, 'sine', 0.09, 0);
    this.tone(659.25, 659.25, 0.22, 'sine', 0.09, 0.08);
  }

  public playPower(): void {
    this.tone(440, 660, 0.14, 'sawtooth', 0.05, 0);
    this.tone(660, 880, 0.18, 'triangle', 0.06, 0.08);
  }

  public playTimerTick(): void {
    this.tone(920, 740, 0.04, 'sine', 0.05);
  }

  public playCockHammer(): void {
    this.tone(1450, 920, 0.035, 'square', 0.07, 0);
    this.noiseBurst(0.025, 3200, 0.08);
  }

  public playGunshot(hit: boolean): void {
    this.tone(170, 38, 0.22, 'sawtooth', 0.2, 0);
    this.noiseBurst(0.16, 1300, 0.26);
    if (hit) {
      this.tone(330, 440, 0.24, 'triangle', 0.08, 0.12);
    } else {
      this.tone(210, 120, 0.24, 'sawtooth', 0.08, 0.12);
    }
  }

  public playAccuse(won: boolean): void {
    if (won) {
      this.tone(392, 392, 0.18, 'triangle', 0.1, 0);
      this.tone(493.88, 493.88, 0.18, 'triangle', 0.1, 0.09);
      this.tone(587.33, 587.33, 0.22, 'triangle', 0.1, 0.18);
      this.tone(783.99, 783.99, 0.42, 'triangle', 0.11, 0.27);
    } else {
      this.tone(233.08, 185, 0.25, 'sawtooth', 0.07, 0);
      this.tone(174.61, 130.81, 0.38, 'sawtooth', 0.08, 0.14);
    }
  }
}
