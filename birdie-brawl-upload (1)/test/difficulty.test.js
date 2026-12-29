// Realistic physics & difficulty: swing tiers, overswing, lies, terrain, wind, greens, putting,
// course management, multiplayer sync — and a before/after balance check with simulated golfers.
// Run: node test/difficulty.test.js   (the "before" comparison needs a copy of the previous build at
// BB_BEFORE=/path/to/old/birdie-brawl; it is skipped when that is not present)
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { io } from 'socket.io-client';
import assert from 'node:assert/strict';
import * as P from '../shared/physics.js';
import * as C from '../shared/courses.js';
import { makeGolfer } from './human-sim.js';

const { simulateShot, swingEffect, swingGrade, swingZones, lieInfo, lieEffect, surfaceAt, terrainGrad, mulberry32, SURF, SWING } = P;
let failures = 0;
async function test(name, fn) { const t0 = Date.now(); try { await fn(); console.log(`✅ ${name} (${Date.now() - t0}ms)`); } catch (e) { failures++; console.log(`❌ ${name}\n   ${e.stack.split('\n').slice(0, 4).join('\n   ')}`); } }
const log = (s) => console.log('   ' + s);
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
const sd = (a) => { const m = mean(a); return Math.sqrt(mean(a.map((v) => (v - m) ** 2))); };

// A test hole: rough everywhere, a fairway strip, a deep-rough patch, bunkers, a green far away.
// The flat flag switches terrain off so lies can be compared on level ground.
function lab(extra = {}) {
  return {
    id: 'lab', theme: 'lab', flat: true, w: 600, h: 2000, base: 'rough', par: 4,
    shapes: [
      { s: 'fairway', g: 'rect', x: 270, y: 0, w: 60, h: 2000 },
      { s: 'deep', g: 'rect', x: 450, y: 1400, w: 80, h: 300 },
      { s: 'sand', g: 'rect', x: 80, y: 1400, w: 60, h: 300 },
      { s: 'green', g: 'ellipse', x: 300, y: 200, rx: 15, ry: 15, rot: 0, green: true },
    ],
    slopes: [], trees: [], walls: [], boxes: [], bumpers: [], movers: [], pads: [], portals: [], scenery: [],
    tee: { x: 300, y: 1950 }, pin: { x: 300, y: 200 }, wind: { x: 0, y: 0 }, greenDecel: 1, cupR: 0.55, ...extra,
  };
}
const UP = -Math.PI / 2;
const shotFrom = (h, pos, club, power, opts = {}) => simulateShot(h, pos, { club, angle: UP, power }, { noError: true, ...opts });
const carryOf = (r, pos) => pos.y - r.landing.y;
// play a shot the way the server does from a swing-meter stop
function meterShot(h, pos, club, target, stop, { dir = 1, aimDir = 0, seed = 1, isTee = false } = {}) {
  const lie = lieInfo(h, pos, UP, { isTee }), ad = P.aimDirEffect(club, aimDir);
  const m = swingEffect(club, stop, target, dir, lieEffect(lie, club), { pure: ad.grade === 'pure' });
  const r = simulateShot(h, pos, { club, angle: UP, power: Math.min(1, m.power) }, { rng: mulberry32(seed), isTee, lieInfo: lie, angleDeg: m.angleDeg + ad.angleDeg, curve: m.curve, rollMult: m.rollMult, spinMult: m.spin, scatter: m.scatter });
  return { m, r, carry: pos.y - r.landing.y, side: r.landing.x - pos.x, endSide: r.end.x - pos.x };
}

// ---------- 1. power meter ----------
await test('POWER METER: narrow PERFECT window, distinct tiers, harder with long clubs', () => {
  const Z = swingZones('iron'), ms = (u, sweep = 1400) => Math.round((u / SWING.MAX) * sweep);
  log(`iron windows (±ms on a 1.4 s sweep): perfect ${ms(Z.perfect)} · great ${ms(Z.great)} · good ${ms(Z.good)} · early/late ${ms(Z.miss)} · driver perfect ±${ms(swingZones('driver').perfect)} · putter ±${ms(swingZones('putter').perfect, 1700)}`);
  assert.ok(ms(Z.perfect) <= 18 && ms(Z.perfect) >= 12, 'perfect is a ~30 ms window: hard but humanly possible');
  assert.ok(swingZones('driver').perfect < swingZones('wedge').perfect, 'driver is less forgiving than a wedge');
  const T = 0.8, at = (o) => swingGrade(T + o, T, 'iron');
  assert.deepEqual([0, 0.02, -0.03, -0.05, 0.07, -0.09, 0.09, 0.2, -0.2].map(at), ['perfect', 'great', 'great', 'good', 'late', 'early', 'late', 'poor', 'poor']);
  assert.equal(swingGrade(T + 0.05, T, 'iron'), 'good');
});

