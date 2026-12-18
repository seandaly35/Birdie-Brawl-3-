// Birdie Brawl — shot meters (private to the shooter).
// PRIVATE AIM → START SWING → ① DIRECTION meter (left ↔ right, tap in the green centre)
//                           → ② POWER meter (one needle, tap in the green PERFECT zone) → shot.
// Nothing here is sent to anyone until the final tap; other players only see "lining up…".
import { SWING, swingGrade, swingZones, swingEffect, AIMDIR, aimDirEffect, aimDirGrade, SPIN_LIMIT, clampSpin, CLUBS } from '/shared/physics.js';

// shot-shape buttons (labels mirror for left-handed golfers)
const SHAPE_TXT = {
  R: { straight: ['⬆', 'Straight', 'Flies straight down your line'], draw: ['↰', 'Draw', 'Starts right, curves right-to-left · lower, less spin, runs out'], fade: ['↱', 'Fade', 'Starts left, curves left-to-right · higher, more spin, lands softer'] },
  L: { straight: ['⬆', 'Straight', 'Flies straight down your line'], draw: ['↱', 'Draw', 'Starts left, curves left-to-right · lower, less spin, runs out'], fade: ['↰', 'Fade', 'Starts right, curves right-to-left · higher, more spin, lands softer'] },
};

const SWEEP_MS = { putter: 1700, chip: 1500, wedge: 1450, gap: 1450, lob: 1450 }; // power: one pass 0 → 115 %
const DEFAULT_SWEEP = 1400;
const DIR_MS = { putter: 1500, chip: 1350, wedge: 1350, gap: 1350, lob: 1350 };   // direction: one pass left → right
const DEFAULT_DIR = 1250;
const POWER_LEAD_MS = 180;                                     // tiny breath between the two meters
const pct = (v) => (v / SWING.MAX) * 100;
const dpct = (d) => ((d + 1) / 2) * 100;
const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt !== undefined) e.textContent = txt; return e; };
const RESULT = {
  perfect: ['PERFECT!', 'p'],
  great: ['GREAT!', 'g'],
  good: ['GOOD', 'g'],
  early: ['EARLY', 'c'],
  late: ['LATE', 'o'],
  poor: ['POOR', 'o'],
};
const DIR_TXT = {
  pure: ['🎯 PURE', 'p'],
  center: ['✓ On line', 'g'], 'slight-left': ['↖ Slightly left', 'g'], 'slight-right': ['↗ Slightly right', 'g'],
  'far-left': ['⬅ Pulled far left', 'o'], 'far-right': ['➡ Pushed far right', 'o'],
};

export class SwingMeter {
  constructor(root, { onShot, onStart, onCancel, onShape, onSpin, sfx }) {
    this.root = root; this.onShot = onShot; this.onStart = onStart; this.onCancel = onCancel; this.onShape = onShape; this.onSpin = onSpin; this.sfx = sfx;
    this.shape = 'straight'; this.hand = 'R'; this.spin = { back: 0, side: 0 };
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
      zone('center', -AIMDIR.CENTER, AIMDIR.CENTER, ''), zone('pure', -AIMDIR.PURE, AIMDIR.PURE, ''),
      zone('slight', AIMDIR.CENTER, AIMDIR.SLIGHT, 'RIGHT'), zone('far', AIMDIR.SLIGHT, 1, 'FAR ▶'),
    );
    this.dNeedle = el('div', 'sd-needle');
    dbar.append(this.dNeedle);
    dwrap.append(dbar);
    this.dWrap = dwrap;

