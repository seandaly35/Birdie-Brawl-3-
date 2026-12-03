// Birdie Brawl — two-stage shot controls: SWING meter (power + timing) then LOCATION meter (accuracy).
// Everything here runs only on the shooter's device; only the final inputs are sent to the server.
import { METER, timingGrade, locGrade } from '/shared/physics.js';

const BACK_MS = { putter: 1500, chip: 1250, wedge: 1200 };     // backswing: 0 → 100 %
const SWEEP_MS = 700;           // needle speed on the way down: one full track per 700 ms
const MIN_TO_IMPACT = 420;      // never less than this between setting power and impact
const TRACK_MIN = -0.22;        // track shows a little "late" area past the impact line
const LOC_PERIOD = { driver: 1100, wood: 1150, iron: 1250, wedge: 1350, chip: 1400, putter: 1500 };
const LOC_LIE = { rough: 0.85, sand: 0.75, waste: 0.82, beach: 0.8, rock: 0.85 };

const pctOnTrack = (p) => ((p - TRACK_MIN) / (1 - TRACK_MIN)) * 100;
const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt !== undefined) e.textContent = txt; return e; };

const LABEL = {
  perfect: ['PERFECT!', 'p'], 'good-early': ['Good — a hair early', 'g'], 'good-late': ['Good — a hair late', 'g'],
  early: ['Too early — hooked!', 'b'], late: ['Too late — sliced!', 'b'],
};
const LOC_LABEL = {
  perfect: ['Dead center!', 'p'], 'good-left': ['A touch left', 'g'], 'good-right': ['A touch right', 'g'],
  left: ['Pulled way left!', 'b'], right: ['Pushed way right!', 'b'],
};

export class SwingMeter {
  constructor(root, { onShot, onStart, onCancel, sfx }) {
    this.root = root; this.onShot = onShot; this.onStart = onStart; this.onCancel = onCancel; this.sfx = sfx;
    this.state = 'hidden';
    this.build();
  }

