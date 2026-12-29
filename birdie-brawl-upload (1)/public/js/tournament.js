// Birdie Brawl — Tournament Mode screens: hub, create form, tournament page with the live
// multi-round leaderboard, the cut announcement, the champion screen and tournament history.
// Everything is saved on the server; this device only keeps the keys that prove who you are.
const fmtPar = (n) => (n === 0 ? 'E' : n > 0 ? `+${n}` : `${n}`);
const CUT_OPTS = [['top50', 'Top 50 and ties'], ['top65', 'Top 65 and ties'], ['top70', 'Top 70 and ties'], ['half', 'Top 50% of the field'], ['custom', 'Custom number']];
const TIE_OPTS = [['playoff', 'Sudden-death playoff'], ['countback', 'Card countback'], ['share', 'Share the title']];

export function initTournaments(ctx) {
  const { $, el, esc, emit, socket, store, profile, show, enterRoom, toast, COURSES, REAL_COURSES, FULL_COURSES, confetti, sfx, sessionRoom, backToRoom, leaveRoom } = ctx;
  const T = { view: null, me: null, host: false, id: null, tab: 'mine', lastEvents: new Set() };
  const creds = () => store.get('bb-tours', {});
  const saveCred = (id, patch) => { const c = creds(); c[id] = { ...(c[id] || {}), ...patch, at: Date.now() }; store.set('bb-tours', c); };
  const cred = (id) => creds()[id] || {};
  const body = () => $('#tour-body');

  // ---------------------------------------------------------------- navigation
  function openHub(tab = 'mine') {
    T.id = null; T.view = null; T.tab = tab;
    history.replaceState(null, '', '/');
    show('tour'); renderHub();
  }
  async function openTour(id, { quiet = false } = {}) {
    id = String(id || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    const c = cred(id);
    const r = await emit('tour:view', { id, key: c.key, hostKey: c.hostKey });
    if (!r.ok) { if (!quiet) toast(r.error); return false; }
    T.id = id; T.view = r.view; T.me = r.me; T.host = !!r.host;
    if (r.me) saveCred(id, { name: r.me.name });
    history.replaceState(null, '', `/t/${id}`);
    show('tour'); renderTour();
    return true;
  }
  $('#tour-back').onclick = () => (T.id ? openHub() : show('home'));
  $('#btn-tours').onclick = () => { sfx.click(); openHub(); };

  socket.on('tour:update', (v) => {
    if (v.id !== T.id) return;
    T.view = v;
    if (T.me) { const row = v.leaderboard.find((r) => r.id === T.me.pid); if (row) T.me.status = row.status; }
    refreshMe();
    if ($('#screen-tour').classList.contains('active')) renderTour();
  });
  socket.on('tour:event', (e) => {
    if (e.id !== T.id && !cred(e.id).key) return;
    for (const ev of e.events) {
      const k = `${e.id}:${ev.type}:${ev.round || ''}:${(ev.winners || []).join()}`;
      if (T.lastEvents.has(k)) continue; T.lastEvents.add(k);
      if (ev.type === 'cut') setTimeout(() => cutOverlay(e.id), 400);
      else if (ev.type === 'complete') setTimeout(() => championOverlay(e.id), 600);
      else if (ev.type === 'roundStart') toast(`▶️ Round ${ev.round} is open — play when you're ready`);
      else if (ev.type === 'playoff') toast(`⚔️ Playoff! ${ev.names.join(' & ')} are tied`);
    }
  });
  socket.on('tour:deleted', (d) => { if (d.id === T.id) { toast('This tournament was deleted by the host.'); const c = creds(); delete c[d.id]; store.set('bb-tours', c); openHub(); } });
  async function refreshMe() {
    if (!T.id || !cred(T.id).key) return;
    const r = await emit('tour:view', { id: T.id, key: cred(T.id).key, hostKey: cred(T.id).hostKey });
    if (r.ok) { T.me = r.me; T.host = !!r.host; T.view = r.view; if ($('#screen-tour').classList.contains('active')) renderTour(); }
  }

  // ---------------------------------------------------------------- hub
  function renderHub() {
    $('#tour-title').textContent = '🏆 Tournaments';
    const b = body(); b.innerHTML = '';
    const tabs = el('div', 'seg tour-tabs');
    for (const [k, t] of [['mine', '📋 My tournaments'], ['create', '➕ Create'], ['join', '🎟️ Join with code']]) {
      const x = el('button', T.tab === k ? 'sel' : '', t); x.onclick = () => { T.tab = k; renderHub(); }; tabs.append(x);
    }
    b.append(tabs);
    if (T.tab === 'create') return b.append(createForm());
    if (T.tab === 'join') return b.append(joinForm());
    b.append(myList());
  }
  function myList() {
    const box = el('div', 'card tour-card');
    box.append(el('div', 'card-title', 'Your tournaments'));
    const ids = Object.entries(creds()).sort((a, b) => (b[1].at || 0) - (a[1].at || 0)).map(([id]) => id);
    if (!ids.length) { box.append(el('p', 'muted', 'No tournaments yet. Create one, or join with a code from a friend.')); return box; }
    const list = el('div', 'tour-list'); box.append(list);
    list.append(el('p', 'muted', 'Loading…'));
    emit('tour:list', { ids }).then((r) => {
      list.innerHTML = '';
      const found = new Set((r.list || []).map((x) => x.id));
      for (const s of r.list || []) {
        const row = el('button', 'tour-row');
        const st = s.status === 'complete' ? `🏁 Final · ${s.winners.length ? `🏆 ${s.winners.join(' & ')}` : ''}` : s.status === 'playoff' ? '⚔️ Playoff' : `Round ${s.round}/${s.rounds}${s.leader ? ` · leader ${s.leader}` : ''}`;
        row.append(el('b', '', `${s.courseEmoji} ${s.name}`), el('small', '', `${s.courseName} · ${s.entrants} players · ${st}`), el('span', 'tour-code', s.id));
        row.onclick = () => openTour(s.id);
        list.append(row);
      }
      const gone = ids.filter((id) => !found.has(id));
      if (gone.length) { const c = creds(); for (const id of gone) delete c[id]; store.set('bb-tours', c); }
      if (!list.children.length) list.append(el('p', 'muted', 'No saved tournaments found.'));
    });
    return box;
  }
  function joinForm() {
    const box = el('div', 'card tour-card');
    box.innerHTML = `<div class="card-title">Join a tournament</div>
      <form class="join-row" id="tj-form"><input id="tj-code" maxlength="6" placeholder="CODE" autocapitalize="characters" autocomplete="off" spellcheck="false"/><button class="btn btn-secondary" type="submit">Open</button></form>
      <p class="muted">Tournament codes have 6 characters. You can watch the leaderboard, then enter (until round 1 is complete).</p>`;
    const inp = box.querySelector('#tj-code');
    inp.oninput = () => { inp.value = inp.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6); };
    box.querySelector('#tj-form').onsubmit = (e) => { e.preventDefault(); if (inp.value.length === 6) openTour(inp.value); else toast('Codes are 6 characters'); };
    return box;
  }

  // ---------------------------------------------------------------- create
  function courseOptions(sel) {
    const opt = (id) => `<option value="${id}" ${id === sel ? 'selected' : ''}>${COURSES[id].emoji} ${esc(COURSES[id].name)} — par ${COURSES[id].par || 72}</option>`;
    return `<optgroup label="Championship (real layouts)">${REAL_COURSES.map(opt).join('')}</optgroup><optgroup label="Birdie Brawl originals">${FULL_COURSES.map(opt).join('')}</optgroup>`;
  }
  function createForm(prev = null, onSubmit = null) {
    const s = prev || { name: '', course: 'r_augusta', rounds: 4, holes: 18, field: 20, format: 'stroke', cut: { on: true, rule: 'half', n: 10, ties: true }, tie: 'playoff' };
    const f = el('form', 'card tour-card tour-form');
    f.innerHTML = `
      <div class="card-title">${prev ? 'Tournament settings' : 'Create a tournament'}</div>
      <label class="lbl">Tournament name<input name="name" maxlength="40" placeholder="e.g. The Friday Open" value="${esc(s.name || '')}"></label>
      <label class="lbl">Course<select name="course">${courseOptions(s.course)}</select></label>
      <div class="tour-course-info" data-info></div>
      <div class="tf-row">
        <label class="lbl">Rounds<select name="rounds">${[4, 3, 2].map((n) => `<option value="${n}" ${n === s.rounds ? 'selected' : ''}>${n} rounds${n === 4 ? ' (standard)' : ''}</option>`).join('')}</select></label>
        <label class="lbl">Holes per round<select name="holes">${[18, 9].map((n) => `<option value="${n}" ${n === s.holes ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
        <label class="lbl">Max players<input name="field" type="number" min="2" max="100" value="${s.field}"></label>
      </div>
      <div class="tf-row">
        <label class="lbl">Scoring<select name="format"><option value="stroke" ${s.format === 'stroke' ? 'selected' : ''}>Stroke play</option><option value="stableford" ${s.format === 'stableford' ? 'selected' : ''}>Stableford points</option></select></label>
        <label class="lbl">If tied for first<select name="tie">${TIE_OPTS.map(([k, t]) => `<option value="${k}" ${k === s.tie ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
      </div>
      <fieldset class="tf-cut"><legend><label><input type="checkbox" name="cuton" ${s.cut.on ? 'checked' : ''}> ✂️ Cut after round 2 (36-hole total)</label></legend><p class="muted tf-cutnote">Everyone plays rounds 1 and 2. The cut uses each player's combined score; only players who make it play rounds 3 and 4. Needs 3 or 4 rounds.</p>
        <div class="tf-row">
          <label class="lbl">Who advances<select name="cutrule">${CUT_OPTS.map(([k, t]) => `<option value="${k}" ${k === s.cut.rule ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
          <label class="lbl" data-custom>Number of players<input name="cutn" type="number" min="1" max="100" value="${s.cut.n}"></label>
          <label class="lbl tf-check"><input type="checkbox" name="cutties" ${s.cut.ties !== false ? 'checked' : ''}> Ties at the line advance</label>
        </div>
      </fieldset>
      ${prev ? '' : `<label class="lbl tf-check"><input type="checkbox" name="play" checked> I'm playing too (as ${esc(profile.name || 'Golfer')})</label>`}
      <button class="btn btn-primary btn-xl" type="submit">${prev ? 'Save settings' : 'Create tournament 🏆'}</button>
      <p class="err" data-err></p>`;
    const q = (n) => f.querySelector(`[name="${n}"]`);
    const sync = () => {
      const few = +q('rounds').value < 3; q('cuton').disabled = few; if (few) q('cuton').checked = false;
      f.querySelector('[data-custom]').classList.toggle('hidden', q('cutrule').value !== 'custom');
      f.querySelector('.tf-cut').classList.toggle('off', !q('cuton').checked);
      const c = COURSES[q('course').value];
      f.querySelector('[data-info]').innerHTML = c ? `${c.real ? `<b>Based on</b> the layout of the course in ${esc(c.location)} — hand-placed approximation. ` : ''}${esc(c.blurb || '')}${c.yards ? ` <i>${c.yards.toLocaleString()} yd · par ${c.par}</i>` : ''}` : '';
    };
    f.onchange = sync; sync();
    f.onsubmit = async (e) => {
      e.preventDefault();
      const settings = {
        name: q('name').value, course: q('course').value, rounds: +q('rounds').value, holes: +q('holes').value, field: +q('field').value, format: q('format').value, tie: q('tie').value,
        cut: { on: q('cuton').checked, rule: q('cutrule').value, n: +q('cutn').value, ties: q('cutties').checked },
      };
      if (onSubmit) return onSubmit(settings, f.querySelector('[data-err]'));
      const play = q('play')?.checked;
      if (play && !profile.name) { f.querySelector('[data-err]').textContent = 'Set your name on the home screen first.'; return; }
      const r = await emit('tour:create', { settings, name: profile.name, color: profile.avatar.color, play });
      if (!r.ok) { f.querySelector('[data-err]').textContent = r.error; return; }
      saveCred(r.id, { hostKey: r.hostKey, key: r.key, pin: r.pin, name: profile.name });
      sfx.fanfare?.();
      await openTour(r.id);
      if (r.pin) credentialsNotice(r.pin);
    };
    return f;
  }

  // ---------------------------------------------------------------- tournament page
  function statusLine(v) {
    if (v.status === 'complete') return v.resultText || '🏁 Final';
    if (v.status === 'playoff') return `⚔️ Sudden-death playoff — ${v.playoff.ids.map((id) => v.leaderboard.find((r) => r.id === id)?.name).join(' vs ')}`;
    const played = v.leaderboard.filter((r) => r.status === 'active' && r.rounds[v.round - 1]?.done).length, act = v.leaderboard.filter((r) => r.status === 'active').length;
    return `🏌️ Round ${v.round} of ${v.rounds} in progress — ${played}/${act} cards in${v.round === 1 ? ' · entries open' : ''}`;
  }
  function renderTour() {
    const v = T.view; if (!v) return;
    $('#tour-title').textContent = `🏆 ${v.name}`;
    const b = body(); b.innerHTML = '';
    const c = COURSES[v.course];
    // intro: course & tournament information
    const intro = el('div', 'card tour-intro');
    intro.innerHTML = `<div class="ti-head"><div><div class="ti-course">${v.courseEmoji} ${esc(v.courseName)}</div>
      <div class="muted">${v.basedOn ? `Layout based on the course in ${esc(v.basedOn)} · ` : ''}${v.holes} holes/round · par ${v.coursePar}${v.courseYards && v.holes === 18 ? ` · ${v.courseYards.toLocaleString()} yd` : ''}</div></div>
      <button class="tour-code-big" title="Copy invite link">${v.id}<small>tap to invite</small></button></div>
      <div class="ti-facts"><span>🔁 ${v.rounds} rounds</span><span>🧮 ${esc(v.formatLabel)}</span><span>✂️ ${esc(v.cutLabel)}</span><span>🤝 Ties: ${esc(v.tieLabel)}</span><span>👥 ${v.entrants}/${v.field}</span></div>
      ${c?.sig ? `<div class="ti-sig">⭐ ${esc(c.sig.text)}</div>` : ''}
      <div class="ti-status">${esc(statusLine(v))}</div>`;
    intro.querySelector('.tour-code-big').onclick = () => copyLink(v.id);
    b.append(intro);
    // actions
    b.append(actionsCard(v));
    if (v.cutInfo?.applied && v.cut.on) {
      const cb = el('div', 'card cut-banner');
      const meRow = T.me && v.leaderboard.find((r) => r.id === T.me.pid);
      cb.innerHTML = `✂️ <b>36-hole cut: ${esc(v.cutInfo.rule)}</b> — line at <b>${v.cutInfo.format === 'stableford' ? `${v.cutInfo.line} pts` : fmtPar(v.cutInfo.line)}</b>. ${v.cutInfo.made} made it, ${v.cutInfo.missed} missed.${meRow ? ` <span class="${meRow.status === 'cut' ? 'bad' : 'good'}">${meRow.status === 'cut' ? 'You missed the cut.' : meRow.status === 'active' ? 'You made the cut! ✅' : ''}</span>` : ''}`;
      b.append(cb);
    }
    b.append(leaderboardCard(v));
    if (v.status === 'playoff' && v.playoff.holes.length) {
      const pc = el('div', 'card'); pc.append(el('div', 'card-title', '⚔️ Playoff holes'));
      const names = (id) => esc(v.leaderboard.find((r) => r.id === id)?.name || '?');
      pc.innerHTML += v.playoff.holes.map((h, i) => `<div class="muted">#${i + 1} (hole ${h.hole + 1}): ${Object.entries(h.scores).map(([id, s]) => `${names(id)} ${s}`).join(' · ') || 'in progress'}</div>`).join('');
      b.append(pc);
    }
    if (T.host) b.append(hostCard(v));
    const lg = el('div', 'card tour-log'); lg.append(el('div', 'card-title', '📰 Tournament history'));
    for (const e of [...v.log].reverse()) lg.append(el('div', 'tl-row', `${new Date(e.t).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })} · ${e.text}`));
    b.append(lg);
  }
  function copyLink(id) {
    const url = `${location.origin}/t/${id}`;
    if (navigator.share) navigator.share({ title: 'Birdie Brawl tournament', text: `Join my golf tournament! Code ${id}`, url }).catch(() => {});
    else navigator.clipboard?.writeText(url).then(() => toast('Invite link copied!'), () => prompt('Invite link:', url));
  }
  function actionsCard(v) {
    const a = el('div', 'card tour-actions');
    const me = T.me;
    if (!me) {
      if (v.status === 'complete') a.append(el('p', 'muted', 'This tournament is finished.'));
      else if (v.round > 1 || v.cutInfo?.applied) a.append(el('p', 'muted', 'Entries closed after round 1 — you can follow the leaderboard live.'));
      else if (v.entrants >= v.field) a.append(el('p', 'muted', 'The field is full.'));
      else {
        const nm = el('input', 'tour-name'); nm.maxLength = 16; nm.placeholder = 'Your name'; nm.value = profile.name || '';
        const go = el('button', 'btn btn-primary btn-xl', 'Enter the tournament ✍️');
        a.append(nm);
        go.onclick = async () => {
          const n = nm.value.trim();
          if (!n) { toast('Type your name first'); nm.focus(); return; }
          profile.name = n.slice(0, 16); store.set('bb-profile', profile); const hi = $('#name-input'); if (hi) hi.value = profile.name;
          const r = await emit('tour:enter', { id: v.id, name: profile.name, color: profile.avatar.color, key: cred(v.id).key });
          if (!r.ok) return toast(r.error);
          saveCred(v.id, { key: r.key, pin: r.pin || cred(v.id).pin, name: profile.name });
          T.me = r.me; T.view = r.view; renderTour(); if (r.pin) credentialsNotice(r.pin);
        };
        a.append(go);
      }
      // rejoin from another device
      const rj = el('details', 'rejoin'); rj.innerHTML = `<summary>Already entered on another device?</summary><form class="join-row"><input name="n" maxlength="16" placeholder="Name" value="${esc(profile.name || '')}"><input name="p" maxlength="4" inputmode="numeric" placeholder="PIN"><button class="btn btn-secondary">Rejoin</button></form>`;
      rj.querySelector('form').onsubmit = async (e) => {
        e.preventDefault();
        const r = await emit('tour:rejoin', { id: v.id, name: rj.querySelector('[name=n]').value, pin: rj.querySelector('[name=p]').value });
        if (!r.ok) return toast(r.error);
        saveCred(v.id, { key: r.key, name: r.me.name }); T.me = r.me; T.host = !!r.host; T.view = r.view; renderTour(); toast(`Welcome back, ${r.me.name}! Your scores are restored.`);
      };
      a.append(rj);
      return a;
    }
    const row = v.leaderboard.find((r) => r.id === me.pid);
    const sr = sessionRoom?.();
    if (sr && sr.tour?.id === v.id) {
      const back = el('button', 'btn btn-secondary', `↩️ Back to your session room (${sr.code})`); back.onclick = () => backToRoom(); a.append(back);
      const lv = el('button', 'btn btn-ghost', 'Leave session'); lv.onclick = async () => { await leaveRoom(); show('tour'); renderTour(); }; a.append(lv);
    }
    a.append(el('div', 'ta-me', `You: ${me.name} · ${row?.started ? `${row.posLabel} · ${v.format === 'stableford' ? `${row.pts} pts` : fmtPar(row.toPar)} · ${row.roundStatus}` : 'not started yet'}${me.status === 'cut' ? ' · MISSED CUT' : ''}`));
    if (me.status === 'cut') a.append(el('p', 'muted', 'You missed the cut — your round 1 and 2 scores stay on the leaderboard. Only the host can reinstate you or restart.'));
    else if (v.status === 'complete') a.append(el('p', 'muted', 'Tournament complete — see the final standings below.'));
    else if (v.status === 'playoff' && !v.playoff.ids.includes(me.pid)) a.append(el('p', 'muted', 'Playoff in progress — watch the leaderboard.'));
    else if (me.pending?.length || v.status === 'playoff') {
      const n = me.pending.length;
      const lab = v.status === 'playoff' ? '⚔️ Play the playoff hole' : n === v.holes ? `▶️ Play round ${v.round}` : `▶️ Continue round ${v.round} (${n} hole${n > 1 ? 's' : ''} left)`;
      const go = el('button', 'btn btn-primary btn-xl', lab); go.onclick = () => play(v.id); a.append(go);
      a.append(el('p', 'muted', v.status === 'playoff' ? 'All tied players must be in the same session.' : 'Play now, or come back later — every hole is saved as soon as you hole out.'));
    } else a.append(el('p', 'muted', `✅ Your round ${v.round} card is in. The next round opens when everyone has finished${T.host ? ' (or you close the round).' : '.'}`));
    for (const s of v.sessions || []) {
      const live = el('div', 'ta-session', `🟢 Session ${s.code}: ${s.players.join(', ')}${s.hole != null ? ` · on hole ${s.hole + 1}` : ' · waiting to tee off'}`);
      if (me.status === 'active' && v.status !== 'complete' && !s.full && sr?.code !== s.code) { const j = el('button', 'btn btn-ghost', 'Join'); j.onclick = () => play(v.id, s.code); live.append(j); }
      a.append(live);
    }
    const pin = cred(v.id).pin;
    if (pin) { const p = el('details', 'rejoin'); p.innerHTML = `<summary>🔐 Your rejoin PIN</summary><p>Name <b>${esc(me.name)}</b> · PIN <b class="pin">${esc(pin)}</b> — use these to continue on another device.</p>`; a.append(p); }
    return a;
  }
  async function play(id, room) {
    const r = await emit('tour:play', { id, key: cred(id).key, avatar: profile.avatar, room });
    if (!r.ok) return toast(r.error);
    enterRoom(r);
  }
  function leaderboardCard(v) {
    const card = el('div', 'card tour-lb');
    card.append(el('div', 'card-title', `📊 Leaderboard${v.status === 'complete' ? ' — final' : ''}`));
    const wrap = el('div', 'lb-scroll');
    const stb = v.format === 'stableford';
    let html = `<table class="lb"><thead><tr><th>Pos</th><th class="lb-name">Player</th>${Array.from({ length: v.rounds }, (_, i) => `<th class="${i + 1 === v.round && v.status !== 'complete' ? 'cur' : ''}">R${i + 1}</th>`).join('')}<th>Tot</th><th>${stb ? 'Pts' : 'To par'}</th><th>Behind</th><th>Status</th></tr></thead><tbody>`;
    // projected cut line during rounds 1 and 2 (cumulative score)
    let cutAfter = -1;
    if (v.cut.on && v.round <= 2 && v.rounds > 2 && !v.cutInfo?.applied) {
      const act = v.leaderboard.filter((r) => r.status === 'active' && r.started);
      const N = v.cut.rule === 'custom' ? v.cut.n : v.cut.rule === 'half' ? Math.ceil(v.leaderboard.filter((r) => r.status === 'active').length / 2) : +v.cut.rule.slice(3);
      if (N < act.length) { const line = act[N - 1]; const key = (r) => (stb ? -r.pts : r.toPar); const last = v.cut.ties !== false ? act.filter((r) => key(r) <= key(line)).pop() : line; cutAfter = v.leaderboard.indexOf(last); }
    }
    v.leaderboard.forEach((r, i) => {
      const mine = T.me && r.id === T.me.pid;
      const cls = [mine ? 'me' : '', r.status !== 'active' ? 'out' : '', r.winner ? 'win' : ''].join(' ');
      const rs = r.rounds.map((x, k) => `<td class="${k + 1 === v.round && v.status !== 'complete' ? 'cur' : ''}">${x ? (stb ? x.pts : x.s) + (x.done ? '' : `<sup>${x.thru}</sup>`) : '–'}</td>`).join('');
      const behind = r.behind == null ? '' : r.behind === 0 ? '—' : stb ? `${r.behind}` : `${r.behind}`;
      html += `<tr class="${cls}"><td class="pos">${r.winner ? '🏆' : esc(r.posLabel)}${r.status === 'cut' && r.cutPos ? `<small class="cutpos" title="Position after 36 holes">${esc(r.cutPos)}</small>` : ''}</td><td class="lb-name"><i style="background:${esc(r.color)}"></i>${esc(r.name)}${r.cut === 'CUT MADE' ? ' <small class="good">✓ cut</small>' : ''}</td>${rs}<td>${r.started ? (stb ? r.pts : r.strokes) : '–'}</td><td class="tp ${!stb && r.toPar < 0 ? 'under' : ''}">${r.started ? (stb ? `${r.pts}` : fmtPar(r.toPar)) : '–'}</td><td>${behind}</td><td class="st">${esc(r.cut === 'MISSED CUT' ? 'MISSED CUT' : r.roundStatus)}</td></tr>`;
      if (i === cutAfter) html += `<tr class="cutline"><td colspan="${6 + v.rounds}">✂️ projected cut (${esc(v.cutLabel)})</td></tr>`;
    });
    html += '</tbody></table>';
    wrap.innerHTML = html;
    if (!v.leaderboard.length) wrap.innerHTML = '<p class="muted">No entrants yet — share the code!</p>';
    card.append(wrap);
    return card;
  }
  function hostCard(v) {
    const h = el('div', 'card tour-host');
    h.append(el('div', 'card-title', '👑 Host controls'));
    const act = async (action, extra = {}, confirmMsg) => {
      if (confirmMsg && !confirm(confirmMsg)) return;
      const r = await emit('tour:host', { id: v.id, hostKey: cred(v.id).hostKey, key: cred(v.id).key, action, ...extra });
      if (!r.ok) return toast(r.error);
      if (r.deleted) { const c = creds(); delete c[v.id]; store.set('bb-tours', c); return openHub(); }
      T.view = r.view; renderTour();
    };
    const btns = el('div', 'th-btns');
    const add = (t, fn, cls = 'btn btn-ghost') => { const x = el('button', cls, t); x.onclick = fn; btns.append(x); };
    if (v.status === 'open' || v.status === 'playing') add(`⏹️ Close round ${v.round}`, () => act('close', {}, `Close round ${v.round} now? Unplayed holes count as pick-ups (par + 5)${v.round === 1 ? ' and anyone who has not teed off is withdrawn' : ''}.`));
    if (v.status === 'playoff') { add('🧮 Settle on countback', () => act('resolve', { how: 'countback' }, 'Decide the winner on countback instead of the playoff?')); add('🤝 Share the title', () => act('resolve', { how: 'share' }, 'Make the tied players co-champions?')); }
    add('⚙️ Settings', () => { const f = createForm(v, async (s, err) => { const r = await emit('tour:host', { id: v.id, hostKey: cred(v.id).hostKey, key: cred(v.id).key, action: 'settings', settings: s }); if (!r.ok) { err.textContent = r.error; return; } T.view = r.view; renderTour(); }); h.append(f); f.scrollIntoView({ behavior: 'smooth' }); });
    add('🔄 Restart', () => act('restart', {}, 'Restart the tournament? ALL scores are cleared and cut players are back in.'));
    add('🗑️ Delete', () => act('delete', {}, 'Delete this tournament and its history for everyone?'), 'btn btn-ghost danger');
    h.append(btns);
    const pl = el('details', 'th-players'); pl.innerHTML = '<summary>Manage players</summary>';
    for (const r of v.leaderboard) {
      const d = el('div', 'th-p', `${r.name} · ${r.status}`);
      if (r.status === 'cut') { const x = el('button', 'btn btn-ghost', 'Reinstate'); x.onclick = () => act('reinstate', { pid: r.id }); d.append(x); }
      const x = el('button', 'btn btn-ghost danger', 'Remove'); x.onclick = () => act('remove', { pid: r.id }, `Remove ${r.name} and all their scores?`); d.append(x);
      pl.append(d);
    }
    h.append(pl);
    return h;
  }

  // ---------------------------------------------------------------- announcements
  function overlay(html, onClose) {
    const ov = el('div', 'tour-ov'); const card = el('div', 'ov-card'); card.innerHTML = html;
    const ok = el('button', 'btn btn-primary', 'Continue'); ok.onclick = () => { ov.remove(); onClose?.(); };
    card.append(ok); ov.append(card); document.body.append(ov);
  }
  async function getView(id) { if (T.view?.id === id) return T.view; const r = await emit('tour:view', { id, key: cred(id).key }); return r.ok ? r.view : null; }
  async function cutOverlay(id) {
    const v = await getView(id); if (!v?.cutInfo) return;
    const mine = cred(id).key && v.leaderboard.find((r) => r.name === cred(id).name);
    const top = v.leaderboard.filter((r) => r.status === 'active').slice(0, 5);
    overlay(`<div class="ov-title">✂️ The Cut</div><div class="ov-sub">${esc(v.name)} · after round 2 (36 holes) · ${esc(v.cutInfo.rule)}</div>
      <div class="cut-line">Cut line: <b>${v.cutInfo.format === 'stableford' ? `${v.cutInfo.line} pts` : fmtPar(v.cutInfo.line)}</b><br>${v.cutInfo.made} made the cut · ${v.cutInfo.missed} missed</div>
      ${mine ? `<div class="cut-you ${mine.status === 'cut' ? 'bad' : 'good'}">${mine.status === 'cut' ? '❌ MISSED CUT' : '✅ CUT MADE'}</div>` : ''}
      <div class="res-list">${top.map((r) => `<div class="res-row"><span class="rk">${esc(r.posLabel)}</span><span class="nm">${esc(r.name)}</span><span class="tot">${v.format === 'stableford' ? r.pts : fmtPar(r.toPar)}</span></div>`).join('')}</div>`);
    sfx.whoosh?.();
  }
  async function championOverlay(id) {
    const v = await getView(id); if (!v || v.status !== 'complete') return;
    const w = v.leaderboard.filter((r) => r.winner);
    const podium = v.leaderboard.filter((r) => r.status === 'active').slice(0, 10);
    overlay(`<div class="ov-title">🏆 ${w.length > 1 ? 'Co-champions!' : 'Champion!'}</div><div class="ov-sub">${esc(v.name)} · ${esc(v.courseName)}</div>
      <div class="champ">${w.map((r) => esc(r.name)).join(' & ')}<small>${v.format === 'stableford' ? `${w[0]?.pts} pts` : `${w[0]?.strokes} (${fmtPar(w[0]?.toPar || 0)})`}</small></div>
      <div class="res-list">${podium.map((r) => `<div class="res-row"><span class="rk">${r.winner ? '🏆' : esc(r.posLabel)}</span><span class="nm">${esc(r.name)}</span><span class="tot">${r.rounds.map((x) => (x ? (v.format === 'stableford' ? x.pts : x.s) : '–')).join(' · ')} = ${v.format === 'stableford' ? r.pts : `${r.strokes} (${fmtPar(r.toPar)})`}</span></div>`).join('')}</div>`);
    confetti?.(4000); sfx.fanfare?.();
  }
  function credentialsNotice(pin) {
    overlay(`<div class="ov-title">🔐 You're entered!</div><div class="ov-sub">This device remembers you automatically.</div>
      <p>To continue on another phone or computer, open the tournament and use <b>Rejoin</b> with your name and PIN:</p><div class="pin-big">${esc(pin)}</div>`);
  }
  // after a session: show the tournament leaderboard right away
  async function afterSession(res) {
    const v = res.tour; if (!v) return;
    T.id = v.id; T.view = v;
    await refreshMe();
    show('tour'); renderTour();
  }
  // invite link /t/CODE
  const m = location.pathname.match(/^\/t\/([A-Za-z0-9]{6})/);
  if (m) setTimeout(() => openTour(m[1]), 50);
  return { openHub, openTour, afterSession, current: () => T };
}
