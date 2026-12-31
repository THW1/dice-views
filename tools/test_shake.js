// === CONTEXT ===
// Purpose:     Tests of the shake detection with made-up signals at 60 readings per second.
// === END CONTEXT ===
import test from 'node:test';
import assert from 'node:assert/strict';
import { ShakeDetector } from '../site/shake.js';

function run(signal, seconds, withGravity) {
  const d = new ShakeDetector(), out = [];
  for (let t = 0; t < seconds * 1000; t += 1000 / 60) {
    const x = signal(t / 1000), r = withGravity ? d.feed(t, null, { x, y: 9.81, z: 0 }) : d.feed(t, { x, y: 0, z: 0 });
    if (r) out.push({ ...r, t });
  }
  return out;
}
const shake = (strength, hz = 4) => t => (t > 0.5 && t < 2 ? strength * Math.sin(2 * Math.PI * hz * t) : 0);

for (const gravity of [false, true]) test(`shaking starts once and ends after it stops, ${gravity ? 'with' : 'without'} gravity in the signal`, () => {
  const out = run(shake(25), 4, gravity);
  assert.deepEqual(out.map(o => o.type), ['start', 'end']);
  assert.ok(out[0].t < 1300 && out[1].t > 1900 && out[1].t < 2600, JSON.stringify(out));
});
test('harder shaking throws harder, within limits', () => {
  const force = s => run(shake(s), 4)[1].force;
  assert.ok(force(15) < force(30));
  assert.ok(force(200) <= 1.5 && force(12) >= 0.7);
});
test('endless shaking throws after three seconds', () => assert.deepEqual(run(t => 25 * Math.sin(25 * t), 4).slice(0, 2).map(o => o.type), ['start', 'end']));
test('walking, a bump and a slow swing are no shake', () => {
  assert.deepEqual(run(t => 5 * Math.sin(12 * t), 5), []);
  assert.deepEqual(run(t => (t > 1 && t < 1.05 ? 40 : t >= 1.05 && t < 1.1 ? -30 : 0), 3), []);
  assert.deepEqual(run(t => 14 * Math.sin(2 * Math.PI * 0.5 * t), 5), []);
});
test('missing readings are ignored', () => assert.equal(new ShakeDetector().feed(0, null, null), null));
