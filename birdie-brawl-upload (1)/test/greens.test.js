// Greens, new courses, Cup finale order and power-up removal.
import { spawn } from 'node:child_process';
import { io } from 'socket.io-client';
import assert from 'node:assert/strict';
import { simulateShot, mulberry32, surfaceAt, SURF, reliefGrad, reliefHeight, CLUBS } from '../shared/physics.js';
import { getHole, getCTPHole, COURSES, FULL_COURSES, NEW_COURSES } from '../shared/courses.js';
import { presetFormats, finaleOrder, CUP_PRESETS } from '../shared/cup.js';

const PORT = 3996, URL = `http://localhost:${PORT}`;
const srv = spawn(process.execPath, ['server/index.js'], { env: { ...process.env, PORT, BB_FAST: '1', DATA_DIR: '/tmp/bb-greens-test' }, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((res) => srv.stdout.on('data', (d) => d.toString().includes('running') && res()));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const call = (s, ev, ...d) => new Promise((r) => s.emit(ev, ...d, r));
const client = () => { const s = io(URL, { transports: ['websocket'], forceNew: true }); s.got = []; s.onAny((ev, ...a) => s.got.push([ev, a[0]])); return s; };
let failures = 0;
async function test(name, fn) { try { await fn(); console.log(`✅ ${name}`); } catch (e) { failures++; console.log(`❌ ${name}\n   ${e.stack.split('\n').slice(0, 3).join('\n   ')}`); } }
async function room(n, settings) {
  const cs = Array.from({ length: n }, client);
  const r = await call(cs[0], 'room:create', { name: 'A', settings });
  cs[0].id = r.you.id;
  for (let i = 1; i < n; i++) { const j = await call(cs[i], 'room:join', { code: r.state.code, name: 'P' + i }); cs[i].id = j.you.id; }
  await call(cs[0], 'game:start');
  await sleep(350);
  return cs;
}
const lastHole = (c) => [...c.got].reverse().find(([e]) => e === 'hole:start')?.[1];

// ---------- physics: approach shots onto greens ----------
const flatGreen = (cond, tilt = [0, 0]) => ({ theme: 'x', w: 2000, h: 2000, base: 'green', shapes: [], slopes: [], trees: [], walls: [], boxes: [], bumpers: [], movers: [], pads: [], portals: [], pin: { x: -99, y: -99 }, wind: { x: 0, y: 0 }, cond, greenDecel: 11 / (cond.stimp * (1 - 0.1 * cond.moist)), relief: { x: 1000, y: 1500, rx: 900, ry: 900, rot: 0, t: tilt, f: [] } });
const SOFT = { stimp: 9, firm: 0.75, moist: 0.8 }, FIRM = { stimp: 13, firm: 1.35, moist: 0.05 }, MED = { stimp: 11, firm: 1, moist: 0.3 };
function approach(h, club, power, spinMult = 1, n = 40, seed = 11) {
  const rng = mulberry32(seed); const out = { roll: [], side: [], kinds: {} };
  for (let i = 0; i < n; i++) {
    const r = simulateShot(h, { x: 1000, y: 1900 }, { club, angle: -Math.PI / 2, power }, { noError: true, rng, spinMult });
    out.roll.push(r.landing.y - r.end.y); out.side.push(r.end.x - r.landing.x);
    for (const e of r.events) if (e.green) out.kinds[e.green] = (out.kinds[e.green] || 0) + 1;
  }
  out.avg = out.roll.reduce((a, b) => a + b, 0) / n; out.sideAvg = out.side.reduce((a, b) => a + b, 0) / n;
  return out;
}

await test('GREENS: high soft wedge with backspin bites & spins back on a soft green, but holds/checks on a firm one', () => {
  const soft = approach(flatGreen(SOFT), 'wedge', 0.9, 1.1), firm = approach(flatGreen(FIRM), 'wedge', 0.9, 1.1);
  console.log(`   soft: avg rollout ${soft.avg.toFixed(1)} yd ${JSON.stringify(soft.kinds)} | firm: ${firm.avg.toFixed(1)} yd ${JSON.stringify(firm.kinds)}`);
  assert.ok(soft.avg < 0 && (soft.kinds.spinback || 0) > 20, 'spins back on soft, receptive greens');
  assert.ok(firm.avg > 0 && !firm.kinds.spinback, 'no spin-back on a firm, fast green');
  assert.ok((firm.kinds.check || 0) + (firm.kinds.hold || 0) > 20, 'it checks up / holds');
});
await test('GREENS: low fast approaches release; firm/fast greens release more than soft/slow ones; chips run', () => {
  const ironMed = approach(flatGreen(MED), 'iron', 0.8), woodFirm = approach(flatGreen(FIRM), 'wood', 0.7), ironSoft = approach(flatGreen(SOFT), 'iron', 0.8), ironFirm = approach(flatGreen(FIRM), 'iron', 0.8);
  const chip = approach(flatGreen(MED), 'chip', 1), wedge = approach(flatGreen(MED), 'wedge', 0.9);
  console.log(`   iron soft ${ironSoft.avg.toFixed(1)} / medium ${ironMed.avg.toFixed(1)} / firm ${ironFirm.avg.toFixed(1)} yd · 3-wood firm ${woodFirm.avg.toFixed(1)} yd · chip ${chip.avg.toFixed(1)} vs wedge ${wedge.avg.toFixed(1)} yd`);
  assert.ok(ironFirm.avg > ironMed.avg && ironMed.avg > ironSoft.avg, 'firmness + speed → more release');
  assert.ok(woodFirm.avg > ironFirm.avg * 1.5 && (woodFirm.kinds.release || 0) > 10, 'long low approach releases a long way');
  assert.ok(chip.avg > wedge.avg + 2, 'bump-and-run chips release, wedges stop');
  assert.ok((ironMed.kinds.hop || 0) > 5, 'sometimes a small hop forward');
});
await test('GREENS: downhill landings release toward the low side, uphill holds, side slopes kick the ball', () => {
  const down = approach(flatGreen(MED, [0, -1.8]), 'iron', 0.8), up = approach(flatGreen(MED, [0, 1.8]), 'iron', 0.8), side = approach(flatGreen(MED, [1.8, 0]), 'iron', 0.8), flat = approach(flatGreen(MED), 'iron', 0.8);
  console.log(`   rollout downhill ${down.avg.toFixed(1)} / flat ${flat.avg.toFixed(1)} / uphill ${up.avg.toFixed(1)} yd · side-slope drift ${side.sideAvg.toFixed(1)} yd`);
  assert.ok(down.avg > flat.avg && flat.avg > up.avg, 'downhill > flat > uphill');
  assert.ok(side.sideAvg > 0.8, 'ball moves toward the low side');
});
await test('GREENS: identical shots vary slightly (not identical, not random chaos)', () => {
  const r = approach(flatGreen(MED), 'iron', 0.8, 1, 60, 5);
  const spread = Math.max(...r.roll) - Math.min(...r.roll);
  assert.ok(new Set(r.roll.map((v) => v.toFixed(1))).size > 15, 'not all the same');
  assert.ok(spread < r.avg * 1.8 + 4, `spread ${spread.toFixed(1)} stays believable`);
});
await test('GREENS: running through the back of the green is detected', () => {
  const h = flatGreen(FIRM); h.base = 'rough';
  const land = simulateShot(flatGreen(FIRM), { x: 1000, y: 1900 }, { club: 'wood', angle: -Math.PI / 2, power: 0.7 }, { noError: true, rng: mulberry32(1) }).landing;
  h.shapes = [{ s: 'fairway', g: 'circle', x: 1000, y: 1900, r: 6 }, { s: 'green', g: 'ellipse', x: 1000, y: land.y, rx: 14, ry: 12, rot: 0, green: true }];
  let through = 0; const rng = mulberry32(2);
  for (let i = 0; i < 20; i++) { const r = simulateShot(h, { x: 1000, y: 1900 }, { club: 'wood', angle: -Math.PI / 2, power: 0.7 }, { noError: true, rng }); if (r.events.some((e) => e.green === 'through')) through++; }
  assert.ok(through > 0, 'some hot approaches run through');
});

// ---------- greens on every course have real contours ----------
await test('CONTOURS: every green has elevation changes, believable max slope, and a pin on a flatter spot', () => {
  const report = [];
  for (const id of FULL_COURSES) {
    const st = COURSES[id].relief; let maxS = 0, minRange = Infinity, tiers = 0;
    for (let i = 0; i < 18; i++) {
      const h = getHole(id, i), R = h.relief;
      assert.ok(R, `${id} ${i + 1} has a contoured green`);
      let lo = Infinity, hi = -Infinity;
      for (let k = 0; k < 120; k++) {
        const a = (k / 120) * Math.PI * 2 * 7, rr = (k % 10) / 12, x = R.x + Math.cos(a) * R.rx * rr, y = R.y + Math.sin(a) * R.ry * rr;
        if (!SURF[surfaceAt(h, x, y)]?.green) continue;
        const v = reliefHeight(R, x, y); lo = Math.min(lo, v); hi = Math.max(hi, v);
        const g = reliefGrad(R, x, y); maxS = Math.max(maxS, Math.hypot(g.gx, g.gy));
      }
      minRange = Math.min(minRange, hi - lo);
      tiers += R.f.filter((f) => f[0] === 't').length;
      assert.ok(SURF[surfaceAt(h, h.pin.x, h.pin.y)]?.green, `${id} ${i + 1}: pin on the green`);
      const gp = reliefGrad(R, h.pin.x, h.pin.y); assert.ok(Math.hypot(gp.gx, gp.gy) <= st.max * 0.75 + 0.01, `${id} ${i + 1}: pin not on a cliff`);
    }
    assert.ok(maxS <= st.max * 1.05 + 0.05, `${id}: steepest spot ${maxS.toFixed(2)} ≤ ${st.max}`);
    assert.ok(minRange > 1, `${id}: no flat greens`);
    report.push(`${id} max ${maxS.toFixed(1)} tiers ${tiers}`);
  }
  console.log('   ' + report.join(' · '));
  assert.ok(getHole('championship', 0) && [...Array(18).keys()].reduce((n, i) => n + getHole('championship', i).relief.f.filter((f) => f[0] === 't').length, 0) >= 18, 'championship greens are multi-tier');
});

// ---------- the six new courses ----------
await test('COURSES: six new courses, each genuinely different (terrain, hazards, scenery, greens, wind)', () => {
  assert.deepEqual(NEW_COURSES, ['coastal', 'alpine', 'jungle', 'canyon', 'island', 'championship']);
  for (const id of NEW_COURSES) assert.ok(FULL_COURSES.includes(id) && COURSES[id].greens && COURSES[id].wind, id);
  const feat = (id, test) => [...Array(18).keys()].some((i) => test(getHole(id, i)));
  const has = (h, s, kind) => h.shapes.some((x) => x.s === s && (!kind || x.kind === kind));
  assert.ok(feat('coastal', (h) => has(h, 'water', 'sea') && has(h, 'pot') && h.elev >= 8), 'coastal: sea cliffs, pot bunkers, elevated tees');
  assert.ok(feat('coastal', (h) => h.scenery.some((s) => s.kind === 'lighthouse')), 'coastal: lighthouse');
  assert.ok(feat('alpine', (h) => has(h, 'snow') && has(h, 'rock', 'outcrop') && h.slopes.some((s) => s.kind === 'falsefront')), 'alpine: snow, rock outcrops, elevated greens');
  assert.ok(feat('jungle', (h) => has(h, 'water', 'river') && has(h, 'mud') && h.scenery.some((s) => s.kind === 'waterfall')), 'jungle: river, quicksand, waterfall');
  assert.ok(getHole('jungle', 0).trees.length > 60, 'jungle: dense');
  assert.ok(feat('canyon', (h) => has(h, 'redrock', 'mesa') && has(h, 'void', 'canyon') && h.trees.some((t) => t.kind === 'hoodoo')), 'canyon: mesas, chasm, hoodoos');
  assert.ok(feat('island', (h) => h.base === 'water' && ['kidney', 'peanut', 'clover'].includes(h.greenStyle)), 'island: ocean & unusual green shapes');
  const c17 = getHole('championship', 16), c18 = getHole('championship', 17);
  assert.ok(c17.par === 3 && has(c17, 'water', 'lake'), 'championship 17th: island green');
  assert.ok(has(c18, 'water', 'lake') && c18.scenery.some((s) => s.kind === 'clubhouse'), 'championship 18th: lake + clubhouse');
  assert.ok(getHole('championship', 3).base === 'deep', 'championship: deep rough');
  const speeds = NEW_COURSES.map((id) => COURSES[id].greens.stimp[0]);
  assert.ok(new Set(speeds).size >= 5, 'each has its own green speed');
  assert.ok(COURSES.canyon.greens.stimp[0] > COURSES.jungle.greens.stimp[1], 'canyon greens much faster than jungle');
});
await test('COURSES: every hole of the six new courses can be played to the cup', () => {
  const best = (h, b, first) => {
    const targets = [h.pin, ...(h.center || []).map(([x, y]) => ({ x, y }))];
    const surf = surfaceAt(h, b.x, b.y); let bestR = null;
    for (const club of SURF[surf]?.green ? ['putter'] : ['driver', 'wood', 'iron', 'wedge', 'chip', 'putter']) for (const tg of targets) for (const off of club === 'putter' ? [0, -0.12, 0.12, -0.3, 0.3] : [0]) for (const pw of club === 'putter' ? [1, 0.6, 0.4, 0.25, 0.16, 0.1, 0.06, 0.035, 0.02, 0.012, 0.007] : [1, 0.8, 0.6, 0.4, 0.25]) {
      if (tg !== h.pin && Math.hypot(tg.x - b.x, tg.y - b.y) < 3) continue;
      const r = simulateShot(h, b, { club, angle: Math.atan2(tg.y - b.y, tg.x - b.x) + off, power: pw }, { rng: mulberry32(7), isTee: first, noError: true });
      if (r.result === 'water' || r.result === 'oob') continue;
      const d = r.result === 'holed' ? 0 : Math.hypot(h.pin.x - r.end.x, h.pin.y - r.end.y);
      if (!bestR || d < bestR.d) bestR = { d, r };
    }
    return bestR;
  };
  const scores = {};
  for (const id of NEW_COURSES) {
    let tot = 0;
    for (let i = 0; i < 18; i++) {
      const h = getHole(id, i); let b = { ...h.tee }, n = 0, holed = false;
      for (; n < 12; n++) { const r = best(h, b, n === 0); assert.ok(r, `${id} ${i + 1}: always a safe shot`); b = r.r.end; if (r.r.result === 'holed') { holed = true; n++; break; } }
      assert.ok(holed, `${id} hole ${i + 1} playable`);
      tot += n;
    }
    scores[id] = tot;
    const ctp = getCTPHole(id, 0); assert.ok(SURF[surfaceAt(ctp, ctp.pin.x, ctp.pin.y)]?.green, `${id}: CTP hole ok`);
  }
  console.log('   perfect-bot totals: ' + Object.entries(scores).map(([k, v]) => `${k} ${v}`).join(', '));
});
await test('COURSES: new courses can be picked in a multiplayer lobby; everyone gets the same green conditions & contours', async () => {
  for (const course of ['coastal', 'championship']) {
    const [a, b, c] = await room(3, { mode: 'classic', course, holes: 3 });
    const hs = [a, b, c].map(lastHole);
    assert.equal(hs[0].hole.theme, course);
    assert.ok(hs[0].hole.cond && hs[0].hole.relief && hs[0].hole.greenDecel > 0);
    assert.deepEqual(hs[1].hole.cond, hs[0].hole.cond); assert.deepEqual(hs[2].hole.relief, hs[0].hole.relief);
    const g = COURSES[course].greens;
    assert.ok(hs[0].hole.cond.stimp >= g.stimp[0] && hs[0].hole.cond.stimp <= g.stimp[1], 'conditions inside the course range');
    [a, b, c].forEach((s) => s.close());
  }
});
await test('SYNC: approach shots onto a contoured green look identical to every player', async () => {
  const [a, b, c] = await room(3, { mode: 'ctp', course: 'canyon', holes: 3 });
  await call(a, 'debug:wind', { x: 0, y: 0 });
  const h = { ...lastHole(a).hole, wind: { x: 0, y: 0 }, gust: null }, ang = Math.atan2(h.pin.y - h.tee.y, h.pin.x - h.tee.x), d = Math.hypot(h.pin.y - h.tee.y, h.pin.x - h.tee.x);
  void d;
  let club = 'iron', pos = 0.8; // find a stroke that lands on the green (same physics as the server)
  search: for (const c of ['wedge', 'iron', 'wood']) for (let p = 0.3; p <= 1; p += 0.01) { const r = simulateShot(h, h.tee, { club: c, angle: ang, power: p }, { noError: true, isTee: true, rng: mulberry32(1) }); if (r.landing && SURF[surfaceAt(h, r.landing.x, r.landing.y)]?.green && Math.hypot(r.landing.x - h.pin.x, r.landing.y - h.pin.y) < 6) { club = c; pos = Math.round(p * 1000) / 1000; break search; } }
  b.got.length = 0; c.got.length = 0;
  for (const s of [a, b, c]) assert.ok((await call(s, 'shot', { club, angle: ang, power: pos, swing: { pos, target: pos, dir: 1, aimDir: 0 } })).ok);
  await sleep(250);
  const sb = b.got.filter(([e]) => e === 'shot').map(([, x]) => x), sc = c.got.filter(([e]) => e === 'shot').map(([, x]) => x);
  assert.equal(sb.length, 3); assert.deepEqual(sb, sc, 'same flight, bounce, roll and finish for both watchers');
  const kinds = sb.map((s) => s.events.find((e) => e.green)?.green);
  console.log('   green reactions: ' + kinds.join(', ') + ' · finishes: ' + sb.map((s) => `${s.pos.x},${s.pos.y}`).join(' | '));
  assert.ok(kinds.every(Boolean), 'all three landed on the green');
  [a, b, c].forEach((s) => s.close());
});

// ---------- Cup finale order ----------
await test('CUP: Longest Drive then Closest to the Pin always close out the Cup (presets, chaos and custom orders)', async () => {
  assert.deepEqual(presetFormats('full').slice(-2), ['longest', 'ctp']);
  for (let i = 0; i < 30; i++) { const f = presetFormats('chaos', mulberry32(i)); if (f.includes('ctp')) assert.equal(f[f.length - 1], 'ctp'); if (f.includes('longest') && f.includes('ctp')) assert.equal(f[f.length - 2], 'longest'); }
  assert.deepEqual(finaleOrder(['ctp', 'fourball', 'longest', 'singles']), ['fourball', 'singles', 'longest', 'ctp']);
  assert.ok(CUP_PRESETS.full.blurb.indexOf('Long Drive') < CUP_PRESETS.full.blurb.indexOf('Closest'));
  const cs = Array.from({ length: 4 }, client);
  const r = await call(cs[0], 'room:create', { name: 'A', settings: { mode: 'cup', course: 'rotate', holes: 1, cupFormat: 'full', noDraft: true } }); // (the draft has its own tests)
  for (let i = 1; i < 4; i++) await call(cs[i], 'room:join', { code: r.state.code, name: 'P' + i });
  await call(cs[0], 'game:start'); await sleep(300);
  const teams = cs[1].got.find(([e]) => e === 'cup:teams')?.[1];
  assert.deepEqual(teams.formats.slice(-2), ['longest', 'ctp'], 'the live Cup runs Long Drive, then the CTP finale');
  cs.forEach((s) => s.close());
});

// ---------- no power-ups ----------
await test('NO POWER-UPS: battle mode hands out nothing, boosts are ignored, mulligans are gone', async () => {
  const [a, b] = await room(2, { mode: 'battle', course: 'tropical', holes: 3 });
  const h = lastHole(a).hole;
  for (let k = 0; k < 30 && !a.got.some(([e, d]) => e === 'hole:start' && d.holeIdx === 1); k++) {
    for (const s of [a, b]) {
      const st = [...s.got].reverse().find(([e]) => e === 'state')?.[1];
      const ball = st?.players?.find((p) => p.id === s.id)?.ball || h.tee;
      await call(s, 'shot', { club: 'putter', angle: Math.atan2(h.pin.y - ball.y, h.pin.x - ball.x), power: 1, usePowerup: true });
    }
    await sleep(200);
  }
  await sleep(300);
  assert.ok(a.got.some(([e, d]) => e === 'hole:start' && d.holeIdx === 1), 'reached hole 2');
  assert.equal(a.got.filter(([e]) => e === 'powerup').length + b.got.filter(([e]) => e === 'powerup').length, 0, 'no power-up events');
  const st = [...a.got].reverse().find(([e]) => e === 'state')[1];
  assert.ok(st.players.every((p) => !p.powerup), 'nobody holds a power-up');
  const shots = a.got.filter(([e]) => e === 'shot').map(([, d]) => d);
  assert.ok(shots.length && shots.every((s) => !s.used), 'usePowerup does nothing');
  const m = await call(a, 'mulligan'); assert.ok(!m.ok, 'no mulligans');
  [a, b].forEach((s) => s.close());
});

srv.kill();
console.log(failures ? `\n${failures} greens/courses test(s) failed` : '\nAll greens, courses, Cup-order & no-power-up tests passed 🏌️');
process.exit(failures ? 1 : 0);
