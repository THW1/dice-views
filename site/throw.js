// === CONTEXT ===
// Purpose:     Simulates one throw completely and returns it as a recording for tray.js to play.
// Decisions:   The physics gets shapes and a direction, never the drawn values. It may therefore repeat
//              or nudge a throw as it likes without touching the odds.
//              Dice that lean or lie on others are normal (every second throw of ten dice). They get a
//              small knock from below, as if someone taps the tray; if that fails, a new throw is made.
//              Hits for the sound are read from sudden changes of speed. Rapier's contact events would name
//              every touch, also those of a die rolling along.
//              Rapier instead of cannon-es: cannon-es let 36 of 60 throws of ten dice shake for over 8 s
//              and is not maintained. Rapier is loaded late because it is 1.6 MB.
// Constraints: Lengths in cm, seconds, so gravity is 981. y points up, the viewer sits at +z.
// Invariants:  Same input and same seed give the same recording (tests rely on it).
//              Math.random is enough here: this decides how a throw looks, not its result.
// Tests:       node --test tools/test_throw.js
// === END CONTEXT ===
import { SHAPES, scale, topFace } from './shapes.js';

const STEP = 1 / 120, G = 981;
const MAX_STEPS = 8 / STEP, REST_STEPS = 12;       // at rest = slow for 0.1 s
const KNOCKS = 8, ATTEMPTS = 3;
const ROUND = 0.06;                                // radius of the edges
const FLAT = 3;                                    // degrees off that still count as lying flat
const HARD = 25, HARDEST = 260;                    // cm/s changed within one step: quietest and loudest hit
const HIT_GAP = 5;                                 // steps between two hits of the same die
const PITCH = 2.9;                                 // distance of the dice in the hand

let R;
export async function loadPhysics() {
  if (R) return;
  const module = await import('./vendor/rapier.js');
  await module.init();
  R = module;
}

