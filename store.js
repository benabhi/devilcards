/* ==========================================================================
   Sincronización de DevilCards con un repo de GitHub.
   La usan la versión online y la de escritorio: mismo formato, mismas tandas, misma forma de combinar.

   - W  es la copia de trabajo: lo que la persona ve.
   - B  es lo último que se sabe que tiene GitHub.
   - Lo pendiente es lo que en W difiere de B. Se sube por tandas, un commit por tanda.
   - Al bajar se combinan los tres lados (W, B y lo remoto), ficha por ficha.

   Las claves son "tipo:id" (cards:abc) y cada archivo tiene un id con extensión conocida (a1b2.jpg).
   Quien la usa le pasa un host con dónde guardar:

     load()          -> {rec:Map, base:Map, meta, files:[ids sin subir]}
     save({rec, base, meta, clearBase})   todo junto o nada. rec y base son [[clave, objeto o null]]; null borra
     fileIds()       -> ids de todos los archivos guardados
     file(id)        -> {blob, type, sha} o null
     setFile(id, {sha, up})
     changed(tipos, claves)   llegaron cambios de otro equipo
     state(estado, detalle)   local | ok | wait | push | off | bad
     active()        -> si esta copia puede escribir
   ========================================================================== */
window.dcSync = host => {
'use strict';
const API = 'https://api.github.com';
const QUIET = 10e3, GAP = 30e3, MAXWAIT = 60e3, POLL = 60e3, NET = 30e3, MAXFILE = 40 * 1048576;
const FILES = {cards:'fichas', stacks:'pilas', threads:'hilos', files:'ficheros', cartons:'cartones', notes:'notas', trash:'papelera', lines:'cordeles', sheets:'corchos', boards:'tableros', history:'historial', pads:'anotador'};
const KIND = Object.fromEntries(Object.entries(FILES).map(([k, v]) => [v, k]));
const LABEL = {cards:['ficha','fichas'], stacks:['pila','pilas'], threads:['hilo','hilos'], files:['fichero','ficheros'], cartons:['cartón','cartones'], notes:['nota','notas'], trash:['ficha en la papelera','fichas en la papelera'], lines:['cordel','cordeles'], sheets:['corcho','corchos'], boards:['tablero','tableros'], pads:['hoja del anotador','hojas del anotador']};
const wait = ms => new Promise(r => setTimeout(r, ms));

/* ---------- copia de trabajo ---------- */
let W = new Map(), B = new Map(), M = {cfg:null, head:null, shas:{}};
const put = (map, l) => { for (const [k, o] of l) if (o) map.set(k, o); else map.delete(k); };
const dirty = new Set(), files = new Set();           // claves y archivos por subir
const sorted = v => Array.isArray(v) ? v.map(sorted) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).filter(k => v[k] !== undefined).sort().map(k => [k, sorted(v[k])])) : v;
const str = o => o ? JSON.stringify(sorted(o)) : '';
const same = (a, b) => a === b || str(a) === str(b);
const kindOf = key => key.slice(0, key.indexOf(':')), idOf = key => key.slice(key.indexOf(':') + 1);
const safe = s => encodeURIComponent(String(s || 'main')).replace(/\./g, '%2E');
const shard = id => { let h = 0; for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0; return (h % 16).toString(16); };
/* un archivo por tablero y por tipo, con una ficha por renglón; el historial va en 16 partes porque es lo que más pesa */
function pathOf(key, o){
  const k = kindOf(key);
  if (k === 'boards' || k === 'pads') return `datos/${FILES[k]}.jsonl`;
  if (k === 'history') return `datos/historial/${shard(idOf(key))}.jsonl`;
  return `datos/${safe(o.ws)}/${FILES[k]}.jsonl`;
}
const kindOfPath = p => p.startsWith('datos/historial/') ? 'history' : KIND[p.split('/').pop().replace('.jsonl', '')];
const mark = key => { if (same(W.get(key), B.get(key))) dirty.delete(key); else dirty.add(key); };

