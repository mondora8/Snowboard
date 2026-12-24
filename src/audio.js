// All sound is synthesised: an original electronic score plus effects.
import { clamp } from './util.js';

export class Audio {
  constructor() { this.ctx = null; this.musicVol = 0.6; this.sfxVol = 0.8; this.intensity = 0; this.playing = false; this.loops = []; }

  // must be called from a user gesture
  start() {
    if (this.ctx) { this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const c = this.ctx = new AC();
    const comp = c.createDynamicsCompressor(); comp.connect(c.destination);
    this.sfx = c.createGain(); this.sfx.connect(comp);
    this.music = c.createGain(); this.music.connect(comp);
    this.duck = c.createGain(); this.duck.connect(this.music);
    this.delay = c.createDelay(1); this.delay.delayTime.value = 0.352;
    const fb = c.createGain(); fb.gain.value = 0.34; this.delay.connect(fb); fb.connect(this.delay); this.delay.connect(this.duck);
    const len = c.sampleRate * 2, buf = c.createBuffer(1, len, c.sampleRate), d = buf.getChannelData(0);
    let brown = 0; const br = c.createBuffer(1, len, c.sampleRate), e = br.getChannelData(0);
    for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; d[i] = w; brown = (brown + 0.02 * w) / 1.02; e[i] = brown * 3.5; }
    this.white = buf; this.brown = br;
    this.setVolumes(this.musicVol, this.sfxVol);
    this.step = 0; this.nextTime = c.currentTime + 0.1;
    const bed = this.noise(this.brown, 'bandpass', 400, 0.6), hiss = this.noise(this.white, 'bandpass', 1200, 1.4);
    this.amb = { bed, hiss, next: c.currentTime + 1 };
    this.timer = setInterval(() => this.schedule(), 40);
  }

  setVolumes(m, s) { this.musicVol = m; this.sfxVol = s; if (this.ctx) { this.music.gain.value = m * 0.55; this.sfx.gain.value = s; } }

  // music and ambience for the track
  setTheme(theme) { this.theme = theme; this.step = 0; }

  // the sound of the place: wind, forest, lava, city or storm
  ambience(dt) {
    const c = this.ctx, a = this.amb, kind = this.theme?.ambient || 'wind', t = c.currentTime;
    const [bf, bg, hf, hg] = { wind: [380, 0.1, 900, 0.015], forest: [300, 0.14, 1500, 0.02], lava: [95, 0.55, 3200, 0.012], city: [160, 0.22, 2600, 0.008], storm: [520, 0.3, 1300, 0.07] }[kind];
    const gust = 0.7 + 0.3 * Math.sin(t * 0.7) + 0.2 * Math.sin(t * 2.1);
    a.bed.f.frequency.setTargetAtTime(bf * gust, t, 0.3); a.bed.g.gain.setTargetAtTime(bg * gust, t, 0.3);
    a.hiss.f.frequency.setTargetAtTime(hf * gust, t, 0.3); a.hiss.g.gain.setTargetAtTime(hg * gust, t, 0.3);
    if (t < a.next) return;
    a.next = t + 1.2 + Math.random() * 3.5;
    if (kind === 'forest') { // a wolf, or an owl
      if (Math.random() < 0.4) { this.tone(330, 1.6, 'sine', 0.09, t, 1.55); this.tone(332, 1.6, 'triangle', 0.04, t + 0.05, 1.5); }
      else for (let i = 0; i < 2; i++) this.tone(410, 0.22, 'sine', 0.07, t + i * 0.3, 0.85);
    } else if (kind === 'lava') { for (let i = 0; i < 4; i++) this.burst('lowpass', 300 + Math.random() * 500, 0.18, 0.3, 0.4, t + Math.random() * 0.8); }
    else if (kind === 'city') { if (Math.random() < 0.5) { this.tone(620, 0.7, 'sine', 0.05, t, 1.5); this.tone(930, 0.7, 'sine', 0.05, t + 0.7, 0.67); } else this.tone(150, 1.4, 'sawtooth', 0.04, t, 0.8); }
    else if (kind === 'storm') { this.burst('lowpass', 500, 1.6, 0.35, 0.15, t); }
    else this.tone(1800 + Math.random() * 900, 0.5, 'sine', 0.025, t, 0.9);
  }

  noise(buffer, type, freq, q = 1) {
    const c = this.ctx, src = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    src.buffer = buffer; src.loop = true; f.type = type; f.frequency.value = freq; f.Q.value = q; g.gain.value = 0;
    src.connect(f); f.connect(g); g.connect(this.sfx); src.start(0, Math.random());
    return { src, f, g };
  }

