// Birdie Brawl — client app: screens, networking, input, game loop.
import { Renderer, flightArc, hexA } from './render.js';
import { drawAvatar, avatarCanvas, COLORS, HATS, FACES } from './avatar.js';
import { sfx, unlockAudio, isMuted, setMuted } from './audio.js';
import { CLUBS, CLUB_ORDER, surfaceAt, SURF, predictLanding, lieMultiplier, puttMax } from '/shared/physics.js';
import { COURSES, MODES, FULL_COURSES, getHole } from '/shared/courses.js';

// ---------- tiny DOM helpers ----------
const $ = (s, r = document) => r.querySelector(s);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
  del(k) { try { localStorage.removeItem(k); } catch {} },
};
const fmtToPar = (n) => (n === 0 ? 'E' : n > 0 ? `+${n}` : `${n}`);
const TAU = Math.PI * 2;

// ---------- profile ----------
const profile = store.get('bb-profile', null) || {
  name: '', avatar: { color: COLORS[Math.floor(Math.random() * COLORS.length)], hat: HATS[Math.floor(Math.random() * 6)], face: FACES[Math.floor(Math.random() * 6)] },
};
const saveProfile = () => store.set('bb-profile', profile);

// ---------- networking ----------
const socket = window.io({ transports: ['websocket', 'polling'], reconnectionDelayMax: 3000 });
let clockOffset = 0;
const serverNow = () => Date.now() + clockOffset;
async function syncClock() {
  let best = null;
  for (let i = 0; i < 5; i++) {
    const t0 = Date.now();
    const st = await new Promise((res) => { const to = setTimeout(() => res(null), 2000); socket.emit('time', (v) => { clearTimeout(to); res(v); }); });
    if (st == null) continue;
    const rtt = Date.now() - t0;
    if (!best || rtt < best.rtt) best = { rtt, off: st + rtt / 2 - Date.now() };
  }
  if (best) clockOffset = best.off;
}
const emit = (ev, data) => new Promise((res) => {
  const to = setTimeout(() => res({ ok: false, error: 'Connection problem — retrying…' }), 8000);
  socket.emit(ev, data, (r) => { clearTimeout(to); res(r || { ok: true }); });
});

// ---------- app state ----------
const S = {
  screen: 'home', me: null, room: null, hole: null, holeIdx: -1, holeCount: 0, holeStart: 0, startAt: 0, deadline: 0, double: false,
  balls: new Map(), club: 'driver', clubManual: false, drag: null, camMode: 'auto', chat: [], unread: 0, emotes: [], aims: new Map(),
  watch: null, shotPending: false, armed: false, invite: null, final: null, introUntil: 0, lastAimEmit: 0, boardCollapsed: window.innerWidth < 520,
  shownHint: store.get('bb-hint', 0), lastFrameAim: null, holeEndData: null,
};
const me = () => (S.room && S.me ? S.room.players.find((p) => p.id === S.me.id) : null);
const isHost = () => S.room && S.me && S.room.hostId === S.me.id;
const player = (id) => S.room?.players.find((p) => p.id === id);

// ---------- renderer ----------
const canvas = $('#game');
const R = new Renderer(canvas);
function measureHud() {
  if (S.screen !== 'game') return;
  const top = $('.hud-top').getBoundingClientRect();
  const bot = $('.hud-bottom').getBoundingClientRect();
  const info = $('#shotinfo').getBoundingClientRect();
  R.safeTop = Math.max(0, top.bottom + 8 - 70);
  const hint = $('#hint').getBoundingClientRect();
  const botEdge = Math.min(bot.top, info.height ? info.top : bot.top, hint.height ? hint.top : bot.top);
  R.safeBottom = Math.max(0, window.innerHeight - botEdge + 16 - 130);
}
function onResize() { R.resize(window.innerWidth, window.innerHeight); if (S.screen === 'game') { measureHud(); frameCamera(true); } }
window.addEventListener('resize', onResize);
window.addEventListener('orientationchange', () => setTimeout(onResize, 250));
document.addEventListener('gesturestart', (e) => e.preventDefault());
document.addEventListener('dblclick', (e) => e.preventDefault());

// ---------- screens ----------
function show(screen) {
  S.screen = screen;
  for (const s of ['home', 'lobby', 'game']) $(`#screen-${s}`).classList.toggle('active', s === screen);
  if (screen !== 'game') { $('#holeend').classList.add('hidden'); }
  if (screen === 'home' || screen === 'lobby') setAttract(screen === 'lobby' ? S.room?.settings.course : null);
}

// background "attract mode": a slowly panning course
let attract = null;
function setAttract(courseId) {
  const id = courseId || FULL_COURSES[Math.floor(Date.now() / 60000) % FULL_COURSES.length];
  if (attract?.id === id) return;
  const hole = getHole(id, id === 'mini' ? 2 : 0);
  attract = { id, hole, t0: performance.now() };
  R.setHole(hole);
  R.fitHole(); R.target.s *= 1.6; R.snap();
}

// =====================================================================
// HOME
// =====================================================================
function renderAvatarPreview() {
  const b = $('#avatar-preview'); b.innerHTML = ''; b.appendChild(avatarCanvas(profile.avatar, 76));
}
function renderCustomizer() {
  const cc = $('#cz-colors'); cc.innerHTML = '';
  for (const c of COLORS) {
    const b = el('button', 'swatch' + (profile.avatar.color === c ? ' sel' : '')); b.style.background = c; b.ariaLabel = c;
    b.onclick = () => { profile.avatar.color = c; saveProfile(); renderCustomizer(); renderAvatarPreview(); sfx.click(); };
    cc.appendChild(b);
  }
  const mk = (wrap, list, key) => {
    wrap.innerHTML = '';
    for (const v of list) {
      const b = el('button', 'chip' + (profile.avatar[key] === v ? ' sel' : ''));
      b.appendChild(avatarCanvas({ ...profile.avatar, [key]: v }, 38)); b.title = v;
      b.onclick = () => { profile.avatar[key] = v; saveProfile(); renderCustomizer(); renderAvatarPreview(); sfx.click(); };
      wrap.appendChild(b);
    }
  };
  mk($('#cz-hats'), HATS, 'hat'); mk($('#cz-faces'), FACES, 'face');
}
function initHome() {
  $('#name-input').value = profile.name || '';
  $('#name-input').addEventListener('input', (e) => { profile.name = e.target.value.slice(0, 16); saveProfile(); });
  renderAvatarPreview(); renderCustomizer();
  const toggleCz = () => { $('#customizer').classList.toggle('hidden'); sfx.click(); };
  $('#avatar-preview').onclick = toggleCz; $('#customize-btn').onclick = toggleCz;
  $('#btn-create').onclick = () => createRoom();
  $('#btn-join-invite').onclick = () => joinRoom(S.invite);
  $('#join-form').onsubmit = (e) => { e.preventDefault(); joinRoom($('#code-input').value); };
  $('#code-input').addEventListener('input', (e) => { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5); });
  document.querySelectorAll('[data-open]').forEach((b) => (b.onclick = () => openModal(b.dataset.open)));
}
function needName() {
  const n = $('#name-input').value.trim();
  if (!n) { $('#home-err').textContent = 'Pick a name first 😄'; $('#name-input').focus(); return null; }
  profile.name = n; saveProfile(); $('#home-err').textContent = ''; return n;
}
async function createRoom() {
  unlockAudio();
  const name = needName(); if (!name) return;
  $('#btn-create').disabled = true;
  const r = await emit('room:create', { name, avatar: profile.avatar });
  $('#btn-create').disabled = false;
  if (!r.ok) { $('#home-err').textContent = r.error; return; }
  enterRoom(r);
}
async function joinRoom(code, token) {
  unlockAudio();
  code = String(code || '').toUpperCase().trim();
  if (!token) { const name = needName(); if (!name) return; }
  if (code.length !== 5) { $('#home-err').textContent = 'Room codes are 5 characters.'; return; }
  const sess = store.get('bb-session', null);
  if (!token && sess && sess.code === code) token = sess.token;
  const r = await emit('room:join', { code, name: profile.name, avatar: profile.avatar, token });
  if (!r.ok) { if (!token || S.screen === 'home') $('#home-err').textContent = r.error; return false; }
  enterRoom(r);
  return true;
}
function enterRoom(r) {
  S.me = r.you; S.room = r.state; S.chat = r.chat || []; S.unread = 0;
  store.set('bb-session', { code: r.state.code, token: r.you.token, t: Date.now() });
  history.replaceState(null, '', `/r/${r.state.code}`);
  renderChat();
  if (r.hole) { startHoleClient(r.hole, true); show('game'); renderHud(); }
  else if (r.state.phase === 'finished') { show('lobby'); renderLobby(); }
  else { show('lobby'); renderLobby(); }
}

