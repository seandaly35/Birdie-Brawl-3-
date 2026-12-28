// Birdie Brawl — the full-course map: every hole of a connected course drawn where it sits on the
// property, with fairways, bunkers, water, trees, tees, greens, cart paths between holes and the
// clubhouse. Pan with a drag, zoom with the wheel or a pinch.
import { getProperty, COURSES } from '/shared/courses.js';

const TAU = Math.PI * 2;
const COL = {
  fairway: '#6fc552', tee: '#7fd85c', green: '#9fe678', fringe: '#86d464', sand: '#efdca0', pot: '#e3cc8a', water: '#2f9fd6',
  beach: '#f1e0ae', straw: '#c78a4a', waste: '#e3c486', deep: '#2f7a37', native: '#a7a35a', rock: '#9a8e80', bridge: '#9b6a3a', snow: '#f4f8ff', road: '#c9c4b6', rough: '#3f9a42',
};
const BASE = { rough: '#3c8f3d', waste: '#dcbf82', deep: '#2f7a37' };

function trace(g, s) {
  g.beginPath();
  switch (s.g) {
    case 'ellipse': g.ellipse(s.x, s.y, s.rx, s.ry, s.rot || 0, 0, TAU); break;
    case 'circle': g.arc(s.x, s.y, s.r, 0, TAU); break;
    case 'rect': g.rect(s.x, s.y, s.w, s.h); break;
    case 'poly': g.moveTo(s.pts[0][0], s.pts[0][1]); for (const p of s.pts) g.lineTo(p[0], p[1]); g.closePath(); break;
    case 'path': return 'path';
  }
  return 'fill';
}
function drawShape(g, s) {
  const c = COL[s.s]; if (!c) return;
  g.fillStyle = c; g.strokeStyle = c;
  if (trace(g, s) === 'path') { g.lineCap = 'round'; g.lineJoin = 'round'; for (let i = 0; i < s.pts.length - 1; i++) { const a = s.pts[i], b = s.pts[i + 1]; g.lineWidth = (a[2] + b[2]) / 2; g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke(); } return; }
  g.fill();
}

