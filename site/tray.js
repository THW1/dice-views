// === CONTEXT ===
// Purpose:     The picture: tray, dice, playing a recorded throw, lining the dice up, rattling, tapping a die.
// Decisions:   The numbering is turned once per throw, before the first picture (turnsTo in shapes.js), so
//              the die then moves exactly as simulated and shows the drawn value at the end.
//              Recordings are played slower than real: at true scale two dice rest after half a second.
//              All colours and materials sit in SKIN; further skins (sci-fi and the like) are planned and
//              should only need another object of this kind.
//              Drawn only while something moves (wake), to spare the battery.
// Constraints: Lengths in cm as in throw.js. three.js is reduced to the parts listed in tools/vendor.sh.
// Invariants:  Ink and body of a group must differ clearly in lightness; the numbers are the result.
//              In full screen the bars lie over the tray (`cover`). Dice may roll under them, but resting
//              places and the shelf stay clear of them.
//              Held dice lie on a shelf outside the part of the tray that is simulated.
// Related:     throw.js (recording: 7 numbers per die and step), shapes.js (geometry).
// Tests:       tools/test_page.py (browser)
// === END CONTEXT ===
import * as T from './vendor/three.js';
import { SHAPES, sub, scale, cross, dot, unit, apply, turnsTo, bodiesOf, label } from './shapes.js';

export const SKIN = {
  groups: [                                  // same order as the group colours in index.html
    { body: '#e0a526', ink: '#2a1700' },     // gold
    { body: '#a3161f', ink: '#fff1da' },     // red
    { body: '#efe6d2', ink: '#20160c' },     // bone
    { body: '#1d4a94', ink: '#eef4ff' },     // blue
  ],
  felt: '#1c4a38', wood: '#5d3518', roughness: 0.42, metalness: 0,
};
const SPEED = 0.55;                          // of real time; to be set by eye
const LONGEST = 3.6;                         // s; longer recordings are played faster
const PICK_UP = 0.2, LINE_UP = 0.45;         // s
const LARGEST = 2.2;                         // few dice are shown larger at rest, as if held closer
const PITCH = 2.9, SHELF_PITCH = 2.1, SHELF_SCALE = 0.7;
const AREA = 420;                            // cm2 of the tray; the size the physics was tested with
const RIM = { wide: 1.1, high: 2.2 };
const BEVEL = 0.9;                           // flat part of a face
const ease = x => 1 - (1 - x) ** 3;

// --- dice ----------------------------------------------------------------------------------------

const vec = a => new T.Vector3(...a);

// Flat faces, each a bit smaller than the ideal one, joined by strips and corners. Every point keeps the
// normal of its own face, so the strips between two faces shade like a rounded edge.
function geometry(sides) {
  const { faces, corners } = SHAPES[sides], position = [], normal = [], uv = [], cells = Math.ceil(Math.sqrt(sides));
  const point = (f, q) => f.corners.includes(q) && f.c.map((x, i) => x + BEVEL * (corners[q][i] - x));
  const add = (p, f, t) => { position.push(...p); normal.push(...f.n); uv.push(...t); };
  const triangle = (a, b, c) => {            // [point, face]; turned so that it faces outwards
    const n = cross(sub(b[0], a[0]), sub(c[0], a[0]));
    for (const [p, f] of dot(n, a[0]) < 0 ? [a, c, b] : [a, b, c]) add(p, f, [0.002, 0.002]);
  };
  faces.forEach((f, i) => {
    const right = cross(f.up, f.n), reach = Math.max(...f.corners.map(q => Math.hypot(...sub(corners[q], f.c))));
    const at = p => { const d = sub(p, f.c); return [(i % cells + 0.5 + dot(d, right) / reach / 2.1) / cells, 1 - (Math.floor(i / cells) + 0.5 - dot(d, f.up) / reach / 2.1) / cells]; };
    const ps = f.corners.map(q => point(f, q));
    for (let k = 1; k + 1 < ps.length; k++) for (const p of [ps[0], ps[k], ps[k + 1]]) add(p, f, at(p));
    for (const g of faces.slice(i + 1)) {
      const [a, b] = f.corners.filter(q => g.corners.includes(q));
      if (b === undefined) continue;
      triangle([point(f, a), f], [point(f, b), f], [point(g, b), g]);
      triangle([point(f, a), f], [point(g, b), g], [point(g, a), g]);
    }
  });
  corners.forEach((c, q) => {
    const around = faces.filter(f => f.corners.includes(q)), axis = unit(c), x = unit(cross(axis, Math.abs(axis[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0])), y = cross(axis, x);
    around.sort((f, g) => Math.atan2(dot(f.n, y), dot(f.n, x)) - Math.atan2(dot(g.n, y), dot(g.n, x)));
    for (let k = 1; k + 1 < around.length; k++) triangle(...[around[0], around[k], around[k + 1]].map(f => [point(f, q), f]));
  });
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(position, 3));
  g.setAttribute('normal', new T.Float32BufferAttribute(normal, 3));
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  return g;
}

