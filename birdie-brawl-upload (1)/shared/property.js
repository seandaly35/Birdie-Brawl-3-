// Birdie Brawl — connected golf properties.
// Every 18-hole course is laid out as one continuous piece of land: each hole is placed (rotated and
// moved) on a shared property map so the next tee sits a short walk from the previous green, the holes
// run alongside one another, and the outward nine and the inward nine both come back to the clubhouse.
// When you play a hole, the parts of its neighbours that fall inside its boundaries (their fairways,
// bunkers, water, greens and trees) become real parts of that hole — physics and graphics alike — and a
// cart path links the previous green, this tee and the walk to the next hole.
//
// For real courses with a known routing the hole bearings (compass directions) come from the course
// data (`route`); elsewhere the routing is generated: out-and-back corridors with no overlaps.
//
// Everything here is deterministic, so the server and every browser build the identical property.

const TAU = Math.PI * 2;
const KEY = new Set(['fairway', 'green', 'fringe', 'tee', 'sand', 'pot', 'water']);
const BORROW = { fairway: 'fairway', green: 'fringe', fringe: 'fringe', tee: 'tee', sand: 'sand', pot: 'pot', water: 'water', beach: 'beach', straw: 'straw', waste: 'waste', deep: 'deep', native: 'native', rock: 'rock', bridge: 'bridge', snow: 'snow' };

function shapePts(s) {
  switch (s.g) {
    case 'ellipse': { const r = Math.max(s.rx, s.ry); return [[s.x - r, s.y - r], [s.x + r, s.y - r], [s.x + r, s.y + r], [s.x - r, s.y + r]]; }
    case 'circle': return [[s.x - s.r, s.y - s.r], [s.x + s.r, s.y + s.r], [s.x - s.r, s.y + s.r], [s.x + s.r, s.y - s.r]];
    case 'rect': return [[s.x, s.y], [s.x + s.w, s.y], [s.x + s.w, s.y + s.h], [s.x, s.y + s.h]];
    case 'poly': return s.pts.map((p) => [p[0], p[1]]);
    case 'path': return s.pts.flatMap((p) => [[p[0] - p[2] / 2, p[1] - p[2] / 2], [p[0] + p[2] / 2, p[1] + p[2] / 2], [p[0] - p[2] / 2, p[1] + p[2] / 2], [p[0] + p[2] / 2, p[1] - p[2] / 2]]);
  }
  return [];
}
function hull(pts) { // monotone chain
  const P = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (P.length < 3) return P;
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  for (const p of P) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
  for (let i = P.length - 1; i >= 0; i--) { const p = P[i]; while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
  up.pop(); lo.pop();
  return lo.concat(up);
}
function inConvex(H, x, y) {
  let sign = 0;
  for (let i = 0; i < H.length; i++) {
    const a = H[i], b = H[(i + 1) % H.length], c = (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]);
    if (c !== 0) { const s = c > 0 ? 1 : -1; if (!sign) sign = s; else if (s !== sign) return false; }
  }
  return true;
}
// the playing corridor of a hole in its own coordinates (key shapes + a margin)
function corridor(h, margin) {
  const pts = [[h.tee.x, h.tee.y], [h.pin.x, h.pin.y]];
  for (const s of h.shapes) {
    if (!KEY.has(s.s)) continue;
    const P = shapePts(s), xs = P.map((p) => p[0]), ys = P.map((p) => p[1]);
    if (s.s === 'water' && (s.kind === 'sea' || s.kind === 'ocean' || Math.max(...xs) - Math.min(...xs) > 160 || Math.max(...ys) - Math.min(...ys) > 160)) continue; // the sea isn't part of the corridor
    pts.push(...P);
  }
  const H0 = hull(pts), out = [];
  for (const p of H0) for (let k = 0; k < 8; k++) out.push([p[0] + Math.cos((k / 8) * TAU) * margin, p[1] + Math.sin((k / 8) * TAU) * margin]);
  return hull(out);
}
const xf = (M, x, y) => [M.c * x - M.s * y + M.ox, M.s * x + M.c * y + M.oy];
const inv = (M, X, Y) => { const dx = X - M.ox, dy = Y - M.oy; return [M.c * dx + M.s * dy, -M.s * dx + M.c * dy]; };
function placement(h, bearing, teeP) { // rotate so tee→pin points along `bearing`, tee lands on teeP
  const a0 = Math.atan2(h.pin.y - h.tee.y, h.pin.x - h.tee.x), th = bearing - a0, c = Math.cos(th), s = Math.sin(th);
  return { th, c, s, ox: teeP[0] - (c * h.tee.x - s * h.tee.y), oy: teeP[1] - (s * h.tee.x + c * h.tee.y) };
}

// sample points spread through a convex polygon (local frame), used for fast overlap tests
function samplesIn(H, step) {
  const xs = H.map((p) => p[0]), ys = H.map((p) => p[1]), out = [];
  for (let x = Math.min(...xs); x <= Math.max(...xs); x += step) for (let y = Math.min(...ys); y <= Math.max(...ys); y += step) if (inConvex(H, x, y)) out.push([x, y]);
  return out;
}
const CELL = 10;

