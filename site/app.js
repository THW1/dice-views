// === CONTEXT ===
// Purpose:     State and controls of Dice Views: which dice, one throw from tap to sum, holding,
//              saved and last throws, shaking, full screen, choice of the look, the own dice in use.
// Decisions:   The written throw is the single form in which a throw is saved, linked and shown; buttons
//              and text field both change `groups`. A throw with own dice also needs its set: saved throws hold the
//              name of the set, links the whole set.
//              The sum appears only after the dice have come to rest, so it does not spoil the throw.
//              A link fills in a throw but never rolls, so opening one has no effect of its own.
//              Full screen is a remembered choice. Its panels close by themselves on every throw.
//              The browser's own full screen is asked for on top where it exists, but not on iOS: the iPhone
//              has none for pages, and on the iPad a flick down would leave it.
//              The page must work without picture (no WebGL) and without physics (not loaded): the draw
//              is the same, only the tumbling is missing.
// Constraints: Motion access on iOS must be asked for directly in a tap, on every visit. If Shake was on
//              last time, the first tap on Roll asks.
// Invariants:  Changing the dice drops the last result and everything held (ids refer to the old throw).
//              Stored data and links are read through core.parse and sets.readSet; names are shown as plain text.
// Related:     sets.js and editor.js (own dice), core.js (rules), throw.js (physics), tray.js (picture), shake.js, sound.js, skins.js, texts.js
// Limitations: If the browser refuses to store data, nobody is told; everything holds until the page is closed.
// Tests:       tools/test_page.py
// === END CONTEXT ===
import { SIDES, MAX_GROUPS, Problem, parse, format, hasRoom, draw, display, evaluate } from './core.js';
import { loadPhysics, simulate } from './throw.js';
import { Tray } from './tray.js';
import { allowMotion, mustAsk, listen } from './shake.js';
import { Sound } from './sound.js';
import { SKINS } from './skins.js';
import { BadSet, readSet, pack, encode, decode, faceText, tally } from './sets.js';
import { Editor } from './editor.js';
import { sign, side } from './signs.js';
import { el, copyLink } from './dom.js';
import { LANGUAGES, language, setLanguage, t, manual } from './texts.js';

const $ = id => document.getElementById(id);
const MARKS = ['●', '◆', '▲', '■'];
const KEY = 'dice-views', MAX_LAST = 20;

const colour = (e, group) => { e.style.setProperty('--c', `var(--g${group})`); return e; };

// --- stored data ---------------------------------------------------------------------------------

const readable = (text, own) => { try { return format(parse(text, own)); } catch { return null; } };
let written = null;                          // what this tab last read or wrote
function load() {
  let raw = null;
  try { written = localStorage.getItem(KEY); raw = JSON.parse(written); } catch { /* no or broken storage: start fresh */ }
  const list = x => (Array.isArray(x) ? x : []);
  const sets = list(raw?.sets).flatMap(s => { try { return [readSet(s)]; } catch { return []; } }), ownOf = name => sets.find(s => s.name === name)?.dice;
  return {
    sets, set: ownOf(raw?.set) ? raw.set : null,             // `set`: name of the set in use
    saved: list(raw?.saved).filter(s => typeof s?.name === 'string' && readable(String(s.text), ownOf(s.set))).map(s => ({ name: s.name.slice(0, 40), text: readable(String(s.text), ownOf(s.set)), ...(ownOf(s.set) && { set: s.set }) })),
    last: list(raw?.last).filter(l => typeof l?.text === 'string' && Array.isArray(l.sums)).map(l => ({ text: l.text, sums: l.sums.map(String) })).slice(0, MAX_LAST),
    text: readable(String(raw?.text), ownOf(raw?.set)) ?? '1d20+1d4',
    shake: raw?.shake === true,
    sound: raw?.sound === true,
    full: raw?.full === true,
    skin: Object.hasOwn(SKINS, raw?.skin ?? '') ? raw.skin : 'classic',
  };
}
// CTX: What visitors have stored under KEY (and links they have sent) must stay readable by later versions.
// Depends: site/core.js::parse, site/core.js::format, site/sets.js::pack, site/sets.js::readSet
// Invariant: a change of the notation keeps the old one readable; entries that cannot be read are dropped silently.
const store = load();
function keep() {
  const text = JSON.stringify({ v: 1, ...store, sets: store.sets.map(pack) });
  try { localStorage.setItem(KEY, text); written = text; } catch { /* holds until the page is closed */ }
}

// --- state ---------------------------------------------------------------------------------------