await test('PERFECT vs poorly timed: perfect is on the number; each tier loses more accuracy & distance', () => {
  const h = lab(), pos = { x: 300, y: 1900 };
  const rows = [['perfect', 0], ['great', 0.025], ['good', 0.05], ['early', -0.09], ['late', 0.09], ['poor-early', -0.2], ['poor-late', 0.22]].map(([k, o]) => {
    const runs = [1, 2, 3, 4, 5, 6].map((sd) => meterShot(h, pos, 'iron', 0.85, 0.85 + o, { seed: sd, dir: 1 }));
    return { k, grade: runs[0].m.grade, carry: mean(runs.map((r) => r.carry)), side: mean(runs.map((r) => Math.abs(r.side))), spread: sd(runs.map((r) => r.side)) };
  });
  log(rows.map((r) => `${r.k}: ${r.grade} ${r.carry.toFixed(0)}yd ±${r.side.toFixed(1)} side`).join(' | '));
  const R = Object.fromEntries(rows.map((r) => [r.k, r]));
  assert.ok(Math.abs(R.perfect.carry - 0.85 * 165) < 5 && R.perfect.side < 2.5, 'perfect: the aimed distance, on line');
  assert.ok(R.great.side > R.perfect.side && R.good.side > R.great.side && R['late'].side > R.good.side && R['poor-late'].side > R['late'].side, 'misses grow tier by tier');
  assert.ok(R.early.carry < R.perfect.carry - 8 && R['poor-early'].carry < R.early.carry - 10, 'early = short, very early = very short');
});

// ---------- 2. overswing ----------
await test('OVERSWING: never adds distance; the further past the ideal point, the bigger the penalty', () => {
  const h = lab(), pos = { x: 300, y: 1900 }, T = 0.85, base = meterShot(h, pos, 'driver', T, T, { seed: 3 });
  let prevMiss = -1, prevCarry = 1e9;
  const out = [];
  for (const o of [0.03, 0.06, 0.09, 0.13, 0.18, 0.25]) {
    const r = meterShot(h, pos, 'driver', T, T + o, { seed: 3, dir: 1 });
    out.push(`+${Math.round(o * 100)}%: ${r.m.grade} ${r.carry.toFixed(0)}yd, ${r.endSide.toFixed(0)} right [${r.m.flags.join(',')}]`);
    assert.ok(r.carry <= base.carry + 4, `+${o}: no extra distance (${r.carry.toFixed(1)} vs ${base.carry.toFixed(1)})`);
    assert.ok(r.endSide >= prevMiss - 1, 'miss grows with severity');
    assert.ok(r.carry <= prevCarry + 3, 'distance only falls with severity');
    prevMiss = r.endSide; prevCarry = r.carry;
  }
  log(`perfect ${base.carry.toFixed(0)}yd · ` + out.join(' | '));
  const sev = meterShot(h, pos, 'driver', T, T + 0.25, { seed: 3 });
  assert.ok(sev.carry < base.carry - 25, 'severe overswing loses real distance');
  assert.ok(sev.m.flags.includes('overswing') && sev.m.flags.includes('poor') && sev.m.flags.includes('accuracy'), 'OVERSWING / POOR CONTACT / LOST ACCURACY flags');
  const hook = meterShot(h, pos, 'driver', T, T + 0.18, { seed: 3, dir: -1 });
  assert.ok(hook.endSide < -15, 'tapped on the way back = hook left');
  // the 115 % end of the bar is no longer a power bonus
  const max = meterShot(h, pos, 'driver', 1, 1.15, { seed: 3 }), full = meterShot(h, pos, 'driver', 1, 1, { seed: 3 });
  assert.ok(max.carry < full.carry, 'smashing it to 115 % is shorter than a timed 100 %');
});

