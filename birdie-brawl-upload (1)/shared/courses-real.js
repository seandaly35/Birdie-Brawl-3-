// Birdie Brawl — hand-authored layouts based on real championship courses.
// Each hole is written as a compact description (see shared/real/*.js) taken from published
// scorecards and hole-by-hole guides: par & yardage, the shape of the hole (legs & dogleg turns),
// fairway widths, bunkers / water / sea / out of bounds placed by yardage and side, green size,
// shape, slope and tiers, greenside bunkers by clock position, trees and landmarks.
// This file turns that description into the game's normal hole geometry, so physics, wind,
// greens, galleries and every game mode work exactly as on the other courses.
//
// Conventions in the descriptions: distances in yards from the tee along the line of play;
// `off` = yards right (+) / left (−) of the centre line; dogleg turn in degrees (+ right / − left);
// green clock angles are relative to the approach: 0 short, 90 right, 180 long, 270 left.
import { surfaceAt, reliefGrad, inShape } from './physics.js';

const D2R = Math.PI / 180;
const r1 = (v) => Math.round(v * 10) / 10;
const r2 = (v) => Math.round(v * 100) / 100;

// ---------- centre line ----------
function centreLine(legs, yds) {
  const sum = legs.reduce((a, l) => a + l[0], 0), k = yds / sum;
  // corner points, then round each corner with a short curve so doglegs look natural
  const pts = [{ x: 0, y: 0 }];
  let hd = -Math.PI / 2;
  for (const [len, turn = 0] of legs) { hd += turn * D2R; const p = pts[pts.length - 1]; pts.push({ x: p.x + Math.cos(hd) * len * k, y: p.y + Math.sin(hd) * len * k }); }
  const out = [];
  const N = 6;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    for (let j = 0; j < N; j++) { const t = j / N; out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }); }
  }
  out.push(pts[pts.length - 1]);
  // light smoothing (keeps ends fixed)
  for (let pass = 0; pass < 3; pass++) for (let i = 1; i < out.length - 1; i++) { out[i].x = (out[i - 1].x + out[i].x * 2 + out[i + 1].x) / 4; out[i].y = (out[i - 1].y + out[i].y * 2 + out[i + 1].y) / 4; }
  // re-scale so the measured length matches the scorecard exactly
  let L = 0; for (let i = 1; i < out.length; i++) L += Math.hypot(out[i].x - out[i - 1].x, out[i].y - out[i - 1].y);
  const s = yds / L;
  for (const p of out) { p.x *= s; p.y *= s; }
  let acc = 0; out[0].d = 0;
  for (let i = 1; i < out.length; i++) { acc += Math.hypot(out[i].x - out[i - 1].x, out[i].y - out[i - 1].y); out[i].d = acc; }
  return out;
}
function at(C, d) {
  const L = C[C.length - 1].d;
  if (d < 0 || d > L) { // beyond the tee or the green: carry straight on along the end tangent
    const e = at(C, d < 0 ? 0 : L), k = d < 0 ? d : d - L;
    return { ...e, x: e.x + e.tx * k, y: e.y + e.ty * k };
  }
  for (let i = 1; i < C.length; i++) if (C[i].d >= d || i === C.length - 1) {
    const a = C[i - 1], b = C[i], t = Math.min(1, (d - a.d) / (b.d - a.d || 1)), dx = b.x - a.x, dy = b.y - a.y, l = Math.hypot(dx, dy) || 1;
    return { x: a.x + dx * t, y: a.y + dy * t, tx: dx / l, ty: dy / l, nx: -dy / l, ny: dx / l };
  }
}
// point at distance d along the line, `off` yards to the right (+) or left (−)
const P = (C, d, off = 0) => { const p = at(C, d); return { x: p.x + p.nx * off, y: p.y + p.ny * off, p }; };
// (nx, ny) is the unit normal pointing to the RIGHT of the direction of play.

function band(C, from, to, offA, offB, step = 8) { // polygon between two offsets along the line
  const L = [], Rr = [];
  for (let d = from; d <= to + 0.01; d += step) { const a = P(C, Math.min(d, to), offA), b = P(C, Math.min(d, to), offB); L.push([r1(a.x), r1(a.y)]); Rr.unshift([r1(b.x), r1(b.y)]); }
  return [...L, ...Rr];
}

