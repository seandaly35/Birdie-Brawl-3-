// Birdie Brawl — authoritative room & match logic.
import crypto from 'node:crypto';
import { simulateShot, CLUBS, mulberry32, surfaceAt, SURF, swingEffect, aimDirEffect, windLevel, lieInfo, lieEffect, SHAPES, clampSpin } from '../shared/physics.js';
import { getHole, getCTPHole, getDriveHole, COURSES, MODES, FULL_COURSES, greenDecelFor } from '../shared/courses.js';
import { records } from './records.js';
import { Cup } from './cup.js';
import { CUP_PRESETS, CUP_FORMATS } from '../shared/cup.js';
import { sessionStart, sessionNextHole, sessionEndHole, sessionStandings, sessionFinish } from './toursession.js';
import { tours } from './tournaments.js';

export const MAX_PLAYERS = 20; // every mode, every room
// BB_FAST=1 shrinks every wait so automated tests can play whole matches quickly
const FAST = process.env.BB_FAST === '1';
const INTRO_MS = FAST ? 200 : 2600;
const HOLE_END_MS = FAST ? 300 : 7500;
const BUSY_SCALE = FAST ? 0.02 : 1;
const LOBBY_DROP_MS = 60_000;
const BATTLE_POINTS = [10, 7, 5, 4, 3, 2, 1, 1];
const EMOTES = ['👏', '😂', '🔥', '😱', '😎', '🐐', '💩', '🎯', '🤡', '🙏', '😭', '🥶', '🫡', '💀', '🏌️', '🐦'];
const POWERUPS = []; // power-ups were removed: the game is pure skill
const COLORS = ['#ff4757', '#1ec9ff', '#ffd32a', '#2ed573', '#a55eea', '#ff9f1a', '#ff6bcb', '#3f6bff', '#00b8a9', '#c0392b', '#8bc34a', '#e84393', '#0097e6', '#fdcb6e', '#6c5ce7', '#e17055', '#55efc4', '#b2bec3', '#2d3436', '#f8a5c2'];
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

const now = () => Date.now();
const clean = (s, max) => String(s ?? '').replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, max);
const r1 = (v) => Math.round(v * 10) / 10;
const r2 = (v) => Math.round(v * 100) / 100;
// wind speed range (mph) per course — light breezes up to extreme gales
const WIND_RANGE = { tropical: [4, 18], desert: [0, 15], mountain: [8, 28], city: [5, 22], fantasy: [0, 30] };

function cleanAvatar(a) {
  a = a && typeof a === 'object' ? a : {};
  const pick = (v, list, d) => (list.includes(v) ? v : d);
  return {
    color: pick(a.color, COLORS, COLORS[0]),
    hat: pick(a.hat, ['cap', 'visor', 'beanie', 'crown', 'cowboy', 'none', 'bucket', 'viking', 'propeller'], 'cap'),
    face: pick(a.face, ['smile', 'cool', 'grin', 'wink', 'shock', 'determined', 'silly', 'happy'], 'smile'),
  };
}

export function scoreName(strokes, par) {
  if (strokes === 1) return 'Hole in One!';
  const d = strokes - par;
  return ({ '-4': 'Condor!', '-3': 'Albatross!', '-2': 'Eagle!', '-1': 'Birdie!', 0: 'Par', 1: 'Bogey', 2: 'Double Bogey', 3: 'Triple Bogey' })[d] || (d < 0 ? 'Unreal!' : `+${d}`);
}

export class Room {
  constructor(code, io, onEmpty) {
    this.code = code;
    this.io = io;
    this.onEmpty = onEmpty;
    this.players = new Map();
    this.order = [];
    this.hostId = null;
    this.settings = { mode: 'classic', course: 'tropical', holes: 9 };
    this.phase = 'lobby';
    this.holes = [];
    this.holeIdx = -1;
    this.hole = null;
    this.holeStart = 0;
    this.startAt = 0;
    this.deadline = 0;
    this.timers = new Set();
    this.chat = [];
    this.history = [];
    this.matchStats = null;
    this.created = now();
    this.lastActive = now();
    this.seed = crypto.randomInt(1e9);
    this.rng = mulberry32(this.seed);
    this._stateTimer = null;
    this.tour = null; // tournament id when this room is a tournament session
  }

  // ---------- utilities ----------
  emit(ev, data) { this.io.to(this.code).emit(ev, data); }
  later(fn, ms) {
    const t = setTimeout(() => {
      this.timers.delete(t);
      try { fn(); } catch (e) { console.error(`[room ${this.code}] timer error`, e); }
    }, ms);
    this.timers.add(t);
    return t;
  }
  clearTimers() { for (const t of this.timers) clearTimeout(t); this.timers.clear(); }
  destroy() { this.clearTimers(); clearTimeout(this._stateTimer); }
  connectedPlayers() { return this.order.map((id) => this.players.get(id)).filter((p) => p && p.connected); }
  playersList() { return this.order.map((id) => this.players.get(id)).filter(Boolean); }

