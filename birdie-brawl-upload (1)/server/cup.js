// The Birdie Cup — Ryder Cup-style team competition (server-authoritative).
import crypto from 'node:crypto';
import { getHole, getCTPHole, getDriveHole, FULL_COURSES, COURSES } from '../shared/courses.js';
import { surfaceAt, SURF } from '../shared/physics.js';
import { CUP_FORMATS, CUP_PRESETS, CUP_NAME, TEAMS, presetFormats, matchStatus, finaleOrder } from '../shared/cup.js';

const FAST = process.env.BB_FAST === '1';
const REVEAL_MS = FAST ? 250 : 10_500;
const ROUND_INTRO_MS = FAST ? 150 : 8_000;
const ROUND_END_MS = FAST ? 250 : 9_000;
const CHOOSE_MS = FAST ? 400 : 15_000;
const TURN_MS = FAST ? 1_500 : 45_000; // shot clock for whoever the team is waiting on
const PLAYOFF_MAX = 6;
// team draft
const CAPTAINS_MS = FAST ? 200 : 6_500;   // captain announcement
const PICK_MS = FAST ? 1_200 : 35_000;    // a captain's pick clock
const GRACE_MS = FAST ? 3_000 : 45_000;   // extra time if the captain on the clock has dropped
const NAME_MS = FAST ? 1_500 : 50_000;    // naming the teams
const cleanName = (s) => String(s ?? '').replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 24);