// ---------- 3–5. lies ----------
await test('LIES: fairway → light rough → heavy rough → deep rough cost distance, spin & accuracy', () => {
  const h = lab();
  const spots = { fairway: { x: 300, y: 1500 }, light: { x: 334, y: 1500 }, heavy: { x: 400, y: 1500 }, deep: { x: 490, y: 1500 } };
  const L = Object.fromEntries(Object.entries(spots).map(([k, p]) => [k, lieInfo(h, p, UP)]));
  assert.deepEqual(Object.values(L).map((l) => l.key), ['fairway', 'light', 'heavy', 'deep']);
  const row = (club) => Object.fromEntries(Object.entries(spots).map(([k, p]) => [k, carryOf(shotFrom(h, p, club, 1), p)]));
  const iron = row('iron'), wood = row('wood'), wedge = row('wedge');
  log(`iron carry: ${Object.entries(iron).map(([k, v]) => `${k} ${v.toFixed(0)}`).join(' / ')} · wood: ${Object.entries(wood).map(([k, v]) => `${k} ${v.toFixed(0)}`).join(' / ')}`);
  assert.ok(iron.fairway > iron.light + 5 && iron.light > iron.heavy + 10 && iron.heavy > iron.deep + 20, 'distance falls with every step into the rough');
  // club selection matters: long clubs suffer most from a bad lie
  assert.ok(wood.deep / wood.fairway < wedge.deep / wedge.fairway - 0.2, 'from deep rough a wedge keeps far more of its distance than a 3-wood');
  assert.ok(lieEffect(L.heavy, 'iron').spin < lieEffect(L.fairway, 'iron').spin * 0.5, 'heavy rough kills spin');
  // dispersion: the same good strike sprays more from the rough
  const spray = (p) => sd([...Array(14)].map((_, i) => meterShot(h, p, 'iron', 0.8, 0.8 + 0.02, { seed: 40 + i }).side));
  const sF = spray(spots.fairway), sH = spray(spots.heavy), sD = spray(spots.deep);
  log(`side-to-side spread (σ yd) for the same GREAT strike: fairway ${sF.toFixed(1)} · heavy ${sH.toFixed(1)} · deep ${sD.toFixed(1)}`);
  assert.ok(sH > sF * 1.6 && sD > sH, 'rough makes contact less predictable');
  // flyer: heavy-rough shots run out more after landing
  assert.ok(lieEffect(L.heavy, 'iron').roll > 1.1, 'flyer lie releases');
});

await test('LIES: uphill, downhill and sidehill lies change launch, distance and direction', () => {
  const mk = (sx, sy) => lab({ slopes: [{ g: 'ellipse', x: 300, y: 1500, rx: 40, ry: 40, rot: 0, sx, sy }] });
  const p = { x: 300, y: 1500 };
  const flat = shotFrom(lab(), p, 'iron', 1), up = shotFrom(mk(0, 2.2), p, 'iron', 1), down = shotFrom(mk(0, -2.2), p, 'iron', 1);
  const below = shotFrom(mk(2.2, 0), p, 'iron', 1), above = shotFrom(mk(-2.2, 0), p, 'iron', 1);
  const Lu = lieInfo(mk(0, 2.2), p, UP), Ld = lieInfo(mk(0, -2.2), p, UP), Lb = lieInfo(mk(2.2, 0), p, UP), La = lieInfo(mk(-2.2, 0), p, UP);
  log(`lies: ${[Lu, Ld, Lb, La].map((l) => l.notes.join('+')).join(' | ')} · carry flat ${carryOf(flat, p).toFixed(0)} / uphill ${carryOf(up, p).toFixed(0)} / downhill ${carryOf(down, p).toFixed(0)} · below-feet ${(below.landing.x - p.x).toFixed(1)} / above-feet ${(above.landing.x - p.x).toFixed(1)} yd`);
  assert.ok(Lu.notes.includes('Uphill lie') && Ld.notes.includes('Downhill lie') && Lb.notes.includes('Ball below feet') && La.notes.includes('Ball above feet'), 'the game names the lie');
  assert.ok(carryOf(up, p) < carryOf(flat, p) - 5, 'uphill: higher & shorter');
  assert.ok(carryOf(down, p) > carryOf(flat, p), 'downhill: lower & a touch longer');
  assert.ok(lieEffect(Lu, 'iron').loft > 3 && lieEffect(Ld, 'iron').loft < -3, 'launch angle changes with the slope');
  assert.ok(below.landing.x - p.x > 4 && above.landing.x - p.x < -4, 'below the feet pushes right, above the feet pulls left');
  assert.ok(lieEffect(Ld, 'iron').pen > lieEffect(Lu, 'iron').pen, 'downhill lies magnify mistimed swings');
});

