// Usage: node test/join-bots.mjs <url> <code> <count>  — extra bot golfers for manual/browser testing
import { io } from 'socket.io-client';
import { botShot } from './bot.js';
const [url, code, n = '2'] = process.argv.slice(2);
const call = (s, ev, ...d) => new Promise((r) => s.emit(ev, ...d, r));
for (let i = 0; i < Number(n); i++) {
  const s = io(url, { transports: ['websocket'] });
  const me = { st: null, hole: null, busy: false, fresh: false };
  s.on('state', (st) => { me.st = st; me.fresh = true; });
  s.on('hole:start', (h) => { me.hole = h.hole; });
  s.on('cup:choose', (c) => { if (c.members.includes(me.id) && Math.random() < 0.3) setTimeout(() => call(s, 'cup:pick', c.options[0].pid), 2500); });
  s.on('game:end', () => { console.log(`bot${i} saw game end`); });
  const r = await call(s, 'room:join', { code, name: ['Rory', 'Scottie', 'Jordan', 'Brooks', 'Xander'][i], avatar: { color: ['#2ed573', '#a55eea', '#ff9f1a', '#ff6bcb', '#3f6bff'][i], hat: ['visor', 'cowboy', 'beanie', 'bucket', 'viking'][i], face: ['cool', 'grin', 'wink', 'happy', 'silly'][i] } });
  if (!r.ok) { console.log('join failed', r.error); process.exit(1); }
  me.id = r.you.id;
  setInterval(async () => {
    const st = me.st; if (me.busy || !st || !me.fresh || !me.hole || st.phase !== 'playing') return;
    const b = st.players.find((p) => p.id === me.id)?.ball;
    if (!b || b.done || b.sitout || b.pending || (b.shared && b.turn !== me.id)) return;
    if (b.unitId && st.cup?.units?.find((u) => u.id === b.unitId)?.choosing) return;
    if (Date.now() < st.startAt + 1500 || Date.now() < b.busyUntil + 1200) return;
    me.busy = true; me.fresh = false;
    await new Promise((r) => setTimeout(r, 800 + Math.random() * 1500)); // think like a human
    await call(s, 'shot', botShot(me.hole, { x: b.x, y: b.y }));
    me.busy = false;
  }, 200);
}
setTimeout(() => process.exit(0), 15 * 60_000);
