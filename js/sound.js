// Small synthesised sounds: card on wood, paper on paper, a glass clink.
// Nothing is downloaded; everything is made from filtered noise and sines.
export class Sound {
  constructor() { this.enabled = true; this.ctx = null; this.slideGain = null; this.lastClack = 0; }

  unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    const ctx = this.ctx = new AC();
    this.master = ctx.createGain(); this.master.gain.value = this.enabled ? 0.9 : 0; this.master.connect(ctx.destination);
    const len = ctx.sampleRate * 2, buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
    let last = 0; for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; last = (last + 0.02 * w) / 1.02; d[i] = w * 0.6 + last * 3; }
    this.noise = buf;
    // continuous slide bed
    const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1400; bp.Q.value = 0.7;
    this.slideGain = ctx.createGain(); this.slideGain.gain.value = 0;
    src.connect(bp).connect(this.slideGain).connect(this.master); src.start();
    this.slideFilter = bp;
  }

  setEnabled(on) { this.enabled = on; if (this.master) this.master.gain.setTargetAtTime(on ? 0.9 : 0, this.ctx.currentTime, 0.05); }

  burst({ freq = 1800, q = 0.8, type = 'bandpass', dur = 0.05, vol = 0.5, attack = 0.002, thump = 0, thumpFreq = 120 } = {}) {
    const ctx = this.ctx; if (!ctx || !this.enabled) return;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource(); src.buffer = this.noise; src.playbackRate.value = 0.9 + Math.random() * 0.2;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq * (0.9 + Math.random() * 0.2); f.Q.value = q;
    const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(this.master); src.start(t, Math.random() * 1.5); src.stop(t + dur + 0.05);
    if (thump) {
      const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(thumpFreq * 1.6, t); o.frequency.exponentialRampToValueAtTime(thumpFreq, t + 0.05);
      const og = ctx.createGain(); og.gain.setValueAtTime(thump, t); og.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
      o.connect(og).connect(this.master); o.start(t); o.stop(t + 0.12);
    }
  }

  play(kind, amt = 0.5) {
    if (!this.ctx || !this.enabled) return;
    switch (kind) {
      case 'pick': this.burst({ freq: 2600, q: 1.2, dur: 0.035, vol: 0.12 }); break;
      case 'land': this.burst({ freq: 900, q: 0.6, type: 'lowpass', dur: 0.07 + amt * 0.05, vol: 0.25 + amt * 0.55, thump: 0.18 + amt * 0.4, thumpFreq: 95 }); break;
      case 'clack': {
        const now = performance.now(); if (now - this.lastClack < 45) return; this.lastClack = now;
        this.burst({ freq: 3200, q: 1.4, dur: 0.03 + amt * 0.03, vol: 0.08 + amt * 0.5 }); break;
      }
      case 'lift': this.whoosh(0.18, 500, 1800); break;
      case 'flip': this.whoosh(0.14, 900, 2600, 0.22); break;
      case 'clink': this.clink(); break;
      case 'tick': this.burst({ freq: 4200, q: 2, dur: 0.02, vol: 0.07 }); break;
    }
  }

  whoosh(dur, f0, f1, vol = 0.16) {
    const ctx = this.ctx, t = ctx.currentTime;
    const src = ctx.createBufferSource(); src.buffer = this.noise;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 1.1; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + dur * 0.4); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(this.master); src.start(t, Math.random()); src.stop(t + dur + 0.05);
  }

  clink() {
    const ctx = this.ctx, t = ctx.currentTime;
    for (const [f, v, d] of [[2093, 0.09, 1.6], [3136, 0.05, 1.1], [4186, 0.035, 0.8], [5274, 0.02, 0.5]]) {
      const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = f * (1 + (Math.random() - 0.5) * 0.004);
      const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
      o.connect(g).connect(this.master); o.start(t); o.stop(t + d + 0.05);
    }
    this.burst({ freq: 5200, q: 2, dur: 0.02, vol: 0.1 });
  }

  slide(speed) {
    if (!this.slideGain) return;
    const v = this.enabled ? Math.min(0.22, Math.max(0, (speed - 4) / 220)) : 0;
    this.slideGain.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05);
    this.slideFilter.frequency.setTargetAtTime(900 + Math.min(speed, 200) * 8, this.ctx.currentTime, 0.08);
  }
}
