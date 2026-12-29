// Tournament Mode: persistent multi-round tournaments, the automatic cut, the multi-round
// leaderboard, rejoining, host leaving, server restarts, playoffs — unit and full socket runs.
// Run: node test/tour-mode.test.js
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { io } from 'socket.io-client';
import assert from 'node:assert/strict';
import { botShot } from './bot.js';

const DATA = '/tmp/bb-tour-test';
fs.rmSync(DATA, { recursive: true, force: true });
process.env.DATA_DIR = `${DATA}/unit`;
const { tours, leaderboard, publicView, stablefordPoints, parsOf } = await import('../server/tournaments.js');
const { getHole } = await import('../shared/courses.js');

let failures = 0;
async function test(name, fn) { const t0 = Date.now(); try { await fn(); console.log(`✅ ${name} (${Date.now() - t0}ms)`); } catch (e) { failures++; console.log(`❌ ${name}\n   ${e.stack.split('\n').slice(0, 5).join('\n   ')}`); } }
const rnd = (() => { let s = 7; return () => ((s = Math.imul(s ^ (s >>> 15), 2246822507) + 0x9e3779b9 >>> 0) / 4294967296); })();
const playRound = (T, pid, fn) => { for (let i = 0; i < T.holes; i++) assert.equal(tours.recordHole(T, pid, i, fn(i)), null); };

// ======================================================================= unit: the service
await test('create: settings validated, host entered, unique 6-char code, keys never exposed', () => {
  const { T, hostKey, entry } = tours.create({ name: 'Unit Open', course: 'r_pinehurst', rounds: 9, holes: 5, field: 3000, cut: { on: true, rule: 'bogus' } }, { name: 'Hosty', color: '#ff0000' });
  assert.match(T.id, /^[A-Z0-9]{6}$/);
  assert.equal(T.rounds, 4, 'invalid rounds → 4 (default)'); assert.equal(T.holes, 18); assert.equal(T.field, 100); assert.equal(T.cut.rule, 'half');
  assert.ok(entry.ok && entry.pin.length === 4 && entry.key.length === 32);
  assert.ok(tours.isHost(T, hostKey) && !tours.isHost(T, 'nope'));
  const pub = JSON.stringify(publicView(T));
  assert.ok(!pub.includes(hostKey) && !pub.includes(entry.key) && !pub.includes(T.hostKey) && !pub.includes(T.players[0].key) && !pub.includes(T.players[0].pin), 'no keys, hashes or PINs in the public view');
  assert.equal(publicView(T).leaderboard.length, 1);
});

await test('entries: no duplicate names, field limit, closed after round 1; PIN rejoin with lockout', () => {
  const { T } = tours.create({ name: 'Entry Test', course: 'championship', rounds: 2, holes: 9, field: 3 }, null);
  const a = tours.register(T, { name: 'Ann' });
  assert.ok(a.ok);
  assert.match(tours.register(T, { name: 'ann' }).error, /already entered/);
  assert.ok(tours.register(T, { name: 'Bob' }).ok && tours.register(T, { name: 'Cy' }).ok);
  assert.match(tours.register(T, { name: 'Dee' }).error, /full/);
  assert.equal(tours.auth(T, { key: a.key }).player.name, 'Ann');
  assert.match(tours.auth(T, { name: 'Ann', pin: '0000' === a.pin ? '1111' : '0000' }).error, /Wrong PIN/);
  const re = tours.auth(T, { name: 'ANN', pin: a.pin });
  assert.equal(re.player.name, 'Ann'); assert.ok(re.key && re.key !== a.key, 'new device key issued');
  assert.equal(tours.auth(T, { key: a.key }).player, undefined, 'old device key signed out');
  const bad = a.pin === '9999' ? '9998' : '9999';
  for (let i = 0; i < 6; i++) tours.auth(T, { name: 'Bob', pin: bad });
  const bob = T.players.find((p) => p.name === 'Bob');
  assert.match(tours.auth(T, { name: 'Bob', pin: bad }).error, /Too many/);
  assert.ok(bob.tries.length >= 6);
});

