// Real-world championship layouts: scorecards, geometry, signature features, playability and
// full multiplayer rounds.  Run: node test/real-courses.test.js
import { spawn } from 'node:child_process';
import { io } from 'socket.io-client';
import assert from 'node:assert/strict';
import { simulateShot, surfaceAt, SURF, reliefGrad } from '../shared/physics.js';
import { getHole, getCTPHole, COURSES, REAL_COURSES } from '../shared/courses.js';
import { botShot, smartShot } from './bot.js';

let failures = 0;
async function test(name, fn) { const t0 = Date.now(); try { await fn(); console.log(`✅ ${name} (${Date.now() - t0}ms)`); } catch (e) { failures++; console.log(`❌ ${name}\n   ${e.stack.split('\n').slice(0, 4).join('\n   ')}`); } }

// ---------- independent copy of the published scorecards (par, yards) ----------
const CARDS = {
  r_augusta: { // 2025 tournament card
    par: [4, 5, 4, 3, 4, 3, 4, 5, 4, 4, 4, 3, 5, 4, 5, 3, 4, 4],
    yds: [445, 585, 350, 240, 495, 180, 450, 570, 460, 495, 520, 155, 545, 440, 550, 170, 440, 465], out: 3775, inn: 3780, total: 7555,
  },
  r_pebble: { // Blue tees
    par: [4, 5, 4, 4, 3, 5, 3, 4, 4, 4, 4, 3, 4, 5, 4, 4, 3, 5],
    yds: [378, 509, 397, 333, 189, 498, 107, 416, 483, 444, 370, 202, 401, 559, 393, 400, 182, 541], total: 6802,
  },
  r_sawgrass: { // 2025 tournament card
    par: [4, 5, 3, 4, 4, 4, 4, 3, 5, 4, 5, 4, 3, 4, 4, 5, 3, 4],
    yds: [424, 555, 182, 387, 469, 413, 450, 236, 601, 419, 573, 365, 183, 485, 470, 537, 141, 462], total: 7352,
  },
  r_standrews: { // 2022 Open card
    par: [4, 4, 4, 4, 5, 4, 4, 3, 4, 4, 3, 4, 4, 5, 4, 4, 4, 4],
    yds: [375, 452, 398, 480, 570, 414, 371, 187, 352, 386, 174, 351, 465, 614, 455, 418, 495, 356], out: 3599, inn: 3714, total: 7313,
    names: ['Burn', 'Dyke', 'Cartgate (Out)', 'Ginger Beer', "Hole O'Cross (Out)", 'Heathery (Out)', 'High (Out)', 'Short', 'End', 'Bobby Jones', 'High (In)', 'Heathery (In)', "Hole O'Cross (In)", 'Long', 'Cartgate (In)', 'Corner of the Dyke', 'Road', 'Tom Morris'],
  },
};
Object.assign(CARDS, {
  r_scottsdale: { // TPC Scottsdale Stadium, tournament card
    par: [4, 4, 5, 3, 4, 4, 3, 4, 4, 4, 4, 3, 5, 4, 5, 3, 4, 4],
    yds: [403, 442, 558, 183, 470, 432, 215, 475, 453, 428, 472, 192, 558, 490, 553, 163, 332, 442], total: 7261,
  },
  r_torrey: { // Torrey Pines South, tournament card
    par: [4, 4, 3, 4, 4, 5, 4, 3, 5, 4, 3, 4, 5, 4, 4, 3, 4, 5],
    yds: [451, 389, 201, 490, 454, 564, 462, 177, 615, 454, 225, 505, 621, 437, 480, 227, 443, 570], total: 7765,
  },
  r_bethpage: { // Bethpage Black, championship tees
    par: [4, 4, 3, 5, 4, 4, 4, 3, 4, 4, 4, 4, 5, 3, 4, 4, 3, 4],
    yds: [430, 389, 230, 517, 478, 408, 553, 210, 460, 502, 435, 501, 608, 161, 478, 490, 207, 411], total: 7468,
  },
  r_pinehurst: { // Pinehurst No. 2, 2024 U.S. Open card
    par: [4, 4, 4, 4, 5, 3, 4, 4, 3, 5, 4, 4, 4, 4, 3, 4, 3, 4],
    yds: [395, 500, 387, 528, 588, 216, 426, 492, 184, 617, 483, 484, 382, 472, 197, 530, 207, 448], total: 7536,
  },
  r_riviera: { // Riviera, tournament card
    par: [5, 4, 4, 3, 4, 3, 4, 4, 4, 4, 5, 4, 4, 3, 4, 3, 5, 4],
    yds: [503, 471, 434, 236, 434, 199, 408, 433, 458, 315, 583, 479, 459, 192, 487, 166, 590, 475], total: 7322,
  },
  r_quailhollow: { // Quail Hollow, 2025 PGA Championship card
    par: [4, 4, 4, 3, 4, 3, 5, 4, 4, 5, 4, 4, 3, 4, 5, 4, 3, 4],
    yds: [505, 452, 483, 184, 449, 249, 546, 346, 530, 592, 462, 456, 205, 344, 577, 529, 223, 494], total: 7626,
  },
  r_harbourtown: { // Harbour Town, tournament card
    par: [4, 5, 4, 3, 5, 4, 3, 4, 4, 4, 4, 4, 4, 3, 5, 4, 3, 4],
    yds: [422, 550, 469, 200, 570, 419, 195, 473, 341, 451, 436, 430, 373, 192, 588, 434, 198, 472], total: 7213,
  },
  r_tpcboston: { // TPC Boston, 2020 tournament card
    par: [4, 5, 3, 4, 4, 4, 5, 3, 4, 4, 3, 4, 4, 4, 4, 3, 4, 5],
    yds: [365, 542, 208, 298, 466, 465, 600, 213, 472, 425, 231, 510, 447, 516, 421, 187, 412, 530], total: 7308,
  },
  r_valhalla: { // Valhalla, 2024 PGA Championship card
    par: [4, 4, 3, 4, 4, 4, 5, 3, 4, 5, 3, 4, 4, 3, 4, 4, 4, 5],
    yds: [484, 500, 208, 372, 463, 495, 597, 190, 415, 590, 211, 494, 351, 254, 435, 508, 472, 570], total: 7609,
  },
  r_oakmont: { // Oakmont, 2025 U.S. Open card
    par: [4, 4, 4, 5, 4, 3, 4, 3, 4, 4, 4, 5, 3, 4, 4, 3, 4, 4],
    yds: [488, 346, 462, 611, 408, 200, 485, 289, 472, 462, 379, 652, 182, 379, 507, 236, 312, 502], total: 7372,
  },
  r_wingedfoot: { // Winged Foot West, 2020 U.S. Open card
    par: [4, 4, 3, 4, 4, 4, 3, 4, 5, 3, 4, 5, 3, 4, 4, 4, 4, 4],
    yds: [451, 484, 243, 467, 502, 321, 162, 490, 565, 214, 396, 615, 212, 458, 426, 498, 504, 469], total: 7477,
  },
  r_congressional: { // Congressional Blue, 2025 Senior PGA card
    par: [4, 3, 4, 4, 4, 5, 3, 4, 5, 3, 5, 4, 3, 4, 4, 5, 4, 4],
    yds: [395, 219, 440, 465, 385, 538, 174, 370, 615, 150, 540, 405, 179, 415, 440, 555, 430, 437], total: 7152,
  },
});
CARDS.r_wingedfoot.names = ['Genesis', 'Elm', 'Pinnacle', 'Sound View', 'Long Lane', 'El', 'Babe-in-the-Woods', 'Arena', 'Meadow', 'Pulpit', 'Billabong', 'Cape', 'High Noon', 'Shore', 'Pyramids', 'Hells Bells', 'Well-Well', 'Revelations'];
CARDS.r_augusta.names = ['Tea Olive', 'Pink Dogwood', 'Flowering Peach', 'Flowering Crab Apple', 'Magnolia', 'Juniper', 'Pampas', 'Yellow Jasmine', 'Carolina Cherry', 'Camellia', 'White Dogwood', 'Golden Bell', 'Azalea', 'Chinese Fir', 'Firethorn', 'Redbud', 'Nandina', 'Holly'];

