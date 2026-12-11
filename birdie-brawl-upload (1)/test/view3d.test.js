// Host-controlled Classic 2D / Immersive 3D view: a server-authoritative room setting.
// Run: node test/view3d.test.js
import { spawn } from 'node:child_process';
import { io } from 'socket.io-client';
import assert from 'node:assert/strict';
import { simulateShot, TRAJ } from '../shared/physics.js';
import { botShot } from './bot.js';

let failures = 0;
async function test(name, fn) { const t0 = Date.now(); try { await fn(); console.log(`✅ ${name} (${((Date.now() - t0) / 1000).toFixed(1)}s)`); } catch (e) { failures++; console.log(`❌ ${name}\n   ${e.stack.split('\n').slice(0, 6).join('\n   ')}`); } }
const log = (s) => console.log('   ' + s);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const call = (s, ev, ...d) => new Promise((r) => s.emit(ev, ...d, r));
const UP = -Math.PI / 2;

// ---------------- optional trajectory (physics) ----------------
const lab = { id: 'lab', theme: 'lab', flat: true, w: 600, h: 2000, base: 'fairway', shapes: [], slopes: [], trees: [], walls: [], boxes: [], bumpers: [], movers: [], pads: [], portals: [], scenery: [], tee: { x: 300, y: 1950 }, pin: { x: 300, y: -500 }, wind: { x: 0, y: 0 } };
const fly = (traj, club = 'iron', wind) => {
  const r = simulateShot(wind ? { ...lab, wind } : lab, { x: 300, y: 1900 }, { club, angle: UP, power: 1 }, { noError: true, traj });
  return { carry: 1900 - r.landing.y, total: 1900 - r.end.y, apex: Math.max(...r.path.map((p) => p[2])), landX: r.landing.x - 300 };
};
await test('TRAJECTORY: high flies higher and stops quicker, low flies lower and runs; neither carries further than stock', () => {
  for (const club of ['driver', 'wood', 'iron', 'wedge']) {
    const N = fly('normal', club), H = fly('high', club), L = fly('low', club);
    log(`${club.padEnd(6)} apex L/N/H ${L.apex.toFixed(1)}/${N.apex.toFixed(1)}/${H.apex.toFixed(1)} · roll L/N/H ${(L.total - L.carry).toFixed(1)}/${(N.total - N.carry).toFixed(1)}/${(H.total - H.carry).toFixed(1)} · carry ${L.carry.toFixed(0)}/${N.carry.toFixed(0)}/${H.carry.toFixed(0)}`);
    assert.ok(H.apex > N.apex && N.apex > L.apex, `${club}: apex ordering`);
    assert.ok(H.total - H.carry < N.total - N.carry && L.total - L.carry > N.total - N.carry, `${club}: roll ordering`);
    assert.ok(H.carry <= N.carry + 0.01 && L.carry <= N.carry + 0.01, `${club}: no free distance`);
  }
  const cw = { x: 14, y: 0 }, Nw = fly('normal', 'iron', cw), Lw = fly('low', 'iron', cw);
  log(`14 mph crosswind drift: stock ${Nw.landX.toFixed(1)} yd · low ${Lw.landX.toFixed(1)} yd`);
  assert.ok(Math.abs(Lw.landX) < Math.abs(Nw.landX), 'the low ball is moved less by the wind');
  const P = simulateShot(lab, { x: 300, y: 1900 }, { club: 'putter', angle: UP, power: 0.5 }, { noError: true }), Ph = simulateShot(lab, { x: 300, y: 1900 }, { club: 'putter', angle: UP, power: 0.5 }, { noError: true, traj: 'high' });
  assert.deepEqual(P.end, Ph.end, 'putts ignore the trajectory option');
  const C1 = simulateShot(lab, { x: 300, y: 1900 }, { club: 'chip', angle: UP, power: 0.6 }, { noError: true }), C2 = simulateShot(lab, { x: 300, y: 1900 }, { club: 'chip', angle: UP, power: 0.6 }, { noError: true, traj: 'low' });
  assert.deepEqual(C1.end, C2.end, 'chips ignore it too');
  assert.deepEqual(Object.keys(TRAJ), ['normal', 'high', 'low']);
});