  publicPlayer(p) {
    return {
      id: p.id, name: p.name, avatar: p.avatar, connected: p.connected, host: p.id === this.hostId,
      total: p.total, points: p.points, scores: p.scores, holeData: p.holeData, best: p.best,
      powerup: p.powerup, late: p.late, team: p.team || null, spectator: !!p.spectator, tourPid: p.tourPid || null,
      ball: p.ball ? {
        id: p.ball.id || p.id, x: p.ball.x, y: p.ball.y, strokes: p.ball.strokes, done: p.ball.done, dnf: p.ball.dnf, busyUntil: p.ball.busyUntil, lie: p.ball.lie, plugged: !!p.ball.plugged, magnet: p.ball.magnet,
        shared: !!p.ball.shared, members: p.ball.members, turn: p.ball.turn, unitId: p.ball.unitId, pending: !!p.ball.pending, sitout: !!p.ball.sitout, out: !!p.ball.out, result: p.ball.result,
      } : null,
    };
  }
  state() {
    return {
      code: this.code, phase: this.phase, settings: this.settings, hostId: this.hostId, max: MAX_PLAYERS,
      holeIdx: this.holeIdx, holeCount: this.holes.length, startAt: this.startAt, deadline: this.deadline,
      pars: this.holes.map((h) => h.par), holeNames: this.holes.map((h) => h.name),
      players: this.playersList().map((p) => this.publicPlayer(p)),
      standings: this.standings(),
      cup: this.cup ? this.cup.publicState() : null,
      lastTeams: this.lastTeams || null,
      tour: this.tour ? this.tourInfo() : null,
    };
  }
  tourInfo() {
    const T = tours.get(this.tour);
    if (!T) return { id: this.tour, gone: true };
    return { id: T.id, name: T.name, round: T.round, rounds: T.rounds, status: T.status, holes: T.holes, playoff: T.playoff ? T.playoff.alive : null, queue: this.tourQueue || null, session: this.phase !== 'lobby' ? (this.tourPlayoff ? 'playoff' : 'round') : null };
  }
  broadcastState() {
    clearTimeout(this._stateTimer);
    this._stateTimer = setTimeout(() => this.emit('state', this.state()), 30);
  }
  sysChat(text) {
    const msg = { id: crypto.randomUUID(), sys: true, text, t: now() };
    this.chat.push(msg); if (this.chat.length > 40) this.chat.shift();
    this.emit('chat', msg);
  }

  // ---------- membership ----------
  addPlayer(socket, { name, avatar, token }) {
    this.lastActive = now();
    if (token) {
      const existing = this.playersList().find((p) => p.token === token);
      if (existing) {
        existing.socketId = socket.id;
        existing.connected = true;
        existing.lastSeen = now();
        if (name) existing.name = clean(name, 16) || existing.name;
        if (!this.hostId || !this.players.get(this.hostId)?.connected) this.hostId = existing.id;
        this.cup?.onReconnect(existing);
        this.broadcastState();
        return { player: existing, rejoined: true };
      }
    }
    if (this.players.size >= MAX_PLAYERS) return { error: `This room is full (${MAX_PLAYERS} players max).` };
    const id = crypto.randomUUID().slice(0, 8);
    const av = cleanAvatar(avatar);
    const used = new Set(this.playersList().map((p) => p.avatar.color));
    if (used.has(av.color)) av.color = COLORS.find((c) => !used.has(c)) || av.color;
    let nm = clean(name, 16) || 'Golfer';
    const names = new Set(this.playersList().map((p) => p.name.toLowerCase()));
    let n = 2; const base = nm;
    while (names.has(nm.toLowerCase())) nm = `${base.slice(0, 13)} ${n++}`;
    const p = {
      id, token: crypto.randomBytes(16).toString('hex'), name: nm, avatar: av,
      socketId: socket.id, connected: true, lastSeen: now(), joined: now(),
      total: 0, points: 0, scores: [], holeData: [], best: 0, powerup: null, ball: null, late: false,
      chatTimes: [], prev: null,
    };
    if (this.cup && this.phase !== 'lobby' && this.phase !== 'finished') {
      p.spectator = true; p.late = true; // teams are locked once the Cup starts
    } else if (this.tour && (this.phase === 'playing' || this.phase === 'holeEnd')) {
      p.late = true; p.spectator = true; p.ball = null; // plays their missing holes in the catch-up at the end
    } else if (this.phase === 'playing' || this.phase === 'holeEnd') {
      // late joiner: missed holes count as a pickup (or zero points)
      p.late = true;
      for (let i = 0; i < this.holeIdx; i++) this.applyMissedHole(p, i);
      if (this.phase === 'playing') this.placeBall(p);
      else { this.applyMissedHole(p, this.holeIdx); }
    }
    this.players.set(id, p);
    this.order.push(id);
    if (!this.hostId || !this.players.get(this.hostId)?.connected) this.hostId = id;
    this.sysChat(p.spectator ? `${p.name} is watching the Cup 👀 (teams are locked)` : `${p.name} joined the room 👋`);
    this.broadcastState();
    return { player: p };
  }

  applyMissedHole(p, i) {
    const h = this.holes[i]; const mode = this.settings.mode;
    if (mode === 'classic' || mode === 'mini') { const s = this.cap(h); p.scores[i] = s; p.total += s; p.holeData[i] = { strokes: s, dnf: true }; }
    else { p.scores[i] = null; p.holeData[i] = { dnf: true, pts: 0 }; }
  }

