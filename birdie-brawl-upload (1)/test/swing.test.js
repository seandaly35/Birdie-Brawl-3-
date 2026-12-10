// Private aiming + swing/location meter tests over real sockets.
import { spawn } from 'node:child_process';
import { io } from 'socket.io-client';
import assert from 'node:assert/strict';

const PORT = 3997, URL = `http://localhost:${PORT}`;
const srv = spawn(process.execPath, ['server/index.js'], { env: { ...process.env, PORT, BB_FAST: '1', DATA_DIR: '/tmp/bb-swing-test' }, stdio: ['ignore', 'pipe', 'inherit'] });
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

await test('aiming is private: other players receive no direction, power, club or meter data', async () => {
  const [a, b, c] = await room(3, { mode: 'classic', course: 'tropical', holes: 3 });
  b.got.length = 0; c.got.length = 0;
  a.emit('aim', { angle: 1.234, power: 0.77, club: 'driver', target: 0.66, pos: 0.5, on: true });
  a.emit('aim', { on: false });
  await sleep(150);
  for (const other of [b, c]) {
    const aims = other.got.filter(([e]) => e === 'aim').map(([, d]) => d);
    assert.equal(aims.length, 2, 'others learn only that A is lining up');
    for (const d of aims) assert.deepEqual(Object.keys(d).sort(), ['pid', 'preparing']);
    assert.deepEqual(aims.map((d) => d.preparing), [true, false]);
    const txt = JSON.stringify(other.got);
    assert.ok(!txt.includes('1.234') && !txt.includes('0.77'), 'no aim numbers anywhere in their traffic');
  }
  // the shooter's own client gets nothing echoed back either
  assert.equal(a.got.filter(([e]) => e === 'aim').length, 0);
  [a, b, c].forEach((s) => s.close());
});

const shoot = async (settings, swing, angle = -Math.PI / 2, club = 'driver', wind = { x: 0, y: 0 }, exact = true) => {
  const [a] = await room(1, settings);
  await call(a, 'debug:wind', wind); // separate rooms roll their own wind — pin it so shots compare
  if (exact) await call(a, 'debug:exact');
  const h = lastHole(a).hole;
  a.got.length = 0;
  const r = await call(a, 'shot', { club, angle, power: Math.min(1, swing.pos), swing });
  assert.ok(r.ok, r.error);
  await sleep(100);
  const sh = a.got.find(([e]) => e === 'shot')[1];
  a.close();
  const land = sh.landing || sh.pos;
  return { sh, h, dx: land.x - h.tee.x, carry: h.tee.y - land.y, endX: sh.pos.x - h.tee.x };
};

// average of a few identical swings (each shot carries a little natural variation)
const shoot3 = async (...args) => { const r = [await shoot(...args), await shoot(...args), await shoot(...args)]; const m = (f) => r.reduce((a, x) => a + f(x), 0) / r.length; return { ...r[0], dx: m((x) => x.dx), carry: m((x) => x.carry), endX: m((x) => x.endX) }; };

await test('meter is consistent: the same stop gives (almost) the same shot — only small natural variation', async () => {
  const a = await shoot({ mode: 'longest', course: 'desert', holes: 3 }, { pos: 0.71, target: 0.8, dir: 1 }, undefined, undefined, undefined, false);
  const b = await shoot({ mode: 'longest', course: 'desert', holes: 3 }, { pos: 0.71, target: 0.8, dir: 1 }, undefined, undefined, undefined, false);
  const x = await shoot({ mode: 'longest', course: 'desert', holes: 3 }, { pos: 0.71, target: 0.8, dir: 1 });
  const y = await shoot({ mode: 'longest', course: 'desert', holes: 3 }, { pos: 0.71, target: 0.8, dir: 1 });
  assert.deepEqual(x.sh.pos, y.sh.pos, 'without the natural variation the same stop gives exactly the same shot');
  assert.equal(a.sh.meter.grade, b.sh.meter.grade);
  assert.ok(Math.hypot(a.sh.pos.x - b.sh.pos.x, a.sh.pos.y - b.sh.pos.y) < 30, `finishes in the same area (${Math.hypot(a.sh.pos.x - b.sh.pos.x, a.sh.pos.y - b.sh.pos.y).toFixed(1)})`);
});

