// Birdie Brawl — scenery & atmosphere (visual only: nothing here ever touches the ball).
//  • palettes, trees and landmarks for the scenic courses
//  • green reading: elevation shading, contour lines, slope arrows, high/low points
//  • the living sky: bird flocks, planes, helicopters, hot-air balloons, dolphins, whales, ducks, native wildlife, cloud shadows
// Sky events are scheduled from the hole clock, so everyone in the room sees the same flock or dolphins.
import { mulberry32, reliefHeight, reliefGrad, surfaceAt, windAt } from '/shared/physics.js';

const TAU = Math.PI * 2;
export const SCENIC_PALETTES = {
  coastal: { rough: '#79ab67', fairway: '#94d26c', green: '#a9e77f', fringe: '#98da74', tee: '#97dc70', sand: '#ecdcb0', pot: '#dcc68e', beach: '#efe0b6', water: '#2a9fd6', deep: '#135f97', rock: '#8f8a83', oob: '#5e8f55', void: '#123', bg: '#79ab67' },
  alpine: { rough: '#4f9a5a', fairway: '#79cf68', green: '#9be688', fringe: '#88da76', tee: '#86d870', sand: '#ece0b8', snow: '#f3f7ff', rock: '#8c8b88', water: '#8fdcf5', deep: '#4fb4e0', oob: '#3e7d48', void: '#2b2f3a', bg: '#4f9a5a' },
  jungle: { rough: '#2f7d3a', fairway: '#5fbf4e', green: '#86de6c', fringe: '#74d05e', tee: '#70d05a', sand: '#e9d79c', mud: '#7a5a38', water: '#2fa093', deep: '#1c7a70', rock: '#7d7a6c', oob: '#245f2c', void: '#123', bg: '#285f2f' },
  canyon: { rough: '#b9a35e', fairway: '#9fcd62', green: '#b9e57b', fringe: '#acd96f', tee: '#a6d86a', sand: '#f2d49b', pot: '#e9c482', waste: '#e2a86c', redrock: '#b9532f', rock: '#a0674a', water: '#36c0c0', deep: '#1e9a9a', oob: '#c88f5a', void: '#3a1d12', bg: '#e2a86c' },
  island: { rough: '#5cc45a', fairway: '#86e264', green: '#a9f07c', fringe: '#97e86f', tee: '#95e46c', sand: '#fbefc6', beach: '#fbe8b5', water: '#29c4e8', deep: '#0f86c9', rock: '#9a8a7a', oob: '#1aa6dc', void: '#123', bg: '#1aa6dc' },
  r_augusta: { rough: '#4c9a44', fairway: '#7fd35e', green: '#a6ec80', fringe: '#93df6c', tee: '#8edf66', sand: '#fbf8ef', straw: '#b3753d', water: '#3a8fb8', deep: '#2a6f95', rock: '#9a9a90', oob: '#2f6d2d', void: '#123', bg: '#2f6d2d' },
  r_pebble: { waste: '#a99a6c', rough: '#6ea35a', fairway: '#8fcc66', green: '#a8e07c', fringe: '#98d470', tee: '#97d86e', sand: '#efe2bd', pot: '#e0cd99', beach: '#e8dcbc', water: '#2a86c4', deep: '#145f92', rock: '#7d766c', road: '#8d8a84', oob: '#557f4c', void: '#123', bg: '#5c8f4e' },
  r_sawgrass: { rough: '#58a54a', fairway: '#82d45f', green: '#a3e77b', fringe: '#91db6b', tee: '#8edd66', sand: '#f7efd8', pot: '#eadcb5', waste: '#e8d9b0', straw: '#b0763f', water: '#2f8fa8', deep: '#1f6f86', rock: '#9a9a90', oob: '#3c7a3a', void: '#123', bg: '#3f8a3a' },
  r_standrews: { rough: '#8aa95e', fairway: '#a3c672', green: '#b5d884', fringe: '#a9cf79', tee: '#a6cc72', sand: '#e8d9a8', pot: '#dccb93', water: '#4f86a6', deep: '#2f5f7c', rock: '#8c8678', road: '#a39d90', beach: '#e3d6b0', oob: '#7d9858', void: '#123', bg: '#7d9858' },
  r_scottsdale: { rough: '#8fae5a', fairway: '#8fd662', green: '#ade77e', fringe: '#9cdc70', tee: '#98da6a', sand: '#f4e6c4', waste: '#d9bd8a', water: '#36a7c8', deep: '#1e7f9e', rock: '#a07a5a', oob: '#c9a679', void: '#3a1d12', bg: '#cfae7c' },
  r_torrey: { rough: '#6f9f52', fairway: '#8dcc62', green: '#a6e07a', fringe: '#96d46c', tee: '#94d46a', sand: '#efe0b8', native: '#a99a66', water: '#2a86c4', deep: '#145f92', rock: '#a08d72', oob: '#6d8a4f', void: '#123', bg: '#6d8a4f' },
  r_bethpage: { rough: '#4f9646', fairway: '#79cc5a', green: '#9ce47a', fringe: '#8bd86a', tee: '#88d864', sand: '#f6f0dc', native: '#b5ad6a', water: '#3a8fb8', deep: '#2a6f95', rock: '#999', oob: '#2f6d2d', void: '#123', bg: '#346f30' },
  r_pinehurst: { rough: '#7fa557', fairway: '#8fcd62', green: '#a8e07a', fringe: '#99d56e', tee: '#96d46a', sand: '#f1e6c6', native: '#d8c79a', straw: '#b0763f', water: '#3a8fb8', deep: '#2a6f95', rock: '#999', oob: '#5f7d3a', void: '#123', bg: '#c9b88a' },
  r_riviera: { rough: '#5f9c48', fairway: '#7fcc5a', green: '#9ee07a', fringe: '#8cd56b', tee: '#8ad566', sand: '#f3ead0', waste: '#c9b48a', water: '#3a8fb8', deep: '#2a6f95', rock: '#9a8f80', oob: '#3e6f33', void: '#123', bg: '#3e6f33' },
  r_quailhollow: { rough: '#4f9a44', fairway: '#7dd25c', green: '#a1e97c', fringe: '#8fde6c', tee: '#8bdc66', sand: '#fbf6ea', water: '#3389b4', deep: '#21678f', rock: '#999', oob: '#2f6d2d', void: '#123', bg: '#2f6d2d' },
  r_harbourtown: { rough: '#4f9443', fairway: '#7acb59', green: '#9fe37a', fringe: '#8bd66a', tee: '#88d664', sand: '#f4ebcf', beach: '#e8dcb5', road: '#7a5a38', water: '#3a8aa8', deep: '#1f6680', rock: '#8c8678', oob: '#2f6a2f', void: '#123', bg: '#2f6a2f' },
  r_tpcboston: { rough: '#58a04a', fairway: '#80d25f', green: '#a3e77b', fringe: '#91db6b', tee: '#8edb66', sand: '#f4ecd4', native: '#b8ad72', water: '#3a8fb8', deep: '#2a6f95', rock: '#999', oob: '#33702f', void: '#123', bg: '#33702f' },
  r_valhalla: { rough: '#55a04a', fairway: '#80d45f', green: '#a3e87c', fringe: '#91dc6c', tee: '#8edc66', sand: '#f6efd8', water: '#3a8fb8', deep: '#2a6f95', rock: '#a8a49a', oob: '#36722f', void: '#123', bg: '#36722f' },
  r_oakmont: { rough: '#4a8f40', deep: '#3f7d38', fairway: '#7fcc5c', green: '#a6e47f', fringe: '#93d96f', tee: '#8ed866', sand: '#f4ecd2', water: '#4a8aa8', rock: '#999', oob: '#3f7d38', void: '#123', bg: '#3f7d38' },
  r_wingedfoot: { rough: '#4c9442', deep: '#3e8038', fairway: '#7bcc5a', green: '#a2e47c', fringe: '#8fd86c', tee: '#8bd866', sand: '#f8f1dc', water: '#3a8fb8', rock: '#999', oob: '#2f6a2d', void: '#123', bg: '#2f6a2d' },
  r_congressional: { rough: '#4f9a46', fairway: '#7fd25d', green: '#a3e87c', fringe: '#91dc6c', tee: '#8edc66', sand: '#f8f2de', waste: '#c9b48a', water: '#3a8fb8', deep: '#2a6f95', rock: '#999', oob: '#2f6d2d', void: '#123', bg: '#2f6d2d' },
  championship: { deep: '#3e8a3b', rough: '#5aa84e', fairway: '#80d65f', green: '#a1ea7b', fringe: '#8fdd6d', tee: '#8ee067', sand: '#fbf4de', water: '#3aa0d8', rock: '#999', oob: '#2f6d2d', void: '#123', bg: '#3e8a3b' },
};
// surfaces added for the new courses, on the original palettes too (e.g. driving ranges)
export const EXTRA_SURF_COLORS = { pot: '#e3cf98', snow: '#f3f7ff', mud: '#7a5a38', deep: '#3e8a3b', redrock: '#b9532f', straw: '#b5793f', road: '#9a958b', native: '#c9b77a', oob: '#3c7a3a' };