const active = () => store.sets.find(s => s.name === store.set), own = () => active()?.dice ?? [];
let groups = parse(store.text, own()), selected = 0;
let showOwn = groups.some(g => g.terms.some(x => x.own));       // the row of dice shows the own ones
let dice = null;                             // the last throw, null before it
let busy = false, bursting = 0, message = null, note = null, ms = null;
let tray = null, physics = null, stopListening = null, stopRattle = null;
const sound = new Sound(SKINS[store.skin].sound);
const still = matchMedia('(prefers-reduced-motion: reduce)');

const name = sides => `d${sides}`;
const usual = g => g.terms.filter(x => !x.own);                 // own dice do not explode
const explodes = g => usual(g).length > 0 && usual(g).every(x => x.explode);
const signed = n => String(n).replace('-', '−');
const dieText = d => (d.own ? `${d.own.name} ${faceText(d.own.faces[d.value - 1]) || t('blankSide')}` : t('die', d));
const resultOf = g => [...(g.sum === null ? [] : [signed(g.sum)]), ...tally(g.symbols)].join(' ') || '–';

function changed({ fromText = false } = {}) {
  dice = null; message = null;
  selected = Math.min(selected, groups.length - 1);
  store.text = format(groups) || store.text;
  if (!fromText) $('text').value = format(groups);
  keep(); preview(); show();
}
function use({ text, set }) {
  if (set && set !== store.set) chooseSet(store.sets.find(s => s.name === set));
  $('text').value = text;                    // refused with a message if a die of the set is gone
  return readText();
}

// --- own dice ------------------------------------------------------------------------------------

// Drops dice that are not in the set in use, and takes over changes of shape.
function tidyGroups() {
  const dice = own();
  groups = groups.map(g => ({ ...g, terms: g.terms.filter(x => !x.own || dice.includes(x.own)) })).filter(g => g.terms.length);
  if (!groups.length) groups = [{ terms: [], mod: 0 }];
  for (const g of groups) for (const x of g.terms) if (x.own) x.sides = x.own.sides;
  changed();
}
function chooseSet(set) { store.set = set?.name ?? null; showOwn = !!set; tidyGroups(); }

// CTX: The designer changes the dice of store.sets in place; terms and dice of a throw point to the same objects.
// Depends: site/editor.js::setView, site/core.js::evaluate
// Invariant: a change drops the last throw at once (a die may have lost the side it shows); groups follow on closing.
let edited = false;
const editor = new Editor($('ownDialog'), store.sets, {
  active,
  use: (set, text) => { forgetLink(); chooseSet(set); if (text) use({ text }); },
  edited: () => { edited = true; dice = null; reserved = ''; store.text = format(groups) || store.text; keep(); },
  renamed: (set, from, to) => { for (const s of store.saved) if (s.set === set.name) s.text = s.text.replaceAll(`[${from}]`, () => `[${to}]`); },
  renamedSet: (from, to) => { if (store.set === from) store.set = to; for (const s of store.saved) if (s.set === from) s.set = to; },
  removed: set => { store.saved = store.saved.filter(s => s.set !== set.name); },
  link: code => addressOf('', code),
  onClose: () => { forgetLink(); if (edited) { edited = false; tidyGroups(); } },
});
// CTX: Each tab writes everything it knows. Without this an old tab would undo a set designed in another one.
// Depends: site/app.js::load, site/app.js::keep
// Invariant: not during a throw or while the designer is open; both hold on to the dice of the sets. What another
//            tab stores in that time is lost with the next keep(); accepted, as it takes two tabs in use at once.
function takeOver() {
  let now = null;
  try { now = localStorage.getItem(KEY); } catch { return; }
  if (now === null || now === written || busy || $('ownDialog').open) return;
  const fresh = load(), text = format(groups), same = JSON.stringify(fresh.sets) === JSON.stringify(store.sets);
  Object.assign(store, { saved: fresh.saved, last: fresh.last });
  if (same) { show(); return; }
  store.sets.splice(0, store.sets.length, ...fresh.sets);
  if (!active()) store.set = fresh.set;
  try { groups = parse(text, own()); } catch { store.set = fresh.set; groups = parse(fresh.text, own()); }
  selected = 0; reserved = '';
  changed();
}
// Once a set from a link is decided on, the address must not offer it again on every reload.
function forgetLink() { if (location.hash.includes('~')) history.replaceState(null, '', location.pathname + location.search); }

// A link to a throw, to a set, or to a throw together with the set it needs.
const addressOf = (text, code) => `${location.origin}${location.pathname}#${encodeURI(text.replaceAll('; ', ';')).replace(/[[\]']/g, c => `%${c.charCodeAt(0).toString(16)}`)}${code ? `~${code}` : ''}`;

