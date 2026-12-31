// === CONTEXT ===
// Purpose:     Offline use: keeps all files of the page after the first visit.
// Decisions:   The page itself is asked from the network first, so a new version shows at once; files with
//              a version in their address never change and come from the store.
//              Runs only on the published page: without versions (local work) old files would stick.
//              On installing, the page is fetched past the browser's cache: that may still hold the page of the
//              last version, which asks for scripts that this store does not have.
// Constraints: VERSION is filled in by .github/workflows/pages.yml with the commit.
// Invariants:  FILES lists every file the page loads; tools/test_texts.js compares it with site/.
// === END CONTEXT ===
// CTX: The deployment replaces this very line; written differently, the page would never work offline.
// Used-by: .github/workflows/pages.yml:Version the files
const VERSION = '';
const FILES = ['app.js', 'core.js', 'dom.js', 'editor.js', 'sets.js', 'shake.js', 'shapes.js', 'signs.js', 'skins.js', 'sound.js', 'texts.js', 'throw.js', 'tray.js', 'lang/de.js', 'lang/en.js', 'vendor/rapier.js', 'vendor/three.js'];
const PLAIN = ['./', 'icon.png', 'manifest.webmanifest'];
const STORE = `dice-views-${VERSION}`;

addEventListener('install', e => {
  e.waitUntil(caches.open(STORE).then(c => c.addAll([...PLAIN.map(f => new Request(f, { cache: 'reload' })), ...FILES.map(f => `${f}?v=${VERSION}`)])).then(() => skipWaiting()));
});
addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('dice-views-') && k !== STORE).map(k => caches.delete(k)))).then(() => clients.claim()));
});
addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  if (e.request.mode === 'navigate') e.respondWith(fetch(e.request).catch(() => caches.match('./', { cacheName: STORE })));
  else e.respondWith(caches.match(e.request, { cacheName: STORE }).then(hit => hit || fetch(e.request)));
});