export class CourseMap {
  constructor(canvas) {
    this.cv = canvas; this.g = canvas.getContext('2d');
    this.view = { x: 0, y: 0, s: 0.3 }; this.pts = new Map();
    canvas.addEventListener('pointerdown', (e) => { canvas.setPointerCapture?.(e.pointerId); this.pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); });
    canvas.addEventListener('pointermove', (e) => {
      const p = this.pts.get(e.pointerId); if (!p) return;
      if (this.pts.size === 1) { this.view.x -= (e.clientX - p.x) / this.view.s; this.view.y -= (e.clientY - p.y) / this.view.s; }
      else { const [a, b] = [...this.pts.values()], d0 = Math.hypot(a.x - b.x, a.y - b.y); p.x = e.clientX; p.y = e.clientY; const [c, d] = [...this.pts.values()], d1 = Math.hypot(c.x - d.x, c.y - d.y); if (d0 > 5) this.zoom(d1 / d0); }
      p.x = e.clientX; p.y = e.clientY; this.draw();
    });
    const up = (e) => this.pts.delete(e.pointerId);
    canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
    canvas.addEventListener('wheel', (e) => { e.preventDefault(); this.zoom(Math.exp(-e.deltaY * 0.0015)); this.draw(); }, { passive: false });
  }
  zoom(f) { this.view.s = Math.max(this.minS * 0.8, Math.min(6, this.view.s * f)); }
  open(courseId, current = -1, balls = []) {
    this.P = getProperty(courseId); this.course = COURSES[courseId]; this.current = current; this.balls = balls;
    if (!this.P) return false;
    this.resize(); this.fit(); this.draw();
    return true;
  }
  resize() { const r = this.cv.getBoundingClientRect(), d = Math.min(2, devicePixelRatio || 1); this.w = r.width; this.h = r.height; this.cv.width = Math.round(r.width * d); this.cv.height = Math.round(r.height * d); this.dpr = d; }
  fit() {
    const [x0, y0, x1, y1] = this.P.bounds, pad = 60;
    this.minS = Math.min(this.w / (x1 - x0 + pad * 2), this.h / (y1 - y0 + pad * 2));
    this.view = { x: (x0 + x1) / 2, y: (y0 + y1) / 2, s: this.minS };
  }
  focusHole(i) { const q = this.P.holes[i]; if (!q) return; const xs = q.hull.map((p) => p[0]), ys = q.hull.map((p) => p[1]); this.view = { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2, s: Math.min(6, Math.min(this.w / (Math.max(...xs) - Math.min(...xs) + 80), this.h / (Math.max(...ys) - Math.min(...ys) + 80))) }; this.draw(); }
  draw() {
    const { g, P, view: v } = this; if (!P) return;
    const base = BASE[P.holes0[0].base] || BASE.rough;
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    g.fillStyle = base; g.fillRect(0, 0, this.w, this.h);
    g.save(); g.translate(this.w / 2, this.h / 2); g.scale(v.s, v.s); g.translate(-v.x, -v.y);
    // corridors (slightly lighter rough), then each hole's features in property coordinates
    P.holes.forEach((q) => { g.fillStyle = 'rgba(255,255,255,0.045)'; g.beginPath(); q.hull.forEach((p, k) => (k ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]))); g.closePath(); g.fill(); });
    const order = ['beach', 'waste', 'straw', 'native', 'deep', 'rough', 'water', 'fairway', 'fringe', 'tee', 'green', 'sand', 'pot', 'rock', 'bridge', 'snow'];
    P.holes0.forEach((h, i) => {
      const M = P.holes[i].M;
      g.save(); g.transform(M.c, M.s, -M.s, M.c, M.ox, M.oy);
      const shapes = [...h.shapes].sort((a, b) => order.indexOf(a.s) - order.indexOf(b.s));
      for (const s of shapes) drawShape(g, s);
      g.fillStyle = 'rgba(20,60,25,0.85)';
      for (const t of h.trees) { g.beginPath(); g.arc(t.x, t.y, Math.max(1.5, t.r * 0.8), 0, TAU); g.fill(); }
      g.restore();
    });
    // walking routes between holes
    g.strokeStyle = 'rgba(240,235,220,0.75)'; g.lineWidth = Math.max(1.2, 2 / v.s); g.setLineDash([6 / v.s, 6 / v.s]);
    for (let i = 0; i < P.holes.length - 1; i++) { const a = P.holes[i].green, b = P.holes[i + 1].tee; g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke(); }
    g.setLineDash([]);
    if (this.current >= 0 && P.holes[this.current]) { const q = P.holes[this.current]; g.strokeStyle = '#ffd32a'; g.lineWidth = 3 / v.s; g.beginPath(); q.hull.forEach((p, k) => (k ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]))); g.closePath(); g.stroke(); }
    // clubhouse
    const [cx, cy] = P.club; g.fillStyle = '#f3efe3'; g.fillRect(cx - 18, cy - 10, 36, 20); g.fillStyle = '#2f5d3a'; g.fillRect(cx - 20, cy - 13, 40, 5);
    g.restore();
    // labels in screen space: hole numbers at the tees, flags at the greens, balls on the current hole
    const toS = (x, y) => [(x - v.x) * v.s + this.w / 2, (y - v.y) * v.s + this.h / 2];
    g.font = '700 11px Fredoka, system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    P.holes.forEach((q, i) => {
      const [gx, gy] = toS(...q.green); g.fillStyle = '#fff'; g.fillRect(gx - 0.75, gy - 12, 1.5, 12); g.fillStyle = '#ffd32a'; g.beginPath(); g.moveTo(gx + 0.75, gy - 12); g.lineTo(gx + 8, gy - 9.5); g.lineTo(gx + 0.75, gy - 7); g.fill();
      const [tx, ty] = toS(...q.tee), cur = i === this.current;
      g.fillStyle = cur ? '#ffd32a' : 'rgba(10,20,35,0.85)'; g.beginPath(); g.arc(tx, ty, 9, 0, TAU); g.fill();
      g.fillStyle = cur ? '#1b1300' : '#fff'; g.fillText(String(i + 1), tx, ty + 0.5);
    });
    const [hx, hy] = toS(...P.club); g.fillStyle = 'rgba(10,20,35,0.85)'; g.fillRect(hx - 32, hy + 12, 64, 15); g.fillStyle = '#fff'; g.fillText('Clubhouse', hx, hy + 20);
    if (this.current >= 0 && this.balls?.length) {
      const M = P.holes[this.current].M;
      for (const b of this.balls) { const [X, Y] = [M.c * b.x - M.s * b.y + M.ox, M.s * b.x + M.c * b.y + M.oy], [sx, sy] = toS(X, Y); g.fillStyle = b.color || '#fff'; g.strokeStyle = '#000'; g.lineWidth = 1.5; g.beginPath(); g.arc(sx, sy, 4.5, 0, TAU); g.fill(); g.stroke(); }
    }
    // compass + scale
    g.fillStyle = 'rgba(10,20,35,0.75)'; g.fillRect(10, this.h - 34, 128, 24);
    const yd = 100 * v.s; g.fillStyle = '#fff'; g.fillRect(18, this.h - 18, yd, 3); g.textAlign = 'left'; g.fillText('100 yd', 24 + yd, this.h - 17);
    g.textAlign = 'center'; g.fillStyle = 'rgba(10,20,35,0.75)'; g.beginPath(); g.arc(this.w - 26, 28, 16, 0, TAU); g.fill(); g.fillStyle = '#fff'; g.fillText('N', this.w - 26, 22); g.beginPath(); g.moveTo(this.w - 26, 30); g.lineTo(this.w - 30, 40); g.lineTo(this.w - 22, 40); g.fill();
  }
}
