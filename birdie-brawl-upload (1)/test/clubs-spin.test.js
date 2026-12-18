// New clubs (5W, 3H, 4H, GW, LW) and player-controlled spin: physics + server checks.
// Run: node test/clubs-spin.test.js
import { spawn } from 'node:child_process';
import { io } from 'socket.io-client';
import assert from 'node:assert/strict';
import * as P from '../shared/physics.js';
const { CLUBS, CLUB_ORDER, simulateShot, lieInfo, lieEffect, clampSpin, SPIN_LIMIT, mulberry32, swingEffect, predictLanding } = P;

let failures = 0;
async function test(name, fn) { const t0 = Date.now(); try { await fn(); console.log(`✅ ${name} (${((Date.now() - t0) / 1000).toFixed(1)}s)`); } catch (e) { failures++; console.log(`❌ ${name}\n   ${e.stack.split('\n').slice(0, 6).join('\n   ')}`); } }
const log = (s) => console.log('   ' + s);
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
const UP = -Math.PI / 2;

// rough everywhere, a fairway strip, deep rough, a bunker, and a long green to land on
function lab(extra = {}) {
  return {
    id: 'lab', theme: 'lab', flat: true, w: 600, h: 2000, base: 'rough', par: 4,
    shapes: [
      { s: 'fairway', g: 'rect', x: 270, y: 0, w: 60, h: 2000 },
      { s: 'deep', g: 'rect', x: 450, y: 1400, w: 80, h: 300 },
      { s: 'sand', g: 'rect', x: 80, y: 1400, w: 60, h: 300 },
      { s: 'green', g: 'rect', x: 200, y: 1380, w: 200, h: 60, green: true },
    ],
    slopes: [], trees: [], walls: [], boxes: [], bumpers: [], movers: [], pads: [], portals: [], scenery: [],
    tee: { x: 300, y: 1950 }, pin: { x: 300, y: -900 }, wind: { x: 0, y: 0 }, greenDecel: 1, cupR: 0.55, ...extra,
  };
}
const shot = (h, pos, club, power, opts = {}) => simulateShot(h, pos, { club, angle: UP, power }, { noError: true, ...opts });
const SEEDS = Array.from({ length: 16 }, (_, i) => i + 1);
// average over many seeded landings (green landings have small natural variation)
const avgShot = (h, pos, club, power, opts = {}) => { const S = SEEDS.map((k) => stats(simulateShot(h, pos, { club, angle: UP, power }, { noError: true, rng: mulberry32(k * 97), ...opts }), pos)); const out = { events: S.flatMap((x) => x.events) }; for (const key of ['carry', 'total', 'roll', 'side', 'landSide', 'apex']) out[key] = mean(S.map((x) => x[key])); return out; };
const stats = (r, pos) => ({ carry: pos.y - r.landing.y, total: pos.y - r.end.y, roll: r.landing.y - r.end.y, side: r.end.x - pos.x, landSide: r.landing.x - pos.x, apex: Math.max(...r.path.map((q) => q[2])), events: r.events });

// ---------- clubs ----------
await test('CLUB LADDER: every club has its own loft, carry, total, height and roll — no two the same', () => {
  const h = lab(), pos = { x: 300, y: 1960 }, rows = [];
  for (const id of CLUB_ORDER.filter((c) => c !== 'putter' && c !== 'chip')) {
    const s = stats(shot(h, pos, id, 1, { isTee: true }), pos);
    rows.push({ id, ...s, loft: CLUBS[id].loft });
  }
  for (const r of rows) log(`${CLUBS[r.id].short.padEnd(3)} ${String(r.loft).padStart(2)}° · carry ${r.carry.toFixed(0).padStart(3)} · total ${r.total.toFixed(0).padStart(3)} · roll ${(r.total - r.carry).toFixed(0).padStart(2)} · apex ${r.apex.toFixed(1)}`);
  for (let i = 1; i < rows.length; i++) {
    const a = rows[i - 1], b = rows[i];
    assert.ok(b.loft > a.loft, `${b.id} has more loft than ${a.id}`);
    assert.ok(b.carry < a.carry - 5, `${b.id} carries shorter than ${a.id} by a real gap`);
    assert.ok(b.total < a.total, `${b.id} goes less far in total than ${a.id}`);
  }
  const roll = (id) => rows.find((r) => r.id === id).total - rows.find((r) => r.id === id).carry;
  assert.ok(roll('lob') < roll('gap') && roll('gap') <= roll('wedge') && roll('wedge') < roll('iron') && roll('iron') < roll('driver'), 'higher lofts stop quicker');
  assert.ok(rows.find((r) => r.id === 'lob').apex > rows.find((r) => r.id === 'iron').apex, 'the lob wedge flies higher than the iron');
  // each new club sits between its neighbours (useful, not a duplicate)
  const c = Object.fromEntries(rows.map((r) => [r.id, r.carry]));
  assert.ok(c.wood > c.wood5 && c.wood5 > c.hybrid3 && c.hybrid3 > c.hybrid4 && c.hybrid4 > c.iron && c.wedge > c.gap && c.gap > c.lob && c.lob > 45);
});