// ---------- helpers ----------
const centreLen = (h) => { let L = 0; for (let i = 1; i < h.center.length; i++) L += Math.hypot(h.center[i][0] - h.center[i - 1][0], h.center[i][1] - h.center[i - 1][1]); return L; };
const greenC = (h) => h.greenShape;
const approach = (h) => { const c = h.center, a = c[c.length - 2], b = c[c.length - 1]; return Math.atan2(b[1] - a[1], b[0] - a[0]); };
// surface at a clock position around the green: 0 short, 90 right, 180 long, 270 left (yards from the green centre)
const around = (h, clock, dist) => { const G = greenC(h), a = approach(h) + Math.PI - clock * Math.PI / 180; return surfaceAt(h, G.x + Math.cos(a) * dist, G.y + Math.sin(a) * dist); };
// surfaces met walking the centre line between two distances from the tee
function alongLine(h, d0, d1, off = 0) {
  const pts = h.center, out = new Set(); let acc = 0;
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = pts[i - 1], [bx, by] = pts[i], L = Math.hypot(bx - ax, by - ay);
    for (let u = 0; u < L; u += 1.5) { const d = acc + u; if (d < d0 || d > d1) continue; const tx = (bx - ax) / L, ty = (by - ay) / L; out.add(surfaceAt(h, ax + tx * u - ty * off, ay + ty * u + tx * off)); }
    acc += L;
  }
  return out;
}
const greens = (h) => h.shapes.filter((s) => s.green);
const scen = (h, k) => h.scenery.filter((s) => s.kind === k && !s.nb); // own scenery only (not the neighbouring holes' flags)

