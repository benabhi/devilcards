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
