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
  a.emit('aim', { angle: 1.234, power: 0.77, club: 'driver', timing: 12, loc: 0.3, on: true });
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

await test('meters are deterministic: same timing + location → identical shot', async () => {
  const ends = [];
  for (let k = 0; k < 2; k++) {
    const [a] = await room(1, { mode: 'longest', course: 'desert', holes: 3 });
    a.got.length = 0;
    const r = await call(a, 'shot', { club: 'driver', angle: -Math.PI / 2, power: 0.9, timing: 40, loc: -0.2 });
    assert.ok(r.ok, r.error);
    await sleep(100);
    const sh = a.got.find(([e]) => e === 'shot')[1];
    ends.push(sh.pos); a.close();
  }
  assert.deepEqual(ends[0], ends[1]);
});

await test('perfect swing flies straight; early hooks left, late slices right; bad location sprays; bad timing loses distance', async () => {
  const results = {};
  for (const [name, timing, loc] of [['perfect', 0, 0], ['early', -200, 0], ['late', 200, 0], ['locL', 0, -0.7], ['locR', 0, 0.7]]) {
    const [a] = await room(1, { mode: 'longest', course: 'tropical', holes: 3 });
    const h = lastHole(a).hole;
    a.got.length = 0;
    const r = await call(a, 'shot', { club: 'driver', angle: -Math.PI / 2, power: 0.9, timing, loc });
    assert.ok(r.ok, r.error);
    await sleep(100);
    const sh = a.got.find(([e]) => e === 'shot')[1];
    const land = sh.landing || sh.pos;
    results[name] = { dx: land.x - h.tee.x, carry: h.tee.y - land.y, meter: sh.meter };
    a.close();
  }
  const R = results;
  console.log('   ' + Object.entries(R).map(([k, v]) => `${k}: ${Math.round(v.carry)}yd carry, ${v.dx > 0 ? '+' : ''}${Math.round(v.dx)}yd side`).join(' | '));
  assert.equal(R.perfect.meter.perfect, true);
  // the range has wind, so compare against the perfect shot rather than zero
  assert.ok(R.early.dx < R.perfect.dx - 5, 'early → hook left');
  assert.ok(R.late.dx > R.perfect.dx + 5, 'late → slice right');
  assert.ok(R.early.carry < R.perfect.carry - 20 && R.late.carry < R.perfect.carry - 20, 'poor timing costs distance');
  assert.ok(R.locL.dx < R.perfect.dx - 15 && R.locR.dx > R.perfect.dx + 15, 'poor location = big directional miss');
  assert.ok(Math.abs(R.locL.carry - R.perfect.carry) < 10, 'perfect timing keeps the distance even with a bad location');
  assert.equal(R.early.meter.timing, 'early'); assert.equal(R.locR.meter.loc, 'right');
});

await test('bad meter values are rejected; shot results reach every player', async () => {
  const [a, b] = await room(2, { mode: 'classic', course: 'mountain', holes: 3 });
  assert.equal((await call(a, 'shot', { club: 'iron', angle: 0, power: 0.5, timing: 'x', loc: 0 })).ok, false);
  b.got.length = 0;
  assert.ok((await call(a, 'shot', { club: 'driver', angle: -1.5, power: 0.8, timing: 0, loc: 0 })).ok);
  await sleep(120);
  const sh = b.got.find(([e]) => e === 'shot')?.[1];
  assert.ok(sh && sh.path.length > 10 && sh.meter, 'everyone gets the same finished flight after the shot');
  [a, b].forEach((s) => s.close());
});

srv.kill();
console.log(failures ? `\n${failures} swing test(s) failed` : '\nAll swing & privacy tests passed ⛳');
process.exit(failures ? 1 : 0);