// ---------- 1. scorecards ----------
await test('every real course: 18 holes, routing order, par & yardage match the published scorecard', () => {
  for (const id of REAL_COURSES) {
    const c = COURSES[id], card = CARDS[id];
    assert.equal(c.holes.length, 18, `${id} has 18 holes`);
    let par = 0, yds = 0, out = 0;
    for (let i = 0; i < 18; i++) {
      const h = getHole(id, i);
      assert.equal(h.num, i + 1, `${id} hole order`);
      assert.equal(h.par, card.par[i], `${id} #${i + 1} par`);
      assert.equal(h.yards, card.yds[i], `${id} #${i + 1} yards`);
      if (card.names) assert.equal(h.name, card.names[i], `${id} #${i + 1} name`);
      par += h.par; yds += h.yards; if (i < 9) out += h.yards;
    }
    assert.equal(par, card.par.reduce((a, b) => a + b, 0), `${id} par`); assert.equal(par, c.par);
    assert.equal(yds, card.total, `${id} total yards`); assert.equal(yds, c.yards);
    if (card.out) { assert.equal(out, card.out, `${id} out`); assert.equal(yds - out, card.inn, `${id} in`); }
  }
});

// ---------- 2. geometry ----------
await test('geometry: measured length = yardage, tee on tee, pin on putting surface, puttable slope, sane frame', () => {
  for (const id of REAL_COURSES) for (let i = 0; i < 18; i++) {
    const h = getHole(id, i), tag = `${id} #${i + 1}`;
    assert.ok(Math.abs(centreLen(h) - h.yards) <= 3, `${tag} centre line ${centreLen(h).toFixed(1)} vs ${h.yards}`);
    assert.equal(surfaceAt(h, h.tee.x, h.tee.y), 'tee', `${tag} tee`);
    assert.equal(surfaceAt(h, h.pin.x, h.pin.y), 'green', `${tag} pin on green`);
    const g = reliefGrad(h.relief, h.pin.x, h.pin.y); assert.ok(Math.hypot(g.gx, g.gy) < 3.2, `${tag} pin slope ${Math.hypot(g.gx, g.gy).toFixed(2)}`);
    for (const [x, y] of [[h.tee.x, h.tee.y], [h.pin.x, h.pin.y]]) assert.ok(x > 20 && y > 20 && x < h.w - 20 && y < h.h - 20, `${tag} inside frame`);
    assert.ok(!JSON.stringify(h, (k, v) => (typeof v === 'number' && !Number.isFinite(v) ? 'BAD' : v)).includes('"BAD"'), `${tag} all numbers finite`);
    // nothing solid on the tee or green
    for (const t of h.trees) assert.ok(Math.hypot(t.x - h.pin.x, t.y - h.pin.y) > 8 && Math.hypot(t.x - h.tee.x, t.y - h.tee.y) > 8, `${tag} tree clear of tee/pin`);
    // every fairway bunker / water feature sits inside the hole frame region of play
    const gs = greenC(h); assert.ok(gs.rx >= 5 && gs.ry >= 5, `${tag} green size`);
  }
});

