// === CONTEXT ===
// Purpose:     Rules of Dice Views without browser code: reading written throws, drawing values,
//              keep highest/lowest, sorting and sums.
// Decisions:   Values are drawn here and only here; the physics never sees them (see throw.js).
//              Drawing uses rejection instead of a plain remainder, which would favour low values.
//              Notation follows Roll20 (kh/kl); unknown input is refused, never guessed.
//              d100 is one die with one value here; tray.js shows it as two d10.
// Invariants:  Values of a die are 0-based faces only in shapes.js; here they are what counts (1..sides).
//              A die left out by hand is ignored before keep highest/lowest is applied.
// Tests:       node --test tools/test_core.js
// === END CONTEXT ===
export const SIDES = [4, 6, 8, 10, 12, 20, 100];
export const MAX_BODIES = 30;              // dice in the tray; tested up to here, see throw.js
export const MAX_GROUPS = 4;
const MAX_MOD = 999;

// An error for the user: key and values of a text in lang/*.js, put into words by app.js.
export class Problem extends Error {
  constructor(key, values = {}) { super(key); Object.assign(this, { key, values }); }
}

const bodies = groups => groups.reduce((s, g) => s + g.terms.reduce((t, x) => t + x.n * (x.sides === 100 ? 2 : 1), 0), 0);

// "2d20kh1+1d4+5; 2d6" -> [{ terms: [{ n, sides, sign, keep: null | { high, n } }], mod }]
export function parse(text) {
  const parts = text.toLowerCase().replace(/\s+/g, '').replace(/[−–]/g, '-').split(';').filter(Boolean);
  if (parts.length > MAX_GROUPS) throw new Problem('tooManyGroups', { max: MAX_GROUPS });
  const groups = parts.map(part => {
    const group = { terms: [], mod: 0 };
    const pieces = part.match(/[+-]?[^+-]+/g) || [];
    if (pieces.join('') !== part) throw new Problem('notUnderstood', { part });
    for (const piece of pieces) {
      const m = /^([+-]?)(?:(\d{0,3})[dw](\d{1,3}|%)(?:k([hl]?)(\d{0,2}))?|(\d{1,4}))$/.exec(piece);
      if (!m) throw new Problem('notUnderstood', { part: piece });
      const sign = m[1] === '-' ? -1 : 1;
      if (m[6]) { group.mod += sign * +m[6]; continue; }
      const n = m[2] === '' ? 1 : +m[2], sides = m[3] === '%' ? 100 : +m[3];
      if (!SIDES.includes(sides)) throw new Problem('noSuchDie', { die: 'd' + m[3] });
      if (n < 1) throw new Problem('notUnderstood', { part: piece });
      const keep = m[4] === undefined ? null : { high: m[4] !== 'l', n: m[5] === '' ? 1 : +m[5] };
      if (keep && (keep.n < 1 || keep.n > n)) throw new Problem('notUnderstood', { part: piece });
      group.terms.push({ n, sides, sign, keep });
    }
    if (!group.terms.length) throw new Problem('noDice');
    if (Math.abs(group.mod) > MAX_MOD) throw new Problem('notUnderstood', { part });
    return group;
  });
  if (!groups.length) throw new Problem('noDice');
  if (bodies(groups) > MAX_BODIES) throw new Problem('tooManyDice', { max: MAX_BODIES });
  return groups;
}

const signed = (sign, text, first) => (sign < 0 ? '-' : first ? '' : '+') + text;
const formatGroup = g => g.terms.map((t, i) => signed(t.sign, `${t.n}d${t.sides}${t.keep ? (t.keep.high ? 'kh' : 'kl') + t.keep.n : ''}`, !i)).join('')
  + (g.mod ? signed(g.mod, Math.abs(g.mod), !g.terms.length) : '');
export const format = groups => groups.filter(g => g.terms.length).map(formatGroup).join('; ');

export const hasRoom = (groups, sides) => bodies(groups) + (sides === 100 ? 2 : 1) <= MAX_BODIES;

// Even whole number in 0..n-1 from a source of even 32-bit numbers.
export function below(n, next = cryptoNext) {
  const limit = Math.floor(2 ** 32 / n) * n;
  let x;
  do x = next(); while (x >= limit);
  return x % n;
}
function cryptoNext() { return crypto.getRandomValues(new Uint32Array(1))[0]; }

// CTX: The id (group.term.number) is how a die is recognised across throws.
// Used-by: site/app.js::toggle, site/tray.js::set
// Invariant: same written throw, same ids in the same order; else held dice change their value or their mesh.
// New dice for a throw. `held` are dice of the last throw that stay; they must come from the same groups.
export function draw(groups, held = [], next) {
  const kept = new Map(held.map(d => [d.id, d]));
  return groups.flatMap((g, group) => g.terms.flatMap((t, term) => Array.from({ length: t.n }, (_, i) => {
    const id = `${group}.${term}.${i}`;
    return kept.get(id) || { id, group, term, sides: t.sides, sign: t.sign, value: 1 + below(t.sides, next), held: false, out: false };
  })));
}

const byRank = (a, b) => b.sides - a.sides || b.value - a.value;

// Per group: dice sorted for display, each with `counts`, and the sum. A new group without dice (always the last) is left out.
export function evaluate(groups, dice) {
  return groups.filter(g => g.terms.length).map((g, group) => {
    const mine = dice.filter(d => d.group === group);
    const counting = new Set(g.terms.flatMap((t, term) => {
      const own = mine.filter(d => d.term === term && !d.out).sort(byRank);
      if (!t.keep) return own;
      return t.keep.high ? own.slice(0, t.keep.n) : own.slice(-t.keep.n);
    }));
    return {
      dice: [...mine].sort(byRank).map(d => ({ ...d, counts: counting.has(d) })),
      mod: g.mod,
      sum: [...counting].reduce((s, d) => s + d.sign * d.value, g.mod),
    };
  });
}