/**
 * Lay out a course. holes: the 18 base holes, in order. route: optional compass bearings (deg, 0 = north,
 * clockwise) of each hole's tee→green line, for real courses with a known routing.
 * Greedy, but with a sense of direction: each nine must be able to walk home, so as a nine runs out the
 * holes turn back toward the clubhouse; holes never overlap (except where one green meets the next tee).
 */
export function layoutProperty(holes, route) {
  const n = holes.length, placed = [], occ = new Map(), club = [0, 0];
  const lens = holes.map((h) => Math.hypot(h.pin.x - h.tee.x, h.pin.y - h.tee.y));
  const nine = (i) => (n >= 18 && i >= 9 ? [9, 17] : [0, Math.min(8, n - 1)]);
  let prevGreen = club, prevBear = -Math.PI / 2;
  const turns = [Math.PI, Math.PI * 0.88, -Math.PI * 0.88, Math.PI * 0.72, -Math.PI * 0.72, Math.PI / 2, -Math.PI / 2, Math.PI * 0.3, -Math.PI * 0.3, 0];
  for (let i = 0; i < n; i++) {
    const h = holes[i], C = corridor(h, 16), S = samplesIn(C, 12);
    const [n0, n1] = nine(i), start = i === n0 ? club : prevGreen;
    const fixed = route && route[i] != null ? ((route[i] - 90) * Math.PI) / 180 : null;
    const bears = fixed != null ? [fixed, fixed + 0.1, fixed - 0.1, fixed + 0.2, fixed - 0.2] : i === 0 ? [-Math.PI / 2, -Math.PI / 2 + 0.4, -Math.PI / 2 - 0.4] : turns.map((t) => prevBear + t);
    const left = n1 - i; // holes still to play in this nine after this one
    const reach = left * 0.5 * (lens.slice(i + 1, n1 + 1).reduce((a, b) => a + b, 0) / Math.max(1, left)) + 60;
    let best = null;
    for (const b of bears) for (let k = 0; k < 8; k++) for (const dist of [28, 40, 55]) {
      const a = b + Math.PI + ((k - 3.5) / 8) * Math.PI * 1.6; // the tee sits behind-ish of where we're heading
      const teeP = [start[0] + Math.cos(a) * dist, start[1] + Math.sin(a) * dist];
      const M = placement(h, b, teeP);
      let over = 0;
      for (const p of S) {
        const [X, Y] = xf(M, p[0], p[1]);
        if (Math.hypot(X - teeP[0], Y - teeP[1]) < 42) continue; // the tee area may touch the green we just left
        if (occ.has(`${Math.floor(X / CELL)},${Math.floor(Y / CELL)}`)) over++;
      }
      const g = xf(M, h.pin.x, h.pin.y), homeD = Math.hypot(g[0] - club[0], g[1] - club[1]);
      const homePen = left === 0 ? homeD * 4 : Math.max(0, homeD - reach) * 3;
      const score = over * 40 + homePen + dist * 0.6 + (fixed != null ? Math.abs(b - fixed) * 400 : 0);
      if (!best || score < best.score) best = { score, M, teeP, g, b };
    }
    best.HC = C.map((p) => xf(best.M, p[0], p[1]));
    for (const p of samplesIn(C, 6)) { const [X, Y] = xf(best.M, p[0], p[1]); occ.set(`${Math.floor(X / CELL)},${Math.floor(Y / CELL)}`, i); }
    placed.push(best);
    prevGreen = best.g; prevBear = best.b;
  }
  const all = placed.flatMap((q) => q.HC);
  const bounds = [Math.min(...all.map((p) => p[0])), Math.min(...all.map((p) => p[1])), Math.max(...all.map((p) => p[0])), Math.max(...all.map((p) => p[1]))];
  return { holes: placed.map((q, i) => ({ i, M: q.M, hull: q.HC, tee: q.teeP, green: q.g, bearing: q.b })), bounds, club };
}

function moveShape(s, A) { // A maps a point from one hole's frame into another's; rot is the extra rotation
  const [x, y] = A.f(s.x ?? 0, s.y ?? 0), r = A.rot;
  const base = { s: BORROW[s.s], nb: 1 };
  if (s.kind) base.kind = s.kind;
  switch (s.g) {
    case 'ellipse': return { ...base, g: 'ellipse', x, y, rx: s.rx, ry: s.ry, rot: (s.rot || 0) + r };
    case 'circle': return { ...base, g: 'circle', x, y, r: s.r };
    case 'rect': return { ...base, g: 'poly', pts: [[s.x, s.y], [s.x + s.w, s.y], [s.x + s.w, s.y + s.h], [s.x, s.y + s.h]].map((p) => A.f(p[0], p[1])) };
    case 'poly': return { ...base, g: 'poly', pts: s.pts.map((p) => A.f(p[0], p[1])) };
    case 'path': return { ...base, g: 'path', pts: s.pts.map((p) => [...A.f(p[0], p[1]), p[2]]) };
  }
  return null;
}
function anyIn(s, x0, y0, x1, y1) {
  const P = shapePts(s);
  let a = 1e9, b = 1e9, c = -1e9, d = -1e9; for (const p of P) { a = Math.min(a, p[0]); b = Math.min(b, p[1]); c = Math.max(c, p[0]); d = Math.max(d, p[1]); }
  return !(c < x0 || a > x1 || d < y0 || b > y1);
}