// ---------- 3. signature features ----------
await test('Augusta-based: creek in front of 12, pond left of 11, creek before 13 green, water on 15 & 16, azaleas & bridges', () => {
  const A = (n) => getHole('r_augusta', n - 1);
  assert.ok(alongLine(A(12), 115, 140).has('water'), 'creek crosses in front of the 12th green');
  assert.equal(around(A(12), 0, 4.5 + 4), 'sand', 'front bunker on 12');
  assert.ok(['sand'].includes(around(A(12), 170, 10)) || ['sand'].includes(around(A(12), -160, 11)), 'rear bunkers on 12');
  assert.ok(scen(A(12), 'bridge').length && scen(A(12), 'azaleas').length, 'stone bridge and azaleas at 12');
  assert.equal(around(A(11), 270, 28), 'water', 'pond left of the 11th green');
  assert.ok(alongLine(A(13), 505, 535).has('water'), 'creek crosses before the 13th green');
  assert.ok(alongLine(A(13), 120, 290, -30).has('water'), 'creek runs along the left of 13');
  assert.ok(scen(A(13), 'azaleas').length >= 3, 'azaleas line the 13th');
  assert.ok(alongLine(A(15), 505, 530).has('water'), 'pond in front of the 15th green');
  assert.ok(alongLine(A(16), 40, 140, -14).has('water'), '16th plays over water');
  assert.equal(alongLine(A(14), 0, 440).has('sand'), false, 'no bunkers on 14');
  assert.ok(A(18).scenery.some((s) => s.kind === 'clubhouse'), 'clubhouse behind 18');
});
await test('Pebble-based: ocean on 4–10 & 18, tiny 7th surrounded by sea, chasm on 8, hourglass 17th', () => {
  const P = (n) => getHole('r_pebble', n - 1);
  for (const n of [4, 6, 8, 9, 10]) assert.ok(alongLine(P(n), 150, 250, 45).has('water'), `ocean right of ${n}`);
  assert.ok(alongLine(P(18), 50, 500, -40).has('water'), 'ocean left of 18');
  assert.ok(P(18).walls.some((w) => w.kind === 'seawall'), 'sea wall on 18');
  const h7 = P(7); for (const [c, d] of [[90, 24], [270, 30], [180, 30]]) assert.equal(around(h7, c, d), 'water', `sea at ${c}° from the 7th green`);
  assert.equal(greens(h7).length, 1); assert.ok(greenC(h7).rx * greenC(h7).ry < 70, '7th green is tiny');
  assert.ok(alongLine(P(8), 290, 350).has('water'), 'approach on 8 carries the ocean chasm');
  assert.ok(!alongLine(P(8), 30, 260).has('water'), 'drive zone on 8 is dry');
  assert.equal(greens(P(17)).length, 2, '17th green is an hourglass (two lobes)');
  assert.ok(alongLine(P(17), 120, 180, -40).has('water') && around(P(17), 180, 26) === 'water', 'ocean left and long of 17');
  assert.equal(around(P(17), 0, 11), 'sand', 'huge bunker in front of 17');
  assert.ok(alongLine(P(2), 400, 418).has('waste'), 'barranca short of the 2nd green');
  assert.ok(alongLine(P(15), 50, 350, 45).has('oob'), 'out of bounds right on 15');
});
await test('Sawgrass-based: island 17th, water left of 18, water right of 16, lagoon by 4, water left of 13', () => {
  const S = (n) => getHole('r_sawgrass', n - 1);
  const h17 = S(17), G = greenC(h17);
  let wet = 0, dry = [];
  for (let c = 0; c < 360; c += 15) { const s = around(h17, c, Math.max(G.rx, G.ry) + 12); if (s === 'water') wet++; else dry.push(c); }
  assert.ok(wet >= 21, `island green surrounded by water (${wet}/24 directions; dry at ${dry})`);
  assert.ok(dry.every((c) => c >= 120 && c <= 160), 'only the walkway (back-right) is dry');
  assert.equal(around(h17, 40, 13), 'pot', 'small pot bunker front-right of 17');
  assert.ok(alongLine(h17, 10, 80).has('rough') && alongLine(h17, 90, 128).has('water'), '17th carries water to the green');
  assert.ok(alongLine(S(18), 20, 440, -40).has('water'), 'water all down the left of 18');
  assert.equal(around(S(16), 90, 26), 'water', 'water right of the 16th green');
  assert.equal(around(S(13), 270, 18), 'water', 'water left of the 13th green');
  assert.ok(alongLine(S(4), 300, 380, -22).has('water'), 'lagoon left of the 4th green');
});
await test('St Andrews-based: double greens, Swilcan Burn & bridge, Road Hole bunker/road/wall, Hell Bunker, Valley of Sin', () => {
  const O = (n) => getHole('r_standrews', n - 1);
  const pairs = [[2, 16], [3, 15], [4, 14], [5, 13], [6, 12], [7, 11], [8, 10]];
  for (const [a, b] of pairs) for (const n of [a, b]) {
    assert.equal(greens(O(n)).length, 2, `${n} has a double green`);
    assert.ok(scen(O(n), 'flag').length === 1, `${n} shows the partner flag`);
    assert.equal(surfaceAt(O(n), O(n).pin.x, O(n).pin.y), 'green');
  }
  for (const n of [1, 9, 17, 18]) assert.equal(greens(O(n)).length, 1, `${n} single green`);
  assert.ok(alongLine(O(1), 345, 360).has('water'), 'Swilcan Burn in front of the 1st green');
  assert.ok(alongLine(O(18), 30, 50).has('water') && scen(O(18), 'stonebridge').length === 1, 'Swilcan Burn & bridge on 18');
  assert.ok(O(18).slopes.some((s) => s.kind === 'uphill'), 'Valley of Sin hollow before the 18th green');
  assert.ok(alongLine(O(18), 120, 135).has('road'), 'road crossing 1/18');
  assert.ok(alongLine(O(18), 50, 330, 60).has('oob') && alongLine(O(1), 50, 330, 60).has('oob'), 'OOB right on 1 and 18');
  const h17 = O(17);
  assert.equal(around(h17, -40, 11), 'pot', 'Road Hole bunker front-left');
  assert.equal(around(h17, 180, 12), 'road', 'road behind the 17th green');
  assert.ok(h17.walls.length >= 1, 'stone wall beyond the road');
  assert.ok(alongLine(h17, 0, 230, 50).has('oob') && scen(h17, 'hotel').length, 'hotel corner / OOB right on 17');
  assert.ok(O(14).shapes.some((s) => s.s === 'sand' && s.rx >= 10), 'Hell Bunker on 14');
  assert.ok(O(14).walls.length && alongLine(O(14), 50, 500, 50).has('oob'), 'boundary wall right on 14');
  assert.ok(O(5).shapes.filter((s) => s.s === 'pot').length >= 4, 'Spectacles & pots on 5');
});

