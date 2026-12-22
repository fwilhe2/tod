// All sound is synthesized at runtime with WebAudio — no audio assets.
import { GROUND, STEPS, barOf, Solo, onGrid } from './music.js';

export class Sfx {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.noiseBuf = null;
    this.volume = 1;
  }

  // 0..1, may be called before there is an audio context
  setVolume(v) {
    this.volume = v;
    if (this.master) this.master.gain.value = 0.5 * v;
  }

  ensure() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    this.ctx = new Ctx();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.5 * this.volume;
    this.master.connect(this.ctx.destination);

    const len = this.ctx.sampleRate * 1;
    this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;

    // canal-alley reverb: generated exponential-decay impulse
    const vlen = Math.floor(this.ctx.sampleRate * 1.6);
    const ir = this.ctx.createBuffer(2, vlen, this.ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const vd = ir.getChannelData(ch);
      for (let i = 0; i < vlen; i++) {
        vd[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / vlen, 3);
      }
    }
    this.verb = this.ctx.createConvolver();
    this.verb.buffer = ir;
    const verbGain = this.ctx.createGain();
    verbGain.gain.value = 0.45;
    this.verb.connect(verbGain).connect(this.master);

    this.startAmbience();
    this.startMusic();
  }

  now() { return this.ctx.currentTime; }

  // ---- adaptive music director ----
  // intensity 0: silence. 1: sub pulse. 2: + creeping arp. 3: + hats & dissonance.
  startMusic() {
    this.intensity = 0;
    this.mode = 'game';
    this.musicGain = this.ctx.createGain();
    this.musicGain.gain.value = 0.0001;
    this.musicGain.connect(this.master);
    const send = this.ctx.createGain();
    send.gain.value = 0.5;
    this.musicGain.connect(send).connect(this.verb);
    // the player's own voice in it, a little to the front
    this.solo = new Solo();
    this.soloAt = 0;
    this.lead = this.ctx.createGain();
    this.lead.gain.value = 0.9;
    this.lead.connect(this.master);
    this.lead.connect(send);
    this.mstep = 0;
    this.mnext = this.now() + 0.2;
    setInterval(() => this.pumpMusic(), 110);
  }

  // A correct letter plays a note: in key, and on the beat.
  note(ch, combo) {
    if (!this.ctx || this.mode === 'title') return;
    const eighth = this.eighth();
    let { time, step } = onGrid(this.now(), this.mstep, this.mnext, eighth);
    if (time < this.soloAt) time += eighth / 2; // faster than sixteenths: play the next one too
    if (time < this.soloAt) return;
    this.soloAt = time + eighth / 2 - 0.01;
    const f = this.solo.play(ch, combo, step), hot = Math.min(1, combo / 60);
    if (this.overdrive) { // now it's a guitar
      for (const k of [1, 1.004]) this.mtone(time, 0.34, 'sawtooth', f * 0.94, 0.5, f * k, this.amp);
      return;
    }
    this.mtone(time, 0.26 + hot * 0.12, 'triangle', f, 0.16, null, this.lead);
    if (combo >= 10) this.mtone(time, 0.18, 'square', f, 0.02 + hot * 0.03, null, this.lead);
    if (combo >= 50) this.mtone(time, 0.3, 'sawtooth', f * 0.985, 0.04, f, this.lead);
  }

  eighth() { return 60 / (this.mode === 'title' ? 132 : this.overdrive ? 138 : 92) / 2; }

  // half as fast again, and everything through a burning amplifier
  setOverdrive(on) {
    if (!this.ctx || !!this.overdrive === on) return;
    this.overdrive = on;
    if (!this.amp) {
      const curve = new Float32Array(1024);
      for (let i = 0; i < 1024; i++) curve[i] = Math.tanh((i / 511.5 - 1) * 9);
      this.amp = this.ctx.createWaveShaper();
      this.amp.curve = curve;
      const cab = this.ctx.createBiquadFilter(); // the speaker takes the fizz off
      cab.type = 'lowpass';
      cab.frequency.value = 3200;
      const level = this.ctx.createGain();
      level.gain.value = 0.11;
      this.amp.connect(cab).connect(level).connect(this.master);
      level.connect(this.verb);
    }
    this.musicGain.gain.setTargetAtTime(on ? 1.1 : this.intensity > 0 ? 0.85 : 0.0001, this.now(), 0.1);
  }

  // galloping power chords and a kit that has had enough
  playOverdriveStep(s, t) {
    const root = GROUND[barOf(s)], e = this.eighth();
    const chug = (at, len, k = 1) => { for (const m of [2, 3, 4]) this.mtone(at, len, 'sawtooth', root * m * (1 + (m - 3) * 0.002), 0.3 * k, null, this.amp); };
    if (s % 4 === 0) chug(t, e * 1.3);
    else { chug(t, e * 0.35, 0.7); chug(t + e / 2, e * 0.35, 0.7); }
    if (s % 2 === 0) this.mtone(t, 0.16, 'sine', 120, 0.7, 38);  // double kick
    this.mtone(t + e / 2, 0.1, 'sine', 100, 0.35, 40);
    if (s % 8 === 4) { this.mnoise(t, 0.16, 1500, 0.3); this.mtone(t, 0.1, 'triangle', 210, 0.3, 120); } // snare
    this.mnoise(t, 0.03, 6500, 0.07);
    if (s % 32 === 0) this.mnoise(t, 1.1, 4200, 0.16);           // crash
  }

  // the district's transformer gives up, or thinks better of it
  powerDown() {
    if (!this.ctx) return;
    const t = this.now();
    this.noise(t, 0.12, 'highpass', 2500, 0.5, 700, 0.5);
    this.tone(t, 1.6, 'sawtooth', 220, 28, 0.2, 0.5);
    this.tone(t, 1.3, 'square', 100, 20, 0.12, 0.4);
  }

  powerUp() {
    if (!this.ctx) return;
    const t = this.now();
    this.noise(t, 0.08, 'lowpass', 1400, 0.6, 200, 0.4);
    this.tone(t, 0.9, 'sawtooth', 40, 100, 0.14, 0.4);
    this.tone(t + 0.1, 1.2, 'square', 100, null, 0.03, 0.3);
  }

  // the battery is full
  charged() {
    if (!this.ctx) return;
    const t = this.now();
    this.tone(t, 0.7, 'sawtooth', 60, 480, 0.12, 0.4);
    [659, 988, 1319].forEach((f, i) => this.tone(t + 0.35 + i * 0.07, 0.3, 'square', f, null, 0.06, 0.5));
  }

  mtone(t, dur, type, f0, peak, f1, out = this.musicGain) {
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    if (f1) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = this.ctx.createGain();
    this.env(g, t, peak, 0.01, dur);
    o.connect(g).connect(out);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  mnoise(t, dur, freq, peak) {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const f = this.ctx.createBiquadFilter();
    f.type = 'highpass';
    f.frequency.value = freq;
    const g = this.ctx.createGain();
    this.env(g, t, peak, 0.004, dur);
    src.connect(f).connect(g).connect(this.musicGain);
    src.start(t);
    src.stop(t + dur + 0.05);
  }

  pumpMusic() {
    while (this.mnext < this.now() + 0.35) {
      this.playStep(this.mstep, this.mnext);
      this.mstep = (this.mstep + 1) % STEPS;
      this.mnext += this.eighth();
    }
  }

  playStep(s, t) {
    if (this.mode === 'title') { this.playTitleStep(s, t); return; }
    if (this.overdrive) { this.playOverdriveStep(s, t); return; }
    const I = this.intensity;
    if (!I) return;
    const root = GROUND[barOf(s)];
    if (s % 8 === 0) this.mtone(t, 0.42, 'sine', root * 2, 0.5, root); // sub thump
    if (I >= 1 && s % 8 === 4) this.mtone(t, 0.3, 'sine', root * 2, 0.28, root);
    if (I >= 2 && s % 2 === 1) {
      const arp = [root * 4, root * 6, root * 8, root * 6];
      this.mtone(t, 0.13, 'triangle', arp[(s >> 1) % 4], 0.06);
    }
    if (I >= 3) {
      if (s % 2 === 0) this.mnoise(t, 0.04, 5500, s % 8 === 6 ? 0.09 : 0.045); // hats
      if (s % 16 === 14) this.mtone(t, 0.5, 'sawtooth', root * 3.02, 0.05, root * 2.96); // dissonant scrape
    }
  }

  // Attract-mode theme: a minor-key 90s cabinet loop. Am F C G over a
  // driving bass, with a square-wave lead every other pass.
  playTitleStep(s, t) {
    const bar = Math.floor(s / 8) % 4;
    const roots = [55, 43.65, 65.41, 49];            // A1 F1 C2 G1
    const chords = [[0, 3, 7], [0, 4, 7], [0, 4, 7], [0, 4, 7]];
    const root = roots[bar];
    const semi = (f, n) => f * Math.pow(2, n / 12);
    // octave-pumping bass on every eighth
    this.mtone(t, 0.16, 'sawtooth', root * (s % 2 ? 2 : 1), 0.12);
    if (s % 4 === 0) this.mtone(t, 0.25, 'sine', 110, 0.55, 40);    // kick
    if (s % 8 === 4) this.mnoise(t, 0.14, 1800, 0.16);               // snare
    if (s % 2 === 1) this.mnoise(t, 0.03, 7000, 0.04);               // hat
    // arpeggiated chord
    const ch = chords[bar];
    this.mtone(t, 0.12, 'triangle', semi(root * 8, ch[s % 3]), 0.05);
    // lead melody on the second half of the loop
    this.titlePass = (this.titlePass ?? 0) + (s === 0 ? 1 : 0);
    if (this.titlePass % 2 === 0) {
      const mel = [12, null, 10, 12, 15, null, 12, 10, 8, null, 7, 8, 10, null, 8, 7,
        12, null, 10, 12, 15, null, 17, 15, 14, null, 12, 10, 12, null, null, null];
      const n = mel[s];
      if (n !== null) this.mtone(t, 0.2, 'square', semi(220, n), 0.035);
    }
  }

  setMode(mode) {
    if (!this.ctx || this.mode === mode) return;
    this.mode = mode;
    this.mstep = 0;
    this.titlePass = 0;
    this.mnext = this.now() + 0.05;
    if (mode === 'title') this.musicGain.gain.setTargetAtTime(0.7, this.now(), 0.3);
    else this.musicGain.gain.setTargetAtTime(this.intensity > 0 ? 0.85 : 0.0001, this.now(), 0.4);
  }

  setIntensity(i) {
    if (!this.ctx || i === this.intensity || this.mode === 'title') return;
    this.intensity = i;
    this.musicGain.gain.setTargetAtTime(i > 0 ? 0.85 : 0.0001, this.now(), 1.2);
  }

  env(gainNode, t0, peak, attack, decay) {
    const g = gainNode.gain;
    g.setValueAtTime(0.0001, t0);
    g.exponentialRampToValueAtTime(peak, t0 + attack);
    g.exponentialRampToValueAtTime(0.0001, t0 + attack + decay);
  }

  noise(t0, dur, filterType, freq, peak, freqEnd, wet = 0) {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const f = this.ctx.createBiquadFilter();
    f.type = filterType;
    f.frequency.setValueAtTime(freq, t0);
    if (freqEnd) f.frequency.exponentialRampToValueAtTime(freqEnd, t0 + dur);
    const g = this.ctx.createGain();
    this.env(g, t0, peak, 0.005, dur);
    src.connect(f).connect(g).connect(this.master);
    if (wet) {
      const s = this.ctx.createGain();
      s.gain.value = wet;
      g.connect(s).connect(this.verb);
    }
    src.start(t0);
    src.stop(t0 + dur + 0.05);
  }

  tone(t0, dur, type, f0, f1, peak, wet = 0) {
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t0);
    if (f1) o.frequency.exponentialRampToValueAtTime(Math.max(f1, 1), t0 + dur);
    const g = this.ctx.createGain();
    this.env(g, t0, peak, 0.008, dur);
    o.connect(g).connect(this.master);
    if (wet) {
      const s = this.ctx.createGain();
      s.gain.value = wet;
      g.connect(s).connect(this.verb);
    }
    o.start(t0);
    o.stop(t0 + dur + 0.05);
  }

  // one shot per correct keystroke; pitch creeps up with the combo, and the
  // report makes room for the tune
  shot(combo = 0) {
    if (!this.ctx) return;
    const t = this.now();
    const k = Math.min(combo, 30) / 30;
    this.noise(t, 0.05, 'highpass', 1500, 0.3 - k * 0.1, 5000, 0.35); // crack
    this.noise(t, 0.09, 'lowpass', 2600, 0.5, 300, 0.25);            // body
    this.tone(t, 0.07, 'square', 850 * (1 + k * 0.45), 140, 0.18 - k * 0.12); // report
    this.tone(t, 0.16, 'sine', 120, 45, 0.35, 0.3);                  // chest thump
  }

  miss() {
    if (!this.ctx) return;
    const t = this.now();
    this.tone(t, 0.12, 'square', 130, 90, 0.22);
    this.noise(t, 0.08, 'bandpass', 300, 0.15);
  }

  kill() {
    if (!this.ctx) return;
    const t = this.now();
    this.noise(t, 0.28, 'lowpass', 500, 0.55, 120, 0.4);   // splat
    this.noise(t + 0.05, 0.2, 'bandpass', 900, 0.3, 250);  // wet squelch
    this.tone(t, 0.45, 'sawtooth', 130, 55, 0.22, 0.3);    // groan drop
    this.tone(t + 0.03, 0.4, 'sawtooth', 97, 48, 0.15);    // detuned layer
    this.tone(t, 0.3, 'sine', 85, 30, 0.5);                // sub thump
  }

  // right in your ear
  snarl() {
    if (!this.ctx) return;
    const t = this.now();
    this.tone(t, 0.9, 'sawtooth', 92, 58, 0.34, 0.3);
    this.tone(t, 0.9, 'sawtooth', 97, 55, 0.28);
    this.noise(t, 0.8, 'bandpass', 420, 0.45, 900, 0.2);
    this.noise(t + 0.1, 0.5, 'lowpass', 260, 0.4, 120);
  }

  // elbows and fists; k: how close it is to letting go
  shove(k = 0) {
    if (!this.ctx) return;
    const t = this.now();
    this.noise(t, 0.09, 'lowpass', 900 + k * 900, 0.5, 200, 0.15);
    this.tone(t, 0.12, 'sine', 150 + k * 90, 55, 0.5);
  }

  bite() {
    if (!this.ctx) return;
    const t = this.now();
    this.noise(t, 0.06, 'highpass', 1800, 0.4, 4000);
    this.noise(t + 0.05, 0.3, 'bandpass', 700, 0.5, 180, 0.3);
  }

  // eight seconds of it
  scream() {
    if (!this.ctx) return;
    const t = this.now();
    const g = this.ctx.createGain(), band = this.ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = 1900;
    band.Q.value = 1.4;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.16, t + 0.25);
    g.gain.setValueAtTime(0.16, t + 1.2);
    g.gain.exponentialRampToValueAtTime(0.05, t + 2.6); // the ear gets used to it
    g.gain.setValueAtTime(0.05, t + 6.5);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 8);
    const wail = this.ctx.createOscillator(), depth = this.ctx.createGain();
    wail.frequency.value = 6.5;
    depth.gain.value = 45;
    wail.connect(depth);
    for (const f of [870, 921, 1310]) {
      const o = this.ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(f * 0.6, t);
      o.frequency.exponentialRampToValueAtTime(f, t + 0.3);
      o.frequency.linearRampToValueAtTime(f * 0.86, t + 8);
      depth.connect(o.frequency);
      o.connect(band);
      o.start(t);
      o.stop(t + 8.1);
    }
    wail.start(t);
    wail.stop(t + 8.1);
    band.connect(g).connect(this.master);
    g.connect(this.verb);
    this.screaming = g;
  }

  // shot in mid-scream
  hush() {
    if (!this.ctx || !this.screaming) return;
    const { gain } = this.screaming, t = this.now();
    gain.cancelScheduledValues(t);
    gain.setTargetAtTime(0.0001, t, 0.03);
    this.screaming = null;
  }

  // somebody still alive. long: not for much longer
  cry(long = false) {
    if (!this.ctx) return;
    const t = this.now(), dur = long ? 1.1 : 0.42;
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(430, t);
    o.frequency.exponentialRampToValueAtTime(long ? 880 : 690, t + 0.12);
    o.frequency.exponentialRampToValueAtTime(long ? 300 : 470, t + dur);
    this.env(g, t, long ? 0.3 : 0.2, 0.03, dur);
    for (const [f, q] of [[900, 5], [1500, 7], [2900, 9]]) { // the shape of an open mouth
      const band = this.ctx.createBiquadFilter();
      band.type = 'bandpass';
      band.frequency.value = f;
      band.Q.value = q;
      o.connect(band).connect(g);
    }
    g.connect(this.master);
    g.connect(this.verb);
    o.start(t);
    o.stop(t + dur + 0.3);
  }

  hurt() {
    if (!this.ctx) return;
    const t = this.now();
    this.tone(t, 0.25, 'sine', 70, 40, 0.7);
    this.noise(t, 0.18, 'lowpass', 900, 0.4, 200, 0.4);
    this.tone(t, 0.35, 'sawtooth', 220, 60, 0.12, 0.5); // ring in the ears
  }

  waveChime() {
    if (!this.ctx) return;
    const t = this.now();
    [440, 554, 659].forEach((f, i) =>
      this.tone(t + i * 0.09, 0.22, 'triangle', f, null, 0.18, 0.5));
  }

  bossRoar() {
    if (!this.ctx) return;
    const t = this.now();
    this.tone(t, 1.0, 'sawtooth', 75, 38, 0.4, 0.5);
    this.tone(t, 1.0, 'sawtooth', 62, 30, 0.35, 0.5);
    this.noise(t, 0.9, 'lowpass', 350, 0.35, 90, 0.6);
    this.tone(t, 1.2, 'sine', 45, 22, 0.5);
  }

  bossHit() {
    if (!this.ctx) return;
    const t = this.now();
    this.noise(t, 0.3, 'lowpass', 800, 0.6, 150, 0.4);
    this.tone(t, 0.5, 'sawtooth', 180, 45, 0.3, 0.4);
    [880, 1109].forEach((f, i) => this.tone(t + i * 0.06, 0.15, 'triangle', f, null, 0.12, 0.5));
  }

  thunder() {
    if (!this.ctx) return;
    const t = this.now();
    this.noise(t, 2.6, 'lowpass', 320, 0.5, 45, 0.8);
    this.noise(t + 0.4, 2.0, 'lowpass', 200, 0.35, 40, 0.8);
    this.tone(t, 1.8, 'sine', 55, 24, 0.45, 0.5);
  }

  // distant zombie moan, panned across the street
  groan(pan = 0) {
    if (!this.ctx) return;
    const t = this.now();
    const dur = 0.9 + Math.random() * 0.8;
    const o = this.ctx.createOscillator();
    o.type = 'sawtooth';
    const f0 = 70 + Math.random() * 45;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f0 * 0.72, t + dur);
    const vib = this.ctx.createOscillator();
    vib.frequency.value = 4 + Math.random() * 2.5;
    const vibGain = this.ctx.createGain();
    vibGain.gain.value = 6;
    vib.connect(vibGain).connect(o.frequency);
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 500;
    const g = this.ctx.createGain();
    this.env(g, t, 0.07, 0.25, dur);
    const p = this.ctx.createStereoPanner();
    p.pan.value = pan;
    o.connect(f).connect(g).connect(p).connect(this.master);
    const s = this.ctx.createGain();
    s.gain.value = 0.8;
    g.connect(s).connect(this.verb);
    o.start(t); vib.start(t);
    o.stop(t + dur + 0.3); vib.stop(t + dur + 0.3);
    this.noise(t + 0.1, dur * 0.6, 'bandpass', 700, 0.02, 400, 0.6); // breath
  }

  heartbeat() {
    if (!this.ctx) return;
    const t = this.now();
    this.tone(t, 0.1, 'sine', 62, 35, 0.55);
    this.tone(t + 0.17, 0.09, 'sine', 55, 30, 0.4);
  }

  // something heavy surfacing from the canal
  splash() {
    if (!this.ctx) return;
    const t = this.now();
    this.noise(t, 0.45, 'bandpass', 1400, 0.3, 350, 0.5);
    this.noise(t + 0.06, 0.3, 'lowpass', 700, 0.25, 150, 0.4);
    this.tone(t, 0.3, 'sine', 260, 70, 0.18, 0.3);
  }

  // coffee acquired: one heart back
  heart() {
    if (!this.ctx) return;
    const t = this.now();
    [523, 659, 784].forEach((f, i) =>
      this.tone(t + i * 0.07, 0.3, 'triangle', f, null, 0.15, 0.6));
  }

  // ---- arcade cabinet noises ----
  coin() {
    if (!this.ctx) return;
    const t = this.now();
    this.tone(t, 0.08, 'square', 988, null, 0.15);
    this.tone(t + 0.08, 0.45, 'square', 1319, null, 0.15, 0.2);
  }

  // the logo slams onto the screen
  stab() {
    if (!this.ctx) return;
    const t = this.now();
    this.noise(t, 0.6, 'lowpass', 4000, 0.6, 100, 0.6);
    [110, 130.8, 164.8, 220].forEach((f) => {
      this.tone(t, 1.6, 'sawtooth', f, f * 0.98, 0.12, 0.7);
      this.tone(t, 1.6, 'square', f * 1.005, f, 0.05, 0.7);
    });
    this.tone(t, 0.9, 'sine', 80, 30, 0.8);
  }

  tick() {
    if (!this.ctx) return;
    this.tone(this.now(), 0.03, 'square', 1760, null, 0.06);
  }

  // stage clear: a bright major run
  fanfare() {
    if (!this.ctx) return;
    const t = this.now();
    [523, 659, 784, 1047, 784, 1047].forEach((f, i) =>
      this.tone(t + i * 0.11, i === 5 ? 0.7 : 0.16, 'square', f, null, 0.08, 0.4));
    [130.8, 196, 261.6].forEach((f, i) => this.tone(t + i * 0.22, 0.5, 'triangle', f, null, 0.2, 0.3));
  }

  powerup() {
    if (!this.ctx) return;
    const t = this.now();
    for (let i = 0; i < 8; i++) this.tone(t + i * 0.04, 0.09, 'square', 440 * Math.pow(2, i / 4), null, 0.07, 0.4);
  }

  explosion(big = 1) {
    if (!this.ctx) return;
    const t = this.now();
    this.noise(t, 1.2 * big, 'lowpass', 1800, 0.8, 60, 0.6);
    this.noise(t, 0.25, 'highpass', 2000, 0.3, 500);
    this.tone(t, 0.8, 'sine', 90, 25, 0.8);
  }

  freeze() {
    if (!this.ctx) return;
    const t = this.now();
    for (let i = 0; i < 10; i++) this.tone(t + i * 0.035, 0.5, 'sine', 2600 - i * 160, null, 0.04, 0.9);
    this.noise(t, 0.8, 'highpass', 6000, 0.12, 3000, 0.8);
  }

  extraLife() {
    if (!this.ctx) return;
    const t = this.now();
    [784, 988, 1175, 1568].forEach((f, i) => this.tone(t + i * 0.08, 0.2, 'square', f, null, 0.08, 0.3));
  }

  whoosh() {
    if (!this.ctx) return;
    this.noise(this.now(), 0.5, 'bandpass', 500, 0.25, 2500, 0.3);
  }

  // a fist on the wrong side of a door
  bang() {
    if (!this.ctx) return;
    const t = this.now();
    this.noise(t, 0.12, 'lowpass', 420, 0.5, 110, 0.35);
    this.tone(t, 0.16, 'triangle', 130, 62, 0.3, 0.25);
  }

  burst() {
    if (!this.ctx) return;
    const t = this.now();
    this.noise(t, 0.35, 'lowpass', 1500, 0.8, 120, 0.4);
    this.tone(t, 0.3, 'triangle', 120, 40, 0.4, 0.3);
    for (let i = 0; i < 5; i++) this.noise(t + 0.03 + Math.random() * 0.25, 0.05, 'bandpass', 700 + Math.random() * 1500, 0.35, 400, 0.2); // splinters
  }

  glass() {
    if (!this.ctx) return;
    const t = this.now();
    this.noise(t, 0.3, 'highpass', 3000, 0.5, 6000, 0.35);
    for (let i = 0; i < 12; i++) this.tone(t + Math.random() ** 2 * 0.9, 0.12, 'sine', 2200 + Math.random() * 4200, null, 0.05, 0.4);
  }

  // a body, from some height
  thud() {
    if (!this.ctx) return;
    const t = this.now();
    this.noise(t, 0.22, 'lowpass', 600, 0.6, 90, 0.2);
    this.tone(t, 0.25, 'sine', 85, 32, 0.45);
    for (let i = 0; i < 4; i++) this.noise(t + 0.02 + i * 0.03 * Math.random(), 0.02, 'bandpass', 1400 + Math.random() * 900, 0.35); // that was a rib
  }

  stomp() {
    if (!this.ctx) return;
    const t = this.now();
    this.tone(t, 0.25, 'sine', 60, 28, 0.35);
    this.noise(t, 0.12, 'lowpass', 300, 0.15, 80);
  }

  bell() {
    if (!this.ctx) return;
    const t = this.now();
    this.tone(t, 2.8, 'triangle', 233, 231, 0.05, 0.9);
    this.tone(t, 2.2, 'triangle', 349.6, 348, 0.03, 0.9);
  }

  startAmbience() {
    const t = this.now();
    const g = this.ctx.createGain();
    g.gain.value = 0.05;
    g.connect(this.master);
    [55, 55.6, 110.4].forEach((f) => {
      const o = this.ctx.createOscillator();
      o.type = 'sine';
      o.frequency.value = f;
      o.connect(g);
      o.start(t);
    });
    // slow-breathing drone layer
    const pad = this.ctx.createGain();
    pad.gain.value = 0.02;
    pad.connect(this.master);
    const padVerb = this.ctx.createGain();
    padVerb.gain.value = 0.7;
    pad.connect(padVerb).connect(this.verb);
    const padLfo = this.ctx.createOscillator();
    padLfo.frequency.value = 0.07;
    const padLfoGain = this.ctx.createGain();
    padLfoGain.gain.value = 0.014;
    padLfo.connect(padLfoGain).connect(pad.gain);
    [82.4, 123.5].forEach((f) => {
      const o = this.ctx.createOscillator();
      o.type = 'triangle';
      o.frequency.value = f;
      o.detune.value = Math.random() * 8 - 4;
      o.connect(pad);
      o.start(t);
    });
    padLfo.start(t);
    // slow wind + rain hiss
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 300;
    f.Q.value = 0.6;
    const wg = this.ctx.createGain();
    wg.gain.value = 0.018;
    const lfo = this.ctx.createOscillator();
    lfo.frequency.value = 0.11;
    const lfoGain = this.ctx.createGain();
    lfoGain.gain.value = 0.012;
    lfo.connect(lfoGain).connect(wg.gain);
    src.connect(f).connect(wg).connect(this.master);
    src.start(t);
    lfo.start(t);
    const hiss = this.ctx.createBufferSource();
    hiss.buffer = this.noiseBuf;
    hiss.loop = true;
    const hf = this.ctx.createBiquadFilter();
    hf.type = 'highpass';
    hf.frequency.value = 5000;
    const hg = this.ctx.createGain();
    hg.gain.value = 0.006;
    hiss.connect(hf).connect(hg).connect(this.master);
    hiss.start(t);
    // a distant bell, now and then
    setInterval(() => { if (Math.random() < 0.45) this.bell(); }, 21000);
  }
}
