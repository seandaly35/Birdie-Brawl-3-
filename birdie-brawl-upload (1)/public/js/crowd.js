// Birdie Brawl — tournament galleries renderer (grandstands, tents, towers, boards, ropes, crowds).
// Built for speed: spectators live in a flat Float32Array, are bucketed into a grid so only what's
// on screen is touched, drawn in a handful of batched paths (one per shirt colour), and use
// level-of-detail: coloured dots when zoomed out, heads/shoulders/arms when zoomed in.
// Visual only — nothing here interacts with the ball.
import { buildGallery, EVENT_NAME } from '/shared/gallery.js';

const TAU = Math.PI * 2;
const SHIRTS = ['#ffffff', '#1e3a8a', '#dc2626', '#60a5fa', '#16a34a', '#facc15', '#f472b6', '#111827', '#9ca3af', '#f97316', '#0ea5e9', '#a855f7', '#e5e7eb', '#0f766e'];
const SKIN = ['#f1c27d', '#e0ac69', '#c68642', '#8d5524', '#ffdbac'];
const CELL = 24;

export class Crowd {
  constructor() { this.G = null; this.events = []; this.boardData = []; this.low = false; this.ft = []; }
  setHole(h, quality) {
    this.h = h;
    this.G = buildGallery(h, { quality });
    this.events = [];
    const P = this.G.people, b = new Map();
    for (let i = 0; i < P.length; i += 6) { const k = `${Math.floor(P[i] / CELL)},${Math.floor(P[i + 1] / CELL)}`; let a = b.get(k); if (!a) b.set(k, (a = [])); a.push(i); }
    this.buckets = b;
  }
  // a crowd reaction: level 1 applause · 2 cheer · 3 roar (standing ovation). Same trigger on every client.
  react(level, x, y, now, dur) {
    this.events.push({ level, x, y, t0: now, dur: dur || 1.6 + level * 0.9 });
    if (this.events.length > 6) this.events.shift();
  }
  intensity(x, y, now) {
    let I = 0;
    for (const e of this.events) {
      const u = now - e.t0; if (u < 0 || u > e.dur) continue;
      const env = Math.min(1, u / 0.15) * (u > e.dur * 0.6 ? 1 - (u - e.dur * 0.6) / (e.dur * 0.4) : 1);
      const d = e.x === undefined ? 0 : Math.hypot(x - e.x, y - e.y);
      const fall = Math.max(e.level >= 3 ? 0.55 : e.level === 2 ? 0.25 : 0.08, 1 - d / (60 + e.level * 40));
      I = Math.max(I, env * fall * (0.45 + e.level * 0.2));
    }
    return I;
  }
  frameTime(dt) { // adaptive quality: drop crowd detail on slow devices
    this.ft.push(dt); if (this.ft.length > 90) this.ft.shift();
    if (this.ft.length === 90) { const avg = this.ft.reduce((a, b) => a + b, 0) / 90; if (avg > 0.026) this.low = true; else if (avg < 0.017) this.low = false; }
  }
  inView(x, y, v, m = 30) { return x > v.x0 - m && x < v.x1 + m && y > v.y0 - m && y < v.y1 + m; }

