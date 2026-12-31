// === CONTEXT ===
// Purpose:     Geometry of the dice: corners, faces, numbering and the turns that map a die onto itself.
// Decisions:   Everything is computed from the corner points, so picture and physics share one source
//              and no 3D models are needed.
//              A drawn value reaches the top by turning the numbering with one of the die's own
//              rotations (turnsTo) before the throw is shown. Swapping single numbers instead would
//              give a die whose neighbouring numbers change from throw to throw.
// Invariants:  Order of corners and faces is fixed by the code below; NUMBERS relies on it
//              (tests: opposite faces add up).
//              The d4 is read at its upper corner: "face k on top" means face k lies on the table.
// Constraints: Lengths in cm; y points up; right-handed.
// Tests:       node --test tools/test_shapes.js
// === END CONTEXT ===
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
export const length = a => Math.hypot(...a);
export const unit = a => scale(a, 1 / length(a));
export const apply = (m, v) => [dot(m[0], v), dot(m[1], v), dot(m[2], v)];   // m: 3 rows
export const rotate = (q, v) => {                                             // q: [x, y, z, w]
  const t = scale(cross(q, v), 2), c = cross(q, t);
  return [v[0] + q[3] * t[0] + c[0], v[1] + q[3] * t[1] + c[1], v[2] + q[3] * t[2] + c[2]];
};

const PHI = (1 + Math.sqrt(5)) / 2, PM = [-1, 1];
const cycle = v => [v, [v[2], v[0], v[1]], [v[1], v[2], v[0]]];
const CUBE = PM.flatMap(x => PM.flatMap(y => PM.map(z => [x, y, z])));
function kites() {                         // d10: ten corners zigzag around the middle, two poles
  const h = 0.105, c = Math.cos(Math.PI / 5), pole = h * (1 + c) / (1 - c);   // this pole height keeps the kites flat
  const ring = Array.from({ length: 10 }, (_, i) => [Math.cos(i * Math.PI / 5), i % 2 ? h : -h, Math.sin(i * Math.PI / 5)]);
  return [...ring, [0, pole, 0], [0, -pole, 0]];
}
const CORNERS = {
  4: [[1, 1, 1], [1, -1, -1], [-1, 1, -1], [-1, -1, 1]],
  6: CUBE,
  8: [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]],
  10: kites(),
  12: [...CUBE, ...PM.flatMap(a => PM.flatMap(b => cycle([0, a / PHI, b * PHI])))],
  20: PM.flatMap(a => PM.flatMap(b => cycle([0, a, b * PHI]))),
};
const RADIUS = { 4: 1.35, 6: 0.8 * Math.sqrt(3), 8: 1.15, 10: 1.2, 12: 1.2, 20: 1.2 };   // centre to corner

// Number (0-based) of each face, spread so that every corner has a similar sum. Made by tools/number_faces.js.
const NUMBERS = {
  6: [0, 3, 4, 1, 2, 5],
  8: [4, 0, 2, 6, 1, 5, 7, 3],
  10: [5, 0, 6, 8, 2, 3, 9, 4, 1, 7],
  12: [7, 10, 0, 5, 8, 2, 3, 11, 9, 6, 1, 4],
  20: [0, 4, 10, 16, 18, 14, 13, 17, 12, 11, 3, 6, 15, 7, 2, 5, 8, 1, 9, 19],
};

const EPS = 1e-6;
function faces(v) {
  const found = [];
  for (let i = 0; i < v.length; i++) for (let j = i + 1; j < v.length; j++) for (let k = j + 1; k < v.length; k++) {
    let n = unit(cross(sub(v[j], v[i]), sub(v[k], v[i]))), d = dot(n, v[i]);
    if (d < 0) { n = scale(n, -1); d = -d; }
    if (v.some(p => dot(n, p) > d + EPS) || found.some(f => dot(f.n, n) > 1 - EPS)) continue;
    const on = v.map((_, q) => q).filter(q => Math.abs(dot(n, v[q]) - d) < EPS);
    const c = scale(on.reduce((s, q) => [s[0] + v[q][0], s[1] + v[q][1], s[2] + v[q][2]], [0, 0, 0]), 1 / on.length);
    const a = unit(sub(v[on[0]], c)), b = cross(n, a);
    const angle = q => Math.atan2(dot(sub(v[q], c), b), dot(sub(v[q], c), a));
    on.sort((p, q) => angle(p) - angle(q));                 // anticlockwise seen from outside
    found.push({ n, d, c, corners: on });
  }
  return found;
}

