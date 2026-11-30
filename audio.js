'use strict';
/* Âm thanh WebAudio: đòn đánh, đỡ đòn, bước chân, khán giả, chuông hiệp và nhạc nền menu. */
const Snd = {
  c: null,
  on: true,
  musicOn: true,
  musicTimer: null,
  musicStep: 0,

  init() {
    if (!this.c) {
      const A = window.AudioContext || window.webkitAudioContext;
      if (!A) return;
      this.c = new A();
      this.m = this.c.createGain();
      this.m.gain.value = this.on ? 0.7 : 0;
      this.m.connect(this.c.destination);

      this.bgm = this.c.createGain();
      this.bgm.gain.value = this.musicOn ? 0.16 : 0;
      this.bgm.connect(this.c.destination);

      // Buffer nhiễu cho tiếng đấm, bước chân, khán giả
      const n = this.c.sampleRate * 2;
      const b = this.c.createBuffer(1, n, this.c.sampleRate);
      const d = b.getChannelData(0);
      for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
      this.nb = b;

      // Tiếng nền khán giả nhẹ
      const s = this.c.createBufferSource();
      s.buffer = b;
      s.loop = true;
      const f = this.c.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = 600;
      f.Q.value = 0.4;
      this.cg = this.c.createGain();
      this.cg.gain.value = 0.045;
      s.connect(f);
      f.connect(this.cg);
      this.cg.connect(this.m);
      s.start();
    }
    if (this.c.state === 'suspended') this.c.resume();
  },

  setOn(v) {
    this.on = !!v;
    if (this.m) this.m.gain.value = this.on ? 0.7 : 0;
  },

  setMusicOn(v) {
    this.musicOn = !!v;
    if (this.bgm) this.bgm.gain.value = this.musicOn ? 0.16 : 0;
    if (!this.musicOn) this.stopMenuMusic();
  },

  startMenuMusic() {
    if (!this.musicOn || this.musicTimer) return;
    const bass = [55, 55, 65.4, 55, 73.4, 65.4, 49, 55];
    this.musicTimer = setInterval(() => {
      if (!this.c || !this.musicOn || this.c.state !== 'running') return;
      const fq = bass[this.musicStep % bass.length];
      const t = this.c.currentTime;
      const o = this.c.createOscillator();
      const g = this.c.createGain();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(fq, t);
      const flt = this.c.createBiquadFilter();
      flt.type = 'lowpass';
      flt.frequency.value = 260;
      g.gain.setValueAtTime(0.28, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.34);
      o.connect(flt);
      flt.connect(g);
      g.connect(this.bgm);
      o.start(t);
      o.stop(t + 0.35);
      this.musicStep++;
    }, 380);
  },

  stopMenuMusic() {
    if (this.musicTimer) {
      clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
  },

  noise(d, fq, vol, type = 'lowpass') {
    if (!this.c || !this.on) return;
    const t = this.c.currentTime;
    const s = this.c.createBufferSource();
    const f = this.c.createBiquadFilter();
    const g = this.c.createGain();
    s.buffer = this.nb;
    f.type = type;
    f.frequency.value = fq;
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + d);
    s.connect(f);
    f.connect(g);
    g.connect(this.m);
    s.start(t);
    s.stop(t + d);
  },

  tone(fq, d, vol, type = 'sine', to) {
    if (!this.c || !this.on) return;
    const t = this.c.currentTime;
    const o = this.c.createOscillator();
    const g = this.c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(fq, t);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t + d);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + d);
    o.connect(g);
    g.connect(this.m);
    o.start(t);
    o.stop(t + d);
  },

  hit(dmg) {
    this.noise(0.12, 1250, Math.min(0.95, 0.48 + dmg * 0.03));
    this.tone(130, 0.12, 0.52, 'sine', 48);
    if (dmg >= 10) this.cheer();
  },

  block() {
    this.noise(0.08, 700, 0.35, 'bandpass');
    this.tone(190, 0.08, 0.3, 'triangle', 95);
  },

  step(fast) {
    this.noise(0.045, fast ? 620 : 420, fast ? 0.14 : 0.08, 'lowpass');
  },

  whoosh() {
    this.noise(0.14, 2400, 0.12, 'bandpass');
  },

  thud() {
    this.tone(72, 0.35, 0.8, 'sine', 28);
    this.noise(0.25, 300, 0.58);
    this.cheer();
  },

  bell(n) {
    for (let i = 0; i < n; i++) {
      setTimeout(() => {
        this.tone(880, 1, 0.4, 'triangle');
        this.tone(1320, 0.8, 0.2);
      }, i * 340);
    }
  },

  click() {
    this.tone(520, 0.055, 0.18, 'square');
  },

  cheer() {
    if (!this.cg || !this.c || !this.on) return;
    const t = this.c.currentTime;
    this.cg.gain.cancelScheduledValues(t);
    this.cg.gain.setValueAtTime(this.cg.gain.value, t);
    this.cg.gain.linearRampToValueAtTime(0.2, t + 0.15);
    this.cg.gain.linearRampToValueAtTime(0.045, t + 1.8);
  }
};