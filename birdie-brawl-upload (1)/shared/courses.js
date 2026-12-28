// Birdie Brawl — course & hole generation. Courses are generated from fixed
// seeds, so every room gets the same "real" course each time (great for records),
// while each theme plays very differently.
import { mulberry32, inShape, surfaceAt, reliefGrad } from './physics.js';
import { genScenic } from './courses-scenic.js';
import { buildRealHole } from './courses-real.js';
import { layoutProperty, connectHole } from './property.js';
import AUGUSTA from './real/augusta.js';
import PEBBLE from './real/pebble.js';
import SAWGRASS from './real/sawgrass.js';
import STANDREWS from './real/standrews.js';
import SCOTTSDALE from './real/scottsdale.js';
import TORREY from './real/torrey.js';
import BETHPAGE from './real/bethpage.js';
import PINEHURST from './real/pinehurst.js';
import RIVIERA from './real/riviera.js';
import QUAILHOLLOW from './real/quailhollow.js';
import HARBOURTOWN from './real/harbourtown.js';
import TPCBOSTON from './real/tpcboston.js';
import VALHALLA from './real/valhalla.js';
import OAKMONT from './real/oakmont.js';
import WINGEDFOOT from './real/wingedfoot.js';
import CONGRESSIONAL from './real/congressional.js';

// greens: stimp (speed), firmness (bounce/release), moisture (spin grab) ranges — rolled per hole.
// relief: how the greens are shaped (tilt, crowns/hollows, ridges, tiers, steepest allowed break).
export const COURSES = {
  tropical: {
    id: 'tropical', name: 'Tropical Paradise', emoji: '🌴', seed: 1101, level: 2,
    blurb: 'Ocean views, palm trees, lagoons and soft beaches. Breezy.',
    wind: [3, 12], greenDecel: 1.1, greenLabel: 'Bermuda (slow)',
    greens: { stimp: [9, 10.5], firm: [0.75, 0.95], moist: [0.4, 0.8] },
    relief: { tilt: [0.4, 1.2], bumps: [1, 2], tier: 0.15, ridge: 0.25, max: 2.0 },
  },
  desert: {
    id: 'desert', name: 'Desert Dunes', emoji: '🌵', seed: 2202, level: 3,
    blurb: 'Island fairways in a sea of sand. Cacti, rocks and lightning-fast greens.',
    wind: [0, 9], greenDecel: 0.78, greenLabel: 'Baked (fast)',
    greens: { stimp: [12, 13.5], firm: [1.15, 1.35], moist: [0, 0.2] },
    relief: { tilt: [0.5, 1.4], bumps: [1, 3], tier: 0.3, ridge: 0.3, max: 2.3 },
  },
  mountain: {
    id: 'mountain', name: 'Mountain Peaks', emoji: '🏔️', seed: 3303, level: 3,
    blurb: 'Elevated tees, deep ravines, wild slopes and gusty winds.',
    wind: [5, 16], greenDecel: 1.0, greenLabel: 'Bentgrass (sloped)',
    greens: { stimp: [10, 11.5], firm: [0.9, 1.1], moist: [0.2, 0.5] },
    relief: { tilt: [1.0, 2.2], bumps: [2, 3], tier: 0.35, ridge: 0.5, max: 3.0 },
  },
  city: {
    id: 'city', name: 'City Rooftops', emoji: '🏙️', seed: 4404, level: 3,
    blurb: 'Hop from roof to roof. Mind the gaps, AC units and delivery drones.',
    wind: [4, 14], greenDecel: 1.0, greenLabel: 'Turf (bouncy)',
    greens: { stimp: [10.5, 12], firm: [1.05, 1.25], moist: [0.1, 0.3] },
    relief: { tilt: [0.5, 1.3], bumps: [1, 2], tier: 0.4, ridge: 0.2, max: 2.2 },
  },
  fantasy: {
    id: 'fantasy', name: 'Lakeside Isles', emoji: '🦢', seed: 5505, level: 2,
    blurb: 'Island fairways linked by wooden bridges across a big lake. Willows, swans and herons.',
    wind: [0, 10], greenDecel: 1.0, greenLabel: 'Bentgrass',
    greens: { stimp: [10, 11.5], firm: [0.95, 1.15], moist: [0.3, 0.55] },
    relief: { tilt: [0.5, 1.2], bumps: [1, 2], tier: 0.25, ridge: 0.3, max: 2.2 },
  },
  coastal: {
    id: 'coastal', name: 'Coastal Cliffs', emoji: '🌊', seed: 7707, level: 4, scenic: true,
    blurb: 'Clifftop links above the ocean. Elevated tees, pot bunkers, sloping greens and strong sea winds.',
    wind: [9, 26], greenDecel: 1.0, greenLabel: 'Links fescue',
    greens: { stimp: [10.5, 12], firm: [1.0, 1.25], moist: [0.2, 0.5] },
    relief: { tilt: [1.0, 2.0], bumps: [2, 3], tier: 0.3, ridge: 0.55, max: 3.0 },
  },
  alpine: {
    id: 'alpine', name: 'Alpine Summit', emoji: '⛷️', seed: 8808, level: 5, scenic: true,
    blurb: 'Narrow fairways, rock outcrops, snowfields and elevated greens with false fronts, high in the Alps.',
    wind: [8, 24], greenDecel: 1.0, greenLabel: 'Mountain bent',
    greens: { stimp: [9.5, 11], firm: [0.85, 1.05], moist: [0.4, 0.7] },
    relief: { tilt: [1.0, 1.9], bumps: [1, 3], tier: 0.35, ridge: 0.45, max: 2.8 },
  },
  jungle: {
    id: 'jungle', name: 'Jungle Expedition', emoji: '🦜', seed: 9909, level: 4, scenic: true,
    blurb: 'Tight fairways through dense jungle. Rivers, waterfalls, quicksand and soft, spinning greens.',
    wind: [0, 9], greenDecel: 1.0, greenLabel: 'Paspalum (soft)',
    greens: { stimp: [8.5, 10], firm: [0.7, 0.9], moist: [0.6, 0.95] },
    relief: { tilt: [0.5, 1.3], bumps: [2, 3], tier: 0.2, ridge: 0.3, hollow: 0.65, max: 2.2 },
  },
  canyon: {
    id: 'canyon', name: 'Desert Canyon', emoji: '🏜️', seed: 1212, level: 4, scenic: true,
    blurb: 'Huge red mesas, canyon carries, hoodoos and deep bunkers. Baked, lightning-fast greens and desert gales.',
    wind: [8, 25], greenDecel: 1.0, greenLabel: 'Baked bermuda',
    greens: { stimp: [12.5, 13.5], firm: [1.2, 1.4], moist: [0, 0.15] },
    relief: { tilt: [0.6, 1.5], bumps: [1, 2], tier: 0.3, ridge: 0.35, max: 2.4 },
  },
  island: {
    id: 'island', name: 'Island Paradise', emoji: '🏝️', seed: 1313, level: 3, scenic: true,
    blurb: 'Hop between islands over turquoise water. Palm trees, beaches, coastal breezes and oddly shaped greens.',
    wind: [6, 18], greenDecel: 1.0, greenLabel: 'Seashore paspalum',
    greens: { stimp: [10, 11.5], firm: [0.85, 1.05], moist: [0.3, 0.6] },
    relief: { tilt: [0.6, 1.5], bumps: [1, 2], tier: 0.2, ridge: 0.45, max: 2.4 },
  },
  championship: {
    id: 'championship', name: 'The Championship Course', emoji: '🏆', seed: 1414, level: 5, scenic: true,
    blurb: 'A classic major-championship test: striped fairways, strategic bunkers, deep rough and multi-tier greens. Brutal finish.',
    wind: [3, 14], greenDecel: 1.0, greenLabel: 'Championship bent',
    greens: { stimp: [11.5, 13], firm: [1.05, 1.3], moist: [0.1, 0.35] },
    relief: { tilt: [0.7, 1.5], bumps: [1, 2], tier: 0.95, tier2: 0.45, ridge: 0.5, max: 3.0 },
  },
  mini: {
    id: 'mini', name: 'Mini Mayhem', emoji: '🎡', seed: 6606, mini: true,
    blurb: 'Putt-putt madness: windmills, ramps, tunnels and bumpers.',
    wind: [0, 0], greenDecel: 1, greenLabel: 'Carpet',
  },
};
// Real-world championship layouts (hand-authored from scorecards & guides; see shared/real/)
export const REAL_COURSES = ['r_augusta', 'r_pebble', 'r_sawgrass', 'r_standrews', 'r_scottsdale', 'r_torrey', 'r_bethpage', 'r_pinehurst', 'r_riviera', 'r_quailhollow', 'r_harbourtown', 'r_tpcboston', 'r_valhalla', 'r_oakmont', 'r_wingedfoot', 'r_congressional'];
for (const c of [AUGUSTA, PEBBLE, SAWGRASS, STANDREWS, SCOTTSDALE, TORREY, BETHPAGE, PINEHURST, RIVIERA, QUAILHOLLOW, HARBOURTOWN, TPCBOSTON, VALHALLA, OAKMONT, WINGEDFOOT, CONGRESSIONAL]) COURSES[c.id] = c;
export const FULL_COURSES = ['tropical', 'desert', 'mountain', 'city', 'fantasy', 'coastal', 'alpine', 'jungle', 'canyon', 'island', 'championship'];
export const NEW_COURSES = ['coastal', 'alpine', 'jungle', 'canyon', 'island', 'championship'];
// Mid-range conditions (the server re-rolls them per hole so every round feels a bit different)
export function midConditions(courseId) {
  const g = COURSES[courseId]?.greens; if (!g) return null;
  const m = (r) => Math.round(((r[0] + r[1]) / 2) * 100) / 100;
  return { stimp: m(g.stimp), firm: m(g.firm), moist: m(g.moist) };
}
export function greenDecelFor(c) { return Math.round((11 / (c.stimp * (1 - 0.1 * c.moist))) * 1000) / 1000; }

