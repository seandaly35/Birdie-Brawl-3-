// Birdie Brawl — Immersive 3D view (three.js). Pure presentation: it reads exactly the same hole data,
// server shot paths and aim maths as the Classic 2D renderer and never changes gameplay. Every ball
// you see is placed from the server-calculated path, sample by sample — there are no canned flights.
import * as THREE from '/vendor/three/three.module.js';
import { Renderer } from './render.js';
import { drawLandmark } from './scenery.js';
import { terrainOf, reliefHeight, surfaceAt, moverState, windAt, mulberry32 } from '/shared/physics.js';
import { buildGallery } from '/shared/gallery.js';

const TAU = Math.PI * 2;
const EX_T = 6;     // visual exaggeration of the fairway swells (their real grade is only a few %)
const EX_C = 1.5;   // …and of the raised / dished green complexes
const EX_G = 2.2;   // and of green contours, so breaks are readable on screen
const PAD = 60;     // yards of scenery baked around each hole
const EDGE_Y = -0.4; // height of the land beyond the hole
const SHIRTS = ['#ffffff', '#1e3a8a', '#dc2626', '#60a5fa', '#16a34a', '#facc15', '#f472b6', '#111827', '#9ca3af', '#f97316', '#0ea5e9', '#a855f7', '#e5e7eb', '#0f766e'];
const SKIN = ['#f1c27d', '#e0ac69', '#c68642', '#8d5524', '#ffdbac'];

export const QUALITY = {
  high: { id: 'high', name: 'High', step: 1.6, ppy: 3, pr: 2, shadows: true, people: 1, aa: true },
  medium: { id: 'medium', name: 'Medium', step: 2.5, ppy: 2, pr: 1.5, shadows: false, people: 0.5, aa: true },
  low: { id: 'low', name: 'Low', step: 4, ppy: 1.25, pr: 1, shadows: false, people: 0, aa: false },
};
const LEVELS = ['low', 'medium', 'high'];

// ---- swing animation per club (radians of arm swing; tempo in seconds) ----
const SWINGS = {
  driver: { back: -2.75, thru: 3.0, hinge: 1.25, turn: 0.55, len: 1.25, stand: 1.05, tBack: 0.95, tDown: 0.24, tThru: 0.55 },
  wood: { back: -2.6, thru: 2.9, hinge: 1.2, turn: 0.5, len: 1.16, stand: 1.0, tBack: 0.9, tDown: 0.24, tThru: 0.55 },
  iron: { back: -2.4, thru: 2.7, hinge: 1.15, turn: 0.45, len: 1.05, stand: 0.92, tBack: 0.85, tDown: 0.23, tThru: 0.5 },
  wedge: { back: -2.05, thru: 2.3, hinge: 1.1, turn: 0.38, len: 0.98, stand: 0.85, tBack: 0.8, tDown: 0.22, tThru: 0.45 },
  chip: { back: -0.95, thru: 0.95, hinge: 0.25, turn: 0.15, len: 0.98, stand: 0.8, tBack: 0.6, tDown: 0.25, tThru: 0.4 },
  putter: { back: -0.42, thru: 0.48, hinge: 0, turn: 0, len: 0.92, stand: 0.62, tBack: 0.65, tDown: 0.35, tThru: 0.45 },
};

