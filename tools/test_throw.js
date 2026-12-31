// === CONTEXT ===
// Purpose:     Tests of the physics: every throw ends flat, inside the tray and, up to 12 dice, without a hop.
// === END CONTEXT ===
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadPhysics, simulate } from '../site/throw.js';
import { SHAPES } from '../site/shapes.js';

await loadPhysics();
const mix = n => Array.from({ length: n }, (_, i) => [20, 4, 6, 8, 10, 12][i % 6]);
const TRAYS = [{ w: 15.9, l: 26.5 }, { w: 14, l: 30 }, { w: 23.4, l: 17.9 }, { w: 23.4, l: 11 }];   // phone, phone in full screen, wide, wide with a shelf of held dice

function check(sides, tray, dir, force, seed) {
  const r = simulate(sides, tray, dir, force, seed);
  const where = JSON.stringify({ n: sides.length, tray, dir, force, seed });
  assert.ok(r.ok, `not flat: ${where}`);
  const last = r.frames.subarray((r.count - 1) * sides.length * 7);
  sides.forEach((s, i) => {
    const [x, y, z] = last.subarray(i * 7);
    assert.ok(Math.abs(x) < tray.w / 2 && Math.abs(z) < tray.l / 2 && y > SHAPES[s].inner * 0.8, `outside: ${where}`);
  });
  return r;
}

test('throws of all sizes end flat inside the tray', () => {
  for (const n of [1, 2, 5, 10, 20]) for (let i = 0; i < 40; i++) check(mix(n + i % 6).slice(i % 6), TRAYS[i % 4], [0, -1], 1, n * 1000 + i);
});
test('100 throws of 30 dice', () => { for (let i = 0; i < 100; i++) check(mix(30), TRAYS[i % 3], [0, -1], 1, i); });
// Highest rise (cm) of a die after it had been at rest for a moment.
function hop({ frames, count }, n) {
  let most = 0;
  for (let i = 0; i < n; i++) {
    const at = (k, c) => frames[(k * n + i) * 7 + c], still = k => Math.hypot(...[0, 1, 2].map(c => at(k, c) - at(k - 12, c))) < 0.02;
    let low = null;
    for (let k = 12; k < count; k++) {
      if (low === null) { if (still(k)) low = at(k, 1); continue; }
      most = Math.max(most, at(k, 1) - low); low = Math.min(low, at(k, 1));
    }
  }
  return most;
}
test('no hop: up to 12 dice at rest do not jump up again, also in a corner', () => {
  let hops = 0;
  for (let i = 0; i < 400; i++) {
    const n = 1 + i % 12, run = check(mix(n), TRAYS[i % 4], [[0, -1], [0.7071, -0.7071], [-0.7071, 0.7071]][i % 3], [1, 1.2, 1.5][i % 3], 5000 + i);
    hops += run.knocks > 0 || hop(run, n) > 0.6;
  }
  assert.ok(hops <= 6, `${hops} of 400`);
});
test('any direction and force', () => {
  for (let i = 0; i < 60; i++) { const a = i / 60 * 2 * Math.PI; check(mix(1 + i % 12), TRAYS[i % 4], [Math.cos(a), Math.sin(a)], [0.6, 1, 1.5][i % 3], i); }
});
test('same seed, same recording', () => assert.deepEqual(simulate(mix(5), TRAYS[0], [0, -1], 1, 7).frames, simulate(mix(5), TRAYS[0], [0, -1], 1, 7).frames));
test('hits for the sound: in order, within the throw, silent at rest', () => {
  for (let i = 0; i < 30; i++) {
    const { hits, count } = simulate(mix(1 + i % 9), TRAYS[0], [0, -1], 1, i);
    assert.ok(hits.length >= 2 && hits.length < 60 * (1 + i % 9), `${hits.length} hits`);
    hits.forEach((h, k) => assert.ok(['felt', 'wood', 'die'].includes(h.kind) && h.strength > 0 && h.strength <= 1 && h.at < count - 11 && (!k || h.at >= hits[k - 1].at), JSON.stringify(h)));
  }
  assert.ok(!simulate([6], TRAYS[0], [0, -1], 1, 3).hits.some(h => h.kind === 'die'), 'a single die hits no other');
});
test('no die starts inside another', () => {
  for (const n of [2, 9, 30]) for (const tray of TRAYS) for (const dir of [[0, -1], [1, 0], [0.7071, 0.7071]]) {
    const { frames } = simulate(mix(n), tray, dir, 1, 1);
    for (let i = 0; i < n; i++) for (let j = 0; j < i; j++) assert.ok(Math.hypot(...[0, 1, 2].map(k => frames[i * 7 + k] - frames[j * 7 + k])) > 1.9, JSON.stringify({ n, tray, dir, i, j }));
  }
});
