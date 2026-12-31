// === CONTEXT ===
// Purpose:     Prints the NUMBERS table for site/shapes.js: opposite faces add up to a constant, and
//              the numbers around each corner have similar sums. Run again only if the corner order changes.
// === END CONTEXT ===
import { SHAPES, dot } from '../site/shapes.js';

let seed = 1;
const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
const out = {};
for (const sides of [6, 8, 10, 12, 20]) {
  const { faces, corners } = SHAPES[sides];
  const other = faces.map(f => faces.findIndex(g => dot(f.n, g.n) < -1 + 1e-6));
  const at = corners.map((_, q) => faces.map((_, i) => i).filter(i => faces[i].corners.includes(q)));
  const mean = (sides - 1) / 2;
  const cost = num => at.reduce((s, list) => s + (list.reduce((t, i) => t + num[i], 0) - mean * list.length) ** 2, 0);
  let best, bestCost = Infinity;
  for (let start = 0; start < 40; start++) {
    const num = [], pairs = faces.map((_, i) => i).filter(i => i < other[i]);
    pairs.map(i => [rnd(), i]).sort((a, b) => a[0] - b[0]).forEach(([, i], v) => { const flip = rnd() < 0.5; num[i] = flip ? v : sides - 1 - v; num[other[i]] = sides - 1 - num[i]; });
    let c = cost(num);
    for (let step = 0; step < 4000; step++) {
      const a = Math.floor(rnd() * sides), b = Math.floor(rnd() * sides), t = [...num];
      [t[a], t[b]] = [t[b], t[a]];
      if (b !== other[a]) { t[other[a]] = sides - 1 - t[a]; t[other[b]] = sides - 1 - t[b]; }
      const n = cost(t);
      if (n <= c) { c = n; t.forEach((x, i) => { num[i] = x; }); }
    }
    if (c < bestCost) { bestCost = c; best = [...num]; }
  }
  out[sides] = best;
}
console.log(`{\n${Object.entries(out).map(([s, n]) => `  ${s}: [${n.join(', ')}],`).join('\n')}\n}`);
