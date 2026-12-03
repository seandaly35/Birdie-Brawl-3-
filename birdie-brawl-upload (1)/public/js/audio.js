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