  build() {
    const r = this.root;
    r.innerHTML = '';
    this.label = el('div', 'sw-label');
    this.help = el('div', 'sw-help');
    // power / timing meter
    const pm = el('div', 'sw-meter sw-power');
    pm.append(el('div', 'sw-cap', 'SWING'));
    const pt = el('div', 'sw-track');
    this.pFill = el('div', 'sw-fill');
    this.zGood = el('div', 'sw-zone good'); this.zPerf = el('div', 'sw-zone perfect');
    this.impact = el('div', 'sw-impact');
    this.pMark = el('div', 'sw-powermark');
    this.pNeedle = el('div', 'sw-needle');
    for (const t of [25, 50, 75, 100]) { const k = el('div', 'sw-tick' + (t === 100 ? ' end' : ''), t === 100 ? 'MAX' : `${t}`); k.style.left = `${pctOnTrack(t / 100)}%`; pt.appendChild(k); }
    pt.append(this.pFill, this.zGood, this.zPerf, this.impact, this.pMark, this.pNeedle);
    this.pct = el('div', 'sw-pct', '0%');
    pm.append(pt, this.pct);
    // location meter
    const lm = el('div', 'sw-meter sw-loc');
    lm.append(el('div', 'sw-cap', 'AIM'));
    const lt = el('div', 'sw-track loc');
    lt.append(el('div', 'sw-zone lgood'), el('div', 'sw-zone lperf'), el('div', 'sw-center'));
    lt.append(el('span', 'sw-side l', 'HOOK'), el('span', 'sw-side r', 'SLICE'));
    this.lNeedle = el('div', 'sw-needle loc');
    lt.appendChild(this.lNeedle);
    this.locBox = lm;
    this.locRes = el('div', 'sw-pct', '');
    lm.append(lt, this.locRes);
    const meters = el('div', 'sw-meters');
    meters.append(pm, lm);
    this.btn = el('button', 'sw-btn', 'SWING');
    this.btn.type = 'button';
    this.cancelBtn = el('button', 'sw-x', '✕'); this.cancelBtn.type = 'button'; this.cancelBtn.title = 'Cancel swing';
    const body = el('div', 'sw-body');
    body.append(meters, this.btn);
    r.append(this.label, body, this.help, this.cancelBtn);
    // perfect / good zone placement (fixed widths derived from the timing windows)
    const v = 1 / SWEEP_MS; // track per ms
    const zone = (node, ms) => { node.style.left = `${pctOnTrack(-ms * v)}%`; node.style.width = `${pctOnTrack(ms * v) - pctOnTrack(-ms * v)}%`; };
    zone(this.zGood, METER.GOOD_MS); zone(this.zPerf, METER.PERFECT_MS);
    this.impact.style.left = `${pctOnTrack(0)}%`;
    lt.querySelector('.lperf').style.cssText = `left:${50 - METER.LOC_PERFECT * 50}%;width:${METER.LOC_PERFECT * 100}%`;
    lt.querySelector('.lgood').style.cssText = `left:${50 - METER.LOC_GOOD * 50}%;width:${METER.LOC_GOOD * 100}%`;
    // input: the button, or anywhere on the panel
    const press = (e) => { if (e.target === this.cancelBtn) return; e.preventDefault(); e.stopPropagation(); this.press(e.timeStamp || performance.now()); };
    this.btn.addEventListener('pointerdown', press);
    r.addEventListener('pointerdown', (e) => { if (e.target !== this.btn && e.target !== this.cancelBtn) press(e); });
    this.cancelBtn.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); this.cancel(); });
  }

  get busy() { return this.state === 'back' || this.state === 'down' || this.state === 'loc'; }
  get visible() { return this.state !== 'hidden'; }

  // ready to aim + swing
  show(ctx) {
    this.ctx = ctx;
    this.state = 'aim';
    this.power = 0; this.timing = null; this.loc = null;
    this.root.classList.remove('hidden', 'perfect-flash');
    this.root.classList.toggle('putt', ctx.club === 'putter');
    this.locBox.classList.add('dim');
    this.pFill.style.width = '0'; this.pMark.style.display = 'none';
    this.pNeedle.style.left = `${pctOnTrack(0)}%`;
    this.lNeedle.style.left = '50%';
    this.pct.textContent = ctx.laser ? '🎯 Laser on' : '';
    this.locRes.textContent = '';
    this.btn.textContent = 'SWING';
    this.btn.disabled = false;
    this.label.innerHTML = ctx.club === 'putter' ? '👆 Tap or drag on the course to aim your putt' : '👆 Tap or drag on the course to aim';
    this.help.textContent = ctx.firstTime
      ? '1 SWING starts the backswing · 2 tap to set power · 3 tap when the needle hits the green line · 4 stop the AIM needle in the middle'
      : 'Space / tap SWING · ←/→ fine-tune aim';
    this.help.classList.toggle('first', !!ctx.firstTime);
    this.cancelBtn.classList.add('hidden');
    this.stopLoop();
  }
  hide() { this.state = 'hidden'; this.root.classList.add('hidden'); this.stopLoop(); }
  updateClub(club) { if (this.state === 'aim' && this.ctx) { this.ctx.club = club; this.root.classList.toggle('putt', club === 'putter'); } }

  previewPower(now = performance.now()) {
    if (this.state === 'back') return Math.min(1, (now - this.t0) / this.backMs());
    if (this.state === 'down' || this.state === 'loc' || this.state === 'sent') return this.power;
    return 1;
  }
  backMs() { return BACK_MS[this.ctx?.club] || 1100; }

  press(ts) {
    const now = ts || performance.now();
    if (this.state === 'aim') {
      this.state = 'back'; this.t0 = now;
      this.label.textContent = '⬆️ Tap to set your POWER';
      this.btn.textContent = 'POWER';
      this.cancelBtn.classList.remove('hidden');
      this.help.classList.remove('first');
      this.sfx?.tick(); this.onStart?.();
      this.loop();
    } else if (this.state === 'back') {
      this.lockPower(Math.min(1, (now - this.t0) / this.backMs()), now);
    } else if (this.state === 'down') {
      this.finishTiming(now - this.impactAt);
    } else if (this.state === 'loc') {
      this.finishLoc(this.locAt(now));
    }
  }

  lockPower(p, now) {
    this.power = Math.max(0.03, Math.min(1, p));
    this.state = 'down';
    // needle sweeps back from the power mark at constant speed; short pause on soft shots so there's time to react
    const travel = this.power * SWEEP_MS;
    this.downStart = now + Math.max(0, MIN_TO_IMPACT - travel);
    this.impactAt = this.downStart + travel;
    this.pMark.style.display = 'block'; this.pMark.style.left = `${pctOnTrack(this.power)}%`;
    this.pFill.style.width = `${pctOnTrack(this.power) - pctOnTrack(0)}%`;
    this.pct.textContent = `Power ${Math.round(this.power * 100)}%`;
    this.label.textContent = '🎯 Tap when the needle hits the GREEN line!';
    this.btn.textContent = 'HIT';
    this.cancelBtn.classList.add('hidden');
    this.sfx?.click();
  }

  finishTiming(ms) {
    this.timing = Math.max(-METER.MISS_MS, Math.min(METER.MISS_MS, Math.round(ms)));
    const g = timingGrade(this.timing);
    const [txt, cls] = LABEL[g];
    this.pct.innerHTML = `Power ${Math.round(this.power * 100)}% · <b class="q${cls}">${txt}</b>`;
    if (g === 'perfect') { this.sfx?.perfect?.(); this.flash(); } else this.sfx?.click();
    // stage 2: location meter
    this.state = 'loc';
    this.locStart = performance.now();
    this.locPeriod = (LOC_PERIOD[this.ctx.club] || 1250) * (LOC_LIE[this.ctx.lie] || 1);
    this.locBox.classList.remove('dim');
    this.label.textContent = '↔️ Stop the AIM needle in the middle!';
    this.btn.textContent = 'STOP';
  }
  locAt(now) { return -Math.cos((2 * Math.PI * (now - this.locStart)) / this.locPeriod); }

  finishLoc(x) {
    this.loc = Math.round(Math.max(-1, Math.min(1, x)) * 1000) / 1000;
    this.lNeedle.style.left = `${50 + this.loc * 50}%`;
    const lg = locGrade(this.loc);
    const [txt, cls] = LOC_LABEL[lg];
    this.locRes.innerHTML = `<b class="q${cls}">${this.ctx.laser ? '🎯 Laser: straight!' : txt}</b>`;
    const perfect = timingGrade(this.timing) === 'perfect' && lg === 'perfect';
    if (perfect) { this.label.textContent = '✨ PERFECT SWING! ✨'; this.root.classList.add('perfect-flash'); this.sfx?.perfectSwing?.(); }
    else { this.label.textContent = 'Shot away!'; lg === 'perfect' ? this.sfx?.perfect?.() : this.sfx?.click(); }
    this.state = 'sent';
    this.btn.disabled = true;
    this.stopLoop();
    this.onShot?.({ power: this.power, timing: this.timing, loc: this.loc, perfect });
  }

  cancel() {
    if (this.state !== 'back') return;
    this.stopLoop();
    this.onCancel?.();
    this.show(this.ctx);
  }
  flash() { this.root.classList.remove('perfect-pop'); void this.root.offsetWidth; this.root.classList.add('perfect-pop'); }

  loop() {
    this.stopLoop();
    const tick = () => {
      const now = performance.now();
      if (this.state === 'back') {
        const p = Math.min(1, (now - this.t0) / this.backMs());
        this.pNeedle.style.left = `${pctOnTrack(p)}%`;
        this.pFill.style.width = `${pctOnTrack(p) - pctOnTrack(0)}%`;
        this.pct.textContent = `${Math.round(p * 100)}%`;
        if (now - this.t0 > this.backMs() + 200) this.lockPower(1, now); // topped out
      } else if (this.state === 'down') {
        const pos = now < this.downStart ? this.power : this.power - (now - this.downStart) / SWEEP_MS;
        this.pNeedle.style.left = `${pctOnTrack(Math.max(TRACK_MIN, pos))}%`;
        if (now - this.impactAt > METER.MISS_MS) this.finishTiming(METER.MISS_MS); // never tapped: a big slice
      } else if (this.state === 'loc') {
        const x = this.locAt(now);
        this.lNeedle.style.left = `${50 + x * 50}%`;
        if (now - this.locStart > this.locPeriod * 4) { this.finishLoc(x); return; } // waited too long
      } else return;
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }
  stopLoop() { if (this.raf) cancelAnimationFrame(this.raf); this.raf = null; }
}