await test('PGA Tour additions: signature features of the 12 new layouts', () => {
  const H = (id, n) => getHole(id, n - 1);
  // TPC Scottsdale: stadium 16th, water by 15 & 17 greens, lake left on 18, desert waste
  assert.ok(scen(H('r_scottsdale', 16), 'grandstand').length >= 4, 'stadium around 16');
  assert.ok(alongLine(H('r_scottsdale', 15), 480, 540, -20).has('water'), 'water left of 15 green');
  assert.equal(around(H('r_scottsdale', 17), 270, 20), 'water', 'lake left of the 17th green');
  assert.ok(alongLine(H('r_scottsdale', 18), 160, 300, -40).has('water'), 'lake left of the 18th drive');
  assert.ok(alongLine(H('r_scottsdale', 1), 100, 300, 50).has('waste'), 'desert beyond the rough');
  // Torrey South: Pacific left of 4, pond guarding 18
  assert.ok(alongLine(H('r_torrey', 4), 100, 450, -60).has('water'), 'ocean beyond the cliff on 4');
  assert.ok(alongLine(H('r_torrey', 18), 530, 560, -14).has('water'), 'pond front-left of 18');
  // Bethpage Black: cross bunkers on 4, hourglass 17th green
  assert.ok(alongLine(H('r_bethpage', 4), 370, 420).has('sand'), 'cross bunker on 4');
  assert.equal(greens(H('r_bethpage', 17)).length, 2, 'hourglass 17th');
  // Pinehurst No. 2: crowned greens on every hole, sandy waste off the fairways
  for (let n = 1; n <= 18; n++) assert.ok(H('r_pinehurst', n).relief.f.some((f) => f[0] === 'b'), `crowned green ${n}`);
  assert.ok(alongLine(H('r_pinehurst', 2), 100, 400, 30).has('native'), 'sandy wiregrass waste');
  // Riviera: bunker in the 6th green, split 8th fairway, barranca on 12
  assert.equal(around(H('r_riviera', 6), 0, 5), 'sand', 'bunker inside the 6th green');
  assert.ok(alongLine(H('r_riviera', 8), 100, 300, -16).has('fairway') && alongLine(H('r_riviera', 8), 100, 300, 16).has('fairway') && alongLine(H('r_riviera', 8), 100, 300, -4).has('waste'), 'split 8th');
  assert.ok(alongLine(H('r_riviera', 12), 440, 450).has('waste'), 'barranca in front of 12');
  // Quail Hollow: Green Mile water
  assert.ok(alongLine(H('r_quailhollow', 17), 80, 180).has('water'), '17 carries the lake');
  assert.ok(alongLine(H('r_quailhollow', 18), 50, 450, -22).has('water'), 'creek left of 18');
  assert.ok(alongLine(H('r_quailhollow', 16), 430, 520, -40).has('water'), 'lake left of 16');
  // Harbour Town: lighthouse & Calibogue Sound on 18
  assert.ok(scen(H('r_harbourtown', 18), 'lighthouse').length === 1, 'lighthouse behind 18');
  assert.ok(alongLine(H('r_harbourtown', 18), 50, 450, -50).has('water'), 'sound left of 18');
  // TPC Boston: water-carry 16th, drivable 4th
  assert.ok(alongLine(H('r_tpcboston', 16), 60, 150).has('water'), 'pond on 16'); assert.ok(H('r_tpcboston', 4).yards < 320);
  // Valhalla: island-rock 13th green
  { const h = H('r_valhalla', 13), G = greenC(h); let wet = 0; for (let c = 0; c < 360; c += 30) if (around(h, c, Math.max(G.rx, G.ry) + 10) === 'water') wet++; assert.ok(wet >= 9, `13th island (${wet}/12)`); }
  // Oakmont: church pews on 3 (many thin parallel bunkers), fast greens
  assert.ok(H('r_oakmont', 3).shapes.filter((s) => s.s === 'sand' && Math.min(s.rx, s.ry) <= 2).length >= 6, 'Church Pews');
  assert.ok(COURSES.r_oakmont.greens.stimp[0] >= 14, 'Oakmont greens stimp 14+');
  // Congressional: lake left of/behind the 18th green, water carry on 10
  assert.ok(alongLine(H('r_congressional', 18), 300, 430, -40).has('water') && around(H('r_congressional', 18), 180, 20) === 'water', 'lake on 18');
  assert.ok(alongLine(H('r_congressional', 10), 50, 110).has('water'), 'water carry on 10');
});