  disconnect(socketId) {
    const p = this.playersList().find((x) => x.socketId === socketId);
    if (!p) return;
    p.connected = false; p.lastSeen = now();
    if (this.hostId === p.id) {
      const next = this.connectedPlayers()[0];
      if (next) { this.hostId = next.id; this.sysChat(`${next.name} is now the host 👑`); }
    }
    this.broadcastState();
    if (this.phase === 'lobby' || this.phase === 'finished') {
      this.later(() => {
        if (!p.connected && (this.phase === 'lobby' || this.phase === 'finished') && now() - p.lastSeen >= LOBBY_DROP_MS - 100) this.removePlayer(p.id, `${p.name} left`);
      }, LOBBY_DROP_MS);
    } else if (this.phase === 'playing') {
      this.cup?.onDisconnect(p);
      this.checkHoleDone();
    }
    if (!this.connectedPlayers().length) this.onEmpty?.(this);
  }

  removePlayer(id, why) {
    const p = this.players.get(id);
    if (!p) return;
    this.players.delete(id);
    this.order = this.order.filter((x) => x !== id);
    if (why) this.sysChat(why);
    if (this.phase === 'draft') this.cup?.onLeave(id);
    if (this.hostId === id) this.hostId = this.connectedPlayers()[0]?.id || this.order[0] || null;
    const s = this.io.sockets.sockets.get(p.socketId);
    if (s) { s.leave(this.code); s.emit('kicked', { reason: why || 'Removed from room' }); }
    if (this.phase === 'playing') this.checkHoleDone();
    this.broadcastState();
  }

  // ---------- host actions ----------
  updateSettings(pid, s) {
    if (this.tour) return 'Tournament sessions use the tournament settings.';
    if (pid !== this.hostId || this.phase !== 'lobby') return 'Only the host can change settings in the lobby.';
    s = s || {};
    const mode = MODES[s.mode] ? s.mode : this.settings.mode;
    let course = COURSES[s.course] || (mode === 'cup' && s.course === 'rotate') ? s.course : this.settings.course;
    if (mode === 'mini') course = 'mini';
    else if (course === 'mini') course = 'tropical';
    if (mode !== 'cup' && course === 'rotate') course = 'tropical';
    let holes = Number(s.holes);
    if (!MODES[mode].holes.includes(holes)) holes = MODES[mode].holes.includes(this.settings.holes) ? this.settings.holes : MODES[mode].def;
    const cupFormat = CUP_PRESETS[s.cupFormat] ? s.cupFormat : this.settings.cupFormat || 'full';
    this.settings = { mode, course, holes, cupFormat };
    // test hook: fixed list of formats (only in fast/test mode)
    if (FAST && Array.isArray(s.formats)) this.settings.formats = s.formats.filter((f) => CUP_FORMATS[f]);
    if (FAST && s.noDraft) this.settings.noDraft = true;
    if (FAST && s.noClinch) this.settings.noClinch = true; // test hook: play every round even once the Cup is decided
    this.broadcastState();
  }

  startGame(pid) {
    if (pid !== this.hostId) return 'Only the host can start.';
    if (this.phase !== 'lobby' && !(this.tour && this.phase === 'finished')) return 'Game already running.';
    if (!this.connectedPlayers().length) return 'No players.';
    if (this.tour) { this.cup = null; return sessionStart(this); }
    const { mode, course, holes } = this.settings;
    this.cup = null;
    for (const p of this.playersList()) { p.team = null; p.spectator = false; }
    if (mode === 'cup') {
      const n = this.connectedPlayers().length;
      if (n < 2) return 'The Cup needs at least 2 golfers — invite a friend.';
      for (const p of this.playersList()) if (!p.connected) { this.players.delete(p.id); this.order = this.order.filter((x) => x !== p.id); }
      for (const p of this.playersList()) Object.assign(p, { total: 0, points: 0, scores: [], holeData: [], best: 0, powerup: null, ball: null, late: false });
      this.matchStats = { longestDrive: null, closest: null, holeInOnes: [], splashes: {}, trees: {}, eagles: {} };
      this.cup = new Cup(this);
      this.emit('game:start', { settings: this.settings, cup: true });
      if (FAST && this.settings.noDraft) this.cup.start(); // test hook: random teams, no draft
      else this.cup.beginDraft();
      return null;
    }
    this.holes = []; this._wind = null;
    if (mode === 'ctp') for (let i = 0; i < holes; i++) this.holes.push(getCTPHole(course, i));
    else if (mode === 'longest') for (let i = 0; i < holes; i++) this.holes.push(getDriveHole(course, i));
    else if (mode === 'battle') {
      for (let i = 0; i < 18 && this.holes.length < holes; i++) { const h = getHole(course, i); if (h.par <= 4) this.holes.push(h); }
    } else for (let i = 0; i < holes; i++) this.holes.push(getHole(mode === 'mini' ? 'mini' : course, i));
    // drop disconnected lobby players, reset everyone else
    for (const p of this.playersList()) if (!p.connected) { this.players.delete(p.id); this.order = this.order.filter((x) => x !== p.id); }
    for (const p of this.playersList()) Object.assign(p, { total: 0, points: 0, scores: [], holeData: [], best: 0, powerup: null, ball: null, late: false });
    this.matchStats = { longestDrive: null, closest: null, holeInOnes: [], splashes: {}, trees: {}, eagles: {} };
    this.phase = 'playing';
    this.holeIdx = -1;
    this.emit('game:start', { settings: this.settings, holeCount: this.holes.length });
    this.sysChat(`🏌️ ${MODES[mode].name} on ${COURSES[course].name} — ${holes} ${MODES[mode].label || 'holes'}. Good luck!`);
    this.nextHole();
    return null;
  }