// Before a throw the chosen dice lie in the tray, each showing its highest number.
function preview() {
  if (!tray) return;
  tray.set(evaluate(groups, display(groups)).flatMap(g => g.dice.map(d => ({ ...d, counts: true }))));
  tray.place(); tray.wake();
}

// Puts the dice where they belong without motion: the last throw, or the preview before it.
function lay() {
  if (!tray) return;
  if (dice) { tray.set(arranged(true)); tray.place(); tray.wake(); } else preview();
}

// Reads the text field. While typing (`quiet`) an unfinished throw is no error yet.
// CTX: Runs on every key, so that leaving the field changes nothing. Rebuilding the buttons when the field
//      loses the focus would swallow the tap that took it (found by tools/test_page.py).
// Invariant: without a change of the dice only the message is updated here, no button is replaced.
function readText(quiet = false) {
  let good = true;
  message = null;
  try {
    const next = parse($('text').value, own());
    if (format(next) !== format(groups)) { groups = next; selected = 0; changed({ fromText: true }); }
  } catch (e) {
    if (!(e instanceof Problem)) throw e;
    good = false;
    if (!quiet) message = e;
  }
  showMessage();
  return good;
}

// --- one throw -----------------------------------------------------------------------------------

const arranged = (real, some = dice) => evaluate(groups, some).flatMap(g => g.dice.map(d => (real ? d : { ...d, counts: true })));

// CTX: Dice set off by others fly in throws of their own (waves), as at the table. All values are drawn before
//      the first one; the dice of earlier waves wait on the shelf of the held dice, out of the way.
// Depends: site/core.js::draw, site/tray.js::play
// Invariant: a tap skips all waves at once; afterwards every die of the throw is in the tray.
async function playWaves(dir, force) {
  const waves = [...new Set(dice.filter(d => !d.held).map(d => d.wave))].sort((a, b) => a - b);
  let quick;
  ms = 0;
  for (const wave of waves) {
    const flying = d => d.wave === wave && !d.held;
    bursting = wave ? dice.filter(flying).length : 0;
    if (wave) showResult();
    tray.set(arranged(false, dice.filter(d => d.held || d.wave <= wave)).map(d => ({ ...d, held: !flying(d) })));
    const run = simulate(tray.dice.filter(d => !d.held).map(d => d.body.sides), tray.arena(), dir, force);
    ms = Math.max(ms, run.ms);
    const skipped = await tray.play(run, { onStart: seconds => sound.throw(run, seconds), onSkip: () => sound.stop() });
    if (skipped) { quick = 0.15; break; }
  }
  tray.set(arranged(false));
  await tray.lineUp(quick);
}

// CTX: One throw. The order matters: draw everything, then per wave set the dice, simulate exactly these, play.
// Depends: site/app.js::playWaves, site/tray.js::arena, site/throw.js::simulate, site/tray.js::play
// Invariant: `busy` holds until the dice have lined up; the drawn values are never handed to simulate().
async function roll({ dir = [0, -1], force = 1 } = {}) {
  if (busy) { if (tray) tray.skip = true; return; }
  closePanels();
  stopRattle?.(); stopRattle = null; sound.stop();     // Roll tapped in the middle of shaking
  if (!readText()) { lay(); show(); return; }
  const held = dice?.filter(d => d.held) ?? [];
  if (dice && held.length === dice.length) { message = new Problem('allHeld'); show(); return; }
  busy = true; message = null; note = null;
  dice = draw(groups, held);
  try {
    if (tray && !still.matches) {
      note = 'loading'; show();
      const ready = await physics;
      note = ready ? null : 'noPhysics'; show();
      if (ready) await playWaves(dir, force);
    }
  } catch (e) { console.warn('The throw could not be shown:', e); note = 'noPhysics'; }     // the values are drawn already
  busy = false; bursting = 0;
  const result = evaluate(groups, dice);
  store.last = [{ text: format(groups), sums: result.map(resultOf) }, ...store.last].slice(0, MAX_LAST);
  keep();
  if (tray) { tray.set(arranged(true)); if (still.matches || note) tray.place(); tray.wake(); }
  if (dice.some(d => d.cut && !d.held)) note = 'burstLimit';
  if (!note && store.last.length < 3) {      // a hint for the first throws; goes away, as it may cover dice
    note = 'shelf';
    setTimeout(() => { if (note === 'shelf') { note = null; $('note').hidden = true; } }, 4000);
  }
  show();
  $('spoken').textContent = result.map(g => t('spoken', { sum: resultOf(g), parts: g.dice.map(dieText).join(', ') })).join('; ');
}

