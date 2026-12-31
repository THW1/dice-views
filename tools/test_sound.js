// === CONTEXT ===
// Purpose:     Tests of the computed sounds: clean start and end, full range, for every skin.
// === END CONTEXT ===
import test from 'node:test';
import assert from 'node:assert/strict';
import { KINDS, samples } from '../site/sound.js';
import { SKINS } from '../site/skins.js';

const RATE = 48000;
const bright = x => { let d = 0, e = 0; for (let i = 1; i < x.length; i++) { d += (x[i] - x[i - 1]) ** 2; e += x[i] ** 2; } return d / e; };

test('sounds start and end at zero and use the full range', () => {
  for (const { sound } of Object.values(SKINS)) for (const k of KINDS) {
    const x = samples(sound[k], RATE), peak = Math.max(...x.map(Math.abs));
    assert.ok(x.every(Number.isFinite) && Math.abs(peak - 1) < 1e-6, k);
    assert.ok(Math.abs(x[0]) < 0.05 && Math.abs(x.at(-1)) < 0.01, k);
  }
});
test('classic: felt is dull, wood brighter, die on die brightest', () => {
  const [felt, wood, die] = ['felt', 'wood', 'die'].map(k => bright(samples(SKINS.classic.sound[k], RATE)));
  assert.ok(felt < wood && wood < die, [felt, wood, die].join());
});
