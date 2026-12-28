// Layout based on the West Course at Winged Foot Golf Club (Mamaroneck, New York): championship
// scorecard (7,477 yd, par 70; holes 11–14 back-solved from the published inward total) and
// published hole-by-hole guides. Bunkers, the small elevated greens and the creek are hand-placed
// approximations — no survey or GPS data was used.
const OAKS = { off: 30, depth: 30, every: 9, kind: 'oak', p: 0.8, r: 6.5, h: 22 };
const ELMS = { off: 32, depth: 26, every: 11, kind: 'elm', p: 0.6, r: 6, h: 24 };
// Tillinghast greens: small, raised, pear-shaped, with deep bunkers hugging both sides
const WF = (w, d, extra = {}) => ({ w, d, tilt: [0, 1.5], falseFront: 1.4, b: [[-55, d / 2 + 5, 16, 7], [55, d / 2 + 5, 16, 7]], ...extra });
export default {
  id: 'r_wingedfoot', name: 'Mamaroneck West', emoji: '🪽', seed: 3515, level: 5, real: true,
  location: 'Mamaroneck, New York, USA', par: 70, yards: 7477, tees: 'Championship',
  sig: { hole: 10, text: 'The 10th, "Pulpit" — a 214-yard par 3 to a raised green between deep bunkers, the clubhouse behind' },
  blurb: 'A. W. Tillinghast\u2019s "man-sized" course: tree-lined par 4s, deep bunkers clinging to small, raised, pear-shaped greens, and a punishing finishing stretch.',
  wind: [2, 12], greenDecel: 1.0, greenLabel: 'Bent / poa (very fast)',
  greens: { stimp: [13, 14], firm: [1.15, 1.35], moist: [0.1, 0.25] },
  relief: { max: 3.0 }, fw: 28, base: 'rough',
  trees: [{ ...OAKS, s: -1 }, { ...ELMS, s: 1 }],
  waste: [{ from: 40, to: -30, off: 20, w: 12, s: 'deep' }, { from: 40, to: -30, off: -20, w: 12, s: 'deep' }],
  holes: [
    { name: 'Genesis', par: 4, yds: 451, legs: [[270, 0], [181, 4]], g: WF(18, 28, { tilt: [0, 1.7] }), note: 'Flat drive, but a diabolical green sloping hard from back to front.' },
    { name: 'Elm', par: 4, yds: 484, legs: [[290, 0], [194, -6]], tree1: [{ d: 478, off: 26, r: 9, h: 28, kind: 'elm' }], fb: [[280, 16, 20, 9]],
      g: WF(18, 26), note: 'Long par 4; a great elm stands sentinel beside the green.' },
    { name: 'Pinnacle', par: 3, yds: 243, elev: -4, g: WF(20, 28), note: 'Long par 3 up to a raised green.' },
    { name: 'Sound View', par: 4, yds: 467, legs: [[260, 0], [207, 14]], fb: [[255, -16, 22, 9]],
      g: WF(18, 26), note: 'Dogleg right toward a view of Long Island Sound on a clear day.' },
    { name: 'Long Lane', par: 4, yds: 502, legs: [[300, 0], [202, -6]], fb: [[290, 16, 22, 9]],
      g: WF(18, 28, { b: [[-50, 19, 18, 7], [60, 19, 14, 6], [170, 16, 10, 5]] }), note: 'A par 5 for members played as a long par 4.' },
    { name: 'El', par: 4, yds: 321, legs: [[210, 0], [111, 20]], g: WF(16, 22, { b: [[-60, 16, 14, 7], [0, 16, 12, 6], [60, 16, 14, 7]] }),
      note: 'Short dogleg right to a tiny green tucked behind three bunkers.' },
    { name: 'Babe-in-the-Woods', par: 3, yds: 162, g: WF(20, 22, { b: [[-50, 16, 16, 7], [50, 16, 16, 7], [180, 15, 10, 5]] }), note: 'Short par 3 in the trees, almost encircled by sand.' },
    { name: 'Arena', par: 4, yds: 490, legs: [[290, 0], [200, 12]], fb: [[280, -16, 22, 9]],
      g: WF(18, 26), note: 'Long dogleg right into a natural bowl.' },
    { name: 'Meadow', par: 5, yds: 565, legs: [[290, 0], [275, -10]], fb: [[300, 16, 22, 9], [460, -14, 20, 8]],
      g: WF(20, 28), lm: [{ kind: 'clubhouse', green: true, back: 80, side: 30 }], note: 'The front-nine par 5, bending left back toward the clubhouse.' },
    { name: 'Pulpit', par: 3, yds: 214, sig: 'pulpit', elev: -2, g: WF(20, 26, { tilt: [0, 1.8], b: [[-55, 18, 18, 8], [55, 18, 18, 8], [180, 16, 10, 5]] }),
      lm: [{ kind: 'clubhouse', green: true, back: 70, side: 0 }], note: 'Raised green between deep bunkers; out of bounds and the clubhouse just beyond.' },
    { name: 'Billabong', par: 4, yds: 396, legs: [[240, 0], [156, -6]], g: WF(18, 24), note: 'Shorter par 4 with a ditch short of the green.', w: [{ k: 'creek', d: 330, span: 50, wd: 4 }] },
    { name: 'Cape', par: 5, yds: 615, legs: [[290, 0], [325, 16]], fb: [[290, -16, 22, 9], [460, 14, 22, 8]],
      g: WF(20, 28), note: 'Long par 5 doglegging right like a cape hole.' },
    { name: 'High Noon', par: 3, yds: 212, g: WF(20, 26), note: 'Par 3 to a green squeezed by bunkers.' },
    { name: 'Shore', par: 4, yds: 458, legs: [[270, 0], [188, -8]], fb: [[270, 16, 22, 9]],
      g: WF(18, 26), note: 'Dogleg left to a bunkered green.' },
    { name: 'Pyramids', par: 4, yds: 426, legs: [[260, 0], [166, -10]], w: [{ k: 'creek', d: 225, span: 60, wd: 5 }],
      g: WF(18, 26, { ridge: 3 }), note: 'A creek crosses the fairway; the start of a grinding five-hole finish.' },
    { name: 'Hells Bells', par: 4, yds: 498, legs: [[280, 0], [218, -18]], fb: [[270, 18, 22, 9]],
      g: WF(18, 28), note: 'A par 5 for members played as a long dogleg-left par 4.' },
    { name: 'Well-Well', par: 4, yds: 504, legs: [[300, 0], [204, 6]], fb: [[290, -16, 22, 9], [305, 16, 20, 9]],
      g: WF(18, 26), note: 'Another very long par 4 with bunkers at the landing area.' },
    { name: 'Revelations', par: 4, yds: 469, legs: [[270, 0], [199, -10]], hill: [{ from: 360, to: 465, up: true, m: 2 }], fb: [[270, 17, 20, 9]],
      g: WF(18, 28, { tiers: 1, tierH: 6 }), lm: [{ kind: 'grandstand', green: true, back: 44, side: 0 }, { kind: 'clubhouse', green: true, back: 90, side: 0 }],
      note: 'Dogleg left to a two-level green below the clubhouse — the scene of many dramatic finishes.' },
  ],
};