function toggle(id, what) {
  if (busy || !dice) return;
  const d = dice.find(x => x.id === id);
  const on = !d[what];                       // a die and those it set off stay together
  for (const x of dice) if (x.chain === d.chain) { x.held = x.out = false; x[what] = on; }
  note = null; message = null;
  if (tray) { tray.set(arranged(true)); tray.lineUp(still.matches ? 0 : 0.25); }
  show();
}

// --- controls ------------------------------------------------------------------------------------

function rows(result) {
  return result.map((g, i) => {
    const numbers = el('div', { className: 'numbers' }, ...g.dice.map(d => {
      const state = d.held ? 'held' : d.out ? 'leftOut' : d.counts ? null : 'dropped';
      const b = el('button', { title: t('numberTitle'), className: `${d.held ? 'held' : d.counts ? '' : 'no'}${d.wave ? ' more' : ''}`, onclick: () => toggle(d.id, 'out') },
        ...(d.own ? [...(d.sign < 0 ? ['−'] : []), ...side(d.own.faces[d.value - 1])] : [signed(d.sign * d.value)]), el('small', { textContent: d.own?.name ?? name(d.sides) }));
      b.dataset.id = d.id;
      b.setAttribute('aria-label', dieText(d) + (state ? `, ${t(state)}` : ''));
      b.setAttribute('aria-keyshortcuts', 'h');
      b.onkeydown = e => { if (e.key.toLowerCase() === 'h') { toggle(d.id, 'held'); } };
      return b;
    }));
    if (g.mod) numbers.append(el('span', { textContent: g.mod < 0 ? `− ${-g.mod}` : `+ ${g.mod}` }));
    return colour(el('div', { className: 'row' }, el('span', { className: 'mark', textContent: MARKS[i] }), numbers, el('div', { className: 'total' },
      ...(g.sum === null && g.symbols.length ? [] : [el('span', { className: 'sum', textContent: g.sum === null ? '–' : signed(g.sum) })]),
      ...(g.symbols.length ? [el('span', { className: 'tally' }, ...g.symbols.map(([s, n]) => el('span', {}, sign(s), ` ${signed(n)}`)))] : []))), i);
  });
}

// Full screen: gives the result its final height before the throw, so the tray does not change its size when
// the numbers appear. Measured with the highest numbers of the chosen dice, which need the most room.
// Invariant: measured only once the page has the class "full". store.full is set earlier, and in the normal
// wide layout this box is very tall (an iPad then showed little more than the upper bar).
let reserved = '';
function reserve() {
  const box = $('result'), key = $('app').classList.contains('full') ? `${format(groups)}|${innerWidth}|${innerHeight}` : '';
  if (key === reserved) return;
  reserved = key; box.style.minHeight = '';
  if (!key) return;
  const larger = groups.map(g => ({ ...g, terms: g.terms.map(t => ({ ...t, n: t.explode ? t.n + Math.ceil(t.n / (t.sides - 1)) + 1 : t.n })) }));     // with room for some explosions
  const highest = evaluate(larger, display(larger)).map((g, i) => ({ ...g, symbols: [...new Set(groups[i].terms.flatMap(x => (x.own?.faces ?? []).filter(f => f.v === null).flatMap(f => f.s)))].map(s => [s, 9]) }));     // every symbol of the dice
  box.className = highest.length > 1 ? 'many' : 'one';
  box.replaceChildren(...rows(highest));
  box.style.minHeight = `${box.offsetHeight}px`;
}

function showResult() {
  reserve();
  const box = $('result');
  if (busy || stopRattle || !dice) {
    box.className = '';
    box.replaceChildren(el('p', { className: 'soft', textContent: bursting ? t('bursting', { n: bursting }) : busy || stopRattle ? t('rolling') : format(groups) ? t('ready', { text: format(groups) }) : t('start') }));
    return;
  }
  const result = evaluate(groups, dice);
  box.className = result.length > 1 ? 'many' : 'one';
  box.replaceChildren(...rows(result));
}

