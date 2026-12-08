// The Birdie Cup — team match-play formats. Shared by server and client.
// To add a format: add an entry here, then teach server/cup.js how to score it.

export const CUP_NAME = 'The Birdie Cup';
export const TEAMS = {
  R: { id: 'R', name: 'Team Red', short: 'RED', color: '#ff4757', dark: '#b3202d', emoji: '🔴' },
  B: { id: 'B', name: 'Team Blue', short: 'BLUE', color: '#1e90ff', dark: '#0b4f9c', emoji: '🔵' },
};

// type: 'pairs'   → teams split into pairs (a single if odd), pair vs pair
//       'singles' → every player vs one opponent
//       'team'    → whole team vs whole team, one match
export const CUP_FORMATS = {
  fourball: {
    id: 'fourball', name: 'Fourball', sub: 'Best ball', icon: '🤝', type: 'pairs',
    rules: 'Everyone plays their own ball. Your side’s best score on each hole counts. Lowest score wins the hole, ties are halved.',
  },
  foursomes: {
    id: 'foursomes', name: 'Foursomes', sub: 'Alternate shot', icon: '🔁', type: 'pairs', shared: true,
    rules: 'Partners share ONE ball and take turns hitting it — the game tells you whose shot it is. Lowest score wins the hole.',
  },
  scramble: {
    id: 'scramble', name: 'Scramble', sub: 'Pick the best shot', icon: '🎯', type: 'pairs', scramble: true,
    rules: 'Both partners hit, then pick the best ball. Everyone plays the next shot from there. Lowest team score wins the hole.',
  },
  singles: {
    id: 'singles', name: 'Singles', sub: 'Head-to-head', icon: '⚔️', type: 'singles',
    rules: 'Every player goes one-on-one against an opponent. Each match is worth a point for your team.',
  },
  ctp: {
    id: 'ctp', name: 'Closest to the Pin', sub: 'One swing per attempt', icon: '📍', type: 'team', ctp: true,
    rules: 'Every player gets one shot per attempt. The team with the closest ball wins the attempt.',
  },
  longest: {
    id: 'longest', name: 'Longest Drive', sub: 'Grip it and rip it', icon: '💥', type: 'team', drive: true,
    rules: 'Every player gets one drive per attempt. The longest drive that stays in bounds wins the attempt.',
  },
  stroke: {
    id: 'stroke', name: 'Stroke Play', sub: 'Every stroke counts', icon: '🧮', type: 'team',
    rules: 'Everyone plays their own ball and every stroke counts: the team with the lower combined score wins the hole.',
  },
  knockout: {
    id: 'knockout', name: 'Team Knockout', sub: 'Worst score is out', icon: '🥊', type: 'team', knockout: true,
    rules: 'The worst score on each hole is knocked out. The team that still has golfers standing wins.',
  },
  playoff: {
    id: 'playoff', name: 'Sudden-Death Playoff', sub: 'Next hole wins it all', icon: '⚡', type: 'team', playoff: true,
    rules: 'The Cup is tied! Team best ball — the first team to win a hole lifts the Cup.',
  },
};

export const CUP_PRESETS = {
  full: { id: 'full', name: 'Full Cup', blurb: 'Fourball → Foursomes → Scramble → Singles → Long Drive → 🏆 Closest to the Pin finale', formats: ['fourball', 'foursomes', 'scramble', 'singles', 'longest', 'ctp'] },
  classic: { id: 'classic', name: 'Ryder Classic', blurb: 'The four traditional sessions, ending with Singles', formats: ['fourball', 'foursomes', 'scramble', 'singles'] },
  quick: { id: 'quick', name: 'Quick Cup', blurb: 'Three rounds — about 15 minutes', formats: ['fourball', 'foursomes', 'singles'] },
  chaos: { id: 'chaos', name: 'Chaos Cup', blurb: 'Six random formats incl. Stroke Play & Knockout. Singles near the end; Long Drive then Closest to the Pin always close it out.', random: true },
};
export const CUP_HOLE_OPTIONS = [1, 2, 3, 5];

export function presetFormats(presetId, rng = Math.random) {
  const p = CUP_PRESETS[presetId] || CUP_PRESETS.full;
  if (!p.random) return [...p.formats];
  const pool = ['fourball', 'foursomes', 'scramble', 'ctp', 'longest', 'stroke', 'knockout'];
  for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
  return finaleOrder([...pool.slice(0, 5), 'singles']);
}
// The Cup always finishes with the two bonus events: Longest Drive, then the Closest to the Pin finale.
export function finaleOrder(list) {
  const rest = list.filter((f) => f !== 'ctp' && f !== 'longest');
  if (list.includes('longest')) rest.push('longest');
  if (list.includes('ctp')) rest.push('ctp');
  return rest;
}

// "Red 2 UP", "All square", "Red wins 3&2"
export function matchStatus(m, totalHoles) {
  const lead = m.up > 0 ? 'R' : m.up < 0 ? 'B' : null;
  const n = Math.abs(m.up);
  if (m.decided) {
    if (m.result === 'H') return 'Halved';
    const rem = totalHoles - m.thru;
    const fmt = CUP_FORMATS[m.format];
    if (fmt?.knockout || fmt?.playoff || fmt?.type === 'team') return `${TEAMS[m.result].short} wins`;
    return `${TEAMS[m.result].short} wins ${rem > 0 ? `${n}&${rem}` : `${n} UP`}`;
  }
  if (!m.thru) return 'All square';
  if (!lead) return `All square thru ${m.thru}`;
  return `${TEAMS[lead].short} ${n} UP thru ${m.thru}`;
}