// One picture with all numbers of a die, one cell per face.
function numbersPicture(sides, style, { body, ink }) {
  const { faces, corners } = SHAPES[sides], cells = Math.ceil(Math.sqrt(sides)), size = cells > 3 ? 200 : 300;
  const canvas = Object.assign(document.createElement('canvas'), { width: cells * size, height: cells * size });
  const g = canvas.getContext('2d');
  g.fillStyle = body; g.fillRect(0, 0, canvas.width, canvas.height);
  g.fillStyle = ink; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
  const write = (text, x, y, h, angle = 0) => {
    g.save(); g.translate(x, y); g.rotate(angle);
    g.font = `700 ${h}px Georgia, "Times New Roman", serif`;
    const m = g.measureText(text), up = m.actualBoundingBoxAscent, down = m.actualBoundingBoxDescent;
    g.fillText(text, 0, (up - down) / 2);
    if (text === '6' || text === '9') g.fillRect(-m.width * 0.42, (up + down) / 2 + h * 0.07, m.width * 0.84, h * 0.07);
    g.restore();
  };
  faces.forEach((f, i) => {
    const cx = (i % cells + 0.5) * size, cy = (Math.floor(i / cells) + 0.5) * size;
    const right = cross(f.up, f.n), reach = Math.max(...f.corners.map(q => Math.hypot(...sub(corners[q], f.c)))), px = size / 2.1 / reach;
    if (sides === 4) {                       // three numbers, each upright towards its corner
      for (const q of f.corners) {
        const d = sub(corners[q], f.c), x = dot(d, right) * px, y = -dot(d, f.up) * px;
        write(String(q + 1), cx + x * 0.42, cy + y * 0.42, size * 0.27, Math.atan2(x, -y));
      }
      return;
    }
    const text = label(style, f.number);
    const share = { 6: 0.62, 8: 0.42, 10: 0.36, 12: 0.6, 20: 0.36 }[sides];
    write(text, cx, cy, size * share * (text.length > 1 ? 0.88 : 1));
  });
  const t = new T.CanvasTexture(canvas);
  t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

const cache = new Map();
const once = (key, make) => { if (!cache.has(key)) cache.set(key, make()); return cache.get(key); };

function makeMesh(body, group) {
  const { sides, style } = body;
  const mesh = new T.Mesh(once(`g${sides}`, () => geometry(sides)), new T.MeshStandardMaterial({
    map: once(`t${sides}${style}${group}`, () => numbersPicture(sides, style, SKIN.groups[group])),
    roughness: SKIN.roughness, metalness: SKIN.metalness,
  }));
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

const turnOf = m => new T.Quaternion().setFromRotationMatrix(new T.Matrix4().set(...m[0], 0, ...m[1], 0, ...m[2], 0, 0, 0, 0, 1));

// Rotation in which the die lies flat, shows `number`, and the number stands upright for the viewer.
function readable(sides, number) {
  const shape = SHAPES[sides], f = shape.faces.find(x => x.number === number);
  let up = f.up, top = f.n;
  if (sides === 4) { top = scale(f.n, -1); const side = shape.faces.find(x => x !== f); up = unit(sub(scale(side.n, -1), scale(top, -dot(side.n, top)))); }
  const right = cross(up, top);              // to: x = right, y = top, z = towards the viewer (-up)
  return turnOf([right, top, scale(up, -1)]);
}

// --- tray ----------------------------------------------------------------------------------------

function noise(size, paint) {
  const c = Object.assign(document.createElement('canvas'), { width: size, height: size });
  paint(c.getContext('2d'), size);
  const t = new T.CanvasTexture(c);
  t.colorSpace = T.SRGBColorSpace; t.wrapS = t.wrapT = T.RepeatWrapping;
  return t;
}
const feltPicture = () => noise(256, (g, n) => {
  g.fillStyle = SKIN.felt; g.fillRect(0, 0, n, n);
  for (let i = 0; i < 9000; i++) { g.fillStyle = `rgba(${i % 2 ? '255,255,255' : '0,0,0'},${0.05 * Math.random()})`; g.fillRect(Math.random() * n, Math.random() * n, 1 + 2 * Math.random(), 1); }
});
const woodPicture = () => noise(256, (g, n) => {
  g.fillStyle = SKIN.wood; g.fillRect(0, 0, n, n);
  for (let y = 0; y < n; y += 2) { g.fillStyle = `rgba(${Math.random() < 0.5 ? '0,0,0' : '255,190,120'},${0.16 * Math.random()})`; g.fillRect(0, y, n, 1 + 2 * Math.random()); }
});

export class Tray {
  // onTap(id of the die, or null beside them), onThrow([x, z], force) after a swipe.
  constructor(canvas, { onTap, onThrow }) {
    this.canvas = canvas;
    this.renderer = new T.WebGLRenderer({ canvas, antialias: true });     // throws without WebGL
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = T.PCFShadowMap;
    this.scene = new T.Scene();
    this.scene.background = new T.Color(SKIN.wood).multiplyScalar(0.35);
    this.camera = new T.PerspectiveCamera(28, 1, 1, 300);
    this.scene.add(new T.HemisphereLight('#fff4e0', '#4a3a2c', 0.9));
    this.lamp = new T.DirectionalLight('#fff0d8', 2.6);
    this.lamp.castShadow = true;
    this.lamp.shadow.mapSize.set(2048, 2048);
    this.lamp.shadow.bias = -0.0008; this.lamp.shadow.normalBias = 0.03;
    this.scene.add(this.lamp, this.lamp.target);
    this.reflections();
    this.cover = { top: 0, bottom: 0 };      // px of the picture under the bars
    this.full = false;
    this.dice = [];                          // { id, body, mesh, group, held, counts }
    this.box = new T.Group();
    this.scene.add(this.box);
    this.gestures(onTap, onThrow);
    new ResizeObserver(() => this.resize()).observe(canvas.parentElement);
    this.resize();
  }

  // A plain dark room with two bright windows, only seen as gloss on the dice.
  reflections() {
    const room = new T.Scene();
    room.background = new T.Color('#3a3129');
    for (const [x, y, z, s, c] of [[-9, 7, -7, 4, 4], [10, 5, 4, 3, 2.5]]) {
      const pane = new T.Mesh(new T.PlaneGeometry(s, s), new T.MeshBasicMaterial({ color: new T.Color(c, c, c * 0.9), side: 2 }));
      pane.position.set(x, y, z); pane.lookAt(0, 0, 0); room.add(pane);
    }
    const make = new T.PMREMGenerator(this.renderer);
    this.scene.environment = make.fromScene(room, 0.03).texture;
    this.scene.environmentIntensity = 0.4;
    make.dispose();
  }

  resize() {
    const { clientWidth: w, clientHeight: h } = this.canvas.parentElement;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    if (this.moving) { this.resized = true; this.aim(); } else { this.fit(); this.place(); }
    this.wake();
  }

  // Size of the tray for the shape of the screen; always the same area.
  fit() {
    const aspect = Math.max(0.46, Math.min(2.2, this.camera.aspect * 1.04));
    this.size = { w: Math.sqrt(AREA * aspect), l: Math.sqrt(AREA / aspect) };
    const { w, l } = this.size, { wide, high } = RIM;
    for (const m of this.box.children) m.geometry.dispose();
    this.box.clear();
    const felt = once('felt', () => { const map = feltPicture(); map.repeat.set(3, 3); return new T.MeshStandardMaterial({ map, roughness: 1 }); });
    const wood = once('wood', () => { const map = woodPicture(); return new T.MeshStandardMaterial({ map, roughness: 0.55 }); });
    const floor = new T.Mesh(new T.PlaneGeometry(w, l), felt);
    floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; this.box.add(floor);
    for (const [a, c, x, z] of [[w + 2 * wide, wide, 0, -(l + wide) / 2], [w + 2 * wide, wide, 0, (l + wide) / 2], [wide, l, -(w + wide) / 2, 0], [wide, l, (w + wide) / 2, 0]]) {
      const side = new T.Mesh(new T.BoxGeometry(a, high, c), wood);
      side.position.set(x, high / 2, z); side.castShadow = side.receiveShadow = true; this.box.add(side);
    }
    const r = Math.hypot(w, l) / 2 + 2, s = this.lamp.shadow.camera;
    this.lamp.position.set(-24, 28, -12);          // from the side: from above it would shine on the top numbers
    Object.assign(s, { left: -r, right: r, top: r, bottom: -r, near: 5, far: 80 }); s.updateProjectionMatrix();
    this.aim();
  }

  // Camera steeply above, as near as the whole rim allows.
  aim() {
    const { w, l } = this.size, x = w / 2 + RIM.wide, z = l / 2 + RIM.wide, tilt = this.full ? 0.1 : 0.24, dir = new T.Vector3(0, 1, tilt).normalize();     // full screen: flatter, so the tray fills it
    this.camera.updateProjectionMatrix();
    const seen = (d, zc) => {
      this.camera.position.copy(dir).multiplyScalar(d); this.camera.position.z += zc;
      this.camera.lookAt(0, 0, zc); this.camera.updateMatrixWorld();
      return [[-x, -z], [x, -z], [-x, z], [x, z]].map(([a, b]) => new T.Vector3(a, RIM.high, b).project(this.camera));
    };
    let near = 20, far = 200, zc = 0;
    for (let i = 0; i < 24; i++) {
      const d = (near + far) / 2, p = seen(d, zc), top = Math.max(...p.map(q => q.y)), low = Math.min(...p.map(q => q.y));
      zc -= (top + low) / 2 * d * 0.24;      // centre it: the near edge looks bigger than the far one
      if (p.every(q => Math.abs(q.x) < 0.995) && (top - low) / 2 < 0.995) far = d; else near = d;
    }
    seen(far, zc);
  }

  // Puts the dice of a throw into the tray, without motion. `dice` as from core.evaluate, in display order.
  set(dice) {
    const old = new Map(this.dice.map(d => [d.key, d]));
    this.dice = dice.flatMap(die => bodiesOf(die).map((body, i) => {
      const key = `${die.id}/${i}/${body.sides}${body.style}${die.group}`, was = old.get(key);
      old.delete(key);
      const mesh = was?.mesh ?? makeMesh(body, die.group);
      if (!was) this.scene.add(mesh);
      return { key, id: die.id, body, mesh, group: die.group, held: die.held, counts: die.counts };
    }));
    for (const { mesh } of old.values()) { this.scene.remove(mesh); mesh.material.dispose(); }
    for (const d of this.dice) d.mesh.material.color.set(d.counts ? '#ffffff' : '#5c5c5c');
  }

  shelfDepth() {
    const n = this.dice.filter(d => d.held).length;
    return n ? Math.ceil(n / Math.floor(this.size.w / SHELF_PITCH)) * SHELF_PITCH + 0.2 : 0;
  }

  // The covered strips at the far and near edge in cm.
  covered() {
    const h = this.canvas.parentElement.clientHeight || 1, cm = px => (px ? Math.max(0, px / h * (this.size.l + 2 * RIM.wide) - RIM.wide) : 0);
    return { far: cm(this.cover.top), near: cm(this.cover.bottom) };
  }

  // Resting places: rows per group in the middle, held dice on the shelf at the near edge.
  places() {
    const { w, l } = this.size, shelf = this.shelfDepth(), { far, near } = this.covered(), free = l - shelf - far - near;
    const loose = this.dice.filter(d => !d.held), groups = [...new Set(loose.map(d => d.group))].map(g => loose.filter(d => d.group === g));
    let k = LARGEST, rows;
    for (;; k *= 0.94) {
      const per = Math.max(1, Math.floor((w - 0.4) / (PITCH * k)));
      rows = groups.flatMap(list => Array.from({ length: Math.ceil(list.length / per) }, (_, i) => list.slice(i * per, (i + 1) * per)));
      if (rows.length * PITCH * k <= free - 0.4 || k < 0.3) break;
    }
    const out = new Map(), pitch = PITCH * k;
    const put = (d, x, z, s) => out.set(d, { p: new T.Vector3(x, SHAPES[d.body.sides].inner * s, z), q: readable(d.body.sides, d.body.number), s });
    rows.forEach((row, r) => row.forEach((d, i) => put(d, (i - (row.length - 1) / 2) * pitch, (far - near - shelf) / 2 + (r - (rows.length - 1) / 2) * pitch, k)));
    const held = this.dice.filter(d => d.held), per = Math.floor(w / SHELF_PITCH);
    held.forEach((d, i) => put(d, (i % per - (Math.min(per, held.length - Math.floor(i / per) * per) - 1) / 2) * SHELF_PITCH, l / 2 - near - (Math.floor(i / per) + 0.5) * SHELF_PITCH, SHELF_SCALE));
    return out;
  }
  place() { for (const [d, to] of this.places()) { d.mesh.position.copy(to.p); d.mesh.quaternion.copy(to.q); d.mesh.scale.setScalar(to.s); } }

  // Part of the tray that is free for throwing, for throw.js.
  arena() { return { w: this.size.w, l: this.size.l - this.taken() }; }
  taken() { const shelf = this.shelfDepth(); return shelf && shelf + this.covered().near; }

  setCover(top, bottom) {
    if (top === this.cover.top && bottom === this.cover.bottom) return;
    this.cover = { top, bottom };
    if (!this.moving && !this.rattling) this.lineUp(0.2);
  }

  // Moves dice from where they are to `goal` within `seconds`.
  glide(goal, seconds) {
    const from = [...goal].map(([d, to]) => [d, to, d.mesh.position.clone(), d.mesh.quaternion.clone(), d.mesh.scale.x]);
    return this.animate(seconds, x => {
      const e = ease(x);
      for (const [d, to, p, q, s] of from) { d.mesh.position.lerpVectors(p, to.p, e); d.mesh.quaternion.slerpQuaternions(q, to.q, e); d.mesh.scale.setScalar(s + (to.s - s) * e); }
    });
  }

  lineUp(seconds = LINE_UP) { return this.glide(this.places(), seconds); }

  // Plays a recording for the loose dice, then lines everything up. A tap skips it.
  // onStart(seconds) comes when the dice leave the hand, onSkip() if a tap cuts it short.
  async play(recording, { onStart, onSkip } = {}) {
    const loose = this.dice.filter(d => !d.held), n = loose.length, shift = -this.taken() / 2, { frames, count, step } = recording;
    const turns = loose.map((d, i) => {
      const all = turnsTo(SHAPES[d.body.sides], d.body.number, recording.faces[i]);
      return turnOf(all[Math.floor(Math.random() * all.length)]);
    });
    const p = new T.Vector3(), q = new T.Quaternion(), a = new T.Quaternion();
    const pose = (at, i) => {                // between two steps, so slow playback stays smooth
      const k = Math.min(count - 1, Math.floor(at)), m = Math.min(count - 1, k + 1), x = at - k, o = (k * n + i) * 7, u = (m * n + i) * 7;
      p.set(frames[o], frames[o + 1], frames[o + 2] + shift).lerp(new T.Vector3(frames[u], frames[u + 1], frames[u + 2] + shift), x);
      q.set(frames[o + 3], frames[o + 4], frames[o + 5], frames[o + 6]).slerp(a.set(frames[u + 3], frames[u + 4], frames[u + 5], frames[u + 6]), x);
      return { p, q: q.multiply(turns[i]) };
    };
    this.skip = false;
    const goal = this.places();              // held dice go to the shelf, the others into the hand
    loose.forEach((d, i) => { const s = pose(0, i); goal.set(d, { p: s.p.clone(), q: s.q.clone(), s: 1 }); });
    await this.glide(goal, PICK_UP);
    const real = (count - 1) * step, seconds = Math.min(LONGEST, real / SPEED);
    onStart?.(seconds);
    await this.animate(seconds, x => loose.forEach((d, i) => { const s = pose(x * (count - 1), i); d.mesh.position.copy(s.p); d.mesh.quaternion.copy(s.q); }));
    if (!this.skip) await this.animate(0.25, () => {});
    const quick = this.skip;
    if (quick) onSkip?.();
    this.skip = false;                       // a tap skips the throw, not later movements
    await this.lineUp(quick ? 0.15 : LINE_UP);
  }

  // Shaking the phone: loose dice rattle above the tray until stop() is called.
  rattle() {
    const loose = this.dice.filter(d => !d.held), across = Math.ceil(Math.sqrt(loose.length)), k = Math.min(1, (this.size.w - 1) / (across * 2.4));
    this.rattling = true;
    const phase = loose.map(() => [Math.random() * 6, Math.random() * 6, 0.6 + Math.random()]);
    const tick = () => {
      const t = performance.now() / 1000;
      loose.forEach((d, i) => {
        const [a, b, s] = phase[i];
        d.mesh.scale.setScalar(k);
        d.mesh.position.set((i % across - (across - 1) / 2) * 2.3 * k + 0.5 * Math.sin(31 * t + a), 5 + 0.6 * Math.sin(37 * t + b), (Math.floor(i / across) - (across - 1) / 2) * 2.3 * k + 0.5 * Math.cos(29 * t + b));
        d.mesh.rotation.set(9 * s * t + a, 7 * s * t + b, 5 * t);
      });
      this.draw();
      if (this.rattling) requestAnimationFrame(tick);
    };
    tick();
    return () => { this.rattling = false; };
  }

  animate(seconds, change) {
    this.moving = (this.moving ?? 0) + 1;
    return new Promise(done => {
      let t0;
      const tick = now => {
        t0 ??= now;
        const x = this.skip || document.hidden ? 1 : Math.min(1, (now - t0) / 1000 / seconds);
        change(x); this.draw();
        if (x < 1) { requestAnimationFrame(tick); return; }
        this.moving--;
        if (!this.moving && this.resized) { this.resized = false; this.fit(); this.place(); this.draw(); }
        done();
      };
      // A hidden tab gets no animation frames; finish at once instead of hanging.
      if (document.hidden) tick(0); else requestAnimationFrame(tick);
    });
  }

  draw() { this.renderer.render(this.scene, this.camera); }
  wake() { if (!this.moving && !this.waiting) { this.waiting = true; requestAnimationFrame(() => { this.waiting = false; this.draw(); }); } }

  // Where a die is on the screen, in CSS pixels of the page (used by the browser test).
  screenPosition(id) {
    const d = this.dice.find(x => x.id === id), p = d.mesh.position.clone().project(this.camera), r = this.canvas.getBoundingClientRect();
    return { x: r.left + (p.x + 1) / 2 * r.width, y: r.top + (1 - p.y) / 2 * r.height };
  }

  gestures(onTap, onThrow) {
    const ray = new T.Raycaster(), c = this.canvas;
    let from = null;
    c.addEventListener('pointerdown', e => { from = { x: e.clientX, y: e.clientY, t: performance.now(), id: e.pointerId }; c.setPointerCapture(e.pointerId); });
    c.addEventListener('pointercancel', () => { from = null; });
    c.addEventListener('pointerup', e => {
      if (!from || e.pointerId !== from.id) return;
      const dx = e.clientX - from.x, dy = e.clientY - from.y, far = Math.hypot(dx, dy), ms = Math.max(30, performance.now() - from.t);
      from = null;
      if (this.moving) { this.skip = true; return; }
      if (far > 50) { onThrow([dx / far, dy / far], Math.max(0.6, Math.min(1.5, far / ms))); return; }
      if (far > 12) return;
      const r = c.getBoundingClientRect();
      ray.setFromCamera(new T.Vector2((e.clientX - r.left) / r.width * 2 - 1, 1 - (e.clientY - r.top) / r.height * 2), this.camera);
      const hit = ray.intersectObjects(this.dice.map(d => d.mesh))[0];
      onTap(hit ? this.dice.find(d => d.mesh === hit.object).id : null);
    });
    // Safari turns a swipe from the left or right edge into "back"; in full screen that edge is tray.
    c.addEventListener('touchstart', e => {
      const x = e.touches[0].clientX;
      if (this.full && (x < 24 || x > innerWidth - 24)) e.preventDefault();
    }, { passive: false });
  }
}
