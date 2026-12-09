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

export const CLUBS = {
  driver: { id: 'driver', name: 'Driver', short: 'DR', carry: 255, loft: 13, err: 2.2 },
  wood:   { id: 'wood',   name: '3 Wood', short: '3W', carry: 215, loft: 16, err: 1.8 },
  iron:   { id: 'iron',   name: 'Iron',   short: 'IR', carry: 165, loft: 24, err: 1.2 },
  wedge:  { id: 'wedge',  name: 'Wedge',  short: 'WG', carry: 95,  loft: 46, err: 0.8 },
  chip:   { id: 'chip',   name: 'Chip',   short: 'CH', carry: 42,  loft: 34, err: 0.5 },
  putter: { id: 'putter', name: 'Putter', short: 'PT', roll: 42,   err: 0.25 },
};
export const CLUB_ORDER = ['driver', 'wood', 'iron', 'wedge', 'chip', 'putter'];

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
  // how much the air pushes each club's ball flight (high, soft wedges hang but carry less speed)
  CLUB: { driver: 1, wood: 0.95, iron: 0.72, wedge: 0.4, chip: 0.32, putter: 0 },
  ROLL_K: 0.05,                       // a little push on a rolling ball (tailwind = more release)
  LEVELS: [[0, 'calm', 'Calm'], [3, 'light', 'Light'], [9, 'moderate', 'Moderate'], [16, 'strong', 'Strong'], [24, 'extreme', 'Extreme']],
};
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
export const SPIN = { driver: 0.15, wood: 0.25, iron: 0.5, wedge: 0.9, chip: 0.2, putter: 0 };
// low-flighted clubs skid and release after landing (bump-and-run chips most of all)
export const RELEASE = { driver: 1, wood: 1, iron: 1, wedge: 1, chip: 1.6, putter: 1 };

// ---------- geometry ----------
function distToSeg(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1, dy = y2 - y1;
  const l2 = dx * dx + dy * dy;
  let t = l2 > 0 ? ((px - x1) * dx + (py - y1) * dy) / l2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const cx = x1 + t * dx, cy = y1 + t * dy;
  return { d: Math.hypot(px - cx, py - cy), cx, cy, t };
}