function showControls() {
  $('groups').replaceChildren(...(groups.length < 2 ? [] : groups).map((g, i) => {     // one group is what the text field shows
    const text = format([g]) || t('empty');
    const b = el('button', { onclick: () => { selected = i; show(); } }, el('span', { className: 'mark', textContent: MARKS[i] }), text);
    b.setAttribute('aria-pressed', i === selected); b.setAttribute('aria-label', t('group', { n: i + 1, text }));
    return colour(b, i);
  }));
  if (groups.length < MAX_GROUPS && groups.every(g => g.terms.length)) $('groups').append(el('button', {
    id: 'newGroup', textContent: t('newGroup'), onclick: () => { groups.push({ terms: [], mod: 0 }); selected = groups.length - 1; show(); },
  }));

  const set = active(), ownRow = !!set && showOwn;
  const owner = el('button', { id: 'ownDice', disabled: busy, textContent: set?.name ?? t('ownDice'), onclick: () => { if (set) { showOwn = !showOwn; show(); } else { readText(); editor.open(); } } });
  if (set) owner.setAttribute('aria-pressed', ownRow);
  if (set) $('groups').prepend(owner); else $('groups').append(owner);     // a set in use must not slide out of sight

  const g = groups[selected], kinds = ownRow ? set.dice.map(d => ({ sides: d.sides, die: d.name, own: d })) : SIDES.map(sides => ({ sides, die: name(sides) }));
  $('dice').className = ownRow ? 'own' : '';
  $('dice').replaceChildren(...kinds.map(({ sides, die, own }) => {
    const term = g.terms.find(x => x.own === own && x.sides === sides && x.sign > 0);
    const add = el('button', { className: 'add', disabled: busy || !hasRoom(groups, sides), onclick: () => {
      if (term) term.n++; else g.terms.push({ n: 1, sides, sign: 1, explode: !own && explodes(g), keep: null, own });
      changed();
    } }, ...(term ? [el('b', { textContent: `${term.n}×` })] : []), own ? el('span', { textContent: die }) : die);
    if (own) { add.dataset.own = die; if (own.colour) add.style.setProperty('--own', own.colour); }
    add.setAttribute('aria-label', t('add', { die })); add.dataset.sides = sides;
    const column = colour(el('div', {}, add), selected);
    {
      const less = el('button', { className: 'less', textContent: '−', disabled: busy || !term, onclick: () => {
        if (--term.n < 1) g.terms.splice(g.terms.indexOf(term), 1);
        else if (term.keep && (term.n < 2 || term.keep.n > term.n)) term.keep = null;
        if (!g.terms.length && groups.length > 1) groups.splice(selected, 1);
        changed();
      } });
      less.setAttribute('aria-label', t('less', { die }));
      if (!term) less.style.visibility = 'hidden';     // keeps its place, so the tray does not jump
      column.append(less);
    }
    if (term?.n > 1 && !own) {
      const what = term.keep ? `${t(term.keep.high ? 'keepHigh' : 'keepLow')}${term.keep.n > 1 ? ` ${term.keep.n}` : ''}` : t('keepAll');
      const which = el('button', { className: 'keep', textContent: what, disabled: busy, onclick: () => {
        term.keep = !term.keep ? { high: true, n: 1 } : term.keep.high ? { high: false, n: term.keep.n } : null;
        changed();
      } });
      which.setAttribute('aria-label', t('keep', { die, what }));
      column.append(which);
    }
    return column;
  }));
  if (ownRow) $('dice').prepend(el('div', {}, el('button', { id: 'editOwn', className: 'add', disabled: busy, textContent: '✎', ariaLabel: t('edit'), onclick: () => { readText(); editor.open(); } })));
  $('modValue').textContent = g.mod < 0 ? `−${-g.mod}` : `+${g.mod}`;
  $('modLess').disabled = $('modMore').disabled = busy || !g.terms.length;
  $('explode').disabled = busy || !usual(g).length;
  $('explode').setAttribute('aria-pressed', explodes(g));
  $('text').disabled = busy;
  $('roll').textContent = t(dice && !busy ? 'again' : 'roll');
  $('release').hidden = busy || !dice?.some(d => d.held);
  $('quick').hidden = !store.saved.length;
  $('quick').replaceChildren(...store.saved.map(s => el('button', { textContent: s.name, disabled: busy, onclick: () => { if (use(s)) tapRoll(); } })));
  showMessage();
  $('note').hidden = !note;
  $('note').textContent = note ? t(note) : '';
  $('shake').setAttribute('aria-pressed', !!stopListening);
  $('sound').setAttribute('aria-pressed', store.sound);
  $('now').textContent = format(groups) || t('start');
  $('bottomGrip').setAttribute('aria-label', `${t('choose')}: ${format(groups)}`);
}

function showMessage() {
  $('problem').hidden = !message;
  $('problem').textContent = message ? t(message.key, message.values) : '';
}

