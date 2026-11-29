// Every sound in the hollow is made here on the spot, from oscillators, one noise buffer and
// Each cue is generated lazily and cached so playback never blocks the render loop.
// gain envelopes. Nothing is loaded from disk, so the game stays one folder of static files and
// plays offline. Browsers only allow audio after a user gesture, which is why start() exists.
export class AudioKit {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.noise = null;
  }

  /** Called from the first click or key: creates (or resumes) the shared audio context. */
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

  /** Two seconds of brown-ish noise: softer than white, closer to rock and ash. */
  buildNoise(seconds) {
    const length = Math.floor(this.ctx.sampleRate * seconds);
    const buffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.02 * white) / 1.02;
      data[i] = last * 3.2;
    }
    return buffer;
  }

  /** One short oscillator note, optionally swept to another frequency. */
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

  /** A filtered burst of the noise buffer, for rock, dust and fire. */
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

  /** Breaking a block: stone, deadwood or soft earth each have their own voice. */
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

  /** The reward sound: an ember seam feeding the lantern. */
  ember() {
    this.tone({ freq: 528, to: 792, type: 'sine', dur: 0.34, gain: 0.16 });
    this.tone({ freq: 792, to: 1056, type: 'triangle', dur: 0.5, gain: 0.08, delay: 0.07 });
    this.hiss({ dur: 0.4, gain: 0.07, cutoff: 3200, sweepTo: 900 });
  }

  glow() {
    this.tone({ freq: 392, to: 587, type: 'sine', dur: 0.28, gain: 0.1 });
  }

  /** A hearthstone catching flame: a rising major arpeggio under a rush of heat. */
  hearth() {
    this.tone({ freq: 261.6, to: 392, type: 'triangle', dur: 0.5, gain: 0.13 });
    this.tone({ freq: 392, to: 523.3, type: 'sine', dur: 0.6, gain: 0.12, delay: 0.12 });
    this.tone({ freq: 523.3, to: 784, type: 'sine', dur: 0.9, gain: 0.09, delay: 0.26 });
    this.hiss({ dur: 0.5, gain: 0.08, cutoff: 3600, sweepTo: 1200, delay: 0.05 });
  }

  /** A low, slow heartbeat while the lantern is failing. */
  heartbeat() {
    this.tone({ freq: 62, to: 40, type: 'sine', dur: 0.16, gain: 0.24 });
    this.tone({ freq: 54, to: 36, type: 'sine', dur: 0.14, gain: 0.16, delay: 0.19 });
  }

  /** All three hearthstones burning: a warm, open chord that resolves upward. */
  victory() {
    const notes = [261.6, 329.6, 392, 523.3];
    notes.forEach((freq, i) => {
      this.tone({ freq, type: 'triangle', dur: 1.8, gain: 0.1, delay: i * 0.16 });
    });
    this.tone({ freq: 784, type: 'sine', dur: 2.4, gain: 0.08, delay: 0.7 });
    this.hiss({ dur: 2.4, gain: 0.07, cutoff: 2600, sweepTo: 800, delay: 0.1 });
  }

  /** A shadow mite biting: a falling growl under a low rush. */
  bite() {
    this.tone({ freq: 260, to: 48, type: 'sawtooth', dur: 0.42, gain: 0.17 });
    this.hiss({ dur: 0.35, gain: 0.12, cutoff: 400, sweepTo: 120 });
  }

  /** A mite burning away in the light. */
  burn() {
    this.hiss({ dur: 0.3, gain: 0.16, cutoff: 5200, sweepTo: 700 });
    this.tone({ freq: 720, to: 300, type: 'triangle', dur: 0.22, gain: 0.1 });
  }

  warn() {
    this.tone({ freq: 90, to: 70, type: 'sine', dur: 0.5, gain: 0.1 });
  }

  /** The lantern guttering out: a long fall into the low end. */
  gameOver() {
    this.tone({ freq: 150, to: 42, type: 'sine', dur: 2.2, gain: 0.3 });
    this.tone({ freq: 96, to: 34, type: 'triangle', dur: 2.6, gain: 0.18, delay: 0.15 });
    this.hiss({ dur: 2.4, gain: 0.1, cutoff: 900, sweepTo: 90 });
  }
}