await test('zones: PERFECT on the number; GREAT/GOOD small errors; EARLY short; LATE = overswing (never longer, hooks/slices); POOR big miss', async () => {
  const S = { mode: 'longest', course: 'tropical', holes: 3 };
  const R = {
    perfect: await shoot(S, { pos: 0.81, target: 0.8, dir: 1, aimDir: 0 }),
    perfect2: await shoot(S, { pos: 0.79, target: 0.8, dir: -1, aimDir: 0 }),
    great: await shoot(S, { pos: 0.82, target: 0.8, dir: 1, aimDir: 0 }),
    good: await shoot(S, { pos: 0.845, target: 0.8, dir: 1, aimDir: 0 }),
    early: await shoot(S, { pos: 0.72, target: 0.8, dir: 1, aimDir: 0 }),
    poorShort: await shoot(S, { pos: 0.45, target: 0.8, dir: 1, aimDir: 0 }),
    late: await shoot(S, { pos: 0.87, target: 0.8, dir: 1, aimDir: 0 }),
    overSlice: await shoot(S, { pos: 1.1, target: 0.8, dir: 1, aimDir: 0 }),
    overHook: await shoot(S, { pos: 1.1, target: 0.8, dir: -1, aimDir: 0 }),
  };
  console.log('   ' + Object.entries(R).map(([k, v]) => `${k}: ${v.sh.meter.grade} ${Math.round(v.carry)}yd, side ${Math.round(v.dx)}`).join(' | '));
  const G = (k) => R[k].sh.meter.grade;
  assert.deepEqual([G('perfect'), G('perfect2'), G('great'), G('good'), G('early'), G('poorShort'), G('late'), G('overSlice')], ['perfect', 'perfect', 'great', 'good', 'early', 'poor', 'late', 'poor']);
  assert.equal(R.perfect.sh.meter.pp, true, 'perfect power + pure direction = PERFECT PERFECT');
  assert.ok(Math.abs(R.perfect.carry - R.perfect2.carry) < 10 && Math.abs(R.perfect.dx - R.perfect2.dx) < 7, 'anywhere in the perfect zone = the same shot (± natural variation)');
  assert.ok(Math.abs(R.great.dx - R.perfect.dx) < 13, 'great: close to the line');
  assert.ok(Math.abs(R.good.dx - R.perfect.dx) > Math.abs(R.great.dx - R.perfect.dx) - 6, 'good strays (about) as much or more than great');
  assert.ok(R.early.carry < R.perfect.carry - 12, 'early: short');
  assert.ok(R.poorShort.carry < R.perfect.carry - 50, 'poor (way early): well short');
  for (const k of ['great', 'good', 'late', 'overSlice', 'overHook']) assert.ok(R[k].carry <= R.perfect.carry + 6, `${k}: swinging past the ideal never adds real distance`);
  assert.ok(R.overSlice.carry < R.perfect.carry - 8, 'severe overswing loses distance');
  assert.ok(R.late.dx > R.perfect.dx + 5, 'late: lost accuracy (slice while the needle climbs)');
  assert.ok(R.overSlice.dx > R.perfect.dx + 25 && R.overHook.dx < R.perfect.dx - 25, 'overswing curves (needle direction decides hook vs slice)');
  assert.ok(Math.abs(R.overSlice.dx - R.perfect.dx) > Math.abs(R.late.dx - R.perfect.dx), 'the further past, the bigger the miss');
  assert.ok((R.overSlice.sh.meter.flags || []).includes('overswing') && R.overSlice.sh.meter.flags.includes('poor'), 'flags for OVERSWING / POOR CONTACT feedback');
});