// =====================================================================
// LOBBY
// =====================================================================
const thumbCache = new Map();
function courseThumb(id) {
  if (thumbCache.has(id)) return thumbCache.get(id);
  const c = document.createElement('canvas');
  const w = 300, h = 172; c.width = w; c.height = h; c.style.width = '100%';
  const r = new Renderer(c); r.thumb = true; r.resize(w, h); r.dpr = 1; c.width = w; c.height = h;
  const hole = getHole(id, id === 'mini' ? 6 : id === 'city' ? 3 : 2);
  r.setHole(hole);
  if (hole.mini) r.fitHole();
  else { const p = hole.pin; r.fit(p.x - 75, p.y - 25, p.x + 75, p.y + 70, 0, 30, 0.2); }
  r.snap(); r.draw({ time: 1, balls: [] });
  const url = c.toDataURL('image/jpeg', 0.8);
  thumbCache.set(id, url);
  return url;
}
function renderLobby() {
  const st = S.room; if (!st) return;
  $('#room-code').textContent = st.code;
  // players
  const wrap = $('#players'); wrap.innerHTML = '';
  for (const p of st.players) {
    const d = el('div', 'player' + (p.id === S.me.id ? ' me' : '') + (p.connected ? '' : ' off'));
    d.appendChild(avatarCanvas(p.avatar, 44));
    const nm = el('div', 'pname', p.name);
    nm.appendChild(el('span', 'ptag', (p.host ? '👑 Host' : '') + (p.id === S.me.id ? (p.host ? ' · You' : 'You') : '') + (!p.connected ? ' · away' : '')));
    d.appendChild(nm);
    if (isHost() && p.id !== S.me.id) { const k = el('button', 'kick', '✕'); k.title = 'Remove'; k.onclick = () => emit('room:kick', p.id); d.appendChild(k); }
    wrap.appendChild(d);
  }
  for (let i = st.players.length; i < Math.max(4, Math.min(8, st.players.length + 1)); i++) wrap.appendChild(el('div', 'player empty', 'Waiting for a friend…'));
  $('#player-count').textContent = `${st.players.length}/8`;
  // settings
  const host = isHost(), set = st.settings;
  $('.settings-card').classList.toggle('locked', !host);
  $('#host-note').textContent = host ? 'You pick!' : 'Host picks';
  const modes = $('#modes'); modes.innerHTML = '';
  for (const m of Object.values(MODES)) {
    const b = el('button', 'mode' + (set.mode === m.id ? ' sel' : ''));
    b.append(el('span', 'me1', m.emoji), el('b', '', m.name), el('small', '', m.blurb));
    b.onclick = () => { if (!host) return; sfx.click(); emit('room:settings', { ...set, mode: m.id, holes: m.def, course: m.id === 'mini' ? 'mini' : set.course === 'mini' ? 'tropical' : set.course }); };
    modes.appendChild(b);
  }
  const courses = $('#courses'); courses.innerHTML = '';
  const list = set.mode === 'mini' ? ['mini'] : FULL_COURSES;
  for (const id of list) {
    const c = COURSES[id];
    const b = el('button', 'course' + (set.course === id ? ' sel' : ''));
    const img = new Image(); img.src = courseThumb(id); img.style.cssText = 'display:block;width:100%;height:86px;object-fit:cover';
    const info = el('div', 'cinfo'); info.append(el('b', '', `${c.emoji} ${c.name}`), el('small', '', c.blurb));
    b.append(img, info);
    b.onclick = () => { if (!host) return; sfx.click(); emit('room:settings', { ...set, course: id }); };
    courses.appendChild(b);
  }
  $('#holes-label').textContent = MODES[set.mode].label || 'Holes';
  const seg = $('#holes'); seg.innerHTML = '';
  for (const n of MODES[set.mode].holes) {
    const b = el('button', set.holes === n ? 'sel' : '', String(n));
    b.onclick = () => { if (!host) return; sfx.click(); emit('room:settings', { ...set, holes: n }); };
    seg.appendChild(b);
  }
  $('#btn-start').classList.toggle('hidden', !host);
  $('#wait-host').classList.toggle('hidden', host);
  $('#btn-start').textContent = st.players.length < 2 ? 'Tee Off Solo (practice) ⛳' : `Tee Off with ${st.players.length} players! ⛳`;
  setAttract(set.course);
}
function inviteUrl() { return `${location.origin}/r/${S.room.code}`; }
function copied(msg = 'Link copied! Paste it in your group chat 🎉') {
  const d = el('div', 'copied', msg); document.body.appendChild(d); setTimeout(() => d.remove(), 2200);
}
async function copyInvite() {
  const url = inviteUrl();
  try { await navigator.clipboard.writeText(url); copied(); }
  catch { prompt('Copy this invite link:', url); }
}
function initLobby() {
  $('#btn-copy').onclick = copyInvite;
  $('#m-invite').onclick = () => { closeMenu(); copyInvite(); };
  $('#btn-share').onclick = async () => {
    const url = inviteUrl();
    if (navigator.share) { try { await navigator.share({ title: 'Birdie Brawl ⛳', text: `Join my golf room! Code ${S.room.code}`, url }); return; } catch (e) { if (e.name === 'AbortError') return; } }
    copyInvite();
  };
  $('#btn-start').onclick = async () => { unlockAudio(); const r = await emit('game:start'); if (!r.ok) copied(r.error); };
  $('#lobby-leave').onclick = leaveRoom;
  $('#lobby-chat-btn').onclick = () => openChat();
  $('#room-code').onclick = copyInvite;
}
async function leaveRoom() {
  await emit('room:leave');
  store.del('bb-session');
  S.room = null; S.me = null; S.hole = null; S.balls.clear();
  history.replaceState(null, '', '/');
  closeMenu(); $('#final').classList.add('hidden'); $('#holeend').classList.add('hidden'); closeChat();
  show('home');
}

// =====================================================================
// CHAT, EMOTES, MENU, MODALS
// =====================================================================
const TRASH = ['Nice shot… for a beginner 😏', 'Is that a golf ball or a boomerang? 🪃', 'Grip it and rip it! 💪', 'The water says hi 🐟', 'Bet you can\'t sink that 👀', 'Fore! (That one\'s for you)', 'Respect. That was clean 🫡', 'Choke alert! 🚨', 'My grandma putts better 👵', 'GG, well played 🤝'];
const EMOTES = ['👏', '😂', '🔥', '😱', '😎', '🐐', '💩', '🎯', '🤡', '🙏', '😭', '🥶', '🫡', '💀', '🏌️', '🐦'];
function renderChat() {
  const list = $('#chat-list'); list.innerHTML = '';
  for (const m of S.chat) list.appendChild(chatEl(m));
  list.scrollTop = list.scrollHeight;
  updateUnread();
}
function chatEl(m) {
  const d = el('div', 'msg' + (m.sys ? ' sys' : ''));
  if (!m.sys) { const b = el('b', '', m.name); b.style.color = m.color; d.appendChild(b); }
  d.appendChild(document.createTextNode(m.text));
  return d;
}
function updateUnread() {
  for (const id of ['#lobby-unread', '#game-unread']) { const b = $(id); b.textContent = S.unread; b.classList.toggle('hidden', !S.unread); }
}
function openChat() { $('#chat').classList.add('open'); S.unread = 0; updateUnread(); const l = $('#chat-list'); l.scrollTop = l.scrollHeight; }
function closeChat() { $('#chat').classList.remove('open'); $('#chat-input').blur(); }
function initSocial() {
  $('#chat-close').onclick = closeChat;
  $('#btn-chat').onclick = () => ($('#chat').classList.contains('open') ? closeChat() : openChat());
  $('#chat-form').onsubmit = async (e) => {
    e.preventDefault();
    const v = $('#chat-input').value.trim(); if (!v) return;
    $('#chat-input').value = '';
    const r = await emit('chat', v); if (!r.ok) copied(r.error);
  };
  const q = $('#quick');
  for (const t of TRASH) { const b = el('button', '', t); b.onclick = () => emit('chat', t); q.appendChild(b); }
  const pop = $('#emote-pop');
  for (const e of EMOTES) { const b = el('button', '', e); b.onclick = () => { emit('emote', e); pop.classList.add('hidden'); }; pop.appendChild(b); }
  $('#btn-emote').onclick = () => pop.classList.toggle('hidden');
  $('#btn-menu').onclick = openMenu;
  $('#m-close').onclick = closeMenu;
  $('#menu').onclick = (e) => { if (e.target.id === 'menu') closeMenu(); };
  $('#m-leave').onclick = () => { if (confirm('Leave this room?')) leaveRoom(); };
  $('#m-skip').onclick = () => { closeMenu(); emit('game:skip'); };
  $('#m-lobby').onclick = () => { closeMenu(); if (confirm('End the match for everyone and go back to the lobby?')) emit('game:lobby'); };
  $('#m-howto').onclick = () => { closeMenu(); openModal('howto'); };
  $('#m-sound').onclick = () => { setMuted(!isMuted()); updateSoundBtn(); };
  $('#modal-x').onclick = () => $('#modal').classList.add('hidden');
  $('#modal').onclick = (e) => { if (e.target.id === 'modal') $('#modal').classList.add('hidden'); };
  $('#btn-view').onclick = () => { S.camMode = S.camMode === 'overview' ? 'auto' : 'overview'; frameCamera(true); sfx.click(); };
  $('#btn-powerup').onclick = () => {
    const p = me(); if (!p?.powerup) return;
    if (p.powerup === 'mulligan') { emit('mulligan').then((r) => { if (!r.ok) toast(r.error, 'info'); }); return; }
    S.armed = !S.armed; renderHud(); sfx.powerup();
  };
  updateSoundBtn();
}
function updateSoundBtn() { $('#m-sound').textContent = isMuted() ? '🔇 Sound: Off' : '🔊 Sound: On'; }
function openMenu() {
  document.querySelectorAll('.host-only').forEach((b) => b.classList.toggle('hidden', !isHost() || S.screen !== 'game'));
  $('#menu').classList.remove('hidden');
}
function closeMenu() { $('#menu').classList.add('hidden'); }