await test('scores: a hole can never be replayed; strokes clamped; leaderboard sorted lowest first with T-positions', () => {
  const { T } = tours.create({ name: 'Board', course: 'championship', rounds: 2, holes: 9, cut: { on: false } }, null);
  const ids = ['A', 'B', 'C', 'D'].map((n) => tours.register(T, { name: n }).player.id);
  const pars = parsOf(T);
  assert.equal(tours.recordHole(T, ids[0], 0, pars[0] - 1), null);
  assert.equal(tours.recordHole(T, ids[0], 0, 1), 'Already recorded.');
  assert.equal(tours.recordHole(T, ids[1], 0, 99), null);
  assert.equal(T.players[1].rounds[0][0], pars[0] + 5, 'clamped to a pick-up');
  assert.equal(tours.recordHole(T, ids[2], 0, pars[0] - 1), null);
  let lb = leaderboard(T);
  assert.deepEqual(lb.slice(0, 2).map((r) => r.posLabel), ['T1', 'T1']);
  assert.equal(lb[0].roundStatus, 'Thru 1');
  assert.equal(lb.find((r) => r.name === 'B').behind, 6);
  assert.equal(lb.find((r) => r.name === 'D').posLabel, '—', 'not started → no position');
  assert.equal(lb[lb.length - 1].name, 'D', 'players who have not started go last');
});

await test('full 4-round, 18-hole event, 72 players: nobody cut after R1, 36-hole Top 65 and ties cut after R2, only made-cut players play R3/R4', () => {
  const { T } = tours.create({ name: 'Big Field Open', course: 'r_augusta', rounds: 4, holes: 18, field: 100, cut: { on: true, rule: 'top65', ties: true }, tie: 'countback' }, null);
  const pars = parsOf(T);
  const ids = Array.from({ length: 72 }, (_, i) => tours.register(T, { name: `P${i + 1}` }).player.id);
  const skill = new Map(ids.map((id, i) => [id, i % 7]));
  const sc = (id) => (h) => pars[h] + Math.floor(rnd() * 3) - 1 + (skill.get(id) > 4 && rnd() < 0.3 ? 1 : 0);
  for (const id of ids) playRound(T, id, sc(id));
  assert.equal(T.round, 2, 'round 2 opened automatically');
  assert.equal(T.cutInfo, null, 'no cut after round 1');
  assert.ok(T.players.every((p) => p.status === 'active'), 'nobody eliminated after round 1');
  assert.equal(leaderboard(T).filter((r) => r.cut).length, 0);
  for (const id of ids) assert.equal(tours.pending(T, T.players.find((p) => p.id === id)).length, 18, 'everyone has round 2 to play');
  for (const id of ids) playRound(T, id, sc(id));
  assert.equal(T.round, 3, 'round 3 opened'); assert.ok(T.cutInfo.applied); assert.equal(T.cutInfo.after, 2);
  const made = T.players.filter((p) => p.status === 'active'), cut = T.players.filter((p) => p.status === 'cut');
  assert.ok(made.length >= 65, `top 65 and ties (${made.length})`); assert.equal(made.length + cut.length, 72);
  const tp36 = (p) => [0, 1].reduce((t, r) => t + p.rounds[r].reduce((a, s, i) => a + s - pars[i], 0), 0);
  const worstMade = Math.max(...made.map(tp36)), bestCut = Math.min(...cut.map(tp36));
  assert.ok(bestCut > worstMade, `cut on the cumulative 36-hole score (${worstMade} vs ${bestCut})`);
  assert.equal(T.cutInfo.line, worstMade);
  const ranked = T.players.map(tp36).sort((a, b) => a - b);
  assert.equal(worstMade, ranked[64], 'line = 65th place after 36 holes; ties at the line all advance');
  assert.ok(made.filter((p) => tp36(p) === worstMade).length >= 1);
  for (const p of cut) { assert.equal(tours.recordHole(T, p.id, 0, 4), 'Not an active player.'); assert.deepEqual(tours.pending(T, p), []); assert.match(p.cutPos, /^T?\d+$/); }
  const lb = leaderboard(T);
  assert.ok(lb.filter((r) => r.cut === 'MISSED CUT').length === cut.length && lb.filter((r) => r.cut === 'CUT MADE').length === made.length);
  assert.ok(lb.findIndex((r) => r.status === 'cut') > lb.findIndex((r) => r.status === 'active' && r.cut === 'CUT MADE'), 'cut players listed below the field');
  for (let r = 3; r <= 4; r++) { assert.equal(T.round, r); for (const p of made) playRound(T, p.id, sc(p.id)); }
  assert.equal(T.status, 'complete'); assert.ok(T.winners.length >= 1);
  const fin = leaderboard(T);
  assert.equal(fin[0].pos, 1); assert.ok(fin[0].winner);
  const best = Math.min(...made.map((p) => p.rounds.flat().reduce((a, s, i) => a + s - pars[i % 18], 0)));
  assert.equal(fin[0].toPar, best, 'champion = lowest 72-hole total');
  assert.ok(fin.filter((r) => r.status === 'active').every((r) => r.rounds.every((x) => x && x.done)), 'made-cut players have four rounds');
  assert.ok(fin.filter((r) => r.status === 'cut').every((r) => r.rounds[0]?.done && r.rounds[1]?.done && !r.rounds[2] && !r.rounds[3] && r.cutPos), 'cut players keep R1 + R2 and their 36-hole position');
  for (let i = 1; i < made.length; i++) assert.ok(fin[i].toPar >= fin[i - 1].toPar || fin[i - 1].winner, 'sorted lowest first');
});