await test('putts: a perfect stop rolls to the aimed spot', async () => {
  const [a] = await room(1, { mode: 'mini', course: 'mini', holes: 3 });
  const h = lastHole(a).hole;
  const { puttPowerFor } = await import('../shared/physics.js');
  // aim at a spot 6 yd away along the first cell and compute the target power like the client does
  const ang = Math.atan2(h.center[1][1] - h.tee.y, h.center[1][0] - h.tee.x);
  const target = puttPowerFor(h, h.tee, ang, 6);
  a.got.length = 0;
  assert.ok((await call(a, 'shot', { club: 'putter', angle: ang, power: target, swing: { pos: target + 0.01, target, dir: 1 } })).ok);
  await sleep(100);
  const sh = a.got.find(([e]) => e === 'shot')[1];
  const d = Math.hypot(sh.pos.x - h.tee.x, sh.pos.y - h.tee.y);
  assert.equal(sh.meter.grade, 'perfect');
  assert.ok(Math.abs(d - 6) < 1.2 || sh.result !== 'rest', `stopped ${d.toFixed(1)} yd away (aimed 6)`);
  a.close();
});

await test('bad meter values are rejected; shot results reach every player', async () => {
  const [a, b] = await room(2, { mode: 'classic', course: 'mountain', holes: 3 });
  assert.equal((await call(a, 'shot', { club: 'iron', angle: 0, power: 0.5, swing: { pos: 'x', target: 0.5 } })).ok, false);
  b.got.length = 0;
  assert.ok((await call(a, 'shot', { club: 'driver', angle: -1.5, power: 0.8, swing: { pos: 0.8, target: 0.8, dir: 1 } })).ok);
  await sleep(120);
  const sh = b.got.find(([e]) => e === 'shot')?.[1];
  assert.ok(sh && sh.path.length > 10 && sh.meter, 'everyone gets the same finished flight after the shot');
  [a, b].forEach((s) => s.close());
});

await test('DIRECTION meter: center keeps the line, LEFT/RIGHT bend it a little, FAR a lot; reported back', async () => {
  const S = { mode: 'longest', course: 'tropical', holes: 3 };
  const sw = (aimDir) => ({ pos: 0.8, target: 0.8, dir: 1, aimDir });
  const R = { c: await shoot3(S, sw(0)), c2: await shoot3(S, sw(-0.08)), sr: await shoot3(S, sw(0.4)), fl: await shoot3(S, sw(-1)), fr: await shoot3(S, sw(0.95)), junk: await shoot(S, sw('abc')) };
  console.log('   ' + Object.entries(R).map(([k, v]) => `${k}: ${v.sh.meter.dir} side ${Math.round(v.dx)}`).join(' | '));
  assert.equal(R.c.sh.meter.dir, 'pure'); assert.equal(R.c2.sh.meter.dir, 'center'); assert.equal(R.sr.sh.meter.dir, 'slight-right'); assert.equal(R.fl.sh.meter.dir, 'far-left');
  assert.ok(Math.abs(R.c.dx - R.c2.dx) < 4, 'centre (but not pure) = only a yard or two off your line');
  assert.ok(R.sr.dx > R.c.dx + 1 && R.sr.dx < R.c.dx + 15, 'slightly right = a small push right');
  assert.ok(R.fl.dx < R.c.dx - 25 && R.fr.dx > R.c.dx + 20, 'far left / far right = a big miss that way');
  assert.equal(R.junk.sh.meter.dir, 'pure', 'junk values are treated as centre, not crashes');
});

