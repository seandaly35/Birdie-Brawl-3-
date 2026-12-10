// A simulated human golfer for balancing: picks a club and a target like the client does, then taps
// both meters with human timing error (Gaussian, in milliseconds) and lets the physics play it out.
// Works against any version of shared/physics.js + courses.js (pass the modules in), so the same
// golfer can play the game before and after a physics change.
export function makeGolfer(P, { powerMs = 38, dirMs = 45, readErrDeg = 1.5, windErr = 0.35, wind = true, seed = 1, isNew = true } = {}) {
  const rng = P.mulberry32(seed), gauss = () => P.gauss(rng);
  const SWEEP = { putter: 1700, chip: 1500, wedge: 1450 }, DIRT = { putter: 1500, chip: 1350, wedge: 1350 };
  const stats = { shots: 0, perfect: 0, pp: 0, poor: 0, over: 0, grades: {} };
  // full-swing carry along a line (what the client's aim guide shows)
  const full = (h, b, club, ang, isTee, plugged) => {
    const L = P.predictLanding(h, b, club, ang, 1, { t0: 0, isTee, plugged, calm: isNew });
    return Math.max(1, Math.hypot(L.x - b.x, L.y - b.y));
  };
  function chooseShot(h, b, isTee, plugged) {
    const surf = P.surfaceAt(h, b.x, b.y), dPin = Math.hypot(h.pin.x - b.x, h.pin.y - b.y), aPin = Math.atan2(h.pin.y - b.y, h.pin.x - b.x);
    if (P.SURF[surf]?.green || (dPin < 14 && ['fairway', 'fringe'].includes(surf))) {
      // read the putt: the best straight-line aim & distance (a good read), then misread a little
      // a good read: of all the lines & paces that drop, pick the middle of the hole at a pace that
      // would finish a little past (a golfer's "dying" speed), not the edge
      let best = null; const holed = [];
      for (let da = -0.5; da <= 0.5001; da += 0.02) for (const k of [0.8, 0.9, 1, 1.08, 1.16, 1.25, 1.4, 1.6]) {
        const ang = aPin + da, pw = Math.min(1, Math.max(0.006, P.puttPowerFor(h, b, ang, dPin * k)));
        const r = P.simulateShot(h, b, { club: 'putter', angle: ang, power: pw }, { noError: true, rng });
        if (r.result === 'holed') holed.push({ da, k, ang, pw });
        const d = r.result === 'holed' ? -1 : Math.hypot(h.pin.x - r.end.x, h.pin.y - r.end.y);
        if (!best || d < best.d) best = { d, ang, pw };
      }
      if (holed.length) {
        const ks = holed.filter((o) => o.k >= 1.08 && o.k <= 1.25), pool = ks.length ? ks : holed;
        const mid = pool.reduce((a, o) => a + o.da, 0) / pool.length;
        best = pool.reduce((a, o) => (Math.abs(o.da - mid) + Math.abs(o.k - 1.16) * 0.2 < Math.abs(a.da - mid) + Math.abs(a.k - 1.16) * 0.2 ? o : a));
      }
      return { club: 'putter', angle: best.ang, target: best.pw };
    }
    // full shots: the shortest club that reaches; otherwise the longest club straight down the hole
    let pick = null, target = 1, aim = aPin;
    for (const id of ['chip', 'wedge', 'iron', 'wood', 'driver']) {
      if (id === 'driver' && !isTee) continue;
      const f = full(h, b, id, aPin, isTee, plugged);
      // a full iron that lands just short and runs on beats a hot, partial 3-wood
      if (f >= dPin * (id === 'iron' ? 0.92 : 0.97)) { pick = id; target = Math.min(1, dPin / f); break; }
    }
    if (!pick) { // lay up / advance along the centre line
      pick = isTee ? 'driver' : 'wood';
      const f = full(h, b, pick, aPin, isTee, plugged);
      const pts = (h.center || []).map(([x, y]) => ({ x, y })).filter((p) => Math.hypot(p.x - h.pin.x, p.y - h.pin.y) < dPin - 20);
      let tgt = null;
      for (const p of pts) { const d = Math.hypot(p.x - b.x, p.y - b.y); if (d <= f * 0.98 && (!tgt || d > tgt.d)) tgt = { ...p, d }; }
      if (tgt) { aim = Math.atan2(tgt.y - b.y, tgt.x - b.x); target = Math.min(1, tgt.d / f); }
    }
    // allow for the wind the way a golfer does: by eye, roughly right (old aim guides already included it)
    if (isNew && wind) {
      const f = full(h, b, pick, aim, isTee, plugged), wantX = b.x + Math.cos(aim) * f * target, wantY = b.y + Math.sin(aim) * f * target;
      const W = P.predictLanding(h, b, pick, aim, target, { t0: 0, isTee, plugged });
      const k = 1 + gauss() * windErr, ex = (W.x - wantX) * k, ey = (W.y - wantY) * k;
      const nx = wantX - ex, ny = wantY - ey, nd = Math.hypot(nx - b.x, ny - b.y);
      aim = Math.atan2(ny - b.y, nx - b.x); target = Math.min(1, nd / f);
    }
    return { club: pick, angle: aim, target };
  }
  function swing(club, target) {
    const sweep = SWEEP[club] || 1400, dT = DIRT[club] || 1250;
    const off = (gauss() * powerMs / sweep) * 1.15;
    const pos = Math.max(0.004, Math.min(1.15, target + off));
    const aimDir = Math.max(-1, Math.min(1, (gauss() * dirMs / dT) * 2));
    return { pos, aimDir, dir: off > 0 ? 1 : (rng() < 0.5 ? 1 : -1) };
  }
  // play one shot exactly the way the server would
  function shot(h, ball, isTee, t0 = 0) {
    const c = chooseShot(h, ball, isTee, ball.plugged);
    const sw = swing(c.club, c.target);
    const angle = c.angle + (c.club === 'putter' ? (gauss() * readErrDeg * Math.PI) / 180 : 0);
    const opts = { t0, rng, isTee, plugged: !!ball.plugged };
    let power;
    if (isNew) {
      const lie = P.lieInfo(h, ball, angle, { isTee, plugged: opts.plugged }); opts.lieInfo = lie;
      const ad = P.aimDirEffect(c.club, sw.aimDir);
      const m = P.swingEffect(c.club, sw.pos, c.target, sw.dir, P.lieEffect(lie, c.club), { pure: ad.grade === 'pure' });
      Object.assign(opts, { angleDeg: m.angleDeg + ad.angleDeg, curve: m.curve, rollMult: m.rollMult, spinMult: m.spin, scatter: m.scatter });
      power = Math.min(1, m.power);
      stats.grades[m.grade] = (stats.grades[m.grade] || 0) + 1; if (m.grade === 'perfect') stats.perfect++; if (m.pp) stats.pp++; if (m.grade === 'poor') stats.poor++; if (m.flags.includes('overswing')) stats.over++;
    } else {
      const m = P.swingEffect(c.club, sw.pos, c.target, sw.dir, P.surfaceAt(h, ball.x, ball.y));
      const ad = P.aimDirEffect(c.club, sw.aimDir);
      Object.assign(opts, { noError: true, angleDeg: m.angleDeg + ad.angleDeg, curve: m.curve, rollMult: m.rollMult, spinMult: { perfect: 1.1, good: 1, controlled: 1.05, overswing: 0.75 }[m.grade] || 1 });
      power = Math.min(1, m.power); opts.distMult = m.power > 1 ? m.power : 1;
      stats.grades[m.grade] = (stats.grades[m.grade] || 0) + 1; if (m.grade === 'perfect') stats.perfect++; if (m.grade === 'overswing') stats.over++;
    }
    stats.shots++;
    return { sim: P.simulateShot(h, ball, { club: c.club, angle, power }, opts), club: c.club };
  }
  function playHole(h, cap = 10) {
    let ball = { ...h.tee, plugged: false }, n = 0, putts = 0, fairway = null, gir = false, holed = false;
    const par = h.par;
    while (n < cap) {
      const isTee = n === 0, { sim, club } = shot(h, ball, isTee, n * 20);
      n++; if (club === 'putter') putts++;
      if (sim.result === 'holed') { holed = true; break; }
      if (sim.result === 'water' || sim.result === 'oob') { n++; continue; }
      ball = { x: sim.end.x, y: sim.end.y, plugged: !!sim.plugged };
      const s = P.surfaceAt(h, ball.x, ball.y);
      if (isTee && par >= 4) fairway = s === 'fairway';
      if (n <= par - 2 && P.SURF[s]?.green) gir = true;
    }
    return { strokes: holed ? n : cap + 1, putts, fairway, gir };
  }
  return { playHole, stats };
}