await test('LIES: rough, sand and slopes cost each club differently; hybrids are the rescue clubs; lob wedge is touchy off tight lies', () => {
  const h = lab(), fw = { x: 300, y: 1700 }, heavy = { x: 200, y: 1800 }, deep = { x: 490, y: 1550 }, sand = { x: 110, y: 1550 };
  const keep = (pos, id) => lieEffect(lieInfo(h, pos, UP), id).dist;
  const row = (pos, name) => log(`${name.padEnd(11)} ${['wood', 'wood5', 'hybrid3', 'hybrid4', 'iron', 'wedge', 'gap', 'lob'].map((id) => `${CLUBS[id].short} ${Math.round(keep(pos, id) * 100)}%`).join(' · ')}`);
  row(heavy, lieInfo(h, heavy, UP).name); row(deep, lieInfo(h, deep, UP).name); row(sand, lieInfo(h, sand, UP).name);
  for (const pos of [heavy, deep]) {
    assert.ok(keep(pos, 'hybrid3') > keep(pos, 'iron') && keep(pos, 'hybrid4') > keep(pos, 'iron'), 'hybrids keep more distance than an iron from rough');
    assert.ok(keep(pos, 'hybrid3') > keep(pos, 'wood5') && keep(pos, 'wood5') > keep(pos, 'wood'), '…and much more than fairway woods');
    assert.ok(keep(pos, 'hybrid3') < 1, 'but rough still costs them');
  }
  assert.ok(keep(sand, 'iron') > keep(sand, 'wood5') && keep(sand, 'wood5') > keep(sand, 'wood'), 'fairway bunker: irons beat 5 wood beats 3 wood');
  const gs = lab({ pin: { x: 110, y: 1525 } }), gk = (id) => lieEffect(lieInfo(gs, sand, UP), id).dist;
  log(`greenside bunker: ${['wood5', 'hybrid4', 'iron', 'wedge', 'gap', 'lob'].map((id) => `${CLUBS[id].short} ${Math.round(gk(id) * 100)}%`).join(' · ')}`);
  assert.ok(gk('lob') > gk('iron') && gk('wood5') < 0.5, 'greenside sand: wedges work, woods don’t');
  assert.equal(keep(fw, 'gap'), 1); assert.equal(keep(fw, 'hybrid3'), 1);
  // spray: a hybrid from heavy rough sprays less than the iron
  const disp = (id) => lieEffect(lieInfo(h, heavy, UP), id).disp;
  assert.ok(disp('hybrid3') < disp('iron'));
  // tight lie near the green: the lob wedge magnifies mistakes most
  const g = lab({ pin: { x: 300, y: 1700 } }), tight = lieInfo(g, { x: 300, y: 1730 }, UP);
  assert.ok(tight.tight, 'fairway next to the green is a tight lie');
  assert.ok(lieEffect(tight, 'lob').pen > lieEffect(tight, 'wedge').pen && lieEffect(tight, 'wedge').pen > lieEffect(tight, 'iron').pen);
  // real distances from the rough, same swing
  const c = (id, pos) => stats(shot(h, pos, id, 1), pos).carry;
  log(`heavy rough carries: 5W ${c('wood5', heavy).toFixed(0)} · 3H ${c('hybrid3', heavy).toFixed(0)} · 4H ${c('hybrid4', heavy).toFixed(0)} · IR ${c('iron', heavy).toFixed(0)}`);
  assert.ok(c('hybrid3', heavy) > c('wood5', heavy), 'from heavy rough a 3 hybrid outhits a 5 wood');
});

await test('CONSISTENT FOR EVERYONE: the same club and swing give the same ball for every player (shared physics, seeded)', () => {
  const h = lab(), pos = { x: 300, y: 1700 };
  for (const id of ['wood5', 'hybrid3', 'hybrid4', 'gap', 'lob']) {
    const a = simulateShot(h, pos, { club: id, angle: UP, power: 0.9 }, { rng: mulberry32(7), scatter: 1 }), b = simulateShot(h, pos, { club: id, angle: UP, power: 0.9 }, { rng: mulberry32(7), scatter: 1 });
    assert.deepEqual(a.end, b.end);
  }
});

