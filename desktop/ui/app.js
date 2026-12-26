{
/* ============================================================
   DevilCards — notas en fichas analógicas (máx. 666 caracteres)
   Estructura pensada para portar a web/APK:
     1. Constantes (fuentes, papeles, tintas, fondos)
     2. Store: todo en memoria; cada cambio se guarda en lotes en la base
        SQLite local (platform.js → comandos de Rust).
     3. Vistas: tablero (fichas sueltas + pilas), pila, búsqueda, lista,
        editor de foco.
   Modelo de ficha: {id, text, stack, font, paper, ink, rule, created, updated}
     text = título + "\n" + cuerpo. Título + cuerpo suman como máximo 666.
   ============================================================ */

/* ---------- 1. Constantes ---------- */
const MAX = 666;
const INBOX = 'bandeja';            // fichas sueltas en el tablero
const FONTS = [
  {id:'remington', name:'Remington', fam:"'Courier Prime'",      s:1.00},
  {id:'olivetti',  name:'Olivetti',  fam:"'Special Elite'",      s:0.98},
  {id:'birome',    name:'Birome',    fam:"'Kalam'",              s:1.02},
  {id:'lapiz',     name:'Lápiz',     fam:"'Caveat'",             s:1.30},
  {id:'prolija',   name:'Prolija',   fam:"'Patrick Hand'",       s:1.12},
  {id:'apurada',   name:'Apurada',   fam:"'Reenie Beanie'",      s:1.42},
  {id:'dibujo',    name:'Dibujo',    fam:"'Architects Daughter'",s:1.00},
  {id:'fibron',    name:'Fibrón',    fam:"'Permanent Marker'",   s:0.94},
];
const PAPERS = [
  {id:'blanca',  name:'Blanca',  hex:'#fbfaf4'},
  {id:'manila',  name:'Manila',  hex:'#f1e0ae'},
  {id:'celeste', name:'Celeste', hex:'#bcd8ee'},
  {id:'rosa',    name:'Rosa',    hex:'#f3c9d2'},
  {id:'verde',   name:'Verde',   hex:'#bfe0c5'},
  {id:'amarilla',name:'Amarilla',hex:'#f6ec94'},
  {id:'salmon',  name:'Salmón',  hex:'#f3c4a0'},
];
const INKS = [
  {id:'negra',  name:'Negra',  hex:'#24211e'},
  {id:'azul',   name:'Azul',   hex:'#1f3c88'},
  {id:'roja',   name:'Roja',   hex:'#b3261e'},
  {id:'grafito',name:'Grafito',hex:'#5a5650'},
];
const RULES = [{id:'rayada',name:'Rayada'},{id:'cuadri',name:'Cuadriculada'},{id:'lisa',name:'Lisa'}];
const RULE_ICON = {
  rayada:'<svg class="i" viewBox="0 0 24 24"><rect x="3.5" y="5" width="17" height="14" rx="1"/><path d="M3.5 9h17" stroke="#c8261b"/><path d="M6 12.5h12M6 15.5h12"/></svg>',
  cuadri:'<svg class="i" viewBox="0 0 24 24"><rect x="3.5" y="5" width="17" height="14" rx="1"/><path d="M3.5 9.7h17M3.5 14.3h17M9.2 5v14M14.8 5v14"/></svg>',
  lisa:'<svg class="i" viewBox="0 0 24 24"><rect x="3.5" y="5" width="17" height="14" rx="1"/></svg>'};
const by = (arr,id) => arr.find(x=>x.id===id) || arr[0];

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const newId = p => p + '-' + Date.now().toString(36) + Math.random().toString(36).slice(2,7);
const norm = s => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
const TAG_RE = /(^|\s)(#[\p{L}\p{N}_-]+)/gu;
const tagsOf = t => [...String(t).matchAll(TAG_RE)].map(m=>m[2].toLowerCase());
const DF = new Intl.DateTimeFormat('es-AR',{day:'numeric',month:'short'}), NF = new Intl.NumberFormat('es-AR');
const fmtDate = ts => { try { return DF.format(new Date(ts)); } catch(e){ return ''; } };
const split = t => { const s = String(t||''), i = s.indexOf('\n'); return i<0 ? [s,''] : [s.slice(0,i), s.slice(i+1)]; };
const join = (a,b) => b ? a+'\n'+b : a;
const len = t => { const [a,b] = split(t); return a.length + b.length; };   // el salto entre título y cuerpo no cuenta
const isDevil = t => len(t) >= MAX;
const words = t => (String(t).match(/\S+/g)||[]).length;
const nf = n => NF.format(n);
const fmtFull = ts => { try { return new Date(ts).toLocaleString('es-AR',{day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'}); } catch(e){ return ''; } };
const nextCode = () => String(1 + Math.max(0, ...[...S.cards.values()].map(c=>parseInt(c.code,10)||0)));
const codeLabel = c => c.code ? 'Nro. ' + c.code : '';
const titleOf = c => split(c.text)[0] || 'Sin título';

/* ---------- 2. Store ---------- */
const S = {cards:new Map(), stacks:new Map(), threads:new Map(), files:new Map(), cartons:new Map(), notes:new Map(), trash:new Map(), boards:new Map(), hist:new Map(), pads:new Map(), lines:new Map(), sheets:new Map(), dirty:new Set(), ver:new Map()};
/* ---------- Tableros: cada uno es un espacio aparte. Todo objeto lleva ws (sin ws = el principal) ---------- */
const MAIN = 'main';
let BOARD = DC.initial?.prefs?.board || MAIN;
const onB = o => (o?.ws || MAIN) === BOARD;
const RAW = new Map();
for (const k of ['cards','stacks','threads','files','cartons','notes','trash','lines','sheets']){
  const m = S[k], raw = Map.prototype.values.bind(m); RAW.set(m, raw);
  m.values = function*(){ for (const o of raw()) if (onB(o)) yield o; };
  Object.defineProperty(m, 'size', {get(){ let n = 0; for (const o of raw()) if (onB(o)) n++; return n; }});
}
/* índice de enlaces [[…]]: se descarta solo cuando cambia alguna ficha */
let LKI = null;
for (const k of ['set','delete','clear']){ const f = Map.prototype[k]; S.cards[k] = function(...a){ LKI = null; return f.apply(this, a); }; }
const allOf = m => [...(RAW.get(m) || m.values.bind(m))()];
const boardName = id => (S.boards.get(id)?.name) || (id===MAIN ? 'Tablero' : 'Tablero');
const boards = () => { const l = [...S.boards.values()].filter(b=>b.id!==MAIN).sort((a,b)=>a.created-b.created); return [{id:MAIN, name:boardName(MAIN)}, ...l]; };
const R = {busy:false, wait:0, st:''};

setTimeout(()=>{ purgeTrash(); }, 3000);
setTimeout(()=>{
  const dup = list => { const seen = new Map(); for (const o of list){ const k = norm(o.name||'').trim(); if (!k) continue; if (seen.has(k)) return o.name; seen.set(k, 1); } return null; };
  const dp = dup(piles()), df = dup(files());
  if (dp || df) toast(dp ? `Tenés más de una pila llamada «${dp}». Renombrá una para no confundirlas.` : `Tenés más de un fichero llamado «${df}». Renombrá uno para no confundirlos.`);
}, 4000);
/* la base ya se leyó entera antes de arrancar (platform.js → DC.initial) */
function loadLocal(){
  const it = DC.initial?.items || {};
  for (const k of ['b', 'f', 's', 'c', 'g', 'l', 'v', 'n', 't', 'x', 'h', 'p']) (it[k]||[]).forEach(o=>o&&o.id&&mapOf(k).set(o.id,o));
}
const mapOf = k => k==='v' ? S.sheets : k==='l' ? S.lines : k==='h' ? S.hist : k==='p' ? S.pads : k==='b' ? S.boards : k==='c' ? S.cards : k==='t' ? S.threads : k==='f' ? S.files : k==='g' ? S.cartons : k==='n' ? S.notes : k==='x' ? S.trash : S.stacks;
const UNDO = [], REDO = []; let undoing = false, lastRec = 0;
function record(kind, id){
  if (undoing) return;
  const now = Date.now(), before = mapOf(kind).get(id);
  let g = UNDO[UNDO.length-1];
  if (!g || now - lastRec > 700){ g = {ops:[], keys:new Set()}; UNDO.push(g); if (UNDO.length > 80) UNDO.shift(); }
  lastRec = now; REDO.length = 0;
  const key = kind+':'+id; if (g.keys.has(key)) return; g.keys.add(key);
  g.ops.push({kind, id, before: before ? {...before} : null});
}
function applyGroup(g, into){
  const inv = {ops:[], keys:new Set()};
  undoing = true;
  for (const op of [...g.ops].reverse()){
    const now = mapOf(op.kind).get(op.id);
    inv.ops.push({kind:op.kind, id:op.id, before: now ? {...now} : null});
    if (op.before) put(op.kind, {...op.before, updated:Date.now()}); else drop(op.kind, op.id);
  }
  undoing = false; into.push(inv); render();
}
function undo(){ const g = UNDO.pop(); if (!g) { toast('Nada para deshacer'); return; } applyGroup(g, REDO); lastRec = 0; }
function redo(){ const g = REDO.pop(); if (!g) return; const keep = REDO.slice(); applyGroup(g, UNDO); REDO.length = 0; REDO.push(...keep); lastRec = 0; }
function put(kind,obj){ if (kind==='s') treeOff(); if (kind!=='b' && !('ws' in obj) && BOARD!==MAIN && !mapOf(kind).has(obj.id)) obj = {...obj, ws:BOARD}; else if (kind!=='b' && !('ws' in obj) && mapOf(kind).get(obj.id)?.ws) obj = {...obj, ws:mapOf(kind).get(obj.id).ws}; record(kind, obj.id); mapOf(kind).set(obj.id,obj); touch(kind,obj.id); }
function drop(kind,id){ if (kind==='s') treeOff(); record(kind, id); mapOf(kind).delete(id); touch(kind,id); }
const TRASH_DAYS = 30;
/* En la papelera también entran notas, fotos, documentos, cartones y pilas. Van con forma de ficha (text), así una versión
   anterior las muestra igual, y con lo suyo aparte: tk (qué era), o (tal como estaba), th (hilos cortados) e in (lo que tenía adentro) */
const TKN = {n:n=>n.img ? 'Foto' : n.file ? (n.file.kind==='pdf' ? 'PDF' : 'Audio') : 'Nota', s:()=>'Pila', g:()=>'Cartón'};
function trashIt(k, o, {th, in_} = {}){
  const nm = String((k==='n' ? o.text?.trim() || o.file?.name : o.name) || TKN[k](o)).trim(), t = nm.split('\n')[0].slice(0, 60), b = k==='s' ? o.desc || '' : nm.length > t.length ? nm.slice(t.length).trim() : '', now = Date.now();
  drop(k, o.id); put('x', {id:o.id, code:'', links:[], stack:INBOX, text:join(t, b.slice(0, MAX - t.length - 1)), font:P.font, paper:'blanca', ink:'negra', rule:P.rule, tk:k, o, ...(th?.length ? {th} : {}), ...(in_ ? {in:in_} : {}), ...(o.ws ? {ws:o.ws} : {}), created:o.created || now, updated:now, trashed:now});
}
const scopeHas = sc => !sc || sc===INBOX || S.stacks.has(sc) || S.sheets.has(sc) || S.files.has(sc);
function restoreIt(x){
  const now = Date.now(), k = x.tk, {cg, ...r} = x.o, o = {...r, ...(cg && S.cartons.has(cg) ? {cg} : {}), updated:now}, I = x.in || {}; drop('x', x.id);
  if (k==='s'){ if (o.up && !S.stacks.has(o.up)) delete o.up; if (typeof o.file==='string' && o.file && !S.files.has(o.file)) o.file = ''; if (nameTaken('s', o.name, o.id, o.up || INBOX)) o.name = String(o.name).slice(0, 36) + ' (2)'; }
  else if (!scopeHas(o.scope)) o.scope = INBOX;
  put(k, o);
  (I.c || []).forEach(id=>{ const c = S.cards.get(id); if (c && stackOf(c)===(I.to || INBOX)) put('c', {...c, stack:o.id, bx:undefined, by:undefined, cg:undefined, ln:undefined, updated:now}); });
  (I.s || []).forEach(id=>{ const p = S.stacks.get(id); if (p && id!==o.up && upOf(id)===(I.to || INBOX)) put('s', {...p, up:o.id, bx:undefined, by:undefined, cg:undefined, ln:undefined, updated:now}); });
  (I.g || []).forEach(([kk, id])=>{ const q = mapOf(kk).get(id); if (q && !q.cg) put(kk, {...q, cg:o.id, updated:now}); });
  const end = e => { const q = baseEnd(e); return S.cards.has(q) || S.stacks.has(q) || S.notes.has(q) || S.cartons.has(q) || S.threads.has(q); };
  let l = x.th || []; for (let n = -1; n !== l.length;){ n = l.length; l = l.filter(t=>{ if (S.threads.has(t.id) || !end(t.a) || !end(t.b)) return true; put('t', {...t, updated:now}); return false; }); }
}
/* corta los hilos de algo y los devuelve, con los que colgaban de sus cartelitos */
function cutThreads(id){ const gone = [...S.threads.values()].filter(t=>baseEnd(t.a)===id || baseEnd(t.b)===id), out = []; gone.forEach(t=>{ if (!S.threads.has(t.id)) return; out.push(...dropLabelThreads(t.id), t); drop('t', t.id); }); return out; }
function trashCard(c){ sfx('crumple'); drop('c', c.id); put('x', {...c, trashed:Date.now()}); }
function restoreCard(id){ const x = S.trash.get(id); if (!x) return; if (x.tk && x.o) return restoreIt(x); const {trashed, ...c} = x; drop('x', id); put('c', {...c, stack:S.stacks.has(c.stack) || c.stack===INBOX ? c.stack : INBOX, updated:Date.now()}); }
function purgeTrash(){ const lim = Date.now() - TRASH_DAYS*864e5; allOf(S.trash).forEach(x=>{ if ((x.trashed||0) < lim) drop('x', x.id); }); }
function touch(kind,id){ const k = kind+':'+id; S.dirty.add(k); S.ver.set(k, (S.ver.get(k)||0) + 1); flushSoon(); paintSync?.(); }

/* guardado en lotes: una transacción de SQLite cada ~¼ s mientras haya cambios */
let fT, dbQ = Promise.resolve();
/* las escrituras van en fila: así una vieja nunca pisa a una más nueva */
const inOrder = f => dbQ = dbQ.catch(()=>{}).then(f);
function flushSoon(ms=250){ clearTimeout(fT); fT = setTimeout(flush, ms); }
async function flush(){
  if (R.busy || !S.dirty.size) return;
  R.busy = true;
  const keys = [...S.dirty], vers = keys.map(k=>S.ver.get(k));
  const ops = keys.map(k=>({k:k[0], id:k.slice(2), d: mapOf(k[0]).get(k.slice(2)) ?? null}));
  try{
    ghLocal(keys, vers, ops);
    await inOrder(()=>DC.save(ops));
    keys.forEach((k,i)=>{ if (S.ver.get(k) === vers[i]){ S.dirty.delete(k); S.ver.delete(k); GH.sent.delete(k); } });
    R.wait = 0; R.busy = false; setStatus('sync');
    if (S.dirty.size) flushSoon();
  }catch(e){
    console.warn('guardar', e); R.busy = false;
    R.wait = Math.min((R.wait||500)*2, 15000); setStatus('retry', e); flushSoon(R.wait);
  }
}
async function flushNow(){
  clearTimeout(fT);
  for (let i = 0; i < 40 && (R.busy || S.dirty.size); i++){ if (!R.busy) await flush(); else await new Promise(r=>setTimeout(r, 50)); }
  await prefsNow();
}

let CF = '';
/* cordel: parte de la geometría la usa el corcho al dibujarse */
let LDRAG = null; const HANG = 22;
function lineY(l, x){ const t = Math.max(0, Math.min(1, (x-l.x1)/(l.x2-l.x1||1))); return l.y1 + (l.y2-l.y1)*t + 4*lineSag(l)*t*(1-t); }
function paintFilter(){
  const el = $('cfilt'); if (!el) return;
  const used = new Set([...S.cards.values()].map(c=>c.paper||'blanca'));
  const list = PAPERS.filter(p=>used.has(p.id));
  el.hidden = list.length < 2 && !CF;
  el.innerHTML = list.map(p=>`<button class="cf" data-cf="${p.id}" aria-pressed="${CF===p.id}" title="${CF===p.id ? 'Ver todas' : 'Solo fichas ' + p.name.toLowerCase()}" style="--c:${p.hex}"></button>`).join('');
  document.body.classList.toggle('filtered', !!CF);
  document.body.style.setProperty('--cf', CF ? by(PAPERS,CF).hex : 'transparent');
}
document.addEventListener('click', e=>{ const b = e.target.closest('[data-cf]'); if (!b) return; CF = CF===b.dataset.cf ? '' : b.dataset.cf; lxSet({cf:CF}); LX.extra = null; render(); });
function setStatus(s, e){
  const m = {
    sync:['Todo se guarda solo, en la base SQLite de este equipo.','Guardado'],
    retry:['No pude guardar en la base' + (e ? ' (' + String(e?.message||e).slice(0,120) + ')' : '') + '. Lo vuelvo a intentar enseguida; no cierres la app.','Reintentando…']
  }[s] || ['Abriendo la base…','Abriendo…'];
  $('status').textContent = m[0]; R.st = s; paintSync();
}
function paintSync(){
  const s = R.st, g = s === 'sync' && !(S.dirty.size && !ghCfg()) ? ghState() : null, el = $('sync');
  el.classList.toggle('gh', !!g); if (g) el.setAttribute('role', 'button'); else el.removeAttribute('role'); el.tabIndex = g ? 0 : -1;
  if (g){ const h = `<i class="sdot ${g[0]}"></i>${g[1]}`; if (el.dataset.h !== h){ el.dataset.h = h; el.innerHTML = h; } el.title = g[2]; ghPaintDlg(); return; }
  el.dataset.h = '';
  const saving = S.dirty.size > 0 && s !== 'retry';
  const lbl = saving ? 'Guardando…' : s==='sync' ? 'Guardado' : s==='retry' ? 'Reintentando…' : 'Abriendo…';
  $('sync').innerHTML = `<i class="sdot ${saving ? 'busy' : s==='retry' ? 'retry' : s==='sync' ? 'sync' : 'wait'}"></i>${lbl}`; $('sync').title = $('status').textContent;
}

/* preferencias (guardadas en la base) */
let P = {font:'olivetti', paper:'blanca', ink:'negra', rule:'rayada', bg:'quemado', view:'grid', thread:'roja'};
if (DC.initial?.prefs && typeof DC.initial.prefs === 'object') P = {...P, ...DC.initial.prefs};
let pT, pDirty = false;
const prefsNow = async () => { clearTimeout(pT); if (!pDirty) return; pDirty = false; try{ await DC.setPrefs(P); }catch(e){ pDirty = true; console.warn('ajustes', e); } };
const savePrefs = () => { pDirty = true; clearTimeout(pT); pT = setTimeout(prefsNow, 400); };
function applyBg(){ document.body.className = 'bg-quemado'; }

/* consultas */
const stackOf = c => S.stacks.has(c.stack) ? c.stack : INBOX;
const piles = () => [...S.stacks.values()].sort((a,b)=>a.created-b.created);
/* Pilas dentro de pilas: `up` es la pila que la contiene. Si esa pila ya no está, queda en el tablero;
   si al unir dos equipos se formó un círculo, la de menor id sale al tablero y lo corta */
let TREE = null; const treeOff = () => { TREE = null; };
function tree(){
  if (TREE?.b===BOARD) return TREE;
  const all = piles(), ids = new Set(all.map(p=>p.id)), up = new Map(all.map(p=>[p.id, ids.has(p.up) ? p.up : INBOX])), ok = new Set([INBOX]), kids = new Map();
  for (const p of all){ const way = new Set(); let x = p.id; while (!ok.has(x) && !way.has(x)){ way.add(x); x = up.get(x); }
    if (!ok.has(x)){ const l = [...way]; up.set(l.slice(l.indexOf(x)).sort()[0], INBOX); } way.forEach(id=>ok.add(id)); }
  all.forEach(p=>{ const u = up.get(p.id); (kids.get(u) || kids.set(u, []).get(u)).push(p); });
  TREE = {b:BOARD, up, kids}; queueMicrotask(treeOff); return TREE;
}
const upOf = id => tree().up.get(id) || INBOX;
const subPiles = sid => S.files.has(sid) ? piles().filter(p=>p.file===sid && !p.roll) : (tree().kids.get(sid) || []).filter(p=>!isArch(p));           // las que se ven en ese nivel
function pathOf(sid){ const l = []; for (let x = sid; x!==INBOX && S.stacks.has(x); x = upOf(x)) l.unshift(x); return l; }
const pathName = sid => S.files.has(sid) ? fileName(sid) : sid===INBOX ? boardName(BOARD) : pathOf(sid).map(stackName).join(' › ');
function archOf(sid){ for (let x = sid; x && x!==INBOX; x = upOf(x)){ const o = S.stacks.get(x); if (!o) break; if (isArch(o)) return o.file; } return ''; } // fichero donde está guardada, ella o la que la contiene
function inside(sid, seen){ const out = new Set(), go = id => { out.add(id); (tree().kids.get(id) || []).forEach(p=>{ if (!seen || !isArch(p)) go(p.id); }); }; go(sid); return out; } // ella y todo lo que tiene adentro
const cardsDeep = sid => { if (S.files.has(sid)){ const l = new Set(subPiles(sid).flatMap(p=>[...inside(p.id, true)])); return [...S.cards.values()].filter(c=>c.file===sid || (!isArch(c) && l.has(stackOf(c)))).sort(byOrd); } const l = inside(sid, true); return [...S.cards.values()].filter(c=>l.has(stackOf(c)) && !isArch(c)).sort(byOrd); };
function pileList(){ const out = [], go = (sid, d) => (tree().kids.get(sid) || []).forEach(p=>{ out.push({id:p.id, name:p.name, d}); go(p.id, d+1); }); go(INBOX, 0); return out; }
/* varios corchos: cada uno es una hoja aparte del tablero o de una pila; las fichas clavadas son notas con ref */
let XV = null; // al exportar, el corcho que se dibuja aparte
const fileV = () => { const f = fview(); return S.files.has(f) ? f : ''; }, baseScope = () => XV ? XV.base : view() || fileV() || INBOX, homeCard = c => isArch(c) ? c.file : stackOf(c), homePile = p => isArch(p) ? p.file : upOf(p.id), // el lugar donde se la ve: un fichero, una pila o el tablero
  shKey = b => BOARD + '|' + b, homeOf = sc => S.sheets.get(sc)?.scope || sc || INBOX;
const sheetsAll = b => [...S.sheets.values()].filter(v=>v.scope===b).sort((x,y)=>(x.ord??x.created)-(y.ord??y.created));
const sheetsOf = b => { const now = P.sheet?.[shKey(b)]; return sheetsAll(b).filter(v=>v.id===now || !rolledIn(v.id)); }; // los enrollados no están en las lengüetas, salvo el que se está mirando
function bscope(){ if (XV) return XV.sc; const b = baseScope(), id = P.sheet?.[shKey(b)], v = id && S.sheets.get(id); return v && onB(v) && v.scope===b ? id : b; }
const onSheet = () => bscope() !== baseScope();
const stackName = id => S.sheets.has(id) ? S.sheets.get(id).name : S.files.has(id) ? fileName(id) : id===INBOX ? boardName(BOARD) : (S.stacks.get(id)?.name || boardName(BOARD));
const byNew = (a,b) => b.created - a.created;
function shuffle(){ if (!shown.length) return; const ids = [...shown].sort(()=>Math.random()-.5); open(ids[0], ids, true); }
const ordKey = c => Number.isFinite(c.ord) ? c.ord : -c.created;
const byOrd = (a,b) => (!!b.pinned - !!a.pinned) || (ordKey(a) - ordKey(b));
const cardsIn = sid => [...S.cards.values()].filter(c=>stackOf(c)===sid).sort(byOrd);
function search(q){
  const ws = norm(q.trim()).split(/\s+/).filter(Boolean); if (!ws.length) return [];
  return [...S.cards.values()].filter(c=>{ const t = norm(c.alias?.length || c.mk?.s ? [c.text, ...akaOf(c), ...(c.mk?.s || []).map(x=>x.t)].join('\n') : c.text), k = norm(c.code||''); return ws.every(w=>t.includes(w) || (k && (w===k || w==='n'+k || w==='#'+k || w==='nro'+k || w==='nro.'+k))); }).sort(byNew);
}

/* ---------- 3. Vistas ---------- */
const view = () => { const h = decodeURIComponent(location.hash.slice(1)); return S.stacks.has(h) ? h : ''; };
const fview = () => { const h = decodeURIComponent(location.hash.slice(1)); return h==='ficheros' ? 'ALL' : h==='papelera' ? 'TRASH' : h==='etiquetas' ? 'TAGS' : h==='inicio' ? 'HOME' : S.files.has(h) ? h : ''; };
const MATS = [{id:'roble',name:'Roble'},{id:'verde',name:'Verde metal'},{id:'gris',name:'Gris oficina'},{id:'bordo',name:'Bordó'}];
const isArch = o => !!(o && o.file && S.files.has(o.file));
const files = () => [...S.files.values()].sort((a,b)=>a.created-b.created);
const fileName = id => S.files.get(id)?.name || '';
const inFile = fid => ({piles: subPiles(fid), cards: [...S.cards.values()].filter(c=>c.file===fid).sort(byOrd)});
let shown = [];
let pendingRender = false;

function cardStyle(c){
  const f = by(FONTS,c.font), p = by(PAPERS,c.paper), k = by(INKS,c.ink);
  return `--paper:${p.hex};--ink:${k.hex};--ff:${f.fam};--s:${f.s}${c.mk?.p?.length ? ';--pd:' + c.mk.p.length : ''}`;
}
const cardClass = c => 'card r-' + by(RULES,c.rule).id + (isDevil(c.text) ? ' devil' : '') + (c.pinned ? ' pinned' : '') + (c.mk?.f?.length || hasRib(c) ? ' hasf' : '') + (c.mk?.p?.length ? ' hasp' : '') + (c.mk?.s?.length ? ' hass' : '');
/* marcas: sellos (s), banderitas (f), estrellitas (p) y el resto en x. Campo `mk`, opcional: {s:[{t,c,d,x,y,r}], f:[{c,t,y}], p:[c], x:[{k,v,x,y,r,c}]}.
   En x, k dice qué es: j sticker, l letra, h lápiz rojo (tilde, cruz, circulo), b señalador, c mancha de café, d fechador. Lo que no se conoce no se dibuja, pero se conserva. Sin filtros ni mezclas, para que miles de fichas sigan livianas */
const INKST = [{id:'azul',hex:'#24509a'},{id:'roja',hex:'#b3261e'},{id:'verde',hex:'#2f7d3a'},{id:'negra',hex:'#2a2522'}];
const FLAGS = [{id:'roja',hex:'#e4483b'},{id:'naranja',hex:'#f0a02c'},{id:'amarilla',hex:'#f2d545'},{id:'verde',hex:'#5fae5a'},{id:'azul',hex:'#4a8fd0'},{id:'violeta',hex:'#a06cc0'}];
const DOTS = [{id:'rojo',hex:'#d3352a'},{id:'naranja',hex:'#ee8f22'},{id:'amarillo',hex:'#f0cf35'},{id:'verde',hex:'#3f9a50'},{id:'azul',hex:'#3a76bd'},{id:'negro',hex:'#2a2522'}];
const DOTN = id => ({rojo:'roja',amarillo:'amarilla',negro:'negra'})[id] || id;
const stDate = d => { const [y,m,x] = String(d).split('-').map(Number); return `${x} ${['ENE','FEB','MAR','ABR','MAY','JUN','JUL','AGO','SEP','OCT','NOV','DIC'][m-1] || ''} ${y}`; };
const stampHTML = (x, i) => `<i class="stamp" data-mk="s${i}" style="--c:${by(INKST,x.c).hex};left:${((+x.x || .6)*100).toFixed(1)}%;top:${((+x.y || .66)*100).toFixed(1)}%;--sr:${+x.r || 0}deg">${esc(x.t)}${x.d ? `<small>${esc(stDate(x.d))}</small>` : ''}</i>`;
const RIBS = [{id:'rojo',hex:'#b3261e'},{id:'naranja',hex:'#d58a1f'},{id:'amarillo',hex:'#d9b62c'},{id:'verde',hex:'#3b7d46'},{id:'azul',hex:'#2f5fa8'},{id:'negro',hex:'#2a2522'}];
const XJ = {duda:'Duda', atencion:'Atención', idea:'Idea', favorito:'Favorito', mirar:'Para mirar', calavera:'Calavera'}, XH = {tilde:['Tilde','a'], cruz:['Cruz','a'], circulo:['Círculo','o']};
/* cada dibujo es una sola imagen guardada en el estilo: mil fichas con tilde usan la misma */
{ const st = (g, w=8) => `<g transform='translate(1 2.200)' fill='#000' stroke='#000' stroke-width='${w}' stroke-linejoin='round' opacity='.22'>${g.replace(/ fill='[^']*'/g,'')}</g><g stroke='#fff' stroke-width='${w}' stroke-linejoin='round'>${g.replace(/ fill='[^']*'/g," fill='#fff'")}</g>${g}`;
  const pen = (d, w=4.6) => `<g fill='none' stroke-linecap='round' stroke-linejoin='round'><path d='${d}' stroke='#c3281d' stroke-opacity='.82' stroke-width='${w}'/><path d='${d}' transform='translate(.9 -.7)' stroke='#e0584c' stroke-opacity='.55' stroke-width='${w*.45}' stroke-dasharray='3 1.300 6 1.700'/><path d='${d}' transform='translate(-.8 .9)' stroke='#8f140c' stroke-opacity='.28' stroke-width='${w*.35}' stroke-dasharray='5 2 2 1.500'/></g>`;
  const D = {
    'j-duda':[60,60,st("<circle cx='30' cy='30' r='20' fill='#3f78b8'/>") + "<circle cx='30' cy='30' r='16.500' fill='none' stroke='#fff' stroke-opacity='.4' stroke-width='1.200'/><path d='M23.800 25c0-8.500 12.800-8.300 12.800-1 0 5.200-6.300 5-6.500 10' fill='none' stroke='#fff' stroke-width='4.200' stroke-linecap='round'/><circle cx='30' cy='40.300' r='2.700' fill='#fff'/>"],
    'j-atencion':[60,60,st("<path d='M30 8L53 49H7Z' fill='#f0b92e'/>") + "<path d='M30 15L47 46H13Z' fill='none' stroke='#7a560a' stroke-opacity='.4' stroke-width='1.300'/><path d='M27.600 23h4.800l-1.300 13h-2.200Z' fill='#3a2a0c'/><circle cx='30' cy='40.600' r='2.400' fill='#3a2a0c'/>"],
    'j-idea':[60,60,st("<path d='M30 7a16.500 16.500 0 0 0-9 30.300c2 1.500 2.800 3 3 5.200h12c.2-2.200 1-3.700 3-5.200A16.500 16.500 0 0 0 30 7Z' fill='#f6d453'/><path d='M24 43h12v5l-3 5h-6l-3-5Z' fill='#8f8779'/>") + "<path d='M25 27l3 4 2-4 2 4 3-4M28 31v11M32 31v11' fill='none' stroke='#a36f0d' stroke-width='1.500'/><path d='M24 46.500h12M25 49.500h10' stroke='#5c564c' stroke-width='1.300'/><path d='M20 19c1.500-3.500 4-5 7-5.700' stroke='#fff' stroke-width='2.200' fill='none' stroke-linecap='round'/>"],
    'j-favorito':[60,60,st("<path d='M30 51C13 38 8 30 8 21.500 8 14 13.500 9.500 19 9.500c5 0 8.500 2.700 11 7 2.500-4.300 6-7 11-7 5.500 0 11 4.500 11 12C52 30 47 38 30 51Z' fill='#c92d24'/>") + "<path d='M14 21c.5-3.500 2.500-5.500 5.500-6' stroke='#fff' stroke-opacity='.7' stroke-width='2.600' fill='none' stroke-linecap='round'/>"],
    'j-mirar':[60,60,st("<path d='M5 30C13 18 21 14 30 14s17 4 25 16C47 42 39 46 30 46S13 42 5 30Z' fill='#f4efe2'/>") + "<path d='M5 30C13 18 21 14 30 14s17 4 25 16C47 42 39 46 30 46S13 42 5 30Z' fill='none' stroke='#2a2522' stroke-width='2.200'/><circle cx='30' cy='30' r='11' fill='#3e8a57'/><circle cx='30' cy='30' r='5.200' fill='#1b1512'/><circle cx='34' cy='26' r='2.600' fill='#fff'/>"],
    'j-calavera':[60,60,st("<path d='M30 7C17 7 9 15.500 9 27c0 7 3 11 8 13.500V49h26v-8.500C48 38 51 34 51 27 51 15.500 43 7 30 7Z' fill='#2a2320'/>", 7) + "<path d='M30 10.500C19 10.500 12.500 17.500 12.500 27c0 6 2.700 9.300 7.500 11.500V46h20v-7.500C44.800 36.300 47.500 33 47.500 27c0-9.500-6.500-16.500-17.500-16.500Z' fill='#efe7d6'/><circle cx='22.500' cy='27.500' r='5' fill='#8f1c14'/><circle cx='37.500' cy='27.500' r='5' fill='#8f1c14'/><path d='M30 32l-2.800 5h5.600Z' fill='#2a2320'/><path d='M25 41v5M30 41v5M35 41v5' stroke='#2a2320' stroke-width='1.600'/>"],
    'h-tilde':[60,54,pen('M9 33C14 37 18 43 21 50 27 33 38 17 54 7')], 'h-cruz':[60,60,pen('M11 11C24 22 37 36 49 51M50 9C38 23 24 38 10 50')], 'h-circulo':[220,58,pen('M150 9C95 1 22 4 10 24 2 42 60 53 120 51 185 49 217 36 209 21 200 6 130 2 78 10', 3), 1],
    'c-cafe':[120,120,"<g fill='none' stroke='#7a4a1c'><circle cx='60' cy='60' r='46' stroke-width='5' stroke-opacity='.17'/><circle cx='60.500' cy='59.500' r='48.500' stroke-width='1.700' stroke-opacity='.42' stroke-dasharray='120 14 80 7 60 24'/><circle cx='60' cy='60.500' r='43.500' stroke-width='1.300' stroke-opacity='.3' stroke-dasharray='70 20 110 9 40 50'/><path d='M96 90a47 47 0 0 1-32 17' stroke-width='7' stroke-opacity='.2' stroke-linecap='round'/></g><g fill='#7a4a1c' fill-opacity='.28'><circle cx='112' cy='101' r='3'/><circle cx='104' cy='110' r='1.600'/></g>"]};
  RIBS.forEach((x,i)=>{ D['b-' + x.id] = [26,62,`<path d='M4 1h22v58l-11-9-11 9Z' fill='#000' opacity='.28' transform='translate(-.6 1.500)'/><path d='M2 0h22v56l-11-9-11 9Z' fill='${x.hex}'/><path d='M2 0h22v7H2Z' fill='#000' opacity='.25'/><path d='M5 0v52M21 0v52' stroke='#fff' stroke-opacity='.32' stroke-dasharray='2.500 2'/><path d='M8 0h5v47l-5 4Z' fill='#fff' fill-opacity='.13'/><path d='M24 0v56l-1.500-1.200V0Z' fill='#000' opacity='.35'/>`]; });
  const el = document.createElement('style'), url = ([w, h, g, any]) => `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='${w*4}' height='${h*4}' viewBox='0 0 ${w} ${h}'${any ? " preserveAspectRatio='none'" : ''}>${g}</svg>`)}")`;
  el.textContent = ':root{' + Object.entries(D).map(([k, d])=>`--x-${k}:${url(d)}`).join(';') + '}' + Object.keys(D).map(k=>`.x-${k}{background-image:var(--x-${k})}`).join(''); document.head.append(el); }
const xOf = q => { const i = q.indexOf(':'), k = q.slice(0, i), v = q.slice(i+1); return k==='d' ? {k, v:today(), c:'roja'} : {k, v}; }, xSpr = v => `x-${v.k}-${v.v}`;
const xKnown = v => v?.k==='j' ? v.v in XJ || (typeof v.v==='string' && /^[a-z][\w-]{1,59}$/.test(v.v)) : v?.k==='h' ? v.v in XH : v?.k==='b' ? RIBS.some(x=>x.id===v.v) : v?.k==='l' || v?.k==='d' || v?.k==='c';
/* nombre y género, para los avisos y los menús */
const xNm = v => v.k==='j' ? [v.v in XJ ? 'Sticker ' + (v.v==='mirar' ? '' : 'de ') + XJ[v.v].toLowerCase() : stkOwn(v.v) ? `Sticker «${stkNm(v.v)}»` : STK.by.has(v.v) ? 'Sticker de ' + low1(stkNm(v.v)) : 'Sticker', 'o'] : v.k==='l' ? ['Letra ' + v.v, 'a'] : v.k==='h' ? XH[v.v] : v.k==='b' ? ['Señalador ' + v.v, 'o'] : v.k==='c' ? ['Mancha de café', 'a'] : ['Fecha', 'a'];
const ringAt = c => (c.mk?.x || []).findIndex(v=>v.k==='h' && v.v==='circulo'), hasRib = c => !!c.mk?.x?.some(v=>v.k==='b'), pcOf = (v, d) => ((Number.isFinite(+v) ? +v : d)*100).toFixed(1);
function xHTML(v, i){
  if (!xKnown(v) || (v.k==='h' && v.v==='circulo')) return ''; const at = `data-mk="x${i}" style="left:${pcOf(v.x, .8)}%;${v.k==='b' ? '' : `top:${pcOf(v.y, .7)}%;`}--sr:${+v.r || 0}deg`;
  if (v.k==='l') return `<i class="mx mx-l" ${at}">${esc(String(v.v).slice(0,2))}</i>`;
  if (v.k==='d') return `<i class="mx mx-d" ${at};--c:${by(INKST, v.c || 'roja').hex}"><em>ANOTADO</em><b>${esc(stDate(v.v))}</b></i>`;
  if (v.k==='j') stkWant(v.v);
  return `<i class="mx mx-${v.k}${v.k==='h' ? ' mx-' + v.v : ''} ${xSpr(v)}" ${at}"${v.k==='b' ? ' aria-hidden="true"' : ''}></i>`;
}
/* el círculo de lápiz abraza el título, tenga el largo que tenga */
const ttlHTML = (c, t) => { const h = lnText(t) || '&nbsp;', i = ringAt(c); return i < 0 ? h : `<span class="rnd"><span>${h}</span><i class="mx mx-o x-h-circulo" data-mk="x${i}" aria-hidden="true"></i></span>`; };
function marksHTML(c){
  const m = c.mk; if (!m) return ''; const s = m.s || [], p = m.p || [], x = (m.x || []).map(xHTML), rb = i => m.x[i].k==='b', xi = x.filter((h,i)=>h && !rb(i)).join('');
  return (s.length || p.length || xi ? `<div class="mks" aria-hidden="true">${xi}${s.map(stampHTML).join('')}${p.map((v,i)=>`<i class="dotm e-${by(DOTS,v).id}" data-mk="p${i}" style="--i:${i}"></i>`).join('')}</div>` : '')
    + (m.f || []).map((v,i)=>`<i class="flg" aria-hidden="true" data-mk="f${i}" style="--c:${by(FLAGS,v.c).hex};--i:${i}${v.y >= 0 ? `;--ft:${(v.y*100).toFixed(1)}%` : ''}">${esc(v.t||'')}</i>`).join('') + x.filter((h,i)=>rb(i)).join('');
}
const WL_RE = /\[\[([^\[\]\n]{1,60})\]\]/g;
const wikiOf = t => [...String(t||'').matchAll(WL_RE)].map(m=>m[1].trim()).filter(Boolean);
/* alias: otros nombres de una ficha (campo `alias`, opcional). Un enlace busca primero por número, después por título y al final por alias */
const AKA_MAX = 12, akaOf = c => Array.isArray(c.alias) ? c.alias : [];
function resolveLink(q){
  q = String(q||'').trim(); if (!q) return null;
  const nq = norm(q).replace(/^nro\.?\s*/,'');
  if (LKI?.b !== BOARD){ LKI = {b:BOARD, code:new Map(), ttl:new Map(), aka:new Map()};
    for (const c of S.cards.values()){ if (c.trash) continue; const k = c.code && norm(c.code), t = norm(titleOf(c)); if (k && !LKI.code.has(k)) LKI.code.set(k, c.id); if (!LKI.ttl.has(t)) LKI.ttl.set(t, c.id); for (const a of akaOf(c)){ const n = norm(a); if (!LKI.aka.has(n)) LKI.aka.set(n, c.id); } } }
  return S.cards.get(LKI.code.get(nq) ?? LKI.ttl.get(norm(q)) ?? LKI.aka.get(norm(q))) || null;
}
/* si no es una ficha, [[…]] puede ser una pila por su nombre, o un documento por su nombre (con o sin .pdf) */
let LKP = null; for (const M of [S.stacks, S.notes]) for (const k of ['set','delete','clear']){ const f = Map.prototype[k]; M[k] = function(...a){ LKP = null; return f.apply(this, a); }; }
const linkName = s => String(s || '').replace(/[\[\]\n]+/g, ' ').replace(/\.(pdf|mp3|m4a|wav|ogg)$/i, '').trim().slice(0, 60);
function linkPlaces(){
  if (LKP?.b===BOARD) return LKP; const m = new Map(), l = [], add = (k, o, t) => { t = linkName(t); const n = norm(t); if (!n || m.has(n)) return; const r = {k, o, t}; m.set(n, r); l.push(r); };
  piles().forEach(p=>add('s', p, p.name)); for (const n of S.notes.values()) if (n.file) add('n', n, mediaName(n)); return LKP = {b:BOARD, m, l};
}
const resolvePlace = q => linkPlaces().m.get(norm(linkName(q))) || null;
const citesOf = c => [...new Set(wikiOf(c.text).map(q=>resolveLink(q)?.id).filter(id=>id && id!==c.id))];
const citedBy = c => [...S.cards.values()].filter(o=>o.id!==c.id && !o.trash && wikiOf(o.text).some(q=>resolveLink(q)?.id===c.id));
const HLS = [{id:'amarillo',name:'Amarillo',hex:'#ffe24a'},{id:'verde',name:'Verde',hex:'#8ee26b'},{id:'rosa',name:'Rosa',hex:'#ff8fc0'},{id:'celeste',name:'Celeste',hex:'#6fd3f2'},{id:'naranja',name:'Naranja',hex:'#ffad4a'}];
function withMarks(b, marks){
  if (!marks?.length) return b;
  const ev = []; marks.forEach((m,mi)=>{ if (m.e > m.s && m.s < b.length){ ev.push([m.s, 1, m.c, mi]); ev.push([Math.min(m.e, b.length), 0, m.c, mi]); } });
  ev.sort((x,y)=>x[0]-y[0] || x[1]-y[1]);
  let out = '', i = 0; for (const [at, open, c, mi] of ev){ out += b.slice(i, at) + (open ? '\uE000' + HLS.findIndex(h=>h.id===c) + '\uE003' + mi + '\uE002' : '\uE001'); i = at; }
  return out + b.slice(i);
}
const fmtMarks = (h, marks) => h.replace(/\uE000(-?\d+)\uE003(\d+)\uE002/g, (m,i,mi)=>{ const n = marks?.[+mi]?.n?.trim(); return `<mark class="hl${n ? ' noted' : ''}" style="--hl:${(HLS[+i]||HLS[0]).hex}"${n ? ` data-note="${esc(n)}"` : ''}>`; }).replace(/\uE001/g, '</mark>');
/* direcciones web dentro de un texto: dónde empiezan, dónde terminan y adónde van.
   El texto puede traer marcas de resaltado (\uE000…\uE003…\uE002 abre, \uE001 cierra): se saltean para armar la dirección */
const MK_RE = /\uE000-?\d+\uE003\d+\uE002|\uE001/g;
function urlsIn(t){
  const out = []; if (!/:\/\/|www\./i.test(t)) return out;
  for (const m of t.matchAll(/(?:https?:\/\/|www\.)[^\s<>"«»“”]+/gi)){
    if (m.index && /[\p{L}\p{N}_@.\/]/u.test(t[m.index-1])) continue;
    let u = m[0];
    for (;;){ const l = u.at(-1); if (/[.,;:!?'’…\]}*\uE001]/.test(l) || (l===')' && (u.match(/\(/g)||[]).length < (u.match(/\)/g)||[]).length)) u = u.slice(0, -1); else break; }
    let href; try{ href = new URL((/^www/i.test(u) ? 'https://' : '') + u.replace(MK_RE, '')); }catch(e){ continue; }
    if (/^https?:$/.test(href.protocol) && /.\../.test(href.hostname)) out.push({s:m.index, e:m.index + u.length, href:href.href});
  }
  return out;
}
/* arma el HTML: lo que es dirección va con link(texto, adónde) y el resto con fmt */
function withUrls(t, fmt, link){
  t = String(t ?? ''); const us = urlsIn(t); if (!us.length) return fmt(t); let out = '', i = 0;
  for (const u of us){ out += fmt(t.slice(i, u.s)); let j = u.s; for (const m of [...t.slice(u.s, u.e).matchAll(MK_RE), null]){ const at = m ? u.s + m.index : u.e; if (at > j) out += link(esc(t.slice(j, at)), u.href); if (m){ out += m[0]; j = at + m[0].length; } } i = u.e; }
  return out + fmt(t.slice(i));
}
const urlA = (x, href) => `<a class="ul" href="${esc(href)}" target="_blank" rel="noopener noreferrer" draggable="false" tabindex="-1">${x}</a>`;
const lnText = t => withUrls(t, esc, urlA);
function goUrl(href){ const a = document.createElement('a'); a.href = href; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.hidden = true; document.body.appendChild(a); a.click(); a.remove(); }
const fmtText = t => withUrls(t, fmtPlain, urlA);
const fmtPlain = t => esc(t).replace(TAG_RE, '$1<b class="tag">$2</b>')
  .replace(/\[\[([^\[\]\n]{1,60})\]\]/g, (m, q) => { const r = q.replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&#39;/g,"'"), w = resolveLink(r) ? null : resolvePlace(r); return `<a class="wl${w ? w.k==='s' ? ' wp' : ' wd' : resolveLink(r) ? '' : ' broken'}" data-wl="${q}">${q}</a>`; });
function cardHTML(c){
  const [t,b] = split(c.text), n = len(c.text);
  return `<article class="${cardClass(c)}" tabindex="0" role="button" draggable="true" data-id="${esc(c.id)}" aria-label="Abrir ficha ${esc(t)}" style="${cardStyle(c)}">${c.pinned ? '<i class="cpin" aria-hidden="true"></i>' : ''}
    <div class="face"><div class="ttl">${ttlHTML(c, t)}</div><div class="txt">${fmtMarks(fmtText(withMarks(b, c.marks)), c.marks)}</div>
    <div class="foot"><span>${isArch(c) && !fview() ? 'En ' + esc(fileName(c.file)) : archOf(stackOf(c)) ? 'En ' + esc(fileName(archOf(stackOf(c)))) : c.src ? esc(srcName(c.src)) : fmtDate(c.created)}</span><span class="fcode">${esc(codeLabel(c))}</span></div></div>${marksHTML(c)}</article>`;
}
/* un sobre es una pila con `env`: guarda lo mismo y se ve distinto. Abierto o cerrado es de cada equipo (P.envo) */
const envOpen = id => !XV && !!P.envo?.[id]; let envNew = null;
function envHTML(st, board){
  const cs = cardsIn(st.id), subs = subPiles(st.id), on = board===true && envOpen(st.id), n = cs.length + subs.length;
  const cnt = [cs.length || !subs.length ? `${cs.length} ${cs.length===1?'ficha':'fichas'}` : '', subs.length ? `${subs.length} ${subs.length===1?'pila':'pilas'}` : ''].filter(Boolean).join(' · ');
  const pk = on ? cs.slice(0,3).map((c,i)=>{ const [t,b] = split(c.text); return `<span class="pk k${i}" data-pk="${esc(c.id)}" style="${cardStyle(c)}" title="Tocala para abrirla o arrastrala para sacarla"><b>${esc(t) || '&nbsp;'}</b>${esc(b.slice(0,60))}</span>`; }).reverse().join('') : '';
  return `<a class="pile sob${on ? ' open' : ''}${on && envNew===st.id ? ' just' : ''}" href="#${esc(st.id)}" data-pile="${esc(st.id)}" aria-label="Sobre ${esc(st.name)}, ${cnt}"><div class="env">${on
    ? `<svg class="ebk" viewBox="0 0 230 222" aria-hidden="true"><path class="eflap" d="M0 85L115 1 230 85z" fill="#b8935b" stroke="#8a6a3a88"/><rect y="84" width="230" height="138" rx="2" fill="#9c7b49"/></svg>${pk || (n ? '' : '<span class="evac">Vacío</span>')}<svg class="efr" viewBox="0 0 230 138" aria-hidden="true"><path d="M0 0L115 74 230 0V136a2 2 0 0 1-2 2H2a2 2 0 0 1-2-2z" fill="#d2af76"/><path d="M0 138L90 58M230 138L140 58" stroke="#8a6a3a66" stroke-width="1.200"/></svg>`
    : `<svg class="efr shut" viewBox="0 0 230 138" preserveAspectRatio="none" aria-hidden="true"><path d="M0 138L90 65M230 138L140 65" stroke="#8a6a3a66" stroke-width="1.200"/><path d="M0 1L115 86 230 1z" fill="#dfc28e" stroke="#8a6a3a88"/></svg><i class="lacre"></i>`}
    <span class="enm">${esc(st.name)}</span><span class="ect">${cnt}</span></div></a>`;
}
function envToggle(id){ const m = {...(P.envo||{})}, on = !m[id]; if (on) m[id] = 1; else delete m[id]; P.envo = m; savePrefs(); envNew = on ? id : null; sfx('paper'); render(); envNew = null; }
/* tocar un sobre: cerrado, se abre; abierto, la ficha que asoma se abre, la solapa lo cierra y el resto entra */
function envTap(id, t){ if (!envOpen(id) || t?.closest?.('.eflap')) return envToggle(id); const k = t?.closest?.('.pk'); if (k) open(k.dataset.pk); else location.hash = id; }
function pileHTML(st, board){
  if (st.env && (XV || !$('lx'))) return envHTML(st, board);
  const cs = cardsIn(st.id), top = cs[0], subs = subPiles(st.id), all = cs.length + subs.length;
  const LAY = [{x:'7px',y:'9px',r:'2.2deg'},{x:'-5px',y:'6px',r:'-2.6deg'},{x:'3px',y:'4px',r:'1deg'}];
  const n = all ? Math.min(3, Math.max(2, all - 1)) : 0;
  const under = LAY.slice(0, n).map((l,i)=>{ const c = cs[i+1] || cs[0]; return `<span class="under" style="--paper:${by(PAPERS,c?.paper).hex};--x:${l.x};--y:${l.y};--r:${l.r}"></span>`; }).join('');
  const sty = top ? cardStyle(top) : '';
  const sn = top ? split(top.text) : ['',''];
  return `<a class="pile${st.env ? ' sob' : ''}" href="#${esc(st.id)}" data-pile="${esc(st.id)}" aria-label="${st.env ? 'Sobre' : 'Pila'} ${esc(st.name)}">${under}
    <div class="card r-rayada" style="${sty};--ff:'Special Elite';--s:1;--k:1">
      <div class="face"><div class="ttl">${esc(st.name)}</div>${st.desc?.trim() ? `<div class="txt pdesc">${fmtText(st.desc.trim())}</div>` : `<div class="txt" style="opacity:.6">${top ? fmtPlain(sn[0] + (sn[1] ? ' — ' + sn[1].slice(0,160) : '')) : subs.length ? esc(subs.map(p=>p.name).join(' · ')) : 'Vacía'}</div>`}
      <div class="foot"><span>${cs.length || !subs.length ? `${cs.length} ${cs.length===1?'ficha':'fichas'}` : ''}${cs.length && subs.length ? ' · ' : ''}${subs.length ? `${subs.length} ${subs.length===1?'pila':'pilas'}` : ''}</span></div></div></div></a>`;
}

/* el camino hasta la pila abierta: cada tramo se toca para volver y recibe lo que le sueltes encima */
function crumbs(v){
  const way = pathOf(v), i = way.findLastIndex(id=>isArch(S.stacks.get(id))), anc = way.slice(Math.max(0, i), -1), hid = anc.length - (innerWidth < 700 ? 1 : 3), sep = '<span class="crumb csep">›</span>';
  const f = i >= 0 && S.stacks.get(way[i]).file, link = id => `<a class="crumb cway" href="#${esc(id)}" data-pile="${esc(id)}" title="${esc(stackName(id))}">${esc(stackName(id))}</a>${sep}`;
  return (f ? `<a class="crumb croot" href="#${esc(f)}">${esc(fileName(f))}</a>` : `<a class="crumb croot" href="#" data-pile="${INBOX}">${esc(boardName(BOARD))}</a>`) + sep
    + (hid > 0 ? `<button class="crumb cmore" id="cMore" title="Ver el camino completo" aria-label="Ver el camino completo" data-ids="${esc(anc.slice(0, hid).join(' '))}">…</button>${sep}` : '') + anc.slice(Math.max(0, hid)).map(link).join('');
}

function navHTML(here){
  return `<span class="tabs"><a class="tab btab${here==='board'?' on':''}" href="#" title="Tocá de nuevo para cambiar de tablero"><span class="bname">${esc(boardName(BOARD))}</span><svg class="bcaret" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 4.5l3 3 3-3"/></svg></a></span>`;
}
function fileSel(cur, id){
  return `<select id="${id}" class="lnksel" aria-label="Guardar en fichero"><option value="">${cur ? 'Sacar del fichero' : 'Guardar en fichero…'}</option>${files().map(f=>`<option value="${esc(f.id)}" ${f.id===cur?'selected':''}>${esc(f.name)}</option>`).join('')}<option value="__new">+ Nuevo fichero…</option></select>`;
}
function binHTML(){
  const n = S.trash.size;
  return `<a class="bin real${n ? '' : ' empty'}" href="#papelera" aria-label="Papelera, ${n} ${n===1?'cosa':'cosas'}">
    <img class="binimg" src="img/papelera.webp" alt="" draggable="false">
    <span class="binlbl">Papelera${n ? ` <small>${n}</small>` : ''}</span></a>`;
}
/* cuánto hay en un fichero: el número va en una etiqueta colgada de la manija, el detalle al pasar el mouse */
function fileSum(id){ const i = inFile(id), n = i.cards.length + i.piles.reduce((a, p)=>a + cardsDeep(p.id).length, 0), r = rollsIn(id).length; return {n, t:[plur(n, 'ficha', 'fichas'), i.piles.length ? plur(i.piles.length, 'pila', 'pilas') : '', r ? plur(r, 'pizarra', 'pizarras') : ''].filter(Boolean).join(' · ')}; }
const tagN = n => n ? `<u class="cuelga" aria-hidden="true">${nf(n)}</u>` : '';
function drawerHTML(f){
  const m = fileSum(f.id);
  return `<a class="drawer real m-${esc(f.mat||'roble')}" href="#${esc(f.id)}" data-file="${esc(f.id)}" aria-label="Fichero ${esc(f.name)}, ${m.t}" title="${esc(f.name)}: ${m.t}">
    <span class="box"><img class="dimg" src="img/fichero.webp" alt="" draggable="false"><span class="dlabel" style="--n:${Math.max(5,[...(f.name||'')].length)}"><b>${esc(f.name)}</b></span>${tagN(m.n)}</span></a>`;
}
function nameTaken(kind, name, except, up){
  const n = norm(String(name).trim()); if (!n) return false;
  if (kind==='s' && (n==='tablero' || n==='bandeja')) return true;
  if (kind==='s'){ up ??= except ? upOf(except) : baseScope(); if (S.files.has(up)) up = INBOX; }
  return [...mapOf(kind).values()].some(o=>o.id!==except && (kind!=='s' || upOf(o.id)===up) && norm(o.name||'').trim()===n);
}
function newFile(name){ const f = {id:'f-' + Date.now().toString(36) + Math.random().toString(36).slice(2,6), name:String(name).trim().slice(0,40) || 'Fichero', mat:MATS[files().length % MATS.length].id, created:Date.now(), updated:Date.now()}; put('f', f); return f.id; }
function askFileName(){ return new Promise(res=>{
  const d = document.createElement('div'); d.className = 'fdialog';
  d.innerHTML = `<form><label>Nombre del fichero<input id="nfName" maxlength="40" autocomplete="off" placeholder="Silmarillion"></label><div><button type="button" class="btn" data-x>Cancelar</button><button class="btn main">Crear</button></div></form>`;
  document.body.appendChild(d); const i = d.querySelector('input'); i.focus();
  const done = v => { d.remove(); res(v); };
  d.querySelector('form').onsubmit = e => { e.preventDefault(); const v = i.value.trim();
    if (v && nameTaken('f', v)){ i.setCustomValidity('Ya hay un fichero con ese nombre'); i.reportValidity(); return; }
    done(v || null); };
  i.oninput = () => i.setCustomValidity('');
  d.querySelector('[data-x]').onclick = () => done(null);
  d.onkeydown = e => { if (e.key==='Escape'){ e.stopPropagation(); done(null); } };
}); }
async function chooseFile(val){ if (val!=='__new') return val; const n = await askFileName(); return n ? newFile(n) : null; }
/* tamaños de la vista de tarjetas (P.tam, de cada equipo). Los íconos llevan lo mínimo: ni texto ni ajuste de letra */
const tam = () => P.tam >= 0 && P.tam <= 3 ? P.tam|0 : 2;
function icoCard(c){
  const t = split(c.text)[0], n = esc(t) || 'Sin título';
  return `<article class="card ico r-${by(RULES,c.rule).id}${isDevil(c.text) ? ' diab' : ''}${c.pinned ? ' pinned' : ''}" tabindex="0" role="button" draggable="true" data-id="${esc(c.id)}" aria-label="Abrir ficha ${n}" style="--paper:${by(PAPERS,c.paper).hex}"><span class="ip">${c.pinned ? '<i class="cpin" aria-hidden="true"></i>' : ''}${marksHTML(c)}</span><b>${n}</b></article>`;
}
function icoPile(st){
  const cs = cardsIn(st.id), n = cs.length + subPiles(st.id).length, h = i => by(PAPERS, (cs[i] || cs[0])?.paper).hex;
  return `<a class="pile ico${st.env ? ' sb' : ''}${n ? '' : ' vac'}" href="#${esc(st.id)}" data-pile="${esc(st.id)}" aria-label="${st.env ? 'Sobre' : 'Pila'} ${esc(st.name)}, ${n}" style="--paper:${h(0)};--p1:${h(1)};--p2:${h(2)}"><span class="ip">${st.env ? '<svg viewBox="0 0 230 138" preserveAspectRatio="none" aria-hidden="true"><path d="M0 138L90 65M230 138L140 65" stroke="#8a6a3a66" stroke-width="2"/><path d="M0 1L115 86 230 1z" fill="#dfc28e" stroke="#8a6a3a88" stroke-width="2"/></svg><i class="lacre"></i>' : ''}<u>${n || ''}</u></span><b>${esc(st.name)}</b></a>`;
}
/* lo que todavía no existe se muestra en blanco y escrito a mano: un taco con lápiz, una fichita, un cajón sin pintar */
const LAPIZ = '<svg class="lpz" viewBox="0 0 120 44" aria-hidden="true"><g transform="rotate(-14 60 22)"><path d="M14 22h90q3 1 3 4t-3 3H16z" fill="#0004"/><path d="M14 18h84v8H14z" fill="#d9a22b"/><path d="M14 18h84v2.700H14z" fill="#f0c45a"/><path d="M14 23.500h84v2.500H14z" fill="#b07d16"/><path d="M14 18L2 22l12 4z" fill="#ecd2a4"/><path d="M6 20.700L2 22l4 1.300z" fill="#333"/><path d="M98 18h6v8h-6z" fill="#b9bcc0"/><path d="M104 18h6q3 0 3 4t-3 4h-6z" fill="#d9796f"/></g></svg>';
const TRAER_IC = '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 13v7h18v-7M12 3v11M8 10.500l4 4 4-4"/></svg>', PILA_IC = '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 4h13v9M5 8h13v9M2 12h13v8H2z"/></svg>';
function slotHTML(t){
  const bs = `<button id="newPile" title="Crear una pila para agrupar fichas">${PILA_IC}<span>Nueva pila</span></button>`, tr = `<button data-bring title="Traer acá una ficha o una pila de otro lugar (R)">${TRAER_IC}<span>Traer</span></button>`;
  if (t===0) return `<div class="slot">${[['id="newCardSlot"', LAPIZ, 'Nueva ficha', 'tk'], ['id="newPile" title="Crear una pila para agrupar fichas"', PILA_IC, 'Nueva pila', 'tk'], ['data-bring title="Traer acá una ficha o una pila de otro lugar (R)"', TRAER_IC, 'Traer', '']].map(([a, i, n, k])=>`<button class="ico nva" ${a}><span class="ip bl ${k}">${i}</span><b>${n}</b></button>`).join('')}</div>`;
  return `<div class="slot taco"><i></i><i></i><button class="tnew" id="newCardSlot"><b>Nueva ficha</b>${LAPIZ}</button><div class="tpie">${tr}${bs}</div></div>`;
}
function emptyHTML(kind){
  const T = {
    clean:['Tablero despejado','Todo está guardado en los ficheros.\nBuscá con la lupa o abrí un fichero.'],
    file:['Fichero vacío','Guardá fichas o pilas acá desde el dorso de una ficha o desde la pila.'],
    board:['Tablero vacío','Una ficha, una idea. Hasta 666 caracteres.\nEscribí #etiquetas para encontrarlas después.'],
    pile:['Pila vacía','Escribí una ficha nueva acá, armá otra pila adentro o arrastrá fichas desde el tablero.'],
    search:['Sin resultados','Ninguna ficha coincide con la búsqueda.']}[kind];
  if (kind==='tags') return `<div class="empty small"><p class="etitle">Todavía no hay etiquetas</p><p class="ekeys">Escribí #algo en cualquier ficha y aparece acá.</p></div>`;
  if (kind==='bin') return `<div class="empty small"><p class="etitle">La papelera está vacía</p><p class="ekeys">Lo que tires queda acá ${TRASH_DAYS} días antes de borrarse.</p></div>`;
  const btns = kind==='file' ? `<a class="ebtn" href="#ficheros">Ver ficheros</a>` : kind==='search'
    ? `<button class="ebtn main" data-e="clear">Limpiar búsqueda</button>`
    : `<button class="ebtn main" data-e="new"><svg class="i" viewBox="0 0 24 24" style="stroke-width:2.2"><path d="M12 5v14M5 12h14"/></svg>Nueva ficha</button>`
      + (kind==='board' ? `<button class="ebtn" data-e="pile">Nueva pila</button>${allOf(S.cards).length ? '' : '<button class="ebtn" data-e="demo">Ver un ejemplo</button>'}` : kind==='pile' ? '<button class="ebtn" data-e="pile">Nueva pila</button><button class="ebtn" data-bring>Traer una ficha</button>' : kind==='clean' ? `<a class="ebtn" href="#ficheros">Ver ficheros</a>` : '');
  const keys = kind==='search' ? '' : `<p class="ekeys"><kbd>N</kbd> nueva ficha · <kbd>/</kbd> buscar</p>`;
  return `<div class="empty${kind==='board'||kind==='clean'?'':' small'}"><div class="ecard" aria-hidden="true"><span class="under"></span><span class="under"></span>
    <div class="card r-rayada" style="--ff:'Courier Prime'"><div class="face"><div class="ttl">${T[0]}</div><div class="txt">${esc(T[1])}</div></div></div></div>
    <div class="acts">${btns}</div>${keys}</div>`;
}
function render(){
  if (ALB.el) albSync();
  if (BD || TMV || DRAW || MD || document.activeElement?.isContentEditable || document.activeElement?.closest?.('.tmenu') || ['pname','npName','fname'].includes(document.activeElement?.id)){ pendingRender = true; return; }
  pendingRender = false; if ($('idea') && !iniOn()) idSave(); navStep(); const idea = $('idea'), idf = idea?.contains(document.activeElement) ? document.activeElement : null, ids = idf && [idf.selectionStart, idf.selectionEnd];
  const dqOn = document.activeElement?.id==='drawQ', dqTop = $('drawL')?.scrollTop || 0;
  const sq = qIn(), q = sq ? '' : $('q').value.trim(), v = view(), desk = $('desk'), fl = lxFiltered(); if (P.view!=='list') LX.adj = LX.cl = null;
  const all = new Set(); for (const c of S.cards.values()) tagsOf(c.text).forEach(t=>all.add(t));
  $('tags').innerHTML = [...all].sort().map(t=>`<option value="${esc(t)}">`).join('');
  $('vGrid').setAttribute('aria-pressed', P.view==='grid' && !iniOn()); $('vList').setAttribute('aria-pressed', P.view==='list' && !iniOn()); $('vFree').setAttribute('aria-pressed', P.view==='free' && !iniOn()); $('vMap').setAttribute('aria-pressed', P.view==='map' && !iniOn());
  const T = tam(), gcls = 'grid tam' + T, gcard = T===0 ? icoCard : cardHTML, gpile = T===0 ? icoPile : pileHTML, LV = P.view==='list';
  let cs;
  /* tarjetas: con un filtro puesto se ve todo junto, también lo de las pilas, igual que en el índice */
  const flat = !q && !!lxP().flat, grid = (ps, sc, em) => { if (fl || flat){ cs = (sc ? cardsDeep(sc) : cs).filter(lxPass); ps = []; } cs = lxSort([...cs], !!q); const n = cs.length + ps.length;
    return (n || fl ? fbar(true) : '') + `<div class="${gcls}">${n ? ps.map(p=>gpile(p)).join('') + cs.map(c=>gcard(c)).join('') + (fl || q ? '' : slotHTML(T)) : fl ? '' : em}</div>` + (fl && !n ? `<div class="fnone">Ninguna ficha con ${lxNf() > 1 ? 'esos filtros' : 'ese filtro'}.<br><button class="fch" data-f="0">Ver todas</button></div>` : ''); };
  const fv = fview();
  $('mid').classList.toggle('pv', !q && (!!v || (!!fv && fv!=='ALL' && fv!=='HOME')));
  document.body.classList.toggle('binview', fv==='TRASH'); document.body.classList.toggle('inicio', !q && fv==='HOME');
  if (!q && fv){
    if (fv==='ALL'){
      cs = [];
      $('mid').innerHTML = navHTML('files');
      desk.innerHTML = `<div class="drawers">${files().map(drawerHTML).join('')}<button class="drawer real newdrawer" id="newDrawer" aria-label="Nuevo fichero"><span class="box"><img class="dimg" src="img/fichero.webp" alt="" draggable="false"><span class="dlabel" style="--n:8"><b>Nuevo…</b></span></span></button>${binHTML()}</div>`;
    } else if (fv==='HOME'){
      cs = []; $('mid').innerHTML = navHTML(''); desk.innerHTML = iniHTML(); if (idea){ $('idea').replaceWith(idea); if (idf){ idf.focus({preventScroll:true}); idf.setSelectionRange(...ids); } }
    } else if (fv==='TAGS'){
      cs = [];
      const m = new Map(); [...S.cards.values()].forEach(c=>new Set(tagsOf(c.text)).forEach(t=>m.set(t,(m.get(t)||0)+1)));
      const ts = [...m.entries()].sort((a,b)=>b[1]-a[1] || a[0].localeCompare(b[0]));
      $('mid').innerHTML = `<a class="crumb" href="#">Tablero</a><span class="crumb">›</span><span class="here">Etiquetas</span><span class="acts"><span class="lnk" style="pointer-events:none;opacity:.7">${ts.length} ${ts.length===1?'etiqueta':'etiquetas'}</span></span>`;
      desk.innerHTML = ts.length ? `<div class="tagbook"><div class="tbhead"><span>Etiqueta</span><span>Fichas</span><span></span></div>${ts.map(([t,n])=>`<div class="tbrow" data-tg="${esc(t)}">
          <span class="tbname"><b class="tag">${esc(t)}</b><input class="tbin" value="${esc(t.slice(1))}" aria-label="Renombrar ${esc(t)}" maxlength="40" hidden></span>
          <span class="tbn">${n}</span>
          <span class="tbacts"><button class="lnk" data-tview>Ver</button><button class="lnk" data-tren>Renombrar</button><button class="lnk warn" data-tdel>Quitar</button></span></div>`).join('')}</div>`
        : `<div class="grid bare">${emptyHTML('tags')}</div>`;
    } else if (fv==='TRASH'){
      cs = [];
      const xs = [...S.trash.values()].sort((a,b)=>b.trashed-a.trashed);
      $('mid').innerHTML = `<a class="crumb" href="#ficheros">Ficheros</a><span class="crumb">›</span><span class="here">Papelera</span><span class="acts">${xs.length?'<button class="lnk" id="emptyBin">Vaciar papelera</button>':''}</span>`;
      desk.innerHTML = xs.length ? `<p class="binnote">Todo se borra solo a los ${TRASH_DAYS} días.</p><div class="grid trashed">${xs.map(x=>{ const left = Math.max(1, Math.ceil(TRASH_DAYS - (Date.now()-x.trashed)/864e5));
          return `<div class="tcard" data-x="${esc(x.id)}">${x.tk && x.o ? trObj(x) : cardHTML(x).replace(' draggable="true"','').replace('role="button"','').replace('tabindex="0"','tabindex="-1"')}<div class="tacts"><span class="tgroove"><button class="tb" data-restore="${esc(x.id)}" title="Devolver a su lugar"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/></svg>Recuperar</button><button class="tb kill" data-kill="${esc(x.id)}" title="Borrar para siempre" aria-label="Borrar para siempre"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6.500 7l1 13h9l1-13M10 11v5M14 11v5"/></svg>Borrar</button></span><small class="tleft${left<2?' ya':''}" title="Se borra ${left<2?'en menos de un día':`en ${left} días`}">${left<2?'último día':`quedan ${left} días`}</small></div></div>`; }).join('')}</div>`
        : `<div class="grid bare">${emptyHTML('bin')}</div>`;
    } else {
      const f = S.files.get(fv), inn = inFile(fv); cs = inn.cards;
      $('mid').innerHTML = `<a class="crumb" href="#ficheros">Ficheros</a><span class="crumb">›</span>
        <input id="fname" value="${esc(f.name)}" size="${Math.max(3, f.name.length + 1)}" aria-label="Nombre del fichero" maxlength="40"><span class="acts">
        <select id="fmat" class="lnksel" aria-label="Material">${MATS.map(m=>`<option value="${m.id}" ${m.id===(f.mat||'roble')?'selected':''}>${m.name}</option>`).join('')}</select>
        <button class="lnk" id="delFile">Borrar fichero</button></span>`;
      const ro = rollsIn(fv), wi = outOf().get(fv) || [], none = !cs.length && !inn.piles.length && !ro.length && !wi.length, sh = P.view==='free' && onSheet(); if (P.view==='map') cs = lxP().mfl===false ? cs : cardsDeep(fv); else if (sh) cs = sheetCards();
      if (LV) lxRender({f:fv, cards:()=>inFile(fv).cards}); else desk.innerHTML = P.view==='map' ? mapHTML(cs) : sh ? boardHTML([], true) : P.view==='free' ? boardHTML([...inn.piles.map(p=>['s',p]), ...cs.map(c=>['c',c])], none) : (ro.length && !fl ? `<div class="rollos">${ro.map(rollHTML).join('')}</div>` : '') + grid(inn.piles, fv, none ? emptyHTML('file') : '') + (wi.length && !fl ? `<div class="afuera"><h5>Afuera del cajón</h5>${wi.map(wfCard).join('')}</div>` : '');
    }
  } else if (q){
    cs = search(q);
    const fs = searchAll(q), nr = cs.length + fs.length;
    $('mid').innerHTML = `<span class="here">${nr} ${nr===1?'resultado':'resultados'}</span><button class="lnk" id="clearQ">Limpiar</button>`;
    if (LV && nr) lxRender({q, found:fs, cards:()=>search(q)}); else desk.innerHTML = grid([], '', fs.length ? '' : emptyHTML('search')) + foundHTML(fs) + farHTML(q);
  } else if (v){
    cs = cardsIn(v).filter(c=>!isArch(c));
    const bp = subPiles(v);
    $('mid').innerHTML = `${crumbs(v)}
      <input id="pname" value="${esc(stackName(v))}" size="${Math.max(3, stackName(v).length + 1)}" aria-label="Nombre de la pila" maxlength="40"><span class="acts">
      ${cs.length?'<button class="lnk" id="flip">Hojear</button>':''}${cs.length>1?'<button class="lnk" id="shuf" title="Una ficha al azar (B)">Barajar</button>':''}${fileSel(S.stacks.get(v)?.file, 'pileFile')}<button class="lnk" id="descPile" title="Texto que se ve en la ficha de arriba de la pila">Descripción</button>${S.stacks.get(v)?.roll ? '<button class="lnk" id="unrollB">Desenrollar</button>' : ''}<button class="lnk" id="delPile">Borrar pila</button></span>`;
    const none = !cs.length && !bp.length, sh = P.view==='free' && onSheet(); if (P.view==='map') cs = lxP().mfl===false ? cs : cardsDeep(v); else if (sh) cs = sheetCards();
    if (LV && !none) lxRender({v, cards:()=>cardsIn(v).filter(c=>!isArch(c))}); else desk.innerHTML = P.view==='map' ? mapHTML(cs) : sh ? boardHTML([], true) : P.view==='free' ? boardHTML([...bp.map(p=>['s',p]), ...cs.map(c=>['c',c])], none) : grid(bp, v, emptyHTML('pile'));
  } else {
    cs = cardsIn(INBOX).filter(c=>!isArch(c));
    const bp = subPiles(INBOX);
    $('mid').innerHTML = navHTML('board');
    const none = !cs.length && !bp.length;
    const sh = P.view==='free' && onSheet();
    if (P.view==='map') cs = lxP().mfl===false ? cs : [...S.cards.values()].sort(byOrd); else if (sh) cs = sheetCards();
    if (LV && !none) lxRender({cards:()=>cardsIn(INBOX).filter(c=>!isArch(c))}); else desk.innerHTML = P.view==='map' ? mapHTML(cs) : sh ? boardHTML([], true) : P.view==='free' ? boardHTML([...bp.map(p=>['s',p]), ...cs.map(c=>['c',c])], none) : grid(bp, INBOX, emptyHTML(S.cards.size ? 'clean' : 'board')).replace(none && !fl ? '<div class="grid ' : '\0', '<div class="grid bare ');
  }
  paintMid(); $('ficN').textContent = files().length || ''; $('ficBtn').classList.toggle('on', !q && (fv==='ALL' || fv==='TRASH' || S.files.has(fv) || !!(v && archOf(v))));
  if (fl && ($('board') || $('lmap'))) cs = cs.filter(lxPass);
  if ($('board') && (fl || boardEls().length)) desk.insertAdjacentHTML('beforeend', fbar());
  boardFlat();
  if (!$('lx')){ shown = cs.map(c=>c.id); if (!mapDocks()) lxUndock(); }
  const vk = location.hash + '|' + P.view + '|' + bscope();
  if (vk !== render.vk && !matchMedia('(prefers-reduced-motion: reduce)').matches){
    desk.querySelectorAll('.grid > *, .drawers > *, .board > .bi, .board > .sticky, .board > .carton').forEach((el,i)=>{ if (i < 40){ el.style.setProperty('--i', i); el.classList.add('deal'); el.addEventListener('animationend', ()=>el.classList.remove('deal'), {once:true}); } });
    $('board')?.classList.add('arrive'); setTimeout(()=>$('board')?.classList.remove('arrive'), 600);
  }
  render.vk = vk;
  if ($('drawL')){ $('drawL').scrollTop = dqTop; if (dqOn){ const i = $('drawQ'); i.focus({preventScroll:true}); i.setSelectionRange(i.value.length, i.value.length); } }
  desk.querySelectorAll('.sticky.pdf').forEach(el=>{ const o = S.notes.get(el.dataset.n); if (!o?.file) return; if (THUMBS.get(o.file.id)) paintPdfThumb(el, o); else pdfThumb(o); });
  const lx = !!$('lx'), w = lx ? 0 : cs.reduce((a,c)=>a+words(c.text),0), ch = lx ? 0 : cs.reduce((a,c)=>a+len(c.text),0);
  paintFilter();
  if (!$('lx')) $('stat').innerHTML = `${nf(cs.length)} ${cs.length===1?'ficha':'fichas'}<span class="stx"> · ${nf(w)} palabras · ${nf(ch)} caracteres</span>`;
  document.body.classList.toggle('freeview', !!$('board') || !!$('lmap')); document.body.classList.toggle('lxview', !!$('lx')); tamPaint(); gPaint(); mapReady();
  qFind(); boardDim(); if ($('board')){ sizeBoard(); const pk = bscope(), pp = PAN[pk]; if (pp){ $('bwrap').scrollLeft = pp.l; $('bwrap').scrollTop = pp.t; } }
  markLocks(); drawLines(); requestAnimationFrame(()=>{ fitAll(); drawThreads(); drawMini(); qPaint(); });
  navPaint(); DO.rv = null; if (cur) whereSoon(); iniReady(); faltSoon(); $('btools').hidden = !$('board'); if (!$('board')){ setLasso(false); trayPop(null); } TRACE = null; paintPick();
}

/* tamaño de letra que se ajusta a la cantidad de texto */
function fit(face, hi=2.2, lo=.5){
  const t = face.querySelector('textarea.txt') || face.querySelector('.txt'); if (!t) return; if (t.id==='ta' && cur && ringAt(cur) >= 0) requestAnimationFrame(edRing);
  const ok = () => t.scrollHeight <= t.clientHeight + 1;
  face.style.setProperty('--k', hi); if (ok()) return;
  let a = lo, b = hi;
  for (let i=0;i<8;i++){ const m=(a+b)/2; face.style.setProperty('--k',m); if (ok()) a=m; else b=m; }
  face.style.setProperty('--k', a);
}
const FITC = new Map();
/* con miles de fichas, la letra se ajusta cuando la ficha se acerca a la pantalla. Si el navegador no avisa, se ajustan todas de entrada */
/* en WebKit esto mismo hace quince veces más lento desplazarse: ahí se acomodan todas de una */
const WEBKIT = /AppleWebKit/.test(navigator.userAgent) && !/Chrom(e|ium)\//.test(navigator.userAgent), FITCV = !WEBKIT && 'ContentVisibilityAutoStateChangeEvent' in window && CSS.supports('content-visibility', 'auto'); if (FITCV) document.documentElement.classList.add('cv');
let fitQ = null;
document.addEventListener('contentvisibilityautostatechange', e=>{ if (e.skipped || !e.target.matches?.('.grid:is(.tam2,.tam3) > .card')) return; if (!fitQ){ fitQ = []; queueMicrotask(()=>{ const l = fitQ; fitQ = null; fitAll(l.filter(x=>x.isConnected)); }); } fitQ.push(e.target); }, true);
const fitNear = el => { if (!FITCV || el.matches('.hasf,.pinned')) return true; const r = el.getBoundingClientRect(); return r.bottom > -innerHeight && r.top < innerHeight*2; };
function fitAll(only){
  /* primero se mide todo y después se escribe: una sola pasada de maquetado por ronda en vez de una por ficha */
  const big = !!document.querySelector('#desk .tam3'); // cada tamaño recuerda su letra
  const fs = (Array.isArray(only) ? only.map(c=>c.querySelector('.face')) : [...[...document.querySelectorAll('#desk .grid:not(.tam0,.tam1) > .card')].filter(fitNear).map(c=>c.querySelector('.face')), ...document.querySelectorAll('#desk .bi > .card .face')]).filter(Boolean).map(f=>{ const id = f.closest('[data-id]')?.dataset.id, c = id && S.cards.get(id);
    return {f, id:id && big ? id + '|3' : id, t:f.querySelector('.txt'), key: c ? `${c.updated}|${c.font}|${f.clientWidth}|${f.clientHeight}` : null}; });
  const todo = [], hi = 1.8;
  for (const o of fs){ const hit = o.id && FITC.get(o.id); if (o.key && hit?.key===o.key) o.f.style.setProperty('--k', hit.k); else if (o.t) todo.push(o); }
  if (!todo.length) return;
  const round = l => { l.forEach(o=>o.f.style.setProperty('--k', o.m)); l.forEach(o=>{ o.ok = o.t.scrollHeight <= o.t.clientHeight + 1; }); };
  todo.forEach(o=>{ o.m = hi; }); round(todo);
  const l = todo.filter(o=>!o.ok); l.forEach(o=>{ o.a = .5; o.b = hi; });
  for (let i=0; i<8 && l.length; i++){ l.forEach(o=>{ o.m = (o.a + o.b)/2; }); round(l); l.forEach(o=>{ if (o.ok) o.a = o.m; else o.b = o.m; }); }
  l.forEach(o=>o.f.style.setProperty('--k', o.a));
  todo.forEach(o=>{ if (o.key) FITC.set(o.id, {key:o.key, k:o.f.style.getPropertyValue('--k')}); });
}

/* ---------- Corcho libre: chinches e hilos ---------- */
let BD = null, MD = null;
document.addEventListener('focusout', e=>{ if (e.target.closest?.('.tmenu')) setTimeout(()=>{ if (pendingRender && !document.activeElement?.closest?.('.tmenu')) render(); }, 0); });
const THREADS = [{id:'roja',name:'Rojo',hex:'#d0241a'},{id:'azul',name:'Azul',hex:'#2457c5'},{id:'verde',name:'Verde',hex:'#2f8a3c'},{id:'amarilla',name:'Amarillo',hex:'#e7b416'},{id:'negra',name:'Negro',hex:'#1c1a18'},{id:'blanca',name:'Blanco',hex:'#f1ece2'}];
const tilt = id => { let h = 7; for (const ch of id) h = (h*31 + ch.charCodeAt(0)) | 0; return ((Math.abs(h) % 41) - 20) / 10; };
const TOUCH = matchMedia('(hover:none)').matches;
const BW = 230, GX = 262, GY = 190;
const ZL = [0.35, 0.5, 0.65, 0.8, 1, 1.2, 1.45];
const Z = () => XV ? 1 : P.zoom >= ZL[0] && P.zoom <= ZL[ZL.length-1] ? P.zoom : 1;
const PAN = {};
/* aire arriba del corcho para la barra de filtros: las posiciones guardadas no cambian */
const PT = () => !$('fbar') || document.body.classList.contains('focusmode') ? 0 : innerWidth < 700 && !document.querySelector('.shtabs') ? 78 : 58;
function sizeBoard(){
  const w = $('bwrap'), bd = $('board'), sz = $('bsizer'); if (!w || !bd) return;
  const fb = $('fbar'); if (fb){ fb.style.top = w.offsetTop + (innerWidth < 700 && !document.querySelector('.shtabs') ? 34 : 14) + 'px'; } const pt = PT();
  const top = w.getBoundingClientRect().top, foot = document.querySelector('.status')?.offsetHeight || 0;
  w.style.height = Math.max(220, innerHeight - top - foot) + 'px';
  const z = Z(), W = Math.max(+bd.dataset.w, w.clientWidth / z), H = Math.max(+bd.dataset.h, (w.clientHeight - pt) / z);
  sz.style.marginTop = pt + 'px'; bd.style.width = W + 'px'; bd.style.height = H + 'px'; bd.style.setProperty('--z', z); bd.style.setProperty('--iz', 1/z); bd.classList.toggle('far', z <= 0.5);
  sz.style.width = W * z + 'px'; sz.style.height = H * z + 'px';
  const zl = $('zlvl'); if (zl) zl.textContent = Math.round(z*100) + '%';
}
function setZoom(nz, cx, cy, live){
  const w = $('bwrap'); if (!w) return; const oz = Z(); nz = Math.max(ZL[0], Math.min(ZL[ZL.length-1], +nz || 1)); if (nz===oz) return;
  const wr = w.getBoundingClientRect(); cx ??= wr.left + w.clientWidth/2; cy ??= wr.top + w.clientHeight/2;
  const bx = (w.scrollLeft + cx - wr.left) / oz, pt = PT(), by_ = (w.scrollTop - pt + cy - wr.top) / oz;
  P.zoom = nz; savePrefs(); sizeBoard();
  w.scrollLeft = bx * nz - (cx - wr.left); w.scrollTop = by_ * nz + pt - (cy - wr.top);
  if (!live) requestAnimationFrame(()=>{ drawThreads(); drawMini(); });
}
function drawMini(again){
  const MINI_W = 170, MINI_H = 110;
  const mm = $('mini'), w = $('bwrap'), bd = $('board');
  if (!mm) return; if (!w || !bd){ mm.hidden = true; return; }
  const z = Z();
  const vp = {x:w.scrollLeft/z, y:(w.scrollTop - PT())/z, w:w.clientWidth/z, h:w.clientHeight/z};
  const lbx = scopeLines().map(l=>({x:l.x1, y:Math.min(l.y1,l.y2), w:l.x2-l.x1, h:60}));
  if (again!==true || drawMini.bd!==bd || !drawMini.rs){ drawMini.bd = bd; drawMini.rs = [...bd.querySelectorAll('.carton, .bi, .sticky')].map(el=>({el, x:el.offsetLeft, y:el.offsetTop, w:el.offsetWidth, h:el.offsetHeight})); }
  const rs = drawMini.rs;
  const all = rs.concat(lbx, [vp]), pad = 60;
  let x0 = Math.min(...all.map(r=>r.x)) - pad, y0 = Math.min(...all.map(r=>r.y)) - pad;
  const x1 = Math.max(...all.map(r=>r.x + r.w)) + pad, y1 = Math.max(...all.map(r=>r.y + r.h)) + pad;
  const cx0 = Math.min(...rs.map(r=>r.x)), cy0 = Math.min(...rs.map(r=>r.y)), cx1 = Math.max(...rs.map(r=>r.x + r.w)), cy1 = Math.max(...rs.map(r=>r.y + r.h));
  if (!rs.length || (cx0 >= vp.x && cy0 >= vp.y && cx1 <= vp.x + vp.w && cy1 <= vp.y + vp.h)){ mm.hidden = true; return; }
  const k = Math.min(MINI_W / (x1 - x0), MINI_H / (y1 - y0));
  // tamaño fijo: lo que sobra se reparte a los costados
  x0 -= (MINI_W/k - (x1 - x0)) / 2; y0 -= (MINI_H/k - (y1 - y0)) / 2;
  mm.style.width = MINI_W + 'px'; mm.style.height = MINI_H + 'px'; mm.dataset.k = k; mm.dataset.x0 = x0; mm.dataset.y0 = y0;
  const lnm = scopeLines();
  const box = (r, cls, bg) => `<i class="${cls}" style="left:${(r.x-x0)*k}px;top:${(r.y-y0)*k}px;width:${Math.max(2,r.w*k)}px;height:${Math.max(2,r.h*k)}px${bg?';background:'+bg:''}"></i>`;
  mm.innerHTML = rs.map(r=>{ const el = r.el;
      if (el.classList.contains('carton')) return box(r,'mg');
      const st = el.classList.contains('sticky'), src = st ? el : el.querySelector('.card') || el, v = st ? '--nc' : '--paper';
      r.c ??= src.style.getPropertyValue(v) || getComputedStyle(src).getPropertyValue(v) || (st ? '' : '#fbfaf4');
      return box(r, st ? 'mn' : 'mc', r.c); }).join('') + lnm.map(l=>box({x:l.x1, y:(l.y1+l.y2)/2, w:l.x2-l.x1, h:0},'ml')).join('')
    + `<b class="mv" style="left:${(vp.x-x0)*k}px;top:${(vp.y-y0)*k}px;width:${vp.w*k}px;height:${vp.h*k}px"></b>`;
  mm.hidden = false;
}
function miniGo(e){
  const mm = $('mini'), w = $('bwrap'); if (!w) return; const r = mm.getBoundingClientRect(), k = +mm.dataset.k, z = Z();
  w.scrollLeft = ((e.clientX - r.left)/k + +mm.dataset.x0) * z - w.clientWidth/2; w.scrollTop = ((e.clientY - r.top)/k + +mm.dataset.y0) * z + PT() - w.clientHeight/2;
}
const zStep = (d, cx, cy) => { const z = Z(); setZoom((d > 0 ? ZL.find(v=>v > z + .001) : [...ZL].reverse().find(v=>v < z - .001)) ?? z, cx, cy); };
/* lo que muestra una nota con `ref`: una ficha o, en los corchos aparte, también una pila */
const refOf = n => { const o = S.cards.get(n?.ref) || S.stacks.get(n?.ref); return o && onB(o) ? o : null; };
const stackable = key => key[0]==='c' || key[0]==='s' || !!(key[0]==='n' && S.notes.get(key.slice(2))?.ref);
const pileTaken = v => nameTaken('s', v) ? 'Ya hay una pila con ese nombre' : '';
/* pila nueva en el nivel abierto; con q queda en ese lugar del corcho que se está viendo */
function addPile(name, q, env){
  const id = newId('p'), t = Date.now(), b = baseScope(), sh = onSheet(), cg = q && $('board') && hostAt(q.x + BW/2, q.y + 70)?.id;
  put('s', {id, name, ...(env ? {env:true} : {}), ...(S.files.has(b) ? {file:b} : b!==INBOX ? {up:b} : {}), created:t, updated:t, zt:t, ...(q && !sh ? {bx:Math.round(q.x), by:Math.round(q.y), ...(cg ? {cg} : {})} : {})});
  if (q && sh) placeCard(id, q.x, q.y, cg); return id;
}
function newPile(at, anchor, env){
  if (!$('board')) return;
  askBoardName(env ? 'Nombre del sobre' : 'Nombre de la pila', '', anchor, v=>{ lastRec = 0; const id = addPile(v, at || freeSpot(), env); render(); sfx('paper'); const el = document.querySelector(`.bi .pile[data-pile="${CSS.escape(id)}"]`)?.closest('.bi'); if (el){ el.classList.add('spot'); setTimeout(()=>el.classList.remove('spot'), 1400); } }, pileTaken);
}
/* qué pila (o tramo del camino, arriba) hay debajo del puntero, sin contar lo que se arrastra */
function pileAt(e, skip){
  for (const x of document.elementsFromPoint(e.clientX, e.clientY)){
    if (x.closest('#mid, #shelf')) return x.closest('[data-pile]'); if (!x.closest('#desk')) return null;
    const b = x.closest('.bi, .sticky'); if (b && !skip(b)) return b.querySelector('.pile[data-pile]'); }
  return null;
}
function markDrop(p){ document.querySelectorAll('.drop').forEach(x=>{ if (x!==p) x.classList.remove('drop'); }); p?.classList.add('drop'); }
/* guardar fichas y pilas en una pila, vengan de donde vengan; se deshace todo junto */
function moveInto(keys, sid, fresh){
  if (sid===NEWBOX){ askFileName().then(n=>{ if (n){ lastRec = 0; fileInto(keys, newFile(n), true); } else render(); }); return true; }
  if (S.files.has(sid)) return fileInto(keys, sid, fresh);
  if (sid!==INBOX && !S.stacks.has(sid)) return false; const name = stackName(sid), t = Date.now(); let nc = 0, np = 0, why = ''; if (!fresh) lastRec = 0;
  const kset = new Set(keys), whole = id => [['c',S.cards],['n',S.notes]].every(([k,m])=>[...m.values()].every(o=>o.clip!==id || kset.has(k + ':' + o.id)));
  const go = o => { const {cg, bx, by:_, ln, file, up, ...r} = o; if (r.clip && !whole(r.clip)) delete r.clip; return {...setWf(r, wfFrom(o, sid)), updated:t + nc + np}; };
  for (const k of keys){
    const o = keyObj(k); if (!o || !stackable(k)) continue; const c = k[0]!=='s' && S.cards.get(o.ref || o.id), p = !c && S.stacks.get(o.ref || o.id);
    if (c){ if (stackOf(c)===sid && !isArch(c)){ why ||= `Ya está en «${name}»`; continue; } put('c', {...go(c), stack:sid}); nc++; }
    else if (p){ if (inside(p.id).has(sid)){ why = 'Una pila no puede ir adentro de sí misma'; continue; }
      if (upOf(p.id)===sid && !isArch(p)){ why ||= `Ya está en «${name}»`; continue; }
      if (nameTaken('s', p.name, p.id, sid)){ why = `En «${name}» ya hay una pila «${p.name}»`; continue; }
      put('s', {...go(p), ...(sid!==INBOX ? {up:sid} : {})}); np++; }
    else continue;
    if (k[0]==='n'){ [...S.threads.values()].filter(x=>x.a===o.id || x.b===o.id).forEach(x=>{ dropLabelThreads(x.id); drop('t', x.id); }); drop('n', o.id); }
  }
  SEL.clear(); render(); const n = nc + np; if (!n){ if (fresh) return true; if (why) toast(why); return false; }
  sfx('paper'); toast((n===1 ? (nc ? 'Ficha movida a ' : 'Pila movida a ') : `${np ? `${n} cosas movidas` : `${n} fichas movidas`} a `) + name + (why ? `. ${why}` : ''), undo); return true;
}
/* guardar en un fichero (o sacar, con fid vacío). Conserva su pila y su lugar, para cuando vuelva */
function fileInto(keys, fid, fresh){
  if (fid && !S.files.has(fid)) return false; if (!fresh) lastRec = 0; const t = Date.now(), seen = new Set(); let nc = 0, np = 0;
  for (const k of keys){ const o = keyObj(k), r = o && (o.ref || (k[0]!=='n' && o.id)); if (!r || seen.has(r)) continue; seen.add(r); const c = S.cards.get(r), p = !c && S.stacks.get(r), x = c || p; if (!x || (x.file||'')===fid || (!fid && !isArch(x))) continue; const {file, ...y} = setWf(x, wfFrom(x, fid)); put(c ? 'c' : 's', {...y, ...(fid ? {file:fid} : {}), updated:t + nc + np}); c ? nc++ : np++; }
  SEL.clear(); render(); const n = nc + np; if (!n){ if (!fresh && fid) toast(`Ya está en «${fileName(fid)}»`); return !!fresh; }
  sfx('paper'); const w = n===1 ? (nc ? 'Ficha' : 'Pila') : np ? `${n} cosas` : `${n} fichas`, a = n===1 || !np ? 'a' : 'a'; toast(fid ? `${w} guardad${a}${n===1 ? '' : 's'} en «${fileName(fid)}»` : `${w} de vuelta en el tablero`, undo); return true;
}
/* menú con todas las pilas para elegir adónde va */
const intoRow = (keys, e) => ({icon:IC.file, label:'Guardar en…', run:()=>pickPile(keys, {clientX:e.clientX, clientY:e.clientY})});
function pickPile(keys, at, list){
  if (!list && innerWidth <= 700) return saveSheet(keys, at);
  const own = keys.map(k=>{ const o = keyObj(k), p = S.stacks.get(o?.ref || o?.id); return p ? {no:inside(p.id), at:isArch(p) ? '' : upOf(p.id)} : {no:new Set(), at:(c=>c && !isArch(c) ? stackOf(c) : '')(S.cards.get(o?.ref || o?.id))}; });
  const can = sid => own.some(o=>!o.no.has(sid) && o.at!==sid), rows = [];
  const filed = keys.some(k=>{ const o = keyObj(k), x = o?.ref ? null : o; return x && isArch(x); }), fl = files().filter(f=>keys.some(k=>keyObj(k)?.file!==f.id));
  if (can(INBOX)) rows.push({icon:IC.open, label:boardName(BOARD), run:()=>moveInto(keys, INBOX)});
  pileList().forEach(p=>{ if (can(p.id)) rows.push({icon:IC.box, label:p.name, pad:p.d, run:()=>moveInto(keys, p.id)}); });
  rows.push(...(rows.length ? ['-'] : []), {icon:IC.plus, label:'Nueva pila acá…', run:()=>askBoardName('Nombre de la pila', '', {getBoundingClientRect:()=>({left:at.clientX, bottom:at.clientY, width:0})}, v=>{ const el = $('board') && document.querySelector(`.bi[data-id="${CSS.escape(keys[0].slice(2))}"]`), r = el && rectOf(el); lastRec = 0; moveInto(keys, addPile(v, r), true); }, pileTaken)}, {hd:'Ficheros'}, ...(filed ? [{icon:IC.back, label:'Sacar del fichero', run:()=>fileInto(keys, '')}] : []), ...fl.map(f=>({icon:IC.file, label:f.name, run:()=>fileInto(keys, f.id)})), {icon:IC.plus, label:'Nuevo fichero…', run:()=>askFileName().then(n=>{ if (n){ lastRec = 0; fileInto(keys, newFile(n), true); } })});
  ctxOpen(at, rows);
}
/* la ficha que nunca se acomodó recibe un lugar libre y lo conserva: si no, saltaría cuando cambian las demás */
const AUTO = new Map(); let autoT;
function keepSpots(){
  autoT = 0; if (!$('board') || BD) { if (AUTO.size && $('board')) autoT = setTimeout(keepSpots, 1500); return; }
  for (const el of document.querySelectorAll('#board .bi')){
    const k = el.dataset.k, key = k + ':' + el.dataset.id, q = AUTO.get(key), o = q && mapOf(k).get(el.dataset.id); if (!o) continue; AUTO.delete(key);
    if (Number.isFinite(o.bx) && Number.isFinite(o.by)) continue;
    mapOf(k).set(o.id, {...o, bx:q.x, by:q.y, updated:(+o.updated || 0) + 1 + Math.floor(Math.random()*900)}); touch(k, o.id); // casi la misma fecha, y no la de ahora: cualquier edición real le gana, y si dos equipos la acomodan a la vez no empatan. No entra en deshacer
  }
}
const clipSVG = n => { const d = 'M4 24V13a11 11 0 0 1 22 0v52a8 8 0 0 1-16 0V26'; return `<button class="clipb" style="--d:${Math.min(n-1,4)}" title="Clip: ${n} fichas" aria-label="Clip con ${n} fichas"><svg viewBox="0 0 30 84" fill="none" stroke-linecap="round" aria-hidden="true"><path d="${d}" transform="translate(1.600 2.200)" stroke="#0006" stroke-width="3.200"/><path d="${d}" stroke="#aeb5bb" stroke-width="3"/><path d="${d}" transform="translate(-.6 -.4)" stroke="#f5f7f8" stroke-width="1" opacity=".9"/></svg></button>`; };
function boardHTML(items, empty){
  const cols = Math.max(3, Math.floor((($('desk').clientWidth || 1000) - 40) / GX));
  let auto = 0, maxX = 0, maxY = 0;
  const cps = [...S.notes.values()].filter(n=>n.ref && (n.scope||INBOX)===bscope() && refOf(n)); items = items.concat(cps.map(n=>['n',n]));
  items = items.map((it,i)=>[...it,i]).sort((a,b)=>((a[1].zt||0)-(b[1].zt||0)) || (a[2]-b[2])).map(([k,o])=>[k,o]);
  const at = items.filter(([,o])=>Number.isFinite(o.bx) && Number.isFinite(o.by)).map(([,o])=>[o.bx, o.by]), here = bscope(), key = (k,o) => k + ':' + o.id;
  const walls = [...[...S.cartons.values()].filter(g=>(g.scope||INBOX)===here).map(g=>[g.x, g.y, g.w, g.h]), ...[...S.notes.values()].filter(n=>!n.ref && (n.scope||INBOX)===here).map(n=>n.ring ? [n.x, n.y, 322, 200] : [n.x, n.y, n.w || 190, n.img ? (n.w || 200)*1.15 : n.h || 160])];
  const taken = (x,y) => at.some(q=>Math.abs(q[0]-x) < BW*.6 && Math.abs(q[1]-y) < 90) || walls.some(w=>w[0] < x+BW && w[0]+w[2] > x && w[1] < y+140 && w[1]+w[3] > y);
  items.forEach(([k,o])=>{ const q = AUTO.get(key(k,o)); if (q && !Number.isFinite(o.bx)) at.push([q.x, q.y]); });
  /* fichas con clip: todas se dibujan donde está la de adelante, la última en el orden */
  const CL = new Map(), atClip = new Map(); items.forEach(([k,o])=>{ if (!o.clip || k==='s' || S.stacks.has(o.ref) || (o.ln && S.lines.has(o.ln))) return; let l = CL.get(o.clip); if (!l) CL.set(o.clip, l = []); l.push([k,o]); });
  CL.forEach((l, id)=>{ if (l.length > 1){ const lead = l.at(-1); l.forEach(([,o], i)=>atClip.set(o, {id, lead, d:l.length-1-i, n:l.length})); } });
  const pcs = items.map(([k0,o0])=>{
    const cl = atClip.get(o0); let [k, o] = cl ? cl.lead : [k0, o0]; let x = o.bx, y = o.by;
    const hl = o.ln && S.lines.get(o.ln), hung = hl && onB(hl) && (hl.scope||INBOX)===bscope() && Number.isFinite(x); if (hung) y = lineY(hl, x + BW/2) + HANG;
    if (!Number.isFinite(x) || !Number.isFinite(y)){ const q = AUTO.get(key(k,o)); if (q){ x = q.x; y = q.y; } else { do { x = 24 + (auto % cols) * GX; y = 26 + Math.floor(auto / cols) * GY; auto++; } while (taken(x, y)); AUTO.set(key(k,o), {x, y}); } if (!XV) autoT ||= setTimeout(keepSpots, 1500); } // la que no tiene lugar propio no tapa a otra
    maxX = Math.max(maxX, x + BW); maxY = Math.max(maxY, y + 170); k = k0; o = o0;
    const pl = k==='s' ? o : k==='n' && S.stacks.get(o.ref);
    const inner = pl ? (k==='n' && !o.pl && !onSheet() ? pileHTML(pl, true).replace(/<\/div><\/a>$/, '<i class="sello" aria-hidden="true">Duplicado</i></div></a>') : pileHTML(pl, true)) : k==='n' ? (o.pl ? cardHTML(S.cards.get(o.ref)).replace(' draggable="true"','') : copyHTML(S.cards.get(o.ref))) : cardHTML(o).replace(' draggable="true"','');
    const pc = pinHex(o, pl ? '#2457c5' : k==='n' && !o.pl ? '#8a86c4' : (isDevil(k==='n' ? S.cards.get(o.ref).text : o.text) ? '#111' : '#d0241a'));
    const fd = cl && Math.min(cl.d, 4), ab = pl?.env && envOpen(pl.id), dn = ab ? Math.max(0, Math.round(92 - y)) : 0;
    return `<div class="bi${hung ? ' hung' : ''}${k==='n' && !o.pl ? ' copia' : ''}${cl ? cl.d ? ' clp atras' : ' clp' : ''}${ab ? ' abre' : ''}" data-k="${k}" data-id="${esc(o.id)}"${cl ? ` data-cl="${esc(cl.id)}"` : ''} style="left:${x}px;top:${y}px;--r:${cl ? (-1 + fd*1.3).toFixed(1) : tilt(o.id)}deg${fd ? `;--fx:${fd*8}px;--fy:${fd*-7}px` : ''}${dn ? `;--dn:${dn}px` : ''}">${inner}${cl && !cl.d ? clipSVG(cl.n) : ''}<span class="pin" style="--pc:${pc}" title="Arrastrá hasta otra chinche para unir con un hilo. Clic derecho: cambiar el color"></span></div>`;
  });
  const scope = bscope();
  const gs = [...S.cartons.values()].filter(g=>(g.scope||INBOX)===scope).sort((a,b)=>((a.zt||0)-(b.zt||0)) || ((b.w*b.h)-(a.w*a.h)));
  gs.forEach(g=>{ maxX = Math.max(maxX, g.x + g.w); maxY = Math.max(maxY, g.y + g.h - 150); });
  const gh = gs.map(cartonHTML).join('');
  const lns = scopeLines(); lns.forEach(l=>{ maxX = Math.max(maxX, l.x2); maxY = Math.max(maxY, l.y1, l.y2); });
  const ns = [...S.notes.values()].filter(n=>!n.ref && (n.scope||INBOX)===scope).sort((a,b)=>(a.zt||0)-(b.zt||0));
  ns.forEach(n=>{ maxX = Math.max(maxX, n.x + (n.w || 170)); maxY = Math.max(maxY, n.y + (n.h ? n.h - 150 : 0)); });
  /* fichas, pilas, notas y fotos comparten un solo orden: lo último que se movió o se trajo al frente va arriba */
  const html = [...items.map(([,o],i)=>[(atClip.get(o)?.lead[1] || o).zt||0, pcs[i]]), ...ns.map(n=>[n.zt||0, noteHTML(n)])].sort((a,b)=>a[0]-b[0]).map(q=>q[1]).join('');
  return (XV ? '' : sheetTabs()) + `<div class="bwrap" id="bwrap"><div class="bsizer" id="bsizer"><div class="board" id="board" data-w="${maxX + 700}" data-h="${maxY + 600}" style="--z:${Z()};--iz:${1/Z()}">${gh}<svg class="threads" id="threads"></svg>${html}<div id="lines"></div></div></div>${empty && onSheet() && !cps.length && !gs.length && !ns.length && !lns.length ? '<div class="mnone"><h2>Este corcho está vacío</h2><p>Arrastrá fichas desde el cajón, o sumá notas, fotos, cartones y cordeles.</p></div>' : ''}${empty && !onSheet() && !cps.length && !gs.length && !ns.length && !lns.length ? `<div class="binvite"><div class="card r-rayada" style="--ff:'Special Elite'"><span class="ipin"></span><div class="face"><div class="ttl">${fileV() ? 'El corcho de este fichero' : 'El corcho está libre'}</div><div class="txt">Clavá tu primera ficha, pegá una nota o armá un cartón para agrupar.</div></div></div><div class="ebtns"><button class="ebtn main" data-e="new">+ Nueva ficha</button><button class="ebtn" data-e="note">Pegar nota</button><button class="ebtn" data-e="carton">Clavar cartón</button>${allOf(S.cards).length ? '' : '<button class="ebtn" data-e="demo">Ver un ejemplo</button>'}</div></div>` : ''}</div>` + (XV ? '' : drawerPanel());
}
/* color de la chinche: campo `pc` (un color de los hilos) en la ficha, pila, duplicado, nota o cartelito. Sin el campo, el de siempre. En los cartones es `pin` */
const pinHex = (o, def) => o?.pc ? by(THREADS, o.pc).hex : def;
const ppin = n => `<i class="ppin${n.pc ? ' pc' : ''}"${n.pc ? ` style="--pc:${pinHex(n)}"` : ''} title="Arrastrá para tender un hilo. Clic derecho: cambiar el color"></i>`;
const pinDef = (k, o) => k==='s' || (k==='n' && S.stacks.has(o.ref) && o.pl) ? 'azul' : k==='n' && o.ref && !o.pl ? (S.stacks.has(o.ref) ? 'azul' : '') : k==='g' ? 'roja' : isDevil(k==='c' ? o.text : S.cards.get(o.ref)?.text || '') ? 'negra' : 'roja';
/* las que cambian juntas: lo elegido con el lazo, o las fichas del mismo clip. Lo que va con cinta no tiene chinche */
function pinKeys(key, el){ const l = SEL.has(key) ? [...SEL] : el?.dataset.cl ? mates(el).map(selKey) : [key]; return l.filter(k=>{ const o = keyObj(k); return o && (k[0]!=='n' || o.ref || holdOf(o)==='pin'); }); }
const pinDots = (now, def, set) => [...(def ? [] : [{hex:'#8a86c4', label:'Lila, la de los duplicados', on:!now, run:()=>set('')}]), ...THREADS.map(x=>({hex:x.hex, label:'Chinche ' + x.name.toLowerCase(), on:x.id===(now || def), run:()=>set(x.id)}))];
function pinRow(key, el){
  const o = keyObj(key), ks = pinKeys(key, el); if (!o || !ks.includes(key)) return []; const g = key[0]==='g';
  return [{t:ks.length > 1 ? `Chinches (${ks.length})` : 'Chinche', label:'Color de la chinche', sw:pinDots(g ? o.pin : o.pc, pinDef(key[0], o), id=>{
    lastRec = 0; const t = Date.now(); ks.forEach(k=>{ const {pc, ...x} = keyObj(k), own = k[0]==='g' ? {...x, pin:id || 'roja'} : id && id!==pinDef(k[0], x) ? {...x, pc:id} : x; put(k[0], {...own, updated:t}); }); render(); sfx('pin'); })}];
}
/* clic derecho en la propia chinche: solo los colores */
function pinPalette(e){
  let t0 = e.target; if (t0.closest('.hit, .tgrip')) t0 = document.elementsFromPoint(e.clientX, e.clientY).find(x=>!x.closest('.hit, .tgrip')) || t0; // la punta del hilo pasa por encima de su chinche
  const lp = t0.closest('.lpin'), p = !lp && t0.closest('.pin, .ppin, .gpin'); if ((!lp && !p) || !$('board')?.contains(lp || p)) return false;
  if (lp){ const d = lp.closest('.tlabel').dataset, l = labelsOf(S.threads.get(d.t)).find(x=>x.id===d.l); if (!l) return false;
    ctxOpen(e, [{t:'Chinche', label:'Color de la chinche', sw:pinDots(l.pc, 'roja', id=>{ lastRec = 0; saveLabels(d.t, labelsOf(S.threads.get(d.t)).map(x=>{ if (x.id!==d.l) return x; const {pc, ...y} = x; return id==='roja' ? y : {...y, pc:id}; })); drawThreads(); sfx('pin'); })}]); return true; }
  const el = p.closest('.bi, .sticky, .carton'), r = el ? pinRow(selKey(el), el) : []; if (!r.length) return false; ctxOpen(e, r); return true;
}
const NCOLS = [{id:'amarilla',hex:'#f7e27a'},{id:'rosa',hex:'#f6b6c8'},{id:'verde',hex:'#bfe3a4'},{id:'celeste',hex:'#a9d6f0'},{id:'naranja',hex:'#f8c08a'}];
function photoHTML(n){
  const src = n.img?.id ? DC.fileUrl(n.img.id) : (n.img?.src || '');
  const ar = n.img?.w && n.img?.h ? n.img.w / n.img.h : 1, V = n.crop, var_ = viewAR(n);
  const pc = v => (v*100).toFixed(3) + '%', at = (B, o) => `left:${pc((B.x-V.x)/V.w)};top:${pc((B.y-V.y)/V.h)};width:${pc(B.w/V.w)};height:${pc(B.h/V.h)}`;
  const fr = n.frame || 'polaroid', wide = Number.isFinite(n.w) ? n.w : fr==='polaroid' ? 200 : Math.round(ar >= 1 ? 230 : 170);
  const pinH = holdOf(n)==='pin', hold = pinH ? ppin(n) : '<i class="tape tl"></i><i class="tape br"></i>';
  return `<div class="sticky photo f-${fr}${pinH ? ' pinend' : ''}${n.pins?.length ? ' haspins' : ''}" data-n="${esc(n.id)}" style="left:${n.x}px;top:${n.y}px;width:${wide}px;--nc:#f4f1ea;--r:${(n.r ?? tilt(n.id)*1.6)}deg;--ar:${var_}">
    ${hold}<button class="ndel" aria-label="Despegar foto" title="Despegar">×</button><div class="pimg">${src ? `<img src="${esc(src)}" alt="" draggable="false" loading="lazy"${V ? ` style="position:absolute;max-width:none;${at({x:0,y:0,w:1,h:1})}"` : ''}>` : ''}<svg class="gink"${V ? ` style="inset:auto;${at(baseView(n))}"` : ''} viewBox="0 0 1000 ${Math.round(1000/(fr==='polaroid' ? 1 : ar))}" preserveAspectRatio="none" aria-hidden="true"><filter id="mk-${esc(n.id)}"><feTurbulence type="fractalNoise" baseFrequency=".5" numOctaves="1" seed="4"/><feDisplacementMap in="SourceGraphic" scale="3"/></filter><g filter="url(#mk-${esc(n.id)})">${(n.ink||[]).map((st,i)=>strokeSVG(st, i, 2.4)).join('')}</g></svg></div>${n.pins?.length ? `<div class="mpins">${mpinsHTML(n, true)}</div>` : ''}${fr==='polaroid' ? `<div class="ntext" spellcheck="false" title="Escribir el epígrafe">${esc(n.text||'')}</div>` : ''}${n.cut ? `<button class="srcchip" title="${n.cut.p ? 'Abrir el PDF en esa página' : 'Ver la foto original'}">${n.cut.p ? 'pág. ' + (+n.cut.p||1) : 'original'}</button>` : ''}<span class="frgs">${['n','e','s','w'].map(h=>`<i class="frg" data-g="${h}" title="Arrastrá el borde para tapar o mostrar parte de la foto"></i>`).join('')}</span><i class="pres" title="Agrandar o achicar"></i></div>`;
}
/* encuadre: qué parte de la foto se ve en el corcho, en fracciones de la foto entera (n.crop). La foto no se toca.
   Los dibujos siguen medidos sobre la vista de siempre: el cuadrado del medio en la polaroid, la foto entera en la copia */
const FULL = {x:0, y:0, w:1, h:1}, imgAR = n => (n.img?.w||1)/(n.img?.h||1);
const baseView = n => { if ((n.frame||'polaroid')!=='polaroid') return FULL; const ar = imgAR(n), w = ar > 1 ? 1/ar : 1, h = ar < 1 ? ar : 1; return {x:(1-w)/2, y:(1-h)/2, w, h}; };
const viewOf = n => n.crop || baseView(n), viewAR = n => { const v = viewOf(n); return Math.round(v.w*imgAR(n)/v.h*1e4)/1e4; };
const padOf = n => (n.frame||'polaroid')==='polaroid' ? 20 : 12, photoW = n => Number.isFinite(n.w) ? n.w : (n.frame||'polaroid')==='polaroid' ? 200 : imgAR(n) >= 1 ? 230 : 170;
/* cambia el encuadre sin cambiar la escala ni correr lo que ya se veía */
function reframed(n, v){
  const o = viewOf(n), W = (photoW(n)-padOf(n))/o.w, H = W/imgAR(n), r4 = x => Math.round(x*1e4)/1e4, full = v.w > .998 && v.h > .998;
  const q = {...n, crop:{x:r4(v.x), y:r4(v.y), w:r4(v.w), h:r4(v.h)}, w:Math.round(Math.max(70, Math.min(1400, v.w*W+padOf(n)))), x:Math.max(0, Math.round(n.x+(v.x-o.x)*W)), y:Math.max(0, Math.round(n.y+(v.y-o.y)*H)), hold:holdOf(n)};
  if (full && (n.frame||'polaroid')!=='polaroid') delete q.crop; return q; }
/* arrastra un borde o una esquina: g dice cuáles, d cuánto (en fracciones) y m el mínimo */
function pullView(v, g, dx, dy, mx, my){ const cl = (a, lo, hi) => Math.max(lo, Math.min(hi, a)); let l = v.x, t = v.y, r = v.x+v.w, b = v.y+v.h;
  if (g==='m'){ l = cl(l+dx, 0, 1-v.w); t = cl(t+dy, 0, 1-v.h); return {...v, x:l, y:t}; }
  if (g.includes('w')) l = cl(l+dx, 0, Math.max(0, r-mx)); if (g.includes('e')) r = cl(r+dx, Math.min(1, l+mx), 1); if (g.includes('n')) t = cl(t+dy, 0, Math.max(0, b-my)); if (g.includes('s')) b = cl(b+dy, Math.min(1, t+my), 1);
  return {x:l, y:t, w:r-l, h:b-t}; }
/* en el corcho, directo desde los bordes de la foto */
$('desk').addEventListener('pointerdown', e=>{
  const h = e.target.closest('.sticky.photo .frg'); if (!h || e.button || DRAW || LASSO || BD || viewLocked()) return;
  const el = h.closest('.sticky'), n = S.notes.get(el.dataset.n); if (!n?.img || n.lock) return; e.preventDefault(); e.stopPropagation();
  const v0 = viewOf(n), W = (photoW(n)-padOf(n))/v0.w, H = W/imgAR(n), g = h.dataset.g; let q = null, cur = el;
  const mv = ev => { if (ev.pointerId !== e.pointerId) return; const dx = (ev.clientX-e.clientX)/Z()/W, dy = (ev.clientY-e.clientY)/Z()/H; if (!q && Math.hypot(ev.clientX-e.clientX, ev.clientY-e.clientY) < 3) return;
    q = reframed(n, pullView(v0, g, dx, dy, 60/W, 60/H)); const t = document.createElement('template'); t.innerHTML = photoHTML(q); const f = t.content.firstElementChild;
    ['style'].forEach(a=>cur.setAttribute(a, f.getAttribute(a))); const im = cur.querySelector('.pimg img'), fi = f.querySelector('.pimg img'); if (im) im.style.cssText = fi.style.cssText;
    cur.querySelector('.gink').style.cssText = f.querySelector('.gink').style.cssText; const mp = cur.querySelector('.mpins'); if (mp) mp.innerHTML = f.querySelector('.mpins').innerHTML; cur.classList.add('framing'); drawThreads(); };
  const up = ev => { if (ev.pointerId !== e.pointerId) return; ['pointermove','pointerup','pointercancel'].forEach((t,j)=>document.removeEventListener(t, j ? up : mv)); cur.classList.remove('framing'); if (!q) return; noClick = true; setTimeout(()=>noClick = false, 0);
    if (ev.type==='pointerup'){ const o = S.notes.get(n.id); if (o) put('n', {...o, crop:q.crop, w:q.w, x:q.x, y:q.y, hold:q.hold, updated:Date.now()}); } render(); };
  document.addEventListener('pointermove', mv); document.addEventListener('pointerup', up); document.addEventListener('pointercancel', up);
}, true);
/* chinches clavadas sobre la foto (un mapa, un detalle): x e y son fracciones de la foto entera */
function mpinsHTML(n, onBoard){
  const V = onBoard ? viewOf(n) : FULL;
  return (n.pins||[]).map(p=>{ let x = (p.x-V.x)/V.w, y = (p.y-V.y)/V.h; const off = x < 0 || x > 1 || y < 0 || y > 1; x = Math.max(0, Math.min(1, x)); y = Math.max(0, Math.min(1, y));
    return `<i class="mpin${off ? ' off' : ''}" data-n="${esc(n.id)}" data-p="${esc(p.id)}" style="left:${(x*100).toFixed(2)}%;top:${(y*100).toFixed(2)}%;--pc:${by(PENS, p.c||'rojo').hex}">${p.v ? `<b>${esc(p.v)}</b>` : ''}</i>`; }).join('');
}
const pinEnd = (nid, pid) => nid + '@' + pid;
function savePin(nid, pid, patch){ const n = S.notes.get(nid); if (!n) return; put('n', {...n, pins:(n.pins||[]).map(p=>p.id===pid ? {...p, ...patch} : p), updated:Date.now()}); }
function delPin(nid, pid){ const n = S.notes.get(nid); if (!n) return; const e = pinEnd(nid, pid); lastRec = 0;
  [...S.threads.values()].filter(t=>t.a===e || t.b===e).forEach(t=>{ dropLabelThreads(t.id); drop('t', t.id); });
  put('n', {...n, pins:(n.pins||[]).filter(p=>p.id!==pid), updated:Date.now()}); toast('Chinche sacada', ()=>{ undo(); refreshLbPins(); }); }
function refreshLbPins(){ const l = document.querySelector('.lightbox .mpins'); if (l) l.innerHTML = mpinsHTML(S.notes.get(l.dataset.n) || {}); }
function pinMenu(nid, pid, el){
  $('pinPop')?.remove(); const p = S.notes.get(nid)?.pins?.find(x=>x.id===pid); if (!p) return;
  const m = document.createElement('div'); m.id = 'pinPop'; m.className = 'descpop bnpop';
  m.innerHTML = `<label for="pinIn">Nombre de la chinche</label><input id="pinIn" maxlength="40" autocomplete="off" placeholder="Opcional"><div class="drow"><button data-del>Sacar</button><button data-ok>Listo</button></div>`;
  document.body.appendChild(m); const inp = m.querySelector('input'); inp.value = p.v || '';
  const r = el.getBoundingClientRect(), up = r.bottom + 14 + m.offsetHeight > innerHeight;
  m.style.left = Math.max(8, Math.min(innerWidth - m.offsetWidth - 8, r.left + r.width/2 - m.offsetWidth/2)) + 'px'; m.style.top = (up ? r.top - 12 - m.offsetHeight : r.bottom + 12) + 'px';
  const close = save => { if (!m.isConnected) return; m.remove(); document.removeEventListener('pointerdown', out, true); const v = inp.value.trim(); if (save && v !== (p.v||'')) savePin(nid, pid, {v}); refreshLbPins(); };
  const out = e => { if (!m.contains(e.target)) close(true); };
  inp.addEventListener('keydown', e=>{ e.stopPropagation(); if (e.key==='Enter'){ e.preventDefault(); close(true); } if (e.key==='Escape') close(false); });
  m.querySelector('[data-ok]').onclick = () => close(true); m.querySelector('[data-del]').onclick = () => { close(false); delPin(nid, pid); refreshLbPins(); };
  setTimeout(()=>document.addEventListener('pointerdown', out, true), 0); inp.focus(); inp.select();
}
/* polaroid (recorte cuadrado) o foto completa: los dibujos se recalculan para que no se corran */
function setFrame(id, to, extra){
  const n = S.notes.get(id); if (!n?.img) return; const from = n.frame||'polaroid'; if (from===to){ if (extra) put('n', {...n, ...extra, updated:Date.now()}); return; }
  const ar = (n.img.w||1)/(n.img.h||1), k = ar > 1 ? 1/ar : 1, ox = ar > 1 ? (1-1/ar)/2*1000 : 0, oy = ar < 1 ? (1-ar)/2*1000/ar : 0;
  const toFull = to==='copia', f = ([x,y]) => (toFull ? [x*k+ox, y*k+oy] : [(x-ox)/k, (y-oy)/k]).map(v=>Math.round(v*10)/10), kk = toFull ? k : 1/k;
  const ink = (n.ink||[]).map(st=>{ if (st.k==='t'){ const [x,y] = f([st.x, st.y]); return {...st, x, y, fs:Math.round(tFS(st)*kk*10)/10}; } return {...st, p:(st.p||[]).map(f), z:Math.round((st.z||1)*kk*1000)/1000}; });
  put('n', {...n, frame:to, hold:holdOf(n), ...(n.ink ? {ink} : {}), ...(n.crop ? {w:photoW(n)-padOf(n)+(toFull ? 12 : 20)} : toFull && !Number.isFinite(n.w) ? {w:ar >= 1 ? 340 : 240} : !toFull && n.w > 260 ? {w:undefined} : {}), ...extra, updated:Date.now()});
}
const holdOf = n => n.hold || (n.file ? 'pin' : n.img ? ((n.frame||'polaroid')==='polaroid' ? 'pin' : 'tape') : 'tape');
function noteHTML(n){
  if (n.ring) return ringHTML(n);
  if (n.img) return photoHTML(n);
  if (n.file) return mediaHTML(n);
  const pinH = holdOf(n)==='pin';
  return `<div class="sticky${pinH ? ' pinend' : ''}" data-n="${esc(n.id)}" style="left:${n.x}px;top:${n.y}px;--nc:${by(NCOLS,n.color).hex};--r:${tilt(n.id)*1.6}deg;--tr:${tilt(n.id+'t')*2.5}deg${noteBox(n)}">
    ${pinH ? ppin(n) : '<i class="tape"></i>'}<button class="ndel" aria-label="Despegar nota" title="Despegar">×</button><div class="ntext" spellcheck="false">${lnText(n.text)}</div><i class="pres" title="Cambiar el tamaño"></i></div>`;
}
/* una nota se estira desde la esquina: más papel, más lugar para escribir (hasta 666) */
const isPaper = n => !n.img && !n.file && !n.ref && !n.ring, noteW = n => n.w || 160, noteH = n => n.h || 150;
const noteBox = n => (Number.isFinite(n.w) ? `;width:${n.w}px` : '') + (Number.isFinite(n.h) ? `;--nh:${n.h}px` : '');
const noteLim = n => n?.img ? 60 : Math.max(160, Math.min(MAX, Math.round(160 * noteW(n||{}) * noteH(n||{}) / 24000)), (n?.text||'').length);
function newNote(){
  const bd = $('board'); if (!bd) return;
  const r = bd.getBoundingClientRect();
  const n = {id:newId('n'), scope:bscope(), text:'', color:NCOLS[S.notes.size % NCOLS.length].id,
    x:Math.max(20, Math.round((-r.left + innerWidth/2)/Z() - 80)), y:Math.max(20, Math.round((-r.top + innerHeight/2)/Z() - 120)), updated:Date.now()};
  put('n', n); render(); sfx('tape');
  requestAnimationFrame(()=>editNote(n.id));
}
function editNote(id){
  const el = document.querySelector(`.sticky[data-n="${id}"] .ntext`); if (!el) return;
  el.contentEditable = 'plaintext-only'; el.focus();
  const sel = getSelection(); sel.selectAllChildren(el); sel.collapseToEnd();
  el.oninput = () => { const lim = noteLim(S.notes.get(id)); if (el.textContent.length > lim){ el.textContent = el.textContent.slice(0,lim); sel.selectAllChildren(el); sel.collapseToEnd(); } const n = S.notes.get(id); if (n) put('n', {...n, text:el.textContent, updated:Date.now()}); };
  el.onkeydown = e => { if (e.key==='Escape' || (e.key==='Enter' && (e.ctrlKey||e.metaKey))){ e.preventDefault(); el.blur(); } };
  el.onblur = () => { el.contentEditable = 'false'; const n = S.notes.get(id); if (n && !n.img && urlsIn(n.text).length) el.innerHTML = lnText(n.text); if (n && !n.text?.trim()) el.textContent = ''; if (pendingRender) render(); }; // vacía también se queda: se saca despegándola
}
async function shrinkImage(file){
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
  const w = Math.round(bmp.width * k), h = Math.round(bmp.height * k);
  const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').drawImage(bmp, 0, 0, w, h);
  const blob = await new Promise(r=>c.toBlob(r, 'image/jpeg', .86));
  return {blob, w, h};
}
async function addPhotos(files, at){
  const media = [...files].filter(f=>f.type==='application/pdf' || /^audio\//.test(f.type));
  if (media.length) addMedia(media, at);
  files = [...files].filter(f=>/^image\//.test(f.type)); if (!files.length) return;
  const bd = $('board'); if (!bd){ toast('Las fotos se pegan en la vista de corcho'); return; }
  const A = DC.assets;
  if (!A){ toast('No pude abrir la base para guardar la foto'); return; }
  const w = $('bwrap'), z = Z();
  let x = at ? at.x : (w.scrollLeft + w.clientWidth/2)/z - 100, y = at ? at.y : (w.scrollTop + w.clientHeight/2)/z - 120;
  toast(files.length===1 ? 'Revelando la foto…' : `Revelando ${files.length} fotos…`);
  for (const f of files){
    try{
      const {blob, w:iw, h:ih} = await shrinkImage(f);
      const up = await A.upload(blob);
      const n = {id:newId('n'), scope:bscope(), text:'', color:'amarilla', img:{id:up.id, w:iw, h:ih}, frame: Math.random() < .7 ? 'polaroid' : 'copia',
        r: Math.round((Math.random()*2 - 1) * 60) / 10, x:Math.max(10, Math.round(x)), y:Math.max(10, Math.round(y)), zt:Date.now(), updated:Date.now()};
      put('n', n); x += 34; y += 26;
    }catch(e){ console.warn(e); toast(e?.message ? 'No pude subir la foto: ' + e.message : 'No pude subir la foto'); }
  }
  render();
}

/* el corcho evita el foco al arrastrar: soltamos a mano la nota que se estaba escribiendo */
document.addEventListener('pointerdown', e=>{ const ae = document.activeElement; if (ae?.isContentEditable && ae.closest('.sticky') && !ae.contains(e.target)) ae.blur(); }, true);
/* ---------- PDF y audio en el corcho ---------- */
const fmtSize = b => b >= 1048576 ? (b/1048576).toFixed(1).replace('.',',') + ' MB' : Math.max(1, Math.round(b/1024)) + ' KB';
const fmtTime = t => !isFinite(t) ? '0:00' : Math.floor(t/60) + ':' + String(Math.floor(t%60)).padStart(2,'0');
async function addMedia(files, at){
  const bd = $('board'); if (!bd){ toast('Los archivos se pegan en la vista de corcho'); return; }
  const A = DC.assets;
  if (!A){ toast('Acá no se pueden subir archivos'); return; }
  const w = $('bwrap'), z = Z();
  let x = at ? at.x : (w.scrollLeft + w.clientWidth/2)/z - 80, y = at ? at.y : (w.scrollTop + w.clientHeight/2)/z - 100;
  for (const f of files){
    const kind = f.type==='application/pdf' ? 'pdf' : 'audio';
    toast(kind==='pdf' ? 'Clavando el PDF…' : 'Conectando el parlante…');
    try{
      const up = await A.upload(f);
      put('n', {id:newId('n'), scope:bscope(), text:'', color:'amarilla', file:{id:up.id, kind, name:String(f.name||'').slice(0,80), size:up.sizeBytes || f.size},
        r: Math.round((Math.random()*2 - 1) * 40) / 10, x:Math.max(10, Math.round(x)), y:Math.max(10, Math.round(y)), zt:Date.now(), updated:Date.now()});
      x += 34; y += 26;
    }catch(e){ console.warn(e); const why = e?.message || '';
      toast(kind==='audio' && /415|unsupported/i.test(why + (e?.code||'')) ? `Esta versión no acepta audios todavía (${why}). La de escritorio sí.` : why ? 'No pude subir el archivo: ' + why : 'No pude subir el archivo'); }
  }
  render();
}
/* la forma de un PDF sale de sus páginas; mientras no se sepan, es una hoja suelta */
const pdfPages = f => +f.pages || THUMBS.get(f.id + ':pages') || 0, pdfTapa = f => [f.tapa, THUMBS.get(f.id + ':tapa')].find(t=>/^#[0-9a-f]{6}$/i.test(t)) || '#4a3d30';
const pdfForm = f => { const p = pdfPages(f); return p > 120 ? 'd4' : p > 30 ? 'd3' : p > 1 ? 'd2' : 'd1'; };
const pdfVars = f => { const p = pdfPages(f); return p > 120 ? `--gr:${Math.min(20, 7 + (p-120)/37).toFixed(1)}px;--tp:${pdfTapa(f)}` : ''; };
const pagesTxt = p => `${nf(p)} ${p===1 ? 'página' : 'páginas'}`;
const pdfLabel = f => { const p = pdfPages(f); return `<b>PDF</b>${p ? `<span>${pagesTxt(p)}</span>` : ''}`; };
const pdfTip = f => [f.name || 'Documento', pdfPages(f) ? pagesTxt(pdfPages(f)) : '', f.size ? fmtSize(f.size) : ''].filter(Boolean).join(' · ') + '. Tocá para leerlo';
/* las páginas y el color de la tapa quedan guardados con el archivo, así la forma no cambia al abrir. No es una edición: ni fecha ni deshacer */
function keepPages(fid){
  const pages = THUMBS.get(fid + ':pages'), tapa = THUMBS.get(fid + ':tapa'); if (!pages) return;
  for (const n of S.notes.values()) if (n.file?.id===fid && n.file.kind==='pdf' && n.file.pages!==pages){ S.notes.set(n.id, {...n, file:{...n.file, pages, ...(pages > 120 && tapa ? {tapa} : {})}}); touch('n', n.id); }
}
function mediaHTML(n){
  const f = n.file, nm = esc((f.name||'').replace(/\.[a-z0-9]{2,4}$/i,'') || (f.kind==='pdf' ? 'Documento' : 'Audio'));
  const st = `left:${n.x}px;top:${n.y}px;--r:${(n.r ?? tilt(n.id)*1.6)}deg`;
  const pinH = holdOf(n)==='pin', pe = pinH ? ' pinend' : '';
  const hold = (pinH ? ppin(n) : `<i class="tape" style="--tr:${tilt(n.id+'t')*2.5}deg"></i>`) + '<button class="ndel" aria-label="Despegar" title="Despegar">×</button>';
  if (f.kind==='pdf') return `<div class="sticky media pdf${pe} ${pdfForm(f)}" data-n="${esc(n.id)}" style="${st};${pdfVars(f)}" title="${esc(pdfTip(f))}">${hold}
    <div class="dw"><i class="de"></i><div class="msheet"><b class="mname">${nm}</b><span class="mlines"></span></div><span class="dl">${pdfLabel(f)}</span></div></div>`;
  return `<div class="sticky media audio${pe}" data-n="${esc(n.id)}" style="${st}">${hold}
    <div class="radio"><div class="grille"><span class="cone"></span></div>
      <div class="rpanel"><button class="mplay" aria-label="Reproducir" title="Reproducir"><svg viewBox="0 0 12 12" aria-hidden="true"><path class="pl" d="M3.5 2.2v7.6l6-3.8z"/><path class="pa" d="M3 2.2h2.2v7.6H3zM6.8 2.2H9v7.6H6.8z"/></svg></button>
        <span class="mtrack"><i></i></span><span class="mtime">0:00</span><span class="mknob"></span></div>
      <b class="mname">${nm}</b></div>
    <audio preload="metadata" ${DC.platform==='linux' ? `data-src="${esc(f.id)}"` : `src="${DC.fileUrl(f.id)}"`}></audio></div>`;
}
function toggleAudio(st){
  const a = st.querySelector('audio'); if (!a) return;
  document.querySelectorAll('.sticky.audio audio').forEach(o=>{ if (o !== a && !o.paused) o.pause(); });
  if (a.paused){ a.play().catch(()=>toast('No pude reproducir este audio')); } else a.pause();
}
const syncAudio = st => { const a = st.querySelector('audio'); if (!a) return; st.classList.toggle('playing', !a.paused);
  st.querySelector('.mtime').textContent = fmtTime(a.paused && !a.currentTime ? a.duration : a.currentTime);
  st.querySelector('.mtrack i').style.width = (a.duration ? a.currentTime / a.duration * 100 : 0) + '%'; };
['play','pause','timeupdate','loadedmetadata','ended'].forEach(ev=>$('desk').addEventListener(ev, e=>{ const st = e.target.closest?.('.sticky.audio'); if (st) syncAudio(st); if (ev==='ended'){ e.target.currentTime = 0; syncAudio(st); } }, true));
/* el visor de PDF del navegador no anda dentro de la app: dibujamos las hojas con pdf.js */
const PDFJS = 'lib/'; /* pdf.js 3.11.174, servido junto a la app */
let pdfLib = null;
function loadScript(src){ return new Promise((ok, no)=>{ const t = document.createElement('script'); t.src = src; t.onload = ok; t.onerror = ()=>no(new Error('No pude cargar el lector de PDF')); document.head.appendChild(t); }); }
function getPdfLib(){
  if (!pdfLib) pdfLib = (async()=>{ await loadScript(PDFJS + 'pdf.min.js'); await loadScript(PDFJS + 'pdf.worker.min.js'); const L = window.pdfjsLib; L.GlobalWorkerOptions.workerSrc = PDFJS + 'pdf.worker.min.js'; return L; })().catch(e=>{ pdfLib = null; throw e; });
  return pdfLib;
}
const PDFDOCS = new Map();
async function getPdf(fileId){
  if (!PDFDOCS.has(fileId)) PDFDOCS.set(fileId, (async()=>{ const L = await getPdfLib(); const buf = await (await fetch(DC.fileUrl(fileId))).arrayBuffer(); return L.getDocument({data:new Uint8Array(buf), isEvalSupported:false}).promise; })().catch(e=>{ PDFDOCS.delete(fileId); throw e; }));
  return PDFDOCS.get(fileId);
}
async function drawPdfPage(doc, n, cssW){
  const pg = await doc.getPage(n), v1 = pg.getViewport({scale:1}), dpr = Math.min(2, devicePixelRatio || 1), sc = cssW / v1.width;
  const v = pg.getViewport({scale: sc * dpr}), c = document.createElement('canvas'); c.width = Math.round(v.width); c.height = Math.round(v.height);
  c.style.width = cssW + 'px'; c.style.aspectRatio = v1.width + '/' + v1.height;
  await pg.render({canvasContext:c.getContext('2d'), viewport:v}).promise; return c;
}
const THUMBS = new Map();
async function pdfThumb(n){
  if (THUMBS.has(n.file.id)) return;
  THUMBS.set(n.file.id, '');
  try{ const doc = await getPdf(n.file.id); THUMBS.set(n.file.id + ':pages', doc.numPages); const c = await drawPdfPage(doc, 1, 150);
    if (c.width > c.height) THUMBS.set(n.file.id + ':ap', 1); THUMBS.set(n.file.id + ':tapa', coverHex(c)); THUMBS.set(n.file.id, c.toDataURL('image/jpeg', .82)); keepPages(n.file.id);
    document.querySelectorAll(`.sticky.pdf[data-n]`).forEach(el=>{ const o = S.notes.get(el.dataset.n); if (o?.file?.id === n.file.id) paintPdfThumb(el, o); });
  }catch(e){ console.warn(e); }
}
/* el color de la contratapa: el del borde de la tapa, un poco más oscuro */
function coverHex(c){
  const k = document.createElement('canvas'); k.width = k.height = 1; const x = k.getContext('2d', {willReadFrequently:true}); x.drawImage(c, 0, 0, Math.max(1, c.width*.08), c.height, 0, 0, 1, 1);
  return '#' + [...x.getImageData(0, 0, 1, 1).data].slice(0, 3).map(v=>Math.round(v*.62).toString(16).padStart(2, '0')).join('');
}
function paintPdfThumb(el, n){
  const f = n.file, u = THUMBS.get(f.id); if (!u) return;
  const sh = el.querySelector('.msheet'); if (!sh || sh.querySelector('.mthumb')) return;
  const im = new Image(); im.className = 'mthumb'; im.alt = ''; im.src = u; sh.prepend(im); sh.classList.add('hasthumb'); if (THUMBS.get(f.id + ':ap')) sh.classList.add('ap');
  const d = pdfForm(f); if (!el.classList.contains(d)){ el.classList.remove('d1', 'd2', 'd3', 'd4'); el.classList.add(d); }
  if (d==='d4') pdfVars(f).split(';').forEach(v=>el.style.setProperty(...v.split(':'))); el.querySelector('.dl').innerHTML = pdfLabel(f); el.title = pdfTip(f);
}
/* ---------- Volver a la fuente ---------- */
const fileRef = f => ({id:f.id, name:String(f.name||'').slice(0,80), size:+f.size||0});
const srcName = s => `Pág. ${+s.p||1} · ${(s.f?.name||'PDF').replace(/\.pdf$/i,'')}`;
function goSrc(s){
  if (!s) return; const n = S.notes.get(s.n);
  if (s.p || s.f){ if (n?.file?.kind==='pdf' || s.f?.id) showPdf(s.n, s); else toast('Ese PDF ya no está en el corcho'); return; }
  if (n?.img) showPhoto(s.n, s.r); else toast('La foto original ya no está en el corcho');
}
$('desk').addEventListener('click', e=>{ const b = e.target.closest('.srcchip'); if (!b) return; e.preventDefault(); e.stopPropagation(); goSrc(S.notes.get(b.closest('.sticky')?.dataset.n)?.cut); }, true);
$('ed').addEventListener('click', e=>{ if (e.target.closest('[data-gosrc]')){ const s = cur?.src; commit(); goSrc(s); } else if (e.target.closest('[data-hist]')){ const id = cur?.id; commit(); histDlg(id); } });

/* ---------- Texto del PDF: elegir un tramo y hacerlo ficha ---------- */
async function pdfText(doc, n, W, sheet){
  const pg = await doc.getPage(n), sc = W / pg.getViewport({scale:1}).width, tc = await pg.getTextContent(); if (!sheet.isConnected || !tc.items.length) return;
  const t = document.createElement('div'); t.className = 'pdftext'; t.style.setProperty('--scale-factor', sc); sheet.appendChild(t);
  await window.pdfjsLib.renderTextLayer({textContentSource:tc, container:t, viewport:pg.getViewport({scale:sc}), textDivs:[]}).promise;
}
const tidyPdf = t => t.replace(/\u00ad/g,'').replace(/(\p{Ll})-[ \t]*\r?\n\s*(?=\p{Ll})/gu,'$1').replace(/\s+/g,' ').trim();
/* título: la primera frase si es corta; si no, las primeras palabras */
function quoteTitle(t){ const m = t.match(/^(.{4,60}?)[.:;!?](?=\s|$)/u); return t.length <= 60 ? t : m ? m[1] : cutAt(t, 48).trim().replace(/[,;:]$/,'') + '…'; }
function quoteParts(t){ const T = quoteTitle(t), out = []; if (t===T) return [[T, '']]; let rest = t, i = 1; while (rest){ const h = i===1 ? T : `${T} (${i})`, b = cutAt(rest, MAX - h.length); out.push([h, b.trim()]); rest = rest.slice(b.length).trimStart(); i++; } return out; }
/* un texto suelto (nota adhesiva, anotador) hecho fichas: el primer renglón, si es corto, es el título */
function textParts(t){
  t = t.trim(); const m = t.match(/^([^\n]{1,60})\n+([^]+)$/); if (!m) return quoteParts(t);
  const T = m[1].trim(), out = []; let r = m[2].trim(), i = 1; while (r){ const h = i===1 ? T : `${T} (${i})`, b = cutAt(r, MAX - h.length - 1); out.push([h, b.trim()]); r = r.slice(b.length).trimStart(); i++; } return out;
}
function textCards(t, at = {}){
  const sh = $('board') && onSheet() ? bscope() : null, now = Date.now(), made = [], ends = [], put_ = Number.isFinite(at.x), code = +nextCode(); let prev = null;
  textParts(t).forEach(([h, b], i)=>{
    const xy = put_ ? {x:Math.round(at.x + (i%4)*GX), y:Math.round(at.y + Math.floor(i/4)*GY)} : sh ? freeSpot() : null, zt = zFront() + i;
    const c = {id:newId('c'), code:String(code + i), links:prev ? [prev.id] : [], ...(prev ? {from:prev.id} : {}), text:join(h, b), ...(fileV() ? {file:fileV()} : {}), stack:view() || INBOX, font:P.font, paper:at.paper || P.paper, ink:P.ink, rule:P.rule, ...(xy && !sh ? {bx:xy.x, by:xy.y, zt, ...(at.cg ? {cg:at.cg} : {})} : {}), created:now + i, updated:now}; put('c', c);
    let end = c.id; if (sh){ end = newId('n'); put('n', {id:end, ref:c.id, pl:1, text:'', scope:sh, x:xy.x, y:xy.y, ...(at.cg ? {cg:at.cg} : {}), zt, created:now, updated:now}); }
    if (prev && $('board')) put('t', {id:newId('t'), a:ends.at(-1), b:end, color:by(THREADS, P.thread).id, arrow:1, updated:now});
    made.push(c); ends.push(end); prev = c; });
  return {made, ends};
}
const NOTE_PAPER = {amarilla:'amarilla', rosa:'rosa', verde:'verde', celeste:'celeste', naranja:'salmon'};
/* la nota se vuelve ficha en el mismo lugar, con sus hilos */
function noteToCard(id){
  const n = S.notes.get(id); if (!n?.text?.trim()) return; lastRec = 0; const now = Date.now(), {made, ends} = textCards(n.text, {x:n.x, y:n.y, cg:n.cg, paper:NOTE_PAPER[n.color]});
  [...S.threads.values()].forEach(t=>{ if (t.a===id || t.b===id) put('t', {...t, a:t.a===id ? ends[0] : t.a, b:t.b===id ? ends[0] : t.b, updated:now}); });
  drop('n', id); sfx('paper'); render(); toast(made.length===1 ? `La nota ahora es la ficha ${made[0].code}` : `La nota ahora son ${made.length} fichas unidas`, undo);
}
function pdfQuote(d, box, id, file){
  const bar = document.createElement('div'); bar.className = 'quotebar'; bar.hidden = true; bar.innerHTML = '<button data-q></button><button data-c>Copiar</button>'; d.appendChild(bar); let Q = null;
  const read = () => { Q = null; bar.hidden = true; const s = getSelection(); if (!s.rangeCount || s.isCollapsed || d.classList.contains('cutting')) return; const g = s.getRangeAt(0), sheet = (g.startContainer.nodeType===1 ? g.startContainer : g.startContainer.parentElement)?.closest?.('.pdfpage'); if (!sheet || !box.contains(sheet)) return;
    const text = tidyPdf(s.toString()); if (text.length < 2) return; const all = [...g.getClientRects()].filter(r=>r.width > 1 && r.height > 3), P = sheet.getBoundingClientRect(), rs = [];
    for (const r of all){ if (r.top < P.top-2 || r.bottom > P.bottom+2 || r.height > P.height*.3) continue; const l = rs[rs.length-1]; if (l && Math.abs(l.t - r.top) < r.height*.5 && r.left - l.r < r.height*1.5){ l.r = Math.max(l.r, r.right); l.l = Math.min(l.l, r.left); l.b = Math.max(l.b, r.bottom); } else rs.push({l:r.left, t:r.top, r:r.right, b:r.bottom}); }
    const f = v => Math.round(v*1e4)/1e4; Q = {text, p:[...box.querySelectorAll('.pdfpage')].indexOf(sheet)+1, rs:rs.slice(0,40).map(r=>[f((r.l-P.left)/P.width), f((r.t-P.top)/P.height), f((r.r-r.l)/P.width), f((r.b-r.t)/P.height)])};
    const k = quoteParts(text).length; bar.querySelector('[data-q]').textContent = k===1 ? 'Hacer ficha' : `Hacer ${k} fichas`; bar.querySelector('[data-q]').disabled = k > 8; bar.querySelector('[data-q]').title = k > 8 ? 'Es muy largo: elegí un tramo más corto' : '';
    bar.hidden = false; const L = all[all.length-1] || g.getBoundingClientRect(), V = box.getBoundingClientRect(), y = L.bottom + 10; bar.style.top = Math.min(y, V.bottom - bar.offsetHeight - 8) + 'px'; bar.style.left = Math.max(8, Math.min(innerWidth - bar.offsetWidth - 8, L.right - bar.offsetWidth/2)) + 'px'; };
  const clear = () => { const had = !bar.hidden; bar.hidden = true; if (had) getSelection().removeAllRanges(); Q = null; return had; };
  const up = e => { if (!bar.contains(e.target)) setTimeout(read, 0); }, sc = () => { bar.hidden = true; };
  document.addEventListener('pointerup', up); document.addEventListener('keyup', up); box.addEventListener('scroll', sc, {passive:true});
  /* con el dedo la selección se ajusta con las manijas del sistema, sin pointerup: se lee cuando se queda quieta */
  let sT = 0; const sel = () => { if (!lastTouch) return; clearTimeout(sT); sT = setTimeout(()=>{ if (d.isConnected) read(); }, 350); }; document.addEventListener('selectionchange', sel);
  bar.addEventListener('pointerdown', e=>e.preventDefault());
  bar.addEventListener('click', async e=>{ if (!Q) return; const q = Q; if (e.target.closest('[data-c]')){ try{ await navigator.clipboard.writeText(q.text); toast('Texto copiado'); }catch(_){ toast('No pude copiar; probá con Ctrl+C'); return; } clear(); return; }
    if (!e.target.closest('[data-q]')) return; clear(); quoteCards(id, file, q); });
  return {clear, end(){ clearTimeout(sT); document.removeEventListener('selectionchange', sel); document.removeEventListener('pointerup', up); document.removeEventListener('keyup', up); }};
}
function quoteCards(id, file, q){
  const src = S.notes.get(id), now = Date.now(), sc = src?.scope || bscope(), shq = S.sheets.has(sc) ? sc : null, k = [...S.cards.values()].filter(c=>c.src?.n===id).length, el = document.querySelector(`.sticky[data-n="${CSS.escape(id||'')}"]`);
  const x0 = src ? src.x + (el?.offsetWidth || 170) + 40 : 60, y0 = src ? src.y : 60; let prev = null, code = +nextCode(); lastRec = 0; const made = [];
  quoteParts(q.text).forEach(([t,b], i)=>{ const j = k + i, c = {id:newId('c'), code:String(code + i), links:prev ? [prev.id] : [], ...(prev ? {from:prev.id} : {}), text:join(t, b), stack:homeOf(sc), ...(src?.ws ? {ws:src.ws} : {}), font:P.font, paper:P.paper, ink:P.ink, rule:P.rule,
      src:{n:id, p:q.p, f:fileRef(file), rs:q.rs}, bx:Math.round(x0 + Math.floor(j/4)*250), by:Math.round(y0 + (j%4)*158), zt:now+i, created:now+i, updated:now};
    let pn = null; if (shq){ pn = {id:newId('n'), ref:c.id, pl:1, text:'', scope:shq, bx:c.bx, by:c.by, zt:now+i, ...(src?.ws ? {ws:src.ws} : {}), created:now, updated:now}; put('n', pn); delete c.bx; delete c.by; }
    put('c', c); made.push(c); if (pn){ if (prev) put('t', {id:newId('t'), a:quoteCards.pn, b:pn.id, color:by(THREADS, P.thread).id, arrow:1, ...(src?.ws ? {ws:src.ws} : {}), updated:now}); quoteCards.pn = pn.id; }
    else if (prev) put('t', {id:newId('t'), a:prev.id, b:c.id, color:by(THREADS, P.thread).id, arrow:1, ...(src?.ws ? {ws:src.ws} : {}), updated:now}); prev = c; });
  sfx('paper'); render(); toast(made.length===1 ? `Ficha ${made[0].code} creada al lado del PDF` : `${made.length} fichas creadas al lado del PDF`, ()=>{ made.forEach(c=>{ [...S.notes.values()].filter(n=>n.ref===c.id).forEach(n=>{ [...S.threads.values()].filter(t=>t.a===n.id||t.b===n.id).forEach(t=>drop('t', t.id)); drop('n', n.id); }); [...S.threads.values()].filter(t=>t.a===c.id||t.b===c.id).forEach(t=>drop('t', t.id)); drop('c', c.id); }); render(); });
}

/* ---------- Historial de una ficha ---------- */
let HB = null; const HIST_MAX = 20;
const histOf = id => S.hist.get(id)?.v || [];
function histSet(id, v){ if (v.length){ S.hist.set(id, {id, v:v.slice(-HIST_MAX), updated:Date.now()}); } else S.hist.delete(id); touch('h', id); }
function histAdd(id, e){ const v = histOf(id), l = v[v.length-1]; if (!e.text.trim() || l?.text===e.text) return false; histSet(id, [...v, {t:e.t||Date.now(), text:e.text, ...(e.marks?.length ? {marks:e.marks} : {})}]); return true; }
/* una versión por sesión de edición: la ficha tal como estaba al abrirla */
function histTick(){ if (!HB || HB.id !== cur?.id) return; if (cur.text !== HB.text){ if (!HB.on) HB.on = histAdd(HB.id, HB); } else if (HB.on){ histSet(HB.id, histOf(HB.id).slice(0,-1)); HB.on = false; } }
/* fichas borradas para siempre: su historial se va con ellas */
function histSweep(){ for (const id of [...S.hist.keys()]) if (!S.cards.has(id) && !S.trash.has(id)){ S.hist.delete(id); touch('h', id); } }
/* tramos de a que no están en b, por palabras */
function wordDiff(a, b){
  const A = [...a.matchAll(/\S+/g)], B = b.match(/\S+/g) || [], n = A.length, m = B.length, D = Array.from({length:n+1}, ()=>new Uint16Array(m+1));
  for (let i=n-1;i>=0;i--) for (let j=m-1;j>=0;j--) D[i][j] = A[i][0]===B[j] ? D[i+1][j+1]+1 : Math.max(D[i+1][j], D[i][j+1]);
  const out = []; let i = 0, j = 0; while (i < n){ if (j < m && A[i][0]===B[j]){ i++; j++; } else if (j < m && D[i][j+1] >= D[i+1][j]) j++; else { const s = A[i].index, e = s + A[i][0].length, l = out[out.length-1]; if (l && l.k===i-1){ l.e = e; l.k = i; } else out.push({s, e, k:i, c:'verde'}); i++; } } return out.map(({s,e,c})=>({s,e,c}));
}
function histDlg(id){
  const c0 = S.cards.get(id); if (!c0) return; let i = histOf(id).length-1; if (i < 0) return;
  $('hdlg')?.remove(); const d = document.createElement('div'); d.id = 'hdlg'; d.className = 'sheetbox';
  const close = () => { d.remove(); document.removeEventListener('keydown', k, true); };
  const k = e => { if (e.key==='Escape'){ e.preventDefault(); e.stopPropagation(); close(); } else if (e.key==='ArrowUp' || e.key==='ArrowDown'){ e.preventDefault(); e.stopPropagation(); const n = histOf(id).length; i = Math.max(0, Math.min(n-1, i + (e.key==='ArrowUp' ? 1 : -1))); paint(); d.querySelector('.hv[aria-pressed=true]')?.focus(); } };
  const paint = () => { const c = S.cards.get(id), V = histOf(id), v = V[i]; if (!c || !v) return close(); const diff = wordDiff(split(v.text)[1], split(c.text)[1]), ln = len(v.text) - len(c.text), top = d.querySelector('.hlist')?.scrollTop || 0;
    d.innerHTML = `<div class="xpanel hpanel" role="dialog" aria-label="Versiones anteriores"><h2>Versiones anteriores</h2><div class="hcols"><div class="hlist">${V.map((x,j)=>`<button class="hv" data-i="${j}" aria-pressed="${j===i}"><b>${esc(fmtFull(x.t))}</b><small>${nf(len(x.text))} caracteres</small></button>`).reverse().join('')}</div>
      <div class="hsee">${cardHTML({...c, src:null, pinned:false, text:v.text, marks:diff}).replace(' draggable="true"','').replace('tabindex="0"','tabindex="-1"').replace('role="button"','')}<p class="xhint">${diff.length ? 'En verde, lo que decía y hoy no está.' : 'Todo lo que decía sigue en la ficha.'} ${ln===0 ? '' : ln > 0 ? `Tenía ${nf(ln)} caracteres más.` : `Tenía ${nf(-ln)} caracteres menos.`}</p></div></div>
      <div class="xb"><span class="xst"></span><button class="tb" data-x>Cerrar</button><button class="tb main" data-back>Volver a esta versión</button></div></div>`;
    d.querySelector('.hlist').scrollTop = top; const f = d.querySelector('.hsee .face'); f && fit(f, 2.2, .45); };
  d.addEventListener('click', e=>{ const b = e.target.closest('button'); if (e.target===d || b?.hasAttribute('data-x')) return close(); if (b?.dataset.i){ i = +b.dataset.i; paint(); return; } if (b?.hasAttribute('data-back')){ const v = histOf(id)[i]; close(); histBack(id, v); } });
  document.addEventListener('keydown', k, true); document.body.appendChild(d); paint();
}
function histBack(id, v){
  const c = S.cards.get(id); if (!c || !v) return; const was = {text:c.text, marks:c.marks||[]};
  const set = o => { lastRec = 0; const n = {...(cur?.id===id ? cur : S.cards.get(id)), text:o.text, marks:o.marks||[], updated:Date.now()}; put('c', n); if (cur?.id===id){ cur = n; HB = {id, text:n.text, marks:n.marks, t:n.updated, on:false}; fill(); paintEditor(); } render(); };
  histAdd(id, {t:c.updated, ...was}); set(v); sfx('paper'); toast('Volviste a la versión del ' + fmtFull(v.t), ()=>set(was));
}

function showPdf(id, go){
  let n = S.notes.get(id); const gone = n?.file?.kind!=='pdf'; if (gone){ if (!go?.f?.id) return; n = {file:{...go.f, kind:'pdf'}}; }
  const url = DC.fileUrl(n.file.id);
  const d = document.createElement('div'); d.className = 'lightbox pdfbox';
  d.innerHTML = `<div class="pdfstack" tabindex="-1"><p class="pdfwait">Abriendo el PDF…</p></div>
    <div class="lbacts"><span class="pdfname"></span>
      <span class="zoom pdfz"><button data-z="-1" aria-label="Alejar" title="Alejar">−</button><button data-z="0" class="pzl" title="Ajustar al ancho">100%</button><button data-z="1" aria-label="Acercar" title="Acercar">+</button></span>
      <button class="tb" data-cut aria-pressed="false" title="Recortar una zona y pegarla en el corcho como imagen">${CUT_IC}Recortar</button><a class="tb" href="${url}" target="_blank" rel="noopener" title="Abrir el PDF con el visor del sistema"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>Abrir afuera</a><button class="tb lbx" data-x aria-label="Cerrar" title="Cerrar (Esc)"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>`;
  const nameIt = () => { const e = d.querySelector('.pdfname'); e.textContent = [n.file.name, pdfPages(n.file) ? pagesTxt(pdfPages(n.file)) : '', n.file.size ? fmtSize(n.file.size) : ''].filter(Boolean).join(' · '); e.title = e.textContent; }; nameIt();
  const box = d.querySelector('.pdfstack'), ZS = [.5,.67,.8,1,1.25,1.5,2,2.5,3];
  let zi = 3, doc = null, gen = 0, went = false;
  const close = () => { gen++; quote.end(); d.remove(); document.removeEventListener('keydown', k); };
  const k = e => { if (e.key==='Escape'){ if (!quote.clear()) close(); } else if ((e.ctrlKey||e.metaKey) && /^[+=]$/.test(e.key)){ e.preventDefault(); zoom(1); } else if ((e.ctrlKey||e.metaKey) && e.key==='-'){ e.preventDefault(); zoom(-1); } else if ((e.ctrlKey||e.metaKey) && e.key==='0'){ e.preventDefault(); zoom(0); } };
  async function paint(){
    if (!doc) return; const my = ++gen, W = Math.round(Math.min(860, box.clientWidth - 32) * ZS[zi]);
    d.querySelector('.pzl').textContent = Math.round(ZS[zi]*100) + '%';
    const ratio = box.scrollHeight > box.clientHeight ? box.scrollTop / (box.scrollHeight - box.clientHeight) : 0;
    const sheets = [];
    for (let i = 1; i <= doc.numPages; i++){ const sh = document.createElement('div'); sh.className = 'pdfpage'; sh.style.width = W + 'px'; const pg = await doc.getPage(i), v = pg.getViewport({scale:1}); sh.style.aspectRatio = v.width + '/' + v.height; sheets.push(sh); if (my !== gen) return; }
    box.replaceChildren(...sheets); box.classList.toggle('wide', ZS[zi] > 1);
    box.scrollTop = ratio * (box.scrollHeight - box.clientHeight);
    const at = go ? Math.max(0, Math.min(sheets.length-1, (+go.p||1)-1)) : 0, first = go && !went;
    if (first){ went = true; const sh = sheets[at], y = Math.min(...(go.rs?.length ? go.rs.map(r=>r[1]) : [go.r?.[1] ?? 0])); box.scrollTop = Math.max(0, sh.offsetTop - box.offsetTop + y*sh.offsetHeight - (y > .05 ? 110 : 16)); }
    /* primero la hoja que se está mirando, después las vecinas */
    const see = first ? at : Math.max(0, sheets.findIndex(x=>x.offsetTop - box.offsetTop + x.offsetHeight > box.scrollTop)), order = sheets.map((_,i)=>i).sort((a,b)=>Math.abs(a-see)-Math.abs(b-see) || a-b);
    for (const i of order){ if (my !== gen) return; const c = await drawPdfPage(doc, i+1, W); if (my !== gen) return; const lab = document.createElement('span'); lab.className = 'pdfnum'; lab.textContent = `${i+1} / ${doc.numPages}`; sheets[i].replaceChildren(c, lab);
      if (go && i===at) for (const r of go.rs?.length ? go.rs : go.r ? [go.r] : []){ const m = document.createElement('i'); m.className = go.rs?.length ? 'pdfmark' : 'pdfmark zone'; [['left',0],['top',1],['width',2],['height',3]].forEach(([k,j])=>m.style[k] = (+r[j]||0)*100 + '%'); sheets[i].appendChild(m); }
      cut.paint(i); await pdfText(doc, i+1, W, sheets[i]).catch(e=>console.warn(e)); }
  }
  const zoom = dir => { const nz = dir===0 ? 3 : Math.max(0, Math.min(ZS.length-1, zi + dir)); if (nz === zi) return; zi = nz; paint(); };
  d.addEventListener('click', e=>{ const zb = e.target.closest('[data-z]'); if (zb){ zoom(+zb.dataset.z); return; } if (e.target===d || e.target.closest('[data-x]')) close(); });
  box.addEventListener('wheel', e=>{ if (!(e.ctrlKey||e.metaKey)) return; e.preventDefault(); zoom(e.deltaY < 0 ? 1 : -1); }, {passive:false});
  d.pz = {get:()=>ZS[zi], end:z=>{ let b = 0; ZS.forEach((v,i)=>{ if (Math.abs(Math.log(v/z)) < Math.abs(Math.log(ZS[b]/z))) b = i; }); if (b !== zi){ zi = b; paint(); } }, view:box};
  box.addEventListener('dblclick', e=>{ if (e.target.closest('.pdfpage') && !e.target.closest('.pdftext span')) zoom(zi > 3 ? 0 : 1); });
  const cut = makeCutter(d, id, '.pdfpage', (i, r)=>cutPdf(doc, i, r)); d.cut = cut; if (gone) d.querySelector('[data-cut]').hidden = true;
  const quote = pdfQuote(d, box, id, n.file);
  document.addEventListener('keydown', k); document.body.appendChild(d); box.focus({preventScroll:true});
  (async()=>{ try{ doc = await getPdf(n.file.id); THUMBS.set(n.file.id + ':pages', doc.numPages); nameIt(); if (d.isConnected) paint(); }catch(e){ console.warn(e); box.innerHTML = '<p class="pdfwait">No pude abrir este PDF acá.</p>'; } })();
  return d;
}
function showPhoto(id, zone){
  const n = S.notes.get(id); if (!n?.img) return;
  const d = document.createElement('div'); d.className = 'lightbox';
  const fr = n.frame||'polaroid', ar = (n.img.w||4)/(n.img.h||3), arr = fr==='polaroid' ? 1 : ar, vh = Math.round(1000/arr);
  /* la ampliación muestra la foto entera; las anotaciones quedan sobre la parte que se ve en el corcho */
  const cw = ar > arr ? arr/ar : 1, ch = ar > arr ? 1 : ar/arr;
  const vis = v => `left:${v.x*100}%;top:${v.y*100}%;width:${v.w*100}%;height:${v.h*100}%`;
  const crop = `left:${(1-cw)*50}%;top:${(1-ch)*50}%;width:${cw*100}%;height:${ch*100}%`;
  d.innerHTML = `<div class="lbview"><figure class="f-${fr} full"><div class="lbhost" style="--ar:${ar}"><img src="${DC.fileUrl(n.img.id)}" alt="" draggable="false"><svg class="gink" style="${crop}" viewBox="0 0 1000 ${vh}" preserveAspectRatio="none" aria-hidden="true"><g>${(n.ink||[]).map((st,i)=>strokeSVG(st, i, 2.4)).join('')}</g></svg><i class="lbvis" style="${vis(viewOf(n))}"></i><div class="mpins" data-n="${esc(id)}">${mpinsHTML(n)}</div></div></figure></div><input class="lbcap" maxlength="60" placeholder="Escribí un epígrafe…" aria-label="Epígrafe" autocomplete="off">
    <div class="lbacts">${n.cut ? `<button class="tb" data-src title="${n.cut.p ? 'Abrir el PDF en esa página' : 'Ver la foto original'}">${IC.open}${n.cut.p ? 'Ver en el PDF' : 'Ver original'}</button>` : ''}<button class="tb" data-an>${IC.pen}Anotar</button><button class="tb" data-cut aria-pressed="false" title="Recortar una zona y pegarla en el corcho como otra foto">${CUT_IC}Recortar</button><button class="tb" data-fit aria-pressed="false" title="Elegir qué parte de la foto se ve en el corcho, sin perder el resto">${FRAME_IC}Encuadrar</button><button class="tb" data-pins aria-pressed="false" title="Clavar chinches sobre la foto para tender hilos desde un punto"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4.5"/><path d="M12 12.5V21"/></svg>Chinches</button><button class="tb lbhand" data-hand aria-pressed="false" aria-label="Mover la foto" title="Mover la foto (o mantené Espacio)"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v18M3 12h18M12 3l-2.5 2.5M12 3l2.5 2.5M12 21l-2.5-2.5M12 21l2.5-2.5M3 12l2.5-2.5M3 12l2.5 2.5M21 12l-2.5-2.5M21 12l-2.5 2.5"/></svg></button><span class="zoom pdfz"><button data-z="-1" aria-label="Alejar" title="Alejar">−</button><button data-z="0" class="pzl" title="Ajustar a la pantalla">100%</button><button data-z="1" aria-label="Acercar" title="Acercar (o la rueda del mouse)">+</button><button class="zreal" data-real aria-pressed="false">Tamaño real</button></span><button class="tb" data-fr aria-pressed="${fr==='polaroid'}" title="${fr==='polaroid' ? 'En el corcho lleva marco de polaroid, con lugar para el epígrafe. Tocá para sacarlo' : 'Ponerle marco de polaroid en el corcho, con lugar para el epígrafe'}"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="3" width="16" height="18" rx="1"/><path d="M7 6h10v9H7z"/></svg><span>Marco<span class="nm"> polaroid</span></span></button><button class="tb lbx" data-x aria-label="Cerrar" title="Cerrar (Esc)"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>`;
  const cap = d.querySelector('.lbcap'), view = d.querySelector('.lbview'), host = d.querySelector('.lbhost'), im = host.querySelector('img');
  cap.value = n.text || '';
  cap.addEventListener('input', ()=>{ const o = S.notes.get(id); if (o) put('n', {...o, text:cap.value, updated:Date.now()}); });
  cap.addEventListener('keydown', e=>{ e.stopPropagation(); if (e.key==='Enter' || e.key==='Escape'){ e.preventDefault(); cap.blur(); } });
  /* zoom: 1 = un pixel de la foto por pixel de pantalla; null = ajustada. Si no entra, se arrastra para recorrerla */
  let zm = null, pan = null, space = false;
  const natW = () => im.naturalWidth || n.img.w || 800;
  d.cut = makeCutter(d, id, '.lbhost', (i, r)=>cutImg(im, r));
  if (zone){ const m = document.createElement('i'); m.className = 'pdfmark zone'; [['left',0],['top',1],['width',2],['height',3]].forEach(([q,j])=>m.style[q] = (+zone[j]||0)*100 + '%'); host.appendChild(m); }
  const label = () => { const w = host.offsetWidth; if (w) d.querySelector('.pzl').textContent = Math.round(w/natW()*100) + '%';
    const b = d.querySelector('[data-real]'); b.setAttribute('aria-pressed', zm === 1); b.title = zm !== 1 ? 'Ver la foto a su tamaño real (doble clic)' : 'Volver a verla entera en la pantalla (doble clic)'; };
  const setZm = (z, e) => {
    if (BD?.draw || BD?.tedit) return;
    document.querySelectorAll('.tnote').forEach(x=>x.blur());
    const r = host.getBoundingClientRect(), v0 = view.getBoundingClientRect();
    const px = e ? e.clientX : v0.left + v0.width/2, py = e ? e.clientY : v0.top + v0.height/2;
    const cl = v => Math.max(0, Math.min(1, v)), fx = r.width ? cl((px-r.left)/r.width) : .5, fy = r.height ? cl((py-r.top)/r.height) : .5;
    if (zm === null) host.dataset.fit = host.offsetWidth;
    zm = z; d.classList.toggle('real', z !== null); host.style.width = z !== null ? Math.round(natW()*z) + 'px' : '';
    const over = z !== null && (view.scrollWidth > view.clientWidth+1 || view.scrollHeight > view.clientHeight+1); d.classList.toggle('pan', over);
    if (!over) setHand(false);
    if (z !== null){ const q = host.getBoundingClientRect(), v = view.getBoundingClientRect(), tx = e ? px : v.left + v.width/2, ty = e ? py : v.top + v.height/2;
      view.scrollLeft += q.left + q.width*fx - tx; view.scrollTop += q.top + q.height*fy - ty; }
    label(); if (d.cut.on) d.cut.paint(); if (DRAW?.lb && DRAW.sel != null) paintSel();
  };
  d.pz = {get:()=>host.offsetWidth/natW(), set:(z, e)=>{ const lo = Math.min(1, fitW()/natW()); z <= lo*1.02 ? setZm(null, e) : setZm(Math.min(Math.max(4, lo*6), z), e); }, view};
  const fitW = () => { const w = host.style.width, c = d.classList.contains('real'); host.style.width = ''; d.classList.remove('real'); const f = host.offsetWidth; host.style.width = w; d.classList.toggle('real', c); return f; };
  const step = (dir, e, k=1.25) => { const cur = host.offsetWidth/natW(), lo = Math.min(1, fitW()/natW()), hi = Math.max(4, lo*6); let z = dir > 0 ? cur*k : cur/k;
    if ((cur-1)*(z-1) < 0) z = 1; z = Math.min(hi, z); if (dir < 0 && z <= lo*1.01) setZm(null, e); else if (Math.abs(z-cur) > .001) setZm(z, e); };
  const setHand = on => { d.classList.toggle('hand', on); d.querySelector('[data-hand]').setAttribute('aria-pressed', on); };
  view.addEventListener('wheel', e=>{ e.preventDefault(); if (e.deltaY) step(e.deltaY < 0 ? 1 : -1, e, Math.abs(e.deltaY) < 40 ? 1.06 : 1.2); }, {passive:false});
  view.addEventListener('pointerdown', e=>{ const an = !!DRAW?.lb, mid = e.button===1;
    if (!d.classList.contains('pan') || !e.target.closest('figure') || (e.button && !mid)) return;
    if (an ? !(mid || space || d.classList.contains('hand')) : (e.pointerType!=='mouse')) return;
    e.preventDefault(); e.stopPropagation(); pan = {id:e.pointerId, x:e.clientX, y:e.clientY, l:view.scrollLeft, t:view.scrollTop}; try{ view.setPointerCapture(e.pointerId); }catch(_){} d.classList.add('panning'); });
  view.addEventListener('pointermove', e=>{ if (pan?.id!==e.pointerId) return; view.scrollLeft = pan.l-(e.clientX-pan.x); view.scrollTop = pan.t-(e.clientY-pan.y); if (Math.hypot(e.clientX-pan.x, e.clientY-pan.y) > 4) pan.mv = true; });
  const panEnd = () => { if (!pan) return; if (pan.mv) d.panned = Date.now(); pan = null; d.classList.remove('panning'); };
  view.addEventListener('pointerup', panEnd); view.addEventListener('pointercancel', panEnd);
  im.addEventListener('load', label); setTimeout(label, 0);
  d.addEventListener('click', e=>{
    if (e.target.closest('[data-src]')){ closeLb(); goSrc(S.notes.get(id)?.cut); return; }
    if (e.target.closest('[data-fr]')){ const o = S.notes.get(id), to = (o.frame||'polaroid')==='polaroid' ? 'copia' : 'polaroid'; closeLb(); setFrame(id, to); render(); showPhoto(id); toast(to==='copia' ? (o.crop ? 'En el corcho va sin marco' : 'En el corcho va sin marco, con la foto entera') : 'En el corcho va con marco de polaroid'); return; }
    if (e.target.closest('[data-fit]')){ framing(!d.classList.contains('framing')); return; }
    if (e.target.closest('[data-pins], [data-an]')) framing(false);
    if (e.target.closest('[data-pins]')){ if (DRAW?.lb && DRAW.tool==='chinche') stopDraw(); else { if (!DRAW?.lb) lbDraw(); DRAW.tool = 'chinche'; paintPens(); } return; }
    if (e.target.closest('[data-an]')){ if (DRAW?.lb) stopDraw(); else lbDraw(); return; }
    if (e.target.closest('[data-real]')){ setZm(zm !== 1 ? 1 : null); return; }
    if (e.target.closest('[data-hand]')){ setHand(!d.classList.contains('hand')); return; }
    const zb = e.target.closest('[data-z]'); if (zb){ +zb.dataset.z ? step(+zb.dataset.z) : setZm(null); return; }
    if (DRAW?.lb || Date.now()-(d.panned||0) < 80) return;
    const mp = e.target.closest('.mpin'); if (mp){ pinMenu(id, mp.dataset.p, mp); return; }
    if (e.target===d || e.target===view || e.target.closest('[data-x]')) closeLb();
  });
  /* encuadrar: se corren los bordes y lo tapado queda en sombra */
  const framing = on => { if (d.classList.contains('framing') === on) return; if (on){ if (DRAW?.lb) stopDraw(); d.cut.set(false); }
    d.classList.toggle('framing', on); d.querySelector('[data-fit]').setAttribute('aria-pressed', on); host.querySelector('.frlay')?.remove(); if (!on) return;
    const L = document.createElement('div'); L.className = 'cutlay frlay'; L.innerHTML = `<div class="cutbox" data-g="m">${['nw','n','ne','e','se','s','sw','w'].map(g=>`<i data-g="${g}"></i>`).join('')}</div><div class="cutbar"><button data-ok>Listo</button><button data-all>Mostrar toda</button></div>`; host.appendChild(L); frPlace(viewOf(S.notes.get(id))); };
  d.framing = framing;
  const frPlace = v => { const b = host.querySelector('.frlay .cutbox'); if (b) b.style.cssText = vis(v); const i = host.querySelector('.lbvis'); if (i) i.style.cssText = vis(v); };
  const frSave = v => { const o = S.notes.get(id); if (!o) return; lastRec = 0; put('n', {...reframed(o, v), updated:Date.now()}); frPlace(viewOf(S.notes.get(id))); };
  host.addEventListener('pointerdown', e=>{ const h = d.classList.contains('framing') && e.target.closest('.frlay [data-g]'); if (!h || e.button) return; const o = S.notes.get(id); if (!o) return; e.preventDefault(); e.stopPropagation();
    const r = host.getBoundingClientRect(), v0 = viewOf(o), W = (photoW(o)-padOf(o))/v0.w; let v = null; d.classList.add('frdrag');
    const mv = ev => { if (ev.pointerId !== e.pointerId) return; v = pullView(v0, h.dataset.g, (ev.clientX-e.clientX)/r.width, (ev.clientY-e.clientY)/r.height, Math.min(1, Math.max(60/W, 30/r.width)), Math.min(1, Math.max(60/W*imgAR(o), 30/r.height))); frPlace(v); };
    const up = ev => { if (ev.pointerId !== e.pointerId) return; ['pointermove','pointerup','pointercancel'].forEach((t,j)=>document.removeEventListener(t, j ? up : mv)); d.classList.remove('frdrag'); d.panned = Date.now(); if (v) ev.type==='pointerup' ? frSave(v) : frPlace(v0); };
    document.addEventListener('pointermove', mv); document.addEventListener('pointerup', up); document.addEventListener('pointercancel', up); });
  host.addEventListener('click', e=>{ if (!d.classList.contains('framing')) return; e.stopPropagation(); if (e.target.closest('[data-ok]')) framing(false); else if (e.target.closest('[data-all]')) frSave(FULL); });
  const closeLb = () => { if (DRAW?.lb) stopDraw(); $('pinPop')?.remove(); d.remove(); setTimeout(render, 0); document.removeEventListener('keydown', k); document.removeEventListener('keyup', k); };
  const lbDraw = () => { startDraw(id, 'n', true); d.classList.add('annot'); d.querySelector('[data-an]').lastChild.textContent = 'Terminar'; };
  d.addEventListener('pointerdown', e=>{ if (!DRAW?.lb || e.button > 0) return; if (e.target.closest('.lbacts, .lbcap') || e.target===view) return;
    if (DRAW.tool==='chinche'){ e.preventDefault(); pinDown(e); return; } drawDown(e); });
  const pinDown = e => {
    if ($('pinPop')) return; const r = host.getBoundingClientRect(), at = ev => ({x:Math.round(Math.max(0, Math.min(1, (ev.clientX-r.left)/r.width))*1e4)/1e4, y:Math.round(Math.max(0, Math.min(1, (ev.clientY-r.top)/r.height))*1e4)/1e4});
    let el = e.target.closest('.mpin'), pid = el?.dataset.p, moved = false, last = null;
    if (!el){ if (!host.contains(e.target)) return; const o = S.notes.get(id); if ((o.pins||[]).length >= 60){ toast('Hasta 60 chinches por foto'); return; }
      pid = newId('p'); const V = viewOf(o), q = {id:pid, ...at(e), c:P.pinc||'rojo'};
      const out = q.x < V.x || q.x > V.x+V.w || q.y < V.y || q.y > V.y+V.h;
      put('n', {...o, pins:[...(o.pins||[]), q], updated:Date.now()}); if (out) toast('Esa parte no se ve en el corcho. Con Encuadrar la podés mostrar');
      refreshLbPins(); el = host.querySelector(`.mpin[data-p="${pid}"]`); }
    const mv = ev => { if (!moved && Math.hypot(ev.clientX-e.clientX, ev.clientY-e.clientY) < 4) return; moved = true; last = at(ev); el.style.left = last.x*100 + '%'; el.style.top = last.y*100 + '%'; };
    const up = () => { document.removeEventListener('pointermove', mv); document.removeEventListener('pointerup', up); document.removeEventListener('pointercancel', up); if (moved) savePin(id, pid, last); else pinMenu(id, pid, el); };
    document.addEventListener('pointermove', mv); document.addEventListener('pointerup', up); document.addEventListener('pointercancel', up);
  };
  d.addEventListener('pointermove', e=>{ if (!BD || e.pointerId !== BD.id) return; if (BD.draw) drawPt(e); else if (BD.tedit) teditMove(e); });
  d.addEventListener('pointerup', e=>endBD(e));
  d.addEventListener('dblclick', e=>{ if (!DRAW?.lb){ if (e.target.closest('figure')) setZm(zm === null ? 1 : null, e); return; } const t = e.target.closest('.inkt'); if (t){ e.preventDefault(); DRAW.sel = +t.dataset.i; editTxt(DRAW.sel); } });
  function k(e){ if (e.target.closest?.('input, textarea')) return; const up = e.type==='keyup';
    if (e.key===' ' && !e.target.closest?.('button')){ e.preventDefault(); space = !up; d.classList.toggle('space', space); return; }
    if (up) return;
    if (e.key==='Escape') d.classList.contains('framing') ? framing(false) : closeLb();
    else if (/^[+=]$/.test(e.key)){ e.preventDefault(); step(1); } else if (e.key==='-'){ e.preventDefault(); step(-1); } else if (e.key==='0'){ e.preventDefault(); setZm(null); } }
  document.addEventListener('keydown', k); document.addEventListener('keyup', k);
  document.body.appendChild(d);
  d.closeLb = closeLb; d.lbDraw = lbDraw;
  return d;
}
function setHold(id, hold){ const n = S.notes.get(id); if (!n) return;
  const gone = hold==='tape' ? [...S.threads.values()].filter(t=>t.a===id || t.b===id) : [];
  gone.forEach(t=>{ gone.push(...dropLabelThreads(t.id)); drop('t', t.id); });
  put('n', {...n, hold, updated:Date.now()}); render();
  if (gone.length) toast(gone.length===1 ? 'Ahora va con cinta: corté su hilo' : `Ahora va con cinta: corté ${gone.length} hilos`, ()=>{ put('n', {...S.notes.get(id), hold:'pin', updated:Date.now()}); gone.forEach(x=>put('t', {...x, updated:Date.now()})); render(); }); }
function delNote(id){ const old = S.notes.get(id); if (!old) return;
  const el = document.querySelector(`.sticky[data-n="${id}"]`); const tx = el?.querySelector('.ntext'); if (tx){ tx.onblur = null; tx.contentEditable = 'false'; } if (document.activeElement?.isContentEditable) document.activeElement.blur();
  lastRec = 0; const gone = cutThreads(id), keep = !old.ring && !old.ref && (old.img || old.file || old.text?.trim() || gone.length); if (keep) trashIt('n', old, {th:gone}); else drop('n', id); sfx('tape'); if (el && !matchMedia('(prefers-reduced-motion: reduce)').matches){ el.classList.add('peel'); el.style.pointerEvents = 'none'; setTimeout(()=>{ el.remove(); render(); }, 320); } else { el?.remove(); render(); } toast(old.ring ? 'Saqué la argolla. Las fichas siguen en su lugar' : (old.img ? 'Foto despegada' : old.file ? 'Documento despegado' : 'Nota despegada') + (keep ? '. Queda en la papelera' : ''), undo); }
const CMATS = [{id:'kraft',name:'Kraft'},{id:'negro',name:'Cartulina negra'},{id:'blanco',name:'Cartulina blanca'}];
const PENS = [{id:'negro',name:'Negro',hex:'#1c1a18'},{id:'rojo',name:'Rojo',hex:'#c8261b'},{id:'azul',name:'Azul',hex:'#1f4fa8'},{id:'verde',name:'Verde',hex:'#1f7a3d'},{id:'blanco',name:'Tiza',hex:'#f4efe6'}];
const PSIZE = [{id:'fino',w:2.6,name:'Fino'},{id:'grueso',w:6.5,name:'Grueso'},{id:'resaltador',w:16,name:'Resaltador'}];
function strokePath(pts){
  if (!pts?.length) return '';
  if (pts.length < 3) return `M${pts[0][0]},${pts[0][1]} L${(pts[1]||pts[0])[0]+.1},${(pts[1]||pts[0])[1]+.1}`;
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 1; i < pts.length - 1; i++){ const mx = (pts[i][0]+pts[i+1][0])/2, my = (pts[i][1]+pts[i+1][1])/2; d += ` Q${pts[i][0]},${pts[i][1]} ${mx},${my}`; }
  const l = pts[pts.length-1]; return d + ` L${l[0]},${l[1]}`;
}
const tFS = (st, mult=1) => (st.fs || (st.s==='fino' ? 22 : 32)) * mult;
/* figuras a mano: dos puntos y un trazo apenas irregular */
const SHAPES = [{id:'linea',name:'Línea',d:'M4 19L20 5'},{id:'flecha',name:'Flecha',d:'M4 19L19 6M11.5 5.500L19.500 5.500L19 13.500'},{id:'doble',name:'Flecha doble',d:'M5 18.500L19 5.500M12.500 5L19.500 5L19 12M5 11.500L4.500 19L12 18.500'},{id:'recta',name:'Recuadro',d:'M4 6.500L20 5.800L20.300 18L4.300 18.500Z'},{id:'ovalo',name:'Óvalo',d:'M12 5.500C17.500 5.500 20.500 8.500 20.500 12S17.500 18.500 12 18.500S3.500 15.500 3.500 12S6.500 5.500 12 5.500Z'},{id:'triangulo',name:'Triángulo',d:'M12 4.500L20.500 19L3.500 18.700Z'}];
/* líneas y flechas: cv [a lo largo, de costado] guarda el punto medio de la curva en proporción al largo, así acompaña al mover los extremos */
const isLn = st => /^(linea|flecha|doble)$/.test(st.f);
function midOf(st){ const dx = st.x2-st.x1, dy = st.y2-st.y1, [t, n] = st.cv || [0, 0]; return [(st.x1+st.x2)/2 + dx*t - dy*n, (st.y1+st.y2)/2 + dy*t + dx*n]; }
function bendTo(st, [x, y], tol){ const dx = st.x2-st.x1, dy = st.y2-st.y1, LL = dx*dx + dy*dy || 1, ux = x-(st.x1+st.x2)/2, uy = y-(st.y1+st.y2)/2, r = v => Math.round(v*1000)/1000, n = (uy*dx - ux*dy)/LL; return {cv: Math.abs(n)*Math.sqrt(LL) < tol ? null : [r((ux*dx + uy*dy)/LL), r(n)]}; }
function shapePaths(st, w){
  const {x1:a, y1:b, x2:c, y2:d} = st, L = Math.hypot(c-a, d-b) || 1, q = Math.min(L*.02, w*.9), f = v => Math.round(v*10)/10, P_ = (...p) => p.map(f).join(','), x = Math.min(a,c), y = Math.min(b,d), X = Math.max(a,c), Y = Math.max(b,d), mx = (x+X)/2, my = (y+Y)/2;
  if (st.f==='recta') return [`M${P_(x,y)} L${P_(X+q*.5,y-q*.7)} L${P_(X-q*.4,Y+q*.4)} L${P_(x+q*.7,Y-q*.3)} Z`];
  if (st.f==='triangulo') return [`M${P_(mx,y)} L${P_(X,Y)} L${P_(x,Y-q*.8)} Z`];
  if (st.f==='ovalo'){ const k = .5523, rx = (X-x)/2, ry = (Y-y)/2; return [`M${P_(mx,y)} C${P_(mx+rx*k+q,y-q*.4, X,my-ry*k, X,my)} S${P_(mx+rx*k,Y, mx,Y)} S${P_(x,my+ry*k+q*.5, x,my)} S${P_(mx-rx*k,y+q*.4, mx,y)} Z`]; }
  const nx = -(d-b)/L, ny = (c-a)/L, bow = Math.min(L*.018, w*1.2), md = st.cv && midOf(st), qx = md ? 2*md[0]-(a+c)/2 : (a+c)/2+nx*bow, qy = md ? 2*md[1]-(b+d)/2 : (b+d)/2+ny*bow, out = [`M${P_(a,b)} Q${P_(qx,qy)} ${P_(c,d)}`], H = Math.min(L*.45, 9 + w*2.6);
  const u = Math.min(.4, H*.7/L), at = t => [(1-t)**2*a + 2*t*(1-t)*qx + t*t*c, (1-t)**2*b + 2*t*(1-t)*qy + t*t*d], [ex, ey] = at(1-u), [sx, sy] = at(u), ang = md ? Math.atan2(d-ey, c-ex) : Math.atan2(d-b, c-a), ang0 = md ? Math.atan2(b-sy, a-sx) : ang+Math.PI;
  const head = (px, py, t) => out.push(`M${P_(px-Math.cos(t-.5)*H, py-Math.sin(t-.5)*H)} L${P_(px,py)} L${P_(px-Math.cos(t+.46)*H*.96, py-Math.sin(t+.46)*H*.96)}`);
  if (st.f==='flecha' || st.f==='doble') head(c, d, ang); if (st.f==='doble') head(a, b, ang0); return out;
}
const inkW = (st, mult) => Math.round(by(PSIZE, st.s).w*mult*(st.z||1)*100)/100;
const dashOf = (st, w) => st.d ? ` stroke-dasharray="${(w*1.7+2).toFixed(1)} ${(w*2.1+4).toFixed(1)}"` : '';
function shapeInner(st, mult){ const w = inkW(st, mult), ps = shapePaths(st, w), h = st.s==='resaltador' ? ' hlr' : ''; return ps.map((d,j)=>`<path d="${d}" stroke="${by(PENS, st.c).hex}" stroke-width="${w}" stroke-linejoin="round" class="ink${h}"${j ? '' : dashOf(st, w)}/>`).join('') + `<path class="shh" d="${ps.join(' ')}" stroke-width="${Math.max(w, 16*(st.z||1)*mult)}"/>`; }
const strokeSVG = (st, i, mult=1) => { const pen = by(PENS, st.c), w = inkW(st, mult);
  if (st.k==='s') return `<g class="inks" data-i="${i}">${shapeInner(st, mult)}</g>`;
  if (st.k==='t') return `<text x="${st.x}" y="${st.y}" fill="${pen.hex}" class="inkt" data-i="${i}" font-size="${tFS(st, mult)}"${st.rot ? ` transform="rotate(${st.rot} ${st.x} ${st.y})"` : ''}>${esc(st.v)}</text>`; return `<path d="${strokePath(st.p)}" stroke="${pen.hex}" stroke-width="${w}" class="ink ${st.s==='resaltador' ? 'hlr' : ''}"${dashOf(st, w)}/>`; };
let DRAW = null;
function cartonHTML(g){
  const pin = c => `<i class="gpin ${c}"></i>`;
  return `<div class="carton m-${esc(g.mat||'kraft')}" data-g="${esc(g.id)}" data-pc="${by(THREADS, g.pin||'roja').hex}" style="left:${g.x}px;top:${g.y}px;width:${g.w}px;height:${g.h}px;--r:0deg">
    <svg class="gink" viewBox="0 0 ${g.w} ${g.h}" width="${g.w}" height="${g.h}" aria-hidden="true"><filter id="mk-${esc(g.id)}"><feTurbulence type="fractalNoise" baseFrequency=".9" numOctaves="1" seed="2"/><feDisplacementMap in="SourceGraphic" scale="1.6"/></filter><g filter="url(#mk-${esc(g.id)})">${(g.ink||[]).map((st,i)=>strokeSVG(st, i)).join('')}</g></svg>
    ${pin('tl')}${pin('tr')}${pin('bl')}${pin('br')}<button class="gname" title="Tocá para editar">${esc(g.name || 'Sin título')}</button><button class="gpen" title="Dibujar con fibrón" aria-label="Dibujar con fibrón"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14.5 4.5l5 5L9 20H4v-5z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M12.5 6.5l5 5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M4 20l2.5-.6L4.6 17.5z" fill="currentColor"/></svg></button><button class="gdel" title="Borrar cartón" aria-label="Borrar cartón"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg></button><span class="gres" title="Estirar"></span></div>`;
}
function newCarton(){
  const bd = $('board'); if (!bd) return;
  const r = bd.getBoundingClientRect(), w = Math.min(520, innerWidth - 60), h = 340;
  let x = Math.max(20, Math.round((-r.left + 40)/Z())), y = Math.max(20, Math.round((Math.max(0,-r.top) + 110)/Z()));
  const scope = bscope(), others = [...S.cartons.values()].filter(o=>(o.scope||INBOX)===scope);
  const boxes = [...others.map(o=>({x:o.x, y:o.y, w:o.w, h:o.h})), ...[...bd.querySelectorAll('.bi')].map(el=>({x:el.offsetLeft, y:el.offsetTop, w:el.offsetWidth, h:el.offsetHeight}))];
  const hit = (px,py) => boxes.some(o=>px < o.x + o.w + 20 && px + w + 20 > o.x && py < o.y + o.h + 20 && py + h + 20 > o.y);
  search: for (let yy = y; yy < y + 3000; yy += 40) for (let xx = x; xx < x + Math.max(600, bd.clientWidth - w); xx += 40) if (!hit(xx,yy)){ x = xx; y = yy; break search; }
  const g = {id:newId('g'), scope:bscope(), name:'', mat:'kraft', x, y, w, h, updated:Date.now()};
  put('g', g); render(); sfx('pin');
  requestAnimationFrame(()=>{ const el = document.querySelector(`.carton[data-g="${g.id}"] .gname`); if (el){ el.scrollIntoView({block:'nearest', inline:'nearest', behavior:'smooth'}); openGMenu(g.id, el); } });
}
function delCarton(id){
  if (!S.cartons.has(id)) return; lastRec = 0; trashCarton(id); render();
  toast('Cartón a la papelera. Las fichas quedan en el corcho', undo);
}
function trashCarton(id){
  const freed = [], th = cutThreads(id);
  for (const k of ['c','s','n']) for (const o of [...mapOf(k).values()]) if (o.cg===id){ const {cg, ...rest} = o; freed.push([k, o.id]); put(k, {...rest, updated:Date.now()}); }
  trashIt('g', S.cartons.get(id), {th, in_:freed.length ? {g:freed} : null});
}
/* la pila va a la papelera y lo de adentro queda un lugar más arriba; al recuperarla vuelve a juntarlo */
function trashPile(v){
  const st = S.stacks.get(v), to = upOf(v), t0 = Date.now(), here = o => { const {cg, bx, by:_, ln, up, ...r} = o; return {...r, updated:t0}; }, cs = cardsIn(v), ps = [...(tree().kids.get(v) || [])];
  cs.forEach(c=>put('c', {...here(c), stack:to})); ps.forEach(p=>put('s', {...here(p), ...(to!==INBOX ? {up:to} : {})}));
  const own = scopeOut(v, to, st.name); [...S.notes.values()].filter(n=>n.ref===v).forEach(n=>{ cutThreads(n.id); drop('n', n.id); });
  trashIt('s', st, {th:cutThreads(v), in_:{to, c:cs.map(c=>c.id), s:ps.map(p=>p.id)}}); return own;
}
function delPile(v){
  const st = S.stacks.get(v); if (!st) return; lastRec = 0; const at = view(), to = upOf(v), own = trashPile(v); sfx('crumple');
  if (at===v) location.hash = to===INBOX ? '' : to; else render();
  toast(`Pila “${st.name}” en la papelera${own ? '. Lo de su corcho quedó en otro corcho con ese nombre' : ''}`, ()=>{ undo(); if (at===v) location.hash = v; });
}
const drawMap = () => DRAW?.kind==='n' ? 'n' : 'g';
const drawObj = () => mapOf(drawMap()).get(DRAW?.id);
const drawHost = () => !DRAW ? null : DRAW.lb ? document.querySelector('.lightbox .lbhost') : DRAW.kind==='n' ? document.querySelector(`.sticky[data-n="${DRAW.id}"]`) : document.querySelector(`.carton[data-g="${DRAW.id}"]`);
function svgPt(svg, e){ const m = svg.getScreenCTM(); if (!m) return null; const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse()); return [Math.round(p.x*10)/10, Math.round(p.y*10)/10]; }
function saveInk(item){ lastRec = 0; const o = drawObj(); if (o) put(drawMap(), {...o, ink:[...(o.ink||[]), item], updated:Date.now()}); }
function drawDown(e){
    const host = drawHost();
  if (host && host.contains(e.target) && !e.target.closest('.srcchip, .gpin, .gdel, .gpen, .gname, .ndel, .ntext, .tnote')){
    e.preventDefault();
    const svgE = host.querySelector('.gink'), hnd = e.target.closest('.th'), txt = e.target.closest('.inkt, .inks');
    if (hnd || txt){
      const i = hnd ? DRAW.sel : +txt.dataset.i, st = drawObj()?.ink?.[i]; if (!st) return;
      DRAW.sel = i; paintSel(); const pt = svgPt(svgE, e);
      BD = {tedit:true, mode: hnd ? hnd.dataset.h : 'move', i, st:{...st}, p0:pt, host, id:e.pointerId}; try{ host.setPointerCapture?.(e.pointerId); }catch(_){} return;
    }
    if (DRAW.sel != null){ DRAW.sel = null; paintSel(); if (DRAW.tool==='texto') return; }
    if (DRAW.tool==='texto'){ placeText(e); return; }
    if (DRAW.tool==='forma'){ const pt = svgPt(svgE, e), kz = inkZ(); if (!pt) return; const st = {k:'s', f:DRAW.shape, c:DRAW.pen, s:DRAW.size, x1:pt[0], y1:pt[1], x2:pt[0], y2:pt[1], ...(DRAW.dash ? {d:1} : {}), ...(kz < 1 ? {z:kz} : {})}, g = document.createElementNS('http://www.w3.org/2000/svg','g'); g.setAttribute('class', 'inks'); svgE.querySelector('g').appendChild(g);
      BD = {draw:true, shape:g, host, st, id:e.pointerId}; try{ host.setPointerCapture?.(e.pointerId); }catch(_){} return; }
    const sv = host.querySelector('.gink g'), path = document.createElementNS('http://www.w3.org/2000/svg','path');
    const kz = inkZ(), st = {c:DRAW.pen, s:DRAW.size, p:[], ...(DRAW.dash ? {d:1} : {})}; if (kz < 1) st.z = kz; if (st.d) path.setAttribute('stroke-dasharray', dashOf(st, inkW(st, inkMult())).match(/"(.+)"/)[1]); path.setAttribute('class', 'ink' + (DRAW.size==='resaltador' ? ' hlr' : '')); path.setAttribute('stroke', by(PENS,st.c).hex); path.setAttribute('stroke-width', by(PSIZE,st.s).w * (DRAW.kind==='n' ? 2.4 : 1) * kz); sv.appendChild(path);
    BD = {draw:true, host, st, path, id:e.pointerId}; try{ host.setPointerCapture?.(e.pointerId); }catch(_){} drawPt(e); return;
  }
  if (!e.target.closest('#pens, .tnote')) stopDraw();
}
function setInk(i, patch){ lastRec = 0; const o = drawObj(); if (!o?.ink?.[i]) return; const ink = o.ink.map((x,j)=> j===i ? {...x, ...patch} : x); put(drawMap(), {...o, ink, updated:Date.now()}); }
const inkMult = () => DRAW?.kind==='n' ? 2.4 : 1;
/* con la foto ampliada, el fibrón y la letra conservan su tamaño en pantalla: permite detalle fino */
const inkZ = () => { if (!DRAW?.lb) return 1; const h = drawHost(), f = +h?.dataset.fit; return f && h.offsetWidth > f ? Math.max(.08, Math.round(f/h.offsetWidth*100)/100) : 1; };
function txtEl(i){ return drawHost()?.querySelector(`.gink :is(.inkt,.inks)[data-i="${i}"]`); }
function applyTxt(el, st){ if (st.k==='s'){ el.innerHTML = shapeInner(st, inkMult()); return; } el.setAttribute('x', st.x); el.setAttribute('y', st.y); el.setAttribute('font-size', tFS(st, inkMult())); if (st.rot) el.setAttribute('transform', `rotate(${st.rot} ${st.x} ${st.y})`); else el.removeAttribute('transform'); el.textContent = st.v; }
function paintSel(){
  const host = drawHost(); host?.querySelector('.tsel')?.remove(); $('pens').classList.toggle('tsel-on', DRAW?.sel != null);
  if (!host || DRAW?.sel == null) return; const el = txtEl(DRAW.sel), st = drawObj()?.ink?.[DRAW.sel]; if (!el || !st) return;
  $('pens').classList.toggle('ssel', st.k==='s');
  if (st.k==='s'){ const r = 7*inkMult()*inkZ(), g = document.createElementNS('http://www.w3.org/2000/svg','g'); g.setAttribute('class','tsel'); g.innerHTML = [[1,st.x1,st.y1],[2,st.x2,st.y2]].map(([n,x,y])=>`<circle class="th" data-h="p${n}" cx="${x}" cy="${y}" r="${r}"/>`).join('') + (isLn(st) ? (([x,y])=>`<circle class="th mid" data-h="mid" cx="${x}" cy="${y}" r="${r*.86}"><title>Curvar. Volvelo a la recta para enderezarla</title></circle>`)(midOf(st)) : ''); host.querySelector('.gink').appendChild(g); return; }
  const mz = inkMult()*inkZ(), b = el.getBBox(), pad = 6 * mz, r = 7 * mz;
  const x0 = b.x - pad, y0 = b.y - pad, x1 = b.x + b.width + pad, y1 = b.y + b.height + pad;
  const g = document.createElementNS('http://www.w3.org/2000/svg','g'); g.setAttribute('class','tsel'); if (st.rot) g.setAttribute('transform', `rotate(${st.rot} ${st.x} ${st.y})`);
  g.innerHTML = `<rect x="${x0}" y="${y0}" width="${x1-x0}" height="${y1-y0}" rx="${3*mz}"/><line x1="${(x0+x1)/2}" y1="${y0}" x2="${(x0+x1)/2}" y2="${y0-r*3}"/>`
    + `<circle class="th" data-h="rot" cx="${(x0+x1)/2}" cy="${y0-r*3}" r="${r}"><title>Girar</title></circle><rect class="th" data-h="size" x="${x1-r}" y="${y1-r}" width="${r*2}" height="${r*2}" rx="${r*.3}"><title>Tamaño</title></rect>`;
  host.querySelector('.gink').appendChild(g);
}
function teditMove(e){
  const b = BD, pt = svgPt(b.host.querySelector('.gink'), e); if (!pt) return; const st = b.st; let cur;
  if (b.mode==='mid') cur = bendTo(st, [midOf(st)[0] + pt[0]-b.p0[0], midOf(st)[1] + pt[1]-b.p0[1]], 6*inkMult()*inkZ());
  else if (st.k==='s' && b.mode!=='move') cur = shEnd(st, b.mode==='p1' ? 1 : 2, pt, e);
  else if (b.mode==='move'){ const dx = pt[0]-b.p0[0], dy = pt[1]-b.p0[1]; if (!b.moved && Math.hypot(dx,dy) < 2) return; if (st.k==='s'){ const r = v => Math.round(v*10)/10; cur = {x1:r(st.x1+dx), y1:r(st.y1+dy), x2:r(st.x2+dx), y2:r(st.y2+dy)}; } else cur = {x:Math.round((st.x+dx)*10)/10, y:Math.round((st.y+dy)*10)/10}; }
  else if (b.mode==='rot'){ const el = txtEl(b.i), bb = el.getBBox(), cx = bb.x + bb.width/2, cy = bb.y + bb.height/2; let a = Math.atan2(pt[1]-cy, pt[0]-cx) * 180/Math.PI + 90; a = Math.round(a); if (Math.abs(a) < 3) a = 0; cur = {rot:((a+540)%360)-180}; }
  else { const d0 = Math.hypot(b.p0[0]-st.x, b.p0[1]-st.y) || 1, d1 = Math.hypot(pt[0]-st.x, pt[1]-st.y); cur = {fs:Math.round(Math.max(DRAW?.lb ? 3 : 12, Math.min(140, tFS(st) * d1/d0))*10)/10}; }
  b.moved = true; b.cur = cur; const el = txtEl(b.i); if (el){ applyTxt(el, {...st, ...cur}); } const ob = drawObj(); if (ob?.ink?.[b.i]) ob.ink[b.i] = {...st, ...cur}; paintSel(); if (ob?.ink) ob.ink[b.i] = st;
}
function editTxt(i){
  const el = txtEl(i), st = drawObj()?.ink?.[i]; if (!el || !st || st.k==='s') return; const r = el.getBoundingClientRect();
  const inp = document.createElement('input'); inp.className = 'tnote'; inp.maxLength = 60; inp.value = st.v;
  const sc = drawHost().querySelector('.gink').getScreenCTM().a;
  Object.assign(inp.style, {left:r.left + 'px', top:r.top + 'px', color:by(PENS, st.c).hex, fontSize:(tFS(st, inkMult())*sc) + 'px'});
  el.style.opacity = '0'; document.body.appendChild(inp); setTimeout(()=>{ inp.focus(); inp.select(); }, 0);
  let done = false; const fin = ok => { if (done) return; done = true; const v = inp.value.trim(); inp.remove(); el.style.opacity = '';
    if (ok && v && v !== st.v){ setInk(i, {v}); applyTxt(el, {...st, v}); } paintSel(); };
  inp.addEventListener('keydown', ev=>{ if (ev.key==='Enter'){ ev.preventDefault(); fin(true); } if (ev.key==='Escape'){ ev.preventDefault(); fin(false); } ev.stopPropagation(); });
  inp.addEventListener('blur', ()=>fin(true));
}
function delTxt(i){ const o = drawObj(); if (!o?.ink?.[i]) return; put(drawMap(), {...o, ink:o.ink.filter((_,j)=>j!==i), updated:Date.now()}); DRAW.sel = null; repaintInk(); paintSel(); }
function repaintInk(){ const g = drawHost()?.querySelector('.gink g'); if (g) g.innerHTML = (drawObj()?.ink||[]).map((st,i)=>strokeSVG(st, i, inkMult())).join(''); }
/* con algo elegido, el color, el grosor y el punteado se le aplican */
function selInk(patch){ const i = DRAW?.sel; if (i == null) return; const st = drawObj()?.ink?.[i]; if (!st || (st.k==='t' && !patch.c)) return; setInk(i, patch); repaintInk(); paintSel(); }
$('desk').addEventListener('dblclick', e=>{ if (!DRAW) return; const t = e.target.closest('.inkt'); if (t && drawHost()?.contains(t)){ e.preventDefault(); DRAW.sel = +t.dataset.i; editTxt(DRAW.sel); } });
document.addEventListener('keydown', e=>{ if (!DRAW || DRAW.sel == null || e.target.closest?.('input, textarea') || e.target.isContentEditable) return;
  if (e.key==='Delete' || e.key==='Backspace'){ e.preventDefault(); delTxt(DRAW.sel); }
  if (e.key==='Enter'){ e.preventDefault(); editTxt(DRAW.sel); } });
function placeText(e){
  const host = drawHost(), svg = host.querySelector('.gink'), pt = svgPt(svg, e); if (!pt) return;
  const inp = document.createElement('input'); inp.className = 'tnote'; inp.maxLength = 60; inp.placeholder = 'Escribí…';
  const pen = by(PENS, DRAW.pen), kz = inkZ(), fs0 = Math.round((DRAW.size==='fino' ? 22 : 32) * kz * 10)/10, fs = fs0 * (DRAW.kind==='n' ? 2.4 : 1), fz = kz < 1 ? {fs:fs0} : {};
  const sc = svg.getScreenCTM().a;
  Object.assign(inp.style, {left:e.clientX + 'px', top:(e.clientY - fs*sc*.8) + 'px', color:pen.hex, fontSize:(fs*sc) + 'px'});
  document.body.appendChild(inp); setTimeout(()=>inp.focus(), 0);
  let done = false;
  const fin = ok => { if (done) return; done = true; const v = inp.value.trim(); inp.remove(); if (ok && v){ saveInk({k:'t', x:pt[0], y:pt[1], v, c:DRAW.pen, s:DRAW.size, ...fz}); const g = drawHost()?.querySelector('.gink g'); if (g) g.insertAdjacentHTML('beforeend', strokeSVG({k:'t', x:pt[0], y:pt[1], v, c:DRAW.pen, s:DRAW.size, ...fz}, (drawObj()?.ink?.length||1) - 1, inkMult())); } };
  inp.addEventListener('keydown', ev=>{ if (ev.key==='Enter'){ ev.preventDefault(); fin(true); } if (ev.key==='Escape'){ ev.preventDefault(); fin(false); } ev.stopPropagation(); });
  inp.addEventListener('blur', ()=>fin(true));
}
/* con Shift: líneas a 45° y figuras parejas */
function shEnd(st, end, pt, e){ let [x, y] = pt; const ox = end===1 ? st.x2 : st.x1, oy = end===1 ? st.y2 : st.y1; if (e.shiftKey){ let dx = x-ox, dy = y-oy; if (/linea|flecha|doble/.test(st.f)){ const L = Math.hypot(dx,dy), a = Math.round(Math.atan2(dy,dx)/(Math.PI/4))*Math.PI/4; x = ox+Math.cos(a)*L; y = oy+Math.sin(a)*L; } else { const m = Math.max(Math.abs(dx), Math.abs(dy)); x = ox+Math.sign(dx||1)*m; y = oy+Math.sign(dy||1)*m; } } const r = v => Math.round(v*10)/10; return end===1 ? {x1:r(x), y1:r(y)} : {x2:r(x), y2:r(y)}; }
function drawPt(e){
  if (BD?.shape){ const pt = svgPt(BD.host.querySelector('.gink'), e); if (!pt) return; Object.assign(BD.st, shEnd(BD.st, 2, pt, e)); BD.shape.innerHTML = shapeInner(BD.st, inkMult()); return; }
  if (BD?.host){ const pt = svgPt(BD.host.querySelector('.gink'), e); if (!pt) return; const l = BD.st.p[BD.st.p.length-1];
    if (l && Math.hypot(pt[0]-l[0], pt[1]-l[1]) < 1.5*(BD.st.z||1)) return; BD.st.p.push(pt); BD.path.setAttribute('d', strokePath(BD.st.p)); return; }
  const b = BD, el = b.cg; if (!el) return;
  // coordenadas locales del cartón (sin rotación ni zoom)
  const z = Z(), bd = $('board').getBoundingClientRect();
  const bx = (e.clientX - bd.left)/z - b.g.x, by_ = (e.clientY - bd.top)/z - b.g.y;
  const ang = -(parseFloat(getComputedStyle(el).getPropertyValue('--r'))||0) * Math.PI/180, cx = b.g.w/2, cy = b.g.h/2;
  const x = cx + (bx-cx)*Math.cos(ang) - (by_-cy)*Math.sin(ang), y = cy + (bx-cx)*Math.sin(ang) + (by_-cy)*Math.cos(ang);
  const pt = [Math.round(x*10)/10, Math.round(y*10)/10], l = b.st.p[b.st.p.length-1];
  if (l && Math.hypot(pt[0]-l[0], pt[1]-l[1]) < 1.5) return;
  b.st.p.push(pt); b.path.setAttribute('d', strokePath(b.st.p));
}
function startDraw(id, kind='g', lb=false){
  if (kind==='n' && !lb && S.notes.get(id)?.img){ const d = showPhoto(id); d?.lbDraw?.(); return; }
  DRAW = {id, kind, lb, pen:P.pen || 'negro', size:P.psize || 'grueso', tool:'fibron', shape:SHAPES.some(x=>x.id===P.shape) ? P.shape : 'flecha', dash:!!P.pdash};
  document.querySelectorAll('.drawing').forEach(x=>x.classList.remove('drawing'));
  drawHost()?.classList.add('drawing');
  $('board')?.classList.add('drawmode'); $('selbar').hidden = true; paintPens(); $('pens').hidden = false;
}
function stopDraw(){ const lbx = document.querySelector('.lightbox.annot'); if (lbx){ lbx.classList.remove('annot', 'pinning'); lbx.querySelector('[data-pins]')?.setAttribute('aria-pressed', 'false'); lbx.querySelector('.lbhost .tsel')?.remove(); const b = lbx.querySelector('[data-an]'); if (b) b.lastChild.textContent = 'Anotar'; } document.querySelectorAll('.tnote').forEach(x=>x.blur()); DRAW = null; document.querySelectorAll('.drawing').forEach(x=>x.classList.remove('drawing', 'shaping')); document.querySelectorAll('.gink .tsel').forEach(x=>x.remove()); $('board')?.classList.remove('drawmode'); $('pens').hidden = true; if (pendingRender) render(); }
function paintPens(){
  { const lbx = document.querySelector('.lightbox.annot'); if (lbx){ const on = DRAW?.tool==='chinche'; lbx.classList.toggle('pinning', on); lbx.querySelector('[data-pins]')?.setAttribute('aria-pressed', on); if (on && DRAW.sel != null){ DRAW.sel = null; paintSel(); } } }
  if (!DRAW) return; const T = DRAW.tool, ic = d => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`, sh = by(SHAPES, DRAW.shape), tb = (id, name, inner) => `<button class="ptool" data-tool="${id}" aria-pressed="${T===id}" title="${name}" aria-label="${name}">${inner}</button>`;
  drawHost()?.classList.toggle('shaping', T==='forma'); if (T!=='forma') DRAW.pop = false;
  $('penList').innerHTML = `<span class="pcols">${PENS.map(p=>`<button class="pen" data-pen="${p.id}" aria-pressed="${p.id===(T==='chinche' ? (P.pinc||'rojo') : DRAW.pen)}" title="${T==='chinche' ? 'Chinche' : 'Fibrón'} ${p.name.toLowerCase()}" style="--pc:${p.hex}"><i></i></button>`).join('')}</span>`
    + `<span class="pwell">${tb('fibron', 'Dibujar a mano', ic('M14.500 4.500l5 5L9 20H4v-5zM12.500 6.500l5 5'))}<span class="shw">${tb('forma', 'Líneas, flechas y figuras', ic(sh.d) + '<svg class="car" viewBox="0 0 10 10" aria-hidden="true"><path d="M2 3.500l3 3 3-3"/></svg>')}<span class="shpop" ${DRAW.pop ? '' : 'hidden'}>${SHAPES.map(x=>`<button class="ptool" data-sh="${x.id}" aria-pressed="${T==='forma' && x.id===DRAW.shape}" title="${x.name}" aria-label="${x.name}">${ic(x.d)}</button>`).join('')}</span></span>${tb('texto', 'Escribir a mano', '<b>Aa</b>')}${DRAW.lb ? tb('chinche', 'Clavar chinches', '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4.500"/><path d="M12 12.500V21"/></svg>') : ''}</span>`
    + `<span class="pwell">${PSIZE.map(z=>`<button class="psz" data-psz="${z.id}" aria-pressed="${z.id===DRAW.size}" title="${z.name}" aria-label="${z.name}"><i style="--w:${Math.min(z.w,12)}px"></i></button>`).join('')}<button class="psz" data-dash aria-pressed="${!!DRAW.dash}" title="Trazo punteado" aria-label="Trazo punteado"><i class="dsh"></i></button></span>`;
}
function openGMenu(id, anchor){
  closeTMenu(); const g = S.cartons.get(id), bd = $('board'); if (!g || !bd) return;
  const m = document.createElement('div'); m.className = 'tmenu gmenu';
  const r = bd.getBoundingClientRect(), a = anchor.getBoundingClientRect();
  m.style.left = (a.left - r.left + a.width/2)/Z() + 'px'; m.style.top = (a.bottom - r.top)/Z() + 'px'; m.style.transform = 'translate(-50%, 10px)';
  m.innerHTML = `<div class="trow"><input class="tlab" maxlength="40" placeholder="Título del cartón…" value="${esc(g.name||'')}" aria-label="Título del cartón"></div>`
    + `<div class="trow gpins"><span class="glbl">Chinches</span>${THREADS.map(x=>`<button class="dot" data-p="${x.id}" aria-label="Chinches ${x.name.toLowerCase()}" aria-pressed="${x.id===(g.pin||'roja')}" style="--c:${x.hex}"><i></i></button>`).join('')}</div>`
    + `<div class="trow gmats">${CMATS.map(x=>`<button class="gmat m-${x.id}" data-m="${x.id}" aria-pressed="${x.id===(g.mat||'kraft')}" title="${x.name}" aria-label="${x.name}"></button>`).join('')}<button class="cut">Borrar cartón</button></div>`
    + `<div class="trow gacts"><button class="gdraw" data-draw><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14.5 4.5l5 5L9 20H4v-5z"/><path d="M12.5 6.5l5 5"/></svg>Dibujar</button><button class="gdraw" data-lock aria-pressed="${!!g.lock}">${g.lock ? IC.unlock : IC.lock}<span>${g.lock ? 'Destrabar' : 'Trabar'}</span></button></div>`;
  const upd = patch => { put('g', {...S.cartons.get(id), ...patch, updated:Date.now()}); const el = document.querySelector(`.carton[data-g="${id}"]`); if (el){ const n = S.cartons.get(id); el.className = 'carton m-' + n.mat; el.querySelector('.gname').textContent = n.name || 'Sin título'; markLocks(); } };
  const inp = m.querySelector('.tlab');
  inp.addEventListener('input', ()=>upd({name:inp.value.trim().slice(0,40)}));
  inp.addEventListener('keydown', ev=>{ if (ev.key==='Enter' || ev.key==='Escape'){ ev.preventDefault(); m.remove(); } });
  m.onclick = ev => {
    const pb = ev.target.closest('[data-p]');
    if (pb){ upd({pin:pb.dataset.p}); const el = document.querySelector(`.carton[data-g="${id}"]`); if (el) el.dataset.pc = by(THREADS, pb.dataset.p).hex; drawThreads(); m.querySelectorAll('[data-p]').forEach(x=>x.setAttribute('aria-pressed', x===pb)); return; }
    const b = ev.target.closest('[data-m]');
    if (b){ upd({mat:b.dataset.m}); m.querySelectorAll('[data-m]').forEach(x=>x.setAttribute('aria-pressed', x===b)); }
    else if (ev.target.closest('.cut')){ m.remove(); delCarton(id); }
    else if (ev.target.closest('[data-draw]')){ m.remove(); startDraw(id); }
    else if (ev.target.closest('[data-lock]')){ const on = !S.cartons.get(id)?.lock; m.remove(); lastRec = 0; setObj('g', id, {lock:on}); sfx('pin'); toast(on ? 'Cartón trabado' : 'Destrabado', undo); }
  };
  bd.appendChild(m);
  const mr = m.getBoundingClientRect(), dx = Math.min(0, innerWidth - 8 - mr.right) || Math.max(0, 8 - mr.left);
  if (dx) m.style.left = (parseFloat(m.style.left) + dx) + 'px';
  inp.focus({preventScroll:true}); inp.select();
}
function gCorners(el){
  const bd = $('board'), r = bd.getBoundingClientRect();
  return [...el.querySelectorAll('.gpin')].map(p=>{ const a = p.getBoundingClientRect(); return {x:(a.left - r.left + a.width/2)/Z(), y:(a.top - r.top + a.height/2)/Z()}; });
}
const nearest = (pts, to) => pts.reduce((m,p)=>Math.hypot(p.x-to.x,p.y-to.y) < Math.hypot(m.x-to.x,m.y-to.y) ? p : m);
const anchorOf = (el, to) => el.classList.contains('carton') ? nearest(gCorners(el), to) : pinXY(el);
const endOf = x => x?.closest?.('.mpin:not(.off), .bi, .carton, .sticky.pinend, .tlabel.pinned');
const endId = el => el.dataset.p ? pinEnd(el.dataset.n, el.dataset.p) : el.dataset.id || el.dataset.g || el.dataset.n || (el.dataset.l ? lblEnd(el.dataset.t, el.dataset.l) : '');
function pinXY(el, r, z=Z()){
  const p = el.matches('.mpin') ? el : el.querySelector('.pin, .ppin, .lpin'), bd = $('board');
  if (!p || !bd) return {x: el.offsetLeft + el.offsetWidth/2, y: el.offsetTop + 3};
  const a = p.getBoundingClientRect(); r ||= bd.getBoundingClientRect();
  return {x: (a.left - r.left + a.width/2)/z, y: (a.top - r.top + a.height/2)/z};
}
const slackOf = t => Number.isFinite(t?.slack) ? Math.min(1, Math.max(0, t.slack)) : .5;
function ctrl(a, b, k=.5){ const d = Math.hypot(b.x-a.x, b.y-a.y); return {x:(a.x+b.x)/2, y:(a.y+b.y)/2 + Math.min(150*k, d*.36*k)}; }
function sag(a, b, k=.5){ const c = ctrl(a,b,k); return `M${a.x},${a.y} Q${c.x},${c.y} ${b.x},${b.y}`; }
/* el cartelito se desliza por el hilo */
const TGEOM = {}; let TLDRAG = null, TMV = null; const THIT = {};
/* cartelitos de un hilo: [{id, v, lp, pin}] (antes: label + lp) */
const labelsOf = t => Array.isArray(t?.labels) ? t.labels : (t?.label ? [{id:'l0', v:t.label, lp:Number.isFinite(t.lp) ? t.lp : .5}] : []);
function saveLabels(tid, arr){ const o = S.threads.get(tid); if (!o) return; const {label, lp, ...rest} = o; put('t', {...rest, labels:arr, updated:Date.now()}); }
function freeLp(arr){ for (const u of [.5,.3,.7,.2,.8,.4,.6,.15,.85]) if (arr.every(l=>Math.abs((l.lp ?? .5) - u) > .1)) return u; return .5; }
/* hilos que cuelgan de una chinche de cartelito: "hilo~cartelito" */
const lblEnd = (tid, lid) => tid + '~' + lid;
function dropLabelThreads(tid, lid){ const pre = lid ? lblEnd(tid, lid) : tid + '~'; const gone = [];
  for (const x of [...S.threads.values()]) if (S.threads.has(x.id) && (lid ? (x.a===pre || x.b===pre) : (x.a.startsWith?.(pre) || x.b.startsWith?.(pre)))){ gone.push(x); drop('t', x.id); gone.push(...dropLabelThreadsCollect(x.id)); }
  return gone; }
function dropLabelThreadsCollect(tid){ return dropLabelThreads(tid); }
function tlNearest(g, x, y){ let best = .5, bd = Infinity; for (let i=0;i<=80;i++){ const u = .06 + .88*i/80, v = 1-u; const px = v*v*g.a.x + 2*u*v*g.c.x + u*u*g.b.x, py = v*v*g.a.y + 2*u*v*g.c.y + u*u*g.b.y; const d = (px-x)**2 + (py-y)**2; if (d < bd){ bd = d; best = u; } } return best; }
$('desk').addEventListener('pointerdown', e=>{
  const lab = e.target.closest?.('.tlabel'); if (!lab || e.button !== 0) return;
  const t = S.threads.get(lab.dataset.t); if (!t || !TGEOM[t.id]) return;
  e.stopPropagation(); e.preventDefault();
  if (e.target.closest('.lpin')){ closeTMenu(); BD = {it:lab, pin:true, sx:e.clientX, sy:e.clientY, moved:false, id:e.pointerId}; return; }
  const lid = lab.dataset.l;
  const sx = e.clientX, sy = e.clientY; let moved = false;
  const mv = ev => { if (viewLocked() || (!moved && Math.hypot(ev.clientX-sx, ev.clientY-sy) < 5)) return;
    if (!moved){ moved = true; document.body.classList.add('tlsliding'); closeTMenu(); }
    const r = $('board').getBoundingClientRect(), x = (ev.clientX - r.left)/Z(), y = (ev.clientY - r.top)/Z() - 28;
    TLDRAG = {id:t.id, l:lid, u:tlNearest(TGEOM[t.id], x, y)}; drawThreads(); };
  const up = () => { document.removeEventListener('pointermove', mv); document.removeEventListener('pointerup', up);
    document.body.classList.remove('tlsliding');
    if (moved && TLDRAG){ const u = Math.round(TLDRAG.u*1000)/1000; TLDRAG = null; const o = S.threads.get(t.id); if (o) saveLabels(t.id, labelsOf(o).map(l=>l.id===lid ? {...l, lp:u} : l));
      const stop = ev => { ev.stopPropagation(); ev.preventDefault(); }; document.addEventListener('click', stop, {capture:true, once:true}); setTimeout(()=>document.removeEventListener('click', stop, {capture:true}), 50); }
    TLDRAG = null; };
  document.addEventListener('pointermove', mv); document.addEventListener('pointerup', up);
}, true);
/* pasar la punta de un hilo a otra chinche: sigue siendo el mismo hilo, con sus cartelitos, color, flecha y lo que cuelga de él */
let TARM = null;
const thHangs = (tid, root, seen = new Set()) => { if (tid===root) return true; if (seen.has(tid)) return false; seen.add(tid); const x = S.threads.get(tid); return !!x && [x.a, x.b].some(e=>String(e).includes('~') && thHangs(String(e).split('~')[0], root, seen)); };
const boardXY = e => { const r = $('board').getBoundingClientRect(); return {x:(e.clientX - r.left)/Z(), y:(e.clientY - r.top)/Z()}; };
const cornerAt = (el, p) => { if (!el.classList.contains('carton')) return undefined; const cs = gCorners(el); return cs.indexOf(nearest(cs, p)); };
/* qué punta queda cerca: 'a', 'b' o nada si se toca el medio del hilo */
function thSide(t, p){
  const g = TGEOM[t.id]; if (!g) return null;
  const da = Math.hypot(p.x-g.a.x, p.y-g.a.y), db = Math.hypot(p.x-g.b.x, p.y-g.b.y), d = Math.min(da, db);
  return d <= Math.min(64/Z(), Math.hypot(g.b.x-g.a.x, g.b.y-g.a.y)*.4) ? {s:da <= db ? 'a' : 'b', d} : null;
}
/* la chinche que hay debajo; los cartelitos del mismo hilo no cuentan */
const thUnder = (x, y, tid) => document.elementsFromPoint(x, y).map(endOf).find(el=>el && !(el.dataset.l && el.dataset.t===tid)) || null;
/* por qué no se puede atar ahí; vacío si se puede */
function thRefuse(t, s, to){
  const other = s==='a' ? t.b : t.a;
  if (to===other) return 'La otra punta ya está en esa chinche';
  if (String(to).includes('~') && thHangs(String(to).split('~')[0], t.id)) return 'Ese cartelito cuelga de este mismo hilo';
  if ([...S.threads.values()].some(x=>x.id!==t.id && ((x.a===to && x.b===other) || (x.b===to && x.a===other)))) return 'Ya hay un hilo entre esas dos';
  return '';
}
function retie(tid, s, over, p){
  const t = S.threads.get(tid); if (!t || !over) return false;
  const to = endId(over), c = cornerAt(over, p), ck = s + 'c'; if (!to || (t[s]===to && t[ck]===c)) return false;
  const no = t[s]===to ? '' : thRefuse(t, s, to); if (no){ toast(no); return false; }
  const o = {...t, [s]:to, updated:Date.now()}; delete o[ck]; if (c!==undefined) o[ck] = c;
  lastRec = 0; put('t', o); sfx('pin'); toast('Hilo pasado a otra chinche', undo); return true;
}
const gripsOff = () => { TARM = null; document.querySelectorAll('.tgrip').forEach(g=>g.remove()); };
function grip(tid, s, fija){
  const h = document.querySelector(`#threads .hit[data-t="${CSS.escape(tid)}"]`), t = S.threads.get(tid); if (!h || !t) return;
  const L = h.getTotalLength(), k = Math.min((fija ? 32 : 27)/Z(), L*.3), q = h.getPointAtLength(s==='a' ? k : L-k), g = document.createElement('button');
  g.className = 'tgrip' + (fija ? ' fija' : ''); g.dataset.t = tid; g.dataset.s = s; g.type = 'button'; g.title = 'Arrastrá la punta hasta otra chinche'; g.setAttribute('aria-label', g.title);
  g.style.cssText = `left:${q.x}px;top:${q.y}px;--tc:${by(THREADS, t.color).hex}`; $('board').appendChild(g);
}
const eatClick = () => { const stop = ev => { ev.stopPropagation(); ev.preventDefault(); }; document.addEventListener('click', stop, {capture:true, once:true}); setTimeout(()=>document.removeEventListener('click', stop, {capture:true}), 60); };
$('desk').addEventListener('pointermove', e=>{
  if (e.pointerType!=='mouse' || TMV) return; const old = document.querySelector('.tgrip:not(.fija)'), T = e.target;
  if (e.buttons || BD || DRAW || LASSO || viewLocked() || document.querySelector('.tmenu, .tgrip.fija')){ old?.remove(); return; }
  if (T===old) return; if (!T.classList?.contains('hit')){ old?.remove(); return; }
  const t = S.threads.get(T.dataset.t), n = t && thSide(t, boardXY(e)); if (old && n && old.dataset.t===t.id && old.dataset.s===n.s) return;
  old?.remove(); if (n) grip(t.id, n.s);
});
$('desk').addEventListener('pointerleave', ()=>document.querySelector('.tgrip:not(.fija)')?.remove());
$('desk').addEventListener('pointerdown', e=>{
  if (e.button || DRAW || LASSO || BD || !$('board')) return;
  if (TARM && !document.querySelector('.tgrip.on')) gripsOff();
  const g = e.target.closest?.('.tgrip'), h = g || e.target.closest?.('.hit'), t = h && S.threads.get(h.dataset.t), p = boardXY(e);
  /* con una punta elegida, el toque siguiente dice en qué chinche va */
  if (TARM && !g){ const arm = TARM, over = thUnder(e.clientX, e.clientY, arm.id); if (over){ e.stopPropagation(); e.preventDefault(); }
    const up = ev => { if (ev.pointerId!==e.pointerId) return; document.removeEventListener('pointerup', up, true); document.removeEventListener('pointercancel', up, true);
      if (ev.type!=='pointerup' || Math.hypot(ev.clientX-e.clientX, ev.clientY-e.clientY) > 8) return; if (over) eatClick(); gripsOff(); if (over && retie(arm.id, arm.s, over, p)) drawThreads(); };
    document.addEventListener('pointerup', up, true); document.addEventListener('pointercancel', up, true); return; }
  if (!t || viewLocked()) return;
  const n = g ? {s:g.dataset.s, d:99} : thSide(t, p); if (!n) return;
  /* encima de la chinche misma se tiende un hilo nuevo, como siempre */
  const hold = ev => { if (ev.touches.length < 2) ev.preventDefault(); }, free = () => { h.removeEventListener('touchmove', hold); document.removeEventListener('pointerup', free, true); document.removeEventListener('pointercancel', free, true); };
  /* en un trazo no vale touch-action: sin esto, el dedo desplaza el corcho */
  const holdOn = () => { h.addEventListener('touchmove', hold, {passive:false}); document.addEventListener('pointerup', free, true); document.addEventListener('pointercancel', free, true); };
  if (!g && n.d < 11){ const el = document.elementsFromPoint(e.clientX, e.clientY).map(endOf).find(x=>x && endId(x)===t[n.s]); if (!el) return;
    holdOn(); e.stopPropagation(); e.preventDefault(); closeTMenu(); BD = {it:el, pin:true, corner:cornerAt(el, p), sx:e.clientX, sy:e.clientY, moved:false, id:e.pointerId}; return; }
  holdOn(); e.stopPropagation(); e.preventDefault(); closeTMenu();
  let moved = false, over = null, raf = 0, last = e; const s = n.s, fija = g?.classList.contains('fija');
  const paint = () => { raf = 0; const q = boardXY(last), bd = $('board'); if (!bd || !S.threads.has(t.id)) return end();
    over = thUnder(last.clientX, last.clientY, t.id); const ok = over && (endId(over)===t[s] || !thRefuse(t, s, endId(over)));
    TMV.p = q; let ring = $('tring');
    if (ok){ const c = cornerAt(over, q), at = c===undefined ? pinXY(over) : gCorners(over)[c]; TMV.p = at; if (!ring){ ring = document.createElement('div'); ring.id = 'tring'; bd.appendChild(ring); } ring.style.left = at.x + 'px'; ring.style.top = at.y + 'px'; ring.style.setProperty('--tc', by(THREADS, t.color).hex); }
    else ring?.remove();
    drawThreads(); };
  const end = ev => { if (ev && ev.pointerId!==e.pointerId) return; document.removeEventListener('pointermove', mv, true); document.removeEventListener('pointerup', end, true); document.removeEventListener('pointercancel', end, true); document.removeEventListener('keydown', esc_, true); document.removeEventListener('touchstart', two, true);
    if (raf){ cancelAnimationFrame(raf); raf = 0; if (ev?.type==='pointerup') paint(); }
    document.body.classList.remove('thmoving'); $('tring')?.remove(); TMV = null;
    if (!moved){ if (fija && ev?.type==='pointerup'){ const on = !g.classList.contains('on'); document.querySelectorAll('.tgrip').forEach(x=>x.classList.remove('on')); g.classList.toggle('on', on); TARM = on ? {id:t.id, s} : null; if (on) toast('Ahora tocá la chinche nueva'); eatClick(); } return; }
    eatClick(); gripsOff(); if (ev?.type==='pointerup') retie(t.id, s, over, boardXY(ev)); if (pendingRender) render(); else drawThreads(); };
  const mv = ev => { if (ev.pointerId!==e.pointerId) return; if (!moved){ if (Math.hypot(ev.clientX-e.clientX, ev.clientY-e.clientY) < 5) return; moved = true; TMV = {id:t.id, s, p, hit:THIT[t.id]}; document.body.classList.add('thmoving'); document.querySelectorAll('.tgrip').forEach(x=>x.style.visibility = 'hidden'); }
    last = ev; raf ||= requestAnimationFrame(paint); };
  const esc_ = ev => { if (ev.key==='Escape'){ ev.stopPropagation(); ev.preventDefault(); end(); } }, two = ev => { if (ev.touches.length > 1) end(); };
  document.addEventListener('pointermove', mv, true); document.addEventListener('pointerup', end, true); document.addEventListener('pointercancel', end, true); document.addEventListener('keydown', esc_, true); document.addEventListener('touchstart', two, true);
}, true);
document.addEventListener('keydown', e=>{ if (e.key==='Escape' && !TMV && document.querySelector('.tgrip.fija')){ e.stopPropagation(); gripsOff(); } }, true);
/* sombras blandas sin filtros: mismos tonos que un desenfoque de 1.2, pero se dibujan muchísimo más rápido */
const SOFT_W = [[7.2, 0.0186], [5.8, 0.0298], [4.6, 0.0424], [3.6, 0.0475], [2.7, 0.0478], [1.8, 0.041], [0.9, 0.024]];
function softLine(d){ return `<g class="tsh" transform="translate(2,6)" fill="none" stroke="#000">${SOFT_W.map(([w,a])=>`<path d="${d}" stroke-width="${w}" stroke-opacity="${a}"/>`).join('')}</g>`; }
function softDisc(x, y, r){ return `<circle cx="${x}" cy="${y}" r="${r+3.6}" fill="url(#sd${r*10})"/>`; }
const SOFT_DEFS = Object.entries({90: [[0.4286, 0.4657], [0.4762, 0.4636], [0.5238, 0.4537], [0.5714, 0.4271], [0.619, 0.3915], [0.6667, 0.3089], [0.7143, 0.2106], [0.7619, 0.1434], [0.8095, 0.0652], [0.8571, 0.0246], [0.9048, 0.0106], [0.9524, 0.0023], [1.0, 0.0004]], 75: [[0.3514, 0.4657], [0.4054, 0.4631], [0.4595, 0.4536], [0.5135, 0.4261], [0.5676, 0.3864], [0.6216, 0.3088], [0.6757, 0.2089], [0.7297, 0.1374], [0.7838, 0.0652], [0.8378, 0.0243], [0.8919, 0.0098], [0.9459, 0.0023], [1.0, 0.0004]], 70: [[0.3208, 0.4657], [0.3774, 0.4631], [0.434, 0.4533], [0.4906, 0.4261], [0.5472, 0.3863], [0.6038, 0.3079], [0.6604, 0.2089], [0.717, 0.1374], [0.7736, 0.065], [0.8302, 0.0243], [0.8868, 0.0098], [0.9434, 0.0022], [1.0, 0.0004]], 65: [[0.2871, 0.4656], [0.3465, 0.4629], [0.4059, 0.4524], [0.4653, 0.4247], [0.5248, 0.3847], [0.5842, 0.3037], [0.6436, 0.2062], [0.703, 0.1362], [0.7624, 0.0628], [0.8218, 0.0238], [0.8812, 0.0097], [0.9406, 0.0021], [1.0, 0.0004]]}).map(([k,st])=>`<radialGradient id="sd${k}">${st.map(([o,a])=>`<stop offset="${o}" stop-color="#000" stop-opacity="${a}"/>`).join('')}</radialGradient>`).join('');
/* capas de hilos: cada pieza es un solo elemento y se cambia solo si su dibujo cambió */
const SVGNS = 'http://www.w3.org/2000/svg', PIECE = document.createElementNS(SVGNS, 'g');
function paintLayer(g, list){
  const old = g._h; g._h = list;
  if (!old || old.length !== list.length || g.childNodes.length !== list.length){ g.innerHTML = list.join(''); return; }
  const kids = g.childNodes;
  for (let i=0; i<list.length; i++) if (list[i] !== old[i]){ PIECE.innerHTML = list[i]; kids[i].replaceWith(PIECE.firstChild); }
}
function drawThreads(){
  const still = TMV?.geo; if (!still){ if (!XV) markLocks(); drawLines(); }
  const svg = $('threads'), bd = $('board'); if (!svg || !bd) return;
  const SW = bd.scrollWidth, SH = bd.scrollHeight; if (+svg.getAttribute('width') !== SW) svg.setAttribute('width', SW); if (+svg.getAttribute('height') !== SH) svg.setAttribute('height', SH);
  const br = bd.getBoundingClientRect(), bz = Z(), ends = new Set(); for (const t of S.threads.values()){ ends.add(t.a); ends.add(t.b); }
  const pos = still ? {...still.pos} : {}, corners = still ? still.corners : {}, pcs = still ? still.pcs : {};
  if (!still){ bd.querySelectorAll('.bi').forEach(el=>pos[el.dataset.id] = pinXY(el, br, bz)); bd.querySelectorAll('.sticky.pinend').forEach(el=>pos[el.dataset.n] = pinXY(el, br, bz));
  bd.querySelectorAll('.mpin').forEach(el=>pos[endId(el)] = pinXY(el, br, bz));
  bd.querySelectorAll('.carton').forEach(el=>{ const cs = gCorners(el); corners[el.dataset.g] = cs; pcs[el.dataset.g] = el.dataset.pc || '#c9241a'; pos[el.dataset.g] = {x:(cs[0].x+cs[3].x)/2, y:(cs[0].y+cs[3].y)/2, g:cs}; }); }
  const geo = TMV && !still ? {pos:{...pos}, corners, pcs} : null;
  const end = (p, other, ci) => p?.g ? (Number.isInteger(ci) && p.g[ci] ? p.g[ci] : nearest(p.g, other)) : p;
  let labels = '', out2 = '', knots2 = ''; const out = [], knots = [], loops = [];
  const grp = (t, h) => h ? `<g class="thr" data-t="${esc(t.id)}" style="--tc:${by(THREADS, t.color).hex}">${h}</g>` : '', hd = (id, h) => `<g class="hd" data-e="${esc(id)}">${h}</g>`;
  const lpins = [], lpc = {};
  let todo = [...S.threads.values()], progress = true;
  while (todo.length && progress){ progress = false; const later = [];
  for (const t of todo){
    if (!pos[t.a] || !pos[t.b]){ later.push(t); continue; }
    progress = true;
    const mv = TMV?.id===t.id ? TMV : null, pa = mv?.s==='a' ? mv.p : pos[t.a], pb = mv?.s==='b' ? mv.p : pos[t.b];
    const a = end(pa, end(pb, pa, t.bc), t.ac), b = end(pb, a, t.bc);
    const k = slackOf(t), col = by(THREADS, t.color).hex; let d = sag(a, b, k);
    const ls = labelsOf(t).filter(l=>(l.v||'').trim() || l.pin)
      .map(l=>({...l, u: TLDRAG?.id===t.id && TLDRAG.l===l.id ? TLDRAG.u : (Number.isFinite(l.lp) ? l.lp : .5)})).sort((x,y)=>x.u-y.u);
    const c = ctrl(a,b,k); TGEOM[t.id] = {a, b, c}; const busy = []; let lp_ = '';
    if (ls.length){
      const P = u => { const v = 1-u; return {x:v*v*a.x + 2*u*v*c.x + u*u*b.x, y:v*v*a.y + 2*u*v*c.y + u*u*b.y}; };
      const F = (s1, s2) => ({x:(1-s1)*(1-s2)*a.x + ((1-s1)*s2 + s1*(1-s2))*c.x + s1*s2*b.x, y:(1-s1)*(1-s2)*a.y + ((1-s1)*s2 + s1*(1-s2))*c.y + s1*s2*b.y + 4});
      d = `M${a.x},${a.y}`; let prev = 0;
      const dk = `color-mix(in srgb, ${col} 55%, #000)`;
      ls.forEach((l, i)=>{ const p = P(l.u), mx = p.x, my = p.y + 6, q = F(prev, l.u);
        d += ` Q${q.x},${q.y} ${mx},${my}`; prev = l.u;
        const sw = l.pin ? 0 : tilt(t.id + l.id)*2.5;
        busy.push({x:mx, y:my}); lp_ += `<ellipse cx="${mx}" cy="${my+.5}" rx="3.6" ry="3" fill="${col}" stroke="${dk}" stroke-width="1"/>`
               + `<path d="M${mx+2},${my+2} q4,4 3,9" stroke="${col}" stroke-width="1.8" fill="none" stroke-linecap="round"/>`;
        const loop = `<path d="M-1.5,6 L-3.6,-18 C-4.8,-27.5 4.8,-27.5 3.6,-18 L1.5,6" fill="none" stroke-linecap="round" stroke-linejoin="round"`;
        labels += `<div class="tlabel${l.pin ? ' pinned' : ''}" data-t="${esc(t.id)}" data-l="${esc(l.id)}" style="left:${mx}px;top:${my+22}px;--r:${sw}deg"><svg class="tloop" viewBox="-12 -30 24 40" aria-hidden="true">${loop} stroke="${dk}" stroke-width="2.8"/>${loop} stroke="${col}" stroke-width="1.9"/></svg><span>${esc(l.v||'')}</span>${l.pin ? `<i class="lpin${l.pc ? ' pc' : ''}" style="--pc:${pinHex(l, '#c9241a')}" title="Arrastrá para tender un hilo. Clic derecho: cambiar el color"></i>` : ''}</div>`;
        if (l.pin){ const id = lblEnd(t.id, l.id); pos[id] = {x:mx, y:my+22+21}; lpins.push(id); lpc[id] = pinHex(l, '#c9241a'); }
      });
      const q = F(prev, 1); d += ` Q${q.x},${q.y} ${b.x},${b.y}`; loops.push(grp(t, lp_));
    }
    const hi = `color-mix(in srgb, ${col} 45%, #fff)`, lo = `color-mix(in srgb, ${col} 60%, #000)`;
    const top = String(t.a).includes('~') || String(t.b).includes('~');
    const o = `${softLine(d)}`
         + `<path d="${d}" stroke="${lo}" stroke-width="3" fill="none" stroke-linecap="round"/>`
         + `<path d="${d}" stroke="${col}" stroke-width="2.1" fill="none" stroke-linecap="round"/>`
         + `<path d="${d}" stroke="${hi}" stroke-width="1" fill="none" stroke-dasharray="2 3" stroke-linecap="round" opacity=".8"/>`
         + (t.arrow ? arrowSVG(d, t.arrow, busy, col, lo, hi) : '');
    /* la zona de clic va siempre en la capa de abajo, para no tapar las chinches de los cartelitos */
    /* mientras se mueve una punta, el trazo tocado no se cambia: si se quita, el dedo se pierde */
    const hit = THIT[t.id] = mv?.hit || `<path class="hit" data-t="${esc(t.id)}" d="${d}" stroke="transparent" stroke-width="16" fill="none"/>`;
    let kn = '';
    for (const [e, o2] of [[a, b], [b, a]]){
      const ang = Math.atan2(o2.y - e.y, o2.x - e.x), kx = e.x + Math.cos(ang)*3, ky = e.y + 3 + Math.sin(ang)*2;
      kn += `<ellipse cx="${e.x}" cy="${e.y+4}" rx="4.2" ry="2.4" stroke="${lo}" stroke-width="1.6" fill="none"/>`
          + `<path d="M${kx},${ky} q${Math.cos(ang+1.2)*5},${Math.sin(ang+1.2)*5+3} ${Math.cos(ang+.5)*7},${Math.sin(ang+.5)*7+5}" stroke="${col}" stroke-width="1.3" fill="none" stroke-linecap="round"/>`;
    }
    out.push(hit); if (top){ out2 += grp(t, o); knots2 += grp(t, kn); } else { out.push(grp(t, o)); knots.push(grp(t, kn)); }
  }
  todo = later; }
  const head = (p, c, r=9.5) => `${softDisc(p.x+2, p.y+4, r-.5)}<circle cx="${p.x}" cy="${p.y}" r="${r}" fill="${c}"/><circle cx="${p.x}" cy="${p.y}" r="${r}" fill="url(#shine)"/>`;
  const gheads = Object.entries(corners).map(([id, ps])=>hd(id, ps.map(p=>head(p, pcs[id], 7.5)).join('')));
  const heads = still ? still.heads : [...gheads, ...[...bd.querySelectorAll('.bi:not(.hung)')].filter(el=>!el.dataset.cl || ends.has(el.dataset.id)).map(el=>{ const p = pos[el.dataset.id], c = el.querySelector('.pin')?.style.getPropertyValue('--pc') || '#d0241a';
    return hd(el.dataset.id, `${softDisc(p.x+2, p.y+4, 9)}<circle cx="${p.x}" cy="${p.y}" r="9.5" fill="${c}"/><circle cx="${p.x}" cy="${p.y}" r="9.5" fill="url(#shine)"/>`); })];
  const pheads = still ? [] : [...[...bd.querySelectorAll('.sticky.pinend')].filter(el=>{ const on = ends.has(el.dataset.n); el.classList.toggle('tied', on); return on; }).map(el=>hd(el.dataset.n, head(pos[el.dataset.n], el.querySelector('.ppin.pc')?.style.getPropertyValue('--pc') || '#c9241a', 8))),
    ...[...bd.querySelectorAll('.mpin')].filter(el=>{ const on = ends.has(endId(el)); el.classList.toggle('tied', on); return on && !el.classList.contains('off'); }).map(el=>hd(endId(el), head(pos[endId(el)], el.style.getPropertyValue('--pc'), 7)))];
  if (!svg.querySelector('#tmp')) svg.innerHTML = '<defs><filter id="soft" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="1.2"/></filter>' + SOFT_DEFS
    + '<radialGradient id="shine" cx="36%" cy="30%" r="70%"><stop offset="0" stop-color="#fff" stop-opacity=".95"/><stop offset=".12" stop-color="#fff" stop-opacity=".45"/><stop offset=".4" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".45"/></radialGradient></defs>'
    + '<g data-y="out"></g><g data-y="loops"></g><g data-y="knots"></g><g data-y="heads"></g><path id="tmp" fill="none" stroke-width="1.6" stroke-dasharray="5 4"/>';
  const ly = k => svg.querySelector(`[data-y="${k}"]`); paintLayer(ly('out'), out); paintLayer(ly('loops'), loops); paintLayer(ly('knots'), knots); const allHeads = still ? heads : [...heads, ...pheads]; if (!still) paintLayer(ly('heads'), allHeads);
  if (geo){ geo.heads = allHeads; TMV.geo = geo; }
  const tm = svg.querySelector('#tmp'); tm.removeAttribute('d'); tm.removeAttribute('stroke');
  let tl = $('tlabels'); if (!tl){ tl = document.createElement('div'); tl.id = 'tlabels'; bd.appendChild(tl); }
  const tied = new Set(lpins.filter(id=>ends.has(id)));
  const lheads = [...tied].map(id=>hd(id, head(pos[id], lpc[id] || '#c9241a', 7.5))).join('');
  const th = labels + (out2 || lheads ? `<svg class="tl2" width="${SW}" height="${SH}" aria-hidden="true">${out2}${knots2}${lheads}</svg>` : '');
  if (tl._h !== th || !tl.firstChild){ tl.innerHTML = th; tl._h = th; }
  tl.querySelectorAll('.tlabel.pinned').forEach(el=>el.classList.toggle('tied', tied.has(lblEnd(el.dataset.t, el.dataset.l))));
  if (TRACE && !XV) paintTrace();
}
const spoolSVG = c => `<svg viewBox="0 0 20 30" aria-hidden="true"><rect x="1" y="0" width="18" height="4" rx="1.5" fill="#c79a62"/><rect x="1" y="26" width="18" height="4" rx="1.5" fill="#a87c47"/>`
  + `<rect x="4" y="4" width="12" height="22" fill="${c}"/><rect x="4" y="4" width="12" height="22" fill="url(#spoolShade)"/>`
  + [7,10,13,16,19,22].map(y=>`<path d="M4 ${y} L16 ${y+1.4}" stroke="#0000002e" stroke-width=".7"/>`).join('') + '</svg>';
function paintThreadTools(){
  const el = $('thColors');
  el.innerHTML = '<svg width="0" height="0" style="position:absolute"><defs><linearGradient id="spoolShade" x1="0" x2="1"><stop offset="0" stop-color="#000" stop-opacity=".35"/><stop offset=".35" stop-color="#fff" stop-opacity=".25"/><stop offset=".6" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".4"/></linearGradient></defs></svg>'
    + THREADS.map(x=>`<button class="spool" data-v="${x.id}" title="Hilo ${x.name.toLowerCase()}" aria-label="Hilo ${x.name.toLowerCase()}" aria-pressed="${x.id===by(THREADS, P.thread).id}">${spoolSVG(x.hex)}</button>`).join('');
  const now = by(THREADS, P.thread), t = $('tTone'); t.innerHTML = spoolSVG(now.hex) + '<svg class="up" viewBox="0 0 16 16" aria-hidden="true"><path d="M3.500 10.500l4.500-4.500 4.500 4.500"/></svg>'; t.title = 'Color del hilo: ' + now.name.toLowerCase(); t.setAttribute('aria-label', t.title);
  el.onclick = e => { const b = e.target.closest('[data-v]'); if (b){ P.thread = b.dataset.v; savePrefs(); paintThreadTools(); trayPop(null); t.focus({preventScroll:true}); } };
}
/* lo que se despliega de la bandeja: carreteles, zoom y el cajón de agregar. Uno por vez; se cierra con Esc, al elegir o al tocar afuera */
function trayPop(which){
  for (const [btn, box] of [['tTone','thColors'],['tAdd','cajon']]){ const on = which===box; $(box).hidden = !on; $(btn).setAttribute('aria-expanded', on); }
  $('tZoom').classList.toggle('open', which==='tZoom'); $('zlvl').setAttribute('aria-expanded', which==='tZoom'); $('zlvl').title = which==='tZoom' ? 'Volver a 100%' : 'Acercar o alejar';
}
const trayOpen = () => ['thColors','cajon'].find(x=>!$(x).hidden) || ($('tZoom').classList.contains('open') ? 'tZoom' : null);
$('tTone').onclick = () => trayPop(trayOpen()==='thColors' ? null : 'thColors');
$('tAdd').onclick = () => { trayPop(trayOpen()==='cajon' ? null : 'cajon'); if (!$('cajon').hidden) sfx('paper'); };
$('cajon').addEventListener('click', e=>{ if (e.target.closest('button')) trayPop(null); });
document.addEventListener('pointerdown', e=>{ if (trayOpen() && !e.target.closest('.tpop, #tTone, #tAdd, #tZoom')) trayPop(null); }, true);
document.addEventListener('keydown', e=>{ if (e.key==='Escape' && trayOpen()){ const b = {thColors:'tTone', cajon:'tAdd', tZoom:'zlvl'}[trayOpen()]; trayPop(null); $(b).focus({preventScroll:true}); e.preventDefault(); e.stopPropagation(); } }, true);
paintThreadTools();
let noClick = false;
$('desk').addEventListener('pointerdown', e=>{
  const bd = $('board'); if (!bd || e.button > 0) return;
  closeTMenu(e);
  if (DRAW){ drawDown(e); return; }
  const pin = e.target.closest('.pin'), it = e.target.closest('.bi');
  const st = !it && e.target.closest('.sticky');
  if (st){
    if (e.target.closest('.ndel')){ e.preventDefault(); delNote(st.dataset.n); return; }
    if (e.target.closest('.srcchip')){ e.preventDefault(); e.stopPropagation(); return; }
    if (e.target.closest('.rbar')) return;
    if (e.target.closest('.mplay')){ e.preventDefault(); toggleAudio(st); return; }
    if (e.target.closest('.mpin')){ e.preventDefault(); BD = {it:e.target.closest('.mpin'), pin:true, sx:e.clientX, sy:e.clientY, moved:false, id:e.pointerId}; return; }
    if (e.target.closest('.ppin')){ e.preventDefault(); BD = {it:st, pin:true, sx:e.clientX, sy:e.clientY, moved:false, id:e.pointerId}; return; }
    if (st.querySelector('.ntext')?.isContentEditable && e.target.closest('.ntext') && S.notes.get(st.dataset.n)?.text) return; // con texto se selecciona; vacía, se arrastra
    e.preventDefault();
    BD = {note:st, n:S.notes.get(st.dataset.n), sx:e.clientX, sy:e.clientY, moved:false, id:e.pointerId}; BD.lk = !!BD.n?.lock || viewLocked(); BD.cap = !!e.target.closest('.ntext'); if (BD.n?.ring){ BD.rt = e.target; BD.turn = e.pointerType==='touch' && !!e.target.closest('.open [data-rc]') && !!st.querySelector('[data-rt]') && P.ringo[BD.n.id]; } BD.ln = e.target.closest('.ul'); if (e.target.closest('.pres') && !BD.lk){ BD.psize = true; BD.w0 = st.offsetWidth; BD.h0 = st.offsetHeight; }
    st.setPointerCapture?.(e.pointerId); return;
  }
  if (!it){
    const cg = e.target.closest('.carton');
    if (e.target.closest('.sdrawer, .shtabs')) return;
    if (!cg && !e.target.closest('.tmenu, .hit, .tgrip, .tlabel, .binvite')){ const w = $('bwrap'); BD = {pan:true, sx:e.clientX, sy:e.clientY, l:w.scrollLeft, t:w.scrollTop, id:e.pointerId}; w.classList.add('panning'); e.preventDefault(); return; }
    if (!cg || e.target.closest('.tmenu')) return;
    if (e.target.closest('.gpen')){ e.preventDefault(); startDraw(cg.dataset.g, 'g'); return; }
    if (e.target.closest('.gdel')){ e.preventDefault(); delCarton(cg.dataset.g); return; }
    if (e.target.closest('.gpin')){ e.preventDefault(); BD = {it:cg, pin:true, corner:[...cg.querySelectorAll('.gpin')].indexOf(e.target.closest('.gpin')), sx:e.clientX, sy:e.clientY, moved:false, id:e.pointerId}; cg.setPointerCapture?.(e.pointerId); return; }
    e.preventDefault();
    const g = S.cartons.get(cg.dataset.g); if (!g) return;
    const inside = el => mapOf(el.dataset.k).get(el.dataset.id)?.cg === g.id;
    const size = !!e.target.closest('.gres');
    BD = {carton:cg, g, size, lk:!!g.lock || viewLocked(), sx:e.clientX, sy:e.clientY, moved:false, id:e.pointerId, name:!!e.target.closest('.gname'),
      members: size ? [] : [...bd.querySelectorAll('.bi')].filter(inside).map(el=>({el, ox:el.offsetLeft, oy:el.offsetTop}))
        .concat([...bd.querySelectorAll('.sticky')].filter(el=>S.notes.get(el.dataset.n)?.cg===g.id).map(el=>({el, ox:el.offsetLeft, oy:el.offsetTop, note:true})))};
    cg.setPointerCapture?.(e.pointerId);
    return;
  }
  e.preventDefault();
  const r = bd.getBoundingClientRect();
  BD = {it, tg:e.target, pin:!!pin, sx:e.clientX, sy:e.clientY, ox:it.offsetLeft, oy:it.offsetTop, r, moved:false, id:e.pointerId};
  BD.ln = !pin && e.target.closest('.wl, .ul'); BD.lk = !pin && (viewLocked() || !!mapOf(it.dataset.k).get(it.dataset.id)?.lock);
  it.setPointerCapture?.(e.pointerId);
});
$('desk').addEventListener('pointermove', e=>{
  if (!BD || e.pointerId !== BD.id) return;
  if (BD.draw){ drawPt(e); return; }
  if (BD.tedit){ teditMove(e); return; }
  if (BD.pan){ const w = $('bwrap'); if (!w) return; w.scrollLeft = BD.l - (e.clientX - BD.sx); w.scrollTop = BD.t - (e.clientY - BD.sy); BD.moved = true; return; }
  const dx = (e.clientX - BD.sx)/Z(), dy = (e.clientY - BD.sy)/Z();
  /* vista trabada: arrastrar algo recorre el corcho */
  if (BD.lk && viewLocked()){ const w = $('bwrap'); if (!w || (!BD.moved && Math.hypot(dx,dy)*Z() < 5)) return; if (!BD.moved){ BD.moved = true; BD.l = w.scrollLeft; BD.t = w.scrollTop; } w.scrollLeft = BD.l - (e.clientX - BD.sx); w.scrollTop = BD.t - (e.clientY - BD.sy); return; }
  if (BD.note && Number.isInteger(BD.turn)){ if (!BD.moved && Math.abs(dy)*Z() < 8) return; BD.moved = BD.lk = true; const at = BD.turn - Math.round(dy*Z()/36); if (at!==P.ringo[BD.n.id]) ringTurn(BD.n.id, at - P.ringo[BD.n.id]); return; } // con el dedo sobre el abanico, gira
  if (BD.lk){ if (Math.hypot(dx,dy)*Z() > 5 && !BD.warned){ BD.warned = true; BD.moved = true; nudgeLocked(BD.note || BD.carton || BD.it); } return; }
  if (BD.note){
    if (!BD.moved && Math.hypot(dx,dy)*Z() < 5) return;
    BD.moved = true; if (BD.psize && isPaper(BD.n)){ BD.nw = Math.round(Math.max(120, Math.min(700, BD.w0 + dx))); BD.nh = Math.round(Math.max(110, Math.min(700, BD.h0 + dy))); BD.note.style.width = BD.nw + 'px'; BD.note.style.setProperty('--nh', BD.nh + 'px'); drawThreads(); return; }
    if (BD.psize){ BD.nw = Math.round(Math.max(130, Math.min(1400, BD.w0 + Math.max(dx, dy*viewAR(BD.n))))); BD.note.style.width = BD.nw + 'px'; drawThreads(); return; }
    BD.note.classList.add('drag');
    { const q = snapTo(rectOf(BD.note), Math.max(0, BD.n.x + dx), Math.max(8, BD.n.y + dy), new Set([BD.note]), e); BD.nx = q.x; BD.ny = q.y; }
    BD.note.style.left = BD.nx + 'px'; BD.note.style.top = BD.ny + 'px'; if (BD.note.querySelector('.ppin, .mpin')) drawThreads(); return;
  }
  if (BD.carton){
    if (!BD.moved && Math.hypot(dx,dy)*Z() < 5) return;
    BD.moved = true; BD.carton.classList.add('drag');
    if (BD.size){ BD.nw = Math.max(200, BD.g.w + dx); BD.nh = Math.max(140, BD.g.h + dy); BD.carton.style.width = BD.nw + 'px'; BD.carton.style.height = BD.nh + 'px'; }
    else {
      const q = snapTo(BD.g, Math.max(0, BD.g.x + dx), Math.max(8, BD.g.y + dy), new Set([BD.carton, ...BD.members.map(m=>m.el)]), e), ddx = q.x - BD.g.x, ddy = q.y - BD.g.y; BD.ddx = ddx; BD.ddy = ddy;
      BD.carton.style.left = (BD.g.x + ddx) + 'px'; BD.carton.style.top = (BD.g.y + ddy) + 'px';
      BD.members.forEach(m=>{ m.el.style.left = (m.ox + ddx) + 'px'; m.el.style.top = (m.oy + ddy) + 'px'; });
      drawThreads();
    }
    return;
  }
  BD.nx = Math.max(0, BD.ox + dx); BD.ny = Math.max(8, BD.oy + dy);
  if (!BD.moved && Math.hypot(dx,dy)*Z() < 5) return;
  BD.moved = true;
  const bd = $('board'), r = bd.getBoundingClientRect();
  if (BD.pin){
    document.body.classList.add('threading');
    const b = {x:(e.clientX - r.left)/Z(), y:(e.clientY - r.top)/Z()}, a = Number.isInteger(BD.corner) && BD.corner >= 0 ? gCorners(BD.it)[BD.corner] : anchorOf(BD.it, b);
    if (!$('tmp')) drawThreads(); const tmp = $('tmp'); tmp.setAttribute('d', sag(a,b)); tmp.setAttribute('stroke', by(THREADS,P.thread).hex);
    document.querySelectorAll('.pin.target,.carton.target').forEach(p=>p.classList.remove('target'));
    const over = document.elementsFromPoint(e.clientX, e.clientY).map(endOf).find(x=>x && x!==BD.it);
    let ring = $('tring');
    if (over){ const q = anchorOf(over, over.classList.contains('carton') ? b : a);
      if (!ring){ ring = document.createElement('div'); ring.id = 'tring'; bd.appendChild(ring); }
      ring.style.left = q.x + 'px'; ring.style.top = q.y + 'px'; ring.style.setProperty('--tc', by(THREADS,P.thread).hex); ring.hidden = false;
    } else if (ring) ring.hidden = true;
  } else {
    BD.shelf = shelfDrag(e, [BD.it.dataset.k + ':' + BD.it.dataset.id], [BD.it]); if (BD.shelf){ BD.it.style.left = BD.ox + 'px'; BD.it.style.top = BD.oy + 'px'; BD.ring = BD.into = BD.hang = null; $('guides')?.remove(); drawThreads(); return; }
    BD.it.classList.add('drag'); BD.ring = ringUnder(e, BD.it); BD.into = BD.ring ? null : pileAt(e, el=>el===BD.it); markDrop(BD.ring || BD.into); BD.hang = BD.into || BD.ring ? null : hangAt(BD.it, BD.nx, BD.ny); if (BD.hang) $('guides')?.remove(); else { const q = snapTo(rectOf(BD.it), BD.nx, BD.ny, new Set([BD.it]), e); BD.nx = q.x; BD.ny = q.y; }
    BD.it.style.left = BD.nx + 'px'; BD.it.style.top = BD.ny + 'px'; hangPreview();
    drawThreads();
  }
});
$('desk').addEventListener('scroll', e=>{ if (e.target.id==='bwrap') { PAN[bscope()] = {l:e.target.scrollLeft, t:e.target.scrollTop}; if (!drawMini.q){ drawMini.q = requestAnimationFrame(()=>{ drawMini.q = 0; drawMini(true); }); } } }, true);
$('desk').addEventListener('wheel', e=>{ if (!$('board') || !(e.ctrlKey || e.metaKey)) return; e.preventDefault(); zStep(e.deltaY < 0 ? 1 : -1, e.clientX, e.clientY); }, {passive:false});
addEventListener('resize', ()=>{ if ($('board')) { sizeBoard(); drawThreads(); } drawMini(); if ($('lmap')) mapReady(); });
$('mini').addEventListener('pointerdown', e=>{ e.preventDefault(); const m = $('mini'); m.setPointerCapture(e.pointerId); miniGo(e);
  const mv = ev=>miniGo(ev), up = ()=>{ m.removeEventListener('pointermove', mv); m.removeEventListener('pointerup', up); };
  m.addEventListener('pointermove', mv); m.addEventListener('pointerup', up); });
$('addPhoto').onclick = () => $('photoIn').click();
$('photoIn').onchange = e => { addPhotos(e.target.files); e.target.value = ''; };
$('desk').addEventListener('dragover', e=>{ if ($('board') && [...(e.dataTransfer?.items||[])].some(i=>i.kind==='file')){ e.preventDefault(); $('bwrap')?.classList.add('dropping'); } });
$('desk').addEventListener('dragleave', e=>{ if (e.target.id==='bwrap' || !e.relatedTarget) $('bwrap')?.classList.remove('dropping'); });
$('desk').addEventListener('drop', e=>{ const fs = e.dataTransfer?.files; if (!$('board') || !fs?.length) return; e.preventDefault(); $('bwrap')?.classList.remove('dropping');
  const r = $('board').getBoundingClientRect(); addPhotos(fs, {x:(e.clientX - r.left)/Z() - 100, y:(e.clientY - r.top)/Z() - 40}); });
document.addEventListener('paste', e=>{ if (!$('board') || /INPUT|TEXTAREA/.test(document.activeElement?.tagName) || document.activeElement?.isContentEditable) return;
  const fs = [...(e.clipboardData?.files||[])]; if (fs.length){ e.preventDefault(); addPhotos(fs); } else clipPaste(e); });
$('pens').addEventListener('click', e=>{
  if (e.target.closest('#txEdit')){ if (DRAW?.sel != null) editTxt(DRAW.sel); return; }
  if (e.target.closest('#txDel')){ if (DRAW?.sel != null)delTxt(DRAW.sel); return; }
  const p = e.target.closest('[data-pen]'), z = e.target.closest('[data-psz]');
  const tl = e.target.closest('[data-tool]');
  const shb = e.target.closest('[data-sh]');
  if (shb){ DRAW.shape = P.shape = shb.dataset.sh; DRAW.tool = 'forma'; DRAW.pop = false; savePrefs(); paintPens(); return; }
  if (e.target.closest('[data-dash]')){ DRAW.dash = P.pdash = !DRAW.dash; savePrefs(); selInk({d:DRAW.dash ? 1 : undefined}); paintPens(); return; }
  if (tl){ if (DRAW.sel != null){ DRAW.sel = null; paintSel(); } DRAW.pop = tl.dataset.tool==='forma' && !DRAW.pop; DRAW.tool = tl.dataset.tool; paintPens(); return; }
  if (p && DRAW.tool==='chinche'){ P.pinc = p.dataset.pen; savePrefs(); paintPens(); }
  else if (p){ DRAW.pen = P.pen = p.dataset.pen; savePrefs(); selInk({c:DRAW.pen}); paintPens(); }
  else if (z){ DRAW.size = P.psize = z.dataset.psz; savePrefs(); selInk({s:DRAW.size}); paintPens(); }
  else if (e.target.closest('#penUndo')){ const g = drawObj(); if (g?.ink?.length){ DRAW.sel = null; put(drawMap(), {...g, ink:g.ink.slice(0,-1), updated:Date.now()}); repaintInk(); paintSel(); } }
  else if (e.target.closest('#penClear')){ const g = drawObj(); if (g?.ink?.length){ DRAW.sel = null; paintSel(); put(drawMap(), {...g, ink:[], updated:Date.now()}); drawHost()?.querySelector('.gink g')?.replaceChildren(); toast('Anotaciones borradas', ()=>{ undo(); }); } }
  else if (e.target.closest('#penDone')) stopDraw();
});
$('twTgl').onclick = () => { P.tw = !P.tw; savePrefs(); $('twTgl').setAttribute('aria-pressed', !!P.tw); $('twTgl').textContent = P.tw ? 'Activada: sonido de teclas y ficha que sale del rodillo' : 'Sonido de teclas y ficha que sale del rodillo'; if (P.tw){ twCtx(); twBell(); } };
setTimeout(()=>{ $('twTgl').setAttribute('aria-pressed', !!P.tw); if (P.tw) $('twTgl').textContent = 'Activada: sonido de teclas y ficha que sale del rodillo'; }, 0);
$('zin').onclick = () => zStep(1); $('zout').onclick = () => zStep(-1); $('zlvl').onclick = () => trayOpen()==='tZoom' ? setZoom(1) : trayPop('tZoom');
function endBD(e){
  if (!BD || BD.ext) return; const b = BD; BD = null; $('guides')?.remove(); requestAnimationFrame(drawMini); document.body.classList.remove('threading');
  if (b.shape){ if (e.type!=='pointerup' || Math.hypot(b.st.x2-b.st.x1, b.st.y2-b.st.y1) < 8*inkMult()*(b.st.z||1)){ b.shape.remove(); return; } saveInk(b.st); const i = (drawObj()?.ink?.length||1)-1; b.shape.dataset.i = i; DRAW.sel = i; paintSel(); return; }
  if (b.draw){ if (b.st.p.length) saveInk(b.st); return; }
  if (b.tedit){ if (b.moved) setInk(b.i, b.cur); return; }
  if (b.lk && b.moved){ if (pendingRender) setTimeout(render, 0); return; }
  if (b.pan){ $('bwrap')?.classList.remove('panning'); if (pendingRender) setTimeout(render, 0); return; }
  if (pendingRender) setTimeout(render, 0);
  if (b.note){
    b.note.classList.remove('drag');
    if (!b.moved){ if (b.n.ring){ if (e.type==='pointerup') ringTap(b.n.id, b.rt); return; } if (b.psize) return; if (b.ln && e.type==='pointerup') return goLink(b.ln); if (e.type==='pointerup' && b.n.img && !b.cap){ showPhoto(b.n.id); return; }
      if (b.n.file){ if (e.type==='pointerup' && b.n.file.kind==='pdf') showPdf(b.n.id); else { const n = S.notes.get(b.n.id); if (n) put('n', {...n, zt:Date.now()}); b.note.parentNode.appendChild(b.note); } return; }
      if (e.type==='pointerup'){ const n = S.notes.get(b.n.id); if (n) put('n', {...n, zt:Date.now()}); b.note.parentNode.appendChild(b.note); editNote(b.n.id); } return; }
    noClick = true; setTimeout(()=>noClick = false, 0);
    if (b.psize){ const n = S.notes.get(b.n.id); if (n) put('n', {...n, w:b.nw, ...(b.nh ? {h:Math.min(700, Math.max(b.nh, b.note.offsetHeight))} : {}), updated:Date.now()}); return; }
    const cx = b.nx + (isPaper(b.n) ? noteW(b.n)/2 : 80), cy = b.ny + (isPaper(b.n) ? noteH(b.n)/2 : 80), scope = bscope();
    const host = [...S.cartons.values()].filter(g=>(g.scope||INBOX)===scope && cx >= g.x && cx <= g.x + g.w && cy >= g.y && cy <= g.y + g.h).sort((a,c)=>(a.w*a.h)-(c.w*c.h))[0];
    const {cg, ...rest} = S.notes.get(b.n.id) || b.n;
    put('n', {...rest, ...(host ? {cg:host.id} : {}), x:Math.round(b.nx), y:Math.round(b.ny), zt:Date.now(), updated:Date.now()}); b.note.parentNode.appendChild(b.note); return;
  }
  if (b.carton){
    b.carton.classList.remove('drag');
    if (!b.moved){ if (b.name && e.type==='pointerup') openGMenu(b.g.id, b.carton.querySelector('.gname')); return; }
    noClick = true; setTimeout(()=>noClick = false, 0);
    if (b.size){ put('g', {...b.g, w:Math.round(b.nw), h:Math.round(b.nh), updated:Date.now()}); }
    else {
      put('g', {...b.g, x:Math.round(b.g.x + (b.ddx||0)), y:Math.round(b.g.y + (b.ddy||0)), zt:Date.now(), updated:Date.now()});
      b.members.forEach(m=>{ if (m.note){ const n = S.notes.get(m.el.dataset.n); if (n) put('n', {...n, x:Math.round(m.ox + (b.ddx||0)), y:Math.round(m.oy + (b.ddy||0)), updated:Date.now()}); return; }
        const k = m.el.dataset.k, o = mapOf(k).get(m.el.dataset.id); if (o) put(k, {...o, bx:Math.round(m.ox + (b.ddx||0)), by:Math.round(m.oy + (b.ddy||0)), updated:Date.now()}); });
    }
    setTimeout(render, 0); return;
  }
  if (b.it.matches('.mpin') && !b.moved){ $('tmp')?.removeAttribute('d'); if (e.type==='pointerup') showPhoto(b.it.dataset.n); return; }
  b.it.classList.remove('drag');
  document.querySelectorAll('.pin.target,.carton.target').forEach(p=>p.classList.remove('target')); $('tring')?.remove();
  if (!b.moved){ if (b.ln && e.type==='pointerup') goLink(b.ln); else if (!b.pin && e.type==='pointerup'){ const k = b.it.dataset.k, id = b.it.dataset.id; if (k==='c') open(id); else { const r = k==='n' ? S.notes.get(id)?.ref : id; if (S.stacks.get(r)?.env) envTap(r, b.tg); else if (S.stacks.has(r)) location.hash = r; else open(r); } } $('tmp')?.removeAttribute('d'); return; }
  noClick = true; setTimeout(()=>noClick = false, 0);
  const k = b.it.dataset.k, id = b.it.dataset.id;
  if (b.pin){
    $('tmp')?.removeAttribute('d');
    const over = e.type==='pointerup' && document.elementsFromPoint(e.clientX, e.clientY).map(endOf).find(x=>x && x!==b.it);
    if (!over) return;
    const a = endId(b.it), c = endId(over);
    if (a.startsWith(c + '~') || c.startsWith(a + '~')){ toast('Ese cartelito ya cuelga de ese hilo'); return; }
    if ([...S.threads.values()].some(t=>(t.a===a && t.b===c) || (t.a===c && t.b===a))){ toast('Ya hay un hilo entre esas dos'); return; }
    const rr = $('board').getBoundingClientRect(), ptr = {x:(e.clientX - rr.left)/Z(), y:(e.clientY - rr.top)/Z()};
    const ac = Number.isInteger(b.corner) && b.corner >= 0 ? b.corner : undefined;
    const bc = over.classList.contains('carton') ? (cs => cs.indexOf(nearest(cs, ptr)))(gCorners(over)) : undefined;
    put('t', {id:newId('t'), a, b:c, ...(ac!==undefined ? {ac} : {}), ...(bc!==undefined ? {bc} : {}), color:by(THREADS,P.thread).id, updated:Date.now()});
    drawThreads(); paintThreadTools(); sfx('pin');
  } else {
    const o = mapOf(k).get(id); markDrop(null); shelfX(); if (!o) return; if (b.shelf){ b.it.classList.remove('aparte'); if (!(b.shelf.p && e.type==='pointerup' && moveInto(b.shelf.ks, b.shelf.p.dataset.pile))) render(); return; }
    if (b.ring && e.type==='pointerup') return ringAdd(b.ring.dataset.n, k==='c' ? id : o.ref);
    if (b.into && e.type==='pointerup'){ moveInto([k + ':' + id], b.into.dataset.pile); return; }
    const nx = Math.round(b.nx ?? b.ox), ny = Math.round(b.ny ?? b.oy), cx = nx + b.it.offsetWidth/2, cy = ny + b.it.offsetHeight/2;
    const scope = bscope();
    const host = [...S.cartons.values()].filter(g=>(g.scope||INBOX)===scope && cx >= g.x && cx <= g.x + g.w && cy >= g.y && cy <= g.y + g.h).sort((a,c)=>(a.w*a.h)-(c.w*c.h))[0];
    if (b.hang){ hangUp(k, id, b.hang); return; }
    const {cg, ln, ...rest} = o;
    put(k, {...rest, ...(host ? {cg:host.id} : {}), bx:nx, by:ny, zt:Date.now(), updated:Date.now()});
    const bd = $('board');
    bd.dataset.w = Math.max(+bd.dataset.w, nx + BW + 700); bd.dataset.h = Math.max(+bd.dataset.h, ny + 770);
    sizeBoard(); b.it.classList.remove('hung'); bd.appendChild(b.it); drawThreads(); sfx('pin'); if (ln) setTimeout(render, 0);
  }
}
$('desk').addEventListener('click', e=>{
  const r = e.target.closest('[data-restore]'), k = e.target.closest('[data-kill]'), em = e.target.closest('#emptyBin');
  if (r) unTrash(r.dataset.restore);
  else if (k){ drop('x', k.dataset.kill); render(); }
}, true);
document.addEventListener('click', e=>{ const b = e.target.closest('#emptyBin'); if (!b) return;
  if (!b.dataset.sure){ b.dataset.sure = '1'; b.textContent = '¿Seguro? Se borran para siempre'; b.classList.add('warn'); setTimeout(()=>{ if (b.isConnected){ delete b.dataset.sure; b.textContent = 'Vaciar papelera'; b.classList.remove('warn'); } }, 3500); return; }
  [...S.trash.values()].forEach(x=>drop('x', x.id)); toast('Papelera vacía'); render(); });
function unTrash(id){ const x = S.trash.get(id); if (!x) return; lastRec = 0; restoreCard(id); render(); const w = x.tk && x.o ? TKN[x.tk](x.o) : 'Ficha'; toast(`${w} ${/^(PDF|Audio|Cartón)$/.test(w) ? 'recuperado' : 'recuperada'}`, undo); }
/* cómo se ve en la papelera lo que no es una ficha */
function trObj(x){
  const o = x.o, w = TKN[x.tk](o), tx = esc(split(x.text)[0]);
  const in_ = x.tk==='s' ? `<span class="tpila"><b>${tx}</b><small>${(n=>n ? pl(n, 'cosa', 'cosas') : 'vacía')((x.in?.c?.length || 0) + (x.in?.s?.length || 0))}</small></span>`
    : x.tk==='g' ? `<span class="tcart m-${esc(o.mat || 'kraft')}"><b>${tx}</b></span>`
    : o.img ? `<span class="tfoto"><img src="${esc(o.img.id ? DC.fileUrl(o.img.id) : o.img.src || '')}" alt="" loading="lazy" decoding="async" draggable="false">${o.text?.trim() ? `<b>${tx}</b>` : ''}</span>`
    : o.file ? `<span class="tdoc"><i>${o.file.kind==='pdf' ? 'PDF' : 'Audio'}</i><b>${esc(mediaName(o))}</b></span>`
    : `<span class="tnota" style="--nc:${by(NCOLS, o.color).hex}">${esc(o.text || '')}</span>`;
  return `<div class="tobj" role="img" aria-label="${w}: ${tx}">${in_}</div>`;
}
function trashMenu(e, id){ const x = S.trash.get(id); if (x) ctxOpen(e, [{icon:IC.back, label:'Recuperar', run:()=>unTrash(id)}, '-', {icon:IC.trash, label:'Borrar para siempre', danger:true, run:()=>{ drop('x', id); render(); }}]); }
function renameTag(from, to){
  const re = new RegExp('(^|\\s)' + from.replace(/[.*+?^${}()|[\]\\]/g,'\\$&') + '(?![\\p{L}\\p{N}_-])', 'giu');
  let n = 0;
  [...S.cards.values()].forEach(c=>{ const t = c.text.replace(re, (m,a)=>a + to); if (t!==c.text){ n++; const text = to ? t : t.replace(/[ \t]{2,}/g,' ').replace(/ +\n/g,'\n').trim(); put('c', {...c, text, ...(c.marks?.length ? {marks:shiftMarks(c.marks, split(c.text)[1], split(text)[1])} : {}), updated:Date.now()}); } });
  return n;
}
$('desk').addEventListener('click', e=>{
  const row = e.target.closest('.tbrow'); if (!row) return; const t = row.dataset.tg;
  if (e.target.closest('[data-tview]')){ $('q').value = t; location.hash = ''; render(); }
  else if (e.target.closest('[data-tren]')){ const inp = row.querySelector('.tbin'); row.classList.add('editing'); inp.hidden = false; inp.focus(); inp.select(); }
  else if (e.target.closest('[data-tdel]')){
    const b = e.target.closest('[data-tdel]');
    if (!b.dataset.sure){ b.dataset.sure = '1'; b.textContent = '¿Quitar de todas?'; setTimeout(()=>{ if (b.isConnected){ delete b.dataset.sure; b.textContent = 'Quitar'; } }, 3000); return; }
    const before = new Map([...S.cards.values()].map(c=>[c.id, c]));
    const n = renameTag(t, '');
    toast(`Quité ${t} de ${n} ${n===1?'ficha':'fichas'}`, ()=>{ before.forEach(c=>{ if (S.cards.get(c.id)?.text!==c.text) put('c', {...c, updated:Date.now()}); }); render(); });
    render();
  }
});
$('desk').addEventListener('keydown', e=>{
  const inp = e.target.closest?.('.tbin'); if (!inp) return;
  const row = inp.closest('.tbrow'), from = row.dataset.tg;
  if (e.key==='Escape'){ row.classList.remove('editing'); inp.hidden = true; return; }
  if (e.key!=='Enter') return; e.preventDefault();
  const to = '#' + inp.value.trim().replace(/^#/,'').replace(/\s+/g,'-').toLowerCase();
  if (to.length < 2 || to===from){ row.classList.remove('editing'); inp.hidden = true; return; }
  if (!/^#[\p{L}\p{N}_-]+$/u.test(to)){ toast('Una etiqueta solo lleva letras, números, - y _'); return; }
  const before = new Map([...S.cards.values()].map(c=>[c.id, c]));
  const n = renameTag(from, to);
  toast(`${from} ahora es ${to} en ${n} ${n===1?'ficha':'fichas'}`, ()=>{ before.forEach(c=>{ if (S.cards.get(c.id)?.text!==c.text) put('c', {...c, updated:Date.now()}); }); render(); });
  render();
});
$('desk').addEventListener('pointerup', endBD);
$('desk').addEventListener('pointercancel', endBD);
/* Lo que se arrastra viaja en su propia capa (.drag, will-change). Al soltar, lo que quedó debajo del recorrido se
   vuelve a pintar entero: algunas placas dejaban una tira de la ficha pegada sobre el borde de una foto. */
let TRAIL = null;
$('desk').addEventListener('pointermove', e=>{ if (!BD?.moved || !(BD.it || BD.note || BD.carton) || BD.pin) return; const T = TRAIL ||= {el:BD.it || BD.note || BD.carton, a:BD.sx, b:BD.sy, c:BD.sx, d:BD.sy};
  T.a = Math.min(T.a, e.clientX); T.b = Math.min(T.b, e.clientY); T.c = Math.max(T.c, e.clientX); T.d = Math.max(T.d, e.clientY); });
const freshen = () => { const T = TRAIL; if (!T) return; TRAIL = null; const w = T.el.offsetWidth*Z() + 30, h = T.el.offsetHeight*Z() + 30;
  requestAnimationFrame(()=>{ const L = [...document.querySelectorAll('.board .bi, .board .sticky')].filter(x=>{ const r = x.getBoundingClientRect(); return r.right > T.a-w && r.left < T.c+w && r.bottom > T.b-h && r.top < T.d+h; }).slice(0, 80);
    L.forEach(x=>x.classList.add('fresh')); setTimeout(()=>L.forEach(x=>x.classList.remove('fresh')), 260); }); };
$('desk').addEventListener('pointerup', freshen); $('desk').addEventListener('pointercancel', freshen);
function goPlace(w){ if (cur) $('done').click(); if (w.k==='s') location.hash = w.o.id; else if (w.o.file.kind==='pdf') showPdf(w.o.id); else jumpTo('n', w.o.id); }
function goLink(a){
  if (a.classList.contains('ul')) return goUrl(a.href);
  const c = resolveLink(a.textContent); if (c) return open(c.id); const w = resolvePlace(a.textContent); if (w) return goPlace(w); toast(`No hay ninguna ficha, pila ni documento «${a.textContent}»`);
}
$('desk').addEventListener('click', e=>{
  const a = e.target.closest?.('.wl, .ul'); if (!a) return;
  if (e.target.closest('#board')) return; // en el corcho lo resuelve endBD, que distingue tocar de arrastrar
  e.stopImmediatePropagation(); if (a.classList.contains('ul')) return; // la dirección la abre el navegador
  e.preventDefault(); goLink(a);
}, true);
$('desk').addEventListener('click', e=>{ if (e.target.closest('#board .bi')){ e.preventDefault(); e.stopImmediatePropagation(); } }, true);
/* menú de un hilo: color y cortar */
function closeTMenu(e){ const m = document.querySelector('.tmenu'); if (m && !(e && e.target.closest?.('.tmenu'))) m.remove(); }
$('desk').addEventListener('click', e=>{
  const h = e.target.closest?.('.hit, .tlabel, .tgrip:not(.fija)'); if (!h) return; gripsOff();
  const t = S.threads.get(h.dataset.t); if (!t) return;
  closeTMenu();
  const bd = $('board'), r = bd.getBoundingClientRect();
  const m = document.createElement('div'); m.className = 'tmenu';
  m.style.left = (e.clientX - r.left)/Z() + 'px'; m.style.top = (e.clientY - r.top)/Z() + 'px';
  m.innerHTML = '<div class="trow">' + THREADS.map(x=>`<button class="dot" data-c="${x.id}" aria-label="${x.name}" aria-pressed="${x.id===t.color}" style="--c:${x.hex}"><i></i></button>`).join('') + '<button class="cut">Cortar</button></div>'
    + '<div class="tlrows"></div>' + (viewLocked() ? '' : '<button class="tends">Pasar una punta a otra chinche</button>')
    + `<label class="trow tten"><span>Tirante</span><input type="range" min="0" max="1" step=".05" value="${slackOf(t)}" aria-label="Tensión del hilo"><span>Flojo</span></label>`
    + (()=>{ const g = TGEOM[t.id] || {a:{x:0,y:0}, b:{x:1,y:0}}, dx = g.b.x-g.a.x, dy = g.b.y-g.a.y, vert = Math.abs(dy) > Math.abs(dx), fwd = (vert ? dy : dx) >= 0, A = fwd ? 1 : 2, B = fwd ? 2 : 1, on = v => (t.arrow||0)===v, rot = vert ? 90 : 0;
      const ic = (d, r) => `<svg viewBox="0 0 24 24" aria-hidden="true" style="transform:rotate(${r+rot}deg)"><path d="${d}"/></svg>`, one = 'M4 12h15M13 6l6 6-6 6', two = 'M4 12h16M8 7l-5 5 5 5M16 7l5 5-5 5';
      return `<div class="trow tarr"><span>Flecha</span><button data-ar="0" aria-pressed="${on(0)}" title="Sin flecha" aria-label="Sin flecha">${ic('M4 12h16', 0)}</button><button data-ar="${B}" aria-pressed="${on(B)}" title="${vert ? 'Hacia arriba' : 'Hacia la izquierda'}">${ic(one, 180)}</button><button data-ar="${A}" aria-pressed="${on(A)}" title="${vert ? 'Hacia abajo' : 'Hacia la derecha'}">${ic(one, 0)}</button><button data-ar="3" aria-pressed="${on(3)}" title="En los dos sentidos">${ic(two, 0)}</button></div>`; })();
  const upd = patch => { put('t', {...S.threads.get(t.id), ...patch, updated:Date.now()}); drawThreads(); };
  let fresh = newId('l');
  const cur = () => labelsOf(S.threads.get(t.id));
  const setL = (lid, patch) => { const arr = cur(); const i = arr.findIndex(l=>l.id===lid);
    saveLabels(t.id, i < 0 ? [...arr, {id:lid, v:'', lp:freeLp(arr), ...patch}] : arr.map(l=>l.id===lid ? {...l, ...patch} : l)); drawThreads(); };
  const pinSVG = '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="6" r="4.2"/><path d="M8 10v5"/></svg>';
  const rows = () => { const arr = cur(); const list = arr.length ? arr : [{id:fresh, v:''}];
    m.querySelector('.tlrows').innerHTML = list.map(l=>`<div class="trow tlrow" data-l="${esc(l.id)}"><input class="tlab" maxlength="40" placeholder="Cartelito…" value="${esc(l.v||'')}" aria-label="Texto del cartelito">`
      + `<button class="tlpin" aria-pressed="${!!l.pin}" title="${l.pin ? 'Sacarle la chinche' : 'Clavarle una chinche para tender hilos desde acá'}" aria-label="Chinche del cartelito">${pinSVG}</button>`
      + (arr.length ? `<button class="tldel" title="Quitar este cartelito" aria-label="Quitar cartelito">×</button>` : '') + '</div>').join('')
      + `<button class="tladd">+ Otro cartelito</button>`; };
  rows();
  m.addEventListener('input', ev=>{ const r = ev.target.closest('.tlrow'); if (r && ev.target.matches('.tlab')) setL(r.dataset.l, {v:ev.target.value.slice(0,40)}); });
  m.addEventListener('keydown', ev=>{ if (ev.target.matches('.tlab') && (ev.key==='Enter' || ev.key==='Escape')){ ev.preventDefault(); m.remove(); } });
  m.querySelector('[type=range]').addEventListener('input', ev=>upd({slack:+ev.target.value}));
  m.onclick = ev => {
    const ar = ev.target.closest('[data-ar]'); if (ar){ upd({arrow:+ar.dataset.ar}); m.querySelectorAll('[data-ar]').forEach(x=>x.setAttribute('aria-pressed', x===ar)); return; }
    const c = ev.target.closest('[data-c]');
    if (c){ upd({color:c.dataset.c}); m.querySelectorAll('[data-c]').forEach(x=>x.setAttribute('aria-pressed', x===c)); }
    else if (ev.target.closest('.cut')){ const old = S.threads.get(t.id); const gone = dropLabelThreads(t.id); drop('t', t.id); drawThreads(); m.remove(); sfx('snip'); toast('Hilo cortado', ()=>{ [old, ...gone].forEach(x=>put('t', {...x, updated:Date.now()})); drawThreads(); }); }
    else if (ev.target.closest('.tends')){ m.remove(); gripsOff(); grip(t.id, 'a', true); grip(t.id, 'b', true); toast('Arrastrá una punta hasta otra chinche'); }
    else if (ev.target.closest('.tladd')){ const arr = cur(); if (arr.length >= 6){ toast('Hasta seis cartelitos por hilo'); return; }
      if (!arr.length && !(m.querySelector('.tlab')?.value||'').trim()){ m.querySelector('.tlab')?.focus(); return; }
      fresh = newId('l'); saveLabels(t.id, [...arr, {id:fresh, v:'', lp:freeLp(arr)}]); rows(); drawThreads(); m.querySelector(`.tlrow[data-l="${fresh}"] .tlab`)?.focus(); }
    else if (ev.target.closest('.tlpin')){ const lid = ev.target.closest('.tlrow').dataset.l, l = cur().find(x=>x.id===lid);
      if (l?.pin){ const gone = dropLabelThreads(t.id, lid); setL(lid, {pin:false}); if (gone.length) toast(gone.length===1 ? 'Saqué la chinche y su hilo' : `Saqué la chinche y ${gone.length} hilos`, ()=>{ setL(lid, {pin:true}); gone.forEach(x=>put('t', {...x, updated:Date.now()})); drawThreads(); }); }
      else setL(lid, {pin:true});
      rows(); }
    else if (ev.target.closest('.tldel')){ const lid = ev.target.closest('.tlrow').dataset.l, before = cur(); const gone = dropLabelThreads(t.id, lid);
      saveLabels(t.id, before.filter(l=>l.id!==lid)); rows(); drawThreads();
      toast('Cartelito quitado', ()=>{ saveLabels(t.id, before); gone.forEach(x=>put('t', {...x, updated:Date.now()})); drawThreads(); }); }
  };
  bd.appendChild(m);
  const top = $('desk').getBoundingClientRect().top + 8, mr = m.getBoundingClientRect();
  if (mr.top < Math.max(top, 8)) m.style.transform = 'translate(-50%, 18px)';
  const mr2 = m.getBoundingClientRect(), dx = Math.min(0, innerWidth - 8 - mr2.right) || Math.max(0, 8 - mr2.left);
  if (dx) m.style.left = (parseFloat(m.style.left) + dx) + 'px';
  const lb = e.target.closest('.tlabel'); (lb ? m.querySelector(`.tlrow[data-l="${lb.dataset.l}"] .tlab`) : null)?.focus({preventScroll:true}) ?? m.querySelector('.tlab')?.focus({preventScroll:true});
});

/* ---------- Editor de foco ---------- */
let cur = null, list = [], DOCK = false; // DOCK: el editor está apoyado al lado del índice
const isSaved = id => S.cards.has(id);

function buildSwatches(el, arr, onPick){
  el.innerHTML = arr.map(x=>`<button class="dot" data-v="${x.id}" aria-label="${x.name}" title="${x.name}" style="--c:${x.hex}"><i></i></button>`).join('');
  el.onclick = e => { const b = e.target.closest('[data-v]'); if (b) onPick(b.dataset.v); };
}
function mark(el, val){ el.querySelectorAll('[data-v]').forEach(b=>b.setAttribute('aria-pressed', b.dataset.v===val)); }

/* en el editor el título es un campo de texto: el círculo se mide aparte */
function edRing(){
  const e = $('edMks'), i = cur ? ringAt(cur) : -1; e.querySelector('.mx-o')?.remove(); if (i < 0) return; const t = $('ti'), cs = getComputedStyle(t), s = document.createElement('span'); s.style.cssText = `position:absolute;visibility:hidden;white-space:pre;font:${cs.font};letter-spacing:${cs.letterSpacing}`; s.textContent = t.value || split(cur.text)[0] || ' '; e.append(s);
  const w = Math.min(s.offsetWidth, t.clientWidth - parseFloat(cs.paddingLeft)*2), h = parseFloat(cs.lineHeight), f = parseFloat(cs.fontSize), x = t.offsetLeft + parseFloat(cs.paddingLeft); s.remove();
  e.insertAdjacentHTML('beforeend', `<i class="mx mx-o x-h-circulo" data-mk="x${i}" aria-hidden="true" style="inset:auto;left:${x - f*.55}px;top:${t.offsetTop + h*.02}px;width:${w + f*1.17}px;height:${h}px"></i>`);
}
new ResizeObserver(()=>{ if (cur && ringAt(cur) >= 0) edRing(); }).observe($('ti'));
function paintEditor(){
  const c = cur, card = $('edCard');
  const wasDevil = card.classList.contains('devil');
  card.className = cardClass(c) + (card.classList.contains('flipped') ? ' flipped' : ''); // cambiar algo desde el dorso no la da vuelta
  card.setAttribute('style', cardStyle(c));
  if (!wasDevil && isDevil(c.text)){ void card.offsetWidth; card.classList.add('possess'); }
  $('edMks').innerHTML = marksHTML(c); edRing(); mark($('swPaper'), by(PAPERS,c.paper).id); mark($('swInk'), by(INKS,c.ink).id);
  $('fontName').textContent = by(FONTS,c.font).name;
  const rl = by(RULES,c.rule);
  $('ruleBtn').innerHTML = RULE_ICON[rl.id]; $('ruleBtn').title = 'Hoja ' + rl.name.toLowerCase(); $('ruleBtn').setAttribute('aria-label','Hoja ' + rl.name.toLowerCase()); tbTips();
  $('colChip').style.setProperty('--paper', by(PAPERS,c.paper).hex); $('colChip').style.setProperty('--ink', by(INKS,c.ink).hex);
  $('pileSel').innerHTML = [{id:INBOX}, ...pileList()].map(s=>`<option value="${esc(s.id)}">${esc(pathName(s.id))}</option>`).join('');
  $('pileSel').value = stackOf(c);
  $('edDate').innerHTML = esc(fmtDate(c.created)) + (c.src ? ` · <button class="srcl" data-gosrc title="Abrir el PDF en esa página">${esc(srcName(c.src))}</button>` : '');
  const i = list.indexOf(c.id);
  $('prev').disabled = i<=0; $('next').disabled = i<0 || i>=list.length-1;
  whereSoon(); count(); fit($('edFace'), 2.2, .45);
  HLprev = $('ta').value; paintHl(); $('hlBtn').style.setProperty('--hlc', by(HLS, P.hl||'amarillo').hex);
  if ($('edCard').classList.contains('flipped')) paintBack();
}
function count(){
  const [t,b] = split(cur.text), n = t.length + b.length;
  $('cnt').textContent = n>=MAX ? '666 / 666' : `${words(cur.text)} p · ${n} / ${MAX}`;
  $('cnt').classList.toggle('warn', n > MAX-66 && n < MAX);
  $('ta').maxLength = Math.max(0, MAX - t.length);
  $('ti').maxLength = Math.max(0, Math.min(80, MAX - b.length)); paintCont();
}
function fill(){ const [t,b] = split(cur.text); $('ti').value = t; $('ta').value = b; $('ta').scrollTop = 0; }

function open(id, ids, solo){
  const c = S.cards.get(id); if (!c) return; if (!solo && lxOn() && lxWide() && goIndex(id, true)) return; if (!solo && mapOn() && mapWide() && MG.ids.has(id)) return mapSel(id);
  if (DOCK) lxUndock(); HERE = {id, v:P.view};
  cur = {...c}; list = ids || shown.slice(); P.rec = [id, ...(P.rec||[]).filter(x=>x!==id)].slice(0, 16); savePrefs();
  if (!cur.code){ cur.code = nextCode(); put('c', cur); }
  HB = {id, text:cur.text, marks:cur.marks, t:cur.updated||cur.created, on:false};
  setFlip(false, true);
  $('edCard').classList.remove('possess','devil');
  fill(); $('ed').hidden = false; $('ed').classList.remove('typing'); navEd();
  paintEditor();
  const ta = $('ta'); ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length);
}
const TW = {ctx:null};
function twCtx(){ if (!TW.ctx){ try{ TW.ctx = new (window.AudioContext||window.webkitAudioContext)(); }catch(e){ return null; } } if (TW.ctx.state==='suspended') TW.ctx.resume(); return TW.ctx; }
function twKey(kind){
  if (!P.tw) return; const a = twCtx(); if (!a) return; const t = a.currentTime;
  const len = kind==='space' ? .05 : .035, buf = a.createBuffer(1, Math.ceil(a.sampleRate*len), a.sampleRate), d = buf.getChannelData(0);
  for (let i=0;i<d.length;i++){ const env = Math.exp(-i/(a.sampleRate*(kind==='space' ? .012 : .006))); d[i] = (Math.random()*2-1) * env; }
  const src = a.createBufferSource(); src.buffer = buf;
  const f = a.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = kind==='space' ? 900 : 1800 + Math.random()*900; f.Q.value = .9;
  const g = a.createGain(); g.gain.value = kind==='space' ? .5 : .35 + Math.random()*.15;
  src.connect(f).connect(g).connect(a.destination); src.start(t);
  const th = a.createOscillator(), tg = a.createGain(); th.frequency.value = kind==='space' ? 90 : 140; tg.gain.setValueAtTime(.18, t); tg.gain.exponentialRampToValueAtTime(.001, t + .04);
  th.connect(tg).connect(a.destination); th.start(t); th.stop(t + .05);
}
function twBell(){
  if (!P.tw) return; const a = twCtx(); if (!a) return; const t = a.currentTime;
  [2637, 3520].forEach((fq,i)=>{ const o = a.createOscillator(), g = a.createGain(); o.type = 'sine'; o.frequency.value = fq; g.gain.setValueAtTime(.12/(i+1), t); g.gain.exponentialRampToValueAtTime(.0008, t + 1.1); o.connect(g).connect(a.destination); o.start(t); o.stop(t + 1.2); });
}
function twReturn(){
  if (!P.tw) return; const a = twCtx(); if (!a) return; const t = a.currentTime, len = .32;
  const buf = a.createBuffer(1, Math.ceil(a.sampleRate*len), a.sampleRate), d = buf.getChannelData(0);
  for (let i=0;i<d.length;i++){ const x = i/d.length; d[i] = (Math.random()*2-1) * (x < .85 ? .18*(1-x) : .9*Math.exp(-(x-.85)*60)); }
  const src = a.createBufferSource(); src.buffer = buf; const f = a.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 2400; src.connect(f).connect(a.destination); src.start(t);
}
for (const id of ['ti','ta']) $(id).addEventListener('keydown', e=>{ if (!P.tw || e.ctrlKey || e.metaKey || e.altKey) return; if (e.key==='Enter') twReturn(); else if (e.key===' ') twKey('space'); else if (e.key.length===1 || e.key==='Backspace') twKey('key'); });
let NEWSH = null;
function create(){
  const now = Date.now(), dk = lxOn() && lxWide(), at = lxOn() ? lxNewAt() : {}; if (cur) commit(); if (at.stack && !('file' in at)) at.file = undefined;
  NEWSH = $('board') && onSheet() ? bscope() : null;
  cur = {id:newId('c'), code:nextCode(), links:[], text:'', ...(fileV() ? {file:fileV()} : {}), stack: view() || INBOX, font:P.font, paper:P.paper, ink:P.ink, rule:P.rule, ...at, created:now, updated:now}; if (!cur.file) delete cur.file;
  list = []; DOCK = dk; $('ed').classList.toggle('dock', dk); $('ed').classList.remove('enmapa');
  setFlip(false, true);
  $('edCard').classList.remove('possess','devil');
  fill(); $('ed').hidden = false; $('ed').classList.remove('typing'); navEd();
  paintEditor(); $('ti').focus();
  if (P.tw && !matchMedia('(prefers-reduced-motion: reduce)').matches){ const ec = $('edCard'); ec.classList.remove('feed'); void ec.offsetWidth; ec.classList.add('feed'); twReturn(); setTimeout(()=>ec.classList.remove('feed'), 900); }
}
function commit(){
  if (!cur) return; histTick();
  if (DOCK){ const c = S.cards.get(cur.id); if (!c) return; if (!cur.text.trim()) drop('c', cur.id); else if (c!==cur && (cur.updated||0) > (c.updated||0)) put('c', cur); return; } // apoyada queda abierta: no pisa cambios hechos en otro lado
  if (cur.text.trim()) { const c = S.cards.get(cur.id); if (!c || (c!==cur && ((cur.updated||0) > (c.updated||0) || c.code!==cur.code))) put('c', cur); } // abrir y cerrar sin tocar nada no guarda ni ocupa un «deshacer»
  else if (isSaved(cur.id)) drop('c', cur.id);
}
function change(patch){
  cur = {...cur, ...patch, updated:Date.now()};
  if (cur.text.trim()) put('c', cur);
  paintEditor(); lxTyped(); mapTyped();
}
function close(){ if (!cur) return; if (DOCK && mapOn()){ const id = cur.id; commit(); render(); $('ed').contains(document.activeElement) && (MV.el.get(id) ? MV.el.get(id).focus({preventScroll:true}) : document.activeElement.blur()); return; } if (DOCK){ commit(); $('ed').contains(document.activeElement) && $('lxS')?.focus({preventScroll:true}); lxUndock(); render(); if (LX.sel) lxShow(LX.sel); return; } const nid = cur.id; commit(); if (NEWSH && NEWSH===bscope() && $('board') && S.cards.has(nid) && !placedIn(NEWSH).has(nid)){ const q = freeSpot(); placeCard(nid, q.x, q.y); } NEWSH = null; cur = null; $('ed').hidden = true; closePop(); render(); }
function go(d){ if (DOCK && mapOn()){ const l = [...MG.adj.get(cur.id)?.keys() || []].sort((a, b)=>LXC.compare(titleOf(S.cards.get(a)), titleOf(S.cards.get(b)))); if (l.length){ mapSel(d > 0 ? l[0] : l.at(-1)); mapWrite(); } return; } if (DOCK) return lxMove(d); const i = list.indexOf(cur?.id), id = list[i+d]; if (!id) return; commit(); open(id, list); }

/* ---------- Dorso ---------- */
function linkedIds(c){
  const out = new Set((c.links||[]).filter(id=>S.cards.has(id)));
  [...S.cards.values()].forEach(o=>{ if (o.id!==c.id && (o.links||[]).includes(c.id)) out.add(o.id); });
  return [...out];
}
function paintBack(){
  const c = cur; if (!c) return;
  if (document.activeElement?.id!=='code') $('code').value = c.code || '';
  $('bFile').innerHTML = fileSel(c.file && S.files.has(c.file) ? c.file : '', 'cardFile').replace('class="lnksel"','class="lnksel bsel"');
  $('pinTgl').setAttribute('aria-pressed', !!c.pinned); $('pinTgl').firstChild.textContent = c.pinned ? 'Fijada arriba' : 'Fijar arriba'; $('pinTgl').title = c.pinned ? 'Tocá para soltarla' : 'Que quede primera en el tablero';
  const n = len(c.text);
  const rows = [['Creada',fmtFull(c.created)],['Editada',fmtFull(c.updated), histOf(c.id).length ? `<button class="mlink" data-hist title="Ver y recuperar versiones anteriores">${histOf(c.id).length} ${histOf(c.id).length===1?'versión anterior':'versiones anteriores'}</button>` : ''],['Largo',`${nf(n)}/${MAX} · ${nf(words(c.text))} pal.`],
    ['Letra',by(FONTS,c.font).name],['Hoja',by(RULES,c.rule).name+', '+by(PAPERS,c.paper).name.toLowerCase()], ...(c.src ? [['Fuente','',`<button class="mlink" data-gosrc title="Abrir el PDF en esa página">${esc(srcName(c.src))}</button>`]] : [])];
  $('meta').innerHTML = rows.map(([k,v,x])=>`<div><dt>${k}</dt><dd>${esc(v)}${v&&x ? ' · ' : ''}${x||''}</dd></div>`).join('');
  const tg = [...new Set(tagsOf(c.text))];
  $('bTags').innerHTML = tg.length ? tg.map(t=>`<button class="chip2 tagc" data-tag="${esc(t)}"><span>${esc(t)}</span></button>`).join('') : '';
  $('bAka').innerHTML = akaOf(c).map(a=>`<span class="chip2 aka"><span>${esc(a)}</span><button class="x" data-unaka="${esc(a)}" aria-label="Quitar el alias ${esc(a)}">×</button></span>`).join('');
  const ln = linkedIds(c).map(id=>S.cards.get(id));
  const nm = o => `${esc(o.code?o.code+' · ':'')}${esc(titleOf(o))}`;
  const chip = (o, cls, tip) => `<button class="chip2 lk ${cls}" data-go="${esc(o.id)}" title="${tip}"><span>${nm(o)}</span></button>`;
  const ci = citesOf(c).map(id=>S.cards.get(id)).filter(Boolean), cb = citedBy(c);
  const lk = ln.map(o=>`<span class="chip2 lk rel" title="Relacionada"><button class="x" style="opacity:1;min-width:0;padding:0" data-go="${esc(o.id)}"><span>${nm(o)}</span></button><button class="x" data-unlink="${esc(o.id)}" aria-label="Quitar relación">×</button></span>`)
    .concat(ci.map(o=>chip(o,'cite','La citás con [[ ]]')), cb.map(o=>chip(o,'cited','Te cita')));
  $('bLinks').innerHTML = lk.length ? lk.join('') : '<span class="none">Ninguno todavía</span>';
  clampChips($('bAka')); clampChips($('bTags')); clampChips($('bLinks')); $('bMore').hidden = true;
  $('cardList').innerHTML = [...S.cards.values()].filter(o=>o.id!==c.id).sort(byNew).map(o=>`<option value="${esc((o.code?o.code+' · ':'')+titleOf(o))}">`).join('');
}
function setFlip(on, instant){
  const card = $('edCard'); if (card.classList.contains('flipped') === on) return;
  if (!instant) sfx('paper');
  const swap = () => { card.classList.toggle('flipped', on); if (on){ paintBack(); } else { fit($('edFace'), 2.2, .45); } };
  if (instant || matchMedia('(prefers-reduced-motion: reduce)').matches){ swap(); return; }
  card.classList.add('turn');
  setTimeout(()=>{ swap(); card.classList.add('turn2'); card.classList.remove('turn'); void card.offsetWidth; card.classList.remove('turn2'); (on ? $('code') : $('ta')).focus({preventScroll:true}); }, 170);
}
$('flipBtn').onclick = () => setFlip(!$('edCard').classList.contains('flipped'));
$('back').addEventListener('change', async e=>{
  if (e.target.id!=='cardFile') return;
  const fid = await chooseFile(e.target.value); if (fid===null){ paintBack(); return; }
  { const wf = wfFrom(cur, fid || ''); change({file:fid || '', wf}); } paintBack();
  toast(fid ? `Guardada en ${fileName(fid)}: ya no se ve en el tablero` : 'Ficha devuelta al tablero');
});
$('code').addEventListener('input', e=>{
  const v = e.target.value.trim().slice(0,12);
  cur = {...cur, code:v, updated:Date.now()}; if (cur.text.trim()) put('c', cur);
});
function addAka(){
  const i = $('akaIn'); if (!cur) return;
  const v = i.value.replace(/[\[\]\n]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60).trim(); i.value = ''; if (!v) return;
  const l = akaOf(cur), k = norm(v), o = resolveLink(v);
  if (k===norm(titleOf(cur)) || l.some(a=>norm(a)===k)){ toast('Esta ficha ya se llama así'); return; }
  if (o && o.id!==cur.id){ toast(`«${v}» ya lleva a la ficha «${titleOf(o)}»`); return; }
  if (l.length >= AKA_MAX){ toast(`Hasta ${AKA_MAX} alias por ficha`); return; }
  change({alias:[...l, v]}); paintBack();
}
function dropAka(v){
  const id = cur.id, old = akaOf(cur), k = norm(v), used = [...S.cards.values()].filter(o=>!o.trash && wikiOf(o.text).some(q=>norm(q)===k && resolveLink(q)?.id===id)).length;
  change({alias:old.filter(a=>a!==v)}); paintBack();
  if (used) toast(`Quitaste «${v}»: ${used===1 ? 'una ficha la enlaza' : used + ' fichas la enlazan'} con ese nombre`, ()=>{
    if (cur?.id===id){ change({alias:old}); paintBack(); } else { const c = S.cards.get(id); if (c){ put('c', {...c, alias:old, updated:Date.now()}); render(); } } });
}
$('akaIn').addEventListener('keydown', e=>{ if (e.key==='Enter'){ e.preventDefault(); addAka(); } });
$('akaIn').addEventListener('change', addAka);
function findCard(q){
  const v = norm(q.trim()); if (!v) return null;
  const all = [...S.cards.values()].filter(o=>o.id!==cur.id);
  const byLabel = all.find(o=>norm((o.code?o.code+' · ':'')+titleOf(o))===v);
  if (byLabel) return byLabel;
  const k = v.replace(/^(nro\.?|n\.?º?|#)\s*/,'');
  return all.find(o=>o.code && norm(o.code)===k) || all.find(o=>akaOf(o).some(a=>norm(a)===v)) || all.find(o=>[titleOf(o), ...akaOf(o)].some(a=>norm(a).includes(v))) || null;
}
function addLink(){
  const o = findCard($('linkIn').value);
  if (!o){ toast('No encontré esa ficha'); return; }
  if (!linkedIds(cur).includes(o.id)) change({links:[...(cur.links||[]).filter(id=>S.cards.has(id)), o.id]});
  $('linkIn').value = ''; paintBack();
}
$('linkIn').addEventListener('keydown', e=>{ if (e.key==='Enter'){ e.preventDefault(); addLink(); } });
$('linkIn').addEventListener('change', ()=>{ if (findCard($('linkIn').value) && $('linkIn').value.includes(' · ')) addLink(); });
/* el dorso tiene tamaño fijo: lo que no entra en una línea va a un "+N" desplegable */
function clampChips(box){
  box.querySelector(':scope > .more')?.remove(); const kids = [...box.children]; kids.forEach(k=>k.hidden = false);
  if (!kids.length || box.scrollWidth <= box.clientWidth + 1) return;
  const more = document.createElement('button'); more.className = 'chip2 more'; box.appendChild(more);
  let hid = 0;
  for (let i = kids.length-1; i >= 1 && box.scrollWidth > box.clientWidth + 1; i--){ kids[i].hidden = true; hid++; more.textContent = '+' + hid; }
  if (box.scrollWidth > box.clientWidth + 1 && kids.length){ /* el primero solo tampoco entra: se recorta con puntos suspensivos */ }
  more.dataset.more = box.id;
}
function openMore(boxId, btn){
  const m = $('bMore'), box = $(boxId);
  if (!m.hidden && m.dataset.for === boxId){ m.hidden = true; return; }
  m.dataset.for = boxId; m.innerHTML = '';
  [...box.children].filter(k=>!k.classList.contains('more')).forEach(k=>{ const c = k.cloneNode(true); c.hidden = false; m.appendChild(c); });
  const br = $('back').getBoundingClientRect(), r = btn.getBoundingClientRect(), z = br.width / $('back').offsetWidth || 1;
  m.hidden = false; m.style.left = Math.min((r.left - br.left)/z, $('back').offsetWidth - m.offsetWidth - 12) + 'px'; m.style.top = ((r.bottom - br.top)/z + 6) + 'px';
}
$('back').addEventListener('click', e=>{
  const mb = e.target.closest('[data-more]'); if (mb){ openMore(mb.dataset.more, mb); return; }
  if (!e.target.closest('#bMore')) $('bMore').hidden = true;
  if (e.target.closest('#pinTgl')){ change({pinned:!cur.pinned}); commit(); paintBack(); render(); return; }
  const u = e.target.closest('[data-unlink]'), g = e.target.closest('[data-go]'), t = e.target.closest('[data-tag]');
  const ua = e.target.closest('[data-unaka]'); if (ua){ dropAka(ua.dataset.unaka); return; }
  if (u){ const id = u.dataset.unlink;
    change({links:(cur.links||[]).filter(x=>x!==id)});
    const o = S.cards.get(id); if (o && (o.links||[]).includes(cur.id)) put('c', {...o, links:o.links.filter(x=>x!==cur.id), updated:Date.now()});
    paintBack(); }
  else if (g){ const id = g.dataset.go; commit(); open(id, [cur.id, id]); }
  else if (t){ const tag = t.dataset.tag; close(); $('q').value = tag; render(); }
});

/* ---------- Autocompletar etiquetas ---------- */
const AC = {el:null, start:0, items:[], i:0};
function tagCounts(){ const m = new Map(); [...S.cards.values()].forEach(c=>{ if (c.id!==cur?.id) new Set(tagsOf(c.text)).forEach(t=>m.set(t,(m.get(t)||0)+1)); }); return m; }
function caretXY(el){
  const cs = getComputedStyle(el), m = document.createElement('div');
  for (const k of ['fontFamily','fontSize','fontWeight','lineHeight','letterSpacing','paddingLeft','paddingRight','paddingTop','boxSizing','overflowWrap','width']) m.style[k] = cs[k];
  Object.assign(m.style, {position:'absolute', visibility:'hidden', top:'0', left:'0', whiteSpace: el.tagName==='TEXTAREA' ? 'pre-wrap' : 'pre'});
  m.textContent = el.value.slice(0, el.selectionStart);
  const sp = document.createElement('span'); sp.textContent = '\u200b'; m.appendChild(sp); document.body.appendChild(m);
  const r = el.getBoundingClientRect();
  const x = r.left + sp.offsetLeft - el.scrollLeft, y = r.top + sp.offsetTop - el.scrollTop + (parseFloat(cs.lineHeight) || 20);
  m.remove(); return {x, y};
}
function acClose(){ $('ac').hidden = true; AC.el = null; }
function acUpdate(el){
  const pos = el.selectionStart, before = el.value.slice(0, pos);
  const wl = before.match(/\[\[([^\[\]\n]{0,60})$/);
  if (wl && el.selectionEnd===pos){
    const f = norm(wl[1]), cs = [...S.cards.values()].filter(c=>c.id!==cur?.id && !c.trash);
    const hits = [[], [], [], []]; // título o número que empieza así, alias que empieza así, título que lo contiene, alias que lo contiene
    for (const c of cs){ const t = titleOf(c), n = norm(t);
      if (n.startsWith(f) || (c.code && norm(c.code).startsWith(f))) hits[0].push([c, t]); else if (n.includes(f)) hits[2].push([c, t]);
      if (f) for (const a of akaOf(c)){ const k = norm(a); if (k.startsWith(f)) hits[1].push([c, a, 1]); else if (k.includes(f)) hits[3].push([c, a, 1]); } }
    const lug = linkPlaces().l.filter(w=>norm(w.t).includes(f) && !resolveLink(w.t)).sort((a, b)=>norm(b.t).startsWith(f) - norm(a.t).startsWith(f)).slice(0, 3), cards = hits.flat(), top = [...cards.slice(0, Math.max(4, 6 - lug.length)), ...lug.map(w=>[w, w.t, 0, w.k==='s' ? 'pila · ' + pl(cardsIn(w.o.id).length, 'ficha', 'fichas') : w.o.file.kind==='pdf' ? 'documento' : 'audio'])].slice(0, 6);
    if (!top.length){ acClose(); return; }
    AC.el = el; AC.start = pos - wl[0].length; AC.items = top.map(h=>'[['+h[1]+']]'); AC.i = 0; AC.link = true;
    const box = $('ac');
    box.innerHTML = top.map(([c,v,aka,lg],i)=>`<button role="option" data-i="${i}" aria-selected="${i===0}">${lg ? `<i class="aci">${c.k==='s' ? IC.box : IC.file}</i>` : ''}<span>${esc(v)}</span><small${lg ? ' class="lug"' : aka ? ' class="aka"' : ''}>${esc(lg || (aka ? titleOf(c) : c.code||''))}</small></button>`).join('');
    box.hidden = false;
    const {x, y} = caretXY(el), w = box.offsetWidth, h = box.offsetHeight;
    box.style.left = Math.max(8, Math.min(x, innerWidth - w - 8)) + 'px';
    box.style.top = (y + h + 8 > innerHeight ? y - h - 34 : y + 4) + 'px';
    return;
  }
  AC.link = false;
  const m = before.match(/(^|\s)(#[\p{L}\p{N}_-]*)$/u);
  if (!m || el.selectionEnd !== pos){ acClose(); return; }
  const frag = m[2].toLowerCase(), counts = tagCounts();
  const all = [...counts.entries()].filter(([t])=>t!==frag);
  const f = frag.slice(1);
  const hits = all.filter(([t])=>t.slice(1).startsWith(f)).sort((a,b)=>b[1]-a[1])
    .concat(all.filter(([t])=>!t.slice(1).startsWith(f) && t.includes(f)).sort((a,b)=>b[1]-a[1])).slice(0,6);
  if (!hits.length){ acClose(); return; }
  AC.el = el; AC.start = pos - m[2].length; AC.items = hits.map(h=>h[0]); AC.i = 0;
  const box = $('ac');
  box.innerHTML = hits.map(([t,n],i)=>`<button role="option" data-i="${i}" aria-selected="${i===0}">${esc(t)}<small>${n}</small></button>`).join('');
  box.hidden = false;
  const {x, y} = caretXY(el), w = box.offsetWidth, h = box.offsetHeight;
  box.style.left = Math.max(8, Math.min(x, innerWidth - w - 8)) + 'px';
  box.style.top = (y + h + 8 > innerHeight ? y - h - 34 : y + 4) + 'px';
}
function acPick(i){
  const el = AC.el, t = AC.items[i]; if (!el || !t) return;
  const pos = el.selectionStart; let after = el.value.slice(pos);
  if (AC.link) after = after.replace(/^[^\[\]\n]*\]\]/, '');
  const ins = t + (after.startsWith(' ') || AC.link ? '' : ' ');
  el.value = el.value.slice(0, AC.start) + ins + after;
  const c = AC.start + ins.length; el.setSelectionRange(c, c);
  acClose(); onType(); el.focus();
}
function acKey(e){
  if ($('ac').hidden || AC.el !== e.target) return;
  if (e.key==='Enter' && (e.ctrlKey || e.metaKey)) return acClose(); // pide la ficha siguiente, no la sugerencia
  const n = AC.items.length;
  if (e.key==='ArrowDown' || e.key==='ArrowUp'){ AC.i = (AC.i + (e.key==='ArrowDown'?1:-1) + n) % n;
    $('ac').querySelectorAll('button').forEach((b,j)=>b.setAttribute('aria-selected', j===AC.i)); }
  else if (e.key==='Enter' || e.key==='Tab') acPick(AC.i);
  else if (e.key==='Escape') acClose();
  else return;
  e.preventDefault(); e.stopImmediatePropagation();
}
$('ac').addEventListener('pointerdown', e=>{ const b = e.target.closest('[data-i]'); if (b){ e.preventDefault(); acPick(+b.dataset.i); } });
for (const id of ['ti','ta']){
  $(id).addEventListener('keydown', acKey);
  $(id).addEventListener('input', e=>acUpdate(e.target));
  $(id).addEventListener('click', e=>acUpdate(e.target));
  $(id).addEventListener('blur', ()=>setTimeout(()=>{ if (document.activeElement!==AC.el) acClose(); }, 120));
}
$('ta').addEventListener('scroll', ()=>{ acClose(); $('taHl').scrollTop = $('ta').scrollTop; });
$('hlSw').innerHTML = HLS.map(h=>`<button data-hl="${h.id}" title="${h.name}" style="--hl:${h.hex}"><i></i></button>`).join('');
for (const id of ['hlBtn','hlPop']) $(id).addEventListener('pointerdown', e=>{ if (!e.target.closest('#hlNote')) e.preventDefault(); });
let HLN = -1;
function markAtCaret(){ const ta = $('ta'), a = ta.selectionStart, z = ta.selectionEnd; return (cur?.marks||[]).findIndex(m => z > a ? (m.s < z && m.e > a) : (m.s <= a && m.e >= a)); }
function paintHlNote(){ HLN = markAtCaret(); const m = cur?.marks?.[HLN]; $('hlNoteRow').hidden = !m; $('hlHint').hidden = !!m; $('hlNote').value = m?.n || ''; }
$('hlNote').addEventListener('input', ()=>{ if (HLN < 0 || !cur?.marks?.[HLN]) return; const marks = cur.marks.map((m,i)=> i===HLN ? {...m, n:$('hlNote').value.slice(0,200)} : m); change({marks}); paintHl(); });
$('hlNote').addEventListener('keydown', e=>{ if (e.key==='Enter' && !e.shiftKey){ e.preventDefault(); commit(); closePop(); $('ta').focus(); } if (e.key==='Escape'){ e.stopPropagation(); commit(); closePop(); $('ta').focus(); } });
$('hlNote').addEventListener('blur', ()=>commit());
/* papelito con la nota del resaltado */
function slipShow(el, text, rect){
  let s = $('slip'); if (!s){ s = document.createElement('div'); s.id = 'slip'; s.className = 'slip'; s.setAttribute('role','tooltip'); document.body.appendChild(s); }
  s.textContent = text; s.hidden = false; s.style.setProperty('--hl', el ? getComputedStyle(el).getPropertyValue('--hl') : '#f5d76e');
  const w = s.offsetWidth, h = s.offsetHeight; let x = rect.left + rect.width/2 - w/2, y = rect.top - h - 10;
  if (y < 8) y = rect.bottom + 10; s.style.left = Math.max(8, Math.min(innerWidth - w - 8, x)) + 'px'; s.style.top = y + 'px';
}
function slipHide(){ const s = $('slip'); if (s) s.hidden = true; }
document.addEventListener('pointerover', e=>{ const m = e.target.closest?.('mark.noted'); if (m && !$('board')?.classList.contains('far')) slipShow(m, m.dataset.note, m.getBoundingClientRect()); else if (!e.target.closest?.('#ta')) slipHide(); });
$('ta').addEventListener('pointermove', e=>{ const hit = [...$('taHl').querySelectorAll('mark.noted')].find(m=>[...m.getClientRects()].some(r=>e.clientX>=r.left && e.clientX<=r.right && e.clientY>=r.top && e.clientY<=r.bottom));
  if (hit) slipShow(hit, hit.dataset.note, [...hit.getClientRects()].find(r=>e.clientY>=r.top && e.clientY<=r.bottom) || hit.getBoundingClientRect()); else slipHide(); });
$('ta').addEventListener('pointerleave', slipHide);
addEventListener('scroll', slipHide, true);
$('hlBtn').onclick = () => { const open = $('hlPop').hidden; closePop(); if (open){ paintHlNote(); $('hlSw').querySelectorAll('[data-hl]').forEach(b=>b.setAttribute('aria-pressed', b.dataset.hl===(P.hl||'amarillo'))); $('hlPop').hidden = false; $('hlBtn').setAttribute('aria-expanded','true'); } };
$('hlPop').onclick = e => { const b = e.target.closest('[data-hl]'); if (b){ P.hl = b.dataset.hl; savePrefs(); $('hlBtn').style.setProperty('--hlc', by(HLS,P.hl).hex); applyMark(P.hl); closePop(); } else if (e.target.closest('#hlOff')){ const ta = $('ta'); if (ta.selectionEnd <= ta.selectionStart){ const i = markAtCaret(); if (i >= 0 && cur.marks?.[i]){ change({marks:cur.marks.filter((_,j)=>j!==i)}); commit(); paintHl(); } else toast('Poné el cursor sobre un resaltado o seleccioná texto'); } else applyMark(null); closePop(); } else if (e.target.closest('#hlAll')){ clearMarks(); closePop(); } };
function clearMarks(){ const old = cur?.marks || []; if (!old.length){ toast('Esta ficha no tiene resaltados'); return; } change({marks:[]}); commit(); paintHl(); toast(old.length===1 ? 'Resaltado borrado' : `${old.length} resaltados borrados`, ()=>{ change({marks:old}); commit(); paintHl(); }); }
$('ta').addEventListener('keydown', e=>{ if ((e.ctrlKey||e.metaKey) && e.shiftKey && (e.key==='h' || e.key==='H')){ e.preventDefault(); applyMark(P.hl||'amarillo'); } });
/* agregar etiqueta desde el dorso */
$('tagIn').addEventListener('keydown', e=>{
  if (e.key!=='Enter') return; e.preventDefault();
  const raw = e.target.value.trim().replace(/^#+/,'').replace(/\s+/g,'-'); if (!raw) return;
  const tag = '#' + raw;
  if (tagsOf(cur.text).includes(tag.toLowerCase())){ e.target.value=''; return; }
  const [t,b] = split(cur.text), nb = (b ? b.replace(/\s+$/,'') + ' ' : '') + tag;
  if (t.length + nb.length > MAX){ toast('No entra: la ficha ya está llena'); return; }
  $('ta').value = nb; e.target.value = ''; onType(); paintBack();
});

let HLprev = '';
function shiftMarks(marks, oldB, newB){
  if (!marks?.length || oldB===newB) return marks;
  let p = 0; const ml = Math.min(oldB.length, newB.length);
  while (p < ml && oldB[p]===newB[p]) p++;
  let q = 0; while (q < ml - p && oldB[oldB.length-1-q]===newB[newB.length-1-q]) q++;
  const oldEnd = oldB.length - q, ins = newB.length - q - p, d = newB.length - oldB.length;
  const mv = (x, isEnd) => x < p || (x===p && !isEnd) ? x : x >= oldEnd ? x + d : p + ins;
  return marks.map(m=>({...m, s:mv(m.s,false), e:mv(m.e,true)})).filter(m=>m.e > m.s);
}
function paintHl(){
  const b = $('ta').value, el = $('taHl');
  const ta = $('ta');
  el.innerHTML = fmtMarks(withUrls(withMarks(b, cur?.marks), esc, x=>`<u>${x}</u>`), cur?.marks) + '\n';
  Object.assign(el.style, {top:ta.offsetTop+'px', left:ta.offsetLeft+'px', width:ta.offsetWidth+'px', height:ta.offsetHeight+'px'});
  el.scrollTop = ta.scrollTop;
}
function applyMark(color){
  const ta = $('ta'); let a = ta.selectionStart, z = ta.selectionEnd;
  if (z <= a){ toast('Seleccioná el texto que querés resaltar'); return; }
  const b = ta.value; while (a < z && /\s/.test(b[a])) a++; while (z > a && /\s/.test(b[z-1])) z--;
  let marks = (cur.marks||[]).flatMap(m=>{ if (m.e <= a || m.s >= z) return [m]; const r = []; if (m.s < a) r.push({...m, e:a}); if (m.e > z) r.push({...m, s:z}); return r; });
  if (color) marks.push({s:a, e:z, c:color});
  marks = marks.sort((x,y)=>x.s-y.s).reduce((o,m)=>{ const l = o[o.length-1]; if (l && l.c===m.c && l.e >= m.s){ l.e = Math.max(l.e, m.e); } else o.push({...m}); return o; }, []);
  change({marks}); commit(); paintHl(); ta.focus(); ta.setSelectionRange(z, z);
}
function onType(){
  if (/[\r\n]/.test($('ti').value)) $('ti').value = $('ti').value.replace(/[\r\n]+/g,' ');
  const t = $('ti').value, b = $('ta').value;
  const text = join(t, b.slice(0, MAX - t.length));
  const marks = shiftMarks(cur.marks, HLprev, b); HLprev = b;
  cur = {...cur, text, ...(marks ? {marks} : {}), updated:Date.now()};
  paintHl();
  histTick(); if (cur.text.trim() || isSaved(cur.id)) put('c', cur);
  const card = $('edCard'), dv = isDevil(text);
  { const L = len(text), th = MAX - 66; if ((onType.pl ?? L) < th && L >= th) twBell(); onType.pl = L; }
  if (dv !== card.classList.contains('devil')) paintEditor();
  else { count(); fit($('edFace'), 2.2, .45); }
  $('ed').classList.add('typing'); lxTyped(); mapTyped();
}
$('ti').addEventListener('input', onType); $('ti').addEventListener('blur', ()=>{ $('ti').scrollLeft = 0; });
$('ta').addEventListener('input', onType);
$('ti').addEventListener('keydown', e=>{ if (e.key==='Enter'){ e.preventDefault(); $('ta').focus(); $('ta').setSelectionRange(0,0); } });
$('ta').addEventListener('keydown', e=>{ if (e.key==='Backspace' && $('ta').selectionStart===0 && $('ta').selectionEnd===0){ e.preventDefault(); const t=$('ti'); t.focus(); t.setSelectionRange(t.value.length,t.value.length); } });
$('edCard').addEventListener('animationend', ()=>$('edCard').classList.remove('possess'));
$('ed').addEventListener('pointermove', e=>{ if (!e.target.closest('#edCard')) $('ed').classList.remove('typing'); });

/* paleta de fuentes */
function closePop(){ $('hlPop').hidden = true; $('hlBtn').setAttribute('aria-expanded','false'); $('fontPop').hidden = true; $('fontBtn').setAttribute('aria-expanded','false'); $('colPop').hidden = true; $('colBtn').setAttribute('aria-expanded','false'); }
$('colBtn').onclick = () => { const open = $('colPop').hidden; closePop(); if (open){ $('colPop').hidden = false; $('colBtn').setAttribute('aria-expanded','true'); } };
$('fontBtn').onclick = () => {
  const p = $('fontPop'); if (!p.hidden) return closePop(); closePop();
  p.innerHTML = FONTS.map(f=>`<button data-v="${f.id}" aria-pressed="${f.id===by(FONTS,cur.font).id}"><b style="font-family:${f.fam},cursive;font-size:${Math.round(21*f.s)}px">${f.name}</b><small>Ficha 666</small></button>`).join('');
  p.hidden = false; $('fontBtn').setAttribute('aria-expanded','true');
};
$('fontPop').onclick = e => { const b = e.target.closest('[data-v]'); if (!b) return; change({font:b.dataset.v}); closePop(); $('ta').focus(); };
buildSwatches($('swPaper'), PAPERS, v=>change({paper:v}));
buildSwatches($('swInk'), INKS, v=>change({ink:v}));
$('ruleBtn').onclick = () => { const i = RULES.findIndex(r=>r.id===by(RULES,cur.rule).id); change({rule:RULES[(i+1)%RULES.length].id}); };
$('pileSel').onchange = e => change({stack:e.target.value});
$('scrim').onclick = close;
$('done').onclick = close;
$('prev').onclick = () => go(-1);
$('next').onclick = () => go(1);
$('del').onclick = () => {
  const gone = cur, was = isSaved(gone.id), dk = DOCK;
  if (dk){ lxUndock(); $('lxS')?.focus({preventScroll:true}); }
  cur = null; closePop();
  const ec = $('edCard');
  if (dk) ; else if (was && !matchMedia('(prefers-reduced-motion: reduce)').matches){ ec.classList.add('crumple'); setTimeout(()=>{ $('ed').hidden = true; ec.classList.remove('crumple'); }, 330); } else $('ed').hidden = true;
  if (was){ trashCard(gone); toast('Ficha a la papelera', ()=>{ restoreCard(gone.id); render(); }); }
  render();
};

/* ---------- Aviso con deshacer ---------- */
let toT;
function toast(msg, undo, lab = 'Deshacer'){
  $('toastBtn').textContent = lab;
  $('toastMsg').textContent = msg; $('toast').hidden = false; $('toastBtn').hidden = !undo;
  $('toastBtn').onclick = () => { $('toast').hidden = true; undo && undo(); };
  clearTimeout(toT); toT = setTimeout(()=>$('toast').hidden = true, 6000);
}

/* ---------- Bandeja plegable y pantalla completa ---------- */
function paintFold(){ const f = !!P.trayFold; $('tFold').innerHTML = f ? `<span class="fspool">${spoolSVG(by(THREADS, P.thread).hex)}</span>` : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg>'; $('btools').classList.toggle('folded', f); $('tFold').setAttribute('aria-expanded', String(!f)); $('tFold').title = f ? 'Sacar la bandeja' : 'Guardar la bandeja'; $('tFold').setAttribute('aria-label', $('tFold').title);
  const m = $('mFold'); $('mtools').classList.toggle('folded', f); m.innerHTML = f ? MAP_IC.replace('class="i"','class="fmap"') : $('tFold').innerHTML; for (const a of ['aria-expanded','aria-label','title']) m.setAttribute(a, $('tFold').getAttribute(a)); }
$('tFold').onclick = () => { P.trayFold = !P.trayFold; savePrefs(); paintFold(); };
queueMicrotask(paintFold);
function setFocusMode(on){
  document.body.classList.toggle('focusmode', on);
  if (on){ DC.fullscreen(true); fsAt = Date.now(); if (!$('fmExit')){ const b = document.createElement('button'); b.id = 'fmExit'; b.className = 'fmexit'; b.title = 'Salir de pantalla completa (Esc)'; b.setAttribute('aria-label', b.title); b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/></svg>'; b.onclick = () => setFocusMode(false); document.body.appendChild(b); } toast('Pantalla completa. Esc o F para salir'); }
  else { DC.fullscreen(false); fsAt = Date.now(); $('fmExit')?.remove(); }
  setTimeout(()=>{ sizeBoard?.(); drawMini?.(); mapReady(); if ($('lx')) render(); }, 60);
}
$('tFull').onclick = () => setFocusMode(!document.body.classList.contains('focusmode'));
let fsAt = 0;
DC.onResize(async ()=>{ if (Date.now() - fsAt > 1200 && !(await DC.isFullscreen()) && document.body.classList.contains('focusmode')) setFocusMode(false); });
document.addEventListener('keydown', e=>{
  if (e.target.closest?.('input, textarea, select') || e.target.isContentEditable || e.ctrlKey || e.metaKey || e.altKey || edOn()) return;
  if (e.key==='Escape' && document.body.classList.contains('focusmode')){ setFocusMode(false); }
  else if ((e.key==='f' || e.key==='F') && ($('board') || $('lmap') || !$('tams').hidden)){ e.preventDefault(); setFocusMode(!document.body.classList.contains('focusmode')); }
});
/* ---------- Descripción de pila ---------- */
function openDesc(id, anchor){
  const st = S.stacks.get(id); if (!st) return; $('descPop')?.remove();
  const m = document.createElement('div'); m.id = 'descPop'; m.className = 'descpop';
  m.innerHTML = `<label for="descTa">Descripción de “${esc(st.name)}”</label><textarea id="descTa" maxlength="300" rows="5" placeholder="De qué trata esta pila. Se ve en la ficha de arriba."></textarea><div class="drow"><span id="descN"></span><button id="descOk">Listo</button></div>`;
  document.body.appendChild(m); const ta = m.querySelector('textarea'); ta.value = st.desc || '';
  const r = anchor ? anchor.getBoundingClientRect() : {left:innerWidth/2 - 170, bottom:innerHeight/2 - 120, width:0};
  m.style.left = Math.max(8, Math.min(innerWidth - m.offsetWidth - 8, r.left + r.width/2 - m.offsetWidth/2)) + 'px'; m.style.top = (r.bottom + 10) + 'px';
  const cnt = () => m.querySelector('#descN').textContent = `${ta.value.length} / 300`; cnt();
  const save = () => { const o = S.stacks.get(id); if (o && (o.desc||'') !== ta.value){ put('s', {...o, desc:ta.value, updated:Date.now()}); } };
  ta.addEventListener('input', ()=>{ cnt(); save(); });
  const close = () => { save(); m.remove(); document.removeEventListener('pointerdown', out, true); render(); };
  const out = e => { if (!m.contains(e.target)) close(); };
  setTimeout(()=>document.addEventListener('pointerdown', out, true), 0);
  m.querySelector('#descOk').onclick = close;
  ta.addEventListener('keydown', e=>{ if (e.key==='Escape' || (e.key==='Enter' && (e.ctrlKey||e.metaKey))){ e.preventDefault(); e.stopPropagation(); close(); } });
  setTimeout(()=>ta.focus(), 0);
}
/* ---------- Trabar y menú contextual propio ---------- */
const viewLocked = () => !!P.vlock?.[BOARD];
function setViewLock(on){
  const v = {...(P.vlock||{})}; if (on) v[BOARD] = 1; else delete v[BOARD]; P.vlock = v; savePrefs(); sfx('pin'); setLasso(false); clearSel(); paintVLock();
  toast(on ? 'Vista trabada: nada se mueve hasta que la destrabes' : 'Vista destrabada', ()=>setViewLock(!on));
}
function paintVLock(){ const on = viewLocked(), b = $('tLock'); $('board')?.classList.toggle('vlock', on); b.setAttribute('aria-pressed', on); b.dataset.n = on ? 'Destrabar la vista (T)' : 'Trabar la vista (T)'; b.setAttribute('aria-label', b.dataset.n); b.innerHTML = on ? IC.lock : IC.unlock; }
$('tLock').onclick = () => setViewLock(!viewLocked());
function markLocks(){
  const bd = $('board'); if (!bd) return; paintVLock();
  const set = (el, on) => { el.classList.toggle('locked', on); let t = el.querySelector(':scope > .tack');
    if (on && !t){ t = document.createElement('button'); t.className = 'tack'; t.title = 'Trabado. Tocá el candado para destrabar'; t.setAttribute('aria-label', 'Destrabar'); el.appendChild(t); }
    if (!on && t) t.remove(); };
  bd.querySelectorAll('.bi').forEach(el=>set(el, !!mapOf(el.dataset.k).get(el.dataset.id)?.lock));
  bd.querySelectorAll('.sticky').forEach(el=>set(el, !!S.notes.get(el.dataset.n)?.lock));
  bd.querySelectorAll('.carton').forEach(el=>set(el, !!S.cartons.get(el.dataset.g)?.lock));
}
$('desk').addEventListener('pointerdown', e=>{ if (e.target.closest('.tack') && !LASSO) e.stopPropagation(); }, true);
$('desk').addEventListener('click', e=>{ const t = e.target.closest('.tack'); if (!t) return; e.stopPropagation(); e.preventDefault(); const k = selKey(t.parentElement), o = keyObj(k); if (!o) return;
  lastRec = 0; put(k[0], {...o, lock:false, updated:Date.now()}); sfx('pin'); render(); toast('Destrabado', undo); }, true);
function nudgeLocked(el){ if (!el) return; el.classList.remove('nudge'); void el.offsetWidth; el.classList.add('nudge'); toast('Está trabado. Tocá el candado para destrabar'); }
function setObj(k, id, patch){ const o = mapOf(k).get(id); if (!o) return; put(k, {...o, ...patch, updated:Date.now()}); render(); }
function ctxClose(){ $('ctx')?.remove(); }
/* ---------- selector de tableros ---------- */
const mvRows = (k, id) => boards().length > 1 ? ['-', ...boards().filter(b=>b.id!==BOARD).map(b=>({icon:IC.box, label:`Mover a «${b.name}»`, run:()=>moveToBoard(k, id, b.id)}))] : [];
function moveToBoard(k, id, to){
  const o = mapOf(k).get(id); if (!o) return;
  const all0 = k==='s' ? inside(id) : new Set(), pack = k==='s' ? [...[...all0].map(x=>['s', S.stacks.get(x)]), ...[...S.cards.values()].filter(c=>all0.has(stackOf(c))).map(c=>['c', c])] : [['c', o]];
  const ids = new Set(pack.map(([,x])=>x.id));
  for (const [kk, x] of pack) put(kk, {...x, ws:to, ...(kk==='c' && k==='c' ? {stack:INBOX, bx:undefined, by:undefined, clip:undefined} : {}), ...(x.id===id && k==='s' ? {bx:undefined, by:undefined, up:undefined, cg:undefined, ln:undefined} : {}), file:undefined, wf:undefined, updated:Date.now()});
  if (k==='s'){ const shs = [...all0].flatMap(sheetsAll), scs = new Set([...all0, ...shs.map(v=>v.id)]); shs.forEach(v=>put('v', {...v, ws:to, updated:Date.now()})); // sus corchos van con la pila
    for (const kk of ['n','g','l']) [...mapOf(kk).values()].filter(x=>scs.has(x.scope)).forEach(x=>{ ids.add(x.id); put(kk, {...x, ws:to, updated:Date.now()}); }); }
  const all = [...S.threads.values()], goes = e => ids.has(baseEnd(e)); for (let n = -1; n !== ids.size;){ n = ids.size; all.forEach(t=>{ if (goes(t.a) && goes(t.b)) ids.add(t.id); }); }
  all.forEach(t=>{ if (ids.has(t.id)) put('t', {...t, ws:to, updated:Date.now()}); else if (goes(t.a) || goes(t.b)) drop('t', t.id); });
  render(); toast(k==='s' ? `Pila movida a «${boardName(to)}»` : `Ficha movida a «${boardName(to)}»`, ()=>undo());
}
function switchBoard(id){
  if (id === BOARD) return; BOARD = id; P.board = id; savePrefs(); UNDO.length = 0; REDO.length = 0;
  closeTMenu?.(); if (location.hash && location.hash !== '#') location.hash = ''; render(); padPaint(); toast(`Tablero: ${boardName(id)}`);
}
function askBoardName(title, init, anchor, done, check, blank){
  $('bnPop')?.remove();
  const m = document.createElement('div'); m.id = 'bnPop'; m.className = 'descpop bnpop';
  m.innerHTML = `<label for="bnIn"></label><input id="bnIn" maxlength="40" autocomplete="off"><div class="drow"><span class="bnerr"></span><button class="tb" data-ok>Listo</button></div>`;
  m.querySelector('label').textContent = title; document.body.appendChild(m);
  const inp = m.querySelector('input'); inp.value = init || '';
  const r = anchor?.getBoundingClientRect?.() || {left:innerWidth/2, bottom:80, width:0};
  m.style.left = Math.max(8, Math.min(innerWidth - m.offsetWidth - 8, r.left + r.width/2 - m.offsetWidth/2)) + 'px'; m.style.top = Math.min(r.bottom + 10, innerHeight - m.offsetHeight - 10) + 'px';
  const close = () => { m.remove(); document.removeEventListener('pointerdown', out, true); };
  const ok = () => { const v = inp.value.trim(); if (!v && !blank) { close(); return; }
    const er = check ? check(v) : boards().some(b=>norm(b.name)===norm(v) && b.name!==init) ? 'Ya hay un tablero con ese nombre' : ''; if (er){ m.querySelector('.bnerr').textContent = er; return; }
    close(); done(v); };
  const out = e => { if (!m.contains(e.target)) close(); };
  inp.addEventListener('keydown', e=>{ if (e.key==='Enter'){ e.preventDefault(); ok(); } if (e.key==='Escape') close(); });
  m.querySelector('[data-ok]').onclick = ok;
  setTimeout(()=>document.addEventListener('pointerdown', out, true), 0); inp.focus(); inp.select();
}
function boardMenu(anchor){
  const r = anchor.getBoundingClientRect(), ev = {clientX:r.left, clientY:r.bottom + 6};
  const check = '<svg viewBox="0 0 24 24"><path d="M5 12l5 5 9-10"/></svg>';
  const rows = boards().map(b=>({icon: b.id===BOARD ? check : '', label:b.name, run:()=>switchBoard(b.id)}));
  rows.push('-', {icon:IC.plus, label:'Nuevo tablero…', run:()=>askBoardName('Nombre del tablero nuevo', '', anchor, v=>{ const id = 'b-' + Date.now().toString(36) + Math.random().toString(36).slice(2,6); put('b', {id, name:v, created:Date.now(), updated:Date.now()}); switchBoard(id); })},
    {icon:IC.name, label:'Renombrar este tablero…', run:()=>askBoardName('Nombre del tablero', boardName(BOARD), anchor, v=>{ const o = S.boards.get(BOARD) || {id:BOARD, created:0}; put('b', {...o, name:v, updated:Date.now()}); render(); })}, ...(canRoll() && P.view==='free' ? [{icon:ROLL_IC, label:'Enrollar esta pizarra…', run:()=>rollDlg()}] : []));
  if (!boards().some(b=>S.boards.get(b.id)?.demo)) rows.push({icon:IC.open, label:'Tablero de ejemplo', run:demoBoard});
  if (S.boards.get(BOARD)?.demo) rows.push({icon:IC.trash, label:'Borrar el ejemplo', danger:true, run:()=>dropDemo(BOARD)});
  else if (BOARD !== MAIN) rows.push({icon:IC.trash, label:'Borrar este tablero', danger:true, run:()=>{
    const busy = S.cards.size + S.stacks.size + S.notes.size + S.cartons.size + S.files.size + S.lines.size;
    if (busy){ toast('Para borrar un tablero, primero vacialo: tirá o mové sus fichas, pilas y cosas del corcho'); return; }
    const id = BOARD; [...S.sheets.values()].forEach(v=>drop('v', v.id)); padMove(id); switchBoard(MAIN); drop('b', id); render(); }});
  ctxOpen(ev, rows);
}
document.addEventListener('click', e=>{ const t = e.target.closest?.('.btab'); if (!t) return;
  if (t.classList.contains('on') && !location.hash.replace('#','')){ e.preventDefault(); boardMenu(t); }
  else if (e.altKey){ e.preventDefault(); boardMenu(t); } }, true);
document.addEventListener('contextmenu', e=>{ const t = e.target.closest?.('.btab'); if (!t) return; e.preventDefault(); e.stopPropagation(); boardMenu(t); }, true);
function ctxOpen(e, rows){
  ctxClose(); if (!rows.length) return; if (ctxMore.length){ rows = [...ctxMore, ...rows]; ctxMore = []; }
  const m = document.createElement('div'); m.id = 'ctx'; m.className = 'ctx'; m.setAttribute('role','menu');
  m.innerHTML = rows.map((r,i)=> r==='-' ? '<hr>' : r.hd ? `<div class="hd" role="presentation">${esc(r.hd)}</div>` : r.vv ? `<div class="vv" role="group" aria-label="Ver en"><span>Ver en</span>${r.vv.map((w,j)=>`<button role="menuitem" data-i="${i}" data-j="${j}" aria-label="${w.label}" title="${w.label}"${w.off ? ' disabled' : ''}>${w.icon}</button>`).join('')}</div>` : r.sw ? `<div class="csw${r.t ? ' con' : ''}" role="group" aria-label="${r.label}">${r.t ? `<span>${r.t}</span>` : ''}${r.sw.map((w,j)=>`<button role="menuitemradio" data-i="${i}" data-j="${j}" class="${w.star || w.spr ? 'est' : ''}" aria-label="${w.label}" title="${w.label}" aria-checked="${!!w.on}" style="${w.star ? `--e:var(--e-${w.star})` : w.spr ? `--e:${/^j-/.test(w.spr) && !stkBase(w.spr.slice(2)) ? `url(${STK.url.get(w.spr.slice(2)) || ''})` : `var(--x-${w.spr})`}` : `--c:${w.hex}`}"></button>`).join('')}</div>` : `<button role="menuitem" data-i="${i}" class="${r.danger ? 'danger' : ''}"${r.pad ? ` style="padding-left:${10 + Math.min(r.pad, 6)*18}px"` : ''}><span class="ci">${r.icon||''}</span>${esc(r.label)}${r.key ? `<kbd>${r.key}</kbd>` : ''}</button>`).join('');
  document.body.appendChild(m);
  const w = m.offsetWidth, h = m.offsetHeight;
  m.style.left = Math.min(e.clientX, innerWidth - w - 8) + 'px'; m.style.top = Math.min(e.clientY, innerHeight - h - 8) + 'px';
  m.addEventListener('click', ev=>{ const b = ev.target.closest('[data-i]'); if (!b) return; ctxClose(); const r = rows[+b.dataset.i]; (r.sw ? r.sw[+b.dataset.j] : r.vv ? r.vv[+b.dataset.j] : r).run(); });
  m.querySelector('button')?.focus({preventScroll:true});
}
const IC = {
  open:'<svg viewBox="0 0 24 24"><path d="M5 4h10l4 4v12H5z M15 4v4h4"/></svg>',
  lock:'<svg viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="9" rx="1.5"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>',
  unlock:'<svg viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="9" rx="1.5"/><path d="M8 11V8a4 4 0 0 1 7.5-2"/></svg>',
  front:'<svg viewBox="0 0 24 24"><rect x="9" y="9" width="11" height="11"/><path d="M4 15V4h11"/></svg>',
  back:'<svg viewBox="0 0 24 24"><rect x="4" y="4" width="11" height="11"/><path d="M20 9v11H9"/></svg>',
  pen:'<svg viewBox="0 0 24 24"><path d="M14.5 4.5l5 5L9 20H4v-5z"/></svg>',
  trash:'<svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></svg>',
  pin:'<svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="4"/><path d="M12 12v9"/></svg>',
  tape:'<svg viewBox="0 0 24 24"><path d="M3.5 10.5l16-4.2 1.2 5.3-16 4.2z M7 9.6l1.2 5.3 M16.3 7.2l1.2 5.3"/></svg>',
  plus:'<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
  note:'<svg viewBox="0 0 24 24"><path d="M5 5h14v10l-4 4H5z M15 19v-4h4"/></svg>',
  box:'<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14"/><path d="M3 9h18"/></svg>',
  photo:'<svg viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="16"/><path d="M4 16l5-5 4 4 2-2 5 5"/></svg>',
  name:'<svg viewBox="0 0 24 24"><path d="M5 19h14M7 15l5-10 5 10M9 11h6"/></svg>',
};
IC.file = '<svg viewBox="0 0 24 24"><path d="M4 10h16v10H4z M6 10V6h12v4 M8 6V4h8v2 M10 14.500h4"/></svg>'; IC.old = '<svg viewBox="0 0 24 24"><path d="M4 5v5h5M4.500 10a8 8 0 1 1-.5 4M12 8v4.500l3 2"/></svg>'; IC.many = '<svg viewBox="0 0 24 24"><path d="M4 6.500l1.500 1.500L8 5M4 12.500l1.500 1.500L8 11M4 18.500l1.500 1.500L8 17M11.500 7H20M11.500 13H20M11.500 19H20"/></svg>'; IC.up = '<svg viewBox="0 0 24 24"><path d="M5 5h14M12 20V9M8 13l4-4 4 4"/></svg>'; IC.ring = '<svg viewBox="0 0 24 24"><circle cx="8" cy="8" r="4.500"/><path d="M11 9.500h10v9H9v-6"/></svg>'; let ctxMore = [];
const zFront = () => Date.now(), zBack = () => -Date.now();
/* La ficha tiene el mismo menú en todas las vistas: arriba lo común, después lo propio de cada una (`own`) y al final `end` */
const vIco = v => $(v).querySelector('svg').outerHTML, noSep = l => l.filter(r=>r!=='-');
const VNOW = () => $('board') ? 'free' : $('lmap') ? 'map' : lxOn() ? 'list' : 'grid', VNAME = {free:'En el corcho', map:'En el mapa', list:'En el índice', grid:'En las tarjetas'};
const verEn = (go, now = VNOW()) => ({vv:[['grid','vGrid','las tarjetas'],['list','vList','el índice'],['free','vFree','el corcho'],['map','vMap','el mapa']].map(([v, b, l])=>({icon:vIco(b), label:'Ver en ' + l, off:v===now, run:()=>go[v]()}))});
function cardMenu(e, id, {own = [], top = [], end, el, ren, dup, now, goF} = {}){
  const c = S.cards.get(id); if (!c) return; own = own.filter(Boolean);
  ctxOpen(e, [...top, {icon:IC.open, label:'Abrir ficha', key:'clic', run:()=>open(id, shown.includes(id) ? shown : undefined)}, {icon:IC.pen, label:'Renombrar', key:'F2', run:ren || (()=>cardRename(id, el))}, {icon:IC.mark, label:'Marcas…', run:()=>marksOpen([id])}, '-', verEn({grid:()=>goGrid('c', id), list:()=>goIndex(id), free:goF || (()=>goCork(id, e)), map:()=>setMap(id)}, now), '-',
    intoRow(['c:' + id], e), dup || {icon:IC.dup, label:'Duplicar en el corcho', run:()=>dupCard(id, $('board') && el)}, ...(histOf(id).length ? [{icon:IC.old, label:'Versiones anteriores…', run:()=>histDlg(id)}] : []), {icon:IC.print, label:'Imprimir…', run:()=>exportDlg([id])}, ...(c.src ? [{icon:IC.open, label:`Ver en el PDF, página ${+c.src.p||1}`, run:()=>goSrc(c.src)}] : []),
    ...(own.length ? ['-', {hd:VNAME[VNOW()]}, ...own] : []), '-', end || {icon:IC.trash, label:'Tirar a la papelera', danger:true, run:()=>{ trashCard(c); render(); toast('Ficha a la papelera', undo); }}]);
}
function pileMenu(e, id, {own = [], top = [], end, el, ren, key, envRows, into, goF} = {}){
  const p = S.stacks.get(id); if (!p) return; own = own.filter(Boolean);
  ctxOpen(e, [...top, {icon:IC.open, label:p.env ? 'Ver todo lo de adentro' : 'Abrir pila', key, run:()=>{ location.hash = id; }}, ren, {icon:IC.name, label:'Descripción…', run:()=>openDesc(id, el)}, '-', verEn({grid:()=>goGrid('s', id), list:()=>goPileIx(id), free:goF || (()=>jumpTo('s', id)), map:()=>{ P.view = 'map'; savePrefs(); location.hash===`#${id}` ? render() : location.hash = id; }}), '-', into || intoRow(['s:' + id], e), ...envRows,
    ...(own.length ? ['-', {hd:VNAME[VNOW()]}, ...own] : []), '-', ...(end ? [end] : [{icon:IC.trash, label:'Tirar la pila', danger:true, run:()=>delPile(id)}])]);
}
/* un cajón, esté donde esté: la página, el estante o el inicio */
const MATHEX = {roble:'#a8703c', verde:'#4d6b56', gris:'#85898b', bordo:'#6f2530'};
function boxMenu(e, id, el){
  const f = S.files.get(id), upd = o => { put('f', {...S.files.get(id), ...o, updated:Date.now()}); render(); shelfX(); }, go = v => { shelfX(true); BOXV = null; P.view = v; savePrefs(); location.hash.slice(1)===id ? render() : location.hash = id; }, at = el.getBoundingClientRect();
  ctxOpen(e, [{hd:f.name}, {icon:IC.open, label:'Abrir el cajón', key:'clic', run:()=>{ shelfX(true); openBox(id); }}, {icon:IC.pin, label:'Ver en el corcho', run:()=>go('free')}, {icon:IC.plus, label:'Ficha nueva adentro', run:()=>{ shelfX(true); openBox(id); setTimeout(()=>{ if (fileV()===id) create(); }, 80); }}, '-',
    {icon:IC.name, label:'Renombrar…', run:()=>askBoardName('Nombre del fichero', f.name, {getBoundingClientRect:()=>at}, v=>upd({name:v}), v=>nameTaken('f', v, id) ? 'Ya hay un fichero con ese nombre' : '')},
    {t:'Color', label:'Color del cajón', sw:MATS.map(m=>({hex:MATHEX[m.id], label:m.name, on:m.id===(f.mat || 'roble'), run:()=>upd({mat:m.id})}))}, '-',
    {icon:IC.trash, label:'Borrar fichero', danger:true, run:()=>{ delFile(id); shelfX(); }}]);
}
function delFile(id){
  const f = S.files.get(id); if (!f) return; const inn = inFile(f.id), at = fview()===id; lastRec = 0;
  inn.cards.forEach(c=>put('c', {...c, file:'', updated:Date.now()})); [...inn.piles, ...piles().filter(p=>p.roll && p.file===f.id)].forEach(p=>put('s', {...p, file:'', updated:Date.now()})); [...S.sheets.values()].filter(v=>v.file===f.id).forEach(v=>put('v', {...v, file:undefined, updated:Date.now()}));
  const kept = scopeOut(f.id, INBOX, f.name); drop('f', f.id); if (at) location.hash = 'ficheros'; else render();
  toast(`Fichero “${f.name}” borrado. Lo guardado volvió al tablero${kept ? ', y lo de su corcho quedó en otro corcho' : ''}`, undo);
}
const pinnedRow = id => ({icon:IC.up, label:S.cards.get(id)?.pinned ? 'Desfijar' : 'Fijar arriba de todo', run:()=>setObj('c', id, {pinned:!S.cards.get(id).pinned})});
/* el título se cambia ahí mismo, sin abrir la ficha */
function cardRename(id, el){ const c = S.cards.get(id); if (!c) return; const [t, b] = split(c.text); askBoardName('Título de la ficha', t, el, v=>{ const now = S.cards.get(id); if (!now || v===split(now.text)[0]) return; lastRec = 0; put('c', {...now, text:join(v, split(now.text)[1]), updated:Date.now()}); render(); }, ()=>'', !!b.trim()); const i = $('bnIn'); if (i){ i.maxLength = Math.min(80, MAX - b.length); i.value = t; i.select(); } }
/* a su lugar en las tarjetas */
function goGrid(k, id){
  const o = mapOf(k).get(id); if (!o) return; if (DOCK) lxUndock(); const at = k==='c' ? homeCard(o) : homePile(o), h = at===INBOX ? '' : at; if (k==='c') HERE = {id, v:'grid'}; P.view = 'grid'; savePrefs(); $('q').value = ''; if (lxFiltered() && !(k==='c' && lxPass(o))) lxReset(); if (location.hash.slice(1)!==h) location.hash = h; else render();
  setTimeout(()=>{ const el = document.querySelector(`#desk .grid ${k==='c' ? `> .card[data-id="${CSS.escape(id)}"]` : `.pile[data-pile="${CSS.escape(id)}"]`}`); if (!el) return; el.scrollIntoView({block:'center'}); el.classList.add('spot'); setTimeout(()=>el.classList.remove('spot'), 2200); }, 60);
}
function goPileIx(id){ const p = S.stacks.get(id); if (!p) return; const at = homePile(p), h = at===INBOX ? '' : at; P.view = 'list'; savePrefs(); $('q').value = ''; if (lxFiltered()) lxReset(); LX.sel = null; if (location.hash.slice(1)!==h) location.hash = h; else render(); setTimeout(()=>{ if (lxOn() && LX.at.has('s:' + id)){ lxPick('s:' + id); lxShow('s:' + id, true); } }, 60); }
/* F2 cambia el título de la ficha que tiene el foco, o de la elegida */
document.addEventListener('keydown', e=>{
  if (e.key!=='F2' || lxOn() || edOn() || e.target.closest?.('input, textarea, [contenteditable]')) return; const f = document.activeElement?.closest?.('.card[data-id], .mnode[data-id], .bi, .pile[data-pile]'), one = SEL.size===1 && [...SEL][0], b = f?.closest('.bi') || f, o = one && keyObj(one), id = o ? o.ref || o.id : b?.dataset.k==='n' ? S.notes.get(b.dataset.id)?.ref : b?.dataset.id || b?.dataset.pile || (mapOn() ? MV.sel : '');
  if (S.cards.has(id)){ e.preventDefault(); cardRename(id, b || document.querySelector(`[data-id="${CSS.escape(id)}"]`)); } else if (S.stacks.has(id)){ e.preventDefault(); askBoardName('Nombre de la pila', S.stacks.get(id).name, b, v=>setObj('s', id, {name:v}), v=>nameTaken('s', v, id) ? 'Ya hay una pila con ese nombre' : ''); }
});
document.addEventListener('contextmenu', e=>{
  const t = e.target;
  if (t.closest('input, textarea, select, [contenteditable="true"], .tnote')) return; // menú nativo para escribir, pegar, ortografía
  e.preventDefault(); ctxClose(); { const g = t.closest?.('.tag, [data-ltg]'), k = g && tagFix(g.dataset.ltg || g.textContent); ctxMore = k && !t.closest('#ed') ? [{icon:IC.ring, label:`Colgar ${k} en una argolla`, run:()=>newRing([k])}, '-'] : []; }
  const mq = mkAt(t); if (mq) return mkMenu(e, mq);
  if (pinPalette(e)) return;
  const bx = t.closest('.drawer[data-file], #shelf .drawer[data-pile]'), bi_ = bx && (bx.dataset.file || bx.dataset.pile); if (bx) return S.files.has(bi_) ? boxMenu(e, bi_, bx) : undefined;
  const tr = t.closest('.trashed .tcard'); if (tr) return trashMenu(e, tr.dataset.x);
  if (t.closest('a.bin')) return ctxOpen(e, [{icon:IC.trash, label:'Abrir la papelera', key:'clic', run:()=>{ location.hash = 'papelera'; }}]);
  const clEl = t.closest('.bi[data-cl]'), clKs = clEl ? mates(clEl).map(selKey) : null;
  const lockRow = (k, id, o) => { const on = clKs ? clKs.some(x=>keyObj(x)?.lock) : !!o?.lock; return {icon: on ? IC.unlock : IC.lock, label: on ? 'Destrabar' : 'Trabar en su lugar', run:()=>{ lastRec = 0; clKs?.forEach(x=>put(x[0], {...keyObj(x), lock:!on, updated:Date.now()})); setObj(k, id, {lock:!on}); }}; };
  const pinOf = (k, id, o, it) => it.matches('.hung') ? [] : pinRow(k + ':' + id, it); // colgada de un cordel va con broche
  const envRows = id => { const p = S.stacks.get(id); return [...(p.env && $('board')?.contains(t) ? [{icon:IC.env, label:envOpen(id) ? 'Cerrar el sobre' : 'Abrir el sobre', run:()=>envToggle(id)}] : []), {icon:p.env ? IC.box : IC.env, label:p.env ? 'Volver a pila' : 'Guardar en un sobre', run:()=>setObj('s', id, {env:p.env ? undefined : true})}]; };
  const pkRow = id => { const pk = t.closest?.('.pk')?.dataset.pk; return pk ? [{icon:IC.open, label:'Sacar esta ficha', run:()=>pkOut(pk, id)}, '-'] : []; };
  const renRow = (id, el) => ({icon:IC.pen, label:'Renombrar…', run:()=>askBoardName('Nombre de la pila', S.stacks.get(id).name, el, v=>setObj('s', id, {name:v}), v=>nameTaken('s', v, id) ? 'Ya hay una pila con ese nombre' : '')});
  const zClip = z => { lastRec = 0; clKs.forEach((x,i)=>put(x[0], {...keyObj(x), zt:z+i, updated:Date.now()})); render(); };
  const zRows = (k, id) => [{icon:IC.front, label:'Traer al frente', run:()=>clKs ? zClip(zFront()) : setObj(k, id, {zt:zFront()})}, {icon:IC.back, label:'Mandar al fondo', run:()=>clKs ? zClip(zBack()) : setObj(k, id, {zt:zBack()})}, ...(clEl ? clipRows(clEl) : [])];
  const lnE = t.closest('#lines [data-l]'), lnO = lnE && S.lines.get(lnE.dataset.l);
  if (lnO) return ctxOpen(e, [{icon:IC.name, label:'Nombre…', run:()=>lineMenu(lnO.id, e)}, {icon:IC.row, label:'Ordenar parejo', run:()=>lineEven(lnO.id)}, {icon:IC.back, label:'Descolgar todo', run:()=>lineClear(lnO.id)}, '-', lockRow('l', lnO.id, lnO), {icon:IC.trash, label:'Borrar cordel', danger:true, run:()=>delLine(lnO.id)}]);
  const lb = t.closest('.lightbox');
  if (lb){ const btn = q => lb.querySelector(q); const an = btn('[data-an]'), fr = btn('[data-fr]');
    const cutRow = {icon:CUT_IC, label: lb.cut?.on ? 'Dejar de recortar' : 'Recortar una zona', run:()=>lb.cut?.set(!lb.cut.on)};
    if (lb.classList.contains('pdfbox')) return ctxOpen(e, [cutRow, {icon:IC.open, label:'Abrir afuera', run:()=>btn('a.tb')?.click()}, '-', {icon:IC.open, label:'Cerrar', key:'Esc', run:()=>btn('[data-x]')?.click()}]);
    return ctxOpen(e, [{icon:IC.pen, label: an?.textContent.replace(/^[✎✓]\s*/,'') || 'Anotar', run:()=>an?.click()}, {icon:IC.pin, label:'Clavar chinches', run:()=>btn('[data-pins]')?.click()}, cutRow, {icon:IC.photo, label: fr?.textContent==='Polaroid' ? 'Mostrar como polaroid en el corcho' : 'Mostrar completa en el corcho', run:()=>fr?.click()}, '-', {icon:IC.open, label:'Cerrar', key:'Esc', run:()=>btn('[data-x]')?.click()}]); }
  if (!$('ed').hidden && t.closest('#ed')){ const c = cur; if (!c) return;
    return ctxOpen(e, [{icon:IC.pen, label:'Resaltar…', run:()=>$('hlBtn').click()}, ...(c.marks?.length ? [{icon:IC.trash, label:'Borrar todos los resaltados', run:()=>clearMarks()}] : []), {icon:IC.open, label:'Dar vuelta la ficha', key:'Alt+V', run:()=>$('flipBtn').click()}, ...(histOf(c.id).length ? [{icon:IC.back, label:'Versiones anteriores…', run:()=>histDlg(c.id)}] : []), {icon:IC.pin, label: c.pinned ? 'Desfijar' : 'Fijar arriba de todo', run:()=>{ change({pinned:!c.pinned}); commit(); }},
      '-', {icon:IC.name, label:'Listo', run:()=>$('done').click()}, {icon:IC.trash, label:'Tirar a la papelera', danger:true, run:()=>$('del').click()}]); }
  const bd = $('board');
  if (bd && bd.contains(t)){
    const it = t.closest('.bi'), st = !it && t.closest('.sticky'), cg = !it && !st && t.closest('.carton');
    if (it?.dataset.k==='n'){ const id = it.dataset.id, o = S.notes.get(id); if (!o) return;
      if (S.stacks.has(o.ref)) return pileMenu(e, o.ref, {el:it, top:pkRow(o.ref), envRows:envRows(o.ref), ren:renRow(o.ref, it), into:intoRow(['n:' + id], e), own:[{icon:IC.find, label:'Verla en el corcho principal', run:()=>jumpTo('s', o.ref)}, ...hungRows('n', id), ...pinOf('n', id, o, it), lockRow('n', id, o), ...zRows('n', id)], end:{icon:IC.trash, label:'Sacar de este corcho', danger:true, run:()=>delCopy(id)}});
      return cardMenu(e, o.ref, {el:it, own:[{icon:IC.find, label:o.pl ? 'Verla en el corcho principal' : 'Ir a la original', run:()=>jumpTo('c', o.ref)}, ...hungRows('n', id), ...pinOf('n', id, o, it), lockRow('n', id, o), ...zRows('n', id)], dup:{icon:IC.dup, label:o.pl ? 'Duplicar en el corcho' : 'Otro duplicado', run:()=>dupCard(o.ref, it)}, end:{icon:IC.trash, label:o.pl ? 'Sacar de este corcho' : 'Quitar duplicado', danger:true, run:()=>delCopy(id)}}); }
    if (it){ const k = it.dataset.k, id = it.dataset.id, o = mapOf(k).get(id);
      const own = [...hungRows(k, id), ...pinOf(k, id, o, it), lockRow(k, id, o), ...zRows(k, id), ...noSep(mvRows(k, id))];
      return k==='s' ? pileMenu(e, id, {el:it, key:'clic', top:pkRow(id), envRows:envRows(id), ren:renRow(id, it), own}) : cardMenu(e, id, {el:it, own}); }
    if (st?.matches('.ring')){ const id = st.dataset.n, n = S.notes.get(id), rc = t.closest('[data-rc]')?.dataset.rc, on = ringOpen(id); if (!n) return;
      return ctxOpen(e, [...(on && rc ? [{icon:IC.open, label:'Abrir ficha', key:'clic', run:()=>open(rc)}, {icon:IC.find, label:'Ir a su lugar en el corcho', run:()=>jumpTo('c', rc)}, '-'] : []), {icon:IC.ring, label:on ? 'Cerrar la argolla' : 'Abrir en abanico', key:on ? '' : 'clic', run:()=>ringToggle(id)}, {icon:IC.name, label:'Etiquetas…', run:()=>ringTags(id, e)}, {icon:IC.row, label:'Ver en el índice', run:()=>ringGo(id, 'list')}, {icon:MAP_IC, label:'Ver en el mapa', run:()=>ringGo(id, 'map')}, {icon:IC.dup, label:'Duplicar', run:()=>newRing(n.ring.t, n.ring.all, {x:n.x + 40, y:n.y + 50})}, '-', ...pinRow('n:' + id, st), lockRow('n', id, n), ...zRows('n', id), '-', {icon:IC.trash, label:'Quitar la argolla', danger:true, run:()=>delNote(id)}]); }
    if (st){ const id = st.dataset.n, n = S.notes.get(id); const rows = [];
      if (n?.img) rows.push({icon:IC.photo, label:'Ver foto', run:()=>showPhoto(id)}, {icon:IC.pen, label:'Anotar con fibrón', run:()=>startDraw(id,'n')}, {icon:IC.pin, label:'Clavar chinches en la foto', run:()=>showPhoto(id)?.querySelector('[data-pins]').click()}, {icon:CUT_IC, label:'Recortar una zona', run:()=>showPhoto(id)?.cut.set(true)},
        {icon:FRAME_IC, label:'Encuadrar: qué parte se ve', run:()=>showPhoto(id)?.framing(true)}, ...(n.crop ? [{icon:IC.photo, label:'Mostrar toda la foto', run:()=>{ put('n', {...reframed(n, FULL), updated:Date.now()}); render(); }}] : []),
        {icon:IC.photo, label:(n.frame||'polaroid')==='polaroid' ? 'Sacar el marco polaroid' : 'Poner marco polaroid', run:()=>{ setFrame(id, (n.frame||'polaroid')==='polaroid' ? 'copia' : 'polaroid'); render(); }},
        ...((n.frame||'polaroid')==='polaroid' ? [{icon:IC.name, label:'Escribir epígrafe', run:()=>editNote(id)}] : []), '-');
      if (n?.cut) rows.unshift({icon:IC.open, label: n.cut.p ? `Ver en el PDF, página ${+n.cut.p||1}` : 'Ver la foto original', run:()=>goSrc(n.cut)});
      if (n?.file?.kind==='pdf') rows.push({icon:IC.open, label:'Leer el PDF', run:()=>showPdf(id)}, {icon:CUT_IC, label:'Recortar una zona', run:()=>showPdf(id)?.cut.set(true)}, '-');
      if (n?.file?.kind==='audio') rows.push({icon:IC.open, label: st.classList.contains('playing') ? 'Pausar' : 'Reproducir', run:()=>toggleAudio(st)}, '-');
      rows.push(...mediaRows(n, e));
      if (n){ const pinH = holdOf(n)==='pin'; if (isPaper(n) && n.text?.trim()) rows.unshift({icon:IC.open, label:'Pasar a ficha', run:()=>noteToCard(id)}, '-');
        rows.push({icon: pinH ? IC.tape : IC.pin, label: pinH ? 'Sujetar con cinta' : 'Sujetar con chinche', run:()=>setHold(id, pinH ? 'tape' : 'pin')}); }
      rows.push(...pinRow('n:' + id, st), lockRow('n', id, n), ...zRows('n', id), '-', {icon:IC.trash, label: n?.img ? 'Despegar foto' : n?.file ? 'Despegar' : 'Despegar nota', danger:true, run:()=>delNote(id)});
      return ctxOpen(e, rows); }
    if (cg){ const id = cg.dataset.g, g = S.cartons.get(id);
      return ctxOpen(e, [{icon:IC.name, label:'Título y material…', run:()=>openGMenu(id, cg.querySelector('.gname'))}, {icon:IC.pen, label:'Dibujar con fibrón', run:()=>startDraw(id,'g')}, '-', ...pinRow('g:' + id, cg), lockRow('g', id, g), ...zRows('g', id), '-', {icon:IC.trash, label:'Borrar cartón', danger:true, run:()=>delCarton(id)}]); }
    if (t.closest('.hit, .tlabel, .tgrip, .tmenu')) return;
    return ctxOpen(e, [{icon:IC.plus, label:'Nueva ficha', key:'N', run:()=>create()}, {icon:IC.note, label:'Pegar una nota', run:()=>newNote()}, {icon:IC.box, label:'Nueva pila acá…', run:()=>{ const r = bd.getBoundingClientRect(); newPile({x:Math.max(0, (e.clientX-r.left)/Z() - 30), y:Math.max(8, (e.clientY-r.top)/Z() - 20)}, {getBoundingClientRect:()=>({left:e.clientX, bottom:e.clientY, width:0})}); }}, {icon:IC.env, label:'Nuevo sobre acá…', run:()=>{ const r = bd.getBoundingClientRect(); newPile({x:Math.max(0, (e.clientX-r.left)/Z() - 30), y:Math.max(8, (e.clientY-r.top)/Z() - 20)}, {getBoundingClientRect:()=>({left:e.clientX, bottom:e.clientY, width:0})}, true); }}, {icon:IC.box, label:'Clavar un cartón', run:()=>newCarton()}, {icon:IC.line, label:'Tender un cordel', run:()=>newLine()}, {icon:IC.bring, label:'Traer una ficha…', key:'R', run:()=>$('bring') || bringOpen()}, {icon:IC.plus, label:'Nuevo corcho…', run:()=>newSheet(document.querySelector('[data-shnew]'))}, {icon:IC.photo, label:'Pegar una foto…', run:()=>$('photoIn')?.click()}, '-', {icon:IC.grid, label:'Lazo', key:'L', run:()=>setLasso(true)}, {icon: viewLocked() ? IC.unlock : IC.lock, label: viewLocked() ? 'Destrabar la vista' : 'Trabar la vista', key:'T', run:()=>setViewLock(!viewLocked())}, {icon:IC.print, label:'Imprimir y exportar…', key:'Ctrl+P', run:()=>exportDlg()}]);
  }
  const pl = !t.closest('.lr') && t.closest('.pile[data-pile]');
  const gk = !t.closest('.lr') && t.closest('.grid > :is(.card[data-id], .pile[data-pile])'); if (gk && GS.size > 1 && GS.has(gKey(gk))) return selMenu(e, lxKeys());
  const many = el => ({icon:IC.many, label:'Elegir varias', run:()=>gPick(gKey(el), 'one')});
  if (pl){ const id = pl.dataset.pile; return pileMenu(e, id, {el:pl, key:'clic', envRows:envRows(id), ren:renRow(id, pl), own:[many(pl), ...noSep(mvRows('s', id))]}); }
  const lr = t.closest('.lr, .sepa'); if (lr) return lxCtx(e, lr, {envRows, renRow});
  const card = t.closest('.grid .card[data-id], .mnode[data-id], .mloose[data-id], .mf[data-id]');
  if (card){ const id = card.dataset.id; if (!S.cards.has(id)) return; const mp = mapOn();
    return cardMenu(e, id, {el:card, own:[...(mp ? [MG.adj.has(id) && {icon:MAP_IC, label:'¿Cómo se conecta con…?', run:()=>mapPathGo(id)}, mapWide() && {icon:IC.line, label:'Unir con otra ficha…', run:()=>{ mapSel(id); setTimeout(()=>{ const b = document.querySelector('#mside [data-mas]'); if (b) mapAsk(b); }, 30); }}] : card.closest('.grid') ? [many(card)] : []), pinnedRow(id), ...noSep(mvRows('c', id))]}); }
  if (t.closest('#desk')) return ctxOpen(e, [{icon:IC.plus, label:'Nueva ficha', key:'N', run:()=>create()}, ...(canBring() ? [{icon:IC.bring, label:'Traer una ficha…', key:'R', run:()=>$('bring') || bringOpen()}] : [])]);
});
document.addEventListener('pointerdown', e=>{ if (!e.target.closest('#ctx')) ctxClose(); }, true);
document.addEventListener('keydown', e=>{ if (e.key==='Escape' && $('ctx')){ ctxClose(); e.stopPropagation(); } }, true);
addEventListener('blur', ctxClose); addEventListener('resize', ctxClose);
document.addEventListener('wheel', e=>{ if (!e.target.closest?.('#ctx')) ctxClose(); }, {capture:true, passive:true});

/* ---------- Tablero: clicks, teclado, arrastre ---------- */
$('desk').addEventListener('click', e=>{
  const card = e.target.closest('.grid > .card[data-id]');
  if (card) return open(card.dataset.id);
  const eb = e.target.closest('[data-e]');
  if (eb){ const a = eb.dataset.e;
    if (a==='new') return create();
    if (a==='note') return newNote();
    if (a==='carton') return newCarton();
    if (a==='demo') return demoBoard();
    if (a==='clear'){ $('q').value=''; return render(); }
    if (a==='pile'){ if ($('board')) return newPile(null, eb); $('desk').querySelector('.grid').insertAdjacentHTML('afterbegin','<div><button class="newpile" id="newPile">+ Nueva pila</button></div>'); $('newPile').click(); return; }
  }
  const t = e.target.closest('button'); if (!t) return;
  if (t.id==='newDrawer'){ askFileName().then(n=>{ if (n){ newFile(n); render(); } }); return; }
  if (t.id==='newCardSlot') return create();
  if (t.id==='newPile'){
    (t.closest('.slot') || t).outerHTML = `<div class="newpile"><input id="npName" placeholder="Nombre de la pila" maxlength="40" aria-label="Nombre de la nueva pila"></div>`;
    const inp = $('npName'); inp.focus();
    const done = (ok, ev2) => { const n = inp.value.trim(); inp.onblur = null;
      if (ok && n && nameTaken('s', n)){ toast('Ya hay una pila con ese nombre'); if (ev2) { inp.onblur = () => done(true); inp.select(); return; } }
      else if (ok && n){ const fv = fview(), up = view(), s = {id:newId('p'), name:n, ...(up ? {up} : {}), created:Date.now(), updated:Date.now(), ...(S.files.has(fv) ? {file:fv} : {})}; put('s', s); }
      pendingRender = false; inp.blur(); setTimeout(render,0); };
    inp.onkeydown = ev => { if (ev.key==='Enter') done(true, true); if (ev.key==='Escape') done(false); };
    inp.onblur = () => done(true);
  }
});
/* la línea de una pila o de un fichero se puede guardar: queda su nombre en una placa de la barra (P.midFold, una sola preferencia para todas) */
function paintMid(){
  const m = $('mid'), pl = $('midPlate'), on = m.classList.contains('pv'), f = on && !!P.midFold;
  if (on && !$('midFold')) m.insertAdjacentHTML('beforeend', '<button class="midfold" id="midFold" title="Guardar esta línea" aria-label="Guardar esta línea" aria-expanded="true" aria-controls="mid"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 14.5l6-6 6 6"/></svg></button>');
  m.classList.toggle('folded', f); pl.hidden = !f;
  if (f){ const n = m.querySelector('#pname, #fname')?.value || m.querySelector('.here')?.textContent || ''; pl.firstElementChild.textContent = n; pl.title = `Mostrar la línea de «${n}»`; pl.setAttribute('aria-label', pl.title); }
}
function foldMid(f){ P.midFold = f; savePrefs(); paintMid(); dispatchEvent(new Event('resize')); $(f ? 'midPlate' : 'midFold')?.focus({preventScroll:true}); }
$('midPlate').onclick = () => foldMid(false);
$('mid').addEventListener('click', e=>{
  if (e.target.closest('#midFold')) return foldMid(true);
  const t = e.target.closest('button'); if (!t) return;
  if (t.id==='clearQ'){ $('q').value=''; render(); }
  if (t.id==='flip' && shown[0]) open(shown[0]);
  if (t.id==='shuf') shuffle();
  if (t.id==='cMore'){ const r = t.getBoundingClientRect(); return ctxOpen({clientX:r.left, clientY:r.bottom + 6}, t.dataset.ids.split(' ').map((id,i)=>({icon:IC.box, label:stackName(id), pad:i, run:()=>{ location.hash = id; }}))); }
  if (t.id==='descPile') return openDesc(view(), t);
  if (t.id==='unrollB') return unroll(view());
  if (t.id==='delFile'){
    if (!t.classList.contains('warn')){ t.classList.add('warn'); t.textContent='¿Seguro? Lo guardado vuelve al tablero'; return; }
    delFile(fview());
    return;
  }
  if (t.id==='delPile'){
    if (!t.classList.contains('warn')){ t.classList.add('warn'); t.textContent=`¿Seguro? Lo de adentro pasa a ${upOf(view())===INBOX ? 'tu tablero' : `«${stackName(upOf(view()))}»`}`; return; }
    delPile(view());
  }
});
$('mid').addEventListener('change', async e=>{
  const id = e.target.id;
  if (id==='fname'){ const f = S.files.get(fview()), n = e.target.value.trim(); if (f && n && n!==f.name){ if (nameTaken('f', n, f.id)){ toast('Ya hay un fichero con ese nombre'); e.target.value = f.name; } else put('f', {...f, name:n, updated:Date.now()}); } return; }
  if (id==='fmat'){ const f = S.files.get(fview()); if (f) put('f', {...f, mat:e.target.value, updated:Date.now()}); render(); return; }
  if (id==='pileFile'){ const st = S.stacks.get(view()); if (!st) return; const prev = st.file || '';
    const fid = await chooseFile(e.target.value); if (fid===null){ render(); return; }
    put('s', {...st, file:fid || '', updated:Date.now()});
    if (fid){ const o = upOf(st.id); location.hash = o===INBOX ? '' : o; toast(`Pila guardada en ${fileName(fid)}`, ()=>{ put('s', {...S.stacks.get(st.id), file:prev, updated:Date.now()}); location.hash = st.id; }); }
    else render();
    return; }
  if (e.target.id!=='pname') return;
  const st = S.stacks.get(view()), n = e.target.value.trim();
  if (st && n && n!==st.name){ if (nameTaken('s', n, st.id)){ toast('Ya hay una pila con ese nombre'); e.target.value = st.name; } else put('s', {...st, name:n, updated:Date.now()}); }
});
$('mid').addEventListener('keydown', e=>{ if ((e.target.id==='pname' || e.target.id==='fname') && e.key==='Enter') e.target.blur(); });
document.addEventListener('focusout', ()=>setTimeout(()=>{ if (pendingRender) render(); }, 0));
$('desk').addEventListener('keydown', e=>{
  const card = e.target.closest?.('.grid > .card[data-id]');
  if (card && (e.key==='Enter' || e.key===' ')){ e.preventDefault(); open(card.dataset.id); return; }
  const it = e.target.closest?.('.grid > .card[data-id], .grid > .pile, .grid > div > .pile, .drawers > a, #board .bi .card, #board .bi .pile');
  if (it && (e.key==='Enter' || e.key===' ')){ e.preventDefault(); if (it.matches('.card[data-id]')) open(it.dataset.id); else it.click(); return; }
  if (it && /^Arrow/.test(e.key) && !e.altKey){
    const all = [...$('desk').querySelectorAll('.grid > .card[data-id], .grid .pile, .drawers > a, #board .bi .card, #board .bi .pile')].filter(x=>x.offsetParent);
    const r0 = it.getBoundingClientRect(), c0 = {x:r0.left + r0.width/2, y:r0.top + r0.height/2};
    const dir = {ArrowRight:[1,0], ArrowLeft:[-1,0], ArrowDown:[0,1], ArrowUp:[0,-1]}[e.key];
    let best = null, bd = Infinity;
    for (const x of all){ if (x===it) continue; const r = x.getBoundingClientRect(), c = {x:r.left + r.width/2, y:r.top + r.height/2};
      const dx = c.x - c0.x, dy = c.y - c0.y, along = dx*dir[0] + dy*dir[1]; if (along <= 4) continue;
      const side = Math.abs(dx*dir[1] - dy*dir[0]), score = along + side*2.2; if (score < bd){ bd = score; best = x; } }
    if (best){ e.preventDefault(); best.focus({preventScroll:false}); best.scrollIntoView({block:'nearest', inline:'nearest'}); }
  }
});
/* arrastrar una ficha sobre una pila (o sobre "Tablero") para moverla */
let dragId = null, dragSid = null, dragKeys = null, lastTouch = false; // una ficha, o una pila
document.addEventListener('dragstart', e=>{ const c = e.target.closest?.('.card[data-id], .grid .pile, .lr'); if (!c || c.closest('#lxR')) return; if (lastTouch){ e.preventDefault(); return; } dragSid = c.dataset.pile || null; dragKeys = lxDrag(c, e); dragId = dragSid ? null : c.dataset.id; c.classList.add('dragging'); e.dataTransfer.effectAllowed='move'; e.dataTransfer.setData('text/plain', dragId || S.stacks.get(dragSid)?.name || ''); });
document.addEventListener('dragend', ()=>{ dragId = dragSid = dragKeys = null; document.querySelectorAll('.dragging,.drop,.ins-a,.ins-b').forEach(x=>x.classList.remove('dragging','drop','ins-a','ins-b')); if ($('lxS')) lxPaint(true); });
const canSort = () => !$('q').value.trim() && P.view!=='free' && P.view!=='map' && !lxFiltered() && !lxP().flat && (lxP().so||'m')==='m';
function insTarget(e){
  if (!dragId || !canSort()) return null;
  if (lxOn()){ const t = lxSortable() && e.target.closest?.('.lr.lc'); if (!t || t.dataset.id===dragId || dragKeys?.includes('c:' + t.dataset.id)) return null; const r = t.getBoundingClientRect(); return {t, after:e.clientY > r.top + (LX.gv ? LX.h : r.height)/2}; }
  const t = e.target.closest?.('#desk .grid > .card[data-id]'); if (!t || t.dataset.id===dragId || dragKeys?.includes('c:' + t.dataset.id) || !shown.includes(t.dataset.id)) return null;
  const r = t.getBoundingClientRect(), after = e.clientX > r.left + r.width/2;
  return {t, after};
}
document.addEventListener('dragover', e=>{
  document.querySelectorAll('.ins-a,.ins-b').forEach(x=>x.classList.remove('ins-a','ins-b'));
  const it = insTarget(e); if (it){ e.preventDefault(); e.dataTransfer.dropEffect='move'; it.t.classList.add(it.after ? 'ins-a' : 'ins-b'); }
});
document.addEventListener('drop', e=>{
  const it = insTarget(e); document.querySelectorAll('.ins-a,.ins-b').forEach(x=>x.classList.remove('ins-a','ins-b'));
  if (!it) return; e.preventDefault(); dropAt(it); dragId = dragSid = dragKeys = null;
});
function dropAt(it){
  if (lxOn()) return lxDropAt(it);
  const c = S.cards.get(dragId); if (!c) return; const l = (dragKeys || ['c:' + dragId]).filter(k=>k[0]==='c').map(k=>k.slice(2));
  const ids = shown.filter(id=>!l.includes(id)); let i = ids.indexOf(it.t.dataset.id) + (it.after ? 1 : 0);
  const prev = S.cards.get(ids[i-1]), next = S.cards.get(ids[i]);
  const pk = prev ? ordKey(prev) : ordKey(next) - 1000, nk = next ? ordKey(next) : ordKey(prev) + 1000;
  lastRec = 0; l.forEach((id, j)=>put('c', {...S.cards.get(id), ord:pk + (nk - pk)*(j + 1)/(l.length + 1), updated:Date.now()})); render();
}
document.addEventListener('dragover', e=>{ const p = dropPile(e.target); markDrop(p); if (p) e.preventDefault(); });
document.addEventListener('drop', e=>{
  const p = dropPile(e.target); if (!p) return; e.preventDefault(); dropOnPile(p); dragId = dragSid = dragKeys = null; // al redibujar, el que se arrastraba ya no avisa que terminó
});
function dropPile(el){ const p = (dragId || dragSid) && el?.closest?.('[data-pile]'); return p && p.dataset.pile!==dragSid && !dragKeys?.includes('s:' + p.dataset.pile) ? p : null; }
function dropOnPile(p){ moveInto(dragKeys || [dragId ? 'c:' + dragId : 's:' + dragSid], p.dataset.pile); }

$('q').addEventListener('input', ()=>{ if (qIn() || SQ.on) qLive(); else render(); });
$('q').addEventListener('keydown', e=>{ if (!SQ.on) return; if (e.key==='Enter'){ e.preventDefault(); qStep(e.shiftKey ? -1 : 1); } else if (e.key==='Escape'){ e.preventDefault(); e.stopPropagation(); qClear(); } });
$('qn').addEventListener('click', e=>{ const b = e.target.closest('button'); if (!b) return; b.dataset.s ? qStep(+b.dataset.s) : qClear(); });
$('qalso').addEventListener('click', e=>{ const b = e.target.closest('[data-sc]'); if (b) return goScope(b.dataset.sc, b.dataset.k); const o = e.target.closest('[data-qb]'), g = e.target.closest('[data-pg]'); if (o) goBoardQ(o.dataset.qb); else if (g) padOpen(g.dataset.pg, SQ.q); });
$('add').onclick = create;
$('addCarton').onclick = newCarton;
$('addPile').onclick = () => newPile(null, $('tAdd')); $('addEnv').onclick = () => newPile(null, $('tAdd'), true); $('addMarks').onclick = () => marksOpen();
$('addNote').onclick = newNote;
for (const [b, v] of [['vGrid','grid'],['vList','list'],['vFree','free'],['vMap','map']]) $(b).onclick = () => goView(v);
window.addEventListener('hashchange', ()=>{ boxLeft(); if (NAV.skip){ NAV.skip = false; return; } if (!KEEPQ) $('q').value=''; KEEPQ = false; render(); window.scrollTo(0,0); });

/* ---------- Ajustes ---------- */
function paintPrefs(){
  paintToggles(); paintStart();
  $('pfFont').innerHTML = FONTS.map(f=>`<button class="fbtn" data-v="${f.id}" aria-pressed="${f.id===P.font}" style="font-family:${f.fam},cursive;font-size:${Math.round(19*f.s)}px">${f.name}</button>`).join('');
  buildSwatches($('pfPaper'), PAPERS, v=>{ P.paper=v; savePrefs(); paintPrefs(); });
  buildSwatches($('pfInk'), INKS, v=>{ P.ink=v; savePrefs(); paintPrefs(); });
  mark($('pfPaper'), P.paper); mark($('pfInk'), P.ink);
  $('pfRule').innerHTML = RULES.map(r=>`<button class="fbtn" style="font-size:16px" data-v="${r.id}" aria-pressed="${r.id===P.rule}">${r.name}</button>`).join('');
}
$('pfFont').onclick = e => { const b=e.target.closest('[data-v]'); if (b){ P.font=b.dataset.v; savePrefs(); paintPrefs(); } };
$('pfRule').onclick = e => { const b=e.target.closest('[data-v]'); if (b){ P.rule=b.dataset.v; savePrefs(); paintPrefs(); } };
$('prefsBtn').onclick = e => { e.stopPropagation(); const p=$('prefs'); p.hidden=!p.hidden; $('prefsBtn').setAttribute('aria-expanded', !p.hidden); if (!p.hidden) paintPrefs(); };
document.addEventListener('pointerdown', e=>{
  if (!$('prefs').hidden && !e.target.closest('#prefs,#prefsBtn')){ $('prefs').hidden = true; $('prefsBtn').setAttribute('aria-expanded','false'); }
  if ((!$('fontPop').hidden || !$('colPop').hidden) && !e.target.closest('#fontPop,#fontBtn,#colPop,#colBtn')) closePop();
});
/* ---------- Respaldo completo: un .zip con datos.json y todos los archivos ---------- */
const KINDS = [['b','boards'],['f','files'],['s','stacks'],['c','cards'],['g','cartons'],['l','lines'],['v','sheets'],['n','notes'],['t','threads'],['x','trash'],['h','hist'],['p','pads']];
const backupData = () => ({app:'devilcards', v:2, at:Date.now(), ...Object.fromEntries(KINDS.map(([k,name])=>[name, 'bhp'.includes(k) ? [...mapOf(k).values()] : allOf(mapOf(k))]))});
/* cada objeto y sus archivos: fotos, PDF, audios y fuentes citadas */
const refsOf = o => [o.img, o.file && typeof o.file==='object' ? o.file : null, o.cut?.f, o.src?.f, ...(o.tk && o.o ? refsOf(o.o) : [])].filter(r=>r && typeof r.id==='string');
const CRC_T = (()=>{ const t = new Uint32Array(256); for (let n=0;n<256;n++){ let c = n; for (let k=0;k<8;k++) c = c&1 ? 0xEDB88320^(c>>>1) : c>>>1; t[n] = c>>>0; } return t; })();
const crc32 = u => { let c = 0xFFFFFFFF; for (let i=0;i<u.length;i++) c = CRC_T[(c^u[i])&255]^(c>>>8); return (c^0xFFFFFFFF)>>>0; };
function zipMaker(){
  const parts = [], dir = []; let off = 0, n = 0; const E = new TextEncoder(), D = new Date(), dt = ((D.getFullYear()-1980)<<9)|((D.getMonth()+1)<<5)|D.getDate(), tm = (D.getHours()<<11)|(D.getMinutes()<<5)|(D.getSeconds()>>1);
  const head = (sig, nm, crc, size, cd) => { const b = new DataView(new ArrayBuffer(cd ? 46 : 30)); let p = 0; const u2 = v => { b.setUint16(p, v, true); p += 2; }, u4 = v => { b.setUint32(p, v>>>0, true); p += 4; };
    u4(sig); if (cd) u2(20); u2(20); u2(0x800); u2(0); u2(tm); u2(dt); u4(crc); u4(size); u4(size); u2(nm.length); u2(0); if (cd){ u2(0); u2(0); u2(0); u4(0); u4(cd.off); } return b.buffer; };
  return { async add(name, data){ const blob = data instanceof Blob ? data : new Blob([data]), u = new Uint8Array(await blob.arrayBuffer()), crc = crc32(u), nm = E.encode(name); parts.push(head(0x04034b50, nm, crc, u.length), nm, blob); dir.push(head(0x02014b50, nm, crc, u.length, {off}), nm); off += 30 + nm.length + u.length; n++; },
    end(){ const size = dir.reduce((a,x)=>a+x.byteLength, 0), b = new DataView(new ArrayBuffer(22)); b.setUint32(0, 0x06054b50, true); b.setUint16(8, n, true); b.setUint16(10, n, true); b.setUint32(12, size, true); b.setUint32(16, off, true); return new Blob([...parts, ...dir, b.buffer], {type:'application/zip'}); } };
}
async function readZip(blob){
  const tail = blob.slice(Math.max(0, blob.size-65557)), t = new DataView(await tail.arrayBuffer()); let e = t.byteLength-22; while (e >= 0 && t.getUint32(e, true)!==0x06054b50) e--; if (e < 0) throw new Error('el archivo no es un respaldo de DevilCards');
  const n = t.getUint16(e+10, true), size = t.getUint32(e+12, true), off = t.getUint32(e+16, true), c = new DataView(await blob.slice(off, off+size).arrayBuffer()), out = new Map(), T = new TextDecoder(); let p = 0;
  for (let i=0;i<n;i++){ if (c.getUint32(p, true)!==0x02014b50) throw new Error('el archivo está dañado'); const m = c.getUint16(p+10, true), cs = c.getUint32(p+20, true), nl = c.getUint16(p+28, true), lo = c.getUint32(p+42, true), name = T.decode(new Uint8Array(c.buffer, p+46, nl)); p += 46 + nl + c.getUint16(p+30, true) + c.getUint16(p+32, true);
    out.set(name, async type => { const h = new DataView(await blob.slice(lo, lo+30).arrayBuffer()), at = lo + 30 + h.getUint16(26, true) + h.getUint16(28, true), raw = blob.slice(at, at+cs, type||''); if (m===0) return raw; if (m!==8) throw new Error('el .zip usa una compresión que no conozco'); return new Blob([await new Response(raw.stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()], {type:type||''}); }); }
  return out;
}
const EXT = {'image/jpeg':'jpg','image/png':'png','image/webp':'webp','image/gif':'gif','image/svg+xml':'svg','application/pdf':'pdf','audio/mpeg':'mp3','audio/mp4':'m4a','audio/ogg':'ogg','audio/wav':'wav','audio/x-wav':'wav','audio/webm':'weba'};
async function backupAll(say, job){
  const d = backupData(), ids = new Map(), Z_ = zipMaker(); for (const k of ['notes','cards','trash']) for (const o of d[k]) for (const r of refsOf(o)) if (!ids.has(r.id)) ids.set(r.id, r.name||'');
  d.assets = []; let i = 0, lost = 0;
  for (const [id, name] of ids){ if (job.stop) return null; say(`Archivo ${++i} de ${ids.size}`); const r = await fetch(DC.fileUrl(id)).catch(()=>null); if (!r?.ok){ lost++; continue; } const b = await r.blob(), type = (b.type||'').split(';')[0], path = `archivos/${String(i).padStart(3,'0')}.${EXT[type]||'bin'}`; await Z_.add(path, b); d.assets.push({id, path, type, name}); }
  await Z_.add('datos.json', JSON.stringify(d)); await Z_.add('LEEME.txt', 'Respaldo de DevilCards. Para abrirlo en la versión web: Ajustes > Respaldo > Restaurar. En la app: Ajustes > Pasar fichas entre la web y la app.\n'); return {blob:Z_.end(), files:d.assets.length, lost};
}
/* lo que viene de un archivo no es de fiar: números finitos, ids simples y texto libre solo donde va texto */
const FREE_K = new Set(['ld','text','name','desc','v','n','code','label']), SAFE_S = /^[\p{L}\p{N}_ .#@~,%()+\/:-]{0,160}$/u;
function cleanObj(o, key, depth=0){
  if (typeof o==='number') return Number.isFinite(o) ? o : undefined; if (typeof o==='boolean') return o;
  if (typeof o==='string') return FREE_K.has(key) ? o.slice(0, 4000) : SAFE_S.test(o) ? o : undefined;
  if (!o || typeof o!=='object' || depth > 7) return undefined;
  if (Array.isArray(o)) return o.map(x=>cleanObj(x, key, depth+1)).filter(x=>x!==undefined);
  const r = {}; for (const [k,v] of Object.entries(o)){ if (k==='__proto__' || !/^\w{1,24}$/.test(k)) continue; const c = cleanObj(v, k, depth+1); if (c!==undefined) r[k] = c; } return r;
}
async function readBackup(f){
  const zip = (new Uint8Array(await f.slice(0,2).arrayBuffer()))[0]===0x50 ? await readZip(f) : null; let d;
  try{ if (zip && !zip.has('datos.json')) throw 0; d = JSON.parse(await (zip ? await zip.get('datos.json')() : f).text()); }catch(e){ throw new Error('el archivo no es un respaldo de DevilCards'); }
  if (d?.app!=='devilcards' || !Array.isArray(d.cards)) throw new Error('el archivo no es un respaldo de DevilCards');
  const items = {}; for (const [k,name] of KINDS) items[k] = (Array.isArray(d[name]) ? d[name] : []).map(o=>cleanObj(o)).filter(o=>o && typeof o.id==='string' && o.id && (k!=='c' && k!=='x' || typeof o.text==='string') && (k!=='x' || !o.tk || ('nsg'.includes(o.tk) && o.o && o.o.id===o.id)) && (k!=='h' || Array.isArray(o.v)) && (k!=='p' || Array.isArray(o.pages)) && (k!=='t' || (typeof o.a==='string' && typeof o.b==='string')));
  for (const k of ['c','x']) items[k] = items[k].map(c=>{ const [a,b] = split(c.text), t = a.slice(0,80); return {...c, text:join(t, b.slice(0, MAX-t.length))}; });
  items.p = items.p.map(p=>({...p, i:0, pages:p.pages.filter(x=>x && typeof x.text==='string').slice(0, PAD_MAX)})).filter(p=>p.pages.length);
  items.h = items.h.map(h=>({...h, v:h.v.filter(v=>v && typeof v.text==='string').slice(-HIST_MAX)}));
  return {at:+d.at||0, items, zip, assets:(Array.isArray(d.assets) ? d.assets : []).filter(a=>a && typeof a.id==='string' && typeof a.path==='string')};
}
async function restoreAll(B, replace, say, job){
  /* 1. qué entra: lo nuevo, y de lo repetido lo más reciente (o todo, si se reemplaza) */
  const take = {}; for (const [k] of KINDS) take[k] = B.items[k].filter(o=>{ if (k==='x' && !replace && mapOf('nsg'.includes(o.tk) && o.tk ? o.tk : 'c').has(o.id)) return false; const h = mapOf(k).get(o.id); return replace || !h || (+h.updated||0) < (+o.updated||0); });
  /* 2. los archivos que acá no están se vuelven a subir; cambian de id */
  const need = new Set(); for (const k of ['n','c','x']) for (const o of take[k]) for (const r of refsOf(o)) need.add(r.id);
  const A = DC.assets, map = new Map(); let i = 0, lost = 0;
  for (const id of need){ if (job.stop) return null; say(`Archivo ${++i} de ${need.size}`); const have = await fetch(DC.fileUrl(id)).then(r=>{ const ok = r.ok; r.body?.cancel?.().catch?.(()=>{}); return ok; }).catch(()=>false); if (have) continue; const a = B.assets.find(x=>x.id===id), get = a && B.zip?.get(a.path);
    try{ if (!A || !get) throw new Error('falta el archivo'); const up = await A.upload(await get(typeof a.type==='string' ? a.type : '')); map.set(id, up.id); }catch(e){ console.warn(e); lost++; } }
  if (job.stop) return null;
  const re = r => r && map.has(r.id) ? {...r, id:map.get(r.id)} : r, fix = o => ({...o, ...(o.img ? {img:re(o.img)} : {}), ...(o.file && typeof o.file==='object' ? {file:re(o.file)} : {}), ...(o.cut?.f ? {cut:{...o.cut, f:re(o.cut.f)}} : {}), ...(o.src?.f ? {src:{...o.src, f:re(o.src.f)}} : {}), ...(o.tk && o.o ? {o:fix(o.o)} : {})});
  await restoreGuard();
  /* 3. todo junto, en un solo paso que se puede deshacer */
  const before = KINDS.map(([k])=>[k, new Map('bhp'.includes(k) ? mapOf(k) : allOf(mapOf(k)).map(o=>[o.id, o]))]); undoing = true;
  if (replace) for (const [k] of KINDS){ const keep = new Set(take[k].map(o=>o.id)); for (const id of [...mapOf(k).keys()]) if (!keep.has(id)) drop(k, id); }
  for (const [k] of KINDS) for (const o of take[k]){ const v = fix(o); if ('bhp'.includes(k)){ mapOf(k).set(o.id, v); touch(k, o.id); } else put(k, {...v, ws:o.ws || MAIN}); if ('cnsg'.includes(k) && S.trash.has(o.id) && !take.x.some(x=>x.id===o.id)) drop('x', o.id); }
  undoing = false; UNDO.length = 0; REDO.length = 0; if (BOARD!==MAIN && !S.boards.has(BOARD)) switchBoard(MAIN); render(); padPaint();
  const back = () => { undoing = true; for (const [k, old] of before){ for (const id of [...mapOf(k).keys()]) if (!old.has(id)) drop(k, id); for (const [id, o] of old) if (mapOf(k).get(id)!==o){ mapOf(k).set(id, {...o, updated:Date.now()}); touch(k, id); } } undoing = false; if (BOARD!==MAIN && !S.boards.has(BOARD)) switchBoard(MAIN); render(); padPaint(); toast('Listo, quedó como antes'); };
  return {cards:take.c.length, total:KINDS.reduce((n,[k])=>n+take[k].length, 0), files:map.size, lost, back};
}
function bkDialog(title){
  $('bkdlg')?.remove(); const d = document.createElement('div'), job = {}; d.id = 'bkdlg'; d.className = 'sheetbox'; d.innerHTML = `<div class="xpanel" role="dialog" aria-label="${title}"><h2>${title}</h2><div class="bkbody"></div></div>`;
  const close = () => { job.stop = true; d.remove(); document.removeEventListener('keydown', k, true); }, k = e => { if (e.key==='Escape'){ e.preventDefault(); e.stopPropagation(); close(); } };
  d.addEventListener('click', e=>{ if (e.target===d && !job.busy || e.target.closest('[data-x]')) close(); }); document.addEventListener('keydown', k, true); document.body.appendChild(d); return {d, job, close, body:d.querySelector('.bkbody')};
}
const pl = (n, a, b) => `${nf(n)} ${n===1 ? a : b}`;
$('bkSave').onclick = async () => {
  shutPrefs(); const {d, job, close, body} = bkDialog('Respaldo completo'); const nB = 1 + allOf(S.boards).filter(b=>b.id!==MAIN).length;
  body.innerHTML = `<p class="bkp">Preparando ${pl(allOf(S.cards).length,'ficha','fichas')} de ${pl(nB,'tablero','tableros')}, con sus fotos y documentos.</p><div class="xb"><span class="xst"></span><button class="tb" data-x>Cancelar</button><button class="tb main" data-ok disabled>Guardar archivo</button></div>`;
  const st = body.querySelector('.xst'), ok = body.querySelector('[data-ok]'); let r;
  try{ r = await backupAll(t=>st.textContent = t, job); }catch(e){ console.warn(e); st.textContent = 'No pude armarlo: ' + (e?.message||'error'); return; }
  if (!r || !d.isConnected) return; st.textContent = fmtSize(r.blob.size); body.querySelector('.bkp').textContent = `Está listo: ${pl(allOf(S.cards).length,'ficha','fichas')}, ${pl(nB,'tablero','tableros')} y ${pl(r.files,'archivo','archivos')} en un solo .zip.` + (r.lost ? ` No pude leer ${pl(r.lost,'archivo','archivos')}, que no van en la copia.` : '');
  ok.disabled = false; ok.focus(); const D = new Date(), name = `DevilCards ${D.getFullYear()}-${String(D.getMonth()+1).padStart(2,'0')}-${String(D.getDate()).padStart(2,'0')}.zip`;
  ok.onclick = async () => { ok.disabled = true; try{ if (await saveFile(name, r.blob) === false){ ok.disabled = false; return; } P.bkAt = Date.now(); savePrefs(); paintBk(); close(); toast('Respaldo guardado'); }catch(e){ ok.disabled = false; if (e?.code!=='declined'){ console.warn(e); st.textContent = 'Acá no se pudo guardar'; } } };
};
$('bkLoad').onclick = () => $('bkIn').click();
$('bkIn').onchange = async () => {
  const f = $('bkIn').files[0]; $('bkIn').value = ''; if (!f) return; shutPrefs(); const {d, job, close, body} = bkDialog('Restaurar respaldo'); body.innerHTML = '<p class="bkp">Leyendo el archivo…</p>'; let B, mode = 'mix';
  try{ B = await readBackup(f); }catch(e){ console.warn(e); body.innerHTML = `<p class="bkp">No lo pude abrir: ${esc(e?.message||'error')}.</p><div class="xb"><span class="xst"></span><button class="tb" data-x>Cerrar</button></div>`; return; }
  const paint = () => { body.innerHTML = `<p class="bkp">Tiene ${pl(B.items.c.length,'ficha','fichas')}, ${pl(1+B.items.b.filter(b=>b.id!==MAIN).length,'tablero','tableros')} y ${pl(B.assets.length,'archivo','archivos')}${B.at ? `. Es del ${esc(fmtFull(B.at)).replace(/\.$/,'')}` : ''}.</p>
      <div class="xr"><button class="xo" data-m="mix" aria-pressed="${mode==='mix'}"><b>Combinar</b><small>Suma lo que falta. Si algo está en los dos lados, queda lo más nuevo.</small></button><button class="xo" data-m="all" aria-pressed="${mode==='all'}"><b>Reemplazar</b><small>Deja todo igual al archivo. Lo que hiciste después se va.</small></button></div>
      <div class="xb"><span class="xst"></span><button class="tb" data-x>Cancelar</button><button class="tb main" data-ok>${mode==='mix' ? 'Combinar' : 'Reemplazar todo'}</button></div>`; };
  paint(); d.addEventListener('click', async e=>{ const m = e.target.closest('[data-m]'); if (m && !job.busy){ mode = m.dataset.m; paint(); return; } if (!e.target.closest('[data-ok]') || job.busy) return;
    job.busy = true; d.querySelectorAll('[data-ok],[data-m]').forEach(b=>b.disabled = true); const st = body.querySelector('.xst');
    try{ const r = await restoreAll(B, mode==='all', t=>st.textContent = t, job); if (!r) return; close(); toast((r.total ? `Respaldo restaurado: ${pl(r.cards,'ficha','fichas')}` : 'Ya tenías todo lo de ese respaldo') + (r.lost ? `. Faltaron ${pl(r.lost,'archivo','archivos')}` : ''), r.total ? r.back : null); }
    catch(e){ console.warn(e); undoing = false; job.busy = false; paint(); body.querySelector('.xst').textContent = 'No pude restaurarlo: ' + (e?.message||'error'); } });
};
function paintBk(){ const n = $('bkInfo'); if (n) n.textContent = P.bkAt ? 'Último respaldo: ' + fmtFull(P.bkAt) : 'Todavía no guardaste ninguno.'; }
paintBk();

/* ---------- Teclado ---------- */
document.addEventListener('keydown', e=>{
  const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName) || !!document.activeElement?.isContentEditable || !!e.target.isContentEditable; // también las notas y el texto a mano
  if (edOn()){
    if (e.key==='Escape'){ e.preventDefault(); ($('fontPop').hidden && $('colPop').hidden) ? close() : closePop(); }
    else if ((e.ctrlKey||e.metaKey) && e.key==='Enter'){ e.preventDefault(); DOCK ? mapOn() ? mapNew() : lxNext() : close(); }
    else if (e.altKey && (e.key==='v' || e.key==='V')){ e.preventDefault(); $('flipBtn').click(); }
    else if (e.altKey && e.key==='ArrowLeft'){ e.preventDefault(); go(-1); }
    else if (e.altKey && e.key==='ArrowRight'){ e.preventDefault(); go(1); }
    return;
  }
  if (e.altKey && !e.ctrlKey && !e.metaKey && e.key==='ArrowLeft' && !typing){ e.preventDefault(); goBack(); return; }
  if (e.key==='Escape'){ if (e.target.isContentEditable || e.defaultPrevented) return; if (!$('prefs').hidden) $('prefs').hidden=true; else if (mapEsc()) ; else if ($('q').value) qClear(); else if (GS.size && gPaint.on) lxMulti('x'); else if ($('lx') && (LX.set.size > 1 || LX.many)) lxMulti('x'); else if (location.hash){ const v = view(), u = v && !isArch(S.stacks.get(v)) ? upOf(v) : INBOX; location.hash = u===INBOX ? '' : u; } return; } // sube un nivel
  if (!typing && (e.ctrlKey||e.metaKey) && (e.key==='z' || e.key==='Z')){ e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
  if (!typing && (e.ctrlKey||e.metaKey) && (e.key==='y' || e.key==='Y')){ e.preventDefault(); redo(); return; }
  if (typing || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key==='n' || e.key==='N'){ e.preventDefault(); create(); }
  if (e.key==='/'){ e.preventDefault(); $('q').focus(); }
  if (e.key==='b' || e.key==='B'){ e.preventDefault(); shuffle(); }
});


const refit = () => { fitAll(); drawThreads(); if (cur) fit($('edFace'), 2.2, .45); };
const ro = new ResizeObserver(refit);
ro.observe(document.body); ro.observe($('edCard'));
document.fonts?.ready?.then(refit);
document.fonts?.addEventListener?.('loadingdone', refit);


/* ---------- Tijera: recortar zonas de fotos y PDF ---------- */
const FRAME_IC = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 2v15h15M2 7h15v15"/></svg>';
const CUT_IC = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="6" cy="6.500" r="2.600"/><circle cx="6" cy="17.500" r="2.600"/><path d="M8.200 8L20 17M8.200 16L20 7"/></svg>';
/* hosts: selector de cada hoja; grab(i, r): devuelve un canvas con la zona r (fracciones de la hoja) a buena resolución */
function makeCutter(d, id, hosts, grab){
  const btn = d.querySelector('[data-cut]'); let on = false, sel = null, drag = null, busy = false, quiet = 0;
  const cl = (v, a=0, b=1) => Math.max(a, Math.min(b, v)), hostOf = i => d.querySelectorAll(hosts)[i];
  const set = v => { if (on === v) return; if (v && DRAW?.lb) stopDraw(); if (v) d.framing?.(false); on = v; sel = drag = null; d.classList.toggle('cutting', on); btn.setAttribute('aria-pressed', on); btn.lastChild.textContent = on ? 'Dejar de recortar' : 'Recortar'; paint(); };
  function paint(){
    d.querySelectorAll('.cutlay').forEach(x=>x.remove()); const h = sel && hostOf(sel.i); if (!h) return;
    const L = document.createElement('div'); L.className = 'cutlay';
    L.innerHTML = `<div class="cutbox"><svg aria-hidden="true"><rect width="100%" height="100%"/></svg>${['nw','ne','sw','se'].map(c=>`<i data-h="${c}"></i>`).join('')}</div><div class="cutbar"><button data-ok>Pegar en el corcho</button><button data-no aria-label="Descartar" title="Descartar">×</button></div>`;
    h.appendChild(L); place(); }
  function place(){
    const h = hostOf(sel.i), b = h.querySelector('.cutbox'), bar = h.querySelector('.cutbar'); if (!b) return;
    Object.assign(b.style, {left:sel.x*100+'%', top:sel.y*100+'%', width:sel.w*100+'%', height:sel.h*100+'%'});
    bar.hidden = !!drag; if (drag) return;
    /* la barrita va debajo del recorte; si no entra, arriba o adentro */
    const H = h.clientHeight, W = h.clientWidth, bh = 42, bot = (sel.y+sel.h)*H, top = sel.y*H, y = bot + bh + 6 < H ? bot + 8 : top > bh + 6 ? top - bh : bot - bh - 4;
    bar.style.top = y + 'px'; bar.style.left = cl((sel.x+sel.w/2)*W, Math.min(W/2, bar.offsetWidth/2+4), Math.max(W/2, W-bar.offsetWidth/2-4)) + 'px'; }
  const at = (h, e) => { const r = h.getBoundingClientRect(); return {x:cl((e.clientX-r.left)/r.width), y:cl((e.clientY-r.top)/r.height)}; };
  d.addEventListener('pointerdown', e=>{
    if (!on || e.button || d.classList.contains('space') || e.target.closest('.lbacts, .lbcap, .cutbar')) return; const h = e.target.closest(hosts); if (!h) return;
    e.preventDefault(); e.stopPropagation(); if (busy) return; const i = [...d.querySelectorAll(hosts)].indexOf(h), p = at(h, e), c = e.target.closest('[data-h]')?.dataset.h;
    if (c) drag = {k:'size', ax:c.includes('w') ? sel.x+sel.w : sel.x, ay:c.includes('n') ? sel.y+sel.h : sel.y};
    else if (e.target.closest('.cutbox')) drag = {k:'move', dx:p.x-sel.x, dy:p.y-sel.y};
    else { drag = {k:'size', ax:p.x, ay:p.y}; sel = {i, x:p.x, y:p.y, w:0, h:0}; paint(); }
    drag.id = e.pointerId; place();
    const mv = ev => { if (ev.pointerId !== drag?.id) return; const q = at(hostOf(sel.i), ev);
      if (drag.k==='move'){ sel.x = cl(q.x-drag.dx, 0, 1-sel.w); sel.y = cl(q.y-drag.dy, 0, 1-sel.h); } else { sel.x = Math.min(q.x, drag.ax); sel.y = Math.min(q.y, drag.ay); sel.w = Math.abs(q.x-drag.ax); sel.h = Math.abs(q.y-drag.ay); } place(); };
    const up = ev => { if (ev.pointerId !== drag?.id) return; ['pointermove','pointerup','pointercancel'].forEach((t,j)=>document.removeEventListener(t, j ? up : mv)); drag = null; quiet = Date.now();
      const r = hostOf(sel.i).getBoundingClientRect(); if (sel.w*r.width < 14 || sel.h*r.height < 14){ sel = null; paint(); } else place(); };
    document.addEventListener('pointermove', mv); document.addEventListener('pointerup', up); document.addEventListener('pointercancel', up);
  }, true);
  d.addEventListener('click', e=>{
    if (e.target.closest('[data-cut]')){ e.stopPropagation(); set(!on); return; }
    if (e.target.closest('[data-an], [data-pins]')){ set(false); return; }
    if (!on) return;
    if (e.target.closest('[data-ok]')){ e.stopPropagation(); done(); return; }
    if (e.target.closest('[data-no]')){ e.stopPropagation(); sel = null; paint(); return; }
    if (Date.now()-quiet < 120 || e.target.closest(hosts)) e.stopPropagation(); }, true);
  d.addEventListener('dblclick', e=>{ if (on && e.target.closest(hosts)) e.stopPropagation(); }, true);
  const key = e => { if (!d.isConnected){ document.removeEventListener('keydown', key, true); return; } if (!on || e.target.closest?.('input, textarea')) return;
    if (e.key==='Escape'){ e.preventDefault(); e.stopImmediatePropagation(); if (sel){ sel = null; paint(); } else set(false); }
    else if (e.key==='Enter' && sel && !e.target.closest?.('button')){ e.preventDefault(); e.stopImmediatePropagation(); done(); } };
  document.addEventListener('keydown', key, true);
  async function done(){
    if (!sel || busy) return; const r = {...sel}, src = S.notes.get(id); if (!src) return;
    const ok = d.querySelector('[data-ok]'); busy = true; ok.disabled = true; ok.textContent = 'Recortando…';
    try{
      const A = DC.assets; if (!A){ toast('Acá no se pueden subir fotos'); return; }
      const cv = await grab(r.i, r), blob = await new Promise(res=>cv.toBlob(res, 'image/jpeg', .9)); if (!blob) throw new Error('el recorte salió vacío');
      const up = await A.upload(blob), now = Date.now();
      /* cada recorte cae al costado del original, corrido del anterior */
      const el = document.querySelector(`.sticky[data-n="${id}"]`), k = [...S.notes.values()].filter(n=>n.cut?.n===id).length, W = Math.round(cl(Math.sqrt(34000*cv.width/cv.height), 120, 320));
      const x = src.x + (el?.offsetWidth || 200) + 36 + (k%5)*30, y = Math.max(10, src.y + (k%5)*34 + Math.floor(k/5)*50);
      const n = {id:newId('n'), scope:src.scope || INBOX, text:'', color:'amarilla', img:{id:up.id, w:cv.width, h:cv.height}, frame:'copia', w:W, cut:{n:id, ...(src.file ? {p:r.i+1, f:fileRef(src.file)} : {}), r:[r.x,r.y,r.w,r.h].map(v=>Math.round(v*1e4)/1e4)}, r:Math.round((Math.random()*2-1)*30)/10, x:Math.round(x), y:Math.round(y), zt:now, updated:now};
      const g = [...S.cartons.values()].filter(c=>(c.scope||INBOX)===n.scope && x+W/2 > c.x && x+W/2 < c.x+c.w && y+60 > c.y && y+60 < c.y+c.h).sort((a,b)=>a.w*a.h-b.w*b.h)[0]; if (g) n.cg = g.id;
      lastRec = 0; put('n', n); sfx('snip'); render(); sel = null; paint();
      toast('Recorte pegado en el corcho, al lado del original', ()=>{ drop('n', n.id); render(); });
    }catch(e){ console.warn(e); toast(e?.message ? 'No pude recortar: ' + e.message : 'No pude recortar'); }
    finally{ busy = false; const b = d.querySelector('[data-ok]'); if (b){ b.disabled = false; b.textContent = 'Pegar en el corcho'; } }
  }
  return {set, paint, get on(){ return on; }};
}
const CUT_MAX = 1600;
async function cutPdf(doc, i, r){
  const pg = await doc.getPage(i+1), v1 = pg.getViewport({scale:1}), s = Math.min(5, CUT_MAX/Math.max(r.w*v1.width, r.h*v1.height)), v = pg.getViewport({scale:s, offsetX:-r.x*v1.width*s, offsetY:-r.y*v1.height*s});
  const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(r.w*v1.width*s)); c.height = Math.max(1, Math.round(r.h*v1.height*s)); const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
  await pg.render({canvasContext:x, viewport:v}).promise; return c;
}
async function cutImg(im, r){
  im = await cleanImg(im);
  await im.decode?.().catch(()=>{}); const W = im.naturalWidth, H = im.naturalHeight; if (!W) throw new Error('la foto todavía no cargó');
  const sw = Math.max(1, r.w*W), sh = Math.max(1, r.h*H), k = Math.min(1, CUT_MAX/Math.max(sw, sh)), c = document.createElement('canvas'); c.width = Math.max(1, Math.round(sw*k)); c.height = Math.max(1, Math.round(sh*k));
  const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(im, r.x*W, r.y*H, sw, sh, 0, 0, c.width, c.height); return c;
}

/* ---------- Lazo: selección múltiple ---------- */
const SEL = new Set(); let LASSO = false;
const selKey = el => el.matches('.bi') ? el.dataset.k + ':' + el.dataset.id : el.matches('.sticky') ? 'n:' + el.dataset.n : 'g:' + el.dataset.g;
function keyObj(key){ return mapOf(key[0]).get(key.slice(2)); }
const boardEls = () => [...($('board')?.querySelectorAll('.bi, .sticky, .carton') || [])];
/* las que comparten clip van siempre juntas */
const mates = el => el.dataset.cl ? [...$('board').querySelectorAll(`.bi[data-cl="${CSS.escape(el.dataset.cl)}"]`)] : [el];
const selFlip = el => { const ks = mates(el).map(selKey), on = SEL.has(selKey(el)); ks.forEach(k=>on ? SEL.delete(k) : SEL.add(k)); };
const selEls = () => boardEls().filter(el=>SEL.has(selKey(el)));
const rectOf = el => ({x:el.offsetLeft, y:el.offsetTop, w:el.offsetWidth, h:el.offsetHeight});
const moveObj = (key, x, y, extra) => { const o = keyObj(key); if (!o) return; const xy = /^[cs]/.test(key) || o.ref ? {bx:Math.round(x), by:Math.round(y)} : {x:Math.round(x), y:Math.round(y)}; put(key[0], {...o, ...(o.ln ? {ln:undefined} : {}), ...xy, ...extra, updated:Date.now()}); };
function hostAt(cx, cy){ const scope = bscope(); return [...S.cartons.values()].filter(g=>(g.scope||INBOX)===scope && cx >= g.x && cx <= g.x + g.w && cy >= g.y && cy <= g.y + g.h).sort((a,c)=>(a.w*a.h)-(c.w*c.h))[0]; }
function setLasso(on){ LASSO = on; document.body.classList.toggle('lassoing', on); $('tLasso').setAttribute('aria-pressed', on); }
function clearSel(){ if (!SEL.size) return; SEL.clear(); paintPick(); }
function paintPick(){ faltSoon();
  const els = boardEls(), have = new Set(els.map(selKey)); [...SEL].forEach(k=>{ if (!have.has(k)) SEL.delete(k); });
  els.forEach(el=>el.classList.toggle('picked', SEL.has(selKey(el))));
  const bar = $('selbar'), n = SEL.size; bar.hidden = !n || !!DRAW; if (!n) return;
  const objs = [...SEL].map(keyObj), locked = objs.every(o=>o?.lock), cards = [...SEL].filter(k=>k[0]==='c').length, st = [...SEL].filter(stackable).length;
  $('selN').textContent = n===1 ? '1 cosa' : `${n} cosas`;
  $('selLock').textContent = locked ? 'Destrabar' : 'Trabar'; $('selPile').hidden = !st; $('selExp').hidden = !cards; { const l = selEls().filter(clippable), c = clipIds(l); $('selClip').hidden = l.length < 2; $('selClip').textContent = c.size===1 && !c.has('') ? 'Sacar clip' : 'Clip'; $('selMk').hidden = !l.length; } $('selOrd').hidden = n < 2;
}
/* el lazo se dibuja con el mismo hilo trenzado del corcho */
function threadPaths(d, col){ const hi = `color-mix(in srgb, ${col} 45%, #fff)`, lo = `color-mix(in srgb, ${col} 60%, #000)`;
  return `<path d="${d}" transform="translate(2,5)" stroke="#0000004d" stroke-width="2.8" fill="none"/><path d="${d}" stroke="${lo}" stroke-width="3" fill="none" stroke-linecap="round" stroke-linejoin="round"/><path d="${d}" stroke="${col}" stroke-width="2.1" fill="none" stroke-linecap="round" stroke-linejoin="round"/><path d="${d}" stroke="${hi}" stroke-width="1" fill="none" stroke-dasharray="2 3" stroke-linecap="round" opacity=".8"/>`; }
const inPoly = (x, y, ps) => { let c = false; for (let i = 0, j = ps.length-1; i < ps.length; j = i++){ const [xi,yi] = ps[i], [xj,yj] = ps[j]; if ((yi > y) !== (yj > y) && x < (xj-xi)*(y-yi)/(yj-yi) + xi) c = !c; } return c; };
function dragWith(e, mv, up){
  BD = {ext:true, id:-1, stop:()=>u({pointerId:e.pointerId, type:'pointercancel', stop:true})};
  const m = ev => { if (ev.pointerId === e.pointerId) mv(ev); }, u = ev => { if (ev.pointerId !== e.pointerId) return; document.removeEventListener('pointermove', m); document.removeEventListener('pointerup', u); document.removeEventListener('pointercancel', u); BD = null; $('guides')?.remove();
    const stop = c => { c.stopPropagation(); c.preventDefault(); }; document.addEventListener('click', stop, {capture:true, once:true}); setTimeout(()=>document.removeEventListener('click', stop, {capture:true}), 60);
    up(ev); if (pendingRender) setTimeout(render, 0); };
  document.addEventListener('pointermove', m); document.addEventListener('pointerup', u); document.addEventListener('pointercancel', u);
}
function startLasso(e, el){
  const add = e.shiftKey, pts = [[e.clientX, e.clientY]], col = by(THREADS, P.thread).hex;
  const sv = document.createElementNS('http://www.w3.org/2000/svg','svg'); sv.id = 'lasso'; document.body.appendChild(sv);
  dragWith(e, ev=>{ const l = pts[pts.length-1]; if (Math.hypot(ev.clientX-l[0], ev.clientY-l[1]) < 5) return; pts.push([ev.clientX, ev.clientY]);
    sv.innerHTML = threadPaths(strokePath(pts), col) + (pts.length > 6 ? `<path d="M${pts[pts.length-1]} L${pts[0]}" stroke="${col}" stroke-width="1.4" stroke-dasharray="5 5" opacity=".6"/>` : ''); },
  ev=>{ sv.remove(); setLasso(false); if (ev.type==='pointercancel') return;
    const small = pts.length < 6; if (!add) SEL.clear();
    if (small){ if (el && add) selFlip(el); paintPick(); return; }
    boardEls().forEach(x=>{ if (x.classList.contains('cfout')) return; const r = x.getBoundingClientRect(), inn = (a,b) => inPoly(r.left + r.width*a, r.top + r.height*b, pts);
      if (x.matches('.carton') ? [[.04,.04],[.96,.04],[.04,.96],[.96,.96]].every(q=>inn(...q)) : inn(.5,.5)) mates(x).forEach(m=>SEL.add(selKey(m))); });
    paintPick(); if (!SEL.size) toast('El lazo no agarró nada. Encerrá el centro de las cosas'); });
}
function groupDrag(e, only, tap){
  if (viewLocked()){ dragWith(e, ()=>{}, ()=>toast('La vista está trabada')); return; }
  const keys = new Set(only || SEL), cg = new Set([...keys].filter(k=>k[0]==='g').map(k=>k.slice(2)));
  boardEls().forEach(el=>{ const o = keyObj(selKey(el)); if (o?.cg && cg.has(o.cg)) keys.add(selKey(el)); });
  const ms = boardEls().filter(el=>keys.has(selKey(el)) && !keyObj(selKey(el))?.lock).map(el=>({el, key:selKey(el), ...rectOf(el)}));
  if (!ms.length){ dragWith(e, ()=>{}, ()=>toast('Está todo trabado')); return; }
  const x0 = Math.min(...ms.map(m=>m.x)), y0 = Math.min(...ms.map(m=>m.y)), box = {x:x0, y:y0, w:Math.max(...ms.map(m=>m.x+m.w)) - x0, h:Math.max(...ms.map(m=>m.y+m.h)) - y0}, skip = new Set(ms.map(m=>m.el));
  const stk = ms.every(m=>stackable(m.key)); let moved = false, dx = 0, dy = 0, into = null, sh = null;
  dragWith(e, ev=>{ dx = (ev.clientX-e.clientX)/Z(); dy = (ev.clientY-e.clientY)/Z(); if (!moved && Math.hypot(dx,dy)*Z() < 5) return; moved = true;
    const q = snapTo(box, Math.max(0, x0+dx), Math.max(8, y0+dy), skip, ev); dx = q.x-x0; dy = q.y-y0;
    ms.forEach(m=>{ m.el.style.left = m.x+dx + 'px'; m.el.style.top = m.y+dy + 'px'; }); sh = shelfDrag(ev, ms.map(m=>m.key), ms.map(m=>m.el)); if (sh) ms.forEach(m=>{ m.el.style.left = m.x + 'px'; m.el.style.top = m.y + 'px'; }); into = sh ? null : stk ? pileAt(ev, el=>skip.has(el)) : null; if (!sh) markDrop(into); drawThreads(); },
  ev=>{ shelfX(); markDrop(null); if (ev.stop){ render(); return; } if (sh){ if (!(sh.p && ev.type==='pointerup' && moveInto(sh.ks, sh.p.dataset.pile))) render(); return; } if (!moved){ if (!tap) clearSel(); else if (ev.type==='pointerup' && !lpEat) tap(e); return; } if (into && ev.type==='pointerup'){ moveInto(ms.map(m=>m.key), into.dataset.pile); return; } const t = Date.now(); lastRec = 0; sfx('pin');
    ms.sort((a,b)=>(keyObj(a.key)?.zt||0)-(keyObj(b.key)?.zt||0)).forEach((m,i)=>{ const o = keyObj(m.key), ex = {zt:t+i};
      if (m.key[0]!=='g' && !(o?.cg && cg.has(o.cg))) ex.cg = hostAt(m.x+dx+m.w/2, m.y+dy+m.h/2)?.id; moveObj(m.key, m.x+dx, m.y+dy, ex); });
    render(); });
}
$('desk').addEventListener('pointerdown', e=>{
  if (!$('board') || e.button || DRAW || BD || e.target.closest('.tmenu, .binvite, .sdrawer, .shtabs')) return;
  const el = e.target.closest('.bi, .sticky, .carton'); if (MARK && !MARK.ids && e.target.closest('.card[data-id]')){ e.stopPropagation(); return; }
  if (!LASSO && e.target.closest('.srcchip, .ndel, .gdel, .gpen, .gres, .pres, .frg, .mplay, .mpin, .pin, .ppin, .gpin, .tlabel, .hit, .tgrip')) return;
  const take = () => { e.stopPropagation(); e.preventDefault(); closeTMenu(); traceOff(); if (document.activeElement?.closest?.('.sticky')) document.activeElement.blur(); };
  if (LASSO || (e.shiftKey && (!el || el.matches('.carton')))){ take(); startLasso(e, el); return; }
  if (e.shiftKey && el){ take(); selFlip(el); paintPick(); dragWith(e, ()=>{}, ()=>{}); return; }
  if (el && SEL.has(selKey(el))){ take(); groupDrag(e); return; }
  if (SEL.size) clearSel();
  const pk = e.target.closest('.pk'); if (pk){ take(); pkDrag(e, pk); return; }
  if (el?.dataset.cl && !viewLocked() && !mates(el).some(m=>keyObj(selKey(m))?.lock)){ take(); groupDrag(e, mates(el).map(selKey), clipTap); }
}, true);
/* una ficha que asoma del sobre se agarra sola: el sobre se mueve desde su papel */
function pkDrag(e, pk){
  const id = pk.dataset.pk, c = S.cards.get(id), env = pk.closest('.bi'), sid = pk.closest('.pile').dataset.pile; if (!c) return;
  const lock = viewLocked(), bd = $('board'), pt = ev => { const r = bd.getBoundingClientRect(); return {x:Math.max(0, (ev.clientX-r.left)/Z() - BW/2), y:Math.max(8, (ev.clientY-r.top)/Z() - 30)}; };
  let g = null, at = null, into = null, home = false;
  dragWith(e, ev=>{
    if (!g){ if (lock || Math.hypot(ev.clientX-e.clientX, ev.clientY-e.clientY) < 5){ if (lock) home = true; return; }
      g = document.createElement('div'); g.className = 'bi drag sale'; g.innerHTML = cardHTML(c).replace(' draggable="true"',''); bd.appendChild(g); const f = g.querySelector('.face'); if (f) fit(f); pk.classList.add('fuera'); sfx('paper'); }
    at = pt(ev); const q = snapTo({...at, w:BW, h:g.offsetHeight}, at.x, at.y, new Set([g]), ev); at = {x:q.x, y:q.y}; g.style.left = at.x + 'px'; g.style.top = at.y + 'px';
    into = pileAt(ev, el=>el===g || el===env); markDrop(into); const t = document.elementFromPoint(ev.clientX, ev.clientY); home = !into && !!t && (env.contains(t) || !t.closest('#bwrap')); g.classList.toggle('vuelve', home); },
  ev=>{ markDrop(null); g?.remove(); pk.classList.remove('fuera'); if (ev.stop || ev.type!=='pointerup'){ if (g) render(); return; }
    if (!g){ if (home && lock) toast('La vista está trabada'); else if (!lpEat) open(id); return; }
    if (into) moveInto(['c:' + id], into.dataset.pile); else if (!home) pkOut(id, sid, at); });
}
function pkOut(id, sid, at){ bringHereNow(id, at || freeSpot(), 'move', `Saqué la ficha de «${stackName(sid)}»`); }
function selLock(){ const ks = [...SEL], on = !ks.every(k=>keyObj(k)?.lock); lastRec = 0; ks.forEach(k=>put(k[0], {...keyObj(k), lock:on, updated:Date.now()})); render(); toast(on ? 'Trabado en su lugar' : 'Destrabado', undo); }
function selTrash(){
  const ks = [...SEL];
  lastRec = 0; let n = 0;
  ks.forEach(k=>{ const o = keyObj(k); if (!o) return; n++;
    if (k[0]==='c') trashCard(o);
    else if (k[0]==='s') trashPile(o.id); else if (k[0]==='g') trashCarton(o.id);
    else { const th = cutThreads(o.id); if (k[0]==='n' && !o.ref && !o.ring) trashIt('n', o, {th}); else drop(k[0], o.id); } });
  SEL.clear(); sfx('crumple'); render(); toast(`${n===1 ? 'Saqué 1 cosa' : `Saqué ${n} cosas`} del corcho`, undo);
}
function selStack(btn){
  const ks = [...SEL].filter(stackable), ps = ks.filter(k=>k[0]==='s');
  if (ps.length===1 && ks.length > 1){ moveInto(ks.filter(k=>k!==ps[0]), ps[0].slice(2)); return; }
  askBoardName('Nombre de la pila', '', btn, v=>{ const el = selEls().find(x=>x.matches('.bi')), r = el ? rectOf(el) : null; lastRec = 0; moveInto(ks, addPile(v, r), true); }, pileTaken);
}
function arrange(mode){
  if (viewLocked()){ toast('La vista está trabada'); return; }
  const cg = new Set([...SEL].filter(k=>k[0]==='g').map(k=>k.slice(2)));
  const it = selEls().filter(el=>{ if (el.matches('.atras')) return false; const o = keyObj(selKey(el)); return !o?.lock && !(o?.cg && cg.has(o.cg)); }).map(el=>({el, key:selKey(el), ...rectOf(el)}));
  if (it.length < 2){ toast('Hacen falta dos cosas sin trabar'); return; }
  const x0 = Math.min(...it.map(m=>m.x)), y0 = Math.min(...it.map(m=>m.y)), G = 30, mh = Math.max(...it.map(m=>m.h));
  const read = [...it].sort((a,b)=>Math.abs((a.y+a.h/2)-(b.y+b.h/2)) > mh*.5 ? a.y-b.y : a.x-b.x);
  if (mode==='row'){ let x = x0; [...it].sort((a,b)=>a.x-b.x).forEach(m=>{ m.nx = x; m.ny = y0; x += m.w + G; }); }
  else if (mode==='col'){ let y = y0; [...it].sort((a,b)=>a.y-b.y).forEach(m=>{ m.nx = x0; m.ny = y; y += m.h + G; }); }
  else if (mode==='left') it.forEach(m=>{ m.nx = x0; m.ny = m.y; });
  else if (mode==='top') it.forEach(m=>{ m.nx = m.x; m.ny = y0; });
  else { const cols = Math.ceil(Math.sqrt(it.length)), cw = Math.max(...it.map(m=>m.w)) + G; let y = y0;
    for (let i = 0; i < read.length; i += cols){ const row = read.slice(i, i+cols), h = Math.max(...row.map(m=>m.h)); row.forEach((m,j)=>{ m.nx = x0 + j*cw + (cw-G-m.w)/2; m.ny = y; }); y += h + G; } }
  lastRec = 0; const all = [];
  it.forEach(m=>{ mates(m.el).forEach(x=>{ all.push([x, m.nx, m.ny]); moveObj(selKey(x), m.nx, m.ny); });
    if (m.key[0]==='g') boardEls().forEach(el=>{ const k = selKey(el), o = keyObj(k); if (o?.cg===m.key.slice(2) && k[0]!=='g'){ const r = rectOf(el), nx = r.x+m.nx-m.x, ny = r.y+m.ny-m.y; all.push([el, nx, ny]); moveObj(k, nx, ny); } }); });
  glide(all);
}
/* lleva cada cosa a su lugar nuevo, con los hilos detrás, y después redibuja */
function glide(all){
  if (matchMedia('(prefers-reduced-motion: reduce)').matches){ render(); return; }
  all.forEach(([el])=>el.classList.add('glide')); void $('board').offsetWidth; all.forEach(([el,x,y])=>{ el.style.left = x+'px'; el.style.top = y+'px'; });
  const t0 = performance.now(), tick = () => { if (!$('board')) return; drawThreads(); if (performance.now()-t0 < 340) requestAnimationFrame(tick); else render(); }; tick(); sfx('paper');
}
$('tLasso').onclick = () => setLasso(!LASSO);
/* ---------- Clip: junta fichas sin hacer una pila. Campo `clip` (el mismo id en todas); el orden es el de siempre, `zt` ---------- */
const clippable = el => el.matches('.bi') && !el.querySelector('.pile');
const clipIds = els => new Set(els.map(el=>el.dataset.cl || ''));
function clipSel(){
  const els = selEls().filter(clippable); if (els.length < 2){ toast('Elegí dos fichas o más para ponerles un clip'); return; }
  if (viewLocked() || els.some(el=>keyObj(selKey(el))?.lock)){ toast(viewLocked() ? 'La vista está trabada' : 'Hay fichas trabadas'); return; }
  const ids = clipIds(els); if (ids.size===1 && !ids.has('')) return unclip(els);
  /* en orden de lectura; dentro de un clip que ya estaba, como estaban */
  const it = els.map((el,i)=>({el, i, key:selKey(el), ...rectOf(el)})).sort((a,b)=>Math.abs(a.y-b.y) > 70 ? a.y-b.y : a.x-b.x || b.i-a.i), f = it[0], x = f.x, y = Math.max(34, f.y), cg = hostAt(x + f.w/2, y + f.h/2)?.id;
  const id = newId('k'), t = Date.now(); lastRec = 0; it.forEach((m,i)=>moveObj(m.key, x, y, {clip:id, cg, zt:t + it.length - i}));
  SEL.clear(); paintPick(); sfx('pin'); glide(it.map(m=>[m.el, x, y])); toast(`${it.length} fichas con clip`, undo);
}
function unclip(els){
  const l = [...els].reverse(), r = rectOf(l[0]), t = Date.now(); lastRec = 0; // la última dibujada es la de adelante
  const all = l.map((el,i)=>[el, r.x + i*34, r.y + i*46]); all.forEach(([el,x,y],i)=>moveObj(selKey(el), x, y, {clip:undefined, cg:hostAt(x + r.w/2, y + r.h/2)?.id, zt:t+i}));
  SEL.clear(); paintPick(); $('board').querySelectorAll('.clipb').forEach(b=>{ if (els.includes(b.parentNode)) b.remove(); }); sfx('paper'); glide(all); toast('Clip afuera', undo);
}
/* pone una adelante; las demás conservan el orden y el lugar */
function clipFront(els, el){ const r = rectOf(els.at(-1)), i = els.indexOf(el), l = [...els.slice(i+1), ...els.slice(0, i+1)], t = Date.now(); lastRec = 0; l.forEach((x,j)=>moveObj(selKey(x), r.x, r.y, {zt:t+j})); sfx('paper'); render(); }
function clipOut(els, el){ if (els.length < 3) return unclip(els); const r = rectOf(el); lastRec = 0; moveObj(selKey(el), r.x + r.w + 26, r.y, {clip:undefined, zt:Date.now(), cg:hostAt(r.x + r.w*1.5 + 26, r.y + r.h/2)?.id}); sfx('paper'); render(); }
const clipRows = el => { const l = mates(el); if (l.length < 2) return []; const back = el!==l.at(-1);
  return ['-', back ? {icon:IC.front, label:'Poner adelante', run:()=>clipFront(l, el)} : {icon:IC.front, label:'Pasar a la que sigue', run:()=>clipFront(l, l.at(-2))}, {icon:IC.out, label:'Sacar esta del clip', run:()=>clipOut(l, el)}, {icon:IC.clip, label:'Sacar el clip', run:()=>unclip(l)}]; };
function clipTap(e){
  const t = e.target, el = t.closest('.bi'), o = keyObj(selKey(el)), l = t.closest('.wl, .ul');
  if (t.closest('.clipb')){ const r = t.closest('.clipb').getBoundingClientRect(); ctxOpen({clientX:r.right + 4, clientY:r.top + 20}, clipRows(el).slice(1).filter(x=>x.label!=='Sacar esta del clip')); }
  else if (l) goLink(l); else open(o.ref || o.id);
}
$('tFollow').onclick = () => { $('tgFollow').click(); toast(P.follow ? 'Seguir hilos: activado' : 'Seguir hilos: apagado'); };
$('selbar').addEventListener('click', e=>{ const b = e.target.closest('button'); if (!b) return; const r = b.getBoundingClientRect(), at = {clientX:r.left, clientY:r.bottom+8};
  if (b.id==='selX') clearSel(); else if (b.id==='selLock') selLock(); else if (b.id==='selTrash') selTrash(); else if (b.id==='selPile') selStack(b); else if (b.id==='selClip') clipSel(); else if (b.id==='selMk') marksOpen();
  else if (b.id==='selExp') exportDlg([...SEL].filter(k=>k[0]==='c').map(k=>k.slice(2)));
  else if (b.id==='selOrd') ctxOpen(at, [{icon:IC.grid, label:'En grilla', run:()=>arrange('grid')}, {icon:IC.row, label:'En fila', run:()=>arrange('row')}, {icon:IC.col, label:'En columna', run:()=>arrange('col')}, '-', {icon:IC.left, label:'Alinear a la izquierda', run:()=>arrange('left')}, {icon:IC.top, label:'Alinear arriba', run:()=>arrange('top')}]); });
Object.assign(IC, {
  clip:'<svg viewBox="0 0 24 24"><path d="M8 9V7a4 4 0 0 1 8 0v10a3 3 0 0 1-6 0V9"/></svg>', out:'<svg viewBox="0 0 24 24"><path d="M4 9h9v10H4zM12 12l8-8M14.500 4H20v5.500"/></svg>', mark:'<svg viewBox="0 0 24 24"><path d="M10 4h4c1.500 2-1 4 .5 8h-5C11 8 8.500 6 10 4zM5 12h14v4H5zM6 20h12"/></svg>', env:'<svg viewBox="0 0 24 24"><path d="M3 6h18v12H3zM3 6l9 7 9-7"/></svg>',
  grid:'<svg viewBox="0 0 24 24"><path d="M4 5h7v5H4zM13 5h7v5h-7zM4 14h7v5H4zM13 14h7v5h-7z"/></svg>', row:'<svg viewBox="0 0 24 24"><path d="M3 8h5v8H3zM9.500 8h5v8h-5zM16 8h5v8h-5z"/></svg>', col:'<svg viewBox="0 0 24 24"><path d="M8 3h8v5H8zM8 9.500h8v5H8zM8 16h8v5H8z"/></svg>',
  left:'<svg viewBox="0 0 24 24"><path d="M4 3v18M7 6h12v4H7zM7 14h7v4H7z"/></svg>', top:'<svg viewBox="0 0 24 24"><path d="M3 4h18M6 7v12h4V7zM14 7v7h4V7z"/></svg>', print:'<svg viewBox="0 0 24 24"><path d="M7 9V4h10v5M7 17H4V9h16v8h-3M7 14h10v6H7z"/></svg>', find:'<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6"/><path d="M15.500 15.500L20 20"/></svg>'});

/* ---------- Guías al arrastrar ---------- */
function snapTo(r, x, y, skip, e){
  const bd = $('board'); $('guides')?.remove(); if (P.guides===false || e.altKey || !bd) return {x, y};
  if (!BD.gr) BD.gr = boardEls().filter(el=>!skip.has(el)).map(rectOf);
  const T = 6/Z(), near = BD.gr.filter(o=>Math.abs(o.x+o.w/2 - x-r.w/2) < 1100 && Math.abs(o.y+o.h/2 - y-r.h/2) < 800);
  const best = (pos, size, a, s) => { let b = null; for (const o of near) for (const f of [0,.5,1]) for (const g of [0,.5,1]){ if ((f===.5) !== (g===.5)) continue; const at = o[a] + o[s]*g, d = at - (pos + size*f); if (Math.abs(d) <= T && (!b || Math.abs(d) < Math.abs(b.d) - .01)) b = {d, at, o}; } return b; };
  const bx = best(x, r.w, 'x', 'w'), by_ = best(y, r.h, 'y', 'h'); if (!bx && !by_) return {x, y};
  if (bx) x = Math.max(0, x + bx.d); if (by_) y = Math.max(8, y + by_.d);
  const g = document.createElement('div'); g.id = 'guides'; let h = '';
  if (bx){ const a = Math.min(y, bx.o.y) - 14, b = Math.max(y+r.h, bx.o.y+bx.o.h) + 14; h += `<i class="gv" style="left:${bx.at}px;top:${a}px;height:${b-a}px"></i>`; }
  if (by_){ const a = Math.min(x, by_.o.x) - 14, b = Math.max(x+r.w, by_.o.x+by_.o.w) + 14; h += `<i class="gh" style="top:${by_.at}px;left:${a}px;width:${b-a}px"></i>`; }
  g.innerHTML = h; bd.appendChild(g); return {x, y};
}

/* ---------- Seguir un hilo ---------- */
let TRACE = null, trT = 0, trKey = '';
const baseEnd = id => String(id).split(/[~@]/)[0];
function traceSet(key){
  /* toda la cadena: hilos, lo que atan, los cartones con lo de adentro y los hilos que salen de ahí */
  const ts = new Set(), els = new Set(), all = [...S.threads.values()], at = new Map(), inn = new Map(), home = new Map(), todo = [];
  all.forEach(t=>[t.a, t.b].forEach(e=>{ const b = baseEnd(e); (at.get(b) || at.set(b, []).get(b)).push(t.id); }));
  for (const k of ['c','s','n']) for (const o of mapOf(k).values()) if (o.cg && S.cartons.has(o.cg)){ (inn.get(o.cg) || inn.set(o.cg, []).get(o.cg)).push(o.id); home.set(o.id, o.cg); }
  const twin = new Map(); S.notes.forEach(n=>{ if (n.ref){ twin.set(n.id, [n.ref]); (twin.get(n.ref) || twin.set(n.ref, []).get(n.ref)).push(n.id); } });
  const cm = new Map(); for (const k of ['c','n']) for (const o of mapOf(k).values()) if (o.clip) (cm.get(o.clip) || cm.set(o.clip, []).get(o.clip)).push(o.id);
  const add = id => { const st = S.threads.has(id) ? ts : els; if (!st.has(id)){ st.add(id); todo.push(id); } };
  add(key.startsWith('t:') ? key.slice(2) : key);
  while (todo.length){ const id = todo.pop(); (at.get(id) || []).forEach(add); const t = S.threads.get(id); if (t){ add(baseEnd(t.a)); add(baseEnd(t.b)); }
    (inn.get(id) || []).forEach(add); (twin.get(id) || []).forEach(add); { const c = (S.cards.get(id) || S.notes.get(id))?.clip; if (c) cm.get(c).forEach(add); } const h = home.get(id); if (h && at.has(h)) add(h); }
  return ts.size ? {ts, els} : null;
}
function paintTrace(){ const bd = $('board'); if (!bd) return; bd.classList.toggle('tracing', !!TRACE); if (!TRACE) return;
  boardEls().forEach(el=>el.classList.toggle('lit', TRACE.els.has(selKey(el).slice(2))));
  bd.querySelectorAll('.thr, .tlabel').forEach(g=>g.classList.toggle('lit', TRACE.ts.has(g.dataset.t))); bd.querySelectorAll('.hd').forEach(g=>g.classList.toggle('lit', TRACE.els.has(baseEnd(g.dataset.e)) || TRACE.ts.has(baseEnd(g.dataset.e)))); }
function traceOff(){ clearTimeout(trT); trKey = ''; if (TRACE){ TRACE = null; paintTrace(); } }
$('desk').addEventListener('pointerover', e=>{
  if (P.follow===false || e.pointerType!=='mouse' || !$('board') || e.buttons) return;
  const h = e.target.closest('.hit, .tlabel, .tgrip'), it = !h && e.target.closest('.bi, .sticky, .gname, .gpin');
  const key = h ? 't:' + h.dataset.t : it ? selKey(it.closest('.bi, .sticky, .carton')).slice(2) : '';
  if (key===trKey) return; clearTimeout(trT); trKey = key; if (!key){ trT = setTimeout(traceOff, 90); return; }
  trT = setTimeout(()=>{ if (BD || DRAW || LASSO || SEL.size || $('ctx') || document.querySelector('.tmenu') || document.activeElement?.isContentEditable) return; TRACE = traceSet(key); paintTrace(); }, TRACE ? 90 : 380);
});
$('desk').addEventListener('pointerleave', traceOff); $('desk').addEventListener('pointerdown', traceOff, true);

/* ---------- Flechas de cartulina enhebradas en el hilo ---------- */
const MPATH = document.createElementNS('http://www.w3.org/2000/svg','path');
function arrowSVG(d, dir, busy, col, lo, hi){
  MPATH.setAttribute('d', d); const L = MPATH.getTotalLength(); if (L < 60) return '';
  let best = null; for (const u of [.5,.36,.64,.24,.76,.14,.86]){ const p = MPATH.getPointAtLength(L*u), m = busy.length ? Math.min(...busy.map(q=>Math.hypot(q.x-p.x, q.y-p.y))) : 999; if (m > 74){ best = {p, u}; break; } if (!best || m > best.m) best = {p, u, m}; }
  const a = MPATH.getPointAtLength(Math.max(0, L*best.u-9)), b = MPATH.getPointAtLength(Math.min(L, L*best.u+9)); let ang = Math.atan2(b.y-a.y, b.x-a.x)*180/Math.PI; if (dir===2) ang += 180;
  const s = dir===3 ? 'M-25,0 L-10,-11 L-10,-5.500 L10,-5.500 L10,-11 L25,0 L10,11 L10,5.500 L-10,5.500 L-10,11 Z' : 'M-23,-5.500 L6,-5.500 L6,-11 L24,0 L6,11 L6,5.500 L-23,5.500 L-18,0 Z', st = 'M-9,0 L3,0';
  return `<g class="tarrow" transform="translate(${best.p.x.toFixed(1)},${best.p.y.toFixed(1)}) rotate(${ang.toFixed(1)})"><path d="${s}" transform="rotate(${-ang.toFixed(1)}) translate(1.500,4) rotate(${ang.toFixed(1)})" fill="#0007" filter="url(#soft)"/><path d="${s}" fill="#ead7ab" stroke="#8d6d3f" stroke-width=".8" stroke-linejoin="round"/><path d="${s}" fill="none" stroke="#fff7" stroke-width=".7" transform="translate(0,.8) scale(.94)"/>`
    + `<path d="M-9.500,-3.600 V3.600 M3.500,-3.600 V3.600" stroke="#4a351c" stroke-width="1.300" stroke-linecap="round"/><path d="${st}" stroke="${lo}" stroke-width="3" /><path d="${st}" stroke="${col}" stroke-width="2.1"/><path d="${st}" stroke="${hi}" stroke-width="1" stroke-dasharray="2 3" stroke-linecap="round" opacity=".8"/></g>`;
}

/* ---------- Buscar en todo el tablero ---------- */
const endHome = id => { const b = baseEnd(id); const c = S.cards.get(b); if (c) return homeCard(c); if (S.stacks.has(b)) return homePile(S.stacks.get(b)); const o = S.cartons.get(b) || S.notes.get(b); if (o) return o.scope || INBOX; const t = S.threads.get(b); return t ? endHome(t.a) : null; };
function searchAll(q){
  const ws = norm(q.trim()).split(/\s+/).filter(Boolean); if (!ws.length) return [];
  const hit = s => { const t = norm(s); return ws.every(w=>t.includes(w)); }, out = [], where = sc => sc && sc!==INBOX ? ` · en ${stackName(sc)}${rolledIn(sc) ? `, enrollada en ${fileName(rolledIn(sc))}` : ''}` : '';
  const ink = o => (o.ink||[]).filter(x=>x.k==='t').map(x=>x.v);
  S.stacks.size && piles().forEach(p=>{ if (hit(p.name + ' ' + (p.desc||''))) out.push({k:'s', id:p.id, ic:IC.box, t:p.name, s:'Pila' + (upOf(p.id)!==INBOX ? ` · en ${pathName(upOf(p.id))}` : '')}); });
  files().forEach(f=>{ if (hit(f.name)) out.push({k:'f', id:f.id, ic:IC.box, t:f.name, s:'Fichero'}); });
  for (const n of S.notes.values()){ const parts = [n.text, n.ring?.t.join(' '), n.file?.name, ...ink(n), ...(n.pins||[]).map(p=>p.v)].filter(Boolean); if (!parts.length || !hit(parts.join(' '))) continue;
    out.push({k:'n', id:n.id, ic:n.ring ? IC.ring : n.img ? IC.photo : IC.note, t:parts.find(p=>ws.some(w=>norm(p).includes(w))) || parts[0], s:(n.ring ? 'Argolla' : n.img ? 'Foto' : n.file ? (n.file.kind==='pdf' ? 'PDF' : 'Audio') : 'Nota') + where(n.scope)}); }
  for (const g of S.cartons.values()){ const parts = [g.name, ...ink(g)].filter(Boolean); if (parts.length && hit(parts.join(' '))) out.push({k:'g', id:g.id, ic:IC.box, t:g.name || parts[0], s:'Cartón' + where(g.scope)}); }
  for (const t of S.threads.values()) for (const l of labelsOf(t)) if ((l.v||'').trim() && hit(l.v)){ const sc = endHome(t.a); if (sc !== null) out.push({k:'t', id:t.id, l:l.id, ic:IC.name, t:l.v, s:'Cartelito de un hilo' + where(sc)}); }
  (S.pads.get(BOARD)?.pages || []).forEach((p, i)=>{ if (hit(p.text)) out.push({k:'p', id:p.id, ic:IC.note, t:(p.text.split('\n').find(l=>ws.some(w=>norm(l).includes(w))) || p.text).trim().slice(0, 90), s:`Anotador · hoja ${i + 1}`}); });
  return out;
}
/* cuánto hay en los demás tableros: [[id, cantidad]…] */
function searchFar(q){
  const ws = norm(q.trim()).split(/\s+/).filter(Boolean), bs = boards(); if (!ws.length || bs.length < 2) return []; const m = new Map();
  const add = (o, t) => { const n = norm(t); if (ws.every(w=>n.includes(w))) m.set(wsOf(o), (m.get(wsOf(o)) || 0) + 1); };
  for (const c of allOf(S.cards)) if (wsOf(c)!==BOARD) add(c, c.alias?.length ? c.text + '\n' + akaOf(c).join('\n') : c.text);
  for (const [M, f] of [[S.stacks, o=>o.name + ' ' + (o.desc || '')], [S.files, o=>o.name], [S.cartons, o=>o.name], [S.notes, o=>[o.text, o.file?.name].join(' ')]]) for (const o of allOf(M)) if (wsOf(o)!==BOARD) add(o, f(o) || '');
  for (const p of S.pads.values()) if (p.id!==BOARD) (p.pages || []).forEach(x=>add({ws:p.id}, x.text));
  return bs.filter(b=>m.has(b.id)).map(b=>[b.id, m.get(b.id)]);
}
/* pasa a otro tablero sin perder lo buscado */
function goBoardQ(id){ const q = $('q').value; if (location.hash.length > 1) KEEPQ = true; if (DOCK) lxUndock(); SQ.key = ''; switchBoard(id); $('q').value = q; if (qIn()) qLive(); else render(); }
const farHTML = q => { const l = q ? searchFar(q) : []; return l.length ? `<section class="found"><h2>En otros tableros</h2><div class="flist">${l.map(([id, n])=>`<button class="frow" data-qb="${esc(id)}"><span class="ci">${IC.bring}</span><b>${esc(boardName(id))}</b><small>${pl(n, 'cosa', 'cosas')}</small></button>`).join('')}</div></section>` : ''; };
const foundHTML = fs => fs.length ? `<section class="found"><h2>En el corcho y los ficheros</h2><div class="flist">${fs.slice(0,60).map(f=>`<button class="frow" data-jump="${esc(f.k)}" data-jid="${esc(f.id)}"${f.l ? ` data-jl="${esc(f.l)}"` : ''}><span class="ci">${f.ic}</span><b>${esc(f.t)}</b><small>${esc(f.s)}</small></button>`).join('')}</div></section>` : '';
function jumpTo(k, id, lid){
  if (k==='p') return padOpen(id, $('q').value);
  if (k==='f'){ location.hash = id; return; }
  const o = mapOf(k).get(id); if (!o) return; if (DOCK) lxUndock(); if (k==='c' || o.ref) HERE = {id:o.ref || id, v:'free'};
  const sc = k==='c' ? homeCard(o) : k==='s' ? homePile(o) : k==='t' ? endHome(o.a) : (o.scope||INBOX), hb = homeOf(sc), h = hb===INBOX ? '' : hb; setSheet(hb, S.sheets.has(sc) ? sc : null);
  if (P.view!=='free' || Z() < .65){ P.view = 'free'; if (Z() < .65) P.zoom = 1; savePrefs(); }
  $('q').value = ''; const seen = k==='c' ? o : S.cards.get(o.ref); if (lxFiltered() && !(seen && lxPass(seen))) lxReset(); if (location.hash.replace('#','') !== h) location.hash = h; render();
  setTimeout(()=>{ const el = k==='t' ? document.querySelector(`.tlabel[data-t="${id}"][data-l="${lid}"]`) : k==='n' ? document.querySelector(`.sticky[data-n="${id}"], .bi[data-k="n"][data-id="${id}"]`) : k==='g' ? document.querySelector(`.carton[data-g="${id}"]`) : document.querySelector(`.bi[data-id="${id}"]`);
    if (el?.matches('.atras')) return clipFront(mates(el), el), jumpTo(k, id, lid);
    const w = $('bwrap'); if (!el || !w) return; const r = el.getBoundingClientRect(), v = w.getBoundingClientRect();
    w.scrollTo({left:w.scrollLeft + r.left + r.width/2 - v.left - v.width/2, top:w.scrollTop + r.top + r.height/2 - v.top - v.height/2, behavior:matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'});
    el.classList.add('spot'); setTimeout(()=>el.classList.remove('spot'), 2200); }, 140);
}
$('desk').addEventListener('click', e=>{ const b = e.target.closest('[data-jump]'); if (b) jumpTo(b.dataset.jump, b.dataset.jid, b.dataset.jl); const w = e.target.closest('[data-qb]'); if (w) goBoardQ(w.dataset.qb); });

/* ---- buscar sin salir del corcho ni del mapa: lo encontrado queda prendido y el resto se apaga ---- */
const SQ = {on:false, q:'', cards:new Set(), rest:new Map(), hits:[], i:-1, key:'', also:[], back:null}; let KEEPQ = false;
const inPlace = () => (P.view==='free' || P.view==='map') && (!fview() || !!fileV()), qIn = () => !!$('q').value.trim() && inPlace(), placeKey = () => [BOARD, P.view, bscope()].join('|');
const elCard = el => S.cards.get(el.dataset.k==='c' ? el.dataset.id : S.notes.get(el.dataset.n || el.dataset.id)?.ref);
function centerOn(el){ const w = $('bwrap'), smooth = matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'; if (!w) return el.scrollIntoView({block:'center', behavior:smooth}); const r = el.getBoundingClientRect(), v = w.getBoundingClientRect(); w.scrollTo({left:w.scrollLeft + r.left + r.width/2 - v.left - v.width/2, top:w.scrollTop + r.top + r.height/2 - v.top - v.height/2, behavior:smooth}); }
function qFind(){
  const q = qIn() ? $('q').value.trim() : ''; if (!q){ if (SQ.on){ SQ.on = false; SQ.q = SQ.key = ''; SQ.back = null; } return; } const at = placeKey();
  if (!SQ.on || SQ.at!==at) SQ.i = 0; if (!SQ.on){ const w = $('bwrap'); SQ.back = {at, z:P.zoom, l:w?.scrollLeft, t:w?.scrollTop, m:$('lmap') && {x:MV.x, y:MV.y, z:MV.z, hand:MV.hand}}; } SQ.on = true; SQ.at = at; SQ.q = q;
  SQ.cards = new Set(search(q).map(c=>c.id)); SQ.rest = new Map(searchAll(q).map(f=>[f.k + ':' + f.id + (f.l ? ':' + f.l : ''), f])); SQ.far = searchFar(q);
}
/* ¿queda prendido? Una pila lo está si tiene adentro algo de lo buscado o filtrado */
function boardDim(){
  const fl = lxFiltered(), on = SQ.on; if (!$('board')) return; let deep = null; const inn = id => { if (!deep){ deep = new Set(); const ok = c => (!on || SQ.cards.has(c.id)) && (!fl || lxPass(c)); for (const c of S.cards.values()) if (!isArch(c) && ok(c)) for (const x of pathOf(stackOf(c))) deep.add(x); } return deep.has(id); };
  boardEls().forEach(el=>{ const k = selKey(el), c = elCard(el), o = k[0]==='n' ? S.notes.get(k.slice(2)) : null, sid = k[0]==='s' ? k.slice(2) : o?.ref && !c ? o.ref : ''; let y = true;
    if (on || fl) y = c ? (!on || SQ.cards.has(c.id)) && (!fl || lxPass(c)) : sid ? inn(sid) || (on && !fl && SQ.rest.has('s:' + sid)) : on && !fl && SQ.rest.has(k); el.classList.toggle('cfout', !y); });
}
/* «Todo junto» en el corcho: cada pila muestra colgando lo que tiene adentro; con un filtro, solo lo que pasa */
function boardFlat(){
  const b = $('board'); if (!b) return; b.querySelectorAll('.enpila').forEach(e=>e.remove()); if (!lxP().flat) return; const fl = lxFiltered();
  b.querySelectorAll('.bi .pile[data-pile]').forEach(p=>{
    const l = cardsDeep(p.dataset.pile).filter(c=>!fl || lxPass(c)), k = l.length > 9 ? 8 : l.length; if (!l.length) return;
    p.closest('.bi').insertAdjacentHTML('beforeend', `<div class="enpila">${l.slice(0, k).map(c=>`<button data-ep="${esc(c.id)}" style="--c:${by(PAPERS, c.paper).hex}">${esc(titleOf(c))}</button>`).join('')}${l.length > k ? `<button data-epm="${esc(p.dataset.pile)}">y ${nf(l.length - k)} más…</button>` : ''}</div>`);
  });
}
document.addEventListener('pointerdown', e=>{ if (e.target.closest?.('.enpila')) e.stopPropagation(); }, true);
document.addEventListener('click', e=>{ const b = e.target.closest?.('.enpila button'); if (!b) return; e.preventDefault(); e.stopPropagation(); if (b.dataset.epm) location.hash = b.dataset.epm; else open(b.dataset.ep, [...b.parentElement.querySelectorAll('[data-ep]')].map(x=>x.dataset.ep), true); }, true);
document.addEventListener('contextmenu', e=>{ const b = e.target.closest?.('.enpila [data-ep]'); if (!b) return; e.preventDefault(); e.stopPropagation(); cardMenu(e, b.dataset.ep, {el:b, dup:{icon:IC.dup, label:'Duplicar en el corcho', run:()=>dupCard(b.dataset.ep)}}); }, true);
/* ---------- Almanaque: los días en que se escribió, y el filtro por fecha ---------- */
const ALM_IC = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16v14H4zM4 10.500h16M8.500 3.500v4M15.500 3.500v4"/></svg>';
const dKey = t => { const d = new Date(t); return d.getFullYear()*1e4 + (d.getMonth() + 1)*100 + d.getDate(); }, dOf = k => new Date(Math.floor(k/1e4), Math.floor(k/100)%100 - 1, k%100);
const DTR = {k:'', a:0, b:0}; // el último rango pedido, ya pasado a milisegundos
function dtPass(c, dt){ if (DTR.k!==dt){ const [a, b = a] = dt.split('-').map(Number), e = dOf(b); DTR.k = dt; DTR.a = +dOf(a); DTR.b = +new Date(e.getFullYear(), e.getMonth(), e.getDate() + 1); } const {a, b} = DTR; return (c.created >= a && c.created < b) || (c.updated >= a && c.updated < b); }
const MESC = new Intl.DateTimeFormat('es-AR', {month:'short'}), MESL = new Intl.DateTimeFormat('es-AR', {month:'long'});
function dtName(dt){ const [a, b] = dt.split('-').map(Number), m = k => MESC.format(dOf(k)).replace('.', '') + (Math.floor(k/1e4)!==new Date().getFullYear() ? ' ' + Math.floor(k/1e4) : ''); if (!b) return a===dKey(Date.now()) ? 'Hoy' : `${a%100} ${m(a)}`; const mes = Math.floor(a/100)===Math.floor(b/100); return mes ? `${a%100}${b - a===1 ? ' y ' : ' al '}${b%100} ${m(a)}` : `${a%100} ${m(a)} al ${b%100} ${m(b)}`; }
/* mes = AAAAMM; cs = de qué fichas se cuentan los días; sel = lo elegido */
function almHTML(mes, cs, sel){
  const y = Math.floor(mes/100), m = mes%100 - 1, n = new Date(y, m + 1, 0).getDate(), off = (new Date(y, m, 1).getDay() + 6)%7, hoy = dKey(Date.now()), a = +new Date(y, m, 1), z = +new Date(y, m + 1, 1), N = new Array(n + 1).fill(0), [s1, s2 = s1] = (sel || '').split('-').map(Number);
  for (const c of cs){ const u = c.updated >= a && c.updated < z ? new Date(c.updated).getDate() : 0, k = c.created >= a && c.created < z ? new Date(c.created).getDate() : 0; if (u) N[u]++; if (k && k!==u) N[k]++; }
  let h = ''; for (let i = 0; i < off; i++) h += '<i></i>'; for (let d = 1; d <= n; d++){ const k = mes*100 + d; h += `<button data-dia="${k}"${N[d] ? '' : ' disabled'} class="${(N[d] ? 'e' : '') + (k===hoy ? ' h' : '') + (k > hoy ? ' f' : '') + (s1 && k >= s1 && k <= s2 ? ' s' : '')}" aria-label="${d} de ${MESL.format(new Date(y, m, d))}${N[d] ? ', ' + plur(N[d], 'ficha', 'fichas') : ''}"${N[d] ? ` title="${plur(N[d], 'ficha', 'fichas')}"` : ''}>${d}</button>`; }
  const nm = MESL.format(new Date(y, m, 1)); return `<div class="almh"><button data-mes="-1" aria-label="Mes anterior">‹</button><b>${nm[0].toUpperCase() + nm.slice(1)} ${y}</b><button data-mes="1" aria-label="Mes siguiente"${mes >= Math.floor(hoy/100) ? ' disabled' : ''}>›</button></div><div class="almd">${['L','M','M','J','V','S','D'].map(x=>`<s aria-hidden="true">${x}</s>`).join('')}${h}</div>`;
}
const mesMas = (mes, k) => { const d = new Date(Math.floor(mes/100), mes%100 - 1 + k, 1); return d.getFullYear()*100 + d.getMonth() + 1; };
/* el almanaque como filtro: un día, o dos para tomar todo lo que hay en el medio */
function almPop(btn, cs, go){
  if ($('almp')) return $('almp').remove(); const d = document.createElement('div'), hoy = dKey(Date.now()); let sel = lxP().dt || '', mes = Math.floor((+sel.split('-').at(-1) || hoy)/100); d.id = 'almp'; d.className = 'alm'; d.setAttribute('role', 'dialog'); d.setAttribute('aria-label', 'Filtrar por fecha'); const r = btn.getBoundingClientRect(); document.body.append(d);
  const paint = () => { d.innerHTML = almHTML(mes, cs, sel) + `<div class="almf"><button data-r="d">Hoy</button><button data-r="s">Esta semana</button><button data-r="m">Este mes</button>${sel ? '<button data-r="x">Quitar</button>' : ''}</div>`; }; paint();
  d.style.left = Math.max(8, Math.min(innerWidth - d.offsetWidth - 8, r.left)) + 'px'; d.style.top = Math.max(8, Math.min(innerHeight - d.offsetHeight - 8, r.bottom + 12)) + 'px';
  const set = v => { sel = v; go(v || null); paint(); }, shut = () => { d.remove(); removeEventListener('pointerdown', out, true); removeEventListener('keydown', esc_, true); removeEventListener('hashchange', shut); }, out = e => { if (!d.contains(e.target)){ if (e.target.closest?.('[data-f="dt"]')){ e.target.closest('[data-f="dt"]').addEventListener('click', ev=>{ ev.stopPropagation(); }, {once:true, capture:true}); } shut(); } }, esc_ = e => { if (e.key==='Escape'){ e.preventDefault(); e.stopPropagation(); shut(); document.querySelector('[data-f="dt"]')?.focus(); } };
  addEventListener('pointerdown', out, true); addEventListener('keydown', esc_, true); addEventListener('hashchange', shut);
  d.onclick = e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.mes){ mes = mesMas(mes, +b.dataset.mes); paint(); d.querySelector(`[data-mes="${b.dataset.mes}"]:not(:disabled)`)?.focus(); return; }
    if (b.dataset.dia){ const k = b.dataset.dia; set(sel && !sel.includes('-') && sel!==k ? [sel, k].sort().join('-') : sel===k ? '' : k); d.querySelector(`[data-dia="${k}"]`)?.focus(); return; }
    const t = new Date(), q = b.dataset.r, lu = new Date(t.getFullYear(), t.getMonth(), t.getDate() - (t.getDay() + 6)%7); mes = Math.floor(hoy/100); const from = q==='s' ? dKey(lu) : q==='m' ? mes*100 + 1 : hoy; set(q==='x' ? '' : from===hoy ? String(hoy) : from + '-' + hoy); };
  d.querySelector('.s, .h:not(:disabled), .e')?.focus({preventScroll:true});
}
/* un día del almanaque del inicio: sus fichas, en la vista que se quiera */
function almDay(k, el){
  const cs = [...S.cards.values()].filter(c=>dtPass(c, k)), fs = new Map(); let n = 0; for (const c of cs){ const f = c.file || archOf(stackOf(c)); if (f) fs.set(f, (fs.get(f) || 0) + 1); else n++; }
  const go = (v, h = '') => { lxReset(); lxSet({dt:k}); HERE = null; P.view = v; savePrefs(); setSheet(h || INBOX, null); location.hash = h; };
  ctxOpen(lxAt(el), [{hd:`${dtName(k)} · ${plur(cs.length, 'ficha', 'fichas')}`}, ...(n ? [['list','vList','En el índice'], ['grid','vGrid','En las tarjetas'], ['free','vFree','En el corcho'], ['map','vMap','En el mapa']].map(([v, b, l])=>({icon:vIco(b), label:l, key:v==='map' ? String(cs.length) : String(n), run:()=>go(v)})) : []), ...(fs.size ? ['-', ...[...fs].map(([f, x])=>({icon:IC.file, label:`Fichero «${fileName(f)}»`, key:String(x), run:()=>{ lxReset(); lxSet({dt:k}); openBox(f); }}))] : [])]);
}
function qHits(){
  const out = [], add = (key, el, x, y) => out.push({key, el, x, y}), fl = lxFiltered();
  if ($('board')){ const seen = e => [parseFloat(e.style.left) || e.offsetLeft, parseFloat(e.style.top) || e.offsetTop]; boardEls().forEach(el=>{ if (el.classList.contains('cfout')) return; const k = selKey(el), c = elCard(el), s = k[0]==='s' ? k.slice(2) : k[0]==='n' && !c ? S.notes.get(k.slice(2))?.ref : ''; if (!c && s && !SQ.rest.has('s:' + s)) return; add(k, el, ...seen(el)); });
    if (!fl) document.querySelectorAll('#board .tlabel[data-t]').forEach(el=>{ const k = `t:${el.dataset.t}:${el.dataset.l}`; if (SQ.rest.has(k)) add(k, el, el.offsetLeft, el.offsetTop); });
    out.sort((a, b)=>Math.round(a.y/120) - Math.round(b.y/120) || a.x - b.x); }
  else if ($('lmap')){ MG.nodes.forEach(c=>{ if (SQ.cards.has(c.id) && mapPass(c)){ const p = mpos(c.id); add('c:' + c.id, MV.el.get(c.id), p[0], p[1]); } }); out.sort((a, b)=>a.y - b.y || a.x - b.x); MG.loose.forEach(c=>{ if (SQ.cards.has(c.id) && mapPass(c)) add('c:' + c.id, null, 0, 0); }); }
  return out;
}
/* cuenta lo de acá, y junta por lugar lo que está en otro lado */
function qPaint(){
  const kn = $('qn'), al = $('qalso'); document.querySelectorAll('.qcur').forEach(e=>e.classList.remove('qcur')); kn.hidden = !SQ.on; if (!SQ.on){ al.hidden = true; document.body.classList.remove('buscando'); return; } document.body.classList.add('buscando');
  const h = SQ.hits = qHits(), was = h.findIndex(x=>x.key===SQ.key); SQ.i = was >= 0 ? was : Math.min(Math.max(0, SQ.i), Math.max(0, h.length - 1)); const cur_ = h[SQ.i]; kn.querySelector('b').textContent = h.length ? `${SQ.i + 1}/${h.length}` : '0'; kn.querySelectorAll('[data-s]').forEach(b=>b.disabled = h.length < 2);
  const el = cur_ && (cur_.el || document.querySelector(`#mpanel .mloose[data-id="${CSS.escape(cur_.key.slice(2))}"]`)); el?.classList.add('qcur');
  const here = new Set(), m = new Map(), bs = bscope(), put1 = (sc, k) => { const o = m.get(sc) || {n:0, c:0}; o.n++; if (k==='c') o.c++; m.set(sc, o); };
  if ($('board')) boardEls().forEach(e=>{ const c = elCard(e); here.add(c ? 'c:' + c.id : selKey(e)); }); else MV.cs.forEach(c=>here.add('c:' + c.id));
  if ($('board')) document.querySelectorAll('#board .tlabel[data-t]').forEach(e=>here.add(`t:${e.dataset.t}:${e.dataset.l}`));
  SQ.cards.forEach(id=>{ if (!here.has('c:' + id)) put1(homeCard(S.cards.get(id)), 'c'); }); const pads = [...SQ.rest.values()].filter(f=>f.k==='p'), far = SQ.far || []; SQ.rest.forEach((f, k)=>{ if (here.has(k) || f.k==='p') return; const o = mapOf(f.k).get(f.id), sc = f.k==='f' ? f.id : f.k==='s' ? homePile(o) : f.k==='t' ? endHome(o.a) : o.scope || INBOX; if (sc && !(sc===bs && $('board'))) put1(sc, f.k); });
  const l = [...m].sort((a, b)=>b[1].n - a[1].n), L = innerWidth < 700 ? 2 : 4, sig = placeKey() + SQ.q + JSON.stringify(l.map(([s, o])=>[s, o.n])) + h.length + '|' + pads.map(f=>f.id) + '|' + far; al.hidden = !l.length && !!h.length && !pads.length && !far.length;
  if (al.dataset.sig!==sig){ al.dataset.sig = sig; al.innerHTML = (l.length ? `${h.length ? 'También en' : 'Está en'}: ` + l.slice(0, L).map(([s, o])=>`<button data-sc="${esc(s)}" data-k="${o.c ? 'c' : 'n'}">${esc(s===INBOX ? 'Tablero' : stackName(s) + (rolledIn(s) ? ` (enrollada en ${fileName(rolledIn(s))})` : ''))}</button> ${nf(o.n)}`).join(' · ') + (l.length > L ? ` · y ${l.length - L} más` : '') : h.length ? '' : pads.length || far.length ? `Acá no hay nada con «${esc(SQ.q)}»` : `Nada con «${esc(SQ.q)}»`)
    + (pads.length ? `<div><button data-pg="${esc(pads[0].id)}">Anotador</button> ${pads.length}</div>` : '') + (far.length ? `<div>Otros tableros: ${far.slice(0, L).map(([b, n])=>`<button data-qb="${esc(b)}">${esc(boardName(b))}</button> ${nf(n)}`).join(' · ')}${far.length > L ? ` · y ${far.length - L} más` : ''}</div>` : ''); }
  const bar = document.querySelector('.bar')?.getBoundingClientRect(), bx = document.querySelector('.search').getBoundingClientRect(); if (bar){ al.style.top = Math.max(0, (innerWidth < 700 ? bar.bottom : bx.bottom) + 6) + 'px'; al.style.right = innerWidth < 700 ? '10px' : Math.max(10, Math.min(innerWidth - bx.right, innerWidth - 420)) + 'px'; }
}
function qSee(){ const h = SQ.hits[SQ.i]; if (!h) return; if ($('board')){ if (h.el?.matches('.atras')) clipFront(mates(h.el), h.el); if (h.el) centerOn(h.el); } else if (h.el){ MV.hand = true; mapGlide(); mapSee(h.key.slice(2), true); } else { const e = document.querySelector('#mpanel .mloose.qcur'); if (!e && MV.tab!=='s'){ MV.tab = 's'; mapPanel(); qPaint(); } document.querySelector('#mpanel .mloose.qcur')?.scrollIntoView({block:'nearest'}); } }
function qStep(d){ const n = SQ.hits.length; if (!n) return; SQ.i = (SQ.i + d + n) % n; SQ.key = SQ.hits[SQ.i].key; qPaint(); qSee(); }
/* al escribir no se dibuja de nuevo la vista: solo se prende y se apaga */
let qT = 0;
function qLive(){ clearTimeout(qT); if (!qIn()) return qClear(); const first = !SQ.on; qT = setTimeout(()=>{ if (!qIn()) return; SQ.key = ''; SQ.i = 0; qFind(); if ($('lmap')){ mapPanel(true); mapDim(); } else boardDim(); qPaint(); qSee(); }, S.cards.size > 800 && !first ? 90 : 0); }
function qClear(){
  clearTimeout(qT); const b = SQ.on && SQ.back?.at===placeKey() ? SQ.back : null, was = SQ.on; $('q').value = ''; if (!was || !inPlace()){ render(); return; } qFind();
  if (b && $('board')){ if (P.zoom!==b.z){ P.zoom = b.z; savePrefs(); sizeBoard(); requestAnimationFrame(()=>{ drawThreads(); drawMini(); }); } $('bwrap').scrollTo({left:b.l, top:b.t, behavior:'instant'}); } else if (b?.m){ Object.assign(MV, b.m); mapGlide(); mapView(); }
  if ($('lmap')){ mapPanel(true); mapDim(); } else boardDim(); qPaint();
}
/* va a otro lugar sin perder lo buscado */
function goScope(sc, k){ const b = homeOf(sc), h = b===INBOX ? '' : b; if (DOCK) lxUndock(); if (k!=='c' && P.view==='map') P.view = 'free'; setSheet(b, S.sheets.has(sc) ? sc : null); if (P.view==='map' && S.sheets.has(sc)) P.view = 'free'; savePrefs(); SQ.key = ''; if (location.hash.replace('#','')!==h){ KEEPQ = !!$('q').value; location.hash = h; } else render(); setTimeout(qSee, 160); }

/* ---------- Volver ----------
   Cada lugar visitado (vista, tablero, pila o fichero, corcho) queda con su zoom, posición, ficha y filtros. Es por sesión.
   Va a la par del historial del navegador, así sirven también el botón del mouse, el del celular y Alt+←. */
const NAV = {s:[], n:0, id:Math.random().toString(36).slice(2), key:null, pre:null, going:false, skip:false};
const navHash = () => decodeURIComponent(location.hash.slice(1)), navSheet = () => P.sheet?.[BOARD + '|' + (navHash() || INBOX)] || '';
const navKey = () => [P.view, BOARD, navHash(), P.view==='free' ? navSheet() : ''].join('|');
function navSnap(){
  const w = $('bwrap'), l = $('lxS'), p = lxP(), [v, b, h, sh] = NAV.key.split('|'); // el lugar dibujado: la dirección ya puede ser otra
  return {key:NAV.key, v, b, h, sh, z:P.zoom, l:w?.scrollLeft, t:w ? w.scrollTop : l ? l.scrollTop : scrollY, f:{cf:CF, tg:p.tg, mk:p.mk, sv:p.sv, nc:p.nc, dt:p.dt}, q:$('q').value, sel:l ? LX.sel : null, here:HERE,
    m:$('lmap') ? {x:MV.x, y:MV.y, z:MV.z, hand:MV.hand, sel:MV.sel} : null, ed:cur && !DOCK && S.cards.has(cur.id) ? cur.id : null, ls:cur && !DOCK ? list : null};
}
/* antes de cada toque o tecla: lo que haga después ya puede haber cambiado los filtros o la ficha */
function navPre(e){ if (NAV.key!==null && !(e.type==='keydown' && /INPUT|TEXTAREA/.test(e.target.tagName) && !e.ctrlKey && !e.altKey && e.key!=='Enter')) NAV.pre = navSnap(); }
addEventListener('pointerdown', navPre, true); addEventListener('keydown', navPre, true);
const navOk = s => s && boards().some(b=>b.id===s.b) && (!s.h || S.stacks.has(s.h) || S.files.has(s.h) || ['ficheros','papelera','etiquetas','inicio'].includes(s.h)) && (!s.sh || s.v!=='free' || S.sheets.has(s.sh));
const navTo = () => { for (let i = NAV.n - 1; i >= 0; i--) if (navOk(NAV.s[i])) return i; return -1; };
/* al empezar cada dibujo: ¿cambió el lugar? */
function navStep(){
  const k = navKey(); if (k===NAV.key) return; const was = NAV.key;
  if (was!==null) placeKeep();
  if (was!==null && !NAV.going){
    const s = NAV.pre?.key===was ? NAV.pre : navSnap();
    NAV.s.length = NAV.n; NAV.s[NAV.n++] = s; if (NAV.s.length > 60 && NAV.s[NAV.n - 61]) NAV.s[NAV.n - 61] = null;
    try{ if (history.state) history.pushState({id:NAV.id, n:NAV.n}, ''); else history.replaceState({id:NAV.id, n:NAV.n}, ''); }catch(_){}
  } else if (was===null) try{ history.replaceState({id:NAV.id, n:NAV.n}, ''); }catch(_){}
  NAV.key = k; NAV.pre = null;
}
function navName(s){
  const V = {grid:'Tablero', list:'Índice', free:'Corcho', map:'Mapa'}[s.v], at = s.h==='ficheros' ? 'Ficheros' : s.h==='papelera' ? 'Papelera' : s.h==='etiquetas' ? 'Etiquetas' : s.h==='inicio' ? 'Inicio' : s.h ? S.files.get(s.h)?.name || S.stacks.get(s.h)?.name : '';
  if (s.b!==BOARD) return boardName(s.b); if (s.h!==navHash() && at) return at; if (s.v===P.view && s.sh!==navSheet()) return s.sh ? S.sheets.get(s.sh)?.name || V : at || 'Principal'; return V;
}
function navPaint(){ const b = $('volver'), i = navTo(); b.hidden = i < 0; if (i < 0) return; b.classList.toggle('corto', innerWidth < 1500 && $('mid').matches('.pv')); const n = navName(NAV.s[i]); if (b.dataset.n===n) return; b.dataset.n = n; b.lastElementChild.textContent = n; b.setAttribute('aria-label', `Volver a ${n}`); b.title = `Volver a ${n} (Alt+←)`; }
function goBack(){
  const i = navTo(); if (i < 0) return false; let st; try{ st = history.state; }catch(_){}
  if (st?.id===NAV.id && st.n===NAV.n && !st.ed && i===NAV.n - 1) history.back(); else navMove(i); return true;
}
function navMove(i){
  const s = NAV.s[i]; if (!navOk(s)) return; NAV.s[NAV.n] = navSnap(); NAV.n = i;
  if (cur && !DOCK) close(); if (DOCK) lxUndock(); ctxClose(); SEL.clear(); GS.clear(); if (typeof traceOff==='function') traceOff();
  if (s.b!==BOARD){ BOARD = P.board = s.b; UNDO.length = REDO.length = 0; }
  NAV.going = true; if (navHash()!==s.h){ NAV.skip = true; try{ history.pushState({id:NAV.id, n:i}, '', '#' + encodeURIComponent(s.h)); NAV.skip = false; }catch(_){ location.hash = s.h; } }
  P.view = s.v; P.zoom = s.z; const base = baseScope(); setSheet(base, s.sh || null); CF = s.f.cf || ''; lxSet({cf:CF, tg:s.f.tg || null, mk:s.f.mk || null, sv:!!s.f.sv, nc:!!s.f.nc, dt:s.f.dt || null}); LX.extra = null; $('q').value = s.q || ''; HERE = s.here;
  if (s.v==='free' && s.l!=null) PAN[bscope()] = {l:s.l, t:s.t};
  if (s.m){ Object.assign(MV, s.m, {focus:null, path:null, key:BOARD + '|' + location.hash + '|' + innerWidth + 'x' + innerHeight}); if (MV.sel && !S.cards.has(MV.sel)) MV.sel = null; }
  render.vk = location.hash + '|' + P.view + '|' + bscope(); LX.want = null; render(); NAV.going = false;
  if (s.v==='list' && $('lxS') && !s.h.match(/^(ficheros|papelera|etiquetas)$/)){ if (s.sel && LX.at.has(s.sel)){ lxPick(s.sel); } $('lxS').scrollTop = s.t; lxPaint(); lxDock1(); } else if (!$('bwrap') && !$('lmap')) scrollTo(0, s.t || 0);
  if (s.ed && S.cards.has(s.ed)) open(s.ed, s.ls, true);
}
addEventListener('popstate', e=>{
  const st = e.state; if (NAV.skip && !st){ return; } if (!st || st.id!==NAV.id){ if (st){ NAV.s = []; NAV.n = 0; NAV.key = null; try{ history.replaceState({id:NAV.id, n:0}, ''); }catch(_){} } return; }
  if (st.n===NAV.n){ if (st.ed) return; if (edOn() && !DOCK) close(); else if (st.n) history.back(); return; } // la entrada de una ficha que ya se cerró
  if (!navOk(NAV.s[st.n])){ if (st.n > 0 && st.n < NAV.n) history.back(); return; }
  if (navHash()!==NAV.key.split('|')[2]) NAV.skip = true; navMove(st.n);
});
/* en el celular, «atrás» cierra la ficha abierta */
function navEd(){ if (DOCK) return; try{ const st = history.state; if (st?.id===NAV.id && !(st.ed && st.n===NAV.n)) history.pushState({id:NAV.id, n:NAV.n, ed:1}, ''); }catch(_){} }
$('volver').onclick = goBack;

/* ---------- Está en ---------- */
const DO = {k:'', l:[], t:0};
const LINK_IC = '<svg viewBox="0 0 24 24"><path d="M10 14a4 4 0 0 0 6 .4l3-3a4 4 0 0 0-5.700-5.700l-1.500 1.500M14 10a4 4 0 0 0-6-.4l-3 3a4 4 0 0 0 5.700 5.700l1.500-1.500"/></svg>';
/* las que se nombran con [[ ]] y las unidas en el dorso, en los dos sentidos */
function linksOf(c){ if (DO.rv?.id!==c.id || DO.rv.nm!==titleOf(c)){ const l = []; for (const o of S.cards.values()) if (o.id!==c.id && (o.links?.includes(c.id) || (o.text.includes('[[') && citesOf(o).includes(c.id)))) l.push(o.id); DO.rv = {id:c.id, nm:titleOf(c), l}; } // quién la nombra no cambia mientras se escribe en ella
  const t = new Set([...citesOf(c), ...(c.links || []), ...DO.rv.l]); t.delete(c.id); return [...t].map(id=>S.cards.get(id)).filter(Boolean).sort((a, b)=>LXC.compare(titleOf(a), titleOf(b))); }
function whereOf(c, links){
  const l = [], ck = $('vFree').innerHTML, id = c.id, home = homeCard(c), f = isArch(c) ? c.file : archOf(stackOf(c)), nm = sc => sc===INBOX ? 'Principal' : rolledIn(sc) ? `${stackName(sc)}, en ${fileName(rolledIn(sc))}` : stackName(sc), leave = fn => () => { if (cur && !DOCK) close(); fn(); };
  l.push({i:ck, n:nm(home), t:`Corcho «${nm(home)}»`, go:leave(()=>jumpTo('c', id))});
  const seen = new Set([home]); S.notes.forEach(n=>{ const sc = n.scope || INBOX; if (n.ref!==id || seen.has(sc) || (sc!==INBOX && !S.sheets.has(sc) && !S.stacks.has(sc) && !S.files.has(sc))) return; seen.add(sc); l.push({i:ck, n:nm(sc), t:`Duplicado en el corcho «${nm(sc)}»`, go:leave(()=>jumpTo('n', n.id))}); });
  if (!isArch(c) && stackOf(c)!==INBOX) l.push({i:IC.pile || IC.many, n:nm(stackOf(c)), t:`Pila «${nm(stackOf(c))}»`, go:leave(()=>goGrid('c', id))});
  if (f && S.files.has(f)) l.push({i:IC.file, n:fileName(f), t:`Fichero «${fileName(f)}»`, go:leave(()=>isArch(c) ? goGrid('c', id) : (P.view = 'grid', savePrefs(), location.hash = f))});
  S.notes.forEach(n=>{ if (n.ring && tagPass(c, tagKey(n.ring)) && !f) l.push({i:IC.ring, n:n.ring.t.join(' '), t:`Argolla ${n.ring.t.join(' ')}`, go:leave(()=>jumpTo('n', n.id))}); });
  if (links?.length) l.push({i:LINK_IC, n:links.length===1 ? '1 vínculo' : links.length + ' vínculos', t:'Fichas vinculadas', menu:true, go:at=>ctxOpen(at, [...links.slice(0, 40).map(o=>({icon:LINK_IC, label:titleOf(o), run:()=>{ if (cur && !DOCK) commit(); open(o.id); }})), '-', {icon:MAP_IC, label:'Ver en el mapa', run:leave(()=>setMap(id))}])});
  return l;
}
function wherePaint(links, fit){ // medir obliga a acomodar toda la página: se hace recién cuando ya se dibujó (fit)
  const d = $('donde'), c = cur && S.cards.get(cur.id); if (!c || $('ed').hidden){ d.innerHTML = ''; DO.k = ''; return; }
  const l = whereOf(c, links), k = JSON.stringify([c.id, fit ? d.clientWidth : DO.w, l.map(x=>x.t + x.n), !!fit]); if (k===DO.k) return; DO.k = k; DO.l = l; if (fit) DO.w = d.clientWidth;
  d.innerHTML = '<span>Está en</span>' + l.map((x, i)=>`<button data-w="${i}" title="${esc(x.t)}" aria-label="${esc(x.t + (x.menu ? ': ' + x.n : ''))}">${x.i}<b>${esc(x.n)}</b></button>`).join('') + '<button data-w="m" class="dm" hidden></button>';
  const bs = [...d.querySelectorAll('button:not(.dm)')], m = d.lastElementChild; let n = 0; // si no entran, el último junta lo que sobra
  DO.n = 0; if (!fit) return; while (d.scrollWidth > d.clientWidth + 1 && n < bs.length - 1){ bs[bs.length - 1 - n].hidden = true; n++; m.hidden = false; m.innerHTML = `<b>+${n}</b>`; m.setAttribute('aria-label', `${n} lugares más`); } DO.n = n;
}
function whereSoon(){ const id = cur?.id; if (!$('donde').dataset.id || $('donde').dataset.id!==id){ $('donde').dataset.id = id || ''; wherePaint(DO.ln?.id===id ? DO.ln.l : null); } clearTimeout(DO.t); DO.t = setTimeout(()=>{ const c = cur && S.cards.get(cur.id); if (!c) return wherePaint(); DO.ln = {id:c.id, l:linksOf(c)}; wherePaint(DO.ln.l, true); }, 140); }
$('donde').onclick = e => {
  const b = e.target.closest('button'); if (!b) return; const r = b.getBoundingClientRect(), at = {clientX:r.left, clientY:r.bottom + 6};
  if (b.dataset.w!=='m') return DO.l[+b.dataset.w].go(at); const p = DO.l.slice(DO.l.length - DO.n);
  ctxOpen(at, p.map(x=>({icon:x.i, label:x.t + (x.menu ? ': ' + x.n : ''), run:()=>x.go(at)})));
};

/* ---------- La ficha que continúa ---------- */
let OVER = null;
const nextOf = c => c && [...S.cards.values()].find(o=>o.from===c.id);
const cutAt = (s, n) => { if (s.length <= n) return s; const p = s.slice(0, n), i = Math.max(p.lastIndexOf(' '), p.lastIndexOf('\n')); return i > n*.6 ? p.slice(0, i) : p; };
function paintCont(){ const b = $('contBtn'); if (!b) return; const nx = nextOf(cur), ov = OVER?.id===cur?.id; b.hidden = !cur || !(isDevil(cur.text) || ov || nx); if (b.hidden) return;
  b.firstElementChild.textContent = ov ? `Seguir en otra ficha (quedan ${nf(OVER.txt.length)} caracteres)` : nx ? 'Ir a la ficha que sigue' : 'Seguir en otra ficha'; }
function continueCard(){
  const c = cur; if (!c) return; const nx = nextOf(c), ov = OVER?.id===c.id ? OVER.txt : '';
  if (nx && !ov){ commit(); open(nx.id, [c.id, nx.id]); return; }
  commit(); const t0 = split(c.text)[0], m = t0.match(/^(.*?)\s*\((\d+)\)$/), title = ((m ? m[1] : t0).slice(0, 72) || `Sigue de la ${c.code || 'anterior'}`) + ` (${m ? +m[2]+1 : 2})`;
  const txt = cutAt(ov, MAX - title.length), rest = ov.slice(txt.length).trimStart(), now = Date.now();
  const n = {id:newId('c'), code:nextCode(), from:c.id, links:[c.id], text:join(title, txt), stack:c.stack, ...(c.file ? {file:c.file} : {}), font:c.font, paper:c.paper, ink:c.ink, rule:c.rule, ord:ordKey(c)+.5, ...(Number.isFinite(c.bx) ? {bx:c.bx+262, by:c.by, ...(c.cg ? {cg:c.cg} : {})} : {}), zt:now, created:now, updated:now};
  put('c', n); put('t', {id:newId('t'), a:c.id, b:n.id, color:by(THREADS, P.thread).id, arrow:1, updated:now});
  const pl = $('board') && onSheet() && [...S.notes.values()].find(x=>x.ref===c.id && x.scope===bscope());
  if (pl){ const id = placeCard(n.id, pl.bx + 262, pl.by, pl.cg); put('t', {id:newId('t'), a:pl.id, b:id, color:by(THREADS, P.thread).id, arrow:1, updated:now}); }
  OVER = rest ? {id:n.id, txt:rest} : null; sfx('paper'); open(n.id, [c.id, n.id]);
}
$('contBtn').onclick = continueCard;
$('ta').addEventListener('paste', e=>{ const ta = $('ta'), p = (e.clipboardData?.getData('text/plain')||'').replace(/\r\n?/g,'\n'); if (!p || !cur) return;
  const room = MAX - $('ti').value.length - (ta.value.length - (ta.selectionEnd - ta.selectionStart)); if (p.length <= room) return;
  e.preventDefault(); const put_ = room > 0 ? cutAt(p, room) : '', rest = p.slice(put_.length).trimStart(); if (put_) document.execCommand('insertText', false, put_); OVER = {id:cur.id, txt:rest}; paintCont(); toast('No entró todo. Lo que falta te espera en “Seguir en otra ficha”'); });

/* ---------- Direcciones web donde se escribe ---------- */
/* en un campo de texto un toque pone el cursor; si cae sobre una dirección aparece un cartelito para abrirla */
function urlTip(x, y, href){
  $('urlTip')?.remove(); const a = document.createElement('a'); a.id = 'urlTip'; a.href = href; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.textContent = 'Abrir ' + new URL(href).hostname.replace(/^www\./, ''); a.onclick = ()=>setTimeout(()=>a.remove(), 0);
  document.body.appendChild(a); const w = a.offsetWidth, h = a.offsetHeight; a.style.left = Math.max(8, Math.min(innerWidth-w-8, x-w/2)) + 'px'; a.style.top = (y-h-20 > 8 ? y-h-20 : y+22) + 'px';
}
document.addEventListener('click', e=>{
  const t = e.target; if (!['ta','ti','padTa'].includes(t.id) || t.selectionStart!==t.selectionEnd) return;
  const i = t.selectionStart, u = urlsIn(t.value).find(u=>i >= u.s && i <= u.e); if (!u) return; if (e.ctrlKey || e.metaKey) goUrl(u.href); else urlTip(e.clientX, e.clientY, u.href);
});
for (const k of ['pointerdown','keydown','input','wheel','scroll']) document.addEventListener(k, e=>{ if (e.target.id!=='urlTip') $('urlTip')?.remove(); }, {capture:true, passive:true});

/* ---------- Vista previa de vínculos ---------- */
let pkT = 0;
function peekHide(){ clearTimeout(pkT); const p = $('peek'); if (p) p.hidden = true; }
function peekShow(c, r){ const p = $('peek'); p.innerHTML = cardHTML({...c, pinned:false}).replace(' draggable="true"','').replace('tabindex="0"','tabindex="-1"'); p.hidden = false; fit(p.querySelector('.face'), 1.8);
  const w = p.offsetWidth, h = p.offsetHeight; p.style.left = Math.max(8, Math.min(innerWidth-w-8, r.left + r.width/2 - w/2)) + 'px'; p.style.top = (r.top - h - 12 > 8 ? r.top - h - 12 : r.bottom + 12) + 'px'; }
document.addEventListener('pointerover', e=>{ if (e.pointerType!=='mouse') return; const w = e.target.closest?.('.wl:not(.broken)'), g = w ? null : e.target.closest?.('#back [data-go], #desk .card.ico'); if (!w && !g){ if (e.target.id!=='ta') peekHide(); return; }
  if ($('board')?.classList.contains('far')) return; const c = w ? resolveLink(w.textContent) : S.cards.get(g.dataset.go || g.dataset.id); if (!c || dragId || (g && MARK)) return; clearTimeout(pkT); pkT = setTimeout(()=>{ if (!BD && (w||g).isConnected) peekShow(c, (g?.querySelector('.ip') || w || g).getBoundingClientRect()); }, g?.matches('.ico') ? 550 : 280); });
let pkQ = '';
$('ta').addEventListener('pointermove', e=>{ if (e.pointerType!=='mouse' || !document.caretPositionFromPoint) return; const p = document.caretPositionFromPoint(e.clientX, e.clientY), v = $('ta').value; let q = '';
  if (p && (p.offsetNode===$('ta') || p.offsetNode?.nodeType===3)) for (const m of v.matchAll(WL_RE)) if (p.offset > m.index && p.offset < m.index + m[0].length){ q = m[1]; break; }
  if (q===pkQ) return; pkQ = q; peekHide(); const c = q && resolveLink(q); if (c && c.id!==cur?.id) pkT = setTimeout(()=>peekShow(c, {left:e.clientX-10, width:20, top:e.clientY-16, bottom:e.clientY+16}), 280); });
$('ta').addEventListener('pointerleave', ()=>{ pkQ = ''; peekHide(); });
for (const t of ['pointerdown','wheel','keydown']) document.addEventListener(t, peekHide, {capture:true, passive:true});

/* ---------- Tamaño de las fichas en la vista de tarjetas ---------- */
const TAMN = ['Íconos', 'Chicas', 'Medianas', 'Grandes'], tamOn = () => !$('tams').hidden && $('ed').hidden;
let tamT = 0;
function tamPaint(){
  const b = $('tams'), on = !!document.querySelector('#desk > .grid:is(.tam0,.tam1,.tam2,.tam3) > :is(.card,.pile)'), ix = !on && !!$('lx'); b.hidden = !on && !ix; b.classList.toggle('ix', ix); document.body.classList.toggle('contams', on); if (!on) b.classList.remove('abre');
  const t = tam(); $('tamMk').setAttribute('aria-pressed', !!MARK); b.querySelectorAll('[data-tam]').forEach((x,i)=>{ x.setAttribute('aria-pressed', i===t); if (b.classList.contains('abre') || innerWidth > 640) x.removeAttribute('aria-expanded'); else if (i===t) x.setAttribute('aria-expanded', 'false'); });
}
/* lo que se estaba mirando queda en su lugar: lo que está bajo el mouse o entre los dedos, la ficha con el foco, o la primera entera */
function setTam(n, x, y){
  n = Math.max(0, Math.min(3, n)); if (n===tam()) return false; peekHide(); ctxClose();
  const sel = '#desk .grid > :is(.card[data-id],.pile[data-pile])', all = [...document.querySelectorAll(sel)], top = document.querySelector('.bar')?.getBoundingClientRect().bottom || 0, seen = e => { const r = e.getBoundingClientRect(); return r.height && r.bottom > top + 20 && r.top < innerHeight - 60; };
  const pt = x == null ? null : document.elementFromPoint(x, y)?.closest(sel), foc = document.activeElement?.closest?.(sel), a = pt || (foc && seen(foc) ? foc : all.find(e=>e.offsetHeight && e.getBoundingClientRect().top >= top - 6)) || all.at(-1);
  const at = e => { const r = e.getBoundingClientRect(); return pt ? r.top + r.height/2 : r.top; }, was = a && at(a), id = a?.dataset.id, pi = a?.dataset.pile;
  P.tam = n; savePrefs(); render();
  const now = a && document.querySelector(`#desk .grid > ${id ? `.card[data-id="${CSS.escape(id)}"]` : `.pile[data-pile="${CSS.escape(pi)}"]`}`);
  if (now){ if (foc===a) now.focus({preventScroll:true}); scrollBy(0, at(now) - was); }
  return true;
}
/* el nombre del tamaño se muestra un momento al cambiarlo sin tocar la bandeja */
function tamStep(d, x, y){ if (!setTam(tam() + d, x, y)) return; const b = $('tams'); b.classList.add('dice'); clearTimeout(tamT); tamT = setTimeout(()=>b.classList.remove('dice'), 1100); }
$('tams').addEventListener('click', e=>{
  const b = e.target.closest('button'), t = $('tams'); if (!b) return; if (innerWidth <= 640 && !t.matches('.abre,.ix')){ t.classList.add('abre'); tamPaint(); return; }
  if (b.id==='tamFull'){ t.classList.remove('abre'); tamPaint(); setFocusMode(!document.body.classList.contains('focusmode')); return; }
  if (b.id==='tamMk'){ t.classList.remove('abre'); marksOpen(); tamPaint(); return; }
  t.classList.remove('abre'); setTam(+b.dataset.tam); tamPaint(); t.querySelector('[aria-pressed=true]').focus({preventScroll:true});
});
document.addEventListener('click', e=>{ const t = $('tams'); if (!t.classList.contains('abre') || t.contains(e.target)) return; e.preventDefault(); e.stopPropagation(); t.classList.remove('abre'); tamPaint(); }, true); // tocar afuera solo la cierra
let tamW = 0, tamA = 0;
document.addEventListener('wheel', e=>{
  if (!(e.ctrlKey || e.metaKey) || !tamOn() || e.target.closest?.('.lightbox, #ctx, #marks, #bring, #pad, .status, .bar')) return; e.preventDefault(); // un paso por vez, también con el panel táctil
  const n = Date.now(); if (n - tamA > 400) tamW = 0; if (n - tamA < 0) return; tamA = n; tamW += e.deltaY; if (Math.abs(tamW) < 24) return; const d = tamW < 0 ? 1 : -1; tamW = 0; tamA = n + 170; tamStep(d, e.clientX, e.clientY);
}, {passive:false});

/* ---------- Imprimir y exportar ---------- */
const saveFile = (name, blob) => DC.saveFile(name, blob);
const dataURL = async url => { const b = await (await fetch(url)).blob(); return new Promise((ok, no)=>{ const r = new FileReader(); r.onload = ()=>ok(r.result); r.onerror = no; r.readAsDataURL(b); }); };
async function shotLib(){ while (STK.run) await STK.run; if (!window.htmlToImage) await loadScript('lib/html-to-image.js'); if (!window.DC_FONTS) await loadScript('lib/fonts.js'); return window.htmlToImage; }
function stage(){ $('xstage')?.remove(); const st = document.createElement('div'); st.id = 'xstage'; st.setAttribute('aria-hidden', 'true'); document.body.appendChild(st); return st; }
const fontsFor = html => { const css = window.DC_FONTS || {}; return Object.entries(css).filter(([k])=>html.includes(k) || k==='Courier Prime' || k==='Special Elite').map(([,v])=>v).join('\n'); };
/* PDF mínimo: una imagen JPEG por ficha, a tamaño real (127 × 76 mm) */
function makePdf(jpgs, four){
  const enc = new TextEncoder(), parts = [], off = []; let len = 0; const w = x => { const b = typeof x==='string' ? enc.encode(x) : x; parts.push(b); len += b.length; }, obj = (n, body, bin) => { off[n] = len; w(`${n} 0 obj\n`); w(body); if (bin){ w('\nstream\n'); w(bin); w('\nendstream'); } w('\nendobj\n'); };
  const CW = 360, CH = 216, G = four ? 14 : 0, PW = four ? 841.89 : CW, PH = four ? 595.28 : CH, per = four ? 4 : 1, X0 = (PW-2*CW-G)/2, Y0 = (PH-2*CH-G)/2, pages = Math.ceil(jpgs.length/per), kids = [];
  w('%PDF-1.4\n%\u00e2\u00e3\u00cf\u00d3\n'); let n = 3; const img = jpgs.map(j=>{ const id = n++; obj(id, `<</Type/XObject/Subtype/Image/Width ${j.w}/Height ${j.h}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${j.b.length}>>`, j.b); return id; });
  for (let p = 0; p < pages; p++){ let c = '', res = ''; for (let i = p*per; i < Math.min(jpgs.length, (p+1)*per); i++){ const s = i % per, x = four ? X0 + (s%2)*(CW+G) : 0, y = four ? PH - Y0 - CH - (s>1 ? CH+G : 0) : 0;
      c += `q ${CW} 0 0 ${CH} ${x.toFixed(2)} ${y.toFixed(2)} cm /I${i} Do Q\n`; res += `/I${i} ${img[i]} 0 R `;
      if (four){ c += '0.4 w 0.45 G\n'; for (const [cx, sx] of [[x,-1],[x+CW,1]]) for (const [cy, sy] of [[y,-1],[y+CH,1]]) c += `${(cx+sx*2).toFixed(2)} ${cy.toFixed(2)} m ${(cx+sx*6).toFixed(2)} ${cy.toFixed(2)} l S ${cx.toFixed(2)} ${(cy+sy*2).toFixed(2)} m ${cx.toFixed(2)} ${(cy+sy*6).toFixed(2)} l S\n`; } }
    const cid = n++, pid = n++; obj(cid, `<</Length ${enc.encode(c).length}>>`, enc.encode(c)); obj(pid, `<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${PW} ${PH}]/Resources<</XObject<<${res}>>>>/Contents ${cid} 0 R>>`); kids.push(pid); }
  obj(1, '<</Type/Catalog/Pages 2 0 R>>'); obj(2, `<</Type/Pages/Count ${kids.length}/Kids[${kids.map(k=>k+' 0 R').join(' ')}]>>`);
  const xr = len; w(`xref\n0 ${n}\n0000000000 65535 f \n`); for (let i = 1; i < n; i++) w(String(off[i]).padStart(10,'0') + ' 00000 n \n'); w(`trailer\n<</Size ${n}/Root 1 0 R>>\nstartxref\n${xr}\n%%EOF`);
  return new Blob(parts, {type:'application/pdf'});
}
const b64bytes = u => { const s = atob(u.slice(u.indexOf(',')+1)), b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); return b; };
async function cardsPdf(cards, four, tick){
  const H = await shotLib(), st = stage(), out = [];
  try{ for (let i = 0; i < cards.length; i++){ tick(i, cards.length); if (tick.stop) return null;
      st.innerHTML = `<div class="xcard">${cardHTML({...cards[i], pinned:false})}</div>`; const el = st.firstChild; await document.fonts?.ready; fit(el.querySelector('.face'), 2.2, .45); el.querySelectorAll('.possess').forEach(x=>x.classList.remove('possess'));
      const cv = await H.toCanvas(el, {pixelRatio:3, width:480, height:288, backgroundColor:'#fff', fontEmbedCSS:fontsFor(el.innerHTML), skipAutoScale:true}); out.push({w:cv.width, h:cv.height, b:b64bytes(cv.toDataURL('image/jpeg', .92))}); }
    return makePdf(out, four); } finally { st.remove(); }
}
async function boardPng(){
  const bd = $('board'), H = await shotLib(), rs = boardEls().map(rectOf).concat(scopeLines().map(l=>({x:l.x1-12, y:Math.min(l.y1,l.y2)-36, w:l.x2-l.x1+24, h:90}))); bd.querySelectorAll('.dtag:not(.none)').forEach(t=>rs.push({x:t.offsetLeft-t.offsetWidth/2, y:t.offsetTop, w:t.offsetWidth, h:t.offsetHeight})); if (!rs.length) throw new Error('El corcho está vacío');
  bd.querySelectorAll('.pile.open').forEach(l=>{ const r = rectOf(l.closest('.bi')); rs.push({...r, y:r.y-90, h:r.h+180}); });
  bd.querySelectorAll('.tlabel').forEach(l=>rs.push({x:l.offsetLeft-60, y:l.offsetTop, w:120, h:60})); Object.values(TGEOM).forEach(g=>{ if (S.threads.size) rs.push({x:Math.min(g.a.x,g.b.x), y:Math.min(g.a.y,g.b.y), w:Math.abs(g.a.x-g.b.x), h:Math.max(g.a.y,g.b.y,(g.a.y+g.b.y)/4+g.c.y/2)-Math.min(g.a.y,g.b.y)}); });
  const pad = 50, x0 = Math.min(...rs.map(r=>r.x))-pad, y0 = Math.min(...rs.map(r=>r.y))-pad, W = Math.ceil(Math.max(...rs.map(r=>r.x+r.w))+pad-x0), Hh = Math.ceil(Math.max(...rs.map(r=>r.y+r.h))+pad-y0);
  const st = stage(), wr = document.createElement('div'), c = bd.cloneNode(true); wr.className = 'xboard'; wr.style.cssText = `width:${W}px;height:${Hh}px`;
  c.classList.remove('far','tracing','drawmode','arrive'); c.style.cssText = `position:absolute;left:${-x0}px;top:${-y0}px;width:${bd.offsetWidth}px;height:${bd.offsetHeight}px;transform:none;--z:1;--iz:1`;
  c.querySelectorAll('.tmenu,#guides,#tring,.dtag.none,.hueco,.lhit,.srcchip,.ndel,.gdel,.gpen,.gres,.pres,.frgs,.tack,#tmp,audio').forEach(x=>x.remove()); c.querySelectorAll('.picked,.lit,.deal,.spot,.nudge').forEach(x=>x.classList.remove('picked','lit','deal','spot','nudge'));
  const cv0 = [...bd.querySelectorAll('canvas')]; [...c.querySelectorAll('canvas')].forEach((k,i)=>{ if (cv0[i]?.width) k.getContext('2d').drawImage(cv0[i], 0, 0); });
  wr.appendChild(c); st.appendChild(wr);
  try{ const [cork, kraft, wood] = await Promise.all(['img/corcho.webp','img/kraft.webp','img/madera.webp'].map(u=>dataURL(u).catch(()=>'')));
    wr.style.background = `radial-gradient(120% 110% at 50% 45%,#0000 55%,#0007 100%)${cork ? `,url(${cork}) 0 0/500px` : ''} #2b1a13`;
    for (const im of c.querySelectorAll('img')){ im.loading = 'eager'; try{ im.src = await dataURL(im.getAttribute('src')); await im.decode(); }catch(e){} }
    c.querySelectorAll('.carton, .sticky, .sticky *').forEach(x=>{ const b = getComputedStyle(x).backgroundImage; if (/img\/(kraft|madera)/.test(b)) x.style.backgroundImage = b.replace(/url\("[^"]*img\/kraft\.webp"\)/, `url("${kraft}")`).replace(/url\("[^"]*img\/madera\.webp"\)/, `url("${wood}")`); });
    const k = Math.min(2, 9000/Math.max(W,Hh), Math.sqrt(42e6/(W*Hh)));
    const out = await H.toCanvas(wr, {pixelRatio:k, width:W, height:Hh, fontEmbedCSS:fontsFor(wr.innerHTML + 'Caveat Permanent Marker'), skipAutoScale:true});
    return await new Promise((ok,no)=>out.toBlob(b=>b ? ok(b) : no(new Error('imagen vacía')), 'image/png')); } finally { st.remove(); }
}
let XTAB = 'pdf';
function exportDlg(ids){
  $('xdlg')?.remove(); const pool = {sel:ids?.length ? ids : [], see:shown.slice(), all:[...S.cards.values()].sort(byOrd).map(c=>c.id)}; let set = pool.sel.length ? 'sel' : pool.see.length ? 'see' : 'all', fmt = 'four', busy = null, tab = pool.sel.length ? 'pdf' : XTAB;
  const W = {all:false, photos:true, media:false, back:false, env:false}; let page = null, turn = 0, wait = 0, info = null;
  const d = document.createElement('div'); d.id = 'xdlg'; d.className = 'sheetbox'; const plur = (n, a = 'ficha', b = 'fichas') => `${nf(n)} ${n===1?a:b}`;
  const o = (g, v, on, t, s, dis) => `<button class="xo" data-${g}="${v}" aria-pressed="${on}" ${dis?'disabled':''}><b>${t}</b><small>${s}</small></button>`, ck = (k, t, s, e) => `<button class="xck" role="checkbox" aria-checked="${W[k]}" data-w="${k}"><u><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.500l4.500 4.500L19 7"/></svg></u><span><b>${t}</b><small>${s}</small></span>${e ? `<em>${e}</em>` : ''}</button>`;
  const foot = (main, hint) => `<div class="xb"><span class="xst" role="status"></span><button class="tb" data-x>Cerrar</button>${main}</div>${hint ? `<p class="xhint">${hint}</p>` : ''}`;
  const pdf = () => `<p class="xl">Fichas</p><div class="xr">${pool.sel.length ? o('set','sel',set==='sel','Elegidas',plur(pool.sel.length)) : ''}${o('set','see',set==='see','A la vista',plur(pool.see.length),!pool.see.length)}${o('set','all',set==='all','Todo el tablero',plur(pool.all.length),!pool.all.length)}</div>
      <p class="xl">Hoja</p><div class="xr">${o('fmt','four',fmt==='four','A4, cuatro por hoja','Con marcas para cortar')}${o('fmt','one',fmt==='one','Una por hoja','Cartulina de 127 × 76 mm')}</div>${foot(`<button class="tb main" data-pdf ${pool[set].length?'':'disabled'}>Guardar PDF</button>`, fmt==='four' ? 'Al imprimir, elegí “Tamaño real” o 100% para que salgan de 127 × 76 mm.' : '')}`;
  const png = () => `<p class="xsay">${$('board') ? 'El corcho que estás viendo, entero, con sus hilos, fotos y cartones.' : 'Para guardar un corcho como imagen, abrilo primero en la vista de corcho.'}</p>${foot(`<button class="tb main" data-board ${$('board') ? '' : 'disabled'}>Guardar imagen</button>`, $('board') ? 'Sale en PNG, listo para mandar o imprimir.' : '')}`;
  const web = () => { info ||= {one:xPlan(false, {}), all:xPlan(true, {})}; const now = W.all ? info.all : info.one, mb = now.media.reduce((a, n)=>a + (n.file.size||0)*4/3, 0), ph = page?.pics;
    return `<p class="xl">Qué va</p><div class="xr">${o('wa','0',!W.all,'Este corcho',plur(info.one.cards.size) + (info.one.photos.length ? ', ' + plur(info.one.photos.length, 'foto', 'fotos') : ''))}${o('wa','1',W.all,'Todo el tablero',`${plur(info.all.list.length, 'corcho', 'corchos')}, ${plur(info.all.cards.size)}`)}</div>
      <p class="xl">Incluir también</p><div>${ck('photos','Fotos','Se ven y se amplían', W.photos && now.photos.length && ph ? fmtSize(ph) : '')}${ck('media','PDF y audios','Se abren desde la página', mb ? fmtSize(mb) : '')}${ck('back','El dorso de las fichas','Fechas, otros nombres y tus notas al margen')}${ck('env','Lo que hay adentro de los sobres','Si no, el sobre se ve cerrado')}</div>${foot('<button class="tb main" data-web disabled>Guardar página</button>', 'Se abre en cualquier navegador, sin internet. Quien la recibe puede mirar, no cambiar.')}`; };
  const paint = () => { const f = document.activeElement, key = d.contains(f) && ['data-xt','data-w','data-wa','data-set','data-fmt','data-x'].map(a=>f.hasAttribute(a) ? `[${a}="${f.getAttribute(a)}"]` : '').find(Boolean), tb = (k, t) => `<button data-xt="${k}" aria-pressed="${tab===k}">${t}</button>`;
    d.innerHTML = `<div class="xpanel" role="dialog" aria-label="Imprimir y exportar"><h2>Imprimir y exportar</h2><div class="seg solx">${tb('pdf','Fichas en PDF')}${tb('png','Corcho como imagen')}${tb('web','Página web')}</div>${tab==='pdf' ? pdf() : tab==='png' ? png() : web()}</div>`; if (key) d.querySelector(key)?.focus(); if (tab==='web') ready(); };
  const ready = () => { const b = d.querySelector('[data-web]'), s = d.querySelector('.xst'); if (!b) return; b.disabled = !page || !!busy; if (!busy) s.textContent = page ? `Un archivo de ${fmtSize(page.blob.size)}` : 'Armando la página…'; };
  /* la página se va armando mientras se elige: así el tamaño que se muestra es el de verdad */
  const make = () => { page = null; const me = ++turn; clearTimeout(wait); wait = setTimeout(async()=>{ try{ const r = await xBuild({...W}, ()=>me===turn && d.isConnected); if (r && me===turn && d.isConnected){ page = r; if (!busy) paint(); } }catch(e){ console.warn(e); if (me===turn && d.isConnected){ const s = d.querySelector('.xst'); if (s) s.textContent = 'No pude armar la página'; } } }, 120); };
  const run = async (fn, name, done) => { if (busy) return; const st = () => d.querySelector('.xst'); busy = {}; d.querySelectorAll('button:not([data-x])').forEach(b=>b.disabled = true); st().textContent = 'Preparando…';
    try{ const b = await fn(busy); if (!b) return; st() && (st().textContent = 'Guardando…'); const r = await saveFile(name, b); if (r !== false) toast(done); close(); }
    catch(e){ if (e?.code==='declined'){ st() && (st().textContent = ''); } else { console.warn(e); toast(e?.code ? 'Acá no se pudo guardar el archivo' : 'No pude armar el archivo: ' + (e?.message || 'error')); } }
    finally{ busy = null; if (d.isConnected) paint(); } };
  const close = () => { if (busy) busy.stop = true; turn++; clearTimeout(wait); XIMG.clear(); d.remove(); document.removeEventListener('keydown', k, true); }, k = e => { if (e.key==='Escape'){ e.preventDefault(); e.stopPropagation(); close(); } };
  const stamp = (n = boardName(BOARD)) => norm(n).replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'') || 'tablero';
  d.addEventListener('click', e=>{ const b = e.target.closest('button'); if (e.target===d || b?.hasAttribute('data-x')) return close(); if (!b || busy) return; const q = b.dataset;
    if (q.xt){ if (tab===q.xt) return; tab = XTAB = q.xt; paint(); if (tab==='web' && !page) make(); } else if (q.set) { set = q.set; paint(); } else if (q.fmt){ fmt = q.fmt; paint(); }
    else if (q.wa){ if (W.all===(q.wa==='1')) return; W.all = !W.all; make(); paint(); } else if (q.w){ W[q.w] = !W[q.w]; make(); paint(); }
    else if (b.hasAttribute('data-board')) run(()=>boardPng(), `corcho-${stamp()}.png`, 'Imagen guardada');
    else if (b.hasAttribute('data-web')) run(async()=>page?.blob, `${stamp(W.all ? undefined : xName(bscope()))}.html`, 'Página guardada');
    else if (b.hasAttribute('data-pdf')){ const cs = pool[set].map(id=>S.cards.get(id)).filter(Boolean); run(bz=>{ const t = (i,n) => { t.stop = bz.stop; const s = d.querySelector('.xst'); if (s) s.textContent = `Ficha ${i+1} de ${n}`; }; return cardsPdf(cs, fmt==='four', t); }, `fichas-${stamp()}.pdf`, 'PDF guardado'); } });
  document.addEventListener('keydown', k, true); document.body.appendChild(d); paint(); if (tab==='web') make(); d.querySelector('.tb.main:not(:disabled), [data-x]').focus();
}
/* ---------- Exportar el corcho como página web ---------- */
/* Un solo .html, sin pedidos a la red y de solo lectura. Primero se decide qué va (xPlan), después cada corcho se dibuja aparte (xDraw),
   se limpia con una lista de lo permitido (xClean) y se guarda con un visor chico (xViewer). Lo que no se incluye no llega al archivo. */
const xItems = sc => { const b = homeOf(sc); return sc!==b ? [] : [...subPiles(b).map(p=>['s',p]), ...(S.files.has(b) ? inFile(b).cards : cardsIn(b).filter(c=>!isArch(c))).map(c=>['c',c])]; };
function xPlan(all, o){
  const base = homeOf(bscope()), own = new Set(all ? [] : pathOf(base)), shut = id => !!S.stacks.get(id)?.env && !o.env && !own.has(id), hid = c => pathOf(stackOf(c)).some(shut);
  const cards = new Map(), piles = new Map(), notes = [], at = (m, id) => { if (!m.has(id)) m.set(id, m.size); };
  const pile = p => { if (piles.has(p.id)) return; at(piles, p.id); if (shut(p.id)) return; cardsIn(p.id).filter(c=>!isArch(c)).forEach(c=>at(cards, c.id)); subPiles(p.id).forEach(pile); };
  let list = all ? corks().filter(c=>c.b===BOARD && !pathOf(homeOf(c.sc)).some(shut)).map(c=>c.sc) : [bscope()];
  const has = sc => xItems(sc).length || [S.notes, S.cartons, S.lines].some(m=>[...m.values()].some(x=>(x.scope||INBOX)===sc)), full = list.filter(has); if (full.length) list = full;
  for (const sc of list){ xItems(sc).forEach(([k,x])=>k==='s' ? pile(x) : at(cards, x.id));
    for (const n of S.notes.values()) if ((n.scope||INBOX)===sc){ if (!n.ref) notes.push(n); else if (refOf(n)) S.stacks.has(n.ref) ? pile(S.stacks.get(n.ref)) : at(cards, n.ref); } }
  const ring = c => cards.has(c.id) || !hid(c); notes.filter(n=>n.ring).forEach(n=>ringCards(n).filter(ring).forEach(c=>at(cards, c.id)));
  return {all, list, cards, piles, shut, ring, photos:notes.filter(n=>n.img), media:notes.filter(n=>n.file)};
}
const XTAG = new Set('article div span i b a u em small p h4 button mark img svg g path circle ellipse rect line polyline polygon text defs radialgradient lineargradient stop filter fegaussianblur feturbulence fedisplacementmap x-c'.split(' '));
const XATT = /^(class|style|id|viewbox|width|height|d|[xy][12]?|[cfr][xy]|r|fill|fill-[a-z]+|stroke|stroke-[a-z]+|transform|opacity|offset|stop-[a-z]+|preserveaspectratio|font-[a-z]+|text-anchor|dominant-baseline|filter|in2?|scale|seed|stddeviation|basefrequency|numoctaves|type|points|aria-hidden|paint-order|gradient[a-z]+)$/i;
const XID = /^(soft|shine|pegw|sd[\d.]+|threads|lines|tlabels)$/;
/* deja solo lo permitido: ni ids propios, ni datos, ni títulos. Los enlaces a lo que no viene quedan como texto */
function xClean(root, pl, o){
  const ids = new Map(), fix = v => v.replace(/url\((["']?)#([^"')]+)\1\)/g, (m, q, id)=>XID.test(id) ? `url(#${id})` : ids.has(id) ? `url(#${ids.get(id)})` : 'none');
  root.querySelectorAll('[id]').forEach(e=>{ if (!XID.test(e.id)){ ids.set(e.id, 'f' + (pl.nid = (pl.nid||0) + 1)); } });
  for (const e of [root, ...root.querySelectorAll('*')]){
    if (e!==root && !root.contains(e)) continue; if (!XTAG.has(e.localName.toLowerCase())){ e.remove(); continue; }
    const keep = {};
    if (e.localName==='a'){
      if (e.classList.contains('wl')){ const id = resolveLink(e.dataset.wl)?.id; if (!pl.cards.has(id)){ e.replaceWith(e.textContent); continue; } keep['data-c'] = pl.cards.get(id); }
      else if (e.classList.contains('ul')){ if (!/^(https?|mailto):$/.test(e.protocol)){ e.replaceWith(e.textContent); continue; } Object.assign(keep, {href:e.href, target:'_blank', rel:'noopener noreferrer'}); }
    } else if (e.localName==='mark'){ if (o.back && e.dataset.note) keep['data-note'] = e.dataset.note; else e.classList.remove('noted'); }
    else if (e.localName==='img'){ if (e.dataset.p) keep['data-p'] = e.dataset.p; keep.alt = ''; }
    else if (e.localName==='button') keep.tabindex = -1;
    for (const a of [...e.attributes]){ const v = a.value; if (!XATT.test(a.name)) e.removeAttribute(a.name); else if (a.name==='id'){ if (ids.has(v)) e.id = ids.get(v); }
      else if (/url\(/.test(v)){ const f = fix(v); if (/url\((?!#)/.test(f)) e.removeAttribute(a.name); else if (f!==v) e.setAttribute(a.name, f); } }
    for (const k in keep) e.setAttribute(k, keep[k]);
  }
  return root;
}
const xSafe = (h, pl, o) => { const t = document.createElement('template'); t.innerHTML = h; const e = t.content.firstElementChild; xClean(e, pl, o); return e.outerHTML; };
/* dibuja un corcho fuera de la vista, con el mismo código que la pantalla y sin tocar lo que se está viendo */
function xDraw(sc, pl, o){
  const st = document.createElement('div'), geo = {...TGEOM}, hit = {...THIT}, wipe = (m, w) => { for (const k in m) delete m[k]; Object.assign(m, w); }; st.style.cssText = 'position:fixed;left:-30000px;top:0;width:1280px;pointer-events:none'; st.setAttribute('aria-hidden', 'true');
  document.body.prepend(st); XV = {sc, base:homeOf(sc), ring:pl.ring}; wipe(TGEOM, {});
  try{
    st.innerHTML = boardHTML(xItems(sc), false); const bd = st.querySelector('.board'); bd.style.width = bd.dataset.w + 'px'; bd.style.height = bd.dataset.h + 'px'; bd.insertAdjacentHTML('beforeend', '<div id="tlabels"></div>');
    fitAll([...bd.querySelectorAll('.bi > .card')]); drawThreads();
    const its = [], at = new Map(), out = {g:'', h:'', e:''}, box = [1e9, 1e9, -1e9, -1e9], grow = (x, y, w, h) => { box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], y); box[2] = Math.max(box[2], x+w); box[3] = Math.max(box[3], y+h); };
    bd.querySelectorAll('.lhit,.hit,.hueco,.dtag.none,.srcchip,.ndel,.gdel,.gpen,.gres,.pres,.frgs,.tack,.tmenu,#tmp,audio,canvas').forEach(x=>x.remove());
    bd.querySelectorAll('.tlabel,.dtag,.lname').forEach(x=>grow(x.offsetLeft - 60, x.offsetTop, 120, x.offsetHeight + 8)); Object.values(TGEOM).forEach(g=>grow(Math.min(g.a.x, g.b.x), Math.min(g.a.y, g.b.y), Math.abs(g.a.x-g.b.x), Math.max(0, (g.a.y+g.b.y)/4 + g.c.y/2 - Math.min(g.a.y, g.b.y)))); [...S.lines.values()].filter(l=>(l.scope||INBOX)===sc).forEach(l=>grow(l.x1, Math.min(l.y1, l.y2) - 30, l.x2-l.x1, 60));
    /* primero se mide todo y después se toca: así no se vuelve a maquetar el corcho por cada ficha */
    const all = [...bd.children].map(e=>[e, {x:e.offsetLeft, y:e.offsetTop, w:e.offsetWidth, h:e.offsetHeight}, [...e.querySelectorAll('.pimg .gink > g[filter] > *')].map(s=>s.getBBox())]); st.remove();
    for (const [e, it, bb] of all){
      if (e.matches('.carton')){ grow(it.x, it.y, it.w, it.h); out.g += xClean(e.cloneNode(true), pl, o).outerHTML; }
      else if (e.id==='threads') out.h = xClean(e.cloneNode(true), pl, o).outerHTML; else if (!e.matches('.bi,.sticky')) out.e += xClean(e.cloneNode(true), pl, o).outerHTML;
      else { const id = e.dataset.id || e.dataset.n, n = S.notes.get(id), rf = n?.ref || id; grow(it.x, it.y, it.w, it.h); at.set(id, its.length); its.push(it);
        if (e.matches('.bi')){ const c = S.cards.get(rf), art = e.querySelector(':scope > .card');
          if (c && art){ it.k = 'c'; it.c = pl.cards.get(c.id); it.f = art.querySelector('.face')?.style.getPropertyValue('--k') || 1; if (art.querySelector('.sello')) it.d = 1; art.replaceWith(document.createElement('x-c')); it.t = titleOf(c); }
          else { it.k = 's'; it.p = pl.piles.get(rf); it.t = stackName(rf); } }
        else if (n.ring){ it.k = 'r'; it.t = n.ring.t.join(' '); it.l = ringCards(n).map(c=>pl.cards.get(c.id)); }
        else if (n.img){ it.k = 'f'; it.t = n.text?.trim() || 'Foto'; xPhoto(e, n, pl, o, bb); }
        else if (n.file){ if (n.file.kind==='pdf') grow(it.x, it.y, it.w + 24, it.h + 40); it.k = 'm'; it.t = mediaName(n); if (o.media) it.m = pl.media.indexOf(n); }
        else { it.k = 'n'; it.t = (n.text||'').trim().split('\n')[0].slice(0, 80) || 'Nota'; }
        const c = xClean(e.cloneNode(true), pl, o); it.o = c.className; it.s = c.getAttribute('style') || ''; it.i = c.innerHTML; } }
    /* a qué se llega por los hilos, pasando por cartelitos y cartones */
    const ed = new Map(), nd = e => { e = String(e); return e.includes('~') ? 't:' + e.split('~')[0] : e.split('@')[0]; }, join = (a, b) => { (ed.get(a) || ed.set(a, []).get(a)).push(b); (ed.get(b) || ed.set(b, []).get(b)).push(a); };
    for (const t of S.threads.values()) if (TGEOM[t.id]){ join(nd(t.a), nd(t.b)); join('t:' + t.id, nd(t.a)); join('t:' + t.id, nd(t.b)); }
    at.forEach((i, id)=>{ const seen = new Set([id]), q = [id], l = []; while (q.length) for (const x of ed.get(q.shift()) || []) if (!seen.has(x)){ seen.add(x); at.has(x) ? l.push(at.get(x)) : q.push(x); } if (l.length) its[i].n = l; });
    return {i:its, ...out, b:box[2] > box[0] ? box.map(Math.round) : [0, 0, 600, 400]};
  } finally { XV = null; wipe(TGEOM, geo); wipe(THIT, hit); st.remove(); }
}
/* de una foto va solo lo que se ve: la imagen se recorta de verdad, y afuera quedan los trazos y las chinches de la parte tapada */
function xPhoto(e, n, pl, o, bb){
  const V = viewOf(n), B = baseView(n), box = e.querySelector('.pimg'), img = e.querySelector('img'), ink = e.querySelector('.gink'), tied = new Set(); for (const t of S.threads.values()){ tied.add(t.a); tied.add(t.b); }
  if (!o.photos){ img?.remove(); ink?.remove(); e.querySelector('.mpins')?.remove(); box.classList.add('v-no'); return; }
  if (img){ img.dataset.p = pl.photos.indexOf(n); img.style.cssText = 'position:absolute;inset:0;width:100%;height:100%'; }
  const H = ink?.viewBox.baseVal.height || 1000, x0 = (V.x-B.x)/B.w*1000, y0 = (V.y-B.y)/B.h*H, x1 = x0 + V.w/B.w*1000, y1 = y0 + V.h/B.h*H;
  if (ink) [...ink.querySelectorAll('g[filter] > *')].forEach((s, i)=>{ const r = bb[i]; if (!r || r.x > x1 || r.y > y1 || r.x+r.width < x0 || r.y+r.height < y0) s.remove(); });
  e.querySelectorAll('.mpin.off').forEach(p=>{ if (tied.has(pinEnd(n.id, p.dataset.p))) p.textContent = ''; else p.remove(); });
}
const XIMG = new Map();
function xImg(n){
  const V = viewOf(n), k = [fileKey(n), V.x, V.y, V.w, V.h].join('|'); if (XIMG.has(k)) return XIMG.get(k);
  const p = (async()=>{ let im = new Image(); im.src = n.img.id ? DC.fileUrl(n.img.id) : n.img.src; await im.decode(); im = await cleanImg(im); const W = im.naturalWidth*V.w, H = im.naturalHeight*V.h, z = Math.min(1, 1600/Math.max(W, H)), c = document.createElement('canvas'); c.width = Math.max(1, Math.round(W*z)); c.height = Math.max(1, Math.round(H*z));
    const x = c.getContext('2d'); x.fillStyle = '#f4f1ea'; x.fillRect(0, 0, c.width, c.height); x.imageSmoothingQuality = 'high'; x.drawImage(im, im.naturalWidth*V.x, im.naturalHeight*V.y, W, H, 0, 0, c.width, c.height); return c.toDataURL('image/jpeg', .82); })().catch(e=>{ console.warn(e); XIMG.delete(k); return ''; });
  XIMG.set(k, p); return p;
}
/* el dorso: fechas, etiquetas, otros nombres y relaciones. Solo si se pide */
function xBack(c, pl){
  const li = (t, v) => v ? `<div><dt>${t}</dt><dd>${v}</dd></div>` : '', go = o => pl.cards.has(o.id) ? `<a class="wl" data-c="${pl.cards.get(o.id)}">${esc(titleOf(o))}</a>` : '', rel = [...new Set([...linkedIds(c).map(id=>S.cards.get(id)), ...citesOf(c).map(id=>S.cards.get(id)), ...(pl.cited.get(c.id) || [])])].filter(Boolean).map(go).filter(Boolean).join(', ');
  return `<dl>${li('Número', esc(c.code||''))}${li('Creada', esc(fmtFull(c.created)))}${li('Editada', esc(fmtFull(c.updated)))}${li('Fuente', c.src ? esc(srcName(c.src)) : '')}${li('Etiquetas', esc([...new Set(tagsOf(c.text))].join('  ')))}${li('Otros nombres', esc(akaOf(c).join(', ')))}${li('Relacionadas', rel)}</dl>`;
}
/* estilos: del texto original se copian solo las reglas que tocan algo de lo exportado */
let XCSS = null;
function xRules(t){
  t = t.replace(/\/\*[\s\S]*?\*\//g, ''); const out = []; let i = 0;
  const rd = stop => { const s = i; for (; i < t.length; i++){ const c = t[i]; if (c==='"' || c==="'"){ for (i++; i < t.length && t[i]!==c; i++) if (t[i]==='\\') i++; } else if (stop.includes(c)) break; } return t.slice(s, i); };
  const block = at => { while (i < t.length){ const s = rd('{};').trim(), c = t[i++]; if (c==='}' || !c) return; if (c===';') continue;
      if (/^@(media|supports|container)/.test(s)) block([...at, s]); else if (s[0]==='@'){ for (let d = 1; d && i < t.length; i++){ rd('{}'); d += t[i]==='{' ? 1 : -1; } } else { const b = rd('}').trim(); i++; out.push({s, b, at}); } } };
  block([]); return out;
}
async function xSheet(){ return XCSS ||= Promise.all([...document.styleSheets].map(async s=>{ const n = s.ownerNode; if (n?.localName==='style') return n.textContent; if (!s.href || new URL(s.href).origin!==location.origin) return ''; return (await fetch(s.href)).text(); })).then(l=>l.flatMap(xRules)).catch(e=>{ XCSS = null; throw e; }); }
const xSplit = s => { const l = ['']; let d = 0; for (const c of s){ if (c==='(' || c==='[') d++; else if (c===')' || c===']') d--; if (c===',' && !d) l.push(''); else l[l.length-1] += c; } return l.map(x=>x.trim()); };
function xPick(rules, probe){
  const ok = s => { if (/:(hover|focus|active|disabled|target)/.test(s) || /(^|[\s(])(body|html)(?!\.bg-quemado\b)/.test(s)) return false; const q = s.replace(/::[\w-]+(\([^)]*\))?/g, '').replace(/:(before|after)\b/g, '').replace(/\.far\b/g, '').replace(/([>+~\s]|^)$/, '$1*'); try{ return !!probe.querySelector(q); }catch(e){ return false; } };
  let css = '', at = ''; for (const r of rules){ const l = xSplit(r.s).filter(ok); if (!l.length || !r.b) continue; const a = r.at.join('{'); if (a!==at){ css += '}'.repeat(at ? at.split('{').length : 0) + (a ? a + '{' : ''); at = a; } css += `${l.join(',')}{${r.b}}\n`; } return css + '}'.repeat(at ? at.split('{').length : 0);
}
const xJson = o => JSON.stringify(o).replace(/</g, '\\u003c').replace(/\u2028|\u2029/g, ' ');
const xName = sc => sc===INBOX ? boardName(BOARD) : corkName(BOARD, sc).split(' › ').slice(1).join(' › ');
async function xBuild(o, live){
  const pl = xPlan(o.all, o), rest = () => new Promise(r=>setTimeout(r)); if (!window.DC_FONTS) await loadScript('lib/fonts.js'); if (!live()) return;
  const used = new Set([...pl.cards.keys()].map(id=>by(FONTS, S.cards.get(id).font).fam.split(',')[0])); await Promise.all([...used, "'Caveat'", "'Permanent Marker'"].map(f=>document.fonts.load('16px ' + f).catch(()=>{}))); if (!live()) return;
  const D = {t:o.all || pl.list[0]===INBOX ? boardName(BOARD) : xName(pl.list[0]), b:[], c:[], p:[], n:0};
  for (const sc of pl.list){ D.b.push({t:sc===INBOX && pl.list.length > 1 ? 'Principal' : xName(sc), ...xDraw(sc, pl, o)}); await rest(); if (!live()) return; }
  if (o.back){ pl.cited = new Map(); for (const id of pl.cards.keys()) for (const x of citesOf(S.cards.get(id))) (pl.cited.get(x) || pl.cited.set(x, []).get(x)).push(S.cards.get(id)); }
  const stk = stkUsed([...pl.cards.keys()].map(id=>S.cards.get(id))); await stkReady(stk); if (!live()) return;
  let i = 0; for (const id of pl.cards.keys()){ const c = S.cards.get(id); D.c.push({t:titleOf(c), h:xSafe(cardHTML({...c, pinned:false}), pl, o), ...(o.back ? {b:xBack(c, pl)} : {})}); if (!(++i % 150)){ await rest(); if (!live()) return; } }
  for (const id of pl.piles.keys()){ const s = S.stacks.get(id), no = pl.shut(id); D.p.push({t:s.name, ...(no ? {no:1} : {c:cardsIn(id).filter(c=>!isArch(c)).map(c=>pl.cards.get(c.id)), p:subPiles(id).map(p=>pl.piles.get(p.id)), ...(s.desc?.trim() ? {d:xSafe(`<p>${fmtText(s.desc.trim())}</p>`, pl, o)} : {}), ...(pl.list.indexOf(id) >= 0 ? {k:pl.list.indexOf(id)} : {})})}); }
  const pics = o.photos ? await Promise.all(pl.photos.map(xImg)) : [], files = o.media ? await Promise.all(pl.media.map(n=>dataURL(DC.fileUrl(n.file.id)).catch(()=>''))) : []; if (!live()) return;
  /* un ejemplo de cada forma distinta alcanza para saber qué estilos hacen falta */
  const seen = new Set(), pick = h => { const k = [...new Set(h.match(/<[\w-]+|class="[^"]*"/g))].join(); if (seen.has(k)) return ''; seen.add(k); return h; }, pr = document.createElement('div'); pr.hidden = true;
  pr.innerHTML = `<div class="board" id="board">${D.b.map(b=>pick(b.g) + pick(b.h) + pick(b.e) + b.i.map(x=>pick(`<div class="${x.o}" style="${esc(x.s)}">${x.i}</div>`)).join('')).join('')}<div class="bi">${D.c.map(c=>pick(c.h)).join('')}</div></div><div class="bi copia"><div class="card"><i class="sello"></i></div></div></div>`;
  document.body.prepend(pr); let css; try{ css = xPick(await xSheet(), pr); } finally { pr.remove(); } if (!live()) return;
  css += XVCSS + stkCss(stk); const tx = new Set(); css = css.replace(/url\((["']?)img\/([\w-]+)\.(webp|png|svg)\1\)/g, (m, q, n, x)=>{ tx.add(n + '.' + x); return `var(--tx-${n})`; });
  const own = getComputedStyle(document.body), vars = new Map(), need = t => { for (const [, v] of t.matchAll(/var\((--[\w-]+)/g)) if (!vars.has(v) && !v.startsWith('--tx-')){ const x = own.getPropertyValue(v).trim(); vars.set(v, x); need(x); } }; need(css); need(pr.innerHTML);
  let root = ':root{color-scheme:dark;'; vars.forEach((v, k)=>{ if (v) root += `${k}:${v};`; }); for (const f of tx) { const u = await dataURL('img/' + f).catch(()=>''); root += `--tx-${f.split('.')[0]}:${u ? `url(${u})` : 'none'};`; } root += '}\n';
  const fonts = fontsFor(pr.innerHTML + css + root), safe = s => s.replace(/<\/(?=style)/gi, '<\\/'), non = [...crypto.getRandomValues(new Uint8Array(18))].map(x=>x.toString(16).padStart(2, '0')).join('');
  D.n = D.c.length; const day = new Date().toLocaleDateString('es-AR', {day:'numeric', month:'long', year:'numeric'}), sub = `${nf(D.n)} ${D.n===1 ? 'ficha' : 'fichas'} · ${day}`;
  const btn = (id, t, l) => `<button id="${id}"${l ? ` aria-label="${l}"` : ''}>${t}</button>`;
  const parts = [`<!DOCTYPE html>\n<html lang="es"><head><meta charset="utf-8">\n<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-${non}'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; base-uri 'none'; form-action 'none'">\n<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="referrer" content="no-referrer"><meta name="robots" content="noindex"><meta name="generator" content="DevilCards">\n<title>${esc(D.t)}</title>\n<style>${safe(fonts)}</style>\n<style>${safe(root + css)}</style></head>\n<body class="bg-quemado">`,
    `<header id="vh"><h1>${esc(D.t)}</h1><small>${esc(sub)}</small><input id="vq" type="search" placeholder="Buscar…" aria-label="Buscar en el corcho" autocomplete="off" spellcheck="false"></header><div id="vr" hidden></div>${D.b.length > 1 ? '<nav id="vt" aria-label="Corchos"></nav>' : ''}<main id="v"><div class="board" id="board"></div></main><div id="vf">Hecho con DevilCards${[...stk].some(id=>STK.by.has(id)) ? ' · Adhesivos: Twemoji (CC BY 4.0), con borde agregado' : ''}</div><div id="vz" class="vbar">${btn('zo', '−', 'Alejar')}${btn('z1', '100%', 'Volver a 100%')}${btn('zi', '+', 'Acercar')}${btn('za', 'Ver todo')}</div><div id="vo" role="dialog" aria-modal="true" aria-label="Ficha" hidden><div id="vs"></div><div id="vn" class="vbar">${btn('np', '<b>‹</b>', 'Anterior')}${btn('nh', 'Seguir el hilo')}${btn('nb', 'Dar vuelta')}${btn('nn', '<b>›</b>', 'Siguiente')}${btn('nx', '<b>×</b>', 'Cerrar')}</div></div><div id="vm" role="status" hidden></div><noscript>Para ver el corcho hace falta tener JavaScript activado.</noscript>\n`,
    ...pics.map((p, i)=>`<script type="text/plain" id="p${i}">${p}</script>\n`), ...files.map((p, i)=>`<script type="text/plain" id="m${i}">${p}</script>\n`), `<script type="application/json" id="d">${xJson(D)}</script>\n<script nonce="${non}">(${xViewer})()</script></body></html>`];
  const blob = new Blob(parts, {type:'text/html'}); return {blob, pics:pics.reduce((a, p)=>a + p.length, 0)};
}
const XVCSS = `html,body{height:100%}body{margin:0;overflow:hidden;color:#efe4d2;font:14px/1.4 var(--ui-font);background:#17100c;-webkit-text-size-adjust:100%;-webkit-tap-highlight-color:#0000}[hidden]{display:none!important}:focus-visible{outline:2px solid #e8c27a;outline-offset:2px}
#vh{position:fixed;inset:0 0 auto;height:46px;z-index:20;display:flex;align-items:center;gap:12px;padding:0 16px;background:linear-gradient(#0004,#0006),url(img/madera.webp) 0 0/500px;box-shadow:inset 0 1px 0 #ffffff14,0 3px 9px #000a}#vh h1{margin:0;font:400 18px/1 var(--type);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;padding:4px 0 1px}#vh small{font:12.5px var(--type);color:#cdbd9d;white-space:nowrap;padding-top:2px}
#vq{margin-left:auto;flex:0 1 200px;min-width:96px;height:30px;padding:3px 14px 0;border:0;border-radius:15px;background:#0000005c;box-shadow:inset 0 2px 4px #000c,0 1px 0 #ffffff14;color:#f1e6d6;font:13.5px var(--type);-webkit-appearance:none;appearance:none}#vq::placeholder{color:#cdbd9dbb}
#vr{position:fixed;right:12px;top:52px;z-index:21;width:min(340px,calc(100vw - 24px));max-height:min(420px,60vh);overflow:auto;padding:6px;border-radius:8px;background:linear-gradient(#0003,#0005),url(img/madera.webp) 0 0/500px;box-shadow:inset 0 1px 0 #ffffff1c,0 10px 26px #000c}#vr button{display:block;width:100%;text-align:left;border:0;border-radius:5px;background:none;color:#efe4d2;font:14px/1.35 var(--type);padding:9px 10px 7px;cursor:pointer}#vr button:is(:hover,:focus-visible){background:#0000004d}#vr small{display:block;color:#cdbd9d;font:12px var(--ui-font);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}#vr p{margin:10px}
#vt{position:fixed;left:0;right:0;top:46px;z-index:19;display:flex;gap:4px;padding:0 14px;overflow-x:auto;scrollbar-width:none;pointer-events:none}#vt button{pointer-events:auto;flex:none;max-width:220px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;border:0;border-radius:0 0 7px 7px;padding:6px 14px 6px;font:13px/1.2 var(--type);color:#3a2c18;background:linear-gradient(#a98d5c,#c4a873);box-shadow:0 2px 5px #000a;cursor:pointer}#vt button[aria-pressed=true]{background:linear-gradient(#d9c08c,#e6d2a3);padding-top:10px}
#v{position:fixed;inset:46px 0 0;overflow:hidden;touch-action:none;cursor:grab;-webkit-user-select:none;user-select:none;background:linear-gradient(#0a060380,#0a060380),url(img/corcho.webp) 0 0/520px #2b1a13}#v.pan{cursor:grabbing}#v .board{transform-origin:0 0}
.board :is(.bi,.sticky){transition:none;cursor:pointer;touch-action:none}.board button{cursor:inherit}.board .spot{outline:3px solid #f0c14b;outline-offset:6px;border-radius:3px}.wl[data-c]{cursor:pointer}.v-lo{height:138px;border-radius:2px;background:linear-gradient(#c8261b9e,#c8261b9e) 0 24px/100% 3px no-repeat,linear-gradient(#24211e88,#24211e88) 12px 9px/38% 8px no-repeat,repeating-linear-gradient(#0000 0 11px,#24211e55 11px 15px,#0000 15px 19px) 12px 30px/82% 76px no-repeat;box-shadow:0 2px 5px #0008}.ntext:empty::before{display:none!important}.v-no{background:repeating-linear-gradient(135deg,#d8d0be 0 9px,#d1c8b4 9px 18px)!important}.v-no::after{box-shadow:none!important}
.vbar{display:flex;gap:4px;padding:5px;border-radius:8px;background:linear-gradient(#0003,#0005),url(img/madera.webp) 0 0/500px;box-shadow:inset 0 1px 0 #ffffff1c,0 5px 14px #000b}.vbar button{min-width:36px;height:34px;border:0;border-radius:5px;padding:2px 9px 0;color:#eadfc9;font:13.5px/1 var(--type);white-space:nowrap;background:linear-gradient(#4a352766,#33241b88);box-shadow:inset 0 1px 0 #ffffff1a,0 1px 2px #0008;cursor:pointer}.vbar button:disabled{opacity:.4;cursor:default}
#vz{position:fixed;right:16px;bottom:max(16px,env(safe-area-inset-bottom));z-index:10}#z1{min-width:56px}#vf{position:fixed;left:18px;bottom:20px;z-index:9;font:12px var(--type);color:#cdbd9d99;pointer-events:none}
#vo{position:fixed;inset:0;z-index:30;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:16px;padding:14px 12px max(14px,env(safe-area-inset-bottom));background:#0a0603c4}#vs{display:flex;flex-direction:column;align-items:center;justify-content:center;min-height:0;max-width:100%;gap:14px}#vn{flex:none;max-width:100%}
#vs .card{cursor:default;margin:0;box-shadow:0 14px 34px #000c;flex:none}#vs .txt{-webkit-user-select:text;user-select:text}#vs .grow{aspect-ratio:auto}#vs .grow .txt{overflow-y:auto}.v-back{flex:none;box-sizing:border-box;overflow:auto;padding:20px 24px;border-radius:3px;color:#2b2622;background:var(--paper,#fbfaf4);box-shadow:0 14px 34px #000c}.v-back dl{margin:0;display:grid;gap:9px}.v-back dl>div{display:grid;grid-template-columns:8.5em 1fr;gap:8px}.v-back dt{color:#7a6a55;font:13px/1.45 var(--ui-font)}.v-back dd{margin:0;font:15px/1.4 var(--type);overflow-wrap:anywhere}.v-back a{color:#8d1f16;text-decoration:underline;text-underline-offset:3px;cursor:pointer}
.v-item{position:relative;flex:none}.v-item>.sticky{position:absolute;left:0!important;top:0!important;transform:scale(var(--g));transform-origin:0 0;cursor:default}.v-item .mpin b{opacity:1}.v-item .ntext{-webkit-user-select:text;user-select:text}
.v-note{max-width:min(520px,92vw);max-height:22vh;overflow:auto;padding:9px 14px;border-radius:2px;background:#efe0bd;color:#2a241c;font:14px/1.4 var(--type)}.v-note p{margin:0 0 4px}
.v-pan{width:min(900px,94vw);max-height:calc(100vh - 110px);max-height:calc(100dvh - 110px);overflow:auto;padding:18px 20px 22px;border-radius:9px;background:linear-gradient(#0003,#0005),url(img/madera.webp) 0 0/500px;box-shadow:inset 0 1px 0 #ffffff1c,0 18px 44px #000c}.v-pan h2{margin:0 0 4px;font:400 21px/1.2 var(--type)}.v-pan>p{margin:0 0 6px;color:#dccdb8}.v-g{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(200px,39vw),1fr));gap:16px;margin-top:14px}.v-g>button{position:relative;border:0;padding:0;background:none;aspect-ratio:5/3;min-width:0;cursor:pointer;color:inherit;text-align:left}#vs .v-g .card{cursor:pointer;box-shadow:0 3px 8px #000a;pointer-events:none}.v-g .v-p{display:grid;place-content:center;gap:4px;text-align:center;padding:10px;color:#3a2c18;font:15px/1.25 var(--type);background:#cba970;border-radius:3px;box-shadow:4px 5px 0 -1px #a8874f,0 4px 9px #000a;overflow-wrap:anywhere}.v-p small{font:12px var(--ui-font)}.v-act{border:0;border-radius:6px;padding:11px 16px 9px;color:#fff;background:linear-gradient(#c8342a,#8f1c14);font:14px var(--type);cursor:pointer;flex:none}.v-pan .v-act{margin-top:12px}
#vn b{font:400 21px/.8 var(--ui-font)}#vm{pointer-events:none;width:max-content;position:fixed;left:50%;bottom:76px;translate:-50%;z-index:40;max-width:90vw;padding:10px 16px 8px;border-radius:7px;background:#2a1b12;color:#eadfc9;font:14px var(--type);box-shadow:0 6px 18px #000b}noscript{position:fixed;inset:40% 10%;z-index:50;text-align:center}
@media (max-width:640px){#vh small,#vf{display:none}#vh{gap:10px;padding:0 12px}#vq{flex:0 1 130px;font-size:16px}#vz{right:12px;bottom:max(12px,env(safe-area-inset-bottom))}.vbar button{height:44px;min-width:42px}#vt button{min-height:38px}.v-back{padding:14px 16px}.v-back dl>div{grid-template-columns:7em 1fr}.v-pan{padding:14px 14px 18px}}
`;
/* el visor que viaja dentro de la página: recorre, acerca, busca y lee. No conoce el resto de la aplicación */
function xViewer(){
  const $ = i => document.getElementById(i), D = JSON.parse($('d').textContent), V = $('v'), bd = $('board'), O = $('vo'), T = $('vs'), clamp = (v, a, b) => Math.max(a, Math.min(b, v)), mk = (c, h) => { const e = document.createElement('div'); e.className = c; if (h) e.innerHTML = h; return e; };
  let b = -1, L = [], els = [], z = 1, x = 0, y = 0, raf = 0, on = new Set(), msgT = 0, lo = false, calm = 0;
  const say = t => { const m = $('vm'); m.textContent = t; m.hidden = false; clearTimeout(msgT); msgT = setTimeout(()=>{ m.hidden = true; }, 2600); };
  const pics = root => root.querySelectorAll('img[data-p]').forEach(i=>{ i.src = $('p' + i.dataset.p)?.textContent || ''; if (!i.getAttribute('src')) i.remove(); });
  /* corcho: cada cosa tiene su lugar desde el principio, y se dibuja recién cuando se acerca a la pantalla */
  /* con cientos de fichas y desde muy lejos alcanza con la hoja y sus renglones */
  function fill(i){ const it = L[i], e = els[i]; on.add(i); if (lo && it.k==='c'){ e.innerHTML = `<div class="v-lo" style="background-color:${(/--paper:\s*(#\w+)/.exec(D.c[it.c].h) || [0, '#fbfaf4'])[1]}"></div>`; return; } e.innerHTML = it.k==='c' ? it.i.replace('<x-c></x-c>', ()=>D.c[it.c].h) : it.i; if (it.k==='c'){ const c = e.querySelector('.card'); c.querySelector('.face').style.setProperty('--k', it.f); if (it.d) c.insertAdjacentHTML('beforeend', '<i class="sello">Duplicado</i>'); } pics(e); }
  function paint(){
    raf = 0; const m = 260/z, x0 = -x/z - m, y0 = -y/z - m, x1 = (V.clientWidth - x)/z + m, y1 = (V.clientHeight - y)/z + m; let n = 0, more = false;
    if (on.size > 500) for (const i of on){ const t = L[i], w = x1 - x0, h = y1 - y0; if (t.x > x1 + w || t.y > y1 + h || t.x + t.w < x0 - w || t.y + t.h < y0 - h){ els[i].textContent = ''; on.delete(i); } }
    for (let i = 0; i < L.length; i++){ const t = L[i]; if (on.has(i) || t.x > x1 || t.y > y1 || t.x + t.w < x0 || t.y + t.h < y0) continue; if (++n > (lo ? 700 : calm ? 24 : 90)){ more = true; break; } fill(i); } if (more) raf = requestAnimationFrame(paint);
  }
  /* mientras se mueve, la hoja viaja entera; al quedar quieta se vuelve a dibujar nítida */
  const rest = () => { calm = 0; bd.style.willChange = ''; bd.style.setProperty('--z', z); bd.style.setProperty('--iz', 1/z); bd.classList.toggle('far', z <= .5); const l = z <= .25 && L.length > 400; if (l !== lo){ lo = l; for (const i of on) if (L[i].k==='c') on.delete(i); } raf ||= requestAnimationFrame(paint); };
  const go = still => { bd.style.transform = `translate(${x}px,${y}px) scale(${z})`; $('z1').textContent = Math.round(z*100) + '%'; clearTimeout(calm); if (still) return rest(); bd.style.willChange = 'transform'; calm = setTimeout(rest, 140); raf ||= requestAnimationFrame(paint); };
  const lim = () => { const q = D.b[b].b, w = V.clientWidth, h = V.clientHeight; x = clamp(x, 90 - q[2]*z, w - 90 - q[0]*z); y = clamp(y, 90 - q[3]*z, h - 90 - q[1]*z); };
  const zoom = (k, cx = V.clientWidth/2, cy = V.clientHeight/2) => { const n = clamp(k, .08, 3); x = cx - (cx - x)*n/z; y = cy - (cy - y)*n/z; z = n; lim(); go(); };
  const fitZ = () => { const q = D.b[b].b; return clamp(Math.min((V.clientWidth - 48)/(q[2]-q[0]), (V.clientHeight - 100)/(q[3]-q[1])), .08, 1); };
  function all(min){ const q = D.b[b].b, f = fitZ(); z = Math.max(f, min || 0); const w = (q[2]-q[0])*z, h = (q[3]-q[1])*z; x = w > V.clientWidth - 40 ? 20 - q[0]*z : (V.clientWidth - w)/2 - q[0]*z; y = h > V.clientHeight - 40 ? 24 - q[1]*z : (V.clientHeight - 30 - h)/2 - q[1]*z; go(true); }
  function mount(n){
    b = n; const B = D.b[n]; L = B.i; on = new Set(); lo = false; bd.innerHTML = B.g + B.h + L.map((t, i)=>`<div data-i="${i}" role="button" tabindex="0"></div>`).join('') + B.e; els = [...bd.querySelectorAll(':scope > [data-i]')];
    els.forEach((e, i)=>{ e.className = L[i].o; e.setAttribute('style', L[i].s); e.setAttribute('aria-label', L[i].t); if (L[i].k==='c') e.style.minHeight = L[i].h + 'px'; }); if ($('vt')) [...$('vt').children].forEach((e, i)=>e.setAttribute('aria-pressed', i===n)); all(innerWidth < 640 ? .5 : .4);
  }
  if ($('vt')) D.b.forEach((q, i)=>{ const e = document.createElement('button'); e.textContent = q.t; e.onclick = () => mount(i); $('vt').append(e); });
  $('zo').onclick = () => { zoom(z/1.25); go(true); }; $('zi').onclick = () => { zoom(z*1.25); go(true); }; $('z1').onclick = () => { zoom(1); go(true); }; $('za').onclick = () => all();
  addEventListener('resize', ()=>{ lim(); go(); if (!O.hidden && now) now(); });
  V.addEventListener('wheel', e=>{ e.preventDefault(); const r = V.getBoundingClientRect(), m = e.deltaMode ? 30 : 1, wheel = e.deltaMode || (!e.deltaX && Math.abs(e.deltaY) >= 50); if (e.ctrlKey || e.metaKey || (wheel && !e.shiftKey)) return zoom(z*Math.exp(-clamp(e.deltaY*m, -120, 120)*(wheel ? .0018 : .01)), e.clientX - r.left, e.clientY - r.top); x -= (e.shiftKey ? e.deltaY : e.deltaX)*m; if (!e.shiftKey) y -= e.deltaY*m; lim(); go(); }, {passive:false});
  /* un dedo o el mouse recorren; dos dedos acercan */
  const P = new Map(); let moved = false, pinch = null;
  V.addEventListener('pointerdown', e=>{ if (e.button) return; if (!P.size) moved = false; P.set(e.pointerId, {x:e.clientX, y:e.clientY, a:e.clientX, b:e.clientY}); if (P.size===2){ const [p, q] = [...P.values()]; pinch = {d:Math.hypot(p.x-q.x, p.y-q.y) || 1, z}; moved = true; } });
  V.addEventListener('pointermove', e=>{ const p = P.get(e.pointerId); if (!p) return; const dx = e.clientX - p.x, dy = e.clientY - p.y; if (!moved && Math.hypot(e.clientX - p.a, e.clientY - p.b) < (e.pointerType==='mouse' ? 4 : 9)) return; if (!moved){ moved = true; V.classList.add('pan'); } try{ V.setPointerCapture(e.pointerId); }catch(_){}
    p.x = e.clientX; p.y = e.clientY; if (P.size===2 && pinch){ const [s, q] = [...P.values()], r = V.getBoundingClientRect(); x += dx/2; y += dy/2; zoom(pinch.z*Math.hypot(s.x-q.x, s.y-q.y)/pinch.d, (s.x+q.x)/2 - r.left, (s.y+q.y)/2 - r.top); } else if (P.size===1){ x += dx; y += dy; lim(); go(); } });
  const up = e => { P.delete(e.pointerId); if (P.size < 2) pinch = null; if (!P.size) V.classList.remove('pan'); }; V.addEventListener('pointerup', up); V.addEventListener('pointercancel', up); V.addEventListener('dragstart', e=>e.preventDefault());
  V.addEventListener('click', e=>{ if (moved){ e.preventDefault(); e.stopPropagation(); return; } const t = e.target; if (t.closest('.ul')) return; const w = t.closest('.wl[data-c]'); if (w) return card(+w.dataset.c); const i = t.closest('[data-i]'); if (i) open(+i.dataset.i); }, true);
  /* lectura */
  let seq = [], pos = 0, item = -1, trail = [], back = null, now = null, flip = false;
  const order = () => L.map((t, i)=>i).filter(i=>!/\batras\b/.test(L[i].o)).sort((p, q)=>Math.round(L[p].y/110) - Math.round(L[q].y/110) || L[p].x - L[q].x);
  const center = i => { const t = L[i], k = Math.max(z, .5); z = k; x = V.clientWidth/2 - (t.x + t.w/2)*z; y = V.clientHeight/2 - (t.y + t.h/2)*z; lim(); go(true); };
  function fit(f, hi, lo){ const t = f.querySelector('.txt'), ok = () => t.scrollHeight <= t.clientHeight + 1, set = k => f.style.setProperty('--k', k); set(hi); if (ok()) return true; let p = lo, q = hi; for (let i = 0; i < 8; i++){ const m = (p+q)/2; set(m); if (ok()) p = m; else q = m; } set(p); return ok(); }
  const room = () => [Math.min(innerWidth - 24, 660), innerHeight - $('vn').offsetHeight - 60];
  function bar(){ const it = item >= 0 && L[item]; $('np').hidden = $('nn').hidden = seq.length < 2; $('nh').hidden = !it?.n; }
  function show(f){ now = f; if (O.hidden){ O.hidden = false; O._f = document.activeElement; } T.textContent = ''; $('nb').hidden = true; f(); bar(); if (!O.contains(document.activeElement)) $('nx').focus({preventScroll:true}); }
  function drawCard(c){
    const d = D.c[c], [w, h] = room(), W = Math.min(w, h*5/3); $('nb').hidden = !d.b; $('nb').textContent = flip ? 'Ver el frente' : 'Dar vuelta'; T.innerHTML = d.h; const e = T.firstElementChild; e.style.width = W + 'px'; O.setAttribute('aria-label', d.t);
    if (flip && d.b){ const k = mk('v-back', d.b); k.style.cssText = `width:${W}px;height:${Math.min(h, Math.max(W*.6, 220))}px`; k.style.setProperty('--paper', e.style.getPropertyValue('--paper')); e.replaceWith(k); return; }
    const f = e.querySelector('.face'), t = f.querySelector('.txt'), s = parseFloat(e.style.getPropertyValue('--s')) || 1;
    if (!fit(f, 2.2, clamp(15/(W*.024*s), .45, 1.6))){ const need = W*.6 + t.scrollHeight - t.clientHeight + 4; e.classList.add('grow'); e.style.height = Math.min(h, need) + 'px'; }
    const ns = [...e.querySelectorAll('mark[data-note]')].map(m=>`<p>* </p>`); if (ns.length){ const q = mk('v-note', ns.join('')); [...e.querySelectorAll('mark[data-note]')].forEach((m, i)=>q.children[i].append(m.dataset.note)); T.append(q); }
  }
  function drawItem(i){
    const t = L[i], [w, h] = room(), k = Math.min(w/t.w, (h - (t.m >= 0 ? 60 : 0))/t.h, t.k==='f' ? 6 : 2.6), q = mk('v-item'); q.style.cssText = `width:${t.w*k}px;height:${t.h*k}px;--g:${k}`; const e = mk(t.o, t.i); e.setAttribute('style', t.s); e.style.setProperty('--iz', 1/k); q.append(e); pics(q); T.append(q); O.setAttribute('aria-label', t.t);
    if (t.k==='m'){ if (t.m >= 0 && $('m' + t.m)?.textContent){ const u = file(t.m), pdf = / pdf/.test(t.o); if (pdf){ const a = document.createElement('button'); a.className = 'v-act'; a.textContent = 'Abrir el PDF'; a.onclick = () => { if (!window.open(u, '_blank')){ const l = document.createElement('a'); l.href = u; l.download = t.t.replace(/(\.pdf)?$/i, '.pdf'); l.click(); } }; T.append(a); } else { const a = document.createElement('audio'); a.controls = true; a.src = u; T.append(a); } } else T.append(mk('v-note', 'El archivo no viene en esta página.')); }
  }
  const urls = {}; function file(m){ if (urls[m]) return urls[m]; const s = $('m' + m).textContent, c = s.indexOf(','), r = atob(s.slice(c + 1)), a = new Uint8Array(r.length); for (let i = 0; i < r.length; i++) a[i] = r.charCodeAt(i); return urls[m] = URL.createObjectURL(new Blob([a], {type:s.slice(5, s.indexOf(';'))})); }
  /* pilas, sobres y argollas: sus fichas en una bandeja */
  function panel(t, cs, ps, d, k){
    const from = back;
    const f = () => { const p = mk('v-pan'), h = document.createElement('h2'); h.textContent = t; p.append(h); if (d) p.insertAdjacentHTML('beforeend', d); O.setAttribute('aria-label', t); if (!cs.length && !ps.length) p.append(mk('', 'No hay nada adentro.')); const g = mk('v-g'); p.append(g);
      ps.forEach(n=>{ const e = document.createElement('button'), q = D.p[n]; e.className = 'v-p'; e.textContent = q.t; const s = document.createElement('small'); s.textContent = q.no ? 'Cerrado' : q.c.length===1 ? '1 ficha' : q.c.length + ' fichas'; e.append(s); e.onclick = () => pile(n, me); g.append(e); });
      const io = new IntersectionObserver(l=>l.forEach(v=>{ if (!v.isIntersecting) return; io.unobserve(v.target); v.target.innerHTML = D.c[+v.target.dataset.n].h; fit(v.target.querySelector('.face'), 1.8, .5); }), {root:p, rootMargin:'300px'});
      cs.forEach((n, i)=>{ const e = document.createElement('button'); e.dataset.n = n; e.setAttribute('aria-label', D.c[n].t); e.onclick = () => { back = me; seq = cs.map(c=>({c})); pos = i; item = -1; flip = false; show(()=>drawCard(seq[pos].c)); }; g.append(e); io.observe(e); });
      if (k >= 0 && k !== b){ const e = document.createElement('button'); e.className = 'v-act'; e.textContent = 'Ver su corcho'; e.onclick = () => { back = null; close(); mount(k); }; p.append(e); } T.append(p); };
    const me = () => { back = from; seq = []; show(f); }; me();
  }
  function pile(n, from){ const p = D.p[n]; if (p.no) return say('Este sobre quedó cerrado'); back = from || null; panel(p.t, p.c, p.p, p.d, p.k ?? -1); }
  function open(i, keep){
    const t = L[i]; if (t.k==='s' && D.p[t.p].no) return say('Este sobre quedó cerrado'); if (!keep) trail = [i]; back = null; flip = false; item = i;
    if (t.k==='s') return pile(t.p); if (t.k==='r') return panel(t.t, t.l, [], ''); seq = order().filter(j=>!'sr'.includes(L[j].k)).map(j=>({i:j})); pos = seq.findIndex(s=>s.i===i); show(()=>t.k==='c' ? drawCard(t.c) : drawItem(i));
  }
  function card(c){ let n = L.findIndex(t=>t.c===c); if (n < 0) for (let k = 0; k < D.b.length; k++){ const j = D.b[k].i.findIndex(t=>t.c===c); if (j >= 0){ mount(k); n = j; break; } } if (n >= 0){ center(n); return open(n); } back = null; item = -1; seq = []; flip = false; show(()=>drawCard(c)); }
  function step(d){ if (seq.length < 2) return; pos = (pos + d + seq.length) % seq.length; const s = seq[pos]; if (s.i !== undefined){ center(s.i); open(s.i); } else { flip = false; show(()=>drawCard(seq[pos].c)); } }
  function follow(){ if (item < 0) return; let n; for (const j of [item, ...trail.slice().reverse()]) if ((n = (L[j].n || []).find(k=>!trail.includes(k))) !== undefined) break; if (n === undefined){ n = trail[0]===item ? L[item].n[0] : trail[0]; trail = []; } trail.push(n); center(n); open(n, true); }
  function close(){ T.querySelectorAll('audio').forEach(a=>a.pause()); if (back){ const f = back; back = null; return f(); } O.hidden = true; T.textContent = ''; now = null; if (item >= 0){ const e = els[item]; e?.classList.add('spot'); setTimeout(()=>e?.classList.remove('spot'), 1100); e?.focus({preventScroll:true}); } item = -1; }
  $('np').onclick = () => step(-1); $('nn').onclick = () => step(1); $('nh').onclick = follow; $('nx').onclick = close; $('nb').onclick = () => { flip = !flip; show(now); };
  O.addEventListener('click', e=>{ const w = e.target.closest('.wl[data-c]'); if (w) return card(+w.dataset.c); if (e.target===O || e.target===T) close(); });
  /* buscar: el índice se arma la primera vez que hace falta */
  const norm = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); let IX = null; const Q = $('vq'), R = $('vr');
  function index(){ const t = document.createElement('template'), txt = h => { t.innerHTML = h; const f = t.content.querySelector('.txt, .ntext'); return f ? f.textContent : ''; }; IX = D.c.map((c, i)=>{ const s = txt(c.h); return {t:c.t, s, n:norm(c.t + ' ' + s), go:()=>card(i)}; }); D.b.forEach((q, k)=>q.i.forEach((e, i)=>{ if (e.k==='c') return; const s = e.k==='n' ? txt(e.i) : ''; IX.push({t:e.t, s, n:norm(e.t + ' ' + s), go:()=>{ if (k !== b) mount(k); center(i); open(i); }}); })); }
  function find(){ const ws = norm(Q.value.trim()).split(/\s+/).filter(Boolean); R.textContent = ''; R.hidden = !ws.length; if (!ws.length) return; if (!IX) index(); const l = IX.filter(e=>ws.every(w=>e.n.includes(w))); if (!l.length){ const p = document.createElement('p'); p.textContent = 'Nada dice eso.'; R.append(p); return; }
    const at = e => norm(e.t).includes(ws[0]) ? 0 : 1; l.sort((p, q)=>at(p) - at(q)).slice(0, 60).forEach(e=>{ const k = document.createElement('button'), s = document.createElement('small'), i = Math.max(0, norm(e.s).indexOf(ws[0]) - 24); k.textContent = e.t; s.textContent = (i ? '…' : '') + e.s.slice(i, i + 90).replace(/\s+/g, ' '); k.append(s); k.onclick = () => { R.hidden = true; e.go(); }; R.append(k); }); }
  Q.oninput = find; Q.onfocus = () => { if (Q.value) find(); }; addEventListener('pointerdown', e=>{ if (!e.target.closest('#vr, #vq')) R.hidden = true; }, true);
  addEventListener('keydown', e=>{
    if (e.key==='Escape'){ if (!O.hidden) close(); else { R.hidden = true; if (document.activeElement===Q){ Q.value = ''; Q.blur(); } } return; }
    if (e.target===Q){ if (e.key==='Enter') R.querySelector('button')?.click(); if (e.key==='ArrowDown'){ e.preventDefault(); R.querySelector('button')?.focus(); } return; } if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (!O.hidden){ if (e.key==='ArrowRight') step(1); if (e.key==='ArrowLeft') step(-1); if (e.key==='Tab'){ const f = [...O.querySelectorAll('button:not([disabled]):not([tabindex="-1"]), a[href], audio')].filter(q=>q.offsetParent), i = f.indexOf(document.activeElement); if (f.length && (e.shiftKey ? i <= 0 : i===f.length-1)){ e.preventDefault(); f[e.shiftKey ? f.length-1 : 0].focus(); } } return; }
    const m = {ArrowLeft:[80,0], ArrowRight:[-80,0], ArrowUp:[0,80], ArrowDown:[0,-80]}[e.key]; if (m && !e.target.closest('#vr')){ e.preventDefault(); x += m[0]; y += m[1]; lim(); go(); } else if (e.key==='+' || e.key==='=') zoom(z*1.25); else if (e.key==='-') zoom(z/1.25); else if (e.key==='0') all(); else if (e.key==='/'){ e.preventDefault(); Q.focus(); } else if ((e.key==='Enter' || e.key===' ') && e.target.dataset?.i){ e.preventDefault(); open(+e.target.dataset.i); }
  });
  bd.addEventListener('focusin', e=>{ const i = e.target.dataset?.i; if (i===undefined || !e.target.matches(':focus-visible')) return; V.scrollTo(0, 0); const t = L[i]; if (t.x*z + x < 0 || t.y*z + y < 0 || (t.x+t.w)*z + x > V.clientWidth || (t.y+t.h)*z + y > V.clientHeight) center(+i); });
  mount(0);
}


/* ---------- Duplicados: la misma ficha clavada en otro lugar (solo se guarda dónde está) ---------- */
IC.dup = '<svg viewBox="0 0 24 24"><path d="M8 8V4h12v9h-4M4 8h12v11H4zM4 11.500h12"/></svg>';
const copyHTML = c => cardHTML(c).replace(' draggable="true"','').replace('aria-label="Abrir ficha ','aria-label="Duplicado, abrir ficha ').replace(/<\/article>$/, '<i class="sello" aria-hidden="true">Duplicado</i></article>');
function addCopy(cid, x, y, cg, zt=Date.now()){ const o = {id:newId('n'), ref:cid, text:'', scope:bscope(), bx:Math.round(Math.max(0, x)), by:Math.round(Math.max(8, y)), ...(cg ? {cg} : {}), zt, created:Date.now(), updated:Date.now()}; put('n', o); return o.id; }
function dupCard(cid, el){
  if (!S.cards.has(cid)) return; lastRec = 0;
  if (!$('board')){ const h = fview() || $('q').value.trim(); P.view = 'free'; if (Z() < .65) P.zoom = 1; savePrefs(); $('q').value = ''; if (h) history.replaceState(null, '', '#'); render(); }
  const w = $('bwrap'), z = Z(); let x, y, cg;
  if (el){ const r = rectOf(el), o = keyObj(selKey(el)); x = r.x + 34; y = r.y + (o?.ln ? r.h + 70 : 40); cg = o?.ln ? undefined : o?.cg; } else { x = (w.scrollLeft + w.clientWidth/2)/z - BW/2; y = (w.scrollTop + w.clientHeight/2)/z - 80; }
  if (onSheet() && !placedIn(bscope()).has(cid)){ const id = placeCard(cid, x, y, cg); render(); sfx('pin'); toast('Ficha clavada en este corcho', undo); return id; }
  for (let i = 0; i < 40 && boardEls().some(b=>!b.matches('.carton') && Math.abs(b.offsetLeft-x) < 12 && Math.abs(b.offsetTop-y) < 12); i++){ x += 24; y += 28; }
  const id = addCopy(cid, x, y, cg); render(); sfx('paper');
  const n = document.querySelector(`.bi[data-id="${CSS.escape(id)}"]`); if (n){ n.classList.add('spot'); setTimeout(()=>n.classList.remove('spot'), 1400); }
  toast('Duplicado listo. Es la misma ficha: si editás una, cambian las dos', undo);
}
function dupSel(){
  const els = selEls().filter(el=>el.matches('.bi') && !el.querySelector('.pile')); if (!els.length){ toast('Elegí alguna ficha para duplicar'); return; }
  lastRec = 0; const t = Date.now(), ids = els.map((el,i)=>{ const o = keyObj(selKey(el)), r = rectOf(el); return addCopy(o.ref || o.id, r.x + 34, r.y + (o.ln ? r.h + 70 : 40), o.ln ? undefined : o.cg, t+i); });
  SEL.clear(); ids.forEach(id=>SEL.add('n:' + id)); render(); sfx('paper'); toast(ids.length===1 ? '1 duplicado' : `${ids.length} duplicados`, undo);
}
/* al borrar una pila o un fichero: sus corchos pasan a `to`, y las notas, cartones y cordeles del principal quedan en uno aparte con su nombre */
function scopeOut(from, to, name){
  const t = Date.now(), own = ['n','g','l'].flatMap(k=>[...mapOf(k).values()].filter(o=>o.scope===from && !o.ref).map(o=>[k, o])); sheetsAll(from).forEach(x=>put('v', {...x, scope:to, updated:t}));
  if (own.length){ const id = newId('v'); put('v', {id, scope:to, name:String(name || 'Corcho').slice(0, 40), ord:t, created:t, updated:t}); own.forEach(([k,o])=>put(k, {...o, scope:id, updated:t})); }
  [...S.notes.values()].filter(n=>n.scope===from && n.ref).forEach(n=>drop('n', n.id)); return own.length;
}
/* una versión anterior pudo borrar el fichero sin saber que tenía corcho: lo que quedó suelto se recupera */
function scopeFix(){
  if (S.dirty.size || BD || cur){ setTimeout(scopeFix, 20000); return; } undoing = true; const m = new Map(), t = Date.now(); for (const k of ['n','g','l','v']) for (const o of mapOf(k).values()){ const f = o.scope; if (/^f-/.test(f||'') && !allOf(S.files).some(x=>x.id===f)) (m.get(f) || m.set(f, []).get(f)).push([k, o]); }
  m.forEach((l, f)=>{ const id = 'v-' + f; if (l.some(([k])=>k!=='v')) put('v', {id, scope:INBOX, name:'De un fichero', ord:t, created:t, updated:t}); l.forEach(([k, o])=>put(k, {...o, scope:k==='v' ? INBOX : id, updated:t})); }); undoing = false; if (m.size) render();
}
setTimeout(scopeFix, 60000);
function delCopy(id){ lastRec = 0; [...S.threads.values()].filter(t=>t.a===id || t.b===id).forEach(t=>{ dropLabelThreads(t.id); drop('t', t.id); }); const pl = S.notes.get(id)?.pl, rf = S.notes.get(id)?.ref; drop('n', id); render(); sfx('crumple'); const w = S.stacks.has(rf) ? 'pila' : 'ficha'; toast(pl ? `La saqué de este corcho. La ${w} sigue en el tablero` : `Quité el duplicado. La ${w} sigue en su lugar`, undo); }

/* ---------- Varios corchos ---------- */
function setSheet(base, id){ const m = {...(P.sheet||{})}; if (id) m[shKey(base)] = id; else delete m[shKey(base)]; P.sheet = m; savePrefs(); }
const placedIn = sc => new Set([...S.notes.values()].filter(n=>n.ref && n.scope===sc).map(n=>n.ref));
const sheetCards = () => [...placedIn(bscope())].filter(id=>S.cards.has(id) && onB(S.cards.get(id))).map(id=>S.cards.get(id));
function goSheet(id){ if ((id || baseScope())===bscope()) return; closeTMenu(); traceOff(); SEL.clear(); setSheet(baseScope(), id); sfx('paper'); render(); }
function sheetTabs(){
  const b = baseScope(), l = sheetsOf(b), on = bscope();
  if (!l.length) return `<button class="shplus" data-shnew title="Otro corcho para estas fichas, con su propio orden, hilos y cartones">+ Corcho</button>`;
  const tab = (id, name, k) => `<button class="shtab${on===(id||b) ? ' on' : ''}" role="tab" aria-selected="${on===(id||b)}" data-sh="${esc(id)}" style="--r:${(tilt(id||b)*.35).toFixed(2)}deg;--tc:${['#b3261e','#3f6fa8','#4d8a55','#c08a1e','#7a5a9c'][k%5]};z-index:${on===(id||b) ? 30 : 20-k}" title="${esc(name)}"><span>${esc(name)}</span></button>`;
  return `<div class="shtabs" role="tablist" aria-label="Corchos">${tab('', 'Principal', 0)}${l.map((v,i)=>tab(v.id, v.name + (rolledIn(v.id) ? ' (enrollada)' : ''), i+1)).join('')}<button class="shadd" data-shnew aria-label="Nuevo corcho" title="Nuevo corcho"><span>+</span></button></div>`;
}
const shTaken = (n, x) => sheetsOf(baseScope()).some(v=>v.id!==x && norm(v.name).trim()===norm(n).trim()) || norm(n).trim()==='principal' ? 'Ya hay un corcho con ese nombre' : '';
function newSheet(at){ askBoardName('Nombre del corcho nuevo', '', at, v=>{ lastRec = 0; const id = newId('v'), t = Date.now(); put('v', {id, scope:baseScope(), name:v, ord:t, created:t, updated:t}); P.drawFold = false; goSheet(id); }, v=>shTaken(v)); }
function sheetMenu(id, el){
  const v = S.sheets.get(id), r = el.getBoundingClientRect(), l = sheetsOf(baseScope()), i = l.findIndex(x=>x.id===id), ro = {icon:ROLL_IC, label:'Enrollar y guardar en un fichero…', run:()=>rollDlg(id || INBOX)};
  if (!v){ if (baseScope()===INBOX) ctxOpen({clientX:r.left, clientY:r.bottom + 4}, [ro]); return; } if (rolledIn(id)) return rollMenu(id, {clientX:r.left, clientY:r.bottom + 4});
  const swap = j => { const a = l.slice(); a.splice(i, 1); a.splice(j, 0, v); lastRec = 0; a.forEach((x,n)=>put('v', {...x, ord:n+1, updated:Date.now()})); render(); };
  ctxOpen({clientX:r.left, clientY:r.bottom + 4}, [{icon:IC.name, label:'Renombrar…', run:()=>askBoardName('Nombre del corcho', v.name, document.querySelector(`[data-sh="${CSS.escape(id)}"]`) || el, n=>setObj('v', id, {name:n}), n=>shTaken(n, id))},
    ...(i > 0 ? [{icon:IC.left, label:'Mover a la izquierda', run:()=>swap(i-1)}] : []), ...(i < l.length-1 ? [{icon:IC.row, label:'Mover a la derecha', run:()=>swap(i+1)}] : []), ro, '-', {icon:IC.trash, label:'Borrar corcho', danger:true, run:()=>delSheet(id)}]);
}
function delSheet(id){
  lastRec = 0; const ids = new Set(), its = []; for (const k of ['n','g','l']) for (const o of [...mapOf(k).values()]) if (o.scope===id){ ids.add(o.id); its.push([k, o.id]); }
  const all = [...S.threads.values()]; for (let n = -1; n !== ids.size;){ n = ids.size; all.forEach(t=>{ if (ids.has(baseEnd(t.a)) || ids.has(baseEnd(t.b))) ids.add(t.id); }); }
  all.forEach(t=>{ if (ids.has(t.id)) drop('t', t.id); }); its.forEach(([k,x])=>drop(k, x)); drop('v', id); render(); sfx('crumple'); toast('Corcho borrado. Las fichas siguen en su lugar', undo);
}
function placeCard(cid, x, y, cg){ const o = {id:newId('n'), ref:cid, ...(placedIn(bscope()).has(cid) ? {} : {pl:1}), text:'', scope:bscope(), bx:Math.round(Math.max(0, x)), by:Math.round(Math.max(8, y)), ...(cg ? {cg} : {}), zt:Date.now(), created:Date.now(), updated:Date.now()}; put('n', o); return o.id; }
/* un hueco que se vea entero: primero fuera de los cartones, y nunca debajo de la bandeja ni del minimapa */
function spotInView(){
  const w = $('bwrap'), z = Z(), r = w.getBoundingClientRect(), X = w.scrollLeft/z, Y = w.scrollTop/z, R = X + r.width/z, B = Y + (Math.min(r.bottom, innerHeight) - r.top)/z;
  const over = [...document.querySelectorAll('#btools,#mini,#marks,#bring,.sdrawer')].map(e=>e.getBoundingClientRect()).filter(q=>q.width && q.height).map(q=>({x:X + (q.left-r.left)/z, y:Y + (q.top-r.top)/z, w:q.width/z, h:q.height/z}));
  const near = b => b.x < R && b.x+b.w > X && b.y < B && b.y+b.h > Y, els = boardEls().map(e=>({c:e.matches('.carton'), ...rectOf(e)})).filter(near);
  const bs = [...els.filter(b=>!b.c), ...over, ...scopeLines().map(l=>({x:l.x1, y:l.y1-34, w:l.x2-l.x1, h:230})).filter(near)], cs = els.filter(b=>b.c);
  for (const l of cs.length ? [[...bs, ...cs], bs] : [bs]) for (const [sx, sy] of [[GX, 168], [36, 36]]) for (let y = Y+34; y+152 < B; y += sy) for (let x = X+34; x+BW+12 < R; x += sx) if (!l.some(b=>b.x < x+BW+12 && b.x+b.w+12 > x && b.y < y+152 && b.y+b.h+12 > y)) return {x, y};
}
/* primer lugar libre a la vista */
function freeSpot(extra){
  const v = !extra && spotInView(); if (v) return v; extra ||= [];
  const w = $('bwrap'), z = Z(), d = document.querySelector('#bring') || document.querySelector('.sdrawer:not(.fold)'), x0 = w.scrollLeft/z + 34, y0 = w.scrollTop/z + 34, W = Math.max(BW + 40, (w.clientWidth - (d && innerWidth >= 700 ? innerWidth - d.getBoundingClientRect().left + 24 : 0))/z);
  const bs = boardEls().filter(b=>!b.matches('.carton')).map(rectOf).concat(extra, scopeLines().map(l=>({x:l.x1, y:l.y1-34, w:l.x2-l.x1, h:230})));
  for (let y = y0; y < y0 + 6000; y += 168) for (let x = x0; x + BW < x0 + W - 30; x += GX) if (!bs.some(b=>b.x < x+BW+12 && b.x+b.w+12 > x && b.y < y+152 && b.y+b.h+12 > y)) return {x, y}; return {x:x0, y:y0};
}
let DQ = '';
const drawCards = () => { const b = baseScope(), q = norm(DQ.trim()); return (b===INBOX ? [...S.cards.values()].filter(c=>!isArch(c) && !archOf(stackOf(c))) : cardsDeep(b)).filter(c=>!q || norm(c.text + ' ' + (c.code||'')).includes(q)).sort(byOrd); };
function drawerList(){
  const cs = drawCards(), used = placedIn(bscope()), gs = new Map(); cs.forEach(c=>{ const k = homeCard(c); (gs.get(k) || gs.set(k, []).get(k)).push(c); });
  const chip = c => `<div class="mloose${used.has(c.id) ? ' used' : ''}" role="button" tabindex="0" data-id="${esc(c.id)}" title="${used.has(c.id) ? 'Ya está en este corcho. Si la arrastrás otra vez, sale un duplicado' : 'Arrastrala al corcho'}" style="--p:${by(PAPERS,c.paper).hex};--r:${tilt(c.id)*.4}deg">${esc(titleOf(c))}</div>`;
  const q = norm(DQ.trim()), ps = subPiles(baseScope()).filter(p=>!q || norm(p.name).includes(q)), ph = ps.length ? '<h5>Pilas</h5>' + ps.map(p=>`<div class="mloose dpile${used.has(p.id) ? ' used' : ''}" role="button" tabindex="0" data-id="${esc(p.id)}" title="${used.has(p.id) ? 'Ya está en este corcho' : 'Arrastrala al corcho'}" style="--p:#fbfaf4;--r:${tilt(p.id)*.4}deg">${esc(p.name)}</div>`).join('') : '';
  if (!cs.length && !ps.length) return `<p class="dnone">${DQ.trim() ? 'Ninguna ficha dice eso.' : 'Todavía no hay fichas. Con N escribís la primera y queda acá.'}</p>`;
  const b0 = baseScope(), nm = k => b0!==INBOX && k!==b0 ? pathOf(k).slice(pathOf(b0).length).map(stackName).join(' › ') : pathName(k);
  return ph + [...gs].sort((a,b)=>(a[0]===b0 ? -1 : b[0]===b0 ? 1 : nm(a[0]).localeCompare(nm(b[0])))).map(([k,l])=>(gs.size > 1 || ph || k!==b0 ? `<h5>${k===INBOX ? 'Sueltas en el tablero' : k===b0 ? `Sueltas en este ${S.files.has(b0) ? 'fichero' : 'lugar'}` : esc(nm(k))}</h5>` : '') + l.map(chip).join('')).join('');
}
function drawerPanel(){
  if (!onSheet()) return ''; const fold = P.drawFold ?? innerWidth < 700, left = (()=>{ const u = placedIn(bscope()); return drawCards().filter(c=>!u.has(c.id)).length; })();
  return `<aside class="mpanel sdrawer${fold ? ' fold' : ''}" aria-label="Cajón de fichas"><button class="mph" data-dfold aria-expanded="${!fold}">Fichas<svg class="i" viewBox="0 0 24 24"><path d="M7 10l5 5 5-5"/></svg></button><div class="mpb"><input id="drawQ" placeholder="Buscar ficha…" aria-label="Buscar en el cajón" autocomplete="off" value="${esc(DQ)}"><div class="mpl" id="drawL">${drawerList()}</div><button class="tb dall" data-dall${left ? '' : ' hidden'}>${left===1 ? 'Clavar la que falta' : `Clavar las ${left}`}</button></div></aside>`;
}
function placeAll(){
  const u = placedIn(bscope()), cs = drawCards().filter(c=>!u.has(c.id)), ex = []; if (!cs.length) return; lastRec = 0; cs.forEach(c=>{ const q = freeSpot(ex); ex.push({...q, w:BW, h:140}); placeCard(c.id, q.x, q.y); });
  render(); sfx('pin'); toast(cs.length===1 ? 'Ficha clavada' : `${cs.length} fichas clavadas`, undo);
}
function drawerDrag(e, chip){
  const id = chip.dataset.id, w = chip.offsetWidth; let g = null; e.preventDefault(); e.stopPropagation();
  dragWith(e, ev=>{ if (!g){ if (Math.hypot(ev.clientX-e.clientX, ev.clientY-e.clientY) < 5) return; g = chip.cloneNode(true); g.classList.add('mghost'); g.style.width = w + 'px'; document.body.appendChild(g); chip.classList.add('away'); } g.style.left = ev.clientX + 'px'; g.style.top = ev.clientY + 'px'; },
  ev=>{ g?.remove(); chip.classList.remove('away'); if (ev.type==='pointercancel') return; if (!g){ if (S.stacks.has(id)) location.hash = id; else open(id, shown); return; }
    const t = document.elementFromPoint(ev.clientX, ev.clientY), bd = $('board'); if (!bd || !t?.closest('#bwrap')) return; if (S.stacks.has(id) && placedIn(bscope()).has(id)){ toast('Esa pila ya está en este corcho'); return; } lastRec = 0;
    const r = bd.getBoundingClientRect(), x = Math.max(0, (ev.clientX-r.left)/Z() - BW/2), y = Math.max(8, (ev.clientY-r.top)/Z() - 40), nid = placeCard(id, x, y, hostAt(x+BW/2, y+70)?.id); render(); sfx('pin');
    const el = document.querySelector(`.bi[data-id="${CSS.escape(nid)}"]`), h = el && hangAt(el, x, y); if (h){ h.f = lineFit([...lineItems(h.id, el), {el, w:el.offsetWidth, c:h.c, fix:true}], S.lines.get(h.id)); hangUp('n', nid, h); } });
}
$('desk').addEventListener('pointerdown', e=>{ const c = e.target.closest('.sdrawer .mloose'); if (c && !e.button && !BD) drawerDrag(e, c); });
$('desk').addEventListener('click', e=>{
  const t = e.target.closest('[data-sh]'); if (t){ if (t.classList.contains('on')) sheetMenu(t.dataset.sh, t); else goSheet(t.dataset.sh); return; }
  const n = e.target.closest('[data-shnew]'); if (n){ newSheet(n); return; }
  if (e.target.closest('[data-dall]')) placeAll(); else if (e.target.closest('[data-dfold]')){ const pn = e.target.closest('.sdrawer'); P.drawFold = pn.classList.toggle('fold'); pn.querySelector('.mph').setAttribute('aria-expanded', !P.drawFold); savePrefs(); } });
$('desk').addEventListener('contextmenu', e=>{ const t = e.target.closest('[data-sh]'); if (t){ e.preventDefault(); e.stopPropagation(); sheetMenu(t.dataset.sh, t); } });
$('desk').addEventListener('input', e=>{ if (e.target.id==='drawQ'){ DQ = e.target.value; $('drawL').innerHTML = drawerList(); } });
$('desk').addEventListener('keydown', e=>{ if (e.target.id==='drawQ'){ e.stopPropagation(); if (e.key==='Escape') e.target.blur(); } });

/* ---------- Traer ficha: usar acá una ficha o una pila de cualquier otro lugar ---------- */
IC.bring = '<svg viewBox="0 0 24 24"><path d="M3 13v7h18v-7M12 3v11M8 10.500l4 4 4-4"/></svg>';
let BQ = '', BMODE = 'dup', bringT;
const canBring = () => !!$('board') || (!$('lmap') && (!fview() || !!fileV()) && !$('q').value.trim());
const placeOf = (k, o) => { const at = k==='c' ? stackOf(o) : upOf(o.id), f = isArch(o) ? o.file : archOf(k==='c' ? at : o.id), box = f && fileName(f); return (box ? box + (at!==INBOX ? ' › ' : '') : '') + (at===INBOX ? (box ? '' : boardName(BOARD)) : pathName(at)); };
/* lo que ya se ve acá: se señala en lugar de traerlo de nuevo */
function bringHere(){ const b = baseScope(), h = $('board') ? placedIn(bscope()) : new Set(); if (!onSheet()){ S.cards.forEach(c=>{ if (onB(c) && homeCard(c)===b) h.add(c.id); }); subPiles(b).forEach(p=>h.add(p.id)); } return h; }
function bringList(){
  const q = norm(BQ.trim()), ws = q.split(/\s+/).filter(Boolean), here = bringHere(), b = baseScope(), way = new Set(b===INBOX ? [] : pathOf(b)), LIM = 60, out = [];
  const row = (k, o) => { const [t, x] = k==='c' ? split(o.text) : [o.name, o.desc||''], on = here.has(o.id); return `<div class="mloose bfic${k==='s' ? ' dpile' : ''}${on ? ' used' : ''}" role="button" tabindex="0" data-id="${esc(o.id)}" title="${esc(on ? 'Ya está acá: tocá para verla' : (x || t).slice(0, 180))}" style="--p:${k==='c' ? by(PAPERS,o.paper).hex : '#fbfaf4'};--r:${tilt(o.id)*.25}deg"><b>${esc(k==='c' ? titleOf(o) : t)}</b><small>${on ? 'Ya está acá' : esc(placeOf(k, o))}</small></div>`; };
  const cards = [...S.cards.values()], piles = [...S.stacks.values()].filter(p=>p.id!==INBOX && !way.has(p.id));
  if (!ws.length){
    const rec = (P.rec||[]).map(id=>S.cards.get(id)).filter(c=>c && onB(c) && !here.has(c.id)).slice(0, 6), had = new Set(rec.map(c=>c.id));
    const rest = cards.filter(c=>!here.has(c.id) && !had.has(c.id)).sort((x,y)=>(y.updated||0)-(x.updated||0)), ps = piles.filter(p=>!here.has(p.id)).sort((x,y)=>x.name.localeCompare(y.name));
    if (rec.length) out.push('<h5>Las últimas que abriste</h5>', ...rec.map(c=>row('c', c)));
    if (rest.length) out.push(`<h5>${rec.length ? 'Otras fichas' : 'Fichas de otros lugares'}</h5>`, ...rest.slice(0, 24).map(c=>row('c', c)));
    if (rest.length > 24) out.push(`<p class="dnone">Hay ${rest.length - 24} más. Buscalas por texto, número o #etiqueta.</p>`);
    if (ps.length) out.push('<h5>Pilas</h5>', ...ps.slice(0, 24).map(p=>row('s', p)));
    return out.join('') || '<p class="dnone">No hay fichas en otros lugares de este tablero.</p>';
  }
  const hit = t => ws.every(w=>t.includes(w)), cs = search(BQ), ps = piles.filter(p=>hit(norm(p.name))), top = c => ([titleOf(c), ...akaOf(c)].some(t=>hit(norm(t))) ? 0 : 1) + (here.has(c.id) ? 2 : 0), rk = new Map(cs.map(c=>[c.id, top(c)]));
  cs.sort((x,y)=>rk.get(x.id)-rk.get(y.id));
  if (ps.length) out.push('<h5>Pilas</h5>', ...ps.slice(0, 20).map(p=>row('s', p)));
  if (cs.length) out.push(ps.length ? '<h5>Fichas</h5>' : '', ...cs.slice(0, LIM).map(c=>row('c', c)));
  if (cs.length > LIM) out.push(`<p class="dnone">Hay ${cs.length - LIM} más. Escribí otra palabra para afinar.</p>`);
  return out.join('') || '<p class="dnone">Nada de este tablero dice eso.</p>';
}
function bringClose(){ const b = $('bring'); if (!b) return; b.remove(); $('tBring')?.setAttribute('aria-pressed', 'false'); }
function bringPaint(){
  const b = $('bring'); if (!b) return; if (!canBring()) return bringClose(); const bd = !!$('board'), l = $('bringL'), top = l.scrollTop, m = BTAB==='m' && bd; if (!bd) BTAB = 'c'; l.innerHTML = m ? bringMedia() : bringList(); l.scrollTop = top; if (m) thWatch();
  b.querySelector('.sol').hidden = !bd; b.querySelectorAll('[data-bt]').forEach(x=>x.setAttribute('aria-pressed', x.dataset.bt===BTAB)); $('bringQ').placeholder = m ? 'Buscar por nombre o epígrafe…' : 'Buscar en todo el tablero…';
  b.querySelector('.bmode').hidden = !bd; b.querySelectorAll('[data-bm]').forEach(x=>x.setAttribute('aria-pressed', x.dataset.bm===BMODE));
  b.querySelector('.bwhy').textContent = !bd ? 'Se muda a este lugar.' : m ? (BMODE==='dup' ? 'Una copia, con sus propias anotaciones. El archivo se guarda una sola vez.' : 'Sale de donde está y queda solo acá.') : BMODE==='dup' ? 'Queda en los dos lugares: si editás una, cambian las dos.' : 'Sale de donde está y queda solo acá.';
}
function bringOpen(){
  if ($('bring')) return bringClose(); if (!canBring()){ toast('Abrí el tablero, una pila o un fichero para traer fichas ahí'); return; }
  BQ = ''; BMODE = 'dup'; const d = document.createElement('aside'); d.id = 'bring'; d.className = 'mpanel'; d.setAttribute('role', 'dialog'); d.setAttribute('aria-label', 'Traer al corcho'); BTAB = 'c';
  d.innerHTML = `<div class="mph"><span>${$('board') ? 'Traer al corcho' : 'Traer ficha'}</span><button class="bx" aria-label="Cerrar">×</button></div><div class="mpb"><div class="seg sol" role="group" aria-label="Qué traer"><button data-bt="c">Fichas</button><button data-bt="m">Fotos y documentos</button></div><input id="bringQ" placeholder="Buscar en todo el tablero…" aria-label="Buscar ficha o pila" autocomplete="off"><div class="mpl" id="bringL"></div><div class="seg bmode" role="group" aria-label="Cómo traerla"><button data-bm="dup">Duplicado</button><button data-bm="move">Mudar</button></div><p class="bwhy"></p></div>`;
  document.body.appendChild(d); $('tBring')?.setAttribute('aria-pressed', 'true'); bringPaint(); sfx('paper'); if (matchMedia('(hover:hover)').matches) $('bringQ').focus({preventScroll:true});
}
/* at = lugar del corcho donde se soltó; sin at, el primer hueco a la vista */
function bringHereNow(id, at, mode = BMODE, msg){
  if (isMedia(S.notes.get(id))) return mediaHere(id, at);
  const k = S.cards.has(id) ? 'c' : 's', o = mapOf(k).get(id); if (!o || !canBring()) return; const bd = !!$('board'), here = bringHere();
  if (here.has(id) && !at){ if (innerWidth < 700) bringClose(); const el = [...document.querySelectorAll('#desk .bi[data-id], #desk .card[data-id], #desk .pile[data-pile]')].find(e=>e.dataset.id===id || e.dataset.pile===id || S.notes.get(e.dataset.id)?.ref===id); if (el){ el.scrollIntoView({block:'center', inline:'center'}); el.classList.add('spot'); setTimeout(()=>el.classList.remove('spot'), 2200); } return; }
  if (k==='s' && here.has(id)){ toast('Esa pila ya está acá'); return; }
  const base = baseScope(), inside_ = S.files.has(base) ? (k==='c' ? cardsDeep(base).includes(o) : o.file===base) : k==='c' ? (base===INBOX || inside(base, true).has(stackOf(o))) : base===INBOX || inside(base).has(id), q = bd ? at || freeSpot() : null, cg = q && hostAt(q.x + BW/2, q.y + 70)?.id; let key = [k, id]; lastRec = 0;
  if (!bd || mode==='move'){
    if ((k==='c' ? homeCard(o) : homePile(o))!==base && !moveInto([k + ':' + id], base, true)) return;
    if (bd && onSheet()) key = ['n', placeCard(id, q.x, q.y, cg)];
    else if (bd){ const n = mapOf(k).get(id); put(k, {...n, bx:Math.round(Math.max(0, q.x)), by:Math.round(Math.max(8, q.y)), ...(cg ? {cg} : {}), zt:Date.now(), updated:Date.now()}); }
  } else key = ['n', onSheet() && inside_ && (S.files.has(base) || !isArch(o)) ? placeCard(id, q.x, q.y, cg) : addCopy(id, q.x, q.y, cg)];
  render(); sfx(bd ? 'pin' : 'paper');
  const el = bd ? document.querySelector(`.bi[data-id="${CSS.escape(key[1])}"]`) : document.querySelector(k==='c' ? `#desk .card[data-id="${CSS.escape(id)}"]` : `#desk .pile[data-pile="${CSS.escape(id)}"]`);
  const h = at && el && hangAt(el, at.x, at.y); if (h){ h.f = lineFit([...lineItems(h.id, el), {el, w:el.offsetWidth, c:h.c, fix:true}], S.lines.get(h.id)); hangUp(key[0], key[1], h); }
  if (el && !h){ if (!bd) el.scrollIntoView({block:'nearest'}); el.classList.add('spot'); setTimeout(()=>el.classList.remove('spot'), 1600); }
  const f = k==='c'; toast(msg ? msg : key[0]==='n' ? (S.notes.get(key[1])?.pl ? `${f ? 'Ficha' : 'Pila'} clavada en este corcho` : f ? 'Traje un duplicado. Si editás una, cambian las dos' : 'Traje la pila. También sigue en su lugar') : `${f ? 'Ficha mudada' : 'Pila mudada'} a ${stackName(base)}`, undo);
  if (innerWidth < 700) bringClose(); else bringPaint();
}
function bringDrag(e, chip){
  const id = chip.dataset.id, w = chip.offsetWidth; let g = null; e.preventDefault(); e.stopPropagation(); if (e.pointerType==='mouse') $('bringQ').blur();
  dragWith(e, ev=>{ if (!g){ if (Math.hypot(ev.clientX-e.clientX, ev.clientY-e.clientY) < 5) return; g = chip.cloneNode(true); g.classList.add('mghost'); g.style.width = w + 'px'; document.body.appendChild(g); chip.classList.add('away'); } g.style.left = ev.clientX + 'px'; g.style.top = ev.clientY + 'px'; },
  ev=>{ g?.remove(); chip.classList.remove('away'); if (ev.type==='pointercancel') return; if (!g) return bringHereNow(id);
    const t = document.elementFromPoint(ev.clientX, ev.clientY), bd = $('board'); if (!t || t.closest('#bring')) return; if (!bd){ if (t.closest('#desk')) bringHereNow(id); return; } if (!t.closest('#bwrap')) return;
    const r = bd.getBoundingClientRect(); bringHereNow(id, {x:Math.max(0, (ev.clientX-r.left)/Z() - BW/2), y:Math.max(8, (ev.clientY-r.top)/Z() - 40)}); });
}
document.addEventListener('pointerdown', e=>{ const c = e.target.closest?.('#bring :is(.mloose, .th)'); if (c && !e.button && !BD) bringDrag(e, c); });
document.addEventListener('click', e=>{ if (e.target.closest('[data-bring]')){ bringOpen(); return; } if (!e.target.closest('#bring')) return; const m = e.target.closest('[data-bm]'), tb = e.target.closest('[data-bt]'); if (tb){ BTAB = tb.dataset.bt; BQ = $('bringQ').value = ''; $('bringL').scrollTop = 0; bringPaint(); } else if (m){ BMODE = m.dataset.bm; bringPaint(); } else if (e.target.closest('.bx')) bringClose(); });
document.addEventListener('input', e=>{ if (e.target.id!=='bringQ') return; BQ = e.target.value; clearTimeout(bringT); bringT = setTimeout(()=>{ if ($('bringL')){ $('bringL').innerHTML = BTAB==='m' ? bringMedia() : bringList(); $('bringL').scrollTop = 0; if (BTAB==='m') thWatch(); } }, S.cards.size > 800 ? 120 : 0); });
document.addEventListener('keydown', e=>{ const b = $('bring'); if (!b) return; const on = b.contains(e.target); if (e.key==='Escape' && (on || ((!cur || DOCK) && !$('ctx') && !document.querySelector('.lightbox, .descpop, .sheetbox')))){ e.preventDefault(); e.stopPropagation(); bringClose(); return; }
  if (!on) return; const rows = [...b.querySelectorAll('.mloose, .th')], i = rows.indexOf(e.target);
  if (e.key==='ArrowDown' || e.key==='ArrowUp'){ e.preventDefault(); const n = i + (e.key==='ArrowDown' ? 1 : -1); (n < 0 ? $('bringQ') : rows[Math.min(n, rows.length-1)])?.focus(); }
  else if (e.key==='Enter' || (e.key===' ' && i >= 0)){ const id = (i >= 0 ? rows[i] : e.target.id==='bringQ' && rows.find(x=>!x.classList.contains('used')))?.dataset?.id; if (id){ e.preventDefault(); bringHereNow(id); } }
  if (!e.ctrlKey && !e.metaKey) e.stopPropagation(); }, true);
addEventListener('hashchange', ()=>setTimeout(bringPaint, 0));
$('tBring').onclick = () => bringOpen();

/* ---------- Fotos, PDF y audios en varias pizarras ---------- */
/* Una copia es otra nota con el mismo archivo: el archivo se guarda una sola vez y no se borra al sacar una de las copias */
const COPY_IC = '<svg viewBox="0 0 24 24"><rect x="8" y="8" width="12" height="12" rx="1"/><path d="M16 8V4H4v12h4"/></svg>', isMedia = n => !!(n?.img || n?.file), fileKey = n => n?.img?.id || n?.img?.src || n?.file?.id;
const wsOf = o => o.ws || MAIN, mediaName = n => n.text?.trim() || n.file?.name || (n.img ? 'Foto' : n.file?.kind==='pdf' ? 'Documento' : 'Audio');
const corkName = (b, sc = INBOX) => { const v = S.sheets.get(sc), l = v ? [v.name] : []; for (let x = v ? v.scope : sc, i = 0; x && x!==INBOX && i < 20; i++){ const p = S.stacks.get(x) || S.files.get(x); if (!p) break; l.unshift(p.name); x = p.up; } return [boardName(b), ...l].join(' › '); };
/* todos los corchos: el principal de cada tablero, sus otros corchos y las pilas que ya usan el suyo */
function corks(){
  const out = [], used = new Set(); ['notes','cartons','lines'].forEach(k=>allOf(S[k]).forEach(o=>used.add(o.scope || INBOX))); allOf(S.sheets).forEach(v=>used.add(v.scope));
  for (const {id:b} of boards()){ const at = sc=>out.push({b, sc, name:corkName(b, sc)}), shs = sc=>allOf(S.sheets).filter(v=>wsOf(v)===b && v.scope===sc && !(v.file && allOf(S.files).some(f=>f.id===v.file))).sort((x, y)=>(x.ord??x.created)-(y.ord??y.created)).forEach(v=>at(v.id));
    at(INBOX); shs(INBOX); allOf(S.stacks).filter(p=>p.id!==INBOX && wsOf(p)===b && !isArch(p) && used.has(p.id)).sort((x, y)=>LXC.compare(x.name, y.name)).forEach(p=>{ at(p.id); shs(p.id); });
    allOf(S.files).filter(f=>wsOf(f)===b && used.has(f.id)).sort((x, y)=>LXC.compare(x.name, y.name)).forEach(f=>{ at(f.id); shs(f.id); }); }
  return out;
}
const isAt = (n, c) => wsOf(n)===c.b && (n.scope || INBOX)===c.sc, others = n => allOf(S.notes).filter(o=>o.id!==n.id && fileKey(o)===fileKey(n));
/* la copia lleva encuadre, epígrafe, chinches y dibujos; no los hilos ni el cartón donde estaba */
function copyNote(n, c, q){
  const {cg, ln, clip, lk, ...o} = structuredClone(n), id = newId('n'), t = Date.now(); let x = q ? q.x : n.x, y = q ? q.y : n.y;
  if (!q) for (let i = 0; i < 60 && allOf(S.notes).some(m=>isAt(m, c) && Math.abs(m.x - x) < 24 && Math.abs(m.y - y) < 24); i++){ x += 34; y += 26; }
  put('n', {...o, id, ws:c.b, scope:c.sc, x:Math.max(0, Math.round(x)), y:Math.max(8, Math.round(y)), zt:t, created:t, updated:t}); return id;
}
function moveNote(id, c, q){
  const n = S.notes.get(id), ids = new Set([id]), all = allOf(S.threads), goes = e => ids.has(baseEnd(e)); for (let k = -1; k !== ids.size;){ k = ids.size; all.forEach(t=>{ if (goes(t.a) && goes(t.b)) ids.add(t.id); }); }
  all.forEach(t=>{ if (ids.has(t.id)) put('t', {...t, ws:c.b, updated:Date.now()}); else if (goes(t.a) || goes(t.b)) drop('t', t.id); });
  put('n', {...n, ws:c.b, scope:c.sc, cg:undefined, ...(q ? {x:Math.max(0, Math.round(q.x)), y:Math.max(8, Math.round(q.y))} : {}), zt:Date.now(), updated:Date.now()});
}
const hereCork = () => ({b:BOARD, sc:bscope()}), spotNote = id => { const el = document.querySelector(`#board .sticky[data-n="${CSS.escape(id)}"]`); if (!el) return; el.scrollIntoView({block:'nearest', inline:'nearest'}); el.classList.add('spot'); setTimeout(()=>el.classList.remove('spot'), 1600); };
function goNote(id){ const n = S.notes.get(id); if (!n) return; document.querySelector('.lightbox')?.closeLb?.(); if (wsOf(n)!==BOARD) switchBoard(wsOf(n)); jumpTo('n', id); }
let USEM = 'dup';
function useMenu(id, at){
  const n = S.notes.get(id), l = corks(), oth = [n, ...others(n)], ok = '<svg viewBox="0 0 24 24"><path d="M5 12l5 5 9-10"/></svg>', mode = (m, label)=>({icon:USEM===m ? ok : '', label, run:()=>{ USEM = m; useMenu(id, at); }});
  ctxOpen(at, [mode('dup', 'Pegar una copia'), mode('move', 'Mudarla'), '-', ...l.filter(c=>!isAt(n, c)).map(c=>({icon:IC.box, label:c.name, key:oth.some(o=>isAt(o, c)) ? 'ya está' : '', run:()=>{ lastRec = 0; const mv = USEM==='move', to = mv ? (moveNote(id, c), id) : copyNote(n, c); USEM = 'dup'; render(); sfx('pin'); toast(`${mv ? 'Mudada' : 'Copia pegada'} en «${c.name}»`, ()=>goNote(to), 'Ir'); }})), ...(l.length < 2 ? [{icon:IC.plus, label:'Nuevo tablero…', run:()=>askBoardName('Nombre del tablero nuevo', '', {getBoundingClientRect:()=>({left:at.clientX, bottom:at.clientY, width:0})}, v=>{ put('b', {id:'b-' + Date.now().toString(36) + Math.random().toString(36).slice(2,6), name:v, created:Date.now(), updated:Date.now()}); render(); useMenu(id, at); })}] : [])]);
}
const whereMenu = (n, at) => ctxOpen(at, others(n).map(o=>({icon:IC.find, label:corkName(wsOf(o), o.scope || INBOX), run:()=>goNote(o.id)})));
const mediaRows = (n, e) => { if (!isMedia(n)) return []; const k = others(n).length; return [{icon:COPY_IC, label:'Copiar', key:'Ctrl C', run:()=>copyNow([n.id])}, {icon:IC.box, label:'Usar en otra pizarra', key:'›', run:()=>{ USEM = 'dup'; useMenu(n.id, e); }}, ...(k ? [{icon:IC.find, label:`Dónde más está (${k})`, key:'›', run:()=>whereMenu(n, e)}] : []), '-']; };
/* copiar y pegar entre corchos: lo elegido o lo que está bajo el mouse */
let CLIP = null, CLIPN = null; const PTR = {x:-1, y:-1};
addEventListener('pointermove', e=>{ PTR.x = e.clientX; PTR.y = e.clientY; }, {passive:true});
const canCopy = n => n && !n.ref && !n.ring;
function copyNow(ids){ CLIPN = ids; let ok = false; try{ ok = document.execCommand('copy'); }catch(e){} if (CLIPN){ CLIPN = null; clipSet(ids); CLIP.any = true; } }
function clipSet(ids){ const l = ids.map(i=>S.notes.get(i)).filter(canCopy).map(n=>structuredClone(n)); CLIP = {l, txt:l.map(mediaName).join('\n')}; toast(l.length===1 ? `Copiado: ${mediaName(l[0]).slice(0, 40)}. Pegalo en cualquier corcho con Ctrl+V` : `${l.length} cosas copiadas. Pegalas en cualquier corcho con Ctrl+V`); }
document.addEventListener('copy', e=>{
  let ids = CLIPN; CLIPN = null;
  if (!ids){ if (!$('board') || cur || /INPUT|TEXTAREA/.test(document.activeElement?.tagName) || document.activeElement?.isContentEditable || String(getSelection()) || document.querySelector('.lightbox')) return;
    ids = [...SEL].filter(k=>k[0]==='n').map(k=>k.slice(2)); if (!ids.length){ const h = document.elementFromPoint(PTR.x, PTR.y)?.closest?.('#board .sticky'); if (h) ids = [h.dataset.n]; } }
  ids = ids.filter(i=>canCopy(S.notes.get(i))); if (!ids.length) return; e.preventDefault(); clipSet(ids); e.clipboardData?.setData('text/plain', CLIP.txt || ' ');
});
function clipPaste(e){
  if (!CLIP || !(CLIP.any || (e.clipboardData?.getData('text/plain') || '')===(CLIP.txt || ' '))) return false; e.preventDefault();
  const w = $('bwrap').getBoundingClientRect(), bd = $('board').getBoundingClientRect(), inn = document.elementFromPoint(PTR.x, PTR.y)?.closest?.('#bwrap'), f = inn ? {x:(PTR.x - bd.left)/Z() - 60, y:(PTR.y - bd.top)/Z() - 40} : freeSpot(), x0 = Math.min(...CLIP.l.map(n=>n.x)), y0 = Math.min(...CLIP.l.map(n=>n.y));
  lastRec = 0; const ids = CLIP.l.map(n=>copyNote(n, hereCork(), {x:f.x + n.x - x0, y:f.y + n.y - y0})); render(); sfx('pin'); spotNote(ids[0]); toast(ids.length===1 ? 'Pegué una copia. El archivo se guarda una sola vez'.slice(0, isMedia(CLIP.l[0]) ? 99 : 15) : `Pegué ${ids.length} copias`, undo); return true;
}
/* pestaña «Fotos y documentos» de Traer: un archivo por miniatura, agrupados por corcho */
let BTAB = 'c'; const TH = new Map(), THQ = []; let thOn = 0, thIO = null;
const AUD = '<svg width="110" height="40" viewBox="0 0 120 44"><circle cx="18" cy="22" r="13" fill="#7a5a2a"/><path d="M14 15l11 7-11 7z" fill="#f3e6bd"/><path d="M42 16v12M50 10v24M58 18v8M66 6v32M74 14v16M82 9v26M90 17v10M98 12v20M106 19v6" stroke="#6b4f24" stroke-width="3" stroke-linecap="round"/></svg>';
function bringMedia(){
  const ws = norm(BQ.trim()).split(/\s+/).filter(Boolean), h = hereCork(), seen = new Map(), g = new Map(), LIM = 160;
  for (const n of allOf(S.notes).filter(isMedia).sort((a, b)=>(b.updated||0)-(a.updated||0))){ const k = fileKey(n), was = seen.get(k); if (!was || (isAt(n, h) && !isAt(was, h))) seen.set(k, n); }
  let hit = [...seen.values()]; if (ws.length) hit = hit.filter(n=>{ const t = norm([n.text, n.file?.name, ...(n.ink||[]).map(x=>x.k==='t' && x.v), ...(n.pins||[]).map(p=>p.v)].filter(Boolean).join(' ')); return ws.every(w=>t.includes(w)); });
  const more = hit.length - LIM; hit.slice(0, LIM).forEach(n=>{ const k = isAt(n, h) ? '' : corkName(wsOf(n), n.scope || INBOX); (g.get(k) || g.set(k, []).get(k)).push(n); });
  const th = n => { const on = isAt(n, h), nm = mediaName(n), u = n.img ? TH.get(fileKey(n)) : THUMBS.get(n.file.id); return `<div class="th${n.file ? n.file.kind==='pdf' ? ' pdf ' + pdfForm(n.file) : ' au' : ''}${on ? ' used' : ''}" role="button" tabindex="0" data-id="${esc(n.id)}" title="${esc(on ? 'Ya está acá: tocá para verla' : nm)}" style="--r:${(tilt(n.id)*.5).toFixed(2)}deg;${n.file?.kind==='pdf' ? pdfVars(n.file) : ''}">${n.file?.kind==='pdf' && !u ? '<em>PDF</em>' : ''}<i${n.img && !u ? ` data-th="${esc(fileKey(n))}"` : ''}${u ? ` style="background:url('${u}') center ${n.file ? 'top' : ''}/cover"` : ''}>${n.file && n.file.kind!=='pdf' ? AUD : ''}</i><b>${esc(nm)}</b>${on ? '<s>Ya está acá</s>' : ''}</div>`; };
  const grp = (k, l) => `<h5>${esc(k || 'En este corcho')}</h5><div class="gr">${l.map(th).join('')}</div>`, own = g.get(''); g.delete('');
  return [...g].sort((a, b)=>LXC.compare(a[0], b[0])).map(x=>grp(...x)).join('') + (own ? grp('', own) : '') + (more > 0 ? `<p class="dnone">Hay ${more} más. Buscalas por nombre o epígrafe.</p>` : '') || `<p class="dnone">${ws.length ? 'Ninguna foto ni documento se llama así.' : 'Todavía no hay fotos, PDF ni audios en ningún corcho.'}</p>`;
}
/* miniaturas chicas, de a dos y solo las que se ven */
function thWatch(){ thIO?.disconnect(); const r = $('bringL'); if (!r) return; thIO = new IntersectionObserver(l=>l.forEach(x=>{ if (x.isIntersecting){ thIO.unobserve(x.target); THQ.push(x.target); thNext(); } }), {root:r, rootMargin:'120px'}); r.querySelectorAll('[data-th]').forEach(e=>thIO.observe(e)); }
async function thNext(){
  if (thOn > 1) return; const el = THQ.shift(); if (!el) return; if (!el.isConnected) return thNext(); thOn++; const k = el.dataset.th;
  try{ if (!TH.has(k)){ const b = await fetch(/^(data|blob|https?):|\//.test(k) ? k : DC.fileUrl(k)).then(r=>{ if (!r.ok) throw 0; return r.blob(); }), im = await createImageBitmap(b, {resizeWidth:260, resizeQuality:'medium'}), c = document.createElement('canvas'); c.width = im.width; c.height = im.height; c.getContext('2d').drawImage(im, 0, 0); im.close(); TH.set(k, c.toDataURL('image/jpeg', .8)); }
    el.style.background = `url('${TH.get(k)}') center/cover`; }catch(e){ el.classList.add('no'); }
  thOn--; thNext();
}
function mediaHere(id, at){
  const n = S.notes.get(id), h = hereCork(); if (!n || !$('board')) return; if (isAt(n, h) && !at){ if (innerWidth < 700) bringClose(); return spotNote(id); }
  const q = at || freeSpot(), mv = BMODE==='move'; lastRec = 0; let to = id; if (mv) moveNote(id, h, q); else to = copyNote(n, h, q);
  render(); sfx('pin'); spotNote(to); toast(mv ? `Traje «${mediaName(n)}». Ya no está en ${corkName(wsOf(n), n.scope || INBOX)}` : `Traje una copia de «${mediaName(n)}»`, undo); if (innerWidth < 700) bringClose(); else bringPaint();
}

/* ---------- Argolla: junta las fichas de una o varias etiquetas ---------- */
/* Es una nota con ring:{t:[etiquetas], all:1}. No guarda fichas: muestra las que hoy tienen la etiqueta, estén donde estén.
   Por equipo: P.ringo {id: desde qué ficha se ve el abanico}; si está, la argolla está abierta */
const RING_N = 7, ringOpen = id => !XV && P.ringo?.[id] !== undefined, tagKey = r => r.t.join(r.all ? '+' : ' ');
const tagFix = v => { const s = String(v).toLowerCase().replace(/^#+/, '').replace(/[^\p{L}\p{N}_-]+/gu, '-').replace(/^-+|-+$/g, ''); return s && '#' + s; };
/* el filtro de etiqueta: una sola, varias con espacio (cualquiera) o con + (todas) */
const tagPass = (c, k) => { const g = lxI(c).g; return !g.length ? false : k.includes('+') ? k.split('+').every(x=>g.includes(x)) : k.split(' ').some(x=>g.includes(x)); };
const ringCards = n => { const k = tagKey(n.ring); return [...S.cards.values()].filter(c=>tagPass(c, k) && !isArch(c) && !archOf(stackOf(c)) && (!XV || XV.ring(c))).sort((a, b)=>LXC.compare(titleOf(a), titleOf(b))); };
const tagCount = () => { const m = new Map(); for (const c of S.cards.values()) if (!isArch(c) && !archOf(stackOf(c))) lxI(c).g.forEach(g=>m.set(g, (m.get(g)||0) + 1)); return [...m].sort((a, b)=>LXC.compare(a[0], b[0])); };
const RING_SVG = (() => { const x = 101, y = 56, cx = x-15, cy = y-20, r = 25, m = d => `<path d="${d}" stroke="#4d4a47" stroke-width="6"/><path d="${d}" stroke="#b9b5ae" stroke-width="4"/><path d="${d}" transform="translate(-.6,-.8)" stroke="#fff" stroke-opacity=".85" stroke-width="1.3"/>`, all = `M${cx-r},${cy}a${r},${r} 0 1 1 ${2*r},0a${r},${r} 0 1 1 ${-2*r},0`;
  return [`<svg class="rsv" aria-hidden="true"><g fill="none" stroke-linecap="round"><path d="${all}" transform="translate(2,5)" stroke="#0007" stroke-width="6"/>${m(all)}</g></svg>`, `<svg class="rsv" aria-hidden="true"><g fill="none" stroke-linecap="round">${m(`M${x},${y}A${r},${r} 0 0 1 ${cx-20},${cy+15}`)}<path d="M${x-36},${y-6}q-9,12 -13,27" stroke="#d9c79a" stroke-width="1.8"/><path d="M${x-36},${y-6}q-4,14 -13,27" stroke="#b79f6b" stroke-width="1.4"/></g></svg>`]; })();
function ringInner(n){
  const l = ringCards(n), on = ringOpen(n.id) && l.length > 0, top = Math.max(0, l.length - RING_N), at = on ? Math.min(P.ringo[n.id], top) : 0, see = on ? l.slice(at, at + RING_N) : l.slice(0, 6).reverse(), k = see.length, hi = n.y < 120, st = k > 1 ? Math.min(19, (hi ? 78 : 95)/(k-1)) : 0, a0 = k===1 ? 0 : hi ? -14 : -44, T = [0, 2, -1, 4, -2.5, 6];
  const card = (c, i) => { const [t, b] = split(c.text); return `<div class="rc${isDevil(c.text) ? ' devil' : ''}" data-rc="${esc(c.id)}"${on ? ` role="button" tabindex="0" aria-label="${esc(titleOf(c))}"` : ''} style="--a:${(on ? a0 + i*st : T[k-1-i]).toFixed(1)}deg;--c:${by(PAPERS, c.paper).hex}"><h4>${esc(t || 'Sin título')}</h4><p>${on || i===k-1 ? esc(b.replace(/\[\[|\]\]/g, '').slice(0, 110)) : ''}</p><u></u></div>`; };
  const name = n.ring.t.join(' '), sm = l.length===1 ? '1 ficha' : `${nf(l.length)} fichas`;
  return `${RING_SVG[0]}${see.map(card).join('')}${RING_SVG[1]}<button class="et" title="${esc(n.ring.t.length > 1 ? `${name}: ${n.ring.all ? 'las que tienen todas' : 'las que tienen alguna'}` : name)}" aria-expanded="${on}"><b${n.ring.t[0].length > 8 ? ` style="font-size:${Math.max(10.5, 134/n.ring.t[0].length).toFixed(1)}px"` : ''}>${esc(n.ring.t[0])}</b>${n.ring.t.length > 1 ? `<b>${n.ring.t.length > 2 ? `y ${n.ring.t.length-1} más` : (n.ring.all ? '+ ' : 'o ') + esc(n.ring.t[1])}</b>` : ''}<small>${sm}</small></button>${ppin(n)}
    ${on ? `<div class="rbar">${top ? `<button class="fch" data-rt="-1" aria-label="Anteriores"${at ? '' : ' disabled'}>‹</button><em>${at+1} a ${at+k} de ${nf(l.length)}</em><button class="fch" data-rt="1" aria-label="Siguientes"${at < top ? '' : ' disabled'}>›</button>` : ''}<button class="fch" data-rv="list">Ver en el índice</button><button class="fch" data-rv="map">Ver en el mapa</button><button class="fch" data-re>+ Etiqueta</button></div>` : ''}`;
}
const ringHTML = n => `<div class="sticky ring pinend${ringOpen(n.id) ? ' open' : ''}" data-n="${esc(n.id)}" style="left:${n.x}px;top:${n.y}px;--r:0deg">${ringInner(n)}</div>`;
const ringEl = id => document.querySelector(`.sticky.ring[data-n="${CSS.escape(id)}"]`);
function ringPaint(id){ const el = ringEl(id), n = S.notes.get(id); if (!el || !n?.ring) return; el.innerHTML = ringInner(n); el.classList.toggle('open', ringOpen(id)); }
function ringToggle(id, on = !ringOpen(id)){ const m = {...(P.ringo||{})}; if (on && !ringCards(S.notes.get(id)).length){ toast('Todavía no hay fichas con esa etiqueta. Soltale una encima'); return; } if (on) m[id] = 0; else delete m[id]; P.ringo = m; savePrefs(); ringPaint(id); if (on) ringEl(id)?.classList.add('abre'); sfx('paper'); }
function ringTurn(id, d){ const n = S.notes.get(id), top = ringCards(n).length - RING_N, at = Math.max(0, Math.min(top, (P.ringo?.[id]||0) + d)); if (top <= 0 || at===P.ringo[id]) return; P.ringo = {...P.ringo, [id]:at}; savePrefs(); ringPaint(id); ringEl(id)?.classList.remove('abre'); }
/* un clic: cerrada, se abre; abierta, una ficha se abre y la etiqueta la cierra */
function ringTap(id, t){ const c = ringOpen(id) && t?.closest?.('[data-rc]'); if (c) open(c.dataset.rc, ringCards(S.notes.get(id)).map(x=>x.id)); else ringToggle(id); }
function ringGo(id, v){ const n = S.notes.get(id); LX.extra = null; HERE = null; CF = ''; lxSet({cf:'', mk:null, sv:false, nc:false, tg:tagKey(n.ring)}); if (v==='map') setMap(); else { P.view = 'list'; savePrefs(); if (location.hash.slice(1)) location.hash = ''; else render(); } }
/* menú de etiquetas; done recibe la elegida */
function pickTag(at, had, done, extra = []){
  const l = tagCount(), ok = '<svg viewBox="0 0 24 24"><path d="M5 12l5 5 9-10"/></svg>', other = {icon:IC.plus, label:'Otra etiqueta…', run:()=>askBoardName('Etiqueta', '#', {getBoundingClientRect:()=>({left:at.clientX, bottom:at.clientY, width:0})}, v=>done(tagFix(v)), v=>tagFix(v) ? '' : 'Usá letras o números')};
  if (!l.length && !had.length) return other.run(); ctxOpen(at, [...l.map(([g, n])=>({icon:had.includes(g) ? ok : '', label:g, key:String(n), run:()=>done(g)})), ...had.filter(g=>!l.some(x=>x[0]===g)).map(g=>({icon:ok, label:g, key:'0', run:()=>done(g)})), '-', other, ...extra]);
}
function newRing(tags, all, at){
  if (!$('board')){ const h = fview() || $('q').value.trim(); P.view = 'free'; lxReset(); if (Z() < .65) P.zoom = 1; savePrefs(); $('q').value = ''; if (h) history.replaceState(null, '', '#'); render(); }
  const w = $('bwrap'), z = Z(), W = w.clientWidth/z, H = w.clientHeight/z, bs = boardEls().filter(b=>!b.matches('.carton')).map(rectOf); let q = at;
  if (!q){ const X = w.scrollLeft/z, Y = w.scrollTop/z; for (let y = Y + 30; !q && y < Y + H - 200; y += 70) for (let x = X + 20; !q && x < X + W - 330; x += 70) if (!bs.some(b=>b.x < x+330 && b.x+b.w > x && b.y < y+210 && b.y+b.h > y)) q = {x, y}; q ||= {x:X + Math.max(0, W/2 - 160), y:Y + Math.max(20, H/2 - 120)}; }
  const id = newId('n'), t = Date.now(); lastRec = 0; put('n', {id, scope:bscope(), text:'', hold:'pin', ring:{t:tags, ...(all && tags.length > 1 ? {all:1} : {})}, x:Math.round(Math.max(0, q.x)), y:Math.round(Math.max(8, q.y)), zt:t, created:t, updated:t}); render(); sfx('pin');
  const el = ringEl(id); if (el){ el.scrollIntoView({block:'nearest', inline:'nearest'}); el.classList.add('spot'); setTimeout(()=>el.classList.remove('spot'), 1600); } return id;
}
function ringTags(id, at){
  const n = S.notes.get(id), set = r => { lastRec = 0; put('n', {...S.notes.get(id), ring:r, updated:Date.now()}); if (P.ringo?.[id]) P.ringo[id] = 0; ringPaint(id); };
  pickTag(at, n.ring.t, g=>{ const has = n.ring.t.includes(g), t = has ? n.ring.t.filter(x=>x!==g) : [...n.ring.t, g]; if (!t.length){ toast('La argolla necesita al menos una etiqueta'); return; } set({t, ...(n.ring.all && t.length > 1 ? {all:1} : {})}); },
    n.ring.t.length > 1 ? ['-', {icon:IC.box, label:n.ring.all ? 'Juntar las que tengan alguna' : 'Solo las que tengan todas', run:()=>set({t:n.ring.t, ...(n.ring.all ? {} : {all:1})})}] : []);
}
/* soltar una ficha encima le escribe la etiqueta al final; la ficha no se mueve */
function ringUnder(e, it){ const k = it.dataset.k, r = k==='c' ? it.dataset.id : k==='n' && S.notes.get(it.dataset.id)?.ref; if (!S.cards.has(r)) return null; for (const x of document.elementsFromPoint(e.clientX, e.clientY)){ if (!x.closest('#desk')) return null; const b = x.closest('.bi, .sticky'); if (b && b!==it) return b.matches('.ring') ? b : null; } return null; }
function ringAdd(rid, cid){
  const r = S.notes.get(rid)?.ring, c = S.cards.get(cid); if (!r || !c) return render(); const g = lxI(c).g, add = r.all ? r.t.filter(x=>!g.includes(x)) : r.t.some(x=>g.includes(x)) ? [] : [r.t[0]];
  if (!add.length){ toast(`«${titleOf(c)}» ya está en esa argolla`); return render(); }
  const [t, b] = split(c.text), last = b.slice(b.lastIndexOf('\n') + 1), nb = b + (!b || /\s$/.test(b) ? '' : /^(#[\p{L}\p{N}_-]+\s*)+$/u.test(last) ? ' ' : '\n') + add.join(' '), text = join(t, nb);
  if (len(text) > MAX){ toast(`No entra: «${titleOf(c)}» pasaría de ${MAX} caracteres. No cambié nada`); return render(); }
  lastRec = 0; put('c', {...c, text, updated:Date.now()}); lastRec = 0; render(); sfx('pin'); toast(`Le puse ${add.join(' ')} a «${titleOf(c)}»`, undo);
}
$('desk').addEventListener('click', e=>{ const el = e.target.closest('.sticky.ring'); if (!el) return; const id = el.dataset.n, b = e.target.closest('.rbar button'); if (b){ if (b.dataset.rt) ringTurn(id, +b.dataset.rt * RING_N); else if (b.dataset.rv) ringGo(id, b.dataset.rv); else { const r = b.getBoundingClientRect(); ringTags(id, {clientX:r.left, clientY:r.bottom + 6}); } } else if (!e.detail && e.target.closest('.et')) ringTap(id); });
$('desk').addEventListener('keydown', e=>{ const c = e.target.closest?.('.ring [data-rc]'); if (c && (e.key==='Enter' || e.key===' ')){ e.preventDefault(); ringTap(c.closest('.ring').dataset.n, c); } });
$('desk').addEventListener('wheel', e=>{ const el = !e.ctrlKey && !e.metaKey && e.target.closest('.ring.open'); if (!el || !e.target.closest('[data-rc], .rbar') || !el.querySelector('[data-rt]')) return; e.preventDefault(); const t = performance.now(); if (t - (ringTurn.t||0) < 60) return; ringTurn.t = t; ringTurn(el.dataset.n, e.deltaY > 0 ? 1 : -1); }, {passive:false});
$('addRing').onclick = () => { const r = $('tAdd').getBoundingClientRect(); pickTag({clientX:r.left, clientY:r.top - 60}, [], g=>newRing([g])); };

/* ---------- Mapa de vínculos ---------- */
/* Cuentan los [[enlaces]] y los vínculos del dorso; los hilos del corcho no. MG es el grafo de lo que se ve y MV el estado de la vista.
   Por equipo: P.mp (lugares movidos a mano), P.mapNear (cerca: 0 = todo), P.mapGrp ('p' pila, 'g' etiqueta), P.mapFold. Los filtros son los del índice */
const MAP_IC = '<svg class="i" viewBox="0 0 24 24"><rect x="9" y="9.5" width="6" height="5" rx=".6"/><rect x="3.5" y="3.5" width="4.5" height="3.6" rx=".6"/><rect x="16" y="17" width="4.5" height="3.5" rx=".6"/><path d="M8 7l2 2.5M14.4 14.5l2.4 2.5"/></svg>';
const MV = {key:null, x:0, y:0, z:1, pos:new Map(), gp:null, gmv:new Map(), groups:[], focus:null, hand:false, sel:null, next:null, path:null, tab:'s', cs:[], el:new Map(), lit:null, line:null, nb:0, sig:'', tt:0, raf:0};
let MG = null;
const mapOn = () => P.view==='map' && !!$('lmap'), mapWide = () => innerWidth >= 900 && innerHeight >= 620, mpos = id => (MV.gp || MV.pos).get(id);
const mapDocks = () => !!$('lmap') && mapWide() && !MV.path && S.cards.has(MV.sel);
function setMap(id){
  if (P.view!=='map') P.mapBack = P.view;
  if (cur && !DOCK) close(); P.view = 'map'; savePrefs(); MV.focus = MV.sel = id || null; MV.path = null; MV.key = null; if (id && S.cards.has(id)) HERE = {id, v:'map'}; $('q').value = '';
  const f = fileV(), h = id ? (f && cardsDeep(f).includes(S.cards.get(id)) ? f : '') : fview() && !f ? '' : location.hash.slice(1);
  if (location.hash.slice(1) !== h) location.hash = h; else render();
}
/* cada línea sabe por qué existe: by = quién nombra a la otra con [[ ]], back = unidas en el dorso */
function mapGraph(cs){
  const ids = new Set(cs.map(c=>c.id)), E = new Map(), adj = new Map();
  const add = (a, b, back) => { if (a===b || !ids.has(a) || !ids.has(b)) return; const k = a < b ? a+'|'+b : b+'|'+a; let e = E.get(k);
    if (!e){ E.set(k, e = {a, b, by:new Set(), back:false}); for (const [x, y] of [[a, b], [b, a]]){ let m = adj.get(x); if (!m) adj.set(x, m = new Map()); m.set(y, e); } }
    if (back) e.back = true; else e.by.add(a); };
  cs.forEach(c=>{ (c.links||[]).forEach(o=>add(c.id, o, true)); if (c.text.includes('[[')) citesOf(c).forEach(o=>add(c.id, o)); });
  return {ids, edges:[...E.values()], adj, nodes:cs.filter(c=>adj.has(c.id)), loose:cs.filter(c=>!adj.has(c.id))};
}
const mapFs = g => 12 + Math.min(g, 9) * 1.1;
const mapSize = c => { const f = mapFs(MG.adj.get(c.id).size), t = titleOf(c).slice(0,40); return {w:Math.min(f*11, Math.max(f*5, t.length*f*.64 + f*1.6)), h:f*(t.length*.64 > 9.4 ? 4.2 : 3)}; };
/* pares cercanos: con pocas fichas van todos; con muchas, solo los de cuadros vecinos */
function mapPairs(N, R, fn){
  const n = N.length; if (n <= 300){ for (let i = 0; i < n; i++) for (let j = i+1; j < n; j++) fn(i, j); return; }
  const B = new Map(), W = 1e5; N.forEach((o,i)=>{ const k = Math.floor(o.x/R)*W + Math.floor(o.y/R), l = B.get(k); if (l) l.push(i); else B.set(k, [i]); });
  for (const [k, l] of B){ for (let i = 0; i < l.length; i++) for (let j = i+1; j < l.length; j++) fn(l[i], l[j]); for (const d of [1, W, W+1, W-1]){ const m = B.get(k+d); if (m) for (const i of l) for (const j of m) fn(i, j); } }
}
/* acomodo por fuerzas: siempre da el mismo resultado para las mismas fichas. Las que ya tenían lugar no se corren por una nueva */
function mapLayout(G){
  const n = G.nodes.length; if (!n) return;
  const ix = new Map(G.nodes.map((c,i)=>[c.id,i])), saved = P.mp || {};
  const N = G.nodes.map((c,i)=>{ const p = saved[c.id] || MV.pos.get(c.id), a = i*2.39996, r = 70*Math.sqrt(i+.5);
    return {id:c.id, x:p ? p[0] : r*Math.cos(a)*1.3, y:p ? p[1] : r*Math.sin(a), fix:!!saved[c.id], old:!!p, ...mapSize(c)}; });
  const fresh = N.filter(o=>!o.old).length; if (!fresh){ N.forEach(o=>MV.pos.set(o.id, [o.x,o.y])); return; }
  const few = fresh < n && fresh <= Math.max(3, n*.2) && N.some(o=>MV.pos.has(o.id));
  if (few) N.forEach((o,i)=>{ if (o.old){ o.fix = true; return; } const l = [...G.adj.get(o.id).keys()].map(x=>N[ix.get(x)]).filter(x=>x.old || x.fix); if (!l.length) return;
    let bx = 0, by = 0, best = 1e9; const mx = l.reduce((a,x)=>a+x.x, 0)/l.length, my = l.reduce((a,x)=>a+x.y, 0)/l.length; // el hueco más cercano a sus vecinas
    for (let r = l.length > 1 ? 0 : 130; r < 1600 && best===1e9; r += 60) for (let k = 0; k < 16; k++){ const a = k*.3927 + .5, x = mx + r*Math.cos(a)*1.25, y = my + r*Math.sin(a); if (N.some(q=>q!==o && (q.old || q.fix) && Math.abs(q.x-x) < (q.w+o.w)/2+26 && Math.abs(q.y-y) < (q.h+o.h)/2+34)) continue; const d = l.reduce((s,q)=>s+Math.hypot(q.x-x, q.y-y), 0) + Math.hypot(x, y)*.05; if (d < best){ best = d; bx = x; by = y; } }
    if (best < 1e9){ o.x = bx; o.y = by; o.fix = true; } });
  else {
  const S0 = N.map(o=>({...o})), D = G.edges.map(e=>[ix.get(e.a), ix.get(e.b)]), rounds = n > 1000 ? 90 : n > 250 ? 140 : 320, L = 112, far = n > 300 ? 420 : 1095, fx = new Float64Array(n), fy = new Float64Array(n);
  // se prueban varios arranques y queda el que menos hilos cruza
  let best = null; const tries = n < 40 ? 14 : n < 90 ? 5 : 1;
  for (let tr = 0; tr < tries && best?.score !== 0; tr++){
  N.forEach((o,i)=>{ Object.assign(o, S0[i]); if (tr && !o.old){ const a = tr*2.1 + i*(1.3 + tr*.37); const r = 60*Math.sqrt(i+.5); o.x = r*Math.cos(a)*1.3; o.y = r*Math.sin(a); } });
  for (let it = 0; it < rounds; it++){
    const T = 46 * (1 - it/rounds) + 1; fx.fill(0); fy.fill(0);
    mapPairs(N, far, (i, j)=>{ let dx = N[i].x-N[j].x || .1*(i-j), dy = (N[i].y-N[j].y)*1.35 || .1; const d2 = Math.max(80, dx*dx + dy*dy); if (d2 > far*far) return; const f = L*L*1.25/d2; dx *= f; dy *= f; fx[i] += dx; fy[i] += dy; fx[j] -= dx; fy[j] -= dy; });
    for (const [a,b] of D){ const dx = N[a].x-N[b].x, dy = N[a].y-N[b].y, f = Math.hypot(dx,dy)/L; fx[a] -= dx*f; fy[a] -= dy*f; fx[b] += dx*f; fy[b] += dy*f; }
    if (n*D.length < 40000 && it > rounds*.6) for (let i = 0; i < n; i++) for (const [a,b] of D){ if (a===i || b===i) continue; // que ninguna quede sobre un hilo ajeno
      const A = N[a], B = N[b], ux = B.x-A.x, uy = B.y-A.y, t = ((N[i].x-A.x)*ux + (N[i].y-A.y)*uy) / (ux*ux + uy*uy || 1); if (t < .08 || t > .92) continue;
      let px = N[i].x-A.x-ux*t, py = N[i].y-A.y-uy*t; const q = Math.hypot(px,py) || 1; if (q > 85) continue; if (q < 2){ px = -uy; py = ux; } const f = (85-q)*1.6/(Math.hypot(px,py)||1); fx[i] += px*f; fy[i] += py*f; fx[a] -= px*f/2; fy[a] -= py*f/2; fx[b] -= px*f/2; fy[b] -= py*f/2; }
    for (let i = 0; i < n; i++){ if (N[i].fix) continue; fx[i] -= N[i].x*.3; fy[i] -= N[i].y*.62; const m = Math.hypot(fx[i],fy[i]) || 1, s = Math.min(m, T)/m; N[i].x += fx[i]*s; N[i].y += fy[i]*s; }
  }
  for (let it = 0; it < 60; it++){ let hit = false;
    mapPairs(N, 260, (i, j)=>{ const a = N[i], b = N[j], ox = (a.w+b.w)/2 + 26 - Math.abs(a.x-b.x), oy = (a.h+b.h)/2 + 30 - Math.abs(a.y-b.y); if (ox <= 0 || oy <= 0 || (a.fix && b.fix)) return; hit = true;
      const wa = a.fix ? 0 : b.fix ? 1 : .5; if (ox < oy){ const s = a.x < b.x ? -1 : 1; a.x += s*ox*wa; b.x -= s*ox*(1-wa); } else { const s = a.y < b.y ? -1 : 1; a.y += s*oy*wa; b.y -= s*oy*(1-wa); } });
    if (!hit) break; }
  const score = tries > 1 ? mapScore(N, D) : 0; if (!best || score < best.score) best = {score, at:N.map(o=>[o.x, o.y])};
  }
  N.forEach((o,i)=>{ [o.x, o.y] = best.at[i]; });
  }
  N.forEach(o=>MV.pos.set(o.id, [Math.round(o.x), Math.round(o.y)]));
}
function mapScore(N, D){
  let k = 0; const side = (p, q, r) => (q.x-p.x)*(r.y-p.y) - (q.y-p.y)*(r.x-p.x);
  D.forEach(([a,b], i)=>{ const A = N[a], B = N[b];
    for (let j = i+1; j < D.length; j++){ const [c,d] = D[j]; if (a===c || a===d || b===c || b===d) continue; if (side(A,B,N[c])*side(A,B,N[d]) < 0 && side(N[c],N[d],A)*side(N[c],N[d],B) < 0) k += 2; }
    N.forEach((o, m)=>{ if (m===a || m===b) return; for (let t = .1; t < .95; t += .1){ const x = A.x+(B.x-A.x)*t, y = A.y+(B.y-A.y)*t; if (Math.abs(x-o.x) < o.w/2+6 && y > o.y-14 && y < o.y+o.h+4){ k += 3; break; } } }); });
  return k;
}
/* agrupadas sobre cartones: es solo otra forma de mirar, no cambia pilas ni lugares. Adentro conservan su orden del mapa, para cruzar menos hilos */
function mapGroups(G){
  const m = new Map(), tag = P.mapGrp==='g'; G.nodes.forEach(c=>{ const k = tag ? lxI(c).g[0] || '' : stackOf(c), l = m.get(k); if (l) l.push(c); else m.set(k, [c]); });
  const gs = MV.groups = [...m].map(([k, l])=>({k, l, name:tag ? k || 'Sin etiqueta' : stackName(k), at:new Map()})).sort((a, b)=>(tag && (!a.k - !b.k)) || b.l.length - a.l.length || LXC.compare(a.name, b.name));
  for (const g of gs){ const n = g.l.length, cols = Math.max(1, Math.ceil(Math.sqrt(n*1.35))), z = g.l.map(mapSize), cw = Math.max(...z.map(o=>o.w)) + 52, ch = Math.max(...z.map(o=>o.h)) + 58, rows = Math.ceil(n/cols);
    const l = g.l.slice().sort((a, b)=>MV.pos.get(a.id)[1] - MV.pos.get(b.id)[1]); for (let r = 0; r < rows; r++){ const row = l.slice(r*cols, (r+1)*cols).sort((a, b)=>MV.pos.get(a.id)[0] - MV.pos.get(b.id)[0]), off = (cols - row.length)/2; row.forEach((c, i)=>g.at.set(c.id, [off + i, r + (i%2 ? .17 : 0)])); }
    g.w = Math.max(230, cols*cw + 44); g.h = rows*ch + 58 + (cols > 1 ? 12 : 0); g.cw = (g.w - 44)/cols; g.ch = ch; }
  const W = Math.max(...gs.map(g=>g.w), Math.sqrt(gs.reduce((a, g)=>a + (g.w+80)*(g.h+90), 0))*1.35); let y = 0, row = [], x = 0; MV.gp = new Map();
  const flush = () => { const w = x - 80; row.forEach(g=>{ g.x -= w/2; g.at.forEach(([c, r], id)=>MV.gp.set(id, MV.gmv.get(id) || [Math.round(g.x + 22 + (c+.5)*g.cw), Math.round(g.y + 46 + r*g.ch)])); }); y += Math.max(...row.map(g=>g.h)) + 90; row = []; x = 0; };
  for (const g of gs){ if (row.length && x + g.w > W) flush(); g.x = x; g.y = y; x += g.w + 80; row.push(g); } flush();
}
function mapHTML(cs){
  MV.cs = cs; const G = MG = mapGraph(cs); mapLayout(G); MV.gp = null; MV.groups = []; if (P.mapGrp && G.nodes.length) mapGroups(G);
  const node = c => { const g = G.adj.get(c.id).size, [x,y] = mpos(c.id), r = 15 + Math.min(g,12)*1.5;
    return `<div class="mnode" role="button" tabindex="0" data-id="${esc(c.id)}" aria-label="${esc(titleOf(c))}, ${g} ${g===1?'vínculo':'vínculos'}" style="left:${x}px;top:${y}px;--fs:${mapFs(g)}px;--r:${tilt(c.id)*.7}deg;--p:${by(PAPERS,c.paper).hex}"><span>${esc(titleOf(c))}</span><b style="width:${r}px;height:${r}px">${g}</b></div>`; };
  const box = (g, i) => `<div class="carton m-kraft mgr" data-mgr="${i}" style="left:${g.x}px;top:${g.y}px;width:${g.w}px;height:${g.h}px;--r:${tilt(g.name)*.15}deg"><i class="gpin tl"></i><i class="gpin tr"></i><i class="gpin bl"></i><i class="gpin br"></i><button class="rot" data-mg="${i}" aria-haspopup="true"><span>${esc(g.name)}</span><s>${nf(g.l.length)}</s></button></div>`;
  const none = G.nodes.length ? '' : `<div class="mnone"><h2>${cs.length ? 'Todavía no hay vínculos' : 'Todavía no hay fichas'}</h2><p>${cs.length ? 'Escribí [[ dentro de una ficha para nombrar otra, o arrastrá una suelta sobre otra.' : 'Cuando escribas algunas y las enlaces, acá vas a ver cómo se conectan.'}</p></div>`;
  return `<div class="lmap${MV.path ? ' busca' : ''}${G.nodes.length > 250 ? ' muchas' : ''}" id="lmap"><div class="mworld" id="mworld">${MV.groups.map(box).join('')}<svg class="msvg" id="msvg" aria-hidden="true"></svg>${G.nodes.map(node).join('')}</div>${none}
    <div class="mbar mw mui" id="mbar" role="toolbar" aria-label="Filtros"></div><aside class="mpanel mui${(P.mapFold ?? innerWidth < 700) ? ' fold' : ''}" id="mpanel" aria-label="Fichas sin unir"></aside></div>`;
}
/* ---- costado: sueltas y las que se nombran sin estar unidas ---- */
const mapPass = c => !lxFiltered() || cardPass(c);
function mapBar(){ const b = $('mbar'); if (b) b.innerHTML = fbarIn(); }
/* la misma barra de filtros en tarjetas, corcho y mapa */
const fbarIn = so => { const c = fChips(); return `<button class="fch all" data-f="0" aria-pressed="${!lxFiltered()}">Todas</button>${so ? c.so : ''}${c.cf}${c.tg}${c.mk}${c.dt}${c.sv}${c.nc}${$('q').value.trim() && !qIn() ? '' : c.fl}`; };
const fbar = so => `<div class="mbar mw mui fbar${so ? ' enfila' : ''}" id="fbar" role="toolbar" aria-label="${so ? 'Orden y filtros' : 'Filtros'}">${fbarIn(so)}</div>`;
function mapPanel(keep){
  const pn = $('mpanel'); if (!pn) return; const top = keep && pn.querySelector('.mpl')?.scrollTop || 0, fold = pn.classList.contains('fold'), miss = missList(), s = MV.tab==='s', nl = MG.loose.length, f = lxFiltered();
  const lit = c => (!f || cardPass(c)) && (!SQ.on || SQ.cards.has(c.id)), loose = f || SQ.on ? [...MG.loose.filter(lit), ...MG.loose.filter(c=>!lit(c))] : MG.loose, first = MV.sel && loose.findIndex(c=>c.id===MV.sel); if (first > 0) loose.unshift(...loose.splice(first, 1));
  pn.innerHTML = `<div class="mtabs" role="group" aria-label="Qué mostrar"><button class="fch" data-mt="s" aria-pressed="${s}">Sueltas (${nf(nl)})</button><button class="fch" data-mt="m" aria-pressed="${!s}">Te faltan${MISS.ready ? ` (${nf(miss.length)})` : ''}</button><button class="mfold" data-mfold aria-expanded="${!fold}" aria-label="${fold ? 'Desplegar' : 'Plegar'}"><svg class="i" viewBox="0 0 24 24"><path d="M7 10l5 5 5-5"/></svg></button></div>
    <div class="mpb"><p>${s ? nl ? 'Todavía no se conectan con otra ficha. Arrastrá una sobre el mapa para unirlas.' : 'Ninguna: todas las fichas están conectadas.' : miss.length ? 'Estas fichas nombran a otra, pero todavía no están unidas.' : MISS.ready ? 'Ninguna: las que se nombran ya están unidas.' : 'Buscando…'}</p>${(s ? nl : miss.length) ? '<div class="mpl"></div>' : ''}</div>`;
  const box = pn.querySelector('.mpl'); if (!box) return; const l = s ? loose : miss, one = s ? c=>`<div class="mloose${!lit(c) ? ' lejos' : ''}${c.id===MV.sel ? ' sel' : ''}" role="button" tabindex="0" data-id="${esc(c.id)}" style="--p:${by(PAPERS,c.paper).hex};--r:${tilt(c.id)*.4}deg">${esc(titleOf(c))}</div>` : missHTML;
  let n = 0; const more = () => { if (n >= l.length) return; box.insertAdjacentHTML('beforeend', l.slice(n, n+60).map(one).join('')); n += 60; }; more(); while (top && n < l.length && box.scrollHeight < top + 600) more();
  box.scrollTop = top; box.onscroll = () => { if (box.scrollTop + box.clientHeight > box.scrollHeight - 300) more(); };
}
function mapFold(){ const pn = $('mpanel'); P.mapFold = pn.classList.toggle('fold'); savePrefs(); mapPanel(true); }
/* "Te faltan": busca en el texto los títulos y alias de las demás. Va por ratitos libres y solo relee las fichas que cambiaron */
const MISS = {sig:null, names:new Map(), done:new WeakMap(), job:0, ready:false};
const missIdle = window.requestIdleCallback ? f => requestIdleCallback(f, {timeout:500}) : f => setTimeout(f, 40), missStop = window.requestIdleCallback ? id => cancelIdleCallback(id) : id => clearTimeout(id);
/* como norm(), pero sin cambiar el largo: así lo encontrado sirve como lugar en el texto */
const fold = s => String(s).replace(/[^\x00-\x7f]/g, ch=>{ const n = norm(ch); return n.length===1 ? n : ch; }).replace(/[A-Z]+/g, x=>x.toLowerCase());
function missNames(){
  const m = new Map(), sig = [];
  for (const c of S.cards.values()) for (const [n, ak] of [[split(c.text)[0], false], ...akaOf(c).map(a=>[a, true])]){ const f = fold(n.trim()); if (f.length < 3 || f.length > 60 || /^\d+$|[\[\]]/.test(f)) continue; const w = f.match(/^[\p{L}\p{N}]+/u)?.[0]; if (!w) continue; const l = m.get(w), o = [f, c.id, ak]; if (l) l.push(o); else m.set(w, [o]); sig.push(f, c.id); }
  const k = sig.join('\u0001'); if (k===MISS.sig) return; m.forEach(l=>l.sort((a, b)=>b[0].length - a[0].length)); MISS.sig = k; MISS.names = m; MISS.done = new WeakMap(); MISS.ready = false;
}
function missScan(c){
  let r = MISS.done.get(c); if (r) return r; r = []; const b = split(c.text)[1], word = /[\p{L}\p{N}]/u;
  if (b){ const f = fold(b), seen = new Set(), skip = [...b.matchAll(/\[\[[^\]\n]*\]\]|https?:\/\/\S+|#[\p{L}\p{N}_-]+/gu)].map(m=>[m.index, m.index + m[0].length]); let end = 0, k = 0;
    for (const m of f.matchAll(/[\p{L}\p{N}]+/gu)){ const i = m.index; if (i < end) continue; while (skip[k] && skip[k][1] <= i) k++; if (skip[k] && skip[k][0] <= i) continue;
      const h = MISS.names.get(m[0])?.find(([n])=>f.startsWith(n, i) && !word.test(f[i + n.length] || ' ') && !(skip[k] && skip[k][0] < i + n.length)); if (!h) continue; end = i + h[0].length; if (h[1]!==c.id && !seen.has(h[1])){ seen.add(h[1]); r.push({id:h[1], s:i, e:end, ak:h[2]}); } } }
  MISS.done.set(c, r); return r;
}
function missRun(){
  missStop(MISS.job); let i = -1; const cs = MV.cs;
  const step = () => { if (!$('lmap') || cs!==MV.cs) return; const t = performance.now(); if (i < 0){ missNames(); i = 0; } while (i < cs.length && performance.now() - t < 7) missScan(cs[i++]); if (i < cs.length) MISS.job = missIdle(step); else { const was = MISS.ready ? MISS.shown : -1; MISS.ready = true; if (missList().length!==was) mapPanel(true); } };
  MISS.job = missIdle(step);
}
function missList(){
  const out = [], seen = new Set(), f = lxFiltered(); if (MISS.sig!==null) for (const c of MV.cs) for (const h of MISS.done.get(c) || []){ const k = c.id < h.id ? c.id + '|' + h.id : h.id + '|' + c.id; if (seen.has(k) || !MG.ids.has(h.id) || MG.adj.get(c.id)?.has(h.id) || c.nolk?.includes(h.id)) continue; if (f && !cardPass(c) && !cardPass(S.cards.get(h.id))) continue; seen.add(k); out.push({c, h}); }
  MISS.shown = out.length; return out;
}
/* la oración donde está lo nombrado, sin corchetes */
function quoteAt(t, s, e, tag){
  const L = 44, clean = x => esc(x.replace(/\[\[|\]\]/g, '').replace(/\s+/g, ' ')); let a = Math.max(t.lastIndexOf('\n', s-1), t.lastIndexOf('. ', s-1) + (t.lastIndexOf('. ', s-1) < 0 ? 0 : 1)) + 1, z = t.slice(e).search(/[.!?](\s|$)|\n/); z = z < 0 ? t.length : e + z + (t[e+z]==='\n' ? 0 : 1); let pre = '', post = '';
  if (s - a > L){ a = t.indexOf(' ', s - L) + 1; if (a <= 0 || a > s) a = s - L; pre = '…'; } if (z - e > L){ const y = t.lastIndexOf(' ', e + L); z = y > e ? y : e + L; post = '…'; }
  return `${pre}${clean(t.slice(a, s)).replace(/^ /, '')}<${tag}>${clean(t.slice(s, e))}</${tag}>${clean(t.slice(e, z)).replace(/ $/, '')}${post}`;
}
const missHTML = ({c, h}) => { const o = S.cards.get(h.id); return `<div class="sug" data-a="${esc(c.id)}" data-b="${esc(h.id)}" style="--r:${tilt(c.id + h.id)*.25}deg"><b data-mgo="${esc(c.id)}">${esc(titleOf(c))}</b><q>${quoteAt(split(c.text)[1], h.s, h.e, 'mark')}${h.ak ? ' <small>(alias)</small>' : ''}</q><div><button class="kr" data-mj title="Unir con ${esc(titleOf(o))}"><span>Unir con ${esc(titleOf(o))}</span></button><button class="no" data-mn aria-label="No unir con ${esc(titleOf(o))}">No</button></div></div>`; };
/* cambia una o dos fichas de una vez, y el cartelito de deshacer las deja como estaban */
function mapPut(list, msg){
  if (cur) commit(); const was = list.map(([id])=>S.cards.get(id)); lastRec = 0; list.forEach(([id, p])=>put('c', {...S.cards.get(id), ...p, updated:Date.now()})); lastRec = 0; render();
  toast(msg, ()=>{ lastRec = 0; list.forEach(([id, p], i)=>{ const n = S.cards.get(id); if (!n) return; const back = {...n, updated:Date.now()}; for (const k in p){ if (was[i][k]===undefined) delete back[k]; else back[k] = was[i][k]; } put('c', back); }); lastRec = 0; render(); });
}
function mapTie(a, b, why){
  const c = S.cards.get(a), o = S.cards.get(b); if (!c || !o || a===b) return; if (MG.adj.get(a)?.has(b)){ toast('Esas dos ya están unidas'); return; }
  sfx('pin'); mapPut([[a, {links:[...new Set([...(c.links||[]), b])]}]], (why || '') + `«${titleOf(c)}» y «${titleOf(o)}» quedaron unidas`);
}
function missJoin(a, b){
  if (cur) commit(); const c = S.cards.get(a), h = c && missScan(c).find(x=>x.id===b); if (!h) return; const [t, x] = split(c.text), w = x.slice(h.s, h.e);
  if (len(c.text) + 4 > MAX) return mapTie(a, b, 'Los corchetes no entraban: las uní en el dorso. '); if (resolveLink(w)?.id!==b) return mapTie(a, b);
  const m = x.slice(0, h.s) + '[[' + x.slice(h.s), n = m.slice(0, h.e + 2) + ']]' + m.slice(h.e + 2); sfx('pin');
  mapPut([[a, {text:join(t, n), ...(c.marks?.length ? {marks:shiftMarks(shiftMarks(c.marks, x, m), m, n)} : {})}]], `«${titleOf(c)}» quedó unida con «${titleOf(S.cards.get(b))}»`);
}
/* cortar: saca los corchetes y deja la palabra, o quita el vínculo del dorso */
function mapCut(from, to, back){
  if (cur) commit(); const c = S.cards.get(from), o = S.cards.get(to); if (!c || !o) return; sfx('snip');
  if (back) return mapPut([[from, to], [to, from]].filter(([x, y])=>S.cards.get(x).links?.includes(y)).map(([x, y])=>[x, {links:S.cards.get(x).links.filter(z=>z!==y)}]), 'Cortaste el vínculo del dorso');
  let [t, b] = split(c.text), marks = c.marks; const strip = (s, at) => { for (;;){ const m = [...s.matchAll(WL_RE)].find(m=>resolveLink(m[1])?.id===to); if (!m) return s; const i = m.index, z = i + m[0].length, y = s.slice(0, z-2) + s.slice(z), n = y.slice(0, i) + y.slice(i+2); if (at) marks = shiftMarks(shiftMarks(marks, s, y), y, n); s = n; } };
  t = strip(t); b = strip(b, true); mapPut([[from, {text:join(t, b), ...(marks ? {marks} : {})}]], `Cortaste el enlace a «${titleOf(o)}». La palabra queda`);
}
/* ---- hilos ---- */
const mapHilo = d => `<path d="${d}" transform="translate(2,6)" stroke="#0000004d" stroke-width="2.8"/><path d="${d}" stroke="color-mix(in srgb, #d0241a 60%, #000)" stroke-width="3"/><path d="${d}" stroke="#d0241a" stroke-width="2.1"/><path d="${d}" stroke="color-mix(in srgb, #d0241a 45%, #fff)" stroke-width="1" stroke-dasharray="2 3" stroke-linecap="round" opacity=".8"/>`;
const mapD = e => { const a = mpos(e.a), b = mpos(e.b), A = {x:a[0], y:a[1]}, B = {x:b[0], y:b[1]}; e.g = [A, ctrl(A, B, .3), B]; return sag(A, B, .3); };
function mapEdges(){
  const sv = $('msvg'); if (!sv || !MG) return;
  sv.innerHTML = MG.edges.map(e=>`<g data-a="${esc(e.a)}" data-b="${esc(e.b)}" fill="none">${mapHilo(mapD(e))}</g>`).join('') + '<path id="mhint" fill="none" stroke="#ffcf8a" stroke-width="2.4" stroke-dasharray="7 7"/>';
  MG.edges.forEach((e,i)=>{ e.el = sv.children[i]; e.far = e.on = false; });
}
/* la línea que pasa por ese punto de la pantalla; se mide con cuentas, sin un trazo invisible por cada una */
function mapLineAt(cx, cy){
  const r = $('lmap').getBoundingClientRect(), x = (cx - r.left - MV.x)/MV.z, y = (cy - r.top - MV.y)/MV.z, T = (TOUCH ? 16 : 9)/MV.z; let hit = null, best = T;
  for (const e of MG.edges){ if (e.far) continue; const [a, c, b] = e.g; if (x < Math.min(a.x, b.x) - T || x > Math.max(a.x, b.x) + T || y < Math.min(a.y, b.y) - T || y > Math.max(a.y, b.y, c.y) + T) continue;
    let px = a.x, py = a.y; for (let i = 1; i <= 14; i++){ const t = i/14, u = 1-t, qx = u*u*a.x + 2*u*t*c.x + t*t*b.x, qy = u*u*a.y + 2*u*t*c.y + t*t*b.y, vx = qx-px, vy = qy-py, k = Math.max(0, Math.min(1, ((x-px)*vx + (y-py)*vy)/(vx*vx + vy*vy || 1))), d = Math.hypot(x - px - vx*k, y - py - vy*k); if (d < best){ best = d; hit = e; } px = qx; py = qy; } }
  return hit;
}
function mapOver(e){ if (MV.line===e) return; MV.line?.el?.classList.toggle('on', !!MV.line.on || MV.line.a===MV.lit || MV.line.b===MV.lit); MV.line = e; e?.el.classList.add('on'); $('lmap')?.classList.toggle('enhilo', !!e); }
/* al pasar por una ficha se encienden sus hilos. Apagar el resto obliga a redibujar todo: solo cuando son pocas */
function mapLit(id){
  const m = $('lmap'); if (!m || !MG || id===MV.lit || (id && !MG.adj.has(id))) return; const all = MG.nodes.length <= 250;
  const mark = (x, on) => { if (!x) return; MG.adj.get(x)?.forEach((e, o)=>{ e.el?.classList.toggle('on', on || e.on); if (all) MV.el.get(o)?.classList.toggle('on', on); }); if (all) MV.el.get(x)?.classList.toggle('on', on); };
  mark(MV.lit, false); MV.lit = id || null; mark(id, true); m.classList.toggle('lit', !!id && all);
}
/* qué queda encendido: el camino, o lo que pasa los filtros y está cerca de la elegida */
function mapWalk(id, h){ let s = new Set([id]), l = [id]; for (let i = 0; i < h && l.length; i++){ const n = []; for (const x of l) for (const y of MG.adj.get(x)?.keys() || []) if (!s.has(y)){ s.add(y); n.push(y); } l = n; } return s; }
function mapDim(){
  if (!$('lmap') || !MG) return; const f = lxFiltered(), w = MV.path?.ids, way = w && new Set(w), step = w && new Set(w.slice(1).map((x,i)=>MG.adj.get(w[i]).get(x))), near = !MV.path && P.mapNear && MG.adj.has(MV.sel) ? mapWalk(MV.sel, P.mapNear) : null, ok = new Set();
  for (const c of MG.nodes){ const y = way ? way.has(c.id) : (SQ.on || !near || near.has(c.id)) && (!f || cardPass(c)) && (!SQ.on || SQ.cards.has(c.id)); if (y) ok.add(c.id); const el = MV.el.get(c.id); if (el._far!==!y){ el._far = !y; el.classList.toggle('lejos', !y); } }
  for (const e of MG.edges){ const far = step ? !step.has(e) : !(ok.has(e.a) && ok.has(e.b)), on = !!step?.has(e); if (e.far!==far){ e.far = far; e.el.classList.toggle('lejos', far); } if (e.on!==on){ e.on = on; e.el.classList.toggle('on', on); } }
}
function mapMark(){ const on = new Set(MV.path ? [MV.path.a, MV.path.b] : [MV.sel]); for (const [id, el] of MV.el){ if (!!el._sel!==on.has(id)){ el._sel = on.has(id); el.classList.toggle('sel', el._sel); } } document.querySelectorAll('#mpanel .mloose').forEach(el=>el.classList.toggle('sel', on.has(el.dataset.id))); mapTray(); }
/* ---- moverse ---- */
function mapView(){ const w = $('mworld'); if (!w) return; const far = MV.z < .36; if (far!==MV.far || w.classList.contains('chico')!==far){ MV.far = far; w.classList.toggle('chico', far); } // de lejos el rulo y la sombra no se llegan a ver
  w.style.transform = `translate(${MV.x}px,${MV.y}px) scale(${MV.z})`; $('mzl').textContent = Math.round(MV.z*100) + '%'; }
const mapGlide = () => { const w = $('mworld'); w.classList.add('va'); clearTimeout(MV.gt); MV.gt = setTimeout(()=>w.classList.remove('va'), 260); };
/* lo que ocupa el costado: la ficha apoyada o el panel */
function mapRight(){ const m = $('lmap'), pn = $('mpanel'); return m.classList.contains('con') ? $('mside').offsetWidth + 44 : innerWidth >= 700 && !MV.path && !pn.classList.contains('fold') ? pn.offsetWidth + 30 : 0; }
function mapFit(only){
  const m = $('lmap'), l = only || [...MV.el.keys()]; if (!l.length) return;
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; const add = (a, b, c, d) => { x0 = Math.min(x0, a); y0 = Math.min(y0, b); x1 = Math.max(x1, c); y1 = Math.max(y1, d); };
  l.forEach(id=>{ const [x,y] = mpos(id), el = MV.el.get(id), w = el.offsetWidth/2; add(x-w, y-16, x+w, y+el.offsetHeight); }); if (!only) MV.groups.forEach(g=>add(g.x, g.y-14, g.x+g.w, g.y+g.h));
  const W = m.clientWidth - mapRight() - 60, top = innerHeight < 480 ? 54 : 78, H = Math.max(120, m.clientHeight - top - mapFoot());
  MV.z = Math.max(.12, Math.min(1.25, W/(x1-x0), H/(y1-y0))); MV.x = 30 + (W - (x1-x0)*MV.z)/2 - x0*MV.z; MV.y = top + (H - (y1-y0)*MV.z)/2 - y0*MV.z; mapView();
}
const mapFoot = () => { const t = $('mtools'), m = $('lmap').getBoundingClientRect(); return t.hidden || t.classList.contains('folded') ? 24 : Math.max(24, m.bottom - t.getBoundingClientRect().top + 14); };
/* corre el mapa lo justo para que esa ficha se vea */
function mapSee(id, mid){
  const p = mpos(id), m = $('lmap'); if (!p || !m) return; const W = m.clientWidth - mapRight(), H = m.clientHeight - mapFoot(), x = MV.x + p[0]*MV.z, y = MV.y + p[1]*MV.z; if (!mid && x > 70 && x < W - 70 && y > 84 && y < H - 60) return;
  MV.hand = true; MV.x += W/2 - x; MV.y += (H + 60)/2 - 30 - y; mapGlide(); mapView();
}
function mapZoom(f, cx, cy){ MV.hand = true; const m = $('lmap'), r = m.getBoundingClientRect(); cx = cx == null ? (r.width - mapRight())/2 : cx - r.left; cy = cy == null ? r.height/2 : cy - r.top;
  const z = Math.max(.12, Math.min(2.5, MV.z*f)); MV.x = cx - (cx-MV.x)*z/MV.z; MV.y = cy - (cy-MV.y)*z/MV.z; MV.z = z; mapView(); mapPopX(); }
function mapReady(){
  const m = $('lmap'), tr = $('mtools'); tr.hidden = !m; if (!m){ $('mgrp').hidden = true; tr.querySelector('.zoom').classList.remove('open'); MV.el = new Map(); return; }
  m.style.height = Math.max(240, innerHeight - m.getBoundingClientRect().top - (document.querySelector('.status')?.offsetHeight || 0)) + 'px';
  if (MV.next && !cur){ if (S.cards.has(MV.next)) MV.sel = MV.next; MV.next = null; } if (MV.sel && !MG.ids.has(MV.sel)) MV.sel = null; if (MV.path && [MV.path.a, MV.path.b].some(x=>x && !MG.adj.has(x))) MV.path = null; else if (MV.path?.b) MV.path.ids = mapRoute(MV.path.a, MV.path.b);
  MV.lit = MV.line = null; MV.el = new Map([...m.querySelectorAll('.mnode')].map(el=>[el.dataset.id, el])); mapEdges(); mapNail(); mapBar(); mapPanel(); mapSide(); mapWay();
  const key = BOARD + '|' + location.hash + '|' + innerWidth + 'x' + innerHeight;
  if (MV.key !== key){ MV.key = key; MV.hand = false; } if (MV.hand) mapView(); else mapFit();
  mapDim(); mapMark(); missRun();
  if (MV.focus){ const id = MV.focus; MV.focus = null; const el = m.querySelector(`[data-id="${CSS.escape(id)}"]:not(.mf)`); if (!el) return;
    if (el.classList.contains('mnode')){ const [x,y] = mpos(id); mapFit(); if (MV.z < .75){ MV.hand = true; MV.z = 1; MV.x = (m.clientWidth - mapRight())*.5 - x*MV.z; MV.y = m.clientHeight*.42 - y*MV.z; mapView(); } mapLit(id); }
    else { if (m.querySelector('.mpanel.fold') && !DOCK) mapFold(); (m.querySelector(`.mloose[data-id="${CSS.escape(id)}"]`) || el).scrollIntoView({block:'nearest'}); }
    el.classList.add('hallada'); setTimeout(()=>el.classList.remove('hallada'), 1800); if (!edOn()) el.focus({preventScroll:true}); }
}
/* ---- la ficha elegida, apoyada a la derecha, con sus vecinas colgando ---- */
const mapSig = c => [titleOf(c), c.paper, akaOf(c).join('|'), (c.links||[]).join(), citesOf(c).join()].join('\u0001');
function mapSel(id){ if (!mapOn()) return; mapPopX(); if (MV.sel!==id) MV.nb = 0; MV.sel = id || null; MV.path = null; if (id) HERE = {id, v:'map'}; mapSide(); mapWay(); mapDim(); mapMark(); if (!MV.hand){ mapGlide(); mapFit(); } else if (id) mapSee(id); }
function mapTap(id){ if (!S.cards.has(id)) return; if (MV.path) return mapPick(id); if (mapWide()){ if (MV.sel===id && DOCK && document.activeElement?.dataset?.id===id && MV.kb) return mapWrite(); return mapSel(id); } MV.sel = id; HERE = {id, v:'map'}; mapDim(); mapMark(); open(id, shown, true); }
function mapWrite(){ if (!DOCK) return; setFlip(false, true); const ta = $('ta'); ta.focus({preventScroll:true}); ta.setSelectionRange(ta.value.length, ta.value.length); }
function mapSide(){
  const m = $('lmap'); if (!m) return; const on = mapDocks(), c = on && S.cards.get(MV.sel); m.classList.toggle('con', on); m.classList.toggle('busca', !!MV.path); $('ed').classList.toggle('enmapa', on); if (on){ $('ed').classList.remove('engav'); $('edSep').innerHTML = ''; } // «Separar por» es del cajón: acá le quitaba el alto a la ficha
  if (!on){ $('mside')?.remove(); lxUndock(); return; }
  const r = m.getBoundingClientRect(), HG = 196, w = Math.round(Math.min(430, r.width*.36, (r.height - 26 - HG - 104)*5/3)), h = w*.6, id = c.id, e = $('ed').style, X = r.right - 26 - w, Y = r.top + 24;
  for (const [k, v] of [['--dx', X + 'px'], ['--dy', Y + 'px'], ['--dw', w + 'px'], ['--dh', (h + HG + 104) + 'px'], ['--bz', Math.min(1, w/600).toFixed(3)], ['--hg', HG + 'px']]) e.setProperty(k, v);
  const all = [...(MG.adj.get(id) || [])].map(([o, x])=>({o:S.cards.get(o), x})).sort((a, b)=>LXC.compare(titleOf(a.o), titleOf(b.o))), per = w >= 370 ? 3 : 2; if (MV.nb >= all.length) MV.nb = 0;
  const l = all.slice(MV.nb, MV.nb + per), cw = Math.min(124, (w - 74 - (per-1)*6)/per), mw = l.length < per ? Math.min(96, cw) : 68, tot = l.length*(cw+6) + mw; let x = l.length < per ? (w - tot)/2 : 0; const T = [62, 84, 62], hs = [];
  const how = ({by:b, back}, o) => b.size===2 ? ['se nombran', 'una a la otra'] : b.has(id) ? [titleOf(c), 'la nombra'] : b.has(o.id) ? ['nombra a', titleOf(c)] : ['unidas', 'en el dorso'];
  const mf = l.map(({o, x:ed}, i)=>{ const t = T[i], X = x; x += cw + 6; hs.push(`<g fill="none">${mapHilo(`M${w/2},0Q${(w/2 + X + cw/2)/2},${t+4} ${X + cw/2},${t}`)}</g>`); return `<div class="mf" role="button" tabindex="0" data-id="${esc(o.id)}" style="left:${X}px;top:${t}px;width:${cw}px;--c:${by(PAPERS,o.paper).hex};--t:${tilt(o.id)*.8}deg" title="Pasar a «${esc(titleOf(o))}»"><b>${esc(titleOf(o))}</b>${how(ed, o).map(s=>`<span>${esc(s)}</span>`).join('')}</div>`; }).join('');
  let s = $('mside'); if (!s){ m.insertAdjacentHTML('beforeend', '<div class="mside mui" id="mside"></div>'); s = $('mside'); } s.style.width = w + 'px'; s.style.top = (Y - r.top + h - 4) + 'px';
  s.innerHTML = `<svg aria-hidden="true">${hs.join('')}</svg><i class="chin"></i>${mf}<button class="mf mas" data-mas style="left:${x}px;top:70px;width:${mw}px" aria-label="Unir con otra ficha" title="Unir con otra ficha"><b>Unir con…</b></button><svg class="suelto" aria-hidden="true"><g fill="none">${mapHilo(`M${w/2},0Q${(w/2 + x + mw*.3)/2 + 8},22 ${x + mw*.3},40T${x + mw*.52},84Q${x + mw*.5},94 ${x + mw*.4},92`)}</g></svg>${all.length > per ? `<button class="masn" data-mnx>${MV.nb + per >= all.length ? 'volver a las primeras' : `y ${all.length - MV.nb - per} más`}</button>` : ''}`;
  MV.sig = mapSig(c); if (cur && !DOCK) return; lxLoad(c); // si hay una ficha abierta encima, espera
}
/* lo que se escribe al costado cambia el mapa recién cuando cambia un vínculo, el título o el color */
function mapTyped(){ if (!DOCK || !mapOn()) return; clearTimeout(MV.tt); MV.tt = setTimeout(()=>{ if (cur && mapOn() && DOCK && mapSig(cur)!==MV.sig){ commit(); render(); } }, 400); }
function mapNew(){ const from = MV.sel; create(); if (from && S.cards.has(from)) cur.links = [from]; MV.next = cur.id; }
/* ---- papelitos: la frase de una línea, elegir con quién unir ---- */
/* la próxima con señalador */
function mapRibNext(){ const l = MV.cs.filter(c=>hasRib(c)), c = l[l.findIndex(c=>c.id===MV.sel) + 1] || l[0]; if (c) mapSel(c.id); }
function mapPopX(){ $('mpop')?.remove(); $('mga')?.remove(); if (pendingRender && !MD) render(); }
function mapPop(html, cx, cy, cls = ''){
  mapPopX(); const m = $('lmap'), r = m.getBoundingClientRect(), d = document.createElement('div'); d.id = 'mpop'; d.className = 'tmenu mui ' + cls; d.innerHTML = html; m.append(d);
  const W = m.clientWidth, w = d.offsetWidth, h = d.offsetHeight; d.style.left = Math.max(8, Math.min(W - w - 8, cx - r.left - w/2)) + 'px'; const y = cy - r.top; d.style.top = Math.max(8, y + 14 + h > m.clientHeight - mapFoot() ? Math.min(y, m.clientHeight - mapFoot()) - h - 14 : y + 14) + 'px'; return d;
}
function mapLinePop(e, cx, cy){
  const A = S.cards.get(e.a), B = S.cards.get(e.b), rows = []; for (const [c, o] of [[A, B], [B, A]]) if (e.by.has(c.id)){ const m = [...c.text.matchAll(WL_RE)].find(m=>resolveLink(m[1])?.id===o.id); if (m) rows.push({c, o, h:`<small>En “${esc(titleOf(c))}” dice:</small><p>${quoteAt(c.text, m.index, m.index + m[0].length, 'u')}</p>`}); }
  if (e.back) rows.push({c:A.links?.includes(B.id) ? A : B, o:A.links?.includes(B.id) ? B : A, back:true, h:`<small>En el dorso:</small><p>“${esc(titleOf(A))}” y “${esc(titleOf(B))}” están unidas.</p>`});
  const d = mapPop(rows.map((r,i)=>`<section>${r.h}<div class="trow"><button class="cut" data-o="${i}">Abrir ficha</button><button class="cut" data-c="${i}" title="${r.back ? 'Quitar el vínculo del dorso' : 'Sacar los corchetes. La palabra queda'}">Cortar</button></div></section>`).join(''), cx, cy, 'mfrase');
  d.setAttribute('role', 'dialog'); d.setAttribute('aria-label', `Vínculo entre ${titleOf(A)} y ${titleOf(B)}`);
  d.onclick = ev => { const b = ev.target.closest('button'); if (!b) return; const r = rows[+(b.dataset.o ?? b.dataset.c)]; d.remove(); if (b.dataset.o) mapTap(r.c.id); else mapCut(r.c.id, r.o.id, r.back); };
}
function mapAsk(b){
  const id = MV.sel, c = S.cards.get(id); if (!c) return; const r = b.getBoundingClientRect(), d = mapPop('<label for="mpq">Unir con…</label><input id="mpq" autocomplete="off" placeholder="Título, alias o número"><div class="mpr" role="listbox"></div>', r.left, r.bottom - 12, 'mbusca'), q = d.querySelector('input'), box = d.querySelector('.mpr'); let l = [], at = 0;
  const all = [...S.cards.values()].filter(o=>o.id!==id && !MG.adj.get(id)?.has(o.id)).map(o=>({o, n:norm([titleOf(o), ...akaOf(o)].join(' ')), k:norm(o.code || '')})), rec = new Map((P.rec||[]).map((x,i)=>[x, i]));
  const paint = () => { const v = norm(q.value.trim()); l = (v ? all.filter(x=>x.n.includes(v) || x.k===v).sort((a, b)=>(b.k===v) - (a.k===v) || b.n.startsWith(v) - a.n.startsWith(v)) : all.slice().sort((a, b)=>(rec.get(a.o.id) ?? 99) - (rec.get(b.o.id) ?? 99))).slice(0, 6); at = Math.min(at, Math.max(0, l.length-1)); box.innerHTML = l.map(({o}, i)=>`<button role="option" aria-selected="${i===at}" data-i="${i}" style="--p:${by(PAPERS,o.paper).hex}"><i></i>${esc(titleOf(o))}</button>`).join('') || '<em>Ninguna se llama así</em>'; };
  const ok = i => { const o = l[i]?.o; if (!o) return; d.remove(); mapTie(id, o.id); }; paint(); q.focus({preventScroll:true});
  q.oninput = () => { at = 0; paint(); }; box.onclick = e => { const x = e.target.closest('[data-i]'); if (x) ok(+x.dataset.i); };
  q.onkeydown = e => { if (e.key==='Enter'){ e.preventDefault(); ok(at); } else if (e.key==='ArrowDown' || e.key==='ArrowUp'){ e.preventDefault(); at = (at + (e.key==='ArrowDown' ? 1 : -1) + l.length) % (l.length || 1); paint(); } else if (e.key==='Escape'){ e.preventDefault(); mapPopX(); } e.stopPropagation(); };
}
/* ---- ¿cómo se conectan? el camino más corto ---- */
function mapRoute(a, b){ const from = new Map([[a, null]]); let l = [a]; while (l.length && !from.has(b)){ const n = []; for (const x of l) for (const y of MG.adj.get(x)?.keys() || []) if (!from.has(y)){ from.set(y, x); n.push(y); } l = n; } if (!from.has(b)) return null; const out = []; for (let x = b; x!==null; x = from.get(x)) out.unshift(x); return out; }
function mapPathGo(id){ if (!MG.nodes.length){ toast('Todavía no hay vínculos'); return; } mapPopX(); id = id || MV.sel; MV.path = {a:id && MG.adj.has(id) ? id : null, b:null, ids:null}; MV.sel = null; mapLit(null); mapSide(); mapWay(); mapDim(); mapMark(); }
function mapPathX(){ MV.path = null; mapSide(); mapWay(); mapDim(); mapMark(); if (!MV.hand){ mapGlide(); mapFit(); } }
function mapPick(id){ const p = MV.path; if (!MG.adj.has(id)){ toast('Está suelta: no se une con ninguna'); return; } if (!p.a) p.a = id; else if (id!==p.a){ p.b = id; p.ids = mapRoute(p.a, id); } mapLit(null); mapWay(); mapDim(); mapMark(); if (p.ids){ mapGlide(); mapFit(p.ids); } }
function mapWay(){
  const m = $('lmap'); $('mcam')?.remove(); const p = MV.path; if (!p) return; const n = p.ids?.length - 1, T = id => esc(titleOf(S.cards.get(id)));
  const card = id => `<button class="hb" data-mgo="${esc(id)}" style="--c:${by(PAPERS, S.cards.get(id).paper).hex}">${T(id)}</button>`;
  m.insertAdjacentHTML('beforeend', `<div class="mcam mw mui" id="mcam" role="status"><span>¿Cómo se conectan?</span><div class="mway">${p.ids ? p.ids.map(card).join('') : p.a ? card(p.a) : ''}</div><em>${p.ids ? `${n} ${n===1 ? 'paso' : 'pasos'}` : p.b ? `No hay camino hasta «${T(p.b)}»` : p.a ? 'Tocá la otra ficha' : 'Tocá la primera ficha'}</em><button class="mpx" data-mpx aria-label="Salir del camino" title="Salir (Esc)">×</button></div>`);
  const w = $('mcam').querySelector('.mway'), h = [...w.children], at = h.map(x=>x.offsetLeft + x.offsetWidth/2), y = h[0]?.offsetTop; if (!h.length) return;
  w.insertAdjacentHTML('beforeend', `<svg aria-hidden="true">${at.slice(1).map((x,i)=>`<g fill="none">${mapHilo(`M${at[i]},${y}Q${(at[i]+x)/2},${y+9} ${x},${y}`)}</g>`).join('')}</svg>` + at.map(x=>`<i class="chin" style="left:${x}px;top:${y-7}px"></i>`).join(''));
}
/* ---- grupos ---- */
function mapGroupMenu(i){
  const was = $('mga')?.dataset.i; mapPopX(); if (was===String(i)) return; const g = MV.groups[i], m = $('lmap'), d = document.createElement('div'); if (!g) return; d.id = 'mga'; d.dataset.i = i; d.className = 'mga mw mui'; d.setAttribute('role', 'group'); d.setAttribute('aria-label', g.name);
  d.innerHTML = `<button class="fch" data-k="c">Llevar al corcho</button>${P.mapGrp==='g' ? '<button class="fch" data-k="p">Hacer una pila</button>' : `<button class="fch" data-k="o">${g.k===INBOX ? 'Ver el tablero' : 'Abrir la pila'}</button>`}`; m.append(d);
  const W = m.clientWidth - mapRight(), x = MV.x + (g.x + g.w)*MV.z + 8, y = MV.y + g.y*MV.z + 12; d.style.left = Math.max(8, Math.min(W - d.offsetWidth - 8, x)) + 'px'; d.style.top = Math.max(8, Math.min(m.clientHeight - mapFoot() - d.offsetHeight, y)) + 'px';
  d.onclick = e => { const k = e.target.closest('button')?.dataset.k; if (!k) return; const at = e.target.closest('button').getBoundingClientRect(); d.remove();
    if (k==='c') mapToCork(g); else if (k==='o'){ goView('grid'); location.hash = g.k===INBOX ? '' : g.k; }
    else askBoardName('Nombre de la pila', g.k ? g.k.slice(1) : '', {getBoundingClientRect:()=>at}, v=>{ lastRec = 0; moveInto(g.l.map(c=>'c:' + c.id), addPile(v), true); }, pileTaken); };
}
/* un corcho nuevo con las fichas del grupo y sus vínculos hechos hilos */
function mapToCork(g){
  const base = baseScope(), l = g.l.filter(c=>S.cards.has(c.id)), t = Date.now(), id = newId('v'), nid = new Map(), ts = []; let name = g.name.slice(0, 36), n = 2; while (shTaken(name)) name = `${g.name.slice(0, 34)} ${n++}`;
  lastRec = 0; put('v', {id, scope:base, name, ord:t, created:t, updated:t}); setSheet(base, id); l.forEach(c=>{ const [x, y] = g.at.get(c.id); nid.set(c.id, placeCard(c.id, 70 + x*300, 90 + y*222)); });
  MG.edges.forEach(e=>{ if (!nid.has(e.a) || !nid.has(e.b)) return; const o = {id:newId('t'), a:nid.get(e.a), b:nid.get(e.b), color:'roja', slack:.4, updated:t}; put('t', o); ts.push(o.id); });
  lastRec = 0; HERE = null; lxReset(); P.view = 'free'; savePrefs(); sfx('pin'); render(); toast(`${l.length===1 ? 'Una ficha clavada' : l.length + ' fichas clavadas'} en el corcho «${name}»`, ()=>{ lastRec = 0; ts.forEach(x=>drop('t', x)); nid.forEach(x=>drop('n', x)); drop('v', id); lastRec = 0; setSheet(base, null); setMap(); });
}
/* ---- la bandeja ---- */
function mapTray(){
  const t = $('mtools'); t.querySelectorAll('[data-mc]').forEach(b=>b.setAttribute('aria-pressed', +b.dataset.mc===(P.mapNear||0))); $('mPath').setAttribute('aria-pressed', !!MV.path);
  $('mGrp').querySelector('span').textContent = {p:'Por pila', g:'Por etiqueta'}[P.mapGrp] || 'Agrupar'; $('mgrp').querySelectorAll('[data-g]').forEach(b=>b.setAttribute('aria-pressed', b.dataset.g===(P.mapGrp||'')));
}
const mapGrpX = on => { $('mgrp').hidden = !on; $('mGrp').setAttribute('aria-expanded', !!on); };
$('mtools').addEventListener('click', e=>{
  const b = e.target.closest('button'); if (!b || !$('lmap')) return; const d = b.dataset; if (b.id!=='mGrp' && !d.g) mapGrpX(false); mapPopX();
  if (d.mz) mapZoom(+d.mz > 0 ? 1.25 : .8); else if (b.id==='mzl'){ const z = b.closest('.zoom'); if (z.classList.toggle('open')) ; else { z.classList.add('open'); mapZoom(1/MV.z); } b.setAttribute('aria-expanded', true); }
  else if (b.id==='mFit'){ MV.hand = false; mapGlide(); mapFit(); } else if (b.id==='mTidy'){ MG.nodes.forEach(c=>{ if (!MV.gp){ delete P.mp?.[c.id]; MV.pos.delete(c.id); } }); MV.gmv.clear(); savePrefs(); MV.key = null; sfx('paper'); render(); }
  else if (d.mc!==undefined){ P.mapNear = +d.mc; savePrefs(); mapTray(); mapDim(); if (P.mapNear && !MG.adj.has(MV.sel) && !MV.path) toast(P.mapNear===1 ? 'Tocá una ficha: quedan encendidas las que se unen con ella' : `Tocá una ficha: quedan encendidas las que están a ${P.mapNear} pasos`); }
  else if (b.id==='mPath') MV.path ? mapPathX() : mapPathGo(); else if (b.id==='mGrp') mapGrpX($('mgrp').hidden); else if (d.g!==undefined){ P.mapGrp = d.g; savePrefs(); MV.gmv.clear(); MV.key = null; mapGrpX(false); sfx('paper'); render(); }
  else if (b.id==='mFull') setFocusMode(!document.body.classList.contains('focusmode')); else if (b.id==='mFold') $('tFold').click();
});
document.addEventListener('pointerdown', e=>{ if (!$('mgrp').hidden && !e.target.closest('#mgrp, #mGrp')) mapGrpX(false); const z = $('mtools').querySelector('.zoom.open:not(.cerca)'); if (z && !z.contains(e.target)){ z.classList.remove('open'); $('mzl').setAttribute('aria-expanded', false); } if (($('mpop') || $('mga')) && !e.target.closest('#mpop, #mga, .rot, .mgr')) mapPopX(); }, true);
/* Esc va cerrando de a uno: el papelito, el camino y la ficha apoyada */
function mapEsc(){ if (!mapOn()) return false; if (!$('mgrp').hidden){ mapGrpX(false); return true; } if ($('mpop') || $('mga')){ mapPopX(); return true; } if (MV.path){ mapPathX(); return true; } if (MV.sel){ const id = MV.sel; mapSel(null); MV.el.get(id)?.focus({preventScroll:true}); return true; } return false; }
/* ---- mouse, dedo y teclado ---- */
$('desk').addEventListener('pointerover', e=>{ if (!$('lmap') || MD || e.pointerType==='touch') return; mapLit(e.target.closest('.mnode, .mf')?.dataset.id); const s = e.target.closest('.sug'); if (s!==MV.sug) mapHint(MV.sug = s); });
$('desk').addEventListener('focusin', e=>{ if (!$('lmap') || MD) return; if (e.target.matches('.mnode:focus-visible')) mapLit(e.target.dataset.id); const s = e.target.closest('.sug'); if (s) mapHint(MV.sug = s); });
$('desk').addEventListener('wheel', e=>{ if (!e.target.closest('#lmap') || e.target.closest('.mui')) return; e.preventDefault(); mapZoom(Math.exp(-Math.max(-120, Math.min(120, e.deltaY))*.0016), e.clientX, e.clientY); }, {passive:false});
$('desk').addEventListener('keydown', e=>{ const n = e.target.closest?.('.mnode, .mloose, .mf[data-id]'); if (n && (e.key==='Enter' || e.key===' ')){ e.preventDefault(); if (S.stacks.has(n.dataset.id)) location.hash = n.dataset.id; else if ($('lmap')){ MV.kb = true; mapTap(n.dataset.id); MV.kb = false; } else open(n.dataset.id, shown); } });
/* la línea de puntos entre dos que se nombran */
function mapHint(s){ const h = $('mhint'); if (!h) return; const a = s && mpos(s.dataset.a), b = s && mpos(s.dataset.b); if (a && b && MG.adj.has(s.dataset.a) && MG.adj.has(s.dataset.b)) h.setAttribute('d', sag({x:a[0], y:a[1]}, {x:b[0], y:b[1]}, .2)); else h.removeAttribute('d'); for (const [id, el] of MV.el){ const on = !!s && (id===s.dataset.a || id===s.dataset.b); if (!!el._hn!==on){ el._hn = on; el.classList.toggle('nom', on); } } }
$('desk').addEventListener('click', e=>{
  const m = e.target.closest('#lmap'); if (!m) return; const q = s => e.target.closest(s); let b;
  if ((b = q('[data-f]'))) lxFilter(b.dataset.f, b); else if ((b = q('[data-mt]'))){ const same = MV.tab===b.dataset.mt, fo = m.querySelector('.mpanel.fold'); MV.tab = b.dataset.mt; if (fo || same && innerWidth < 700) mapFold(); else mapPanel(); }
  else if (q('[data-mfold]')) mapFold(); else if ((b = q('[data-mg]'))) mapGroupMenu(+b.dataset.mg); else if (q('[data-mas]')) mapAsk(q('[data-mas]')); else if (q('[data-mnx]')){ MV.nb += $('mside').querySelectorAll('.mf[data-id]').length; mapSide(); } else if (q('[data-mpx]')) mapPathX();
  else if ((b = q('[data-mgo]'))){ const id = b.dataset.mgo; if (MV.path){ if (MV.el.has(id)) mapSee(id, true); } else mapTap(id); }
  else if ((b = q('[data-mj]'))){ const s = q('.sug'); missJoin(s.dataset.a, s.dataset.b); }
  else if (q('[data-mn]')){ const s = q('.sug'), c = S.cards.get(s.dataset.a); if (c) mapPut([[c.id, {nolk:[...(c.nolk||[]), s.dataset.b]}]], 'No te lo vuelvo a sugerir'); }
  else if ((b = q('.mf[data-id]'))) mapTap(b.dataset.id);
  else if ((b = q('.sug'))){ mapHint(b); const id = [b.dataset.a, b.dataset.b].find(x=>MV.el.has(x)); if (id) mapSee(id); }
});
const MPT = new Map();
$('desk').addEventListener('pointerdown', e=>{
  const m = e.target.closest('#lmap'); if (!m || e.button || e.target.closest('button')) return;
  const nd = e.target.closest('.mnode'), lo = e.target.closest('.mloose'); if (!nd && !lo && e.target.closest('.mui')) return; mapOver(null); $('mworld').classList.remove('va');
  MPT.set(e.pointerId, e); if (MPT.size===2){ const [a,b] = [...MPT.values()]; mapDrag(); MV.hand = true; MD = {k:'pinch', d:Math.hypot(a.clientX-b.clientX, a.clientY-b.clientY), z:MV.z}; return; }
  const id = (nd||lo)?.dataset.id; MD = {k:nd ? e.target.closest('b') ? 'tie' : 'node' : lo ? 'loose' : 'pan', id, el:nd||lo, t:e.target, sx:e.clientX, sy:e.clientY, x:MV.x, y:MV.y, p:nd && mpos(id), moved:false};
});
/* saca lo que se estuviera arrastrando */
function mapDrag(){ const d = MD; if (!d) return; d.ghost?.remove(); d.tie?.remove(); d.el?.classList.remove('away'); d.over?.classList.remove('drop'); $('lmap')?.classList.remove('dragging', 'uniendo'); }
addEventListener('pointermove', e=>{
  if (!MD){ if (e.pointerType!=='touch' && mapOn() && !MV.raf) MV.raf = requestAnimationFrame(()=>{ MV.raf = 0; if (MD || !mapOn()) return; const el = document.elementFromPoint(e.clientX, e.clientY); mapOver(el?.closest('#lmap') && !el.closest('.mnode, .mui, .rot') ? mapLineAt(e.clientX, e.clientY) : null); }); return; }
  if (MPT.has(e.pointerId)) MPT.set(e.pointerId, e);
  if (MD.k==='pinch'){ const [a,b] = [...MPT.values()]; if (b) mapZoom(MD.z*Math.hypot(a.clientX-b.clientX, a.clientY-b.clientY)/MD.d/MV.z, (a.clientX+b.clientX)/2, (a.clientY+b.clientY)/2); return; }
  const dx = e.clientX-MD.sx, dy = e.clientY-MD.sy; if (!MD.moved && Math.hypot(dx,dy) < 5) return;
  if (!MD.moved){ MD.moved = true; mapPopX(); $('lmap')?.classList.add('dragging'); if (MD.k==='loose'){ const g = MD.ghost = MD.el.cloneNode(true); g.classList.add('mghost'); g.style.width = MD.el.offsetWidth + 'px'; document.body.appendChild(g); MD.el.classList.add('away'); }
    if (MD.k==='tie'){ $('lmap').classList.add('uniendo'); MD.tie = document.createElementNS(SVGNS, 'g'); MD.tie.setAttribute('fill', 'none'); $('msvg').append(MD.tie); } }
  if (MD.k==='pan'){ MV.hand = true; MV.x = MD.x+dx; MV.y = MD.y+dy; mapView(); return; }
  if (MD.k==='node' || MD.k==='loose'){ MD.shelf = S.cards.has(MD.id) ? shelfDrag(e, ['c:' + MD.id], [MD.el]) : null; if (MD.shelf){ if (MD.k==='node'){ (MV.gp || MV.pos).set(MD.id, MD.p); MD.el.style.left = MD.p[0]+'px'; MD.el.style.top = MD.p[1]+'px'; MG.adj.get(MD.id).forEach(x=>{ x.el.innerHTML = mapHilo(mapD(x)); }); } if (MD.ghost) MD.ghost.hidden = true; return; } if (MD.ghost) MD.ghost.hidden = false; }
  if (MD.k==='node'){ const q = [Math.round(MD.p[0]+dx/MV.z), Math.round(MD.p[1]+dy/MV.z)]; (MV.gp || MV.pos).set(MD.id, q); MD.el.style.left = q[0]+'px'; MD.el.style.top = q[1]+'px'; MG.adj.get(MD.id).forEach(x=>{ x.el.innerHTML = mapHilo(mapD(x)); }); return; }
  if (MD.k==='loose'){ MD.ghost.style.left = e.clientX+'px'; MD.ghost.style.top = e.clientY+'px'; }
  else { const r = $('lmap').getBoundingClientRect(); MD.tie.innerHTML = mapHilo(sag({x:MD.p[0], y:MD.p[1]}, {x:(e.clientX-r.left-MV.x)/MV.z, y:(e.clientY-r.top-MV.y)/MV.z}, .3)); }
  const o = document.elementFromPoint(e.clientX, e.clientY)?.closest('.mnode, .mloose'), ov = o && o!==MD.el ? o : null; if (ov!==MD.over){ MD.over?.classList.remove('drop'); MD.over = ov; ov?.classList.add('drop'); }
});
function mapDrop(e){
  if (!MPT.delete(e.pointerId) && !MD) return; const d = MD; if (!d) return; if (d.k==='pinch'){ if (!MPT.size){ MD = null; if (pendingRender) render(); } return; }
  mapDrag(); MD = null; const ok = e.type==='pointerup'; shelfX(); if (d.shelf){ d.el?.classList.remove('aparte'); if (!(d.shelf.p && ok && moveInto(d.shelf.ks, d.shelf.p.dataset.pile)) && pendingRender) render(); return; }
  if (!d.moved){ if (ok && $('lmap')){ if (d.id && S.cards.has(d.id)) return mapTap(d.id); if (d.k==='pan'){ const l = !MV.path && mapLineAt(e.clientX, e.clientY), g = d.t.closest('.mgr'); mapLit(null); if (l) return mapLinePop(l, e.clientX, e.clientY); if (g) return mapGroupMenu(+g.dataset.mgr); if (MV.sel) mapSel(null); } } }
  else if (d.k==='node'){ if (MV.gp) MV.gmv.set(d.id, mpos(d.id)); else { P.mp = {...(P.mp||{}), [d.id]:MV.pos.get(d.id)}; savePrefs(); } }
  else if (d.over && ok) return mapTie(d.id, d.over.dataset.id);
  if (pendingRender) render();
}
addEventListener('pointerup', mapDrop); addEventListener('pointercancel', mapDrop);

/* ---------- Tarjetita de atajos ---------- */
function keysCard(){
  if ($('keysBox')){ $('keysBox').remove(); return; }
  const K = [['Escribir',[['N','Nueva ficha'],['[[','Vincular otra ficha'],['#','Etiquetar'],['Alt V','Dar vuelta la ficha'],['Alt ← →','Hojear'],['Esc','Cerrar']]],['Tablero',[['/','Buscar en todo'],['B','Ficha al azar'],['Ctrl Z','Deshacer'],['Ctrl P','Imprimir y exportar'],['Ctrl Shift E','Exportar la base'],['Ctrl Shift O','Importar una base'],['1 2 3 4','Cambiar de vista'],['5','Ficheros'],['M','Mapa de vínculos'],['F','Pantalla completa'],['A','Anotador'],['?','Esta tarjetita']]],['Índice',[['↑ ↓','Pasar de ficha'],['→','Escribir en ella, o desplegar la pila'],['Esc','Volver a los renglones'],['Enter','Ficha nueva abajo'],['Ctrl Enter','La siguiente, desde la ficha'],['F2','Renombrar'],['Shift ↓','Elegir varias']]],['Corcho',[['L','Lazo'],['Shift','Lazo rápido, o sumar con clic'],['Ctrl A','Elegir todo'],['T','Trabar la vista'],['R','Traer una ficha'],['Ctrl D','Duplicar lo elegido'],['Supr','Tirar lo elegido'],['Alt','Arrastrar sin guías'],['Ctrl rueda','Zoom']]]];
  const d = document.createElement('div'); d.id = 'keysBox'; d.className = 'sheetbox'; d.innerHTML = `<div class="kcard" role="dialog" aria-label="Atajos de teclado"><button class="kx" aria-label="Cerrar">×</button><h2>Atajos</h2><div class="kcols">${K.map(([t,r])=>`<section><h3>${t}</h3><dl>${r.map(([k,v])=>`<div><dt>${k.split(' ').map(x=>`<kbd>${x}</kbd>`).join(' ')}</dt><dd>${v}</dd></div>`).join('')}</dl></section>`).join('')}</div></div>`;
  d.onclick = e => { if (e.target===d || e.target.closest('.kx')) d.remove(); }; document.body.appendChild(d); sfx('paper'); d.querySelector('.kx').focus({preventScroll:true});
}

/* ---------- Sonidos sutiles (sintetizados, apagados de entrada) ---------- */
function sfx(kind){
  if (!P.snd) return; const a = twCtx(); if (!a) return; const t0 = a.currentTime;
  const noise = (at, dur, type, f0, f1, vol, q=.8) => { const b = a.createBuffer(1, Math.ceil(a.sampleRate*dur), a.sampleRate), x = b.getChannelData(0); for (let i = 0; i < x.length; i++) x[i] = Math.random()*2-1; const s = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain(); s.buffer = b; f.type = type; f.Q.value = q; f.frequency.setValueAtTime(f0, at); f.frequency.exponentialRampToValueAtTime(f1, at+dur); g.gain.setValueAtTime(.0001, at); g.gain.linearRampToValueAtTime(vol, at+dur*.15); g.gain.exponentialRampToValueAtTime(.0005, at+dur); s.connect(f).connect(g).connect(a.destination); s.start(at); };
  const thud = (at, f, vol, dur=.07) => { const o = a.createOscillator(), g = a.createGain(); o.frequency.setValueAtTime(f, at); o.frequency.exponentialRampToValueAtTime(f*.5, at+dur); g.gain.setValueAtTime(vol, at); g.gain.exponentialRampToValueAtTime(.0005, at+dur); o.connect(g).connect(a.destination); o.start(at); o.stop(at+dur+.02); };
  if (kind==='pin'){ thud(t0, 190, .16); noise(t0, .025, 'bandpass', 2600, 1400, .1); }
  else if (kind==='stamp'){ thud(t0, 120, .22, .09); noise(t0, .04, 'lowpass', 900, 300, .16); }
  else if (kind==='paper') noise(t0, .2, 'bandpass', 1800, 4200, .07);
  else if (kind==='tape'){ for (let i = 0; i < 7; i++) noise(t0+i*.028+Math.random()*.008, .03, 'highpass', 2600+i*260, 4200, .05); }
  else if (kind==='snip'){ noise(t0, .03, 'highpass', 5200, 3600, .11); noise(t0+.075, .035, 'highpass', 6200, 4200, .13); }
  else if (kind==='crumple'){ for (let i = 0; i < 9; i++) noise(t0+i*.03+Math.random()*.02, .045, 'bandpass', 1200+Math.random()*3200, 1500, .07, 1.2); }
}

/* ---------- Tablero de ejemplo ---------- */
function demoBoard(){
  const old = boards().find(b=>S.boards.get(b.id)?.demo); if (old){ switchBoard(old.id); return; }
  let name = 'Ejemplo', i = 2; while (boards().some(b=>norm(b.name)===norm(name))) name = `Ejemplo ${i++}`;
  const u = Date.now().toString(36), id = 'b-demo' + u, now = Date.now(), I = x => `demo${u}-${x}`; put('b', {id, name, demo:true, created:now, updated:now});
  P.view = 'free'; P.zoom = 1; savePrefs(); PAN[INBOX] = {l:0, t:0}; switchBoard(id);
  const card = (k, n, x, y, title, body, o={}) => put('c', {id:I(k), code:String(n), links:[], text:join(title, body), stack:INBOX, font:'olivetti', paper:'blanca', ink:'negra', rule:'rayada', bx:x, by:y, zt:n, created:now-n*1000, updated:now, ...o});
  put('g', {id:I('g'), scope:INBOX, name:'Agrupar', mat:'kraft', pin:'amarilla', x:640, y:40, w:560, h:270, updated:now});
  card('a', 1, 50, 60, 'Una ficha, una idea', 'Tocala para escribir. Entran 666 caracteres, y la letra se achica sola.\nLas #etiquetas se marcan así.', {marks:[{s:0,e:21,c:'amarillo',n:'Esto es una nota al margen de un resaltado'}]});
  card('b', 2, 350, 210, 'Vínculos', `Escribí dos corchetes para citar otra ficha: [[Una ficha, una idea]]. ${TOUCH ? 'Tocala para verla.' : 'Pasá el mouse para verla.'}`, {paper:'celeste'});
  card('c', 3, 670, 120, 'Los cartones agrupan', 'Mové el cartón y sus fichas van con él. También se puede dibujar encima.', {paper:'manila', cg:I('g')});
  card('d', 4, 935, 120, 'El lazo', 'Tocá L y encerrá varias cosas para moverlas, ordenarlas o apilarlas juntas.', {paper:'verde', cg:I('g')});
  put('s', {id:I('s'), name:'Una pila', desc:'Las pilas guardan fichas del mismo tema. Entrá para hojearlas.', bx:60, by:380, zt:5, created:now, updated:now});
  card('e', 5, 0, 0, 'Dorso', 'Alt+V da vuelta la ficha: ahí están el número, los vínculos y el fichero.', {stack:I('s'), bx:undefined, by:undefined}); card('f', 6, 0, 0, 'Atajos', 'El signo ? abre la tarjetita con todos los atajos.', {stack:I('s'), bx:undefined, by:undefined});
  put('n', {id:I('n'), scope:INBOX, text:`Notas para lo rápido. ${TOUCH ? 'Dejá el dedo apoyado' : 'Clic derecho'} en cualquier cosa: hay más opciones.`, color:'amarilla', x:640, y:365, zt:7, updated:now});
  put('n', {id:I('m'), scope:INBOX, text:'Para borrar este ejemplo: tocá el nombre del tablero, arriba.', color:'rosa', hold:'pin', x:960, y:375, zt:8, updated:now});
  put('t', {id:I('t1'), a:I('a'), b:I('b'), color:'roja', arrow:1, slack:.5, labels:[], updated:now});
  put('t', {id:I('t2'), a:I('b'), b:I('c'), color:'azul', slack:.6, labels:[{id:'l1', v:'tocá el hilo', lp:.5}], updated:now});
  put('t', {id:I('t3'), a:I('s'), b:I('m'), color:'verde', slack:.35, updated:now});
  UNDO.length = 0; render();
}
function dropDemo(id){ const all = []; for (const k of ['c','s','t','f','g','n','x','l','v']) for (const o of allOf(mapOf(k))) if (o.ws===id) all.push([k, o]); const b = S.boards.get(id);
  padMove(id); if (BOARD===id) switchBoard(MAIN); undoing = true; all.forEach(([k,o])=>drop(k, o.id)); drop('b', id); undoing = false; render();
  toast('Tablero de ejemplo borrado', ()=>{ undoing = true; put('b', b); all.forEach(([k,o])=>put(k, {...o, updated:Date.now()})); undoing = false; switchBoard(id); }); }

/* ---------- Ajustes y teclas nuevas ---------- */
function paintToggles(){ for (const [id, k, d] of [['tgGuides','guides',true],['tgFollow','follow',true],['tgSnd','snd',false]]) $(id).setAttribute('aria-pressed', P[k] ?? d); $('tFollow').setAttribute('aria-pressed', P.follow ?? true); }
for (const [id, k, d] of [['tgGuides','guides',true],['tgFollow','follow',true],['tgSnd','snd',false]]) $(id).onclick = () => { P[k] = !(P[k] ?? d); savePrefs(); paintToggles(); if (k==='snd' && P.snd) sfx('pin'); if (k==='follow') traceOff(); };
const shutPrefs = () => { $('prefs').hidden = true; $('prefsBtn').setAttribute('aria-expanded', 'false'); };
$('goExp').onclick = () => { shutPrefs(); exportDlg(); }; $('goKeys').onclick = () => { shutPrefs(); keysCard(); }; $('goDemo').onclick = () => { shutPrefs(); demoBoard(); };
document.addEventListener('keydown', e=>{
  if (e.defaultPrevented || $('xdlg') || document.querySelector('.lightbox')) return; const typing = e.target.closest?.('input, textarea, select, [contenteditable="true"], [contenteditable="plaintext-only"]'), mod = e.ctrlKey || e.metaKey, take = () => { e.preventDefault(); e.stopPropagation(); };
  if ($('keysBox')){ if (e.key==='Escape' || e.key==='?'){ take(); $('keysBox').remove(); } return; }
  if (mod && !e.altKey && e.key.toLowerCase()==='a' && !typing && !$('board') && !$('lmap') && !lxOn() && gEls().length && !edOn()){ take(); gEls().forEach(x=>{ if (x.dataset.id) GS.add(gKey(x)); }); gPaint(); return; }
  if (mod && !e.altKey && e.key.toLowerCase()==='p'){ take(); exportDlg(gPaint.on ? lxCards() : lxOn() && (LX.set.size > 1 || !edOn()) ? (LX.own ? lxCards() : []) : cur && !$('ed').hidden ? [cur.id] : [...SEL].filter(k=>k[0]==='c').map(k=>k.slice(2))); return; }
  if (typing || edOn()) return;
  if (e.key==='?'){ take(); keysCard(); return; }
  if (!mod && !e.altKey && !e.shiftKey && /^[1-5]$/.test(e.key) && !$('ctx')){ take(); if (e.key==='5') $('ficBtn').click(); else { shelfX(true); $(['vGrid','vList','vFree','vMap'][e.key - 1]).click(); } return; }
  if (!mod && !e.altKey && e.key.toLowerCase()==='a'){ take(); padToggle(); return; }
  if (!mod && !e.altKey && e.key.toLowerCase()==='r' && !DRAW){ take(); bringOpen(); return; }
  if (!mod && !e.altKey && e.key.toLowerCase()==='m'){ take(); if (P.view==='map' && $('lmap')) goView(P.mapBack || 'free'); else setMap(); return; }
  if (!$('board') || DRAW) return;
  if (e.key==='Escape' && (LASSO || SEL.size) && !$('ctx')){ take(); setLasso(false); clearSel(); }
  else if (mod && !e.altKey && e.key.toLowerCase()==='a'){ take(); boardEls().forEach(el=>{ if (!el.classList.contains('cfout')) SEL.add(selKey(el)); }); paintPick(); }
  else if (mod && !e.altKey && e.key.toLowerCase()==='d' && SEL.size){ take(); dupSel(); }
  else if (!mod && !e.altKey && e.key.toLowerCase()==='t'){ take(); setViewLock(!viewLocked()); }
  else if (!mod && !e.altKey && e.key.toLowerCase()==='l'){ take(); setLasso(!LASSO); }
  else if (!mod && SEL.size && (e.key==='Delete' || e.key==='Backspace')){ take(); selTrash(); }
}, true);
/* ---------- Cordel: una línea de tiempo para colgar fichas con broches ---------- */
Object.assign(IC, {line:'<svg viewBox="0 0 24 24"><path d="M3 6q9 6 18 0M8 8.500v3M16 8.500v3M5.500 11.500h5v7h-5zM13.500 11.500h5v7h-5z"/></svg>'});
const scopeLines = () => { const sc = bscope(); return [...S.lines.values()].filter(l=>(l.scope||INBOX)===sc).map(l=>LDRAG?.id===l.id ? {...l, ...LDRAG} : l); };
const lineSag = l => Math.min(54, (l.x2-l.x1)*.026);
const hungEls = id => [...($('board')?.querySelectorAll('.bi') || [])].filter(el=>mapOf(el.dataset.k).get(el.dataset.id)?.ln===id);
const LGAP = 16, LPAD = 12;
/* reparte centros sin encimar; fx es el que manda (el que se está colgando) */
function lineFit(arr, l, fx){
  arr = arr.map(a=>({...a})).sort((a,b)=>a.c-b.c || (a===fx ? -1 : 1)); const g = (a,b) => (a.w+b.w)/2 + LGAP, lo = a => l.x1 + LPAD + a.w/2, hi = (a,x2) => x2 - LPAD - a.w/2; let x2 = l.x2;
  const k = Math.max(0, arr.findIndex(a=>a.fix)), n = arr.length; if (!n) return {arr, x2};
  arr[k].c = Math.max(lo(arr[k]), Math.min(hi(arr[k], x2), arr[k].c));
  for (let i = k+1; i < n; i++) arr[i].c = Math.max(arr[i].c, arr[i-1].c + g(arr[i-1], arr[i]));
  for (let i = k-1; i >= 0; i--) arr[i].c = Math.min(arr[i].c, arr[i+1].c - g(arr[i], arr[i+1]));
  if (arr[n-1].c > hi(arr[n-1], x2)){ arr[n-1].c = hi(arr[n-1], x2); for (let i = n-2; i >= 0; i--) arr[i].c = Math.min(arr[i].c, arr[i+1].c - g(arr[i], arr[i+1])); }
  if (arr[0].c < lo(arr[0])){ arr[0].c = lo(arr[0]); for (let i = 1; i < n; i++) arr[i].c = Math.max(arr[i].c, arr[i-1].c + g(arr[i-1], arr[i])); }
  if (arr[n-1].c > hi(arr[n-1], x2)) x2 = arr[n-1].c + arr[n-1].w/2 + LPAD; return {arr, x2:Math.round(x2)};
}
const lineItems = (id, skip) => hungEls(id).filter(el=>el!==skip).map(el=>{ const o = mapOf(el.dataset.k).get(el.dataset.id); return {el, w:el.offsetWidth, c:(Number.isFinite(o.bx) ? o.bx : el.offsetLeft) + el.offsetWidth/2}; });
function lineSet(l, arr){ arr.forEach(a=>{ a.el.style.left = (a.c - a.w/2) + 'px'; a.el.style.top = (lineY(l, a.c) + HANG) + 'px'; }); }
function lineSave(l, arr, now=Date.now()){ arr.forEach(a=>{ const k = a.el.dataset.k, o = mapOf(k).get(a.el.dataset.id), bx = Math.round(a.c - a.w/2), by_ = Math.round(lineY(l, a.c) + HANG); if (o && (o.bx!==bx || o.by!==by_ || o.ln!==l.id)) put(k, {...o, bx, by:by_, ln:l.id, updated:now}); }); }
/* mientras se arrastra una ficha: ¿queda sobre algún cordel? */
function hangAt(el, x, y){
  const w = el.offsetWidth, c = x + w/2; let best = null;
  for (const l of scopeLines()) if (c > l.x1 && c < l.x2){ const d = y - (lineY(l, c) + HANG); if (d > -95 && d < 62 && (!best || Math.abs(d) < Math.abs(best.d))) best = {id:l.id, c, d}; } return best;
}
function hangPreview(){
  const now = BD.hang?.id, was = BD.hung; for (const id of new Set([now, was])) if (id){ const l0 = S.lines.get(id), its = lineItems(id, BD.it); if (id===now){ const f = lineFit([...its, {el:BD.it, w:BD.it.offsetWidth, c:BD.hang.c, fix:true}], l0), l = {...l0, x2:f.x2}; LDRAG = f.x2!==l0.x2 ? {id, x2:f.x2} : null; BD.hang.f = f; BD.hang.at = f.arr.find(a=>a.fix).c; lineSet(l, f.arr.filter(a=>!a.fix)); } else { LDRAG = null; lineSet(l0, its); } }
  if (!now) LDRAG = null; BD.hung = now;
}
function hangUp(k, id, h){
  const l0 = S.lines.get(h.id); LDRAG = null; if (!l0 || !h.f) return render(); lastRec = 0; const t = Date.now(), l = {...l0, x2:h.f.x2}; if (l.x2!==l0.x2) put('l', {...l, updated:t});
  const {cg, ...o} = mapOf(k).get(id); put(k, {...o, ln:l.id, zt:t, updated:t}); lineSave(l, h.f.arr, t); render(); sfx('pin');
}
const pegSVG = (x, y) => `<svg class="peg" style="left:${x}px;top:${y-27}px" viewBox="0 0 17 58" aria-hidden="true"><rect x="2.5" y="3" width="14" height="55" rx="2.500" fill="#0006"/><path d="M1 2Q1 0 3 0H7.900V58H4.500Q2 58 2 54L1 30Z" fill="url(#pegw)"/><path d="M16 2Q16 0 14 0H9.100V58H12.500Q15 58 15 54L16 30Z" fill="url(#pegw)"/><path d="M8.500 0V58" stroke="#5b3b19" stroke-width=".9"/><path d="M1.500 21H15.500M1.500 23.500H15.500M1.500 26H15.500" stroke="#83888d" stroke-width="1.700"/><path d="M1.500 20.500H15.500" stroke="#dfe3e6" stroke-width=".7"/></svg>`;
function drawLines(){
  const box = $('lines'); if (!box) return; const ls = scopeLines(); let tw = '', h = '';
  for (const l of ls){
    const w = l.x2-l.x1, d = `M${l.x1},${l.y1} Q${l.x1+w/2},${(l.y1+l.y2)/2 + lineSag(l)*2} ${l.x2},${l.y2}`, id = esc(l.id), drag = BD?.it && BD.moved && !BD.pin ? BD.it : null, hung = hungEls(l.id).filter(el=>el!==drag);
    tw += `<path d="${d}" transform="translate(2,7)" stroke="#0007" stroke-width="4" fill="none"/><path d="${d}" stroke="#6d5128" stroke-width="4.200" fill="none"/><path d="${d}" stroke="#c9a468" stroke-width="3" fill="none"/><path d="${d}" stroke="#f0d8a6" stroke-width="1.300" stroke-dasharray="2.500 3.500" fill="none"/><path class="lhit" data-l="${id}" d="${d}" stroke="transparent" stroke-width="20" fill="none"/>`;
    h += `<i class="post" data-l="${id}" data-e="1" title="Arrastrá para estirar" style="left:${l.x1}px;top:${l.y1}px"></i><i class="post" data-l="${id}" data-e="2" title="Arrastrá para estirar" style="left:${l.x2}px;top:${l.y2}px"></i>`;
    if (l.name) h += `<button class="lname" data-l="${id}" style="left:${l.x1+20}px;top:${l.y1-32}px">${esc(l.name)}</button>`;
    if (l.lock) h += `<button class="tack ltack" data-l="${id}" title="Trabado. Tocá el candado para destrabar" aria-label="Destrabar" style="left:${l.x2-34}px;top:${l.y2-30}px"></button>`;
    hung.forEach(el=>{ const c = el.offsetLeft + el.offsetWidth/2, o = mapOf(el.dataset.k).get(el.dataset.id), cy = lineY(l, c); h += pegSVG(c, cy) + `<button class="dtag${o.ld ? '' : ' none'}" data-l="${id}" data-k="${el.dataset.k}" data-id="${esc(el.dataset.id)}" title="${o.ld ? 'Cambiar la fecha' : 'Poner una fecha'}" style="left:${c}px;top:${cy + HANG + el.offsetHeight + 15}px">${esc(o.ld || '+ fecha')}</button>`; });
    if (drag && BD.hang?.id===l.id && BD.hang.at!=null){ const c = BD.hang.at, y = lineY(l, c); h += `<div class="hueco" style="left:${c - drag.offsetWidth/2}px;top:${y+HANG}px;width:${drag.offsetWidth}px;height:${drag.offsetHeight}px"></div>` + pegSVG(c, y); }
    else if (!hung.length && !drag){ const c = l.x1 + w/2; h += `<div class="hueco invita" style="left:${c-113}px;top:${lineY(l, c)+HANG}px;width:226px;height:136px"><span>Colgá acá<br>la primera ficha</span></div>` + pegSVG(c, lineY(l, c)); }
  }
  const html = ls.length ? `<svg class="twine" aria-hidden="true"><defs><linearGradient id="pegw" x2="1" y2="0"><stop stop-color="#e9c48c"/><stop offset=".5" stop-color="#d3a567"/><stop offset="1" stop-color="#a87a43"/></linearGradient></defs>${tw}</svg>${h}` : ''; if (box._h!==html){ box._h = html; box.innerHTML = html; }
}
function newLine(){
  const bd = $('board'), w = $('bwrap'); if (!bd) return; const z = Z(), vx = w.scrollLeft/z, vy = w.scrollTop/z, W_ = Math.round(Math.max(520, Math.min(1120, w.clientWidth/z - 90))), x = Math.round(vx + 40), bs = boardEls().map(rectOf).concat(scopeLines().map(l=>({x:l.x1, y:l.y1-30, w:l.x2-l.x1, h:270}))); let y = Math.round(vy + 60);
  for (let i = 0; i < 200 && bs.some(b=>b.x < x+W_ && b.x+b.w > x && b.y < y+250 && b.y+b.h > y-40); i++) y += 20;
  const l = {id:newId('l'), scope:bscope(), name:'', x1:x, y1:y, x2:x+W_, y2:y, created:Date.now(), updated:Date.now()}; lastRec = 0; put('l', l); render(); sfx('pin');
  requestAnimationFrame(()=>{ if ((y+230)*z > w.scrollTop + w.clientHeight) w.scrollTo({top:(y-60)*z, behavior:'smooth'}); });
}
$('addLine').onclick = newLine;
function lineEven(id){ const l0 = S.lines.get(id), its = lineItems(id).sort((a,b)=>a.c-b.c), n = its.length; if (!n){ toast('Todavía no colgaste nada'); return; }
  const need = its.reduce((t,a)=>t+a.w, 0) + LGAP*(n-1) + LPAD*2, x2 = Math.max(l0.x2, Math.round(l0.x1 + need)), l = {...l0, x2}, gap = (x2-l.x1-LPAD*2 - its.reduce((t,a)=>t+a.w, 0))/(n+1), g = n > 1 && gap < LGAP ? (x2-l.x1-LPAD*2 - its.reduce((t,a)=>t+a.w, 0))/(n-1) : gap; let x = l.x1 + LPAD + (g===gap ? g : 0);
  its.forEach(a=>{ a.c = x + a.w/2; x += a.w + g; }); lastRec = 0; const t = Date.now(); if (x2!==l0.x2) put('l', {...l, updated:t}); lineSave(l, its, t); render(); sfx('paper'); }
function unhang(els){ const t = Date.now(); els.forEach(([k,id])=>{ const o = mapOf(k).get(id); if (o){ const {ln, ...r} = o; put(k, {...r, updated:t}); } }); }
const hungOf = id => ['c','s','n'].flatMap(k=>[...mapOf(k).values()].filter(o=>o.ln===id).map(o=>[k, o.id]));
function lineClear(id){ const h = hungOf(id); if (!h.length){ toast('No hay nada colgado'); return; } lastRec = 0; unhang(h); render(); toast('Descolgué todo. Las fichas quedan en el corcho', undo); }
function delLine(id){ lastRec = 0; unhang(hungOf(id)); drop('l', id); render(); sfx('crumple'); toast('Cordel borrado. Las fichas quedan en el corcho', undo); }
const hungRows = (k, id) => { const o = mapOf(k).get(id); return o?.ln && S.lines.has(o.ln) ? [{icon:IC.name, label:'Fecha en el cordel…', run:()=>askLd(k, id)}, {icon:IC.back, label:'Descolgar', run:()=>{ lastRec = 0; unhang([[k, id]]); render(); }}] : []; };
function askLd(k, id){ const o = mapOf(k).get(id), el = document.querySelector(`.dtag[data-id="${CSS.escape(id)}"]`); if (o) askBoardName('Fecha o momento', o.ld || '', el, v=>setObj(k, id, {ld:v || undefined}), ()=>'', true); }
function lineMenu(id, at){
  closeTMenu(); const l = S.lines.get(id), bd = $('board'); if (!l || !bd) return; const r = bd.getBoundingClientRect(), m = document.createElement('div'); m.className = 'tmenu gmenu lmenu'; m.style.left = (at.clientX - r.left)/Z() + 'px'; m.style.top = (at.clientY - r.top)/Z() + 'px'; m.style.transform = 'translate(-50%, 14px)';
  m.innerHTML = `<div class="trow"><input class="tlab" maxlength="40" placeholder="Nombre del cordel…" value="${esc(l.name||'')}" aria-label="Nombre del cordel"></div><div class="trow gacts"><button class="gdraw" data-q="even">Ordenar parejo</button><button class="gdraw" data-q="clear">Descolgar todo</button></div><div class="trow gacts"><button class="gdraw" data-q="lock">${l.lock ? IC.unlock : IC.lock}<span>${l.lock ? 'Destrabar' : 'Trabar'}</span></button><button class="gdraw" data-q="del">Borrar cordel</button></div>`;
  const inp = m.querySelector('.tlab'); inp.addEventListener('input', ()=>{ put('l', {...S.lines.get(id), name:inp.value.trim().slice(0,40), updated:Date.now()}); drawLines(); }); inp.addEventListener('keydown', ev=>{ if (ev.key==='Enter' || ev.key==='Escape'){ ev.preventDefault(); m.remove(); } });
  m.onclick = ev => { const q = ev.target.closest('[data-q]')?.dataset.q; if (!q) return; m.remove(); if (q==='even') lineEven(id); else if (q==='clear') lineClear(id); else if (q==='del') delLine(id); else { lastRec = 0; setObj('l', id, {lock:!l.lock}); sfx('pin'); } };
  bd.appendChild(m); const mr = m.getBoundingClientRect(), dx = Math.min(0, innerWidth - 8 - mr.right) || Math.max(0, 8 - mr.left); if (dx) m.style.left = (parseFloat(m.style.left) + dx/Z()) + 'px'; if (mr.bottom > innerHeight - 60) m.style.transform = 'translate(-50%, calc(-100% - 16px))'; if (!l.name) inp.focus({preventScroll:true});
}
/* mover el cordel entero, o estirarlo desde una chinche; lo colgado va con él */
$('desk').addEventListener('pointerdown', e=>{
  const h = e.target.closest?.('#lines [data-l]'); if (!h || e.button || DRAW || LASSO || BD || e.shiftKey) return; const l0 = S.lines.get(h.dataset.l); if (!l0) return;
  e.stopPropagation(); e.preventDefault(); closeTMenu(); traceOff(); if (SEL.size) clearSel(); document.activeElement?.blur?.();
  if (h.matches('.ltack')){ lastRec = 0; setObj('l', l0.id, {lock:false}); sfx('pin'); toast('Destrabado', undo); return; }
  const end = +h.dataset.e || 0, tag = h.matches('.dtag'), its = lineItems(l0.id), minW = Math.max(300, its.reduce((t,a)=>t+a.w+LGAP, 0) - LGAP + LPAD*2), stuck = l0.lock || viewLocked(); let moved = false, l = l0, arr = its;
  dragWith(e, ev=>{ const dx = (ev.clientX-e.clientX)/Z(), dy = (ev.clientY-e.clientY)/Z(); if (!moved && Math.hypot(dx,dy)*Z() < 5) return; if (stuck || tag){ if (!moved && stuck && !tag) toast(viewLocked() ? 'La vista está trabada' : 'Está trabado. Tocá el candado para destrabar'); moved = true; return; } moved = true;
      if (!end){ const mx = Math.max(dx, 16-l0.x1), my = Math.max(dy, 34-Math.min(l0.y1, l0.y2)); l = {...l0, x1:l0.x1+mx, x2:l0.x2+mx, y1:l0.y1+my, y2:l0.y2+my}; arr = its.map(a=>({...a, c:a.c+mx})); }
      else { const lim = (y, o) => Math.max(34, Math.max(o-160, Math.min(o+160, y))); l = end===1 ? {...l0, x1:Math.max(16, Math.min(l0.x2-minW, l0.x1+dx)), y1:lim(l0.y1+dy, l0.y2)} : {...l0, x2:Math.max(l0.x1+minW, l0.x2+dx), y2:lim(l0.y2+dy, l0.y1)};
        const k = (l.x2-l.x1)/(l0.x2-l0.x1); arr = lineFit(its.map(a=>({...a, c:l.x1 + (a.c-l0.x1)*k})), l).arr; }
      LDRAG = {id:l0.id, x1:l.x1, x2:l.x2, y1:l.y1, y2:l.y2}; lineSet(l, arr); drawThreads(); },
    ()=>{ BD = null; LDRAG = null; if (!moved){ if (tag) askLd(h.dataset.k, h.dataset.id); else lineMenu(l0.id, e); return; } if (stuck || tag) return;
      const R_ = Math.round; l = {...l0, x1:R_(l.x1), x2:R_(l.x2), y1:R_(l.y1), y2:R_(l.y2), updated:Date.now()}; lastRec = 0; put('l', l); lineSave(l, arr); render(); sfx('pin'); });
}, true);

/* ---------- Anotador: un librito con renglones por tablero ---------- */
const PAD_MAX = 60;
const padDoc = () => { const p = S.pads.get(BOARD); return p?.pages?.length ? p : {id:BOARD, i:0, pages:[{id:'h1', text:''}]}; };
const padPref = o => { P.pad = {...(P.pad||{}), ...o}; savePrefs(); };
function padPut(p){ p = {...p, updated:Date.now()}; if (p.pages.every(x=>!x.text.trim()) && !S.pads.has(p.id)) return; S.pads.set(p.id, p); touch('p', p.id); }
let padI = null, padWs = null;
function padAt(p){ if (padWs !== BOARD || padI==null){ padWs = BOARD; padI = +p.i||0; } return padI = Math.max(0, Math.min(p.pages.length-1, padI)); }
function padPaint(){
  if ($('pad').hidden) return; const p = padDoc(), i = padAt(p), ta = $('padTa'), t = p.pages[i].text, last = i===p.pages.length-1;
  if (ta.value !== t){ const a = ta.selectionStart; ta.value = t; if (document.activeElement===ta) ta.setSelectionRange(Math.min(a, t.length), Math.min(a, t.length)); }
  $('padB').textContent = boardName(BOARD); $('padN').textContent = `${i+1} de ${p.pages.length}`; $('padPrev').disabled = i===0;
  const nx = $('padNext'); nx.textContent = last ? '+' : '›'; nx.title = last ? 'Hoja nueva' : 'Hoja siguiente'; nx.setAttribute('aria-label', nx.title); nx.disabled = last && (!t.trim() || p.pages.length >= PAD_MAX);
  $('padDel').hidden = p.pages.length===1 && !t.trim(); $('pad').style.setProperty('--left', Math.min(5, p.pages.length-1-i));
}
function padPlace(){
  const el = $('pad'), q = P.pad||{}, small = innerWidth < 640, fl = !!q.float && !small; el.classList.toggle('float', fl);
  const w = Math.max(280, Math.min(innerWidth-24, q.w||400)), h = Math.max(260, Math.min(innerHeight-110, q.h||470)); el.style.width = small ? '' : w+'px'; el.style.height = small ? '' : h+'px';
  if (fl){ el.style.left = Math.max(8, Math.min(innerWidth-w-8, q.x ?? innerWidth-w-60)) + 'px'; el.style.top = Math.max(8, Math.min(innerHeight-h-8, q.y ?? innerHeight-h-90)) + 'px'; el.style.bottom = ''; } else { el.style.left = el.style.top = ''; el.style.bottom = document.querySelector('.status').offsetHeight + 'px'; }
  const b = $('padFloat'); b.setAttribute('aria-pressed', fl); b.title = fl ? 'Volver a guardarlo abajo' : 'Soltarlo como ventana'; b.setAttribute('aria-label', b.title);
  b.innerHTML = `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${fl ? '<path d="M4 20h16M12 4v11M7.5 10.5L12 15l4.5-4.5"/>' : '<path d="M14 4h6v6M20 4l-9 9M10 6H5v13h13v-5"/>'}</svg>`;
}
function padToggle(on = $('pad').hidden, focus = true){
  const el = $('pad'); if (on === !el.hidden) return; el.hidden = !on; $('padBtn').setAttribute('aria-expanded', on); padPref({open:on});
  if (on){ padPlace(); padPaint(); sfx('paper'); if (focus) $('padTa').focus({preventScroll:true}); } else if (focus) $('padBtn').focus({preventScroll:true});
}
function padGo(d){
  const p = padDoc(), i = padAt(p); let q = p; if (d > 0 && i===p.pages.length-1){ if (!p.pages[i].text.trim() || p.pages.length >= PAD_MAX) return; q = {...p, pages:[...p.pages, {id:newId('h'), text:''}]}; } if (i+d < 0) return;
  padI = i + d; padPut({...q, i:padI}); padPaint(); const g = $('padPage'); g.classList.remove('fwd','bwd'); void g.offsetWidth; g.classList.add(d > 0 ? 'fwd' : 'bwd'); sfx('paper'); $('padTa').scrollTop = 0; $('padTa').focus({preventScroll:true});
}
/* al borrar un tablero, lo anotado pasa al anotador principal */
function padMove(id){
  const p = S.pads.get(id); if (!p || id===MAIN) return; const keep = p.pages.filter(x=>x.text.trim());
  if (keep.length){ const m = S.pads.get(MAIN), old = (m?.pages||[]).filter(x=>x.text.trim()); padPut({id:MAIN, i:m?.i||0, pages:[...old, ...keep]}); } S.pads.delete(id); touch('p', id);
}
$('padBtn').onclick = () => padToggle(); $('padX').onclick = () => padToggle(false); $('padPrev').onclick = () => padGo(-1); $('padNext').onclick = () => padGo(1);
/* lo elegido en el anotador se hace ficha con el botón, o llevándolo al corcho; en la hoja queda igual */
const padSel = () => { const t = $('padTa'); return t.value.slice(t.selectionStart, t.selectionEnd).trim(); };
function padSelPaint(){ if ($('pad').hidden) return; const t = document.activeElement===$('padTa') ? padSel() : '', k = t.length > 1 ? textParts(t).length : 0, b = $('padCard'); b.hidden = !k; b.disabled = k > 8; $('padDel').classList.toggle('tapado', !!k); if (k) b.textContent = k===1 ? 'Hacer ficha' : k > 8 ? 'Es muy largo' : `Hacer ${k} fichas`; }
function padMake(at, t = padSel()){
  if (t.length < 2 || textParts(t).length > 8) return; if (cur) commit(); lastRec = 0; const desk = !!fview() && !fileV(); if (desk && at) return;
  const {made} = textCards(t, at); $('padTa').setSelectionRange($('padTa').selectionEnd, $('padTa').selectionEnd); padSelPaint(); sfx('paper'); render();
  toast(made.length===1 ? `Ficha ${made[0].code} creada con lo del anotador` : `${made.length} fichas creadas con lo del anotador`, undo);
  requestAnimationFrame(()=>{ const el = document.querySelector(`#desk [data-id="${made[0].id}"]`); if (el){ el.classList.add('spot'); setTimeout(()=>el.classList.remove('spot'), 2200); } });
}
document.addEventListener('selectionchange', padSelPaint); $('padTa').addEventListener('select', padSelPaint); $('padTa').addEventListener('blur', ()=>setTimeout(padSelPaint, 0));
$('padCard').addEventListener('pointerdown', e=>e.preventDefault()); $('padCard').onclick = () => padMake();
let PADD = false; $('padTa').addEventListener('dragstart', e=>{ const t = padSel(); PADD = t.length > 1 && t; if (PADD) e.dataTransfer.effectAllowed = 'copy'; }); document.addEventListener('dragend', ()=>PADD = false, true);
document.addEventListener('dragover', e=>{ if (PADD && e.target.closest?.('#desk')){ e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } }, true);
document.addEventListener('drop', e=>{ if (!PADD || !e.target.closest?.('#desk')) return; e.preventDefault(); e.stopPropagation(); const t = PADD; PADD = false; const b = $('board'); if (!b) return padMake(undefined, t); const r = b.getBoundingClientRect(); padMake({x:Math.max(0, (e.clientX - r.left)/Z() - BW/2), y:Math.max(8, (e.clientY - r.top)/Z() - 20)}, t); }, true);
/* abre el anotador en una hoja, con lo buscado elegido */
function padOpen(id, q){ const p = padDoc(), i = p.pages.findIndex(x=>x.id===id); if (i < 0) return; padWs = BOARD; padI = i; if ($('pad').hidden) padToggle(true, false); padPaint(); const ta = $('padTa'), w = (q || '').trim().split(/\s+/)[0] || '', at = w ? norm(ta.value).indexOf(norm(w)) : -1; ta.focus({preventScroll:true}); if (at >= 0 && norm(ta.value).length===ta.value.length){ ta.setSelectionRange(at, at + w.length); ta.scrollTop = Math.max(0, ta.scrollHeight*at/ta.value.length - ta.clientHeight/2); } }
$('padFloat').onclick = () => { padPref({float:!P.pad?.float}); padPlace(); };
$('padTa').addEventListener('input', ()=>{ const p = padDoc(), i = padAt(p); padPut({...p, i, pages:p.pages.map((x,j)=>j===i ? {...x, text:$('padTa').value} : x)}); padPaint(); });
$('padDel').onclick = () => {
  const p = padDoc(), i = padAt(p), ws = BOARD, g = p.pages[i], left = p.pages.filter((_,j)=>j!==i); padPut({...p, i:Math.max(0, i-1), pages:left.length ? left : [{id:newId('h'), text:''}]}); padI = Math.max(0, i-1); padPaint(); sfx('crumple');
  if (g.text.trim()) toast('Hoja arrancada', ()=>{ const q = S.pads.get(ws) || {id:ws, pages:[]}, pg = q.pages.filter(x=>x.text.trim() || q.pages.length > 1); pg.splice(Math.min(i, pg.length), 0, g); if (BOARD===ws) padI = Math.min(i, pg.length-1); padPut({...q, i, pages:pg}); padPaint(); });
};
$('pad').addEventListener('keydown', e=>{ if (e.key==='Escape'){ e.preventDefault(); e.stopPropagation(); padToggle(false); } else if (e.altKey && (e.key==='PageDown' || e.key==='PageUp')){ e.preventDefault(); padGo(e.key==='PageDown' ? 1 : -1); } });
/* moverlo desde la tapa (si está abajo, al tirar se suelta) y estirarlo desde la esquina */
$('pad').addEventListener('pointerdown', e=>{
  const el = $('pad'), rs = e.target.closest('.padres'), hd = e.target.closest('.padh'); if (e.button || innerWidth < 640 || (!rs && (!hd || e.target.closest('button')))) return; e.preventDefault();
  const r = el.getBoundingClientRect(), x0 = e.clientX, y0 = e.clientY, dock = !el.classList.contains('float'); let moved = false; (rs||hd).setPointerCapture(e.pointerId);
  const mv = v => { const dx = v.clientX-x0, dy = v.clientY-y0; if (!moved && Math.hypot(dx, dy) < (dock && !rs ? 10 : 3)) return; moved = true;
      if (rs) P.pad = {...P.pad, w:dock ? r.width-dx : r.width+dx, h:dock ? r.height-dy : r.height+dy}; else P.pad = {...P.pad, float:true, x:r.left+dx, y:r.top+dy}; padPlace(); },
    up = () => { (rs||hd).removeEventListener('pointermove', mv); (rs||hd).removeEventListener('pointerup', up); (rs||hd).removeEventListener('pointercancel', up); if (moved){ const z = el.getBoundingClientRect(); padPref({w:Math.round(z.width), h:Math.round(z.height), ...(el.classList.contains('float') ? {x:Math.round(z.left), y:Math.round(z.top)} : {})}); } };
  (rs||hd).addEventListener('pointermove', mv); (rs||hd).addEventListener('pointerup', up); (rs||hd).addEventListener('pointercancel', up);
});
document.querySelector('.padh').addEventListener('dblclick', e=>{ if (!e.target.closest('button')) $('padFloat').click(); });
addEventListener('resize', ()=>{ if (!$('pad').hidden) padPlace(); });

/* ---------- Marcas: sellos, banderitas y estrellitas ---------- */
let MARK = null; // {k:'s'|'f'|'p'|'x', v, ids}: lo elegido en el panel; con ids se aplica a esas fichas, sin ids se toca la ficha
const STAMPS = [['REVISADO','azul'],['URGENTE','roja'],['DUDOSO','roja'],['LISTO','verde']], MKMAX = {s:3, f:4, p:4, x:8};
const XAT = {j:[.86,.72,8], l:[.93,.11,4], h:[.84,.6,0], b:[.88,0,0], c:[.76,.6,180], d:[.45,.76,5]}; // dónde va cada una si no se dice, y cuánto se tuerce
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; };
/* los de siempre, los propios y los que ya se usaron en alguna ficha (así aparecen también en otro equipo) */
function stampList(){ const m = new Map(STAMPS); (P.stamps||[]).forEach(([t,c])=>m.set(t, c)); for (const c of S.cards.values()) for (const x of c.mk?.s || []) if (!m.has(x.t)) m.set(x.t, x.c); return [...m].map(([t,c])=>[t, P.stInk?.[t] || c]); }
function setMarks(id, f){ // f cambia una copia de las marcas de la ficha
  const c = S.cards.get(id); if (!c) return false; const m = {...c.mk, s:[...(c.mk?.s||[])], f:[...(c.mk?.f||[])], p:[...(c.mk?.p||[])], x:[...(c.mk?.x||[])]}; if (f(m)===false) return false;
  const l = Object.fromEntries(Object.entries(m).filter(([,l])=>Array.isArray(l) ? l.length : l != null)), mk = Object.keys(l).length ? l : undefined; if (cur?.id===id) change({mk}); else put('c', {...c, mk, updated:Date.now()});
  const n = S.cards.get(id); document.querySelectorAll(`#desk .card[data-id="${CSS.escape(id)}"]`).forEach(el=>{ el.querySelectorAll('.mks, .flg, .mx-b').forEach(x=>x.remove()); const ring = el.querySelector('.face > .ttl'); if (ring && (ringAt(n) >= 0 || ring.querySelector('.rnd'))) ring.innerHTML = ttlHTML(n, split(n.text)[0]); (el.querySelector(':scope > .ip') || el).insertAdjacentHTML('beforeend', marksHTML(n)); el.classList.toggle('hasf', !!n.mk?.f || hasRib(n)); el.classList.toggle('hasp', !!n.mk?.p); el.classList.toggle('hass', !!n.mk?.s); el.style.setProperty('--pd', n.mk?.p?.length || 0); }); if ($('lxS')) lxFresh(id);
  return true;
}
const sameMk = (k, a, b) => k==='p' ? a===b : k==='f' ? a.c===b.c && (a.t||'')===(b.t||'') : k==='x' ? a.k===b.k && a.v===b.v : a.t===b.t;
const hasMk = (id, k, v) => (S.cards.get(id)?.mk?.[k] || []).some(x=>sameMk(k, x, v));
function addMk(id, k, v, at){
  return setMarks(id, m=>{ const l = m[k], i = l.findIndex(x=>sameMk(k, x, v)); if (k==='s'){ const q = {...v, r:Math.round((Math.random()*14-8)*10)/10, x:at?.x ?? .6 - l.length*.06, y:at?.y ?? .68 - l.length*.2}; if (i >= 0) l.splice(i, 1); else if (l.length >= MKMAX.s){ toast('Entran tres sellos por ficha'); return false; } l.push(q); return; }
    if (i >= 0) return false; if (k==='x'){ if (l.length >= MKMAX.x){ toast('Entran ocho por ficha'); return false; } if (v.k==='j') stkUse(v.v); const [x, y, rr] = XAT[v.k], n = l.filter(o=>o.k===v.k).length, ring = v.v==='circulo'; l.push(ring ? v : {...v, x:at?.x ?? Math.max(.1, x - n*(v.k==='j' ? .16 : .11) - (v.k==='l' ? m.p.length*.084 : 0)), ...(v.k==='b' ? {} : {y:at?.y ?? y}), ...(rr ? {r:Math.round((Math.random()*2-1)*rr*10)/10} : {})}); return; }
    if (l.length >= MKMAX[k]){ toast(k==='f' ? 'Entran cuatro banderitas por ficha' : 'Entran cuatro estrellitas por ficha'); return false; } l.push(v); });
}
const offMk = (id, k, v) => setMarks(id, m=>{ m[k] = m[k].filter(x=>!sameMk(k, x, v)); });
function markNow(){ // la marca elegida, con lo que diga el panel en este momento
  const {k, v} = MARK; if (k==='s') return {t:v, c:(stampList().find(x=>x[0]===v) || [0,'azul'])[1], ...(P.stDate ? {d:today()} : {})}; if (k==='f') return {c:v, ...(MARK.ch ? {t:MARK.ch} : {})}; return k==='x' ? xOf(v) : v;
}
function markPick(k, v){
  if (!MARK) return; const same = MARK.k===k && MARK.v===v; Object.assign(MARK, {k, v}); lastRec = 0;
  if (MARK.ids){ const ids = MARK.ids.filter(id=>S.cards.has(id)), m = markNow();
    if (k!=='s' && ids.every(id=>hasMk(id, k, m))) toast('Ya está puesta. Para sacarla, tocala abajo, en «Ya puestas»');
    else { ids.forEach(id=>{ const o = k==='s' && S.cards.get(id).mk?.s?.find(x=>x.t===m.t); if (k==='s' || !hasMk(id, k, m)) addMk(id, k, m, o); }); sfx(k==='s' ? 'stamp' : 'paper'); } }
  else if (same) MARK.k = MARK.v = null;
  markPaint();
}
function marksOpen(ids){
  ids ||= [...new Set(selEls().filter(clippable).map(el=>{ const o = keyObj(selKey(el)); return o.ref || o.id; }))]; if (!ids.length) ids = null;
  if ($('marks') && !ids && !MARK?.ids){ marksClose(); return; }
  marksClose(); if ($('bring')) bringClose(); MARK = {k:null, v:null, ids, ch:''}; const d = document.createElement('div'); d.id = 'marks'; d.setAttribute('role','dialog'); d.setAttribute('aria-label','Marcas'); if (P.view!=='free' && !cur && !$('lx')) d.className = 'low'; document.body.appendChild(d); document.body.classList.add('marking'); markPaint(); mkPlace(); sfx('paper');
}
/* una marca ya puesta: se arrastra para moverla, se tira fuera de la ficha para sacarla y con clic derecho se cambia */
const mkNm = (k, v) => k==='x' ? xNm(v) : {s:['Sello','o'], f:['Banderita','a'], p:['Estrellita','a']}[k], low1 = t => t[0].toLowerCase() + t.slice(1), mkQuit = (k, v) => { const [n, g] = mkNm(k, v); return `Quitar ${g==='o' ? 'el' : 'la'} ${low1(n)}`; }; let MKD = false;
function mkAt(t){
  const x = t.closest?.('[data-mk]'), card = x?.closest('#desk :is(.card,.lr)[data-id], #edCard'); if (!card || card.closest('.trashed')) return null;
  const ed = card.id==='edCard', id = ed ? cur?.id : card.dataset.id, r = x.getBoundingClientRect(); if (!S.cards.has(id) || Math.min(r.width, r.height) < 9) return null; // muy de lejos gana la ficha
  return {x, card, id, ed, k:x.dataset.mk[0], i:+x.dataset.mk.slice(1)};
}
function mkOff({id, k, i}){ lastRec = 0; const v = S.cards.get(id)?.mk?.[k]?.[i]; if (v && setMarks(id, m=>{ m[k].splice(i, 1); })){ sfx('paper'); toast(mkNm(k, v)[0] + ' afuera', undo); } }
function mkMenu(e, q){
  const {id, k, i, x, ed} = q, v = S.cards.get(id).mk?.[k]?.[i]; if (!v) return; const r = x.getBoundingClientRect(), at = {getBoundingClientRect:()=>r};
  const set = f => { lastRec = 0; setMarks(id, m=>{ const n = f(m[k][i]); m[k] = m[k].filter((o,j)=>j===i || !sameMk(k, o, n)).map(o=>o===v ? n : o); }); };
  const askTx = (title, t, max, blank, f) => { askBoardName(title, t, at, w=>f(w.replace(/\s+/g,' ').toUpperCase()), ()=>'', blank); $('bnIn').maxLength = max; $('bnIn').focus(); $('bnIn').select(); };
  const sw = k==='s' ? INKST.map(o=>({hex:o.hex, label:'Tinta ' + o.id, on:v.c===o.id, run:()=>set(n=>({...n, c:o.id}))})) : k==='f' ? FLAGS.map(o=>({hex:o.hex, label:'Banderita ' + o.id, on:v.c===o.id, run:()=>set(n=>({...n, c:o.id}))})) : k==='x' ? (v.k==='b' ? RIBS.map(o=>({hex:o.hex, label:'Señalador ' + o.id, on:v.v===o.id, run:()=>set(n=>({...n, v:o.id}))})) : v.k==='d' ? INKST.map(o=>({hex:o.hex, label:'Tinta ' + o.id, on:(v.c||'roja')===o.id, run:()=>set(n=>({...n, c:o.id}))})) : v.k==='j' ? [...new Set([v.v, ...(P.stkR||[]).filter(stkIs).slice(0, 7), ...Object.keys(XJ)])].slice(0, 12).map(o=>({spr:'j-' + o, label:stkNm(o) || 'Sticker', on:v.v===o, run:()=>set(n=>({...n, v:o}))})) : v.k==='h' && v.v!=='circulo' ? ['tilde','cruz'].map(o=>({spr:'h-' + o, label:XH[o][0], on:v.v===o, run:()=>set(n=>({...n, v:o}))})) : null) : DOTS.map(o=>({star:o.id, label:'Estrellita ' + DOTN(o.id), on:v===o.id, run:()=>set(()=>o.id)}));
  ctxOpen(e, [{icon:IC.trash, label:mkQuit(k, v), danger:true, run:()=>mkOff(q)}, ...(sw ? ['-', {sw, label:k==='x' && 'jh'.includes(v.k) ? 'Cambiar por' : 'Color'}] : []),
    ...(k==='x' && v.k==='l' ? [{icon:IC.name, label:'Cambiar la letra…', run:()=>askTx('Letra o número', v.v, 2, false, t=>set(n=>({...n, v:t})))}] : []), ...(k==='x' && v.k==='d' && v.v!==today() ? [{icon:IC.back, label:'Poner la fecha de hoy', run:()=>set(n=>({...n, v:today()}))}] : []),
    ...(k==='s' ? [{icon:IC.name, label:'Cambiar el texto…', run:()=>askTx('Texto del sello', v.t, 14, false, t=>set(n=>({...n, t})))}, {icon:IC.back, label:v.d ? 'Sacar la fecha' : 'Poner la fecha de hoy', run:()=>set(({d, ...n})=>d ? n : {...n, d:today()})}] : []),
    ...(k==='f' ? [{icon:IC.name, label:'Letra o número…', run:()=>askTx('Letra o número', v.t, 2, true, t=>set(({t:_, ...n})=>t ? {...n, t} : n))}] : []),
    ...(ed ? [] : ['-', {icon:IC.mark, label:'Más marcas…', run:()=>marksOpen([id])}])]);
}
/* el clip también se saca tirando de él */
function clipPull(e, cb){
  const r = cb.parentNode.getBoundingClientRect(), b = cb.getBoundingClientRect(), z = Z(), els = mates(cb.closest('.bi')); let g = null, tip = null, out = false;
  dragWith(e, ev=>{ const dx = ev.clientX-e.clientX, dy = ev.clientY-e.clientY;
    if (!g){ if (Math.hypot(dx, dy) < 5) return; g = cb.cloneNode(true); g.classList.add('mkg'); Object.assign(g.style, {left:b.left + 'px', top:b.top + 'px', right:'auto', width:cb.offsetWidth*z + 'px', height:cb.offsetHeight*z + 'px'}); tip = document.createElement('div'); tip.className = 'mktip'; tip.textContent = 'Soltalo para separar las fichas'; document.body.append(g, tip); cb.style.visibility = 'hidden'; sfx('paper'); }
    const p = 14*z; out = ev.clientX < r.left-p || ev.clientX > r.right+p || ev.clientY < r.top-40*z || ev.clientY > r.bottom+p; tip.hidden = !out; tip.style.left = Math.min(ev.clientX, innerWidth-230) + 'px'; tip.style.top = Math.min(ev.clientY, innerHeight-60) + 'px'; g.style.transform = `translate(${dx}px,${dy}px)`; },
  ev=>{ g?.remove(); tip?.remove(); cb.style.visibility = ''; if (ev.stop || ev.type!=='pointerup') return; if (!g){ if (!lpEat) clipTap(e); } else if (out) unclip(els); });
}
function mkDrag(e, q){
  const {x, card, id, k, i, ed} = q, bd = !ed && !!$('board'), sc = bd ? Z() : 1, r = card.getBoundingClientRect(), b = x.getBoundingClientRect(), W = card.offsetWidth*sc, H = card.offsetHeight*sc, list = !ed && !bd && P.view==='list', rib = k==='x' && x.matches('.mx-b'), pad = (k==='f' ? 36 : 12)*sc, cx = b.left + b.width/2, cy = b.top + b.height/2;
  let g = null, tip = null, out = false; MKD = true;
  dragWith(e, ev=>{ const dx = ev.clientX-e.clientX, dy = ev.clientY-e.clientY;
    if (!g){ if (Math.hypot(dx, dy) < 5) return; const cs = getComputedStyle(x); g = x.cloneNode(true); g.className = 'mkg' + (k==='x' ? ' ' + x.className : ''); g.removeAttribute('data-mk');
      for (const p of ['font','letterSpacing','color','background','border','borderRadius','padding','boxShadow','textShadow','textAlign','boxSizing','whiteSpace','opacity','rotate']) g.style[p] = cs[p];
      g.querySelectorAll('small').forEach((n,j)=>{ const c = getComputedStyle(x.querySelectorAll('small')[j]); for (const p of ['display','font','letterSpacing','margin']) n.style[p] = c[p]; });
      Object.assign(g.style, {width:x.offsetWidth + 'px', height:x.offsetHeight + 'px', boxSizing:'border-box', right:'auto', left:cx - x.offsetWidth/2 + 'px', top:cy - x.offsetHeight/2 + 'px'});
      tip = document.createElement('div'); tip.className = 'mktip'; tip.textContent = mkNm(k, S.cards.get(id).mk[k][i])[1]==='o' ? 'Soltalo para sacarlo' : 'Soltala para sacarla'; document.body.append(g, tip); x.classList.add('fuera'); sfx('paper'); }
    out = ev.clientX < r.left-pad || ev.clientX > r.right+pad || ev.clientY < r.top-pad || ev.clientY > r.bottom+pad;
    g.classList.toggle('saca', out); tip.hidden = !out; tip.style.left = Math.min(ev.clientX, innerWidth-180) + 'px'; tip.style.top = Math.min(ev.clientY, innerHeight-60) + 'px';
    g.style.transform = `translate(${k==='f' && !out ? 0 : dx}px,${rib && !out ? 0 : dy}px) scale(${sc*1.06})`; g.dx = dx; g.dy = dy; },
  ev=>{ MKD = false; g?.remove(); tip?.remove(); x.classList.remove('fuera'); if (ev.stop || ev.type!=='pointerup') return;
    if (!g){ if (lpEat) return; if (MARK?.k && !MARK.ids && !ed) mkPut(card, MARK.k, markNow(), e); else if (ed) mkMenu({clientX:e.clientX, clientY:e.clientY}, q); else if (bd && x.closest('.bi[data-cl]')) clipTap(e); else if (list){ lxPick('c:' + id); if (!lxWide()) open(id); } else open(id, bd ? undefined : shown); return; }
    if (out) return mkOff(q); if (list || k==='p') return; lastRec = 0; const lim = (v, a, z) => Math.round(Math.max(a, Math.min(z, v))*1000)/1000;
    if (x.matches('.mx-o')) return; setMarks(id, m=>{ const o = m[k][i]; m[k][i] = rib ? {...o, x:lim((+o.x || .88) + g.dx/W, .06, .94)} : k==='x' ? {...o, x:lim((+o.x || .8) + g.dx/W, .06, .94), y:lim((+o.y || .7) + g.dy/H, .07, .93)} : k==='s' ? {...o, x:lim((+o.x || .6) + g.dx/W, .16, .84), y:lim((+o.y || .66) + g.dy/H, .12, .88)} : {...o, y:lim((x.offsetTop*sc + g.dy)/H, .02, .84)}; }); sfx(k==='s' ? 'stamp' : 'paper'); });
}
document.addEventListener('pointerdown', e=>{
  if (e.button || BD || DRAW || LASSO || SEL.size || e.shiftKey) return; const cb = e.target.closest?.('#board .clipb'); if (cb && !viewLocked() && !mates(cb.closest('.bi')).some(m=>keyObj(selKey(m))?.lock)){ e.stopPropagation(); e.preventDefault(); closeTMenu(); traceOff(); clipPull(e, cb); return; }
  const q = mkAt(e.target); if (!q) return;
  if (!q.ed){ if (e.pointerType!=='mouse' && !$('board')) return; if ($('board')){ const o = keyObj(selKey(q.card.closest('.bi') || q.x)); if (viewLocked() || o?.lock) return; } }
  e.stopPropagation(); if (e.pointerType==='mouse') e.preventDefault(); closeTMenu(); traceOff(); mkDrag(e, q);
}, true);
document.addEventListener('dragstart', e=>{ if (MKD){ e.preventDefault(); e.stopImmediatePropagation(); } }, true);
/* el panel se corre tomándolo de la chapa, para que no tape las fichas */
let MKPOS = null;
document.addEventListener('pointerdown', e=>{
  const h = !e.button && !BD && innerWidth >= 700 && !e.target.closest?.('button') && e.target.closest?.('#marks .mkh'); if (!h) return; e.preventDefault(); const d = $('marks'), r = d.getBoundingClientRect();
  dragWith(e, ev=>{ MKPOS = [r.left + ev.clientX - e.clientX, r.top + ev.clientY - e.clientY]; mkPlace(); }, ()=>{});
});
function mkPlace(){ const d = $('marks'); if (!d) return; if (!MKPOS || innerWidth < 700){ d.style.cssText = ''; return; } const x = Math.max(8, Math.min(innerWidth - d.offsetWidth - 8, MKPOS[0])), y = Math.max(8, Math.min(innerHeight - 120, MKPOS[1])); d.style.cssText = `left:${x}px;top:${y}px;right:auto;bottom:auto;max-height:${innerHeight - y - 12}px`; }
addEventListener('resize', ()=>mkPlace());
function marksClose(){ MARK = null; albEnd(); $('marks')?.remove(); document.body.classList.remove('marking','mkarm'); $('tamMk').setAttribute('aria-pressed', false); }
/* lo que ya tienen las fichas elegidas, cada cosa con su × */
function mkWorn(ids){
  const l = MARK.worn = []; ids.forEach(id=>{ const m = S.cards.get(id)?.mk || {}; for (const k of ['s','f','p','x']) (m[k]||[]).forEach(v=>(k==='x' && !xKnown(v)) || l.some(o=>o.k===k && sameMk(k, o.v, v)) || l.push({k, v})); }); if (!l.length) return '';
  return `<div class="hq worn" role="group" aria-label="Marcas puestas"><span>Ya puestas. Tocá una para sacarla:</span>${l.map(({k,v},i)=>{ const n = k==='s' ? 'el sello ' + v.t : k==='f' ? 'la banderita ' + v.c + (v.t ? ' ' + v.t : '') : k==='x' ? (xNm(v)[1]==='o' ? 'el ' : 'la ') + low1(xNm(v)[0]) : 'la estrellita ' + DOTN(v); if (k==='x') return `<button class="mkw wx" data-off="${i}" title="Quitar ${esc(n)}" aria-label="Quitar ${esc(n)}"><i class="${v.k==='l' ? 'dy' : v.k==='d' ? 'fdt' : xSpr(v)}" style="--c:${by(INKST, v.c || 'roja').hex}">${v.k==='l' ? esc(v.v) : v.k==='d' ? esc(stDate(v.v)) : ''}</i><b aria-hidden="true">×</b></button>`; return `<button class="mkw w${k}" data-off="${i}" title="Quitar ${esc(n)}" aria-label="Quitar ${esc(n)}" style="${k==='p' ? `--e:var(--e-${by(DOTS,v).id})` : `--c:${by(k==='s' ? INKST : FLAGS, v.c).hex}`}"><i>${esc(k==='p' ? '' : v.t||'')}</i><b aria-hidden="true">×</b></button>`; }).join('')}</div>`;
}
/* pone una marca en una ficha de las que se ven; at = dónde se tocó o se soltó */
function mkPut(card, k, m, at, dropped){
  const id = card.id==='edCard' ? cur?.id : card.dataset.id, r = card.getBoundingClientRect(), mini = !!card.closest('.tam0, .tam1'), list = mini || (P.view==='list' && !$('board') && card.id!=='edCard'), lim = (v, a) => Math.round(Math.max(a, Math.min(1-a, v))*1000)/1000; lastRec = 0;
  if (!id) return;
  if (k==='s'){ if (addMk(id, 's', m, list ? null : {x:lim((at.clientX-r.left)/r.width, .2), y:lim((at.clientY-r.top)/r.height, .14)})){ sfx('stamp'); if (mini) toast(`Sello ${m.t} puesto. Se ve desde el tamaño mediano`, undo); } return; }
  if (k==='x'){ const at2 = list ? null : {x:lim((at.clientX-r.left)/r.width, .06), y:lim((at.clientY-r.top)/r.height, .07)}, nm = xNm(m);
    if (hasMk(id, k, m)){ if (!dropped || list || m.v==='circulo') toast(`Esa ficha ya tiene ${nm[1]==='o' ? 'ese' : 'esa'} ${low1(nm[0])}. Para sacarl${nm[1]}, arrastral${nm[1]} afuera`); else { setMarks(id, q=>{ q.x = q.x.map(o=>sameMk('x', o, m) ? {...o, x:at2.x, ...(o.k==='b' ? {} : {y:at2.y})} : o); }); sfx('paper'); } return; }
    if (addMk(id, k, m, at2)){ sfx(m.k==='d' ? 'stamp' : 'paper'); if (mini && 'jlcd'.includes(m.k)) toast(`${nm[0]} puest${nm[1]}. Se ve desde el tamaño mediano`, undo); } return; }
  const y = k==='f' && dropped && !list ? Math.round(Math.max(.02, Math.min(.84, (at.clientY-r.top)/r.height - .06))*1000)/1000 : null;
  if (hasMk(id, k, m)){ if (y===null) toast('Esa ficha ya la tiene. Para sacarla, arrastrala afuera'); else { setMarks(id, q=>{ q.f = q.f.map(x=>sameMk('f', x, m) ? {...x, y} : x); }); sfx('paper'); } return; }
  if (addMk(id, k, y===null ? m : {...m, y})) sfx('paper');
}
/* del panel a la ficha, arrastrando */
document.addEventListener('pointerdown', e=>{
  const b = !e.button && !BD && MARK && e.target.closest?.('#marks :is(.stc,.flq,.dtq,.mxq)'); if (!b || (e.pointerType==='touch' && b.closest('.albh'))) return; const q = b.dataset, k = q.st ? 's' : q.fl ? 'f' : q.xq ? 'x' : 'p', v = q.st || q.fl || q.xq || q.dt, r = b.getBoundingClientRect(); let g = null, on = null;
  const mark = c => { if (c===on) return; on?.classList.remove('mkto'); on = c; on?.classList.add('mkto'); };
  dragWith(e, ev=>{ if (!g){ if (Math.hypot(ev.clientX-e.clientX, ev.clientY-e.clientY) < 6) return; g = b.cloneNode(true); g.removeAttribute('aria-pressed'); g.classList.add('mkg','nueva'); Object.assign(g.style, {left:r.left + 'px', top:r.top + 'px', width:r.width + 'px', height:r.height + 'px'}); document.body.appendChild(g); document.body.classList.add('mkfly'); sfx('paper'); }
    g.style.transform = `translate(${ev.clientX-e.clientX}px,${ev.clientY-e.clientY}px) scale(1.1)`; const c = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('#desk :is(.card,.lr)[data-id], #edCard:not(.flipped)'); mark(c && !c.closest('.trashed') ? c : null); },
  ev=>{ const c = on; mark(null); g?.remove(); document.body.classList.remove('mkfly'); if (ev.stop || ev.type!=='pointerup' || !MARK || !g || !c) return; // sin arrastrar es un clic, y lo atiende el panel
    const old = MARK; MARK = {...old, k, v}; const m = markNow(); MARK = old; mkPut(c, k, m, ev, true); markPaint(); });
});
function markPaint(){
  const d = $('marks'); if (!d) return; const {k, v, ids} = MARK, on = (a, b) => ids ? ids.every(id=>hasMk(id, a, a==='s' ? {t:b} : a==='f' ? {c:b, t:MARK.ch} : a==='x' ? xOf(b) : b)) : k===a && v===b, own = new Set((P.stamps||[]).map(x=>x[0]));
  const cur_ = k==='s' ? v : null, ink = cur_ && stampList().find(x=>x[0]===cur_)?.[1];
  const de = ids && (ids.length===1 ? `«${esc(titleOf(S.cards.get(ids[0]) || {text:''}) || 'esta ficha')}»` : `${ids.length} fichas`), top = d.querySelector('.mkb')?.scrollTop, rk = d.querySelector('.rack')?.scrollTop, dia = stDate(today()).split(' ');
  const pie = ids ? `Para <b>${de}</b>.<br>Tocá una marca para ponerla.` : k ? '<b>Tocá las fichas donde va.</b><br>Para sacarla, tirala afuera.' : `Arrastrala a la ficha.<br>Para sacarla, tirala afuera${matchMedia('(hover:none)').matches ? ' o dejá el dedo apoyado' : ''}.`;
  const T = P.mkTab|0, xq = (v, cls, h='') => { const o = xOf(v); return `<button class="mxq ${cls}" data-xq="${esc(v)}" title="${esc(xNm(o)[0])}" aria-label="${esc(xNm(o)[0])}" aria-pressed="${on('x', v)}">${h}</button>`; }, spr = (v, cls='') => xq(v, cls, `<i class="x-${v.replace(':','-')}"></i>`), af = ALB.el?.contains(document.activeElement) ? document.activeElement : null;
  d.classList.toggle('ancha', T===1); d.innerHTML = `<div class="mkh"><span class="mkp">MARCAS</span><span class="mkhh">Tocá las fichas donde va</span><button class="bx" data-mx aria-label="Cerrar">×</button></div><div class="mkc" role="tablist" aria-label="Cajoncitos de marcas">${['Sellos','Adhesivos','A mano'].map((t,i)=>`<button role="tab" data-mkt="${i}" aria-selected="${i===T}"${i===T ? '' : ' tabindex="-1"'}>${t}</button>`).join('')}</div><div class="mkb" role="tabpanel">
    ${T===0 ? `<div class="hq" role="group" aria-label="Sellos"><div class="rack">${stampList().map(([t,c])=>`<span class="stq"><button class="stc" data-st="${esc(t)}" aria-label="Sello ${esc(t)}" aria-pressed="${on('s',t)}" style="--c:${by(INKST,c).hex};--n:${[...t].length}"><span class="stb"><i>${esc(t)}</i></span></button>${own.has(t) ? `<button class="stx" data-stx="${esc(t)}" title="Sacar de la lista" aria-label="Quitar el sello ${esc(t)} de la lista">×</button>` : ''}</span>`).join('')}<label class="stq"><span class="stc stnv"><span class="stb"><input id="stNew" maxlength="14" placeholder="+ nuevo" autocomplete="off" aria-label="Sello nuevo: escribí el texto y Enter"></span></span></label></div>
    <div class="mki">${INKST.map(x=>`<button data-ink="${x.id}" title="Tinta ${x.id}" aria-label="Tinta ${x.id}" aria-pressed="${!!cur_ && x.id===ink}"${cur_ ? '' : ' disabled'} style="--c:${x.hex}"></button>`).join('')}<button class="fech" data-mdate title="${P.stDate ? 'El sello lleva la fecha de hoy' : 'Agregar la fecha de hoy al sello'}" aria-label="Fecha de hoy en el sello" aria-pressed="${!!P.stDate}">${dia.map(x=>`<b>${x}</b>`).join('')}</button></div></div>
    <div class="hq fdq">${xq('d:hoy', 'pap', `<i class="mx-d"><em>ANOTADO</em><b>${stDate(today())}</b></i>`)}<span>Fechador: pone<br>la fecha del día</span></div>` : T===1 ? `<div class="hq tacos" role="group" aria-label="Banderitas">${FLAGS.map(x=>`<button class="flq" data-fl="${x.id}" aria-label="Banderita ${x.id}" aria-pressed="${on('f',x.id)}" style="--c:${x.hex}"><em>${esc(MARK.ch)}</em></button>`).join('')}<input id="mkCh" maxlength="2" autocomplete="off" value="${esc(MARK.ch)}" placeholder="–" title="Letra o número de la banderita" aria-label="Letra o número de la banderita"></div>
    <div id="albBox"></div>` : `<div class="hq" role="group" aria-label="Lápiz rojo"><div class="hojl">${spr('h:tilde')}${spr('h:cruz')}${spr('h:circulo', 'cc')}</div><div class="lap" aria-hidden="true"></div></div>
    <div class="hq cint" role="group" aria-label="Señaladores">${RIBS.map(x=>spr('b:' + x.id)).join('')}</div>
    <div class="hq fdq">${spr('c:cafe', 'pap taz')}<span>Mancha de café,<br>solo de adorno</span></div>`}
    ${ids ? mkWorn(ids) : ''}<p class="mkn" aria-live="polite">${pie}</p></div>`;
  if (T===1){ albPut($('albBox')); if (af?.isConnected) af.focus({preventScroll:true}); } if (top) d.querySelector('.mkb').scrollTop = top; if (rk) d.querySelector('.rack').scrollTop = rk;
  document.body.classList.toggle('mkarm', !ids && !!k);
}
document.addEventListener('click', e=>{
  if (!MARK) return; const d = $('marks'), b = e.target.closest('button');
  if (d.contains(e.target)){ if (!b){ if (e.target.closest('.mkh') && innerWidth < 700 && document.body.classList.contains('mkarm')) markPick(MARK.k, MARK.v); return; } const q = b.dataset;
    if ('mx' in q) marksClose(); else if (q.st) markPick('s', q.st); else if (q.fl) markPick('f', q.fl); else if (q.dt) markPick('p', q.dt); else if (q.xq) markPick('x', q.xq); else if (q.mkt){ P.mkTab = +q.mkt; savePrefs(); if (!MARK.ids) MARK.k = MARK.v = null; markPaint(); d.querySelector('[aria-selected=true]').focus({preventScroll:true}); } else if (q.off){ const o = MARK.worn[+q.off]; lastRec = 0; MARK.ids.forEach(id=>hasMk(id, o.k, o.v) && offMk(id, o.k, o.v)); if (MARK.k===o.k) MARK.k = MARK.v = null; sfx('paper'); markPaint(); toast(mkNm(o.k, o.v)[0] + ' afuera', undo); }
    else if ('mdate' in q){ P.stDate = !P.stDate; savePrefs(); markPaint(); }
    else if (q.ink){ P.stInk = {...(P.stInk||{}), [MARK.v]:q.ink}; savePrefs(); if (MARK.ids){ lastRec = 0; MARK.ids.forEach(id=>hasMk(id, 's', {t:MARK.v}) && setMarks(id, m=>{ m.s = m.s.map(x=>x.t===MARK.v ? {...x, c:q.ink} : x); })); } markPaint(); }
    else if (q.stx){ P.stamps = (P.stamps||[]).filter(x=>x[0]!==q.stx); savePrefs(); if (MARK.v===q.stx) MARK.k = MARK.v = null; markPaint(); }
    return; }
  if (MARK.ids || !MARK.k) return; const c = e.target.closest('#desk :is(.card,.lr)[data-id]'); if (!c || c.closest('.trashed')) return;
  e.preventDefault(); e.stopPropagation(); mkPut(c, MARK.k, markNow(), e);
}, true);
document.addEventListener('input', e=>{ if (e.target.id==='mkCh' && MARK){ MARK.ch = e.target.value.trim().toUpperCase(); document.querySelectorAll('#marks .flq em').forEach(x=>{ x.textContent = MARK.ch; }); } });
document.addEventListener('keydown', e=>{
  if (!MARK || e.isComposing) return;
  if (e.target.id==='stNew' && e.key==='Enter'){ e.preventDefault(); const t = e.target.value.trim().replace(/\s+/g,' ').toUpperCase(); if (!t) return; if (!stampList().some(x=>x[0]===t)){ P.stamps = [...(P.stamps||[]), [t,'azul']]; savePrefs(); } if (!(MARK.k==='s' && MARK.v===t)) markPick('s', t); return; }
  if (e.target.id==='mkCh' && e.key==='Enter'){ e.preventDefault(); e.target.blur(); return; }
  if (e.target.id==='mkLt' && e.key==='Enter'){ e.preventDefault(); const t = e.target.value.trim().toUpperCase(); if (!t) return; P.mkLt = t; savePrefs(); e.target.blur(); albFill(true); if (!(MARK.k==='x' && MARK.v==='l:' + t)) markPick('x', 'l:' + t); return; }
  if (e.target.dataset?.mkt && /^Arrow(Left|Right)$/.test(e.key)){ e.preventDefault(); e.stopPropagation(); const d = $('marks'), n = (+e.target.dataset.mkt + (e.key==='ArrowRight' ? 1 : 2)) % 3; d.querySelector(`[data-mkt="${n}"]`).click(); return; }
  if (e.key==='Escape' && !$('ctx') && !$('stkdlg') && !$('bnPop') && !edOn()){ e.preventDefault(); e.stopPropagation(); if (e.target.id==='albQ' && ALB.q){ ALB.q = e.target.value = ''; albFill(); albPress(); } else if (!MARK.ids && MARK.k){ MARK.k = MARK.v = null; markPaint(); } else marksClose(); }
}, true);

/* ---------- Índice: la vista de lista ---------- */
/* Una caja de fichas: renglones finos a la izquierda y, si hay lugar, la ficha elegida a la derecha, que es el mismo editor apoyado (DOCK).
   Solo se dibujan los renglones que se ven. P.lx guarda por equipo: so (orden), rv (al revés), open (pilas desplegadas), flat, y los filtros cf, tg, mk, sv */
const LX = {rows:[], at:new Map(), sel:null, set:new Set(), anchor:null, many:false, ctx:null, adj:null, node:new Map(), a:0, b:0, tops:{}, want:null, extra:null, own:false, dirty:false, raf:0, h:32, y:[0], seps:[], cs:0};
let HERE = null; // la ficha que se viene mirando: se conserva al cambiar de vista
const lxP = () => P.lx || {}, lxSet = o => { P.lx = {...lxP(), ...o}; savePrefs(); };
const lxOn = () => P.view==='list' && !!$('lx'), lxWide = () => innerWidth >= 900 && innerHeight >= 440;
const edOn = () => !$('ed').hidden && (!DOCK || $('ed').contains(document.activeElement)); // el editor tiene el teclado
const LXC = new Intl.Collator('es', {numeric:true, sensitivity:'base'}), LXI = new WeakMap(), LXM = new Intl.DateTimeFormat('es-AR', {month:'short'});
const lxI = c => { let o = LXI.get(c); if (!o){ const [t, b] = split(c.text), n = norm(t).replace(/^[^\p{L}\p{N}]+/u,''), g = [...new Set(tagsOf(c.text))]; LXI.set(c, o = {t, n, b:b.slice(0, 220).replace(TAG_RE,'$1').replace(/\[\[|\]\]/g,'').replace(/\s+/g,' ').trim(), l:t.length + b.length, g, num:parseInt(c.code, 10) || 0}); } return o; };
const LXO = {m:'A mano', t:'Título', n:'Número', e:'Última edición', l:'Largo', g:'Etiqueta', c:'Color'};
/* colores de cartulina: [arriba, unión con la tira, abajo, contorno]. Se elige por separador y queda en P.lx.col */
const TINTS = {manila:['#f0dfb6','#dcc08a','#c9a970','#94733c'], verde:['#d9e8c4','#b9d09d','#a3bd83','#6f8a50'], naranja:['#f7d9a8','#ebbd79','#dba65c','#a3762f'], celeste:['#c9dff0','#a1c3de','#8aafcf','#4f7b9c'], rosa:['#f2cbc8','#e2a7a2','#d08f8a','#9c5a54'], lila:['#dfd3ea','#c0abd6','#aa92c4','#75588f']};
{ const el = document.createElement('style'); el.textContent = Object.entries(TINTS).map(([id, [p, q, r, o]])=>{ const d = 'M0 23.500C6 23.500 7 20.500 9 15L12 5C13 2 15 .7 18 .7H46C49 .7 51 2 52 5L55 15C57 20.500 58 23.500 64 23.500', svg = `<svg xmlns='http://www.w3.org/2000/svg' width='64' height='24' viewBox='0 0 64 24'><defs><linearGradient id='g' x2='0' y2='1'><stop stop-color='${p}'/><stop offset='1' stop-color='${q}'/></linearGradient></defs><path d='${d}V24H0Z' fill='url(#g)'/><path d='${d}' fill='none' stroke='${o}'/></svg>`; return `.k-${id}{--k:${q};--k2:${r};--k3:${o};--t:url("data:image/svg+xml,${encodeURIComponent(svg)}")}`; }).join(''); document.head.append(el); }
const lxTint = g => { const c = lxP().col?.[(lxP().so) + ':' + g[0]]; return TINTS[c] ? c : 'manila'; };
function lxTintMenu(i, e){ const r = LX.rows[i], now = lxTint(r.g), n = LX.rows.slice(i+1).findIndex(x=>x.k!=='c'), c = n < 0 ? LX.rows.length-i-1 : n;
  ctxOpen(e, [{label:`Color de la pestaña ${r.g[1]}`, sw:Object.entries(TINTS).map(([id, t])=>({hex:t[1], label:'Pestaña ' + id, on:id===now, run:()=>{ const col = {...(lxP().col||{})}, k = lxP().so + ':' + r.g[0]; if (id==='manila') delete col[k]; else col[k] = id; lxSet({col}); $('lxT').dataset.k = ''; lxPaint(true); }}))}, '-', {icon:IC.grid, label:c===1 ? 'Elegir su ficha' : `Elegir sus ${c} fichas`, run:()=>{ LX.set = new Set(LX.rows.slice(i+1, i+1+c).map(x=>'c:' + x.id)); LX.sel = lxKey(i+1); LX.many = true; LX.own = true; lxMark(); lxHead(); }}]); }
/* con quién se conecta cada ficha: hilos, vínculos del dorso y [[enlaces]] */
function lxAdj(){
  if (LX.adj) return LX.adj; const A = LX.adj = new Map(), own = id => S.notes.get(id)?.ref || id;
  const add = (a, b, k) => { if (a===b || !S.cards.has(a) || !S.cards.has(b)) return; for (const [x, y] of [[a, b], [b, a]]){ let m = A.get(x); if (!m) A.set(x, m = new Map()); if (!m.has(y)) m.set(y, k); } };
  S.threads.forEach(t=>add(own(t.a), own(t.b), 'hilo')); S.cards.forEach(c=>{ (c.links||[]).forEach(o=>add(c.id, o, 'vínculo')); if (c.text.includes('[[')) citesOf(c).forEach(o=>add(c.id, o, 'enlace')); }); return A;
}
const lxDeep = () => { const {v, f} = LX.ctx; return f ? [...inFile(f).cards, ...inFile(f).piles.flatMap(p=>[...inside(p.id)].flatMap(cardsIn))] : cardsDeep(v || INBOX); };
const lxNf = () => { const p = lxP(); return [CF, p.tg, p.mk, p.sv, p.nc, p.dt].filter(Boolean).length; }, lxFiltered = () => lxNf() > 0;
function lxPass(c){
  return c.id===LX.extra || cardPass(c);
}
/* color, etiqueta y marcas: los filtros que comparten el índice y el mapa */
function cardPass(c){
  const p = lxP(); if (CF && (c.paper||'blanca')!==CF) return false; if (p.sv && lxAdj().has(c.id)) return false; if (p.nc && nailed().has(c.id)) return false; if (p.tg && !tagPass(c, p.tg)) return false; if (p.dt && !dtPass(c, p.dt)) return false;
  if (p.mk){ const [k, v] = p.mk, m = c.mk || {}; if (k==='*' ? !(m.s||m.f||m.p||m.x?.some(x=>x.k!=='c')) : k==='-' ? m.x?.some(x=>x.k + ':' + x.v===v) : k==='x' ? !m.x?.some(x=>v.length===1 ? x.k===v : x.k + ':' + x.v===v) : k==='p' ? !m.p?.includes(v) : k==='f' ? !m.f?.some(x=>x.c===v) : !m.s?.some(x=>x.t===v)) return false; } return true;
}
const papN = c => Math.max(0, PAPERS.findIndex(p=>p.id===(c.paper||'blanca')));
function lxSort(l, q = LX.ctx?.q){
  const {so = 'm', rv} = lxP(); if (so==='m') return q ? l : l.sort(byOrd);
  const by1 = {t:(a,b)=>LXC.compare(a.i.n || '\uffff', b.i.n || '\uffff'), n:(a,b)=>(a.i.num || 1e9) - (b.i.num || 1e9), e:(a,b)=>(b.c.updated||0) - (a.c.updated||0), l:(a,b)=>b.i.l - a.i.l, g:(a,b)=>LXC.compare(a.i.g[0] || '\uffff', b.i.g[0] || '\uffff') || LXC.compare(a.i.n, b.i.n), c:(a,b)=>papN(a.c) - papN(b.c) || LXC.compare(a.i.n, b.i.n)}[so];
  const x = l.map(c=>({c, i:lxI(c)})).sort((a,b)=>by1(a,b) || ordKey(a.c) - ordKey(b.c)); if (rv) x.reverse(); return x.map(o=>o.c);
}
/* a qué separador va cada ficha: [clave, rótulo, lengüeta del costado] */
function lxGroup(c, so, step){
  const i = lxI(c);
  if (so==='t'){ const x = i.n[0]; return !x ? ['~','Sin título','·'] : /\d/.test(x) ? ['0','0–9','0–9'] : [x, x.toUpperCase(), x.toUpperCase()]; }
  if (so==='e'){ const d = new Date(c.updated || c.created || 0), y = d.getFullYear(), m = LXM.format(d).replace('.',''); return [y + '-' + d.getMonth(), y===new Date().getFullYear() ? m : `${m} ${y}`, m.slice(0,3)]; }
  if (so==='n'){ if (!i.num) return ['~','Sin número','·']; const a = Math.floor((i.num-1)/step)*step + 1; return [a, `${a}–${a+step-1}`, String(a)]; }
  if (so==='l') return i.l >= MAX ? ['4','666','666'] : i.l >= 400 ? ['3','Largas','L'] : i.l >= 150 ? ['2','Medianas','M'] : ['1','Cortas','C'];
  if (so==='c'){ const p = PAPERS[papN(c)]; return [p.id, p.name, p.name.slice(0,3)]; }
  return i.g[0] ? [i.g[0], i.g[0], i.g[0].slice(1,4)] : ['~','Sin etiqueta','·'];
}
/* la barra de estado cuenta lo que hay en el índice */
function lxStat(){ const n = LX.cs; let w = 0, l = 0; if (n <= 600) for (const id of shown){ const c = S.cards.get(id); w += words(c.text); l += len(c.text); } $('stat').innerHTML = `${nf(n)} ${n===1?'ficha':'fichas'}${n <= 600 ? `<span class="stx"> · ${nf(w)} palabras · ${nf(l)} caracteres</span>` : ''}`; }
function lxBuild(){
  const {v, f, q, cards} = LX.ctx, p = lxP(), so = p.so || 'm', R = [], op = p.open || {}, wm = q || lxFiltered() || p.flat ? new Map() : outOf(); LX.adj = LX.cl = null; LX.cs = 0;
  LX.flat = !!(q || p.flat || lxFiltered());
  const put1 = (l, d, sec, sub, open) => { const w0 = (wm.get(sec || f || v) || []), ws = new Set(w0.filter(([k])=>k==='c').map(([, o])=>o.id)); LX.cs += l.length; w0.forEach(([k, o])=>{ if (k==='s') R.push({k:'w', wk:'s', wid:o.id, d, sec}); }); l = lxSort(ws.size ? [...l, ...w0.filter(([k])=>k==='c').map(([, o])=>o)] : l); let last = null, cut = so!=='m';
    const step = cut && so==='n' ? [10,20,50,100,200,500].find(s=>Math.max(...l.map(c=>lxI(c).num))/s <= 16) || 1000 : 0; if (cut){ const g = new Set(); for (const c of l){ g.add(lxGroup(c, so, step)[0]); if (g.size > 1) break; } cut = g.size > 1; }
    const w = cut && !LX.gv ? Math.min(168, 44 + 9*Math.max(3, ...l.map(c=>lxGroup(c, so, step)[1].length))) : 0; // lugar para la lengüeta, que sube sobre el renglón de arriba sin taparlo
    /* la primera lengüeta se apoya en el renglón de su pila; si no lo tiene justo arriba, en uno que dice cuántas fichas siguen */
    const pv = R.at(-1), own = pv?.k==='s' && pv.id===sec; if (l.length && (open || (cut && !own && !LX.gv))) R.push({k:'~', d, sec, n:l.length, sub, w}); else if (cut && pv) pv.w = w;
    for (const c of l){ if (cut){ const g = lxGroup(c, so, step); if (g[0]!==last){ last = g[0]; R.push({k:'-', d, sec, g}); } } R.push(ws.has(c.id) ? {k:'w', wk:'c', wid:c.id, d, sec, w} : {k:'c', id:c.id, d, sec, w}); } };
  if (f && !LX.flat) rollsIn(f).forEach(o=>R.push({k:'r', rid:o.id, d:0, sec:''}));
  if (LX.flat) put1((q ? cards() : lxDeep()).filter(lxPass), 0, '');
  else { const lvl = (ps, l, d, sec) => { ps.forEach(s=>{ const on = !!op[s.id]; R.push({k:'s', id:s.id, d, sec, on}); if (on) lvl(subPiles(s.id), cardsIn(s.id).filter(c=>!isArch(c)), d+1, s.id); }); put1(l, d, sec, ps.length > 0, ps.some(s=>op[s.id])); };
    lvl(f ? inFile(f).piles : subPiles(v || INBOX), cards(), 0, ''); }
  LX.rows = R; LX.at = new Map(); R.forEach((r,i)=>{ if (r.id) LX.at.set(r.k + ':' + r.id, i); }); LX.seps = R.flatMap((r,i)=>r.k==='-' ? [i] : []);
  shown = R.filter(r=>r.k==='c').map(r=>r.id); lxStat(); LX.set.forEach(k=>{ if (!LX.at.has(k)) LX.set.delete(k); });
}
/* alto de cada renglón: las fichas y pilas van parejas; el separador es una tira fina */
const LX_CARA = 132, LX_SEP = 9, LX_TAB = 24;
function lxMeasure(){ const y = LX.y = new Array(LX.rows.length + 1); y[0] = 0; if (LX.gv){ y[0] = 8; LX.rows.forEach((r,i)=>{ y[i+1] = y[i] + (r.k==='-' ? i ? 26 : 34 : r.k==='r' ? 54 : LX.h + (r.id && lxKey(i)===LX.sel ? 12 : 0)); }); return; } LX.rows.forEach((r,i)=>{ y[i+1] = y[i] + (r.k==='-' ? LX_SEP : LX.h); }); }
const lxAtY = y => { let a = 0, b = LX.rows.length; while (a < b){ const m = (a+b) >> 1; if (LX.y[m+1] <= y) a = m+1; else b = m; } return a; };
const lxKey = i => { const r = LX.rows[i]; return r?.id ? r.k + ':' + r.id : null; };
/* el cajón abierto (el índice adentro de un fichero): las fichas van de canto y se angostan hacia el fondo */
const lxTop = i => LX.y[i] + (LX.gv && LX.rows[i].k==='-' ? i ? 14 : 22 : 0);
const lxIn = i => { const t = Math.max(0, Math.min(1, (LX.y[i] - LX.st) / (LX.sh || 1))); return Math.round((LX.fo + (LX.fr - LX.fo)*t - (lxKey(i)===LX.sel && LX.rows[i].id ? 4 : 0))*10)/10; };
const lxSide = i => { const x = lxIn(i); return `left:${x}px;right:${x}px`; };
const lxSlot = i => { const n = LX.seps.indexOf(i); return LX.seps.length < 2 ? .5 : [.88, .69, .5, .31, .12][n % 5]; };
function lxEdge(){ const s = $('lxS'); LX.st = s.scrollTop; for (const [i, el] of LX.node){ const x = lxIn(i) + 'px'; if (el.style.left!==x){ el.style.left = x; el.style.right = x; } } }
function lxTops(){ lxMeasure(); for (const [i, el] of LX.node) el.style.top = lxTop(i) + 'px'; lxTall(); lxEdge(); }
/* el cajón se abre lo que hace falta: con pocas fichas queda corto, con la última de frente. Si no entra, se desliza */
function lxTall(){
  if (!LX.gv) return; const l = LX.rows.at(-1), c = l?.k==='c' ? LX_CARA : !l ? 0 : l.k==='s' ? 84 : 64, h = LX.y.at(-1) + (l ? c : 0); $('lxV').style.height = h + 20 + 'px'; // 20 de más: el pie de la última queda metido detrás de las fichas en blanco
  const b = $('lxB').hidden ? 0 : 46, e = $('lxE').offsetHeight || 0; $('lxS').style.paddingBottom = Math.max(0, b - 20) + 'px'; $('lx').querySelector('.hoja').style.flexBasis = Math.max(150, h + e + b + 6) + 'px'; LX.sh = $('lxS').clientHeight; // recién ahora se sabe cuánto se ve, y con eso el ancho de cada una
}
const SEPS = [['t','Letra'],['g','# Etiqueta'],['e','Fecha'],['c','Color'],['m','A mano']];
const sepHTML = () => { const p = lxP(), so = p.so || 'm'; return `<div class="sept" role="group" aria-label="Separar por"><span>Separar por</span>${SEPS.map(([k, n])=>`<button class="fch" data-sep="${k}" aria-pressed="${so===k}"${so===k && p.rv ? ' data-rv' : ''}>${n}</button>`).join('')}</div>`; };
document.addEventListener('click', e=>{ if (e.target.closest?.('#lxFun')){ LX.fun = !LX.fun; lxRebuild(true); $('lxFun')?.focus({preventScroll:true}); return; } const b = e.target.closest?.('[data-sep]'); if (!b) return; const s = b.dataset.sep, p = lxP(); lxSet({so:s, rv:s!=='m' && (p.so||'m')===s ? !p.rv : false}); const q = b.closest('.ed') ? '#ed' : '#lx'; render(); $('lxS').scrollTop = 0; lxPaint(); document.querySelector(`${q} [data-sep="${s}"]`)?.focus({preventScroll:true}); });
const LX_ENV = '<svg viewBox="0 0 22 18"><path d="M1.500 2.500h19v13h-19zM1.500 2.500l9.500 7.500 9.500-7.500"/></svg>';
function lxRow(r, i){
  const nx = LX.rows[i + 1], fin = LX.gv && (!nx || nx.k==='-') ? ' fin' : ''; // los renglones solo se dibujan en las que muestran el cuerpo
  const top = `top:${lxTop(i)}px;--d:${Math.min(r.d, 8)}${r.w ? `;--g:${r.w}px` : ''}${LX.gv ? `;z-index:${i + 1};${lxSide(i)}${r.k==='-' ? `;--p:${lxSlot(i)}` : r.k==='c' ? ';--c:' + by(PAPERS, S.cards.get(r.id).paper).hex : ''}` : ''}`; if (r.k==='-') return `<div class="sepa k-${lxTint(r.g)}" role="presentation" data-i="${i}" style="${top}"><span title="${esc(r.g[1])}. Clic derecho: cambiar el color"><b>${esc(r.g[1])}</b></span></div>`;
  if (r.k==='r') return `<div class="lroll" data-i="${i}" style="${top}">${(o=>o ? rollHTML(o) : '')(S.sheets.get(r.rid) || S.stacks.get(r.rid))}</div>`;
  if (r.k==='w'){ const o = keyObj(r.wk + ':' + r.wid); return `<div class="lr lw${fin}" data-i="${i}" data-wit="${r.wk}:${esc(r.wid)}" style="${top}"><span class="n"></span><span class="t"><b>${esc(r.wk==='c' ? titleOf(o) : o.name)}</b><em>está ${esc(wfPlace(o))}</em></span><span class="m">${wfBtns(r.wk, o)}</span></div>`; }
  if (r.k==='~') return `<div class="sue" role="presentation" data-i="${i}" style="${top}">${r.sub ? '<b>Sueltas</b> · ' : ''}${nf(r.n)} ${r.n===1?'ficha':'fichas'}</div>`;
  const key = r.k + ':' + r.id, cls = (key===LX.sel ? ' sel' : '') + (LX.set.has(key) ? ' pick' : '') + fin, at = `id="lr${i}" role="treeitem" aria-level="${r.d+1}" aria-selected="${LX.set.has(key)}" data-i="${i}" draggable="true" style="${top}"`;
  if (r.k==='s'){ const p = S.stacks.get(r.id), n = cardsIn(r.id).length, s = subPiles(r.id).length, x = [s ? `${s} ${s===1?'pila':'pilas'}` : '', n || !s ? `${n} ${n===1?'ficha':'fichas'}` : ''].filter(Boolean).join(' · ');
    return `<div class="lr lp${p.env ? ' sob' : ''}${r.on ? ' on' : ''}${cls}" ${at} aria-expanded="${!!r.on}" data-pile="${esc(r.id)}"><span class="n"></span><span class="t"><button class="car" tabindex="-1" data-lt aria-label="${r.on ? 'Plegar' : 'Desplegar'} ${esc(p.name)}"></button>${p.env ? LX_ENV : ''}<b>${esc(p.name)}</b><em>${x}</em></span><span class="m"></span><span class="f"><button class="lgo" tabindex="-1" data-lgo title="Entrar a la pila">Abrir</button></span></div>`; }
  const cara = LX.gv && !nx; // la de más adelante no tiene a nadie delante: se le lee el cuerpo
  const c = S.cards.get(r.id), o = lxI(c), m = c.mk || {}, n = lxAdj().get(c.id)?.size || 0, pa = c.paper && c.paper!=='blanca' ? by(PAPERS, c.paper) : null, sw = LX.flat && stackOf(c)!==(LX.ctx.v || INBOX) ? stackName(stackOf(c)) : '';
  return `<div class="lr lc${o.l >= MAX ? ' devil' : ''}${cls}" ${at} data-id="${esc(c.id)}"><span class="n">${esc(c.code||'')}</span><span class="t">${c.pinned ? '<i class="lpn" title="Fijada arriba"></i>' : ''}${pa ? `<i class="lpp" style="--c:${pa.hex}" title="Ficha ${esc(pa.name.toLowerCase())}"></i>` : ''}<b>${esc(o.t) || 'Sin título'}</b><em>${cara ? '' : esc(o.b)}</em>${c.lock ? IC.lock : ''}</span><span class="m">${sw ? `<small class="lin" title="En ${esc(sw)}">en ${esc(sw)}</small>` : ''}${(m.f||[]).map((x,j)=>`<i class="lfl" data-mk="f${j}" style="--c:${by(FLAGS, x.c).hex}">${esc(x.t||'')}</i>`).join('')}${(m.p||[]).map((x,j)=>`<i class="dotm e-${by(DOTS, x).id}" data-mk="p${j}"></i>`).join('')}${(m.s||[]).map((x,j)=>`<i class="lst" data-mk="s${j}" style="--c:${by(INKST, x.c).hex}">${esc(x.t)}</i>`).join('')}${(m.x||[]).map((x,j)=>!xKnown(x) || x.k==='c' ? '' : (x.k==='j' && stkWant(x.v), 0) ? '' : x.k==='d' ? `<i class="lst" data-mk="x${j}" style="--c:${by(INKST, x.c || 'roja').hex}">${esc(stDate(x.v).split(' ').slice(0,2).join(' '))}</i>` : `<i class="mxl ${x.k==='l' ? 'dy' : xSpr(x)}" data-mk="x${j}" title="${esc(xNm(x)[0])}">${x.k==='l' ? esc(x.v) : ''}</i>`).join('')}${o.g.slice(0,2).map(g=>`<button class="ltg" tabindex="-1" data-ltg="${esc(g)}" title="Ver solo ${esc(g)}">${esc(g)}</button>`).join('')}${o.g.length > 2 ? `<span class="ltm">+${o.g.length-2}</span>` : ''}${n ? `<button class="lcn" tabindex="-1" data-lcn title="${n===1 ? 'Una conexión' : n + ' conexiones'}: ver con cuáles" aria-label="${n===1 ? 'Una conexión' : n + ' conexiones'}">${MAP_IC}${n}</button>` : ''}</span><span class="f">${fmtDate(c.updated || c.created)}</span>${cara && o.b ? `<p class="cara">${esc(split(c.text)[1].trim().slice(0, 420))}</p>` : ''}</div>`;
}
/* dibuja solo lo que se ve; lo que se está arrastrando o renombrando no se toca, porque el navegador deja de avisar si desaparece */
function lxPaint(all){
  const s = $('lxS'), v = $('lxV'); if (!s) return; const n = LX.rows.length, a = Math.max(0, lxAtY(s.scrollTop) - 8), b = Math.min(n, lxAtY(s.scrollTop + s.clientHeight) + 9), N = LX.node;
  if (LX.gv) lxEdge(); if (!all && a===LX.a && b===LX.b) return; LX.a = a; LX.b = b;
  const keep = el => el.classList.contains('dragging') || el.querySelector('.lren');
  for (const [i, el] of N) if ((all || i < a || i >= b) && !keep(el)){ el.remove(); N.delete(i); }
  let h = ''; const add = []; for (let i = a; i < b; i++) if (!N.has(i)){ h += lxRow(LX.rows[i], i); add.push(i); }
  if (h){ const f = document.createElement('template'); f.innerHTML = h; [...f.content.children].forEach((el,j)=>N.set(add[j], el)); v.append(f.content); }
  lxTab(); const k = LX.at.get(LX.sel); if (k!=null && N.has(k)) s.setAttribute('aria-activedescendant', 'lr' + k); else s.removeAttribute('aria-activedescendant');
}
/* lengüetas del costado: las del grupo que se está mirando */
function lxTab(){
  const t = $('lxT'), s = $('lxS'); if (!t) return; const top = lxAtY(s.scrollTop + LX_TAB); let sec = null, on = -1;
  if (LX.seps.length){ const si = LX.seps.filter(i=>i <= top).at(-1), row = LX.rows[Math.min(top, LX.rows.length-1)]; on = si ?? -1; sec = row && LX.seps.some(i=>LX.rows[i].sec===row.sec) ? row.sec : LX.rows[LX.seps.find(i=>i >= top) ?? LX.seps[0]].sec; if (on >= 0 && LX.rows[on].sec!==sec) on = -1; }
  let l = sec===null || (LX.gv && LX.y.at(-1) < s.clientHeight*1.6) ? [] : LX.seps.filter(i=>LX.rows[i].sec===sec); const max = Math.max(4, Math.floor((s.clientHeight - 40)/22)); if (l.length > max){ const k = Math.ceil(l.length/max); l = l.filter((_,j)=>j%k===0); if (on >= 0) on = l.filter(i=>i <= on).at(-1); }
  const key = l.join() + '|' + l.map(i=>LX.rows[i].g[2]).join(); if (t.dataset.k!==key){ t.dataset.k = key; t.innerHTML = l.map(i=>`<button class="k-${lxTint(LX.rows[i].g)}" data-j="${i}" title="${esc(LX.rows[i].g[1])}" aria-label="Ir a ${esc(LX.rows[i].g[1])}">${esc(LX.rows[i].g[2])}</button>`).join(''); LX.ton = null; }
  if (LX.ton!==on){ LX.ton = on; [...t.children].forEach(b=>+b.dataset.j===on ? b.setAttribute('aria-current','true') : b.removeAttribute('aria-current')); }
}
function fChips(){
  const p = lxP(), m = p.mk;
  const chip = (d, on, h, t) => `<button class="fch" data-f="${d}" aria-pressed="${!!on}"${t ? ` title="${esc(t)}"` : ''}>${h}</button>`;
  const so = p.so || 'm';
  return {chip, so:chip('so', so!=='m' || p.rv, IC.row.replace(/<path.*?\/>/,'<path d="M7 4v16M3.500 16.500L7 20l3.500-3.500M14 6h7M14 12h5M14 18h3"/>') + esc(LXO[so]), 'Cómo se ordena'), sv:chip('sv', p.sv, 'Sin vínculos', 'Las que no se conectan con ninguna'), dt:chip('dt', p.dt, ALM_IC + (p.dt ? esc(dtName(p.dt)) : '<span>Fecha</span>'), 'Las escritas o cambiadas en un día'), fl:(on=>chip('fl', on, 'Todo junto', 'Ver también lo que está dentro de las pilas'))(P.view==='map' ? p.mfl!==false : p.flat), nc:(n=>n || p.nc ? chip('nc', p.nc, `Sin clavar${n ? ' ' + nf(n) : ''}`, 'Las que no están en ningún corcho') : '')($('lmap') ? ncList().length : 0), cf:chip('cf', CF, CF ? `<i style="--c:${by(PAPERS, CF).hex}"></i>${esc(by(PAPERS, CF).name)}` : '<i style="--c:#bcd6ee"></i><i style="--c:#f3e2a6"></i>Color'),
    tg:chip('tg', p.tg, p.tg ? esc(p.tg.replace(/\+/g, ' + ').replace(/ (?=#)/g, m=>p.tg.includes('+') ? m : ' o ')) : '# Etiqueta'),
    mk:chip('mk', m, m ? (m[0]==='p' ? `<i class="dotm e-${by(DOTS, m[1]).id}"></i>Estrellita` : m[0]==='f' ? `<i style="--c:${by(FLAGS, m[1]).hex}"></i>Banderita` : m[0]==='s' ? esc(m[1]) : m[0]==='-' ? 'Sin tilde' : m[0]==='x' ? (m[1]==='d' ? 'Con fecha' : m[1]==='b' ? 'Señaladores' : esc(xNm(xOf(m[1]))[0])) : 'Con marcas') : '<i class="dotm e-amarillo"></i>Marcas')};
}
function lxHead(){
  const p = lxP(), so = p.so || 'm', bar = $('lxF'), n = LX.set.size, multi = n > 1 || LX.many, x = bar.querySelector('.chs')?.scrollLeft || 0, m = p.mk;
  const {so:soc, sv, cf, tg, mk, dt, fl} = fChips();
  bar.innerHTML = multi ? `<div class="chs" role="toolbar" aria-label="Fichas elegidas">${mBtns(n)}</div><small aria-live="polite">${n===1 ? '1 elegida' : n + ' elegidas'}</small><button class="fch" data-m="x" aria-label="Soltar la selección">×</button>`
    : `<div class="chs" role="toolbar" aria-label="Orden y filtros">${LX.ctx.q ? '' : `<button class="fch all" data-f="0" aria-pressed="${!lxFiltered()}">Todas</button>`}${soc}${cf}${tg}${mk}${dt}${sv}${LX.ctx.q ? '' : fl}</div>${lxFiltered() || LX.ctx.q ? `<small class="cnt2">${nf(LX.cs)} ${LX.cs===1?'ficha':'fichas'}</small>` : ''}`; // sin filtros, el total ya está abajo
  const c = bar.querySelector('.chs'); if (c) c.scrollLeft = x;
  $('lxH').querySelectorAll('[data-so]').forEach(b=>{ const on = b.dataset.so===so; b.setAttribute('aria-pressed', on); b.textContent = b.dataset.t; b.classList.toggle('rv', on && !!p.rv); b.setAttribute('aria-label', b.dataset.t + (on ? p.rv ? ', de atrás para adelante' : ', en orden' : '')); });
}
/* «Separar por» va arriba de la ficha y mide lo mismo que su barra; sin ficha al lado, arriba del cajón */
function lxSep(){
  const on = LX.gv, h = on && (LX.rows.length || lxFiltered()) ? sepHTML() : '', f = $('ed').classList, up = on && !lxWide(), c = $('lxQ'); f.toggle('engav', on && lxWide()); f.remove('enmapa');
  c.hidden = !up || !h; c.innerHTML = up && h ? h.replace('</div>', `<button class="fch" id="lxFun" aria-label="Filtros" aria-pressed="${!!LX.fun || lxFiltered()}"><svg viewBox="0 0 24 24"><path d="M4 5h16l-6 7.500V19l-4-2v-4.500z"/></svg></button></div>`) : ''; $('lx').classList.toggle('nofil', up && !LX.fun && !lxFiltered()); $('edSep').innerHTML = on && !up ? h : '';
}
function lxFoot(){
  const f = $('lxE'); let h = ''; if (!LX.rows.length) h = lxFiltered() ? `<div class="lxe">Ninguna ficha con ${lxNf() > 1 ? 'esos filtros' : 'ese filtro'}.<br><button class="fch" data-f="0">Ver todas</button></div>` : LX.ctx.q ? '' : LX.gv ? '' : '<div class="lxe">Nada por acá todavía.</div>'; const bl = LX.gv && !LX.ctx.q && !lxFiltered(); $('lxB').hidden = !bl; $('lxB').innerHTML = bl ? '<button id="newCardSlot">Nueva ficha</button><button id="newPile">Nueva pila</button>' + (LX.ctx.v ? '<button data-bring>Traer…</button>' : '') : '';
  if (LX.ctx.q) h += foundHTML(LX.ctx.found) + farHTML(LX.ctx.q); else if (!lxFiltered() && !LX.gv) h += '<div class="lxfoot"><button id="newCardSlot">Nueva ficha</button><button id="newPile">Nueva pila</button>' + (LX.ctx.v ? '<button data-bring>Traer…</button>' : '') + '</div>'; f.innerHTML = h;
}
/* rearma los renglones con lo que hay ahora; keep = mantener a la vista lo elegido */
function lxRebuild(keep){
  if (!lxOn()) return; const s = $('lxS'), old = LX.at.get(LX.sel); LX.dirty = false; lxBuild();
  if (LX.sel && !LX.at.has(LX.sel)){ const n = LX.rows.length; let k = null; for (let i = Math.min(old ?? 0, n-1); i >= 0 && !k; i--) k = lxKey(i); for (let i = 0; i < n && !k; i++) k = lxKey(i); LX.sel = k; LX.set = new Set(k ? [k] : []); }
  LX.h = matchMedia('(hover:none)').matches || innerWidth <= 700 ? LX.gv ? 38 : 44 : LX.gv ? 28 : 32; if (LX.gv){ const s = $('lxS'); LX.sh = s.clientHeight; LX.st = s.scrollTop; LX.fo = innerWidth <= 700 ? 26 : 52; LX.fr = innerWidth <= 700 ? 8 : 18; } $('lx').style.setProperty('--rh', LX.h + 'px'); lxMeasure(); $('lxV').style.height = LX.y.at(-1) + 'px'; lxSep(); lxHead(); lxFoot(); lxTall(); $('lxH').style.setProperty('--g', Math.max(0, ...LX.rows.map(r=>r.w || 0)) + 'px'); lxPaint(true); if (keep) lxShow(LX.sel);
}
function lxShow(key, mid){ const i = LX.at.get(key), s = $('lxS'); if (i==null || !s) return; const y = LX.y[i], H = s.clientHeight; if (mid) s.scrollTop = y - H/2 + LX.h/2; else if (y < s.scrollTop + LX.h) s.scrollTop = Math.max(0, y - LX.h); else if (y + LX.h + (LX.gv ? 72 : 0) > s.scrollTop + H) s.scrollTop = y + LX.h - H + (LX.gv ? 74 : 2); lxPaint(); }
function lxSize(){ const l = $('lx'); if (!l) return; const t = l.getBoundingClientRect().top + scrollY, h = Math.max(220, innerHeight - t - (document.querySelector('.status')?.offsetHeight || 0) - (document.body.classList.contains('focusmode') ? 14 : 72)); l.style.setProperty('--lxh', h + 'px'); l.classList.toggle('solo', !lxWide());
  if (lxWide()){ const r = l.querySelector('.lxr').getBoundingClientRect(), e = $('ed').style; e.setProperty('--dx', r.left + 'px'); e.setProperty('--dy', r.top + 'px'); e.setProperty('--dw', r.width + 'px'); e.setProperty('--dh', r.height + 'px'); e.setProperty('--bz', Math.min(1, Math.min(r.width, (r.height - (LX.gv ? 260 : 194))*5/3)/600).toFixed(3)); } }
/* entra render() con lo que toca mostrar: {v pila | f fichero | q búsqueda, cards()} */
function lxRender(ctx){
  const ck = `${BOARD}|${ctx.f || ctx.v || ''}|${ctx.q ? 'q' : ''}`, same = LX.ck===ck && $('lx'), desk = $('desk'); if (LX.ck && LX.ck!==ck && $('lxS')) LX.tops[LX.ck] = [$('lxS').scrollTop, LX.sel]; LX.ck = ck; LX.ctx = ctx;
  if (!$('lx')){ desk.innerHTML = `<div id="lx"><div class="caj"><div class="lxf" id="lxF"></div><div id="lxQ" hidden></div><div class="hoja"><div class="lxh" id="lxH"><button data-so="n" data-t="Nro."></button><button data-so="t" data-t="Título"></button><span>Etiquetas y marcas</span><button data-so="e" data-t="Editada"></button></div><div id="lxS" tabindex="0" role="tree" aria-label="Índice de fichas" aria-multiselectable="true"><div id="lxV"></div><div id="lxE"></div></div><div class="blancas" id="lxB" hidden></div></div><div class="frente" aria-hidden="true"><i></i><b></b></div><nav class="alf" id="lxT" aria-label="Saltar a"></nav></div><div class="lxr" id="lxR"></div></div>`; LX.node = new Map(); $('lxS').addEventListener('scroll', ()=>lxPaint(), {passive:true}); }
  { const l = $('lx'), f = ctx.f && !ctx.q && S.files.get(ctx.f), gv = !!f; if (LX.gv!==gv){ LX.gv = gv; LX.node.forEach(e=>e.remove()); LX.node.clear(); } l.className = gv ? 'gaveta m-' + (f.mat||'roble') : ''; if (gv){ const b = l.querySelector('.frente b'); b.textContent = f.name; b.style.setProperty('--n', Math.max(8, [...f.name].length)); } }
  lxSize(); const was = !same && LX.tops[ck]; if (!same){ LX.many = false; LX.extra = null; LX.sel = was ? was[1] : null; LX.set = new Set(LX.sel ? [LX.sel] : []); LX.own = false; }
  if (LX.want) lxOpenTo(LX.want.id); lxRebuild(); if (!same) $('lxS').scrollTop = was ? was[0] : 0;
  if (LX.want){ const {id, focus} = LX.want, k = 'c:' + id; LX.want = null; if (LX.at.has(k)){ lxPick(k); lxShow(k, true); LX.node.get(LX.at.get(k))?.classList.add('spot'); if (focus) lxWrite(); } }
  if (!LX.sel && lxWide()){ const i = LX.rows.findIndex(r=>r.k==='c'), k = lxKey(i < 0 ? LX.rows.findIndex(r=>r.id) : i); if (k){ LX.sel = k; LX.set = new Set([k]); lxMark(); } }
  lxPaint(); lxDock();
}
/* despliega las pilas que hacen falta y afloja los filtros que la esconden */
function lxOpenTo(id){ const c = S.cards.get(id); if (!c || !LX.ctx || LX.ctx.q) return; const p = lxP(), op = {...(p.open||{})}, way = pathOf(stackOf(c)), top = LX.ctx.v; way.slice(top ? way.indexOf(top)+1 : 0).forEach(x=>{ op[x] = 1; }); const hid = lxFiltered() && !lxPass(c); lxSet({open:op, ...(hid ? {tg:null, mk:null, sv:false, cf:''} : {})}); if (hid) CF = ''; }
/* lleva el índice a una ficha, esté en la pila que esté */
function goIndex(id, focus){
  const c = S.cards.get(id); if (!c) return false; const f = isArch(c) ? c.file : archOf(stackOf(c)), v = view(); LX.want = {id, focus}; if (P.view!=='list'){ P.view = 'list'; savePrefs(); }
  const h = f || (v && inside(v).has(stackOf(c)) && !fview() ? v : ''); $('q').value = ''; if (location.hash.slice(1)!==h) location.hash = h; else render(); return true;
}
function lxMark(){ for (const [i, el] of LX.node){ const k = lxKey(i); if (!k) continue; const p = LX.set.has(k); el.classList.toggle('sel', k===LX.sel); el.classList.toggle('pick', p); el.setAttribute('aria-selected', p); } if (LX.gv && LX.ys!==LX.sel){ LX.ys = LX.sel; lxTops(); } const i = LX.at.get(LX.sel); if (i!=null) $('lxS').setAttribute('aria-activedescendant', 'lr' + i); }
/* elegir un renglón. how: '' uno solo, 'add' suma o saca, 'to' hasta acá */
function lxPick(key, how){
  if (!key || !LX.at.has(key)) return; const was = LX.set.size > 1 || LX.many;
  if (how==='add'){ if (LX.set.has(key) && (LX.set.size > 1 || LX.many)) LX.set.delete(key); else LX.set.add(key); LX.anchor = key; }
  else if (how==='to'){ const a = LX.at.get(LX.anchor && LX.at.has(LX.anchor) ? LX.anchor : LX.sel) ?? 0, b = LX.at.get(key); LX.set = new Set(); for (let i = Math.min(a,b); i <= Math.max(a,b); i++){ const k = lxKey(i); if (k) LX.set.add(k); } }
  else { LX.set = new Set([key]); LX.anchor = key; LX.many = false; }
  LX.sel = key; if (key[0]==='c'){ LX.own = true; HERE = {id:key.slice(2), v:'list'}; } lxMark(); if (was || LX.set.size > 1 || LX.many) lxHead();
  if (lxWide() && !LX.raf) LX.raf = requestAnimationFrame(()=>{ LX.raf = 0; lxDock(); }); // con la flecha apretada, la ficha se dibuja una vez por cuadro
}
function lxMove(d, how){ let i = LX.at.get(LX.sel) ?? (d > 0 ? -1 : LX.rows.length), k = null; const n = LX.rows.length, st = Math.sign(d); i = Math.max(0, Math.min(n-1, i + d)); for (; i >= 0 && i < n && !(k = lxKey(i)); i += st); if (!k) for (i -= st; i >= 0 && i < n && !(k = lxKey(i)); i -= st); if (k && (k!==LX.sel || how)){ lxPick(k, how); lxShow(k); } }
/* salta a la próxima ficha con señalador, y al llegar al final vuelve a empezar */
/* el próximo señalador, en tarjetas o en el corcho */
function ribNext(){
  const l = [...document.querySelectorAll('#desk .grid > .card[data-id], #board .bi[data-k="c"], #board .bi[data-k="n"]')].filter(e=>hasRib(S.cards.get(e.dataset.k==='n' ? S.notes.get(e.dataset.id)?.ref : e.dataset.id))), el = l[(ribNext.i = ((ribNext.i ?? -1) + 1) % (l.length || 1))]; if (!el) return toast('Acá no hay ningún señalador');
  centerOn(el); el.classList.add('spot'); setTimeout(()=>el.classList.remove('spot'), 2200);
}
function lxRibNext(){ const n = LX.rows.length, i0 = LX.at.get(LX.sel) ?? -1; for (let j = 1; j <= n; j++){ const r = LX.rows[(i0 + j + n) % n]; if (r.k==='c' && hasRib(S.cards.get(r.id))){ const k = 'c:' + r.id; lxPick(k); lxShow(k, true); return; } } toast('Acá no hay ningún señalador'); }
/* la ficha elegida, apoyada a la derecha */
function lxUndock(){ if (!DOCK) return; if (cur) commit(); DOCK = false; cur = null; $('ed').classList.remove('dock'); $('ed').hidden = true; closePop(); }
const DK_UP = $('dkUp').innerHTML, DK_DN = $('dkDn').innerHTML;
/* "3 / 12": lugar de lo elegido entre lo que se ve en el índice */
function lxPos(){ let n = 0, at = 0; for (let i = 0; i < LX.rows.length; i++){ const k = lxKey(i); if (k){ n++; if (k===LX.sel) at = n; } } const box = DOCK ? $('tools') : $('lxR'), b = box.querySelector('.din b'); if (!b) return; b.textContent = `${at || '–'} / ${n}`; const [u, d] = box.querySelectorAll('.din button'); u.disabled = at===1; d.disabled = at===n; }
/* apoyada, los nombres van en cartelitos de papel como en las otras bandejas; suelta, como siempre */
function tbTips(){ for (const b of $('tools').querySelectorAll('.tb:not(.dko)')){ if (DOCK && b.title){ b.dataset.n = b.title; b.removeAttribute('title'); } else if (!DOCK && b.dataset.n){ b.title = b.dataset.n; delete b.dataset.n; } } }
function lxDock(){ lxDock1(); if (lxOn()) lxPos(); }
function lxDock1(){
  if (!lxOn() || !lxWide()) return mapOn() ? undefined : lxUndock(); if (!DOCK && cur) return; // hay una ficha abierta encima
  const id = LX.sel?.slice(2), r = $('lxR'); if (cur && !S.cards.has(cur.id) && !isSaved(cur.id) && $('ed').contains(document.activeElement)) return; // una nueva, sin escribir todavía
  if (LX.sel?.[0]==='c'){ if (r.firstChild) r.innerHTML = ''; return lxLoad(S.cards.get(id)); }
  lxUndock(); const st = LX.sel && S.stacks.get(id); r.innerHTML = (LX.gv && LX.rows.length ? sepHTML() : '') + (st ? `${pileHTML(st).replace('draggable="true"','')}<div class="wbar"><span class="din"><button data-p="up" aria-label="Anterior" data-n="Anterior (↑)">${DK_UP}</button><b></b><button data-p="dn" aria-label="Siguiente" data-n="Siguiente (↓)">${DK_DN}</button></span><button class="wb" data-p="new" aria-label="Ficha nueva" data-n="Ficha nueva">${$('dkNew').innerHTML}</button><u></u><button class="wb t" data-p="go">Abrir la pila</button><button class="wb t" data-p="desc">Descripción…</button></div>` : '');
}
function lxLoad(c){
  if (!c) return lxUndock(); const ed = $('ed'), typing = ed.contains(document.activeElement);
  if (DOCK && cur?.id===c.id){ if (cur!==c && (c.updated||0) >= (cur.updated||0)){ const same = cur.text===c.text; cur = c; if (!same || !typing){ if (!same) fill(); paintEditor(); } } else if (list!==shown) list = shown; return; }
  if (cur) commit(); DOCK = true; if (!c.code){ c = {...c, code:nextCode()}; put('c', c); c = S.cards.get(c.id); } cur = c; list = shown; HB = {id:c.id, text:c.text, marks:c.marks, t:c.updated||c.created, on:false};
  setFlip(false, true); $('edCard').classList.remove('possess','devil'); closePop(); fill(); ed.classList.add('dock'); ed.classList.toggle('enmapa', mapOn()); ed.classList.remove('typing'); ed.hidden = false; paintEditor();
  clearTimeout(LX.rt); LX.rt = setTimeout(()=>{ if (cur?.id!==c.id || !LX.own) return; P.rec = [c.id, ...(P.rec||[]).filter(x=>x!==c.id)].slice(0, 16); savePrefs(); }, 1500);
}
function lxWrite(){ if (LX.raf){ cancelAnimationFrame(LX.raf); LX.raf = 0; } lxDock(); if (!DOCK) return; setFlip(false, true); const ta = $('ta'); ta.focus({preventScroll:true}); ta.setSelectionRange(ta.value.length, ta.value.length); }
/* lo escrito a la derecha se ve en su renglón; el orden se rehace al salir, para que nada salte mientras se escribe */
function lxTyped(){
  if (!DOCK || !cur || !lxOn()) return; const k = 'c:' + cur.id, i = LX.at.get(k); if (!S.cards.has(cur.id)) return;
  if (i==null){ LX.extra = cur.id; const st = stackOf(cur), p = lxP(); if (!LX.flat && st!==(LX.ctx.v || INBOX) && !LX.ctx.f && !p.open?.[st]) lxSet({open:{...(p.open||{}), [st]:1}}); LX.sel = LX.anchor = k; LX.set = new Set([k]); LX.own = true; HERE = {id:cur.id, v:'list'}; lxRebuild(); lxShow(k); list = shown; return; }
  LX.dirty = true; const el = LX.node.get(i); if (!el || el.querySelector('.lren')) return; const t = document.createElement('template'); t.innerHTML = lxRow(LX.rows[i], i); LX.node.set(i, t.content.firstChild); el.replaceWith(t.content.firstChild);
}
$('ed').addEventListener('focusout', ()=>setTimeout(()=>{ if (DOCK && LX.dirty && !$('ed').contains(document.activeElement)){ commit(); render(); } }, 0));
/* ficha nueva: en la pila del renglón elegido y, si el orden es a mano, justo debajo */
function lxNewAt(){
  const r = LX.rows[LX.at.get(LX.sel)]; if (!lxOn() || LX.ctx.q || !r) return {};
  if (LX.ctx.f && r.d===0 && r.k==='c') return {}; if (r.k==='s') return {stack:r.id, file:undefined};
  const c = S.cards.get(r.id), out = {stack:stackOf(c), ...(LX.ctx.f ? {file:undefined} : {})}; if ((lxP().so||'m')!=='m' || LX.flat || c.pinned) return out;
  const nx = LX.rows[LX.at.get(LX.sel)+1], a = ordKey(c), b = nx?.k==='c' && nx.sec===r.sec ? ordKey(S.cards.get(nx.id)) : a + 1000; return {...out, ord:(a+b)/2};
}
function lxNext(){ if (cur && !cur.text.trim()){ $('ti').focus(); return; } commit(); if (cur && S.cards.has(cur.id)){ LX.sel = 'c:' + cur.id; if (LX.dirty) lxRebuild(); } create(); sfx('paper'); }
function lxToggle(id, on){ const op = {...(lxP().open||{})}; on ??= !op[id]; if (on) op[id] = 1; else delete op[id]; lxSet({open:op}); lxRebuild(); lxDock(); }
/* redibuja el renglón de una sola ficha */
function lxFresh(id){ const i = LX.at.get('c:' + id), el = LX.node.get(i); if (!el || el.querySelector('.lren')) return; el.remove(); LX.node.delete(i); lxPaint(true); }
/* cambiar el nombre ahí mismo */
function lxRename(key){
  const i = LX.at.get(key); if (i==null) return; lxShow(key); const el = LX.node.get(i), b = el?.querySelector('.t b'); if (!b) return; const card = key[0]==='c', id = key.slice(2), o = keyObj(key), [t, body] = card ? split(o.text) : [o.name, ''], inp = document.createElement('input');
  inp.className = 'lren'; inp.value = t; inp.maxLength = card ? Math.min(80, MAX - body.length) : 40; inp.setAttribute('aria-label', card ? 'Título de la ficha' : 'Nombre de la pila'); b.hidden = true; b.after(inp); const em = el.querySelector('em'); if (em) em.hidden = true; el.draggable = false; inp.focus(); inp.select(); let fin = false;
  const done = ok => { if (fin) return; const v = inp.value.replace(/\s+/g,' ').trim(), now = keyObj(key); if (ok && now && v!==t){ if (!card && (!v || nameTaken('s', v, id))){ if (v){ toast('Ya hay una pila con ese nombre'); if (ok==='enter'){ inp.select(); return; } } } else if (!card || v || body.trim()){ lastRec = 0; put(key[0], card ? {...now, text:join(v, split(now.text)[1]), updated:Date.now()} : {...now, name:v, updated:Date.now()}); } }
    fin = true; const kb = ok==='enter' || !ok; inp.remove(); LX.node.get(i)===el && LX.node.delete(i); el.remove(); if (kb) $('lxS')?.focus({preventScroll:true}); render(); if (kb) lxShow(key); };
  inp.addEventListener('keydown', e=>{ e.stopPropagation(); if (e.key==='Enter'){ e.preventDefault(); done('enter'); } else if (e.key==='Escape'){ e.preventDefault(); done(false); } }); inp.addEventListener('blur', ()=>done('blur'));
}
/* lo elegido, en el orden en que se ve */
/* Tarjetas: GS es lo elegido. Se comparte con el índice al cambiar de vista */
let GS = new Set(), gLast = null; const gKey = el => el.dataset.id ? 'c:' + el.dataset.id : 's:' + el.dataset.pile, gEls = () => [...document.querySelectorAll('#desk > .grid > :is(.card[data-id], .pile[data-pile])')], GCK = '<i class="gck"><svg viewBox="0 0 24 24"><path d="M5 12.500l4.500 4.500L19 7.500"/></svg></i>';
function gPick(k, how){
  const l = gEls().map(gKey); if (how==='to' && gLast && l.includes(gLast)){ const a = l.indexOf(gLast), b = l.indexOf(k); l.slice(Math.min(a, b), Math.max(a, b) + 1).forEach(x=>GS.add(x)); } else { if (how!=='one' && GS.has(k)) GS.delete(k); else GS.add(k); gLast = k; } gPaint(); if (navigator.vibrate && lastTouch) navigator.vibrate(8);
}
function gPaint(){
  const on = GS.size && !lxOn() && !$('board') && !$('lmap'), els = on ? gEls() : []; if (on){ const here = new Set(els.map(gKey)); GS.forEach(k=>{ if (!here.has(k)) GS.delete(k); }); }
  if (gPaint.on || on) for (const el of on ? els : gEls()){ const p = on && GS.has(gKey(el)); if (p===el.classList.contains('gpick')) continue; el.classList.toggle('gpick', p); if (p){ el.insertAdjacentHTML('beforeend', GCK); el.setAttribute('aria-selected', 'true'); } else { el.querySelector(':scope > .gck')?.remove(); el.removeAttribute('aria-selected'); } }
  gPaint.on = on; const n = GS.size, b = $('gsel'); document.body.classList.toggle('eligiendo', !!(on && n)); b.hidden = !(on && n); if (!b.hidden) b.innerHTML = `<small aria-live="polite">${n===1 ? '1 elegida' : n + ' elegidas'}</small>${mBtns(n)}<button class="fch" data-m="x" aria-label="Soltar la selección">×</button>`;
}
const mBtns = n => [['mv','Mover…'],['tg','# Etiquetar…'],['mk','<i class="dotm e-amarillo"></i>Marcas…'],['fi','Guardar en fichero…'],['pr','Imprimir…'],['rm','Tirar']].map(([d, l])=>`<button class="fch${d==='rm' ? ' warn' : ''}" data-m="${d}"${n ? '' : ' disabled'}>${l}</button>`).join('');
$('gsel').addEventListener('click', e=>{ const b = e.target.closest('[data-m]'); if (b) lxMulti(b.dataset.m, b); });
$('desk').addEventListener('click', e=>{
  if (MARK || lxOn()) return; const el = e.target.closest('#desk > .grid > :is(.card[data-id], .pile[data-pile])'), mod = e.shiftKey || e.ctrlKey || e.metaKey; if (!el || !(mod || GS.size) || e.target.closest('input, .lacre')) return;
  e.preventDefault(); e.stopImmediatePropagation(); gPick(gKey(el), e.shiftKey ? 'to' : 'add');
}, true);
$('desk').addEventListener('mousedown', e=>{ if (e.shiftKey && e.target.closest('#desk > .grid')) e.preventDefault(); });
function pickFile(ks, at){ const l = files().filter(f=>ks.some(k=>keyObj(k)?.file!==f.id)); ctxOpen(at, [...(ks.some(k=>isArch(keyObj(k)||{})) ? [{icon:IC.back, label:'Sacar del fichero', run:()=>fileInto(ks, '')}] : []), ...l.map(f=>({icon:IC.file, label:f.name, run:()=>fileInto(ks, f.id)})), {icon:IC.plus, label:'Nuevo fichero…', run:()=>askFileName().then(n=>{ if (n){ lastRec = 0; fileInto(ks, newFile(n), true); } })}]); }
const lxKeys = () => !lxOn() ? gEls().map(gKey).filter(k=>GS.has(k)) : LX.rows.flatMap(r=>r.id && LX.set.has(r.k + ':' + r.id) ? [r.k + ':' + r.id] : []), lxCards = () => lxKeys().filter(k=>k[0]==='c').map(k=>k.slice(2));
function lxTrash(){ const ids = lxCards(); if (!ids.length){ toast('Las pilas se borran desde adentro de cada una'); return; } lastRec = 0; ids.forEach(id=>trashCard(S.cards.get(id))); LX.many = false; GS.clear(); render(); if (lxOn()) lxHead(); toast(ids.length===1 ? 'Ficha a la papelera' : `${ids.length} fichas a la papelera`, undo); }
function lxTagAll(at){
  const ids = lxCards(); if (!ids.length){ toast('Elegí alguna ficha'); return; }
  askBoardName(ids.length===1 ? 'Etiqueta para la ficha' : `Etiqueta para ${ids.length} fichas`, '', at, v=>{ const g = '#' + v.trim().replace(/^#+/,'').replace(/[^\p{L}\p{N}_-]+/gu,'-').replace(/^-+|-+$/g,''); if (g==='#') return; let n = 0, full = 0; lastRec = 0;
    ids.forEach(id=>{ const c = S.cards.get(id); if (!c || tagsOf(c.text).includes(g.toLowerCase())) return; const [t, b] = split(c.text), nb = (b.trim() ? b.replace(/\s+$/,'') + ' ' : '') + g; if (t.length + nb.length > MAX){ full++; return; } put('c', {...c, text:join(t, nb), updated:Date.now()}); n++; });
    render(); toast((n ? `${g} en ${n} ${n===1?'ficha':'fichas'}` : full ? '' : 'Ya la tenían') + (full ? `${n ? '. ' : ''}${full===1 ? 'Una está llena y no entra' : `${full} están llenas y no entra`}` : ''), n ? undo : null); }, ()=>'');
  $('bnIn')?.setAttribute('list','tags');
}
/* dónde está clavada: si es en varios corchos, se elige */
function goCork(id, at){
  const l = [], c = S.cards.get(id); if (!c) return; l.push({icon:IC.pin, label:`Corcho de «${stackName(homeCard(c))}»`, run:()=>jumpTo('c', id)});
  const seen = new Set(); S.notes.forEach(n=>{ const sc = n.scope || INBOX; if (n.ref!==id || seen.has(sc) || (sc!==INBOX && !S.sheets.has(sc) && !S.stacks.has(sc) && !S.files.has(sc))) return; seen.add(sc); const hb = homeOf(sc); l.push({icon:IC.dup, label:S.sheets.has(sc) ? `Corcho «${stackName(sc)}»${hb!==INBOX ? ` de «${stackName(hb)}»` : ''}` : `Duplicado en «${stackName(sc)}»`, run:()=>jumpTo('n', n.id)}); });
  if (l.length > 1 && at) ctxOpen(at, l); else if (l.length) l[0].run(); else jumpTo('c', id);
}
const lxAt = el => { const r = el.getBoundingClientRect(); return {clientX:r.left, clientY:r.bottom + 6}; };
function lxLinks(id, at){ const l = [...(lxAdj().get(id) || [])].map(([o, k])=>({c:S.cards.get(o), k})).filter(o=>o.c).sort((a,b)=>LXC.compare(titleOf(a.c), titleOf(b.c)));
  ctxOpen(at, [...l.slice(0, 40).map(({c, k})=>({icon:k==='hilo' ? IC.line : MAP_IC, label:titleOf(c), run:()=>goIndex(c.id)})), '-', {icon:MAP_IC, label:l.length > 40 ? `Ver las ${l.length} en el mapa` : 'Ver en el mapa', run:()=>setMap(id)}]); }
const allTags = () => [...new Set([...S.cards.values()].flatMap(c=>lxI(c).g))];
/* menús de los filtros */
const lxReset = () => { CF = ''; lxSet({cf:'', tg:null, mk:null, sv:false, nc:false, dt:null}); LX.extra = null; };
function lxFilter(d, b){
  const p = lxP(), mp = mapOn(), ls = lxOn(), all = mp ? MV.cs : $('q').value.trim() ? [...S.cards.values()] : ls ? lxDeep() : cardsDeep(view() || fileV() || INBOX), ok = '<svg viewBox="0 0 24 24"><path d="M5 12l5 5 9-10"/></svg>', at = lxAt(b), go = o => { LX.extra = null; lxSet(o); if (mp){ mapBar(); mapPanel(); mapDim(); mapNail(); paintFilter(); return; } render(); if (ls){ $('lxS').scrollTop = 0; lxPaint(); } }, off = o => ({icon:IC.back, label:'Quitar este filtro', run:()=>go(o)});
  if (d==='0'){ lxReset(); return go({}); } if (d==='sv') return go({sv:!p.sv}); if (d==='nc') return go({nc:!p.nc}); if (d==='fl'){ if (!mp) return go({flat:!p.flat}); LX.extra = null; lxSet({mfl:p.mfl===false}); MV.key = null; return render(); } if (d==='dt') return almPop(b, all, dt=>go({dt}));
  if (d==='so') return ctxOpen(at, [...Object.entries(LXO).map(([k, l])=>({icon:(p.so||'m')===k ? ok : '', label:l, run:()=>go({so:k, rv:false})})), ...((p.so||'m')!=='m' ? ['-', {icon:p.rv ? ok : '', label:'Al revés', run:()=>go({rv:!p.rv})}] : [])]);
  if (d==='cf'){ const u = new Set(all.map(c=>c.paper||'blanca')); return ctxOpen(at, [{label:'Color de la ficha', sw:PAPERS.filter(x=>u.has(x.id) || x.id===CF).map(x=>({hex:x.hex, label:'Ficha ' + x.name.toLowerCase(), on:x.id===CF, run:()=>{ CF = x.id; go({cf:CF}); }}))}, ...(CF ? ['-', {...off({}), run:()=>{ CF = ''; go({cf:''}); }}] : [])]); }
  if (d==='tg'){ const m = new Map(); all.forEach(c=>lxI(c).g.forEach(g=>m.set(g, (m.get(g)||0)+1))); if (!m.size && !p.tg && !allTags().length){ toast('Todavía no hay etiquetas. Escribí #algo en una ficha'); return; } return ctxOpen(at, [...(p.tg ? [off({tg:null}), {icon:IC.ring, label:'Llevar al corcho como argolla', run:()=>newRing(p.tg.split(/[ +]/), p.tg.includes('+'))}, '-'] : []), ...[...m].sort((x,y)=>LXC.compare(x[0], y[0])).map(([g, n])=>({icon:g===p.tg ? ok : '', label:g, key:String(n), run:()=>go({tg:g})})), '-', {icon:IC.grid, label:'Ver todas las etiquetas', run:()=>{ location.hash = 'etiquetas'; }}]); }
  if (d==='mk'){ const st = new Map(), fl = new Set(), pt = new Set(), xs = new Set(); all.forEach(c=>{ c.mk?.x?.forEach(x=>xKnown(x) && x.k!=='c' && xs.add(x.k==='d' ? 'd' : x.k + ':' + x.v)); c.mk?.s?.forEach(x=>st.set(x.t, (st.get(x.t)||0)+1)); c.mk?.f?.forEach(x=>fl.add(x.c)); c.mk?.p?.forEach(x=>pt.add(x)); }); if (!st.size && !fl.size && !pt.size && !xs.size && !p.mk){ toast('Ninguna ficha tiene marcas todavía'); return; }
    return ctxOpen(at, [...(p.mk ? [off({mk:null}), '-'] : []), {icon:IC.mark, label:'Con alguna marca', run:()=>go({mk:['*']})}, ...(pt.size ? [{label:'Estrellitas', sw:DOTS.filter(x=>pt.has(x.id)).map(x=>({star:x.id, label:'Estrellita ' + DOTN(x.id), on:p.mk?.[0]==='p' && p.mk[1]===x.id, run:()=>go({mk:['p', x.id]})}))}] : []), ...(fl.size ? [{label:'Banderitas', sw:FLAGS.filter(x=>fl.has(x.id)).map(x=>({hex:x.hex, label:'Banderita ' + x.id, on:p.mk?.[0]==='f' && p.mk[1]===x.id, run:()=>go({mk:['f', x.id]})}))}] : []), ...(()=>{ const is = v => p.mk?.[0]==='x' && p.mk[1]===v, L = [...xs], sp = L.filter(v=>'jh'.includes(v[0])), rb = RIBS.filter(x=>xs.has('b:' + x.id)); return [...(sp.length ? [{label:'Stickers y lápiz', sw:sp.map(v=>({spr:v.replace(':','-'), label:xNm(xOf(v))[0], on:is(v), run:()=>go({mk:['x', v]})}))}] : []), ...(rb.length ? [{t:'Señaladores', label:'Señaladores', sw:rb.map(x=>({hex:x.hex, label:'Señalador ' + x.id, on:is('b:' + x.id), run:()=>go({mk:['x', 'b:' + x.id]})}))}, {icon:IC.open, label:'Ir al próximo señalador', run:mp ? mapRibNext : ls ? lxRibNext : ribNext}] : []), ...(xs.has('h:tilde') ? [{icon:p.mk?.[0]==='-' ? ok : '', label:'Sin tilde: lo que falta', run:()=>go({mk:['-', 'h:tilde']})}] : []), ...(xs.has('d') ? [{icon:is('d') ? ok : '', label:'Con fecha puesta', run:()=>go({mk:['x', 'd']})}] : []), ...L.filter(v=>v[0]==='l').sort().map(v=>({icon:is(v) ? ok : '', label:xNm(xOf(v))[0], run:()=>go({mk:['x', v]})}))]; })(), ...[...st].sort((a,b)=>b[1]-a[1]).map(([t, n])=>({icon:p.mk?.[0]==='s' && p.mk[1]===t ? ok : '', label:t, key:String(n), run:()=>go({mk:['s', t]})}))]); }
}
function lxMulti(d, b){ const ks = lxKeys(); if (d==='x' && !lxOn()){ GS.clear(); gPaint(); } else if (d==='fi') pickFile(ks, lxAt(b)); else if (d==='x'){ LX.many = false; LX.set = new Set(LX.sel ? [LX.sel] : []); lxMark(); lxHead(); } else if (d==='mv') pickPile(ks, lxAt(b)); else if (d==='tg') lxTagAll(b); else if (d==='rm') lxTrash(); else { const ids = lxCards(); if (!ids.length) toast('Elegí alguna ficha'); else if (d==='mk') marksOpen(ids); else exportDlg(ids); } }
/* mientras se arrastra algo, la barra no se interpone: lo que está debajo sigue siendo corcho */
addEventListener('pointerdown', e=>{ const f = $('fbar'); if (f && !f.contains(e.target)) f.style.pointerEvents = 'none'; }, true);
for (const t of ['pointerup','pointercancel','dragend','drop']) addEventListener(t, ()=>setTimeout(()=>{ const f = $('fbar'); if (f) f.style.pointerEvents = ''; }, 0), true);
$('desk').addEventListener('click', e=>{ const b = e.target.closest('#fbar [data-f], .fnone [data-f]'); if (b) lxFilter(b.dataset.f, b); });
$('desk').addEventListener('click', e=>{
  const l = $('lx'); if (!l?.contains(e.target)) return; const q = s => e.target.closest(s); let b;
  if ((b = q('[data-f]'))) return lxFilter(b.dataset.f, b); if ((b = q('[data-m]'))) return lxMulti(b.dataset.m, b); if ((b = q('[data-so]'))){ const s = b.dataset.so, p = lxP(); lxSet((p.so||'m')!==s ? {so:s, rv:false} : !p.rv ? {rv:true} : {so:'m', rv:false}); render(); $('lxS').scrollTop = 0; return; }
  if ((b = q('#lxT button'))){ { const i = +b.dataset.j; $('lxS').scrollTop = Math.max(0, LX.y[i] - (LX_TAB - 6)); lxPaint(); } return; }
  if ((b = q('[data-p]'))){ const id = LX.sel.slice(2); if (b.dataset.p==='up' || b.dataset.p==='dn') lxMove(b.dataset.p==='up' ? -1 : 1); else if (b.dataset.p==='go') location.hash = id; else if (b.dataset.p==='new') create(); else openDesc(id, b); return; }
  const r = q('.lr:not(.lw)'); if (!r || q('.lren')) return; e.preventDefault(); const i = +r.dataset.i, k = lxKey(i), pile = k[0]==='s'; $('lxS').focus({preventScroll:true});
  if (q('[data-lgo]')){ location.hash = k.slice(2); return; } if ((b = q('[data-ltg]'))){ lxSet({tg:b.dataset.ltg}); render(); $('lxS').scrollTop = 0; return; } if ((b = q('[data-lcn]'))){ lxPick(k); lxLinks(k.slice(2), lxAt(b)); return; }
  if (e.shiftKey) return lxPick(k, 'to'); if (e.ctrlKey || e.metaKey || LX.many) return lxPick(k, 'add');
  lxPick(k); if (pile){ lxToggle(k.slice(2)); if (e.detail===2 && lxWide()) lxRename(k); } else if (!lxWide()) open(k.slice(2));
});
$('desk').addEventListener('dblclick', e=>{ const r = e.target.closest('.lr'); if (!r || r.dataset.pile || !lxWide() || e.shiftKey || e.ctrlKey || e.metaKey || e.target.closest('button, .lren, [data-mk]')) return; e.preventDefault(); lxRename(lxKey(+r.dataset.i)); });
/* desde un encabezado, un filtro o el botón de la vista, las flechas siguen siendo del índice */
document.addEventListener('keydown', e=>{
  if (!e.isTrusted || !lxOn() || e.altKey || !/^(Arrow(Up|Down)|Page(Up|Down)|Home|End|F2)$/.test(e.key) || $('ctx') || !$('prefs').hidden || document.querySelector('.lightbox, .descpop, .sheetbox')) return;
  const t = e.target; if (t.id==='lxS' || !(t===document.body || t.closest?.('#lx, header.bar, #mid')) || t.matches('input, textarea, select') || t.isContentEditable) return;
  e.preventDefault(); e.stopPropagation(); $('lxS').focus({preventScroll:true}); $('lxS').dispatchEvent(new KeyboardEvent('keydown', {key:e.key, shiftKey:e.shiftKey, bubbles:true, cancelable:true}));
}, true);
$('desk').addEventListener('keydown', e=>{
  if (e.target.id!=='lxS') return; const mod = e.ctrlKey || e.metaKey, how = e.shiftKey ? 'to' : '', pg = Math.max(1, Math.floor($('lxS').clientHeight/LX.h) - 2), k = LX.sel, id = k?.slice(2), r = LX.rows[LX.at.get(k)]; let hit = true;
  if (e.altKey) return;
  if (mod){ if (e.key.toLowerCase()==='a'){ LX.set = new Set(LX.rows.flatMap(x=>x.k==='c' ? ['c:' + x.id] : [])); lxMark(); lxHead(); } else hit = false; }
  else if (e.key==='ArrowDown') lxMove(1, how); else if (e.key==='ArrowUp') lxMove(-1, how); else if (e.key==='PageDown') lxMove(pg, how); else if (e.key==='PageUp') lxMove(-pg, how); else if (e.key==='Home') lxMove(-1e6, how); else if (e.key==='End') lxMove(1e6, how);
  else if (e.key==='Escape'){ if (LX.set.size > 1 || LX.many) lxMulti('x'); else hit = false; }
  else if (!r) hit = false;
  else if (e.key==='ArrowRight'){ if (r.k==='s') r.on ? lxMove(1) : lxToggle(id, true); else if (lxWide()) lxWrite(); else open(id); }
  else if (e.key==='ArrowLeft'){ if (r.k==='s' && r.on) lxToggle(id, false); else if (r.sec && !LX.flat){ lxPick('s:' + r.sec); lxShow('s:' + r.sec); } }
  else if (e.key==='Enter'){ if (r.k==='s') location.hash = id; else if (lxWide()) lxNext(); else open(id); }
  else if (e.key===' '){ if (r.k==='s') lxToggle(id); else if (lxWide()) lxWrite(); else open(id); }
  else if (e.key==='F2') lxRename(k); else if (e.key==='Delete') lxTrash(); else hit = false;
  if (hit){ e.preventDefault(); e.stopPropagation(); }
});
/* soltar entre renglones: solo con el orden a mano. Si es de otra pila, se muda y queda en ese lugar */
const lxSortable = () => (lxP().so||'m')==='m' && !LX.flat;
function lxDropAt(it){
  const keys = (dragKeys || ['c:' + dragId]).filter(k=>k[0]==='c'), set = new Set(keys), r = LX.rows[LX.at.get('c:' + it.t.dataset.id)]; if (!r || !keys.length) return; const sib = LX.rows.filter(x=>x.k==='c' && x.sec===r.sec && !set.has('c:' + x.id)).map(x=>S.cards.get(x.id)), i = sib.findIndex(c=>c.id===r.id) + (it.after ? 1 : 0), a = sib[i-1], b = sib[i];
  const ka = a ? ordKey(a) : ordKey(b) - 1000, kb = b ? ordKey(b) : ordKey(a) + 1000, to = stackOf(S.cards.get(r.id)), t = Date.now(); let mv = 0, stuck = 0; lastRec = 0;
  keys.forEach((k, j)=>{ const c = keyObj(k), ord = ka + (kb-ka)*(j+1)/(keys.length+1); if (stackOf(c)===to) put('c', {...c, ord, updated:t}); else if (c.lock) stuck++; else { const {cg, bx, by:_, ln, clip, ...x} = c; put('c', {...x, stack:to, ord, updated:t}); mv++; } });
  render(); if (mv || stuck) toast(mv ? `${mv===1 ? 'Ficha movida' : mv + ' fichas movidas'} a ${stackName(to)}${stuck ? '. Las trabadas quedan' : ''}` : 'Está trabada: destrabala para mudarla', mv ? undo : null); sfx('paper');
}
/* ---------- Ficheros: guardar arrastrando, ficha testigo y pizarras enrolladas ---------- */
/* La ficha testigo no se guarda en ningún lado: la que salió recuerda de dónde (wf) y el cajón la dibuja mientras siga afuera. */
const drawerOf = o => isArch(o) ? o.file : archOf(o.text!==undefined ? stackOf(o) : upOf(o.id)); // el fichero donde está, directo o adentro de una pila
const wfFrom = (o, sid) => { if (S.files.has(sid) || (sid && sid!==INBOX && archOf(sid))) return undefined; if (isArch(o)) return o.file; const p = o.text!==undefined ? stackOf(o) : upOf(o.id); return p!==INBOX && p!==o.id && archOf(p) ? p : o.wf; };
const setWf = (o, wf) => { const {wf:_, ...r} = o; return wf ? {...r, wf} : r; };
const outside = o => !!o.wf && !drawerOf(o) && (S.files.has(o.wf) || !!archOf(o.wf));
function outOf(){ const m = new Map(), add = (k, o) => { if (o.wf && outside(o)) (m.get(o.wf) || m.set(o.wf, []).get(o.wf)).push([k, o]); }; for (const p of S.stacks.values()) if (p.wf) add('s', p); for (const c of S.cards.values()) if (c.wf) add('c', c); return m; }
const wfPlace = o => { const at = o.text!==undefined ? homeCard(o) : homePile(o); return at===INBOX ? 'en el corcho «Principal»' : `en la pila «${stackName(at)}»`; };
const wfBtns = (k, o) => `<span class="mb"><button data-wgo="${k}:${esc(o.id)}">Ir</button><button data-wback="${k}:${esc(o.id)}">Devolver</button></span>`;
const wfCard = ([k, o]) => `<div class="testigo" data-wit="${k}:${esc(o.id)}"><b>${esc(k==='c' ? titleOf(o) : o.name)}</b><small>está ${esc(wfPlace(o))}</small>${wfBtns(k, o)}</div>`;
function wfBack(key){ const o = keyObj(key); if (o?.wf) S.files.has(o.wf) ? fileInto([key], o.wf) : moveInto([key], o.wf); }
function wfMenu(key, e){ const o = keyObj(key); if (!o) return; ctxOpen(e, [{icon:IC.find, label:'Ir a donde está', run:()=>jumpTo(key[0], o.id)}, {icon:IC.file, label:'Devolver a su lugar', run:()=>wfBack(key)}, '-', {icon:IC.trash, label:'Quitar el testigo', run:()=>{ lastRec = 0; put(key[0], {...setWf(keyObj(key)), updated:Date.now()}); render(); toast('La ficha queda donde está, sin lugar guardado en el fichero', undo); }}]); }
document.addEventListener('click', e=>{ const g = e.target.closest?.('[data-wgo]'), b = e.target.closest?.('[data-wback]'), r = e.target.closest?.('[data-roll]'); if (!g && !b && !r) return; e.preventDefault(); e.stopPropagation(); if (g){ const k = g.dataset.wgo; jumpTo(k[0], k.slice(2)); } else if (b) wfBack(b.dataset.wback); else rollMenu(r.dataset.roll, {clientX:e.clientX || r.getBoundingClientRect().left + 40, clientY:e.clientY || r.getBoundingClientRect().bottom}); }, true);
document.addEventListener('contextmenu', e=>{ const w = e.target.closest?.('[data-wit]'), r = e.target.closest?.('[data-roll]'); if (!w && !r) return; e.preventDefault(); e.stopPropagation(); w ? wfMenu(w.dataset.wit, e) : rollMenu(r.dataset.roll, e); }, true);

/* --- pizarras enrolladas ---
   El corcho principal pasa entero a una pila guardada en el fichero (roll:1), así una versión anterior lo ve como una pila más.
   Los otros corchos solo anotan en qué fichero están (file). */
const ROLL_IC = '<svg viewBox="0 0 24 24"><path d="M5 4h11a3 3 0 0 1 0 6H5zM5 10v10h11a3 3 0 0 0 0-6M5 4a3 3 0 0 0 0 6"/></svg>';
const rolledIn = sc => { const o = S.sheets.get(sc) || S.stacks.get(sc); return o && o.file && S.files.has(o.file) && (o.roll || S.sheets.has(sc)) ? o.file : ''; };
const rollsIn = fid => [...piles().filter(p=>p.roll && p.file===fid), ...[...S.sheets.values()].filter(v=>v.file===fid && onB(v))].sort((a, b)=>(a.rt||a.created||0) - (b.rt||b.created||0));
function scopeCount(sc){
  const main = sc===INBOX || !S.sheets.has(sc), c = main ? sc===INBOX ? cardsIn(INBOX).filter(x=>!isArch(x)).length + subPiles(INBOX).reduce((a, p)=>a + cardsDeep(p.id).length, 0) : cardsDeep(sc).length : 0, ns = [...S.notes.values()].filter(n=>(n.scope||INBOX)===sc);
  return {c:c + ns.filter(n=>n.ref && (main ? false : S.cards.has(n.ref))).length, n:ns.filter(n=>!n.ref).length, t:[...S.threads.values()].filter(t=>threadScope(t)===sc).length};
}
const threadScope = t => { const b = baseEnd(t.a), n = S.notes.get(b) || S.cartons.get(b); return n ? n.scope || INBOX : S.cards.has(b) || S.stacks.has(b) ? endHome(t.a) : null; };
const plur = (n, a, b) => `${nf(n)} ${n===1 ? a : b}`, enum_ = l => l.length < 2 ? l.join('') : l.slice(0, -1).join(', ') + ' y ' + l.at(-1);
const rollN = sc => { const q = scopeCount(sc); return enum_([q.c && plur(q.c, 'ficha', 'fichas'), q.t && plur(q.t, 'hilo', 'hilos'), q.n && plur(q.n, 'nota', 'notas')].filter(Boolean)) || 'vacía'; };
const rollHTML = o => { const n = scopeCount(o.id).c, t = `${o.name} · ${plur(n, 'ficha', 'fichas')}`; return `<button class="rollo" data-roll="${esc(o.id)}" aria-label="Pizarra enrollada ${esc(o.name)}, ${plur(n, 'ficha', 'fichas')}"><i></i><i></i><span>${esc(t)}</span></button>`; };
function rollUp(sc, fid, name){
  if (!S.files.has(fid)) return; lastRec = 0; const t = Date.now(); name = String(name || '').trim().slice(0, 40) || 'Pizarra'; let id = sc;
  if (sc===INBOX){
    id = newId('p'); const cs = cardsIn(INBOX).filter(c=>!isArch(c)), ps = subPiles(INBOX);
    put('s', {id, name, file:fid, roll:1, rt:t, created:t, updated:t}); cs.forEach(c=>put('c', {...c, stack:id, updated:t})); ps.forEach(p=>put('s', {...p, up:id, updated:t}));
    for (const k of ['n','g','l']) for (const o of [...mapOf(k).values()]) if ((o.scope||INBOX)===INBOX) put(k, {...o, scope:id, updated:t});
    PAN[id] = PAN[INBOX]; delete PAN[INBOX];
  } else { const v = S.sheets.get(sc); if (!v) return; put('v', {...v, name, file:fid, rt:t, updated:t}); setSheet(v.scope, null); }
  SEL.clear(); render(); sfx('paper'); toast(`«${name}» quedó enrollada en «${fileName(fid)}»`, undo); return id;
}
/* vuelve igual; si mientras tanto el corcho principal se usó, entra debajo de lo que haya */
function unroll(id){
  const v = S.sheets.get(id), p = S.stacks.get(id), t = Date.now(); lastRec = 0;
  if (v){ const {file, rt, ...r} = v; put('v', {...r, updated:t}); const h = v.scope===INBOX ? '' : v.scope; setSheet(v.scope, id); P.view = 'free'; savePrefs(); location.hash.slice(1)===h ? render() : location.hash = h; toast(`«${v.name}» volvió a su lugar`, undo); return; }
  if (!p?.roll) return; const cs = cardsIn(id), ps = [...(tree().kids.get(id) || [])], own = ['n','g','l'].flatMap(k=>[...mapOf(k).values()].filter(o=>o.scope===id).map(o=>[k, o])), here = [];
  cardsIn(INBOX).forEach(c=>{ if (!isArch(c)) here.push((c.by ?? 160) + 150); }); subPiles(INBOX).forEach(q=>here.push((q.by ?? 160) + 170)); S.notes.forEach(n=>{ if ((n.scope||INBOX)===INBOX) here.push((n.ref ? n.by ?? 0 : n.y || 0) + (n.h || (n.img ? (n.w||200)*1.2 : 170))); }); S.cartons.forEach(g=>{ if ((g.scope||INBOX)===INBOX) here.push(g.y + g.h); }); S.lines.forEach(l=>{ if ((l.scope||INBOX)===INBOX) here.push(Math.max(l.y1, l.y2) + 230); });
  const dy = here.length ? Math.round(here.reduce((a, b)=>Math.max(a, b), 0) + 60) : 0, down = (o, ...f) => { if (!dy) return o; const r = {...o}; f.forEach(k=>{ if (Number.isFinite(r[k])) r[k] += dy; }); return r; };
  cs.forEach(c=>put('c', {...down(c, 'by'), stack:INBOX, updated:t}));
  ps.forEach(q=>{ const {up, ...r} = down(q, 'by'); let n = r.name; for (let i = 2; nameTaken('s', n, q.id, INBOX) && i < 99; i++) n = `${r.name} ${i}`; put('s', {...r, name:n, updated:t}); });
  own.forEach(([k, o])=>put(k, {...down(o, ...(k==='l' ? ['y1','y2'] : o.ref ? ['by'] : ['y'])), scope:INBOX, updated:t})); [...S.sheets.values()].filter(x=>x.scope===id).forEach(x=>put('v', {...x, scope:INBOX, updated:t}));
  drop('s', id); if (PAN[id]){ PAN[INBOX] = {...PAN[id], t:PAN[id].t + dy*Z()}; delete PAN[id]; } setSheet(INBOX, null); P.view = 'free'; savePrefs(); const was = location.hash; if (was) location.hash = ''; else render(); sfx('paper'); toast(dy ? `«${p.name}» volvió al tablero, debajo de lo que había` : `«${p.name}» volvió al tablero`, undo);
}
function rollLook(id){ const v = S.sheets.get(id), at = v ? v.scope : id, h = at===INBOX ? '' : at; if (v) setSheet(at, id); P.view = 'free'; savePrefs(); location.hash.slice(1)===h ? render() : location.hash = h; }
function rollMenu(id, e){
  const v = S.sheets.get(id), o = v || S.stacks.get(id); if (!o) return; const k = v ? 'v' : 's', at = {getBoundingClientRect:()=>({left:e.clientX, bottom:e.clientY, width:0})};
  ctxOpen(e, [{hd:o.name + ' · ' + rollN(id)}, {icon:ROLL_IC, label:'Desenrollar en el tablero', run:()=>unroll(id)}, {icon:IC.find, label:'Mirarla sin sacarla', run:()=>rollLook(id)}, '-', {icon:IC.name, label:'Renombrar…', run:()=>askBoardName('Nombre de la pizarra', o.name, at, n=>setObj(k, id, {name:n}), ()=>'')}, ...files().filter(f=>f.id!==o.file).map(f=>({icon:IC.file, label:`Pasar a «${f.name}»`, run:()=>{ lastRec = 0; put(k, {...mapOf(k).get(id), file:f.id, updated:Date.now()}); render(); }}))]);
}
const canRoll = () => { const b = baseScope(), s = bscope(); return !XV && !rolledIn(s) && (s!==b || b===INBOX); };
const boxHTML = (f, on, m) => `<button type="button" class="drawer real m-${esc(f.mat||'roble')}${on ? ' on' : ''}" data-pile="${esc(f.id)}" aria-pressed="${!!on}"${m ? ` title="${esc(f.name)}: ${m.t}" aria-label="Fichero ${esc(f.name)}, ${m.t}"` : ''}><span class="box"><img class="dimg" src="img/fichero.webp" alt="" draggable="false"><span class="dlabel" style="--n:${Math.max(5, [...f.name].length)}"><b>${esc(f.name)}</b></span>${m ? tagN(m.n) : ''}</span></button>`;
const NEWBOX = '__nuevo', newBox = () => `<button type="button" class="drawer real newdrawer" data-pile="${NEWBOX}" aria-label="Nuevo fichero"><span class="box"><img class="dimg" src="img/fichero.webp" alt="" draggable="false"><span class="dlabel" style="--n:8"><b>Nuevo…</b></span></span></button>`;
function rollDlg(sc = bscope()){
  $('rollup')?.remove(); const v = S.sheets.get(sc), n0 = v ? v.name : boards().length > 1 ? boardName(BOARD) : 'Principal', d = document.createElement('div'); let sel = files().at(-1)?.id || ''; d.id = 'rollup';
  const draw = () => { d.querySelector('.rbx').innerHTML = files().map(f=>boxHTML(f, f.id===sel)).join('') + newBox(); d.querySelector('[data-ok]').disabled = !sel; };
  d.innerHTML = `<div class="rcyl" aria-hidden="true"></div><form role="dialog" aria-label="Enrollar la pizarra"><h2>Enrollar “${esc(n0)}”</h2><p>${esc(rollN(sc)).replace(/^./, m=>m.toUpperCase())}. Se guarda todo como está, y al sacarla vuelve igual.</p><label>Nombre del rollo<input maxlength="40" value="${esc(n0)}" autocomplete="off"></label><div class="rbx" role="group" aria-label="Fichero"></div><div class="rac"><button type="button" class="btn" data-x>Cancelar</button><button class="btn main" data-ok>Enrollar y guardar</button></div></form>`;
  const x = () => { d.remove(); removeEventListener('keydown', esc_, true); }, esc_ = e => { if (e.key==='Escape' && !document.querySelector('.fdialog')){ e.stopPropagation(); x(); } }; addEventListener('keydown', esc_, true); document.body.append(d); draw(); d.style.setProperty('--fh', d.querySelector('form').offsetHeight + 'px');
  d.addEventListener('click', async e=>{ if (e.target===d || e.target.closest('[data-x], .rcyl')) return x(); const b = e.target.closest('[data-pile]'); if (!b) return; if (b.dataset.pile===NEWBOX){ const n = await askFileName(); if (!n) return; lastRec = 0; sel = newFile(n); } else sel = b.dataset.pile; draw(); });
  d.querySelector('form').onsubmit = e => { e.preventDefault(); if (!sel) return; const n = d.querySelector('input').value; x(); rollUp(sc, sel, n); };
  d.querySelector('[data-ok]').focus({preventScroll:true});
}

/* --- el estante: al arrastrar algo hasta arriba se asoman los cajones ---
   Cada cajón es un destino más con data-pile, igual que las pilas y el camino. */
let SHELF = null;
function shelfAt(x, y, keys, ghost){
  const bar = document.querySelector('.bar'); if (!bar) return null; let s = SHELF; const tab = $('ficBtn').getBoundingClientRect();
  if (!s){ if (y < 0 || y > tab.bottom + 6 || x < tab.left - 60 || x > tab.right + 60 || document.elementFromPoint(x, y)?.closest('[data-pile]')) return null; s = shelfOpen(); }
  else { const r = s.el.getBoundingClientRect(); if (y > r.bottom + 30 || x < r.left - 60 || x > r.right + 60){ if (!s.man){ shelfX(); return null; } shelfOff(); return null; } }
  if (!s.on) shelfLoad(keys, ghost); s.last = performance.now();
  if (s.g){ s.g.style.left = x + 'px'; s.g.style.top = y + 'px'; }
  const p = document.elementsFromPoint(x, y).find(e=>e.closest('#shelf'))?.closest('[data-pile]') || null; if (p!==s.p){ shelfTag(s.p); s.p = p; shelfTag(p, s.n); }
  return s;
}
/* el cajón que va a recibir se ilumina, y su etiqueta dice cuántas entran */
function shelfTag(p, n){ if (!p) return; const u = p.querySelector('.cuelga'), b = p.querySelector('.box'); p.classList.toggle('drop', !!n); if (n){ if (u){ u.dataset.t ??= u.textContent; u.textContent = '+' + n; } else b.insertAdjacentHTML('beforeend', `<u class="cuelga solo">+${n}</u>`); } else if (u?.matches('.solo')) u.remove(); else if (u?.dataset.t) u.textContent = u.dataset.t; }
const shelfBoxes = () => files().map(f=>boxHTML(f, false, fileSum(f.id))).join('') + newBox();
/* man: lo abrió un toque en «Ficheros» y queda hasta tocar afuera; si no, dura lo que el arrastre */
function shelfOpen(man){
  shelfX(true); const el = document.createElement('div'); el.id = 'shelf'; if (man){ el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Ficheros'); }
  el.innerHTML = `<div class="shb">${shelfBoxes()}</div>` + (man ? `<div class="shf"><a class="shl" href="#ficheros">Ver todos los ficheros</a><a class="shl" href="#papelera">Papelera${S.trash.size ? ' · ' + S.trash.size : ''}</a></div>` : ''); document.body.append(el);
  const r = $('ficBtn').getBoundingClientRect(), w = el.offsetWidth; el.style.top = r.bottom + 5 + 'px'; el.style.left = Math.max(8, Math.min(innerWidth - w - 8, Math.max(r.left - 30, r.left + r.width/2 - w/2))) + 'px';
  SHELF = {el, man:!!man, n:0, p:null, g:null, on:false, last:0}; $('ficBtn').setAttribute('aria-expanded', !!man); return SHELF;
}
function shelfLoad(keys, ghost){
  const s = SHELF, n = s.n = keys.length; s.on = true; document.body.classList.add('guardando'); if (!ghost) return;
  const g = s.g = document.createElement('div'), l = keys.map(keyObj).map(o=>S.cards.get(o?.ref || o?.id)).filter(Boolean); g.id = 'shghost'; g.innerHTML = l.slice(0, 3).reverse().map(c=>cardHTML(c).replace(' draggable="true"', '').replace(/ data-id="[^"]*"/, '')).join('') || `<div class="gp">${esc(keys.map(keyObj).map(o=>S.stacks.get(o?.ref || o?.id)?.name).filter(Boolean)[0] || 'Pila')}</div>`; if (n > 1) g.insertAdjacentHTML('beforeend', `<b>${n}</b>`); document.body.append(g); g.querySelectorAll('.face').forEach(f=>fit(f));
}
/* termina el arrastre; el estante abierto a mano queda, con la cuenta al día */
function shelfOff(){ const s = SHELF; if (!s?.on) return; shelfTag(s.p); s.p = null; s.g?.remove(); s.g = null; s.on = false; document.body.classList.remove('guardando'); }
function shelfX(all){ const s = SHELF; if (!s) return; shelfOff(); if (s.man && all!==true){ requestAnimationFrame(()=>{ if (SHELF===s) s.el.querySelector('.shb').innerHTML = shelfBoxes(); }); return; } SHELF = null; s.el.remove(); $('ficBtn').setAttribute('aria-expanded', 'false'); }
$('ficBtn').onclick = e => { if (e.ctrlKey || e.metaKey || e.shiftKey) return; e.preventDefault(); if (SHELF?.man){ shelfX(true); return; } sfx('paper'); shelfOpen(true).el.querySelector('button').focus({preventScroll:true}); };
document.addEventListener('click', e=>{
  const s = SHELF; if (!s?.man || e.target.closest('#ficBtn, .fdialog, .ctx')) return; if (!s.el.contains(e.target)){ if (performance.now() - s.last > 400) shelfX(true); return; }
  if (e.target.closest('.shl')){ shelfX(true); return; } const b = e.target.closest('[data-pile]'); if (!b) return; e.stopPropagation();
  if (b.dataset.pile===NEWBOX) askFileName().then(n=>{ if (n){ newFile(n); render(); shelfX(); } }); else { shelfX(true); openBox(b.dataset.pile); }
}, true);
document.addEventListener('keydown', e=>{ if (e.key==='Escape' && SHELF?.man && !document.querySelector('.fdialog, .ctx')){ e.stopPropagation(); e.preventDefault(); shelfX(true); $('ficBtn').focus({preventScroll:true}); } }, true);
addEventListener('hashchange', ()=>shelfX(true)); addEventListener('resize', ()=>shelfX(true));
/* un fichero que se toca se abre como cajón; al salir, el tablero sigue en la vista en que estaba */
let BOXV = null;
function openBox(id){ if (location.hash.slice(1)===id && P.view==='list') return; if (BOXV===null && !S.files.has(fview())) BOXV = P.view; P.view = 'list'; HERE = null; savePrefs(); if (location.hash.slice(1)===id) render(); else location.hash = id; }
function boxLeft(){ if (BOXV===null) return; const v = view(), f = fview(); if (S.files.has(f) || (v && archOf(v))) return; if (P.view==='list'){ P.view = BOXV; savePrefs(); } BOXV = null; }
document.addEventListener('click', e=>{ const a = e.target.closest?.('a.drawer[data-file]'); if (!a || e.ctrlKey || e.metaKey || e.shiftKey || e.defaultPrevented) return; e.preventDefault(); openBox(a.dataset.file); });
/* en el corcho y el mapa lo que se lleva al estante vuelve a su lugar, apagado, hasta que se suelta */
function shelfDrag(e, keys, els){ const ks = keys.filter(k=>k[0]!=='g' && (k[0]!=='n' || keyObj(k)?.ref)); if (!ks.length) return null; const s = shelfAt(e.clientX, e.clientY, ks, true); els.forEach(el=>el.classList.toggle('aparte', !!s)); return s && {ks, p:s.p}; }
const dragNow = () => dragKeys || [dragId ? 'c:' + dragId : 's:' + dragSid];
document.addEventListener('dragover', e=>{ if (dragId || dragSid) shelfAt(e.clientX, e.clientY, dragNow()); });
document.addEventListener('dragend', shelfX, true); document.addEventListener('drop', ()=>setTimeout(shelfX, 0), true);
/* en el celular, «Guardar en…» muestra los mismos cajones en una hoja que sube desde abajo */
function saveSheet(keys, at){
  $('saveup')?.remove(); const d = document.createElement('div'), o = keyObj(keys[0]), x = S.cards.get(o?.ref || o?.id) || S.stacks.get(o?.ref || o?.id), one = keys.length===1, filed = keys.some(k=>{ const q = keyObj(k), y = q?.ref ? S.cards.get(q.ref) || S.stacks.get(q.ref) : q; return y && isArch(y); }); d.id = 'saveup';
  d.innerHTML = `<div class="su" role="dialog" aria-label="Guardar"><i class="asa"></i><h2>Guardar <b>${one ? esc(x?.text!==undefined ? titleOf(x) : x?.name || '') : `${keys.length} cosas`}</b> en…</h2><div class="rbx">${files().map(f=>boxHTML(f, one && x?.file===f.id)).join('')}${newBox()}</div><div class="sul">${filed ? `<button data-su="out">${IC.back}Sacar del fichero</button>` : ''}<button data-su="pile">${IC.box}Una pila…</button>${mvRows(x?.text!==undefined ? 'c' : 's', x?.id).some(r=>r?.run) && one ? `<button data-su="bd">${IC.free || IC.open}Otra pizarra…</button>` : ''}</div></div>`;
  const cl = () => { d.remove(); removeEventListener('keydown', k_, true); }, k_ = e => { if (e.key==='Escape'){ e.stopPropagation(); cl(); } }; addEventListener('keydown', k_, true); document.body.append(d);
  d.addEventListener('click', e=>{ if (e.target===d || e.target.closest('.asa')) return cl(); const b = e.target.closest('[data-pile]'), s = e.target.closest('[data-su]')?.dataset.su; if (b){ cl(); moveInto(keys, b.dataset.pile); } else if (s==='out'){ cl(); fileInto(keys, ''); } else if (s==='pile'){ cl(); setTimeout(()=>pickPile(keys, at, true), 0); } else if (s==='bd'){ cl(); setTimeout(()=>ctxOpen(at, noSep(mvRows(x.text!==undefined ? 'c' : 's', x.id))), 0); } });
}
/* al cambiar de vista se conserva la ficha que se estaba mirando */
/* si uno se fue a otra pila o fichero, la ficha de antes ya no lo sigue */
function hereOk(c){ if (!c) return false; const f = fview(), at = view(), st = stackOf(c); if (f) return c.file===f || (S.files.has(f) && P.view!=='grid' && archOf(st)===f); if (isArch(c)) return false; if (at) return inside(at).has(st); return st===INBOX || HERE.v==='map' || (HERE.v==='list' && (LX.flat || !!lxP().open?.[st])); }
function goView(v){
  BOXV = null; // la eligió a mano: se respeta
  if (iniOn()){ HERE = null; if (v==='map') return setMap(); P.view = v; savePrefs(); location.hash = ''; return; }
  const wasMap = P.view==='map';
  const mine = v==='list' && gPaint.on ? new Set(GS) : v==='grid' && lxOn() && (LX.set.size > 1 || LX.many) ? new Set(lxKeys()) : null; if (P.view!==v) GS.clear(); if (mine && v==='grid') GS = mine;
  if (P.view==='map' && S.cards.has(MV.sel)) HERE = {id:MV.sel, v:'map'};
  const h = HERE && HERE.v===P.view && P.view!==v && hereOk(S.cards.get(HERE.id)) ? HERE.id : null;
  if (h && v==='free'){ HERE = {id:h, v}; return jumpTo('c', h); }
  if (v==='map'){ if (h) HERE = {id:h, v}; return setMap(h); } if (h) HERE = {id:h, v};
  if (v==='list'){ if (h){ const c = S.cards.get(h), at = view(), f = fview(); if (f ? c.file===f || archOf(stackOf(c))===f : at ? inside(at).has(stackOf(c)) : !isArch(c) && !archOf(stackOf(c))) if (!wasMap || !lxFiltered() || cardPass(c)) LX.want = {id:h}; } }
  P.view = v; savePrefs(); render(); if (mine && v==='list'){ mine.forEach(k=>{ if (!LX.at.has(k)) mine.delete(k); }); if (mine.size){ LX.set = mine; LX.many = true; LX.sel = LX.anchor = [...mine].at(-1); lxMark(); lxHead(); } }
  if (h && v==='grid'){ const el = document.querySelector(`#desk .grid > .card[data-id="${CSS.escape(h)}"]`); if (el){ el.scrollIntoView({block:'center'}); el.classList.add('spot'); setTimeout(()=>el.classList.remove('spot'), 2200); } }
}
addEventListener('resize', ()=>{ if (!lxOn()) return; lxSize(); lxRebuild(); lxDock(); });
$('dkNew').onclick = () => { if (mapOn()) mapNew(); else if (cur && !cur.text.trim()) $('ti').focus(); else lxNext(); }; $('dkCork').onclick = e => { const id = cur?.id; if (id && S.cards.has(id)){ commit(); goCork(id, lxAt(e.currentTarget)); } }; $('dkList').onclick = () => { const id = cur?.id; if (id && S.cards.has(id)){ commit(); goIndex(id); } }; $('dkMap').onclick = () => { const id = cur?.id; if (id && S.cards.has(id)){ commit(); setMap(id); } };
$('dkUp').onclick = () => lxMove(-1); $('dkDn').onclick = () => lxMove(1);

/* arrastrar uno de los elegidos lleva a todos */
function lxDrag(el){ if (!el.matches('.lr')){ const k = el.closest('#desk > .grid') && gKey(el); return k && GS.size > 1 && GS.has(k) ? lxKeys() : null; } const k = lxKey(+el.dataset.i); return LX.set.size > 1 && LX.set.has(k) ? lxKeys() : null; }
/* menú de varias elegidas, en las tarjetas y en el índice */
function selMenu(e, ks){ const ids = lxCards(), n = ks.length, one = {getBoundingClientRect:()=>({left:e.clientX, bottom:e.clientY, width:0})}; ctxOpen(e, [{hd:n===1 ? '1 elegida' : n + ' elegidas'}, {icon:IC.name, label:'Etiquetar…', run:()=>lxTagAll(one)}, {icon:IC.mark, label:'Marcas…', run:()=>ids.length ? marksOpen(ids) : toast('Elegí alguna ficha')}, intoRow(ks, e), {icon:IC.print, label:'Imprimir…', run:()=>ids.length ? exportDlg(ids) : toast('Elegí alguna ficha')}, '-', {icon:IC.back, label:'Soltar la selección', run:()=>lxMulti('x')}, {icon:IC.trash, label:ids.length===1 ? 'Tirar una ficha' : `Tirar ${ids.length} fichas`, danger:true, run:lxTrash}]); }
function lxCtx(e, el, {envRows, renRow}){
  if (el.matches('.sepa')) return lxTintMenu(+el.dataset.i, e);
  const k = lxKey(+el.dataset.i), id = k.slice(2), n = LX.set.size;
  if (n > 1 && LX.set.has(k)) return selMenu(e, lxKeys());
  const many = {icon:IC.many, label:'Elegir varias', run:()=>{ if (!LX.many) LX.set = new Set([k]); LX.many = true; LX.sel = LX.anchor = k; lxMark(); lxHead(); }};
  lxPick(k); if (k[0]==='s') return pileMenu(e, id, {el, key:'Enter', envRows:envRows(id), ren:renRow(id, el), own:[{icon:IC.plus, label:'Ficha nueva acá', run:()=>create()}, many, ...noSep(mvRows('s', id))]});
  const c = S.cards.get(id), links = lxAdj().get(id)?.size; if (!c) return;
  cardMenu(e, id, {el, ren:()=>lxRename(k), own:[many, links && {icon:IC.line, label:`Con quién se conecta (${links})…`, run:()=>lxLinks(id, e)}, pinnedRow(id), ...noSep(mvRows('c', id))], end:{icon:IC.trash, label:'Tirar a la papelera', danger:true, run:()=>{ LX.set = new Set([k]); lxTrash(); }}});
}
/* ---------- Pantallas táctiles ---------- */
/* dedo apoyado = clic derecho. Android lo avisa solo; iOS no, así que se cuenta acá y se evita el doble */
let LP = null, lpAt = 0, lpEat = false, TD = null;
const dropBD = () => { if (BD?.ext) return BD.stop?.(); if (!BD) return; markDrop(null); const b = BD, moved = b.moved; if (b.draw) b.st.p.length = 0; b.moved = false; endBD({type:'pointercancel', target:document.body}); $('tmp')?.removeAttribute('d'); if (b.draw || b.tedit) repaintInk(); else if (!b.pin || moved) render(); };
const lpStop = () => { if (LP) clearTimeout(LP.t); LP = null; };
document.addEventListener('pointerdown', e=>{
  lpStop(); lpEat = false; lastTouch = e.pointerType==='touch'; if (e.pointerType!=='touch' || !e.isPrimary || DRAW) return;
  if (!e.target.closest('#desk, .lightbox, .btab') || e.target.closest('input, textarea, select, [contenteditable="true"], [contenteditable="plaintext-only"], .cutlay, .lbacts, .pdftext')) return;
  LP = {x:e.clientX, y:e.clientY, el:e.target, t:setTimeout(()=>{ const l = LP; LP = null; if (!l) return; lpAt = Date.now(); lpEat = true; if (BD) dropBD();
    const el = l.el.isConnected ? l.el : document.elementFromPoint(l.x, l.y); navigator.vibrate?.(12); el?.dispatchEvent(new MouseEvent('contextmenu', {bubbles:true, cancelable:true, clientX:l.x, clientY:l.y})); }, 480)};
}, true);
document.addEventListener('pointermove', e=>{ if (LP && Math.hypot(e.clientX-LP.x, e.clientY-LP.y) > 9) lpStop(); }, true);
for (const t of ['pointerup','pointercancel','scroll']) document.addEventListener(t, lpStop, true);
document.addEventListener('contextmenu', e=>{ if (!e.isTrusted) return; if (Date.now()-lpAt < 1200){ e.preventDefault(); e.stopImmediatePropagation(); return; } if (LP){ lpStop(); lpAt = Date.now(); lpEat = true; if (BD) dropBD(); } }, true);
document.addEventListener('click', e=>{ if (!lpEat || !e.isTrusted) return; lpEat = false; e.preventDefault(); e.stopImmediatePropagation(); }, true); // también si el menú quedó justo debajo del dedo
/* reordenar con el dedo: apoyarlo abre el menú; si después se mueve, el menú se va y la ficha sigue al dedo */
document.addEventListener('touchstart', e=>{
  if (TD) tdEnd(null); const el = e.touches.length===1 && e.target.closest?.('#desk .grid > .card[data-id], #desk .grid > .pile, #desk .lr:not(.lw)'); if (!el) return;
  const t = e.touches[0]; TD = {el, on:e.target, id:el.dataset.id, sid:el.dataset.pile, x:t.clientX, y:t.clientY, at:lpAt}; for (const [k, f] of TDL) TD.on.addEventListener(k, f, {passive:false});
}, {passive:true, capture:true});
function tdMove(e){
  if (!TD) return; const t = e.touches[0]; if (e.touches.length > 1 || !t) return tdEnd(null);
  if (!TD.g){
    if (lpAt===TD.at){ if (Math.hypot(t.clientX-TD.x, t.clientY-TD.y) > 9) tdEnd(null); return; } // todavía no se apoyó: es un desplazamiento
    e.preventDefault(); if (Math.hypot(t.clientX-TD.x, t.clientY-TD.y) < 12) return; ctxClose(); if (!TD.el.isConnected) return tdEnd(null);
    const r = TD.el.getBoundingClientRect(), g = TD.g = TD.el.cloneNode(true); g.removeAttribute('data-id'); g.removeAttribute('data-pile'); g.classList.add('tdrag'); Object.assign(g.style, {left:r.left+'px', top:r.top+'px', width:r.width+'px', height:r.height+'px'});
    document.body.appendChild(g); dragId = TD.id || null; dragSid = TD.sid || null; dragKeys = lxDrag(TD.el); TD.el.classList.add('dragging'); sfx('paper');
  }
  e.preventDefault(); TD.lx = t.clientX; TD.ly = t.clientY; TD.f ||= requestAnimationFrame(tdPaint);
}
function tdPaint(){
  if (!TD?.g) return; TD.f = 0; const x = TD.lx, y = TD.ly; TD.g.style.transform = `translate(${x-TD.x}px,${y-TD.y}px) rotate(-1.5deg) scale(1.03)`;
  document.querySelectorAll('.ins-a,.ins-b,.drop').forEach(n=>n.classList.remove('ins-a','ins-b','drop'));
  shelfAt(x, y, dragNow()); const target = document.elementFromPoint(x, y), it = target && insTarget({target, clientX:x, clientY:y}), pile = !it && dropPile(target); TD.it = it; TD.pile = pile;
  if (it) it.t.classList.add(it.after ? 'ins-a' : 'ins-b'); else if (pile) pile.classList.add('drop');
  const sc = lxOn() && $('lxS'); if (sc){ const b = sc.getBoundingClientRect(), v = y < b.top + 40 ? y - b.top - 40 : y > b.bottom - 40 ? y - b.bottom + 40 : 0, h = sc.scrollTop; if (v){ sc.scrollTop += v/5; if (sc.scrollTop!==h) TD.f = requestAnimationFrame(tdPaint); } return; }
  const lo = 90, hi = innerHeight - 90, v = y < lo ? y - lo : y > hi ? y - hi : 0; if (v){ const h = scrollY; scrollBy(0, v/6); if (scrollY!==h) TD.f = requestAnimationFrame(tdPaint); } // cerca del borde, la página acompaña
}
function tdEnd(e){
  if (!TD) return; const d = TD; TD = null; setTimeout(shelfX, 0); for (const [k, f] of TDL) d.on.removeEventListener(k, f); cancelAnimationFrame(d.f); if (!d.g) return;
  if (e){ e.preventDefault(); if (d.f){ TD = d; tdPaint(); cancelAnimationFrame(d.f); TD = null; } if (d.it) dropAt(d.it); else if (d.pile) dropOnPile(d.pile); }
  d.g.remove(); dragId = dragSid = dragKeys = null; document.querySelectorAll('.dragging,.drop,.ins-a,.ins-b').forEach(n=>n.classList.remove('dragging','drop','ins-a','ins-b')); if ($('lxS')) lxPaint(true);
}
const TDL = [['touchmove', tdMove], ['touchend', tdEnd], ['touchcancel', ()=>tdEnd(null)]];
/* dos dedos: acercar, alejar y recorrer, en el corcho y en las fotos y PDF abiertos */
let PZ = null; const mid2 = t => ({x:(t[0].clientX+t[1].clientX)/2, y:(t[0].clientY+t[1].clientY)/2, d:Math.hypot(t[0].clientX-t[1].clientX, t[0].clientY-t[1].clientY) || 1});
document.addEventListener('touchstart', e=>{
  if (e.touches.length!==2){ return; } lpStop(); const lb = e.target.closest?.('.lightbox'), w = !lb && e.target.closest?.('#bwrap'), at = mid2(e.touches);
  const gr = !w && !lb && tamOn() && !!e.target.closest?.('#desk');
  if (!w && !lb?.pz && !gr) return; e.preventDefault(); if (BD) dropBD(); if (TD) tdEnd(null);
  PZ = gr ? {gr, at, last:at} : w ? {w, z:Z(), at, last:at} : {lb, view:lb.pz.view, z:lb.pz.get(), at, last:at};
  /* se escucha en lo que se tocó: si el corcho se redibuja, los dedos siguen avisando ahí */
  PZ.on = [...new Set([...e.touches].map(t=>t.target))]; for (const x of PZ.on){ x.addEventListener('touchmove', pzMove, {passive:false}); x.addEventListener('touchend', pzEnd); x.addEventListener('touchcancel', pzEnd); }
}, {passive:false, capture:true});
function pzMove(e){
  if (!PZ || e.touches.length<2) return; e.preventDefault(); const m = mid2(e.touches), k = m.d/PZ.at.d; PZ.k = k;
  if (PZ.gr){ const l = PZ.last; PZ.last = m; if (k > 1.35 || k < .74){ PZ.at = m; tamStep(k > 1 ? 1 : -1, m.x, m.y); } else scrollBy(0, l.y - m.y); return; } // en las tarjetas, cada tramo del pellizco pasa de tamaño
  if (PZ.f) return; PZ.f = requestAnimationFrame(()=>{ if (!PZ) return; PZ.f = 0; const c = {clientX:m.x, clientY:m.y}, l = PZ.last; PZ.last = m;
    if (PZ.w){ if (PZ.go || Math.abs(k-1) > .06){ PZ.go = true; setZoom(PZ.z*k, m.x, m.y, true); } }
    else if (PZ.lb.pz.set){ if (PZ.go || Math.abs(k-1) > .06){ PZ.go = true; PZ.lb.pz.set(PZ.z*k, c); } }
    else { const v = PZ.view, r = v.getBoundingClientRect(); PZ.o ??= `${PZ.at.x-r.left}px ${PZ.at.y-r.top}px`; v.style.transformOrigin = PZ.o; v.style.transform = `scale(${Math.max(.6, Math.min(2.5, k))})`; }
    const b = PZ.w ? $('bwrap') : PZ.view; if (b){ b.scrollLeft -= m.x-l.x; b.scrollTop -= m.y-l.y; } });
}
function pzEnd(e){ if (!PZ || e.touches.length>1) return; const p = PZ; PZ = null; cancelAnimationFrame(p.f); lpEat = false;
  for (const x of p.on){ x.removeEventListener('touchmove', pzMove); x.removeEventListener('touchend', pzEnd); x.removeEventListener('touchcancel', pzEnd); }
  if (p.gr) return; if (p.w){ savePrefs(); drawThreads(); drawMini(); } else if (p.lb.pz.end){ p.view.style.transform = ''; if (p.k) p.lb.pz.end(p.z*p.k); } else p.lb.panned = Date.now(); }
/* teclado en pantalla: lo que se escribe queda siempre a la vista */
const vvp = window.visualViewport;
function keyb(){ const on = TOUCH && vvp.scale < 1.05 && innerHeight - vvp.height > 120, r = document.documentElement; r.classList.toggle('kb', on); r.style.setProperty('--vvh', vvp.height + 'px'); r.style.setProperty('--vvt', (on ? vvp.offsetTop : 0) + 'px'); r.style.setProperty('--kbh', (on ? innerHeight - vvp.height - vvp.offsetTop : 0) + 'px'); }
if (vvp){ vvp.addEventListener('resize', keyb); vvp.addEventListener('scroll', keyb); keyb(); }
/* iOS agranda la página al tocar un campo con letra chica: acá no hace falta */
if (/iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform==='MacIntel' && navigator.maxTouchPoints > 1)) document.querySelector('meta[name=viewport]')?.setAttribute('content', 'width=device-width, initial-scale=1, maximum-scale=1, viewport-fit=cover');
addEventListener('orientationchange', ()=>setTimeout(()=>{ sizeBoard(); drawMini(); }, 250));

/* ---------- Escritorio de inicio: se abre con el logo y junta lo que hay en los otros sistemas ---------- */
const INI = {rnd:null, job:0, n:null, on:false};
const iniOn = () => fview()==='HOME' && !$('q').value.trim();
const WDAY = new Intl.DateTimeFormat('es-AR', {weekday:'long'});
function ago(t){
  const d = Date.now() - t, m = Math.floor(d/6e4), day = x => new Date(x).setHours(0, 0, 0, 0), n = Math.round((day(Date.now()) - day(t))/864e5), p = (k, a, b) => `hace ${k===1 ? a : k + ' ' + b}`;
  if (!t || m < 1) return 'recién'; if (m < 60) return `hace ${m} min`; if (n < 1) return p(Math.floor(m/60), 'una hora', 'horas'); if (n===1) return 'ayer'; if (n < 7) return 'el ' + WDAY.format(t);
  return n < 31 ? `hace ${n} días` : n < 365 ? p(Math.floor(n/30.4), 'un mes', 'meses') : p(Math.floor(n/365), 'un año', 'años');
}
/* el último lugar donde se estuvo, para volver ahí también al otro día */
function placeKeep(){
  if (NAV.key===null) return; const [v, b, h, sh] = NAV.key.split('|'); if (['inicio','ficheros','papelera','etiquetas'].includes(h)) return; const w = $('bwrap');
  P.last = {v, b, h, sh, z:P.zoom, ...(w && v==='free' ? {l:Math.round(w.scrollLeft), t:Math.round(w.scrollTop), w:w.clientWidth} : P.last?.h===h && P.last.b===b && P.last.sh===sh ? {l:P.last.l, t:P.last.t, w:P.last.w} : {})};
  savePrefs();
}
const lastPlace = () => navOk(P.last) ? P.last : {v:P.view, b:BOARD, h:'', sh:'', z:P.zoom};
const lastPan = L => { if (L.l!=null) PAN[L.sh || L.h || INBOX] = {l:L.l, t:L.t}; };
function goLast(){
  const L = lastPlace(); if (L.b!==BOARD){ BOARD = P.board = L.b; UNDO.length = REDO.length = 0; }
  P.view = L.v; if (L.z) P.zoom = L.z; setSheet(L.h || INBOX, L.sh || null); lastPan(L); savePrefs(); $('q').value = ''; if (navHash()!==L.h) location.hash = L.h; else render();
}
const lastName = L => { const b = L.b!==BOARD ? boardName(L.b) + ' › ' : '', at = L.h ? S.files.get(L.h)?.name || S.stacks.get(L.h)?.name || '' : ''; return b + (L.v==='free' ? L.sh ? S.sheets.get(L.sh)?.name || 'Principal' : at || 'Principal' : at || {grid:'Tablero', list:'Índice', map:'Mapa'}[L.v]); };
const mcHTML = (c, o = {}) => { const i = lxI(c); return `<button class="mc${o.k ? ' ' + o.k : ''}" data-mc="${esc(c.id)}" style="--c:${by(PAPERS, c.paper).hex};--r:${o.r ?? 0}deg" aria-label="Abrir ficha ${esc(titleOf(c))}"><b>${esc(titleOf(c))}</b><span>${esc(i.b)}</span><small>${ago(c.updated || c.created)}</small></button>`; };
function iniHTML(){
  const L = lastPlace(), all = [...S.cards.values()], last = [...all].sort((a, b)=>(b.updated||0) - (a.updated||0)).slice(0, 5), fs = files(), rolls = fs.flatMap(f=>rollsIn(f.id)).sort((a, b)=>(b.rt||0) - (a.rt||0)), R = [-1, .7, -.5, 1, -.8];
  const more = (n, t) => n > 0 ? `<a class="imas" href="#ficheros">${t}</a>` : '';
  return `<div class="ini${all.length ? '' : ' vacio'}" id="ini">
    <section class="isig"><h2>Seguí donde estabas</h2><button class="ivent" data-ini="last" aria-label="Volver a ${esc(lastName(L))}"><span class="ivis" id="ivis" aria-hidden="true"></span><em>Volver a “${esc(lastName(L))}”</em></button></section>
    <section class="iidea"><h2>Una idea nueva</h2><div class="mc idea" id="idea"><input id="idT" placeholder="Escribila acá…" aria-label="Título de la idea" maxlength="80" autocomplete="off"><textarea id="idB" aria-label="Texto de la idea" maxlength="${MAX}"></textarea><button class="idok" id="idOk" hidden>Guardar</button></div></section>
    <section class="inota"><div class="ipost"><h2>Para ordenar</h2><div id="iord"></div></div></section>
    ${all.length > 1 ? `<section class="iazar"><h2>Al azar <button class="imas" data-ini="otra">Otra</button></h2><div class="imazo" id="imazo">${iniRnd()}</div></section>` : ''}
    ${rolls.length ? `<section class="irol"><h2>Pizarras guardadas</h2><div class="rollos">${rolls.slice(0, 2).map(rollHTML).join('')}</div>${more(rolls.length - 2, `y ${rolls.length - 2} más en los ficheros`)}</section>` : ''}
    ${last.length ? `<section class="iult"><h2>Últimas fichas</h2><div class="ifila">${last.map((c, i)=>mcHTML(c, {r:R[i]})).join('')}</div></section>` : ''}
    <section class="ical"><div class="alm" id="ialm">${almHTML(INI.mes ||= Math.floor(dKey(Date.now())/100), all)}</div></section>
    <section class="ipiz"><h2>Tus pizarras</h2><div class="pzs" id="pzs">${iniPz()}</div></section>
    <section class="ific" aria-label="Ficheros"><div class="mueb">${fs.slice(0, fs.length > 10 ? 9 : 10).map(drawerHTML).join('')}${fs.length > 10 ? `<a class="imas" href="#ficheros">y ${fs.length - 9} más</a>` : ''}<button class="drawer real newdrawer" id="newDrawer" aria-label="Nuevo fichero"><span class="box"><img class="dimg" src="img/fichero.webp" alt="" draggable="false"><span class="dlabel" style="--n:8"><b>Nuevo…</b></span></span></button></div></section></div>`;
}
/* cada corcho en chiquito, con lo que tiene clavado y sus hilos: un dibujo liviano, sin textos */
function iniPz(){
  const cs = corks(), M = new Map(cs.map(c=>[c.b + '|' + c.sc, {l:[], at:new Map(), th:[]}])), of = (o, sc) => M.get(wsOf(o) + '|' + sc), put1 = (g, o, x, y, c, w = 1, h = 1) => { if (!g) return; if (!Number.isFinite(x) || !Number.isFinite(y)){ x = 24 + (g.l.length%5)*GX; y = 26 + Math.floor(g.l.length/5)*GY; } const it = {x, y, c, w, h, id:o.id}; g.l.push(it); g.at.set(o.id, it); };
  allOf(S.cards).forEach(c=>put1(of(c, c.file || c.stack || INBOX), c, c.bx, c.by, by(PAPERS, c.paper).hex)); allOf(S.stacks).forEach(p=>{ if (p.id!==INBOX && !p.roll) put1(of(p, p.file || p.up || INBOX), p, p.bx, p.by, '#d9b98a'); });
  allOf(S.notes).forEach(n=>{ if (n.ws===STKB || n.pla) return; const c = n.ref && allGet(S.cards, n.ref); put1(of(n, n.scope || INBOX), n, n.x, n.y, c ? by(PAPERS, c.paper).hex : n.img ? '#8fa9b8' : n.file ? '#e9e4d8' : '#f0dc7a', n.ref ? 1 : .7, n.ref ? 1 : 1.1); });
  allOf(S.threads).forEach(t=>{ for (const g of M.values()) if (g.at.has(t.a) && g.at.has(t.b)){ g.th.push(t); break; } });
  const L = lastPlace(), now = L.b + '|' + (L.sh || L.h || INBOX); INI.pz = cs;
  return cs.map((c, i)=>{ const g = M.get(c.b + '|' + c.sc), l = g.l.slice(0, 60); let X = 0, Y = 0, x0 = 1e9, y0 = 1e9; l.forEach(o=>{ x0 = Math.min(x0, o.x); y0 = Math.min(y0, o.y); X = Math.max(X, o.x + 224); Y = Math.max(Y, o.y + 134); }); const W = Math.max(1000, X - x0 + 120), H = Math.max(620, Y - y0 + 120), k = Math.max(W/1000, H/620), dx = l.length ? (1000*k - (X - x0))/2 - x0 : 0, dy = l.length ? (620*k - (Y - y0))/2 - y0 : 0, f = v => Math.round(v/k), pin = o => [f(o.x + dx + 112*o.w), f(o.y + dy + 6)], HX = Object.fromEntries(THREADS.map(t=>[t.id, t.hex]));
    return `<button class="pz" data-pz="${i}"${c.b + '|' + c.sc===now ? ' aria-current="true"' : ''} aria-label="Abrir ${esc(c.name)}, ${g.l.length===1 ? 'una cosa clavada' : g.l.length + ' cosas clavadas'}"><svg viewBox="0 0 1000 620" preserveAspectRatio="xMidYMid meet" aria-hidden="true">${l.map(o=>{ const x = f(o.x + dx), y = f(o.y + dy), w = f(224*o.w), h = f(134*o.h); return `<path d="M${x} ${y}h${w}v${h}h-${w}z" fill="${o.c}"/><path d="M${x} ${y + Math.round(h*.28)}h${w}" stroke="#c8261b99" stroke-width="4"/>`; }).join('')}${g.th.slice(0, 60).map(t=>{ const a = pin(g.at.get(t.a)), b = pin(g.at.get(t.b)); return `<path d="M${a}Q${Math.round((a[0] + b[0])/2)} ${Math.round((a[1] + b[1])/2 + 50)} ${b}" fill="none" stroke="${HX[t.color] || '#c8261b'}" stroke-width="7"/>`; }).join('')}${l.map(o=>{ const q = pin(o); return `<circle cx="${q[0]}" cy="${q[1]}" r="11" fill="#d8362a"/>`; }).join('')}</svg><b>${esc(c.name)}</b></button>`; }).join('') + '<button class="pz nva" data-pz="n" aria-label="Nueva pizarra"><b>Nueva…</b></button>';
}
const allGet = (m, id) => Map.prototype.get.call(m, id);
function goPz(i, el){
  if (i==='n') return ctxOpen(lxAt(el), [{icon:IC.plus, label:'Un corcho más en este tablero…', run:()=>askBoardName('Nombre del corcho nuevo', '', el, v=>{ lastRec = 0; const id = newId('v'), t = Date.now(); put('v', {id, scope:INBOX, name:v, ord:t, created:t, updated:t}); goPz({b:BOARD, sc:id}); }, v=>sheetsAll(INBOX).some(x=>norm(x.name).trim()===norm(v).trim()) || norm(v).trim()==='principal' ? 'Ya hay un corcho con ese nombre' : '')}, {icon:IC.box, label:'Un tablero nuevo, con sus propias fichas…', run:()=>askBoardName('Nombre del tablero nuevo', '', el, v=>{ const id = 'b-' + Date.now().toString(36) + Math.random().toString(36).slice(2,6); put('b', {id, name:v, created:Date.now(), updated:Date.now()}); goPz({b:id, sc:INBOX}); })}]);
  const c = typeof i==='string' ? INI.pz[+i] : i; if (!c) return; if (c.b!==BOARD){ BOARD = P.board = c.b; UNDO.length = REDO.length = 0; padPaint(); }
  const v = S.sheets.get(c.sc), h = v ? v.scope : c.sc; lxReset(); HERE = null; P.view = 'free'; setSheet(h, v ? v.id : null); savePrefs(); $('q').value = ''; const to = h===INBOX ? '' : h; if (navHash()===to) render(); else location.hash = to;
}
/* al azar: la de arriba se abre; abajo asoman dos más */
function iniRnd(next){
  const l = [...S.cards.values()]; if (next || !S.cards.has(INI.rnd)){ const o = l.filter(c=>c.id!==INI.rnd); INI.rnd = o[Math.floor(Math.random()*o.length)]?.id; }
  const i = l.findIndex(c=>c.id===INI.rnd), u = [1, 2].map(k=>l[(i + k*7) % l.length]).filter(c=>c && c.id!==INI.rnd);
  return u.reverse().map((c, k)=>`<i style="--c:${by(PAPERS, c.paper).hex};--r:${[5, 2][k + 2 - u.length]}deg"></i>`).join('') + (l[i] ? mcHTML(l[i], {r:-2}) : '');
}
/* la idea se guarda sola al irse del escritorio; mientras tanto queda en este equipo aunque se cierre todo */
const idText = () => { const t = $('idT').value.trim(), b = $('idB').value.replace(/\s+$/, ''); return b ? t + '\n' + b : t; };
function idSave(stay){
  const e = $('idea'); if (!e) return; const x = idText(); if (P.idea){ delete P.idea; savePrefs(); } if (!x.trim()) return; $('idT').value = $('idB').value = ''; idFit();
  const t = Date.now(), id = newId('c'); lastRec = 0; put('c', {id, code:nextCode(), links:[], text:x.slice(0, MAX + 1), stack:INBOX, font:P.font, paper:P.paper, ink:P.ink, rule:P.rule, created:t, updated:t}); lastRec = 0; sfx('paper');
  toast(`Guardada en «${boardName(BOARD)}»`, undo); if (stay){ render(); $('idT')?.focus(); }
}
function idFit(){ const t = $('idT').value, b = $('idB').value, on = !!(t.trim() || b.trim()); $('idOk').hidden = !on; $('idB').maxLength = Math.max(0, MAX - t.length); $('idT').maxLength = Math.max(0, Math.min(80, MAX - b.length)); }
/* lo que falta ordenar se cuenta en ratitos libres, sin frenar la apertura */
function iniOrd(){
  const b = $('iord'); if (!b) return; const [l, m, w] = INI.n || [], ro = (k, n, a, c) => n ? `<button data-ini="${k}">${plur(n, a, c)}</button>` : '';
  b.innerHTML = INI.n ? ro('s', l, 'ficha suelta', 'fichas sueltas') + ro('m', m, 'vínculo que falta', 'vínculos que faltan') + ro('w', w, 'ficha afuera del cajón', 'fichas afuera del cajón') || '<p>Nada: está todo en su lugar.</p>' : '<p>Mirando…</p>';
}
function iniCount(){
  missStop(INI.job); const cs = [...S.cards.values()], A = new Set(), P2 = new Set(), F = []; let i = -1; const key = (a, b) => a < b ? a + '|' + b : b + '|' + a;
  const step = () => {
    if (!$('ini')) return; const t = performance.now(); if (i < 0){ missNames(); i = 0; }
    while (i < cs.length && performance.now() - t < 7){ const c = cs[i++]; for (const o of [...(c.links || []), ...(c.text.includes('[[') ? citesOf(c) : [])]) if (o!==c.id && S.cards.has(o)){ A.add(c.id); A.add(o); P2.add(key(c.id, o)); } for (const h of missScan(c)) F.push([c, h.id]); }
    if (i < cs.length){ INI.job = missIdle(step); return; }
    const seen = new Set(); for (const [c, o] of F){ const k = key(c.id, o); if (S.cards.has(o) && !P2.has(k) && !c.nolk?.includes(o)) seen.add(k); }
    INI.n = [cs.length - A.size, seen.size, [...outOf().values()].reduce((a, l)=>a + l.length, 0)]; iniOrd();
  };
  INI.job = missIdle(step);
}
/* la ventanita: el mismo corcho, con el mismo encuadre, dibujado aparte y achicado. Solo lo que se alcanza a ver */
function iniVent(){
  const box = $('ivis'); if (!box) return; const L = lastPlace(), sc = L.sh || L.h || INBOX, W = box.clientWidth, H = box.clientHeight; if (!W) return; box.textContent = '';
  if (L.b===BOARD && L.v==='free' && (sc===INBOX || S.stacks.has(sc) || S.files.has(sc) || S.sheets.has(sc))){
    const z = L.z || 1, s = Math.max(.34, Math.min(1, L.w ? W*z/L.w : .5)), x = Math.max(0, (L.l || 0)/z), y = Math.max(0, (L.t || 0)/z), see = (ox, oy, w = BW, h = 190) => ox < x + W/s + 20 && ox + w > x - 20 && oy < y + H/s + 20 && oy + h > y - 20; let free = 0;
    const its = xItems(sc).filter(([k, o])=>{ const q = Number.isFinite(o.bx) && Number.isFinite(o.by) ? {x:o.bx, y:o.by} : AUTO.get(k + ':' + o.id); return q ? see(q.x, q.y) : free++ < 40; }).slice(0, 80);
    const st = document.createElement('div'), geo = {...TGEOM}, hit = {...THIT}, wipe = (m, w) => { for (const k in m) delete m[k]; Object.assign(m, w); }; st.style.cssText = 'position:fixed;left:-30000px;top:0;width:1280px;pointer-events:none'; document.body.prepend(st); XV = {sc, base:homeOf(sc), ring:()=>true};
    try{
      wipe(TGEOM, {}); st.innerHTML = boardHTML(its, false); const bd = st.querySelector('.board'); if (!bd) return; bd.style.width = bd.dataset.w + 'px'; bd.style.height = bd.dataset.h + 'px'; bd.insertAdjacentHTML('beforeend', '<div id="tlabels"></div>');
      fitAll([...bd.querySelectorAll('.bi > .card')]); drawThreads(); bd.querySelectorAll('.lhit,.hit,.hueco,.ndel,.gdel,.gpen,.gres,.pres,.frgs,.tmenu,#tmp,audio').forEach(e=>e.remove());
      bd.querySelectorAll('[id]').forEach(e=>{ if (!e.closest('defs')){ e.classList.add('v-' + e.id); e.removeAttribute('id'); } }); bd.classList.add('v-board'); bd.removeAttribute('id'); bd.querySelectorAll('[tabindex],a,button').forEach(e=>{ e.tabIndex = -1; }); bd.style.setProperty('--z', s); bd.style.setProperty('--iz', 1/s); bd.style.left = -x*s + 'px'; bd.style.top = -y*s + 'px'; box.append(bd);
    } finally { XV = null; wipe(TGEOM, geo); wipe(THIT, hit); st.remove(); }
  } else { const cs = L.b!==BOARD ? [] : L.v==='map' ? [...S.cards.values()].sort(byOrd) : S.files.has(L.h) ? inFile(L.h).cards : cardsIn(L.h || INBOX).filter(c=>!isArch(c)); box.innerHTML = `<span class="ivg">${cs.slice(0, 12).map(c=>mcHTML(c).replace('<button', '<span').replace('</button>', '</span>')).join('')}</span>`; }
}
function iniReady(){ if (!$('ini')) return; const t = P.idea; if (t && !$('idT').value && !$('idB').value){ [$('idT').value, $('idB').value] = t; idFit(); } $('stat').innerHTML = plur(S.cards.size, 'ficha', 'fichas'); iniOrd(); requestAnimationFrame(()=>setTimeout(()=>{ iniVent(); iniCount(); }, 0)); }
$('desk').addEventListener('input', e=>{ if (e.target.id==='idT' || e.target.id==='idB'){ idFit(); P.idea = [$('idT').value, $('idB').value]; savePrefs(); } });
$('desk').addEventListener('keydown', e=>{
  if (e.target.id!=='idT' && e.target.id!=='idB') return; e.stopPropagation();
  if (e.key==='Enter' && (e.ctrlKey || e.metaKey)){ e.preventDefault(); idSave(true); } else if (e.key==='Escape') e.target.blur();
  else if (e.key==='Enter' && e.target.id==='idT'){ e.preventDefault(); $('idB').focus(); } else if (e.key==='Backspace' && e.target.id==='idB' && !e.target.selectionEnd){ e.preventDefault(); $('idT').focus(); }
});
$('desk').addEventListener('click', e=>{
  if (!$('ini')) return; if (e.target.id==='idOk') return idSave(true); if (e.target.id==='idea') return $('idB').focus();
  const c = e.target.closest('.mc[data-mc]'); if (c && !c.closest('.ivent')) return open(c.dataset.mc, [c.dataset.mc], true);
  const pz = e.target.closest('[data-pz]'), dia = e.target.closest('#ialm [data-dia]'), ms = e.target.closest('#ialm [data-mes]'); if (pz) return goPz(pz.dataset.pz, pz); if (dia) return almDay(dia.dataset.dia, dia);
  if (ms){ INI.mes = mesMas(INI.mes, +ms.dataset.mes); $('ialm').innerHTML = almHTML(INI.mes, [...S.cards.values()]); $('ialm').querySelector(`[data-mes="${ms.dataset.mes}"]:not(:disabled)`)?.focus(); return; }
  const b = e.target.closest('[data-ini]'), k = b?.dataset.ini; if (!b) return;
  if (k==='last') return goLast(); if (k==='otra'){ $('imazo').innerHTML = iniRnd(true); sfx('paper'); return; }
  if (k==='s' || k==='m'){ lxReset(); MV.tab = k; P.mapFold = false; return setMap(); }
  const l = [...outOf()].filter(([f])=>S.files.has(f) || S.stacks.has(f)), go = f => { P.view = 'grid'; savePrefs(); lxReset(); location.hash = f; }; if (l.length===1) go(l[0][0]); else ctxOpen(lxAt(b), l.map(([f, x])=>({icon:S.files.has(f) ? IC.file : IC.many, label:S.files.get(f)?.name || stackName(f), key:String(x.length), run:()=>go(f)})));
});
$('desk').addEventListener('contextmenu', e=>{ const c = e.target.closest('.ini .mc[data-mc]'); if (!c || c.closest('.ivent')) return; e.preventDefault(); e.stopPropagation(); cardMenu(e, c.dataset.mc, {el:c, now:'', dup:{icon:IC.dup, label:'Duplicar en el corcho', run:()=>dupCard(c.dataset.mc)}}); });
$('home').addEventListener('click', e=>{ if (e.ctrlKey || e.metaKey) return; e.preventDefault(); if (cur && !DOCK) close(); if (iniOn()) return goLast(); $('q').value = ''; if (navHash()==='inicio') render(); else location.hash = 'inicio'; });
addEventListener('pagehide', placeKeep, {capture:true}); document.addEventListener('visibilitychange', ()=>{ if (document.hidden) placeKeep(); }, true);
function paintStart(){ $('stLast').setAttribute('aria-pressed', P.start!=='desk'); $('stDesk').setAttribute('aria-pressed', P.start==='desk'); }
for (const [id, v] of [['stLast', ''], ['stDesk', 'desk']]) $(id).onclick = () => { if (v) P.start = v; else delete P.start; savePrefs(); paintStart(); };
let iniT; addEventListener('resize', ()=>{ if (!$('ini')) return; clearTimeout(iniT); iniT = setTimeout(iniVent, 160); });

/* ---------- Avisos entre vistas ---------- */
/* en el corcho, la ficha elegida dice si le faltan vecinas. `nopl` guarda los corchos donde ya se dijo que no */
const FA = {t:0, hide:null};
function faltSoon(){ clearTimeout(FA.t); FA.t = setTimeout(faltPaint, 180); }
function faltId(){ if (!$('board') || DRAW || SEL.size > 1 || (cur && !DOCK)) return null; if (SEL.size){ const o = keyObj([...SEL][0]); return o?.ref || (o?.text!==undefined && S.cards.has(o.id) ? o.id : null); } return HERE?.v==='free' && FA.hide!==HERE ? HERE.id : null; }
function faltList(c){
  const sc = bscope(), b = baseScope(), at = placedIn(sc); if (c.nopl?.includes(sc)) return [];
  const own = onSheet() ? null : inside(b, true); return linksOf(c).filter(o=>!at.has(o.id) && !(own && (S.files.has(b) ? o.file===b || archOf(stackOf(o))===b : own.has(stackOf(o)) && !isArch(o) && !archOf(stackOf(o)))));
}
const cardEl = id => [...($('board')?.querySelectorAll('.bi') || [])].find(e=>e.dataset.id===id || S.notes.get(e.dataset.id)?.ref===id);
function faltPaint(){
  const id = faltId(), c = id && S.cards.get(id), el = c && cardEl(id), l = el ? faltList(c) : []; const was = document.querySelector('.falta'); if (was && l.length && was.parentElement===el && +was.dataset.n===l.length) return; was?.remove(); if (!l.length || $('falp')?.dataset.id!==id) $('falp')?.remove(); if (!l.length) return;
  const b = document.createElement('button'); b.className = 'falta'; b.dataset.n = l.length; b.textContent = `+${l.length} que no ${l.length===1 ? 'está' : 'están'} acá`; b.setAttribute('aria-label', `${titleOf(c)}: ${plur(l.length, 'ficha vinculada no está', 'fichas vinculadas no están')} en este corcho`); el.append(b);
}
function faltOpen(b){
  if ($('falp')) return $('falp').remove(); const el = b.closest('.bi'), id = keyObj(selKey(el))?.ref || el.dataset.id, c = S.cards.get(id), l = c ? faltList(c) : []; if (!l.length) return; const r = rectOf(el), d = document.createElement('div'); d.id = 'falp'; d.className = 'falp'; d.dataset.id = id; d.setAttribute('role', 'dialog'); d.setAttribute('aria-label', 'Fichas vinculadas que no están acá');
  d.innerHTML = `<p><b>${esc(titleOf(c))}</b> tiene ${l.length===1 ? 'un vínculo con esta ficha, que no está' : 'vínculos con estas fichas, que no están'} en este corcho:</p><div>${l.slice(0, 6).map(o=>mcHTML(o)).join('')}</div>${l.length > 6 ? `<small>y ${l.length - 6} más</small>` : ''}<footer><button data-fa="si">${l.length===1 ? 'Traerla' : 'Traerlas'}</button><button data-fa="no">Acá no</button></footer>`;
  $('board').append(d); const z = Z(), w = $('bwrap'), dw = d.offsetWidth/z, dh = d.offsetHeight/z, R = (w.scrollLeft + w.clientWidth)/z, X = w.scrollLeft/z; let x = r.x + r.w + 14, y = r.y + 20; if (x + dw > R - 8) x = r.x - dw - 14; if (x < X + 8){ x = Math.max(X + 8, Math.min(R - dw - 8, r.x)); y = r.y + r.h + 30; }
  const Y = w.scrollTop/z, tr = $('btools').getBoundingClientRect(), wr = w.getBoundingClientRect(), B = Math.min(wr.bottom, innerHeight, tr.width && (x - X)*z + wr.left < tr.right ? tr.top : 1e9) - wr.top - 10; y = Math.max(Y + 8, Math.min(y, Y + B/z - dh)); d.style.left = x + 'px'; d.style.top = y + 'px'; d.querySelector('[data-fa]').focus({preventScroll:true});
}
/* el hueco más cercano a la ficha */
function nearSpot(r, ex){
  const bs = boardEls().filter(b=>!b.matches('.carton')).map(rectOf).concat(ex, scopeLines().map(l=>({x:l.x1, y:l.y1-34, w:l.x2-l.x1, h:230}))), c = [];
  for (let i = -5; i <= 5; i++) for (let j = -5; j <= 6; j++) if (i || j) c.push({x:r.x + i*GX, y:r.y + j*178, d:Math.hypot(i*GX, j*178) + (i < 0 ? 9 : 0) + (j < 0 ? 5 : 0)});
  return c.sort((a, b)=>a.d - b.d).find(q=>q.x >= 10 && q.y >= 16 && !bs.some(b=>b.x < q.x + BW + 8 && b.x + b.w + 8 > q.x && b.y < q.y + 150 && b.y + b.h + 8 > q.y)) || freeSpot(ex);
}
/* clava acá una ficha de otro lado: si es de este mismo lugar, su chinche; si no, un duplicado */
function pinHere(o, q){ const b = baseScope(), in_ = S.files.has(b) ? cardsDeep(b).includes(o) : b===INBOX || inside(b, true).has(stackOf(o)); return onSheet() && in_ && (S.files.has(b) || !isArch(o)) ? placeCard(o.id, q.x, q.y) : addCopy(o.id, q.x, q.y); }
function faltDo(k){
  const id = $('falp').dataset.id, c = S.cards.get(id), el = cardEl(id); $('falp').remove(); if (!c || !el) return; lastRec = 0;
  if (k==='no'){ put('c', {...c, nopl:[...(c.nopl || []), bscope()], updated:Date.now()}); render(); toast(`No te lo pregunto más por «${titleOf(c).slice(0, 30)}» en este corcho`, undo); return; }
  const l = faltList(c), r = rectOf(el), ex = [], ids = l.map(o=>{ const q = nearSpot(r, ex); ex.push({x:q.x, y:q.y, w:BW, h:150}); return pinHere(o, q); }); render(); sfx('pin');
  ids.forEach(i=>{ const e = document.querySelector(`.bi[data-id="${CSS.escape(i)}"]`); if (e){ e.classList.add('spot'); setTimeout(()=>e.classList.remove('spot'), 2200); } }); toast(l.length===1 ? 'Traje una ficha' : `Traje ${l.length} fichas`, undo);
}
document.addEventListener('pointerdown', e=>{ if (e.target.closest?.('.falta, .falp')) return e.stopPropagation(); if (!e.target.closest?.('#desk')) return; $('falp')?.remove(); if ($('board') && !e.button && !e.target.closest('.bi, .btools') && e.target.closest('#bwrap') && HERE?.v==='free'){ FA.hide = HERE; faltSoon(); } }, true);
document.addEventListener('click', e=>{ const b = e.target.closest?.('.falta'), d = e.target.closest?.('.falp'), nc = e.target.closest?.('[data-nc]'); if (!b && !d) return; e.preventDefault(); e.stopPropagation(); if (nc) return nailMenu(nc); if (b) return faltOpen(b); const k = e.target.closest('[data-fa]'), m = e.target.closest('[data-mc]'); if (k) faltDo(k.dataset.fa); else if (m) open(m.dataset.mc, [m.dataset.mc], true); }, true);
document.addEventListener('keydown', e=>{ if (e.key==='Escape' && $('falp')){ e.preventDefault(); e.stopPropagation(); $('falp').remove(); } }, true);

/* en el mapa: las que no están clavadas en ningún corcho. Las del tablero están en Principal; las de una pila o un fichero, solo si alguien las acomodó ahí o tienen un duplicado */
function nailed(){
  if (LX.cl) return LX.cl; const s = LX.cl = new Set(); S.notes.forEach(n=>{ const sc = n.scope || INBOX; if (n.ref && (sc===INBOX || S.sheets.has(sc) || S.stacks.has(sc) || S.files.has(sc))) s.add(n.ref); });
  S.cards.forEach(c=>{ if ((!isArch(c) && stackOf(c)===INBOX) || Number.isFinite(c.bx)) s.add(c.id); }); return s;
}
const ncList = () => MV.cs.filter(c=>!nailed().has(c.id));
function mapNail(){
  $('mnc')?.remove(); if (!$('lmap') || !lxP().nc) return; const n = MV.cs.filter(cardPass).length, d = document.createElement('div'); d.id = 'mnc'; d.className = 'falp mui'; d.setAttribute('role', 'status');
  d.innerHTML = n ? `<p><b>${plur(n, 'ficha', 'fichas')} sin clavar.</b><br>Todavía no ${n===1 ? 'está' : 'están'} en ningún corcho.</p><footer><button data-nc>${n===1 ? 'Clavarla' : 'Clavarlas'} en…</button></footer>` : '<p><b>Ninguna.</b><br>Todas están en algún corcho.</p>'; $('lmap').append(d);
}
function nailMenu(b){
  const l = MV.cs.filter(cardPass); ctxOpen(lxAt(b), [...corks().filter(c=>c.b===BOARD).map(c=>({icon:vIco('vFree'), label:c.name || 'Principal', run:()=>nailIn(l, c.sc)})), '-', {icon:IC.plus || IC.pin, label:'Un corcho nuevo…', run:()=>askBoardName('Nombre del corcho nuevo', '', b, v=>{ const w = Math.max(3, Math.min(8, Math.ceil(Math.sqrt(l.length*1.4)))); mapToCork({name:v, l, at:new Map(l.map((c, i)=>[c.id, [i % w, Math.floor(i/w)]]))}); }, v=>shTaken(v))}]);
}
function nailIn(l, sc){
  const h = homeOf(sc); lxReset(); lastRec = 0; if (DOCK) lxUndock(); P.view = 'free'; HERE = null; setSheet(h, S.sheets.has(sc) ? sc : null); savePrefs(); const go = () => {
    const rs = boardEls().map(rectOf), y0 = rs.length ? Math.max(...rs.map(r=>r.y + r.h)) + 50 : 40, w = Math.max(3, Math.min(6, Math.floor($('bwrap').clientWidth/Z()/GX))), ids = [];
    lastRec = 0; l.forEach((c, i)=>{ const q = {x:40 + (i % w)*GX, y:y0 + Math.floor(i/w)*178}; if (!onSheet() && homeCard(c)===bscope()){ put('c', {...c, bx:q.x, by:q.y, zt:Date.now(), updated:Date.now()}); ids.push(c.id); } else ids.push(pinHere(c, q)); }); lastRec = 0; render(); sfx('pin');
    toast(`${l.length===1 ? 'Una ficha clavada' : l.length + ' fichas clavadas'}`, undo); const b = $('bwrap'), z = Z(); b.scrollTo({left:0, top:Math.max(0, y0*z - 60)}); ids.slice(0, 30).forEach(i=>{ const e = document.querySelector(`.bi[data-id="${CSS.escape(i)}"]`); e?.classList.add('spot'); setTimeout(()=>e?.classList.remove('spot'), 2200); }); };
  const to = h===INBOX ? '' : h; if (navHash()!==to){ addEventListener('hashchange', ()=>setTimeout(go, 0), {once:true}); location.hash = to; } else { render(); go(); }
}

/* ---------- Adhesivos: el álbum, los propios y sus planchas ----------
   Los dibujos del álbum están en lib/adhesivos.js y se cargan recién cuando hacen falta. Cada adhesivo que se usa se pinta una sola vez,
   con su borde y su sombra, y queda como una regla de estilo: las fichas solo llevan una clase.
   Los propios y las planchas son notas del tablero «adhesivos», que no se ve: así se guardan, se sincronizan y van en el respaldo como todo lo demás. */
const STKB = 'adhesivos', STK = {art:null, by:new Map(), done:new Map(), url:new Map(), bad:new Map(), want:new Set(), run:null, css:null}, ALB = {el:null, q:'', sec:0, io:null, sig:'', spy:0};
const stkBase = v => v in XJ, stkOwn = id => { const n = S.notes.get(id); return n && n.ws===STKB && n.stk ? n : null; };
const stkMine = () => allOf(S.notes).filter(n=>n.ws===STKB && n.stk && !n.off).sort((a, b)=>(a.created||0)-(b.created||0)), stkSheets = () => allOf(S.notes).filter(n=>n.ws===STKB && n.pla).sort((a, b)=>(a.created||0)-(b.created||0));
const stkIs = id => stkBase(id) || STK.by.has(id) || !!stkOwn(id), stkNm = id => XJ[id] || STK.by.get(id)?.n || stkOwn(id)?.name || '';
function stkArt(){
  return STK.art ||= (window.DC_STK ? Promise.resolve() : loadScript('lib/adhesivos.js')).then(()=>{ for (const [t, , l] of window.DC_STK.c) for (const [id, n, w] of l) STK.by.set(id, {n, w, t}); return window.DC_STK; }).catch(e=>{ STK.art = null; throw e; });
}
/* pide un adhesivo: si ya está pintado, o si es de los que trae la app, no hace nada */
function stkWant(id){
  if (stkBase(id)) return; const n = stkOwn(id), was = n ? n.updated || 1 : 1; if (!n && /^k-/.test(id)) return; if (STK.done.get(id)===was || STK.bad.get(id)===was) return;
  STK.want.add(id); STK.run ||= new Promise(r=>setTimeout(r)).then(stkRun).catch(e=>console.warn(e)).finally(()=>{ STK.run = null; });
}
async function stkRun(){ // cada tanda de reglas hace revisar el estilo de toda la página: pocas tandas, sin trabar la pantalla
  let t = performance.now(), last = t, gap = 200, l = []; const flush = () => { if (!l.length) return; if (!STK.css){ STK.css = document.createElement('style'); STK.css.id = 'stkCss'; document.head.append(STK.css); } for (const r of l) STK.css.sheet.insertRule(r, STK.css.sheet.cssRules.length); l = []; };
  while (STK.want.size){
    const id = STK.want.values().next().value; STK.want.delete(id); const n = stkOwn(id), was = n ? n.updated || 1 : 1;
    try{ const u = n ? await stkPaintOwn(n) : await stkArt().then(d=>d.a[id] ? stkSvg(...d.a[id]) : null); if (!u) throw new Error('no conozco el adhesivo ' + id); STK.done.set(id, was); STK.url.set(id, u); l.push(...stkRules(id, u)); }
    catch(e){ STK.bad.set(id, was); console.warn(e); if (n) setTimeout(()=>STK.bad.delete(id), 20000); }
    if (performance.now() - t > 14){ if (t - last > gap){ flush(); gap *= 2; await new Promise(r=>setTimeout(r)); last = performance.now(); } else await new Promise(r=>setTimeout(r)); t = performance.now(); }
  }
  flush();
}
/* espera a que estén pintados los que se piden: para las copias, el PDF y la página web */
async function stkReady(ids){ ids.forEach(stkWant); while (STK.run) await STK.run; }
const stkIn = c => (c?.mk?.x || []).filter(v=>v.k==='j' && !stkBase(v.v)).map(v=>v.v), stkUsed = cs => new Set(cs.flatMap(stkIn)), stkCss = ids => [...ids].filter(id=>STK.url.has(id)).flatMap(id=>stkRules(id, STK.url.get(id))).join('\n');
const stkRatio = n => n?.stk?.t==='cinta' ? tapeW(n.stk.label) : Math.max(.45, Math.min(2.2, +n?.stk?.q || 1));
function stkRules(id, u){ // las medidas van con el dibujo: una cinta es ancha, lo demás casi cuadrado
  const n = stkOwn(id), q = n ? stkRatio(n) : 1, cinta = n?.stk.t==='cinta', k = CSS.escape(id), h = cinta ? 1.15 : q > 1 ? 1.72/Math.sqrt(q) : 1.72, r = [`.x-j-${k}{background-image:url("${u}")}`, `.mx-j.x-j-${k}{width:${(h*q).toFixed(3)}em;height:${h.toFixed(3)}em}`];
  if (cinta) r.push(`.mxl.x-j-${k}{width:${Math.min(64, Math.round(17*q))}px}`); return r;
}
/* ---- pintar ---- */
const cvs = (w, h) => { const c = document.createElement('canvas'); c.width = Math.round(w); c.height = Math.round(h); return c; }, SM = 15, SB = 6; // margen y borde, para un dibujo de 146
function stkFinish(art, bd, fill){ // borde alrededor de la silueta y una sombra; fill rellena de papel los huecos de adentro
  const w = art.width, h = art.height, sil = cvs(w, h), a = sil.getContext('2d'); a.drawImage(art, 0, 0); a.globalCompositeOperation = 'source-in'; a.fillStyle = bd || '#fff'; a.fillRect(0, 0, w, h);
  const ed = cvs(w, h), e = ed.getContext('2d'); if (bd) for (let i = 0; i < 24; i++) e.drawImage(sil, Math.cos(i*Math.PI/12)*SB, Math.sin(i*Math.PI/12)*SB); if (!bd || !fill) e.drawImage(sil, 0, 0); if (fill && bd) stkFill(ed, bd);
  const out = cvs(w, h), o = out.getContext('2d'); o.save(); o.shadowColor = '#0009'; o.shadowBlur = 5; o.shadowOffsetY = 3; o.drawImage(ed, 0, 0); o.restore(); if (bd || fill) o.drawImage(art, 0, 0); else { o.clearRect(0, 0, w, h); o.shadowColor = '#0009'; o.shadowBlur = 5; o.shadowOffsetY = 3; o.drawImage(art, 0, 0); } return out;
}
function stkFill(c, col){ // lo que no se alcanza desde afuera es parte del adhesivo
  const w = c.width, h = c.height, x = c.getContext('2d'), d = x.getImageData(0, 0, w, h).data, out = new Uint8Array(w*h), q = [0]; out[0] = 1;
  while (q.length){ const p = q.pop(), i = p % w; for (const n of [i ? p-1 : -1, i < w-1 ? p+1 : -1, p-w, p+w]) if (n >= 0 && n < w*h && !out[n] && d[n*4+3] < 128){ out[n] = 1; q.push(n); } }
  const m = cvs(w, h), y = m.getContext('2d'), im = y.createImageData(w, h); for (let p = 0; p < w*h; p++) if (!out[p]) im.data[p*4+3] = 255; y.putImageData(im, 0, 0); y.globalCompositeOperation = 'source-in'; y.fillStyle = col; y.fillRect(0, 0, w, h); x.drawImage(m, 0, 0);
}
async function stkSvg(w, h, g){
  const im = new Image(), k = 146/Math.max(w, h); im.src = 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${w*k}" height="${h*k}" viewBox="0 0 ${w} ${h}">${g}</svg>`); await im.decode();
  const c = cvs(176, 176); c.getContext('2d').drawImage(im, (176 - w*k)/2, (176 - h*k)/2, w*k, h*k); return stkFinish(c, '#fff').toDataURL();
}
const STKF = {circulo:'M50 2A48 48 0 1 1 50 98A48 48 0 1 1 50 2Z', cuadro:'M18 4H82A14 14 0 0 1 96 18V82A14 14 0 0 1 82 96H18A14 14 0 0 1 4 82V18A14 14 0 0 1 18 4Z', huevo:'M50 2C76 2 95 34 95 62 95 84 76 97 50 97S5 84 5 62C5 34 24 2 50 2Z', escudo:'M50 2L92 14V48C92 74 74 90 50 98 26 90 8 74 8 48V14Z', estrella:'M50 2L64 35 99 38 72 61 81 96 50 77 19 96 28 61 1 38 36 35Z', corazon:'M50 95C18 70 4 52 4 32 4 14 17 5 29 5 39 5 46 10 50 19 54 10 61 5 71 5 83 5 96 14 96 32 96 52 82 70 50 95Z'};
const STKFN = {circulo:'Círculo', cuadro:'Cuadrado', huevo:'Huevo', escudo:'Escudo', estrella:'Estrella', corazon:'Corazón'}, STKC = [['#c8261b','rojo'],['#e07a1f','naranja'],['#d9a521','amarillo'],['#3d7f43','verde'],['#23508f','azul'],['#7a4fa0','violeta'],['#c2557f','rosa'],['#2a2623','negro']], STKBD = [['#ffffff','blanco'],['#f2c230','amarillo'],['#c8261b','rojo'],['#2a2623','negro']];
const TYPE = '"Special Elite","Courier New",monospace', hexOk = (c, d) => /^#[0-9a-f]{6}$/i.test(c || '') ? c : d;
function stkShape({f, c, b, label}){
  const cv = cvs(176, 176), x = cv.getContext('2d'); x.save(); x.translate(15, 15); x.scale(1.46, 1.46); x.fillStyle = hexOk(c, '#7a4fa0'); x.fill(new Path2D(STKF[f] || STKF.circulo)); x.restore();
  const t = String(label || '').slice(0, 3); if (t){ x.fillStyle = '#fff'; x.textAlign = 'center'; const z = f==='estrella' ? .72 : f==='corazon' ? .85 : 1; x.font = `700 ${(t.length===1 ? 96 : t.length===2 ? 72 : 52)*z}px ${TYPE}`; const m = x.measureText(t); x.fillText(t, 88, 88 + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent)/2 + (f==='estrella' ? 6 : f==='corazon' ? -8 : 0)); }
  return stkFinish(cv, hexOk(b, ''));
}
const tapeT = t => String(t || '').slice(0, 14), tapeW = t => ([...tapeT(t)].length*44 + 60)/112;
function stkTape({c, label}){
  const l = [...tapeT(label)], w = l.length*44 + 60, cv = cvs(w, 112), x = cv.getContext('2d'); x.shadowColor = '#0009'; x.shadowBlur = 5; x.shadowOffsetY = 3; x.fillStyle = hexOk(c, '#2a2623'); x.fillRect(10, 12, w-20, 86); x.shadowColor = '#0000';
  const g = x.createLinearGradient(0, 12, 0, 98); g.addColorStop(0, '#ffffff4d'); g.addColorStop(.28, '#fff0'); g.addColorStop(.75, '#0000'); g.addColorStop(1, '#0005'); x.fillStyle = g; x.fillRect(10, 12, w-20, 86);
  x.font = `700 58px ${TYPE}`; x.textAlign = 'center'; const m = x.measureText('M'), y = 55 + m.actualBoundingBoxAscent/2; l.forEach((q, i)=>{ const X = 30 + 22 + i*44; x.fillStyle = '#0008'; x.fillText(q, X, y + 2.5); x.fillStyle = '#ffffff59'; x.fillText(q, X - 1.5, y - 1.5); x.fillStyle = '#fbf8f0'; x.fillText(q, X, y); }); return cv;
}
function stkInk(x, d){ // trazos de un dibujo de 200 × 200
  x.lineCap = x.lineJoin = 'round'; for (const s of d || []){ const p = s.p || []; if (p.length < 2) continue; x.strokeStyle = x.fillStyle = hexOk(s.c, '#2a2623'); x.lineWidth = Math.max(1, Math.min(40, +s.w || 5)); x.beginPath(); x.moveTo(p[0], p[1]); if (p.length===2) x.lineTo(p[0] + .1, p[1]); for (let i = 2; i < p.length; i += 2){ const l = i + 3 < p.length; x.quadraticCurveTo(p[i], p[i+1], l ? (p[i] + p[i+2])/2 : p[i], l ? (p[i+1] + p[i+3])/2 : p[i+1]); } x.stroke(); }
}
function stkBox(d){ let a = 1e9, b = 1e9, c = -1e9, e = -1e9; for (const s of d || []){ const w = (+s.w || 5)/2; for (let i = 0; i + 1 < (s.p || []).length; i += 2){ a = Math.min(a, s.p[i] - w); c = Math.max(c, s.p[i] + w); b = Math.min(b, s.p[i+1] - w); e = Math.max(e, s.p[i+1] + w); } } return c > a ? {x:a, y:b, w:Math.max(8, c-a), h:Math.max(8, e-b)} : null; }
function stkDraw({d, b}){ const q = stkBox(d); if (!q) return null; const k = 146/Math.max(q.w, q.h), cv = cvs(q.w*k + 30, q.h*k + 30), x = cv.getContext('2d'); x.translate(15, 15); x.scale(k, k); x.translate(-q.x, -q.y); stkInk(x, d); return stkFinish(cv, hexOk(b, ''), true); }
async function stkPaintOwn(n){
  const s = n.stk; if (s.t==='foto') return n.src?.f?.id ? dataURL(DC.fileUrl(n.src.f.id)).then(u=>u.startsWith('data:image/') ? u : null) : null;
  if (s.t!=='dib') await document.fonts.load('700 40px "Special Elite"').catch(()=>{}); return (s.t==='dib' ? stkDraw(s) : s.t==='cinta' ? stkTape(s) : stkShape(s))?.toDataURL() || null;
}
/* ---- el álbum, dentro del panel de marcas ---- */
const stkBtn = id => { const v = 'j:' + id, n = xNm({k:'j', v:id})[0]; stkBase(id) || ALB.lazy.set(id, 1); return `<button class="mxq" data-xq="${esc(v)}" title="${esc(stkNm(id))}" aria-label="${esc(n)}" aria-pressed="false"><i class="x-j-${esc(id)}"></i></button>`; };
const stkNew = '<button class="albn" data-aln>Crear<br>uno…</button>', stkHit = (q, ...t) => { const ws = norm(t.join(' ')).split(/[^\p{L}\p{N}]+/u); return norm(q).split(/\s+/).filter(Boolean).every(w=>ws.some(x=>x.startsWith(w) || (w.length > 3 && w.endsWith('s') && x.startsWith(w.slice(0, -1))))); };
function albSecs(){
  const D = window.DC_STK, grid = (l, k='') => `<div class="albg ${k}">${l.join('')}</div>`, sec = (k, t, n, h, ic='', more='') => ({k, t, ic, h:`<section data-s="${esc(k)}"><h6><span>${esc(t)}</span><em>${n}</em>${more}</h6>${h}</section>`});
  const stars = DOTS.map(x=>`<button class="dtq" data-dt="${x.id}" aria-label="Estrellita ${DOTN(x.id)}" aria-pressed="false" style="--e:var(--e-${x.id})"></button>`), LT = P.mkLt || '', lets = ['A','B','C','1','2','3', ...(LT && !'ABC123'.includes(LT) ? [LT] : [])].map(x=>`<button class="mxq dy" data-xq="l:${esc(x)}" title="Letra ${esc(x)}" aria-label="Letra ${esc(x)}" aria-pressed="false">${esc(x)}</button>`);
  const crear = t => `<div class="albo">${stkNew}<span>${t}</span></div>`, mine = stkMine();
  if (ALB.q.trim()){
    const q = ALB.q, l = mine.filter(n=>stkHit(q, n.name || '', n.stk.label || '', 'mio propio')).map(n=>n.id), near = []; for (const [id, o] of STK.by) if (stkHit(q, o.n)) l.push(id); else if (stkHit(q, o.w) || stkHit(q, o.t)) near.push(id); const ex = norm(q).trim(), ent = id=>norm(STK.by.get(id).w).split(' ').includes(ex) ? 0 : 1; l.push(...near.sort((a, b)=>ent(a) - ent(b)));
    const st = stkHit(q, 'estrellita estrella') ? stars : [], n = l.length + st.length; return [{...sec('q', `Resultados para «${q.trim()}»`, n || '', n ? grid([...st, ...l.map(stkBtn)]) : ''), only:1}, sec('new', n ? '¿No está?' : 'No hay ninguno así', '', crear('Dibujalo, recortá una foto o hacelo con la rotuladora.'))];
  }
  const rec = (P.stkR || []).filter(id=>stkIs(id) && !stkOwn(id)?.off).slice(0, 10), out = [];
  if (rec.length) out.push(sec('rec', 'Usados hace poco', '', grid(rec.map(stkBtn))));
  out.push(sec('est', 'Estrellitas', `${DOTS.length} colores`, grid(stars, 's6'), 'est')); out.push(sec('let', 'Letras y números', '', grid([...lets, '<input id="mkLt" maxlength="2" autocomplete="off" placeholder="–" title="Otra letra o número" aria-label="Otra letra o número">'], LT && !'ABC123'.includes(LT) ? '' : 's7')));
  if (mine.length) out.push(sec('mios', 'Míos', mine.length, grid([...mine.map(n=>stkBtn(n.id)), stkNew]), mine[0].id));
  for (const p of stkSheets()){ const l = (p.l || []).filter(id=>stkIs(id) && !stkOwn(id)?.off); out.push(sec(p.id, p.name || 'Plancha', l.length || '', l.length ? grid(l.map(stkBtn)) : '<p class="albo">Vacía. Con clic derecho en un adhesivo (o dejando el dedo apoyado) lo sumás acá.</p>', l[0] || 'nada', `<button data-alm="${esc(p.id)}" aria-label="Opciones de la plancha ${esc(p.name || '')}">⋯</button>`)); }
  for (const [t, ic, l] of D.c) out.push(sec(t, t, l.length, grid(l.map(x=>stkBtn(x[0]))), ic));
  out.push(sec('new', 'Los tuyos', '', crear('Con una foto, un dibujo, una letra o la rotuladora.') + `<button class="albp" data-alp>Nueva plancha…</button><p class="albk">Dibujos de <a href="https://github.com/jdecked/twemoji" target="_blank" rel="noopener">Twemoji</a>, con borde y sombra agregados, y algunos propios. <a href="https://creativecommons.org/licenses/by/4.0/deed.es" target="_blank" rel="noopener">CC BY 4.0</a>.</p>`)); return out;
}
const albSig = () => allOf(S.notes).reduce((a, n)=>n.ws===STKB ? a + n.id + (n.updated || 0) + (n.off || '') + ';' : a, '');
function albFill(keep){ // keep: no moverse de donde está
  const el = ALB.el; if (!el) return; const h = el.querySelector('.albh'), r = el.querySelector('.albr'), top = h.scrollTop; el.querySelector('[data-alx]').hidden = !ALB.q; ALB.sig = albSig(); ALB.io?.disconnect(); ALB.lazy = new Map();
  if (!window.DC_STK || !STK.by.size){ h.innerHTML = '<p class="albo">Abriendo el álbum…</p>'; stkArt().then(()=>{ if (ALB.el===el){ albFill(); albPress(); } }).catch(()=>{ h.innerHTML = '<p class="albo">No pude abrir el álbum. Cerrá el panel y probá de nuevo.</p>'; }); return; }
  const l = albSecs(); h.innerHTML = l.map(s=>s.h).join(''); const rail = ALB.q.trim() ? ALB.rail || [] : (ALB.rail = l.filter(s=>s.ic)); rail.forEach(s=>s.ic!=='est' && s.ic!=='nada' && stkWant(s.ic));
  r.innerHTML = rail.map(s=>`<button data-alr="${esc(s.k)}" title="${esc(s.k==='est' ? 'Arriba de todo' : s.t)}" aria-label="${esc(s.k==='est' ? 'Arriba de todo' : s.t)}"><i class="${s.ic==='est' ? 'dotm e-amarillo' : 'x-j-' + esc(s.ic)}"${s.ic==='est' ? ' style="position:static;width:23px;height:23px"' : ''}></i></button>`).join('');
  /* se pintan los de cada tema al acercarse */
  ALB.io = new IntersectionObserver(es=>es.forEach(e=>{ if (!e.isIntersecting) return; ALB.io?.unobserve(e.target); e.target.querySelectorAll('[data-xq^="j:"]').forEach(b=>stkWant(b.dataset.xq.slice(2))); }), {root:h, rootMargin:'300px 0px'}); h.querySelectorAll('section').forEach(s=>ALB.io.observe(s));
  h.scrollTop = keep ? top : 0; albSpy();
}
function albSpy(){ const h = ALB.el?.querySelector('.albh'); if (!h) return; let k = ''; if (!ALB.q.trim()) for (const s of h.querySelectorAll('section')){ if (s.offsetTop > h.scrollTop + 60) break; if (ALB.el.querySelector(`[data-alr="${CSS.escape(s.dataset.s)}"]`)) k = s.dataset.s; } if (!k && !ALB.q.trim()) k = 'est';
  const b = k && ALB.el.querySelector(`[data-alr="${CSS.escape(k)}"]`), was = ALB.el.querySelector('.albr [aria-current]'); if (b===was) return; was?.removeAttribute('aria-current'); if (!b) return; b.setAttribute('aria-current', 'true'); const r = b.parentNode, y = b.offsetTop - r.offsetTop; if (y < r.scrollTop || y + b.offsetHeight > r.scrollTop + r.clientHeight) r.scrollTop = y - r.clientHeight/2; }
function albPress(){ const {k, v, ids} = MARK || {}; ALB.el?.querySelectorAll('.albh [aria-pressed]').forEach(b=>{ const kk = b.dataset.dt ? 'p' : 'x', q = b.dataset.dt || b.dataset.xq, on = String(!!(ids ? ids.every(id=>hasMk(id, kk, kk==='p' ? q : xOf(q))) : k===kk && v===q)); if (b.getAttribute('aria-pressed')!==on) b.setAttribute('aria-pressed', on); }); }
/* el panel se vuelve a escribir con cada toque; el álbum no: se saca y se vuelve a poner, donde estaba */
function albPut(box){
  let el = ALB.el, fresh = !el; if (fresh){ el = ALB.el = document.createElement('div'); ALB.q = ''; el.innerHTML = '<div class="albq"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.500" cy="10.500" r="6.500"/><path d="M15.500 15.500L21 21"/></svg><input type="search" id="albQ" placeholder="Buscar: barco, corona, lluvia…" aria-label="Buscar un adhesivo" autocomplete="off" spellcheck="false" maxlength="30"><button data-alx aria-label="Borrar la búsqueda" hidden>×</button></div><div class="alb"><div class="albr" role="group" aria-label="Temas"></div><div class="albh" role="group" aria-label="Adhesivos"></div></div>';
    el.querySelector('.albh').addEventListener('scroll', ()=>{ ALB.top = el.querySelector('.albh').scrollTop; ALB.spy ||= requestAnimationFrame(()=>{ ALB.spy = 0; albSpy(); }); }, {passive:true}); }
  const top = ALB.top || 0; box.replaceWith(el); if (fresh) albFill(); else if (ALB.sig!==albSig()) albFill(true); el.querySelector('.albh').scrollTop = fresh ? 0 : top; albPress();
}
const albSync = () => { if (ALB.el?.isConnected && ALB.sig!==albSig()){ albFill(true); albPress(); } }, albEnd = () => { ALB.io?.disconnect(); ALB.el = ALB.io = null; ALB.top = 0; };
const stkUse = id => { P.stkR = [id, ...(P.stkR || []).filter(x=>x!==id)].slice(0, 12); savePrefs(); };
document.addEventListener('input', e=>{ if (e.target.id==='albQ'){ ALB.q = e.target.value; albFill(); albPress(); } });
document.addEventListener('click', e=>{
  const b = ALB.el?.contains(e.target) && e.target.closest('button'); if (!b) return; const q = b.dataset, h = ALB.el.querySelector('.albh');
  if ('alx' in q){ ALB.q = $('albQ').value = ''; albFill(); albPress(); $('albQ').focus(); }
  else if (q.alr){ if (ALB.q){ ALB.q = $('albQ').value = ''; albFill(); albPress(); } const s = h.querySelector(`[data-s="${CSS.escape(q.alr)}"]`); h.scrollTop = q.alr==='est' ? 0 : s.offsetTop; albSpy(); }
  else if ('aln' in q) stkShop(); else if ('alp' in q) plaNew(b); else if (q.alm) plaMenu(b, q.alm);
});
document.addEventListener('contextmenu', e=>{ const b = ALB.el?.contains(e.target) && e.target.closest('[data-xq^="j:"], section[data-s^="k-"] h6'); if (!b) return; e.preventDefault(); e.stopPropagation(); if (b.dataset.xq) stkMenu(e, b.dataset.xq.slice(2), b.closest('section')?.dataset.s); else plaMenu(b, b.closest('section').dataset.s); }, true);
const nPut = (n, o) => put('n', {...n, ...o, updated:Date.now()});
function plaNew(at, id){ const r = at.getBoundingClientRect(); askBoardName('Nombre de la plancha', '', {getBoundingClientRect:()=>r}, t=>{ const now = Date.now(); lastRec = 0; put('n', {id:newId('k'), ws:STKB, pla:1, name:t.slice(0, 40), l:id ? [id] : [], created:now, updated:now}); albSync(); toast(`Plancha «${t}» creada`, undo); }); }
function plaMenu(at, id){
  const p = S.notes.get(id), r = at.getBoundingClientRect(); if (!p?.pla) return;
  ctxOpen({clientX:r.left, clientY:r.bottom + 2}, [{icon:IC.name, label:'Cambiar el nombre…', run:()=>askBoardName('Nombre de la plancha', p.name, {getBoundingClientRect:()=>r}, t=>{ nPut(S.notes.get(id), {name:t.slice(0, 40)}); albSync(); })}, {icon:IC.trash, label:'Quitar la plancha', danger:true, run:()=>{ lastRec = 0; drop('n', id); albSync(); toast('Plancha quitada. Sus adhesivos siguen en el álbum', undo); }}]);
}
function stkMenu(e, id, sec){
  const n = stkOwn(id), sh = stkSheets(), here = sh.find(p=>p.id===sec), r = e.target.getBoundingClientRect(), at = {getBoundingClientRect:()=>r}, tg = p => { lastRec = 0; const has = (p.l || []).includes(id); nPut(p, {l:has ? p.l.filter(x=>x!==id) : [...(p.l || []), id]}); albSync(); toast(has ? `Afuera de «${p.name}»` : `Sumado a «${p.name}»`, undo); };
  ctxOpen(e, [{hd:stkNm(id) || 'Adhesivo'}, ...(here ? [{icon:IC.trash, label:'Sacar de esta plancha', run:()=>tg(here)}] : []), ...sh.filter(p=>p!==here).map(p=>{ const has = (p.l || []).includes(id); return {icon:has ? IC.trash : IC.mark, label:has ? `Sacar de «${p.name}»` : `Sumar a «${p.name}»`, run:()=>tg(p)}; }), {icon:IC.name, label:'Sumar a una plancha nueva…', run:()=>plaNew(e.target, id)},
    ...(n ? ['-', ...(n.stk.t==='foto' ? [] : [{icon:IC.pen, label:'Cambiarlo…', run:()=>stkShop(n)}, {icon:IC.dup || IC.open, label:'Hacer una copia…', run:()=>stkShop(n, true)}]), {icon:IC.name, label:'Cambiar el nombre…', run:()=>askBoardName('Nombre del adhesivo', n.name, at, t=>{ nPut(S.notes.get(id), {name:t.slice(0, 40)}); albSync(); })}, {icon:IC.trash, label:'Borrar', danger:true, run:()=>stkDel(id)}] : [])]);
}
function stkDel(id){ // si alguna ficha lo usa, solo sale del álbum
  const n = stkOwn(id); if (!n) return; const used = [S.cards, S.trash].some(m=>allOf(m).some(c=>c.mk?.x?.some(v=>v.k==='j' && v.v===id))); lastRec = 0; if (used) nPut(n, {off:1}); else drop('n', id); if (MARK?.v==='j:' + id) MARK.k = MARK.v = null; markPaint(); toast(used ? 'Fuera del álbum. Las fichas que lo tienen lo conservan' : 'Adhesivo borrado', undo);
}
/* ---- el taller ---- */
function stkShop(n, copy){
  $('stkdlg')?.remove(); const s = n?.stk, back = document.activeElement, d = document.createElement('div'); d.id = 'stkdlg'; d.className = 'sheetbox'; let name = n && !copy ? n.name || '' : '', busy = false, prev = 0, seq = 0;
  const W = {m:s?.t || P.stkM || 'foto', im:null, z:1, ox:0, oy:0, cut:'circulo', pts:null, bd:s?.b ?? '#ffffff', d:s?.t==='dib' ? s.d.map(x=>({...x, p:[...x.p]})) : [], ink:'#23508f', w:6, f:s?.f || 'circulo', c:s?.c || '#7a4fa0', tx:s?.t==='forma' ? s.label || '' : 'M', tc:s?.t==='cinta' ? s.c : '#2a2623', tl:s?.t==='cinta' ? s.label : ''};
  const MO = [['foto','Recortar una foto'],['dib','Dibujarlo'],['forma','Forma y letra'],['cinta','Rotuladora']];
  d.innerHTML = `<div class="xpanel" role="dialog" aria-modal="true" aria-label="Crear un adhesivo" tabindex="-1"><h2>${n && !copy ? 'Cambiar el adhesivo' : 'Crear un adhesivo'}</h2><div class="tlm" role="tablist"></div><div class="tlb"><div class="tls"></div><div class="tlo"></div></div><div class="tlf"><p></p><button data-x>Cancelar</button><button class="ja" data-ok>${n && !copy ? 'Guardar' : 'Guardar en Míos'}</button></div><input type="file" accept="image/*" hidden></div>`; document.body.append(d);
  const q = x => d.querySelector(x), st = q('.tls'), op = q('.tlo'), file = q('input[type=file]'), sample = {foto:null, dib:stkDraw({b:'#ffffff', d:[{c:'#23508f', w:11, p:[40,80,30,20,75,45,125,45,170,20,160,80,165,130,130,170,70,170,35,130,40,80]},{c:'#23508f', w:11, p:[75,95,75,105]},{c:'#23508f', w:11, p:[125,95,125,105]},{c:'#23508f', w:11, p:[85,135,100,144,115,135]}]}), forma:null, cinta:null};
  q('.tlm').innerHTML = MO.map(([k, t])=>`<button role="tab" data-m="${k}"><i></i>${t}</button>`).join(''); document.fonts.load('700 40px "Special Elite"').catch(()=>{}).then(()=>{ sample.forma = stkShape({f:'circulo', c:'#7a4fa0', b:'#ffffff', label:'M'}); sample.cinta = stkTape({c:'#2a2623', label:'ANA'}); const i = [...d.querySelectorAll('.tlm i')]; i[0].style.backgroundImage = 'url(img/fichero.webp)'; i[0].style.cssText += ';width:44px;height:44px;border-radius:50%;border:3px solid #fff;box-sizing:border-box;background-size:190%'; ['dib','forma','cinta'].forEach((k, j)=>{ i[j+1].style.backgroundImage = `url(${sample[k].toDataURL()})`; }); });
  const cols = (l, on, k) => l.map(([h, t])=>`<button class="co" data-${k}="${h}" style="--c:${h}" title="${t}" aria-label="${t[0].toUpperCase() + t.slice(1)}" aria-pressed="${h===on}"></button>`).join(''), bord = () => `<h3>Borde</h3><div class="tlc">${cols(STKBD, W.bd, 'b')}<button class="w" data-b="" aria-pressed="${!W.bd}">Sin borde</button></div>`;
  const shp = k => `<svg viewBox="-6 -6 112 112" stroke-width="9" style="stroke-width:9"><path d="${STKF[k]}"/></svg>`, nm = () => `<h3>Nombre, para buscarlo</h3><input type="text" data-nm maxlength="40" autocomplete="off" aria-label="Nombre del adhesivo" placeholder="${W.m==='foto' ? 'Mi foto' : W.m==='dib' ? 'Mi dibujo' : 'El mismo texto'}" value="${esc(name)}">`, vista = '<h3>Así queda</h3><div class="tla"><b>El archivo</b><span>Ahí guardaban las cartas del faro.</span><i></i></div>';
  /* recorte: la foto se mueve y se agranda debajo del corte */
  const box = () => { const r = st.getBoundingClientRect(); return {w:r.width, h:r.height, c:Math.min(r.width, r.height)*.74}; }, cutPath = (B, x0 = B.w/2 - B.c/2, y0 = B.h/2 - B.c/2, k = B.c/100) => { const p = new Path2D(); if (W.cut==='mano'){ if (W.pts?.length > 2){ W.pts.forEach(([x, y], i)=>p[i ? 'lineTo' : 'moveTo'](x, y)); p.closePath(); } return p; } p.addPath(new Path2D(STKF[W.cut]), new DOMMatrix([k, 0, 0, k, x0, y0])); return p; };
  const fitIm = () => { const B = box(), m = Math.max(B.c/W.im.width, B.c/W.im.height); W.min = W.cut==='mano' ? Math.min(B.w/W.im.width, B.h/W.im.height) : m; W.z = Math.max(W.z, W.min); const lx = Math.max(0, (W.im.width*W.z - B.c)/2), ly = Math.max(0, (W.im.height*W.z - B.c)/2); if (W.cut!=='mano'){ W.ox = Math.max(-lx, Math.min(lx, W.ox)); W.oy = Math.max(-ly, Math.min(ly, W.oy)); } };
  const drawIm = (x, B) => { const w = W.im.width*W.z, h = W.im.height*W.z; x.drawImage(W.im, B.w/2 - w/2 + W.ox, B.h/2 - h/2 + W.oy, w, h); };
  const cvOf = () => { let c = st.querySelector('canvas'); const r = st.getBoundingClientRect(), k = Math.min(2, devicePixelRatio || 1); if (!c){ c = document.createElement('canvas'); st.prepend(c); } if (c.width!==Math.round(r.width*k) || c.height!==Math.round(r.height*k)){ c.width = Math.round(r.width*k); c.height = Math.round(r.height*k); } const x = c.getContext('2d'); x.setTransform(k, 0, 0, k, 0, 0); x.clearRect(0, 0, r.width, r.height); return x; };
  const dk = () => { const B = box(), k = Math.min(B.w, B.h)/200; return {k, x:(B.w - 200*k)/2, y:(B.h - 200*k)/2}; };
  function stage(){
    if (W.m==='foto' && W.im){ const B = box(), x = cvOf(); drawIm(x, B); const p = cutPath(B), dim = new Path2D(); dim.rect(0, 0, B.w, B.h); dim.addPath(p); x.fillStyle = '#000a'; if (W.cut!=='mano' || W.pts?.length > 2) x.fill(dim, 'evenodd'); x.lineWidth = 4; x.strokeStyle = W.bd || '#fff'; if (W.bd || W.cut==='mano') x.stroke(p); x.lineWidth = 1.5; x.setLineDash([6, 5]); x.strokeStyle = '#f0c14b'; if (W.cut==='mano') x.stroke(p); else x.stroke(cutPath(B, B.w/2 - B.c*.525, B.h/2 - B.c*.525, B.c*1.05/100)); x.setLineDash([]); }
    if (W.m==='dib'){ const x = cvOf(), o = dk(); x.translate(o.x, o.y); x.scale(o.k, o.k); stkInk(x, W.d); }
  }
  function baked(){ // el adhesivo como va a quedar, o null si falta algo
    if (W.m==='dib') return stkDraw({d:W.d, b:W.bd}); if (W.m==='forma') return stkShape({f:W.f, c:W.c, b:W.bd, label:W.tx}); if (W.m==='cinta') return W.tl.trim() ? stkTape({c:W.tc, label:W.tl.trim()}) : null;
    if (!W.im || (W.cut==='mano' && !(W.pts?.length > 8))) return null; const B = box(); let a = B.w/2 - B.c/2, b = B.h/2 - B.c/2, w = B.c, h = B.c; if (W.cut==='mano'){ const X = W.pts.map(p=>p[0]), Y = W.pts.map(p=>p[1]); a = Math.min(...X); b = Math.min(...Y); w = Math.max(12, Math.max(...X) - a); h = Math.max(12, Math.max(...Y) - b); }
    const k = 200/Math.max(w, h), c = cvs(w*k + 30, h*k + 30), x = c.getContext('2d'); x.translate(15, 15); x.scale(k, k); x.translate(-a, -b); x.clip(cutPath(B)); x.imageSmoothingQuality = 'high'; drawIm(x, B); return stkFinish(c, W.bd);
  }
  function show(){ cancelAnimationFrame(prev); prev = requestAnimationFrame(()=>{ stage(); const c = baked(), u = c ? `url(${c.toDataURL()})` : 'none', i = op.querySelector('.tla i'), g = st.querySelector('.tlbig'); if (i) i.style.backgroundImage = u; if (g) g.style.backgroundImage = u; q('[data-ok]').disabled = !c || busy; const ud = op.querySelector('[data-ud]'); if (ud){ ud.disabled = !W.d.length; op.querySelector('[data-cl]').disabled = !W.d.length; st.querySelector('.tlv').classList.toggle('no', !!W.d.length); } }); }
  function paint(){
    d.querySelectorAll('.tlm button').forEach(b=>{ b.setAttribute('aria-selected', b.dataset.m===W.m); b.tabIndex = b.dataset.m===W.m ? 0 : -1; }); st.className = 'tls' + (W.m==='foto' && W.im ? ' pan' : W.m==='dib' ? ' dib' : W.m==='foto' ? '' : ' quieta'); const touch = matchMedia('(hover:none)').matches;
    if (W.m==='foto'){
      st.innerHTML = W.im ? '' : `<div class="tlv"><button class="tb" data-up>Elegir una foto…</button><span>${touch ? 'Una de tus fotos, o sacá una nueva.' : 'También podés pegar una imagen<br>o arrastrarla acá.'}</span></div>`; if (W.im) fitIm();
      op.innerHTML = `<h3>Corte</h3><div class="tlc">${['circulo','cuadro','huevo'].map(k=>`<button data-cut="${k}" title="${STKFN[k]}" aria-label="${STKFN[k]}" aria-pressed="${W.cut===k}">${shp(k)}</button>`).join('')}<button class="w" data-cut="mano" aria-pressed="${W.cut==='mano'}">A mano alzada</button></div>${W.im ? `<h3>Tamaño de la foto</h3><input type="range" data-z min="0" max="100" value="${Math.round(Math.log(W.z/W.min)/Math.log(8)*100)}" aria-label="Tamaño de la foto">` : ''}${bord()}${nm()}${vista}`;
      q('.tlf p').textContent = !W.im ? '' : W.cut==='mano' ? (W.pts ? 'Para cortar de nuevo, volvé a dibujar el contorno.' : 'Dibujá el contorno con ' + (touch ? 'el dedo.' : 'el mouse.')) : 'Arrastrá la foto para acomodarla.';
    } else if (W.m==='dib'){
      st.innerHTML = '<div class="tlv" style="pointer-events:none;color:#6d665a">Dibujá acá</div>';
      op.innerHTML = `<h3>Tinta</h3><div class="tlc">${cols(STKC, W.ink, 'ik')}</div><h3>Trazo</h3><div class="tlc">${[[3,'Fino'],[6,'Mediano'],[13,'Grueso']].map(([w, t])=>`<button class="w" data-w="${w}" aria-pressed="${W.w===w}">${t}</button>`).join('')}<button class="w" data-ud>Deshacer</button><button class="w" data-cl>Borrar todo</button></div>${bord()}${nm()}${vista}`; q('.tlf p').textContent = 'El borde y el fondo de papel se ponen solos.';
    } else if (W.m==='forma'){
      st.innerHTML = '<div class="tlbig"></div>'; op.innerHTML = `<h3>Forma</h3><div class="tlc">${Object.keys(STKF).map(k=>`<button data-f="${k}" title="${STKFN[k]}" aria-label="${STKFN[k]}" aria-pressed="${W.f===k}">${shp(k)}</button>`).join('')}</div><h3>Color</h3><div class="tlc">${cols(STKC, W.c, 'c')}</div><h3>Letra o número (hasta 3)</h3><input type="text" data-tx maxlength="3" autocomplete="off" aria-label="Letra o número" value="${esc(W.tx)}">${bord()}${vista}`; q('.tlf p').textContent = '';
    } else { st.innerHTML = '<div class="tlbig"></div>'; op.innerHTML = `<h3>Texto (hasta 14 letras)</h3><input type="text" data-tl maxlength="14" autocomplete="off" aria-label="Texto de la cinta" placeholder="CAPÍTULO 1" value="${esc(W.tl)}" style="text-transform:uppercase"><h3>Cinta</h3><div class="tlc">${cols(STKC, W.tc, 'tc')}</div>${vista}`; q('.tlf p').textContent = ''; }
    show();
  }
  async function take(f){ if (!f || !/^image\//.test(f.type)) return; const my = ++seq; try{ let im = await createImageBitmap(f); const k = Math.min(1, 1600/Math.max(im.width, im.height)); if (k < 1){ const c = cvs(im.width*k, im.height*k), x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(im, 0, 0, c.width, c.height); im.close?.(); im = c; } if (my!==seq || !d.isConnected) return; Object.assign(W, {im, z:0, ox:0, oy:0, pts:null, m:'foto'}); paint(); }catch(e){ console.warn(e); toast('No pude abrir esa imagen'); } }
  const close = () => { d.remove(); document.removeEventListener('keydown', key, true); document.removeEventListener('paste', paste, true); removeEventListener('resize', rs); if (back?.isConnected) back.focus({preventScroll:true}); }, rs = () => show(), paste = e=>{ const f = [...(e.clipboardData?.files || [])].find(f=>/^image\//.test(f.type)); if (f){ e.preventDefault(); e.stopImmediatePropagation(); take(f); } };
  const key = e => { if (e.isComposing) return; if (e.key==='Escape'){ e.preventDefault(); e.stopImmediatePropagation(); if (!busy) close(); return; } if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase()==='z' && !/INPUT/.test(e.target.tagName)){ e.preventDefault(); e.stopImmediatePropagation(); if (W.m==='dib'){ W.d.pop(); show(); } return; }
    if (e.key==='Tab'){ const l = [...d.querySelectorAll('button, input')].filter(x=>x.offsetParent && !x.disabled && x.tabIndex >= 0), i = l.indexOf(document.activeElement); if (e.shiftKey ? i <= 0 : i===l.length-1){ e.preventDefault(); l[e.shiftKey ? l.length-1 : 0]?.focus(); } return; }
    if (e.target.dataset?.m && /^Arrow(Left|Right)$/.test(e.key)){ e.preventDefault(); e.stopImmediatePropagation(); const i = MO.findIndex(x=>x[0]===W.m); W.m = MO[(i + (e.key==='ArrowRight' ? 1 : 3)) % 4][0]; paint(); q('[aria-selected=true]').focus(); return; }
    if (e.key==='Enter' && e.target.tagName==='INPUT'){ e.preventDefault(); e.stopImmediatePropagation(); q('[data-ok]').click(); return; } if (e.target.tagName!=='INPUT' && !/^(Enter| )$/.test(e.key)) e.stopImmediatePropagation(); };
  async function save(){
    if (busy) return; const c = baked(); if (!c) return; busy = true; show(); const now = Date.now(), t0 = W.m==='forma' ? W.tx.trim() || STKFN[W.f] : W.m==='cinta' ? W.tl.trim().toUpperCase() : W.m==='dib' ? 'Mi dibujo' : 'Mi foto'; let o = {name:(W.m==='foto' || W.m==='dib' ? name.trim() : n && !copy && n.name!==(n.stk.label || '') && n.stk.t===W.m ? n.name : '') || t0};
    try{
      if (W.m==='foto'){ const A = DC.assets; if (!A) throw 'Acá no se pueden subir fotos'; const b = await new Promise(r=>c.toBlob(r, 'image/png')), up = await A.upload(b); o = {...o, stk:{t:'foto', q:Math.round(c.width/c.height*100)/100}, src:{f:{id:up.id, name:'adhesivo.png'}}}; }
      else o.stk = W.m==='dib' ? {t:'dib', b:W.bd, d:W.d, q:Math.round(c.width/c.height*100)/100} : W.m==='forma' ? {t:'forma', f:W.f, c:W.c, b:W.bd, label:W.tx.trim()} : {t:'cinta', c:W.tc, label:W.tl.trim().toUpperCase()};
    }catch(e){ busy = false; show(); console.warn(e); toast(typeof e==='string' ? e : 'No pude guardar la foto. Probá de nuevo'); return; }
    if (!d.isConnected) return; const id = n && !copy ? n.id : newId('k'), {src:_, ...base} = n && !copy ? S.notes.get(id) || n : {ws:STKB, created:now}; lastRec = 0; put('n', {...base, id, ws:STKB, ...o, updated:now}); P.stkM = W.m; savePrefs(); close(); stkWant(id); sfx('paper'); toast(n && !copy ? 'Adhesivo cambiado, también en las fichas que lo tienen' : 'Listo, está en «Míos»', undo);
    if (MARK){ if (ALB.el && ALB.q){ ALB.q = ''; if ($('albQ')) $('albQ').value = ''; } if (!MARK.ids && (!n || copy)) Object.assign(MARK, {k:'x', v:'j:' + id}); markPaint(); const s2 = ALB.el?.querySelector('[data-s="mios"]'); if (s2) ALB.el.querySelector('.albh').scrollTop = s2.offsetTop; }
  }
  d.addEventListener('click', e=>{ const b = e.target.closest('button'); if (!b) return; const k = b.dataset; if ('x' in k) return busy || close(); if ('ok' in k) return save(); if ('up' in k) return file.click();
    if (k.m){ W.m = k.m; paint(); q('[aria-selected=true]').focus({preventScroll:true}); return; } if ('ud' in k){ W.d.pop(); return show(); } if ('cl' in k){ W.d = []; return show(); }
    if (k.cut){ W.cut = k.cut; W.pts = null; W.z = 0; W.ox = W.oy = 0; } else if ('b' in k) W.bd = k.b; else if (k.ik) W.ink = k.ik; else if (k.w) W.w = +k.w; else if (k.f) W.f = k.f; else if (k.c) W.c = k.c; else if (k.tc) W.tc = k.tc; else return;
    const pick = Object.entries(k)[0], tp = q('.xpanel').scrollTop; paint(); q('.xpanel').scrollTop = tp; op.querySelector(`[data-${pick[0].replace(/[A-Z]/g, m=>'-' + m.toLowerCase())}="${pick[1]}"]`)?.focus({preventScroll:true}); });
  d.addEventListener('input', e=>{ const k = e.target.dataset; if ('nm' in k) name = e.target.value; else if ('tx' in k){ W.tx = e.target.value.toUpperCase(); show(); } else if ('tl' in k){ W.tl = e.target.value.toUpperCase(); show(); } else if ('z' in k){ const z = W.min*Math.pow(8, e.target.value/100), f = z/W.z; W.z = z; W.ox *= f; W.oy *= f; if (W.cut==='mano') W.pts = null; fitIm(); show(); } });
  file.onchange = () => { take(file.files[0]); file.value = ''; };
  d.addEventListener('dragover', e=>{ if (e.dataTransfer?.types.includes('Files')){ e.preventDefault(); e.stopPropagation(); } }); d.addEventListener('drop', e=>{ e.preventDefault(); e.stopPropagation(); take(e.dataTransfer.files[0]); });
  st.addEventListener('wheel', e=>{ if (W.m!=='foto' || !W.im) return; e.preventDefault(); const z = Math.max(W.min, Math.min(W.min*8, W.z*Math.exp(-e.deltaY*.0015))), f = z/W.z; W.z = z; W.ox *= f; W.oy *= f; if (W.cut==='mano') W.pts = null; fitIm(); op.querySelector('[data-z]').value = Math.log(z/W.min)/Math.log(8)*100; show(); }, {passive:false});
  st.addEventListener('pointerdown', e=>{
    if (e.button || e.target.localName!=='canvas') return; e.preventDefault(); st.setPointerCapture(e.pointerId); const r = st.getBoundingClientRect(), pt = ev => [ev.clientX - r.left, ev.clientY - r.top]; let [lx, ly] = pt(e), mv;
    if (W.m==='foto' && W.cut!=='mano') mv = ev => { const [x, y] = pt(ev); W.ox += x - lx; W.oy += y - ly; lx = x; ly = y; fitIm(); show(); };
    else if (W.m==='foto'){ W.pts = [[lx, ly]]; mv = ev => { const p = pt(ev), l = W.pts.at(-1); if (Math.hypot(p[0]-l[0], p[1]-l[1]) > 3 && W.pts.length < 900){ W.pts.push(p); show(); } }; }
    else { if (W.d.reduce((a, s)=>a + s.p.length, 0) > 4000){ toast('Ya tiene muchos trazos. Guardalo o borrá alguno'); return; } const o = dk(), to = ([x, y]) => [Math.round((x - o.x)/o.k), Math.round((y - o.y)/o.k)], s = {c:W.ink, w:W.w, p:to([lx, ly])}; W.d.push(s); mv = ev => { for (const v of ev.getCoalescedEvents?.() || [ev]){ const p = to(pt(v)); if (Math.hypot(p[0] - s.p.at(-2), p[1] - s.p.at(-1)) >= 2.5 && s.p.length < 1200) s.p.push(...p); } show(); }; show(); }
    const up = () => { st.removeEventListener('pointermove', mv); st.removeEventListener('pointerup', up); st.removeEventListener('pointercancel', up); if (W.m==='foto' && W.cut==='mano') paint(); }; st.addEventListener('pointermove', mv); st.addEventListener('pointerup', up); st.addEventListener('pointercancel', up); });
  document.addEventListener('keydown', key, true); document.addEventListener('paste', paste, true); addEventListener('resize', rs); paint(); q('.xpanel').focus({preventScroll:true});
}

/* ---------- Sincronizar con GitHub (opcional, apagado de entrada) ----------
   La base SQLite sigue siendo la principal. El motor que sube, baja y combina es sync/github.js,
   el mismo de la versión online; acá está dónde guarda y lo que se ve.
   Si nunca se conecta, nada de esto se carga ni corre. */
const GHK = {c:'cards', s:'stacks', t:'threads', f:'files', g:'cartons', n:'notes', x:'trash', l:'lines', v:'sheets', b:'boards', h:'history', p:'pads'};
const GHS = Object.fromEntries(Object.entries(GHK).map(([a, b])=>[b, a]));
const ghKey = k => GHK[k[0]] + k.slice(1), ghOp = ([k, d]) => { const i = k.indexOf(':'); return {k:GHS[k.slice(0, i)], id:k.slice(i + 1), d:d ?? null}; };
const GH = {eng:null, on:false, starting:null, key:'', keyLost:false, sent:new Map(), have:new Set(), big:0, tries:new Map()};
const ghCopy = o => o && JSON.parse(JSON.stringify(o));   // el motor compara contra copias propias
const ghCfg = () => GH.on ? GH.eng.cfg : null;

function ghHost(){
  return {
    async load(){
      const [d, key] = await Promise.all([DC.sync.load(), DC.sync.keyGet().catch(e=>{ console.warn('clave', e); return null; })]);
      const meta = GH.meta || null; GH.key = key || ''; if (meta?.cfg) meta.cfg.token = GH.key;
      GH.have = new Set(d.have); GH.big = d.big;
      const rec = new Map(), base = new Map(d.base.map(([k, id, o])=>[GHK[k] + ':' + id, o]));
      for (const k in GHK) for (const o of allOf(mapOf(k))) rec.set(GHK[k] + ':' + o.id, ghCopy(o));
      return {rec, base, meta, files:d.files};
    },
    save({rec, base, meta, clearBase}){
      let m = null;
      if (meta){ m = ghCopy(meta); const t = m.cfg?.token || ''; if (m.cfg) delete m.cfg.token; if (t !== GH.key) ghSaveKey(t); }
      const a = {rec:(rec||[]).map(ghOp), base:(base||[]).map(ghOp), meta:m, clearBase:!!clearBase};
      /* esto no puede fallar a medias: si el disco no deja, se insiste hasta que pueda, y mientras tanto
         el motor no sigue. Si siguiera, creería que esta base ya tiene lo que bajó. */
      return inOrder(async()=>{ for (let w = 500;; w = Math.min(w*2, 15000)) try{ await DC.sync.save(a); if (R.st === 'retry') setStatus('sync'); return; }catch(e){ console.warn('guardar', e); setStatus('retry', e); await new Promise(r=>setTimeout(r, w)); } });
    },
    fileIds:() => DC.sync.fileIds(),
    async file(id){ const f = await DC.sync.file(id); if (!f) return null; return {type:f[0], sha:f[1], blob:await (await fetch(DC.fileUrl(id))).blob()}; },
    setFile:(id, set) => DC.sync.setFile(id, set),
    changed:(kinds, keys) => ghApply(keys),
    state(s){ paintSync(); if (s === 'ok') ghMedia(); },
    active:() => true
  };
}
async function ghSaveKey(t){
  GH.key = t;
  try{ await DC.sync.keySet(t || null); GH.keyLost = false; }
  catch(e){ console.warn('clave', e); if (t){ GH.keyLost = true; toast('Tu sistema no me dejó guardar la clave: te la voy a pedir cuando vuelvas a abrir la app'); } }
}
/* prepara el motor una sola vez, con lo que hay en la base */
function ghStart(){
  return GH.starting ||= (async()=>{ GH.eng = window.dcSync(ghHost()); await GH.eng.load(); GH.on = true; })().catch(e=>{ GH.starting = null; throw e; });
}
/* llegaron cambios de otro equipo: se muestran, salvo donde se está escribiendo en este momento */
function ghApply(keys){
  const W = GH.eng.snapshot(); let draw = false, pad = false;
  for (const key of keys){
    const {k, id} = ghOp([key]); if (!k) continue; const mine = k + ':' + id;
    if (S.dirty.has(mine) && S.ver.get(mine) !== GH.sent.get(mine)) continue;
    const o = W.get(key), m = mapOf(k); if (o) m.set(id, ghCopy(o)); else m.delete(id);
    if (k === 'p') pad = true; else if (k !== 'h') draw = true;
  }
  if (pad) padPaint(); if (draw){ clearTimeout(ghApply.t); ghApply.t = setTimeout(render, 25); }
}
/* lo que se acaba de cambiar acá; se llama justo antes de escribirlo en la base */
function ghLocal(keys, vers, ops){ if (!GH.on) return; keys.forEach((k, i)=>GH.sent.set(k, vers[i])); GH.eng.local(ops.map((o, i)=>[ghKey(keys[i]), ghCopy(o.d)])); }
function ghFile(up, size){ GH.have.add(up.id); if (GH.on && size <= 40*1048576 && /\.\w+$/.test(up.id)) GH.eng.addFile(up.id); return up; }

/* fotos, PDF y audios que están en el repo y todavía no en esta compu: se bajan de a dos, sin apuro */
let ghGetting = false;
async function ghMedia(){
  if (ghGetting || !ghCfg()) return; ghGetting = true;
  try{
    const need = new Set();
    for (const m of [S.notes, S.cards, S.trash]) for (const o of allOf(m)) for (const r of refsOf(o)) if (!GH.have.has(r.id) && /^[\w.-]+\.\w+$/.test(r.id) && (GH.tries.get(r.id) || 0) < 5) need.add(r.id);
    const list = [...need]; let i = 0, got = 0;
    await Promise.all([0, 1].map(async()=>{ while (i < list.length){
      const id = list[i++];
      try{ const b = await GH.eng.getFile(id); if (!b) throw new Error('no está en el repo'); await DC.sync.putFile(id, b); GH.have.add(id); got++; ghShow(id); }
      catch(e){ console.warn('archivo', id, e); GH.tries.set(id, (GH.tries.get(id) || 0) + 1); }
    } }));
    if (got) render();
  } finally { ghGetting = false; }
}
function ghShow(id){ const u = DC.fileUrl(id); document.querySelectorAll('img, audio').forEach(el=>{ if (el.getAttribute('src') === u) el.src = u + '?1'; }); }

/* ---------- lo que se ve ---------- */
const ghLeft = () => GH.on ? new Set([...S.dirty].map(ghKey).concat(GH.eng.keys())).size : 0;
const ghCh = n => n === 1 ? '1 cambio' : `${nf(n)} cambios`;
/* [punto, texto, ayuda] para la barra de estado; null si no se sincroniza */
function ghState(){
  if (!ghCfg()) return !GH.on && GH.meta?.cfg ? ['wait', 'Guardado', 'Guardado en este equipo. Preparando la sincronización…'] : null;
  const n = ghLeft(), E = GH.eng, at = E.at ? new Date(E.at).toLocaleTimeString('es-AR', {hour:'2-digit', minute:'2-digit', hour12:false}) : '', here = ' Todo está guardado en este equipo.';
  if (E.state === 'bad') return ['retry', n ? `Revisá la clave · ${ghCh(n)} sin subir` : 'Revisá la clave de GitHub', (GH.key ? E.detail : 'Falta la clave de GitHub en este equipo. Volvé a ponerla.') + here];
  if (E.state === 'off') return ['left', n ? `Guardado · ${ghCh(n)} sin subir` : navigator.onLine ? 'Guardado · sin GitHub' : 'Guardado · sin conexión', E.detail + here];
  if (E.state === 'push') return ['busy', n ? `Subiendo ${ghCh(n)}…` : 'Subiendo…', (E.detail || 'Subiendo a GitHub…') + here];
  if (n) return ['left', `Guardado · ${ghCh(n)} por subir`, 'Ya está guardado en este equipo. Se sube solo en unos segundos; Ctrl+S lo sube ahora.'];
  if (E.state === 'ok') return ['sync', 'Guardado y en GitHub', 'No queda nada por subir.' + (at ? ` Último control: ${at}` : '')];
  return ['wait', 'Guardado · conectando…', 'Buscando cambios en GitHub.' + here];
}
const GH_REPO = 'https://github.com/new?name=devilcards-datos&visibility=private&description=' + encodeURIComponent('Mis fichas de DevilCards');
const GH_KEY = 'https://github.com/settings/personal-access-tokens/new?name=DevilCards&description=' + encodeURIComponent('Guardar mis fichas') + '&expires_in=365&contents=write';
const GH_SAFE = {win:'el Administrador de credenciales de Windows', mac:'el Llavero de macOS'}[DC.platform] || 'el llavero de tu sistema';
function ghPaintDlg(){ const p = $('ghNow'), s = p && ghState(); if (s){ p.textContent = s[2]; $('ghPush').disabled = GH.eng.state === 'push'; } }
function ghDlg(again){
  const {job, close, body} = bkDialog('Sincronizar con GitHub'), c = ghCfg();
  if (c && !again){
    body.innerHTML = `<p class="bkp">Tus fichas se guardan en este equipo y además se copian solas a <a href="https://github.com/${esc(c.repo)}" target="_blank" rel="noopener">${esc(c.repo)}</a>. Lo que cambies en la web o en el celular aparece acá.</p><p class="bkp" id="ghNow" role="status"></p>
      ${GH.big ? `<p class="bkinfo">${plural(GH.big, 'archivo queda', 'archivos quedan')} solo en este equipo: pesan más de 40 MB o son de un tipo que las otras versiones no abren.</p>` : ''}
      <div class="xb"><button class="tb" data-off>Desconectar…</button><button class="tb" data-key>Cambiar clave</button><span class="xst" style="min-width:0"></span><button class="tb" data-x>Cerrar</button><button class="tb main" id="ghPush">Sincronizar</button></div>`;
    ghPaintDlg(); $('ghPush').onclick = async()=>{ await flushNow(); await GH.eng.sync(); };
    body.querySelector('[data-key]').onclick = ()=>{ close(); ghDlg(true); }; body.querySelector('[data-off]').onclick = ()=>{ close(); ghOff(); }; return;
  }
  body.innerHTML = `<p class="bkp">Es opcional. Tus fichas siguen en este equipo y la app funciona igual sin internet; además se copian a un repo privado tuyo, el mismo que usa la versión online.</p>
    <ol class="ghs"><li>Si ya usás la versión online, poné el mismo repo. Si no, <a href="${GH_REPO}" target="_blank" rel="noopener">creá el repo de datos</a> y dejalo privado y vacío.</li>
      <li><a href="${GH_KEY}" target="_blank" rel="noopener">Creá una clave</a>. En «Repository access» elegí «Only select repositories» y marcá ese repo. El permiso «Contents» va en «Read and write».</li>
      <li>Completá los dos datos:</li></ol>
    <form class="ghf"><label>Repo<input name="repo" placeholder="usuario/devilcards-datos" value="${esc(c?.repo || GH.meta?.cfg?.repo || '')}" autocomplete="off" autocapitalize="off" spellcheck="false" required></label>
      <label>Clave<input name="key" type="password" placeholder="github_pat_…" autocomplete="off" required></label>
      <p class="gherr" role="alert"></p><p class="bkinfo">La clave se guarda cifrada en ${GH_SAFE}, nunca en la base ni en los respaldos. Al conectar se juntan las fichas de los dos lados sin borrar ninguna, y antes se hace un respaldo.</p>
      <div class="xb"><span class="xst"></span><button type="button" class="tb" data-x>Ahora no</button><button class="tb main">Conectar</button></div></form>`;
  const f = body.querySelector('form'), er = body.querySelector('.gherr'), ok = f.querySelector('.main'); f.elements[f.elements.repo.value ? 'key' : 'repo'].focus();
  f.onsubmit = async e=>{ e.preventDefault(); if (job.busy) return; job.busy = ok.disabled = true; ok.textContent = 'Conectando…'; er.textContent = '';
    try{ await flushNow(); if (!c) await DC.backup('antes-de-sincronizar'); await ghStart(); await GH.eng.connect(f.elements.repo.value, f.elements.key.value); GH.tries.clear(); close(); toast('Listo: tus fichas también se guardan en GitHub'); }
    catch(x){ er.textContent = x?.message || String(x); }
    job.busy = ok.disabled = false; ok.textContent = 'Conectar'; paintSync(); };
}
function ghOff(){
  const {body, close} = bkDialog('Desconectar GitHub'), n = ghLeft();
  body.innerHTML = `<p class="bkp">Tus fichas siguen todas en este equipo, y lo que ya está en GitHub no se toca.${n ? ` <b>${n === 1 ? 'Queda 1 cambio' : `Quedan ${ghCh(n)}`} sin subir</b>, que ${n === 1 ? 'va' : 'van'} a estar solo acá.` : ''}</p>
    <div class="xb"><button class="tb" data-x>Cancelar</button><span class="xst"></span><button class="tb main" data-k>Desconectar</button></div>`;
  body.querySelector('[data-k]').onclick = async()=>{ await GH.eng.disconnect(); GH.meta = null; close(); paintSync(); toast('GitHub desconectado. Tus fichas siguen en este equipo.'); };
}
$('goGh').onclick = ()=>{ shutPrefs(); ghDlg(); };
$('sync').onclick = ()=>{ if (ghState()) ghDlg(); };
$('sync').onkeydown = e=>{ if ((e.key==='Enter' || e.key===' ') && ghState()){ e.preventDefault(); ghDlg(); } };
document.addEventListener('keydown', async e=>{ if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== 's') return; e.preventDefault(); if (!ghCfg()) return; await flushNow(); if (!ghLeft()) toast('Ya está todo en GitHub'); GH.eng.sync(); }, true);

/* después de mostrar la ventana: así abrir la app tarda lo mismo con o sin sincronización */
function ghBoot(){
  GH.meta = DC.initial?.sync || null; paintSync(); if (!GH.meta?.cfg) return;
  setTimeout(()=>ghStart().then(()=>GH.eng.go()).catch(e=>{ console.warn('sincronizar', e); toast('No pude preparar la sincronización: ' + String(e?.message||e)); }), 600);
}
/* al cerrar: SQLite ya tiene todo; si queda algo por subir se intenta una vez, sin hacer esperar */
const ghPushLast = async hide=>{ if (!ghCfg() || !GH.eng.pending() || ['bad','off'].includes(GH.eng.state) || !navigator.onLine) return; if (hide) DC.hide(); await Promise.race([GH.eng.sync(), new Promise(r=>setTimeout(r, 5000))]); };
const ghClose = ()=>ghPushLast(true);

/* ---------- Actualizaciones ----------
   Pregunta al abrir y cada seis horas; nunca baja ni instala nada sin un clic. */
let UPD = null, updVer = '';
async function updCheck(manual){
  const el = $('updInfo'); if (manual) el.textContent = 'Buscando…';
  try{ UPD = await DC.update.check(); }
  catch(e){ console.warn('actualización', e); if (manual) el.textContent = navigator.onLine ? 'No pude buscar versiones nuevas. Probá más tarde.' : 'Sin conexión.'; return; }
  updPaint(); if (manual && UPD){ shutPrefs(); updDlg(); }
}
function updPaint(){
  let b = $('updBtn');
  if (UPD && !b){ b = document.createElement('button'); b.id = 'updBtn'; b.onclick = updDlg; $('sync').before(b); }
  if (b){ b.hidden = !UPD; if (UPD){ b.textContent = `Actualizar a ${UPD.version}`; b.title = 'Hay una versión nueva de DevilCards'; } }
  $('updInfo').textContent = UPD ? `Tenés la ${updVer}. Está lista la ${UPD.version}.` : `Tenés la última versión: ${updVer}.`;
}
function updDlg(){
  if (!UPD) return; const {job, close, body} = bkDialog('DevilCards ' + esc(UPD.version));
  const notes = UPD.notes.split('\n').map(l=>l.replace(/^\s*[-*]\s+/, '').trim()).filter(Boolean).slice(0, 12);
  body.innerHTML = `${notes.length ? `<ul class="updl">${notes.map(l=>`<li>${esc(l)}</li>`).join('')}</ul>` : '<p class="bkp">Hay una versión nueva.</p>'}
    <p class="bkinfo">Tus fichas no se tocan, y antes de instalar se hace un respaldo. La app se cierra y vuelve a abrirse sola.</p>
    <div class="updbar" hidden><i></i></div><p class="gherr" role="alert"></p>
    <div class="xb"><span class="xst" role="status"></span><button class="tb" data-x>Más tarde</button><button class="tb main" id="updGo">Actualizar</button></div>`;
  const go = $('updGo'), later = body.querySelector('[data-x]'), bar = body.querySelector('.updbar'), say = t => { body.querySelector('.xst').textContent = t; }, er = body.querySelector('.gherr');
  go.onclick = async()=>{
    if (job.busy) return; job.busy = go.disabled = later.disabled = true; er.textContent = ''; bar.hidden = false; say('Bajando…');
    try{
      await DC.update.download(p=>{ bar.firstChild.style.width = Math.round(p*100) + '%'; }); bar.firstChild.style.width = '100%';
      say('Guardando…'); await flushNow(); if (S.dirty.size) throw new Error('No pude guardar tus últimos cambios, así que no instalé nada.');
      await DC.backup('antes-de-actualizar'); await ghPushLast();
      say('Instalando…'); await DC.update.install();
    }catch(e){ console.warn('actualización', e); const m = String(e?.message||e); er.textContent = /^No pude/.test(m) ? m : /signature/i.test(m) ? 'Lo que bajó no tiene la firma de DevilCards, así que no lo instalé. La app sigue como estaba.' : 'No se pudo actualizar. La app sigue como estaba; probá de nuevo en un rato.'; er.title = m; bar.hidden = true; say(''); go.textContent = 'Reintentar'; UPD && await DC.update.check().catch(()=>{}); }
    job.busy = go.disabled = later.disabled = false;
  };
}
$('updNow').onclick = ()=>updCheck(true);
const updPaintTgl = ()=>$('tgUpd').setAttribute('aria-pressed', P.upd ?? true);
$('tgUpd').onclick = ()=>{ P.upd = !(P.upd ?? true); savePrefs(); updPaintTgl(); };
async function updBoot(){
  updPaintTgl(); if (!DC.update) return; updVer = await DC.version().catch(()=>''); $('updInfo').textContent = updVer ? `Tenés la ${updVer}.` : '';
  const ask = ()=>{ if ((P.upd ?? true) && !UPD && navigator.onLine) updCheck(); }; setTimeout(ask, 8000); setInterval(ask, 6*36e5);
}

/* ---------- Escritorio: ventana, base de datos, respaldos ---------- */
const dbSize = b => b < 1024 ? b + ' B' : b < 1048576 ? (b/1024).toFixed(0) + ' KB' : (b/1048576).toFixed(1).replace('.', ',') + ' MB';
const dayStamp = () => { const d = new Date(), z = n => String(n).padStart(2,'0'); return `${d.getFullYear()}-${z(d.getMonth()+1)}-${z(d.getDate())}`; };
const plural = (n, a, b) => `${nf(n)} ${n===1 ? a : b}`;
let DBI = null;
const totalCards = () => typeof allOf === 'function' ? allOf(S.cards).length : S.cards.size;   // de todos los tableros
async function paintDbInfo(){
  const el = $('dbInfo'); if (!el) return;
  try{ DBI = await DC.info(); }catch(e){ DBI = null; }
  if (!DBI){ el.textContent = ''; return; }
  const m = /(\d{4})-(\d\d)-(\d\d)/.exec(DBI.last_backup || ''), last = m ? fmtDate(new Date(+m[1], +m[2]-1, +m[3]).getTime()) : null;
  el.innerHTML = `<span class="dbpath" title="${esc(DBI.path)}"><bdo dir="ltr">${esc(DBI.path)}</bdo></span>`
    + `<span>${dbSize(DBI.size)} · ${plural(totalCards(), 'ficha', 'fichas')}${DBI.backups ? ` · ${plural(DBI.backups, 'respaldo automático', 'respaldos automáticos')}, el último del ${esc(last)}` : ' · el primer respaldo automático se hace hoy'}</span>`;
}
/* cuadro de diálogo de madera, con la misma terminación que los menús */
function woodDialog({title, html, actions}){
  return new Promise(res=>{
    const prev = document.activeElement;
    const d = document.createElement('div'); d.className = 'wdlg-back';
    d.innerHTML = `<div class="wdlg pop" role="dialog" aria-modal="true" aria-labelledby="wdlgT"><h3 id="wdlgT">${esc(title)}</h3><div class="wbody">${html}</div><div class="wacts">${actions.map((a,i)=>`<button class="btn${a.main ? ' main' : ''}${a.danger ? ' danger' : ''}" data-i="${i}">${esc(a.label)}</button>`).join('')}</div></div>`;
    const done = v => { d.classList.add('out'); document.removeEventListener('keydown', key, true); setTimeout(()=>d.remove(), 160); prev?.focus?.(); res(v); };
    const key = e => { if (e.key==='Escape'){ e.preventDefault(); e.stopPropagation(); done(null); } };
    d.addEventListener('click', e=>{ const b = e.target.closest('[data-i]'); if (b) done(actions[+b.dataset.i].value); else if (e.target===d) done(null); });
    document.addEventListener('keydown', key, true);
    document.body.appendChild(d);
    (d.querySelector('.btn.main') || d.querySelector('.btn'))?.focus();
  });
}
async function exportDb(){
  await flushNow();
  const path = await DC.pickSave(`DevilCards ${dayStamp()}.sqlite`).catch(()=>null);
  if (!path) return;
  try{ const size = await DC.exportDb(path); toast(`Base exportada (${dbSize(size)}): ${plural(totalCards(), 'ficha', 'fichas')}`); }
  catch(e){ toast('No pude exportar: ' + String(e?.message||e)); }
}
async function importDb(){
  await flushNow();
  if (!DBI) await paintDbInfo();
  let path = await DC.pickOpen(DBI?.backups_dir || undefined).catch(()=>null);
  if (Array.isArray(path)) path = path[0];
  if (!path) return;
  let sum;
  try{ sum = await DC.inspectDb(path); }catch(e){ toast(String(e?.message||e)); return; }
  const name = String(path).split(/[\\/]/).pop();
  const extra = [sum.piles ? plural(sum.piles, 'pila', 'pilas') : '', sum.files ? plural(sum.files, 'fichero', 'ficheros') : '', sum.photos ? plural(sum.photos, 'foto', 'fotos') : ''].filter(Boolean).join(', ');
  const v = await woodDialog({
    title: 'Importar base',
    html: `<p><b>${esc(name)}</b> trae ${plural(sum.cards, 'ficha', 'fichas')}${extra ? ', ' + esc(extra) : ''}${sum.newest ? `, con cambios hasta el ${esc(fmtFull(sum.newest).replace(/\.$/, ''))}` : ''}.</p>
      <p><b>Combinar</b> suma lo que falta y, si una ficha está en las dos bases, se queda con la versión más reciente.</p>
      <p><b>Reemplazar</b> deja todo igual a ese archivo. Lo que tenés ahora queda guardado en un respaldo.</p>${ghCfg() ? '<p>Como la app está sincronizada, el resultado también pasa a GitHub y a tus otros equipos.</p>' : ''}`,
    actions: [{label:'Cancelar', value:null}, {label:'Reemplazar todo', value:'replace', danger:true}, {label:'Combinar', value:'merge', main:true}]
  });
  if (!v) return;
  try{
    await DC.importDb(path, v === 'replace');
    sessionStorage.setItem('dc.toast', v === 'replace' ? `Base reemplazada: ${plural(sum.cards, 'ficha', 'fichas')}` : `Bases combinadas: ${plural(sum.cards, 'ficha', 'fichas')} revisadas`);
    location.reload();
  }catch(e){ toast('No pude importar: ' + String(e?.message||e)); }
}
/* antes de restaurar un .zip de la web, igual que al importar una base: copia de lo que hay ahora */
async function restoreGuard(){ await flushNow(); await DC.backup('antes-de-importar'); }
$('dbExport').onclick = exportDb;
$('dbImport').onclick = importDb;
$('dbFolder').onclick = async () => { if (!DBI) await paintDbInfo(); if (DBI?.path) DC.reveal(DBI.path).catch(e=>toast(String(e?.message||e))); };
$('prefsBtn').addEventListener('click', ()=>{ if (!$('prefs').hidden) paintDbInfo(); });

/* controles de ventana sobre la barra de madera */
$('wMin').onclick = () => DC.minimize();
$('wMax').onclick = () => DC.toggleMax();
$('wClose').onclick = () => DC.close();
const paintMax = async () => { const m = await DC.isMax().catch(()=>false); document.documentElement.classList.toggle('maxed', !!m); $('wMax').title = $('wMax').ariaLabel = m ? 'Restaurar' : 'Maximizar'; };
DC.onResize(paintMax);

/* atajos de teclado globales */
document.addEventListener('keydown', e=>{
  const mod = e.ctrlKey || e.metaKey;
  if (mod && e.shiftKey && (e.key==='E' || e.key==='e')){ e.preventDefault(); exportDb(); return; }
  if (mod && e.shiftKey && (e.key==='O' || e.key==='o')){ e.preventDefault(); importDb(); return; }
  /* lo que haría un navegador y en una app de escritorio sobra */
  if (DC.app && (e.key==='F5' || (mod && (e.key==='r' || e.key==='R' || e.key==='p' || e.key==='P' || e.key==='u' || e.key==='U' || e.key==='g' || e.key==='G')) || e.key==='F3' || e.key==='F7')){ e.preventDefault(); }
}, true);

/* el último lugar lo recuerda la propia interfaz (P.last); P.hash era lo que guardaban las versiones hasta la 1.16 */
document.addEventListener('visibilitychange', ()=>{ if (document.visibilityState === 'hidden') flushNow(); });
const upTo = (p, ms) => Promise.race([p, new Promise(r=>setTimeout(r, ms))]);
DC.onUpload = up => ghFile(up, up.size);
/* la ventana se va enseguida; lo que falte subir sigue unos segundos más, sin que se note */
DC.onClose(async ()=>{ placeKeep(); await upTo(flushNow(), 3000); await ghClose(); });

async function desktopBoot(){
  setStatus('sync'); histSweep();
  if (P.hash && !P.last && P.start!=='desk' && !location.hash){ const h = P.hash; if (S.stacks.has(h) || S.files.has(h) || ['ficheros','papelera','etiquetas'].includes(h)){ history.replaceState(null, '', '#' + h); render(); } }
  paintMax();
  /* primero se muestra y después se espera el dibujo: mientras la ventana está oculta el sistema no dibuja nada */
  DC.show().catch(e=>console.warn('ventana', e)).finally(()=>requestAnimationFrame(()=>requestAnimationFrame(()=>{
    document.body.classList.remove('booting');
    const t = sessionStorage.getItem('dc.toast'); if (t){ sessionStorage.removeItem('dc.toast'); toast(t); }
    ghBoot(); updBoot();
  })));
}

/* copia de una foto de la base como blob local: se puede dibujar en un lienzo y leerla después */
async function cleanImg(im){
  const url = URL.createObjectURL(await (await fetch(im.currentSrc || im.src)).blob()), c = new Image();
  try{ c.src = url; await c.decode(); } finally { setTimeout(()=>URL.revokeObjectURL(url), 10000); }
  return c;
}

/* audio en Linux: el reproductor de WebKitGTK no entiende foto://, se le pasa un blob (uno por archivo) */
const AUDIO = new Map();
const audioUrl = id => { if (!AUDIO.has(id)) AUDIO.set(id, fetch(DC.fileUrl(id)).then(r=>{ if (!r.ok) throw new Error('falta el archivo'); return r.blob(); }).then(b=>URL.createObjectURL(b)).catch(e=>{ AUDIO.delete(id); throw e; })); return AUDIO.get(id); };
if (DC.platform === 'linux') new MutationObserver(()=>{
  document.querySelectorAll('audio[data-src]').forEach(a=>{ const id = a.dataset.src; a.removeAttribute('data-src'); audioUrl(id).then(u=>{ a.src = u; }).catch(e=>console.warn('audio', e)); });
}).observe($('desk'), {childList:true, subtree:true});

/* PDF y otros archivos: "abrir afuera" los abre con la app del sistema */
const extName = id => [...S.notes.values()].find(n=>n.file?.id===id || n.img?.id===id)?.file?.name || '';
document.addEventListener('click', e=>{
  const a = e.target.closest('[data-ext], a[target=_blank], a[href^="foto:"], a[href^="http://foto.localhost"]'); if (!a) return;
  const href = a.getAttribute('href') || '';
  const id = a.dataset.ext || (/^(?:foto:\/\/localhost|https?:\/\/foto\.localhost)\/(.+)$/.exec(href)?.[1]);
  e.preventDefault();
  if (id) DC.openExternal(decodeURIComponent(id), a.dataset.name || extName(decodeURIComponent(id))).catch(err=>toast('No pude abrirlo: ' + String(err?.message||err)));
  else if (/^https?:/.test(a.href)) DC.openUrl(a.href).catch?.(err=>toast('No pude abrir el navegador: ' + String(err?.message||err)));
}, true);

/* arranque */
applyBg(); CF = P.lx?.cf || '';
loadLocal();
/* sin una dirección propia, se abre donde quedó o en el escritorio, según el ajuste */
if (!location.hash.slice(1)){ const L = P.start==='desk' ? {h:'inicio'} : P.last && P.last.b===BOARD && navOk(P.last) ? P.last : null; if (L?.h!=null){ if (L.b){ setSheet(L.h || INBOX, L.sh || null); lastPan(L); } if (L.h) try{ history.replaceState(null, '', '#' + encodeURIComponent(L.h)); }catch(_){ location.hash = L.h; } } }
setStatus('');
render();
if (P.pad?.open) padToggle(true, false);
desktopBoot();
}
