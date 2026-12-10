// Golfer avatars: round, bouncy little characters drawn on canvas.
export const COLORS = ['#ff4757', '#1ec9ff', '#ffd32a', '#2ed573', '#a55eea', '#ff9f1a', '#ff6bcb', '#3f6bff', '#00b8a9', '#c0392b', '#8bc34a', '#e84393', '#0097e6', '#fdcb6e', '#6c5ce7', '#e17055', '#55efc4', '#b2bec3', '#2d3436', '#f8a5c2'];
export const HATS = ['cap', 'visor', 'beanie', 'bucket', 'cowboy', 'crown', 'viking', 'propeller', 'none'];
export const FACES = ['smile', 'cool', 'grin', 'wink', 'happy', 'determined', 'shock', 'silly'];

function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  let r = (n >> 16) + amt, g = ((n >> 8) & 255) + amt, b = (n & 255) + amt;
  r = Math.max(0, Math.min(255, r)); g = Math.max(0, Math.min(255, g)); b = Math.max(0, Math.min(255, b));
  return `rgb(${r},${g},${b})`;
}
export { shade };

export function drawAvatar(ctx, cx, cy, size, av = {}, t = 0) {
  const color = av.color || COLORS[0];
  const r = size / 2;
  ctx.save();
  ctx.translate(cx, cy);
  // body/head blob
  const g = ctx.createRadialGradient(-r * 0.35, -r * 0.4, r * 0.1, 0, 0, r * 1.05);
  g.addColorStop(0, shade(color, 70)); g.addColorStop(0.55, color); g.addColorStop(1, shade(color, -70));
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(0, r * 0.08, r * 0.86, 0, Math.PI * 2); ctx.fill();
  ctx.lineWidth = Math.max(1, r * 0.07); ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.stroke();
  // cheeks
  ctx.fillStyle = 'rgba(255,120,140,0.45)';
  ctx.beginPath(); ctx.ellipse(-r * 0.48, r * 0.3, r * 0.14, r * 0.09, 0, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(r * 0.48, r * 0.3, r * 0.14, r * 0.09, 0, 0, Math.PI * 2); ctx.fill();
  drawFace(ctx, r, av.face || 'smile', t);
  drawHat(ctx, r, av.hat || 'cap', color, t);
  ctx.restore();
}

function eye(ctx, x, y, r) {
  ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.ellipse(x, y, r * 0.15, r * 0.19, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#1b1b2f'; ctx.beginPath(); ctx.arc(x + r * 0.02, y + r * 0.03, r * 0.09, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(x + r * 0.05, y - r * 0.02, r * 0.03, 0, Math.PI * 2); ctx.fill();
}

function drawFace(ctx, r, face, t) {
  const ey = r * 0.02, ex = r * 0.3;
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#1b1b2f'; ctx.lineWidth = Math.max(1.2, r * 0.08);
  const blink = Math.sin(t * 1.3) > 0.985;
  if (face === 'cool') {
    ctx.fillStyle = '#111';
    ctx.beginPath(); ctx.roundRect?.(-r * 0.58, -r * 0.12, r * 0.5, r * 0.28, r * 0.1) ?? ctx.rect(-r * 0.58, -r * 0.12, r * 0.5, r * 0.28); ctx.fill();
    ctx.beginPath(); ctx.roundRect?.(r * 0.08, -r * 0.12, r * 0.5, r * 0.28, r * 0.1) ?? ctx.rect(r * 0.08, -r * 0.12, r * 0.5, r * 0.28); ctx.fill();
    ctx.fillRect(-r * 0.1, -r * 0.06, r * 0.2, r * 0.06);
    ctx.fillStyle = 'rgba(255,255,255,0.5)'; ctx.fillRect(-r * 0.5, -r * 0.08, r * 0.12, r * 0.05);
    ctx.beginPath(); ctx.arc(r * 0.05, r * 0.38, r * 0.2, 0.2, Math.PI - 0.6); ctx.stroke();
    return;
  }
  if (blink || face === 'happy') {
    ctx.beginPath(); ctx.arc(-ex, ey + r * 0.05, r * 0.12, Math.PI + 0.3, -0.3); ctx.stroke();
    ctx.beginPath(); ctx.arc(ex, ey + r * 0.05, r * 0.12, Math.PI + 0.3, -0.3); ctx.stroke();
  } else if (face === 'wink') {
    eye(ctx, -ex, ey, r);
    ctx.beginPath(); ctx.moveTo(ex - r * 0.12, ey); ctx.lineTo(ex + r * 0.12, ey); ctx.stroke();
  } else if (face === 'determined') {
    eye(ctx, -ex, ey + r * 0.04, r); eye(ctx, ex, ey + r * 0.04, r);
    ctx.beginPath(); ctx.moveTo(-ex - r * 0.16, ey - r * 0.22); ctx.lineTo(-ex + r * 0.14, ey - r * 0.12); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(ex + r * 0.16, ey - r * 0.22); ctx.lineTo(ex - r * 0.14, ey - r * 0.12); ctx.stroke();
  } else if (face === 'shock') {
    eye(ctx, -ex, ey - r * 0.03, r * 1.2); eye(ctx, ex, ey - r * 0.03, r * 1.2);
  } else {
    eye(ctx, -ex, ey, r); eye(ctx, ex, ey, r);
  }
  // mouths
  if (face === 'grin' || face === 'happy') {
    ctx.fillStyle = '#5a1020';
    ctx.beginPath(); ctx.moveTo(-r * 0.3, r * 0.28); ctx.quadraticCurveTo(0, r * 0.75, r * 0.3, r * 0.28); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.fillRect(-r * 0.2, r * 0.28, r * 0.4, r * 0.08);
  } else if (face === 'shock') {
    ctx.fillStyle = '#5a1020'; ctx.beginPath(); ctx.ellipse(0, r * 0.42, r * 0.12, r * 0.16, 0, 0, Math.PI * 2); ctx.fill();
  } else if (face === 'silly') {
    ctx.beginPath(); ctx.arc(0, r * 0.3, r * 0.22, 0.2, Math.PI - 0.2); ctx.stroke();
    ctx.fillStyle = '#ff6b8a'; ctx.beginPath(); ctx.ellipse(r * 0.08, r * 0.55, r * 0.1, r * 0.13, 0.3, 0, Math.PI * 2); ctx.fill();
  } else if (face === 'determined') {
    ctx.beginPath(); ctx.moveTo(-r * 0.18, r * 0.42); ctx.lineTo(r * 0.18, r * 0.38); ctx.stroke();
  } else {
    ctx.beginPath(); ctx.arc(0, r * 0.25, r * 0.24, 0.25, Math.PI - 0.25); ctx.stroke();
  }
}

function drawHat(ctx, r, hat, color, t) {
  const dark = shade(color, -90);
  ctx.lineWidth = Math.max(1, r * 0.06); ctx.strokeStyle = 'rgba(0,0,0,0.35)';
  if (hat === 'cap') {
    ctx.fillStyle = '#fafafa';
    ctx.beginPath(); ctx.arc(0, -r * 0.35, r * 0.68, Math.PI, 0); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = dark; ctx.beginPath(); ctx.ellipse(r * 0.45, -r * 0.36, r * 0.5, r * 0.12, -0.1, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = color; ctx.beginPath(); ctx.arc(0, -r * 0.62, r * 0.14, 0, Math.PI * 2); ctx.fill();
  } else if (hat === 'visor') {
    ctx.fillStyle = dark; ctx.fillRect(-r * 0.7, -r * 0.5, r * 1.4, r * 0.16);
    ctx.beginPath(); ctx.ellipse(r * 0.2, -r * 0.36, r * 0.65, r * 0.13, 0, 0, Math.PI); ctx.fill();
  } else if (hat === 'beanie') {
    ctx.fillStyle = '#ff6b6b';
    ctx.beginPath(); ctx.arc(0, -r * 0.32, r * 0.74, Math.PI, 0); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.fillRect(-r * 0.76, -r * 0.4, r * 1.52, r * 0.18);
    ctx.beginPath(); ctx.arc(0, -r * 1.08, r * 0.17, 0, Math.PI * 2); ctx.fill();
  } else if (hat === 'bucket') {
    ctx.fillStyle = '#e8d9a8';
    ctx.beginPath(); ctx.ellipse(0, -r * 0.4, r * 0.95, r * 0.2, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-r * 0.55, -r * 0.42); ctx.lineTo(-r * 0.45, -r * 0.92); ctx.lineTo(r * 0.45, -r * 0.92); ctx.lineTo(r * 0.55, -r * 0.42); ctx.closePath(); ctx.fill(); ctx.stroke();
  } else if (hat === 'cowboy') {
    ctx.fillStyle = '#8b5a2b';
    ctx.beginPath(); ctx.ellipse(0, -r * 0.42, r * 1.1, r * 0.22, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-r * 0.5, -r * 0.45); ctx.quadraticCurveTo(-r * 0.55, -r * 1.05, 0, -r * 0.92); ctx.quadraticCurveTo(r * 0.55, -r * 1.05, r * 0.5, -r * 0.45); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#3b2412'; ctx.fillRect(-r * 0.5, -r * 0.58, r, r * 0.1);
  } else if (hat === 'crown') {
    ctx.fillStyle = '#ffd32a';
    ctx.beginPath(); ctx.moveTo(-r * 0.55, -r * 0.45); ctx.lineTo(-r * 0.6, -r * 1.0); ctx.lineTo(-r * 0.3, -r * 0.72); ctx.lineTo(0, -r * 1.1); ctx.lineTo(r * 0.3, -r * 0.72); ctx.lineTo(r * 0.6, -r * 1.0); ctx.lineTo(r * 0.55, -r * 0.45); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#ff4757'; ctx.beginPath(); ctx.arc(0, -r * 0.62, r * 0.08, 0, Math.PI * 2); ctx.fill();
  } else if (hat === 'viking') {
    ctx.fillStyle = '#9aa4b1';
    ctx.beginPath(); ctx.arc(0, -r * 0.35, r * 0.7, Math.PI, 0); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#fff6e0';
    ctx.beginPath(); ctx.moveTo(-r * 0.6, -r * 0.55); ctx.quadraticCurveTo(-r * 1.15, -r * 0.7, -r * 1.0, -r * 1.25); ctx.quadraticCurveTo(-r * 0.85, -r * 0.85, -r * 0.45, -r * 0.8); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(r * 0.6, -r * 0.55); ctx.quadraticCurveTo(r * 1.15, -r * 0.7, r * 1.0, -r * 1.25); ctx.quadraticCurveTo(r * 0.85, -r * 0.85, r * 0.45, -r * 0.8); ctx.fill(); ctx.stroke();
  } else if (hat === 'propeller') {
    ctx.fillStyle = '#3f6bff'; ctx.beginPath(); ctx.arc(0, -r * 0.35, r * 0.68, Math.PI, 0); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#ffd32a'; ctx.beginPath(); ctx.arc(0, -r * 0.35, r * 0.68, Math.PI, Math.PI * 1.5); ctx.lineTo(0, -r * 0.35); ctx.fill();
    ctx.strokeStyle = '#555'; ctx.beginPath(); ctx.moveTo(0, -r * 1.02); ctx.lineTo(0, -r * 1.2); ctx.stroke();
    const w = Math.cos(t * 18) * r * 0.55;
    ctx.fillStyle = '#ff4757'; ctx.beginPath(); ctx.ellipse(0, -r * 1.22, Math.abs(w) + 1, r * 0.08, 0, 0, Math.PI * 2); ctx.fill();
  }
}

export function avatarCanvas(av, size = 64, t = 0) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const c = document.createElement('canvas');
  c.width = c.height = size * dpr; c.style.width = c.style.height = size + 'px';
  const ctx = c.getContext('2d'); ctx.scale(dpr, dpr);
  drawAvatar(ctx, size / 2, size / 2 + size * 0.08, size * 0.78, av, t);
  return c;
}