async function openModal(kind) {
  const body = $('#modal-body'); body.innerHTML = '';
  $('#modal').classList.remove('hidden');
  if (kind === 'howto') {
    body.innerHTML = `<h2>How to play ⛳</h2>
      <p><b>Swing:</b> press anywhere on the course, <b>drag back</b> like a slingshot, and <b>release</b>. Drag farther for more power. The dotted arc shows where the ball will land (wind included).</p>
      <p><b>Clubs:</b> the ★ club is recommended for your distance. Driver goes farthest; wedges stop fast; the putter rolls along the ground.</p>
      <ul><li>🏖️ Bunkers & rough eat distance and accuracy</li><li>🌊 Water / out of bounds = +1 penalty, replay from your last spot</li><li>➰ Arrows on greens show the slope — the ball will break that way</li><li>🌬️ Wind pushes the ball while it's in the air</li><li>🌀 Pads, portals, windmills & drones keep moving — time your shot!</li></ul>
      <p><b>Everyone plays at the same time</b> — you'll see your friends' balls fly in real time. The hole ends when everyone's holed out.</p>
      <p><b>Modes:</b> Classic (lowest strokes), Battle (race — finishing order scores points, trailing players get power-ups, last hole is double), Closest to the Pin, Longest Drive, Mini Golf.</p>
      <p>Tip: on a computer, keys <b>1–6</b> pick clubs and <b>Space</b> toggles the course map.</p>`;
  } else if (kind === 'records') {
    body.innerHTML = '<h2>🏆 Course records</h2><p>Loading…</p>';
    try {
      const d = await (await fetch('/api/records')).json();
      const rows = Object.entries(d.courses).map(([id, c]) => {
        const C = COURSES[id];
        const drive = c?.drive ? `${c.drive.yards} yd · ${esc(c.drive.name)}` : '—';
        const close = c?.closest ? `${c.closest.yards < 1 ? 'Ace' : Math.round(c.closest.yards * 3) + ' ft'} · ${esc(c.closest.name)}` : '—';
        return `<tr><td>${C.emoji} ${C.name}</td><td>${drive}</td><td>${close}</td><td>${c?.aces?.length || 0}</td></tr>`;
      }).join('');
      body.innerHTML = `<h2>🏆 Course records</h2><table><tr><th>Course</th><th>Longest drive</th><th>Closest to pin</th><th>Aces</th></tr>${rows}</table><p style="margin-top:12px;color:#a9b8cf">${d.matches} matches played on this server.</p>`;
    } catch { body.innerHTML = '<h2>🏆 Course records</h2><p>Could not load records.</p>'; }
  } else if (kind === 'history') {
    const h = store.get('bb-history', []);
    body.innerHTML = `<h2>📜 My matches</h2>` + (h.length ? `<table><tr><th>When</th><th>Game</th><th>Place</th><th>Winner</th></tr>${h.map((m) => `<tr><td>${new Date(m.at).toLocaleDateString()}</td><td>${MODES[m.mode]?.emoji || ''} ${esc(COURSES[m.course]?.name || '')}</td><td>${m.place}/${m.of}</td><td>${esc(m.winner)}</td></tr>`).join('')}</table>` : '<p>No matches yet — go play one! 🏌️</p>');
  }
}
function esc(s) { return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]); }

// =====================================================================
// GAME: holes, balls, shots
// =====================================================================
function startHoleClient(h, rejoin = false) {
  S.hole = h.hole; S.holeIdx = h.holeIdx; S.holeCount = h.holeCount;
  S.holeStart = h.holeStart; S.startAt = h.startAt; S.deadline = h.deadline; S.double = !!h.double;
  S.balls.clear(); S.aims.clear(); S.watch = null; S.armed = false; S.drag = null; S.shotPending = false;
  attract = null;
  R.setHole(S.hole);
  $('#holeend').classList.add('hidden'); $('#final').classList.add('hidden');
  for (const p of S.room?.players || []) ensureBall(p.id, p.ball);
  S.clubManual = false; S.camMode = 'auto';
  recommendClub();
  // flyover: show whole hole, then zoom to your ball
  R.fitHole(); R.snap();
  if (!rejoin || serverNow() < S.startAt) showIntro();
  renderHud();
}
function ensureBall(pid, b) {
  let ball = S.balls.get(pid);
  if (!ball) { ball = { id: pid, x: S.hole.tee.x, y: S.hole.tee.y, z: 0, anim: null, trail: [], hidden: false }; S.balls.set(pid, ball); }
  if (b && !ball.anim) { ball.x = b.x; ball.y = b.y; ball.hidden = b.done && !b.dnf && S.room?.settings.mode !== 'ctp' && S.room?.settings.mode !== 'longest'; }
  return ball;
}
function showIntro() {
  const h = S.hole, intro = $('#intro');
  const mode = S.room?.settings.mode;
  const w = Math.round(Math.hypot(h.wind.x, h.wind.y));
  let meta = '';
  if (h.drive) meta = `<span>💥 Round ${h.num}</span><span>🌬️ ${w} mph</span><span>Stay in bounds!</span>`;
  else if (mode === 'ctp') meta = `<span>🎯 Round ${h.num}</span><span>${Math.round(Math.hypot(h.pin.x - h.tee.x, h.pin.y - h.tee.y))} yd</span><span>🌬️ ${w} mph</span><span>One shot!</span>`;
  else meta = `<span>Par ${h.par}</span><span>${h.yards} yd</span>${h.mini ? '' : `<span>🌬️ ${w} mph</span>`}${h.elev ? `<span>⛰️ ${h.elev} yd drop</span>` : ''}`;
  intro.innerHTML = `<div class="i-hole">${h.drive ? 'LONGEST DRIVE' : mode === 'ctp' ? 'CLOSEST TO THE PIN' : `HOLE ${S.holeIdx + 1} OF ${S.holeCount}`}</div><div class="i-name">${esc(h.name)}</div><div class="i-meta">${meta}</div>${S.double ? '<div class="i-double">⚡ FINAL HOLE — DOUBLE POINTS ⚡</div>' : ''}`;
  intro.classList.remove('hidden');
  clearTimeout(S.introTimer);
  const ms = Math.max(1200, S.startAt - serverNow());
  S.introUntil = performance.now() + ms;
  S.introTimer = setTimeout(() => { intro.classList.add('hidden'); frameCamera(); maybeHint(); }, ms);
  sfx.whoosh();
}
function maybeHint() {
  if (S.shownHint >= 2) return;
  $('#hint').classList.remove('hidden');
  measureHud(); frameCamera();
}

