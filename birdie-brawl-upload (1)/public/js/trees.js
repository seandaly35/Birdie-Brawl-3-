// Birdie Brawl — realistic top-down trees, drawn once into small cached sprites (per species, size
// and zoom level) and then stamped onto the course, so hundreds of detailed trees stay cheap.
const TAU = Math.PI * 2;
function rnd(seed) { let a = seed >>> 0; return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// species palettes: [shadow, mid, light, highlight]
const LEAF = {
  oak: ['#24502a', '#33703a', '#4a8d45', '#7db45f'], elm: ['#2a5a2c', '#3b7a3c', '#55964a', '#8cc067'],
  pine: ['#1b3f27', '#285a35', '#3a7646', '#6a9e62'], fir: ['#163a2a', '#215239', '#2f6b48', '#5c9473'],
  cypress: ['#1c4230', '#29583e', '#3a7350', '#64987a'], jungle: ['#0f4a20', '#17642c', '#23803a', '#4fae58'],
  palm: ['#235f2a', '#2f7d35', '#46a048', '#86cc6a'],
};
const ALPINE = { pine: ['#173628', '#214a35', '#2f6345', '#5b8c6e'], fir: ['#12322a', '#1b4535', '#285d46', '#5f8f78'] };
const SPRITE_KINDS = new Set(['oak', 'elm', 'pine', 'fir', 'cypress', 'jungle', 'palm']);

function blob(g, x, y, r) { g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill(); }
function lit(g, x, y, r, c0, c1) { // a sphere-ish leaf mass lit from the upper left
  const gr = g.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r);
  gr.addColorStop(0, c1); gr.addColorStop(1, c0); g.fillStyle = gr; blob(g, x, y, r);
}

function paintBroadleaf(g, R, rng, P, dense) {
  g.globalAlpha = 0.95; g.fillStyle = P[0];
  for (let i = 0; i < 10; i++) { const a = rng() * TAU, d = rng() * R * 0.45; blob(g, Math.cos(a) * d, Math.sin(a) * d, R * (0.45 + rng() * 0.2)); }
  g.globalAlpha = 1;
  const n = dense ? 11 : 8;
  for (let i = 0; i < n; i++) { const a = (i / n) * TAU + rng() * 0.5, d = R * (0.25 + rng() * 0.38); lit(g, Math.cos(a) * d, Math.sin(a) * d, R * (0.3 + rng() * 0.16), P[0], P[2]); }
  lit(g, -R * 0.08, -R * 0.1, R * 0.38, P[1], P[3]);
  for (let i = 0; i < 26; i++) { const a = rng() * TAU, d = rng() * R * 0.8; const x = Math.cos(a) * d, y = Math.sin(a) * d; g.fillStyle = x + y < 0 ? 'rgba(220,255,180,0.18)' : 'rgba(0,25,0,0.22)'; blob(g, x, y, R * (0.04 + rng() * 0.05)); }
}
function paintPine(g, R, rng, P) { // loblolly-style: clumps of needle tufts
  g.fillStyle = P[0]; g.globalAlpha = 0.9;
  for (let i = 0; i < 7; i++) { const a = rng() * TAU, d = rng() * R * 0.4; blob(g, Math.cos(a) * d, Math.sin(a) * d, R * 0.55); }
  g.globalAlpha = 1;
  const tufts = 16;
  for (let i = 0; i < tufts; i++) {
    const a = rng() * TAU, d = Math.sqrt(rng()) * R * 0.72, cx = Math.cos(a) * d, cy = Math.sin(a) * d, tr = R * (0.18 + rng() * 0.12);
    lit(g, cx, cy, tr, P[0], P[1]);
    g.strokeStyle = cx + cy < 0 ? P[3] : P[2]; g.lineWidth = Math.max(0.6, R * 0.018);
    for (let k = 0; k < 9; k++) { const b = (k / 9) * TAU + rng() * 0.3; g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.cos(b) * tr * 1.15, cy + Math.sin(b) * tr * 1.15); g.stroke(); }
  }
}
function star(g, r1, r2, n, rot) { g.beginPath(); for (let i = 0; i < n * 2; i++) { const a = rot + (i / (n * 2)) * TAU, r = i % 2 ? r2 : r1; g.lineTo(Math.cos(a) * r, Math.sin(a) * r); } g.closePath(); }
function paintFir(g, R, rng, P, snow) {
  const layers = [[1, P[0], P[1]], [0.74, P[1], P[2]], [0.48, P[2], P[3]], [0.24, P[2], P[3]]];
  for (const [k, c0, c1] of layers) {
    const gr = g.createRadialGradient(-R * k * 0.3, -R * k * 0.3, 0, 0, 0, R * k); gr.addColorStop(0, c1); gr.addColorStop(1, c0);
    g.fillStyle = gr; star(g, R * k, R * k * 0.62, 11, rng() * TAU); g.fill();
  }
  if (snow) { g.fillStyle = 'rgba(255,255,255,0.8)'; star(g, R * 0.28, R * 0.15, 8, 0.3); g.fill(); for (let i = 0; i < 7; i++) { const a = rng() * TAU, d = R * (0.4 + rng() * 0.45); blob(g, Math.cos(a) * d, Math.sin(a) * d, R * 0.07); } }
}
function paintCypress(g, R, rng, P) {
  g.save(); g.rotate(0.35); g.scale(1, 0.72);
  lit(g, 0, 0, R, P[0], P[1]);
  for (let i = 0; i < 9; i++) { const a = rng() * TAU, d = rng() * R * 0.6; lit(g, Math.cos(a) * d, Math.sin(a) * d, R * (0.28 + rng() * 0.12), P[0], P[2]); }
  lit(g, -R * 0.15, -R * 0.15, R * 0.35, P[1], P[3]);
  g.restore();
}
function paintPalm(g, R, rng, P) {
  const n = 9;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU + rng() * 0.25, L = R * (0.85 + rng() * 0.15), w = R * 0.16;
    g.save(); g.rotate(a);
    const gr = g.createLinearGradient(0, 0, L, 0); gr.addColorStop(0, P[0]); gr.addColorStop(0.6, (a % TAU) > Math.PI ? P[3] : P[2]); gr.addColorStop(1, P[1]);
    g.fillStyle = gr;
    g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(L * 0.5, -w * 1.3, L, w * 0.4); g.quadraticCurveTo(L * 0.5, w * 0.9, 0, 0); g.fill();
    g.strokeStyle = 'rgba(30,60,20,0.55)'; g.lineWidth = Math.max(0.5, R * 0.02);
    g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(L * 0.5, -w * 0.25, L, w * 0.4); g.stroke(); // midrib
    g.strokeStyle = 'rgba(0,30,0,0.25)';
    for (let k = 1; k < 7; k++) { const x = (L * k) / 7; g.beginPath(); g.moveTo(x, -w * 0.15 + (w * 0.6 * k) / 14); g.lineTo(x + L * 0.05, w * 0.55); g.stroke(); }
    g.restore();
  }
  g.fillStyle = '#7a5532'; blob(g, 0, 0, R * 0.14);
  g.fillStyle = '#9a6a3a'; for (let i = 0; i < 3; i++) blob(g, Math.cos(i * 2.1) * R * 0.1, Math.sin(i * 2.1) * R * 0.1, R * 0.07);
}

