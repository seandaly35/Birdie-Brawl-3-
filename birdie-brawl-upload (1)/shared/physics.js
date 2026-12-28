// Birdie Brawl — shared physics. Runs authoritative on the server; the client
// imports the same module for surfaces, clubs and moving-obstacle positions so
// what you see matches what the server simulates.
// Units: yards, seconds. World x → right, y → down (tee at bottom, green at top).

export const BALL_R = 0.45;
export const GRAVITY = 32;
export const WIND_K = 0.75;           // wind mph → yd/s² on a ball in the air (scaled per club below)
export const SIM_DT = 1 / 240;
export const SAMPLE_EVERY = 8;        // 30 samples per second in the path
export const MAX_SIM_T = 28;

// base: which original club's handling (swing window, spray, lie tables…) a newer club builds on
export const CLUBS = {
  driver: { id: 'driver', name: 'Driver',         short: 'DR', carry: 255, loft: 13, err: 2.2, kind: 'driver' },
  wood:   { id: 'wood',   name: '3 Wood',         short: '3W', carry: 215, loft: 16, err: 1.8, kind: 'wood' },
  wood5:  { id: 'wood5',  name: '5 Wood',         short: '5W', carry: 200, loft: 19, err: 1.65, kind: 'wood', base: 'wood' },
  hybrid3:{ id: 'hybrid3',name: '3 Hybrid',       short: '3H', carry: 189, loft: 20, err: 1.5, kind: 'hybrid', base: 'iron' },
  hybrid4:{ id: 'hybrid4',name: '4 Hybrid',       short: '4H', carry: 177, loft: 22, err: 1.38, kind: 'hybrid', base: 'iron' },
  iron:   { id: 'iron',   name: 'Iron',           short: 'IR', carry: 165, loft: 24, err: 1.2, kind: 'iron' },
  wedge:  { id: 'wedge',  name: 'Pitching Wedge', short: 'PW', carry: 95,  loft: 46, err: 0.8, kind: 'wedge' },
  gap:    { id: 'gap',    name: 'Gap Wedge',      short: 'GW', carry: 80,  loft: 51, err: 0.74, kind: 'wedge', base: 'wedge' },
  lob:    { id: 'lob',    name: 'Lob Wedge',      short: 'LW', carry: 62,  loft: 58, err: 0.7, kind: 'wedge', base: 'wedge' },
  chip:   { id: 'chip',   name: 'Chip',           short: 'CH', carry: 42,  loft: 34, err: 0.5, kind: 'chip' },
  putter: { id: 'putter', name: 'Putter',         short: 'PT', roll: 42,   err: 0.25, kind: 'putter' },
};
export const CLUB_ORDER = ['driver', 'wood', 'wood5', 'hybrid3', 'hybrid4', 'iron', 'wedge', 'gap', 'lob', 'chip', 'putter'];
// a per-club number from a tuning table, falling back to the club this one is built on
export const cv = (tbl, id, dflt) => tbl[id] ?? tbl[CLUBS[id]?.base] ?? dflt;
const isWedgeish = (id) => CLUBS[id]?.kind === 'wedge' || id === 'chip';

export const SURF = {
  tee:     { name: 'Tee Box',     roll: 9,   bounce: 0.38, keep: 0.45, lie: 1,    err: 0 },
  fairway: { name: 'Fairway',     roll: 9,   bounce: 0.38, keep: 0.45, lie: 1,    err: 0 },
  fringe:  { name: 'Fringe',      roll: 8,   bounce: 0.3,  keep: 0.42,  lie: 1,    err: 0 },
  green:   { name: 'Green',       roll: 5.2, bounce: 0.28, keep: 0.4, lie: 1,    err: 0, green: true },
  turf:    { name: 'Turf Green',  roll: 4.4, bounce: 0.34, keep: 0.5, lie: 1,    err: 0, green: true },
  ice:     { name: 'Ice Green',   roll: 2.3, bounce: 0.2,  keep: 0.6, lie: 1,    err: 0, green: true },
  carpet:  { name: 'Carpet',      roll: 4.6, bounce: 0.3,  keep: 0.5,  lie: 1,    err: 0, green: true },
  rough:   { name: 'Rough',       roll: 20,  bounce: 0.22, keep: 0.3,  lie: 0.8,  err: 1.5 },
  beach:   { name: 'Beach',       roll: 30,  bounce: 0.1,  keep: 0.15,  lie: 0.78, err: 1.6 },
  waste:   { name: 'Desert Sand', roll: 24,  bounce: 0.15, keep: 0.25, lie: 0.82, err: 1.8 },
  sand:    { name: 'Bunker',      roll: 60,  bounce: 0.02, keep: 0.05,  lie: 0.62, err: 2.5, wedgeLie: 0.9 },
  rock:    { name: 'Rocks',       roll: 7,   bounce: 0.62, keep: 0.7, lie: 0.9,  err: 2 },
  roof:    { name: 'Rooftop',     roll: 10,  bounce: 0.5,  keep: 0.5,  lie: 0.95, err: 0.5 },
  bridge:  { name: 'Bridge',      roll: 8,   bounce: 0.45, keep: 0.5,  lie: 0.95, err: 0.5 },
  pot:     { name: 'Pot Bunker',  roll: 70,  bounce: 0.01, keep: 0.03, lie: 0.55, err: 3,   wedgeLie: 0.85 },
  snow:    { name: 'Snow',        roll: 30,  bounce: 0.06, keep: 0.15, lie: 0.72, err: 1.8 },
  mud:     { name: 'Quicksand',   roll: 90,  bounce: 0,    keep: 0.02, lie: 0.55, err: 2.6, wedgeLie: 0.75 },
  deep:    { name: 'Deep Rough',  roll: 32,  bounce: 0.14, keep: 0.16, lie: 0.66, err: 2.6 },
  redrock: { name: 'Canyon Rock', hazard: 'oob' },
  straw:   { name: 'Pine Straw',  roll: 26,  bounce: 0.12, keep: 0.2,  lie: 0.84, err: 1.5 },
  road:    { name: 'Road',        roll: 6,   bounce: 0.55, keep: 0.6,  lie: 0.9,  err: 0.8 },
  native:  { name: 'Wiregrass',   roll: 34,  bounce: 0.12, keep: 0.15, lie: 0.72, err: 2.2 },
  water:   { name: 'Water',       hazard: 'water' },
  oob:     { name: 'Out of Bounds', hazard: 'oob' },
  void:    { name: 'The Void',    hazard: 'oob' },
};

