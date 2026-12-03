// Birdie Brawl — one-tap swing meter (private to the shooter).
// Aim privately → START SWING → one needle sweeps the power bar → tap once to stop it → shot.
// The PERFECT zone sits where the needle needs to stop to reach the spot you aimed at.
import { SWING, swingGrade } from '/shared/physics.js';

const SWEEP_MS = { putter: 1700, chip: 1500, wedge: 1450 }; // time for one pass 0 → 115 %
const DEFAULT_SWEEP = 1400;
const pct = (v) => (v / SWING.MAX) * 100;
const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt !== undefined) e.textContent = txt; return e; };
const RESULT = {
  perfect: ['PERFECT SWING!', 'p'],
  good: ['GREAT SHOT!', 'g'],
  controlled: ['CONTROLLED', 'c'],
  overswing: ['OVERSWING!', 'o'],
};

export class SwingMeter {
  constructor(root, { onShot, onStart, onCancel, sfx }) {
    this.root = root; this.onShot = onShot; this.onStart = onStart; this.onCancel = onCancel; this.sfx = sfx;
    this.state = 'hidden';
    this.target = 0.8;
    this.build();
  }

  build() {
    const r = this.root;
    r.innerHTML = '';
    this.label = el('div', 'sw-label');
    const bar = el('div', 'sw-bar');
    this.zCtrl = el('div', 'sw-z ctrl'); this.zGood = el('div', 'sw-z good'); this.zPerf = el('div', 'sw-z perf');
    this.zOver = el('div', 'sw-z over');
    this.zOver.style.left = `${pct(1)}%`; this.zOver.style.width = `${100 - pct(1)}%`;
    this.needle = el('div', 'sw-needle');
    this.ticks = el('div', 'sw-ticks');
    for (const t of [25, 50, 75, 100]) { const k = el('span', '', `${t}%`); k.style.left = `${pct(t / 100)}%`; this.ticks.appendChild(k); }
    bar.append(this.zCtrl, this.zGood, this.zPerf, this.zOver, this.needle);
    this.legend = el('div', 'sw-legend');
    this.legend.innerHTML = '<span class="lc">CONTROLLED</span><span class="lg">GOOD</span><span class="lp">PERFECT</span><span class="lo">OVERSWING</span>';
    this.readout = el('div', 'sw-readout');
    this.btn = el('button', 'sw-go', 'START SWING'); this.btn.type = 'button';
    this.x = el('button', 'sw-x', '✕'); this.x.type = 'button'; this.x.title = 'Cancel';
    const col = el('div', 'sw-col');
    col.append(bar, this.ticks, this.legend);
    const row = el('div', 'sw-row');
    row.append(col, this.btn);
    r.append(this.label, row, this.readout, this.x);
    const press = (e) => { e.preventDefault(); e.stopPropagation(); this.press(e.timeStamp || performance.now()); };
    this.btn.addEventListener('pointerdown', press);
    r.addEventListener('pointerdown', (e) => { if (e.target !== this.x && e.target !== this.btn && this.state === 'swing') press(e); });
    this.x.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); this.cancel(); });
  }

  get busy() { return this.state === 'swing'; }
  get visible() { return this.state !== 'hidden'; }

  // target = power needed to reach the spot you aimed at (positions the PERFECT zone)
  setTarget(t) {
    this.target = Math.max(0.05, Math.min(1, t));
    const z = (node, w) => { const a = Math.max(0, this.target - w), b = Math.min(SWING.MAX, this.target + w); node.style.left = `${pct(a)}%`; node.style.width = `${pct(b) - pct(a)}%`; };
    z(this.zGood, SWING.GOOD); z(this.zPerf, SWING.PERFECT);
    this.zCtrl.style.left = '0'; this.zCtrl.style.width = `${pct(Math.max(0, this.target - SWING.GOOD))}%`;
  }

  show(ctx) {
    this.ctx = ctx;
    this.state = 'aim';
    this.stopLoop();
    this.root.classList.remove('hidden', 'perfect', 'swinging');
    this.root.classList.toggle('putt', ctx.club === 'putter');
    this.needle.style.left = '0%';
    this.label.textContent = ctx.club === 'putter' ? '👆 Tap the green where you want the putt to stop' : '👆 Tap the course where you want the ball to land';
    this.readout.innerHTML = ctx.firstTime ? '<span class="first">Then press START SWING and tap again when the needle is in the <b>green PERFECT</b> zone.</span>' : (ctx.laser ? '🎯 Laser Aim on — this shot flies straight' : '');
    this.btn.textContent = 'START SWING';
    this.btn.disabled = false;
    this.x.classList.add('hidden');
  }
  hide() { this.state = 'hidden'; this.stopLoop(); this.root.classList.add('hidden'); }
  updateClub(club) { if (this.ctx) { this.ctx.club = club; this.root.classList.toggle('putt', club === 'putter'); } }

  sweepMs() { return SWEEP_MS[this.ctx?.club] || DEFAULT_SWEEP; }
  // needle position: bounces 0 → 115 % → 0 at a steady speed
  posAt(now) {
    const T = this.sweepMs();
    const ph = ((now - this.t0) % (2 * T)) / T;
    return ph <= 1 ? ph * SWING.MAX : (2 - ph) * SWING.MAX;
  }
  dirAt(now) { const T = this.sweepMs(); return ((now - this.t0) % (2 * T)) / T <= 1 ? 1 : -1; }
  previewPower(now = performance.now()) {
    if (this.state === 'swing') return Math.min(1, this.posAt(now));
    if (this.state === 'sent') return Math.min(1, this.pos ?? this.target);
    return this.target;
  }

  press(ts) {
    const now = ts || performance.now();
    if (this.state === 'aim') {
      this.state = 'swing'; this.t0 = now;
      this.root.classList.add('swinging');
      this.label.textContent = '⏱️ TAP when the needle hits the green zone!';
      this.btn.textContent = 'TAP!';
      this.x.classList.remove('hidden');
      this.readout.textContent = '';
      this.sfx?.tick(); this.onStart?.();
      this.loop();
    } else if (this.state === 'swing') {
      this.finish(this.posAt(now), this.dirAt(now));
    }
  }

  finish(pos, dir) {
    this.stopLoop();
    this.pos = Math.round(pos * 1000) / 1000;
    this.needle.style.left = `${pct(this.pos)}%`;
    const g = swingGrade(this.pos, this.target);
    const [txt, cls] = RESULT[g];
    this.state = 'sent';
    this.root.classList.remove('swinging');
    this.btn.disabled = true;
    this.x.classList.add('hidden');
    this.label.innerHTML = `<b class="r${cls}">${g === 'perfect' ? '✨ ' : ''}${txt}${g === 'perfect' ? ' ✨' : ''}</b>`;
    this.readout.innerHTML = `POWER: <b>${Math.round(this.pos * 100)}%</b>` + (g === 'overswing' ? ` · ${dir < 0 ? 'hooking left' : 'slicing right'}` : g === 'controlled' ? ' · a bit short' : '');
    if (g === 'perfect') { this.root.classList.add('perfect'); this.sfx?.perfectSwing?.(); }
    else if (g === 'good') this.sfx?.perfect?.();
    else this.sfx?.click();
    this.onShot?.({ pos: this.pos, target: this.target, dir, grade: g });
  }

  cancel() {
    if (this.state !== 'swing') return;
    this.stopLoop();
    this.onCancel?.();
    this.show(this.ctx);
  }

  loop() {
    this.stopLoop();
    const tick = () => {
      if (this.state !== 'swing') return;
      const now = performance.now();
      const p = this.posAt(now);
      this.needle.style.left = `${pct(p)}%`;
      this.readout.textContent = `POWER: ${Math.round(p * 100)}%`;
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }
  stopLoop() { if (this.raf) cancelAnimationFrame(this.raf); this.raf = null; }
}
