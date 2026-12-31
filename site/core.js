// === CONTEXT ===
// Purpose:     Rules of Dice Views without browser code: reading written throws, drawing values,
//              keep highest/lowest, sorting and sums.
// Decisions:   Values are drawn here and only here; the physics never sees them (see throw.js).
//              Drawing uses rejection instead of a plain remainder, which would favour low values.
//              Notation follows Roll20 (kh/kl); unknown input is refused, never guessed.
//              d100 is one die with one value here; tray.js shows it as two d10.
//              Exploding dice (d6!): each die that shows its highest value throws one more like it, and so on.
//              A die and those it set off form a chain that is kept, dropped, held and left out as one; for
//              "keep highest" its total counts (Savage Worlds needs that; Roll20 compares single dice).
//              The switch belongs to a kind of die in the notation, not to the whole app: attack and damage in
//              one throw often follow different rules. The button in app.js sets it for a whole group.
//              Own dice are written [Name]; `own` in a term or die is the die of the set in use (sets.js). Their value
//              is the side drawn; what it is worth or shows stands in own.faces. They neither explode nor take
//              "keep": there is no highest symbol.
// Invariants:  Values of a die are 0-based faces only in shapes.js; here they are what counts (1..sides).
//              A die left out by hand is ignored before keep highest/lowest is applied.
// Tests:       node --test tools/test_core.js, tools/test_sets.js
// === END CONTEXT ===
import { same } from './sets.js';

export const SIDES = [4, 6, 8, 10, 12, 20, 100];
export const MAX_BODIES = 30;              // dice in the tray; tested up to here, see throw.js
export const MAX_GROUPS = 4;
// CTX: Most bodies in the tray, incl. those set off. The dice of earlier waves wait on the shelf, so this limit
//      also keeps room for the next wave: with 59 waiting, 3.1 cm of depth remain in the worst shape of tray, and
//      the largest die needs 2.8. 30d4! would pass 60 about once in 100,000 throws.
// Depends: site/tray.js::shelfDepth, site/tray.js::arena
// Invariant: raising it needs a larger tray or a denser shelf.
export const MAX_THROWN = 60;
const MAX_MOD = 999;

// An error for the user: key and values of a text in lang/*.js, put into words by app.js.
export class Problem extends Error {
  constructor(key, values = {}) { super(key); Object.assign(this, { key, values }); }
}

const bodies = groups => groups.reduce((s, g) => s + g.terms.reduce((t, x) => t + x.n * (x.sides === 100 ? 2 : 1), 0), 0);

// "2d20kh1+1d4+5; 2d6" -> [{ terms: [{ n, sides, sign, explode, keep: null | { high, n }, own? }], mod }]
// `own`: the dice of the set in use, for terms such as 2[Courage].
export function parse(text, own = []) {
  const names = [];                        // taken out first, as they may contain blanks, + and -
  const named = x => x.replace(/\[(\d+)\]/g, (_, i) => `[${names[i]}]`);
  const parts = text.replace(/\[([^\]]*)\]/g, (_, x) => `[${names.push(x.trim()) - 1}]`).toLowerCase().replace(/\s+/g, '').replace(/[−–]/g, '-').split(';').filter(Boolean);
  if (parts.length > MAX_GROUPS) throw new Problem('tooManyGroups', { max: MAX_GROUPS });
  const groups = parts.map(part => {
    const group = { terms: [], mod: 0 };
    const pieces = part.match(/[+-]?[^+-]+/g) || [];
    if (pieces.join('') !== part) throw new Problem('notUnderstood', { part: named(part) });
    for (const piece of pieces) {
      const o = /^([+-]?)(\d{0,3})\[(\d+)\]$/.exec(piece);
      if (o) {
        const die = own.find(d => same(d.name, names[o[3]])), n = o[2] === '' ? 1 : +o[2];
        if (!die) throw new Problem('noSuchOwn', { die: names[o[3]] });
        if (n < 1) throw new Problem('notUnderstood', { part: named(piece) });
        group.terms.push({ n, sides: die.sides, sign: o[1] === '-' ? -1 : 1, explode: false, keep: null, own: die });
        continue;
      }
      const m = /^([+-]?)(?:(\d{0,3})[dw](\d{1,3}|%)(!?)(?:k([hl]?)(\d{0,2}))?|(\d{1,4}))$/.exec(piece);
      if (!m) throw new Problem('notUnderstood', { part: named(piece) });
      const sign = m[1] === '-' ? -1 : 1;
      if (m[7]) { group.mod += sign * +m[7]; continue; }
      const n = m[2] === '' ? 1 : +m[2], sides = m[3] === '%' ? 100 : +m[3];
      if (!SIDES.includes(sides)) throw new Problem('noSuchDie', { die: 'd' + m[3] });
      if (n < 1) throw new Problem('notUnderstood', { part: piece });
      const keep = m[5] === undefined ? null : { high: m[5] !== 'l', n: m[6] === '' ? 1 : +m[6] };
      if (keep && (keep.n < 1 || keep.n > n)) throw new Problem('notUnderstood', { part: piece });
      group.terms.push({ n, sides, sign, explode: m[4] === '!', keep });
    }
    if (!group.terms.length) throw new Problem('noDice');
    if (Math.abs(group.mod) > MAX_MOD) throw new Problem('notUnderstood', { part: named(part) });
    return group;
  });
  if (!groups.length) throw new Problem('noDice');
  if (bodies(groups) > MAX_BODIES) throw new Problem('tooManyDice', { max: MAX_BODIES });
  return groups;
}

