// Trees are scenery only: balls pass straight through trunks, branches, leaves and bushes on every
// course and in every mode, while real hazards (sand, water, OB, rough, slopes, greens, walls,
// buildings and mini-golf pieces) keep working. Run: node test/trees-scenery.test.js
import assert from 'node:assert/strict';
import { getHole, getCTPHole, getDriveHole, COURSES } from '../shared/courses.js';
import { simulateShot, surfaceAt, mulberry32 } from '../shared/physics.js';
import { botShot } from './bot.js';

let failures = 0;
async function test(name, fn) { const t0 = Date.now(); try { await fn(); console.log(`✅ ${name} (${Date.now() - t0}ms)`); } catch (e) { failures++; console.log(`❌ ${name}\n   ${e.stack.split('\n').slice(0, 4).join('\n   ')}`); } }
const calm = (h) => ({ ...h, wind: { x: 0, y: 0 } });
const sameFlight = (a, b) => a.result === b.result && Math.abs(a.end.x - b.end.x) < 1e-9 && Math.abs(a.end.y - b.end.y) < 1e-9 && a.events.length === b.events.length;

await test('a ball fired straight at a wall of big trees flies through untouched (low, high and rolling)', () => {
  const base = { theme: 'x', w: 600, h: 900, base: 'fairway', shapes: [], slopes: [], trees: [], walls: [], boxes: [], bumpers: [], movers: [], pads: [], portals: [], pin: { x: -99, y: -99 }, wind: { x: 0, y: 0 } };
  const forest = [];
  for (let y = 100; y < 800; y += 6) for (let x = 270; x <= 330; x += 6) forest.push({ x, y, r: 6, h: 30, kind: 'oak' });
  const wooded = { ...base, trees: forest };
  for (const shot of [{ club: 'driver', angle: -Math.PI / 2, power: 1 }, { club: '7i', angle: -Math.PI / 2, power: 0.9 }, { club: 'putter', angle: -Math.PI / 2, power: 1 }, { club: 'lw', angle: -Math.PI / 2, power: 0.6 }]) {
    const a = simulateShot(base, { x: 300, y: 850 }, shot, { noError: true, isTee: true, rng: mulberry32(5) });
    const b = simulateShot(wooded, { x: 300, y: 850 }, shot, { noError: true, isTee: true, rng: mulberry32(5) });
    assert.ok(sameFlight(a, b), `${shot.club}: identical with and without trees`);
    assert.ok(!b.events.some((e) => e.type === 'tree'), `${shot.club}: no tree hit`);
    assert.ok(b.end.y < 850 - 5, `${shot.club}: ball travelled`);
  }
});

await test('every hole of every course and mode: identical results with and without trees (thousands of shots)', () => {
  const rnd = mulberry32(42);
  let shots = 0, through = 0;
  const holes = [];
  for (const id of Object.keys(COURSES)) for (let i = 0; i < 18; i++) holes.push(getHole(id, i));
  for (const id of ['championship', 'tropical', 'r_augusta', 'r_pebble']) holes.push(getCTPHole(id, 0), getDriveHole(id, 0));
  for (const h0 of holes) {
    const h = calm(h0), bare = { ...h, trees: [] };
    for (let k = 0; k < 3; k++) {
      // a sensible shot, and a wild one sprayed toward the trees
      const start = k === 0 ? h.tee : { x: h.tee.x + (rnd() - 0.5) * 30, y: h.tee.y - rnd() * 60 };
      const s = botShot(h, start, rnd);
      const shot = k === 2 ? { ...s, angle: s.angle + (rnd() < 0.5 ? -1 : 1) * (0.25 + rnd() * 0.3) } : s;
      const seed = shots + 1; // same random bounces for both runs
      const a = simulateShot(h, start, shot, { noError: true, isTee: k === 0, rng: mulberry32(seed) });
      const b = simulateShot(bare, start, shot, { noError: true, isTee: k === 0, rng: mulberry32(seed) });
      shots++;
      assert.ok(sameFlight(a, b), `${h.id}: trees changed a shot`);
      assert.ok(!a.events.some((e) => e.type === 'tree'), `${h.id}: tree collision`);
      if (h.trees.some((t) => Math.hypot(t.x - a.end.x, t.y - a.end.y) < t.r + 3)) through++;
    }
  }
  assert.ok(holes.length > 300 && shots > 900);
  console.log(`   ${holes.length} holes · ${shots} shots · ${through} finished under or beside a tree with no effect`);
});

await test('trees are still on every course to look at', () => {
  for (const id of Object.keys(COURSES)) {
    if (COURSES[id].mini || id === 'city') continue;
    const n = [...Array(18).keys()].reduce((a, i) => a + getHole(id, i).trees.length, 0);
    assert.ok(n > 50, `${id}: ${n} trees`);
  }
});

await test('real hazards still play: water, sand, out of bounds, walls and mini-golf pieces', () => {
  const rnd = mulberry32(9);
  const seen = new Set();
  for (const id of Object.keys(COURSES)) for (let i = 0; i < 18; i++) {
    const h = calm(getHole(id, i));
    for (let k = 0; k < 4; k++) {
      const s = botShot(h, h.tee, rnd);
      const r = simulateShot(h, h.tee, { ...s, angle: s.angle + (rnd() - 0.5) * 0.9, power: Math.min(1, s.power * (0.7 + rnd() * 0.5)) }, { noError: true, isTee: true });
      if (r.result === 'water' || r.result === 'oob') seen.add(r.result);
      if (r.result === 'rest' && ['sand', 'pot'].includes(surfaceAt(h, r.end.x, r.end.y))) seen.add('sand');
      if (r.result === 'rest' && ['rough', 'deep'].includes(surfaceAt(h, r.end.x, r.end.y))) seen.add('rough');
      for (const e of r.events) if (['wall', 'bumper', 'mover', 'box'].includes(e.type)) seen.add('obstacle');
    }
  }
  for (const k of ['water', 'oob', 'sand', 'rough', 'obstacle']) assert.ok(seen.has(k), `${k} still in play (${[...seen]})`);
});

console.log(failures ? `\n${failures} test(s) failed` : '\nAll tree-scenery tests passed 🌳');
process.exit(failures ? 1 : 0);