await test('BUNKERS: greenside splash, fairway bunker, pot bunker and plugged lies', () => {
  const h = lab(), side = lab({ pin: { x: 110, y: 1370 } });
  const fwy = lieInfo(h, { x: 110, y: 1500 }, UP), gs = lieInfo(side, { x: 110, y: 1410 }, UP), plug = lieInfo(side, { x: 110, y: 1410 }, UP, { plugged: true });
  assert.equal(fwy.key, 'fwbunker'); assert.equal(gs.key, 'sand'); assert.equal(plug.key, 'plugged');
  const d = (L, c) => lieEffect(L, c).dist;
  log(`carry kept — fairway bunker: iron ${d(fwy, 'iron')} wood ${d(fwy, 'wood')} · greenside: wedge ${d(gs, 'wedge')} iron ${d(gs, 'iron')} · plugged: wedge ${d(plug, 'wedge')}`);
  assert.ok(d(fwy, 'iron') < 0.9 && d(fwy, 'wood') < d(fwy, 'iron'), 'fairway bunker penalises contact & distance (worse with woods)');
  assert.ok(d(gs, 'wedge') > d(gs, 'iron') + 0.2, 'from a greenside bunker the wedge is the club');
  assert.ok(d(plug, 'wedge') < d(gs, 'wedge') - 0.3 && lieEffect(plug, 'wedge').spin < 0.3, 'a plugged lie is much harder to escape');
  // steep, fast drops into sand can bury: count over a batch of high wedges into a bunker
  const tgt = lab({ shapes: [{ s: 'sand', g: 'rect', x: 0, y: 0, w: 600, h: 1800 }], base: 'sand' });
  let plugged = 0, n = 0;
  for (let i = 0; i < 40; i++) { const r = simulateShot(tgt, { x: 300, y: 1900 }, { club: 'wedge', angle: UP, power: 1 }, { rng: mulberry32(i) }); n++; if (r.plugged) plugged++; }
  const low = simulateShot(tgt, { x: 300, y: 1900 }, { club: 'iron', angle: UP, power: 0.6 }, { rng: mulberry32(1) });
  log(`full wedges into sand that plug: ${plugged}/${n} · a low iron plugs: ${low.plugged}`);
  assert.ok(plugged > 3 && plugged < n * 0.75, 'some (not all) high wedge shots plug');
  assert.equal(low.plugged, false, 'shallow landings do not plug');
});

await test('TIGHT LIES around the green make touch shots touchier', () => {
  const h = lab({ pin: { x: 300, y: 1480 } });
  const L = lieInfo(h, { x: 300, y: 1500 }, UP);
  assert.ok(L.tight && L.notes.includes('Tight lie'));
  assert.ok(lieEffect(L, 'chip').pen > lieEffect(lieInfo(lab(), { x: 300, y: 1500 }, UP), 'chip').pen);
});

