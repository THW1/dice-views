// === CONTEXT ===
// Purpose:     Tests of own dice: notation, counting, what is accepted as symbol, name, file and link.
// === END CONTEXT ===
import test from 'node:test';
import assert from 'node:assert/strict';
import { PALETTE, COLOURS, BadSet, symbolsOf, dieName, freeName, faceText, inkFor, pack, readSet, readFile, encode, decode, equal } from '../site/sets.js';
import { parse, format, draw, display, evaluate } from '../site/core.js';

const raw = {
  diceViews: 1, name: 'Test game', dice: [
    { name: 'Courage', sides: 6, colour: '#2e7d4f', faces: ['⚔⚔', '⚔', '⚔☠', '☠', '', ''] },
    { name: 'Fate +/-', sides: 6, colour: null, faces: [['+', 1], ['+', 1], ['−', -1], ['−', -1], '', ''] },
  ],
};
const set = readSet(raw), own = set.dice;
const from = (...values) => () => values.shift() - 1;
const result = (text, ...values) => { const g = parse(text, own); return evaluate(g, draw(g, [], from(...values))); };

test('own dice are written with their name', () => {
  for (const [text, out] of [['2[courage]+1d6', '2[Courage]+1d6'], ['[Fate +/-]; 3 [ Courage ] - 1d4+2', '1[Fate +/-]; 3[Courage]-1d4+2']]) {
    assert.equal(format(parse(text, own)), out); assert.equal(format(parse(out, own)), out);
  }
  for (const [text, key] of [['[Luck]', 'noSuchOwn'], ['0[Courage]', 'notUnderstood'], ['2[Courage]!', 'notUnderstood'], ['2[Courage]kh1', 'notUnderstood'], ['[Courage', 'notUnderstood'], ['[]', 'noSuchOwn'], ['31[Courage]', 'tooManyDice']]) assert.throws(() => parse(text, own), e => e.key === key, text);
  assert.throws(() => parse('2[Courage]'), e => e.key === 'noSuchOwn');
});
test('symbols are counted, sides with a number are added', () => {
  const [a] = result('4[Courage]', 1, 3, 4, 5);
  assert.deepEqual(a.symbols, [['⚔', 3], ['☠', 2]]); assert.equal(a.sum, null);
  const [b] = result('4[Fate +/-]', 1, 2, 3, 6);
  assert.deepEqual(b.symbols, []); assert.equal(b.sum, 1);
  const [c] = result('1[Courage]+1d6+2', 2, 5);
  assert.deepEqual(c.symbols, [['⚔', 1]]); assert.equal(c.sum, 7);
  const [d] = result('2[Courage]', 5, 6); assert.deepEqual(d.symbols, []); assert.equal(d.sum, null);
});
test('left out dice do not count, equal sides stand together', () => {
  const g = parse('4[Courage]', own), dice = draw(g, [], from(2, 4, 1, 4));
  assert.deepEqual(evaluate(g, dice)[0].dice.map(d => d.value), [1, 2, 4, 4]);
  dice[2].out = true; assert.deepEqual(evaluate(g, dice)[0].symbols, [['⚔', 1], ['☠', 2]]);
});
test('before a throw the fullest side is up', () => assert.deepEqual(display(parse('[Courage]+[Fate +/-]', own)).map(d => d.value), [1, 1]));
test('what counts as a symbol', () => {
  assert.deepEqual(symbolsOf('⚔\uFE0F ☠'), ['⚔', '☠']); assert.deepEqual(symbolsOf('🔥💧★'), ['🔥', '💧']);
  assert.deepEqual(symbolsOf('S'), ['S']); assert.deepEqual(symbolsOf('👩‍🚀'), ['👩‍🚀']);
  for (const s of ['', ' ', '12', '\u202E', '\u200B', '\u0301', '\n', '\uE000', 'a' + '\u0301'.repeat(20), '1\uFE0F\u20E3']) assert.deepEqual(symbolsOf(s), [], JSON.stringify(s));
});
test('names', () => {
  assert.equal(dieName('  A[b];~\u202E  c '), 'Ab c'); assert.equal(dieName('x'.repeat(40)).length, 16);
  assert.equal(freeName('Die', ['die', 'Die 2']), 'Die 3');
  const long = 'x'.repeat(16), next = freeName(long, [long]); assert.equal(dieName(next), next);
});
test('file and link give the same set back', () => {
  assert.ok(equal(readFile(JSON.stringify(pack(set))), set)); assert.ok(equal(decode(encode(set)), set));
  assert.match(encode(set), /^[\w-]+$/);
  assert.deepEqual(pack(set), raw);
});
test('broken or foreign sets are refused', () => {
  const change = f => { const x = structuredClone(raw); f(x); return x; };
  for (const x of [null, 5, [], {}, change(x => { x.diceViews = 2; }), change(x => { x.name = ' '; }), change(x => { x.dice[0].sides = 7; }), change(x => { x.dice[0].faces.pop(); }),
    change(x => { x.dice[0].colour = 'red;background:url(//x)'; }), change(x => { x.dice[1].name = 'COURAGE'; }), change(x => { x.dice[0].faces[0] = ['⚔', 1.5]; }), change(x => { x.dice[0].faces[0] = {}; }),
    change(x => { x.dice[0].faces[0] = ['⚔', 1e9]; }), change(x => { x.dice = Array(13).fill(x.dice[0]); }), change(x => { delete x.dice[0].colour; })]) assert.throws(() => readSet(x), BadSet, JSON.stringify(x)?.slice(0, 80));
  for (const c of ['', '!!', 'abc', encode(set).slice(3)]) assert.throws(() => decode(c), BadSet, c);
  assert.throws(() => readFile('{'), BadSet);
  assert.equal(Object.keys(readSet(change(x => { x.dice[0].extra = 1; })).dice[0]).join(), 'name,sides,colour,faces');
});
test('the palette holds valid symbols that are text by default', () => {
  for (const s of PALETTE) { assert.deepEqual(symbolsOf(s), [s]); assert.ok(!/\p{Emoji_Presentation}/u.test(s), s); }
  assert.equal(new Set(PALETTE).size, PALETTE.length); assert.equal(faceText({ s: ['⚔'], v: null }), '⚔\uFE0E');
});
test('ink is readable on every colour', () => {
  const light = c => { const [r, g, b] = [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16) / 255).map(x => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  for (const c of [...COLOURS, '#777777', '#767676', '#ff0000', '#0000ff']) { const [a, b] = [light(c), light(inkFor(c))].sort((x, y) => y - x); assert.ok((a + 0.05) / (b + 0.05) >= 4.5, c); }
});
