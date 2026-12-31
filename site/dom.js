// === CONTEXT ===
// Purpose:     Helpers for page elements and for copying links, shared by app.js and editor.js.
// Invariants:  Texts go in as text, never as HTML; names and symbols may come from strangers.
// === END CONTEXT ===
export function el(tag, props = {}, ...children) {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...children);
  return e;
}
export async function copyLink(link, button, done) {      // shows the link instead where the clipboard is refused
  try { await navigator.clipboard.writeText(link); button.textContent = done; } catch { button.replaceWith(el('input', { value: link, readOnly: true })); }
}