function hash(str) { let h = 2166136261; for (const c of String(str)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; }
const ease = (x) => x * x * (3 - 2 * x);

// ---------------------------------------------------------------- trees
// Returns true if it drew the kind. (ctx is translated to the tree; lean = wind sway in yards)
export function drawSceneTree(ctx, tr, t, lean) {
  const r = tr.r, k = tr.kind;
  const lx = lean.x, ly = lean.y;
  if (k === 'gorse') { // low, spiky gorse bushes with yellow flowers
    ctx.fillStyle = 'rgba(0,0,0,0.18)'; ctx.beginPath(); ctx.ellipse(lx * 0.3 + r * 0.2, ly * 0.3 + r * 0.25, r * 1.05, r * 0.7, 0, 0, TAU); ctx.fill();
    for (const [c, ox, oy, sc] of [['#3c5b2a', 0, 0, 1], ['#4b6e31', -r * 0.35, -r * 0.2, 0.7], ['#56793a', r * 0.3, -r * 0.25, 0.6]]) { ctx.fillStyle = c; ctx.beginPath(); ctx.arc(ox + lx * 0.1, oy + ly * 0.1, r * sc, 0, TAU); ctx.fill(); }
    ctx.fillStyle = '#f2d43a'; const hh = hash(`${tr.x},${tr.y}`);
    for (let i = 0; i < 7; i++) { const a = ((hh >> i) & 15) / 15 * TAU, d = r * (0.2 + ((hh >> (i + 4)) & 7) / 10); ctx.beginPath(); ctx.arc(Math.cos(a) * d, Math.sin(a) * d - r * 0.1, r * 0.12, 0, TAU); ctx.fill(); }
    return true;
  }
  if (k === 'cypress') {
    ctx.fillStyle = '#5b3b22'; ctx.beginPath(); ctx.arc(0, 0, r * 0.2, 0, TAU); ctx.fill();
    // windswept: canopy blown downwind
    for (const [c, sc, o] of [['#1f5a3a', 1, 0], ['#2c7348', 0.75, 0.25], ['#3f8c5a', 0.45, 0.45]]) {
      ctx.fillStyle = c; ctx.beginPath(); ctx.ellipse(lx * (1 + o) + r * 0.25, ly * (1 + o) - r * 0.05, r * sc * 1.2, r * sc * 0.75, 0.3, 0, TAU); ctx.fill();
    }
    return true;
  }
  if (k === 'fir') {
    const layers = [['#174d33', 1], ['#21663f', 0.74], ['#2f7f4c', 0.48]];
    for (const [c, sc] of layers) { ctx.fillStyle = c; star(ctx, lx * (1 - sc), ly * (1 - sc), r * sc, r * sc * 0.62, 10); ctx.fill(); }
    ctx.fillStyle = 'rgba(255,255,255,0.85)'; star(ctx, lx * 0.6, ly * 0.6, r * 0.3, r * 0.16, 8); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.55)'; for (let i = 0; i < 5; i++) { const a = i * 1.3 + tr.x; ctx.beginPath(); ctx.arc(Math.cos(a) * r * 0.7 + lx * 0.2, Math.sin(a) * r * 0.7, r * 0.12, 0, TAU); ctx.fill(); }
    return true;
  }
  if (k === 'jungle' || k === 'banana') {
    if (k === 'jungle') {
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * TAU + tr.y, d = r * 0.45;
        ctx.fillStyle = ['#145c27', '#1d7232', '#27863b', '#1a6a2e'][i % 4];
        ctx.beginPath(); ctx.arc(Math.cos(a) * d + lx * 0.6, Math.sin(a) * d + ly * 0.6, r * 0.62, 0, TAU); ctx.fill();
      }
      ctx.fillStyle = '#2f9a44'; ctx.beginPath(); ctx.arc(lx, ly, r * 0.55, 0, TAU); ctx.fill();
      // hanging vines & flowers
      ctx.strokeStyle = 'rgba(30,90,40,0.8)'; ctx.lineWidth = r * 0.06;
      for (let i = 0; i < 3; i++) { const a = i * 2.1 + tr.x; ctx.beginPath(); ctx.moveTo(Math.cos(a) * r * 0.8, Math.sin(a) * r * 0.8); ctx.quadraticCurveTo(Math.cos(a) * r * 1.05 + lx, Math.sin(a) * r * 1.05 + r * 0.3, Math.cos(a) * r * 1.1 + lx, Math.sin(a) * r + r * 0.6); ctx.stroke(); }
      if ((tr.x * 7) % 3 < 1) { ctx.fillStyle = '#ff4fa3'; ctx.beginPath(); ctx.arc(r * 0.3, -r * 0.3, r * 0.1, 0, TAU); ctx.fill(); }
      if (tr.monkey) drawMonkey(ctx, r * 0.35 + lx, -r * 0.2, r * 0.32, t + tr.x);
    } else {
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * TAU + tr.x + Math.sin(t * 1.5 + i) * 0.05;
        ctx.save(); ctx.rotate(a); ctx.fillStyle = i % 2 ? '#3fae4a' : '#58c45a';
        ctx.beginPath(); ctx.ellipse(r * 0.6 + lx * 0.3, 0, r * 0.65, r * 0.22, 0, 0, TAU); ctx.fill();
        ctx.strokeStyle = 'rgba(0,60,0,0.35)'; ctx.lineWidth = r * 0.04; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(r * 1.2, 0); ctx.stroke();
        ctx.restore();
      }
    }
    return true;
  }
  if (k === 'saguaro') {
    ctx.fillStyle = '#3a8f4f'; ctx.beginPath(); ctx.ellipse(0, 0, r * 0.55, r * 0.55, 0, 0, TAU); ctx.fill();
    ctx.strokeStyle = '#3a8f4f'; ctx.lineWidth = r * 0.55; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-r * 0.2, 0); ctx.lineTo(-r * 1.1, 0); ctx.lineTo(-r * 1.1, -r * 0.9); ctx.moveTo(r * 0.2, 0); ctx.lineTo(r * 1.0, r * 0.1); ctx.lineTo(r * 1.0, -r * 0.6); ctx.stroke();
    ctx.lineCap = 'butt';
    ctx.strokeStyle = 'rgba(255,255,255,0.25)'; ctx.lineWidth = r * 0.08; ctx.beginPath(); ctx.arc(0, 0, r * 0.35, 0, TAU); ctx.stroke();
    return true;
  }
  if (k === 'hoodoo') {
    ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.beginPath(); ctx.ellipse(r * 1.6, r * 0.9, r * 1.1, r * 0.7, 0.4, 0, TAU); ctx.fill();
    for (let i = 0; i < 4; i++) { ctx.fillStyle = ['#a8492a', '#c4643b', '#b65735', '#d9845a'][i]; ctx.beginPath(); ctx.ellipse(-i * r * 0.18, -i * r * 0.35, r * (1 - i * 0.12), r * (0.8 - i * 0.1), 0, 0, TAU); ctx.fill(); }
    ctx.fillStyle = '#6e2f1a'; ctx.beginPath(); ctx.ellipse(-r * 0.6, -r * 1.25, r * 0.85, r * 0.45, 0, 0, TAU); ctx.fill();
    return true;
  }
  if (k === 'willow') { // weeping willow: drooping fronds that sway in the wind
    ctx.fillStyle = '#4f7a2c'; ctx.beginPath(); ctx.arc(lx * 0.4, ly * 0.4, r * 0.95, 0, TAU); ctx.fill();
    ctx.strokeStyle = '#7fb24a'; ctx.lineWidth = r * 0.09; ctx.lineCap = 'round';
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * TAU + tr.x, sw = Math.sin(t * 1.8 + i) * 0.12;
      ctx.beginPath(); ctx.moveTo(Math.cos(a) * r * 0.2, Math.sin(a) * r * 0.2);
      ctx.quadraticCurveTo(Math.cos(a) * r * 0.8 + lx, Math.sin(a) * r * 0.8 + ly, Math.cos(a + sw) * r * 1.15 + lx * 1.3, Math.sin(a + sw) * r * 1.15 + ly * 1.3);
      ctx.stroke();
    }
    ctx.lineCap = 'butt';
    ctx.fillStyle = 'rgba(200,240,140,0.35)'; ctx.beginPath(); ctx.arc(lx * 0.5 - r * 0.2, ly * 0.5 - r * 0.2, r * 0.4, 0, TAU); ctx.fill();
    return true;
  }
  if (k === 'oak' || k === 'elm') {
    const cols = k === 'oak' ? ['#245f2a', '#2f7535', '#3b8a40', '#4a9c4b'] : ['#2d6a3a', '#357a44', '#43904f', '#56a35c'];
    for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU + tr.x; ctx.fillStyle = cols[i % 4]; ctx.beginPath(); ctx.arc(Math.cos(a) * r * 0.42 + lx * 0.5, Math.sin(a) * r * 0.42 + ly * 0.5, r * 0.6, 0, TAU); ctx.fill(); }
    ctx.fillStyle = cols[3]; ctx.beginPath(); ctx.arc(lx - r * 0.15, ly - r * 0.15, r * 0.5, 0, TAU); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,220,0.18)'; ctx.beginPath(); ctx.arc(lx - r * 0.3, ly - r * 0.3, r * 0.3, 0, TAU); ctx.fill();
    return true;
  }
  return false;
}
function star(ctx, x, y, R, r, n) { ctx.beginPath(); for (let i = 0; i < n * 2; i++) { const a = (i / (n * 2)) * TAU; const rr = i % 2 ? r : R; ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); } ctx.closePath(); }
function drawMonkey(ctx, x, y, s, t) {
  const sw = Math.sin(t * 2) * 0.3;
  ctx.save(); ctx.translate(x, y);
  ctx.strokeStyle = '#6b4226'; ctx.lineWidth = s * 0.25; ctx.beginPath(); ctx.moveTo(0, s * 0.4); ctx.quadraticCurveTo(s * 0.8 * Math.cos(sw), s * 1.2, s * 0.4, s * 1.8); ctx.stroke();
  ctx.fillStyle = '#7a4a2a'; ctx.beginPath(); ctx.arc(0, 0, s * 0.6, 0, TAU); ctx.fill();
  ctx.fillStyle = '#e8c39a'; ctx.beginPath(); ctx.arc(0, -s * 0.1, s * 0.35, 0, TAU); ctx.fill();
  ctx.fillStyle = '#111'; ctx.fillRect(-s * 0.18, -s * 0.2, s * 0.1, s * 0.1); ctx.fillRect(s * 0.08, -s * 0.2, s * 0.1, s * 0.1);
  ctx.restore();
}

