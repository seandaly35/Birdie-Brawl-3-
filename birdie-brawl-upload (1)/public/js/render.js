// Birdie Brawl — canvas renderer for courses, balls, effects and aim guides.
import { moverState, BALL_R, GRAVITY, mulberry32, SURF, windAt, terrainGrad, surfaceAt } from '/shared/physics.js';
import { shade } from './avatar.js';
import { SCENIC_PALETTES, EXTRA_SURF_COLORS, drawSceneTree, drawLandmark, drawBackdrop, GreenReader, Sky } from './scenery.js';
import { Crowd } from './crowd.js';
import { drawTreeSprite, softShadow } from './trees.js';

const TAU = Math.PI * 2;
const Z_LIFT = 0.38; // how far up the screen a ball in the air is drawn per yard of height

const PALETTES = {
  tropical: { rough: '#4fb548', fairway: '#7fd957', green: '#a3ec72', fringe: '#8fe064', tee: '#8ee462', sand: '#f6e0a0', beach: '#f9e6b0', water: '#2bc3ea', deep: '#1590d0', waste: '#e8c27a', rock: '#a99080', oob: '#3c8a3a', void: '#123', bg: '#46a843' },
  desert: { rough: '#c9b06a', fairway: '#a9d36b', green: '#c0ea80', fringe: '#b2dc74', tee: '#b8e07a', sand: '#f7dc9a', beach: '#f2d8a0', water: '#36c9c2', deep: '#1ea29c', waste: '#e9c47e', rock: '#b4836a', oob: '#c4a065', void: '#321', bg: '#e9c47e' },
  mountain: { rough: '#3e8f4c', fairway: '#6dc55c', green: '#92e27e', fringe: '#7fd46c', tee: '#7ed866', sand: '#ebdaa6', beach: '#ebdaa6', water: '#4aa6e2', deep: '#2b7fc0', waste: '#9c8f6e', rock: '#8a8478', oob: '#2f6d3b', void: '#2b2f3a', bg: '#3b8a48' },
  city: { rough: '#5fae5a', fairway: '#62d466', green: '#3fe07a', fringe: '#55d070', tee: '#6be06b', sand: '#e6d39a', beach: '#e6d39a', water: '#38d0ff', deep: '#1aa8e0', waste: '#999', rock: '#888', roof: '#8d96a8', roofB: '#a19a8c', oob: '#1b2033', void: '#141a2e', bg: '#141a2e' },
  fantasy: { rough: '#5fae55', fairway: '#83d566', green: '#a3e87c', fringe: '#93dc70', tee: '#8edc6a', sand: '#efe2b8', beach: '#e9dcae', water: '#3b97c9', deep: '#22729f', waste: '#ccc', rock: '#8d8a84', bridge: '#9b6a3a', oob: '#3b97c9', void: '#2d6f95', bg: '#3b97c9' },
  mini: { rough: '#2f8f46', fairway: '#36c06a', green: '#19c37d', fringe: '#19c37d', tee: '#ffffff', sand: '#f7df9e', water: '#38c8ff', deep: '#1a98e0', carpet: '#19c37d', oob: '#2b7a3d', void: '#123', bg: '#2b7a3d' },
};

Object.assign(PALETTES, SCENIC_PALETTES);

function rngFor(str) { let h = 2166136261; for (const c of str) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return mulberry32(h >>> 0); }

// ---------- texture patterns (built once) ----------
const patterns = {};
function makePattern(name, size, draw) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d'); draw(g, size); patterns[name] = c; return c;
}
function initPatterns() {
  if (patterns.grain) return;
  const r = mulberry32(5);
  makePattern('grain', 64, (g, s) => { for (let i = 0; i < 160; i++) { g.fillStyle = r() < 0.5 ? 'rgba(120,90,40,0.18)' : 'rgba(255,255,255,0.28)'; g.fillRect(r() * s, r() * s, 1.3, 1.3); } });
  makePattern('grass', 64, (g, s) => { for (let i = 0; i < 90; i++) { g.strokeStyle = r() < 0.5 ? 'rgba(0,60,0,0.16)' : 'rgba(255,255,255,0.10)'; g.lineWidth = 1; const x = r() * s, y = r() * s; g.beginPath(); g.moveTo(x, y); g.lineTo(x + r() * 2 - 1, y - 2 - r() * 2); g.stroke(); } });
  makePattern('mottle', 128, (g, s) => { for (let i = 0; i < 46; i++) { const x = r() * s, y = r() * s, rad = 6 + r() * 16; const gr = g.createRadialGradient(x, y, 0, x, y, rad); const c = r() < 0.55 ? '0,40,0' : '255,255,200'; gr.addColorStop(0, `rgba(${c},0.10)`); gr.addColorStop(1, `rgba(${c},0)`); g.fillStyle = gr; for (const ox of [-s, 0, s]) for (const oy of [-s, 0, s]) { g.save(); g.translate(ox, oy); g.beginPath(); g.arc(x, y, rad, 0, TAU); g.fill(); g.restore(); } } });
  makePattern('dune', 96, (g, s) => { g.strokeStyle = 'rgba(150,100,40,0.18)'; g.lineWidth = 1.5; for (let y = 6; y < s; y += 12) { g.beginPath(); for (let x = 0; x <= s; x += 4) g.lineTo(x, y + Math.sin((x / s) * TAU * 2 + y) * 3); g.stroke(); } });
  makePattern('roof', 64, (g, s) => { g.strokeStyle = 'rgba(0,0,0,0.10)'; g.lineWidth = 1; for (let i = 0; i <= s; i += 16) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, s); g.moveTo(0, i); g.lineTo(s, i); g.stroke(); } for (let i = 0; i < 40; i++) { g.fillStyle = 'rgba(0,0,0,0.06)'; g.fillRect(r() * s, r() * s, 2, 2); } });
  makePattern('carpet', 32, (g, s) => { for (let i = 0; i < 60; i++) { g.fillStyle = r() < 0.5 ? 'rgba(0,0,0,0.08)' : 'rgba(255,255,255,0.08)'; g.fillRect(r() * s, r() * s, 1, 1); } });
  makePattern('rake', 64, (g, sz) => { g.strokeStyle = 'rgba(150,115,60,0.22)'; g.lineWidth = 1; for (let y = 2; y < sz; y += 5) { g.beginPath(); for (let x = 0; x <= sz; x += 4) g.lineTo(x, y + Math.sin((x / sz) * TAU + y * 0.3) * 1.6); g.stroke(); } g.strokeStyle = 'rgba(255,255,255,0.18)'; for (let y = 4; y < sz; y += 5) { g.beginPath(); for (let x = 0; x <= sz; x += 4) g.lineTo(x, y + Math.sin((x / sz) * TAU + y * 0.3) * 1.6); g.stroke(); } });
  makePattern('clumps', 128, (g, sz) => { for (let i = 0; i < 260; i++) { const x = r() * sz, y = r() * sz, l = 1.5 + r() * 3.5; g.strokeStyle = r() < 0.6 ? 'rgba(0,45,0,0.22)' : 'rgba(210,240,150,0.14)'; g.lineWidth = 0.9; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + (r() - 0.5) * 2, y - l * 0.6, x + (r() - 0.5) * 3, y - l); g.stroke(); } for (let i = 0; i < 26; i++) { const x = r() * sz, y = r() * sz, rad = 3 + r() * 7; const gr = g.createRadialGradient(x, y, 0, x, y, rad); gr.addColorStop(0, 'rgba(0,35,0,0.16)'); gr.addColorStop(1, 'rgba(0,35,0,0)'); g.fillStyle = gr; g.fillRect(x - rad, y - rad, rad * 2, rad * 2); } });
  makePattern('sparkle', 64, (g, sz) => { for (let i = 0; i < 18; i++) { g.fillStyle = 'rgba(255,255,255,0.55)'; const x = r() * sz, y = r() * sz; g.fillRect(x, y, 2.2, 0.8); } });
  makePattern('planks', 32, (g, s) => { g.strokeStyle = 'rgba(60,30,10,0.45)'; g.lineWidth = 1.5; for (let y = 0; y < s; y += 8) { g.beginPath(); g.moveTo(0, y); g.lineTo(s, y); g.stroke(); } });
}

