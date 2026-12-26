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