await test('WIND physically pushes the ball in flight, scaled by strength (light → extreme)', async () => {
  const S = { mode: 'longest', course: 'desert', holes: 3 };
  const sw = { pos: 0.8, target: 0.8, dir: 1, aimDir: 0 };
  const res = {};
  for (const mph of [0, 5, 12, 20, 28]) res[mph] = await shoot3(S, sw, -Math.PI / 2, 'driver', { x: mph, y: 0 });
  const head = await shoot3(S, sw, -Math.PI / 2, 'driver', { x: 0, y: 20 });
  const tail = await shoot3(S, sw, -Math.PI / 2, 'driver', { x: 0, y: -20 });
  console.log('   crosswind drift: ' + Object.entries(res).map(([k, v]) => `${k}mph → ${Math.round(v.dx)}yd`).join(', ') + ` | 20mph head ${Math.round(head.carry)} / calm ${Math.round(res[0].carry)} / tail ${Math.round(tail.carry)} yd`);
  assert.ok(res[5].dx > res[0].dx + 2 && res[5].dx < 20, 'light: a nudge');
  assert.ok(res[12].dx > 10, 'moderate: noticeable');
  assert.ok(res[20].dx > 15, 'strong: big push');
  assert.ok(res[28].dx > 22 && res[28].dx > res[20].dx, 'extreme: dramatic');
  assert.ok(head.carry < res[0].carry - 15 && tail.carry > res[0].carry + 15, 'into the wind = shorter, downwind = longer');
  // the drift builds up during flight (a curve, not a sideways jump at the end)
  const p = res[20].sh.path, x0 = p[0][0], q = (f) => p[Math.floor((p.length - 1) * f)][0] - x0;
  assert.ok(q(0.25) > 0 && q(0.5) > q(0.25) && q(0.75) > q(0.5), 'drift grows through the flight');
});

await test('WIND is identical for every player: same hole wind + gusts, and the HUD formula matches the server physics', async () => {
  const { windAt } = await import('../shared/physics.js');
  const [a, b, c] = await room(3, { mode: 'classic', course: 'mountain', holes: 3 });
  const hs = [a, b, c].map((s) => lastHole(s));
  assert.ok(hs[0].hole.gust && Math.hypot(hs[0].hole.wind.x, hs[0].hole.wind.y) > 0, 'mountain holes have wind with gusts');
  assert.deepEqual(hs[1].hole.wind, hs[0].hole.wind); assert.deepEqual(hs[2].hole.gust, hs[0].hole.gust);
  b.got.length = 0; c.got.length = 0;
  for (let i = 0; i < 2; i++) { assert.ok((await call(a, 'shot', { club: 'driver', angle: -1.5, power: 0.8, swing: { pos: 0.8, target: 0.8, dir: 1, aimDir: 0 } })).ok); await sleep(260); }
  await sleep(150);
  const sb = b.got.filter(([e]) => e === 'shot').map(([, d]) => d), sc = c.got.filter(([e]) => e === 'shot').map(([, d]) => d);
  assert.equal(sb.length, 2); assert.deepEqual(sb, sc, 'both watchers get the exact same flights');
  for (const sh of sb) {
    const w = windAt(hs[1].hole, (sh.at - hs[1].holeStart) / 1000);
    assert.ok(Math.abs(w.x - sh.wind.x) < 0.02 && Math.abs(w.y - sh.wind.y) < 0.02, 'wind the HUD shows at that moment = wind the server used');
  }
  [a, b, c].forEach((s) => s.close());
});

await test('WIND changes through a round (each hole different) and calm on mini golf', async () => {
  const [a] = await room(1, { mode: 'classic', course: 'city', holes: 3 });
  const seen = [lastHole(a).hole.wind];
  for (let i = 0; i < 2; i++) {
    const h = lastHole(a);
    for (let k = 0; k < 14 && !a.got.some(([e, d]) => e === 'hole:start' && d.holeIdx === h.holeIdx + 1); k++) {
      const b = [...a.got].reverse().find(([e]) => e === 'state')?.[1]?.players?.[0]?.ball;
      const pos = b || h.hole.tee, ang = Math.atan2(h.hole.pin.y - pos.y, h.hole.pin.x - pos.x);
      await call(a, 'shot', { club: 'putter', angle: ang, power: 1 }); await sleep(250);
    }
    const nh = lastHole(a); if (nh.holeIdx === h.holeIdx) break; seen.push(nh.hole.wind);
  }
  a.close();
  assert.ok(seen.length >= 2, 'reached another hole');
  assert.ok(seen.some((w, i) => i && (w.x !== seen[0].x || w.y !== seen[0].y)), 'wind changes between holes');
  const [m] = await room(1, { mode: 'mini', course: 'mini', holes: 3 });
  const mh = lastHole(m).hole; assert.deepEqual([mh.wind.x, mh.wind.y], [0, 0]); m.close();
});