await test('cut options after round 2: Top 50%, custom N without ties, Top 50; cumulative scores decide; 2-round events have no cut', () => {
  // r1/r2: strokes over par on hole 1 in each round
  const mk = (cut, r1, r2, rounds = 3) => {
    const { T } = tours.create({ name: 'Cut', course: 'championship', rounds, holes: 9, cut }, null);
    const pars = parsOf(T);
    const ids = r1.map((_, i) => tours.register(T, { name: `C${i}` }).player.id);
    ids.forEach((id, i) => playRound(T, id, (h) => pars[h] + (h === 0 ? r1[i] : 0)));
    assert.equal(T.cutInfo, null); assert.ok(T.players.every((p) => p.status === 'active'), 'nobody cut after round 1');
    ids.forEach((id, i) => playRound(T, id, (h) => pars[h] + (h === 0 ? r2[i] : 0)));
    return T;
  };
  const act = (T) => T.players.filter((p) => p.status === 'active').map((p) => p.name);
  let T = mk({ on: true, rule: 'half' }, [0, 0, 1, 1, 2, 3], [0, 1, 0, 0, 1, 3]);
  assert.deepEqual(act(T), ['C0', 'C1', 'C2', 'C3'], 'top 3 of 6 on 36 holes + ties at the line (+1 x3)');
  T = mk({ on: true, rule: 'custom', n: 3, ties: false }, [0, 0, 1, 1, 2, 3], [0, 1, 0, 0, 1, 3]);
  assert.equal(act(T).length, 3, 'exactly 3 with ties off (countback)');
  T = mk({ on: true, rule: 'custom', n: 1, ties: true }, [0, 4], [5, 0]);
  assert.deepEqual(act(T), ['C1'], 'R1 leader who collapses in R2 misses: combined score counts');
  T = mk({ on: true, rule: 'top50' }, [0, 1, 2, 3, 4, 5, 6, 7], [0, 0, 0, 0, 0, 0, 0, 0]);
  assert.equal(T.players.filter((p) => p.status === 'cut').length, 0, 'top 50 with 8 players: all through');
  T = mk({ on: false, rule: 'half' }, [0, 5, 6, 7], [0, 0, 0, 0]);
  assert.equal(T.players.filter((p) => p.status === 'cut').length, 0, 'no cut'); assert.equal(T.cutInfo, null);
  const two = tours.create({ name: 'Two', course: 'championship', rounds: 2, holes: 9, cut: { on: true } }, null).T;
  assert.equal(two.cut.on, false, 'a 2-round event has nothing to cut for');
});