  // continuous layers for one rider
  makeLoop(pan) {
    if (!this.ctx) return null;
    const c = this.ctx;
    const p = c.createStereoPanner ? c.createStereoPanner() : c.createGain();
    if (p.pan) p.pan.value = pan;
    p.connect(this.sfx);
    const mk = (buf, type, f, q) => { const n = this.noise(buf, type, f, q); n.g.disconnect(); n.g.connect(p); return n; };
    const engine = c.createOscillator(), eg = c.createGain(); engine.type = 'sawtooth'; engine.frequency.value = 48; eg.gain.value = 0; engine.connect(eg); eg.connect(p); engine.start();
    const loop = { engine: { o: engine, g: eg }, wind: mk(this.white, 'bandpass', 500, 0.5), carve: mk(this.white, 'bandpass', 2200, 0.8), rumble: mk(this.brown, 'lowpass', 130, 0.7), grindN: mk(this.white, 'highpass', 4200, 2) };
    const o = c.createOscillator(), o2 = c.createOscillator(), f = c.createBiquadFilter(), g = c.createGain();
    o.type = 'sawtooth'; o2.type = 'square'; o.frequency.value = 620; o2.frequency.value = 931; f.type = 'bandpass'; f.frequency.value = 1800; f.Q.value = 5; g.gain.value = 0;
    o.connect(f); o2.connect(f); f.connect(g); g.connect(p); o.start(); o2.start();
    loop.grind = { o, o2, f, g };
    loop.pan = p;
    this.loops.push(loop);
    return loop;
  }

  updateLoop(l, { speed, grounded, carve, rail, gap, surface, active }) {
    if (!l) return;
    const t = this.ctx.currentTime, set = (param, v) => param.setTargetAtTime(v, t, 0.07);
    const k = active ? clamp(speed / 45, 0, 1) : 0;
    set(l.wind.g.gain, k * k * 0.3); set(l.wind.f.frequency, 320 + k * 900);
    const onSnow = active && grounded && !rail;
    set(l.carve.g.gain, onSnow ? k * (0.05 + carve * 0.28) * (surface === 'powder' ? 0.8 : 1) : 0);
    set(l.carve.f.frequency, surface === 'ice' ? 5200 : surface === 'powder' ? 900 : surface === 'rough' ? 1400 : 2400);
    set(l.grind.g.gain, active && rail ? 0.09 : 0); set(l.grindN.g.gain, active && rail ? 0.12 : 0);
    set(l.grind.o.frequency, 480 + speed * 8 + Math.random() * 40);
    const near = active ? clamp(1 - (gap - 5) / 90, 0, 1) : 0;
    const style = this.theme?.chase.style;
    set(l.engine.g.gain, style === 'machine' ? near * near * 0.35 : 0); set(l.engine.o.frequency, 40 + near * 40 + Math.random() * 6);
    set(l.rumble.g.gain, active && gap < 300 ? 0.12 + near * near * 1.1 : 0); set(l.rumble.f.frequency, (style === 'storm' ? 260 : style === 'eruption' ? 60 : 80) + near * (style === 'storm' ? 700 : 320));
  }

  silenceLoops() { for (const l of this.loops) this.updateLoop(l, { speed: 0, grounded: false, carve: 0, rail: false, gap: 999, active: false }); }

