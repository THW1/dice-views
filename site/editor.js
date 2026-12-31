// === CONTEXT ===
// Purpose:     The dialog "Own dice": choose a set, design its dice, save and open files, take over a set
//              that came as a file or link.
// Decisions:   Changes are stored at once, there is no "save" that could be forgotten; so deleting asks again.
//              A foreign set is shown with all its sides before it is added, and never replaces an own one:
//              a set of the same name gets a number, an equal one is just put to use.
//              Sides are shown in the shape and colour they have on the die, not as a list of fields.
// Constraints: Typing must not rebuild the elements: on leaving a field that would swallow the tap that took the
//              focus (see app.js::readText). Text fields therefore change the data and single texts only.
//              The number has buttons because the number keyboard of the iPhone has no minus.
// Related:     sets.js (rules and form), signs.js (symbols), app.js (keeps the sets, throws)
// Limitations: Digits typed as symbols are dropped without a hint (sets.js says why they are none).
//              Screen readers hear the colours as numbers, not by name.
// Tests:       tools/test_page.py
// === END CONTEXT ===
import { SHAPES, MAX_DICE, MAX_SETS, MAX_SET_NAME, MAX_NAME, PALETTE, COLOURS, BadSet, symbolsOf, dieName, setName, same, freeName, blank, faceText, inkFor, pack, readFile, encode, equal } from './sets.js';
import { sign, side } from './signs.js';
import { el, copyLink } from './dom.js';
import { t } from './texts.js';

const MAX_FILE = 100000;                     // bytes; the largest possible set needs far less

export class Editor {
  // sets: the list itself, changed in place. use(set | null, text) puts a set to use, edited() stores a change,
  // renamed(set, from, to) and renamedSet(from, to) and removed(set) keep saved throws valid, link(code) makes an address.
  constructor(dialog, sets, hooks) {
    Object.assign(this, { dialog, sets, ...hooks });
    this.box = dialog.querySelector('.view');
    dialog.addEventListener('close', () => { this.set = null; this.onClose(); });
  }

  open(set = null) { this.set = set; this.die = set?.dice[0]; this.side = 0; this.draw(); if (!this.dialog.open) this.dialog.showModal(); }
  offer(set, text) {                         // a set from a file or link; `text` is the throw that came with it
    const known = this.sets.find(s => equal(s, set));
    if (known) { this.use(known, text); this.dialog.close(); return; }
    this.draw(this.offerView(set, text));
    if (!this.dialog.open) this.dialog.showModal();
    this.dialog.scrollTop = 0;               // the focus is on the buttons at the end
  }
  fail(key) { this.draw(); this.box.append(el('p', { className: 'alarm', role: 'alert', textContent: t(key) })); if (!this.dialog.open) this.dialog.showModal(); }

  draw(view = this.set ? this.setView() : this.listView()) {
    this.box.replaceChildren(...view);
    (this.box.querySelector('.first') ?? this.box.querySelector('[aria-pressed=true]'))?.focus({ preventScroll: true });
  }
  button(textContent, onclick, more = {}) { return el('button', { textContent, onclick, ...more }); }
  pressed(b, on) { b.setAttribute('aria-pressed', on); return b; }

  // --- all sets ------------------------------------------------------------------------------------
  listView() {
    const choose = set => () => { this.use(set); this.dialog.close(); }, now = this.active();
    const file = el('input', { type: 'file', accept: '.json,application/json', hidden: true, onchange: () => this.openFile(file.files[0]) });
    return [
      el('p', { className: 'soft', textContent: t('ownIntro') }),
      el('ul', { className: 'sets' }, ...(this.sets.length ? [el('li', {}, this.pressed(this.button(t('noSet'), choose(null)), !now))] : []),
        ...this.sets.map(set => el('li', {},
          this.pressed(el('button', { onclick: choose(set) }, set.name, el('small', { className: 'soft', textContent: t('diceCount', { n: set.dice.length }) })), set === now),
          this.button(t('edit'), () => this.open(set))))),
      el('div', { className: 'end' },
        this.button(t('newSet'), () => this.newSet(), { disabled: this.sets.length >= MAX_SETS }),
        this.button(t('openFile'), () => file.click(), { disabled: this.sets.length >= MAX_SETS }), file,
        this.button(t('close'), () => this.dialog.close())),
    ];
  }
  newSet() {
    const set = { name: freeName(t('setDefault'), this.sets.map(s => s.name), MAX_SET_NAME), dice: [] };
    this.sets.push(set); this.addDie(set); this.use(set); this.open(set);
  }
  addDie(set) {
    this.die = { name: freeName(t('dieDefault'), set.dice.map(d => d.name)), sides: 6, colour: null, faces: Array.from({ length: 6 }, blank) };
    set.dice.push(this.die); this.side = 0; this.edited();
  }
  async openFile(file) {
    if (!file) return;
    try {
      if (file.size > MAX_FILE) throw new BadSet();
      this.offer(readFile(await file.text()));
    } catch (e) { if (!(e instanceof BadSet)) console.warn('File not read:', e); this.fail('badSet'); }
  }