  backToLobby(pid) {
    if (pid !== this.hostId) return 'Only the host can do that.';
    this.clearTimers();
    this.cup?.dispose?.();
    this.phase = 'lobby'; this.holeIdx = -1; this.hole = null; this.holes = []; this.cup = null;
    for (const p of this.playersList()) Object.assign(p, { total: 0, points: 0, scores: [], holeData: [], best: 0, powerup: null, ball: null, team: null, spectator: false });
    // clean up players who left
    for (const p of this.playersList()) if (!p.connected) this.removePlayer(p.id);
    this.emit('lobby', {});
    this.broadcastState();
  }

  kick(pid, target) {
    if (pid !== this.hostId || target === pid) return 'Only the host can kick.';
    const p = this.players.get(target);
    if (p) this.removePlayer(target, `${p.name} was removed by the host`);
  }

  pickShot(pid, choice) { return this.cup ? this.cup.pickShot(pid, String(choice || '')) : 'No Cup running.'; }

  skipHole(pid) {
    if (pid !== this.hostId || this.phase !== 'playing') return 'Only the host can skip.';
    this.sysChat('⏭️ Host ended the hole.');
    this.endHole();
  }

  // ---------- hole flow ----------
  cap(h) { return h.mini ? h.par + 4 : h.par + 5; }

  placeBall(p) {
    const h = this.hole;
    p.ball = { x: h.tee.x, y: h.tee.y, strokes: 0, done: false, dnf: false, busyUntil: 0, holedAt: 0, lie: 'tee', magnet: false };
    p.prev = null;
  }

  // shared by every mode: start the clock on a hole and tell everyone
  // Wind for the hole about to start: evolves through the round (direction drifts, strength
  // builds or eases hole to hole) and carries a gust pattern. Everyone gets the same values.
  rollWind(hole) {
    if (hole.mini) return { wind: { x: 0, y: 0 }, gust: null };
    const [lo, hi] = WIND_RANGE[hole.theme] || (COURSES[hole.theme]?.real && COURSES[hole.theme].wind) || [3, 18];
    const rnd = this.rng;
    if (!this._wind) this._wind = { dir: rnd() * Math.PI * 2, spd: lo + (hi - lo) * rnd() };
    const W = this._wind;
    W.dir += (rnd() - 0.5) * 1.4;
    W.spd = Math.max(lo, Math.min(hi, W.spd * 0.45 + (lo + (hi - lo) * rnd()) * 0.55 + (rnd() - 0.5) * 4));
    const gusty = hole.theme === 'mountain' || hole.theme === 'fantasy' ? 1.3 : 1;
    const gust = W.spd < 1 ? null : {
      amp: r2((0.14 + 0.22 * rnd()) * gusty), veer: r2(0.07 + 0.14 * rnd()),
      p1: r2(9 + 7 * rnd()), p2: r2(5 + 4 * rnd()), p3: r2(12 + 9 * rnd()),
      a: r2(rnd() * 6.28), b: r2(rnd() * 6.28), c: r2(rnd() * 6.28),
    };
    return { wind: { x: r1(Math.cos(W.dir) * W.spd), y: r1(Math.sin(W.dir) * W.spd) }, gust };
  }

  // Today's green conditions for this hole (speed, firmness, moisture), within the course's range.
  rollGreens(hole) {
    const g = COURSES[hole.theme]?.greens;
    if (!g || hole.mini || hole.drive) return {};
    const rnd = this.rng, pickR = (r) => Math.round((r[0] + (r[1] - r[0]) * rnd()) * 100) / 100;
    const cond = { stimp: Math.round(pickR(g.stimp) * 10) / 10, firm: pickR(g.firm), moist: pickR(g.moist) };
    return { cond, greenDecel: greenDecelFor(cond) };
  }

  beginHole(hole, idx, count, limit, extra = {}) {
    this.clearTimers();
    this._endPending = false;
    hole = { ...hole, ...this.rollWind(hole), ...this.rollGreens(hole) }; // per-room copy: course holes are shared & cached
    this.hole = hole;
    this.holeIdx = idx;
    this.phase = 'playing';
    this.holeStart = now();
    this.startAt = this.holeStart + INTRO_MS;
    this.deadline = this.startAt + limit;
    this.emit('hole:start', {
      holeIdx: idx, holeCount: count, hole, startAt: this.startAt, deadline: this.deadline,
      holeStart: this.holeStart, serverNow: now(), ...extra,
    });
    this.broadcastState();
    this.later(() => this.endHole(), this.deadline - now());
    this.later(() => this.checkHoleDone(), INTRO_MS + 50);
  }

  nextHole() {
    if (this.cup) return this.cup.nextHole();
    if (this.tour) {
      this.clearTimers();
      this.holeIdx++;
      if (sessionNextHole(this)) return this.finishGame();
      for (const p of this.playersList()) if (p.ball) p.ball.lie = surfaceAt(this.hole, p.ball.x, p.ball.y);
      return this.beginHole(this.hole, this.holeIdx, this.holes.length, this.hole.mini ? 150_000 : 240_000, { tour: true, tourHole: this.tourQueue[this.holeIdx] });
    }
    this.clearTimers();
    this.holeIdx++;
    if (this.holeIdx >= this.holes.length) return this.finishGame();
    this.hole = this.holes[this.holeIdx];
    const mode = this.settings.mode;
    const limit = mode === 'battle' ? 100_000 : mode === 'ctp' || mode === 'longest' ? 45_000 : this.hole.mini ? 150_000 : 240_000;
    for (const p of this.playersList()) { this.placeBall(p); p.ball.lie = surfaceAt(this.hole, p.ball.x, p.ball.y); }
    this.beginHole(this.hole, this.holeIdx, this.holes.length, limit, { double: mode === 'battle' && this.holeIdx === this.holes.length - 1 });
  }