const signed = (sign, text, first) => (sign < 0 ? '-' : first ? '' : '+') + text;
const formatGroup = g => g.terms.map((t, i) => signed(t.sign, t.own ? `${t.n}[${t.own.name}]` : `${t.n}d${t.sides}${t.explode ? '!' : ''}${t.keep ? (t.keep.high ? 'kh' : 'kl') + t.keep.n : ''}`, !i)).join('')
  + (g.mod ? signed(g.mod, Math.abs(g.mod), !g.terms.length) : '');
export const format = groups => groups.filter(g => g.terms.length).map(formatGroup).join('; ');

const size = sides => (sides === 100 ? 2 : 1);
export const hasRoom = (groups, sides) => bodies(groups) + size(sides) <= MAX_BODIES;

// Even whole number in 0..n-1 from a source of even 32-bit numbers.
export function below(n, next = cryptoNext) {
  const limit = Math.floor(2 ** 32 / n) * n;
  let x;
  do x = next(); while (x >= limit);
  return x % n;
}
function cryptoNext() { return crypto.getRandomValues(new Uint32Array(1))[0]; }

const newDie = (group, term, i, { sides, sign, own }, value) => ({ id: `${group}.${term}.${i}`, chain: `${group}.${term}.${i}`, wave: 0, group, term, sides, sign, own, value, held: false, out: false });
const eachDie = (groups, make) => groups.flatMap((g, group) => g.terms.flatMap((t, term) => Array.from({ length: t.n }, (_, i) => make(group, term, i, t)).flat()));

// CTX: The id (group.term.number) is how a die is recognised across throws. A die set off by another has one
//      number more; `chain` is the id of the first one, `wave` says in which throw it flies (0 = the first).
// Used-by: site/app.js::toggle, site/app.js::playWaves, site/tray.js::set
// Invariant: same written throw, same ids in the same order; else held dice change their value or their mesh.
// New dice for a throw. `held` are dice of the last throw that stay; they must come from the same groups.
export function draw(groups, held = [], next) {
  let room = MAX_THROWN - bodies(groups) - held.filter(d => d.wave).reduce((s, d) => s + size(d.sides), 0);
  return eachDie(groups, (group, term, i, t) => {
    const kept = held.filter(d => d.chain === `${group}.${term}.${i}`);
    if (kept.length) return kept;
    const chain = [newDie(group, term, i, t, 1 + below(t.sides, next))];
    for (let last = chain[0]; t.explode && last.value === t.sides; chain.push(last)) {
      if (room < size(t.sides)) { last.cut = true; break; }
      room -= size(t.sides);
      last = { ...last, id: `${chain[0].id}.${chain.length}`, wave: chain.length, value: 1 + below(t.sides, next) };
    }
    return chain;
  });
}
// The chosen dice before a throw, each showing its highest number, or the side of an own die with the most on it.
const fullest = own => own.faces.reduce((best, f, i) => (f.s.length + (f.v !== null) > own.faces[best].s.length + (own.faces[best].v !== null) ? i : best), 0) + 1;
export const display = groups => eachDie(groups, (group, term, i, t) => newDie(group, term, i, t, t.own ? fullest(t.own) : t.sides));

const face = d => d.own?.faces[d.value - 1];
const points = d => (d.own ? face(d).v ?? 0 : d.value);
const byRank = (a, b) => b.sides - a.sides || a.kind - b.kind || b.value - a.value || b.symbols - a.symbols || a.side - b.side;     // equal sides next to each other

// Per group: dice sorted for display, each with `counts`, and the sum (null if nothing in the group has a number)
// and `symbols` as [symbol, how often], in the order in which they stand on the dice. A new group without dice (always the last) is left out.
export function evaluate(groups, dice) {
  return groups.filter(g => g.terms.length).map((g, group) => {
    const mine = dice.filter(d => d.group === group);
    const chains = [...new Set(mine.map(d => d.chain))].map(id => mine.filter(d => d.chain === id))
      .map(list => {
        const [d] = list;
        return { list, term: d.term, sides: d.sides, out: d.out, value: list.reduce((s, x) => s + points(x), 0), kind: d.own ? d.term : -1, symbols: face(d)?.s.length ?? 0, side: d.own ? d.value : 0 };
      }).sort(byRank);
    const counting = new Set(g.terms.flatMap((t, term) => {
      const own = chains.filter(c => c.term === term && !c.out);
      return !t.keep ? own : t.keep.high ? own.slice(0, t.keep.n) : own.slice(-t.keep.n);
    }).flatMap(c => c.list));
    const symbols = new Map(g.terms.flatMap(t => (t.own?.faces ?? []).filter(f => f.v === null).flatMap(f => f.s.map(s => [s, 0]))));
    for (const d of counting) if (d.own && face(d).v === null) for (const s of face(d).s) symbols.set(s, symbols.get(s) + d.sign);
    const numbers = g.mod !== 0 || g.terms.some(t => !t.own || t.own.faces.some(f => f.v !== null));
    return {
      dice: chains.flatMap(c => c.list).map(d => ({ ...d, counts: counting.has(d) })),
      mod: g.mod,
      sum: numbers ? [...counting].reduce((s, d) => s + d.sign * points(d), g.mod) : null,
      symbols: [...symbols].filter(([, n]) => n),
    };
  });
}