/**
 * Give hole i its neighbourhood: the bits of other holes inside its boundaries, cart paths to/from the
 * neighbouring holes, and where the previous green and the next tee are (in this hole's coordinates).
 * `own(x, y)` reports this hole's own surface (to keep borrowed trees out of its fairways, greens…).
 */
export function connectHole(h, i, holes, P, own) {
  const me = P.holes[i], M = me.M;
  const X0 = -170, Y0 = -170, X1 = h.w + 170, Y1 = h.h + 170;
  const nbShapes = [], nbTrees = [], flags = [];
  for (let j = 0; j < holes.length; j++) {
    if (j === i) continue;
    const o = holes[j], N = P.holes[j].M;
    const A = { f: (x, y) => { const [X, Y] = xf(N, x, y); return inv(M, X, Y); }, rot: N.th - M.th };
    // quick reject: is any of hole j near this hole's box?
    const hb = P.holes[j].hull.map((p) => inv(M, p[0], p[1]));
    if (!hb.some((p) => p[0] > X0 && p[0] < X1 && p[1] > Y0 && p[1] < Y1) && !(inConvex(hb, h.w / 2, h.h / 2))) continue;
    for (const s of o.shapes) {
      if (!BORROW[s.s] || s.nb) continue;
      // a neighbour's sea, cliffs, long beaches and other big hazard areas aren't ours to borrow
      if (s.kind === 'sea' || s.kind === 'ocean' || s.kind === 'cliff') continue;
      if (!['fairway', 'green', 'fringe', 'tee'].includes(s.s) && (() => { const P = shapePts(s), xs = P.map((p) => p[0]), ys = P.map((p) => p[1]); return Math.max(...xs) - Math.min(...xs) > 160 || Math.max(...ys) - Math.min(...ys) > 160; })()) continue;
      const t = moveShape(s, A); if (!t || !anyIn(t, X0, Y0, X1, Y1)) continue;
      nbShapes.push(t);
    }
    for (const t of o.trees || []) {
      if (t.nb) continue;
      const [x, y] = A.f(t.x, t.y);
      if (x < X0 || x > X1 || y < Y0 || y > Y1) continue;
      const surf = own(x, y);
      if (surf !== h.base && surf !== 'rough' && surf !== 'deep' && surf !== 'native' && surf !== 'straw') continue; // never in our fairway, greens, tees, bunkers or water
      nbTrees.push({ ...t, x, y, nb: 1 });
    }
    const [px, py] = A.f(o.pin.x, o.pin.y);
    if (px > X0 && px < X1 && py > Y0 && py < Y1) flags.push({ kind: 'flag', x: px, y: py, num: j + 1, nb: 1 });
  }
  // our own trees must not stand in a neighbour's fairway or green (it's someone's line of play)
  const nbKey = nbShapes.filter((s) => s.s === 'fairway' || s.s === 'fringe' || s.s === 'tee');
  // walking / cart paths: previous green → this tee, and this green → next tee
  const loc = (X, Y) => inv(M, X, Y);
  const prev = i > 0 ? loc(...P.holes[i - 1].green) : loc(...P.club);
  const next = i < holes.length - 1 ? loc(...P.holes[i + 1].tee) : loc(...P.club);
  const paths = [];
  const mkPath = (a, b) => {
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 6) return;
    const n = Math.max(2, Math.ceil(L / 14)), pts = [];
    for (let k = 0; k <= n; k++) { const f = k / n, bow = Math.sin(f * Math.PI) * Math.min(14, L * 0.12); const nx = -(b[1] - a[1]) / L, ny = (b[0] - a[0]) / L; pts.push([a[0] + (b[0] - a[0]) * f + nx * bow, a[1] + (b[1] - a[1]) * f + ny * bow, 2.6]); }
    paths.push({ s: 'road', g: 'path', pts, kind: 'cartpath', nb: 1 });
  };
  const [cx, cy] = loc(...P.club), house = [];
  if ((i === 0 || i === 8 || i === 9 || i === 17) && cx > X0 - 60 && cx < X1 + 60 && cy > Y0 - 60 && cy < Y1 + 60) house.push({ kind: 'clubhouse', x: cx, y: cy, nb: 1 });
  const teeSide = [h.tee.x + 9, h.tee.y + 4], greenSide = [h.pin.x + 18, h.pin.y - 6];
  mkPath(prev, teeSide); mkPath(greenSide, next);
  return {
    shapes: [...nbShapes, ...paths], trees: nbTrees, flags: [...flags, ...house], keepOut: nbKey,
    prop: { prevGreen: prev, nextTee: next, rot: M.th, bearing: me.bearing },
  };
}
export { inConvex, xf, inv };
