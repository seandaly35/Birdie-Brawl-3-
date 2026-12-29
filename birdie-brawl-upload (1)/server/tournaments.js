// Birdie Brawl — multi-round tournaments.
// A tournament lives on the server (not in a room and not in anyone's browser): its settings,
// entrants, every hole score of every round, the cut and the result are saved to a JSON file in
// DATA_DIR after every change (atomic write: temp file + rename), so it survives the host leaving,
// players dropping and server restarts. Rooms are only "sessions" that play holes of the current
// round; scores are written here hole by hole.
//
// NOTE for hosting: DATA_DIR must be on a persistent disk (e.g. a Render disk mounted at /data with
// DATA_DIR=/data). On an ephemeral disk the file is lost on every redeploy/restart.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { COURSES, getHole } from '../shared/courses.js';

const DIR = process.env.DATA_DIR || path.resolve('data');
const FILE = path.join(DIR, 'tournaments.json');
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const MAX_TOURS = 500;
export const FIELD_MAX = 100;
export const CUT_RULES = {
  top50: { label: 'Top 50 and ties', n: () => 50 },
  top65: { label: 'Top 65 and ties', n: () => 65 },
  top70: { label: 'Top 70 and ties', n: () => 70 },
  half: { label: 'Top 50% of the field', n: (field) => Math.ceil(field / 2) },
  custom: { label: 'Top N', n: (_f, c) => c.n },
};
export const TIE_RULES = { playoff: 'Sudden-death playoff', countback: 'Card countback (last round, back 9, 6, 3, 1)', share: 'Share the title' };
// the cut is made on the cumulative 36-hole score after round 2 (so tournaments need 3+ rounds)
export const CUT_ROUND = 2;
export const FORMATS = { stroke: 'Stroke play', stableford: 'Stableford points' };

const now = () => Date.now();
const clean = (s, max) => String(s ?? '').replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, max);
const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const eq = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
export const stablefordPoints = (strokes, par) => Math.max(0, 2 + par - strokes);
export const capFor = (par) => par + 5;

