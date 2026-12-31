// === CONTEXT ===
// Purpose:     Tests of the rules: written throws, draw, keep, left out, held, exploding, sums.
// Decisions:   The draw is tested with a fixed number source, plus one even-spread test with a limit so
//              wide that chance fails a build about once in a million runs.
// === END CONTEXT ===
import test from 'node:test';
import assert from 'node:assert/strict';
import { parse, format, below, draw, display, evaluate, hasRoom, SIDES, MAX_THROWN } from '../site/core.js';

const problem = key => e => e.key === key;
const dice = (text, values, change = {}) => {
  const groups = parse(text), all = draw(groups);
  all.forEach((d, i) => Object.assign(d, { value: values[i] }, change[i]));
  return evaluate(groups, all);
};

test('written throws are read and written back', () => {
  for (const [text, out] of [['d20+d4+5', '1d20+1d4+5'], ['2D20KH + 5 ; 2w6 - 1', '2d20kh1+5; 2d6-1'], ['d%', '1d100'],
    ['1d20-1d4', '1d20-1d4'], ['4d6kl3+2+3', '4d6kl3+5'], ['5+1d6', '1d6+5'], ['30d6', '30d6'], ['2d20k1', '2d20kh1'], ['D6!', '1d6!'], ['4d6!kl2+1d%!', '4d6!kl2+1d100!']]) {
    assert.equal(format(parse(text)), out);
    assert.equal(format(parse(out)), out);
  }
});
test('nonsense is refused', () => {
  for (const text of ['d7', '1d3']) assert.throws(() => parse(text), problem('noSuchDie'), text);
  for (const text of ['', ';', '5', '1d6;3']) assert.throws(() => parse(text), problem('noDice'), text);
  for (const text of ['abc', '1d6++2', '1d6+', '2d6kh3', '2d6kh0', '0d6', '1d6*2', '<b>', '1d6!!', '1d6kh1!', '+-1d6']) assert.throws(() => parse(text), problem('notUnderstood'), text);
  for (const text of ['31d6', '16d100', '20d6;11d4']) assert.throws(() => parse(text), problem('tooManyDice'), text);
  assert.throws(() => parse('d4;d4;d4;d4;d4'), problem('tooManyGroups'));
});
test('room for more dice counts d100 twice', () => {
  assert.equal(hasRoom(parse('29d6'), 6), true);
  assert.equal(hasRoom(parse('29d6'), 100), false);
});
test('draw rejects the incomplete last block', () => {
  const source = [2 ** 32 - 1, 2 ** 32 - 4, 7];
  assert.equal(below(6, () => source.shift()), 1);
  assert.equal(source.length, 0);
});
test('draw is even for every die', () => {
  for (const s of SIDES) {
    const N = 40000, count = Array(s).fill(0), e = N / s;
    for (let i = 0; i < N; i++) count[below(s)]++;
    const chi = count.reduce((t, c) => t + (c - e) ** 2 / e, 0), k = s - 1;
    assert.ok(chi < k + 5.5 * Math.sqrt(2 * k) + 15, `d${s}: ${chi}`);
  }
});
test('drawn values lie between 1 and the number of sides', () => {
  for (let i = 0; i < 200; i++) for (const d of draw(parse('5d4+5d6+5d20'))) assert.ok(d.value >= 1 && d.value <= d.sides);
});
test('d20 with support die and modifier', () => assert.equal(dice('1d20+1d4+5', [14, 3])[0].sum, 22));
test('subtracted die', () => assert.equal(dice('1d20-1d4', [14, 3])[0].sum, 11));
test('groups are summed on their own', () => assert.deepEqual(dice('1d20+5; 2d6+3', [14, 2, 6]).map(g => g.sum), [19, 11]));
test('keep highest and lowest', () => {
  assert.equal(dice('2d20kh1+5', [6, 17])[0].sum, 22);
  assert.equal(dice('2d20kl1', [6, 17])[0].sum, 6);
  assert.equal(dice('2d20kh1', [9, 9])[0].sum, 9);
  assert.equal(dice('4d6kh3', [1, 5, 3, 6])[0].sum, 14);
  assert.deepEqual(dice('2d20kh1', [6, 17])[0].dice.map(d => d.counts), [true, false]);
});
test('a die left out does not count, keep looks at the others', () => {
  assert.equal(dice('3d6', [1, 5, 3], { 1: { out: true } })[0].sum, 4);
  assert.equal(dice('2d20kh1', [6, 17], { 1: { out: true } })[0].sum, 6);
});
test('sorted by die, then from high to low', () =>
  assert.deepEqual(dice('2d4+1d100+1d20+2d6', [1, 4, 33, 7, 2, 5])[0].dice.map(d => [d.sides, d.value]), [[100, 33], [20, 7], [6, 5], [6, 2], [4, 4], [4, 1]]));
test('held dice stay, the rest is drawn again', () => {
  const groups = parse('5d6'), first = draw(groups, [], () => 5);        // all sixes
  const held = first.slice(1, 3).map(d => ({ ...d, held: true }));
  assert.deepEqual(draw(groups, held, () => 0).map(d => d.value), [1, 6, 6, 1, 1]);
});

// Exploding dice; the source gives values minus one.
const from = (...values) => () => values.shift() - 1;
test('the highest value throws one more die, again and again', () => {
  const groups = parse('2d6!+1'), all = draw(groups, [], from(6, 6, 2, 5));
  assert.deepEqual(all.map(d => [d.id, d.chain, d.wave, d.value]), [['0.0.0', '0.0.0', 0, 6], ['0.0.0.1', '0.0.0', 1, 6], ['0.0.0.2', '0.0.0', 2, 2], ['0.0.1', '0.0.1', 0, 5]]);
  assert.equal(evaluate(groups, all)[0].sum, 20);
  assert.equal(draw(parse('2d6'), [], from(6, 6)).length, 2);
});
test('a chain is kept and sorted by its total', () => {
  const groups = parse('3d6!kh1'), all = draw(groups, [], from(5, 6, 1, 6, 3)), [r] = evaluate(groups, all);
  assert.deepEqual(r.dice.map(d => [d.value, d.counts]), [[6, true], [3, true], [6, false], [1, false], [5, false]]);
  assert.equal(r.sum, 9);
});
test('a held chain stays whole and sets off nothing new', () => {
  const groups = parse('2d6!'), first = draw(groups, [], from(6, 2, 3)), held = first.filter(d => d.chain === '0.0.0').map(d => ({ ...d, held: true }));
  assert.deepEqual(draw(groups, held, from(4)).map(d => d.value), [6, 2, 4]);
});
test('explosions end when the tray is full', () => {
  const all = draw(parse('20d6!'), [], () => 5), hundred = draw(parse('15d100!'), [], () => 99);
  assert.equal(all.length, MAX_THROWN); assert.ok(all.some(d => d.cut));
  assert.equal(hundred.length, MAX_THROWN / 2);
});
test('exploding d6 give 4.2 on average', () => {
  let sum = 0; const N = 4000, groups = parse('10d6!');
  for (let i = 0; i < N; i++) sum += evaluate(groups, draw(groups))[0].sum;
  assert.ok(Math.abs(sum / N / 10 - 4.2) < 0.11, sum / N / 10);       // 6 standard deviations
});
test('before a throw nothing explodes', () => assert.deepEqual(display(parse('2d6!+1d4')).map(d => d.value), [6, 6, 4]));
