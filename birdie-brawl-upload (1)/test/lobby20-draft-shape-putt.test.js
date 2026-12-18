// 20-player rooms, shot shaping, putting forgiveness, and the Ryder Cup captains' draft.
// Run: node test/lobby20-draft-shape-putt.test.js
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { io } from 'socket.io-client';
import assert from 'node:assert/strict';
import * as P from '../shared/physics.js';
import * as C from '../shared/courses.js';
import { botShot } from './bot.js';

const { simulateShot, mulberry32, surfaceAt, SURF, puttPowerFor } = P;
let failures = 0;
async function test(name, fn) { const t0 = Date.now(); try { await fn(); console.log(`✅ ${name} (${((Date.now() - t0) / 1000).toFixed(1)}s)`); } catch (e) { failures++; console.log(`❌ ${name}\n   ${e.stack.split('\n').slice(0, 5).join('\n   ')}`); } }
const log = (s) => console.log('   ' + s);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const call = (s, ev, ...d) => new Promise((r) => s.emit(ev, ...d, r));
const UP = -Math.PI / 2;
const lab = (extra = {}) => ({ id: 'lab', theme: 'lab', flat: true, w: 600, h: 2000, base: 'fairway', shapes: [], slopes: [], trees: [], walls: [], boxes: [], bumpers: [], movers: [], pads: [], portals: [], scenery: [], tee: { x: 300, y: 1950 }, pin: { x: 300, y: -500 }, wind: { x: 0, y: 0 }, ...extra });

// =====================================================================
// SHOT SHAPING (physics)
// =====================================================================
const fly = (shape, club = 'driver', extra = {}, opts = {}) => {
  const r = simulateShot(lab(extra), { x: 300, y: 1900 }, { club, angle: UP, power: 1 }, { noError: true, isTee: true, shape, ...opts });
  const air = r.path.filter((p) => p[1] > r.landing.y && p[2] > 0.05); // the first flight only (before it lands)
  const peakSide = air.reduce((m, p) => (Math.abs(p[0] - 300) > Math.abs(m) ? p[0] - 300 : m), 0);
  const early = air[Math.max(1, Math.floor(air.length * 0.15))];
  const apex = Math.max(...r.path.map((p) => p[2]));
  const land = r.events.find((e) => e.type === 'land');
  return { r, carry: 1900 - r.landing.y, landX: r.landing.x - 300, endX: r.end.x - 300, total: 1900 - r.end.y, bow: peakSide, startX: early[0] - 300, apex, landV: land?.v };
};
await test('SHAPES: draw starts right & curves left, fade starts left & curves right, both back to the line in still air', () => {
  for (const club of ['driver', 'wood', 'iron', 'wedge']) {
    const S = fly('straight', club), D = fly('draw', club), F = fly('fade', club);
    log(`${club.padEnd(6)} straight ${S.carry.toFixed(0)}+${(S.total - S.carry).toFixed(0)} · draw start ${D.startX.toFixed(1)}→land ${D.landX.toFixed(1)}→finish ${D.endX.toFixed(1)}, ${D.carry.toFixed(0)}+${(D.total - D.carry).toFixed(0)} · fade start ${F.startX.toFixed(1)}→land ${F.landX.toFixed(1)}→finish ${F.endX.toFixed(1)}, ${F.carry.toFixed(0)}+${(F.total - F.carry).toFixed(0)} · apex S/D/F ${S.apex.toFixed(0)}/${D.apex.toFixed(0)}/${F.apex.toFixed(0)}`);
    assert.ok(Math.abs(S.landX) < 0.05 && Math.abs(S.bow) < 0.05, 'straight is straight');
    assert.ok(D.startX > 0.3 && D.bow > 2 && Math.abs(D.landX) < 1.5, `${club}: draw starts right and bends back (bow ${D.bow.toFixed(1)})`);
    assert.ok(F.startX < -0.3 && F.bow < -2 && Math.abs(F.landX) < 1.5, `${club}: fade starts left and bends back`);
    assert.ok(D.endX < -0.5 && F.endX > 0.5, `${club}: the shape keeps working after landing (draw finishes left, fade right)`);
    assert.ok(D.carry <= S.carry && F.carry <= S.carry, `${club}: shaping never carries further than straight`);
    assert.ok(F.apex > S.apex && D.apex < S.apex, `${club}: fade flies higher, draw lower`);
    assert.ok(F.total - F.carry < S.total - S.carry && D.total - D.carry > F.total - F.carry, `${club}: fade lands softer, draw runs out`);
  }
  assert.ok(fly('draw', 'driver').bow > fly('draw', 'wedge').bow, 'long clubs curve more than wedges');
});