// Bake a low-resolution hill-shade image of a hole's terrain (a few yards per pixel; smoothed when drawn)
const NO_SHADE = new Set(['water', 'oob', 'void', 'redrock', 'roof']);
function bakeHillShade(h) {
  const step = 3, x0 = -30, y0 = -30, W = Math.ceil((h.w + 60) / step), H = Math.ceil((h.h + 60) / step);
  if (W * H > 600000 || typeof document === 'undefined') return null;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d'), img = g.createImageData(W, H), d = img.data;
  const lx = -0.6, ly = -0.8; let any = false;
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const x = x0 + (i + 0.5) * step, y = y0 + (j + 0.5) * step, tg = terrainGrad(h, x, y);
    if (!tg.gx && !tg.gy) continue;
    if (NO_SHADE.has(surfaceAt(h, x, y))) continue;
    const b = -(tg.gx * lx + tg.gy * ly); // > 0: the slope faces the light
    const a = Math.min(0.2, Math.abs(b) * 0.09);
    const k = (j * W + i) * 4, v = b > 0 ? 255 : 0;
    d[k] = v; d[k + 1] = v; d[k + 2] = b > 0 ? 235 : 20; d[k + 3] = Math.round(a * 255); any = true;
  }
  if (!any) return null;
  g.putImageData(img, 0, 0);
  return { c, x0, y0, w: W * step, h: H * step };
}

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.cam = { x: 0, y: 0, s: 2 };
    this.target = { x: 0, y: 0, s: 2 };
    this.hole = null;
    this.particles = [];
    this.texts = [];
    this.shake = 0;
    this.treeShake = new Map();
    this.w = 0; this.h = 0; this.dpr = 1;
    this.safeTop = 0; this.safeBottom = 0;
    this.greenReader = new GreenReader();
    this.sky = new Sky();
    this.crowd = new Crowd();
    this.greenRead = false; // full green-reading overlay (arrows, highs & lows) — on when zoomed to the green
    initPatterns();
    this.resize();
  }

  resize(w = this.canvas.clientWidth || window.innerWidth, h = this.canvas.clientHeight || window.innerHeight) {
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.w = w; this.h = h;
    this.canvas.width = Math.round(w * this.dpr); this.canvas.height = Math.round(h * this.dpr);
  }

  setHole(hole) {
    this.hole = hole;
    this.pal = { ...EXTRA_SURF_COLORS, ...(PALETTES[hole.theme] || PALETTES.tropical) };
    if (this.greenReader.cache?.id !== hole.id) this.greenReader.cache = null;
    if (!this.thumb && this.crowd.h?.id !== hole.id) this.crowd.setHole(hole, (navigator.hardwareConcurrency || 8) <= 4 ? 'low' : 'high');
    if (hole.mini && hole.feltColor) this.pal.carpet = hole.feltColor;
    this.particles = []; this.texts = [];
    const rng = rngFor(hole.id);
    // precompute outlines for 'path' shapes
    for (const s of hole.shapes) if (s.g === 'path' && !s._poly) s._poly = pathOutline(s.pts);
    for (const s of hole.slopes || []) if (s.g === 'path' && !s._poly) s._poly = pathOutline(s.pts);
    // decorative scatter (flowers, tufts, stars, windows)
    this.decor = [];
    const n = hole.mini ? 60 : 140;
    for (let i = 0; i < n; i++) this.decor.push({ x: rng() * (hole.w + 80) - 40, y: rng() * (hole.h + 80) - 40, k: rng(), r: rng() });
    this.stars = [];
    for (let i = 0; i < 120; i++) this.stars.push({ x: rng(), y: rng(), r: rng() * 1.6 + 0.4, p: rng() * TAU });
  }

  // ---------- camera ----------
  fit(x0, y0, x1, y1, pad = 0.15, maxS = 16, minS = 0.4, extraBottom = 0) {
    const top = this.thumb ? 2 : 70 + this.safeTop, bottom = this.thumb ? 2 : 130 + this.safeBottom + extraBottom;
    const vw = this.w * (1 - pad * 2), vh = Math.max(100, (this.h - top - bottom) * (1 - pad));
    const s = Math.max(minS, Math.min(maxS, vw / Math.max(1, x1 - x0), vh / Math.max(1, y1 - y0)));
    const cyScreenOffset = (top - bottom) / 2; // keep content centred in the free area
    this.target = { x: (x0 + x1) / 2, y: (y0 + y1) / 2 - cyScreenOffset / s, s };
  }
  fitHole() {
    const h = this.hole; if (!h) return;
    let x0 = h.tee.x, x1 = h.tee.x, y0 = Math.min(h.tee.y, h.pin.y), y1 = Math.max(h.tee.y, h.pin.y);
    for (const s of h.shapes) {
      if (s.s === 'void' || s.s === 'oob' || s.kind === 'ocean' || s.kind === 'sea' || s.kind === 'cartpath' || s.nb) continue; // neighbouring holes aren't part of the framing
      const b = shapeBounds(s);
      x0 = Math.min(x0, b[0]); y0 = Math.min(y0, b[1]); x1 = Math.max(x1, b[2]); y1 = Math.max(y1, b[3]);
    }
    if (h.drive) { y0 = 0; }
    x0 = Math.max(x0, -10); x1 = Math.min(x1, h.w + 10); y0 = Math.max(y0, -10); y1 = Math.min(y1, h.h + 10);
    this.fit(x0, y0, x1, y1, 0.04, 24, 0.2);
  }
  follow(x, y) { this.target.x = x; this.target.y = y; }
  snap() { this.cam = { ...this.target }; }
  update(dt) {
    const k = 1 - Math.exp(-dt * 3.5);
    this.cam.x += (this.target.x - this.cam.x) * k;
    this.cam.y += (this.target.y - this.cam.y) * k;
    this.cam.s = Math.exp(Math.log(this.cam.s) + (Math.log(this.target.s) - Math.log(this.cam.s)) * k);
    this.shake *= Math.exp(-dt * 6);
  }
  toScreen(x, y, z = 0) {
    return { x: (x - this.cam.x) * this.cam.s + this.w / 2, y: (y - z * Z_LIFT - this.cam.y) * this.cam.s + this.h / 2 };
  }
  toWorld(sx, sy) { return { x: (sx - this.w / 2) / this.cam.s + this.cam.x, y: (sy - this.h / 2) / this.cam.s + this.cam.y }; }

  // ---------- effects ----------
  burst(x, y, kind, color) {
    const P = this.particles, rnd = Math.random;
    const add = (n, f) => { for (let i = 0; i < n; i++) P.push(f(i)); };
    if (kind === 'splash') {
      add(26, () => { const a = rnd() * TAU, v = 4 + rnd() * 10; return { x, y, z: 0, vx: Math.cos(a) * v * 0.5, vy: Math.sin(a) * v * 0.5, vz: 8 + rnd() * 12, life: 1, max: 1, c: rnd() < 0.5 ? '#bff3ff' : '#ffffff', r: 0.35 + rnd() * 0.4, g: true }; });
      P.push({ ring: true, x, y, life: 1.2, max: 1.2, c: 'rgba(255,255,255,0.8)', R: 6 });
      P.push({ ring: true, x, y, life: 1.6, max: 1.6, c: 'rgba(255,255,255,0.5)', R: 10, delay: 0.25 });
      P.push({ fish: true, x: x - 2, y, life: 1.4, max: 1.4 });
    } else if (kind === 'sand') {
      add(18, () => { const a = rnd() * TAU, v = 2 + rnd() * 5; return { x, y, z: 0, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: 4 + rnd() * 6, life: 0.9, max: 0.9, c: '#e8cf8f', r: 0.35 + rnd() * 0.35, g: true }; });
    } else if (kind === 'grass') {
      add(8, () => { const a = rnd() * TAU, v = 1 + rnd() * 3; return { x, y, z: 0, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: 3 + rnd() * 3, life: 0.6, max: 0.6, c: '#4f9e3f', r: 0.25, g: true }; });
    } else if (kind === 'leaves') {
      add(16, () => { const a = rnd() * TAU, v = 1 + rnd() * 4; return { x: x + rnd() * 4 - 2, y: y + rnd() * 4 - 2, z: 6 + rnd() * 6, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rnd() * 2, life: 1.8, max: 1.8, c: rnd() < 0.5 ? '#3fa34d' : '#7ed957', r: 0.5, g: 0.15, leaf: true }; });
    } else if (kind === 'sparkle' || kind === 'cup') {
      add(kind === 'cup' ? 30 : 14, () => { const a = rnd() * TAU, v = 3 + rnd() * 8; return { x, y, z: 0.5, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: 6 + rnd() * 10, life: 1.1, max: 1.1, c: color || ['#ffd32a', '#ffffff', '#2ed573', '#1ec9ff', '#ff6bcb'][Math.floor(rnd() * 5)], r: 0.4, g: true, star: true }; });
    } else if (kind === 'fireworks') {
      for (let k = 0; k < 5; k++) {
        const cx = x + (rnd() - 0.5) * 30, cy = y + (rnd() - 0.5) * 20, col = ['#ffd32a', '#ff4757', '#1ec9ff', '#2ed573', '#ff6bcb', '#a55eea'][k % 6];
        add(30, () => { const a = rnd() * TAU, v = 6 + rnd() * 10; return { x: cx, y: cy, z: 18, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rnd() * 6, life: 1.6, max: 1.6, c: col, r: 0.45, g: 0.3, star: true, delay: k * 0.25 }; });
      }
    } else if (kind === 'spark') {
      add(8, () => { const a = rnd() * TAU, v = 4 + rnd() * 5; return { x, y, z: 0.5, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: 2 + rnd() * 3, life: 0.4, max: 0.4, c: '#fff6a0', r: 0.2, g: true }; });
    } else if (kind === 'poof') {
      add(14, () => { const a = rnd() * TAU, v = 1 + rnd() * 3; return { x, y, z: 0, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: 1 + rnd() * 2, life: 1, max: 1, c: 'rgba(255,255,255,0.7)', r: 0.8 + rnd(), g: 0, smoke: true }; });
    } else if (kind === 'portal') {
      add(20, () => { const a = rnd() * TAU, v = 2 + rnd() * 4; return { x, y, z: 0.5, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: 0, life: 0.8, max: 0.8, c: rnd() < 0.5 ? '#c77dff' : '#7df9ff', r: 0.35, g: 0, star: true }; });
    }
  }
  floatText(x, y, text, color = '#fff', size = 22) { this.texts.push({ x, y, text, color, size, life: 1.6, max: 1.6 }); }
  shakeTree(tx, ty) {
    if (!this.hole) return;
    let best = null, bd = 9;
    for (const t of this.hole.trees) { const d = Math.hypot(t.x - tx, t.y - ty) - t.r; if (d < bd) { bd = d; best = t; } }
    if (best) this.treeShake.set(best, 0.6);
  }

  // ---------- main draw ----------
  draw(frame) {
    const { ctx } = this;
    const h = this.hole;
    const t = frame.time || 0;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    if (!h) { ctx.fillStyle = '#123'; ctx.fillRect(0, 0, this.w, this.h); return; }
    const s = this.cam.s;
    const sx = this.shake ? (Math.random() - 0.5) * this.shake : 0, sy = this.shake ? (Math.random() - 0.5) * this.shake : 0;
    this.drawBackground(t);
    ctx.save();
    ctx.translate(this.w / 2 + sx, this.h / 2 + sy);
    ctx.scale(s, s);
    ctx.translate(-this.cam.x, -this.cam.y);
    this.view = this.visibleBounds();
    this.drawGround(t);
    if (!h.mini) this.greenReader.draw(ctx, h, t, s, this.greenRead);
    this.drawSlopes(t);
    this.drawPads(t);
    this.drawWalls();
    this.drawMarkers();
    this.drawCup(t);
    this.drawObstacleShadows(t);
    // balls on (or near) the ground, then tall things, then high balls
    const balls = frame.balls || [];
    for (const b of balls) this.drawBallShadow(b);
    for (const b of balls) if (b.z < 3) this.drawBall(b, t);
    if (!this.thumb) { // tournament galleries: under the trees, balls and pin so they never hide the action
      this.crowd.frameTime(frame.dt || 0.016);
      this.crowd.drawBase(ctx, this.view, s, t);
      this.crowd.drawPeople(ctx, this.view, s, t);
      this.crowd.drawTop(ctx, this.view, s, t);
    }
    this.drawTrees(t, frame.dt || 0.016);
    for (const it of h.scenery || []) drawLandmark(ctx, it, t, s);
    this.drawBoxes(t);
    this.drawMovers(t);
    for (const b of balls) if (b.z >= 3) this.drawBall(b, t);
    this.drawFlag(t);
    if (frame.markers) this.drawChoiceMarkers(frame.markers, t);
    if (frame.ghostAims) for (const a of frame.ghostAims) this.drawAim(a, t, true);
    if (frame.aim) this.drawAim(frame.aim, t, false);
    this.drawParticles(frame.dt || 0.016);
    if (!this.thumb) this.sky.draw(ctx, h, t, this.cam, this.view);
    ctx.restore();
    if (!this.thumb && !h.mini) this.drawLighting();
    // screen-space overlays
    this._tags = [];
    for (const b of [...balls].sort((a, b) => (b.me ? 1 : 0) - (a.me ? 1 : 0))) this.drawTag(b, t);
    this.drawTexts(frame.dt || 0.016);
    if (frame.emotes) this.drawEmotes(frame.emotes, balls);
    if (frame.drag) this.drawDrag(frame.drag);
  }

  drawLighting() {
    const { ctx, w, h } = this;
    if (!this.lightG || this.lightG.w !== w || this.lightG.h !== h || this.lightG.night !== (this.hole.base === 'void')) {
      const night = this.hole.base === 'void';
      const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w / 4)); c.height = Math.max(1, Math.round(h / 4));
      const g = c.getContext('2d'), W = c.width, H = c.height;
      const sun = g.createRadialGradient(W * 0.08, H * 0.02, 0, W * 0.08, H * 0.02, Math.hypot(W, H) * 0.75);
      sun.addColorStop(0, night ? 'rgba(120,140,255,0.06)' : 'rgba(255,236,190,0.16)'); sun.addColorStop(1, 'rgba(255,236,190,0)');
      g.fillStyle = sun; g.fillRect(0, 0, W, H);
      const vg = g.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.45, W / 2, H / 2, Math.hypot(W, H) * 0.62);
      vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, night ? 'rgba(0,0,20,0.35)' : 'rgba(10,25,10,0.24)');
      g.fillStyle = vg; g.fillRect(0, 0, W, H);
      this.lightG = { c, w, h, night };
    }
    ctx.drawImage(this.lightG.c, 0, 0, w, h);
  }

  visibleBounds() {
    const a = this.toWorld(0, 0), b = this.toWorld(this.w, this.h);
    return { x0: a.x - 30, y0: a.y - 30, x1: b.x + 30, y1: b.y + 30 };
  }

  drawBackground(t) {
    const { ctx, hole: h, pal } = this;
    if (h.base === 'void') {
      if (h.theme === 'city') {
        const g = ctx.createLinearGradient(0, 0, 0, this.h);
        g.addColorStop(0, '#0e1326'); g.addColorStop(1, '#1d2546');
        ctx.fillStyle = g; ctx.fillRect(0, 0, this.w, this.h);
        // the streets far below
        const s = this.cam.s * 0.35;
        ctx.save(); ctx.translate(this.w / 2, this.h / 2); ctx.scale(s, s); ctx.translate(-this.cam.x * 0.6, -this.cam.y * 0.6);
        ctx.strokeStyle = 'rgba(255,210,120,0.12)'; ctx.lineWidth = 6;
        for (let x = -400; x < 800; x += 70) { ctx.beginPath(); ctx.moveTo(x, -600); ctx.lineTo(x, 1400); ctx.stroke(); }
        for (let y = -600; y < 1400; y += 90) { ctx.beginPath(); ctx.moveTo(-400, y); ctx.lineTo(800, y); ctx.stroke(); }
        for (const d of this.decor) {
          const yy = ((d.y * 3 + t * 30 * (d.k < 0.5 ? 1 : -1)) % 1800) - 600;
          ctx.fillStyle = d.k < 0.5 ? 'rgba(255,240,180,0.8)' : 'rgba(255,80,80,0.8)';
          ctx.fillRect(Math.round(d.x * 1.5 / 70) * 70 - 400 + (d.k < 0.5 ? -2 : 2), yy, 3, 5);
        }
        ctx.restore();
      } else {
        const g = ctx.createLinearGradient(0, 0, 0, this.h);
        g.addColorStop(0, '#1b0f45'); g.addColorStop(0.6, '#3c1f7a'); g.addColorStop(1, '#6a3fa8');
        ctx.fillStyle = g; ctx.fillRect(0, 0, this.w, this.h);
        for (const st of this.stars) {
          const a = 0.4 + 0.6 * Math.abs(Math.sin(t * 1.5 + st.p));
          ctx.fillStyle = `rgba(255,255,255,${a})`;
          const x = ((st.x * this.w * 1.3 - this.cam.x * 0.15) % (this.w * 1.3) + this.w * 1.3) % (this.w * 1.3);
          const y = ((st.y * this.h * 1.3 - this.cam.y * 0.15) % (this.h * 1.3) + this.h * 1.3) % (this.h * 1.3);
          ctx.fillRect(x, y, st.r, st.r);
        }
        // drifting clouds
        ctx.fillStyle = 'rgba(255,255,255,0.06)';
        for (let i = 0; i < 6; i++) {
          const x = ((i * 237 + t * 12 - this.cam.x * 0.3) % (this.w + 400) + this.w + 400) % (this.w + 400) - 200;
          const y = (i * 151) % this.h;
          ctx.beginPath(); ctx.ellipse(x, y, 160, 40, 0, 0, TAU); ctx.fill();
        }
      }
      return;
    }
    ctx.fillStyle = pal[h.base] || pal.bg;
    ctx.fillRect(0, 0, this.w, this.h);
  }

  // the hole's line of play (tee → pin), for mowing patterns that run across the fairway like on TV
  playAngle() { const h = this.hole; return Math.atan2(h.pin.y - h.tee.y, h.pin.x - h.tee.x); }
  stripes(b, ang, w, a1, a2) { // alternating mown bands at angle ang (light / dark)
    const { ctx } = this;
    ctx.save(); ctx.translate((b[0] + b[2]) / 2, (b[1] + b[3]) / 2); ctx.rotate(ang);
    const R = Math.hypot(b[2] - b[0], b[3] - b[1]) / 2 + 5;
    ctx.fillStyle = a1; for (let x = -R; x < R; x += w * 2) ctx.fillRect(x, -R, w, R * 2);
    if (a2) { ctx.fillStyle = a2; for (let x = -R + w; x < R; x += w * 2) ctx.fillRect(x, -R, w, R * 2); }
    ctx.restore();
  }
  fillSurface(s, t, still = false) {
    const { ctx, pal } = this;
    const h = this.hole, id = s.s, real = !h.mini && h.base !== 'void';
    let base = pal[id] || '#5a5';
    if (id === 'roof') base = s.kind === 'roofB' ? pal.roofB : pal.roof;
    if (id === 'water' && s.kind === 'ocean') base = pal.deep;
    if (id === 'carpet') base = pal.carpet;
    const b = shapeBounds(s);
    const greenside = id === 'sand' && Math.hypot((b[0] + b[2]) / 2 - h.pin.x, (b[1] + b[3]) / 2 - h.pin.y) < 48;
    if (id === 'sand' && real && isHex(base)) base = greenside ? mix(base, '#ffffff', 0.18) : mix(base, '#c9a86a', 0.12);
    ctx.fillStyle = base;
    ctx.fill();
    ctx.save(); ctx.clip();
    const ang = this.playAngle() + Math.PI / 2; // bands run across the line of play
    if (id === 'fairway' && real && s.g === 'path' && s.pts.length > 1) { // follow each leg of a dogleg
      for (let i = 0; i < s.pts.length - 1; i++) {
        const p0 = s.pts[i], p1 = s.pts[i + 1], la = Math.atan2(p1[1] - p0[1], p1[0] - p0[0]) + Math.PI / 2, w = Math.max(p0[2], p1[2]) / 2 + 6;
        const lb = [Math.min(p0[0], p1[0]) - w, Math.min(p0[1], p1[1]) - w, Math.max(p0[0], p1[0]) + w, Math.max(p0[1], p1[1]) + w];
        ctx.save(); ctx.beginPath(); ctx.rect(lb[0], lb[1], lb[2] - lb[0], lb[3] - lb[1]); ctx.clip();
        this.stripes(lb, la, 7, 'rgba(255,255,230,0.10)', 'rgba(0,50,0,0.06)');
        ctx.restore();
      }
    } else if (id === 'fairway' || id === 'tee' || (id === 'green' && !h.mini) || id === 'fringe') {
      const w = id === 'green' ? 2.2 : id === 'fringe' ? 1.6 : id === 'tee' ? 3 : 7;
      const champ = h.theme === 'championship';
      this.stripes(b, champ ? 0.9 : ang, w, champ ? 'rgba(255,255,255,0.13)' : id === 'green' ? 'rgba(255,255,255,0.075)' : 'rgba(255,255,230,0.09)', real && id !== 'green' ? 'rgba(0,50,0,0.05)' : null);
      if (id === 'green' && real) this.stripes(b, ang + Math.PI / 2, 2.2, 'rgba(255,255,255,0.035)'); // the cross-cut
    }
    if (id === 'green' && real) { // a little sheen in the middle, darker toward the collar
      const cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2, rr = Math.max(b[2] - b[0], b[3] - b[1]) / 2;
      const g = ctx.createRadialGradient(cx - rr * 0.25, cy - rr * 0.3, rr * 0.1, cx, cy, rr);
      g.addColorStop(0, 'rgba(255,255,220,0.13)'); g.addColorStop(0.7, 'rgba(255,255,255,0)'); g.addColorStop(1, 'rgba(0,40,0,0.12)');
      ctx.fillStyle = g; ctx.fillRect(b[0], b[1], b[2] - b[0], b[3] - b[1]);
    }
    if (id === 'rough' || id === 'fairway') this.patternFill(patterns.mottle, b, 0.4, 0.8);
    if (id === 'rough' || id === 'deep' || id === 'native') this.patternFill(patterns.clumps, b, id === 'rough' ? 0.18 : 0.24, id === 'rough' ? 0.55 : 0.9);
    if (id === 'rough' || id === 'fairway' || id === 'green' || id === 'tee' || id === 'fringe') this.patternFill(patterns.grass, b, id === 'green' ? 0.08 : 0.12, id === 'green' ? 0.35 : 0.6);
    if (id === 'water') {
      const cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2, rr = Math.max(b[2] - b[0], b[3] - b[1]) / 2;
      const wg = ctx.createRadialGradient(cx, cy, rr * 0.1, cx, cy, rr * 1.05);
      wg.addColorStop(0, 'rgba(0,30,90,0.42)'); wg.addColorStop(0.7, 'rgba(0,60,140,0.1)'); wg.addColorStop(1, 'rgba(255,255,255,0.1)');
      ctx.fillStyle = wg; ctx.fillRect(b[0], b[1], b[2] - b[0], b[3] - b[1]);
      if (real && s.kind !== 'sea' && s.kind !== 'ocean') { // shallows along the shore, then the sky reflected in the middle
        ctx.beginPath(); organicPath(ctx, s);
        ctx.lineJoin = 'round'; ctx.strokeStyle = 'rgba(120,210,190,0.28)'; ctx.lineWidth = 6; ctx.stroke();
        ctx.strokeStyle = 'rgba(170,235,215,0.35)'; ctx.lineWidth = 2.2; ctx.stroke();
      }
      const sg = ctx.createLinearGradient(b[0], b[1], b[2], b[3]);
      sg.addColorStop(0, 'rgba(255,255,255,0)'); sg.addColorStop(0.42, 'rgba(255,255,255,0.13)'); sg.addColorStop(0.5, 'rgba(255,255,255,0.02)'); sg.addColorStop(0.58, 'rgba(255,255,255,0.1)'); sg.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = sg; ctx.fillRect(b[0], b[1], b[2] - b[0], b[3] - b[1]);
    }
    if (id === 'sand') {
      this.patternFill(patterns.rake, b, 0.14, 0.9);
      if (real) { // depth: the lip on the sunny (upper-left) side throws a shadow into the bunker; the far side catches the light
        const dep = greenside ? 1 : 0.55;
        ctx.lineJoin = 'round';
        for (const [w, a] of [[4.2, 0.1], [2.6, 0.14], [1.2, 0.2]]) { ctx.save(); ctx.translate(0.7 * dep, 0.6 * dep); ctx.beginPath(); organicPath(ctx, s); ctx.strokeStyle = `rgba(95,62,18,${a * dep * 1.6})`; ctx.lineWidth = w * dep; ctx.stroke(); ctx.restore(); }
        ctx.save(); ctx.translate(-0.6 * dep, -0.5 * dep); ctx.beginPath(); organicPath(ctx, s); ctx.strokeStyle = `rgba(255,255,240,${0.35 * dep})`; ctx.lineWidth = 1.4 * dep; ctx.stroke(); ctx.restore();
      } else {
        const sg = ctx.createLinearGradient(b[0], b[1], b[0], b[3]);
        sg.addColorStop(0, 'rgba(150,110,40,0.25)'); sg.addColorStop(0.35, 'rgba(0,0,0,0)');
        ctx.fillStyle = sg; ctx.fillRect(b[0], b[1], b[2] - b[0], b[3] - b[1]);
      }
    }
    if (id === 'sand' || id === 'beach') this.patternFill(patterns.grain, b, 0.08, 1);
    if (id === 'waste') this.patternFill(patterns.dune, b, 0.2, 1);
    if (id === 'roof') this.patternFill(patterns.roof, b, 0.25, 1);
    if (id === 'carpet') this.patternFill(patterns.carpet, b, 0.05, 1);
    if (id === 'bridge') this.patternFill(patterns.planks, b, 0.25, 1);
    if (id === 'road') { ctx.strokeStyle = 'rgba(255,255,255,0.12)'; ctx.lineWidth = 0.25; for (let x = b[0]; x < b[2]; x += 3) { ctx.beginPath(); ctx.moveTo(x, b[1]); ctx.lineTo(x + 2, b[3]); ctx.stroke(); } this.patternFill(patterns.grain, b, 0.06, 0.6); }
    if (id === 'ice') {
      const g = ctx.createLinearGradient(b[0], b[1], b[2], b[3]);
      g.addColorStop(0, 'rgba(255,255,255,0.5)'); g.addColorStop(0.5, 'rgba(255,255,255,0)'); g.addColorStop(1, 'rgba(160,220,255,0.4)');
      ctx.fillStyle = g; ctx.fillRect(b[0], b[1], b[2] - b[0], b[3] - b[1]);
      ctx.strokeStyle = 'rgba(255,255,255,0.6)'; ctx.lineWidth = 0.3;
      for (let i = 0; i < 6; i++) { const x = b[0] + ((i * 37) % (b[2] - b[0])), y = b[1] + ((i * 23) % (b[3] - b[1])); ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 4, y + 2); ctx.lineTo(x + 6, y - 1); ctx.stroke(); }
    }
    if (id === 'water' && !still) this.waterRipples(s, b, t);
    if (id === 'redrock') { // mesas: layered strata with a deep shadow
      ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(b[0], (b[1] + b[3]) / 2, b[2] - b[0], (b[3] - b[1]) / 2);
      for (let y = b[1]; y < b[3]; y += 3) { ctx.fillStyle = (Math.floor(y / 3) % 2) ? 'rgba(255,200,150,0.18)' : 'rgba(90,30,10,0.18)'; ctx.fillRect(b[0], y, b[2] - b[0], 1.6); }
    }
    if (id === 'pot') { const g = ctx.createRadialGradient((b[0] + b[2]) / 2 - 0.4, (b[1] + b[3]) / 2 - 0.4, 0, (b[0] + b[2]) / 2, (b[1] + b[3]) / 2, (b[2] - b[0]) / 2); g.addColorStop(0, 'rgba(120,80,20,0.15)'); g.addColorStop(0.75, 'rgba(90,60,15,0.3)'); g.addColorStop(1, 'rgba(40,30,5,0.55)'); ctx.fillStyle = g; ctx.fillRect(b[0], b[1], b[2] - b[0], b[3] - b[1]); this.patternFill(patterns.grain, b, 0.08, 1); }
    if (id === 'snow') { ctx.fillStyle = 'rgba(190,215,255,0.35)'; for (let i = 0; i < 10; i++) { ctx.beginPath(); ctx.arc(b[0] + ((i * 13.7) % (b[2] - b[0])), b[1] + ((i * 7.9) % (b[3] - b[1])), 1.6, 0, TAU); ctx.fill(); } }
    if (id === 'mud') { ctx.fillStyle = 'rgba(40,25,10,0.35)'; ctx.fillRect(b[0], b[1], b[2] - b[0], b[3] - b[1]); if (!still) for (let i = 0; i < 5; i++) { const ph = (t * 0.7 + i * 0.37) % 1; ctx.strokeStyle = `rgba(200,170,120,${0.6 * (1 - ph)})`; ctx.lineWidth = 0.25; ctx.beginPath(); ctx.arc(b[0] + ((i * 5.3) % (b[2] - b[0])), b[1] + ((i * 3.1) % (b[3] - b[1])), 0.3 + ph * 1.2, 0, TAU); ctx.stroke(); } }
    if (id === 'deep') this.patternFill(patterns.mottle, b, 0.3, 1);
    if (id === 'rock') { ctx.fillStyle = 'rgba(0,0,0,0.12)'; for (let i = 0; i < 6; i++) { ctx.beginPath(); ctx.arc(b[0] + ((i * 7.3) % (b[2] - b[0])), b[1] + ((i * 5.1) % (b[3] - b[1])), 1.2, 0, TAU); ctx.fill(); } }
    ctx.restore();
    ctx.beginPath(); this.path(s); // texture passes above replace the current path — re-trace the outline for the edge
    // edges
    ctx.lineWidth = Math.max(0.25, 1.2 / this.cam.s);
    if (id === 'sand') { ctx.strokeStyle = real ? (greenside ? 'rgba(46,84,28,0.6)' : 'rgba(70,95,40,0.45)') : 'rgba(160,120,50,0.5)'; if (real) ctx.lineWidth = greenside ? 0.8 : 0.5; ctx.stroke(); }
    else if (id === 'pot') { ctx.strokeStyle = 'rgba(60,90,30,0.9)'; ctx.lineWidth = Math.max(0.5, 2.4 / this.cam.s); ctx.stroke(); }
    else if (id === 'redrock') { ctx.strokeStyle = '#7a2e16'; ctx.lineWidth = Math.max(0.5, 2 / this.cam.s); ctx.stroke(); }
    else if (id === 'water' && s.kind === 'sea') { // surf crashing against the cliffs
      if (!still) { ctx.strokeStyle = `rgba(255,255,255,${0.55 + 0.25 * Math.sin(t * 2)})`; ctx.lineWidth = Math.max(0.8, 3 / this.cam.s); ctx.setLineDash([4, 3]); ctx.lineDashOffset = -t * 4; ctx.stroke(); ctx.setLineDash([]); }
    }
    else if (id === 'water') { if (real) { ctx.strokeStyle = 'rgba(92,72,40,0.5)'; ctx.lineWidth = 0.9; ctx.stroke(); ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 0.3; ctx.stroke(); } else { ctx.strokeStyle = 'rgba(255,255,255,0.65)'; ctx.lineWidth = Math.max(0.4, 2 / this.cam.s); ctx.stroke(); } }
    else if (id === 'green' && real) { ctx.strokeStyle = 'rgba(255,255,255,0.18)'; ctx.lineWidth = 0.35; ctx.stroke(); }
    else if (id === 'green' || id === 'turf' || id === 'ice') { ctx.strokeStyle = 'rgba(255,255,255,0.25)'; ctx.stroke(); }
    else if (id === 'roof') { ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.lineWidth = 0.6; ctx.stroke(); }
    else if (id === 'fairway' && real) { ctx.strokeStyle = 'rgba(0,60,0,0.12)'; ctx.lineWidth = 0.5; ctx.stroke(); }
  }
  path(s) { if (this.hole.mini || this.hole.base === 'void') shapePath(this.ctx, s); else organicPath(this.ctx, s); }
  waterRipples(s, b, t) {
    const { ctx } = this;
    ctx.strokeStyle = 'rgba(255,255,255,0.26)'; ctx.lineWidth = 0.45;
    ctx.setLineDash([3, 6]);
    for (let y = b[1] - 6; y < b[3] + 6; y += 5) {
      ctx.beginPath();
      for (let x = b[0]; x <= b[2]; x += 3) ctx.lineTo(x, y + Math.sin(x * 0.25 + t * 2 + y) * 0.8);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    if (!this.hole.mini) { // sun glints drifting across the surface
      const p = ctx.createPattern(patterns.sparkle, 'repeat');
      if (p.setTransform) p.setTransform(new DOMMatrix([0.25, 0, 0, 0.25, (t * 1.3) % 16, (t * 0.4) % 16]));
      ctx.globalAlpha = 0.45 + 0.25 * Math.sin(t * 1.7); ctx.fillStyle = p; ctx.fillRect(b[0], b[1], b[2] - b[0], b[3] - b[1]); ctx.globalAlpha = 1;
    }
  }

  patternFill(pat, b, scale, alpha) {
    const { ctx } = this;
    const p = ctx.createPattern(pat, 'repeat');
    if (p.setTransform) p.setTransform(new DOMMatrix([scale, 0, 0, scale, 0, 0]));
    ctx.globalAlpha = alpha; ctx.fillStyle = p;
    ctx.fillRect(b[0], b[1], b[2] - b[0], b[3] - b[1]);
    ctx.globalAlpha = 1;
  }

  // Ground: on real-grass holes the static layers (turf, cuts, bunkers, shading) are painted once per hole
  // into an image and reused every frame — only water shimmer is drawn live. Zoomed right in, it's
  // painted directly at full detail instead.
  drawGround(t) {
    const h = this.hole;
    const bakeable = !this.thumb && !h.mini && h.base !== 'void' && h.base !== 'water' && typeof document !== 'undefined';
    if (bakeable) {
      if (!this.gb || this.gb.h !== h) this.gb = this.bakeGround();
      const B = this.gb;
      if (B && this.cam.s <= B.s * 1.5) {
        const { ctx, view: v } = this;
        if (v.x0 < B.x0 || v.y0 < B.y0 || v.x1 > B.x0 + B.w || v.y1 > B.y0 + B.hy) { // beyond the baked area: same textures, so there's no seam
          this.patternFill(patterns.mottle, [v.x0, v.y0, v.x1, v.y1], 0.4, 1); this.patternFill(patterns.grass, [v.x0, v.y0, v.x1, v.y1], 0.12, 0.7); this.patternFill(patterns.clumps, [v.x0, v.y0, v.x1, v.y1], 0.2, 0.45);
        }
        ctx.save(); ctx.imageSmoothingEnabled = true; ctx.drawImage(B.c, B.x0, B.y0, B.w, B.hy); ctx.restore();
        for (const sh of h.shapes) if (sh.s === 'water' && shapeVisible(sh, v)) { ctx.save(); ctx.beginPath(); this.path(sh); ctx.clip(); this.waterRipples(sh, shapeBounds(sh), t); ctx.restore(); }
        return;
      }
    }
    this.paintGround(t, false);
  }
  bakeGround() {
    const h = this.hole, x0 = -170, y0 = -170, x1 = h.w + 170, y1 = h.h + 170;
    const low = (navigator.hardwareConcurrency || 8) <= 4 || Math.min(screen.width, screen.height) < 600;
    const sc = Math.min(low ? 2 : 3, 4096 / (x1 - x0), 4096 / (y1 - y0));
    const W = Math.ceil((x1 - x0) * sc), H = Math.ceil((y1 - y0) * sc);
    let c;
    try { c = document.createElement('canvas'); c.width = W; c.height = H; } catch { return null; }
    const g = c.getContext('2d'); if (!g) return null;
    const keep = { ctx: this.ctx, view: this.view, cam: this.cam };
    this.ctx = g; this.view = { x0, y0, x1, y1 }; this.cam = { ...this.cam, s: sc };
    try {
      g.fillStyle = this.pal[h.base] || this.pal.bg; g.fillRect(0, 0, W, H);
      g.setTransform(sc, 0, 0, sc, -x0 * sc, -y0 * sc);
      this.paintGround(0, true);
      // feather the outer edge so the baked turf melts into the surrounding grass
      g.setTransform(1, 0, 0, 1, 0, 0);
      const f = Math.round(60 * sc), m = document.createElement('canvas'); m.width = W; m.height = H;
      const mg = m.getContext('2d'); mg.fillStyle = '#000'; mg.fillRect(f, f, W - 2 * f, H - 2 * f);
      for (const [x, y, w2, h2, gx0, gy0, gx1, gy1] of [[f, 0, W - 2 * f, f, 0, 0, 0, f], [f, H - f, W - 2 * f, f, 0, H, 0, H - f], [0, f, f, H - 2 * f, 0, 0, f, 0], [W - f, f, f, H - 2 * f, W, 0, W - f, 0]]) {
        const gr = mg.createLinearGradient(gx0, gy0, gx1, gy1); gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(0,0,0,1)'); mg.fillStyle = gr; mg.fillRect(x, y, w2, h2);
      }
      for (const [cx, cy] of [[f, f], [W - f, f], [f, H - f], [W - f, H - f]]) { const gr = mg.createRadialGradient(cx, cy, 0, cx, cy, f); gr.addColorStop(0, 'rgba(0,0,0,1)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); mg.fillStyle = gr; mg.fillRect(cx - f, cy - f, f * 2, f * 2); }
      g.globalCompositeOperation = 'destination-in'; g.drawImage(m, 0, 0); g.globalCompositeOperation = 'source-over';
    } finally { Object.assign(this, keep); }
    return { h, c, s: sc, x0, y0, w: W / sc, hy: H / sc };
  }
  paintGround(t, still) {
    const { ctx, hole: h, pal, view: v } = this;
    // base texture over the visible area
    if (h.base === 'water') { // open ocean (Island Paradise)
      ctx.strokeStyle = 'rgba(255,255,255,0.22)'; ctx.lineWidth = 0.5; ctx.setLineDash([3, 7]);
      for (let y = Math.floor(v.y0 / 6) * 6; y < v.y1; y += 6) { ctx.beginPath(); for (let x = v.x0; x <= v.x1; x += 4) ctx.lineTo(x, y + Math.sin(x * 0.18 + t * 1.6 + y) * 1); ctx.stroke(); }
      ctx.setLineDash([]);
      for (const s of h.shapes) if (s.kind === 'isle' || (s.kind === 'island' && s.g === 'ellipse')) { // shallows around each island
        const g = ctx.createRadialGradient(s.x, s.y, Math.min(s.rx, s.ry), s.x, s.y, Math.max(s.rx, s.ry) + 16);
        g.addColorStop(0, 'rgba(160,250,240,0.75)'); g.addColorStop(1, 'rgba(160,250,240,0)');
        ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(s.x, s.y, s.rx + 16, s.ry + 16, s.rot || 0, 0, TAU); ctx.fill();
      }
    } else if (h.base !== 'void') {
      const pat = h.base === 'waste' ? patterns.dune : patterns.grass;
      void still;
      if (h.base !== 'waste') this.patternFill(patterns.mottle, [v.x0, v.y0, v.x1, v.y1], 0.4, 1);
      this.patternFill(pat, [v.x0, v.y0, v.x1, v.y1], h.base === 'waste' ? 0.2 : 0.12, 0.7);
      // decorative flowers / stones
      for (const d of this.decor) {
        if (d.x < v.x0 || d.x > v.x1 || d.y < v.y0 || d.y > v.y1) continue;
        if (h.base === 'waste') { ctx.fillStyle = 'rgba(140,100,60,0.35)'; ctx.beginPath(); ctx.arc(d.x, d.y, 0.6 + d.r, 0, TAU); ctx.fill(); }
        else if (h.mini) { ctx.fillStyle = ['#ff6bcb', '#ffd32a', '#ffffff', '#ff4757'][Math.floor(d.k * 4)]; for (let k = 0; k < 5; k++) { ctx.beginPath(); ctx.arc(d.x + Math.cos(k * 1.256) * 0.3, d.y + Math.sin(k * 1.256) * 0.3, 0.18, 0, TAU); ctx.fill(); } ctx.fillStyle = '#ffd32a'; ctx.beginPath(); ctx.arc(d.x, d.y, 0.12, 0, TAU); ctx.fill(); }
        else if (d.k < 0.25) { ctx.fillStyle = ['#ffffff', '#ffd32a', '#ff9ff3'][Math.floor(d.r * 3)]; ctx.beginPath(); ctx.arc(d.x, d.y, 0.45, 0, TAU); ctx.fill(); }
      }
    }
    drawBackdrop(ctx, h, v, t);
    // depth for floating islands, rooftops and ravines
    for (const s of h.shapes) {
      if (h.base === 'void' && s.s !== 'void' && (s.kind === 'island' || s.s === 'roof' || s.s === 'tee' || (h.theme === 'fantasy' && s.s === 'rough'))) {
        ctx.save();
        if (s.s === 'roof') {
          const dropH = 14;
          ctx.fillStyle = shade(s.kind === 'roofB' ? pal.roofB : pal.roof, -60);
          ctx.fillRect(s.x, s.y + s.h, s.w, dropH);
          ctx.fillStyle = 'rgba(255,230,140,0.55)';
          for (let x = s.x + 3; x < s.x + s.w - 2; x += 6) for (let y = s.y + s.h + 3; y < s.y + s.h + dropH - 2; y += 5) if ((x * 7 + y * 3) % 5 < 2.5) ctx.fillRect(x, y, 2, 2);
        } else if (s.kind === 'island') {
          ctx.translate(0, 7);
          ctx.beginPath(); shapePath(ctx, s);
          const b = shapeBounds(s);
          const g = ctx.createLinearGradient(0, b[1], 0, b[3] + 8);
          g.addColorStop(0, '#6b4a2b'); g.addColorStop(1, '#2d1b3d');
          ctx.fillStyle = g; ctx.fill();
        }
        ctx.restore();
      }
    }
    // rough in tiers, like a tour setup: first cut hugging the fairway, intermediate rough, then the heavy stuff
    const realGrass = !h.mini && h.base !== 'void' && h.base !== 'waste' && h.base !== 'water' && isHex(pal.rough) && isHex(pal.fairway);
    if (realGrass) {
      ctx.save(); ctx.lineJoin = 'round'; ctx.lineCap = 'round';
      const inter = mix(pal.rough, pal.fairway, 0.28), first = mix(pal.rough, pal.fairway, 0.6), apron = mix(pal.fringe || pal.fairway, pal.fairway, 0.4);
      const cuts = h.shapes.filter((q) => (q.s === 'fairway' || q.s === 'tee' || q.s === 'fringe' || q.s === 'green') && shapeVisible(q, { x0: v.x0 - 12, y0: v.y0 - 12, x1: v.x1 + 12, y1: v.y1 + 12 }));
      for (const [col, w, which] of [[inter, 13, 'fairway'], [first, 4.6, 'fairway'], [inter, 7, 'green'], [first, 3.4, 'tee']]) {
        ctx.strokeStyle = col; ctx.lineWidth = w;
        for (const q of cuts) if (q.s === which || (which === 'green' && (q.s === 'fringe' || q.s === 'green'))) { ctx.beginPath(); this.path(q); ctx.stroke(); }
      }
      ctx.restore();
      void apron;
      // the heavy rough reads as clumpy, darker grass
      this.patternFill(patterns.clumps, [v.x0, v.y0, v.x1, v.y1], 0.2, 0.45);
    }
    for (const s of h.shapes) {
      if (!shapeVisible(s, v)) continue;
      if (s.s === 'void') { // ravine / chasm
        ctx.beginPath(); shapePath(ctx, s);
        const b = shapeBounds(s);
        const g = ctx.createLinearGradient(0, b[1], 0, b[3]);
        if (s.kind === 'canyon') { g.addColorStop(0, '#7a2e16'); g.addColorStop(0.5, '#2a0f07'); g.addColorStop(1, '#9a4423'); }
        else { g.addColorStop(0, '#20232c'); g.addColorStop(0.5, '#0c0d12'); g.addColorStop(1, '#3a3f4c'); }
        ctx.fillStyle = g; ctx.fill();
        ctx.strokeStyle = '#6d665a'; ctx.lineWidth = 1.2; ctx.stroke();
        continue;
      }
      if (s.s === 'oob') continue;
      if (s.s === 'water' && realGrass && s.kind !== 'sea' && s.kind !== 'ocean') { ctx.save(); ctx.lineJoin = 'round'; ctx.strokeStyle = mix(pal.rough, '#5a4a2a', 0.35); ctx.lineWidth = 3.2; ctx.beginPath(); this.path(s); ctx.stroke(); ctx.restore(); } // a muddy, reedy bank
      if (s.s === 'sand' && realGrass) { ctx.save(); ctx.lineJoin = 'round'; ctx.strokeStyle = 'rgba(30,60,15,0.25)'; ctx.lineWidth = 2.2; ctx.translate(0.5, 0.45); ctx.beginPath(); this.path(s); ctx.stroke(); ctx.restore(); } // the grass face around the bunker
      ctx.beginPath(); this.path(s);
      this.fillSurface(s, t, still);
      if (s.kind === 'pool') { ctx.strokeStyle = '#f1f5f9'; ctx.lineWidth = 1; ctx.strokeRect(s.x, s.y, s.w, s.h); }
      if (s.tee && !s.mini) {
        ctx.fillStyle = '#fff';
        for (const dx of [-6, 6]) { ctx.beginPath(); ctx.arc(s.x + s.w / 2 + dx, s.y + 4, 0.8, 0, TAU); ctx.fill(); }
      }
      if (s.tee && s.mini) { ctx.fillStyle = 'rgba(255,255,255,0.3)'; ctx.fillRect(s.x, s.y, s.w, s.h); ctx.strokeStyle = 'rgba(255,255,255,0.8)'; ctx.lineWidth = 0.15; ctx.strokeRect(s.x, s.y, s.w, s.h); }
    }
    // the lie of the land: soft hill-shading of the fairway & rough undulation (lit from the upper left)
    if (!h.mini) {
      if (this.shadeFor !== h) { this.shadeFor = h; this.hillShade = bakeHillShade(h); }
      if (this.hillShade) { ctx.save(); ctx.imageSmoothingEnabled = true; ctx.drawImage(this.hillShade.c, this.hillShade.x0, this.hillShade.y0, this.hillShade.w, this.hillShade.h); ctx.restore(); }
    }
  }

  drawSlopes(t) {
    const { ctx, hole: h } = this;
    if (!h.slopes) return;
    for (const z of h.slopes) {
      const m = Math.hypot(z.sx, z.sy); if (m < 0.3) continue;
      const b = shapeBounds(z);
      ctx.save(); ctx.beginPath(); shapePath(ctx, z); ctx.clip(); ctx.beginPath();
      const ux = z.sx / m, uy = z.sy / m;
      const step = h.mini ? 2.2 : z.green ? 3.5 : 7;
      const off = (t * (0.6 + m * 0.2)) % 1;
      ctx.strokeStyle = `rgba(255,255,255,${z.green || h.mini ? 0.35 : 0.22})`;
      ctx.lineWidth = h.mini ? 0.18 : 0.3;
      for (let x = b[0]; x < b[2]; x += step) for (let y = b[1]; y < b[3]; y += step) {
        const cx = x + ux * off * step, cy = y + uy * off * step;
        const L = step * 0.3;
        ctx.beginPath();
        ctx.moveTo(cx - uy * L - ux * L * 0.6, cy + ux * L - uy * L * 0.6);
        ctx.lineTo(cx + ux * L * 0.4, cy + uy * L * 0.4);
        ctx.lineTo(cx + uy * L - ux * L * 0.6, cy - ux * L - uy * L * 0.6);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  drawPads(t) {
    const { ctx, hole: h } = this;
    for (const p of h.pads || []) {
      ctx.save(); ctx.translate(p.x, p.y);
      const a = Math.atan2(p.dy ?? -1, p.dx ?? 0);
      ctx.rotate(a);
      if (p.type === 'jump') {
        const r = p.r;
        const g = ctx.createLinearGradient(-r, 0, r, 0); g.addColorStop(0, '#ff9f1a'); g.addColorStop(1, '#ffd32a');
        ctx.fillStyle = g; ctx.beginPath(); ctx.roundRect(-r, -r * 0.9, r * 2, r * 1.8, r * 0.3); ctx.fill();
        ctx.strokeStyle = '#7a3d00'; ctx.lineWidth = r * 0.12; ctx.stroke();
        ctx.strokeStyle = '#fff'; ctx.lineWidth = r * 0.15;
        for (let i = -1; i <= 1; i++) { ctx.beginPath(); ctx.moveTo(i * r * 0.5 - r * 0.2, -r * 0.5); ctx.lineTo(i * r * 0.5 + r * 0.15, 0); ctx.lineTo(i * r * 0.5 - r * 0.2, r * 0.5); ctx.stroke(); }
      } else if (p.type === 'boost') {
        const r = p.r;
        ctx.fillStyle = 'rgba(30,201,255,0.35)'; ctx.beginPath(); ctx.roundRect(-r * 1.4, -r * 0.8, r * 2.8, r * 1.6, r * 0.4); ctx.fill();
        ctx.strokeStyle = '#7df9ff'; ctx.lineWidth = r * 0.18;
        const off = (t * 2) % 1;
        for (let i = 0; i < 3; i++) { const x = -r + ((i + off) / 3) * r * 2; ctx.globalAlpha = 0.4 + 0.6 * ((i + off) / 3); ctx.beginPath(); ctx.moveTo(x - r * 0.3, -r * 0.45); ctx.lineTo(x + r * 0.1, 0); ctx.lineTo(x - r * 0.3, r * 0.45); ctx.stroke(); }
        ctx.globalAlpha = 1;
      }
      ctx.restore();
    }
    for (const [i, p] of (h.portals || []).entries()) {
      for (const [k, q] of [p.a, p.b].entries()) {
        ctx.save(); ctx.translate(q.x, q.y);
        if (p.kind === 'tunnel') {
          ctx.fillStyle = '#333'; ctx.beginPath(); ctx.arc(0, 0, p.r * 1.25, 0, TAU); ctx.fill();
          ctx.fillStyle = '#0a0a0a'; ctx.beginPath(); ctx.arc(0, 0, p.r * 0.95, 0, TAU); ctx.fill();
          ctx.strokeStyle = k ? '#ffd32a' : '#2ed573'; ctx.lineWidth = 0.3; ctx.beginPath(); ctx.arc(0, 0, p.r * 1.25, 0, TAU); ctx.stroke();
        } else {
          const cols = k ? ['#ff9ff3', '#c77dff'] : ['#7df9ff', '#4cc9f0'];
          for (let j = 3; j >= 1; j--) {
            ctx.rotate(t * (k ? -2 : 2));
            ctx.strokeStyle = cols[j % 2]; ctx.lineWidth = 0.35; ctx.globalAlpha = 0.4 + j * 0.2;
            ctx.beginPath(); ctx.arc(0, 0, p.r * (0.4 + j * 0.25), 0, Math.PI * 1.5); ctx.stroke();
          }
          ctx.globalAlpha = 1;
        }
        ctx.restore();
      }
      void i;
    }
  }

  drawWalls() {
    const { ctx, hole: h } = this;
    for (const w of h.walls || []) {
      ctx.lineCap = 'round';
      if (w.kind === 'rail') {
        ctx.strokeStyle = 'rgba(0,0,0,0.25)'; ctx.lineWidth = w.t + 0.4;
        ctx.beginPath(); ctx.moveTo(w.x1 + 0.3, w.y1 + 0.4); ctx.lineTo(w.x2 + 0.3, w.y2 + 0.4); ctx.stroke();
        ctx.strokeStyle = '#8b5a2b'; ctx.lineWidth = w.t;
        ctx.beginPath(); ctx.moveTo(w.x1, w.y1); ctx.lineTo(w.x2, w.y2); ctx.stroke();
        ctx.strokeStyle = '#c98b4b'; ctx.lineWidth = w.t * 0.4;
        ctx.beginPath(); ctx.moveTo(w.x1, w.y1 - 0.1); ctx.lineTo(w.x2, w.y2 - 0.1); ctx.stroke();
      } else {
        ctx.strokeStyle = '#d7dbe4'; ctx.lineWidth = w.t || 0.8;
        ctx.beginPath(); ctx.moveTo(w.x1, w.y1); ctx.lineTo(w.x2, w.y2); ctx.stroke();
        ctx.strokeStyle = '#6b7280'; ctx.lineWidth = 0.25;
        ctx.beginPath(); ctx.moveTo(w.x1, w.y1 + 0.3); ctx.lineTo(w.x2, w.y2 + 0.3); ctx.stroke();
      }
    }
  }

  drawMarkers() {
    const { ctx, hole: h } = this;
    if (!h.markers) return;
    ctx.font = `bold 6px system-ui, sans-serif`; ctx.textAlign = 'center';
    for (let yd = 50; yd <= 450; yd += 50) {
      const y = h.tee.y - yd;
      if (y < 0) break;
      ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.lineWidth = 0.6; ctx.setLineDash([3, 3]);
      ctx.beginPath(); ctx.moveTo(45, y); ctx.lineTo(h.w - 45, y); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(255,255,255,0.85)'; ctx.fillText(`${yd}`, 30, y + 2); ctx.fillText(`${yd}`, h.w - 30, y + 2);
    }
  }

  drawCup(t) {
    const { ctx, hole: h } = this;
    if (h.drive) return;
    const r = Math.max(h.cupR, 2.2 / this.cam.s);
    ctx.fillStyle = 'rgba(255,255,255,0.9)'; ctx.beginPath(); ctx.arc(h.pin.x, h.pin.y, r * 1.25, 0, TAU); ctx.fill();
    ctx.fillStyle = '#111'; ctx.beginPath(); ctx.arc(h.pin.x, h.pin.y, r, 0, TAU); ctx.fill();
    // pulsing target ring so the cup is always easy to find
    const pr = r * (2 + ((t * 0.8) % 1) * 4);
    ctx.strokeStyle = `rgba(255,255,255,${0.5 * (1 - ((t * 0.8) % 1))})`; ctx.lineWidth = 1.5 / this.cam.s;
    ctx.beginPath(); ctx.arc(h.pin.x, h.pin.y, pr, 0, TAU); ctx.stroke();
  }

  drawFlag(t) {
    const { ctx, hole: h } = this;
    if (h.drive) return;
    const s = this.cam.s;
    const pole = Math.max(4, 34 / s, h.mini ? 3 : 7);
    const x = h.pin.x, y = h.pin.y;
    ctx.strokeStyle = 'rgba(0,0,0,0.25)'; ctx.lineWidth = Math.max(0.15, 2 / s);
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + pole * 0.5, y + pole * 0.2); ctx.stroke();
    ctx.strokeStyle = '#f5f5f5'; ctx.lineWidth = Math.max(0.15, 2.2 / s);
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y - pole); ctx.stroke();
    const fw = pole * 0.55, fh = pole * 0.32;
    const wave = Math.sin(t * 6) * fh * 0.15;
    const wind = h.wind || { x: 1, y: 0 }, dir = wind.x < -0.5 ? -1 : 1;
    ctx.fillStyle = h.mini ? '#ff4757' : '#ffd32a';
    ctx.beginPath(); ctx.moveTo(x, y - pole);
    ctx.quadraticCurveTo(x + dir * fw * 0.5, y - pole + wave, x + dir * fw, y - pole + fh * 0.5 + wave);
    ctx.quadraticCurveTo(x + dir * fw * 0.5, y - pole + fh + wave * 0.5, x, y - pole + fh);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.3)'; ctx.lineWidth = Math.max(0.1, 1 / s); ctx.stroke();
    ctx.fillStyle = '#222'; ctx.font = `bold ${fh * 0.7}px system-ui`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(String(h.num), x + dir * fw * 0.42, y - pole + fh * 0.5 + wave * 0.6);
    ctx.textBaseline = 'alphabetic';
  }

  drawObstacleShadows(t) {
    const { ctx, hole: h } = this;
    // soft shadows cast down-right (the sun is upper left); taller trees throw longer shadows
    for (const tr of h.trees) {
      if (tr.x < this.view.x0 - 20 || tr.x > this.view.x1 || tr.y < this.view.y0 - 20 || tr.y > this.view.y1) continue;
      const L = Math.min(tr.r * 1.4, (tr.h || 8) * 0.22);
      softShadow(ctx, tr.x + tr.r * 0.25 + L, tr.y + tr.r * 0.2 + L * 0.7, tr.r * 1.2 + L * 0.3, tr.r * 0.95, 0.5, tr.kind === 'gorse' ? 0.18 : 0.32);
    }
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    for (const b of h.boxes || []) ctx.fillRect(b.x - b.hw + 1, b.y - b.hh + 1.2, b.hw * 2, b.hh * 2 + 1);
    for (const m of h.movers || []) {
      if (m.type === 'spinner') continue;
      const st = moverState(m, t);
      const hh = m.h > 10 ? m.h : 0;
      ctx.beginPath(); ctx.ellipse(st.x + hh * 0.12, st.y + hh * 0.1, (m.r || m.hw || 1.5) * 1.1, (m.r || m.hh || 1.5) * 0.8, 0, 0, TAU); ctx.fill();
    }
  }

  drawTrees(t, dt) {
    const { ctx, hole: h, view: v } = this;
    const wn = windAt(h, t), wk = 0.011; // trees lean & sway with the (gusting) wind
    for (const tr of h.trees) {
      if (tr.x < v.x0 || tr.x > v.x1 || tr.y < v.y0 || tr.y > v.y1) continue;
      let ox = 0;
      const sh = this.treeShake.get(tr);
      if (sh) { ox = Math.sin(sh * 40) * sh * 1.2; const n = sh - dt; if (n <= 0) this.treeShake.delete(tr); else this.treeShake.set(tr, n); }
      ctx.save(); ctx.translate(tr.x + ox, tr.y - Math.min(tr.h, 6) * 0.15);
      const r = tr.r;
      const sw = (0.75 + 0.35 * Math.sin(t * 2.3 + tr.x * 0.7)) * wk * Math.min(tr.h, 18);
      const lean = { x: Math.max(-3, Math.min(3, wn.x * sw)), y: Math.max(-3, Math.min(3, wn.y * sw)) };
      if (!h.mini && drawTreeSprite(ctx, tr, lean, this.cam.s * this.dpr, h.theme)) { ctx.restore(); continue; }
      if (drawSceneTree(ctx, tr, t, lean)) { ctx.restore(); continue; }
      if (tr.kind === 'palm' || tr.kind === 'pine') ctx.translate(lean.x * 0.6, lean.y * 0.6);
      if (tr.kind === 'palm') {
        ctx.fillStyle = '#7a5230'; ctx.beginPath(); ctx.arc(0, 0, r * 0.25, 0, TAU); ctx.fill();
        const sway = Math.sin(t * 1.2 + tr.x) * 0.06;
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * TAU + sway + tr.y;
          ctx.fillStyle = i % 2 ? '#2f9e44' : '#43b85a';
          ctx.save(); ctx.rotate(a);
          ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(r * 0.6, -r * 0.45, r * 1.15, 0); ctx.quadraticCurveTo(r * 0.6, r * 0.25, 0, 0); ctx.fill();
          ctx.restore();
        }
        ctx.fillStyle = '#8a5a2b'; for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.arc(Math.cos(i * 2.1) * r * 0.15, Math.sin(i * 2.1) * r * 0.15, r * 0.11, 0, TAU); ctx.fill(); }
      } else if (tr.kind === 'pine') {
        const layers = [['#1d5e33', 1], ['#2a7a42', 0.72], ['#3a9653', 0.45]];
        for (const [c, k] of layers) { ctx.fillStyle = c; starPath(ctx, 0, 0, r * k, r * k * 0.7, 9); ctx.fill(); }
        if (h.theme === 'mountain') { ctx.fillStyle = 'rgba(255,255,255,0.75)'; starPath(ctx, -r * 0.05, -r * 0.05, r * 0.18, r * 0.1, 6); ctx.fill(); }
      } else if (tr.kind === 'cactus') {
        ctx.fillStyle = '#2f8f4e';
        ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.fill();
        ctx.beginPath(); ctx.arc(r * 1.1, -r * 0.2, r * 0.5, 0, TAU); ctx.fill();
        ctx.beginPath(); ctx.arc(-r * 1.05, r * 0.25, r * 0.45, 0, TAU); ctx.fill();
        ctx.strokeStyle = '#4fb86f'; ctx.lineWidth = r * 0.12;
        for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(Math.cos(a) * r * 0.9, Math.sin(a) * r * 0.9); ctx.stroke(); }
        if ((tr.x * 13) % 3 < 1) { ctx.fillStyle = '#ff6bcb'; ctx.beginPath(); ctx.arc(0, 0, r * 0.3, 0, TAU); ctx.fill(); }
      } else if (tr.kind === 'boulder') {
        ctx.fillStyle = '#9b8f84'; blobPath(ctx, 0, 0, r, tr.x); ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.25)'; ctx.beginPath(); ctx.ellipse(-r * 0.3, -r * 0.3, r * 0.4, r * 0.25, -0.5, 0, TAU); ctx.fill();
      } else if (tr.kind === 'crystal') {
        const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r * 2.2); g.addColorStop(0, 'rgba(199,125,255,0.45)'); g.addColorStop(1, 'rgba(199,125,255,0)');
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, r * 2.2, 0, TAU); ctx.fill();
        for (let i = 0; i < 4; i++) {
          ctx.save(); ctx.rotate(i * 1.6 + tr.x);
          ctx.fillStyle = ['#c77dff', '#7df9ff', '#ff9ff3', '#9d4edd'][i];
          ctx.beginPath(); ctx.moveTo(0, -r * 1.2); ctx.lineTo(r * 0.4, 0); ctx.lineTo(0, r * 0.3); ctx.lineTo(-r * 0.4, 0); ctx.closePath(); ctx.fill();
          ctx.restore();
        }
      } else {
        ctx.fillStyle = '#2f8a45'; ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.fill();
      }
      ctx.restore();
    }
    for (const bp of h.bumpers || []) {
      ctx.save(); ctx.translate(bp.x, bp.y);
      if (bp.kind === 'mushroom') {
        ctx.fillStyle = '#ff4d6d'; ctx.beginPath(); ctx.arc(0, -0.4, bp.r * 1.1, 0, TAU); ctx.fill();
        ctx.fillStyle = '#fff'; for (let i = 0; i < 5; i++) { ctx.beginPath(); ctx.arc(Math.cos(i * 1.3) * bp.r * 0.6, -0.4 + Math.sin(i * 1.3) * bp.r * 0.6, bp.r * 0.2, 0, TAU); ctx.fill(); }
      } else {
        const g = ctx.createRadialGradient(-bp.r * 0.3, -bp.r * 0.3, 0, 0, 0, bp.r);
        g.addColorStop(0, '#fff'); g.addColorStop(0.4, '#ff6bcb'); g.addColorStop(1, '#a1006b');
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, bp.r, 0, TAU); ctx.fill();
        ctx.strokeStyle = '#ffd32a'; ctx.lineWidth = 0.2; ctx.stroke();
      }
      ctx.restore();
    }
  }

  drawBoxes(t) {
    const { ctx, hole: h } = this;
    for (const b of h.boxes || []) {
      ctx.save(); ctx.translate(b.x, b.y);
      ctx.fillStyle = '#6b7280'; ctx.fillRect(-b.hw, -b.hh + 0.8, b.hw * 2, b.hh * 2);
      ctx.fillStyle = b.kind === 'tank' ? '#b45309' : '#d1d5db'; ctx.fillRect(-b.hw, -b.hh, b.hw * 2, b.hh * 2 - 0.4);
      if (b.kind === 'ac') {
        ctx.fillStyle = '#374151'; ctx.beginPath(); ctx.arc(0, -0.2, Math.min(b.hw, b.hh) * 0.7, 0, TAU); ctx.fill();
        ctx.strokeStyle = '#9ca3af'; ctx.lineWidth = 0.35;
        for (let i = 0; i < 3; i++) { const a = t * 8 + (i * TAU) / 3; ctx.beginPath(); ctx.moveTo(0, -0.2); ctx.lineTo(Math.cos(a) * Math.min(b.hw, b.hh) * 0.6, -0.2 + Math.sin(a) * Math.min(b.hw, b.hh) * 0.6); ctx.stroke(); }
      } else if (b.kind === 'vent') {
        ctx.strokeStyle = '#6b7280'; ctx.lineWidth = 0.3;
        for (let y = -b.hh + 0.6; y < b.hh - 0.6; y += 0.8) { ctx.beginPath(); ctx.moveTo(-b.hw + 0.5, y); ctx.lineTo(b.hw - 0.5, y); ctx.stroke(); }
      } else {
        ctx.fillStyle = '#92400e'; ctx.beginPath(); ctx.arc(0, -0.2, Math.min(b.hw, b.hh) * 0.8, 0, TAU); ctx.fill();
      }
      ctx.restore();
    }
  }

  drawMovers(t) {
    const { ctx, hole: h } = this;
    for (const m of h.movers || []) {
      const st = moverState(m, t);
      ctx.save();
      if (m.type === 'spinner') {
        ctx.translate(m.x, m.y);
        if (m.kind === 'windmill') {
          const hs = h.mini ? 2 : 3.5;
          ctx.fillStyle = h.mini ? '#e63946' : '#9d4edd'; ctx.fillRect(-hs, -hs, hs * 2, hs * 2);
          ctx.fillStyle = shade(h.mini ? '#e63946' : '#9d4edd', 40);
          ctx.beginPath(); ctx.moveTo(-hs - 0.5, -hs); ctx.lineTo(0, -hs * 1.9); ctx.lineTo(hs + 0.5, -hs); ctx.closePath(); ctx.fill();
        }
        for (const bl of st.blades) {
          ctx.save(); ctx.rotate(bl.ang);
          ctx.fillStyle = m.kind === 'bar' ? '#7df9ff' : '#fff7e6';
          ctx.strokeStyle = m.kind === 'bar' ? '#0096c7' : '#8b5a2b'; ctx.lineWidth = 0.18;
          ctx.fillRect(0.4, -m.w / 2, m.len, m.w); ctx.strokeRect(0.4, -m.w / 2, m.len, m.w);
          if (m.kind === 'windmill') { ctx.strokeStyle = 'rgba(139,90,43,0.6)'; for (let x = 1.5; x < m.len; x += 1.2) { ctx.beginPath(); ctx.moveTo(x, -m.w / 2); ctx.lineTo(x, m.w / 2); ctx.stroke(); } }
          ctx.restore();
        }
        ctx.fillStyle = '#ffd32a'; ctx.beginPath(); ctx.arc(0, 0, 0.7, 0, TAU); ctx.fill();
      } else {
        const lift = m.h > 10 ? m.h * Z_LIFT * 0.4 : 0;
        ctx.translate(st.x, st.y - lift);
        const k = m.kind;
        if (k === 'drone') {
          ctx.strokeStyle = '#111827'; ctx.lineWidth = 0.5;
          ctx.beginPath(); ctx.moveTo(-1.6, -1.6); ctx.lineTo(1.6, 1.6); ctx.moveTo(1.6, -1.6); ctx.lineTo(-1.6, 1.6); ctx.stroke();
          ctx.fillStyle = '#ef4444'; ctx.fillRect(-0.8, -0.6, 1.6, 1.2);
          for (const [x, y] of [[-1.6, -1.6], [1.6, -1.6], [-1.6, 1.6], [1.6, 1.6]]) {
            ctx.fillStyle = 'rgba(200,220,255,0.45)'; ctx.beginPath(); ctx.ellipse(x, y, 1, 0.35, t * 30, 0, TAU); ctx.fill();
          }
          ctx.fillStyle = Math.sin(t * 8) > 0 ? '#22c55e' : '#ef4444'; ctx.beginPath(); ctx.arc(0, 0.9, 0.25, 0, TAU); ctx.fill();
        } else if (k === 'cart') {
          ctx.rotate(Math.atan2(st.vy || 0, st.vx || 1));
          ctx.fillStyle = '#fafafa'; ctx.beginPath(); ctx.roundRect(-m.hw, -m.hh, m.hw * 2, m.hh * 2, 0.4); ctx.fill();
          ctx.fillStyle = '#16a34a'; ctx.fillRect(-m.hw * 0.4, -m.hh, m.hw * 0.8, m.hh * 2);
          ctx.fillStyle = '#111'; for (const [x, y] of [[-1.3, -1.3], [1.3, -1.3], [-1.3, 1.3], [1.3, 1.3]]) ctx.fillRect(x - 0.35, y - 0.15, 0.7, 0.3);
        } else if (k === 'crab') {
          const leg = Math.sin(t * 20) * 0.2;
          ctx.strokeStyle = '#c2410c'; ctx.lineWidth = 0.2;
          for (let i = -1; i <= 1; i++) { ctx.beginPath(); ctx.moveTo(-0.5, i * 0.4); ctx.lineTo(-1.3, i * 0.6 + leg); ctx.moveTo(0.5, i * 0.4); ctx.lineTo(1.3, i * 0.6 - leg); ctx.stroke(); }
          ctx.fillStyle = '#f97316'; ctx.beginPath(); ctx.ellipse(0, 0, 0.9, 0.7, 0, 0, TAU); ctx.fill();
          ctx.fillStyle = '#fb923c'; ctx.beginPath(); ctx.arc(-0.8, -0.9, 0.35, 0, TAU); ctx.arc(0.8, -0.9, 0.35, 0, TAU); ctx.fill();
          ctx.fillStyle = '#000'; ctx.fillRect(-0.3, -0.4, 0.15, 0.15); ctx.fillRect(0.15, -0.4, 0.15, 0.15);
        } else if (k === 'tumbleweed') {
          ctx.rotate(t * 3 * Math.sign(st.vx || 1));
          ctx.strokeStyle = '#a16207'; ctx.lineWidth = 0.18;
          for (let i = 0; i < 7; i++) { ctx.beginPath(); ctx.arc(Math.cos(i) * 0.3, Math.sin(i * 2) * 0.3, m.r * (0.5 + (i % 3) * 0.2), i, i + 4); ctx.stroke(); }
        } else if (k === 'goat') {
          ctx.rotate(Math.atan2(st.vy || 0, st.vx || 1));
          ctx.fillStyle = '#f5f5f4'; ctx.beginPath(); ctx.ellipse(0, 0, 1.4, 0.8, 0, 0, TAU); ctx.fill();
          ctx.fillStyle = '#e7e5e4'; ctx.beginPath(); ctx.arc(1.4, 0, 0.55, 0, TAU); ctx.fill();
          ctx.strokeStyle = '#57534e'; ctx.lineWidth = 0.2; ctx.beginPath(); ctx.arc(1.6, -0.5, 0.4, Math.PI, 0); ctx.arc(1.6, 0.5, 0.4, 0, Math.PI); ctx.stroke();
        } else if (k === 'servicecart' || k === 'robot') { // rooftop maintenance cart (utility vehicle)
          ctx.rotate(Math.atan2(st.vy || 0, st.vx || 1));
          ctx.fillStyle = '#f2f2f2'; ctx.beginPath(); ctx.roundRect(-m.hw, -m.hh, m.hw * 2, m.hh * 2, 0.3); ctx.fill();
          ctx.fillStyle = '#e67e22'; ctx.fillRect(-m.hw, -m.hh * 0.25, m.hw * 2, m.hh * 0.5);
          ctx.fillStyle = '#7f8c8d'; ctx.fillRect(-m.hw * 0.9, -m.hh * 0.8, m.hw * 0.9, m.hh * 1.6);
          ctx.fillStyle = '#111'; for (const [x, y] of [[-0.9, -1.1], [0.9, -1.1], [-0.9, 1.1], [0.9, 1.1]]) ctx.fillRect(x - 0.3, y - 0.12, 0.6, 0.24);
          ctx.fillStyle = Math.sin(t * 6) > 0 ? '#ffb000' : '#ff7a00'; ctx.beginPath(); ctx.arc(m.hw * 0.5, 0, 0.22, 0, TAU); ctx.fill();
        } else if (k === 'block') {
          ctx.fillStyle = '#ffd32a'; ctx.fillRect(-m.hw, -m.hh, m.hw * 2, m.hh * 2);
          ctx.strokeStyle = '#111'; ctx.lineWidth = 0.25;
          ctx.save(); ctx.beginPath(); ctx.rect(-m.hw, -m.hh, m.hw * 2, m.hh * 2); ctx.clip();
          for (let x = -4; x < 4; x += 0.8) { ctx.beginPath(); ctx.moveTo(x, -m.hh); ctx.lineTo(x + m.hh * 2, m.hh); ctx.stroke(); }
          ctx.restore();
        } else {
          ctx.fillStyle = '#f59e0b'; ctx.beginPath(); ctx.arc(0, 0, m.r || 1, 0, TAU); ctx.fill();
        }
      }
      ctx.restore();
    }
  }

  ballRadius(z = 0) { return Math.max(BALL_R * 1.3, 4.2 / this.cam.s) * (1 + z / 28); }

  drawBallShadow(b) {
    if (b.hidden) return;
    const { ctx } = this;
    const r = this.ballRadius(0) * (1 - Math.min(0.5, b.z / 60));
    ctx.fillStyle = `rgba(0,0,0,${0.35 - Math.min(0.2, b.z / 100)})`;
    ctx.beginPath(); ctx.ellipse(b.x + 0.15 + b.z * 0.05, b.y + 0.2, r, r * 0.75, 0, 0, TAU); ctx.fill();
  }

  drawBall(b, t) {
    if (b.hidden) return;
    const { ctx } = this;
    const r = this.ballRadius(b.z) * (b.scale ?? 1);
    const y = b.y - b.z * Z_LIFT;
    // trail
    if (b.trail && b.trail.length > 1) {
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      for (let i = 1; i < b.trail.length; i++) {
        const a = i / b.trail.length;
        ctx.strokeStyle = hexA(b.color, a * 0.55);
        ctx.lineWidth = r * 1.2 * a;
        ctx.beginPath();
        ctx.moveTo(b.trail[i - 1][0], b.trail[i - 1][1] - b.trail[i - 1][2] * Z_LIFT);
        ctx.lineTo(b.trail[i][0], b.trail[i][1] - b.trail[i][2] * Z_LIFT);
        ctx.stroke();
      }
    }
    if (b.me && b.ready) {
      const k = (t * 1.2) % 1;
      ctx.strokeStyle = hexA(b.color, 0.9 * (1 - k)); ctx.lineWidth = 2 / this.cam.s;
      ctx.beginPath(); ctx.arc(b.x, y, r * (1.6 + k * 2.4), 0, TAU); ctx.stroke();
    }
    const g = ctx.createRadialGradient(b.x - r * 0.35, y - r * 0.35, r * 0.1, b.x, y, r);
    g.addColorStop(0, '#ffffff'); g.addColorStop(0.7, '#eef2f7'); g.addColorStop(1, '#b8c2cf');
    ctx.globalAlpha = b.alpha ?? (b.me ? 1 : 0.92);
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(b.x, y, r, 0, TAU); ctx.fill();
    ctx.strokeStyle = b.color; ctx.lineWidth = Math.max(r * 0.35, 1.8 / this.cam.s); ctx.stroke();
    ctx.globalAlpha = 1;
  }

  drawTag(b, t) {
    if (b.hidden || !b.name || b.noTag) return;
    const { ctx } = this;
    const p = this.toScreen(b.x, b.y, b.z);
    const r = this.ballRadius(b.z) * this.cam.s;
    const label = (b.me ? 'YOU' : b.name) + (b.sub ? `  ${b.sub}` : '');
    ctx.font = '700 11px Fredoka, system-ui, sans-serif';
    const w = ctx.measureText(label).width + 12;
    let x = p.x - w / 2, y = p.y - r - 22;
    // stack tags that would overlap (e.g. everyone on the tee)
    this._tags ||= [];
    for (let k = 0; k < 6 && this._tags.some((q) => x < q.x + q.w && x + w > q.x && Math.abs(y - q.y) < 17); k++) y -= 18;
    this._tags.push({ x, y, w });
    ctx.globalAlpha = b.me ? 1 : 0.85;
    ctx.fillStyle = b.color; ctx.beginPath(); ctx.roundRect(x, y, w, 16, 8); ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,0.75)'; ctx.textAlign = 'center'; ctx.fillText(label, p.x, y + 12);
    ctx.globalAlpha = 1;
    void t;
  }

  // scramble: highlight each candidate shot on the course
  drawChoiceMarkers(ms, t) {
    const { ctx } = this;
    const s = this.cam.s;
    for (const m of ms) {
      const pulse = 1 + 0.15 * Math.sin(t * 5);
      ctx.strokeStyle = m.best ? '#ffd32a' : '#fff';
      ctx.lineWidth = (m.best ? 4 : 2.5) / s;
      ctx.beginPath(); ctx.arc(m.x, m.y, (16 * pulse) / s, 0, TAU); ctx.stroke();
      ctx.fillStyle = hexA(m.color || '#ffffff', 0.25);
      ctx.beginPath(); ctx.arc(m.x, m.y, (16 * pulse) / s, 0, TAU); ctx.fill();
      ctx.save(); ctx.translate(m.x, m.y - 24 / s); ctx.scale(1 / s, 1 / s);
      ctx.font = '800 13px Fredoka, system-ui, sans-serif'; ctx.textAlign = 'center';
      const w = ctx.measureText(m.label).width + 14;
      ctx.fillStyle = m.best ? '#ffd32a' : 'rgba(12,24,44,0.9)';
      ctx.beginPath(); ctx.roundRect(-w / 2, -16, w, 20, 10); ctx.fill();
      ctx.fillStyle = m.best ? '#3b2a00' : '#fff'; ctx.fillText(m.label, 0, -1);
      ctx.restore();
    }
  }

  drawEmotes(emotes, balls) {
    const { ctx } = this;
    const now = performance.now();
    for (const e of emotes) {
      const b = balls.find((x) => x.id === e.pid || x.pids?.includes(e.pid));
      if (!b) continue;
      const age = (now - e.at) / 1000;
      if (age > 2.6) continue;
      const p = this.toScreen(b.x, b.y, b.z);
      const rise = Math.min(1, age * 3);
      const a = age > 2.1 ? 1 - (age - 2.1) / 0.5 : 1;
      ctx.globalAlpha = a;
      const sc = 1 + Math.max(0, 0.4 - age) * 1.5;
      ctx.font = `${Math.round(30 * sc)}px system-ui, "Apple Color Emoji", "Segoe UI Emoji", sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(255,255,255,0.92)';
      ctx.beginPath(); ctx.arc(p.x, p.y - 52 - rise * 14, 22 * sc, 0, TAU); ctx.fill();
      ctx.fillStyle = '#000';
      ctx.fillText(e.emoji, p.x, p.y - 42 - rise * 14);
      ctx.globalAlpha = 1;
    }
  }

  drawAim(a, t, ghost) {
    const { ctx } = this;
    const s = this.cam.s;
    const col = a.color || '#fff';
    if (ghost) ctx.globalAlpha = 0.45;
    if (a.putt) {
      const L = Math.hypot(a.land.x - a.from.x, a.land.y - a.from.y);
      const ux = (a.land.x - a.from.x) / (L || 1), uy = (a.land.y - a.from.y) / (L || 1);
      ctx.strokeStyle = col; ctx.lineWidth = 2.5 / s; ctx.setLineDash([6 / s, 5 / s]); ctx.lineDashOffset = -t * 20 / s;
      ctx.beginPath(); ctx.moveTo(a.from.x, a.from.y); ctx.lineTo(a.land.x, a.land.y); ctx.stroke(); ctx.setLineDash([]);
      const hs = 9 / s;
      ctx.fillStyle = col; ctx.beginPath();
      ctx.moveTo(a.land.x + ux * hs, a.land.y + uy * hs);
      ctx.lineTo(a.land.x - ux * hs * 0.4 - uy * hs * 0.7, a.land.y - uy * hs * 0.4 + ux * hs * 0.7);
      ctx.lineTo(a.land.x - ux * hs * 0.4 + uy * hs * 0.7, a.land.y - uy * hs * 0.4 - ux * hs * 0.7);
      ctx.closePath(); ctx.fill();
    } else if (a.arc) {
      // dotted flight arc
      for (let i = 0; i < a.arc.length; i++) {
        const p = a.arc[i];
        ctx.fillStyle = i % 2 ? col : 'rgba(255,255,255,0.95)';
        ctx.beginPath(); ctx.arc(p[0], p[1] - p[2] * Z_LIFT, (2.6 - (i / a.arc.length)) / s, 0, TAU); ctx.fill();
      }
      const k = (t * 1.5) % 1;
      ctx.strokeStyle = col; ctx.lineWidth = 2 / s;
      ctx.beginPath(); ctx.ellipse(a.land.x, a.land.y, (8 + k * 6) / s, (6 + k * 4) / s, 0, 0, TAU); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,0.9)';
      ctx.beginPath(); ctx.ellipse(a.land.x, a.land.y, 5 / s, 3.6 / s, 0, 0, TAU); ctx.stroke();
      if (a.spread) {
        ctx.fillStyle = hexA(col, 0.12);
        ctx.beginPath(); ctx.ellipse(a.land.x, a.land.y, a.spread, a.spread * 0.7, a.angle, 0, TAU); ctx.fill();
      }
    } else if (a.dir) {
      // idle direction hint
      ctx.strokeStyle = 'rgba(255,255,255,0.45)'; ctx.lineWidth = 2 / s; ctx.setLineDash([4 / s, 6 / s]);
      ctx.beginPath(); ctx.moveTo(a.from.x, a.from.y); ctx.lineTo(a.from.x + a.dir.x * a.len, a.from.y + a.dir.y * a.len); ctx.stroke(); ctx.setLineDash([]);
    }
    ctx.globalAlpha = 1;
  }

  drawDrag(d) {
    const { ctx } = this;
    // slingshot band from press point to finger
    ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 3; ctx.setLineDash([2, 6]);
    ctx.beginPath(); ctx.moveTo(d.sx, d.sy); ctx.lineTo(d.cx, d.cy); ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(255,255,255,0.25)'; ctx.beginPath(); ctx.arc(d.sx, d.sy, 10, 0, TAU); ctx.fill();
    const c = d.power > 0.92 ? '#ff4757' : d.power > 0.7 ? '#ffd32a' : '#2ed573';
    ctx.fillStyle = c; ctx.beginPath(); ctx.arc(d.cx, d.cy, 14, 0, TAU); ctx.fill();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 3; ctx.stroke();
  }

  drawParticles(dt) {
    const { ctx } = this;
    const P = this.particles;
    for (let i = P.length - 1; i >= 0; i--) {
      const p = P[i];
      if (p.delay > 0) { p.delay -= dt; continue; }
      p.life -= dt;
      if (p.life <= 0) { P.splice(i, 1); continue; }
      const a = p.life / p.max;
      if (p.ring) {
        ctx.strokeStyle = p.c; ctx.globalAlpha = a; ctx.lineWidth = 0.4;
        ctx.beginPath(); ctx.ellipse(p.x, p.y, p.R * (1 - a) + 0.5, (p.R * (1 - a) + 0.5) * 0.7, 0, 0, TAU); ctx.stroke();
        ctx.globalAlpha = 1; continue;
      }
      if (p.fish) {
        const k = 1 - a, z = Math.sin(k * Math.PI) * 5;
        ctx.save(); ctx.translate(p.x + k * 5, p.y - z * Z_LIFT * 2); ctx.rotate(-0.8 + k * 1.6);
        ctx.fillStyle = '#ff9f1a'; ctx.beginPath(); ctx.ellipse(0, 0, 1.2, 0.5, 0, 0, TAU); ctx.fill();
        ctx.beginPath(); ctx.moveTo(-1, 0); ctx.lineTo(-1.8, -0.5); ctx.lineTo(-1.8, 0.5); ctx.fill();
        ctx.fillStyle = '#000'; ctx.fillRect(0.6, -0.2, 0.2, 0.2);
        ctx.restore(); continue;
      }
      p.x += p.vx * dt; p.y += p.vy * dt;
      if (p.g) { p.vz -= (p.g === true ? 30 : 30 * p.g) * dt; p.z = Math.max(0, p.z + p.vz * dt); }
      if (p.smoke) { p.r += dt * 2; }
      ctx.globalAlpha = Math.min(1, a * 1.5);
      ctx.fillStyle = p.c;
      const yy = p.y - (p.z || 0) * Z_LIFT;
      if (p.star) { starPath(ctx, p.x, yy, p.r * 1.4, p.r * 0.6, 5); ctx.fill(); }
      else if (p.leaf) { ctx.beginPath(); ctx.ellipse(p.x, yy, p.r, p.r * 0.5, p.life * 5, 0, TAU); ctx.fill(); }
      else { ctx.beginPath(); ctx.arc(p.x, yy, p.r, 0, TAU); ctx.fill(); }
      ctx.globalAlpha = 1;
    }
  }

  drawTexts(dt) {
    const { ctx } = this;
    for (let i = this.texts.length - 1; i >= 0; i--) {
      const tx = this.texts[i];
      tx.life -= dt;
      if (tx.life <= 0) { this.texts.splice(i, 1); continue; }
      const k = 1 - tx.life / tx.max;
      const p = this.toScreen(tx.x, tx.y);
      const sc = k < 0.15 ? 0.5 + (k / 0.15) * 0.7 : 1.2 - Math.min(0.2, (k - 0.15));
      ctx.globalAlpha = tx.life < 0.4 ? tx.life / 0.4 : 1;
      ctx.font = `800 ${Math.round(tx.size * sc)}px Fredoka, system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.lineWidth = 5; ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.lineJoin = 'round';
      ctx.strokeText(tx.text, p.x, p.y - 30 - k * 40);
      ctx.fillStyle = tx.color; ctx.fillText(tx.text, p.x, p.y - 30 - k * 40);
      ctx.globalAlpha = 1;
    }
  }
}