  tone(freq, dur, type = 'sine', vol = 0.3, at = 0, slide = 0, dest) {
    if (!this.ctx) return;
    const c = this.ctx, t = at || c.currentTime, o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, freq * slide), t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(dest || this.sfx); o.start(t); o.stop(t + dur + 0.05);
    return g;
  }
  burst(type, freq, dur, vol, slide = 0, at = 0, dest) {
    if (!this.ctx) return;
    const c = this.ctx, t = at || c.currentTime, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.white; f.type = type; f.frequency.setValueAtTime(freq, t);
    if (slide) f.frequency.exponentialRampToValueAtTime(freq * slide, t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    s.connect(f); f.connect(g); g.connect(dest || this.sfx); s.start(t, Math.random()); s.stop(t + dur);
  }

  play(name, a = 0) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    if (name === 'jump') { this.burst('bandpass', 700, 0.28, 0.35, 3); this.tone(180, 0.18, 'triangle', 0.2, 0, 2.2); }
    else if (name === 'land') { this.tone(110, 0.25, 'sine', 0.3 + a * 0.5, 0, 0.35); this.burst('lowpass', 1600, 0.35, 0.25 + a * 0.4, 0.2); }
    else if (name === 'crash') { this.burst('lowpass', 3000, 0.9, 0.7, 0.08); this.tone(90, 0.5, 'sawtooth', 0.35, 0, 0.3); for (let i = 0; i < 5; i++) this.burst('highpass', 3500, 0.05, 0.3, 0, t + i * 0.07 + Math.random() * 0.04); }
    else if (name === 'crack') { for (let i = 0; i < 7; i++) this.burst('highpass', 2500 + Math.random() * 3000, 0.04 + Math.random() * 0.05, 0.35, 0, t + Math.random() * 0.35); this.tone(70, 0.6, 'sine', 0.3, 0, 0.5); }
    else if (name === 'explode') { this.burst('lowpass', 2500, 0.7, 0.6, 0.1); this.tone(65, 0.5, 'sine', 0.5, 0, 0.4); }
    else if (name === 'boost') { this.burst('bandpass', 300, 0.9, 0.5, 14); this.tone(220, 0.8, 'sawtooth', 0.12, 0, 4); }
    else if (name === 'rail') { this.tone(1500 + a * 120, 0.18, 'square', 0.12, 0, 1.4); this.burst('highpass', 5000, 0.15, 0.3); }
    else if (name === 'checkpoint') [659, 988, 1319].forEach((f, i) => this.tone(f, 0.35, 'triangle', 0.22, t + i * 0.08));
    else if (name === 'count') this.tone(523, 0.22, 'square', 0.2);
    else if (name === 'go') { this.tone(1046, 0.6, 'square', 0.22); this.tone(523, 0.6, 'sawtooth', 0.12); }
    else if (name === 'finish') { [523, 659, 784, 1046, 784, 1046, 1318].forEach((f, i) => { this.tone(f, 0.4, 'sawtooth', 0.13, t + i * 0.12); this.tone(f / 2, 0.4, 'triangle', 0.18, t + i * 0.12); }); this.burst('highpass', 3000, 2.2, 0.18); }
    else if (name === 'buried') { this.burst('lowpass', 1200, 2.4, 1, 0.05); this.tone(120, 2, 'sawtooth', 0.25, 0, 0.2); }
    else if (name === 'click') this.tone(900, 0.07, 'triangle', 0.12, 0, 1.4);
    else if (name === 'vent') { this.burst('bandpass', 900, 1.1, 0.7, 5); this.tone(130, 0.7, 'sine', 0.35, 0, 3); }
    else if (name === 'laser') { this.tone(2200, 0.35, 'sawtooth', 0.2, 0, 0.15); this.burst('highpass', 6000, 0.3, 0.4); }
    else if (name === 'beep') { for (let i = 0; i < 5; i++) this.tone(1400 + i * 90, 0.08, 'square', 0.14, t + i * (0.3 - i * 0.035)); }
    else if (name === 'bog') this.burst('lowpass', 700, 0.5, 0.6, 0.3);
    else if (name === 'stumble') this.burst('bandpass', 900, 0.2, 0.4);
  }

  // 128 bpm: kick, snare, hats, side-chained bass, arpeggio and pads in D minor
  schedule() {
    const c = this.ctx;
    if (!c || c.state !== 'running') return;
    this.ambience();
    const M = this.theme?.music || { bpm: 128, chords: [[50, 53, 57], [46, 50, 53], [53, 57, 60], [48, 52, 55]], lead: 'square', bass: 'sawtooth' };
    const sixteenth = 60 / M.bpm / 4;
    this.delay.delayTime.value = sixteenth * 3;
    if (this.nextTime < c.currentTime - 0.3) this.nextTime = c.currentTime + 0.05;
    const hz = (m) => 440 * Math.pow(2, (m - 69) / 12);
    const CHORDS = M.chords;
    while (this.nextTime < c.currentTime + 0.15) {
      const i = this.step % 16, bar = Math.floor(this.step / 16), ch = CHORDS[bar % 4], t = this.nextTime, hot = this.intensity, drop = hot > 0.2;
      if (drop ? i % 4 === 0 : i === 0 || i === 10) {
        this.tone(150, 0.22, 'sine', 0.8, t, 0.28, this.music);
        this.duck.gain.setValueAtTime(0.35, t); this.duck.gain.linearRampToValueAtTime(1, t + 0.2);
      }
      if (drop && (i === 4 || i === 12)) { this.burst('bandpass', 1900, 0.16, 0.5, 0, t, this.music); this.tone(200, 0.1, 'triangle', 0.25, t, 0.6, this.music); }
      if (drop && i % 2 === 0) this.burst('highpass', 8500, i % 4 === 2 ? 0.09 : 0.03, i % 4 === 2 ? 0.22 : 0.12, 0, t, this.music);
      if (hot > 0.75) this.burst('highpass', 10000, 0.02, 0.09, 0, t, this.music);
      if (drop && i % 4 !== 0) this.tone(hz(ch[0] - 12 + (i === 14 ? 12 : 0)), sixteenth * 0.9, M.bass, M.bass === 'triangle' ? 0.3 : 0.16, t, 0, this.duck);
      const arp = [0, 1, 2, 1, 2, 0, 1, 2];
      if (bar % 8 >= 2 && i % 2 === 0) { const n = hz(ch[arp[i / 2]] + (i > 6 ? 24 : 12)); const g = this.tone(n, sixteenth * 1.5, M.lead, M.lead === 'triangle' ? 0.11 : 0.045, t, 0, this.duck); if (g) g.connect(this.delay); }
      if (i === 0) for (const m of ch) for (const det of [-0.12, 0.12]) this.tone(hz(m + 12 + det), sixteenth * 16, 'sawtooth', 0.018, t, 0, this.duck);
      if (hot > 0.55 && [0, 3, 6, 10, 12].includes(i) && bar % 2) { const g = this.tone(hz(ch[(i / 3 | 0) % 3] + 24), sixteenth * 2.5, 'sawtooth', 0.05, t, 0, this.duck); if (g) g.connect(this.delay); }
      this.nextTime += sixteenth; this.step++;
    }
  }
}