// ---------- spin ----------
await test('SPIN LIMITS: wedges hold the most backspin, drivers the least, putts none; the server-side clamp can’t be beaten', () => {
  assert.deepEqual(clampSpin('driver', { back: 1, side: 1 }), { back: SPIN_LIMIT.driver.back, side: SPIN_LIMIT.driver.side });
  assert.deepEqual(clampSpin('lob', { back: 5, side: -9 }), { back: 1, side: -SPIN_LIMIT.lob.side });
  assert.deepEqual(clampSpin('putter', { back: 1, side: 1 }), { back: 0, side: 0 });
  assert.deepEqual(clampSpin('chip', { back: -2 }), { back: -1, side: 0 }, 'chips can take the most topspin (bump and run)');
  assert.deepEqual(clampSpin('iron', { back: 'x', side: NaN }), { back: 0, side: 0 });
  assert.ok(SPIN_LIMIT.wedge.back > SPIN_LIMIT.iron.back && SPIN_LIMIT.iron.back > SPIN_LIMIT.driver.back);
  // zero spin = exactly the old ball
  const h = lab(), pos = { x: 300, y: 1900 };
  assert.deepEqual(shot(h, pos, 'iron', 0.9).path, shot(h, pos, 'iron', 0.9, { spin: { back: 0, side: 0 } }).path);
});

await test('BACKSPIN / TOPSPIN: change flight height, landing, check-up and rollout — on greens and on fairways', () => {
  const h = lab();
  let pos;
  const run = (club, power, back, extra = {}) => avgShot(h, pos, club, power, { spin: { back, side: 0 }, ...extra });
  for (const club of ['wedge', 'gap', 'lob']) {
    const pw = 1; pos = { x: 300, y: 1410 + CLUBS[club].carry }; // full swing that lands in the middle of the green
    const N = run(club, pw, 0), B = run(club, pw, 1), T = run(club, pw, -1);
    log(`${CLUBS[club].short}: roll after landing — top ${T.roll.toFixed(1)} · stock ${N.roll.toFixed(1)} · back ${B.roll.toFixed(1)} yd · apex ${T.apex.toFixed(1)}/${N.apex.toFixed(1)}/${B.apex.toFixed(1)}${B.events.some((e) => e.green === 'spinback') ? ' · SPUN BACK' : ''}`);
    assert.ok(B.roll < N.roll && N.roll < T.roll, `${club}: backspin stops it, topspin releases it`);
    assert.ok(B.apex > N.apex && N.apex > T.apex, `${club}: backspin flies higher, topspin lower`);
    assert.ok(B.carry <= N.carry + 0.01 && T.carry <= N.carry + 0.01, `${club}: spin is never free distance`);
  }
  pos = { x: 300, y: 1410 + CLUBS.lob.carry }; const L = run('lob', 1, 1);
  assert.ok(L.roll < 0 || L.events.some((e) => e.green === 'spinback' || e.green === 'check' || e.green === 'hold'), 'a full-backspin lob wedge checks or spins back');
  // fairway landing: topspin runs, backspin checks
  const f = { x: 300, y: 1960 }, fs = (back) => stats(shot(h, f, 'iron', 0.55, { spin: { back, side: 0 } }), f);
  assert.ok(fs(-0.5).roll > fs(0).roll && fs(0).roll > fs(0.7).roll, 'off the green too');
  // a driver can't make the ball stop like a wedge
  const D = (back) => stats(shot(h, { x: 300, y: 1960 }, 'driver', 1, { spin: { back, side: 0 }, isTee: true }), { x: 300, y: 1960 });
  log(`driver total: top ${D(-1).total.toFixed(0)} · stock ${D(0).total.toFixed(0)} · back ${D(1).total.toFixed(0)}`);
  assert.ok(D(1).roll > 10, 'max backspin on a driver still releases');
});