export const MODES = {
  classic: { id: 'classic', name: 'Classic Golf', emoji: '⛳', blurb: 'Stroke play. Lowest total wins.', holes: [3, 6, 9, 18], def: 9 },
  battle:  { id: 'battle',  name: 'Battle Mode',  emoji: '⚔️', blurb: 'Race to hole out. Points by finish order, double points on the last hole.', holes: [3, 5, 9], def: 5 },
  ctp:     { id: 'ctp',     name: 'Closest to the Pin', emoji: '🎯', blurb: 'One shot per round. Closest to the cup scores big.', holes: [3, 5, 9], def: 5, label: 'Rounds' },
  longest: { id: 'longest', name: 'Longest Drive', emoji: '💥', blurb: 'One mighty drive per round. Stay in bounds! Best drive wins.', holes: [3, 5], def: 3, label: 'Rounds' },
  cup:     { id: 'cup',     name: 'The Birdie Cup', emoji: '🏆', blurb: 'Ryder Cup-style team battle: two random captains draft Red vs Blue and name their teams, a different format every round.', holes: [1, 2, 3, 5], def: 2, label: 'Holes per round', team: true },
  tournament: { id: 'tournament', name: 'Tournament', emoji: '🏆', blurb: 'Multi-round stroke play with a cut, saved on the server between rounds.', holes: [9, 18], def: 18, hidden: true },
  mini:    { id: 'mini',    name: 'Mini Golf',    emoji: '🎡', blurb: 'Putt-putt on wild courses with ramps, tunnels and windmills.', holes: [3, 6, 9, 18], def: 9 },
};

const PARS = [4, 3, 5, 4, 4, 3, 4, 5, 4, 4, 5, 3, 4, 4, 3, 5, 4, 4];
const NAMES = {
  tropical: ['Coconut Cove', 'Lagoon Leap', 'Sunset Strand', 'Palm Alley', 'Reef Run', 'Tiki Torch', 'Mango Bend', 'Shipwreck', 'Turtle Bay', 'Surfside', 'Hammock Hill', 'Pelican Point', 'Coral Corner', 'Breezeway', 'Island Hop', 'Volcano View', 'Tide Pool', 'Paradise Found'],
  desert: ['Mirage', 'Cactus Corridor', 'Sidewinder', 'Dust Devil', 'Oasis', 'Rattlesnake Ridge', 'Tumbleweed Trail', 'Sunscorch', 'Canyon Mouth', 'Dry Gulch', 'Scorpion Bend', 'Mesa Top', 'Buzzard Bluff', 'Sandstorm', 'High Noon', 'Gold Rush', 'Coyote Crossing', 'Last Water'],
  mountain: ['Summit Start', 'Eagle Drop', 'Avalanche', 'Pine Gully', 'Goat Path', 'Cliffhanger', 'Glacier Run', 'Switchback', 'Thunder Ridge', 'Echo Valley', 'Timberline', 'Rockslide', 'Base Camp', 'Ravine Run', 'Snowcap', 'High Pass', 'Falcon Ledge', 'Peak Finish'],
  city: ['Penthouse', 'Skybridge', 'Helipad', 'Neon Alley', 'Water Tower', 'Billboard Bend', 'Fire Escape', 'Pigeon Perch', 'Rush Hour', 'Skyline', 'Satellite Dish', 'Rooftop Pool', 'Crane Zone', 'Taxi Yellow', 'Midnight Ave', 'Glass Tower', 'Blackout', 'Top Floor'],
  fantasy: ['Willow Bend', 'Heron Point', 'First Bridge', 'Swan Lake', 'Boathouse', 'Reed Bed', 'Kingfisher', 'Long Causeway', 'Lily Pads', 'Mallard Cove', 'Lighthouse Pier', 'Twin Bridges', 'Osprey Nest', 'Rowing Club', 'Duck Island', 'Lantern Dock', 'Bulrush', 'Lakeside Home'],
  mini: ['Windmill Woes', 'Loop Land', 'Bumper Bash', 'Tunnel Vision', 'Moat Jump', 'Zig Zag', 'The Gauntlet', 'Spin Cycle', 'Candy Lane', 'Pinball', 'Snake Pit', 'Ramp It Up', 'Castle Crash', 'Puttzilla', 'Hole in Fun', 'Ricochet', 'Twister', 'Grand Finale'],
};

function mk(seed) {
  const rng = mulberry32(seed);
  const R = (a, b) => a + (b - a) * rng();
  const RI = (a, b) => Math.floor(R(a, b + 1));
  const pick = (arr) => arr[Math.floor(rng() * arr.length)];
  const chance = (p) => rng() < p;
  return { rng, R, RI, pick, chance };
}
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const r1 = (v) => Math.round(v * 10) / 10;