await test('SHAPES: draw/fade spin & landing on the green — the fade checks up, the draw releases', () => {
  const green = { shapes: [{ s: 'green', g: 'ellipse', x: 300, y: 1745, rx: 50, ry: 60, rot: 0, green: true }], relief: { x: 300, y: 1745, rx: 50, ry: 60, rot: 0, t: [0, 0], f: [] }, cond: { firm: 1.1, moist: 0.2 } };
  const rel = (shape) => { const r = simulateShot(lab(green), { x: 300, y: 1900 }, { club: 'wedge', angle: UP, power: 160 / 95 > 1 ? 1 : 1 }, { noError: true, shape }); return Math.hypot(r.end.x - r.landing.x, r.end.y - r.landing.y); };
  const s = rel('straight'), d = rel('draw'), f = rel('fade');
  log(`wedge release on a firm green: fade ${f.toFixed(1)} · straight ${s.toFixed(1)} · draw ${d.toFixed(1)} yd`);
  assert.ok(f < s && s < d, 'more spin & a steeper landing stop the fade; the draw runs');
});

await test('SHAPES: wind — a shot curving with the wind rides it, one curving into the wind holds its line', () => {
  const wR = { wind: { x: 10, y: 0 } }; // blowing left-to-right
  const S = fly('straight', 'iron', wR), F = fly('fade', 'iron', wR), D = fly('draw', 'iron', wR);
  log(`10 mph left-to-right wind, iron landing offset: straight ${S.landX.toFixed(1)} · fade (rides) ${F.landX.toFixed(1)} · draw (holds) ${D.landX.toFixed(1)} yd`);
  assert.ok(F.landX > S.landX + 0.5, 'the fade drifts further with the wind');
  assert.ok(D.landX < S.landX - 0.5, 'the draw holds against it');
});

await test('SHAPES: left-handed golfers mirror (a lefty draw curves left-to-right); shaping is not a free upgrade', () => {
  const RD = fly('draw', 'driver'), LD = fly('draw', 'driver', {}, { hand: 'L' }), LF = fly('fade', 'driver', {}, { hand: 'L' });
  assert.ok(Math.abs(RD.bow + LD.bow) < 0.01 && Math.abs(RD.endX + LD.endX) < 0.01, 'exact mirror image');
  assert.ok(LD.bow < 0 && LF.bow > 0, 'lefty: draw bends left-to-right, fade right-to-left');
  // a shaped shot needs a clean strike: mistimed = over-cooked or hangs out
  const late = P.swingEffect('driver', 0.95, 0.85, 1, 'fairway'), early = P.swingEffect('driver', 0.75, 0.85, 1, 'fairway'), perf = P.swingEffect('driver', 0.85, 0.85, 1, 'fairway');
  const L = fly('draw', 'driver', {}, { shapeMult: late.shapeMult }), E = fly('draw', 'driver', {}, { shapeMult: early.shapeMult }), Pf = fly('draw', 'driver', {}, { shapeMult: perf.shapeMult });
  log(`draw landing offset — perfect ${Pf.landX.toFixed(1)} · late (over-cooked) ${L.landX.toFixed(1)} · early (hangs out) ${E.landX.toFixed(1)} yd`);
  assert.ok(L.landX < Pf.landX - 2 && E.landX > Pf.landX + 2, 'timing still decides how well the shape comes off');
});

