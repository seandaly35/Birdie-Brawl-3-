// Birdie Brawl — HTTP + real-time server.
import express from 'express';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Server } from 'socket.io';
import { RoomManager, MAX_PLAYERS } from './game.js';
import { records } from './records.js';
import { COURSES } from '../shared/courses.js';
import { tours, publicView, summary } from './tournaments.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PORT = Number(process.env.PORT) || 3000;

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', true);
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  next();
});
// Always revalidate (ETag) so a new deploy shows up on the next page load — no stale game code.
const staticOpts = { maxAge: 0, setHeaders: (res) => res.setHeader('Cache-Control', 'no-cache') };
app.use('/shared', express.static(path.join(ROOT, 'shared'), staticOpts));
app.use(express.static(path.join(ROOT, 'public'), { ...staticOpts, index: false }));

// index.html with absolute link-preview URLs (group chats need absolute og:image)
import fs from 'node:fs';
const INDEX = fs.readFileSync(path.join(ROOT, 'public', 'index.html'), 'utf8');
function sendIndex(req, res) {
  const origin = process.env.PUBLIC_URL || `${req.protocol}://${req.get('host')}`;
  const code = String(req.params.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
  let html = INDEX.replace('content="/og.png"', `content="${origin}/og.png"`);
  if (code) html = html.replace('Join my private golf room.', `Room ${code} is waiting for you.`);
  res.setHeader('Cache-Control', 'no-cache');
  res.type('html').send(html);
}
app.get('/', sendIndex);

const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: process.env.CORS_ORIGIN || false },
  pingInterval: 10_000,
  pingTimeout: 20_000,
  maxHttpBufferSize: 32_000,
  connectionStateRecovery: { maxDisconnectionDuration: 2 * 60_000 },
});
const manager = new RoomManager(io);
// every change to a tournament is pushed to everyone watching it, and to its live session rooms
tours.onChange((T, events) => {
  const ch = `tour:${T.id}`;
  if (events.some((e) => e.type === 'deleted')) { io.to(ch).emit('tour:deleted', { id: T.id }); return; }
  clearTimeout(T._push);
  T._push = setTimeout(() => io.to(ch).emit('tour:update', { ...publicView(T), sessions: sessionsOf(T.id) }), 60);
  const big = events.filter((e) => ['cut', 'roundStart', 'roundEnd', 'playoff', 'complete', 'restart'].includes(e.type));
  if (big.length) io.to(ch).emit('tour:event', { id: T.id, events: big });
  for (const r of manager.rooms.values()) if (r.tour === T.id) r.broadcastState();
});

app.get('/healthz', (_req, res) => res.json({ ok: true, rooms: manager.rooms.size }));
app.get('/api/records', (_req, res) => {
  const d = records.all();
  res.json({ matches: d.matches || 0, courses: Object.fromEntries(Object.keys(COURSES).map((id) => [id, d.courses[id] || null])) });
});
app.get('/api/room/:code', (req, res) => {
  const r = manager.get(req.params.code);
  if (!r) return res.status(404).json({ ok: false });
  res.json({ ok: true, code: r.code, phase: r.phase, players: r.playersList().map((p) => p.name), settings: r.settings, full: r.players.size >= MAX_PLAYERS, max: MAX_PLAYERS });
});
app.get('/api/tour/:id', (req, res) => {
  const T = tours.get(req.params.id);
  if (!T) return res.status(404).json({ ok: false });
  res.json({ ok: true, ...summary(T) });
});
// invite links: /r/ABCDE (rooms) and /t/ABCDEF (tournaments)
app.get(['/r/:code', '/join/:code'], sendIndex);
app.get('/t/:tcode', sendIndex);

// live tournament sessions (rooms playing a round right now)
const sessionsOf = (id) => [...manager.rooms.values()].filter((r) => r.tour === id && r.connectedPlayers().length)
  .map((r) => ({ code: r.code, phase: r.phase, players: r.connectedPlayers().map((p) => p.name), hole: r.phase === 'playing' || r.phase === 'holeEnd' ? (r.tourQueue?.[r.holeIdx] ?? null) : null, full: r.players.size >= MAX_PLAYERS }));

