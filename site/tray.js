// === CONTEXT ===
// Purpose:     The picture: tray, dice, playing a recorded throw, lining the dice up, rattling, tapping a die.
// Decisions:   The numbering is turned once per throw, before the first picture (turnsTo in shapes.js), so
//              the die then moves exactly as simulated and shows the drawn value at the end.
//              Recordings are played slower than real: at true scale two dice rest after half a second.
//              All colours, surfaces, ornaments and lights come from the skin (skins.js); sizes and shapes do not.
//              Glow is a second picture (emissive map) with the same layout; the point of the picture that
//              all edges share is painted there too, so a skin can light up the edges.
//              Drawn only while something moves (wake), to spare the battery.
// Constraints: Lengths in cm as in throw.js. three.js is reduced to the parts listed in tools/vendor.sh.
// Invariants:  In full screen the whole tray with its rim lies between the two bars (`frame`), so no die
//              ever rolls out of sight. The bars let the table with its ornaments shine through.
//              An open dice panel (`panel`) hides the near part for a while; resting dice move out of its way.
//              Held dice, and those of earlier waves, lie on a shelf outside the part of the tray that is simulated.
// Related:     throw.js (recording: 7 numbers per die and step), shapes.js (geometry), skins.js (looks),
//              sets.js (sides of own dice; their colour goes before the colour of the group), signs.js (their symbols).
// Tests:       tools/test_page.py (browser)
// === END CONTEXT ===
import * as T from './vendor/three.js';
import { inkFor } from './sets.js';
import { drawSide } from './signs.js';
import { SHAPES, sub, scale, cross, dot, unit, turnsTo, bodiesOf, label } from './shapes.js';

const SPEED = 0.55;                          // of real time; to be set by eye
const LONGEST = 3.6;                         // s; longer recordings are played faster
const PICK_UP = 0.2, LINE_UP = 0.45;         // s
const LARGEST = 2.2;                         // few dice are shown larger at rest, as if held closer
const PITCH = 2.9, SHELF_PITCH = 2.1, SHELF_SCALE = 0.7;
const AREA = 420;                            // cm2 of the tray; the size the physics was tested with
const RIM = { wide: 1.1, high: 2.2 };
const BEVEL = 0.9;                           // flat part of a face
const EDGE = [0.002, 0.002];                 // place in the picture of the numbers that all edges use
const ease = x => 1 - (1 - x) ** 3;

// --- dice ----------------------------------------------------------------------------------------

// Flat faces, each a bit smaller than the ideal one, joined by strips and corners. Every point keeps the
// normal of its own face, so the strips between two faces shade like a rounded edge.
function geometry(sides) {
  const { faces, corners } = SHAPES[sides], position = [], normal = [], uv = [], cells = Math.ceil(Math.sqrt(sides));
  const point = (f, q) => f.corners.includes(q) && f.c.map((x, i) => x + BEVEL * (corners[q][i] - x));
  const add = (p, f, t) => { position.push(...p); normal.push(...f.n); uv.push(...t); };
  const triangle = (a, b, c) => {            // [point, face]; turned so that it faces outwards
    const n = cross(sub(b[0], a[0]), sub(c[0], a[0]));
    for (const [p, f] of dot(n, a[0]) < 0 ? [a, c, b] : [a, b, c]) add(p, f, EDGE);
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

// One picture with all numbers or symbols of a die, one cell per face. `glow`: only what shines, on black.
function numbersPicture({ sides, style, own }, { body, ink }, { font, texture }, glow) {
  if (own?.colour) { body = own.colour; ink = inkFor(body); }
  const { faces, corners } = SHAPES[sides], cells = Math.ceil(Math.sqrt(sides)), size = cells > 3 ? 200 : 300;
  const canvas = Object.assign(document.createElement('canvas'), { width: cells * size, height: cells * size });
  const g = canvas.getContext('2d');
  g.fillStyle = glow ? '#000' : body; g.fillRect(0, 0, canvas.width, canvas.height);
  if (!glow) texture?.(g, canvas.width, canvas.height);
  g.fillStyle = ink; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
  if (glow) g.fillRect(0, canvas.height - 6, 6, 6);          // EDGE
  // `room`: width that a side of an own die may take, as a share of the cell.
  const write = (number, x, y, h, angle = 0, room = 1) => {
    g.save(); g.translate(x, y); g.rotate(angle);
    if (own) {
      const f = own.faces[number], { half, wide } = drawSide(g, f, font, h, room * size);
      if (!f.s.length && [6, 9].includes(f.v)) g.fillRect(-wide / 2, half + h * 0.07, wide, h * 0.07);
      g.restore();
      return;
    }
    const text = label(style, number);
    if (text.length > 1 && sides !== 4) h *= 0.88;
    g.font = `700 ${h}px ${font}`;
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
        write(q, cx + x * 0.42, cy + y * 0.42, size * 0.27, Math.atan2(x, -y), 0.27);
      }
      return;
    }
    const room = { 6: 0.6, 8: 0.42, 10: 0.42, 12: 0.6, 20: 0.42 }[sides];
    const share = { 6: 0.62, 8: 0.42, 10: 0.36, 12: 0.6, 20: 0.36 }[sides];
    write(f.number, cx, cy, size * share, 0, room);
  });
  const t = new T.CanvasTexture(canvas);
  t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

