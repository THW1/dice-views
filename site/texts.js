// === CONTEXT ===
// Purpose:     Texts of the interface and the manual in the chosen language.
// Decisions:   Same scheme as in Walk Views: one plain file per language, no translation library.
//              First visit: the browser's language if we have it, otherwise English.
// Invariants:  All languages have the same keys and placeholders. Texts are plain text, never HTML.
// Tests:       node --test tools/test_texts.js
// === END CONTEXT ===
import en from './lang/en.js';
import de from './lang/de.js';

export const LANGUAGES = { en, de };
const KEY = 'dice-views-language';
const known = code => Object.hasOwn(LANGUAGES, code);

let stored = null;
try { stored = localStorage.getItem(KEY); } catch { /* no storage: decide by the browser's language */ }
let current = [stored, ...(globalThis.navigator?.languages ?? []).map(l => l.slice(0, 2).toLowerCase())].find(l => l && known(l)) ?? 'en';

export const language = () => current;
export function setLanguage(code) {
  if (!known(code)) return;
  current = code;
  try { localStorage.setItem(KEY, code); } catch { /* holds until the page is closed */ }
}
export const t = (key, values = {}) => LANGUAGES[current][key].replace(/\{(\w+)\}/g, (_, name) => values[name]);
export const manual = () => LANGUAGES[current].manual;