// ---------- 4. playability ----------
await test('playability: a careful bot finishes every hole on every real course', () => {
  for (const id of REAL_COURSES) {
    let total = 0; const worst = [];
    for (let i = 0; i < 18; i++) {
      const h = { ...getHole(id, i), wind: { x: 0, y: 0 } };
      let pos = { ...h.tee }, strokes = 0, holed = false;
      while (!holed && strokes < 12) {
        const sh = smartShot(h, pos, 0, strokes === 0);
        const r = simulateShot(h, pos, sh, { noError: true, isTee: strokes === 0 });
        strokes++;
        if (r.result === 'holed') holed = true;
        else if (r.result === 'rest') pos = r.end;
        else strokes++; // penalty, replay from the same spot
      }
      assert.ok(holed, `${id} #${i + 1} could not be finished`);
      total += strokes; if (strokes > h.par + 2) worst.push(`#${i + 1}:${strokes}`);
    }
    console.log(`   ${COURSES[id].name}: bot scored ${total} (par ${COURSES[id].par})${worst.length ? ' — tough: ' + worst.join(' ') : ''}`);
    assert.ok(total < COURSES[id].par + 30, `${id} plays sensibly`);
  }
});
await test('closest-to-the-pin uses the real par 3s', () => {
  for (const id of REAL_COURSES) {
    const p3 = COURSES[id].holes.filter((h) => h.par === 3).map((h) => h.name);
    for (let r = 0; r < 4; r++) { const h = getCTPHole(id, r); assert.equal(h.par, 3); assert.ok(p3.includes(h.name)); assert.equal(surfaceAt(h, h.pin.x, h.pin.y), 'green'); }
  }
});