// ---------- terrain ----------
await test('TERRAIN: fairways roll and tilt on every course (not on greens, tees or mini golf); balls run downhill', () => {
  const out = [];
  for (const id of [...C.FULL_COURSES, ...C.REAL_COURSES]) {
    const gs = [];
    for (let i = 0; i < 18; i += 3) {
      const h = C.getHole(id, i);
      for (let k = 0; k < 160; k++) { const x = (k * 37) % h.w, y = (k * 97) % h.h; if (surfaceAt(h, x, y) === 'fairway') { const g = terrainGrad(h, x, y); gs.push(Math.hypot(g.gx, g.gy)); } }
      const g0 = terrainGrad(h, h.pin.x, h.pin.y), t0 = terrainGrad(h, h.tee.x, h.tee.y);
      assert.ok(Math.hypot(g0.gx, g0.gy) < 1e-6 && Math.hypot(t0.gx, t0.gy) < 1e-6, `${id}: greens & tees keep their own shape`);
    }
    out.push(`${id} ${mean(gs).toFixed(2)}`);
    assert.ok(mean(gs) > (id === 'city' ? 0.1 : 0.3) && Math.max(...gs) < 4.2, `${id}: meaningful but not exaggerated (${mean(gs).toFixed(2)} avg)`);
  }
  log('average fairway slope (yd/s²): ' + out.join(', '));
  const m = C.getHole('mini', 0); assert.equal(terrainGrad(m, m.pin.x + 5, m.pin.y + 5).gx, 0, 'mini golf is untouched');
  // a ball landing on a side slope finishes on the low side
  const side = lab({ slopes: [{ g: 'rect', x: 0, y: 0, w: 600, h: 1800, sx: 1.6, sy: 0 }] }); // flat where it's struck, tilted where it lands
  const r = shotFrom(side, { x: 300, y: 1900 }, 'iron', 1), r0 = shotFrom(lab(), { x: 300, y: 1900 }, 'iron', 1);
  log(`side-slope finish ${(r.end.x - 300).toFixed(1)} yd to the low side (flat ${(r0.end.x - 300).toFixed(1)})`);
  assert.ok(r.end.x - r.landing.x > 0.8 && Math.abs(r0.end.x - r0.landing.x) < 0.2, 'rolls toward the lower side');
  // landing into an upslope stops sooner than onto a downslope
  const toward = lab({ slopes: [{ g: 'rect', x: 0, y: 0, w: 600, h: 1800, sx: 0, sy: -1.6 }] }), away = lab({ slopes: [{ g: 'rect', x: 0, y: 0, w: 600, h: 1800, sx: 0, sy: 1.6 }] }); // toward: falls away from the player
  const ra = shotFrom(toward, { x: 300, y: 1900 }, 'iron', 1), rb = shotFrom(away, { x: 300, y: 1900 }, 'iron', 1);
  assert.ok((ra.landing.y - ra.end.y) > (rb.landing.y - rb.end.y) + 3, 'downslope landings release, upslope landings check');
});

// ---------- wind ----------
await test('WIND: headwind costs more than tailwind gives; crosswind pushes; high shots feel it more', () => {
  const p = { x: 300, y: 1900 };
  const go = (club, w) => { const r = shotFrom(lab({ wind: w }), p, club, 1); return { carry: carryOf(r, p), side: r.landing.x - p.x }; };
  const res = {};
  for (const club of ['driver', 'iron', 'wedge']) {
    const calm = go(club, { x: 0, y: 0 }), head = go(club, { x: 0, y: 12 }), tail = go(club, { x: 0, y: -12 }), cross = go(club, { x: 12, y: 0 });
    res[club] = { calm: calm.carry, head: head.carry - calm.carry, tail: tail.carry - calm.carry, cross: cross.side };
  }
  log(Object.entries(res).map(([c, r]) => `${c}: calm ${r.calm.toFixed(0)} · 12 mph head ${r.head.toFixed(0)} / tail +${r.tail.toFixed(0)} / cross ${r.cross.toFixed(0)} yd`).join(' | '));
  for (const c of Object.keys(res)) {
    assert.ok(res[c].head < 0 && res[c].tail > 0 && -res[c].head > res[c].tail * 1.3, `${c}: headwind hurts more than tailwind helps`);
    assert.ok(res[c].cross > 4, `${c}: crosswind pushes`);
  }
  assert.ok(-res.wedge.head / res.wedge.calm > -res.driver.head / res.driver.calm, 'high-flying wedges lose a bigger share in a headwind');
  // gusts: the same shot at different moments of the hole flies differently
  const gh = lab({ wind: { x: 10, y: 0 }, gust: { p1: 9, p2: 5.3, p3: 13, a: 0.3, b: 1.1, c: 2.2, amp: 0.6, veer: 0.25 } });
  const xs = [0, 2, 4, 6, 8].map((t0) => shotFrom(gh, p, 'iron', 1, { t0 }).landing.x - p.x);
  log(`gusting 10 mph crosswind, same shot at 5 moments: ${xs.map((x) => x.toFixed(1)).join(', ')} yd`);
  assert.ok(Math.max(...xs) - Math.min(...xs) > 2, 'gusts change the result');
});

