// Every sound in the hollow is synthesised here on the spot: oscillators, a noise buffer and
// gain envelopes. No audio file is loaded, so the game is silent-by-nature offline and small.
export class AudioKit {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.noise = null;
  }

  /** Browsers only allow audio after a gesture, so this runs from the first click or key. */
  start() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    this.ctx = new Ctx();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.55;
    this.master.connect(this.ctx.destination);
    this.noise = this.buildNoise(2);
  }

  buildNoise(seconds) {
    const len = Math.floor(this.ctx.sampleRate * seconds);
    const buffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      // brown-ish noise: softer than white, closer to rock and ash
      const white = Math.random() * 2 - 1;
      last = (last + 0.02 * white) / 1.02;
      data[i] = last * 3.2;
    }
    return buffer;
  }

  tone({ freq = 220, to = null, type = 'sine', dur = 0.2, gain = 0.2, delay = 0, curve = 'exp' }) {
    if (!this.ctx) return;
    const t0 = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const amp = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (to !== null) {
      if (curve === 'exp') osc.frequency.exponentialRampToValueAtTime(Math.max(1, to), t0 + dur);
      else osc.frequency.linearRampToValueAtTime(Math.max(1, to), t0 + dur);
    }
    amp.gain.setValueAtTime(0.0001, t0);
    amp.gain.exponentialRampToValueAtTime(gain, t0 + Math.min(0.02, dur * 0.2));
    amp.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(amp).connect(this.master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.05);
  }

  hiss({ dur = 0.25, gain = 0.2, cutoff = 1200, delay = 0, sweepTo = null }) {
    if (!this.ctx) return;
    const t0 = this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(cutoff, t0);
    if (sweepTo !== null) filter.frequency.exponentialRampToValueAtTime(Math.max(60, sweepTo), t0 + dur);
    const amp = this.ctx.createGain();
    amp.gain.setValueAtTime(0.0001, t0);
    amp.gain.exponentialRampToValueAtTime(gain, t0 + 0.015);
    amp.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(filter).connect(amp).connect(this.master);
    src.start(t0, Math.random() * 1.2, dur + 0.05);
  }

  mine(kind) {
    if (kind === 'stone') {
      this.hiss({ dur: 0.16, gain: 0.16, cutoff: 900, sweepTo: 260 });
      this.tone({ freq: 130, to: 74, type: 'triangle', dur: 0.14, gain: 0.16 });
    } else if (kind === 'wood') {
      this.hiss({ dur: 0.14, gain: 0.11, cutoff: 1600, sweepTo: 500 });
      this.tone({ freq: 210, to: 120, type: 'square', dur: 0.11, gain: 0.09 });
    } else {
      this.hiss({ dur: 0.2, gain: 0.13, cutoff: 700, sweepTo: 200 });
      this.tone({ freq: 96, to: 58, type: 'sine', dur: 0.16, gain: 0.14 });
    }
  }

  place() {
    this.tone({ freq: 150, to: 96, type: 'square', dur: 0.08, gain: 0.1 });
    this.hiss({ dur: 0.1, gain: 0.1, cutoff: 1800, sweepTo: 600 });
  }

  ember() {
    this.tone({ freq: 528, to: 792, type: 'sine', dur: 0.34, gain: 0.16 });
    this.tone({ freq: 792, to: 1056, type: 'triangle', dur: 0.5, gain: 0.08, delay: 0.07 });
    this.hiss({ dur: 0.4, gain: 0.07, cutoff: 3200, sweepTo: 900 });
  }

  glow() {
    this.tone({ freq: 392, to: 587, type: 'sine', dur: 0.28, gain: 0.1 });
  }

  bite() {
    this.tone({ freq: 260, to: 48, type: 'sawtooth', dur: 0.42, gain: 0.17 });
    this.hiss({ dur: 0.35, gain: 0.12, cutoff: 400, sweepTo: 120 });
  }

  burn() {
    this.hiss({ dur: 0.3, gain: 0.16, cutoff: 5200, sweepTo: 700 });
    this.tone({ freq: 720, to: 300, type: 'triangle', dur: 0.22, gain: 0.1 });
  }

  warn() {
    this.tone({ freq: 90, to: 70, type: 'sine', dur: 0.5, gain: 0.1 });
  }

  gameOver() {
    this.tone({ freq: 150, to: 42, type: 'sine', dur: 2.2, gain: 0.3 });
    this.tone({ freq: 96, to: 34, type: 'triangle', dur: 2.6, gain: 0.18, delay: 0.15 });
    this.hiss({ dur: 2.4, gain: 0.1, cutoff: 900, sweepTo: 90 });
  }
}