  shoot(pid, data) {
    const p = this.players.get(pid);
    if (!p || this.phase !== 'playing' || !p.ball) return 'Not your moment.';
    const t = now();
    if (t < this.startAt - 150) return 'Hole is starting…';
    if (this.cup) { const err = this.cup.validateShot(p); if (err) return err; }
    if (p.ball.done) return 'You already finished this hole.';
    if (t < p.ball.busyUntil - 120) return 'Ball still moving.';
    if (!data || typeof data !== 'object') return 'Bad shot.';
    const angle = Number(data.angle), power = Number(data.power);
    let club = String(data.club || '');
    if (!Number.isFinite(angle) || !Number.isFinite(power) || power <= 0 || power > 1.0001) return 'Bad shot.';
    if (!CLUBS[club]) return 'Bad club.';
    const h = this.hole;
    if (h.mini) club = 'putter';
    if (h.drive && club !== 'driver' && club !== 'wood' && club !== 'wood5') club = 'driver';

    const opts = { t0: (t - this.holeStart) / 1000, rng: this.rng, isTee: p.ball.strokes === 0, plugged: !!p.ball.plugged,
      shape: club !== 'putter' && SHAPES[data.shape] ? data.shape : 'straight', hand: data.hand === 'L' ? 'L' : 'R',
      spin: clampSpin(club, data.spin && typeof data.spin === 'object' ? data.spin : null) }; // player spin, held to the club's limits
    // read the lie (surface, rough depth, bunker type, plugged, slope under the ball) for this shot's line
    const lie = lieInfo(h, { x: p.ball.x, y: p.ball.y }, angle, { isTee: opts.isTee, plugged: opts.plugged, hand: opts.hand });
    opts.lieInfo = lie;
    const used = null; // no power-ups or boosts: every shot is pure skill

    // One-tap swing meter: the shot is computed here from where the player stopped the needle (no dice rolls)
    let meter = null;
    let shotPower = power;
    if (data.swing && typeof data.swing === 'object') {
      const pos = Number(data.swing.pos), target = Number(data.swing.target), dir = Number(data.swing.dir) < 0 ? -1 : 1;
      if (!Number.isFinite(pos) || !Number.isFinite(target)) return 'Bad swing.';
      const laser = false;
      // directional meter (left ↔ right) — tapped before the power meter
      const dRaw = Number(data.swing.aimDir);
      const ad = aimDirEffect(club, Number.isFinite(dRaw) ? dRaw : 0, { laser });
      // power meter: timing tier → distance, accuracy, curve, contact; a hard lie magnifies mistakes
      const m = swingEffect(club, pos, target, dir, lieEffect(lie, club), { laser, pure: ad.grade === 'pure' });
      // a left-handed golfer's hooks, slices and pushes mirror a right-hander's; the direction meter is screen left/right
      const hs = opts.hand === 'L' ? -1 : 1;
      opts.angleDeg = m.angleDeg * hs + ad.angleDeg; opts.curve = m.curve * hs; opts.rollMult = m.rollMult; opts.shapeMult = m.shapeMult;
      opts.spinMult = m.spin; opts.scatter = this.exact ? 0 : m.scatter; // small natural variation, scaled by strike & lie
      shotPower = Math.min(1, m.power);
      meter = { grade: m.grade, pp: m.pp, perfect: m.grade === 'perfect', power: Math.round(Math.min(1.15, Math.max(0, pos)) * 100), laser, dir: ad.grade, dirDeg: r1(ad.angleDeg), flags: m.flags, off: m.off, hook: (dir < 0) !== (opts.hand === 'L'), shape: opts.shape, hand: opts.hand, spin: opts.spin };
    }
    const start = { x: p.ball.x, y: p.ball.y };
    p.prev = { x: p.ball.x, y: p.ball.y, strokes: p.ball.strokes, lie: p.ball.lie, plugged: p.ball.plugged };
    const sim = simulateShot(h, start, { club, angle, power: shotPower }, opts);
    const b = p.ball;
    b.strokes++;
    let penalty = 0;
    if (sim.result === 'water' || sim.result === 'oob') { penalty = 1; b.strokes++; }
    else { b.x = sim.end.x; b.y = sim.end.y; b.plugged = !!sim.plugged; }
    b.lie = surfaceAt(h, b.x, b.y);
    b.busyUntil = t + Math.round(sim.duration * 1000 * BUSY_SCALE) + (FAST ? 5 : 250);

    const out = {
      pid, club, power: r1(power * 100) / 100, angle, path: sim.path, events: sim.events, result: sim.result, penalty,
      strokes: b.strokes, pos: { x: b.x, y: b.y }, lie: b.lie, duration: sim.duration, at: t, used,
      errDeg: sim.errDeg, landing: sim.landing, tee: opts.isTee, meter, wind: sim.wind, plugged: !!b.plugged,
      from: { key: lie.key, name: lie.name, notes: lie.notes },
    };

    const mode = this.settings.mode;
    // stats & records
    const fin = sim.end;
    if (sim.result === 'splash' || sim.result === 'water') this.matchStats.splashes[pid] = (this.matchStats.splashes[pid] || 0) + 1;
    if (sim.events.some((e) => e.type === 'tree')) this.matchStats.trees[pid] = (this.matchStats.trees[pid] || 0) + 1;
    if (opts.isTee && sim.result === 'rest' && (club === 'driver' || club === 'wood' || club === 'wood5') && (h.par >= 4 || h.drive)) {
      const yd = h.drive ? Math.max(0, h.tee.y - fin.y) : Math.hypot(fin.x - h.tee.x, fin.y - h.tee.y);
      const okLie = !SURF[sim.endSurf]?.hazard;
      if (okLie) {
        out.drive = Math.round(yd);
        if (!this.matchStats.longestDrive || yd > this.matchStats.longestDrive.yards) this.matchStats.longestDrive = { pid, name: p.name, yards: Math.round(yd) };
        const rec = records.tryDrive(h.theme, p.name, Math.round(yd));
        if (rec) out.record = { kind: 'drive', ...rec };
      }
    }
    if (opts.isTee && (h.par === 3 || h.ctp) && (sim.result === 'rest' || sim.result === 'holed')) {
      const dist = sim.result === 'holed' ? 0 : Math.hypot(fin.x - h.pin.x, fin.y - h.pin.y);
      if (sim.result === 'holed' || SURF[sim.endSurf]?.green) {
        out.ctp = r1(dist);
        if (!this.matchStats.closest || dist < this.matchStats.closest.yards) this.matchStats.closest = { pid, name: p.name, yards: r1(dist) };
        const rec = records.tryClosest(h.theme, p.name, r1(dist));
        if (rec) out.record = out.record || { kind: 'closest', ...rec };
      }
    }

    const oneShot = mode === 'longest' || mode === 'ctp' || (this.cup && (h.drive || h.ctp));
    if (oneShot && h.drive) {
      b.done = true;
      const yd = sim.result === 'rest' && !SURF[sim.endSurf]?.hazard ? Math.max(0, Math.round(h.tee.y - fin.y)) : 0;
      b.result = yd; out.yards = yd; out.foul = yd === 0;
    } else if (oneShot) {
      b.done = true;
      b.result = sim.result === 'holed' ? 0 : sim.result === 'rest' ? r1(Math.hypot(fin.x - h.pin.x, fin.y - h.pin.y)) : null;
      out.dist = b.result;
      if (sim.result === 'holed') this.matchStats.holeInOnes.push(p.name);
    } else if (sim.result === 'holed') {
      b.done = true; b.holedAt = t + Math.round(sim.duration * 1000 * BUSY_SCALE);
      out.holed = true; out.label = scoreName(b.strokes, h.par);
      if (b.strokes === 1) { this.matchStats.holeInOnes.push(p.name); records.holeInOne(h.theme, p.name); }
      if (b.strokes <= h.par - 2) this.matchStats.eagles[pid] = (this.matchStats.eagles[pid] || 0) + 1;
      if (this.cup) { /* cup handles below */ } else if (mode === 'battle') {
        const firstDone = this.playersList().filter((q) => q.ball?.done && !q.ball.dnf).length === 1;
        if (firstDone) {
          const nd = Math.min(this.deadline, b.holedAt + 25_000);
          if (nd < this.deadline) {
            this.deadline = nd; this.clearTimers();
            this.later(() => this.endHole(), this.deadline - now());
            this.emit('hole:deadline', { deadline: this.deadline, by: p.name });
          }
        }
      }
    } else if (b.strokes >= this.cap(h)) {
      b.done = true; b.dnf = true; out.dnf = true; out.label = 'Picked up';
    }
    out.done = b.done;
    out.ballId = b.id || pid;
    if (this.cup) this.cup.afterShot(p, out);
    this.emit('shot', out);
    this.broadcastState();
    this.checkHoleDone();
    return null;
  }