  // ---------- below the crowd: walkways, ropes, stand frames, boats ----------
  drawBase(ctx, v, s, t) {
    const G = this.G; if (!G) return;
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(196,170,128,0.55)'; ctx.lineWidth = 2.4;
    for (const w of G.walks) { if (!w.some(([x, y]) => this.inView(x, y, v))) continue; ctx.beginPath(); w.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.stroke(); }
    for (const b of G.boats) if (this.inView(b.x, b.y, v)) this.boat(ctx, b, t);
    for (const st of G.stands) if (this.inView(st.x, st.y, v, st.w)) this.standBase(ctx, st, s);
    // gallery ropes with stakes
    ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = Math.max(0.12, 1 / s);
    for (const r of G.ropes) {
      if (!r.some(([x, y]) => this.inView(x, y, v))) continue;
      ctx.beginPath(); r.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.stroke();
    }
    if (s > 3) { ctx.fillStyle = '#e8e8e8'; for (const r of G.ropes) for (let i = 0; i < r.length; i += 2) { const [x, y] = r[i]; if (this.inView(x, y, v, 2)) ctx.fillRect(x - 0.12, y - 0.12, 0.24, 0.24); } }
    ctx.lineCap = 'butt';
  }
  standBase(ctx, st, s) {
    ctx.save(); ctx.translate(st.x, st.y); ctx.rotate(st.a - Math.PI / 2); // local: x across, +y toward the action
    const w = st.w, d = st.d;
    ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(-w / 2 + 1.5, -d / 2 + 1.5, w, d);
    if (st.float) { ctx.fillStyle = '#25506e'; ctx.fillRect(-w / 2 - 1, -d / 2 - 1, w + 2, d + 2); ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.lineWidth = 0.3; ctx.strokeRect(-w / 2 - 1.6, -d / 2 - 1.6, w + 3.2, d + 3.2); }
    ctx.fillStyle = '#5b6270'; ctx.fillRect(-w / 2, -d / 2, w, d);
    const rows = st.rows, rh = (d - 1.6) / rows;
    for (let r = 0; r < rows; r++) { ctx.fillStyle = r % 2 ? '#8a93a3' : '#a9b1bf'; ctx.fillRect(-w / 2 + 0.3, d / 2 - 1.6 - (r + 1) * rh + 0.1, w - 0.6, rh - 0.2); }
    ctx.fillStyle = '#1b4d2e'; ctx.fillRect(-w / 2, d / 2 - 1.2, w, 1.2); // sponsor fascia
    if (s > 2.2) { ctx.fillStyle = '#fff'; ctx.font = 'bold 0.8px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; for (let x = -w / 2 + 7; x < w / 2 - 3; x += 14) ctx.fillText(st.sponsor, x, d / 2 - 0.6); ctx.textBaseline = 'alphabetic'; }
    ctx.restore();
  }
  standTop(ctx, st) {
    if (!st.roof) return;
    ctx.save(); ctx.translate(st.x, st.y); ctx.rotate(st.a - Math.PI / 2);
    ctx.fillStyle = 'rgba(0,0,0,0.2)'; ctx.fillRect(-st.w / 2 + 1, -st.d / 2 + 1, st.w, st.d * 0.4);
    ctx.fillStyle = '#f4f4f4'; ctx.fillRect(-st.w / 2 - 0.5, -st.d / 2 - 0.5, st.w + 1, st.d * 0.4);
    ctx.strokeStyle = 'rgba(0,0,0,0.15)'; ctx.lineWidth = 0.2; for (let x = -st.w / 2; x < st.w / 2; x += 3) { ctx.beginPath(); ctx.moveTo(x, -st.d / 2 - 0.5); ctx.lineTo(x, -st.d / 2 + st.d * 0.4 - 0.5); ctx.stroke(); }
    ctx.restore();
  }
  boat(ctx, b, t) {
    const bob = Math.sin(t * 1.3 + b.x) * 0.15;
    ctx.save(); ctx.translate(b.x, b.y + bob); ctx.rotate(b.a);
    const L = b.kind === 'yacht' ? 9 : 6, W = b.kind === 'yacht' ? 3 : 2.2;
    ctx.strokeStyle = 'rgba(255,255,255,0.45)'; ctx.lineWidth = 0.25; ctx.beginPath(); ctx.ellipse(0, 0, L * 0.65, W * 0.9, 0, 0, TAU); ctx.stroke();
    ctx.fillStyle = 'rgba(0,0,0,0.2)'; ctx.beginPath(); ctx.ellipse(0.6, 0.6, L / 2, W / 2, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = b.kind === 'yacht' ? '#f8fafc' : '#1d4ed8';
    ctx.beginPath(); ctx.moveTo(-L / 2, -W / 2); ctx.lineTo(L / 2 - 1.5, -W / 2); ctx.lineTo(L / 2, 0); ctx.lineTo(L / 2 - 1.5, W / 2); ctx.lineTo(-L / 2, W / 2); ctx.closePath(); ctx.fill();
    ctx.fillStyle = b.kind === 'yacht' ? '#cbd5e1' : '#e5e7eb'; ctx.fillRect(-L / 2 + 1.2, -W / 2 + 0.5, L * 0.45, W - 1);
    ctx.restore();
  }

  // ---------- the people ----------
  drawPeople(ctx, v, s, t) {
    const G = this.G; if (!G || !G.count) return;
    const P = G.people, low = this.low;
    const detail = s >= 2.4 && !low, fine = s >= 6 && !low;
    const minSz = 1.7 / s; // spectators never shrink below ~2px, so galleries stay visible zoomed out
    const bx0 = Math.floor((v.x0 - 4) / CELL), bx1 = Math.floor((v.x1 + 4) / CELL), by0 = Math.floor((v.y0 - 4) / CELL), by1 = Math.floor((v.y1 + 4) / CELL);
    const paths = SHIRTS.map(() => new Path2D()), heads = SKIN.map(() => new Path2D()), arms = new Path2D(), towels = new Path2D();
    let n = 0;
    const anyEvent = this.events.length > 0;
    for (let cx = bx0; cx <= bx1; cx++) for (let cy = by0; cy <= by1; cy++) {
      const list = this.buckets.get(`${cx},${cy}`); if (!list) continue;
      for (const i of list) {
        let x = P[i], y = P[i + 1];
        if (x < v.x0 - 2 || x > v.x1 + 2 || y < v.y0 - 2 || y > v.y1 + 2) continue;
        n++;
        const ph = P[i + 3], seated = P[i + 4] === 1, face = P[i + 5];
        const I = anyEvent ? this.intensity(x, y, t) : 0;
        if (!low) {
          if (!seated) x += Math.sin(t * 0.9 + ph) * 0.07;                         // shifting weight
          if (I > 0.05) y -= Math.abs(Math.sin(t * 9 + ph * 3)) * (seated ? 0.18 : 0.35) * I; // jumping / leaping up
        }
        const grow = seated ? (I > 0.35 ? 1.12 : 1) : 1;                           // seated fans stand up for big moments
        if (!detail) {
          const sz = Math.max(minSz, 0.75 * grow);
          paths[P[i + 2]].rect(x - sz / 2, y - sz / 2, sz, sz);
          continue;
        }
        const sw = 0.42 * grow, sh = 0.3 * grow; // shoulders (seen from above), head on top
        const ca = Math.cos(face + Math.PI / 2), sa = Math.sin(face + Math.PI / 2);
        if (fine) { paths[P[i + 2]].moveTo(x + sw, y); paths[P[i + 2]].ellipse(x, y, sw, sh, face + Math.PI / 2, 0, TAU); }
        else paths[P[i + 2]].rect(x - sw, y - sw * 0.7, sw * 2, sw * 1.4);
        const hk = Math.floor(ph * 0.8) % SKIN.length, hr = 0.2 * grow;
        if (fine) { heads[hk].moveTo(x + hr, y); heads[hk].arc(x, y, hr, 0, TAU); } else heads[hk].rect(x - hr, y - hr, hr * 2, hr * 2);
        if (fine) {
          // arms: clapping in front, or thrown up when the crowd goes wild; a few wave towels
          const clap = I > 0.08 || (ph > 5.9 && Math.sin(t * 0.7 + ph) > 0.6);
          if (clap) {
            const up = I > 0.4, k = up ? 0.75 : 0.42, osc = Math.sin(t * (up ? 6 : 14) + ph) * 0.08;
            const fx = Math.cos(face), fy = Math.sin(face);
            for (const sd of [-1, 1]) { arms.moveTo(x + ca * sw * 0.8 * sd, y + sa * sw * 0.8 * sd); arms.lineTo(x + fx * k + ca * (0.12 + osc) * sd, y + fy * k + sa * (0.12 + osc) * sd); }
            if (up && ph > 5.2) towels.rect(x + fx * 0.8 - 0.15, y + fy * 0.8 - 0.15 + Math.sin(t * 10 + ph) * 0.1, 0.3, 0.3);
          }
        }
      }
    }
    for (let k = 0; k < SHIRTS.length; k++) { ctx.fillStyle = SHIRTS[k]; ctx.fill(paths[k]); }
    if (detail) for (let k = 0; k < SKIN.length; k++) { ctx.fillStyle = SKIN[k]; ctx.fill(heads[k]); }
    if (fine) { ctx.strokeStyle = 'rgba(240,200,150,0.95)'; ctx.lineWidth = 0.1; ctx.stroke(arms); ctx.fillStyle = '#fff'; ctx.fill(towels); }
    this.drawnLast = n;
  }

  // ---------- on top: roofs, tents, towers, boards ----------
  drawTop(ctx, v, s, t) {
    const G = this.G; if (!G) return;
    for (const st of G.stands) if (this.inView(st.x, st.y, v, st.w)) this.standTop(ctx, st);
    for (const tn of G.tents) if (this.inView(tn.x, tn.y, v, 20)) this.tent(ctx, tn, s, t);
    for (const tw of G.towers) if (this.inView(tw.x, tw.y, v, 10)) this.tower(ctx, tw, t);
    for (const b of G.boards) if (this.inView(b.x, b.y, v, 20)) this.board(ctx, b, s);
  }
  tent(ctx, tn, s, t) {
    ctx.save(); ctx.translate(tn.x, tn.y); ctx.rotate(tn.a - Math.PI / 2);
    const w = tn.w, d = tn.d;
    ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(-w / 2 + 1.5, -d / 2 + 1.5, w, d);
    if (tn.kind === 'suite') { // two-storey corporate suites with a glass front facing the course
      ctx.fillStyle = '#f1f5f9'; ctx.fillRect(-w / 2, -d / 2, w, d);
      ctx.fillStyle = '#1e293b'; ctx.fillRect(-w / 2 + 0.5, d / 2 - 2.2, w - 1, 1.8);
      ctx.fillStyle = 'rgba(147,197,253,0.65)'; for (let x = -w / 2 + 0.8; x < w / 2 - 1; x += 2.4) ctx.fillRect(x, d / 2 - 2, 2, 1.4);
      ctx.strokeStyle = '#cbd5e1'; ctx.lineWidth = 0.2; for (let x = -w / 2; x <= w / 2; x += w / 4) { ctx.beginPath(); ctx.moveTo(x, -d / 2); ctx.lineTo(x, d / 2); ctx.stroke(); }
      if (s > 2.5) { ctx.fillStyle = '#b8860b'; ctx.font = 'bold 1.2px system-ui'; ctx.textAlign = 'center'; ctx.fillText('VIP SUITES', 0, -d / 2 + 2.2); }
    } else { // white hospitality marquee with peaked roofs
      ctx.fillStyle = '#fafafa'; ctx.fillRect(-w / 2, -d / 2, w, d);
      const peaks = Math.max(1, Math.round(w / 6.5)), pw = w / peaks;
      for (let i = 0; i < peaks; i++) {
        const x0 = -w / 2 + i * pw;
        ctx.fillStyle = '#e5e7eb'; ctx.beginPath(); ctx.moveTo(x0, -d / 2); ctx.lineTo(x0 + pw / 2, 0); ctx.lineTo(x0, d / 2); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#d1d5db'; ctx.beginPath(); ctx.moveTo(x0 + pw, -d / 2); ctx.lineTo(x0 + pw / 2, 0); ctx.lineTo(x0 + pw, d / 2); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#9ca3af'; ctx.beginPath(); ctx.arc(x0 + pw / 2, 0, 0.25, 0, TAU); ctx.fill();
      }
      ctx.fillStyle = '#1b4d2e'; ctx.fillRect(-w / 2, d / 2 - 0.6, w, 0.6);
      ctx.fillStyle = '#c0392b'; ctx.fillRect(w / 2 - 0.2, -d / 2 - 3, 0.15, 3); ctx.fillRect(w / 2 - 0.1, -d / 2 - 3, 1.6 + Math.sin(t * 4) * 0.15, 0.9);
    }
    ctx.restore();
  }
  tower(ctx, tw, t) { // TV camera tower: scaffold, platform, camera operator
    ctx.save(); ctx.translate(tw.x, tw.y);
    ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.beginPath(); ctx.moveTo(-1.6, -1.6); ctx.lineTo(8, 4); ctx.lineTo(9.6, 5.6); ctx.lineTo(1.6, 1.6); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#9ca3af'; ctx.lineWidth = 0.22; ctx.strokeRect(-1.6, -1.6, 3.2, 3.2);
    ctx.beginPath(); ctx.moveTo(-1.6, -1.6); ctx.lineTo(1.6, 1.6); ctx.moveTo(1.6, -1.6); ctx.lineTo(-1.6, 1.6); ctx.stroke();
    ctx.fillStyle = '#4b5563'; ctx.fillRect(-1.8, -1.8, 3.6, 1.1);
    ctx.rotate(tw.a);
    ctx.fillStyle = '#111827'; ctx.fillRect(0, -0.35, 1.4, 0.7); ctx.fillStyle = '#374151'; ctx.fillRect(1.4, -0.2, 0.4, 0.4);
    ctx.fillStyle = '#1e3a8a'; ctx.beginPath(); ctx.arc(-0.6, 0, 0.42, 0, TAU); ctx.fill();
    ctx.fillStyle = Math.sin(t * 3) > 0 ? '#ef4444' : '#7f1d1d'; ctx.beginPath(); ctx.arc(0.3, -0.5, 0.15, 0, TAU); ctx.fill();
    ctx.restore();
  }
  board(ctx, b, s) {
    ctx.save(); ctx.translate(b.x, b.y); ctx.rotate(b.a - Math.PI / 2);
    if (b.kind === 'score') { // big tournament leaderboard with the room's real standings
      ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(-7.5, -0.6, 16, 3.6);
      ctx.fillStyle = '#1b4d2e'; ctx.fillRect(-8, -1.4, 16, 3.4);
      ctx.fillStyle = '#f5f5f0'; ctx.fillRect(-7.6, -0.6, 15.2, 2.3);
      ctx.fillStyle = '#6b4a2b'; ctx.fillRect(-7, 2, 0.4, 1.4); ctx.fillRect(6.6, 2, 0.4, 1.4);
      if (s > 2.4) {
        ctx.textAlign = 'center'; ctx.fillStyle = '#ffd700'; ctx.font = 'bold 0.55px system-ui'; ctx.fillText(`${(EVENT_NAME[this.h?.theme] || 'OPEN').toUpperCase()} · LEADERS`, 0, -0.8);
        ctx.font = 'bold 0.42px system-ui';
        const rows = (this.boardData.length ? this.boardData : [{ n: '—', v: '' }]).slice(0, 4);
        rows.forEach((r, i) => { const x = -6 + (i % 2) * 7.2, y = -0.05 + Math.floor(i / 2) * 0.95; ctx.textAlign = 'left'; ctx.fillStyle = '#111'; ctx.fillText(`${i + 1}. ${r.n}`.slice(0, 16), x, y); ctx.textAlign = 'right'; ctx.fillStyle = r.v && String(r.v).startsWith('-') ? '#c0392b' : '#111'; ctx.fillText(String(r.v), x + 6, y); });
      } else { ctx.fillStyle = '#c0392b'; for (let i = 0; i < 4; i++) ctx.fillRect(-6.5 + (i % 2) * 7.2, -0.3 + Math.floor(i / 2) * 0.9, 5, 0.4); }
    } else if (b.kind === 'tee') { // tee sign: hole number, par, yards
      ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(-1.3, -0.6, 3.2, 2.2);
      ctx.fillStyle = '#1b4d2e'; ctx.fillRect(-1.6, -1, 3.2, 2.2);
      if (s > 2) { ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.font = 'bold 1.1px system-ui'; ctx.fillText(b.text, 0, 0.25); ctx.font = 'bold 0.34px system-ui'; ctx.fillText(b.sub, 0, 0.95); }
    } else { // sponsor board on the rope line
      ctx.fillStyle = '#1b4d2e'; ctx.fillRect(-2.5, -0.35, 5, 0.7);
      if (s > 3) { ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.font = 'bold 0.36px system-ui'; ctx.fillText(b.text, 0, 0.13); }
    }
    ctx.restore();
  }
}