function myBall() { return S.me ? S.balls.get(S.me.id) : null; }
function canShoot() {
  if (S.screen !== 'game' || !S.room || S.room.phase !== 'playing' || !S.hole) return false;
  const p = me(), b = myBall();
  if (!p || !p.ball || !b || p.ball.done || b.anim || S.shotPending) return false;
  if (serverNow() < S.startAt - 100) return false;
  return true;
}
function availableClubs() {
  if (!S.hole) return [];
  if (S.hole.mini) return ['putter'];
  if (S.hole.drive) return ['driver', 'wood'];
  return CLUB_ORDER;
}
function clubReach(id, surf) {
  const c = CLUBS[id];
  if (id === 'putter') return puttMax(S.hole);
  return c.carry * lieMultiplier(surf, id);
}
function recommendClub() {
  const b = myBall(); if (!b || !S.hole) return;
  const list = availableClubs();
  const surf = surfaceAt(S.hole, b.x, b.y);
  const dist = Math.hypot(S.hole.pin.x - b.x, S.hole.pin.y - b.y);
  let pick = list[0];
  if (S.hole.drive) pick = 'driver';
  else if (list.length === 1) pick = list[0];
  else if (SURF[surf]?.green || (dist < 22 && ['fairway', 'fringe', 'tee', 'roof', 'bridge'].includes(surf))) pick = 'putter';
  else {
    pick = surf === 'tee' || surf === 'fairway' ? 'driver' : 'wood';
    for (const id of ['chip', 'wedge', 'iron', 'wood', 'driver']) { if (clubReach(id, surf) >= dist * 0.95) { pick = id; break; } }
  }
  S.recClub = pick;
  if (!S.clubManual) S.club = pick;
}

function hazardText(result) {
  const th = S.hole?.theme;
  if (result === 'water') return 'Splash! +1 🐟';
  if (th === 'city') return 'Off the roof! +1 🏙️';
  if (th === 'fantasy') return 'Lost in the void! +1 🌌';
  return 'Out of bounds! +1';
}
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const FUNNY = {
  water: ['{n} went fishing 🎣', '{n} found the water. Again. 🐟', 'Splash! {n}\'s ball sleeps with the fishes', '{n} is trying to skip stones 🪨'],
  oob: ['{n} hit it to another zip code 📮', '{n}\'s ball has left the chat 👋', 'Bye bye ball — {n} 🛸'],
  tree: ['{n} vs. tree: tree wins 🌳', 'BONK! {n} found the timber 🪵', '{n} is a lumberjack now 🪓'],
  drone: ['{n} took out a drone 🚁💥', '{n} hit the UFO 👽'],
  lip: ['{n} lipped out 😩', 'So close, {n}! 😬'],
  whiff: ['{n} whiffed it 💨😂'],
};
function funny(kind, name) { return pick(FUNNY[kind]).replace('{n}', name); }

function onShot(sh) {
  const p = player(sh.pid);
  const ball = S.balls.get(sh.pid) || ensureBall(sh.pid);
  if (ball.anim) finishAnim(ball, true);
  ball.anim = { ...sh, evIdx: 0, start: { x: ball.x, y: ball.y } };
  ball.hidden = false; ball.scale = 1; ball.trail = [];
  S.watch = sh.pid;
  const mine = sh.pid === S.me?.id;
  if (mine) {
    S.shotPending = false; S.drag = null; S.armed = false;
    if (S.shownHint < 2) { S.shownHint++; store.set('bb-hint', S.shownHint); }
    $('#hint').classList.add('hidden');
  }
  // audio only for your own shot (others are quieter)
  if (mine || S.room.players.length <= 2) (sh.club === 'putter' ? sfx.putt() : sfx.swing(sh.power));
  if (sh.used && p) feed(`${p.name} used ${powerupName(sh.used)}!`);
  S.aims.delete(sh.pid);
}
function finishAnim(ball, interrupted = false) {
  const a = ball.anim; if (!a) return;
  // fire any remaining events (sounds skipped if interrupted)
  if (!interrupted) while (a.evIdx < a.events.length) fireEvent(ball, a, a.events[a.evIdx++]);
  ball.anim = null; ball.z = 0;
  const mine = a.pid === S.me?.id;
  const p = player(a.pid), name = p?.name || 'Someone';
  const mode = S.room?.settings.mode;
  if (a.result === 'water' || a.result === 'oob') {
    ball.hidden = true;
    setTimeout(() => { ball.x = a.pos.x; ball.y = a.pos.y; ball.hidden = false; R.burst(ball.x, ball.y, 'poof'); if (mine) frameCamera(); }, 900);
    if (mine) { toast(hazardText(a.result), 'bad'); sfx.aww(); }
    else feed(funny(a.result === 'water' ? 'water' : 'oob', name));
  } else {
    ball.x = a.pos.x; ball.y = a.pos.y;
  }
  if (a.result === 'holed') {
    ball.hidden = mode !== 'ctp';
    const ace = a.strokes === 1;
    if (ace) celebrate(name, mine);
    else if (mine) {
      const good = a.label && /Birdie|Eagle|Albatross|Condor|Unreal/.test(a.label);
      banner(a.label || 'In!', good ? `${a.strokes} strokes` : '');
      good ? sfx.cheer() : sfx.cup();
    } else feed(`${name}: ${a.label || 'holed out'} ${/Birdie/.test(a.label) ? '🐦' : /Eagle|Albatross|Condor/.test(a.label) ? '🦅' : '⛳'}`);
  } else if (a.dnf) { if (mine) toast('Picked up 😬', 'bad'); else feed(`${name} picked up 😬`); }
  if (mine && a.result === 'rest') shotFeedback(a);
  if (!mine && a.drive && a.drive > 280) feed(`${name} crushed a ${a.drive} yd drive 💥`);
  if (a.record) {
    const what = a.record.kind === 'drive' ? `${a.record.yards} yd drive` : `${Math.round(a.record.yards * 3)} ft from the pin`;
    toast(`🏆 NEW COURSE RECORD — ${name}: ${what}!`, 'good', 3500);
    if (mine) sfx.fanfare();
  }
  if (mode === 'ctp' && a.dist !== undefined && a.result !== 'holed') {
    const txt = a.dist === null ? 'No score' : a.dist < 10 ? `${Math.round(a.dist * 3)} ft` : `${a.dist} yd`;
    R.floatText(ball.x, ball.y, txt, p?.avatar.color || '#fff', 22);
  }
  if (mode === 'longest' && a.yards !== undefined) R.floatText(ball.x, ball.y, a.foul ? 'FOUL!' : `${a.yards} yd`, a.foul ? '#ff4757' : (p?.avatar.color || '#fff'), 26);
  if (mine) { S.clubManual = false; recommendClub(); frameCamera(); renderHud(); }
}
function shotFeedback(a) {
  const surf = a.lie;
  const s = SURF[surf];
  let msg = null, kind = 'info';
  if (a.club !== 'putter' && a.power < 0.08) { msg = 'Whiff?! 😂'; kind = 'bad'; }
  else if (a.drive) { msg = `${a.drive} yd drive${a.drive > 290 ? '! 💥' : ''}`; kind = a.drive > 270 ? 'good' : 'info'; }
  if (a.events.some((e) => e.type === 'tree')) { msg = 'BONK! Timber! 🌳'; kind = 'bad'; }
  else if (a.events.some((e) => e.type === 'mover' && (e.kind === 'drone' || e.kind === 'ufo'))) { msg = 'You hit a ' + (a.events.find((e) => e.type === 'mover').kind) + '! 🛸'; kind = 'bad'; }
  else if (a.events.some((e) => e.type === 'lip')) { msg = 'Lipped out! 😩'; kind = 'bad'; }
  else if (surf === 'sand') { msg = (msg ? msg + ' · ' : '') + 'Bunkered 🏖️'; kind = 'bad'; }
  else if (s?.green && a.club !== 'putter') { const d = Math.hypot(S.hole.pin.x - a.pos.x, S.hole.pin.y - a.pos.y); msg = d < 3 ? `Stuck it! ${Math.round(d * 3)} ft 🎯` : 'On the green! ⛳'; kind = 'good'; }
  else if (!msg && a.club !== 'putter' && Math.abs(a.errDeg) < 0.25 && a.power > 0.6) { msg = 'Pure strike! ✨'; kind = 'good'; }
  else if (!msg && Math.abs(a.errDeg) > 2.2) { msg = a.errDeg > 0 ? 'Sliced it… 🍌' : 'Hooked it… 🪝'; kind = 'bad'; }
  else if (!msg && surf === 'rough') msg = 'In the rough 🌾';
  if (msg) toast(msg, kind);
}
function fireEvent(ball, a, e) {
  const mine = a.pid === S.me?.id;
  const loud = mine || S.watch === a.pid;
  switch (e.type) {
    case 'land':
      if (e.surf === 'sand' || e.surf === 'beach' || e.surf === 'waste') R.burst(e.x, e.y, 'sand'); else R.burst(e.x, e.y, 'grass');
      if (loud) sfx.land(e.surf); break;
    case 'splash': R.burst(e.x, e.y, 'splash'); if (loud) sfx.splash(); R.shake = mine ? 4 : 0; break;
    case 'oob': R.burst(e.x, e.y, 'poof'); if (loud) sfx.fall(); ball.scale = 0.6; break;
    case 'tree': R.burst(e.x, e.y, 'leaves'); R.shakeTree(e.x, e.y); if (loud) sfx.bonk(); R.floatText(e.x, e.y, 'BONK!', '#ffd32a', 20); if (!mine) feed(funny('tree', player(a.pid)?.name || '?')); break;
    case 'wall': case 'box': R.burst(e.x, e.y, 'spark'); if (loud) sfx.wall(); break;
    case 'bumper': R.burst(e.x, e.y, 'sparkle'); if (loud) sfx.boing(); break;
    case 'mover': R.burst(e.x, e.y, 'spark'); if (loud) sfx.bonk(); if (e.kind === 'drone' || e.kind === 'ufo') { R.floatText(e.x, e.y, 'CLANG!', '#7df9ff', 20); if (!mine) feed(funny('drone', player(a.pid)?.name || '?')); } break;
    case 'cup': case 'dunk': R.burst(e.x, e.y, 'cup', player(a.pid)?.avatar.color); if (loud) sfx.cup(); if (e.type === 'dunk') R.floatText(e.x, e.y, 'SLAM DUNK!', '#ffd32a', 24); break;
    case 'lip': if (loud) sfx.wall(); R.floatText(e.x, e.y, 'LIP OUT', '#ff9f1a', 18); if (!mine) feed(funny('lip', player(a.pid)?.name || '?')); break;
    case 'jump': if (loud) sfx.jump(); R.floatText(e.x, e.y, 'WHEE!', '#ff9f1a', 18); break;
    case 'boost': if (loud) sfx.whoosh(); break;
    case 'portal': R.burst(e.x, e.y, 'portal'); if (loud) sfx.whoosh(); break;
  }
}
function celebrate(name, mine) {
  banner('HOLE IN ONE!', `${name} 🤯`);
  R.burst(S.hole.pin.x, S.hole.pin.y, 'fireworks'); R.burst(S.hole.pin.x, S.hole.pin.y, 'cup');
  R.shake = 10; sfx.fanfare();
  if (!mine) feed(`🏆 HOLE IN ONE by ${name}!!!`);
  confetti(2500);
}
function powerupName(t) { return { mega: '⚡ Mega Drive', laser: '🎯 Laser Aim', magnet: '🧲 Magnet Cup', mulligan: '🔁 Mulligan' }[t] || t; }