// Polyline helpers
function buildCenter(tee, mid, green, n = 24) {
  // quadratic bezier through `mid` at t=0.5
  const c = { x: 2 * mid.x - (tee.x + green.x) / 2, y: 2 * mid.y - (tee.y + green.y) / 2 };
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, u = 1 - t;
    pts.push({ x: u * u * tee.x + 2 * u * t * c.x + t * t * green.x, y: u * u * tee.y + 2 * u * t * c.y + t * t * green.y });
  }
  let acc = 0; pts[0].d = 0;
  for (let i = 1; i < pts.length; i++) { acc += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y); pts[i].d = acc; }
  return pts;
}
function along(pts, d) {
  d = clamp(d, 0, pts[pts.length - 1].d);
  for (let i = 1; i < pts.length; i++) {
    if (pts[i].d >= d) {
      const a = pts[i - 1], b = pts[i];
      const t = (d - a.d) / (b.d - a.d || 1);
      const dx = b.x - a.x, dy = b.y - a.y, l = Math.hypot(dx, dy) || 1;
      return { x: a.x + dx * t, y: a.y + dy * t, nx: -dy / l, ny: dx / l, tx: dx / l, ty: dy / l };
    }
  }
  const a = pts[pts.length - 2], b = pts[pts.length - 1];
  const dx = b.x - a.x, dy = b.y - a.y, l = Math.hypot(dx, dy) || 1;
  return { x: b.x, y: b.y, nx: -dy / l, ny: dx / l, tx: dx / l, ty: dy / l };
}
function pathShape(pts, d0, d1, w, s, R, step = 18) {
  const out = [];
  for (let d = d0; d < d1; d += step) { const p = along(pts, d); out.push([r1(p.x), r1(p.y), r1(w * R(0.85, 1.15))]); }
  const p = along(pts, d1); out.push([r1(p.x), r1(p.y), r1(w)]);
  return { s, g: 'path', pts: out };
}
function distToCenter(pts, x, y) {
  let best = 1e9;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
    let t = ((x - a.x) * dx + (y - a.y) * dy) / l2; t = clamp(t, 0, 1);
    best = Math.min(best, Math.hypot(x - a.x - t * dx, y - a.y - t * dy));
  }
  return best;
}

// ---------- green contours ----------
// Builds a believable green: overall tilt, crowns & hollows, ridges/swales and tiers, then scales
// it so the steepest putt-able spot matches the course's style. Uses its own seed so adding it
// never moves the rest of an existing hole.
const r2c = (v) => Math.round(v * 100) / 100;
export function makeRelief(seed, G, st) {
  const { R, RI, chance } = mk(seed);
  const c = Math.cos(G.rot), sn = Math.sin(G.rot);
  const P = (fu, fv) => { const lx = fu * G.rx, ly = fv * G.ry; return [G.x + lx * c - ly * sn, G.y + lx * sn + ly * c]; };
  const Rm = Math.max(G.rx, G.ry);
  const ta = R(0, Math.PI * 2), tm = R(st.tilt[0], st.tilt[1]);
  const rel = { x: r1(G.x), y: r1(G.y), rx: r1(G.rx), ry: r1(G.ry), rot: r2c(G.rot), t: [Math.cos(ta) * tm, Math.sin(ta) * tm], f: [] };
  if (chance(st.tier || 0)) {
    const [x, y] = P(R(-0.3, 0.3), R(-0.3, 0.3));
    rel.f.push(['t', x, y, R(1.3, 2.3), 0, R(5, 10), R(0, Math.PI * 2)]);
    if (chance(st.tier2 || 0)) { const [x2, y2] = P(R(-0.5, 0.5), R(-0.5, 0.5)); rel.f.push(['t', x2, y2, R(1.4, 2.2), 0, R(4, 8), R(0, Math.PI * 2)]); }
  }
  if (chance(st.ridge || 0)) { const [x, y] = P(R(-0.3, 0.3), R(-0.3, 0.3)); rel.f.push(['r', x, y, R(1.8, 3), R(Rm * 0.5, Rm * 1.1), R(3, 6) * (chance(0.65) ? 1 : -1), R(0, Math.PI * 2)]); }
  const nb = RI(st.bumps[0], st.bumps[1]);
  for (let i = 0; i < nb; i++) { const [x, y] = P(R(-0.75, 0.75), R(-0.75, 0.75)); rel.f.push(['b', x, y, R(3, 6.5), 0, R(2, 6) * (chance(st.hollow ?? 0.4) ? -1 : 1), 0]); }
  // scale so the steepest spot on the putting surface matches the course style
  const sample = () => {
    let mx = 0;
    for (let u = -0.85; u <= 0.85; u += 0.1) for (let v = -0.85; v <= 0.85; v += 0.1) {
      if (u * u + v * v > 0.72) continue;
      const [x, y] = P(u, v); const g = reliefGrad(rel, x, y); mx = Math.max(mx, Math.hypot(g.gx, g.gy));
    }
    return mx;
  };
  const mx = sample();
  const k = mx > st.max ? st.max / mx : mx < st.max * 0.55 ? (st.max * 0.65) / Math.max(0.1, mx) : 1;
  rel.t = rel.t.map((v) => r2c(v * k));
  rel.f = rel.f.map((f) => [f[0], r1(f[1]), r1(f[2]), r2c(f[3]), r2c(f[4]), r2c(f[5] * k), r2c(f[6])]);
  return rel;
}
// Pins go on the flatter parts of the green (like real hole locations)
export function placePin(seed, G, rel, maxSlope) {
  const { R } = mk(seed);
  const c = Math.cos(G.rot), sn = Math.sin(G.rot);
  for (let i = 0; i < 60; i++) {
    const a = R(0, Math.PI * 2), rr = R(0, 0.62), lx = Math.cos(a) * G.rx * rr, ly = Math.sin(a) * G.ry * rr;
    const x = G.x + lx * c - ly * sn, y = G.y + lx * sn + ly * c;
    const g = reliefGrad(rel, x, y);
    if (Math.hypot(g.gx, g.gy) < maxSlope * (i < 40 ? 0.45 : 0.7)) return { x: r1(x), y: r1(y) };
  }
  return { x: r1(G.x), y: r1(G.y) };
}
// shared toolkit handed to the scenic-course generators
export const KIT = { mk, buildCenter, along, pathShape, distToCenter, clamp, r1, makeRelief, placePin, midConditions, greenDecelFor };