// ---------- greens ----------
await test('GREENS: approach landing on an upslope checks, on a downslope runs; firm greens release', () => {
  const green = (tilt, firm = 1) => lab({ shapes: [{ s: 'fairway', g: 'rect', x: 270, y: 1500, w: 60, h: 500 }, { s: 'green', g: 'ellipse', x: 300, y: 1450, rx: 60, ry: 120, rot: 0, green: true }], relief: { x: 300, y: 1450, rx: 60, ry: 120, rot: 0, t: [0, tilt], f: [] }, cond: { firm, moist: 0.2 } });
  const roll = (h) => { const r = shotFrom(h, { x: 300, y: 1612 }, 'iron', 1, { rng: mulberry32(2) }); return r.landing.y - r.end.y; };
  const up = roll(green(1.6)), flat = roll(green(0)), down = roll(green(-1.6)), // relief tilt = the way it falls (−y is away from the player)
    firm = roll(green(0, 1.35)), soft = roll(green(0, 0.75));
  log(`iron rollout after landing — into upslope ${up.toFixed(1)} / flat ${flat.toFixed(1)} / downslope ${down.toFixed(1)} · firm ${firm.toFixed(1)} / soft ${soft.toFixed(1)} yd`);
  assert.ok(down > flat && flat > up, 'slope at the landing spot matters');
  assert.ok(firm > soft + 2, 'firm greens release more');
  // rough approach: less spin → more release on the same green
  const g = green(0);
  const approach = (from) => { // power so it lands in the middle of the green
    const ang = Math.atan2(1450 - from.y, 300 - from.x), full = P.predictLanding(g, from, 'iron', ang, 1, { calm: true });
    const pw = Math.min(1, Math.hypot(300 - from.x, 1450 - from.y) / Math.hypot(full.x - from.x, full.y - from.y));
    const r = simulateShot(g, from, { club: 'iron', angle: ang, power: pw }, { noError: true });
    return { r, rel: Math.hypot(r.end.x - r.landing.x, r.end.y - r.landing.y), lie: lieInfo(g, from, ang).key };
  };
  const fw = approach({ x: 300, y: 1590 }), ro = approach({ x: 350, y: 1570 });
  const rr = ro.rel, rf = fw.rel;
  log(`approach release — from ${ro.lie} rough ${rr.toFixed(1)} yd vs ${fw.lie} ${rf.toFixed(1)} yd`);
  assert.ok(SURF[ro.r.landing.surf]?.green && SURF[fw.r.landing.surf]?.green, 'both land on the green');
  assert.ok(rr > rf + 2, 'no spin control from the rough');
});

await test('PUTTING: too firm lips or runs past, too soft stops short; short putts are easier than long ones', () => {
  const h = lab({ shapes: [{ s: 'green', g: 'ellipse', x: 300, y: 1500, rx: 40, ry: 40, rot: 0, green: true }], pin: { x: 300, y: 1490 } });
  const b = { x: 300, y: 1500 };
  const need = P.puttPowerFor(h, b, UP, 10);
  const soft = simulateShot(h, b, { club: 'putter', angle: UP, power: need * 0.85 }, { noError: true });
  const good = simulateShot(h, b, { club: 'putter', angle: UP, power: need * 1.12 }, { noError: true });
  const hard = simulateShot(h, b, { club: 'putter', angle: UP, power: need * 3.2 }, { noError: true });
  log(`10 yd putt: soft → ${soft.result} ${(b.y - soft.end.y).toFixed(1)} yd · good pace → ${good.result} · rammed → ${hard.result}${hard.events.some((e) => e.type === 'lip') ? ' (lipped)' : ''} ${(b.y - hard.end.y).toFixed(1)} yd`);
  assert.equal(soft.result, 'rest'); assert.ok(b.y - soft.end.y < 10, 'soft: short');
  assert.equal(good.result, 'holed');
  assert.equal(hard.result, 'rest', 'way too firm does not drop'); assert.ok(b.y - hard.end.y > 11, 'and runs well past');
  // off-centre at speed lips out; the same speed dead-centre drops
  const edge = simulateShot(h, { x: 300.4, y: 1500 }, { club: 'putter', angle: UP, power: need * 1.3 }, { noError: true });
  const centre = simulateShot(h, b, { club: 'putter', angle: UP, power: need * 1.15 }, { noError: true }); // firm: would finish ~1.5 yd past
  log(`firm putt: centre → ${centre.result}, catching the edge → ${edge.result}`);
  assert.equal(centre.result, 'holed'); assert.notEqual(edge.result, 'holed');
});

