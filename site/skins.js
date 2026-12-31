// === CONTEXT ===
// Purpose:     The skins: everything that makes up a look (dice, tray, table, ornament, light, page colours,
//              sound) for Classic, Sci-fi and Dungeon.
// Decisions:   One plain object per skin, all with the same fields, so a further skin is one more object here,
//              its name in lang/*.js and nothing else (tools/test_skins.js checks the fields).
//              Surfaces are painted on a canvas by small functions instead of image files: nothing to
//              license or load, and they work offline.
//              Shape, size and behaviour of dice and tray are no part of a skin: every skin throws alike.
//              Runes of the dungeon are chosen among those without use as extremist symbols.
// Constraints: Colours as #rrggbb, because page colours get an opacity appended (site/app.js::pageColours).
//              No three.js in here, so that the file can be tested without a browser.
// Invariants:  dice.groups and page.groups have four entries in the same order (gold, red ... of Classic).
//              Ink on body: contrast of 4.5 or more; the numbers are the result.
// Related:     tray.js (paints), app.js (page colours, choice), sound.js (sounds)
// Tests:       node --test tools/test_skins.js; tools/test_page.py
// === END CONTEXT ===
const R = Math.random;
const fill = (g, n, colour) => { g.fillStyle = colour; g.fillRect(0, 0, n, n); };
const line = (g, ...p) => { g.beginPath(); p.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke(); };
const dot = (g, x, y, r) => { g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); };
const ring = (g, x, y, r) => { g.beginPath(); g.arc(x, y, r, 0, 7); g.stroke(); };
const mirrored = (g, draw) => { for (const side of [-1, 1]) { g.save(); g.scale(side, 1); draw(); g.restore(); } };

function speckle(g, n, count, strength, wide = 3) {
  for (let i = 0; i < count; i++) { g.fillStyle = `rgba(${i % 2 ? '255,255,255' : '0,0,0'},${strength * R()})`; g.fillRect(R() * n, R() * n, 1 + (wide - 1) * R(), 1); }
}
function grain(g, n, colour) {
  fill(g, n, colour);
  for (let y = 0; y < n; y += 2) { g.fillStyle = `rgba(${R() < 0.5 ? '0,0,0' : '255,190,120'},${0.16 * R()})`; g.fillRect(0, y, n, 1 + 2 * R()); }
}
// Rows of stones, each a little lighter or darker. Closes at the edges, so it can be repeated.
function stones(g, n, colour, joint, rows, perRow, vary = 0.34) {
  fill(g, n, joint);
  const h = n / rows, w = n / perRow, gap = n / 90;
  for (let r = 0; r < rows; r++) for (let c = 0; c < perRow; c++) {
    const x = c * w + (r % 2 ? 0 : w / 2), shade = (R() - 0.5) * vary;
    for (const dx of [0, -n]) {
      if (x + dx + w < 0 || x + dx > n) continue;
      for (const paint of [colour, shade > 0 ? `rgba(255,240,215,${shade})` : `rgba(0,0,0,${-shade})`]) { g.fillStyle = paint; g.beginPath(); g.roundRect(x + dx + gap, r * h + gap, w - 2 * gap, h - 2 * gap, gap * 2); g.fill(); }
    }
  }
  speckle(g, n, 5000, 0.13);
}
// A d20 seen from above, in the middle of an ornament.
function d20(g) {
  const at = (r, deg) => [r * Math.sin(deg * Math.PI / 180), -r * Math.cos(deg * Math.PI / 180)];
  const six = [0, 60, 120, 180, 240, 300].map(d => at(82, d)), three = [0, 120, 240].map(d => at(46, d));
  line(g, ...six, six[0]); line(g, ...three, three[0]);
  three.forEach((p, i) => { for (const k of [2 * i - 1, 2 * i, 2 * i + 1]) line(g, p, six[(k + 6) % 6]); });
}