// =====================================================================
// PUTTING
// =====================================================================
const greenHole = (tilt = [0, 0], f = []) => lab({ shapes: [{ s: 'green', g: 'ellipse', x: 300, y: 1500, rx: 40, ry: 40, rot: 0, green: true }], relief: { x: 300, y: 1500, rx: 40, ry: 40, rot: 0, t: tilt, f }, pin: { x: 300, y: 1500 }, cond: { firm: 1, moist: 0.2 }, greenDecel: 1, cupR: 0.55 });
// putt from `d` yards at compass angle `a`, aimed `offYd` yards to the side of the centre, with pace k × "dies 1.5 ft past"
function putt(h, d, a, { offYd = 0, k = 1, read = true } = {}) {
  const b = { x: h.pin.x + Math.cos(a) * d, y: h.pin.y + Math.sin(a) * d };
  const aPin = Math.atan2(h.pin.y - b.y, h.pin.x - b.x);
  let ang = aPin;
  let pace = 1;
  if (read) { // a good read on a breaking putt: the pace & line that hole it — middle of the hole, middle of the pace window
    const ok = [];
    for (const m of [0.6, 0.7, 0.8, 0.9, 1, 1.15, 1.3, 1.5, 1.75, 2]) for (let da = -0.6; da <= 0.6; da += 0.01) { const r = simulateShot(h, b, { club: 'putter', angle: aPin + da, power: puttPowerFor(h, b, aPin + da, d + 0.5) * m }, { noError: true }); if (r.result === 'holed') ok.push([m, da]); }
    if (ok.length) {
      const ms = [...new Set(ok.map((o) => o[0]))]; pace = ms[Math.floor(ms.length / 2)];
      const das = ok.filter((o) => o[0] === pace).map((o) => o[1]); ang = aPin + das[Math.floor(das.length / 2)];
    }
  }
  ang += Math.atan2(offYd, d);
  const r = simulateShot(h, b, { club: 'putter', angle: ang, power: puttPowerFor(h, b, ang, d + 0.5) * k * pace }, { noError: true });
  const near = r.path.filter(([x, y]) => Math.hypot(x - h.pin.x, y - h.pin.y) < 1.2).length;
  return { r, holed: r.result === 'holed', lip: r.events.some((e) => e.type === 'lip'), past: Math.hypot(r.end.x - h.pin.x, r.end.y - h.pin.y), near };
}
await test('PUTTING: good pace + good line drops from every distance, angle and slope', () => {
  const greens = { flat: greenHole(), uphill: greenHole([0, -1.4]), downhill: greenHole([0, 1.4]), sidehill: greenHole([1.4, 0]), twoway: greenHole([0.9, 0.9], [['b', 300, 1500, 8, 0, 3, 0]]) };
  const angles = [Math.PI / 2, 0, Math.PI, -Math.PI / 4];
  let n = 0, made = 0; const miss = [];
  for (const [g, h] of Object.entries(greens)) for (const ft of [3, 6, 10, 20, 30, 45]) for (const a of angles) {
    const p = putt(h, ft / 3, a); n++; if (p.holed) made++; else miss.push(`${g} ${ft}ft @${Math.round(a * 57)}°`);
    assert.ok(p.near < 50, `no circling the hole (${g} ${ft}ft)`);
  }
  log(`well-read, well-paced putts holed: ${made}/${n}${miss.length ? ' — missed: ' + miss.join(', ') : ''}`);
  assert.ok(made >= n - 2);
});
await test('PUTTING: small mistakes are forgiven sometimes; real mistakes still miss', () => {
  const h = greenHole();
  const R = 0.55 * 0.9;
  const row = (label, opts, d = 10 / 3) => { const p = putt(h, d, Math.PI / 2, { read: false, ...opts }); log(`${label}: ${p.holed ? 'holed' : p.lip ? 'LIPPED OUT' : 'missed'} (finished ${p.past.toFixed(2)} yd away)`); return p; };
  const offGood = row('10 ft, 40 % of the cup off-centre, dying pace', { offYd: R * 0.4 });
  const offEdge = row('10 ft, catching the edge (80 % off), dying pace', { offYd: R * 0.8 });
  const offEdgeFirm = row('10 ft, catching the edge, firm (would finish ~10 ft past)', { offYd: R * 0.8, k: 2 });
  const centreFirm = row('10 ft, dead centre, firm (would finish ~5 ft past)', { k: 1.3 });
  const rammed = row('10 ft, dead centre, rammed (4× pace)', { k: 4 });
  const short = row('10 ft, dead centre, too soft (60 % pace)', { k: 0.6 });
  const wide = row('10 ft, missing the cup (1.4 cup-widths off)', { offYd: R * 1.4 });
  assert.ok(offGood.holed && offEdge.holed, 'slightly off-centre putts at a good pace drop');
  assert.ok(centreFirm.holed, 'a firm putt dead centre goes in');
  assert.ok(!offEdgeFirm.holed && offEdgeFirm.lip, 'firm AND off-centre lips out');
  assert.ok(!rammed.holed && rammed.past > 2, 'rammed putts run past');
  assert.ok(!short.holed && short.past > 0.3, 'soft putts stop short');
  assert.ok(!wide.holed, 'a putt that misses the hole misses');
  assert.ok(offEdgeFirm.near < 50, 'a lip-out spins out and away — no circling');
});
const BEFORE = process.env.BB_BEFORE || '/tmp/bb-before-v5';
await test('PUTTING: compared with before, a human-like putter (±3° read, ±12 % pace) holes more mid-range putts and lips out less', async () => {
  const rate = async (root) => {
    const PP = await import(`${root}/shared/physics.js`), CC = await import(`${root}/shared/courses.js`);
    const rng = PP.mulberry32(5), g = () => PP.gauss(rng); const out = {}; let lips = 0, tot = 0;
    for (const ft of [6, 10, 20, 30]) {
      const D = ft / 3; let made = 0, n = 0;
      for (const id of ['championship', 'r_augusta']) for (let i = 0; i < 18; i++) for (const k of [0, 1, 2]) {
        const h = CC.getHole(id, i), a = k * 2.1 + i, b = { x: h.pin.x + Math.cos(a) * D, y: h.pin.y + Math.sin(a) * D };
        if (!PP.SURF[PP.surfaceAt(h, b.x, b.y)]?.green) continue;
        const aPin = Math.atan2(h.pin.y - b.y, h.pin.x - b.x); const ok = [];
        for (let da = -0.6; da <= 0.6; da += 0.015) { const r = PP.simulateShot(h, b, { club: 'putter', angle: aPin + da, power: PP.puttPowerFor(h, b, aPin + da, D + 0.5) }, { noError: true }); if (r.result === 'holed') ok.push(da); }
        if (!ok.length) continue;
        const da = ok[Math.floor(ok.length / 2)], ang = aPin + da + (g() * 3 * Math.PI) / 180, pw = PP.puttPowerFor(h, b, aPin + da, D + 0.5) * (1 + g() * 0.12);
        const r = PP.simulateShot(h, b, { club: 'putter', angle: ang, power: Math.max(0.004, pw) }, { noError: true });
        n++; tot++; if (r.result === 'holed') made++; if (r.events.some((e) => e.type === 'lip')) lips++;
      }
      out[ft] = made / n;
    }
    return { out, lipRate: lips / tot };
  };
  const now = await rate('..');
  log(`now:    ${Object.entries(now.out).map(([f, v]) => `${f} ft ${Math.round(v * 100)}%`).join(' · ')} · lip-outs ${Math.round(now.lipRate * 100)}% of putts`);
  assert.ok(now.out[6] > 0.95 && now.out[10] > 0.8 && now.out[30] < 0.5, 'still a skill: long putts are far from automatic');
  if (existsSync(`${BEFORE}/shared/physics.js`)) {
    const before = await rate(BEFORE);
    log(`before: ${Object.entries(before.out).map(([f, v]) => `${f} ft ${Math.round(v * 100)}%`).join(' · ')} · lip-outs ${Math.round(before.lipRate * 100)}% of putts`);
    assert.ok(now.out[20] > before.out[20] && now.lipRate < before.lipRate * 0.75, 'fewer lip-outs, more fair drops');
  }
});