  // --- a foreign set ---------------------------------------------------------------------------------
  offerView(set, text) {
    const full = this.sets.length >= MAX_SETS;
    return [
      el('h3', { textContent: t('offer', { name: set.name }) }),
      ...set.dice.flatMap(d => [el('p', { textContent: `${d.name} (d${d.sides})` }), el('div', { className: 'sides small' }, ...this.kinds(d).map(([f, n]) => el('div', {}, this.shape(d, f), el('small', { textContent: `${n}×${f.v === null || !f.s.length ? '' : ` (${String(f.v).replace('-', '−')})`}` }))))]),
      ...(full ? [el('p', { className: 'alarm', textContent: t('tooManySets', { max: MAX_SETS }) })] : []),
      el('div', { className: 'end' },
        this.button(t('cancel'), () => this.dialog.close()),
        this.button(t('addSet'), () => {
          set.name = freeName(set.name, this.sets.map(s => s.name), MAX_SET_NAME);
          this.sets.push(set); this.edited(); this.use(set, text); this.dialog.close();
        }, { className: 'roll', disabled: full })),
    ];
  }

  kinds(die) {                               // equal sides once, with their number: [face, how many]
    const found = new Map();
    for (const f of die.faces) { const key = JSON.stringify(f); found.set(key, [f, (found.get(key)?.[1] ?? 0) + 1]); }
    return [...found.values()];
  }

  // --- one set -----------------------------------------------------------------------------------------
  // A text field for a name; `others` are the names it must differ from, `take` gets a good new one.
  nameField(label, value, maxLength, tidy, others, take) {
    const wrong = el('span', { className: 'alarm', hidden: true, textContent: t('nameTaken') });
    const field = el('input', { value, maxLength, autocomplete: 'off', oninput: () => {
      const name = tidy(field.value), good = name && !others().some(o => same(o, name));
      wrong.hidden = !!good; field.setAttribute('aria-invalid', !good);
      if (good) { take(name); this.edited(); }
    } });
    return el('label', {}, label, field, wrong);
  }

  shape(die, face) {
    const s = el('span', { className: `shape d${die.sides}` }, el('span', {}, ...side(face)));
    s.style.background = die.colour ?? 'var(--g0)'; s.style.color = die.colour ? inkFor(die.colour) : 'var(--on)';
    return s;
  }
  paintSide() {                              // the side in work, without touching the fields
    const face = this.die.faces[this.side], b = this.sidesBox.children[this.side];
    b.replaceChildren(this.shape(this.die, face), el('small', { textContent: face.v === null || !face.s.length ? '' : String(face.v).replace('-', '−') }));
    b.setAttribute('aria-label', `${t('side', { n: this.side + 1 })}: ${faceText(face) || t('blankSide')}`);
  }