// ---------------- rooms ----------------
const PORT = 3994, URL = `http://localhost:${PORT}`;
const srv = spawn(process.execPath, ['server/index.js'], { env: { ...process.env, PORT, BB_FAST: '1', DATA_DIR: '/tmp/bb-view3d-test' }, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((r) => srv.stdout.on('data', (d) => d.toString().includes('running') && r()));
class Bot {
  constructor(name) {
    this.name = name; this.connect();
  }
  connect() {
    this.s = io(URL, { transports: ['websocket'], forceNew: true }); this.ev = []; this.req = []; this.chats = []; this.shots = [];
    this.s.on('state', (st) => { this.st = st; });
    this.s.on('hole:start', (h) => { this.hole = h.hole; this.ev.push('hole:start'); });
    this.s.on('game:end', () => this.ev.push('game:end'));
    this.s.on('view:request', (r) => this.req.push(r));
    this.s.on('chat', (m) => this.chats.push(m));
    this.s.on('shot', (sh) => this.shots.push(sh));
  }
  get view() { return this.st?.settings?.view; }
  async create(settings) { const r = await call(this.s, 'room:create', { name: this.name, avatar: {}, settings }); this.id = r.you.id; this.token = r.you.token; this.code = r.state.code; this.st ??= r.state; return r; }
  async join(code, token) { const r = await call(this.s, 'room:join', { code, name: this.name, avatar: {}, token }); if (r.ok) { this.id = r.you.id; this.token = r.you.token; this.st ??= r.state; } else console.log('   join failed:', r.error); return r; }
  set(patch) { return call(this.s, 'room:settings', { ...this.st.settings, ...patch }); }
  until(fn, ms = 20000, what = 'condition') { return new Promise((res, rej) => { const t0 = Date.now(); const iv = setInterval(() => { if (fn()) { clearInterval(iv); res(); } else if (Date.now() - t0 > ms) { clearInterval(iv); rej(new Error(`${this.name} timed out waiting for ${what}`)); } }, 20); }); }
  close() { this.s.close(); }
}
async function room(n, settings = { mode: 'classic', course: 'tropical', holes: 1 }) {
  const bots = Array.from({ length: n }, (_, i) => new Bot(`P${i + 1}`));
  await bots[0].create(settings);
  for (const b of bots.slice(1)) assert.ok((await b.join(bots[0].code)).ok);
  await sleep(120);
  return bots;
}

await test('HOST-ONLY: new rooms default to Classic 2D; only the host can pick 3D, and every player receives it', async () => {
  const [h, a, b] = await room(3);
  assert.equal(h.view, '2d'); assert.equal(a.view, '2d');
  const bad = await a.set({ view: '3d' });
  assert.equal(bad.ok, false); assert.match(bad.error, /host/i);
  await sleep(80); assert.equal(h.view, '2d', 'a regular player cannot change it');
  assert.ok((await h.set({ view: '3d' })).ok);
  await h.until(() => [h, a, b].every((x) => x.view === '3d'), 3000, 'everyone sees 3D');
  // other settings changes keep the view; junk values are ignored
  assert.ok((await h.set({ course: 'desert' })).ok); await sleep(60); assert.equal(a.view, '3d');
  assert.ok((await call(h.s, 'room:settings', { mode: 'classic', course: 'desert', holes: 1 })).ok); await sleep(60); assert.equal(a.view, '3d', 'an update without a view keeps the current one');
  assert.ok((await h.set({ view: '4d' })).ok); await sleep(60); assert.equal(b.view, '3d', 'invalid value ignored');
  const bad2 = await call(b.s, 'room:settings', { ...b.st.settings, view: '2d' }); assert.equal(bad2.ok, false);
  await sleep(60); assert.equal(h.view, '3d');
  // the invite preview shows it too
  const info = await (await fetch(`${URL}/api/room/${h.code}`)).json();
  assert.equal(info.settings.view, '3d');
  // created straight into 3D from the home screen settings
  const c = new Bot('C'); await c.create({ mode: 'classic', course: 'tropical', holes: 1, view: '3d' }); await c.until(() => c.view === '3d', 2000, 'created in 3D'); c.close();
  [h, a, b].forEach((x) => x.close());
});

await test('JOIN / RECONNECT / REFRESH: late joiners and reconnecting players get the host\'s view — no way around it', async () => {
  const [h, a] = await room(2);
  assert.ok((await h.set({ view: '3d' })).ok);
  const late = new Bot('Late'); assert.ok((await late.join(h.code)).ok); await late.until(() => late.view === '3d', 2000, 'late joiner 3D');
  // "refresh": drop the socket and come back with the token on a new connection (or another device)
  const tok = a.token; a.close(); await sleep(150);
  const a2 = new Bot('P2'); const r = await a2.join(h.code, tok); assert.ok(r.ok); assert.equal(r.state.settings.view, '3d'); assert.equal(a2.id, a.id, 'same golfer');
  const bad = await a2.set({ view: '2d' }); assert.equal(bad.ok, false, 'still not the host after reconnecting');
  // start the round in 3D; nobody (host included) can change it mid-round
  assert.ok((await call(h.s, 'game:start')).ok);
  await h.until(() => h.ev.includes('hole:start'), 8000, 'hole start');
  await h.until(() => h.st.phase === 'playing', 3000, 'playing'); assert.equal(late.view, '3d');
  const lockH = await h.set({ view: '2d' }); assert.equal(lockH.ok, false, 'locked for the host during the round'); assert.match(lockH.error, /lobby/);
  const lockA = await a2.set({ view: '2d' }); assert.equal(lockA.ok, false);
  const reqMid = await call(late.s, 'view:request', '2d'); assert.equal(reqMid.ok, false, 'no switch requests during a round'); assert.match(reqMid.error, /locked/);
  // reconnect mid-round
  const tl = late.token; late.close(); await sleep(120);
  const late2 = new Bot('Late'); const r2 = await late2.join(h.code, tl); assert.ok(r2.ok); assert.equal(r2.state.settings.view, '3d'); assert.equal(r2.state.phase, 'playing');
  await sleep(100); assert.equal(h.view, '3d');
  [h, a2, late2].forEach((x) => x.close());
});

await test('HOST TRANSFER: when the host leaves, the new host controls the view; the old host returns without it', async () => {
  const [h, a, b] = await room(3);
  assert.ok((await h.set({ view: '3d' })).ok);
  const tok = h.token; h.close();
  await a.until(() => a.st.hostId === a.id, 3000, 'host passes on');
  assert.equal(a.view, '3d', 'the room keeps the view');
  assert.equal((await b.set({ view: '2d' })).ok, false, 'not every player — only the new host');
  assert.ok((await a.set({ view: '2d' })).ok, 'the new host can change it');
  await b.until(() => b.view === '2d', 2000);
  const h2 = new Bot('P1'); assert.ok((await h2.join(h.code, tok)).ok);
  await sleep(100);
  assert.notEqual(h2.st.hostId, h2.id, 'returning player is no longer host');
  assert.equal((await h2.set({ view: '3d' })).ok, false);
  [h2, a, b].forEach((x) => x.close());
});

await test('ASK FOR 2D: a player whose device struggles can ask; only the host decides', async () => {
  const [h, a] = await room(2);
  assert.ok((await h.set({ view: '3d' })).ok);
  assert.ok((await call(a.s, 'view:request', '2d')).ok);
  await h.until(() => h.req.length === 1, 2000, 'host notified');
  assert.equal(h.req[0].name, 'P2');
  assert.equal(a.req.length, 0, 'only the host gets the prompt');
  await sleep(50);
  assert.ok(a.chats.some((m) => m.sys && /Classic 2D/.test(m.text)), 'the room sees the request in chat');
  assert.equal(a.view, '3d', 'a request changes nothing by itself');
  const again = await call(a.s, 'view:request', '2d'); assert.equal(again.ok, false, 'no spamming'); assert.equal(h.req.length, 1);
  const own = await call(h.s, 'view:request', '2d'); assert.equal(own.ok, false, 'the host just picks');
  assert.ok((await h.set({ view: '2d' })).ok);
  await a.until(() => a.view === '2d', 2000);
  [h, a].forEach((x) => x.close());
});

await test('ROUNDS PLAY THE SAME IN BOTH VIEWS: the same shots give identical server results (presentation only)', async () => {
  const results = {};
  for (const view of ['2d', '3d']) {
    const [h, a] = await room(2, { mode: 'mini', course: 'mini', holes: 9 });
    assert.ok((await h.set({ view })).ok);
    await call(h.s, 'debug:exact', true);
    assert.ok((await call(h.s, 'game:start')).ok);
    await h.until(() => h.ev.includes('hole:start'), 8000);
    await h.until(() => Date.now() >= h.st.startAt, 8000);
    const b = h.st.players.find((p) => p.id === h.id).ball;
    const shot = { club: 'putter', angle: Math.atan2(h.hole.pin.y - b.y, h.hole.pin.x - b.x) + 0.05, power: 0.5, swing: { pos: 0.5, target: 0.5, dir: 0, aimDir: 0 }, traj: 'high' };
    const r = await call(h.s, 'shot', shot); assert.ok(r.ok, r.error);
    await h.until(() => h.shots.length, 4000);
    const sh = h.shots[0];
    results[view] = { end: sh.path[sh.path.length - 1], n: sh.path.length, traj: sh.meter?.traj };
    [h, a].forEach((x) => x.close());
    await sleep(100);
  }
  log(`2D end ${results['2d'].end.slice(0, 2).map((v) => v.toFixed(2))} · 3D end ${results['3d'].end.slice(0, 2).map((v) => v.toFixed(2))}`);
  assert.deepEqual(results['2d'], results['3d']);
  assert.equal(results['3d'].traj, 'normal', 'putts never take a trajectory option');
});

await test('3D ROOM, MANY PLAYERS: a 12-player round in 3D starts, plays and finishes with everyone in sync', async () => {
  const bots = await room(12, { mode: 'classic', course: 'desert', holes: 1 });
  assert.ok((await bots[0].set({ view: '3d' })).ok);
  assert.ok((await call(bots[0].s, 'game:start')).ok);
  await bots[0].until(() => bots.every((b) => b.ev.includes('hole:start')), 8000, 'all started');
  // everyone plays a simple bot round
  const play = async (b) => {
    while (!b.ev.includes('game:end')) {
      const st = b.st, me = st?.players.find((p) => p.id === b.id)?.ball;
      if (st?.phase === 'playing' && me && !me.done && Date.now() >= st.startAt && Date.now() >= (me.busyUntil || 0)) await call(b.s, 'shot', botShot(b.hole, { x: me.x, y: me.y }));
      await sleep(40);
    }
  };
  await Promise.race([Promise.all(bots.map(play)), sleep(90000).then(() => { throw new Error('round did not finish'); })]);
  for (const b of bots) { assert.equal(b.view, '3d'); assert.ok(b.shots.length >= 12, 'everyone saw everyone\'s shots'); }
  log(`shots seen per player: ${bots.map((b) => b.shots.length).join(',')}`);
  bots.forEach((b) => b.close());
});

srv.kill();
console.log(failures ? `\n${failures} test(s) failed` : '\nAll 2D/3D view tests passed ⛳');
process.exit(failures ? 1 : 0);