// ---------------------------------------------------------------- landmarks
export function drawLandmark(ctx, it, t, scale) {
  ctx.save(); ctx.translate(it.x, it.y);
  const k = it.kind;
  if (k === 'lighthouse') {
    ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.beginPath(); ctx.ellipse(6, 3, 7, 3, 0.3, 0, TAU); ctx.fill();
    ctx.fillStyle = '#e9e9e9'; ctx.beginPath(); ctx.moveTo(-3, 0); ctx.lineTo(-2, -16); ctx.lineTo(2, -16); ctx.lineTo(3, 0); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#e23b3b'; for (const y of [-4, -10]) { ctx.beginPath(); ctx.moveTo(-2.8, y); ctx.lineTo(-2.4, y - 3); ctx.lineTo(2.4, y - 3); ctx.lineTo(2.8, y); ctx.fill(); }
    ctx.fillStyle = '#333'; ctx.fillRect(-2.4, -19, 4.8, 3);
    ctx.fillStyle = '#ffe680'; ctx.fillRect(-1.6, -18.6, 3.2, 2.2);
    // rotating beam
    const a = t * 1.4;
    const g = ctx.createRadialGradient(0, -17.5, 0, 0, -17.5, 60);
    g.addColorStop(0, 'rgba(255,240,150,0.5)'); g.addColorStop(1, 'rgba(255,240,150,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(0, -17.5); ctx.arc(0, -17.5, 60, a - 0.15, a + 0.15); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#e23b3b'; ctx.beginPath(); ctx.moveTo(-3, -19); ctx.lineTo(0, -22); ctx.lineTo(3, -19); ctx.fill();
  } else if (k === 'waterfall') {
    const w = it.w || 14, hgt = it.h || 24;
    // rock face
    ctx.fillStyle = '#4b5a4a'; ctx.beginPath(); ctx.moveTo(-w * 0.9, 0); ctx.lineTo(-w * 0.75, -hgt); ctx.lineTo(w * 0.75, -hgt); ctx.lineTo(w * 0.9, 0); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#2f6b37'; ctx.beginPath(); ctx.ellipse(0, -hgt, w * 0.95, 4, 0, 0, TAU); ctx.fill();
    // falling water (animated streaks)
    const g = ctx.createLinearGradient(0, -hgt, 0, 0); g.addColorStop(0, '#bff3ff'); g.addColorStop(1, '#5fd0ee');
    ctx.fillStyle = g; ctx.fillRect(-w * 0.4, -hgt, w * 0.8, hgt);
    ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = 0.6;
    for (let i = 0; i < 9; i++) { const x = -w * 0.36 + (i / 8) * w * 0.72, off = ((t * 22 + i * 7) % hgt); ctx.beginPath(); ctx.moveTo(x, -hgt + off); ctx.lineTo(x, Math.min(0, -hgt + off + 5)); ctx.stroke(); }
    // mist
    for (let i = 0; i < 6; i++) { const a = t * 0.8 + i; ctx.fillStyle = 'rgba(255,255,255,0.35)'; ctx.beginPath(); ctx.arc(Math.sin(a) * w * 0.5, Math.cos(a * 1.3) * 2, 2.5 + (i % 3), 0, TAU); ctx.fill(); }
  } else if (k === 'chalet') {
    ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(-6, -2, 14, 8);
    ctx.fillStyle = '#8a5a34'; ctx.fillRect(-7, -6, 14, 9);
    ctx.fillStyle = '#f4f8ff'; ctx.beginPath(); ctx.moveTo(-9, -6); ctx.lineTo(0, -13); ctx.lineTo(9, -6); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#ffd98a'; ctx.fillRect(-4.5, -3.5, 2.5, 2.5); ctx.fillRect(2, -3.5, 2.5, 2.5);
    ctx.fillStyle = 'rgba(220,220,220,0.6)'; ctx.beginPath(); ctx.arc(5 + Math.sin(t) * 0.5, -15 - (t * 2) % 5, 1.2, 0, TAU); ctx.fill();
  } else if (k === 'ruins' || k === 'idol') {
    ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.beginPath(); ctx.ellipse(3, 2, 8, 3, 0, 0, TAU); ctx.fill();
    if (k === 'ruins') {
      for (const [x, y, w, h] of [[-7, -3, 5, 4], [-2, -6, 5, 7], [3, -2, 5, 3], [-1, -10, 3, 4]]) { ctx.fillStyle = '#8b8a7a'; ctx.fillRect(x, y, w, h); ctx.strokeStyle = 'rgba(0,0,0,0.3)'; ctx.lineWidth = 0.3; ctx.strokeRect(x, y, w, h); }
      ctx.fillStyle = '#3f8a3a'; ctx.beginPath(); ctx.arc(-4, -3, 1.6, 0, TAU); ctx.arc(2, -6, 1.4, 0, TAU); ctx.fill();
    } else {
      ctx.fillStyle = '#9a9682'; ctx.fillRect(-3, -9, 6, 9); ctx.beginPath(); ctx.arc(0, -10, 3.4, 0, TAU); ctx.fill();
      ctx.fillStyle = '#4b4a40'; ctx.fillRect(-2, -11, 1.3, 1.3); ctx.fillRect(0.7, -11, 1.3, 1.3); ctx.fillRect(-1.5, -8.5, 3, 0.7);
    }
  } else if (k === 'tiki') {
    ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.beginPath(); ctx.ellipse(2, 2, 7, 3, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = '#8a5a2b'; ctx.fillRect(-5, -5, 10, 6);
    ctx.fillStyle = '#d9b26a'; ctx.beginPath(); ctx.moveTo(-8, -4); ctx.lineTo(0, -11); ctx.lineTo(8, -4); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(120,80,30,0.6)'; ctx.lineWidth = 0.4; for (let i = -6; i <= 6; i += 2) { ctx.beginPath(); ctx.moveTo(i, -4); ctx.lineTo(i * 0.2, -10); ctx.stroke(); }
    ctx.fillStyle = Math.sin(t * 9) > 0 ? '#ffb347' : '#ff7b2e'; ctx.beginPath(); ctx.arc(7, -2, 0.9, 0, TAU); ctx.fill();
  } else if (k === 'grandstand') {
    ctx.rotate(it.rot || 0);
    ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(-16, -3, 34, 12);
    ctx.fillStyle = '#e8e8e8'; ctx.fillRect(-17, -6, 34, 12);
    const cols = ['#ff4757', '#1e90ff', '#ffd32a', '#2ed573', '#ffffff', '#a55eea', '#ff9f43'];
    for (let r = 0; r < 4; r++) for (let c = 0; c < 16; c++) {
      const bob = Math.sin(t * 5 + c * 1.7 + r) > 0.92 ? -0.6 : 0;
      ctx.fillStyle = cols[(c * 3 + r * 5) % cols.length]; ctx.beginPath(); ctx.arc(-15.5 + c * 2.05, -4.6 + r * 2.9 + bob, 0.75, 0, TAU); ctx.fill();
    }
    ctx.fillStyle = '#1b4d2e'; ctx.fillRect(-17, -8, 34, 2);
  } else if (k === 'clubhouse') {
    ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(-20, -4, 44, 18);
    ctx.fillStyle = '#f3efe3'; ctx.fillRect(-22, -8, 44, 16);
    ctx.fillStyle = '#2f5d3a'; ctx.beginPath(); ctx.moveTo(-25, -8); ctx.lineTo(-18, -16); ctx.lineTo(18, -16); ctx.lineTo(25, -8); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#6aa7d8'; for (let i = 0; i < 8; i++) ctx.fillRect(-19 + i * 5, -4, 3, 4);
    ctx.fillStyle = '#ffd32a'; ctx.fillRect(-1, -24, 0.6, 8); ctx.beginPath(); ctx.moveTo(-0.4, -24); ctx.lineTo(4 + Math.sin(t * 4) * 0.5, -22.5); ctx.lineTo(-0.4, -21); ctx.fill();
  } else if (k === 'bridge' || k === 'stonebridge') { // small stone footbridge across a creek or burn
    ctx.rotate((it.rot || 0) + Math.PI / 2);
    const L = it.len || (k === 'stonebridge' ? 12 : 10), W = k === 'stonebridge' ? 4 : 3;
    ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.beginPath(); ctx.ellipse(1, 1.2, L / 2 + 1, W / 2 + 0.8, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = k === 'stonebridge' ? '#9b927f' : '#b9b2a2'; ctx.beginPath(); ctx.moveTo(-L / 2, -W / 2); ctx.quadraticCurveTo(0, -W / 2 - 1.2, L / 2, -W / 2); ctx.lineTo(L / 2, W / 2); ctx.quadraticCurveTo(0, W / 2 - 1.2, -L / 2, W / 2); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(60,50,40,0.55)'; ctx.lineWidth = 0.3; for (let i = -L / 2 + 1.5; i < L / 2; i += 1.6) { ctx.beginPath(); ctx.moveTo(i, -W / 2 - 0.3); ctx.lineTo(i, W / 2 - 0.3); ctx.stroke(); }
    ctx.fillStyle = '#7c7464'; ctx.fillRect(-L / 2, -W / 2 - 0.5, L, 0.5); ctx.fillRect(-L / 2, W / 2 - 0.2, L, 0.5);
  } else if (k === 'azaleas') { // flowering shrubs (pink, magenta, white)
    const n = it.n || 8, hh = hash(`${it.x},${it.y}`), cols = ['#ff6fae', '#e0368b', '#ffd1e6', '#ff8fc4', '#f7f7f7'];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU + ((hh >> (i % 20)) & 7) * 0.1, d = 4 + ((hh >> ((i * 3) % 24)) & 7) * 1.3, x = Math.cos(a) * d * 1.6, y = Math.sin(a) * d * 0.7;
      ctx.fillStyle = '#2f6b2f'; ctx.beginPath(); ctx.arc(x, y, 2.4, 0, TAU); ctx.fill();
      ctx.fillStyle = cols[i % cols.length]; ctx.beginPath(); ctx.arc(x - 0.4, y - 0.5, 1.9, 0, TAU); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.35)'; ctx.beginPath(); ctx.arc(x - 0.9, y - 1, 0.6, 0, TAU); ctx.fill();
    }
  } else if (k === 'hotel') { // large hotel block with sheds along the boundary
    ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(-18, -6, 40, 22);
    ctx.fillStyle = '#d8cdb8'; ctx.fillRect(-20, -10, 40, 22);
    ctx.fillStyle = '#5d6870'; ctx.fillRect(-21, -13, 42, 4);
    ctx.fillStyle = '#89b4d4'; for (let r = 0; r < 3; r++) for (let c = 0; c < 9; c++) ctx.fillRect(-18 + c * 4.2, -7 + r * 5.5, 2.4, 3);
    ctx.fillStyle = '#4a3f35'; ctx.fillRect(-24, 14, 16, 5); ctx.fillStyle = '#6b5c4b'; ctx.fillRect(-24, 14, 16, 1.2);
  } else if (k === 'stake') { // white out-of-bounds stake
    ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(0.2, 0.1, 0.9, 0.4);
    ctx.fillStyle = '#fafafa'; ctx.fillRect(-0.25, -2.4, 0.5, 2.4);
    ctx.fillStyle = '#222'; ctx.fillRect(-0.25, -2.4, 0.5, 0.35);
  } else if (k === 'flag') { // the partner hole's flag on a double green
    ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.beginPath(); ctx.ellipse(1.2, 0.3, 1.6, 0.5, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = '#f5f5f5'; ctx.fillRect(-0.12, -7, 0.24, 7);
    const wv = Math.sin(t * 5) * 0.3;
    ctx.fillStyle = it.color || '#d33'; ctx.beginPath(); ctx.moveTo(0.1, -7); ctx.lineTo(2.6, -6.2 + wv); ctx.lineTo(0.1, -5.2); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.3)'; ctx.lineWidth = 0.1; ctx.stroke();
  } else if (k === 'leaderboard') {
    ctx.fillStyle = '#1b4d2e'; ctx.fillRect(-10, -10, 20, 11);
    ctx.fillStyle = '#fff'; ctx.font = 'bold 2.2px system-ui'; ctx.textAlign = 'center'; ctx.fillText('LEADERS', 0, -7.6);
    ctx.fillStyle = '#ff4757'; for (let i = 0; i < 3; i++) ctx.fillRect(-8, -6 + i * 2.2, 16 * (0.9 - i * 0.18), 1.4);
    ctx.fillStyle = '#6b4a2b'; ctx.fillRect(-9, 1, 1.2, 3); ctx.fillRect(7.8, 1, 1.2, 3);
  }
  ctx.restore();
}

// ---------------------------------------------------------------- backdrops (world space, outside play)
export function drawBackdrop(ctx, h, v, t) {
  const th = h.theme;
  if (th === 'alpine') {
    // snow-capped peaks beyond the top of the hole
    const base = -18;
    for (const [col, k, amp, off] of [['#7f93b0', 0.6, 120, 0], ['#5d7393', 1, 85, 40]]) {
      ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(v.x0, base);
      for (let x = v.x0; x <= v.x1 + 40; x += 40) { const y = base - amp * (0.55 + 0.45 * Math.abs(Math.sin((x + off) / (70 * k) + 1.3))); ctx.lineTo(x, y); }
      ctx.lineTo(v.x1 + 40, base); ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.92)';
      for (let x = v.x0 - 40; x <= v.x1 + 40; x += 40) { const y = base - amp * (0.55 + 0.45 * Math.abs(Math.sin((x + off) / (70 * k) + 1.3))); ctx.beginPath(); ctx.moveTo(x - 9, y + 14); ctx.lineTo(x, y); ctx.lineTo(x + 9, y + 14); ctx.closePath(); ctx.fill(); }
    }
    ctx.fillStyle = 'rgba(255,255,255,0.4)'; ctx.fillRect(v.x0, base - 4, v.x1 - v.x0, 6);
  } else if (th === 'canyon') {
    // layered canyon walls on both sides
    for (const side of [-1, 1]) {
      const x0 = side < 0 ? -10 : h.w + 10;
      for (let i = 0; i < 4; i++) {
        ctx.fillStyle = ['#8e3b20', '#a84d2b', '#c2673d', '#d98a5c'][i];
        ctx.beginPath(); ctx.moveTo(x0 + side * (60 + i * 8), v.y0 - 40);
        for (let y = v.y0 - 40; y <= v.y1 + 40; y += 30) ctx.lineTo(x0 + side * (i * 12 + 6 * Math.sin(y / 37 + i)), y);
        ctx.lineTo(x0 + side * (60 + i * 8), v.y1 + 40); ctx.closePath(); ctx.fill();
      }
    }
  } else if (th === 'jungle') {
    ctx.fillStyle = '#1d4f24';
    for (const side of [-1, 1]) { const x0 = side < 0 ? -4 : h.w + 4; for (let y = v.y0 - 20; y < v.y1 + 20; y += 12) { ctx.beginPath(); ctx.arc(x0 + side * 10 + Math.sin(y) * 4, y, 14, 0, TAU); ctx.fill(); } }
  } else if (th === 'championship') {
    // gallery ropes along the closing stretch
    ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 0.4; ctx.setLineDash([2, 2]);
    ctx.strokeRect(2, 2, h.w - 4, h.h - 4); ctx.setLineDash([]);
  }
}

