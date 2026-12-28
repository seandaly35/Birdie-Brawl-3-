// Birdie Brawl — a room session that plays holes of a tournament round (or a playoff hole).
// The room is only a place to play together; every hole score goes straight into the persistent
// tournament (server/tournaments.js). Players who already have a score for a hole watch it, and
// anyone who joined late or dropped out picks up their missing holes at the end of the session.
import { getHole, COURSES } from '../shared/courses.js';
import { tours, publicView, capFor } from './tournaments.js';
import { scoreName } from './game.js';

const tp = (T, p) => (p?.tourPid ? T.players.find((x) => x.id === p.tourPid) : null);

export function sessionStart(room) {
  const T = tours.get(room.tour);
  if (!T) return 'Tournament not found.';
  if (T.status === 'complete') return 'This tournament is over — see the final leaderboard.';
  const here = room.connectedPlayers().filter((p) => tp(T, p));
  let queue;
  if (T.status === 'playoff') {
    const missing = T.playoff.alive.filter((id) => !here.some((p) => p.tourPid === id)).map((id) => T.players.find((x) => x.id === id)?.name);
    if (missing.length) return `The playoff needs every tied player in this room — waiting for ${missing.join(', ')}.`;
    queue = [tours.startPlayoffHole(T)];
    room.tourPlayoff = true;
  } else {
    const need = new Set();
    for (const p of here) for (const i of tours.pending(T, tp(T, p))) need.add(i);
    if (!need.size) return here.some((p) => tp(T, p).status === 'active') ? `Everyone here has finished round ${T.round}. The next round opens when the whole field is in.` : 'Nobody in this room is still in the tournament.';
    queue = [...need].sort((a, b) => a - b);
    room.tourPlayoff = false;
  }
  room.tourRound = T.round;
  room.tourQueue = queue;
  room.holes = queue.map((i) => getHole(T.course, i));
  room._wind = null;
  for (const p of room.playersList()) if (!p.connected) { room.players.delete(p.id); room.order = room.order.filter((x) => x !== p.id); }
  for (const p of room.playersList()) Object.assign(p, { total: 0, points: 0, scores: [], holeData: [], best: 0, powerup: null, ball: null, late: false, spectator: false, team: null });
  room.matchStats = { longestDrive: null, closest: null, holeInOnes: [], splashes: {}, trees: {}, eagles: {} };
  room.phase = 'playing';
  room.holeIdx = -1;
  room.emit('game:start', { settings: room.settings, holeCount: room.holes.length, tour: true });
  room.sysChat(room.tourPlayoff ? `⚔️ Sudden-death playoff — ${T.name}` : `🏆 ${T.name} · Round ${T.round} of ${T.rounds} on ${COURSES[T.course].name} — ${queue.length} hole${queue.length > 1 ? 's' : ''} to play here.`);
  room.nextHole();
  return null;
}

// returns true if the session should finish instead of starting another hole
export function sessionNextHole(room) {
  const T = tours.get(room.tour);
  if (!T) return true;
  if (room.holeIdx >= room.holes.length) {
    // catch-up: anyone here still missing holes of this round plays them now
    if (room.tourPlayoff || T.status !== 'open' && T.status !== 'playing' || T.round !== room.tourRound) return true;
    const need = new Set();
    for (const p of room.connectedPlayers()) for (const i of tours.pending(T, tp(T, p))) need.add(i);
    if (!need.size) return true;
    const extra = [...need].sort((a, b) => a - b);
    room.tourQueue.push(...extra);
    room.holes.push(...extra.map((i) => getHole(T.course, i)));
    room.sysChat(`🔁 Catch-up: ${extra.length} more hole${extra.length > 1 ? 's' : ''} for players who joined late.`);
  }
  if (T.status === 'complete' || (!room.tourPlayoff && (T.status === 'playoff' || T.round !== room.tourRound))) return true;
  const hi = room.tourQueue[room.holeIdx];
  room.hole = room.holes[room.holeIdx];
  for (const p of room.playersList()) {
    const e = tp(T, p);
    const plays = e && e.status === 'active' && (room.tourPlayoff ? T.status === 'playoff' && T.playoff.alive.includes(e.id) : tours.pending(T, e).includes(hi));
    if (plays) { room.placeBall(p); p.spectator = false; } else { p.ball = null; p.spectator = true; }
  }
  if (!room.playersList().some((p) => p.ball)) { // nobody here needs this hole (e.g. they left): skip it
    room.holeIdx++;
    return sessionNextHole(room);
  }
  return false;
}

export function sessionEndHole(room) {
  const T = tours.get(room.tour);
  const i = room.holeIdx, h = room.hole, hi = room.tourQueue[i];
  const results = [];
  for (const p of room.playersList()) {
    const b = p.ball, e = T && tp(T, p);
    if (!b || !e) continue;
    if (!b.done) {
      if (!p.connected && b.strokes === 0) { results.push({ pid: p.id, strokes: null, dnf: true, label: 'Left — plays it later' }); continue; }
      b.dnf = true; b.strokes = capFor(h.par);
    }
    const err = tours.recordHole(T, e.id, hi, b.strokes, { playoff: room.tourPlayoff });
    p.scores[i] = b.strokes; p.total += b.strokes;
    p.holeData[i] = { strokes: b.strokes, dnf: b.dnf, label: b.dnf ? 'Picked up' : scoreName(b.strokes, h.par) };
    results.push({ pid: p.id, strokes: b.strokes, dnf: b.dnf, label: err && err !== 'Already recorded.' ? err : p.holeData[i].label });
  }
  if (room.tourPlayoff && T?.status === 'playoff') tours.checkPlayoffHole(T, true);
  return results;
}

export function sessionStandings(room) {
  const T = tours.get(room.tour);
  if (!T) return [];
  const view = publicView(T).leaderboard;
  const byTour = new Map(room.playersList().filter((p) => p.tourPid).map((p) => [p.tourPid, p]));
  return view.filter((r) => byTour.has(r.id) && r.status === 'active').map((r) => ({ pid: byTour.get(r.id).id, name: r.name, rank: r.pos || 0, total: r.strokes, toPar: r.toPar, points: r.pts, best: 0, pos: r.posLabel, status: r.status }));
}

export function sessionFinish(room) {
  const T = tours.get(room.tour);
  return { tour: T ? publicView(T) : null, sessionHoles: room.tourQueue?.length || 0 };
}
