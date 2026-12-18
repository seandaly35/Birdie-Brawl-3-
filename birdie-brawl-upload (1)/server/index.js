// Birdie Brawl — HTTP + real-time server.
import express from 'express';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Server } from 'socket.io';
import { RoomManager, MAX_PLAYERS } from './game.js';
import { records } from './records.js';
import { COURSES } from '../shared/courses.js';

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
// invite links: /r/ABCDE
app.get(['/r/:code', '/join/:code'], sendIndex);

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

  const enter = (room, data, cb) => {
    const res = room.addPlayer(socket, data || {});
    if (res.error) return ack(cb, { ok: false, error: res.error });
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
