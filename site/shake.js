// === CONTEXT ===
// Purpose:     Recognises shaking of the phone: "start" while the dice rattle, "end" when they are thrown.
// Decisions:   The throw comes when the shaking stops, like letting go of a dice cup, not at its first jerk.
//              A shake needs several changes of direction; a single bump (putting the phone down) is none.
//              Shaking sets direction and force of the throw, never the result.
// Constraints: Accelerations in m/s2. Safari on iOS gives motion data only after requestPermission(),
//              called directly from a tap, and only on https. Reports say it asks again per page load.
//              Pages inside a frame of another site (such as a claude.ai artifact) get no motion data.
// Limitations: Thresholds were set with made-up signals. Tried and liked on one iPhone in Safari; Android and
//              the iPhone's home screen are untried.
// Tests:       node --test tools/test_shake.js
// === END CONTEXT ===
const STRONG = 11, CALM = 4;               // m/s2, without gravity
const SWINGS = 3, WITHIN = 900;            // so many changes of direction within so many ms
const CALM_FOR = 220, LONGEST = 3000;      // ms

export class ShakeDetector {
  constructor() { this.gravity = null; this.reset(); }
  reset() { this.swings = []; this.last = null; this.active = false; this.peak = 0; this.calmSince = null; }

  // One reading; time in ms, `a` without gravity if known, else `g` with gravity.
  // Returns null, { type: 'start' } or { type: 'end', force }.
  feed(time, a, g) {
    if (!a || a.x == null) {
      if (!g || g.x == null) return null;
      this.gravity ??= { ...g };
      for (const k of ['x', 'y', 'z']) this.gravity[k] += 0.1 * (g[k] - this.gravity[k]);     // slow part = gravity
      a = { x: g.x - this.gravity.x, y: g.y - this.gravity.y, z: g.z - this.gravity.z };
    }
    const size = Math.hypot(a.x, a.y, a.z);
    if (size > STRONG) {
      if (!this.last || a.x * this.last.x + a.y * this.last.y + a.z * this.last.z < 0) this.swings.push(time);
      this.last = a;
    }
    this.swings = this.swings.filter(t => time - t < WITHIN);
    if (!this.active) {
      if (this.swings.length < SWINGS) return null;
      Object.assign(this, { active: true, since: time, peak: size, calmSince: null });
      return { type: 'start' };
    }
    this.peak = Math.max(this.peak, size);
    if (size > CALM) this.calmSince = null; else this.calmSince ??= time;
    if ((this.calmSince === null || time - this.calmSince < CALM_FOR) && time - this.since < LONGEST) return null;
    const force = Math.max(0.7, Math.min(1.5, this.peak / 25));
    this.reset();
    return { type: 'end', force };
  }
}

// Asks where asking is needed. Must run directly in a tap. Returns true if motion data may be read.
export async function allowMotion() {
  if (typeof DeviceMotionEvent === 'undefined') return false;
  if (typeof DeviceMotionEvent.requestPermission !== 'function') return true;
  try { return await DeviceMotionEvent.requestPermission() === 'granted'; } catch { return false; }
}
export const mustAsk = () => typeof DeviceMotionEvent !== 'undefined' && typeof DeviceMotionEvent.requestPermission === 'function';

// Starts listening. `on` gets the results of feed(). `silent` is called if no reading arrives (no sensor).
export function listen(on, silent) {
  const detector = new ShakeDetector();
  let heard = false;
  const handler = e => {
    const { acceleration: a, accelerationIncludingGravity: g } = e;
    if (a?.x != null || g?.x != null) heard = true;
    const result = detector.feed(performance.now(), a, g);
    if (result) on(result);
  };
  addEventListener('devicemotion', handler);
  const timer = setTimeout(() => { if (!heard) { stop(); silent(); } }, 1500);
  function stop() { clearTimeout(timer); removeEventListener('devicemotion', handler); }
  return stop;
}
