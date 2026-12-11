// Birdie Brawl — client app: screens, networking, input, game loop.
import { Renderer, flightArc, hexA } from './render.js';
import { drawAvatar, avatarCanvas, COLORS, HATS, FACES } from './avatar.js';
import { sfx, crowd, unlockAudio, isMuted, setMuted, crowdMuted, setCrowdMuted } from './audio.js';
import { SwingMeter } from './swing.js';
import { CLUBS, CLUB_ORDER, surfaceAt, SURF, predictLanding, lieMultiplier, lieInfo, lieEffect, SWING, puttMax, puttPowerFor, windAt, windLevel, windPeak, slopeAt, greenWords } from '/shared/physics.js';
import { COURSES, MODES, FULL_COURSES, NEW_COURSES, REAL_COURSES, getHole } from '/shared/courses.js';
import { CUP_FORMATS, CUP_PRESETS, CUP_NAME, TEAMS, presetFormats } from '/shared/cup.js';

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
  hand: store.get('bb_hand', 'R') === 'L' ? 'L' : 'R', // golfer handedness (mirrors draws/fades, hooks/slices, sidehill lies)
  screen: 'home', me: null, room: null, hole: null, holeIdx: -1, holeCount: 0, holeStart: 0, startAt: 0, deadline: 0, double: false,
  balls: new Map(), club: 'driver', clubManual: false, camMode: 'auto', chat: [], unread: 0, emotes: [], preparing: new Map(),
  watch: null, shotPending: false, ctpBoard: new Map(), invite: null, final: null, introUntil: 0, lastAimEmit: 0, boardCollapsed: window.innerWidth < 520,
  shownHint: store.get('bb-hint', 0), lastFrameAim: null, holeEndData: null,
  traj: 'normal', gfx: ['auto', 'high', 'medium', 'low'].includes(store.get('bb_gfx', 'auto')) ? store.get('bb_gfx', 'auto') : 'auto',
};
let V3 = null, V3loading = null; // Immersive 3D view (loaded only when a room uses it)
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
  const cb = $('#cupbar').getBoundingClientRect();
  const gr = $('#greenread').getBoundingClientRect(); // on narrow screens the green-read card sits above the course
  R.safeTop = Math.max(0, Math.max(top.bottom, cb.height ? cb.bottom : 0, gr.height && window.innerWidth < 700 ? gr.bottom : 0) + 8 - 70);
  const hint = $('#swing').getBoundingClientRect();
  const botEdge = Math.min(bot.top, info.height ? info.top : bot.top, hint.height ? hint.top : bot.top);
  R.safeBottom = Math.max(0, window.innerHeight - botEdge + 16 - 130);
}
function onResize() { R.resize(window.innerWidth, window.innerHeight); V3?.resize(); if (S.screen === 'game') { measureHud(); frameCamera(true); } }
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
  else if (r.state.cup && r.state.phase === 'draft') { show('game'); $('#screen-game').classList.add('nohole'); renderDraft(); }
  else if (r.state.cup && ['reveal', 'roundIntro', 'roundEnd'].includes(r.state.phase)) { show('game'); resumeCupOverlay(); }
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
  const real = COURSES[id]?.real;
  const hole = getHole(id, real ? COURSES[id].sig.hole - 1 : id === 'mini' ? 6 : id === 'city' ? 3 : 2);
  r.setHole(hole);
  if (hole.mini) r.fitHole();
  else if (real) { const p = hole.pin; r.fit(p.x - 95, p.y - 40, p.x + 95, p.y + 90, 0, 30, 0.2); }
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
  $('#player-count').textContent = `${st.players.length}/${st.max || 20}`;
  // settings
  const host = isHost(), set = st.settings;
  $('.settings-card').classList.toggle('locked', !host);
  $('#host-note').textContent = host ? 'You pick!' : 'Host picks';
  const modes = $('#modes'); modes.innerHTML = '';
  for (const m of Object.values(MODES)) {
    const b = el('button', 'mode' + (set.mode === m.id ? ' sel' : '')); b.dataset.mode = m.id;
    b.append(el('span', 'me1', m.emoji), el('b', '', m.name), el('small', '', m.blurb));
    b.onclick = () => { if (!host) return; sfx.click(); emit('room:settings', { ...set, mode: m.id, holes: m.def, course: m.id === 'mini' ? 'mini' : set.course === 'mini' ? 'tropical' : set.course }); };
    modes.appendChild(b);
  }
  const cupMode = set.mode === 'cup';
  for (const b of modes.children) if (b.textContent.includes(CUP_NAME)) b.classList.add('cup-mode');
  const courses = $('#courses'); courses.innerHTML = '';
  const list = set.mode === 'mini' ? ['mini'] : FULL_COURSES;
  if (cupMode) {
    const b = el('button', 'course rotate' + (set.course === 'rotate' ? ' sel' : ''));
    const art = el('div', 'rotate-art'); art.textContent = '🌴🌊⛷️🦜🏜️🏝️🏆';
    const info = el('div', 'cinfo'); info.append(el('b', '', '🔀 Rotate courses'), el('small', '', 'A different course every round'));
    b.append(art, info);
    b.onclick = () => { if (!host) return; sfx.click(); emit('room:settings', { ...set, course: 'rotate' }); };
    courses.appendChild(b);
  }
  const realList = set.mode === 'mini' ? [] : REAL_COURSES;
  const head = (t, sub) => { const d = el('div', 'course-head'); d.append(el('b', '', t), el('small', '', sub)); courses.appendChild(d); };
  if (realList.length) head('🏆 Championship Courses', 'Real-world 18-hole layouts, rebuilt from public scorecards & hole guides');
  for (const id of realList) {
    const c = COURSES[id];
    const b = el('button', 'course real' + (set.course === id ? ' sel' : ''));
    const img = new Image(); img.src = courseThumb(id); img.style.cssText = 'display:block;width:100%;height:96px;object-fit:cover';
    const info = el('div', 'cinfo');
    info.append(el('b', '', `${c.emoji} ${c.name}`), el('span', 'c-loc', `📍 ${c.location}`));
    info.append(el('span', 'c-stats', `18 holes · Par ${c.par} · ${c.yards.toLocaleString()} yd (${c.tees} tees)`));
    info.append(el('span', 'c-sig', `⭐ ${c.sig.text}`));
    info.append(el('span', 'c-level', `${'★'.repeat(c.level)} · ${c.greenLabel}`));
    b.title = `${c.name}: ${c.blurb}\nHole shapes are hand-placed approximations from published scorecards and guides.`;
    b.append(el('span', 'c-real', 'REAL LAYOUT'), img, info);
    b.onclick = () => { if (!host) return; sfx.click(); emit('room:settings', { ...set, course: id, holes: set.course !== id && MODES[set.mode].holes.includes(18) ? 18 : set.holes }); };
    courses.appendChild(b);
  }
  if (realList.length) head('🎨 Original Courses', 'Birdie Brawl\'s own fictional designs');
  for (const id of list) {
    const c = COURSES[id];
    const b = el('button', 'course' + (set.course === id ? ' sel' : ''));
    const img = new Image(); img.src = courseThumb(id); img.style.cssText = 'display:block;width:100%;height:86px;object-fit:cover';
    const info = el('div', 'cinfo'); info.append(el('b', '', `${c.emoji} ${c.name}`), el('small', '', c.blurb));
    if (c.level) info.append(el('span', 'c-level', `${'★'.repeat(c.level)}${'☆'.repeat(5 - c.level)} · ${c.greenLabel}`));
    if (NEW_COURSES.includes(id)) b.append(el('span', 'c-new', 'NEW'));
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
  renderCupLobby(st, host);
  renderViewPick(st, host);
  $('#btn-start').classList.toggle('hidden', !host);
  $('#wait-host').classList.toggle('hidden', host);
  const n = st.players.filter((p) => p.connected).length;
  if (cupMode) {
    const ok = n >= 2;
    $('#btn-start').textContent = ok ? `START CUP 🏆 (${Math.ceil(n / 2)} vs ${Math.floor(n / 2)}${n > 2 ? ' · captains draft' : ''})` : 'Need at least 2 golfers';
    $('#btn-start').disabled = !ok;
    $('#btn-start').classList.toggle('cup-start', true);
    $('#wait-host').textContent = ok ? `Waiting for the host to START CUP… 🏆 ${n > 2 ? 'Two random captains will draft the teams.' : ''}` : 'Waiting for golfers — the Cup needs at least 2';
  } else {
    $('#btn-start').disabled = false; $('#btn-start').classList.remove('cup-start');
    $('#btn-start').textContent = st.players.length < 2 ? 'Tee Off Solo (practice) ⛳' : `Tee Off with ${st.players.length} players! ⛳`;
    $('#wait-host').textContent = 'Waiting for the host to start… 🏌️';
  }
  setAttract(set.course === 'rotate' ? null : set.course);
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
const TRASH = ['Nice shot… for a beginner 😏', 'Is that a golf ball or a boomerang? 🪃', 'Grip it and rip it! 💪', 'The water says hi 🐟', 'Bet you can\'t sink that 👀', 'Fore! (That one\'s for you)', 'Respect. That was clean 🫡', 'Choke alert! 🚨', 'My grandma putts better 👵', 'GG, well played 🤝', 'Let\'s go team! 💪', 'Nice partner shot 🤝', 'That point is OURS 🏆'];
const EMOTES = ['👏', '😂', '🔥', '😱', '😎', '🐐', '💩', '🎯', '🤡', '🙏', '😭', '🥶', '🫡', '💀', '🏌️', '🐦'];
function renderChat() {
  const list = $('#chat-list'); list.innerHTML = '';
  for (const m of S.chat) list.appendChild(chatEl(m));
  list.scrollTop = list.scrollHeight;
  updateUnread();
}
function chatEl(m) {
  const d = el('div', 'msg' + (m.sys ? ' sys' : '') + (m.team ? ' team-' + m.team : ''));
  if (m.team) d.appendChild(el('span', 'tm-tag', `${tShort(m.team)} TEAM`));
  if (!m.sys) { const b = el('b', '', m.name); b.style.color = m.color; d.appendChild(b); }
  d.appendChild(document.createTextNode(m.text));
  return d;
}
function updateUnread() {
  for (const id of ['#lobby-unread', '#game-unread']) { const b = $(id); b.textContent = S.unread; b.classList.toggle('hidden', !S.unread); }
}
function renderChatTabs() {
  const t = me()?.team;
  $('#chat-tabs').classList.toggle('hidden', !t);
  if (!t) S.chatTeam = false;
  document.querySelectorAll('#chat-tabs button').forEach((b) => b.classList.toggle('sel', (b.dataset.ch === 'team') === !!S.chatTeam));
  if (t) $('#chat-tabs button[data-ch=team]').textContent = `${TEAMS[t].emoji} ${tName(t)} only`;
  $('#chat-input').placeholder = S.chatTeam ? 'Secret team strategy… 🤫' : 'Talk some (friendly) trash…';
}
function openChat() { renderChatTabs(); $('#chat').classList.add('open'); S.unread = 0; updateUnread(); const l = $('#chat-list'); l.scrollTop = l.scrollHeight; }
function closeChat() { $('#chat').classList.remove('open'); $('#chat-input').blur(); }
function initSocial() {
  $('#chat-close').onclick = closeChat;
  $('#btn-chat').onclick = () => ($('#chat').classList.contains('open') ? closeChat() : openChat());
  $('#chat-form').onsubmit = async (e) => {
    e.preventDefault();
    const v = $('#chat-input').value.trim(); if (!v) return;
    $('#chat-input').value = '';
    const r = await emit('chat', S.chatTeam ? { text: v, team: true } : v); if (!r.ok) copied(r.error);
  };
  document.querySelectorAll('#chat-tabs button').forEach((b) => (b.onclick = () => { S.chatTeam = b.dataset.ch === 'team'; renderChatTabs(); }));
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
  $('#m-crowd').onclick = () => { setCrowdMuted(!crowdMuted()); updateSoundBtn(); };
  $('#m-hand').onclick = () => { S.hand = S.hand === 'L' ? 'R' : 'L'; store.set('bb_hand', S.hand); swing.setHand(S.hand); updateSoundBtn(); renderShotInfo(); };
  $('#modal-x').onclick = () => $('#modal').classList.add('hidden');
  $('#modal').onclick = (e) => { if (e.target.id === 'modal') $('#modal').classList.add('hidden'); };
  $('#btn-view').onclick = () => { S.camMode = S.camMode === 'overview' ? 'auto' : 'overview'; frameCamera(true); sfx.click(); };
  $('#btn-zoom').onclick = () => { toggleGreenZoom(); sfx.click(); };
  $('#greeninfo').onclick = () => { toggleGreenZoom(); sfx.click(); };
  updateSoundBtn();
}
function updateSoundBtn() { $('#m-hand').textContent = S.hand === 'L' ? '🏌️ Golfer: Left-handed' : '🏌️ Golfer: Right-handed'; $('#m-sound').textContent = isMuted() ? '🔇 Sound: Off' : '🔊 Sound: On'; $('#m-crowd').textContent = crowdMuted() ? '🏟️ Crowd noise: Off' : '🏟️ Crowd noise: On'; }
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
      <p><b>Aim:</b> tap or drag on the course to pick the exact spot you want the ball to land (or, with the putter, stop). The dotted arc shows the flight, wind included. Only you can see your aim.</p>
      <p><b>Swing (2 taps):</b> press <b>START SWING</b>. <b>① Direction:</b> a marker slides left ↔ right; tap when it's in the green <b>CENTER</b> to hit your line exactly. Tapping in LEFT/RIGHT bends the shot a little that way, FAR LEFT/RIGHT a lot. <b>② Power:</b> a needle then sweeps the power bar; stop it on the white line in the narrow gold <b>PERFECT</b> zone to reach the spot you aimed at. Around it are <b>GREAT</b> (green) and <b>GOOD</b> (yellow); further out is <b>EARLY / LATE</b> and then <b>POOR</b>. Stopping early comes up short. Stopping late is an <b>OVERSWING</b>: it never goes further, it costs accuracy and contact and hooks or slices (and loses distance when it's bad). Perfect power with a <b>PURE</b> direction tap is a <b>PERFECT PERFECT</b>. Long clubs have tighter windows than wedges.</p>
      <p><b>Shot shape:</b> before each swing pick <b>Straight</b> (the default), <b>Draw</b> or <b>Fade</b>. A draw starts right and curves back right-to-left, flies lower and runs out. A fade starts left, curves left-to-right, flies higher and lands softer. Both bend back to your aim line and carry a touch less than straight. Use them to get round doglegs and trees, or to hold a shot against the wind. Left-handed? Switch it in the ☰ menu and everything mirrors.</p>
      <p><b>Ryder Cup draft:</b> two random captains (Red and Blue) take turns picking the rest of the room, Red first, then each captain names their team.</p>
      <p><b>Lies & conditions:</b> the aim guide shows where the ball lands in <b>still air</b>, so allow for the wind yourself. Light rough, heavy rough, deep rough, fairway and greenside bunkers, plugged lies and uphill/downhill/sidehill slopes all change distance, spin and accuracy; the panel above your clubs tells you what you're dealing with. Fairways roll and tilt, so the ball doesn't always stop where it lands.</p>
      <p><b>Clubs:</b> the ★ club is recommended for your distance. Driver goes farthest; wedges stop fast; the putter rolls along the ground.</p>
      <ul><li>🏖️ Bunkers & rough eat distance and accuracy</li><li>🌊 Water / out of bounds = +1 penalty, replay from your last spot</li><li>➰ Arrows on greens show the slope — the ball will break that way</li><li>🌬️ Wind is a big deal: it pushes the ball the whole time it's in the air (and a little as it rolls). Check the wind box (speed, LIGHT → EXTREME, gusts) and aim upwind. Gusts come and go, the same for everyone.</li><li>⛳ Greens: every green has its own speed (stimp), firmness and moisture — check the ⛳ box next to the wind. High, spinning wedges bite (and can spin back on soft greens); low, fast shots skip and release; downhill landings run out, uphill ones hold; side slopes kick the ball. No two landings are exactly alike.</li><li>🔍 Tap <b>🔍 GREEN</b> (or press Z) before your shot to zoom in and read the green: contour lines, shading, downhill arrows (white gentle · yellow medium · red steep), highs and lows. Pinch or scroll to zoom by hand; tap 🔍 again to go back. Only you see your view.</li><li>🚫 No power-ups or boosts — it's all skill, club choice, wind and reading the greens.</li><li>🏟️ Tournament galleries: the crowd applauds when you find the green, cheers close approaches and roars for long putts, chip-ins and aces. Everyone hears the same reaction. Turn the crowd noise off in the ☰ menu if you prefer.</li><li>🌀 Moving obstacles (mini-golf windmills &amp; tunnels, rooftop drones &amp; service carts) keep moving — time your shot!</li></ul>
      <p><b>Everyone plays at the same time</b> — you'll see your friends' balls fly in real time. The hole ends when everyone's holed out.</p>
      <p><b>🏆 The Birdie Cup:</b> Red vs Blue teams are drawn at random. Each round uses a different format: Fourball (best ball), Foursomes (alternate shot with one shared ball), Scramble (pick the best shot), Singles, Closest to the Pin and Longest Drive. Win a match for 1 point, halve it for ½. A tie goes to a sudden-death playoff.</p>
      <p><b>Modes:</b> Classic (lowest strokes), Battle (race — finishing order scores points, last hole is double), Closest to the Pin, Longest Drive, Mini Golf.</p>
      <p>On a computer: <b>Space</b> works as the swing button, <b>←/→</b> fine-tune direction and <b>↑/↓</b> distance (hold Shift for bigger steps), <b>1–6</b> pick clubs and <b>V</b> toggles the course map.</p>`;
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
    body.innerHTML = `<h2>📜 My matches</h2>` + (h.length ? `<table><tr><th>When</th><th>Game</th><th>Place</th><th>Winner</th></tr>${h.map((m) => `<tr><td>${new Date(m.at).toLocaleDateString()}</td><td>${MODES[m.mode]?.emoji || ''} ${esc(COURSES[m.course]?.name || '')}</td><td>${m.of ? `${m.place}/${m.of}` : esc(m.place)}</td><td>${esc(m.winner)}</td></tr>`).join('')}</table>` : '<p>No matches yet — go play one! 🏌️</p>');
  }
}
function esc(s) { return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]); }

// =====================================================================
// GAME: holes, balls, shots
// =====================================================================
function startHoleClient(h, rejoin = false) {
  $('#screen-game').classList.remove('nohole'); S._lastBallKey = null;
  S.hole = h.hole; S.holeIdx = h.holeIdx; S.holeCount = h.holeCount;
  S.holeStart = h.holeStart; S.startAt = h.startAt; S.deadline = h.deadline; S.double = !!h.double;
  S.balls.clear(); S.preparing.clear(); S.watch = null; S.shotPending = false;
  swing.hide(); S.aimFor = null;
  attract = null;
  R.setHole(S.hole);
  $('#holeend').classList.add('hidden'); $('#final').classList.add('hidden');
  for (const p of S.room?.players || []) if (p.ball) ensureBall(p.ball.id || p.id, p.ball);
  S.clubManual = false; S.camMode = 'auto'; R.greenRead = false; renderGreenUi();
  S.ctpBoard = new Map(); setTimeout(renderCtpLive, 0);
  recommendClub();
  // flyover: show whole hole, then zoom to your ball
  R.fitHole(); R.snap();
  S.traj = 'normal';
  if (V3 && is3D()) { try { V3.resetOrbit(); V3.setHole(S.hole); } catch (e) { console.error('3D hole build failed', e); } }
  else if (is3D()) { ensure3D(); if (S.no3d && !S._no3dSaid) { S._no3dSaid = true; setTimeout(() => toast('3D graphics aren\'t available on this device — showing the course map so you can keep playing. Ask the host for Classic 2D next round.', 'bad', 5200), 1500); } }
  if (!rejoin || serverNow() < S.startAt) showIntro();
  renderHud(); render3DControls();
}
// Balls are keyed by ball id: normally the player's id, but Foursomes partners share one ball.
function ensureBall(key, b) {
  let ball = S.balls.get(key);
  if (!ball) { ball = { id: key, x: S.hole.tee.x, y: S.hole.tee.y, z: 0, anim: null, trail: [], hidden: false }; S.balls.set(key, ball); }
  if (b && !ball.anim && !ball.hazardWait) {
    ball.x = b.x; ball.y = b.y;
    const oneShot = S.hole.ctp || S.hole.drive || S.room?.settings.mode === 'ctp' || S.room?.settings.mode === 'longest';
    ball.hidden = !!b.sitout || (b.done && !b.dnf && !oneShot);
  }
  return ball;
}
const ballKey = (p) => (p?.ball ? p.ball.id || p.id : null);
const ballOwners = (key) => (S.room?.players || []).filter((p) => ballKey(p) === key);
function showIntro() {
  const h = S.hole, intro = $('#intro');
  const mode = S.room?.settings.mode;
  const wb = Math.hypot(h.wind.x, h.wind.y), w = `${Math.round(wb)} mph ${windLevel(wb).label}${windPeak(h) > wb + 1.5 ? `, gusts ${Math.round(windPeak(h))}` : ''}`;
  let meta = '';
  const gw = h.cond && !h.mini && !h.drive ? greenWords(h.cond) : null;
  if (h.drive) meta = `<span>💥 Round ${h.num}</span><span>🌬️ ${w} mph</span><span>Stay in bounds!</span>`;
  else if (mode === 'ctp') meta = `<span>🎯 Round ${h.num}</span><span>${Math.round(Math.hypot(h.pin.x - h.tee.x, h.pin.y - h.tee.y))} yd</span><span>🌬️ ${w} mph</span><span>One shot!</span>`;
  else meta = `<span>Par ${h.par}</span><span>${h.yards} yd</span>${h.mini ? '' : `<span>🌬️ ${w} mph</span>`}${h.elev ? `<span>⛰️ ${h.elev} yd drop</span>` : ''}`;
  if (gw) meta += `<span>⛳ ${gw.speed} · ${gw.firm} · ${gw.moist} greens</span>`;
  const cr = S.room?.cup?.round, cf = cr && CUP_FORMATS[cr.format];
  const top = cf ? `${cf.icon} ${cf.name.toUpperCase()} · ${cf.ctp || cf.drive ? 'ATTEMPT' : 'HOLE'} ${S.holeIdx + 1} OF ${S.holeCount}` : h.drive ? 'LONGEST DRIVE' : mode === 'ctp' ? 'CLOSEST TO THE PIN' : `HOLE ${S.holeIdx + 1} OF ${S.holeCount}`;
  const myM = cf && myMatch();
  const vs = myM ? `<div class="i-vs">${teamNames(myM.red, 'R')} <i>vs</i> ${teamNames(myM.blue, 'B')}</div>` : '';
  intro.innerHTML = `<div class="i-hole">${top}</div><div class="i-name">${h.real && !/^Hole \d/.test(h.name) ? `${h.num}. ` : ''}${esc(h.name)}</div><div class="i-meta">${meta}</div>${h.real && h.note ? `<div class="i-note">${esc(h.note)}</div>` : ''}${vs}${S.double ? '<div class="i-double">⚡ FINAL HOLE — DOUBLE POINTS ⚡</div>' : ''}`;
  intro.classList.remove('hidden');
  clearTimeout(S.introTimer);
  const ms = Math.max(1200, S.startAt - serverNow());
  S.introUntil = performance.now() + ms; S.introFrom = performance.now();
  S.introTimer = setTimeout(() => { intro.classList.add('hidden'); frameCamera(); maybeHint(); }, ms);
  sfx.whoosh();
}
function maybeHint() { /* first-time help now lives inside the swing panel */ }

function myBall() { const p = me(); return p?.ball ? S.balls.get(ballKey(p)) : null; }
function myUnit() { const u = me()?.ball?.unitId; return u ? S.room?.cup?.units?.find((x) => x.id === u) : null; }
function canShoot() {
  if (S.screen !== 'game' || !S.room || S.room.phase !== 'playing' || !S.hole) return false;
  const p = me(), b = myBall();
  if (!p || !p.ball || !b || p.ball.done || p.ball.sitout || b.anim || S.shotPending) return false;
  if (p.ball.shared && p.ball.turn !== p.id) return false;
  if (p.ball.unitId && (p.ball.pending || myUnit()?.choosing)) return false;
  if (serverNow() < S.startAt - 100) return false;
  return true;
}
function availableClubs() {
  if (!S.hole) return [];
  if (S.hole.mini) return ['putter'];
  if (S.hole.drive) return ['driver', 'wood'];
  return CLUB_ORDER;
}
// the lie under my ball for the current line (rough depth, bunker, plugged, slope…)
function myLie() {
  const b = myBall(); if (!b || !S.hole) return null;
  return lieInfo(S.hole, { x: b.x, y: b.y }, S.aimAngle ?? -Math.PI / 2, { isTee: me()?.ball?.strokes === 0, plugged: !!me()?.ball?.plugged, hand: S.hand });
}
function clubReach(id, surf) {
  const c = CLUBS[id];
  if (id === 'putter') return puttMax(S.hole);
  const L = myLie();
  return c.carry * (L ? lieEffect(L, id).dist : lieMultiplier(surf, id));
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
  drone: ['{n} took out a drone 🚁💥', '{n} clipped a delivery drone 🚁'],
  lip: ['{n} lipped out 😩', 'So close, {n}! 😬'],
  whiff: ['{n} whiffed it 💨😂'],
};
function funny(kind, name) { return pick(FUNNY[kind]).replace('{n}', name); }

function onShot(sh) {
  const p = player(sh.pid);
  const key = sh.ballId || sh.pid;
  const ball = S.balls.get(key) || ensureBall(key);
  if (sh.shared && S.room) { for (const q of S.room.players) if (q.ball?.id === key) q.ball.turn = sh.turn; }
  if (ball.anim) finishAnim(ball, true);
  ball.anim = { ...sh, evIdx: 0, start: { x: ball.x, y: ball.y } };
  ball.hidden = false; ball.scale = 1; ball.trail = [];
  S.watch = sh.pid;
  const mine = sh.pid === S.me?.id;
  if (mine) {
    S.shotPending = false;
    setTimeout(() => { if (swing.state === 'sent') { swing.hide(); measureHud(); } }, 900);
  }
  if (sh.unitId && mine) S.waitTeam = true;
  // audio only for your own shot (others are quieter)
  if (mine || S.room.players.length <= 2) (sh.club === 'putter' ? sfx.putt() : sfx.swing(sh.power));

  if (!mine && sh.meter?.perfect && p) feed(`✨ ${p.name} hit a PERFECT swing!`);
  S.preparing.delete(sh.pid);
}
function finishAnim(ball, interrupted = false) {
  const a = ball.anim; if (!a) return;
  // fire any remaining events (sounds skipped if interrupted)
  if (!interrupted) while (a.evIdx < a.events.length) fireEvent(ball, a, a.events[a.evIdx++]);
  ball.anim = null; ball.z = 0;
  const mine = a.pid === S.me?.id;
  const myB = ball === myBall();
  const p = player(a.pid), name = p?.name || 'Someone';
  const mode = S.room?.settings.mode;
  if (a.result === 'water' || a.result === 'oob') {
    ball.hidden = true; ball.hazardWait = true;
    setTimeout(() => { ball.hazardWait = false; ball.x = a.pos.x; ball.y = a.pos.y; ball.hidden = false; R.burst(ball.x, ball.y, 'poof'); if (myB) frameCamera(); }, 900);
    if (mine) { toast(hazardText(a.result), 'bad'); sfx.aww(); }
    else feed(funny(a.result === 'water' ? 'water' : 'oob', name));
  } else {
    ball.x = a.pos.x; ball.y = a.pos.y;
  }
  crowdReaction(a);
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
  if (isCupCtp()) { // live distances for the Cup's Closest-to-the-Pin event
    const d = a.result === 'holed' ? 0 : a.ctp ?? null;
    S.ctpBoard.set(a.pid, d);
    R.floatText(ball.x, ball.y, d === null ? 'No score' : d === 0 ? 'ACE!' : d < 10 ? `${Math.round(d * 3)} ft` : `${d} yd`, TEAMS[p?.team]?.color || '#fff', 22);
    renderCtpLive();
  }
  if (mode === 'longest' && a.yards !== undefined) R.floatText(ball.x, ball.y, a.foul ? 'FOUL!' : `${a.yards} yd`, a.foul ? '#ff4757' : (p?.avatar.color || '#fff'), 26);
  if (mine || myB) { S.clubManual = false; recommendClub(); resetAim(); frameCamera(); renderHud(); }
  if (myB && !mine && a.shared && a.turn === S.me?.id && !a.done) { toast('🔁 Your shot! Partner set you up', 'info'); sfx.powerup(); }
}
// ---- the gallery reacts (same shot data + same playback on every screen → same reaction for everyone)
function cheer(level, x, y, dur) { R.crowd.react(level, x, y, holeNow(), dur); crowd.react(level); }
function crowdReaction(a) {
  const h = S.hole; if (!h || !a.path?.length) return;
  const st = { x: a.path[0][0], y: a.path[0][1] }, end = a.pos, pin = h.pin;
  const dPin = Math.hypot(end.x - pin.x, end.y - pin.y), fromPin = Math.hypot(st.x - pin.x, st.y - pin.y);
  const onGreen = SURF[surfaceAt(h, end.x, end.y)]?.green, putt = a.club === 'putter';
  if (a.result === 'holed') {
    const big = a.strokes === 1 || fromPin > 8 || !SURF[surfaceAt(h, st.x, st.y)]?.green; // ace, long putt, chip-in / hole-out
    const good = a.label && /Birdie|Eagle|Albatross|Condor|Unreal/.test(a.label);
    return cheer(big ? 3 : good ? 2 : 1, pin.x, pin.y, a.strokes === 1 ? 6 : undefined);
  }
  if (a.result === 'water' || a.result === 'oob') { const l = a.landing || end; R.crowd.react(1, l.x, l.y, holeNow(), 1.2); crowd.groan(); return; }
  if (h.drive) { if ((a.yards || a.drive || 0) > 285 && !a.foul) cheer(2, end.x, end.y); else if (a.meter?.perfect) cheer(1, st.x, st.y); return; }
  if (putt) { if (dPin < 0.7 && fromPin > 3) { crowd.ooh(); R.crowd.react(1, pin.x, pin.y, holeNow(), 1.4); } return; } // lipped out / so close
  if (onGreen && dPin < 3) return cheer(3, end.x, end.y);        // stuck it to tap-in range
  if (onGreen && dPin < 8 || a.events?.some((e) => e.green === 'spinback')) return cheer(2, end.x, end.y);
  if (onGreen) return cheer(1, end.x, end.y);                    // found the green: polite applause
  if (a.tee && a.meter?.perfect && (a.drive || 0) > 250) return cheer(1, st.x, st.y);
}
function isCupCtp() { const f = S.room?.cup?.round && CUP_FORMATS[S.room.cup.round.format]; return !!(f?.ctp && S.hole?.ctp); }
function renderCtpLive() {
  let box = $('#ctp-live');
  if (!isCupCtp() || S.screen !== 'game') { box?.remove(); return; }
  if (!box) { box = el('div', 'ctp-live'); box.id = 'ctp-live'; $('#screen-game').appendChild(box); }
  const c = S.room.cup, finale = c.rounds && c.round && c.round.idx === c.rounds.length - 1;
  const ps = (S.room.players || []).filter((p) => p.team && !p.spectator);
  const fmt = (d) => (d === undefined ? '…' : d === null ? 'no score' : d === 0 ? 'ACE!' : d < 10 ? `${Math.round(d * 3)} ft` : `${d} yd`);
  const val = (p) => { const d = S.ctpBoard.get(p.id); return d === undefined ? 1e9 - 1 : d === null ? 1e9 : d; };
  const sorted = [...ps].sort((a, b) => val(a) - val(b));
  const best = sorted.find((p) => S.ctpBoard.get(p.id) !== undefined && S.ctpBoard.get(p.id) !== null);
  const teamBest = (t) => { const v = ps.filter((p) => p.team === t).map((p) => S.ctpBoard.get(p.id)).filter((d) => d !== undefined && d !== null); return v.length ? Math.min(...v) : undefined; };
  const pts = c.points || { R: 0, B: 0 };
  box.innerHTML = `<h4>${finale ? '🏆 FINAL EVENT · CLOSEST TO THE PIN' : '📍 CLOSEST TO THE PIN'}</h4>` +
    sorted.map((p) => `<div class="cl-row ${p.team}${best && best.id === p.id ? ' best' : ''}"><span>${best && best.id === p.id ? '🎯 ' : ''}${esc(p.name)}</span><b>${fmt(S.ctpBoard.get(p.id))}</b></div>`).join('') +
    `<div class="cl-team"><span class="r">${esc(tShort('R'))} ${fmt(teamBest('R'))}</span><span class="b">${esc(tShort('B'))} ${fmt(teamBest('B'))}</span></div>` +
    `<div class="cl-team" style="font-size:11px;opacity:.85"><span class="r">Cup ${fmtPts(pts.R)}</span><span>–</span><span class="b">${fmtPts(pts.B)}</span></div>`;
}
function shotFeedback(a) {
  const surf = a.lie;
  const s = SURF[surf];
  let msg = null, kind = 'info';
  if (a.meter) {
    const fl = a.meter.flags || [], curve = a.meter.hook ? 'hooked left 🪝' : 'sliced right 🍌';
    const t = a.meter.pp ? ['✨✨ PERFECT PERFECT!', 'good'] : {
      perfect: ['✨ PERFECT!', 'good'], great: ['GREAT STRIKE', 'good'], good: [fl.includes('overswing') ? 'GOOD · slight overswing' : 'GOOD', 'info'],
      early: ['EARLY — came up short', 'info'], late: [`OVERSWING! Lost accuracy — ${curve}`, 'bad'],
      poor: [fl.includes('overswing') ? `OVERSWING! Poor contact — ${curve}` : 'POOR CONTACT — well short', 'bad'],
      controlled: ['Controlled — came up a bit short', 'info'], overswing: [`OVERSWING! ${curve}`, 'bad'],
    }[a.meter.grade];
    const dt = { pure: 'pure line', center: 'on line', 'slight-left': 'a touch left', 'slight-right': 'a touch right', 'far-left': 'pulled left', 'far-right': 'pushed right' }[a.meter.dir];
    const shp = a.meter.shape && a.meter.shape !== 'straight' ? ` · ${a.meter.shape.toUpperCase()}` : '';
    if (t) toast(`${t[0]}${shp} · POWER ${a.meter.power}%${dt ? ` · ${dt}` : ''}`, t[1], 1900);
    if (a.from && ['heavy', 'deep', 'plugged', 'pot', 'fwbunker'].includes(a.from.key) && a.pid === S.me?.id) setTimeout(() => toast(`From the ${a.from.name.toLowerCase()} — it cost you`, 'info', 1500), 900);
  }
  if (a.club !== 'putter' && a.power < 0.08) { msg = 'Whiff?! 😂'; kind = 'bad'; }
  else if (a.drive) { msg = `${a.drive} yd drive${a.drive > 290 ? '! 💥' : ''}`; kind = a.drive > 270 ? 'good' : 'info'; }
  if (a.events.some((e) => e.type === 'tree')) { msg = 'BONK! Timber! 🌳'; kind = 'bad'; }
  else if (a.events.some((e) => e.type === 'mover' && (e.kind === 'drone'))) { msg = 'You hit a ' + (a.events.find((e) => e.type === 'mover').kind) + '! 🛸'; kind = 'bad'; }
  else if (a.events.some((e) => e.type === 'lip')) { msg = 'Lipped out! 😩'; kind = 'bad'; }
  else if (a.plugged) { msg = (msg ? msg + ' · ' : '') + 'Plugged! Fried egg in the bunker 🍳'; kind = 'bad'; }
  else if (surf === 'sand') { msg = (msg ? msg + ' · ' : '') + 'Bunkered 🏖️'; kind = 'bad'; }
  else if (s?.green && a.club !== 'putter') { const d = Math.hypot(S.hole.pin.x - a.pos.x, S.hole.pin.y - a.pos.y); msg = d < 3 ? `Stuck it! ${Math.round(d * 3)} ft 🎯` : 'On the green! ⛳'; kind = 'good'; }
  else if (!msg && !a.meter && a.club !== 'putter' && Math.abs(a.errDeg) < 0.25 && a.power > 0.6) { msg = 'Pure strike! ✨'; kind = 'good'; }
  else if (!msg && !a.meter && Math.abs(a.errDeg) > 2.2) { msg = a.errDeg > 0 ? 'Sliced it… 🍌' : 'Hooked it… 🪝'; kind = 'bad'; }
  else if (!msg && surf === 'rough') msg = 'In the rough 🌾';
  else if (!msg && surf === 'deep') { msg = 'Buried in deep rough 😬'; kind = 'bad'; }
  if (msg) toast(msg, kind);
}
function fireEvent(ball, a, e) {
  const mine = a.pid === S.me?.id;
  const loud = mine || S.watch === a.pid;
  switch (e.type) {
    case 'land':
      if (e.surf === 'sand' || e.surf === 'beach' || e.surf === 'waste') R.burst(e.x, e.y, 'sand'); else R.burst(e.x, e.y, 'grass');
      if (loud) sfx.land(e.surf);
      if (e.green) {
        const L = { spinback: ['SPUN BACK! ↩', '#7df9ff', 18], bite: ['BIT INTO THE GREEN!', '#7ef0a8', 16], hold: ['STUCK IT!', '#7ef0a8', 17], check: ['CHECKED UP!', '#7ef0a8', 16], hop: ['HOP & RELEASE', '#ffe68a', 15], release: ['RELEASING…', '#ffd32a', 16], kick: [e.side > 0 ? 'KICKED RIGHT ↘' : 'KICKED LEFT ↙', '#8fd3ff', 15] }[e.green];
        if (L) R.floatText(e.x, e.y, L[0], L[1], L[2]);
        if (e.green === 'spinback' && mine) toast('↩ Backspin! It zipped back', 'good', 1600);
      }
      break;
    case 'green':
      if (e.green === 'through') R.floatText(e.x, e.y, 'RAN THROUGH THE GREEN!', '#ff9f43', 15);
      break;
    case 'splash': R.burst(e.x, e.y, 'splash'); if (loud) sfx.splash(); R.shake = mine ? 4 : 0; break;
    case 'oob': R.burst(e.x, e.y, 'poof'); if (loud) sfx.fall(); ball.scale = 0.6; break;
    case 'tree': R.burst(e.x, e.y, 'leaves'); R.shakeTree(e.x, e.y); if (loud) sfx.bonk(); R.floatText(e.x, e.y, 'BONK!', '#ffd32a', 20); if (!mine) feed(funny('tree', player(a.pid)?.name || '?')); break;
    case 'wall': case 'box': R.burst(e.x, e.y, 'spark'); if (loud) sfx.wall(); break;
    case 'bumper': R.burst(e.x, e.y, 'sparkle'); if (loud) sfx.boing(); break;
    case 'mover': R.burst(e.x, e.y, 'spark'); if (loud) sfx.bonk(); if (e.kind === 'drone') { R.floatText(e.x, e.y, 'CLANG!', '#7df9ff', 20); if (!mine) feed(funny('drone', player(a.pid)?.name || '?')); } break;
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
  if (S.camMode === 'free') return; // the player zoomed/panned by hand
  if (S.camMode === 'green' && !h.drive && !h.mini) { // ZOOM TO GREEN: the putting surface, pin, bunkers & hazards around it
    const g = h.greenShape || h.relief || { x: h.pin.x, y: h.pin.y, rx: 15, ry: 15 };
    const m = Math.max(g.rx, g.ry) + 13; // close enough to read the contours, with the bunkers & hazards around it
    measureHud();
    R.fit(g.x - m, g.y - m, g.x + m, g.y + m, 0.03, 40, 0.4); if (snap) R.snap(); return;
  }
  if (S.camMode === 'overview' || h.mini || !b || !p?.ball || p.ball.done || performance.now() < S.introUntil) { R.fitHole(); if (snap) R.snap(); return; }
  const surf = surfaceAt(h, b.x, b.y);
  const dist = Math.hypot(h.pin.x - b.x, h.pin.y - b.y);
  const reach = h.drive ? 330 : clubReach(S.club, surf) * (S.club === 'putter' ? 1 : 1.15);
  const ang = S.aimAngle ?? Math.atan2(h.pin.y - b.y, h.pin.x - b.x);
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
// ---- green reading (conditions chip, zoom, read panel) ----
function toggleGreenZoom(force) {
  const h = S.hole;
  if (!h || h.drive || h.mini || S.screen !== 'game') return;
  if (force === undefined && S.camMode === 'free') { S.camMode = 'auto'; R.greenRead = false; frameCamera(); renderGreenUi(); return; } // reset a hand zoom
  const on = force ?? S.camMode !== 'green';
  S.camMode = on ? 'green' : 'auto';
  R.greenRead = on;
  frameCamera();
  renderGreenUi();
  if (on && window.innerWidth >= 700) zoomHint('🔍 Reading the green — slopes, highs & lows. Tap 🔍 to zoom back out.');
  setTimeout(() => { if (S.camMode === 'green') frameCamera(); }, 60); // re-fit once the panels have resized
}
let zoomHintT = null;
function zoomHint(t) { const z = $('#zoomhint'); z.textContent = t; z.classList.remove('hidden'); clearTimeout(zoomHintT); zoomHintT = setTimeout(() => z.classList.add('hidden'), 2600); }
function renderGreenInfo() {
  const h = S.hole, box = $('#greeninfo');
  const show = !!(h && h.cond && !h.mini && !h.drive);
  box.classList.toggle('hidden', !show); if (!show) return;
  const w = greenWords(h.cond);
  $('#gi-speed').textContent = w.speed.toUpperCase();
  $('#gi-sub').textContent = `${w.firm === 'Medium-firm' ? 'Med-firm' : w.firm} · ${w.moist}`;
  box.className = `greeninfo s-${w.speed.toLowerCase()}${S.camMode === 'green' ? ' on' : ''}`;
}
// slope at a spot, described from where my ball is (putting-style: away = downhill to the hole)
function readSlope(h, x, y) {
  const sl = slopeAt(h, x, y), m = Math.hypot(sl.sx, sl.sy);
  const b = myBall() || h.tee, ux0 = x - b.x, uy0 = y - b.y, ul = Math.hypot(ux0, uy0) || 1, ux = ux0 / ul, uy = uy0 / ul;
  const along = (sl.sx * ux + sl.sy * uy) / (m || 1), cross = (sl.sx * -uy + sl.sy * ux) / (m || 1);
  const pct = Math.round(m * 14) / 10;
  if (m < 0.3) return { pct, text: 'basically flat' };
  const fb = along > 0.35 ? 'away from you (downhill to the hole)' : along < -0.35 ? 'toward you (uphill to the hole)' : '';
  const lr = cross > 0.35 ? 'breaks left-to-right' : cross < -0.35 ? 'breaks right-to-left' : '';
  return { pct, text: [fb ? `falls ${fb}` : '', lr].filter(Boolean).join(', ') };
}
function renderGreenRead() {
  const h = S.hole, box = $('#greenread');
  const on = S.camMode === 'green' && h && !h.drive && !h.mini;
  box.classList.toggle('hidden', !on); if (!on) return;
  const c = h.cond, w = c ? greenWords(c) : null, pin = readSlope(h, h.pin.x, h.pin.y);
  const tilt = h.relief ? Math.hypot(h.relief.t[0], h.relief.t[1]) : 0;
  const tiers = h.relief ? h.relief.f.filter((f) => f[0] === 't').length : 0, ridges = h.relief ? h.relief.f.filter((f) => f[0] === 'r').length : 0;
  box.innerHTML = `<h4>🔍 GREEN READ <button id="gr-close">Zoom out</button></h4>
    ${w ? `<div class="gr-row"><span class="gr-chip">⚡ Stimp ${c.stimp} · ${w.speed}</span><span class="gr-chip">🪨 ${w.firm}</span><span class="gr-chip">💧 ${w.moist}</span></div>` : ''}
    <div>At the pin: <span class="gr-break">${pin.pct}% slope, ${esc(pin.text)}</span></div>
    <div class="gr-shape">Shape: ${tiers ? `${tiers === 1 ? 'two tiers' : 'three tiers'}` : 'single level'}${ridges ? ' with a ridge' : ''}, ${tilt > 1.4 ? 'strong' : tilt > 0.8 ? 'moderate' : 'gentle'} overall tilt</div>
    <div class="gr-legend"><i>›</i> arrows point downhill (white gentle · <i style="color:#ffd32a">yellow</i> medium · <i style="color:#ff7b86">red</i> steep) · <i>▲</i> high <i>▼</i> low · dots = flat · lines = contours. ${w ? (c.firm >= 1.15 ? 'Firm: approaches bounce and release.' : c.firm < 0.85 ? 'Soft: approaches grab, and spin can pull them back.' : '') : ''}</div>`;
  $('#gr-close').onclick = () => toggleGreenZoom(false);
}
function renderGreenUi() {
  $('#swing').classList.toggle('compact', S.camMode === 'green'); // just the START SWING button while you read the green
  $('#btn-zoom').classList.toggle('on', S.camMode === 'green'); $('#btn-zoom').classList.toggle('hidden', !!(S.hole && (S.hole.drive || S.hole.mini))); renderGreenInfo(); renderGreenRead(); }
R.sky.onEvent = (type) => {
  if (S.screen !== 'game') return;
  if (type === 'whale') feed('🐋 Whale spotted off the cliffs!');
};

function cameraTick() {
  if (S.screen !== 'game' || !S.hole) return;
  if (S.camMode === 'overview' || S.camMode === 'green' || S.camMode === 'free' || S.hole.mini) return;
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
// INPUT — aim on the course, then SWING meter → LOCATION meter
// Aiming is private: nothing about it is ever sent to other players.
// =====================================================================
const swing = new SwingMeter($('#swing'), {
  sfx,
  onShape: () => { S.shapeV = (S.shapeV || 0) + 1; renderShotInfo(); },
  onStart: () => { setPreparing(true); $('#emote-pop').classList.add('hidden'); if (S.camMode === 'green') { $('#swing').classList.remove('compact'); setTimeout(() => frameCamera(), 50); } },
  onCancel: () => setPreparing(false),
  onShot: (r) => {
    S.mySwing = { at: performance.now(), club: S.club, angle: S.aimAngle, hand: S.hand, back: Math.min(1.1, Math.max(0.25, r.pos ?? 1)) };
    if (r.grade === 'perfect') { const b = myBall(); if (b) { R.burst(b.x, b.y, 'sparkle', '#ffd32a'); R.floatText(b.x, b.y, 'PERFECT!', '#ffd32a', 26); } R.shake = 4; }
    if (S.shownHint < 3) { S.shownHint++; store.set('bb-hint', S.shownHint); }
    shoot(r);
  },
});
function setPreparing(on) {
  if (S._prep === on) return;
  S._prep = on;
  socket.emit('aim', { on }); // content-free: other players only see "lining up…"
}
function aimKey() { const b = myBall(); return b ? `${b.id}:${b.x}:${b.y}` : null; }
function resetAim() {
  const b = myBall(); if (!b || !S.hole) return;
  S.aimAngle = S.hole.drive ? -Math.PI / 2 : Math.atan2(S.hole.pin.y - b.y, S.hole.pin.x - b.x);
  S.aimDist = S.hole.drive ? 1e4 : Math.hypot(S.hole.pin.x - b.x, S.hole.pin.y - b.y);
  S.aimFor = aimKey();
}
// distance a 100 % swing would carry along the current aim — lie & slope included, in STILL AIR:
// judging the wind is the golfer's job (the HUD shows its speed, direction and gusts)
function fullDist() {
  const b = myBall(); if (!b || !S.hole) return 1;
  const L = predictLanding(S.hole, { x: b.x, y: b.y }, S.club, S.aimAngle ?? 0, 1, { t0: holeNow(), isTee: me()?.ball?.strokes === 0, plugged: !!me()?.ball?.plugged, powerMult: 1, calm: true, shape: S.club === 'putter' ? 'straight' : swing.shape, hand: S.hand, traj: trajNow() });
  return Math.max(1, Math.hypot(L.x - b.x, L.y - b.y));
}
// power needed to reach the spot you aimed at → where the PERFECT zone sits on the meter
function targetPower() {
  const b = myBall();
  if (b && S.club === 'putter' && S.aimDist !== undefined) return Math.max(0.01, Math.min(1, puttPowerFor(S.hole, { x: b.x, y: b.y }, S.aimAngle ?? 0, Math.min(S.aimDist, fullDist()))));
  return Math.max(0.05, Math.min(1, (S.aimDist ?? 1e4) / fullDist()));
}
function aimAt(e) {
  const b = myBall(); if (!b) return;
  const w = R.toWorld(e.clientX, e.clientY);
  if (Math.hypot(w.x - b.x, w.y - b.y) * R.cam.s < 18) return; // too close to the ball to read a direction
  aimAtWorld(w);
}
function aimAtWorld(w) {
  const b = myBall(); if (!b) return;
  const dx = w.x - b.x, dy = w.y - b.y;
  S.aimAngle = Math.atan2(dy, dx);
  S.aimDist = Math.hypot(dx, dy);
  S.aimFor = aimKey();
  renderShotInfo(); renderClubs();
  frameCameraSoon();
}
let frameT = null;
function frameCameraSoon() { clearTimeout(frameT); frameT = setTimeout(() => { if (!swing.busy) frameCamera(); }, 500); }
// ---- camera zoom: pinch (touch) and mouse wheel. Purely local — nothing about it is sent anywhere.
const touches = new Map();
function zoomAt(sx, sy, f) {
  const T = R.target, wx = (sx - R.w / 2) / T.s + T.x, wy = (sy - R.h / 2) / T.s + T.y;
  T.s = Math.max(0.25, Math.min(40, T.s * f));
  T.x = wx - (sx - R.w / 2) / T.s; T.y = wy - (sy - R.h / 2) / T.s;
  if (S.camMode !== 'green' && S.camMode !== 'free') { S.camMode = 'free'; R.greenRead = false; renderGreenUi(); zoomHint('Pinch / scroll to zoom · tap 🔍 to reset the view'); }
}
function pinchInfo() { const p = [...touches.values()].slice(0, 2); return { d: Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y), x: (p[0].x + p[1].x) / 2, y: (p[0].y + p[1].y) / 2 }; }
canvas.addEventListener('wheel', (e) => { if (S.screen !== 'game' || !S.hole) return; e.preventDefault(); zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * 0.0015)); }, { passive: false });
canvas.addEventListener('pointerdown', (e) => {
  unlockAudio();
  $('#emote-pop').classList.add('hidden');
  if (e.pointerType === 'touch') touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (touches.size >= 2) { // second finger: this is a pinch, not an aim — put the aim back how it was
    if (S.aimBefore) { S.aimAngle = S.aimBefore.a; S.aimDist = S.aimBefore.d; S.aimFor = S.aimBefore.f; }
    S.aiming = null; const pi = pinchInfo(); S.pinch = { ...pi, s0: R.target.s }; return;
  }
  if (!canShoot() || swing.busy || swing.state === 'sent') return;
  try { canvas.setPointerCapture(e.pointerId); } catch {}
  S.aimBefore = { a: S.aimAngle, d: S.aimDist, f: S.aimFor };
  S.aiming = e.pointerId;
  aimAt(e);
  setPreparing(true);
});
canvas.addEventListener('pointermove', (e) => {
  if (touches.has(e.pointerId)) touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (S.pinch && touches.size >= 2) {
    const pi = pinchInfo(), f = pi.d / Math.max(10, S.pinch.d);
    zoomAt(pi.x, pi.y, (S.pinch.s0 * f) / R.target.s);
    R.target.x -= (pi.x - S.pinch.x) / R.target.s; R.target.y -= (pi.y - S.pinch.y) / R.target.s; S.pinch.x = pi.x; S.pinch.y = pi.y;
    return;
  }
  if (S.aiming === e.pointerId && canShoot() && !swing.busy) aimAt(e);
});
const endTouch = (e) => { touches.delete(e.pointerId); if (touches.size < 2) S.pinch = null; if (S.aiming === e.pointerId) S.aiming = null; };
canvas.addEventListener('pointerup', endTouch);
canvas.addEventListener('pointercancel', endTouch);
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
window.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT') return;
  if (S.screen !== 'game') return;
  const list = availableClubs();
  const n = Number(e.key);
  if (n >= 1 && n <= list.length && !swing.busy) { selectClub(list[n - 1]); }
  if (e.key === ' ' || e.key === 'Enter') {
    e.preventDefault();
    if (e.repeat) return;
    if (swing.visible && swing.state !== 'sent') { unlockAudio(); swing.press(e.timeStamp || performance.now()); }
    else if (e.key === ' ') $('#btn-view').click();
  }
  if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && canShoot() && !swing.busy && S.aimAngle !== undefined) {
    e.preventDefault();
    S.aimAngle += (e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 5 : 0.7) * Math.PI / 180;
    setPreparing(true); frameCameraSoon();
  }
  if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && canShoot() && !swing.busy && S.aimAngle !== undefined) {
    e.preventDefault();
    const fd = fullDist();
    S.aimDist = Math.max(1, Math.min(fd, Math.min(S.aimDist ?? fd, fd) + (e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 10 : S.club === 'putter' ? 0.5 : 2)));
    setPreparing(true);
  }
  if (e.key === 'v' || e.key === 'V') $('#btn-view').click();
  if (e.key === 'z' || e.key === 'Z') toggleGreenZoom();
  if (e.key === 'Escape') { swing.cancel(); closeChat(); }
});
async function shoot(r) {
  S.shotPending = true;
  if (S.camMode === 'green' || S.camMode === 'free') { S.camMode = 'auto'; R.greenRead = false; renderGreenUi(); }
  const angle = S.aimAngle ?? 0;
  const res = await emit('shot', { club: S.club, angle, power: Math.max(0.02, Math.min(1, r.pos)), shape: r.shape || 'straight', hand: S.hand, traj: trajNow(), swing: { pos: r.pos, target: r.target, dir: r.dir, aimDir: r.aimDir } });
  if (!res.ok) { S.shotPending = false; toast(res.error, 'info'); swing.hide(); }
  setPreparing(false);
}
// show / hide the meters as your turn comes and goes
function updateSwing() {
  const can = canShoot();
  if (can) {
    if (aimKey() !== S.aimFor) resetAim();
    if (!swing.visible || (swing.state === 'sent' && !S.shotPending)) {
      if (swing.state === 'sent' && !S.shotPending) { /* waiting for ball to start moving */ }
      else {
        const b = myBall();
        swing.show({ club: S.club, lie: b ? surfaceAt(S.hole, b.x, b.y) : 'tee', laser: false, firstTime: S.shownHint < 2, hand: S.hand });
        measureHud(); frameCamera();
      }
    }
  } else if (swing.visible && swing.state !== 'sent') {
    swing.hide(); setPreparing(false); measureHud();
  }
}
function selectClub(id) { if (swing.busy) return; S.club = id; S.clubManual = id !== S.recClub; sfx.click(); renderClubs(); renderShotInfo(); swing.updateClub(id); frameCamera(); render3DControls(); }

// =====================================================================
// HUD
// =====================================================================
function renderHud() {
  if (!S.hole || !S.room) return;
  const h = S.hole, mode = S.room.settings.mode;
  $('#screen-game').classList.toggle('cup-on', !!S.room.cup);
  renderCupBar();
  const mb = myBall(), key = mb ? `${mb.id}:${mb.x}:${mb.y}` : null;
  if (key !== S._lastBallKey) { const first = !S._lastBallKey; S._lastBallKey = key; if (!S.clubManual) recommendClub(); if (mb && !mb.anim && !first) frameCamera(); }
  $('#hp-num').textContent = h.drive || mode === 'ctp' ? `R${h.num}` : S.holeIdx + 1;
  $('#hp-num').style.fontSize = h.drive || mode === 'ctp' ? '15px' : '20px';
  $('#hp-name').textContent = h.drive ? 'Longest Drive' : mode === 'ctp' ? `Closest to the Pin` : h.name;
  $('#hp-meta').textContent = h.drive ? `Round ${h.num} of ${S.holeCount}` : mode === 'ctp' ? `Round ${h.num}/${S.holeCount} · ${Math.round(Math.hypot(h.pin.x - h.tee.x, h.pin.y - h.tee.y))} yd` : `Par ${h.par} · ${h.yards} yd · ${S.holeIdx + 1}/${S.holeCount}`;
  const cr = S.room.cup?.round;
  if (cr) {
    const f = CUP_FORMATS[cr.format];
    $('#hp-num').textContent = `R${cr.idx + 1}`; $('#hp-num').style.fontSize = '15px';
    $('#hp-name').textContent = `${f.icon} ${f.name}`;
    $('#hp-meta').textContent = (f.ctp || f.drive ? `Attempt ${S.holeIdx + 1}/${S.holeCount}` : `Hole ${S.holeIdx + 1}/${S.holeCount} · Par ${h.par} · ${h.yards} yd`) + ` · ${COURSES[cr.course]?.name || ''}`;
  }
  renderWind();
  renderBoard(); renderClubs(); renderShotInfo(); measureHud();
  const p = me();
  renderGreenInfo();
  const spect = $('#spectate');
  const playing = S.room.players.filter((q) => q.connected && q.ball && !q.ball.done).length;
  if (p?.ball?.done && !p.ball.sitout && S.room.phase === 'playing') { spect.textContent = playing ? `✅ Done! Watching ${playing} friend${playing > 1 ? 's' : ''}…` : '✅ Everyone is done!'; spect.classList.remove('hidden'); }
  else spect.classList.add('hidden');
}
// ---- live wind (same deterministic gust pattern the server uses → identical for every player) ----
const holeNow = () => (S.holeStart ? Math.max(0, (serverNow() - S.holeStart) / 1000) : 0);
function renderWind() {
  const h = S.hole; if (!h) return;
  const box = $('#wind');
  box.classList.toggle('hidden', !!h.mini);
  if (h.mini) return;
  const w = windAt(h, holeNow()), ws = Math.round(w.mph);
  const base = Math.hypot(h.wind?.x || 0, h.wind?.y || 0);
  const lv = windLevel(w.mph), peak = Math.round(windPeak(h));
  $('#wind-arrow').style.transform = `rotate(${Math.atan2(w.y, w.x)}rad)`;
  $('#wind-mph').textContent = `${ws} mph`;
  $('#wind-lvl').textContent = lv.label.toUpperCase() + (peak > base + 1.5 ? ` · G${peak}` : '');
  box.className = `wind w-${lv.key}${w.mph > base * 1.15 + 1 ? ' gusting' : ''}`;
  box.title = `Wind ${ws} mph (${lv.label})${peak > base + 1.5 ? `, gusting to ${peak}` : ''} — it pushes the ball while it flies`;
}
function renderClubs() {
  const wrap = $('#clubs'); wrap.innerHTML = '';
  const p = me();
  const show = p?.ball && !p.ball.done && !p.ball.sitout && !(p.ball.shared && p.ball.turn !== p.id) && !p.ball.pending && S.room.phase === 'playing';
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
  if (S.room?.cup && p) {
    let msg = null;
    if (p.spectator) msg = '👀 Watching the Cup';
    else if (p.ball?.sitout) msg = p.ball.out ? '🥊 Knocked out this hole — cheer on your team!' : '✅ Your match is decided — enjoy the show';
    else if (p.ball?.shared && !p.ball.done && p.ball.turn !== p.id) msg = `🔁 ${player(p.ball.turn)?.name || 'Partner'}'s shot — your turn is next`;
    else if (p.ball?.pending) { const mates = (myUnit()?.members || []).filter((x) => x !== p.id).map((x) => player(x)?.name).filter(Boolean); msg = myUnit()?.choosing ? '🎯 Pick your team’s shot!' : `⏳ Waiting for ${mates.join(' & ') || 'your teammate'} to hit`; }
    if (msg) { const e = el('span', 'cup-msg', msg); wrap.appendChild(e); return; }
    if (p.ball?.shared && !p.ball.done) wrap.appendChild(el('span', 'cup-msg mine', '🔁 Your shot!'));
  }
  if (!p?.ball || !b || p.ball.done) return;
  const surf = surfaceAt(S.hole, b.x, b.y);
  const d = Math.round(Math.hypot(S.hole.pin.x - b.x, S.hole.pin.y - b.y));
  const mode = S.room.settings.mode;
  const items = [];
  if (!S.hole.drive && mode !== 'ctp') items.push(`Stroke ${p.ball.strokes + 1}`);
  if (!S.hole.drive) items.push(d < 30 && SURF[surf]?.green ? `📍 ${Math.round(d * 3)} ft` : `📍 ${d} yd`);
  if (use3D() && S.aimDist !== undefined && !S.hole.drive) items.push(`🎯 ${S.club === 'putter' && S.aimDist < 30 ? `${Math.round(Math.min(S.aimDist, fullDist()) * 3)} ft` : `${Math.round(Math.min(S.aimDist, fullDist()))} yd`} to target`);
  if (use3D() && S.hole.elev && p.ball.strokes === 0) items.push(`⛰️ Tee ${S.hole.elev} yd above the landing area`);
  if (trajNow() !== 'normal') items.push(trajNow() === 'high' ? '⤴️ High flight' : '⤵️ Low flight');
  for (const t of items) wrap.appendChild(el('span', '', t));
  // the lie: what the ball is sitting in and what that does to this club
  const L = myLie();
  if (L && !S.hole.mini) {
    const fx = lieEffect(L, S.club), pctL = Math.round((1 - fx.dist) * 100);
    const bad = ['heavy', 'deep', 'plugged', 'pot', 'sand', 'fwbunker'].includes(L.key), mid = L.key === 'light' || pctL > 0;
    const lie = el('span', `lie ${bad ? 'bad' : mid ? 'mid' : 'ok'}`, `🏌️ ${L.name}${S.club !== 'putter' && pctL > 1 ? ` · −${pctL}% with ${CLUBS[S.club].short}` : ''}`);
    lie.title = 'Lie: rough depth, bunker type, plugged balls and the slope under your feet all change distance, spin and accuracy';
    wrap.appendChild(lie);
    if (S.club !== 'putter' && L.notes.length) wrap.appendChild(el('span', 'lie-note', `⛰️ ${L.notes.join(' · ')}${L.side > 0.22 ? ' → pushes right' : L.side < -0.22 ? ' → pulls left' : ''}`));
  }
  // wind relative to this shot (no yardage: judging it is part of the game)
  if (!S.hole.mini && S.club !== 'putter' && S.aimAngle !== undefined) {
    const w = windAt(S.hole, holeNow());
    if (w.mph >= 3) {
      const ux = Math.cos(S.aimAngle), uy = Math.sin(S.aimAngle), along = (w.x * ux + w.y * uy) / w.mph, cross = (w.x * -uy + w.y * ux) / w.mph;
      const ad = along > 0.45 ? 'helping' : along < -0.45 ? 'into you' : '';
      const cd = cross > 0.45 ? 'pushing right' : cross < -0.45 ? 'pushing left' : '';
      wrap.appendChild(el('span', '', `🌬️ ${Math.round(w.mph)} mph ${[ad, cd].filter(Boolean).join(', ') || 'across'}`));
    }
  }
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
  // the on-course scoreboards show the room's real standings
  R.crowd.boardData = st.cup ? [{ n: tShort('R'), v: fmtPts(st.cup.points?.R ?? 0) }, { n: tShort('B'), v: fmtPts(st.cup.points?.B ?? 0) }]
    : (st.standings || []).slice(0, 4).map((s) => { const p = player(s.pid); return p ? { n: p.name, v: scoreText(p, st.settings.mode) } : null; }).filter(Boolean);
  if (st.cup) return renderCupBoard();
  const board = $('#board'); board.innerHTML = '';
  board.classList.toggle('collapsed', S.boardCollapsed);
  const head = el('div', 'board-head');
  const mode = st.settings.mode;
  head.append(el('span', '', mode === 'battle' || mode === 'ctp' ? 'PTS' : mode === 'longest' ? 'BEST' : 'LEADERBOARD'), el('span', '', S.boardCollapsed ? '▼' : '▲'));
  head.onclick = () => { S.boardCollapsed = !S.boardCollapsed; renderBoard(); };
  board.appendChild(head);
  board.classList.toggle('many', st.standings.length > 10); // big rooms: compact rows, scroll, your row stays pinned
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
  const card = el('div', 'ov-card' + (d.results.length > 10 ? ' many' : ''));
  const h = S.hole;
  card.append(el('div', 'ov-title', h.drive ? `Round ${h.num} results` : mode === 'ctp' ? `Round ${h.num} results` : `Hole ${d.holeIdx + 1} complete`));
  card.append(el('div', 'ov-sub', d.last ? 'Final results coming up…' : `Next ${h.drive || mode === 'ctp' ? 'round' : 'hole'} in a few seconds`));
  const resBy = new Map(d.results.map((r) => [r.pid, r]));
  const list = el('div', 'res-list'); card.append(list);
  d.standings.forEach((s, i) => {
    const p = player(s.pid); if (!p) return;
    const r = resBy.get(s.pid) || {};
    const row = el('div', 'res-row' + (s.pid === S.me?.id ? ' me' : ''));
    row.style.animationDelay = `${Math.min(i, 12) * 0.05}s`;
    row.append(el('span', 'rk', s.rank === 1 ? '🥇' : s.rank === 2 ? '🥈' : s.rank === 3 ? '🥉' : s.rank), avatarCanvas(p.avatar, 36), el('span', 'nm', p.name));
    let lab = r.label || '';
    if (mode === 'battle' && r.pts !== undefined) lab = `${r.label} · +${r.pts}`;
    if (mode === 'ctp' && r.pts !== undefined) lab = `${r.dist === null ? 'No score' : r.dist === 0 ? 'ACE!' : r.dist < 10 ? Math.round(r.dist * 3) + ' ft' : r.dist + ' yd'} · +${r.pts}`;
    const labEl = el('span', 'lab ' + labelClass(r.label), lab);
    const tot = mode === 'classic' || mode === 'mini' ? fmtToPar(s.toPar) : mode === 'longest' ? `${s.best}y` : `${s.points}`;
    row.append(labEl, el('span', 'tot', tot));
    list.append(row);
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
  const card = el('div', 'ov-card' + (res.standings.length > 10 ? ' many' : ''));
  const winner = res.standings[0];
  const tied = res.standings.filter((s) => s.rank === 1);
  card.append(el('div', 'ov-title', tied.length > 3 ? `🤝 It's a ${tied.length}-way tie!` : tied.length > 1 ? `🤝 It's a tie! ${tied.map((s) => s.name).join(' & ')}` : winner?.pid === S.me?.id ? '🏆 YOU WIN! 🏆' : `🏆 ${winner?.name || ''} wins!`));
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
  const flist = el('div', 'res-list'); card.append(flist);
  res.standings.slice(3).forEach((s) => {
    const p = res.players.find((x) => x.id === s.pid);
    const row = el('div', 'res-row' + (s.pid === S.me?.id ? ' me' : ''));
    row.append(el('span', 'rk', s.rank), avatarCanvas(p.avatar, 32), el('span', 'nm', p.name), el('span', 'tot', finalScore(s, mode)));
    flist.append(row);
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
  // silently rejoin after a refresh / network blip — straight away, then sync the clock
  const sess = store.get('bb-session', null);
  if (sess && Date.now() - sess.t < 12 * 3600_000 && (!S.invite || S.invite === sess.code)) {
    let ok = await joinRoom(sess.code, sess.token);
    if (!ok) { await new Promise((r) => setTimeout(r, 1200)); ok = await joinRoom(sess.code, sess.token); }
    if (!ok) store.del('bb-session');
  }
  await syncClock();
});
socket.on('disconnect', () => { if (S.room) $('#conn').classList.remove('hidden'); });
socket.on('state', (st) => {
  const prev = S.room;
  S.room = st;
  // keep balls in sync with server state
  if (S.hole && (st.phase === 'playing' || st.phase === 'holeEnd')) for (const p of st.players) if (p.ball) ensureBall(p.ball.id || p.id, p.ball);
  if (st.settings?.view === '3d') ensure3D();
  if (S.screen === 'lobby') renderLobby();
  if (S.screen === 'game') {
    renderHud();

  }
  if (st.phase === 'lobby' && S.screen === 'game') { show('lobby'); renderLobby(); $('#final').classList.add('hidden'); $('#cupov').classList.add('hidden'); }
  if (st.phase === 'draft' && st.cup?.draft) { if (S.screen !== 'game') { show('game'); S.hole = null; $('#screen-game').classList.add('nohole'); } renderDraft(); }
  else if (prev?.phase === 'draft' && st.phase !== 'draft') stopDraftClock();
  if (st.cup && S.screen === 'game' && st.phase !== 'draft') { renderCupBar(); if (S.choose && !st.cup.units?.some((u) => u.id === S.choose.unitId && u.choosing)) hideChoose(); }
});
socket.on('game:start', () => { $('#final').classList.add('hidden'); closeChat(); });
socket.on('hole:start', (h) => { show('game'); startHoleClient(h); });
socket.on('hole:deadline', (d) => { S.deadline = d.deadline; toast(`⏱️ ${d.by} holed out — 25 seconds left!`, 'info', 3000); });
socket.on('shot', onShot);
socket.on('aim', (a) => { if (a.preparing) S.preparing.set(a.pid, performance.now()); else S.preparing.delete(a.pid); });
socket.on('hole:end', (d) => {
  S.room.phase = 'holeEnd';
  hideChoose();
  if (d.cup) { if (S.hole) cheer(2, S.hole.pin.x, S.hole.pin.y); setTimeout(() => showCupHoleEnd(d), 600); return; } // a match point decided
  setTimeout(() => { if (S.room?.phase === 'holeEnd' || S.room?.phase === 'finished') showHoleEnd(d); }, 600);
  if (d.last) return;
});
socket.on('game:end', (res) => { if (S.hole) cheer(3, S.hole.pin.x, S.hole.pin.y, 7); setTimeout(() => (res.cup ? showCupFinal(res) : showFinal(res)), res.cup ? 300 : 1200); }); // the winner: standing ovation
socket.on('cup:draft', (e) => onDraftEvent(e));
socket.on('cup:teams', (t) => { stopDraftClock(); show('game'); S.hole = null; $('#screen-game').classList.add('nohole'); showReveal(t); });
socket.on('cup:round', (r) => { show('game'); S.hole = null; $('#screen-game').classList.add('nohole'); renderCupBar(); showRoundIntro(r); });
socket.on('cup:roundEnd', (r) => { crowd.react(2); $('#screen-game').classList.add('nohole'); showRoundEnd(r); });
socket.on('cup:choose', (c) => { if (c.members.includes(S.me?.id)) { S.choose = c; renderChoose(); sfx.powerup(); } else { const n = c.members.map((x) => player(x)?.name).join(' & '); feed(`🎯 ${n} are picking their best shot…`); } });
socket.on('cup:picked', (pk) => {
  for (const pid of pk.members) { const b = S.balls.get(pid); if (b && !b.anim) { b.x = pk.pos.x; b.y = pk.pos.y; b.hidden = false; R.burst(b.x, b.y, 'poof'); } }
  const who = player(pk.pid)?.name || 'a teammate';
  if (pk.members.includes(S.me?.id)) { hideChoose(); toast(pk.auto ? `🎯 Auto-picked ${who}'s shot` : `🎯 Playing ${who}'s shot`, 'info'); S.clubManual = false; recommendClub(); frameCamera(); }
  renderHud();
});
socket.on('cup:turn', (t) => { for (const q of S.room?.players || []) if (q.ball?.id === t.ballId) q.ball.turn = t.turn; if (t.turn === S.me?.id) { toast(t.reason === 'timeout' ? '⏱️ Partner ran out of time — your shot!' : '🔁 Your partner dropped — your shot!', 'info'); sfx.powerup(); } else if (t.from === S.me?.id) toast('⏱️ Too slow! Your partner takes this shot', 'bad'); renderHud(); });
socket.on('lobby', () => { $('#final').classList.add('hidden'); $('#cupov').classList.add('hidden'); S.hole = null; show('lobby'); renderLobby(); });
socket.on('chat', (m) => {
  S.chat.push(m); if (S.chat.length > 60) S.chat.shift();
  const list = $('#chat-list'); list.appendChild(chatEl(m)); list.scrollTop = list.scrollHeight;
  if (!$('#chat').classList.contains('open')) { S.unread++; updateUnread(); if (!m.sys && S.screen === 'game') feed(`💬 ${m.name}: ${m.text}`); }
  if (!m.sys) sfx.pop();
});
socket.on('emote', (e) => { S.emotes.push({ ...e, at: performance.now() }); if (S.emotes.length > 20) S.emotes.shift(); sfx.pop(); if (S.screen === 'lobby') { const p = player(e.pid); if (p) copied(`${p.name}: ${e.emoji}`); } });
socket.on('kicked', (k) => { store.del('bb-session'); S.room = null; show('home'); $('#home-err').textContent = k.reason || 'You left the room.'; history.replaceState(null, '', '/'); });

// =====================================================================
// MAIN LOOP
// =====================================================================
let last = performance.now();
function loop(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  const on3 = use3D() && S.screen === 'game' && !!S.hole;
  if (on3 !== S._on3) { S._on3 = on3; document.body.classList.toggle('view3d', on3); if (!on3) V3?.clearTags(); render3DControls(); }
  R.update(dt);
  if (S.screen === 'game' && S.hole) {
    const sNow = serverNow();
    updateBalls(sNow);
    cameraTick();
    const holeT = (sNow - S.holeStart) / 1000;
    const balls = [];
    const cupOn = !!S.room?.cup;
    for (const [key, b] of S.balls) {
      const owners = ballOwners(key); if (!owners.length) continue;
      const p = owners[0];
      const mine = owners.some((o) => o.id === S.me?.id);
      const color = cupOn && p.team ? TEAMS[p.team].color : p.avatar.color;
      const name = owners.length > 1 ? owners.map((o) => o.name).join(' & ') : p.name;
      const prep = !mine && owners.some((o) => now - (S.preparing.get(o.id) || -1e9) < 20000);
      balls.push({ id: key, pids: owners.map((o) => o.id), x: b.x, y: b.y, z: b.z || 0, color, name, me: mine, trail: b.trail, hidden: b.hidden, scale: b.scale, ready: mine && canShoot() && !swing.busy, alpha: owners.some((o) => o.connected) ? undefined : 0.4, noTag: b.hidden, sub: prep && !b.anim ? '🏌️ lining up…' : '' });
    }
    balls.sort((a, b) => (a.me ? 1 : 0) - (b.me ? 1 : 0));
    let aim = null;
    const mb = myBall();
    updateSwing();
    if (mb && canShoot() && S.aimAngle !== undefined && swing.state === 'aim') swing.setTarget(targetPower());
    if (mb && canShoot() && S.aimAngle !== undefined && swing.visible) {
      const c = S.room?.cup && me()?.team ? TEAMS[me().team].color : me()?.avatar.color || '#fff';
      aim = aimGuide(mb, S.club, S.aimAngle + (swing.previewDirDeg() * Math.PI) / 180, swing.previewPower(), c, me().ball.strokes === 0);
      aim.full = swing.state === 'aim';
    }
    S.emotes = S.emotes.filter((e) => now - e.at < 2700);
    let markers = null;
    if (S.choose) markers = S.choose.options.map((o) => ({ x: o.x, y: o.y, best: o.pid === S.choose.best, color: me()?.team ? TEAMS[me().team].color : '#fff', label: `${player(o.pid)?.name || '?'}${o.hazard ? ' ✗' : ` · ${o.dist < 10 ? Math.round(o.dist * 3) + 'ft' : Math.round(o.dist) + 'y'}`}` }));
    if (use3D()) draw3D(now, sNow, holeT, dt, balls, aim, mb, markers);
    else R.draw({ time: holeT, dt, balls, aim, emotes: S.emotes, markers });
    if (S.choose) { const left = Math.max(0, Math.ceil((S.choose.deadline - serverNow()) / 1000)); const c = $('#choose-count'); if (c) c.textContent = `${left}s`; }
    if (Math.floor(now / 250) !== S._tick) { S._tick = Math.floor(now / 250); updateTimer(); renderWind(); if (S._on3) layoutCam3D(); }
  } else if (attract) {
    const t = (now - attract.t0) / 1000;
    const h = attract.hole;
    R.follow(h.w / 2 + Math.sin(t * 0.07) * h.w * 0.25, h.h / 2 + Math.cos(t * 0.05) * h.h * 0.35);
    R.draw({ time: t, dt, balls: [] });
  } else R.draw({ time: 0, dt, balls: [] });
  requestAnimationFrame(loop);
}
function aimGuide(b, clubId, angle, power, color, isTee) {
  const opts = { t0: holeNow(), isTee, powerMult: 1, calm: true, plugged: !!me()?.ball?.plugged, shape: clubId === 'putter' ? 'straight' : swing.shape, hand: S.hand, traj: trajNow() };
  const L = predictLanding(S.hole, { x: b.x, y: b.y }, clubId, angle, power, opts);
  if (L.putt) return { putt: true, from: { x: b.x, y: b.y }, land: { x: L.x, y: L.y }, color };
  // the landing circle shows how much a good strike from this lie can stray
  const fx = lieEffect(L.lie, clubId);
  const errDeg = fx.disp * (SWING.ANGLE[clubId] ?? 1) * 0.6 + 0.6 * (SWING.ANGLE[clubId] ?? 1) * fx.pen;
  const dist = Math.hypot(L.x - b.x, L.y - b.y);
  return { arc: flightArc({ x: b.x, y: b.y }, L), land: { x: L.x, y: L.y }, color, spread: Math.max(1, dist * Math.tan((errDeg * Math.PI) / 180) * 1.3), angle };
}

// =====================================================================
// THE BIRDIE CUP — team UI
// =====================================================================
// custom team names (set by the captains after the draft); Red/Blue colours always stay
const tName = (t) => S.room?.cup?.names?.[t] || TEAMS[t].name;
const tShort = (t) => { const n = S.room?.cup?.names?.[t]; return n && n !== TEAMS[t].name ? n.toUpperCase() : TEAMS[t].short; };
const fmtPts = (n) => { const w = Math.floor(n), h = n - w >= 0.5; return w === 0 && h ? '½' : `${w}${h ? '½' : ''}`; };
const short = (n = '') => (n.length > 9 ? n.slice(0, 8) + '…' : n);
function teamNames(ids, team) {
  const names = ids.map((id) => esc(short(player(id)?.name || '?'))).join(' & ');
  return `<span class="tn t${team}">${names}</span>`;
}
function myMatch() {
  const r = S.room?.cup?.round; if (!r) return null;
  return r.matches.find((m) => m.red.includes(S.me?.id) || m.blue.includes(S.me?.id)) || null;
}
function avatarRow(ids, size = 34) {
  const w = el('div', 'av-row');
  for (const id of ids) { const p = player(id); if (p) w.appendChild(avatarCanvas(p.avatar, size)); }
  return w;
}

// ----- lobby -----
function renderCupLobby(st, host) {
  const set = st.settings, on = set.mode === 'cup';
  $('#cup-opts').classList.toggle('hidden', !on);
  $('#cup-teams').classList.toggle('hidden', !on);
  if (!on) return;
  const wrap = $('#cup-presets'); wrap.innerHTML = '';
  for (const p of Object.values(CUP_PRESETS)) {
    const b = el('button', 'mode' + ((set.cupFormat || 'full') === p.id ? ' sel' : ''));
    b.append(el('b', '', p.name), el('small', '', p.blurb));
    b.onclick = () => { if (!host) return; sfx.click(); emit('room:settings', { ...set, cupFormat: p.id }); };
    wrap.appendChild(b);
  }
  const prev = $('#cup-preview'); prev.innerHTML = '';
  const preset = CUP_PRESETS[set.cupFormat || 'full'];
  const list = preset.random ? ['?', '?', '?', '?', '?', 'singles'] : preset.formats;
  list.forEach((f, i) => {
    const c = el('div', 'fchip');
    const F = CUP_FORMATS[f];
    c.append(el('span', 'fn', `R${i + 1}`), el('span', '', F ? `${F.icon} ${F.name}` : '🎲 Mystery'));
    prev.appendChild(c);
  });
  prev.appendChild(el('div', 'fnote', `Ties go to a ⚡ sudden-death playoff · ${set.holes} hole${set.holes > 1 ? 's' : ''} per round · CTP & Long Drive use ${set.holes} attempt${set.holes > 1 ? 's' : ''}`));
  // team boards: last Cup's teams, or mystery slots
  const tw = $('#cup-teams'); tw.innerHTML = '';
  const last = st.lastTeams;
  const n = st.players.filter((p) => p.connected).length;
  const per = Math.max(1, Math.ceil(n / 2));
  for (const t of ['R', 'B']) {
    const col = el('div', `tcol t${t}`);
    col.appendChild(el('div', 'th', `${TEAMS[t].emoji} ${tName(t)}`));
    if (last && last[t].every((id) => player(id))) {
      for (const id of last[t]) { const r = el('div', 'tslot filled'); r.append(avatarCanvas(player(id).avatar, 28), el('span', '', player(id).name)); col.appendChild(r); }
    } else for (let i = 0; i < per; i++) col.appendChild(el('div', 'tslot', '?'));
    tw.appendChild(col);
  }
  tw.appendChild(el('div', 'tnote', last ? 'Last Cup’s teams — they get redrawn at random when the host presses START CUP' : '🎲 Teams are drawn at random when the host presses START CUP — no picking sides!'));
}

// ----- persistent scoreboard -----
function renderCupBar() {
  const bar = $('#cupbar');
  const c = S.room?.cup;
  bar.classList.toggle('hidden', !c || S.screen !== 'game');
  if (!c) return;
  bar.innerHTML = '';
  const team = (t) => { const d = el('div', `cb-team t${t}`); d.append(el('b', '', tShort(t)), el('span', 'cb-pts', fmtPts(c.points[t]))); return d; };
  const mid = el('div', 'cb-mid');
  mid.appendChild(el('div', 'cb-title', c.playoff && c.round?.format === 'playoff' ? '⚡ SUDDEN DEATH' : `🏆 ${c.name.toUpperCase()}`));
  const chips = el('div', 'cb-rounds');
  c.rounds.forEach((r) => {
    const F = CUP_FORMATS[r.format];
    const ch = el('span', `rchip ${r.status}` + (r.result ? (r.result.R > r.result.B ? ' wR' : r.result.B > r.result.R ? ' wB' : ' wH') : ''), F.icon);
    ch.title = `${F.name}${r.result ? ` — ${fmtPts(r.result.R)}–${fmtPts(r.result.B)}` : ''}`;
    chips.appendChild(ch);
  });
  mid.appendChild(chips);
  const done = c.rounds.filter((r) => r.status === 'done').length;
  mid.appendChild(el('div', 'cb-sub', `${done} done · ${c.rounds.length - done} to go`));
  bar.append(team('R'), mid, team('B'));
}
function renderCupBoard() {
  const board = $('#board'); board.innerHTML = '';
  const c = S.room.cup, r = c?.round;
  board.classList.toggle('collapsed', S.boardCollapsed);
  const head = el('div', 'board-head');
  head.append(el('span', '', r ? `${CUP_FORMATS[r.format].icon} MATCHES` : 'MATCHES'), el('span', '', S.boardCollapsed ? '▼' : '▲'));
  head.onclick = () => { S.boardCollapsed = !S.boardCollapsed; renderBoard(); };
  board.appendChild(head);
  if (!r) return;
  const live = (ids) => ids.map((id) => {
    const p = player(id); const b = p?.ball;
    if (!b || b.sitout) return '';
    return b.done ? (b.dnf ? '😬' : '✅') : `${b.strokes}`;
  }).filter(Boolean).filter((v, i, a) => a.indexOf(v) === i || v !== a[0]).join('/');
  for (const m of r.matches) {
    const mine = m.red.includes(S.me?.id) || m.blue.includes(S.me?.id);
    const row = el('div', 'mrow' + (mine ? ' me' : '') + (m.decided ? ' done' : ''));
    const top = el('div', 'mnames');
    top.innerHTML = `${teamNames(m.red, 'R')}<i>v</i>${teamNames(m.blue, 'B')}`;
    const lead = m.decided ? m.result : m.up > 0 ? 'R' : m.up < 0 ? 'B' : 'H';
    const stt = el('div', `mstat l${lead}`, m.status || 'Not started');
    row.append(top, stt);
    if (!m.decided && S.room.phase === 'playing') row.appendChild(el('div', 'mlive', `on hole: 🔴 ${live(m.red) || '–'}  🔵 ${live(m.blue) || '–'}`));
    if (mine || !S.boardCollapsed) board.appendChild(row);
  }
  board.classList.toggle('many', r.matches.length > 5);
  if (r.resting?.length) board.appendChild(el('div', 'cm-rest', `🪑 Resting this round: ${r.resting.map((id) => short(player(id)?.name || '?')).join(', ')}`));
}

// ----- scramble picker -----
function renderChoose() {
  const c = S.choose; const box = $('#choose');
  if (!c) { box.classList.add('hidden'); return; }
  box.innerHTML = '';
  const h = el('div', 'ch-head'); h.append(el('b', '', '🎯 Pick your team’s shot'), el('span', 'ch-count', ''));
  h.lastChild.id = 'choose-count';
  box.appendChild(h);
  for (const o of c.options) {
    const p = player(o.pid);
    const b = el('button', 'ch-opt' + (o.pid === c.best ? ' best' : ''));
    const d = o.hazard ? 'Penalty — replay' : o.dist < 10 ? `${Math.round(o.dist * 3)} ft from pin` : `${Math.round(o.dist)} yd from pin`;
    b.append(p ? avatarCanvas(p.avatar, 30) : el('span'), el('span', 'ch-name', p?.name || '?'), el('span', 'ch-d', `${d} · ${SURF[o.lie]?.name || ''}`), el('span', 'ch-star', o.pid === c.best ? '⭐ best' : ''));
    b.onclick = async () => { const r = await emit('cup:pick', o.pid); if (!r.ok) toast(r.error, 'info'); };
    box.appendChild(b);
  }
  box.appendChild(el('div', 'ch-note', 'Any teammate can choose — the ⭐ shot is picked automatically when time runs out.'));
  box.classList.remove('hidden');
  R.fitHole();
}
function hideChoose() { S.choose = null; $('#choose').classList.add('hidden'); if (S.screen === 'game' && S.hole) frameCamera(); }

// ----- overlays -----
function cupOverlay(cls) {
  const ov = $('#cupov'); ov.className = `overlay cupov ${cls}`; ov.innerHTML = '';
  $('#holeend').classList.add('hidden');
  return ov;
}
function hideCupOverlay() { $('#cupov').classList.add('hidden'); }

// =====================================================================
// RYDER CUP DRAFT — captains, alternating picks, team names
// =====================================================================
const NAME_IDEAS = ['The Bombers', 'The Pin Seekers', 'Fairway Legends', 'The Sand Savers', 'Eagle Squad', 'Grip It & Rip It', 'The Shankapotamus', 'Birdie Brigade', 'The Yips', 'Dogleg Dynasty', 'Fore Horsemen', 'Back Nine Bandits', 'The Mulligans', 'Putt Pirates', 'Wedge Wizards', 'The Draw Dawgs'];
let draftClock = null, draftAnnounce = null;
function stopDraftClock() { clearInterval(draftClock); draftClock = null; }
function draftData() { return S.room?.cup?.draft || null; }
function onDraftEvent(e) {
  if (!S.room) return;
  if (S.room.cup) S.room.cup.draft = e.draft; // fresher than the last state
  if (S.room.cup && e.draft?.names) S.room.cup.names = e.draft.names;
  S.room.phase = 'draft';
  if (S.screen !== 'game') { show('game'); S.hole = null; $('#screen-game').classList.add('nohole'); }
  if (e.type === 'captains') { closeChat(); sfx.whoosh(); setTimeout(() => sfx.cheer?.(), 900); }
  if (e.type === 'pick' && e.pick) { draftAnnounce = { ...e.pick, at: performance.now() }; e.pick.pid === S.me?.id ? sfx.cheer?.() : sfx.pop(); }
  if (e.type === 'turn' && e.draft?.captains?.[e.draft.turn] === S.me?.id) { sfx.perfect?.(); toast("🎙️ You're on the clock — make your pick!", 'good', 2200); }
  if (e.type === 'naming' && (e.draft.captains.R === S.me?.id || e.draft.captains.B === S.me?.id)) toast('✍️ Name your team!', 'good', 2200);
  renderDraft();
}
function draftCard(id, { cls = '', cap = false, onPick = null } = {}) {
  const p = player(id) || { name: '?', avatar: {} };
  const c = el(onPick ? 'button' : 'div', `dr-card ${cls}${id === S.me?.id ? ' me' : ''}${p.connected === false ? ' away' : ''}`);
  c.append(avatarCanvas(p.avatar, 44), el('span', 'dr-name', p.name));
  if (cap) c.appendChild(el('b', 'dr-c', 'C'));
  if (p.connected === false) c.appendChild(el('i', 'dr-away', 'offline'));
  if (onPick) { c.type = 'button'; c.onclick = onPick; }
  return c;
}
function renderDraft() {
  const d = draftData(); if (!d) return;
  hideChoose?.();
  const ov = $('#cupov');
  if (!ov.classList.contains('draft')) { cupOverlay('draft'); }
  ov.classList.remove('hidden');
  const me = S.me?.id, myCapSide = d.captains.R === me ? 'R' : d.captains.B === me ? 'B' : null;
  const host = S.room.hostId === me, turnCap = d.captains[d.turn], turnP = player(turnCap);
  const nm = (t) => esc(d.names?.[t] || TEAMS[t].name);
  // keep the name being typed if the panel re-renders
  const typing = document.activeElement?.id === 'dr-name-in' ? document.activeElement.value : null;
  let html = `<div class="dr"><div class="dr-kicker">${esc(CUP_NAME)} · TEAM DRAFT</div>`;
  if (d.stage === 'captains') {
    html += `<div class="dr-capshow"><div class="dr-capcard tR" id="dr-capR"><div class="dr-caplbl">${TEAMS.R.emoji} RED CAPTAIN</div></div><div class="dr-vs">VS</div><div class="dr-capcard tB" id="dr-capB"><div class="dr-caplbl">${TEAMS.B.emoji} BLUE CAPTAIN</div></div></div>
      <div class="dr-status big">${d.pool.length ? 'Red picks first. Captains alternate until everyone is on a team.' : 'One golfer per team — no draft needed!'}</div></div>`;
    ov.innerHTML = html;
    for (const t of ['R', 'B']) { const pc = player(d.captains[t]); const box = $(`#dr-cap${t}`); if (pc && box) { const cv = avatarCanvas(pc.avatar, 96); cv.className = 'dr-capav'; box.append(cv, el('div', 'dr-capname', pc.name)); } }
    return;
  }
  const status = d.stage === 'drafting'
    ? (turnCap === me ? `<b class="t${d.turn}">YOU'RE ON THE CLOCK</b> — tap a golfer to add them to ${nm(d.turn)}` : `${TEAMS[d.turn].emoji} <b class="t${d.turn}">${esc(turnP?.name || '?')}</b> is picking for ${nm(d.turn)}${turnP?.connected === false ? ' <span class="dr-warn">(disconnected — waiting)</span>' : ''}`)
    : d.stage === 'naming' ? (myCapSide ? '✍️ Name your team, then confirm' : '✍️ The captains are naming their teams…') : '';
  html += `<div class="dr-status">${status} <span class="dr-clock" id="dr-clock"></span></div>`;
  html += `<div class="dr-ticker" id="dr-ticker"></div>`;
  html += `<div class="dr-stage"><div class="dr-team tR${d.stage === 'drafting' && d.turn === 'R' ? ' onclock' : ''}"><div class="dr-tname">${TEAMS.R.emoji} ${nm('R')}${d.confirmed?.R ? ' ✓' : ''}</div><div class="dr-roster" id="dr-R"></div></div>`;
  html += d.stage === 'drafting' ? `<div class="dr-pool"><div class="dr-pool-h">AVAILABLE · ${d.pool.length}</div><div class="dr-cards" id="dr-pool"></div></div>` : `<div class="dr-pool naming" id="dr-namebox"></div>`;
  html += `<div class="dr-team tB${d.stage === 'drafting' && d.turn === 'B' ? ' onclock' : ''}"><div class="dr-tname">${TEAMS.B.emoji} ${nm('B')}${d.confirmed?.B ? ' ✓' : ''}</div><div class="dr-roster" id="dr-B"></div></div></div>`;
  html += `<div class="dr-host" id="dr-host"></div></div>`;
  ov.innerHTML = html;
  for (const t of ['R', 'B']) {
    const box = $(`#dr-${t}`);
    for (const id of d.teams[t]) box.appendChild(draftCard(id, { cls: `t${t}`, cap: d.captains[t] === id }));
    const others = d.teams[t === 'R' ? 'B' : 'R'].length;
    if (d.stage === 'drafting') for (let k = d.teams[t].length; k < Math.ceil((d.teams.R.length + d.teams.B.length + d.pool.length) / 2); k++) box.appendChild(el('div', 'dr-slot', '—'));
    void others;
  }
  if (d.stage === 'drafting') {
    const pool = $('#dr-pool');
    const canPick = turnCap === me || (host && turnP?.connected === false);
    for (const id of d.pool) pool.appendChild(draftCard(id, { cls: canPick ? 'pickable' : '', onPick: canPick ? async () => { const r = await emit('draft:pick', id); if (!r.ok) toast(r.error, 'bad'); } : null }));
  } else if (d.stage === 'naming') {
    const box = $('#dr-namebox');
    if (myCapSide) {
      const cur = d.names?.[myCapSide] && d.names[myCapSide] !== TEAMS[myCapSide].name ? d.names[myCapSide] : '';
      box.innerHTML = `<div class="dr-name-h t${myCapSide}">${TEAMS[myCapSide].emoji} Captain, name your team</div>
        <input id="dr-name-in" maxlength="24" placeholder="e.g. ${myCapSide === 'R' ? 'The Bombers' : 'The Pin Seekers'}" value="${esc(typing ?? cur)}">
        <div class="dr-ideas" id="dr-ideas"></div>
        <button class="btn btn-primary" id="dr-name-ok">${d.confirmed?.[myCapSide] ? '✓ Confirmed — change it' : 'CONFIRM NAME'}</button>`;
      const ideas = $('#dr-ideas');
      for (const n of [...NAME_IDEAS].sort(() => Math.random() - 0.5).slice(0, 4)) { const b = el('button', 'dr-idea', n); b.onclick = () => { $('#dr-name-in').value = n; }; ideas.appendChild(b); }
      const send = async () => { const r = await emit('draft:name', { name: $('#dr-name-in').value, confirm: true }); if (!r.ok) toast(r.error, 'bad'); else sfx.perfect?.(); };
      $('#dr-name-ok').onclick = send;
      $('#dr-name-in').onkeydown = (e) => { if (e.key === 'Enter') send(); };
      if (typing !== null) { const i = $('#dr-name-in'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }
    } else box.innerHTML = `<div class="dr-wait">✍️ Waiting for the captains…<br><span class="tR">${TEAMS.R.emoji} ${d.confirmed?.R ? 'ready' : 'thinking'}</span> · <span class="tB">${TEAMS.B.emoji} ${d.confirmed?.B ? 'ready' : 'thinking'}</span></div>`;
  }
  // host tools when a captain has dropped
  const hb = $('#dr-host');
  if (host) for (const t of ['R', 'B']) {
    const c = player(d.captains[t]);
    if (c && c.connected === false) {
      const row = el('div', 'dr-hostrow', `👑 ${esc(c.name)} (${TEAMS[t].short} captain) has dropped. `);
      const cands = [...d.teams[t].filter((x) => x !== d.captains[t]), ...(d.stage === 'drafting' ? d.pool : [])].filter((x) => player(x)?.connected);
      for (const id of cands.slice(0, 6)) { const b = el('button', 'dr-idea', `Make ${player(id)?.name} captain`); b.onclick = async () => { const r = await emit('draft:captain', { team: t, pid: id }); if (!r.ok) toast(r.error, 'bad'); }; row.appendChild(b); }
      if (d.stage === 'drafting' && d.turn === t) row.appendChild(el('span', 'dr-note', ' …or tap a golfer to pick for them.'));
      hb.appendChild(row);
    }
  }
  // latest pick announcement
  if (draftAnnounce && performance.now() - draftAnnounce.at < 3200) {
    const p = player(draftAnnounce.pid), tk = $('#dr-ticker');
    tk.innerHTML = `<span class="dr-pickno">PICK #${draftAnnounce.n}</span> ${TEAMS[draftAnnounce.team].emoji} <b class="t${draftAnnounce.team}">${nm(draftAnnounce.team)}</b>${draftAnnounce.auto ? ' (auto-pick)' : ''} → <b>${esc(p?.name || '?')}</b>`;
    tk.classList.add('show');
  }
  if (!draftClock) draftClock = setInterval(() => {
    const dd = draftData(), c = $('#dr-clock'); if (!dd || !c) return;
    const left = Math.max(0, Math.ceil((dd.deadline - serverNow()) / 1000));
    c.textContent = dd.stage === 'drafting' || dd.stage === 'naming' ? `⏱ ${left}s` : '';
    c.classList.toggle('low', left <= 8);
    const tk = $('#dr-ticker'); if (tk && draftAnnounce && performance.now() - draftAnnounce.at > 3200) tk.classList.remove('show');
  }, 250);
}

function showReveal(t) {
  closeChat();
  const ov = cupOverlay('reveal');
  const total = Math.max(3000, t.revealMs || 10000);
  const nm = (x) => esc((t.names && t.names[x]) || tName(x)), cap = t.captains || S.room?.cup?.captains || {};
  ov.innerHTML = `<div class="rv"><div class="rv-kicker">WELCOME TO</div><div class="rv-title">${esc(CUP_NAME)}</div><div class="rv-sub" id="rv-sub">${t.captains ? 'THE TEAMS' : 'Drawing the teams…'}</div>
    <div class="rv-stage"><div class="rv-col tR"><div class="rv-h">${TEAMS.R.emoji} ${nm('R')}</div><div class="rv-slots" id="rv-R"></div></div>
    <div class="rv-pool" id="rv-pool"></div>
    <div class="rv-col tB"><div class="rv-h">${TEAMS.B.emoji} ${nm('B')}</div><div class="rv-slots" id="rv-B"></div></div></div>
    <div class="rv-count" id="rv-count"></div></div>`;
  const pool = $('#rv-pool');
  const order = [];
  for (let i = 0; i < Math.max(t.teams.R.length, t.teams.B.length); i++) { if (t.teams.R[i]) order.push(['R', t.teams.R[i]]); if (t.teams.B[i]) order.push(['B', t.teams.B[i]]); }
  const cards = new Map();
  for (const [, id] of [...order].sort(() => Math.random() - 0.5)) {
    const p = player(id); if (!p) continue;
    const c = el('div', 'rv-card shuffle' + (id === S.me?.id ? ' me' : ''));
    c.append(avatarCanvas(p.avatar, 40), el('span', '', p.name));
    if (cap.R === id || cap.B === id) c.appendChild(el('b', 'rv-cap', 'C'));
    c.style.animationDelay = `${Math.random() * 0.3}s`;
    pool.appendChild(c); cards.set(id, c);
  }
  sfx.whoosh();
  const shuffleMs = Math.min(1600, total * 0.15), countMs = Math.min(3400, total * 0.33);
  const step = Math.max(120, Math.min(650, (total - shuffleMs - countMs - 400) / Math.max(1, order.length)));
  order.forEach(([team, id], i) => setTimeout(() => {
    const c = cards.get(id); const col = $(`#rv-${team}`); if (!c || !col) return;
    const from = c.getBoundingClientRect();
    c.classList.remove('shuffle'); c.classList.add('land', `t${team}`);
    col.appendChild(c);
    const to = c.getBoundingClientRect();
    c.animate([{ transform: `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(1.2)` }, { transform: 'none' }], { duration: Math.min(500, step * 0.9), easing: 'cubic-bezier(.2,1.3,.4,1)' });
    sfx.pop();
    if (id === S.me?.id && $('#rv-sub')) { $('#rv-sub').textContent = `You're on ${(t.names && t.names[team]) || tName(team)}! ${TEAMS[team].emoji}`; $('#rv-sub').className = `rv-sub t${team}`; }
  }, shuffleMs + i * step));
  const countStart = shuffleMs + order.length * step + 300;
  ['3', '2', '1', 'TEE OFF!'].forEach((txt, i) => setTimeout(() => {
    const n = $('#rv-count'); if (!n) return;
    n.textContent = txt; n.style.animation = 'none'; void n.offsetWidth; n.style.animation = '';
    i < 3 ? sfx.tick() : sfx.cheer();
  }, countStart + i * Math.max(200, (countMs - 300) / 4)));
}

function showRoundIntro(r) {
  hideChoose();
  const rd = r.round, F = CUP_FORMATS[rd.format];
  const c = S.room?.cup;
  const total = c?.rounds?.length || rd.idx + 1;
  const ov = cupOverlay('rintro');
  const finale = !!F.ctp && rd.idx === total - 1;
  const card = el('div', 'ri' + (finale ? ' finale' : ''));
  const pts = r.points || c?.points || { R: 0, B: 0 };
  card.innerHTML = (finale ? `<div class="ri-final-kicker">🏆 THE CHAMPIONSHIP FINISH 🏆</div><div class="ri-final-score"><span class="r">${esc(tShort('R'))} ${fmtPts(pts.R)}</span><span>–</span><span class="b">${fmtPts(pts.B)} ${esc(tShort('B'))}</span></div>` : '') + `<div class="ri-round">${F.playoff ? 'THE CUP IS TIED' : finale ? `FINAL EVENT · ROUND ${rd.idx + 1} OF ${total}` : `ROUND ${rd.idx + 1} OF ${total}`}</div>`;
  card.innerHTML += `
    <div class="ri-icon">${F.icon}</div><div class="ri-name">${esc(F.name)}</div><div class="ri-sub">${esc(F.sub)}</div>
    <p class="ri-rules">${esc(F.rules)}</p>
    <div class="ri-meta"><span>${COURSES[rd.course]?.emoji || ''} ${esc(COURSES[rd.course]?.name || '')}</span><span>${F.playoff ? 'Until someone wins a hole' : F.knockout ? 'Until one team is out' : `${rd.holeCount} ${F.ctp || F.drive ? 'attempt' : 'hole'}${rd.holeCount > 1 ? 's' : ''}`}</span><span>${rd.matches.length} match${rd.matches.length > 1 ? 'es' : ''} · ${rd.matches.length} pt${rd.matches.length > 1 ? 's' : ''}</span></div>`;
  const list = el('div', 'ri-matches');
  for (const m of rd.matches) {
    const mine = m.red.includes(S.me?.id) || m.blue.includes(S.me?.id);
    const row = el('div', 'ri-m' + (mine ? ' me' : ''));
    const l = el('div', 'ri-side tR'); l.append(avatarRow(m.red, 30)); l.insertAdjacentHTML('beforeend', teamNames(m.red, 'R'));
    const rr = el('div', 'ri-side tB'); rr.append(avatarRow(m.blue, 30)); rr.insertAdjacentHTML('beforeend', teamNames(m.blue, 'B'));
    row.append(l, el('div', 'ri-vs', mine ? 'YOUR MATCH' : 'VS'), rr);
    list.appendChild(row);
  }
  card.appendChild(list);
  const bar = el('div', 'next-bar'); const fill = el('div'); bar.append(fill); card.appendChild(bar);
  ov.appendChild(card); ov.classList.remove('hidden');
  const dur = Math.max(800, r.introMs || 7000);
  fill.style.transition = `width ${dur}ms linear`;
  requestAnimationFrame(() => requestAnimationFrame(() => (fill.style.width = '0%')));
  clearTimeout(S.cupOvT); S.cupOvT = setTimeout(hideCupOverlay, dur + 200);
  F.playoff || finale ? sfx.fanfare() : sfx.whoosh();
}

function showCupHoleEnd(d) {
  const ov = $('#holeend'); ov.innerHTML = '';
  const c = S.room?.cup, rd = c?.round, F = rd && CUP_FORMATS[rd.format];
  const card = el('div', 'ov-card');
  card.append(el('div', 'ov-title', `${F?.icon || ''} ${F?.ctp || F?.drive ? 'Attempt' : 'Hole'} ${d.holeIdx + 1} result`));
  card.append(el('div', 'ov-sub', d.last ? 'Round complete — tallying points…' : 'Next hole coming up'));
  const fmt = (v) => (v === null || v === undefined ? '—' : F?.ctp ? (v < 10 ? `${Math.round(v * 3)} ft` : `${v} yd`) : F?.drive ? `${v} yd` : v);
  for (const r of d.results) {
    const m = d.matches.find((x) => x.id === r.id); if (!m) continue;
    const mine = m.red.includes(S.me?.id) || m.blue.includes(S.me?.id);
    const row = el('div', 'hm' + (mine ? ' me' : ''));
    if (r.skipped) { row.innerHTML = `${teamNames(m.red, 'R')} <i>v</i> ${teamNames(m.blue, 'B')}<div class="hm-st">${esc(m.status)}</div>`; card.appendChild(row); continue; }
    const wTxt = r.w === 'H' ? 'Halved' : `${tShort(r.w)} wins the ${F?.ctp || F?.drive ? 'attempt' : 'hole'}`;
    const score = F?.knockout ? `${r.r} left · ${r.b} left` : `${fmt(r.r)} — ${fmt(r.b)}`;
    row.innerHTML = `<div class="hm-n">${teamNames(m.red, 'R')} <i>v</i> ${teamNames(m.blue, 'B')}</div>
      <div class="hm-line"><span class="hm-sc">${esc(String(score))}</span><span class="hm-w w${r.w}">${wTxt}</span></div>
      ${r.extra?.out?.length ? `<div class="hm-ko">🥊 Knocked out: ${r.extra.out.map((x) => esc(player(x)?.name || '?')).join(', ')}</div>` : ''}
      <div class="hm-st">${esc(r.status)}</div>`;
    card.appendChild(row);
    if (mine && r.w !== 'H') { const myT = m.red.includes(S.me?.id) ? 'R' : 'B'; r.w === myT ? sfx.cheer() : sfx.aww(); }
  }
  const bar = el('div', 'next-bar'); const fill = el('div'); bar.append(fill); card.append(bar);
  ov.append(card); ov.classList.remove('hidden');
  const dur = Math.max(800, d.next - serverNow());
  fill.style.transition = `width ${dur}ms linear`;
  requestAnimationFrame(() => requestAnimationFrame(() => (fill.style.width = '0%')));
}

function showRoundEnd(r) {
  $('#holeend').classList.add('hidden'); hideChoose();
  const rd = r.round, F = CUP_FORMATS[rd.format];
  const ov = cupOverlay('rend');
  const card = el('div', 'ri');
  card.innerHTML = `<div class="ri-round">${F.playoff ? 'PLAYOFF' : `ROUND ${rd.idx + 1} COMPLETE`}</div><div class="ri-name">${F.icon} ${esc(F.name)}</div>`;
  const list = el('div', 'ri-matches');
  for (const m of rd.matches) {
    const mine = m.red.includes(S.me?.id) || m.blue.includes(S.me?.id);
    const row = el('div', 'ri-m res' + (mine ? ' me' : '') + ` w${m.result}`);
    row.innerHTML = `<div class="ri-side tR">${teamNames(m.red, 'R')}</div><div class="ri-vs w${m.result}">${esc(m.status)}</div><div class="ri-side tB">${teamNames(m.blue, 'B')}</div>`;
    list.appendChild(row);
  }
  card.appendChild(list);
  const g = r.gained;
  if (!F.playoff) card.appendChild(el('div', 'rg', `+${fmtPts(g.R)} ${tShort('R')}   ·   +${fmtPts(g.B)} ${tShort('B')}`));
  const big = el('div', 'bigscore');
  big.innerHTML = `<span class="tR">${fmtPts(r.points.R)}</span><small>${r.last ? 'FINAL' : 'CUP SCORE'}</small><span class="tB">${fmtPts(r.points.B)}</span>`;
  card.appendChild(big);
  const c = S.room?.cup;
  const next = c?.rounds?.[rd.idx + 1];
  if (next && !r.last) card.appendChild(el('div', 'ri-next', `Next up: ${CUP_FORMATS[next.format].icon} ${CUP_FORMATS[next.format].name}`));
  const bar = el('div', 'next-bar'); const fill = el('div'); bar.append(fill); card.appendChild(bar);
  ov.appendChild(card); ov.classList.remove('hidden');
  const dur = Math.max(800, r.next - serverNow());
  fill.style.transition = `width ${dur}ms linear`;
  requestAnimationFrame(() => requestAnimationFrame(() => (fill.style.width = '0%')));
  const myT = me()?.team;
  if (myT && g[myT] > g[myT === 'R' ? 'B' : 'R']) { sfx.cheer(); teamConfetti(myT, 1500); }
  else if (myT && g[myT] < g[myT === 'R' ? 'B' : 'R']) sfx.aww();
  clearTimeout(S.cupOvT); S.cupOvT = setTimeout(hideCupOverlay, dur + 300);
}

function teamConfetti(team, ms) {
  const cols = team === 'R' ? ['#ff4757', '#ff9f9f', '#ffffff', '#ffd32a'] : team === 'B' ? ['#1e90ff', '#9fd0ff', '#ffffff', '#ffd32a'] : ['#ff4757', '#1e90ff', '#ffd32a', '#ffffff'];
  const layer = el('div', 'confetti-layer'); document.body.appendChild(layer);
  const end = performance.now() + ms;
  const iv = setInterval(() => {
    if (performance.now() > end) { clearInterval(iv); setTimeout(() => layer.remove(), 3500); return; }
    for (let i = 0; i < 4; i++) {
      const p = el('i'); p.style.left = `${Math.random() * 100}vw`; p.style.background = cols[Math.floor(Math.random() * cols.length)];
      p.style.animationDuration = `${2 + Math.random() * 1.5}s`; p.style.transform = `rotate(${Math.random() * 360}deg)`;
      layer.appendChild(p); setTimeout(() => p.remove(), 3600);
    }
  }, 60);
}

function showCupFinal(res) {
  hideCupOverlay(); hideChoose(); $('#holeend').classList.add('hidden');
  S.final = res;
  const W = res.winner;
  const ov = $('#final'); ov.innerHTML = '';
  ov.className = `overlay cupfinal w${W}`;
  const card = el('div', 'ov-card cup-final');
  const myT = me()?.team;
  card.innerHTML = `<div class="trophy">🏆</div><div class="cf-kicker">${esc(res.name)}${res.playoff ? ' · decided in a playoff' : ''}</div>
    <div class="cf-title">${W === 'H' ? '🤝 The Cup is shared!' : `${TEAMS[W].emoji} ${tName(W).toUpperCase()} WINS!`}</div>
    ${myT && W !== 'H' ? `<div class="cf-you">${myT === W ? 'Champions! 🎉 Your team lifts the Cup.' : 'So close — revenge next time! 💪'}</div>` : ''}
    <div class="bigscore"><span class="tR">${fmtPts(res.points.R)}</span><small>FINAL</small><span class="tB">${fmtPts(res.points.B)}</span></div>`;
  const rosters = el('div', 'rosters');
  for (const t of ['R', 'B']) {
    const col = el('div', `roster t${t}`);
    col.appendChild(el('div', 'rh', `${TEAMS[t].emoji} ${tName(t)}`));
    for (const p of res.players.filter((x) => x.team === t).sort((a, b) => b.points - a.points)) {
      const r = el('div', 'rp' + (res.mvp?.id === p.id ? ' mvp' : '') + (p.id === S.me?.id ? ' me' : ''));
      r.append(avatarCanvas(res.mvp?.id === p.id ? { ...p.avatar, hat: 'crown' } : p.avatar, 32));
      const info = el('div', 'rpi'); info.append(el('b', '', p.name + (res.mvp?.id === p.id ? ' 🌟 MVP' : '')), el('small', '', `${p.won}-${p.lost}-${p.halved} (W-L-H) · ${fmtPts(p.points)} pt${p.points === 1 ? '' : 's'} · ${p.birdies + p.eagles + p.aces} birdie+${p.drive ? ` · ${p.drive}yd drive` : ''}`));
      r.append(info); col.appendChild(r);
    }
    rosters.appendChild(col);
  }
  card.appendChild(rosters);
  const rounds = el('div', 'cf-rounds');
  for (const r of res.rounds) {
    const F = CUP_FORMATS[r.format];
    const d = el('div', 'cf-r' + (r.result ? (r.result.R > r.result.B ? ' wR' : r.result.B > r.result.R ? ' wB' : ' wH') : ''));
    d.append(el('span', '', `${F.icon} ${F.name}`), el('b', '', r.result ? (F.playoff ? (r.result.R > r.result.B ? tShort('R') : r.result.B > r.result.R ? tShort('B') : 'Halved') : `${fmtPts(r.result.R)}–${fmtPts(r.result.B)}`) : '—'));
    rounds.appendChild(d);
  }
  card.appendChild(rounds);
  if (res.awards.length) {
    const aw = el('div', 'awards');
    for (const a of res.awards) { const d = el('div', 'award'); d.append(el('b', '', `${a.icon} ${a.title}`), document.createTextNode(a.text)); aw.append(d); }
    card.append(aw);
  }
  const btns = el('div', 'ov-btns');
  if (isHost()) { const again = el('button', 'btn btn-primary', '🔁 New Cup (redraw teams)'); again.onclick = () => emit('game:lobby'); btns.append(again); }
  else btns.append(el('div', 'wait-host', 'Host can start a new Cup…'));
  const leave = el('button', 'btn btn-ghost', 'Leave'); leave.onclick = leaveRoom; btns.append(leave);
  card.append(btns);
  ov.append(card); ov.classList.remove('hidden');
  teamConfetti(W, 6000); sfx.fanfare();
  if (W !== 'H') { card.classList.add('champions'); card.insertBefore(el('div', 'cf-champs', `${TEAMS[W].emoji} ${tShort(W)} ARE THE CHAMPIONS ${TEAMS[W].emoji}`), card.children[1]); setTimeout(() => sfx.cheer?.(), 900); }
  if (R.hole) { for (let i = 0; i < 3; i++) setTimeout(() => R.burst(R.cam.x + (Math.random() - 0.5) * 40, R.cam.y + (Math.random() - 0.5) * 30, 'fireworks'), i * 700); }
  $('#ctp-live')?.remove();
  const hist = store.get('bb-history', []);
  hist.unshift({ at: res.at, mode: 'cup', course: res.settings.course === 'rotate' ? 'tropical' : res.settings.course, place: myT ? (W === 'H' ? 'Tie' : W === myT ? 'Won' : 'Lost') : '-', of: '', winner: W === 'H' ? 'Shared' : TEAMS[W].name });
  store.set('bb-history', hist.slice(0, 25));
}

function resumeCupOverlay() {
  const c = S.room?.cup; if (!c) return;
  if (c.sub === 'reveal') showReveal({ teams: c.teams, revealMs: 3000 });
  else if (c.sub === 'roundIntro' && c.round) showRoundIntro({ round: c.round, introMs: 3000, points: c.points });
  else if (c.sub === 'roundEnd' && c.round) showRoundEnd({ round: c.round, points: c.points, gained: c.round.result || { R: 0, B: 0 }, next: serverNow() + 3000 });
  renderCupBar();
}


// =====================================================================
// IMMERSIVE 3D — the host picks the room's view (server setting `view`).
// The 3D view is presentation only: same shots, physics, meters and rules as Classic 2D.
// =====================================================================
const VIEWS = {
  '2d': { id: '2d', name: 'Classic 2D', icon: '🗺️', blurb: 'The top-down game you know — fast, clear and light on any device.' },
  '3d': { id: '3d', name: 'Immersive 3D', icon: '🏌️', blurb: 'Stand over the ball: 3D course, golfer swings, ball-flight camera.' },
};
const is3D = () => S.room?.settings?.view === '3d';
const use3D = () => is3D() && !!V3 && !S.no3d;
const trajNow = () => (use3D() && S.traj !== 'normal' && !['putter', 'chip'].includes(S.club) ? S.traj : 'normal');
function ensure3D() {
  if (V3 || V3loading || S.no3d) return V3loading;
  let ok = false;
  try { const c = document.createElement('canvas'); ok = !!(window.WebGLRenderingContext && (c.getContext('webgl2') || c.getContext('webgl'))); } catch {}
  if (!ok) { S.no3d = 'nowebgl'; if (S.screen === 'lobby') renderLobby(); return null; }
  V3loading = import('./render3d.js').then(({ View3D }) => {
    const cv = $('#game3d');
    V3 = new View3D(cv, {
      quality: S.gfx, tagLayer: $('#tags3d'),
      onDrop: (q) => toast(`🎮 Graphics lowered to ${q.name} to keep things smooth`, 'info', 2600),
      onWeak: () => { if (S.weak3d) return; S.weak3d = true; toast('🐢 3D is struggling on this device. Ask the host for Classic 2D before the next round (lobby).', 'bad', 5200); },
    });
    if (V3.software) S.weak3d = true;
    init3DInput(cv);
    if (S.hole && is3D()) { try { V3.setHole(S.hole); } catch (e) { console.error(e); } }
    if (S.screen === 'lobby') renderLobby();
    updateGfxBtn();
    return V3;
  }).catch((e) => { console.error('3D failed to load', e); S.no3d = 'load'; V3loading = null; if (S.screen === 'lobby') renderLobby(); else toast('3D could not start on this device — showing the course map instead.', 'bad', 4000); });
  return V3loading;
}

// golfers to draw: me addressing / swinging, other players lining up or swinging (impact timed to the server launch)
function golfers3D(now, sNow, mb) {
  const out = [], col = (p) => (S.room?.cup && p.team ? TEAMS[p.team].color : p.avatar.color);
  const prog = (club, t) => { const k = { driver: [0.95, 0.24, 0.55], wood: [0.9, 0.24, 0.55], iron: [0.85, 0.23, 0.5], wedge: [0.8, 0.22, 0.45], chip: [0.6, 0.25, 0.4], putter: [0.65, 0.35, 0.45] }[club] || [0.85, 0.23, 0.5]; // tBack, tDown, tThru
    if (t < -k[1]) return -Math.max(0, Math.min(1, (t + k[1] + k[0]) / k[0]));
    if (t < 0) return -(-t / k[1]);
    return Math.min(1, t / k[2]); };
  const p = me();
  // my own swing: driven by the power meter, then the strike
  const ms = S.mySwing && now - S.mySwing.at < 2600 ? S.mySwing : null;
  if (mb && p && ms && ms.ballX !== undefined) {
    const t = (now - ms.at) / 1000, k = 0.22;
    out.push({ id: 'me', x: ms.ballX, y: ms.ballY, angle: ms.angle, club: ms.club, hand: ms.hand, color: col(p), p: t < k ? -ms.back * (1 - t / k) : Math.min(1, (t - k) / 0.5) });
  } else if (mb && p && canShoot() && S.aimAngle !== undefined && swing.visible && swing.state !== 'sent') {
    const back = swing.state === 'swing' ? -Math.min(1.05, swing.previewPower()) : 0;
    out.push({ id: 'me', x: mb.x, y: mb.y, angle: S.aimAngle, club: S.club, hand: S.hand, color: col(p), p: back });
  }
  if (ms && ms.ballX === undefined && mb) { ms.ballX = mb.x; ms.ballY = mb.y; }
  // everyone else
  let n = 0;
  for (const [key, b] of S.balls) {
    if (n >= 10) break;
    const owners = ballOwners(key); if (!owners.length) continue;
    const a = b.anim;
    const shooter = a ? player(a.pid) : null;
    if (a && shooter && shooter.id !== S.me?.id) {
      const t = (sNow - a.at) / 1000;
      if (t > 2.2) continue;
      const P = a.path, q = P[Math.min(P.length - 1, 6)];
      out.push({ id: 'g' + key, x: a.start.x, y: a.start.y, angle: Math.atan2(q[1] - a.start.y, q[0] - a.start.x), club: a.club, hand: a.meter?.hand === 'L' ? 'L' : 'R', color: col(shooter), p: prog(a.club, t) }); n++;
    } else if (!a && !b.hidden) {
      const o = owners.find((q) => q.id !== S.me?.id && now - (S.preparing.get(q.id) || -1e9) < 20000);
      if (!o || !S.hole) continue;
      const club = SURF[surfaceAt(S.hole, b.x, b.y)]?.green ? 'putter' : 'iron';
      out.push({ id: 'g' + key, x: b.x, y: b.y, angle: Math.atan2(S.hole.pin.y - b.y, S.hole.pin.x - b.x), club, hand: 'R', color: col(o), p: 0 }); n++;
    }
  }
  return out;
}
function draw3D(now, sNow, holeT, dt, balls, aim, mb, markers) {
  if (V3.hole !== S.hole) { try { V3.setHole(S.hole); } catch (e) { console.error(e); } }
  for (const b of balls) { const sb = S.balls.get(b.id); b.anim = sb?.anim && sNow >= sb.anim.at ? sb.anim : null; }
  const myTurn = mb && canShoot() && S.aimAngle !== undefined;
  const focus = myTurn ? { x: mb.x, y: mb.y, angle: S.aimAngle, club: S.club, aimDist: Math.min(S.aimDist ?? 1e4, fullDist()), land: aim?.land || null } : null;
  // follow the ball in the air: mine first, then whoever is being watched, then any moving ball
  // (while I'm lining up my own shot, other players' flights don't steal the camera)
  let fb = mb?.anim && sNow >= mb.anim.at ? mb : null;
  if (!fb && !focus && S.watch) { const w = S.balls.get(ballKey(player(S.watch))); if (w?.anim && sNow >= w.anim.at) fb = w; }
  if (!fb && !focus) for (const b of S.balls.values()) if (b.anim && sNow >= b.anim.at) { fb = b; break; }
  let fly = null;
  if (fb) { const P = fb.anim.path, L = P[P.length - 1]; fly = { x: fb.x, y: fb.y, z: fb.z || 0, sx: fb.anim.start.x, sy: fb.anim.start.y, land: { x: L[0], y: L[1] }, putt: fb.anim.club === 'putter' }; S._fly = { ...fly, z: 0, until: now + 1400, mine: fb === mb }; }
  else if (S._fly && now < S._fly.until && (S._fly.mine || !focus)) fly = S._fly;
  const intro = now < S.introUntil && S.introFrom ? (now - S.introFrom) / Math.max(1, S.introUntil - S.introFrom) : null;
  let camMode = S.camMode === 'free' ? 'auto' : S.camMode;
  if (camMode === 'target' && !focus?.land) camMode = 'auto';
  if (fly && camMode === 'target') camMode = 'auto';
  V3.setSafe(S._safe3?.top ?? 70 + R.safeTop, S._safe3?.bottom ?? 130 + R.safeBottom);
  V3.draw({ time: holeT, dt, balls, aim, camMode, focus, fly: camMode === 'auto' ? fly : null, intro, golfers: golfers3D(now, sNow, mb), emotes: S.emotes, serverNow: sNow, markers });
  // course map
  if (++S._mmTick % 4 === 0) drawMinimap(holeT, balls);
}
let MM = null;
function drawMinimap(t, balls) {
  const cv = $('#minimap3d'); if (!cv || !S.hole) return;
  if (!MM) { MM = new Renderer(cv); MM.thumb = true; }
  const w = cv.clientWidth || 120, h = cv.clientHeight || 170;
  if (MM.w !== w || MM.h !== h) MM.resize(w, h);
  if (MM.hole !== S.hole) { MM.setHole(S.hole); MM.fitHole(); MM.snap(); }
  MM.draw({ time: t, dt: 0.06, balls: balls.map((b) => ({ ...b, noTag: true, trail: [] })) });
}
S._mmTick = 0;

function init3DInput(cv) {
  const pts = new Map(); let drag = null;
  const two = () => { const p = [...pts.values()]; return { d: Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y), x: (p[0].x + p[1].x) / 2, y: (p[0].y + p[1].y) / 2 }; };
  cv.addEventListener('pointerdown', (e) => {
    unlockAudio(); $('#emote-pop').classList.add('hidden');
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try { cv.setPointerCapture(e.pointerId); } catch {}
    if (pts.size >= 2) {
      if (drag?.aim && S.aimBefore) { S.aimAngle = S.aimBefore.a; S.aimDist = S.aimBefore.d; S.aimFor = S.aimBefore.f; renderShotInfo(); }
      drag = { two: true, ...two() }; return;
    }
    const b = myBall();
    if (e.button === 0 && !e.shiftKey && b && canShoot() && !swing.busy && swing.state !== 'sent' && S.camMode !== 'overview' && performance.now() > S.introUntil) {
      const w = V3.pick(e.clientX, e.clientY);
      if (w && Math.hypot(w.x - b.x, w.y - b.y) > 1.2) {
        S.aimBefore = { a: S.aimAngle, d: S.aimDist, f: S.aimFor };
        drag = { aim: true, id: e.pointerId }; aimAtWorld(w); setPreparing(true); return;
      }
    }
    drag = { orbit: true, id: e.pointerId, x: e.clientX, y: e.clientY };
  });
  cv.addEventListener('pointermove', (e) => {
    if (pts.has(e.pointerId)) pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (!drag) return;
    if (drag.two && pts.size >= 2) {
      const q = two();
      V3.zoomBy(q.d / Math.max(10, drag.d)); V3.orbitBy(-(q.x - drag.x) * 0.006, (q.y - drag.y) * 0.004);
      Object.assign(drag, q); return;
    }
    if (drag.aim && drag.id === e.pointerId) { if (canShoot() && !swing.busy) { const w = V3.pick(e.clientX, e.clientY); if (w) aimAtWorld(w); } return; }
    if (drag.orbit && drag.id === e.pointerId) { V3.orbitBy(-(e.clientX - drag.x) * 0.006, (e.clientY - drag.y) * 0.004); drag.x = e.clientX; drag.y = e.clientY; }
  });
  const end = (e) => { pts.delete(e.pointerId); if (!pts.size) drag = null; else if (drag?.two && pts.size < 2) drag = null; };
  cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);
  cv.addEventListener('contextmenu', (e) => e.preventDefault());
  cv.addEventListener('wheel', (e) => { e.preventDefault(); V3.zoomBy(Math.exp(-e.deltaY * 0.0015)); }, { passive: false });
}
function setCam3D(mode) { if (!S.hole) return; S.camMode = S.camMode === mode ? 'auto' : mode; V3?.resetOrbit(); R.greenRead = S.camMode === 'green'; renderGreenUi(); render3DControls(); sfx.click(); }
// keep the 3D camera controls clear of the leaderboard / match board and the shot panel
function layoutCam3D() {
  const c = $('#cam3d'); if (!c) return;
  const bd = $('#board').getBoundingClientRect(), sw = $('#swing').getBoundingClientRect();
  const left = window.innerWidth - c.offsetWidth - 8;
  const under = sw.height && sw.right > left - 4; // does the shot panel reach under this column?
  const limit = (under ? sw.top : window.innerHeight - 96) - 6;
  const top = Math.max(110, (bd.height ? bd.bottom : 70) + 8);
  c.classList.remove('tight');
  if (top + c.offsetHeight > limit) c.classList.add('tight');
  c.style.top = `${Math.round(Math.max(70, Math.min(top, limit - c.offsetHeight)))}px`;
  // the free part of the screen for the 3D framing (between the top HUD and the shot panel)
  const ht = $('.hud-top').getBoundingClientRect(), info = $('#shotinfo').getBoundingClientRect(), hb = $('.hud-bottom').getBoundingClientRect();
  const bot = Math.min(sw.height ? sw.top : 1e9, info.height ? info.top : 1e9, hb.top);
  S._safe3 = { top: Math.max(60, ht.bottom + 6), bottom: Math.max(90, window.innerHeight - bot + 8) };
}
function render3DControls() {
  const on = !!S._on3;
  $('#cam3d').classList.toggle('on', on);
  if (!on) return;
  $('#c3-target').classList.toggle('sel', S.camMode === 'target');
  const tj = $('#traj3d'), noTraj = !S.hole || S.hole.mini || ['putter', 'chip'].includes(S.club);
  tj.classList.toggle('off', noTraj);
  for (const b of tj.querySelectorAll('button')) b.classList.toggle('sel', b.dataset.traj === (noTraj ? 'normal' : S.traj));
}
function init3DControls() {
  $('#c3-left').onclick = () => { V3?.orbitBy(0.45, 0); sfx.click(); };
  $('#c3-right').onclick = () => { V3?.orbitBy(-0.45, 0); sfx.click(); };
  $('#c3-target').onclick = () => setCam3D('target');
  $('#c3-reset').onclick = () => { S.camMode = 'auto'; R.greenRead = false; V3?.resetOrbit(); renderGreenUi(); render3DControls(); sfx.click(); };
  $('#minimap3d').onclick = () => setCam3D('overview');
  for (const b of $('#traj3d').querySelectorAll('button')) b.onclick = () => { if (swing.busy) return; S.traj = b.dataset.traj; sfx.click(); render3DControls(); renderShotInfo(); };
  $('#m-gfx').onclick = () => {
    const order = ['auto', 'high', 'medium', 'low']; S.gfx = order[(order.indexOf(S.gfx) + 1) % order.length]; store.set('bb_gfx', S.gfx);
    V3?.setQuality(S.gfx); updateGfxBtn();
  };
  window.addEventListener('keydown', (e) => {
    if (!S._on3 || e.target.tagName === 'INPUT') return;
    const k = e.key.toLowerCase();
    if (k === 'q') V3.orbitBy(0.2, 0); else if (k === 'e') V3.orbitBy(-0.2, 0); else if (k === 'r') $('#c3-reset').click(); else if (k === 't') setCam3D('target');
  });
  socket.on('view:request', (r) => {
    if (!isHost() || S.room?.phase !== 'lobby' || S.room.settings.view !== '3d') return;
    const d = el('div', 'view-req');
    d.innerHTML = `<div>📱 <b>${esc(r.name)}</b> asks for <b>Classic 2D</b> — 3D isn't running well on their device.</div>`;
    const yes = el('button', 'btn btn-primary', 'Switch to Classic 2D'), no = el('button', 'btn btn-ghost', 'Keep 3D');
    yes.onclick = () => { emit('room:settings', { ...S.room.settings, view: '2d' }); d.remove(); };
    no.onclick = () => d.remove();
    d.append(yes, no); document.body.appendChild(d); setTimeout(() => d.remove(), 15000);
  });
}
function updateGfxBtn() {
  const b = $('#m-gfx'); if (!b) return;
  b.classList.toggle('hidden', !is3D());
  const lvl = V3 ? ({ high: 'High', medium: 'Medium', low: 'Low' })[V3.level] : '';
  b.textContent = `🎮 3D graphics: ${S.gfx === 'auto' ? `Auto${lvl ? ` (${lvl})` : ''}` : lvl || S.gfx}`;
}
// lobby: host-only picker cards; everyone sees which view the round will use
const VIEW_ART = {
  '2d': '<svg viewBox="0 0 120 70" aria-hidden="true"><rect width="120" height="70" fill="#3f9a45"/><path d="M50 70 C 46 52 62 40 60 26 C 58 16 66 8 74 6" stroke="#7fd957" stroke-width="16" fill="none" stroke-linecap="round"/><ellipse cx="76" cy="9" rx="11" ry="7" fill="#a3ec72"/><ellipse cx="40" cy="38" rx="7" ry="4" fill="#f6e0a0"/><path d="M92 40 q8 -6 14 2 q-4 10 -14 6z" fill="#2bc3ea"/><circle cx="76" cy="9" r="1.6" fill="#111"/><line x1="76" y1="9" x2="76" y2="-1" stroke="#fff" stroke-width="1"/><circle cx="51" cy="62" r="2.4" fill="#fff"/><path d="M51 60 L72 14" stroke="#fff" stroke-width="1" stroke-dasharray="2 3"/></svg>',
  '3d': '<svg viewBox="0 0 120 70" aria-hidden="true"><defs><linearGradient id="vsky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3d8fdc"/><stop offset="1" stop-color="#cfe8f7"/></linearGradient></defs><rect width="120" height="34" fill="url(#vsky)"/><path d="M0 34 Q30 26 60 31 T120 30 V70 H0z" fill="#3f9a45"/><path d="M38 70 L54 34 L66 34 L92 70z" fill="#7fd957"/><ellipse cx="60" cy="33" rx="9" ry="2.6" fill="#a3ec72"/><line x1="61" y1="33" x2="61" y2="22" stroke="#fff" stroke-width="0.9"/><path d="M61 22 l5 1.5 -5 1.5z" fill="#ffd32a"/><path d="M14 36 q4 -10 8 0z M100 34 q5 -12 10 0z" fill="#2e6a35"/><g transform="translate(64 44)"><circle cx="0" cy="0" r="2.6" fill="#f1c27d"/><path d="M-2 2 L-3 12 L3 12 L2 2z" fill="#ff4757"/><path d="M-3 12 l-1 9 M3 12 l1 9" stroke="#2a2f3a" stroke-width="2"/><path d="M1 5 L-12 -7" stroke="#cfd6de" stroke-width="1.1"/></g><circle cx="56" cy="66" r="1.8" fill="#fff"/><path d="M56 64 Q 58 30 60 32" stroke="#fff" stroke-width="0.8" fill="none" stroke-dasharray="1.5 2"/></svg>',
};
function renderViewPick(st, host) {
  const set = st.settings, cur = set.view === '3d' ? '3d' : '2d';
  const pick = $('#view-pick'); pick.innerHTML = '';
  pick.classList.toggle('hidden', !host);
  if (host) {
    pick.appendChild(el('div', 'card-subtitle', 'Gameplay view — applies to everyone in the room'));
    const row = el('div', 'view-cards');
    for (const v of Object.values(VIEWS)) {
      const b = el('button', 'view-card' + (cur === v.id ? ' sel' : '')); b.dataset.view = v.id;
      const art = el('div', 'vc-art'); art.innerHTML = VIEW_ART[v.id];
      b.append(art, el('b', '', `${v.icon} ${v.name}`), el('small', '', v.blurb));
      if (cur === v.id) b.appendChild(el('span', 'vc-check', '✓ Selected'));
      b.onclick = () => { if (!isHost() || cur === v.id) return; sfx.click(); emit('room:settings', { ...S.room.settings, view: v.id }).then((r) => { if (r && r.ok === false && r.error) copied(r.error); }); };
      row.appendChild(b);
    }
    pick.appendChild(row);
  }
  const V = VIEWS[cur];
  const badge = $('#view-badge');
  let warn = '';
  if (cur === '3d' && (S.no3d || S.weak3d)) warn = S.no3d === 'nowebgl' ? '⚠️ This device can\'t run 3D graphics.' : '🐢 3D may be slow on this device.';
  badge.className = `view-badge v${cur}` + (warn ? ' warn' : '');
  badge.innerHTML = `<span class="vb-icon">${V.icon}</span><span><b>${V.name}</b> <small>${host ? 'You chose the view for everyone' : 'View chosen by the host — the same for every player'}</small>${warn ? `<small class="vb-warn">${warn}</small>` : ''}</span>`;
  if (warn && !host) {
    const btn = el('button', 'btn btn-ghost vb-btn', S._askedView ? '✔ Asked the host' : 'Ask host for Classic 2D');
    btn.disabled = !!S._askedView;
    btn.onclick = async () => { const r = await emit('view:request', '2d'); if (r.ok === false) copied(r.error); else { S._askedView = true; copied('Asked the host to switch to Classic 2D'); renderLobby(); } };
    badge.appendChild(btn);
  } else if (warn && host) {
    const btn = el('button', 'btn btn-ghost vb-btn', 'Switch to Classic 2D');
    btn.onclick = () => emit('room:settings', { ...S.room.settings, view: '2d' });
    badge.appendChild(btn);
  }
  if (cur === '2d') S._askedView = false;
  updateGfxBtn();
}

// =====================================================================
// BOOT
// =====================================================================
async function boot() {
  initHome(); initLobby(); initSocial(); init3DControls();
  if (location.search.includes('bbdebug')) window.__bb = { S, canShoot, me, myBall, R, emit, get swing() { return swing; }, get V3() { return V3; } }; // used by automated browser tests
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
        $('#invite-sub').textContent = `Room ${info.code} · ${MODES[info.settings.mode].emoji} ${MODES[info.settings.mode].name}${info.settings.view === '3d' ? ' · 🏌️ Immersive 3D' : ''} · with ${who}` + (info.phase !== 'lobby' ? ' (in progress — you can still join!)' : '');
        if (info.full) $('#invite-sub').textContent += ' — room is full 😢';
      } else { $('#invite-sub').textContent = `Room ${S.invite} wasn't found — it may have ended.`; }
    } catch { $('#invite-sub').textContent = `Room ${S.invite}`; }
    if (profile.name) $('#btn-join-invite').focus();
  }
  show('home');
  requestAnimationFrame(loop);
}
boot();
