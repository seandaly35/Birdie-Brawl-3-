// Birdie Brawl — PGA Tour-style tournament dressing for every hole.
// Reads the real hole layout (fairway edges, green, tee, line of play, trees, water) and places
// grandstands, hospitality tents, corporate suites, TV towers, scoreboards, sponsor boards, gallery
// ropes, walkways and the crowd itself. Purely visual: nothing here takes part in ball physics.
// Deterministic (seeded by the hole id), so every player sees the same galleries.
import { surfaceAt, mulberry32 } from './physics.js';

export const SPONSORS = ['BIRDIE BRAWL OPEN', 'PIN HIGH BANK', 'TAILWIND AIRWAYS', 'BACKSPIN COLA', 'DOGLEG MOTORS', 'DIVOT WATCHES', 'GREENKEEPER TRUST', 'DIMPLE & CO.', 'FAIRWAY FUEL', 'LONG DRIVE TYRES'];
export const EVENT_NAME = {
  tropical: 'Paradise Classic', desert: 'Dunes Invitational', mountain: 'Peaks Championship', city: 'Skyline Open', fantasy: 'Lakeside Classic',
  r_augusta: 'Spring Invitational', r_pebble: 'Pacific Coast Open', r_sawgrass: 'Stadium Championship', r_standrews: 'Links Open', r_scottsdale: 'Desert Stadium Open', r_torrey: 'Clifftop Invitational', r_bethpage: 'Black Course Championship', r_pinehurst: 'Sandhills Open', r_riviera: 'Canyon Invitational', r_quailhollow: 'Green Mile Championship', r_harbourtown: 'Lighthouse Heritage', r_tpcboston: 'Wetlands Classic', r_valhalla: 'Bluegrass Championship', r_oakmont: 'Pews Open', r_wingedfoot: 'Westchester Open', r_congressional: 'Capital Classic', coastal: 'Clifftop Open', alpine: 'Alpine Masters', jungle: 'Rainforest Invitational', canyon: 'Canyon Classic', island: 'Island Open', championship: 'The Championship', mini: 'Mini Masters',
};
const FREE = new Set(['rough', 'deep', 'waste', 'beach', 'snow', 'roof', 'oob']);
const hash = (s) => { let h = 2166136261; for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };

// How big a show this hole is: 0 quiet … 4 stadium
export function signatureLevel(h) {
  if (h.ctp) return 4;
  if (h.drive) return 3;
  if (h.mini) return 1;
  const i = (h.num - 1) % 18;
  let s = 1;
  if (h.par === 3) s++;
  if (i >= 15) s++;
  if (i === 17) s++;
  if (h.theme === 'championship') s++;
  if (h.theme === 'championship' && (i === 16 || i === 17)) s++;
  return Math.min(4, s);
}