// ---------- standard (full-size) holes ----------
function genStandard(themeId, par, seed, idx, opts = {}) {
  const th = COURSES[themeId];
  const { R, RI, pick, chance } = mk(seed);
  const L = par === 3 ? R(130, 190) : par === 4 ? R(320, 400) : R(470, 535);
  const W = 320, H = Math.round(L + 110);
  const tee = { x: 160 + R(-30, 30), y: H - 45 };
  const dog = par === 3 ? R(-25, 25) : (chance(0.8) ? (chance(0.5) ? 1 : -1) * R(30, 75) : R(-15, 15));
  const green = { x: clamp(160 + dog * R(0.4, 1.1), 70, 250), y: 55 };
  const mid = { x: clamp(tee.x + dog + R(-15, 15), 60, 260), y: tee.y - L * R(0.5, 0.62) };
  const C = buildCenter(tee, mid, green);
  const total = C[C.length - 1].d;
  const fw = themeId === 'desert' ? R(28, 36) : R(34, 46);

  const hole = {
    id: `${themeId}-${idx}`, theme: themeId, name: NAMES[themeId][idx % 18], num: idx + 1, par,
    w: W, h: H, base: 'rough', shapes: [], slopes: [], trees: [], walls: [], boxes: [], bumpers: [],
    movers: [], pads: [], portals: [], decor: [],
    tee, pin: null, greenDecel: th.greenDecel, cupR: 0.55, elev: 0,
    yards: 0, wind: { x: 0, y: 0 }, center: C.map((p) => [r1(p.x), r1(p.y)]),
  };
  const S = hole.shapes;
  const greenRx = R(13, 19), greenRy = R(11, 16), greenRot = R(0, Math.PI);
  const greenSurf = themeId === 'city' ? 'turf' : 'green'; // (Lakeside Isles: real bentgrass, no more ice)

  // --- theme base layouts ---
  if (themeId === 'tropical') {
    const side = chance(0.5) ? 1 : -1;
    const edge = side > 0 ? W - R(28, 40) : R(28, 40);
    const wav = (y, off) => edge + side * off + Math.sin(y / 37 + seed) * 6 + Math.sin(y / 13) * 2;
    const beach = [], ocean = [];
    for (let y = -60; y <= H + 60; y += 20) beach.push([r1(wav(y, -18)), y]);
    for (let y = -60; y <= H + 60; y += 20) ocean.push([r1(wav(y, 0)), y]);
    const far = side > 0 ? W + 80 : -80;
    S.push({ s: 'beach', g: 'poly', pts: [...beach, [far, H + 60], [far, -60]] });
    hole._ocean = { s: 'water', g: 'poly', pts: [...ocean, [far, H + 60], [far, -60]], kind: 'ocean' };
    hole.oceanSide = side;
  } else if (themeId === 'desert') {
    hole.base = 'waste';
    for (let i = 0; i < 5; i++) S.push({ s: 'rock', g: 'ellipse', x: r1(R(20, W - 20)), y: r1(R(40, H - 40)), rx: r1(R(6, 14)), ry: r1(R(4, 10)), rot: r1(R(0, 3)) });
  } else if (themeId === 'city') {
    hole.base = 'void';
  } else if (themeId === 'fantasy') {
    hole.base = 'water'; // islands in a big lake
  } else if (themeId === 'mountain') {
    hole.base = 'rough';
  }

  // --- fairway / landing areas ---
  const fwStart = par === 3 ? total : 32;
  if (themeId === 'tropical' || themeId === 'mountain') {
    if (par > 3) S.push(pathShape(C, fwStart, total - 10, fw, 'fairway', R));
  } else if (themeId === 'desert') {
    if (par > 3) {
      const nIsl = par === 4 ? 2 : 3;
      let d = fwStart;
      const segLen = (total - fwStart - 20) / nIsl;
      for (let i = 0; i < nIsl; i++) {
        const gap = i === 0 ? 0 : R(25, 45);
        const a = d + gap, b = d + segLen;
        if (b - a > 30) S.push(pathShape(C, a, b, fw, 'fairway', R, 14));
        d = b;
      }
    }
  } else if (themeId === 'city') {
    // rooftops along the centre line, separated by gaps you must carry
    const roofs = [];
    let d = -20;
    const gapCount = par === 3 ? 1 : par === 4 ? 2 : 3;
    const span = (total + 40) / (gapCount + 1);
    for (let i = 0; i <= gapCount; i++) {
      const gap = i === 0 ? 0 : R(18, 40);
      const a = d + gap, b = i === gapCount ? total + 40 : d + span;
      roofs.push([a, b]);
      d = b;
    }
    if (par === 3) roofs[0][1] = Math.min(roofs[0][1], 50); // short tee roof, long carry
    roofs.forEach(([a, b], ri) => {
      let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
      for (let dd = Math.max(a, -20); dd <= b; dd += 6) {
        const p = along(C, dd);
        x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y);
      }
      if (a < 0) y1 = Math.max(y1, tee.y + 25);
      if (b >= total) { y0 = Math.min(y0, green.y - 30); x0 = Math.min(x0, green.x - 32); x1 = Math.max(x1, green.x + 32); }
      const pad = R(24, 32);
      const rx = r1(x0 - pad), ry = r1(y0 - 6), rw = r1(x1 - x0 + pad * 2), rh = r1(y1 - y0 + 12);
      S.push({ s: 'roof', g: 'rect', x: rx, y: ry, w: rw, h: rh, kind: ri % 2 ? 'roofB' : 'roofA' });
      // ledges along every roof edge (low enough to fly over)
      const lh = 0.9;
      hole.walls.push({ x1: rx, y1: ry, x2: rx + rw, y2: ry, h: lh, t: 0.8, kind: 'ledge' });
      hole.walls.push({ x1: rx + rw, y1: ry, x2: rx + rw, y2: ry + rh, h: lh, t: 0.8, kind: 'ledge' });
      hole.walls.push({ x1: rx, y1: ry + rh, x2: rx + rw, y2: ry + rh, h: lh, t: 0.8, kind: 'ledge' });
      hole.walls.push({ x1: rx, y1: ry, x2: rx, y2: ry + rh, h: lh, t: 0.8, kind: 'ledge' });
      if (par > 3 && b - a > 50) S.push(pathShape(C, Math.max(a + 8, 30), Math.min(b - 8, total - 20), fw * 0.8, 'fairway', R, 12));
      // AC units / vents
      const nBox = RI(1, 3);
      for (let k = 0; k < nBox; k++) {
        const dd = R(Math.max(a, 40), Math.min(b, total - 35));
        const p = along(C, dd);
        const off = (chance(0.5) ? 1 : -1) * R(fw * 0.45, fw * 0.9);
        hole.boxes.push({ x: r1(p.x + p.nx * off), y: r1(p.y + p.ny * off), hw: r1(R(2.5, 4.5)), hh: r1(R(2, 3.5)), h: 3, kind: pick(['ac', 'ac', 'vent', 'tank']) });
      }
      if (ri > 0 && ri < roofs.length - 1 && chance(0.45)) {
        const p = along(C, (a + b) / 2), off = (chance(0.5) ? 1 : -1) * R(fw * 0.3, fw * 0.6);
        S.push({ s: 'water', g: 'rect', x: r1(p.x + p.nx * off - 9), y: r1(p.y + p.ny * off - 6), w: 18, h: 12, kind: 'pool' });
      }
    });
    hole.roofs = roofs.length;
  } else if (themeId === 'fantasy') {
    const nIsl = par === 3 ? 1 : par === 4 ? 2 : 3;
    const islands = [{ d: 0, rx: 18, ry: 22 }];
    for (let i = 1; i <= nIsl; i++) islands.push({ d: (total * i) / (nIsl + 1) + R(-15, 15), rx: R(26, 40), ry: R(22, 34) });
    islands.forEach((isl, i) => {
      const p = along(C, isl.d);
      S.push({ s: 'rough', g: 'ellipse', x: r1(p.x), y: r1(p.y), rx: r1(isl.rx + 8), ry: r1(isl.ry + 8), rot: r1(R(-0.4, 0.4)), kind: 'island' });
      if (i > 0) S.push({ s: 'fairway', g: 'ellipse', x: r1(p.x), y: r1(p.y), rx: r1(isl.rx), ry: r1(isl.ry), rot: r1(R(-0.3, 0.3)) });
      isl.p = p;
    });
    islands.push({ d: total, p: along(C, total), rx: greenRx + 14, ry: greenRy + 14 });
    const gi = islands[islands.length - 1];
    S.push({ s: 'rough', g: 'ellipse', x: r1(green.x), y: r1(green.y), rx: r1(greenRx + 16), ry: r1(greenRy + 16), rot: 0, kind: 'island' });
    // bridges / jump pads between islands
    for (let i = 1; i < islands.length; i++) {
      const A = islands[i - 1], B = islands[i];
      const gapStart = A.d + (i === 1 ? 18 : A.ry), gapEnd = B.d - (B.ry || 18);
      if (gapEnd - gapStart < 8) continue;
      // a wooden footbridge across every gap (no jump pads or boosts — the old draws are kept so layouts stay put)
      if (!(i === islands.length - 1 || chance(0.5))) along(C, gapStart - 4);
      S.push(pathShape(C, gapStart - 6, gapEnd + 6, 7, 'bridge', () => 1, 8));
      if (chance(0.5)) along(C, (A.d + Math.min(gapStart, A.d + 20)) / 2 + 5);
    }
    if (par === 5) {
      const pA = along(C, islands[1].d), pB = along(C, total - 40);
      const ang = Math.atan2(green.y - pB.y, green.x - pB.x);
      void pA; void ang; // (the old portal is gone; its little island stays as a lay-up target)
      S.push({ s: 'fairway', g: 'circle', x: r1(pB.x), y: r1(pB.y), r: 12 });
      S.push({ s: 'rough', g: 'circle', x: r1(pB.x), y: r1(pB.y), r: 14, kind: 'island' });
      // make sure portal pad island sits under the fairway disc
      S.splice(S.length - 2, 2, { s: 'rough', g: 'circle', x: r1(pB.x), y: r1(pB.y), r: 15, kind: 'island' }, { s: 'fairway', g: 'circle', x: r1(pB.x), y: r1(pB.y), r: 12 });
    }
    void gi;
  }

  // --- hazards: ravines, streams, lakes ---
  if (themeId === 'mountain' && par > 3 && chance(0.7)) {
    const d = R(115, 165), p = along(C, d), wdt = R(18, 26);
    const top = [], bot = [];
    for (let x = -60; x <= W + 60; x += 20) {
      const yy = p.y + (x - p.x) * (p.ny !== 0 ? -p.nx / p.ny * 0 : 0) + Math.sin(x / 23 + seed) * 5;
      top.push([x, r1(yy - wdt / 2 + R(-3, 3))]); bot.unshift([x, r1(yy + wdt / 2 + R(-3, 3))]);
    }
    hole._late = hole._late || [];
    hole._late.push({ s: 'void', g: 'poly', pts: [...top, ...bot], kind: 'ravine' });
  } else if (themeId === 'mountain' && chance(0.55)) {
    const d = par === 3 ? R(50, total - 45) : R(180, total - 70), p = along(C, d);
    const pts = [];
    for (let x = -50; x <= W + 50; x += 16) pts.push([x, r1(p.y + Math.sin(x / 19 + seed) * 9), 7]);
    hole._late = hole._late || [];
    hole._late.push({ s: 'water', g: 'path', pts, kind: 'stream' });
  }
  if (themeId === 'tropical') {
    hole._late = hole._late || [];
    if (par === 3 && chance(0.75)) {
      const p = along(C, total * R(0.45, 0.62));
      hole._late.push({ s: 'water', g: 'ellipse', x: r1(p.x), y: r1(p.y), rx: R(45, 70), ry: R(22, 34), rot: R(-0.3, 0.3), kind: 'lagoon' });
    } else if (par > 3) {
      const d = par === 5 && chance(0.6) ? R(300, 340) : R(200, 270);
      const p = along(C, d), off = (chance(0.5) ? 1 : -1) * (par === 5 && d > 290 ? 0 : fw * 0.75);
      hole._late.push({ s: 'water', g: 'ellipse', x: r1(p.x + p.nx * off), y: r1(p.y + p.ny * off), rx: R(22, 38), ry: R(16, 26), rot: R(0, 3), kind: 'lagoon' });
    }
  }
  if (themeId === 'desert' && chance(0.45)) {
    const a = R(0, Math.PI * 2), dd = Math.max(greenRx, greenRy) + R(14, 20);
    hole._late = hole._late || [];
    const ox = green.x + Math.cos(a) * dd, oy = green.y + Math.sin(a) * dd;
    hole._late.push({ s: 'water', g: 'ellipse', x: r1(ox), y: r1(oy), rx: R(10, 16), ry: R(8, 12), rot: R(0, 3), kind: 'oasis' });
    for (let k = 0; k < 3; k++) hole.trees.push({ x: r1(ox + R(-16, 16)), y: r1(oy + R(-14, 14)), r: 4.4, h: 13, kind: 'palm' });
  }

  // fairway bunkers in the landing zone
  if (par > 3 && (themeId === 'tropical' || themeId === 'mountain' || themeId === 'desert')) {
    const n = RI(1, 2);
    for (let i = 0; i < n; i++) {
      const p = along(C, R(215, 265)), side = chance(0.5) ? 1 : -1, off = side * (fw / 2 + R(-6, 3));
      S.push({ s: 'sand', g: 'ellipse', x: r1(p.x + p.nx * off), y: r1(p.y + p.ny * off), rx: r1(R(7, 12)), ry: r1(R(4, 7)), rot: r1(Math.atan2(p.ty, p.tx) + R(-0.3, 0.3)) });
    }
  }
  if (hole._late) { S.push(...hole._late); delete hole._late; }
  if (hole._ocean) { S.push(hole._ocean); delete hole._ocean; }

  // --- green complex ---
  if (themeId !== 'city' && themeId !== 'fantasy') S.push({ s: 'fringe', g: 'ellipse', x: r1(green.x), y: r1(green.y), rx: r1(greenRx + 4), ry: r1(greenRy + 4), rot: r1(greenRot) });
  if (themeId === 'fantasy') S.push({ s: 'fairway', g: 'ellipse', x: r1(green.x), y: r1(green.y), rx: r1(greenRx + 8), ry: r1(greenRy + 8), rot: r1(greenRot) });
  if (themeId !== 'fantasy' && themeId !== 'city') {
    const nb = RI(1, 3);
    for (let i = 0; i < nb; i++) {
      const a = R(-Math.PI, Math.PI);
      const rr = Math.max(greenRx, greenRy) + R(3, 6);
      S.push({ s: 'sand', g: 'ellipse', x: r1(green.x + Math.cos(a) * rr), y: r1(green.y + Math.sin(a) * rr), rx: r1(R(6, 10)), ry: r1(R(4, 6)), rot: r1(a + Math.PI / 2) });
    }
  }
  S.push({ s: greenSurf, g: 'ellipse', x: r1(green.x), y: r1(green.y), rx: r1(greenRx), ry: r1(greenRy), rot: r1(greenRot), green: true });
  S.push({ s: 'tee', g: 'rect', x: r1(tee.x - 9), y: r1(tee.y - 6), w: 18, h: 12, tee: true });

  // pin placement on the green
  const pa = R(0, Math.PI * 2), pr = R(0, 0.55);
  hole.pin = { x: r1(green.x + Math.cos(pa) * greenRx * pr), y: r1(green.y + Math.sin(pa) * greenRy * pr) };
  hole.greenShape = { x: green.x, y: green.y, rx: greenRx, ry: greenRy, rot: greenRot };

  // green slope (break)
  R(0, 1); R(0, 1); // (old single-tilt green slope draws — kept so the rest of the hole stays identical)
  const GS = { x: green.x, y: green.y, rx: greenRx, ry: greenRy, rot: greenRot };
  hole.relief = makeRelief(seed * 7 + 13, GS, th.relief);
  hole.pin = placePin(seed * 11 + 5, GS, hole.relief, th.relief.max);
  hole.cond = midConditions(themeId); hole.greenDecel = greenDecelFor(hole.cond);
  // fairway slopes / mounds
  const nSl = themeId === 'mountain' ? RI(3, 5) : themeId === 'fantasy' || themeId === 'city' ? 0 : RI(0, 2);
  for (let i = 0; i < nSl && par > 3; i++) {
    const p = along(C, R(60, total - 50)), m = themeId === 'mountain' ? R(3, 7) : R(2, 4), a = R(0, Math.PI * 2);
    hole.slopes.push({ g: 'ellipse', x: r1(p.x + p.nx * R(-15, 15)), y: r1(p.y), rx: r1(R(18, 34)), ry: r1(R(14, 26)), rot: r1(R(0, 3)), sx: r1(Math.cos(a) * m), sy: r1(Math.sin(a) * m) });
  }

  // --- trees & obstacles ---
  const treeKind = { tropical: 'palm', desert: 'cactus', mountain: 'pine', city: null, fantasy: 'willow' }[themeId];
  const nTrees = { tropical: 38, desert: 30, mountain: 70, city: 0, fantasy: 16 }[themeId];
  const probeHole = { ...hole };
  let placed = 0, tries = 0;
  while (placed < nTrees && tries < nTrees * 8) {
    tries++;
    const p = along(C, R(-10, total + 10));
    const side = chance(0.5) ? 1 : -1;
    const off = side * (fw / 2 + R(6, 70));
    const x = p.x + p.nx * off, y = p.y + p.ny * off;
    if (x < 5 || x > W - 5 || y < 5 || y > H - 5) continue;
    const sf = surfaceAt(probeHole, x, y);
    if (!['rough', 'waste', 'beach', 'fairway'].includes(sf)) continue;
    if (sf === 'fairway' && themeId !== 'fantasy') continue;
    if (Math.hypot(x - tee.x, y - tee.y) < 18 || Math.hypot(x - green.x, y - green.y) < Math.max(greenRx, greenRy) + 8) continue;
    if (distToCenter(C, x, y) < fw / 2 + 4 && themeId !== 'fantasy') continue;
    const kind = themeId === 'desert' && chance(0.3) ? 'boulder' : treeKind;
    const def = { palm: [4.8, 14], pine: [5.4, 16], cactus: [2.1, 6], boulder: [3, 2.5], willow: [3.2, 10] }[kind];
    hole.trees.push({ x: r1(x), y: r1(y), r: r1(def[0] * R(0.85, 1.2)), h: def[1], kind });
    placed++;
  }
  // a strategic tree guarding the dogleg corner
  if (par > 3 && treeKind && themeId !== 'fantasy') {
    const p = along(C, R(200, 250)), side = dog > 0 ? -1 : 1;
    const off = side * (fw / 2 - R(1, 5));
    hole.trees.push({ x: r1(p.x + p.nx * off), y: r1(p.y + p.ny * off), r: treeKind === 'cactus' ? 2.4 : 5.6, h: treeKind === 'cactus' ? 7 : 17, kind: treeKind === 'cactus' ? 'cactus' : treeKind });
  }
  if (themeId === 'fantasy') {
    for (let i = 0; i < 4; i++) {
      const p = along(C, R(40, total - 30)), off = (chance(0.5) ? 1 : -1) * R(8, 22);
      const x = p.x + p.nx * off, y = p.y + p.ny * off;
      if (surfaceAt(probeHole, x, y) === 'void') continue;
      // (giant bouncy mushrooms removed — too fictional for a tournament)
    }
  }

  // --- moving obstacles ---
  const nearGreen = along(C, total - Math.max(greenRy, 14) - 16);
  if (themeId === 'tropical' && par > 3) {
    const p = along(C, R(150, 200));
    hole.movers.push({ type: 'slider', shape: 'box', kind: 'cart', hw: 2, hh: 1.2, h: 1.6, x1: r1(p.x - p.nx * (fw / 2 + 6)), y1: r1(p.y - p.ny * (fw / 2 + 6)), x2: r1(p.x + p.nx * (fw / 2 + 6)), y2: r1(p.y + p.ny * (fw / 2 + 6)), period: R(5, 8) });
  }
  if (themeId === 'tropical' && hole.oceanSide) {
    for (let k = 0; k < 2; k++) {
      const y = R(80, H - 80), x = hole.oceanSide > 0 ? W - 50 : 50;
      hole.movers.push({ type: 'slider', kind: 'crab', r: 0.9, h: 0.8, x1: x - 8, y1: r1(y), x2: x + 8, y2: r1(y + 6), period: R(3, 5), phase: R(0, 6) });
    }
  }
  if (themeId === 'desert') {
    for (let k = 0; k < (par === 3 ? 1 : 3); k++) {
      const p = along(C, R(80, total - 40));
      hole.movers.push({ type: 'slider', kind: 'tumbleweed', r: 1.5, h: 1.8, x1: r1(p.x - p.nx * 45), y1: r1(p.y - p.ny * 45), x2: r1(p.x + p.nx * 45), y2: r1(p.y + p.ny * 45), period: R(7, 12), phase: R(0, 6) });
    }
  }
  if (themeId === 'mountain' && par > 3) {
    const p = along(C, R(240, total - 60));
    hole.movers.push({ type: 'slider', kind: 'goat', r: 1.3, h: 1.6, x1: r1(p.x - p.nx * 30), y1: r1(p.y - p.ny * 30), x2: r1(p.x + p.nx * 30), y2: r1(p.y + p.ny * 30), period: R(8, 12), phase: R(0, 6) });
  }
  if (themeId === 'city') {
    for (let k = 0; k < (par === 3 ? 1 : 2); k++) {
      const p = along(C, R(60, total - 60));
      hole.movers.push({ type: 'orbit', kind: 'drone', r: 2.2, h: 30, cx: r1(p.x), cy: r1(p.y), R: R(14, 26), speed: (chance(0.5) ? 1 : -1) * R(0.5, 0.9), a0: R(0, 6) });
    }
    hole.movers.push({ type: 'slider', shape: 'box', kind: 'servicecart', hw: 1.4, hh: 1.4, h: 1.5, x1: r1(nearGreen.x - nearGreen.nx * 14), y1: r1(nearGreen.y - nearGreen.ny * 14), x2: r1(nearGreen.x + nearGreen.nx * 14), y2: r1(nearGreen.y + nearGreen.ny * 14), period: R(4, 6) });
  }
  if (themeId === 'fantasy') {
    // (windmill & UFO removed; their random draws are kept so the rest of each hole is unchanged)
    chance(0.5); R(0.8, 1.3); R(0, 3); R(18, 30); R(0.4, 0.7); R(0, 6);
  }

  // --- elevation & wind ---
  if (themeId === 'mountain' && par < 5) hole.elev = Math.round(R(6, 18));
  const ws = R(th.wind[0], th.wind[1]), wa = R(0, Math.PI * 2);
  hole.wind = { x: r1(Math.cos(wa) * ws), y: r1(Math.sin(wa) * ws) };
  hole.yards = Math.round(Math.hypot(hole.pin.x - tee.x, hole.pin.y - tee.y) * 0 + total);
  delete hole.center; // not needed on the wire
  hole.center = C.filter((_, i) => i % 3 === 0).map((p) => [r1(p.x), r1(p.y)]);
  return hole;
}