// ---------- geometry helpers ----------
// natural-looking edges: a gentle, deterministic wobble (never more than ~half a yard, so what you
// see still matches where the physics changes surface)
const ORGANIC = { fairway: 0.55, rough: 0.8, deep: 0.8, fringe: 0.35, green: 0.22, sand: 0.5, pot: 0.15, water: 0.6, beach: 0.7, waste: 0.8, straw: 0.7, native: 0.8, snow: 0.6, mud: 0.4, turf: 0.2 };
function wob(x, y, k) { return Math.sin(x * 0.37 + y * 0.11 + k) * 0.55 + Math.sin(x * 0.13 - y * 0.29 + k * 2.1) * 0.3 + Math.sin(x * 0.71 + y * 0.53 + k * 0.7) * 0.15; }
function organicPoly(s) {
  const amp = ORGANIC[s.s]; if (!amp || s.mini) return null;
  let P;
  if (s.g === 'ellipse' || s.g === 'circle') {
    const rx = s.g === 'circle' ? s.r : s.rx, ry = s.g === 'circle' ? s.r : s.ry, rot = s.rot || 0, n = Math.max(20, Math.min(72, Math.round((rx + ry) * 1.2)));
    const c = Math.cos(rot), sn = Math.sin(rot), k = (s.x * 7.13 + s.y * 3.7) % 10;
    const a = Math.min(amp, Math.min(rx, ry) * 0.12);
    P = [];
    for (let i = 0; i < n; i++) { const th = (i / n) * TAU, ex = Math.cos(th) * rx, ey = Math.sin(th) * ry, d = 1 + (a / Math.max(1, (rx + ry) / 2)) * (Math.sin(th * 3 + k) * 0.6 + Math.sin(th * 5 + k * 1.7) * 0.4); P.push([s.x + (ex * c - ey * sn) * d, s.y + (ex * sn + ey * c) * d]); }
    return P;
  }
  const base = s.g === 'path' ? (s._poly || (s._poly = pathOutline(s.pts))) : s.g === 'poly' ? s.pts : null;
  if (!base) return null;
  // subdivide long edges, then push each point along the normal by a smooth noise
  P = [];
  for (let i = 0; i < base.length; i++) { const a = base[i], b = base[(i + 1) % base.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.ceil(L / 4)); for (let j = 0; j < n; j++) P.push([a[0] + ((b[0] - a[0]) * j) / n, a[1] + ((b[1] - a[1]) * j) / n]); }
  const out = [], m = P.length;
  for (let i = 0; i < m; i++) { const a = P[(i - 1 + m) % m], b = P[(i + 1) % m], tx = b[0] - a[0], ty = b[1] - a[1], l = Math.hypot(tx, ty) || 1, w = wob(P[i][0], P[i][1], 1.3) * amp; out.push([P[i][0] - (ty / l) * w, P[i][1] + (tx / l) * w]); }
  return out;
}
function organicPath(ctx, s) {
  if (s._org === undefined) Object.defineProperty(s, '_org', { value: organicPoly(s), enumerable: false, writable: true });
  const P = s._org;
  if (!P) return shapePath(ctx, s);
  ctx.moveTo(P[0][0], P[0][1]); for (let i = 1; i < P.length; i++) ctx.lineTo(P[i][0], P[i][1]); ctx.closePath();
}
const mix = (a, b, k) => { const pa = parseInt(a.slice(1), 16), pb = parseInt(b.slice(1), 16); const c = (sh) => Math.round(((pa >> sh) & 255) * (1 - k) + ((pb >> sh) & 255) * k); return `rgb(${c(16)},${c(8)},${c(0)})`; };
const isHex = (c) => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c);
function pathOutline(pts) {
  const n = pts.length;
  const L = [], Rr = [];
  const tan = [];
  for (let i = 0; i < n; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
    const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1;
    tan.push([dx / l, dy / l]);
  }
  for (let i = 0; i < n; i++) {
    const [tx, ty] = tan[i], w = pts[i][2] / 2;
    L.push([pts[i][0] - ty * w, pts[i][1] + tx * w]);
    Rr.push([pts[i][0] + ty * w, pts[i][1] - tx * w]);
  }
  const out = [...L];
  // end cap
  const e = pts[n - 1], [etx, ety] = tan[n - 1], ew = e[2] / 2;
  for (let k = 1; k < 8; k++) { const th = (k / 8) * Math.PI; out.push([e[0] + (-ety * Math.cos(th) + etx * Math.sin(th)) * ew, e[1] + (etx * Math.cos(th) + ety * Math.sin(th)) * ew]); }
  out.push(...Rr.reverse());
  const st = pts[0], [stx, sty] = tan[0], sw = st[2] / 2;
  for (let k = 1; k < 8; k++) { const th = (k / 8) * Math.PI; out.push([st[0] + (sty * Math.cos(th) - stx * Math.sin(th)) * sw, st[1] + (-stx * Math.cos(th) - sty * Math.sin(th)) * sw]); }
  return out;
}
export function shapePath(ctx, s) {
  switch (s.g) {
    case 'ellipse': ctx.ellipse(s.x, s.y, s.rx, s.ry, s.rot || 0, 0, TAU); break;
    case 'circle': ctx.arc(s.x, s.y, s.r, 0, TAU); break;
    case 'rect': ctx.rect(s.x, s.y, s.w, s.h); break;
    case 'poly': ctx.moveTo(s.pts[0][0], s.pts[0][1]); for (const p of s.pts) ctx.lineTo(p[0], p[1]); ctx.closePath(); break;
    case 'path': { const P = s._poly || (s._poly = pathOutline(s.pts)); ctx.moveTo(P[0][0], P[0][1]); for (const p of P) ctx.lineTo(p[0], p[1]); ctx.closePath(); break; }
  }
}
export function shapeBounds(s) {
  if (s._b) return s._b;
  let b;
  switch (s.g) {
    case 'ellipse': { const r = Math.max(s.rx, s.ry); b = [s.x - r, s.y - r, s.x + r, s.y + r]; break; }
    case 'circle': b = [s.x - s.r, s.y - s.r, s.x + s.r, s.y + s.r]; break;
    case 'rect': b = [s.x, s.y, s.x + s.w, s.y + s.h]; break;
    default: {
      const P = s.g === 'path' ? s.pts : s.pts;
      let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
      for (const p of P) { const w = s.g === 'path' ? p[2] / 2 : 0; x0 = Math.min(x0, p[0] - w); y0 = Math.min(y0, p[1] - w); x1 = Math.max(x1, p[0] + w); y1 = Math.max(y1, p[1] + w); }
      b = [x0, y0, x1, y1];
    }
  }
  Object.defineProperty(s, '_b', { value: b, enumerable: false });
  return b;
}
function shapeVisible(s, v) { const b = shapeBounds(s); return !(b[2] < v.x0 || b[0] > v.x1 || b[3] < v.y0 || b[1] > v.y1); }
function starPath(ctx, x, y, R, r, n) {
  ctx.beginPath();
  for (let i = 0; i < n * 2; i++) { const a = (i / (n * 2)) * TAU - Math.PI / 2, rr = i % 2 ? r : R; ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
  ctx.closePath();
}
function blobPath(ctx, x, y, r, seed) {
  ctx.beginPath();
  for (let i = 0; i < 9; i++) { const a = (i / 9) * TAU, rr = r * (0.8 + 0.25 * Math.sin(seed * 3 + i * 2.3)); ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
  ctx.closePath();
}
export function hexA(hex, a) {
  if (!hex || hex[0] !== '#') return `rgba(255,255,255,${a})`;
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`;
}

// Flight arc samples for the aim guide (no collisions — just a helpful preview)
export function flightArc(start, L, steps = 22) {
  const pts = [];
  for (let i = 1; i <= steps; i++) {
    const t = (i / steps) * L.t;
    pts.push([start.x + L.vx * t + 0.5 * L.ax * t * t, start.y + L.vy * t + 0.5 * L.ay * t * t, Math.max(0, L.z0 + L.vz * t - 0.5 * GRAVITY * t * t)]);
  }
  return pts;
}
export { SURF };
