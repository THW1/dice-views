// === CONTEXT ===
// Purpose:     Tests that translations are complete, every text used exists, and the offline list is complete.
// === END CONTEXT ===
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { LANGUAGES } from '../site/texts.js';

const site = new URL('../site/', import.meta.url), read = f => readFileSync(new URL(f, site), 'utf8');
const slots = s => (s.match(/\{\w+\}/g) ?? []).sort();

test('all languages have the same texts and placeholders', () => {
  for (const [code, l] of Object.entries(LANGUAGES)) {
    assert.deepEqual(Object.keys(l).sort(), Object.keys(LANGUAGES.en).sort(), code);
    assert.equal(l.manual.length, LANGUAGES.en.manual.length, code);
    for (const [key, text] of Object.entries(l)) if (key !== 'manual') assert.deepEqual(slots(text), slots(LANGUAGES.en[key]), `${code}.${key}`);
  }
});
test('every text used exists', () => {
  const used = [...read('index.html').matchAll(/data-(?:t|label)="(\w+)"/g), ...read('app.js').matchAll(/\bt\('(\w+)'/g), ...read('editor.js').matchAll(/\b(?:t|fail)\('(\w+)'/g), ...read('core.js').matchAll(/Problem\('(\w+)'/g), ...read('app.js').matchAll(/note = '(\w+)'/g)].map(m => (m[1] === 'name' ? 'name_' : m[1]));
  assert.ok(used.length > 40);
  for (const key of used) assert.ok(key in LANGUAGES.en, key);
});
test('the manual names the buttons as they are', () => {
  for (const l of Object.values(LANGUAGES)) for (const key of ['roll', 'shake']) assert.ok(JSON.stringify(l.manual).includes(l[key]), l[key]);
});
test('the offline list has every script', () => {
  const list = [...read('sw.js').match(/FILES = \[(.*?)\]/)[1].matchAll(/'([^']+)'/g)].map(m => m[1]).sort();
  const real = ['', 'lang/', 'vendor/'].flatMap(d => readdirSync(new URL(d || '.', site)).filter(f => f.endsWith('.js') && f !== 'sw.js').map(f => d + f)).sort();
  assert.deepEqual(list, real);
});
