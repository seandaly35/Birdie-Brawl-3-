// The Birdie Cup ends the moment the trailing team can no longer catch up — and not before.
// Run: node test/cup-clinch.test.js
import { spawn } from 'node:child_process';
import { io } from 'socket.io-client';
import assert from 'node:assert/strict';
import { Cup } from '../server/cup.js';
import { smartShot } from './bot.js';

let failures = 0;
async function test(name, fn) { const t0 = Date.now(); try { await fn(); console.log(`✅ ${name} (${((Date.now() - t0) / 1000).toFixed(1)}s)`); } catch (e) { failures++; console.log(`❌ ${name}\n   ${e.stack.split('\n').slice(0, 6).join('\n   ')}`); } }
const log = (s) => console.log('   ' + s);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const call = (s, ev, ...d) => new Promise((r) => s.emit(ev, ...d, r));

// ---------- the arithmetic, on a Cup with hand-set scores ----------
function fake({ R = 4, B = 4, points, roundIdx, formats, live = [] }) {
  const c = Object.create(Cup.prototype);
  c.teams = { R: Array.from({ length: R }, (_, i) => 'r' + i), B: Array.from({ length: B }, (_, i) => 'b' + i) };
  c.points = { ...points }; c.roundIdx = roundIdx; c.playoff = false; c.winner = null;
  c.rounds = formats.map((f, i) => ({ idx: i, format: f, status: i < roundIdx ? 'done' : i === roundIdx ? (live.length ? 'live' : 'done') : 'next', matches: [] }));
  c.round = c.rounds[roundIdx] || null;
  if (c.round) c.round.matches = live.map((r) => (r ? { decided: true, result: r } : { decided: false, result: null }));
  return c;
}
await test('CLINCH MATHS: only a lead the other team cannot catch (or even tie) ends the Cup', () => {
  // 4 v 4: fourball/foursomes = 2 matches, singles = 4, ctp/longest (team) = 1
  const F = ['fourball', 'foursomes', 'singles', 'longest', 'ctp'];
  // after round 1 (fourball) 2–0: 2+4+1+1 = 8 points still out there → not decided
  assert.equal(fake({ points: { R: 2, B: 0 }, roundIdx: 0, formats: F }).clinchCheck(), null);
  // 7.5–0.5 after foursomes + singles... remaining longest+ctp = 2 → 7.5 > 0.5+2 → Red has won
  let c = fake({ points: { R: 7.5, B: 0.5 }, roundIdx: 2, formats: F }).clinchCheck();
  assert.equal(c.side, 'R'); assert.equal(c.open, 2);
  // a big lead that can still be caught is NOT a win
  assert.equal(fake({ points: { R: 5, B: 1 }, roundIdx: 1, formats: ['fourball', 'foursomes', 'singles'] }).clinchCheck(), null, '5–1 with 4 singles to play: Blue can still tie 5–5');
  // exactly catchable to a TIE → not over (a tie goes to the playoff)
  assert.equal(fake({ points: { R: 5, B: 1 }, roundIdx: 0, formats: ['fourball', 'singles'] }).clinchCheck(), null, '5–1 with 4 left: Blue can tie 5–5');
  assert.equal(fake({ points: { R: 5.5, B: 1 }, roundIdx: 0, formats: ['fourball', 'singles'] }).clinchCheck().side, 'R', '5.5–1 with 4 left: decided');
  // mid-round: decided matches count, undecided ones are still available to the trailer
  const mid = { points: { R: 4, B: 2 }, roundIdx: 2, formats: ['fourball', 'foursomes', 'singles'] };
  assert.equal(fake({ ...mid, live: ['R', null, null, null] }).clinchCheck(), null, '5–2 with 3 singles still running: Blue can reach 5');
  c = fake({ ...mid, live: ['R', 'R', null, null] }).clinchCheck(); assert.equal(c.side, 'R'); assert.equal(c.open, 2, '6–2 with 2 open: decided');
  assert.equal(fake({ ...mid, live: ['R', 'H', null, null] }).clinchCheck().side, 'R', '5.5–2.5 with 2 open: decided');
  assert.equal(fake({ ...mid, live: ['H', 'H', null, null] }).clinchCheck(), null, '5–3 with 2 open: Blue can tie');
  // uneven teams: the smaller side sets how many matches a round holds (5 v 4 → 4 singles)
  assert.equal(fake({ R: 5, B: 4, points: { R: 4.5, B: 0 }, roundIdx: 0, formats: ['fourball', 'singles'] }).clinchCheck().side, 'R');
  assert.equal(fake({ R: 5, B: 4, points: { R: 4, B: 0 }, roundIdx: 0, formats: ['fourball', 'singles'] }).clinchCheck(), null);
  // works for Blue too, and never in a playoff
  assert.equal(fake({ points: { R: 0, B: 3 }, roundIdx: 1, formats: ['fourball', 'longest', 'ctp'] }).clinchCheck().side, 'B');
  const po = fake({ points: { R: 0, B: 3 }, roundIdx: 1, formats: ['fourball', 'longest', 'ctp'] }); po.playoff = true; assert.equal(po.clinchCheck(), null);
});

