// End-to-end tests for The Birdie Cup (team mode): real server, real Socket.IO
// clients, bots that play every format by reading the server's state.
import { spawn } from 'node:child_process';
import { io } from 'socket.io-client';
import assert from 'node:assert/strict';
import { botShot } from './bot.js';

const PORT = 3998;
const URL = `http://localhost:${PORT}`;
const srv = spawn(process.execPath, ['server/index.js'], { env: { ...process.env, PORT, BB_FAST: '1', DATA_DIR: '/tmp/bb-cup-test' }, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((res) => srv.stdout.on('data', (d) => d.toString().includes('running') && res()));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const call = (s, ev, ...data) => new Promise((res) => s.emit(ev, ...data, res));

class Bot {
  constructor(name, opts = {}) {
    this.name = name; this.opts = opts;
    this.s = io(URL, { transports: ['websocket'], forceNew: true });
    this.ev = []; this.picks = []; this.chats = [];
    this.s.on('state', (st) => { this.st = st; this.fresh = true; });
    this.s.on('hole:start', (h) => { this.hole = h.hole; this.ev.push('hole:start'); });
    this.s.on('hole:end', (e) => { this.ev.push('hole:end'); this.lastHoleEnd = e; });
    this.s.on('cup:teams', (t) => { this.teams = t.teams; this.ev.push('cup:teams'); });
    this.s.on('cup:round', (r) => { (this.rounds ||= []).push(r.round); this.ev.push('cup:round'); });
    this.s.on('cup:roundEnd', (r) => { (this.roundEnds ||= []).push(r); this.ev.push('cup:roundEnd'); });
    this.s.on('cup:choose', (c) => { this.ev.push('cup:choose'); if (c.members.includes(this.id) && !opts.noPick) { const o = c.options[Math.floor(Math.random() * c.options.length)]; setTimeout(() => call(this.s, 'cup:pick', o.pid).then((r) => r.ok && this.picks.push(o.pid)), 20); } });
    this.s.on('cup:picked', (p) => { (this.picked ||= []).push(p); });
    this.s.on('chat', (m) => this.chats.push(m));
    this.s.on('game:end', (e) => { this.final = e; this.ev.push('game:end'); });
    this.timer = setInterval(() => this.tick(), 25);
  }
  async tick() {
    // captains: draft quickly and name the team
    const d = this.st?.phase === 'draft' ? this.st.cup?.draft : null;
    if (d && !this.drafting) {
      if (d.stage === 'drafting' && d.captains[d.turn] === this.id && d.pool.length) { this.drafting = true; await call(this.s, 'draft:pick', d.pool[Math.floor(Math.random() * d.pool.length)]); this.drafting = false; this.fresh = false; return; }
      if (d.stage === 'naming' && (d.captains.R === this.id || d.captains.B === this.id) && !this.named) { this.named = true; await call(this.s, 'draft:name', { name: `${this.name} Crew` }); return; }
    }
    if (this.paused || this.busy || !this.st || !this.fresh || !this.hole) return;
    const st = this.st;
    if (st.phase !== 'playing') return;
    const me = st.players.find((p) => p.id === this.id);
    const b = me?.ball;
    if (!b || b.done || b.sitout || b.pending) return;
    if (b.shared && b.turn !== this.id) return;
    if (b.unitId && st.cup?.units?.find((u) => u.id === b.unitId)?.choosing) return;
    if (Date.now() < st.startAt || Date.now() < b.busyUntil) return;
    this.busy = true; this.fresh = false;
    const r = await call(this.s, 'shot', botShot(this.hole, { x: b.x, y: b.y }));
    if (!r.ok && !/moving|starting|teammate|partner|finished|Pick|decided|knocked/.test(r.error)) console.log(`   ${this.name}: ${r.error}`);
    this.busy = false;
  }
  async create(settings) { const r = await call(this.s, 'room:create', { name: this.name, avatar: {}, settings }); this.id = r.you.id; this.token = r.you.token; this.code = r.state.code; return r; }
  async join(code, token) { const r = await call(this.s, 'room:join', { code, name: this.name, avatar: {}, token }); if (r.ok) { this.id = r.you.id; this.token = r.you.token; } return r; }
  waitFor(ev, ms = 90000) {
    return new Promise((res, rej) => { const t0 = Date.now(); const iv = setInterval(() => { if (this.ev.includes(ev)) { clearInterval(iv); res(); } else if (Date.now() - t0 > ms) { clearInterval(iv); rej(new Error(`${this.name} timed out waiting for ${ev} (phase ${this.st?.phase}, cup ${this.st?.cup?.sub})`)); } }, 20); });
  }
  close() { clearInterval(this.timer); this.s.close(); }
}

async function room(n, settings) {
  const bots = Array.from({ length: n }, (_, i) => new Bot(`P${i + 1}`));
  await bots[0].create({ mode: 'cup', ...settings });
  for (const b of bots.slice(1)) assert.ok((await b.join(bots[0].code)).ok);
  await sleep(60);
  return bots;
}

let failures = 0;
async function test(name, fn) {
  const t0 = Date.now();
  try { await fn(); console.log(`✅ ${name} (${((Date.now() - t0) / 1000).toFixed(1)}s)`); }
  catch (e) { failures++; console.log(`❌ ${name}\n   ${e.stack.split('\n').slice(0, 4).join('\n   ')}`); }
}

await test('drafted teams are balanced for 2–8 players (odd sizes one apart); one golfer is refused', async () => {
  const one = await room(1, { course: 'tropical', holes: 1 });
  const r = await call(one[0].s, 'game:start');
  assert.equal(r.ok, false); assert.match(r.error, /at least 2/);
  one.forEach((b) => b.close());
  for (const n of [2, 3, 4, 5, 6, 7, 8]) {
    const seen = new Set();
    for (let k = 0; k < 4; k++) {
      const bots = await room(n, { course: 'rotate', holes: 1, cupFormat: 'quick' });
      bots.forEach((b) => (b.paused = true));
      assert.ok((await call(bots[0].s, 'game:start')).ok);
      await Promise.all(bots.map((b) => b.waitFor('cup:teams', 5000)));
      const t = bots[0].teams;
      assert.ok(Math.abs(t.R.length - t.B.length) <= 1 && t.R.length + t.B.length === n, `even, or one apart (${t.R.length} v ${t.B.length})`);
      assert.equal(new Set([...t.R, ...t.B]).size, n, 'everyone on exactly one team');
      for (const b of bots) assert.deepEqual(b.teams, t, 'every device sees the same draw');
      seen.add(t.R.slice().sort().join());
      bots.forEach((b) => b.close());
    }
    if (n > 2) assert.ok(seen.size > 1, `draws vary between cups (${n} players)`);
  }
});

await test('8 players: Full Cup (all 6 formats), partner rotation, match-play points, final + MVP', async () => {
  const bots = await room(8, { course: 'rotate', holes: 2, cupFormat: 'full', noClinch: true }); // every round, even once the Cup is decided
  assert.ok((await call(bots[0].s, 'game:start')).ok);
  await Promise.all(bots.map((b) => b.waitFor('game:end', 240000)));
  const f = bots[0].final;
  assert.equal(f.cup, true);
  const formats = f.rounds.map((r) => r.format);
  assert.deepEqual(formats.slice(0, 6), ['fourball', 'foursomes', 'scramble', 'singles', 'longest', 'ctp']);
  // matches per round: pairs → 2 matches (4v4), singles → 4, team formats → 1. Total 2+2+2+4+1+1 = 12 points
  const expect = { fourball: 2, foursomes: 2, scramble: 2, singles: 4, ctp: 1, longest: 1 };
  for (const r of f.rounds.slice(0, 6)) {
    assert.equal(r.matches.length, expect[r.format], `${r.format} match count`);
    for (const m of r.matches) {
      assert.ok(['R', 'B', 'H'].includes(m.result));
      assert.ok(m.red.every((p) => f.teams.R.includes(p)) && m.blue.every((p) => f.teams.B.includes(p)), 'matches are Red vs Blue');
      // match-play bookkeeping: holes won difference equals the final margin
      const diff = m.holes.reduce((a, h) => a + (h.w === 'R' ? 1 : h.w === 'B' ? -1 : 0), 0);
      if (r.format !== 'knockout') assert.equal(diff, m.up);
      if (m.result !== 'H') assert.equal(Math.sign(m.up), m.result === 'R' ? 1 : -1);
    }
  }
  assert.equal(f.points.R + f.points.B, 12, 'one point per match');
  // partner rotation across the three pairs rounds: no partnership repeats with 4 per side
  const pairs = f.rounds.slice(0, 3).flatMap((r) => r.matches.flatMap((m) => [m.red, m.blue])).map((p) => p.slice().sort().join('|'));
  assert.equal(new Set(pairs).size, pairs.length, `partners rotate: ${pairs.join(' ')}`);
  // singles: every player in exactly one match
  const singles = f.rounds[3].matches.flatMap((m) => [...m.red, ...m.blue]);
  assert.equal(new Set(singles).size, 8);
  // players' records add up
  for (const p of f.players) assert.equal(p.played, p.won + p.lost + p.halved);
  const teamPts = (t) => f.players.filter((p) => p.team === t).reduce((a, p) => a + p.points, 0);
  assert.ok(f.mvp && f.mvp.name);
  for (const b of bots) assert.deepEqual(b.final.points, f.points, 'all devices agree on the score');
  assert.ok(bots.some((b) => b.picked?.length), 'scramble shots were chosen');
  assert.ok(bots.some((b) => b.picks.length), 'a teammate manually picked a scramble shot');
  assert.ok(teamPts('R') >= 0);
  console.log(`   ${f.winner === 'H' ? 'Shared' : f.winner === 'R' ? 'RED' : 'BLUE'} ${f.points.R}–${f.points.B}${f.playoff ? ' (after playoff)' : ''} · MVP ${f.mvp.name} · ${f.awards.map((a) => a.title).join(', ')}`);
  bots.forEach((b) => b.close());
});

await test('6 players: Chaos formats (Stroke Play, Knockout, Singles) with 3v3 pairings', async () => {
  const bots = await room(6, { course: 'desert', holes: 2, formats: ['stroke', 'knockout', 'fourball', 'singles'], noClinch: true }); // every round, even once the Cup is decided
  assert.ok((await call(bots[0].s, 'game:start')).ok);
  await Promise.all(bots.map((b) => b.waitFor('game:end', 240000)));
  const f = bots[0].final;
  const byF = Object.fromEntries(f.rounds.map((r) => [r.format, r]));
  assert.equal(byF.stroke.matches.length, 1);
  assert.equal(byF.knockout.matches.length, 1);
  assert.deepEqual(byF.fourball.matches.map((m) => [m.red.length, m.blue.length]), [[2, 2], [1, 1]], '3v3 fourball = a pair match + a single match');
  assert.equal(byF.singles.matches.length, 3);
  const ko = byF.knockout.matches[0];
  assert.ok(ko.alive && (ko.result === 'H' || ko.alive[ko.result].length >= ko.alive[ko.result === 'R' ? 'B' : 'R'].length));
  assert.equal(f.points.R + f.points.B, 1 + 1 + 2 + 3);
  bots.forEach((b) => b.close());
});

await test('tied Cup triggers a sudden-death playoff', async () => {
  const bots = await room(2, { course: 'city', holes: 1, formats: ['singles'] });
  assert.ok((await call(bots[0].s, 'game:start')).ok);
  await bots[0].waitFor('cup:round', 5000);
  assert.ok((await call(bots[0].s, 'debug:tie')).ok);
  await Promise.all(bots.map((b) => b.waitFor('game:end', 120000)));
  const f = bots[0].final;
  assert.equal(f.playoff, true);
  assert.equal(f.rounds.at(-1).format, 'playoff');
  assert.equal(f.points.R, f.points.B, 'scores level going into the playoff');
  const pm = f.rounds.at(-1).matches[0];
  assert.ok(pm.decided);
  assert.equal(f.winner, pm.result === 'H' ? 'H' : pm.result, 'playoff decides the Cup');
  console.log(`   playoff: ${pm.holes.length} hole(s) → ${f.winner}`);
  bots.forEach((b) => b.close());
});

await test('foursomes: shared ball alternates; a dropped partner hands over the turn; reconnect keeps the team', async () => {
  const bots = await room(4, { course: 'tropical', holes: 3, formats: ['foursomes', 'singles'], noClinch: true }); // every round, even once the Cup is decided
  const shooters = [];
  bots[0].s.on('shot', (sh) => { if (sh.shared) shooters.push({ ball: sh.ballId, pid: sh.pid, turn: sh.turn }); });
  assert.ok((await call(bots[0].s, 'game:start')).ok);
  await bots[0].waitFor('hole:start', 10000);
  await sleep(400);
  // alternate shot: consecutive shots on the same ball come from different partners
  const byBall = {};
  for (const s of shooters) (byBall[s.ball] ||= []).push(s.pid);
  for (const seq of Object.values(byBall)) for (let i = 1; i < seq.length; i++) assert.notEqual(seq[i], seq[i - 1], 'partners alternate');
  assert.ok(Object.keys(byBall).length >= 1);
  // drop one player, then come back on a "new device"
  const victim = bots[1];
  const team = bots[0].st.players.find((p) => p.id === victim.id).team;
  victim.close();
  await sleep(300);
  const back = new Bot('P2');
  const r = await back.join(bots[0].code, victim.token);
  assert.ok(r.ok); assert.equal(back.id, victim.id);
  assert.equal(r.state.players.find((p) => p.id === victim.id).team, team, 'same team after reconnect');
  back.hole = bots[0].hole;
  // a late friend can watch but is not added to a team
  const late = new Bot('Late');
  assert.ok((await late.join(bots[0].code)).ok);
  await sleep(100);
  const lp = bots[0].st.players.find((p) => p.name === 'Late');
  assert.equal(lp.spectator, true); assert.equal(lp.team, null);
  await Promise.all([bots[0], bots[2], bots[3], back].map((b) => b.waitFor('game:end', 120000)));
  assert.equal(bots[0].final.points.R + bots[0].final.points.B, 1 + 2);
  [bots[0], bots[2], bots[3], back, late].forEach((b) => b.close());
});

await test('team chat reaches only teammates', async () => {
  const bots = await room(4, { course: 'tropical', holes: 1, formats: ['singles'] });
  bots.forEach((b) => (b.paused = true));
  await call(bots[0].s, 'game:start');
  await bots[0].waitFor('cup:teams', 5000);
  const t = bots[0].teams, mine = t.R.includes(bots[0].id) ? 'R' : 'B';
  assert.ok((await call(bots[0].s, 'chat', { text: 'secret plan', team: true })).ok);
  await sleep(150);
  for (const b of bots) {
    const got = b.chats.some((m) => m.text === 'secret plan');
    assert.equal(got, t[mine].includes(b.id), `${b.name} ${got ? 'saw' : 'did not see'} team chat`);
  }
  bots.forEach((b) => b.close());
});

await test('stress: golfers keep dropping and rejoining through every format — server stays up, Cup finishes', async () => {
  const bots = await room(6, { course: 'rotate', holes: 2, cupFormat: 'full', noClinch: true }); // every round, even once the Cup is decided
  assert.ok((await call(bots[0].s, 'game:start')).ok);
  const code = bots[0].code;
  let flips = 0, stop = false;
  const churn = (async () => {
    while (!stop) {
      await sleep(250 + Math.random() * 400);
      const k = 1 + Math.floor(Math.random() * 5);
      const old = bots[k];
      old.close();
      await sleep(50 + Math.random() * 250);
      const nb = new Bot(old.name);
      const r = await nb.join(code, old.token);
      if (r.ok) { nb.hole = old.hole; nb.ev = old.ev; nb.st = r.state; bots[k] = nb; flips++; }
    }
  })();
  await bots[0].waitFor('game:end', 300000);
  stop = true; await churn;
  const health = await (await fetch(`${URL}/healthz`)).json();
  assert.equal(health.ok, true, 'server still healthy');
  const f = bots[0].final;
  assert.equal(f.points.R + f.points.B, 2 + 2 + 2 + 3 + 1 + 1, 'every match still scored');
  console.log(`   ${flips} disconnect/rejoin cycles during the Cup`);
  bots.forEach((b) => b.close());
});

await test('shot clock: an idle teammate never stalls Foursomes or Scramble', async () => {
  const bots = await room(4, { course: 'tropical', holes: 1, formats: ['foursomes', 'scramble'], noClinch: true }); // every round, even once the Cup is decided
  assert.ok((await call(bots[0].s, 'game:start')).ok);
  await bots[0].waitFor('cup:teams', 5000);
  const idle = bots[1];
  idle.paused = true; // never shoots, but stays connected
  const turns = [];
  bots[0].s.on('cup:turn', (t) => turns.push(t));
  // both rounds must finish without waiting for the idle golfer (a tie would add a playoff, which is fine)
  const t0 = Date.now();
  while ((bots[0].roundEnds?.length || 0) < 2) { if (Date.now() - t0 > 60000) throw new Error('round stalled on the idle teammate'); await sleep(50); }
  assert.ok(turns.some((t) => t.reason === 'timeout' && t.from === idle.id) || bots[0].roundEnds[0].round.format !== 'foursomes', 'turn passed from the idle player');
  assert.equal(bots[0].roundEnds[0].gained.R + bots[0].roundEnds[0].gained.B + bots[0].roundEnds[1].gained.R + bots[0].roundEnds[1].gained.B, 2);
  bots.forEach((b) => b.close());
});

srv.kill();
console.log(failures ? `\n${failures} Cup test(s) failed` : '\nAll Birdie Cup tests passed 🏆');
process.exit(failures ? 1 : 0);
