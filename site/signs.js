// === CONTEXT ===
// Purpose:     Draws the symbols of own dice at an even size, in the middle and thick enough, on the dice
//              (canvas) and in the page.
// Decisions:   Every device takes symbols from another font: ★ may fill its place while ☠ next to it is small
//              and drawn in hairlines. So each symbol is painted once unseen and its pixels are measured.
//              measureText() is not enough: it knows no thickness, and on Thomas' iPad the minus sat too high
//              (reproduced with a depth below the line that is never negative).
//              Shipping a symbol font was the alternative: the same look everywhere, but only for its symbols,
//              and people may type any.
// Constraints: Browsers that hide canvas contents against tracking give nonsense back; then the measure
//              touches the border or finds nothing, and the symbol is drawn as the font has it.
// Limitations: The d4 stays hard to read: three small symbols on every side.
// Used-by:     site/tray.js::numbersPicture, site/app.js::rows, site/editor.js::shape
// Tests:       tools/test_page.py
// === END CONTEXT ===
import { show } from './sets.js';

const EM = 128, W = 512, H = 256, LINE = 176;               // px: font size, canvas, base line
const SIZE = 0.86, THICK = 0.075, MOST = 0.05;               // em: larger side of a symbol; line width as a share of it, at most added
const PAGE = 'system-ui, sans-serif';                       // the same in index.html (.sign), else the measure is of another font
const known = new Map();

// What `text` covers, in em from its middle on the base line, y up: { w, h, x, y, thick, coloured }; null if unknown.
function measure(text, font) {
  const key = `${font}|${text}`;
  if (known.has(key)) return known.get(key);
  const g = Object.assign(document.createElement('canvas'), { width: W, height: H }).getContext('2d', { willReadFrequently: true });
  let found = null;
  if (g) {
    g.font = `700 ${EM}px ${font}`; g.textAlign = 'center'; g.fillText(text, W / 2, LINE);
    const { data } = g.getImageData(0, 0, W, H), on = i => data[i * 4 + 3] > 128;
    let left = W, right = -1, top = H, low = -1, area = 0, edge = 0, coloured = false;
    for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i++) {
      if (!on(i)) continue;
      left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); low = y; area++;
      if (!on(i - 1) || !on(i + 1) || !on(i - W) || !on(i + W)) edge++;
      if (data[i * 4] + data[i * 4 + 1] + data[i * 4 + 2] > 90) coloured = true;
    }
    if (area && left > 0 && top > 0 && right < W - 1 && low < H - 1) {
      found = { w: (right - left + 1) / EM, h: (low - top + 1) / EM, x: ((left + right + 1) / 2 - W / 2) / EM, y: (LINE - (top + low + 1) / 2) / EM, thick: 2 * area / edge / EM, coloured };
    }
  }
  known.set(key, found);
  return found;
}
// Factor to the common size, and the line to add (em before scaling).
function adjust(m) {
  const k = Math.max(0.6, Math.min(1.8, SIZE / Math.max(m.w, m.h))), size = Math.max(m.w, m.h);
  return { k, line: m.coloured ? 0 : Math.max(0, Math.min(MOST * size, THICK * size - m.thick)) };
}

// Paints a side of an own die around (0, 0). `h`: font size in px, `room`: width it may take.
export function drawSide(g, { s, v }, font, h, room) {
  const signs = s.map(x => { const text = show(x), m = measure(text, font); return { text, m, ...(m ? adjust(m) : { k: 1, line: 0 }) }; });
  if (!s.length && v !== null) { const text = String(v).replace('-', '−'); signs.push({ text, m: measure(text, font), k: 1, line: 0 }); }
  g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.lineJoin = 'round';
  for (const x of signs) { g.font = `700 ${EM}px ${font}`; x.w = x.m ? x.m.w * x.k : g.measureText(x.text).width / EM; }
  const gap = 0.12, wide = signs.reduce((sum, x) => sum + x.w, gap * (signs.length - 1)), px = h * Math.min(1, room / (wide * h));
  let at = -wide / 2;
  for (const { text, m, k, line, w } of signs) {
    g.save();
    g.translate((at + w / 2) * px, 0); g.scale(k * px / EM, k * px / EM);        // font size EM as measured
    g.font = `700 ${EM}px ${font}`;
    const x = m ? -m.x * EM : 0, y = (m ? m.y : 0.36) * EM;
    g.fillText(text, x, y);
    if (line) { g.lineWidth = line * EM; g.strokeStyle = g.fillStyle; g.strokeText(text, x, y); }
    g.restore();
    at += w + gap;
  }
  return { half: (signs[0]?.m?.h ?? 0.7) / 2 * px, wide: wide * px };
}

// CTX: The same for the page: an element with the symbol, sized and moved against the text around it.
// Depends: site/index.html:.sign
// Invariant: .sign names the font PAGE in weight 700; with another one ♥ came out clearly too large.
export function sign(symbol) {
  const text = show(symbol), e = document.createElement('i'), m = measure(text, PAGE);
  e.className = 'sign'; e.textContent = text;
  if (!m) return e;
  const { k, line } = adjust(m);
  e.style.fontSize = `${k.toFixed(3)}em`;
  e.style.top = `${(m.y - 0.36 / k).toFixed(3)}em`;       // its middle at half the height of the digits
  if (line) e.style.webkitTextStrokeWidth = `${line.toFixed(3)}em`;
  return e;
}
// A side of an own die in the page.
export const side = f => (f.s.length ? f.s.map(sign) : [f.v === null ? ' ' : String(f.v).replace('-', '−')]);
