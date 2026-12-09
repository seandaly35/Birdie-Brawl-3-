// Tiny synthesized sound effects (no audio files to download).
let ctx = null, master = null;
let muted = false;
try { muted = localStorage.getItem('bb-muted') === '1'; } catch {}

export function unlockAudio() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  ctx = new AC();
  master = ctx.createGain(); master.gain.value = muted ? 0 : 0.5; master.connect(ctx.destination);
}
export function isMuted() { return muted; }
export function setMuted(m) {
  muted = m; try { localStorage.setItem('bb-muted', m ? '1' : '0'); } catch {}
  if (master) master.gain.value = m ? 0 : 0.5;
}
function tone(freq, dur, type = 'sine', vol = 0.3, slide = 0, delay = 0) {
  if (!ctx || muted) return;
  const t = ctx.currentTime + delay;
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t + dur);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.02);
}
function noise(dur, vol = 0.3, freq = 1000, q = 1, type = 'bandpass', delay = 0, sweep = 0) {
  if (!ctx || muted) return;
  const t = ctx.currentTime + delay;
  const len = Math.floor(ctx.sampleRate * dur);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  const src = ctx.createBufferSource(); src.buffer = buf;
  const f = ctx.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(freq, t); f.Q.value = q;
  if (sweep) f.frequency.exponentialRampToValueAtTime(Math.max(40, freq + sweep), t + dur);
  const g = ctx.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  src.connect(f); f.connect(g); g.connect(master); src.start(t);
}

export const sfx = {
  swing(power = 1) { noise(0.18, 0.25 * power, 2500, 0.8, 'bandpass', 0, -1800); tone(1400, 0.06, 'triangle', 0.25 * (0.5 + power)); },
  putt() { tone(900, 0.05, 'triangle', 0.3); tone(500, 0.08, 'sine', 0.15); },
  land(surf) {
    if (surf === 'sand' || surf === 'beach' || surf === 'waste') noise(0.25, 0.2, 600, 0.6, 'lowpass');
    else noise(0.08, 0.15, 400, 1, 'lowpass');
  },
  cup() { [0, 0.07, 0.13, 0.2].forEach((d, i) => tone(1800 - i * 200, 0.06, 'square', 0.08, 0, d)); tone(520, 0.4, 'sine', 0.2, 0, 0.25); },
  splash() { noise(0.6, 0.35, 900, 0.5, 'lowpass', 0, -700); tone(300, 0.3, 'sine', 0.1, -200); },
  bonk() { tone(180, 0.18, 'square', 0.18, -80); noise(0.1, 0.2, 300, 1, 'lowpass'); },
  boing() { tone(300, 0.35, 'sine', 0.25, 500); },
  wall() { tone(220, 0.07, 'triangle', 0.2); },
  whoosh() { noise(0.5, 0.2, 400, 0.7, 'bandpass', 0, 2500); },
  jump() { tone(300, 0.3, 'square', 0.12, 600); },
  fall() { tone(800, 0.8, 'sine', 0.15, -700); },
  cheer() { noise(1.4, 0.2, 1500, 0.4, 'bandpass', 0, 500); [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.25, 'triangle', 0.15, 0, i * 0.11)); },
  fanfare() { [523, 659, 784, 1047, 784, 1047].forEach((f, i) => tone(f, i === 5 ? 0.6 : 0.18, 'square', 0.09, 0, i * 0.13)); noise(2, 0.15, 1800, 0.3, 'bandpass', 0.3); },
  aww() { tone(400, 0.6, 'sawtooth', 0.06, -180); },
  tick() { tone(1200, 0.03, 'square', 0.06); },
  pop() { tone(700, 0.08, 'sine', 0.2, 300); },
  click() { tone(500, 0.04, 'triangle', 0.15); },
  perfect() { [880, 1320].forEach((f, i) => tone(f, 0.12, 'triangle', 0.18, 0, i * 0.07)); },
  perfectSwing() { [784, 988, 1175, 1568].forEach((f, i) => tone(f, 0.16, 'square', 0.1, 0, i * 0.06)); tone(2093, 0.5, 'sine', 0.15, 0, 0.26); noise(0.5, 0.12, 3000, 0.5, 'bandpass', 0.2); },
  powerup() { [600, 800, 1000, 1300].forEach((f, i) => tone(f, 0.1, 'square', 0.08, 0, i * 0.06)); },
};