// ---------- Longest Drive range ----------
function genDriveRange(themeId, seed, round) {
  const th = COURSES[themeId];
  const { R } = mk(seed + round * 97);
  const W = 260, H = 470;
  const tee = { x: W / 2, y: H - 30 };
  const voidBase = themeId === 'city';
  const hole = {
    id: `${themeId}-drive-${round}`, theme: themeId, name: 'Long Drive Range', num: round + 1, par: 0, drive: true,
    w: W, h: H, base: voidBase ? 'void' : 'oob', shapes: [], slopes: [], trees: [], walls: [], boxes: [], bumpers: [], movers: [], pads: [], portals: [], decor: [],
    tee, pin: { x: W / 2, y: -1000 }, greenDecel: 1, cupR: 0.1, elev: themeId === 'mountain' || themeId === 'alpine' || themeId === 'coastal' ? 14 : 0, yards: 0, scenery: [],
  };
  const grid = { tropical: 'rough', desert: 'waste', mountain: 'rough', city: 'roof', fantasy: 'rough', canyon: 'waste', championship: 'rough' }[themeId] || 'rough';
  hole.shapes.push({ s: grid, g: 'rect', x: 40, y: 10, w: W - 80, h: H - 10, kind: voidBase ? 'island' : undefined });
  hole.shapes.push({ s: 'fairway', g: 'path', pts: [[W / 2, H - 60, 46], [W / 2, H / 2, 52], [W / 2, 30, 58]] });
  if (themeId === 'tropical') hole.shapes.push({ s: 'water', g: 'ellipse', x: W / 2 + R(-30, 30), y: 150, rx: 26, ry: 14, rot: 0, kind: 'lagoon' });
  if (themeId === 'desert') hole.shapes.push({ s: 'sand', g: 'ellipse', x: W / 2 + R(-25, 25), y: 170, rx: 14, ry: 8, rot: 0 });
  hole.shapes.push({ s: 'tee', g: 'rect', x: tee.x - 9, y: tee.y - 6, w: 18, h: 12, tee: true });
  hole.markers = true;
  const tk = { tropical: 'palm', desert: 'cactus', mountain: 'pine', fantasy: 'willow', coastal: 'cypress', alpine: 'fir', jungle: 'jungle', canyon: 'saguaro', island: 'palm', championship: 'oak' }[themeId];
  if (tk) for (let y = 60; y < H - 60; y += 34) {
    hole.trees.push({ x: 52 + R(-4, 4), y: y + R(-6, 6), r: tk === 'cactus' ? 2.2 : 4.6, h: 14, kind: tk });
    hole.trees.push({ x: W - 52 + R(-4, 4), y: y + R(-6, 6), r: tk === 'cactus' ? 2.2 : 4.6, h: 14, kind: tk });
  }
  if (themeId === 'city') hole.movers.push({ type: 'orbit', kind: 'drone', r: 2.2, h: 30, cx: W / 2, cy: 220, R: 30, speed: 0.6, a0: 0 });
  const ws = R(th.wind[0], th.wind[1]) * 0.8, wa = R(0, Math.PI * 2);
  hole.wind = { x: r1(Math.cos(wa) * ws), y: r1(Math.sin(wa) * ws) };
  return hole;
}

