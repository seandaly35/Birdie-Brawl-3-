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

const shoot = async (settings, swing, angle = -Math.PI / 2, club = 'driver') => {
  const [a] = await room(1, settings);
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

await test('one-tap meter is deterministic: same stop → identical shot', async () => {
  const a = await shoot({ mode: 'longest', course: 'desert', holes: 3 }, { pos: 0.71, target: 0.8, dir: 1 });
  const b = await shoot({ mode: 'longest', course: 'desert', holes: 3 }, { pos: 0.71, target: 0.8, dir: 1 });
  assert.deepEqual(a.sh.pos, b.sh.pos);
});

await test('zones: PERFECT hits the aimed distance straight; GOOD close; CONTROLLED short & straight; OVERSWING long with hook/slice', async () => {
  const S = { mode: 'longest', course: 'tropical', holes: 3 };
  const R = {
    perfect: await shoot(S, { pos: 0.84, target: 0.8, dir: 1 }),
    perfect2: await shoot(S, { pos: 0.77, target: 0.8, dir: -1 }),
    good: await shoot(S, { pos: 0.9, target: 0.8, dir: 1 }),
    controlled: await shoot(S, { pos: 0.45, target: 0.8, dir: 1 }),
    overSlice: await shoot(S, { pos: 1.1, target: 0.8, dir: 1 }),
    overHook: await shoot(S, { pos: 1.1, target: 0.8, dir: -1 }),
  };
  console.log('   ' + Object.entries(R).map(([k, v]) => `${k}: ${v.sh.meter.grade} ${Math.round(v.carry)}yd, side ${Math.round(v.dx)}`).join(' | '));
  assert.equal(R.perfect.sh.meter.grade, 'perfect'); assert.equal(R.perfect.sh.meter.perfect, true);
  assert.equal(R.good.sh.meter.grade, 'good'); assert.equal(R.controlled.sh.meter.grade, 'controlled'); assert.equal(R.overSlice.sh.meter.grade, 'overswing');
  assert.ok(Math.abs(R.perfect.carry - R.perfect2.carry) < 0.5 && Math.abs(R.perfect.dx - R.perfect2.dx) < 0.5, 'anywhere in the perfect zone = the same perfect shot');
  assert.ok(Math.abs(R.good.dx - R.perfect.dx) < 8 && R.good.carry > R.perfect.carry, 'good: close to the line, power as stopped');
  assert.ok(R.controlled.carry < R.perfect.carry - 60 && Math.abs(R.controlled.dx - R.perfect.dx) < 8, 'controlled: short but straight');
  assert.ok(R.overSlice.dx > R.perfect.dx + 15 && R.overHook.dx < R.perfect.dx - 15, 'overswing curves (direction of the needle decides hook vs slice)');
  assert.ok(R.overSlice.carry > R.perfect.carry, 'overswing goes long');
  assert.ok(Math.abs(R.overSlice.dx - R.perfect.dx) < 60, 'but a bad swing does not ruin the shot completely');
});

await test('putts: a perfect stop rolls to the aimed spot', async () => {
  const [a] = await room(1, { mode: 'mini', course: 'mini', holes: 3 });
  const h = lastHole(a).hole;
  const { puttPowerFor } = await import('../shared/physics.js');
  // aim at a spot 6 yd away along the first cell and compute the target power like the client does
  const ang = Math.atan2(h.center[1][1] - h.tee.y, h.center[1][0] - h.tee.x);
  const target = puttPowerFor(h, h.tee, ang, 6);
  a.got.length = 0;
  assert.ok((await call(a, 'shot', { club: 'putter', angle: ang, power: target, swing: { pos: target + 0.03, target, dir: 1 } })).ok);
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

srv.kill();
console.log(failures ? `\n${failures} swing test(s) failed` : '\nAll swing & privacy tests passed ⛳');
process.exit(failures ? 1 : 0);