// ---------------------------------------------------------------- green reading
// Builds (once per hole) an overlay with elevation shading + contour lines, plus arrows, highs & lows.
export class GreenReader {
  constructor() { this.cache = null; }
  build(h) {
    const R = h.relief; if (!R) { this.cache = null; return; }
    const pad = Math.max(R.rx, R.ry) + 6;
    const x0 = R.x - pad, y0 = R.y - pad, size = pad * 2, step = 0.5, n = Math.ceil(size / step) + 1;
    const H = new Float32Array(n * n); let lo = Infinity, hi = -Infinity;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const v = reliefHeight(R, x0 + i * step, y0 + j * step);
      H[j * n + i] = v === null ? NaN : v;
      if (v !== null) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
    }
    const span = Math.max(0.01, hi - lo);
    const PX = 8, W = Math.round(size * PX);
    const cv = document.createElement('canvas'); cv.width = cv.height = W;
    const g = cv.getContext('2d');
    // elevation shading + hillshade
    const img = g.createImageData(n, n);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const v = H[j * n + i], o = (j * n + i) * 4; if (Number.isNaN(v)) { img.data[o + 3] = 0; continue; }
      const q = (v - lo) / span;
      const gr = reliefGrad(R, x0 + i * step, y0 + j * step), shadeL = Math.max(-1, Math.min(1, (gr.gx + gr.gy) * 0.35)); // light from top-left
      const light = q * 0.75 - shadeL * 0.6;
      if (light >= 0) { img.data[o] = 255; img.data[o + 1] = 255; img.data[o + 2] = 200; img.data[o + 3] = Math.min(150, light * 140); }
      else { img.data[o] = 0; img.data[o + 1] = 45; img.data[o + 2] = 15; img.data[o + 3] = Math.min(160, -light * 170); }
    }
    const tmp = document.createElement('canvas'); tmp.width = tmp.height = n; tmp.getContext('2d').putImageData(img, 0, 0);
    g.imageSmoothingEnabled = true; g.globalAlpha = 0.9; g.drawImage(tmp, 0, 0, W, W); g.globalAlpha = 1;
    // contour lines (marching squares)
    const levels = 9, dh = span / levels;
    g.lineCap = 'round';
    for (let L = 1; L < levels; L++) {
      const lev = lo + L * dh;
      g.beginPath();
      for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) {
        const a = H[j * n + i], b = H[j * n + i + 1], c = H[(j + 1) * n + i + 1], d = H[(j + 1) * n + i];
        if ([a, b, c, d].some(Number.isNaN)) continue;
        const pts = [];
        const edge = (va, vb, xa, ya, xb, yb) => { if ((va - lev) * (vb - lev) < 0) { const f = (lev - va) / (vb - va); pts.push([(xa + (xb - xa) * f) * step * PX, (ya + (yb - ya) * f) * step * PX]); } };
        edge(a, b, i, j, i + 1, j); edge(b, c, i + 1, j, i + 1, j + 1); edge(c, d, i + 1, j + 1, i, j + 1); edge(d, a, i, j + 1, i, j);
        if (pts.length >= 2) { g.moveTo(pts[0][0], pts[0][1]); g.lineTo(pts[1][0], pts[1][1]); if (pts.length === 4) { g.moveTo(pts[2][0], pts[2][1]); g.lineTo(pts[3][0], pts[3][1]); } }
      }
      g.strokeStyle = 'rgba(0,40,10,0.35)'; g.lineWidth = L % 3 === 0 ? 3.2 : 2.4; g.stroke(); // dark halo so lines read on light grass
      g.strokeStyle = L % 3 === 0 ? 'rgba(255,255,255,0.85)' : 'rgba(255,255,255,0.6)'; g.lineWidth = L % 3 === 0 ? 1.6 : 1.1; g.stroke();
    }
    // high & low points on the putting surface
    const marks = [];
    const at = (i, j) => H[j * n + i];
    for (let j = 4; j < n - 4; j += 2) for (let i = 4; i < n - 4; i += 2) {
      const v = at(i, j); if (Number.isNaN(v)) continue;
      const x = x0 + i * step, y = y0 + j * step;
      if (!this.onGreen(h, x, y)) continue;
      let isMax = true, isMin = true;
      for (let dj = -4; dj <= 4; dj += 2) for (let di = -4; di <= 4; di += 2) { if (!di && !dj) continue; const w = at(i + di, j + dj); if (Number.isNaN(w)) continue; if (w >= v) isMax = false; if (w <= v) isMin = false; }
      if (isMax && v - lo > span * 0.25) marks.push({ x, y, k: 'high' });
      if (isMin && hi - v > span * 0.25) marks.push({ x, y, k: 'low' });
    }
    this.cache = { id: h.id, x0, y0, size, cv, marks: marks.slice(0, 6), lo, hi };
  }
  onGreen(h, x, y) { const s = surfaceAt(h, x, y); return s === 'green' || s === 'turf' || s === 'ice'; }
  // subtle always-on shading; full read (arrows, highs/lows) when `full`
  draw(ctx, h, t, camS, full) {
    if (!h.relief) return;
    if (!this.cache || this.cache.id !== h.id) this.build(h);
    const c = this.cache; if (!c) return;
    ctx.save();
    ctx.beginPath();
    for (const s of h.shapes) if (s.green || s.s === 'fringe') { ctx.ellipse(s.x, s.y, s.rx, s.ry, s.rot || 0, 0, TAU); }
    ctx.clip();
    ctx.globalAlpha = full ? 1 : 0.7;
    ctx.drawImage(c.cv, c.x0, c.y0, c.size, c.size);
    ctx.globalAlpha = 1;
    if (full || camS > 9) {
      const R = h.relief, pad = Math.max(R.rx, R.ry) + 4, st = full ? 2.2 : 3;
      const off = (t * 0.7) % 1;
      for (let y = R.y - pad; y <= R.y + pad; y += st) for (let x = R.x - pad; x <= R.x + pad; x += st) {
        if (!this.onGreen(h, x, y)) continue;
        const g = reliefGrad(R, x, y), sx = -g.gx, sy = -g.gy, m = Math.hypot(sx, sy);
        if (m < 0.3) { ctx.fillStyle = 'rgba(255,255,255,0.35)'; ctx.beginPath(); ctx.arc(x, y, 0.18, 0, TAU); ctx.fill(); continue; } // flat
        const ux = sx / m, uy = sy / m, L = Math.min(1.1, 0.35 + m * 0.28);
        const cx = x + ux * (off - 0.5) * st * 0.5, cy = y + uy * (off - 0.5) * st * 0.5;
        ctx.beginPath();
        ctx.moveTo(cx - ux * L - uy * L * 0.45, cy - uy * L + ux * L * 0.45); ctx.lineTo(cx, cy); ctx.lineTo(cx - ux * L + uy * L * 0.45, cy - uy * L - ux * L * 0.45);
        ctx.strokeStyle = 'rgba(0,35,10,0.45)'; ctx.lineWidth = full ? 0.42 : 0.3; ctx.stroke();
        ctx.strokeStyle = m > 2.2 ? '#ff5a5a' : m > 1.3 ? '#ffd63c' : '#ffffff';
        ctx.lineWidth = full ? 0.22 : 0.16; ctx.stroke();
      }
    }
    ctx.restore();
    if (full) {
      ctx.font = 'bold 1.6px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.lineWidth = 0.35; ctx.strokeStyle = 'rgba(0,30,10,0.75)';
      for (const m of c.marks) {
        const txt = m.k === 'high' ? '▲ HIGH' : '▼ LOW';
        ctx.strokeText(txt, m.x, m.y + 0.5);
        ctx.fillStyle = m.k === 'high' ? '#fff1b8' : '#9fe0ff';
        ctx.fillText(txt, m.x, m.y + 0.5);
      }
    }
  }
}