// ---------- Mini golf ----------
const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]];
function genMini(seed, idx) {
  const { R, RI, pick, chance, rng } = mk(seed);
  const CELL = 9, COLS = 5, ROWS = 7, M = 6;
  const target = clamp(3 + Math.floor(idx / 3) + RI(0, 2), 3, 8);
  let path = null;
  for (let attempt = 0; attempt < 400 && !path; attempt++) {
    const p = [[RI(0, COLS - 1), ROWS - 1]];
    const seen = new Set([p[0].join()]);
    while (p.length < target) {
      const [cx, cy] = p[p.length - 1];
      const opts = DIRS.map(([dx, dy]) => [cx + dx, cy + dy]).filter(([x, y]) => x >= 0 && y >= 0 && x < COLS && y < ROWS && !seen.has(`${x},${y}`));
      if (!opts.length) break;
      // prefer moving up and making turns
      opts.sort(() => rng() - 0.5);
      const up = opts.find(([, y]) => y < cy);
      const nxt = up && chance(0.45) ? up : opts[0];
      p.push(nxt); seen.add(nxt.join());
    }
    if (p.length >= target) path = p;
  }
  const W = COLS * CELL + M * 2, H = ROWS * CELL + M * 2;
  const cellRect = ([cx, cy]) => ({ x: M + cx * CELL, y: M + cy * CELL });
  const hole = {
    id: `mini-${idx}`, theme: 'mini', name: NAMES.mini[idx % 18], num: idx + 1, par: 2, mini: true,
    w: W, h: H, base: 'oob', shapes: [], slopes: [], trees: [], walls: [], boxes: [], bumpers: [], movers: [], pads: [], portals: [], decor: [],
    tee: null, pin: null, greenDecel: 1, cupR: 0.5, elev: 0, wind: { x: 0, y: 0 }, puttMax: 34, yards: 0,
    feltColor: pick(['#19c37d', '#2fb5ff', '#ff5fa2', '#9b6bff', '#ff9f1a', '#20d6c7']),
  };
  const idxOf = new Map(path.map((c, i) => [c.join(), i]));
  for (const c of path) {
    const r = cellRect(c);
    hole.shapes.push({ s: 'carpet', g: 'rect', x: r.x - 0.05, y: r.y - 0.05, w: CELL + 0.1, h: CELL + 0.1 });
  }
  // walls on edges not connecting consecutive path cells
  path.forEach((c, i) => {
    const r = cellRect(c);
    DIRS.forEach(([dx, dy], di) => {
      const nk = `${c[0] + dx},${c[1] + dy}`;
      const j = idxOf.get(nk);
      if (j !== undefined && Math.abs(j - i) === 1) return;
      const seg = [
        [r.x, r.y, r.x + CELL, r.y], [r.x + CELL, r.y, r.x + CELL, r.y + CELL],
        [r.x, r.y + CELL, r.x + CELL, r.y + CELL], [r.x, r.y, r.x, r.y + CELL],
      ][di];
      hole.walls.push({ x1: seg[0], y1: seg[1], x2: seg[2], y2: seg[3], h: 0.9, t: 0.7, rest: 0.78, kind: 'rail' });
    });
  });
  const ctr = (c) => { const r = cellRect(c); return { x: r.x + CELL / 2, y: r.y + CELL / 2 }; };
  hole.tee = ctr(path[0]);
  const last = ctr(path[path.length - 1]);
  hole.pin = { x: r1(last.x + R(-2, 2)), y: r1(last.y + R(-2, 2)) };
  hole.shapes.push({ s: 'tee', g: 'rect', x: hole.tee.x - 2, y: hole.tee.y - 1.5, w: 4, h: 3, tee: true, mini: true });

  // obstacles in middle cells
  const mids = path.slice(1, -1).map((c, k) => ({ c, i: k + 1 }));
  const straight = mids.filter(({ i }) => {
    const a = path[i - 1], b = path[i + 1];
    return a[0] === b[0] || a[1] === b[1];
  });
  const used = new Set();
  const kinds = ['windmill', 'bumpers', 'slider', 'ramp', 'tunnel', 'slope', 'sand', 'boost', 'spinner2'];
  const nObs = clamp(1 + Math.floor(path.length / 3), 1, 4);
  let obsCount = 0;
  for (let k = 0; k < nObs; k++) {
    const kind = kinds[(idx * 3 + k * 5 + RI(0, 2)) % kinds.length];
    const pool = (kind === 'ramp' || kind === 'windmill' || kind === 'boost' || kind === 'slider') ? straight : mids;
    const cand = pool.filter(({ i }) => !used.has(i));
    if (!cand.length) continue;
    const { c, i } = pick(cand);
    used.add(i);
    const o = ctr(c), r = cellRect(c);
    const dIn = [c[0] - path[i - 1][0], c[1] - path[i - 1][1]];
    const horiz = dIn[0] !== 0;
    obsCount++;
    if (kind === 'windmill') {
      hole.movers.push({ type: 'spinner', kind: 'windmill', x: o.x, y: o.y, len: CELL * 0.42, n: 4, w: 0.7, h: 2.5, speed: R(1.1, 1.8) * (chance(0.5) ? 1 : -1), a0: R(0, 3) });
    } else if (kind === 'spinner2') {
      hole.movers.push({ type: 'spinner', kind: 'bar', x: o.x, y: o.y, len: CELL * 0.4, n: 2, w: 0.7, h: 1.5, speed: R(1.4, 2.2) * (chance(0.5) ? 1 : -1), a0: R(0, 3) });
    } else if (kind === 'bumpers') {
      for (let b = 0; b < 3; b++) hole.bumpers.push({ x: r1(r.x + R(2.2, CELL - 2.2)), y: r1(r.y + R(2.2, CELL - 2.2)), r: 0.8, h: 1.5, rest: 1.3, kind: 'post' });
    } else if (kind === 'slider') {
      const a = horiz ? { x1: o.x, y1: r.y + 1.6, x2: o.x, y2: r.y + CELL - 1.6 } : { x1: r.x + 1.6, y1: o.y, x2: r.x + CELL - 1.6, y2: o.y };
      hole.movers.push({ type: 'slider', shape: 'box', kind: 'block', hw: horiz ? 0.8 : 1.6, hh: horiz ? 1.6 : 0.8, h: 1.2, ...a, period: R(2.2, 3.5) });
    } else if (kind === 'ramp') {
      // water moat across the cell with a jump pad before it
      const moat = horiz ? { x: o.x - 1, y: r.y, w: 2.2, h: CELL } : { x: r.x, y: o.y - 1, w: CELL, h: 2.2 };
      hole.shapes.push({ s: 'water', g: 'rect', ...moat, kind: 'moat' });
      hole.pads.push({ type: 'jump', x: o.x - dIn[0] * 3.2, y: o.y - dIn[1] * 3.2, r: 1.5, dx: dIn[0], dy: dIn[1], power: 8, min: 14, kind: 'ramp' });
    } else if (kind === 'tunnel') {
      // tunnel to a later cell (shortcut!)
      const j = Math.min(path.length - 2, i + 2);
      if (j > i) {
        const b = ctr(path[j]);
        const out = [path[j + 1][0] - path[j][0], path[j + 1][1] - path[j][1]];
        hole.portals.push({ a: { x: o.x, y: o.y }, b: { x: b.x - out[0] * 2, y: b.y - out[1] * 2 }, r: 1.3, dx: out[0], dy: out[1], kind: 'tunnel' });
      }
    } else if (kind === 'slope') {
      const a = R(0, Math.PI * 2), m = R(2.5, 4);
      hole.slopes.push({ g: 'rect', x: r.x, y: r.y, w: CELL, h: CELL, sx: r1(Math.cos(a) * m), sy: r1(Math.sin(a) * m) });
    } else if (kind === 'sand') {
      hole.shapes.push({ s: 'sand', g: 'ellipse', x: o.x + R(-1.5, 1.5), y: o.y + R(-1.5, 1.5), rx: 2.6, ry: 1.8, rot: R(0, 3) });
    } else if (kind === 'boost') {
      hole.pads.push({ type: 'boost', x: o.x, y: o.y, r: 1.4, dx: dIn[0], dy: dIn[1], power: 16, kind: 'loop' });
    }
  }
  // cup-side slope on later holes
  if (idx >= 3 && chance(0.6)) {
    const a = R(0, Math.PI * 2), m = R(0.8, 1.8), lr = cellRect(path[path.length - 1]);
    hole.slopes.push({ g: 'rect', x: lr.x, y: lr.y, w: CELL, h: CELL, sx: r1(Math.cos(a) * m), sy: r1(Math.sin(a) * m) });
  }
  hole.par = path.length <= 3 ? 2 : path.length <= 6 ? 3 : 4;
  if (obsCount >= 3 && path.length > 5) hole.par = Math.min(4, hole.par + 1);
  hole.yards = path.length * CELL;
  hole.center = path.map((c) => { const o = ctr(c); return [o.x, o.y]; });
  return hole;
}

