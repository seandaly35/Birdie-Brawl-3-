// Birdie Brawl — the six "scenic" courses: Coastal Cliffs, Alpine Summit, Jungle Expedition,
// Desert Canyon, Island Paradise and The Championship Course. Each has its own hole layouts,
// terrain, hazards, green style, wind and scenery. Fixed seeds → every room plays the same course.
import { surfaceAt } from './physics.js';

const NAMES = {
  coastal: ['Lighthouse', 'Gull’s Rest', 'Sea Stack', 'Breakers', 'Smugglers Cove', 'Cliff Walk', 'Salt Spray', 'Kelp Point', 'Widow’s Watch', 'Tidebreak', 'Puffin Ledge', 'The Narrows', 'Shipwreck Rock', 'Headland', 'Foghorn', 'Storm Wall', 'Harbour Lights', 'The Last Cliff'],
  alpine: ['Edelweiss', 'Gondola', 'The Chute', 'Glacier Tongue', 'Ibex Ledge', 'Snowfield', 'Sky Peak View', 'Avalanche Gully', 'Chalet', 'Crevasse', 'Marmot Meadow', 'Ice Falls', 'High Col', 'Rock Garden', 'Cable Car', 'Summit Ridge', 'Alpenglow', 'The Peak'],
  jungle: ['Base Camp', 'Vine Alley', 'Toucan Tee', 'Monkey Business', 'Hidden Falls', 'Quicksand Creek', 'Temple Steps', 'Canopy Walk', 'Jaguar Run', 'Orchid Bend', 'Lost River', 'Parrot Point', 'Croc Crossing', 'Bamboo Gate', 'Thunder Falls', 'Explorer’s Rest', 'Idol Isle', 'The Lost City'],
  canyon: ['Red Rock', 'Mesa Gate', 'Hoodoo', 'Arches', 'Slot Canyon', 'Dry Wash', 'Eagle’s Perch', 'Sandstone', 'Painted Wall', 'Rattler', 'Butte Bend', 'Dust Bowl', 'Gold Mine', 'Bluff Edge', 'Canyon Leap', 'Sunset Mesa', 'Stagecoach', 'The Big Canyon'],
  island: ['First Landing', 'Coral Hop', 'Lagoon Shot', 'Turtle Island', 'Sandbar', 'Atoll', 'Driftwood', 'Reef Carry', 'Castaway', 'Dolphin Bay', 'Bottle Message', 'Hammock Isle', 'Outrigger', 'Pearl Diver', 'Tiki Island', 'Seashell', 'Sunset Sail', 'Paradise Cove'],
  championship: ['Opening Drive', 'Magnolia', 'The Oaks', 'Long Valley', 'Redan', 'Cathedral', 'Eden', 'Punchbowl', 'The Turn', 'Bishop’s Bend', 'Hogback', 'Tall Elms', 'Heartbreak', 'Lakeside', 'Long Haul', 'The Gauntlet', 'Island Green', 'Home Hole'],
};
const PARS = {
  default: [4, 3, 5, 4, 4, 3, 4, 5, 4, 4, 5, 3, 4, 4, 3, 5, 4, 4],
  championship: [4, 4, 3, 5, 4, 4, 3, 4, 5, 4, 4, 3, 4, 5, 4, 4, 3, 4],
};
export function scenicPar(themeId, idx) { return (PARS[themeId] || PARS.default)[idx % 18]; }