  setView() {
    const { set, die } = this;
    const sure = (label, act) => { let asked = false; return this.button(label, e => { if (asked) act(); else { asked = true; e.currentTarget.textContent = t('really'); } }); };
    const chips = el('div', { className: 'chips' }, ...set.dice.map(d => this.pressed(this.button(d.name, () => { this.die = d; this.side = 0; this.draw(); }), d === die)),
      this.button(t('addDie'), () => { this.addDie(set); this.draw(); }, { disabled: set.dice.length >= MAX_DICE }));
    return [
      this.nameField(t('setNameLabel'), set.name, MAX_SET_NAME, setName, () => this.sets.filter(s => s !== set).map(s => s.name), name => { const old = set.name; set.name = name; this.renamedSet(old, name); }),
      chips,
      ...(die ? this.dieView(sure) : []),
      el('div', { className: 'end' },
        this.button(t('saveFile'), () => this.saveFile()),
        this.button(t('link'), e => copyLink(this.link(encode(set)), e.currentTarget, t('copied'))),
        sure(t('removeSet'), () => { this.sets.splice(this.sets.indexOf(set), 1); this.removed(set); if (!this.active()) this.use(null); this.edited(); this.open(); }),
        this.button(t('done'), () => this.dialog.close(), { className: 'roll' })),
    ];
  }

  dieView(sure) {
    const { set, die } = this, redraw = () => { this.edited(); this.draw(); };
    this.sidesBox = el('div', { className: 'sides' }, ...die.faces.map((_, i) => this.pressed(el('button', { onclick: () => { this.side = i; this.draw(); this.sidesBox.scrollIntoView({ block: 'start' }); } }), i === this.side)));     // sides and palette in sight together
    const now = this.side;
    die.faces.forEach((_, i) => { this.side = i; this.paintSide(); });
    this.side = now;
    this.sidesBox.children[now].classList.add('first');

    const face = () => this.die.faces[this.side];
    const typed = el('input', { value: face().s.map(s => faceText({ s: [s] })).join(''), autocomplete: 'off', autocapitalize: 'none', spellcheck: false, oninput: () => { face().s = symbolsOf(typed.value); this.paintSide(); this.edited(); } });
    const put = s => { const f = face(); f.s = f.s.length < 2 ? [...f.s, s] : [s]; redraw(); };
    const step = by => () => { const f = face(); f.v = Math.max(-999, Math.min(999, (f.v ?? 0) + by)); redraw(); };
    const swatch = colour => {
      const b = this.pressed(el('button', { className: 'swatch', onclick: () => { die.colour = colour; redraw(); } }), die.colour === colour);
      b.style.background = colour ?? 'var(--g0)'; b.style.color = colour ? inkFor(colour) : 'var(--on)';
      if (!colour) b.textContent = t('groupColour'); else b.setAttribute('aria-label', `${t('colour')} ${COLOURS.indexOf(colour) + 1}`);
      return b;
    };
    return [
      this.nameField(t('dieNameLabel'), die.name, MAX_NAME, dieName, () => set.dice.filter(d => d !== die).map(d => d.name), name => {
        const old = die.name; die.name = name; this.renamed(set, old, name);
        this.box.querySelector('.chips').children[set.dice.indexOf(die)].textContent = name;
      }),
      el('div', { className: 'chips' }, ...SHAPES.map(n => this.pressed(this.button(`d${n}`, () => {
        die.faces = Array.from({ length: n }, (_, i) => die.faces[i] ?? blank()); die.sides = n; this.side = Math.min(this.side, n - 1); redraw();
      }), n === die.sides))),
      el('div', { className: 'chips' }, swatch(null), ...COLOURS.map(swatch)),
      this.sidesBox,
      el('div', { className: 'side' },
        el('label', {}, t('symbolsLabel', { n: this.side + 1 }), typed),
        el('div', { className: 'number' }, el('span', { textContent: t('points') }), this.button('−', step(-1), { ariaLabel: t('pointsLess') }),
          el('output', { textContent: face().v === null ? t('noNumber') : String(face().v).replace('-', '−') }), this.button('+', step(1), { ariaLabel: t('pointsMore') }),
          this.button(t('clearSide'), () => { die.faces[this.side] = blank(); redraw(); }))),
      el('div', { className: 'palette' }, ...PALETTE.map(s => el('button', { onclick: () => put(s) }, sign(s)))),
      el('p', { className: 'soft', textContent: t('sideHelp') }),
      el('div', {}, sure(t('removeDie'), () => { set.dice.splice(set.dice.indexOf(die), 1); this.die = set.dice[0]; this.side = 0; redraw(); })),
    ];
  }

  saveFile() {
    const url = URL.createObjectURL(new Blob([JSON.stringify(pack(this.set), null, 1)], { type: 'application/json' }));
    el('a', { href: url, download: `${this.set.name.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'set'}.dice.json` }).click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
}