function turns(v) {                        // all rotations that map the corners onto themselves
  const frame = (a, b) => { const x = unit(a), z = unit(cross(a, b)); return [x, cross(z, x), z]; };
  const a = v[0], b = v.find(p => length(cross(a, p)) > 1e-3), from = frame(a, b), all = [];
  for (const p of v) for (const q of v) {
    if (Math.abs(length(p) - length(a)) > EPS || Math.abs(length(q) - length(b)) > EPS
      || Math.abs(dot(p, q) - dot(a, b)) > EPS || length(cross(p, q)) < 1e-3) continue;
    const to = frame(p, q);
    const m = [0, 1, 2].map(i => [0, 1, 2].map(j => to[0][i] * from[0][j] + to[1][i] * from[1][j] + to[2][i] * from[2][j]));
    if (v.every(x => { const y = apply(m, x); return v.some(w => length(sub(w, y)) < EPS); })) all.push(m);
  }
  return all;
}

// Direction in which the number on a face stands upright.
function upright(sides, v, f) {
  let to = v[f.corners[0]];
  if (sides === 6) to = scale([0, 1, 2].map(i => v[f.corners[0]][i] + v[f.corners[1]][i]), 0.5);   // towards an edge
  if (sides === 10) to = v[f.corners.find(q => q >= 10)];                                          // towards the pole
  return unit(sub(to, f.c));
}

function build(sides) {
  const k = RADIUS[sides] / length(CORNERS[sides][0]);
  const corners = CORNERS[sides].map(p => scale(p, k));
  const list = faces(corners);
  list.forEach((f, i) => {
    f.up = upright(sides, corners, f);
    f.number = sides === 4 ? corners.findIndex((_, q) => !f.corners.includes(q)) : NUMBERS[sides]?.[i];
  });
  return { sides, corners, faces: list, turns: turns(corners), inner: list[0].d };
}
export const SHAPES = Object.fromEntries(Object.keys(CORNERS).map(s => [s, build(+s)]));

// Which face is read, and how far (degrees) it is from lying flat. q: rotation of the die.
export function topFace(shape, q) {
  const s = shape.sides === 4 ? -1 : 1;
  let best = -2, face = 0;
  shape.faces.forEach((f, i) => { const y = s * rotate(q, f.n)[1]; if (y > best) { best = y; face = i; } });
  return { face, tilt: Math.acos(Math.min(1, best)) * 180 / Math.PI };
}

// The turns of the numbering that bring `number` (0-based) to where face `face` is.
export function turnsTo(shape, number, face) {
  const from = shape.faces.find(f => f.number === number);
  return shape.turns.filter(m => dot(shape.faces[face].n, apply(m, from.n)) > 1 - EPS);
}

// The dice in the tray for one die of the throw: d100 is two d10, tens and units.
// `number` is the 0-based number of the face, `style` says how it is printed.
export function bodiesOf(die) {
  if (die.own) return [{ sides: die.sides, style: 'own', number: die.value - 1, own: die.own }];
  if (die.sides !== 100) return [{ sides: die.sides, style: 'plain', number: die.value - 1 }];
  const v = die.value % 100;               // 100 is shown as 00 and 0
  return [{ sides: 10, style: 'tens', number: Math.floor(v / 10) }, { sides: 10, style: 'units', number: v % 10 }];
}
export const label = (style, number) => style === 'tens' ? `${number}0` : String(style === 'units' ? number : number + 1);