// ---------- 5. multiplayer: full 18-hole rounds on the server ----------
const PORT = 3995, URL = `http://localhost:${PORT}`;
const srv = spawn(process.execPath, ['server/index.js'], { env: { ...process.env, PORT, BB_FAST: '1', DATA_DIR: '/tmp/bb-real-test' }, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((res) => srv.stdout.on('data', (d) => d.toString().includes('running') && res()));
const call = (s, ev, ...d) => new Promise((r) => s.emit(ev, ...d, r));
class Bot {
  constructor(name) {
    this.name = name; this.s = io(URL, { transports: ['websocket'], forceNew: true }); this.holes = []; this.ends = 0;
    this.s.on('hole:start', (h) => { this.hole = h.hole; this.pos = { ...h.hole.tee }; this.done = false; this.holes.push(h.hole); setTimeout(() => this.play(), 120); });
    this.s.on('shot', (sh) => { if (sh.pid !== this.id) return; this.pos = sh.pos; this.done = sh.done; if (!sh.done) setTimeout(() => this.play(), 30); });
    this.s.on('hole:end', () => this.ends++);
    this.s.on('game:end', (e) => { this.final = e; });
  }
  async play() {
    if (this.done || !this.hole) return;
    const r = await call(this.s, 'shot', botShot(this.hole, this.pos));
    if (!r.ok && /moving|starting/.test(r.error)) setTimeout(() => this.play(), 50);
  }
}
for (const id of REAL_COURSES) {
  await test(`multiplayer: 2 golfers play all 18 holes of ${COURSES[id].name}`, async () => {
    const a = new Bot('A'), b = new Bot('B');
    const r = await call(a.s, 'room:create', { name: 'A', settings: { mode: 'classic', holes: 18, course: id } }); a.id = r.you.id;
    const j = await call(b.s, 'room:join', { code: r.state.code, name: 'B' }); b.id = j.you.id;
    await new Promise((res) => setTimeout(res, 100));
    assert.ok((await call(a.s, 'game:start')).ok);
    const t0 = Date.now(); while (!a.final && Date.now() - t0 < 240000) await new Promise((res) => setTimeout(res, 100));
    assert.ok(a.final, 'round finished');
    assert.equal(a.holes.length, 18);
    a.holes.forEach((h, i) => { assert.equal(h.theme, id); assert.equal(h.par, CARDS[id].par[i]); assert.equal(h.yards, CARDS[id].yds[i]); });
    a.s.close(); b.s.close();
  });
}
srv.kill();
console.log(failures ? `\n${failures} test(s) failed` : '\nAll real-course tests passed');
process.exit(failures ? 1 : 0);