await test('SPIN DEPENDS ON CONTACT, LIE AND GREENS: mishits and rough give less; soft greens grab, firm greens release', () => {
  const pos = { x: 300, y: 1410 + CLUBS.gap.carry };
  const roll = (h, extra) => avgShot(h, pos, 'gap', 1, { spin: { back: 1, side: 0 }, ...extra }).roll;
  const h = lab(), stock = avgShot(h, pos, 'gap', 1).roll;
  const fpos = { x: 300, y: 1960 }, fr = (back, m) => avgShot(h, fpos, 'iron', 0.6, { spin: { back, side: 0 }, spinMult: m }).roll;
  const pure = fr(0.7, 1.08) - fr(0, 1.08), poor = fr(0.7, 0.6) - fr(0, 0.6);
  const sp = P.spinFx('wedge', { back: 1 }, { spin: 1 }, 1.08).back, sq = P.spinFx('wedge', { back: 1 }, { spin: 1 }, 0.6).back, srgh = P.spinFx('wedge', { back: 1 }, { spin: 0.4 }, 1).back;
  log(`iron, roll taken off by 70% backspin: pure strike ${pure.toFixed(1)} yd · poor strike ${poor.toFixed(1)} yd · wedge backspin delivered: pure ${sp} · poor ${sq} · from heavy rough ${srgh}`);
  assert.ok(sp > sq && sq > 0 && srgh < sp, 'delivered spin depends on contact and lie');
  assert.ok(pure < poor && poor < 0, 'a poor strike gets less of the spin it asked for');
  // the same dial from heavy rough (fliers) does much less
  const rough = { x: 230, y: 1410 + CLUBS.gap.carry }, rr = (back) => avgShot(h, rough, 'gap', 1, { spin: { back, side: 0 } }).roll;
  log(`from heavy rough: stock roll ${rr(0).toFixed(1)} · max back ${rr(1).toFixed(1)} (fairway: ${stock.toFixed(1)} → ${roll(h, {}).toFixed(1)})`);
  assert.ok(rr(1) > roll(h, {}) + 1 && rr(1) > 0, 'with the same dial, a ball from heavy rough still releases where one from the fairway checks or spins back');
  // green conditions
  const soft = lab({ cond: { firm: 0.75, moist: 0.7 } }), firm = lab({ cond: { firm: 1.3, moist: 0.05 } });
  log(`max back gap wedge roll: soft wet green ${roll(soft, {}).toFixed(1)} · firm dry green ${roll(firm, {}).toFixed(1)}`);
  assert.ok(roll(soft, {}) < roll(firm, {}), 'firm, dry greens release more even with backspin');
});

await test('SIDESPIN: bends the ball off its line, more with long clubs; adds to draw/fade without replacing it; mirrored in the aim guide', () => {
  const h = lab(), pos = { x: 300, y: 1960 };
  const side = (club, sp, extra = {}) => stats(shot(h, pos, club, 1, { spin: { back: 0, side: sp }, isTee: true, ...extra }), pos).landSide;
  log(`landing offline with max sidespin: DR ${side('driver', 1).toFixed(1)} · 3H ${side('hybrid3', 1).toFixed(1)} · IR ${side('iron', 1).toFixed(1)} · PW ${side('wedge', 1).toFixed(1)} yd (left spin DR ${side('driver', -1).toFixed(1)})`);
  assert.ok(side('driver', 1) > 3 && side('driver', -1) < -3, 'right spin goes right, left spin goes left');
  assert.ok(Math.abs(side('driver', 1)) > Math.abs(side('iron', 1)) && Math.abs(side('iron', 1)) > Math.abs(side('wedge', 1)));
  // with a draw: sidespin adds on top; the draw is still a draw
  const dr = side('driver', 0, { shape: 'draw' }), drR = side('driver', 0.5, { shape: 'draw' }), drL = side('driver', -0.5, { shape: 'draw' });
  log(`draw: ${dr.toFixed(1)} · draw + right spin ${drR.toFixed(1)} · draw + left spin ${drL.toFixed(1)}`);
  assert.ok(drR > dr && drL < dr);
  // the aim guide (predictLanding) shows the same curve as the real ball in still air
  const pl = predictLanding(h, pos, 'driver', UP, 1, { isTee: true, calm: true, spin: { back: 0, side: 1 } });
  assert.ok(Math.abs((pl.x - pos.x) - side('driver', 1)) < 1.5, 'aim guide includes sidespin');
});

await test('SPIN & WIND: a high-spinning ball rides the wind more, a low topspin ball bores through it', () => {
  const h = lab({ wind: { x: 14, y: 0 } }), pos = { x: 300, y: 1960 };
  const drift = (back) => stats(shot(h, pos, 'iron', 1, { spin: { back, side: 0 }, isTee: true }), pos).landSide;
  log(`iron in a 14 mph crosswind: drift with topspin ${drift(-0.5).toFixed(1)} · stock ${drift(0).toFixed(1)} · backspin ${drift(0.7).toFixed(1)} yd`);
  assert.ok(Math.abs(drift(0.7)) > Math.abs(drift(0)) && Math.abs(drift(0)) > Math.abs(drift(-0.5)));
});

