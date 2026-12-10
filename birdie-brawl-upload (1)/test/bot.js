// Bot brain used by the automated tests: follows the hole's centre line.
import { CLUBS, CLUB_ORDER, surfaceAt, SURF, lieMultiplier, puttMax, surfRoll } from '../shared/physics.js';

function puttTo(hole, pos, tx, ty, surf, extra = 1.08) {
  const dist = Math.hypot(tx - pos.x, ty - pos.y);
  const roll = surfRoll(hole, surf), ref = Math.min(roll, 12);
  const p = Math.min(1, (dist * extra * roll) / (ref * puttMax(hole)));
  return { club: 'putter', angle: Math.atan2(ty - pos.y, tx - pos.x), power: Math.max(0.03, p) };
}

export function botShot(hole, pos, rng = Math.random) {
  if (hole.drive) return { club: 'driver', angle: -Math.PI / 2 + (rng() - 0.5) * 0.1, power: 0.9 + rng() * 0.1 };
  const surf = surfaceAt(hole, pos.x, pos.y);
  const C = hole.center || [];
  // nearest centre-line index
  let ni = 0, nd = 1e9;
  C.forEach(([x, y], i) => { const d = Math.hypot(x - pos.x, y - pos.y); if (d < nd) { nd = d; ni = i; } });
  const pinD = Math.hypot(hole.pin.x - pos.x, hole.pin.y - pos.y);
  if (hole.mini) {
    const last = ni >= C.length - 1 || pinD < 6;
    if (last) return puttTo(hole, pos, hole.pin.x, hole.pin.y, surf);
    const [tx, ty] = C[ni + 1];
    return puttTo(hole, pos, tx, ty, surf, 1.25);
  }
  const onGreen = SURF[surf]?.green;
  if (onGreen || (pinD < 22 && surf !== 'sand' && surf !== 'rough' && surf !== 'waste')) return puttTo(hole, pos, hole.pin.x, hole.pin.y, surf);
  // choose a target: pin if reachable, else the farthest centre point within reach of the driver
  let target = { x: hole.pin.x, y: hole.pin.y, d: pinD };
  const maxReach = CLUBS.driver.carry * lieMultiplier(surf, 'driver') * 0.85;
  if (pinD > maxReach) {
    for (let i = C.length - 1; i > ni; i--) {
      const d = Math.hypot(C[i][0] - pos.x, C[i][1] - pos.y);
      if (d <= maxReach) { target = { x: C[i][0], y: C[i][1], d }; break; }
    }
  }
  const angle = Math.atan2(target.y - pos.y, target.x - pos.x) + (rng() - 0.5) * 0.03;
  const want = target === null ? pinD : target.d * (target.x === hole.pin.x ? 0.85 : 0.92);
  for (const id of CLUB_ORDER) {
    if (id === 'putter') continue;
    const reach = CLUBS[id].carry * lieMultiplier(surf, id);
    const nextId = CLUB_ORDER[CLUB_ORDER.indexOf(id) + 1];
    const nextReach = nextId === 'putter' ? 0 : CLUBS[nextId].carry * lieMultiplier(surf, nextId);
    if (nextReach < want) return { club: id, angle, power: Math.min(1, want / reach) };
  }
  return { club: 'chip', angle, power: 0.5 };
}

// Search-based bot: tries many shots with the real simulator and keeps the best.
import { simulateShot } from '../shared/physics.js';
function remaining(hole, x, y) {
  const C = hole.center || [];
  if (!C.length) return Math.hypot(hole.pin.x - x, hole.pin.y - y);
  const pts = [...C, [hole.pin.x, hole.pin.y]];
  const suffix = new Array(pts.length).fill(0);
  for (let i = pts.length - 2; i >= 0; i--) suffix[i] = suffix[i + 1] + Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
  if (hole.mini) {
    const ci = C.findIndex(([cx, cy]) => Math.abs(cx - x) <= 4.5 && Math.abs(cy - y) <= 4.5);
    if (ci < 0) return 500;
    if (ci === C.length - 1) return Math.hypot(hole.pin.x - x, hole.pin.y - y);
    return Math.hypot(pts[ci + 1][0] - x, pts[ci + 1][1] - y) + suffix[ci + 1];
  }
  let best = Math.hypot(hole.pin.x - x, hole.pin.y - y);
  for (let i = 0; i < pts.length; i++) best = Math.min(best, Math.hypot(pts[i][0] - x, pts[i][1] - y) * (hole.mini ? 1.6 : 1) + suffix[i]);
  return best;
}
const PEN = { rough: 12, sand: 25, waste: 8, beach: 10, rock: 6 };
export function smartShot(hole, pos, t0 = 0, isTee = false) {
  if (hole.drive) return botShot(hole, pos);
  const surf = surfaceAt(hole, pos.x, pos.y);
  const toPin = Math.atan2(hole.pin.y - pos.y, hole.pin.x - pos.x);
  const clubs = hole.mini || SURF[surf]?.green ? ['putter'] : CLUB_ORDER;
  const angles = [];
  const span = hole.mini ? Math.PI : 0.9, n = hole.mini ? 36 : 13;
  for (let i = 0; i < n; i++) angles.push(toPin - span + (2 * span * i) / (n - 1));
  let best = null;
  const fine = []; for (let k = -10; k <= 10; k++) fine.push(toPin + k * 0.03);
  const P_FULL = [0.15, 0.25, 0.35, 0.45, 0.55, 0.65, 0.75, 0.85, 0.95, 1], P_PUTT = [0.008, 0.015, 0.025, 0.04, 0.06, 0.09, 0.13, 0.18, 0.25, 0.35, 0.5, 0.7, 1];
  for (const club of clubs) for (const a of club === 'putter' && !hole.mini ? [...angles, ...fine] : angles) for (const p of club === 'putter' && !hole.mini ? P_PUTT : P_FULL) {
    const r = simulateShot(hole, pos, { club, angle: a, power: p }, { t0, noError: true, isTee });
    let score;
    if (r.result === 'holed') score = -1000;
    else if (r.result !== 'rest') score = 1000;
    else score = remaining(hole, r.end.x, r.end.y) + (PEN[r.endSurf] || 0);
    if (!best || score < best.score) best = { score, shot: { club, angle: a, power: p } };
  }
  return best.shot;
}