export function buildGallery(h, opts = {}) {
  const rnd = mulberry32(hash(h.id + ':gallery'));
  const R = (a, b) => a + (b - a) * rnd(), chance = (p) => rnd() < p;
  const sig = signatureLevel(h);
  const G = { sig, stands: [], tents: [], towers: [], boards: [], ropes: [], walks: [], boats: [], zones: [], people: [], name: EVENT_NAME[h.theme] || 'Open' };
  const P = G.people; // x, y, colour, phase, pose(0 stand / 1 seated), facing
  const col = () => Math.floor(rnd() * 14);
  const water = h.base === 'water';

  // --- geometry helpers ---
  const surf = (x, y) => surfaceAt(h, x, y);
  const cell = 8, treeGrid = new Map();
  for (const t of h.trees || []) { const k = `${Math.floor(t.x / cell)},${Math.floor(t.y / cell)}`; if (!treeGrid.has(k)) treeGrid.set(k, []); treeGrid.get(k).push(t); }
  const nearTree = (x, y, pad = 0.6) => {
    const cx = Math.floor(x / cell), cy = Math.floor(y / cell);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const t of treeGrid.get(`${cx + i},${cy + j}`) || []) if (Math.hypot(t.x - x, t.y - y) < t.r + pad) return true;
    return false;
  };
  const C = (h.center && h.center.length > 1) ? h.center.map(([x, y]) => ({ x, y })) : [h.tee, { x: h.tee.x, y: h.tee.y - 340 }];
  const g = h.greenShape || h.relief || { x: h.pin.x, y: h.pin.y, rx: 12, ry: 12 };
  const gR = Math.max(g.rx || 12, g.ry || 12);
  const segDist = (x, y) => {
    let best = 1e9;
    for (let i = 0; i < C.length - 1; i++) {
      const a = C[i], b = C[i + 1], vx = b.x - a.x, vy = b.y - a.y, L2 = vx * vx + vy * vy || 1;
      const t = Math.max(0, Math.min(1, ((x - a.x) * vx + (y - a.y) * vy) / L2));
      best = Math.min(best, Math.hypot(a.x + vx * t - x, a.y + vy * t - y));
    }
    return best;
  };
  const inIn = (() => { const a = C[Math.max(0, C.length - 3)]; const d = Math.hypot(g.x - a.x, g.y - a.y) || 1; return { x: (g.x - a.x) / d, y: (g.y - a.y) / d }; })(); // approach direction into the green
  const out = (() => { const b = C[1] || { x: h.tee.x, y: h.tee.y - 10 }; const d = Math.hypot(b.x - h.tee.x, b.y - h.tee.y) || 1; return { x: (b.x - h.tee.x) / d, y: (b.y - h.tee.y) / d }; })();
  const carts = (h.shapes || []).filter((q) => q.kind === 'cartpath' && q.g === 'path');
  const nearCart = (x, y) => carts.some((q) => { const p = q.pts; for (let i = 0; i < p.length - 1; i++) { const ax = p[i][0], ay = p[i][1], dx = p[i + 1][0] - ax, dy = p[i + 1][1] - ay, L = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L)); if (Math.hypot(ax + dx * t - x, ay + dy * t - y) < (p[i][2] || 2.6) / 2 + 2.2) return true; } return false; });
  const free = (x, y, pad = 0) => {
    if (x < -40 || x > h.w + 40 || y < -40 || y > h.h + 40) return false;
    const s = surf(x, y);
    if (!FREE.has(s)) return false;
    if (carts.length && nearCart(x, y)) return false; // the cart paths stay clear
    if (h.mini ? false : Math.hypot(x - g.x, y - g.y) < gR + 7 + pad) return false;
    if (Math.hypot(x - h.tee.x, y - h.tee.y) < 9 + pad) return false;
    if (Math.hypot(x - h.pin.x, y - h.pin.y) < 16) return false;
    if (nearTree(x, y, 0.6 + pad)) return false;
    if (segDist(x, y) < 13 + pad && !h.mini) return false; // never on the line of play
    for (const it of h.scenery || []) if (Math.hypot(it.x - x, it.y - y) < (it.kind === 'clubhouse' ? 26 : 12)) return false; // landmarks keep their space
    return true;
  };
  const wet = (x, y) => surf(x, y) === 'water' && Math.hypot(x - g.x, y - g.y) > gR + 14 && segDist(x, y) > 16;
  const rectFree = (x, y, w, d, a, pad = 0, float = false) => { // footprint check, facing angle a
    const fx = Math.cos(a), fy = Math.sin(a), sx = -fy, sy = fx;
    for (let u = -w / 2; u <= w / 2 + 0.01; u += Math.max(2, w / 6)) for (let v = -d / 2; v <= d / 2 + 0.01; v += Math.max(2, d / 3)) {
      const px = x + sx * u + fx * v, py = y + sy * u + fy * v;
      if (float ? !wet(px, py) : !free(px, py, pad)) return false;
    }
    return true;
  };
  const person = (x, y, face, pose = 0) => P.push(x, y, col(), rnd() * 6.283, pose, face);

  // --- grandstands facing a focus point ---
  const stand = (cx, cy, w, d, rows, focus, extra = {}) => {
    const a = Math.atan2(focus.y - cy, focus.x - cx);
    if (!rectFree(cx, cy, w, d, a, 0, !!extra.float)) return false;
    const st = { x: cx, y: cy, w, d, a, rows, roof: !!extra.roof, sponsor: SPONSORS[Math.floor(rnd() * SPONSORS.length)], suite: !!extra.suite, float: !!extra.float };
    G.stands.push(st);
    const fx = Math.cos(a), fy = Math.sin(a), sx = -fy, sy = fx, occ = 0.72 + 0.06 * sig;
    for (let r = 0; r < rows; r++) {
      const v = d / 2 - 1.3 - r * ((d - 1.6) / rows); // front row nearest the action
      for (let u = -w / 2 + 0.8; u <= w / 2 - 0.8; u += 1.1) if (rnd() < occ) person(cx + sx * u + fx * v, cy + sy * u + fy * v, a, 1);
    }
    return true;
  };

  // --- standing gallery in a band (rows deep) along a direction ---
  const galleryBand = (x, y, nx, ny, face, rows, spacing = 1.05) => {
    for (let r = 0; r < rows; r++) {
      const px = x + nx * r * 1.15 + (rnd() - 0.5) * 0.6, py = y + ny * r * 1.15 + (rnd() - 0.5) * 0.6;
      if (rnd() < 0.85 && free(px, py)) person(px, py, face + (rnd() - 0.5) * 0.6, 0);
    }
    void spacing;
  };

  // ===== around the green: ring of fans + stadium =====
  const aBack = Math.atan2(inIn.y, inIn.x); // behind the green (away from the approach)
  const ringRows = 2 + sig;
  const ropeArc = [];
  for (let k = 0; k < 120; k++) {
    const a = aBack + (k / 120) * Math.PI * 2;
    const off = Math.abs(((a - aBack + Math.PI * 3) % (Math.PI * 2)) - Math.PI); // 0 behind … π in front
    if (off > Math.PI - 0.8) { if (ropeArc.length) { G.ropes.push(ropeArc.splice(0)); } continue; } // keep the approach open
    let placed = false;
    for (let rr = gR + 9; rr < gR + 30 && !placed; rr += 2.5) {
      const x = g.x + Math.cos(a) * rr, y = g.y + Math.sin(a) * rr;
      if (!free(x, y)) continue;
      placed = true;
      if (k % 2 === 0) ropeArc.push([x - Math.cos(a) * 1.5, y - Math.sin(a) * 1.5]);
      galleryBand(x, y, Math.cos(a), Math.sin(a), a + Math.PI, ringRows);
    }
    if (!placed && ropeArc.length) G.ropes.push(ropeArc.splice(0));
  }
  if (ropeArc.length > 1) G.ropes.push(ropeArc);
  G.zones.push({ x: g.x, y: g.y, r: gR + 40, k: 'green' });

  // grandstands behind/around the green (a horseshoe stadium on the big holes)
  const nStands = [0, 1, 2, 3, 5][sig];
  const sizes = sig >= 3 ? [36, 13, 7] : sig === 2 ? [28, 11, 6] : [18, 8, 4];
  const offs = [0, 0.95, -0.95, 1.7, -1.7, 2.3, -2.3];
  let made = 0;
  for (const float of water ? [false, true] : [false]) { // island venues: floating grandstands on pontoons
    for (const o of offs) {
      if (made >= Math.max(nStands, water ? 2 : 0)) break;
      const a = aBack + o;
      for (let rr = gR + 14 + sizes[1] / 2; rr < gR + 95; rr += 3) {
        const x = g.x + Math.cos(a) * rr, y = g.y + Math.sin(a) * rr;
        if (G.stands.some((q) => Math.hypot(q.x - x, q.y - y) < (q.w + sizes[0]) / 2)) continue;
        if (stand(x, y, sizes[0] * (Math.abs(o) > 1.5 ? 0.8 : 1), sizes[1], sizes[2], g, { roof: sig >= 3 && o === 0, float })) { made++; break; }
      }
    }
  }

  // ===== tee box: gallery behind & beside, sign, maybe a grandstand =====
  const aOut = Math.atan2(out.y, out.x);
  for (let k = -8; k <= 8; k++) {
    const a = aOut + Math.PI + k * 0.16;
    for (let rr = 11; rr < 24; rr += 2) { const x = h.tee.x + Math.cos(a) * rr, y = h.tee.y + Math.sin(a) * rr; if (free(x, y, -6)) { galleryBand(x, y, Math.cos(a), Math.sin(a), a + Math.PI, 1 + Math.min(3, sig)); break; } }
  }
  for (const sd of [-1, 1]) for (let k = 0; k < 6; k++) {
    const a = aOut + sd * (Math.PI / 2), x = h.tee.x + Math.cos(a) * (13 + k * 0.4) - out.x * (k * 2 - 4), y = h.tee.y + Math.sin(a) * (13 + k * 0.4) - out.y * (k * 2 - 4);
    if (free(x, y, -6)) galleryBand(x, y, Math.cos(a), Math.sin(a), a + Math.PI, 2 + Math.min(2, sig - 1));
  }
  G.zones.push({ x: h.tee.x, y: h.tee.y, r: 34, k: 'tee' });
  if (!h.mini) {
    const sx = h.tee.x - out.y * 11, sy = h.tee.y + out.x * 11;
    G.boards.push({ x: sx, y: sy, a: aOut, kind: 'tee', text: `${h.num}`, sub: h.drive ? 'LONG DRIVE' : `PAR ${h.par} · ${h.yards || ''} YDS` });
    if (sig >= 3 || h.num === 1) for (let rr = 20; rr < 40; rr += 3) { const x = h.tee.x - out.x * rr, y = h.tee.y - out.y * rr; if (stand(x, y, sig >= 3 ? 26 : 18, 8, 4, h.tee)) break; }
  }

  // ===== along the fairway: ropes, crowds, walkways =====
  if (!h.mini) {
    const step = 3.2;
    const total = (() => { let L = 0; for (let i = 0; i < C.length - 1; i++) L += Math.hypot(C[i + 1].x - C[i].x, C[i + 1].y - C[i].y); return L; })();
    const at = (d) => { let acc = 0; for (let i = 0; i < C.length - 1; i++) { const L = Math.hypot(C[i + 1].x - C[i].x, C[i + 1].y - C[i].y); if (acc + L >= d || i === C.length - 2) { const t = Math.min(1, (d - acc) / (L || 1)); const tx = (C[i + 1].x - C[i].x) / (L || 1), ty = (C[i + 1].y - C[i].y) / (L || 1); return { x: C[i].x + (C[i + 1].x - C[i].x) * t, y: C[i].y + (C[i + 1].y - C[i].y) * t, nx: -ty, ny: tx }; } acc += L; } return { x: C[0].x, y: C[0].y, nx: 1, ny: 0 }; };
    for (const sd of [-1, 1]) {
      let rope = [], walk = [], clusterOn = chance(0.6), runLeft = R(15, 45);
      const sideBoost = (h.seaSide && sd === Math.sign(h.seaSide)) || (h.oceanSide && sd === Math.sign(h.oceanSide)) ? 1.25 : 1; // clifftop / ocean-side galleries
      for (let d = 28; d < total - gR - 10; d += step) {
        runLeft -= step; if (runLeft <= 0) { clusterOn = chance(Math.min(0.92, (0.35 + 0.15 * sig) * sideBoost)); runLeft = R(14, 40); }
        const p = at(d);
        let edge = 14;
        for (let k = 4; k < 46; k += 1.5) { const s = surf(p.x + p.nx * sd * k, p.y + p.ny * sd * k); if (s !== 'fairway' && s !== 'bridge') { edge = Math.max(edge, k); break; } }
        const rx = p.x + p.nx * sd * (edge + 6), ry = p.y + p.ny * sd * (edge + 6);
        if (free(rx, ry, -4)) rope.push([rx, ry]); else if (rope.length) { if (rope.length > 1) G.ropes.push(rope); rope = []; }
        if (clusterOn) {
          const rows = 1 + Math.min(4, sig + (rnd() < 0.3 ? 1 : 0));
          const bx = p.x + p.nx * sd * (edge + 8), by = p.y + p.ny * sd * (edge + 8), face = Math.atan2(-p.ny * sd, -p.nx * sd);
          for (let j = 0; j < 3; j++) galleryBand(bx + (j - 1) * 1.05 * -p.ny, by + (j - 1) * 1.05 * p.nx, p.nx * sd, p.ny * sd, face, rows);
        }
        const wx = p.x + p.nx * sd * (edge + 15 + sig * 1.2), wy = p.y + p.ny * sd * (edge + 15 + sig * 1.2);
        if (free(wx, wy, -4)) walk.push([wx, wy]); else if (walk.length) { if (walk.length > 1) G.walks.push(walk); walk = []; }
        if (d % 60 < step && sig >= 2) G.zones.push({ x: p.x, y: p.y, r: 45, k: 'fairway' });
      }
      if (rope.length > 1) G.ropes.push(rope);
      if (walk.length > 1) G.walks.push(walk);
    }

    // hospitality tents, corporate suites, TV tower, scoreboard
    const ring = (rr0, rr1, w, d, tries, fn) => {
      for (let i = 0; i < tries; i++) {
        const a = aBack + (rnd() < 0.5 ? 1 : -1) * R(0.9, 2.4), rr = R(rr0, rr1), x = g.x + Math.cos(a) * rr, y = g.y + Math.sin(a) * rr;
        const fa = Math.atan2(g.y - y, g.x - x);
        if (rectFree(x, y, w, d, fa, 1)) { fn(x, y, fa); return true; }
      }
      return false;
    };
    const nTents = [0, 1, 1, 2, 3][sig];
    for (let i = 0; i < nTents; i++) ring(gR + 35, gR + 70, 13, 9, 14, (x, y, a) => G.tents.push({ x, y, a, w: 13, d: 9, kind: 'hospitality', flag: SPONSORS[Math.floor(rnd() * SPONSORS.length)] }));
    if (sig >= 3) ring(gR + 40, gR + 80, 22, 8, 18, (x, y, a) => G.tents.push({ x, y, a, w: 22, d: 8, kind: 'suite', flag: 'VIP' }));
    if (sig >= 2) ring(gR + 16, gR + 32, 3.5, 3.5, 14, (x, y, a) => G.towers.push({ x, y, a, kind: 'tv' }));
    if (sig >= 2 || h.num === 1) ring(gR + 28, gR + 55, 16, 3, 18, (x, y, a) => G.boards.push({ x, y, a, kind: 'score' }));
    // sponsor boards along the gallery ropes near the green
    for (let i = 0; i < 2 + sig; i++) ring(gR + 8, gR + 16, 5, 1, 8, (x, y, a) => G.boards.push({ x, y, a, kind: 'sponsor', text: SPONSORS[Math.floor(rnd() * SPONSORS.length)] }));
  } else {
    // mini golf: bleachers along the edges of the course
    for (let x = 2; x < h.w - 2; x += 1.1) for (const y of [-2.5, -3.6, h.h + 2.5, h.h + 3.6]) if (rnd() < 0.7) person(x, y, y < 0 ? Math.PI / 2 : -Math.PI / 2, 0);
  }

  // spectator boats moored near water-side greens
  if (['island', 'fantasy', 'coastal', 'tropical'].includes(h.theme) && (water || (h.shapes || []).some((s) => s.s === 'water' && (s.kind === 'sea' || s.kind === 'ocean')))) {
    let n = 0;
    for (let i = 0; i < 80 && n < 1 + sig; i++) {
      const a = R(0, Math.PI * 2), rr = R(gR + 22, gR + 70), x = g.x + Math.cos(a) * rr, y = g.y + Math.sin(a) * rr;
      if (surf(x, y) !== 'water' || surf(x + 7, y) !== 'water' || surf(x - 7, y) !== 'water' || surf(x, y + 4) !== 'water' || surf(x, y - 4) !== 'water') continue;
      if (G.boats.some((b) => Math.hypot(b.x - x, b.y - y) < 16)) continue;
      G.boats.push({ x, y, a: Math.atan2(g.y - y, g.x - x) + Math.PI / 2, kind: rnd() < 0.5 ? 'yacht' : 'launch' }); n++;
      for (let k = 0; k < 8; k++) person(x + R(-3, 3), y + R(-0.8, 0.8), Math.atan2(g.y - y, g.x - x), 0);
    }
  }

  // performance: thin the crowd on low-end devices
  const keep = opts.quality === 'low' ? 0.5 : 1;
  const arr = [];
  for (let i = 0; i < P.length; i += 6) if (keep >= 1 || rnd() < keep) arr.push(P[i], P[i + 1], P[i + 2], P[i + 3], P[i + 4], P[i + 5]);
  G.people = new Float32Array(arr);
  G.count = arr.length / 6;
  return G;
}