function showDialogs() {
  const text = format(groups);
  $('saveWhat').textContent = text ? t('saveWhat', { text }) : t('noDice');
  $('savedList').replaceChildren(...store.saved.map((s, i) => el('li', {},
    el('span', {}, s.name, el('br'), el('span', { className: 'soft', textContent: s.text })),
    el('button', { textContent: t('link'), onclick: e => copyLink(addressOf(s.text, s.set && encode(store.sets.find(x => x.name === s.set))), e.currentTarget, t('copied')) }),
    el('button', { textContent: t('remove'), onclick: () => { store.saved.splice(i, 1); keep(); show(); } }))));
  if (!store.saved.length) $('savedList').append(el('li', { className: 'soft', textContent: t('nothingSaved') }));
  $('lastList').replaceChildren(...store.last.map(l => el('li', {}, el('span', { textContent: l.text }), el('b', { textContent: l.sums.join(' | ') }))));
  if (!store.last.length) $('lastList').append(el('li', { className: 'soft', textContent: t('nothingThrown') }));
  $('looks').replaceChildren(...Object.entries(SKINS).map(([id, skin]) => {
    const b = el('button', { disabled: busy, onclick: () => { useSkin(id); $('lookDialog').close(); } }, lookPicture(id, skin), t(`skin_${id}`));
    b.setAttribute('aria-pressed', id === store.skin); b.dataset.skin = id;
    return b;
  }));
  $('manual').replaceChildren(...manual().flatMap(([title, body]) => [el('h3', { textContent: title }), el('p', { textContent: body })]));
  $('measured').textContent = ms === null ? '' : t('measured', { ms: Math.round(ms) });
}

// The buttons are made anew each time; whoever works with the keyboard must not lose the place.
function show() {
  const box = document.activeElement?.closest('#result, #dice, #groups, #quick, #savedList'), list = () => [...box.querySelectorAll('button')], at = box ? list().indexOf(document.activeElement) : -1;
  showResult(); showControls(); showDialogs(); cover();
  if (at >= 0 && !document.activeElement?.closest('button')) list()[Math.min(at, list().length - 1)]?.focus({ preventScroll: true });
}

// --- skins ---------------------------------------------------------------------------------------

// A small sample: rim, floor and a die of each group.
const samples = {};
function lookPicture(id, { rim, floor, dice }) {
  if (samples[id]) return samples[id];
  const c = samples[id] = el('canvas', { width: 224, height: 112 }), g = c.getContext('2d');
  if (!g) return c;
  const patch = (paint, x, y, w, h) => { const p = el('canvas', { width: 256, height: 256 }); paint(p.getContext('2d'), 256); g.drawImage(p, x, y, w, h); };
  patch(rim.paint, 0, 0, 224, 112); patch(floor.paint, 14, 14, 196, 84);
  dice.groups.forEach(({ body, ink }, i) => {
    g.fillStyle = body; g.strokeStyle = ink; g.lineWidth = 2;
    g.beginPath(); g.roundRect(26 + i * 45, 37, 37, 38, 7); g.fill(); g.stroke();
    g.fillStyle = ink; g.font = `700 25px ${dice.font}`; g.textAlign = 'center'; g.fillText([3, 5, 2, 4][i], 44.5 + i * 45, 65);
  });
  return c;
}

function pageColours({ groups, font, onAccent, ...page }) {
  const set = (name, value) => document.documentElement.style.setProperty(`--${name}`, value);
  for (const [name, value] of Object.entries(page)) set(name, value);
  groups.forEach((colour, i) => set(`g${i}`, colour));
  set('font', font); set('on', onAccent);
  set('bar', `${page.bg}99`); set('open', `${page.bg}f7`); set('chip', `${page.panel}d9`); set('note', `${page.field}e6`);
  document.querySelector('meta[name=theme-color]').content = page.bg;
}
// CTX: Changes picture, sound and page together.
// Depends: site/skins.js::SKINS, site/tray.js::setSkin, site/sound.js::setSkin
// Invariant: never during a throw; setSkin() empties the tray, so the dice are put in again right after.
function useSkin(id) {
  if (busy) return;
  const skin = SKINS[id];
  store.skin = id; keep();
  pageColours(skin.page); sound.setSkin(skin.sound);
  reserved = '';                             // another font, another height of the result
  tray?.setSkin(skin); lay();
  show();
}

function showTexts() {
  document.documentElement.lang = language();
  for (const e of document.querySelectorAll('[data-t]')) e.textContent = t(e.dataset.t);
  for (const e of document.querySelectorAll('[data-label]')) e.setAttribute('aria-label', t(e.dataset.label === 'name' ? 'name_' : e.dataset.label));
  $('saveName').placeholder = t('name_');
  $('lang').replaceChildren(...Object.entries(LANGUAGES).map(([code, l]) => el('option', { value: code, textContent: l.name, selected: code === language() })));
  show();
}

