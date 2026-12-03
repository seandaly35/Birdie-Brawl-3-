// Birdie Brawl — shot meters (private to the shooter).
// PRIVATE AIM → START SWING → ① DIRECTION meter (left ↔ right, tap in the green centre)
//                           → ② POWER meter (one needle, tap in the green PERFECT zone) → shot.
// Nothing here is sent to anyone until the final tap; other players only see "lining up…".
import { SWING, swingGrade, AIMDIR, aimDirEffect, aimDirGrade } from '/shared/physics.js';

const SWEEP_MS = { putter: 1700, chip: 1500, wedge: 1450 }; // power: one pass 0 → 115 %
const DEFAULT_SWEEP = 1400;
const DIR_MS = { putter: 1500, chip: 1350, wedge: 1350 };   // direction: one pass left → right
const DEFAULT_DIR = 1250;
const POWER_LEAD_MS = 180;                                     // tiny breath between the two meters
const pct = (v) => (v / SWING.MAX) * 100;
const dpct = (d) => ((d + 1) / 2) * 100;
const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt !== undefined) e.textContent = txt; return e; };
const RESULT = {
  perfect: ['PERFECT SWING!', 'p'],
  good: ['GREAT SHOT!', 'g'],
  controlled: ['CONTROLLED', 'c'],
  overswing: ['OVERSWING!', 'o'],
};
const DIR_TXT = {
  center: ['🎯 ON LINE', 'p'], 'slight-left': ['↖ Slightly left', 'g'], 'slight-right': ['↗ Slightly right', 'g'],
  'far-left': ['⬅ Pulled far left', 'o'], 'far-right': ['➡ Pushed far right', 'o'],
};

export class SwingMeter {
  constructor(root, { onShot, onStart, onCancel, sfx }) {
    this.root = root; this.onShot = onShot; this.onStart = onStart; this.onCancel = onCancel; this.sfx = sfx;
    this.state = 'hidden';
    this.target = 0.8;
    this.aimDir = 0;
    this.build();
  }

