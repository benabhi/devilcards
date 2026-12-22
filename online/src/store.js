/* ==========================================================================
   DevilCards online: guardado en el navegador (IndexedDB) y en un repo de GitHub.

   La app web no se toca: acá se le da lo que espera de su entorno
   (una base con doc/collection, archivos y descargas). Subir, bajar y combinar es de sync/github.js.
   ========================================================================== */
(() => {
'use strict';
const MAXFILE = 40 * 1048576;
const wait = ms => new Promise(r => setTimeout(r, ms));

/* ---------- IndexedDB ---------- */
let idb;
const openDb = () => new Promise((ok, no) => {
  const r = indexedDB.open('devilcards-online', 1);
  r.onupgradeneeded = () => { for (const s of ['rec', 'base', 'meta', 'blob']) r.result.createObjectStore(s); };
  r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
});
const tx = (stores, fn, mode = 'readwrite') => new Promise((ok, no) => {
  const t = idb.transaction(stores, mode); let out;
  try{ out = fn(...[].concat(stores).map(s => t.objectStore(s))); }catch(e){ t.abort(); return no(e); } // todo junto o nada
  t.oncomplete = () => ok(out && 'result' in out ? out.result : undefined); t.onerror = t.onabort = () => no(t.error || new Error('no se pudo guardar en el navegador'));
});
const readAll = async store => {
  const out = new Map(); await tx(store, s => { s.openCursor().onsuccess = e => { const c = e.target.result; if (c){ out.set(c.key, c.value); c.continue(); } }; }, 'readonly'); return out;
};

/* ---------- dónde guarda el motor de sincronización (sync/github.js) ---------- */
let owner = false, broken = ''; const watchers = [];
const each = (s, l) => { for (const [k, o] of l || []) if (o) s.put(o, k); else s.delete(k); };
const eng = window.dcSync({
  async load(){ const files = []; await tx('blob', s => { s.openCursor().onsuccess = e => { const c = e.target.result; if (c){ if (!c.value.up) files.push(c.key); c.continue(); } }; }, 'readonly'); return {rec:await readAll('rec'), base:await readAll('base'), meta:await tx('meta', s => s.get('m'), 'readonly'), files}; },
  save:({rec, base, meta, clearBase}) => tx(['rec', 'base', 'meta'], (r, b, m) => { if (clearBase) b.clear(); each(r, rec); each(b, base); if (meta) m.put(meta, 'm'); }),
  fileIds:() => tx('blob', s => s.getAllKeys(), 'readonly'),
  file:id => tx('blob', s => s.get(id), 'readonly'),
  setFile:(id, o) => tx('blob', s => { const g = s.get(id); g.onsuccess = () => { if (g.result) s.put({...g.result, ...o}, id); }; }),
  changed:kinds => emit(kinds),
  state:() => watchers.forEach(f => f()),
  active:() => owner
});
const kindOf = key => key.slice(0, key.indexOf(':')), idOf = key => key.slice(key.indexOf(':') + 1);

/* ---------- lo que la app espera de su entorno ---------- */
const subs = new Map();
const colKind = col => { const m = /\/lists\/(\w+)$/.exec(col); return m ? m[1] : 'cards'; };
const snapOf = kind => ({metadata:{fromCache:false}, docs:[...eng.snapshot()].filter(([k]) => kindOf(k) === kind).map(([k, o]) => ({id:idOf(k), data:() => o}))});
const emit = kinds => { for (const k of kinds) for (const cb of subs.get(k) || []) cb(snapOf(k)); };
async function write(key, o){
  if (!owner) throw new Error('abierta en otra pestaña');
  eng.local([[key, o]]); await tx('rec', s => o ? s.put(o, key) : s.delete(key));
}
const db = {
  collection: col => ({onSnapshot(cb){ const k = colKind(col); (subs.get(k) || subs.set(k, []).get(k)).push(cb); setTimeout(() => cb(snapOf(k)), 0); }}),
  doc(path){ const i = path.lastIndexOf('/'), key = colKind(path.slice(0, i)) + ':' + path.slice(i + 1); return {set:o => write(key, o), delete:() => write(key, null)}; }
};
const EXT = {'image/jpeg':'jpg','image/png':'png','image/webp':'webp','image/gif':'gif','application/pdf':'pdf','audio/mpeg':'mp3','audio/mp3':'mp3','audio/wav':'wav','audio/x-wav':'wav','audio/ogg':'ogg','audio/mp4':'m4a','audio/x-m4a':'m4a','audio/aac':'aac','audio/flac':'flac','audio/webm':'weba'};
const assets = {async upload(f){
  const type = (f.type || '').split(';')[0]; if (!EXT[type]) throw new Error('ese tipo de archivo no se puede guardar');
  if (f.size > MAXFILE) throw new Error('pesa más de 40 MB');
  const id = 'a' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8) + '.' + EXT[type];
  await tx('blob', s => s.put({blob:new Blob([f], {type}), type, up:false}, id)); eng.addFile(id); return {id, sizeBytes:f.size};
}};
const downloads = {async save({filename, data}){ const a = document.createElement('a'); a.href = URL.createObjectURL(data); a.download = filename; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 9000); }};
window.claude = {use: async k => { await ready; return ({db, assets, downloads, user:{id:async () => 'yo'}}[k] || null); }};