// ---------- per-frame ball animation ----------
function updateBalls(now) {
  for (const ball of S.balls.values()) {
    const a = ball.anim;
    if (!a) continue;
    const t = (now - a.at) / 1000;
    if (t < 0) { ball.x = a.start.x; ball.y = a.start.y; ball.z = 0; continue; }
    while (a.evIdx < a.events.length && a.events[a.evIdx].t <= t) fireEvent(ball, a, a.events[a.evIdx++]);
    const P = a.path;
    const f = t * 30;
    const i = Math.floor(f);
    if (i >= P.length - 1) { finishAnim(ball); continue; }
    const p0 = P[i], p1 = P[i + 1], k = p1[3] && p0[3] ? 0 : f - i;
    ball.x = p0[0] + (p1[0] - p0[0]) * k; ball.y = p0[1] + (p1[1] - p0[1]) * k; ball.z = p0[2] + (p1[2] - p0[2]) * k;
    if (a.result === 'holed' && i >= P.length - 4) ball.scale = Math.max(0.3, 1 - (k + (i - (P.length - 4))) / 3);
    ball.trail.push([ball.x, ball.y, ball.z]); if (ball.trail.length > 24) ball.trail.shift();
  }
  // fade trails of resting balls
  for (const ball of S.balls.values()) if (!ball.anim && ball.trail.length) ball.trail.shift();
}

// ---------- camera framing ----------
function frameCamera(snap = false) {
  if (!S.hole || S.screen !== 'game') return;
  const h = S.hole;
  const b = myBall();
  const p = me();
  if (S.camMode === 'overview' || h.mini || !b || !p?.ball || p.ball.done || performance.now() < S.introUntil) { R.fitHole(); if (snap) R.snap(); return; }
  const surf = surfaceAt(h, b.x, b.y);
  const dist = Math.hypot(h.pin.x - b.x, h.pin.y - b.y);
  const reach = h.drive ? 330 : clubReach(S.club, surf) * (S.club === 'putter' ? 1 : 1.15);
  const ang = S.drag?.angle ?? Math.atan2(h.pin.y - b.y, h.pin.x - b.x);
  const D = h.drive ? 330 : Math.min(dist * 1.08, reach);
  const qx = b.x + Math.cos(ang) * D, qy = b.y + Math.sin(ang) * D;
  let x0 = Math.min(b.x, qx), x1 = Math.max(b.x, qx), y0 = Math.min(b.y, qy), y1 = Math.max(b.y, qy);
  if (!h.drive && dist < reach * 1.5) { x0 = Math.min(x0, h.pin.x); x1 = Math.max(x1, h.pin.x); y0 = Math.min(y0, h.pin.y); y1 = Math.max(y1, h.pin.y); }
  const minBox = S.club === 'putter' ? 14 : 40;
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  x0 = Math.min(x0, cx - minBox / 2); x1 = Math.max(x1, cx + minBox / 2); y0 = Math.min(y0, cy - minBox / 2); y1 = Math.max(y1, cy + minBox / 2);
  R.fit(x0, y0, x1, y1, 0.12, 18, 0.4);
  if (snap) R.snap();
}
function cameraTick() {
  if (S.screen !== 'game' || !S.hole) return;
  if (S.camMode === 'overview' || S.hole.mini) return;
  const b = myBall();
  if (performance.now() < S.introUntil) return;
  // follow my ball while it flies
  if (b?.anim && serverNow() >= b.anim.at) {
    const look = b.anim.path[b.anim.path.length - 1];
    R.follow(b.x * 0.75 + look[0] * 0.25, b.y * 0.75 + look[1] * 0.25 - b.z * 0.38);
    return;
  }
  const p = me();
  if (p?.ball?.done) {
    // spectate whoever is moving
    const w = S.watch && S.balls.get(S.watch);
    if (w?.anim) { R.follow(w.x, w.y); return; }
    if (!S._ovSet) { R.fitHole(); S._ovSet = true; }
  } else S._ovSet = false;
}

// =====================================================================
// INPUT — drag back & release
// =====================================================================
function maxDrag() { return Math.max(140, Math.min(320, Math.min(window.innerWidth, window.innerHeight) * 0.38)); }
canvas.addEventListener('pointerdown', (e) => {
  unlockAudio();
  $('#emote-pop').classList.add('hidden');
  if (!canShoot()) return;
  try { canvas.setPointerCapture(e.pointerId); } catch {}
  $('#hint').classList.add('hidden');
  const b = myBall();
  S.drag = { id: e.pointerId, sx: e.clientX, sy: e.clientY, cx: e.clientX, cy: e.clientY, power: 0, angle: Math.atan2(S.hole.pin.y - b.y, S.hole.pin.x - b.x), moved: false };
});
canvas.addEventListener('pointermove', (e) => {
  const d = S.drag; if (!d || d.id !== e.pointerId) return;
  d.cx = e.clientX; d.cy = e.clientY;
  const px = d.sx - d.cx, py = d.sy - d.cy, L = Math.hypot(px, py);
  if (L > 8) { d.angle = Math.atan2(py, px); d.moved = true; }
  const prev = d.power;
  d.power = Math.min(1, L / maxDrag());
  if (Math.floor(prev * 10) !== Math.floor(d.power * 10)) sfx.tick();
  const now = performance.now();
  if (now - S.lastAimEmit > 110) { S.lastAimEmit = now; socket.emit('aim', { angle: d.angle, power: d.power, club: S.club, on: true }); }
});
const endDrag = (e, cancel) => {
  const d = S.drag; if (!d || d.id !== e.pointerId) return;
  S.drag = null;
  socket.emit('aim', { angle: d.angle, power: 0, club: S.club, on: false });
  if (cancel || !d.moved || d.power < 0.04 || !canShoot()) return;
  shoot(d.angle, d.power);
};
canvas.addEventListener('pointerup', (e) => endDrag(e, false));
canvas.addEventListener('pointercancel', (e) => endDrag(e, true));
canvas.addEventListener('contextmenu', (e) => { e.preventDefault(); S.drag = null; });
window.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT') return;
  if (S.screen !== 'game') return;
  const list = availableClubs();
  const n = Number(e.key);
  if (n >= 1 && n <= list.length) { selectClub(list[n - 1]); }
  if (e.key === ' ') { e.preventDefault(); $('#btn-view').click(); }
  if (e.key === 'Escape') { S.drag = null; closeChat(); }
});
async function shoot(angle, power) {
  S.shotPending = true;
  const r = await emit('shot', { club: S.club, angle, power, usePowerup: S.armed });
  if (!r.ok) { S.shotPending = false; toast(r.error, 'info'); }
}
function selectClub(id) { S.club = id; S.clubManual = id !== S.recClub; sfx.click(); renderClubs(); frameCamera(); }