    // ② power meter
    const bar = el('div', 'sw-bar');
    this.zCtrl = el('div', 'sw-z ctrl'); this.zGood = el('div', 'sw-z good'); this.zGreat = el('div', 'sw-z great'); this.zPerf = el('div', 'sw-z perf');
    this.zOver = el('div', 'sw-z over');
    this.zMiss = el('div', 'sw-z miss');
    this.zShot = el('div', 'sw-overshoot hidden'); // after the tap: how far past (or short of) the ideal point
    this.needle = el('div', 'sw-needle');
    this.ticks = el('div', 'sw-ticks');
    for (const t of [25, 50, 75, 100]) { const k = el('span', '', `${t}%`); k.style.left = `${pct(t / 100)}%`; this.ticks.appendChild(k); }
    this.ideal = el('div', 'sw-ideal');
    bar.append(this.zCtrl, this.zMiss, this.zGood, this.zGreat, this.zPerf, this.zOver, this.zShot, this.ideal, this.needle);
    this.bar = bar;
    this.pWrap = el('div', 'sp-wrap');
    this.legend = el('div', 'sw-legend');
    this.legend.innerHTML = '<span class="lc">EARLY</span><span class="lg">GOOD</span><span class="lgr">GREAT</span><span class="lp">PERFECT</span><span class="lo">OVERSWING</span>';
    this.feedback = el('div', 'sw-fb');
    this.pWrap.append(bar, this.ticks, this.legend);