await test('GREEN physics: natural variation but physically sensible (firm > soft, downhill > uphill, hard > soft landing)', async () => {
  const { simulateShot, mulberry32 } = await import('../shared/physics.js');
  const flat = (theme, sl = 0) => ({ theme, w: 2000, h: 2000, base: 'green', shapes: [], slopes: sl ? [{ g: 'rect', x: 0, y: 0, w: 2000, h: 2000, sx: 0, sy: -sl }] : [], trees: [], walls: [], boxes: [], bumpers: [], movers: [], pads: [], portals: [], pin: { x: -99, y: -99 }, wind: { x: 0, y: 0 } });
  const roll = (h, club, power, n = 30, seed = 5) => { const rng = mulberry32(seed); const out = []; for (let i = 0; i < n; i++) { const r = simulateShot(h, { x: 1000, y: 1900 }, { club, angle: -Math.PI / 2, power }, { noError: true, rng }); out.push({ roll: r.landing.y - r.end.y, x: r.end.x, kind: r.events.find((e) => e.green)?.green }); } return out; };
  const avg = (a) => a.reduce((s, v) => s + v.roll, 0) / a.length;
  const soft = roll(flat('tropical'), 'iron', 0.8), firm = roll(flat('desert'), 'iron', 0.8);
  const down = roll(flat('mountain', 3), 'iron', 0.8), up = roll(flat('mountain', -3), 'iron', 0.8);
  const hard = roll(flat('mountain'), 'iron', 1), easy = roll(flat('mountain'), 'iron', 0.45);
  const wedge = roll(flat('mountain'), 'wedge', 0.9), driver = roll(flat('mountain'), 'wood', 0.8);
  console.log(`   avg rollout yd — soft ${avg(soft).toFixed(1)} / firm ${avg(firm).toFixed(1)} · uphill ${avg(up).toFixed(1)} / downhill ${avg(down).toFixed(1)} · soft-hit ${avg(easy).toFixed(1)} / hard-hit ${avg(hard).toFixed(1)} · wedge ${avg(wedge).toFixed(1)} / 3-wood ${avg(driver).toFixed(1)}`);
  assert.ok(avg(firm) > avg(soft) * 1.3, 'firm greens release more');
  assert.ok(avg(down) > avg(up), 'downhill landings run further than uphill');
  assert.ok(avg(hard) > avg(easy), 'hard landings run further than soft ones');
  assert.ok(avg(wedge) < avg(driver), 'wedges check up more than woods');
  const rs = firm.map((o) => o.roll), xs = firm.map((o) => o.x);
  assert.ok(new Set(rs.map((v) => v.toFixed(1))).size > 10, 'identical shots do not all finish in the same place');
  assert.ok(Math.max(...rs) - Math.min(...rs) < avg(firm) * 1.6 + 3, 'variation is subtle, not random chaos');
  assert.ok(Math.max(...xs) - Math.min(...xs) > 0.2, 'occasional small kicks left/right');
  const kinds = new Set([...firm, ...soft, ...wedge].map((o) => o.kind)); assert.ok(kinds.has('check') && kinds.has('release'), 'balls sometimes check up, sometimes release');
});

srv.kill();
console.log(failures ? `\n${failures} swing test(s) failed` : '\nAll swing & privacy tests passed ⛳');
process.exit(failures ? 1 : 0);
