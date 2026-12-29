// Ground geometry, in metres. The striker is at (0, 0) and the bowler's end is +y.
// +x is always the OFF side; the view mirrors it for left-handers.
export const CENTRE = { x: 0, y: 10 };
export const RADIUS = 66;
export const CIRCLE = 27.4;
export const PITCH = 20;

export const ZONES = {
  third: { name: 'Third', angle: 142 },
  point: { name: 'Point', angle: 92 },
  covers: { name: 'Covers', angle: 48 },
  straight: { name: 'Straight', angle: 0 },
  midwicket: { name: 'Midwicket', angle: -48 },
  square: { name: 'Square leg', angle: -92 },
  fine: { name: 'Fine leg', angle: -142 },
};

export const rad = (deg) => (deg * Math.PI) / 180;
export const along = (angle, d) => ({ x: Math.sin(rad(angle)) * d, y: Math.cos(rad(angle)) * d });
export const angleOf = (p) => (Math.atan2(p.x, p.y) * 180) / Math.PI;
export const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
export const angleGap = (a, b) => Math.abs(((a - b + 540) % 360) - 180);

/** Distance from the striker to the rope in a direction. */
export function ropeDistance(angle) {
  const c = Math.cos(rad(angle)) * CENTRE.y;
  return c + Math.sqrt(c * c + RADIUS ** 2 - CENTRE.y ** 2);
}

export const outsideCircle = (p) =>
  Math.hypot(p.x, p.y - Math.max(0, Math.min(PITCH, p.y))) > CIRCLE;

export const SPOTS = {
  'First slip': [2.6, -14], 'Second slip': [4.6, -13.4], Gully: [10, -9],
  'Leg slip': [-4, -12], 'Silly point': [4, 1.5], 'Short leg': [-4, 1.5],
  'Backward point': [22, -9], Point: [25, 1], 'Cover point': [24, 8], Cover: [22, 16],
  'Extra cover': [20, 28], 'Mid-off': [11, 41], 'Mid-on': [-11, 41],
  Midwicket: [-22, 16], 'Square leg': [-25, 1], 'Backward square': [-22, -9],
  'Short fine leg': [-14, -19], 'Short third': [14, -19],
  Third: [31, -44], 'Deep backward point': [57, -18], 'Deep point': [62, 4],
  'Deep cover': [57, 32], 'Deep extra cover': [44, 52], 'Long-off': [22, 68],
  'Straight hit': [0, 72], 'Long-on': [-22, 68], 'Cow corner': [-42, 54],
  'Deep midwicket': [-56, 34], 'Deep square leg': [-62, 4],
  'Deep backward square': [-57, -18], 'Fine leg': [-31, -44],
};
const at = (n) => ({ x: SPOTS[n][0], y: SPOTS[n][1] });
export function nameSpot(p) {
  let best = '', d = Infinity;
  for (const n in SPOTS) {
    const e = dist(p, at(n));
    if (e < d) [best, d] = [n, e];
  }
  return best;
}

// Each lists nine fielders, boundary riders first in order of importance: when the
// powerplay limits the deep, the later ones are brought up to the circle.
const P = {
  standard: ['Balanced', 'Deep midwicket', 'Deep cover', 'Long-on', 'Third', 'Backward point', 'Extra cover', 'Mid-off', 'Square leg', 'Short fine leg'],
  attack: ['Attacking', 'Third', 'Deep square leg', 'First slip', 'Second slip', 'Backward point', 'Cover', 'Mid-off', 'Mid-on', 'Midwicket'],
  ring: ['Save the single', 'Deep midwicket', 'Backward point', 'Cover point', 'Cover', 'Mid-off', 'Mid-on', 'Midwicket', 'Square leg', 'Short third'],
  death: ['Protect the rope', 'Long-on', 'Deep midwicket', 'Long-off', 'Deep point', 'Deep square leg', 'Cover', 'Short third', 'Midwicket', 'Short fine leg'],
  short: ['Short-ball trap', 'Deep square leg', 'Deep midwicket', 'Fine leg', 'Third', 'Deep point', 'Backward point', 'Extra cover', 'Mid-off', 'Midwicket'],
  wide: ['Wide of off', 'Deep point', 'Deep cover', 'Third', 'Long-off', 'Deep midwicket', 'Backward point', 'Extra cover', 'Mid-on', 'Square leg'],
  spin: ['Spin web', 'Deep midwicket', 'Long-on', 'Long-off', 'Deep cover', 'First slip', 'Backward point', 'Extra cover', 'Midwicket', 'Square leg'],
};
export const PRESETS = Object.fromEntries(
  Object.entries(P).map(([k, [name, ...spots]]) => [k, { name, spots }]));

export function pullIn(p) {
  const q = { ...p };
  const origin = { x: 0, y: Math.max(0, Math.min(PITCH, p.y)) };
  const d = dist(p, origin);
  q.x = origin.x + ((p.x - origin.x) / d) * (CIRCLE - 1);
  q.y = origin.y + ((p.y - origin.y) / d) * (CIRCLE - 1);
  return q;
}

export function buildField(key, maxOut) {
  let out = 0;
  return PRESETS[key].spots.map(at).map((p) => (outsideCircle(p) && ++out > maxOut ? pullIn(p) : p));
}

export function keeperSpot(kind) {
  return kind === 'spin' ? { x: 0.4, y: -2 } : { x: 0.8, y: -14 };
}

export function clampToGround(p) {
  const d = dist(p, CENTRE), max = RADIUS - 1.5;
  const k = d > max ? max / d : 1;
  return { x: CENTRE.x + (p.x - CENTRE.x) * k, y: CENTRE.y + (p.y - CENTRE.y) * k };
}

/** Returns the reason a field is illegal, or null. */
export function fieldProblem(field, maxOut) {
  const out = field.filter(outsideCircle).length;
  if (out > maxOut) return `${out} fielders outside the circle; only ${maxOut} allowed.`;
  const leg = field.filter((p) => p.x < 0);
  if (leg.length > 5) return `${leg.length} fielders on the leg side; only 5 allowed.`;
  if (leg.filter((p) => p.y < 0).length > 2) return 'Only 2 fielders allowed behind square on the leg side.';
  if (field.some((p) => Math.abs(p.x) < 1.6 && p.y > -1 && p.y < 21)) return 'Fielders cannot stand on the pitch.';
  return null;
}