// ---------- public API ----------
const cache = new Map();
function baseHole(c, index) {
  const key = `${c.id}:base:${index}`;
  if (cache.has(key)) return cache.get(key);
  const h = c.real ? buildRealHole(c, c.holes[index % 18], index % 18, KIT) : c.mini ? genMini(c.seed * 31 + index * 7919, index) : c.scenic ? genScenic(c.id, index, c.seed * 31 + index * 7919, KIT, COURSES) : genStandard(c.id, PARS[index % 18], c.seed * 31 + index * 7919, index);
  cache.set(key, h);
  return h;
}
// courses built on grass or desert are laid out as one connected property (see property.js)
const CONNECT_BASES = new Set(['rough', 'waste', 'deep']);
const props = new Map();
export function getBaseHole(courseId, index) { return baseHole(COURSES[courseId] || COURSES.tropical, index); }
export function isConnected(courseId) { const c = COURSES[courseId]; return !!c && !c.mini && CONNECT_BASES.has(baseHole(c, 0).base); }
export function getProperty(courseId) {
  if (!isConnected(courseId)) return null;
  if (props.has(courseId)) return props.get(courseId);
  const c = COURSES[courseId], holes = Array.from({ length: 18 }, (_, i) => baseHole(c, i));
  const P = { ...layoutProperty(holes, c.route), holes0: holes, courseId };
  props.set(courseId, P);
  return P;
}
export function getHole(courseId, index) {
  const key = `${courseId}:${index}`;
  if (cache.has(key)) return cache.get(key);
  const c = COURSES[courseId] || COURSES.tropical;
  let h = baseHole(c, index);
  const P = getProperty(c.id);
  if (P) {
    const i = index % 18, h0 = h;
    const k = connectHole(h0, i, P.holes0, P, (x, y) => surfaceAt(h0, x, y));
    const ownTrees = h0.trees.filter((t) => !k.keepOut.some((q) => inShape(q, t.x, t.y)));
    // borrowed trees never stand on this hole's tee, green or line to the green
    const clear = (t) => Math.hypot(t.x - h0.tee.x, t.y - h0.tee.y) > 16 && Math.hypot(t.x - h0.pin.x, t.y - h0.pin.y) > 18 && !['tee', 'green', 'fringe', 'fairway'].includes(surfaceAt(h0, t.x, t.y));
    h = { ...h0, shapes: [...k.shapes, ...h0.shapes], trees: [...ownTrees, ...k.trees.filter(clear)], scenery: [...(h0.scenery || []), ...k.flags], prop: k.prop };
  }
  cache.set(key, h);
  return h;
}
export function getCTPHole(courseId, round) {
  const key = `${courseId}:ctp:${round}`;
  if (cache.has(key)) return cache.get(key);
  const c = COURSES[courseId] || COURSES.tropical;
  let h;
  if (c.real) { // closest to the pin: the course's real par 3s in turn
    const p3 = c.holes.map((x, i) => [x, i]).filter(([x]) => x.par === 3), [sp, i] = p3[round % p3.length];
    h = buildRealHole(c, sp, i, KIT);
  } else if (c.mini) h = genMini(c.seed * 13 + round * 3571 + 5, 4 + (round % 5));
  else if (c.scenic) h = genScenic(c.id, round, c.seed * 17 + round * 104729, KIT, COURSES, 3);
  else h = genStandard(c.id, 3, c.seed * 17 + round * 104729, round);
  h = { ...h, id: `${courseId}-ctp-${round}`, num: round + 1, ctp: true };
  cache.set(key, h);
  return h;
}
export function getDriveHole(courseId, round) {
  const key = `${courseId}:drive:${round}`;
  if (cache.has(key)) return cache.get(key);
  const id = COURSES[courseId] && !COURSES[courseId].mini ? courseId : 'tropical';
  const h = genDriveRange(id, COURSES[id].seed, round);
  cache.set(key, h);
  return h;
}
export function totalPar(courseId, n) {
  // (uses each course's own par sequence)
  let p = 0;
  for (let i = 0; i < n; i++) p += getHole(courseId, i).par;
  return p;
}
export { inShape };