// ---------------------------------------------------------------- the living sky
const THEME_SKY = {
  tropical: { birds: 'gull', water: true, balloon: 0, plane: 1 },
  desert: { birds: 'crow', eagle: true, balloon: 1, plane: 1 },
  mountain: { birds: 'crow', eagle: true, heli: true, plane: 1 },
  city: { birds: 'pigeon', heli: true, plane: 2 },
  fantasy: { birds: 'goose', water: 'ducks', balloon: 1, plane: 1 },
  coastal: { birds: 'gull', water: true, whale: true, heli: true, plane: 1 },
  alpine: { birds: 'crow', eagle: true, heli: true, balloon: 1, plane: 1 },
  jungle: { birds: 'parrot', heli: true, plane: 0.5 },
  canyon: { birds: 'crow', eagle: true, heli: true, balloon: 2, plane: 1 },
  island: { birds: 'gull', water: true, plane: 1, balloon: 0 },
  championship: { birds: 'goose', heli: true, balloon: 1, plane: 1, blimp: true },
  r_augusta: { birds: 'crow', heli: true, plane: 1, blimp: true },
  r_pebble: { birds: 'gull', water: true, heli: true, plane: 1, blimp: true },
  r_sawgrass: { birds: 'goose', water: true, heli: true, plane: 1, blimp: true },
  r_standrews: { birds: 'gull', water: true, plane: 1 },
  r_scottsdale: { birds: 'crow', eagle: true, heli: true, balloon: 2, plane: 1, blimp: true },
  r_torrey: { birds: 'gull', water: true, heli: true, plane: 1, blimp: true },
  r_bethpage: { birds: 'goose', heli: true, plane: 1, blimp: true },
  r_pinehurst: { birds: 'crow', heli: true, plane: 1, blimp: true },
  r_riviera: { birds: 'crow', heli: true, plane: 1, blimp: true },
  r_quailhollow: { birds: 'goose', water: 'ducks', heli: true, plane: 1, blimp: true },
  r_harbourtown: { birds: 'gull', water: true, heli: true, plane: 1, blimp: true },
  r_tpcboston: { birds: 'goose', water: 'ducks', heli: true, plane: 1 },
  r_valhalla: { birds: 'crow', water: 'ducks', heli: true, balloon: 1, plane: 1, blimp: true },
  r_oakmont: { birds: 'crow', heli: true, plane: 1, blimp: true },
  r_wingedfoot: { birds: 'crow', heli: true, plane: 1, blimp: true },
  r_congressional: { birds: 'goose', water: 'ducks', heli: true, plane: 1, blimp: true },
};
const BIRD_COL = { gull: ['#ffffff', '#cfd8dc'], crow: ['#222', '#444'], pigeon: ['#8a8fa6', '#5d627a'], parrot: ['#ff3b3b', '#2ed573', '#1e90ff', '#ffd32a'], goose: ['#5b4a3a', '#efefef'] };