// Things made once: shapes for good, looks per skin, pictures of dice per skin and as long as they are few.
const shapes = new Map(), looks = new Map(), pictures = new Map();
const KEPT = 30;                             // pictures of dice; beyond that the unused go: phones allow a page little canvas memory
const once = (cache, key, make) => { if (!cache.has(key)) cache.set(key, make()); return cache.get(key); };

const lookOf = ({ sides, style, own }) => `${sides}${style}${own ? JSON.stringify([own.colour, own.faces]) : ''}`;
function makeMesh(body, group, { dice }) {
  const { sides } = body, picture = glow => once(pictures, `${lookOf(body)}${body.own?.colour ? '' : group}${glow}`, () => numbersPicture(body, dice.groups[group], dice, glow));
  const mesh = new T.Mesh(once(shapes, sides, () => geometry(sides)), new T.MeshStandardMaterial({
    map: picture(false), roughness: dice.roughness, metalness: dice.metalness,
    ...(dice.glow && { emissive: '#ffffff', emissiveMap: picture(true) }),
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

function picture(paint, repeat = 1) {
  const c = Object.assign(document.createElement('canvas'), { width: 256, height: 256 });
  paint(c.getContext('2d'), 256);
  const t = new T.CanvasTexture(c);
  t.colorSpace = T.SRGBColorSpace; t.wrapS = t.wrapT = T.RepeatWrapping; t.repeat.set(repeat, repeat); t.anisotropy = 8;
  return t;
}
const surface = (name, { paint, glow, repeat, tint = '#ffffff', roughness, metalness = 0 }) => once(looks, name, () => new T.MeshStandardMaterial({
  map: picture(paint, repeat), color: tint, roughness, metalness, ...(glow && { emissive: '#ffffff', emissiveMap: picture(glow, repeat) }),
}));

const INLAY = 7;                             // width to height of an ornament
function inlay({ paint, colour, glow = 0 }) {
  const h = 200, w = h * INLAY, c = Object.assign(document.createElement('canvas'), { width: w, height: h }), g = c.getContext('2d');
  g.strokeStyle = g.fillStyle = colour; g.lineWidth = 5; g.lineJoin = g.lineCap = 'round';
  g.translate(w / 2, h / 2);
  paint(g);
  const map = new T.CanvasTexture(c);
  map.colorSpace = T.SRGBColorSpace; map.anisotropy = 8;
  return new T.MeshStandardMaterial({ map, transparent: true, roughness: 0.4, emissive: colour, emissiveIntensity: glow });
}

export class Tray {
  // onTap(id of the die, or null beside them), onThrow([x, z], force) after a swipe.
  constructor(canvas, skin, { onTap, onThrow }) {
    this.canvas = canvas; this.skin = skin;
    this.renderer = new T.WebGLRenderer({ canvas, antialias: true });     // throws without WebGL
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = T.PCFShadowMap;
    this.scene = new T.Scene();
    this.camera = new T.PerspectiveCamera(28, 1, 1, 300);
    this.sky = new T.HemisphereLight();
    this.lamp = new T.DirectionalLight();
    this.lamp.castShadow = true;
    this.lamp.shadow.mapSize.set(2048, 2048);
    this.lamp.shadow.bias = -0.0008; this.lamp.shadow.normalBias = 0.03;
    this.scene.add(this.sky, this.lamp, this.lamp.target);
    this.light();
    this.frame = { top: 0, bottom: 0 };      // px of the picture under the bars
    this.panel = 0;                          // px above the lower bar that an open panel hides
    this.full = false;
    this.dice = [];                          // { id, body, mesh, group, held, counts }
    this.box = new T.Group();
    this.scene.add(this.box);
    this.gestures(onTap, onThrow);
    // Phones take the graphics memory from pages in the background; what was drawn into it is made anew.
    canvas.addEventListener('webglcontextrestored', () => { this.light(); this.wake(); });
    new ResizeObserver(() => this.resize()).observe(canvas.parentElement);
    this.resize();
  }

  light() {
    const { sky, ground, soft, lamp, strong, room, gloss } = this.skin.light;
    this.sky.color.set(sky); this.sky.groundColor.set(ground); this.sky.intensity = soft;
    this.lamp.color.set(lamp); this.lamp.intensity = strong;
    this.scene.background = new T.Color(this.skin.page.back);
    this.mirror?.dispose();
    this.mirror = this.reflections(room);
    this.scene.environment = this.mirror.texture;
    this.scene.environmentIntensity = gloss;
  }

  // A plain dark room with two bright windows, only seen as gloss on the dice.
  reflections(colour) {
    const room = new T.Scene();
    room.background = new T.Color(colour);
    for (const [x, y, z, s, c] of [[-9, 7, -7, 4, 4], [10, 5, 4, 3, 2.5]]) {
      const pane = new T.Mesh(new T.PlaneGeometry(s, s), new T.MeshBasicMaterial({ color: new T.Color(c, c, c * 0.9), side: 2 }));
      pane.position.set(x, y, z); pane.lookAt(0, 0, 0); room.add(pane);
    }
    const make = new T.PMREMGenerator(this.renderer), target = make.fromScene(room, 0.03);
    make.dispose();
    return target;
  }

  // Afterwards the tray is empty; the caller puts the dice in again with set().
  setSkin(skin) {
    this.skin = skin;
    this.set([]);
    for (const x of [...looks.values(), ...pictures.values()]) { x.map?.dispose(); x.emissiveMap?.dispose(); x.dispose(); }
    looks.clear(); pictures.clear();
    this.light(); this.fit();
  }

  resize() {
    const { clientWidth: w, clientHeight: h } = this.canvas.parentElement;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    if (this.moving) { this.resized = true; this.aim(); } else { this.fit(); this.place(); }
    this.wake();
  }

  // Share of the picture's height between the bars.
  open() { return Math.max(0.2, 1 - (this.frame.top + this.frame.bottom) / (this.canvas.parentElement.clientHeight || 1)); }

  // Size of the tray for the shape of the screen; always the same area.
  fit() {
    const aspect = Math.max(0.46, Math.min(2.2, this.camera.aspect * (this.full ? 0.93 : 1.04) / this.open()));
    this.size = { w: Math.sqrt(AREA * aspect), l: Math.sqrt(AREA / aspect) };
    const { w, l } = this.size, { wide, high } = RIM;
    for (const m of this.box.children) m.geometry.dispose();
    this.box.clear();
    const floor = new T.Mesh(new T.PlaneGeometry(w, l), surface('floor', this.skin.floor)), rim = surface('rim', this.skin.rim);
    floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; this.box.add(floor);
    for (const [long, x, z] of [[w + 2 * wide, 0, -(l + wide) / 2], [w + 2 * wide, 0, (l + wide) / 2], [l, -(w + wide) / 2, 0], [l, (w + wide) / 2, 0]]) {
      const side = new T.Mesh(new T.BoxGeometry(long, high, wide), rim);
      if (x) side.rotation.y = Math.PI / 2;  // turned, not built the other way: the pattern runs along every side
      side.position.set(x, high / 2, z); side.castShadow = side.receiveShadow = true; this.box.add(side);
    }
    this.aim();
    this.table();
    const r = Math.hypot(w, l) / 2 + 2, s = this.lamp.shadow.camera;
    this.lamp.position.set(-24, 28, -12);          // from the side: from above it would shine on the top numbers
    Object.assign(s, { left: -r, right: r, top: r, bottom: -r, near: 5, far: 80 }); s.updateProjectionMatrix();
  }

  // The table around the tray, with an inlaid ornament in each strip that a bar covers.
  table() {
    const { w } = this.size;
    const flat = (a, b, z, y, material) => {
      const m = new T.Mesh(new T.PlaneGeometry(a, b), material);
      m.rotation.x = -Math.PI / 2; m.position.set(0, y, z); m.receiveShadow = true; this.box.add(m);
    };
    flat(160, 160, 0, -0.05, surface('table', this.skin.table));
    const h = this.canvas.parentElement.clientHeight || 1, ornament = once(looks, 'ornament', () => inlay(this.skin.ornament));
    for (const [px, from, to] of [[this.frame.top, this.groundAt(1), this.groundAt(1 - 2 * this.frame.top / h)], [this.frame.bottom, this.groundAt(-1 + 2 * this.frame.bottom / h), this.groundAt(-1)]]) {
      const deep = to - from, wide = Math.min(w + 2 * RIM.wide, deep * 0.8 * INLAY);
      if (px / h > 0.02 && deep > 0.5) flat(wide, wide / INLAY, (from + to) / 2, 0, ornament);
    }
  }
  // z of the table at a height of the picture (1 = upper edge, -1 = lower edge).
  groundAt(y) {
    const p = this.camera.position, d = new T.Vector3(0, y, 0.5).unproject(this.camera).sub(p);
    return p.z - d.z * p.y / d.y;
  }

  // Camera steeply above, as near as the whole rim allows between the bars.
  aim() {
    const { w, l } = this.size, x = w / 2 + RIM.wide, z = l / 2 + RIM.wide, tilt = this.full ? 0.1 : 0.24, dir = new T.Vector3(0, 1, tilt).normalize();     // full screen: flatter, so the tray fills it
    this.camera.updateProjectionMatrix();
    const seen = (d, zc) => {
      this.camera.position.copy(dir).multiplyScalar(d); this.camera.position.z += zc;
      this.camera.lookAt(0, 0, zc); this.camera.updateMatrixWorld();
      return [[-x, -z], [x, -z], [-x, z], [x, z]].map(([a, b]) => new T.Vector3(a, RIM.high, b).project(this.camera));
    };
    const h = this.canvas.parentElement.clientHeight || 1, high = 1 - 2 * this.frame.top / h, deep = -1 + 2 * this.frame.bottom / h, mid = (high + deep) / 2, half = Math.max(0.1, (high - deep) / 2);
    let near = 20, far = 200, zc = 0;
    for (let i = 0; i < 40; i++) {
      const d = (near + far) / 2, p = seen(d, zc), top = Math.max(...p.map(q => q.y)), low = Math.min(...p.map(q => q.y));
      zc -= ((top + low) / 2 - mid) * d * 0.24;      // centre it: the near edge looks bigger than the far one
      if (p.every(q => Math.abs(q.x) < 0.995) && (top - low) / 2 < 0.995 * half) far = d; else near = d;
    }
    seen(far, zc);
  }

  // Puts the dice of a throw into the tray, without motion. `dice` as from core.evaluate, in display order.
  set(dice) {
    const old = new Map(this.dice.map(d => [d.key, d]));
    this.dice = dice.flatMap(die => bodiesOf(die).map((body, i) => {
      const key = `${die.id}/${i}/${lookOf(body)}${die.group}`, was = old.get(key);
      old.delete(key);
      const mesh = was?.mesh ?? makeMesh(body, die.group, this.skin);
      if (!was) {                            // a die set off by another springs from that one
        const from = this.dice.find(d => d.id === die.chain)?.mesh;
        if (from) { mesh.position.copy(from.position); mesh.scale.setScalar(0.01); }
        this.scene.add(mesh);
      }
      return { key, id: die.id, body, mesh, group: die.group, held: die.held, counts: die.counts };
    }));
    for (const { mesh } of old.values()) { this.scene.remove(mesh); mesh.material.dispose(); }
    if (pictures.size > KEPT) {
      const used = new Set(this.dice.flatMap(({ mesh: { material } }) => [material.map, material.emissiveMap]));
      for (const [key, p] of pictures) if (!used.has(p)) { p.dispose(); pictures.delete(key); }
    }
    for (const { mesh: { material }, counts } of this.dice) { material.color.set(counts ? '#ffffff' : '#5c5c5c'); material.emissiveIntensity = (this.skin.dice.glow ?? 0) * (counts ? 1 : 0.25); }
  }

  shelfDepth() {
    const n = this.dice.filter(d => d.held).length;
    return n ? Math.ceil(n / Math.floor(this.size.w / SHELF_PITCH)) * SHELF_PITCH + 0.2 : 0;
  }

  // Depth in cm at the near edge that an open panel hides; ignored where too little would be left.
  hidden() {
    if (!this.panel) return 0;
    const h = this.canvas.parentElement.clientHeight || 1, cm = this.panel / (h * this.open()) * (this.size.l + 2 * RIM.wide) - RIM.wide;
    return cm > 0 && this.size.l - cm - this.shelfDepth() > 4 ? cm : 0;
  }

  // Resting places: rows per group in the middle, held dice on the shelf at the near edge.
  places() {
    const { w, l } = this.size, shelf = this.shelfDepth(), near = this.hidden(), free = l - shelf - near;
    const loose = this.dice.filter(d => !d.held), groups = [...new Set(loose.map(d => d.group))].map(g => loose.filter(d => d.group === g));
    let k = LARGEST, rows;
    for (;; k *= 0.94) {
      const per = Math.max(1, Math.floor((w - 0.4) / (PITCH * k)));
      rows = groups.flatMap(list => Array.from({ length: Math.ceil(list.length / per) }, (_, i) => list.slice(i * per, (i + 1) * per)));
      if (rows.length * PITCH * k <= free - 0.4 || k < 0.3) break;
    }
    const out = new Map(), pitch = PITCH * k;
    const put = (d, x, z, s) => out.set(d, { p: new T.Vector3(x, SHAPES[d.body.sides].inner * s, z), q: readable(d.body.sides, d.body.number), s });
    rows.forEach((row, r) => row.forEach((d, i) => put(d, (i - (row.length - 1) / 2) * pitch, -(near + shelf) / 2 + (r - (rows.length - 1) / 2) * pitch, k)));
    const held = this.dice.filter(d => d.held), per = Math.floor(w / SHELF_PITCH);
    held.forEach((d, i) => put(d, (i % per - (Math.min(per, held.length - Math.floor(i / per) * per) - 1) / 2) * SHELF_PITCH, l / 2 - near - (Math.floor(i / per) + 0.5) * SHELF_PITCH, SHELF_SCALE));
    return out;
  }
  place() { for (const [d, to] of this.places()) { d.mesh.position.copy(to.p); d.mesh.quaternion.copy(to.q); d.mesh.scale.setScalar(to.s); } }

  // Part of the tray that is free for throwing, for throw.js.
  arena() { return { w: this.size.w, l: this.size.l - this.shelfDepth() }; }

  setFrame(top, bottom) {
    if (top === this.frame.top && bottom === this.frame.bottom) return;
    this.frame = { top, bottom };
    this.resize();
  }
  setPanel(px) {
    if (px === this.panel) return;
    this.panel = px;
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

  async lineUp(seconds = LINE_UP) { await this.glide(this.places(), seconds); this.skip = false; }     // a tap skips this movement, not the next

  // CTX: Expects a recording made for the dice that are not held, in the order of this.dice, in arena().
  // Depends: site/throw.js::simulate
  // Invariant: the dice in the tray must not change between arena() and the end of play().
  // Plays a recording for the loose dice and leaves them where they came to rest. A tap skips it.
  // onStart(seconds) comes when the dice leave the hand, onSkip() if a tap cuts it short.
  // Returns true if it was skipped.
  async play(recording, { onStart, onSkip } = {}) {
    const loose = this.dice.filter(d => !d.held), n = loose.length, shift = -this.shelfDepth() / 2, { frames, count, step } = recording;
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
    this.moving = (this.moving ?? 0) + 1;    // for the whole throw: between its parts the tray must not change its size
    const goal = this.places();              // held dice go to the shelf, the others into the hand
    loose.forEach((d, i) => { const s = pose(0, i); goal.set(d, { p: s.p.clone(), q: s.q.clone(), s: 1 }); });
    await this.glide(goal, PICK_UP);
    const real = (count - 1) * step, seconds = Math.min(LONGEST, real / SPEED);
    onStart?.(seconds);
    await this.animate(seconds, x => loose.forEach((d, i) => { const s = pose(x * (count - 1), i); d.mesh.position.copy(s.p); d.mesh.quaternion.copy(s.q); }));
    if (!this.skip) await this.animate(0.25, () => {});
    const skipped = this.skip;
    if (skipped) onSkip?.();
    this.skip = false;                       // a tap skips the throw, not later movements
    this.moving--; this.settle();
    return skipped;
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
        const x = this.skip || document.hidden || !seconds ? 1 : Math.min(1, (now - t0) / 1000 / seconds);
        change(x); this.draw();
        if (x < 1) { requestAnimationFrame(tick); return; }
        this.moving--; this.settle(); done();
      };
      // A hidden tab gets no animation frames; finish at once instead of hanging.
      if (document.hidden) tick(0); else requestAnimationFrame(tick);
    });
  }

  // A change of size while something moved takes effect afterwards.
  settle() { if (!this.moving && this.resized) { this.resized = false; this.fit(); this.place(); this.draw(); } }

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