// --- shaking -------------------------------------------------------------------------------------

function onShake({ type, force }) {
  if (type === 'start') {
    if (busy || document.querySelector('dialog[open]') || !readText() || (dice && dice.every(d => d.held))) return;
    document.activeElement?.blur();          // iOS offers "undo typing" on a shake while a field is active
    closePanels();
    const quiet = tray && !still.matches ? tray.rattle() : () => {};
    sound.rattle(tray?.dice.filter(d => !d.held).length ?? 1);
    stopRattle = () => { quiet(); sound.stop(); };
    note = null; show();
  } else if (stopRattle) {
    stopRattle(); stopRattle = null;
    if (document.querySelector('dialog[open]')) { lay(); show(); return; }     // opened while shaking
    const a = (Math.random() - 0.5) * 1.2;
    roll({ dir: [Math.sin(a), -Math.cos(a)], force });
  }
}
async function switchShake(on) {
  if (!on) {
    if (stopRattle) { stopRattle(); stopRattle = null; lay(); }     // switched off in the middle of shaking
    stopListening?.(); stopListening = null; store.shake = false; note = null; keep(); show(); return;
  }
  if (!await allowMotion()) { store.shake = false; note = 'shakeRefused'; keep(); show(); return; }
  if (stopListening) return;                 // tapped twice while the question was open
  stopListening = listen(onShake, () => { stopListening = null; store.shake = false; note = 'noSensor'; keep(); show(); });
  store.shake = true; note = 'shakeOn'; keep(); show();
}
function tapRoll() {
  if (store.shake && !stopListening && mustAsk()) switchShake(true);
  roll();
}

// --- full screen ---------------------------------------------------------------------------------

const PANELS = [['top', 'topGrip'], ['bottom', 'bottomGrip']];
function panel(id, open) {
  for (const [other, grip] of PANELS) {
    const now = other === id ? open : open ? false : $(other).classList.contains('open');     // one at a time
    $(other).classList.toggle('open', now);
    $(grip).setAttribute('aria-expanded', now);
  }
  cover();
}
function closePanels() { panel('top', false); panel('bottom', false); }

// CTX: Links the page's layout to the picture: heights measured here place the tray between the bars.
// Depends: site/index.html:#top, site/index.html:#bottom, site/tray.js::setFrame, site/tray.js::setPanel
// Invariant: `low` is measured only while the panel is closed; the result's height is fixed by reserve() beforehand.
// Tells the tray where the closed bars are, and how much more an open dice panel hides.
let low = 0;                                 // px of the closed lower bar
function cover() {
  const box = $('result'), open = $('bottom').classList.contains('open');
  box.classList.toggle('scrolls', box.scrollHeight > box.clientHeight + 1);
  if (!tray || !store.full) return;
  if (!open) low = $('bottom').offsetHeight;
  tray.setFrame(box.offsetHeight + $('topGrip').offsetHeight + parseFloat(getComputedStyle($('top')).paddingTop), low);
  tray.setPanel(open ? $('bottom').offsetHeight - low : 0);
}

function setFull(on, byTap) {
  store.full = on; keep(); closePanels();
  $('app').classList.toggle('full', on);
  $('full').setAttribute('aria-pressed', on);
  if (tray) { tray.full = on; tray.panel = 0; if (!on) tray.setFrame(0, 0); tray.resize(); }
  if (byTap && !mustAsk()) {
    if (on) document.documentElement.requestFullscreen?.().catch(() => {});
    else if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  }
  show();
}

// A flick up or down on `e`; tapping still works. The click that ends a flick must not count as a tap.
function flick(e, done) {
  let from = null, last = -1e9;
  e.addEventListener('pointerdown', p => { from = { x: p.clientX, y: p.clientY }; });
  addEventListener('pointermove', p => {
    if (!from || !store.full) return;
    const dx = p.clientX - from.x, dy = p.clientY - from.y;
    if (Math.abs(dy) < 18 || Math.abs(dy) < Math.abs(dx)) return;
    from = null; last = performance.now(); done(dy > 0);
  });
  for (const end of ['pointerup', 'pointercancel']) addEventListener(end, () => { from = null; });
  e.addEventListener('click', c => { if (performance.now() - last < 400) { c.stopPropagation(); c.preventDefault(); } }, true);
}

// --- start ---------------------------------------------------------------------------------------