io.on('connection', (socket) => {
  const ctx = () => {
    const room = socket.data.code ? manager.get(socket.data.code) : null;
    return { room, pid: socket.data.pid };
  };
  const ack = (cb, v) => { if (typeof cb === 'function') cb(v); };
  const wrap = (fn) => (...args) => {
    const cb = typeof args[args.length - 1] === 'function' ? args.pop() : null;
    try { const err = fn(...args); ack(cb, err ? { ok: false, error: err } : { ok: true }); }
    catch (e) { console.error(e); ack(cb, { ok: false, error: 'Server error' }); }
  };

  socket.on('time', (cb) => ack(cb, Date.now()));

  const enter = (room, data, cb, hook) => {
    const res = room.addPlayer(socket, data || {});
    if (res.error) return ack(cb, { ok: false, error: res.error });
    hook?.(res.player);
    // leave any previous room
    if (socket.data.code && socket.data.code !== room.code) {
      const old = manager.get(socket.data.code);
      socket.leave(socket.data.code);
      old?.disconnect(socket.id);
    }
    socket.data.code = room.code;
    socket.data.pid = res.player.id;
    socket.join(room.code);
    ack(cb, {
      ok: true, you: { id: res.player.id, token: res.player.token }, state: room.state(), chat: room.chat,
      hole: room.phase === 'playing' || room.phase === 'holeEnd' ? { holeIdx: room.holeIdx, holeCount: room.holes.length, hole: room.hole, startAt: room.startAt, deadline: room.deadline, holeStart: room.holeStart, serverNow: Date.now(), double: room.settings.mode === 'battle' && room.holeIdx === room.holes.length - 1 } : null,
      history: room.history,
    });
  };

  socket.on('room:create', (data, cb) => {
    const room = manager.create();
    if (!room) return ack(cb, { ok: false, error: 'Server is busy, try again soon.' });
    enter(room, data, cb);
    if (data?.settings) room.updateSettings(socket.data.pid, data.settings);
  });
  socket.on('room:join', (data, cb) => {
    const room = manager.get(data?.code);
    if (!room) return ack(cb, { ok: false, error: 'Room not found. Check the code — rooms close after everyone leaves.' });
    if (room.tour && !(data?.token && room.playersList().some((p) => p.token === data.token))) return ack(cb, { ok: false, error: 'That is a tournament session — open the tournament and press Play.' });
    enter(room, data, cb);
  });
  socket.on('room:leave', wrap(() => {
    const { room, pid } = ctx();
    if (room && pid) room.removePlayer(pid, `${room.players.get(pid)?.name || 'Someone'} left`);
    socket.leave(socket.data.code || '');
    socket.data.code = null; socket.data.pid = null;
  }));
  socket.on('room:settings', wrap((s) => { const { room, pid } = ctx(); return room ? room.updateSettings(pid, s) : 'No room'; }));
  socket.on('room:kick', wrap((target) => { const { room, pid } = ctx(); return room ? room.kick(pid, String(target)) : 'No room'; }));
  socket.on('game:start', wrap(() => { const { room, pid } = ctx(); return room ? room.startGame(pid) : 'No room'; }));
  socket.on('game:lobby', wrap(() => { const { room, pid } = ctx(); return room ? room.backToLobby(pid) : 'No room'; }));
  socket.on('game:skip', wrap(() => { const { room, pid } = ctx(); return room ? room.skipHole(pid) : 'No room'; }));
  socket.on('shot', wrap((d) => { const { room, pid } = ctx(); return room ? room.shoot(pid, d) : 'No room'; }));
  socket.on('mulligan', wrap(() => { const { room, pid } = ctx(); return room ? room.mulligan(pid) : 'No room'; }));
  socket.on('chat', wrap((t, team) => {
    const { room, pid } = ctx();
    if (!room) return 'No room';
    if (t && typeof t === 'object') return room.chatMsg(pid, t.text, !!t.team);
    return room.chatMsg(pid, t, !!team);
  }));
  socket.on('draft:pick', wrap((target) => { const { room, pid } = ctx(); return room?.cup ? room.cup.draftPick(pid, target) : 'No draft'; }));
  socket.on('draft:name', wrap((d) => { const { room, pid } = ctx(); return room?.cup ? room.cup.setTeamName(pid, d?.name, d?.confirm !== false) : 'No draft'; }));
  socket.on('draft:captain', wrap((d) => { const { room, pid } = ctx(); return room?.cup ? room.cup.replaceCaptain(pid, d?.team, d?.pid) : 'No draft'; }));
  socket.on('cup:pick', wrap((choice) => { const { room, pid } = ctx(); return room ? room.pickShot(pid, choice) : 'No room'; }));
  socket.on('debug:tie', wrap(() => { // test-only hook (BB_FAST=1): force the Cup to finish level to exercise the playoff
    const { room } = ctx();
    if (process.env.BB_FAST !== '1' || !room?.cup) return 'Not available';
    room.cup.forceTie = true;
  }));
  socket.on('debug:limit', wrap((ms) => { // test-only hook (BB_FAST=1): short hole clock so idle test golfers time out quickly
    const { room } = ctx();
    if (process.env.BB_FAST !== '1' || !room) return 'Not available';
    room.debugLimit = Math.max(500, Number(ms) || 0);
  }));
  socket.on('debug:wind', wrap((w) => { // test-only hook (BB_FAST=1): pin the wind so shots can be compared
    const { room } = ctx();
    if (process.env.BB_FAST !== '1' || !room?.hole) return 'Not available';
    room.hole.wind = { x: Number(w?.x) || 0, y: Number(w?.y) || 0 }; room.hole.gust = w?.gust || null;
  }));
  socket.on('debug:exact', wrap(() => { // test-only hook (BB_FAST=1): no natural shot variation, so strikes can be compared exactly
    const { room } = ctx();
    if (process.env.BB_FAST !== '1' || !room) return 'Not available';
    room.exact = true;
  }));

  // ---------------- tournaments ----------------
  const tw = (fn) => (d, cb) => { try { ack(cb, fn(d || {})); } catch (e) { console.error(e); ack(cb, { ok: false, error: 'Server error' }); } };
  const watch = (T) => { for (const r of socket.rooms) if (r.startsWith('tour:') && r !== `tour:${T.id}`) socket.leave(r); socket.join(`tour:${T.id}`); };
  const meOf = (T, p) => (p ? { pid: p.id, name: p.name, status: p.status, pending: tours.pending(T, p), host: p.id === T.hostPid } : null);
  const view = (T) => ({ ...publicView(T), sessions: sessionsOf(T.id) });
  const isHost = (T, d) => tours.isHost(T, d.hostKey) || (!!d.key && tours.auth(T, { key: d.key }).player?.id === T.hostPid && !!T.hostPid);
  socket.on('tour:create', tw((d) => {
    if (tours.all().filter((t) => t.status !== 'complete').length > 400) return { ok: false, error: 'Too many tournaments running — try again later.' };
    const { T, hostKey, entry } = tours.create(d.settings, d.play === false ? null : { name: d.name, color: d.color });
    if (entry && !entry.ok) return { ok: false, error: entry.error };
    watch(T);
    return { ok: true, id: T.id, hostKey, key: entry?.key || null, pin: entry?.pin || null, view: view(T), me: meOf(T, entry?.player) };
  }));
  socket.on('tour:view', tw((d) => {
    const T = tours.get(d.id);
    if (!T) return { ok: false, error: 'Tournament not found. Check the code.' };
    watch(T);
    const p = d.key ? tours.auth(T, { key: d.key }).player : null;
    return { ok: true, view: view(T), me: meOf(T, p), host: isHost(T, d) };
  }));
  socket.on('tour:enter', tw((d) => {
    const T = tours.get(d.id);
    if (!T) return { ok: false, error: 'Tournament not found.' };
    const already = d.key ? tours.auth(T, { key: d.key }).player : null;
    if (already) return { ok: true, key: d.key, me: meOf(T, already), view: view(T), already: true }; // no double entries
    const r = tours.register(T, { name: d.name, color: d.color });
    if (!r.ok) return { ok: false, error: r.error };
    watch(T);
    return { ok: true, key: r.key, pin: r.pin, me: meOf(T, r.player), view: view(T) };
  }));
  socket.on('tour:rejoin', tw((d) => {
    const T = tours.get(d.id);
    const r = tours.auth(T, { name: d.name, pin: d.pin });
    if (!r.player) return { ok: false, error: r.error };
    watch(T);
    return { ok: true, key: r.key, me: meOf(T, r.player), view: view(T), host: r.player.id === T.hostPid };
  }));
  socket.on('tour:list', tw((d) => ({ ok: true, list: (Array.isArray(d.ids) ? d.ids.slice(0, 50) : []).map((id) => tours.get(id)).filter(Boolean).map(summary) })));
  socket.on('tour:host', tw((d) => {
    const T = tours.get(d.id);
    if (!T) return { ok: false, error: 'Tournament not found.' };
    if (!isHost(T, d)) return { ok: false, error: 'Only the tournament host can do that.' };
    let err = null;
    switch (d.action) {
      case 'settings': { const r = tours.updateSettings(T, d.settings || {}); err = r.error; break; }
      case 'close': err = tours.closeRound(T); break;
      case 'restart': tours.restart(T); break;
      case 'delete': tours.remove(T); return { ok: true, deleted: true };
      case 'remove': err = tours.removePlayer(T, String(d.pid || '')); break;
      case 'reinstate': err = tours.reinstate(T, String(d.pid || '')); break;
      case 'resolve': err = tours.resolveTie(T, d.how === 'share' ? 'share' : 'countback'); break;
      default: err = 'Unknown action.';
    }
    return err ? { ok: false, error: err } : { ok: true, view: view(T) };
  }));
  socket.on('tour:play', (d, cb) => {
    try {
      const T = tours.get(d?.id);
      if (!T) return ack(cb, { ok: false, error: 'Tournament not found.' });
      const a = tours.auth(T, { key: d.key });
      if (!a.player) return ack(cb, { ok: false, error: a.error });
      const P = a.player;
      if (T.status === 'complete') return ack(cb, { ok: false, error: 'This tournament is over.' });
      if (P.status === 'cut') return ack(cb, { ok: false, error: 'You missed the cut — your scores stay on the leaderboard.' });
      if (P.status !== 'active') return ack(cb, { ok: false, error: 'You are no longer in this tournament.' });
      const live = [...manager.rooms.values()].filter((r) => r.tour === T.id);
      const mine = live.find((r) => r.playersList().some((p) => p.tourPid === P.id));
      if (mine) { const ex = mine.playersList().find((p) => p.tourPid === P.id); return enter(mine, { name: P.name, avatar: d.avatar, token: ex.token }, cb); }
      if (!tours.pending(T, P).length && T.status !== 'playoff') return ack(cb, { ok: false, error: `You have finished round ${T.round}. The next round opens when every player is in.` });
      if (T.status === 'playoff' && !T.playoff.alive.includes(P.id)) return ack(cb, { ok: false, error: 'Only the tied players are in the playoff — watch the leaderboard!' });
      const asked = d.room ? manager.get(d.room) : null;
      let room = asked?.tour === T.id && asked.players.size < MAX_PLAYERS ? asked
        : live.find((r) => r.phase === 'lobby' && r.connectedPlayers().length && r.players.size < MAX_PLAYERS);
      if (!room) {
        room = manager.create();
        if (!room) return ack(cb, { ok: false, error: 'Server is busy, try again soon.' });
        room.tour = T.id;
        room.settings = { mode: 'tournament', course: T.course, holes: T.holes, tour: T.id };
      }
      enter(room, { name: P.name, avatar: d.avatar }, cb, (p) => { p.tourPid = P.id; });
    } catch (e) { console.error(e); ack(cb, { ok: false, error: 'Server error' }); }
  });

  socket.on('emote', wrap((e) => { const { room, pid } = ctx(); if (room) room.emote(pid, e); }));
  // PRIVATE AIMING: aim direction, power, club and meters never leave the shooter's device.
  // Others only learn that someone is "lining up" — no data about the shot.
  socket.on('aim', (d) => {
    const { room, pid } = ctx();
    if (!room || room.phase !== 'playing') return;
    socket.to(room.code).volatile.emit('aim', { pid, preparing: !!(d && d.on) });
  });
  socket.on('disconnect', () => {
    const { room } = ctx();
    if (room) room.disconnect(socket.id);
  });
});

// never let one room's bug take the whole server (and every other room) down
process.on('uncaughtException', (e) => console.error('uncaught', e));
process.on('unhandledRejection', (e) => console.error('unhandled', e));

server.listen(PORT, () => console.log(`⛳ Birdie Brawl running on http://localhost:${PORT}`));
export { server, manager };
