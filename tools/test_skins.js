// === CONTEXT ===
// Purpose:     Tests that every skin is complete, readable and has a name in all languages.
// === END CONTEXT ===
import test from 'node:test';
import assert from 'node:assert/strict';
import { SKINS } from '../site/skins.js';
import { LANGUAGES } from '../site/texts.js';

const light = c => { const [r, g, b] = [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16) / 255).map(x => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a, b) => { const [x, y] = [light(a), light(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

test('all skins have the fields of the classic one', () => {
  const extra = new Set(['glow', 'texture', 'tint', 'metalness', 'repeat']);
  for (const [id, skin] of Object.entries(SKINS)) for (const part of Object.keys(SKINS.classic)) {
    const need = Object.keys(SKINS.classic[part]).filter(k => !extra.has(k));
    for (const k of need) assert.ok(k in skin[part], `${id}.${part}.${k}`);
    for (const k of Object.keys(skin[part])) assert.ok(need.includes(k) || extra.has(k), `unknown: ${id}.${part}.${k}`);
  }
});
test('numbers on the dice and texts on the page are readable', () => {
  for (const [id, { dice, page }] of Object.entries(SKINS)) {
    assert.equal(dice.groups.length, 4); assert.equal(page.groups.length, 4);
    for (const g of dice.groups) assert.ok(contrast(g.body, g.ink) >= 4.5, `${id}: ${g.ink} on ${g.body}`);
    for (const [a, b] of [[page.ink, page.bg], [page.ink, page.panel], [page.ink, page.field], [page.soft, page.bg], [page.soft, page.panel], [page.onAccent, page.accent], [page.alarm, page.bg]]) assert.ok(contrast(a, b) >= 4.5, `${id}: ${a} on ${b}`);
    for (const g of page.groups) { assert.ok(contrast(g, page.bg) >= 4.5, `${id}: ${g} on the page`); assert.ok(contrast(g, page.onAccent) >= 4.5, `${id}: held number on ${g}`); }
  }
});
test('page colours can take an opacity', () => { for (const { page } of Object.values(SKINS)) for (const k of ['bg', 'panel', 'field']) assert.match(page[k], /^#[0-9a-f]{6}$/); });
test('every skin has a name in every language', () => { for (const id of Object.keys(SKINS)) for (const l of Object.values(LANGUAGES)) assert.ok(l[`skin_${id}`], id); });
test('all pictures can be painted', () => {
  const g = new Proxy({}, { get: (t, k) => t[k] ?? (() => {}), set: (t, k, v) => { t[k] = v; return true; } });
  for (const s of Object.values(SKINS)) { for (const x of [s.floor, s.rim, s.table]) { x.paint(g, 256); x.glow?.(g, 256); } s.ornament.paint(g); s.dice.texture?.(g, 900, 900); }
});