$('roll').onclick = $('rollBar').onclick = tapRoll;
$('full').onclick = () => setFull(!store.full, true);
addEventListener('resize', () => { if (store.full) show(); });
addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && store.full) setFull(false); });
for (const [id, grip] of PANELS) $(grip).onclick = () => panel(id, !$(id).classList.contains('open'));
for (const id of ['topGrip', 'result']) flick($(id), down => panel('top', down));
flick($('bar'), down => panel('bottom', !down));
addEventListener('keydown', e => { if (e.key === 'Escape') closePanels(); });
$('sound').onclick = () => {
  store.sound = sound.on = !store.sound; keep(); show();
  if (!sound.on) { sound.stop(); return; }
  sound.unlock();
  sound.context?.resume().then(() => sound.throw({ hits: [{ at: 0, kind: 'die', strength: 0.8 }, { at: 1, kind: 'wood', strength: 0.7 }, { at: 2, kind: 'felt', strength: 0.7 }], count: 3 }, 0.24), () => {});
};
for (const type of ['pointerup', 'click', 'keydown']) addEventListener(type, () => sound.unlock(), true);
addEventListener('visibilitychange', () => { if (document.hidden) sound.sleep(); else takeOver(); }, true);
addEventListener('storage', e => { if (e.key === KEY) takeOver(); });
$('text').oninput = () => readText(true);
$('text').onchange = () => readText();
$('text').onkeydown = e => { if (e.key === 'Enter') { e.currentTarget.blur(); tapRoll(); } };
for (const [id, by] of [['modLess', -1], ['modMore', 1]]) $(id).onclick = () => { const g = groups[selected]; g.mod = Math.max(-999, Math.min(999, g.mod + by)); changed(); };
$('explode').onclick = () => { const g = groups[selected], on = !explodes(g); for (const x of usual(g)) x.explode = on; changed(); };
$('release').onclick = () => { for (const d of dice) d.held = false; tray?.set(arranged(true)); tray?.lineUp(still.matches ? 0 : 0.25); show(); };
$('shake').onclick = () => switchShake(!stopListening);
for (const [button, dialog] of [['openSaved', 'savedDialog'], ['openLast', 'lastDialog'], ['openHelp', 'helpDialog'], ['openLook', 'lookDialog']]) $(button).onclick = () => { readText(); $(dialog).showModal(); $(dialog).querySelector('[aria-pressed=true]')?.focus(); };     // else the first button gets the frame of the focus and looks chosen
for (const b of document.querySelectorAll('[data-close]')) b.onclick = () => b.closest('dialog').close();
$('saveForm').onsubmit = e => {
  e.preventDefault();
  const text = format(groups), title = ($('saveName').value.trim() || text).slice(0, 40);
  if (!text) return;
  store.saved = [...store.saved.filter(s => s.name !== title), { name: title, text, ...(groups.some(g => g.terms.some(x => x.own)) && { set: store.set }) }];
  $('saveName').value = ''; keep(); show();
};
$('lang').onchange = e => { setLanguage(e.target.value); showTexts(); };
function readLink() {
  if (location.hash.length < 2 || busy) return;
  let text = location.hash.slice(1);
  try { text = decodeURIComponent(text); } catch { /* a bare % as in d%: take it as it is */ }
  const [written, code] = text.split('~');
  if (code) {                                // brings a set of own dice; shown first, see editor.js
    try { editor.offer(decode(code), written); } catch (e) { if (!(e instanceof BadSet)) throw e; editor.fail('badSet'); }
    return;
  }
  $('text').value = written;
  if (readText()) $('text').value = format(groups);
}
addEventListener('hashchange', readLink);

pageColours(SKINS[store.skin].page);
$('text').value = format(groups);
try {
  tray = new Tray($('tray'), SKINS[store.skin], { onTap: id => { if (id) toggle(id, 'held'); else closePanels(); }, onThrow: (dir, force) => roll({ dir, force }) });
} catch (e) { console.warn('No 3D picture:', e); note = 'noPicture'; }
$('shake').hidden = !(typeof DeviceMotionEvent !== 'undefined' && isSecureContext && matchMedia('(pointer: coarse)').matches);
sound.on = store.sound;
showTexts(); preview(); readLink();
if (store.full) setFull(true);
if (store.shake && !$('shake').hidden && !mustAsk()) switchShake(true);
// After the first picture, so the buttons do not wait for the download.
physics = tray ? new Promise(done => { setTimeout(done, 50); }).then(loadPhysics).then(() => true, e => { console.warn('No physics:', e); return false; }) : Promise.resolve(false);
if (new URL(import.meta.url).search && 'serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(e => console.warn('No offline use:', e));
