// Pure procedural Web Audio API cartoon sound synthesizer for Junk Fort: Chicken Heist.
// Zero external audio assets — tight envelopes and master limiting for clean mobile playback.

const MASTER_GAIN = 0.35;

export class SoundFX {
  constructor() {
    this.muted = false;
    this.ctx = null;
    this._master = null;
    this._compressor = null;
    this._noiseBuffer = null;
  }

  /**
   * Lazily create and unlock the AudioContext on user gesture.
   * Safe to call repeatedly on every tap or keydown.
   */
  unlock() {
    if (typeof window === 'undefined') return false;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;

      if (!this.ctx) {
        this.ctx = new AC();
        this._master = this.ctx.createGain();
        this._master.gain.value = this.muted ? 0 : MASTER_GAIN;

        if (typeof this.ctx.createDynamicsCompressor === 'function') {
          const comp = this.ctx.createDynamicsCompressor();
          comp.threshold.value = -12;
          comp.knee.value = 18;
          comp.ratio.value = 6;
          comp.attack.value = 0.005;
          comp.release.value = 0.09;
          this._compressor = comp;
          this._master.connect(comp);
          comp.connect(this.ctx.destination);
        } else {
          this._master.connect(this.ctx.destination);
        }
      }

      if (this.ctx.state === 'suspended') {
        const res = this.ctx.resume();
        if (res && typeof res.catch === 'function') {
          res.catch(() => {});
        }
      }
      return true;
    } catch {
      return false;
    }
  }

  setMuted(val) {
    this.muted = Boolean(val);
    if (this._master && this.ctx) {
      try {
        const now = this.ctx.currentTime;
        this._master.gain.cancelScheduledValues(now);
        this._master.gain.setTargetAtTime(this.muted ? 0 : MASTER_GAIN, now, 0.015);
      } catch {
        this._master.gain.value = this.muted ? 0 : MASTER_GAIN;
      }
    }
    return this.muted;
  }

  toggleMute() {
    return this.setMuted(!this.muted);
  }

  play(name, ...args) {
    if (typeof this[name] === 'function' && name !== 'play' && name !== 'unlock' && name !== 'setMuted' && name !== 'toggleMute') {
      return this[name](...args);
    }
    return undefined;
  }

  _ready() {
    if (this.muted) return null;
    if (!this.ctx) {
      if (!this.unlock()) return null;
    }
    if (!this.ctx || !this._master) return null;
    if (this.ctx.state === 'suspended') {
      try {
        this.ctx.resume().catch(() => {});
      } catch {
        return null;
      }
    }
    if (this.ctx.state === 'closed') return null;
    return this.ctx;
  }

  _getNoiseBuffer(ctx) {
    if (this._noiseBuffer && this._noiseBuffer.sampleRate === ctx.sampleRate) {
      return this._noiseBuffer;
    }
    const len = Math.floor(ctx.sampleRate * 1.0);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this._noiseBuffer = buf;
    return buf;
  }

  _tone(ctx, opts) {
    const {
      type = 'sine',
      f0 = 440,
      f1 = f0,
      start = ctx.currentTime,
      dur = 0.15,
      gain = 0.5,
      attack = 0.006,
      curve = 'exp',
      detune = 0,
      filterType = null,
      filterF0 = 2000,
      filterF1 = filterF0,
      q = 1,
      vibratoHz = 0,
      vibratoDepth = 0,
    } = opts;

    const osc = ctx.createOscillator();
    osc.type = type;
    osc.detune.value = detune;
    const safeF0 = Math.max(20, f0);
    const safeF1 = Math.max(20, f1);
    osc.frequency.setValueAtTime(safeF0, start);
    if (safeF1 !== safeF0) {
      if (curve === 'exp') {
        osc.frequency.exponentialRampToValueAtTime(safeF1, start + dur);
      } else {
        osc.frequency.linearRampToValueAtTime(safeF1, start + dur);
      }
    }

    let lfo = null;
    let lfoGain = null;
    if (vibratoHz > 0 && vibratoDepth > 0) {
      lfo = ctx.createOscillator();
      lfoGain = ctx.createGain();
      lfo.type = 'sine';
      lfo.frequency.setValueAtTime(vibratoHz, start);
      lfoGain.gain.setValueAtTime(vibratoDepth, start);
      lfo.connect(lfoGain);
      lfoGain.connect(osc.frequency);
      lfo.start(start);
      lfo.stop(start + dur + 0.03);
    }

    const env = ctx.createGain();
    const atk = Math.min(attack, dur * 0.4);
    env.gain.setValueAtTime(0.0001, start);
    env.gain.linearRampToValueAtTime(gain, start + atk);
    env.gain.exponentialRampToValueAtTime(0.0001, start + dur);

    if (filterType) {
      const filt = ctx.createBiquadFilter();
      filt.type = filterType;
      filt.Q.setValueAtTime(q, start);
      filt.frequency.setValueAtTime(Math.max(40, filterF0), start);
      if (filterF1 !== filterF0) {
        filt.frequency.exponentialRampToValueAtTime(Math.max(40, filterF1), start + dur);
      }
      osc.connect(filt);
      filt.connect(env);
    } else {
      osc.connect(env);
    }

    env.connect(this._master);
    osc.start(start);
    osc.stop(start + dur + 0.025);
  }

  _noise(ctx, opts) {
    const {
      start = ctx.currentTime,
      dur = 0.15,
      gain = 0.4,
      attack = 0.005,
      filterType = 'bandpass',
      f0 = 1000,
      f1 = f0,
      q = 1.5,
      offset = 0,
    } = opts;

    const src = ctx.createBufferSource();
    src.buffer = this._getNoiseBuffer(ctx);
    src.loop = true;

    const filt = ctx.createBiquadFilter();
    filt.type = filterType;
    filt.Q.setValueAtTime(q, start);
    filt.frequency.setValueAtTime(Math.max(40, f0), start);
    if (f1 !== f0) {
      filt.frequency.exponentialRampToValueAtTime(Math.max(40, f1), start + dur);
    }

    const env = ctx.createGain();
    const atk = Math.min(attack, dur * 0.35);
    env.gain.setValueAtTime(0.0001, start);
    env.gain.linearRampToValueAtTime(gain, start + atk);
    env.gain.exponentialRampToValueAtTime(0.0001, start + dur);

    src.connect(filt);
    filt.connect(env);
    env.connect(this._master);
    src.start(start, offset % 0.8);
    src.stop(start + dur + 0.025);
  }

  // --- Goofy Cartoon SFX ---

  /** Bouncy pitch-bent sine/triangle wobble (mattress / spring) */
  boing() {
    const ctx = this._ready();
    if (!ctx) return;
    try {
      const t = ctx.currentTime;
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(160, t);
      osc.frequency.exponentialRampToValueAtTime(490, t + 0.09);
      osc.frequency.exponentialRampToValueAtTime(240, t + 0.2);
      osc.frequency.exponentialRampToValueAtTime(360, t + 0.31);
      osc.frequency.exponentialRampToValueAtTime(260, t + 0.42);

      const lfo = ctx.createOscillator();
      const lfoG = ctx.createGain();
      lfo.frequency.setValueAtTime(24, t);
      lfoG.gain.setValueAtTime(38, t);
      lfoG.gain.exponentialRampToValueAtTime(4, t + 0.42);
      lfo.connect(lfoG);
      lfoG.connect(osc.frequency);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(0.65, t + 0.012);
      env.gain.exponentialRampToValueAtTime(0.0001, t + 0.44);

      osc.connect(env);
      env.connect(this._master);
      osc.start(t);
      lfo.start(t);
      osc.stop(t + 0.46);
      lfo.stop(t + 0.46);

      // Subtle sine sub-bounce body
      this._tone(ctx, { type: 'sine', f0: 110, f1: 260, start: t, dur: 0.16, gain: 0.35 });
    } catch {}
  }

  /** Bubbly bandpass-filtered noise + low wobble (slime) */
  squelch() {
    const ctx = this._ready();
    if (!ctx) return;
    try {
      const t = ctx.currentTime;
      this._noise(ctx, {
        start: t,
        dur: 0.14,
        gain: 0.42,
        filterType: 'bandpass',
        f0: 550,
        f1: 1450,
        q: 4.5,
      });
      this._noise(ctx, {
        start: t + 0.06,
        dur: 0.12,
        gain: 0.32,
        filterType: 'bandpass',
        f0: 1200,
        f1: 420,
        q: 5.5,
        offset: 0.3,
      });
      this._tone(ctx, {
        type: 'sine',
        f0: 210,
        f1: 95,
        start: t,
        dur: 0.18,
        gain: 0.35,
        vibratoHz: 26,
        vibratoDepth: 32,
      });
    } catch {}
  }

  /** Classic double-peak rubber chicken squeak (pickup / big-head ray) */
  squeak() {
    const ctx = this._ready();
    if (!ctx) return;
    try {
      const t = ctx.currentTime;
      // First inhale-squeeze peak
      this._tone(ctx, {
        type: 'sawtooth',
        f0: 680,
        f1: 1420,
        start: t,
        dur: 0.09,
        gain: 0.32,
        filterType: 'bandpass',
        filterF0: 1100,
        filterF1: 2200,
        q: 3.8,
      });
      this._tone(ctx, {
        type: 'sine',
        f0: 760,
        f1: 1580,
        start: t,
        dur: 0.09,
        gain: 0.28,
      });

      // Second comical release squawk
      this._tone(ctx, {
        type: 'sawtooth',
        f0: 1380,
        f1: 620,
        start: t + 0.1,
        dur: 0.16,
        gain: 0.36,
        filterType: 'bandpass',
        filterF0: 2000,
        filterF1: 880,
        q: 3.4,
        vibratoHz: 32,
        vibratoDepth: 45,
      });
      this._tone(ctx, {
        type: 'triangle',
        f0: 1200,
        f1: 540,
        start: t + 0.1,
        dur: 0.16,
        gain: 0.22,
      });
    } catch {}
  }

  /** Crisp plunger suction pop */
  pop() {
    const ctx = this._ready();
    if (!ctx) return;
    try {
      const t = ctx.currentTime;
      this._tone(ctx, {
        type: 'sine',
        f0: 230,
        f1: 920,
        start: t,
        dur: 0.068,
        gain: 0.65,
        attack: 0.003,
      });
      this._tone(ctx, {
        type: 'triangle',
        f0: 540,
        f1: 180,
        start: t + 0.055,
        dur: 0.05,
        gain: 0.35,
        attack: 0.003,
      });
      this._noise(ctx, {
        start: t + 0.048,
        dur: 0.032,
        gain: 0.3,
        filterType: 'highpass',
        f0: 1800,
        q: 1,
      });
    } catch {}
  }

  /** Sweeping bandpass noise (tornado blower / dash) */
  whoosh() {
    const ctx = this._ready();
    if (!ctx) return;
    try {
      const t = ctx.currentTime;
      this._noise(ctx, {
        start: t,
        dur: 0.28,
        gain: 0.55,
        attack: 0.03,
        filterType: 'bandpass',
        f0: 260,
        f1: 2400,
        q: 2.2,
      });
      this._noise(ctx, {
        start: t + 0.08,
        dur: 0.22,
        gain: 0.32,
        attack: 0.025,
        filterType: 'bandpass',
        f0: 1600,
        f1: 360,
        q: 3.0,
        offset: 0.4,
      });
      this._tone(ctx, {
        type: 'sine',
        f0: 260,
        f1: 680,
        start: t,
        dur: 0.2,
        gain: 0.14,
      });
    } catch {}
  }

  /** Hollow cartoon wood/mallet thwack + pitch drop */
  bonk() {
    const ctx = this._ready();
    if (!ctx) return;
    try {
      const t = ctx.currentTime;
      this._tone(ctx, {
        type: 'triangle',
        f0: 360,
        f1: 115,
        start: t,
        dur: 0.13,
        gain: 0.78,
        attack: 0.003,
      });
      this._tone(ctx, {
        type: 'sine',
        f0: 620,
        f1: 240,
        start: t,
        dur: 0.085,
        gain: 0.45,
        attack: 0.002,
      });
      this._noise(ctx, {
        start: t,
        dur: 0.045,
        gain: 0.48,
        filterType: 'bandpass',
        f0: 950,
        f1: 420,
        q: 2.6,
      });
    } catch {}
  }

  /** Comical fast upward-then-downward slide whistle */
  bananaSlip() {
    const ctx = this._ready();
    if (!ctx) return;
    try {
      const t = ctx.currentTime;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(520, t);
      osc.frequency.exponentialRampToValueAtTime(1950, t + 0.14);
      osc.frequency.exponentialRampToValueAtTime(340, t + 0.42);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(0.5, t + 0.015);
      env.gain.setValueAtTime(0.45, t + 0.24);
      env.gain.exponentialRampToValueAtTime(0.0001, t + 0.44);

      osc.connect(env);
      env.connect(this._master);
      osc.start(t);
      osc.stop(t + 0.46);

      // Tiny airy whistle shimmer
      this._noise(ctx, {
        start: t,
        dur: 0.3,
        gain: 0.08,
        filterType: 'bandpass',
        f0: 1400,
        f1: 700,
        q: 8,
      });
    } catch {}
  }

  /** Punchy low snap pop for placing blocks */
  placeBlock() {
    const ctx = this._ready();
    if (!ctx) return;
    try {
      const t = ctx.currentTime;
      this._tone(ctx, {
        type: 'triangle',
        f0: 210,
        f1: 95,
        start: t,
        dur: 0.085,
        gain: 0.65,
        attack: 0.003,
      });
      this._tone(ctx, {
        type: 'sine',
        f0: 420,
        f1: 680,
        start: t + 0.02,
        dur: 0.055,
        gain: 0.28,
        attack: 0.003,
      });
      this._noise(ctx, {
        start: t,
        dur: 0.03,
        gain: 0.28,
        filterType: 'bandpass',
        f0: 1200,
        q: 1.8,
      });
    } catch {}
  }

  /** Brief noise crunch + falling pitch pop for breaking blocks */
  breakBlock() {
    const ctx = this._ready();
    if (!ctx) return;
    try {
      const t = ctx.currentTime;
      this._noise(ctx, {
        start: t,
        dur: 0.14,
        gain: 0.55,
        filterType: 'bandpass',
        f0: 1600,
        f1: 320,
        q: 1.4,
      });
      this._tone(ctx, {
        type: 'triangle',
        f0: 310,
        f1: 78,
        start: t,
        dur: 0.16,
        gain: 0.55,
        attack: 0.004,
      });
      this._tone(ctx, {
        type: 'square',
        f0: 180,
        f1: 65,
        start: t + 0.02,
        dur: 0.1,
        gain: 0.18,
      });
    } catch {}
  }

  /** Bright cheerful rising 2-note chime */
  scrapPickup() {
    const ctx = this._ready();
    if (!ctx) return;
    try {
      const t = ctx.currentTime;
      this._tone(ctx, {
        type: 'triangle',
        f0: 660,
        f1: 660,
        start: t,
        dur: 0.09,
        gain: 0.36,
        attack: 0.004,
      });
      this._tone(ctx, {
        type: 'sine',
        f0: 990,
        f1: 1010,
        start: t + 0.055,
        dur: 0.16,
        gain: 0.42,
        attack: 0.004,
      });
      this._tone(ctx, {
        type: 'sine',
        f0: 1980,
        f1: 1980,
        start: t + 0.055,
        dur: 0.11,
        gain: 0.12,
        attack: 0.004,
      });
    } catch {}
  }

  /** Sparkly 4-note cartoon powerup arpeggio */
  crateOpen() {
    const ctx = this._ready();
    if (!ctx) return;
    try {
      const t = ctx.currentTime;
      const notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((freq, i) => {
        const s = t + i * 0.065;
        this._tone(ctx, {
          type: 'triangle',
          f0: freq,
          f1: freq,
          start: s,
          dur: i === 3 ? 0.28 : 0.11,
          gain: 0.36,
          attack: 0.004,
        });
        this._tone(ctx, {
          type: 'sine',
          f0: freq * 2,
          f1: freq * 2,
          start: s,
          dur: i === 3 ? 0.24 : 0.08,
          gain: 0.14,
          attack: 0.004,
        });
      });
    } catch {}
  }

  /** Classic cartoon descending whistle + hatch snap */
  trapdoorFall() {
    const ctx = this._ready();
    if (!ctx) return;
    try {
      const t = ctx.currentTime;
      // Hatch latch snap
      this._noise(ctx, {
        start: t,
        dur: 0.05,
        gain: 0.45,
        filterType: 'bandpass',
        f0: 850,
        f1: 350,
        q: 2.0,
      });
      this._tone(ctx, {
        type: 'triangle',
        f0: 260,
        f1: 110,
        start: t,
        dur: 0.07,
        gain: 0.42,
      });
      // Falling whistle
      this._tone(ctx, {
        type: 'sine',
        f0: 1480,
        f1: 165,
        start: t + 0.04,
        dur: 0.62,
        gain: 0.45,
        attack: 0.012,
        vibratoHz: 11,
        vibratoDepth: 16,
      });
    } catch {}
  }

  /** Deep comical fall + thump/splash noise */
  splashVoid() {
    const ctx = this._ready();
    if (!ctx) return;
    try {
      const t = ctx.currentTime;
      this._tone(ctx, {
        type: 'sine',
        f0: 920,
        f1: 92,
        start: t,
        dur: 0.42,
        gain: 0.4,
        attack: 0.01,
      });
      this._tone(ctx, {
        type: 'triangle',
        f0: 140,
        f1: 42,
        start: t + 0.34,
        dur: 0.22,
        gain: 0.65,
        attack: 0.006,
      });
      this._noise(ctx, {
        start: t + 0.32,
        dur: 0.3,
        gain: 0.5,
        attack: 0.01,
        filterType: 'lowpass',
        f0: 1800,
        f1: 220,
        q: 1.5,
      });
    } catch {}
  }

  /** Big goofy dual-oscillator brass reveal air-horn blast! */
  horn() {
    const ctx = this._ready();
    if (!ctx) return;
    try {
      const t = ctx.currentTime;
      // Punchy short toot + big reveal blast
      const blasts = [
        { s: t, d: 0.14, f: 293.66 },
        { s: t + 0.17, d: 0.58, f: 392.0 },
      ];
      for (const b of blasts) {
        const chord = [b.f, b.f * 1.25];
        for (const freq of chord) {
          this._tone(ctx, {
            type: 'sawtooth',
            f0: freq * 0.96,
            f1: freq,
            start: b.s,
            dur: b.d,
            gain: 0.22,
            detune: -9,
            attack: 0.014,
            filterType: 'lowpass',
            filterF0: 650,
            filterF1: 2100,
            q: 2.2,
          });
          this._tone(ctx, {
            type: 'sawtooth',
            f0: freq * 0.97,
            f1: freq,
            start: b.s,
            dur: b.d,
            gain: 0.22,
            detune: 9,
            attack: 0.014,
            filterType: 'lowpass',
            filterF0: 650,
            filterF1: 2100,
            q: 2.2,
          });
        }
      }
      this._tone(ctx, {
        type: 'triangle',
        f0: 196,
        f1: 196,
        start: t + 0.17,
        dur: 0.55,
        gain: 0.28,
        attack: 0.018,
      });
    } catch {}
  }

  /** Crisp countdown tick */
  beep(pitch = 1) {
    const ctx = this._ready();
    if (!ctx) return;
    try {
      const t = ctx.currentTime;
      const mult = Math.max(0.4, Math.min(3.0, Number(pitch) || 1));
      const base = 520 * mult;
      this._tone(ctx, {
        type: 'triangle',
        f0: base,
        f1: base * 1.04,
        start: t,
        dur: 0.095,
        gain: 0.45,
        attack: 0.004,
      });
      this._tone(ctx, {
        type: 'sine',
        f0: base * 2,
        f1: base * 2,
        start: t,
        dur: 0.055,
        gain: 0.16,
        attack: 0.003,
      });
    } catch {}
  }

  /** Zany oscillating sci-fi siren */
  mutatorAlert() {
    const ctx = this._ready();
    if (!ctx) return;
    try {
      const t = ctx.currentTime;
      this._tone(ctx, {
        type: 'sawtooth',
        f0: 540,
        f1: 1080,
        start: t,
        dur: 0.62,
        gain: 0.22,
        attack: 0.018,
        filterType: 'bandpass',
        filterF0: 900,
        filterF1: 2200,
        q: 2.5,
        vibratoHz: 11,
        vibratoDepth: 220,
      });
      this._tone(ctx, {
        type: 'triangle',
        f0: 420,
        f1: 920,
        start: t,
        dur: 0.58,
        gain: 0.25,
        attack: 0.02,
        vibratoHz: 11,
        vibratoDepth: 190,
      });
    } catch {}
  }

  /** Cheerful upbeat cartoon fanfare arpeggio */
  victory() {
    const ctx = this._ready();
    if (!ctx) return;
    try {
      const t = ctx.currentTime;
      const melody = [
        { f: 523.25, s: 0.0, d: 0.12 },
        { f: 659.25, s: 0.11, d: 0.12 },
        { f: 783.99, s: 0.22, d: 0.12 },
        { f: 1046.5, s: 0.34, d: 0.42 },
      ];
      for (const n of melody) {
        this._tone(ctx, {
          type: 'sawtooth',
          f0: n.f,
          f1: n.f,
          start: t + n.s,
          dur: n.d,
          gain: 0.2,
          attack: 0.01,
          filterType: 'lowpass',
          filterF0: 2600,
          filterF1: 1400,
        });
        this._tone(ctx, {
          type: 'triangle',
          f0: n.f * 0.5,
          f1: n.f * 0.5,
          start: t + n.s,
          dur: n.d,
          gain: 0.26,
          attack: 0.008,
        });
      }
      // Final sparkle harmony
      this._tone(ctx, { type: 'sine', f0: 1318.5, f1: 1318.5, start: t + 0.34, dur: 0.42, gain: 0.18 });
      this._tone(ctx, { type: 'sine', f0: 1567.98, f1: 1567.98, start: t + 0.36, dur: 0.42, gain: 0.14 });
    } catch {}
  }

  /** Comical "wah-wah-wah-waaaah" muted brass descent */
  defeat() {
    const ctx = this._ready();
    if (!ctx) return;
    try {
      const t = ctx.currentTime;
      const notes = [
        { f: 293.66, s: 0.0, d: 0.26, vib: 0 },
        { f: 277.18, s: 0.28, d: 0.26, vib: 0 },
        { f: 261.63, s: 0.56, d: 0.26, vib: 0 },
        { f: 246.94, s: 0.84, d: 0.68, vib: 7 },
      ];
      for (const n of notes) {
        this._tone(ctx, {
          type: 'sawtooth',
          f0: n.f,
          f1: n.s > 0.7 ? n.f * 0.91 : n.f * 0.98,
          start: t + n.s,
          dur: n.d,
          gain: 0.26,
          attack: 0.025,
          filterType: 'lowpass',
          filterF0: 1150,
          filterF1: 420,
          q: 3.5,
          vibratoHz: n.vib,
          vibratoDepth: n.vib ? 10 : 0,
        });
        this._tone(ctx, {
          type: 'triangle',
          f0: n.f * 0.5,
          f1: n.s > 0.7 ? n.f * 0.455 : n.f * 0.49,
          start: t + n.s,
          dur: n.d,
          gain: 0.2,
          attack: 0.02,
        });
      }
    } catch {}
  }
}