// =====================================================================
// HUD
// =====================================================================
function renderHud() {
  if (!S.hole || !S.room) return;
  const h = S.hole, mode = S.room.settings.mode;
  $('#hp-num').textContent = h.drive || mode === 'ctp' ? `R${h.num}` : S.holeIdx + 1;
  $('#hp-num').style.fontSize = h.drive || mode === 'ctp' ? '15px' : '20px';
  $('#hp-name').textContent = h.drive ? 'Longest Drive' : mode === 'ctp' ? `Closest to the Pin` : h.name;
  $('#hp-meta').textContent = h.drive ? `Round ${h.num} of ${S.holeCount}` : mode === 'ctp' ? `Round ${h.num}/${S.holeCount} · ${Math.round(Math.hypot(h.pin.x - h.tee.x, h.pin.y - h.tee.y))} yd` : `Par ${h.par} · ${h.yards} yd · ${S.holeIdx + 1}/${S.holeCount}`;
  const w = h.wind || { x: 0, y: 0 }, ws = Math.round(Math.hypot(w.x, w.y));
  $('#wind').classList.toggle('hidden', !!h.mini);
  $('#wind-arrow').style.transform = `rotate(${Math.atan2(w.y, w.x)}rad)`;
  $('#wind-mph').textContent = `${ws} mph`;
  renderBoard(); renderClubs(); renderShotInfo(); measureHud();
  const p = me();
  const pu = $('#btn-powerup');
  pu.classList.toggle('hidden', !p?.powerup);
  if (p?.powerup) { pu.textContent = powerupName(p.powerup) + (S.armed ? ' ✓' : ''); pu.classList.toggle('armed', S.armed); }
  const spect = $('#spectate');
  const playing = S.room.players.filter((q) => q.connected && q.ball && !q.ball.done).length;
  if (p?.ball?.done && S.room.phase === 'playing') { spect.textContent = playing ? `✅ Done! Watching ${playing} friend${playing > 1 ? 's' : ''}…` : '✅ Everyone is done!'; spect.classList.remove('hidden'); }
  else spect.classList.add('hidden');
}
function renderClubs() {
  const wrap = $('#clubs'); wrap.innerHTML = '';
  const p = me();
  const show = p?.ball && !p.ball.done && S.room.phase === 'playing';
  wrap.classList.toggle('hidden', !show);
  if (!show) return;
  const b = myBall();
  const surf = b ? surfaceAt(S.hole, b.x, b.y) : 'tee';
  for (const id of availableClubs()) {
    const c = CLUBS[id];
    const btn = el('button', 'club' + (S.club === id ? ' sel' : '') + (S.recClub === id ? ' rec' : ''));
    btn.append(el('b', '', c.short), el('small', '', `${Math.round(clubReach(id, surf))}y`));
    btn.onclick = () => selectClub(id);
    wrap.appendChild(btn);
  }
}
function renderShotInfo() {
  const wrap = $('#shotinfo'); wrap.innerHTML = '';
  const p = me(), b = myBall();
  if (!p?.ball || !b || p.ball.done) return;
  const surf = surfaceAt(S.hole, b.x, b.y);
  const d = Math.round(Math.hypot(S.hole.pin.x - b.x, S.hole.pin.y - b.y));
  const mode = S.room.settings.mode;
  const items = [];
  if (!S.hole.drive && mode !== 'ctp') items.push(`Stroke ${p.ball.strokes + 1}`);
  items.push(`🏌️ ${SURF[surf]?.name || surf}`);
  if (!S.hole.drive) items.push(d < 30 && SURF[surf]?.green ? `📍 ${Math.round(d * 3)} ft` : `📍 ${d} yd`);
  for (const t of items) wrap.appendChild(el('span', '', t));
}
function scoreText(p, mode) {
  if (mode === 'classic' || mode === 'mini') {
    const toPar = S.room.standings.find((s) => s.pid === p.id)?.toPar ?? 0;
    return fmtToPar(toPar);
  }
  if (mode === 'longest') return p.best ? `${p.best}y` : '—';
  return `${p.points}`;
}
function renderBoard() {
  const st = S.room; if (!st) return;
  const board = $('#board'); board.innerHTML = '';
  board.classList.toggle('collapsed', S.boardCollapsed);
  const head = el('div', 'board-head');
  const mode = st.settings.mode;
  head.append(el('span', '', mode === 'battle' || mode === 'ctp' ? 'PTS' : mode === 'longest' ? 'BEST' : 'LEADERBOARD'), el('span', '', S.boardCollapsed ? '▼' : '▲'));
  head.onclick = () => { S.boardCollapsed = !S.boardCollapsed; renderBoard(); };
  board.appendChild(head);
  for (const s of st.standings) {
    const p = player(s.pid); if (!p) continue;
    const row = el('div', 'brow' + (p.id === S.me?.id ? ' me' : '') + (p.connected ? '' : ' off'));
    row.dataset.pid = p.id;
    const dot = el('span', 'dot'); dot.style.background = p.avatar.color;
    const scoreTxt = scoreText(p, mode);
    const sc = el('span', 'bs', scoreTxt);
    if (mode === 'classic' || mode === 'mini') sc.className = 'bs ' + (scoreTxt.startsWith('-') ? 'under' : scoreTxt === 'E' ? 'even' : 'over');
    const status = !p.connected ? '💤' : p.ball?.done ? (p.ball.dnf ? '😬' : '✅') : p.ball ? `${p.ball.strokes}` : '';
    row.append(el('span', 'rk', s.rank), dot, el('span', 'bn', p.name), sc, el('span', 'st', status));
    board.appendChild(row);
  }
}
function feed(text) {
  const f = $('#feed');
  const d = el('div', 'feed-item', text);
  f.appendChild(d);
  while (f.children.length > 4) f.firstChild.remove();
  setTimeout(() => { d.classList.add('out'); setTimeout(() => d.remove(), 500); }, 4200);
}
function toast(text, kind = '', ms = 2200) {
  const w = $('#toasts');
  const d = el('div', 'toast ' + kind, text);
  w.appendChild(d);
  while (w.children.length > 3) w.firstChild.remove();
  setTimeout(() => { d.classList.add('out'); setTimeout(() => d.remove(), 400); }, ms);
}
function banner(big, small = '') {
  const b = $('#banner');
  b.innerHTML = ''; b.append(el('div', 'big', big)); if (small) b.append(el('div', 'small', small));
  b.classList.remove('hidden'); b.style.animation = 'none'; void b.offsetWidth; b.style.animation = '';
  clearTimeout(S.bannerT); S.bannerT = setTimeout(() => b.classList.add('hidden'), 2400);
}
function confetti(ms) {
  const end = performance.now() + ms;
  const iv = setInterval(() => {
    if (performance.now() > end) return clearInterval(iv);
    const v = R.visibleBounds();
    for (let i = 0; i < 6; i++) R.particles.push({ x: v.x0 + Math.random() * (v.x1 - v.x0), y: v.y0 + 30, z: 0, vx: (Math.random() - 0.5) * 6, vy: 20 + Math.random() * 25, vz: 0, life: 3, max: 3, c: ['#ffd32a', '#ff4757', '#1ec9ff', '#2ed573', '#ff6bcb', '#a55eea'][i], r: 0.7 / Math.max(0.3, R.cam.s / 4), leaf: true });
  }, 60);
}