/* ---------- GitHub ---------- */
class GhError extends Error { constructor(status, msg, wait){ super(msg); this.status = status; this.wait = wait; } }
/* una conexión colgada no puede frenar todo: se corta y se reintenta. Con archivos se espera según lo que pesan */
const limit = ms => AbortSignal.timeout?.(ms);
async function gh(path, {method = 'GET', body, raw, cfg = M.cfg, etag} = {}){
  let r;
  try{ const b = body && JSON.stringify(body); r = await fetch(API + path, {method, cache:'no-store', signal:limit(raw ? NET * 10 : NET + (b ? b.length / 20 : 0)), headers:{Authorization:'Bearer ' + cfg.token, Accept:raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json', ...(etag ? {'If-None-Match':etag} : {}), ...(body ? {'Content-Type':'application/json'} : {})}, body:b || undefined}); }
  catch(e){ throw new GhError(0, 'sin conexión'); }
  if (r.status === 304) return {same:true};
  if (!r.ok){
    const j = await r.json().catch(() => ({})), left = r.headers.get('x-ratelimit-remaining'), reset = +r.headers.get('x-ratelimit-reset') * 1000, ra = +r.headers.get('retry-after') * 1000;
    const slow = r.status === 429 || ra || (r.status === 403 && (left === '0' || /rate limit/i.test(j.message || '')));
    throw new GhError(slow ? 429 : r.status, j.message || 'GitHub respondió ' + r.status, slow ? Math.max(ra || 0, left === '0' ? reset - Date.now() : 0, 60e3) : 0);
  }
  if (raw) return r.text();
  const j = await r.json(); if (r.headers.get('etag')) Object.defineProperty(j, 'etag', {value:r.headers.get('etag')}); return j;
}
const repo = (p, o = {}) => gh(`/repos/${(o.cfg || M.cfg).repo}${p}`, o);
const enc = new TextEncoder();
async function gitSha(text){
  const b = enc.encode(text), h = enc.encode(`blob ${b.length}\0`), all = new Uint8Array(h.length + b.length); all.set(h); all.set(b, h.length);
  return [...new Uint8Array(await crypto.subtle.digest('SHA-1', all))].map(x => x.toString(16).padStart(2, '0')).join('');
}
const b64 = blob => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result.slice(r.result.indexOf(',') + 1)); r.onerror = () => no(r.error); r.readAsDataURL(blob); });
function parse(path, text){
  const kind = kindOfPath(path), out = new Map(); if (!kind) return out;
  text.split('\n').forEach((l, i) => { if (!l.trim()) return; let o; try{ o = JSON.parse(l); }catch(e){ throw new GhError(-1, `el archivo ${path} tiene un error en el renglón ${i + 1}`); } if (o && typeof o.id === 'string') out.set(kind + ':' + o.id, o); });
  return out;
}

/* ---------- combinar ---------- */
function merge(key, w, r, b){
  const kind = kindOf(key), [a, z] = (+w.updated || 0) >= (+r.updated || 0) ? [w, r] : [r, w]; // a es la más nueva
  const mixed = o => same(o, a) ? a : {...o, updated:(+a.updated || 0) + 1};
  if (kind === 'history'){ const m = new Map(); for (const e of [...(z.v || []), ...(a.v || [])]) m.set(e.t + '|' + e.text, e); return mixed({...a, v:[...m.values()].sort((x, y) => x.t - y.t).slice(-Math.max((a.v || []).length, (z.v || []).length, 20))}); }
  if (kind === 'pads'){
    const old = new Map((b?.pages || []).map(p => [p.id, p.text])), other = new Map((z.pages || []).map(p => [p.id, p])), ids = new Set((a.pages || []).map(p => p.id));
    const pages = (a.pages || []).map(p => { const q = other.get(p.id); return q && q.text !== p.text && p.text === old.get(p.id) ? q : p; });
    for (const p of z.pages || []) if (!ids.has(p.id) && p.text?.trim() && old.get(p.id) !== p.text) pages.push(p);
    return mixed({...a, pages});
  }
  return a;
}
/* las dos versiones cambiaron el texto: gana la más nueva y la otra queda en "Versiones anteriores" */
function keepLoser(key, w, r, won, touched){
  if (kindOf(key) !== 'cards') return; const lost = won === w ? r : w; if (!lost.text?.trim() || lost.text === won.text) return;
  const hk = 'history:' + idOf(key), h = (touched.has(hk) ? touched.get(hk) : W.get(hk)) || {id:idOf(key), v:[]}; if (h.v.some(e => e.text === lost.text)) return;
  touched.set(hk, {...h, v:[...h.v, {t:+lost.updated || Date.now(), text:lost.text, ...(lost.marks?.length ? {marks:lost.marks} : {})}].sort((x, y) => x.t - y.t), updated:Date.now()});
}
async function pull(){
  let ref; try{ ref = await repo(`/git/ref/heads/${M.cfg.branch}`, {etag:M.etag}); }
  catch(e){ if (e.status === 409 || (e.status === 404 && !M.head)) return start(); throw e; }
  if (ref.same || ref.object.sha === M.head){ if (ref.etag) M.etag = ref.etag; return; }
  const head = ref.object.sha, commit = await repo(`/git/commits/${head}`), tree = await repo(`/git/trees/${commit.tree.sha}?recursive=1`);
  if (tree.truncated) throw new GhError(-1, 'el repo tiene demasiados archivos');
  const now = {}; for (const f of tree.tree) if (f.type === 'blob' && f.path.startsWith('datos/') && kindOfPath(f.path)) now[f.path] = f.sha;
  /* si alguien vació el repo no se borra nada de acá: se vuelve a subir */
  if (!Object.keys(now).length && B.size){ await host.save({clearBase:true}); B.clear(); M.shas = {}; for (const k of W.keys()) mark(k); await resend(); }
  const changed = new Set([...Object.keys(now).filter(p => M.shas[p] !== now[p]), ...Object.keys(M.shas).filter(p => !now[p])]), R = new Map();
  const list = [...changed].filter(p => now[p]); let i = 0;
  await Promise.all(Array.from({length:6}, async () => { while (i < list.length){ const p = list[i++]; for (const [k, o] of parse(p, await repo(`/git/blobs/${now[p]}`, {raw:true}))) { const q = R.get(k); if (!q || (+q.updated || 0) <= (+o.updated || 0)) R.set(k, o); } } }));
  const keys = new Set(R.keys()); for (const [k, o] of B) if (changed.has(pathOf(k, o))) keys.add(k);
  const kinds = new Set(), touched = new Map(), base = [];
  /* el historial va primero: si no, al combinarlo se pisaría el texto que keepLoser acaba de guardar */
  for (const k of [...keys].sort((x, y) => (kindOf(y) === 'history') - (kindOf(x) === 'history'))){
    const r = R.get(k), b = B.get(k), w = W.get(k); if (same(r, b)) continue;
    let v = w;
    if (same(w, b)) v = r; else if (!same(w, r) && r) v = w ? merge(k, w, r, b) : r; // borrada en un lado y editada en el otro: se conserva
    base.push([k, r]); if (!same(v, w)) touched.set(k, v);
    if (w && r && !same(w, b) && !same(w, r)) keepLoser(k, w, r, v, touched);
  }
  const next = {...M, head, shas:now, etag:ref.etag};
  /* primero en memoria, sin esperas de por medio: así un cambio hecho mientras se guarda no se pisa */
  const old = {B:base.map(([k]) => [k, B.get(k)]), W:[...touched.keys()].map(k => [k, W.get(k)]), M};
  put(B, base); put(W, touched); M = next;
  try{ await host.save({rec:[...touched], base, meta:M}); }
  catch(e){ // no se guardó: se vuelve atrás para bajarlo de nuevo, salvo lo que la persona tocó mientras tanto
    M = {...M, head:old.M.head, shas:old.M.shas, etag:null}; put(B, old.B); put(W, old.W.filter(([k]) => W.get(k) === (touched.get(k) || undefined)));
    for (const k of [...base.map(x => x[0]), ...touched.keys()]) mark(k); console.warn('guardar', e); throw new GhError(-2, 'no pude guardar en este equipo');
  }
  for (const k of touched.keys()) kinds.add(kindOf(k));
  for (const k of [...base.map(x => x[0]), ...touched.keys()]) mark(k);
  if (touched.size) host.changed(kinds, [...touched.keys()]);
}
/* repo nuevo o vaciado: los archivos que hay acá se vuelven a mandar */
async function resend(){ for (const id of await host.fileIds()){ await host.setFile(id, {sha:null, up:false}); files.add(id); } }
const README = `# Mis fichas de DevilCards

Este repo lo escribe DevilCards. Cada guardado es un commit, así que acá está todo el historial.

- \`datos/\`: fichas, pilas, hilos y demás. Un archivo por tablero y por tipo, con un objeto por renglón.
- \`archivos/\`: fotos, PDF y audios.

**Dejalo privado**: cualquiera que lo vea puede leer tus fichas.
`;
/* repo vacío: el primer archivo crea la rama */
async function start(){ await repo('/contents/README.md', {method:'PUT', body:{message:'Empezar', content:await b64(new Blob([README]))}}); M.etag = null; M.head = null; return pull(); }

const count = keys => { const n = {}; for (const k of keys){ const t = kindOf(k); if (LABEL[t]) n[t] = (n[t] || 0) + 1; } return Object.entries(n).map(([k, v]) => `${v} ${LABEL[k][v === 1 ? 0 : 1]}`).join(', '); };
async function push(){
  if (!dirty.size && !files.size) return true;
  const sent = new Map([...dirty].map(k => [k, W.get(k)])), paths = new Set(), tree = [], shas = {};
  for (const [k, o] of sent){ if (o) paths.add(pathOf(k, o)); const b = B.get(k); if (b) paths.add(pathOf(k, b)); }
  const by = new Map([...paths].map(p => [p, []])); for (const [k, o] of W) by.get(pathOf(k, o))?.push([k, o]);
  for (const [p, l] of by){
    if (!l.length){ if (M.shas[p]) tree.push({path:p, mode:'100644', type:'blob', sha:null}); shas[p] = null; continue; }
    const content = l.sort((x, y) => x[0] < y[0] ? -1 : 1).map(x => str(x[1])).join('\n') + '\n'; tree.push({path:p, mode:'100644', type:'blob', content}); shas[p] = await gitSha(content);
  }
  const ups = [...files]; let n = 0;
  for (const id of ups){
    const f = await host.file(id); if (!f){ files.delete(id); continue; }
    state('push', ups.length > 1 ? `Subiendo archivo ${++n} de ${ups.length}…` : 'Subiendo archivo…');
    if (!f.sha){ f.sha = (await repo('/git/blobs', {method:'POST', body:{content:await b64(f.blob), encoding:'base64'}})).sha; await host.setFile(id, {sha:f.sha}); }
    tree.push({path:'archivos/' + id, mode:'100644', type:'blob', sha:f.sha});
  }
  if (tree.length){
    const top = await repo(`/git/commits/${M.head}`), t = await repo('/git/trees', {method:'POST', body:{base_tree:top.tree.sha, tree}});
    const what = [count(sent.keys()), ups.length ? `${ups.length} ${ups.length === 1 ? 'archivo' : 'archivos'}` : ''].filter(Boolean).join(', ') || 'versiones anteriores';
    const c = await repo('/git/commits', {method:'POST', body:{message:'Guardar ' + what, tree:t.sha, parents:[M.head]}});
    try{ await repo(`/git/refs/heads/${M.cfg.branch}`, {method:'PATCH', body:{sha:c.sha, force:false}}); }
    catch(e){ if (e.status === 422 || e.status === 409) return false; throw e; } // otro dispositivo subió primero: se combina y se reintenta
    M.head = c.sha; M.etag = null;
  }
  for (const p in shas) if (shas[p]) M.shas[p] = shas[p]; else delete M.shas[p];
  await host.save({base:[...sent], meta:M}); put(B, sent);
  for (const id of ups) if (files.has(id)) await host.setFile(id, {up:true});
  for (const k of sent.keys()) mark(k); ups.forEach(id => files.delete(id)); return true;
}

/* ---------- cuándo subir ----------
   Diez segundos después del último cambio, con al menos medio minuto entre commits y nunca más de un minuto
   de espera. Además: al esconder la pestaña, al volver la conexión y a mano (Ctrl+S o tocando el indicador). */
let timer = 0, due = 0, busy = null, again = false, first = 0, last = 0, fails = 0, st = 'local', detail = '';
const pending = () => dirty.size + files.size;
function state(s, d = ''){ st = s; detail = d; host.state(s, d); }
function plan(){
  if (!M.cfg || !host.active()){ state(M.cfg ? st : 'local'); return; }
  if (!pending()){ first = 0; if (!busy) state(st === 'off' || st === 'bad' ? st : 'ok', detail); return; }
  const now = Date.now(); first = first || now;
  if (busy){ again = true; state(st, detail); return; } if (st === 'bad'){ state(st, detail); return; }
  if (st === 'off'){ state(st, detail); return; } // ya hay un reintento en camino
  const at = Math.max(now, Math.min(Math.max(now + QUIET, last + GAP), Math.max(first + MAXWAIT, last + GAP)));
  clearTimeout(timer); due = at; timer = setTimeout(sync, at - now); state('wait');
}
function sync(){ if (busy) { again = true; return busy; } if (!M.cfg || !host.active()) return Promise.resolve(); return busy = run().finally(() => { busy = null; if (again || pending()){ again = false; plan(); } }); }
async function run(){
  clearTimeout(timer); again = false;
  if (!navigator.onLine){ state('off', 'Sin conexión. Se sube solo cuando vuelva.'); return; }
  try{
    if (pending()) state('push', 'Subiendo a GitHub…');
    let ok = false; for (let i = 0; i < 5 && !ok; i++){ if (i) await wait(300 * i + Math.random() * 400); await pull(); ok = await push(); }
    if (!ok) throw new GhError(0, 'otro dispositivo está guardando al mismo tiempo');
    last = Date.now(); first = 0; fails = 0; M.at = last; await host.save({meta:M}); state('ok');
  }catch(e){
    console.warn('github', e); fails++;
    if (e.status === 422) for (const id of files)await host.setFile(id, {sha:null}); // GitHub ya no tiene un archivo a medio subir
    if (e.status === 401) state('bad', 'GitHub no acepta la clave: venció o la borraste. Poné una nueva.');
    else if (e.status === 404 || e.status === 403) state('bad', 'La clave no tiene permiso para escribir en ' + M.cfg.repo + '.');
    else if (e.status === -1) state('bad', 'No pude leer el repo: ' + e.message + '.');
    else { state('off', e.status === -2 ? 'No pude guardar en este equipo. Fijate que haya lugar libre; lo vuelvo a intentar solo.' : e.status === 429 ? 'GitHub pidió esperar un rato. Se sube solo después.' : navigator.onLine ? 'No pude llegar a GitHub. Lo vuelvo a intentar solo.' : 'Sin conexión. Se sube solo cuando vuelva.'); const ms = e.wait || Math.min(5e3 * 2 ** fails, 5 * 60e3); clearTimeout(timer); timer = setTimeout(sync, ms); }
  }
}
addEventListener('online', () => { if (st !== 'bad') sync(); });
addEventListener('offline', () => { if (M.cfg) state('off', 'Sin conexión. Se sube solo cuando vuelva.'); });
let lastLook = 0;
document.addEventListener('visibilitychange', () => { if (document.hidden){ if (pending()) sync(); } else if (Date.now() - lastLook > 15e3){ lastLook = Date.now(); sync(); } });
setInterval(() => { if (!document.hidden && M.cfg && st !== 'bad' && !pending() && navigator.onLine) sync(); }, POLL);
/* ---------- conectar y desconectar ---------- */
async function connect(repoName, token){
  const name = repoName.trim().replace(/^https?:\/\/github\.com\//, '').replace(/\.git$|\/+$/g, ''); if (!/^[\w.-]+\/[\w.-]+$/.test(name)) throw new Error('El repo va como usuario/nombre.');
  const cfg = {repo:name, token:token.trim(), branch:'main'}; let info;
  try{ info = await gh('/repos/' + name, {cfg}); }
  catch(e){ throw new Error(e.status === 401 ? 'GitHub no acepta esa clave.' : e.status === 404 ? 'No encuentro ese repo con esa clave. Fijate que exista y que la clave lo incluya.' : e.status === 0 ? 'No pude llegar a GitHub.' : e.message); }
  if (!info.private) throw new Error('Ese repo es público y cualquiera podría leer tus fichas. Usá uno privado.');
  cfg.branch = info.default_branch || 'main'; cfg.repo = info.full_name;
  if (M.cfg?.repo !== cfg.repo || !M.head){ B.clear(); await host.save({clearBase:true}); M = {cfg, head:null, shas:{}}; await resend(); for (const k of W.keys()) mark(k); }
  else M = {...M, cfg, etag:null};
  await host.save({meta:M}); st = 'wait'; last = 0; await sync();
  if (st === 'bad' || st === 'off'){ const why = detail; if (st === 'bad'){ M = {...M, cfg:null}; await host.save({meta:M}); state('local'); } throw new Error(why); }
}
async function disconnect(){
  clearTimeout(timer); if (busy) await busy.catch(() => {}); M = {cfg:null, head:null, shas:{}}; B.clear(); dirty.clear();
  await host.save({clearBase:true, meta:M}); state('local');
}

/* ---------- para quien la usa ---------- */
return {
  FILES, sync, connect, disconnect, pending,
  async load(){ const d = await host.load(); W = d.rec; B = d.base; M = d.meta || M; for (const k of new Set([...W.keys(), ...B.keys()])) mark(k); for (const id of d.files) files.add(id); if (M.cfg) st = 'wait'; },
  /* un cambio hecho acá: guardarlo primero en el host y avisar después */
  local(l){ put(W, l); for (const [k] of l) mark(k); plan(); },
  addFile(id){ files.add(id); plan(); },
  /* baja un archivo del repo; null si no está */
  async getFile(id){ if (!M.cfg || !/^[\w.-]+$/.test(id)) return null; const r = await fetch(`${API}/repos/${M.cfg.repo}/contents/archivos/${id}?ref=${encodeURIComponent(M.cfg.branch)}`, {cache:'no-store', signal:limit(NET * 10), headers:{Authorization:'Bearer ' + M.cfg.token, Accept:'application/vnd.github.raw+json'}}); return r.ok ? r.arrayBuffer() : null; },
  go(){ if (M.cfg) sync(); else state('local'); }, stop(){ clearTimeout(timer); },
  keys:() => [...dirty, ...files], snapshot:() => W,
  get cfg(){ return M.cfg && {repo:M.cfg.repo}; }, get at(){ return M.at; }, get state(){ return st; }, get detail(){ return detail; }
};
};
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
