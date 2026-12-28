// Layout based on Harbour Town Golf Links (Sea Pines, Hilton Head Island, South Carolina):
// tournament scorecard (par 71, ~7,213 yd; holes 5 and 9 estimated from the published outward total)
// and published hole-by-hole guides. Lagoons, the Calibogue Sound shoreline, bunkers and the small
// greens are hand-placed approximations — no survey or GPS data was used.
const LIVEOAK = { off: 22, depth: 26, every: 9, kind: 'oak', p: 0.85, r: 7, h: 16 };
const PINES = { off: 24, depth: 24, every: 9, kind: 'pine', p: 0.7, r: 5, h: 22 };
const PALMETTO = { off: 26, depth: 18, every: 15, kind: 'palm', p: 0.4, r: 3.5, h: 12 };
const lagoon = (side, from, to, off, wd = 40) => ({ k: 'side', from, to, off: side * off, wd });
const SOUND = (side, from, to, off = 34) => ({ k: 'sea', from, to, off: side * off, beach: true });
export default {
  id: 'r_harbourtown', name: 'Calibogue Sound Links', emoji: '🗼', seed: 3111, level: 5, real: true,
  location: 'Hilton Head Island, South Carolina, USA', par: 71, yards: 7213, tees: 'Heritage',
  sig: { hole: 18, text: 'The 18th — a 472-yard par 4 along Calibogue Sound toward the red-and-white striped lighthouse' },
  blurb: 'A short, tight shot-maker\u2019s course: overhanging live oaks and pines, tiny greens, lagoons, plank-walled bunkers, and the 17th and 18th along Calibogue Sound under the lighthouse.',
  wind: [4, 18], greenDecel: 1.0, greenLabel: 'Bermuda (tiny greens)',
  greens: { stimp: [11, 12], firm: [1.0, 1.2], moist: [0.15, 0.35] },
  relief: { max: 2.4 }, fw: 26, base: 'rough', clearLine: 13,
  trees: [{ ...LIVEOAK, s: -1 }, { ...PINES, s: 1 }, { ...PALMETTO, s: 0 }],
  holes: [
    { name: 'Hole 1', par: 4, yds: 422, legs: [[250, 0], [172, 8]], fb: [[245, -15, 16, 8]],
      g: { w: 16, d: 20, tilt: [0, 1.2], b: [[-60, 12, 10, 5], [80, 12, 10, 5]] }, note: 'Tree-lined opener bending right to a small green.' },
    { name: 'Hole 2', par: 5, yds: 550, legs: [[270, 0], [280, -14]], fb: [[270, 16, 18, 8], [460, -14, 16, 7]], tree1: [{ d: 470, off: 14, r: 7, h: 16, kind: 'oak' }],
      g: { w: 16, d: 22, tilt: [0, 1.2], b: [[-50, 12, 10, 5], [60, 12, 10, 5]] }, note: 'Dogleg-left par 5 with trees encroaching on the lay-up.' },
    { name: 'Hole 3', par: 4, yds: 469, fb: [[260, 15, 18, 8]], g: { w: 16, d: 20, tilt: [0, 1.3], b: [[-40, 12, 10, 5], [40, 12, 10, 5]] },
      note: 'Trees line both sides; a straight drive is a must.' },
    { name: 'Hole 4', par: 3, yds: 200, fw: [], w: [{ k: 'pond', d: 110, off: 0, rx: 60, ry: 30 }],
      g: { w: 18, d: 20, tilt: [0, 1.2], b: [[-60, 12, 10, 5], [150, 12, 10, 5]] }, behind: [{ back: -14, side: 0, len: 22, w: 2, s: 'road', wall: 1 }],
      note: 'Par 3 over a lagoon to a green held up by a wooden bulkhead.' },
    { name: 'Hole 5', par: 5, yds: 570, legs: [[280, 0], [290, -12]], w: [lagoon(-1, 380, 560, 24, 34)], fb: [[280, 16, 18, 8]],
      g: { w: 16, d: 24, tilt: [-60, 1.2], b: [[80, 12, 10, 5]] }, note: 'Par 5 bending left with a lagoon along the left near the green.' },
    { name: 'Hole 6', par: 4, yds: 419, legs: [[250, 0], [169, 10]], fb: [[245, -15, 16, 8]],
      g: { w: 16, d: 22, tilt: [0, 1.3], b: [[-60, 12, 10, 5], [0, 12, 10, 5]] }, note: 'Dogleg right through the trees.' },
    { name: 'Hole 7', par: 3, yds: 195, fw: [], w: [{ k: 'pond', d: 60, off: 0, rx: 40, ry: 26 }], waste: [{ from: 80, to: 180, off: 20, w: -40, s: 'sand' }],
      g: { w: 20, d: 18, tilt: [0, 1.2], b: [[-90, 12, 10, 5]] }, note: 'Par 3 over water and a sprawling sand area to a green almost surrounded by sand.' },
    { name: 'Hole 8', par: 4, yds: 473, legs: [[280, 0], [193, -14]], w: [lagoon(-1, 100, 300, 22, 40)], tree1: [{ d: 270, off: 12, r: 7, h: 18, kind: 'oak' }],
      g: { w: 16, d: 22, tilt: [0, 1.3], b: [[-60, 12, 10, 5], [70, 12, 10, 5]] }, note: 'The toughest hole: water down the left off the tee and trees guarding the corner.' },
    { name: 'Hole 9', par: 4, yds: 341, legs: [[230, 0], [111, -6]], g: { w: 18, d: 14, tilt: [0, 1.3], b: [[0, 10, 16, 6], [170, 10, 10, 5]] },
      behind: [{ back: -8, side: 0, len: 18, w: 2, s: 'road', wall: 1 }],
      note: 'Short par 4 to a tiny, shallow heart-shaped green walled by a plank bunker in front.' },
    { name: 'Hole 10', par: 4, yds: 451, legs: [[270, 0], [181, 6]], w: [lagoon(-1, 300, 460, 24, 34)], fb: [[270, 15, 16, 8]],
      g: { w: 16, d: 22, tilt: [-60, 1.3], b: [[60, 12, 10, 5]] }, note: 'Lagoon along the left of the approach; two bunkers in the drive zone.' },
    { name: 'Hole 11', par: 4, yds: 436, legs: [[260, 0], [176, 4]], fb: [[260, -15, 16, 8]],
      g: { w: 16, d: 22, tilt: [0, 1.2], b: [[-60, 12, 10, 5], [60, 12, 10, 5]] }, note: 'Narrow par 4 framed by pines.' },
    { name: 'Hole 12', par: 4, yds: 430, legs: [[250, 0], [180, -14]], w: [lagoon(-1, 260, 430, 22, 30)],
      g: { w: 16, d: 22, tilt: [0, 1.3], b: [[60, 12, 10, 5]] }, note: 'Dogleg left with water near the green on the left.' },
    { name: 'Hole 13', par: 4, yds: 373, legs: [[230, 0], [143, -12]], tree1: [{ d: 230, off: -12, r: 7, h: 18, kind: 'oak' }],
      g: { w: 18, d: 16, shape: 'kidney', tilt: [0, 1.3], b: [[0, 12, 26, 6], [-60, 12, 12, 5], [60, 12, 12, 5]] }, behind: [{ back: -12, side: 0, len: 30, w: 2, s: 'road', wall: 1 }],
      note: 'A small green almost encircled by a horseshoe bunker framed in cypress planks; a big oak at the corner.' },
    { name: 'Hole 14', par: 3, yds: 192, fw: [], w: [{ k: 'pond', d: 130, off: 0, rx: 70, ry: 36 }],
      g: { w: 18, d: 18, tilt: [0, 1.3], b: [[60, 12, 10, 5], [160, 12, 10, 5]] }, note: 'All carry over water to a small green.' },
    { name: 'Hole 15', par: 5, yds: 588, legs: [[290, 0], [180, -8], [118, -8]], w: [lagoon(1, 400, 520, 22, 30)], fb: [[290, -15, 16, 8]],
      g: { w: 14, d: 22, tilt: [0, 1.3], b: [[-50, 11, 10, 5], [60, 11, 10, 5]] }, note: 'Long par 5 to one of the smallest greens on tour.' },
    { name: 'Hole 16', par: 4, yds: 434, legs: [[240, 0], [194, -18]], waste: [{ from: 230, to: 430, off: -14, w: 40, s: 'sand' }],
      g: { w: 16, d: 22, tilt: [0, 1.3], b: [[90, 12, 10, 5]] }, note: 'Dogleg left around a huge waste bunker that runs to the green.' },
    { name: 'Hole 17', par: 3, yds: 198, fw: [], w: [SOUND(-1, 0, 260, 30), { k: 'pond', d: 140, off: -18, rx: 40, ry: 24 }], waste: [{ from: 120, to: 220, off: -12, w: -10, s: 'sand' }],
      g: { w: 26, d: 14, rot: -10, tilt: [0, 1.2], b: [[-90, 13, 16, 6]] }, noTrees: true,
      note: 'Par 3 with water and a long, plank-faced bunker in front of a wide, shallow green; the Sound beyond.' },
    { name: 'Hole 18', par: 4, yds: 472, sig: 'lighthouse', legs: [[270, 0], [202, -8]], w: [SOUND(-1, 0, 520, 30)], noTrees: true, trees: [{ ...LIVEOAK, s: 1, off: 26 }],
      fb: [[270, 15, 18, 8]], g: { w: 18, d: 22, tilt: [-60, 1.2], b: [[90, 13, 12, 5]] },
      lm: [{ kind: 'lighthouse', green: true, back: 120, side: 10 }, { kind: 'grandstand', green: true, back: 38, side: 22 }],
      note: 'The finish along Calibogue Sound: marsh and water all down the left, the striped lighthouse behind the green.' },
  ],
};
