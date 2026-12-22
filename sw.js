/* DevilCards online: hace que la página abra sin conexión y sirve las fotos, los PDF y los audios.
   _blob/<id> sale del navegador; si no está, se baja del repo de datos una sola vez y queda guardado. */
const V = 'dc-79f463222358', SHELL = ["app.css", "app.js", "dorso.webp", "ficheros.webp", "fonts/ArchitectsDaughter-400-latin-ext.woff2", "fonts/ArchitectsDaughter-400-latin.woff2", "fonts/Caveat-400-latin-ext.woff2", "fonts/Caveat-400-latin.woff2", "fonts/Caveat-700-latin-ext.woff2", "fonts/Caveat-700-latin.woff2", "fonts/CourierPrime-400-latin-ext.woff2", "fonts/CourierPrime-400-latin.woff2", "fonts/CourierPrime-700-latin-ext.woff2", "fonts/CourierPrime-700-latin.woff2", "fonts/Kalam-400-latin-ext.woff2", "fonts/Kalam-400-latin.woff2", "fonts/Kalam-700-latin-ext.woff2", "fonts/Kalam-700-latin.woff2", "fonts/PatrickHand-400-latin-ext.woff2", "fonts/PatrickHand-400-latin.woff2", "fonts/PermanentMarker-400-latin.woff2", "fonts/ReenieBeanie-400-latin.woff2", "fonts/SpecialElite-400-latin-ext.woff2", "fonts/SpecialElite-400-latin.woff2", "fonts/UnifrakturMaguntia-400-latin.woff2", "fonts/fonts.css", "icono-192.png", "icono-512.png", "img/corcho.webp", "img/fichero.webp", "img/kraft.webp", "img/logo-d.svg", "img/madera.webp", "img/papelera.webp", "index.html", "lib/fonts.js", "lib/html-to-image.js", "lib/pdf.min.js", "lib/pdf.worker.min.js", "manifest.webmanifest", "pilas.webp", "store.js", "tarjetas.webp"];
self.addEventListener('install', e => e.waitUntil((async () => { const c = await caches.open(V); await c.addAll(SHELL.map(u => new Request(u, {cache:'reload'}))); await self.skipWaiting(); })()));
self.addEventListener('activate', e => e.waitUntil((async () => { for (const k of await caches.keys()) if (k.startsWith('dc-') && k !== V) await caches.delete(k); await self.clients.claim(); })()));
self.addEventListener('message', e => { if (e.data === 'claim') e.waitUntil(self.clients.claim()); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url), root = new URL(self.registration.scope); if (e.request.method !== 'GET' || u.origin !== root.origin || !u.pathname.startsWith(root.pathname)) return;
  const p = u.pathname.slice(root.pathname.length);
  if (p.startsWith('_blob/')) e.respondWith(file(decodeURIComponent(p.slice(6)), e.request));
  else e.respondWith(caches.open(V).then(c => c.match(p === '' ? 'index.html' : p)).then(r => r || fetch(e.request)));
});
let dbp;
const open = () => dbp ||= new Promise((ok, no) => { const r = indexedDB.open('devilcards-online', 1); r.onupgradeneeded = () => { for (const s of ['rec', 'base', 'meta', 'blob']) r.result.createObjectStore(s); }; r.onsuccess = () => { r.result.onversionchange = () => { r.result.close(); dbp = null; }; ok(r.result); }; r.onerror = () => { dbp = null; no(r.error); }; });
const req = (store, fn, mode) => open().then(db => new Promise((ok, no) => { const r = fn(db.transaction(store, mode).objectStore(store)); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }));
const TYPE = {jpg:'image/jpeg', png:'image/png', webp:'image/webp', gif:'image/gif', pdf:'application/pdf', mp3:'audio/mpeg', wav:'audio/wav', ogg:'audio/ogg', m4a:'audio/mp4', aac:'audio/aac', flac:'audio/flac', weba:'audio/webm'};
const going = new Map();
function remote(id){
  if (!going.has(id)) going.set(id, (async () => {
    const m = await req('meta', s => s.get('m')), type = TYPE[id.split('.').pop()]; if (!m?.cfg || !type || !/^[\w.-]+$/.test(id)) return null;
    const r = await fetch(`https://api.github.com/repos/${m.cfg.repo}/contents/archivos/${id}?ref=${encodeURIComponent(m.cfg.branch)}`, {cache:'no-store', headers:{Authorization:'Bearer ' + m.cfg.token, Accept:'application/vnd.github.raw+json'}});
    if (!r.ok) return null; const f = {blob:new Blob([await r.arrayBuffer()], {type}), type, up:true}; await req('blob', s => s.put(f, id), 'readwrite').catch(() => {}); return f;
  })().finally(() => going.delete(id)));
  return going.get(id);
}
async function file(id, rq){
  const f = await req('blob', s => s.get(id)).catch(() => null) || await remote(id).catch(() => null); if (!f) return new Response('No está', {status:404});
  const n = f.blob.size, h = {'Content-Type':f.type, 'Accept-Ranges':'bytes', 'X-Content-Type-Options':'nosniff', 'Cache-Control':'no-store'}, m = /^bytes=(\d*)-(\d*)$/.exec(rq.headers.get('range') || '');
  if (!m || (!m[1] && !m[2])) return new Response(f.blob, {headers:{...h, 'Content-Length':n}});
  const a = m[1] ? +m[1] : Math.max(0, n - m[2]), b = m[1] && m[2] ? Math.min(+m[2], n - 1) : n - 1; if (a >= n) return new Response(null, {status:416, headers:{'Content-Range':`bytes */${n}`}});
  return new Response(f.blob.slice(a, b + 1, f.type), {status:206, headers:{...h, 'Content-Length':b - a + 1, 'Content-Range':`bytes ${a}-${b}/${n}`}});
}
