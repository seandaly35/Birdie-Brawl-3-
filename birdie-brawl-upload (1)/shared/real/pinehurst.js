// Layout based on Pinehurst Resort & Country Club, Course No. 2 (Village of Pinehurst, North
// Carolina): championship scorecard (7,548 yd, par 70; holes 11–13 back-solved from the published
// inward total) and published hole-by-hole guides. Sandy waste areas, bunkers and the crowned
// greens are hand-placed approximations — no survey or GPS data was used.
const LONGLEAF = { off: 40, depth: 30, every: 9, kind: 'pine', p: 0.8, r: 5, h: 24 };
const SANDY = (side, from = 30, to = -20) => ({ from, to, off: side * 20, w: 28, s: 'native' });
// turtle-back greens: crowned centre, edges falling away into run-offs
const TB = (w, d, extra = {}) => ({ w, d, crown: 2.4, tilt: [0, 0.9], steep: 1.1, ...extra });
export default {
  id: 'r_pinehurst', name: 'Sandhills No. 2', emoji: '🌲', seed: 2808, level: 5, real: true,
  location: 'Village of Pinehurst, North Carolina, USA', par: 70, yards: 7536, tees: 'Championship',
  sig: { hole: 5, text: 'The 5th — a 588-yard par 5 to a famously crowned, upturned-saucer green' },
  blurb: 'Donald Ross\u2019s sandhills masterpiece: no rough, just fairways running into sandy waste and wiregrass under longleaf pines, and crowned turtle-back greens that shed anything not struck perfectly.',
  wind: [2, 12], greenDecel: 1.0, greenLabel: 'Bermuda (crowned & firm)',
  greens: { stimp: [12, 13], firm: [1.2, 1.4], moist: [0.05, 0.2] },
  relief: { max: 3.0 }, fw: 36, base: 'rough',
  trees: [{ ...LONGLEAF, s: -1 }, { ...LONGLEAF, s: 1 }],
  waste: [SANDY(1), SANDY(-1)],
  holes: [
    { name: 'Hole 1', par: 4, yds: 395, legs: [[250, 0], [145, 8]], fb: [[250, -20, 16, 8]],
      g: TB(22, 26, { b: [[-70, 15, 10, 5]] }), note: 'A calm opener bending right, but the crowned green introduces what is coming.' },
    { name: 'Hole 2', par: 4, yds: 500, legs: [[290, 0], [210, 12]], fb: [[290, -21, 18, 8], [440, 14, 12, 6]],
      g: TB(22, 28, { b: [[60, 15, 12, 6]] }), note: 'Long dogleg right; the fairway funnels drives left; green sheds shots in every direction.' },
    { name: 'Hole 3', par: 4, yds: 387, legs: [[220, 0], [167, -14]], fb: [[225, 20, 20, 8]],
      g: TB(18, 22, { b: [[-40, 13, 10, 5]] }), note: 'Short dogleg left to a small, steeply crowned green.' },
    { name: 'Hole 4', par: 4, yds: 528, legs: [[300, 0], [228, -10]], hill: [{ from: 200, to: 420, m: 2 }], fb: [[300, 20, 22, 9]],
      g: TB(22, 28, { b: [[-60, 15, 12, 6], [80, 15, 10, 5]] }), note: 'A par 5 for members played as a long downhill par 4.' },
    { name: 'Hole 5', par: 5, yds: 588, sig: 'crown', legs: [[300, 0], [288, -14]], fb: [[300, 21, 22, 9], [470, -16, 14, 7]],
      g: TB(20, 26, { crown: 3, tilt: [-60, 1.1], b: [[-80, 14, 10, 5]] }), note: 'Dogleg-left par 5 to one of the most severe upturned-saucer greens.' },
    { name: 'Hole 6', par: 3, yds: 216, g: TB(22, 26, { b: [[-40, 15, 12, 6], [50, 15, 12, 6]] }), note: 'Long par 3 between bunkers to a crowned green.' },
    { name: 'Hole 7', par: 4, yds: 426, legs: [[250, 0], [176, 18]], fb: [[230, 12, 30, 12, 30]],
      g: TB(20, 24, { b: [[60, 14, 12, 6]] }), note: 'Dogleg right around a big sandy waste area in the corner.' },
    { name: 'Hole 8', par: 4, yds: 492, legs: [[290, 0], [202, 10]], hill: [{ from: 380, to: 480, up: true, m: 2 }],
      g: TB(20, 26, { b: [[90, 14, 10, 5]] }), note: 'Long par 4 bending right, uphill at the finish.' },
    { name: 'Hole 9', par: 3, yds: 184, g: TB(18, 24, { b: [[-30, 13, 12, 6], [40, 13, 12, 6], [170, 13, 10, 5]] }), note: 'Short par 3 to a narrow green that falls away on all sides.' },
    { name: 'Hole 10', par: 5, yds: 617, legs: [[300, 0], [317, -8]], fb: [[300, 21, 24, 9], [420, -16, 40, 12, 10]],
      g: TB(22, 26, { b: [[80, 14, 10, 5]] }), note: 'The longest hole: a slight dogleg left with a big waste bunker in the lay-up area.' },
    { name: 'Hole 11', par: 4, yds: 483, legs: [[290, 0], [193, 6]], fb: [[290, -20, 20, 8]],
      g: TB(20, 26, { b: [[-60, 14, 12, 6]] }), note: 'Long par 4 with sandy scrub either side.' },
    { name: 'Hole 12', par: 4, yds: 484, legs: [[290, 0], [194, -4]], fb: [[280, 19, 20, 8]],
      g: TB(20, 26, { b: [[60, 14, 12, 6], [-80, 14, 10, 5]] }), note: 'Straightaway par 4 to a tightly crowned green.' },
    { name: 'Hole 13', par: 4, yds: 382, legs: [[230, 0], [152, -8]], hill: [{ from: 300, to: 380, up: true, m: 2.4 }], fb: [[220, 18, 22, 10]],
      g: TB(18, 22, { b: [[-40, 13, 12, 6], [40, 13, 10, 5]] }), note: 'Shorter uphill par 4 to an elevated, crowned green.' },
    { name: 'Hole 14', par: 4, yds: 472, legs: [[280, 0], [192, -6]], hill: [{ from: 340, to: 470, up: true, m: 2 }],
      g: TB(22, 26, { b: [[-60, 14, 12, 6], [70, 14, 12, 6]] }), note: 'Long par 4 climbing gently to the green.' },
    { name: 'Hole 15', par: 3, yds: 197, g: TB(20, 24, { crown: 2.8, b: [[-40, 14, 12, 6], [40, 14, 12, 6]] }), note: 'Par 3 to a severely crowned green.' },
    { name: 'Hole 16', par: 4, yds: 530, legs: [[300, 0], [230, -8]], w: [{ k: 'pond', d: 80, off: -30, rx: 40, ry: 30 }], fb: [[300, 20, 22, 9], [430, -16, 40, 12, 10]],
      g: TB(22, 28, { b: [[60, 15, 12, 6]] }), note: 'A pond off the tee, then a long approach on a par 4 that plays like a par 5.' },
    { name: 'Hole 17', par: 3, yds: 207, g: TB(24, 22, { b: [[-30, 14, 14, 6], [30, 14, 14, 6], [160, 13, 10, 5]] }), note: 'Par 3 to a green ringed by bunkers.' },
    { name: 'Hole 18', par: 4, yds: 448, legs: [[260, 0], [188, 12]], hill: [{ from: 300, to: 440, up: true, m: 2.4 }], fb: [[255, -18, 22, 9]],
      g: TB(22, 26, { b: [[-60, 14, 12, 6], [70, 14, 10, 5]] }), lm: [{ kind: 'clubhouse', green: true, back: 70, side: 0 }],
      note: 'Uphill dogleg right home to the clubhouse.' },
  ],
};