// open water beyond a coastline that runs alongside the hole: past the ends of the hole the coast
// carries straight on; where the sea only covers part of the hole the coast swings away.
function seaPoly(C, from, to, off, total) {
  const sg = Math.sign(off), L = C[C.length - 1].d, coast = [];
  for (let d = Math.max(0, from); d <= Math.min(L, to) + 0.01; d += 6) { const q = P(C, Math.min(d, to), off); coast.push({ x: q.x, y: q.y, nx: q.p.nx, ny: q.p.ny }); }
  const a = at(C, Math.max(0, from)), z = at(C, Math.min(L, to));
  const head = from <= 5 ? { x: coast[0].x - a.tx * 200, y: coast[0].y - a.ty * 200, nx: a.nx, ny: a.ny } : (() => { const q = P(C, Math.max(0, from - 25), off + 90 * sg); return { x: q.x, y: q.y, nx: a.nx, ny: a.ny }; })();
  const tail = to >= total - 5 ? { x: coast[coast.length - 1].x + z.tx * 200, y: coast[coast.length - 1].y + z.ty * 200, nx: z.nx, ny: z.ny } : (() => { const q = P(C, Math.min(L, to) + 25, off + 90 * sg); return { x: q.x, y: q.y, nx: z.nx, ny: z.ny }; })();
  const line = [head, ...coast, tail];
  const out = line.map((p) => [r1(p.x), r1(p.y)]);
  for (let i = line.length - 1; i >= 0; i--) { const p = line[i]; out.push([r1(p.x + p.nx * 320 * sg), r1(p.y + p.ny * 320 * sg)]); }
  return out;
}

// a lake beside the hole with natural, rounded ends and a wobbly shoreline
function lakePoly(C, from, to, off, wd, seed) {
  const sg = Math.sign(off), inner = [], outer = [], n = Math.max(6, Math.round((to - from) / 7));
  for (let i = 0; i <= n; i++) {
    const t = i / n, d = from + (to - from) * t, taper = Math.pow(Math.sin(Math.PI * Math.min(1, Math.max(0, t * 0.92 + 0.04))), 0.45);
    const wob = Math.sin(d / 23 + seed) * 2.5 + Math.sin(d / 9 + seed * 2) * 1.2;
    const a = P(C, d, off + sg * (wd * 0.5 * (1 - taper) + Math.max(0, wob * 0.6)));
    const b = P(C, d, off + sg * (wd - wd * 0.5 * (1 - taper) + wob));
    inner.push([r1(a.x), r1(a.y)]); outer.unshift([r1(b.x), r1(b.y)]);
  }
  return [...inner, ...outer];
}

// ---------- green contours from the description ----------
function greenRelief(G, g, approachAng) {
  // tilt: the direction the green falls toward, relative to the approach (0 = toward the player)
  const [dir = 0, mag = 1.1] = g.tilt || [];
  const fall = approachAng + Math.PI - dir * D2R; // world direction of "downhill"
  const rel = { x: r1(G.x), y: r1(G.y), rx: r1(G.rx), ry: r1(G.ry), rot: r2(G.rot), t: [r2(Math.cos(fall) * mag), r2(Math.sin(fall) * mag)], f: [] };
  const fx = Math.cos(approachAng), fy = Math.sin(approachAng); // into the green
  for (let i = 0; i < (g.tiers || 0); i++) { // tiers stacked from front to back, rising away from the player
    const k = (i + 1) / ((g.tiers || 0) + 1) - 0.5;
    rel.f.push(['t', r1(G.x + fx * G.ry * k * 1.4), r1(G.y + fy * G.ry * k * 1.4), 1.6, 0, r2(g.tierH || 6), r2(approachAng)]);
  }
  if (g.crown) rel.f.push(['b', r1(G.x), r1(G.y), r2(Math.min(G.rx, G.ry) * 0.7), 0, r2(g.crown), 0]); // turtle-back (Pinehurst)
  if (g.ridge) rel.f.push(['r', r1(G.x), r1(G.y), 2.2, r2(Math.max(G.rx, G.ry)), r2(g.ridge), r2(approachAng + Math.PI / 2 + (g.ridgeRot || 0) * D2R)]);
  return rel;
}