// merge simple geometries (non-indexed) into one, so a palm crown or a bush is one instanced draw
function merge(geos) {
  const pos = [], nor = [];
  for (const g0 of geos) { const g = g0.index ? g0.toNonIndexed() : g0; pos.push(...g.attributes.position.array); nor.push(...g.attributes.normal.array); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  return g;
}
function palmCrown() { // 8 drooping fronds, unit radius
  const out = [];
  for (let i = 0; i < 8; i++) {
    const f = new THREE.PlaneGeometry(1, 0.26, 4, 1); f.translate(0.5, 0, 0);
    const p = f.attributes.position; for (let k = 0; k < p.count; k++) { const x = p.getX(k); p.setY(k, p.getY(k) * (1 - x * 0.7)); p.setZ(k, -x * x * 0.55); }
    f.rotateX(-Math.PI / 2); f.rotateY((i / 8) * TAU + (i % 2) * 0.2); f.computeVertexNormals(); out.push(f);
  }
  return merge(out);
}
const sm = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const hexC = (h) => new THREE.Color(h);

// ---------------------------------------------------------------------------------------------
// Height field (yards). Built from the same terrain + green-relief functions the physics uses.
// ---------------------------------------------------------------------------------------------
function makeHeightFn(h) {
  const T = terrainOf(h), R = h.relief;
  const rh0 = R ? reliefHeight(R, R.x, R.y) || 0 : 0;
  const elev = h.elev || 0;
  const relE = (x, y) => { const dx = x - R.x, dy = y - R.y, c = Math.cos(-R.rot || 0), s = Math.sin(-R.rot || 0); return Math.hypot((dx * c - dy * s) / (R.rx + 5), (dx * s + dy * c) / (R.ry + 5)); };
  const teeRaise = (x, y) => (elev ? elev * (1 - sm(7, 15, Math.hypot(x - h.tee.x, y - h.tee.y))) : 0);
  const base = (x, y) => {
    let H = 0;
    const e = R ? relE(x, y) : 9;
    if (T) {
      let mt = 1;
      if (T.tee) mt = sm(6, 16, Math.hypot(x - T.tee[0], y - T.tee[1]));
      const mr = R ? sm(0.9, 1.35, e) : 1;
      let w = 0;
      for (const [kx, ky, ph, A] of T.waves) w += A * Math.sin(kx * x + ky * y + ph);
      let g = 0;
      if (T.green) { const [cx, cy, sg, A] = T.green, dx = x - cx, dy = y - cy, q = Math.exp(-(dx * dx + dy * dy) / (2 * sg * sg)); g = A * (mr * q + (1 - mr)); } // the putting surface sits flat on top of its complex
      H += ((w * mt * mr) / 32) * EX_T + ((g * mt) / 32) * EX_C;
    }
    if (R && e < 1.15) { const rh = reliefHeight(R, x, y); if (rh != null) H += (((rh - rh0) * (1 - sm(0.85, 1.15, e))) / 32) * EX_G; }
    return H + teeRaise(x, y);
  };
  const surfOff = (s) => (s === 'sand' ? -0.35 : s === 'pot' ? -0.9 : s === 'water' ? -0.3 : s === 'void' ? -26 : s === 'mud' ? -0.25 : s === 'redrock' ? 7 : 0);
  const full = (x, y) => base(x, y) + surfOff(surfaceAt(h, x, y));
  return { base, full, teeRaise, surfOff };
}

// ---------------------------------------------------------------------------------------------
// Ground texture: drawn by the Classic 2D renderer itself, so every fairway, bunker, hazard and
// marking is identical in both views.
// ---------------------------------------------------------------------------------------------
function bakeGround(h, ppy, maxTex) {
  const x0 = -PAD, y0 = -PAD, x1 = h.w + PAD, y1 = h.h + PAD;
  const s = Math.min(ppy, maxTex / (x1 - x0), maxTex / (y1 - y0));
  const W = Math.round((x1 - x0) * s), H = Math.round((y1 - y0) * s);
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const r = new Renderer(c);
  c.width = W; c.height = H; // the 2D renderer sizes its canvas to the window on creation
  r.thumb = true; r.dpr = 1; r.w = W; r.h = H;
  r.setHole(h);
  r.cam = { x: (x0 + x1) / 2, y: (y0 + y1) / 2, s }; r.target = { ...r.cam };
  const ctx = r.ctx; ctx.setTransform(1, 0, 0, 1, 0, 0);
  r.drawBackground(0);
  ctx.save(); ctx.translate(W / 2, H / 2); ctx.scale(s, s); ctx.translate(-r.cam.x, -r.cam.y);
  r.view = r.visibleBounds();
  r.drawGround(0);
  if (!h.mini) r.greenReader.draw(ctx, h, 0, s, false);
  r.drawSlopes(0); r.drawPads(0); r.drawMarkers();
  for (const it of h.scenery || []) { try { drawLandmark(ctx, it, 0, s); } catch {} }
  ctx.restore();
  return { canvas: c, x0, y0, x1, y1, r };
}
function bakeGreenRead(h, r) {
  const R = h.relief; if (!R) return null;
  const pad = Math.max(R.rx, R.ry) + 8, x0 = R.x - pad, y0 = R.y - pad, size = pad * 2;
  const px = 1024, s = px / size;
  const c = document.createElement('canvas'); c.width = c.height = px;
  const ctx = c.getContext('2d');
  ctx.setTransform(s, 0, 0, s, -x0 * s, -y0 * s);
  r.greenReader.draw(ctx, h, 0, s, true);
  return { canvas: c, x0, y0, size };
}

// ---------------------------------------------------------------------------------------------
// A simple low-poly golfer with a club. The arms + club swing in the swing plane; the torso turns.
// ---------------------------------------------------------------------------------------------
class Golfer {
  constructor(color) {
    const shirt = new THREE.MeshLambertMaterial({ color });
    const dark = new THREE.MeshLambertMaterial({ color: 0x2a2f3a });
    const skin = new THREE.MeshLambertMaterial({ color: 0xe0ac69 });
    const steel = new THREE.MeshLambertMaterial({ color: 0xcfd6de });
    const head = new THREE.MeshLambertMaterial({ color: 0x23272e });
    this.mats = [shirt, dark, skin, steel, head];
    this.root = new THREE.Group();
    const legG = new THREE.CylinderGeometry(0.075, 0.065, 0.9, 6); legG.translate(0, -0.45, 0);
    for (const sx of [-0.12, 0.12]) { const l = new THREE.Mesh(legG, dark); l.position.set(sx, 0.92, 0.02); l.rotation.x = 0.12; this.root.add(l); }
    for (const sx of [-0.12, 0.12]) { const f = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.07, 0.26), dark); f.position.set(sx, 0.035, 0.06); this.root.add(f); }
    // hips → turning torso (pivot at hips), bent forward toward the ball
    this.hips = new THREE.Group(); this.hips.position.set(0, 0.95, 0); this.root.add(this.hips);
    this.spine = new THREE.Group(); this.hips.add(this.spine);
    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.16, 0.62, 8), shirt); torso.position.y = 0.31; this.spine.add(torso);
    const hd = new THREE.Mesh(new THREE.SphereGeometry(0.115, 10, 8), skin); hd.position.y = 0.76; this.spine.add(hd);
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.12, 10, 6, 0, TAU, 0, Math.PI / 2), shirt); cap.position.y = 0.79; this.spine.add(cap);
    const brim = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.02, 0.12), shirt); brim.position.set(0, 0.79, 0.12); this.spine.add(brim);
    // shoulders: the swing pivot
    this.arms = new THREE.Group(); this.hips.add(this.arms); // swing pivot at the shoulders (placed in place())
    const armG = new THREE.CylinderGeometry(0.05, 0.045, 0.62, 6); armG.translate(0, -0.31, 0);
    for (const sx of [-0.06, 0.06]) { const a = new THREE.Mesh(armG, shirt); a.position.x = sx; this.arms.add(a); }
    const hands = new THREE.Mesh(new THREE.SphereGeometry(0.06, 6, 5), skin); hands.position.y = -0.63; this.arms.add(hands);
    this.wrist = new THREE.Group(); this.wrist.position.y = -0.63; this.arms.add(this.wrist);
    this.shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 1, 5), steel); this.wrist.add(this.shaft);
    this.clubHead = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.06, 0.07), head); this.wrist.add(this.clubHead);
    this.root.traverse((o) => { if (o.isMesh) { o.castShadow = true; } });
    this.club = null; this.setClub('iron');
    this.pose = 0;
  }
  setClub(club) {
    if (this.club === club) return;
    this.club = club;
    const S = SWINGS[club] || SWINGS.iron;
    this.S = S;
    const big = club === 'driver' || club === 'wood';
    this.clubHead.scale.set(big ? 1.5 : club === 'putter' ? 1.3 : 1, big ? 1.7 : club === 'putter' ? 0.8 : 1, big ? 1.8 : club === 'putter' ? 0.6 : 1);
  }
  // place the golfer addressing a ball at (P: THREE.Vector3) toward horizontal unit dir (dx,dz); hand 'L' mirrors
  place(P, dx, dz, hand) {
    const f = new THREE.Vector3(dx, 0, dz).normalize(), up = new THREE.Vector3(0, 1, 0);
    const n = new THREE.Vector3().crossVectors(f, up); // from the golfer toward the ball (right-handed)
    if (hand === 'L') n.negate(); // lefties: a mirrored basis (three.js flips face culling for us)
    const st = this.S.stand;
    const pos = P.clone().addScaledVector(n, -st);
    this.root.matrixAutoUpdate = false;
    this.root.matrix.makeBasis(f, up, n).setPosition(pos);
    this.root.matrixWorldNeedsUpdate = true;
    if (this._setFor === this.club) return;
    this._setFor = this.club;
    // lean the spine, put the swing pivot at the shoulders and aim arms + club at the ball
    const tilt = this.club === 'putter' ? 0.62 : this.club === 'driver' ? 0.4 : 0.5;
    this.spine.rotation.set(tilt, 0, 0); this.spine.updateMatrix();
    const sh = new THREE.Vector3(0, 0.56, 0.06).applyMatrix4(this.spine.matrix); // in hips space
    this.arms.position.copy(sh);
    const toBall = new THREE.Vector3(0, -0.95 + 0.04, st).sub(sh); // ball relative to the shoulders
    this.alpha = -Math.atan2(toBall.z, -toBall.y);
    const len = Math.max(0.5, toBall.length() - 0.63);
    this.shaft.scale.y = len; this.shaft.position.y = -len / 2; this.clubHead.position.set(0.03, -len, 0);
  }
  // p: swing progress (0 = address, <0 backswing (−1 = top), 0→1 follow-through); hinge from the meter
  animate(p) {
    const S = this.S;
    let a, hinge = 0;
    if (p <= 0) { a = S.back * -p; hinge = S.hinge * Math.min(1, -p * 1.4); }
    else { a = S.thru * Math.min(1, p); hinge = -S.hinge * 0.6 * sm(0.55, 1, p); }
    // the swing plane: rotate about the axis pointing from the golfer to the ball's side (local Z of arms)
    this.arms.rotation.set(this.alpha || 0, 0, a, 'XYZ');
    this.wrist.rotation.set(0, 0, p <= 0 ? -hinge : -hinge, 'XYZ');
    this.hips.rotation.y = -S.turn * (p <= 0 ? -p : -Math.min(1, p) * 1.3) * 0.9;
    this.spine.rotation.y = 0;
  }
  dispose() { for (const m of this.mats) m.dispose(); this.root.traverse((o) => o.geometry?.dispose()); }
}

// ---------------------------------------------------------------------------------------------
export class View3D {
  static supported() {
    try { const c = document.createElement('canvas'); return !!(window.WebGLRenderingContext && (c.getContext('webgl2') || c.getContext('webgl'))); } catch { return false; }
  }
  constructor(canvas, opts = {}) {
    this.canvas = canvas;
    this.qPref = opts.quality || 'auto';
    this.q = QUALITY[this.qPref] || QUALITY[View3D.autoLevel()];
    this.gl = new THREE.WebGLRenderer({ canvas, antialias: this.q.aa, powerPreference: 'high-performance', alpha: false });
    const info = this.gl.getContext().getExtension('WEBGL_debug_renderer_info');
    this.gpu = info ? String(this.gl.getContext().getParameter(info.UNMASKED_RENDERER_WEBGL) || '') : '';
    this.software = /swiftshader|llvmpipe|software|basic render/i.test(this.gpu);
    if (this.qPref === 'auto' && this.software) this.q = QUALITY.low;
    this.maxTex = Math.min(4096, this.gl.capabilities.maxTextureSize || 4096);
    this.aniso = Math.min(8, this.gl.capabilities.getMaxAnisotropy());
    this.gl.shadowMap.type = THREE.PCFSoftShadowMap;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(55, 1, 0.1, 4000);
    this.camPos = new THREE.Vector3(0, 50, 50); this.camLook = new THREE.Vector3();
    this.orbit = { yaw: 0, pitch: 0, zoom: 1 };
    this.world = null; // per-hole objects
    this.golfers = new Map();
    this.fps = { t: 0, n: 0, avg: 60, low: 0, onDrop: opts.onDrop, onWeak: opts.onWeak };
    this.onTagClick = null;
    this.tags = new Map();
    this.tagLayer = opts.tagLayer;
    this.resize();
  }
  static autoLevel() {
    const coarse = matchMedia?.('(pointer: coarse)').matches, small = Math.min(screen.width, screen.height) < 600;
    const cores = navigator.hardwareConcurrency || 4, mem = navigator.deviceMemory || 4;
    if ((coarse || small) && (cores <= 4 || mem <= 3)) return 'low';
    if (coarse || small || cores <= 4) return 'medium';
    return 'high';
  }
  get level() { return this.q.id; }
  setQuality(pref) {
    this.qPref = pref;
    const q = QUALITY[pref] || QUALITY[this.software ? 'low' : View3D.autoLevel()];
    if (q === this.q) return;
    this.q = q; this.resize();
    if (this.hole) { const h = this.hole; this.hole = null; this.setHole(h); }
  }
  resize() {
    const w = this.canvas.clientWidth || innerWidth, h = this.canvas.clientHeight || innerHeight;
    this.w = w; this.h = h;
    this.gl.setPixelRatio(Math.min(this.q.pr, devicePixelRatio || 1));
    this.gl.setSize(w, h, false);
    this.camera.aspect = w / Math.max(1, h); this._dy = null; this.camera.updateProjectionMatrix();
    this.gl.shadowMap.enabled = this.q.shadows;
  }

