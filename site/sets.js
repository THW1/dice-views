// === CONTEXT ===
// Purpose:     Own dice: sets of dice with symbols on their sides, their checks, and the form in which they
//              are stored, saved as a file and sent as a link.
// Decisions:   A set holds the dice of one game; one set is in use at a time, so names need to be unique only
//              inside a set and a written throw stays short: 2[Courage].
//              One packed form for storage, file and link, read by the same function (readSet).
//              A side holds up to two symbols and perhaps a number. With a number it counts as that number and
//              the symbols are only its picture (+ − of Fate dice); without one the symbols are counted.
//              Opposite symbols do not cancel each other: agreed with Thomas (2026-12-31) as a later step.
//              Digits are no symbols: "2" counted three times would read as a number.
// Constraints: Phones show some symbols as coloured emoji. show() asks for the text form where Unicode has
//              one; the palette holds only symbols whose usual form is text (tested).
// Invariants:  Files and links come from strangers: everything goes through readSet(), which keeps known
//              fields only. A wrong form is refused; invisible and direction-changing characters are dropped.
//              Names never contain [ ] ; ~ because written throws and links are cut there.
// Used-by:     core.js (notation), signs.js and tray.js (picture), editor.js, app.js
// Tests:       node --test tools/test_sets.js
// === END CONTEXT ===
export const SHAPES = [4, 6, 8, 10, 12, 20];
export const MAX_DICE = 12, MAX_SETS = 20, MAX_SET_NAME = 24, MAX_NAME = 16;
const MAX_SYMBOLS = 2, MAX_POINTS = 999;

export const PALETTE = [...'⚔☠★☆✦✚✖✔●○◆◇▲△▼▽■□♥♦♣♠☀☾❄⚙⚖♛♞⚑∞+−!?'];
export const COLOURS = ['#2e7d4f', '#e3c21f', '#5b2a86', '#a3161f', '#4aa3df', '#d9731a', '#efe6d2', '#1b1b1f'];

export class BadSet extends Error {}

const parts = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;
const graphemes = text => (parts ? [...parts.segment(text)].map(p => p.segment) : [...text]);

// The symbols in a text, as typed or stored; everything that is none is dropped.
export function symbolsOf(text) {
  return graphemes(text).map(s => s.replace(/[\uFE0E\uFE0F]$/, ''))
    .filter(s => s && s.length <= 12 && !/^\p{M}|[\p{Nd}\p{Z}]/u.test(s) && !/\p{C}/u.test(s.replace(/[\u200D\uFE0F]/g, ''))).slice(0, MAX_SYMBOLS);
}
const clean = (text, max) => [...String(text).normalize('NFC').replace(/[\p{C}[\];~]/gu, '').replace(/\s+/g, ' ').trim()].slice(0, max).join('').trim();
export const dieName = text => clean(text, MAX_NAME);
export const setName = text => clean(text, MAX_SET_NAME);
export const same = (a, b) => a.toLowerCase() === b.toLowerCase();
// `name`, or with a number behind it if one of `others` has it; never longer than names may be (else it would
// be cut on the next load and could then clash).
export function freeName(name, others, max = MAX_NAME) {
  let free = name;
  for (let i = 2; others.some(o => same(o, free)); i++) free = `${clean(name, max - 3)} ${i}`;
  return free;
}

export const blank = () => ({ s: [], v: null });
export const show = s => (/^\p{Emoji}$/u.test(s) ? `${s}\uFE0E` : s);
export const faceText = f => (f.s.length ? f.s.map(show).join('') : f.v === null ? '' : String(f.v).replace('-', '−'));
export const tally = symbols => symbols.map(([s, n]) => `${show(s)} ${String(n).replace('-', '−')}`);       // as plain text

// Black or white, whichever reads better on `colour`; the worst case is 4.58 to 1.
export function inkFor(colour) {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(colour.slice(i, i + 2), 16) / 255).map(x => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.179 ? '#000000' : '#ffffff';
}

// --- packed form -----------------------------------------------------------------------------------
// { diceViews: 1, name, dice: [{ name, sides, colour: '#rrggbb' | null, faces: ['⚔⚔', '', ['+', 1]] }] }

export const pack = ({ name, dice }) => ({
  diceViews: 1, name, dice: dice.map(d => ({ name: d.name, sides: d.sides, colour: d.colour, faces: d.faces.map(f => (f.v === null ? f.s.join('') : [f.s.join(''), f.v])) })),
});

// CTX: The only way in for sets from storage, files and links.
// Used-by: site/app.js::load, site/app.js::readLink, site/editor.js::openFile
// Invariant: version 1 stays readable; a later form gets a new number.
export function readSet(raw) {
  const must = ok => { if (!ok) throw new BadSet(); };
  must(raw?.diceViews === 1 && typeof raw.name === 'string' && Array.isArray(raw.dice) && raw.dice.length <= MAX_DICE);
  const set = { name: setName(raw.name), dice: [] };
  must(set.name);
  for (const d of raw.dice) {
    must(typeof d?.name === 'string' && SHAPES.includes(d.sides) && Array.isArray(d.faces) && d.faces.length === d.sides);
    must(d.colour === null || (typeof d.colour === 'string' && /^#[0-9a-f]{6}$/i.test(d.colour)));
    const name = dieName(d.name);
    must(name && !set.dice.some(o => same(o.name, name)));
    set.dice.push({ name, sides: d.sides, colour: d.colour, faces: d.faces.map(f => {
      const [text, v] = Array.isArray(f) ? f : [f, null];
      must(typeof text === 'string' && text.length <= 40 && (v === null || (Number.isInteger(v) && Math.abs(v) <= MAX_POINTS)));
      return { s: symbolsOf(text), v };
    }) });
  }
  return set;
}
export function readFile(text) {
  let raw;
  try { raw = JSON.parse(text); } catch { throw new BadSet(); }
  return readSet(raw);
}
export const equal = (a, b) => JSON.stringify(pack(a)) === JSON.stringify(pack(b));

// For links: letters, digits, - and _ only, so no messenger cuts them.
export function encode(set) {
  const bytes = new TextEncoder().encode(JSON.stringify(pack(set)));
  return btoa(Array.from(bytes, b => String.fromCharCode(b)).join('')).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}
export function decode(code) {
  let text;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(atob(code.replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0))); } catch { throw new BadSet(); }
  return readFile(text);
}