// ---------- tournament crowd (synthesized: applause, cheers, roars, groans) ----------
// Its own quieter bus so the gallery never drowns out the game; obeys the mute button.
let crowdBus = null, lastCrowd = { t: 0, level: 0 };
let crowdOff = false;
try { crowdOff = localStorage.getItem('bb-crowd-off') === '1'; } catch {}
export function crowdMuted() { return crowdOff; }
export function setCrowdMuted(m) { crowdOff = m; try { localStorage.setItem('bb-crowd-off', m ? '1' : '0'); } catch {} }
const CROWD_VOL = 0.42;
function bus() {
  if (!ctx) return null;
  if (!crowdBus) { crowdBus = ctx.createGain(); crowdBus.gain.value = CROWD_VOL; crowdBus.connect(master); }
  return crowdBus;
}
// many people clapping: a burst of tiny filtered clicks at random moments
function claps(dur, rate, vol, delay = 0) {
  const b = bus(); if (!b || muted) return;
  const sr = ctx.sampleRate, len = Math.floor(sr * dur), buf = ctx.createBuffer(1, len, sr), d = buf.getChannelData(0);
  const n = Math.floor(rate * dur);
  for (let k = 0; k < n; k++) {
    const at = Math.floor(Math.random() * (len - sr * 0.02)), amp = 0.3 + Math.random() * 0.7, L = Math.floor(sr * (0.004 + Math.random() * 0.01));
    for (let i = 0; i < L; i++) d[at + i] += (Math.random() * 2 - 1) * amp * Math.exp(-i / (L * 0.25));
  }
  const t = ctx.currentTime + delay, src = ctx.createBufferSource(); src.buffer = buf;
  const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 500;
  const bp = ctx.createBiquadFilter(); bp.type = 'peaking'; bp.frequency.value = 2200; bp.gain.value = 4;
  const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.25); g.gain.setValueAtTime(vol, t + dur * 0.55); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(hp); hp.connect(bp); bp.connect(g); g.connect(b); src.start(t);
}
// a crowd's voice: band-passed noise swell plus a few gliding "whoo"s
function voices(dur, vol, base, rise, delay = 0, n = 5) {
  const b = bus(); if (!b || muted) return;
  const t = ctx.currentTime + delay, sr = ctx.sampleRate, len = Math.floor(sr * dur);
  const buf = ctx.createBuffer(1, len, sr), d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  const src = ctx.createBufferSource(); src.buffer = buf;
  const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.setValueAtTime(base * 2.6, t); f.frequency.linearRampToValueAtTime(base * 2.6 + rise * 2, t + dur * 0.4); f.Q.value = 0.9;
  const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.35); g.gain.setValueAtTime(vol, t + dur * 0.5); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f); f.connect(g); g.connect(b); src.start(t);
  for (let k = 0; k < n; k++) {
    const o = ctx.createOscillator(), og = ctx.createGain(), lp = ctx.createBiquadFilter();
    const f0 = base * (0.8 + Math.random() * 0.6), st = t + Math.random() * 0.3, dd = dur * (0.5 + Math.random() * 0.4);
    o.type = 'sawtooth'; o.frequency.setValueAtTime(f0, st); o.frequency.linearRampToValueAtTime(Math.max(60, f0 + rise * (0.6 + Math.random() * 0.8)), st + dd * 0.5); o.frequency.linearRampToValueAtTime(Math.max(60, f0 + rise * 0.3), st + dd);
    lp.type = 'lowpass'; lp.frequency.value = 1100;
    og.gain.setValueAtTime(0.0001, st); og.gain.exponentialRampToValueAtTime(vol * 0.06, st + 0.2); og.gain.exponentialRampToValueAtTime(0.0001, st + dd);
    o.connect(lp); lp.connect(og); og.connect(b); o.start(st); o.stop(st + dd + 0.05);
  }
}
export const crowd = {
  // level 1 polite applause · 2 cheer · 3 roar. Throttled so overlapping reactions don't stack up.
  react(level) {
    if (!ctx || muted || crowdOff) return;
    const now = ctx.currentTime;
    if (now - lastCrowd.t < 0.8 && level <= lastCrowd.level) return;
    lastCrowd = { t: now, level };
    if (level <= 1) claps(2.2, 70, 0.32);
    else if (level === 2) { voices(2.2, 0.16, 240, 120); claps(3, 130, 0.36, 0.2); }
    else { voices(3.2, 0.24, 260, 200, 0, 8); claps(4.2, 220, 0.42, 0.25); }
  },
  groan() { if (!ctx || muted || crowdOff) return; lastCrowd = { t: ctx.currentTime, level: 1 }; voices(1.6, 0.12, 210, -90, 0, 4); },
  ooh() { if (!ctx || muted || crowdOff) return; voices(1.3, 0.11, 230, 110, 0, 4); },
};