const require0 = (n) => crypto.randomInt(n);
// Snake draft: Red, Blue, Blue, Red, Red, Blue, Blue, Red… (the order reverses after every pair of picks)
export const snakeSide = (n) => ['R', 'B', 'B', 'R'][n % 4];
const shuffle = (arr) => { const a = [...arr]; for (let i = a.length - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const key = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);
const other = (s) => (s === 'R' ? 'B' : 'R');

export class Cup {
  constructor(room) {
    this.room = room;
    const s = room.settings;
    this.preset = CUP_PRESETS[s.cupFormat] ? s.cupFormat : 'full';
    this.formats = finaleOrder(Array.isArray(s.formats) && s.formats.length ? s.formats.filter((f) => CUP_FORMATS[f]) : presetFormats(this.preset, () => crypto.randomInt(1e6) / 1e6));
    this.holesPerRound = s.holes;
    this.courseMode = s.course; // a course id, or 'rotate'
    this.courseOffset = crypto.randomInt(FULL_COURSES.length);
    this.teams = { R: [], B: [] };
    this.points = { R: 0, B: 0 };
    this.rounds = [];
    this.roundIdx = -1;
    this.round = null;
    this.units = new Map();
    this.partners = new Map();
    this.opponents = new Map();
    this.stats = new Map();
    this.playoff = false;
    this.winner = null;
    this.sub = 'reveal';
    this.forceTie = false;
    this.names = { R: TEAMS.R.name, B: TEAMS.B.name };
    this.draft = null;
  }
  tn(side) { return this.names?.[side] || TEAMS[side].name; }
  dispose() { clearTimeout(this._pickTimer); clearTimeout(this._nameTimer); this.disposed = true; }

  // ---------- captains & team draft ----------
  // Two captains are drawn at random (crypto RNG, never the same person). Red picks first, then the
  // captains pick in snake order (R, B, B, R, R, B…) until everyone is on a team (teams end up equal, or one apart). Then each captain
  // names their team and the Cup begins. The server checks every pick; only the captain on the clock
  // can pick, only from players still available.
  beginDraft() {
    const room = this.room;
    const ids = shuffle(room.connectedPlayers().map((p) => p.id));
    const [cR, cB] = ids;
    this.teams = { R: [cR], B: [cB] };
    this.draft = { stage: 'captains', captains: { R: cR, B: cB }, pool: ids.slice(2), picks: [], turn: 'R', deadline: 0, graceUsed: false, names: { R: '', B: '' }, confirmed: { R: false, B: false }, startedAt: Date.now() };
    for (const p of room.playersList()) { p.team = p.id === cR ? 'R' : p.id === cB ? 'B' : null; p.spectator = !ids.includes(p.id); p.ball = null; }
    this.sub = 'draft';
    room.phase = 'draft';
    room.emit('cup:draft', { type: 'captains', draft: this.publicDraft(), ms: CAPTAINS_MS });
    room.sysChat(`🎙️ Captains: ${TEAMS.R.emoji} ${room.players.get(cR)?.name} (Red) and ${TEAMS.B.emoji} ${room.players.get(cB)?.name} (Blue).${ids.length > 2 ? ' Red picks first!' : ''}`);
    room.broadcastState();
    room.later(() => this.afterCaptains(), CAPTAINS_MS);
  }
  afterCaptains() {
    const d = this.draft; if (!d || d.stage !== 'captains' || this.disposed) return;
    if (d.pool.length) { d.stage = 'drafting'; this.armPickClock(); this.room.emit('cup:draft', { type: 'turn', draft: this.publicDraft() }); }
    else this.beginNaming(); // two golfers: one captain per team, no draft needed
    this.room.broadcastState();
  }
  armPickClock(extra = 0) {
    const d = this.draft;
    clearTimeout(this._pickTimer);
    d.deadline = Date.now() + PICK_MS + extra;
    const n = d.picks.length;
    this._pickTimer = setTimeout(() => this.pickTimeout(n), PICK_MS + extra + 30);
  }
  pickTimeout(n) {
    const d = this.draft; if (!d || d.stage !== 'drafting' || d.picks.length !== n || this.disposed) return;
    const cap = this.room.players.get(d.captains[d.turn]);
    if (cap && !cap.connected && !d.graceUsed) { // give a dropped captain a chance to come back
      d.graceUsed = true; this.armPickClock(GRACE_MS - PICK_MS);
      this.room.sysChat(`⏳ ${cap.name} (captain) has dropped — waiting for them to reconnect. The host can pick for them or name a new captain.`);
      this.room.emit('cup:draft', { type: 'turn', draft: this.publicDraft() }); this.room.broadcastState();
      return;
    }
    this.doPick(d.pool[require0(d.pool.length)], { auto: true });
  }
  // a pick from a client: the captain on the clock (or the host, if that captain has dropped)
  draftPick(pid, target) {
    const d = this.draft, room = this.room;
    if (!d || d.stage !== 'drafting') return 'The draft is not open.';
    const capId = d.captains[d.turn], cap = room.players.get(capId);
    const hostCovering = pid === room.hostId && pid !== capId && cap && !cap.connected;
    if (pid !== capId && !hostCovering) return `It's ${cap?.name || 'the other captain'}'s pick.`;
    target = String(target || '');
    if (target === d.captains.R || target === d.captains.B) return 'Captains are already on a team.';
    if (!d.pool.includes(target)) return 'That player is not available.';
    this.doPick(target, { by: pid, host: hostCovering });
    return null;
  }
  doPick(target, { auto = false, host = false, by = null } = {}) {
    const d = this.draft, room = this.room, side = d.turn;
    d.pool = d.pool.filter((x) => x !== target);
    this.teams[side].push(target);
    const p = room.players.get(target); if (p) { p.team = side; p.spectator = false; }
    const pick = { n: d.picks.length + 1, team: side, pid: target, by: by || d.captains[side], auto, host, round: Math.floor(d.picks.length / 2) + 1 };
    d.picks.push(pick);
    d.turn = snakeSide(d.picks.length);
    d.graceUsed = false;
    room.sysChat(`📋 Pick #${pick.n}: ${TEAMS[side].emoji} ${this.tn(side)}${auto ? ' (auto-pick)' : ''} → ${p?.name || '?'}${host ? ' (picked by the host)' : ''}`);
    if (!d.pool.length) { clearTimeout(this._pickTimer); room.emit('cup:draft', { type: 'pick', pick, draft: this.publicDraft() }); return this.beginNaming(); }
    this.armPickClock();
    room.emit('cup:draft', { type: 'pick', pick, draft: this.publicDraft() });
    room.broadcastState();
  }
  beginNaming() {
    const d = this.draft, room = this.room;
    clearTimeout(this._pickTimer);
    d.stage = 'naming'; d.deadline = Date.now() + NAME_MS;
    room.emit('cup:draft', { type: 'naming', draft: this.publicDraft() });
    room.broadcastState();
    clearTimeout(this._nameTimer);
    this._nameTimer = setTimeout(() => this.finishDraft(), NAME_MS + 30);
  }
  // a captain names (and confirms) their team
  setTeamName(pid, name, confirm = true) {
    const d = this.draft, room = this.room;
    if (!d || d.stage !== 'naming') return 'Team names can only be set right after the draft.';
    const side = d.captains.R === pid ? 'R' : d.captains.B === pid ? 'B' : null;
    if (!side) return 'Only the captains name their teams.';
    const nm = cleanName(name);
    if (nm.length < 2) return 'Pick a name with at least 2 characters.';
    const other = side === 'R' ? 'B' : 'R';
    if ((d.names[other] || this.names[other]).toLowerCase() === nm.toLowerCase()) return 'The other team already has that name.';
    d.names[side] = nm; this.names[side] = nm;
    d.confirmed[side] = !!confirm;
    room.emit('cup:draft', { type: 'name', side, draft: this.publicDraft() });
    room.broadcastState();
    if (d.confirmed.R && d.confirmed.B) this.finishDraft();
    return null;
  }
  finishDraft() {
    const d = this.draft; if (!d || d.stage === 'done' || this.disposed || this.room.cup !== this) return;
    clearTimeout(this._pickTimer); clearTimeout(this._nameTimer);
    d.stage = 'done';
    this.room.sysChat(`🏁 ${TEAMS.R.emoji} ${this.tn('R')} (${this.teams.R.length}) vs ${TEAMS.B.emoji} ${this.tn('B')} (${this.teams.B.length})`);
    this.start();
  }
  // host tools: replace a dropped captain with a teammate (or an undrafted player)
  replaceCaptain(pid, side, newId) {
    const d = this.draft, room = this.room;
    if (!d || d.stage === 'done') return 'No draft in progress.';
    if (pid !== room.hostId) return 'Only the host can replace a captain.';
    if (side !== 'R' && side !== 'B') return 'Which team?';
    const cur = room.players.get(d.captains[side]);
    if (cur?.connected) return `${cur.name} is still here — only a captain who has dropped can be replaced.`;
    newId = String(newId || '');
    const np = room.players.get(newId);
    if (!np || !np.connected) return 'Pick someone who is connected.';
    if (this.teams[side === 'R' ? 'B' : 'R'].includes(newId)) return 'That player is on the other team.';
    if (d.pool.includes(newId)) { d.pool = d.pool.filter((x) => x !== newId); this.teams[side].push(newId); np.team = side; np.spectator = false; }
    if (!this.teams[side].includes(newId)) return 'That player is not available.';
    d.captains[side] = newId;
    room.sysChat(`🎙️ ${np.name} is now captain of ${this.tn(side)}.`);
    if (d.stage === 'drafting' && !d.pool.length) return this.beginNaming();
    if (d.stage === 'drafting' && d.turn === side) this.armPickClock();
    room.emit('cup:draft', { type: 'captain', draft: this.publicDraft() });
    room.broadcastState();
    return null;
  }
  // a player leaves for good during the draft: keep it consistent
  onLeave(pid) {
    const d = this.draft, room = this.room; if (!d || d.stage === 'done') return;
    d.pool = d.pool.filter((x) => x !== pid);
    for (const side of ['R', 'B']) {
      this.teams[side] = this.teams[side].filter((x) => x !== pid);
      if (d.captains[side] === pid) {
        const mate = this.teams[side].find((x) => room.players.get(x)?.connected) || this.teams[side][0];
        let next = mate;
        if (!next && d.pool.length) { next = d.pool[require0(d.pool.length)]; d.pool = d.pool.filter((x) => x !== next); this.teams[side].push(next); const np = room.players.get(next); if (np) { np.team = side; np.spectator = false; } }
        if (!next) { room.sysChat('Not enough golfers left for the Cup — back to the lobby.'); this.dispose(); this.draft = null; room.cup = null; room.phase = 'lobby'; for (const p of room.playersList()) { p.team = null; p.spectator = false; } room.broadcastState(); return; }
        d.captains[side] = next;
        room.sysChat(`🎙️ ${room.players.get(next)?.name} takes over as captain of ${this.tn(side)}.`);
      }
    }
    if (d.stage === 'drafting' && !d.pool.length) return this.beginNaming();
    room.emit('cup:draft', { type: 'captain', draft: this.publicDraft() });
    room.broadcastState();
  }
  publicDraft() {
    const d = this.draft; if (!d) return null;
    return { stage: d.stage, captains: d.captains, pool: d.pool, picks: d.picks, turn: d.turn, order: Array.from({ length: d.pool.length }, (_, i) => snakeSide(d.picks.length + i)), deadline: d.deadline, names: { R: this.tn('R'), B: this.tn('B') }, confirmed: d.confirmed, teams: this.teams, grace: d.graceUsed };
  }

  // ---------- setup ----------
  start() {
    if (!this.draft) { // no draft (tests / legacy): random, as even as possible
      const ps = shuffle(this.room.connectedPlayers().map((p) => p.id));
      const half = Math.ceil(ps.length / 2);
      this.teams = { R: ps.slice(0, half), B: ps.slice(half) };
    }
    for (const p of this.room.playersList()) {
      p.team = this.teams.R.includes(p.id) ? 'R' : this.teams.B.includes(p.id) ? 'B' : null;
      p.spectator = !p.team;
      p.ball = null;
      this.stats.set(p.id, { played: 0, won: 0, lost: 0, halved: 0, points: 0, birdies: 0, eagles: 0, aces: 0, holesWon: 0, drive: 0, closest: null });
    }
    this.rounds = this.formats.map((f, i) => this.planRound(f, i));
    this.room.lastTeams = { R: [...this.teams.R], B: [...this.teams.B] };
    this.sub = 'reveal';
    this.room.phase = 'reveal';
    this.room.emit('cup:teams', { teams: this.teams, revealMs: REVEAL_MS, name: CUP_NAME, formats: this.formats, names: this.names, captains: this.draft?.captains || null });
    this.room.sysChat(`🏆 ${CUP_NAME}! ${this.tn('R')} (${this.teams.R.length}) vs ${this.tn('B')} (${this.teams.B.length}).`);
    this.room.broadcastState();
    this.room.later(() => this.nextRound(), REVEAL_MS);
  }

  courseFor(i) {
    if (this.courseMode === 'rotate') return FULL_COURSES[(this.courseOffset + i) % FULL_COURSES.length];
    return COURSES[this.courseMode] ? this.courseMode : 'tropical';
  }

  planRound(format, i) {
    const course = this.courseFor(i);
    const fmt = CUP_FORMATS[format];
    let n = this.holesPerRound;
    if (fmt.knockout) n = Math.max(3, Math.min(8, Math.min(this.teams.R.length, this.teams.B.length) * 2));
    if (fmt.playoff) n = PLAYOFF_MAX;
    const holes = [];
    for (let k = 0; k < n; k++) {
      if (fmt.ctp) holes.push(getCTPHole(course === 'mini' ? 'tropical' : course, i * 7 + k));
      else if (fmt.drive) holes.push(getDriveHole(course, i * 3 + k));
      else holes.push(getHole(course, (i * 5 + k * 2 + (fmt.playoff ? 11 : 0)) % 18));
    }
    return { idx: i, format, course, holes, matches: [], status: 'next', result: null };
  }

  // Pairings that avoid repeating partners / opponents
  makeMatches(format) {
    const fmt = CUP_FORMATS[format];
    // Uneven teams (odd-sized lobbies): the bigger side rests the difference each round, so every
    // format is played with equal numbers. Rests rotate (whoever has rested least sits next).
    let R = this.teams.R, B = this.teams.B;
    const resting = [];
    if (R.length !== B.length) {
      const bigSide = R.length > B.length ? 'R' : 'B', big = bigSide === 'R' ? R : B, extra = Math.abs(R.length - B.length);
      const order = shuffle(big).sort((a, b) => this.restCount(a) - this.restCount(b));
      const sit = order.slice(0, extra);
      for (const pid of sit) { resting.push(pid); this.rests.set(pid, this.restCount(pid) + 1); }
      if (bigSide === 'R') R = R.filter((x) => !sit.includes(x)); else B = B.filter((x) => !sit.includes(x));
    }
    this.resting = resting;
    const matches = [];
    const mk = (red, blue) => matches.push({ id: `m${matches.length + 1}`, format, red, blue, holes: [], up: 0, thru: 0, decided: false, result: null });
    if (fmt.type === 'team') mk([...R], [...B]);
    else if (fmt.type === 'singles') {
      let best = null;
      for (let t = 0; t < 300; t++) {
        const perm = shuffle(B);
        const cost = R.reduce((c, r, k) => c + (this.opponents.get(key(r, perm[k])) || 0), 0);
        if (!best || cost < best.cost) best = { cost, perm };
        if (cost === 0) break;
      }
      R.forEach((r, k) => mk([r], [best.perm[k]]));
    } else {
      const pairUp = (team) => {
        let best = null;
        for (let t = 0; t < 300; t++) {
          const s = shuffle(team);
          const groups = [];
          for (let k = 0; k < s.length; k += 2) groups.push(s.slice(k, k + 2));
          const cost = groups.reduce((c, g) => c + (g.length === 2 ? (this.partners.get(key(g[0], g[1])) || 0) * 10 : 0), 0) + (team.length % 2 ? this.soloCount(groups.find((g) => g.length === 1)[0]) : 0);
          if (!best || cost < best.cost) best = { cost, groups };
          if (cost === 0) break;
        }
        return best.groups.sort((a, b) => b.length - a.length);
      };
      const rg = pairUp(R), bg = shuffle(pairUp(B)).sort((a, b) => b.length - a.length);
      rg.forEach((g, k) => mk(g, bg[k]));
    }
    for (const m of matches) {
      if (m.red.length === 2) this.partners.set(key(...m.red), (this.partners.get(key(...m.red)) || 0) + 1);
      if (m.blue.length === 2) this.partners.set(key(...m.blue), (this.partners.get(key(...m.blue)) || 0) + 1);
      if (fmt.type === 'singles') this.opponents.set(key(m.red[0], m.blue[0]), (this.opponents.get(key(m.red[0], m.blue[0])) || 0) + 1);
      if (fmt.type === 'pairs') for (const pid of [...m.red, ...m.blue]) if ((m.red.includes(pid) ? m.red : m.blue).length === 1) this.solo.set(pid, (this.solo.get(pid) || 0) + 1);
      if (fmt.knockout) m.alive = { R: [...m.red], B: [...m.blue] };
    }
    return matches;
  }
  get solo() { return (this._solo ||= new Map()); }
  get rests() { return (this._rests ||= new Map()); }
  restCount(pid) { return this.rests.get(pid) || 0; }
  soloCount(pid) { return this.solo.get(pid) || 0; }

  // ---------- rounds ----------
  nextRound() {
    const room = this.room;
    room.clearTimers();
    if (this.round) this.round.status = 'done';
    this.roundIdx++;
    if (this.roundIdx >= this.rounds.length) {
      if (this.forceTie) { const avg = (this.points.R + this.points.B) / 2; this.points = { R: avg, B: avg }; this.forceTie = false; }
      if (this.points.R === this.points.B && !this.playoff) {
        this.playoff = true;
        this.rounds.push(this.planRound('playoff', this.rounds.length));
        room.sysChat('⚡ The Cup is TIED — sudden-death playoff!');
      } else return this.finish();
    }
    this.round = this.rounds[this.roundIdx];
    this.round.status = 'live';
    this.round.matches = this.makeMatches(this.round.format);
    this.round.resting = this.resting || [];
    if (this.round.resting.length) room.sysChat(`🪑 Resting this round (teams are uneven): ${this.round.resting.map((id) => room.players.get(id)?.name || '?').join(', ')}`);
    this.round.holeIdx = -1;
    const trail = this.points.R < this.points.B ? 'R' : this.points.B < this.points.R ? 'B' : null;
    const gifts = []; // (no power-ups any more — the Cup is decided on skill alone)
    this.sub = 'roundIntro';
    room.phase = 'roundIntro';
    room.holes = this.round.holes;
    room.holeIdx = -1;
    room.emit('cup:round', { round: this.publicRound(this.round), introMs: ROUND_INTRO_MS, points: this.points, gifts, trail });
    room.broadcastState();
    room.later(() => this.nextHole(), ROUND_INTRO_MS);
  }

  nextHole() {
    const room = this.room, rd = this.round;
    rd.holeIdx++;
    const allDecided = rd.matches.every((m) => m.decided);
    if (rd.holeIdx >= rd.holes.length || allDecided) return this.endRound();
    this.units.clear();
    const fmt = CUP_FORMATS[rd.format];
    const hole = rd.holes[rd.holeIdx];
    const sharedBalls = [];
    const nb = (id) => ({ id, x: hole.tee.x, y: hole.tee.y, strokes: 0, done: false, dnf: false, busyUntil: 0, holedAt: 0, lie: surfaceAt(hole, hole.tee.x, hole.tee.y), magnet: false });
    for (const p of room.playersList()) { p.ball = null; p.prev = null; }
    for (const m of rd.matches) {
      for (const side of ['R', 'B']) {
        const mem = side === 'R' ? m.red : m.blue;
        if (m.decided || (fmt.knockout && !m.alive[side].length)) { for (const pid of mem) { const p = room.players.get(pid); if (p) p.ball = { ...nb(pid), done: true, sitout: true }; } continue; }
        if (fmt.shared) {
          const b = nb(`${m.id}${side}`);
          b.shared = true; b.members = mem; b.turnIdx = (this.roundIdx + rd.holeIdx) % mem.length; b.turn = mem[b.turnIdx];
          for (const pid of mem) { const p = room.players.get(pid); if (p) p.ball = b; }
          sharedBalls.push(b);
        } else if (fmt.scramble) {
          const u = { id: `${m.id}${side}`, members: mem, strokes: 0, done: false, dnf: false, choosing: false, options: null };
          this.units.set(u.id, u);
          for (const pid of mem) { const p = room.players.get(pid); if (p) { p.ball = nb(pid); p.ball.unitId = u.id; } }
        } else {
          for (const pid of mem) {
            const p = room.players.get(pid);
            if (!p) continue;
            p.ball = nb(pid);
            if (fmt.knockout && !m.alive[side].includes(pid)) Object.assign(p.ball, { done: true, sitout: true, out: true });
          }
        }
      }
    }
    room.phase = 'playing';
    this.sub = 'playing';
    const limit = (FAST && room.debugLimit) || (fmt.ctp || fmt.drive ? 45_000 : hole.mini ? 150_000 : fmt.scramble || fmt.shared ? 300_000 : 240_000);
    room.beginHole(hole, rd.holeIdx, rd.holes.length, limit, { cup: true, round: this.roundIdx, format: rd.format });
    // start shot clocks only after beginHole (it clears the room's timers)
    for (const b of sharedBalls) this.startTurnClock(b, room.startAt - Date.now());
  }

  // ---------- shots ----------
  validateShot(p) {
    const b = p.ball;
    if (!b || p.spectator) return 'You are watching this one 👀';
    if (b.sitout) return b.out ? 'You were knocked out this hole 🥊' : 'Your match is already decided — enjoy the show!';
    if (b.shared && b.turn !== p.id) {
      const mate = this.room.players.get(b.turn);
      return `It's ${mate?.name || 'your partner'}'s shot 🔁`;
    }
    if (b.unitId) {
      const u = this.units.get(b.unitId);
      if (u?.choosing) return 'Pick the best shot first 🎯';
      if (b.pending) return 'Waiting for your teammate to hit…';
    }
    return null;
  }

  afterShot(p, out) {
    const room = this.room, b = p.ball, h = room.hole;
    const fmt = CUP_FORMATS[this.round.format];
    const st = this.stats.get(p.id);
    if (st && out.drive && out.drive > st.drive) st.drive = out.drive;
    if (st && out.ctp !== undefined && (st.closest === null || out.ctp < st.closest)) st.closest = out.ctp;
    if (st && out.holed) {
      if (b.strokes === 1) st.aces++;
      else if (b.strokes <= h.par - 2) st.eagles++;
      else if (b.strokes === h.par - 1) st.birdies++;
    }
    if (b.shared) {
      out.ballId = b.id; out.shared = true; out.members = b.members;
      if (!b.done && b.members.length > 1) {
        const order = b.members;
        let next = order[(order.indexOf(b.turn) + 1) % order.length];
        if (!room.players.get(next)?.connected) next = b.turn;
        b.turn = next;
      }
      out.turn = b.turn;
      if (!b.done) this.startTurnClock(b, b.busyUntil - Date.now());
    } else if (b.unitId) {
      const u = this.units.get(b.unitId);
      out.unitId = u.id;
      if (b.done && !b.dnf && out.holed) {
        // a holed scramble shot ends the hole for the whole side
        u.done = true; u.strokes = b.strokes;
        for (const pid of u.members) { const q = room.players.get(pid); if (q?.ball && q.ball !== b) Object.assign(q.ball, { done: true, strokes: b.strokes, x: h.pin.x, y: h.pin.y, pending: false }); }
        b.pending = false;
      } else {
        b.done = false; b.dnf = false; b.pending = true;
        b.shot = { result: out.result, pos: out.pos, strokes: b.strokes, lie: out.lie, plugged: !!out.plugged };
        this.maybeChoose(u);
        // don't let one slow teammate stall the scramble
        const stroke = u.strokes;
        this.room.later(() => { if (!u.done && !u.choosing && u.strokes === stroke) this.maybeChoose(u, true); }, TURN_MS);
      }
      out.done = b.done;
    } else {
      out.ballId = p.id;
    }
    void fmt;
  }

  // foursomes shot clock: if the player due to hit is idle, the partner takes over
  startTurnClock(b, delay = 0) {
    const turn = b.turn, strokes = b.strokes;
    this.room.later(() => {
      if (b.done || b.turn !== turn || b.strokes !== strokes || this.sub !== 'playing') return;
      const mate = b.members.find((x) => x !== turn && this.room.players.get(x)?.connected);
      if (!mate) return;
      b.turn = mate;
      this.room.emit('cup:turn', { ballId: b.id, turn: mate, reason: 'timeout', from: turn });
      this.room.broadcastState();
      this.startTurnClock(b);
    }, Math.max(0, delay) + TURN_MS);
  }

  maybeChoose(u, force = false) {
    const room = this.room;
    if (u.done || u.choosing) return;
    const live = u.members.map((pid) => room.players.get(pid)).filter((q) => q && q.connected && q.ball);
    const shot = u.members.map((pid) => room.players.get(pid)).filter((q) => q?.ball?.pending);
    if (!shot.length) return;
    if (!force && live.some((q) => !q.ball.pending)) return;
    if (force) room.sysChat('⏱️ Scramble shot clock — playing on with the shots already hit.');
    if (u.scheduled) return;
    u.scheduled = true;
    const wait = Math.max(0, ...shot.map((q) => q.ball.busyUntil - Date.now()));
    room.later(() => {
      u.scheduled = false;
      if (u.done || u.choosing) return;
      const h = room.hole;
      const opts = u.members.map((pid) => room.players.get(pid)).filter((q) => q?.ball?.pending).map((q) => {
        const s = q.ball.shot;
        const dist = Math.hypot(h.pin.x - s.pos.x, h.pin.y - s.pos.y);
        const hazard = s.result === 'water' || s.result === 'oob';
        const pen = ({ sand: 10, rough: 4, waste: 4, beach: 6, deep: 8, pot: 14 }[s.lie] || 0) + (s.plugged ? 8 : 0);
        return { pid: q.id, x: s.pos.x, y: s.pos.y, lie: s.lie, plugged: !!s.plugged, dist: Math.round(dist * 10) / 10, hazard, strokes: s.strokes, score: (hazard ? 1000 : 0) + dist + pen };
      });
      if (!opts.length) return;
      opts.sort((a, b) => a.score - b.score);
      u.options = opts;
      if (opts.length === 1) return this.pick(u, opts[0].pid, true);
      u.choosing = true;
      u.chooseDeadline = Date.now() + CHOOSE_MS;
      room.emit('cup:choose', { unitId: u.id, members: u.members, options: opts, deadline: u.chooseDeadline, best: opts[0].pid });
      room.broadcastState();
      room.later(() => { if (u.choosing) this.pick(u, opts[0].pid, true); }, CHOOSE_MS);
    }, wait + (FAST ? 5 : 350));
  }

  pickShot(pid, choice) {
    const p = this.room.players.get(pid);
    if (!p?.ball?.unitId) return 'Not in a scramble.';
    const u = this.units.get(p.ball.unitId);
    if (!u?.choosing) return 'Nothing to pick right now.';
    if (!u.options.some((o) => o.pid === choice)) return 'Unknown shot.';
    this.pick(u, choice, false, pid);
    return null;
  }

  pick(u, choice, auto, by) {
    const room = this.room, h = room.hole;
    if (!u.options?.length || u.done) { u.choosing = false; return; }
    const o = u.options.find((x) => x.pid === choice) || u.options[0];
    u.choosing = false;
    u.strokes = o.strokes;
    const capped = u.strokes >= room.cap(h);
    for (const pid of u.members) {
      const q = room.players.get(pid);
      if (!q?.ball) continue;
      Object.assign(q.ball, { x: o.x, y: o.y, strokes: u.strokes, pending: false, shot: null, lie: surfaceAt(h, o.x, o.y), plugged: !!o.plugged, done: capped, dnf: capped });
    }
    if (capped) { u.done = true; u.dnf = true; }
    room.emit('cup:picked', { unitId: u.id, members: u.members, pid: o.pid, by: by || null, auto, pos: { x: o.x, y: o.y }, strokes: u.strokes, done: capped });
    room.broadcastState();
    room.checkHoleDone();
  }

  onDisconnect(p) {
    if (this.sub !== 'playing' || !p.ball) return;
    if (p.ball.shared && p.ball.turn === p.id) {
      const mate = p.ball.members.find((x) => x !== p.id && this.room.players.get(x)?.connected);
      if (mate) { p.ball.turn = mate; this.room.emit('cup:turn', { ballId: p.ball.id, turn: mate }); }
    }
    if (p.ball.unitId) { const u = this.units.get(p.ball.unitId); if (u) this.maybeChoose(u); }
  }
  onReconnect(p) {
    const d = this.draft;
    if (d && d.stage === 'drafting' && d.captains[d.turn] === p.id && d.graceUsed) { d.graceUsed = false; this.armPickClock(); this.room.emit('cup:draft', { type: 'turn', draft: this.publicDraft() }); }
    if (this.sub !== 'playing' || !p.ball?.shared) return;
    const b = p.ball;
    if (!this.room.players.get(b.turn)?.connected) { b.turn = p.id; this.room.emit('cup:turn', { ballId: b.id, turn: p.id }); }
  }

  // ---------- scoring ----------
  playerScore(pid) {
    const p = this.room.players.get(pid), h = this.room.hole;
    const b = p?.ball;
    if (!b || !b.done || b.dnf) return this.room.cap(h);
    return b.strokes;
  }
  sideScore(m, side) {
    const fmt = CUP_FORMATS[m.format];
    const mem = side === 'R' ? m.red : m.blue;
    const balls = mem.map((pid) => this.room.players.get(pid)?.ball).filter(Boolean);
    if (fmt.ctp) { const d = balls.map((b) => (b.result === null || b.result === undefined ? Infinity : b.result)); return Math.min(Infinity, ...d); }
    if (fmt.drive) return Math.max(0, ...balls.map((b) => b.result || 0));
    if (fmt.scramble) { const u = this.units.get(`${m.id}${side}`); return u && u.done && !u.dnf ? u.strokes : this.room.cap(this.room.hole); }
    if (fmt.shared) return this.playerScore(mem[0]);
    if (fmt.type === 'team' && m.format === 'stroke') return mem.reduce((a, pid) => a + this.playerScore(pid), 0);
    return Math.min(...mem.map((pid) => this.playerScore(pid)));
  }

  endHole() {
    const room = this.room, rd = this.round, h = room.hole;
    const fmt = CUP_FORMATS[rd.format];
    const total = rd.holes.length;
    const results = [];
    // finish unfinished balls
    for (const p of room.playersList()) if (p.ball && !p.ball.done && !p.ball.sitout) { p.ball.dnf = true; p.ball.done = true; p.ball.strokes = room.cap(h); }
    for (const m of rd.matches) {
      if (m.decided) { results.push({ id: m.id, skipped: true, status: m.status }); continue; }
      let w = 'H', r, b, extra = null;
      if (fmt.knockout) {
        const scores = [...m.alive.R, ...m.alive.B].map((pid) => ({ pid, s: this.playerScore(pid) }));
        const worst = Math.max(...scores.map((x) => x.s));
        let out = scores.filter((x) => x.s === worst).map((x) => x.pid);
        if (out.length === scores.length) out = [];
        m.alive.R = m.alive.R.filter((x) => !out.includes(x));
        m.alive.B = m.alive.B.filter((x) => !out.includes(x));
        r = m.alive.R.length; b = m.alive.B.length;
        extra = { out };
        m.thru++;
        const rem = total - m.thru;
        if (!r || !b || rem <= 0) { m.decided = true; m.result = r > b ? 'R' : b > r ? 'B' : 'H'; }
        w = out.length ? (out.every((x) => m.red.includes(x)) ? 'B' : out.every((x) => m.blue.includes(x)) ? 'R' : 'H') : 'H';
        m.up = r - b;
        m.status = m.decided ? matchStatus(m, total) : `${r} 🔴 v ${b} 🔵 left`;
      } else {
        r = this.sideScore(m, 'R'); b = this.sideScore(m, 'B');
        const better = fmt.drive ? (x, y) => x > y : (x, y) => x < y;
        w = r === b ? 'H' : better(r, b) ? 'R' : 'B';
        m.up += w === 'R' ? 1 : w === 'B' ? -1 : 0;
        m.thru++;
        const rem = total - m.thru;
        if (fmt.playoff) {
          if (w !== 'H') { m.decided = true; m.result = w; }
          else if (rem <= 0) { m.decided = true; m.result = 'H'; }
        } else if (Math.abs(m.up) > rem || rem <= 0) {
          m.decided = true; m.result = m.up > 0 ? 'R' : m.up < 0 ? 'B' : 'H';
        }
        m.status = matchStatus(m, total);
      }
      const fmtScore = (v) => (v === Infinity ? null : v);
      m.holes.push({ w, r: fmtScore(r), b: fmtScore(b), num: rd.holeIdx + 1 });
      if (w !== 'H') for (const pid of w === 'R' ? m.red : m.blue) { const s = this.stats.get(pid); if (s) s.holesWon++; }
      results.push({ id: m.id, w, r: fmtScore(r), b: fmtScore(b), status: m.status, decided: m.decided, result: m.result, extra });
    }
    const last = rd.holeIdx >= rd.holes.length - 1 || rd.matches.every((m) => m.decided);
    return { results, last, matches: rd.matches.map((m) => this.publicMatch(m)) };
  }

  // a finished match's point(s) for the team total and each golfer's record
  creditMatch(m, pts) {
    const give = m.result === 'H' ? { R: 0.5, B: 0.5 } : { [m.result]: 1, [other(m.result)]: 0 };
    pts.R += give.R; pts.B += give.B;
    for (const side of ['R', 'B']) for (const pid of side === 'R' ? m.red : m.blue) {
      const s = this.stats.get(pid); if (!s) continue;
      s.played++; s.points += give[side];
      if (m.result === 'H') s.halved++; else if (m.result === side) s.won++; else s.lost++;
    }
  }

  // ---------- clinching: stop as soon as the trailing team can no longer catch up ----------
  // Most matches a round can hold with the current teams (the bigger side rests golfers, so it's the smaller side that counts).
  maxMatches(format) {
    const k = Math.min(this.teams.R.length, this.teams.B.length), t = CUP_FORMATS[format].type;
    return t === 'team' ? 1 : t === 'singles' ? k : Math.ceil(k / 2);
  }
  // Points each team is already sure of (banked + matches already decided in the live round), and the
  // most points still available (every undecided match in this round + every match of every round to come).
  // A team has won when its sure points beat the other team's sure points plus everything still available —
  // a lead the other side can only TIE is not enough, because a tie goes to the playoff.
  clinchCheck() {
    if (this.playoff || this.winner || this.forceTie || !this.rounds.length || (FAST && this.room.settings.noClinch)) return null;
    const sure = { R: this.points.R, B: this.points.B };
    let open = 0;
    const rd = this.round;
    if (rd && rd.status === 'live') for (const m of rd.matches) {
      if (m.decided && m.result) { if (m.result === 'H') { sure.R += 0.5; sure.B += 0.5; } else sure[m.result] += 1; } else open++;
    }
    for (const r of this.rounds) if (r.idx > this.roundIdx && !CUP_FORMATS[r.format].playoff) open += this.maxMatches(r.format);
    for (const side of ['R', 'B']) if (sure[side] > sure[other(side)] + open) return { side, sure, open };
    return null;
  }
  clinch(c) {
    const room = this.room, rd = this.round;
    room.clearTimers();
    let stopped = 0;
    if (rd && rd.status === 'live') { // bank the matches that are finished; matches still being played score nothing
      const pts = { R: 0, B: 0 };
      for (const m of rd.matches) {
        if (m.decided && m.result) this.creditMatch(m, pts);
        else { stopped++; m.decided = true; m.result = null; m.stopped = true; m.status = 'Not finished — Cup decided'; }
      }
      this.points.R += pts.R; this.points.B += pts.B;
      rd.result = pts; rd.status = 'done'; rd.stopped = stopped > 0;
    }
    let skipped = 0;
    for (const r of this.rounds) if (r.idx > this.roundIdx && r.status === 'next') { r.status = 'skipped'; skipped++; }
    for (const p of room.playersList()) p.ball = null;
    this.winner = c.side;
    this.clinched = { open: c.open, stopped, skipped, lead: this.points[c.side] - this.points[other(c.side)] };
    room.sysChat(`🔒 ${this.tn(c.side)} has clinched ${CUP_NAME}: ${this.tn(other(c.side))} can win at most ${c.open} more point${c.open === 1 ? '' : 's'}, not enough to catch up.`);
    this.finish();
    return true;
  }

  endRound() {
    const room = this.room, rd = this.round;
    room.clearTimers();
    const pts = { R: 0, B: 0 };
    for (const m of rd.matches) {
      if (!m.decided) { m.decided = true; m.result = m.up > 0 ? 'R' : m.up < 0 ? 'B' : 'H'; m.status = matchStatus(m, rd.holes.length); }
      this.creditMatch(m, pts);
    }
    if (!CUP_FORMATS[rd.format].playoff) { this.points.R += pts.R; this.points.B += pts.B; }
    else if (rd.matches[0].result !== 'H') this.winner = rd.matches[0].result;
    rd.result = pts;
    rd.status = 'done';
    this.sub = 'roundEnd';
    room.phase = 'roundEnd';
    for (const p of room.playersList()) p.ball = null;
    const c = this.clinchCheck(); if (c) return this.clinch(c);
    room.emit('cup:roundEnd', { round: this.publicRound(rd), points: this.points, gained: pts, next: Date.now() + ROUND_END_MS, last: this.roundIdx >= this.rounds.length - 1 && (this.points.R !== this.points.B || this.playoff) });
    room.broadcastState();
    room.later(() => this.nextRound(), ROUND_END_MS);
  }

  finish() {
    const room = this.room;
    room.clearTimers();
    if (!this.winner) this.winner = this.points.R > this.points.B ? 'R' : this.points.B > this.points.R ? 'B' : 'H';
    this.sub = 'finished';
    room.phase = 'finished';
    const players = room.playersList().filter((p) => p.team).map((p) => ({ id: p.id, name: p.name, avatar: p.avatar, team: p.team, ...this.stats.get(p.id) }));
    const ranked = [...players].sort((a, b) => b.points - a.points || b.holesWon - a.holesWon || (b.birdies + b.eagles * 2 + b.aces * 3) - (a.birdies + a.eagles * 2 + a.aces * 3));
    const mvp = ranked[0] || null;
    const awards = [];
    const ms = room.matchStats;
    if (mvp) awards.push({ icon: '🌟', title: 'Cup MVP', text: `${mvp.name} — ${mvp.points} pt${mvp.points === 1 ? '' : 's'} (${mvp.won}-${mvp.lost}-${mvp.halved})` });
    if (ms.longestDrive) awards.push({ icon: '💥', title: 'Longest Drive', text: `${ms.longestDrive.name} — ${ms.longestDrive.yards} yd` });
    if (ms.closest) awards.push({ icon: '🎯', title: 'Closest to the Pin', text: `${ms.closest.name} — ${ms.closest.yards < 1 ? 'in the cup!' : `${Math.round(ms.closest.yards * 3)} ft`}` });
    for (const n of new Set(ms.holeInOnes)) awards.push({ icon: '🏆', title: 'Hole in One', text: n });
    const birdieKing = [...players].sort((a, b) => (b.birdies + b.eagles) - (a.birdies + a.eagles))[0];
    if (birdieKing && birdieKing.birdies + birdieKing.eagles > 0) awards.push({ icon: '🐦', title: 'Birdie Machine', text: `${birdieKing.name} — ${birdieKing.birdies + birdieKing.eagles} birdies or better` });
    const top = (o) => Object.entries(o).sort((a, b) => b[1] - a[1])[0];
    const sp = top(ms.splashes); if (sp) awards.push({ icon: '🐟', title: 'Fish Whisperer', text: `${room.players.get(sp[0])?.name || '?'} — ${sp[1]} splash${sp[1] > 1 ? 'es' : ''}` });
    const res = {
      cup: true, at: Date.now(), name: CUP_NAME, settings: room.settings, winner: this.winner, points: this.points, teams: this.teams, clinched: this.clinched || null,
      rounds: this.rounds.map((r) => this.publicRound(r)), players, mvp, awards, playoff: this.playoff,
      standings: ranked.map((p, i) => ({ pid: p.id, name: p.name, rank: i + 1, points: p.points, team: p.team, total: 0, toPar: 0, best: 0 })),
    };
    room.history.unshift({ at: res.at, settings: room.settings, winner: this.winner === 'H' ? 'Shared' : this.tn(this.winner), standings: res.standings });
    room.emit('game:end', res);
    room.sysChat(this.winner === 'H' ? `🤝 ${CUP_NAME} is shared, ${this.points.R}–${this.points.B}!` : `🏆 ${this.tn(this.winner)} wins ${CUP_NAME} ${Math.max(this.points.R, this.points.B)}–${Math.min(this.points.R, this.points.B)}!`);
    room.broadcastState();
  }

  // ---------- public views ----------
  publicMatch(m) {
    return { id: m.id, format: m.format, red: m.red, blue: m.blue, up: m.up, thru: m.thru, decided: m.decided, result: m.result, stopped: !!m.stopped, status: m.status || matchStatus(m, this.round?.holes.length || 0), holes: m.holes, alive: m.alive };
  }
  publicRound(r) {
    return { idx: r.idx, format: r.format, course: r.course, holeCount: r.holes.length, pars: r.holes.map((h) => h.par), status: r.status, result: r.result, stopped: !!r.stopped, holeIdx: r.holeIdx ?? -1, matches: r.matches.map((m) => this.publicMatch(m)), resting: r.resting || [] };
  }
  publicState() {
    return {
      name: CUP_NAME, teams: this.teams, names: this.names, draft: this.publicDraft(), captains: this.draft?.captains || null, points: this.points, sub: this.sub, roundIdx: this.roundIdx, playoff: this.playoff, winner: this.winner, clinched: this.clinched || null,
      rounds: this.rounds.map((r) => ({ idx: r.idx, format: r.format, course: r.course, status: r.status, result: r.result, holeCount: r.holes.length })),
      round: this.round ? this.publicRound(this.round) : null,
      units: [...this.units.values()].map((u) => ({ id: u.id, members: u.members, strokes: u.strokes, choosing: u.choosing, options: u.choosing ? u.options : null, deadline: u.choosing ? u.chooseDeadline : null, done: u.done })),
    };
  }
}

export { REVEAL_MS };
void SURF;