export function inShape(s, x, y) {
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

// ---------- shot setup helpers (shared by client preview) ----------
export function lieMultiplier(surfId, clubId) {
  const s = SURF[surfId];
  if (!s || s.hazard) return 1;
  if (clubId === 'putter') return 1;
  if (s.wedgeLie && (clubId === 'wedge' || clubId === 'chip')) return s.wedgeLie;
  return s.lie;
}
export function puttMax(hole) { return hole.puttMax || CLUBS.putter.roll; }

// Launch velocity for a shot. Returns {vx, vy, vz, z0}
export function launch(hole, start, club, angle, power, opts = {}) {
  const surf = surfaceAt(hole, start.x, start.y);
  const pm = opts.powerMult || 1;
  if (club.id === 'putter') {
    const ref = Math.min(surfRoll(hole, surf), 12);
    const v = Math.sqrt(2 * ref * puttMax(hole) * power) * Math.sqrt(pm);
    return { vx: Math.cos(angle) * v, vy: Math.sin(angle) * v, vz: 0, z0: 0, surf };
  }
  const carry = club.carry * power * lieMultiplier(surf, club.id) * pm;
  const th = (club.loft * Math.PI) / 180;
  const v = Math.sqrt((carry * GRAVITY) / Math.sin(2 * th));
  const vh = v * Math.cos(th);
  return {
    vx: Math.cos(angle) * vh, vy: Math.sin(angle) * vh, vz: v * Math.sin(th),
    z0: opts.isTee ? hole.elev || 0 : 0, surf,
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
  // time to fall from z0 back to 0
  const vz = L.vz, z0 = L.z0;
  const T = (vz + Math.sqrt(vz * vz + 2 * GRAVITY * z0)) / GRAVITY;
  const w = windAt(hole, opts.t0 || 0), wk = WIND_K * (WIND.CLUB[club.id] ?? 1);
  const ax = w.x * wk, ay = w.y * wk;
  return { x: start.x + L.vx * T + 0.5 * ax * T * T, y: start.y + L.vy * T + 0.5 * ay * T * T, t: T, vz, z0, vx: L.vx, vy: L.vy, ax, ay };
}

// ---------- one-tap swing meter → shot (deterministic, skill-based) ----------
// The player privately aims at a target spot; that sets the "target power" (where the PERFECT
// zone sits on the bar). One tap stops the needle at `pos` (0 … 1.15, past 1.0 = overswing).
//   PERFECT    |pos - target| ≤ 0.06  → exactly the aimed distance, dead straight
//   GOOD       |pos - target| ≤ 0.14  → power as stopped, tiny drift
//   CONTROLLED  stopped well short     → shorter, still fairly straight (handy for touch shots)
//   OVERSWING   stopped well past      → extra distance, less control: hook or slice
export const SWING = {
  MAX: 1.15, PERFECT: 0.06, GOOD: 0.14,
  LIE: { rough: 1.3, sand: 1.6, waste: 1.4, beach: 1.4, rock: 1.3 },
  CURVE: { driver: 16, wood: 14, iron: 11, wedge: 7, chip: 4, putter: 0 },
};
export function swingGrade(pos, target) {
  const off = pos - target;
  if (Math.abs(off) <= SWING.PERFECT) return 'perfect';
  if (Math.abs(off) <= SWING.GOOD) return 'good';
  return off < 0 ? 'controlled' : 'overswing';
}
// dir: which way the needle was travelling when tapped (+1 forward, -1 coming back) — decides slice vs hook
export function swingEffect(clubId, pos, target, dir = 1, lie = 'fairway', opts = {}) {
  pos = Math.max(0.02, Math.min(SWING.MAX, Number(pos) || 0));
  target = Math.max(0.03, Math.min(1, Number(target) || 1));
  const off = pos - target;
  const grade = swingGrade(pos, target);
  let power = pos <= 1 ? pos : 1 + (pos - 1) * 0.3;
  let angleDeg = 0, curve = 0, rollMult = 1;
  if (grade === 'perfect') { power = target; }
  else if (grade === 'good') { angleDeg = Math.sign(off) * ((Math.abs(off) - SWING.PERFECT) / (SWING.GOOD - SWING.PERFECT)) * 1.2; }
  else if (grade === 'controlled') { angleDeg = -Math.min(1, (-off - SWING.GOOD) / 0.3) * 1.2; rollMult = 0.88; }
  else {
    const k = Math.min(1, (off - SWING.GOOD) / 0.25);
    const side = dir < 0 ? -1 : 1; // still climbing = slice (right), on the way back = hook (left)
    angleDeg = side * (1.5 + 3.5 * k);
    curve = side * (0.15 + 0.45 * k);
    rollMult = 1.2;
  }
  const lm = SWING.LIE[lie] || 1;
  angleDeg *= lm; curve *= lm;
  if (clubId === 'putter') { curve = 0; angleDeg *= 0.6; rollMult = 1; }
  if (opts.laser) { angleDeg = 0; curve = 0; }
  return { power: Math.max(0.02, power), angleDeg, curve, rollMult, grade };
}

// ---------- directional meter (before the power meter) ----------
// The needle swings left ↔ right across -1 … +1; the middle is the line you aimed. Tapping in the
// wide CENTER zone keeps your line exactly; further out pushes the ball that way, gently at first.
export const AIMDIR = {
  CENTER: 0.18, SLIGHT: 0.5,
  MAX: { driver: 8, wood: 7, iron: 6, wedge: 5, chip: 4, putter: 2.5 }, // degrees at the far edge
};
export function aimDirGrade(d) {
  const a = Math.abs(d);
  if (a <= AIMDIR.CENTER) return 'center';
  if (a <= AIMDIR.SLIGHT) return d < 0 ? 'slight-left' : 'slight-right';
  return d < 0 ? 'far-left' : 'far-right';
}
export function aimDirEffect(clubId, d, opts = {}) {
  d = Math.max(-1, Math.min(1, Number(d) || 0));
  const a = Math.abs(d);
  if (a <= AIMDIR.CENTER || opts.laser) return { angleDeg: 0, grade: opts.laser ? 'center' : aimDirGrade(d), d };
  const k = Math.pow((a - AIMDIR.CENTER) / (1 - AIMDIR.CENTER), 1.35);
  return { angleDeg: Math.sign(d) * k * (AIMDIR.MAX[clubId] ?? 6), grade: aimDirGrade(d), d };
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
  const power = Math.max(0.02, Math.min(1, shot.power)) * (opts.distMult || 1);
  const startSurf = surfaceAt(hole, start.x, start.y);
  const sdef = SURF[startSurf] || SURF.rough;

  // accuracy: more power + bad lie = more spray
  let errStd = club.err * power * power + (club.id === 'putter' ? 0.15 : 1) * (sdef.err || 0);
  if (opts.noError) errStd = 0;
  const errDeg = gauss(rng) * errStd * 0.6;
  const angle = shot.angle + ((errDeg + (opts.angleDeg || 0)) * Math.PI) / 180;
  const curveA = (opts.curve || 0) * (SWING.CURVE[club.id] ?? 10); // sideways yd/s² while airborne

  const L = launch(hole, start, club, angle, power, opts);
  const b = { x: start.x, y: start.y, z: L.z0, vx: L.vx, vy: L.vy, vz: L.vz };
  let mode = club.id === 'putter' ? 'roll' : 'air';
  const t0 = opts.t0 || 0;
  const cupR = (hole.cupR || 0.55) * (opts.cupMult || 1);
  const capture = hole.mini ? 13 : 17;
  const windK = WIND_K * (WIND.CLUB[club.id] ?? 1);
  const isPutt = club.id === 'putter';
  // green-landing inputs: backspin (club × strike × lie) and how firm this course's greens are
  const lieSpin = { rough: 0.5, sand: 0.75, waste: 0.6, beach: 0.6, deep: 0.35, pot: 0.7, snow: 0.55, mud: 0.4 }[startSurf] ?? 1;
  const spin = (SPIN[club.id] ?? 0.4) * lieSpin * (opts.spinMult || 1);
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

  let t = 0, step = 0, result = 'rest', landing = null, lipped = false, portalCool = 0, padCool = 0;
  const trees = hole.trees || [], walls = hole.walls || [], boxes = hole.boxes || [];
  const bumpers = hole.bumpers || [], movers = hole.movers || [], pads = hole.pads || [], portals = hole.portals || [];

  const obstacles = () => {
    const z = b.z;
    for (const tr of trees) {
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
      if (curveA) { // hook/slice: push sideways relative to the direction of travel (+ = right)
        const hv = Math.hypot(b.vx, b.vy) || 1;
        b.vx += (-b.vy / hv) * curveA * SIM_DT; b.vy += (b.vx / hv) * curveA * SIM_DT;
      }
      if (b.z > apex) apex = b.z;
      const w = windAt(hole, t0 + t); // gusts keep changing while the ball is in the air
      b.vx += w.x * windK * SIM_DT; b.vy += w.y * windK * SIM_DT; b.vz -= GRAVITY * SIM_DT;
      b.x += b.vx * SIM_DT; b.y += b.vy * SIM_DT; b.z += b.vz * SIM_DT;
      obstacles();
      if (b.z <= 0) {
        b.z = 0;
        const sId = surfaceAt(hole, b.x, b.y);
        const s = SURF[sId];
        if (!landing) landing = { x: r2(b.x), y: r2(b.y), surf: sId };
        if (s.hazard) { result = s.hazard; ev(s.hazard === 'water' ? 'splash' : 'oob'); break; }
        const hs = Math.hypot(b.vx, b.vy);
        const dc = Math.hypot(b.x - hole.pin.x, b.y - hole.pin.y);
        if (dc < cupR * 1.25 && hs < 40) { result = 'holed'; b.x = hole.pin.x; b.y = hole.pin.y; ev('dunk'); break; }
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
          const grab = Math.max(0, Math.min(1.5, (spinLeft * (0.4 + 0.9 * sinA) * (0.75 + 0.3 * hgt) * (1 + 0.35 * moist) * (1 + 0.01 * head)) / feff));
          let keep = s.keep * (1 - 0.55 * sinA) * Math.pow(feff, 0.7) * (1 - 0.5 * Math.min(1, grab)) * (1 + 0.08 * along) * Math.pow(greenFast, 0.35) * (RELEASE[club.id] ?? 1) * (1 + 0.1 * n1) * (opts.rollMult || 1);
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
          const keep = Math.min(0.95, s.keep * (1 - 0.7 * sinA) * (opts.rollMult || 1));
          b.vz = -b.vz * s.bounce;
          b.vx *= keep; b.vy *= keep;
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

      const roll = surfRoll(hole, sId) / (opts.rollMult || 1);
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
      if (dc < cupR) {
        if (sp < capture) { result = 'holed'; b.x = hole.pin.x; b.y = hole.pin.y; ev('cup'); break; }
        if (!lipped) {
          lipped = true;
          const rot = (dcx * b.vy - dcy * b.vx > 0 ? 1 : -1) * 0.7;
          const c = Math.cos(rot), sn = Math.sin(rot);
          const vx = b.vx * c - b.vy * sn, vy = b.vx * sn + b.vy * c;
          b.vx = vx * 0.55; b.vy = vy * 0.55; ev('lip');
        }
      } else {
        if (dc > cupR * 1.6) lipped = false;
        if (dc < cupR * 2.2 && sp < 5) { // friendly gravity well around the cup
          b.vx += (dcx / dc) * 3 * SIM_DT; b.vy += (dcy / dc) * 3 * SIM_DT;
        }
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
    errDeg: r2(errDeg + (opts.angleDeg || 0)),
    duration: r2(t),
    wind: (() => { const w = windAt(hole, t0); return { x: r2(w.x), y: r2(w.y), mph: r2(w.mph) }; })(),
  };
}

function r2(v) { return Math.round(v * 100) / 100; }