const BEFORE = process.env.BB_BEFORE || '/tmp/bb-before-difficulty';
const hasBefore = existsSync(`${BEFORE}/shared/physics.js`);
async function puttRates(root, isNew) {
  const PP = await import(`${root}/shared/physics.js`), CC = await import(`${root}/shared/courses.js`), out = {};
  for (const D of [1, 3.3, 6.7, 10]) {
    let made = 0, n = 0;
    for (let i = 0; i < 18; i++) for (const k of [0, 1, 2]) {
      const h0 = CC.getHole('championship', i), a = k * 2.1 + 0.4, b = { x: h0.pin.x + Math.cos(a) * D, y: h0.pin.y + Math.sin(a) * D };
      if (!PP.SURF[PP.surfaceAt(h0, b.x, b.y)]?.green) continue;
      const g = makeGolfer(PP, { seed: i * 7 + k, powerMs: 38, dirMs: 45, readErrDeg: 2, isNew });
      n++; if (g.playHole({ ...h0, tee: b, par: 1 }, 6).strokes === 1) made++;
    }
    out[Math.round(D * 3)] = made / n;
  }
  return out;
}
await test('PUTTING make rates by length (same simulated golfer)', async () => {
  const now = await puttRates('..', true);
  log('now: ' + Object.entries(now).map(([ft, v]) => `${ft} ft ${Math.round(v * 100)}%`).join(' · '));
  assert.ok(now[3] >= 0.9, 'tap-ins are (nearly) automatic');
  assert.ok(now[30] < now[3] - 0.3 && now[20] < now[3], 'long putts are much harder than short ones');
  if (hasBefore) {
    const before = await puttRates(BEFORE, false);
    log('before: ' + Object.entries(before).map(([ft, v]) => `${ft} ft ${Math.round(v * 100)}%`).join(' · '));
    assert.ok(now[30] < before[30] - 0.2, 'long putts no longer drop most of the time');
  }
});