await test('ties for first: sudden-death playoff, countback and shared titles', () => {
  const run = (tie) => {
    const { T } = tours.create({ name: 'Tie', course: 'championship', rounds: 2, holes: 9, cut: { on: false }, tie }, null);
    const pars = parsOf(T);
    const [a, b, c] = ['X', 'Y', 'Z'].map((n) => tours.register(T, { name: n }).player.id);
    for (let r = 0; r < 2; r++) {
      playRound(T, a, (h) => pars[h] + (r === 1 && h === 8 ? -1 : 0) + (r === 1 && h === 0 ? 1 : 0)); // even, birdie the last
      playRound(T, b, (h) => pars[h]); // even
      playRound(T, c, (h) => pars[h] + 1);
    }
    return { T, a, b, c };
  };
  let { T, a, b } = run('playoff');
  assert.equal(T.status, 'playoff'); assert.deepEqual(T.playoff.alive.sort(), [a, b].sort());
  const h1 = tours.startPlayoffHole(T); assert.equal(h1, 8, 'playoff starts on the last hole');
  assert.equal(tours.recordHole(T, a, h1, 4, { playoff: true }), null); assert.equal(tours.recordHole(T, b, h1, 4, { playoff: true }), null);
  assert.equal(T.status, 'playoff', 'halved — still tied');
  const h2 = tours.startPlayoffHole(T); assert.equal(h2, 0, 'then back to the 1st');
  tours.recordHole(T, a, h2, 3, { playoff: true }); tours.recordHole(T, b, h2, 4, { playoff: true });
  assert.equal(T.status, 'complete'); assert.deepEqual(T.winners, [a]);
  assert.equal(leaderboard(T)[0].id, a); assert.equal(leaderboard(T)[1].posLabel, '2');
  ({ T, a, b } = run('countback'));
  assert.equal(T.status, 'complete'); assert.deepEqual(T.winners, [a], 'better last round wins on countback');
  ({ T, a, b } = run('share'));
  assert.deepEqual(T.winners.sort(), [a, b].sort()); assert.match(T.resultText, /share/);
  ({ T, a, b } = run('playoff'));
  assert.equal(tours.resolveTie(T, 'share'), null); assert.equal(T.winners.length, 2, 'host can settle a playoff');
});

await test('host tools: close round (pick-ups / WD), restart reinstates everyone, reinstate, remove; stableford', () => {
  const { T } = tours.create({ name: 'Host', course: 'championship', rounds: 3, holes: 9, cut: { on: true, rule: 'custom', n: 1, ties: false } }, null);
  const pars = parsOf(T);
  const [a, b, c] = ['H1', 'H2', 'H3'].map((n) => tours.register(T, { name: n }).player.id);
  playRound(T, a, (h) => pars[h]);
  tours.recordHole(T, b, 0, pars[0] + 2);
  assert.equal(tours.closeRound(T), null);
  assert.equal(T.players.find((p) => p.id === c).status, 'wd', 'never teed off → WD');
  assert.equal(T.players.find((p) => p.id === b).rounds[0][1], pars[1] + 5, 'missing hole → pick-up');
  assert.equal(T.round, 2); assert.equal(T.players.find((p) => p.id === b).status, 'active', 'no cut after round 1');
  // pause between rounds: nothing happens until players come back; then the host closes round 2
  playRound(T, a, (h) => pars[h]);
  assert.equal(T.round, 2, 'round 2 waits for b');
  assert.equal(tours.closeRound(T), null);
  assert.equal(T.round, 3); assert.equal(T.players.find((p) => p.id === b).status, 'cut', 'cut after round 2');
  assert.equal(tours.reinstate(T, b), null); assert.equal(T.players.find((p) => p.id === b).status, 'active');
  tours.restart(T);
  assert.equal(T.round, 1); assert.ok(T.players.every((p) => p.status === 'active' && p.rounds.every((r) => r.every((x) => x == null))));
  assert.equal(tours.removePlayer(T, c), null); assert.equal(T.players.length, 2);
  // stableford: more points is better
  const S = tours.create({ name: 'Points', course: 'championship', rounds: 2, holes: 9, format: 'stableford', cut: { on: false } }, null).T;
  const sp = parsOf(S);
  const [x, y] = ['S1', 'S2'].map((n) => tours.register(S, { name: n }).player.id);
  playRound(S, x, (h) => sp[h] - 1); playRound(S, y, (h) => sp[h] + 1);
  const lb = leaderboard(S);
  assert.equal(lb[0].id, x); assert.equal(lb[0].pts, 27); assert.equal(lb[1].pts, 9);
  assert.equal(stablefordPoints(3, 4), 3); assert.equal(stablefordPoints(9, 4), 0);
});