export class Sky {
  constructor() { this.onEvent = null; this.seen = new Set(); }
  reset() { this.seen.clear(); }
  // events: each 6-second slot of the hole clock may hold one, picked deterministically
  eventFor(h, slot) {
    const cfg = THEME_SKY[h.theme] || THEME_SKY.tropical;
    const r = mulberry32(hash(`${h.id}|${h.seed0 || ''}|${slot}`));
    const roll = r();
    const W = h.w, H = h.h;
    const side = r() < 0.5 ? -1 : 1;
    const y = 30 + r() * (H - 60);
    if (roll < 0.5) return { type: 'flock', kind: cfg.birds, start: slot * 6 + r() * 2, dur: 11 + r() * 4, side, y, slope: (r() - 0.5) * 0.6, n: 5 + Math.floor(r() * 6), r };
    if (roll < 0.6 && cfg.eagle) return { type: 'eagle', start: slot * 6, dur: 14, cx: W * (0.25 + r() * 0.5), cy: y, r };
    if (roll < 0.7 && (cfg.plane || 0) > 0) return { type: 'plane', start: slot * 6, dur: 12, side, y, slope: (r() - 0.5) * 0.8, r };
    if (roll < 0.77 && cfg.heli) return { type: 'heli', start: slot * 6, dur: 14, side, y, r };
    if (roll < 0.87 && cfg.water === 'ducks') return { type: 'ducks', start: slot * 6, dur: 16, r };
    if (roll < 0.87 && cfg.water) return { type: 'dolphins', start: slot * 6, dur: 4, r };
    if (roll < 0.92 && cfg.whale) return { type: 'whale', start: slot * 6, dur: 5, r };
    return null;
  }
  // native wildlife on the ground (deer, rabbits, herons, iguanas, marmots) — visual only, away from play
  critters(h) {
    if (this._cr?.id === h.id) return this._cr.list;
    const kinds = { r_augusta: ['rabbit', 'heron'], r_pebble: ['deer', 'deer', 'heron'], r_sawgrass: ['heron', 'heron', 'rabbit'], r_standrews: ['rabbit', 'rabbit'], r_scottsdale: ['rabbit'], r_torrey: ['rabbit', 'heron'], r_bethpage: ['deer', 'rabbit'], r_pinehurst: ['rabbit', 'deer'], r_riviera: ['rabbit'], r_quailhollow: ['heron', 'rabbit'], r_harbourtown: ['heron', 'heron', 'rabbit'], r_tpcboston: ['deer', 'heron'], r_valhalla: ['deer', 'rabbit', 'heron'], r_oakmont: ['rabbit'], r_wingedfoot: ['deer', 'rabbit'], r_congressional: ['deer', 'heron'], championship: ['deer', 'deer', 'rabbit', 'heron'], alpine: ['deer', 'marmot', 'marmot'], mountain: ['deer', 'marmot'], tropical: ['iguana', 'heron'], island: ['iguana', 'iguana'], jungle: ['heron', 'iguana'],
      fantasy: ['heron', 'heron', 'rabbit'], coastal: ['rabbit', 'rabbit'], desert: ['rabbit'], canyon: ['rabbit'], city: [] }[h.theme] || [];
    const r = mulberry32(hash(h.id + 'critters')), C = h.center || [], list = [];
    const far = (x, y) => C.every(([cx, cy]) => Math.hypot(cx - x, cy - y) > 32) && Math.hypot(h.pin.x - x, h.pin.y - y) > 45 && Math.hypot(h.tee.x - x, h.tee.y - y) > 30;
    for (let i = 0; i < 200 && list.length < Math.min(4, kinds.length + 1); i++) {
      const k = kinds[Math.floor(r() * kinds.length)]; if (!k) break;
      const x = r() * h.w, y = r() * h.h, sf = surfaceAt(h, x, y);
      const ok = k === 'heron' ? sf !== 'water' && ['water'].includes(surfaceAt(h, x + 3, y)) : ['rough', 'deep', 'beach', 'waste', 'snow'].includes(sf);
      if (ok && far(x, y)) list.push({ k, x, y, ph: r() * 6.28, dir: r() < 0.5 ? 1 : -1 });
    }
    this._cr = { id: h.id, list };
    return list;
  }
  critter(ctx, c, t, px) {
    const sc = Math.min(1.4, Math.max(1, px(8) / 1.6)); // life-size, with a little boost when zoomed out
    ctx.save(); ctx.translate(c.x + (c.k === 'deer' ? Math.sin(t * 0.07 + c.ph) * 6 : 0), c.y); ctx.scale(c.dir * sc, sc);
    const graze = Math.sin(t * 0.6 + c.ph) > 0.3;
    ctx.fillStyle = 'rgba(0,0,0,0.2)'; ctx.beginPath(); ctx.ellipse(0.3, 0.4, 1.2, 0.5, 0, 0, TAU); ctx.fill();
    if (c.k === 'deer') {
      ctx.fillStyle = '#9a6a3a'; ctx.beginPath(); ctx.ellipse(0, 0, 1.3, 0.55, 0, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.ellipse(graze ? 1.4 : 1.2, graze ? 0.2 : -0.35, 0.45, 0.3, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = '#f4e9d8'; ctx.beginPath(); ctx.arc(-1.2, 0, 0.22, 0, TAU); ctx.fill();
    } else if (c.k === 'rabbit' || c.k === 'marmot') {
      const hop = c.k === 'rabbit' ? Math.max(0, Math.sin(t * 3 + c.ph)) * 0.25 : 0;
      ctx.fillStyle = c.k === 'rabbit' ? '#b8a48c' : '#8a6a42'; ctx.beginPath(); ctx.ellipse(0, -hop, 0.55, 0.38, 0, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.arc(0.5, -0.15 - hop, 0.25, 0, TAU); ctx.fill();
      if (c.k === 'rabbit') { ctx.fillRect(0.45, -0.75 - hop, 0.1, 0.4); ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(-0.55, -hop, 0.12, 0, TAU); ctx.fill(); }
    } else if (c.k === 'heron') {
      ctx.fillStyle = '#9aa5b1'; ctx.beginPath(); ctx.ellipse(0, 0, 0.8, 0.35, 0, 0, TAU); ctx.fill();
      ctx.strokeStyle = '#9aa5b1'; ctx.lineWidth = 0.18; ctx.beginPath(); ctx.moveTo(0.6, -0.1); ctx.quadraticCurveTo(1, -0.6, graze ? 1.4 : 0.9, graze ? -0.2 : -0.9); ctx.stroke();
      ctx.strokeStyle = '#e6a23c'; ctx.lineWidth = 0.1; ctx.beginPath(); ctx.moveTo(graze ? 1.4 : 0.9, graze ? -0.2 : -0.9); ctx.lineTo(graze ? 1.9 : 1.4, graze ? -0.1 : -0.85); ctx.stroke();
    } else if (c.k === 'iguana') {
      ctx.fillStyle = '#5a8f3a'; ctx.beginPath(); ctx.ellipse(0, 0, 0.7, 0.22, 0, 0, TAU); ctx.fill();
      ctx.strokeStyle = '#5a8f3a'; ctx.lineWidth = 0.12; ctx.beginPath(); ctx.moveTo(-0.6, 0); ctx.quadraticCurveTo(-1.2, 0.3 * Math.sin(t + c.ph), -1.7, 0.1); ctx.stroke();
      ctx.beginPath(); ctx.arc(0.75, -0.02, 0.17, 0, TAU); ctx.fill();
    }
    ctx.restore();
  }
  draw(ctx, h, t, cam, view) {
    if (!h || h.mini) return;
    const s = cam.s, px = (p) => p / s; // convert screen pixels → world yards (keeps flyers visible when zoomed out)
    for (const c of this.critters(h)) if (c.x > view.x0 - 10 && c.x < view.x1 + 10 && c.y > view.y0 - 10 && c.y < view.y1 + 10) this.critter(ctx, c, t, px);
    const wind = windAt(h, t);
    const cfg = THEME_SKY[h.theme] || THEME_SKY.tropical;
    // drifting cloud shadows (always), moving with the wind
    const cr = mulberry32(hash(h.id + 'clouds'));
    for (let i = 0; i < 4; i++) {
      const bx = cr() * h.w, by = cr() * h.h, sp = 0.5 + cr() * 0.5;
      const span = h.w + 300, spanY = h.h + 300;
      const x = ((bx + wind.x * 0.45 * sp * t + 3 * t) % span + span) % span - 150, y = ((by + wind.y * 0.45 * sp * t) % spanY + spanY) % spanY - 150;
      const g = ctx.createRadialGradient(x, y, 0, x, y, 60 + i * 12);
      g.addColorStop(0, 'rgba(0,20,40,0.16)'); g.addColorStop(1, 'rgba(0,20,40,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(x, y, 60 + i * 12, 38 + i * 8, 0.3, 0, TAU); ctx.fill();
    }
    // hot-air balloons: part of the scenery, drifting with the breeze
    const nb = cfg.balloon || 0;
    for (let i = 0; i < nb; i++) {
      const br = mulberry32(hash(h.id + 'balloon' + i));
      const span = h.w + 200, x0 = br() * span, y = 40 + br() * (h.h - 80);
      const x = ((x0 + (wind.x * 0.5 + 2) * t) % span + span) % span - 100;
      this.balloon(ctx, x, y - Math.sin(t * 0.5 + i) * 3, Math.max(5, px(26)), ['#ff4757', '#ffd32a', '#1e90ff', '#a55eea'][i % 4], t);
    }
    if (cfg.blimp) { const span = h.w + 400, x = ((t * 6) % span) - 200; this.blimp(ctx, x, h.h * 0.35, Math.max(10, px(70))); }
    // scheduled events (same for everyone: derived from the hole clock)
    const slot = Math.floor(t / 6);
    for (let k = slot - 3; k <= slot; k++) {
      if (k < 0) continue;
      const e = this.eventFor(h, k); if (!e) continue;
      const u = (t - e.start) / e.dur; if (u < 0 || u > 1) continue;
      const key = `${h.id}:${k}`;
      if (!this.seen.has(key)) { this.seen.add(key); this.onEvent?.(e.type); }
      this[e.type]?.(ctx, h, e, u, t, px, view);
    }
  }
  // ---- flyers
  flock(ctx, h, e, u, t, px) {
    const W = h.w, x = e.side > 0 ? -60 + (W + 120) * u : W + 60 - (W + 120) * u, y = e.y + (x - W / 2) * e.slope;
    const dir = e.side, size = Math.max(1.6, px(15)), alt = 18;
    const cols = BIRD_COL[e.kind] || BIRD_COL.gull;
    for (let i = 0; i < e.n; i++) {
      const row = Math.ceil(i / 2), sideK = i % 2 ? 1 : -1;
      const bx = x - dir * row * size * 1.4, by = y + sideK * row * size * 1.1 + Math.sin(t * 2 + i) * size * 0.3;
      // shadow on the course
      ctx.fillStyle = 'rgba(0,0,0,0.18)'; ctx.beginPath(); ctx.ellipse(bx + alt * 0.4, by + alt * 0.5, size * 0.5, size * 0.25, 0, 0, TAU); ctx.fill();
      this.bird(ctx, bx, by - alt * 0.38, size, t * 10 + i, cols[i % cols.length], dir, e.kind);
    }
  }
  bird(ctx, x, y, s, ph, col, dir, kind) {
    const flap = Math.sin(ph) * 0.6;
    ctx.save(); ctx.translate(x, y); ctx.scale(dir, 1);
    {
      ctx.strokeStyle = col; ctx.lineWidth = Math.max(0.2, s * 0.16); ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-s * 0.6, -s * flap * 0.6); ctx.quadraticCurveTo(-s * 0.25, -s * 0.15 - s * flap * 0.3, 0, 0); ctx.quadraticCurveTo(s * 0.25, -s * 0.15 - s * flap * 0.3, s * 0.6, -s * flap * 0.6); ctx.stroke();
      ctx.fillStyle = col; ctx.beginPath(); ctx.ellipse(s * 0.05, s * 0.02, s * 0.2, s * 0.09, 0, 0, TAU); ctx.fill();
      if (kind === 'parrot') { ctx.fillStyle = '#ffd32a'; ctx.beginPath(); ctx.arc(s * 0.28, 0, s * 0.07, 0, TAU); ctx.fill(); }
    }
    ctx.restore();
  }
  eagle(ctx, h, e, u, t, px) {
    const a = u * TAU * 1.6, R = 30, x = e.cx + Math.cos(a) * R, y = e.cy + Math.sin(a) * R * 0.6, size = Math.max(2.6, px(28));
    ctx.fillStyle = 'rgba(0,0,0,0.2)'; ctx.beginPath(); ctx.ellipse(x + 12, y + 14, size * 0.6, size * 0.25, 0, 0, TAU); ctx.fill();
    ctx.save(); ctx.translate(x, y - 10); ctx.rotate(a + Math.PI / 2);
    ctx.fillStyle = '#4a3020'; ctx.beginPath(); ctx.moveTo(-size, 0); ctx.quadraticCurveTo(-size * 0.4, -size * 0.25, 0, -size * 0.05); ctx.quadraticCurveTo(size * 0.4, -size * 0.25, size, 0); ctx.quadraticCurveTo(size * 0.3, size * 0.12, 0, size * 0.1); ctx.quadraticCurveTo(-size * 0.3, size * 0.12, -size, 0); ctx.fill();
    ctx.fillStyle = '#f5f5f5'; ctx.beginPath(); ctx.arc(0, -size * 0.18, size * 0.1, 0, TAU); ctx.fill();
    ctx.restore();
  }
  plane(ctx, h, e, u, t, px) {
    const W = h.w, x = e.side > 0 ? -120 + (W + 240) * u : W + 120 - (W + 240) * u, y = e.y + (x - W / 2) * e.slope, size = Math.max(5, px(46));
    const ang = Math.atan2((W + 240) * e.slope * e.side, (W + 240) * e.side);
    // contrails
    ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.lineWidth = Math.max(0.6, px(4)); ctx.lineCap = 'round';
    for (const k of [-0.25, 0.25]) { ctx.beginPath(); ctx.moveTo(x - Math.cos(ang) * size * 0.2 - Math.sin(ang) * size * k, y - Math.sin(ang) * size * 0.2 + Math.cos(ang) * size * k); ctx.lineTo(x - Math.cos(ang) * size * 6, y - Math.sin(ang) * size * 6); ctx.stroke(); }
    ctx.fillStyle = 'rgba(0,0,0,0.12)'; ctx.beginPath(); ctx.ellipse(x + 30, y + 40, size * 0.5, size * 0.15, ang, 0, TAU); ctx.fill();
    ctx.save(); ctx.translate(x, y); ctx.rotate(ang);
    ctx.fillStyle = '#f1f5f9'; ctx.beginPath(); ctx.ellipse(0, 0, size * 0.5, size * 0.07, 0, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.moveTo(size * 0.08, 0); ctx.lineTo(-size * 0.12, -size * 0.45); ctx.lineTo(-size * 0.2, -size * 0.45); ctx.lineTo(-size * 0.08, 0); ctx.lineTo(-size * 0.2, size * 0.45); ctx.lineTo(-size * 0.12, size * 0.45); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(-size * 0.4, 0); ctx.lineTo(-size * 0.5, -size * 0.15); ctx.lineTo(-size * 0.47, size * 0.15); ctx.closePath(); ctx.fill();
    ctx.fillStyle = Math.sin(t * 8) > 0 ? '#ff4757' : '#2ed573'; ctx.beginPath(); ctx.arc(-size * 0.15, -size * 0.45, size * 0.025, 0, TAU); ctx.fill();
    ctx.restore();
  }
  heli(ctx, h, e, u, t, px) {
    // flies in, hovers over the middle of the hole for a few seconds, then leaves
    const W = h.w, k = u < 0.4 ? ease(u / 0.4) * 0.5 : u < 0.6 ? 0.5 : 0.5 + ease((u - 0.6) / 0.4) * 0.5;
    const x = e.side > 0 ? -80 + (W + 160) * k : W + 80 - (W + 160) * k, y = e.y + Math.sin(t * 1.5) * 2, size = Math.max(4, px(40));
    ctx.fillStyle = 'rgba(0,0,0,0.18)'; ctx.beginPath(); ctx.ellipse(x + 14, y + 18, size * 0.45, size * 0.2, 0, 0, TAU); ctx.fill();
    ctx.save(); ctx.translate(x, y - 6); ctx.scale(e.side, 1);
    ctx.fillStyle = '#e63946'; ctx.beginPath(); ctx.ellipse(0, 0, size * 0.32, size * 0.17, 0, 0, TAU); ctx.fill();
    ctx.fillRect(-size * 0.75, -size * 0.04, size * 0.5, size * 0.08);
    ctx.fillStyle = '#a8dadc'; ctx.beginPath(); ctx.ellipse(size * 0.15, -size * 0.03, size * 0.13, size * 0.1, 0, 0, TAU); ctx.fill();
    ctx.strokeStyle = 'rgba(30,30,30,0.7)'; ctx.lineWidth = Math.max(0.3, size * 0.03);
    const a = t * 40; ctx.beginPath(); ctx.moveTo(-Math.cos(a) * size * 0.6, -Math.sin(a) * size * 0.15 - size * 0.2); ctx.lineTo(Math.cos(a) * size * 0.6, Math.sin(a) * size * 0.15 - size * 0.2); ctx.stroke();
    ctx.beginPath(); ctx.arc(-size * 0.75, 0, size * 0.1, a, a + 2); ctx.stroke();
    ctx.restore();
  }
  ducks(ctx, h, e, u, t, px) {
    // a mother duck and ducklings paddling across open water, leaving little wakes
    if (!e.spot) { for (let i = 0; i < 60 && !e.spot; i++) { const x = e.r() * h.w, y = e.r() * h.h; if (surfaceAt(h, x, y) === 'water' && surfaceAt(h, x + 14, y) === 'water' && surfaceAt(h, x - 14, y) === 'water') e.spot = { x, y, d: e.r() < 0.5 ? 1 : -1 }; } if (!e.spot) e.spot = { none: true }; }
    if (e.spot.none) return;
    const size = Math.max(0.9, px(9));
    for (let k = 0; k < 5; k++) {
      const x = e.spot.x + e.spot.d * (u * 24 - 12 - k * size * 1.6), y = e.spot.y + Math.sin(t * 2 + k) * 0.3, s = k ? size * 0.6 : size;
      ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.lineWidth = px(1.2); ctx.beginPath(); ctx.moveTo(x - e.spot.d * s * 2, y - s * 0.8); ctx.lineTo(x - e.spot.d * s * 0.4, y); ctx.lineTo(x - e.spot.d * s * 2, y + s * 0.8); ctx.stroke();
      ctx.fillStyle = k ? '#e8c96a' : '#7a5a3a'; ctx.beginPath(); ctx.ellipse(x, y, s * 0.6, s * 0.38, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = k ? '#d9b84f' : '#2f7a3a'; ctx.beginPath(); ctx.arc(x + e.spot.d * s * 0.45, y - s * 0.1, s * 0.25, 0, TAU); ctx.fill();
      ctx.fillStyle = '#f39c12'; ctx.fillRect(x + e.spot.d * s * 0.62 - (e.spot.d < 0 ? s * 0.18 : 0), y - s * 0.12, s * 0.18, s * 0.1);
    }
  }
  dolphins(ctx, h, e, u, t, px) {
    // find a patch of open water and have a pod leap out of it
    if (!e.spot) {
      for (let i = 0; i < 40 && !e.spot; i++) { const x = e.r() * h.w, y = e.r() * h.h; if (surfaceAt(h, x, y) === 'water' && surfaceAt(h, x + 12, y) === 'water' && surfaceAt(h, x - 12, y) === 'water') e.spot = { x, y }; }
      if (!e.spot) e.spot = { none: true };
    }
    if (e.spot.none) return;
    const size = Math.max(2.4, px(26));
    for (let k = 0; k < 3; k++) {
      const uu = (u * 1.5 - k * 0.2); if (uu < 0 || uu > 1) continue;
      const x = e.spot.x - 10 + uu * 22 + k * 3, z = Math.sin(uu * Math.PI) * 6, y = e.spot.y + k * 2 - z;
      ctx.save(); ctx.translate(x, y); ctx.rotate(-Math.cos(uu * Math.PI) * 0.9);
      ctx.fillStyle = '#5c7f99'; ctx.beginPath(); ctx.ellipse(0, 0, size * 0.5, size * 0.15, 0, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.moveTo(-size * 0.05, -size * 0.12); ctx.lineTo(-size * 0.15, -size * 0.3); ctx.lineTo(-size * 0.25, -size * 0.1); ctx.fill();
      ctx.restore();
      if (uu < 0.15 || uu > 0.85) { ctx.strokeStyle = 'rgba(255,255,255,0.8)'; ctx.lineWidth = px(2); ctx.beginPath(); ctx.ellipse(e.spot.x - 10 + (uu < 0.5 ? 0 : 22) + k * 3, e.spot.y + k * 2, 2.5, 1, 0, 0, TAU); ctx.stroke(); }
    }
  }
  whale(ctx, h, e, u, t, px) {
    if (!e.spot) { for (let i = 0; i < 40 && !e.spot; i++) { const x = e.r() * (h.w + 100) - 50, y = e.r() * h.h; if (surfaceAt(h, x, y) === 'water' && surfaceAt(h, x + 20, y + 10) === 'water') e.spot = { x, y }; } if (!e.spot) e.spot = { none: true }; }
    if (e.spot.none) return;
    const { x, y } = e.spot, size = Math.max(4, px(50));
    ctx.fillStyle = '#3d5568'; ctx.beginPath(); ctx.ellipse(x, y, size * 0.5, size * 0.16, 0.2, 0, TAU); ctx.fill();
    if (u > 0.2 && u < 0.7) { // spout
      const k = Math.sin(((u - 0.2) / 0.5) * Math.PI);
      for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i - 4.5) * 0.12; ctx.fillStyle = 'rgba(230,248,255,0.8)'; ctx.beginPath(); ctx.arc(x - size * 0.2 + Math.cos(a) * size * 0.4 * k, y - Math.abs(Math.sin(a)) * size * 0.6 * k, size * 0.05, 0, TAU); ctx.fill(); }
    }
  }
  balloon(ctx, x, y, size, col, t) {
    ctx.fillStyle = 'rgba(0,0,0,0.13)'; ctx.beginPath(); ctx.ellipse(x + 20, y + 30, size * 0.4, size * 0.2, 0, 0, TAU); ctx.fill();
    ctx.save(); ctx.translate(x, y - 14);
    ctx.fillStyle = col; ctx.beginPath(); ctx.arc(0, 0, size * 0.42, Math.PI * 0.85, Math.PI * 2.15); ctx.lineTo(size * 0.12, size * 0.5); ctx.lineTo(-size * 0.12, size * 0.5); ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.45)'; for (const k of [-0.22, 0, 0.22]) { ctx.beginPath(); ctx.ellipse(size * k, 0, size * 0.05, size * 0.38, 0, 0, TAU); ctx.fill(); }
    ctx.strokeStyle = '#5a3a1a'; ctx.lineWidth = size * 0.02; ctx.beginPath(); ctx.moveTo(-size * 0.12, size * 0.5); ctx.lineTo(-size * 0.08, size * 0.62); ctx.moveTo(size * 0.12, size * 0.5); ctx.lineTo(size * 0.08, size * 0.62); ctx.stroke();
    ctx.fillStyle = '#8a5a2b'; ctx.fillRect(-size * 0.09, size * 0.62, size * 0.18, size * 0.12);
    if (Math.sin(t * 3) > 0.7) { ctx.fillStyle = 'rgba(255,180,60,0.9)'; ctx.beginPath(); ctx.arc(0, size * 0.52, size * 0.05, 0, TAU); ctx.fill(); }
    ctx.restore();
  }
  blimp(ctx, x, y, size) {
    ctx.fillStyle = 'rgba(0,0,0,0.12)'; ctx.beginPath(); ctx.ellipse(x + 40, y + 50, size * 0.5, size * 0.15, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = '#e8eef5'; ctx.beginPath(); ctx.ellipse(x, y, size * 0.5, size * 0.16, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = '#1b4d2e'; ctx.font = `bold ${size * 0.11}px system-ui`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('BIRDIE BRAWL', x, y); ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#c9d3df'; ctx.fillRect(x - size * 0.08, y + size * 0.14, size * 0.16, size * 0.05);
    ctx.beginPath(); ctx.moveTo(x - size * 0.45, y); ctx.lineTo(x - size * 0.58, y - size * 0.12); ctx.lineTo(x - size * 0.58, y + size * 0.12); ctx.closePath(); ctx.fill();
  }
}