// ---------- full rounds: harder but fair ----------
async function rounds(root, isNew, skill, courses = ['championship', 'r_augusta']) {
  const PP = await import(`${root}/shared/physics.js`), CC = await import(`${root}/shared/courses.js`);
  const sk = { pro: [22, 28, 0.8], avg: [38, 45, 1.5], novice: [60, 70, 2.5] }[skill];
  const g = makeGolfer(PP, { powerMs: sk[0], dirMs: sk[1], readErrDeg: sk[2], seed: 11, isNew });
  const wr = PP.mulberry32(99); let over = 0, n = 0, fw = 0, fwN = 0, putts = 0, noPutt = 0;
  for (const id of courses) for (let i = 0; i < 18; i++) {
    const a = wr() * Math.PI * 2, mph = wr() * 14;
    const r = g.playHole({ ...CC.getHole(id, i), wind: { x: Math.cos(a) * mph, y: Math.sin(a) * mph } });
    const par = CC.getHole(id, i).par; over += r.strokes - par; n++; putts += r.putts; if (!r.putts) noPutt++; if (r.fairway !== null) { fwN++; if (r.fairway) fw++; }
  }
  const s = g.stats;
  return { per18: (over / n) * 18, fairways: fw / fwN, putts: putts / n, noPutt: noPutt / n, perfect: s.perfect / s.shots, pp: s.pp / s.shots, over: s.over / s.shots };
}
const fmt = (r) => `${r.per18 >= 0 ? '+' : ''}${r.per18.toFixed(1)} per 18 · fairways ${Math.round(r.fairways * 100)}% · ${r.putts.toFixed(2)} putts/hole · holed from off the green ${Math.round(r.noPutt * 100)}% of holes · PERFECT ${Math.round(r.perfect * 100)}% · PERFECT PERFECT ${Math.round(r.pp * 100)}% · overswings ${Math.round(r.over * 100)}%`;
await test('BALANCE: noticeably harder than before, skill still wins, great shots still happen', async () => {
  const now = {};
  for (const sk of ['pro', 'avg', 'novice']) { now[sk] = await rounds('..', true, sk, ['championship', 'r_augusta', 'tropical', 'r_bethpage']); log(`now · ${sk}: ${fmt(now[sk])}`); }
  // trees are scenery now (no more tree trouble for wild shots), so the novice/average gap is smaller than it was
  assert.ok(now.novice.per18 > now.avg.per18 + 1 && now.novice.per18 > now.pro.per18 + 3 && now.avg.per18 > now.pro.per18 + 2, 'better timing = better scores (allowing for a short sample)');
  assert.ok(now.avg.perfect > 0.15 && now.avg.perfect < 0.5, 'PERFECT is an achievement, not the default');
  assert.ok(now.avg.pp > 0.02 && now.avg.pp < 0.16, 'PERFECT PERFECT is rare but real');
  assert.ok(now.pro.per18 > -8, 'even a sharp player has to work for birdies');
  assert.ok(now.avg.noPutt < 0.12, 'approaches do not routinely drop in');
  if (hasBefore) {
    const before = await rounds(BEFORE, false, 'avg');
    log(`before · avg: ${fmt(before)}`);
    assert.ok(now.avg.per18 > before.per18 + 6, 'the same golfer scores clearly higher than before');
    assert.ok(now.avg.perfect < before.perfect - 0.3, 'PERFECT is far less automatic');
  }
});

// ---------- multiplayer: server-authoritative & identical for everyone ----------
const PORT = 3994, URL = `http://localhost:${PORT}`;
const srv = spawn(process.execPath, ['server/index.js'], { env: { ...process.env, PORT, BB_FAST: '1', DATA_DIR: '/tmp/bb-diff-test' }, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((res) => srv.stdout.on('data', (d) => d.toString().includes('running') && res()));
const call = (s, ev, ...d) => new Promise((r) => s.emit(ev, ...d, r));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const client = () => { const s = io(URL, { transports: ['websocket'], forceNew: true }); s.got = []; s.onAny((ev, ...a) => s.got.push([ev, a[0]])); return s; };
await test('SYNC: every player receives the identical shot (strike grade, lie, flight, finish, plugged flag)', async () => {
  const cs = [client(), client(), client()];
  const r = await call(cs[0], 'room:create', { name: 'A', settings: { mode: 'classic', course: 'r_pebble', holes: 3 } });
  for (let i = 1; i < 3; i++) await call(cs[i], 'room:join', { code: r.state.code, name: 'P' + i });
  await call(cs[0], 'game:start'); await sleep(400);
  cs[1].got.length = 0; cs[2].got.length = 0;
  for (const [pos, dir] of [[0.86, 1], [0.95, -1]]) {
    assert.ok((await call(cs[0], 'shot', { club: 'driver', angle: -1.6, power: 0.8, swing: { pos, target: 0.8, dir, aimDir: 0.05 } })).ok);
    await sleep(400);
  }
  const s1 = cs[1].got.filter(([e]) => e === 'shot').map(([, x]) => x), s2 = cs[2].got.filter(([e]) => e === 'shot').map(([, x]) => x);
  assert.equal(s1.length, 2); assert.deepEqual(s1, s2);
  assert.ok(s1[0].meter.flags.includes('overswing') && s1[0].from?.name, 'overswing and the lie are reported to everyone');
  log(`shots: ${s1.map((s) => `${s.meter.grade}${s.meter.flags.length ? ' [' + s.meter.flags.join(',') + ']' : ''} from ${s.from.name}`).join(' → ')}`);
  cs.forEach((s) => s.close());
});
srv.kill();
console.log(failures ? `\n${failures} test(s) failed` : '\nAll difficulty & realism tests passed 🏌️‍♂️');
process.exit(failures ? 1 : 0);