await test('persistence: every change is written to disk atomically and reloads in a fresh process', async () => {
  const { T } = tours.create({ name: 'Disk Open', course: 'r_oakmont', rounds: 2, holes: 9 }, { name: 'Saver' });
  tours.recordHole(T, T.players[0].id, 3, 4);
  tours.flush();
  const file = `${DATA}/unit/tournaments.json`;
  assert.ok(fs.existsSync(file) && !fs.readdirSync(`${DATA}/unit`).some((f) => f.endsWith('.tmp')), 'written, no temp file left');
  const out = await new Promise((res) => {
    const p = spawn(process.execPath, ['--input-type=module', '-e', `import { tours } from '${process.cwd()}/server/tournaments.js'; const T = tours.get('${T.id}'); console.log(JSON.stringify({ n: T.name, s: T.players[0].rounds[0][3] })); process.exit(0);`], { env: { ...process.env, DATA_DIR: `${DATA}/unit` } });
    let s = ''; p.stdout.on('data', (d) => (s += d)); p.on('exit', () => res(s));
  });
  assert.deepEqual(JSON.parse(out), { n: 'Disk Open', s: 4 });
});

// ======================================================================= sockets: real sessions
const PORT = 3990, URL = `http://localhost:${PORT}`;
let srv = null;
const startServer = () => new Promise((res) => {
  srv = spawn(process.execPath, ['server/index.js'], { env: { ...process.env, PORT, BB_FAST: '1', DATA_DIR: `${DATA}/srv` }, stdio: ['ignore', 'pipe', 'inherit'] });
  srv.stdout.on('data', (d) => d.toString().includes('running') && res());
});
const stopServer = () => new Promise((res) => { srv.once('exit', res); srv.kill('SIGTERM'); });
await startServer();
const call = (s, ev, d) => new Promise((r) => s.emit(ev, d, r));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 60_000, what = 'condition') { const t0 = Date.now(); while (!(await fn())) { if (Date.now() - t0 > ms) throw new Error(`timed out waiting for ${what}`); await wait(50); } }

class Golfer {
  constructor(name) {
    this.name = name; this.events = []; this.updates = 0; this.ends = 0; this.connect();
  }
  connect() {
    this.s = io(URL, { transports: ['websocket'], forceNew: true });
    this.s.on('hole:start', (h) => { this.hole = h.hole; this.pos = { ...h.hole.tee }; this.done = false; this.holeIdx = h.holeIdx; setTimeout(() => this.play(), 60); });
    this.s.on('state', (st) => { this.state = st; });
    this.s.on('shot', (sh) => { if (sh.pid !== this.pid) return; this.pos = sh.pos; this.done = sh.done; if (!sh.done) setTimeout(() => this.play(), 20); });
    this.s.on('game:end', (e) => { this.ends++; this.final = e; });
    this.s.on('tour:update', (v) => { this.view = v; this.updates++; });
    this.s.on('tour:event', (e) => this.events.push(...e.events.map((x) => x.type)));
  }
  async play() {
    if (this.done || !this.hole || this.idle) return;
    const me = this.state?.players?.find((p) => p.id === this.pid);
    if (me && !me.ball) return; // watching this hole
    const r = await call(this.s, 'shot', botShot(this.hole, this.pos));
    if (!r.ok && /moving|starting/.test(r.error)) setTimeout(() => this.play(), 40);
  }
  async enter(id) { const r = await call(this.s, 'tour:enter', { id, name: this.name, color: '#22aaff' }); assert.ok(r.ok, r.error); this.key = r.key; this.pin = r.pin; this.tpid = r.me.pid; return r; }
  async session(id, room) { const r = await call(this.s, 'tour:play', { id, key: this.key, avatar: { color: '#22aaff' }, room }); if (r.ok) { this.pid = r.you.id; this.room = r.state.code; this.state = r.state; } return r; }
  close() { this.s.close(); }
}
const viewOf = async (g, id) => (await call(g.s, 'tour:view', { id, key: g.key })).view;