await test('SWING TIMING STILL RULES: spin never makes a mistimed swing better, and Perfect Perfect still beats everything', () => {
  const h = lab(), pos = { x: 300, y: 1410 + CLUBS.wedge.carry * 0.8 };
  const go = (stop, spin) => { const lie = lieInfo(h, pos, UP); const m = swingEffect('wedge', stop, 0.8, 1, lieEffect(lie, 'wedge')); return { m, s: avgShot(h, pos, 'wedge', Math.min(1, m.power), { lieInfo: lie, angleDeg: m.angleDeg, curve: m.curve, rollMult: m.rollMult, spinMult: m.spin, spin }) }; };
  const P1 = go(0.8, { back: 1 }), late = go(0.95, { back: 1 }), early = go(0.65, { back: 1 });
  log(`max backspin: perfect roll ${P1.s.roll.toFixed(1)} · late ${late.s.roll.toFixed(1)} · early ${early.s.roll.toFixed(1)}; carries ${P1.s.carry.toFixed(0)}/${late.s.carry.toFixed(0)}/${early.s.carry.toFixed(0)}`);
  assert.equal(P1.m.grade, 'perfect');
  assert.ok(late.s.roll > P1.s.roll && early.s.roll > P1.s.roll, 'mistimed swings find less spin');
});

// ---------- server ----------
const PORT = 3992, URL = `http://localhost:${PORT}`;
const srv = spawn(process.execPath, ['server/index.js'], { env: { ...process.env, PORT, BB_FAST: '1', DATA_DIR: '/tmp/bb-clubs-test' }, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((r) => srv.stdout.on('data', (d) => d.toString().includes('running') && r()));
const call = (s, ev, ...d) => new Promise((r) => s.emit(ev, ...d, r));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
await test('SERVER: new clubs accepted, spin clamped to the club and sent with the shot; 3D settings are gone', async () => {
  const s = io(URL, { transports: ['websocket'], forceNew: true }); let st = null, hole = null; const shots = [];
  s.on('state', (x) => (st = x)); s.on('hole:start', (x) => (hole = x.hole)); s.on('shot', (x) => shots.push(x));
  const r = await call(s, 'room:create', { name: 'Solo', avatar: {}, settings: { mode: 'classic', course: 'tropical', holes: 3, view: '3d' } });
  assert.ok(r.ok); assert.equal(r.state.settings.view, undefined, 'no 3D view setting survives');
  assert.ok((await call(s, 'room:settings', { ...r.state.settings, view: '3d' })).ok); await sleep(60); assert.equal(st.settings.view, undefined, 'the server ignores a 3D view');
  await call(s, 'debug:exact', true);
  assert.ok((await call(s, 'game:start')).ok);
  while (!hole || !st || st.phase !== 'playing' || Date.now() < st.startAt) await sleep(40);
  const me = () => st.players[0].ball;
  const go = async (club, spin) => { const b = me(); const n = shots.length; const res = await call(s, 'shot', { club, angle: Math.atan2(hole.pin.y - b.y, hole.pin.x - b.x), power: 0.5, spin, swing: { pos: 0.5, target: 0.5, dir: 1, aimDir: 0 } }); assert.ok(res.ok, res.error); while (shots.length === n) await sleep(20); while (Date.now() < me().busyUntil) await sleep(30); return shots.at(-1); };
  let sh = await go('hybrid4', { back: 5, side: -5 });
  assert.equal(sh.club, 'hybrid4'); assert.deepEqual(sh.meter.spin, { back: SPIN_LIMIT.hybrid4.back, side: -SPIN_LIMIT.hybrid4.side }, 'clamped to the 4 hybrid limits');
  sh = await go('lob', { back: 0.8, side: 0.1 }); assert.deepEqual(sh.meter.spin, { back: 0.8, side: 0.1 });
  sh = await go('gap', 'nonsense'); assert.deepEqual(sh.meter.spin, { back: 0, side: 0 });
  const bad = await call(s, 'shot', { club: 'wood7', angle: 0, power: 0.5 }); assert.equal(bad.ok, false);
  s.close();
});

srv.kill();
console.log(failures ? `\n${failures} test(s) failed` : '\nAll club & spin tests passed 🌀');
process.exit(failures ? 1 : 0);