// ---------------------------------------------------------------- storage
let db = { v: 1, list: {} };
try { db = JSON.parse(fs.readFileSync(FILE, 'utf8')); if (!db.list) db = { v: 1, list: {} }; } catch { /* first run */ }
let saveTimer = null;
function writeNow() {
  clearTimeout(saveTimer); saveTimer = null;
  try {
    fs.mkdirSync(DIR, { recursive: true });
    const tmp = `${FILE}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(db));
    fs.renameSync(tmp, FILE);
  } catch (e) { console.warn('tournament save failed', e.message); }
}
function save() { if (!saveTimer) saveTimer = setTimeout(writeNow, 150); }
for (const sig of ['SIGTERM', 'SIGINT']) process.once(sig, () => { if (saveTimer) writeNow(); process.exit(0); });
process.once('beforeExit', () => { if (saveTimer) writeNow(); });

// ---------------------------------------------------------------- helpers
export function parsOf(T) {
  if (!T._pars) T._pars = Array.from({ length: T.holes }, (_, i) => getHole(T.course, i).par);
  return T._pars;
}
function roundTotals(T, p, r) {
  const pars = parsOf(T), card = p.rounds[r] || [];
  let strokes = 0, par = 0, pts = 0, thru = 0;
  for (let i = 0; i < T.holes; i++) if (card[i] != null) { strokes += card[i]; par += pars[i]; pts += stablefordPoints(card[i], pars[i]); thru++; }
  return { strokes, par, pts, thru, complete: thru === T.holes };
}
export function totals(T, p) {
  let strokes = 0, par = 0, pts = 0; const per = [];
  for (let r = 0; r < T.rounds; r++) { const t = roundTotals(T, p, r); per.push(t); strokes += t.strokes; par += t.par; pts += t.pts; }
  return { strokes, toPar: strokes - par, pts, per };
}
// lower is better (stableford is negated so the same comparator works)
const scoreKey = (T, t) => (T.format === 'stableford' ? -t.pts : t.toPar);
// countback: final round, then back 9, 6, 3, last hole of the final round (lower strokes wins)
function countbackKeys(T, p) {
  const r = Math.min(T.round, T.rounds) - 1, card = p.rounds[r] || [], pars = parsOf(T), n = T.holes;
  const seg = (k) => { let s = 0; for (let i = Math.max(0, n - k); i < n; i++) s += T.format === 'stableford' ? -stablefordPoints(card[i] ?? capFor(pars[i]), pars[i]) : (card[i] ?? capFor(pars[i])); return s; };
  return [seg(n), seg(Math.min(9, n)), seg(Math.min(6, n)), seg(Math.min(3, n)), seg(1)];
}
const cmpKeys = (a, b) => { for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i]; return 0; };
export function cutLabel(c) { if (!c?.on) return 'No cut'; return c.rule === 'custom' ? `Top ${c.n}${c.ties !== false ? ' and ties' : ''}` : CUT_RULES[c.rule].label; }

// ---------------------------------------------------------------- leaderboard
export function leaderboard(T) {
  const rows = T.players.map((p) => {
    const t = totals(T, p), cur = t.per[Math.min(T.round, T.rounds) - 1];
    return { p, t, key: scoreKey(T, t), started: t.per.some((x) => x.thru > 0), cur };
  });
  const group = (r) => (r.p.status === 'active' ? 0 : r.p.status === 'cut' ? 1 : 2);
  rows.sort((a, b) => group(a) - group(b) || (a.started === b.started ? 0 : a.started ? -1 : 1) || a.key - b.key || a.p.joined - b.p.joined);
  const leader = rows.find((r) => r.started && r.p.status === 'active') || rows.find((r) => r.started);
  let lastKey = null, lastPos = 0, lastGroup = -1;
  const winners = new Set(T.winners || []);
  const out = rows.map((r, k) => {
    const g = group(r);
    let pos = null;
    if (r.started && g === 0) { pos = r.key === lastKey && g === lastGroup ? lastPos : k + 1; lastKey = r.key; lastPos = pos; lastGroup = g; }
    if (T.status === 'complete' && winners.size && g === 0) { if (winners.has(r.p.id)) pos = 1; else if (pos === 1) pos = 1 + winners.size; }
    const cur = r.cur;
    const roundStatus = r.p.status === 'cut' ? 'CUT' : r.p.status === 'wd' ? 'WD'
      : T.status === 'complete' ? 'F' : cur.complete ? 'F' : cur.thru > 0 ? `Thru ${cur.thru}` : 'Not started';
    return {
      id: r.p.id, name: r.p.name, color: r.p.color, status: r.p.status,
      rounds: r.t.per.map((x) => (x.thru ? { s: x.strokes, toPar: x.strokes - x.par, pts: x.pts, thru: x.thru, done: x.complete } : null)),
      strokes: r.t.strokes, toPar: r.t.toPar, pts: r.t.pts, started: r.started, pos, roundStatus,
      cut: T.cutInfo?.applied && T.cut?.on ? (r.p.status === 'cut' ? 'MISSED CUT' : r.p.status === 'active' ? 'CUT MADE' : null) : null,
      winner: winners.has(r.p.id), cutPos: r.p.cutPos || null,
    };
  });
  // tied positions get a "T"
  const count = {}; for (const r of out) if (r.pos) count[r.pos] = (count[r.pos] || 0) + 1;
  const lead = leader ? scoreKey(T, leader.t) : null;
  for (const r of out) {
    r.posLabel = r.pos ? (count[r.pos] > 1 && !(T.status === 'complete' && r.winner && (T.winners || []).length === 1) ? `T${r.pos}` : String(r.pos)) : r.status === 'cut' ? 'CUT' : r.status === 'wd' ? 'WD' : '—';
    const mine = T.format === 'stableford' ? -r.pts : r.toPar;
    r.behind = r.started && lead !== null && r.status === 'active' ? mine - lead : null;
  }
  return out;
}

// ---------------------------------------------------------------- public view (never leaks keys)
export function publicView(T) {
  const c = COURSES[T.course];
  return {
    id: T.id, name: T.name, course: T.course, courseName: c?.name || T.course, courseEmoji: c?.emoji || '⛳', location: c?.location || null,
    basedOn: c?.real ? (c.location || '') : null, coursePar: parsOf(T).reduce((a, b) => a + b, 0), courseYards: c?.yards || null,
    rounds: T.rounds, holes: T.holes, field: T.field, format: T.format, formatLabel: FORMATS[T.format],
    cut: T.cut, cutLabel: cutLabel(T.cut), tie: T.tie, tieLabel: TIE_RULES[T.tie],
    status: T.status, round: T.round, pars: parsOf(T), entrants: T.players.length,
    cutInfo: T.cutInfo || null, playoff: T.playoff ? { ids: T.playoff.alive, holes: T.playoff.holes, n: T.playoff.holes.length } : null,
    winners: T.winners || [], resultText: T.resultText || null,
    leaderboard: leaderboard(T), log: T.log.slice(-30), created: T.created, updated: T.updated, completedAt: T.completedAt || null,
    hostName: T.players.find((p) => p.id === T.hostPid)?.name || null,
  };
}
export function summary(T) {
  const lb = leaderboard(T);
  return { id: T.id, name: T.name, courseName: COURSES[T.course]?.name || T.course, courseEmoji: COURSES[T.course]?.emoji || '⛳', status: T.status, round: T.round, rounds: T.rounds, entrants: T.players.length, leader: lb.find((r) => r.pos === 1)?.name || null, winners: (T.winners || []).map((id) => T.players.find((p) => p.id === id)?.name).filter(Boolean), updated: T.updated, created: T.created };
}

// ---------------------------------------------------------------- settings
export function cleanSettings(s, prev = {}) {
  s = s || {};
  const course = COURSES[s.course] && !COURSES[s.course].mini ? s.course : prev.course || 'r_augusta';
  const rounds = [2, 3, 4].includes(Number(s.rounds)) ? Number(s.rounds) : prev.rounds || 4;
  const holes = [9, 18].includes(Number(s.holes)) ? Number(s.holes) : prev.holes || 18;
  const field = Math.max(2, Math.min(FIELD_MAX, Math.round(Number(s.field) || prev.field || 20)));
  const format = FORMATS[s.format] ? s.format : prev.format || 'stroke';
  const ci = s.cut || {};
  const cut = {
    on: ci.on === undefined ? (prev.cut ? prev.cut.on : true) : !!ci.on,
    rule: CUT_RULES[ci.rule] ? ci.rule : prev.cut?.rule || 'half',
    n: Math.max(1, Math.min(FIELD_MAX, Math.round(Number(ci.n) || prev.cut?.n || 10))),
    ties: ci.ties === undefined ? (prev.cut ? prev.cut.ties !== false : true) : !!ci.ties,
  };
  if (rounds <= CUT_ROUND) cut.on = false; // nothing left to cut for
  const tie = TIE_RULES[s.tie] ? s.tie : prev.tie || 'playoff';
  const name = clean(s.name, 40) || prev.name || `${COURSES[course].name} Championship`;
  return { name, course, rounds, holes, field, format, cut, tie };
}

// ---------------------------------------------------------------- the tournament service
const listeners = new Set();
function emit(T, events = []) { T.updated = now(); save(); for (const fn of listeners) { try { fn(T, events); } catch (e) { console.error(e); } } }
function log(T, text) { T.log.push({ t: now(), text }); if (T.log.length > 200) T.log.splice(0, T.log.length - 200); }
function newId() {
  for (let i = 0; i < 1000; i++) { let c = ''; for (let k = 0; k < 6; k++) c += CODE_CHARS[crypto.randomInt(CODE_CHARS.length)]; if (!db.list[c]) return c; }
  throw new Error('no ids');
}
function prune() {
  const ids = Object.keys(db.list); if (ids.length < MAX_TOURS) return;
  const done = ids.map((id) => db.list[id]).filter((t) => t.status === 'complete').sort((a, b) => a.updated - b.updated);
  while (Object.keys(db.list).length >= MAX_TOURS && done.length) delete db.list[done.shift().id];
}
const freshCard = (T) => Array.from({ length: T.rounds }, () => Array(T.holes).fill(null));
const mkPin = () => String(crypto.randomInt(10000)).padStart(4, '0');

export const tours = {
  onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  get(id) { return db.list[String(id || '').toUpperCase().replace(/[^A-Z0-9]/g, '')] || null; },
  all() { return Object.values(db.list); },
  flush: writeNow,
  _reset() { db = { v: 1, list: {} }; writeNow(); }, // tests only

  create(settings, host) {
    prune();
    const s = cleanSettings(settings);
    const T = { id: newId(), ...s, status: 'open', round: 1, players: [], log: [], created: now(), updated: now(), cutInfo: null, playoff: null, winners: [], hostKey: null, hostPid: null };
    const hostKey = crypto.randomBytes(16).toString('hex');
    T.hostKey = sha(hostKey);
    db.list[T.id] = T;
    log(T, `🏆 ${T.name} created — ${T.rounds} rounds on ${COURSES[T.course].name}`);
    const entry = host?.name ? this.register(T, host) : null;
    if (entry?.ok) T.hostPid = entry.player.id;
    emit(T, [{ type: 'created' }]);
    return { T, hostKey, entry };
  },
  isHost(T, key) { return !!(T && key && eq(sha(key), T.hostKey)); },

  register(T, { name, color }) {
    if (T.status === 'complete') return { error: 'This tournament is over.' };
    if (T.round > 1 || T.cutInfo?.applied) return { error: 'Entries closed after the first round.' };
    if (T.players.length >= T.field) return { error: `The field is full (${T.field} players).` };
    const nm = clean(name, 16);
    if (!nm) return { error: 'Enter your name.' };
    if (T.players.some((p) => p.name.toLowerCase() === nm.toLowerCase())) return { error: `"${nm}" is already entered. Use "Rejoin" with your PIN if this is you.` };
    const key = crypto.randomBytes(16).toString('hex'), pin = mkPin();
    const p = { id: crypto.randomUUID().slice(0, 8), name: nm, color: /^#[0-9a-f]{6}$/i.test(color || '') ? color : '#1ec9ff', key: sha(key), pin: sha(`${T.id}:${pin}`), joined: now(), status: 'active', rounds: freshCard(T), tries: [] };
    T.players.push(p);
    log(T, `👋 ${p.name} entered`);
    emit(T, [{ type: 'entry', name: p.name }]);
    return { ok: true, player: p, key, pin };
  },
  // identify a player by their device key, or by name + PIN from another device (rate limited)
  auth(T, { key, name, pin }) {
    if (!T) return { error: 'Tournament not found.' };
    if (key) { const h = sha(key); const p = T.players.find((x) => eq(x.key, h)); if (p) return { player: p }; }
    if (name && pin) {
      const p = T.players.find((x) => x.name.toLowerCase() === clean(name, 16).toLowerCase());
      if (!p) return { error: 'No entrant with that name.' };
      p.tries = (p.tries || []).filter((t) => now() - t < 10 * 60_000);
      if (p.tries.length >= 6) return { error: 'Too many wrong PINs — try again in 10 minutes.' };
      if (!eq(sha(`${T.id}:${String(pin).replace(/\D/g, '')}`), p.pin)) { p.tries.push(now()); save(); return { error: 'Wrong PIN.' }; }
      const k = crypto.randomBytes(16).toString('hex'); p.key = sha(k); p.tries = []; save(); // new device key (old device signs out)
      return { player: p, key: k };
    }
    return { error: 'Not entered in this tournament.' };
  },

  updateSettings(T, s) {
    if (T.players.some((p) => p.rounds.some((r) => r.some((x) => x != null)))) {
      // once play has started only the cut and the tie-break can change (and only before round 3)
      if (T.round > CUT_ROUND && T.players.some((p) => p.rounds[CUT_ROUND]?.some((x) => x != null))) return { error: `Round ${CUT_ROUND + 1} has started — settings are locked.` };
      const n = cleanSettings({ ...T, cut: s.cut, tie: s.tie }, T);
      T.cut = n.cut; T.tie = n.tie;
      if (T.cutInfo?.applied) this.applyCut(T, true);
      log(T, `⚙️ Host changed the cut to ${cutLabel(T.cut)}`);
      emit(T, [{ type: 'settings' }]);
      return { ok: true };
    }
    const n = cleanSettings(s, T);
    const reshape = n.rounds !== T.rounds || n.holes !== T.holes || n.course !== T.course;
    Object.assign(T, n); delete T._pars;
    if (reshape) for (const p of T.players) p.rounds = freshCard(T);
    if (T.players.length > T.field) T.field = T.players.length;
    log(T, '⚙️ Host updated the tournament settings');
    emit(T, [{ type: 'settings' }]);
    return { ok: true };
  },

  // hole indices of the current round this player still has to play
  pending(T, p) {
    if (!p || p.status !== 'active' || T.status === 'complete') return [];
    if (T.status === 'playoff') return T.playoff.alive.includes(p.id) ? [T.playoff.seq[T.playoff.holes.length % T.playoff.seq.length]] : [];
    const card = p.rounds[T.round - 1];
    return card.map((s, i) => (s == null ? i : -1)).filter((i) => i >= 0);
  },

  // record a hole: returns null or an error string; triggers round/cut/finish transitions
  recordHole(T, pid, holeIdx, strokes, { playoff = false } = {}) {
    const p = T.players.find((x) => x.id === pid);
    if (!p || p.status !== 'active') return 'Not an active player.';
    strokes = Math.max(1, Math.min(capFor(parsOf(T)[holeIdx] || 4), Math.round(Number(strokes) || 0)));
    if (playoff) {
      if (T.status !== 'playoff' || !T.playoff.alive.includes(pid)) return 'Not in the playoff.';
      const cur = T.playoff.holes[T.playoff.holes.length - 1];
      if (!cur || cur.done || cur.hole !== holeIdx) return 'No playoff hole running.';
      if (cur.scores[pid] != null) return 'Already recorded.';
      cur.scores[pid] = strokes;
      this.checkPlayoffHole(T);
      return null;
    }
    if (T.status === 'complete' || T.status === 'playoff') return 'This round is closed.';
    const card = p.rounds[T.round - 1];
    if (!card || holeIdx < 0 || holeIdx >= T.holes) return 'Bad hole.';
    if (card[holeIdx] != null) return 'Already recorded.'; // a hole can never be replayed
    card[holeIdx] = strokes;
    const events = [{ type: 'score', pid, round: T.round, hole: holeIdx, strokes }];
    const rt = roundTotals(T, p, T.round - 1);
    if (rt.complete) { log(T, `✅ ${p.name} finished round ${T.round}: ${T.format === 'stableford' ? `${rt.pts} pts` : `${rt.strokes} (${fmtPar(rt.strokes - rt.par)})`}`); events.push({ type: 'roundCard', pid, round: T.round }); }
    emit(T, events);
    this.maybeAdvance(T);
    return null;
  },
  roundComplete(T) { return T.players.filter((p) => p.status === 'active').every((p) => p.rounds[T.round - 1].every((s) => s != null)); },
  maybeAdvance(T) { if (T.status === 'open' || T.status === 'playing') if (this.roundComplete(T) && T.players.some((p) => p.status === 'active')) this.advance(T); },

  // host closes the round early: unplayed holes are entered as pick-ups (par + 5); anyone who
  // never teed off in round 1 is withdrawn
  closeRound(T) {
    if (T.status !== 'open' && T.status !== 'playing') return 'No round in progress.';
    const pars = parsOf(T);
    for (const p of T.players.filter((x) => x.status === 'active')) {
      const card = p.rounds[T.round - 1];
      if (T.round === 1 && card.every((s) => s == null)) { p.status = 'wd'; log(T, `🚪 ${p.name} withdrew (no round 1 score)`); continue; }
      for (let i = 0; i < T.holes; i++) if (card[i] == null) card[i] = capFor(pars[i]);
    }
    log(T, `⏹️ Host closed round ${T.round}`);
    if (!T.players.some((p) => p.status === 'active')) { T.status = 'complete'; T.completedAt = now(); T.resultText = 'No finishers.'; emit(T, [{ type: 'complete' }]); return null; }
    this.advance(T);
    return null;
  },

  advance(T) {
    const r = T.round, events = [{ type: 'roundEnd', round: r }];
    log(T, `🏁 Round ${r} complete`);
    if (r === CUT_ROUND && T.cut?.on && T.rounds > CUT_ROUND) { const c = this.applyCut(T); events.push({ type: 'cut', ...c }); }
    if (r < T.rounds) {
      T.round = r + 1; T.status = 'playing';
      log(T, `▶️ Round ${T.round} is open`);
      events.push({ type: 'roundStart', round: T.round });
      emit(T, events);
      return;
    }
    this.finish(T, events);
  },

  applyCut(T, quiet = false) {
    const pool = T.players.filter((p) => p.status === 'active' || (quiet && p.status === 'cut'));
    for (const p of pool) p.status = 'active';
    const ranked = pool.map((p) => ({ p, k: scoreKey(T, totals(T, p)), cb: countbackKeys({ ...T, round: CUT_ROUND }, p) }))
      .sort((a, b) => a.k - b.k || cmpKeys(a.cb, b.cb));
    const N = Math.max(1, CUT_RULES[T.cut.rule].n(ranked.length, T.cut));
    let made;
    if (N >= ranked.length) made = ranked;
    else if (T.cut.ties !== false) { const line = ranked[N - 1].k; made = ranked.filter((x) => x.k <= line); }
    else made = ranked.slice(0, N);
    const keep = new Set(made.map((x) => x.p.id));
    // everyone keeps the 36-hole position they had when the cut was made
    ranked.forEach((x, i) => { const first = ranked.findIndex((y) => y.k === x.k); const tied = ranked.filter((y) => y.k === x.k).length > 1; x.p.cutPos = `${tied ? 'T' : ''}${first + 1}`; });
    for (const x of ranked) x.p.status = keep.has(x.p.id) ? 'active' : 'cut';
    const lineK = made[made.length - 1]?.k ?? 0;
    T.cutInfo = { applied: true, after: CUT_ROUND, rule: cutLabel(T.cut), n: N, made: made.length, missed: ranked.length - made.length, line: T.format === 'stableford' ? -lineK : lineK, format: T.format };
    if (!quiet) log(T, `✂️ The 36-hole cut (${T.cutInfo.rule}) fell at ${T.format === 'stableford' ? `${T.cutInfo.line} pts` : fmtPar(lineK)}: ${made.length} made it, ${T.cutInfo.missed} missed`);
    return T.cutInfo;
  },

  finish(T, events = []) {
    const act = T.players.filter((p) => p.status === 'active');
    const ranked = act.map((p) => ({ p, k: scoreKey(T, totals(T, p)) })).sort((a, b) => a.k - b.k);
    const best = ranked[0]?.k;
    const tied = ranked.filter((x) => x.k === best).map((x) => x.p);
    if (tied.length > 1 && T.tie === 'playoff') {
      T.status = 'playoff';
      const last = T.holes - 1;
      T.playoff = { alive: tied.map((p) => p.id), seq: [last, ...Array.from({ length: T.holes - 1 }, (_, i) => i)], holes: [] };
      log(T, `⚔️ ${tied.map((p) => p.name).join(' & ')} tied at ${fmtScore(T, best)} — sudden-death playoff!`);
      events.push({ type: 'playoff', names: tied.map((p) => p.name) });
      emit(T, events);
      return;
    }
    let winners = tied;
    if (tied.length > 1 && T.tie === 'countback') {
      const cb = tied.map((p) => ({ p, cb: countbackKeys(T, p) })).sort((a, b) => cmpKeys(a.cb, b.cb));
      winners = cb.filter((x) => cmpKeys(x.cb, cb[0].cb) === 0).map((x) => x.p);
      log(T, `🧮 Tie broken on countback`);
    }
    this.crown(T, winners, events, tied.length > 1 && winners.length > 1 ? 'share' : null);
  },
  crown(T, winners, events = [], how = null) {
    T.status = 'complete'; T.completedAt = now();
    T.winners = winners.map((p) => p.id);
    const names = winners.map((p) => p.name);
    T.resultText = winners.length > 1 ? `🤝 ${names.join(' & ')} share the title` : `🏆 ${names[0]} wins ${T.name}!`;
    log(T, T.resultText);
    events.push({ type: 'complete', winners: names, how });
    emit(T, events);
  },

  // ---- playoff: the room asks for the next hole, records each player, then checks the hole ----
  startPlayoffHole(T) {
    if (T.status !== 'playoff') return null;
    const cur = T.playoff.holes[T.playoff.holes.length - 1];
    if (cur && !cur.done) return cur.hole;
    const hole = T.playoff.seq[T.playoff.holes.length % T.playoff.seq.length];
    T.playoff.holes.push({ hole, scores: {}, done: false });
    log(T, `⚔️ Playoff hole ${T.playoff.holes.length}: the ${ordinal(hole + 1)}`);
    emit(T, [{ type: 'playoffHole', hole }]);
    return hole;
  },
  // a playoff hole ends when every survivor has a score (players missing it are given par + 5)
  checkPlayoffHole(T, force = false) {
    const cur = T.playoff?.holes[T.playoff.holes.length - 1];
    if (!cur || cur.done) return;
    const alive = T.playoff.alive;
    if (!force && alive.some((id) => cur.scores[id] == null)) return;
    for (const id of alive) if (cur.scores[id] == null) cur.scores[id] = capFor(parsOf(T)[cur.hole]);
    cur.done = true;
    const low = Math.min(...alive.map((id) => cur.scores[id]));
    const still = alive.filter((id) => cur.scores[id] === low);
    if (still.length === 1) { const w = T.players.find((p) => p.id === still[0]); log(T, `⚔️ ${w.name} wins the playoff on hole ${T.playoff.holes.length}`); return this.crown(T, [w], [], 'playoff'); }
    T.playoff.alive = still;
    log(T, `⚔️ Still tied after playoff hole ${T.playoff.holes.length}: ${still.map((id) => T.players.find((p) => p.id === id).name).join(' & ')}`);
    emit(T, [{ type: 'playoffTied' }]);
  },
  resolveTie(T, how) { // host fallback when a playoff can't be played
    if (T.status !== 'playoff') return 'No playoff running.';
    const tied = T.playoff.alive.map((id) => T.players.find((p) => p.id === id));
    if (how === 'share') { this.crown(T, tied, [], 'share'); return null; }
    const cb = tied.map((p) => ({ p, cb: countbackKeys(T, p) })).sort((a, b) => cmpKeys(a.cb, b.cb));
    const w = cb.filter((x) => cmpKeys(x.cb, cb[0].cb) === 0).map((x) => x.p);
    log(T, '🧮 Host settled the playoff on countback');
    this.crown(T, w, [], 'countback');
    return null;
  },

  // host restarts: every score is wiped and everyone (including cut players) is back in
  restart(T) {
    for (const p of T.players) { p.rounds = freshCard(T); p.cutPos = null; if (p.status !== 'removed') p.status = 'active'; }
    Object.assign(T, { status: 'open', round: 1, cutInfo: null, playoff: null, winners: [], resultText: null, completedAt: null });
    log(T, '🔄 Host restarted the tournament — all scores cleared');
    emit(T, [{ type: 'restart' }]);
  },
  reinstate(T, pid) {
    const p = T.players.find((x) => x.id === pid);
    if (!p || p.status !== 'cut') return 'That player is not cut.';
    if (T.round > CUT_ROUND + 1 || T.status === 'complete' || T.players.some((x) => x.rounds[CUT_ROUND]?.some((v) => v != null))) return 'Too late to reinstate — round 3 has started.';
    p.status = 'active'; log(T, `↩️ Host reinstated ${p.name}`); emit(T, [{ type: 'settings' }]); return null;
  },
  removePlayer(T, pid) {
    const i = T.players.findIndex((x) => x.id === pid);
    if (i < 0) return 'No such player.';
    const [p] = T.players.splice(i, 1);
    log(T, `🚪 ${p.name} was removed by the host`);
    emit(T, [{ type: 'settings' }]);
    this.maybeAdvance(T);
    return null;
  },
  remove(T) { delete db.list[T.id]; emit(T, [{ type: 'deleted' }]); },
};

export const fmtPar = (d) => (d === 0 ? 'E' : d > 0 ? `+${d}` : String(d));
const fmtScore = (T, k) => (T.format === 'stableford' ? `${-k} pts` : fmtPar(k));
const ordinal = (n) => `${n}${['th', 'st', 'nd', 'rd'][(n % 100 > 10 && n % 100 < 14) ? 0 : n % 10] || 'th'}`;