let TID = null, HOSTKEY = null, host = null, golfers = [], made = [], cut = [];
await test('sockets: host creates a 4-round tournament (9-hole rounds), 4 players enter via the code, no double entry', async () => {
  host = new Golfer('Captain');
  const r = await call(host.s, 'tour:create', { settings: { name: 'Socket Masters', course: 'r_harbourtown', rounds: 4, holes: 9, field: 10, cut: { on: true, rule: 'half', ties: false }, tie: 'countback' }, name: 'Captain', color: '#ff0000' });
  assert.ok(r.ok, r.error);
  TID = r.id; HOSTKEY = r.hostKey; host.key = r.key; host.hostKey = r.hostKey; host.pin = r.pin; host.tpid = r.me.pid;
  golfers = [host, new Golfer('Birdie'), new Golfer('Bogey'), new Golfer('Eagle')];
  for (const g of golfers.slice(1)) await g.enter(TID);
  const again = await call(golfers[1].s, 'tour:enter', { id: TID, name: 'Birdie', key: golfers[1].key });
  assert.ok(again.ok && again.already, 'same device: no second entry');
  const dupe = await call(new Golfer('x').s, 'tour:enter', { id: TID, name: 'BIRDIE' });
  assert.equal(dupe.ok, false);
  const v = await viewOf(host, TID);
  assert.equal(v.entrants, 4); assert.equal(v.rounds, 4); assert.equal(v.status, 'open');
  const api = await (await fetch(`${URL}/api/tour/${TID}`)).json();
  assert.equal(api.name, 'Socket Masters');
  const room = await call(golfers[1].s, 'room:join', { code: 'ZZZZZ', name: 'n' });
  assert.equal(room.ok, false);
});

const everyone = () => [...golfers, ...made, ...cut];
async function startRoom(g) { // the session room's host presses Tee off
  await wait(200);
  const h = everyone().find((x) => x.pid && x.pid === g.state?.hostId && x.s.connected) || g;
  await call(h.s, 'debug:limit', 8000);
  return call(h.s, 'game:start');
}
async function playSession(gs, label) {
  const first = await gs[0].session(TID);
  assert.ok(first.ok, `${label}: ${first.error}`);
  for (const g of gs.slice(1)) { const r = await g.session(TID, first.state.code); assert.ok(r.ok, `${label}: ${g.name} ${r.error}`); assert.equal(r.state.code, first.state.code, 'same session room'); }
  const ends = gs.map((g) => g.ends);
  const st = await startRoom(gs[0]);
  assert.ok(st.ok, `${label} start: ${st.error}`);
  await until(() => gs.every((g, i) => g.ends > ends[i]), 240_000, `${label} session end`);
}

await test('round 1: one shared session saves every hole; NO cut after round 1 and round 2 opens for everyone', async () => {
  await playSession(golfers, 'R1');
  const v = await viewOf(host, TID);
  assert.equal(v.round, 2, 'round 2 is open'); assert.equal(v.cutInfo, null, 'no cut yet');
  assert.equal(v.leaderboard.filter((r) => r.status === 'active').length, 4, 'all four players still in');
  assert.ok(v.leaderboard.every((r) => r.rounds[0]?.done && r.rounds[0].thru === 9), 'everyone has a full round 1 card');
  assert.ok(golfers.some((g) => g.events.includes('roundStart')) && !golfers.some((g) => g.events.includes('cut')), 'round announcement, no cut announcement');
  assert.ok(golfers[2].updates > 5, 'leaderboard pushed live during play');
  assert.ok(golfers[0].final?.tour?.leaderboard?.length === 4, 'session ends on the tournament leaderboard');
});