function updateTimer() {
  const t = $('#timer');
  if (!S.room || S.room.phase !== 'playing' || !S.deadline) { t.classList.add('hidden'); return; }
  const left = Math.max(0, S.deadline - serverNow());
  const mode = S.room.settings.mode;
  if (left > 60000 && mode !== 'battle') { t.classList.add('hidden'); return; }
  t.classList.remove('hidden');
  const s = Math.ceil(left / 1000);
  t.textContent = `⏱ ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  t.classList.toggle('urgent', left < 15000);
}

// ---------- hole end & final results ----------
function labelClass(l = '') { return /One|ACE/.test(l) ? 'ace' : /Eagle|Albatross|Condor/.test(l) ? 'eagle' : /Birdie/.test(l) ? 'birdie' : l === 'Par' ? 'par' : /Bogey|\+/.test(l) ? 'bogey' : ''; }
function showHoleEnd(d) {
  const mode = S.room.settings.mode;
  const ov = $('#holeend'); ov.innerHTML = '';
  const card = el('div', 'ov-card');
  const h = S.hole;
  card.append(el('div', 'ov-title', h.drive ? `Round ${h.num} results` : mode === 'ctp' ? `Round ${h.num} results` : `Hole ${d.holeIdx + 1} complete`));
  card.append(el('div', 'ov-sub', d.last ? 'Final results coming up…' : `Next ${h.drive || mode === 'ctp' ? 'round' : 'hole'} in a few seconds`));
  const resBy = new Map(d.results.map((r) => [r.pid, r]));
  d.standings.forEach((s, i) => {
    const p = player(s.pid); if (!p) return;
    const r = resBy.get(s.pid) || {};
    const row = el('div', 'res-row' + (s.pid === S.me?.id ? ' me' : ''));
    row.style.animationDelay = `${i * 0.06}s`;
    row.append(el('span', 'rk', s.rank === 1 ? '🥇' : s.rank === 2 ? '🥈' : s.rank === 3 ? '🥉' : s.rank), avatarCanvas(p.avatar, 36), el('span', 'nm', p.name));
    let lab = r.label || '';
    if (mode === 'battle' && r.pts !== undefined) lab = `${r.label} · +${r.pts}`;
    if (mode === 'ctp' && r.pts !== undefined) lab = `${r.dist === null ? 'No score' : r.dist === 0 ? 'ACE!' : r.dist < 10 ? Math.round(r.dist * 3) + ' ft' : r.dist + ' yd'} · +${r.pts}`;
    const labEl = el('span', 'lab ' + labelClass(r.label), lab);
    const tot = mode === 'classic' || mode === 'mini' ? fmtToPar(s.toPar) : mode === 'longest' ? `${s.best}y` : `${s.points}`;
    row.append(labEl, el('span', 'tot', tot));
    card.append(row);
  });
  const bar = el('div', 'next-bar'); const fill = el('div'); bar.append(fill); card.append(bar);
  ov.append(card);
  ov.classList.remove('hidden');
  const dur = Math.max(1000, d.next - serverNow());
  fill.style.transition = `width ${dur}ms linear`;
  requestAnimationFrame(() => requestAnimationFrame(() => (fill.style.width = '0%')));
}
function showFinal(res) {
  S.final = res;
  $('#holeend').classList.add('hidden');
  const ov = $('#final'); ov.innerHTML = '';
  const mode = res.settings.mode;
  const card = el('div', 'ov-card');
  const winner = res.standings[0];
  const tied = res.standings.filter((s) => s.rank === 1);
  card.append(el('div', 'ov-title', tied.length > 1 ? `🤝 It's a tie! ${tied.map((s) => s.name).join(' & ')}` : winner?.pid === S.me?.id ? '🏆 YOU WIN! 🏆' : `🏆 ${winner?.name || ''} wins!`));
  card.append(el('div', 'ov-sub', `${MODES[mode].emoji} ${MODES[mode].name} · ${COURSES[res.settings.course].name}`));
  const pod = el('div', 'podium');
  const order = [1, 0, 2];
  for (const i of order) {
    const s = res.standings[i]; if (!s) continue;
    const p = res.players.find((x) => x.id === s.pid);
    const d = el('div', `pod p${i + 1}`);
    const av = avatarCanvas(i === 0 ? { ...p.avatar, hat: 'crown' } : p.avatar, i === 0 ? 72 : 56);
    d.append(av, el('div', 'pn', p.name), el('div', 'ps', finalScore(s, mode)));
    const blk = el('div', 'block', String(i + 1)); d.append(blk);
    pod.append(d);
  }
  card.append(pod);
  res.standings.slice(3).forEach((s) => {
    const p = res.players.find((x) => x.id === s.pid);
    const row = el('div', 'res-row' + (s.pid === S.me?.id ? ' me' : ''));
    row.append(el('span', 'rk', s.rank), avatarCanvas(p.avatar, 32), el('span', 'nm', p.name), el('span', 'tot', finalScore(s, mode)));
    card.append(row);
  });
  if (res.awards.length) {
    const aw = el('div', 'awards');
    for (const a of res.awards) { const d = el('div', 'award'); d.append(el('b', '', `${a.icon} ${a.title}`), document.createTextNode(a.text)); aw.append(d); }
    card.append(aw);
  }
  card.append(scorecardEl(res));
  const btns = el('div', 'ov-btns');
  if (isHost()) { const again = el('button', 'btn btn-primary', '🔁 Play again'); again.onclick = () => emit('game:lobby'); btns.append(again); }
  else btns.append(el('div', 'wait-host', 'Host can start a rematch…'));
  const leave = el('button', 'btn btn-ghost', 'Leave'); leave.onclick = leaveRoom; btns.append(leave);
  card.append(btns);
  ov.append(card); ov.classList.remove('hidden');
  // fireworks for everyone, extra for the winner
  confetti(4000); sfx.fanfare();
  if (R.hole) R.burst(R.cam.x, R.cam.y, 'fireworks');
  // save local history
  const mine = res.standings.find((s) => s.pid === S.me?.id);
  const hist = store.get('bb-history', []);
  hist.unshift({ at: res.at, mode, course: res.settings.course, place: mine?.rank || '-', of: res.standings.length, winner: winner?.name || '' });
  store.set('bb-history', hist.slice(0, 25));
}
function finalScore(s, mode) {
  if (mode === 'classic' || mode === 'mini') return `${s.total} (${fmtToPar(s.toPar)})`;
  if (mode === 'longest') return `${s.best} yd`;
  return `${s.points} pts`;
}
function scorecardEl(res) {
  const wrap = el('div', 'scorecard');
  const mode = res.settings.mode;
  const n = res.pars.length;
  let html = '<table><tr><th>Player</th>';
  for (let i = 0; i < n; i++) html += `<th>${i + 1}</th>`;
  html += '<th>Tot</th></tr>';
  if (mode === 'classic' || mode === 'mini' || mode === 'battle') { html += '<tr><td>Par</td>' + res.pars.map((p) => `<td>${p}</td>`).join('') + `<td>${res.pars.reduce((a, b) => a + b, 0)}</td></tr>`; }
  for (const s of res.standings) {
    const p = res.players.find((x) => x.id === s.pid);
    html += `<tr><td>${esc(p.name)}</td>`;
    for (let i = 0; i < n; i++) {
      const hd = p.holeData[i] || {};
      let v = '—', cls = '';
      if (mode === 'classic' || mode === 'mini') { v = p.scores[i] ?? '—'; if (typeof v === 'number') cls = v < res.pars[i] ? 'sc-b' : ''; if (v === 1) cls = 'sc-e'; }
      else if (mode === 'battle') v = hd.dnf || hd.pts === undefined ? '—' : `+${hd.pts}`;
      else if (mode === 'ctp') v = hd.dist === null || hd.dist === undefined ? '✗' : hd.dist === 0 ? 'ACE' : hd.dist < 10 ? `${Math.round(hd.dist * 3)}'` : `${hd.dist}y`;
      else if (mode === 'longest') v = hd.yards ? `${hd.yards}` : 'F';
      html += `<td class="${cls}">${v}</td>`;
    }
    html += `<td><b>${finalScore(s, mode)}</b></td></tr>`;
  }
  html += '</table>';
  wrap.innerHTML = html;
  return wrap;
}

