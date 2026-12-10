// End-to-end multiplayer test: boots the real server, connects several real
// Socket.IO clients (as separate "devices"), and plays full matches in every mode.
import { spawn } from 'node:child_process';
import { io } from 'socket.io-client';
import assert from 'node:assert/strict';
import { botShot, smartShot } from './bot.js';

const PORT = 3999;
const URL = `http://localhost:${PORT}`;
const srv = spawn(process.execPath, ['server/index.js'], { env: { ...process.env, PORT, BB_FAST: '1', DATA_DIR: '/tmp/bb-test-data' }, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((res) => srv.stdout.on('data', (d) => d.toString().includes('running') && res()));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const call = (s, ev, data) => new Promise((res) => s.emit(ev, data, res));

class Bot {
  constructor(name, { smart = false } = {}) {
    this.name = name; this.smart = smart;
    this.s = io(URL, { transports: ['websocket'], forceNew: true });
    this.events = []; this.hole = null; this.pos = null; this.done = false; this.strokes = 0;
    this.s.on('hole:start', (h) => { this.hole = h.hole; this.pos = { ...h.hole.tee }; this.done = false; this.strokes = 0; this.events.push('hole:start'); setTimeout(() => this.play(), 260); });
    this.s.on('shot', (sh) => {
      this.events.push('shot');
      if (sh.pid !== this.id) return;
      this.pos = sh.pos; this.done = sh.done; this.strokes = sh.strokes;
      if (!sh.done) setTimeout(() => this.play(), 40);
    });
    this.s.on('hole:end', (e) => this.events.push('hole:end'));
    this.s.on('game:end', (e) => { this.final = e; this.events.push('game:end'); });
    this.s.on('state', (st) => { this.state = st; });
    this.s.on('chat', (m) => { (this.chat ||= []).push(m); });
    this.s.on('emote', (m) => { (this.emotes ||= []).push(m); });
  }
  async play() {
    if (this.paused || this.done || !this.hole) return;
    const sh = this.smart ? smartShot(this.hole, this.pos, 0, this.strokes === 0) : botShot(this.hole, this.pos);
    const r = await call(this.s, 'shot', sh);
    if (!r.ok && !/finished|moving|starting/.test(r.error)) console.log(this.name, 'shot rejected:', r.error);
    if (!r.ok && /moving|starting/.test(r.error)) setTimeout(() => this.play(), 60);
  }
  async create(settings) { const r = await call(this.s, 'room:create', { name: this.name, avatar: { color: '#ff4757', hat: 'crown', face: 'cool' }, settings }); this.id = r.you.id; this.token = r.you.token; return r; }
  async join(code, token) { const r = await call(this.s, 'room:join', { code, name: this.name, avatar: { color: '#ff4757' }, token }); if (r.ok) { this.id = r.you.id; this.token = r.you.token; } return r; }
  waitFor(ev, ms = 60000) {
    return new Promise((res, rej) => {
      const t0 = Date.now();
      const iv = setInterval(() => {
        if (this.events.includes(ev)) { clearInterval(iv); res(); }
        else if (Date.now() - t0 > ms) { clearInterval(iv); rej(new Error(`${this.name} timed out waiting for ${ev}`)); }
      }, 20);
    });
  }
  close() { this.s.close(); }
}

let failures = 0;
async function test(name, fn) {
  const t0 = Date.now();
  try { await fn(); console.log(`✅ ${name} (${Date.now() - t0}ms)`); }
  catch (e) { failures++; console.log(`❌ ${name}\n   ${e.stack}`); }
}

await test('room creation, invite join, lobby, validation', async () => {
  const a = new Bot('Alex'); const b = new Bot('Alex'); const c = new Bot('Sam');
  const r = await a.create();
  assert.ok(r.ok); assert.match(r.state.code, /^[A-Z2-9]{5}$/);
  const info = await (await fetch(`${URL}/api/room/${r.state.code}`)).json();
  assert.equal(info.ok, true);
  const invite = await fetch(`${URL}/r/${r.state.code}`); assert.equal(invite.status, 200);
  assert.ok((await invite.text()).includes('Birdie Brawl'));
  assert.ok((await b.join(r.state.code.toLowerCase())).ok, 'join is case-insensitive');
  assert.ok((await c.join(r.state.code)).ok);
  await sleep(150);
  const names = a.state.players.map((p) => p.name);
  assert.deepEqual(names, ['Alex', 'Alex 2', 'Sam']);
  const colors = new Set(a.state.players.map((p) => p.avatar.color)); assert.equal(colors.size, 3, 'unique ball colours');
  assert.equal((await b.join('ZZZZZ')).ok, false, 'bad code rejected');
  assert.equal((await call(b.s, 'game:start')).ok, false, 'non-host cannot start');
  assert.equal((await call(b.s, 'room:settings', { mode: 'battle' })).ok, false, 'non-host cannot change settings');
  assert.equal((await call(a.s, 'shot', { club: 'driver', angle: 0, power: 1 })).ok, false, 'no shots in lobby');
  await call(b.s, 'chat', 'nice <b>hat</b>'); await call(c.s, 'emote', '🔥'); await call(c.s, 'emote', 'not-an-emote');
  await sleep(150);
  assert.ok(a.chat.some((m) => m.text === 'nice bhat/b'), 'chat sanitized and delivered');
  assert.equal(a.emotes.length, 1, 'emote delivered, bad emote ignored');
  // full room
  const extra = []; for (let i = 0; i < 17; i++) { const x = new Bot('P' + i); extra.push(x); assert.ok((await x.join(r.state.code)).ok); }
  const ninth = new Bot('TwentyOne'); const full = await ninth.join(r.state.code); assert.equal(full.ok, false, '21st player rejected'); assert.match(full.error, /20 players max/);
  [a, b, c, ninth, ...extra].forEach((x) => x.close());
});

for (const [mode, course, holes, n] of [['classic', 'tropical', 3, 4], ['battle', 'city', 3, 3], ['ctp', 'mountain', 3, 5], ['longest', 'desert', 3, 3], ['mini', 'mini', 3, 3], ['classic', 'fantasy', 3, 2]]) {
  await test(`full ${mode} match on ${course} with ${n} players`, async () => {
    const bots = Array.from({ length: n }, (_, i) => new Bot(`${mode}${i}`, { smart: mode === 'mini' || course === 'fantasy' }));
    const r = await bots[0].create({ mode, course, holes });
    for (const b of bots.slice(1)) assert.ok((await b.join(r.state.code)).ok);
    await sleep(80);
    assert.deepEqual({ mode: bots[0].state.settings.mode, course: bots[0].state.settings.course, holes: bots[0].state.settings.holes }, { mode, course, holes });
    assert.ok((await call(bots[0].s, 'game:start')).ok);
    await Promise.all(bots.map((b) => b.waitFor('game:end', 120000)));
    const f = bots[0].final;
    assert.equal(f.standings.length, n);
    assert.equal(bots.filter((b) => b.events.filter((e) => e === 'hole:end').length === holes).length, n, 'every client saw every hole end');
    // every client agrees on the result
    for (const b of bots) assert.deepEqual(b.final.standings, f.standings);
    // server-authoritative scores: totals equal the sum of per-hole scores
    for (const p of f.players) {
      if (mode === 'classic' || mode === 'mini') assert.equal(p.total, p.scores.reduce((a, x) => a + x, 0));
      if (mode === 'longest') assert.equal(p.best, Math.max(...p.scores));
    }
    console.log(`   winner: ${f.standings[0].name}  ` + f.standings.map((s) => `${s.name}:${mode === 'classic' || mode === 'mini' ? s.total : mode === 'longest' ? s.best + 'yd' : s.points + 'pts'}`).join(' ') + (f.awards.length ? `  awards: ${f.awards.map((a) => a.title).join(', ')}` : ''));
    // rematch flow
    assert.ok((await call(bots[0].s, 'game:lobby')).ok);
    await sleep(80);
    assert.equal(bots[1].state.phase, 'lobby');
    bots.forEach((b) => b.close());
  });
}

await test('disconnect does not stall the hole; reconnect restores the player', async () => {
  const a = new Bot('Host'), b = new Bot('Flaky'), c = new Bot('Steady');
  const r = await a.create({ mode: 'classic', course: 'desert', holes: 3 });
  await b.join(r.state.code); await c.join(r.state.code);
  b.paused = true; // Flaky never shoots, then drops
  await call(a.s, 'game:start');
  await sleep(400);
  const token = b.token, oldId = b.id;
  b.close();
  await a.waitFor('hole:end', 30000); // hole ends without Flaky
  // Flaky comes back on a "new device" with the saved token
  const b2 = new Bot('Flaky');
  const rr = await b2.join(r.state.code, token);
  assert.ok(rr.ok); assert.equal(b2.id, oldId, 'same player identity after reconnect');
  assert.ok(rr.state.players.find((p) => p.id === oldId).connected);
  await Promise.all([a, c, b2].map((x) => x.waitFor('game:end', 60000)));
  const fl = a.final.players.find((p) => p.id === oldId);
  assert.equal(fl.holeData[0].dnf, true, 'missed hole scored as pickup');
  [a, c, b2].forEach((x) => x.close());
});

await test('late joiner mid-match and host hand-off', async () => {
  const a = new Bot('Host'), b = new Bot('Guest');
  const r = await a.create({ mode: 'battle', course: 'tropical', holes: 3 });
  await b.join(r.state.code);
  await call(a.s, 'game:start');
  await a.waitFor('hole:end', 30000);
  const late = new Bot('Late');
  assert.ok((await late.join(r.state.code)).ok);
  a.close(); // host leaves mid-game
  await sleep(200);
  assert.equal(b.state.hostId, b.id, 'host passes to next connected player');
  await Promise.all([b, late].map((x) => x.waitFor('game:end', 60000)));
  assert.equal(b.final.standings.length, 3);
  [b, late].forEach((x) => x.close());
});

srv.kill();
console.log(failures ? `\n${failures} test(s) failed` : '\nAll multiplayer tests passed 🎉');
process.exit(failures ? 1 : 0);