await test('pause & resume between rounds, then round 2: everyone plays, the 36-hole cut (Top 50%) runs and round 3 opens', async () => {
  // pause: everybody goes away, the tournament just waits
  for (const g of golfers) g.close();
  await wait(800);
  let v = (await call(new Golfer('watcher').s, 'tour:view', { id: TID })).view;
  assert.equal(v.round, 2); assert.equal(v.status, 'playing');
  for (const g of golfers) { g.connect(); g.pid = null; }
  await wait(400);
  for (const g of golfers) { const me = (await call(g.s, 'tour:view', { id: TID, key: g.key })).me; assert.equal(me.pending.length, 9, `${g.name} resumes with round 2 to play`); }
  await playSession(golfers, 'R2');
  v = await viewOf(host, TID);
  assert.equal(v.round, 3, 'round 3 is open'); assert.ok(v.cutInfo?.applied && v.cutInfo.after === 2, 'cut applied after round 2');
  assert.ok(v.leaderboard.every((r) => r.rounds[0]?.done && r.rounds[1]?.done), 'everyone completed rounds 1 and 2');
  const act = v.leaderboard.filter((r) => r.status === 'active'), out = v.leaderboard.filter((r) => r.status === 'cut');
  assert.equal(act.length, 2, 'Top 50% of 4 = 2 (ties off)'); assert.equal(out.length, 2);
  assert.ok(Math.max(...act.map((r) => r.toPar)) <= Math.min(...out.map((r) => r.toPar)), 'cut on the cumulative 36-hole score');
  assert.ok(out.every((r) => r.cut === 'MISSED CUT' && r.cutPos), 'missed-cut players keep their 36-hole position');
  assert.ok(golfers.some((g) => g.events.includes('cut')), 'cut announcement pushed');
});

await test('cut players cannot play on; made players continue; host disconnects and the event carries on', async () => {
  const v = await viewOf(host, TID);
  made = golfers.filter((g) => v.leaderboard.find((r) => r.id === g.tpid).status === 'active');
  cut = golfers.filter((g) => !made.includes(g));
  for (const g of cut) { const r = await g.session(TID); assert.equal(r.ok, false); assert.match(r.error, /missed the cut/); }
  // the host leaves for good (whether or not they made the cut)
  host.close();
  const players = made.filter((g) => g !== host);
  if (made.includes(host)) { // the host made it: they come back on a new device with name + PIN
    const nh = new Golfer('Captain');
    const re = await call(nh.s, 'tour:rejoin', { id: TID, name: 'captain', pin: host.pin });
    assert.ok(re.ok, re.error); assert.ok(re.host, 'host powers follow the host player');
    nh.key = re.key; nh.tpid = re.me.pid; nh.pin = host.pin;
    golfers[0] = nh; made[made.indexOf(host)] = nh; host = nh;
    players.push(nh);
  }
  assert.ok(players.length >= 1);
  // round 2: the first player plays a few holes, drops out, and rejoins on another device with the PIN
  const g = players[0];
  const r = await g.session(TID);
  assert.ok(r.ok, r.error);
  for (const o of players.slice(1)) assert.ok((await o.session(TID, r.state.code)).ok);
  assert.ok((await startRoom(g)).ok);
  await until(async () => ((await viewOf(players[players.length - 1], TID)).leaderboard.find((x) => x.id === g.tpid).rounds[2]?.thru || 0) >= 3, 120_000, 'three holes saved');
  g.idle = true; g.close();
  await until(async () => (await (await fetch(`${URL}/api/room/${r.state.code}`)).json()).phase === 'finished', 300_000, 'session to finish');
  await wait(300);
  let vv = await viewOf(players[players.length - 1], TID);
  const gRow = vv.leaderboard.find((x) => x.id === g.tpid);
  assert.ok(gRow.rounds[2].thru >= 3 && gRow.rounds[2].thru < 9, `scores kept after dropping out (thru ${gRow.rounds[2].thru})`);
  assert.equal(vv.round, 3, 'round 3 stays open while a player still has holes to play');
  const g2 = new Golfer(g.name);
  const re = await call(g2.s, 'tour:rejoin', { id: TID, name: g.name, pin: g.pin });
  assert.ok(re.ok, re.error);
  g2.key = re.key; g2.tpid = re.me.pid; g2.pin = g.pin;
  assert.equal(re.me.pending.length, 9 - gRow.rounds[2].thru, 'rejoin restores progress: only the unplayed holes are left');
  players[0] = g2; made[made.indexOf(g)] = g2;
  const before = g2.ends;
  const s2 = await g2.session(TID);
  assert.ok(s2.ok, s2.error);
  const st2 = await startRoom(g2);
  assert.ok(st2.ok, st2.error);
  await until(() => g2.ends > before, 240_000, 'catch-up session');
  vv = await viewOf(g2, TID);
  assert.equal(vv.leaderboard.find((x) => x.id === g2.tpid).rounds[2].thru, 9, 'round 3 card completed');
  assert.equal(vv.round, 4, 'round 4 opened once every made-cut player finished');
});