function numbers(seed) {                           // mulberry32
  let a = seed | 0;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
// Even over all rotations.
function anyRotation(rnd) {
  const a = rnd(), b = rnd() * 2 * Math.PI, c = rnd() * 2 * Math.PI;
  return [Math.sqrt(1 - a) * Math.sin(b), Math.sqrt(1 - a) * Math.cos(b), Math.sqrt(a) * Math.sin(c), Math.sqrt(a) * Math.cos(c)];
}

// Where the dice leave the hand: a flat block of dice at the edge from which `dir` points into the tray.
// The block stands along the nearer pair of walls and is pushed inwards as a whole, so no two dice overlap.
function start(sides, tray, dir, force, rnd) {
  const hx = tray.w / 2 - 1.6, hz = tray.l / 2 - 1.6, clamp = (x, h) => Math.max(-h, Math.min(h, x));
  const alongX = Math.abs(dir[1]) >= Math.abs(dir[0]), room = alongX ? hx : hz;
  const across = Math.min(Math.ceil(Math.sqrt(sides.length)), Math.floor(2 * room / PITCH) + 1);
  const half = (across - 1) / 2 * PITCH;
  const cx = clamp(-dir[0] * 99, alongX ? hx - half : hx), cz = clamp(-dir[1] * 99, alongX ? hz : hz - half);
  return sides.map((_, i) => {
    const inLayer = Math.min(across, sides.length - Math.floor(i / across) * across);
    const s = (i % across - (inLayer - 1) / 2) * PITCH, speed = (110 + 70 * rnd()) * force, turn = 50 * force;
    return {
      p: [cx + (alongX ? s : 0) + (rnd() - 0.5) * 0.2, 3.5 + Math.floor(i / across) * PITCH, cz + (alongX ? 0 : s) + (rnd() - 0.5) * 0.2],
      q: anyRotation(rnd),
      v: [dir[0] * speed + (rnd() - 0.5) * 60, -20 - 40 * rnd(), dir[1] * speed + (rnd() - 0.5) * 60],
      w: [(rnd() - 0.5) * 2 * turn, (rnd() - 0.5) * turn, (rnd() - 0.5) * 2 * turn],
    };
  });
}

function attempt(sides, tray, dir, force, rnd) {
  const world = new R.World({ x: 0, y: -G, z: 0 });
  world.timestep = STEP;
  const wall = (hx, hy, hz, x, y, z) => world.createCollider(R.ColliderDesc.cuboid(hx, hy, hz).setTranslation(x, y, z).setFriction(0.5).setRestitution(0.35));
  const { w, l } = tray, T = 2, H = 25;            // walls reach above the visible rim, so no die is lost
  wall(w / 2 + T, T, l / 2 + T, 0, -T, 0);
  for (const s of [-1, 1]) { wall(T, H, l / 2 + 2 * T, s * (w / 2 + T), H, 0); wall(w / 2 + 2 * T, H, T, 0, H, s * (l / 2 + T)); }

  const shapes = sides.map(s => SHAPES[s]);
  const all = start(sides, tray, dir, force, rnd).map((s, i) => {
    const { corners, inner } = shapes[i], k = (inner - ROUND) / inner;
    const body = world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(...s.p)
      .setRotation({ x: s.q[0], y: s.q[1], z: s.q[2], w: s.q[3] }).setLinvel(...s.v).setAngvel({ x: s.w[0], y: s.w[1], z: s.w[2] }).setCcdEnabled(true));
    world.createCollider(R.ColliderDesc.roundConvexHull(new Float32Array(corners.flatMap(c => scale(c, k))), ROUND)
      .setDensity(1.2).setFriction(0.35).setRestitution(0.4), body);
    return body;
  });
  const rotation = b => { const q = b.rotation(); return [q.x, q.y, q.z, q.w]; };
  const slow = b => { const v = b.linvel(), a = b.angvel(); return Math.hypot(v.x, v.y, v.z) < 0.8 && Math.hypot(a.x, a.y, a.z) < 0.25; };
  const bad = (b, i) => topFace(shapes[i], rotation(b)).tilt > FLAT || b.translation().y > shapes[i].inner * 1.15;

  const frames = [], hits = [], before = all.map(b => b.linvel()), lastHit = all.map(() => -HIT_GAP);
  const listen = n => {
    const now = all.map(b => b.linvel()), jolt = now.map((v, i) => Math.hypot(v.x - before[i].x, v.y - before[i].y + G * STEP, v.z - before[i].z));
    now.forEach((v, i) => {
      before[i] = v;
      if (jolt[i] < HARD || n - lastHit[i] < HIT_GAP) return;
      lastHit[i] = n;
      const p = all[i].translation(), near = 1.6;
      const other = all.some((b, j) => { const q = b.translation(); return j !== i && jolt[j] >= HARD && Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z) < 2.7; });
      const kind = other ? 'die' : Math.abs(p.x) > w / 2 - near || Math.abs(p.z) > l / 2 - near ? 'wood' : 'felt';
      hits.push({ at: n + 1, kind, strength: Math.min(1, jolt[i] / HARDEST) });
    });
  };
  const record = () => { for (const b of all) { const p = b.translation(); frames.push(p.x, p.y, p.z, ...rotation(b)); } };
  record();
  let rest = 0, knocks = 0, ok = false;
  for (let n = 0; n < MAX_STEPS; n++) {
    world.step();
    record();
    listen(n);
    rest = all.every(slow) ? rest + 1 : 0;
    if (rest < REST_STEPS) continue;
    const leaning = all.filter(bad);
    if (!leaning.length) { ok = true; break; }
    if (knocks++ === KNOCKS) break;
    rest = 0;
    for (const b of leaning) {
      const p = b.translation(), m = b.mass();
      b.applyImpulse({ x: m * (-p.x * 4 + (rnd() - 0.5) * 60), y: m * (45 + 35 * rnd()), z: m * (-p.z * 4 + (rnd() - 0.5) * 60) }, true);
      b.setAngvel({ x: (rnd() - 0.5) * 24, y: (rnd() - 0.5) * 24, z: (rnd() - 0.5) * 24 }, true);
    }
  }
  world.free();
  return { ok, knocks, hits, frames: new Float32Array(frames) };
}

// sides: faces of each die in the tray. tray: { w, l }. dir: [x, z] of length 1. force: about 0.6 to 1.5.
// Returns { step, count, frames } with 7 numbers per die and step (position, rotation), and `faces`:
// the face each die ends on. `hits` are the impacts in order: { at: step, kind: felt|wood|die, strength: 0..1 }.
export function simulate(sides, tray, dir = [0, -1], force = 1, seed = Math.random() * 2 ** 32) {
  const rnd = numbers(seed), t0 = performance.now();
  let run, tries = 0;
  do run = attempt(sides, tray, dir, force, rnd); while (!run.ok && ++tries < ATTEMPTS);
  const count = run.frames.length / 7 / sides.length, last = (count - 1) * sides.length * 7;
  return {
    step: STEP, count, frames: run.frames, hits: run.hits, ok: run.ok, knocks: run.knocks, ms: performance.now() - t0,
    faces: sides.map((s, i) => topFace(SHAPES[s], run.frames.subarray(last + i * 7 + 3, last + i * 7 + 7)).face),
  };
}