// ---------- terrain: natural undulation away from the greens ----------
// Fairways and rough are never billiard-table flat. Every hole gets a smooth, deterministic height
// field (a few long, gentle swells in random directions, so you meet side slopes, uphill and downhill
// stretches, crowns and hollows) plus a raised or dished green complex. It is a pure function of the
// hole, so the server and every player's screen agree on it exactly. Greens keep their own contours
// (relief); tees are flat. Units: the gradient is the roll acceleration it causes, in yd/s².
export const TERRAIN = {
  default: { amp: 1.0, wave: 70 },
  mini: { amp: 0 }, city: { amp: 0.35, wave: 45 }, tropical: { amp: 0.9, wave: 75 }, desert: { amp: 1.1, wave: 60 },
  mountain: { amp: 1.3, wave: 80 }, fantasy: { amp: 0.85, wave: 70 }, coastal: { amp: 1.15, wave: 65 }, alpine: { amp: 1.35, wave: 85 },
  jungle: { amp: 1.0, wave: 60 }, canyon: { amp: 1.15, wave: 70 }, island: { amp: 0.8, wave: 70 }, championship: { amp: 1.05, wave: 75 },
  r_augusta: { amp: 1.35, wave: 95 }, r_pebble: { amp: 1.1, wave: 70 }, r_sawgrass: { amp: 0.7, wave: 80 }, r_standrews: { amp: 1.25, wave: 36 },
  r_scottsdale: { amp: 0.9, wave: 70 }, r_torrey: { amp: 1.15, wave: 75 }, r_bethpage: { amp: 1.4, wave: 80 }, r_pinehurst: { amp: 1.05, wave: 70 },
  r_riviera: { amp: 1.0, wave: 70 }, r_quailhollow: { amp: 1.2, wave: 85 }, r_harbourtown: { amp: 0.7, wave: 70 }, r_tpcboston: { amp: 1.1, wave: 70 },
  r_valhalla: { amp: 1.1, wave: 80 }, r_oakmont: { amp: 1.25, wave: 85 }, r_wingedfoot: { amp: 1.1, wave: 75 }, r_congressional: { amp: 1.25, wave: 85 },
};
const TCACHE = new WeakMap();
function hashStr(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
const smooth01 = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
export function terrainOf(hole) {
  if (!hole || typeof hole !== 'object') return null;
  if (TCACHE.has(hole)) return TCACHE.get(hole);
  const cfg = hole.terrain || TERRAIN[hole.theme] || TERRAIN.default;
  let T = null;
  if (!hole.mini && cfg.amp > 0 && !hole.flat) {
    const rng = mulberry32(hashStr(`${hole.id || hole.theme}|${hole.num}|${hole.name}`));
    const waves = [];
    for (let i = 0; i < 5; i++) {
      const lam = cfg.wave * (0.6 + rng() * 1.1), a = rng() * Math.PI * 2;
      const g = cfg.amp * (0.25 + rng() * 0.32); // this swell's steepest slope
      waves.push([Math.cos(a) * 2 * Math.PI / lam, Math.sin(a) * 2 * Math.PI / lam, rng() * Math.PI * 2, g * lam / (2 * Math.PI)]);
    }
    let green = null;
    const G = hole.greenShape || (hole.relief && { x: hole.relief.x, y: hole.relief.y, rx: hole.relief.rx, ry: hole.relief.ry });
    if (G) { // raised green complex (most) or a dell that gathers the ball (some)
      const sig = Math.max(G.rx, G.ry) + 11, sign = rng() < 0.72 ? 1 : -1;
      green = [G.x, G.y, sig, sign * cfg.amp * 1.7 * sig / 0.6065];
    }
    T = { waves, green, tee: hole.tee ? [hole.tee.x, hole.tee.y] : null };
  }
  TCACHE.set(hole, T);
  return T;
}
// gradient of the terrain height (points uphill); zero on greens and tee boxes
export function terrainGrad(hole, x, y) {
  const T = terrainOf(hole);
  if (!T) return { gx: 0, gy: 0 };
  let m = 1;
  if (hole.relief) m *= smooth01(0.9, 1.35, reliefLocal(hole.relief, x, y).e);
  if (T.tee) m *= smooth01(6, 16, Math.hypot(x - T.tee[0], y - T.tee[1]));
  if (m <= 0) return { gx: 0, gy: 0 };
  let gx = 0, gy = 0;
  for (const [kx, ky, ph, A] of T.waves) { const c = A * Math.cos(kx * x + ky * y + ph); gx += c * kx; gy += c * ky; }
  if (T.green) { const [cx, cy, sg, A] = T.green, dx = x - cx, dy = y - cy, q = Math.exp(-(dx * dx + dy * dy) / (2 * sg * sg)); gx += -A * q * dx / (sg * sg); gy += -A * q * dy / (sg * sg); }
  return { gx: gx * m, gy: gy * m };
}

// ---------- deterministic RNG ----------
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function gauss(rng) {
  let u = 0, v = 0;
  while (u === 0) u = rng();
  while (v === 0) v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

// ---------- dynamic wind ----------
// Every hole gets a base wind (speed + direction, set by the server when the hole starts) plus a
// deterministic gust pattern. windAt(hole, t) is a pure function of the hole clock, so the server
// simulation and every player's screen agree on the wind at any instant.
export const WIND = {
  // legacy constant-push factors (kept for reference; flight now uses the air-drag model below)
  CLUB: { driver: 1, wood: 0.95, iron: 0.72, wedge: 0.4, chip: 0.32, putter: 0 },
  // Air drag on the ball relative to the moving air: a = -C·(|v_rel|·v_rel − |v|·v). In calm air this is
  // zero (so club distances stay calibrated); with wind it gives a headwind that costs more than a
  // tailwind gives, a crosswind push that grows with ball speed and hang time, and gusts that change mid-flight.
  DRAG: 0.0125,
  HEAD: 1.15, TAIL: 0.62, CROSS: 1.3,
  MPH: 0.4889,                        // mph → yd/s
  // wind is lighter near the ground and full strength above the tree line (high shots feel it most)
  height: (z) => 0.5 + 0.5 * Math.min(1, Math.max(0, z) / 22),
  ROLL_K: 0.05,                       // a little push on a rolling ball (tailwind = more release)
  LEVELS: [[0, 'calm', 'Calm'], [3, 'light', 'Light'], [9, 'moderate', 'Moderate'], [16, 'strong', 'Strong'], [24, 'extreme', 'Extreme']],
};
// wind acceleration on a ball in the air (velocity v, height z) for wind w (mph)
export function windAccel(w, vx, vy, vz, z) {
  const f = WIND.height(z) * WIND.MPH, wx = w.x * f, wy = w.y * f;
  if (!wx && !wy) return { ax: 0, ay: 0, az: 0 };
  const rx = vx - wx, ry = vy - wy, vr = Math.hypot(rx, ry, vz), v0 = Math.hypot(vx, vy, vz), C = WIND.DRAG;
  let ax = -C * (vr * rx - v0 * vx), ay = -C * (vr * ry - v0 * vy);
  // a headwind also adds lift and spin-drag (the ball balloons and falls short); a tailwind knocks the
  // spin down and the ball flies flatter, so it helps less than a headwind hurts
  const hv = Math.hypot(vx, vy);
  if (hv > 0.5) {
    const ux = vx / hv, uy = vy / hv, along = ax * ux + ay * uy, k = along < 0 ? WIND.HEAD : WIND.TAIL;
    const px = ax - along * ux, py = ay - along * uy;            // the sideways push
    ax = along * k * ux + px * WIND.CROSS; ay = along * k * uy + py * WIND.CROSS;
  }
  return { ax, ay, az: 0 };
}
// a shaped shot "rides" a wind blowing the way it curves (more drift) and "holds" against one blowing
// the other way (less drift)
export function shapeWind(a, vx, vy, dir) {
  if (!dir) return a;
  const hv = Math.hypot(vx, vy) || 1, px = -vy / hv, py = vx / hv, lat = a.ax * px + a.ay * py;
  const k = lat * dir > 0 ? 0.15 : -0.15;
  return { ax: a.ax + px * lat * k, ay: a.ay + py * lat * k, az: a.az };
}
export function windLevel(mph) {
  let L = WIND.LEVELS[0];
  for (const l of WIND.LEVELS) if (mph >= l[0]) L = l;
  return { key: L[1], label: L[2] };
}
export function windAt(hole, t = 0) {
  const w = hole?.wind || { x: 0, y: 0 };
  const g = hole?.gust;
  if (!g) return { x: w.x, y: w.y, mph: Math.hypot(w.x, w.y) };
  const base = Math.hypot(w.x, w.y);
  if (base < 0.01) return { x: 0, y: 0, mph: 0 };
  const TAU = Math.PI * 2;
  // slow swell + sharper gust bursts, and the direction veers a little
  const swell = Math.sin(TAU * t / g.p1 + g.a);
  const burst = Math.max(0, Math.sin(TAU * t / g.p2 + g.b)) ** 3;
  const f = Math.max(0.35, 1 + g.amp * (0.45 * swell + 1.1 * burst - 0.25));
  const ang = Math.atan2(w.y, w.x) + g.veer * Math.sin(TAU * t / g.p3 + g.c);
  const mph = base * f;
  return { x: Math.cos(ang) * mph, y: Math.sin(ang) * mph, mph };
}
// strongest the gusts get on this hole (for the HUD "gusting to …")
export function windPeak(hole) {
  const w = hole?.wind; if (!w) return 0;
  const base = Math.hypot(w.x, w.y);
  return hole.gust ? base * (1 + hole.gust.amp * 1.3) : base;
}

// ---------- green landings ----------
// How firm each course's greens play (firm = more bounce & release, soft = checks up)
export const GREEN_FIRM = { tropical: 0.85, desert: 1.25, mountain: 1.0, city: 1.15, fantasy: 1.1, mini: 1 };
// Describe a green's conditions for the HUD (speed = stimp, firmness, moisture)
export function greenWords(c) {
  if (!c) return null;
  const sp = c.stimp >= 13 ? 'Lightning' : c.stimp >= 11.5 ? 'Fast' : c.stimp >= 9.5 ? 'Medium' : 'Slow';
  const fm = c.firm >= 1.2 ? 'Firm' : c.firm >= 0.95 ? 'Medium-firm' : c.firm >= 0.8 ? 'Receptive' : 'Soft';
  const ms = c.moist >= 0.65 ? 'Wet' : c.moist >= 0.35 ? 'Damp' : 'Dry';
  return { speed: sp, firm: fm, moist: ms };
}
// backspin each club puts on the ball (wedges grab, drivers release)
export const SPIN = { driver: 0.15, wood: 0.25, wood5: 0.3, hybrid3: 0.36, hybrid4: 0.42, iron: 0.5, wedge: 0.9, gap: 0.97, lob: 1.04, chip: 0.2, putter: 0 };
// low-flighted clubs skid and release after landing (bump-and-run chips most of all)
export const RELEASE = { driver: 1, wood: 1, wood5: 0.98, hybrid3: 1.04, hybrid4: 1.03, iron: 1, wedge: 1, gap: 0.97, lob: 0.92, chip: 1.6, putter: 1 };

// ---------- player-controlled spin ----------
// back: +1 = full backspin … −1 = full topspin · side: −1 curves the ball left … +1 right (screen terms).
// How much each club can put on the ball (wedges grab, drivers can only take spin off; putts: none).
export const SPIN_LIMIT = {
  driver: { back: 0.3, top: 0.5, side: 0.55 }, wood: { back: 0.4, top: 0.5, side: 0.5 }, wood5: { back: 0.45, top: 0.5, side: 0.5 },
  hybrid3: { back: 0.5, top: 0.55, side: 0.45 }, hybrid4: { back: 0.55, top: 0.5, side: 0.45 }, iron: { back: 0.7, top: 0.5, side: 0.4 },
  wedge: { back: 1, top: 0.35, side: 0.3 }, gap: { back: 1, top: 0.3, side: 0.3 }, lob: { back: 1, top: 0.25, side: 0.25 },
  chip: { back: 0.6, top: 1, side: 0.2 }, putter: { back: 0, top: 0, side: 0 },
};
const SIDESPIN_K = { driver: 10, wood: 9.5, wood5: 9, hybrid3: 8.5, hybrid4: 8, iron: 7, wedge: 4.5, gap: 4, lob: 3.5, chip: 2, putter: 0 }; // yd/s² sideways at full sidespin
// clamp what the player asked for to the club's limits (the server does this for every shot)
export function clampSpin(clubId, sp) {
  const Lm = SPIN_LIMIT[clubId] || SPIN_LIMIT.iron;
  const b = Number(sp?.back) || 0, sd = Number(sp?.side) || 0;
  const r = (v) => Math.round(v * 100) / 100;
  return { back: r(Math.max(-Lm.top, Math.min(Lm.back, b))), side: r(Math.max(-Lm.side, Math.min(Lm.side, sd))) };
}
// What the dialled-in spin actually does to this shot. You only get the spin you strike: a poor contact
// (quality < 1) loses some, and a bad lie (rough, sand) can't generate backspin — topspin is easier to find.
const NO_SPIN = { back: 0, side: 0, loft: 0, carry: 1, grab: 1, roll: 1, sideAcc: 0, wind: 1, kick: 0 };
export function spinFx(clubId, sp, fx, quality = 1) {
  const c = clampSpin(clubId, sp);
  if (clubId === 'putter' || (!c.back && !c.side)) return NO_SPIN;
  const q = Math.max(0.45, Math.min(1.1, quality));
  const back = c.back > 0 ? c.back * q * Math.sqrt(Math.max(0.1, fx?.spin ?? 1)) : c.back * Math.min(1, 0.4 + 0.6 * q);
  const side = c.side * q;
  return {
    back: Math.round(back * 100) / 100, side: Math.round(side * 100) / 100,
    loft: (back > 0 ? 3.5 * back : 3 * back) * Math.min(1, (CLUBS[clubId]?.loft || 30) / 30), // backspin climbs, topspin flies low (less so with low-lofted clubs)
    carry: 1 - 0.03 * Math.abs(back) - 0.02 * Math.abs(side), // spin is never free distance
    grab: back > 0 ? 1 + 1.0 * back : 1 + 0.85 * back,      // how hard it bites on landing
    roll: back > 0 ? 1 - 0.3 * back : 1 + 0.2 * -back,      // check-up vs release on every surface (roll compounds: keep it modest)
    sideAcc: side * (SIDESPIN_K[clubId] ?? 6),              // curve away from the start line
    wind: back > 0 ? 1 + 0.22 * back : 1 + 0.12 * back,     // a spinning, climbing ball rides the wind more
    kick: 0.05 * side,                                      // sidespin grabs and kicks sideways when it lands
  };
}

// ---------- geometry ----------
function distToSeg(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1, dy = y2 - y1;
  const l2 = dx * dx + dy * dy;
  let t = l2 > 0 ? ((px - x1) * dx + (py - y1) * dy) / l2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const cx = x1 + t * dx, cy = y1 + t * dy;
  return { d: Math.hypot(px - cx, py - cy), cx, cy, t };
}

// bounding boxes, computed once per shape (kept out of the shape object so it never goes over the wire)
const BBOX = new WeakMap();
function bboxOf(s) {
  let b = BBOX.get(s);
  // shapes can be moved after creation (course builders translate them), so the cache checks its source
  if (b && (s.pts ? b.p === s.pts && b.n === s.pts.length && b.px === s.pts[0][0] && b.py === s.pts[0][1] : b.x === s.x && b.y === s.y && b.a === (s.rx ?? s.r ?? s.w) && b.c === (s.ry ?? s.h))) return b;
  switch (s.g) {
    case 'ellipse': { const r = Math.max(s.rx, s.ry); b = [s.x - r, s.y - r, s.x + r, s.y + r]; break; }
    case 'circle': b = [s.x - s.r, s.y - s.r, s.x + s.r, s.y + s.r]; break;
    case 'rect': b = [s.x, s.y, s.x + s.w, s.y + s.h]; break;
    case 'poly': case 'path': {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, w = 0;
      for (const q of s.pts) { if (q[0] < x0) x0 = q[0]; if (q[0] > x1) x1 = q[0]; if (q[1] < y0) y0 = q[1]; if (q[1] > y1) y1 = q[1]; if (s.g === 'path' && q[2] > w) w = q[2]; }
      w /= 2; b = [x0 - w, y0 - w, x1 + w, y1 + w]; break;
    }
    default: b = [-Infinity, -Infinity, Infinity, Infinity];
  }
  if (s.pts) { b.p = s.pts; b.n = s.pts.length; b.px = s.pts[0]?.[0]; b.py = s.pts[0]?.[1]; } else { b.x = s.x; b.y = s.y; b.a = s.rx ?? s.r ?? s.w; b.c = s.ry ?? s.h; }
  BBOX.set(s, b);
  return b;
}
// trees bucketed in a coarse grid (built once per tree list) so collisions only test nearby trees
const TREE_CELL = 16, NONE = [], TGRID = new WeakMap();
function treeGrid(trees) {
  if (trees.length < 24) return null;
  let g = TGRID.get(trees);
  if (g) return g;
  g = { cells: new Map() };
  for (const tr of trees) {
    const r = (tr.r || 1) + 1.5;
    for (let cx = Math.floor((tr.x - r) / TREE_CELL); cx <= Math.floor((tr.x + r) / TREE_CELL); cx++)
      for (let cy = Math.floor((tr.y - r) / TREE_CELL); cy <= Math.floor((tr.y + r) / TREE_CELL); cy++) {
        const k = ((cx + 4096) << 13) | (cy + 4096);
        let a = g.cells.get(k); if (!a) g.cells.set(k, (a = [])); a.push(tr);
      }
  }
  TGRID.set(trees, g);
  return g;
}
export function inShape(s, x, y) {
  const b = bboxOf(s);
  if (x < b[0] || y < b[1] || x > b[2] || y > b[3]) return false;
  switch (s.g) {
    case 'ellipse': {
      const c = Math.cos(-(s.rot || 0)), sn = Math.sin(-(s.rot || 0));
      const dx = x - s.x, dy = y - s.y;
      const lx = dx * c - dy * sn, ly = dx * sn + dy * c;
      return (lx * lx) / (s.rx * s.rx) + (ly * ly) / (s.ry * s.ry) <= 1;
    }
    case 'circle': return (x - s.x) ** 2 + (y - s.y) ** 2 <= s.r * s.r;
    case 'rect': return x >= s.x && x <= s.x + s.w && y >= s.y && y <= s.y + s.h;
    case 'poly': {
      const p = s.pts; let inside = false;
      for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
        const xi = p[i][0], yi = p[i][1], xj = p[j][0], yj = p[j][1];
        if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
      }
      return inside;
    }
    case 'path': {
      const p = s.pts;
      for (let i = 0; i < p.length - 1; i++) {
        const r = distToSeg(x, y, p[i][0], p[i][1], p[i + 1][0], p[i + 1][1]);
        const w = (p[i][2] + (p[i + 1][2] - p[i][2]) * r.t) / 2;
        if (r.d <= w) return true;
      }
      return false;
    }
  }
  return false;
}

export function surfaceAt(hole, x, y) {
  if (x < -40 || y < -40 || x > hole.w + 40 || y > hole.h + 40) return hole.base === 'void' ? 'void' : 'oob';
  const sh = hole.shapes;
  for (let i = sh.length - 1; i >= 0; i--) if (inShape(sh[i], x, y)) return sh[i].s;
  return hole.base;
}

export function slopeAt(hole, x, y) {
  let sx = 0, sy = 0;
  if (hole.slopes) for (const z of hole.slopes) if (inShape(z, x, y)) { sx += z.sx; sy += z.sy; }
  if (hole.relief) { const g = reliefGrad(hole.relief, x, y); sx -= g.gx; sy -= g.gy; }
  const tg = terrainGrad(hole, x, y); sx -= tg.gx; sy -= tg.gy;
  return { sx, sy };
}

// ---------- green contours ----------
// A green's shape is a smooth height map: an overall tilt plus crowns/hollows ('b'), ridges and
// swales ('r') and tiers ('t'). The ball accelerates downhill: slope = -∇height (yd/s²).
// Server and every client evaluate the same function, so everyone sees the same breaks.
//   relief = { x, y, rx, ry, rot, t:[tx,ty], f:[[kind, x, y, s1, s2, amp, ang], …] }
function reliefLocal(R, x, y) {
  const dx = x - R.x, dy = y - R.y, c = Math.cos(-R.rot || 0), s = Math.sin(-R.rot || 0);
  const lx = dx * c - dy * s, ly = dx * s + dy * c;
  return { dx, dy, e: Math.hypot(lx / (R.rx + 5), ly / (R.ry + 5)) }; // e < 1: on the green / fringe
}
export function reliefHeight(R, x, y) {
  const { dx, dy, e } = reliefLocal(R, x, y);
  if (e > 1.15) return null;
  let h = -(R.t[0] * dx + R.t[1] * dy);
  for (const f of R.f) h += featH(f, x, y).h;
  return h;
}
function featH(f, x, y) {
  const [k, fx, fy, s1, s2, amp, ang] = f;
  const dx = x - fx, dy = y - fy;
  if (k === 'b') { // round crown (+) or hollow (-)
    const q = Math.exp(-(dx * dx + dy * dy) / (2 * s1 * s1));
    return { h: amp * q, gx: -amp * q * dx / (s1 * s1), gy: -amp * q * dy / (s1 * s1) };
  }
  const ca = Math.cos(ang), sa = Math.sin(ang);
  const u = dx * ca + dy * sa, v = -dx * sa + dy * ca; // u: across, v: along
  if (k === 'r') { // ridge (+) / swale (-), long axis along v
    const q = Math.exp(-(u * u) / (2 * s1 * s1) - (v * v) / (2 * s2 * s2));
    const du = -u / (s1 * s1), dv = -v / (s2 * s2);
    return { h: amp * q, gx: amp * q * (du * ca - dv * sa), gy: amp * q * (du * sa + dv * ca) };
  }
  // 't' tier: smooth step of height amp across u (upper tier where u > 0)
  const z = Math.max(-30, Math.min(30, u / s1)), sg = 1 / (1 + Math.exp(-z));
  const d = amp * sg * (1 - sg) / s1;
  return { h: amp * sg, gx: d * ca, gy: d * sa };
}
export function reliefGrad(R, x, y) {
  const { e } = reliefLocal(R, x, y);
  if (e >= 1.1) return { gx: 0, gy: 0 };
  let gx = -R.t[0], gy = -R.t[1];
  for (const f of R.f) { const g = featH(f, x, y); gx += g.gx; gy += g.gy; }
  const w = e < 0.85 ? 1 : (1.1 - e) / 0.25; // fades out across the fringe
  return { gx: gx * w, gy: gy * w };
}

export function surfRoll(hole, surfId) {
  const s = SURF[surfId];
  if (!s || s.hazard) return 10;
  return s.roll * (s.green ? hole.greenDecel || 1 : 1);
}

// ---------- moving obstacles ----------
// Returns geometry + velocity at time t (seconds since hole start).
export function moverState(m, t) {
  if (m.type === 'spinner') {
    const a = (m.a0 || 0) + m.speed * t;
    const blades = [];
    for (let k = 0; k < m.n; k++) {
      const ang = a + (k * Math.PI * 2) / m.n;
      blades.push({ x2: m.x + Math.cos(ang) * m.len, y2: m.y + Math.sin(ang) * m.len, ang });
    }
    return { x: m.x, y: m.y, a, blades };
  }
  if (m.type === 'slider') {
    const ph = (2 * Math.PI * t) / m.period + (m.phase || 0);
    const f = 0.5 - 0.5 * Math.cos(ph);
    const df = 0.5 * Math.sin(ph) * ((2 * Math.PI) / m.period);
    return {
      x: m.x1 + (m.x2 - m.x1) * f, y: m.y1 + (m.y2 - m.y1) * f,
      vx: (m.x2 - m.x1) * df, vy: (m.y2 - m.y1) * df, a: ph,
    };
  }
  if (m.type === 'orbit') {
    const a = (m.a0 || 0) + m.speed * t;
    return {
      x: m.cx + Math.cos(a) * m.R, y: m.cy + Math.sin(a) * m.R,
      vx: -Math.sin(a) * m.R * m.speed, vy: Math.cos(a) * m.R * m.speed, a,
    };
  }
  return { x: 0, y: 0 };
}

// ---------- collision helpers ----------
function bounceOff(b, nx, ny, rest, mvx = 0, mvy = 0) {
  const rvx = b.vx - mvx, rvy = b.vy - mvy;
  const vn = rvx * nx + rvy * ny;
  if (vn < 0) {
    b.vx = rvx - (1 + rest) * vn * nx + mvx;
    b.vy = rvy - (1 + rest) * vn * ny + mvy;
    return true;
  }
  // Moving obstacle pushes a resting ball
  if (mvx || mvy) {
    const mn = mvx * nx + mvy * ny;
    if (mn > 0 && vn < mn) { b.vx += (mn - vn) * nx * 1.1; b.vy += (mn - vn) * ny * 1.1; return true; }
  }
  return false;
}
function collideCircle(b, cx, cy, r, rest, mvx, mvy) {
  const dx = b.x - cx, dy = b.y - cy;
  const rr = r + BALL_R;
  const d2 = dx * dx + dy * dy;
  if (d2 >= rr * rr) return false;
  const d = Math.sqrt(d2) || 0.0001;
  const nx = dx / d, ny = dy / d;
  b.x = cx + nx * (rr + 0.01); b.y = cy + ny * (rr + 0.01);
  return bounceOff(b, nx, ny, rest, mvx, mvy) || true;
}
function collideSeg(b, x1, y1, x2, y2, thick, rest, mvx, mvy) {
  const r = distToSeg(b.x, b.y, x1, y1, x2, y2);
  const rr = thick / 2 + BALL_R;
  if (r.d >= rr) return false;
  let nx, ny;
  if (r.d > 0.0001) { nx = (b.x - r.cx) / r.d; ny = (b.y - r.cy) / r.d; }
  else { const l = Math.hypot(x2 - x1, y2 - y1) || 1; nx = -(y2 - y1) / l; ny = (x2 - x1) / l; }
  b.x = r.cx + nx * (rr + 0.01); b.y = r.cy + ny * (rr + 0.01);
  bounceOff(b, nx, ny, rest, mvx, mvy);
  return true;
}
function collideBox(b, cx, cy, hw, hh, rest, mvx, mvy) {
  const qx = Math.max(cx - hw, Math.min(b.x, cx + hw));
  const qy = Math.max(cy - hh, Math.min(b.y, cy + hh));
  let dx = b.x - qx, dy = b.y - qy;
  let d = Math.hypot(dx, dy);
  if (d >= BALL_R) return false;
  let nx, ny;
  if (d < 0.0001) { // centre inside the box: push out along the shallowest axis
    const px = hw - Math.abs(b.x - cx), py = hh - Math.abs(b.y - cy);
    if (px < py) { nx = Math.sign(b.x - cx) || 1; ny = 0; b.x = cx + nx * (hw + BALL_R + 0.01); }
    else { nx = 0; ny = Math.sign(b.y - cy) || 1; b.y = cy + ny * (hh + BALL_R + 0.01); }
  } else {
    nx = dx / d; ny = dy / d;
    b.x = qx + nx * (BALL_R + 0.01); b.y = qy + ny * (BALL_R + 0.01);
  }
  bounceOff(b, nx, ny, rest, mvx, mvy);
  return true;
}

// ---------- lies: where the ball sits decides how well you can strike it ----------
// dist: carry kept with each club · spin: backspin kept · disp: natural spray (deg) · pen: how much
// the lie magnifies a mistimed swing · loft: launch change (deg) · roll: extra release (flyers)
// hy: how much better a hybrid gets through this lie than an iron (rough: the sole glides through grass)
const CL = (driver, wood, iron, wedge, chip, hy = 0) => ({ driver, wood, iron, wedge, chip, putter: 1,
  wood5: Math.round((wood * 0.6 + iron * 0.4) * 1000) / 1000,
  hybrid3: Math.min(1, Math.round((wood * 0.35 + iron * 0.65 + hy) * 1000) / 1000),
  hybrid4: Math.min(1, Math.round((wood * 0.2 + iron * 0.8 + hy) * 1000) / 1000),
  gap: wedge, lob: wedge });
export const LIES = {
  tee:      { name: 'Tee', dist: CL(1, 1, 1, 1, 1), spin: 1, disp: 1.25, pen: 1, loft: 0, roll: 1 },
  fairway:  { name: 'Fairway', dist: CL(0.93, 1, 1, 1, 1), spin: 1, disp: 0.9, pen: 1, loft: 0, roll: 1 },
  fringe:   { name: 'Fringe', dist: CL(0.9, 0.97, 1, 1, 1), spin: 0.95, disp: 0.9, pen: 1, loft: 0, roll: 1 },
  light:    { name: 'Light rough', dist: CL(0.8, 0.88, 0.93, 0.95, 0.96, 0.03), spin: 0.7, disp: 1.4, pen: 1.15, loft: -1, roll: 1.15 },
  heavy:    { name: 'Heavy rough', dist: CL(0.55, 0.68, 0.8, 0.86, 0.86, 0.08), spin: 0.4, disp: 2.3, pen: 1.35, loft: -2, roll: 1.22, var: 0.045 },
  deep:     { name: 'Deep rough', dist: CL(0.3, 0.4, 0.58, 0.74, 0.78, 0.1), spin: 0.25, disp: 3.4, pen: 1.7, loft: 3, roll: 1.05, var: 0.07 },
  sand:     { name: 'Greenside bunker', dist: CL(0.25, 0.4, 0.62, 0.9, 0.86), spin: 0.7, disp: 1.7, pen: 1.4, loft: 2, roll: 1, var: 0.04 },
  fwbunker: { name: 'Fairway bunker', dist: CL(0.45, 0.72, 0.86, 0.86, 0.85, 0.02), spin: 0.75, disp: 1.8, pen: 1.4, loft: 0, roll: 1, var: 0.03 },
  pot:      { name: 'Pot bunker', dist: CL(0.2, 0.3, 0.45, 0.78, 0.74), spin: 0.6, disp: 2.2, pen: 1.6, loft: 5, roll: 1, var: 0.05 },
  plugged:  { name: 'Plugged in the sand', dist: CL(0.15, 0.25, 0.35, 0.55, 0.5), spin: 0.15, disp: 2.8, pen: 1.8, loft: 6, roll: 1.4, var: 0.09 },
};
const SHORT_GRASS = new Set(['fairway', 'fringe', 'tee', 'green', 'turf', 'carpet', 'ice']);
// is there short grass within a few yards? (first cut of rough vs the heavy stuff)
function nearShortGrass(hole, x, y, r = 5.5) {
  for (let k = 0; k < 10; k++) { const a = (k / 10) * Math.PI * 2; if (SHORT_GRASS.has(surfaceAt(hole, x + Math.cos(a) * r, y + Math.sin(a) * r))) return true; }
  return SHORT_GRASS.has(surfaceAt(hole, x + 2.5, y)) || SHORT_GRASS.has(surfaceAt(hole, x - 2.5, y));
}
// Read the lie of a ball at `pos` for a shot along `aim` (radians).
export function lieInfo(hole, pos, aim = -Math.PI / 2, opts = {}) {
  const surf = opts.surf || surfaceAt(hole, pos.x, pos.y);
  const s = SURF[surf] || SURF.rough;
  let key = surf, L;
  if (opts.isTee) key = 'tee';
  else if (surf === 'rough') key = nearShortGrass(hole, pos.x, pos.y) ? 'light' : 'heavy';
  else if (surf === 'sand' || surf === 'pot') {
    const toPin = hole.pin ? Math.hypot(hole.pin.x - pos.x, hole.pin.y - pos.y) : 0;
    key = opts.plugged ? 'plugged' : surf === 'pot' ? 'pot' : toPin > 45 ? 'fwbunker' : 'sand';
  }
  if (LIES[key]) L = { ...LIES[key] };
  else { // other ground (waste, pine straw, snow, rock, rooftop…): from the surface's own numbers
    const lie = s.lie ?? 1, w = s.wedgeLie ?? lie;
    L = { name: s.name, dist: CL(lie * 0.92, lie, lie, w, w, s.err ? 0.02 : 0), spin: s.green ? 1 : Math.max(0.3, 1 - (s.err || 0) * 0.25), disp: 0.9 + (s.err || 0) * 0.6, pen: 1 + (s.err || 0) * 0.18, loft: 0, roll: 1, var: (s.err || 0) * 0.015 };
  }
  L.key = key; L.surf = surf;
  // slope under the ball, relative to the shot: up > 0 = uphill lie, side > 0 = ground falls away to
  // the right (ball below the feet of a right-handed golfer) · both −1 … 1
  let up = 0, side = 0;
  if (!opts.isTee && !s.green && !hole.mini) {
    const tg = terrainGrad(hole, pos.x, pos.y), sl = { sx: -tg.gx, sy: -tg.gy };
    if (hole.slopes) for (const z of hole.slopes) if (inShape(z, pos.x, pos.y)) { sl.sx += z.sx; sl.sy += z.sy; }
    const ux = Math.cos(aim), uy = Math.sin(aim);
    up = Math.max(-1, Math.min(1, -(sl.sx * ux + sl.sy * uy) / 2.2));
    side = Math.max(-1, Math.min(1, (sl.sx * -uy + sl.sy * ux) / 2.2)) * (opts.hand === 'L' ? -1 : 1); // a lefty stands on the other side of the ball
  }
  L.up = Math.round(up * 100) / 100; L.side = Math.round(side * 100) / 100;
  // tight lie: closely mown grass near the green makes wedges and chips touchy
  L.tight = !opts.isTee && (surf === 'fairway' || surf === 'fringe') && !!hole.pin && Math.hypot(hole.pin.x - pos.x, hole.pin.y - pos.y) < 40;
  const notes = [];
  if (up > 0.22) notes.push('Uphill lie'); else if (up < -0.22) notes.push('Downhill lie');
  if (side > 0.22) notes.push('Ball below feet'); else if (side < -0.22) notes.push('Ball above feet');
  if (L.tight) notes.push('Tight lie');
  L.notes = notes;
  return L;
}
// everything a lie does to one club's shot
export function lieEffect(L, clubId) {
  if (clubId === 'putter' || !L) return { dist: 1, spin: 1, disp: 0.9, pen: 1, loft: 0, roll: 1, angle: 0, var: 0 }; // putts: green imperfections
  const up = L.up || 0, side = L.side || 0, a = Math.abs(side);
  let dist = L.dist[clubId] ?? 1, loft = L.loft || 0, disp = L.disp, pen = L.pen, roll = L.roll || 1;
  if (up > 0) { dist *= 1 - 0.08 * up; loft += 5 * up; roll *= 1 - 0.15 * up; }            // uphill: higher, shorter, stops
  else if (up < 0) { dist *= 1 + 0.025 * -up; loft += 4 * up; disp += 0.5 * -up; pen += 0.2 * -up; roll *= 1 + 0.2 * -up; } // downhill: lower, runs, harder to strike
  const sideK = cv({ driver: 3.2, wood: 3, wood5: 2.9, hybrid3: 2.6, hybrid4: 2.5, iron: 2.5, wedge: 1.8, gap: 1.7, lob: 1.6, chip: 1.2 }, clubId, 2);
  const angle = side * a * sideK;                                                            // below feet → push right, above → pull left
  disp += 0.45 * a; pen += 0.2 * a;
  if (L.tight && isWedgeish(clubId)) pen *= clubId === 'lob' ? 1.4 : 1.3; // a tight lie and a lot of loft: thin it or chunk it
  if (CLUBS[clubId]?.kind === 'hybrid' && /rough/i.test(L.name || '')) { disp *= 0.85; pen = 1 + (pen - 1) * 0.8; } // hybrids are the rescue clubs
  return { dist, spin: L.spin, disp, pen, loft, roll, angle, var: L.var || 0 };
}
// legacy helper: carry multiplier for a surface (rough counts as the heavy stuff)
export function lieMultiplier(surfId, clubId) {
  if (clubId === 'putter') return 1;
  const key = surfId === 'rough' ? 'heavy' : surfId;
  if (LIES[key]) return LIES[key].dist[clubId] ?? 1;
  const s = SURF[surfId];
  if (!s || s.hazard) return 1;
  if (s.wedgeLie && isWedgeish(clubId)) return s.wedgeLie;
  return s.lie;
}
export function puttMax(hole) { return hole.puttMax || CLUBS.putter.roll; }

// Launch velocity for a shot. Returns {vx, vy, vz, z0}
// ---------- shot shaping: straight / draw / fade ----------
// A draw (right-handed: starts right of the target line, curves right-to-left) flies a touch lower with
// less backspin, so it lands shallower and runs out. A fade (starts left, curves left-to-right) flies
// higher with more spin, lands softer and stops sooner. Neither is longer *and* better: each carries a
// little less than a stock straight shot; they exist to bend the ball round doglegs, trees and wind.
// For a left-handed golfer everything mirrors (a lefty's draw curves left-to-right).
export const SHAPES = {
  straight: { id: 'straight', name: 'Straight', curve: 0, carry: 1, loft: 0, spin: 1, roll: 1 },
  draw: { id: 'draw', name: 'Draw', curve: -1, carry: 0.985, loft: -1.5, spin: 0.85, roll: 1.1 },
  fade: { id: 'fade', name: 'Fade', curve: 1, carry: 0.98, loft: 1.5, spin: 1.15, roll: 0.9 },
};
export const SHAPE_CURVE = { driver: 17, wood: 15, wood5: 14, hybrid3: 13, hybrid4: 12, iron: 11, wedge: 6, gap: 5.5, lob: 5, chip: 2, putter: 0 }; // sideways yd/s² in flight
// +1: the ball curves to the right, -1: to the left, 0: straight
export function shapeDir(shape, hand = 'R') { const c = SHAPES[shape]?.curve || 0; return hand === 'L' ? -c : c; }

export function launch(hole, start, club, angle, power, opts = {}) {
  const surf = surfaceAt(hole, start.x, start.y);
  const pm = opts.powerMult || 1;
  if (club.id === 'putter') {
    const ref = Math.min(surfRoll(hole, surf), 12);
    const v = Math.sqrt(2 * ref * puttMax(hole) * power) * Math.sqrt(pm);
    return { vx: Math.cos(angle) * v, vy: Math.sin(angle) * v, vz: 0, z0: 0, surf };
  }
  const lie = opts.lie || lieInfo(hole, start, angle, { isTee: opts.isTee, plugged: opts.plugged, surf });
  const fx = lieEffect(lie, club.id);
  const sh = SHAPES[opts.shape] || SHAPES.straight, sd = shapeDir(opts.shape, opts.hand);
  const sf = spinFx(club.id, opts.spin, fx, opts.spinMult ?? 1);
  const carry = club.carry * power * fx.dist * pm * sh.carry * sf.carry;
  const th = (Math.max(6, club.loft + fx.loft + sh.loft + sf.loft) * Math.PI) / 180;
  const v = Math.sqrt((carry * GRAVITY) / Math.sin(2 * th));
  const vh = v * Math.cos(th), vz = v * Math.sin(th), z0 = opts.isTee ? hole.elev || 0 : 0;
  // shaped shots start on the far side of the line and curve back to it (in still air) by the landing
  let shapeAcc = 0;
  if (sd) {
    shapeAcc = sd * cv(SHAPE_CURVE, club.id, 8) * (opts.shapeMult ?? 1);
    const T = (vz + Math.sqrt(vz * vz + 2 * GRAVITY * z0)) / GRAVITY;
    angle += Math.asin(Math.max(-0.5, Math.min(0.5, (-0.5 * sd * cv(SHAPE_CURVE, club.id, 8) * T) / vh)));
  }
  return {
    vx: Math.cos(angle) * vh, vy: Math.sin(angle) * vh, vz,
    z0, surf, lie, fx, shapeAcc, shapeDir: sd, shapeSpin: sh.spin, shapeRoll: sh.roll, sf,
  };
}

// Putter power needed to roll `dist` yards along `angle` (inverse of the putt preview)
export function puttPowerFor(hole, start, angle, dist) {
  const surf = surfaceAt(hole, start.x, start.y);
  const ref = Math.min(surfRoll(hole, surf), 12);
  let need = 0;
  const ds = 0.2, cx = Math.cos(angle), cy = Math.sin(angle);
  for (let d = 0; d < dist; d += ds) need += 2 * surfRoll(hole, surfaceAt(hole, start.x + cx * d, start.y + cy * d)) * ds;
  return need / (2 * ref * puttMax(hole)); // v0² = 2·ref·max·p
}

// Predicted (no-collision) landing point — used for the aim guide.
export function predictLanding(hole, start, clubId, angle, power, opts = {}) {
  const club = CLUBS[clubId];
  const L = launch(hole, start, club, angle, power, opts);
  if (club.id === 'putter') {
    // roll out along the line, slowing at each surface's own rate (tee mat, fringe, green…)
    let v2 = L.vx * L.vx + L.vy * L.vy, d = 0;
    const ds = 0.2, cx = Math.cos(angle), cy = Math.sin(angle);
    while (v2 > 0 && d < 400) {
      const sid = surfaceAt(hole, start.x + cx * d, start.y + cy * d);
      if (SURF[sid]?.hazard) break;
      v2 -= 2 * surfRoll(hole, sid) * ds; d += ds;
    }
    return { x: start.x + cx * d, y: start.y + cy * d, t: 1, putt: true };
  }
  // fly the ball with the same flight model as the simulation (opts.calm: still air — the aim guide)
  const vz = L.vz, z0 = L.z0, dt = 1 / 120, t0 = opts.t0 || 0;
  let x = start.x, y = start.y, z = z0, vx = L.vx, vy = L.vy, v = vz, T = 0;
  while (T < MAX_SIM_T) {
    T += dt;
    const la = (L.shapeAcc || 0) + (L.sf?.sideAcc || 0);
    if (la) { const hv = Math.hypot(vx, vy) || 1, px = -vy / hv, py = vx / hv; vx += px * la * dt; vy += py * la * dt; }
    if (!opts.calm) { const a = shapeWind(windAccel(windAt(hole, t0 + T), vx, vy, v, z), vx, vy, L.shapeDir), wk = L.sf?.wind ?? 1; vx += a.ax * wk * dt; vy += a.ay * wk * dt; v += a.az * wk * dt; }
    v -= GRAVITY * dt; x += vx * dt; y += vy * dt; z += v * dt;
    if (z <= 0 && v < 0) break;
  }
  const ax = T > 0 ? (2 * (x - start.x - L.vx * T)) / (T * T) : 0, ay = T > 0 ? (2 * (y - start.y - L.vy * T)) / (T * T) : 0;
  return { x, y, t: T, vz, z0, vx: L.vx, vy: L.vy, ax, ay, lie: L.lie };
}

// ---------- swing meter → shot (skill-based) ----------
// The player privately aims at a spot; that sets the IDEAL point on the power bar. The tap stops the
// needle at `pos` (0 … 1.15). How far from the ideal point decides the strike — in tiers that get
// wider away from the ideal point (half-widths, in units of a full 0→100 % swing):
//   PERFECT ≤ 0.0125 · GREAT ≤ 0.034 · GOOD ≤ 0.062 · EARLY / LATE ≤ 0.105 · POOR beyond
// (with an iron's 1.4 s sweep that is ±15 ms for PERFECT, ±41 ms GREAT, ±75 ms GOOD, ±128 ms EARLY/LATE)
// Long clubs have tighter windows than wedges and putts. Stopping early loses distance; stopping
// late is an OVERSWING: it never adds distance — it costs accuracy, contact, spin and, when severe,
// distance too, and curves the ball (slice while the needle was still climbing, hook on the way back).
// PERFECT power + a PURE direction tap = "PERFECT PERFECT".
export const SWING = {
  MAX: 1.15,
  ZONES: { perfect: 0.0125, great: 0.034, good: 0.062, miss: 0.105 },
  CLUBZ: { driver: 0.88, wood: 0.92, wood5: 0.94, hybrid3: 0.97, hybrid4: 0.99, iron: 1, wedge: 1.08, gap: 1.09, lob: 1.1, chip: 1.15, putter: 1.2 }, // window size by club
  // legacy names (older clients): PERFECT/GOOD half-widths
  PERFECT: 0.0125, GOOD: 0.062,
  LIE: { rough: 1.3, sand: 1.6, waste: 1.4, beach: 1.4, rock: 1.3 },
  CURVE: { driver: 16, wood: 14, wood5: 13, hybrid3: 12, hybrid4: 11.5, iron: 11, wedge: 7, gap: 6.5, lob: 6, chip: 4, putter: 0 },
  DISTVAR: { driver: 0.018, wood: 0.02, wood5: 0.02, hybrid3: 0.021, hybrid4: 0.021, iron: 0.022, wedge: 0.03, gap: 0.033, lob: 0.038, chip: 0.055, putter: 0.02 }, // natural carry variation (touch shots vary most)
  ANGLE: { driver: 1.6, wood: 1.35, wood5: 1.25, hybrid3: 1.12, hybrid4: 1.06, iron: 1, wedge: 0.8, gap: 0.78, lob: 0.78, chip: 0.6, putter: 0.55 },   // how far a mistimed swing strays (a putt mostly loses pace, not line)
};
export const GRADES = ['perfect', 'great', 'good', 'early', 'late', 'poor'];
export function swingZones(clubId = 'iron') {
  const k = cv(SWING.CLUBZ, clubId, 1), Z = SWING.ZONES;
  return { perfect: Z.perfect * k, great: Z.great * k, good: Z.good * k, miss: Z.miss * k };
}
export function swingGrade(pos, target, clubId = 'iron') {
  const off = pos - target, a = Math.abs(off), Z = swingZones(clubId);
  if (a <= Z.perfect) return 'perfect';
  if (a <= Z.great) return 'great';
  if (a <= Z.good) return 'good';
  if (a <= Z.miss) return off < 0 ? 'early' : 'late';
  return 'poor';
}
// dir: which way the needle was travelling when tapped (+1 climbing, -1 coming back) — slice vs hook
// lie: a surface id (legacy) or a lieEffect() object · opts.pure: the direction tap was pure
export function swingEffect(clubId, pos, target, dir = 1, lie = 'fairway', opts = {}) {
  pos = Math.max(clubId === 'putter' ? 0.004 : 0.02, Math.min(SWING.MAX, Number(pos) || 0));
  target = Math.max(clubId === 'putter' ? 0.006 : 0.03, Math.min(1, Number(target) || 1));
  const off = pos - target, a = Math.abs(off), Z = swingZones(clubId);
  const grade = swingGrade(pos, target, clubId);
  const pen = typeof lie === 'object' && lie ? lie.pen || 1 : SWING.LIE[lie] || 1;
  const K = cv(SWING.ANGLE, clubId, 1), side = dir < 0 ? -1 : 1, putt = clubId === 'putter';
  const ramp = (v, a0, a1) => Math.max(0, Math.min(1, (v - a0) / (a1 - a0)));
  let power = target, angleDeg = 0, curve = 0, rollMult = 1, spin = 1, scatter = 1;
  const flags = [];
  if (grade === 'perfect') { spin = 1.08; scatter = 0.7; }
  else if (off < 0) { // early: the needle was stopped short of the ideal point
    power = target + (off + Z.perfect) * (putt ? 1 : 0.95);                   // short, by how early
    angleDeg = (0.6 + 2.4 * ramp(a, Z.perfect, Z.miss) + 2.6 * ramp(a, Z.miss, Z.miss * 2.4)) * K * (putt ? 1 : 0.85);
    if (grade === 'great') { spin = 1; scatter = 1; }
    else if (grade === 'good') { spin = 0.95; scatter = 1.3; }
    else if (grade === 'early') { spin = 0.85; scatter = 1.8; flags.push('short'); }
    else { spin = 0.6; scatter = 2.8; rollMult = 1.1; curve = 0.15 * side; flags.push('poor', 'short'); }
  } else { // late: the needle ran past the ideal point → overswing
    const over = ramp(a, Z.great, Z.miss * 2.6);                               // 0 … 1 severity
    power = Math.min(1, target * (1 + 0.25 * (Math.min(a, Z.great) - Z.perfect))) * (1 - 0.32 * over * over); // never longer; severe = shorter
    angleDeg = side * (0.6 + 2.6 * ramp(a, Z.perfect, Z.miss) + 3.4 * ramp(a, Z.miss, Z.miss * 2.6)) * K;
    curve = side * (0.1 + 0.55 * over) * (a > Z.great ? 1 : 0.4);
    rollMult = 1 + 0.15 * over;
    spin = grade === 'great' ? 1 : grade === 'good' ? 0.92 : grade === 'late' ? 0.8 : 0.55;
    scatter = grade === 'great' ? 1 : grade === 'good' ? 1.35 : grade === 'late' ? 1.9 : 2.8;
    if (a > Z.great) flags.push('overswing');
    if (grade === 'late' || grade === 'poor') flags.push('accuracy');
    if (grade === 'poor') flags.push('poor');
  }
  // a hard lie magnifies every mistake
  if (grade !== 'perfect') { angleDeg *= pen; curve *= pen; scatter *= Math.sqrt(pen); if (off < 0) power = target - (target - power) * Math.min(1.6, pen); }
  if (putt) { // putting: distance error relative to the length of the putt (a short putt needs a short stroke)
    curve = 0; rollMult = 1; spin = 1;
    const k = Math.max(0.3, Math.min(1, 0.3 + target * 2.2));
    power = target + (power - target) * k;
  }
  if (opts.laser) { angleDeg = 0; curve = 0; }
  const pp = grade === 'perfect' && !!opts.pure;
  if (pp) { spin = 1.12; scatter = 0.5; }
  // a shaped shot needs a clean strike too: early = it hangs out on its start line, late = over-cooked
  const shapeMult = grade === 'perfect' ? 1 : off < 0 ? Math.max(0.5, 1 + off * 4) : Math.min(1.7, 1 + off * 5);
  return { power: Math.max(putt ? 0.004 : 0.02, power), angleDeg, curve, rollMult, grade, pp, spin, scatter, flags, shapeMult, off: Math.round(off * 1000) / 1000 };
}

// ---------- directional meter (before the power meter) ----------
// The needle swings left ↔ right across -1 … +1; the middle is the line you aimed. PURE (dead centre)
// holds the line exactly; the rest of CENTER drifts a fraction of a degree; LEFT/RIGHT bends it more,
// FAR a lot.
export const AIMDIR = {
  PURE: 0.028, CENTER: 0.12, SLIGHT: 0.42,
  MAX: { driver: 10, wood: 8.5, wood5: 8, hybrid3: 7.3, hybrid4: 7, iron: 6.5, wedge: 5, gap: 5, lob: 5, chip: 4, putter: 4.5 }, // degrees at the far edge
};
export function aimDirGrade(d) {
  const a = Math.abs(d);
  if (a <= AIMDIR.PURE) return 'pure';
  if (a <= AIMDIR.CENTER) return 'center';
  if (a <= AIMDIR.SLIGHT) return d < 0 ? 'slight-left' : 'slight-right';
  return d < 0 ? 'far-left' : 'far-right';
}
export function aimDirEffect(clubId, d, opts = {}) {
  d = Math.max(-1, Math.min(1, Number(d) || 0));
  const a = Math.abs(d), M = cv(AIMDIR.MAX, clubId, 6);
  if (a <= AIMDIR.PURE || opts.laser) return { angleDeg: 0, grade: opts.laser ? 'pure' : aimDirGrade(d), d };
  if (a <= AIMDIR.CENTER) return { angleDeg: Math.sign(d) * ((a - AIMDIR.PURE) / (AIMDIR.CENTER - AIMDIR.PURE)) * 0.09 * M, grade: 'center', d };
  const k = Math.pow((a - AIMDIR.CENTER) / (1 - AIMDIR.CENTER), 1.2);
  return { angleDeg: Math.sign(d) * (0.09 * M + k * 0.91 * M), grade: aimDirGrade(d), d };
}

// ---------- the simulation ----------
/**
 * Simulate a shot to rest.
 * shot: {club, angle, power}; opts: {t0, rng, isTee, powerMult, noError, cupMult}
 * Returns {path:[[x,y,z]...], events, result:'rest'|'holed'|'water'|'oob', end, landing, errDeg, duration}
 */
export function simulateShot(hole, start, shot, opts = {}) {
  const club = CLUBS[shot.club] || CLUBS.iron;
  const rng = opts.rng || Math.random;
  const startSurf = surfaceAt(hole, start.x, start.y);
  const sdef = SURF[startSurf] || SURF.rough;
  const lie = opts.lieInfo || lieInfo(hole, start, shot.angle, { isTee: opts.isTee, plugged: opts.plugged, surf: startSurf, hand: opts.hand });
  const fx = lieEffect(lie, club.id);
  let power = Math.max(club.id === 'putter' ? 0.004 : 0.02, Math.min(1, shot.power)) * (opts.distMult || 1);

  // accuracy. Swing-meter shots (opts.scatter): the strike and the lie decide everything; only a small
  // natural variation is added (larger from bad lies and bad strikes). Older/bot shots: the classic spray.
  let errStd, distStd;
  if (opts.scatter !== undefined) {
    errStd = fx.disp * cv(SWING.ANGLE, club.id, 1) * opts.scatter * 0.6;
    distStd = (cv(SWING.DISTVAR, club.id, 0.02) + (club.id === 'putter' ? 0 : fx.var)) * Math.sqrt(opts.scatter);
  } else {
    errStd = (club.err * power * power + (club.id === 'putter' ? 0.15 : 1) * (sdef.err || 0)) * 0.6;
    distStd = club.id === 'putter' ? 0 : fx.var;
  }
  if (opts.noError) errStd = distStd = 0;
  const errDeg = gauss(rng) * errStd;
  if (distStd) power *= 1 + Math.max(-2.2, Math.min(2.2, gauss(rng))) * distStd;
  const sideDeg = opts.noLieAngle ? 0 : fx.angle * (opts.hand === 'L' ? -1 : 1); // sidehill lie: below feet → push, above → pull (mirrored for lefties)
  const angle = shot.angle + ((errDeg + (opts.angleDeg || 0) + sideDeg) * Math.PI) / 180;
  const curveA = (opts.curve || 0) * cv(SWING.CURVE, club.id, 10); // sideways yd/s² while airborne
  const rollMult0 = (opts.rollMult || 1) * (club.id === 'putter' ? 1 : fx.roll);

  const L = launch(hole, start, club, angle, power, { ...opts, lie });
  const shapeA = L.shapeAcc || 0, shapeD = L.shapeDir || 0, sf = L.sf || NO_SPIN; // putts: no player spin
  const rollMult = rollMult0 * (L.shapeRoll || 1) * sf.roll;
  const sideA = sf.sideAcc; // player sidespin: bends the ball away from its start line (no start-line correction, unlike a draw/fade)
  const b = { x: start.x, y: start.y, z: L.z0, vx: L.vx, vy: L.vy, vz: L.vz };
  let mode = club.id === 'putter' ? 'roll' : 'air';
  const t0 = opts.t0 || 0;
  // the ball's centre has to get well over the hole to drop (it can ride the edge and lip out)
  const cupR = (hole.cupR || 0.55) * (hole.mini ? 1 : 0.9) * (opts.cupMult || 1);
  // fastest a centred ball can be going and still drop: about what would roll ~1.8 yd (5 ft) past the hole
  const capture = hole.mini ? 13 : Math.sqrt(2 * surfRoll(hole, surfaceAt(hole, hole.pin.x, hole.pin.y)) * 2.6); // ≈ a centred putt that would finish ~2 yd (6–7 ft) past the hole still drops
  const isPutt = club.id === 'putter';
  // green-landing inputs: backspin (club × strike × lie) and how firm this course's greens are
  const spin = cv(SPIN, club.id, 0.4) * fx.spin * (opts.spinMult || 1) * (L.shapeSpin || 1);
  let spinLeft = spin;                           // backspin is mostly used up by the first bite
  const cond = hole.cond || {};
  const firm = cond.firm ?? hole.greenFirm ?? GREEN_FIRM[hole.theme] ?? 1;
  const moist = cond.moist ?? 0.3;
  const greenFast = 1 / (hole.greenDecel || 1);  // > 1 on quick greens
  let apex = 0, greenLand = null;
  const clampG = (v) => Math.max(-2.2, Math.min(2.2, v));

  const path = [[r2(b.x), r2(b.y), r2(b.z)]];
  const events = [];
  const lastEv = {};
  const ev = (type, extra = {}) => {
    const now = t;
    if (lastEv[type] !== undefined && now - lastEv[type] < 0.35) return;
    lastEv[type] = now;
    events.push({ t: r2(now), type, x: r2(b.x), y: r2(b.y), ...extra });
  };

  let t = 0, step = 0, result = 'rest', landing = null, lipped = false, portalCool = 0, padCool = 0, plugged = false, skipCup = false;
  const trees = hole.trees || [], walls = hole.walls || [], boxes = hole.boxes || [];
  const bumpers = hole.bumpers || [], movers = hole.movers || [], pads = hole.pads || [], portals = hole.portals || [];

  const tgrid = treeGrid(trees);
  const obstacles = () => {
    const z = b.z;
    const near = tgrid ? tgrid.cells.get(((Math.floor(b.x / TREE_CELL) + 4096) << 13) | (Math.floor(b.y / TREE_CELL) + 4096)) || NONE : trees;
    for (const tr of near) {
      if (z < tr.h) {
        const r = z < 1.2 ? Math.max(0.6, tr.r * 0.38) : tr.r;
        if (collideCircle(b, tr.x, tr.y, r, z < 1.2 ? 0.45 : 0.22)) {
          if (z > 1.2) { b.vz *= 0.3; b.vx *= 0.55; b.vy *= 0.55; }
          ev('tree', { kind: tr.kind });
        }
      }
    }
    for (const w of walls) if (z < w.h && collideSeg(b, w.x1, w.y1, w.x2, w.y2, w.t || 0.6, w.rest ?? 0.72)) ev('wall');
    for (const bx of boxes) if (z < bx.h && collideBox(b, bx.x, bx.y, bx.hw, bx.hh, 0.5)) ev('box', { kind: bx.kind });
    for (const bp of bumpers) if (z < (bp.h || 1.5) && collideCircle(b, bp.x, bp.y, bp.r, bp.rest || 1.25)) ev('bumper', { kind: bp.kind });
    for (const m of movers) {
      if (m.deco || z >= (m.h || 1.5)) continue; // scenery-only flyers never touch the ball
      const st = moverState(m, t0 + t);
      let hit = false;
      if (m.type === 'spinner') {
        for (const bl of st.blades) {
          const r = distToSeg(b.x, b.y, m.x, m.y, bl.x2, bl.y2);
          const rad = Math.hypot(r.cx - m.x, r.cy - m.y);
          const tx = -Math.sin(bl.ang) * m.speed * rad, ty = Math.cos(bl.ang) * m.speed * rad;
          if (collideSeg(b, m.x, m.y, bl.x2, bl.y2, m.w || 0.8, 0.6, tx, ty)) hit = true;
        }
      } else if (m.shape === 'box') {
        hit = collideBox(b, st.x, st.y, m.hw, m.hh, 0.6, st.vx, st.vy);
      } else {
        hit = collideCircle(b, st.x, st.y, m.r, 0.6, st.vx, st.vy);
      }
      if (hit) { ev('mover', { kind: m.kind }); if (z > 1) { b.vz = Math.min(b.vz, 0) * 0.3; b.vx *= 0.6; b.vy *= 0.6; } }
    }
  };

  while (t < MAX_SIM_T) {
    t += SIM_DT; step++;
    if (portalCool > 0) portalCool -= SIM_DT;
    if (padCool > 0) padCool -= SIM_DT;

    if (mode === 'air') {
      if (curveA || shapeA || sideA) { // hook/slice + shot shape + sidespin: push sideways relative to the direction of travel (+ = right)
        const hv = Math.hypot(b.vx, b.vy) || 1, px = -b.vy / hv, py = b.vx / hv, la = curveA + (landing ? 0 : shapeA + sideA);
        b.vx += px * la * SIM_DT; b.vy += py * la * SIM_DT;
      }
      if (b.z > apex) apex = b.z;
      const wa = shapeWind(windAccel(windAt(hole, t0 + t), b.vx, b.vy, b.vz, b.z), b.vx, b.vy, shapeD), wk = landing ? 1 : sf.wind; // gusts keep changing while the ball flies
      b.vx += wa.ax * wk * SIM_DT; b.vy += wa.ay * wk * SIM_DT; b.vz += (wa.az * wk - GRAVITY) * SIM_DT;
      b.x += b.vx * SIM_DT; b.y += b.vy * SIM_DT; b.z += b.vz * SIM_DT;
      obstacles();
      if (b.z <= 0) {
        b.z = 0;
        const sId = surfaceAt(hole, b.x, b.y);
        const s = SURF[sId];
        if (!landing) {
          landing = { x: r2(b.x), y: r2(b.y), surf: sId };
          if ((shapeD || sf.kick) && !isPutt) { const a = shapeD * 0.09 + sf.kick, c = Math.cos(a), sn = Math.sin(a), vx = b.vx * c - b.vy * sn; b.vy = b.vx * sn + b.vy * c; b.vx = vx; } // the shape / sidespin keeps working after it lands
        }
        if (s.hazard) { result = s.hazard; ev(s.hazard === 'water' ? 'splash' : 'oob'); break; }
        const hs = Math.hypot(b.vx, b.vy);
        const dc = Math.hypot(b.x - hole.pin.x, b.y - hole.pin.y);
        if (dc < cupR * (hole.mini ? 1.25 : 0.85) && hs < (hole.mini ? 40 : 10)) { result = 'holed'; b.x = hole.pin.x; b.y = hole.pin.y; ev('dunk'); break; }
        if (!hole.mini && dc < cupR * 1.1) { skipCup = true; ev('flag'); } // came in too hot: hits the flagstick/rim and hops past
        // steeper landings check up more (wedges stop, drivers release)
        const sinA = -b.vz / Math.hypot(hs, b.vz);
        if (s.green && !isPutt && hs > 0.5) {
          // ---- green landing: speed, angle, height, spin, firmness, moisture, speed, slope, wind ----
          const ux = b.vx / hs, uy = b.vy / hs;
          const sl = slopeAt(hole, b.x, b.y);
          const along = sl.sx * ux + sl.sy * uy;      // + = landing on a downslope (runs away)
          const cross = -sl.sx * uy + sl.sy * ux;     // + = slope falls to the right
          const n1 = clampG(gauss(rng)), n2 = clampG(gauss(rng)), n3 = clampG(gauss(rng));
          const feff = firm * (1 - 0.3 * moist);       // wet greens play softer
          const wl = windAt(hole, t0 + t), head = -(wl.x * ux + wl.y * uy); // into-wind shots land steeper & spin more
          const hgt = Math.max(0.4, Math.min(1.5, apex / 18));
          let grab = Math.max(0, Math.min(1.5, (spinLeft * (0.4 + 0.9 * sinA) * (0.75 + 0.3 * hgt) * (1 + 0.35 * moist) * (1 + 0.01 * head)) / feff));
          if (sf.grab !== 1) grab = Math.max(0, Math.min(2.4, grab * sf.grab)); // the player's own back / topspin
          let keep = s.keep * (1 - 0.55 * sinA) * Math.pow(feff, 0.7) * (1 - 0.5 * Math.min(1, grab)) * (1 + 0.08 * along) * Math.pow(greenFast, 0.35) * cv(RELEASE, club.id, 1) * (1 + 0.1 * n1) * rollMult;
          let bounce = s.bounce * feff * (1 + 0.12 * n3) * (1 - 0.35 * Math.min(1, grab)) * (1 - 0.05 * along) * (0.8 + 0.4 * (1 - sinA));
          const kick = (0.06 * cross + 0.03 * n3) * Math.min(1, hs / 25);
          let kind = null;
          if (!greenLand) greenLand = { x: b.x, y: b.y, ux, uy };
          if (grab > 1.0 && sinA > 0.6 && hs < 50 && n2 > -1.1) {
            // big backspin on a steep landing: it bites and zips back toward you
            const back = Math.min(7, (grab - 0.95) * hs * 0.33 * (1 + 0.12 * n1) * (1 - 0.08 * along));
            keep = -back / hs; bounce *= 0.55; kind = 'spinback';
          } else {
            if (n2 > 1.3) { keep *= 1.25; kind = 'release'; }              // hot, firm spot: skips forward
            else if (n2 < -1.3 && grab > 0.3) { keep *= 0.6; kind = 'bite'; } // soft spot: bites
          }
          keep = kind === 'spinback' ? keep : Math.max(0.03, Math.min(0.92, keep));
          bounce = Math.max(0.04, bounce);
          const c = Math.cos(kick), sn = Math.sin(kick);
          const vx = b.vx * c - b.vy * sn, vy = b.vx * sn + b.vy * c;
          const out = Math.abs(keep * hs), hop = -b.vz * bounce;
          if (!kind) kind = out < 2.5 ? 'hold' : grab > 0.85 && out < 7 ? 'check' : Math.abs(kick) > 0.07 ? 'kick' : hop > 5 && out > 9 ? 'hop' : out > 15 ? 'release' : 'land';
          ev('land', { surf: sId, v: r2(-b.vz), green: kind, side: kick > 0 ? 1 : -1 });
          b.vz = hop;
          b.vx = vx * keep; b.vy = vy * keep;
          spinLeft *= 0.25;
        } else {
          ev('land', { surf: sId, v: r2(-b.vz) });
          // the ground's slope where it lands: into an upslope it stops, onto a downslope it races on
          const sl = slopeAt(hole, b.x, b.y), along = hs > 0.5 ? (sl.sx * b.vx + sl.sy * b.vy) / hs : 0;
          const keep = Math.min(0.95, s.keep * (1 - 0.7 * sinA) * rollMult * Math.max(0.7, Math.min(1.3, 1 + 0.1 * along)));
          // a steep, fast drop into soft sand buries the ball ("fried egg")
          if ((sId === 'sand' || sId === 'pot') && !isPutt && sinA > 0.66 && -b.vz > 26 && rng() < 0.12 + 0.3 * Math.min(1, (-b.vz - 26) / 14)) { plugged = true; ev('plug'); b.vx = b.vy = 0; b.vz = 0; mode = 'roll'; continue; }
          b.vz = -b.vz * s.bounce;
          b.vx *= keep; b.vy *= keep;
          b.vx += sl.sx * 0.8; b.vy += sl.sy * 0.8;                 // each bounce kicks the ball toward the low side
        }
        if (b.vz < 2.5) { b.vz = 0; mode = 'roll'; }
      }
    } else {
      const sId = surfaceAt(hole, b.x, b.y);
      const s = SURF[sId];
      if (s.hazard) { result = s.hazard; ev(s.hazard === 'water' ? 'splash' : 'oob'); break; }

      // pads & portals
      if (padCool <= 0) for (const p of pads) {
        if ((b.x - p.x) ** 2 + (b.y - p.y) ** 2 > p.r * p.r) continue;
        const sp = Math.hypot(b.vx, b.vy);
        if (p.type === 'jump') {
          const dx = p.dx ?? b.vx / (sp || 1), dy = p.dy ?? b.vy / (sp || 1);
          const hsp = Math.max(sp, p.min || 0);
          b.vx = dx * hsp; b.vy = dy * hsp; b.vz = p.power; mode = 'air'; b.z = 0.01;
          ev('jump'); padCool = 0.4; break;
        } else if (p.type === 'boost') {
          const ns = Math.max(sp, p.power);
          b.vx = p.dx * ns; b.vy = p.dy * ns; ev('boost'); padCool = 0.5; break;
        }
      }
      if (mode === 'air') continue;
      if (portalCool <= 0) for (const pr of portals) {
        if ((b.x - pr.a.x) ** 2 + (b.y - pr.a.y) ** 2 <= pr.r * pr.r) {
          const sp = Math.max(Math.hypot(b.vx, b.vy), 4);
          const dx = pr.dx ?? b.vx / sp, dy = pr.dy ?? b.vy / sp;
          path.push([r2(b.x), r2(b.y), 0, 1]); // marker: teleport
          b.x = pr.b.x + dx * (pr.r + 0.6); b.y = pr.b.y + dy * (pr.r + 0.6);
          b.vx = dx * sp; b.vy = dy * sp;
          ev('portal'); portalCool = 0.8;
          path.push([r2(b.x), r2(b.y), 0, 1]);
          break;
        }
      }

      const roll = surfRoll(hole, sId) / rollMult;
      const sl = slopeAt(hole, b.x, b.y);
      b.vx += sl.sx * SIM_DT; b.vy += sl.sy * SIM_DT;
      let sp = Math.hypot(b.vx, b.vy);
      if (!isPutt && sp > 0.5) { // wind nudges the rollout of full shots (never putts)
        const w = windAt(hole, t0 + t);
        b.vx += w.x * WIND.ROLL_K * SIM_DT; b.vy += w.y * WIND.ROLL_K * SIM_DT;
        sp = Math.hypot(b.vx, b.vy);
      }
      const ns = Math.max(0, sp - roll * SIM_DT);
      if (sp > 0) { b.vx *= ns / sp; b.vy *= ns / sp; }
      sp = ns;
      b.x += b.vx * SIM_DT; b.y += b.vy * SIM_DT;
      obstacles();

      // cup
      const dcx = hole.pin.x - b.x, dcy = hole.pin.y - b.y;
      const dc = Math.hypot(dcx, dcy);
      if (skipCup && dc > cupR * 1.3) skipCup = false;
      if (hole.mini) {
        if (dc < cupR) {
          if (sp < capture) { result = 'holed'; b.x = hole.pin.x; b.y = hole.pin.y; ev('cup'); break; }
          if (!lipped) { lipped = true; const rot = (dcx * b.vy - dcy * b.vx > 0 ? 1 : -1) * 0.7, c = Math.cos(rot), sn = Math.sin(rot), vx = b.vx * c - b.vy * sn, vy = b.vx * sn + b.vy * c; b.vx = vx * 0.55; b.vy = vy * 0.55; ev('lip'); }
        } else {
          if (dc > cupR * 1.6) lipped = false;
          if (dc < cupR * 2.2 && sp < 5) { b.vx += (dcx / dc) * 3 * SIM_DT; b.vy += (dcy / dc) * 3 * SIM_DT; }
        }
      } else if (dc < cupR && !skipCup) {
        // Entering the hole. How centred the line is (q: 1 dead centre → 0 at the very edge) sets how fast
        // it may be going and still drop: well-paced putts fall even a little off-centre; firm ones need
        // to be centred; too fast and it lips or hops over.
        const miss = Math.abs(dcx * b.vy - dcy * b.vx) / (sp || 1), q = Math.max(0, 1 - (miss / cupR) ** 2);
        const capNow = capture * (0.5 + 0.5 * q);
        if (sp < capNow) { result = 'holed'; b.x = hole.pin.x; b.y = hole.pin.y; ev('cup'); break; }
        // a lip-out: the rim swings it round and spits it out (never to come back and circle)
        const side = dcx * b.vy - dcy * b.vx > 0 ? 1 : -1, over = Math.min(1, (sp - capNow) / capture);
        const rot = side * (0.25 + 0.75 * (1 - q)) * (1 - 0.5 * over), c = Math.cos(rot), sn = Math.sin(rot);
        const vx = b.vx * c - b.vy * sn, vy = b.vx * sn + b.vy * c, keep = 0.6 + 0.3 * over;
        b.vx = vx * keep; b.vy = vy * keep; skipCup = true; ev('lip');
      } else if (!skipCup && dc < cupR + BALL_R * 0.4 && sp < 0.9) {
        // a dying ball that's hanging over the lip topples in
        result = 'holed'; b.x = hole.pin.x; b.y = hole.pin.y; ev('cup'); break;
      }
      const slm = Math.hypot(sl.sx, sl.sy);
      if (sp < 0.15 && slm <= roll * 0.9) { b.vx = b.vy = 0; break; }
    }
    if (step % SAMPLE_EVERY === 0) path.push([r2(b.x), r2(b.y), r2(b.z)]);
  }
  path.push([r2(b.x), r2(b.y), r2(Math.max(0, b.z))]);
  if (greenLand && result === 'rest' && !SURF[surfaceAt(hole, b.x, b.y)]?.green && (b.x - greenLand.x) * greenLand.ux + (b.y - greenLand.y) * greenLand.uy > 3) {
    events.push({ t: r2(t), type: 'green', green: 'through', x: r2(b.x), y: r2(b.y) }); // ran through the back
  }
  return {
    path, events, result, landing,
    end: { x: r2(b.x), y: r2(b.y) },
    endSurf: result === 'rest' ? surfaceAt(hole, b.x, b.y) : result,
    plugged: result === 'rest' && plugged && ['sand', 'pot'].includes(surfaceAt(hole, b.x, b.y)),
    lie: { key: lie.key, name: lie.name, up: lie.up, side: lie.side, notes: lie.notes },
    errDeg: r2(errDeg + (opts.angleDeg || 0)),
    duration: r2(t),
    wind: (() => { const w = windAt(hole, t0); return { x: r2(w.x), y: r2(w.y), mph: r2(w.mph) }; })(),
  };
}

function r2(v) { return Math.round(v * 100) / 100; }