// =====================================================================
// SERVER: 20-player rooms & the Ryder Cup draft
// =====================================================================
const PORT = 3992, URL = `http://localhost:${PORT}`;
const srv = spawn(process.execPath, ['server/index.js'], { env: { ...process.env, PORT, BB_FAST: '1', DATA_DIR: '/tmp/bb-v6-test' }, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((r) => srv.stdout.on('data', (d) => d.toString().includes('running') && r()));
class Bot {
  constructor(name, { draft = true } = {}) {
    this.name = name; this.s = io(URL, { transports: ['websocket'], forceNew: true }); this.shots = []; this.drafts = []; this.ev = [];
    this.s.on('state', (st) => { this.st = st; this.fresh = true; });
    this.s.on('shot', (sh) => this.shots.push(sh));
    this.chats = []; this.s.on('chat', (m) => this.chats.push(m));
    this.s.on('cup:draft', (d) => this.drafts.push(d));
    this.s.on('cup:teams', (t) => { this.teams = t; this.ev.push('cup:teams'); });
    this.s.on('hole:start', (h) => { this.hole = h.hole; this.ev.push('hole:start'); });
    this.s.on('game:end', (e) => { this.final = e; this.ev.push('game:end'); });
    this.autoDraft = draft; this.playing = true;
    this.timer = setInterval(() => this.tick(), 30);
  }
  async tick() {
    if (this.busy || !this.st) return;
    const st = this.st, d = st.phase === 'draft' ? st.cup?.draft : null;
    if (d && this.autoDraft) {
      if (d.stage === 'drafting' && d.captains[d.turn] === this.id && d.pool.length) { this.busy = true; await call(this.s, 'draft:pick', d.pool[Math.floor(Math.random() * d.pool.length)]); this.busy = false; return; }
      if (d.stage === 'naming' && (d.captains.R === this.id || d.captains.B === this.id) && !this.named) { this.named = true; await call(this.s, 'draft:name', { name: `${this.name}'s Team` }); return; }
    }
    if (!this.playing || st.phase !== 'playing' || !this.hole || !this.fresh) return;
    const b = st.players.find((p) => p.id === this.id)?.ball;
    if (!b || b.done || b.sitout || (b.shared && b.turn !== this.id) || Date.now() < st.startAt || Date.now() < b.busyUntil) return;
    if (b.unitId && st.cup?.units?.find((u) => u.id === b.unitId)?.choosing) return;
    this.busy = true; this.fresh = false;
    await call(this.s, 'shot', botShot(this.hole, { x: b.x, y: b.y }));
    this.busy = false;
  }
  async create(settings) { const r = await call(this.s, 'room:create', { name: this.name, avatar: {}, settings }); this.id = r.you.id; this.token = r.you.token; this.code = r.state.code; return r; }
  async join(code, token) { const r = await call(this.s, 'room:join', { code, name: this.name, avatar: {}, token }); if (r.ok) { this.id = r.you.id; this.token = r.you.token; } return r; }
  until(fn, ms = 60000, what = 'condition') { return new Promise((res, rej) => { const t0 = Date.now(); const iv = setInterval(() => { if (fn()) { clearInterval(iv); res(); } else if (Date.now() - t0 > ms) { clearInterval(iv); rej(new Error(`${this.name} timed out waiting for ${what} (phase ${this.st?.phase})`)); } }, 25); }); }
  close() { clearInterval(this.timer); this.s.close(); }
}
async function room(n, settings, opts) {
  const bots = Array.from({ length: n }, (_, i) => new Bot(`G${i + 1}`, opts));
  await bots[0].create(settings);
  for (const b of bots.slice(1)) { const r = await b.join(bots[0].code); assert.ok(r.ok, r.error); }
  await sleep(120);
  return bots;
}

await test('20-PLAYER ROOM: 20 fit, the 21st is refused, everyone sees everyone and every shot, drop-outs rejoin, the round finishes', async () => {
  const bots = await room(20, { mode: 'classic', course: 'desert', holes: 2 });
  const extra = new Bot('G21');
  const r21 = await extra.join(bots[0].code);
  assert.equal(r21.ok, false); assert.match(r21.error, /full \(20 players max\)/); extra.close();
  await sleep(150);
  for (const b of bots) assert.equal(b.st.players.length, 20, 'every device lists all 20');
  assert.equal(bots[0].st.max, 20);
  assert.ok((await call(bots[0].s, 'game:start')).ok);
  await bots[0].until(() => bots[0].ev.includes('hole:start'), 10000, 'hole 1');
  // three golfers drop mid-round and come back with their tokens
  await sleep(600);
  const drop = bots.slice(5, 8), saved = drop.map((b) => ({ id: b.id, token: b.token, name: b.name }));
  for (const b of drop) b.close();
  await sleep(500);
  const back = saved.map((sv) => { const nb = new Bot(sv.name); return nb; });
  for (let i = 0; i < 3; i++) { const r = await back[i].join(bots[0].code, saved[i].token); assert.ok(r.ok); assert.equal(back[i].id, saved[i].id, 'reconnect keeps the same golfer'); }
  back.forEach((b) => { b.hole = bots[0].hole; });
  const all = [...bots.filter((b) => !drop.includes(b)), ...back];
  await bots[0].until(() => bots[0].final, 120000, 'end of round');
  assert.equal(bots[0].final.standings.length, 20, 'all 20 on the final leaderboard');
  // everyone saw the same shots (the ones fired while they were connected)
  const seen = (b) => new Set(b.shots.map((s) => `${s.pid}:${s.strokes ?? s.n ?? ''}:${s.pos?.x},${s.pos?.y}`));
  const ref = seen(bots[0]);
  for (const b of all.filter((x) => !back.includes(x))) assert.deepEqual([...seen(b)].sort(), [...ref].sort(), `${b.name} saw every shot`);
  log(`${ref.size} shots broadcast to 20 devices; ${bots[0].final.standings.filter((s) => s.total).length} golfers posted scores`);
  all.forEach((b) => b.close());
});

await test('CUP DRAFT: two different random captains; snake-order picks (R,B,B,R,R,B,B,R…); teams even or one apart — for 2, 3, 5, 8, 13 and 20 golfers', async () => {
  for (const n of [2, 3, 5, 8, 13, 20]) {
    const bots = await room(n, { mode: 'cup', course: 'tropical', holes: 1, cupFormat: 'quick' });
    bots.forEach((b) => (b.playing = false));
    assert.ok((await call(bots[0].s, 'game:start')).ok);
    await bots[0].until(() => bots[0].teams, 60000, 'team reveal');
    const caps = bots[0].drafts[0].draft.captains;
    assert.notEqual(caps.R, caps.B, 'two different captains');
    const picks = bots[0].teams.captains ? bots.at(-1).drafts.flatMap((d) => (d.type === 'pick' ? [d.pick] : [])) : [];
    assert.equal(picks.length, n - 2, 'everyone except the captains was drafted');
    picks.forEach((p, i) => assert.equal(p.team, ['R', 'B', 'B', 'R'][i % 4], `pick ${i + 1} follows the snake order (R,B,B,R,R,B,B,R…)`));
    picks.forEach((_, i) => { const r = picks.slice(0, i + 1).filter((q) => q.team === 'R').length; assert.ok(Math.abs(2 * r - (i + 1)) <= 1, 'teams stay within one golfer after every pick'); });
    assert.equal(new Set(picks.map((p) => p.pid)).size, picks.length, 'nobody drafted twice');
    const t = bots[0].teams.teams;
    assert.ok(Math.abs(t.R.length - t.B.length) <= 1 && t.R.length + t.B.length === n, `balanced (${t.R.length} v ${t.B.length})`);
    assert.ok(t.R[0] === caps.R && t.B[0] === caps.B, 'captains lead their teams');
    if (n === 2) assert.equal(bots[0].drafts.filter((d) => d.type === 'pick').length, 0, 'two golfers: no draft, one per team');
    await bots[0].until(() => bots.every((b) => b.teams), 5000, 'every device gets the reveal');
    for (const b of bots) assert.deepEqual(b.teams.teams, t, 'everyone saw the same draft');
    log(`${n} golfers → ${t.R.length} v ${t.B.length}; names "${bots[0].teams.names.R}" / "${bots[0].teams.names.B}"`);
    bots.forEach((b) => b.close());
  }
  // fairness: over many draws each golfer is a captain about equally often
  const counts = new Map();
  for (let k = 0; k < 24; k++) {
    const bots = await room(4, { mode: 'cup', course: 'tropical', holes: 1, cupFormat: 'quick', noDraft: false }, { draft: false });
    await call(bots[0].s, 'game:start'); await sleep(80);
    const caps = bots[0].st.cup.draft.captains;
    for (const id of [caps.R, caps.B]) { const i = bots.findIndex((b) => b.id === id); counts.set(i, (counts.get(i) || 0) + 1); }
    await call(bots[0].s, 'game:lobby');
    bots.forEach((b) => b.close());
  }
  log(`captain picks by seat over 24 draws (2 per draw): ${[0, 1, 2, 3].map((i) => counts.get(i) || 0).join(' / ')}`);
  for (const i of [0, 1, 2, 3]) assert.ok((counts.get(i) || 0) >= 4, 'every seat gets picked as captain');
});

await test('CUP DRAFT RULES: only the captain on the clock picks, from available golfers only; the server checks every pick', async () => {
  const bots = await room(6, { mode: 'cup', course: 'tropical', holes: 1, cupFormat: 'quick' }, { draft: false });
  assert.ok((await call(bots[0].s, 'game:start')).ok);
  await bots[0].until(() => bots[0].st?.cup?.draft?.stage === 'drafting', 5000, 'drafting');
  const d = bots[0].st.cup.draft, by = (id) => bots.find((b) => b.id === id);
  const red = by(d.captains.R), blue = by(d.captains.B), other = bots.find((b) => b.id !== d.captains.R && b.id !== d.captains.B);
  assert.match((await call(blue.s, 'draft:pick', d.pool[0])).error, /pick/i, 'blue cannot pick on red’s turn');
  assert.match((await call(other.s, 'draft:pick', d.pool[0])).error, /pick/i, 'a non-captain cannot pick');
  assert.match((await call(red.s, 'draft:pick', d.captains.R)).error, /already on a team/, 'no picking yourself');
  assert.match((await call(red.s, 'draft:pick', d.captains.B)).error, /already on a team/, 'no picking the other captain');
  assert.match((await call(red.s, 'draft:pick', 'nobody')).error, /not available/);
  const first = d.pool[0];
  assert.ok((await call(red.s, 'draft:pick', first)).ok);
  await sleep(60);
  assert.match((await call(blue.s, 'draft:pick', first)).error, /not available/, 'a drafted golfer cannot be picked again');
  // snake order: Blue now picks twice in a row (picks 2 and 3), then Red twice
  assert.equal(bots[0].st.cup.draft.turn, 'B'); assert.deepEqual(bots[0].st.cup.draft.order, ['B', 'B', 'R']);
  assert.match((await call(red.s, 'draft:pick', bots[0].st.cup.draft.pool[0])).error, /pick/i, 'red cannot pick at pick 2');
  assert.ok((await call(blue.s, 'draft:pick', bots[0].st.cup.draft.pool[0])).ok, 'blue pick 2'); await sleep(60);
  assert.equal(bots[0].st.cup.draft.turn, 'B', 'blue again at pick 3');
  assert.match((await call(red.s, 'draft:pick', bots[0].st.cup.draft.pool[0])).error, /pick/i, 'red cannot pick at pick 3');
  assert.ok((await call(blue.s, 'draft:pick', bots[0].st.cup.draft.pool[0])).ok, 'blue pick 3'); await sleep(60);
  assert.equal(bots[0].st.cup.draft.turn, 'R', 'back to red at pick 4');
  assert.match((await call(other.s, 'draft:name', { name: 'Hackers' })).error, /right after the draft|captains/, 'naming only after the draft, by captains');
  // a newcomer who arrives mid-draft watches; the draft is not disturbed
  const late = new Bot('Late', { draft: false }); const lr = await late.join(bots[0].code); assert.ok(lr.ok);
  await sleep(80);
  const dd = bots[0].st.cup.draft;
  assert.ok(!dd.pool.includes(late.id) && !dd.teams.R.includes(late.id) && !dd.teams.B.includes(late.id), 'late arrivals are spectators');
  // if a captain lets the clock run out, the pick is made for them (the draft never stalls)
  await bots[0].until(() => bots[0].st.cup.draft.stage !== 'drafting', 15000, 'auto-picks');
  assert.ok(bots[0].drafts.some((x) => x.type === 'pick' && x.pick.auto), 'auto-pick on a timed-out clock');
  // naming: both captains name & confirm → the Cup begins with those names
  assert.ok((await call(red.s, 'draft:name', { name: 'The Bombers' })).ok);
  assert.match((await call(blue.s, 'draft:name', { name: 'THE BOMBERS' })).error, /already has that name/);
  assert.match((await call(blue.s, 'draft:name', { name: 'x' })).error, /at least 2/);
  assert.ok((await call(blue.s, 'draft:name', { name: 'The Pin Seekers' })).ok);
  await bots[0].until(() => bots[0].teams, 5000, 'reveal');
  assert.deepEqual(bots[0].teams.names, { R: 'The Bombers', B: 'The Pin Seekers' });
  [...bots, late].forEach((b) => b.close());
});

await test('CUP DRAFT: a captain who drops on the clock gets a grace period, reconnects and picks; one who never comes back is replaced by the host', async () => {
  const bots = await room(7, { mode: 'cup', course: 'tropical', holes: 1, cupFormat: 'quick' }, { draft: false });
  assert.ok((await call(bots[0].s, 'game:start')).ok);
  await bots[0].until(() => bots[0].st?.cup?.draft?.stage === 'drafting', 5000, 'drafting');
  let d = bots[0].st.cup.draft;
  const red = bots.find((b) => b.id === d.captains.R);
  const obs = bots.find((b) => b !== red && b.id !== d.captains.B); // a neutral observer that stays connected
  const saved = { name: red.name, token: red.token, id: red.id };
  red.close(); await sleep(1500); // the 1.2 s test clock runs out → grace period instead of an auto-pick
  d = obs.st.cup.draft;
  assert.equal(d.picks.length, 0, 'no auto-pick while the captain is away (grace period)');
  assert.ok(d.grace, 'grace period running');
  const back = new Bot(saved.name, { draft: false });
  assert.ok((await back.join(obs.code || bots[0].code, saved.token)).ok); assert.equal(back.id, saved.id);
  await sleep(120);
  d = obs.st.cup.draft;
  assert.equal(d.captains.R, saved.id, 'still the captain after reconnecting');
  assert.ok((await call(back.s, 'draft:pick', d.pool[0])).ok, 'the reconnected captain picks');
  await sleep(100);
  // the blue captain now leaves for good; the host (whoever holds it now) appoints a replacement
  d = obs.st.cup.draft;
  const live = [...bots.filter((b) => b !== red), back];
  const blue = live.find((b) => b.id === d.captains.B);
  blue.close(); await sleep(150);
  const hostBot = live.find((b) => b !== blue && b.id === obs.st.hostId);
  d = obs.st.cup.draft;
  const cand = d.teams.B.find((x) => x !== d.captains.B) || d.pool[0];
  const r = await call(hostBot.s, 'draft:captain', { team: 'B', pid: cand });
  assert.ok(r.ok, r.error);
  await sleep(100);
  assert.equal(obs.st.cup.draft.captains.B, cand, 'the host appointed a new Blue captain');
  live.filter((b) => b !== blue).forEach((b) => { b.autoDraft = true; });
  await obs.until(() => obs.teams, 20000, 'draft completes');
  const t = obs.teams.teams;
  assert.ok(Math.abs(t.R.length - t.B.length) <= 1, 'teams stay balanced after the drop');
  // a player leaving outright mid-draft is handled too (covered: the server reassigns a captain automatically)
  live.forEach((b) => b.close());
});

await test('CUP DRAFT: a captain who leaves the room outright is replaced automatically by a teammate', async () => {
  const bots = await room(6, { mode: 'cup', course: 'tropical', holes: 1, cupFormat: 'quick' }, { draft: false });
  assert.ok((await call(bots[0].s, 'game:start')).ok);
  await bots[0].until(() => bots[0].st?.cup?.draft?.stage === 'drafting', 5000, 'drafting');
  let d = bots[0].st.cup.draft;
  const red = bots.find((b) => b.id === d.captains.R);
  assert.ok((await call(red.s, 'draft:pick', d.pool[0])).ok);
  await sleep(60);
  const obs = bots.find((b) => b !== red);
  await call(red.s, 'room:leave'); await sleep(150);
  d = obs.st.cup.draft;
  assert.ok(d.captains.R && d.captains.R !== red.id && d.teams.R.includes(d.captains.R), 'a Red teammate took over');
  assert.ok(!d.pool.includes(red.id) && !d.teams.R.includes(red.id), 'the leaver is gone from the draft');
  bots.forEach((b) => { b.autoDraft = true; });
  await obs.until(() => obs.teams, 20000, 'draft completes');
  bots.forEach((b) => b.close());
});

await test('CUP with an odd lobby (5 golfers): drafted 3 v 2, the extra golfer rests in rotation, team names appear in rounds, chat and the final result', async () => {
  const bots = await room(5, { mode: 'cup', course: 'tropical', holes: 1, cupFormat: 'quick' });
  assert.ok((await call(bots[0].s, 'game:start')).ok);
  await bots[0].until(() => bots[0].final, 120000, 'Cup finish');
  const st = bots[0].st, c = st.cup;
  assert.ok(c.names.R.endsWith("'s Team") && c.names.B.endsWith("'s Team"), 'custom names kept for the whole Cup');
  const restMsgs = bots[0].chats.filter((m) => m.sys && /Resting this round/.test(m.text)).map((m) => m.text);
  assert.ok(restMsgs.length >= 1, 'the extra golfer rests (announced)');
  log(restMsgs.join(' | '));
  assert.ok(bots[0].chats.some((m) => m.sys && m.text.includes(c.names.R) && m.text.includes(c.names.B)), 'team names used in the announcements');
  assert.ok(bots[0].final.cup, 'final is a Cup result');
  const big = c.teams.R.length > c.teams.B.length ? 'R' : 'B';
  assert.equal(c.teams[big].length, 3);
  log(`final: ${c.names.R} ${c.points.R} – ${c.points.B} ${c.names.B}; winner shown as "${bots[0].st.cup.winner === 'H' ? 'shared' : c.names[bots[0].st.cup.winner]}"`);
  bots.forEach((b) => b.close());
});

srv.kill();
console.log(failures ? `\n${failures} test(s) failed` : '\nAll 20-player, draft, shot-shape & putting tests passed ⛳');
process.exit(failures ? 1 : 0);