export function genScenic(themeId, idx, seed, K, COURSES, forcePar) {
  const th = COURSES[themeId];
  const { mk, buildCenter, along, pathShape, distToCenter, clamp, r1, makeRelief, placePin, midConditions, greenDecelFor } = K;
  const { R, RI, pick, chance } = mk(seed);
  const par = forcePar || scenicPar(themeId, idx);
  const champ = themeId === 'championship';
  const finish = champ && !forcePar ? idx % 18 : -1; // 15 = 16th, 16 = 17th, 17 = 18th
  let L = par === 3 ? R(130, 190) : par === 4 ? R(320, 400) : R(470, 535);
  if (champ) L = par === 3 ? R(150, 200) : par === 4 ? R(360, 425) : R(505, 545);
  if (finish === 15 || finish === 17) L = R(415, 440);
  const W = 320, H = Math.round(L + 110);
  const tee = { x: 160 + R(-30, 30), y: H - 45 };
  let dog = par === 3 ? R(-25, 25) : (chance(0.8) ? (chance(0.5) ? 1 : -1) * R(30, 75) : R(-15, 15));
  const sea = themeId === 'coastal' ? (chance(0.5) ? 1 : -1) : 0;
  if (sea) dog = sea * Math.abs(dog) * 0.7; // coastal holes bend toward the cliffs
  const green = { x: clamp(160 + dog * R(0.4, 1.1), 75, 245), y: 55 };
  const mid = { x: clamp(tee.x + dog + R(-15, 15), 60, 260), y: tee.y - L * R(0.5, 0.62) };
  const C = buildCenter(tee, mid, green);
  const total = C[C.length - 1].d;
  const fw = { coastal: R(32, 42), alpine: R(22, 30), jungle: R(25, 32), canyon: R(28, 36), island: R(34, 44), championship: R(30, 38) }[themeId];
  const hole = {
    id: `${themeId}-${idx}`, theme: themeId, name: NAMES[themeId][idx % 18], num: idx + 1, par,
    w: W, h: H, base: 'rough', shapes: [], slopes: [], trees: [], walls: [], boxes: [], bumpers: [],
    movers: [], pads: [], portals: [], decor: [], scenery: [],
    tee, pin: null, greenDecel: 1, cupR: 0.55, elev: 0, yards: 0, wind: { x: 0, y: 0 },
  };
  const S = hole.shapes, late = [], top = [];
  const greenRx = R(13, 19), greenRy = R(11, 16), greenRot = R(0, Math.PI);
  const GS = { x: green.x, y: green.y, rx: greenRx, ry: greenRy, rot: greenRot };
  const P = (d, off = 0) => { const p = along(C, d); return { x: p.x + p.nx * off, y: p.y + p.ny * off, p }; };
  const nearTeeOrGreen = (x, y, pad = 0) => Math.hypot(x - tee.x, y - tee.y) < 20 + pad || Math.hypot(x - green.x, y - green.y) < Math.max(greenRx, greenRy) + 10 + pad;

  // ================= theme layouts =================
  if (themeId === 'coastal') {
    // the cliff edge runs down one side; beyond it, a long drop into the sea
    const edge = (y) => (sea > 0 ? W - R(0, 0) - 52 : 52) + Math.sin(y / 41 + seed) * 9 + Math.sin(y / 13 + seed * 2) * 3;
    const cliff = [], water = [];
    for (let y = -80; y <= H + 80; y += 16) { const e = edge(y); cliff.push([r1(e), y]); water.push([r1(e + sea * 5), y]); }
    const far = sea > 0 ? W + 140 : -140;
    S.push({ s: 'rock', g: 'poly', pts: [...cliff, [far, H + 80], [far, -80]], kind: 'cliff' });
    late.push({ s: 'water', g: 'poly', pts: [...water, [far, H + 80], [far, -80]], kind: 'sea', side: sea });
    hole.seaSide = sea;
    if (par > 3) S.push(pathShape(C, 30, total - 10, fw, 'fairway', R));
    if (par === 3 && chance(0.85)) { // carry over a cove of the sea
      const q = P(total * R(0.4, 0.55));
      late.push({ s: 'water', g: 'ellipse', x: r1(q.x + sea * 40), y: r1(q.y), rx: r1(R(60, 85)), ry: r1(R(18, 28)), rot: r1(R(-0.2, 0.2)), kind: 'sea', side: sea });
    }
    // deep pot bunkers in the landing zone
    if (par > 3) for (let i = 0; i < RI(2, 4); i++) { const q = P(R(200, Math.min(290, total - 60)), (chance(0.5) ? 1 : -1) * R(0, fw * 0.45)); S.push({ s: 'pot', g: 'circle', x: r1(q.x), y: r1(q.y), r: r1(R(3, 4.5)) }); }
    hole.elev = Math.round(par === 3 ? R(12, 22) : R(8, 16));
    if (idx % 3 === 0) hole.scenery.push({ kind: 'lighthouse', x: r1(edge(H * 0.3) - sea * 16), y: r1(H * 0.3) });
  } else if (themeId === 'alpine') {
    if (par > 3) S.push(pathShape(C, 30, total - 10, fw, 'fairway', R));
    for (let i = 0; i < RI(4, 7); i++) { // snowfields
      const q = P(R(-10, total + 10), (chance(0.5) ? 1 : -1) * R(fw * 0.8, 90));
      if (!nearTeeOrGreen(q.x, q.y)) S.push({ s: 'snow', g: 'ellipse', x: r1(q.x), y: r1(q.y), rx: r1(R(12, 26)), ry: r1(R(8, 16)), rot: r1(R(0, 3)) });
    }
    for (let i = 0; i < RI(3, 5); i++) { // rock outcrops right on the fairway edge
      const q = P(R(60, total - 40), (chance(0.5) ? 1 : -1) * (fw / 2 + R(-2, 6)));
      if (!nearTeeOrGreen(q.x, q.y)) S.push({ s: 'rock', g: 'ellipse', x: r1(q.x), y: r1(q.y), rx: r1(R(5, 10)), ry: r1(R(4, 7)), rot: r1(R(0, 3)), kind: 'outcrop' });
    }
    if (par > 3 && chance(0.75)) { // glacier stream
      const q = P(R(130, 190)); const pts = [];
      for (let x = -50; x <= W + 50; x += 16) pts.push([x, r1(q.y + Math.sin(x / 21 + seed) * 10), 6]);
      late.push({ s: 'water', g: 'path', pts, kind: 'glacier' });
    }
    // elevated green: false fronts and run-offs push weak shots away from the putting surface
    const Rg = Math.max(greenRx, greenRy) + 7;
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2 + R(-0.2, 0.2);
      hole.slopes.push({ g: 'ellipse', x: r1(green.x + Math.cos(a) * Rg), y: r1(green.y + Math.sin(a) * Rg), rx: 7, ry: 4.5, rot: r1(a + Math.PI / 2), sx: r1(Math.cos(a) * R(3.5, 5.5)), sy: r1(Math.sin(a) * R(3.5, 5.5)), kind: 'falsefront' });
    }
    hole.elev = Math.round(idx % 2 ? R(14, 24) : R(4, 10));
    if (idx % 4 === 1) hole.scenery.push({ kind: 'chalet', x: r1(tee.x + (chance(0.5) ? 1 : -1) * 40), y: r1(tee.y - 6) });
  } else if (themeId === 'jungle') {
    hole.base = 'rough';
    if (par > 3) S.push(pathShape(C, 30, total - 10, fw, 'fairway', R));
    // a river winds across the hole, fed by a waterfall at the edge of the jungle
    const rd = par === 3 ? total * R(0.4, 0.6) : R(150, Math.min(240, total - 90));
    const q = P(rd), side = chance(0.5) ? 1 : -1, pts = [];
    for (let x = -60; x <= W + 60; x += 14) pts.push([x, r1(q.y + Math.sin(x / 27 + seed) * 14 + (x - q.x) * side * 0.12), r1(R(9, 13))]);
    late.push({ s: 'water', g: 'path', pts, kind: 'river' });
    const fallX = side > 0 ? W - 22 : 22, fallY = q.y + (fallX - q.x) * side * 0.12;
    hole.scenery.push({ kind: 'waterfall', x: r1(fallX), y: r1(fallY - 4), w: 16, h: 26 });
    late.push({ s: 'water', g: 'ellipse', x: r1(fallX), y: r1(fallY), rx: 16, ry: 10, rot: 0, kind: 'plunge' });
    for (let i = 0; i < RI(1, 2); i++) { // quicksand
      const m = P(R(90, total - 50), (chance(0.5) ? 1 : -1) * R(fw * 0.35, fw * 0.75));
      if (!nearTeeOrGreen(m.x, m.y)) S.push({ s: 'mud', g: 'ellipse', x: r1(m.x), y: r1(m.y), rx: r1(R(5, 8)), ry: r1(R(4, 6)), rot: r1(R(0, 3)) });
    }
    if (chance(0.5)) { const z = P(R(60, total - 60), (chance(0.5) ? 1 : -1) * R(fw * 0.8, fw * 1.4)); hole.scenery.push({ kind: chance(0.5) ? 'ruins' : 'idol', x: r1(z.x), y: r1(z.y) }); }
  } else if (themeId === 'canyon') {
    hole.base = 'waste';
    if (par > 3) {
      const nIsl = par === 4 ? 2 : 3; let d = 30; const seg = (total - 50) / nIsl;
      for (let i = 0; i < nIsl; i++) { const a = d + (i ? R(20, 35) : 0), b = d + seg; if (b - a > 30) S.push(pathShape(C, a, b, fw, 'fairway', R, 14)); d = b; }
    }
    // the canyon itself: a deep chasm you have to carry
    if (par > 3 || chance(0.7)) {
      const cq = P(par === 3 ? total * R(0.35, 0.55) : R(140, Math.min(210, total - 110))), wdt = R(18, 28);
      const tp = [], bt = [];
      for (let x = -80; x <= W + 80; x += 16) { const yy = cq.y + Math.sin(x / 29 + seed) * 7; tp.push([x, r1(yy - wdt / 2 + R(-3, 3))]); bt.unshift([x, r1(yy + wdt / 2 + R(-3, 3))]); }
      late.push({ s: 'void', g: 'poly', pts: [...tp, ...bt], kind: 'canyon' });
    }
    // giant red mesas (out of bounds) crowding the hole
    for (let i = 0; i < RI(2, 4); i++) {
      const q = P(R(40, total - 30)), sd = chance(0.5) ? 1 : -1, off = sd * (fw / 2 + R(22, 45)), cx = q.x + q.p.nx * off, cy = q.y + q.p.ny * off;
      const rr = R(14, 28), pts = [];
      for (let k = 0; k < 10; k++) { const a = (k / 10) * Math.PI * 2; const r = rr * R(0.75, 1.15); pts.push([r1(cx + Math.cos(a) * r * 1.2), r1(cy + Math.sin(a) * r)]); }
      if (!nearTeeOrGreen(cx, cy, rr)) late.push({ s: 'redrock', g: 'poly', pts, kind: 'mesa' });
    }
    if (par > 3) for (let i = 0; i < RI(1, 3); i++) { const q = P(R(210, Math.min(280, total - 60)), (chance(0.5) ? 1 : -1) * (fw / 2 + R(-6, 2))); S.push({ s: 'pot', g: 'ellipse', x: r1(q.x), y: r1(q.y), rx: r1(R(5, 8)), ry: r1(R(4, 6)), rot: r1(R(0, 3)) }); }
    hole.elev = Math.round(R(4, 14));
  } else if (themeId === 'island') {
    hole.base = 'water';
    const isle = (x, y, rx, ry, rot, fair) => {
      S.push({ s: 'beach', g: 'ellipse', x: r1(x), y: r1(y), rx: r1(rx + 6), ry: r1(ry + 6), rot: r1(rot), kind: 'isle' });
      S.push({ s: 'rough', g: 'ellipse', x: r1(x), y: r1(y), rx: r1(rx + 1), ry: r1(ry + 1), rot: r1(rot) });
      if (fair) S.push({ s: 'fairway', g: 'ellipse', x: r1(x), y: r1(y), rx: r1(rx - 4), ry: r1(ry - 4), rot: r1(rot) });
    };
    isle(tee.x, tee.y - 4, 20, 18, 0, false);
    const nIsl = par === 3 ? 0 : par === 4 ? 1 : 2;
    const at = par === 4 ? [R(215, 245)] : [R(210, 240), R(370, 400)];
    for (let i = 0; i < nIsl; i++) { const q = P(Math.min(at[i], total - 80)); isle(q.x, q.y, R(30, 40), R(36, 50), Math.atan2(q.p.ty, q.p.tx) + Math.PI / 2 + R(-0.3, 0.3), true); }
    // green island (drawn below with the green)
    isle(green.x, green.y, greenRx + 12, greenRy + 12, greenRot, false);
    if (chance(0.5)) hole.scenery.push({ kind: 'tiki', x: r1(tee.x + (chance(0.5) ? 1 : -1) * 13), y: r1(tee.y - 12) });
  } else if (champ) {
    hole.base = 'deep';
    if (par > 3) S.push(pathShape(C, 18, total + 6, fw + 16, 'rough', () => 1, 18));
    else S.push(pathShape(C, total - 40, total + 6, 44, 'rough', () => 1, 14));
    S.push({ s: 'rough', g: 'ellipse', x: r1(tee.x), y: r1(tee.y - 10), rx: 24, ry: 26, rot: 0 });
    if (par > 3) S.push(pathShape(C, 32, total - 8, fw, 'fairway', () => 1, 18));
    // strategic fairway bunkers in the driving zone, alternating sides; a cross bunker on par 5s
    if (par > 3) {
      const nb = finish === 15 ? 4 : RI(2, 3);
      for (let i = 0; i < nb; i++) { const sd = i % 2 ? 1 : -1, q = P(R(225, 275), sd * (fw / 2 + R(-7, -1))); S.push({ s: 'sand', g: 'ellipse', x: r1(q.x), y: r1(q.y), rx: r1(R(7, 11)), ry: r1(R(4, 6)), rot: r1(Math.atan2(q.p.ty, q.p.tx) + R(-0.3, 0.3)) }); }
      if (par === 5) { const q = P(R(320, 350)); S.push({ s: 'sand', g: 'ellipse', x: r1(q.x), y: r1(q.y), rx: r1(fw * 0.42), ry: 4, rot: r1(Math.atan2(q.p.ty, q.p.tx) + Math.PI / 2) }); }
    }
    if (finish === 17) { // 18th: lake guarding the front-left of the green
      const q = P(total - 45, -R(12, 20));
      late.push({ s: 'water', g: 'ellipse', x: r1(q.x), y: r1(q.y), rx: R(40, 55), ry: R(20, 28), rot: r1(R(-0.3, 0.3)), kind: 'lake' });
      hole.scenery.push({ kind: 'grandstand', x: r1(green.x - 44), y: r1(green.y + 6), rot: -1.2 }, { kind: 'grandstand', x: r1(green.x + 44), y: r1(green.y + 2), rot: 1.2 }, { kind: 'clubhouse', x: r1(green.x), y: r1(green.y - 42) });
    }
    if (finish === 8) hole.scenery.push({ kind: 'grandstand', x: r1(green.x + 42), y: r1(green.y + 4), rot: 1.2 });
    if (idx % 18 === 0 && !forcePar) hole.scenery.push({ kind: 'leaderboard', x: r1(tee.x + 30), y: r1(tee.y - 18) });
  }

  // ================= green complex =================
  if (finish === 16) { // the 17th: an island green
    late.push({ s: 'water', g: 'ellipse', x: r1(green.x), y: r1(green.y + 6), rx: r1(greenRx + 46), ry: r1(greenRy + 40), rot: 0, kind: 'lake' });
    late.push({ s: 'rough', g: 'ellipse', x: r1(green.x), y: r1(green.y), rx: r1(greenRx + 7), ry: r1(greenRy + 7), rot: r1(greenRot), kind: 'bulkhead' });
  }
  S.push(...late);
  if (themeId === 'canyon' || themeId === 'jungle') S.push({ s: 'rough', g: 'ellipse', x: r1(green.x), y: r1(green.y), rx: r1(greenRx + 12), ry: r1(greenRy + 12), rot: r1(greenRot) });
  const greens = [];
  if (themeId === 'island') {
    // unusual green shapes: kidney, peanut or clover
    const shape = pick(['kidney', 'peanut', 'clover', 'oval']);
    const c = Math.cos(greenRot), s = Math.sin(greenRot), at = (u, v) => [green.x + u * c - v * s, green.y + u * s + v * c];
    if (shape === 'peanut') { for (const u of [-0.45, 0.45]) { const [x, y] = at(u * greenRx, 0); greens.push({ x, y, rx: greenRx * 0.6, ry: greenRy * 0.78, rot: greenRot }); } }
    else if (shape === 'kidney') { const [x1, y1] = at(-greenRx * 0.35, greenRy * 0.15); const [x2, y2] = at(greenRx * 0.35, greenRy * 0.15); greens.push({ x: x1, y: y1, rx: greenRx * 0.62, ry: greenRy * 0.7, rot: greenRot + 0.5 }, { x: x2, y: y2, rx: greenRx * 0.62, ry: greenRy * 0.7, rot: greenRot - 0.5 }); }
    else if (shape === 'clover') { for (const a of [0, 2.1, 4.2]) { const [x, y] = at(Math.cos(a) * greenRx * 0.4, Math.sin(a) * greenRy * 0.4); greens.push({ x, y, rx: greenRx * 0.55, ry: greenRy * 0.55, rot: greenRot }); } }
    else greens.push({ x: green.x, y: green.y, rx: greenRx, ry: greenRy, rot: greenRot });
    hole.greenStyle = shape;
  } else greens.push({ x: green.x, y: green.y, rx: greenRx, ry: greenRy, rot: greenRot });
  for (const g of greens) S.push({ s: 'fringe', g: 'ellipse', x: r1(g.x), y: r1(g.y), rx: r1(g.rx + 3.5), ry: r1(g.ry + 3.5), rot: r1(g.rot) });
  // greenside bunkers (deeper "pots" on the links and in the canyon)
  const nb = finish === 16 ? 1 : { coastal: RI(2, 3), alpine: RI(1, 2), jungle: RI(1, 2), canyon: RI(2, 3), island: RI(0, 1), championship: RI(3, 4) }[themeId];
  for (let i = 0; i < nb; i++) {
    const a = R(-Math.PI, Math.PI), rr = Math.max(greenRx, greenRy) + R(3, 6), kind = themeId === 'coastal' || themeId === 'canyon' ? 'pot' : 'sand';
    const x = green.x + Math.cos(a) * rr, y = green.y + Math.sin(a) * rr;
    if (themeId === 'island' && surfaceAt({ ...hole, shapes: S }, x, y) === 'water') continue;
    S.push(kind === 'pot' ? { s: 'pot', g: 'circle', x: r1(x), y: r1(y), r: r1(R(3.5, 5)) } : { s: 'sand', g: 'ellipse', x: r1(x), y: r1(y), rx: r1(R(6, 10)), ry: r1(R(4, 6)), rot: r1(a + Math.PI / 2) });
  }
  for (const g of greens) S.push({ s: 'green', g: 'ellipse', x: r1(g.x), y: r1(g.y), rx: r1(g.rx), ry: r1(g.ry), rot: r1(g.rot), green: true });
  S.push({ s: 'tee', g: 'rect', x: r1(tee.x - 9), y: r1(tee.y - 6), w: 18, h: 12, tee: true });
  S.push(...top);
  hole.greenShape = GS;
  hole.relief = makeRelief(seed * 7 + 13, GS, th.relief);
  // pin on a flatter spot that is actually on the putting surface
  let pin = placePin(seed * 11 + 5, GS, hole.relief, th.relief.max);
  for (let k = 0; k < 8 && surfaceAt({ ...hole, shapes: S }, pin.x, pin.y) !== 'green'; k++) pin = placePin(seed * 11 + 5 + k * 101, { ...GS, rx: GS.rx * 0.6, ry: GS.ry * 0.6 }, hole.relief, th.relief.max * 1.5);
  if (surfaceAt({ ...hole, shapes: S }, pin.x, pin.y) !== 'green') pin = { x: r1(greens[0].x), y: r1(greens[0].y) };
  hole.pin = pin;
  hole.cond = midConditions(themeId); hole.greenDecel = greenDecelFor(hole.cond);

  // ================= trees =================
  const kinds = { coastal: ['cypress'], alpine: ['fir', 'fir', 'boulder'], jungle: ['jungle', 'jungle', 'banana'], canyon: ['saguaro', 'saguaro', 'hoodoo'], island: ['palm'], championship: ['oak', 'oak', 'elm'] }[themeId];
  const nTrees = { coastal: 14, alpine: 60, jungle: 110, canyon: 26, island: 18, championship: 46 }[themeId];
  const dims = { cypress: [4.2, 12], fir: [5, 16], boulder: [3.2, 2.6], jungle: [6.2, 18], banana: [4.2, 9], saguaro: [2.2, 8], hoodoo: [3, 12], palm: [4.6, 14], oak: [6.4, 17], elm: [5.6, 18] };
  const probe = { ...hole, shapes: S };
  const okSurf = { coastal: ['rough'], alpine: ['rough', 'snow'], jungle: ['rough'], canyon: ['waste'], island: ['rough', 'beach'], championship: ['deep', 'rough'] }[themeId];
  let placed = 0, tries = 0;
  while (placed < nTrees && tries < nTrees * 10) {
    tries++;
    const q = P(R(-15, total + 15), (chance(0.5) ? 1 : -1) * (fw / 2 + (themeId === 'jungle' ? R(3, 55) : themeId === 'island' ? R(-20, 30) : R(8, 80))));
    const x = q.x, y = q.y;
    if (x < 5 || x > W - 5 || y < 5 || y > H - 5) continue;
    if (!okSurf.includes(surfaceAt(probe, x, y))) continue;
    if (nearTeeOrGreen(x, y, -2)) continue;
    if (distToCenter(C, x, y) < (themeId === 'island' ? 12 : fw / 2 + (themeId === 'jungle' ? 2 : 5))) continue;
    const kind = pick(kinds), d = dims[kind];
    hole.trees.push({ x: r1(x), y: r1(y), r: r1(d[0] * R(0.85, 1.2)), h: d[1], kind });
    placed++;
  }
  if (themeId === 'jungle') for (let i = 0; i < 5; i++) { const tr = hole.trees[RI(0, Math.max(0, hole.trees.length - 1))]; if (tr && tr.kind === 'jungle') tr.monkey = true; }
  if (champ && par > 3) { // a big old oak guarding the corner
    const q = P(R(205, 245), (dog > 0 ? -1 : 1) * (fw / 2 + R(1, 4)));
    hole.trees.push({ x: r1(q.x), y: r1(q.y), r: 6.8, h: 19, kind: 'oak' });
  }

  // ================= wildlife & wind =================
  if (themeId === 'alpine' && par > 3) { const q = P(R(220, total - 60)); hole.movers.push({ type: 'slider', kind: 'ibex', r: 1.3, h: 1.6, x1: r1(q.x - q.p.nx * 34), y1: r1(q.y - q.p.ny * 34), x2: r1(q.x + q.p.nx * 34), y2: r1(q.y + q.p.ny * 34), period: R(9, 13), phase: R(0, 6), deco: true }); }
  if (themeId === 'island' || themeId === 'coastal') for (let k = 0; k < 2; k++) { const y = R(90, H - 90), x = themeId === 'coastal' ? (sea > 0 ? W - 62 : 62) : tee.x + R(-12, 12); hole.movers.push({ type: 'slider', kind: 'crab', r: 0.9, h: 0.8, x1: r1(x - 6), y1: r1(themeId === 'island' ? tee.y - 14 : y), x2: r1(x + 6), y2: r1((themeId === 'island' ? tee.y - 14 : y) + 4), period: R(3, 5), phase: R(0, 6), deco: true }); }
  const ws = R(th.wind[0], th.wind[1]), wa = R(0, Math.PI * 2);
  hole.wind = { x: r1(Math.cos(wa) * ws), y: r1(Math.sin(wa) * ws) };
  hole.yards = Math.round(total);
  hole.center = C.filter((_, i) => i % 3 === 0).map((p) => [r1(p.x), r1(p.y)]);
  return hole;
}