// ---------- build one hole ----------
// keep the steepest putting slope within the course's limit (so every pin stays puttable)
function capRelief(rel, G, max) {
  let mx = 0; const c = Math.cos(G.rot), sn = Math.sin(G.rot);
  for (let u = -0.85; u <= 0.85; u += 0.1) for (let v = -0.85; v <= 0.85; v += 0.1) {
    if (u * u + v * v > 0.72) continue;
    const lx = u * G.rx, ly = v * G.ry, gr = reliefGrad(rel, G.x + lx * c - ly * sn, G.y + lx * sn + ly * c); mx = Math.max(mx, Math.hypot(gr.gx, gr.gy));
  }
  if (mx > max) { const k = max / mx; rel.t = rel.t.map((v) => r2(v * k)); rel.f = rel.f.map((f) => [f[0], f[1], f[2], f[3], f[4], r2(f[5] * k), f[6]]); }
}

export function buildRealHole(course, spec, idx, K) {
  const C = centreLine(spec.legs || [[spec.yds, 0]], spec.yds);
  const total = C[C.length - 1].d;
  const end = at(C, total);
  const appr = Math.atan2(end.ty, end.tx);
  const g = spec.g || {};
  const S = [], late = [], top = [], trees = [], walls = [], scenery = [], slopes = [];
  const T = (v, dflt) => (v === undefined ? dflt : v < 0 ? total + v : v);
  const fwDefault = spec.par === 3 ? [] : [[spec.par === 5 ? 40 : 30, total - 28, course.fw || 32]];

  // fairways (several segments allowed: split fairways, cross-hazards, shared fairways)
  for (const [a, b, w, off = 0] of spec.fw || fwDefault) {
    const pts = [];
    for (let d = a; d <= b + 0.01; d += 12) { const q = P(C, Math.min(d, b), off); pts.push([r1(q.x), r1(q.y), r1(w)]); }
    S.push({ s: 'fairway', g: 'path', pts });
  }
  // a short-grass approach / apron in front of the green
  if (spec.par > 3 || g.apron) { const q = P(C, total - (g.d || 14) - 6); S.push({ s: 'fairway', g: 'ellipse', x: r1(q.x), y: r1(q.y), rx: r1((g.w || 16) * 0.75), ry: r1(10), rot: r2(appr + Math.PI / 2) }); }
  // waste / pine straw / native areas (bands beside the hole)
  for (const z of [...(spec.waste || []), ...(spec.noDefaults || spec.par === 3 ? [] : course.waste || [])]) S.push({ s: z.s || 'waste', g: 'poly', pts: band(C, T(z.from, 20), T(z.to, total - 25), z.off, z.off + (z.w || 20) * Math.sign(z.off || 1)) });

  // fairway bunkers: [d, off, length, width, extraRotDeg, kind]
  for (const [d, off, len, wid, rot = 0, kind = 'sand'] of spec.fb || []) {
    const q = P(C, d, off), ang = Math.atan2(q.p.ty, q.p.tx);
    S.push(kind === 'pot' ? { s: 'pot', g: 'circle', x: r1(q.x), y: r1(q.y), r: r1(len / 2) } : { s: kind, g: 'ellipse', x: r1(q.x), y: r1(q.y), rx: r1(len / 2), ry: r1(wid / 2), rot: r2(ang + rot * D2R) });
  }

  // water, sea, out of bounds
  for (const w of spec.w || []) {
    if (w.k === 'creek') { // crossing burn / creek / barranca, optionally diagonal
      const q = P(C, w.d), ang = Math.atan2(q.p.ty, q.p.tx) + Math.PI / 2 + (w.ang || 0) * D2R, span = w.span || 70, pts = [];
      for (let u = -span; u <= span; u += 6) pts.push([r1(q.x + Math.cos(ang) * u + Math.cos(ang - Math.PI / 2) * Math.sin(u / 9) * (w.wig ?? 1.5)), r1(q.y + Math.sin(ang) * u + Math.sin(ang - Math.PI / 2) * Math.sin(u / 9) * (w.wig ?? 1.5)), w.wd || 5]);
      late.push({ s: w.dry ? 'waste' : 'water', g: 'path', pts, kind: w.dry ? 'barranca' : 'creek' });
    } else if (w.k === 'pond') {
      const q = P(C, w.d, w.off || 0), ang = Math.atan2(q.p.ty, q.p.tx);
      late.push({ s: 'water', g: 'ellipse', x: r1(q.x), y: r1(q.y), rx: r1(w.rx), ry: r1(w.ry), rot: r2(ang + (w.rot || 0) * D2R), kind: w.kind || 'lake' });
    } else if (w.k === 'side') { w.from = T(w.from, 0); w.to = T(w.to, total); // lake / creek running alongside the hole
      late.push({ s: 'water', g: 'poly', pts: w.kind === 'creek' ? band(C, w.from, w.to, w.off, w.off + (w.wd || 30) * Math.sign(w.off)) : lakePoly(C, w.from, w.to, w.off, w.wd || 30, idx), kind: w.kind || 'lake' });
    } else if (w.k === 'sea') { // ocean beyond a cliff / sea wall along one side
      const far = (w.off || 30) + 260 * Math.sign(w.off); w.from = T(w.from, -20); w.to = T(w.to, total + 40);
      S.push({ s: 'rock', g: 'poly', pts: band(C, w.from, w.to, w.off, w.off + 3 * Math.sign(w.off), 6), kind: 'cliff' });
      late.push({ s: 'water', g: 'poly', pts: seaPoly(C, w.from, w.to, w.off + 3 * Math.sign(w.off), total), kind: 'sea', side: Math.sign(w.off) });
      if (w.beach) late.push({ s: 'beach', g: 'poly', pts: band(C, w.from, w.to, w.off + 3 * Math.sign(w.off), w.off + 9 * Math.sign(w.off), 6) });
    } else if (w.k === 'island') { // water all around the green (17th at the stadium course)
      late.push({ s: 'water', g: 'ellipse', x: r1(end.x), y: r1(end.y), rx: r1(w.r || 55), ry: r1(w.r2 || w.r || 48), rot: 0, kind: 'lake' });
      top.push({ s: 'rough', g: 'ellipse', x: r1(end.x), y: r1(end.y), rx: r1((g.w || 16) / 2 + 4), ry: r1((g.d || 14) / 2 + 4), rot: r2(appr + Math.PI / 2 + (g.rot || 0) * D2R), kind: 'bulkhead' });
      if (w.walk !== undefined) { // the walkway off the back of the island
        const a = appr + Math.PI - (180 - w.walk) * D2R, r0 = Math.max(g.w || 16, g.d || 14) / 2 + 2, pts = [];
        for (let u = r0; u <= (w.r || 55) + 6; u += 4) pts.push([r1(end.x + Math.cos(a) * u), r1(end.y + Math.sin(a) * u), 4]);
        top.push({ s: 'rough', g: 'path', pts, kind: 'walkway' });
      }
    } else if (w.k === 'cove') { // ocean inlet crossing the line (e.g. the chasm on Pebble's 8th)
      const q = P(C, w.d, w.off || 0), ang = Math.atan2(q.p.ty, q.p.tx);
      late.push({ s: 'water', g: 'ellipse', x: r1(q.x), y: r1(q.y), rx: r1(w.rx), ry: r1(w.ry), rot: r2(ang + (w.rot || 0) * D2R), kind: 'sea' });
      S.push({ s: 'rock', g: 'ellipse', x: r1(q.x), y: r1(q.y), rx: r1(w.rx + 3), ry: r1(w.ry + 3), rot: r2(ang + (w.rot || 0) * D2R), kind: 'cliff' });
    }
  }
  for (const o of spec.oob || []) late.push({ s: 'oob', g: 'poly', pts: band(C, T(o.from, -20), T(o.to, total + 30), o.off, o.off + 120 * Math.sign(o.off)), kind: o.kind || 'oob' });

  // ---- green complex ----
  const gc = P(C, total + (g.off?.[0] || 0), g.off?.[1] || 0);
  const G = { x: gc.x, y: gc.y, rx: (g.w || 16) / 2, ry: (g.d || 14) / 2, rot: appr + Math.PI / 2 + (g.rot || 0) * D2R };
  const ell = (s, ex = 0, extra = {}) => ({ s, g: 'ellipse', x: r1(G.x), y: r1(G.y), rx: r1(G.rx + ex), ry: r1(G.ry + ex), rot: r2(G.rot), ...extra });
  S.push(ell('rough', 9));
  top.push(ell('fringe', 3));
  // greenside bunkers by clock position: [angleDeg, distance from centre, length, width, kind]
  for (const [ang, dist, len, wid, kind = 'sand'] of g.b || []) {
    const a = appr + Math.PI - ang * D2R; // 0 = short (toward the player), 90 = right
    const x = G.x + Math.cos(a) * dist, y = G.y + Math.sin(a) * dist;
    top.push(kind === 'pot' ? { s: 'pot', g: 'circle', x: r1(x), y: r1(y), r: r1(len / 2) } : { s: kind, g: 'ellipse', x: r1(x), y: r1(y), rx: r1(len / 2), ry: r1(wid / 2), rot: r2(a + Math.PI / 2) });
  }
  // putting surface (a few shapes: oval, hourglass, kidney, double green)
  const greens = [];
  const side = (k) => ({ x: Math.cos(G.rot) * k, y: Math.sin(G.rot) * k }); // + = right of the approach
  let own = null;
  if (g.double) { // St Andrews-style double green: our half plus the partner hole's half
    // g.double = the side the partner hole's half lies on (+1 right, -1 left)
    const o = side(-g.double * G.rx * 0.5), q = side(g.double * G.rx * 0.5);
    greens.push({ x: G.x + o.x, y: G.y + o.y, rx: G.rx * 0.56, ry: G.ry, rot: G.rot }, { x: G.x + q.x, y: G.y + q.y, rx: G.rx * 0.56, ry: G.ry, rot: G.rot });
    own = greens[0];
    // the partner hole's flag on the other half
    scenery.push({ kind: 'flag', x: r1(greens[1].x), y: r1(greens[1].y), color: g.partnerColor || '#d33', label: String(g.double2 || ''), rot: 0 });
  } else if (g.shape === 'hourglass') { for (const k of [-0.42, 0.42]) greens.push({ x: G.x + Math.cos(G.rot) * G.rx * k, y: G.y + Math.sin(G.rot) * G.rx * k, rx: G.rx * 0.6, ry: G.ry, rot: G.rot }); }
  else if (g.shape === 'kidney') { for (const k of [-0.35, 0.35]) greens.push({ x: G.x + Math.cos(G.rot) * G.rx * k - Math.cos(appr) * G.ry * 0.15, y: G.y + Math.sin(G.rot) * G.rx * k - Math.sin(appr) * G.ry * 0.15, rx: G.rx * 0.66, ry: G.ry * 0.85, rot: G.rot + k }); }
  else if (!g.double) greens.push({ ...G });
  for (const q of greens) top.push({ s: 'green', g: 'ellipse', x: r1(q.x), y: r1(q.y), rx: r1(q.rx), ry: r1(q.ry), rot: r2(q.rot), green: true });
  // bunkers set INTO the putting surface (e.g. Riviera's 6th): drawn over the green
  for (const [ang, dist, len, wid] of g.inner || []) {
    const a = appr + Math.PI - ang * D2R, x = G.x + Math.cos(a) * dist, y = G.y + Math.sin(a) * dist;
    top.push({ s: 'sand', g: 'ellipse', x: r1(x), y: r1(y), rx: r1(len / 2), ry: r1(wid / 2), rot: r2(a + Math.PI / 2), kind: 'inner' });
  }

  for (const b of g.behind || []) {
    const fx = Math.cos(appr), fy = Math.sin(appr), rx = Math.cos(appr + Math.PI / 2), ry = Math.sin(appr + Math.PI / 2);
    const cx = G.x + fx * b.back + rx * (b.side || 0), cy = G.y + fy * b.back + ry * (b.side || 0), a = appr + Math.PI / 2 + (b.rot || 0) * D2R;
    const ux = Math.cos(a), uy = Math.sin(a), vx = -uy, vy = ux, L = b.len / 2, Wd = (b.w || 5) / 2;
    const poly = [[-L, -Wd], [L, -Wd], [L, Wd], [-L, Wd]].map(([u, v]) => [r1(cx + ux * u + vx * v), r1(cy + uy * u + vy * v)]);
    late.push({ s: b.s || 'road', g: 'poly', pts: poly, kind: b.s || 'road' });
    if (b.wall) walls.push({ x1: r1(cx + ux * -L + vx * (Wd + 1) * b.wall), y1: r1(cy + uy * -L + vy * (Wd + 1) * b.wall), x2: r1(cx + ux * L + vx * (Wd + 1) * b.wall), y2: r1(cy + uy * L + vy * (Wd + 1) * b.wall), h: 1.3, t: 0.7, kind: 'stone' });
  }
  // tee box (aligned to the first leg)
  const t0 = at(C, 0), tAng = Math.atan2(t0.ty, t0.tx);
  top.push({ s: 'tee', g: 'ellipse', x: 0, y: 0, rx: 5, ry: 9, rot: r2(tAng + Math.PI / 2), tee: true });

  // uphill / downhill stretches: slopes that speed up or slow down the roll
  for (const u of spec.hill || []) {
    const q = P(C, (u.from + u.to) / 2, u.off || 0), ang = Math.atan2(q.p.ty, q.p.tx), dir = u.up ? -1 : 1, m = u.m || 2.5;
    if (u.side) { slopes.push({ g: 'ellipse', x: r1(q.x), y: r1(q.y), rx: r1((u.to - u.from) / 2), ry: r1(u.w || 30), rot: r2(ang), sx: r2(q.p.nx * m * u.side), sy: r2(q.p.ny * m * u.side), kind: 'sidehill' }); continue; }
    slopes.push({ g: 'ellipse', x: r1(q.x), y: r1(q.y), rx: r1((u.to - u.from) / 2), ry: r1(u.w || 40), rot: r2(ang), sx: r2(Math.cos(ang) * m * dir), sy: r2(Math.sin(ang) * m * dir), kind: u.up ? 'uphill' : 'downhill' });
  }
  if (g.falseFront) { const a = appr; const q = { x: G.x - Math.cos(a) * (G.ry + 3), y: G.y - Math.sin(a) * (G.ry + 3) }; slopes.push({ g: 'ellipse', x: r1(q.x), y: r1(q.y), rx: r1(G.rx), ry: 3.5, rot: r2(G.rot), sx: r2(-Math.cos(a) * g.falseFront), sy: r2(-Math.sin(a) * g.falseFront), kind: 'falsefront' }); }

  // trees / gorse lining the hole: { s: -1 | 1 | 0 (both), from, to, off, depth, every, kind }
  let tseed = (idx + 1) * 9301 + (course.seed || 7);
  const rnd = () => ((tseed = (tseed * 16807) % 2147483647) / 2147483647);
  for (const t of [...(spec.trees || []), ...(spec.noDefaults || spec.noTrees ? [] : course.trees || [])]) {
    const sides = t.s ? [t.s] : [-1, 1];
    for (const sd of sides) for (let d = T(t.from, 0); d <= T(t.to, total + 20); d += t.every || 9) {
      if (rnd() > (t.p ?? 0.85)) continue;
      const off = sd * ((t.off || 28) + rnd() * (t.depth || 24));
      const q = P(C, d + (rnd() - 0.5) * 6, off);
      trees.push({ x: r1(q.x), y: r1(q.y), r: r1((t.r || 5) * (0.8 + rnd() * 0.45)), h: t.h || 15, kind: t.kind || 'pine' });
    }
  }
  for (const t of spec.tree1 || []) { const q = P(C, t.d, t.off); trees.push({ x: r1(q.x), y: r1(q.y), r: t.r || 6, h: t.h || 18, kind: t.kind || 'oak' }); } // single named trees
  // landmarks & walls
  for (const l of spec.lm || []) { const q = l.green ? { x: G.x + Math.cos(appr) * (l.back || 0) + Math.cos(appr + Math.PI / 2) * (l.side || 0), y: G.y + Math.sin(appr) * (l.back || 0) + Math.sin(appr + Math.PI / 2) * (l.side || 0) } : P(C, l.d, l.off || 0); scenery.push({ ...l, x: r1(q.x), y: r1(q.y), rot: r2((q.p ? Math.atan2(q.p.ty, q.p.tx) : appr) + (l.rot || 0) * D2R) }); }
  for (const w of spec.walls || []) { const a = P(C, w.from, w.off), b = P(C, w.to, w.off2 ?? w.off); walls.push({ x1: r1(a.x), y1: r1(a.y), x2: r1(b.x), y2: r1(b.y), h: w.h || 1.2, t: 0.7, kind: w.kind || 'stone' }); }
  for (const r of spec.roads || []) late.push({ s: 'road', g: 'poly', pts: r.across ? band(C, r.from, r.to, -r.w / 2, r.w / 2, 2) : band(C, T(r.from, 0), T(r.to, total), r.off, r.off + (r.w || 5) * Math.sign(r.off || 1), 2), kind: 'road' });
  // white boundary stakes along out-of-bounds lines
  for (const o of spec.oob || []) for (let d = Math.max(0, T(o.from, 0)); d <= Math.min(total + 20, T(o.to, total + 20)); d += 18) { const q = P(C, d, o.off); scenery.push({ kind: 'stake', x: r1(q.x), y: r1(q.y), rot: 0 }); }

  // ---- assemble & frame ----
  const shapes = [...S, ...late, ...top];
  // keep trees off the line of play, greens, tees, water and sand
  const surfRaw = (x, y) => { for (let i = shapes.length - 1; i >= 0; i--) if (inShape(shapes[i], x, y)) return shapes[i].s; return course.base || 'rough'; };
  const clear = trees.filter((t) => {
    const s = surfRaw(t.x, t.y);
    if (!['rough', 'deep', 'straw', 'native', 'waste', 'oob', 'beach'].includes(s)) return false;
    if (Math.hypot(t.x - G.x, t.y - G.y) < Math.max(G.rx, G.ry) + 10) return false;
    if (Math.hypot(t.x, t.y) < 14) return false;
    for (let i = 0; i < C.length; i += 2) if (Math.hypot(C[i].x - t.x, C[i].y - t.y) < (spec.clearLine ?? 16)) return false;
    return true;
  });
  // bounding box → shift so the hole sits in a frame with margins
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const grow = (x, y) => { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); };
  for (const p of C) grow(p.x, p.y);
  grow(G.x - 30, G.y - 30); grow(G.x + 30, G.y + 30);
  const pad = 110, dx = pad - x0, dy = pad - y0;
  const W = Math.max(320, Math.round(x1 - x0 + pad * 2)), H = Math.round(y1 - y0 + pad * 2);
  const mv = (o) => { if (o.x !== undefined) { o.x = r1(o.x + dx); o.y = r1(o.y + dy); } if (o.pts) o.pts = o.pts.map((p) => [r1(p[0] + dx), r1(p[1] + dy), ...p.slice(2)]); if (o.x1 !== undefined) { o.x1 = r1(o.x1 + dx); o.y1 = r1(o.y1 + dy); o.x2 = r1(o.x2 + dx); o.y2 = r1(o.y2 + dy); } return o; };
  shapes.forEach(mv); clear.forEach(mv); walls.forEach(mv); scenery.forEach(mv); slopes.forEach(mv);
  G.x += dx; G.y += dy;
  const relief = greenRelief(G, g, appr);
  capRelief(relief, G, (course.relief?.max || 2.6) * (g.steep || 1));
  const holeSeed = (course.seed || 7) * 31 + idx * 7919;
  const hole = {
    id: `${course.id}-${idx}`, theme: course.id, real: true, name: spec.name, num: idx + 1, par: spec.par, yards: spec.yds,
    w: W, h: H, base: course.base || 'rough', shapes, slopes, trees: clear, walls, boxes: [], bumpers: [], movers: [], pads: [], portals: [], decor: [], scenery,
    tee: { x: r1(dx), y: r1(dy) }, pin: null, greenDecel: 1, cupR: 0.55, elev: spec.elev || 0, wind: { x: 0, y: 0 },
    greenShape: { x: r1(G.x), y: r1(G.y), rx: r1(G.rx), ry: r1(G.ry), rot: r2(G.rot) }, relief, note: spec.note || '', sig: spec.sig || null,
  };
  hole.center = C.filter((_, i) => i % 3 === 0 || i === C.length - 1).map((p) => [r1(p.x + dx), r1(p.y + dy)]);
  // hole location: a flatter spot on the putting surface (an optional hint moves it front/back, left/right)
  const GS = own ? { x: own.x + dx, y: own.y + dy, rx: own.rx * 0.8, ry: own.ry, rot: G.rot } : { x: G.x, y: G.y, rx: G.rx, ry: G.ry, rot: G.rot };
  let pin = K.placePin(holeSeed * 11 + 5, GS, relief, (course.relief?.max || 2.6) * 0.8);
  for (let k = 1; k < 10 && surfaceAt(hole, pin.x, pin.y) !== 'green'; k++) pin = K.placePin(holeSeed * 11 + 5 + k * 101, { ...GS, rx: GS.rx * 0.6, ry: GS.ry * 0.6 }, relief, 9);
  if (surfaceAt(hole, pin.x, pin.y) !== 'green') pin = { x: r1(G.x), y: r1(G.y) };
  hole.pin = pin;
  hole.cond = K.midConditions(course.id); hole.greenDecel = K.greenDecelFor(hole.cond);
  return hole;
}