    this.readout = el('div', 'sw-readout');
    this.btn = el('button', 'sw-go', 'START SWING'); this.btn.type = 'button';
    this.x = el('button', 'sw-x', '✕'); this.x.type = 'button'; this.x.title = 'Cancel';
    const col = el('div', 'sw-col');
    col.append(this.dWrap, this.pWrap);
    const row = el('div', 'sw-row');
    row.append(col, this.btn);
    // shot shape: straight (default) / draw / fade — chosen before each swing
    this.shapeRow = el('div', 'sw-shape');
    this.shapeBtns = {};
    for (const id of ['straight', 'draw', 'fade']) {
      const b = el('button', `shp shp-${id}`);
      b.type = 'button';
      b.onclick = (e) => { e.stopPropagation(); if (this.state !== 'aim') return; this.setShape(id); this.sfx?.click?.(); };
      this.shapeBtns[id] = b; this.shapeRow.appendChild(b);
    }
    // ball spin: back / top and side, dialled on a little ball before each swing (works on top of the shape)
    this.spinBtn = el('button', 'shp shp-spin'); this.spinBtn.type = 'button';
    this.spinBtn.onclick = (e) => { e.stopPropagation(); if (this.state !== 'aim') return; this.toggleSpin(); this.sfx?.click?.(); };
    this.shapeRow.appendChild(this.spinBtn);
    this.spinPop = el('div', 'spin-pop hidden');
    this.spinPop.innerHTML = `<div class="sp-head"><b>Ball spin</b><span class="sp-lim"></span></div>
      <div class="sp-body"><div class="sp-ball"><div class="sp-lbl t">TOP</div><div class="sp-lbl b">BACK</div><div class="sp-lbl l">◀</div><div class="sp-lbl r">▶</div><div class="sp-box"></div><div class="sp-dot"></div></div>
      <div class="sp-side"><div class="sp-read"></div><div class="sp-tip">Tap or drag on the ball. Low = backspin (stops, can spin back) · high = topspin (runs out) · left/right = sidespin (bends that way).</div><div class="sp-btns"><button type="button" class="sp-reset">Reset</button><button type="button" class="sp-done">Done</button></div></div></div>`;
    this.spinPop.addEventListener('pointerdown', (e) => e.stopPropagation());
    const ball = this.spinPop.querySelector('.sp-ball');
    const setFrom = (e) => { const r = ball.getBoundingClientRect(); const nx = ((e.clientX - r.left) / r.width) * 2 - 1, ny = ((e.clientY - r.top) / r.height) * 2 - 1; this.setSpin({ side: nx * 1.08, back: ny * 1.08 }); };
    let dragging = false;
    ball.addEventListener('pointerdown', (e) => { e.preventDefault(); dragging = true; try { ball.setPointerCapture(e.pointerId); } catch {} setFrom(e); });
    ball.addEventListener('pointermove', (e) => { if (dragging) setFrom(e); });
    ball.addEventListener('pointerup', () => { dragging = false; });
    ball.addEventListener('pointercancel', () => { dragging = false; });
    this.spinPop.querySelector('.sp-reset').onclick = (e) => { e.stopPropagation(); this.setSpin({ back: 0, side: 0 }); };
    this.spinPop.querySelector('.sp-done').onclick = (e) => { e.stopPropagation(); this.toggleSpin(false); };
    this.shapeHint = el('div', 'shp-hint');
    r.append(this.label, this.steps, this.shapeRow, this.spinPop, this.shapeHint, row, this.feedback, this.readout, this.x);
    this.renderShape(); this.renderSpin();
    const press = (e) => { e.preventDefault(); e.stopPropagation(); this.press(e.timeStamp || performance.now()); };
    this.btn.addEventListener('pointerdown', press);
    r.addEventListener('pointerdown', (e) => { if (e.target !== this.x && e.target !== this.btn && this.busy) press(e); });
    this.x.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); this.cancel(); });
  }

  get busy() { return this.state === 'dir' || this.state === 'swing'; }
  get visible() { return this.state !== 'hidden'; }

  // target = power needed to reach the spot you aimed at (positions the PERFECT zone)
  setTarget(t) {
    this.target = Math.max(this.ctx?.club === 'putter' ? 0.01 : 0.05, Math.min(1, t));
    const Z = swingZones(this.ctx?.club || 'iron'), T = this.target;
    const span = (node, a, b) => { a = Math.max(0, a); b = Math.min(SWING.MAX, b); node.style.left = `${pct(a)}%`; node.style.width = `${Math.max(0, pct(b) - pct(a))}%`; };
    span(this.zMiss, T - Z.miss, T + Z.miss); span(this.zGood, T - Z.good, T + Z.good); span(this.zGreat, T - Z.great, T + Z.great); span(this.zPerf, T - Z.perfect, T + Z.perfect);
    span(this.zCtrl, 0, T - Z.miss);
    span(this.zOver, T + Z.great, SWING.MAX); // past the ideal point: overswing territory
    this.ideal.style.left = `${pct(T)}%`;
  }

  setShape(id) { this.shape = id; this.renderShape(); this.onShape?.(id); }
  get club() { return this.ctx?.club || 'iron'; }
  setSpin(sp) { this.spin = clampSpin(this.club, sp); this.renderSpin(); this.onSpin?.(this.spin); }
  toggleSpin(open = this.spinPop.classList.contains('hidden')) { this.spinPop.classList.toggle('hidden', !open || this.club === 'putter'); this.renderSpin(); }
  renderSpin() {
    const sp = this.spin, Lm = SPIN_LIMIT[this.club] || SPIN_LIMIT.iron, pc = (v) => `${Math.round(Math.abs(v) * 100)}%`;
    const parts = [];
    if (sp.back > 0) parts.push(`Back ${pc(sp.back)}`); else if (sp.back < 0) parts.push(`Top ${pc(sp.back)}`);
    if (sp.side) parts.push(`${sp.side < 0 ? '◀' : '▶'} ${pc(sp.side)}`);
    this.spinBtn.innerHTML = `<i>🌀</i>${parts.length ? parts.join(' · ') : 'Spin'}`;
    this.spinBtn.classList.toggle('sel', parts.length > 0);
    this.spinBtn.title = 'Ball spin: backspin, topspin and sidespin';
    this.spinBtn.disabled = this.state && this.state !== 'aim' && this.state !== 'hidden';
    const P = this.spinPop;
    P.querySelector('.sp-lim').textContent = `${CLUBS[this.club]?.name || ''} max: back ${pc(Lm.back)} · top ${pc(Lm.top)} · side ${pc(Lm.side)}`;
    const box = P.querySelector('.sp-box'); // the club's allowed area on the ball
    box.style.left = `${50 - Lm.side * 50}%`; box.style.width = `${Lm.side * 100}%`; box.style.top = `${50 - Lm.top * 50}%`; box.style.height = `${(Lm.top + Lm.back) * 50}%`;
    const dot = P.querySelector('.sp-dot'); dot.style.left = `${50 + sp.side * 50}%`; dot.style.top = `${50 + sp.back * 50}%`;
    const what = [];
    if (sp.back > 0.6) what.push('big backspin: checks hard, can spin back on firm greens'); else if (sp.back > 0) what.push('backspin: higher flight, stops quicker');
    if (sp.back < -0.5) what.push('heavy topspin: low and runs a long way'); else if (sp.back < 0) what.push('topspin: lower, releases after landing');
    if (sp.side) what.push(`sidespin: bends ${sp.side < 0 ? 'left' : 'right'} off your line`);
    P.querySelector('.sp-read').innerHTML = `<b>${parts.length ? parts.join(' · ') : 'No spin'}</b><small>${what.join('; ') || 'Stock spin for this club'}. Pure contact gives you all of it; a mishit or a bad lie gives less.</small>`;
    this.root.classList.toggle('spun', parts.length > 0);
  }
  setHand(h) { this.hand = h === 'L' ? 'L' : 'R'; this.renderShape(); }
  renderShape() {
    const T = SHAPE_TXT[this.hand];
    for (const [id, b] of Object.entries(this.shapeBtns)) { b.innerHTML = `<i>${T[id][0]}</i>${T[id][1]}`; b.classList.toggle('sel', this.shape === id); b.title = T[id][2]; b.disabled = this.state && this.state !== 'aim' && this.state !== 'hidden'; }
    this.shapeHint.textContent = this.shape === 'straight' ? '' : `${T[this.shape][1].toUpperCase()}: ${T[this.shape][2]}`;
    this.root.classList.toggle('shaped', this.shape !== 'straight');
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
    if (ctx.hand) this.hand = ctx.hand;
    this.shape = 'straight'; this.renderShape(); this.onShape?.('straight'); // straight is the default for every shot
    this.spin = { back: 0, side: 0 }; this.spinPop.classList.add('hidden'); this.renderSpin(); this.onSpin?.(this.spin); // …and stock spin
    this.needle.style.left = '0%';
    this.zShot.classList.add('hidden'); this.feedback.innerHTML = ''; this.root.classList.remove('over-shake');
    this.dNeedle.style.left = '50%';
    this.dNeedle.className = 'sd-needle';
    this.label.textContent = ctx.club === 'putter' ? '👆 Tap the green where you want the putt to stop' : '👆 Tap the course where you want the ball to land';
    this.readout.innerHTML = ctx.firstTime ? '<span class="first">Then press START SWING: tap once for <b>direction</b> (dead centre = PURE), then once for <b>power</b> — stop the needle on the gold line. Late = OVERSWING.</span>' : (ctx.lieTxt || '');
    this.btn.textContent = 'START SWING';
    this.btn.disabled = false;
    this.x.classList.add('hidden');
  }
  hide() { this.state = 'hidden'; this.stopLoop(); this.root.classList.add('hidden'); }
  updateClub(club) { if (this.ctx) { this.ctx.club = club; this.root.classList.toggle('putt', club === 'putter'); this.setTarget(this.target); this.setSpin(this.spin); if (club === 'putter') this.toggleSpin(false); } }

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
      this.setStage('dir'); this.renderShape(); this.spinPop.classList.add('hidden'); this.renderSpin();
      this.root.classList.add('swinging');
      this.label.textContent = '① DIRECTION — tap in the centre (the bright PURE strip is perfect)';
      this.btn.textContent = 'TAP!';
      this.x.classList.remove('hidden');
      this.readout.textContent = '';
      this.sfx?.tick(); this.onStart?.();
      this.loop();
    } else if (this.state === 'dir') {
      // lock direction → ② power meter starts right away
      this.aimDir = Math.round(this.aimDirAt(now) * 1000) / 1000;
      const g = this.ctx?.laser ? 'pure' : aimDirGrade(this.aimDir);
      this.dirLocked = g;
      this.dNeedle.style.left = `${dpct(this.aimDir)}%`;
      this.dNeedle.className = `sd-needle locked ${g === 'pure' || g === 'center' ? 'ok' : g.startsWith('slight') ? 'meh' : 'bad'}`;
      g === 'pure' ? this.sfx?.perfect?.() : this.sfx?.tick();
      this.state = 'swing'; this.t0 = now + POWER_LEAD_MS;
      this.setStage('power');
      this.label.innerHTML = `② POWER — stop it on the gold line! <span class="sd-res r${DIR_TXT[g][1]}">${DIR_TXT[g][0]}</span>`;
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
    const club = this.ctx?.club || 'iron';
    const g = swingGrade(this.pos, this.target, club);
    const fx = swingEffect(club, this.pos, this.target, dir, 'fairway', { pure: this.dirLocked === 'pure' });
    const [txt, cls] = fx.pp ? ['PERFECT PERFECT!', 'p'] : RESULT[g];
    // show on the bar exactly how far from the ideal point the needle stopped
    const a = Math.min(this.pos, this.target), b = Math.max(this.pos, this.target);
    this.zShot.style.left = `${pct(a)}%`; this.zShot.style.width = `${Math.max(0.6, pct(b) - pct(a))}%`;
    this.zShot.className = `sw-overshoot ${this.pos > this.target ? 'late' : 'early'}${g === 'perfect' ? ' ok' : ''}`;
    const fb = [];
    if (fx.flags.includes('overswing')) fb.push(['OVERSWING!', 'o']);
    if (fx.flags.includes('poor')) fb.push(['POOR CONTACT', 'o']);
    if (fx.flags.includes('accuracy')) fb.push([`LOST ACCURACY · ${dir < 0 ? 'hook ↖' : 'slice ↗'}`, 'o']);
    if (fx.flags.includes('short') && !fx.flags.includes('poor')) fb.push(['EARLY — short of the target', 'c']);
    else if (fx.flags.includes('short')) fb.push(['came up well short', 'c']);
    this.feedback.innerHTML = fb.map(([t, c]) => `<span class="fb r${c}">${t}</span>`).join('');
    if (fx.flags.includes('overswing')) { this.root.classList.remove('over-shake'); void this.root.offsetWidth; this.root.classList.add('over-shake'); }
    this.state = 'sent';
    this.setStage('done');
    this.root.classList.remove('swinging');
    this.btn.disabled = true;
    this.x.classList.add('hidden');
    const dg = this.dirLocked || 'pure';
    this.label.innerHTML = `<b class="r${cls}">${g === 'perfect' ? '✨ ' : ''}${txt}${g === 'perfect' ? ' ✨' : ''}</b>`;
    const ms = Math.round(((this.pos - this.target) / SWING.MAX) * this.sweepMs());
    this.readout.innerHTML = `POWER: <b>${Math.round(this.pos * 100)}%</b> (ideal ${Math.round(this.target * 100)}% · ${ms === 0 ? 'spot on' : `${Math.abs(ms)} ms ${ms < 0 ? 'early' : 'late'}`}) · ${DIR_TXT[dg][0]}`;
    if (g === 'perfect') { this.root.classList.add('perfect'); this.sfx?.perfectSwing?.(); }
    else if (g === 'great') this.sfx?.perfect?.();
    else this.sfx?.click();
    this.onShot?.({ pos: this.pos, target: this.target, dir, grade: g, pp: fx.pp, aimDir: this.aimDir, dirGrade: dg, shape: this.ctx?.club === 'putter' ? 'straight' : this.shape, spin: this.ctx?.club === 'putter' ? { back: 0, side: 0 } : clampSpin(this.club, this.spin) });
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