// ---------- live rooms ----------
const PORT = 3993, URL = `http://localhost:${PORT}`;
const srv = spawn(process.execPath, ['server/index.js'], { env: { ...process.env, PORT, BB_FAST: '1', DATA_DIR: '/tmp/bb-clinch-test' }, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((r) => srv.stdout.on('data', (d) => d.toString().includes('running') && r()));
class Bot {
  constructor(name) {
    this.name = name; this.ev = []; this.shots = 0;
    this.s = io(URL, { transports: ['websocket'], forceNew: true });
    this.s.on('state', (st) => { this.st = st; this.fresh = true; });
    this.s.on('hole:start', (h) => { this.hole = h.hole; this.ev.push('hole:start'); });
    this.s.on('hole:end', (e) => { this.ev.push('hole:end'); this.lastHoleEnd = e; });
    this.s.on('cup:teams', (t) => { this.teams = t.teams; });
    this.s.on('cup:roundEnd', (r) => { (this.roundEnds ||= []).push(r); });
    this.s.on('game:end', (e) => { this.final = e; this.ev.push('game:end'); });
    this.timer = setInterval(() => this.tick(), 25);
  }
  async tick() {
    if (this.idle || this.busy || !this.st || !this.fresh || !this.hole || this.st.phase !== 'playing') return;
    const b = this.st.players.find((p) => p.id === this.id)?.ball;
    if (!b || b.done || b.sitout || b.pending || Date.now() < this.st.startAt || Date.now() < b.busyUntil) return;
    this.busy = true; this.fresh = false;
    await call(this.s, 'shot', smartShot(this.hole, { x: b.x, y: b.y })); this.shots++;
    this.busy = false;
  }
  async create(settings) { const r = await call(this.s, 'room:create', { name: this.name, avatar: {}, settings }); this.id = r.you.id; this.code = r.state.code; }
  async join(code) { const r = await call(this.s, 'room:join', { code, name: this.name, avatar: {} }); this.id = r.you.id; return r; }
  until(fn, ms, what) { return new Promise((res, rej) => { const t0 = Date.now(); const iv = setInterval(() => { if (fn()) { clearInterval(iv); res(); } else if (Date.now() - t0 > ms) { clearInterval(iv); rej(new Error(`timed out: ${what}`)); } }, 20); }); }
  close() { clearInterval(this.timer); this.s.close(); }
}

await test('LIVE: 3 v 3 singles — Red clinches mid-round; the match still running stops and scores nothing; everyone gets the same result', async () => {
  const bots = Array.from({ length: 6 }, (_, i) => new Bot(`P${i + 1}`));
  bots.forEach((b) => (b.idle = true));
  await bots[0].create({ mode: 'cup', course: 'tropical', holes: 5, formats: ['singles', 'singles'], noDraft: true });
  for (const b of bots.slice(1)) await b.join(bots[0].code);
  await call(bots[0].s, 'debug:limit', 9000);
  await sleep(80);
  assert.ok((await call(bots[0].s, 'game:start')).ok);
  await bots[0].until(() => bots.every((b) => b.teams), 8000, 'teams');
  const T = bots[0].teams, red = T.R.map((id) => bots.find((b) => b.id === id));
  red[0].idle = red[1].idle = false; // two good Red golfers; everyone else stands still (and runs out of time)
  await bots[0].until(() => bots.every((b) => b.final), 150000, 'the Cup to finish');
  const f = bots[0].final;
  log(`final ${f.points.R}–${f.points.B}, clinched ${JSON.stringify(f.clinched)}; rounds: ${f.rounds.map((r) => `${r.format} ${r.status} ${r.result ? `${r.result.R}-${r.result.B}` : '—'}${r.stopped ? ' (stopped)' : ''}`).join(' | ')}`);
  assert.equal(f.winner, 'R');
  assert.ok(f.clinched, 'ended by clinch');
  // round 1: Red's two good golfers win, the idle pair halve → 2.5–0.5
  assert.deepEqual(f.rounds[0].result, { R: 2.5, B: 0.5 });
  // round 2 stops the moment Red can no longer be caught. Blue has 0.5 with 3 points left, so ONE more
  // Red win (3.5 vs a possible 2.5) already clinches it — if both Red singles end on the same hole it is 4.5.
  // Either way, matches still running are stopped and score nothing.
  assert.ok([3.5, 4.5].includes(f.points.R) && f.points.B === 0.5, `clinch score ${f.points.R}-${f.points.B}`);
  assert.ok(f.rounds[1].stopped, 'round 2 was cut short');
  const stoppedM = f.rounds[1].matches.filter((m) => m.stopped);
  assert.equal(stoppedM.length, f.points.R === 3.5 ? 2 : 1, 'the matches still running were stopped');
  for (const m of stoppedM) assert.equal(m.result, null, 'and they scored nothing');
  assert.ok(f.rounds[1].holeIdx < 4, `stopped before the last hole (after hole ${f.rounds[1].holeIdx + 1} of 5)`);
  // nobody got a W/L/H for the stopped match
  const idleRed = T.R.find((id) => id !== red[0].id && id !== red[1].id), pr = f.players.find((p) => p.id === idleRed);
  assert.deepEqual([pr.played, pr.halved, pr.points], [1, 1, 0.5], 'the stopped match is not on anyone’s record');
  for (const b of bots) assert.deepEqual(b.final.points, f.points, 'every device has the same final score');
  assert.ok(bots[0].ev.lastIndexOf('game:end') > -1);
  bots.forEach((b) => b.close());
});

await test('LIVE: 1 v 1 Quick Cup — 2–0 with one point left ends after round 2; a lead that can still be caught plays on', async () => {
  const bots = [new Bot('A'), new Bot('B')];
  await bots[0].create({ mode: 'cup', course: 'tropical', holes: 1, formats: ['fourball', 'foursomes', 'singles', 'longest'], noDraft: true });
  await bots[1].join(bots[0].code);
  await call(bots[0].s, 'debug:limit', 9000); await sleep(60);
  bots.forEach((b) => (b.idle = true));
  assert.ok((await call(bots[0].s, 'game:start')).ok);
  await bots[0].until(() => bots.every((b) => b.teams), 8000, 'teams');
  const red = bots.find((b) => b.id === bots[0].teams.R[0]); red.idle = false;
  await bots[0].until(() => bots.every((b) => b.final), 120000, 'finish');
  const f = bots[0].final;
  log(`round ends seen: ${bots[0].roundEnds.map((r) => `${r.points.R}-${r.points.B}`).join(', ')} → final ${f.points.R}–${f.points.B}; skipped ${f.clinched?.skipped}`);
  // after round 2 it's 2–0 with 2 left (singles + long drive): Blue can still tie → play on. 3–0 with 1 left → done.
  assert.deepEqual(bots[0].roundEnds.map((r) => r.points), [{ R: 1, B: 0 }, { R: 2, B: 0 }]);
  assert.deepEqual(f.points, { R: 3, B: 0 }); assert.equal(f.clinched.skipped, 1); assert.equal(f.rounds[3].status, 'skipped');
  bots.forEach((b) => b.close());
});

srv.kill();
console.log(failures ? `\n${failures} test(s) failed` : '\nAll Cup clinch tests passed 🔒');
process.exit(failures ? 1 : 0);