// Ornaments are painted around the middle of a canvas of 1400 x 200.
function vine(g) {
  d20(g);
  mirrored(g, () => {
    const stem = x => 34 * Math.sin((x - 100) / 82 * Math.PI) * (1 - (x - 100) / 900);
    line(g, ...Array.from({ length: 124 }, (_, i) => [100 + i * 4, stem(100 + i * 4)]));
    for (let k = 0; k < 6; k++) {            // at each bend a curl to the hollow side and a leaf to the other
      const x = 141 + k * 82, y = stem(x), up = y > 0 ? -1 : 1, size = 1 - k * 0.09;
      line(g, ...Array.from({ length: 40 }, (_, i) => { const a = i / 39 * 3.3 * Math.PI, r = 30 * size * (1 - i / 48); return [x + 4 + r * Math.sin(a), y + up * (30 * size - r * Math.cos(a))]; }));
      g.beginPath(); g.moveTo(x - 6, y - up * 5); g.quadraticCurveTo(x - 4, y - up * 36 * size, x + 30 * size, y - up * 38 * size); g.quadraticCurveTo(x + 24 * size, y - up * 8, x - 6, y - up * 5); g.fill();
    }
    dot(g, 612, 0, 8); line(g, [634, 0], [684, 0]);
  });
}
function circuit(g) {
  d20(g);
  mirrored(g, () => {
    for (const up of [-1, 1]) {
      line(g, [74, up * 44], [150, up * 44], [180, up * 74], [330, up * 74], [360, up * 44], [470, up * 44]); ring(g, 482, up * 44, 11);
      line(g, [84, up * 14], [230, up * 14], [262, up * 46], [300, up * 46]); dot(g, 308, up * 46, 9);
      line(g, [230, up * 14], [380, up * 14], [396, 0]);
      line(g, [420, up * 74], [540, up * 74], [566, up * 48], [600, up * 48]); dot(g, 414, up * 74, 9); ring(g, 611, up * 48, 10);
    }
    line(g, [396, 0], [640, 0]); dot(g, 540, 0, 9); g.fillRect(646, -12, 24, 24);
  });
}
function runes(g) {
  const RUNES = [                            // strokes in a box of 1 x 2
    [[[0.2, 0], [0.2, 2]], [[0.2, 0.7], [0.9, 0.1]], [[0.2, 1.2], [0.9, 0.6]]],
    [[[0.15, 2], [0.15, 0], [0.85, 0.7], [0.85, 2]]],
    [[[0.2, 0], [0.2, 2]], [[0.2, 0.5], [0.85, 1], [0.2, 1.5]]],
    [[[0.2, 2], [0.2, 0], [0.8, 0.5], [0.2, 1], [0.85, 2]]],
    [[[0.2, 2], [0.2, 0], [0.8, 0.5], [0.2, 1], [0.8, 1.5], [0.2, 2]]],
    [[[0.1, 2], [0.1, 0], [0.5, 0.6], [0.9, 0], [0.9, 2]]],
    [[[0.3, 2], [0.3, 0], [0.85, 0.6]]],
  ];
  d20(g); g.lineWidth = 8;
  for (const side of [-1, 1]) RUNES.forEach((rune, k) => {
    const x = side * (150 + k * 76) - 24, size = 48;
    for (const stroke of side < 0 ? RUNES[6 - k] : rune) line(g, ...stroke.map(([a, b]) => [x + a * size, (b - 1) * size]));
  });
  mirrored(g, () => { g.lineWidth = 4; line(g, [112, -72], [660, -72]); line(g, [112, 72], [660, 72]); });
}

function hexagons(g, n, colour, width) {     // closes at the edges for n = 256
  g.strokeStyle = colour; g.lineWidth = width;
  const w = n / 4, h = n / 4;
  for (let r = -1; r <= 4; r++) for (let c = -1; c <= 4; c++) {
    const x = c * w + (r % 2 ? w / 2 : 0), y = r * h;
    line(g, [x, y + h / 3], [x + w / 2, y], [x + w, y + h / 3], [x + w, y + h]);
  }
}
function plates(g, n) {
  fill(g, n, '#3a4454'); speckle(g, n, 7000, 0.07, 40);
  g.strokeStyle = '#141920'; g.lineWidth = 3;
  line(g, [0, n / 2], [n, n / 2]); line(g, [n / 3, 0], [n / 3, n / 2]); line(g, [n * 0.7, n / 2], [n * 0.7, n]);
  g.fillStyle = '#7d8aa0'; for (const [x, y] of [[12, 12], [n / 3 + 12, 12], [n * 0.7 - 12, n / 2 + 12], [n - 12, n / 2 + 12]]) dot(g, x, y, 2.5);
}

