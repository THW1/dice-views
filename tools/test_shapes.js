// === CONTEXT ===
// Purpose:     Tests of the dice geometry and of the promise "the drawn value ends on top".
// === END CONTEXT ===
import test from 'node:test';
import assert from 'node:assert/strict';
import { SHAPES, dot, apply, length, sub, turnsTo, topFace, bodiesOf, label, unit } from '../site/shapes.js';

const rows = q => { const [x, y, z, w] = q; return [[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)], [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)], [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]]; };

test('faces, turns and numbers are complete', () => {
  for (const [s, turns] of [[4, 12], [6, 24], [8, 24], [10, 10], [12, 60], [20, 60]]) {
    const shape = SHAPES[s];
    assert.equal(shape.faces.length, s);
    assert.equal(shape.turns.length, turns);
    assert.deepEqual(shape.faces.map(f => f.number).sort((a, b) => a - b), Array.from({ length: s }, (_, i) => i));
  }
});
test('opposite faces add up like on real dice', () => {
  for (const s of [6, 8, 10, 12, 20]) for (const f of SHAPES[s].faces) {
    const g = SHAPES[s].faces.find(x => dot(x.n, f.n) < -1 + 1e-6);
    assert.equal(f.number + g.number + 2, s + 1);
  }
});
test('every number can be turned to every face, and the body keeps its shape', () => {
  for (const shape of Object.values(SHAPES)) for (let number = 0; number < shape.sides; number++) for (let face = 0; face < shape.sides; face++) {
    const found = turnsTo(shape, number, face);
    assert.ok(found.length > 0);
    for (const m of found) {
      const now = shape.faces.find(f => dot(apply(m, f.n), shape.faces[face].n) > 1 - 1e-6);
      assert.equal(now.number, number);
      for (const c of shape.corners) assert.ok(shape.corners.some(p => length(sub(p, apply(m, c))) < 1e-6));
    }
  }
});
test('the face on top is found for any rotation', () => {
  for (const shape of Object.values(SHAPES)) for (let i = 0; i < 50; i++) {
    const v = [0, 0, 0, 0].map(() => Math.random() - 0.5), l = Math.hypot(...v), q = v.map(x => x / l);
    const { face, tilt } = topFace(shape, q), s = shape.sides === 4 ? -1 : 1, m = rows(q);
    const heights = shape.faces.map(f => s * apply(m, f.n)[1]);
    assert.ok(Math.abs(Math.max(...heights) - heights[face]) < 1e-9);
    assert.ok(Math.abs(Math.cos(tilt * Math.PI / 180) - heights[face]) < 1e-9);
  }
});
test('d4 is read at its upper corner', () => {
  for (const f of SHAPES[4].faces) assert.ok(dot(unit(SHAPES[4].corners[f.number]), f.n) < -0.99);
});
test('d100 as tens and units', () => {
  const read = value => bodiesOf({ sides: 100, value }).map(b => label(b.style, b.number));
  assert.deepEqual([read(100), read(7), read(70), read(99)], [['00', '0'], ['00', '7'], ['70', '0'], ['90', '9']]);
  assert.equal(label('plain', bodiesOf({ sides: 10, value: 10 })[0].number), '10');
});