  mulligan() { return 'Mulligans and power-ups have been removed.'; }

  checkHoleDone() {
    if (this.phase !== 'playing') return;
    const active = this.playersList().filter((p) => p.connected && p.ball);
    if (!active.length) return; // everyone dropped: wait for reconnects (hole deadline still applies)
    if (active.some((p) => !p.ball?.done)) return;
    const busy = Math.max(0, ...this.playersList().map((p) => (p.ball?.busyUntil || 0) - now()));
    if (this._endPending) return;
    this._endPending = true;
    this.later(() => { this._endPending = false; this.endHole(); }, busy + (FAST ? 50 : 1400));
  }

  endHole() {
    if (this.phase !== 'playing') return;
    this._endPending = false;
    this.clearTimers();
    if (this.cup) {
      const r = this.cup.endHole();
      const c = this.cup.clinchCheck(); // decided mid-round? stop right here
      if (c) return this.cup.clinch(c);
      this.phase = 'holeEnd';
      this.emit('hole:end', { cup: true, holeIdx: this.holeIdx, ...r, points: this.cup.points, next: now() + HOLE_END_MS });
      this.broadcastState();
      this.later(() => this.cup.nextHole(), HOLE_END_MS);
      return;
    }
    if (this.tour) {
      const results = sessionEndHole(this);
      this.phase = 'holeEnd';
      this.emit('hole:end', { holeIdx: this.holeIdx, results, standings: this.standings(), next: now() + HOLE_END_MS, last: this.holeIdx >= this.holes.length - 1, tour: true });
      this.broadcastState();
      this.later(() => this.nextHole(), HOLE_END_MS);
      return;
    }
    const h = this.hole, i = this.holeIdx, mode = this.settings.mode;
    const ps = this.playersList();
    const double = mode === 'battle' && i === this.holes.length - 1;
    const results = [];
    if (mode === 'classic' || mode === 'mini') {
      for (const p of ps) {
        const b = p.ball;
        if (!b.done) { b.dnf = true; b.strokes = this.cap(h); }
        p.scores[i] = b.strokes; p.total += b.strokes;
        p.holeData[i] = { strokes: b.strokes, dnf: b.dnf, label: b.dnf ? 'Picked up' : scoreName(b.strokes, h.par) };
        results.push({ pid: p.id, strokes: b.strokes, dnf: b.dnf, label: p.holeData[i].label });
      }
    } else if (mode === 'battle') {
      const fin = ps.filter((p) => p.ball.done && !p.ball.dnf).sort((a, b) => a.ball.holedAt - b.ball.holedAt || a.ball.strokes - b.ball.strokes);
      for (const p of ps) {
        const rank = fin.indexOf(p);
        let pts = rank >= 0 ? BATTLE_POINTS[rank] || 1 : 0;
        if (rank >= 0 && p.ball.strokes === 1) pts += 5;
        if (rank >= 0 && p.ball.strokes < h.par) pts += 2;
        pts *= double ? 2 : 1;
        p.points += pts; p.total += p.ball.done && !p.ball.dnf ? p.ball.strokes : this.cap(h);
        p.scores[i] = rank >= 0 ? p.ball.strokes : null;
        p.holeData[i] = { strokes: p.ball.strokes, rank: rank >= 0 ? rank + 1 : null, pts, dnf: rank < 0 };
        results.push({ pid: p.id, strokes: p.ball.strokes, rank: rank >= 0 ? rank + 1 : null, pts, dnf: rank < 0, label: rank >= 0 ? scoreName(p.ball.strokes, h.par) : 'DNF' });
      }
    } else if (mode === 'ctp') {
      const valid = ps.filter((p) => p.ball.done && p.ball.result !== null && p.ball.result !== undefined).sort((a, b) => a.ball.result - b.ball.result);
      for (const p of ps) {
        const rank = valid.indexOf(p);
        let pts = rank >= 0 ? BATTLE_POINTS[rank] || 1 : 0;
        if (rank >= 0 && p.ball.result === 0) pts += 10;
        p.points += pts;
        const d = rank >= 0 ? p.ball.result : null;
        p.scores[i] = d; p.total += d ?? 100;
        if (d !== null && (p.best === 0 || d < p.best)) p.best = d;
        p.holeData[i] = { dist: d, rank: rank >= 0 ? rank + 1 : null, pts };
        results.push({ pid: p.id, dist: d, rank: rank >= 0 ? rank + 1 : null, pts, label: d === null ? 'No score' : d === 0 ? 'ACE!' : `${d} yd` });
      }
    } else if (mode === 'longest') {
      const sorted = [...ps].sort((a, b) => (b.ball.result || 0) - (a.ball.result || 0));
      for (const p of ps) {
        const yd = p.ball.result || 0;
        p.scores[i] = yd; p.total += yd; if (yd > p.best) p.best = yd;
        const rank = sorted.indexOf(p) + 1;
        p.holeData[i] = { yards: yd, rank };
        results.push({ pid: p.id, yards: yd, rank, label: yd ? `${yd} yd` : 'Foul!' });
      }
    }
    this.phase = 'holeEnd';
    const last = i >= this.holes.length - 1;
    this.emit('hole:end', { holeIdx: i, results, standings: this.standings(), next: now() + HOLE_END_MS, last, double });
    this.broadcastState();
    this.later(() => this.nextHole(), HOLE_END_MS);
  }