  build() {
    const r = this.root;
    r.innerHTML = '';
    this.label = el('div', 'sw-label');
    this.steps = el('div', 'sw-steps');
    this.steps.innerHTML = '<span class="st s1">AIM</span><i>›</i><span class="st s2">① DIRECTION</span><i>›</i><span class="st s3">② POWER</span>';

    // ① direction meter
    const dwrap = el('div', 'sd-wrap');
    const dbar = el('div', 'sd-bar');
    const zone = (cls, a, b, txt) => { const z = el('div', `sd-z ${cls}`, txt); z.style.left = `${dpct(a)}%`; z.style.width = `${dpct(b) - dpct(a)}%`; return z; };
    dbar.append(
      zone('far', -1, -AIMDIR.SLIGHT, '◀ FAR'), zone('slight', -AIMDIR.SLIGHT, -AIMDIR.CENTER, 'LEFT'),
      zone('center', -AIMDIR.CENTER, AIMDIR.CENTER, 'CENTER'),
      zone('slight', AIMDIR.CENTER, AIMDIR.SLIGHT, 'RIGHT'), zone('far', AIMDIR.SLIGHT, 1, 'FAR ▶'),
    );
    this.dNeedle = el('div', 'sd-needle');
    dbar.append(this.dNeedle);
    dwrap.append(dbar);
    this.dWrap = dwrap;

    // ② power meter
    const bar = el('div', 'sw-bar');
    this.zCtrl = el('div', 'sw-z ctrl'); this.zGood = el('div', 'sw-z good'); this.zPerf = el('div', 'sw-z perf');
    this.zOver = el('div', 'sw-z over');
    this.zOver.style.left = `${pct(1)}%`; this.zOver.style.width = `${100 - pct(1)}%`;
    this.needle = el('div', 'sw-needle');
    this.ticks = el('div', 'sw-ticks');
    for (const t of [25, 50, 75, 100]) { const k = el('span', '', `${t}%`); k.style.left = `${pct(t / 100)}%`; this.ticks.appendChild(k); }
    bar.append(this.zCtrl, this.zGood, this.zPerf, this.zOver, this.needle);
    this.pWrap = el('div', 'sp-wrap');
    this.legend = el('div', 'sw-legend');
    this.legend.innerHTML = '<span class="lc">CONTROLLED</span><span class="lg">GOOD</span><span class="lp">PERFECT</span><span class="lo">OVERSWING</span>';
    this.pWrap.append(bar, this.ticks, this.legend);

    this.readout = el('div', 'sw-readout');
    this.btn = el('button', 'sw-go', 'START SWING'); this.btn.type = 'button';
    this.x = el('button', 'sw-x', '✕'); this.x.type = 'button'; this.x.title = 'Cancel';
    const col = el('div', 'sw-col');
    col.append(this.dWrap, this.pWrap);
    const row = el('div', 'sw-row');
    row.append(col, this.btn);
    r.append(this.label, this.steps, row, this.readout, this.x);
    const press = (e) => { e.preventDefault(); e.stopPropagation(); this.press(e.timeStamp || performance.now()); };
    this.btn.addEventListener('pointerdown', press);
    r.addEventListener('pointerdown', (e) => { if (e.target !== this.x && e.target !== this.btn && this.busy) press(e); });
    this.x.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); this.cancel(); });
  }

  get busy() { return this.state === 'dir' || this.state === 'swing'; }
  get visible() { return this.state !== 'hidden'; }

  // target = power needed to reach the spot you aimed at (positions the PERFECT zone)
  setTarget(t) {
    this.target = Math.max(0.05, Math.min(1, t));
    const z = (node, w) => { const a = Math.max(0, this.target - w), b = Math.min(SWING.MAX, this.target + w); node.style.left = `${pct(a)}%`; node.style.width = `${pct(b) - pct(a)}%`; };
    z(this.zGood, SWING.GOOD); z(this.zPerf, SWING.PERFECT);
    this.zCtrl.style.left = '0'; this.zCtrl.style.width = `${pct(Math.max(0, this.target - SWING.GOOD))}%`;
  }

  setStage(st) {
    this.root.dataset.stage = st; // aim | dir | power | done  (CSS highlights the active meter)
  }

  show(ctx) {
    this.ctx = ctx;
    this.state = 'aim';
    this.stopLoop();
    this.root.classList.remove('hidden', 'perfect', 'swinging');
    this.root.classList.toggle('putt', ctx.club === 'putter');
    this.setStage('aim');
    this.aimDir = 0; this.dirLocked = null;
    this.needle.style.left = '0%';
    this.dNeedle.style.left = '50%';
    this.dNeedle.className = 'sd-needle';
    this.label.textContent = ctx.club === 'putter' ? '👆 Tap the green where you want the putt to stop' : '👆 Tap the course where you want the ball to land';
    this.readout.innerHTML = ctx.firstTime ? '<span class="first">Then press START SWING: tap once for <b>direction</b> (green centre), then once for <b>power</b> (green PERFECT zone).</span>' : (ctx.laser ? '🎯 Laser Aim on — this shot flies straight' : '');
    this.btn.textContent = 'START SWING';
    this.btn.disabled = false;
    this.x.classList.add('hidden');
  }
  hide() { this.state = 'hidden'; this.stopLoop(); this.root.classList.add('hidden'); }
  updateClub(club) { if (this.ctx) { this.ctx.club = club; this.root.classList.toggle('putt', club === 'putter'); } }

  sweepMs() { return SWEEP_MS[this.ctx?.club] || DEFAULT_SWEEP; }
  dirMs() { return DIR_MS[this.ctx?.club] || DEFAULT_DIR; }
  // power needle: bounces 0 → 115 % → 0 at a steady speed (waits a beat before moving)
  posAt(now) {
    if (now < this.t0) return 0;
    const T = this.sweepMs();
    const ph = ((now - this.t0) % (2 * T)) / T;
    return ph <= 1 ? ph * SWING.MAX : (2 - ph) * SWING.MAX;
  }
  dirAt(now) { if (now < this.t0) return 1; const T = this.sweepMs(); return ((now - this.t0) % (2 * T)) / T <= 1 ? 1 : -1; }
  // direction needle: far left → far right → far left … at a steady speed
  aimDirAt(now) {
    const T = this.dirMs();
    const ph = ((now - this.d0) % (2 * T)) / T;
    return ph <= 1 ? -1 + 2 * ph : 1 - 2 * (ph - 1);
  }
  previewPower(now = performance.now()) {
    if (this.state === 'swing') return Math.min(1, this.posAt(now));
    if (this.state === 'sent') return Math.min(1, this.pos ?? this.target);
    return this.target;
  }
  // how far (degrees) the current direction-meter reading bends the shot — drives the private aim guide
  previewDirDeg(now = performance.now()) {
    if (!this.ctx || this.ctx.laser) return 0;
    if (this.state === 'dir') return aimDirEffect(this.ctx.club, this.aimDirAt(now)).angleDeg;
    if (this.state === 'swing' || this.state === 'sent') return aimDirEffect(this.ctx.club, this.aimDir).angleDeg;
    return 0;
  }

  press(ts) {
    const now = ts || performance.now();
    if (this.state === 'aim') {
      // ① direction meter starts
      this.state = 'dir'; this.d0 = now;
      this.setStage('dir');
      this.root.classList.add('swinging');
      this.label.textContent = '① DIRECTION — tap when the marker is in the green CENTER';
      this.btn.textContent = 'TAP!';
      this.x.classList.remove('hidden');
      this.readout.textContent = '';
      this.sfx?.tick(); this.onStart?.();
      this.loop();
    } else if (this.state === 'dir') {
      // lock direction → ② power meter starts right away
      this.aimDir = Math.round(this.aimDirAt(now) * 1000) / 1000;
      const g = this.ctx?.laser ? 'center' : aimDirGrade(this.aimDir);
      this.dirLocked = g;
      this.dNeedle.style.left = `${dpct(this.aimDir)}%`;
      this.dNeedle.className = `sd-needle locked ${g === 'center' ? 'ok' : g.startsWith('slight') ? 'meh' : 'bad'}`;
      g === 'center' ? this.sfx?.perfect?.() : this.sfx?.tick();
      this.state = 'swing'; this.t0 = now + POWER_LEAD_MS;
      this.setStage('power');
      this.label.innerHTML = `② POWER — tap in the green zone! <span class="sd-res r${DIR_TXT[g][1]}">${DIR_TXT[g][0]}</span>`;
      this.loop();
    } else if (this.state === 'swing') {
      if (now < this.t0) return; // ignore an accidental double-tap before the power needle moves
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
    this.setStage('done');
    this.root.classList.remove('swinging');
    this.btn.disabled = true;
    this.x.classList.add('hidden');
    const dg = this.dirLocked || 'center';
    this.label.innerHTML = `<b class="r${cls}">${g === 'perfect' ? '✨ ' : ''}${txt}${g === 'perfect' ? ' ✨' : ''}</b>`;
    this.readout.innerHTML = `POWER: <b>${Math.round(this.pos * 100)}%</b> · ${DIR_TXT[dg][0]}` + (g === 'overswing' ? ` · ${dir < 0 ? 'hooking' : 'slicing'}` : g === 'controlled' ? ' · a bit short' : '');
    if (g === 'perfect') { this.root.classList.add('perfect'); this.sfx?.perfectSwing?.(); }
    else if (g === 'good') this.sfx?.perfect?.();
    else this.sfx?.click();
    this.onShot?.({ pos: this.pos, target: this.target, dir, grade: g, aimDir: this.aimDir, dirGrade: dg });
  }

  cancel() {
    if (!this.busy) return;
    this.stopLoop();
    this.onCancel?.();
    this.show(this.ctx);
  }

  loop() {
    this.stopLoop();
    const tick = () => {
      if (!this.busy) return;
      const now = performance.now();
      if (this.state === 'dir') {
        this.dNeedle.style.left = `${dpct(this.aimDirAt(now))}%`;
      } else {
        const p = this.posAt(now);
        this.needle.style.left = `${pct(p)}%`;
        this.readout.textContent = `POWER: ${Math.round(p * 100)}%`;
      }
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }
  stopLoop() { if (this.raf) cancelAnimationFrame(this.raf); this.raf = null; }
}