await test('server restart mid-tournament: everything restored from disk, then the final round completes with a champion', async () => {
  const before = await viewOf(made[0], TID);
  for (const g of golfers) g.close?.();
  await stopServer();
  await startServer();
  for (const g of made) { g.connect(); await wait(100); }
  const after = await viewOf(made[0], TID);
  assert.equal(after.round, 4); assert.equal(after.status, before.status);
  assert.deepEqual(after.leaderboard.map((r) => [r.id, r.strokes, r.status]), before.leaderboard.map((r) => [r.id, r.strokes, r.status]), 'identical leaderboard after restart');
  for (const g of made) { const me = (await call(g.s, 'tour:view', { id: TID, key: g.key })).me; assert.ok(me && me.status === 'active', 'device keys still valid'); }
  for (const g of made) g.pid = null;
  await playSession(made, 'R4');
  const v = await viewOf(made[0], TID);
  assert.equal(v.status, 'complete', v.status);
  assert.equal(v.winners.length, 1, 'countback produces one champion');
  const champ = v.leaderboard[0];
  assert.ok(champ.winner && champ.posLabel === '1');
  assert.ok(champ.rounds.every((x) => x?.done), 'champion has all four rounds');
  assert.ok(v.leaderboard.filter((r) => r.status === 'cut').every((r) => r.rounds[0]?.done && r.rounds[1]?.done && !r.rounds[2] && !r.rounds[3]), 'cut players keep their round 1 + 2 scores only');
  assert.ok(made.some((g) => g.events.includes('complete')), 'winner announcement pushed');
  const r = await made[0].session(TID);
  assert.equal(r.ok, false, 'no more play once complete');
  const list = await call(made[0].s, 'tour:list', { ids: [TID, 'NOPE00'] });
  assert.equal(list.list.length, 1); assert.equal(list.list[0].status, 'complete');
});

await test('delete: only the host can delete; then it is gone for everyone', async () => {
  const x = new Golfer('outsider'); await wait(200);
  const notHost = made.find((g) => g.tpid !== host.tpid);
  if (notHost) assert.equal((await call(x.s, 'tour:host', { id: TID, key: notHost.key, hostKey: 'nope', action: 'delete' })).ok, false, 'a player who is not the host cannot delete');
  const del = await call(x.s, 'tour:host', { id: TID, hostKey: HOSTKEY, action: 'delete' });
  assert.ok(del.ok && del.deleted, del.error);
  assert.equal((await call(x.s, 'tour:view', { id: TID })).ok, false);
  x.close();
});

for (const g of golfers) g.close?.();
for (const g of made) g.close?.();
await stopServer();
console.log(failures ? `\n${failures} test(s) failed` : '\nAll tournament-mode tests passed');
process.exit(failures ? 1 : 0);