  standings() {
    if (this.cup) {
      return this.playersList().filter((p) => p.team).map((p) => ({ pid: p.id, name: p.name, team: p.team, points: this.cup.stats.get(p.id)?.points || 0, rank: 0, total: 0, toPar: 0, best: 0 }))
        .sort((a, b) => b.points - a.points).map((x, i) => ({ ...x, rank: i + 1 }));
    }
    if (this.tour) return sessionStandings(this);
    const mode = this.settings.mode;
    const ps = this.playersList();
    const parSoFar = (p) => p.scores.reduce((a, s, i) => a + (s !== undefined ? this.holes[i]?.par || 0 : 0), 0);
    let sorted;
    if (mode === 'classic' || mode === 'mini') sorted = [...ps].sort((a, b) => a.total - b.total);
    else if (mode === 'battle') sorted = [...ps].sort((a, b) => b.points - a.points || a.total - b.total);
    else if (mode === 'ctp') sorted = [...ps].sort((a, b) => b.points - a.points || a.total - b.total);
    else sorted = [...ps].sort((a, b) => b.best - a.best || b.total - a.total);
    let lastKey = null, lastRank = 0;
    return sorted.map((p, k) => {
      const key = mode === 'classic' || mode === 'mini' ? p.total : mode === 'longest' ? p.best : p.points;
      const rank = key === lastKey ? lastRank : k + 1;
      lastKey = key; lastRank = rank;
      return { pid: p.id, name: p.name, rank, total: p.total, toPar: p.total - parSoFar(p), points: p.points, best: p.best };
    });
  }