  // ------------------------------------------------------------------ scene building
  disposeWorld() {
    if (!this.world) return;
    this.scene.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) { for (const m of [].concat(o.material)) { m.map?.dispose(); m.dispose(); } } });
    this.scene.clear();
    for (const g of this.golfers.values()) g.dispose();
    this.golfers.clear();
    this.world = null;
  }
  setHole(h) {
    if (this.hole === h && this.world) return;
    this.disposeWorld();
    this.hole = h;
    const W = (this.world = { balls: new Map(), dots: [], movers: [] });
    const HF = (this.hf = makeHeightFn(h));
    const night = h.base === 'void';
    const theme = h.theme || '';
    // ---- sky, fog, light
    const sky = night ? (theme === 'city' ? ['#0b1022', '#26305a'] : ['#1b0f45', '#6a3fa8']) : theme.includes('desert') || theme === 'canyon' ? ['#3f8fd8', '#f3dcb0'] : theme === 'mountain' || theme === 'alpine' ? ['#2f7fd0', '#d7ecfb'] : ['#3d8fdc', '#cfe8f7'];
    this.scene.background = hexC(sky[1]);
    this.scene.fog = new THREE.Fog(hexC(sky[1]), 260, 1500);
    {
      const g = new THREE.SphereGeometry(2500, 24, 12), top = hexC(sky[0]), hor = hexC(sky[1]), col = [];
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) { const k = Math.max(0, p.getY(i) / 2500); const c = hor.clone().lerp(top, Math.pow(k, 0.6)); col.push(c.r, c.g, c.b); }
      g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false }));
      m.renderOrder = -10; this.scene.add(m); W.sky = m;
    }
    this.scene.add(new THREE.HemisphereLight(night ? 0x8090d0 : 0xdff1ff, night ? 0x202030 : 0x5a6b3a, night ? 1.4 : 1.35));
    const sun = new THREE.DirectionalLight(night ? 0xb8c4ff : 0xfff3dd, night ? 0.9 : 1.9);
    sun.position.set(-60, 120, -80);
    if (this.q.shadows) {
      sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
      const sc = sun.shadow.camera; sc.left = -90; sc.right = 90; sc.top = 90; sc.bottom = -90; sc.near = 1; sc.far = 400;
      sun.shadow.bias = -0.0008; sun.shadow.normalBias = 0.4;
    }
    this.scene.add(sun); this.scene.add(sun.target); W.sun = sun;

    // ---- terrain mesh, textured with the baked 2D course art
    const bake = bakeGround(h, this.q.ppy, this.maxTex);
    W.bake = bake;
    const tex = new THREE.CanvasTexture(bake.canvas);
    tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = this.aniso; tex.generateMipmaps = true; tex.minFilter = THREE.LinearMipmapLinearFilter;
    const step = h.mini ? Math.min(this.q.step, 1) : this.q.step;
    const nx = Math.ceil((bake.x1 - bake.x0) / step) + 1, nz = Math.ceil((bake.y1 - bake.y0) / step) + 1;
    const pos = new Float32Array(nx * nz * 3), uv = new Float32Array(nx * nz * 2);
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const x = Math.min(bake.x1, bake.x0 + i * step), y = Math.min(bake.y1, bake.y0 + j * step), k = j * nx + i;
      const edge = Math.min(x - bake.x0, bake.x1 - x, y - bake.y0, bake.y1 - y), eb = sm(0, 28, edge); // fade into the surrounding land
      pos[k * 3] = x; pos[k * 3 + 1] = HF.full(x, y) * eb + EDGE_Y * (1 - eb); pos[k * 3 + 2] = y;
      uv[k * 2] = (x - bake.x0) / (bake.x1 - bake.x0); uv[k * 2 + 1] = 1 - (y - bake.y0) / (bake.y1 - bake.y0);
    }
    const idx = new Uint32Array((nx - 1) * (nz - 1) * 6); let q = 0;
    for (let j = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) {
      const a = j * nx + i, b = a + 1, c = a + nx, d = c + 1;
      idx[q++] = a; idx[q++] = c; idx[q++] = b; idx[q++] = b; idx[q++] = c; idx[q++] = d;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); geo.setIndex(new THREE.BufferAttribute(idx, 1));
    geo.computeVertexNormals();
    const ground = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ map: tex }));
    ground.receiveShadow = true; this.scene.add(ground); W.ground = ground;
    W.grid = { pos, nx, nz, step, x0: bake.x0, y0: bake.y0 };
    // the world beyond the hole
    const baseCol = bake.r.pal[h.base] || bake.r.pal.bg || '#4a8a3a';
    if (!night) {
      // the surrounding land: a huge disc with the hole's own terrain cut out of it
      const cx = h.w / 2, cy = h.h / 2, sh = new THREE.Shape();
      sh.absarc(0, 0, 2600, 0, TAU, false);
      const hole = new THREE.Path(); const i = 0.5;
      hole.moveTo(bake.x0 + i - cx, -(bake.y0 + i - cy)); hole.lineTo(bake.x0 + i - cx, -(bake.y1 - i - cy)); hole.lineTo(bake.x1 - i - cx, -(bake.y1 - i - cy)); hole.lineTo(bake.x1 - i - cx, -(bake.y0 + i - cy)); hole.closePath();
      sh.holes.push(hole);
      const far = new THREE.Mesh(new THREE.ShapeGeometry(sh, 48), new THREE.MeshLambertMaterial({ color: h.base === 'water' ? hexC(bake.r.pal.deep || '#1590d0') : hexC(baseCol) }));
      far.rotation.x = -Math.PI / 2; far.position.set(cx, EDGE_Y, cy); this.scene.add(far);
      if (h.base !== 'water' && !h.mini) { // distant hills for a horizon
        const rng = mulberry32(h.num * 977 + 3), hm = new THREE.MeshLambertMaterial({ color: hexC(baseCol).lerp(hexC(sky[1]), 0.35) });
        const hg = new THREE.SphereGeometry(1, 12, 6, 0, TAU, 0, Math.PI / 2);
        for (let i = 0; i < 16; i++) {
          const a = (i / 16) * TAU + rng() * 0.3, r = 700 + rng() * 500, s = 120 + rng() * 220;
          const m = new THREE.Mesh(hg, hm); m.position.set(h.w / 2 + Math.cos(a) * r, -2, h.h / 2 + Math.sin(a) * r); m.scale.set(s * 1.6, s * (0.25 + rng() * 0.35), s); this.scene.add(m);
        }
      }
    }
    // ---- trees, rocks, cacti (instanced by type)
    this.buildTrees(h);
    this.buildObstacles(h);
    if (!h.mini) this.buildGallery(h);
    // ---- flag & cup
    if (!h.drive) {
      const P = this.groundPt(h.pin.x, h.pin.y);
      const cup = new THREE.Mesh(new THREE.CircleGeometry(Math.max(0.3, h.cupR * 0.9), 20), new THREE.MeshBasicMaterial({ color: 0x111111 }));
      cup.rotation.x = -Math.PI / 2; cup.position.copy(P).y += 0.03; this.scene.add(cup);
      const rim = new THREE.Mesh(new THREE.RingGeometry(Math.max(0.3, h.cupR * 0.9), Math.max(0.36, h.cupR * 1.08), 24), new THREE.MeshBasicMaterial({ color: 0xffffff }));
      rim.rotation.x = -Math.PI / 2; rim.position.copy(P).y += 0.031; this.scene.add(rim);
      const pulse = new THREE.Mesh(new THREE.RingGeometry(0.9, 1, 40), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.5, depthWrite: false }));
      pulse.rotation.x = -Math.PI / 2; pulse.position.copy(P).y += 0.05; this.scene.add(pulse); W.pulse = pulse;
      const pole = h.mini ? 1.4 : 2.4;
      const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, pole, 6), new THREE.MeshLambertMaterial({ color: 0xf5f5f5 }));
      stick.position.copy(P).y += pole / 2; stick.castShadow = true; this.scene.add(stick);
      const fg = new THREE.PlaneGeometry(0.75, 0.48, 8, 1); fg.translate(0.375, 0, 0);
      const flag = new THREE.Mesh(fg, new THREE.MeshLambertMaterial({ color: h.mini ? 0xff4757 : 0xffd32a, side: THREE.DoubleSide }));
      flag.position.copy(P).y += pole - 0.26; flag.castShadow = true; this.scene.add(flag);
      W.flag = flag; W.flagBase = Float32Array.from(fg.attributes.position.array);
      W.pin = P;
    }
    // ---- green-reading overlay (contours, slope arrows, highs & lows), shown when inspecting the green
    const gr = !h.mini && bakeGreenRead(h, bake.r);
    if (gr) {
      const n = 96, g = new THREE.PlaneGeometry(gr.size, gr.size, n, n); g.rotateX(-Math.PI / 2);
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) { const x = p.getX(i) + gr.x0 + gr.size / 2, y = p.getZ(i) + gr.y0 + gr.size / 2; p.setXYZ(i, x, HF.full(x, y) + 0.06, y); }
      g.computeVertexNormals();
      const t2 = new THREE.CanvasTexture(gr.canvas); t2.colorSpace = THREE.SRGBColorSpace; t2.anisotropy = this.aniso;
      const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: t2, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
      m.visible = false; this.scene.add(m); W.greenRead = m;
    }
    // ---- aim guide pieces
    const dotG = new THREE.SphereGeometry(1, 8, 6);
    W.dots = new THREE.InstancedMesh(dotG, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95, depthTest: false }), 64);
    W.dots.count = 0; W.dots.renderOrder = 5; W.dots.frustumCulled = false; this.scene.add(W.dots);
    W.ring = new THREE.Mesh(new THREE.RingGeometry(0.86, 1, 48), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthTest: false }));
    W.ring.rotation.x = -Math.PI / 2; W.ring.visible = false; W.ring.renderOrder = 6; this.scene.add(W.ring);
    W.ringFill = new THREE.Mesh(new THREE.CircleGeometry(1, 40), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.18, depthTest: false }));
    W.ringFill.rotation.x = -Math.PI / 2; W.ringFill.visible = false; W.ringFill.renderOrder = 6; this.scene.add(W.ringFill);
    // ball resources
    W.ballGeo = new THREE.SphereGeometry(1, 16, 12);
    W.shadowGeo = new THREE.CircleGeometry(1, 16); W.shadowMat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.3, depthWrite: false });
    this.cameraReset = true;
  }

  buildTrees(h) {
    const kinds = {
      conifer: [], broad: [], palm: [], cactus: [], rock: [], bush: [],
    };
    const K = { pine: 'conifer', fir: 'conifer', cypress: 'conifer', palm: 'palm', banana: 'palm', cactus: 'cactus', saguaro: 'cactus', boulder: 'rock', hoodoo: 'rock', gorse: 'bush' };
    for (const t of h.trees || []) (kinds[K[t.kind] || 'broad']).push(t);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), sc = new THREE.Vector3();
    const rng = mulberry32(h.num * 131 + 7);
    const add = (list, geo, mat, place, colorFn) => {
      if (!list.length) return;
      const im = new THREE.InstancedMesh(geo, mat, list.length);
      list.forEach((t, i) => { place(t, v, sc, e); q.setFromEuler(e); m4.compose(v, q, sc); im.setMatrixAt(i, m4); if (colorFn) im.setColorAt(i, colorFn(t)); });
      im.castShadow = true; im.receiveShadow = false; im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true;
      this.scene.add(im);
    };
    const gy = (t) => this.hf.full(t.x, t.y);
    const trunkG = new THREE.CylinderGeometry(0.5, 0.7, 1, 6); trunkG.translate(0, 0.5, 0);
    const trunkM = new THREE.MeshLambertMaterial({ color: 0x6b4a2b });
    const leafM = new THREE.MeshLambertMaterial({ color: 0xffffff });
    const vary = (base, amt = 0.12) => { const c = hexC(base); c.offsetHSL((rng() - 0.5) * 0.03, 0, (rng() - 0.5) * amt); return c; };
    // conifers: trunk + 2 stacked cones
    const C = kinds.conifer;
    add(C, trunkG, trunkM, (t, p, s, r) => { p.set(t.x, gy(t), t.y); s.set(t.r * 0.12, t.h * 0.35, t.r * 0.12); r.set(0, 0, 0); });
    const coneG = new THREE.ConeGeometry(1, 1, 7); coneG.translate(0, 0.5, 0);
    add(C, coneG, leafM, (t, p, s, r) => { const narrow = t.kind === 'cypress' ? 0.45 : 1; p.set(t.x, gy(t) + t.h * 0.18, t.y); s.set(t.r * narrow, t.h * 0.62, t.r * narrow); r.set(0, rng() * 3, 0); }, () => vary(h.theme === 'alpine' || h.theme === 'mountain' ? '#2f6b3f' : '#2e6a35'));
    add(C, coneG, leafM, (t, p, s, r) => { const narrow = t.kind === 'cypress' ? 0.35 : 0.72; p.set(t.x, gy(t) + t.h * 0.5, t.y); s.set(t.r * narrow, t.h * 0.5, t.r * narrow); r.set(0, rng() * 3, 0); }, () => vary('#367a3e'));
    // broadleaf: trunk + blobby crown
    const B = kinds.broad;
    add(B, trunkG, trunkM, (t, p, s, r) => { p.set(t.x, gy(t), t.y); s.set(t.r * 0.13, t.h * 0.5, t.r * 0.13); r.set(0, 0, 0); });
    const blobG = new THREE.IcosahedronGeometry(1, 1);
    add(B, blobG, leafM, (t, p, s, r) => { p.set(t.x, gy(t) + t.h * 0.62, t.y); s.set(t.r * 1.05, Math.min(t.h * 0.42, t.r * 0.95), t.r * 1.05); r.set(rng() * 0.3, rng() * 3, 0); }, (t) => vary(t.kind === 'willow' ? '#7aa84a' : t.kind === 'jungle' ? '#2b7a35' : '#3f8a3a'));
    // palms: tall leaning trunk + drooping frond umbrella
    const P = kinds.palm;
    const palmTrunk = new THREE.CylinderGeometry(0.35, 0.5, 1, 6); palmTrunk.translate(0, 0.5, 0);
    add(P, palmTrunk, trunkM, (t, p, s, r) => { p.set(t.x, gy(t), t.y); s.set(t.r * 0.09, t.h, t.r * 0.09); r.set((rng() - 0.5) * 0.2, 0, (rng() - 0.5) * 0.2); });
    add(P, palmCrown(), new THREE.MeshLambertMaterial({ color: 0xffffff, side: THREE.DoubleSide }), (t, p, s, r) => { p.set(t.x, gy(t) + t.h * 0.98, t.y); s.set(t.r * 0.85, t.r * 0.8, t.r * 0.85); r.set(0, rng() * 3, 0); }, () => vary('#3c9a3a'));
    // cacti
    const cg = new THREE.CapsuleGeometry(0.5, 1, 3, 8); cg.translate(0, 1, 0);
    add(kinds.cactus, cg, leafM, (t, p, s, r) => { p.set(t.x, gy(t), t.y); s.set(t.r * 0.5, t.h * 0.5, t.r * 0.5); r.set(0, 0, 0); }, () => vary('#4d8f3f'));
    // rocks
    const rockG = new THREE.DodecahedronGeometry(1, 0);
    add(kinds.rock, rockG, new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true }), (t, p, s, r) => { const tall = t.kind === 'hoodoo'; p.set(t.x, gy(t) + (tall ? t.h * 0.5 : t.h * 0.3), t.y); s.set(t.r, tall ? t.h * 0.55 : t.h * 0.6, t.r * 0.9); r.set(rng(), rng() * 3, rng() * 0.3); }, (t) => vary(t.kind === 'hoodoo' ? '#b4633e' : '#8f8678'));
    add(kinds.bush, blobG, leafM, (t, p, s, r) => { p.set(t.x, gy(t) + t.h * 0.35, t.y); s.set(t.r, t.h * 0.55, t.r); r.set(0, rng() * 3, 0); }, () => vary(rng() < 0.4 ? '#c9b92a' : '#5f7d34'));
  }

  buildObstacles(h) {
    const W = this.world;
    const wallM = { ledge: 0x9aa3b5, rail: 0x8b5a2b, seawall: 0x9c9183, stone: 0x8a8378 };
    for (const w of h.walls || []) {
      const L = Math.hypot(w.x2 - w.x1, w.y2 - w.y1); if (L < 0.01) continue;
      const mx = (w.x1 + w.x2) / 2, my = (w.y1 + w.y2) / 2;
      const m = new THREE.Mesh(new THREE.BoxGeometry(L, w.h, w.t || 0.6), new THREE.MeshLambertMaterial({ color: wallM[w.kind] || 0x999999 }));
      m.position.set(mx, this.hf.full(mx, my) + w.h / 2 - 0.05, my); m.rotation.y = -Math.atan2(w.y2 - w.y1, w.x2 - w.x1);
      m.castShadow = true; m.receiveShadow = true; this.scene.add(m);
    }
    for (const b of h.boxes || []) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(b.hw * 2, b.h, b.hh * 2), new THREE.MeshLambertMaterial({ color: b.kind === 'tank' ? 0xc7ccd6 : 0x8e98a8 }));
      m.position.set(b.x, this.hf.full(b.x, b.y) + b.h / 2, b.y); m.castShadow = true; this.scene.add(m);
    }
    for (const b of h.bumpers || []) {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(b.r, b.r, b.h || 1.5, 14), new THREE.MeshLambertMaterial({ color: 0xff6b6b }));
      m.position.set(b.x, this.hf.full(b.x, b.y) + (b.h || 1.5) / 2, b.y); m.castShadow = true; this.scene.add(m);
    }
    const col = { cart: 0xf5f5f5, servicecart: 0xffd32a, crab: 0xff5533, tumbleweed: 0xb08a4f, goat: 0xefe7da, ibex: 0x8b6b4a, drone: 0x333a48, block: 0xff9f43 };
    for (const m of h.movers || []) {
      const g = new THREE.Group();
      if (m.type === 'spinner') {
        const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.6, m.h || 2, 10), new THREE.MeshLambertMaterial({ color: 0xc0392b })); hub.position.y = (m.h || 2) / 2; g.add(hub);
        const arms = new THREE.Group(); arms.position.y = (m.h || 2) * 0.6; g.add(arms);
        for (let k = 0; k < m.n; k++) { const bl = new THREE.Mesh(new THREE.BoxGeometry(m.len, 0.35, m.w || 0.6), new THREE.MeshLambertMaterial({ color: k % 2 ? 0xffffff : 0xe74c3c })); bl.position.x = m.len / 2; const piv = new THREE.Group(); piv.rotation.y = -(k * TAU) / m.n; piv.add(bl); arms.add(piv); }
        g.userData.arms = arms;
      } else if (m.shape === 'box') {
        const b = new THREE.Mesh(new THREE.BoxGeometry(m.hw * 2, m.h || 1.4, m.hh * 2), new THREE.MeshLambertMaterial({ color: col[m.kind] || 0xdddddd })); b.position.y = (m.h || 1.4) / 2; g.add(b);
      } else {
        const r = m.r || 1;
        const b = new THREE.Mesh(m.kind === 'drone' ? new THREE.BoxGeometry(r * 1.6, 0.4, r * 1.6) : new THREE.SphereGeometry(r, 10, 8), new THREE.MeshLambertMaterial({ color: col[m.kind] || 0xcccccc }));
        b.position.y = m.kind === 'drone' ? m.h : r * 0.8; if (m.kind === 'goat' || m.kind === 'ibex') b.scale.set(1.4, 0.8, 0.8); g.add(b);
      }
      g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
      this.scene.add(g); W.movers.push({ m, g });
    }
    for (const s of h.scenery || []) {
      const tall = { lighthouse: [2.4, 22, 0xf2f2f2], chalet: [7, 6, 0x8b5a2b], clubhouse: [16, 7, 0xefe6d2], tiki: [1.2, 4, 0x8b5a2b], idol: [2, 5, 0x9c9183] }[s.kind];
      if (!tall) continue;
      const [r, ht, c] = tall;
      const geo = s.kind === 'lighthouse' ? new THREE.CylinderGeometry(r * 0.7, r, ht, 12) : new THREE.BoxGeometry(r, ht, r * 0.7);
      const m = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: c })); m.position.set(s.x, this.hf.full(s.x, s.y) + ht / 2, s.y); m.castShadow = true; this.scene.add(m);
      if (s.kind === 'chalet' || s.kind === 'clubhouse') { const roof = new THREE.Mesh(new THREE.ConeGeometry(r * 0.8, ht * 0.6, 4), new THREE.MeshLambertMaterial({ color: 0x7a2e16 })); roof.position.set(s.x, m.position.y + ht / 2 + ht * 0.3, s.y); roof.rotation.y = Math.PI / 4; roof.scale.z = 0.7; this.scene.add(roof); }
      if (s.kind === 'lighthouse') { const top = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.9, r * 0.9, 2.5, 12), new THREE.MeshLambertMaterial({ color: 0xd63031 })); top.position.set(s.x, m.position.y + ht / 2 + 1.25, s.y); this.scene.add(top); }
    }
  }

  buildGallery(h) {
    let G; try { G = buildGallery(h); } catch { return; }
    if (!G) return;
    const standM = new THREE.MeshLambertMaterial({ color: 0x8a93a3 }), fasciaM = new THREE.MeshLambertMaterial({ color: 0x1b4d2e });
    const RISE = 0.45;
    for (const st of G.stands) {
      const back = 0.6 + st.rows * RISE;
      const geo = new THREE.BoxGeometry(st.w, 1, st.d); // wedge: low at the front (+v), high at the back
      const p = geo.attributes.position;
      for (let i = 0; i < p.count; i++) { const top = p.getY(i) > 0, v = p.getZ(i); p.setY(i, top ? 0.6 + ((st.d / 2 - v) / st.d) * st.rows * RISE : -1); }
      geo.computeVertexNormals();
      const m = new THREE.Mesh(geo, standM);
      const gy = this.hf.full(st.x, st.y);
      // local +Z (v) must point toward the focus (angle a)
      m.position.set(st.x, st.float ? -0.2 : gy, st.y); m.rotation.y = Math.PI / 2 - st.a; m.castShadow = true; m.receiveShadow = true; this.scene.add(m);
      const f = new THREE.Mesh(new THREE.BoxGeometry(st.w, 0.8, 0.1), fasciaM); f.position.set(0, 0.4, st.d / 2 + 0.05); m.add(f);
      const bw = new THREE.Mesh(new THREE.BoxGeometry(st.w, 1.6, 0.25), standM); bw.position.set(0, back + 0.6, -st.d / 2); m.add(bw);
      if (st.roof) { const rf = new THREE.Mesh(new THREE.BoxGeometry(st.w + 1, 0.2, st.d * 0.8), new THREE.MeshLambertMaterial({ color: 0xf4f4f4 })); rf.position.set(0, back + 3.2, -st.d * 0.1); m.add(rf); }
      st._m = m; st._gy = st.float ? -0.2 : gy;
    }
    for (const t of G.tents) {
      const g = new THREE.Group(); g.position.set(t.x, this.hf.full(t.x, t.y), t.y); g.rotation.y = -t.a;
      const b = new THREE.Mesh(new THREE.BoxGeometry(t.w, 2.4, t.d), new THREE.MeshLambertMaterial({ color: 0xf7f7f7 })); b.position.y = 1.2; g.add(b);
      const r = new THREE.Mesh(new THREE.ConeGeometry(Math.hypot(t.w, t.d) / 2, 1.6, 4), new THREE.MeshLambertMaterial({ color: 0xffffff })); r.position.y = 3.2; r.rotation.y = Math.PI / 4; r.scale.set(t.w / Math.hypot(t.w, t.d) * 1.41, 1, t.d / Math.hypot(t.w, t.d) * 1.41); g.add(r);
      g.traverse((o) => { if (o.isMesh) o.castShadow = true; }); this.scene.add(g);
    }
    for (const t of G.towers) { const m = new THREE.Mesh(new THREE.BoxGeometry(2.2, 9, 2.2), new THREE.MeshLambertMaterial({ color: 0x5b6270 })); m.position.set(t.x, this.hf.full(t.x, t.y) + 4.5, t.y); m.castShadow = true; this.scene.add(m); }
    for (const b of G.boards) { const m = new THREE.Mesh(new THREE.BoxGeometry(b.kind === 'tee' ? 3 : 6, 1.8, 0.2), new THREE.MeshLambertMaterial({ color: b.kind === 'score' ? 0x1b4d2e : 0x24603a })); m.position.set(b.x, this.hf.full(b.x, b.y) + 1.4, b.y); m.rotation.y = Math.PI / 2 - b.a; m.castShadow = true; this.scene.add(m); }
    // spectators
    const frac = this.q.people;
    if (!frac || !G.people?.length) return;
    const P = G.people, n = Math.floor(P.length / 6), keep = Math.ceil(n * frac);
    const body = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.2, 0.24, 1, 6), new THREE.MeshLambertMaterial({ color: 0xffffff }), keep);
    const head = new THREE.InstancedMesh(new THREE.SphereGeometry(0.13, 6, 4), new THREE.MeshLambertMaterial({ color: 0xffffff }), keep);
    const m4 = new THREE.Matrix4(), c = new THREE.Color();
    let k = 0;
    const standOf = (x, y) => { for (const st of G.stands) { const dx = x - st.x, dy = y - st.y, fx = Math.cos(st.a), fy = Math.sin(st.a); const v = dx * fx + dy * fy, u = -dx * fy + dy * fx; if (Math.abs(u) <= st.w / 2 && Math.abs(v) <= st.d / 2) return { st, v }; } return null; };
    for (let i = 0; i < n && k < keep; i++) {
      if (frac < 1 && (i * 7919) % 100 >= frac * 100) continue;
      const x = P[i * 6], y = P[i * 6 + 1], ci = P[i * 6 + 2] | 0, seated = P[i * 6 + 4] > 0.5;
      let base = this.hf.full(x, y), tall = 1.05;
      if (seated) { const s = standOf(x, y); if (s) { base = s.st._gy + 0.6 + ((s.st.d / 2 - s.v) / s.st.d) * s.st.rows * RISE; tall = 0.75; } }
      m4.makeScale(1, tall, 1).setPosition(x, base + tall / 2, y); body.setMatrixAt(k, m4); body.setColorAt(k, c.set(SHIRTS[ci % SHIRTS.length]));
      m4.makeTranslation(x, base + tall + 0.14, y); head.setMatrixAt(k, m4); head.setColorAt(k, c.set(SKIN[(i * 31) % SKIN.length]));
      k++;
    }
    body.count = head.count = k;
    for (const im of [body, head]) { im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true; this.scene.add(im); }
  }

  // ------------------------------------------------------------------ helpers
  groundAt(x, y) { return this.hf ? this.hf.full(x, y) : 0; }
  groundPt(x, y) { return new THREE.Vector3(x, this.groundAt(x, y), y); }
  // a ball's visible height: real ground + the server path's height above it (tee shots start at the tee's elevation)
  ballY(x, y, z) { return this.groundAt(x, y) + Math.max(0, (z || 0) - this.hf.teeRaise(x, y)); }
  gridH(x, y) {
    const G = this.world?.grid; if (!G) return 0;
    const fi = Math.max(0, Math.min(G.nx - 1.001, (x - G.x0) / G.step)), fj = Math.max(0, Math.min(G.nz - 1.001, (y - G.y0) / G.step));
    const i = Math.floor(fi), j = Math.floor(fj), u = fi - i, v = fj - j, P = G.pos, nx = G.nx;
    const h = (a, b) => P[((b) * nx + a) * 3 + 1];
    return (h(i, j) * (1 - u) + h(i + 1, j) * u) * (1 - v) + (h(i, j + 1) * (1 - u) + h(i + 1, j + 1) * u) * v;
  }
  // screen point → world (x, y) on the ground, by marching the camera ray over the height grid
  pick(sx, sy) {
    if (!this.world) return null;
    const r = this.canvas.getBoundingClientRect();
    const nd = new THREE.Vector2(((sx - r.left) / r.width) * 2 - 1, -((sy - r.top) / r.height) * 2 + 1);
    const ray = new THREE.Raycaster(); ray.setFromCamera(nd, this.camera);
    const o = ray.ray.origin, d = ray.ray.direction;
    let t = 0.5, prev = o.y - this.gridH(o.x, o.z);
    for (let k = 0; k < 1500 && t < 2500; k++) {
      const s = Math.max(0.25, t * 0.012);
      const t2 = t + s, px = o.x + d.x * t2, pz = o.z + d.z * t2, py = o.y + d.y * t2;
      const diff = py - this.gridH(px, pz);
      if (diff <= 0 && prev > 0) {
        let a = t, b = t2; for (let i = 0; i < 12; i++) { const m = (a + b) / 2; const qy = o.y + d.y * m - this.gridH(o.x + d.x * m, o.z + d.z * m); if (qy > 0) a = m; else b = m; }
        const m = (a + b) / 2; return { x: o.x + d.x * m, y: o.z + d.z * m };
      }
      prev = diff; t = t2;
      if (py < -40 && d.y < 0) break;
    }
    return null;
  }
  project(x, Y, y) {
    const v = new THREE.Vector3(x, Y, y).project(this.camera);
    return { x: (v.x * 0.5 + 0.5) * this.w, y: (-v.y * 0.5 + 0.5) * this.h, behind: v.z > 1 };
  }

  // camera: user orbit offsets (rotate / tilt / zoom) on top of the automatic shot camera
  orbitBy(dyaw, dpitch) { this.orbit.yaw += dyaw; this.orbit.pitch = Math.max(-0.6, Math.min(1.1, this.orbit.pitch + dpitch)); this.userCam = performance.now(); }
  zoomBy(f) { this.orbit.zoom = Math.max(0.25, Math.min(4, this.orbit.zoom / f)); this.userCam = performance.now(); }
  resetOrbit() { this.orbit = { yaw: 0, pitch: 0, zoom: 1 }; }
  // keep the action in the part of the screen the HUD leaves free (shift the projection centre)
  setSafe(top, bottom) {
    const dy = Math.round(Math.max(-this.h * 0.25, Math.min(this.h * 0.3, (bottom - top) / 2)));
    if (dy === this._dy && this._dyW === this.w && this._dyH === this.h) return;
    this._dy = dy; this._dyW = this.w; this._dyH = this.h; this.safe = { top, bottom };
    if (dy) this.camera.setViewOffset(this.w, this.h, 0, dy, this.w, this.h); else this.camera.clearViewOffset();
  }

  // ------------------------------------------------------------------ per-frame
  draw(F) {
    const h = this.hole, W = this.world; if (!h || !W) return;
    const t = F.time || 0, dt = F.dt || 0.016;
    this.fpsTick(dt);
    // movers
    for (const { m, g } of W.movers) {
      const st = moverState(m, t);
      g.position.set(st.x, this.groundAt(st.x, st.y), st.y);
      if (g.userData.arms) g.userData.arms.rotation.y = -st.a;
      else if (m.type === 'slider' || m.type === 'orbit') g.rotation.y = -Math.atan2(st.vy || 0, st.vx || 1);
    }
    // flag waves downwind
    if (W.flag) {
      const w = windAt(h, t), ang = Math.atan2(w.y || 0, w.x || 1), spd = Math.min(1, Math.hypot(w.x || 0, w.y || 0) / 15 + 0.2);
      W.flag.rotation.y = -ang;
      const p = W.flag.geometry.attributes.position, B = W.flagBase;
      for (let i = 0; i < p.count; i++) { const x = B[i * 3]; p.setZ(i, Math.sin(x * 6 - t * 7 * spd) * 0.08 * x * spd); }
      p.needsUpdate = true;
      const k = (t * 0.8) % 1; W.pulse.scale.setScalar(0.8 + k * 3.5); W.pulse.material.opacity = 0.55 * (1 - k);
    }
    this.drawBalls(F);
    this.drawAim(F.aim);
    this.drawGolfers(F);
    this.drawMarkers(F.markers);
    const nowMs = performance.now(), camDt = Math.min(0.3, Math.max(0.001, (nowMs - (this._lastT || nowMs)) / 1000)); this._lastT = nowMs; // real time, so slow devices still settle
    this.updateCamera(F, camDt);
    if (W.greenRead) W.greenRead.visible = F.camMode === 'green';
    if (W.sun.castShadow) { W.sun.target.position.copy(this.camLook); W.sun.position.copy(this.camLook).add(new THREE.Vector3(-60, 120, -80)); }
    this.gl.render(this.scene, this.camera);
    this.drawTags(F);
  }

  drawBalls(F) {
    const W = this.world, seen = new Set();
    const camP = this.camera.position;
    for (const b of F.balls) {
      seen.add(b.id);
      let o = W.balls.get(b.id);
      if (!o) {
        const mat = new THREE.MeshStandardMaterial({ color: hexC(b.color), roughness: 0.35, emissive: hexC(b.color), emissiveIntensity: 0.18 });
        const mesh = new THREE.Mesh(W.ballGeo, mat); mesh.castShadow = true;
        const sh = new THREE.Mesh(W.shadowGeo, W.shadowMat); sh.rotation.x = -Math.PI / 2;
        const trail = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: hexC(b.color), transparent: true, opacity: 0.85 }));
        trail.frustumCulled = false;
        this.scene.add(mesh, sh, trail);
        o = { mesh, sh, trail, fade: 0 }; W.balls.set(b.id, o);
      }
      o.mesh.material.color.set(b.color); o.mesh.material.emissive.set(b.color);
      const Y = this.ballY(b.x, b.y, b.z);
      const P = new THREE.Vector3(b.x, Y, b.y);
      const dist = camP.distanceTo(P);
      const r = Math.min(1.8, Math.max(0.055, dist * 0.0045)) * (b.scale ?? 1); // stays visible far away, true-ish size up close
      o.mesh.position.set(b.x, Y + r * 0.9, b.y); o.mesh.scale.setScalar(r);
      o.mesh.visible = !b.hidden;
      o.mesh.material.opacity = b.alpha ?? 1; o.mesh.material.transparent = b.alpha !== undefined;
      const gY = this.groundAt(b.x, b.y), air = Y - gY;
      o.sh.visible = !b.hidden; o.sh.position.set(b.x, gY + 0.04, b.y); o.sh.scale.setScalar(r * (1 + air * 0.05));
      o.sh.material.opacity = 0.3;
      // shot tracer: the exact server path up to where the ball is now
      const a = b.anim;
      if (a && a.path && !b.hidden) {
        const tNow = F.serverNow != null ? (F.serverNow - a.at) / 1000 : 0, iMax = Math.min(a.path.length, Math.max(0, Math.floor(tNow * 30) + 1));
        const pts = [];
        for (let i = 0; i < iMax; i++) { const q = a.path[i]; pts.push(q[0], this.ballY(q[0], q[1], q[2]) + 0.15, q[1]); }
        pts.push(b.x, Y + 0.15, b.y);
        o.trail.geometry.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3)); o.trail.geometry.computeBoundingSphere();
        o.trail.visible = pts.length > 6; o.trail.material.opacity = 0.85; o.fade = 2.5;
      } else if (o.fade > 0) { o.fade -= F.dt || 0.016; o.trail.material.opacity = Math.max(0, o.fade / 2.5) * 0.85; if (o.fade <= 0) o.trail.visible = false; }
      o.pos = P; o.r = r;
    }
    for (const [id, o] of W.balls) if (!seen.has(id)) { this.scene.remove(o.mesh, o.sh, o.trail); o.mesh.material.dispose(); o.trail.geometry.dispose(); o.trail.material.dispose(); W.balls.delete(id); }
  }

  drawAim(a) {
    const W = this.world, dots = W.dots, m4 = new THREE.Matrix4();
    dots.count = 0; W.ring.visible = W.ringFill.visible = false;
    if (!a) return;
    const camP = this.camera.position, col = hexC(a.color || '#fff');
    dots.material.color.copy(col).lerp(new THREE.Color(1, 1, 1), 0.55);
    const put = (x, Y, y, s) => { if (dots.count >= 64) return; const d = camP.distanceTo(new THREE.Vector3(x, Y, y)); const r = Math.max(0.06, d * 0.004) * s; m4.makeScale(r, r, r).setPosition(x, Y, y); dots.setMatrixAt(dots.count++, m4); };
    if (a.putt) {
      const L = Math.hypot(a.land.x - a.from.x, a.land.y - a.from.y), n = Math.min(40, Math.max(4, Math.round(L / 0.8)));
      for (let i = 1; i <= n; i++) { const f = i / n, x = a.from.x + (a.land.x - a.from.x) * f, y = a.from.y + (a.land.y - a.from.y) * f; put(x, this.groundAt(x, y) + 0.08, y, 0.8); }
      const gy = this.groundAt(a.land.x, a.land.y);
      W.ring.position.set(a.land.x, gy + 0.06, a.land.y); W.ring.scale.setScalar(0.55); W.ring.visible = true; W.ring.material.color.copy(col).lerp(new THREE.Color(1, 1, 1), 0.4);
    } else if (a.arc) {
      const n = a.arc.length;
      for (let i = 0; i < n; i += n > 40 ? 2 : 1) { const [x, y, z] = a.arc[i]; put(x, this.ballY(x, y, z) + 0.1, y, 1); }
      const gy = this.groundAt(a.land.x, a.land.y), R = Math.max(1, a.spread || 2);
      W.ring.position.set(a.land.x, gy + 0.1, a.land.y); W.ring.scale.setScalar(R); W.ring.visible = true; W.ring.material.color.copy(col).lerp(new THREE.Color(1, 1, 1), 0.4);
      W.ringFill.position.set(a.land.x, gy + 0.09, a.land.y); W.ringFill.scale.setScalar(R); W.ringFill.visible = true; W.ringFill.material.color.copy(col);
    }
    dots.instanceMatrix.needsUpdate = true;
  }

  // scramble / best-ball: each team-mate's ball as a choice on the course
  drawMarkers(ms) {
    const W = this.world; W.marks ||= [];
    ms = ms || [];
    while (W.marks.length < ms.length) {
      const g = new THREE.Group();
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 3, 6), new THREE.MeshBasicMaterial({ color: 0xffffff })); pole.position.y = 1.5; g.add(pole);
      const ring = new THREE.Mesh(new THREE.RingGeometry(1.1, 1.5, 32), new THREE.MeshBasicMaterial({ color: 0xffd32a, side: THREE.DoubleSide, transparent: true, opacity: 0.9, depthTest: false })); ring.rotation.x = -Math.PI / 2; ring.renderOrder = 7; g.add(ring);
      g.userData.ring = ring; this.scene.add(g); W.marks.push(g);
    }
    W.marks.forEach((g, i) => {
      const m = ms[i]; g.visible = !!m; if (!m) return;
      g.position.set(m.x, this.groundAt(m.x, m.y) + 0.08, m.y);
      g.userData.ring.material.color.set(m.best ? '#ffd32a' : m.color || '#ffffff');
      const d = this.camera.position.distanceTo(g.position); g.scale.setScalar(Math.max(1, d / 40));
    });
    this._marks = ms;
  }

  // golfers: at address while lining up, then a full swing timed so impact lands on the server's launch time
  drawGolfers(F) {
    const W = this.world, used = new Set();
    for (const g of F.golfers || []) {
      let G = this.golfers.get(g.id);
      if (!G) { G = new Golfer(hexC(g.color)); this.golfers.set(g.id, G); this.scene.add(G.root); }
      used.add(g.id);
      G.setClub(g.club || 'iron');
      const P = new THREE.Vector3(g.x, this.groundAt(g.x, g.y), g.y);
      G.place(P, Math.cos(g.angle), Math.sin(g.angle), g.hand);
      G.animate(g.p);
      G.root.visible = true;
    }
    for (const [id, G] of this.golfers) if (!used.has(id)) { this.scene.remove(G.root); G.dispose(); this.golfers.delete(id); }
    void W;
  }

  updateCamera(F, dt) {
    const h = this.hole, mode = F.camMode;
    const o = this.orbit;
    let look, pos;
    const focus = F.focus; // { x, y, angle, club, aimDist, land }
    const fly = F.fly; // flying ball to follow { x, y, z, vx, vy, land }
    if (F.intro != null) { // flyover: from above the green back down the hole to the tee
      const k = sm(0, 1, F.intro), from = h.drive ? { x: h.w / 2, y: h.h * 0.3 } : h.pin, to = h.tee;
      const lx = from.x + (to.x - from.x) * k, ly = from.y + (to.y - from.y) * k;
      const dir = Math.atan2(to.y - from.y, to.x - from.x);
      look = this.groundPt(lx - Math.cos(dir) * 30, ly - Math.sin(dir) * 30);
      pos = new THREE.Vector3(lx + Math.cos(dir) * 40, look.y + 45 - k * 20, ly + Math.sin(dir) * 40);
    } else if (mode === 'overview') {
      const cx = (h.tee.x + h.pin.x) / 2, cy = (h.tee.y + h.pin.y) / 2, L = Math.max(60, Math.hypot(h.pin.x - h.tee.x, h.pin.y - h.tee.y));
      const dir = Math.atan2(h.pin.y - h.tee.y, h.pin.x - h.tee.x);
      look = this.groundPt(cx, cy);
      pos = new THREE.Vector3(cx - Math.cos(dir) * L * 0.55, look.y + L * 0.95, cy - Math.sin(dir) * L * 0.55);
    } else if (mode === 'green' && !h.drive) {
      const R = h.relief || { x: h.pin.x, y: h.pin.y, rx: 12, ry: 12 }, from = focus || h.tee;
      const dir = Math.atan2(R.y - from.y, R.x - from.x), r = Math.max(R.rx, R.ry);
      look = this.groundPt(R.x, R.y);
      pos = new THREE.Vector3(R.x - Math.cos(dir) * r * 1.5, look.y + r * 2.4, R.y - Math.sin(dir) * r * 1.5);
    } else if (mode === 'target' && focus?.land) {
      const L = focus.land, dir = focus.angle, d = Math.max(14, Math.min(70, Math.hypot(L.x - focus.x, L.y - focus.y) * 0.35));
      look = this.groundPt(L.x, L.y);
      pos = new THREE.Vector3(L.x - Math.cos(dir) * d * 0.7, look.y + d * 1.05, L.y - Math.sin(dir) * d * 0.7);
    } else if (fly) { // follow the ball: behind and above, looking down the line of flight
      const dir = Math.atan2(fly.land.y - fly.sy, fly.land.x - fly.sx), Y = this.ballY(fly.x, fly.y, fly.z);
      const rest = fly.putt || fly.z < 0.3;
      const back = rest ? (fly.putt ? 5 : 12) : 14, up = rest ? (fly.putt ? 2.6 : 6) : 5;
      look = new THREE.Vector3(fly.x + Math.cos(dir) * (fly.putt ? 2 : 8), Y, fly.y + Math.sin(dir) * (fly.putt ? 2 : 8));
      pos = new THREE.Vector3(fly.x - Math.cos(dir) * back, Y + up, fly.y - Math.sin(dir) * back);
    } else if (focus) { // address: behind the golfer down the aim line; the player's rotate/zoom/tilt pivot on the ball
      const c = focus.club, dir = focus.angle + o.yaw;
      const z = o.zoom;
      const back = ({ driver: 11, wood: 10.5, iron: 10, wedge: 9, chip: 7.5, putter: 5.5 }[c] || 10) * z;
      const up = ({ driver: 2.3, wood: 2.25, iron: 2.2, wedge: 2.1, chip: 1.9, putter: 1.5 }[c] || 2.2) * z + o.pitch * 8 * z;
      const by = this.groundAt(focus.x, focus.y);
      pos = new THREE.Vector3(focus.x - Math.cos(dir) * back, by + Math.max(0.6, up), focus.y - Math.sin(dir) * back);
      pos.y = Math.max(pos.y, this.groundAt(pos.x, pos.z) + 1.0); // rising ground behind the ball
      // tilt so the ball sits just above the shot panel, with the target line running up the screen
      const f = (this.h / 2) / Math.tan((this.camera.fov * Math.PI) / 360);
      const yc = this.h / 2 - (this._dy || 0), yb = this.h - (this.safe?.bottom ?? 130);
      const want = Math.atan(Math.max(20, yb - 70 - yc) / f), dep = Math.atan2(pos.y - by, back);
      const th = Math.max(-1.2, Math.min(0.2, want - dep));
      look = pos.clone().add(new THREE.Vector3(Math.cos(dir) * Math.cos(th), Math.sin(th), Math.sin(dir) * Math.cos(th)).multiplyScalar(30));
      return this.moveCam(pos, look, dt, F, true);
    } else { // spectating with nothing moving: a gallery view of the green
      const dir = Math.atan2(h.pin.y - h.tee.y, h.pin.x - h.tee.x);
      look = this.groundPt(h.pin.x, h.pin.y);
      pos = new THREE.Vector3(h.pin.x - Math.cos(dir) * 38, look.y + 16, h.pin.y - Math.sin(dir) * 38);
    }
    this.moveCam(pos, look, dt, F, false);
  }
  moveCam(pos, look, dt, F, raw) {
    const o = this.orbit, fly = F.fly;
    if (!raw) { // the player's own rotate / tilt / zoom around the look point
    const v = pos.clone().sub(look);
    let r = v.length(), yaw = Math.atan2(v.z, v.x), pitch = Math.asin(Math.max(-1, Math.min(1, v.y / Math.max(1e-6, r))));
    r *= o.zoom; yaw += o.yaw; pitch = Math.max(0.03, Math.min(1.5, pitch + o.pitch));
    pos = new THREE.Vector3(look.x + r * Math.cos(pitch) * Math.cos(yaw), look.y + r * Math.sin(pitch), look.z + r * Math.cos(pitch) * Math.sin(yaw));
    }
    const gmin = this.groundAt(pos.x, pos.z) + 0.8; if (pos.y < gmin) pos.y = gmin;
    if (this.cameraReset) { this.camPos.copy(pos); this.camLook.copy(look); this.cameraReset = false; }
    const k = 1 - Math.exp(-dt * (fly && !fly.putt ? 5 : F.intro != null ? 2.5 : 3.2));
    this.camPos.lerp(pos, k); this.camLook.lerp(look, k);
    this.camera.position.copy(this.camPos); this.camera.lookAt(this.camLook);
  }

  drawTags(F) {
    const layer = this.tagLayer; if (!layer) return;
    const seen = new Set(), placed = [];
    const now = performance.now();
    const list = [...F.balls].sort((a, b) => (b.me ? 1 : 0) - (a.me ? 1 : 0));
    for (const b of list) {
      if (b.hidden || !b.name || b.noTag) continue;
      const o = this.world.balls.get(b.id); if (!o?.pos) continue;
      const p = this.project(o.pos.x, o.pos.y + o.r * 2 + 0.4, o.pos.z);
      const d = this.camera.position.distanceTo(o.pos);
      if (p.behind || p.x < -60 || p.x > this.w + 60 || p.y < -30 || p.y > this.h + 30 || (!b.me && d > 420)) continue;
      let el = this.tags.get(b.id);
      if (!el) { el = document.createElement('div'); el.className = 'tag3d'; layer.appendChild(el); this.tags.set(b.id, el); }
      const em = (F.emotes || []).filter((e) => (e.pid === b.id || b.pids?.includes(e.pid)) && now - e.at < 2600).pop();
      const label = (b.me ? 'YOU' : b.name) + (b.sub ? `  ${b.sub}` : '');
      const html = `${em ? `<span class="tag3d-emote">${em.emoji}</span>` : ''}<span class="tag3d-name">${label.replace(/[<>&]/g, '')}</span>`;
      if (el._h !== html) { el.innerHTML = html; el._h = html; }
      el.style.setProperty('--c', b.color);
      let y = p.y - 26;
      for (let k = 0; k < 6 && placed.some((q) => Math.abs(q.x - p.x) < 70 && Math.abs(q.y - y) < 18); k++) y -= 19;
      placed.push({ x: p.x, y });
      el.style.transform = `translate(${Math.round(p.x)}px, ${Math.round(y)}px) translate(-50%, 0)`;
      el.style.opacity = b.me ? 1 : 0.88;
      seen.add(b.id);
    }
    (this._marks || []).forEach((m, i) => {
      const id = 'mk' + i, p = this.project(m.x, this.groundAt(m.x, m.y) + 3.4 * Math.max(1, this.camera.position.distanceTo(new THREE.Vector3(m.x, 0, m.y)) / 40), m.y);
      if (p.behind) return;
      let el = this.tags.get(id);
      if (!el) { el = document.createElement('div'); el.className = 'tag3d'; layer.appendChild(el); this.tags.set(id, el); }
      const html = `<span class="tag3d-name">${(m.best ? '⭐ ' : '') + String(m.label).replace(/[<>&]/g, '')}</span>`;
      if (el._h !== html) { el.innerHTML = html; el._h = html; }
      el.style.setProperty('--c', m.best ? '#ffd32a' : '#ffffff');
      el.style.transform = `translate(${Math.round(p.x)}px, ${Math.round(p.y - 22)}px) translate(-50%, 0)`; el.style.opacity = 1;
      seen.add(id);
    });
    for (const [id, el] of this.tags) if (!seen.has(id)) { el.remove(); this.tags.delete(id); }
  }
  clearTags() { for (const el of this.tags.values()) el.remove(); this.tags.clear(); }

  // automatic optimisation: drop a level when the frame rate sags; flag devices that can't cope at Low
  fpsTick(dt) {
    const f = this.fps; f.t += dt; f.n++;
    if (f.t < 2) return;
    const fps = f.n / f.t; f.t = 0; f.n = 0; f.avg = fps;
    if (document.hidden) return;
    if (fps < 24) f.low++; else f.low = 0;
    if (f.low >= 2 && this.qPref === 'auto') {
      f.low = 0;
      const i = LEVELS.indexOf(this.q.id);
      if (i > 0) { this.q = QUALITY[LEVELS[i - 1]]; this.resize(); const hh = this.hole; this.hole = null; this.setHole(hh); f.onDrop?.(this.q); }
      else if (fps < 16) f.onWeak?.(fps);
    } else if (f.low >= 3 && this.q.id === 'low' && fps < 16) { f.low = 0; f.onWeak?.(fps); }
  }
  dispose() { this.disposeWorld(); this.clearTags(); this.gl.dispose(); }
}
