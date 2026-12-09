// Tournament atmosphere: realistic objects only, gallery placement rules, determinism, physics untouched.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { getHole, getCTPHole, getDriveHole, COURSES, FULL_COURSES } from '../shared/courses.js';
import { buildGallery, signatureLevel } from '../shared/gallery.js';
import { surfaceAt, SURF, simulateShot, mulberry32 } from '../shared/physics.js';

let failures = 0;
async function test(name, fn) { try { await fn(); console.log(`✅ ${name}`); } catch (e) { failures++; console.log(`❌ ${name}\n   ${e.stack.split('\n').slice(0, 3).join('\n   ')}`); } }
const allHoles = () => FULL_COURSES.flatMap((id) => [...Array(18).keys()].map((i) => getHole(id, i)));

await test('REALISM: no UFOs, portals, jump/boost pads, magic crystals, mushrooms, windmills or robots on any full-size course', () => {
  for (const h of allHoles()) {
    assert.equal(h.portals.length, 0, `${h.id} portals`);
    assert.equal(h.pads.length, 0, `${h.id} pads`);
    assert.ok(!h.movers.some((m) => ['ufo', 'windmill', 'robot'].includes(m.kind)), `${h.id} movers`);
    assert.ok(!h.bumpers.some((b) => b.kind === 'mushroom'), `${h.id} mushrooms`);
    assert.ok(!h.trees.some((t) => t.kind === 'crystal'), `${h.id} crystals`);
    assert.ok(!h.shapes.some((s) => s.s === 'ice'), `${h.id} ice greens`);
  }
  const src = ['public/js/scenery.js', 'public/js/render.js', 'public/js/main.js'].map((f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8')).join('\n');
  assert.ok(!/ufo|UFO|dragonfly|👽/.test(src), 'no UFO / alien code left in the client');
});
await test('LAKESIDE ISLES (was Fantasy Isles): same island layout, now a real lake course with footbridges and bentgrass greens', () => {
  const c = COURSES.fantasy;
  assert.equal(c.name, 'Lakeside Isles');
  for (let i = 0; i < 18; i++) {
    const h = getHole('fantasy', i);
    assert.equal(h.base, 'water');
    assert.ok(h.shapes.some((s) => s.s === 'green' && s.green), 'real green');
    if (h.par > 3) assert.ok(h.shapes.some((s) => s.s === 'bridge'), `${h.id} has footbridges`);
    assert.ok(h.trees.every((t) => t.kind === 'willow'), 'willows');
    assert.ok(!/Wizard|Dragon|Unicorn|Pixie|Crystal|Portal|Gnome|Starfall/.test(h.name), `realistic hole name (${h.name})`);
  }
});
await test('GALLERIES: every hole has a crowd; nobody stands on fairway, green, tee, bunker or hazard; no one blocks the line of play', () => {
  let total = 0;
  for (const h of [...allHoles(), getCTPHole('championship', 0), getDriveHole('coastal', 0)]) {
    const G = buildGallery(h);
    assert.ok(G.count > 100, `${h.id}: crowd present (${G.count})`);
    total += G.count;
    const C = h.center || [];
    for (let k = 0; k < G.people.length; k += 6) {
      const x = G.people[k], y = G.people[k + 1], s = surfaceAt(h, x, y);
      const onBoat = s === 'water';
      assert.ok(onBoat || ['rough', 'deep', 'waste', 'beach', 'snow', 'roof', 'oob'].includes(s), `${h.id}: spectator on ${s}`);
      assert.ok(Math.hypot(x - h.pin.x, y - h.pin.y) > 14, `${h.id}: too close to the pin`);
      if (!onBoat && C.length) assert.ok(C.every(([cx, cy], i) => i === C.length - 1 || Math.hypot(cx - x, cy - y) > 9), `${h.id}: on the line of play`);
    }
    for (const st of G.stands) assert.ok(Math.hypot(st.x - h.pin.x, st.y - h.pin.y) > 16, `${h.id}: grandstand on top of the pin`);
  }
  console.log(`   ${total.toLocaleString()} spectators across ${FULL_COURSES.length * 18 + 2} holes`);
});
await test('GALLERIES: signature & finishing holes draw the biggest crowds and stadiums (Championship 17th island green, 18th)', () => {
  const avg = (id, idxs) => idxs.reduce((n, i) => n + buildGallery(getHole(id, i)).count, 0) / idxs.length;
  for (const id of ['tropical', 'coastal', 'championship']) assert.ok(avg(id, [15, 16, 17]) > avg(id, [3, 4, 6]) * 1.4, `${id}: finishing holes busier`);
  const c17 = buildGallery(getHole('championship', 16)), c18 = buildGallery(getHole('championship', 17));
  assert.ok(signatureLevel(getHole('championship', 16)) === 4 && c17.stands.length >= 4, 'island-green stadium on the 17th');
  assert.ok(c18.stands.length >= 4 && c18.tents.length >= 2 && c18.boards.some((b) => b.kind === 'score') && c18.towers.length >= 1, '18th: stands, hospitality, scoreboard, TV tower');
  assert.ok(buildGallery(getHole('championship', 0)).count > buildGallery(getHole('jungle', 0)).count, 'the major-championship venue is packed');
  const island = buildGallery(getHole('island', 2)); assert.ok(island.stands.some((s) => s.float) || island.boats.length, 'island venue: floating stands / spectator boats');
});
await test('GALLERIES: deterministic (every player sees the same gallery) and quick to build', () => {
  const h = getHole('coastal', 16), a = buildGallery(h), b = buildGallery(h);
  assert.deepEqual([...a.people], [...b.people]); assert.deepEqual(a.stands, b.stands);
  const t = performance.now(); for (let i = 0; i < 18; i++) buildGallery(getHole('championship', i)); const ms = (performance.now() - t) / 18;
  console.log(`   ~${ms.toFixed(1)} ms per hole (built once when the hole starts)`);
  assert.ok(ms < 80);
});
await test('PHYSICS UNCHANGED: galleries are not part of the hole the server simulates; shots are identical', () => {
  const h = getHole('championship', 17);
  assert.ok(!('gallery' in h) && !('people' in h), 'no crowd data in the shared hole');
  const shot = () => simulateShot(h, h.tee, { club: 'driver', angle: -1.57, power: 0.9 }, { rng: mulberry32(3), isTee: true, noError: true });
  const before = shot(); buildGallery(h); const after = shot();
  assert.deepEqual(after.path, before.path);
});

console.log(failures ? `\n${failures} tournament test(s) failed` : '\nAll tournament-atmosphere tests passed 🏟️');
process.exit(failures ? 1 : 0);