  finishGame() {
    this.clearTimers();
    this.phase = 'finished';
    if (this.tour) {
      for (const p of this.playersList()) { p.ball = null; p.spectator = false; }
      const res = sessionFinish(this);
      this.emit('game:end', { ...res, at: now(), settings: this.settings, standings: this.standings(), players: [], pars: [] });
      this.sysChat('🏁 Session over — the tournament leaderboard is updated.');
      this.broadcastState();
      return;
    }
    const st = this.standings();
    const ms = this.matchStats;
    const awards = [];
    const nameOf = (id) => this.players.get(id)?.name || '?';
    if (st.length && st.filter((s) => s.rank === 1).length === 1) awards.unshift({ icon: '👑', title: 'Champion', text: st[0].name });
    if (ms.longestDrive) awards.push({ icon: '💥', title: 'Big Hitter', text: `${ms.longestDrive.name} — ${ms.longestDrive.yards} yd drive` });
    if (ms.closest) awards.push({ icon: '🎯', title: 'Dart Thrower', text: `${ms.closest.name} — ${ms.closest.yards < 1 ? 'in the cup' : `${Math.round(ms.closest.yards * 3)} ft from the pin`}` });
    for (const n of new Set(ms.holeInOnes)) awards.push({ icon: '🏆', title: 'Hole in One Club', text: n });
    const top = (o) => Object.entries(o).sort((a, b) => b[1] - a[1])[0];
    const sp = top(ms.splashes); if (sp) awards.push({ icon: '🐟', title: 'Fish Whisperer', text: `${nameOf(sp[0])} — ${sp[1]} splash${sp[1] > 1 ? 'es' : ''}` });
    const tr = top(ms.trees); if (tr) awards.push({ icon: '🌳', title: 'Lumberjack', text: `${nameOf(tr[0])} — hit ${tr[1]} tree${tr[1] > 1 ? 's' : ''}` });
    const eg = top(ms.eagles); if (eg) awards.push({ icon: '🦅', title: 'Eagle Eye', text: `${nameOf(eg[0])} — ${eg[1]} eagle${eg[1] > 1 ? 's' : ''} or better` });
    const result = {
      at: now(), settings: this.settings, standings: st, awards,
      players: this.playersList().map((p) => ({ id: p.id, name: p.name, avatar: p.avatar, scores: p.scores, holeData: p.holeData, total: p.total, points: p.points, best: p.best })),
      pars: this.holes.map((h) => h.par),
    };
    this.history.unshift({ at: result.at, settings: this.settings, winner: st[0]?.name, standings: st });
    this.history = this.history.slice(0, 10);
    records.matchPlayed();
    this.emit('game:end', result);
    const winners = st.filter((s) => s.rank === 1).map((s) => s.name);
    this.sysChat(winners.length > 1 ? `🤝 Tie between ${winners.join(' & ')}! GG everyone.` : `🏆 ${st[0]?.name || 'Someone'} wins! GG everyone.`);
    this.broadcastState();
  }

  // ---------- social ----------
  chatMsg(pid, text, teamOnly = false) {
    const p = this.players.get(pid);
    if (!p) return;
    if (teamOnly && !p.team) return 'Team chat opens once the Cup starts.';
    const t = now();
    p.chatTimes = p.chatTimes.filter((x) => t - x < 5000);
    if (p.chatTimes.length >= 5) return 'Slow down! 🐢';
    const txt = clean(text, 140);
    if (!txt) return;
    p.chatTimes.push(t);
    const msg = { id: crypto.randomUUID(), pid, name: p.name, color: p.avatar.color, text: txt, t, team: teamOnly ? p.team : null };
    if (teamOnly) {
      for (const q of this.playersList()) if (q.team === p.team && q.connected) this.io.to(q.socketId).emit('chat', msg);
      return;
    }
    this.chat.push(msg); if (this.chat.length > 40) this.chat.shift();
    this.emit('chat', msg);
  }
  emote(pid, emoji) {
    const p = this.players.get(pid);
    if (!p || !EMOTES.includes(emoji)) return;
    const t = now();
    if (p.lastEmote && t - p.lastEmote < 600) return;
    p.lastEmote = t;
    this.emit('emote', { pid, emoji });
  }
}

export class RoomManager {
  constructor(io) {
    this.io = io;
    this.rooms = new Map();
    setInterval(() => this.sweep(), 60_000).unref();
  }
  newCode() {
    for (let i = 0; i < 1000; i++) {
      let c = '';
      for (let k = 0; k < 5; k++) c += CODE_CHARS[crypto.randomInt(CODE_CHARS.length)];
      if (!this.rooms.has(c)) return c;
    }
    throw new Error('no codes');
  }
  create() {
    if (this.rooms.size >= 2000) return null;
    const code = this.newCode();
    const room = new Room(code, this.io, () => {});
    this.rooms.set(code, room);
    return room;
  }
  get(code) { return this.rooms.get(String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '')); }
  sweep() {
    const t = now();
    for (const [code, r] of this.rooms) {
      const anyone = r.connectedPlayers().length > 0;
      if (anyone) { r.lastActive = t; continue; }
      if (t - r.lastActive > 20 * 60_000) { r.destroy(); this.rooms.delete(code); }
    }
  }
}
export { EMOTES, COLORS, POWERUPS };