/* al cerrar con algo sin subir, el navegador pregunta y mientras tanto ya se está subiendo (igual queda guardado acá) */
addEventListener('beforeunload', e => { if (eng.cfg && owner && !window.dcWiped && (eng.pending() || window.DCO.typing?.())){ if (eng.state !== 'bad') eng.sync(); e.preventDefault(); e.returnValue = ''; } });

async function disconnect(wipe){
  await eng.disconnect(); if (!wipe) return;
  await tx(['rec', 'blob'], (a, b) => { a.clear(); b.clear(); }); window.dcWiped = true; for (const k of Object.keys(localStorage)) if (k.startsWith('devilcards.')) localStorage.removeItem(k); location.reload();
}

/* ---------- arranque ---------- */
/* una sola pestaña escribe: si se abre otra, la vieja se frena y lo avisa */
function takeTurn(){
  if (!navigator.locks){ owner = true; return Promise.resolve(); }
  return new Promise(ok => { navigator.locks.request('devilcards-online', {steal:true}, () => { owner = true; ok(); return new Promise(() => {}); }).catch(() => { owner = false; eng.stop(); blocked(); }); });
}
function blocked(){ window.dcWiped = true; const d = document.createElement('div'); d.className = 'gh-block'; d.innerHTML = '<div><b>DevilCards está abierta en otra pestaña</b><p>Para que no se pisen los cambios, se usa de a una por vez.</p><button class="btn main">Usarla acá</button></div>'; d.querySelector('button').onclick = () => location.reload(); document.body.appendChild(d); }
async function worker(){
  if (!('serviceWorker' in navigator)) return;
  try{
    const had = !!navigator.serviceWorker.controller; await navigator.serviceWorker.register('sw.js'); const reg = await Promise.race([navigator.serviceWorker.ready, wait(8000)]); if (!reg) return;
    if (!navigator.serviceWorker.controller){ const c = new Promise(r => navigator.serviceWorker.addEventListener('controllerchange', r, {once:true})); reg.active.postMessage('claim'); await Promise.race([c, wait(2500)]); }
    if (had) navigator.serviceWorker.addEventListener('controllerchange', () => window.dcToast?.('Hay una versión nueva de DevilCards. Recargá la página cuando quieras.'));
  }catch(e){ console.warn('sw', e); }
}
const ready = (async () => {
  idb = await openDb(); await takeTurn();
  await eng.load();
  await worker(); navigator.storage?.persist?.().catch(() => {});
})();
ready.catch(e => { console.warn('indexedDB', e); broken = 'Este navegador no deja guardar datos (¿modo privado?).'; watchers.forEach(f => f()); });
window.DCO = {ready, disconnect, sync:eng.sync, connect:eng.connect, pending:eng.pending, keys:eng.keys, go:eng.go, get cfg(){ return eng.cfg; }, get at(){ return eng.at; }, get state(){ return eng.state; }, get detail(){ return broken || eng.detail; }, watch:f => watchers.push(f)};
})();