const SERIF = 'Georgia, "Times New Roman", serif';
const TECH = '"DIN Alternate", "Bahnschrift", "Avenir Next", "Segoe UI", Roboto, sans-serif';
const CARVED = 'Copperplate, "Copperplate Gothic Bold", Georgia, "Times New Roman", serif';

export const SKINS = {
  classic: {
    page: {
      bg: '#1d130c', panel: '#2a1c12', line: '#57402c', ink: '#f5ead6', soft: '#c3ae92', accent: '#e0a526', onAccent: '#211303',
      field: '#140c07', back: '#20120a', alarm: '#ffb4a6', groups: ['#e0a526', '#e5606a', '#efe6d2', '#7ea6ee'], font: SERIF,
    },
    dice: {
      groups: [{ body: '#e0a526', ink: '#2a1700' }, { body: '#a3161f', ink: '#fff1da' }, { body: '#efe6d2', ink: '#20160c' }, { body: '#1d4a94', ink: '#eef4ff' }],
      font: SERIF, roughness: 0.42, metalness: 0,
    },
    floor: { paint: (g, n) => { fill(g, n, '#1c4a38'); speckle(g, n, 9000, 0.05); }, repeat: 3, roughness: 1 },
    rim: { paint: (g, n) => grain(g, n, '#5d3518'), roughness: 0.55 },
    table: { paint: (g, n) => grain(g, n, '#5d3518'), tint: '#6b4a33', repeat: 3, roughness: 0.8 },
    ornament: { paint: vine, colour: '#d9a441' },
    light: { sky: '#fff4e0', ground: '#4a3a2c', soft: 0.9, lamp: '#fff0d8', strong: 2.6, room: '#3a3129', gloss: 0.4 },
    sound: {                                 // decaying tones [Hz, loudness, seconds to fade], noise [loudness, seconds, dullness 0..1]
      felt: { tones: [[95, 0.9, 0.035], [170, 0.5, 0.025]], noise: [0.5, 0.018, 0.93], length: 0.16, loud: 0.9 },
      wood: { tones: [[410, 0.7, 0.035], [930, 0.45, 0.02], [1720, 0.25, 0.012]], noise: [0.35, 0.006, 0.6], length: 0.2, loud: 0.6 },
      die: { tones: [[2350, 0.5, 0.009], [3900, 0.4, 0.007], [6100, 0.25, 0.004]], noise: [0.3, 0.002, 0.1], length: 0.06, loud: 0.4 },
    },
  },
  scifi: {
    page: {
      bg: '#0a0f16', panel: '#141d29', line: '#2c4257', ink: '#e4f4fb', soft: '#93acbd', accent: '#35d6e6', onAccent: '#03171b',
      field: '#060a0f', back: '#0b0f15', alarm: '#ffa8b8', groups: ['#5ff3ff', '#ff7ad9', '#f2f6ff', '#b6ff5a'], font: TECH,
    },
    dice: {
      groups: [{ body: '#0c2a34', ink: '#5ff3ff' }, { body: '#37102e', ink: '#ff8ade' }, { body: '#333a45', ink: '#f7faff' }, { body: '#1c3010', ink: '#b6ff5a' }],
      font: TECH, roughness: 0.3, metalness: 0.35, glow: 0.85,
    },
    floor: { paint: (g, n) => { fill(g, n, '#26303d'); speckle(g, n, 5000, 0.05); hexagons(g, n, '#161c25', 5); }, glow: (g, n) => hexagons(g, n, '#0f4c5c', 1.6), repeat: 3, roughness: 0.7, metalness: 0.2 },
    rim: { paint: (g, n) => { fill(g, n, '#4a5566'); speckle(g, n, 9000, 0.09, 60); }, glow: (g, n) => { g.fillStyle = '#2bdcf0'; g.fillRect(0, n * 0.44, n, n * 0.12); }, roughness: 0.4, metalness: 0.6 },
    table: { paint: plates, tint: '#7b8797', repeat: 6, roughness: 0.6, metalness: 0.4 },
    ornament: { paint: circuit, colour: '#35d6e6', glow: 0.9 },
    light: { sky: '#dcefff', ground: '#2a3550', soft: 1.1, lamp: '#e6f2ff', strong: 2.3, room: '#28344a', gloss: 0.7 },
    sound: {
      felt: { tones: [[180, 0.8, 0.03], [545, 0.4, 0.022], [1310, 0.15, 0.015]], noise: [0.35, 0.008, 0.85], length: 0.16, loud: 0.75 },
      wood: { tones: [[870, 0.5, 0.06], [2140, 0.4, 0.045], [3480, 0.25, 0.03]], noise: [0.3, 0.004, 0.3], length: 0.3, loud: 0.45 },
      die: { tones: [[2900, 0.5, 0.016], [4700, 0.4, 0.012], [7300, 0.2, 0.007]], noise: [0.25, 0.0015, 0.1], length: 0.1, loud: 0.35 },
    },
  },
  dungeon: {
    page: {
      bg: '#171412', panel: '#26211d', line: '#51473d', ink: '#efe6d8', soft: '#b9ab97', accent: '#dc8a3a', onAccent: '#1d0f04',
      field: '#0f0d0b', back: '#1a1613', alarm: '#ffb09a', groups: ['#e4d8b8', '#e8776a', '#a9c472', '#98b3d6'], font: CARVED,
    },
    dice: {
      groups: [{ body: '#e4d8b8', ink: '#2a1c10' }, { body: '#7d1a14', ink: '#ffe6c8' }, { body: '#4a6628', ink: '#f6f5da' }, { body: '#3b5a86', ink: '#eef3fa' }],
      font: CARVED, roughness: 0.75, metalness: 0,
      texture: (g, w, h) => {                // pores and fine cracks
        for (let i = 0; i < 2600; i++) { g.fillStyle = `rgba(${i % 3 ? '40,24,8' : '255,250,235'},${0.16 * R()})`; g.fillRect(R() * w, R() * h, 1 + 2 * R(), 1 + 2 * R()); }
        g.lineWidth = 1.2;
        for (let i = 0; i < 46; i++) { let x = R() * w, y = R() * h; g.strokeStyle = `rgba(40,24,8,${0.1 + 0.16 * R()})`; line(g, ...Array.from({ length: 6 }, () => [x += (R() - 0.5) * 34, y += (R() - 0.3) * 26])); }
      },
    },
    floor: { paint: (g, n) => stones(g, n, '#48484a', '#29292a', 4, 3, 0.16), repeat: 2, roughness: 0.95 },
    rim: { paint: (g, n) => stones(g, n, '#8c8377', '#3a352f', 1, 6, 0.24), roughness: 0.95 },
    table: { paint: (g, n) => stones(g, n, '#5a5048', '#1a1714', 6, 4, 0.2), tint: '#6e645b', repeat: 6, roughness: 1 },
    ornament: { paint: runes, colour: '#e08a3c', glow: 0.55 },
    light: { sky: '#ffe2bd', ground: '#33291f', soft: 0.75, lamp: '#ffd9ac', strong: 2.8, room: '#33261b', gloss: 0.25 },
    sound: {
      felt: { tones: [[330, 0.6, 0.016], [780, 0.5, 0.012], [1500, 0.3, 0.008]], noise: [0.5, 0.008, 0.7], length: 0.1, loud: 0.75 },
      wood: { tones: [[240, 0.7, 0.024], [620, 0.5, 0.016], [1240, 0.3, 0.01]], noise: [0.6, 0.012, 0.75], length: 0.14, loud: 0.8 },
      die: { tones: [[1350, 0.6, 0.012], [2500, 0.4, 0.009], [4100, 0.2, 0.005]], noise: [0.3, 0.002, 0.2], length: 0.07, loud: 0.5 },
    },
  },
};