// =====================================================================
// SOCKET EVENTS
// =====================================================================
socket.on('connect', async () => {
  $('#conn').classList.add('hidden');
  await syncClock();
  // silently rejoin after a refresh / network blip
  const sess = store.get('bb-session', null);
  if (sess && Date.now() - sess.t < 12 * 3600_000 && (!S.invite || S.invite === sess.code)) {
    const ok = await joinRoom(sess.code, sess.token);
    if (!ok && S.room) { store.del('bb-session'); }
    if (!ok && !S.room) store.del('bb-session');
  }
});
socket.on('disconnect', () => { if (S.room) $('#conn').classList.remove('hidden'); });
socket.on('state', (st) => {
  const prev = S.room;
  S.room = st;
  // keep balls in sync with server state
  if (S.hole && (st.phase === 'playing' || st.phase === 'holeEnd')) for (const p of st.players) if (p.ball) ensureBall(p.id, p.ball);
  if (S.screen === 'lobby') renderLobby();
  if (S.screen === 'game') {
    renderHud();
    const pu = me()?.powerup, had = prev?.players.find((p) => p.id === S.me?.id)?.powerup;
    if (pu && pu !== had) { toast(`You got a power-up: ${powerupName(pu)}!`, 'info', 3000); sfx.powerup(); }
  }
  if (st.phase === 'lobby' && S.screen === 'game') { show('lobby'); renderLobby(); $('#final').classList.add('hidden'); }
});
socket.on('game:start', () => { $('#final').classList.add('hidden'); closeChat(); });
socket.on('hole:start', (h) => { show('game'); startHoleClient(h); });
socket.on('hole:deadline', (d) => { S.deadline = d.deadline; toast(`⏱️ ${d.by} holed out — 25 seconds left!`, 'info', 3000); });
socket.on('shot', onShot);
socket.on('mulligan', (m) => { const b = S.balls.get(m.pid); if (b) { b.anim = null; b.x = m.pos.x; b.y = m.pos.y; b.hidden = false; R.burst(b.x, b.y, 'poof'); } if (m.pid === S.me?.id) { recommendClub(); frameCamera(); } });
socket.on('aim', (a) => { S.aims.set(a.pid, { ...a, at: performance.now() }); });
socket.on('hole:end', (d) => {
  S.room.phase = 'holeEnd';
  setTimeout(() => { if (S.room?.phase === 'holeEnd' || S.room?.phase === 'finished') showHoleEnd(d); }, 600);
  if (d.last) return;
});
socket.on('game:end', (res) => { setTimeout(() => showFinal(res), 1200); });
socket.on('lobby', () => { $('#final').classList.add('hidden'); show('lobby'); renderLobby(); });
socket.on('chat', (m) => {
  S.chat.push(m); if (S.chat.length > 60) S.chat.shift();
  const list = $('#chat-list'); list.appendChild(chatEl(m)); list.scrollTop = list.scrollHeight;
  if (!$('#chat').classList.contains('open')) { S.unread++; updateUnread(); if (!m.sys && S.screen === 'game') feed(`💬 ${m.name}: ${m.text}`); }
  if (!m.sys) sfx.pop();
});
socket.on('emote', (e) => { S.emotes.push({ ...e, at: performance.now() }); if (S.emotes.length > 20) S.emotes.shift(); sfx.pop(); if (S.screen === 'lobby') { const p = player(e.pid); if (p) copied(`${p.name}: ${e.emoji}`); } });
socket.on('powerup', () => {});
socket.on('kicked', (k) => { store.del('bb-session'); S.room = null; show('home'); $('#home-err').textContent = k.reason || 'You left the room.'; history.replaceState(null, '', '/'); });

// =====================================================================
// MAIN LOOP
// =====================================================================
let last = performance.now();
function loop(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  R.update(dt);
  if (S.screen === 'game' && S.hole) {
    const sNow = serverNow();
    updateBalls(sNow);
    cameraTick();
    const holeT = (sNow - S.holeStart) / 1000;
    const balls = [];
    for (const [pid, b] of S.balls) {
      const p = player(pid); if (!p) continue;
      const mine = pid === S.me?.id;
      balls.push({ id: pid, x: b.x, y: b.y, z: b.z || 0, color: p.avatar.color, name: p.name, me: mine, trail: b.trail, hidden: b.hidden, scale: b.scale, ready: mine && canShoot() && !S.drag, alpha: p.connected ? undefined : 0.4, noTag: b.hidden });
    }
    balls.sort((a, b) => (a.me ? 1 : 0) - (b.me ? 1 : 0));
    let aim = null, drag = null;
    const mb = myBall();
    if (mb && canShoot()) {
      const c = me()?.avatar.color || '#fff';
      if (S.drag && S.drag.moved) {
        aim = aimGuide(mb, S.club, S.drag.angle, S.drag.power, c, me().ball.strokes === 0);
        drag = { sx: S.drag.sx, sy: S.drag.sy, cx: S.drag.cx, cy: S.drag.cy, power: S.drag.power };
      } else {
        const d = Math.hypot(S.hole.pin.x - mb.x, S.hole.pin.y - mb.y);
        const surf = surfaceAt(S.hole, mb.x, mb.y);
        aim = { from: { x: mb.x, y: mb.y }, dir: { x: (S.hole.pin.x - mb.x) / (d || 1), y: (S.hole.pin.y - mb.y) / (d || 1) }, len: S.hole.drive ? 120 : Math.min(d, clubReach(S.club, surf)) };
      }
    }
    // other players' live aims
    const ghostAims = [];
    for (const [pid, a] of S.aims) {
      if (!a.on || now - a.at > 1500 || a.power < 0.05) continue;
      const b = S.balls.get(pid), p = player(pid);
      if (!b || !p || b.anim || !CLUBS[a.club]) continue;
      ghostAims.push(aimGuide(b, a.club, a.angle, a.power, p.avatar.color, p.ball?.strokes === 0));
    }
    S.emotes = S.emotes.filter((e) => now - e.at < 2700);
    R.draw({ time: holeT, dt, balls, aim, ghostAims, drag, emotes: S.emotes });
    // power meter
    const pw = $('#power');
    if (S.drag?.moved) {
      pw.classList.remove('hidden');
      $('#power-fill').style.width = `${Math.round(S.drag.power * 100)}%`;
      const reach = S.hole.mini ? 0 : clubReach(S.club, surfaceAt(S.hole, mb.x, mb.y));
      $('#power-txt').textContent = `${Math.round(S.drag.power * 100)}%` + (reach && S.club !== 'putter' ? ` · ${Math.round(reach * S.drag.power)} yd` : '');
    } else pw.classList.add('hidden');
    if (Math.floor(now / 250) !== S._tick) { S._tick = Math.floor(now / 250); updateTimer(); }
  } else if (attract) {
    const t = (now - attract.t0) / 1000;
    const h = attract.hole;
    R.follow(h.w / 2 + Math.sin(t * 0.07) * h.w * 0.25, h.h / 2 + Math.cos(t * 0.05) * h.h * 0.35);
    R.draw({ time: t, dt, balls: [] });
  } else R.draw({ time: 0, dt, balls: [] });
  requestAnimationFrame(loop);
}
function aimGuide(b, clubId, angle, power, color, isTee) {
  const opts = { isTee, powerMult: S.armed && me()?.powerup === 'mega' && clubId !== 'putter' ? 1.3 : 1 };
  const L = predictLanding(S.hole, { x: b.x, y: b.y }, clubId, angle, power, opts);
  if (L.putt) return { putt: true, from: { x: b.x, y: b.y }, land: { x: L.x, y: L.y }, color };
  const c = CLUBS[clubId];
  const surf = surfaceAt(S.hole, b.x, b.y);
  const errDeg = (c.err * power * power + (SURF[surf]?.err || 0)) * 0.6 * (S.armed && me()?.powerup === 'laser' ? 0 : 1);
  const dist = Math.hypot(L.x - b.x, L.y - b.y);
  return { arc: flightArc({ x: b.x, y: b.y }, L), land: { x: L.x, y: L.y }, color, spread: Math.max(1, dist * Math.tan((errDeg * Math.PI) / 180) * 1.3), angle };
}

// =====================================================================
// BOOT
// =====================================================================
async function boot() {
  initHome(); initLobby(); initSocial();
  const m = location.pathname.match(/^\/(?:r|join)\/([A-Za-z0-9]{5})/) || location.search.match(/[?&]room=([A-Za-z0-9]{5})/);
  if (m) {
    S.invite = m[1].toUpperCase();
    $('#invite-banner').classList.remove('hidden');
    $('#btn-join-invite').hidden = false;
    $('#btn-create').classList.replace('btn-primary', 'btn-ghost');
    $('#code-input').value = S.invite;
    try {
      const info = await (await fetch(`/api/room/${S.invite}`)).json();
      if (info.ok) {
        const who = info.players.slice(0, 3).join(', ') + (info.players.length > 3 ? ` +${info.players.length - 3}` : '');
        $('#invite-sub').textContent = `Room ${info.code} · ${MODES[info.settings.mode].emoji} ${MODES[info.settings.mode].name} · with ${who}` + (info.phase !== 'lobby' ? ' (in progress — you can still join!)' : '');
        if (info.full) $('#invite-sub').textContent += ' — room is full 😢';
      } else { $('#invite-sub').textContent = `Room ${S.invite} wasn't found — it may have ended.`; }
    } catch { $('#invite-sub').textContent = `Room ${S.invite}`; }
    if (profile.name) $('#btn-join-invite').focus();
  }
  show('home');
  requestAnimationFrame(loop);
}
boot();