const cache = new Map();
function sprite(kind, theme, R, pxPerYd, variant) {
  const bucket = Math.max(0.5, Math.pow(2, Math.round(Math.log2(pxPerYd) * 2) / 2)); // half-octave zoom buckets
  const rq = Math.round(R * 2) / 2;
  const key = `${kind}|${theme === 'mountain' || theme === 'alpine' ? 'a' : 'n'}|${variant}|${rq}|${bucket}`;
  let sp = cache.get(key);
  if (sp) return sp;
  const half = rq * 1.25, px = Math.max(8, Math.min(512, Math.ceil(half * 2 * bucket)));
  const c = document.createElement('canvas'); c.width = c.height = px;
  const g = c.getContext('2d'); g.translate(px / 2, px / 2); g.scale(px / (half * 2), px / (half * 2));
  const rng = rnd(variant * 7919 + rq * 131 + kind.length * 17);
  const P = ((theme === 'mountain' || theme === 'alpine') && ALPINE[kind]) || LEAF[kind];
  if (kind === 'pine') paintPine(g, rq, rng, P);
  else if (kind === 'fir') paintFir(g, rq, rng, P, theme === 'mountain' || theme === 'alpine');
  else if (kind === 'cypress') paintCypress(g, rq, rng, P);
  else if (kind === 'palm') paintPalm(g, rq, rng, P);
  else paintBroadleaf(g, rq, rng, P, kind === 'jungle');
  sp = { c, half };
  if (cache.size > 500) cache.delete(cache.keys().next().value);
  cache.set(key, sp);
  return sp;
}

// returns true when the tree was drawn (ctx is already translated to the tree's base)
export function drawTreeSprite(ctx, tr, lean, pxPerYd, theme) {
  if (!SPRITE_KINDS.has(tr.kind) || typeof document === 'undefined') return false;
  const variant = Math.abs(Math.floor(tr.x * 13.1 + tr.y * 7.7)) % 4;
  const sp = sprite(tr.kind, theme, tr.r, pxPerYd, variant);
  const k = tr.kind === 'palm' || tr.kind === 'pine' ? 0.7 : 0.45; // tall trees sway more at the top
  ctx.drawImage(sp.c, -sp.half + lean.x * k, -sp.half + lean.y * k, sp.half * 2, sp.half * 2);
  return true;
}

// a soft, blurred shadow disc (one cached gradient, scaled)
let shadowSprite = null;
export function softShadow(ctx, x, y, rx, ry, rot = 0, alpha = 0.3) {
  if (typeof document === 'undefined') return;
  if (!shadowSprite) {
    shadowSprite = document.createElement('canvas'); shadowSprite.width = shadowSprite.height = 64;
    const g = shadowSprite.getContext('2d'), gr = g.createRadialGradient(32, 32, 4, 32, 32, 32);
    gr.addColorStop(0, 'rgba(0,0,0,1)'); gr.addColorStop(0.55, 'rgba(0,0,0,0.75)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  }
  ctx.save(); ctx.globalAlpha = alpha; ctx.translate(x, y); if (rot) ctx.rotate(rot);
  ctx.drawImage(shadowSprite, -rx, -ry, rx * 2, ry * 2); ctx.restore();
}
